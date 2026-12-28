/**
 * @jest-environment jsdom
 *
 * feat/profit-forensicz-phase-3 Batch 2 of 5 - the sales module side of "the engine reads the order header".
 * Plan: docs/plans/feat-profit-forensicz-phase-3-pass2.md (Test-first steps, cases 24-27).
 *
 *  24. Only the live pass (renderSalesTable) passes an order header to runForensicAccounting; every other
 *      caller stays on the ledger lines (one argument).
 *  25. renderSalesTable passes { header } from getUsableSalesOrderHeader, runs the drift check once per pass
 *      and logs one fixed line (counts only) only when the drift report changes; numbers are identical with
 *      and without headers that match the lines, and a disagreeing header really is read.
 *  26. updateSaleCell removes the order's header (invalidateSalesOrderHeaders) after the ledger update
 *      succeeds and before the repaint, only for the order-level money columns and the order id.
 *  27. The CSV import removes the headers of affected orders that already had one, before the header write.
 *
 * Loads the REAL engine and the REAL sales-module.js (as a classic script). Every Supabase call goes to an
 * in-memory fake; ids and money values are SYNTHETIC.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const JS_DIR = path.join(ROOT, 'assets', 'js');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SALES_SRC = read('assets/js/sales-module.js');

const HEADER_LOG_PREFIX = 'Order header check:';
const HEADER_LOG_RE = /^Order header check: \d+ of \d+ orders have a header; \d+ differ from the ledger lines, \d+ stale, \d+ missing\.$/;
const CELL_WARN = 'Order header removal skipped after the cell edit; the ledger lines are used for this order until the header is rebuilt.';
const IMPORT_WARN_PREFIX = 'Order header removal skipped for ';

// ---------- static helpers ----------

/** The text of a top-level function: from `marker` to the next top-level function or window.* assignment. */
function topLevelBody(src, marker) {
    const start = src.indexOf(marker);
    if (start === -1) throw new Error('marker not found: ' + marker);
    const rest = src.slice(start + marker.length);
    const next = rest.search(/\r?\n(?:async function |function |window\.\w+ = )/);
    return { start, text: marker + (next === -1 ? rest : rest.slice(0, next)) };
}

/** Top-level arguments of the call whose "(" is at `openIdx` (quotes and nesting respected). */
function callArgs(src, openIdx) {
    const args = [];
    let depth = 0;
    let quote = null;
    let cur = '';
    for (let i = openIdx; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            cur += ch;
            if (ch === '\\') { cur += src[i + 1]; i += 1; continue; }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
        if (ch === '(' || ch === '[' || ch === '{') {
            depth += 1;
            if (depth === 1) continue;
        } else if (ch === ')' || ch === ']' || ch === '}') {
            depth -= 1;
            if (depth === 0) {
                if (cur.trim() !== '' || args.length > 0) args.push(cur.trim());
                return args;
            }
        } else if (ch === ',' && depth === 1) {
            args.push(cur.trim());
            cur = '';
            continue;
        }
        cur += ch;
    }
    throw new Error('unbalanced call at ' + openIdx);
}

/** Every `window.runForensicAccounting(` call in assets/js/*.js with its file, offset and arguments. */
function engineCalls() {
    const needle = 'window.runForensicAccounting(';
    const out = [];
    fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js')).forEach(file => {
        const src = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
        let at = src.indexOf(needle);
        while (at !== -1) {
            out.push({ file, at, args: callArgs(src, at + needle.length - 1) });
            at = src.indexOf(needle, at + 1);
        }
    });
    return out;
}

// ---------- jsdom harness ----------

let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-4000-9000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#H1', line_item_id: `LI-${idSeq}`, transaction_type: 'Standard', Source: 'web',
        fulfillment_status: 'fulfilled', lineitem_fulfillment_status: 'fulfilled', 'Outstanding Balance': 0,
        internal_recipe_name: 'A', storefront_sku: `SKU-${idSeq}`, qty_sold: 1, actual_sale_price: 0, discount_amount: 0,
        shipping: 0, taxes: 0, total: 0, refunded_amount: 0, actual_shipping_cost: 0, cogs_at_sale: null,
        sale_date: '2026-12-01',
        ...over
    };
}

function worldRows() {
    return [
        line({ order_id: '#H1', actual_sale_price: 60, shipping: 6.72, taxes: 4.5, total: 71.22, actual_shipping_cost: 5.1 }),
        line({ order_id: '#H1', actual_sale_price: 20, total: 0 }),
        line({ order_id: '#H2', actual_sale_price: 90, taxes: 7.15, total: 97.15, refunded_amount: 30, actual_shipping_cost: 4 }),
        line({ order_id: '#N1', Source: 'tiktok', actual_sale_price: 45, shipping: 3, total: 48 })
    ];
}

/** Loads headers for `rows` through the REAL loader (sales_orders-shaped rows from the REAL builder). */
function loadHeaders(rows) {
    const token = window.beginSalesOrderHeaderLoad();
    return window.applySalesOrderHeadersResult({ data: window.buildSalesOrderHeaderPayloads(rows), error: null }, token);
}
/** Clears the header map, its status and every stale mark (an error result through the REAL loader). */
function resetHeaders() {
    window.applySalesOrderHeadersResult({ data: null, error: new Error('reset') }, window.beginSalesOrderHeaderLoad());
}
const cents = (v) => Math.round((Number(v) || 0) * 100);
/** Whole-cent fingerprint of the live pass output (per line, sorted by id). */
function passCents() {
    return [...window.processedSalesDB]
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .map(r => ({
            id: r.id, net: cents(r.net), fee: cents(r.fee), cogs: cents(r.cogs), ship: cents(r.actShipCost),
            gross: cents(r.engineGrossCaptured), refund: r.applied_order_refund === undefined ? 'absent' : cents(r.applied_order_refund),
            parts: Object.fromEntries(Object.entries(r.engineParts || {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, cents(v)])),
            keys: Object.keys(r).sort().join(',')
        }));
}
const headerLogs = () => window.sysLog.mock.calls.filter(c => String(c[0]).startsWith(HEADER_LOG_PREFIX)).map(c => String(c[0]));

/** In-memory Supabase fake; every call is appended to `log` in call order. */
function makeClient(log, opts = {}) {
    return {
        from(table) {
            return {
                update(payload) {
                    return {
                        eq: async () => {
                            log.push({ op: 'update', table, payload });
                            const fail = opts.failUpdateCol && Object.prototype.hasOwnProperty.call(payload, opts.failUpdateCol);
                            return { error: fail ? { message: 'synthetic failure' } : null };
                        }
                    };
                },
                upsert: async () => { log.push({ op: 'upsert', table }); return { error: null }; },
                insert(payload) {
                    return {
                        select: async () => {
                            log.push({ op: 'insert', table, payload });
                            return { data: payload.map((p, i) => ({ ...p, id: p.id || `NEW-${i}` })), error: null };
                        }
                    };
                },
                delete() {
                    return { in: async (_col, ids) => { log.push({ op: 'delete', table, ids }); return { error: null }; } };
                }
            };
        }
    };
}

let renderSalesTable;
let updateSaleCell;
let executeSalesSync;
let realRender;
let realInvalidate;
let realCommit;

beforeAll(() => {
    document.body.innerHTML = '<div id="salesTableWrap"></div><div id="statStatzRev">--</div><div id="statStatzNet">--</div><div id="statStatzRoi">--</div><div id="statStatzAvgProf">--</div><div id="statStatzRawExp">--</div><div id="statOrderzTotal"></div><div id="statOrderzUnits"></div><div id="statOrderzShopify"></div><div id="statOrderzAon"></div><div id="statOrderzBurden"></div>';
    window.sysLog = jest.fn();
    window.currentSalesSort = { column: 'd', direction: 'desc' };
    window.setMasterStatus = jest.fn();
    window.setSysProgress = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.renderInventoryTable = jest.fn();
    window.inventoryDB = {};
    window.uuidMap = {};
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn(() => 10);
    window.eval(read('assets/js/sales-module.js') + '\n;window.__salesHeaderReadForTest = { renderSalesTable, updateSaleCell, executeSalesSync };');
    ({ renderSalesTable, updateSaleCell, executeSalesSync } = window.__salesHeaderReadForTest);
    realRender = window.renderSalesTable;
    realInvalidate = window.invalidateSalesOrderHeaders;
    realCommit = window.commitSalesOrderHeaders;
});

afterEach(() => {
    jest.restoreAllMocks();
    window.renderSalesTable = realRender;
    window.invalidateSalesOrderHeaders = realInvalidate;
    window.commitSalesOrderHeaders = realCommit;
    resetHeaders();
});

// ---------- 24 ----------

describe('24: only the live pass passes an order header to the engine', () => {
    test('exactly one engine call passes a second argument, inside renderSalesTable; the 8 other callers pass one', () => {
        const calls = engineCalls();
        const render = topLevelBody(SALES_SRC, 'function renderSalesTable() {');
        const inRender = (c) => c.file === 'sales-module.js' && c.at > render.start && c.at < render.start + render.text.length;

        const twoArg = calls.filter(c => c.args.length > 1);
        expect(twoArg).toHaveLength(1);
        expect(inRender(twoArg[0])).toBe(true);
        expect(twoArg[0].args).toHaveLength(2);
        expect(twoArg[0].args[1]).toMatch(/^\{\s*header\b/);

        const outside = calls.filter(c => !inRender(c));
        expect(outside).toHaveLength(8);
        outside.forEach(c => expect(c.args).toHaveLength(1));
        expect(outside.filter(c => c.file === 'sales-module.js')).toHaveLength(7);
        expect(outside.filter(c => c.file === 'analytics-module.js')).toHaveLength(1);

        // The live pass's lines-only fallback (no usable header) is the only other call shape allowed there.
        calls.filter(inRender).filter(c => c.args.length === 1).forEach(c => expect(c.args[0]).toBe('orderGroups[oid]'));
    });
});

// ---------- 25 ----------

describe('25: renderSalesTable reads the header, runs the drift check once and logs only on change', () => {
    test('first pass logs one fixed line with counts only; an unchanged pass logs nothing; a stale mark logs again', () => {
        const rows = worldRows();
        window.salesDB = rows;
        loadHeaders(rows.filter(r => r.order_id !== '#N1'));
        window.sysLog.mockClear();

        renderSalesTable();
        expect(headerLogs()).toHaveLength(1);
        expect(headerLogs()[0]).toMatch(HEADER_LOG_RE);
        expect(headerLogs()[0]).toBe('Order header check: 2 of 3 orders have a header; 0 differ from the ledger lines, 0 stale, 1 missing.');
        expect(headerLogs()[0]).not.toContain('#');

        renderSalesTable();
        expect(headerLogs()).toHaveLength(1);

        window.markSalesOrderHeaderStale('#H1');
        renderSalesTable();
        expect(headerLogs()).toHaveLength(2);
        expect(headerLogs()[1]).toBe('Order header check: 2 of 3 orders have a header; 0 differ from the ledger lines, 1 stale, 1 missing.');
        expect(window.sysLog.mock.calls.filter(c => String(c[0]).includes('Sales table render error'))).toEqual([]);
    });

    test('each order with a usable header gets { header } from getUsableSalesOrderHeader; others get one argument', () => {
        const rows = worldRows();
        window.salesDB = rows;
        loadHeaders(rows.filter(r => r.order_id !== '#N1'));
        window.markSalesOrderHeaderStale('#H2');
        const runSpy = jest.spyOn(window, 'runForensicAccounting');
        const driftSpy = jest.spyOn(window, 'computeSalesOrderHeaderDrift');

        renderSalesTable();

        const byOrder = new Map(runSpy.mock.calls.map(c => [c[0][0].order_id, c]));
        expect([...byOrder.keys()].sort()).toEqual(['#H1', '#H2', '#N1']);
        expect(runSpy).toHaveBeenCalledTimes(3);
        const h1 = byOrder.get('#H1');
        expect(h1).toHaveLength(2);
        expect(Object.keys(h1[1])).toEqual(['header']);
        expect(h1[1].header).toBe(window.getUsableSalesOrderHeader('#H1'));
        expect(h1[1].header.orderId).toBe('#H1');
        expect(byOrder.get('#H2')).toHaveLength(1); // marked stale -> lines
        expect(byOrder.get('#N1')).toHaveLength(1); // no header -> lines

        expect(driftSpy).toHaveBeenCalledTimes(1);
        expect(Object.keys(driftSpy.mock.calls[0][0]).sort()).toEqual(['#H1', '#H2', '#N1']);
    });

    test('headers equal to the lines change no number; a disagreeing header is really read by the live pass', () => {
        const rows = worldRows();
        window.salesDB = rows;

        renderSalesTable();
        const linesOnly = passCents();
        const linesTotals = { ...window.salesEngineTotals };

        loadHeaders(rows);
        renderSalesTable();
        expect(passCents()).toEqual(linesOnly);
        expect(window.salesEngineTotals).toEqual(linesTotals);

        // Deliberate world: #H1's header says +5.00 shipping; only #H1's gross moves, by exactly 5.00.
        const payloads = window.buildSalesOrderHeaderPayloads(rows).map(p => (p.order_id === '#H1' ? { ...p, shipping_collected: p.shipping_collected + 5 } : p));
        window.applySalesOrderHeadersResult({ data: payloads, error: null }, window.beginSalesOrderHeaderLoad());
        renderSalesTable();
        const moved = passCents();
        const grossOf = (snap, oid) => snap.filter(r => rows.find(x => x.id === r.id).order_id === oid).reduce((a, r) => a + r.gross, 0);
        expect(grossOf(moved, '#H1') - grossOf(linesOnly, '#H1')).toBe(500);
        expect(grossOf(moved, '#H2')).toBe(grossOf(linesOnly, '#H2'));
        expect(grossOf(moved, '#N1')).toBe(grossOf(linesOnly, '#N1'));
        expect(moved.map(r => r.keys)).toEqual(linesOnly.map(r => r.keys)); // no new key on engine rows
    });

    test('a failing drift check never breaks the table', () => {
        window.salesDB = worldRows();
        jest.spyOn(window, 'computeSalesOrderHeaderDrift').mockImplementation(() => { throw new Error('synthetic'); });
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        window.sysLog.mockClear();
        expect(() => renderSalesTable()).not.toThrow();
        expect(window.sysLog.mock.calls.filter(c => String(c[0]).includes('Sales table render error'))).toEqual([]);
        expect(window.processedSalesDB).toHaveLength(4);
        expect(warn.mock.calls.every(c => !String(c.join(' ')).includes('synthetic'))).toBe(true);
    });
});

// ---------- 26 ----------

describe('26: updateSaleCell removes the order header after the ledger update, before the repaint', () => {
    const body = () => topLevelBody(SALES_SRC, 'async function updateSaleCell(').text;

    test('static order: ledger update -> invalidateSalesOrderHeaders -> renderSalesTable()', () => {
        const src = body();
        const upd = src.indexOf(".from('sales_ledger').update(payload)");
        const inv = src.indexOf('invalidateSalesOrderHeaders(');
        const rnd = src.indexOf('renderSalesTable()');
        expect(upd).toBeGreaterThan(-1);
        expect(inv).toBeGreaterThan(upd);
        expect(rnd).toBeGreaterThan(inv);
        expect(src.split('invalidateSalesOrderHeaders(').length - 1).toBe(1);
    });

    function setup(over = {}) {
        const log = [];
        const rows = [
            line({ order_id: '#H1', actual_sale_price: 60, shipping: 5, taxes: 2, total: 67 }),
            line({ order_id: '#H1', actual_sale_price: 20 })
        ];
        window.salesDB = rows;
        window.supabaseClient = makeClient(log, over);
        window.renderSalesTable = jest.fn(() => log.push({ op: 'render' }));
        window.invalidateSalesOrderHeaders = jest.fn(async (_client, ids) => {
            log.push({ op: 'invalidate', ids });
            return over.invalidateResult || { ok: true, deleted: ids.length };
        });
        window.sysLog.mockClear();
        window.setMasterStatus.mockClear();
        window.alert.mockClear();
        return { log, rows };
    }
    const cell = (text) => { const td = document.createElement('td'); td.innerText = text; return td; };

    test.each([
        ['shipping', '9.00'],
        ['taxes', '3.25'],
        ['Outstanding Balance', '12.00']
    ])('money column %s: invalidates the order once, after the line update, before the repaint', async (col, text) => {
        const { log, rows } = setup();
        window.oldValTemp = '0';
        await updateSaleCell(cell(text), '#H1', rows[0].storefront_sku, col, true, rows[0].id);

        const inv = log.findIndex(e => e.op === 'invalidate');
        const upd = log.findIndex(e => e.op === 'update' && e.table === 'sales_ledger' && Object.prototype.hasOwnProperty.call(e.payload, col));
        const rnd = log.findIndex(e => e.op === 'render');
        expect(window.invalidateSalesOrderHeaders).toHaveBeenCalledTimes(1);
        expect(window.invalidateSalesOrderHeaders.mock.calls[0][0]).toBe(window.supabaseClient);
        expect(window.invalidateSalesOrderHeaders.mock.calls[0][1]).toEqual(['#H1']);
        expect(upd).toBeGreaterThan(-1);
        expect(inv).toBeGreaterThan(upd);
        expect(rnd).toBeGreaterThan(inv);
        expect(window.setMasterStatus).toHaveBeenCalledWith('Saved!', 'mod-success');
    });

    test('order_id edit invalidates both the old and the new order id', async () => {
        const { rows } = setup();
        window.oldValTemp = '#H1';
        await updateSaleCell(cell('#H9'), '#H1', rows[0].storefront_sku, 'order_id', false, rows[0].id);
        expect(window.invalidateSalesOrderHeaders).toHaveBeenCalledTimes(1);
        expect([...window.invalidateSalesOrderHeaders.mock.calls[0][1]].sort()).toEqual(['#H1', '#H9']);
    });

    test.each([
        ['actual_sale_price', '70.00', true],
        ['discount_amount', '5.00', true],
        ['Source', 'etsy', false],
        ['storefront_sku', 'SKU-NEW', false]
    ])('column %s does not touch the order header', async (col, text, isNum) => {
        const { rows } = setup();
        window.oldValTemp = 'old';
        await updateSaleCell(cell(text), '#H1', rows[0].storefront_sku, col, isNum, rows[0].id);
        expect(window.invalidateSalesOrderHeaders).not.toHaveBeenCalled();
        expect(window.setMasterStatus).toHaveBeenCalledWith('Saved!', 'mod-success');
    });

    test('a failed ledger update never removes the header', async () => {
        const { rows } = setup({ failUpdateCol: 'shipping' });
        window.oldValTemp = '0';
        await updateSaleCell(cell('9.00'), '#H1', rows[0].storefront_sku, 'shipping', true, rows[0].id);
        expect(window.invalidateSalesOrderHeaders).not.toHaveBeenCalled();
        expect(window.renderSalesTable).not.toHaveBeenCalled();
    });

    test.each([
        ['returns ok:false', { invalidateResult: { ok: false, deleted: 0, error: { message: 'synthetic' } } }],
        ['throws', { throws: true }]
    ])('header removal that %s: one fixed warning, the save still succeeds and repaints', async (_label, over) => {
        const { rows } = setup(over);
        if (over.throws) window.invalidateSalesOrderHeaders = jest.fn(async () => { throw new Error('synthetic'); });
        window.oldValTemp = '0';
        await updateSaleCell(cell('9.00'), '#H1', rows[0].storefront_sku, 'shipping', true, rows[0].id);
        const warns = window.sysLog.mock.calls.filter(c => c[0] === CELL_WARN);
        expect(warns).toHaveLength(1);
        expect(window.sysLog.mock.calls.some(c => String(c[0]).includes('synthetic'))).toBe(false);
        expect(window.setMasterStatus).toHaveBeenCalledWith('Saved!', 'mod-success');
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(window.alert).not.toHaveBeenCalled();
        expect(rows[0].shipping).toBe(9);
    });
});

// ---------- 27 ----------

describe('27: the CSV import removes existing headers of affected orders before the header write', () => {
    test('static order: invalidateSalesOrderHeaders( comes before commitSalesOrderHeaders( in the import', () => {
        const src = topLevelBody(SALES_SRC, 'async function executeSalesSync(').text;
        const inv = src.indexOf('invalidateSalesOrderHeaders(');
        const commit = src.indexOf('commitSalesOrderHeaders(');
        const insert = src.indexOf(".from('sales_ledger')");
        expect(inv).toBeGreaterThan(insert);
        expect(commit).toBeGreaterThan(inv);
    });

    async function runImport(over = {}) {
        const log = [];
        const existing = line({ order_id: '#H1', line_item_id: 'LI-OLD', actual_sale_price: 60, shipping: 5, total: 65 });
        window.salesDB = [existing];
        if (over.headerState === 'empty') window.applySalesOrderHeadersResult({ data: [], error: null }, window.beginSalesOrderHeaderLoad());
        else if (over.headerState !== 'error') loadHeaders([existing]);
        window.pendingSalesRows = [
            line({ id: undefined, order_id: '#H1', line_item_id: 'LI-NEW', actual_sale_price: 20, total: 0 }),
            line({ id: undefined, order_id: '#N1', line_item_id: 'LI-N1', actual_sale_price: 45, shipping: 3, total: 48 })
        ];
        window.supabaseClient = makeClient(log);
        window.renderSalesTable = jest.fn(() => log.push({ op: 'render' }));
        window.invalidateSalesOrderHeaders = jest.fn(async (_client, ids) => {
            log.push({ op: 'invalidate', ids: [...ids] });
            return over.invalidateResult || { ok: true, deleted: ids.length };
        });
        window.commitSalesOrderHeaders = jest.fn(async (_client, payloads) => {
            log.push({ op: 'commit', ids: payloads.map(p => p.order_id) });
            return { ok: true, written: payloads.length };
        });
        let ctx = null;
        window.openSandboxModal = jest.fn((...args) => { ctx = args[5]; });
        window.sysLog.mockClear();
        await executeSalesSync(false);
        expect(ctx && typeof ctx.customCommitFn).toBe('function');
        await ctx.customCommitFn();
        return log;
    }

    test('only the affected order that already had a header is invalidated, after the insert and before the commit', async () => {
        const log = await runImport();
        const ins = log.findIndex(e => e.op === 'insert' && e.table === 'sales_ledger');
        const inv = log.findIndex(e => e.op === 'invalidate');
        const com = log.findIndex(e => e.op === 'commit');
        const rnd = log.findIndex(e => e.op === 'render');
        expect(window.invalidateSalesOrderHeaders).toHaveBeenCalledTimes(1);
        expect(log[inv].ids).toEqual(['#H1']);
        expect(ins).toBeGreaterThan(-1);
        expect(inv).toBeGreaterThan(ins);
        expect(com).toBeGreaterThan(inv);
        expect(rnd).toBeGreaterThan(com);
        expect([...log[com].ids].sort()).toEqual(['#H1', '#N1']);
    });

    test('headers loaded but none for the affected orders: no removal call', async () => {
        const log = await runImport({ headerState: 'empty' });
        expect(window.salesOrderHeadersStatus).toBe('empty');
        expect(log.some(e => e.op === 'invalidate')).toBe(false);
        expect(log.some(e => e.op === 'commit')).toBe(true);
    });

    test('header load failed this session (unknown which orders have one): every affected order is invalidated first', async () => {
        const log = await runImport({ headerState: 'error' });
        expect(window.salesOrderHeadersStatus).toBe('error');
        const inv = log.findIndex(e => e.op === 'invalidate');
        const com = log.findIndex(e => e.op === 'commit');
        expect([...log[inv].ids].sort()).toEqual(['#H1', '#N1']);
        expect(com).toBeGreaterThan(inv);
    });

    test('a failed removal logs one fixed warning (counts only) and the import continues', async () => {
        const log = await runImport({ invalidateResult: { ok: false, deleted: 0, error: { message: 'synthetic' } } });
        const warns = window.sysLog.mock.calls.filter(c => String(c[0]).startsWith(IMPORT_WARN_PREFIX));
        expect(warns).toHaveLength(1);
        expect(warns[0][0]).toBe('Order header removal skipped for 1 order(s); the ledger lines are used for them until the headers are rebuilt.');
        expect(window.sysLog.mock.calls.some(c => String(c[0]).includes('synthetic'))).toBe(false);
        expect(log.some(e => e.op === 'commit')).toBe(true);
        expect(log.some(e => e.op === 'render')).toBe(true);
    });
});
