/**
 * @jest-environment jsdom
 *
 * STATZ pane (PROFIT FORENSICZ Phase 2, B3.2): compact profit bridge card, monthly trends chart, the four
 * pane states (Loading / Error / Empty / Success) and the zero-refresh repaint listener.
 * Loads the REAL engine, the REAL sales-module.js (classic script, so window.salesEngineTotals and
 * window.processedSalesDB are real), the REAL profit-forensicz-module.js and the REAL analytics-module.js.
 * Chart.js is replaced by a recording stub (every config, every destroy() call, Chart.getChart registry).
 * Plan: docs/plans/feat-profit-forensicz-phase-2-pass3.md (Step 1b).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const INDEX_HTML = read('index.html');
const ANALYTICS_SRC = read('assets/js/analytics-module.js');

const LIVE_COST = { A: 20.00, B: 10.00 };
const HOSTILE = '<img src=x onerror=window.__pwn=1>';
const MONTH_LABEL = /^\d{4}-\d{2}$|^Undated$/;
const DAY_LABEL = /^\d{4}-\d{2}-\d{2}$|^Unknown$/;
const BRIDGE_ERROR = 'Profit bridge unavailable. Showing engine totals.';

/** Recording Chart.js stub: destroy() unregisters the instance, as the real library does. */
class ChartStub {
    constructor(canvas, config) {
        this.canvas = canvas;
        this.config = config;
        this.destroyed = false;
        ChartStub.all.push(this);
        ChartStub.registry.set(canvas, this);
    }
    destroy() {
        ChartStub.destroyCalls.push(this.canvas && this.canvas.id);
        this.destroyed = true;
        if (ChartStub.registry.get(this.canvas) === this) ChartStub.registry.delete(this.canvas);
    }
    update() {}
    static getChart(canvas) { return ChartStub.registry.get(canvas); }
}
ChartStub.all = [];
ChartStub.destroyCalls = [];
ChartStub.registry = new Map();

const PANE = '<div id="paneSalezAnalyticz" style="display:flex">' +
    '<div id="kpiTotalRev">$0.00</div><div id="kpiTotalProfit">$0.00</div><div id="kpiRawInv"></div><div id="kpiBuiltInv"></div>' +
    '<h4 id="trendsChartTitle">Revenue vs. Profit Trends</h4><canvas id="trendsChart"></canvas>' +
    '<div id="statzCompactWalk" role="region" aria-label="Profit bridge"></div>' +
    '<canvas id="expenseDoughnut"></canvas><div id="analyticsTableWrap"></div>' +
    '</div>' +
    '<div id="salesTableWrap"></div><div id="statStatzRev">--</div><div id="statStatzNet">--</div><div id="statStatzRoi">--</div>' +
    '<div id="statStatzAvgProf">--</div><div id="statStatzRawExp">--</div><div id="statOrderzTotal"></div><div id="statOrderzUnits"></div>' +
    '<div id="statOrderzShopify"></div><div id="statOrderzAon"></div><div id="statOrderzBurden"></div>';

let PF;
let listenerRegistrations = 0;

beforeAll(() => {
    document.body.innerHTML = PANE;
    window.sysLog = jest.fn();
    window.currentSalesSort = { column: 'd', direction: 'desc' };
    window.Chart = ChartStub;
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn((name) => LIVE_COST[name] || 0);
    window.eval(read('assets/js/sales-module.js') + '\n;window.__renderSalesTableForTest = renderSalesTable;');
    require('../assets/js/profit-forensicz-module.js');
    PF = window.ProfitForensicz;
    // Globals analytics-module.js reads (same set as tests/ledger-backfill.test.js plus the matrix helpers).
    window.catalogCache = {};
    window.inventoryDB = {};
    window.productsDB = {};
    window.isSubassemblyDB = {};
    window.getEngineLiveMsrp = () => 0;
    window.applyTableInteractivity = () => {};
    window.currentAnalyticsSort = { column: 'n', direction: 'asc' };
    window.isResizing = false;
    window.saveSort = jest.fn();
    window.pfUnavailableToast = jest.fn();
    const spy = jest.spyOn(window, 'addEventListener');
    window.eval(ANALYTICS_SRC + '\n;window.__paintPane = renderAnalyticsDashboard;');
    listenerRegistrations = spy.mock.calls.filter((c) => c[0] === 'neogleamz:processed-sales').length;
    spy.mockRestore();
});

let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-0000-0000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#P', line_item_id: null, transaction_type: 'Standard', Source: 'web',
        fulfillment_status: 'fulfilled', lineitem_fulfillment_status: 'fulfilled', 'Outstanding Balance': 0,
        internal_recipe_name: 'A', storefront_sku: 'SKU-A', qty_sold: 1, actual_sale_price: 0, discount_amount: 0,
        shipping: 0, taxes: 0, total: 0, refunded_amount: 0, actual_shipping_cost: 0, cogs_at_sale: null,
        sale_date: '2026-03-01',
        ...over
    };
}
/** Three months, one undated order and one hostile product name (fed through the real renderSalesTable). */
function paneRows() {
    return [
        line({ order_id: '#S-1', sale_date: '2026-01-15', actual_sale_price: 100, total: 100, cogs_at_sale: 20, actual_shipping_cost: 5 }),
        line({ order_id: '#S-2', sale_date: '2026-02-10', internal_recipe_name: 'B', actual_sale_price: 80, shipping: 8, taxes: 4, total: 92, cogs_at_sale: 10, actual_shipping_cost: 6 }),
        line({ order_id: '#S-3', sale_date: '2026-02-20', internal_recipe_name: HOSTILE, storefront_sku: HOSTILE, actual_sale_price: 60, total: 60, cogs_at_sale: 15, actual_shipping_cost: 5 }),
        line({ order_id: '#S-4', sale_date: '2026-03-05', actual_sale_price: 50, total: 50, cogs_at_sale: 10, actual_shipping_cost: 5 }),
        line({ order_id: '#S-5', sale_date: '2026-03-09', actual_sale_price: 45.55, total: 45.55, cogs_at_sale: 9.99, actual_shipping_cost: 4.44 }),
        line({ order_id: '#S-U', sale_date: null, actual_sale_price: 40, total: 40, cogs_at_sale: 10, actual_shipping_cost: 5 })
    ];
}
/** Orders whose ids are Object.prototype names, plus a garbage date (journal path only, see the monthly test). */
function protoRows() {
    return [
        line({ order_id: '__proto__', sale_date: '2026-03-12', actual_sale_price: 33.33, total: 33.33, cogs_at_sale: 7.77, actual_shipping_cost: 3.33 }),
        line({ order_id: 'constructor', sale_date: 'not a date', actual_sale_price: 27.27, total: 27.27, cogs_at_sale: 6.66, actual_shipping_cost: 2.22 })
    ];
}
function load(rows) {
    window.salesDB = rows;
    window.__renderSalesTableForTest();
}
/** Same grouping + engine call as renderSalesTable (Map grouping, so prototype-named ids stay separate orders). */
function processRows(raw) {
    const groups = new Map();
    raw.forEach((r) => { if (!groups.has(r.order_id)) groups.set(r.order_id, []); groups.get(r.order_id).push({ ...r }); });
    const out = [];
    groups.forEach((g) => out.push(...window.runForensicAccounting(g)));
    return out;
}

const pane = () => document.getElementById('paneSalezAnalyticz');
const bridge = () => document.getElementById('statzCompactWalk');
const chartsOn = (id) => ChartStub.all.filter((c) => c.canvas && c.canvas.id === id);
const lastChart = (id) => { const a = chartsOn(id); return a[a.length - 1]; };
const destroysOn = (id) => ChartStub.destroyCalls.filter((x) => x === id).length;
const amt = (k) => bridge().querySelector(`.pf-cwrow[data-pf-focus="${k}"] .pf-cwamt`).textContent;
const title = () => document.getElementById('trendsChartTitle').textContent;
const fireProcessed = () => window.dispatchEvent(new window.CustomEvent('neogleamz:processed-sales', { detail: { rowCount: 1, orderCount: 1 } }));

beforeEach(() => {
    jest.useFakeTimers();
    window.sysLog.mockClear();
    window.pfUnavailableToast.mockClear();
    pane().style.display = 'flex';
    load(paneRows());
    window.__paintPane();
});
afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
});

describe('STATZ pane: compact bridge and KPI cards agree to the cent', () => {
    test('#kpiTotalRev / #kpiTotalProfit equal the compact Gross and Net rows and the journal totals', () => {
        const c = PF.getJournal().summary.cents;
        expect(c.gross).toBeGreaterThan(0);
        expect(c.net).toBeGreaterThan(0);
        expect(amt('gross')).toBe(PF.fmtCents(c.gross));
        expect(amt('net')).toBe(PF.fmtCents(c.net));
        expect(document.getElementById('kpiTotalRev').innerText).toBe(amt('gross'));
        expect(document.getElementById('kpiTotalProfit').innerText).toBe(amt('net'));
        expect(bridge().querySelectorAll('.pf-cwrow')).toHaveLength(8);
        expect(bridge().querySelector('.pf-cresidual').textContent).toBe('✓ Residual $0.00');
    });
});

describe('STATZ pane: monthly trends chart', () => {
    test('bar chart, two datasets, month/Undated labels only, and the bars add up to the journal totals', () => {
        const c = PF.getJournal().summary.cents;
        const ch = lastChart('trendsChart');
        expect(ch.config.type).toBe('bar');
        expect(ch.config.data.datasets).toHaveLength(2);
        expect(ch.config.data.labels).toEqual(['2026-01', '2026-02', '2026-03', 'Undated']);
        ch.config.data.labels.forEach((l) => expect(l).toMatch(MONTH_LABEL));
        const sumCents = (ds) => ds.data.reduce((a, v) => a + Math.round(v * 100), 0);
        expect(sumCents(ch.config.data.datasets[0])).toBe(c.gross);
        expect(sumCents(ch.config.data.datasets[1])).toBe(c.net);
        expect(title()).toBe('Monthly Gross Revenue vs. Net Profit');
        const label = ch.config.options.plugins.tooltip.callbacks.label;
        expect(label({ dataset: ch.config.data.datasets[0], raw: 1234.5 })).toBe(ch.config.data.datasets[0].label + ': $1,234.50');
        expect(label({ dataset: ch.config.data.datasets[1], raw: -2.25 })).toBe(ch.config.data.datasets[1].label + ': −$2.25');
    });

    test('prototype-named order ids and garbage dates: months + Undated still add up to the journal to the cent', () => {
        const saved = window.processedSalesDB;
        window.processedSalesDB = processRows(paneRows().concat(protoRows()));
        try {
            window.__paintPane();
            const j = PF.getJournal();
            expect(j.orders.map((o) => o.orderId)).toEqual(expect.arrayContaining(['__proto__', 'constructor']));
            const ch = lastChart('trendsChart');
            const sumCents = (ds) => ds.data.reduce((a, v) => a + Math.round(v * 100), 0);
            expect(sumCents(ch.config.data.datasets[0])).toBe(j.summary.cents.gross);
            expect(sumCents(ch.config.data.datasets[1])).toBe(j.summary.cents.net);
            expect(ch.config.data.labels).toEqual(['2026-01', '2026-02', '2026-03', 'Undated']);
            expect(amt('net')).toBe(PF.fmtCents(j.summary.cents.net));
        } finally {
            window.processedSalesDB = saved;
        }
    });

    test('no Undated bar when every order has a usable date', () => {
        load(paneRows().filter((r) => r.sale_date));
        window.__paintPane();
        expect(lastChart('trendsChart').config.data.labels).toEqual(['2026-01', '2026-02', '2026-03']);
    });
});

describe('STATZ pane: chart lifecycle', () => {
    test('every repaint destroys the previous trends and doughnut charts exactly once', () => {
        for (let i = 0; i < 4; i++) window.__paintPane();
        ['trendsChart', 'expenseDoughnut'].forEach((id) => {
            expect(destroysOn(id)).toBe(chartsOn(id).length - 1);
            expect(chartsOn(id).filter((c) => !c.destroyed)).toHaveLength(1);
        });
    });

    test('with Chart.js missing the paint does not throw and the compact bridge still renders', () => {
        const saved = window.Chart;
        delete window.Chart;
        try {
            expect(() => window.__paintPane()).not.toThrow();
            expect(bridge().querySelectorAll('.pf-cwrow')).toHaveLength(8);
        } finally {
            window.Chart = saved;
        }
        window.__paintPane();
        ['trendsChart', 'expenseDoughnut'].forEach((id) => {
            expect(chartsOn(id).filter((c) => !c.destroyed)).toHaveLength(1);
        });
    });
});

describe('STATZ pane: Loading, Empty and Error states', () => {
    test('Loading: waiting text, eight -- rows, aria-busy, empty monthly chart', () => {
        const saved = window.processedSalesDB;
        delete window.processedSalesDB;
        try {
            window.__paintPane();
            expect(bridge().getAttribute('aria-busy')).toBe('true');
            expect(bridge().querySelector('.pf-cstatus').textContent).toBe('Waiting for the sales ledger...');
            const rows = Array.from(bridge().querySelectorAll('.pf-cwrow'));
            expect(rows).toHaveLength(8);
            rows.forEach((r) => expect(r.querySelector('.pf-cwamt').textContent).toBe('--'));
            expect(lastChart('trendsChart').config.type).toBe('bar');
            expect(lastChart('trendsChart').config.data.labels).toEqual([]);
        } finally {
            window.processedSalesDB = saved;
        }
    });

    test('Empty: "No orders yet", no buttons, empty monthly chart with no Undated bar', () => {
        const saved = window.processedSalesDB;
        window.processedSalesDB = [];
        try {
            window.__paintPane();
            expect(bridge().querySelector('.pf-cempty').textContent).toBe('No orders yet');
            expect(bridge().querySelectorAll('button')).toHaveLength(0);
            expect(lastChart('trendsChart').config.type).toBe('bar');
            expect(lastChart('trendsChart').config.data.labels).toEqual([]);
        } finally {
            window.processedSalesDB = saved;
        }
    });

    test.each([
        ['the profit journal throws', () => { const r = window.getProfitJournal; window.getProfitJournal = () => { throw new Error('journal boom'); }; return () => { window.getProfitJournal = r; }; }],
        ['the compact renderer throws', () => { const r = PF.renderCompactWalk; PF.renderCompactWalk = () => { throw new Error('render boom'); }; return () => { PF.renderCompactWalk = r; }; }],
        ['the PROFIT FORENSICZ module is missing', () => { const r = window.ProfitForensicz; delete window.ProfitForensicz; return () => { window.ProfitForensicz = r; }; }]
    ])('Error when %s: plain error line, three engine totals as text, daily line fallback, logged', (_label, arrange) => {
        delete window.__pwn;
        const restore = arrange();
        try {
            window.sysLog.mockClear();
            window.__paintPane();
            const text = bridge().textContent;
            expect(text).toContain(BRIDGE_ERROR);
            expect(text).toContain('Gross revenue (ex-tax): ' + document.getElementById('kpiTotalRev').innerText);
            expect(text).toContain('Net profit: ' + document.getElementById('kpiTotalProfit').innerText);
            expect(text).toMatch(/COGS: \$[0-9,]+\.\d{2}/);
            expect(bridge().querySelectorAll('button')).toHaveLength(0);
            expect(bridge().getAttribute('aria-busy')).toBe('false');
            expect(lastChart('trendsChart').config.type).toBe('line');
            expect(title()).toBe('Revenue vs. Profit Trends');
            expect(window.sysLog).toHaveBeenCalled();
            expect(pane().innerHTML).not.toMatch(/<img|onerror/i);
            expect(window.__pwn).toBeUndefined();
        } finally {
            restore();
        }
        window.__paintPane();
        expect(lastChart('trendsChart').config.type).toBe('bar');
        expect(title()).toBe('Monthly Gross Revenue vs. Net Profit');
    });

    test('Success paint never turns database text into markup', () => {
        delete window.__pwn;
        expect(pane().innerHTML).not.toMatch(/<img|onerror/i);
        expect(window.__pwn).toBeUndefined();
    });
});

describe('STATZ pane: daily fallback labels', () => {
    test('only YYYY-MM-DD dates or "Unknown" reach the fallback chart, even with a hostile sale date', () => {
        load(paneRows().concat([
            line({ order_id: '#S-H', sale_date: HOSTILE, actual_sale_price: 20, total: 20, cogs_at_sale: 5 }),
            line({ order_id: '#S-T', sale_date: '2026-02-11T08:00:00Z', actual_sale_price: 20, total: 20, cogs_at_sale: 5 })
        ]));
        const r = window.getProfitJournal;
        window.getProfitJournal = () => { throw new Error('journal boom'); };
        try {
            window.__paintPane();
        } finally {
            window.getProfitJournal = r;
        }
        const ch = lastChart('trendsChart');
        expect(ch.config.type).toBe('line');
        expect(ch.config.data.labels.length).toBeGreaterThan(0);
        ch.config.data.labels.forEach((l) => expect(l).toMatch(DAY_LABEL));
        expect(ch.config.data.labels).toContain('Unknown');
    });
});

describe('STATZ pane: zero-refresh repaint listener', () => {
    const paints = () => chartsOn('trendsChart').length;

    test('the module registers exactly one processed-sales listener', () => {
        expect(listenerRegistrations).toBe(1);
    });

    test('hidden pane: new sales data never repaints it', () => {
        pane().style.display = 'none';
        const before = paints();
        load(paneRows());
        jest.advanceTimersByTime(100);
        expect(paints()).toBe(before);
    });

    test('visible pane: five events inside 50 ms give exactly one repaint', () => {
        const before = paints();
        load(paneRows());
        for (let i = 0; i < 4; i++) { jest.advanceTimersByTime(10); fireProcessed(); }
        expect(paints()).toBe(before);
        jest.advanceTimersByTime(100);
        expect(paints()).toBe(before + 1);
    });

    test('a pane hidden before the debounce ends is not repainted', () => {
        const before = paints();
        load(paneRows());
        pane().style.display = 'none';
        jest.advanceTimersByTime(100);
        expect(paints()).toBe(before);
    });

    test('a direct repaint next to the event never paints twice', () => {
        let before = paints();
        load(paneRows());          // event: debounce armed
        window.__paintPane();      // direct caller paints the same rows first
        jest.advanceTimersByTime(100);
        expect(paints()).toBe(before + 1);
        before = paints();
        window.__paintPane();
        fireProcessed();           // same rows already painted
        jest.advanceTimersByTime(100);
        expect(paints()).toBe(before + 1);
    });
});

describe('STATZ pane: month bar click', () => {
    let realOpen;
    beforeEach(() => { realOpen = window.openProfitForensicz; });
    afterEach(() => { window.openProfitForensicz = realOpen; });
    const click = (ch, els) => ch.config.options.onClick({}, els);

    test('a month bar opens PROFIT FORENSICZ with exactly { lens, range, query }', () => {
        const ch = lastChart('trendsChart');
        window.openProfitForensicz = jest.fn(() => true);
        click(ch, [{ index: ch.config.data.labels.indexOf('2026-02'), datasetIndex: 0 }]);
        expect(window.openProfitForensicz).toHaveBeenCalledTimes(1);
        expect(window.openProfitForensicz.mock.calls[0][0]).toEqual({ lens: 'net', range: 'all', query: 'month:2026-02' });
        expect(window.pfUnavailableToast).not.toHaveBeenCalled();
    });

    test('the Undated bar, empty clicks and out-of-range indexes never open anything', () => {
        const ch = lastChart('trendsChart');
        window.openProfitForensicz = jest.fn(() => true);
        [[{ index: ch.config.data.labels.indexOf('Undated') }], [], null, undefined, [{ index: 99 }], [{ index: -1 }], [{ index: '0' }], [{}], [null]]
            .forEach((els) => expect(() => click(ch, els)).not.toThrow());
        expect(window.openProfitForensicz).not.toHaveBeenCalled();
    });

    test('a key that is not YYYY-MM is never shown as a month nor opened', () => {
        const r = PF.monthlySeries;
        PF.monthlySeries = () => ({ months: [{ key: 'x', gross: 100, net: 50 }], undated: { gross: 0, net: 0 } });
        try {
            window.__paintPane();
        } finally {
            PF.monthlySeries = r;
        }
        const ch = lastChart('trendsChart');
        ch.config.data.labels.forEach((l) => expect(l).toMatch(MONTH_LABEL));
        window.openProfitForensicz = jest.fn(() => true);
        click(ch, [{ index: 0 }]);
        expect(window.openProfitForensicz).not.toHaveBeenCalled();
    });

    test.each([
        ['missing', () => { delete window.openProfitForensicz; }],
        ['returns false', () => { window.openProfitForensicz = jest.fn(() => false); }],
        ['throws', () => { window.openProfitForensicz = jest.fn(() => { throw new Error('open boom'); }); }]
    ])('when the opener is %s, the unavailable toast is shown and nothing throws', (_label, arrange) => {
        const ch = lastChart('trendsChart');
        arrange();
        window.sysLog.mockClear();
        expect(() => click(ch, [{ index: 0 }])).not.toThrow();
        expect(window.pfUnavailableToast).toHaveBeenCalledTimes(1);
        expect(window.sysLog).toHaveBeenCalled();
    });
});

describe('STATZ pane: static checks', () => {
    test('index.html has the compact bridge region once and no waterfall or old card label', () => {
        expect(INDEX_HTML.match(/id="statzCompactWalk"/g) || []).toHaveLength(1);
        const tag = INDEX_HTML.match(/<div[^>]*id="statzCompactWalk"[^>]*>/)[0];
        expect(tag).toContain('role="region"');
        expect(tag).toContain('aria-label="Profit bridge"');
        expect(INDEX_HTML).toMatch(/<h4[^>]*id="trendsChartTitle"[^>]*>/);
        expect(INDEX_HTML).toMatch(/<canvas id="trendsChart" role="img" aria-label="[^"<>]+"><\/canvas>/);
        // The retired STATZ card only; the SIMULATORZ "True Profit Waterfall" (ceoWaterfallChart) is a different chart.
        ['id="waterfallChart"', 'Profit Waterfall Analysis', 'Estimated Profit (Net)'].forEach((s) => expect(INDEX_HTML).not.toContain(s));
        expect(INDEX_HTML).not.toMatch(/\bwaterfallChart\b/);
        // Chart row: three cards on wide screens, the chart above the other two below 1280px, one column below 700px.
        // The chart box height is capped so it follows the bridge instead of stretching to the column beside it.
        expect(INDEX_HTML).toMatch(/\.analytics-charts \{ display: grid; grid-template-columns: minmax\(0, 2fr\) minmax\(0, 1\.3fr\) minmax\(0, 1fr\);/);
        expect(INDEX_HTML).toMatch(/\.statz-chart-box \{[^}]*height: clamp\(240px, 36vh, 440px\);/);
        expect(INDEX_HTML).toMatch(/@media \(max-width: 1279px\) \{ \.analytics-charts \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\); \} \.statz-trends-card \{ grid-column: 1 \/ -1; \} \}/);
        expect(INDEX_HTML).toMatch(/@media \(max-width: 700px\) \{ \.analytics-charts \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
        expect(INDEX_HTML).not.toMatch(/class="analytics-charts" style=/);
    });

    test('analytics-module.js has no waterfall code, no var and no data written as HTML', () => {
        const code = ANALYTICS_SRC.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
        expect(code).not.toMatch(/renderWaterfallChart|waterfallChart/);
        expect(code).not.toMatch(/\bvar\s/);
        expect(code).not.toMatch(/insertAdjacentHTML|outerHTML|innerText\s*=\s*[^;]*</);
        expect(code).not.toMatch(/window\.safeHTML\s*\?/);
        (code.match(/\.innerHTML\s*=[^=][^\n]*/g) || []).forEach((a) => {
            expect(a).toMatch(/\.innerHTML\s*=\s*(window\.safeHTML\(|""|'')/);
        });
    });
});
