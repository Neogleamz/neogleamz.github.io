/**
 * @jest-environment jsdom
 *
 * fix/hub-bug-fixes pass 1, FU-1 - PACKERZ QA sign-off for production work orders (Batchez / Layerz).
 * The sign-off used to read and write a table that no longer exists. It now lives inside the work
 * order's own wip_state JSON (keys qa_cleared_at + qa_user) on work_orders.
 * Loads the REAL packerz-module.js (classic script, as in the browser) with a mocked Supabase client
 * that records every query. Plan: docs/plans/fix-hub-bug-fixes-pass1.md (FU-1).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const FIXTURE = `
    <div id="sopViewerModal" style="display:none">
        <div id="sopViewerTitle"></div>
        <div id="sopViewerSubtitle"></div>
        <div id="sopViewerHeaderButtons"></div>
        <div id="sopViewerSplitWrapper"></div>
    </div>
    <div id="qa-row-WO-1-SKU-1" data-order-id="WO-1"><div>a</div><div>b</div></div>
    <button id="qa-btn-WO-1-SKU-1">AWAITING</button>
`;

// ---------------------------------------------------------------- mocked Supabase client
let calls = [];
let handler = () => ({ data: [], error: null });

function makeQuery(table) {
    const q = { table, op: 'select', payload: null, filters: [], cols: null, returning: null };
    const self = {
        select(cols) {
            if (q.op === 'select') q.cols = cols; else q.returning = cols;
            return self;
        },
        update(payload) { q.op = 'update'; q.payload = payload; return self; },
        insert(payload) { q.op = 'insert'; q.payload = payload; return self; },
        eq(col, val) { q.filters.push([col, val]); return self; },
        order() { return self; },
        then(resolve, reject) {
            calls.push(q);
            let result;
            try { result = handler(q); } catch (e) { return Promise.reject(e).then(resolve, reject); }
            return Promise.resolve(result).then(resolve, reject);
        }
    };
    return self;
}

const mockClient = { from: jest.fn((table) => makeQuery(table)) };

const onTable = (table, op) => calls.filter((c) => c.table === table && (!op || c.op === op));
const tablesUsed = () => [...new Set(calls.map((c) => c.table))];

// handler builder for work-order scenarios
function woHandler({ dbState, readError, updateRows, updateError, qaChecks } = {}) {
    return (q) => {
        if (q.table === 'work_orders' && q.op === 'select') {
            if (readError) return { data: null, error: { message: readError } };
            return { data: dbState === null ? [] : [{ wip_state: dbState || {} }], error: null };
        }
        if (q.table === 'work_orders' && q.op === 'update') {
            if (updateError) return { data: null, error: { message: updateError } };
            return { data: updateRows !== undefined ? updateRows : [{ wo_id: 'WO-1' }], error: null };
        }
        if (q.table === 'production_sops') {
            return { data: [{ steps: { steps: [], qaChecks: qaChecks || [] } }], error: null };
        }
        return { data: [], error: null };
    };
}

const signoffButton = () => document.getElementById('btnSopSignoff');

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.aliasDB = {};
    window.aliasMetadataDB = {};
    window.uuidMap = {};
    window.supabaseClient = mockClient;
    // minimal stand-in for the editor layout builder (system-tools-module.js is not loaded here)
    window.buildUnifiedSopLayoutHTML = () =>
        '<div id="sopViewerBody"></div><div id="sopViewerQAList"></div><button id="btnSopSignoff">SIGN OFF</button>';
    require('../assets/js/neogleamz-engine.js');
    window.isPackerzListenerBound = false;
    window.eval(read('assets/js/packerz-module.js'));
});

beforeEach(() => {
    calls = [];
    handler = woHandler();
    mockClient.from.mockClear();
    window.alert = jest.fn();
    window.renderActiveWO = jest.fn();
    window.currentUser = { id: 'u-1', email: 'op@example.test' };
    window.workOrdersDB = [];
    window.currentWO = null;
    document.body.innerHTML = FIXTURE;
});

// open the viewer for work order WO-1 and return the (async) sign-off click handler result
async function openViewer(type) {
    await window.loadActiveSOP('WO-1', 'SKU-1', 'Haloz', type || 'batches');
}
async function clickSignoff() {
    const btn = signoffButton();
    expect(typeof btn.onclick).toBe('function');
    return btn.onclick();
}

describe('FU-1 read path (viewer load) for Batchez / Layerz', () => {
    test.each(['batches', 'layerz'])('%s: restores the cleared state from work_orders.wip_state.qa_cleared_at', async (type) => {
        handler = woHandler({
            dbState: { materials_pulled: true, qa_cleared_at: '2026-12-25T10:00:00.000Z', qa_user: 'op@example.test' },
            qaChecks: ['- Check A']
        });
        await openViewer(type);

        const woReads = onTable('work_orders', 'select');
        expect(woReads).toHaveLength(1);
        expect(woReads[0].cols).toBe('wip_state');
        expect(woReads[0].filters).toEqual([['wo_id', 'WO-1']]);

        const cb = document.querySelector('.packerz-qa-check');
        expect(cb).not.toBeNull();
        expect(cb.disabled).toBe(true);
        expect(cb.checked).toBe(true);
        expect(signoffButton().innerText || signoffButton().textContent).toMatch(/QA COMPLETED/);
        expect(tablesUsed()).not.toContain('production_wos');
    });

    test('not cleared when wip_state has no qa_cleared_at: inputs stay enabled', async () => {
        handler = woHandler({ dbState: { materials_pulled: true }, qaChecks: ['- Check A'] });
        await openViewer('batches');
        const cb = document.querySelector('.packerz-qa-check');
        expect(cb.disabled).toBe(false);
        expect(cb.checked).toBe(false);
    });

    test('a null wip_state or a read error falls back to the live (not cleared) viewer', async () => {
        handler = woHandler({ dbState: null, qaChecks: ['- Check A'] });
        await openViewer('batches');
        expect(document.querySelector('.packerz-qa-check').disabled).toBe(false);

        handler = woHandler({ readError: 'boom', qaChecks: ['- Check A'] });
        await openViewer('layerz');
        expect(document.querySelector('.packerz-qa-check').disabled).toBe(false);
    });
});

describe('FU-1 write path (sign-off) for Batchez / Layerz', () => {
    test('reads the fresh wip_state, merges only the two QA keys, updates work_orders by wo_id with a row count', async () => {
        const dbState = { materials_pulled: true, 'step-1': true, nested: { a: 1 } };
        handler = woHandler({ dbState });
        await openViewer('batches');
        calls = [];

        await clickSignoff();

        const woCalls = calls.filter((c) => c.table === 'work_orders');
        expect(woCalls.map((c) => c.op)).toEqual(['select', 'update']);
        expect(woCalls[0].cols).toBe('wip_state');
        expect(woCalls[0].filters).toEqual([['wo_id', 'WO-1']]);

        const upd = woCalls[1];
        expect(upd.filters).toEqual([['wo_id', 'WO-1']]);
        expect(upd.returning).toBe('wo_id');
        expect(Object.keys(upd.payload)).toEqual(['wip_state']);
        const merged = upd.payload.wip_state;
        expect(merged.materials_pulled).toBe(true);
        expect(merged['step-1']).toBe(true);
        expect(merged.nested).toEqual({ a: 1 });
        expect(merged.qa_user).toBe('op@example.test');
        expect(Number.isNaN(Date.parse(merged.qa_cleared_at))).toBe(false);
        // only the two QA keys were added
        expect(Object.keys(merged).sort()).toEqual(['materials_pulled', 'nested', 'qa_cleared_at', 'qa_user', 'step-1']);
        // the database row object the mock returned was not mutated by the merge
        expect(dbState).toEqual({ materials_pulled: true, 'step-1': true, nested: { a: 1 } });
        expect(window.alert).not.toHaveBeenCalled();
        // the old missing table is never used
        expect(tablesUsed()).not.toContain('production_wos');
    });

    test('merges into the FRESH database state, not a stale in-memory copy', async () => {
        window.workOrdersDB = [{ wo_id: 'WO-1', wip_state: { old: true } }];
        handler = woHandler({ dbState: { old: true, addedElsewhere: 'x' } });
        await openViewer('layerz');
        await clickSignoff();
        const upd = onTable('work_orders', 'update')[0];
        expect(upd.payload.wip_state.addedElsewhere).toBe('x');
        expect(upd.payload.wip_state.old).toBe(true);
    });

    test('qa_user falls back to System without a signed-in email', async () => {
        for (const u of [null, undefined, { id: 'u-1' }, { id: 'u-1', email: '' }]) {
            calls = [];
            window.currentUser = u;
            handler = woHandler({ dbState: {} });
            await openViewer('batches');
            await clickSignoff();
            expect(onTable('work_orders', 'update')[0].payload.wip_state.qa_user).toBe('System');
        }
    });

    test('patches the in-memory workOrdersDB entry AND currentWO (separate objects), keeping their other keys', async () => {
        const inList = { wo_id: 'WO-1', wip_state: { materials_pulled: true, local_only: 1 } };
        const selected = { wo_id: 'WO-1', wip_state: { materials_pulled: true, local_only: 2 } };
        window.workOrdersDB = [{ wo_id: 'WO-0', wip_state: {} }, inList];
        window.currentWO = selected;
        handler = woHandler({ dbState: { materials_pulled: true } });
        await openViewer('batches');
        await clickSignoff();

        for (const wo of [inList, selected]) {
            expect(wo.wip_state.qa_user).toBe('op@example.test');
            expect(Number.isNaN(Date.parse(wo.wip_state.qa_cleared_at))).toBe(false);
            expect(wo.wip_state.materials_pulled).toBe(true);
        }
        expect(inList.wip_state.local_only).toBe(1);
        expect(selected.wip_state.local_only).toBe(2);
        expect(window.workOrdersDB[0].wip_state.qa_cleared_at).toBeUndefined();
    });

    test('does not patch a currentWO that is a different work order', async () => {
        const other = { wo_id: 'WO-9', wip_state: {} };
        window.currentWO = other;
        window.workOrdersDB = [other];
        handler = woHandler({ dbState: {} });
        await openViewer('batches');
        await clickSignoff();
        expect(other.wip_state.qa_cleared_at).toBeUndefined();
    });

    test('creates wip_state on an in-memory entry that has none', async () => {
        const entry = { wo_id: 'WO-1' };
        window.workOrdersDB = [entry];
        window.currentWO = entry;
        handler = woHandler({ dbState: {} });
        await openViewer('batches');
        await clickSignoff();
        expect(entry.wip_state.qa_user).toBe('op@example.test');
    });

    test('success turns the row green, closes the viewer and re-renders the work order', async () => {
        handler = woHandler({ dbState: {} });
        await openViewer('batches');
        await clickSignoff();
        const row = document.getElementById('qa-row-WO-1-SKU-1');
        expect(row.getAttribute('data-qa-passed')).toBe('true');
        expect(row.style.borderColor).not.toBe('');
        expect(document.getElementById('qa-btn-WO-1-SKU-1').innerText).toMatch(/QA PASSED/);
        expect(document.getElementById('sopViewerModal').style.display).toBe('none');
        expect(window.renderActiveWO).toHaveBeenCalledWith('WO-1');
    });

    describe('failures are visible and leave everything untouched', () => {
        async function expectFailure(opts, reasonRe) {
            window.workOrdersDB = [{ wo_id: 'WO-1', wip_state: { materials_pulled: true } }];
            window.currentWO = window.workOrdersDB[0];
            handler = woHandler(opts);
            await openViewer('batches');
            await clickSignoff();
            expect(window.alert).toHaveBeenCalledTimes(1);
            expect(window.alert.mock.calls[0][0]).toMatch(/Critical Database Warning: Your QA Signoff was not committed!/);
            if (reasonRe) expect(window.alert.mock.calls[0][0]).toMatch(reasonRe);
            // row colours and viewer untouched, no re-render, in-memory copies untouched
            const row = document.getElementById('qa-row-WO-1-SKU-1');
            expect(row.getAttribute('data-qa-passed')).toBeNull();
            expect(row.style.borderColor).toBe('');
            expect(document.getElementById('qa-btn-WO-1-SKU-1').textContent).toBe('AWAITING');
            expect(document.getElementById('qa-btn-WO-1-SKU-1').innerText).toBeUndefined();
            expect(document.getElementById('sopViewerModal').style.display).toBe('flex');
            expect(window.renderActiveWO).not.toHaveBeenCalled();
            expect(window.currentWO.wip_state).toEqual({ materials_pulled: true });
        }

        test('zero rows updated is a failure', async () => {
            await expectFailure({ dbState: {}, updateRows: [] }, /not found|no work order|0 rows|no rows/i);
        });

        test('a null result with no error is a failure too', async () => {
            await expectFailure({ dbState: {}, updateRows: null });
        });

        test('an update error is a failure and shows the reason', async () => {
            await expectFailure({ dbState: {}, updateError: 'rls denied' }, /rls denied/);
        });

        test('a read error stops before any update is sent', async () => {
            await expectFailure({ readError: 'read broke' }, /read broke/);
            expect(onTable('work_orders', 'update')).toHaveLength(0);
        });

        test('a missing work order row stops before any update is sent', async () => {
            await expectFailure({ dbState: null }, /not found|no work order/i);
            expect(onTable('work_orders', 'update')).toHaveLength(0);
        });

        test('no sop_archives write happens when the sign-off failed', async () => {
            await expectFailure({ dbState: {}, updateRows: [] });
            expect(onTable('sop_archives')).toHaveLength(0);
        });
    });
});

describe('PACKERZ sales-order branch is unchanged', () => {
    test('reads and writes sales_ledger by row id, never touches work_orders', async () => {
        handler = (q) => {
            if (q.table === 'sales_ledger' && q.op === 'select') return { data: [{ qa_cleared_at: null }], error: null };
            if (q.table === 'pack_ship_sops') return { data: [{ instruction_json: '{"steps":[],"qaChecks":[]}', required_box_sku: '' }], error: null };
            return { data: [], error: null };
        };
        await window.loadActiveSOP('ORD-1', 'SKU-1', 'Haloz', 'packerz', 55);

        const ledgerRead = onTable('sales_ledger', 'select');
        expect(ledgerRead).toHaveLength(1);
        expect(ledgerRead[0].cols).toBe('qa_cleared_at');
        expect(ledgerRead[0].filters).toEqual([['id', 55]]);

        calls = [];
        await signoffButton().onclick();
        const upd = onTable('sales_ledger', 'update');
        expect(upd).toHaveLength(1);
        expect(Object.keys(upd[0].payload)).toEqual(['qa_cleared_at']);
        expect(upd[0].filters).toEqual([['id', 55]]);
        expect(upd[0].returning).toBeNull();
        expect(onTable('work_orders')).toHaveLength(0);
        expect(window.alert).not.toHaveBeenCalled();
    });

    test('falls back to order_id + storefront_sku when there is no ledger row id', async () => {
        handler = (q) => {
            if (q.table === 'pack_ship_sops') return { data: [{ instruction_json: '{"steps":[],"qaChecks":[]}' }], error: null };
            return { data: [], error: null };
        };
        await window.loadActiveSOP('ORD-1', 'SKU-1', 'Haloz', 'packerz');
        calls = [];
        await signoffButton().onclick();
        expect(onTable('sales_ledger', 'update')[0].filters).toEqual([['order_id', 'ORD-1'], ['storefront_sku', 'SKU-1']]);
    });

    test('a ledger update error still alerts the ledger wording and stops', async () => {
        handler = (q) => {
            if (q.table === 'sales_ledger' && q.op === 'update') return { data: null, error: { message: 'ledger down' } };
            if (q.table === 'pack_ship_sops') return { data: [{ instruction_json: '{"steps":[],"qaChecks":[]}' }], error: null };
            return { data: [], error: null };
        };
        await window.loadActiveSOP('ORD-1', 'SKU-1', 'Haloz', 'packerz', 55);
        await signoffButton().onclick();
        expect(window.alert).toHaveBeenCalledTimes(1);
        expect(window.alert.mock.calls[0][0]).toMatch(/not committed to the ledger! ledger down/);
    });
});

describe('source pins', () => {
    const src = read('assets/js/packerz-module.js');

    test('the missing table name no longer appears in packerz-module.js', () => {
        expect(src).not.toMatch(/production_wos/);
    });

    test('the never-set window.currentActiveUser is no longer used', () => {
        expect(src).not.toMatch(/currentActiveUser/);
    });
});
