/**
 * @jest-environment jsdom
 *
 * Ledger BACKFILL (assets/js/analytics-module.js, runFinancialBackfill), Batch 2 of feat/profit-numbers-fix.
 * Behavioural: the REAL engine and the REAL analytics-module run against a mocked Supabase client that records
 * every call chain. Plan: docs/plans/feat-profit-numbers-fix-pass2.md ("New tests/ledger-backfill.test.js").
 *
 * Rules pinned here:
 *  - every ledger row is updated by its OWN primary key: .eq('id', <row id>), exactly one call per row;
 *  - never an order + SKU match and never a "Refunded -%" exclusion (the legacy refund rows used to be skipped);
 *  - writer lock: an order that stores a REAL fee source keeps its fee (payload carries net_profit, no transaction_fees);
 *  - COGS snapshot rule unchanged: a missing snapshot is filled once, an existing one is never rewritten.
 *
 * The helper window.feePersistFields comes from the engine (parallel builder). If the loaded engine does not have it
 * yet, a stub that follows the plan's contract is installed so this file can still run (the real one is used as
 * soon as it exists).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ANALYTICS_SRC = fs.readFileSync(path.join(ROOT, 'assets/js/analytics-module.js'), 'utf8');

const LIVE_COST = { A: 20.00, B: 10.00, C: 25.00 };
const REAL = ['shopify_order_tx', 'shopify_balance_tx', 'channel_report'];

let calls; // one entry per update chain: { table, payload, eqs: [[col, val]], nots: [[...]] }

function makeClient() {
    return {
        from: (table) => ({
            update: (payload) => {
                const rec = { table, payload, eqs: [], nots: [], likes: [] };
                calls.push(rec);
                const chain = {
                    eq: (col, val) => { rec.eqs.push([col, val]); return chain; },
                    not: (...a) => { rec.nots.push(a); return chain; },
                    like: (...a) => { rec.likes.push(a); return chain; },
                    then: (resolve, reject) => Promise.resolve({ data: null, error: null }).then(resolve, reject)
                };
                return chain;
            }
        })
    };
}

let idSeq = 0;
function row(over) {
    idSeq += 1;
    return {
        id: `11111111-0000-0000-0000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#BF',
        line_item_id: null,
        transaction_type: 'Standard',
        Source: 'web',
        storefront_sku: 'SKU-X',
        fulfillment_status: 'fulfilled',
        lineitem_fulfillment_status: 'fulfilled',
        'Outstanding Balance': 0,
        internal_recipe_name: 'A',
        qty_sold: 1,
        actual_sale_price: 50,
        discount_amount: 0,
        shipping: 0,
        taxes: 0,
        total: 50,
        refunded_amount: 0,
        actual_shipping_cost: 0,
        cogs_at_sale: 20,
        transaction_fees: 0,
        net_profit: 0,
        ...over
    };
}

beforeAll(() => {
    document.body.innerHTML = '<div id="syncProgressTerminal"></div>';
    window.sysLog = jest.fn();
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn((name) => LIVE_COST[name] || 0);
    // Contract stub (plan: feePersistFields returns {} when any row carries a REAL fee_source, else { transaction_fees: fee }).
    if (typeof window.feePersistFields !== 'function') {
        window.feePersistFields = (rows, fee) => (
            (rows || []).some(r => r && REAL.includes(r.fee_source)) ? {} : { transaction_fees: fee }
        );
    }
    window.setMasterStatus = jest.fn();
    window.setSysProgress = jest.fn();
    window.syncTrace = jest.fn();
    window.billingTrace = jest.fn();
    window.loadData = jest.fn(async () => {});
    window.confirm = jest.fn(() => true);
    window.eval(ANALYTICS_SRC + '\n;window.__runBackfill = runFinancialBackfill;');
    window.renderAnalyticsDashboard = jest.fn();
});

beforeEach(() => {
    calls = [];
    window.supabaseClient = makeClient();
    window.sysLog.mockClear();
});

async function runBackfill(rows) {
    window.salesDB = rows;
    await window.__runBackfill('sales');
}

describe('BACKFILL matches every row by its own id', () => {
    test('a legacy "Refunded -" row with no line id is updated by id (it used to be skipped)', async () => {
        const normal = row({ order_id: '#BF-1', line_item_id: 'L1', storefront_sku: 'SKU-A' });
        const legacyRefund = row({
            order_id: '#BF-1', line_item_id: null, storefront_sku: 'SKU-B', transaction_type: 'Refunded - Return',
            refunded_amount: 50
        });
        await runBackfill([normal, legacyRefund]);

        const forRefund = calls.filter(c => c.eqs.some(([col, v]) => col === 'id' && v === legacyRefund.id));
        expect(forRefund).toHaveLength(1);
        expect(forRefund[0].eqs).toEqual([['id', legacyRefund.id]]);
        expect(forRefund[0].payload).toHaveProperty('net_profit');
    });

    test('exactly one update per row, each only by id; no order + SKU match, no Refunded exclusion', async () => {
        const rows = [
            row({ order_id: '#BF-2', line_item_id: 'L1', storefront_sku: 'SKU-A', actual_sale_price: 30, total: 30 }),
            row({ order_id: '#BF-2', line_item_id: 'L2', storefront_sku: 'SKU-A', actual_sale_price: 20, total: 20 }),
            row({ order_id: '#BF-3', line_item_id: null, storefront_sku: 'SKU-C', total: 50 }),
            row({ order_id: '#BF-4', line_item_id: null, storefront_sku: 'SKU-D', transaction_type: 'Refunded - Return', refunded_amount: 50 })
        ];
        await runBackfill(rows);

        expect(calls).toHaveLength(rows.length);
        rows.forEach((r) => {
            const mine = calls.filter(c => c.eqs.length === 1 && c.eqs[0][0] === 'id' && c.eqs[0][1] === r.id);
            expect(mine).toHaveLength(1);
        });
        calls.forEach((c) => {
            expect(c.table).toBe('sales_ledger');
            expect(c.eqs.map(e => e[0])).toEqual(['id']);
            expect(c.nots).toEqual([]);
            expect(c.likes).toEqual([]);
        });
    });
});

describe('BACKFILL writer lock', () => {
    test('an order with a real fee source keeps its fee: payloads carry net_profit but no transaction_fees', async () => {
        const realRow = row({
            order_id: '#BF-5', line_item_id: 'L1', storefront_sku: 'SKU-A', actual_sale_price: 60, total: 60,
            fee_source: 'shopify_order_tx', transaction_fees: 2.75
        });
        const siblingRow = row({ order_id: '#BF-5', line_item_id: 'L2', storefront_sku: 'SKU-B', actual_sale_price: 40, total: 40 });
        await runBackfill([realRow, siblingRow]);

        expect(calls).toHaveLength(2);
        calls.forEach((c) => {
            expect(c.payload).toHaveProperty('net_profit');
            expect(c.payload).not.toHaveProperty('transaction_fees');
            expect(c.payload).not.toHaveProperty('fee_source');
            expect(c.payload).not.toHaveProperty('refunded_tax');
        });
    });

    test('an order with no real fee source still gets the rounded estimated fee', async () => {
        const r = row({ order_id: '#BF-6', line_item_id: 'L1', storefront_sku: 'SKU-A', fee_source: 'estimated', transaction_fees: 0 });
        await runBackfill([r]);

        expect(calls).toHaveLength(1);
        expect(calls[0].payload).toHaveProperty('transaction_fees');
        expect(calls[0].payload.transaction_fees).toBe(Math.round(calls[0].payload.transaction_fees * 100) / 100);
        expect(calls[0].payload.transaction_fees).toBeGreaterThan(0);
    });
});

describe('BACKFILL COGS snapshot rule is unchanged', () => {
    test('a missing snapshot is filled with the engine line cost; an existing one is never rewritten', async () => {
        const missing = row({ order_id: '#BF-7', line_item_id: 'L1', storefront_sku: 'SKU-A', cogs_at_sale: null, internal_recipe_name: 'B' });
        const frozen = row({ order_id: '#BF-8', line_item_id: 'L1', storefront_sku: 'SKU-A', cogs_at_sale: 20, internal_recipe_name: 'C' });
        await runBackfill([missing, frozen]);

        // Matched by id (new) or by order (old), so this pin holds before and after the match fix; each order has one row.
        const forRow = (r) => calls.find(c => c.eqs.some(([col, v]) => (col === 'id' && v === r.id) || (col === 'order_id' && v === r.order_id)));
        expect(forRow(missing).payload.cogs_at_sale).toBe(10);
        expect(forRow(frozen).payload).not.toHaveProperty('cogs_at_sale');
    });
});

describe('BACKFILL source pins', () => {
    test('writes go through feePersistFields; no direct transaction_fees object literal in the payload', () => {
        expect(ANALYTICS_SRC).toMatch(/feePersistFields\(/);
        expect(ANALYTICS_SRC).not.toMatch(/backfillPayload\s*=\s*\{\s*transaction_fees/);
        expect(ANALYTICS_SRC).not.toMatch(/Refunded -%/);
    });
});
