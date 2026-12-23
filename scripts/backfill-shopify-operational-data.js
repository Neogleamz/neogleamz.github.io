/**
 * Shopify operational-data backfill + payout hygiene repair.
 *
 * Modes:
 *   node scripts/backfill-shopify-operational-data.js            -> --preview (DEFAULT, read-only)
 *   node scripts/backfill-shopify-operational-data.js --preview  -> read-only: lists orders whose order-level
 *        actual_payout is duplicated across rows, prints current values, writes a rollback CSV to scratch/.
 *        Needs only SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY. No Shopify calls, no writes.
 *   node scripts/backfill-shopify-operational-data.js --apply    -> writes. Groups rows by order_id, fetches each
 *        Shopify order ONCE, writes order-level actual_payout + refunded_amount to ONE capture row per order
 *        (the row with the largest total > 0, else the lowest id), clears duplicated actual_payout on the other
 *        rows, and writes per-row fields (tracking, statuses, tags, address hashes) to every row.
 *        Writes the rollback CSV first and prints the exact UPDATE count.
 *
 * Never run --apply without owner approval (plan Q-R). actual_payout is never mapped to the client
 * engine's dbActualPayout (fees stay Estimated until a real fee source exists).
 */
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MODE = process.argv.includes('--apply') ? 'apply' : 'preview';

// Try to parse .env.local automatically
try {
    const envFile = fs.readFileSync('.env.local', 'utf8');
    envFile.split('\n').forEach(line => {
        const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
        if (match) process.env[match[1]] = match[2].replace(/(^['"]|['"]$)/g, '').trim();
    });
} catch(_e) { /* skip if missing */ }

// We expect these in environment, or prompt user to supply them.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SHOPIFY_CLIENT_ID = process.env.SHOPIFY_CLIENT_ID;
const SHOPIFY_CLIENT_SECRET = process.env.SHOPIFY_CLIENT_SECRET;
const SHOPIFY_DOMAIN = process.env.SHOPIFY_DOMAIN || 'neogleamz.myshopify.com';

if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error("❌ Missing required environment variables! Please provide SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
}
if (MODE === 'apply' && (!SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET)) {
    console.error("❌ --apply needs SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in .env.local");
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

let SHOPIFY_TOKEN = null;

function hashPII(rawStr) {
    if (rawStr === null || rawStr === undefined) return null;
    const str = String(rawStr);
    if (str.trim() === '') return null;
    return crypto.createHash('sha256').update(str.trim().toLowerCase()).digest('hex');
}

async function getShopifyAccessToken() {
    console.log("🔐 Generating secure access token via Client Credentials...");
    const response = await fetch(`https://${SHOPIFY_DOMAIN}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_id: SHOPIFY_CLIENT_ID,
            client_secret: SHOPIFY_CLIENT_SECRET,
            grant_type: 'client_credentials'
        })
    });
    
    const data = await response.json();
    if (data.access_token) {
        SHOPIFY_TOKEN = data.access_token;
        console.log("✅ Token generated successfully.");
    } else {
        console.error("❌ Failed to generate access token:", data);
        process.exit(1);
    }
}

// Keep the GraphQL query for the exact fees and payouts which REST doesn't provide
async function fetchGraphQLFinancials(shopifyId) {
    const query = `
    query getOrderDetails($id: ID!) {
      order(id: $id) {
        id
        fulfillments {
          trackingInfo {
            company
            number
          }
        }
        transactions {
          kind
          status
          amountSet {
            shopMoney {
              amount
            }
          }
          fees {
            amount {
              amount
            }
          }
        }
      }
    }`;

    try {
        const response = await fetch(`https://${SHOPIFY_DOMAIN}/admin/api/2024-01/graphql.json`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Shopify-Access-Token': SHOPIFY_TOKEN
            },
            body: JSON.stringify({ query, variables: { id: `gid://shopify/Order/${shopifyId}` } })
        });

        const json = await response.json();
        let fee = null, payout = null, trackingNumber = null, carrierName = null;

        if (json?.data?.order) {
            const order = json.data.order;
            if (order.fulfillments && order.fulfillments.length > 0) {
                const info = order.fulfillments[0].trackingInfo;
                if (info && info.length > 0) { 
                    trackingNumber = info[0].number; 
                    carrierName = info[0].company; 
                }
            }
            if (order.transactions) {
                const saleTx = order.transactions.find(tx => (tx.kind === 'SALE' || tx.kind === 'CAPTURE') && tx.status === 'SUCCESS');
                if (saleTx) {
                    const amount = parseFloat(saleTx.amountSet?.shopMoney?.amount || 0);
                    let totalFees = 0;
                    if (saleTx.fees) {
                        totalFees = saleTx.fees.reduce((sum, f) => sum + parseFloat(f.amount?.amount || 0), 0);
                    }
                    fee = totalFees; 
                    payout = amount - totalFees;
                }
            }
        }
        return { fee, payout, trackingNumber, carrierName };
    } catch (_e) {
        return { fee: null, payout: null, trackingNumber: null, carrierName: null };
    }
}

// Fetch the full standard payload just like the Webhook uses
async function fetchOrderREST(shopifyId) {
    try {
        const response = await fetch(`https://${SHOPIFY_DOMAIN}/admin/api/2024-01/orders/${shopifyId}.json`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'X-Shopify-Access-Token': SHOPIFY_TOKEN
            }
        });
        const json = await response.json();
        return json?.order || null;
    } catch (e) {
        console.error('REST Fetch Error:', e);
        return null;
    }
}

// Function to fetch Shopify orders via REST to get ID mapping since sales_ledger might use order name (#1007)
async function getShopifyOrderMap() {
    let url = `https://${SHOPIFY_DOMAIN}/admin/api/2024-01/orders.json?status=any&limit=250`;
    let map = {};
    
    while(url) {
        const res = await fetch(url, {
            headers: { 'X-Shopify-Access-Token': SHOPIFY_TOKEN }
        });
        const json = await res.json();
        if(json.orders) {
            json.orders.forEach(o => {
                map[o.name] = o.id; // #1007 -> 1234567890
                map[o.id.toString()] = o.id;
            });
        } else {
            console.error("❌ Shopify API Error:", json);
        }
        
        // Pagination logic would go here if > 250 orders, simplified for backfill
        url = null; 
    }
    return map;
}

const LEDGER_COLUMNS = 'id, order_id, Source, total, actual_payout, refunded_amount, transaction_type';
const toNum = (v) => parseFloat(v) || 0;

// Keyset-paged read of every non-manual ledger row (stops on an EMPTY page, so a server
// max_rows cap below the page size cannot truncate the read).
async function fetchLedgerRows() {
    const rows = [];
    let afterId = null;
    for (let page = 0; page < 100; page++) {
        let q = supabase.from('sales_ledger').select(LEDGER_COLUMNS).neq('Source', 'manual');
        if (afterId !== null) q = q.gt('id', afterId);
        const { data, error } = await q.order('id', { ascending: true }).limit(1000);
        if (error) throw new Error('Database fetch failed: ' + error.message);
        if (!data || data.length === 0) break;
        rows.push(...data);
        afterId = data[data.length - 1].id;
    }
    return rows;
}

function groupByOrder(rows) {
    const groups = new Map();
    rows.forEach(r => {
        const key = String(r.order_id);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
    });
    return groups;
}

// One capture row per order: the row with the largest total > 0, else the lowest id.
function pickCaptureRow(orderRows) {
    const withTotal = orderRows.filter(r => toNum(r.total) > 0);
    const pool = withTotal.length > 0 ? withTotal : orderRows;
    const byId = (a, b) => (String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0));
    return [...pool].sort((a, b) => (toNum(b.total) - toNum(a.total)) || byId(a, b))[0];
}

function findDuplicatedPayoutOrders(groups) {
    const dup = [];
    groups.forEach((orderRows, orderId) => {
        if (orderRows.filter(r => toNum(r.actual_payout) !== 0).length > 1) dup.push(orderId);
    });
    return dup.sort();
}

function csvCell(v) {
    if (v === null || v === undefined) return '';
    return '"' + String(v).replace(/"/g, '""') + '"';
}

// Rollback CSV of the CURRENT values (no PII columns) written to the gitignored scratch/ folder.
function writeRollbackCsv(rows, groups, label) {
    const dir = path.join(__dirname, '..', 'scratch');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, `payout-rollback-${label}-${stamp}.csv`);
    const lines = ['id,order_id,is_capture_row,total,actual_payout,refunded_amount'];
    rows.forEach(r => {
        const capture = pickCaptureRow(groups.get(String(r.order_id)));
        lines.push([csvCell(r.id), csvCell(r.order_id), capture === r ? 'true' : 'false', toNum(r.total), toNum(r.actual_payout), toNum(r.refunded_amount)].join(','));
    });
    fs.writeFileSync(file, lines.join('\r\n') + '\r\n', 'utf8');
    return file;
}

function sumOrderRefunds(restOrder) {
    let orderTotalRefunded = parseFloat(restOrder.total_refunded) || 0;
    if (orderTotalRefunded === 0 && restOrder.refunds && restOrder.refunds.length > 0) {
        restOrder.refunds.forEach((r) => {
            if (r.transactions) {
                r.transactions.forEach((t) => {
                    if (t.kind === 'refund' && t.status === 'success') {
                        orderTotalRefunded += parseFloat(t.amount || 0);
                    }
                });
            }
        });
    }
    return orderTotalRefunded;
}

async function runPreview() {
    console.log("🔎 PREVIEW (read-only): scanning sales_ledger for duplicated order-level payouts...");
    const rows = await fetchLedgerRows();
    const groups = groupByOrder(rows);
    const dupOrders = findDuplicatedPayoutOrders(groups);

    console.log(`📦 ${rows.length} rows across ${groups.size} orders.`);
    console.log(`⚠️ ${dupOrders.length} order(s) carry actual_payout on more than one row: ${dupOrders.join(', ') || '(none)'}`);

    let wouldClear = 0;
    const affected = [];
    dupOrders.forEach(orderId => {
        const orderRows = groups.get(orderId);
        const capture = pickCaptureRow(orderRows);
        console.log(`\n  ${orderId}`);
        orderRows.forEach(r => {
            const isCapture = r === capture;
            if (!isCapture && toNum(r.actual_payout) !== 0) wouldClear++;
            affected.push(r);
            console.log(`    ${isCapture ? 'CAPTURE' : '       '} id=${r.id} type=${r.transaction_type || ''} total=${toNum(r.total).toFixed(2)} actual_payout=${toNum(r.actual_payout).toFixed(2)} refunded_amount=${toNum(r.refunded_amount).toFixed(2)}`);
        });
    });

    if (affected.length > 0) {
        const file = writeRollbackCsv(affected, groups, 'preview');
        console.log(`\n💾 Rollback CSV (current values): ${file}`);
    }
    console.log(`\n🧮 --apply would clear actual_payout on ${wouldClear} non-capture row(s) and rewrite order-level values on one capture row per order.`);
    console.log("ℹ️ No rows were written. Re-run with --apply only after owner approval.");
}

async function runApply() {
    console.log("🚀 APPLY: Shopify operational backfill with one capture row per order...");
    await getShopifyAccessToken();

    const rows = await fetchLedgerRows();
    if (rows.length === 0) {
        console.log("✅ No matching rows found that need backfilling.");
        return;
    }
    const groups = groupByOrder(rows);
    const rollbackFile = writeRollbackCsv(rows, groups, 'apply');
    console.log(`💾 Rollback CSV written BEFORE any update: ${rollbackFile}`);
    console.log(`📦 Found ${rows.length} rows across ${groups.size} orders.`);

    const shopifyMap = await getShopifyOrderMap();

    let updateCount = 0;
    let failCount = 0;
    let clearedDuplicates = 0;

    for (const [orderId, orderRows] of groups) {
        const shopifyId = shopifyMap[orderId];
        if (!shopifyId) {
            console.log(`⚠️ Warning: Could not resolve Shopify ID for ${orderId}`);
            continue;
        }

        console.log(`▶ Fetching multi-API data for order ${orderId} (Shopify ID: ${shopifyId})...`);
        const gqlData = await fetchGraphQLFinancials(shopifyId);
        const restOrder = await fetchOrderREST(shopifyId);

        // Per-row fields: written to EVERY row of the order.
        const perRow = {};
        if (gqlData.trackingNumber) perRow.tracking_number = gqlData.trackingNumber;
        if (gqlData.carrierName) perRow.carrier_name = gqlData.carrierName;
        if (restOrder) {
            perRow.financial_status = restOrder.financial_status || null;
            perRow.fulfillment_status = restOrder.fulfillment_status || null;
            perRow.cancelled_at = restOrder.cancelled_at || null;
            perRow.cancel_reason = restOrder.cancel_reason || null;
            perRow.tags = restOrder.tags || null;
            perRow.currency = restOrder.currency || null;
            if (restOrder.shipping_lines && restOrder.shipping_lines.length > 0) {
                perRow.shipping_method = restOrder.shipping_lines[0].title;
            }
            if (restOrder.shipping_address) {
                perRow.shipping_city = restOrder.shipping_address.city;
                perRow.shipping_province = restOrder.shipping_address.province;
                perRow.shipping_zip = restOrder.shipping_address.zip;
                perRow.shipping_country = restOrder.shipping_address.country;
            }
            if (restOrder.payment_gateway_names) {
                perRow.payment_method = restOrder.payment_gateway_names.join(', ');
            }
            perRow.customer_email_hash = hashPII(restOrder.email);
            perRow.customer_phone_hash = hashPII(restOrder.phone || restOrder.customer?.phone);
            perRow.shipping_name_hash = hashPII(restOrder.shipping_address?.name);
            perRow.shipping_address_hash = hashPII(restOrder.shipping_address?.address1);
        }

        // Order-level fields: written to the ONE capture row only.
        const orderLevel = {};
        if (gqlData.payout !== null) orderLevel.actual_payout = gqlData.payout;
        if (restOrder) orderLevel.refunded_amount = sumOrderRefunds(restOrder);

        const capture = pickCaptureRow(orderRows);
        for (const row of orderRows) {
            const payload = { ...perRow };
            if (row === capture) {
                Object.assign(payload, orderLevel);
            } else if (toNum(row.actual_payout) !== 0) {
                payload.actual_payout = 0; // remove the duplicated order-level payout
                clearedDuplicates++;
            }
            if (Object.keys(payload).length === 0) continue;

            const { error: updateError } = await supabase
                .from('sales_ledger')
                .update(payload)
                .eq('id', row.id);

            if (updateError) {
                failCount++;
                console.error(`❌ Failed to update ${orderId} row ${row.id}:`, updateError);
            } else {
                updateCount++;
            }
        }
        console.log(`✅ Updated ${orderId} (${orderRows.length} row(s), capture row ${capture.id})`);
    }

    console.log(`\n🎉 Backfill complete. UPDATE statements succeeded: ${updateCount} (failed: ${failCount}); duplicated payouts cleared: ${clearedDuplicates}.`);
    console.log(`↩️ Rollback source: ${rollbackFile}`);
}

async function main() {
    try {
        if (MODE === 'apply') await runApply();
        else await runPreview();
    } catch (e) {
        console.error('❌ Backfill aborted:', e.message || e);
        process.exitCode = 1;
    }
}

main();

