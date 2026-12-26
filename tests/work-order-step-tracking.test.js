/**
 * @jest-environment jsdom
 *
 * fix/hub-followups item 1 (production-module.js side): MAKERZ work-order step saves.
 * - Every quick save (step checkbox, "check all in group", pipeline pause / resume, scrap-draft save) registers a
 *   short-lived pending note through window.neoWoTrack before it is sent, settles it when the save finishes and
 *   removes it when the save fails.
 * - Write side ("read the latest saved block, change only my own steps, write"): window.neoWoSaveKeys queues the
 *   saves of one work order, reads the latest wip_state, applies only the changed keys, writes, and merges the
 *   written block back into the selected copy in place. A failed read falls back to writing the local block.
 * - The status change (advanceWO) only registers pending notes; its writes are otherwise unchanged.
 * - Source pin: every work_orders update that writes the step block is the helper or is tracked.
 *
 * Loads the REAL system-realtime-sync.js (pure core + the live-update handler, booted against a mocked channel),
 * the REAL engine and the REAL production-module.js. Database calls go to a mocked client whose reads and writes
 * can be held open. Plan: docs/plans/fix-hub-followups.md (Agent P).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const RT_SRC = read('assets/js/system-realtime-sync.js');
const PROD_SRC = read('assets/js/production-module.js');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const flush = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 40; i++) await Promise.resolve();
};

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

// ---------------------------------------------------------------- mocked Supabase client
// One client: the realtime channel lifecycle (so the real live-update handler runs) plus a tiny work_orders "server".
let calls = [];
let server = { wip_state: {}, fields: {} };
let holds = { select: [], update: [] };
let failRead = null;
let failUpdate = null;
const channels = [];

function respond(q) {
    if (q.table === 'work_orders' && q.op === 'select') {
        if (failRead) return { data: null, error: { message: failRead } };
        return { data: [{ wip_state: clone(server.wip_state) }], error: null };
    }
    if (q.table === 'work_orders' && q.op === 'update') {
        if (failUpdate) return { data: null, error: { message: failUpdate } };
        const { wip_state: wip, ...rest } = q.payload;
        if (wip !== undefined) server.wip_state = clone(wip);
        Object.assign(server.fields, clone(rest));
        return { data: null, error: null };
    }
    if (q.table === 'print_queue') return { data: [{ id: 1 }], error: null }; // skip the print-job spawn
    return { data: [], error: null };
}

function makeQuery(table) {
    const q = { table, op: 'select', payload: null, filters: [], cols: null };
    const self = {
        select(cols) { if (q.op === 'select') q.cols = cols; return self; },
        update(payload) { q.op = 'update'; q.payload = clone(payload); return self; },
        upsert(payload) { q.op = 'upsert'; q.payload = clone(payload); return self; },
        insert(payload) { q.op = 'insert'; q.payload = clone(payload); return self; },
        delete() { q.op = 'delete'; return self; },
        eq(col, val) { q.filters.push([col, val]); return self; },
        order() { return self; },
        then(resolve, reject) {
            calls.push(q);
            const hold = (q.table === 'work_orders' && holds[q.op] && holds[q.op].length) ? holds[q.op].shift() : null;
            const run = () => respond(q);
            const p = hold ? hold.promise.then(run) : Promise.resolve().then(run);
            return p.then(resolve, reject);
        }
    };
    return self;
}

const client = {
    _session: { access_token: 'x.eyJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.y' },
    channel: jest.fn((topic) => {
        const ch = {
            topic: 'realtime:' + topic,
            handlers: [],
            on: jest.fn(function(type, filter, cb) { this.handlers.push({ type, filter, cb }); return this; }),
            subscribe: jest.fn(function(cb) { this.statusCb = cb; return this; })
        };
        channels.push(ch);
        return ch;
    }),
    removeChannel: jest.fn(async () => 'ok'),
    getChannels: () => channels.slice(),
    realtime: { setAuth: jest.fn() },
    auth: {
        getSession: jest.fn(async () => ({ data: { session: client._session } })),
        onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } }))
    },
    from: jest.fn((table) => makeQuery(table))
};

const woCalls = (op) => calls.filter((c) => c.table === 'work_orders' && c.op === op);
const fireRealtime = (eventType, record) => {
    const ch = channels[channels.length - 1];
    ch.handlers[0].cb({ table: 'work_orders', eventType, new: clone(record), old: { wo_id: record.wo_id } });
};

// ---------------------------------------------------------------- tracker spy (wraps the real window.neoWoTrack)
let tracked = [];
let realTrack = null;
function installTrackSpy() {
    if (!realTrack) realTrack = window.neoWoTrack;
    window.neoWoTrack = jest.fn((wo, opts) => {
        const t = realTrack(wo, opts);
        const entry = { woId: wo && wo.wo_id, opts: clone(opts), done: jest.fn((ok) => t.done(ok)) };
        tracked.push(entry);
        return { done: entry.done };
    });
}
const pending = (id = 'WO-1') => window.neoWoPending.entries(id);

let N;

beforeAll(async () => {
    document.body.innerHTML = '';
    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;
    window.sysLog = jest.fn();
    window.setMasterStatus = jest.fn();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    require('../assets/js/neogleamz-engine.js');
    window.supabaseClient = client;
    window.__neoRealtimeSyncBooted = false;
    delete window.NeoRealtimeSync;
    window.eval(RT_SRC);
    N = window.NeoRealtimeSync;
    await flush();
    window.eval(PROD_SRC);
});

afterAll(async () => {
    if (N && typeof N._dispose === 'function') await N._dispose();
    delete window.DOMPurify;
    delete global.DOMPurify;
});

let selected;
beforeEach(() => {
    calls = [];
    holds = { select: [], update: [] };
    failRead = null;
    failUpdate = null;
    tracked = [];
    server = { wip_state: { k9: 'theirs' }, fields: {} };
    if (window.neoWoPending) ['WO-1', 'WO-2'].forEach((id) => window.neoWoPending.clear(id));
    installTrackSpy();
    window.sysLog = jest.fn();
    window.setMasterStatus = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.confirm = jest.fn(() => true);
    window.teSyncTask = jest.fn(async () => {});
    window.renderActiveWO = jest.fn();
    window.renderWOList = jest.fn();
    window.renderArchiveList = jest.fn();
    window.executeWithButtonAction = jest.fn(async (_id, _l, _s, cb) => cb());
    window.currentUser = { id: 'u-1', email: 'op@example.test' };
    selected = { wo_id: 'WO-1', product_name: 'Haloz', qty: 2, status: 'Picking', label: null, routing: {}, started_at: '2026-12-01T00:00:00.000Z', completed_at: null, wip_state: { stale_local: true } };
    window.workOrdersDB = [{ wo_id: 'WO-0', status: 'Queued', wip_state: {} }, selected];
    window.currentWO = selected;
    document.body.innerHTML = `
        <div class="checklist-item"><input type="checkbox" id="c0" class="pickgrp_0-chk wip-checkbox" data-key="pick_0"><div class="chk-text">Step zero</div></div>
        <div class="checklist-item"><input type="checkbox" id="c1" class="pickgrp_0-chk wip-checkbox" data-key="pick_1"><div class="chk-text">Step one</div></div>
        <div class="checklist-item done"><input type="checkbox" id="c2" class="pickgrp_0-chk wip-checkbox" data-key="pick_2" checked><div class="chk-text">Step two</div></div>
        <div><span>Group A</span><button class="btn-check-all" data-grp-id="pickgrp_0">✓ All</button></div>
        <div id="finalizeWoModal" style="display:flex"></div>
        <button id="finalizeWoActionBtn">Save Tally Draft</button>
        <input class="wo-scrap-input" data-key="RECIPE:::Haloz__BUILD" value="2">
        <input class="wo-scrap-input" data-key="RAW:::Screw" value="0">`;
});

const clickStep = (id, checked) => {
    const chk = document.getElementById(id);
    chk.checked = checked;
    return window.toggleWIPCheckbox(chk, chk.getAttribute('data-key'));
};

describe('quick-save helper is exposed', () => {
    test('window.neoWoSaveKeys exists and resolves with an error field', async () => {
        expect(typeof window.neoWoSaveKeys).toBe('function');
        const res = await window.neoWoSaveKeys(selected, { k1: true });
        expect(res).toHaveProperty('error', null);
    });
});

describe('pending notes for a step checkbox', () => {
    test('registers a note for exactly the toggled key before the save is sent, settles it when the save resolves', async () => {
        const gate = deferred();
        holds.select.push(gate);
        const p = clickStep('c0', true);
        expect(window.neoWoTrack).toHaveBeenCalledTimes(1);
        expect(tracked[0].woId).toBe('WO-1');
        expect(tracked[0].opts).toEqual({ wip: { pick_0: true } });
        expect(pending()).toEqual([expect.objectContaining({ key: 'pick_0', value: true, settledAt: null })]);
        await flush();
        expect(woCalls('update')).toHaveLength(0); // nothing written yet: the read is still open
        gate.resolve();
        await p;
        expect(woCalls('update')).toHaveLength(1);
        expect(tracked[0].done).toHaveBeenCalledWith(true);
        expect(pending()[0].settledAt).not.toBeNull();
    });

    test('removes the note when the save returns an error', async () => {
        failUpdate = 'write refused';
        await clickStep('c0', true);
        expect(tracked[0].done).toHaveBeenCalledWith(false);
        expect(pending()).toEqual([]);
    });

    test('keeps the step-comment sync', async () => {
        await clickStep('c0', true);
        // jsdom has no innerText, so the step name falls back to the key ("pick 0"), as the code does today.
        expect(window.teSyncTask).toHaveBeenCalledWith('batchez', 'WO-1', 'comment', { content: '☑️ Step "pick 0" marked as Completed.' });
    });
});

describe('write side: fresh read, only my keys, merge back', () => {
    test('reads the latest wip_state of this work order', async () => {
        await clickStep('c0', true);
        const sel = woCalls('select');
        expect(sel).toHaveLength(1);
        expect(sel[0].cols).toBe('wip_state');
        expect(sel[0].filters).toEqual([['wo_id', 'WO-1']]);
    });

    test('the payload is the fresh block plus only the toggled key (not the local block)', async () => {
        await clickStep('c0', true);
        const upd = woCalls('update');
        expect(upd).toHaveLength(1);
        expect(upd[0].payload).toEqual({ wip_state: { k9: 'theirs', pick_0: true } });
        expect(upd[0].filters).toEqual([['wo_id', 'WO-1']]);
    });

    test('a key written by another session between two clicks is in the second payload', async () => {
        await clickStep('c0', true);
        server.wip_state.k10 = 'theirs-too';
        await clickStep('c1', true);
        expect(woCalls('update')[1].payload.wip_state).toEqual({ k9: 'theirs', pick_0: true, k10: 'theirs-too', pick_1: true });
    });

    test('the written block is merged back in place: the selected copy gains the other session keys', async () => {
        const block = selected.wip_state;
        await clickStep('c0', true);
        expect(window.currentWO).toBe(selected);
        expect(selected.wip_state).toBe(block);
        expect(selected.wip_state).toEqual({ k9: 'theirs', pick_0: true });
    });

    test('a failed read falls back to writing the local block and logs one line', async () => {
        failRead = 'network down';
        await clickStep('c0', true);
        const upd = woCalls('update');
        expect(upd).toHaveLength(1);
        expect(upd[0].payload).toEqual({ wip_state: { stale_local: true, pick_0: true } });
        expect(window.sysLog).toHaveBeenCalledTimes(1);
        expect(String(window.sysLog.mock.calls[0][0])).toMatch(/WO-1/);
        expect(tracked[0].done).toHaveBeenCalledWith(true);
    });
});

describe('ordering: one queue per work order', () => {
    test('two quick toggles write in order and both steps end up checked (echo of the first arriving in between)', async () => {
        const firstWrite = deferred();
        holds.update.push(firstWrite);
        const p1 = clickStep('c0', true);
        await flush();
        expect(woCalls('update')).toHaveLength(1); // first write sent and held open
        const p2 = clickStep('c1', true);
        await flush();
        expect(woCalls('select')).toHaveLength(1); // the second save waits: no second read yet
        firstWrite.resolve();
        await p1;
        // the echo of the first save arrives before the second save is written
        fireRealtime('UPDATE', { ...selected, wip_state: { k9: 'theirs', pick_0: true } });
        expect(selected.wip_state.pick_1).toBe(true); // own un-echoed click kept
        await p2;
        const upd = woCalls('update');
        expect(upd).toHaveLength(2);
        expect(upd[1].payload.wip_state).toEqual({ k9: 'theirs', pick_0: true, pick_1: true });
        expect(selected.wip_state).toEqual({ k9: 'theirs', pick_0: true, pick_1: true });
        expect(window.currentWO).toBe(selected);
    });

    test('different work orders do not wait for each other', async () => {
        const other = { wo_id: 'WO-2', wip_state: {} };
        const held = deferred();
        holds.update.push(held);
        const p1 = window.neoWoSaveKeys(selected, { a: 1 });
        await flush();
        const p2 = window.neoWoSaveKeys(other, { b: 2 });
        await flush();
        expect(woCalls('update').map((c) => c.filters[0][1])).toEqual(['WO-1', 'WO-2']);
        held.resolve();
        await Promise.all([p1, p2]);
    });
});

describe('after a live update from another session (real handler)', () => {
    test('the next quick save carries the other session key and the user change, even on the fallback write', async () => {
        fireRealtime('UPDATE', { ...selected, wip_state: { k9: 'theirs', from_b: 'B' } });
        expect(window.currentWO).toBe(selected);
        expect(window.workOrdersDB[1]).toBe(selected);
        failRead = 'network down';
        await clickStep('c0', true);
        expect(woCalls('update')[0].payload.wip_state).toEqual({ k9: 'theirs', from_b: 'B', pick_0: true });
    });

    test('with the fresh read the payload also has both', async () => {
        server.wip_state = { k9: 'theirs', from_b: 'B' };
        fireRealtime('UPDATE', { ...selected, wip_state: { k9: 'theirs', from_b: 'B' } });
        await clickStep('c0', true);
        expect(woCalls('update')[0].payload.wip_state).toEqual({ k9: 'theirs', from_b: 'B', pick_0: true });
    });
});

describe('the other quick-save paths use the same helper', () => {
    test('"check all in group" registers only the keys it changes and writes fresh + those keys', async () => {
        await window.checkAllInGroup('pickgrp_0');
        expect(tracked).toHaveLength(1);
        expect(tracked[0].opts).toEqual({ wip: { pick_0: true, pick_1: true } });
        expect(woCalls('select')).toHaveLength(1);
        expect(woCalls('update')[0].payload).toEqual({ wip_state: { k9: 'theirs', pick_0: true, pick_1: true } });
        expect(window.sysLog).toHaveBeenCalledWith('Checked group in WO WO-1');
        expect(window.teSyncTask).toHaveBeenCalledWith('batchez', 'WO-1', 'comment', expect.objectContaining({ content: expect.stringContaining('Completed all tasks') }));
        expect(tracked[0].done).toHaveBeenCalledWith(true);
    });

    test('"check all in group" with nothing to change saves nothing', async () => {
        ['c0', 'c1'].forEach((id) => { document.getElementById(id).checked = true; });
        await window.checkAllInGroup('pickgrp_0');
        expect(tracked).toHaveLength(0);
        expect(woCalls('update')).toHaveLength(0);
    });

    test('pipeline pause registers the timer keys and re-renders', async () => {
        const now = jest.spyOn(Date, 'now').mockReturnValue(50000);
        selected.wip_state = { active_stage: 'Picking', stage_start_time: 20000, is_paused: false, elapsed_picking: 1000 };
        await window.togglePipelinePause();
        now.mockRestore();
        const changes = { elapsed_picking: 31000, stage_start_time: null, is_paused: true };
        expect(tracked[0].opts).toEqual({ wip: changes });
        expect(woCalls('update')[0].payload).toEqual({ wip_state: { k9: 'theirs', ...changes } });
        expect(window.renderActiveWO).toHaveBeenCalledWith('WO-1');
    });

    test('pipeline resume registers the timer keys', async () => {
        const now = jest.spyOn(Date, 'now').mockReturnValue(70000);
        selected.wip_state = { active_stage: 'Production', stage_start_time: null, is_paused: true, elapsed_production: 5 };
        await window.togglePipelinePause();
        now.mockRestore();
        expect(tracked[0].opts).toEqual({ wip: { stage_start_time: 70000, is_paused: false } });
        expect(woCalls('update')[0].payload.wip_state).toEqual({ k9: 'theirs', stage_start_time: 70000, is_paused: false });
    });

    test('scrap-draft save registers scrap_draft, keeps the button lock and writes fresh + the draft', async () => {
        await window.saveDraftScrap();
        expect(window.executeWithButtonAction).toHaveBeenCalledWith('finalizeWoActionBtn', expect.any(String), expect.any(String), expect.any(Function));
        expect(tracked[0].opts).toEqual({ wip: { scrap_draft: { 'RECIPE:::Haloz__BUILD': 2 } } });
        expect(woCalls('update')[0].payload).toEqual({ wip_state: { k9: 'theirs', scrap_draft: { 'RECIPE:::Haloz__BUILD': 2 } } });
        expect(window.teSyncTask).toHaveBeenCalledWith('batchez', 'WO-1', 'comment', expect.objectContaining({ content: expect.stringContaining('Scrap Tally Draft Updated') }));
    });

    test('scrap-draft save failure is reported and the note removed', async () => {
        failUpdate = 'write refused';
        await window.saveDraftScrap();
        expect(window.sysLog).toHaveBeenCalledWith('write refused', true);
        expect(pending()).toEqual([]);
        expect(window.teSyncTask).not.toHaveBeenCalled();
    });
});

describe('status change (advanceWO): pending notes only, writes unchanged', () => {
    beforeEach(() => {
        window.inventoryDB = {};
        window.uuidMap = {};
        window.calculateExactWODeductions = jest.fn(() => ({ raws_production: {}, raws_assembly: {}, pulls: {}, built_subs: {} }));
    });

    test('Queued -> Picking registers the changed step keys and order fields; payload as before; no fresh read', async () => {
        const now = jest.spyOn(Date, 'now').mockReturnValue(90000);
        selected.status = 'Queued';
        selected.started_at = null;
        selected.wip_state = { stale_local: true };
        await window.advanceWO('Picking');
        now.mockRestore();
        expect(woCalls('select')).toHaveLength(0);
        const upd = woCalls('update');
        expect(upd).toHaveLength(1);
        expect(upd[0].payload).toEqual({
            status: 'Picking',
            wip_state: { stale_local: true, stage_start_time: 90000, active_stage: 'Picking', is_paused: false },
            started_at: selected.started_at
        });
        expect(tracked).toHaveLength(1);
        expect(tracked[0].opts).toEqual({
            wip: { stage_start_time: 90000, active_stage: 'Picking', is_paused: false },
            fields: { status: 'Picking', started_at: selected.started_at }
        });
        expect(tracked[0].done).toHaveBeenCalledWith(true);
        expect(selected.status).toBe('Picking');
    });

    test('Picking -> In Production tracks the materials-pulled write and the status write', async () => {
        selected.wip_state = { active_stage: 'Picking', stage_start_time: null, is_paused: true };
        await window.advanceWO('In Production');
        const upd = woCalls('update');
        expect(upd).toHaveLength(2);
        expect(upd[0].payload).toEqual({ wip_state: { active_stage: 'Picking', stage_start_time: null, is_paused: true, materials_pulled: true } });
        expect(tracked.map((t) => t.opts.wip && Object.keys(t.opts.wip).sort())).toEqual([
            ['materials_pulled'],
            ['active_stage', 'is_paused', 'stage_start_time']
        ]);
        expect(tracked[1].opts.fields).toEqual({ status: 'In Production' });
        expect(upd[1].payload.status).toBe('In Production');
        expect(upd[1].payload.wip_state.materials_pulled).toBe(true);
        tracked.forEach((t) => expect(t.done).toHaveBeenCalledWith(true));
    });

    test('a failed status write removes its notes and is reported', async () => {
        failUpdate = 'write refused';
        selected.status = 'Queued';
        await window.advanceWO('Picking');
        expect(tracked[0].done).toHaveBeenCalledWith(false);
        expect(pending()).toEqual([]);
        expect(window.setMasterStatus).toHaveBeenLastCalledWith('Error', 'mod-error');
    });

    test('a live update arriving while the status change is in flight still leaves a complete block in the write', async () => {
        selected.wip_state = { active_stage: 'Picking', stage_start_time: null, is_paused: true, pick_0: true };
        const held = deferred();
        holds.update.push(held); // hold the materials-pulled write open
        const p = window.advanceWO('In Production');
        await flush();
        expect(woCalls('update')).toHaveLength(1);
        fireRealtime('UPDATE', { ...selected, wip_state: { active_stage: 'Picking', stage_start_time: null, is_paused: true, pick_0: true, from_b: 'B' } });
        held.resolve();
        await p;
        const final = woCalls('update')[1].payload.wip_state;
        expect(final).toEqual(expect.objectContaining({ pick_0: true, from_b: 'B', materials_pulled: true, active_stage: 'Production', is_paused: false }));
    });
});

describe('source pin: no unwrapped step-block writer', () => {
    test('every work_orders update that writes wip_state is the helper or tracked', () => {
        const lines = PROD_SRC.split('\n');
        const sites = [];
        lines.forEach((line, i) => { if (line.includes("from('work_orders').update(")) sites.push(i); });
        expect(sites.length).toBeGreaterThan(0);
        const helperStart = lines.findIndex((l) => /async function runWoKeySave\(/.test(l));
        expect(helperStart).toBeGreaterThan(-1);
        let helperEnd = helperStart + 1;
        while (helperEnd < lines.length && !/^}/.test(lines[helperEnd])) helperEnd++;
        const offenders = [];
        sites.forEach((i) => {
            const line = lines[i];
            const writesQtyOnly = /update\(\{\s*$/.test(line) && /qty: newQty/.test(lines[i + 1] || '');
            const writesArchiveOnly = /update\(\{\s*status:\s*'Archived'\s*\}\)/.test(line);
            if (writesQtyOnly || writesArchiveOnly) return;
            if (i > helperStart && i < helperEnd) return; // the quick-save helper itself
            const before = lines.slice(Math.max(0, i - 30), i).join('\n');
            if (/neoWoTrack\(/.test(before)) return;
            offenders.push(`${i + 1}: ${line.trim()}`);
        });
        expect(offenders).toEqual([]);
        expect(lines.slice(helperStart, helperEnd).filter((l) => l.includes("from('work_orders').update(")).length).toBe(1);
    });

    test('the four quick-save paths call the helper and no longer write the whole local block themselves', () => {
        const body = (name) => {
            const start = PROD_SRC.search(new RegExp(`(function ${name}\\(|window\\.${name} = async function)`));
            expect(start).toBeGreaterThan(-1);
            const next = PROD_SRC.slice(start + 10).search(/\n(async function |function |window\.[A-Za-z]+ = |\/\/ =+ GLOBAL BINDINGS)/);
            expect(next).toBeGreaterThan(-1);
            return PROD_SRC.slice(start, start + 10 + next);
        };
        ['toggleWIPCheckbox', 'checkAllInGroup', 'togglePipelinePause', 'saveDraftScrap'].forEach((n) => {
            const b = body(n);
            expect(b).toMatch(/saveWoKeys\(/);
            expect(b).not.toMatch(/from\('work_orders'\)\.update\(/);
        });
    });
});
