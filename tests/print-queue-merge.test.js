/**
 * @jest-environment jsdom
 *
 * Selected print job: live-update merge and the print writers.
 *   Part 1 - system-realtime-sync.js pure core: reconcileSelectedJob (keyed by the job `id`), neoPrintPending, neoPrintTrack.
 *   Part 2 - print-module.js: reconcilePrintSelection, refreshPrintQueue keeping the selected object, and the
 *            writers (pause, start run, pause run, run complete, status change) writing to the job that was
 *            selected when the click started and registering pending notes around the save.
 * Rule under test: a pending local change wins until its echo arrives; everything else comes from the server.
 * Plan: docs/plans/fix-hub-followups-2.md (item 1). Fixed clock values only; no real timers.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SYNC_SRC = fs.readFileSync(path.join(ROOT, 'assets/js/system-realtime-sync.js'), 'utf8');
const PRINT_SRC = fs.readFileSync(path.join(ROOT, 'assets/js/print-module.js'), 'utf8');

function loadPure() {
    delete window.NeoRealtimeSync;
    delete window.neoWoPending;
    delete window.neoWoTrack;
    delete window.neoPrintPending;
    delete window.neoPrintTrack;
    const saved = window.supabaseClient;
    window.supabaseClient = undefined;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    window.eval(SYNC_SRC);
    warn.mockRestore();
    log.mockRestore();
    window.supabaseClient = saved;
    return window.NeoRealtimeSync;
}

// ------------------------------------------------------------------ part 1: pure core
describe('print job merge (pure core)', () => {
    let N;
    beforeAll(() => { N = loadPure(); });

    const T0 = 1000000;
    const pj = (id, wip, extra = {}) => ({ id, wo_id: 'WO-1', status: 'Queued', qty: 1, label: null, wip_state: wip, ...extra });

    test('exposes reconcileSelectedJob, a print pending store and a print tracker (separate from work orders)', () => {
        expect(typeof N.reconcileSelectedJob).toBe('function');
        expect(window.neoPrintPending).toBeTruthy();
        ['mark', 'settle', 'entries', 'consume', 'clear'].forEach(n => expect(typeof window.neoPrintPending[n]).toBe('function'));
        expect(typeof window.neoPrintTrack).toBe('function');
        expect(window.neoPrintPending).not.toBe(window.neoWoPending);
    });

    test('merges the incoming row into the target in place, keyed by id (jobs sharing a wo_id do not share notes)', () => {
        const store = N.createPendingStore();
        store.mark('j2', { wip: { other: 1 } }, T0);
        const target = pj('j1', { a: 1 });
        const block = target.wip_state;
        const res = N.reconcileSelectedJob(target, pj('j1', { a: 1, k9: 'theirs' }, { status: 'Printing', qty: 3, label: 'rush' }), store, T0 + 10);
        expect(res.target).toBe(target);
        expect(target.wip_state).toBe(block);
        expect(target.wip_state).toEqual({ a: 1, k9: 'theirs' });
        expect(target.status).toBe('Printing');
        expect(target.qty).toBe(3);
        expect(target.label).toBe('rush');
        expect(store.entries('j2')).toHaveLength(1); // the other job's note is untouched
        expect(target.wip_state).not.toHaveProperty('other');
    });

    test('a pending key survives an older echo; its own echo clears the note', () => {
        const store = N.createPendingStore();
        store.mark('j1', { wip: { is_paused: true } }, T0);
        const target = pj('j1', { is_paused: true });
        N.reconcileSelectedJob(target, pj('j1', { is_paused: false }), store, T0 + 100);
        expect(target.wip_state.is_paused).toBe(true);
        expect(store.entries('j1')).toHaveLength(1);
        N.reconcileSelectedJob(target, pj('j1', { is_paused: true }), store, T0 + 200);
        expect(target.wip_state.is_paused).toBe(true);
        expect(store.entries('j1')).toEqual([]);
    });

    test('a note settled more than 15 s ago is dropped and the incoming value wins', () => {
        const store = N.createPendingStore();
        store.mark('j1', { wip: { is_paused: true } }, T0);
        store.settle('j1', { wip: ['is_paused'] }, true, T0 + 100);
        const target = pj('j1', { is_paused: true });
        N.reconcileSelectedJob(target, pj('j1', { is_paused: false }), store, T0 + 100 + N.SETTLED_GRACE_MS + 1);
        expect(target.wip_state.is_paused).toBe(false);
        expect(store.entries('j1')).toEqual([]);
    });

    test('an unsettled note older than 60 s is dropped and the incoming value wins', () => {
        const store = N.createPendingStore();
        store.mark('j1', { wip: { is_paused: true } }, T0);
        const target = pj('j1', { is_paused: true });
        N.reconcileSelectedJob(target, pj('j1', { is_paused: false }), store, T0 + N.UNSETTLED_MAX_MS + 1);
        expect(target.wip_state.is_paused).toBe(false);
        expect(store.entries('j1')).toEqual([]);
    });

    test('an unreadable incoming step block keeps the local block', () => {
        const store = N.createPendingStore();
        const target = pj('j1', { a: 1 });
        const res = N.reconcileSelectedJob(target, pj('j1', '{broken', { status: 'Printing' }), store, T0);
        expect(res.unreadable).toBe(true);
        expect(target.wip_state).toEqual({ a: 1 });
        expect(target.status).toBe('Printing');
    });

    test('neoPrintTrack marks notes, settles them on success, removes them on failure, ignores a second done()', () => {
        const store = window.neoPrintPending;
        store.clear('t1');
        const ok = window.neoPrintTrack(pj('t1', {}), { wip: { stage_start_time: 5 }, fields: { status: 'Printing' } });
        const marked = store.entries('t1');
        expect(marked.map(e => e.scope + ':' + e.key).sort()).toEqual(['field:status', 'wip:stage_start_time']);
        expect(marked.every(e => e.settledAt === null)).toBe(true);
        ok.done(true);
        expect(store.entries('t1').every(e => typeof e.settledAt === 'number')).toBe(true);
        ok.done(false); // ignored: already finished
        expect(store.entries('t1')).toHaveLength(2);

        store.clear('t1');
        const bad = window.neoPrintTrack(pj('t1', {}), { wip: { stage_start_time: 5 } });
        expect(store.entries('t1')).toHaveLength(1);
        bad.done(false);
        expect(store.entries('t1')).toEqual([]);
        bad.done(true);
        expect(store.entries('t1')).toEqual([]);
    });

    test('neoPrintTrack on a job with no id returns a harmless handle', () => {
        const h = window.neoPrintTrack({ status: 'Queued' }, { wip: { a: 1 } });
        expect(() => h.done(true)).not.toThrow();
        expect(() => window.neoPrintTrack(null, { wip: { a: 1 } }).done(false)).not.toThrow();
    });
});

// ------------------------------------------------------------------ part 2: print-module.js
describe('print module: selection, refresh and writers', () => {
    let client;
    const pj = (id, extra = {}) => ({ id, part_name: 'Wheel Core', qty: 4, status: 'Printing', wo_id: null, label: null, wip_state: {}, ...extra });
    const selected = () => window.__pjTest.job;

    // A tiny Supabase stand-in. mode 'ok' resolves { error: null }, 'error' resolves { error }, 'hold' waits for release().
    function makeClient() {
        const c = { calls: [], mode: 'ok', held: [] };
        const result = () => {
            if (c.mode === 'hold') return new Promise(res => { c.held.push(res); });
            if (c.mode === 'error') return Promise.resolve({ error: { message: 'boom' } });
            return Promise.resolve({ error: null });
        };
        c.release = (value) => { const list = c.held.splice(0); list.forEach(res => res(value)); };
        c.from = jest.fn((table) => ({
            update: (payload) => ({ eq: (col, val) => { c.calls.push({ table, kind: 'update', payload, col, val }); return result(); } }),
            delete: () => ({ eq: (col, val) => { c.calls.push({ table, kind: 'delete', col, val }); return Promise.resolve({ error: null }); } }),
            select: () => ({ order: () => ({ order: () => Promise.resolve({ data: c.fetchRows(), error: null }) }) })
        }));
        c.fetchRows = () => (window.printQueueDB || []).map(j => JSON.parse(JSON.stringify(j)));
        return c;
    }

    beforeAll(() => {
        jest.useFakeTimers();
        loadPure();
        window.catalogByName = {};
        window.sysLog = jest.fn();
        window.setMasterStatus = jest.fn();
        window.safeHTML = jest.fn(v => v);
        window.executePrintInventoryMath = jest.fn().mockResolvedValue(undefined);
        window.executeCleaningInventoryMath = jest.fn().mockResolvedValue(undefined);
        window.eval(PRINT_SRC + '\nwindow.__pjTest = { get job() { return currentPrintJob; }, set job(v) { currentPrintJob = v; } };');
    });
    afterAll(() => {
        if (window._printTimerInterval) clearInterval(window._printTimerInterval);
        jest.useRealTimers();
    });

    beforeEach(() => {
        document.body.innerHTML = '<div id="printMainArea" style="display:block"></div><ul id="printListUI"></ul>' +
            '<input id="layerzNewRunQty" value="5"><input id="layerzRunSuccessQty" value="4"><input id="layerzRunScrapQty" value="1">' +
            '<div id="layerzRunCompleteModal"></div><input id="layerzRunPartName">';
        client = makeClient();
        window.supabaseClient = client;
        window.renderPrintQueue = jest.fn();
        window.renderActivePrintJob = jest.fn();
        window.teSyncTask = jest.fn().mockResolvedValue(undefined);
        window.sysLog = jest.fn();
        window.setMasterStatus = jest.fn();
        window.executePrintInventoryMath = jest.fn().mockResolvedValue(undefined);
        window.printQueueDB = [];
        window.__pjTest.job = null;
        ['a', 'b'].forEach(id => window.neoPrintPending.clear(id));
    });

    const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
    const keysOf = (id) => window.neoPrintPending.entries(id).map(e => e.scope + ':' + e.key).sort();

    // ---------------------------------------------------------- reconcilePrintSelection
    describe('reconcilePrintSelection', () => {
        test('is exported', () => {
            expect(typeof window.reconcilePrintSelection).toBe('function');
        });

        test('a selected job removed from the list moves the selection to the first active job and renders it', () => {
            const a = pj('a'); const b = pj('b'); const c = pj('c', { status: 'Archived' });
            window.printQueueDB = [a, b, c];
            window.selectPrintJob('a');
            window.printQueueDB = [c, b]; // another session deleted "a"
            window.renderPrintQueue.mockClear(); window.renderActivePrintJob.mockClear();
            window.reconcilePrintSelection();
            expect(selected()).toBe(b);
            expect(window.renderActivePrintJob).toHaveBeenCalledWith('b');
            expect(window.renderPrintQueue).toHaveBeenCalled();
        });

        test('a selected job that is now Archived moves the selection the same way', () => {
            const a = pj('a'); const b = pj('b');
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            a.status = 'Archived';
            window.renderActivePrintJob.mockClear();
            window.reconcilePrintSelection();
            expect(selected()).toBe(b);
            expect(window.renderActivePrintJob).toHaveBeenCalledWith('b');
        });

        test('nothing left: the main area is hidden and a later writer returns without writing', async () => {
            const a = pj('a');
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            window.printQueueDB = [];
            window.reconcilePrintSelection();
            expect(selected()).toBeNull();
            expect(document.getElementById('printMainArea').style.display).toBe('none');
            await window.togglePrintTimerPause();
            await window.startLayerzRun();
            expect(client.calls).toEqual([]);
        });

        test('a selected job that is still valid is left alone and the list is not redrawn', () => {
            const a = pj('a'); const b = pj('b');
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            window.renderPrintQueue.mockClear(); window.renderActivePrintJob.mockClear();
            window.reconcilePrintSelection();
            expect(selected()).toBe(a);
            expect(window.renderPrintQueue).not.toHaveBeenCalled();
            expect(window.renderActivePrintJob).not.toHaveBeenCalled();
        });

        test('with no selection it does nothing', () => {
            window.printQueueDB = [pj('a')];
            expect(() => window.reconcilePrintSelection()).not.toThrow();
            expect(selected()).toBeNull();
        });
    });

    // ---------------------------------------------------------- refreshPrintQueue
    describe('refreshPrintQueue', () => {
        test('keeps the selected object, keeps a pending local key against an older fetched row', async () => {
            const a = pj('a', { wip_state: { is_paused: true } });
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            window.neoPrintPending.mark('a', { wip: { is_paused: true } }, Date.now());
            client.fetchRows = () => [pj('a', { wip_state: { is_paused: false, k9: 'theirs' } })];
            await window.refreshPrintQueue();
            expect(selected()).toBe(a);
            expect(window.printQueueDB).toHaveLength(1);
            expect(window.printQueueDB[0]).toBe(a);
            expect(a.wip_state.is_paused).toBe(true);
            expect(a.wip_state.k9).toBe('theirs');
            expect(keysOf('a')).toEqual(['wip:is_paused']);
        });

        test('fetched rows that no longer contain the selected job clear the selection and hide the main area', async () => {
            window.printQueueDB = [pj('a')];
            window.selectPrintJob('a');
            client.fetchRows = () => [pj('b')];
            await window.refreshPrintQueue();
            expect(selected()).toBeNull();
            expect(document.getElementById('printMainArea').style.display).toBe('none');
        });

        test('with no selection the first active job is selected as before', async () => {
            window.printQueueDB = [];
            client.fetchRows = () => [pj('b', { status: 'Archived' }), pj('c')];
            await window.refreshPrintQueue();
            expect(selected().id).toBe('c');
        });
    });

    // ---------------------------------------------------------- simple writers
    describe('pause, start run and pause run', () => {
        const cases = [
            {
                name: 'togglePrintTimerPause',
                job: () => pj('a', { wip_state: { stage_start_time: 1000, is_paused: false } }),
                run: () => window.togglePrintTimerPause(),
                key: 'wip:is_paused'
            },
            {
                name: 'startLayerzRun',
                job: () => pj('a', { wip_state: {} }),
                run: () => window.startLayerzRun(),
                key: 'wip:active_run'
            },
            {
                name: 'toggleLayerzRunPause',
                job: () => pj('a', { wip_state: { active_run: { run_id: 'r1', run_qty: 2, start_time: 1000, is_paused: false, elapsed: 0 } } }),
                run: () => window.toggleLayerzRunPause(),
                key: 'wip:active_run'
            }
        ];

        cases.forEach(({ name, job, run, key }) => {
            test(`${name}: writes to the job selected at click time, notes exist while saving, settled after success`, async () => {
                const a = job(); const b = pj('b');
                window.printQueueDB = [a, b];
                window.selectPrintJob('a');
                client.mode = 'hold';
                window.renderActivePrintJob.mockClear();
                const p = run();
                window.selectPrintJob('b'); // the user moves on while the save is running
                expect(client.calls).toHaveLength(1);
                expect(client.calls[0].col).toBe('id');
                expect(client.calls[0].val).toBe('a');
                expect(keysOf('a')).toContain(key);
                expect(window.neoPrintPending.entries('a').every(e => e.settledAt === null)).toBe(true);
                client.release({ error: null });
                await p;
                expect(window.neoPrintPending.entries('a').length).toBeGreaterThan(0);
                expect(window.neoPrintPending.entries('a').every(e => typeof e.settledAt === 'number')).toBe(true);
                // the success render targets the saved job only while it is still the selected one
                expect(window.renderActivePrintJob).not.toHaveBeenCalledWith('a');
            });

            test(`${name}: the notes are removed after an error result`, async () => {
                const a = job();
                window.printQueueDB = [a];
                window.selectPrintJob('a');
                client.mode = 'hold';
                const p = run();
                expect(keysOf('a')).toContain(key);
                client.release({ error: { message: 'boom' } });
                await p;
                expect(keysOf('a')).toEqual([]);
            });

            test(`${name}: renders the job panel after success while it is still selected`, async () => {
                const a = job();
                window.printQueueDB = [a];
                window.selectPrintJob('a');
                window.renderActivePrintJob.mockClear();
                await run();
                expect(window.renderActivePrintJob).toHaveBeenCalledWith('a');
            });
        });
    });

    // ---------------------------------------------------------- advancePrintStatus
    describe('advancePrintStatus', () => {
        test('Printing: notes for status, started_at and stage_start_time exist before the save and settle after', async () => {
            const a = pj('a', { status: 'Queued', wip_state: {} });
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            client.mode = 'hold';
            const p = window.advancePrintStatus('Printing');
            await flush();
            expect(client.calls).toHaveLength(1);
            const payload = client.calls[0].payload;
            expect(payload.status).toBe('Printing');
            expect(typeof payload.started_at).toBe('string');
            expect(typeof payload.wip_state.stage_start_time).toBe('number');
            expect(client.calls[0].val).toBe('a');
            expect(keysOf('a')).toEqual(expect.arrayContaining(['field:status', 'field:started_at', 'wip:stage_start_time']));
            expect(window.neoPrintPending.entries('a').every(e => e.settledAt === null)).toBe(true);
            client.mode = 'ok';
            client.fetchRows = () => [pj('a', { status: 'Queued', wip_state: {} })]; // an older row comes back after the save
            client.release({ error: null });
            await p;
            expect(a.status).toBe('Printing');
            const status = window.neoPrintPending.entries('a').find(e => e.key === 'status');
            expect(typeof status.settledAt).toBe('number');
        });

        test('a live merge of an older row during the pending save does not change the written start time', async () => {
            const a = pj('a', { status: 'Queued', wip_state: {} });
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            client.mode = 'hold';
            const p = window.advancePrintStatus('Printing');
            await flush();
            const written = client.calls[0].payload.wip_state.stage_start_time;
            expect(typeof written).toBe('number');
            window.NeoRealtimeSync.reconcileSelectedJob(a, pj('a', { status: 'Queued', wip_state: {} }), window.neoPrintPending, Date.now());
            expect(a.wip_state.stage_start_time).toBe(written);
            expect(a.status).toBe('Printing');
            client.mode = 'ok';
            client.release({ error: null });
            await p;
        });

        test('an error result removes the notes and nothing escapes', async () => {
            const a = pj('a', { status: 'Queued', wip_state: {} });
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            client.mode = 'hold';
            const p = window.advancePrintStatus('Printing');
            await flush();
            expect(keysOf('a').length).toBeGreaterThan(0);
            client.release({ error: { message: 'boom' } });
            await expect(p).resolves.toBeUndefined();
            expect(keysOf('a')).toEqual([]);
            expect(window.sysLog).toHaveBeenCalledWith('boom', true);
        });

        test('the write follows the job that was selected when the click started', async () => {
            const a = pj('a', { status: 'Queued', wip_state: {} }); const b = pj('b', { status: 'Queued' });
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            client.mode = 'hold';
            const p = window.advancePrintStatus('Printing');
            await flush();
            window.selectPrintJob('b');
            client.mode = 'ok';
            client.release({ error: null });
            await p;
            expect(client.calls[0].val).toBe('a');
            expect(a.status).toBe('Printing');
            expect(b.status).toBe('Queued');
        });

        test('finalize without runs: one inventory deduction, one Archived write, selection re-pointed once', async () => {
            const a = pj('a', { status: 'Cleaned', wip_state: {} }); const b = pj('b', { status: 'Queued' });
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            await window.advancePrintStatus('Completed', true, 3, 1);
            expect(window.executePrintInventoryMath).toHaveBeenCalledTimes(1);
            const writes = client.calls.filter(c => c.kind === 'update');
            expect(writes).toHaveLength(1);
            expect(writes[0].payload.status).toBe('Archived');
            expect(a.status).toBe('Archived');
            expect(window.neoPrintPending.entries('a').find(e => e.key === 'status').value).toBe('Archived');
        });
    });

    // ---------------------------------------------------------- submitLayerzRun
    describe('submitLayerzRun', () => {
        test('marks the step block right before the save and settles it after success', async () => {
            const a = pj('a', { wip_state: { active_run: { run_id: 'r1', run_qty: 5, start_time: 1000, is_paused: false, elapsed: 0 }, runs: [] } });
            const b = pj('b');
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            window.openLayerzRunCompleteModal();
            client.mode = 'hold';
            const p = window.submitLayerzRun();
            await flush();
            expect(client.calls).toHaveLength(1);
            expect(client.calls[0].val).toBe('a');
            expect(keysOf('a')).toEqual(expect.arrayContaining(['wip:runs', 'wip:active_run']));
            window.selectPrintJob('b');
            client.mode = 'ok';
            client.release({ error: null });
            await p;
            expect(window.neoPrintPending.entries('a').every(e => typeof e.settledAt === 'number')).toBe(true);
            expect(window.teSyncTask).toHaveBeenCalledWith('layerz', 'a', 'comment', expect.objectContaining({ content: expect.stringContaining('Run #1') }));
        });

        test('an error result removes the notes', async () => {
            const a = pj('a', { wip_state: { active_run: { run_id: 'r1', run_qty: 5, start_time: 1000, is_paused: false, elapsed: 0 }, runs: [] } });
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            window.openLayerzRunCompleteModal();
            client.mode = 'hold';
            const p = window.submitLayerzRun();
            await flush();
            client.release({ error: { message: 'boom' } });
            await p;
            expect(keysOf('a')).toEqual([]);
        });
    });

    // ---------------------------------------------------------- modals stay on the job they were opened for
    describe('yield modals act only on the job they were opened for', () => {
        const withRun = (id) => pj(id, { wip_state: { active_run: { run_id: 'r-' + id, run_qty: 5, start_time: 1000, is_paused: false, elapsed: 0 }, runs: [] } });
        const addModalFields = () => {
            document.body.insertAdjacentHTML('beforeend',
                '<div id="finalizePrintModal" style="display:flex"></div>' +
                '<input id="finalizePrintJobId"><input id="finalizePrintSuccess" value="3"><input id="finalizePrintFailed" value="1">' +
                '<button data-click="click_submitFinalizePrint"></button>');
        };
        beforeEach(() => {
            addModalFields();
            window.executeWithButtonAction = jest.fn(async (btn, busy, done, fn) => { await fn(); });
        });

        test('record yield: the job opened in the modal was removed elsewhere and the selection moved, so nothing is written', async () => {
            const a = withRun('a'); const b = withRun('b');
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            window.openLayerzRunCompleteModal();
            window.printQueueDB = [b]; // another session deleted "a"
            window.reconcilePrintSelection();
            expect(selected()).toBe(b);
            await window.submitLayerzRun();
            expect(client.calls.filter(c => c.kind === 'update')).toHaveLength(0);
            expect(b.wip_state.active_run).not.toBeNull();
            expect(document.getElementById('layerzRunCompleteModal').style.display).toBe('none');
            expect(window.setMasterStatus).toHaveBeenCalledWith(expect.stringContaining('another window'), 'mod-error');
        });

        test('record yield: the same job is still selected, so the run is recorded as before', async () => {
            const a = withRun('a');
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            window.openLayerzRunCompleteModal();
            await window.submitLayerzRun();
            const writes = client.calls.filter(c => c.kind === 'update');
            expect(writes).toHaveLength(1);
            expect(writes[0].val).toBe('a');
        });

        test('finalize: the modal was opened for another job than the one now selected, so nothing is written or deducted', async () => {
            const a = pj('a', { status: 'Cleaned' }); const b = pj('b', { status: 'Cleaned' });
            window.printQueueDB = [a, b];
            window.selectPrintJob('b');
            document.getElementById('finalizePrintJobId').value = 'a'; // modal opened for "a", then the selection moved
            await window.submitFinalizePrint();
            expect(client.calls.filter(c => c.kind === 'update')).toHaveLength(0);
            expect(window.executePrintInventoryMath).not.toHaveBeenCalled();
            expect(b.status).toBe('Cleaned');
            expect(document.getElementById('finalizePrintModal').style.display).toBe('none');
            expect(window.setMasterStatus).toHaveBeenCalledWith(expect.stringContaining('another window'), 'mod-error');
        });

        test('finalize: the modal job is still selected, so it is archived as before', async () => {
            const a = pj('a', { status: 'Cleaned' });
            window.printQueueDB = [a];
            window.selectPrintJob('a');
            document.getElementById('finalizePrintJobId').value = 'a';
            await window.submitFinalizePrint();
            const writes = client.calls.filter(c => c.kind === 'update');
            expect(writes).toHaveLength(1);
            expect(writes[0].payload.status).toBe('Archived');
        });
    });

    // ---------------------------------------------------------- deletePrintJob
    describe('deletePrintJob', () => {
        test('clears the job\'s pending notes after the delete succeeds', async () => {
            const a = pj('a'); const b = pj('b');
            window.printQueueDB = [a, b];
            window.selectPrintJob('a');
            window.neoPrintPending.mark('a', { wip: { is_paused: true } }, Date.now());
            const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
            const realRefresh = window.refreshPrintQueue;
            window.refreshPrintQueue = jest.fn();
            await window.deletePrintJob();
            window.refreshPrintQueue = realRefresh;
            confirmSpy.mockRestore();
            expect(client.calls.some(c => c.kind === 'delete' && c.val === 'a')).toBe(true);
            expect(window.neoPrintPending.entries('a')).toEqual([]);
            expect(selected()).toBe(b);
        });
    });

    // ---------------------------------------------------------- source pins
    describe('source pins', () => {
        const slice = (from, to) => PRINT_SRC.slice(PRINT_SRC.indexOf(from), PRINT_SRC.indexOf(to));

        test('advancePrintStatus and submitLayerzRun capture the job and track the write before the update', () => {
            const adv = slice('async function advancePrintStatus', 'async function deletePrintJob');
            const sub = slice('async function submitLayerzRun', 'function initPrintTimers');
            [adv, sub].forEach(body => {
                expect(body).toContain('const job = currentPrintJob');
                expect(body.indexOf('trackPrintWrite(')).toBeGreaterThan(-1);
                expect(body.indexOf('trackPrintWrite(')).toBeLessThan(body.indexOf(".from('print_queue').update("));
            });
        });

        test('deletePrintJob still confirms and re-points the selection', () => {
            const del = slice('async function deletePrintJob', 'async function archiveCurrentPrint');
            expect(del).toContain('confirm(');
            expect(del).toContain("p.status !== 'Archived'");
            expect(del).toContain('renderActivePrintJob(currentPrintJob.id)');
        });
    });
});
