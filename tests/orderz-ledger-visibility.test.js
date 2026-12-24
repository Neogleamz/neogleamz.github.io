/**
 * @jest-environment jsdom
 *
 * ORDERZ ledger visibility regression fixture (fix/orderz-missing-latest-orders).
 * Rules out H2 ("the render path throws on the newest rows") and guards the sales-only catch-up refresher:
 *  - the REAL engine + REAL sales-module renderSalesTable render the newest order shapes without throwing,
 *    publish matching totals and dispatch `neogleamz:processed-sales`;
 *  - window.refreshSalesLedger replaces salesDB IN PLACE, refuses an empty (RLS-empty) fetch, and keeps a
 *    realtime event that arrives while the fetch is in flight.
 *
 * Row shapes follow the 2026-12-23 incident description (Etsy #E-4291758953, Shopify draft #1082 with
 * NEEDS ATTENTION and actual_sale_price 0, web #1081, tiktok #1080). Ids and money values are SYNTHETIC
 * (no live Supabase read was made for this fixture).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-4000-8000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#FX', line_item_id: null, transaction_type: 'Standard', Source: 'web',
        fulfillment_status: 'fulfilled', lineitem_fulfillment_status: 'fulfilled', 'Outstanding Balance': 0,
        internal_recipe_name: 'A', storefront_sku: 'SKU-A', qty_sold: 1, actual_sale_price: 0, discount_amount: 0,
        shipping: 0, taxes: 0, total: 0, refunded_amount: 0, actual_shipping_cost: 0, cogs_at_sale: null,
        sale_date: '2026-12-01',
        ...over
    };
}

function olderRows() {
    return [
        line({ order_id: '#1070', actual_sale_price: 60, total: 64.5, taxes: 4.5, sale_date: '2026-12-10' }),
        line({ order_id: '#1071', Source: 'tiktok', actual_sale_price: 45, total: 45, sale_date: '2026-12-12' }),
        line({ order_id: '#1071', Source: 'tiktok', storefront_sku: 'SKU-B', internal_recipe_name: 'B', actual_sale_price: 20, total: 0, sale_date: '2026-12-12' })
    ];
}

function newestRows() {
    return [
        line({ order_id: '#E-4291758953', Source: 'etsy', actual_sale_price: 55, shipping: 5, total: 60, sale_date: '2026-12-22' }),
        line({ order_id: '#1082', Source: 'shopify_draft_order', transaction_type: 'NEEDS ATTENTION', actual_sale_price: 0, total: 0, fulfillment_status: 'unfulfilled', lineitem_fulfillment_status: 'unfulfilled', sale_date: '2026-12-22' }),
        line({ order_id: '#1081', Source: 'web', actual_sale_price: 70, taxes: 5.25, total: 75.25, sale_date: '2026-12-21' }),
        line({ order_id: '#1080', Source: 'tiktok', actual_sale_price: 40, total: 40, sale_date: '2026-12-20' })
    ];
}

let renderSalesTable;
let realFetchAll;

beforeAll(() => {
    document.body.innerHTML = '<div id="salesTableWrap"></div><div id="statStatzRev">--</div><div id="statStatzNet">--</div><div id="statStatzRoi">--</div><div id="statStatzAvgProf">--</div><div id="statStatzRawExp">--</div><div id="statOrderzTotal"></div><div id="statOrderzUnits"></div><div id="statOrderzShopify"></div><div id="statOrderzAon"></div><div id="statOrderzBurden"></div>';
    window.sysLog = jest.fn();
    window.currentSalesSort = { column: 'd', direction: 'desc' };
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn(() => 10);
    window.eval(read('assets/js/sales-module.js') + '\n;window.__renderSalesTableForTest = renderSalesTable;');
    renderSalesTable = window.__renderSalesTableForTest;
    realFetchAll = window.fetchAllSalesLedgerRows;
});

afterEach(() => {
    window.fetchAllSalesLedgerRows = realFetchAll;
});

describe('ORDERZ renders the newest ledger rows (H2 ruled out)', () => {
    test('forensic pass and renderSalesTable do not throw; totals, table text and processed-sales event match', () => {
        const rows = [...newestRows(), ...olderRows()];
        window.salesDB = rows;
        window.sysLog.mockClear();

        const groups = {};
        rows.forEach(r => { (groups[r.order_id] = groups[r.order_id] || []).push(r); });
        Object.keys(groups).forEach(oid => {
            expect(() => window.runForensicAccounting(groups[oid])).not.toThrow();
        });

        const events = [];
        const onProcessed = (e) => events.push(e.detail);
        window.addEventListener('neogleamz:processed-sales', onProcessed);
        expect(() => renderSalesTable()).not.toThrow();
        window.removeEventListener('neogleamz:processed-sales', onProcessed);

        // renderSalesTable swallows its own errors into sysLog: assert it did not.
        const renderErrors = window.sysLog.mock.calls.filter(c => String(c[0]).includes('Sales table render error'));
        expect(renderErrors).toEqual([]);

        const distinctOrders = new Set(rows.map(r => r.order_id)).size;
        expect(window.salesEngineTotals.count).toBe(rows.length);
        expect(new Set(window.processedSalesDB.map(x => x.order_id)).size).toBe(distinctOrders);

        const tableText = document.getElementById('salesTableWrap').textContent;
        expect(tableText).toContain('#E-4291758953');
        expect(tableText).toContain('#1082');
        expect(tableText).toContain('#1081');
        expect(tableText).toContain('#1080');
        expect(tableText).not.toContain('No sales synced yet.');

        expect(events).toHaveLength(1);
        expect(events[0]).toEqual({ rowCount: rows.length, orderCount: distinctOrders });
    });
});

describe('ORDERZ shows a visible notice when the table cannot be redrawn (item 4)', () => {
    const NOTICE = 'This table could not be refreshed. Showing the last good version. Reload the page to try again.';
    const wrapEl = () => document.getElementById('salesTableWrap');
    const notices = () => wrapEl().querySelectorAll('[data-render-error]');
    let forceFail;

    beforeEach(() => {
        window.sysLog.mockClear();
        document.getElementById('salesTableWrap').innerHTML = '';
    });
    afterEach(() => { if (forceFail) { forceFail.mockRestore(); forceFail = null; } });

    const failForensics = () => {
        forceFail = jest.spyOn(window, 'runForensicAccounting').mockImplementation(() => { throw new Error('forced-fixture-failure'); });
    };

    test('a failing render keeps the old table, adds exactly one fixed-text notice and never shows the error text', () => {
        window.salesDB = [...newestRows(), ...olderRows()];
        renderSalesTable();
        expect(notices()).toHaveLength(0);
        expect(wrapEl().textContent).toContain('#1082');

        failForensics();
        expect(() => renderSalesTable()).not.toThrow();
        expect(wrapEl().textContent).toContain('#1082');
        expect(wrapEl().textContent).toContain('#1070');
        expect(notices()).toHaveLength(1);
        const note = notices()[0];
        expect(note.textContent).toBe(NOTICE);
        expect(note.children).toHaveLength(0);
        expect(note.getAttribute('role')).toBe('status');
        expect(wrapEl().firstElementChild).toBe(note);
        expect(wrapEl().textContent).not.toContain('forced-fixture-failure');
        expect(window.sysLog.mock.calls.some(c => String(c[0]).includes('Sales table render error'))).toBe(true);

        // A second failing render does not stack notices.
        renderSalesTable();
        expect(notices()).toHaveLength(1);
        expect(wrapEl().textContent).toContain('#1082');
    });

    test('the next good render removes the notice', () => {
        window.salesDB = [...newestRows(), ...olderRows()];
        renderSalesTable();
        failForensics();
        renderSalesTable();
        expect(notices()).toHaveLength(1);
        forceFail.mockRestore();
        forceFail = null;
        renderSalesTable();
        expect(notices()).toHaveLength(0);
        expect(wrapEl().textContent).toContain('#1082');
    });

    test('a first-render failure (empty wrap) shows only the notice and does not throw', () => {
        window.salesDB = [...newestRows()];
        failForensics();
        expect(() => renderSalesTable()).not.toThrow();
        expect(notices()).toHaveLength(1);
        expect(wrapEl().querySelector('table')).toBeNull();
    });

    test('a failing render leaves the working sort-header listeners alive (controller not aborted)', () => {
        window.salesDB = [...newestRows(), ...olderRows()];
        renderSalesTable();
        const controller = window.salesRenderEventController;
        failForensics();
        renderSalesTable();
        expect(window.salesRenderEventController).toBe(controller);
        expect(window.salesRenderEventController.signal.aborted).toBe(false);
    });

    test('the notice is built without innerHTML (source guard)', () => {
        const src = read('assets/js/sales-module.js');
        const fn = src.slice(src.indexOf('function showSalesTableRenderError('), src.indexOf('window.openSandboxForOrder'));
        expect(fn).toContain('textContent');
        expect(fn).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|e\.message/);
    });
});

describe('window.refreshSalesLedger (sales-only catch-up)', () => {
    function seedLoaded(rows) {
        window.salesDB = rows;
        window.neoLedgerLoadedAt = 1;
        window.neoLedgerFingerprint = window.computeLedgerFingerprint(rows);
    }

    test('skips before loadData stamped the ledger', async () => {
        window.neoLedgerLoadedAt = undefined;
        window.fetchAllSalesLedgerRows = jest.fn();
        await expect(window.refreshSalesLedger({ reason: 'test' })).resolves.toEqual({ skipped: 'not-loaded' });
        expect(window.fetchAllSalesLedgerRows).not.toHaveBeenCalled();
    });

    test('adds the newest rows IN PLACE (same array reference) and stamps neoLedgerLoadedAt', async () => {
        const older = olderRows();
        seedLoaded(older);
        const ref = window.salesDB;
        const fetched = [...newestRows(), ...older.map(r => ({ ...r }))];
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: fetched, error: null });

        const res = await window.refreshSalesLedger({ reason: 'test' });
        expect(res).toEqual({ ok: true, changed: true, added: 4, removed: 0 });
        expect(window.salesDB).toBe(ref);
        expect(ref.map(r => r.order_id)).toEqual(expect.arrayContaining(['#E-4291758953', '#1082', '#1081', '#1080']));
        expect(ref).toHaveLength(fetched.length);
        expect(window.neoLedgerLoadedAt).toBeGreaterThan(1);
        expect(window.neoLedgerFingerprint).toBe(window.computeLedgerFingerprint(fetched));
    });

    test('re-hydrates internal_recipe_name from uuidToNameMap with the loadData rule', async () => {
        seedLoaded(olderRows());
        window.uuidToNameMap = { 'uuid-recipe-z': 'RECIPE:::Z-KIT' };
        const fetched = [...olderRows(), line({ order_id: '#1090', recipe_item_uuid: 'uuid-recipe-z', internal_recipe_name: null })];
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: fetched, error: null });
        await window.refreshSalesLedger({ reason: 'test' });
        expect(window.salesDB.find(r => r.order_id === '#1090').internal_recipe_name).toBe('Z-KIT');
        window.uuidToNameMap = undefined;
    });

    test('an empty successful fetch (RLS-empty) does NOT wipe salesDB', async () => {
        const older = olderRows();
        seedLoaded(older);
        const snapshot = older.slice();
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: [], error: null });
        const res = await window.refreshSalesLedger({ reason: 'test' });
        expect(res.ok).toBe(false);
        expect(res.refused).toBe('empty-fetch');
        expect(window.salesDB).toEqual(snapshot);
    });

    test('a fetch error leaves salesDB untouched and resolves ok:false', async () => {
        const older = olderRows();
        seedLoaded(older);
        const snapshot = older.slice();
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: null, error: new Error('boom') });
        const res = await window.refreshSalesLedger({ reason: 'test' });
        expect(res.ok).toBe(false);
        expect(res.error.message).toBe('boom');
        expect(window.salesDB).toEqual(snapshot);
    });

    test('unchanged data resolves changed:false without touching state', async () => {
        const older = olderRows();
        seedLoaded(older);
        const stamp = window.neoLedgerLoadedAt;
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: older.map(r => ({ ...r })), error: null });
        const res = await window.refreshSalesLedger({ reason: 'test' });
        expect(res).toEqual({ ok: true, changed: false, added: 0, removed: 0 });
        expect(window.neoLedgerLoadedAt).toBe(stamp);
    });

    test('a realtime event recorded during the fetch survives the in-place replace', async () => {
        const older = olderRows();
        const deletedId = String(older[0].id); // capture now: `older` IS salesDB and is replaced in place
        const fetchedSnapshot = [...newestRows(), ...older.map(r => ({ ...r }))];
        seedLoaded(older);
        const webhookRow = line({ order_id: '#1083', Source: 'web', actual_sale_price: 30, total: 30, sale_date: '2026-12-23' });
        let resolveFetch;
        window.fetchAllSalesLedgerRows = jest.fn(() => new Promise(r => { resolveFetch = r; }));

        const pending = window.refreshSalesLedger({ reason: 'test' });
        // Concurrent callers share the same in-flight promise.
        expect(window.refreshSalesLedger({ reason: 'again' })).toBe(pending);
        expect(window.neoLedgerRefresh.inFlight).toBe(true);
        // What system-realtime-sync.js handleChange records while a refresh is in flight:
        window.neoLedgerRefresh.touched.set(String(webhookRow.id), { eventType: 'INSERT', record: webhookRow });
        window.neoLedgerRefresh.touched.set(deletedId, { eventType: 'DELETE', record: { id: deletedId } });

        // Fetch snapshot predates the webhook insert and the delete.
        resolveFetch({ data: fetchedSnapshot, error: null });
        const res = await pending;
        expect(res.ok).toBe(true);
        expect(window.salesDB.some(r => r.order_id === '#1083')).toBe(true);
        expect(window.salesDB.some(r => String(r.id) === deletedId)).toBe(false);
        expect(window.neoLedgerRefresh.inFlight).toBe(false);
        expect(window.neoLedgerRefresh.touched.size).toBe(0);
    });
});
