/**
 * @jest-environment jsdom
 *
 * PROFIT FORENSICZ Phase 1 - journal builder, scope math, CSV guard, security self-check and dialog behavior.
 * Loads the REAL engine, the REAL profit-forensicz-module.js, the REAL sales-module.js (as a classic script,
 * so renderSalesTable computes the real hub totals) and the REAL dialog markup extracted from index.html
 * between the PF:BEGIN / PF:END sentinels. No copy of any production logic lives in this file.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MODULE_SRC = read('assets/js/profit-forensicz-module.js');
const INDEX_HTML = read('index.html');
const DELEGATOR_SRC = read('assets/js/system-event-delegator.js');
const PF_BLOCK = INDEX_HTML.slice(INDEX_HTML.indexOf('<!-- PF:BEGIN -->'), INDEX_HTML.indexOf('<!-- PF:END -->') + '<!-- PF:END -->'.length);
// The REAL STATZ hub label-cost row (B4f), taken from index.html so the markup itself is under test.
const HUB_LABEL_ROW = (INDEX_HTML.match(/<div class="kpi-row" id="statStatzLabelRow"[^>]*>[\s\S]*?<\/div>/) || [''])[0];
// The REAL ORDERZ ACTUAL NET button (B3.1), taken from index.html; null until it is repointed to PROFIT FORENSICZ.
const ACTUAL_NET_BTN = (INDEX_HTML.match(/<button[^>]*data-pf-lens="net"[^>]*>ACTUAL NET<\/button>/) || [null])[0];

const LIVE_COST = { A: 20.00, B: 10.00, C: 25.00 };
const FAULT_ORDER_ID = '#FX-RES'; // the one order given a simulated engine fault (see beforeAll)
let PF;

beforeAll(() => {
    document.body.innerHTML = PF_BLOCK + '<div id="salesTableWrap"></div><div id="statStatzRev">--</div><div id="statStatzNet">--</div><div id="statStatzRoi">--</div><div id="statStatzAvgProf">--</div><div id="statStatzRawExp">--</div><div id="statOrderzTotal"></div><div id="statOrderzUnits"></div><div id="statOrderzShopify"></div><div id="statOrderzAon"></div><div id="statOrderzBurden"></div>' + HUB_LABEL_ROW;
    window.sysLog = jest.fn();
    window.currentSalesSort = { column: 'd', direction: 'desc' };
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn((name) => LIVE_COST[name] || 0);
    // Test-only fault injection ("simulated engine fault"): the real engine runs first, then order #FX-RES
    // gets +$100.00 on its first row's net so the non-reconciling UI paths (noreconcile flag, X-Ray warning,
    // Closes n/N) stay covered now that the real engine closes every fixture. Wrapping the window function
    // reaches both processRows() below and the real renderSalesTable(). Every other order is untouched.
    const realEngine = window.runForensicAccounting;
    window.runForensicAccounting = function (rows, opts) {
        const out = opts === undefined ? realEngine(rows) : realEngine(rows, opts); // the live pass may pass { header }
        if (out.length && out[0].order_id === FAULT_ORDER_ID) out[0].net += 100; // simulated engine fault
        return out;
    };
    // Real sales-module as a classic script so renderSalesTable (module-local in CommonJS) is reachable.
    window.eval(read('assets/js/sales-module.js') + '\n;window.__renderSalesTableForTest = renderSalesTable;');
    require('../assets/js/profit-forensicz-module.js');
    PF = window.ProfitForensicz;
    // The REAL delegator: clicks and input events reach the module only through data-click / data-input tokens.
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));

    // jsdom gaps: native <dialog> modal API, scrollIntoView, IntersectionObserver.
    const proto = window.HTMLDialogElement ? window.HTMLDialogElement.prototype : window.HTMLElement.prototype;
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function (rv) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        if (rv !== undefined) this.returnValue = rv;
        this.dispatchEvent(new window.Event('close'));
    };
    window.Element.prototype.scrollIntoView = function () {};
});

// Phase 3 Batch 3 (plan docs/plans/feat-profit-forensicz-phase-3-pass3.md): the engine's ship-to state store is shared by
// the whole file, so every test starts from 'unloaded' (test-only reset seam) with the state-only read stubbed, so no
// test reaches a mock database client by accident. States are seeded only through the engine's own
// applySalesOrderShipStatesResult (seedShipStates).
let realShipStateRead = null;
beforeEach(() => {
    if (realShipStateRead === null) realShipStateRead = window.refreshSalesOrderShipStates;
    window.__resetSalesOrderShipStatesForTest();
    window.refreshSalesOrderShipStates = jest.fn(async () => ({ ok: true, skipped: 'covered' }));
});
/** Seeds the ship-to state store (status 'ok') with [orderId, code] pairs through the real engine apply. */
function seedShipStates(pairs) {
    return window.applySalesOrderShipStatesResult({ data: pairs.map((p) => ({ order_id: p[0], ship_state: p[1] })), error: null });
}

// ---------- fixtures (same inputs as tests/forensic-engine.test.js; expectations are asserted against the journal) ----------
let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-0000-0000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#FX', line_item_id: null, transaction_type: 'Standard', Source: 'web',
        fulfillment_status: 'fulfilled', lineitem_fulfillment_status: 'fulfilled', 'Outstanding Balance': 0,
        internal_recipe_name: 'A', storefront_sku: 'SKU-A', qty_sold: 1, actual_sale_price: 0, discount_amount: 0,
        shipping: 0, taxes: 0, total: 0, refunded_amount: 0, actual_shipping_cost: 0, cogs_at_sale: null,
        sale_date: '2026-03-01',
        ...over
    };
}
const FX = {
    'FX-1': () => [line({ internal_recipe_name: 'C', actual_sale_price: 100, discount_amount: 10, shipping: 8, taxes: 5, total: 103, cogs_at_sale: 20.00, actual_shipping_cost: 6.50, sale_date: '2026-01-15' })],
    'FX-2a': () => [line({ actual_sale_price: 100, qty_sold: 2, total: 200, cogs_at_sale: null, actual_shipping_cost: 7.00, sale_date: '2026-02-10' })],
    'FX-3': () => [
        line({ transaction_type: 'Gift', actual_sale_price: 25, discount_amount: 25, total: 0, cogs_at_sale: 8.00, actual_shipping_cost: 5.00, line_item_id: '3001', sale_date: '2026-02-20' }),
        line({ actual_sale_price: 80, shipping: 6, taxes: 4, total: 90, cogs_at_sale: 30.00, actual_shipping_cost: 0, line_item_id: '3002', sale_date: '2026-02-20' })
    ],
    'FX-4': () => [
        line({ transaction_type: 'Pre-Ship Exchange', actual_sale_price: 100, shipping: 7, total: 107, lineitem_fulfillment_status: 'pending', cogs_at_sale: 20, actual_shipping_cost: 0, sale_date: '2026-03-05' }),
        line({ transaction_type: 'Exchange Replacement', actual_sale_price: 80, total: 0, cogs_at_sale: 15, actual_shipping_cost: 6, sale_date: '2026-03-05' })
    ],
    'FX-5': () => [
        line({ transaction_type: 'Post-Ship Exchange', actual_sale_price: 100, shipping: 7, total: 107, cogs_at_sale: 20, actual_shipping_cost: 6, sale_date: '2026-03-08' }),
        line({ transaction_type: 'Exchange Replacement', actual_sale_price: 100, total: 0, cogs_at_sale: 20, actual_shipping_cost: 6, sale_date: '2026-03-08' })
    ],
    'FX-6': () => [line({ transaction_type: 'IGNORE', actual_sale_price: 50, shipping: 5, total: 55, refunded_amount: 55, actual_shipping_cost: 4, cogs_at_sale: 10, sale_date: '2026-03-09' })],
    'FX-7': () => [line({ transaction_type: 'Refund', actual_sale_price: 100, shipping: 8, taxes: 6, total: 114, refunded_amount: 30, actual_shipping_cost: 6, cogs_at_sale: 20, sale_date: '2026-03-12' })],
    'FX-8': () => [line({ Source: 'eBay', actual_sale_price: 50, total: 50, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-15' })],
    'FX-9': () => [line({ actual_sale_price: 60, total: 60, actual_shipping_cost: 0, cogs_at_sale: 15, sale_date: '2026-03-18' })],
    'FX-10': () => [line({ transaction_type: 'Gift', actual_sale_price: 40, discount_amount: 40, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-20' })],
    'FX-11': () => [line({ transaction_type: 'Warranty', actual_sale_price: 100, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-22' })],
    // Same rows as FX-11. Since Batch 1 (D21) the real engine closes FX-11, so FX-RES keeps the
    // "does not reconcile" UI paths covered through a test-only "simulated engine fault" (+$100.00 net,
    // see FAULT_ORDER_ID below). It is the only fixture with a non-zero residual.
    'FX-RES': () => [line({ transaction_type: 'Warranty', actual_sale_price: 100, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-22' })],
    // Batch 1 fixtures (same inputs as tests/forensic-engine.test.js; plan feat-profit-numbers-fix-pass1.md).
    'FX-D19a-1': () => [
        line({ transaction_type: 'Refunded - Warranty', line_item_id: '1', actual_sale_price: 80, discount_amount: 8, total: 0, cogs_at_sale: 20 }),
        line({ line_item_id: '2', actual_sale_price: 80, discount_amount: 8, total: 144, cogs_at_sale: 20 })
    ],
    'FX-D19a-2': () => [
        line({ transaction_type: 'Refunded - Warranty', line_item_id: '1', actual_sale_price: 140, discount_amount: 21, shipping: 7, total: 211, refunded_amount: 34, actual_shipping_cost: 20, cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 85, total: 0, actual_shipping_cost: 6.50, cogs_at_sale: 19 })
    ],
    'FX-D19a-3': () => [line({ transaction_type: 'Refunded - Restocked', actual_sale_price: 140, total: 140, refunded_amount: 140, actual_shipping_cost: 24, cogs_at_sale: 10 })],
    'FX-D19a-4': () => [line({ transaction_type: 'Refunded - Scrapped', actual_sale_price: 50, total: 50, refunded_amount: 0, actual_shipping_cost: 4, cogs_at_sale: 12 })],
    'FX-D19a-5': () => [line({ transaction_type: 'Refunded - Scrapped', actual_sale_price: 50, total: 50, refunded_amount: 60, actual_shipping_cost: 4, cogs_at_sale: 12 })],
    'FX-D19a-6': () => [
        line({ line_item_id: '1', actual_sale_price: 100, total: 100, cogs_at_sale: 20 }),
        line({ transaction_type: 'Cancelled', line_item_id: '2', actual_sale_price: 50, total: 0, refunded_amount: 50, cogs_at_sale: 10 })
    ],
    'FX-D19b-1': () => [
        line({ transaction_type: 'Post-Ship Exchange', line_item_id: '1', actual_sale_price: 140, discount_amount: 18, shipping: 10, total: 262, actual_shipping_cost: 24, cogs_at_sale: 20 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 6, cogs_at_sale: 28 })
    ],
    'FX-D19b-4': () => [
        line({ transaction_type: 'Post-Ship Exchange', line_item_id: '1', actual_sale_price: 13, discount_amount: 13, total: 0, cogs_at_sale: 0 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 50, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })
    ],
    'FX-D19b-5': () => [
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '5001', actual_sale_price: 100, total: 100, lineitem_fulfillment_status: 'pending', cogs_at_sale: 20 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '5002', actual_sale_price: 60, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '5003', actual_sale_price: 60, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })
    ],
    'FX-D19c-1': () => [
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, shipping: 7, total: 267, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 28 })
    ],
    'FX-D19c-2': () => [
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, discount_amount: 13, shipping: 7, total: 254, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 28 })
    ],
    'FX-D20-1': () => [
        line({ transaction_type: 'Gift', line_item_id: '1', actual_sale_price: 25, discount_amount: 25, total: 100, actual_shipping_cost: 0, cogs_at_sale: 8 }),
        line({ line_item_id: '2', actual_sale_price: 100, total: 0, actual_shipping_cost: 6, cogs_at_sale: 20 })
    ],
    'FX-D20-2': () => [line({ internal_recipe_name: 'Z', actual_sale_price: 0, total: 100 })],
    'FX-D21-2': () => [line({ transaction_type: 'Gift', actual_sale_price: 40, discount_amount: 10, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })],
    'FX-D21-3': () => [line({ transaction_type: 'Warranty', actual_sale_price: 100, shipping: 6, total: 6, actual_shipping_cost: 5, cogs_at_sale: 10 })]
};
const GLOBAL_IDS = ['FX-1', 'FX-2a', 'FX-3', 'FX-4', 'FX-5', 'FX-6', 'FX-7', 'FX-8', 'FX-9', 'FX-10'];

/** Raw ledger rows for the given fixtures, one distinct order_id per fixture. */
function rawRows(ids) {
    const out = [];
    ids.forEach((id) => FX[id]().forEach((r) => out.push({ ...r, order_id: '#' + id })));
    return out;
}
/** Same grouping + engine call as renderSalesTable, without the table render. */
function processRows(raw) {
    const groups = new Map();
    raw.forEach((r) => { if (!groups.has(r.order_id)) groups.set(r.order_id, []); groups.get(r.order_id).push({ ...r }); });
    const out = [];
    groups.forEach((g) => out.push(...window.runForensicAccounting(g)));
    return out;
}
const engineNetCents = (processed) => processed.reduce((s, r) => s + Math.round(r.net * 100), 0);

const sumEntries = (journal, orderIdx) => journal.entries.filter((e) => e.orderIdx === orderIdx).reduce((s, e) => s + e.cents, 0);
const bucketSum = (journal, orderIdx, ...buckets) => journal.entries.filter((e) => e.orderIdx === orderIdx && buckets.includes(e.bucket)).reduce((s, e) => s + e.cents, 0);
const orderOf = (journal, id) => journal.orders.find((o) => o.orderId === id);

// ---------- journal invariants ----------
describe('Journal: per-order and global reconciliation', () => {
    test('every fixture: sum of journal entries (incl. RESIDUAL) equals the engine net in cents', () => {
        Object.keys(FX).forEach((id) => {
            const processed = processRows(rawRows([id]));
            const j = PF.buildProfitJournal(processed);
            expect(j.orders).toHaveLength(1);
            expect(sumEntries(j, 0)).toBe(engineNetCents(processed));
            expect(j.orders[0].engineNetCents).toBe(engineNetCents(processed));
        });
    });

    test('identities hold per order: charges, gross and net rebuild from bucket entries', () => {
        Object.keys(FX).forEach((id) => {
            const j = PF.buildProfitJournal(processRows(rawRows([id])));
            const o = j.orders[0];
            const charges = bucketSum(j, 0, 'PRODUCT_SALES', 'DISCOUNTS', 'SHIPPING_COLLECTED', 'TAX_COLLECTED', 'EXCHANGE_CREDIT');
            expect(o.cents.charges).toBe(charges);
            expect(o.cents.gross).toBe(charges + bucketSum(j, 0, 'REFUNDS', 'TAX_PASSTHROUGH'));
            expect(o.cents.net).toBe(o.cents.gross + bucketSum(j, 0, 'PROCESSING_FEES', 'LABEL_POSTAGE', 'COGS', 'RESIDUAL'));
            expect(o.cents.residual).toBe(bucketSum(j, 0, 'RESIDUAL'));
            expect(o.cents.fees).toBe(bucketSum(j, 0, 'PROCESSING_FEES'));
            expect(o.cents.postage).toBe(bucketSum(j, 0, 'LABEL_POSTAGE'));
            expect(o.cents.cogs).toBe(bucketSum(j, 0, 'COGS'));
        });
    });

    test('RESIDUAL entry is always emitted last and is zero for every fixture except the simulated fault FX-RES', () => {
        Object.keys(FX).forEach((id) => {
            const j = PF.buildProfitJournal(processRows(rawRows([id])));
            expect(j.entries[j.entries.length - 1].bucket).toBe('RESIDUAL');
            expect(j.orders[0].cents.residual).toBe(id === 'FX-RES' ? 10000 : 0);
        });
    });

    test('plan 9.2 expected cents: FX-1, FX-7, FX-11 (closes since Batch 1 D21), FX-RES (simulated fault)', () => {
        const fx1 = PF.buildProfitJournal(processRows(rawRows(['FX-1']))).orders[0];
        expect(fx1.cents).toEqual({ charges: 10300, refunds: 0, taxPassthrough: -500, gross: 9800, fees: -329, postage: -650, cogs: -2000, net: 6821, residual: 0 });
        expect(fx1.basis).toEqual({ fees: 'Estimated', postage: 'Recorded', cogs: 'Snapshot' });
        const fx7 = PF.buildProfitJournal(processRows(rawRows(['FX-7']))).orders[0];
        expect(fx7.cents).toEqual({ charges: 11400, refunds: -3000, taxPassthrough: -442, gross: 7958, fees: -361, postage: -600, cogs: -2000, net: 4997, residual: 0 });
        const fx11 = PF.buildProfitJournal(processRows(rawRows(['FX-11']))).orders[0];
        expect(fx11.cents).toEqual({ charges: 0, refunds: 0, taxPassthrough: 0, gross: 0, fees: 0, postage: -500, cogs: -1000, net: -1500, residual: 0 });
        expect(fx11.flags).not.toContain('noreconcile');
        const fxr = PF.buildProfitJournal(processRows(rawRows(['FX-RES']))).orders[0];
        expect(fxr.flags).toEqual(expect.arrayContaining(['noreconcile']));
        expect(fxr.cents.gross).toBe(0);
        expect(fxr.cents.net).toBe(8500);
        expect(fxr.cents.residual).toBe(10000);
    });

    test('Batch 1 journal cents: D19a (#1014 shape), D19b (#1017 shape), D19c+D19b (#1019 shape), D20, D21', () => {
        const c = (id) => PF.buildProfitJournal(processRows(rawRows([id]))).orders[0].cents;
        expect(c('FX-D19a-1')).toEqual({ charges: 14400, refunds: 0, taxPassthrough: 0, gross: 14400, fees: -448, postage: 0, cogs: -4000, net: 9952, residual: 0 });
        expect(c('FX-D19a-2')).toEqual({ charges: 21100, refunds: -3400, taxPassthrough: 0, gross: 17700, fees: -642, postage: -2650, cogs: -4700, net: 9708, residual: 0 });
        expect(c('FX-D19a-3')).toEqual({ charges: 14000, refunds: -14000, taxPassthrough: 0, gross: 0, fees: -436, postage: -2400, cogs: 0, net: -2836, residual: 0 });
        expect(c('FX-D19b-1')).toEqual({ charges: 13200, refunds: 0, taxPassthrough: 0, gross: 13200, fees: -413, postage: -3000, cogs: -2800, net: 6987, residual: 0 });
        expect(c('FX-D19c-2')).toEqual({ charges: 12400, refunds: 0, taxPassthrough: 0, gross: 12400, fees: -390, postage: -750, cogs: -2800, net: 8460, residual: 0 });
        expect(c('FX-D20-1')).toEqual({ charges: 10000, refunds: 0, taxPassthrough: 0, gross: 10000, fees: -320, postage: -600, cogs: -2800, net: 6280, residual: 0 });
        expect(c('FX-D21-3')).toEqual({ charges: 600, refunds: 0, taxPassthrough: 0, gross: 600, fees: -47, postage: -500, cogs: -1000, net: -947, residual: 0 });
        // A refund-loss line now emits its own product-sales entry and the order shows the refund.
        const j = PF.buildProfitJournal(processRows(rawRows(['FX-D19a-2'])));
        expect(j.entries.filter((e) => e.bucket === 'PRODUCT_SALES').reduce((a, e) => a + e.cents, 0)).toBe(22500);
        expect(j.entries.filter((e) => e.bucket === 'REFUNDS').reduce((a, e) => a + e.cents, 0)).toBe(-3400);
    });

    test('Batch 1 seeded exchange-heavy orders: Σ journal entries equals engine net and identities hold', () => {
        const rand = mulberry32(20261226);
        const pick = (arr) => arr[Math.floor(rand() * arr.length)];
        const money = (max) => Math.round(rand() * max * 100) / 100;
        const types = ['Standard', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange', 'Exchange Replacement', 'Exchange Replacement', 'Refunded - Warranty', 'Refunded - Scrapped', 'Refunded - Restocked', 'Gift', 'Warranty', 'Cancelled'];
        const raw = [];
        for (let n = 0; n < 200; n++) {
            const count = 2 + Math.floor(rand() * 4);
            for (let k = 0; k < count; k++) {
                raw.push(line({
                    order_id: `#XJ${n}`, line_item_id: pick([null, String(2000 + k)]), transaction_type: pick(types),
                    lineitem_fulfillment_status: pick(['fulfilled', 'pending']), qty_sold: 1 + Math.floor(rand() * 2),
                    actual_sale_price: money(150), discount_amount: rand() < 0.3 ? money(20) : 0,
                    shipping: k === 0 ? money(12) : 0, taxes: k === 0 ? money(9) : 0, total: rand() < 0.5 ? money(300) : 0,
                    refunded_amount: rand() < 0.3 ? money(120) : 0, actual_shipping_cost: pick([0, 5, 7.57]),
                    tracking_number: pick([`TRK${n}`, `TRK${n}`, null, '']), cogs_at_sale: rand() < 0.6 ? money(40) : null
                }));
            }
        }
        const processed = processRows(raw);
        const j = PF.buildProfitJournal(processed);
        expect(j.orders).toHaveLength(200);
        j.orders.forEach((o) => {
            expect(sumEntries(j, o.idx)).toBe(o.engineNetCents);
            expect(o.cents.gross).toBe(o.cents.charges + o.cents.refunds + o.cents.taxPassthrough);
            // Constrained shape (shipping on one row, no voided row): the order must close to the cent.
            if (!o.typeKeys.includes('Cancelled')) expect(o.cents.residual).toBe(0);
        });
    });

    test('global dataset: bridge cents, kept units, ratios, closes and flag counts', () => {
        const processed = processRows(rawRows(GLOBAL_IDS));
        const j = PF.buildProfitJournal(processed);
        const s = j.summary;
        expect(s.cents).toEqual({ charges: 83100, refunds: -3000, taxPassthrough: -1342, gross: 78758, fees: -3669, postage: -5250, cogs: -18800, net: 51039, residual: 0 });
        expect(s.cents.charges + s.cents.refunds).toBe(80100); // customer charges after refunds (headline base incl. tax)
        expect(s.unitsKept).toBe(9);
        expect(Math.round(s.cents.net / s.unitsKept)).toBe(5671);
        expect(((s.cents.net / -s.cents.cogs) * 100).toFixed(1)).toBe('271.5');
        // Global Σ journal == Σ engine net.
        expect(j.orders.reduce((a, o) => a + sumEntries(j, o.idx), 0)).toBe(engineNetCents(processed));
        expect(s.orderCount).toBe(GLOBAL_IDS.length);
        expect(s.closesCount).toBe(GLOBAL_IDS.length);
        expect(s.flagCounts.nolabel).toBe(1);   // FX-9 only
        expect(s.flagCounts.lost).toBe(1);      // FX-10
        expect(s.flagCounts.noreconcile).toBe(0);
        // Snapshot/fallback split: FX-2a is the only live-cost row.
        expect(s.cogsFallbackCents).toBe(4000);
        expect(s.cogsSnapshotCents + s.cogsFallbackCents).toBe(-s.cents.cogs);
    });

    test('headline per $100 uses largest remainder and adds up to exactly $100.00', () => {
        const j = PF.buildProfitJournal(processRows(rawRows(GLOBAL_IDS)));
        const hp = PF.headlineParts(j.summary.cents, j.summary.unitsKept);
        const by = Object.fromEntries(hp.rows.map((r) => [r.key, r.cents]));
        expect(by).toEqual({ tax: 168, fees: 458, postage: 655, cogs: 2347, kept: 6372 });
        expect(hp.rows.reduce((a, r) => a + r.cents, 0)).toBe(10000);
    });

    test('empty input and all-IGNORE input produce a closed, zero journal', () => {
        const empty = PF.buildProfitJournal([]);
        expect(empty.orders).toHaveLength(0);
        expect(empty.summary.cents.net).toBe(0);
        const ign = PF.buildProfitJournal(processRows(rawRows(['FX-6'])));
        expect(ign.orders[0].cents).toEqual({ charges: 0, refunds: 0, taxPassthrough: 0, gross: 0, fees: 0, postage: 0, cogs: 0, net: 0, residual: 0 });
    });

    test('the builder does not mutate the engine rows', () => {
        const processed = processRows(rawRows(GLOBAL_IDS));
        const snapshot = JSON.stringify(processed);
        PF.buildProfitJournal(processed);
        expect(JSON.stringify(processed)).toBe(snapshot);
    });
});

describe('Hub parity: real renderSalesTable totals equal the journal', () => {
    test('hub values (grossExTax, net, cogs, unitsKept, ratios) equal the modal lens values to the cent', () => {
        window.salesDB = rawRows(GLOBAL_IDS);
        window.__renderSalesTableForTest();
        const t = window.salesEngineTotals;
        const j = PF.buildProfitJournal(window.processedSalesDB);
        const c = j.summary.cents;
        expect(Math.round(t.grossExTax * 100)).toBe(c.gross);
        expect(Math.round(t.net * 100)).toBe(c.net);
        expect(Math.round(t.cogs * 100)).toBe(-c.cogs);
        expect(t.unitsKept).toBe(j.summary.unitsKept);
        expect(Math.round(t.taxCollected * 100) - Math.round(t.taxRefunded * 100)).toBe(-c.taxPassthrough);
        expect(Math.round(t.cogsSnapshot * 100)).toBe(j.summary.cogsSnapshotCents);
        expect(Math.round(t.cogsFallback * 100)).toBe(j.summary.cogsFallbackCents);
        // Hub strings as painted by the engine listener (neogleamz:processed-sales).
        const lens = PF.lensValues(c, j.summary.unitsKept, j.summary);
        const hubNum = (id) => parseFloat(document.getElementById(id).innerText.replace(/[$,%]/g, ''));
        expect(hubNum('statStatzRev')).toBeCloseTo(parseFloat(lens.gross.value.replace(/[^0-9.-]/g, '')), 2);
        expect(hubNum('statStatzNet')).toBeCloseTo(parseFloat(lens.net.value.replace(/[^0-9.-]/g, '')), 2);
        expect(document.getElementById('statStatzRoi').innerText).toBe(lens.roc.value);
        expect(hubNum('statStatzAvgProf')).toBeCloseTo(parseFloat(lens.unit.value.replace(/[^0-9.-]/g, '')), 2);
        expect(hubNum('statStatzRawExp')).toBeCloseTo(parseFloat(lens.cogs.value.replace(/[^0-9.-]/g, '')), 2);
    });

    test('order headers equal to the lines (Phase 3 Batch 2) leave every journal cent unchanged', () => {
        const raw = rawRows(GLOBAL_IDS);
        const run = () => {
            window.salesDB = raw.map((r) => ({ ...r }));
            window.__renderSalesTableForTest();
            const j = PF.buildProfitJournal(window.processedSalesDB);
            return { summary: j.summary.cents, orders: j.orders.map((o) => [o.orderId, o.cents]) };
        };
        try {
            window.applySalesOrderHeadersResult({ data: null, error: new Error('reset') }, window.beginSalesOrderHeaderLoad());
            const linesOnly = run();
            const loaded = window.applySalesOrderHeadersResult({ data: window.buildSalesOrderHeaderPayloads(raw), error: null }, window.beginSalesOrderHeaderLoad());
            expect(loaded.status).toBe('ok');
            const spy = jest.spyOn(window, 'runForensicAccounting');
            const withHeaders = run();
            const headerCalls = spy.mock.calls.filter((c) => c.length === 2 && c[1] && c[1].header);
            spy.mockRestore();
            expect(headerCalls.length).toBeGreaterThan(0); // the header path was really taken
            expect(withHeaders).toEqual(linesOnly);
        } finally {
            window.applySalesOrderHeadersResult({ data: null, error: new Error('reset') }, window.beginSalesOrderHeaderLoad());
        }
    });
});

// ---------- permutation invariance ----------
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const ALL_TYPES = ['Standard', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange', 'Exchange Replacement', 'Warranty', 'Gift', 'IGNORE', 'Refund', 'Partial Refund', 'Cancelled', 'Refunded - Restocked', 'Refunded - Scrapped', 'Refunded - Warranty', 'NEEDS ATTENTION'];
function randomRows(rand, n) {
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const money = (max) => Math.round(rand() * max * 100) / 100;
    const count = 1 + Math.floor(rand() * 4);
    const rows = [];
    for (let k = 0; k < count; k++) {
        rows.push(line({
            order_id: `#R${n}`, line_item_id: pick([null, '', String(1000 + Math.floor(rand() * 50)), String(Math.floor(rand() * 9999999))]),
            transaction_type: pick(ALL_TYPES), Source: pick(['web', 'eBay', 'manual', 'etsy', 'tiktok']),
            fulfillment_status: pick(['fulfilled', 'unfulfilled', 'partial', null]), lineitem_fulfillment_status: pick(['fulfilled', 'pending', null]),
            internal_recipe_name: pick(['A', 'B', 'C', 'Z']), storefront_sku: pick(['S1', 'S2', 'S3']), qty_sold: 1 + Math.floor(rand() * 3),
            actual_sale_price: money(120), discount_amount: rand() < 0.3 ? money(20) : 0,
            shipping: k === 0 ? money(12) : 0, taxes: k === 0 ? money(9) : 0, total: rand() < 0.6 ? money(200) : 0,
            refunded_amount: rand() < 0.25 ? money(80) : 0, actual_shipping_cost: rand() < 0.6 ? money(9) : 0,
            cogs_at_sale: rand() < 0.5 ? money(40) : null, 'Outstanding Balance': rand() < 0.1 ? money(30) : 0,
            sale_date: pick(['2026-01-05', '2026-02-14', '2026-03-21', '2026-03-22', null])
        }));
    }
    return rows;
}
const journalFingerprint = (j) => JSON.stringify({ orders: j.orders, entries: j.entries, summary: j.summary });
function shuffle(rand, arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(rand() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; }
    return a;
}

describe('Permutation invariance and seeded property test', () => {
    test('shuffled row order (within and across orders) yields a byte-identical journal', () => {
        const base = processRows(rawRows(GLOBAL_IDS.concat(['FX-RES'])));
        const ref = journalFingerprint(PF.buildProfitJournal(base));
        const rand = mulberry32(7);
        for (let i = 0; i < 25; i++) expect(journalFingerprint(PF.buildProfitJournal(shuffle(rand, base)))).toBe(ref);
    });

    test('300 seeded random orders: identities, Σ entries = engine net, permutation-stable, residual flags consistent', () => {
        const rand = mulberry32(20261223);
        const allRaw = [];
        for (let n = 0; n < 300; n++) allRaw.push(...randomRows(rand, n));
        const processed = processRows(allRaw);
        const j = PF.buildProfitJournal(processed);
        expect(j.orders).toHaveLength(300);
        j.orders.forEach((o) => {
            expect(sumEntries(j, o.idx)).toBe(o.engineNetCents);
            expect(o.cents.gross).toBe(o.cents.charges + o.cents.refunds + o.cents.taxPassthrough);
            expect(o.cents.net).toBe(o.cents.gross + o.cents.fees + o.cents.postage + o.cents.cogs + o.cents.residual);
            expect(o.flags.includes('noreconcile')).toBe(o.cents.residual !== 0);
            expect(o.flags.includes('lost')).toBe(o.cents.net < 0);
        });
        expect(j.summary.cents.net).toBe(j.orders.reduce((a, o) => a + o.cents.net, 0));
        // Re-run the engine on shuffled input rows and shuffled output order: identical journal.
        const shuffledRaw = shuffle(rand, allRaw);
        expect(journalFingerprint(PF.buildProfitJournal(shuffle(rand, processRows(shuffledRaw))))).toBe(journalFingerprint(j));
    });

    test('snapshot isolation: a recipe cost change leaves snapshot orders unchanged and moves live-fallback orders', () => {
        const before = PF.buildProfitJournal(processRows(rawRows(['FX-1', 'FX-2a'])));
        LIVE_COST.A = 30; LIVE_COST.C = 99;
        const after = PF.buildProfitJournal(processRows(rawRows(['FX-1', 'FX-2a'])));
        LIVE_COST.A = 20; LIVE_COST.C = 25;
        expect(orderOf(after, '#FX-1').cents.net).toBe(orderOf(before, '#FX-1').cents.net);
        expect(orderOf(after, '#FX-2a').cents.net).toBe(orderOf(before, '#FX-2a').cents.net - 2000);
    });
});

// ---------- scope math ----------
describe('Scope math: ledger totals row equals the bridge for every scope', () => {
    const NOW = new Date(2026, 2, 25); // 2026-03-25 local
    let j;
    beforeAll(() => { j = PF.buildProfitJournal(processRows(rawRows(GLOBAL_IDS.concat(['FX-RES'])))); });
    const scopes = [];
    ['all', 'ytd', 'd90', 'd30'].forEach((r) => scopes.push({ name: 'range ' + r, range: r, q: '', flag: null }));
    ['lost', 'noreconcile', 'nolabel', 'feesest'].forEach((f) => scopes.push({ name: 'flag ' + f, range: 'all', q: '', flag: f }));
    scopes.push({ name: 'search ebay', range: 'all', q: 'ebay', flag: null });
    scopes.push({ name: 'search no match', range: 'all', q: 'zzzzzz', flag: null });
    scopes.push({ name: 'combined', range: 'd30', q: 'sku-a', flag: 'feesest' });

    test.each(scopes.map((s) => [s.name, s]))('%s', (_n, s) => {
        const pre = PF.filterPre(j.orders, s.range, PF.normalizeQuery(s.q), NOW);
        const scope = PF.filterFlag(j.orders, pre, s.flag);
        const sums = PF.summarizeOrders(j.orders, scope);
        const keys = ['charges', 'refunds', 'taxPassthrough', 'gross', 'fees', 'postage', 'cogs', 'net', 'residual'];
        keys.forEach((k) => expect(sums.cents[k]).toBe(scope.reduce((a, i) => a + j.orders[i].cents[k], 0)));
        expect(sums.cents.gross).toBe(sums.cents.charges + sums.cents.refunds + sums.cents.taxPassthrough);
        expect(sums.cents.net).toBe(sums.cents.gross + sums.cents.fees + sums.cents.postage + sums.cents.cogs + sums.cents.residual);
        expect(sums.cents.net).toBe(scope.reduce((a, i) => a + sumEntries(j, i), 0));
        expect(sums.orderCount).toBe(scope.length);
    });

    test('date ranges are inclusive of the boundary day and exclude undated orders', () => {
        const d30 = PF.filterPre(j.orders, 'd30', '', NOW).map((i) => j.orders[i].date);
        expect(Math.min(...d30.map((d) => Number(d.replace(/-/g, ''))))).toBeGreaterThanOrEqual(20260223);
        const withUndated = PF.buildProfitJournal(processRows([line({ order_id: '#U', actual_sale_price: 10, total: 10, sale_date: null })]));
        expect(PF.filterPre(withUndated.orders, 'all', '', NOW)).toHaveLength(1);
        expect(PF.filterPre(withUndated.orders, 'd30', '', NOW)).toHaveLength(0);
    });

    test('sorting by every key is a stable permutation of the scope', () => {
        const all = j.orders.map((o) => o.idx);
        const coll = new Intl.Collator('en', { numeric: true });
        ['date', 'order', 'channel', 'units', 'charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'flags'].forEach((key) => {
            ['asc', 'desc'].forEach((dir) => {
                const out = PF.sortScope(j.orders, all, { key, dir }, coll);
                expect([...out].sort((a, b) => a - b)).toEqual(all);
            });
        });
    });
});

// ---------- CSV ----------
describe('CSV builder and cell guard (behind PF_EXPORT_ENABLED)', () => {
    test('export is enabled and the button is created by script, not static markup', () => {
        expect(PF.PF_EXPORT_ENABLED).toBe(true);
        expect(INDEX_HTML.slice(INDEX_HTML.indexOf('<!-- PF:BEGIN -->')).includes('id="pfExportBtn"')).toBe(false);
    });

    test('flag contract: exactly one enabled constant; the button and the handler both honor the off-switch', () => {
        expect(MODULE_SRC.match(/const PF_EXPORT_ENABLED = true;/g)).toHaveLength(1);
        expect(MODULE_SRC.match(/const PF_EXPORT_ENABLED\b/g)).toHaveLength(1);
        const ensure = MODULE_SRC.slice(MODULE_SRC.indexOf('function ensureExportButton()'));
        expect(ensure.slice(0, ensure.indexOf('\n    }\n'))).toMatch(/if \(!PF_EXPORT_ENABLED\) \{ if \(existing\) existing\.remove\(\); return; \}/);
        const handler = MODULE_SRC.slice(MODULE_SRC.indexOf('window.click_pfExportCsv = async function'));
        const firstStatement = handler.split('\n')[1].trim();
        expect(firstStatement).toBe('if (!PF_EXPORT_ENABLED || !ready()) return;');
    });

    test('CSV_HEADER is the frozen 19-column allowlist with no PII-looking column', () => {
        expect([...PF.CSV_HEADER]).toEqual(['order_id', 'date', 'channel', 'types', 'units_kept', 'charges', 'refunds', 'tax_passthrough', 'gross_ex_tax', 'fees', 'fee_basis', 'postage', 'postage_basis', 'cogs', 'cogs_basis', 'net', 'residual', 'flags', 'postage_source']);
        expect(Object.isFrozen(PF.CSV_HEADER)).toBe(true);
        PF.CSV_HEADER.forEach((h) => expect(h).not.toMatch(/hash|email|phone|name$|address|city|zip|tracking|tags|engine/i));
    });

    // Minimal quote-aware CSV row splitter (the exported cells contain commas only inside quotes).
    const splitCsvRow = (row) => {
        const cells = [];
        let cur = '';
        let inQ = false;
        for (let i = 0; i < row.length; i++) {
            const ch = row[i];
            if (inQ) {
                if (ch === '"' && row[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') { inQ = false; } else { cur += ch; }
            } else if (ch === '"') { inQ = true; } else if (ch === ',') { cells.push(cur); cur = ''; } else { cur += ch; }
        }
        cells.push(cur);
        return cells;
    };

    test('every exported row parses to exactly 19 cells; no engineParts, no object dump; PII columns on the row never leak', () => {
        const sentinels = { customer_email_hash: 'SENT_EMAIL_HASH', customer_phone_hash: 'SENT_PHONE_HASH', shipping_name_hash: 'SENT_NAME_HASH', shipping_address_hash: 'SENT_ADDR_HASH', shipping_city: 'SENT_CITY', shipping_zip: 'SENT_ZIP', tracking_number: 'SENT_TRACK', tags: 'SENT_TAGS' };
        const rows = rawRows(GLOBAL_IDS).map((r, i) => (i === 0 ? { ...r, ...sentinels } : r));
        rows.push(line({ order_id: '=HYPERLINK("http://evil","x")', actual_sale_price: 10, total: 10, ...sentinels }));
        const csv = PF.buildCsv(PF.buildProfitJournal(processRows(rows)), null);
        expect(csv).not.toMatch(/engineParts|engine_parts|\{|\[object/i);
        expect(csv).not.toMatch(/SENT_/);
        const lines = csv.split('\r\n');
        expect(lines[0]).toBe(PF.CSV_HEADER.map((h) => '"' + h + '"').join(','));
        expect(lines.length).toBeGreaterThan(2);
        lines.forEach((l) => expect(splitCsvRow(l)).toHaveLength(19));
    });

    test.each([
        [' =1+1'], ['\n=2'], ['=cmd|\' /C calc\'!A0'], ['-1+1'], ['@SUM(1)'], ['+1+1'], ['\t=1'], ['\r=1'], ['＝1+1'], ['＋1'], ['－1'], ['＠x']
    ])('order_id %j is neutralized end to end through buildCsv', (hostileId) => {
        const j = PF.buildProfitJournal(processRows([line({ order_id: hostileId, actual_sale_price: 10, total: 10, cogs_at_sale: 1 })]));
        const csv = PF.buildCsv(j, null);
        // First data cell starts with a quote then the apostrophe guard (the id may contain a newline, so match on the raw text).
        expect(csv.split('\r\n').slice(1).join('\r\n').startsWith('"\'')).toBe(true);
        // Money cells stay numeric (unquoted, 2 decimals) and the plain id stays plain.
        const plain = PF.buildCsv(PF.buildProfitJournal(processRows([line({ order_id: '#1063', actual_sale_price: 10, total: 10, cogs_at_sale: 1 })])), null);
        expect(plain.split('\r\n')[1].startsWith('"#1063"')).toBe(true);
        expect(plain.split('\r\n')[1]).toMatch(/,10\.00,/);
    });

    test('a leading pipe (DDE-style) is not guarded but cannot run without =, +, - or @ (documented, accepted)', () => {
        expect(PF.csvCell('|cmd')).toBe('"|cmd"');
    });

    test.each([
        ['=1+1', '"\'=1+1"'], ['+SUM(A1)', '"\'+SUM(A1)"'], ['-abc', '"\'-abc"'], ['@cmd', '"\'@cmd"'],
        ['\tTAB', '"\'\tTAB"'], ['\rCR', '"\'\rCR"'], ['＝1+1', '"\'＝1+1"'], ['＋1', '"\'＋1"'],
        ['a"b', '"a""b"'], ['#1063', '"#1063"'], ['-5', '-5'], ['12.50', '12.50']
    ])('string cell %p -> %p', (input, expected) => {
        expect(PF.csvCell(input)).toBe(expected);
    });

    test('numbers stay numeric (negatives unquoted); null, NaN and Infinity become empty', () => {
        expect(PF.csvCell(-5.5)).toBe('-5.50');
        expect(PF.csvCell(12)).toBe('12.00');
        expect(PF.csvCell(null)).toBe('');
        expect(PF.csvCell(undefined)).toBe('');
        expect(PF.csvCell(NaN)).toBe('');
        expect(PF.csvCell(Infinity)).toBe('');
    });

    test('header is the fixed allowlist with no *_hash column; hostile order ids are neutralized; file name is fixed-form', () => {
        const hostile = line({ order_id: '=HYPERLINK("http://evil","x")', actual_sale_price: 10, total: 10, customer_email_hash: 'abc123', shipping_city_hash: 'zzz' });
        const j = PF.buildProfitJournal(processRows([hostile]));
        const csv = PF.buildCsv(j, null);
        const rows = csv.split('\r\n');
        expect(rows[0]).toBe(PF.CSV_HEADER.map((h) => '"' + h + '"').join(','));
        expect(rows[0]).not.toMatch(/hash/i);
        expect(csv).not.toMatch(/abc123|zzz/);
        expect(rows[1].startsWith('"\'=HYPERLINK(""http://evil"",""x"")"')).toBe(true);
        expect(PF.csvFileName(new Date(2026, 11, 23))).toBe('profit-forensicz-2026-12-23.csv');
        // Money cells are numeric: a loss row exports a negative number, not a quoted string.
        const lossy = PF.buildProfitJournal(processRows(rawRows(['FX-10'])));
        expect(PF.buildCsv(lossy, null).split('\r\n')[1]).toMatch(/,-15\.00,/);
    });
});

// ---------- static source self-check (plan 7.3, last row) ----------
describe('Static security self-check of profit-forensicz-module.js and the PF markup', () => {
    const code = MODULE_SRC.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    test('no innerHTML assignment, insertAdjacentHTML, outerHTML, RegExp constructor, eval, var or inline handlers', () => {
        const assigns = code.match(/\.innerHTML\s*=[^=]/g) || [];
        expect(assigns).toHaveLength(0);
        expect(code).not.toMatch(/insertAdjacentHTML/);
        expect(code).not.toMatch(/\.outerHTML/);
        expect(code).not.toMatch(/new\s+RegExp\s*\(/);
        expect(code).not.toMatch(/\beval\s*\(/);
        expect(code).not.toMatch(/\bFunction\s*\(/);
        expect(code).not.toMatch(/\bvar\s/);
        expect(code).not.toMatch(/onclick\s*=|onchange\s*=|oninput\s*=/);
        expect(code).not.toMatch(/innerText/);
        expect(code).not.toMatch(/showToast|window\.safeHTML/);
        expect(code).not.toMatch(/window\.safeHTML\s*\?/);
    });
    test('document.write appears only with DOMPurify.sanitize( in the same statement and no template interpolation', () => {
        const writes = code.split('\n').filter((l) => /document\.write\(/.test(l));
        expect(writes).toHaveLength(1);
        expect(writes[0]).toMatch(/DOMPurify\.sanitize\(/);
        expect(writes[0]).not.toMatch(/\$\{/);
        expect(code).not.toMatch(/`[^`]*\$\{[^`]*`\s*\)?\s*;?\s*\n[^\n]*document\.write/);
    });
    test('window.open only opens a blank window; no href/src/style attribute is ever set from data', () => {
        const opens = code.split('\n').filter((l) => /window\.open\(/.test(l));
        expect(opens).toHaveLength(1);
        expect(opens[0]).toMatch(/window\.open\(''/);
        expect(code).not.toMatch(/setAttribute\(\s*['"](href|src|style|on\w+)['"]/);
        expect(code).not.toMatch(/\.cssText/);
        expect((code.match(/\.href\s*=/g) || [])).toHaveLength(1); // the blob: download link only
        expect(code).toMatch(/a\.href = url;/);
    });
    test('PF markup: no inline handlers, no ids inside templates, Close buttons say Close', () => {
        expect(PF_BLOCK).not.toMatch(/\son(click|change|input|keydown|keyup|load|error)\s*=/i);
        expect(PF_BLOCK).not.toMatch(/javascript:/i);
        const templates = PF_BLOCK.match(/<template[\s\S]*?<\/template>/g) || [];
        expect(templates).toHaveLength(4); // ledger row, X-Ray line, X-Ray entry, pivot row (Phase 2); the tax table is built with el()
        // Phase 3 Batch 3 adds the TAX BY STATE Close, Batch 4 the COMPARE PERIODS Close and Batch 5 the SAVED VIEWS Close:
        // dialog Close, Close X-Ray and those three Close buttons are the only red buttons in the static markup.
        expect(PF_BLOCK.match(/class="[^"]*\bbtn-red\b[^"]*"/g) || []).toHaveLength(5);
        templates.forEach((t) => {
            const inner = t.replace(/^<template[^>]*>/, '');
            expect(inner).not.toMatch(/\sid\s*=/);
        });
        const closeButtons = PF_BLOCK.match(/<button[^>]*click_pf(?:Tax|Compare|Views)?Close(?:Xray)?"[^>]*>[^<]*<\/button>/g) || [];
        expect(closeButtons).toHaveLength(5);
        closeButtons.forEach((b) => { expect(b).toMatch(/>Close( X-Ray)?<\/button>/); expect(b).toMatch(/btn-red/); });
        expect(PF_BLOCK).not.toMatch(/[✕×]|&times;/);
        // TAX BY STATE: every button sits in a .pf-actions wrapper (48 px rule, never stretched across the card).
        ['pfTaxOpenBtn', 'pfTaxCloseBtn'].forEach((id) => expect(document.getElementById(id).parentElement.classList.contains('pf-actions')).toBe(true));
        const retry = document.querySelector('[data-pf-ref="tax-retry"]');
        expect(retry.parentElement.classList.contains('pf-actions')).toBe(true);
        expect(retry.parentElement.getAttribute('data-pf-ref')).toBe('tax-retry-wrap');
        expect(retry.getAttribute('data-click')).toBe('click_pfRetry');
        ['pfTaxPanel', 'pfTaxTitle', 'pfTaxOpenBtn', 'pfTaxCloseBtn'].forEach((id) => expect(PF_BLOCK.match(new RegExp(`id="${id}"`, 'g'))).toHaveLength(1));
        expect(document.getElementById('pfTaxTitle').getAttribute('tabindex')).toBe('-1');
        // The row-header rule is ID-prefixed (the pivot rule has an ID and would win) and the attribute value is fixed.
        expect(INDEX_HTML).toMatch(/#profitForensiczModal \.pf-ptable tbody th\[data-pf-tax-state\] \{[^}]+\}/);
        expect(MODULE_SRC).toContain("setAttribute('data-pf-tax-state', 'true')");
        expect(MODULE_SRC).not.toMatch(/setAttribute\('data-pf-tax-state', (?!'true')/);
        // Phase 3 Batch 4 (COMPARE PERIODS): both panel buttons sit in a .pf-actions wrapper; ids appear once; the title takes focus.
        ['pfCompareOpenBtn', 'pfCompareCloseBtn'].forEach((id) => expect(document.getElementById(id).parentElement.classList.contains('pf-actions')).toBe(true));
        ['pfComparePanel', 'pfCompareTitle', 'pfCompareOpenBtn', 'pfCompareCloseBtn'].forEach((id) => expect(PF_BLOCK.match(new RegExp(`id="${id}"`, 'g'))).toHaveLength(1));
        expect(document.getElementById('pfCompareTitle').getAttribute('tabindex')).toBe('-1');
        expect(document.getElementById('pfCompareOpenBtn').getAttribute('aria-controls')).toBe('pfComparePanel');
        expect(document.getElementById('pfCompareOpenBtn').getAttribute('data-pf-ref')).toBe('cmp-open');
        // The two mode buttons: static buttons in a role="group" container, fixed allowlisted data-pf-cmode values.
        const modes = document.querySelector('[data-pf-ref="cmp-modes"]');
        expect(modes.getAttribute('role')).toBe('group');
        expect(modes.classList.contains('pf-groups')).toBe(true);
        const modeBtns = Array.from(modes.querySelectorAll('button'));
        expect(modeBtns.map((b) => [b.getAttribute('data-pf-cmode'), b.textContent, b.getAttribute('data-click'), b.getAttribute('type')])).toEqual([
            ['prev', 'Previous period', 'click_pfCompareMode', 'button'], ['yoy', 'Same period last year', 'click_pfCompareMode', 'button']
        ]);
        expect(PF_BLOCK.match(/data-pf-cmode="([^"]*)"/g)).toEqual(['data-pf-cmode="prev"', 'data-pf-cmode="yoy"']);
        // Row-header rule (ID-prefixed); the module writes data-pf-crow only from its frozen row list and never data-pf-cmode.
        expect(INDEX_HTML).toMatch(/#profitForensiczModal \.pf-ptable tbody th\[data-pf-crow\] \{[^}]+\}/);
        const crowSets = MODULE_SRC.match(/setAttribute\('data-pf-crow', [^)]*\)/g) || [];
        expect(crowSets).toEqual(["setAttribute('data-pf-crow', row.key)"]);
        expect(moduleFnSrc('renderComparePanel')).toMatch(/CMP_ROWS\.forEach\(function \(row, i\)/);
        expect(MODULE_SRC).not.toMatch(/setAttribute\('data-pf-cmode'/);
    });
    test('every data-click / data-input token in the PF markup and module has a delegator case and a window handler', () => {
        const tokens = new Set([...(PF_BLOCK.match(/data-(?:click|input)="([a-zA-Z_]+)"/g) || []).map((m) => m.split('"')[1])]);
        (MODULE_SRC.match(/'(click_pf[A-Za-z]+)'/g) || []).forEach((m) => tokens.add(m.replace(/'/g, '')));
        expect(tokens.size).toBeGreaterThanOrEqual(32);
        ['click_pfRangeApply', 'click_pfGroup', 'click_pfGroupRow'].forEach((t) => expect(tokens.has(t)).toBe(true)); // Phase 2
        ['click_pfTaxOpen', 'click_pfTaxClose'].forEach((t) => expect(tokens.has(t)).toBe(true)); // Phase 3 Batch 3
        ['click_pfCompareOpen', 'click_pfCompareClose', 'click_pfCompareMode'].forEach((t) => expect(tokens.has(t)).toBe(true)); // Phase 3 Batch 4
        // Phase 3 Batch 5 (SAVED VIEWS): Apply and Delete come from the module's quoted literals (the list is built with el()).
        ['click_pfViewsOpen', 'click_pfViewsClose', 'click_pfViewSave', 'click_pfViewApply', 'click_pfViewDelete'].forEach((t) => expect(tokens.has(t)).toBe(true));
        expect(tokens.has('click_pfSaveLabelCost')).toBe(true); // B4e Label cost box
        expect(tokens.has('click_pfMarkNoLabel')).toBe(true);
        tokens.forEach((t) => {
            expect(DELEGATOR_SRC).toContain(`case '${t}':`);
            expect(typeof window[t]).toBe('function');
        });
        const cases = (DELEGATOR_SRC.match(/case '(?:click|input)_pf[A-Za-z]+':/g) || []);
        expect(cases).toHaveLength(33); // 32 click + 1 input
        expect(new Set(cases).size).toBe(33);
        // The mode case passes the clicked element (the handler reads its allowlisted data-pf-cmode).
        expect(DELEGATOR_SRC).toMatch(/case 'click_pfCompareMode':\s*if \(typeof window\.click_pfCompareMode === 'function'\) window\.click_pfCompareMode\(el\);/);
        // Phase 3 Batch 5: Apply and Delete pass the clicked element (the handler reads its integer data-pf-vidx); the other three pass nothing.
        ['click_pfViewApply', 'click_pfViewDelete'].forEach((t) => {
            expect(DELEGATOR_SRC).toMatch(new RegExp(`case '${t}':\\s*if \\(typeof window\\.${t} === 'function'\\) window\\.${t}\\(el\\);`));
        });
        ['click_pfViewsOpen', 'click_pfViewsClose', 'click_pfViewSave'].forEach((t) => {
            expect(DELEGATOR_SRC).toMatch(new RegExp(`case '${t}':\\s*if \\(typeof window\\.${t} === 'function'\\) window\\.${t}\\(\\);`));
        });
    });
    test('Phase 3 Batch 3: the TAX BY STATE code builds nodes only (no innerHTML or other HTML sink)', () => {
        ['renderTaxPanel', 'taxByState', 'taxPanelView', 'paintTaxUnavailable'].forEach((name) => {
            const src = moduleFnSrc(name);
            expect(src.length).toBeGreaterThan(0);
            expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write|safeHTML/);
        });
        expect(moduleFnSrc('renderTaxPanel')).toMatch(/textContent/);
    });
    test('Phase 3 Batch 4: the COMPARE PERIODS code builds nodes only (no innerHTML or other HTML sink)', () => {
        ['renderComparePanel', 'comparePeriod', 'comparePanelView', 'compareRows', 'periodWindows', 'kpiValues', 'paintCompareUnavailable',
            'addDaysToKey', 'shiftKeyYears', 'spanDays', 'resetComparePanel', 'closeComparePanel'].forEach((name) => {
            const src = moduleFnSrc(name);
            expect(src.length).toBeGreaterThan(0);
            expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write|safeHTML/);
        });
        expect(moduleFnSrc('renderComparePanel')).toMatch(/textContent/);
        expect(moduleFnSrc('paintCompareUnavailable')).toMatch(/textContent/);
        // Dates never come from user text: no Date is built from a string in the comparison helpers.
        ['addDaysToKey', 'shiftKeyYears', 'spanDays', 'periodWindows', 'comparePeriod'].forEach((name) => {
            expect(moduleFnSrc(name)).not.toMatch(/new Date\(\s*['"`]|Date\.parse|new Date\([a-z]+\.value/);
        });
    });
    test('Phase 3 Batch 5: SAVED VIEWS markup pins (ids once, .pf-actions parents, labelled name box, ID-prefixed CSS, literal tokens)', () => {
        ['pfViewsPanel', 'pfViewsTitle', 'pfViewsOpenBtn', 'pfViewsCloseBtn', 'pfViewName', 'pfViewSaveBtn', 'pfViewsList'].forEach((id) => {
            expect(PF_BLOCK.match(new RegExp(`id="${id}"`, 'g'))).toHaveLength(1);
        });
        ['pfViewsOpenBtn', 'pfViewsCloseBtn', 'pfViewSaveBtn'].forEach((id) => expect(document.getElementById(id).parentElement.classList.contains('pf-actions')).toBe(true));
        expect(document.getElementById('pfViewsTitle').getAttribute('tabindex')).toBe('-1');
        const openBtn = document.getElementById('pfViewsOpenBtn');
        expect(openBtn.getAttribute('aria-controls')).toBe('pfViewsPanel');
        expect(openBtn.getAttribute('data-pf-ref')).toBe('views-open');
        expect(openBtn.getAttribute('type')).toBe('button');
        const nameBox = document.getElementById('pfViewName');
        expect(nameBox.tagName).toBe('INPUT');
        expect(nameBox.getAttribute('type')).toBe('text');
        expect(nameBox.getAttribute('maxlength')).toBe('40');
        expect(document.querySelector('label[for="pfViewName"]')).not.toBeNull();
        expect(document.getElementById('pfViewsList').tagName).toBe('UL');
        expect(document.getElementById('pfViewsCloseBtn').classList.contains('btn-red')).toBe(true);
        expect(document.getElementById('pfViewsCloseBtn').textContent).toBe('Close');
        ['views-open', 'views-panel', 'views-form', 'views-name', 'views-save', 'views-msg', 'views-state', 'views-list'].forEach((r) => {
            expect(PF_BLOCK.match(new RegExp(`data-pf-ref="${r}"`, 'g'))).toHaveLength(1);
        });
        // The module writes data-pf-vidx only as the loop index, and every data-click it sets is a quoted literal.
        const vidxSets = MODULE_SRC.match(/setAttribute\('data-pf-vidx'[^;]*;/g) || [];
        expect(vidxSets.length).toBeGreaterThanOrEqual(2);
        vidxSets.forEach((s) => expect(s).toBe("setAttribute('data-pf-vidx', String(i));"));
        const clickSets = MODULE_SRC.match(/setAttribute\('data-click',[^)]*\)/g) || [];
        expect(clickSets.length).toBeGreaterThan(0);
        clickSets.forEach((s) => expect(s).toMatch(/^setAttribute\('data-click', '[A-Za-z_]+'\)$/));
        expect(MODULE_SRC).toContain("setAttribute('data-click', 'click_pfViewApply')");
        expect(MODULE_SRC).toContain("setAttribute('data-click', 'click_pfViewDelete')");
        // The new CSS rules are ID-prefixed (component classes scoped under the dialog).
        ['#pfViewName', '\\.pf-vlist', '\\.pf-vrow', '\\.pf-vtext'].forEach((sel) => {
            expect(INDEX_HTML).toMatch(new RegExp(`#profitForensiczModal ${sel} \\{[^}]+\\}`));
        });
        expect(INDEX_HTML).not.toMatch(/\n\s*\.pf-v(?:list|row|text)\b[^{\n]*\{/);
    });
    test('Phase 3 Batch 5: the SAVED VIEWS code builds nodes only (no HTML sink, no spread or merge of stored data, no stored text in a selector)', () => {
        const names = ['renderViewsPanel', 'cleanViewName', 'sanitizeView', 'parseViewsBlob', 'captureView', 'upsertView', 'savedViewSummary',
            'viewsPanelView', 'loadViews', 'saveViews', 'saveCurrentView', 'applySavedView', 'deleteSavedView', 'resetViewsPanel', 'closeViewsPanel'];
        const handlerSrc = (name) => {
            const start = MODULE_SRC.indexOf('window.' + name + ' = function');
            return start === -1 ? '' : MODULE_SRC.slice(start, MODULE_SRC.indexOf('\n    };', start));
        };
        const handlers = ['click_pfViewsOpen', 'click_pfViewsClose', 'click_pfViewSave', 'click_pfViewApply', 'click_pfViewDelete'];
        names.forEach((name) => {
            const src = moduleFnSrc(name);
            expect(src.length).toBeGreaterThan(0);
            expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write|safeHTML/);
        });
        handlers.forEach((name) => {
            const src = handlerSrc(name);
            expect(src.length).toBeGreaterThan(0);
            expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write|safeHTML/);
        });
        expect(moduleFnSrc('renderViewsPanel')).toMatch(/textContent/);
        ['sanitizeView', 'parseViewsBlob', 'captureView', 'loadViews'].forEach((name) => {
            expect(moduleFnSrc(name)).not.toMatch(/Object\.assign|\.\.\./);
        });
        // Every selector call in the new code takes one quoted literal (a stored name can never reach a selector).
        names.map(moduleFnSrc).concat(handlers.map(handlerSrc)).forEach((src) => {
            (src.match(/(?:querySelector(?:All)?|getElementById)\([^)]*\)/g) || []).forEach((call) => {
                expect(call).toMatch(/^(?:querySelector(?:All)?|getElementById)\('[^'+]*'\)$/);
            });
        });
    });
});

// ---------- dialog behavior ----------
describe('Dialog: states, keyboard, delegator-style interaction', () => {
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const q = (sel) => dlgEl().querySelector(sel);
    const qa = (sel) => Array.from(dlgEl().querySelectorAll(sel));
    const ref = (name) => q(`[data-pf-ref="${name}"]`);
    const clickTok = (el) => { el.click(); }; // real click -> real delegator -> window.click_pf*
    const typeSearch = (value) => {
        const input = document.getElementById('pfSearch');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        jest.advanceTimersByTime(160);
    };
    const keydown = (target, key, extra) => {
        const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
        target.dispatchEvent(ev);
        return ev;
    };
    let docKeydown;

    function loadGlobal() {
        window.salesDB = rawRows(GLOBAL_IDS.concat(['FX-RES']));
        window.__renderSalesTableForTest();
    }
    function open(lens) {
        const ok = window.openProfitForensiczSafe ? window.openProfitForensiczSafe(lens) : window.openProfitForensicz({ lens: lens || 'net', trigger: document.body });
        return ok;
    }

    beforeEach(() => {
        jest.useFakeTimers();
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        docKeydown = jest.fn();
        document.addEventListener('keydown', docKeydown);
        loadGlobal();
    });
    afterEach(() => {
        document.removeEventListener('keydown', docKeydown);
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    test('opens on the requested lens, tiles match the journal, totals row equals the walk (success state)', () => {
        expect(open('roc')).toBe(true);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(q('[data-pf-lens="roc"]').getAttribute('aria-selected')).toBe('true');
        expect(document.activeElement).toBe(q('[data-pf-lens="roc"]'));
        const j = window.getProfitJournal();
        const c = j.summary.cents;
        const fmt = PF.fmtCents;
        expect(q('[data-pf-lens="net"] .pf-value').textContent).toBe(fmt(c.net));
        expect(q('[data-pf-lens="gross"] .pf-value').textContent).toBe(fmt(c.gross));
        // Walk amounts equal the totals row, cell by cell.
        const walk = (k) => q(`.pf-wrow[data-pf-focus="${k}"] .pf-wamt`).textContent;
        const tot = (k) => q(`[data-pf-total="${k}"]`).textContent;
        expect(walk('charges')).toBe(tot('charges'));
        expect(walk('refunds').replace('+', '')).toBe(tot('refunds'));
        expect(walk('tax').replace('+', '')).toBe(tot('tax'));
        expect(walk('gross')).toBe(tot('gross'));
        expect(walk('fees').replace('+', '')).toBe(tot('fees'));
        expect(walk('postage').replace('+', '')).toBe(tot('postage'));
        expect(walk('cogs').replace('+', '')).toBe(tot('cogs'));
        expect(walk('net')).toBe(tot('net'));
        expect(qa('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(j.orders.length);
        // Closes n/N reflects the one non-reconciling order (FX-RES, simulated engine fault).
        expect(ref('closes').textContent).toBe(`Closes to the cent ${j.summary.closesCount}/${j.summary.closesTotal}`);
        expect(ref('unexplained').hidden).toBe(false);
        // Headline parts add to $100.00.
        const parts = qa('#pfHeadline .pf-hl-part, #pfHeadline .pf-hl-kept').map((e) => Math.round(parseFloat(e.textContent.replace(/[^0-9.]/g, '')) * 100));
        expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);
        // Export CSV is rendered (PF_EXPORT_ENABLED = true): script-created, delegator token, no inline handler, first action.
        const exportBtn = document.getElementById('pfExportBtn');
        expect(exportBtn).not.toBeNull();
        expect(exportBtn.textContent).toBe('Export CSV');
        expect(exportBtn.type).toBe('button');
        expect(exportBtn.getAttribute('data-click')).toBe('click_pfExportCsv');
        expect(exportBtn.hasAttribute('onclick')).toBe(false);
        expect(ref('actions').firstElementChild).toBe(exportBtn);
        // Re-opening never duplicates it.
        dlgEl().close();
        open('net');
        expect(document.querySelectorAll('#pfExportBtn')).toHaveLength(1);
    });

    test('hub lens values equal the dialog tile values (hub never disagrees with the modal)', () => {
        open('net');
        const hub = document.getElementById('statStatzNet').innerText.replace(/[$,]/g, '');
        const tile = q('[data-pf-lens="net"] .pf-value').textContent.replace(/[$,−]/g, (m) => (m === '−' ? '-' : ''));
        expect(parseFloat(tile)).toBeCloseTo(parseFloat(hub), 2);
    });

    test('lens tabs, ranges, search, flags, focus, sort and clear all drive one scope; totals stay equal to the walk', () => {
        open('net');
        clickTok(q('[data-pf-lens="gross"]'));
        expect(q('[data-pf-lens="gross"]').getAttribute('aria-selected')).toBe('true');
        expect(JSON.parse(window.localStorage.getItem('sk8lytz_forensicz_v1'))).toMatchObject({ v: 1, lens: 'gross', sort: { key: 'gross', dir: 'desc' } });

        typeSearch('  EBAY ');
        expect(qa('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(1);
        expect(ref('crumbs').textContent).toContain('ebay');
        expect(ref('count').textContent).toMatch(/^1 of 11 orders/);

        clickTok(q('[data-click="click_pfClearAll"]'));
        expect(qa('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(11);

        clickTok(q('[data-pf-flag="nolabel"]'));
        expect(qa('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(1);
        expect(q('[data-pf-flag="nolabel"]').getAttribute('aria-pressed')).toBe('true');
        expect(q('[data-pf-total="net"]').textContent).toBe(q('.pf-wrow[data-pf-focus="net"] .pf-wamt').textContent);
        clickTok(q('[data-pf-flag="nolabel"]'));

        clickTok(q('.pf-wrow[data-pf-focus="fees"]'));
        expect(q('.pf-table').getAttribute('data-pf-focus')).toBe('fees');
        expect(q('[data-pf-sort="fees"]').closest('th').getAttribute('aria-sort')).toBe('ascending');
        expect(qa('tr[data-pf-dim="true"]').length).toBeGreaterThan(0); // zero-fee orders are dimmed
        clickTok(ref('crumbs').querySelector('[data-pf-scope="focus"]'));
        expect(q('.pf-table').getAttribute('data-pf-focus')).toBe('none');

        clickTok(q('[data-pf-range="d30"]'));
        expect(q('[data-pf-range="d30"]').getAttribute('aria-pressed')).toBe('true');
        clickTok(ref('crumbs').querySelector('[data-pf-scope="range"]'));
        expect(q('[data-pf-range="all"]').getAttribute('aria-pressed')).toBe('true');
    });

    test('empty state: no scope match shows the message and Clear all; zero orders shows "No orders yet"', () => {
        open('net');
        typeSearch('zzzzzz');
        const rowsBox = ref('rows');
        expect(rowsBox.textContent).toContain('No orders match this scope');
        expect(rowsBox.querySelector('[data-click="click_pfClearAll"]')).not.toBeNull();
        expect(q('.pf-table tfoot').hidden).toBe(true);
        dlgEl().close();
        window.salesDB = [];
        window.__renderSalesTableForTest();
        open('net');
        expect(ref('rows').textContent).toContain('No orders yet');
        expect(document.getElementById('pfHeadline').textContent).toContain('No orders');
    });

    test('loading state before the engine has run, then error state with engine-totals fallback and Retry', () => {
        const savedRows = window.processedSalesDB;
        const savedTotals = window.salesEngineTotals;
        window.processedSalesDB = undefined;
        open('net');
        expect(ref('status').hidden).toBe(false);
        expect(ref('status').getAttribute('data-pf-kind')).toBe('loading');
        expect(ref('retry').hidden).toBe(false);
        dlgEl().close();

        // Error: a row whose property access throws makes the builder fail.
        const bomb = [{ get order_id() { throw new Error('boom'); } }];
        window.processedSalesDB = bomb;
        window.salesEngineTotals = { net: 12.34, cogs: 5, unitsKept: 2, grossExTax: 50 };
        open('net');
        expect(ref('status').getAttribute('data-pf-kind')).toBe('error');
        expect(ref('status-text').textContent).toContain('boom');
        expect(q('[data-pf-lens="net"] .pf-value').textContent).toBe('$12.34');
        expect(q('[data-pf-lens="net"] .pf-note').textContent).toBe('engine totals');
        // Retry after the data is healthy again repaints the success state.
        window.processedSalesDB = savedRows;
        window.salesEngineTotals = savedTotals;
        clickTok(ref('retry'));
        expect(ref('status').hidden).toBe(true);
        expect(qa('tbody[data-pf-ref="rows"] tr.pf-row').length).toBeGreaterThan(0);
    });

    test('stored preferences are allowlist-validated; corrupt or hostile values fall back to defaults', () => {
        window.localStorage.setItem('sk8lytz_forensicz_v1', JSON.stringify({ v: 1, lens: '<img src=x>', sort: { key: 'bogus', dir: 'sideways' } }));
        open();
        expect(q('[data-pf-lens="net"]').getAttribute('aria-selected')).toBe('true');
        expect(q('[data-pf-sort="net"]').closest('th').getAttribute('aria-sort')).toBe('ascending');
        dlgEl().close();
        window.localStorage.setItem('sk8lytz_forensicz_v1', '{not json');
        open();
        expect(q('[data-pf-lens="net"]').getAttribute('aria-selected')).toBe('true');
    });

    test('unknown or tampered attribute values are ignored without throwing', () => {
        open('net');
        const fake = (attr, val) => ({ getAttribute: (n) => (n === attr ? val : null) });
        expect(() => {
            window.click_pfLens(fake('data-pf-lens', 'bogus'));
            window.click_pfFocus(fake('data-pf-focus', '__proto__'));
            window.click_pfRange(fake('data-pf-range', 'forever'));
            window.click_pfFlag(fake('data-pf-flag', 'x'));
            window.click_pfRemoveScope(fake('data-pf-scope', 'all'));
            window.click_pfSort(fake('data-pf-sort', 'constructor'));
            window.click_pfOpenXray(fake('data-pf-idx', '999999'));
            window.click_pfOpenXray(fake('data-pf-idx', '-1'));
            window.click_pfOpenXray(fake('data-pf-idx', '1.5'));
            window.click_pfOpenXray(fake('data-pf-idx', 'NaN'));
        }).not.toThrow();
        expect(q('[data-pf-lens="net"]').getAttribute('aria-selected')).toBe('true');
        expect(ref('xray').hidden).toBe(true);
    });

    test('X-Ray: open from a row, journal entries and mini walk close, Prev/Next step, Close X-Ray returns focus', () => {
        open('net');
        const rows = qa('tbody[data-pf-ref="rows"] tr.pf-row');
        const j = window.getProfitJournal();
        clickTok(rows[0].querySelector('td'));
        expect(ref('xray').hidden).toBe(false);
        const first = j.orders[Number(rows[0].getAttribute('data-pf-idx'))];
        expect(ref('xr-id').textContent).toBe(first.orderId);
        expect(ref('xr-mini').textContent).toContain(PF.fmtCents(first.cents.net));
        expect(rows[0].getAttribute('data-pf-open')).toBe('true');
        expect(ref('xr-prev').disabled).toBe(true);
        clickTok(ref('xr-next'));
        const second = j.orders[Number(rows[1].getAttribute('data-pf-idx'))];
        expect(ref('xr-id').textContent).toBe(second.orderId);
        clickTok(ref('xr-prev'));
        expect(ref('xr-id').textContent).toBe(first.orderId);
        // Entry list: every non-zero journal entry of the order is listed with a basis badge when it has one.
        const expected = j.entries.filter((e) => e.orderIdx === first.idx && !(e.bucket === 'RESIDUAL' && e.cents === 0)).length;
        expect(qa('[data-pf-ref="xr-entries"] li')).toHaveLength(expected);
        clickTok(q('[data-click="click_pfCloseXray"]'));
        expect(ref('xray').hidden).toBe(true);
        expect(document.activeElement).toBe(rows[0]);
    });

    test('X-Ray of the non-reconciling order shows the residual warning and the red flag', () => {
        open('net');
        typeSearch('fx-res');
        clickTok(ref('rows').querySelector('tr.pf-row td'));
        expect(ref('xr-check').getAttribute('data-pf-tone')).toBe('warn');
        expect(ref('xr-flags-wrap').hidden).toBe(false);
        expect(ref('xr-flags').textContent).toContain('reconcile');
    });

    test('keyboard: plain keys never leak to document shortcuts; Escape steps back drawer, search, then closes', () => {
        open('net');
        const row = qa('tbody[data-pf-ref="rows"] tr.pf-row')[0];
        keydown(row, 't');
        keydown(row, 'c');
        expect(docKeydown).not.toHaveBeenCalled();           // task-engine 't'/'c' shortcuts cannot fire behind the dialog
        keydown(row, 'k', { ctrlKey: true });
        expect(docKeydown).toHaveBeenCalledTimes(1);          // Ctrl-chords are left alone
        docKeydown.mockClear();

        // '/' jumps to search; j/k move the roving row; Enter opens the X-Ray.
        keydown(row, '/');
        expect(document.activeElement.id).toBe('pfSearch');
        row.focus();
        keydown(row, 'j');
        const rows = qa('tbody[data-pf-ref="rows"] tr.pf-row');
        expect(document.activeElement).toBe(rows[1]);
        expect(rows.filter((r) => r.getAttribute('tabindex') === '0')).toHaveLength(1);
        keydown(rows[1], 'Enter');
        expect(ref('xray').hidden).toBe(false);

        // Escape 1: drawer. Escape 2: search text. Escape 3: dialog.
        const search = document.getElementById('pfSearch');
        typeSearch('fx');
        keydown(search, 'Escape');
        expect(ref('xray').hidden).toBe(true);
        expect(search.value).toBe('fx');
        expect(dlgEl().hasAttribute('open')).toBe(true);
        keydown(search, 'Escape');
        expect(search.value).toBe('');
        expect(dlgEl().hasAttribute('open')).toBe(true);
        keydown(search, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);
    });

    test('Close button closes and restores focus to the trigger', () => {
        const trigger = document.createElement('div');
        trigger.setAttribute('role', 'button');
        trigger.tabIndex = 0;
        document.body.appendChild(trigger);
        window.openProfitForensicz({ lens: 'unit', trigger });
        clickTok(q('#pfCloseBtn'));
        expect(dlgEl().hasAttribute('open')).toBe(false);
        expect(document.activeElement).toBe(trigger);
        trigger.remove();
    });

    test('hub row keyboard: Enter and Space on a role=button KPI row click it', () => {
        const row = document.createElement('div');
        row.className = 'kpi-row';
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        const onClick = jest.fn();
        row.addEventListener('click', onClick);
        document.body.appendChild(row);
        keydown(row, 'Enter');
        keydown(row, ' ');
        keydown(row, 'a');
        expect(onClick).toHaveBeenCalledTimes(2);
        row.remove();
    });

    test('Open in Sandbox closes the dialog, opens the Sandbox, and resumes the same order on neogleamz:sandbox-closed', () => {
        window.openSandboxForOrder = jest.fn();
        open('gross');
        typeSearch('fx-7');
        clickTok(ref('rows').querySelector('tr.pf-row td'));
        const orderId = ref('xr-id').textContent;
        expect(orderId).toBe('#FX-7');
        clickTok(q('[data-click="click_pfOpenSandbox"]'));
        expect(dlgEl().hasAttribute('open')).toBe(false);
        expect(window.openSandboxForOrder).toHaveBeenCalledWith('#FX-7');
        // Sandbox closes: fresh data arrives, the listener reopens the dialog on the same order and scope.
        window.dispatchEvent(new window.CustomEvent('neogleamz:sandbox-closed'));
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(q('[data-pf-lens="gross"]').getAttribute('aria-selected')).toBe('true');
        expect(document.getElementById('pfSearch').value).toBe('fx-7');
        expect(ref('xray').hidden).toBe(false);
        expect(ref('xr-id').textContent).toBe('#FX-7');
        // One-shot: a second event does not reopen anything.
        dlgEl().close();
        window.dispatchEvent(new window.CustomEvent('neogleamz:sandbox-closed'));
        expect(dlgEl().hasAttribute('open')).toBe(false);
        delete window.openSandboxForOrder;
    });

    test('processed-sales event re-renders an open dialog from fresh data without replacing the search input', () => {
        open('net');
        const search = document.getElementById('pfSearch');
        const before = q('[data-pf-lens="net"] .pf-value').textContent;
        window.salesDB = rawRows(['FX-1']);
        window.__renderSalesTableForTest();
        expect(document.getElementById('pfSearch')).toBe(search);
        expect(q('[data-pf-lens="net"] .pf-value').textContent).toBe('$68.21');
        expect(q('[data-pf-lens="net"] .pf-value').textContent).not.toBe(before);
        expect(qa('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(1);
    });

    test('an open X-Ray whose order disappears closes with a message', () => {
        open('net');
        typeSearch('fx-1');
        const rows = qa('tbody[data-pf-ref="rows"] tr.pf-row');
        expect(rows.length).toBeGreaterThan(0);
        clickTok(rows[0].querySelector('td'));
        const id = ref('xr-id').textContent;
        window.salesDB = rawRows(['FX-9']);
        window.__renderSalesTableForTest();
        expect(id).not.toBe('');
        expect(ref('xray').hidden).toBe(true);
        expect(ref('status').hidden).toBe(false);
        expect(ref('status-text').textContent).toContain('no longer');
    });

    test('Print P&L: sanitized body behind a static head, blocked pop-up reports in-dialog, hostile text escaped', () => {
        const createDOMPurify = require('dompurify');
        window.DOMPurify = createDOMPurify(window);
        window.salesDB = [line({ order_id: '<img src=x onerror=alert(1)>', storefront_sku: '"><script>alert(1)</script>', actual_sale_price: 10, total: 10, cogs_at_sale: 1 })];
        window.__renderSalesTableForTest();
        open('net');
        const written = [];
        const fakeWin = { document: { write: (s) => written.push(s), close: jest.fn(), title: '' }, print: jest.fn() };
        const realOpen = window.open;
        window.open = jest.fn(() => fakeWin);
        window.click_pfPrintPnl();
        expect(written).toHaveLength(1);
        expect(written[0].startsWith('<!DOCTYPE html><html><head>')).toBe(true);
        expect(written[0]).toContain('<style>');
        expect(written[0]).not.toMatch(/<img|<script/i);
        expect(written[0]).toContain('&lt;img src=x onerror=alert(1)&gt;');
        expect(fakeWin.document.title).toBe('Profit Forensicz P&L');
        window.open = jest.fn(() => null);
        window.click_pfPrintPnl();
        expect(ref('status').getAttribute('data-pf-kind')).toBe('error');
        expect(ref('status-text').textContent).toContain('Pop-up blocked');
        window.open = realOpen;
        delete window.DOMPurify;
    });

    describe('Export CSV click flow (PF_EXPORT_ENABLED = true)', () => {
        let realCreate;
        let realRevoke;
        let realExec;
        let realAnchorClick;
        let realBlob;
        let blobs;
        let anchorsClicked;
        beforeEach(() => {
            realBlob = window.Blob;
            window.Blob = function RecordingBlob(parts, opts) { this.parts = parts; this.type = opts && opts.type; };
            realCreate = window.URL.createObjectURL;
            realRevoke = window.URL.revokeObjectURL;
            realExec = window.executeWithButtonAction;
            realAnchorClick = window.HTMLAnchorElement.prototype.click;
            blobs = [];
            anchorsClicked = [];
            window.URL.createObjectURL = jest.fn((blob) => { blobs.push(blob); return 'blob:pf-test'; });
            window.URL.revokeObjectURL = jest.fn();
            window.HTMLAnchorElement.prototype.click = function () { anchorsClicked.push({ href: this.href, download: this.download, attached: document.body.contains(this) }); };
            window.executeWithButtonAction = jest.fn(async (_id, _loading, _done, cb) => cb());
        });
        afterEach(() => {
            jest.runOnlyPendingTimers(); // flush the deferred revokeObjectURL while the stub is still installed
            window.Blob = realBlob;
            window.URL.createObjectURL = realCreate;
            window.URL.revokeObjectURL = realRevoke;
            window.HTMLAnchorElement.prototype.click = realAnchorClick;
            if (realExec === undefined) delete window.executeWithButtonAction; else window.executeWithButtonAction = realExec;
        });

        // The real Blob is swapped for a recorder so the exact CSV text can be asserted synchronously.
        const readBlob = async (blob) => blob.parts.join('');

        test('the real delegator click runs the export through executeWithButtonAction and downloads a BOM-prefixed CSV', async () => {
            open('net');
            document.getElementById('pfExportBtn').click();
            await Promise.resolve();
            await Promise.resolve();
            expect(window.executeWithButtonAction).toHaveBeenCalledTimes(1);
            const args = window.executeWithButtonAction.mock.calls[0];
            expect(args.slice(0, 3)).toEqual(['pfExportBtn', 'Exporting...', 'Exported!']);
            expect(typeof args[3]).toBe('function');
            expect(blobs).toHaveLength(1);
            expect(blobs[0].type).toBe('text/csv;charset=utf-8');
            const text = await readBlob(blobs[0]);
            expect(text.startsWith('﻿')).toBe(true);
            expect(text.slice(1).split('\r\n')[0]).toBe(PF.CSV_HEADER.map((h) => '"' + h + '"').join(','));
            expect(anchorsClicked).toHaveLength(1);
            expect(anchorsClicked[0].download).toMatch(/^profit-forensicz-\d{4}-\d{2}-\d{2}\.csv$/);
            expect(anchorsClicked[0].attached).toBe(true);
            // The temporary anchor is removed again.
            expect(document.body.querySelectorAll('a[download]')).toHaveLength(0);
        });

        test('export covers the current filtered scope only', async () => {
            open('net');
            typeSearch('ebay');
            await window.click_pfExportCsv();
            const text = await readBlob(blobs[0]);
            expect(text.slice(1).split('\r\n')).toHaveLength(2); // header + the single eBay order
        });

        test('an empty scope exports a header-only file (valid CSV)', async () => {
            open('net');
            typeSearch('zzz-no-such-order');
            await window.click_pfExportCsv();
            const text = await readBlob(blobs[0]);
            expect(text.slice(1).split('\r\n')).toHaveLength(1);
        });

        test('error state: a failing download shows the in-dialog banner and no rejection escapes', async () => {
            open('net');
            window.URL.createObjectURL = jest.fn(() => { throw new Error('blob boom'); });
            await expect(window.click_pfExportCsv()).resolves.toBeUndefined();
            const status = ref('status');
            expect(status.hidden).toBe(false);
            expect(status.getAttribute('data-pf-kind')).toBe('error');
            expect(ref('status-text').textContent).toMatch(/^Export failed: blob boom/);
        });

        test('without executeWithButtonAction the export still runs (fallback path)', async () => {
            delete window.executeWithButtonAction;
            open('net');
            await window.click_pfExportCsv();
            expect(blobs).toHaveLength(1);
        });

        test('closed dialog: the handler is a no-op', async () => {
            open('net');
            dlgEl().close();
            await window.click_pfExportCsv();
            expect(window.URL.createObjectURL).not.toHaveBeenCalled();
            expect(window.executeWithButtonAction).not.toHaveBeenCalled();
        });
    });
});

describe('Hostile strings never become markup, attributes or tokens', () => {
    const HOSTILE = ['<img src=x onerror=alert(1)>', '"><script>alert(1)</script>', 'javascript:alert(1)', '=HYPERLINK("http://evil","x")', 'x'.repeat(5000), '__proto__', 'constructor'];

    test.each(HOSTILE.map((h) => [h.slice(0, 24), h]))('%s', (_n, hostile) => {
        jest.useFakeTimers();
        const raw = [line({ order_id: hostile, storefront_sku: hostile, internal_recipe_name: hostile, Source: hostile, actual_sale_price: 40, total: 40, shipping_city: hostile, tags: hostile, cogs_at_sale: 5, actual_shipping_cost: 3 })];
        // The journal's own Map grouping is safe for '__proto__'/'constructor'; sales-module's legacy `orderGroups = {}` is not
        // (pre-existing, reported separately), so feed the engine output directly instead of going through renderSalesTable.
        window.processedSalesDB = processRows(raw);
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const dlg = document.getElementById('profitForensiczModal');
        const rowEls = dlg.querySelectorAll('tbody[data-pf-ref="rows"] tr.pf-row');
        expect(rowEls).toHaveLength(1);
        expect(rowEls[0].querySelector('th').textContent).toBe(hostile);
        window.click_pfOpenXray(rowEls[0]);
        expect(dlg.querySelector('[data-pf-ref="xr-id"]').textContent).toBe(hostile);
        {
            const input = document.getElementById('pfSearch');
            input.value = hostile.slice(0, 200);
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
            jest.advanceTimersByTime(160);
        }
        // No element other than the static/templated ones exists.
        expect(dlg.querySelectorAll('img, script, iframe, a, svg, object, embed, form').length).toBe(0);
        // No attribute anywhere in the dialog carries any piece of the hostile data.
        dlg.querySelectorAll('*').forEach((node) => {
            Array.from(node.attributes).forEach((a) => {
                expect(a.value).not.toContain('onerror');
                expect(a.value).not.toContain('<script');
                expect(a.value).not.toContain('javascript:');
                expect(a.value.includes(hostile) && hostile.length > 3).toBe(false);
            });
        });
        // Search is echoed as text only.
        expect(dlg.querySelector('[data-pf-ref="crumbs"]').textContent).toContain(PF.normalizeQuery(hostile).slice(0, 80));
        dlg.close();
        jest.useRealTimers();
    });

    test('__proto__ and constructor order ids are ordinary orders', () => {
        const j = PF.buildProfitJournal(processRows([
            line({ order_id: '__proto__', actual_sale_price: 10, total: 10 }),
            line({ order_id: 'constructor', actual_sale_price: 20, total: 20 })
        ]));
        expect(j.orders.map((o) => o.orderId).sort()).toEqual(['__proto__', 'constructor']);
        expect(j.orderIndex.get('__proto__')).toBeDefined();
        expect(({}).polluted).toBeUndefined();
    });
});

// ---------- label postage source (feat/label-cost-source Batch 1, read side only) ----------
describe('Postage source passthrough (sales_ledger.postage_source; column not yet applied)', () => {
    const withSource = (ids, src) => rawRows(ids).map((r) => ({ ...r, postage_source: src }));
    const postageNotes = (j, orderIdx) => j.entries.filter((e) => e.orderIdx === orderIdx && e.bucket === 'LABEL_POSTAGE').map((e) => e.note);

    test('engineParts.postageSource carries the column value, null when the column is absent (pre-migration rows)', () => {
        const before = processRows(rawRows(['FX-1']));
        expect(before[0].engineParts.postageSource).toBeNull();
        expect(before[0].engineParts.v).toBe(1);
        expect(processRows(withSource(['FX-1'], 'billing_csv'))[0].engineParts.postageSource).toBe('billing_csv');
        expect(processRows(withSource(['FX-1'], ''))[0].engineParts.postageSource).toBeNull();
        expect(processRows(withSource(['FX-1'], 42))[0].engineParts.postageSource).toBeNull();
    });

    test('not_required on any row of a $0-postage order suppresses the nolabel flag (order level), arithmetic unchanged', () => {
        const base = PF.buildProfitJournal(processRows(rawRows(['FX-9']))).orders[0];
        expect(base.flags).toContain('nolabel');
        const nr = processRows(withSource(['FX-9'], 'not_required'));
        expect(nr[0].engineParts.postageBasis).toBe('None');
        const o = PF.buildProfitJournal(nr).orders[0];
        expect(o.flags).not.toContain('nolabel');
        expect(o.basis.postage).toBe('None');
        expect(o.postageSource).toBe('not_required');
        expect(o.cents).toEqual(base.cents);
        // Multi-row order: the source on ONE row is enough (FX-3 has a $0 revenue row next to a $5 gift label).
        const fx3 = rawRows(['FX-3']);
        fx3[0].postage_source = 'not_required';
        fx3[1].actual_shipping_cost = 0;
        fx3[0].actual_shipping_cost = 0;
        expect(PF.buildProfitJournal(processRows(fx3)).orders[0].flags).not.toContain('nolabel');
    });

    test('a recorded cost always wins: not_required with cost > 0 stays Recorded', () => {
        const p = processRows(withSource(['FX-1'], 'not_required'));
        expect(p[0].engineParts.postageBasis).toBe('Recorded');
        const j = PF.buildProfitJournal(p);
        expect(j.orders[0].basis.postage).toBe('Recorded');
        expect(postageNotes(j, 0)).toEqual(['Label cost on file · Source: no label needed']);
    });

    test('cost > 0 with a NULL source stays Recorded with "Source not recorded"; every allowed value has fixed text', () => {
        const j = PF.buildProfitJournal(processRows(rawRows(['FX-1'])));
        expect(j.orders[0].basis.postage).toBe('Recorded');
        expect(postageNotes(j, 0)).toEqual(['Label cost on file · Source not recorded']);
        expect(j.orders[0].postageSource).toBe('not_recorded');
        [['label_tag', 'Source: Shopify order tag'], ['billing_csv', 'Source: Shopify Billing CSV'], ['manual', 'Source: entered by hand'],
            ['etsy_statement', 'Source: Etsy statement'], ['not_required', 'Source: no label needed']].forEach(([src, text]) => {
            const jj = PF.buildProfitJournal(processRows(withSource(['FX-1'], src)));
            expect(postageNotes(jj, 0)).toEqual(['Label cost on file · ' + text]);
            expect(jj.orders[0].postageSource).toBe(src);
        });
        expect(PF.postageSourceKey('__proto__')).toBe('unrecognised');
        expect(PF.postageSourceKey('constructor')).toBe('unrecognised');
        expect(PF.postageSourceText('unrecognised')).toBe('Source not recognised');
    });

    test('rows of one order with different sources export as "mixed"', () => {
        const fx5 = rawRows(['FX-5']);
        fx5[0].postage_source = 'label_tag';
        fx5[1].postage_source = 'billing_csv';
        expect(PF.buildProfitJournal(processRows(fx5)).orders[0].postageSource).toBe('mixed');
    });

    test('regression: every fixture keeps identical cents, flags and Σ entries with any source value', () => {
        Object.keys(FX).forEach((id) => {
            const ref = PF.buildProfitJournal(processRows(rawRows([id]))).orders[0];
            ['label_tag', 'billing_csv', 'manual', 'etsy_statement', 'bogus'].forEach((src) => {
                const o = PF.buildProfitJournal(processRows(withSource([id], src))).orders[0];
                expect(o.cents).toEqual(ref.cents);
                expect(o.flags).toEqual(ref.flags);
                expect(o.basis).toEqual(ref.basis);
            });
        });
        const s = PF.buildProfitJournal(processRows(GLOBAL_IDS.flatMap((id) => withSource([id], 'billing_csv')))).summary;
        expect(s.cents).toEqual({ charges: 83100, refunds: -3000, taxPassthrough: -1342, gross: 78758, fees: -3669, postage: -5250, cogs: -18800, net: 51039, residual: 0 });
    });

    test('CSV: postage_source is the last column and carries only the allowlisted key, never the raw string', () => {
        expect(PF.CSV_HEADER[PF.CSV_HEADER.length - 1]).toBe('postage_source');
        const raw = [line({ order_id: '#S1', actual_sale_price: 10, total: 10, actual_shipping_cost: 3, postage_source: '=HYPERLINK("http://evil")' })];
        const csv = PF.buildCsv(PF.buildProfitJournal(processRows(raw)), null);
        const row = csv.split('\r\n')[1];
        expect(row.endsWith(',"unrecognised"')).toBe(true);
        expect(csv).not.toMatch(/HYPERLINK|evil/);
        expect(row.split(',').length).toBe(PF.CSV_HEADER.length);
    });

    test('an unknown source string renders "Source not recognised" in the X-Ray and never reaches the DOM', () => {
        jest.useFakeTimers();
        const hostile = '<img src=x onerror=alert(1)>billing_csv';
        window.processedSalesDB = processRows([line({ order_id: '#SRC', actual_sale_price: 40, total: 40, cogs_at_sale: 5, actual_shipping_cost: 3, postage_source: hostile })]);
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const dlg = document.getElementById('profitForensiczModal');
        const rowEl = dlg.querySelector('tbody[data-pf-ref="rows"] tr.pf-row');
        window.click_pfOpenXray(rowEl);
        const titles = Array.from(dlg.querySelectorAll('[data-pf-ref="xr-entries"] li')).map((li) => li.title);
        expect(titles).toContain('Label cost on file · Source not recognised');
        expect(dlg.innerHTML).not.toContain('onerror');
        expect(dlg.textContent).not.toContain(hostile);
        expect(dlg.querySelectorAll('img').length).toBe(0);
        dlg.close();
        jest.useRealTimers();
    });
});

// ---------- performance ----------
describe('Performance (timings reported; limits are relative to the journal build time of the same run, floor 200 ms)', () => {
    function synthetic(n) {
        const raw = [];
        const rand = mulberry32(99);
        for (let i = 0; i < n; i++) {
            const month = String(1 + Math.floor(rand() * 12)).padStart(2, '0');
            const day = String(1 + Math.floor(rand() * 28)).padStart(2, '0');
            raw.push(line({
                order_id: `#P${i}`, actual_sale_price: 20 + Math.floor(rand() * 80), shipping: rand() < 0.5 ? 6 : 0, taxes: rand() < 0.5 ? 3 : 0,
                total: 50, cogs_at_sale: rand() < 0.8 ? 15 : null, actual_shipping_cost: rand() < 0.6 ? 7 : 0, storefront_sku: 'SKU-' + (i % 40),
                Source: rand() < 0.2 ? 'eBay' : 'web', sale_date: `2026-${month}-${day}`
            }));
        }
        return raw;
    }

    test('journal build at 91 and 20,000 rows and sort/scope (reported); search stays within the 20,000-row build time', () => {
        const small = processRows(synthetic(91));
        let t0 = Date.now();
        PF.buildProfitJournal(small);
        const ms91 = Date.now() - t0;

        const big = processRows(synthetic(20000));
        t0 = Date.now();
        const j = PF.buildProfitJournal(big);
        const ms20k = Date.now() - t0;
        expect(j.orders).toHaveLength(20000);

        t0 = Date.now();
        const pre = PF.filterPre(j.orders, 'all', PF.normalizeQuery('sku-7 ebay'), new Date(2026, 6, 1));
        const msSearch = Date.now() - t0;

        t0 = Date.now();
        const sums = PF.summarizeOrders(j.orders, pre);
        const sorted = PF.sortScope(j.orders, j.orders.map((o) => o.idx), { key: 'net', dir: 'asc' }, new Intl.Collator('en', { numeric: true }));
        const msScopeSort = Date.now() - t0;
        expect(sorted).toHaveLength(20000);
        expect(sums.orderCount).toBe(pre.length);

        console.log(`[PF perf] build 91 rows: ${ms91} ms | build 20,000 rows: ${ms20k} ms | search 20,000 blobs: ${msSearch} ms | scope sums + 20,000-row sort: ${msScopeSort} ms`);
        // Fixed millisecond limits were flaky on slow machines: build times are report-only, search is relative.
        expect(msSearch).toBeLessThanOrEqual(Math.max(ms20k, 200));
    });

    test('Phase 2: 20,000 orders, filtered resolveScope and every groupOrders stay within the journal build time of the same run', () => {
        const raw = processRows(synthetic(20000));
        let t0 = Date.now();
        const j = PF.buildProfitJournal(raw);
        const msBuild = Date.now() - t0;
        expect(j.orders).toHaveLength(20000);
        const now = new Date(2026, 6, 1);
        t0 = Date.now();
        const r = PF.resolveScope(j.orders, { range: 'ytd', q: 'net:>0 fees:>1 ch:web sku:sku-1 month:2026-01..2026-06', flag: 'feesest', dim: 'product', gsel: null }, now);
        const msScope = Date.now() - t0;
        expect(r.scope.length).toBeGreaterThan(0);
        let msGroup = 0;
        ['month', 'product', 'channel', 'type', 'state'].forEach((dim) => {
            t0 = Date.now();
            const g = PF.groupOrders(j.orders, null, dim);
            msGroup = Math.max(msGroup, Date.now() - t0);
            expect(g.reduce((a, x) => a + x.sums.orderCount, 0)).toBe(20000);
        });
        console.log(`[PF perf] build 20,000 orders: ${msBuild} ms | filtered resolveScope 20,000 orders: ${msScope} ms | slowest groupOrders 20,000 orders: ${msGroup} ms`);
        expect(msScope).toBeLessThanOrEqual(Math.max(msBuild, 200));
        expect(msGroup).toBeLessThanOrEqual(Math.max(msBuild, 200));
    });

    test('render of 1,000 rows in one pass (reported) and 200-row paging above the threshold with an observer', () => {
        jest.useFakeTimers({ doNotFake: ['Date', 'hrtime', 'performance'] });
        const raw1k = synthetic(1000);
        window.salesDB = raw1k;
        window.__renderSalesTableForTest();
        const nowMs = () => Number(process.hrtime.bigint()) / 1e6;
        let t0 = nowMs();
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const ms1k = Math.round(nowMs() - t0);
        const dlg = document.getElementById('profitForensiczModal');
        expect(dlg.querySelectorAll('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(1000);
        dlg.close();

        const observers = [];
        window.IntersectionObserver = class {
            constructor(cb) { this.cb = cb; observers.push(this); }
            observe() {}
            disconnect() { this.gone = true; }
        };
        window.salesDB = synthetic(1500);
        window.__renderSalesTableForTest();
        t0 = nowMs();
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const msPaged = Math.round(nowMs() - t0);
        expect(dlg.querySelectorAll('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(200);
        observers[observers.length - 1].cb([{ isIntersecting: true }]);
        expect(dlg.querySelectorAll('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(400);
        // Totals row still covers the whole scope, not just the rendered page.
        expect(dlg.querySelector('[data-pf-total="net"]').textContent).toBe(dlg.querySelector('.pf-wrow[data-pf-focus="net"] .pf-wamt').textContent);
        dlg.close();
        expect(observers[observers.length - 1].gone).toBe(true);
        delete window.IntersectionObserver;
        console.log(`[PF perf] open+render 1,000 rows (one pass): ${ms1k} ms | open+render 1,500 rows (first 200-row page): ${msPaged} ms`);
        jest.useRealTimers();
    });
});

// ---------- routing (kpi-reports-module.js) ----------
describe('openKPIReport routing and printKPIReport head fix', () => {
    let openSpy;
    beforeAll(() => {
        document.body.insertAdjacentHTML('beforeend', '<div id="kpiReportModal" style="display:none"><span id="kpiReportTitle"></span><div id="kpiReportContent"></div></div>');
        require('../assets/js/kpi-reports-module.js');
        window.DOMPurify = require('dompurify')(window);
        global.DOMPurify = window.DOMPurify;
    });
    afterAll(() => { delete window.DOMPurify; delete global.DOMPurify; });
    beforeEach(() => {
        jest.useFakeTimers();
        openSpy = jest.spyOn(window, 'openProfitForensicz');
        document.getElementById('kpiReportModal').style.display = 'none';
        window.salesDB = rawRows(GLOBAL_IDS);
        window.__renderSalesTableForTest();
    });
    afterEach(() => {
        openSpy.mockRestore();
        const d = document.getElementById('profitForensiczModal');
        if (d.hasAttribute('open')) d.close();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });
    const row = (kpiId) => {
        const el = document.createElement('div');
        el.setAttribute('data-kpi-id', kpiId);
        el.innerHTML = '<span>Label</span>';
        document.body.appendChild(el);
        return el;
    };

    test.each([['statRevenuezGross', 'gross'], ['statRevenuezNet', 'net'], ['statRevenuezROI', 'roc'], ['statRevenuezYield', 'unit'], ['statRevenuezCogs', 'cogs']])('%s opens PROFIT FORENSICZ on the %s lens and never touches the legacy modal', (kpiId, lens) => {
        const el = row(kpiId);
        window.openKPIReport(el);
        expect(openSpy).toHaveBeenCalledWith({ lens, trigger: el });
        expect(document.getElementById('profitForensiczModal').hasAttribute('open')).toBe(true);
        expect(document.getElementById('kpiReportModal').style.display).toBe('none');
        el.remove();
    });

    test('statRevenuezRaw and prototype-key ids keep the legacy report path', () => {
        window.generateReport_statRevenuezRaw = () => '<p>on hand</p>';
        ['statRevenuezRaw', 'constructor', '__proto__'].forEach((id) => {
            const el = row(id);
            window.openKPIReport(el);
            el.remove();
        });
        expect(openSpy).not.toHaveBeenCalled();
        expect(document.getElementById('kpiReportModal').style.display).toBe('flex');
    });

    test('printKPIReport keeps the <head>/<style>, sets the title as a property, sanitizes the body, and handles a blocked pop-up', () => {
        document.getElementById('kpiReportTitle').textContent = 'Gross <b>Report</b>';
        document.getElementById('kpiReportContent').innerHTML = '<table><tbody><tr><td>ok</td></tr></tbody></table><img src=x onerror=alert(1)>';
        const written = [];
        const fakeWin = { document: { write: (s) => written.push(s), close: jest.fn(), title: '' }, print: jest.fn() };
        const realOpen = window.open;
        window.open = jest.fn(() => fakeWin);
        window.printKPIReport();
        expect(written).toHaveLength(1);
        expect(written[0].startsWith('<!DOCTYPE html><html><head>')).toBe(true);
        expect(written[0]).toContain('<style>');
        expect(written[0]).toContain('<td>ok</td>');
        expect(written[0]).not.toMatch(/onerror/i);
        expect(written[0]).toContain('&lt;b&gt;Report&lt;/b&gt;');
        expect(fakeWin.document.title).toBe('Gross <b>Report</b> - Report');
        window.showToast = jest.fn();
        window.open = jest.fn(() => null);
        expect(() => window.printKPIReport()).not.toThrow();
        expect(window.showToast).toHaveBeenCalled();
        window.open = realOpen;
        delete window.showToast;
    });
});

// ---------- B3.1: ORDERZ ACTUAL NET opens PROFIT FORENSICZ; legacy popup and Gross/Net generators retired ----------
describe('B3.1 ACTUAL NET repoint and retired legacy popup', () => {
    const PF_UNAVAILABLE = 'PROFIT FORENSICZ is unavailable in this browser. Use Chrome 120 or newer.';
    const KPI_SRC = read('assets/js/kpi-reports-module.js');
    const PF_IDS = ['statRevenuezGross', 'statRevenuezNet', 'statRevenuezROI', 'statRevenuezYield', 'statRevenuezCogs'];
    let REAL_OPEN;
    let openSpy;
    let host;

    beforeAll(() => {
        if (!document.getElementById('kpiReportModal')) {
            document.body.insertAdjacentHTML('beforeend', '<div id="kpiReportModal" style="display:none"><span id="kpiReportTitle"></span><div id="kpiReportContent"></div></div>');
        }
        require('../assets/js/kpi-reports-module.js');
        REAL_OPEN = window.openProfitForensicz;
    });
    beforeEach(() => {
        jest.useFakeTimers();
        openSpy = jest.spyOn(window, 'openProfitForensicz');
        window.showToast = jest.fn();
        window.sysLog.mockClear();
        document.getElementById('kpiReportModal').style.display = 'none';
        document.getElementById('kpiReportTitle').textContent = '';
        document.getElementById('kpiReportContent').textContent = '';
        window.salesDB = rawRows(GLOBAL_IDS);
        window.__renderSalesTableForTest();
    });
    afterEach(() => {
        openSpy.mockRestore();
        window.openProfitForensicz = REAL_OPEN;
        delete window.showToast;
        const d = document.getElementById('profitForensiczModal');
        if (d.hasAttribute('open')) d.close();
        if (host) { host.remove(); host = null; }
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });
    /** Mounts the REAL ACTUAL NET button markup from index.html so the live delegator handles its click. */
    const mountActualNet = () => {
        expect(ACTUAL_NET_BTN).not.toBeNull();
        host = document.createElement('div');
        host.innerHTML = ACTUAL_NET_BTN;
        document.body.appendChild(host);
        return host.querySelector('button');
    };
    const kpiRow = (kpiId, labelText) => {
        const el = document.createElement('div');
        el.setAttribute('data-kpi-id', kpiId);
        const span = document.createElement('span');
        span.textContent = labelText || 'Label';
        el.appendChild(span);
        document.body.appendChild(el);
        return el;
    };

    test('ORDERZ ACTUAL NET carries the click_openProfitForensicz token and the delegator resolves it', () => {
        expect(ACTUAL_NET_BTN).not.toBeNull();
        expect(ACTUAL_NET_BTN).toContain('data-click="click_openProfitForensicz"');
        expect(ACTUAL_NET_BTN).toContain('aria-haspopup="dialog"');
        expect(DELEGATOR_SRC).toContain("case 'click_openProfitForensicz':");
        expect(typeof window.click_openProfitForensicz).toBe('function');
    });

    test('clicking ACTUAL NET opens PROFIT FORENSICZ on the net lens with exactly { lens, trigger }', () => {
        const btn = mountActualNet();
        btn.click();
        expect(openSpy).toHaveBeenCalledTimes(1);
        expect(openSpy).toHaveBeenCalledWith({ lens: 'net', trigger: btn });
        expect(Object.keys(openSpy.mock.calls[0][0]).sort()).toEqual(['lens', 'trigger']);
        expect(document.getElementById('profitForensiczModal').hasAttribute('open')).toBe(true);
        expect(window.showToast).not.toHaveBeenCalled();
    });

    test.each(['bogus', '', '__proto__', 'constructor', 'GROSS'])('an unknown data-pf-lens (%p) falls back to the net lens without throwing', (bad) => {
        const btn = mountActualNet();
        btn.setAttribute('data-pf-lens', bad);
        expect(() => window.click_openProfitForensicz(btn)).not.toThrow();
        expect(openSpy).toHaveBeenLastCalledWith({ lens: 'net', trigger: btn });
    });

    test('a valid data-pf-focus is passed, an invalid one is omitted, ACTUAL NET stays exact', () => {
        const btn = mountActualNet();
        btn.setAttribute('data-pf-lens', 'roc');
        btn.setAttribute('data-pf-focus', 'charges');
        btn.setAttribute('data-pf-range', 'd30');
        btn.setAttribute('data-pf-query', 'month:2026-02');
        btn.click();
        expect(openSpy).toHaveBeenCalledWith({ lens: 'roc', trigger: btn, focus: 'charges' });
        expect(Object.keys(openSpy.mock.calls[0][0]).sort()).toEqual(['focus', 'lens', 'trigger']);
        const d = document.getElementById('profitForensiczModal');
        ['bogus', '', '__proto__', 'constructor', 'CHARGES'].forEach((bad) => {
            if (d.hasAttribute('open')) d.close();
            openSpy.mockClear();
            btn.setAttribute('data-pf-focus', bad);
            window.click_openProfitForensicz(btn);
            expect(openSpy).toHaveBeenCalledTimes(1);
            expect(openSpy.mock.calls[0][0]).not.toHaveProperty('focus');
            expect(openSpy.mock.calls[0][0]).not.toHaveProperty('range');
            expect(openSpy.mock.calls[0][0]).not.toHaveProperty('query');
        });
        // The real ACTUAL NET markup (no data-pf-focus) still sends exactly { lens: 'net', trigger }.
        if (d.hasAttribute('open')) d.close();
        host.remove();
        openSpy.mockClear();
        const plain = mountActualNet();
        expect(plain.hasAttribute('data-pf-focus')).toBe(false);
        plain.click();
        expect(openSpy).toHaveBeenCalledWith({ lens: 'net', trigger: plain });
        expect(Object.keys(openSpy.mock.calls[0][0]).sort()).toEqual(['lens', 'trigger']);
    });

    test.each([
        ['the opener is missing', () => { delete window.openProfitForensicz; }],
        ['the dialog cannot open (returns false)', () => { openSpy.mockReturnValue(false); }],
        ['the opener throws', () => { openSpy.mockImplementation(() => { throw new Error('x'); }); }]
    ])('when %s, ACTUAL NET shows the unavailable toast once and does not throw', (_label, arrange) => {
        const btn = mountActualNet();
        arrange();
        btn.click();
        expect(window.showToast).toHaveBeenCalledTimes(1);
        expect(window.showToast).toHaveBeenCalledWith(PF_UNAVAILABLE, 'error');
        window.showToast.mockClear();
        expect(() => window.click_openProfitForensicz(btn)).not.toThrow();
        expect(window.showToast).toHaveBeenCalledWith(PF_UNAVAILABLE, 'error');
    });

    test('a throwing opener is logged through sysLog, and a missing showToast still does not throw', () => {
        const btn = mountActualNet();
        openSpy.mockImplementation(() => { throw new Error('x'); });
        btn.click();
        expect(window.sysLog).toHaveBeenCalledWith(expect.stringContaining('PROFIT FORENSICZ failed to open: x'), true);
        delete window.showToast;
        expect(() => window.click_openProfitForensicz(btn)).not.toThrow();
    });

    test.each([['returns false'], ['is missing']])('when the opener %s, the five STATZ profit rows show the unavailable message at once via text', (mode) => {
        PF_IDS.forEach((kpiId) => {
            if (mode === 'returns false') openSpy.mockReturnValue(false);
            else delete window.openProfitForensicz;
            const modal = document.getElementById('kpiReportModal');
            const titleEl = document.getElementById('kpiReportTitle');
            const contentEl = document.getElementById('kpiReportContent');
            modal.style.display = 'none';
            titleEl.textContent = '';
            contentEl.textContent = '';
            const el = kpiRow(kpiId);
            window.openKPIReport(el);
            // Synchronous: before any timer runs.
            expect(contentEl.textContent).toBe(PF_UNAVAILABLE);
            expect(titleEl.textContent).toBe('PROFIT FORENSICZ');
            expect(modal.style.display).toBe('flex');
            jest.advanceTimersByTime(60);
            expect(contentEl.textContent).toBe(PF_UNAVAILABLE);
            expect(contentEl.textContent).not.toMatch(/under construction|Generating report/);
            el.remove();
            window.openProfitForensicz = openSpy;
        });
    });

    test('the fallback never parses the row label as markup', () => {
        openSpy.mockReturnValue(false);
        delete window.__pwn;
        const el = kpiRow('statRevenuezNet', '<img src=x onerror=window.__pwn=1>');
        window.openKPIReport(el);
        jest.advanceTimersByTime(60);
        const contentEl = document.getElementById('kpiReportContent');
        expect(contentEl.querySelector('img')).toBeNull();
        expect(contentEl.children.length).toBe(0);
        expect(document.getElementById('kpiReportTitle').querySelector('img')).toBeNull();
        expect(window.__pwn).toBeUndefined();
        el.remove();
    });

    test('index.html no longer carries the retired Actual Net popup markup or its tokens', () => {
        ['actual-net-modal', 'actualNetSearch', 'actualNetContainer', 'click_openActualNetModal', 'click_closeActualNetModal', 'input_actualNetSearch', 'click_actualNetSort_']
            .forEach((s) => expect(INDEX_HTML).not.toContain(s));
    });

    test('the delegator no longer has the retired popup open/close/search cases', () => {
        ["case 'click_openActualNetModal':", "case 'click_closeActualNetModal':", "case 'input_actualNetSearch':"]
            .forEach((s) => expect(DELEGATOR_SRC).not.toContain(s));
    });

    test('the Gross/Net legacy report generators are retired while Raw/Built remain', () => {
        expect(KPI_SRC).not.toContain('generateReport_statRevenuezGross');
        expect(KPI_SRC).not.toContain('generateReport_statRevenuezNet');
        expect(KPI_SRC).toContain('window.generateReport_statRevenuezRaw = function');
        expect(KPI_SRC).toContain('window.generateReport_statRevenuezBuilt = function');
    });
});

// ---------- B3.2: STATZ compact profit bridge, monthly series and launcher options ----------
describe('B3.2 compact bridge, monthly series and launcher options', () => {
    const WALK_KEYS = ['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net'];
    const ROW_ATTRS = new Set(['type', 'class', 'data-click', 'data-pf-lens', 'data-pf-focus', 'data-pf-kind', 'aria-label']);
    const HOSTILE = '<img src=x onerror=window.__pwn=1>';
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const q = (sel) => dlgEl().querySelector(sel);
    const qa = (sel) => Array.from(dlgEl().querySelectorAll(sel));
    const ref = (name) => q(`[data-pf-ref="${name}"]`);
    const pressed = () => qa('.pf-wrow[aria-pressed="true"]').map((b) => b.getAttribute('data-pf-focus'));
    const rangeOn = () => qa('[data-pf-range][aria-pressed="true"]').map((b) => b.getAttribute('data-pf-range'));
    const ledgerRows = () => qa('tbody[data-pf-ref="rows"] tr.pf-row');
    const money = (t) => parseFloat(String(t).replace('−', '-').replace(/[$,+]/g, ''));
    let box;

    function loadGlobal() {
        window.salesDB = rawRows(GLOBAL_IDS.concat(['FX-RES']));
        window.__renderSalesTableForTest();
    }
    function openWith(extra) {
        return window.openProfitForensicz({ lens: 'net', trigger: document.body, ...(extra || {}) });
    }

    beforeAll(() => {
        require('../assets/js/kpi-reports-module.js');
    });
    beforeEach(() => {
        jest.useFakeTimers();
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        box = document.createElement('div');
        document.body.appendChild(box);
        loadGlobal();
    });
    afterEach(() => {
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        box.remove();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    test('exports the compact renderer and the monthly series helper', () => {
        expect(typeof PF.renderCompactWalk).toBe('function');
        expect(typeof PF.monthlySeries).toBe('function');
    });

    test('compact rows equal the dialog walk amounts and residual line; Net equals the journal and the hub', () => {
        expect(openWith()).toBe(true);
        const j = PF.getJournal();
        expect(j.summary.cents.residual).not.toBe(0); // FX-RES keeps the non-zero residual path covered
        PF.renderCompactWalk(box, j);
        const rows = Array.from(box.querySelectorAll('.pf-cwrow'));
        expect(rows.map((r) => r.getAttribute('data-pf-focus'))).toEqual(WALK_KEYS);
        rows.forEach((r) => {
            const k = r.getAttribute('data-pf-focus');
            expect(r.querySelector('.pf-cwamt').textContent).toBe(q(`.pf-wrow[data-pf-focus="${k}"] .pf-wamt`).textContent);
        });
        expect(box.querySelector('.pf-cresidual').textContent).toBe(ref('residual').textContent);
        expect(box.querySelector('.pf-cresidual').getAttribute('data-pf-tone')).toBe('warn');
        const netText = box.querySelector('.pf-cwrow[data-pf-focus="net"] .pf-cwamt').textContent;
        expect(netText).toBe(PF.fmtCents(j.summary.cents.net));
        expect(money(netText)).toBeCloseTo(money(document.getElementById('statStatzNet').innerText), 2);
        expect(box.getAttribute('aria-busy')).toBe('false');
    });

    test('row attributes are allowlisted, each row has a hidden sign glyph and a dollar amount, no style attribute', () => {
        PF.renderCompactWalk(box, PF.getJournal());
        const rows = Array.from(box.querySelectorAll('.pf-cwrow'));
        expect(rows).toHaveLength(8);
        rows.forEach((r, i) => {
            expect(r.tagName).toBe('BUTTON');
            r.getAttributeNames().forEach((n) => expect(ROW_ATTRS.has(n)).toBe(true));
            expect(r.getAttribute('type')).toBe('button');
            expect(r.getAttribute('data-click')).toBe('click_openProfitForensicz');
            expect(r.getAttribute('data-pf-lens')).toBe('net');
            expect(r.getAttribute('data-pf-focus')).toBe(WALK_KEYS[i]);
            expect(['total', 'step', 'pass']).toContain(r.getAttribute('data-pf-kind'));
            expect(r.hasAttribute('style')).toBe(false);
            const sign = r.querySelector('.pf-cwsign');
            expect(sign.getAttribute('aria-hidden')).toBe('true');
            expect(sign.textContent).toBe(r.getAttribute('data-pf-kind') === 'total' ? '=' : '−');
            expect(r.querySelector('.pf-cwamt').textContent).toContain('$');
            expect(r.getAttribute('aria-label')).toBe(r.querySelector('.pf-cwlabel').textContent + ': ' + r.querySelector('.pf-cwamt').textContent + '. Open PROFIT FORENSICZ sorted by this amount.');
        });
        expect(box.querySelectorAll('[style]')).toHaveLength(0);
    });

    test('clicking a compact row opens the dialog through the real delegator, sorted by that row', () => {
        PF.renderCompactWalk(box, PF.getJournal());
        const row = box.querySelector('.pf-cwrow[data-pf-focus="postage"]');
        row.click();
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(pressed()).toEqual(['postage']);
        expect(q('.pf-table').getAttribute('data-pf-focus')).toBe('postage');
        expect(q('[data-pf-sort="postage"]').closest('th').getAttribute('aria-sort')).toBe('ascending');
        expect(q('[data-pf-lens="net"]').getAttribute('aria-selected')).toBe('true');
    });

    test('hostile product name, order id and sale date never become markup', () => {
        delete window.__pwn;
        const j = PF.buildProfitJournal(processRows([
            line({ order_id: HOSTILE, internal_recipe_name: HOSTILE, storefront_sku: HOSTILE, sale_date: HOSTILE, actual_sale_price: 40, total: 40, cogs_at_sale: 10, actual_shipping_cost: 5 })
        ]));
        PF.renderCompactWalk(box, j);
        expect(box.querySelector('img')).toBeNull();
        expect(box.innerHTML).not.toMatch(/onerror/i);
        expect(window.__pwn).toBeUndefined();
        expect(PF.monthlySeries(j)).toEqual({ months: [], undated: { gross: j.summary.cents.gross, net: j.summary.cents.net } });
    });

    test('Loading, Empty and repeat renders: fixed texts, -- amounts, no accumulation', () => {
        PF.renderCompactWalk(box, null);
        expect(box.getAttribute('aria-busy')).toBe('true');
        expect(box.querySelector('.pf-cstatus').textContent).toBe('Waiting for the sales ledger...');
        expect(box.querySelector('.pf-cstatus').getAttribute('role')).toBe('status');
        const loading = Array.from(box.querySelectorAll('.pf-cwrow'));
        expect(loading).toHaveLength(8);
        loading.forEach((r) => expect(r.querySelector('.pf-cwamt').textContent).toBe('--'));
        PF.renderCompactWalk(box, null);
        expect(box.querySelectorAll('.pf-cwrow')).toHaveLength(8);

        PF.renderCompactWalk(box, PF.buildProfitJournal([]));
        expect(box.getAttribute('aria-busy')).toBe('false');
        expect(box.querySelector('.pf-cempty').textContent).toBe('No orders yet');
        expect(box.querySelectorAll('button')).toHaveLength(0);

        const j = PF.getJournal();
        PF.renderCompactWalk(box, j);
        PF.renderCompactWalk(box, j);
        expect(box.querySelectorAll('.pf-cwrow')).toHaveLength(8);
        expect(box.querySelectorAll('.pf-cresidual')).toHaveLength(1);
        expect(box.querySelectorAll('.pf-cstatus, .pf-cempty')).toHaveLength(0);
        expect(() => PF.renderCompactWalk(null, j)).not.toThrow();
    });

    test('monthlySeries: months ascending, months + undated add up to the journal totals in integer cents', () => {
        const rows = [
            line({ order_id: '__proto__', sale_date: null, actual_sale_price: 50, total: 50, cogs_at_sale: 10, actual_shipping_cost: 5 }),
            line({ order_id: 'constructor', sale_date: 'not a date', actual_sale_price: 70, total: 70, cogs_at_sale: 12, actual_shipping_cost: 5 }),
            line({ order_id: '#M-3', sale_date: '2026-03-02', actual_sale_price: 90, total: 90, cogs_at_sale: 20, actual_shipping_cost: 6 }),
            line({ order_id: '#M-1', sale_date: '2026-01-31', actual_sale_price: 60, total: 60, cogs_at_sale: 15, actual_shipping_cost: 5 }),
            line({ order_id: '#M-2a', sale_date: '2026-02-10', actual_sale_price: 33.33, total: 33.33, cogs_at_sale: 9.99, actual_shipping_cost: 4.44 }),
            line({ order_id: '#M-2b', sale_date: '2026-02-28T10:00:00Z', actual_sale_price: 41.17, total: 41.17, cogs_at_sale: 7.77, actual_shipping_cost: 3.33 }),
            line({ order_id: '#M-X', sale_date: '2026-13-01', actual_sale_price: 10, total: 10, cogs_at_sale: 2, actual_shipping_cost: 0 })
        ];
        const j = PF.buildProfitJournal(processRows(rows));
        const s = PF.monthlySeries(j);
        expect(s.months.map((m) => m.key)).toEqual(['2026-01', '2026-02', '2026-03']);
        const sum = (f) => s.months.reduce((a, m) => a + m[f], 0) + s.undated[f];
        expect(sum('gross')).toBe(j.summary.cents.gross);
        expect(sum('net')).toBe(j.summary.cents.net);
        [...s.months.flatMap((m) => [m.gross, m.net]), s.undated.gross, s.undated.net].forEach((v) => expect(Number.isInteger(v)).toBe(true));
        expect(s.undated.gross).not.toBe(0); // __proto__, constructor and the bad month are undated
        const feb = s.months.find((m) => m.key === '2026-02');
        const febOrders = j.orders.filter((o) => o.month === '2026-02');
        expect(febOrders).toHaveLength(2);
        expect(feb.gross).toBe(febOrders.reduce((a, o) => a + o.cents.gross, 0));
        [null, undefined, {}, { orders: 'x' }, 5, PF.buildProfitJournal([])].forEach((bad) => {
            expect(PF.monthlySeries(bad)).toEqual({ months: [], undated: { gross: 0, net: 0 } });
        });
    });

    test('launcher focus: a valid key presses that walk row and sorts the ledger; invalid keys are ignored', () => {
        expect(openWith({ focus: 'gross' })).toBe(true);
        expect(pressed()).toEqual(['gross']);
        expect(q('.pf-table').getAttribute('data-pf-focus')).toBe('gross');
        expect(q('[data-pf-sort="gross"]').closest('th').getAttribute('aria-sort')).toBe('descending');
        dlgEl().close();
        ['bogus', '__proto__', 'constructor', 'CHARGES', 5, {}].forEach((bad) => {
            expect(openWith({ focus: bad })).toBe(true);
            expect(pressed()).toEqual([]);
            expect(q('.pf-table').getAttribute('data-pf-focus')).toBe('none');
            dlgEl().close();
        });
    });

    test('launcher range: a preset chip is applied; custom and unknown values fall back to All time', () => {
        expect(openWith({ range: 'd30' })).toBe(true);
        expect(rangeOn()).toEqual(['d30']);
        dlgEl().close();
        ['custom', 'bogus', '__proto__', 7].forEach((bad) => {
            expect(openWith({ range: bad })).toBe(true);
            expect(rangeOn()).toEqual(['all']);
            expect(ref('range-panel') ? ref('range-panel').hidden : true).toBe(true);
            dlgEl().close();
        });
    });

    test('launcher query: only the exact month:YYYY-MM shape is applied to the search box and the ledger scope', () => {
        const all = PF.getJournal().orders.length;
        const feb = PF.getJournal().orders.filter((o) => o.month === '2026-02').length;
        expect(feb).toBeGreaterThan(0);
        expect(openWith({ query: 'month:2026-02' })).toBe(true);
        expect(document.getElementById('pfSearch').value).toBe('month:2026-02');
        expect(ledgerRows()).toHaveLength(feb);
        jest.advanceTimersByTime(500); // a pending search debounce never wipes the launcher query
        expect(document.getElementById('pfSearch').value).toBe('month:2026-02');
        expect(ledgerRows()).toHaveLength(feb);
        dlgEl().close();
        ['<img src=x onerror=1>', 'month:2026-02 extra', 'order:#FX-1', 'month:2026-02' + 'x'.repeat(187), 5, null].forEach((bad) => {
            expect(openWith({ query: bad })).toBe(true);
            expect(document.getElementById('pfSearch').value).toBe('');
            expect(ledgerRows()).toHaveLength(all);
            expect(dlgEl().querySelector('img')).toBeNull();
            dlgEl().close();
        });
    });

    test('a resume open ignores the launcher focus, range and query', () => {
        expect(openWith({ resume: { lens: 'net' }, focus: 'gross', range: 'd30', query: 'month:2026-02' })).toBe(true);
        expect(pressed()).toEqual([]);
        expect(rangeOn()).toEqual(['all']);
        expect(document.getElementById('pfSearch').value).toBe('');
        expect(q('[data-pf-sort="gross"]').closest('th').getAttribute('aria-sort')).toBe('none');
    });

    test('a second launch while the dialog is open returns true and leaves the open state unchanged', () => {
        expect(openWith()).toBe(true);
        const before = ledgerRows().length;
        expect(openWith({ focus: 'gross', range: 'd30', query: 'month:2026-02' })).toBe(true);
        expect(pressed()).toEqual([]);
        expect(rangeOn()).toEqual(['all']);
        expect(document.getElementById('pfSearch').value).toBe('');
        expect(ledgerRows()).toHaveLength(before);
    });
});

// ---------- B4f: label-cost aging (plan feat-label-cost-source-2.md section 6) ----------
describe('Label-cost aging: recurrence guard (B4f)', () => {
    const costed = (id, date, over) => line({ order_id: id, actual_sale_price: 50, total: 50, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: date, ...over });
    const bare = (id, date, over) => line({ order_id: id, actual_sale_price: 60, total: 60, actual_shipping_cost: 0, cogs_at_sale: 15, sale_date: date, ...over });
    const J = (rows) => PF.buildProfitJournal(processRows(rows));
    const LAPSED = () => [costed('#A', '2026-03-01'), bare('#B', '2026-03-10'), bare('#C', '2026-03-20')];
    const hubRow = () => document.getElementById('statStatzLabelRow');
    const hubNote = () => document.getElementById('statStatzLabelNote');
    /** Real path: renderSalesTable -> neogleamz:processed-sales -> idle build -> painter. */
    function publish(raw) {
        window.salesDB = raw;
        window.__renderSalesTableForTest();
        jest.advanceTimersByTime(2500);
    }

    beforeEach(() => { jest.useFakeTimers(); });
    afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers(); });

    test('lapsed: newest costed order date, and the shipped orders since without a label cost', () => {
        expect(PF.labelCostAging(J(LAPSED()))).toEqual({ state: 'lapsed', lastDate: '2026-03-01', missingSince: 2, missingTotal: 2 });
    });

    test('never: no order has a label cost on file', () => {
        expect(PF.labelCostAging(J([bare('#B', '2026-03-10'), bare('#C', '2026-03-20')]))).toEqual({ state: 'never', lastDate: '', missingSince: 2, missingTotal: 2 });
    });

    test('gaps only: missing orders exist but all are older than the newest costed order', () => {
        expect(PF.labelCostAging(J([bare('#B', '2026-02-01'), costed('#A', '2026-03-01')]))).toEqual({ state: 'gaps', lastDate: '2026-03-01', missingSince: 0, missingTotal: 1 });
    });

    test('clear: every shipped order has a label cost', () => {
        expect(PF.labelCostAging(J([costed('#A', '2026-03-01'), costed('#B', '2026-03-05')]))).toEqual({ state: 'clear', lastDate: '2026-03-05', missingSince: 0, missingTotal: 0 });
        expect(PF.labelCostAging(null)).toEqual({ state: 'clear', lastDate: '', missingSince: 0, missingTotal: 0 });
    });

    test('a same-day order is not "since" (strictly after)', () => {
        expect(PF.labelCostAging(J([costed('#A', '2026-03-01'), bare('#B', '2026-03-01')]))).toMatchObject({ state: 'gaps', missingSince: 0, missingTotal: 1 });
    });

    test('an undated (or hostile-dated) costed order never sets the newest date', () => {
        expect(PF.labelCostAging(J([costed('#A', ''), bare('#B', '2026-03-10')]))).toMatchObject({ state: 'never', lastDate: '' });
        expect(PF.labelCostAging(J([costed('#A', '<img src=x onerror=alert(1)>'), bare('#B', '2026-03-10')]))).toMatchObject({ state: 'never', lastDate: '' });
    });

    test('not_required and unfulfilled orders never count as missing', () => {
        expect(PF.labelCostAging(J([costed('#A', '2026-03-01'), bare('#B', '2026-03-10', { postage_source: 'not_required' })])).state).toBe('clear');
        expect(PF.labelCostAging(J([costed('#A', '2026-03-01'), bare('#B', '2026-03-10', { fulfillment_status: 'pending', lineitem_fulfillment_status: 'pending' })])).state).toBe('clear');
    });

    test('permutation invariant, memoized per journal, and missingTotal equals summary.flagCounts.nolabel', () => {
        const ref = PF.labelCostAging(J(LAPSED()));
        expect(PF.labelCostAging(J(LAPSED().reverse()))).toEqual(ref);
        const j = J(rawRows(GLOBAL_IDS.concat(['FX-RES'])));
        const a = PF.labelCostAging(j);
        expect(PF.labelCostAging(j)).toBe(a);
        expect(a.missingTotal).toBe(j.summary.flagCounts.nolabel);
        expect(a.missingTotal).toBeGreaterThan(0);
    });

    test('Red Flagz subtext wording (fixed templates, singular/plural)', () => {
        const base = 'Postage is missing, so net is overstated';
        expect(PF.nolabelSubtext({ state: 'lapsed', lastDate: '2026-05-26', missingSince: 38, missingTotal: 40 }))
            .toBe(base + '. Newest order with a label cost: 2026-05-26. 38 shipped orders since have none.');
        expect(PF.nolabelSubtext({ state: 'lapsed', lastDate: '2026-05-26', missingSince: 1, missingTotal: 1 }))
            .toBe(base + '. Newest order with a label cost: 2026-05-26. 1 shipped order since has none.');
        expect(PF.nolabelSubtext({ state: 'never', lastDate: '', missingSince: 3, missingTotal: 3 })).toBe(base + '. No order has a label cost on file yet.');
        expect(PF.nolabelSubtext({ state: 'gaps', lastDate: '2026-12-10', missingSince: 0, missingTotal: 2 })).toBe(base + '. Newest order with a label cost: 2026-12-10.');
        expect(PF.nolabelSubtext({ state: 'clear', lastDate: '', missingSince: 0, missingTotal: 0 })).toBe(base);
        expect(PF.nolabelSubtext(null)).toBe(base);
    });

    test('Red Flagz in the open dialog shows the aging sentence; a zero count still says "None in this scope"', () => {
        window.processedSalesDB = processRows(LAPSED());
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const dlg = document.getElementById('profitForensiczModal');
        const sub = (k) => dlg.querySelector(`.pf-rrow[data-pf-flag="${k}"] .pf-rsub`).textContent;
        expect(sub('nolabel')).toBe('Postage is missing, so net is overstated. Newest order with a label cost: 2026-03-01. 2 shipped orders since have none.');
        expect(sub('noreconcile')).toBe('None in this scope');
        dlg.close();
        window.processedSalesDB = processRows([costed('#A', '2026-03-01')]);
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        expect(sub('nolabel')).toBe('None in this scope');
        dlg.close();
    });

    test('hub row markup: passive (no handler, no role, no tabindex), hidden until the first build', () => {
        expect(HUB_LABEL_ROW).toContain('id="statStatzLabelRow"');
        expect(HUB_LABEL_ROW).toContain('style="display:none;"');
        expect(HUB_LABEL_ROW).toContain('<strong id="statStatzLabelNote"');
        expect(HUB_LABEL_ROW).not.toMatch(/data-click|role=|tabindex|\son\w+=/i);
        // It lives inside the STATZ hub card, after the COGS row.
        const statz = INDEX_HTML.slice(INDEX_HTML.indexOf('data-click="click_showSalezPane_analyticz"'), INDEX_HTML.indexOf('data-click="click_showSalezPane_commandz"'));
        expect(statz.indexOf('id="statStatzRawExp"')).toBeLessThan(statz.indexOf('id="statStatzLabelRow"'));
        expect(statz.indexOf('id="statStatzLabelRow"')).toBeGreaterThan(-1);
    });

    test('hub row: lapsed and never are shown with exact text; clear and gaps are hidden (zero-refresh via processed-sales)', () => {
        publish(LAPSED());
        expect(hubRow().style.display).not.toBe('none');
        expect(hubNote().textContent).toBe('2 missing since 2026-03-01');
        expect(hubRow().getAttribute('title')).toBe('Newest order with a label cost: 2026-03-01 (order date, not the day the cost was entered). 2 shipped orders since have none.');

        publish([bare('#B', '2026-03-10')]);
        expect(hubRow().style.display).not.toBe('none');
        expect(hubNote().textContent).toBe('None on file');
        expect(hubRow().getAttribute('title')).toBe('No order has a label cost on file yet. 1 shipped order has none.');

        publish([costed('#A', '2026-03-01')]);
        expect(hubRow().style.display).toBe('none');
        publish([bare('#B', '2026-02-01'), costed('#A', '2026-03-01')]);
        expect(hubRow().style.display).toBe('none');
        expect(hubRow().hasAttribute('title')).toBe(false);
    });

    test('hub row: textContent only; a hostile sale_date or order id never becomes markup', () => {
        publish([costed('<img src=x onerror=alert(1)>', '<img src=x onerror=alert(2)>'), bare('#B', '2026-03-10')]);
        expect(hubNote().textContent).toBe('None on file');
        expect(hubRow().innerHTML).not.toMatch(/<img|onerror/);
        expect(hubRow().querySelectorAll('img').length).toBe(0);
    });

    test('hub row error state: a failed build shows "Check unavailable" with the fixed tooltip', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const real = window.processedSalesDB;
        window.processedSalesDB = new Proxy([], { get(t, k) { if (k === 'length') throw new Error('boom'); return Reflect.get(t, k); } });
        window.dispatchEvent(new window.CustomEvent('neogleamz:processed-sales', { detail: { rowCount: 0, orderCount: 0 } }));
        jest.advanceTimersByTime(2500);
        expect(hubRow().style.display).not.toBe('none');
        expect(hubNote().textContent).toBe('Check unavailable');
        expect(hubRow().getAttribute('title')).toBe('The label-cost check could not run. Open PROFIT FORENSICZ for details.');
        expect(window.sysLog).toHaveBeenCalledWith(expect.stringContaining('idle build failed: boom'), true, null, true);
        window.processedSalesDB = real;
        warn.mockRestore();
        // Recovery: the next good build repaints from data.
        publish(LAPSED());
        expect(hubNote().textContent).toBe('2 missing since 2026-03-01');
    });

    test('the painter is null-safe when the hub elements are absent', () => {
        const row = hubRow();
        const parent = row.parentNode;
        parent.removeChild(row);
        expect(() => PF.paintLabelCostAging(J(LAPSED()), '')).not.toThrow();
        expect(() => PF.paintLabelCostAging(null, 'boom')).not.toThrow();
        parent.appendChild(row);
    });
});

// =====================================================================================
// PROFIT FORENSICZ Phase 2 (plan docs/plans/feat-profit-forensicz-phase-2-1.md)
// =====================================================================================

/** DOM money text -> integer cents ("+$1,234.50" / "−$3.00" / "$0.00"). Integer arithmetic only (L-7). */
function centsOf(text) {
    const s = String(text).replace(/[$,+\s]/g, '').replace('−', '-');
    const neg = s.charAt(0) === '-';
    const body = neg ? s.slice(1) : s;
    const [whole, frac = ''] = body.split('.');
    const c = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
    return neg ? 0 - c : c;
}
const CENT_KEYS_T = ['charges', 'refunds', 'taxPassthrough', 'gross', 'fees', 'postage', 'cogs', 'net', 'residual'];
const P2_NOW = new Date(2026, 2, 25); // 2026-03-25 local
/** Engine rows with a stored net_profit set by `fn(row)` (null leaves it NULL). */
function withStored(processed, fn) { processed.forEach((r) => { r.net_profit = fn(r); }); return processed; }
const J = (rows) => PF.buildProfitJournal(processRows(rows));

describe('Phase 2 B2.1: four new Red Flagz and journal fields', () => {
    test('centsOf parses DOM money text to integer cents', () => {
        expect(centsOf('$1,234.50')).toBe(123450);
        expect(centsOf('+$0.07')).toBe(7);
        expect(centsOf('−$3.00')).toBe(-300);
        expect(centsOf('$0.00')).toBe(0);
    });

    test('FLAG_KEYS order, flagCounts has exactly the 8 keys, and a count equals the number of flagged orders', () => {
        expect([...PF.FLAG_KEYS]).toEqual(['lost', 'noreconcile', 'unknowntype', 'nolabel', 'drift', 'taxcostonly', 'cogsfallback', 'feesest']);
        expect(Object.isFrozen(PF.FLAG_KEYS)).toBe(true);
        const j = J(rawRows(GLOBAL_IDS.concat(['FX-RES'])));
        expect(Object.keys(j.summary.flagCounts).sort()).toEqual([...PF.FLAG_KEYS].sort());
        PF.FLAG_KEYS.forEach((f) => expect(j.summary.flagCounts[f]).toBe(j.orders.filter((o) => o.flags.includes(f)).length));
        // Push order follows FLAG_KEYS on every order.
        j.orders.forEach((o) => expect(o.flags).toEqual(PF.FLAG_KEYS.filter((f) => o.flags.includes(f))));
    });

    test('drift: stored equals engine, off by 5 (no flag), off by 6 (flag); NULL, partial and non-numeric never flag', () => {
        const one = (fn) => PF.buildProfitJournal(withStored(processRows(rawRows(['FX-1'])), fn)).orders[0];
        const eq = one((r) => r.net);
        expect(eq.storedNetCents).toBe(6821);
        expect(eq.driftCents).toBe(0);
        expect(eq.flags).not.toContain('drift');
        expect(one((r) => (Math.round(r.net * 100) + 5) / 100).flags).not.toContain('drift');
        expect(one((r) => (Math.round(r.net * 100) - 5) / 100).flags).not.toContain('drift');
        const off6 = one((r) => (Math.round(r.net * 100) - 6) / 100);
        expect(off6.flags).toContain('drift');
        expect(off6.driftCents).toBe(6);
        expect(one((r) => String((Math.round(r.net * 100) + 600) / 100)).flags).toContain('drift'); // numeric string from the DB
        [null, undefined, '', 'abc', '  ', true, {}].forEach((v) => {
            const o = one(() => v);
            expect(o.flags).not.toContain('drift');
            expect(o.storedNetCents).toBeNull();
        });
        // Partial: one of two rows has no stored value -> never flags.
        const fx3 = processRows(rawRows(['FX-3']));
        fx3[0].net_profit = 999;
        expect(PF.buildProfitJournal(fx3).orders[0].flags).not.toContain('drift');
        // Multi-row: the order-level sum is compared.
        const fx5 = withStored(processRows(rawRows(['FX-5'])), (r) => r.net);
        expect(PF.buildProfitJournal(fx5).orders[0].flags).not.toContain('drift');
        fx5[1].net_profit = fx5[1].net + 1;
        expect(PF.buildProfitJournal(fx5).orders[0].flags).toContain('drift');
    });

    test('unknowntype: a non-blank type outside the allowlist (whitespace counts); NULL and empty mean Standard', () => {
        const typed = (t) => J([line({ order_id: '#T', transaction_type: t, actual_sale_price: 10, total: 10 })]).orders[0];
        expect(typed('Mystery').flags).toContain('unknowntype');
        expect(typed('  ').flags).toContain('unknowntype');
        expect(typed(null).flags).not.toContain('unknowntype');
        expect(typed('').flags).not.toContain('unknowntype');
        expect(typed('Gift').flags).not.toContain('unknowntype');
        expect(typed('Mystery').carrierType).toBe('other');
    });

    test('cogsfallback: snapshot no, live fallback yes, mixed yes (informational)', () => {
        expect(J(rawRows(['FX-1'])).orders[0].flags).not.toContain('cogsfallback');
        const fb = J(rawRows(['FX-2a'])).orders[0];
        expect(fb.basis.cogs).toBe('Live fallback');
        expect(fb.flags).toContain('cogsfallback');
        const mixed = J([
            line({ order_id: '#MX', line_item_id: '1', actual_sale_price: 50, total: 50, cogs_at_sale: 10 }),
            line({ order_id: '#MX', line_item_id: '2', internal_recipe_name: 'B', actual_sale_price: 40, total: 40, cogs_at_sale: null })
        ]).orders[0];
        expect(mixed.basis.cogs).toBe('Mixed');
        expect(mixed.flags).toContain('cogsfallback');
    });

    test('taxcostonly: a Gift carrier with tax flags; a Standard carrier with tax does not', () => {
        const gift = J([line({ order_id: '#G', transaction_type: 'Gift', actual_sale_price: 25, discount_amount: 25, taxes: 2, total: 2, cogs_at_sale: 5 })]).orders[0];
        expect(gift.taxCollectedCents).toBeGreaterThan(0);
        expect(gift.flags).toContain('taxcostonly');
        const std = J([line({ order_id: '#S', actual_sale_price: 25, taxes: 2, total: 27, cogs_at_sale: 5 })]).orders[0];
        expect(std.taxCollectedCents).toBeGreaterThan(0);
        expect(std.flags).not.toContain('taxcostonly');
        const giftNoTax = J([line({ order_id: '#G0', transaction_type: 'Gift', actual_sale_price: 25, discount_amount: 25, total: 0 })]).orders[0];
        expect(giftNoTax.flags).not.toContain('taxcostonly');
    });

    test('typed state text parser (PF.stateCodeFromText): codes, names, case, spacing, D.C., Washington is WA, aliases; misses are null', () => {
        const c = PF.stateCodeFromText;
        expect(c('TX')).toBe('TX');
        expect(c('Texas')).toBe('TX');
        expect(c('tExAs')).toBe('TX');
        expect(c('  new   york ')).toBe('NY');
        expect(c('D.C.')).toBe('DC');
        expect(c('Washington DC')).toBe('DC');
        expect(c('District of Columbia')).toBe('DC');
        expect(c('Puerto Rico')).toBe('PR');
        expect(c('Washington')).toBe('WA'); // never DC
        expect(c('virgin-islands')).toBe('VI');
        expect(c('U.S. Virgin Islands')).toBe('VI');
        ['Texass', '__proto__', 'constructor', '<img src=x onerror=alert(1)>', '', null, undefined].forEach((v) => expect(c(v)).toBeNull());
        expect(c.length).toBe(1); // no country argument: the database owns the country rule
        expect(PF.stateKeyOf).toBeUndefined(); // the row-based guess is gone
        expect(({}).polluted).toBeUndefined();
    });

    test('order stateKey comes only from the stored ship-to state; province text on the rows is never read or stored', () => {
        const one = (id, prov) => line({ order_id: id, line_item_id: '1', actual_sale_price: 50, shipping: 5, total: 55, shipping_province: prov, shipping_country: 'United States' });
        const rows = () => [one('#S1', 'Ohio'), one('#S2', 'Texas'), one('#S3', 'Texas'), one('#S4', 'Texas'), one('#S5', 'Texas')];
        seedShipStates([['#S1', 'TX'], ['#S3', 'ZZ'], ['#S4', 'tx'], ['#S5', '<img src=x onerror=alert(1)>']]);
        const j = J(rows());
        expect(orderOf(j, '#S1').stateKey).toBe('TX');      // whatever the rows say
        expect(orderOf(j, '#S2').stateKey).toBe('unknown'); // a province but no stored state
        ['#S3', '#S4', '#S5'].forEach((id) => expect(orderOf(j, id).stateKey).toBe('unknown')); // not an allowlisted code
        // A store that is not 'ok' gives Unknown for every order.
        window.__resetSalesOrderShipStatesForTest();
        expect(J(rows()).orders.every((o) => o.stateKey === 'unknown')).toBe(true);
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        expect(window.salesOrderShipStateStatus).toBe('error');
        expect(J(rows()).orders.every((o) => o.stateKey === 'unknown')).toBe(true);
        // Raw province text never reaches the journal.
        seedShipStates([['#H', 'OH']]);
        const marker = 'ZZPROVINCEMARKERZZ';
        const hostile = J([line({ order_id: '#H', actual_sale_price: 10, total: 10, shipping_province: marker, shipping_country: 'United States' })]);
        expect(hostile.orders[0].stateKey).toBe('OH');
        expect(JSON.stringify(hostile.orders)).not.toContain(marker);
        expect(hostile.orders[0].searchBlob).not.toContain('zzprovince');
    });

    test('lead product: largest revenue, then largest COGS, then lowest line index; capped label; hostile names are plain keys', () => {
        const cogsTie = J([
            line({ order_id: '#L', line_item_id: '1', internal_recipe_name: 'A', actual_sale_price: 50, total: 100, cogs_at_sale: 10 }),
            line({ order_id: '#L', line_item_id: '2', internal_recipe_name: 'B', actual_sale_price: 50, total: 0, cogs_at_sale: 20 })
        ]).orders[0];
        expect(cogsTie.lines[0].revenueCents).toBe(cogsTie.lines[1].revenueCents);
        expect(cogsTie.leadKey).toBe('r:B');
        const fullTie = J([
            line({ order_id: '#F', line_item_id: '1', internal_recipe_name: 'Z', actual_sale_price: 50, total: 100, cogs_at_sale: 10 }),
            line({ order_id: '#F', line_item_id: '2', internal_recipe_name: 'A', actual_sale_price: 50, total: 0, cogs_at_sale: 10 })
        ]).orders[0];
        expect(fullTie.leadKey).toBe('r:Z');
        const skuOnly = J([line({ order_id: '#K', internal_recipe_name: null, storefront_sku: 'SKU-Q', actual_sale_price: 10, total: 10 })]).orders[0];
        expect(skuOnly.leadKey).toBe('s:SKU-Q');
        const unmapped = J([line({ order_id: '#U', internal_recipe_name: null, storefront_sku: null, actual_sale_price: 10, total: 10 })]).orders[0];
        expect(unmapped.leadKey).toBe('');
        const proto = J([line({ order_id: '#P', internal_recipe_name: '__proto__', actual_sale_price: 10, total: 10 })]).orders[0];
        expect(proto.leadKey).toBe('r:__proto__');
        const long = J([line({ order_id: '#LONG', internal_recipe_name: 'x'.repeat(5000), actual_sale_price: 10, total: 10 })]).orders[0];
        expect(long.leadLabel).toBe('x'.repeat(60) + '…');
        expect(long.leadKey.length).toBeLessThanOrEqual(200);
        expect(({}).polluted).toBeUndefined();
    });

    test('type tokens: whole slug and each hyphen word; journal still permutation-invariant with the new fields', () => {
        const o = J([line({ order_id: '#RR', transaction_type: 'Refunded - Restocked', actual_sale_price: 10, total: 10 })]).orders[0];
        expect(o.typeTokens).toEqual(expect.arrayContaining(['refunded-restocked', 'refunded', 'restocked']));
        const rows = rawRows(GLOBAL_IDS).map((r, i) => ({ ...r, shipping_province: ['Texas', 'NY', null, 'Ohio'][i % 4], shipping_country: i % 5 ? 'United States' : null }));
        const base = withStored(processRows(rows), (r) => r.net + 0.07);
        const ref = journalFingerprint(PF.buildProfitJournal(base));
        const rand = mulberry32(11);
        for (let i = 0; i < 10; i++) expect(journalFingerprint(PF.buildProfitJournal(shuffle(rand, base)))).toBe(ref);
    });
});

describe('Phase 2 B2.1: search filter parser and matcher', () => {
    let j;
    beforeAll(() => {
        // Phase 3 Batch 3: an 'ok' ship-to state store with no entries, so every fixture order is Unknown.
        window.__resetSalesOrderShipStatesForTest();
        seedShipStates([]);
        j = J(rawRows(GLOBAL_IDS.concat(['FX-RES'])));
    });
    const P = (q) => PF.parseQuery(PF.normalizeQuery(q));
    const ids = (q) => PF.filterPre(j.orders, 'all', PF.normalizeQuery(q), P2_NOW).map((i) => j.orders[i].orderId).sort();
    const where = (fn) => j.orders.filter(fn).map((o) => o.orderId).sort();

    test.each([
        ['net:<0', 'money'], ['net:>=10.5', 'money'], ['net:-5..5', 'money'], ['gross:20..100', 'money'], ['charges:>0', 'money'], ['residual:=0', 'money'],
        ['fees:>5', 'money'], ['postage:<=7', 'money'], ['cogs:>=20', 'money'], ['refunds:>0', 'money'], ['tax:>0', 'money'],
        ['units:>=2', 'units'], ['units:1..3', 'units'], ['type:gift', 'type'], ['type:refunded-restocked', 'type'], ['type:other', 'type'],
        ['ch:ebay', 'ch'], ['channel:ebay', 'ch'], ['ch:shopify', 'ch'], ['state:tx', 'state'], ['state:texas', 'state'], ['state:new-york', 'state'], ['state:other', 'state'], ['state:unknown', 'state'],
        ['flag:drift', 'flag'], ['month:2026-03', 'month'], ['month:2026-01..2026-02', 'month'], ['quarter:2026q1', 'date'], ['q:2026-q1', 'date'],
        ['date:2026-03-15', 'date'], ['date:>=2026-03-01', 'date'], ['date:2026-01-01..2026-02-28', 'date'], ['date:2028-02-29', 'date'],
        ['sku:sku-a', 'text'], ['recipe:c', 'text'], ['order:#fx-1', 'text']
    ])('valid: %s -> one %s clause, nothing invalid', (q, kind) => {
        const p = P(q);
        expect(p.invalid).toEqual([]);
        expect(p.clauses).toHaveLength(1);
        expect(p.clauses[0].kind).toBe(kind);
    });

    test.each([
        ['net:abc', 'bad_money'], ['net:1e3', 'bad_money'], ['net:0x10', 'bad_money'], ['net:1.234', 'bad_money'], ['net:99999999999', 'bad_money'],
        ['net:<', 'need_value'], ['net:', 'need_value'], ['net:5..-5', 'bad_range'], ['net:..5', 'bad_money'], ['fees:-5', 'bad_cost_sign'], ['fees:<-1', 'bad_cost_sign'],
        ['units:1.5', 'bad_units'], ['units:1000001', 'bad_units'], ['units:3..1', 'bad_range'], ['date:2026-02-30', 'bad_date'], ['date:1999-12-31', 'bad_date'],
        ['date:2026-03-31..2026-03-01', 'bad_range'], ['month:2026-13', 'bad_month'], ['month:>2026-01', 'bad_month'], ['quarter:2026q5', 'bad_quarter'], ['q:26q1', 'bad_quarter'],
        ['type:giftt', 'bad_type'], ['ch:amazon', 'bad_channel'], ['state:zz', 'bad_state'], ['flag:x', 'bad_flag'], ['sku:' + 'y'.repeat(41), 'bad_text'],
        ['foo:1', 'unknown_filter'], ['constructor:x', 'unknown_filter'], ['tostring:x', 'unknown_filter'], ['-type:gift', 'negation'], ['!ch:web', 'negation']
    ])('invalid: %s -> %s, not applied', (q, reason) => {
        const p = P(q);
        expect(p.clauses).toHaveLength(0);
        expect(p.invalid).toEqual([{ text: PF.normalizeQuery(q), reasonKey: reason }]);
    });

    test('plain words keep the Phase 1 behavior; odd shapes stay plain text (__proto__:x, :x, a1:b); letters-only keys are warned', () => {
        expect(P('ebay sku-a').plain).toEqual(['ebay', 'sku-a']);
        expect(P('http://evil').invalid).toEqual([{ text: 'http://evil', reasonKey: 'unknown_filter' }]); // D-1: 1-12 letters before the colon
        ['__proto__:x', ':x', '=hyperlink("http://evil")', 'a1:b', 'abcdefghijklm:1'].forEach((t) => {
            const p = P(t);
            expect(p.plain).toEqual([t.toLowerCase()]);
            expect(p.invalid).toEqual([]);
        });
        expect(ids('ebay')).toEqual(['#FX-8']);
        expect(({}).polluted).toBeUndefined();
    });

    test('matcher: each filter selects exactly the orders its rule describes (GLOBAL journal)', () => {
        expect(ids('net:<0')).toEqual(where((o) => o.cents.net < 0));
        expect(ids('net:>=50')).toEqual(where((o) => o.cents.net >= 5000));
        expect(ids('net:-5..5')).toEqual(where((o) => o.cents.net >= -500 && o.cents.net <= 500));
        expect(ids('fees:>3')).toEqual(where((o) => Math.abs(o.cents.fees) > 300));
        expect(ids('postage:>=6')).toEqual(where((o) => Math.abs(o.cents.postage) >= 600));
        expect(ids('tax:>0')).toEqual(where((o) => o.cents.taxPassthrough !== 0));
        expect(ids('units:>=2')).toEqual(where((o) => o.unitsKept >= 2));
        expect(ids('type:gift')).toEqual(where((o) => o.typeKeys.includes('Gift')));
        expect(ids('type:exchange')).toEqual(where((o) => o.typeKeys.some((t) => t.toLowerCase().includes('exchange'))));
        expect(ids('ch:ebay')).toEqual(['#FX-8']);
        expect(ids('ch:shopify')).toEqual(ids('ch:web'));
        expect(ids('channel:ebay')).toEqual(ids('ch:ebay'));
        expect(ids('q:2026q1')).toEqual(ids('quarter:2026-q1'));
        expect(ids('month:2026-02')).toEqual(where((o) => o.month === '2026-02'));
        expect(ids('month:2026-01..2026-02')).toEqual(where((o) => o.month === '2026-01' || o.month === '2026-02'));
        expect(ids('date:>=2026-03-15')).toEqual(where((o) => o.dateKey >= 20260315));
        expect(ids('date:<2026-02-01')).toEqual(where((o) => o.dateKey > 0 && o.dateKey < 20260201));
        expect(ids('flag:nolabel')).toEqual(where((o) => o.flags.includes('nolabel')));
        expect(ids('recipe:c')).toEqual(where((o) => o.lines.some((l) => l.recipe.toLowerCase().includes('c'))));
        expect(ids('order:fx-1')).toEqual(where((o) => o.orderId.toLowerCase().includes('fx-1')));
        // Built with an 'ok' store that has no entries: every order is Unknown (state:other is the old alias).
        expect(ids('state:unknown')).toHaveLength(11);
        expect(ids('state:other')).toEqual(ids('state:unknown'));
        expect(ids('state:tx')).toEqual([]);
    });

    test('state:other and state:unknown are one clause for orders with no stored state; state:zz is still bad_state', () => {
        expect(P('state:other').clauses).toEqual([{ kind: 'state', value: 'unknown' }]);
        expect(P('state:unknown').clauses).toEqual([{ kind: 'state', value: 'unknown' }]);
        expect(P('state:ohio').clauses).toEqual([{ kind: 'state', value: 'OH' }]);
        expect(P('state:washington').clauses).toEqual([{ kind: 'state', value: 'WA' }]);
        expect(P('state:zz').invalid).toEqual([{ text: 'state:zz', reasonKey: 'bad_state' }]);
        expect(PF.matchOrder({ stateKey: 'unknown', searchBlob: '' }, P('state:other'))).toBe(true);
        expect(PF.matchOrder({ stateKey: 'TX', searchBlob: '' }, P('state:unknown'))).toBe(false);
        expect(PF.matchOrder({ stateKey: 'TX', searchBlob: '' }, P('state:texas'))).toBe(true);
    });

    test('repeated filters AND (ch:web ch:ebay matches nothing); 9th clause is too_many; J4 invalid pieces never change the scope', () => {
        expect(ids('ch:web ch:ebay')).toEqual([]);
        const nine = 'net:>-100000 net:>-100000 net:>-100000 net:>-100000 net:>-100000 net:>-100000 net:>-100000 net:>-100000 ch:ebay ch:web';
        const p = PF.parseQuery(nine);
        expect(p.clauses).toHaveLength(8);
        expect(p.invalid).toEqual([{ text: 'ch:ebay', reasonKey: 'too_many' }]);
        expect(p.overflow).toBe(1);
        ['foo:1', 'net:abc', 'fees:-5', '-type:gift', 'month:2026-13'].forEach((bad) => {
            expect(ids('ebay ' + bad)).toEqual(ids('ebay'));
            expect(ids(bad)).toEqual(ids(''));
        });
    });

    test('money is strict integer cents within +-1e9 (static pattern, string splitting)', () => {
        const c = (v) => P('net:' + v).clauses[0];
        expect(c('10.5')).toMatchObject({ lo: 1050, hi: 1050 });
        expect(c('-0')).toMatchObject({ lo: 0, hi: 0 });
        expect(c('<0')).toMatchObject({ hi: -1 });
        expect(c('>=10.5')).toMatchObject({ lo: 1050 });
        expect(c('9999999.99').lo).toBe(999999999);
        expect(c('-9999999.99').lo).toBe(-999999999);
        expect(Math.abs(c('9999999.99').lo)).toBeLessThanOrEqual(1e9);
        expect(Object.is(c('-0').lo, -0)).toBe(false);
    });

    test('seeded fuzz: 300 strings never throw, every token is accounted for, at most 8 clauses', () => {
        const rand = mulberry32(424242);
        const alphabet = ['(', ')', '[', ']', '\\', '*', '+', '?', '{', '}', '|', '^', '$', '.', ':', '<', '>', '=', '-', '#', 'a', '1', ' '];
        const frags = ['net:', 'fees:', 'type:', 'state:', 'date:', 'month:', 'q:', 'sku:', 'ch:', '..', '<=', '>=', '2026-03-01', '2026q2', '__proto__', 'constructor:', '-'];
        for (let n = 0; n < 300; n++) {
            let s = '';
            const len = 1 + Math.floor(rand() * 40);
            for (let i = 0; i < len; i++) s += rand() < 0.3 ? frags[Math.floor(rand() * frags.length)] : alphabet[Math.floor(rand() * alphabet.length)];
            const q = PF.normalizeQuery(s);
            let p;
            expect(() => { p = PF.parseQuery(q); }).not.toThrow();
            const tokens = q ? q.split(' ').filter((t) => t !== '') : [];
            expect(p.plain.length + p.clauses.length + p.invalid.length + p.overflow).toBe(tokens.length);
            expect(p.clauses.length).toBeLessThanOrEqual(8);
            expect(() => PF.filterPre(j.orders, 'all', q, P2_NOW)).not.toThrow();
        }
    });

    test('an 80-character worst case parses fast (budget 5 ms, asserted at 15) and the same string returns the memoized object', () => {
        const worst = PF.normalizeQuery('net:-1..1 fees:<=99 date:2026-01-01..2026-12-31 month:2026-01..2026-12 state:new-york q:2026q1');
        PF.parseQuery('reset the memo');
        const t0 = Number(process.hrtime.bigint()) / 1e6;
        const a = PF.parseQuery(worst);
        const ms = Number(process.hrtime.bigint()) / 1e6 - t0;
        console.log(`[PF perf] parse 80-char query: ${ms.toFixed(3)} ms`);
        expect(ms).toBeLessThan(15);
        expect(PF.parseQuery(worst)).toBe(a);
        expect(a.clauses.length).toBeGreaterThan(0);
    });
});

describe('Phase 2 B2.1: quarter and custom date ranges (injected now)', () => {
    const B = (range, now, custom) => PF.rangeBounds(range, now, custom);
    test('qtd and lq in each quarter, Q1 gives the prior-year Q4, leap years, first and last day of a quarter', () => {
        expect(B('qtd', new Date(2026, 1, 10))).toEqual({ from: 20260101, to: 0 });
        expect(B('qtd', new Date(2026, 4, 1))).toEqual({ from: 20260401, to: 0 });
        expect(B('qtd', new Date(2026, 8, 30))).toEqual({ from: 20260701, to: 0 });
        expect(B('qtd', new Date(2026, 11, 31))).toEqual({ from: 20261001, to: 0 });
        expect(B('lq', new Date(2026, 0, 1))).toEqual({ from: 20251001, to: 20251231 });
        expect(B('lq', new Date(2026, 3, 1))).toEqual({ from: 20260101, to: 20260331 });
        expect(B('lq', new Date(2026, 6, 15))).toEqual({ from: 20260401, to: 20260630 });
        expect(B('lq', new Date(2026, 9, 31))).toEqual({ from: 20260701, to: 20260930 });
        expect(B('lq', new Date(2028, 3, 2))).toEqual({ from: 20280101, to: 20280331 });
        expect(PF.isValidDateParts(2028, 2, 29)).toBe(true);
        expect(PF.isValidDateParts(2026, 2, 29)).toBe(false);
        expect(PF.isValidDateParts(2100, 2, 29)).toBe(false);
        expect(PF.isValidDateParts(1999, 12, 31)).toBe(false);
        expect(PF.isValidDateParts(2101, 1, 1)).toBe(false);
    });

    test('custom range is inclusive of both ends; invalid custom means all time; undated orders are excluded from every bounded range', () => {
        const rows = [
            line({ order_id: '#D1', actual_sale_price: 10, total: 10, sale_date: '2026-02-01' }),
            line({ order_id: '#D2', actual_sale_price: 10, total: 10, sale_date: '2026-02-28' }),
            line({ order_id: '#D3', actual_sale_price: 10, total: 10, sale_date: '2026-03-01' }),
            line({ order_id: '#D0', actual_sale_price: 10, total: 10, sale_date: null })
        ];
        const j = J(rows);
        const got = (range, custom) => PF.filterPre(j.orders, range, '', P2_NOW, { custom }).map((i) => j.orders[i].orderId).sort();
        expect(got('custom', { from: 20260201, to: 20260228 })).toEqual(['#D1', '#D2']);
        expect(got('custom', { from: 20260228, to: 20260301 })).toEqual(['#D2', '#D3']);
        expect(got('custom', { from: 20260301, to: 20260201 })).toEqual(['#D0', '#D1', '#D2', '#D3']); // reversed -> all time
        expect(got('custom', { from: 20260230, to: 20260301 })).toEqual(['#D0', '#D1', '#D2', '#D3']); // impossible date -> all time
        expect(got('qtd')).toEqual(['#D1', '#D2', '#D3']);
        expect(got('lq')).toEqual([]);
        ['ytd', 'd90', 'd30', 'qtd', 'lq'].forEach((r) => expect(got(r)).not.toContain('#D0'));
        expect(got('all')).toContain('#D0');
    });

    test('ytd / d90 / d30 give the same orders through rangeBounds as the Phase 1 lower bounds', () => {
        const j = J(rawRows(GLOBAL_IDS.concat(['FX-RES'])));
        ['ytd', 'd90', 'd30'].forEach((r) => {
            const b = B(r, P2_NOW);
            expect(b.to).toBe(0);
            const manual = j.orders.filter((o) => o.dateKey > 0 && o.dateKey >= b.from).map((o) => o.idx);
            expect(PF.filterPre(j.orders, r, '', P2_NOW)).toEqual(manual);
        });
        expect(B('d30', P2_NOW).from).toBe(20260223);
    });
});

// ---------- Phase 3 Batch 4 (plan docs/plans/feat-profit-forensicz-phase-3-pass4.md): COMPARE PERIODS, pure parts ----------
/** Independent test calendar (Julian day numbers, no Date object): YYYYMMDD key -> day number and back. */
function tDayNum(k) {
    const y = Math.floor(k / 10000); const m = Math.floor(k / 100) % 100; const d = k % 100;
    const a = Math.floor((14 - m) / 12); const yy = y + 4800 - a; const mm = m + 12 * a - 3;
    return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
function tFromDayNum(jdn) {
    const a = jdn + 32044;
    const b = Math.floor((4 * a + 3) / 146097);
    const c = a - Math.floor((146097 * b) / 4);
    const d = Math.floor((4 * c + 3) / 1461);
    const e = c - Math.floor((1461 * d) / 4);
    const m = Math.floor((5 * e + 2) / 153);
    const day = e - Math.floor((153 * m + 2) / 5) + 1;
    const month = m + 3 - 12 * Math.floor(m / 10);
    const year = 100 * b + d - 4800 + Math.floor(m / 10);
    return year * 10000 + month * 100 + day;
}
const tLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const tDim = (y, m) => (m === 2 ? (tLeap(y) ? 29 : 28) : ([4, 6, 9, 11].includes(m) ? 30 : 31));
const tValid = (k) => {
    const y = Math.floor(k / 10000); const m = Math.floor(k / 100) % 100; const d = k % 100;
    return Number.isInteger(k) && y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= tDim(y, m);
};
const tSpan = (w) => tDayNum(w.to) - tDayNum(w.from) + 1;
const tYearBack = (k) => {
    const y = Math.floor(k / 10000) - 1; const m = Math.floor(k / 100) % 100; const d = k % 100;
    return y * 10000 + m * 100 + Math.min(d, tDim(y, m));
};
const tTodayKey = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const tQuarterStart = (k) => { const y = Math.floor(k / 10000); const m = Math.floor(k / 100) % 100; return y * 10000 + (Math.floor((m - 1) / 3) * 3 + 1) * 100 + 1; };
const tQuarterEnd = (k) => { const y = Math.floor(k / 10000); const m = Math.floor(k / 100) % 100; const last = Math.floor((m - 1) / 3) * 3 + 3; return y * 10000 + last * 100 + tDim(y, last); };
const WIN = (cf, ct, pf, pt) => ({ ok: true, current: { from: cf, to: ct }, compared: { from: pf, to: pt } });
/** Fixed panel texts (plan D-3 / 4-state UX), asserted literally. */
const CMP_TEXT_T = Object.freeze({
    updating: 'Updating the comparison...',
    journal: 'Comparison is unavailable until the profit journal loads. Use Retry above.',
    error: 'The comparison could not be calculated. The figures above are not affected.',
    alltime: 'All time has no earlier period to compare with. Pick YTD, 90 days, 30 days, This quarter, Last quarter or Custom above.',
    datefilter: 'Your search or group already picks specific dates (month:, date:, quarter: or a Month group), so there is no date range to move. Remove it, or pick a date range button above.',
    outside: 'The comparison dates would fall before 2000-01-01, which is outside the supported dates.'
});
const cmpEmptyText = (a, b) => `No orders between ${a} and ${b}, so there is nothing to compare with. Pick another range, or switch the comparison.`;
/** The static explanation in the cmp-note paragraph of index.html (the panel repaints the same words, plus the fees line). */
const CMP_NOTE_STATIC = (PF_BLOCK.match(/data-pf-ref="cmp-note">([^<]*)</) || ['', ''])[1];
const cmpFeeText = (a, n, b, m) => `Fees: ${a} of ${n} orders estimated this period, ${b} of ${m} in the compared period. Estimated fees come from the gateway rate card; actual fees are used where the order has them.`;

describe('Phase 3 Batch 4: period windows (pure, injected now)', () => {
    const W = (range, mode, now, custom) => PF.periodWindows(range, mode, now, custom);
    const N = new Date(2026, 2, 25, 12);

    test('the independent test calendar round-trips (oracle self-check)', () => {
        [20000101, 20240229, 20251231, 20260101, 20280229, 21001231].forEach((k) => expect(tFromDayNum(tDayNum(k))).toBe(k));
        expect(tDayNum(20260301) - tDayNum(20260228)).toBe(1);
        expect(tDayNum(20280301) - tDayNum(20280228)).toBe(2);
    });

    test('day arithmetic: month end, year end, leap day, a 400-day jump, zero and negative jumps; years back clamp Feb 29 only', () => {
        const A = PF.addDaysToKey; const Y = PF.shiftKeyYears;
        expect(A(20260131, 1)).toBe(20260201);
        expect(A(20251231, 1)).toBe(20260101);
        expect(A(20260101, -1)).toBe(20251231);
        expect(A(20280228, 1)).toBe(20280229);
        expect(A(20280301, -1)).toBe(20280229);
        expect(A(20260301, -1)).toBe(20260228);
        expect(A(20260101, 400)).toBe(20270205);
        expect(A(20260325, 0)).toBe(20260325);
        expect(A(20260325, -400)).toBe(20250218);
        expect(Y(20280229, -1)).toBe(20270228);
        expect(Y(20280229, -4)).toBe(20240229);
        expect(Y(20260325, -1)).toBe(20250325);
        expect(Y(20260331, -1)).toBe(20250331);
        // 2000 random keys and jumps against the independent calendar.
        const rand = mulberry32(4401);
        for (let i = 0; i < 2000; i++) {
            const k = tFromDayNum(tDayNum(20010101) + Math.floor(rand() * 36000));
            const n = Math.floor(rand() * 1601) - 800;
            expect(A(k, n)).toBe(tFromDayNum(tDayNum(k) + n));
        }
    });

    test('30 and 90 days, previous period: the equal-length window ending the day before (31 and 91 days)', () => {
        const d30 = W('d30', 'prev', N);
        expect(d30).toEqual(WIN(20260223, 20260325, 20260123, 20260222));
        const d90 = W('d90', 'prev', N);
        expect(d90).toEqual(WIN(20251225, 20260325, 20250925, 20251224));
        [[d30, 31], [d90, 91]].forEach(([w, len]) => {
            expect(tSpan(w.current)).toBe(len);
            expect(tSpan(w.compared)).toBe(len);
            expect(tDayNum(w.compared.to)).toBe(tDayNum(w.current.from) - 1);
        });
    });

    test('30 and 90 days, same period last year: the same calendar dates one year back', () => {
        expect(W('d30', 'yoy', N)).toEqual(WIN(20260223, 20260325, 20250223, 20250325));
        expect(W('d90', 'yoy', N)).toEqual(WIN(20251225, 20260325, 20241225, 20250325));
    });

    test('YTD: both modes give last year to date; on a leap day the compared window ends on Feb 28', () => {
        expect(W('ytd', 'prev', N)).toEqual(WIN(20260101, 20260325, 20250101, 20250325));
        expect(W('ytd', 'yoy', N)).toEqual(WIN(20260101, 20260325, 20250101, 20250325));
        const leap = new Date(2028, 1, 29, 12);
        expect(W('ytd', 'prev', leap)).toEqual(WIN(20280101, 20280229, 20270101, 20270228));
        expect(W('ytd', 'yoy', leap)).toEqual(WIN(20280101, 20280229, 20270101, 20270228));
    });

    test('This quarter, previous period: quarter to date against the quarter before, same elapsed days, capped at its last day', () => {
        expect(W('qtd', 'prev', N)).toEqual(WIN(20260101, 20260325, 20251001, 20251223));
        expect(tSpan(W('qtd', 'prev', N).compared)).toBe(84);
        expect(W('qtd', 'prev', new Date(2026, 5, 30, 12))).toEqual(WIN(20260401, 20260630, 20260101, 20260331)); // capped
        expect(W('qtd', 'prev', new Date(2026, 6, 1, 12))).toEqual(WIN(20260701, 20260701, 20260401, 20260401)); // first day
        // One "now" in each quarter position.
        expect(W('qtd', 'prev', new Date(2026, 1, 10, 12))).toEqual(WIN(20260101, 20260210, 20251001, 20251110));
        expect(W('qtd', 'prev', new Date(2026, 4, 15, 12))).toEqual(WIN(20260401, 20260515, 20260101, 20260214));
        expect(W('qtd', 'prev', new Date(2026, 7, 31, 12))).toEqual(WIN(20260701, 20260831, 20260401, 20260601));
        expect(W('qtd', 'prev', new Date(2026, 11, 31, 12))).toEqual(WIN(20261001, 20261231, 20260701, 20260930));
        expect(W('qtd', 'yoy', N)).toEqual(WIN(20260101, 20260325, 20250101, 20250325));
    });

    test('Last quarter: previous is the full quarter before it (Q1 wraps to the prior year), same period last year is one year back', () => {
        expect(W('lq', 'prev', N)).toEqual(WIN(20251001, 20251231, 20250701, 20250930));
        expect(W('lq', 'yoy', N)).toEqual(WIN(20251001, 20251231, 20241001, 20241231));
        expect(W('lq', 'prev', new Date(2026, 4, 15, 12))).toEqual(WIN(20260101, 20260331, 20251001, 20251231));
        expect(W('lq', 'prev', new Date(2026, 7, 1, 12))).toEqual(WIN(20260401, 20260630, 20260101, 20260331));
        expect(W('lq', 'prev', new Date(2026, 10, 11, 12))).toEqual(WIN(20260701, 20260930, 20260401, 20260630));
        expect(W('lq', 'yoy', new Date(2026, 10, 11, 12))).toEqual(WIN(20260701, 20260930, 20250701, 20250930));
    });

    test('Custom: inclusive length, month end, year boundary, one day, leap-day and leap-February same period last year', () => {
        const C = (from, to, mode) => W('custom', mode, N, { from, to });
        expect(C(20260301, 20260331, 'prev')).toEqual(WIN(20260301, 20260331, 20260129, 20260228));
        expect(C(20260101, 20260131, 'prev')).toEqual(WIN(20260101, 20260131, 20251201, 20251231));
        expect(C(20260331, 20260331, 'prev')).toEqual(WIN(20260331, 20260331, 20260330, 20260330));
        expect(C(20280229, 20280331, 'yoy')).toEqual(WIN(20280229, 20280331, 20270228, 20270331));
        const feb = C(20280201, 20280229, 'yoy');
        expect(feb).toEqual(WIN(20280201, 20280229, 20270201, 20270228));
        expect(tSpan(feb.current)).toBe(29);
        expect(tSpan(feb.compared)).toBe(28);
        // An unknown mode is read as Previous period.
        expect(W('d30', 'zzz', N)).toEqual(W('d30', 'prev', N));
        expect(W('d30', undefined, N)).toEqual(W('d30', 'prev', N));
    });

    test('not comparable: All time, an unknown key and every invalid or missing custom window', () => {
        const ALL = { ok: false, reason: 'alltime' };
        ['prev', 'yoy'].forEach((mode) => {
            expect(W('all', mode, N)).toEqual(ALL);
            expect(W('bogus', mode, N)).toEqual(ALL);
            expect(W('custom', mode, N, { from: 20260301, to: 20260201 })).toEqual(ALL);
            expect(W('custom', mode, N, { from: 20260230, to: 20260301 })).toEqual(ALL);
            expect(W('custom', mode, N, { from: 0, to: 0 })).toEqual(ALL);
            expect(W('custom', mode, N)).toEqual(ALL);
            expect(W('custom', mode, N, null)).toEqual(ALL);
            expect(W(undefined, mode, N)).toEqual(ALL);
        });
    });

    test('outside the supported years (before 2000) fails closed; the 2000 and 2100 edges are accepted', () => {
        const OUT = { ok: false, reason: 'outside' };
        expect(W('custom', 'prev', N, { from: 20000101, to: 20000131 })).toEqual(OUT);
        expect(W('custom', 'yoy', N, { from: 20000101, to: 20000131 })).toEqual(OUT);
        expect(W('ytd', 'yoy', new Date(2000, 2, 1, 12))).toEqual(OUT);
        expect(W('ytd', 'prev', new Date(2000, 2, 1, 12))).toEqual(OUT);
        expect(W('custom', 'yoy', N, { from: 20010101, to: 20010131 })).toEqual(WIN(20010101, 20010131, 20000101, 20000131));
        expect(W('custom', 'prev', N, { from: 21001201, to: 21001231 })).toEqual(WIN(21001201, 21001231, 21001031, 21001130));
        expect(W('custom', 'yoy', N, { from: 21001201, to: 21001231 })).toEqual(WIN(21001201, 21001231, 20991201, 20991231));
    });

    test('property (500 seeded draws): valid windows, previous mode before and equal length, same period exactly one year back; never throws or mutates', () => {
        const rand = mulberry32(20261230);
        const keys = ['all', 'ytd', 'd90', 'd30', 'qtd', 'lq', 'custom', 'bogus'];
        let okCount = 0;
        for (let i = 0; i < 500; i++) {
            const y = 2001 + Math.floor(rand() * 99); const m = 1 + Math.floor(rand() * 12); const d = 1 + Math.floor(rand() * tDim(y, m));
            const now = new Date(y, m - 1, d, 12);
            const t0 = now.getTime();
            const range = keys[Math.floor(rand() * keys.length)];
            const mode = rand() < 0.5 ? 'prev' : 'yoy';
            const cf = tFromDayNum(tDayNum(20010101) + Math.floor(rand() * 36100));
            const custom = Object.freeze({ from: cf, to: tFromDayNum(tDayNum(cf) + Math.floor(rand() * 800)) });
            let w;
            expect(() => { w = W(range, mode, now, custom); }).not.toThrow();
            expect(now.getTime()).toBe(t0);
            if (!w.ok) { expect(['alltime', 'outside']).toContain(w.reason); continue; }
            okCount++;
            const cur = w.current; const cmp = w.compared;
            [cur.from, cur.to, cmp.from, cmp.to].forEach((k) => expect(tValid(k)).toBe(true));
            expect(cur.from).toBeLessThanOrEqual(cur.to);
            expect(cmp.from).toBeLessThanOrEqual(cmp.to);
            // The current window is the shown window: open-ended presets end today.
            if (range === 'custom') expect(cur).toEqual({ from: custom.from, to: custom.to });
            else if (range === 'lq') expect(cur).toEqual(PF.rangeBounds('lq', now));
            else expect(cur).toEqual({ from: PF.rangeBounds(range, now).from, to: tTodayKey(now) });
            if (mode === 'yoy' || range === 'ytd') {
                expect(cmp).toEqual({ from: tYearBack(cur.from), to: tYearBack(cur.to) });
            } else {
                expect(tDayNum(cmp.to)).toBeLessThan(tDayNum(cur.from));
                if (range === 'd30' || range === 'd90' || range === 'custom') {
                    expect(tSpan(cmp)).toBe(tSpan(cur));
                    expect(tDayNum(cmp.to)).toBe(tDayNum(cur.from) - 1);
                } else if (range === 'lq') {
                    expect(tDayNum(cmp.to)).toBe(tDayNum(cur.from) - 1);
                    expect(cmp).toEqual({ from: tQuarterStart(cmp.from), to: tQuarterEnd(cmp.from) });
                } else {
                    expect(cmp.from).toBe(tQuarterStart(cmp.from));
                    expect(tDayNum(tQuarterEnd(cmp.from)) + 1).toBe(tDayNum(cur.from));
                    expect(tSpan(cmp)).toBe(Math.min(tSpan(cur), tSpan({ from: cmp.from, to: tQuarterEnd(cmp.from) })));
                }
            }
        }
        expect(okCount).toBeGreaterThan(300);
    });
});

describe('Phase 3 Batch 4: comparison totals (PF.comparePeriod)', () => {
    /** Orders on both edges of the compared window of "30 days" at 2026-03-25 (2026-01-23..2026-02-22), one either side, one undated. */
    function edgeRows() {
        return [
            line({ order_id: '#E0', actual_sale_price: 11, total: 11, cogs_at_sale: 2, sale_date: '2026-01-22' }),
            line({ order_id: '#E1', actual_sale_price: 23, taxes: 2, total: 25, cogs_at_sale: 5, actual_shipping_cost: 4, sale_date: '2026-01-23' }),
            line({ order_id: '#EM', Source: 'eBay', actual_sale_price: 40, total: 40, cogs_at_sale: null, actual_shipping_cost: 5, sale_date: '2026-02-05' }),
            line({ order_id: '#E2', actual_sale_price: 60, qty_sold: 2, taxes: 3, total: 63, cogs_at_sale: 9, actual_shipping_cost: 6, sale_date: '2026-02-22' }),
            line({ order_id: '#E3', actual_sale_price: 17, total: 17, cogs_at_sale: 3, sale_date: '2026-02-23' }),
            line({ order_id: '#EU', actual_sale_price: 19, total: 19, cogs_at_sale: 4, sale_date: null }),
            line({ order_id: '#EC', actual_sale_price: 29, total: 29, cogs_at_sale: 6, sale_date: '2026-03-10' })
        ];
    }
    const inWin = (j, w) => j.orders.map((o, i) => i).filter((i) => j.orders[i].dateKey > 0 && j.orders[i].dateKey >= w.from && j.orders[i].dateKey <= w.to);
    const expectSameTotals = (got, j, idxs) => {
        const want = sumsOf(j, idxs);
        CENT_KEYS_T.forEach((k) => expect(got.cents[k]).toBe(want.cents[k]));
        expect(got.orderCount).toBe(idxs.length);
        expect(got.unitsKept).toBe(want.unitsKept);
        expect(got.taxCollectedCents).toBe(idxs.reduce((a, i) => a + j.orders[i].taxCollectedCents, 0));
        expect(got.feeOrderCount).toBe(idxs.filter((i) => j.orders[i].basis.fees === 'Estimated').length);
    };

    test('totals equal the totals routine on the shifted window: both edge days in, the day before and after out, undated out', () => {
        const j = J(edgeRows());
        const res = PF.comparePeriod(j.orders, { range: 'd30', mode: 'prev', q: '' }, P2_NOW);
        expect(res.ok).toBe(true);
        expect(res.windows).toEqual(WIN(20260223, 20260325, 20260123, 20260222));
        const hand = inWin(j, res.windows.compared);
        expect(hand.map((i) => j.orders[i].orderId).sort()).toEqual(['#E1', '#E2', '#EM']);
        expect(res.scope).toEqual(hand);
        expectSameTotals(res.sums, j, hand);
        const ref = PF.summarizeOrders(j.orders, hand);
        expect(res.sums.cents).toEqual(ref.cents);
        expect(res.sums.taxCollectedCents).toBeGreaterThan(0);
        // The same compared window from a Custom range with the same dates as "30 days".
        const viaCustom = PF.comparePeriod(j.orders, { range: 'custom', from: 20260223, to: 20260325, mode: 'prev', q: '' }, P2_NOW);
        expect(viaCustom.scope).toEqual(hand);
    });

    test('the same search, flag and drill carry over to the compared window; only the dates differ', () => {
        const j = journalP2(20261224, 300);
        const w = PF.periodWindows('d30', 'prev', P2_NOW).compared;
        const dated = (o) => o.dateKey > 0 && o.dateKey >= w.from && o.dateKey <= w.to;
        const cases = [
            [{ q: 'ch:ebay' }, (o) => o.channel === 'ebay'],
            [{ flag: 'feesest' }, (o) => o.flags.includes('feesest')],
            [{ dim: 'channel', gsel: { dim: 'channel', key: 'web', label: 'Web' } }, (o) => o.channel === 'web'],
            [{ q: 'net:<0', flag: 'lost' }, (o) => o.cents.net < 0 && o.flags.includes('lost')],
            [{ q: 'ch:web', dim: 'state', gsel: { dim: 'state', key: 'TX', label: 'Texas' } }, (o) => o.channel === 'web' && o.stateKey === 'TX']
        ];
        let nonEmpty = 0;
        cases.forEach(([extra, pred]) => {
            const res = PF.comparePeriod(j.orders, { range: 'd30', mode: 'prev', q: '', ...extra }, P2_NOW);
            expect(res.ok).toBe(true);
            const hand = j.orders.map((o, i) => i).filter((i) => dated(j.orders[i]) && pred(j.orders[i]));
            expect(res.scope).toEqual(hand);
            expectSameTotals(res.sums, j, hand);
            if (hand.length) nonEmpty++;
        });
        expect(nonEmpty).toBeGreaterThanOrEqual(4);
    });

    test('identity property: a compared window forced equal to the current window reproduces the headline totals (300 random scopes)', () => {
        const j = journalP2(20261224, 300);
        const rand = mulberry32(4402);
        const pick = (a) => a[Math.floor(rand() * a.length)];
        const ranges = ['ytd', 'd90', 'd30', 'qtd', 'lq', 'custom'];
        const words = ['', 'net:<0', 'net:>=10', 'fees:>2', 'ch:ebay', 'ch:web', 'state:tx', 'state:unknown', 'type:gift', 'units:>=2', 's2', 'web', 'cogs:5..30'];
        const customs = [[20260101, 20260331], [20260214, 20260214], [20260301, 20260322], [20250101, 20251231]];
        let nonEmpty = 0; let drilled = 0;
        for (let n = 0; n < 300; n++) {
            const c = pick(customs);
            const dim = pick(['none', 'product', 'channel', 'type', 'state']);
            const spec = { range: pick(ranges), from: c[0], to: c[1], q: PF.normalizeQuery(pick(words) + ' ' + pick(words)), flag: rand() < 0.4 ? pick(PF.FLAG_KEYS) : null, dim };
            if (dim !== 'none' && rand() < 0.5) {
                const pre = PF.resolveScope(j.orders, spec, P2_NOW);
                const gs = PF.groupOrders(j.orders, pre.groupSource, dim).filter((g) => !g.fold);
                if (gs.length) spec.gsel = { dim, key: pick(gs).key, label: 'x' };
            }
            const r = PF.resolveScope(j.orders, spec, P2_NOW);
            const head = PF.summarizeOrders(j.orders, r.scope);
            const w = PF.periodWindows(spec.range, 'prev', P2_NOW, { from: spec.from, to: spec.to });
            expect(w.ok).toBe(true);
            const res = PF.comparePeriod(j.orders, { ...spec, mode: 'prev', windows: { ok: true, current: w.current, compared: w.current } }, P2_NOW);
            expect(res.ok).toBe(true);
            expect(res.scope).toEqual(r.scope);
            CENT_KEYS_T.forEach((k) => expect(res.sums.cents[k]).toBe(head.cents[k]));
            ['orderCount', 'unitsKept', 'taxCollectedCents', 'feeOrderCount', 'cogsSnapshotCents'].forEach((k) => expect(res.sums[k]).toBe(head[k]));
            if (r.scope.length) nonEmpty++;
            if (r.drill) drilled++;
        }
        expect(nonEmpty).toBeGreaterThan(60);
        expect(drilled).toBeGreaterThan(20);
    });

    test('date narrowing is refused, not shifted: month:, date:, q:/quarter: and a Month drill; other filters and a misspelled month are not', () => {
        const j = J(edgeRows());
        const C = (extra) => PF.comparePeriod(j.orders, { range: 'd30', mode: 'prev', q: '', ...extra }, P2_NOW);
        const REFUSED = { ok: false, reason: 'datefilter' };
        ['month:2026-03', 'date:>=2026-03-01', 'q:2026q1', 'quarter:2026q1', 'month:2026-01..2026-03', 'date:2026-02-01..2026-02-28', 'ebay month:2026-02'].forEach((q) => expect(C({ q })).toEqual(REFUSED));
        expect(C({ dim: 'month', gsel: { dim: 'month', key: '2026-02', label: '2026-02' } })).toEqual(REFUSED);
        // The STATZ month-bar launch shape (All time plus month:KEY) gets the date-filter answer, not the All time one.
        expect(PF.comparePeriod(j.orders, { range: 'all', mode: 'prev', q: 'month:2026-03' }, P2_NOW)).toEqual(REFUSED);
        expect(C({ dim: 'channel', gsel: { dim: 'channel', key: 'web', label: 'Web' } }).ok).toBe(true);
        expect(C({ dim: 'month' }).ok).toBe(true); // a Month grouping without a drill picks no dates
        ['month:2026-13', 'date:2026-02-30', 'q:2026q5', 'web', 'net:<0', 'ch:ebay units:>=1'].forEach((q) => expect(C({ q }).ok).toBe(true));
    });

    test('fail closed: All time, an outside window and a forced invalid window return before any order is read', () => {
        const trap = new Proxy([], { get() { throw new Error('orders were read'); } });
        const noSums = (res, reason) => { expect(res).toEqual({ ok: false, reason }); expect('sums' in res).toBe(false); expect('scope' in res).toBe(false); };
        noSums(PF.comparePeriod(trap, { range: 'all', mode: 'prev', q: '' }, P2_NOW), 'alltime');
        noSums(PF.comparePeriod(trap, { range: 'custom', from: 20000101, to: 20000131, mode: 'prev', q: '' }, P2_NOW), 'outside');
        noSums(PF.comparePeriod(trap, { range: 'custom', from: 20260230, to: 20260301, mode: 'prev', q: '' }, P2_NOW), 'alltime');
        noSums(PF.comparePeriod(trap, { range: 'd30', mode: 'prev', q: 'month:2026-03' }, P2_NOW), 'datefilter');
        // A supplied window that is not valid never becomes "all time".
        const bad = { ok: true, current: { from: 20260223, to: 20260325 }, compared: { from: 20260230, to: 20260301 } };
        noSums(PF.comparePeriod(trap, { range: 'd30', mode: 'prev', q: '', windows: bad }, P2_NOW), 'outside');
        noSums(PF.comparePeriod(trap, { range: 'd30', mode: 'prev', q: '', windows: { ok: true, current: bad.current, compared: { from: 0, to: 0 } } }, P2_NOW), 'outside');
        noSums(PF.comparePeriod(trap, { range: 'd30', mode: 'prev', q: '', windows: { ok: false, reason: 'alltime' } }, P2_NOW), 'alltime');
    });

    test('a typed state: clause stays not applied in the compared column while the ship-to states are not loaded', () => {
        // beforeEach leaves the store 'unloaded'.
        expect(window.salesOrderShipStateStatus).toBe('unloaded');
        const spec = { range: 'custom', from: 20260201, to: 20260331, mode: 'prev' };
        const j = J(rawRows(GLOBAL_IDS));
        const plain = PF.comparePeriod(j.orders, { ...spec, q: '' }, P2_NOW);
        const typed = PF.comparePeriod(j.orders, { ...spec, q: 'state:tx' }, P2_NOW);
        expect(plain.windows.compared).toEqual({ from: 20251204, to: 20260131 });
        expect(plain.scope.length).toBeGreaterThan(0);
        expect(typed.scope).toEqual(plain.scope);
        expect(typed.sums.cents).toEqual(plain.sums.cents);
        // Once the store is loaded the clause applies (FX-1, the only order in the window, is in Ohio).
        seedShipStates([['#FX-1', 'OH']]);
        const j2 = J(rawRows(GLOBAL_IDS));
        expect(PF.comparePeriod(j2.orders, { ...spec, q: 'state:tx' }, P2_NOW).scope).toEqual([]);
        expect(PF.comparePeriod(j2.orders, { ...spec, q: 'state:oh' }, P2_NOW).scope).toEqual(plain.scope);
    });
});

describe('Phase 3 Batch 4: shared formulas and comparison rows', () => {
    /** The lens expressions exactly as they were before Batch 4 (in-test copy, the byte-identical reference). */
    function oldLensValues(c, unitsKept, sums) {
        const fmt = PF.fmtCents;
        const pct = (ratio) => (isFinite(ratio) ? (ratio * 100).toFixed(1) + '%' : '—');
        const net = c.net; const cogsPos = -c.cogs; const taxPos = -c.taxPassthrough;
        return {
            gross: { value: fmt(c.gross), note: fmt(taxPos) + ' tax excluded' },
            net: { value: fmt(net), note: pct(c.gross > 0 ? net / c.gross : NaN) + ' of gross revenue' },
            roc: { value: cogsPos > 0 ? ((net / cogsPos) * 100).toFixed(1) + '%' : '—', note: 'net ÷ COGS' },
            unit: { value: unitsKept > 0 ? fmt(Math.round(net / unitsKept)) : '—', note: unitsKept + (unitsKept === 1 ? ' unit' : ' units') + ' customers kept' },
            cogs: { value: fmt(cogsPos), note: (cogsPos > 0 ? Math.round((sums.cogsSnapshotCents / cogsPos) * 100) : 0) + '% frozen at sale' }
        };
    }
    const randomScopes = (j, seed, count) => {
        const rand = mulberry32(seed);
        const pick = (a) => a[Math.floor(rand() * a.length)];
        const words = ['', 'net:<0', 'net:>=10', 'ch:ebay', 'ch:web', 'type:gift', 'units:>=2', 's2', 'cogs:5..30', 'order:no-such-order', 'month:2026-03'];
        const out = [];
        for (let n = 0; n < count; n++) {
            const r = PF.resolveScope(j.orders, { range: pick(['all', 'ytd', 'd30', 'qtd', 'lq', 'custom']), from: 20260201, to: 20260228, q: pick(words), flag: rand() < 0.4 ? pick(PF.FLAG_KEYS) : null }, P2_NOW);
            out.push(PF.summarizeOrders(j.orders, r.scope));
        }
        return out;
    };
    /** A summarizeOrders-shaped object from a few numbers (every other cent key 0). */
    const mk = (o) => {
        const cents = {};
        CENT_KEYS_T.forEach((k) => { cents[k] = 0; });
        Object.assign(cents, o.cents || {});
        return { orderCount: o.orderCount || 0, unitsKept: o.unitsKept || 0, cents, feeOrderCount: o.feeOrderCount || 0, taxCollectedCents: 0, cogsSnapshotCents: 0 };
    };
    const ROW_KEYS = ['orders', 'units', 'gross', 'fees', 'postage', 'cogs', 'net', 'unit', 'roc'];
    const ROW_LABELS = ['Orders', 'Units kept', 'Gross revenue', 'Fees', 'Postage', 'COGS', 'Net profit', 'Net per unit', 'Return on COGS'];
    const texts = (t) => t.rows.map((r) => [r.key, r.curText, r.cmpText, r.changeText, r.pctText]);
    const noBadText = (t) => t.rows.forEach((r) => [r.curText, r.cmpText, r.changeText, r.pctText, r.label].forEach((s) => {
        expect(typeof s).toBe('string');
        expect(s).not.toMatch(/NaN|Infinity|undefined|null|-0\.0|−0\.0/);
    }));

    test('lensValues text is byte-identical to the old expressions over 300 random scopes; zero units and zero COGS give the dash', () => {
        const j = journalP2(20261224, 300);
        const scopes = randomScopes(j, 4403, 300);
        let empties = 0;
        scopes.forEach((s) => {
            expect(PF.lensValues(s.cents, s.unitsKept, s)).toEqual(oldLensValues(s.cents, s.unitsKept, s));
            if (!s.orderCount) empties++;
        });
        expect(empties).toBeGreaterThan(0);
        const zero = PF.summarizeOrders(j.orders, []);
        const z = PF.lensValues(zero.cents, zero.unitsKept, zero);
        expect(z.roc.value).toBe('—');
        expect(z.unit.value).toBe('—');
        expect(z.cogs.value).toBe('$0.00');
        const noCogs = mk({ unitsKept: 3, cents: { gross: 5000, net: 4000, cogs: 0 } });
        expect(PF.lensValues(noCogs.cents, 3, noCogs)).toEqual(oldLensValues(noCogs.cents, 3, noCogs));
        expect(PF.lensValues(noCogs.cents, 3, noCogs).roc.value).toBe('—');
    });

    test('kpiValues numbers match the old expressions and fmtCents of each equals the lens text', () => {
        const j = journalP2(20261224, 300);
        randomScopes(j, 4404, 300).forEach((s) => {
            const c = s.cents; const u = s.unitsKept;
            const k = PF.kpiValues(c, u);
            const lens = PF.lensValues(c, u, s);
            expect(k.gross).toBe(c.gross);
            expect(k.net).toBe(c.net);
            expect(k.cogs).toBe(-c.cogs);
            expect(k.cogs >= 0).toBe(true);
            expect(k.unit).toBe(u > 0 ? Math.round(c.net / u) : null);
            expect(k.roc).toBe(-c.cogs > 0 ? (c.net / -c.cogs) * 100 : null);
            expect(PF.fmtCents(k.net)).toBe(lens.net.value);
            expect(PF.fmtCents(k.gross)).toBe(lens.gross.value);
            expect(PF.fmtCents(k.cogs)).toBe(lens.cogs.value);
            expect(k.unit === null ? '—' : PF.fmtCents(k.unit)).toBe(lens.unit.value);
            expect(k.roc === null ? '—' : k.roc.toFixed(1) + '%').toBe(lens.roc.value);
        });
    });

    test('rows: nine in a fixed order; costs positive; change and change %; zero base dash; -100%; ratio rows; never -0.0% or NaN', () => {
        const cur = mk({ orderCount: 10, unitsKept: 12, cents: { gross: 100000, fees: -3000, postage: -1500, cogs: -20000, net: 75500 } });
        const cmp = mk({ orderCount: 8, unitsKept: 10, cents: { gross: 80000, fees: -2500, postage: -1500, cogs: -16000, net: 60000 } });
        const t = PF.compareRows(cur, cmp);
        expect(t.rows.map((r) => r.key)).toEqual(ROW_KEYS);
        expect(t.rows.map((r) => r.label)).toEqual(ROW_LABELS);
        expect(texts(t)).toEqual([
            ['orders', '10', '8', '+2', '+25.0%'],
            ['units', '12', '10', '+2', '+20.0%'],
            ['gross', '$1,000.00', '$800.00', '+$200.00', '+25.0%'],
            ['fees', '$30.00', '$25.00', '+$5.00', '+20.0%'],
            ['postage', '$15.00', '$15.00', '$0.00', '0.0%'],
            ['cogs', '$200.00', '$160.00', '+$40.00', '+25.0%'],
            ['net', '$755.00', '$600.00', '+$155.00', '+25.8%'],
            ['unit', '$62.92', '$60.00', '+$2.92', '+4.9%'],
            ['roc', '377.5%', '375.0%', '+2.5 pts', '—']
        ]);
        expect(t.rows.find((r) => r.key === 'net')).toMatchObject({ cur: 75500, cmp: 60000, change: 15500 });
        noBadText(t);
        // A negative compared base divides by its absolute value.
        const lossCmp = mk({ orderCount: 2, unitsKept: 2, cents: { gross: 1000, cogs: -2000, net: -5000 } });
        const gain = PF.compareRows(mk({ orderCount: 2, unitsKept: 2, cents: { gross: 9000, cogs: -2000, net: 5000 } }), lossCmp);
        expect(texts(gain).find((r) => r[0] === 'net')).toEqual(['net', '$50.00', '−$50.00', '+$100.00', '+200.0%']);
        // Return on COGS values use the exact tile format (toFixed(1) + '%'), so This period always reads like the tile.
        expect(texts(gain).find((r) => r[0] === 'roc')).toEqual(['roc', '250.0%', '-250.0%', '+500.0 pts', '—']);
        // Compared figures of zero: the % cell is a dash; missing per-unit and ROC values are dashes, and so is their change.
        const zero = PF.compareRows(cur, mk({}));
        expect(texts(zero)).toEqual([
            ['orders', '10', '0', '+10', '—'],
            ['units', '12', '0', '+12', '—'],
            ['gross', '$1,000.00', '$0.00', '+$1,000.00', '—'],
            ['fees', '$30.00', '$0.00', '+$30.00', '—'],
            ['postage', '$15.00', '$0.00', '+$15.00', '—'],
            ['cogs', '$200.00', '$0.00', '+$200.00', '—'],
            ['net', '$755.00', '$0.00', '+$755.00', '—'],
            ['unit', '$62.92', '—', '—', '—'],
            ['roc', '377.5%', '—', '—', '—']
        ]);
        noBadText(zero);
        // This period zero against a non-zero compared period: -100.0% with the minus glyph.
        const drop = PF.compareRows(mk({}), cmp);
        expect(texts(drop).slice(0, 3)).toEqual([
            ['orders', '0', '8', '−8', '−100.0%'], ['units', '0', '10', '−10', '−100.0%'], ['gross', '$0.00', '$800.00', '−$800.00', '−100.0%']
        ]);
        expect(texts(drop).find((r) => r[0] === 'cogs')).toEqual(['cogs', '$0.00', '$160.00', '−$160.00', '−100.0%']);
        noBadText(drop);
        // Changes that round to zero print 0.0% / 0.0 pts, never with a sign.
        const tinyUp = PF.compareRows(mk({ orderCount: 1, unitsKept: 1, cents: { gross: 100001, cogs: -16000, net: 60001 } }), mk({ orderCount: 1, unitsKept: 1, cents: { gross: 100000, cogs: -16000, net: 60000 } }));
        const tinyDown = PF.compareRows(mk({ orderCount: 1, unitsKept: 1, cents: { gross: 99999, cogs: -16000, net: 59999 } }), mk({ orderCount: 1, unitsKept: 1, cents: { gross: 100000, cogs: -16000, net: 60000 } }));
        expect(texts(tinyUp).find((r) => r[0] === 'gross')).toEqual(['gross', '$1,000.01', '$1,000.00', '+$0.01', '0.0%']);
        expect(texts(tinyDown).find((r) => r[0] === 'gross')).toEqual(['gross', '$999.99', '$1,000.00', '−$0.01', '0.0%']);
        expect(texts(tinyUp).find((r) => r[0] === 'roc')[3]).toBe('0.0 pts');
        expect(texts(tinyDown).find((r) => r[0] === 'roc')[3]).toBe('0.0 pts');
        noBadText(tinyUp); noBadText(tinyDown);
        // No -0 anywhere in the numbers (COGS of zero is a sign flip of 0).
        [t, zero, drop, tinyUp, tinyDown, PF.compareRows(mk({}), mk({}))].forEach((x) => x.rows.forEach((r) => {
            ['cur', 'cmp', 'change', 'pct'].forEach((f) => expect(Object.is(r[f], -0)).toBe(false));
        }));
        noBadText(PF.compareRows(mk({}), mk({})));
    });

    test('fees note: shown exactly when either period has estimated fees, with both counts as integers', () => {
        const a = mk({ orderCount: 10, unitsKept: 10, feeOrderCount: 3 });
        const b = mk({ orderCount: 8, unitsKept: 8, feeOrderCount: 0 });
        expect(PF.compareRows(a, b).feeNote).toBe(cmpFeeText(3, 10, 0, 8));
        expect(PF.compareRows(b, a).feeNote).toBe(cmpFeeText(0, 8, 3, 10));
        expect(PF.compareRows(b, mk({ orderCount: 4, unitsKept: 4 })).feeNote).toBe('');
        expect(PF.compareRows(mk({}), mk({})).feeNote).toBe('');
    });
});

describe('Phase 3 Batch 4: panel decision (PF.comparePanelView)', () => {
    const windows = WIN(20260223, 20260325, 20260123, 20260222);
    const sums = (n) => ({ orderCount: n, unitsKept: n, cents: Object.fromEntries(CENT_KEYS_T.map((k) => [k, 0])), feeOrderCount: 0, taxCollectedCents: 0, cogsSnapshotCents: 0 });
    const okResult = (n) => ({ ok: true, windows, scope: [], sums: sums(n) });
    const FIXED = new Set(Object.values(CMP_TEXT_T));
    const V = (input) => PF.comparePanelView(input);

    test('loading, error, three unavailable notices, empty and success; every text is fixed except the two validated dates', () => {
        expect(V({ ready: false })).toEqual({ kind: 'loading', text: CMP_TEXT_T.updating });
        expect(V(undefined)).toEqual({ kind: 'loading', text: CMP_TEXT_T.updating });
        expect(V({ ready: true, result: null })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        expect(V({ ready: true, result: okResult(3), table: null, range: 'd30', mode: 'prev' })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        expect(V({ ready: true, result: { ok: false, reason: 'something-else' } })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        ['alltime', 'datefilter', 'outside'].forEach((reason) => {
            const v = V({ ready: true, result: { ok: false, reason }, range: 'd30', mode: 'prev' });
            expect(v).toEqual({ kind: 'unavailable', text: CMP_TEXT_T[reason] });
        });
        const table = PF.compareRows(sums(5), sums(0));
        const empty = V({ ready: true, result: okResult(0), table, range: 'd30', mode: 'prev' });
        expect(empty.kind).toBe('empty');
        expect(empty.text).toBe(cmpEmptyText('2026-01-23', '2026-02-22'));
        expect(empty.windows).toEqual({ current: 'This period (Last 30 days): 2026-02-23 to 2026-03-25, 31 days', compared: 'Compared (Previous period): 2026-01-23 to 2026-02-22, 31 days' });
        expect(empty.rows).toBeUndefined();
        const ok = V({ ready: true, result: okResult(2), table: PF.compareRows(sums(0), sums(2)), range: 'd30', mode: 'yoy' });
        expect(ok.kind).toBe('success'); // a current scope of zero with orders in the compared window still shows the table
        expect(ok.text).toBe('');
        expect(ok.rows).toHaveLength(9);
        expect(ok.windows.compared).toBe('Compared (Same period last year): 2026-01-23 to 2026-02-22, 31 days');
        expect(ok.note).toBe(CMP_NOTE_STATIC);
        expect(CMP_NOTE_STATIC.length).toBeGreaterThan(40);
        const fees = PF.compareRows({ ...sums(4), feeOrderCount: 1 }, sums(2));
        expect(V({ ready: true, result: okResult(2), table: fees, range: 'custom', mode: 'prev' }).note).toBe(CMP_NOTE_STATIC + ' ' + cmpFeeText(1, 4, 0, 2));
        // One-day windows say "1 day"; Custom uses its fixed label.
        const one = { ok: true, windows: WIN(20260331, 20260331, 20260330, 20260330), scope: [], sums: sums(1) };
        expect(V({ ready: true, result: one, table: fees, range: 'custom', mode: 'prev' }).windows).toEqual({
            current: 'This period (Custom range): 2026-03-31 to 2026-03-31, 1 day', compared: 'Compared (Previous period): 2026-03-30 to 2026-03-30, 1 day'
        });
        // Every non-success text is a fixed constant or the empty sentence with validated dates.
        [V({ ready: false }), V({ ready: true, result: null })].forEach((v) => expect(FIXED.has(v.text)).toBe(true));
    });

    test('never prints a date that is not a real calendar date, nor an unknown range or mode label', () => {
        const table = PF.compareRows(sums(1), sums(0));
        const badWin = { ok: true, windows: WIN(20260223, 20260325, 20261340, 20261341), scope: [], sums: sums(0) };
        expect(V({ ready: true, result: badWin, table, range: 'd30', mode: 'prev' })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        const noWin = { ok: true, scope: [], sums: sums(0) };
        expect(V({ ready: true, result: noWin, table, range: 'd30', mode: 'prev' })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        expect(V({ ready: true, result: okResult(1), table, range: '<b>x</b>', mode: 'prev' })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        expect(V({ ready: true, result: okResult(1), table, range: 'all', mode: 'prev' })).toEqual({ kind: 'error', text: CMP_TEXT_T.error });
        const yoyUnknown = V({ ready: true, result: okResult(1), table, range: 'd30', mode: '<img>' });
        expect(yoyUnknown.windows.compared).toBe('Compared (Previous period): 2026-01-23 to 2026-02-22, 31 days');
    });
});

// ---- group-by engine, scope resolver, property test ----
function randomRowsP2(rand, n) {
    const provinces = ['Texas', 'TX', 'New York', 'Ohio', 'D.C.', 'Ontario', '<b>x</b>', '', null];
    const countries = ['United States', 'US', 'Canada', null];
    const prov = provinces[Math.floor(rand() * provinces.length)];
    const ctry = countries[Math.floor(rand() * countries.length)];
    return randomRows(rand, n).map((r) => ({
        ...r,
        transaction_type: rand() < 0.04 ? 'Mystery' : r.transaction_type,
        internal_recipe_name: rand() < 0.05 ? '__proto__' : r.internal_recipe_name,
        shipping_province: prov, shipping_country: ctry
    }));
}
function journalP2(seed, count) {
    const rand = mulberry32(seed);
    const raw = [];
    for (let n = 0; n < count; n++) raw.push(...randomRowsP2(rand, n));
    const processed = processRows(raw);
    // Phase 3 Batch 3: each order gets a stored ship-to state, an invalid one or none, from its own seeded generator
    // (so the money fixtures above are unchanged).
    const srand = mulberry32(seed + 1);
    const stateChoices = ['TX', 'TX', 'NY', 'OH', 'DC', 'ZZ', null, undefined];
    const seeds = [];
    new Set(processed.map((r) => r.order_id)).forEach((id) => {
        const c = stateChoices[Math.floor(srand() * stateChoices.length)];
        if (c !== undefined) seeds.push([id, c]);
    });
    seedShipStates(seeds);
    // Stored net_profit: most orders agree with the engine, some drift, some NULL.
    const byOrder = new Map();
    processed.forEach((r) => { if (!byOrder.has(r.order_id)) byOrder.set(r.order_id, rand()); });
    processed.forEach((r) => {
        const u = byOrder.get(r.order_id);
        r.net_profit = u < 0.6 ? r.net : (u < 0.8 ? r.net + 1.25 : null);
    });
    return PF.buildProfitJournal(processed);
}
function sumsOf(j, idxs) {
    const s = { cents: {}, unitsKept: 0, orderCount: idxs.length };
    CENT_KEYS_T.forEach((k) => { s.cents[k] = idxs.reduce((a, i) => a + j.orders[i].cents[k], 0); });
    s.unitsKept = idxs.reduce((a, i) => a + j.orders[i].unitsKept, 0);
    return s;
}
const entrySumByOrder = (j) => { const m = new Map(); j.entries.forEach((e) => m.set(e.orderIdx, (m.get(e.orderIdx) || 0) + e.cents)); return m; };

/** J1..J5 for one spec, using only the production resolveScope / summarizeOrders / groupOrders. */
function assertInvariants(j, spec, entryMap, now) {
    const r = PF.resolveScope(j.orders, spec, now);
    const sums = PF.summarizeOrders(j.orders, r.scope);
    // J1: walk sums == per-order sums == journal entries, and the walk identities hold.
    const manual = sumsOf(j, r.scope);
    CENT_KEYS_T.forEach((k) => expect(sums.cents[k]).toBe(manual.cents[k]));
    expect(sums.cents.gross).toBe(sums.cents.charges + sums.cents.refunds + sums.cents.taxPassthrough);
    expect(sums.cents.net).toBe(sums.cents.gross + sums.cents.fees + sums.cents.postage + sums.cents.cogs + sums.cents.residual);
    expect(sums.cents.net).toBe(r.scope.reduce((a, i) => a + (entryMap.get(i) || 0), 0));
    // Scope algebra: scope = scoped AND flag.
    const flag = PF.FLAG_KEYS.includes(spec.flag) ? spec.flag : null;
    expect(r.scope).toEqual(r.scoped.filter((i) => !flag || j.orders[i].flags.includes(flag)));
    // J2: pivot rows (+ fold) sum to the grouped scope; every order is in exactly one group.
    if (spec.dim && spec.dim !== 'none') {
        const groups = PF.groupOrders(j.orders, r.groupSource, spec.dim);
        const gs = PF.summarizeOrders(j.orders, r.groupSource);
        CENT_KEYS_T.forEach((k) => expect(groups.reduce((a, g) => a + g.sums.cents[k], 0)).toBe(gs.cents[k]));
        expect(groups.reduce((a, g) => a + g.sums.unitsKept, 0)).toBe(gs.unitsKept);
        expect(groups.reduce((a, g) => a + g.sums.orderCount, 0)).toBe(gs.orderCount);
        expect(groups.flatMap((g) => g.idxs).sort((a, b) => a - b)).toEqual([...r.groupSource].sort((a, b) => a - b));
        // J3: no drill -> pivot total == walk; drill -> walk == the selected group row.
        if (!r.drill) {
            CENT_KEYS_T.forEach((k) => expect(gs.cents[k]).toBe(sums.cents[k]));
        } else {
            const row = groups.find((g) => !g.fold && g.key === spec.gsel.key);
            if (row) CENT_KEYS_T.forEach((k) => expect(row.sums.cents[k]).toBe(sums.cents[k]));
            else expect(r.scope).toHaveLength(0); // a vanished group key selects nothing (the dialog drops it with a message)
        }
    }
    // J5: Red Flagz counts equal the scoped orders carrying each flag.
    const scopedSums = PF.summarizeOrders(j.orders, r.scoped);
    PF.FLAG_KEYS.forEach((f) => expect(scopedSums.flagCounts[f]).toBe(r.scoped.filter((i) => j.orders[i].flags.includes(f)).length));
    return r;
}

describe('Phase 2 B2.1: group-by engine and scope resolver (J1-J5)', () => {
    let j; let entryMap;
    beforeAll(() => { j = journalP2(20261224, 300); entryMap = entrySumByOrder(j); });

    test('the property journal exercises every new flag and dimension', () => {
        expect(j.orders).toHaveLength(300);
        ['unknowntype', 'drift', 'cogsfallback'].forEach((f) => expect(j.summary.flagCounts[f]).toBeGreaterThan(0));
        expect(new Set(j.orders.map((o) => o.stateKey)).size).toBeGreaterThan(2);
        expect(j.orders.some((o) => o.month === '')).toBe(true);
    });

    test.each(['month', 'product', 'channel', 'type', 'state'])('J2 + J3 for dimension %s (undated, __proto__ product, hostile province, exchange chains)', (dim) => {
        assertInvariants(j, { range: 'all', q: '', dim }, entryMap, P2_NOW);
        const groups = PF.groupOrders(j.orders, null, dim);
        groups.forEach((g) => { expect(typeof g.label).toBe('string'); expect(g.label.length).toBeLessThanOrEqual(61); });
        if (dim === 'month') {
            const keys = groups.map((g) => g.key);
            expect(keys[keys.length - 1]).toBe(''); // undated last
            expect(groups[groups.length - 1].label).toBe('Undated');
            const dated = keys.filter((k) => k !== '');
            expect(dated).toEqual([...dated].sort().reverse()); // newest first
        } else {
            for (let i = 1; i < groups.length; i++) expect(groups[i - 1].sums.cents.gross).toBeGreaterThanOrEqual(groups[i].sums.cents.gross);
        }
        if (dim === 'state') expect(groups.map((g) => g.label)).toContain('Unknown');
        if (dim === 'product') expect(groups.some((g) => g.key === 'r:__proto__' && g.label === '__proto__')).toBe(true);
        // Each drillable group: walk == that row.
        groups.filter((g) => !g.fold).slice(0, 6).forEach((g) => assertInvariants(j, { range: 'all', q: '', dim, gsel: { dim, key: g.key, label: g.label } }, entryMap, P2_NOW));
    });

    test('type group uses the main line: an exchange chain lands in exactly one group', () => {
        const jj = J(rawRows(['FX-4', 'FX-5', 'FX-1']));
        const groups = PF.groupOrders(jj.orders, null, 'type');
        expect(groups.reduce((a, g) => a + g.idxs.length, 0)).toBe(3);
        const ex = jj.orders.find((o) => o.orderId === '#FX-5');
        expect(groups.filter((g) => g.idxs.includes(ex.idx))).toHaveLength(1);
        expect(ex.typeKeys.length).toBeGreaterThan(1);
    });

    test('250 distinct products: 200 rows + one fold row that is not drillable; totals still tie out', () => {
        const rows = [];
        for (let i = 0; i < 250; i++) rows.push(line({ order_id: '#PR' + i, internal_recipe_name: 'Recipe ' + String(i).padStart(3, '0'), actual_sale_price: 10 + i, total: 10 + i, cogs_at_sale: 1 }));
        const jj = J(rows);
        const groups = PF.groupOrders(jj.orders, null, 'product');
        expect(groups).toHaveLength(201);
        const fold = groups[200];
        expect(fold.fold).toBe(true);
        expect(fold.key).toBeNull();
        expect(fold.label).toBe('All other (50 groups)');
        expect(groups.slice(0, 200).every((g) => !g.fold)).toBe(true);
        CENT_KEYS_T.forEach((k) => expect(groups.reduce((a, g) => a + g.sums.cents[k], 0)).toBe(jj.summary.cents[k]));
        expect(groups.reduce((a, g) => a + g.sums.orderCount, 0)).toBe(250);
        // A drill can never target the fold (null key): resolveScope ignores it.
        const r = PF.resolveScope(jj.orders, { range: 'all', dim: 'product', gsel: { dim: 'product', key: null } }, P2_NOW);
        expect(r.drill).toBe(false);
        expect(r.scope).toHaveLength(250);
    });

    test('property: 200 seeded random specs (range, valid + invalid filters, flag, dimension, drill) satisfy J1-J5', () => {
        const rand = mulberry32(777);
        const pick = (a) => a[Math.floor(rand() * a.length)];
        const ranges = ['all', 'ytd', 'd90', 'd30', 'qtd', 'lq', 'custom'];
        const valid = ['net:<0', 'net:>=10', 'fees:>2', 'postage:>0', 'units:>=2', 'type:gift', 'type:exchange', 'type:other', 'ch:ebay', 'ch:web', 'state:tx', 'state:other',
            'state:unknown', 'state:new-york', 'flag:lost', 'flag:drift', 'month:2026-03', 'q:2026q1', 'date:>=2026-02-14', 'sku:s1', 'recipe:a', 's2', 'web', 'cogs:5..30'];
        const invalid = ['foo:1', 'net:abc', 'fees:-5', 'month:2026-13', 'type:giftt', '-ch:web', 'constructor:x', 'net:<'];
        const customs = [[20260101, 20260331], [20260214, 20260214], [20260301, 20260322], [20250101, 20251231]];
        let drilled = 0; let nonEmpty = 0;
        for (let n = 0; n < 200; n++) {
            const range = pick(ranges);
            const c = pick(customs);
            const words = [];
            const nValid = Math.floor(rand() * 3);
            for (let k = 0; k < nValid; k++) words.push(pick(valid));
            const q = PF.normalizeQuery(words.join(' '));
            const bad = rand() < 0.5 ? pick(invalid) : '';
            const qBad = PF.normalizeQuery((q + ' ' + bad).trim());
            const flag = rand() < 0.4 ? pick(PF.FLAG_KEYS) : null;
            const dim = pick(PF.GROUP_KEYS);
            let gsel = null;
            if (dim !== 'none' && rand() < 0.5) {
                const pre = PF.resolveScope(j.orders, { range, from: c[0], to: c[1], q, flag, dim }, P2_NOW);
                const groups = PF.groupOrders(j.orders, pre.groupSource, dim).filter((g) => !g.fold);
                gsel = groups.length && rand() < 0.85 ? { dim, key: pick(groups).key, label: 'x' } : { dim, key: 'no-such-group', label: 'x' };
            }
            const spec = { range, from: c[0], to: c[1], q, flag, dim, gsel };
            const r = assertInvariants(j, spec, entryMap, P2_NOW);
            if (r.drill) drilled++;
            if (r.scope.length) nonEmpty++;
            // J4: the invalid piece never changes any scope.
            const rb = PF.resolveScope(j.orders, { ...spec, q: qBad }, P2_NOW);
            expect(rb.scope).toEqual(r.scope);
            expect(rb.scoped).toEqual(r.scoped);
            expect(rb.groupSource).toEqual(r.groupSource);
        }
        expect(drilled).toBeGreaterThan(20);
        expect(nonEmpty).toBeGreaterThan(40);
    });

    describe('24 named scopes (readable table)', () => {
        let jj; let em;
        beforeAll(() => { jj = journalP2(20261224, 300); em = entrySumByOrder(jj); });
        const NAMED = [
            ['all time', { range: 'all' }], ['ytd', { range: 'ytd' }], ['d90', { range: 'd90' }], ['d30', { range: 'd30' }], ['this quarter', { range: 'qtd' }],
            ['last quarter (empty)', { range: 'lq' }], ['custom Feb', { range: 'custom', from: 20260201, to: 20260228 }],
            ['net:<0', { q: 'net:<0' }], ['fees:>2 ch:web', { q: 'fees:>2 ch:web' }], ['state:tx', { q: 'state:tx' }], ['type:gift', { q: 'type:gift' }],
            ['month + units', { q: 'month:2026-03 units:>=2' }], ['date range', { q: 'date:2026-01-01..2026-02-28' }],
            ...['lost', 'noreconcile', 'unknowntype', 'nolabel', 'drift', 'taxcostonly', 'cogsfallback', 'feesest'].map((f) => ['flag ' + f, { flag: f }]),
            ['filter + flag + range', { range: 'qtd', q: 'net:>0 ch:web', flag: 'feesest' }],
            ['drill state TX', { dim: 'state', gsel: { dim: 'state', key: 'TX', label: 'Texas' } }],
            ['empty result', { q: 'order:no-such-order' }]
        ];
        test('there are 24 named scopes', () => expect(NAMED).toHaveLength(24));
        test.each(NAMED)('%s', (name, spec) => {
            const r = assertInvariants(jj, { range: 'all', q: '', dim: 'none', ...spec }, em, P2_NOW);
            if (name === 'empty result' || name === 'last quarter (empty)') expect(r.scope).toHaveLength(0);
            if (name === 'state:tx') expect(r.scope.every((i) => jj.orders[i].stateKey === 'TX')).toBe(true);
            if (name === 'drill state TX') {
                expect(r.drill).toBe(true);
                expect(r.scope.length).toBeGreaterThan(0);
                expect(r.scope.every((i) => jj.orders[i].stateKey === 'TX')).toBe(true);
            }
        });
    });
});

// ---------- Phase 2 B2.2: dialog controls, pivot, eight Red Flagz, export and print ----------
/** GLOBAL fixtures + ship-to states, one unknown type, one taxed gift, one drifted stored net. */
function p2Rows() {
    const rows = rawRows(GLOBAL_IDS.concat(['FX-RES']));
    const provinces = new Map([['#FX-1', 'Texas'], ['#FX-2a', 'TX'], ['#FX-3', 'New York'], ['#FX-7', 'Ohio'], ['#FX-8', 'texas']]);
    rows.forEach((r) => {
        if (provinces.has(r.order_id)) { r.shipping_province = provinces.get(r.order_id); r.shipping_country = 'United States'; }
        if (r.order_id === '#FX-1') r.net_profit = 50; // engine says 68.21 -> drift 18.21
    });
    rows.push(line({ order_id: '#FX-MYS', transaction_type: 'Mystery', actual_sale_price: 30, total: 30, cogs_at_sale: 5, actual_shipping_cost: 4, sale_date: '2026-03-02' }));
    rows.push(line({ order_id: '#FX-GT', transaction_type: 'Gift', actual_sale_price: 25, discount_amount: 25, taxes: 2, total: 2, cogs_at_sale: 5, actual_shipping_cost: 4, sale_date: '2026-03-03' }));
    return rows;
}
/**
 * Phase 3 Batch 3: the stored ship-to states (sales_orders.ship_state) of the p2Rows fixtures. The province text on the
 * rows above is never read any more; these codes are what the database derives from it.
 */
const P2_STATES = [['#FX-1', 'TX'], ['#FX-2a', 'TX'], ['#FX-3', 'NY'], ['#FX-7', 'OH'], ['#FX-8', 'TX']];
const QREASON_TEXT = {
    unknown_filter: 'not a known filter', need_value: 'needs a value after the colon (no spaces, for example net:>5)',
    bad_money: 'use a dollar amount such as 5 or 12.50 (at most 2 decimals)', bad_cost_sign: 'cost filters take positive amounts',
    bad_range: 'the first value must not be above the second', bad_units: 'use a whole number', bad_date: 'use a real date such as 2026-03-31',
    bad_month: 'use a month such as 2026-03', bad_quarter: 'use a quarter such as 2026q2', bad_type: 'not a known order type (see the cheat sheet)',
    bad_channel: 'use web, ebay, etsy, tiktok, manual, draft or other', bad_state: 'use a US state name or 2-letter code',
    bad_flag: 'not a known Red Flag key', bad_text: 'use 1 to 40 characters', negation: 'excluding with a minus is not supported yet',
    too_many: 'too many filters (8 is the limit)', state_not_loaded: 'ship-to states are not loaded yet'
};

describe('Phase 2 B2.2: dialog controls, pivot, Red Flagz, export and print', () => {
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const q = (sel) => dlgEl().querySelector(sel);
    const qa = (sel) => Array.from(dlgEl().querySelectorAll(sel));
    const ref = (name) => q(`[data-pf-ref="${name}"]`);
    const rowsShown = () => qa('tbody[data-pf-ref="rows"] tr.pf-row');
    const typeSearch = (value) => {
        const input = document.getElementById('pfSearch');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        jest.advanceTimersByTime(160);
    };
    const keydown = (target, key) => {
        const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(ev);
        return ev;
    };
    const WALK_KEYS = ['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net'];
    const walkCents = (k) => centsOf(q(`.pf-wrow[data-pf-focus="${k}"] .pf-wamt`).textContent);
    const totalCents = (k) => centsOf(q(`[data-pf-total="${k}"]`).textContent);
    const ptotalCents = (k) => centsOf(q(`[data-pf-ptotal="${k}"]`).textContent);
    /** J1 in the DOM: the ledger totals row equals the walk on every cent key (integer cents, L-7). */
    const expectTotalsEqualWalk = () => {
        if (!rowsShown().length) return;
        WALK_KEYS.forEach((k) => expect(totalCents(k)).toBe(walkCents(k)));
    };
    const open = () => window.openProfitForensicz({ lens: 'net', trigger: document.body });
    const pivotRows = () => qa('tbody[data-pf-ref="pivot-rows"] tr.pf-prow');
    const pivotButtons = () => qa('tbody[data-pf-ref="pivot-rows"] .pf-pbtn');
    const groupBtn = (dim) => q(`[data-pf-group="${dim}"]`);
    const crumbText = () => ref('crumbs').textContent;
    const PIVOT_COLS = ['orders', 'units', 'charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net'];
    const rowCells = (tr) => {
        const tds = Array.from(tr.querySelectorAll('td'));
        const out = {};
        PIVOT_COLS.forEach((c, i) => { out[c] = i < 2 ? Number(tds[i].textContent) : centsOf(tds[i].textContent); });
        return out;
    };
    function loadP2() {
        seedShipStates(P2_STATES); // Phase 3 Batch 3: the stored ship-to states of these fixtures
        window.salesDB = p2Rows();
        window.__renderSalesTableForTest();
    }

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 2, 25, 12, 0, 0));
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        loadP2();
    });
    afterEach(() => {
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    test('markup: three new range buttons, the custom panel, hint, cheat sheet, pivot panel, 8 flag rows; every data-pf-ref is unique', () => {
        const markup = PF_BLOCK.slice(PF_BLOCK.indexOf('</style>')); // CSS attribute selectors are not elements
        const refsAll = (markup.match(/data-pf-ref="([^"]+)"/g) || []).map((m) => m.split('"')[1]);
        expect(new Set(refsAll).size).toBe(refsAll.length);
        ['range-panel', 'range-from', 'range-to', 'range-apply', 'range-msg', 'qhint', 'pivot-msg', 'pivot-wrap', 'pivot-table', 'pivot-rows'].forEach((r) => expect(refsAll).toContain(r));
        // Phase 3 Batch 3: TAX BY STATE panel refs.
        ['tax-open', 'tax-panel', 'tax-msg', 'tax-retry-wrap', 'tax-retry', 'tax-wrap', 'tax-table', 'tax-rows', 'tax-note'].forEach((r) => expect(refsAll).toContain(r));
        // Phase 3 Batch 4: COMPARE PERIODS panel refs (frozen contract).
        ['cmp-open', 'cmp-panel', 'cmp-modes', 'cmp-msg', 'cmp-win-cur', 'cmp-win-cmp', 'cmp-wrap', 'cmp-table', 'cmp-rows', 'cmp-note'].forEach((r) => expect(refsAll).toContain(r));
        ['qtd', 'lq', 'custom'].forEach((r) => expect(PF_BLOCK).toContain(`data-pf-range="${r}"`));
        ['none', 'month', 'product', 'channel', 'type', 'state'].forEach((g) => expect(PF_BLOCK).toContain(`data-pf-group="${g}"`));
        const flags = (PF_BLOCK.match(/class="pf-rrow" data-click="click_pfFlag" data-pf-flag="([a-z]+)"/g) || []).map((m) => m.split('data-pf-flag="')[1].replace('"', ''));
        expect(flags).toEqual(['lost', 'noreconcile', 'unknowntype', 'nolabel', 'drift', 'taxcostonly', 'cogsfallback', 'feesest']);
        ['pfRangeFrom', 'pfRangeTo', 'pfRangeApplyBtn', 'pfTplPivotRow'].forEach((id) => expect(PF_BLOCK.match(new RegExp(`id="${id}"`, 'g'))).toHaveLength(1));
        expect(document.getElementById('pfRangeApplyBtn').textContent).toBe('Apply range');
        expect(q('.pf-ophelp summary').textContent).toBe('Search filters');
        expect(document.getElementById('pfSearch').getAttribute('placeholder')).toBe('Search or filter, for example ebay or net:<0 (press / to jump here)');
        expect(PF_BLOCK).not.toMatch(/<a[\s>]/);
        expect(INDEX_HTML).toMatch(/#profitForensiczModal \.pf-pbtn \{[^}]*min-height: 48px/);
        expect(INDEX_HTML).toMatch(/#profitForensiczModal \.pf-groups button \{[^}]*min-height: 48px/);
    });

    test('custom range: Custom alone never changes the scope; Apply valid / reversed / blank / out-of-range / impossible / garbage; Enter applies; a preset hides the panel', () => {
        open();
        const all = rowsShown().length;
        const count0 = ref('count').textContent;
        q('[data-pf-range="custom"]').click();
        expect(ref('range-panel').hidden).toBe(false);
        expect(q('[data-pf-range="custom"]').getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(document.getElementById('pfRangeFrom'));
        expect(rowsShown()).toHaveLength(all);
        expect(ref('count').textContent).toBe(count0);

        const from = document.getElementById('pfRangeFrom');
        const to = document.getElementById('pfRangeTo');
        const apply = () => document.getElementById('pfRangeApplyBtn').click();
        from.value = '2026-02-01'; to.value = '2026-02-28';
        apply();
        const feb = window.getProfitJournal().orders.filter((o) => o.month === '2026-02').length;
        expect(rowsShown()).toHaveLength(feb);
        expect(crumbText()).toContain('2026-02-01 to 2026-02-28');
        expect(ref('count').textContent).toContain('2026-02-01 to 2026-02-28');
        expect(q('[data-pf-range="custom"]').getAttribute('aria-pressed')).toBe('true');
        expect(ref('range-panel').hidden).toBe(false);
        expect(ref('range-msg').hidden).toBe(true);
        expectTotalsEqualWalk();

        const unchanged = (value1, value2, msg) => {
            from.value = value1; to.value = value2;
            apply();
            expect(ref('range-msg').hidden).toBe(false);
            if (msg) expect(ref('range-msg').textContent).toBe(msg);
            expect(rowsShown()).toHaveLength(feb);
            expect(crumbText()).toContain('2026-02-01 to 2026-02-28');
        };
        unchanged('2026-03-01', '2026-02-01', 'The start date must not be after the end date.');
        unchanged('', '2026-02-01', 'Pick both a start date and an end date.');
        unchanged('1999-12-31', '2026-02-01', 'Use real dates between 2000-01-01 and 2100-12-31.');
        unchanged('2026-01-01', '2101-01-01', 'Use real dates between 2000-01-01 and 2100-12-31.');
        unchanged('2026-02-30', '2026-03-01', null); // jsdom may blank an impossible date: either message is fine, the scope must not move
        // Garbage that a browser would never produce: stub the value getter.
        Object.defineProperty(from, 'value', { configurable: true, get: () => '2026-1-1<b>' });
        to.value = '2026-03-01';
        apply();
        expect(ref('range-msg').textContent).toBe('Use real dates between 2000-01-01 and 2100-12-31.');
        expect(rowsShown()).toHaveLength(feb);
        delete from.value;

        // Enter in a date box presses Apply.
        from.value = '2026-01-01'; to.value = '2026-01-31';
        keydown(from, 'Enter');
        expect(rowsShown()).toHaveLength(window.getProfitJournal().orders.filter((o) => o.month === '2026-01').length);
        expect(ref('range-msg').hidden).toBe(true);

        q('[data-pf-range="d30"]').click();
        expect(ref('range-panel').hidden).toBe(true);
        expect(q('[data-pf-range="d30"]').getAttribute('aria-pressed')).toBe('true');
        expect(q('[data-pf-range="custom"]').getAttribute('aria-expanded')).toBe('false');
        expectTotalsEqualWalk();
        // This quarter / Last quarter (now = 2026-03-25).
        q('[data-pf-range="qtd"]').click();
        expect(ref('count').textContent).toContain('This quarter');
        expect(rowsShown()).toHaveLength(window.getProfitJournal().orders.filter((o) => o.dateKey >= 20260101).length);
        q('[data-pf-range="lq"]').click();
        expect(rowsShown()).toHaveLength(0);
        // Remove the range chip: back to All time, panel closed, inputs cleared.
        ref('crumbs').querySelector('[data-pf-scope="range"]').click();
        expect(rowsShown()).toHaveLength(all);
        expect(from.value).toBe('');
    });

    test('search filter hint: fixed reason text for every reason, the bad piece is not applied, the search box is marked', () => {
        open();
        const all = rowsShown().length;
        const nine = 'ch:web ch:web ch:web ch:web ch:web ch:web ch:web ch:web ch:web'; // 9 clauses inside the 80-character cap
        const samples = [
            ['foo:1', 'unknown_filter'], ['net:', 'need_value'], ['net:abc', 'bad_money'], ['fees:-5', 'bad_cost_sign'], ['net:5..1', 'bad_range'],
            ['units:1.5', 'bad_units'], ['date:2026-02-30', 'bad_date'], ['month:2026-13', 'bad_month'], ['q:2026q5', 'bad_quarter'], ['type:giftt', 'bad_type'],
            ['ch:amazon', 'bad_channel'], ['state:zz', 'bad_state'], ['flag:x', 'bad_flag'], ['sku:' + 'k'.repeat(41), 'bad_text'], ['-type:gift', 'negation']
        ];
        samples.forEach(([s, reason]) => {
            typeSearch(s);
            expect(ref('qhint').hidden).toBe(false);
            expect(ref('qhint').textContent).toBe(`Not applied: ${s} (${QREASON_TEXT[reason]}). Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works.`);
            expect(rowsShown()).toHaveLength(all);
            expect(document.getElementById('pfSearch').getAttribute('aria-invalid')).toBe('true');
            expect(crumbText()).toContain('Search (part not applied)');
        });
        typeSearch(nine);
        expect(ref('qhint').textContent).toBe('Not applied: ch:web (' + QREASON_TEXT.too_many + '). Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works.');
        typeSearch('foo:1 bar:2 baz:3 qux:4 zap:5');
        expect(ref('qhint').textContent).toMatch(/; and 2 more\. Other filters still apply/);
        typeSearch('ebay foo:1');
        expect(rowsShown()).toHaveLength(1); // ebay still applies
        expectTotalsEqualWalk();
        typeSearch('ebay');
        expect(ref('qhint').hidden).toBe(true);
        expect(document.getElementById('pfSearch').hasAttribute('aria-invalid')).toBe(false);
        // Hostile filter text: shown as text only, never as markup or in an attribute.
        typeSearch('img:<img/src=x/onerror=alert(1)>');
        expect(ref('qhint').textContent).toContain('img:<img/src=x/onerror=alert(1)>');
        expect(dlgEl().querySelectorAll('img, script').length).toBe(0);
        qa('*').forEach((n) => Array.from(n.attributes).forEach((a) => expect(a.value).not.toContain('onerror')));
    });

    test('Escape ladder: X-Ray, then custom panel, then drill, then search text, then close (one step per press)', () => {
        open();
        groupBtn('state').click();
        pivotButtons()[0].click();
        expect(crumbText()).toContain('Group: State');
        q('[data-pf-range="custom"]').click();
        typeSearch('fx');
        rowsShown()[0].querySelector('td').click();
        const shell = ref('shell');
        expect(ref('xray').hidden).toBe(false);

        keydown(shell, 'Escape');
        expect(ref('xray').hidden).toBe(true);
        expect(ref('range-panel').hidden).toBe(false);
        keydown(shell, 'Escape');
        expect(ref('range-panel').hidden).toBe(true);
        expect(document.activeElement).toBe(q('[data-pf-range="custom"]'));
        expect(crumbText()).toContain('Group: State');
        keydown(shell, 'Escape');
        expect(crumbText()).not.toContain('Group:');
        expect(document.activeElement).toBe(groupBtn('state'));
        expect(groupBtn('state').getAttribute('aria-pressed')).toBe('true'); // the grouping stays, only the drill is cleared
        expect(document.getElementById('pfSearch').value).toBe('fx');
        keydown(shell, 'Escape');
        expect(document.getElementById('pfSearch').value).toBe('');
        expect(dlgEl().hasAttribute('open')).toBe(true);
        keydown(shell, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);
    });

    test('pivot states: idle, loading (no journal), empty, and error (the ledger and walk still render)', () => {
        open();
        expect(ref('pivot-msg').textContent).toBe('Pick a grouping to see where money is made or lost.');
        expect(ref('pivot-wrap').hidden).toBe(true);
        groupBtn('month').click();
        typeSearch('order:no-such-order');
        expect(ref('pivot-msg').textContent).toBe('No groups in this scope');
        expect(ref('pivot-wrap').hidden).toBe(true);
        dlgEl().close();

        const saved = window.processedSalesDB;
        window.processedSalesDB = undefined;
        open();
        expect(ref('pivot-msg').textContent).toBe('Waiting for the sales ledger...');
        dlgEl().close();
        window.processedSalesDB = saved;

        open();
        const j = window.getProfitJournal();
        Object.defineProperty(j.orders[0], 'leadKey', { configurable: true, get() { throw new Error('pivot boom'); } });
        window.sysLog.mockClear();
        groupBtn('product').click();
        expect(ref('pivot-msg').textContent).toBe('Group-by is unavailable. The bridge and ledger are still correct.');
        expect(ref('pivot-wrap').hidden).toBe(true);
        expect(rowsShown()).toHaveLength(j.orders.length);
        expectTotalsEqualWalk();
        expect(window.sysLog).toHaveBeenCalledWith(expect.stringContaining('group-by failed: pivot boom'), true, null, true);
        delete j.orders[0].leadKey;
    });

    test.each(['month', 'product', 'channel', 'type', 'state'])('pivot %s: the All groups row equals the walk, rows add up to it, indexes are integers only', (dim) => {
        open();
        groupBtn(dim).click();
        expect(groupBtn(dim).getAttribute('aria-pressed')).toBe('true');
        expect(ref('pivot-wrap').hidden).toBe(false);
        WALK_KEYS.forEach((k) => expect(ptotalCents(k)).toBe(walkCents(k)));
        const rows = pivotRows().map(rowCells);
        PIVOT_COLS.forEach((c) => expect(rows.reduce((a, r) => a + r[c], 0)).toBe(c === 'orders' || c === 'units' ? Number(q(`[data-pf-ptotal="${c}"]`).textContent) : ptotalCents(c)));
        expect(rows.reduce((a, r) => a + r.orders, 0)).toBe(rowsShown().length);
        qa('[data-pf-gidx]').forEach((b) => expect(b.getAttribute('data-pf-gidx')).toMatch(/^\d+$/));
        if (dim === 'state') {
            const labels = pivotButtons().map((b) => b.textContent);
            expect(labels).toEqual(expect.arrayContaining(['Texas', 'New York', 'Ohio', 'Unknown']));
            expect(labels).not.toContain('Other / unknown');
            const tx = pivotButtons().find((b) => b.textContent === 'Texas');
            expect(rowCells(tx.closest('tr')).orders).toBe(3); // 'Texas', 'TX' and 'texas'
        }
        if (dim === 'type') expect(pivotButtons().map((b) => b.textContent)).toContain('Other type');
        expectTotalsEqualWalk();
        expect(ref('pivot-foot-label').textContent).toBe('All groups');
    });

    test('pivot footer under a drill reads "All groups (before drill-in)" and still sums every row; clearing the drill restores "All groups" = the walk', () => {
        open();
        groupBtn('channel').click();
        const label = ref('pivot-foot-label');
        expect(label.tagName).toBe('TH');
        expect(label.textContent).toBe('All groups');
        pivotButtons().find((b) => b.textContent === 'eBay').click();
        expect(crumbText()).toContain('eBay');
        expect(ref('pivot-foot-label').textContent).toBe('All groups (before drill-in)');
        const rows = pivotRows().map(rowCells);
        PIVOT_COLS.forEach((c) => expect(rows.reduce((a, r) => a + r[c], 0)).toBe(c === 'orders' || c === 'units' ? Number(q(`[data-pf-ptotal="${c}"]`).textContent) : ptotalCents(c)));
        expect(ptotalCents('gross')).not.toBe(walkCents('gross')); // the walk is the drilled group only
        pivotButtons().find((b) => b.textContent === 'eBay').click();
        expect(crumbText()).not.toContain('Group:');
        expect(ref('pivot-foot-label').textContent).toBe('All groups');
        WALK_KEYS.forEach((k) => expect(ptotalCents(k)).toBe(walkCents(k)));
    });

    test('pivot footer label is fixed text: a hostile drilled product never puts markup in it', () => {
        window.processedSalesDB = processRows([
            line({ order_id: '#H1', internal_recipe_name: '<img src=x onerror=alert(1)>', actual_sale_price: 40, total: 40, cogs_at_sale: 5 }),
            line({ order_id: '#H2', internal_recipe_name: 'Plain', actual_sale_price: 20, total: 20, cogs_at_sale: 5 })
        ]);
        open();
        groupBtn('product').click();
        pivotButtons().find((b) => b.textContent === '<img src=x onerror=alert(1)>').click();
        const label = ref('pivot-foot-label');
        expect(label.textContent).toBe('All groups (before drill-in)');
        expect(label.children).toHaveLength(0);
        expect(dlgEl().querySelectorAll('img, script').length).toBe(0);
    });

    test('drill: walk and ledger equal the row; Group chip; same row toggles; Remove restores; a new dimension clears the drill', () => {
        open();
        const all = rowsShown().length;
        groupBtn('channel').click();
        const btns = pivotButtons();
        const web = btns.find((b) => b.textContent === 'Web');
        const webIdx = web.getAttribute('data-pf-gidx');
        const cells = rowCells(web.closest('tr'));
        web.click();
        const sel = q(`[data-pf-gidx="${webIdx}"]`);
        expect(sel.getAttribute('aria-pressed')).toBe('true');
        expect(document.activeElement).toBe(sel);
        expect(crumbText()).toContain('Group: Channel');
        expect(crumbText()).toContain('Web');
        expect(rowsShown()).toHaveLength(cells.orders);
        ['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net'].forEach((k) => expect(walkCents(k)).toBe(cells[k]));
        expectTotalsEqualWalk();
        // The pivot keeps every group (it ignores the drill) so the user can switch.
        expect(pivotButtons().length).toBe(btns.length);
        sel.click();
        expect(crumbText()).not.toContain('Group:');
        expect(rowsShown()).toHaveLength(all);
        q(`[data-pf-gidx="${webIdx}"]`).click();
        ref('crumbs').querySelector('[data-pf-scope="group"]').click();
        expect(rowsShown()).toHaveLength(all);
        q(`[data-pf-gidx="${webIdx}"]`).click();
        groupBtn('month').click();
        expect(crumbText()).not.toContain('Group:');
        expect(rowsShown()).toHaveLength(all);
        // Clear all keeps the group-by choice but clears the drill.
        pivotButtons()[0].click();
        expect(crumbText()).toContain('Group: Month');
        q('[data-click="click_pfClearAll"]').click();
        expect(groupBtn('month').getAttribute('aria-pressed')).toBe('true');
        expect(crumbText()).not.toContain('Group:');
        // Tampered indexes are ignored.
        const fake = (v) => ({ getAttribute: () => v });
        expect(() => ['-1', '999', '1.5', 'NaN', '__proto__'].forEach((v) => window.click_pfGroupRow(fake(v)))).not.toThrow();
        expect(() => window.click_pfGroup(fake('constructor'))).not.toThrow();
        expect(groupBtn('month').getAttribute('aria-pressed')).toBe('true');
    });

    test('refresh (processed-sales) keeps a still-valid drill and drops a vanished one with an info message', () => {
        open();
        groupBtn('channel').click();
        pivotButtons().find((b) => b.textContent === 'eBay').click();
        expect(rowsShown()).toHaveLength(1);
        window.salesDB = p2Rows();
        window.__renderSalesTableForTest();
        expect(crumbText()).toContain('eBay');
        expect(rowsShown()).toHaveLength(1);
        window.salesDB = p2Rows().filter((r) => r.order_id !== '#FX-8');
        window.__renderSalesTableForTest();
        expect(crumbText()).not.toContain('Group:');
        expect(ref('status').hidden).toBe(false);
        expect(ref('status-text').textContent).toBe('The group you had selected is no longer in this scope, so it was cleared.');
        expect(rowsShown()).toHaveLength(window.getProfitJournal().orders.length);
        expectTotalsEqualWalk();
    });

    /** 250 products (gross 10 + i); `price` overrides one recipe's price so it can move in or out of the first 200 rows. */
    const rows250 = (price) => {
        const rows = [];
        for (let i = 0; i < 250; i++) {
            const name = 'Recipe ' + String(i).padStart(3, '0');
            const p = price && Object.prototype.hasOwnProperty.call(price, name) ? price[name] : 10 + i;
            rows.push(line({ order_id: '#PR' + i, internal_recipe_name: name, actual_sale_price: p, total: p, cogs_at_sale: 1 }));
        }
        return rows;
    };
    const FOLDED_TEXT = 'The group you had selected is now part of "All other", so it was cleared.';
    const isSelected = (label) => {
        const b = pivotButtons().find((x) => x.textContent === label);
        return !!b && b.getAttribute('aria-pressed') === 'true' && b.closest('tr').getAttribute('data-pf-selected') === 'true';
    };

    test('a drilled group that slips into "All other" after a refresh clears the drill with an info message', () => {
        window.salesDB = rows250();
        window.__renderSalesTableForTest();
        open();
        groupBtn('product').click();
        expect(pivotButtons()).toHaveLength(200);
        pivotButtons().find((b) => b.textContent === 'Recipe 050').click(); // rank 200: the last row still shown
        expect(crumbText()).toContain('Recipe 050');
        expect(rowsShown()).toHaveLength(1);
        // Same data again: the drill stays and stays highlighted.
        window.salesDB = rows250();
        window.__renderSalesTableForTest();
        expect(crumbText()).toContain('Group: Product');
        expect(isSelected('Recipe 050')).toBe(true);
        expect(rowsShown()).toHaveLength(1);
        // Its price drops below every other group: it now sits inside the fold row.
        window.salesDB = rows250({ 'Recipe 050': 1 });
        window.__renderSalesTableForTest();
        expect(crumbText()).not.toContain('Group:');
        expect(ref('status').hidden).toBe(false);
        expect(ref('status-text').textContent).toBe(FOLDED_TEXT);
        expect(pivotButtons().some((b) => b.textContent === 'Recipe 050')).toBe(false);
        expect(qa('tbody[data-pf-ref="pivot-rows"] [aria-pressed="true"]')).toHaveLength(0);
        expect(q('tr[data-pf-fold="true"]').textContent).toContain('All other (50 groups)');
        expect(rowsShown()).toHaveLength(250);
        expectTotalsEqualWalk();
        expect(ref('pivot-foot-label').textContent).toBe('All groups');
        WALK_KEYS.forEach((k) => expect(ptotalCents(k)).toBe(walkCents(k)));
    });

    test('a drilled group that moves but stays inside the first 200 rows keeps the drill (no message)', () => {
        window.salesDB = rows250();
        window.__renderSalesTableForTest();
        open();
        groupBtn('product').click();
        pivotButtons().find((b) => b.textContent === 'Recipe 249').click(); // rank 1
        expect(rowsShown()).toHaveLength(1);
        window.salesDB = rows250({ 'Recipe 249': 150 }); // now rank 109
        window.__renderSalesTableForTest();
        expect(crumbText()).toContain('Recipe 249');
        expect(isSelected('Recipe 249')).toBe(true);
        expect(rowsShown()).toHaveLength(1);
        expect(ref('status-text').textContent).not.toMatch(/group you had selected/);
        expectTotalsEqualWalk();
    });

    test('Sandbox round trip keeps range, custom dates, group and drill; a hostile resume object is ignored without throwing', () => {
        window.openSandboxForOrder = jest.fn();
        open();
        q('[data-pf-range="custom"]').click();
        document.getElementById('pfRangeFrom').value = '2026-01-01';
        document.getElementById('pfRangeTo').value = '2026-03-31';
        document.getElementById('pfRangeApplyBtn').click();
        groupBtn('state').click();
        pivotButtons().find((b) => b.textContent === 'Texas').click();
        const n = rowsShown().length;
        rowsShown()[0].querySelector('td').click();
        q('[data-click="click_pfOpenSandbox"]').click();
        expect(dlgEl().hasAttribute('open')).toBe(false);
        window.dispatchEvent(new window.CustomEvent('neogleamz:sandbox-closed'));
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(crumbText()).toContain('2026-01-01 to 2026-03-31');
        expect(crumbText()).toContain('Group: State');
        expect(crumbText()).toContain('Texas');
        expect(groupBtn('state').getAttribute('aria-pressed')).toBe('true');
        expect(rowsShown()).toHaveLength(n);
        expect(ref('xray').hidden).toBe(false);
        dlgEl().close();
        delete window.openSandboxForOrder;

        const hostile = { orderId: '__proto__', lens: 'net', range: 'custom', from: 20260230, to: 'x', group: '__proto__', gsel: { dim: '__proto__', key: 'y'.repeat(500) }, q: 42, sort: null, focus: 'constructor', flag: 'toString' };
        expect(() => window.openProfitForensicz({ resume: hostile })).not.toThrow();
        expect(ref('count').textContent).toContain('All time');
        expect(groupBtn('none').getAttribute('aria-pressed')).toBe('true');
        expect(crumbText()).toBe('');
        dlgEl().close();
        const bigKey = { orderId: null, lens: 'net', range: 'all', group: 'state', gsel: { dim: 'state', key: 'z'.repeat(201), label: 'x' } };
        window.openProfitForensicz({ resume: bigKey });
        expect(groupBtn('state').getAttribute('aria-pressed')).toBe('true');
        expect(crumbText()).not.toContain('Group:');
    });

    test('eight Red Flagz: counts, fixed subtitles, "None in this scope", each click scopes the ledger and totals equal the walk', () => {
        open();
        const j = window.getProfitJournal();
        const count = (f) => j.orders.filter((o) => o.flags.includes(f)).length;
        const sub = (k) => q(`.pf-rrow[data-pf-flag="${k}"] .pf-rsub`).textContent;
        const cnt = (k) => Number(q(`.pf-rrow[data-pf-flag="${k}"] .pf-rcount`).textContent);
        PF.FLAG_KEYS.forEach((f) => expect(cnt(f)).toBe(count(f)));
        expect(count('unknowntype')).toBe(1);
        expect(count('drift')).toBe(1);
        expect(count('taxcostonly')).toBe(1);
        expect(count('cogsfallback')).toBeGreaterThan(0);
        expect(sub('unknowntype')).toBe('1 order uses a type the engine does not know');
        expect(sub('drift')).toBe('Stored net differs from the engine by $18.21 in total. CEO and SIMULATORZ read the stored value');
        const gt = j.orders.find((o) => o.orderId === '#FX-GT');
        expect(sub('taxcostonly')).toBe(PF.fmtCents(gt.taxCollectedCents) + ' of sales tax sits on a gift, warranty or other cost-only order');
        const fb = j.orders.filter((o) => o.flags.includes('cogsfallback')).reduce((a, o) => a + o.cogsFallbackCents, 0);
        expect(sub('cogsfallback')).toBe(PF.fmtCents(fb) + ' costed at today’s recipe price, so past profit can move');
        PF.FLAG_KEYS.forEach((f) => {
            if (!count(f)) { expect(sub(f)).toBe('None in this scope'); return; }
            q(`.pf-rrow[data-pf-flag="${f}"]`).click();
            expect(rowsShown()).toHaveLength(count(f));
            expectTotalsEqualWalk();
            // Counts ignore the flag itself (D-2): the chosen row still shows its full count.
            expect(cnt(f)).toBe(count(f));
            q(`.pf-rrow[data-pf-flag="${f}"]`).click();
        });
        // Ledger chips: at most 3, then "+N".
        rowsShown().forEach((tr) => expect(tr.querySelectorAll('.pf-chip').length).toBeLessThanOrEqual(4));
        const fx1 = rowsShown().find((tr) => tr.querySelector('th').textContent === '#FX-1');
        expect(Array.from(fx1.querySelectorAll('.pf-chip')).map((c) => c.textContent)).toEqual(expect.arrayContaining(['▲ Net drift']));
        expect(ref('allclear').hidden).toBe(true);
    });

    test('all-clear shows when only the informational flags (fees estimates, live cost) are present', () => {
        window.salesDB = rawRows(['FX-2a']);
        window.__renderSalesTableForTest();
        open();
        const o = window.getProfitJournal().orders[0];
        expect(o.flags).toEqual(['cogsfallback', 'feesest']);
        expect(ref('allclear').hidden).toBe(false);
    });

    test('preferences keep exactly {v, lens, sort}; stored hostile group / from keys are ignored', () => {
        open();
        q('[data-pf-lens="gross"]').click();
        groupBtn('state').click();
        pivotButtons()[0].click();
        q('[data-pf-range="custom"]').click();
        document.getElementById('pfRangeFrom').value = '2026-01-01';
        document.getElementById('pfRangeTo').value = '2026-02-01';
        document.getElementById('pfRangeApplyBtn').click();
        typeSearch('net:>0');
        q('[data-pf-sort="units"]').click();
        const stored = JSON.parse(window.localStorage.getItem('sk8lytz_forensicz_v1'));
        expect(Object.keys(stored).sort()).toEqual(['lens', 'sort', 'v']);
        dlgEl().close();
        window.localStorage.setItem('sk8lytz_forensicz_v1', JSON.stringify({ v: 1, lens: 'net', sort: { key: 'net', dir: 'asc' }, group: 'state', from: 20260101, range: 'ytd', gsel: { dim: 'state', key: 'TX' } }));
        open();
        expect(groupBtn('none').getAttribute('aria-pressed')).toBe('true');
        expect(ref('count').textContent).toContain('All time');
        expect(crumbText()).toBe('');
    });

    test('Print P&L: scope line with range, filter, flag and group, plus the group table; hostile labels escaped', () => {
        const createDOMPurify = require('dompurify');
        window.DOMPurify = createDOMPurify(window);
        window.processedSalesDB = processRows([
            line({ order_id: '#H1', internal_recipe_name: '<img src=x onerror=alert(1)>', actual_sale_price: 40, total: 40, cogs_at_sale: 5, shipping_province: '<script>alert(2)</script>', shipping_country: 'United States' }),
            line({ order_id: '#H2', internal_recipe_name: 'Plain', actual_sale_price: 20, total: 20, cogs_at_sale: 5 })
        ]);
        open();
        groupBtn('product').click();
        pivotButtons().find((b) => b.textContent === '<img src=x onerror=alert(1)>').click();
        const written = [];
        const fakeWin = { document: { write: (s) => written.push(s), close: jest.fn(), title: '' }, print: jest.fn() };
        const realOpen = window.open;
        window.open = jest.fn(() => fakeWin);
        window.click_pfPrintPnl();
        expect(written).toHaveLength(1);
        expect(written[0]).toContain('Group by Product');
        expect(written[0]).toContain('Group: Product &lt;img src=x onerror=alert(1)&gt;');
        expect(written[0]).toContain('All groups (before drill-in)');
        expect(written[0]).not.toMatch(/<img|<script/i);
        expect(written[0]).not.toContain('alert(2)'); // the province is never printed
        window.open = realOpen;
        delete window.DOMPurify;
    });

    test('Print P&L with a grouping and no drill: the footer is plain "All groups"', () => {
        const createDOMPurify = require('dompurify');
        window.DOMPurify = createDOMPurify(window);
        open();
        groupBtn('channel').click();
        const written = [];
        const fakeWin = { document: { write: (s) => written.push(s), close: jest.fn(), title: '' }, print: jest.fn() };
        const realOpen = window.open;
        window.open = jest.fn(() => fakeWin);
        try {
            window.click_pfPrintPnl();
            expect(written).toHaveLength(1);
            expect(written[0]).toContain('Group by Channel');
            expect(written[0]).toContain('All groups');
            expect(written[0]).not.toContain('before drill-in');
        } finally {
            window.open = realOpen;
            delete window.DOMPurify;
        }
    });

    test('hostile product, province and a 5000-character recipe render as text only, in no attribute; labels are capped', () => {
        const long = 'L'.repeat(5000);
        window.processedSalesDB = processRows([
            line({ order_id: '#H1', internal_recipe_name: '<img src=x onerror=alert(1)>', actual_sale_price: 40, total: 40, shipping_province: '"><script>alert(1)</script>', shipping_country: 'United States' }),
            line({ order_id: '#H2', internal_recipe_name: long, actual_sale_price: 30, total: 30 }),
            line({ order_id: '#H3', internal_recipe_name: '__proto__', actual_sale_price: 20, total: 20 })
        ]);
        seedShipStates([]); // an 'ok' store with no entries (this test must not depend on test order)
        open();
        groupBtn('product').click();
        const labels = pivotButtons().map((b) => b.textContent);
        expect(labels).toEqual(expect.arrayContaining(['<img src=x onerror=alert(1)>', 'L'.repeat(60) + '…', '__proto__']));
        pivotButtons().find((b) => b.textContent === '__proto__').click();
        expect(rowsShown()).toHaveLength(1);
        groupBtn('state').click();
        expect(pivotButtons().map((b) => b.textContent)).toEqual(['Unknown']);
        expect(dlgEl().querySelectorAll('img, script, iframe, a, svg, object, embed, form').length).toBe(0);
        qa('*').forEach((n) => Array.from(n.attributes).forEach((a) => {
            expect(a.value).not.toContain('onerror');
            expect(a.value).not.toContain('<script');
            expect(a.value).not.toContain('LLLLLLLLLL');
        }));
        expect(({}).polluted).toBeUndefined();
    });

    describe('Export CSV under a scope (L-1, D-5)', () => {
        let realBlob; let realCreate; let realRevoke; let realExec; let realAnchorClick; let blobs; let anchors;
        beforeEach(() => {
            realBlob = window.Blob;
            window.Blob = function RecordingBlob(parts, opts) { this.parts = parts; this.type = opts && opts.type; };
            realCreate = window.URL.createObjectURL;
            realRevoke = window.URL.revokeObjectURL;
            realExec = window.executeWithButtonAction;
            realAnchorClick = window.HTMLAnchorElement.prototype.click;
            blobs = []; anchors = [];
            window.URL.createObjectURL = jest.fn((b) => { blobs.push(b); return 'blob:pf-test'; });
            window.URL.revokeObjectURL = jest.fn();
            window.HTMLAnchorElement.prototype.click = function () { anchors.push({ download: this.download }); };
            window.executeWithButtonAction = jest.fn(async (_id, _l, _d, cb) => cb());
        });
        afterEach(() => {
            jest.runOnlyPendingTimers();
            window.Blob = realBlob;
            window.URL.createObjectURL = realCreate;
            window.URL.revokeObjectURL = realRevoke;
            window.HTMLAnchorElement.prototype.click = realAnchorClick;
            if (realExec === undefined) delete window.executeWithButtonAction; else window.executeWithButtonAction = realExec;
        });
        const csvLines = (i) => blobs[i].parts.join('').slice(1).split('\r\n');
        const splitRow = (row) => {
            const cells = []; let cur = ''; let inQ = false;
            for (let i = 0; i < row.length; i++) {
                const ch = row[i];
                if (inQ) { if (ch === '"' && row[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') inQ = false; else cur += ch; } else if (ch === '"') inQ = true; else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
            }
            cells.push(cur);
            return cells;
        };

        test('plain All time keeps the plain file name; a group-by choice alone does not count as filtered', async () => {
            open();
            await window.click_pfExportCsv();
            expect(anchors[0].download).toBe('profit-forensicz-2026-03-25.csv');
            expect(anchors[0].download).toMatch(/^profit-forensicz-\d{4}-\d{2}-\d{2}\.csv$/);
            groupBtn('state').click();
            await window.click_pfExportCsv();
            expect(anchors[1].download).toBe('profit-forensicz-2026-03-25.csv');
        });

        test('filter + range + flag + drill exports exactly the ledger rows, 19 columns, allowlisted flags, -filtered name, no state or lead product text', async () => {
            open();
            q('[data-pf-range="qtd"]').click();
            typeSearch('net:>-1000');
            q('.pf-rrow[data-pf-flag="feesest"]').click();
            groupBtn('state').click();
            pivotButtons().find((b) => b.textContent === 'Texas').click();
            const n = rowsShown().length;
            expect(n).toBeGreaterThan(0);
            expect(ref('count').textContent).toMatch(new RegExp('^' + n + ' of '));
            await window.click_pfExportCsv();
            const lines = csvLines(0);
            expect(lines[0]).toBe(PF.CSV_HEADER.map((h) => '"' + h + '"').join(','));
            expect(lines).toHaveLength(n + 1);
            lines.forEach((l) => expect(splitRow(l)).toHaveLength(19));
            lines.slice(1).forEach((l) => {
                const flags = splitRow(l)[17];
                flags.split(' | ').filter(Boolean).forEach((f) => expect(PF.FLAG_KEYS).toContain(f));
            });
            expect(anchors[0].download).toBe('profit-forensicz-2026-03-25-filtered.csv');
            const text = blobs[0].parts.join('');
            expect(text).not.toMatch(/Texas|New York|Ohio|shipping_|province|_hash/i);
            expect(text).not.toContain('r:'); // no group key / lead product key
        });

        test('Export and Print pause while a filter is invalid (focus goes to the search box) and run once it is fixed', async () => {
            open();
            typeSearch('ebay foo:1');
            const realOpen = window.open;
            window.open = jest.fn(() => null);
            await window.click_pfExportCsv();
            expect(blobs).toHaveLength(0);
            expect(window.executeWithButtonAction).not.toHaveBeenCalled();
            expect(ref('status-text').textContent).toBe('Fix or remove the highlighted search filter first.');
            expect(document.activeElement).toBe(document.getElementById('pfSearch'));
            window.click_pfPrintPnl();
            expect(window.open).not.toHaveBeenCalled();
            window.open = realOpen;
            typeSearch('ebay');
            await window.click_pfExportCsv();
            expect(csvLines(0)).toHaveLength(2);
            expect(anchors[0].download).toBe('profit-forensicz-2026-03-25-filtered.csv');
        });

        test('Copy summary still works while a filter is invalid (the hint says so); Export and Print stay paused', async () => {
            const realClip = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard');
            const writeText = jest.fn(() => Promise.resolve());
            Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
            const realOpen = window.open;
            window.open = jest.fn(() => null);
            try {
                open();
                rowsShown()[0].querySelector('td').click();
                expect(ref('xray').hidden).toBe(false);
                typeSearch('foo:1');
                expect(ref('qhint').textContent).toMatch(/Export and Print are paused until this is fixed; Copy summary still works\.$/);
                expect(ref('xray').hidden).toBe(false);
                q('[data-click="click_pfCopySummary"]').click();
                await Promise.resolve(); await Promise.resolve();
                expect(writeText).toHaveBeenCalledTimes(1);
                expect(writeText.mock.calls[0][0]).toMatch(/^Order #/);
                expect(ref('status-text').textContent).toBe('Copied the summary for this order.');
                await window.click_pfExportCsv();
                expect(blobs).toHaveLength(0);
                window.click_pfPrintPnl();
                expect(window.open).not.toHaveBeenCalled();
            } finally {
                window.open = realOpen;
                if (realClip) Object.defineProperty(window.navigator, 'clipboard', realClip); else delete window.navigator.clipboard;
            }
        });

        test('a click inside the 150 ms search debounce exports the NEW scope (flush first)', async () => {
            open();
            const input = document.getElementById('pfSearch');
            input.value = 'fx-1';
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
            await window.click_pfExportCsv(); // no timer advance: the text is still pending
            const expected = window.getProfitJournal().orders.filter((o) => o.orderId.toLowerCase().includes('fx-1')).length;
            expect(csvLines(0)).toHaveLength(expected + 1);
            expect(crumbText()).toContain('fx-1');
            // An invalid piece typed inside the debounce also pauses.
            input.value = 'fx-1 bogus:1';
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
            await window.click_pfExportCsv();
            expect(blobs).toHaveLength(1);
        });
    });
});

// ---------- Phase 2: label-cost save in flight while the scope changes (plan section 10, L-2) ----------
describe('Phase 2: Label cost save in flight while range, filter, group and drill change', () => {
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const ref = (name) => dlgEl().querySelector(`[data-pf-ref="${name}"]`);
    const settle = async () => { for (let i = 0; i < 15; i++) await new Promise((r) => setTimeout(r, 0)); };
    let saved;
    beforeEach(() => {
        saved = { exec: window.executeWithButtonAction, refresh: window.refreshSalesLedger, render: window.renderSalesTable, confirm: window.confirm, hub: window.updateHubStats };
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
    });
    afterEach(() => {
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        delete window.supabaseClient;
        window.executeWithButtonAction = saved.exec; window.refreshSalesLedger = saved.refresh; window.renderSalesTable = saved.render;
        window.confirm = saved.confirm; window.updateHubStats = saved.hub;
    });

    test('typed amount, message, disabled state and the open X-Ray survive; Prev/Next disable out of scope; the result lands on the right order', async () => {
        window.salesDB = [
            line({ order_id: '#LA', actual_sale_price: 60, total: 60, actual_shipping_cost: 0, cogs_at_sale: 15, sale_date: '2026-03-10', shipping_province: 'Texas', shipping_country: 'United States' }),
            line({ order_id: '#LB', actual_sale_price: 50, total: 50, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-12', shipping_province: 'Ohio', shipping_country: 'United States' }),
            line({ order_id: '#LC', Source: 'eBay', actual_sale_price: 40, total: 40, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-14' })
        ];
        seedShipStates([['#LA', 'TX'], ['#LB', 'OH'], ['#LC', null]]); // Phase 3 Batch 3: the State pivot reads the stored state
        window.__renderSalesTableForTest();
        let release;
        const gate = new Promise((r) => { release = r; });
        const pick = (r) => ({ id: r.id, order_id: r.order_id, actual_shipping_cost: r.actual_shipping_cost, postage_source: r.postage_source, isFirstRow: r.isFirstRow, transaction_type: r.transaction_type, line_item_id: r.line_item_id });
        window.supabaseClient = {
            from() {
                const q = { kind: 'select', id: null };
                const b = {
                    select() { return b; }, update() { q.kind = 'update'; return b; }, is() { return b; }, order() { return b; },
                    eq(col, val) { if (col === 'id') q.id = val; return b; },
                    then(resolve, reject) {
                        if (q.kind === 'update') return Promise.resolve({ data: [{ id: q.id }], error: null }).then(resolve, reject);
                        return gate.then(() => ({ data: window.salesDB.filter((r) => r.order_id === '#LA').map(pick), error: null })).then(resolve, reject);
                    }
                };
                return b;
            }
        };
        window.executeWithButtonAction = jest.fn(async (_id, _l, _d, cb) => cb());
        window.refreshSalesLedger = jest.fn(async () => ({ ok: true }));
        window.renderSalesTable = () => window.__renderSalesTableForTest();
        window.updateHubStats = jest.fn();
        window.confirm = jest.fn(() => true);

        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const j0 = window.getProfitJournal();
        expect(j0.orders.find((o) => o.orderId === '#LA').flags).toContain('nolabel');
        dlgEl().querySelector(`tr.pf-row[data-pf-idx="${j0.orderIndex.get('#LA')}"] td`).click();
        ref('xr-label-amount').value = '4.55';
        const pending = window.click_pfSaveLabelCost();
        await settle();
        expect(ref('xr-label-msg').textContent).toBe('Saving...');

        // View-only changes while the save waits on the network.
        dlgEl().querySelector('[data-pf-range="custom"]').click();
        document.getElementById('pfRangeFrom').value = '2026-03-01';
        document.getElementById('pfRangeTo').value = '2026-03-31';
        document.getElementById('pfRangeApplyBtn').click();
        dlgEl().querySelector('[data-pf-group="state"]').click();
        Array.from(dlgEl().querySelectorAll('.pf-pbtn')).find((b) => b.textContent === 'Ohio').click();
        const search = document.getElementById('pfSearch');
        search.value = 'ch:web';
        search.dispatchEvent(new window.Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 200));
        expect(dlgEl().querySelectorAll('tbody[data-pf-ref="rows"] tr.pf-row')).toHaveLength(1); // #LB only
        expect(ref('xray').hidden).toBe(false);
        expect(ref('xr-id').textContent).toBe('#LA');
        expect(ref('xr-prev').disabled).toBe(true);
        expect(ref('xr-next').disabled).toBe(true);
        expect(ref('xr-label-amount').value).toBe('4.55');
        expect(ref('xr-label-amount').disabled).toBe(true);
        expect(ref('xr-label-save').disabled).toBe(true);
        expect(ref('xr-label-msg').textContent).toBe('Saving...');

        release();
        await pending;
        await settle();
        expect(ref('xr-id').textContent).toBe('#LA');
        expect(ref('xr-label-msg').textContent).toMatch(/^Saved\. Label cost is now \$4\.55/);
        expect(ref('xr-label-amount').disabled).toBe(false);
        const j1 = window.getProfitJournal();
        expect(j1).not.toBe(j0);
        expect(j1.orders.find((o) => o.orderId === '#LA').flags).not.toContain('nolabel');
        // The drill on Ohio survives the refresh; counts are re-derived from the new journal.
        expect(ref('crumbs').textContent).toContain('Ohio');
        const nolabel = Number(dlgEl().querySelector('.pf-rrow[data-pf-flag="nolabel"] .pf-rcount').textContent);
        expect(nolabel).toBe(0);
    });
});

// ---------- feat/profit-numbers-fix Batch 3: fee and refunded-tax basis read from the engine ----------
// Plan docs/plans/feat-profit-numbers-fix-pass3.md ("Test plan"). Labels only: every amount below is the
// engine's own (B2) value, so the journal identities stay green and the residual stays $0.00.
describe('Batch 3: fee basis, "Actual inputs" and refunded-tax basis come from the engine', () => {
    const B3_NOTE = Object.freeze({
        actual: 'Real fee from the Shopify payment record',
        report: 'Real fee from the channel report',
        estimate: 'Estimated from the gateway rate card',
        taxExact: 'Refunded tax from the Shopify refund record',
        taxEstimated: 'Refunded tax estimated pro rata from the order total'
    });
    const B3_REJECT_TEXT = Object.freeze({ invalid: 'not a number', negative: 'below zero', conflict: 'rows disagree', 'over-cap': 'above the fee cap' });
    const rejectedNote = (key) => B3_NOTE.estimate + ' · Stored fee not used (' + B3_REJECT_TEXT[key] + ')';

    /** Rows of fixture `fxId` under a new order id; `patches[i]` is merged into row i. */
    const b3Rows = (fxId, orderId, patches) => FX[fxId]().map((r, i) => ({ ...r, order_id: orderId, ...((patches && patches[i]) || {}) }));
    const J3 = (rows) => PF.buildProfitJournal(processRows(rows));
    const entryOf = (j, o, bucket) => j.entries.filter((e) => e.orderIdx === o.idx && e.bucket === bucket);

    const REAL_TX = (fee) => [{ fee_source: 'shopify_order_tx', transaction_fees: fee }];
    const REPORT = (fee) => [{ fee_source: 'channel_report', transaction_fees: fee }];
    // FX-1 shape: price 100, discount 10, shipping 8, tax 5, label 6.50, COGS 20 (snapshot); estimate $3.29.
    const FX1_CENTS = (fees) => ({ charges: 10300, refunds: 0, taxPassthrough: -500, gross: 9800, fees: 0 - fees, postage: -650, cogs: -2000, net: 9800 - fees - 650 - 2000, residual: 0 });

    test('real fee on the carrier row: basis Actual, no feesest flag, counted as actual input, fee entry badged Actual; feeOrderCount excludes it', () => {
        const j = J3([...b3Rows('FX-1', '#B3-ACT', REAL_TX(2.75)), ...b3Rows('FX-1', '#B3-EST')]);
        const o = orderOf(j, '#B3-ACT');
        expect(o.basis).toEqual({ fees: 'Actual', postage: 'Recorded', cogs: 'Snapshot' });
        expect(o.cents).toEqual(FX1_CENTS(275));
        expect(o.flags).not.toContain('feesest');
        expect(o.actualInputs).toBe(true);
        expect(o.feeRejected).toBe('');
        expect(entryOf(j, o, 'PROCESSING_FEES')).toEqual([{ orderIdx: o.idx, lineIdx: -1, bucket: 'PROCESSING_FEES', cents: -275, basis: 'Actual', note: B3_NOTE.actual }]);
        const e = orderOf(j, '#B3-EST');
        expect(e.basis.fees).toBe('Estimated');
        expect(e.flags).toContain('feesest');
        expect(e.actualInputs).toBe(false);
        expect(entryOf(j, e, 'PROCESSING_FEES')[0]).toMatchObject({ cents: -329, basis: 'Estimated', note: B3_NOTE.estimate });
        expect(j.summary.feeOrderCount).toBe(1);
        expect(j.summary.actualInputsCount).toBe(1);
        expect(j.summary.flagCounts.feesest).toBe(1);
    });

    test('channel report fee: basis Channel report with its own fixed note', () => {
        const j = J3(b3Rows('FX-1', '#B3-REP', REPORT(2.75)));
        const o = j.orders[0];
        expect(o.basis.fees).toBe('Channel report');
        expect(o.cents).toEqual(FX1_CENTS(275));
        expect(o.flags).not.toContain('feesest');
        expect(o.actualInputs).toBe(true);
        expect(entryOf(j, o, 'PROCESSING_FEES')[0]).toMatchObject({ cents: -275, basis: 'Channel report', note: B3_NOTE.report });
        expect(j.summary.feeOrderCount).toBe(0);
    });

    test('real fee stored on a non-carrier row: the engine reports it on the carrier and the journal reads Actual', () => {
        // FX-3: Gift row 3001 (not the carrier) holds the real fee; Standard row 3002 is the carrier.
        const rows = b3Rows('FX-3', '#B3-NC', [{ fee_source: 'shopify_balance_tx', transaction_fees: 2.1 }]);
        const processed = processRows(rows);
        const carrier = processed.find((r) => r.engineParts.isCarrier);
        expect(carrier.line_item_id).toBe('3002');
        expect(carrier.engineParts.feeBasis).toBe('Actual');
        expect(processed.find((r) => r.line_item_id === '3001').engineParts.feeBasis).toBe('None');
        const j = PF.buildProfitJournal(processed);
        const o = j.orders[0];
        expect(o.basis.fees).toBe('Actual');
        // charges 80 + 6 + 4 = 90.00; tax 4.00 out; real fee 2.10; gift label 5.00; COGS 8 + 30.
        expect(o.cents).toEqual({ charges: 9000, refunds: 0, taxPassthrough: -400, gross: 8600, fees: -210, postage: -500, cogs: -3800, net: 4090, residual: 0 });
        expect(o.flags).not.toContain('feesest');
        expect(o.actualInputs).toBe(true);
        expect(entryOf(j, o, 'PROCESSING_FEES')[0]).toMatchObject({ cents: -210, basis: 'Actual', note: B3_NOTE.actual });
    });

    test('a real fee of exactly $0: Actual, no fee entry, no flag, counted as actual input', () => {
        const j = J3(b3Rows('FX-1', '#B3-ZERO', [{ fee_source: 'shopify_balance_tx', transaction_fees: 0 }]));
        const o = j.orders[0];
        expect(o.basis.fees).toBe('Actual');
        expect(o.cents).toEqual(FX1_CENTS(0));
        expect(entryOf(j, o, 'PROCESSING_FEES')).toEqual([]);
        expect(o.flags).not.toContain('feesest');
        expect(o.actualInputs).toBe(true);
        expect(j.summary.feeOrderCount).toBe(0);
    });

    test.each([
        ['over-cap', 'FX-1', REAL_TX(20), 329],
        ['negative', 'FX-1', REAL_TX(-1), 329],
        ['invalid', 'FX-1', REAL_TX('abc'), 329],
        ['conflict', 'FX-3', [{ fee_source: 'shopify_order_tx', transaction_fees: 2 }, { fee_source: 'shopify_balance_tx', transaction_fees: 2.5 }], 291]
    ])('a rejected stored fee (%s) reads Estimated, raises the flag and names the fixed reason', (reason, fxId, patches, estCents) => {
        const j = J3(b3Rows(fxId, '#B3-REJ', patches));
        const o = j.orders[0];
        expect(o.basis.fees).toBe('Estimated');
        expect(o.feeRejected).toBe(reason);
        expect(o.flags).toContain('feesest');
        expect(o.actualInputs).toBe(false);
        expect(o.cents.fees).toBe(0 - estCents);
        expect(entryOf(j, o, 'PROCESSING_FEES')[0]).toMatchObject({ cents: 0 - estCents, basis: 'Estimated', note: rejectedNote(reason) });
        expect(j.summary.feeOrderCount).toBe(1);
    });

    test('a wrong-case or markup fee_source is an estimate, and the stored text appears nowhere in the journal output', () => {
        const probe = '<i data-probe="fs">shopify_order_tx</i>';
        const j = J3([
            ...b3Rows('FX-1', '#B3-CASE', [{ fee_source: 'SHOPIFY_ORDER_TX', transaction_fees: 2.75 }]),
            ...b3Rows('FX-1', '#B3-MARK', [{ fee_source: probe, transaction_fees: 2.75 }])
        ]);
        j.orders.forEach((o) => {
            expect(o.basis.fees).toBe('Estimated');
            expect(o.feeRejected).toBe('');
            expect(o.flags).toContain('feesest');
            expect(o.cents).toEqual(FX1_CENTS(329));
            expect(entryOf(j, o, 'PROCESSING_FEES')[0]).toMatchObject({ basis: 'Estimated', note: B3_NOTE.estimate });
        });
        const out = JSON.stringify({ orders: j.orders, entries: j.entries, summary: j.summary }) + PF.buildCsv(j, null);
        expect(out).not.toContain('data-probe');
        expect(out).not.toContain('SHOPIFY_ORDER_TX');
    });

    test.each([
        ['(Actual, recorded, snapshot) counts', 'FX-1', REAL_TX(2.75), { fees: 'Actual', postage: 'Recorded', cogs: 'Snapshot' }, true],
        ['(None, recorded, snapshot) counts', 'FX-11', null, { fees: 'None', postage: 'Recorded', cogs: 'Snapshot' }, true],
        ['(Estimated, recorded, snapshot) does not count', 'FX-1', null, { fees: 'Estimated', postage: 'Recorded', cogs: 'Snapshot' }, false],
        ['(Actual, Missing postage) does not count', 'FX-9', REAL_TX(1.5), { fees: 'Actual', postage: 'Missing', cogs: 'Snapshot' }, false],
        ['(Actual, live COGS) does not count', 'FX-2a', REAL_TX(2), { fees: 'Actual', postage: 'Recorded', cogs: 'Live fallback' }, false]
    ])('"Actual inputs" truth table: %s', (_name, fxId, patches, basis, counted) => {
        const j = J3(b3Rows(fxId, '#B3-AI', patches));
        expect(j.orders[0].basis).toEqual(basis);
        expect(j.orders[0].actualInputs).toBe(counted);
        expect(j.summary.actualInputsCount).toBe(counted ? 1 : 0);
    });

    test('real-fee cents (FX-9 and FX-2a shapes) use the stored fee', () => {
        // FX-9: 60.00 sale, real fee 1.50, no label, COGS 15 -> 60 - 1.50 - 15 = 43.50.
        expect(J3(b3Rows('FX-9', '#B3-9', REAL_TX(1.5))).orders[0].cents)
            .toEqual({ charges: 6000, refunds: 0, taxPassthrough: 0, gross: 6000, fees: -150, postage: 0, cogs: -1500, net: 4350, residual: 0 });
        // FX-2a: 2 x 100.00, real fee 2.00, label 7.00, live COGS 2 x 20 -> 200 - 2 - 7 - 40 = 151.00.
        expect(J3(b3Rows('FX-2a', '#B3-2', REAL_TX(2))).orders[0].cents)
            .toEqual({ charges: 20000, refunds: 0, taxPassthrough: 0, gross: 20000, fees: -200, postage: -700, cogs: -4000, net: 15100, residual: 0 });
    });

    test('TAX_PASSTHROUGH: exact stored refunded tax -> Exact; refund with no stored value -> Estimated; no refund -> Pass-through', () => {
        // FX-7: tax 6.00, concession 30.00, captured 114.00. Exact 1.00 -> tax owed 6.00 - 1.00 = 5.00.
        const exact = J3(b3Rows('FX-7', '#B3-TX', [{ refunded_tax: 1 }]));
        const xo = exact.orders[0];
        expect(xo.taxRefundBasis).toBe('Exact');
        expect(xo.cents).toEqual({ charges: 11400, refunds: -3000, taxPassthrough: -500, gross: 7900, fees: -361, postage: -600, cogs: -2000, net: 4939, residual: 0 });
        expect(entryOf(exact, xo, 'TAX_PASSTHROUGH')).toEqual([{ orderIdx: xo.idx, lineIdx: -1, bucket: 'TAX_PASSTHROUGH', cents: -500, basis: 'Exact', note: B3_NOTE.taxExact }]);
        // Pro rata: 30 x 6 / 114 = 1.578947... -> 1.58 -> tax owed 6.00 - 1.58 = 4.42 (the plan 9.2 value, unchanged).
        const est = J3(b3Rows('FX-7', '#B3-TE'));
        const eo = est.orders[0];
        expect(eo.taxRefundBasis).toBe('Estimated');
        expect(eo.cents).toEqual({ charges: 11400, refunds: -3000, taxPassthrough: -442, gross: 7958, fees: -361, postage: -600, cogs: -2000, net: 4997, residual: 0 });
        expect(entryOf(est, eo, 'TAX_PASSTHROUGH')[0]).toMatchObject({ cents: -442, basis: 'Estimated', note: B3_NOTE.taxEstimated });
        // No refund: the plain pass-through line, unchanged.
        const pass = J3(b3Rows('FX-1', '#B3-TP'));
        const po = pass.orders[0];
        expect(po.taxRefundBasis).toBe('None');
        expect(entryOf(pass, po, 'TAX_PASSTHROUGH')[0]).toMatchObject({ cents: -500, basis: 'Pass-through', note: '' });
    });

    test('identities hold for every Batch 3 fixture: entries add up to the engine net, residual $0.00', () => {
        const sets = [
            b3Rows('FX-1', '#B3-I1', REAL_TX(2.75)), b3Rows('FX-1', '#B3-I2', REPORT(2.75)),
            b3Rows('FX-3', '#B3-I3', [{ fee_source: 'shopify_balance_tx', transaction_fees: 2.1 }]),
            b3Rows('FX-1', '#B3-I4', [{ fee_source: 'shopify_balance_tx', transaction_fees: 0 }]),
            b3Rows('FX-1', '#B3-I5', REAL_TX(20)), b3Rows('FX-1', '#B3-I6', REAL_TX(-1)), b3Rows('FX-1', '#B3-I7', REAL_TX('abc')),
            b3Rows('FX-3', '#B3-I8', [{ fee_source: 'shopify_order_tx', transaction_fees: 2 }, { fee_source: 'shopify_balance_tx', transaction_fees: 2.5 }]),
            b3Rows('FX-1', '#B3-I9', [{ fee_source: 'SHOPIFY_ORDER_TX', transaction_fees: 2.75 }]),
            b3Rows('FX-9', '#B3-IA', REAL_TX(1.5)), b3Rows('FX-2a', '#B3-IB', REAL_TX(2)),
            b3Rows('FX-7', '#B3-IC', [{ refunded_tax: 1 }]), b3Rows('FX-7', '#B3-ID')
        ];
        sets.forEach((rows) => {
            const processed = processRows(rows);
            const j = PF.buildProfitJournal(processed);
            const o = j.orders[0];
            expect(sumEntries(j, 0)).toBe(engineNetCents(processed));
            expect(o.cents.residual).toBe(0);
            expect(o.cents.gross).toBe(o.cents.charges + o.cents.refunds + o.cents.taxPassthrough);
            expect(o.cents.net).toBe(o.cents.gross + o.cents.fees + o.cents.postage + o.cents.cogs);
            expect(o.cents.fees).toBe(bucketSum(j, 0, 'PROCESSING_FEES'));
            expect(['Actual', 'Channel report', 'Estimated', 'None']).toContain(o.basis.fees);
            expect(['', 'invalid', 'negative', 'conflict', 'over-cap']).toContain(o.feeRejected);
            expect(['Exact', 'Estimated', 'None']).toContain(o.taxRefundBasis);
        });
    });

    test('CSV fee_basis carries Actual / Channel report / Estimated / None; the header is unchanged', () => {
        const j = J3([
            ...b3Rows('FX-1', '#B3-C1', REAL_TX(2.75)), ...b3Rows('FX-1', '#B3-C2', REPORT(2.75)),
            ...b3Rows('FX-1', '#B3-C3'), ...b3Rows('FX-11', '#B3-C4')
        ]);
        const lines = PF.buildCsv(j, null).split('\r\n');
        expect(lines[0]).toBe(PF.CSV_HEADER.map(PF.csvCell).join(','));
        expect([...PF.CSV_HEADER]).toEqual(['order_id', 'date', 'channel', 'types', 'units_kept', 'charges', 'refunds', 'tax_passthrough', 'gross_ex_tax', 'fees', 'fee_basis', 'postage', 'postage_basis', 'cogs', 'cogs_basis', 'net', 'residual', 'flags', 'postage_source']);
        const col = PF.CSV_HEADER.indexOf('fee_basis');
        const basisOf = (id) => lines.find((l) => l.startsWith('"' + id + '"')).split(',')[col];
        expect(basisOf('#B3-C1')).toBe('"Actual"');
        expect(basisOf('#B3-C2')).toBe('"Channel report"');
        expect(basisOf('#B3-C3')).toBe('"Estimated"');
        expect(basisOf('#B3-C4')).toBe('"None"');
    });

    test('X-Ray badges: data-pf-basis actual / report / estimated on the fee line; Exact on the tax line; no fee line for a $0 real fee', () => {
        jest.useFakeTimers();
        window.localStorage.clear();
        window.processedSalesDB = processRows([
            ...b3Rows('FX-1', '#B3-XA', REAL_TX(2.75)), ...b3Rows('FX-1', '#B3-XR', REPORT(2.75)), ...b3Rows('FX-1', '#B3-XE'),
            ...b3Rows('FX-1', '#B3-XZ', [{ fee_source: 'shopify_balance_tx', transaction_fees: 0 }]),
            ...b3Rows('FX-7', '#B3-XT', [{ refunded_tax: 1 }]), ...b3Rows('FX-7', '#B3-XU')
        ]);
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const dlg = document.getElementById('profitForensiczModal');
        const openOrder = (id) => {
            const rowEl = Array.from(dlg.querySelectorAll('tbody[data-pf-ref="rows"] tr.pf-row')).find((r) => r.querySelector('th').textContent === id);
            expect(rowEl).toBeDefined();
            window.click_pfOpenXray(rowEl);
            expect(dlg.querySelector('[data-pf-ref="xr-id"]').textContent).toBe(id);
            return Array.from(dlg.querySelectorAll('[data-pf-ref="xr-entries"] li'));
        };
        const lineFor = (lis, label) => lis.filter((li) => li.querySelector('.label').textContent === label);
        try {
            [['#B3-XA', 'Actual', 'actual', B3_NOTE.actual], ['#B3-XR', 'Channel report', 'report', B3_NOTE.report], ['#B3-XE', 'Estimated', 'estimated', B3_NOTE.estimate]]
                .forEach(([id, text, attr, note]) => {
                    const fee = lineFor(openOrder(id), 'Processing fees');
                    expect(fee).toHaveLength(1);
                    const badge = fee[0].querySelector('.pf-badge');
                    expect(badge).not.toBeNull();
                    expect(badge.textContent).toBe(text);
                    expect(badge.getAttribute('data-pf-basis')).toBe(attr);
                    expect(fee[0].title).toBe(note);
                });
            expect(lineFor(openOrder('#B3-XZ'), 'Processing fees')).toHaveLength(0);
            const exactTax = lineFor(openOrder('#B3-XT'), 'Sales tax owed (pass-through)');
            expect(exactTax).toHaveLength(1);
            expect(exactTax[0].querySelector('.pf-badge').textContent).toBe('Exact');
            expect(exactTax[0].querySelector('.pf-badge').getAttribute('data-pf-basis')).toBe('actual');
            expect(exactTax[0].title).toBe(B3_NOTE.taxExact);
            const estTax = lineFor(openOrder('#B3-XU'), 'Sales tax owed (pass-through)');
            expect(estTax[0].querySelector('.pf-badge').textContent).toBe('Estimated');
            expect(estTax[0].querySelector('.pf-badge').getAttribute('data-pf-basis')).toBe('estimated');
            expect(estTax[0].title).toBe(B3_NOTE.taxEstimated);
            // No badge anywhere carries an unmapped basis.
            dlg.querySelectorAll('.pf-badge').forEach((b) => expect(b.getAttribute('data-pf-basis')).not.toBe('none'));
        } finally {
            dlg.close();
            jest.useRealTimers();
        }
    });

    test('static: BASIS_ATTR maps the three new values (None stays unmapped); index.html styles the actual and report badges', () => {
        const start = MODULE_SRC.indexOf('const BASIS_ATTR = Object.freeze({');
        expect(start).toBeGreaterThan(-1);
        const block = MODULE_SRC.slice(start, MODULE_SRC.indexOf('});', start));
        expect(block).toMatch(/'Actual'\s*:\s*'actual'/);
        expect(block).toMatch(/'Channel report'\s*:\s*'report'/);
        expect(block).toMatch(/'Exact'\s*:\s*'actual'/);
        expect(block).not.toMatch(/'None'\s*:/);
        // Existing mappings stay.
        expect(block).toMatch(/'Estimated'\s*:\s*'estimated'/);
        expect(block).toMatch(/'Pass-through'\s*:\s*'passthrough'/);
        expect(INDEX_HTML).toContain('.pf-badge[data-pf-basis="actual"]');
        expect(INDEX_HTML).toContain('.pf-badge[data-pf-basis="report"]');
    });

    test('static: the journal never infers the fee basis or the feesest flag from the fee amount', () => {
        const code = MODULE_SRC.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
        expect(code).not.toMatch(/order\.basis\.fees\s*=\s*fee\s*!==\s*0/);
        expect(code).not.toMatch(/if \(fee !== 0\) order\.flags\.push\('feesest'\)/);
        expect(code).not.toMatch(/order\.basis\.fees === 'None' && order\.basis\.postage/);
        expect(code).not.toMatch(/push\(-1, 'PROCESSING_FEES', fees, 'Estimated'/);
        expect(code).toMatch(/\.feeBasis\b/);
        expect(code).toMatch(/\.taxRefundBasis\b/);
    });
});

// =====================================================================================
// PROFIT FORENSICZ Phase 3 Batch 3 (plan docs/plans/feat-profit-forensicz-phase-3-pass3.md): stored ship-to state,
// typed state filter and the TAX BY STATE panel. States are seeded only through the engine's own
// applySalesOrderShipStatesResult (seedShipStates); the file-level beforeEach resets the store and stubs the read.
// =====================================================================================
const TAX_TEXT_T = Object.freeze({
    loading: 'Loading ship-to states...',
    updating: 'Updating tax by state...',
    error: 'Ship-to states could not be loaded, so tax cannot be split by state right now.',
    journal: 'Tax by state is unavailable until the profit journal loads.',
    mismatch: 'Tax by state could not be reconciled with the sales tax total, so it is hidden.',
    empty: 'No tax recorded for this range.'
});
const flushPromises = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
/** Source text of one module-level function (4-space indented `function name(` up to its closing brace). */
function moduleFnSrc(name) {
    const start = MODULE_SRC.indexOf('    function ' + name + '(');
    if (start === -1) return '';
    const end = MODULE_SRC.indexOf('\n    }', start);
    return MODULE_SRC.slice(start, end + 6);
}

describe('Phase 3 Batch 3: journal cache and database parity of the typed state lookup', () => {
    test('getJournal is rebuilt when the ship-to state store changes (content or status), and only then; money never moves', () => {
        window.salesDB = rawRows(GLOBAL_IDS);
        window.__renderSalesTableForTest();
        const a = window.getProfitJournal();
        expect(window.getProfitJournal()).toBe(a);
        // unloaded -> error (status only)
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        const b = window.getProfitJournal();
        expect(b).not.toBe(a);
        expect(window.getProfitJournal()).toBe(b);
        // error -> ok
        seedShipStates([['#FX-1', 'TX']]);
        const c = window.getProfitJournal();
        expect(c).not.toBe(b);
        expect(orderOf(c, '#FX-1').stateKey).toBe('TX');
        // an identical reload is not a change
        seedShipStates([['#FX-1', 'TX']]);
        expect(window.getProfitJournal()).toBe(c);
        // a content change
        seedShipStates([['#FX-1', 'OH']]);
        const d = window.getProfitJournal();
        expect(d).not.toBe(c);
        expect(orderOf(d, '#FX-1').stateKey).toBe('OH');
        // a failed read after a good one keeps the map: no rebuild
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('later failure') });
        expect(window.getProfitJournal()).toBe(d);
        // Every rebuild has identical money.
        [b, c, d].forEach((j) => {
            expect(JSON.stringify(j.summary)).toBe(JSON.stringify(a.summary));
            expect(JSON.stringify(j.entries)).toBe(JSON.stringify(a.entries));
        });
    });

    test('the typed-text lookup equals the database routine key list key for key (115 keys, 56 codes)', () => {
        const sql = read('supabase/migrations/20261228180000_sales_orders_ship_state.sql');
        const fnBody = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.us_state_code'), sql.indexOf('$pf3b3_fn$;'));
        const values = fnBody.slice(fnBody.indexOf('(VALUES'), fnBody.indexOf(') AS k(lookup_key, code)'));
        const dbPairs = [...values.matchAll(/\('([^']*)', '([A-Z]{2})'\)/g)].map((m) => [m[1], m[2]]);
        const mod = PF.stateLookupEntries();
        const pairKey = (p) => p[0] + '=' + p[1];
        expect(dbPairs).toHaveLength(115);
        expect(mod).toHaveLength(115);
        expect(new Set(dbPairs.map((p) => p[0])).size).toBe(115);
        expect(new Set(dbPairs.map(pairKey))).toEqual(new Set(mod.map(pairKey)));
        const codes = (list) => [...new Set(list.map((p) => p[1]))].sort();
        expect(codes(dbPairs)).toEqual(codes(mod));
        expect(codes(mod)).toHaveLength(56);
    });
});

describe('Phase 3 Batch 3: tax by state arithmetic (PF.taxByState)', () => {
    const NAME = new Map([['TX', 'Texas'], ['NY', 'New York'], ['OH', 'Ohio'], ['CA', 'California'], ['AZ', 'Arizona'], ['unknown', 'Unknown']]);
    function fixtureJournal() {
        seedShipStates([['#FX-1', 'TX'], ['#FX-7', 'TX'], ['#FX-3', 'NY'], ['#FX-GT', 'OH'], ['#FX-8', 'CA'], ['#FX-9', 'AZ'], ['#FX-2a', null], ['#FX-10', 'ZZ']]);
        const rows = rawRows(GLOBAL_IDS.concat(['FX-RES']));
        // A Gift that carries sales tax (tax on a cost-only order) and a large-tax order with no stored state.
        rows.push(line({ order_id: '#FX-GT', transaction_type: 'Gift', actual_sale_price: 25, discount_amount: 25, taxes: 2, total: 2, cogs_at_sale: 5, sale_date: '2026-03-03' }));
        rows.push(line({ order_id: '#FX-UT', actual_sale_price: 50, taxes: 20, total: 70, sale_date: '2026-03-04' }));
        return J(rows);
    }

    test('per state: orders, charged, refunded and net from the journal; net descending, ties by code, Unknown last; footer = pass-through', () => {
        const j = fixtureJournal();
        const all = j.orders.map((o) => o.idx);
        const out = PF.taxByState(j, all);
        // Independent expectation from the journal's own bucket entries.
        const want = new Map();
        j.orders.forEach((o) => {
            const g = want.get(o.stateKey) || { orders: 0, charged: 0, net: 0 };
            g.orders += 1;
            g.charged += bucketSum(j, o.idx, 'TAX_COLLECTED');
            g.net += 0 - bucketSum(j, o.idx, 'TAX_PASSTHROUGH');
            want.set(o.stateKey, g);
        });
        expect(out.rows.map((r) => r.key).sort()).toEqual([...want.keys()].sort());
        out.rows.forEach((r) => {
            const w = want.get(r.key);
            expect(r.orders).toBe(w.orders);
            expect(r.charged).toBe(w.charged);
            expect(r.net).toBe(w.net);
            expect(r.refunded).toBe(r.charged - r.net);
            expect(r.label).toBe(NAME.get(r.key));
        });
        expect(out.rows[out.rows.length - 1].key).toBe('unknown');
        const coded = out.rows.slice(0, -1);
        for (let i = 1; i < coded.length; i++) {
            const a = coded[i - 1]; const b = coded[i];
            expect(a.net > b.net || (a.net === b.net && a.key < b.key)).toBe(true);
        }
        expect(coded.findIndex((r) => r.key === 'AZ')).toBeLessThan(coded.findIndex((r) => r.key === 'CA')); // a tie at $0.00
        expect(out.rows[out.rows.length - 1].net).toBeGreaterThan(coded[0].net); // Unknown is last even when it is largest
        const s = PF.summarizeOrders(j.orders, all);
        expect(out.totals.net).toBe(0 - s.cents.taxPassthrough);
        expect(out.totals.charged).toBe(s.taxCollectedCents);
        expect(out.totals.refunded).toBe(out.totals.charged - out.totals.net);
        expect(out.totals.orders).toBe(all.length);
        // The fixtures include a partial tax refund and a Gift with tax; ZZ and null stored states are Unknown.
        expect(j.orders.some((o) => { const r = o.taxCollectedCents + o.cents.taxPassthrough; return r > 0 && r < o.taxCollectedCents; })).toBe(true);
        const gt = orderOf(j, '#FX-GT');
        expect(gt.taxCollectedCents).toBeGreaterThan(0);
        expect(out.rows.find((r) => r.key === 'OH').charged).toBe(gt.taxCollectedCents);
        expect(orderOf(j, '#FX-10').stateKey).toBe('unknown');
        expect(orderOf(j, '#FX-2a').stateKey).toBe('unknown');
    });

    test('an empty scope gives no rows and zero totals; the accumulator is a Map', () => {
        const j = fixtureJournal();
        const out = PF.taxByState(j, []);
        expect(out.rows).toEqual([]);
        expect(out.totals).toMatchObject({ orders: 0, charged: 0, refunded: 0, net: 0 });
        const src = moduleFnSrc('taxByState');
        expect(src).toMatch(/new Map\(\)/);
        expect(src).not.toMatch(/innerHTML|\[o\.stateKey\]/);
    });

    test('property: 300 seeded orders and 200 random scopes (range, search, flag, drill): footer equals the sales tax pass-through to the cent', () => {
        const j = journalP2(20261224, 300);
        const rand = mulberry32(31337);
        const pick = (a) => a[Math.floor(rand() * a.length)];
        const ranges = ['all', 'ytd', 'd90', 'd30', 'qtd', 'lq', 'custom'];
        const words = ['', 'net:<0', 'tax:>0', 'ch:web', 'ch:ebay', 'state:tx', 'state:unknown', 'type:gift', 's2', 'month:2026-03'];
        let nonEmpty = 0; let drilled = 0;
        for (let n = 0; n < 200; n++) {
            const dim = pick(PF.GROUP_KEYS);
            const spec = { range: pick(ranges), from: 20260101, to: 20260331, q: pick(words), flag: rand() < 0.4 ? pick(PF.FLAG_KEYS) : null, dim };
            if (dim !== 'none' && rand() < 0.5) {
                const pre = PF.resolveScope(j.orders, spec, P2_NOW);
                const gs = PF.groupOrders(j.orders, pre.groupSource, dim).filter((g) => !g.fold);
                if (gs.length) spec.gsel = { dim, key: pick(gs).key, label: 'x' };
            }
            const r = PF.resolveScope(j.orders, spec, P2_NOW);
            if (r.drill) drilled++;
            const out = PF.taxByState(j, r.scope);
            const s = PF.summarizeOrders(j.orders, r.scope);
            expect(out.totals.net).toBe(0 - s.cents.taxPassthrough);
            expect(out.totals.charged).toBe(s.taxCollectedCents);
            expect(out.totals.orders).toBe(r.scope.length);
            ['orders', 'charged', 'refunded', 'net'].forEach((k) => expect(out.rows.reduce((a, x) => a + x[k], 0)).toBe(out.totals[k]));
            expect(new Set(out.rows.map((x) => x.key)).size).toBe(out.rows.length);
            out.rows.forEach((x, i) => {
                expect(x.refunded).toBe(x.charged - x.net);
                if (x.key === 'unknown') expect(i).toBe(out.rows.length - 1);
            });
            if (r.scope.length) nonEmpty++;
        }
        expect(nonEmpty).toBeGreaterThan(40);
        expect(drilled).toBeGreaterThan(20);
    });
});

describe('Phase 3 Batch 3: panel decision (PF.taxPanelView)', () => {
    const rows = [
        { key: 'TX', label: 'Texas', orders: 2, charged: 500, refunded: 100, net: 400 },
        { key: 'unknown', label: 'Unknown', orders: 1, charged: 200, refunded: 0, net: 200 }
    ];
    const res = { rows, totals: { orders: 3, charged: 700, refunded: 100, net: 600 } };
    const V = (storeStatus, result, expectedNetCents) => PF.taxPanelView({ storeStatus, result, expectedNetCents });
    const FIXED = new Set(Object.values(TAX_TEXT_T));

    test('loading, error (with retry), mismatch (no figures, no retry), empty and success; every text is a fixed constant', () => {
        expect(V('unloaded', res, 600)).toMatchObject({ kind: 'loading', text: TAX_TEXT_T.loading, retry: false });
        expect(V('error', res, 600)).toMatchObject({ kind: 'error', text: TAX_TEXT_T.error, retry: true });
        expect(V(undefined, res, 600)).toMatchObject({ kind: 'error', retry: true });
        expect(V('ok', null, 600)).toMatchObject({ kind: 'error', text: TAX_TEXT_T.error, retry: true });
        const mm = V('ok', res, 601);
        expect(mm).toMatchObject({ kind: 'mismatch', text: TAX_TEXT_T.mismatch, retry: false });
        expect(mm.rows).toBeUndefined();
        expect(mm.totals).toBeUndefined();
        expect(V('ok', { rows: [], totals: { orders: 0, charged: 0, refunded: 0, net: 0 } }, 0)).toMatchObject({ kind: 'empty', text: TAX_TEXT_T.empty, retry: false });
        const zero = { rows: [{ key: 'TX', label: 'Texas', orders: 4, charged: 0, refunded: 0, net: 0 }], totals: { orders: 4, charged: 0, refunded: 0, net: 0 } };
        expect(V('ok', zero, 0)).toMatchObject({ kind: 'empty', text: TAX_TEXT_T.empty });
        const ok = V('ok', res, 600);
        expect(ok.kind).toBe('success');
        expect(ok.rows).toBe(rows);
        expect(ok.totals).toEqual(res.totals);
        // Hostile labels never reach any text.
        const hostile = { rows: [{ key: 'TX', label: '<img src=x onerror=alert(1)>', orders: 1, charged: 5, refunded: 0, net: 5 }], totals: { orders: 1, charged: 5, refunded: 0, net: 5 } };
        [V('ok', hostile, 6), V('error', hostile, 5), V('unloaded', hostile, 5)].forEach((v) => {
            expect(FIXED.has(v.text)).toBe(true);
            expect(v.text).not.toContain('<img');
        });
    });
});

describe('Phase 3 Batch 3: TAX BY STATE panel (dialog, four states, zero-refresh, state read)', () => {
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const q = (sel) => dlgEl().querySelector(sel);
    const qa = (sel) => Array.from(dlgEl().querySelectorAll(sel));
    const ref = (name) => q(`[data-pf-ref="${name}"]`);
    const rowsShown = () => qa('tbody[data-pf-ref="rows"] tr.pf-row');
    const typeSearch = (value) => {
        const input = document.getElementById('pfSearch');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        jest.advanceTimersByTime(160);
    };
    const keydown = (target, key) => {
        const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(ev);
        return ev;
    };
    const open = () => window.openProfitForensicz({ lens: 'net', trigger: document.body });
    const openBtn = () => document.getElementById('pfTaxOpenBtn');
    const closeBtn = () => document.getElementById('pfTaxCloseBtn');
    const groupBtn = (dim) => q(`[data-pf-group="${dim}"]`);
    const pivotButtons = () => qa('tbody[data-pf-ref="pivot-rows"] .pf-pbtn');
    const taxRows = () => qa('tbody[data-pf-ref="tax-rows"] tr');
    const taxLabels = () => taxRows().map((tr) => tr.querySelector('th').textContent);
    const taxFoot = (k) => q(`[data-pf-ttotal="${k}"]`).textContent;
    const walkTaxText = () => q('.pf-wrow[data-pf-focus="tax"] .pf-wamt').textContent;
    const ledgerTaxText = () => q('[data-pf-total="tax"]').textContent;
    const showsTable = () => !ref('tax-panel').hidden && !ref('tax-wrap').hidden && ref('tax-msg').hidden;
    /** Panel footer equals the Penny walk Sales tax row and the ledger footer Tax as absolute cents (those carry a minus sign). */
    const expectTiesOut = () => {
        const net = centsOf(taxFoot('net'));
        expect(net).toBe(Math.abs(centsOf(walkTaxText())));
        expect(net).toBe(Math.abs(centsOf(ledgerTaxText())));
        if (net > 0) {
            expect(walkTaxText().charAt(0)).toBe('−');
            expect(ledgerTaxText().charAt(0)).toBe('−');
            expect(taxFoot('net').charAt(0)).toBe('$');
        }
        expect(Number(taxFoot('orders'))).toBe(rowsShown().length);
        const col = (i) => taxRows().reduce((a, tr) => {
            const t = tr.querySelectorAll('td')[i].textContent;
            return a + (i === 0 ? Number(t) : centsOf(t));
        }, 0);
        expect(col(0)).toBe(Number(taxFoot('orders')));
        expect(col(1)).toBe(centsOf(taxFoot('charged')));
        expect(col(2)).toBe(centsOf(taxFoot('refunded')));
        expect(col(3)).toBe(net);
        taxRows().forEach((tr) => {
            const tds = tr.querySelectorAll('td');
            expect(centsOf(tds[2].textContent)).toBe(centsOf(tds[1].textContent) - centsOf(tds[3].textContent));
        });
    };
    const deferredReader = () => {
        const box = { release: null };
        box.fn = jest.fn(() => new Promise((r) => { box.release = r; }));
        return box;
    };

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 2, 25, 12, 0, 0));
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        seedShipStates(P2_STATES);
        window.salesDB = p2Rows();
        window.__renderSalesTableForTest();
    });
    afterEach(() => {
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        delete window.supabaseClient;
    });

    test('closed by default; the Tax by state button toggles the panel through the real delegator and moves focus', () => {
        open();
        expect(ref('tax-panel').hidden).toBe(true);
        expect(openBtn().getAttribute('aria-expanded')).toBe('false');
        expect(openBtn().getAttribute('aria-controls')).toBe('pfTaxPanel');
        expect(openBtn().textContent).toBe('Tax by state');
        openBtn().click();
        expect(ref('tax-panel').hidden).toBe(false);
        expect(openBtn().getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(document.getElementById('pfTaxTitle'));
        openBtn().click();
        expect(ref('tax-panel').hidden).toBe(true);
        expect(openBtn().getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(openBtn());
    });

    test('success: one row per state, Unknown last, footer "All states" ties out to the Penny walk and the ledger (absolute cents)', () => {
        open();
        openBtn().click();
        expect(showsTable()).toBe(true);
        expect(ref('tax-retry-wrap').hidden).toBe(true);
        const labels = taxLabels();
        expect(labels).toEqual(expect.arrayContaining(['Texas', 'New York', 'Ohio', 'Unknown']));
        expect(labels[labels.length - 1]).toBe('Unknown');
        expect(new Set(labels).size).toBe(labels.length);
        expect(q('[data-pf-ref="tax-table"] tfoot th').textContent).toBe('All states');
        expectTiesOut();
        expect(centsOf(taxFoot('net'))).toBe(0 - window.getProfitJournal().summary.cents.taxPassthrough);
        expect(ref('tax-note').textContent).toContain('minus sign');
        taxRows().forEach((tr) => {
            const h = tr.querySelector('th');
            expect(h.getAttribute('data-pf-tax-state')).toBe('true');
            expect(Array.from(h.attributes).map((a) => a.name).sort()).toEqual(['data-pf-tax-state', 'scope']);
        });
    });

    test('zero-refresh: a range, a search, a flag and a pivot drill each repaint the open panel, which keeps tying out', () => {
        open();
        openBtn().click();
        const before = taxFoot('net');
        q('[data-pf-range="d30"]').click();
        expect(showsTable()).toBe(true);
        expectTiesOut();
        expect(taxFoot('net')).not.toBe(before);
        q('[data-pf-range="all"]').click();
        expect(taxFoot('net')).toBe(before);
        typeSearch('fx-1');
        expect(showsTable()).toBe(true);
        expectTiesOut();
        typeSearch('');
        q('.pf-rrow[data-pf-flag="feesest"]').click();
        expect(showsTable()).toBe(true);
        expectTiesOut();
        q('.pf-rrow[data-pf-flag="feesest"]').click();
        groupBtn('state').click();
        pivotButtons().find((b) => b.textContent === 'Ohio').click();
        expect(taxLabels()).toEqual(['Ohio']);
        expectTiesOut();
        q('[data-click="click_pfClearAll"]').click();
        expect(ref('tax-panel').hidden).toBe(false);
        expect(taxFoot('net')).toBe(before);
    });

    test('empty: a scope with no orders, or only untaxed orders, shows "No tax recorded for this range." and no table', () => {
        open();
        openBtn().click();
        typeSearch('order:no-such-order');
        expect(ref('tax-msg').hidden).toBe(false);
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.empty);
        expect(ref('tax-wrap').hidden).toBe(true);
        expect(ref('tax-retry-wrap').hidden).toBe(true);
        typeSearch('ch:ebay');
        expect(rowsShown()).toHaveLength(1);
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.empty);
        typeSearch('');
        expect(showsTable()).toBe(true);
    });

    test('error: a failed state read shows the error text, Try again (in .pf-actions) and Close; Try again reads once and repaints without reopening', async () => {
        window.__resetSalesOrderShipStatesForTest();
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        open();
        openBtn().click();
        await flushPromises();
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.error);
        expect(ref('tax-wrap').hidden).toBe(true);
        expect(ref('tax-retry-wrap').hidden).toBe(false);
        expect(ref('tax-retry').parentElement.classList.contains('pf-actions')).toBe(true);
        expect(ref('tax-retry').textContent).toBe('Try again');
        expect(rowsShown().length).toBeGreaterThan(0); // the profit numbers never depend on the states
        closeBtn().click();
        expect(ref('tax-panel').hidden).toBe(true);
        expect(document.activeElement).toBe(openBtn());
        openBtn().click();
        await flushPromises();
        const reader = deferredReader();
        window.refreshSalesOrderShipStates = reader.fn;
        ref('tax-retry').click();
        expect(reader.fn).toHaveBeenCalledTimes(1);
        expect(ref('tax-retry').disabled).toBe(true);
        ref('tax-retry').click();
        window.click_pfRetry();
        expect(reader.fn).toHaveBeenCalledTimes(1);
        seedShipStates(P2_STATES);
        reader.release({ ok: true, changed: true });
        await flushPromises();
        expect(showsTable()).toBe(true);
        expect(ref('tax-retry').disabled).toBe(false);
        expectTiesOut();
    });

    test('Try again keeps keyboard focus in the panel: focus moves to the TAX BY STATE heading before the button is disabled, and stays there', async () => {
        window.__resetSalesOrderShipStatesForTest();
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        open();
        openBtn().click();
        await flushPromises();
        expect(ref('tax-retry-wrap').hidden).toBe(false);
        const reader = deferredReader();
        window.refreshSalesOrderShipStates = reader.fn;
        ref('tax-retry').focus();
        expect(document.activeElement).toBe(ref('tax-retry'));
        ref('tax-retry').click(); // through the real delegator
        expect(reader.fn).toHaveBeenCalledTimes(1);
        expect(ref('tax-retry').disabled).toBe(true);
        expect(document.activeElement.id).toBe('pfTaxTitle');
        seedShipStates(P2_STATES);
        reader.release({ ok: true, changed: true });
        await flushPromises();
        expect(showsTable()).toBe(true);
        expect(ref('tax-retry-wrap').hidden).toBe(true);
        expect(document.activeElement.id).toBe('pfTaxTitle');
        // Focus anywhere else is left alone by the shared Retry.
        const search = document.getElementById('pfSearch');
        search.focus();
        window.click_pfRetry();
        expect(document.activeElement).toBe(search);
    });

    test('loading: an unloaded store shows Loading in the panel and the State pivot; an empty good read leaves Loading by itself', async () => {
        window.__resetSalesOrderShipStatesForTest();
        const reader = deferredReader();
        window.refreshSalesOrderShipStates = reader.fn;
        open();
        expect(reader.fn).toHaveBeenCalledTimes(1);
        openBtn().click();
        groupBtn('state').click();
        expect(reader.fn).toHaveBeenCalledTimes(1); // one shared read in flight
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.loading);
        expect(ref('tax-wrap').hidden).toBe(true);
        expect(ref('tax-retry-wrap').hidden).toBe(true);
        expect(ref('pivot-msg').textContent).toBe('Loading ship-to states...');
        expect(ref('pivot-wrap').hidden).toBe(true);
        window.applySalesOrderShipStatesResult({ data: [], error: null });
        reader.release({ ok: true, changed: true });
        await flushPromises();
        expect(showsTable()).toBe(true);
        expect(taxLabels()).toEqual(['Unknown']);
        expectTiesOut();
        expect(ref('pivot-wrap').hidden).toBe(false);
        expect(pivotButtons().map((b) => b.textContent)).toEqual(['Unknown']);
    });

    test('an open panel never keeps old figures beside a deferred rebuild ("Updating...") or a failed journal (Try again)', () => {
        open();
        openBtn().click();
        expect(showsTable()).toBe(true);
        const big = [];
        for (let i = 0; i < 2100; i++) big.push(line({ order_id: '#BIG' + i, actual_sale_price: 10, taxes: 1, total: 11, sale_date: '2026-03-01' }));
        window.processedSalesDB = processRows(big);
        window.dispatchEvent(new window.Event('neogleamz:processed-sales'));
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.updating);
        expect(ref('tax-wrap').hidden).toBe(true);
        expect(ref('tax-retry-wrap').hidden).toBe(true);
        jest.advanceTimersByTime(40);
        expect(showsTable()).toBe(true);
        expect(taxLabels()).toEqual(['Unknown']);
        expect(centsOf(taxFoot('net'))).toBe(2100 * 100);
        // The journal fails to build while the panel is open.
        window.processedSalesDB = [{ get order_id() { throw new Error('boom'); } }];
        window.dispatchEvent(new window.Event('neogleamz:processed-sales'));
        expect(ref('tax-panel').hidden).toBe(false);
        expect(ref('tax-wrap').hidden).toBe(true);
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.journal);
        expect(ref('tax-retry-wrap').hidden).toBe(false);
        expect(ref('tax-rows').children).toHaveLength(0);
        closeBtn().click(); // Close is the way back even without a journal
        expect(ref('tax-panel').hidden).toBe(true);
    });

    test('a fault inside the tax accumulation shows the Error text with Try again and logs it; the rest of the dialog still renders', () => {
        open();
        openBtn().click();
        expect(showsTable()).toBe(true);
        const j = window.getProfitJournal();
        Object.defineProperty(j.orders[0], 'stateKey', { configurable: true, get() { throw new Error('tax boom'); } });
        window.sysLog.mockClear();
        q('[data-pf-range="ytd"]').click();
        expect(ref('tax-wrap').hidden).toBe(true);
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.error);
        expect(ref('tax-retry-wrap').hidden).toBe(false);
        expect(window.sysLog).toHaveBeenCalledWith(expect.stringContaining('tax by state failed: tax boom'), true, null, true);
        expect(rowsShown().length).toBeGreaterThan(0);
        delete j.orders[0].stateKey;
    });

    test('group by State with a failed store shows the pivot message, not a pivot; other groupings are unaffected', () => {
        window.__resetSalesOrderShipStatesForTest();
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        open();
        groupBtn('state').click();
        expect(ref('pivot-msg').hidden).toBe(false);
        expect(ref('pivot-msg').textContent).toBe('Ship-to states did not load. Pick State again to try again.');
        expect(ref('pivot-wrap').hidden).toBe(true);
        groupBtn('channel').click();
        expect(ref('pivot-wrap').hidden).toBe(false);
    });

    test.each(['unloaded', 'error'])('a typed state: filter is not applied while the store is %s (hint, paused output, unfiltered count, memo untouched)', async (status) => {
        window.__resetSalesOrderShipStatesForTest();
        if (status === 'error') window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        const realOpen = window.open;
        const realExec = window.executeWithButtonAction;
        window.open = jest.fn(() => null);
        window.executeWithButtonAction = jest.fn(async () => {});
        try {
            open();
            const all = rowsShown().length;
            for (const s of ['state:tx', 'state:unknown', 'state:other']) {
                typeSearch(s);
                expect(ref('qhint').hidden).toBe(false);
                expect(ref('qhint').textContent).toBe(`Not applied: ${s} (ship-to states are not loaded yet). Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works.`);
                expect(rowsShown()).toHaveLength(all);
                expect(ref('count').textContent).toContain(`${all} of ${all} orders`);
                window.click_pfPrintPnl();
                expect(window.open).not.toHaveBeenCalled();
                await window.click_pfExportCsv();
                expect(window.executeWithButtonAction).not.toHaveBeenCalled();
                expect(ref('status-text').textContent).toBe('Fix or remove the highlighted search filter first.');
                const memo = PF.parseQuery(s);
                expect(memo.clauses).toHaveLength(1);
                expect(memo.invalid).toEqual([]);
            }
            typeSearch('ebay state:tx');
            expect(rowsShown()).toHaveLength(1); // the other words still apply
        } finally {
            window.open = realOpen;
            if (realExec === undefined) delete window.executeWithButtonAction; else window.executeWithButtonAction = realExec;
        }
    });

    test('Escape and cancel: the panel is one step after the custom range and before the drill; Close returns focus; reopening starts closed', () => {
        open();
        const shell = ref('shell');
        openBtn().click();
        closeBtn().click();
        expect(ref('tax-panel').hidden).toBe(true);
        expect(document.activeElement).toBe(openBtn());
        openBtn().click();
        keydown(shell, 'Escape');
        expect(ref('tax-panel').hidden).toBe(true);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(document.activeElement).toBe(openBtn());
        keydown(shell, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);

        // The browser's own cancel event takes the same step first.
        open();
        openBtn().click();
        jest.advanceTimersByTime(200); // past the 80 ms keydown guard
        const c1 = new window.Event('cancel', { cancelable: true });
        dlgEl().dispatchEvent(c1);
        expect(c1.defaultPrevented).toBe(true);
        expect(ref('tax-panel').hidden).toBe(true);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        const c2 = new window.Event('cancel', { cancelable: true });
        dlgEl().dispatchEvent(c2);
        expect(c2.defaultPrevented).toBe(false);
        dlgEl().close();

        // With a drill and the custom range open: custom range, panel, drill, then the dialog.
        open();
        groupBtn('state').click();
        pivotButtons().find((b) => b.textContent === 'Texas').click();
        openBtn().click();
        q('[data-pf-range="custom"]').click();
        keydown(shell, 'Escape');
        expect(ref('range-panel').hidden).toBe(true);
        expect(ref('tax-panel').hidden).toBe(false);
        keydown(shell, 'Escape');
        expect(ref('tax-panel').hidden).toBe(true);
        expect(ref('crumbs').textContent).toContain('Group: State');
        keydown(shell, 'Escape');
        expect(ref('crumbs').textContent).not.toContain('Group:');
        keydown(shell, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);
        open();
        expect(ref('tax-panel').hidden).toBe(true);
        expect(openBtn().getAttribute('aria-expanded')).toBe('false');
    });

    test('opening reads the ship-to states once with the journal order ids; fresh sales data while open reads again', async () => {
        const reader = jest.fn(async () => ({ ok: true, skipped: 'covered' }));
        window.refreshSalesOrderShipStates = reader;
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        expect(reader.mock.calls[0][0]).toBeUndefined();
        const ids = window.getProfitJournal().orders.map((o) => o.orderId).filter((id) => id !== '').sort();
        expect([...reader.mock.calls[0][1]].sort()).toEqual(ids);
        window.salesDB = p2Rows();
        window.__renderSalesTableForTest();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(2);
    });

    test('with the real engine read, an ok store that covers every order makes no database call', async () => {
        const calls = [];
        window.supabaseClient = { from(t) { calls.push(t); throw new Error('no database in this test'); } };
        window.refreshSalesOrderShipStates = realShipStateRead;
        const ids = [...new Set(p2Rows().map((r) => r.order_id))];
        const code = new Map(P2_STATES);
        seedShipStates(ids.map((id) => [id, code.has(id) ? code.get(id) : null]));
        open();
        await flushPromises();
        expect(calls).toEqual([]);
        expect(window.salesOrderShipStateStatus).toBe('ok');
    });

    test('a changed version after the read rebuilds the journal and repaints the open panel (content change, or status only)', async () => {
        window.__resetSalesOrderShipStatesForTest();
        let reader = deferredReader();
        window.refreshSalesOrderShipStates = reader.fn;
        open();
        openBtn().click();
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.loading);
        const j0 = window.getProfitJournal();
        seedShipStates(P2_STATES);
        reader.release({ ok: true, changed: true });
        await flushPromises();
        expect(window.getProfitJournal()).not.toBe(j0);
        expect(showsTable()).toBe(true);
        expect(taxLabels()).toEqual(expect.arrayContaining(['Texas', 'New York', 'Ohio']));
        dlgEl().close();

        window.__resetSalesOrderShipStatesForTest();
        reader = deferredReader();
        window.refreshSalesOrderShipStates = reader.fn;
        open();
        openBtn().click();
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.loading);
        window.applySalesOrderShipStatesResult({ data: null, error: new Error('read failed') });
        reader.release({ ok: false, changed: true });
        await flushPromises();
        expect(ref('tax-msg').textContent).toBe(TAX_TEXT_T.error);
        expect(ref('tax-retry-wrap').hidden).toBe(false);
    });

    test('a throttled read schedules exactly one trailing retry; closing the dialog cancels it', async () => {
        const reader = jest.fn(async () => ({ ok: true, skipped: 'throttled', retryAfterMs: 5000 }));
        window.refreshSalesOrderShipStates = reader;
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(4999);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(1);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(2);
        jest.advanceTimersByTime(60000);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(2); // the retry never schedules another
        dlgEl().close();
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(3);
        dlgEl().close();
        jest.advanceTimersByTime(10000);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(3);
    });

    test('a full read that still leaves an order without a state entry schedules exactly one trailing retry at 20 s; closing cancels it', async () => {
        const reader = jest.fn(async () => ({ ok: true, changed: false, missing: 1 }));
        window.refreshSalesOrderShipStates = reader;
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(19999);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(1);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(2);
        expect(reader.mock.calls[1][1]).toEqual(reader.mock.calls[0][1]);
        jest.advanceTimersByTime(60000);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(2); // the retry still finds it missing and schedules nothing more
        dlgEl().close();
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(3);
        dlgEl().close();
        jest.advanceTimersByTime(30000);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(3);
    });

    test.each([
        ['nothing missing', { ok: true, changed: false, missing: 0 }],
        ['nothing missing, content changed', { ok: true, changed: true, missing: 0 }],
        ['no count', { ok: true, changed: false }],
        ['covered', { ok: true, skipped: 'covered' }],
        ['a failed read', { ok: false, changed: false, missing: 3 }],
        ['no client', { ok: false, skipped: 'no-client' }]
    ])('a read result with %s schedules no trailing retry', async (_name, result) => {
        const reader = jest.fn(async () => result);
        window.refreshSalesOrderShipStates = reader;
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(60000);
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
    });

    test('picking Group by State while the store is not ok reads again (also when State is already selected); an ok store does not', async () => {
        window.__resetSalesOrderShipStatesForTest();
        const reader = jest.fn(async () => ({ ok: false, skipped: 'no-client' }));
        window.refreshSalesOrderShipStates = reader;
        open();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(1);
        groupBtn('state').click();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(2);
        groupBtn('state').click();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(3);
        seedShipStates(P2_STATES);
        groupBtn('state').click();
        await flushPromises();
        expect(reader).toHaveBeenCalledTimes(3);
    });
});

// ---------- Phase 3 Batch 4: COMPARE PERIODS panel (dialog, four states, zero-refresh, Escape ladder) ----------
/** p2Rows plus three orders a year earlier, so the previous and last-year windows of the presets hold orders (some stay empty). */
function cmpRows4() {
    const rows = p2Rows();
    rows.push(line({ order_id: '#LY-1', Source: 'eBay', actual_sale_price: 40, taxes: 2, total: 42, cogs_at_sale: 8, actual_shipping_cost: 4, sale_date: '2025-02-14' }));
    rows.push(line({ order_id: '#LY-2', actual_sale_price: 70, total: 70, cogs_at_sale: 12, actual_shipping_cost: 5, sale_date: '2025-01-20' }));
    rows.push(line({ order_id: '#LY-3', actual_sale_price: 55, taxes: 3, total: 58, cogs_at_sale: 10, actual_shipping_cost: 5, sale_date: '2025-12-20' }));
    return rows;
}

describe('Phase 3 Batch 4: COMPARE PERIODS panel (dialog, four states, zero-refresh, Escape ladder)', () => {
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const q = (sel) => dlgEl().querySelector(sel);
    const qa = (sel) => Array.from(dlgEl().querySelectorAll(sel));
    const ref = (name) => q(`[data-pf-ref="${name}"]`);
    const typeSearch = (value) => {
        const input = document.getElementById('pfSearch');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        jest.advanceTimersByTime(160);
    };
    const keydown = (target, key) => {
        const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(ev);
        return ev;
    };
    const open = (extra) => window.openProfitForensicz({ lens: 'net', trigger: document.body, ...(extra || {}) });
    const openBtn = () => document.getElementById('pfCompareOpenBtn');
    const closeBtn = () => document.getElementById('pfCompareCloseBtn');
    const modeBtn = (m) => q(`[data-pf-cmode="${m}"]`);
    const range = (k) => q(`[data-pf-range="${k}"]`).click();
    const groupBtn = (dim) => q(`[data-pf-group="${dim}"]`);
    const pivotButtons = () => qa('tbody[data-pf-ref="pivot-rows"] .pf-pbtn');
    const cmpRowsShown = () => qa('tbody[data-pf-ref="cmp-rows"] tr');
    const cell = (key, col) => q(`tbody[data-pf-ref="cmp-rows"] th[data-pf-crow="${key}"]`).parentElement.querySelectorAll('td')[col].textContent;
    const tile = (k) => q(`[data-pf-lens="${k}"] .pf-value`).textContent;
    const msg = () => ref('cmp-msg');
    const showsTable = () => !ref('cmp-panel').hidden && !ref('cmp-wrap').hidden && msg().hidden && cmpRowsShown().length === 9;
    const showsOnly = (text) => {
        expect(ref('cmp-panel').hidden).toBe(false);
        expect(msg().hidden).toBe(false);
        expect(msg().textContent).toBe(text);
        expect(ref('cmp-wrap').hidden).toBe(true);
        expect(cmpRowsShown()).toHaveLength(0);
        expect(ref('cmp-note').hidden).toBe(true);
    };
    const winText = () => [ref('cmp-win-cur').hidden ? null : ref('cmp-win-cur').textContent, ref('cmp-win-cmp').hidden ? null : ref('cmp-win-cmp').textContent];
    /** Independent compared totals: plain loop over the journal for one inclusive date window (undated skipped). */
    const handNet = (from, to, pred) => window.getProfitJournal().orders
        .filter((o) => o.dateKey > 0 && o.dateKey >= from && o.dateKey <= to && (!pred || pred(o)))
        .reduce((a, o) => ({ n: a.n + 1, net: a.net + o.cents.net, gross: a.gross + o.cents.gross }), { n: 0, net: 0, gross: 0 });

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 2, 25, 12, 0, 0));
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        seedShipStates(P2_STATES);
        window.salesDB = cmpRows4();
        window.__renderSalesTableForTest();
    });
    afterEach(() => {
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    test('closed by default on Previous period; the button toggles the panel through the real delegator; reopening starts closed', () => {
        open();
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(openBtn().getAttribute('aria-expanded')).toBe('false');
        expect(openBtn().textContent).toBe('Compare periods');
        expect(modeBtn('prev').getAttribute('aria-pressed')).toBe('true');
        expect(modeBtn('yoy').getAttribute('aria-pressed')).toBe('false');
        openBtn().click();
        expect(ref('cmp-panel').hidden).toBe(false);
        expect(openBtn().getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(document.getElementById('pfCompareTitle'));
        openBtn().click();
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(openBtn().getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(openBtn());
        openBtn().click();
        modeBtn('yoy').click();
        expect(modeBtn('yoy').getAttribute('aria-pressed')).toBe('true');
        dlgEl().close();
        open();
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(openBtn().getAttribute('aria-expanded')).toBe('false');
        expect(modeBtn('prev').getAttribute('aria-pressed')).toBe('true');
        expect(modeBtn('yoy').getAttribute('aria-pressed')).toBe('false');
        openBtn().click();
        expect(winText()[1]).toBeNull(); // All time: no windows
        range('d30');
        expect(winText()[1]).toMatch(/^Compared \(Previous period\): /);
    });

    test('All time shows the fixed notice; picking YTD shows the table without reopening; This period equals the tiles and the walk', () => {
        open();
        openBtn().click();
        showsOnly(CMP_TEXT_T.alltime);
        expect(winText()).toEqual([null, null]);
        range('ytd');
        expect(showsTable()).toBe(true);
        expect(winText()).toEqual(['This period (Year to date): 2026-01-01 to 2026-03-25, 84 days', 'Compared (Previous period): 2025-01-01 to 2025-03-25, 84 days']);
        expect(cell('net', 0)).toBe(tile('net'));
        expect(cell('gross', 0)).toBe(tile('gross'));
        expect(cell('unit', 0)).toBe(tile('unit'));
        expect(cell('roc', 0)).toBe(tile('roc'));
        expect(cell('cogs', 0)).toBe(tile('cogs'));
        expect(cell('net', 0)).toBe(q('.pf-wrow[data-pf-focus="net"] .pf-wamt').textContent);
        expect(cell('net', 0)).toBe(q('[data-pf-total="net"]').textContent);
        // The compared column equals an independent loop over the journal for 2025-01-01..2025-03-25.
        const h = handNet(20250101, 20250325);
        expect(h.n).toBe(2);
        expect(cell('orders', 1)).toBe(String(h.n));
        expect(centsOf(cell('net', 1))).toBe(h.net);
        expect(centsOf(cell('gross', 1))).toBe(h.gross);
        expect(centsOf(cell('net', 2))).toBe(centsOf(cell('net', 0)) - h.net);
        expect(ref('cmp-note').hidden).toBe(false);
        expect(ref('cmp-note').textContent.startsWith(CMP_NOTE_STATIC)).toBe(true);
        cmpRowsShown().forEach((tr) => {
            const th = tr.querySelector('th');
            expect(th.getAttribute('scope')).toBe('row');
            expect(Array.from(th.attributes).map((a) => a.name).sort()).toEqual(['data-pf-crow', 'scope']);
            expect(tr.querySelectorAll('td.pf-num')).toHaveLength(4);
        });
        expect(cmpRowsShown().map((tr) => tr.querySelector('th').textContent)).toEqual(['Orders', 'Units kept', 'Gross revenue', 'Fees', 'Postage', 'COGS', 'Net profit', 'Net per unit', 'Return on COGS']);
    });

    test('mode switch repaints windows and the compared column without reopening; YTD prints the same dates in both modes; other values are ignored', () => {
        open();
        range('d90');
        openBtn().click();
        expect(winText()[1]).toBe('Compared (Previous period): 2025-09-25 to 2025-12-24, 91 days');
        expect(cell('orders', 1)).toBe('1');
        modeBtn('yoy').click();
        expect(modeBtn('yoy').getAttribute('aria-pressed')).toBe('true');
        expect(modeBtn('prev').getAttribute('aria-pressed')).toBe('false');
        expect(document.activeElement).toBe(modeBtn('yoy'));
        expect(winText()).toEqual(['This period (Last 90 days): 2025-12-25 to 2026-03-25, 91 days', 'Compared (Same period last year): 2024-12-25 to 2025-03-25, 91 days']);
        expect(cell('orders', 1)).toBe('2');
        expect(centsOf(cell('net', 1))).toBe(handNet(20241225, 20250325).net);
        // Values outside the allowlist change nothing.
        const before = [winText(), cell('net', 1)];
        const fake = document.createElement('button');
        fake.setAttribute('data-pf-cmode', 'evil');
        window.click_pfCompareMode(fake);
        window.click_pfCompareMode(document.createElement('button'));
        window.click_pfCompareMode(null);
        expect([winText(), cell('net', 1)]).toEqual(before);
        expect(modeBtn('yoy').getAttribute('aria-pressed')).toBe('true');
        range('ytd');
        const yoyWin = winText();
        modeBtn('prev').click();
        expect(winText()[1].replace('Previous period', 'X')).toBe(yoyWin[1].replace('Same period last year', 'X'));
    });

    test('empty: a compared window with no orders names its exact dates, shows no table and keeps both mode buttons; the other mode shows the table', () => {
        open();
        range('d30');
        openBtn().click();
        expect(showsTable()).toBe(true);
        modeBtn('yoy').click();
        showsOnly(cmpEmptyText('2025-02-23', '2025-03-25'));
        expect(winText()).toEqual(['This period (Last 30 days): 2026-02-23 to 2026-03-25, 31 days', 'Compared (Same period last year): 2025-02-23 to 2025-03-25, 31 days']);
        expect(modeBtn('prev')).not.toBeNull();
        expect(modeBtn('yoy')).not.toBeNull();
        modeBtn('prev').click();
        expect(showsTable()).toBe(true);
        expect(cell('orders', 1)).toBe(String(handNet(20260123, 20260222).n));
    });

    test('a typed date filter, the STATZ month-bar launch and a Month drill show the date-filter notice; a Channel drill keeps the table', () => {
        open();
        range('ytd');
        openBtn().click();
        expect(showsTable()).toBe(true);
        typeSearch('month:2026-03');
        showsOnly(CMP_TEXT_T.datefilter);
        expect(winText()).toEqual([null, null]);
        typeSearch('');
        expect(showsTable()).toBe(true);
        typeSearch('month:2026-13'); // not applied: the table stays
        expect(showsTable()).toBe(true);
        typeSearch('');
        // Channel drill: both columns change together and the table stays.
        const allOrders = cell('orders', 1);
        groupBtn('channel').click();
        pivotButtons().find((b) => b.textContent === 'Web').click();
        expect(showsTable()).toBe(true);
        expect(cell('orders', 1)).toBe(String(handNet(20250101, 20250325, (o) => o.channel === 'web').n));
        expect(cell('orders', 1)).not.toBe(allOrders);
        expect(cell('net', 0)).toBe(tile('net'));
        // A Month drill picks dates: the notice shows.
        groupBtn('month').click();
        pivotButtons().find((b) => b.textContent === '2026-03').click();
        showsOnly(CMP_TEXT_T.datefilter);
        dlgEl().close();
        // STATZ month bar: All time plus month:KEY.
        open({ range: 'all', query: 'month:2026-03' });
        openBtn().click();
        showsOnly(CMP_TEXT_T.datefilter);
    });

    test('zero-refresh: every scope control repaints the open panel without reopening', () => {
        open();
        openBtn().click();
        const seen = [];
        const snap = () => { seen.push(JSON.stringify([winText(), msg().hidden ? '' : msg().textContent, ref('cmp-wrap').hidden ? '' : cell('net', 1) + cell('net', 0)])); expect(ref('cmp-panel').hidden).toBe(false); };
        snap();
        range('ytd'); snap();
        range('d30'); snap();
        range('d90'); snap();
        range('qtd'); snap();
        expect(winText()[1]).toBe('Compared (Previous period): 2025-10-01 to 2025-12-23, 84 days');
        range('lq'); snap();
        expect(winText()[1]).toBe('Compared (Previous period): 2025-07-01 to 2025-09-30, 92 days');
        showsOnly(cmpEmptyText('2025-07-01', '2025-09-30'));
        q('[data-pf-range="custom"]').click();
        document.getElementById('pfRangeFrom').value = '2026-02-01';
        document.getElementById('pfRangeTo').value = '2026-02-28';
        document.getElementById('pfRangeApplyBtn').click(); snap();
        expect(winText()).toEqual(['This period (Custom range): 2026-02-01 to 2026-02-28, 28 days', 'Compared (Previous period): 2026-01-04 to 2026-01-31, 28 days']);
        range('ytd');
        typeSearch('ebay'); snap();
        expect(cell('orders', 1)).toBe('1');
        typeSearch('');
        q('.pf-rrow[data-pf-flag="feesest"]').click(); snap();
        q('.pf-rrow[data-pf-flag="feesest"]').click();
        groupBtn('channel').click();
        pivotButtons().find((b) => b.textContent === 'eBay').click(); snap();
        q('[data-click="click_pfClearAll"]').click(); snap();
        showsOnly(CMP_TEXT_T.alltime);
        expect(new Set(seen).size).toBeGreaterThanOrEqual(9);
    });

    test('Loading and Error: a deferred rebuild shows "Updating...", a failed journal the journal sentence (Close still works), a calculation fault the fixed error and one log line', () => {
        open();
        range('d30');
        const tiles = ['gross', 'net', 'roc', 'unit', 'cogs'].map(tile);
        const headline = document.getElementById('pfHeadline').textContent;
        openBtn().click();
        expect(showsTable()).toBe(true);
        // A calculation fault inside the compared window only (FX-2a, 2026-02-10, sits in 2026-01-23..2026-02-22, not in the shown window).
        const j = window.getProfitJournal();
        const victim = orderOf(j, '#FX-2a');
        const realCents = victim.cents;
        Object.defineProperty(victim, 'cents', { configurable: true, get() { throw new Error('compare boom'); } });
        window.sysLog.mockClear();
        try {
            range('d30');
            showsOnly(CMP_TEXT_T.error);
            expect(winText()).toEqual([null, null]);
            const lines = window.sysLog.mock.calls.filter((c) => /comparison/.test(c[0]));
            expect(lines).toHaveLength(1);
            expect(lines[0]).toEqual(['[PROFIT FORENSICZ] period comparison could not be calculated; the panel shows the error text', true, null, true]);
            expect(lines[0][0]).not.toContain('compare boom');
            expect(['gross', 'net', 'roc', 'unit', 'cogs'].map(tile)).toEqual(tiles);
            expect(document.getElementById('pfHeadline').textContent).toBe(headline);
        } finally {
            Object.defineProperty(victim, 'cents', { configurable: true, enumerable: true, writable: true, value: realCents });
        }
        range('d30');
        expect(showsTable()).toBe(true);
        // A deferred rebuild (more than 2000 rows) clears the old figures until it finishes.
        range('ytd');
        const big = [];
        for (let i = 0; i < 2100; i++) big.push(line({ order_id: '#BIG' + i, actual_sale_price: 10, total: 10, sale_date: '2026-03-01' }));
        window.processedSalesDB = processRows(big);
        window.dispatchEvent(new window.Event('neogleamz:processed-sales'));
        showsOnly(CMP_TEXT_T.updating);
        jest.advanceTimersByTime(40);
        showsOnly(cmpEmptyText('2025-01-01', '2025-03-25')); // the new data has nothing a year earlier
        expect(tile('net')).toBe(PF.fmtCents(window.getProfitJournal().summary.cents.net));
        // The journal fails to build while the panel is open.
        window.processedSalesDB = [{ get order_id() { throw new Error('boom'); } }];
        window.dispatchEvent(new window.Event('neogleamz:processed-sales'));
        showsOnly(CMP_TEXT_T.journal);
        modeBtn('yoy').click(); // a mode press without a journal keeps the journal sentence
        showsOnly(CMP_TEXT_T.journal);
        closeBtn().click();
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(document.activeElement).toBe(openBtn());
        openBtn().click(); // cannot open without a journal
        expect(ref('cmp-panel').hidden).toBe(true);
    });

    test('Close (red) returns focus; Escape and cancel close only the panel first; with both panels open the order is Compare, Tax, drill, search, dialog', () => {
        open();
        range('ytd');
        expect(closeBtn().textContent).toBe('Close');
        expect(closeBtn().classList.contains('btn-red')).toBe(true);
        openBtn().click();
        closeBtn().click();
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(document.activeElement).toBe(openBtn());
        const shell = ref('shell');
        openBtn().click();
        keydown(shell, 'Escape');
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(document.activeElement).toBe(openBtn());
        keydown(shell, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);

        // The browser's cancel event takes the same step.
        open();
        openBtn().click();
        jest.advanceTimersByTime(200); // past the 80 ms keydown guard
        const c1 = new window.Event('cancel', { cancelable: true });
        dlgEl().dispatchEvent(c1);
        expect(c1.defaultPrevented).toBe(true);
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        const c2 = new window.Event('cancel', { cancelable: true });
        dlgEl().dispatchEvent(c2);
        expect(c2.defaultPrevented).toBe(false);
        dlgEl().close();

        // Search text, a drill, then both panels: Compare, Tax, drill, search text, dialog.
        open();
        const s = ref('shell');
        typeSearch('fx');
        groupBtn('channel').click();
        pivotButtons().find((b) => b.textContent === 'Web').click();
        document.getElementById('pfTaxOpenBtn').click();
        openBtn().click();
        expect(ref('tax-panel').hidden).toBe(false);
        expect(ref('cmp-panel').hidden).toBe(false);
        keydown(s, 'Escape');
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(ref('tax-panel').hidden).toBe(false);
        keydown(s, 'Escape');
        expect(ref('tax-panel').hidden).toBe(true);
        expect(ref('crumbs').textContent).toContain('Group: Channel');
        keydown(s, 'Escape');
        expect(ref('crumbs').textContent).not.toContain('Group:');
        expect(document.getElementById('pfSearch').value).toBe('fx');
        keydown(s, 'Escape');
        expect(document.getElementById('pfSearch').value).toBe('');
        expect(dlgEl().hasAttribute('open')).toBe(true);
        keydown(s, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);
    });

    test('Print P&L and Copy summary do not include the comparison (sources never mention it)', () => {
        expect(moduleFnSrc('buildPrintBody').length).toBeGreaterThan(0);
        expect(moduleFnSrc('buildPrintBody')).not.toMatch(/compare|cmp/i);
        const copyStart = MODULE_SRC.indexOf('window.click_pfCopySummary = function');
        expect(copyStart).toBeGreaterThan(-1);
        const copySrc = MODULE_SRC.slice(copyStart, MODULE_SRC.indexOf('\n    };', copyStart));
        expect(copySrc.length).toBeGreaterThan(50);
        expect(copySrc).not.toMatch(/compare|cmp/i);
    });
});

// ---------- Phase 3 Batch 5: SAVED VIEWS (docs/plans/feat-profit-forensicz-phase-3-pass5.md) ----------
const VIEW_KEYS_T = ['name', 'range', 'from', 'to', 'q', 'flag', 'focus', 'group', 'lens', 'sort'];
const VIEW_TEXT_T = Object.freeze({
    empty: 'No saved views yet.',
    error: 'Saved views are not available in this browser (storage is blocked). Every other control still works.',
    noName: 'Type a name for the view first.',
    full: 'You can keep up to 20 saved views. Delete one first, or save under an existing name to replace it.',
    writeFail: 'This browser could not store the view (storage is full or blocked). Nothing was saved.',
    deleteFail: 'This browser could not update the saved views (storage is full or blocked). Nothing was deleted.',
    wait: 'Wait for the profit journal to finish loading, then try again.',
    drill: 'A drill-in row is not part of a saved view.'
});
const PREF_KEY_T = 'sk8lytz_forensicz_v1';
const T_LENS = ['gross', 'net', 'roc', 'unit', 'cogs'];
const T_RANGES = ['all', 'ytd', 'd90', 'd30', 'qtd', 'lq', 'custom'];
const T_FOCUS = ['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'units'];
const T_SORT = ['date', 'order', 'channel', 'units', 'charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'flags'];
/** A valid stored view (the shape saveViews writes); `over` replaces any field. */
const goodView = (over) => ({ name: 'eBay 90d', range: 'd90', from: 0, to: 0, q: 'ch:ebay', flag: 'lost', focus: null, group: 'channel', lens: 'gross', sort: { key: 'gross', dir: 'desc' }, ...(over || {}) });
const viewsBlob = (views) => JSON.stringify({ v: 1, views });
/** Random dialog-state-like object with legal and illegal values mixed (capture must always round-trip through sanitize). */
function randomViewState(rand) {
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const day = () => 20250101 + Math.floor(rand() * 4) * 10000 + Math.floor(rand() * 12) * 100 + Math.floor(rand() * 31);
    return {
        lens: pick(T_LENS.concat(['bogus', null])),
        range: pick(T_RANGES.concat(['forever'])),
        from: pick([day(), day(), 0, '20260101', 1.5, NaN]),
        to: pick([day(), day(), 0, 20991231]),
        q: pick(['', 'CH:EBAY', '  Net:<0  fx ', '<b>x</b>', 42, null, 'x'.repeat(120)]),
        flag: pick(PF.FLAG_KEYS.concat([null, 'bogus'])),
        focus: pick(T_FOCUS.concat([null, null, 'bogus'])),
        sort: pick([{ key: pick(T_SORT), dir: pick(['asc', 'desc']) }, { key: pick(T_SORT), dir: 'up' }, null, 'net']),
        group: pick(PF.GROUP_KEYS.concat(['bogus'])),
        gsel: rand() < 0.5 ? { dim: 'channel', key: 'web', label: 'Web' } : null
    };
}

describe('Phase 3 Batch 5: saved view cleaning, validation and capture (pure)', () => {
    test('cleanViewName trims, collapses whitespace, strips hidden characters and cuts to 40 code points', () => {
        expect(PF.VIEW_NAME_MAX).toBe(40);
        expect(PF.cleanViewName('  eBay   90d  ')).toBe('eBay 90d');
        expect(PF.cleanViewName('a\tb\nc\r\nd')).toBe('a b c d');
        expect(PF.cleanViewName('a\u0000b\u0007c\u001Fd\u007Fe\u0085f\u009Fg')).toBe('abcdefg');
        expect(PF.cleanViewName('line\u2028para\u2029end')).toBe('line para end');
        expect(PF.cleanViewName('zero\u200Bwidth\u200C\u200D\u2060\uFEFFx')).toBe('zerowidthx');
        expect(PF.cleanViewName('\u202Eevil\u202C \u2066iso\u2069 \u200Emark\u200F \u061Cx')).toBe('evil iso mark x');
        expect(PF.cleanViewName('a'.repeat(50))).toBe('a'.repeat(40));
        const cut = PF.cleanViewName('a'.repeat(39) + '\u{1F600}' + 'b');
        expect(cut).toBe('a'.repeat(39) + '\u{1F600}');
        expect(Array.from(cut)).toHaveLength(40);
        const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
        expect(lone.test(cut)).toBe(false);
        expect(PF.cleanViewName('ok\uD800')).toBe('ok');
        expect(lone.test(PF.cleanViewName('b'.repeat(40) + '\u{1F600}'))).toBe(false);
        expect(PF.cleanViewName('x'.repeat(39) + ' y')).toBe('x'.repeat(39)); // a space left at the cut is trimmed
        [null, undefined, 42, {}, [], true, '', '   ', '\u0000\u0001\u200B\u202E'].forEach((v) => expect(PF.cleanViewName(v)).toBe(''));
    });

    test('a good view round-trips into a fresh object with exactly the ten keys', () => {
        const input = goodView();
        const out = PF.sanitizeView(input);
        expect(out).toEqual({ name: 'eBay 90d', range: 'd90', from: 0, to: 0, q: 'ch:ebay', flag: 'lost', focus: null, group: 'channel', lens: 'gross', sort: { key: 'gross', dir: 'desc' } });
        expect(Object.keys(out)).toEqual(VIEW_KEYS_T);
        expect(Object.keys(out.sort)).toEqual(['key', 'dir']);
        expect(out).not.toBe(input);
        expect(out.sort).not.toBe(input.sort);
        input.name = 'changed'; input.sort.key = 'date'; input.q = 'x';
        expect(out.name).toBe('eBay 90d');
        expect(out.sort.key).toBe('gross');
        expect(out.q).toBe('ch:ebay');
        // Unknown keys (and a drill) are never copied.
        expect(PF.sanitizeView(goodView({ extra: 1, gsel: { dim: 'channel', key: 'web', label: 'Web' } }))).toEqual(PF.sanitizeView(goodView()));
    });

    test('bad enums fall back to safe defaults (never throw); sort falls back to the lens default', () => {
        expect(PF.sanitizeView({ name: 'x', lens: 'evil', range: 'forever', group: 'zip', flag: 'pwn', focus: '__proto__', sort: { key: 'bogus', dir: 'up' }, q: 5 }))
            .toEqual({ name: 'x', range: 'all', from: 0, to: 0, q: '', flag: null, focus: null, group: 'none', lens: 'net', sort: { key: 'net', dir: 'asc' } });
        expect(PF.sanitizeView({ name: 'x', lens: 'gross', sort: { key: 'gross', dir: 'sideways' } }).sort).toEqual({ key: 'gross', dir: 'desc' });
        expect(PF.sanitizeView({ name: 'x', lens: 'cogs', sort: 'net asc' }).sort).toEqual({ key: 'cogs', dir: 'asc' });
        expect(PF.sanitizeView({ name: 'x', lens: 'roc', sort: null }).sort).toEqual({ key: 'net', dir: 'asc' });
        expect(PF.sanitizeView({ name: 'x', lens: 'unit', sort: ['net', 'asc'] }).sort).toEqual({ key: 'net', dir: 'asc' });
        expect(PF.sanitizeView({ name: 'x', lens: 'net', sort: { key: 'toString', dir: 'asc' } }).sort).toEqual({ key: 'net', dir: 'asc' });
        expect(PF.sanitizeView({ name: 'x', lens: 'toString' }).lens).toBe('net');
        expect(PF.sanitizeView({ name: 'x', group: 'constructor' }).group).toBe('none');
        [null, undefined, 'x', 7, [], [goodView()], true].forEach((v) => expect(PF.sanitizeView(v)).toBeNull());
        expect(PF.sanitizeView(goodView({ name: '   ' }))).toBeNull();
        expect(PF.sanitizeView(goodView({ name: 7 }))).toBeNull();
        const throwing = { get name() { throw new Error('boom'); } };
        expect(() => PF.sanitizeView(throwing)).not.toThrow();
        expect(PF.sanitizeView(throwing)).toBeNull();
    });

    test('focus is kept only when the sort column is that focus column', () => {
        expect(PF.sanitizeView(goodView({ focus: 'fees', sort: { key: 'fees', dir: 'desc' } }))).toMatchObject({ focus: 'fees', sort: { key: 'fees', dir: 'desc' } });
        expect(PF.sanitizeView(goodView({ focus: 'fees', sort: { key: 'date', dir: 'desc' } }))).toMatchObject({ focus: null, sort: { key: 'date', dir: 'desc' } });
        expect(PF.sanitizeView(goodView({ focus: 'units', sort: { key: 'units', dir: 'asc' } })).focus).toBe('units');
        expect(PF.sanitizeView(goodView({ focus: 'fees', lens: 'gross', sort: { key: 'bogus', dir: 'asc' } }))).toMatchObject({ focus: null, sort: { key: 'gross', dir: 'desc' } });
    });

    test('custom dates are kept only when valid; every other range stores 0 / 0', () => {
        expect(PF.sanitizeView(goodView({ range: 'custom', from: 20260201, to: 20260228 }))).toMatchObject({ range: 'custom', from: 20260201, to: 20260228 });
        expect(PF.sanitizeView(goodView({ range: 'custom', from: 20260301, to: 20260301 }))).toMatchObject({ range: 'custom', from: 20260301, to: 20260301 });
        [[20260230, 20260301], [20260301, 20260201], ['20260201', '20260228'], [20260201.5, 20260228], [NaN, 20260228], [Infinity, Infinity],
            [undefined, undefined], [null, 20260228], [19991231, 20000101], [20260101, 21010101]].forEach(([f, t]) => {
            expect(PF.sanitizeView(goodView({ range: 'custom', from: f, to: t }))).toMatchObject({ range: 'all', from: 0, to: 0 });
        });
        ['all', 'ytd', 'd90', 'd30', 'qtd', 'lq'].forEach((r) => {
            expect(PF.sanitizeView(goodView({ range: r, from: 20260201, to: 20260228 }))).toMatchObject({ range: r, from: 0, to: 0 });
        });
    });

    test('search text goes through normalizeQuery; non-strings become empty; markup stays inert text', () => {
        expect(PF.sanitizeView(goodView({ q: 42 })).q).toBe('');
        expect(PF.sanitizeView(goodView({ q: null })).q).toBe('');
        expect(PF.sanitizeView(goodView({ q: { toString() { return 'x'; } } })).q).toBe('');
        const long = '   CH:EBAY    Net:<0  ' + 'Ab '.repeat(60);
        const got = PF.sanitizeView(goodView({ q: long })).q;
        expect(got).toBe(PF.normalizeQuery(long));
        expect(got.length).toBe(80);
        expect(got.startsWith('ch:ebay net:<0 ab ab')).toBe(true);
        expect(PF.sanitizeView(goodView({ q: '<img src=x onerror=1>' })).q).toBe('<img src=x onerror=1>');
    });

    test('tampered blobs load as an empty list; bad entries drop while good neighbours survive; prototype keys are never copied', () => {
        ['not json', '{', 'null', '[]', '"x"', '{}', '{"v":2,"views":[]}', '{"v":1,"views":{}}', '{"v":1,"views":"x"}', '{"v":"1","views":[]}', '', null, undefined, 5]
            .forEach((t) => expect(PF.parseViewsBlob(t)).toEqual([]));
        const mixed = JSON.stringify({ v: 1, views: [null, [goodView()], 7, 'x', { name: '' }, { name: 5 }, goodView({ name: 'A' }), { lens: 'net' }, goodView({ name: 'B' })] });
        expect(PF.parseViewsBlob(mixed).map((v) => v.name)).toEqual(['A', 'B']);
        const hostile = '{"v":1,"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"views":[' +
            '{"name":"P","__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"prototype":{"polluted":"yes"},"lens":"net"},' +
            '{"name":"__proto__","lens":"gross"}]}';
        const parsed = PF.parseViewsBlob(hostile);
        expect(({}).polluted).toBeUndefined();
        expect(Object.prototype.polluted).toBeUndefined();
        expect(parsed).toHaveLength(2);
        parsed.forEach((v) => {
            expect(Object.keys(v)).toEqual(VIEW_KEYS_T);
            expect(v.polluted).toBeUndefined();
            expect(Object.prototype.hasOwnProperty.call(v, '__proto__')).toBe(false);
            expect(Object.prototype.hasOwnProperty.call(v, 'constructor')).toBe(false);
            expect(Object.prototype.hasOwnProperty.call(v, 'prototype')).toBe(false);
        });
        expect(parsed[1].name).toBe('__proto__');
        expect(typeof parsed[1].name).toBe('string');
        expect(parsed[1].lens).toBe('gross');
    });

    test('load caps at 20; upsert is pure: full refuses a new name, same name (any case) replaces in place, a new name appends', () => {
        expect(PF.VIEWS_MAX).toBe(20);
        const many = Array.from({ length: 25 }, (_, i) => goodView({ name: 'V' + i }));
        const loaded = PF.parseViewsBlob(viewsBlob(many));
        expect(loaded).toHaveLength(20);
        expect(loaded[19].name).toBe('V19');
        const full = Object.freeze(loaded.map((v) => Object.freeze(v)));
        const r1 = PF.upsertView(full, PF.sanitizeView(goodView({ name: 'New one' })));
        expect(r1.full).toBe(true);
        expect(r1.replaced).toBe(false);
        expect(r1.list).toEqual(loaded);
        const r2 = PF.upsertView(full, PF.sanitizeView(goodView({ name: 'v7', lens: 'cogs', sort: { key: 'cogs', dir: 'asc' } })));
        expect(r2.full).toBe(false);
        expect(r2.replaced).toBe(true);
        expect(r2.list).toHaveLength(20);
        expect(r2.list[7]).toMatchObject({ name: 'v7', lens: 'cogs' });
        expect(r2.list[6].name).toBe('V6');
        expect(r2.list[8].name).toBe('V8');
        expect(full[7].name).toBe('V7');
        const small = Object.freeze([PF.sanitizeView(goodView({ name: 'One' }))]);
        const r3 = PF.upsertView(small, PF.sanitizeView(goodView({ name: 'Two' })));
        expect(r3).toMatchObject({ full: false, replaced: false });
        expect(r3.list.map((v) => v.name)).toEqual(['One', 'Two']);
        expect(small).toHaveLength(1);
        expect(r3.list).not.toBe(small);
        // Names are never keys: two stored entries with the same name both survive a load.
        expect(PF.parseViewsBlob(viewsBlob([goodView({ name: 'Same' }), goodView({ name: 'Same', lens: 'cogs' })]))).toHaveLength(2);
    });

    test('capture drops the drill, keeps custom dates only when valid, normalizes the search, and always round-trips (100 seeded states)', () => {
        const st = {
            lens: 'gross', range: 'custom', from: 20260201, to: 20260228, q: '  CH:EBAY  ', flag: 'feesest', focus: null, sort: { key: 'gross', dir: 'desc' },
            group: 'channel', gsel: { dim: 'channel', key: 'ebay', label: 'eBay' }, drawerOrderId: '#FX-1', customOpen: true, taxOpen: true, cmpOpen: true, cmpMode: 'yoy', viewsOpen: true
        };
        const c = PF.captureView(st, '  My view ');
        expect(c).toEqual({ name: 'My view', range: 'custom', from: 20260201, to: 20260228, q: 'ch:ebay', flag: 'feesest', focus: null, group: 'channel', lens: 'gross', sort: { key: 'gross', dir: 'desc' } });
        expect(c.gsel).toBeUndefined();
        expect(PF.captureView({ ...st, from: 20260230 }, 'x')).toMatchObject({ range: 'all', from: 0, to: 0 });
        expect(PF.captureView({ ...st, range: 'd30' }, 'x')).toMatchObject({ range: 'd30', from: 0, to: 0 });
        expect(PF.captureView(st, '   ')).toBeNull();
        expect(PF.captureView(null, 'x')).toBeNull();
        const rand = mulberry32(5501);
        for (let i = 0; i < 100; i++) {
            const cap = PF.captureView(randomViewState(rand), 'View ' + i);
            expect(Object.keys(cap)).toEqual(VIEW_KEYS_T);
            expect(cap).not.toHaveProperty('gsel');
            expect(PF.sanitizeView(cap)).toEqual(cap);
        }
    });

    test('summary line: constant labels plus the saved search; custom shows both dates; at most 160 characters; never undefined or NaN', () => {
        expect(PF.savedViewSummary(goodView({ range: 'd30', q: 'ch:ebay', flag: 'lost', group: 'channel', lens: 'net', sort: { key: 'net', dir: 'asc' } })))
            .toBe('Last 30 days · Search: ch:ebay · Flag: Lost money · Group: Channel · Lens: Net Profit');
        expect(PF.savedViewSummary(goodView({ range: 'custom', from: 20260201, to: 20260228, q: '', flag: null, group: 'none', lens: 'gross', sort: { key: 'gross', dir: 'desc' } })))
            .toBe('2026-02-01 to 2026-02-28 · Lens: Gross Revenue (ex-tax)');
        expect(PF.savedViewSummary(goodView({ range: 'all', q: '', flag: null, focus: 'fees', group: 'state', lens: 'cogs', sort: { key: 'fees', dir: 'asc' } })))
            .toBe('All time · Sorted by: Processing fees · Group: State · Lens: COGS (Frozen at Sale)');
        // Too long: the saved search text is shortened (with an ellipsis) so the constant labels, the lens included, always show.
        const longest = PF.savedViewSummary(goodView({ range: 'custom', from: 20260101, to: 20261231, q: 'w'.repeat(80), flag: 'unknowntype', focus: 'charges', group: 'product', lens: 'gross', sort: { key: 'charges', dir: 'asc' } }));
        expect(Array.from(longest).length).toBeLessThanOrEqual(160);
        expect(longest).toMatch(/^2026-01-01 to 2026-12-31 · Search: w+… · Flag: Order type the engine does not know · Sorted by: Customer charges · Group: Product · Lens: Gross Revenue \(ex-tax\)$/);
        const mid = PF.savedViewSummary(goodView({ range: 'd90', q: 'w'.repeat(80), flag: 'lost', focus: null, group: 'none', lens: 'net', sort: { key: 'net', dir: 'asc' } }));
        expect(mid).toBe('Last 90 days · Search: ' + 'w'.repeat(80) + ' · Flag: Lost money · Lens: Net Profit');
        expect(PF.savedViewSummary(null)).toBe('');
        expect(PF.savedViewSummary({ name: '' })).toBe('');
        const rand = mulberry32(5502);
        for (let i = 0; i < 100; i++) {
            const s = PF.savedViewSummary(PF.captureView(randomViewState(rand), 'S' + i));
            expect(Array.from(s).length).toBeLessThanOrEqual(160);
            expect(s).not.toMatch(/undefined|NaN|null/);
            expect(s).toMatch(/Lens: /);
        }
    });
});

describe('Phase 3 Batch 5: saved view storage (jsdom localStorage)', () => {
    beforeEach(() => { window.localStorage.clear(); });
    afterEach(() => { jest.restoreAllMocks(); });

    test('empty and corrupt storage load as an empty list; saveViews writes the exact blob under its own key', () => {
        expect(PF.VIEWS_KEY).toBe('sk8lytz_forensicz_views_v1');
        expect(PF.VIEWS_KEY).not.toBe(PREF_KEY_T);
        expect(MODULE_SRC.split('sk8lytz_forensicz_views_v1').length - 1).toBe(1);
        expect(PF.loadViews()).toEqual({ ok: true, views: [] });
        window.localStorage.setItem(PF.VIEWS_KEY, '{nope');
        expect(PF.loadViews()).toEqual({ ok: true, views: [] });
        const v = PF.sanitizeView(goodView());
        expect(PF.saveViews([v])).toBe(true);
        expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBe('{"v":1,"views":[{"name":"eBay 90d","range":"d90","from":0,"to":0,"q":"ch:ebay","flag":"lost","focus":null,"group":"channel","lens":"gross","sort":{"key":"gross","dir":"desc"}}]}');
        expect(window.localStorage.getItem(PREF_KEY_T)).toBeNull();
        expect(PF.loadViews()).toEqual({ ok: true, views: [v] });
        expect(PF.saveViews([])).toBe(true);
        expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBe('{"v":1,"views":[]}');
    });

    test('a throwing getItem loads as "not available"; a throwing setItem makes saveViews return false; neither throws', () => {
        const g = jest.spyOn(window.Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError'); });
        expect(() => PF.loadViews()).not.toThrow();
        expect(PF.loadViews()).toEqual({ ok: false, views: [] });
        g.mockRestore();
        jest.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
        expect(() => PF.saveViews([PF.sanitizeView(goodView())])).not.toThrow();
        expect(PF.saveViews([PF.sanitizeView(goodView())])).toBe(false);
    });

    test('key separation: a corrupt or oversized views blob never disturbs the lens/sort preference; each write touches only its own key', () => {
        const dlgEl = () => document.getElementById('profitForensiczModal');
        const lensSel = (k) => dlgEl().querySelector(`[data-pf-lens="${k}"]`).getAttribute('aria-selected');
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 2, 25, 12, 0, 0));
        try {
            if (dlgEl().hasAttribute('open')) dlgEl().close();
            seedShipStates(P2_STATES);
            window.salesDB = cmpRows4();
            window.__renderSalesTableForTest();
            window.localStorage.setItem(PREF_KEY_T, JSON.stringify({ v: 1, lens: 'cogs', sort: { key: 'cogs', dir: 'asc' } }));
            window.localStorage.setItem(PF.VIEWS_KEY, '{corrupt');
            window.openProfitForensicz({ trigger: document.body });
            expect(lensSel('cogs')).toBe('true');
            expect(dlgEl().querySelector('[data-pf-sort="cogs"]').closest('th').getAttribute('aria-sort')).toBe('ascending');
            dlgEl().close();
            window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob(Array.from({ length: 200 }, (_, i) => goodView({ name: 'Big ' + i, q: 'x'.repeat(200) }))));
            window.openProfitForensicz({ trigger: document.body });
            expect(lensSel('cogs')).toBe('true');
            document.getElementById('pfViewsOpenBtn').click();
            expect(dlgEl().querySelectorAll('#pfViewsList li')).toHaveLength(20);
            const prefText = window.localStorage.getItem(PREF_KEY_T);
            expect(PF.saveViews([PF.sanitizeView(goodView())])).toBe(true);
            expect(window.localStorage.getItem(PREF_KEY_T)).toBe(prefText);
            const viewsText = window.localStorage.getItem(PF.VIEWS_KEY);
            dlgEl().querySelector('[data-pf-lens="gross"]').click();
            expect(window.localStorage.getItem(PREF_KEY_T)).not.toBe(prefText);
            expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBe(viewsText);
        } finally {
            if (dlgEl().hasAttribute('open')) dlgEl().close();
            jest.runOnlyPendingTimers();
            jest.useRealTimers();
        }
    });
});

describe('Phase 3 Batch 5: SAVED VIEWS panel (dialog, four states, zero-refresh, Escape ladder)', () => {
    const dlgEl = () => document.getElementById('profitForensiczModal');
    const q = (sel) => dlgEl().querySelector(sel);
    const qa = (sel) => Array.from(dlgEl().querySelectorAll(sel));
    const ref = (name) => q(`[data-pf-ref="${name}"]`);
    const typeSearch = (value) => {
        const input = document.getElementById('pfSearch');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        jest.advanceTimersByTime(160);
    };
    const typePending = (value) => {
        const input = document.getElementById('pfSearch');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const keydown = (target, key) => {
        const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(ev);
        return ev;
    };
    const open = (extra) => window.openProfitForensicz({ lens: 'net', trigger: document.body, ...(extra || {}) });
    const range = (k) => q(`[data-pf-range="${k}"]`).click();
    const groupBtn = (dim) => q(`[data-pf-group="${dim}"]`);
    const pivotButtons = () => qa('tbody[data-pf-ref="pivot-rows"] .pf-pbtn');
    const vOpen = () => document.getElementById('pfViewsOpenBtn');
    const vClose = () => document.getElementById('pfViewsCloseBtn');
    const vName = () => document.getElementById('pfViewName');
    const vSave = () => document.getElementById('pfViewSaveBtn');
    const vTitle = () => document.getElementById('pfViewsTitle');
    const vRows = () => qa('#pfViewsList li.pf-vrow');
    const vNames = () => vRows().map((li) => li.querySelector('.pf-vtext b').textContent);
    const vBtn = (i, kind) => vRows()[i].querySelector(`[data-click="click_pfView${kind}"]`);
    const stored = () => JSON.parse(window.localStorage.getItem(PF.VIEWS_KEY) || 'null');
    const panelOpen = () => !ref('views-panel').hidden;
    const setCustom = (from, to) => {
        if (ref('range-panel').hidden) q('[data-pf-range="custom"]').click();
        document.getElementById('pfRangeFrom').value = from;
        document.getElementById('pfRangeTo').value = to;
        document.getElementById('pfRangeApplyBtn').click();
    };
    const keyText = (k) => `${Math.floor(k / 10000)}-${String(Math.floor(k / 100) % 100).padStart(2, '0')}-${String(k % 100).padStart(2, '0')}`;
    /** Everything the owner sees for a scope (used to prove Apply equals setting the controls by hand). */
    const snapshot = () => ({
        headline: document.getElementById('pfHeadline').textContent,
        tiles: ['gross', 'net', 'roc', 'unit', 'cogs'].map((k) => [q(`[data-pf-lens="${k}"] .pf-value`).textContent, q(`[data-pf-lens="${k}"] .pf-note`).textContent, q(`[data-pf-lens="${k}"]`).getAttribute('aria-selected')]),
        count: ref('count').textContent,
        crumbs: ref('crumbs').textContent,
        // Only what is visible: a hidden pivot wrapper may still hold rows from an earlier render.
        pivot: ref('pivot-wrap').hidden ? 'message: ' + ref('pivot-msg').textContent : ref('pivot-rows').textContent,
        rows: qa('tbody[data-pf-ref="rows"] tr').slice(0, 30).map((tr) => tr.textContent),
        ranges: qa('[data-pf-range]').map((b) => b.getAttribute('aria-pressed')),
        groups: qa('[data-pf-group]').map((b) => b.getAttribute('aria-pressed')),
        flags: qa('.pf-rrow[data-pf-flag]').map((b) => b.getAttribute('aria-pressed')),
        focus: q('.pf-table').getAttribute('data-pf-focus'),
        sorts: qa('[data-pf-sort]').map((b) => b.closest('th').getAttribute('aria-sort')),
        hint: ref('qhint').hidden,
        hintText: ref('qhint').textContent,
        search: document.getElementById('pfSearch').value
    });
    let realExec;
    let execCalls;
    async function saveAs(name) {
        vName().value = name;
        vSave().click();
        await jest.advanceTimersByTimeAsync(60);
        await jest.advanceTimersByTimeAsync(1000);
    }

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 2, 25, 12, 0, 0));
        window.localStorage.clear();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        seedShipStates(P2_STATES);
        window.salesDB = cmpRows4();
        window.__renderSalesTableForTest();
        // The harness does not mount system-app-core.js, so a recording stand-in with the real helper's label sequence is
        // installed (textContent only: 50 ms busy, then the success or error label, restored after 1,000 ms).
        realExec = window.executeWithButtonAction;
        execCalls = [];
        window.executeWithButtonAction = async function (target, busy, done, cb) {
            execCalls.push([target, busy, done]);
            const btn = typeof target === 'string' ? document.getElementById(target) : target;
            const original = btn ? btn.textContent : '';
            if (btn) { btn.textContent = busy; btn.disabled = true; await new Promise((r) => setTimeout(r, 50)); }
            try {
                await cb();
                if (btn) btn.textContent = done;
            } catch (e) {
                if (btn) btn.textContent = 'ERROR: ' + (e && e.message ? e.message : 'Failed');
                throw e;
            } finally {
                if (btn) setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 1000);
            }
        };
    });
    afterEach(() => {
        jest.restoreAllMocks();
        if (dlgEl().hasAttribute('open')) dlgEl().close();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        if (realExec === undefined) delete window.executeWithButtonAction; else window.executeWithButtonAction = realExec;
    });

    test('closed by default; the button toggles through the real delegator; reopening starts closed; nothing is restored automatically', () => {
        open();
        expect(panelOpen()).toBe(false);
        expect(vOpen().getAttribute('aria-expanded')).toBe('false');
        expect(vOpen().textContent).toBe('Saved views');
        expect(vOpen().parentElement).toBe(document.getElementById('pfCompareOpenBtn').parentElement);
        expect(vOpen().parentElement.classList.contains('pf-actions')).toBe(true);
        vOpen().click();
        expect(panelOpen()).toBe(true);
        expect(vOpen().getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(vTitle());
        vOpen().click();
        expect(panelOpen()).toBe(false);
        expect(vOpen().getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(vOpen());
        vOpen().click();
        vName().value = '   ';
        vSave().click(); // a refusal message that the next open must clear
        expect(ref('views-msg').textContent).toBe(VIEW_TEXT_T.noName);
        vName().value = 'typed but not saved';
        dlgEl().close();
        open();
        expect(panelOpen()).toBe(false);
        expect(vOpen().getAttribute('aria-expanded')).toBe('false');
        expect(vName().value).toBe('');
        expect(ref('views-msg').hidden).toBe(true);
        expect(ref('views-msg').textContent).toBe('');
        dlgEl().close();
        // No auto-restore: a stored view is never applied on open (plain open and the STATZ month-bar launch shape).
        window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob([goodView({ name: 'Stored', range: 'd30', q: 'ch:ebay', flag: 'lost', group: 'channel', lens: 'gross' })]));
        open();
        const total = window.getProfitJournal().orders.length;
        expect(q('[data-pf-range="all"]').getAttribute('aria-pressed')).toBe('true');
        expect(document.getElementById('pfSearch').value).toBe('');
        expect(q('[data-pf-lens="net"]').getAttribute('aria-selected')).toBe('true');
        expect(groupBtn('none').getAttribute('aria-pressed')).toBe('true');
        expect(q('.pf-rrow[data-pf-flag="lost"]').getAttribute('aria-pressed')).toBe('false');
        expect(ref('count').textContent.startsWith(`${total} of ${total} orders`)).toBe(true);
        expect(panelOpen()).toBe(false);
        dlgEl().close();
        open({ range: 'all', query: 'month:2026-03' });
        expect(document.getElementById('pfSearch').value).toBe('month:2026-03');
        expect(q('[data-pf-range="all"]').getAttribute('aria-pressed')).toBe('true');
        expect(q('[data-pf-lens="net"]').getAttribute('aria-selected')).toBe('true');
        expect(groupBtn('none').getAttribute('aria-pressed')).toBe('true');
        expect(panelOpen()).toBe(false);
    });

    test('four states: Empty shows the form, Success the list, Error hides form and list (Close still works), a corrupt blob is Empty', () => {
        open();
        vOpen().click();
        expect(ref('views-state').hidden).toBe(false);
        expect(ref('views-state').textContent).toBe(VIEW_TEXT_T.empty);
        expect(ref('views-form').hidden).toBe(false);
        expect(vRows()).toHaveLength(0);
        vOpen().click();
        window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob([goodView({ name: 'A' }), goodView({ name: 'B' })]));
        vOpen().click(); // opening re-reads storage
        expect(vNames()).toEqual(['A', 'B']);
        expect(ref('views-state').hidden).toBe(true);
        expect(ref('views-list').hidden).toBe(false);
        expect(ref('views-form').hidden).toBe(false);
        vOpen().click();
        const g = jest.spyOn(window.Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vOpen().click();
        expect(ref('views-state').hidden).toBe(false);
        expect(ref('views-state').textContent).toBe(VIEW_TEXT_T.error);
        expect(ref('views-form').hidden).toBe(true);
        expect(ref('views-list').hidden).toBe(true);
        expect(vRows()).toHaveLength(0);
        expect(vClose().textContent).toBe('Close');
        vClose().click();
        expect(panelOpen()).toBe(false);
        expect(document.activeElement).toBe(vOpen());
        g.mockRestore();
        window.localStorage.setItem(PF.VIEWS_KEY, '{"v":1,"views":"oops"}');
        vOpen().click();
        expect(ref('views-state').textContent).toBe(VIEW_TEXT_T.empty);
        expect(ref('views-form').hidden).toBe(false);
        expect(ref('views-list').hidden).toBe(true);
    });

    test('Save view: Save view, Saving..., Saved! through the real delegator; the stored view equals the controls; the list repaints at once', async () => {
        open();
        range('d90');
        typeSearch('ch:ebay');
        groupBtn('channel').click();
        q('[data-pf-lens="gross"]').click();
        q('.pf-rrow[data-pf-flag="feesest"]').click();
        const prefBefore = window.localStorage.getItem(PREF_KEY_T);
        const before = snapshot();
        vOpen().click();
        vName().value = 'eBay 90d';
        expect(vSave().textContent).toBe('Save view');
        vSave().click();
        expect(execCalls).toEqual([['pfViewSaveBtn', 'Saving...', 'Saved!']]);
        expect(vSave().textContent).toBe('Saving...');
        await jest.advanceTimersByTimeAsync(60);
        expect(vSave().textContent).toBe('Saved!');
        expect(stored()).toEqual({ v: 1, views: [{ name: 'eBay 90d', range: 'd90', from: 0, to: 0, q: 'ch:ebay', flag: 'feesest', focus: null, group: 'channel', lens: 'gross', sort: { key: 'gross', dir: 'desc' } }] });
        expect(vNames()).toEqual(['eBay 90d']);
        expect(vRows()[0].querySelector('small').textContent).toBe('Last 90 days · Search: ch:ebay · Flag: Fees are estimates · Group: Channel · Lens: Gross Revenue (ex-tax)');
        expect(vName().value).toBe('');
        expect(ref('views-msg').hidden).toBe(false);
        expect(ref('views-msg').textContent).toBe('Saved "eBay 90d".');
        expect(ref('views-state').hidden).toBe(true);
        await jest.advanceTimersByTimeAsync(1000);
        expect(vSave().textContent).toBe('Save view');
        expect(snapshot()).toEqual(before);
        expect(window.localStorage.getItem(PREF_KEY_T)).toBe(prefBefore);
        // Custom dates and a focus are stored too.
        setCustom('2026-02-01', '2026-02-28');
        q('.pf-wrow[data-pf-focus="fees"]').click();
        await saveAs('Custom fees');
        expect(stored().views[1]).toEqual({ name: 'Custom fees', range: 'custom', from: 20260201, to: 20260228, q: 'ch:ebay', flag: 'feesest', focus: 'fees', group: 'channel', lens: 'gross', sort: { key: 'fees', dir: 'asc' } });
        expect(vNames()).toEqual(['eBay 90d', 'Custom fees']);
    });

    test('save rules: name required and cleaned, same name replaces in place, the 21st is refused before the mutex, pending search flushed, drill not saved, failed write keeps the list', async () => {
        open();
        vOpen().click();
        for (const bad of ['', '    ', '\u0000\u0007\u200B']) {
            vName().value = bad;
            vSave().click();
            await jest.advanceTimersByTimeAsync(60);
            expect(ref('views-msg').textContent).toBe(VIEW_TEXT_T.noName);
        }
        expect(execCalls).toHaveLength(0);
        expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBeNull();
        await saveAs('N'.repeat(41));
        expect(stored().views[0].name).toBe('N'.repeat(40));
        range('ytd');
        await saveAs('Alpha');
        expect(ref('views-msg').textContent).toBe('Saved "Alpha".');
        range('d30');
        await saveAs('ALPHA');
        expect(stored().views.map((v) => [v.name, v.range])).toEqual([['N'.repeat(40), 'all'], ['ALPHA', 'd30']]);
        expect(ref('views-msg').textContent).toBe('Saved "ALPHA" (replaced the view with that name).');
        expect(vNames()).toEqual(['N'.repeat(40), 'ALPHA']);
        // At 20 views a new name is refused before the mutex runs; replacing one still works.
        window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob(Array.from({ length: 20 }, (_, i) => goodView({ name: 'V' + i }))));
        execCalls.length = 0;
        vName().value = 'Twenty-one';
        vSave().click();
        await jest.advanceTimersByTimeAsync(60);
        expect(ref('views-msg').textContent).toBe(VIEW_TEXT_T.full);
        expect(execCalls).toHaveLength(0);
        expect(stored().views).toHaveLength(20);
        expect(vName().value).toBe('Twenty-one');
        expect(vRows()).toHaveLength(20); // the refusal repaints the list it read
        await saveAs('v3');
        expect(stored().views).toHaveLength(20);
        expect(stored().views[3]).toMatchObject({ name: 'v3', range: 'd30' });
        expect(ref('views-msg').textContent).toBe('Saved "v3" (replaced the view with that name).');
        // A search typed inside the 150 ms window is flushed into the saved view.
        window.localStorage.removeItem(PF.VIEWS_KEY);
        typePending('ch:etsy');
        await saveAs('Pending');
        expect(stored().views[0].q).toBe('ch:etsy');
        expect(ref('crumbs').textContent).toContain('ch:etsy');
        // A misspelled filter is saved as typed; after Apply the hint shows again and Export pauses as before.
        typeSearch('chanel:ebay');
        await saveAs('Typo');
        expect(stored().views[1].q).toBe('chanel:ebay');
        q('[data-click="click_pfClearAll"]').click();
        expect(ref('qhint').hidden).toBe(true);
        expect(panelOpen()).toBe(true);
        vBtn(1, 'Apply').click();
        expect(ref('qhint').hidden).toBe(false);
        expect(ref('qhint').textContent).toContain('chanel:ebay');
        execCalls.length = 0;
        await window.click_pfExportCsv();
        expect(execCalls).toHaveLength(0);
        expect(ref('status-text').textContent).toBe('Fix or remove the highlighted search filter first.');
        // A drill present at save time is not saved, and the message says so.
        vOpen().click();
        q('[data-click="click_pfClearAll"]').click();
        groupBtn('channel').click();
        pivotButtons().find((b) => b.textContent === 'Web').click();
        expect(ref('crumbs').textContent).toContain('Group: Channel');
        await saveAs('Drilled');
        expect(ref('views-msg').textContent).toBe('Saved "Drilled". ' + VIEW_TEXT_T.drill);
        const drilled = stored().views.find((v) => v.name === 'Drilled');
        expect(Object.keys(drilled)).toEqual(VIEW_KEYS_T);
        expect(drilled).toMatchObject({ group: 'channel', q: '' });
        // A failed write: fixed message, the button shows its error state, the list and storage are unchanged.
        const storedBefore = window.localStorage.getItem(PF.VIEWS_KEY);
        const namesBefore = vNames();
        jest.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
        vName().value = 'Will fail';
        vSave().click();
        await jest.advanceTimersByTimeAsync(60);
        expect(vSave().textContent).toMatch(/^ERROR/);
        expect(ref('views-msg').textContent).toBe(VIEW_TEXT_T.writeFail);
        expect(vNames()).toEqual(namesBefore);
        window.Storage.prototype.setItem.mockRestore();
        expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBe(storedBefore);
        await jest.advanceTimersByTimeAsync(1000);
        expect(vSave().textContent).toBe('Save view');
    });

    /** Sets the controls by hand through the real buttons (the same handlers a person clicks). */
    function setByHand(spec) {
        q(`[data-pf-lens="${spec.lens}"]`).click();
        if (spec.range === 'custom') setCustom(keyText(spec.from), keyText(spec.to)); else range(spec.range);
        typeSearch(spec.q);
        if (spec.flag) q(`.pf-rrow[data-pf-flag="${spec.flag}"]`).click();
        groupBtn(spec.group).click();
        if (spec.focus) q(`.pf-wrow[data-pf-focus="${spec.focus}"]`).click();
        const want = spec.sort.dir === 'asc' ? 'ascending' : 'descending';
        const sortNow = () => q(`[data-pf-sort="${spec.sort.key}"]`).closest('th').getAttribute('aria-sort');
        for (let i = 0; i < 2 && sortNow() !== want; i++) q(`[data-pf-sort="${spec.sort.key}"]`).click();
        expect(sortNow()).toBe(want);
        expect(q('.pf-table').getAttribute('data-pf-focus')).toBe(spec.focus || 'none');
    }
    /** Clear all, no grouping and a different lens: the screen no longer shows the view. */
    function resetControls(spec) {
        q('[data-click="click_pfClearAll"]').click();
        groupBtn('none').click();
        q(`[data-pf-lens="${spec.lens === 'roc' ? 'cogs' : 'roc'}"]`).click();
    }
    const HAND_FOCUS = ['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net'];
    const HAND_QUERIES = ['', 'ebay', 'ch:ebay', 'ch:web', 'net:<0', 'state:tx', 'fx', 'chanel:ebay', 'net:>10 ch:web'];
    const HAND_PICKED = [
        { lens: 'net', range: 'all', from: 0, to: 0, q: '', flag: null, group: 'none', focus: null, sort: { key: 'net', dir: 'asc' } },
        { lens: 'gross', range: 'd90', from: 0, to: 0, q: 'ch:ebay', flag: null, group: 'channel', focus: null, sort: { key: 'gross', dir: 'desc' } },
        { lens: 'net', range: 'ytd', from: 0, to: 0, q: '', flag: 'lost', group: 'month', focus: null, sort: { key: 'date', dir: 'desc' } },
        { lens: 'cogs', range: 'custom', from: 20260201, to: 20260228, q: '', flag: null, group: 'product', focus: 'cogs', sort: { key: 'cogs', dir: 'asc' } },
        { lens: 'roc', range: 'qtd', from: 0, to: 0, q: 'net:<0', flag: null, group: 'type', focus: 'fees', sort: { key: 'fees', dir: 'desc' } },
        { lens: 'unit', range: 'lq', from: 0, to: 0, q: '', flag: 'feesest', group: 'state', focus: null, sort: { key: 'order', dir: 'asc' } },
        { lens: 'net', range: 'd30', from: 0, to: 0, q: 'state:tx', flag: null, group: 'none', focus: 'postage', sort: { key: 'postage', dir: 'asc' } },
        { lens: 'gross', range: 'all', from: 0, to: 0, q: 'chanel:ebay', flag: null, group: 'channel', focus: null, sort: { key: 'gross', dir: 'asc' } },
        { lens: 'net', range: 'custom', from: 20251201, to: 20260325, q: 'fx', flag: 'nolabel', group: 'channel', focus: null, sort: { key: 'channel', dir: 'desc' } },
        { lens: 'cogs', range: 'ytd', from: 0, to: 0, q: 'net:>10 ch:web', flag: 'drift', group: 'state', focus: 'net', sort: { key: 'net', dir: 'desc' } },
        { lens: 'roc', range: 'all', from: 0, to: 0, q: '', flag: 'unknowntype', group: 'type', focus: 'charges', sort: { key: 'charges', dir: 'desc' } },
        { lens: 'unit', range: 'd90', from: 0, to: 0, q: 'ebay', flag: 'taxcostonly', group: 'month', focus: null, sort: { key: 'flags', dir: 'asc' } }
    ];
    function randomHandSpec(rand) {
        const pick = (arr) => arr[Math.floor(rand() * arr.length)];
        const r = pick(T_RANGES);
        let from = 0; let to = 0;
        if (r === 'custom') {
            const a = pick([20251201, 20251215, 20260101, 20260201, 20260215]);
            const b = pick([20260131, 20260228, 20260310, 20260325]);
            from = Math.min(a, b); to = Math.max(a, b);
        }
        const focus = rand() < 0.4 ? pick(HAND_FOCUS) : null;
        const sort = focus ? { key: focus, dir: pick(['asc', 'desc']) } : { key: pick(T_SORT), dir: pick(['asc', 'desc']) };
        return { lens: pick(T_LENS), range: r, from, to, q: pick(HAND_QUERIES), flag: rand() < 0.4 ? pick(PF.FLAG_KEYS) : null, group: pick(PF.GROUP_KEYS), focus, sort };
    }

    test('Apply equals setting the controls by hand: 12 hand-picked and 30 seeded combinations, through Save view and through plain stored JSON', async () => {
        open();
        const rand = mulberry32(5503);
        const specs = HAND_PICKED.concat(Array.from({ length: 30 }, () => randomHandSpec(rand)));
        for (const spec of specs) {
            window.localStorage.removeItem(PF.VIEWS_KEY);
            resetControls(spec);
            setByHand(spec);
            const handSet = snapshot();
            if (!panelOpen()) vOpen().click();
            await saveAs('Combo');
            const expectView = { name: 'Combo', range: spec.range, from: spec.from, to: spec.to, q: spec.q, flag: spec.flag, focus: spec.focus, group: spec.group, lens: spec.lens, sort: spec.sort };
            expect(stored().views).toEqual([expectView]);
            resetControls(spec);
            expect(snapshot()).not.toEqual(handSet);
            vBtn(0, 'Apply').click();
            expect(snapshot()).toEqual(handSet);
            // The load path: the same view written straight into storage as plain JSON.
            window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob([{ ...expectView, name: 'Plain JSON' }]));
            resetControls(spec);
            vOpen().click();
            expect(vNames()).toEqual(['Plain JSON']);
            vBtn(0, 'Apply').click();
            expect(snapshot()).toEqual(handSet);
        }
    }, 60000); // 42 combinations, each through two full repaints, a timed save and two applies

    test('Apply details: a pending search never wins, drill and Custom panel reset, Compare and Tax repaint, preferences untouched, focus and status, State reads ship-to states, wait note without a journal', async () => {
        const realOpen = window.open;
        window.open = jest.fn(() => null);
        try {
            window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob([
                goodView({ name: 'YTD eBay', range: 'ytd', q: 'ch:ebay', flag: null, group: 'none', lens: 'gross', sort: { key: 'gross', dir: 'desc' } }),
                goodView({ name: 'By state', range: 'all', q: '', flag: null, group: 'state', lens: 'net', sort: { key: 'net', dir: 'asc' } })
            ]));
            open();
            q('[data-pf-lens="cogs"]').click();
            const prefText = window.localStorage.getItem(PREF_KEY_T);
            vOpen().click();
            const input = document.getElementById('pfSearch');
            typePending('zzz');
            vBtn(0, 'Apply').click();
            expect(input.value).toBe('ch:ebay');
            expect(panelOpen()).toBe(false);
            expect(vOpen().getAttribute('aria-expanded')).toBe('false');
            expect(document.activeElement).toBe(vOpen());
            expect(ref('status').hidden).toBe(false);
            expect(ref('status-text').textContent).toBe('Applied saved view "YTD eBay".');
            jest.advanceTimersByTime(500);
            expect(input.value).toBe('ch:ebay');
            expect(ref('crumbs').textContent).toContain('ch:ebay');
            expect(ref('crumbs').textContent).not.toContain('zzz');
            expect(window.localStorage.getItem(PREF_KEY_T)).toBe(prefText);
            const countAfter = ref('count').textContent;
            window.click_pfPrintPnl(); // flushes the search box first: the scope must not move
            expect(ref('count').textContent).toBe(countAfter);
            // A drill and an open, half-filled Custom panel are reset.
            groupBtn('channel').click();
            pivotButtons().find((b) => b.textContent === 'eBay').click();
            expect(ref('crumbs').textContent).toContain('Group: Channel');
            q('[data-pf-range="custom"]').click();
            document.getElementById('pfRangeFrom').value = '2026-01-05';
            vOpen().click();
            vBtn(0, 'Apply').click();
            expect(ref('crumbs').textContent).not.toContain('Group:');
            expect(groupBtn('none').getAttribute('aria-pressed')).toBe('true');
            expect(ref('range-panel').hidden).toBe(true);
            expect(document.getElementById('pfRangeFrom').value).toBe('');
            expect(q('[data-pf-range="custom"]').getAttribute('aria-expanded')).toBe('false');
            // COMPARE PERIODS open repaints for the view's range; TAX BY STATE stays open.
            range('d30');
            document.getElementById('pfCompareOpenBtn').click();
            document.getElementById('pfTaxOpenBtn').click();
            expect(ref('cmp-win-cur').textContent).toContain('Last 30 days');
            vOpen().click();
            vBtn(0, 'Apply').click();
            expect(ref('cmp-panel').hidden).toBe(false);
            expect(ref('cmp-win-cur').textContent).toBe('This period (Year to date): 2026-01-01 to 2026-03-25, 84 days');
            expect(ref('tax-panel').hidden).toBe(false);
            expect(window.localStorage.getItem(PREF_KEY_T)).toBe(prefText);
            document.getElementById('pfCompareCloseBtn').click();
            document.getElementById('pfTaxCloseBtn').click();
            // Group State reads the ship-to states like the group button does when they are not loaded.
            await flushPromises();
            window.__resetSalesOrderShipStatesForTest();
            const reader = jest.fn(async () => ({ ok: true, skipped: 'covered' }));
            window.refreshSalesOrderShipStates = reader;
            vOpen().click();
            vBtn(1, 'Apply').click();
            await flushPromises();
            expect(reader).toHaveBeenCalledTimes(1);
            expect(groupBtn('state').getAttribute('aria-pressed')).toBe('true');
            seedShipStates(P2_STATES);
            // Without a journal, Apply shows the fixed wait note and changes nothing; Save still works.
            vOpen().click();
            const scopeBefore = [input.value, qa('[data-pf-range]').map((b) => b.getAttribute('aria-pressed')).join(',')];
            window.processedSalesDB = [{ get order_id() { throw new Error('boom'); } }];
            window.dispatchEvent(new window.Event('neogleamz:processed-sales'));
            vBtn(0, 'Apply').click();
            expect(ref('views-msg').textContent).toBe(VIEW_TEXT_T.wait);
            expect(panelOpen()).toBe(true);
            expect([input.value, qa('[data-pf-range]').map((b) => b.getAttribute('aria-pressed')).join(',')]).toEqual(scopeBefore);
            await saveAs('While loading');
            expect(stored().views.map((v) => v.name)).toEqual(['YTD eBay', 'By state', 'While loading']);
        } finally {
            window.open = realOpen;
        }
    });

    test('Delete: Deleting..., Deleted!; repaint by index; focus to the title; duplicate names delete independently; bad indexes and busy clicks ignored; failed write keeps the list', async () => {
        window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob([goodView({ name: 'A' }), goodView({ name: 'Same' }), goodView({ name: 'Same', lens: 'cogs', sort: { key: 'cogs', dir: 'asc' } }), goodView({ name: 'Z' })]));
        open();
        vOpen().click();
        expect(vNames()).toEqual(['A', 'Same', 'Same', 'Z']);
        const del = vBtn(2, 'Delete');
        expect(del.textContent).toBe('Delete');
        expect(del.classList.contains('btn-red')).toBe(true);
        expect(vBtn(2, 'Apply').classList.contains('btn-blue')).toBe(true);
        expect(del.parentElement.classList.contains('pf-actions')).toBe(true);
        del.click();
        expect(execCalls).toEqual([[del, 'Deleting...', 'Deleted!']]);
        expect(del.textContent).toBe('Deleting...');
        await jest.advanceTimersByTimeAsync(60);
        expect(del.textContent).toBe('Deleted!');
        expect(vNames()).toEqual(['A', 'Same', 'Z']);
        expect(stored().views.map((v) => [v.name, v.lens])).toEqual([['A', 'gross'], ['Same', 'gross'], ['Z', 'gross']]);
        expect(ref('views-msg').textContent).toBe('Deleted "Same".');
        expect(document.activeElement).toBe(vTitle());
        await jest.advanceTimersByTimeAsync(1000);
        // Missing, negative, fractional, NaN, text and out-of-range indexes change nothing and never throw.
        const storedBefore = window.localStorage.getItem(PF.VIEWS_KEY);
        const mk = (v) => { const b = document.createElement('button'); if (v !== undefined) b.setAttribute('data-pf-vidx', v); return b; };
        expect(() => {
            [undefined, '-1', '1.5', 'NaN', 'abc', '', ' 1', '3', '99', '1e0', '0x1'].forEach((v) => {
                window.click_pfViewDelete(mk(v));
                window.click_pfViewApply(mk(v));
            });
            window.click_pfViewDelete(null); window.click_pfViewApply(null);
            window.click_pfViewDelete({}); window.click_pfViewApply({});
            window.click_pfViewDelete(); window.click_pfViewApply();
        }).not.toThrow();
        await jest.advanceTimersByTimeAsync(1100);
        expect(execCalls).toHaveLength(1);
        expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBe(storedBefore);
        expect(vNames()).toEqual(['A', 'Same', 'Z']);
        expect(panelOpen()).toBe(true);
        // A second click while one is running is ignored (Delete, Apply and Save alike).
        const rangesBefore = qa('[data-pf-range]').map((b) => b.getAttribute('aria-pressed')).join(',');
        vBtn(0, 'Delete').click();
        vBtn(1, 'Delete').click();
        vBtn(1, 'Apply').click();
        vName().value = 'During delete';
        vSave().click();
        expect(execCalls).toHaveLength(2);
        expect(panelOpen()).toBe(true);
        await jest.advanceTimersByTimeAsync(60);
        await jest.advanceTimersByTimeAsync(1000);
        expect(vNames()).toEqual(['Same', 'Z']);
        expect(qa('[data-pf-range]').map((b) => b.getAttribute('aria-pressed')).join(',')).toBe(rangesBefore);
        // A failed write leaves the list as it was and shows the fixed message.
        const storedNow = window.localStorage.getItem(PF.VIEWS_KEY);
        jest.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
        vBtn(0, 'Delete').click();
        await jest.advanceTimersByTimeAsync(60);
        expect(vNames()).toEqual(['Same', 'Z']);
        expect(ref('views-msg').textContent).toBe(VIEW_TEXT_T.deleteFail);
        window.Storage.prototype.setItem.mockRestore();
        expect(window.localStorage.getItem(PF.VIEWS_KEY)).toBe(storedNow);
        await jest.advanceTimersByTimeAsync(1000);
    });

    test('stored text stays text: hostile names and search text appear via textContent only, never as markup, attributes or tokens', () => {
        const HOSTILE = ['<img src=x onerror=alert(1)>', '"><script>x</script>', "' onmouseover='x"];
        window.localStorage.setItem(PF.VIEWS_KEY, viewsBlob(HOSTILE.map((h) => goodView({ name: h, q: h }))));
        open();
        const imgBefore = qa('img').length;
        vOpen().click();
        expect(vNames()).toEqual(HOSTILE);
        const list = ref('views-list');
        expect(list.querySelectorAll('img, script, form, a, iframe, svg')).toHaveLength(0);
        vRows().forEach((li, i) => {
            expect(li.querySelector('small').textContent).toContain('Search: ' + PF.normalizeQuery(HOSTILE[i]));
            expect(vBtn(i, 'Apply').getAttribute('aria-label')).toBe('Apply saved view ' + HOSTILE[i]);
            expect(vBtn(i, 'Delete').getAttribute('aria-label')).toBe('Delete saved view ' + HOSTILE[i]);
        });
        Array.from(list.querySelectorAll('*')).concat([list]).forEach((node) => {
            Array.from(node.attributes).forEach((a) => {
                expect(['id', 'class', 'type', 'data-click', 'data-pf-vidx', 'aria-label', 'data-pf-ref', 'hidden']).toContain(a.name);
                if (a.name === 'aria-label') return;
                HOSTILE.forEach((h) => expect(a.value).not.toContain(h));
                expect(a.value).not.toMatch(/[<>"']/);
                if (a.name === 'data-pf-vidx') expect(a.value).toMatch(/^\d+$/);
                if (a.name === 'data-click') expect(['click_pfViewApply', 'click_pfViewDelete']).toContain(a.value);
            });
        });
        vBtn(0, 'Apply').click();
        expect(document.getElementById('pfSearch').value).toBe(PF.normalizeQuery(HOSTILE[0]));
        expect(qa('img')).toHaveLength(imgBefore);
        expect(ref('status-text').textContent).toBe('Applied saved view "' + HOSTILE[0] + '".');
    });

    test('Close (red) returns focus; Escape and cancel close only the panel first; the full ladder is Custom, Compare, Saved views, Tax, drill, search, dialog', () => {
        open();
        expect(vClose().textContent).toBe('Close');
        expect(vClose().classList.contains('btn-red')).toBe(true);
        vOpen().click();
        vClose().click();
        expect(panelOpen()).toBe(false);
        expect(document.activeElement).toBe(vOpen());
        const shell = ref('shell');
        vOpen().click();
        keydown(shell, 'Escape');
        expect(panelOpen()).toBe(false);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        expect(document.activeElement).toBe(vOpen());
        keydown(shell, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);

        open();
        vOpen().click();
        jest.advanceTimersByTime(200); // past the 80 ms keydown guard
        const c1 = new window.Event('cancel', { cancelable: true });
        dlgEl().dispatchEvent(c1);
        expect(c1.defaultPrevented).toBe(true);
        expect(panelOpen()).toBe(false);
        expect(dlgEl().hasAttribute('open')).toBe(true);
        const c2 = new window.Event('cancel', { cancelable: true });
        dlgEl().dispatchEvent(c2);
        expect(c2.defaultPrevented).toBe(false);
        dlgEl().close();

        open();
        const s = ref('shell');
        typeSearch('fx');
        groupBtn('channel').click();
        pivotButtons().find((b) => b.textContent === 'Web').click();
        document.getElementById('pfTaxOpenBtn').click();
        vOpen().click();
        document.getElementById('pfCompareOpenBtn').click();
        q('[data-pf-range="custom"]').click();
        expect(ref('range-panel').hidden).toBe(false);
        expect(ref('cmp-panel').hidden).toBe(false);
        expect(panelOpen()).toBe(true);
        expect(ref('tax-panel').hidden).toBe(false);
        keydown(s, 'Escape');
        expect(ref('range-panel').hidden).toBe(true);
        expect(ref('cmp-panel').hidden).toBe(false);
        keydown(s, 'Escape');
        expect(ref('cmp-panel').hidden).toBe(true);
        expect(panelOpen()).toBe(true);
        keydown(s, 'Escape');
        expect(panelOpen()).toBe(false);
        expect(document.activeElement).toBe(vOpen());
        expect(ref('tax-panel').hidden).toBe(false);
        keydown(s, 'Escape');
        expect(ref('tax-panel').hidden).toBe(true);
        expect(ref('crumbs').textContent).toContain('Group: Channel');
        keydown(s, 'Escape');
        expect(ref('crumbs').textContent).not.toContain('Group:');
        expect(document.getElementById('pfSearch').value).toBe('fx');
        keydown(s, 'Escape');
        expect(document.getElementById('pfSearch').value).toBe('');
        expect(dlgEl().hasAttribute('open')).toBe(true);
        keydown(s, 'Escape');
        expect(dlgEl().hasAttribute('open')).toBe(false);
    });

    test('keyboard: Enter in the name box presses Save view once; Enter elsewhere does not save; j, k and / typed in the name box do nothing else', async () => {
        open();
        vOpen().click();
        vName().value = 'Enter view';
        const ev = keydown(vName(), 'Enter');
        expect(ev.defaultPrevented).toBe(true);
        expect(execCalls).toHaveLength(1);
        await jest.advanceTimersByTimeAsync(60);
        await jest.advanceTimersByTimeAsync(1000);
        expect(stored().views.map((v) => v.name)).toEqual(['Enter view']);
        vName().value = 'Other';
        keydown(vTitle(), 'Enter');
        await jest.advanceTimersByTimeAsync(1100);
        expect(execCalls).toHaveLength(1);
        expect(stored().views).toHaveLength(1);
        const activeRows = () => qa('tbody[data-pf-ref="rows"] tr.pf-row').map((tr) => tr.getAttribute('tabindex')).join(',');
        const rowsBefore = activeRows();
        vName().focus();
        ['j', 'k', '/'].forEach((k) => expect(keydown(vName(), k).defaultPrevented).toBe(false));
        expect(document.activeElement).toBe(vName());
        expect(activeRows()).toBe(rowsBefore);
    });

    test('views survive closing and reopening; Print P&L and Copy summary never contain a view name (sources never mention views)', async () => {
        open();
        vOpen().click();
        await saveAs('Keep me xyzzy');
        dlgEl().close();
        open();
        vOpen().click();
        expect(vNames()).toEqual(['Keep me xyzzy']);
        const createDOMPurify = require('dompurify');
        window.DOMPurify = createDOMPurify(window);
        const realOpen = window.open;
        const realClip = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard');
        const written = [];
        const fakeWin = { document: { write: (s) => written.push(s), close: jest.fn(), title: '' }, print: jest.fn() };
        const writeText = jest.fn(() => Promise.resolve());
        window.open = jest.fn(() => fakeWin);
        Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
        try {
            window.click_pfPrintPnl();
            expect(written).toHaveLength(1);
            expect(written[0]).not.toContain('xyzzy');
            qa('tbody[data-pf-ref="rows"] tr.pf-row')[0].querySelector('td').click();
            q('[data-click="click_pfCopySummary"]').click();
            await Promise.resolve(); await Promise.resolve();
            expect(writeText).toHaveBeenCalledTimes(1);
            expect(writeText.mock.calls[0][0]).not.toContain('xyzzy');
        } finally {
            window.open = realOpen;
            if (realClip) Object.defineProperty(window.navigator, 'clipboard', realClip); else delete window.navigator.clipboard;
            delete window.DOMPurify;
        }
        expect(moduleFnSrc('buildPrintBody').length).toBeGreaterThan(0);
        expect(moduleFnSrc('buildPrintBody')).not.toMatch(/views|savedView|VIEW_|vidx|viewName/);
        const copyStart = MODULE_SRC.indexOf('window.click_pfCopySummary = function');
        const copySrc = MODULE_SRC.slice(copyStart, MODULE_SRC.indexOf('\n    };', copyStart));
        expect(copySrc.length).toBeGreaterThan(50);
        expect(copySrc).not.toMatch(/views|savedView|VIEW_|vidx|viewName/);
    });
});
