// deno-lint-ignore-file no-explicit-any
import { serve } from "std/http/server.ts"
import { createClient } from "@supabase/supabase-js"

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

async function hashPII(rawStr: any) {
    if (rawStr === null || rawStr === undefined) return null;
    const str = String(rawStr);
    if (str.trim() === '') return null;
    const msgUint8 = new TextEncoder().encode(str.trim().toLowerCase());
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}
const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function base64ToUint8Array(base64: string): Uint8Array | null {
    try {
        const binaryStr = atob(base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
        }
        return bytes;
    } catch {
        return null;
    }
}

async function verifyShopifyWebhook(rawBuffer: ArrayBuffer, hmacHeader: string, secret: string) {
    if (!secret || !hmacHeader) return false;
    const sigBytes = base64ToUint8Array(hmacHeader);
    if (!sigBytes) return false;
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify']
    );
    return await crypto.subtle.verify('HMAC', key, sigBytes, rawBuffer);
}
// GRAPHQL Fetch completely removed due to Shopify Dev Dashboard API constraints.
// System strictly relies on Webhook pushed payloads.

// recipe_item_uuid is a uuid column. Raw items (and any unmapped SKU) legitimately have
// no recipe, so we must store null rather than a product-name string (which would throw
// 22P02 invalid input syntax for type uuid and abort the whole ledger insert).
const isUuid = (s: any) =>
    typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// --- LABEL TAG PARSER (BEGIN) ---
// tests/webhook-label-tags.test.js extracts and evaluates this exact block, so keep it
// self-contained: no imports, no outer variables, and only `: string` / `: string[]` annotations.
const LABEL_TAG_MAX_CENTS = 50000; // $500.00: a single label above this is a typo, never stored

/**
 * Sums every "Label:" / "Cost:" postage tag on a Shopify order, in integer cents (owner Q-5).
 * - The keyword must START a tag (Shopify tags are comma-separated), so "Relabel: 3" never matches.
 * - The amount is parsed as a string ("4.55", "$4.55", "4.5", "6", "4.55 USD"), never parseFloat.
 * - Every distinct amount is summed: a second tag is a second (or return) label.
 * - The same amount retyped under the same keyword ("Label: 4.55" and "label: $4.55") counts ONCE.
 *   A genuine second label at the identical price is recorded with the other keyword ("Cost: 4.55").
 * - Zero, negative, non-numeric, more than 2 decimals, trailing text, or above the cap is rejected
 *   with a console.warn (never silent) and contributes nothing (owner Q-9).
 * @returns {{cents: number, rejected: string[]}} Summed cents and the rejected tags (for logs only).
 */
function parseLabelTagCents(tagsStr: string) {
    const rejected: string[] = [];
    const seen = new Set();
    let cents = 0;
    String(tagsStr ?? '').split(',').forEach((rawTag) => {
        const tag = rawTag.trim();
        const kw = /^(label|cost)\s*:\s*(.*)$/i.exec(tag);
        if (!kw) return;
        const amt = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?(?:\s*usd)?$/i.exec(kw[2].trim());
        if (!amt) {
            rejected.push(tag);
            console.warn(`[LabelTag] Rejected "${tag}": amount is not a plain dollar value (max 2 decimals).`);
            return;
        }
        const tagCents = Number(amt[1]) * 100 + Number((amt[2] || '').padEnd(2, '0'));
        if (!(tagCents > 0)) {
            rejected.push(tag);
            console.warn(`[LabelTag] Rejected "${tag}": amount must be greater than zero.`);
            return;
        }
        if (tagCents > LABEL_TAG_MAX_CENTS) {
            rejected.push(tag);
            console.warn(`[LabelTag] Rejected "${tag}": amount is above the ${LABEL_TAG_MAX_CENTS / 100} dollar cap.`);
            return;
        }
        const dedupeKey = kw[1].toLowerCase() + ':' + tagCents;
        if (seen.has(dedupeKey)) {
            console.warn(`[LabelTag] "${tag}" repeats an amount already counted under the same keyword; counted once.`);
            return;
        }
        seen.add(dedupeKey);
        cents += tagCents;
    });
    return { cents, rejected };
}
// --- LABEL TAG PARSER (END) ---

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders })
  }

  const hmacHeader = req.headers.get('x-shopify-hmac-sha256');
  const shopifySecret = Deno.env.get('SHOPIFY_WEBHOOK_SECRET');
  let topic = req.headers.get('x-shopify-topic');
  const shopifyEventId = req.headers.get('x-shopify-webhook-id');
  
  let activeEventId: string | null = null;
  
  try {
    const rawBuffer = await req.arrayBuffer();
    const rawBody = new TextDecoder().decode(rawBuffer);
    let payload = JSON.parse(rawBody)

    // Initialize Supabase Admin Client
    const supabase = createClient(supabaseUrl, supabaseKey)

    if (payload.action === 'replay' && payload.shopify_event_id) {
        // UI MANUALLY TRIGGERED REPLAY — require authenticated admin JWT
        const authHeader = req.headers.get('authorization') || '';
        const token = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (!token) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Missing bearer token' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }
        const { data: userData, error: userErr } = await supabase.auth.getUser(token);
        if (userErr || !userData?.user) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Invalid session token' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }
        const { data: profile, error: profErr } = await supabase
            .from('user_profiles')
            .select('role')
            .eq('user_id', userData.user.id)
            .single();
        if (profErr || profile?.role !== 'admin') {
            return new Response(JSON.stringify({ error: 'Forbidden: Admin role required' }), {
                status: 403,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        activeEventId = String(payload.shopify_event_id);
        const { data: logEntry } = await supabase.from('shopify_webhook_logs').select('*').eq('shopify_event_id', activeEventId).single();
        if (!logEntry) {
            return new Response(JSON.stringify({ error: 'Log not found' }), {
                status: 404,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }
        
        // Strictly replace caller payload & topic with stored DB record (prevent field injection)
        payload = structuredClone(logEntry.payload);
        topic = logEntry.topic || null;
    } else {
        // NATIVE WEBHOOK INGESTION
        if (!hmacHeader || !await verifyShopifyWebhook(rawBuffer, hmacHeader, shopifySecret || '')) {
            console.error("HMAC Verification Failed! Unauthorized access attempt.");
            return new Response('Unauthorized', { status: 401, headers: corsHeaders });
        }

        activeEventId = shopifyEventId || `custom-${Date.now()}`;
        const { error: logErr } = await supabase.from('shopify_webhook_logs').insert({
            shopify_event_id: activeEventId,
            topic: topic,
            payload: payload,
            status: 'pending'
        });
        if (logErr) {
            if (logErr.code === '23505') {
                // Short-circuit duplicate webhook deliveries already processed or actively in-flight
                const { data: existingLog } = await supabase
                    .from('shopify_webhook_logs')
                    .select('status, created_at')
                    .eq('shopify_event_id', activeEventId)
                    .single();
                const ageMs = existingLog?.created_at
                    ? (Date.now() - new Date(existingLog.created_at).getTime())
                    : Infinity;
                if (existingLog && (existingLog.status === 'processed' || (existingLog.status === 'pending' && ageMs < 120_000))) {
                    return new Response(JSON.stringify({ success: true, deduplicated: true }), {
                        status: 200,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    });
                }
                // Stale pending or failed delivery: reclaim for retry
                await supabase
                    .from('shopify_webhook_logs')
                    .update({ status: 'pending' })
                    .eq('shopify_event_id', activeEventId);
            } else {
                console.error('Failed to log webhook', logErr);
            }
        }
    }

    // TOPIC ROUTER: If it's a product update/create, securely ingest the barcode
    if (topic === 'products/update' || topic === 'products/create') {
        const product = payload;
        const aliasUpsertPromises: any[] = [];
        
        if (product.variants && Array.isArray(product.variants)) {
            product.variants.forEach((variant: any) => {
                const sku = (variant.sku || "").trim();
                const barcode = String(variant.barcode || "").trim();
                if (sku) {
                    const upsertPayload: any = {
                        product_sku: sku,
                        is_shopify_synced: true,
                        platform: 'Shopify Webhook',
                        shopify_sku: sku
                    };
                    if (barcode) {
                        upsertPayload.barcode_value = barcode;
                    }
                    
                    aliasUpsertPromises.push(
                        supabase.from('storefront_aliases').upsert(upsertPayload, { onConflict: 'product_sku' })
                    );
                }
            });
        }
        
        if (aliasUpsertPromises.length > 0) {
            await Promise.all(aliasUpsertPromises).catch(err => {
                console.error("Failed to sync product variants:", err);
            });
        }
        if (activeEventId) {
            await supabase.from('shopify_webhook_logs').update({ status: 'processed' }).eq('shopify_event_id', activeEventId);
        }
        return new Response(JSON.stringify({ success: true, mode: 'product_update' }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }

    // TOPIC ROUTER: If it's a pure fulfillment create, handle lightweight tracking update
    if (topic === 'fulfillments/create') {
        const tracking_number = payload.tracking_numbers?.[0] || payload.tracking_number || null;
        const carrier_name = payload.tracking_company || null;
        const updateFields: Record<string, any> = { fulfillment_status: 'fulfilled' };
        if (tracking_number) updateFields.tracking_number = tracking_number;
        if (carrier_name) updateFields.carrier_name = carrier_name;

        const fulfilledLineItemIds = Array.isArray(payload.line_items)
            ? payload.line_items
                .map((li: any) => (li?.id !== null && li?.id !== undefined && String(li.id).trim() !== '') ? String(li.id).trim() : null)
                .filter(Boolean)
            : [];

        if (tracking_number || carrier_name) {
            if (fulfilledLineItemIds.length > 0) {
                const { data: updatedRows } = await supabase.from('sales_ledger')
                    .update(updateFields)
                    .eq('linked_order_id', String(payload.order_id))
                    .in('line_item_id', fulfilledLineItemIds)
                    .select('id');
                // Fallback for legacy rows whose line_item_id is NULL
                if (!updatedRows || updatedRows.length === 0) {
                    await supabase.from('sales_ledger')
                        .update(updateFields)
                        .eq('linked_order_id', String(payload.order_id));
                }
            } else {
                await supabase.from('sales_ledger')
                    .update(updateFields)
                    .eq('linked_order_id', String(payload.order_id));
            }
        }
        if (activeEventId) {
            await supabase.from('shopify_webhook_logs').update({ status: 'processed' }).eq('shopify_event_id', activeEventId);
        }
        return new Response(JSON.stringify({ success: true, mode: 'fulfillment_update' }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }

    // Default to full Order parsing
    const order = payload;

    // Supabase Admin Client already initialized at top of block
    // 1. Fetch alias mapping to convert Shopify SKUs to Internal Recipes
    const { data: aliases } = await supabase.from('storefront_aliases').select('*')
    const aliasMap: Record<string, string> = {}
    const titleMap: Record<string, string> = {}
    if (aliases) {
        aliases.forEach((a: any) => { 
            if (a.product_sku) aliasMap[a.product_sku] = a.recipe_item_uuid;
            if (a.shopify_sku) aliasMap[a.shopify_sku] = a.recipe_item_uuid;
            if (a.barcode_value) aliasMap[a.barcode_value] = a.recipe_item_uuid;
            
            if (a.shopify_sku && a.product_sku) titleMap[a.shopify_sku] = a.product_sku;
            if (a.barcode_value && a.product_sku) titleMap[a.barcode_value] = a.product_sku;
        })
    }

    // 1b. Load recipe + cost data to compute COGS server-side (mirrors browser calculateProductBreakdown)
    const [{ data: allRecipes }, { data: allCosts }] = await Promise.all([
        supabase.from('product_recipes').select('product_item_uuid,components,labor_time_mins,labor_rate_hr'),
        supabase.from('full_landed_costs').select('item_uuid,parcel_no,item_name,neogleamz_name,total_cost_weight,quantity,lot_multiplier')
    ]);

    // uuid → recipe components map
    const recipeByUuid: Record<string, any[]> = {};
    // uuid → labor map
    const laborByUuid: Record<string, { time: number; rate: number }> = {};
    if (allRecipes) {
        allRecipes.forEach((r: any) => {
            recipeByUuid[r.product_item_uuid] = r.components || [];
            laborByUuid[r.product_item_uuid] = { time: parseFloat(r.labor_time_mins) || 0, rate: parseFloat(r.labor_rate_hr) || 0 };
        });
    }

    // Build uuid -> name mapping for sub-assemblies (stored in full_landed_costs with parcel_no = 'RECIPE_AUTO')
    const subassemblyUuidMap: Record<string, string> = {};
    if (allCosts) {
        allCosts.forEach((c: any) => {
            if (c.parcel_no === 'RECIPE_AUTO' || c.parcel_no === 'ORPHAN_PARCEL') {
                const name = c.item_name || c.neogleamz_name;
                if (name) subassemblyUuidMap[name] = c.item_uuid;
            }
        });
    }

    // item_uuid → average unit cost map (weighted average across all purchase batches)
    const avgCostByUuid: Record<string, number> = {};
    if (allCosts) {
        const totals: Record<string, { sumCost: number; sumQty: number }> = {};
        allCosts.forEach((c: any) => {
            if (!c.item_uuid || c.parcel_no === 'RECIPE_AUTO' || c.parcel_no === 'ORPHAN_PARCEL') return;
            const qty = (parseFloat(c.quantity) || 1) * (parseFloat(c.lot_multiplier) || 1);
            const totalCost = parseFloat(c.total_cost_weight) || 0;
            if (!totals[c.item_uuid]) totals[c.item_uuid] = { sumCost: 0, sumQty: 0 };
            totals[c.item_uuid].sumCost += totalCost;
            totals[c.item_uuid].sumQty += qty;
        });
        Object.entries(totals).forEach(([uuid, t]) => {
            avgCostByUuid[uuid] = t.sumQty > 0 ? (t.sumCost / t.sumQty) : 0;
        });
    }

    // Recursive COGS resolver — mirrors window.calculateProductBreakdown
    const computeCogs = (recipeUuid: string, visited = new Set<string>()): number => {
        if (!recipeUuid || visited.has(recipeUuid)) return 0;
        const branch = new Set(visited);
        branch.add(recipeUuid);

        const components = recipeByUuid[recipeUuid] || [];
        let raw = 0;
        components.forEach((comp: any) => {
            const qty = parseFloat(comp.quantity || comp.qty) || 1;
            if (comp.item_key && comp.item_key.startsWith('RECIPE:::')) {
                // Sub-assembly
                const subName = comp.item_key.replace('RECIPE:::', '');
                const subUuid = comp.item_uuid || subassemblyUuidMap[subName] || aliases?.find((a: any) => 
                    a.product_sku === subName || a.product_sku === `RECIPE:::${subName}`
                )?.recipe_item_uuid;
                if (subUuid) {
                    raw += computeCogs(subUuid, branch) * qty;
                }
            } else if (comp.item_uuid && avgCostByUuid[comp.item_uuid]) {
                // Raw material
                raw += avgCostByUuid[comp.item_uuid] * qty;
            }
        });

        const labor = laborByUuid[recipeUuid]
            ? (laborByUuid[recipeUuid].time / 60) * laborByUuid[recipeUuid].rate
            : 0;

        return raw + labor;
    };


    // 2. Map Shopify Data to Neogleamz `sales_ledger` format
      const dateStr = order.created_at ? order.created_at.split('T')[0] : new Date().toISOString().split('T')[0];
      
      // Order level aggregations
      const ship = parseFloat(order.total_shipping_price_set?.shop_money?.amount || 0);
      const tax = parseFloat(order.total_tax) || 0;
      const tot = parseFloat(order.total_price) || 0;
      const balance = parseFloat(order.total_outstanding) || 0;
      const fee = (tot * 0.029) + 0.30; // Stripe/Shopify Payments Processing Rate

      const ledgerRows: any[] = [];
      const invUpdates: any[] = []; // Initialize invUpdates here
      const aliasUpsertPromises: any[] = []; // Track background alias upserts

      const orderIdStr = order.name || String(order.id); // Define orderIdStr here

      // Pre-calculate refunded quantities by line_item_id
      const refundedLineItems: Record<string, number> = {};
      if (order.refunds) {
          order.refunds.forEach((r: any) => {
              if (r.refund_line_items) {
                  r.refund_line_items.forEach((ri: any) => {
                      const liId = String(ri.line_item_id);
                      refundedLineItems[liId] = (refundedLineItems[liId] || 0) + (parseInt(ri.quantity) || 0);
                  });
              }
          });
      }

      // No API available to fetch exact payouts or historical tracking on initial order load.
      // System will fallback to estimated fees. Real tracking injected later via fulfillments/create webhook.
      const trueFee = fee;
      const truePayout = tot - trueFee;
      
      let trackNum = null;
      let carrName = null;
      if (order.fulfillments && order.fulfillments.length > 0) {
          const f = order.fulfillments[0];
          trackNum = f.tracking_numbers?.[0] || f.tracking_number || null;
          carrName = f.tracking_company || null;
      }

      // Shopify tags are a comma-separated string
      const tagsStr = String(order.tags || "");
      
      // Extract Label Cost: sum of every "Label:" / "Cost:" tag, parsed in integer cents
      // (e.g. "Label: 4.55, Cost: $5.00" -> 9.55). Converted to dollars once, here.
      const labelTag = parseLabelTagCents(tagsStr);
      const tagShippingCost = labelTag.cents / 100;

      // Extract Transaction Type (e.g. "Type: Warranty", "Type: Gift", "Type: Pre-Ship Exchange")
      let tagTransactionType: string | null = null;
      const typeMatch = tagsStr.match(/Type:\s*([A-Za-z\- \t]+)(?:,|$)/i);
      if (typeMatch && typeMatch[1]) {
          tagTransactionType = typeMatch[1].trim();
      }

      // extData shippingCost falls back to tag extraction if present
      const extData = { trackingNumber: trackNum, carrierName: carrName, shippingCost: tagShippingCost };
      const piiEmail = await hashPII(order.email);
      const piiPhone = await hashPII(order.phone || order.customer?.phone);
      const piiShipName = await hashPII(order.shipping_address?.name);
      const piiShipAddr = await hashPII(order.shipping_address?.address1);

      let orderLevelAssigned = false; // Ensure order-level fees go to the first ACTIVE row only

      if(order.line_items) {
        order.line_items.forEach((item: any, _index: any) => {
          const skuName = titleMap[item.sku] || titleMap[item.name] || titleMap[item.title] || item.title || item.name || item.sku;
          const qty = parseInt(item.quantity) || 1;
          const price = parseFloat(item.price) || 0;

          const lineItemId = (item.id !== null && item.id !== undefined && String(item.id).trim() !== '')
              ? String(item.id).trim()
              : null;
          const refundedQty = lineItemId ? (refundedLineItems[lineItemId] || 0) : 0;
          const netQty = Math.max(0, qty - refundedQty);
          // isReturned = this line item was fully returned/refunded (no net units remain)
          // qty_sold stays as the original qty (1) — the TYPE label explains the situation
          const isReturned = netQty === 0 && qty > 0;
          // isFirstActiveRow = the first non-returned item, which receives all order-level aggregates
          const isFirstActiveRow = !isReturned && !orderLevelAssigned;
          if (isFirstActiveRow) orderLevelAssigned = true;
          
          // Map to internal recipe name by checking SKU first, then full item name, then product title
          const internalName = aliasMap[item.sku] || aliasMap[skuName] || aliasMap[item.name] || aliasMap[item.title] || item.name || item.title;
          console.log(` -> Mapping SKU: [${skuName}] to Internal Recipe: [${internalName}]`);

          // Auto-upsert/register storefront alias mapping using official variant SKU
          if (item.sku) {
              const cleanItemSku = String(item.sku).trim();
              const targetSku = cleanItemSku;
              
              const itemTitle = (item.title === 'Default Title' || item.name.includes(item.title)) ? '' : ` - ${item.title}`;
              const fullTitle = `${item.name}${itemTitle}`.trim();

              const upsertPayload: any = {
                  product_sku: fullTitle || targetSku,
                  is_shopify_synced: true,
                  platform: 'Shopify Webhook',
                  shopify_sku: cleanItemSku || null
              };
              
              // Only inject barcode_value if it exists, explicitly preventing null overwrites
              if (item.barcode) {
                  upsertPayload.barcode_value = String(item.barcode).trim();
              }

              const aliasPromise = supabase.from('storefront_aliases').upsert(upsertPayload, { onConflict: 'shopify_sku' });
              aliasUpsertPromises.push(aliasPromise);
          }

          // Sum accurate discount allocations — only for active (non-returned) items
          let lineDiscount = 0;
          if (!isReturned && item.discount_allocations && item.discount_allocations.length > 0) {
            lineDiscount = item.discount_allocations.reduce((sum: any, d: any) => sum + parseFloat(d.amount || 0), 0);
          }

          // Order-level aggregates (fees, shipping, refunded amount) only go to the FIRST ACTIVE row.
          // Returned rows are purely informational — they carry no financial impact.
          const rowShip = isFirstActiveRow ? ship : 0;
          const rowTax = isFirstActiveRow ? tax : 0;
          const rowFee = isFirstActiveRow ? trueFee : 0;
          const rowBalance = isFirstActiveRow ? balance : 0;
          const rowCartTotal = isFirstActiveRow ? tot : 0;
          const rowPayout = isFirstActiveRow ? truePayout : 0;
          const rowActualShippingCost = isFirstActiveRow ? extData.shippingCost : 0;

          // Returned rows: subtotal = 0 (no revenue captured, item came back)
          // Active rows: subtotal = price * qty
          const subtotal = isReturned ? 0 : price * qty;

          // refunded_amount (order-level) is stored on returned rows AND on the first active (capture) row,
          // so amount-only partial refunds (no returned line) are recorded too. It is NOT deducted from the
          // stored net_profit here; the client forensic engine applies the concession once per order
          // (it takes the max across rows, so the duplicate on the capture row cannot double count).
          let orderTotalRefunded = parseFloat(order.total_refunded) || 0;
          if (orderTotalRefunded === 0 && order.refunds && order.refunds.length > 0) {
              order.refunds.forEach((r: any) => {
                  if (r.transactions) {
                      r.transactions.forEach((t: any) => {
                          if (t.kind === 'refund' && t.status === 'success') {
                              orderTotalRefunded += parseFloat(t.amount || 0);
                          }
                      });
                  }
              });
          }
          const rowRefundedAmount = (isReturned || isFirstActiveRow) ? orderTotalRefunded : 0;
          
          // Deduce Transaction Type Native Match
          let itemFulfill = String(item.fulfillment_status || "pending").trim().toLowerCase();
          if (itemFulfill === 'null' || itemFulfill === '') itemFulfill = 'pending';
          const fStat = String(order.financial_status || "").trim().toLowerCase();
          
          let tType = 'Standard';
          if (isReturned) {
              // Derive the refund label from the order tag to reflect why it was returned,
              // not just that it was restocked (it may have been defective, exchanged, etc.)
              if (tagTransactionType) {
                  tType = `Refunded - ${tagTransactionType}`;
              } else {
                  tType = 'Refunded - Restocked';
              }
          } else {
              if (tot === 0 && fStat !== 'refunded') {
                  tType = 'NEEDS ATTENTION';
              } else if (itemFulfill === 'pending' || itemFulfill === 'unfulfilled') {
                  // A paid, not-yet-shipped order is a normal pending sale -> stays 'Standard'.
                  // Genuine exchanges/warranties are set via the Shopify "Type:" tag override below.
                  if (fStat === 'refunded' || fStat === 'partially_refunded') tType = 'Cancelled';
              } else if (fStat === 'refunded' || fStat === 'partially_refunded') {
                  tType = 'Refund';
              }

              // Override deduction with Explicit Tag if present
              if (tagTransactionType) {
                  tType = tagTransactionType;
              }
          }

          const recipeUuidForRow = isUuid(internalName) ? internalName : null;
          const cogsAtSale = recipeUuidForRow ? computeCogs(recipeUuidForRow) * qty : 0;

          // Returned rows: net = -(cogs_at_sale) - (actual_shipping_cost) i.e. the true cost of the warranty/return.
          // Active rows: net = subtotal + shipping - discount - fees - label cost - cogs.
          // Sales tax is a pass-through owed to the state, never profit, so it is excluded from net.
          const net = isReturned
              ? -(cogsAtSale) - rowActualShippingCost
              : (subtotal + rowShip - lineDiscount - rowFee - rowActualShippingCost - cogsAtSale);

          ledgerRows.push({
            order_id: orderIdStr,
            line_item_id: lineItemId,
            sale_date: dateStr,
            storefront_sku: skuName,
            recipe_item_uuid: recipeUuidForRow,
            qty_sold: qty,
            actual_sale_price: price,
            cogs_at_sale: cogsAtSale,
            subtotal: subtotal,
            shipping: rowShip,
            taxes: rowTax,
            discount_code: '',
            discount_amount: lineDiscount,
            total: rowCartTotal,
            Source: order.source_name || 'API Event',
            'Outstanding Balance': rowBalance,
            transaction_fees: rowFee,
            net_profit: net,
            // EXTENDED ORDER DATA (NON-PII)
            financial_status: order.financial_status || null,
            fulfillment_status: order.fulfillment_status || null,
            cancelled_at: order.cancelled_at || null,
            cancel_reason: order.cancel_reason || null,
            lineitem_compare_at_price: parseFloat(item.compare_at_price) || 0,
            lineitem_fulfillment_status: item.fulfillment_status || null,
            tags: order.tags || null,
            currency: order.currency || null,
            shipping_method: order.shipping_lines && order.shipping_lines.length > 0 ? order.shipping_lines[0].title : null,
            shipping_city: order.shipping_address ? order.shipping_address.city : null,
            shipping_province: order.shipping_address ? order.shipping_address.province : null,
            shipping_zip: order.shipping_address ? order.shipping_address.zip : null,
            shipping_country: order.shipping_address ? order.shipping_address.country : null,
            payment_method: order.payment_gateway_names ? order.payment_gateway_names.join(', ') : null,
            risk_level: null,
            customer_email_hash: piiEmail,
            customer_phone_hash: piiPhone,
            shipping_name_hash: piiShipName,
            shipping_address_hash: piiShipAddr,
            refunded_amount: rowRefundedAmount,
            tracking_number: extData.trackingNumber,
            carrier_name: extData.carrierName,
            actual_shipping_cost: rowActualShippingCost,
            actual_payout: rowPayout,
            linked_order_id: String(order.id),
            transaction_type: tType,
            isFirstRow: isFirstActiveRow
          });

          invUpdates.push({
            item_key: `RECIPE:::${internalName}`,
            sold_qty_increment: netQty
          });
        });
      }

    // 3. Inject to Database (Race-Safe Upsert Loop with Monotonic Merge)
    const MAX_ATTEMPTS = 3;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { data: existingRecords } = await supabase
        .from('sales_ledger')
        .select('*')
        .eq('order_id', orderIdStr);

      const insertRows: any[] = [];
      const updatePromises: any[] = [];

      ledgerRows.forEach(baseRow => {
        const row = { ...baseRow };
        const existing = existingRecords?.find((e: any) =>
          String(e.order_id) === String(row.order_id) &&
          (e.line_item_id && row.line_item_id
            ? String(e.line_item_id) === String(row.line_item_id)
            : String(e.storefront_sku) === String(row.storefront_sku))
        );

        if (existing && existing.id) {
          // Adopt newly provided Shopify Label: tag shipping cost (> 0), otherwise preserve
          // manually entered or Billing CSV actual_shipping_cost from the DB.
          const dbShippingCost = row.actual_shipping_cost > 0
            ? row.actual_shipping_cost
            : (parseFloat(existing.actual_shipping_cost) || 0);
          const dbCogs = parseFloat(existing.cogs_at_sale) || row.cogs_at_sale || 0;

          // Recalculate Net Profit and Actual Payout preserving the database's cost data.
          const isReturnedRow = String(existing.transaction_type || '').startsWith('Refunded -') ||
            String(row.transaction_type || '').startsWith('Refunded -');
          const updatedNetProfit = isReturnedRow
            ? -(dbCogs) - (dbShippingCost)
            : row.subtotal + row.shipping - row.discount_amount - row.transaction_fees - dbShippingCost - dbCogs; // tax excluded (pass-through)
          const updatedPayout = isReturnedRow ? 0 : (row.total - row.transaction_fees);

          row.actual_shipping_cost = dbShippingCost;
          row.cogs_at_sale = dbCogs;
          row.net_profit = updatedNetProfit;
          row.actual_payout = updatedPayout;

          const updatePayload = { ...row };
          delete updatePayload.id;
          delete updatePayload.created_at;

          // Monotonic guards: never regress tracking, carrier, or fulfillment status from an out-of-order webhook
          if (updatePayload.tracking_number === null && existing.tracking_number !== null) delete updatePayload.tracking_number;
          if (updatePayload.carrier_name === null && existing.carrier_name !== null) delete updatePayload.carrier_name;
          if (
            String(existing.fulfillment_status || '').toLowerCase() === 'fulfilled' &&
            String(updatePayload.fulfillment_status || '').toLowerCase() !== 'fulfilled'
          ) {
            delete updatePayload.fulfillment_status;
          }
          if (
            String(existing.lineitem_fulfillment_status || '').toLowerCase() === 'fulfilled' &&
            String(updatePayload.lineitem_fulfillment_status || '').toLowerCase() !== 'fulfilled'
          ) {
            delete updatePayload.lineitem_fulfillment_status;
          }

          // Preserve manually-set transaction_type (e.g. 'Warranty', 'Post-ship exchange')
          if (
            existing.transaction_type &&
            existing.transaction_type !== 'Standard' &&
            existing.transaction_type !== 'Sale' &&
            existing.transaction_type !== 'Refunded - Restocked'
          ) {
            delete updatePayload.transaction_type;
          }

          updatePromises.push(supabase.from('sales_ledger').update(updatePayload).eq('id', existing.id));
        } else {
          insertRows.push(row);
        }
      });

      // Ghost Row Detection: Identify items physically removed from the order in Shopify
      const existingToCancel = existingRecords?.filter((e: any) =>
        !ledgerRows.some(r =>
          String(r.order_id) === String(e.order_id) &&
          (e.line_item_id && r.line_item_id
            ? String(r.line_item_id) === String(e.line_item_id)
            : String(r.storefront_sku) === String(e.storefront_sku))
        )
      );

      if (existingToCancel && existingToCancel.length > 0) {
        existingToCancel.forEach((ghost: any) => {
          updatePromises.push(
            supabase.from('sales_ledger')
              .update({
                transaction_type: 'Cancelled',
                net_profit: 0,
                actual_payout: 0,
                cogs_at_sale: 0,
                actual_shipping_cost: 0
              })
              .eq('id', ghost.id)
          );
        });
      }

      if (insertRows.length > 0) {
        const { error: insertErr } = await supabase.from('sales_ledger').insert(insertRows);
        if (insertErr) {
          if (insertErr.code === '23505' && attempt < MAX_ATTEMPTS - 1) {
            // Concurrent webhook won the race via idx_sales_ledger_order_line_item_unique;
            // re-read existing rows on next attempt and converge cleanly via UPDATE.
            console.warn(`[shopify-webhook] Unique constraint 23505 for ${orderIdStr} (attempt ${attempt + 1}/${MAX_ATTEMPTS}) — retrying merge.`);
            continue;
          }
          console.error("Insert Error", insertErr);
          if (activeEventId) await supabase.from('shopify_webhook_logs').update({ status: 'failed' }).eq('shopify_event_id', activeEventId);
          return new Response(JSON.stringify({ error: insertErr.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }
      }

      if (updatePromises.length > 0) {
        const results = await Promise.all(updatePromises);
        const firstError = results.find(r => r.error);
        if (firstError && firstError.error) {
          console.error("Update Error", firstError.error);
          if (activeEventId) await supabase.from('shopify_webhook_logs').update({ status: 'failed' }).eq('shopify_event_id', activeEventId);
          return new Response(JSON.stringify({ error: firstError.error.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }
      }

      break;
    }
    
    // Await all background storefront alias upserts
    if (aliasUpsertPromises.length > 0) {
        await Promise.all(aliasUpsertPromises).catch(err => {
            console.error("Failed to auto-sync storefront aliases in background:", err);
        });
    }

    // NOTE: Inventory updates via API edge function would require reading current qty and adding to it,
    // or utilizing a Postgres RPC function.

    if (activeEventId) {
        await supabase.from('shopify_webhook_logs').update({ status: 'processed' }).eq('shopify_event_id', activeEventId);
    }

    return new Response(JSON.stringify({ success: true, count: ledgerRows.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200
    })

  } catch (err: any) {
    console.error("Webhook Error", err)
    if (activeEventId) {
        const supabase = createClient(supabaseUrl, supabaseKey)
        await supabase.from('shopify_webhook_logs').update({ status: 'failed' }).eq('shopify_event_id', activeEventId);
    }
    return new Response(JSON.stringify({ error: err.message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
