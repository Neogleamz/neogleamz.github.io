/**
 * @jest-environment jsdom
 *
 * system-realtime-sync.js pure core: the selected-work-order merge
 * (sameValue, diffKeys, applyKeys, createPendingStore, mergeWorkOrder, applyInPlace)
 * and the neoWoPending / neoWoTrack globals.
 * Rule under test: pending local changes win until their echo arrives; everything else comes from the server.
 * Plan: docs/plans/fix-hub-followups.md ("Item 1 design"). Fixed clock values only, no real timers.
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'assets/js/system-realtime-sync.js'), 'utf8');

function loadPure() {
    delete window.NeoRealtimeSync;
    delete window.neoWoPending;
    delete window.neoWoTrack;
    const saved = window.supabaseClient;
    window.supabaseClient = undefined;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    window.eval(SRC);
    warn.mockRestore();
    log.mockRestore();
    window.supabaseClient = saved;
    return window.NeoRealtimeSync;
}

const deepFreeze = (o) => {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
        Object.freeze(o);
        Object.keys(o).forEach(k => deepFreeze(o[k]));
    }
    return o;
};

describe('work order merge (pure core)', () => {
    let N;
    beforeAll(() => { N = loadPure(); });

    const wo = (wip, extra = {}) => ({ wo_id: 'WO-1', status: 'Pending', started_at: null, completed_at: null, wip_state: wip, ...extra });

    test('exposes the contract and the two timing constants', () => {
        ['sameValue', 'diffKeys', 'applyKeys', 'createPendingStore', 'mergeWorkOrder', 'applyInPlace'].forEach(n => {
            expect(typeof N[n]).toBe('function');
        });
        expect(N.SETTLED_GRACE_MS).toBe(15000);
        expect(N.UNSETTLED_MAX_MS).toBe(60000);
    });

    // ------------------------------------------------------------ sameValue
    describe('sameValue', () => {
        test('primitives', () => {
            expect(N.sameValue(1, 1)).toBe(true);
            expect(N.sameValue('a', 'a')).toBe(true);
            expect(N.sameValue(true, true)).toBe(true);
            expect(N.sameValue(true, false)).toBe(false);
            expect(N.sameValue(NaN, NaN)).toBe(true);
        });
        test('number vs string is not equal', () => {
            expect(N.sameValue(1, '1')).toBe(false);
            expect(N.sameValue(0, '')).toBe(false);
            expect(N.sameValue(true, 'true')).toBe(false);
        });
        test('null vs missing is not equal; two missing are equal', () => {
            expect(N.sameValue(null, undefined)).toBe(false);
            expect(N.sameValue({ a: null }, {})).toBe(false);
            expect(N.sameValue(undefined, undefined)).toBe(true);
            expect(N.sameValue(null, null)).toBe(true);
        });
        test('nested objects are equal regardless of key order', () => {
            expect(N.sameValue({ a: 1, b: { c: [1, 2], d: 'x' } }, { b: { d: 'x', c: [1, 2] }, a: 1 })).toBe(true);
            expect(N.sameValue({ a: 1 }, { a: 2 })).toBe(false);
            expect(N.sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
        });
        test('arrays are order-sensitive and length-sensitive', () => {
            expect(N.sameValue([1, 2, 3], [1, 2, 3])).toBe(true);
            expect(N.sameValue([1, 2, 3], [3, 2, 1])).toBe(false);
            expect(N.sameValue([1, 2], [1, 2, 3])).toBe(false);
            expect(N.sameValue([], {})).toBe(false);
        });
    });

    // ------------------------------------------------------------ diffKeys
    describe('diffKeys', () => {
        test('added, removed, changed and unchanged keys', () => {
            const before = { same: 1, changed: 'a', removed: true };
            const after = { same: 1, changed: 'b', added: 2 };
            expect(N.diffKeys(before, after).sort()).toEqual(['added', 'changed', 'removed']);
        });
        test('nested values compare deeply', () => {
            expect(N.diffKeys({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } })).toEqual([]);
            expect(N.diffKeys({ a: { x: 1 } }, { a: { x: 2 } })).toEqual(['a']);
        });
        test('non-object inputs give an empty list', () => {
            expect(N.diffKeys(null, null)).toEqual([]);
            expect(N.diffKeys(undefined, 'x')).toEqual([]);
            expect(N.diffKeys(5, { a: 1 })).toEqual([]);
            expect(N.diffKeys({ a: 1 }, null)).toEqual([]);
            expect(N.diffKeys([1], [2])).toEqual([]);
        });
    });

    // ------------------------------------------------------------ applyKeys
    describe('applyKeys', () => {
        test('returns a new object and does not mutate its inputs', () => {
            const fresh = deepFreeze({ a: 1, other: { z: 9 } });
            const changes = deepFreeze({ a: 2, b: { c: 3 } });
            const out = N.applyKeys(fresh, changes);
            expect(out).not.toBe(fresh);
            expect(out).toEqual({ a: 2, other: { z: 9 }, b: { c: 3 } });
        });
        test('keeps fresh keys that are not in the change list', () => {
            expect(N.applyKeys({ k9: 'other-session', k1: false }, { k1: true })).toEqual({ k9: 'other-session', k1: true });
        });
        test('a missing fresh block gives a block with just the changes', () => {
            expect(N.applyKeys(null, { a: 1 })).toEqual({ a: 1 });
            expect(N.applyKeys(undefined, { a: 1 })).toEqual({ a: 1 });
        });
        test('a fresh block stored as a JSON string is parsed first', () => {
            expect(N.applyKeys('{"k9":1}', { k1: true })).toEqual({ k9: 1, k1: true });
        });
        test('an undefined change value removes the key', () => {
            expect(N.applyKeys({ a: 1, b: 2 }, { a: undefined })).toEqual({ b: 2 });
        });
        test('the result does not share nested objects with the change list', () => {
            const changes = { draft: { qty: 1 } };
            const out = N.applyKeys({}, changes);
            changes.draft.qty = 99;
            expect(out.draft.qty).toBe(1);
        });
    });

    // ------------------------------------------------------------ pending store
    describe('createPendingStore', () => {
        test('mark records value, scope and times; entries() is empty for an unknown order', () => {
            const s = N.createPendingStore();
            expect(s.entries('nope')).toEqual([]);
            s.mark('WO-1', { wip: { k1: true }, fields: { status: 'In Progress' } }, 1000);
            const e = s.entries('WO-1');
            expect(e).toHaveLength(2);
            expect(e).toEqual(expect.arrayContaining([
                expect.objectContaining({ scope: 'wip', key: 'k1', value: true, markedAt: 1000, settledAt: null }),
                expect.objectContaining({ scope: 'field', key: 'status', value: 'In Progress', markedAt: 1000, settledAt: null })
            ]));
        });
        test('mark twice for the same key keeps the latest value', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.mark('WO-1', { wip: { k1: false } }, 2000);
            const e = s.entries('WO-1');
            expect(e).toHaveLength(1);
            expect(e[0]).toMatchObject({ key: 'k1', value: false, markedAt: 2000, settledAt: null });
        });
        test('settle(ok) stamps settledAt; settle(not ok) removes the note', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true, k2: true } }, 1000);
            s.settle('WO-1', { wip: ['k1'] }, true, 1500);
            s.settle('WO-1', { wip: ['k2'] }, false, 1500);
            const e = s.entries('WO-1');
            expect(e).toHaveLength(1);
            expect(e[0]).toMatchObject({ key: 'k1', settledAt: 1500 });
        });
        test('settle accepts a plain array as wip keys and ignores unknown keys', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            expect(() => s.settle('WO-1', ['k1', 'nope'], true, 1200)).not.toThrow();
            expect(s.entries('WO-1')[0].settledAt).toBe(1200);
        });
        test('a second save of the same key in flight keeps the note unsettled until it finishes', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.mark('WO-1', { wip: { k1: false } }, 1100);
            s.settle('WO-1', { wip: ['k1'] }, true, 1200);
            expect(s.entries('WO-1')[0]).toMatchObject({ value: false, settledAt: null });
            s.settle('WO-1', { wip: ['k1'] }, true, 1300);
            expect(s.entries('WO-1')[0]).toMatchObject({ value: false, settledAt: 1300 });
        });
        test('a failed save never removes the note of a later save still in flight', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.mark('WO-1', { wip: { k1: false } }, 1100);
            s.settle('WO-1', { wip: ['k1'] }, false, 1200);
            expect(s.entries('WO-1')).toHaveLength(1);
            s.settle('WO-1', { wip: ['k1'] }, false, 1300);
            expect(s.entries('WO-1')).toEqual([]);
        });
        test('mark stores a copy of the value (later changes to the caller object do not leak in)', () => {
            const s = N.createPendingStore();
            const draft = { qty: 1 };
            s.mark('WO-1', { wip: { scrap_draft: draft } }, 1000);
            draft.qty = 50;
            expect(s.entries('WO-1')[0].value).toEqual({ qty: 1 });
        });
        test('consume replaces the entries of one order; an empty list clears it', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true, k2: true } }, 1000);
            s.consume('WO-1', s.entries('WO-1').filter(e => e.key === 'k2'));
            expect(s.entries('WO-1').map(e => e.key)).toEqual(['k2']);
            s.consume('WO-1', []);
            expect(s.entries('WO-1')).toEqual([]);
        });
        test('clear(woId) empties one order only', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.mark('WO-2', { wip: { k1: true } }, 1000);
            s.clear('WO-1');
            expect(s.entries('WO-1')).toEqual([]);
            expect(s.entries('WO-2')).toHaveLength(1);
        });
        test('order ids are compared as strings', () => {
            const s = N.createPendingStore();
            s.mark(7, { wip: { k1: true } }, 1000);
            expect(s.entries('7')).toHaveLength(1);
        });
        test('entries() returns copies (editing them does not change the store)', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.entries('WO-1')[0].value = 'tampered';
            expect(s.entries('WO-1')[0].value).toBe(true);
        });
    });

    // ------------------------------------------------------------ mergeWorkOrder: base cases
    describe('mergeWorkOrder: base cases', () => {
        test('no pending notes: incoming wins for every key and local-only keys are dropped', () => {
            const local = wo({ a: 1, localOnly: true, shared: 'old' });
            const incoming = wo({ a: 1, shared: 'new', fromServer: 5 }, { status: 'In Progress' });
            const { record, remaining } = N.mergeWorkOrder(local, incoming, [], 5000);
            expect(record.wip_state).toEqual({ a: 1, shared: 'new', fromServer: 5 });
            expect(record.status).toBe('In Progress');
            expect(remaining).toEqual([]);
        });
        test('an incoming step block stored as a JSON string is parsed', () => {
            const incoming = wo('{"k1":true,"n":{"x":1}}');
            const { record, unreadable } = N.mergeWorkOrder(wo({}), incoming, [], 5000);
            expect(record.wip_state).toEqual({ k1: true, n: { x: 1 } });
            expect(unreadable).toBeFalsy();
        });
        test('an unreadable incoming block keeps the local block and flags the result', () => {
            const local = wo({ k1: true });
            const incoming = wo('{not json', { status: 'In Progress' });
            const res = N.mergeWorkOrder(local, incoming, [], 5000);
            expect(res.unreadable).toBe(true);
            expect(res.record.wip_state).toEqual({ k1: true });
            expect(res.record.status).toBe('In Progress');
        });
        test('a local block stored as a JSON string is parsed when the incoming block is missing', () => {
            const incoming = { wo_id: 'WO-1', status: 'Pending' }; // column omitted from the payload
            const res = N.mergeWorkOrder(wo('{"k1":true}'), incoming, [], 5000);
            expect(res.record.wip_state).toEqual({ k1: true });
            expect(res.unreadable).toBeFalsy();
        });
        test('incoming null block stays null when nothing is pending', () => {
            const res = N.mergeWorkOrder(wo({ k1: true }), wo(null), [], 5000);
            expect(res.record.wip_state).toBeNull();
        });
        test('incoming null block with a pending key gives a block with that key', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            const res = N.mergeWorkOrder(wo({ k1: true }), wo(null), s.entries('WO-1'), 2000);
            expect(res.record.wip_state).toEqual({ k1: true });
        });
    });

    // ------------------------------------------------------------ mergeWorkOrder: owner's scenarios
    describe("mergeWorkOrder: the owner's scenarios", () => {
        let s;
        const merge = (local, incoming, now) => {
            const res = N.mergeWorkOrder(local, incoming, s.entries('WO-1'), now);
            s.consume('WO-1', res.remaining);
            return res;
        };
        beforeEach(() => { s = N.createPendingStore(); });

        test('(a) own save k1 pending, echo arrives with k1 equal: note cleared, value kept', () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.settle('WO-1', { wip: ['k1'] }, true, 1100);
            const res = merge(wo({ k1: true }), wo({ k1: true }), 1200);
            expect(res.record.wip_state).toEqual({ k1: true });
            expect(res.remaining).toEqual([]);
            expect(s.entries('WO-1')).toEqual([]);
        });

        test('(b) k1 saved then k2 clicked before the echo of k1: k2 kept, k1 cleared, then the full echo clears k2', () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.settle('WO-1', { wip: ['k1'] }, true, 1100);
            s.mark('WO-1', { wip: { k2: true } }, 1150);
            const local = wo({ k1: true, k2: true });

            const echo1 = merge(local, wo({ k1: true }), 1200);
            expect(echo1.record.wip_state).toEqual({ k1: true, k2: true });
            expect(echo1.remaining.map(e => e.key)).toEqual(['k2']);

            s.settle('WO-1', { wip: ['k2'] }, true, 1250);
            const echo2 = merge(local, wo({ k1: true, k2: true }), 1300);
            expect(echo2.record.wip_state).toEqual({ k1: true, k2: true });
            expect(echo2.remaining).toEqual([]);
        });

        test('(c) k1 toggled on then off quickly: the echo of "on" keeps local "off"; the echo of "off" clears', () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.mark('WO-1', { wip: { k1: false } }, 1050);
            const local = wo({ k1: false });
            const echoOn = merge(local, wo({ k1: true }), 1100);
            expect(echoOn.record.wip_state.k1).toBe(false);
            expect(echoOn.remaining).toHaveLength(1);
            const echoOff = merge(local, wo({ k1: false }), 1200);
            expect(echoOff.record.wip_state.k1).toBe(false);
            expect(echoOff.remaining).toEqual([]);
        });

        test("(d) another session changes k9 while k1 is pending: result has the other session's k9 and the local k1", () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            const res = merge(wo({ k1: true }), wo({ k9: 'theirs' }), 1100);
            expect(res.record.wip_state).toEqual({ k9: 'theirs', k1: true });
            expect(res.remaining).toHaveLength(1);
        });

        test('(e) another session changes the same key before our echo: ours kept until our echo, then the later incoming wins', () => {
            s.mark('WO-1', { wip: { k1: 'mine' } }, 1000);
            s.settle('WO-1', { wip: ['k1'] }, true, 1050);
            const theirs = merge(wo({ k1: 'mine' }), wo({ k1: 'theirs' }), 1100);
            expect(theirs.record.wip_state.k1).toBe('mine');
            expect(theirs.remaining).toHaveLength(1);
            const ourEcho = merge(wo({ k1: 'mine' }), wo({ k1: 'mine' }), 1200);
            expect(ourEcho.remaining).toEqual([]);
            const later = merge(wo({ k1: 'mine' }), wo({ k1: 'theirs-later' }), 1300);
            expect(later.record.wip_state.k1).toBe('theirs-later');
        });

        test('(f) a note settled more than 15 s ago and never echoed is dropped: the incoming value wins', () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.settle('WO-1', { wip: ['k1'] }, true, 2000);
            const atEdge = merge(wo({ k1: true }), wo({ k1: false }), 2000 + 15000);
            expect(atEdge.record.wip_state.k1).toBe(true); // exactly 15 s: still held
            const past = merge(wo({ k1: true }), wo({ k1: false }), 2000 + 15001);
            expect(past.record.wip_state.k1).toBe(false);
            expect(past.remaining).toEqual([]);
        });

        test('(g) an unsettled note older than 60 s is dropped: the incoming value wins', () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            const atEdge = merge(wo({ k1: true }), wo({ k1: false }), 1000 + 60000);
            expect(atEdge.record.wip_state.k1).toBe(true);
            const past = merge(wo({ k1: true }), wo({ k1: false }), 1000 + 60001);
            expect(past.record.wip_state.k1).toBe(false);
            expect(past.remaining).toEqual([]);
        });

        test('(h) a failed save removes the note at once: the server value wins', () => {
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            s.settle('WO-1', { wip: ['k1'] }, false, 1010);
            const res = merge(wo({ k1: true }), wo({ k1: false }), 1020);
            expect(res.record.wip_state.k1).toBe(false);
            expect(res.remaining).toEqual([]);
        });

        test('a pending key the server has not got yet is kept even when the incoming block lacks it', () => {
            s.mark('WO-1', { wip: { fresh: true } }, 1000);
            const res = merge(wo({ fresh: true }), wo({}), 1100);
            expect(res.record.wip_state).toEqual({ fresh: true });
        });
    });

    // ------------------------------------------------------------ top-level fields
    describe('mergeWorkOrder: top-level order fields', () => {
        test('a pending status is kept against an older echo and cleared by its own echo', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { fields: { status: 'In Progress', started_at: '2026-01-01T00:00:00Z' } }, 1000);
            const stale = N.mergeWorkOrder(wo({}, { status: 'In Progress' }), wo({}, { status: 'Pending', started_at: null }), s.entries('WO-1'), 1100);
            expect(stale.record.status).toBe('In Progress');
            expect(stale.record.started_at).toBe('2026-01-01T00:00:00Z');
            expect(stale.remaining).toHaveLength(2);
            const echo = N.mergeWorkOrder(wo({}), wo({}, { status: 'In Progress', started_at: '2026-01-01T00:00:00Z' }), stale.remaining, 1200);
            expect(echo.record.status).toBe('In Progress');
            expect(echo.remaining).toEqual([]);
        });
        test('the incoming status wins when nothing is pending', () => {
            const res = N.mergeWorkOrder(wo({}, { status: 'Pending' }), wo({}, { status: 'Completed' }), [], 1000);
            expect(res.record.status).toBe('Completed');
        });
    });

    // ------------------------------------------------------------ purity
    describe('mergeWorkOrder: purity', () => {
        test('inputs are not mutated and the record is a new object', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true }, fields: { status: 'In Progress' } }, 1000);
            const local = deepFreeze(wo({ k1: true, gone: 1 }, { status: 'In Progress' }));
            const incoming = deepFreeze(wo({ k9: 2 }));
            const entries = deepFreeze(s.entries('WO-1'));
            const res = N.mergeWorkOrder(local, incoming, entries, 1100);
            expect(res.record).not.toBe(incoming);
            expect(res.record).not.toBe(local);
            expect(res.record.wip_state).not.toBe(incoming.wip_state);
            expect(res.record.wip_state).toEqual({ k9: 2, k1: true });
        });
        test('remaining lists only the notes that are still pending', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { echoed: 1, waiting: 2, old: 3 } }, 1000);
            s.settle('WO-1', { wip: ['old'] }, true, 1000);
            const res = N.mergeWorkOrder(wo({ echoed: 1, waiting: 2, old: 3 }), wo({ echoed: 1 }), s.entries('WO-1'), 1000 + 20000);
            // 'old' is settled > 15 s ago (dropped); 'waiting' is unsettled 20 s (kept); 'echoed' matched (dropped).
            expect(res.remaining.map(e => e.key)).toEqual(['waiting']);
        });
        test('the merged value does not share nested objects with the pending note', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { scrap_draft: { qty: 1 } } }, 1000);
            const res = N.mergeWorkOrder(wo({}), wo({}), s.entries('WO-1'), 1100);
            res.record.wip_state.scrap_draft.qty = 77;
            expect(s.entries('WO-1')[0].value).toEqual({ qty: 1 });
        });
    });

    // ------------------------------------------------------------ applyInPlace
    describe('applyInPlace', () => {
        test('keeps the identity of the target and of its step block; removed keys go, added keys appear', () => {
            const block = { keep: 1, gone: 2, change: 'a' };
            const target = { wo_id: 'WO-1', status: 'Pending', extraLocal: 'x', wip_state: block };
            const record = { wo_id: 'WO-1', status: 'In Progress', wip_state: { keep: 1, change: 'b', added: true } };
            const out = N.applyInPlace(target, record);
            expect(out).toBe(target);
            expect(target.wip_state).toBe(block);
            expect(block).toEqual({ keep: 1, change: 'b', added: true });
            expect(target.status).toBe('In Progress');
            expect(target.extraLocal).toBeUndefined();
        });
        test('a target block that is not an object (string or null) is replaced', () => {
            const t1 = { wo_id: 'WO-1', wip_state: '{"a":1}' };
            N.applyInPlace(t1, { wo_id: 'WO-1', wip_state: { b: 2 } });
            expect(t1.wip_state).toEqual({ b: 2 });
            const t2 = { wo_id: 'WO-1', wip_state: null };
            N.applyInPlace(t2, { wo_id: 'WO-1', wip_state: { b: 2 } });
            expect(t2.wip_state).toEqual({ b: 2 });
        });
        test('a record with a null block sets the target block to null', () => {
            const t = { wo_id: 'WO-1', wip_state: { a: 1 } };
            N.applyInPlace(t, { wo_id: 'WO-1', wip_state: null });
            expect(t.wip_state).toBeNull();
        });
        test('non-object inputs do nothing', () => {
            expect(() => N.applyInPlace(null, { a: 1 })).not.toThrow();
            const t = { a: 1 };
            expect(N.applyInPlace(t, null)).toBe(t);
            expect(t).toEqual({ a: 1 });
        });
    });

    // ------------------------------------------------------------ reconcileSelected (merge + apply + consume in one call)
    describe('reconcileSelected', () => {
        test('merges incoming into the selected object in place, using and updating the store', () => {
            const s = N.createPendingStore();
            s.mark('WO-1', { wip: { k1: true } }, 1000);
            const block = { k1: true };
            const selected = wo(block);
            const res = N.reconcileSelected(selected, wo({ k9: 'theirs' }, { status: 'In Progress' }), s, 1100);
            expect(res.target).toBe(selected);
            expect(selected.wip_state).toBe(block);
            expect(block).toEqual({ k9: 'theirs', k1: true });
            expect(selected.status).toBe('In Progress');
            expect(s.entries('WO-1')).toHaveLength(1);
        });
        test('an unreadable incoming block leaves the local block and reports unreadable', () => {
            const s = N.createPendingStore();
            const selected = wo({ k1: true });
            const res = N.reconcileSelected(selected, wo('{oops'), s, 1100);
            expect(res.unreadable).toBe(true);
            expect(selected.wip_state).toEqual({ k1: true });
        });
    });

    // ------------------------------------------------------------ window globals
    describe('window.neoWoPending and window.neoWoTrack', () => {
        test('one store instance and a tracker that marks now and settles in done()', () => {
            expect(window.neoWoPending).toBeDefined();
            expect(typeof window.neoWoPending.mark).toBe('function');
            expect(typeof window.neoWoTrack).toBe('function');
            const spy = jest.spyOn(Date, 'now').mockReturnValue(5000);
            const t = window.neoWoTrack({ wo_id: 'WO-9' }, { wip: { k1: true }, fields: { status: 'Completed' } });
            expect(window.neoWoPending.entries('WO-9')).toHaveLength(2);
            expect(window.neoWoPending.entries('WO-9')[0].settledAt).toBeNull();
            spy.mockReturnValue(5400);
            t.done(true);
            expect(window.neoWoPending.entries('WO-9').every(e => e.settledAt === 5400)).toBe(true);
            window.neoWoPending.clear('WO-9');
            spy.mockRestore();
        });
        test('done(false) removes the notes; calling done twice is harmless', () => {
            const t = window.neoWoTrack({ wo_id: 'WO-8' }, { wip: { k1: true } });
            t.done(false);
            expect(window.neoWoPending.entries('WO-8')).toEqual([]);
            expect(() => t.done(false)).not.toThrow();
        });
        test('a second done() never settles twice (counter safe)', () => {
            const a = window.neoWoTrack({ wo_id: 'WO-7' }, { wip: { k1: true } });
            const b = window.neoWoTrack({ wo_id: 'WO-7' }, { wip: { k1: false } });
            a.done(true);
            a.done(true); // repeat must not count as b finishing
            expect(window.neoWoPending.entries('WO-7')[0].settledAt).toBeNull();
            b.done(true);
            expect(window.neoWoPending.entries('WO-7')[0].settledAt).not.toBeNull();
            window.neoWoPending.clear('WO-7');
        });
        test('missing wo or options never throw', () => {
            expect(() => window.neoWoTrack(null, { wip: { a: 1 } }).done(true)).not.toThrow();
            expect(() => window.neoWoTrack({ wo_id: 'WO-6' }).done(true)).not.toThrow();
        });
    });
});
