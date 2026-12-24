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

const LIVE_COST = { A: 20.00, B: 10.00, C: 25.00 };
let PF;

beforeAll(() => {
    document.body.innerHTML = PF_BLOCK + '<div id="salesTableWrap"></div><div id="statStatzRev">--</div><div id="statStatzNet">--</div><div id="statStatzRoi">--</div><div id="statStatzAvgProf">--</div><div id="statStatzRawExp">--</div><div id="statOrderzTotal"></div><div id="statOrderzUnits"></div><div id="statOrderzShopify"></div><div id="statOrderzAon"></div><div id="statOrderzBurden"></div>' + HUB_LABEL_ROW;
    window.sysLog = jest.fn();
    window.currentSalesSort = { column: 'd', direction: 'desc' };
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn((name) => LIVE_COST[name] || 0);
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
    'FX-11': () => [line({ transaction_type: 'Warranty', actual_sale_price: 100, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10, sale_date: '2026-03-22' })]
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

    test('RESIDUAL entry is always emitted last and is zero for every fixture except FX-11', () => {
        Object.keys(FX).forEach((id) => {
            const j = PF.buildProfitJournal(processRows(rawRows([id])));
            expect(j.entries[j.entries.length - 1].bucket).toBe('RESIDUAL');
            expect(j.orders[0].cents.residual).toBe(id === 'FX-11' ? 10000 : 0);
        });
    });

    test('plan 9.2 expected cents: FX-1, FX-7, FX-11', () => {
        const fx1 = PF.buildProfitJournal(processRows(rawRows(['FX-1']))).orders[0];
        expect(fx1.cents).toEqual({ charges: 10300, refunds: 0, taxPassthrough: -500, gross: 9800, fees: -329, postage: -650, cogs: -2000, net: 6821, residual: 0 });
        expect(fx1.basis).toEqual({ fees: 'Estimated', postage: 'Recorded', cogs: 'Snapshot' });
        const fx7 = PF.buildProfitJournal(processRows(rawRows(['FX-7']))).orders[0];
        expect(fx7.cents).toEqual({ charges: 11400, refunds: -3000, taxPassthrough: -442, gross: 7958, fees: -361, postage: -600, cogs: -2000, net: 4997, residual: 0 });
        const fx11 = PF.buildProfitJournal(processRows(rawRows(['FX-11']))).orders[0];
        expect(fx11.flags).toEqual(expect.arrayContaining(['noreconcile']));
        expect(fx11.cents.gross).toBe(0);
        expect(fx11.cents.net).toBe(8180);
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
        const base = processRows(rawRows(GLOBAL_IDS.concat(['FX-11'])));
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
    beforeAll(() => { j = PF.buildProfitJournal(processRows(rawRows(GLOBAL_IDS.concat(['FX-11'])))); });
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
        expect(templates).toHaveLength(3);
        templates.forEach((t) => {
            const inner = t.replace(/^<template[^>]*>/, '');
            expect(inner).not.toMatch(/\sid\s*=/);
        });
        const closeButtons = PF_BLOCK.match(/<button[^>]*click_pfClose(Xray)?"[^>]*>[^<]*<\/button>/g) || [];
        expect(closeButtons).toHaveLength(2);
        closeButtons.forEach((b) => { expect(b).toMatch(/>Close( X-Ray)?<\/button>/); expect(b).toMatch(/btn-red/); });
        expect(PF_BLOCK).not.toMatch(/[✕×]|&times;/);
    });
    test('every data-click / data-input token in the PF markup and module has a delegator case and a window handler', () => {
        const tokens = new Set([...(PF_BLOCK.match(/data-(?:click|input)="([a-zA-Z_]+)"/g) || []).map((m) => m.split('"')[1])]);
        (MODULE_SRC.match(/'(click_pf[A-Za-z]+)'/g) || []).forEach((m) => tokens.add(m.replace(/'/g, '')));
        expect(tokens.size).toBeGreaterThanOrEqual(19);
        expect(tokens.has('click_pfSaveLabelCost')).toBe(true); // B4e Label cost box
        expect(tokens.has('click_pfMarkNoLabel')).toBe(true);
        tokens.forEach((t) => {
            expect(DELEGATOR_SRC).toContain(`case '${t}':`);
            expect(typeof window[t]).toBe('function');
        });
        const cases = (DELEGATOR_SRC.match(/case '(?:click|input)_pf[A-Za-z]+':/g) || []);
        expect(cases).toHaveLength(20); // 19 click + 1 input
        expect(new Set(cases).size).toBe(20);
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
        window.salesDB = rawRows(GLOBAL_IDS.concat(['FX-11']));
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
        // Closes n/N reflects the one non-reconciling order (FX-11).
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
        typeSearch('fx-11');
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
describe('Performance (asserted at 3x the plan budget; measured values are reported)', () => {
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

    test('journal build: 91 rows <= 150 ms, 20,000 rows <= 4.5 s; search <= 450 ms; sort/scope timing reported', () => {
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
        expect(ms91).toBeLessThanOrEqual(150);
        expect(ms20k).toBeLessThanOrEqual(4500);
        expect(msSearch).toBeLessThanOrEqual(450);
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

    test('if the dialog cannot open (returns false) the hub falls back to the legacy report, never a dead click', () => {
        openSpy.mockReturnValue(false);
        window.generateReport_statRevenuezGross = () => '<p>legacy gross</p>';
        const el = row('statRevenuezGross');
        window.openKPIReport(el);
        expect(document.getElementById('kpiReportModal').style.display).toBe('flex');
        jest.advanceTimersByTime(60);
        expect(document.getElementById('kpiReportContent').textContent).toContain('legacy gross');
        el.remove();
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
        const j = J(rawRows(GLOBAL_IDS.concat(['FX-11'])));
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
