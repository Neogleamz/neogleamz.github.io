/* global supabaseClient, teRenderTaskGrid, finalResults, sopsDB, socialzSkaters, renderInventoryTable, renderFgiTable, renderWOList, renderActiveWO, renderPrintQueue */
// system-realtime-sync.js
// Centralized WebSocket listener for global real-time synchronization.
// Channel lifecycle: status handling, backoff reconnect, token push + forced resubscribe on
// login/token refresh, catch-up refetch (sales ledger first) and a bounded focus guard.
// Plan: docs/plans/fix-orderz-missing-latest-orders-1.md

(function() {
    console.log("[Realtime Sync] Booting global channel...");

    // ==========================================
    // PURE CORE HELPERS (window.NeoRealtimeSync)
    // ==========================================
    // Defined before the supabaseClient guard so Jest can load this file with no client.
    // No DOM access and no owned timers here (clock and timers are injected).
    const NeoRealtimeSync = window.NeoRealtimeSync || {};
    window.NeoRealtimeSync = NeoRealtimeSync;

    const BACKOFF_BASE_MS = 1000;
    const BACKOFF_CAP_MS = 30000;
    const FAILURE_STATUSES = ['CHANNEL_ERROR', 'TIMED_OUT'];

    // Fixed indicator strings (#liveSyncStatus). Never DB data; always written via textContent.
    const INDICATOR_STATES = Object.freeze({
        initial: Object.freeze({ text: 'Live updates: connecting...', cls: 'status-idle' }),
        connected: Object.freeze({ text: 'Live', cls: 'mod-success' }),
        reconnecting: Object.freeze({ text: 'Live updates paused, reconnecting...', cls: 'mod-working' }),
        refreshing: Object.freeze({ text: 'Refreshing orders...', cls: 'mod-working' }),
        error: Object.freeze({ text: 'Live updates offline, still retrying. Orders may be out of date.', cls: 'mod-error' }),
        offline: Object.freeze({ text: 'Offline. Will reconnect when the network returns.', cls: 'mod-error' }),
        loadError: Object.freeze({ text: "Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again.", cls: 'mod-error' })
    });
    NeoRealtimeSync.INDICATOR_STATES = INDICATOR_STATES;

    // One repaint list for sales_ledger, shared by the realtime handler and the catch-up so they cannot drift.
    // renderSalesTable dispatches `neogleamz:processed-sales` (STATZ / ORDERZ hub cards + PROFIT FORENSICZ).
    const SALES_REPAINT_FNS = Object.freeze([
        'renderSalesTable',
        'fetchUnfulfilledOrders',
        'renderSimulatorOrder',
        'renderCeoTerminal',
        'renderUnifiedBuilderTable',
        'renderLtvWhalesTable',
        'renderVelocityzFGI',
        'renderAnalyticsDashboard',
        'updateHubStats'
    ]);
    NeoRealtimeSync.SALES_REPAINT_FNS = SALES_REPAINT_FNS;

    /**
     * Maps a channel subscribe status to a plain action object. No side effects.
     * @param {string} status - SUBSCRIBED | CHANNEL_ERROR | TIMED_OUT | CLOSED | other
     * @param {{intentional?: boolean, attempt?: number, online?: boolean}} [ctx]
     * @returns {Object}
     */
    NeoRealtimeSync.statusToAction = function(status, ctx = {}) {
        const attempt = Number(ctx && ctx.attempt) || 0;
        if (status === 'SUBSCRIBED') {
            return { indicator: 'connected', resetBackoff: true, cancelRetry: true, catchUp: true };
        }
        if (status === 'CLOSED' && ctx && ctx.intentional) {
            return { indicator: 'initial', scheduleRetry: false };
        }
        if (FAILURE_STATUSES.includes(status) || status === 'CLOSED') {
            if (ctx && ctx.online === false) return { indicator: 'offline', scheduleRetry: false, log: 'warn' };
            return { indicator: attempt >= 3 ? 'error' : 'reconnecting', scheduleRetry: true, log: 'warn' };
        }
        return { noop: true };
    };

    /**
     * Exponential backoff with equal jitter: cap_n = min(30000, 1000 * 2^attempt), delay in [cap_n/2, cap_n].
     * @param {number} attempt - 0-based retry number.
     * @param {function(): number} [rand] - injectable random source in [0, 1].
     * @returns {number} delay in ms
     */
    NeoRealtimeSync.nextBackoffMs = function(attempt, rand = Math.random) {
        const n = Math.max(0, Math.floor(Number(attempt) || 0));
        const capN = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * Math.pow(2, Math.min(n, 30)));
        let r = Number(typeof rand === 'function' ? rand() : Math.random());
        if (!(r >= 0)) r = 0;
        if (r > 1) r = 1;
        return Math.round(capN / 2 + r * (capN / 2));
    };

    /**
     * Catch-up scheduler: trailing debounce, minimum gap between runs, in-flight coalescing
     * (requests during a run merge into exactly one rerun) and merged reason sets.
     * @param {{run: function({reasons: Set<string>}): Promise<*>, now?: function(): number,
     *          setTimer?: function, clearTimer?: function, debounceMs?: number, minGapMs?: number,
     *          orderzMinGapMs?: number}} opts
     * @returns {{request: function(string): void, cancel: function(): void, isBusy: function(): boolean}}
     */
    NeoRealtimeSync.createCatchUpScheduler = function(opts = {}) {
        const run = opts.run;
        const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
        const setTimer = typeof opts.setTimer === 'function' ? opts.setTimer : (fn, ms) => setTimeout(fn, ms);
        const clearTimer = typeof opts.clearTimer === 'function' ? opts.clearTimer : (id) => clearTimeout(id);
        const debounceMs = Number.isFinite(opts.debounceMs) ? opts.debounceMs : 1500;
        const minGapMs = Number.isFinite(opts.minGapMs) ? opts.minGapMs : 10000;
        const orderzMinGapMs = Number.isFinite(opts.orderzMinGapMs) ? opts.orderzMinGapMs : 30000;
        const pending = new Set();
        let timer = null;
        let running = false;
        let lastRunAt = -Infinity;

        const gapFor = () => {
            const onlyOrderzOpen = pending.size > 0 && Array.from(pending).every(r => r === 'orderz-open');
            return onlyOrderzOpen ? orderzMinGapMs : minGapMs;
        };
        const arm = () => {
            if (timer !== null) clearTimer(timer);
            const wait = Math.max(debounceMs, lastRunAt + gapFor() - now());
            timer = setTimer(fire, wait);
        };
        const fire = async () => {
            timer = null;
            if (running || pending.size === 0) return;
            const reasons = new Set(pending);
            pending.clear();
            running = true;
            lastRunAt = now();
            try {
                if (typeof run === 'function') await run({ reasons });
            } catch (e) {
                console.warn('[Realtime Sync] Catch-up run failed:', e && e.message ? e.message : e);
            } finally {
                running = false;
                if (pending.size > 0) arm();
            }
        };

        return {
            request(reason) {
                pending.add(String(reason || 'unspecified'));
                if (running) return; // coalesced: one rerun after the current run
                arm();
            },
            cancel() {
                if (timer !== null) clearTimer(timer);
                timer = null;
                pending.clear();
            },
            isBusy() {
                return running;
            }
        };
    };

    /**
     * Decodes ONLY the `role` claim of a JWT for a diagnostic log. Never throws, never stores the token.
     * @param {string} token
     * @returns {'authenticated'|'anon'|'unknown'}
     */
    NeoRealtimeSync.decodeJwtRole = function(token) {
        try {
            if (typeof token !== 'string' || !token) return 'unknown';
            const parts = token.split('.');
            if (parts.length !== 3 || !parts[1]) return 'unknown';
            let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            while (b64.length % 4) b64 += '=';
            const claims = JSON.parse(window.atob(b64));
            const role = claims && claims.role;
            return (role === 'authenticated' || role === 'anon') ? role : 'unknown';
        } catch (_e) {
            return 'unknown';
        }
    };

    // ==========================================
    // SELECTED WORK ORDER MERGE (pure, no DOM, injected clock)
    // ==========================================
    // Rule: pending local changes win until their echo arrives; everything else comes from the server.
    // The step block (`wip_state`) is a plain object of named keys (step checkboxes, timer fields, scrap draft,
    // QA sign-off, ...). A save the user made here is recorded as a "pending note" per top-level key, and a few
    // top-level order fields (`status`, `started_at`, `completed_at`) are tracked the same way (scope 'field').
    // Plan: docs/plans/fix-hub-followups.md ("Item 1 design").
    const SETTLED_GRACE_MS = 15000;   // a settled note whose echo never came is dropped after this long
    const UNSETTLED_MAX_MS = 60000;   // a note whose save never reported back is dropped after this long
    NeoRealtimeSync.SETTLED_GRACE_MS = SETTLED_GRACE_MS;
    NeoRealtimeSync.UNSETTLED_MAX_MS = UNSETTLED_MAX_MS;

    const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    const clockOr = (now) => (typeof now === 'number' && Number.isFinite(now)) ? now : Date.now();

    // Deep copy of JSON-shaped data (plain objects, arrays, primitives).
    const cloneValue = (v) => {
        if (Array.isArray(v)) return v.map(cloneValue);
        if (isPlainObj(v)) {
            const out = {};
            Object.keys(v).forEach(k => { out[k] = cloneValue(v[k]); });
            return out;
        }
        return v;
    };

    /**
     * Deep equality for JSON-shaped values. Objects compare regardless of key order (keys holding `undefined`
     * count as absent); arrays are order-sensitive; null and undefined are different; 1 and '1' are different.
     * @param {*} a
     * @param {*} b
     * @returns {boolean}
     */
    const sameValue = function(a, b) {
        if (a === b) return true;
        if (typeof a === 'number' && typeof b === 'number') return a !== a && b !== b; // NaN equals NaN
        if (Array.isArray(a) || Array.isArray(b)) {
            if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
            return a.every((v, i) => sameValue(v, b[i]));
        }
        if (isPlainObj(a) && isPlainObj(b)) {
            const ka = Object.keys(a).filter(k => a[k] !== undefined);
            const kb = Object.keys(b).filter(k => b[k] !== undefined);
            if (ka.length !== kb.length) return false;
            return ka.every(k => hasOwn(b, k) && sameValue(a[k], b[k]));
        }
        return false;
    };
    NeoRealtimeSync.sameValue = sameValue;

    // Reads a step block that may be an object, a JSON string (older rows), null or missing.
    // -> { ok, empty, block }: `block` is always a fresh plain object when ok; ok=false means unreadable.
    const parseBlock = (v) => {
        if (v === null || v === undefined || v === '') return { ok: true, empty: true, block: {} };
        let val = v;
        if (typeof v === 'string') {
            try { val = JSON.parse(v); } catch (_e) { return { ok: false, empty: false, block: {} }; }
        }
        if (val === null) return { ok: true, empty: true, block: {} };
        if (!isPlainObj(val)) return { ok: false, empty: false, block: {} };
        return { ok: true, empty: false, block: cloneValue(val) };
    };

    /**
     * Top-level keys whose value differs between two step blocks (added, removed or changed).
     * Non-object inputs give an empty list.
     * @param {Object} before
     * @param {Object} after
     * @returns {string[]}
     */
    NeoRealtimeSync.diffKeys = function(before, after) {
        if (!isPlainObj(before) || !isPlainObj(after)) return [];
        const keys = Object.keys(before);
        Object.keys(after).forEach(k => { if (!keys.includes(k)) keys.push(k); });
        return keys.filter(k => !sameValue(before[k], after[k]));
    };

    /**
     * Returns a NEW step block: the fresh block with only the given keys set (a key whose change value is
     * `undefined` is removed). Neither input is mutated. A null/missing fresh block gives just the changes;
     * a fresh block stored as a JSON string is parsed first.
     * @param {Object|string|null} freshBlock
     * @param {Object} changes - key -> new value
     * @returns {Object}
     */
    NeoRealtimeSync.applyKeys = function(freshBlock, changes) {
        const parsed = parseBlock(freshBlock);
        const out = parsed.ok ? parsed.block : {};
        if (isPlainObj(changes)) {
            Object.keys(changes).forEach(k => {
                if (changes[k] === undefined) delete out[k];
                else out[k] = cloneValue(changes[k]);
            });
        }
        return out;
    };

    /**
     * In-memory store of "pending notes": local changes that have been (or are being) saved but whose echo has
     * not come back through the live feed yet. One note per (work order, scope, key).
     *   - `wip`    = object of step-block key -> new value, e.g. { 'step_3_done': true, 'scrap_draft': {...} }
     *   - `fields` = object of top-level order field name -> new value, e.g. { status: 'In Progress' }
     * An entry is { scope: 'wip'|'field', key, value, markedAt, settledAt, inflight }:
     *   settledAt is null until the save reports back OK; inflight counts saves of that key still running.
     *   `value` is a deep copy (later edits to the caller's object never leak in).
     *   Order ids are compared as strings. entries() returns copies.
     * `keys` in settle(): { wip?: string[], fields?: string[] } (names only, no values). A plain array is
     *   accepted as shorthand for { wip: [...] }, and the same `{wip:{...}, fields:{...}}` object given to
     *   mark() also works (its key names are used).
     * @returns {{mark: function, settle: function, entries: function, consume: function, clear: function}}
     */
    NeoRealtimeSync.createPendingStore = function() {
        const byWo = new Map(); // String(woId) -> Map(scope:key -> entry)
        const slotOf = (scope, key) => scope + ':' + key;
        const names = (x) => Array.isArray(x) ? x.slice() : (isPlainObj(x) ? Object.keys(x) : []);
        const copyOf = (e) => ({ scope: e.scope, key: e.key, value: cloneValue(e.value), markedAt: e.markedAt, settledAt: e.settledAt, inflight: e.inflight });
        const bucket = (woId, create) => {
            const id = String(woId);
            let m = byWo.get(id);
            if (!m && create) { m = new Map(); byWo.set(id, m); }
            return m;
        };
        const put = (m, scope, key, value, now) => {
            const slot = slotOf(scope, key);
            const prev = m.get(slot);
            const fresh = !prev || prev.inflight <= 0 || (now - prev.markedAt > UNSETTLED_MAX_MS);
            m.set(slot, { scope, key, value: cloneValue(value), markedAt: now, settledAt: null, inflight: fresh ? 1 : prev.inflight + 1 });
        };
        return {
            mark(woId, { wip, fields } = {}, now) {
                const t = clockOr(now);
                const m = bucket(woId, true);
                if (isPlainObj(wip)) Object.keys(wip).forEach(k => put(m, 'wip', k, wip[k], t));
                if (isPlainObj(fields)) Object.keys(fields).forEach(k => put(m, 'field', k, fields[k], t));
                if (m.size === 0) byWo.delete(String(woId));
            },
            settle(woId, keys, ok, now) {
                const m = bucket(woId, false);
                if (!m) return;
                const t = clockOr(now);
                const spec = Array.isArray(keys) ? { wip: keys } : (isPlainObj(keys) ? keys : {});
                const apply = (scope, list) => {
                    list.forEach(k => {
                        const slot = slotOf(scope, k);
                        const e = m.get(slot);
                        if (!e) return;
                        e.inflight = Math.max(0, e.inflight - 1);
                        if (e.inflight > 0) return; // a later save of the same key is still running
                        if (ok) e.settledAt = t;
                        else m.delete(slot);
                    });
                };
                apply('wip', names(spec.wip));
                apply('field', names(spec.fields));
                if (m.size === 0) byWo.delete(String(woId));
            },
            entries(woId) {
                const m = bucket(woId, false);
                return m ? Array.from(m.values()).map(copyOf) : [];
            },
            consume(woId, remaining) {
                const list = Array.isArray(remaining) ? remaining : [];
                if (list.length === 0) { byWo.delete(String(woId)); return; }
                const m = new Map();
                list.forEach(e => {
                    if (!e || (e.scope !== 'wip' && e.scope !== 'field')) return;
                    m.set(slotOf(e.scope, e.key), copyOf({ ...e, inflight: Number.isFinite(e.inflight) ? e.inflight : 0 }));
                });
                if (m.size === 0) byWo.delete(String(woId));
                else byWo.set(String(woId), m);
            },
            clear(woId) {
                byWo.delete(String(woId));
            }
        };
    };

    /**
     * Pure merge of a live-updated work order row into the selected one.
     * Starts from the incoming row (the server is the base for every key); for each pending note:
     * incoming value equals the note -> that is our own echo, note dropped; differs -> the local value is kept
     * and the note stays; a note past its time limit (settled > SETTLED_GRACE_MS ago, or unsettled >
     * UNSETTLED_MAX_MS) is dropped and the incoming value wins. Inputs are never mutated.
     * An unreadable incoming step block keeps the local block (result.unreadable = true); an incoming row with
     * no `wip_state` property (column omitted from the payload) also keeps the local block.
     * @param {Object} local - the selected order (only its step block is read)
     * @param {Object} incoming - the row from the live feed
     * @param {Array} entries - store.entries(woId)
     * @param {number} now - injected clock (ms)
     * @returns {{record: Object, remaining: Array, unreadable: boolean}}
     */
    NeoRealtimeSync.mergeWorkOrder = function(local, incoming, entries, now) {
        const t = clockOr(now);
        const inc = isPlainObj(incoming) ? incoming : {};
        const record = {};
        Object.keys(inc).forEach(k => { if (k !== 'wip_state') record[k] = inc[k]; });

        const hasBlock = hasOwn(inc, 'wip_state');
        let block = {};
        let unreadable = false;
        let baseKnown = false;   // true only when the incoming block was read, so echoes can be recognised
        let emptyBase = false;
        if (hasBlock) {
            const p = parseBlock(inc.wip_state);
            if (p.ok) { block = p.block; baseKnown = true; emptyBase = p.empty; } else unreadable = true;
        }
        let localEmpty = false;
        if (!baseKnown) {
            const lp = parseBlock(isPlainObj(local) ? local.wip_state : null);
            block = lp.ok ? lp.block : {};
            localEmpty = lp.empty;
        }

        const remaining = [];
        let wipApplied = false;
        (Array.isArray(entries) ? entries : []).forEach(e => {
            if (!e || (e.scope !== 'wip' && e.scope !== 'field') || typeof e.key !== 'string') return;
            const expired = (e.settledAt !== null && e.settledAt !== undefined)
                ? (t - e.settledAt > SETTLED_GRACE_MS)
                : (t - e.markedAt > UNSETTLED_MAX_MS);
            if (expired) return;
            if (e.scope === 'field' && e.key === 'wip_state') return;
            const incomingValue = e.scope === 'wip' ? block[e.key] : inc[e.key];
            if (baseKnown && sameValue(incomingValue, e.value)) return; // our own echo: note done
            if (e.scope === 'wip') {
                if (e.value === undefined) delete block[e.key];
                else block[e.key] = cloneValue(e.value);
                wipApplied = true;
            } else if (e.value === undefined) {
                delete record[e.key];
            } else {
                record[e.key] = cloneValue(e.value);
            }
            remaining.push({ scope: e.scope, key: e.key, value: cloneValue(e.value), markedAt: e.markedAt, settledAt: e.settledAt, inflight: e.inflight });
        });

        if (baseKnown && emptyBase && !wipApplied) record.wip_state = inc.wip_state;      // null stays null
        else if (!baseKnown && localEmpty && !wipApplied && !unreadable) { /* nothing on either side: leave the key out */ }
        else record.wip_state = block;
        return { record, remaining, unreadable };
    };

    /**
     * Copies `record` onto `target` keeping the identity of `target` and of its step block: keys missing from the
     * record are removed, the step block object is updated key by key. Returns `target`.
     * @param {Object} target
     * @param {Object} record
     * @returns {Object}
     */
    NeoRealtimeSync.applyInPlace = function(target, record) {
        if (!isPlainObj(target) || !isPlainObj(record)) return target;
        Object.keys(target).forEach(k => { if (!hasOwn(record, k)) delete target[k]; });
        Object.keys(record).forEach(k => {
            if (k === 'wip_state' && isPlainObj(target.wip_state) && isPlainObj(record.wip_state)) {
                const tb = target.wip_state;
                const rb = record.wip_state;
                if (tb === rb) return;
                Object.keys(tb).forEach(x => { if (!hasOwn(rb, x)) delete tb[x]; });
                Object.keys(rb).forEach(x => { tb[x] = rb[x]; });
            } else {
                target[k] = record[k];
            }
        });
        return target;
    };

    /**
     * One call for the live handler and the reload path: merge `incoming` into the selected order `target`
     * using the pending notes in `store`, apply the result in place, and store what is still pending.
     * @param {Object} target - the selected order object (kept)
     * @param {Object} incoming - fresh row for the same work order
     * @param {{entries: function, consume: function}} store
     * @param {number} now
     * @returns {{target: Object, unreadable: boolean, remaining: Array}}
     */
    // Shared body of the selected-row merge. `idKey` names the row's identity field ('wo_id' for work orders,
    // 'id' for print jobs); the notes in `store` are keyed by that value.
    function reconcileWith(idKey, target, incoming, store, now) {
        const rowId = (incoming && incoming[idKey] !== undefined && incoming[idKey] !== null) ? incoming[idKey] : (target && target[idKey]);
        const entries = store && typeof store.entries === 'function' ? store.entries(rowId) : [];
        const res = NeoRealtimeSync.mergeWorkOrder(target, incoming, entries, now);
        NeoRealtimeSync.applyInPlace(target, res.record);
        if (store && typeof store.consume === 'function') store.consume(rowId, res.remaining);
        return { target, unreadable: res.unreadable, remaining: res.remaining };
    }

    NeoRealtimeSync.reconcileSelected = function(target, incoming, store, now) {
        return reconcileWith('wo_id', target, incoming, store, now);
    };

    /**
     * Same merge as reconcileSelected for the selected print job (a print_queue row, identified by `id`).
     * Works on any row with a `wip_state` block and plain fields; notes live in its own store (neoPrintPending).
     * @param {Object} target - the selected print job object (kept)
     * @param {Object} incoming - fresh row for the same print job
     * @param {{entries: function, consume: function}} store
     * @param {number} now
     * @returns {{target: Object, unreadable: boolean, remaining: Array}}
     */
    NeoRealtimeSync.reconcileSelectedJob = function(target, incoming, store, now) {
        return reconcileWith('id', target, incoming, store, now);
    };

    // Builds a tracker bound to one store and one identity field. Marks pending notes now for a save that is
    // about to be sent and returns a handle to settle them: done(true) settles, done(false) removes (idempotent).
    function makeTracker(idKey, storeName) {
        return function(row, changes) {
            const rowId = row ? row[idKey] : undefined;
            if (rowId === undefined || rowId === null) return { done() {} };
            const wip = changes && isPlainObj(changes.wip) ? changes.wip : {};
            const fields = changes && isPlainObj(changes.fields) ? changes.fields : {};
            const store = window[storeName];
            store.mark(rowId, { wip, fields }, Date.now());
            let finished = false;
            return {
                done(ok) {
                    if (finished) return;
                    finished = true;
                    store.settle(rowId, { wip: Object.keys(wip), fields: Object.keys(fields) }, !!ok, Date.now());
                }
            };
        };
    }

    // One store per kind of row for the whole page. Callers (production-module.js, print-module.js) guard with typeof.
    window.neoWoPending = NeoRealtimeSync.createPendingStore();
    window.neoPrintPending = NeoRealtimeSync.createPendingStore();

    /**
     * Marks pending notes now for a work order save that is about to be sent, and returns a handle to settle them.
     * @param {{wo_id: *}} wo
     * @param {{wip?: Object, fields?: Object}} changes - key -> value maps (what the save writes)
     * @returns {{done: function(boolean): void}} done(true) settles the notes, done(false) removes them (idempotent)
     */
    window.neoWoTrack = makeTracker('wo_id', 'neoWoPending');

    /**
     * Same as neoWoTrack for a print job save (keyed by the print job `id`, notes in neoPrintPending).
     * @param {{id: *}} job
     * @param {{wip?: Object, fields?: Object}} changes
     * @returns {{done: function(boolean): void}}
     */
    window.neoPrintTrack = makeTracker('id', 'neoPrintPending');

    // djb2 string hash. Used to remember WHICH token the channel joined with, without keeping the token.
    const hashString = (str) => {
        let h = 5381;
        const s = String(str);
        for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
        return h >>> 0;
    };

    // We access globals safely using typeof to avoid ReferenceErrors for top-level let declarations
    const getGlobal = (name) => {
        try {
            if (name === 'taskEngineDB') return typeof taskEngineDB !== 'undefined' ? taskEngineDB : null;
            if (name === 'inventoryDB') return typeof inventoryDB !== 'undefined' ? inventoryDB : null;
            if (name === 'workOrdersDB') return typeof workOrdersDB !== 'undefined' ? workOrdersDB : null;
            if (name === 'salesDB') return typeof salesDB !== 'undefined' ? salesDB : null;
            if (name === 'aliasDB') return typeof aliasDB !== 'undefined' ? aliasDB : null;
            if (name === 'aliasMetadataDB') return typeof window.aliasMetadataDB !== 'undefined' ? window.aliasMetadataDB : null;
            if (name === 'productsDB') return typeof productsDB !== 'undefined' ? productsDB : null;
            if (name === 'laborDB') return typeof laborDB !== 'undefined' ? laborDB : null;
            if (name === 'pricingDB') return typeof pricingDB !== 'undefined' ? pricingDB : null;
            if (name === 'isSubassemblyDB') return typeof isSubassemblyDB !== 'undefined' ? isSubassemblyDB : null;
            if (name === 'finalResults') return typeof finalResults !== 'undefined' ? finalResults : null;
            if (name === 'sopsDB') return typeof sopsDB !== 'undefined' ? sopsDB : null;
            if (name === 'socialzSkaters') return typeof socialzSkaters !== 'undefined' ? socialzSkaters : null;
            
            if (name === 'teRenderTaskGrid') return typeof teRenderTaskGrid === 'function' ? teRenderTaskGrid : null;
            if (name === 'renderInventoryTable') return typeof renderInventoryTable === 'function' ? renderInventoryTable : null;
            if (name === 'renderFgiTable') return typeof renderFgiTable === 'function' ? renderFgiTable : null;
            if (name === 'renderWOList') return typeof renderWOList === 'function' ? renderWOList : null;
            if (name === 'renderActiveWO') return () => { 
                if (typeof renderActiveWO === 'function' && typeof currentWO !== 'undefined' && currentWO) renderActiveWO(currentWO.wo_id);
            };
            if (name === 'printQueueDB') return typeof printQueueDB !== 'undefined' ? printQueueDB : null;
            if (name === 'renderPrintQueue') return typeof renderPrintQueue === 'function' ? renderPrintQueue : null;
            if (name === 'renderActivePrintJob') return () => {
                // First drop a selection that another session deleted or archived, then draw the job still selected.
                if (typeof window.reconcilePrintSelection === 'function') window.reconcilePrintSelection();
                if (typeof renderActivePrintJob === 'function' && typeof currentPrintJob !== 'undefined' && currentPrintJob) renderActivePrintJob(currentPrintJob.id);
            };
            if (name === 'teOpenTaskContext') return () => {
                if (typeof window.teOpenTaskContext === 'function' && window.currentOpenTaskId) window.teOpenTaskContext(window.currentOpenTaskId);
            };
            if (name === 'teFetchAllData') return typeof window.teFetchAllData === 'function' ? window.teFetchAllData : null;
            if (name === 'refreshPrintQueue') return typeof window.refreshPrintQueue === 'function' ? window.refreshPrintQueue : null;
            if (name === 'loadData' || name === 'fetchSalesData') return typeof window.loadData === 'function' ? () => window.loadData(true) : null;
            if (name === 'fetchWebhookLogs') return typeof window.fetchWebhookLogs === 'function' ? () => window.fetchWebhookLogs({ silent: true }) : null;

            if (name === 'renderSalesTable') return typeof window.renderSalesTable === 'function' ? window.renderSalesTable : null;
            if (name === 'renderAliasManager') return typeof window.renderAliasManager === 'function' ? window.renderAliasManager : null;
            if (name === 'scanOrphanStorefrontSKUs') return typeof window.scanOrphanStorefrontSKUs === 'function' ? window.scanOrphanStorefrontSKUs : null;
            if (name === 'buildBarcodzCache') return typeof window.buildBarcodzCache === 'function' ? window.buildBarcodzCache : null;
            if (name === 'renderBarcodzGrid') return typeof window.renderBarcodzGrid === 'function' ? window.renderBarcodzGrid : null;
            if (name === 'renderLabelzGrid') return typeof window.renderLabelzGrid === 'function' ? window.renderLabelzGrid : null;
            if (name === 'renderProductList') return typeof window.renderProductList === 'function' ? window.renderProductList : null;
            if (name === 'populateDropdowns') return typeof window.populateDropdowns === 'function' ? window.populateDropdowns : null;
            if (name === 'renderAnalyticsDashboard') return typeof window.renderAnalyticsDashboard === 'function' ? window.renderAnalyticsDashboard : null;
            if (name === 'updateHubStats') return typeof window.updateHubStats === 'function' ? window.updateHubStats : null;
            if (name === 'mapToUI') return typeof window.mapToUI === 'function' ? window.mapToUI : null;
            if (name === 'buildCatalogCache') return typeof window.buildCatalogCache === 'function' ? window.buildCatalogCache : null;
            if (name === 'renderColToggles') return typeof window.renderColToggles === 'function' ? window.renderColToggles : null;
            if (name === 'renderActiveTable') return typeof window.renderActiveTable === 'function' ? window.renderActiveTable : null;
            if (name === 'renderSkaters') return typeof window.renderSkaters === 'function' ? window.renderSkaters : null;
            if (name === 'updateFilterDropdownOptions') return typeof window.updateFilterDropdownOptions === 'function' ? window.updateFilterDropdownOptions : null;
            if (name === 'fetchUnfulfilledOrders') return typeof window.fetchUnfulfilledOrders === 'function' ? window.fetchUnfulfilledOrders : null;
            
            // Newly mapped UI modals and grids
            if (name === 'renderProductBOM') return typeof window.renderProductBOM === 'function' ? window.renderProductBOM : null;
            if (name === 'renderRecipeManager') return typeof window.renderRecipeManager === 'function' ? window.renderRecipeManager : null;
            if (name === 'renderBulkAddBody') return typeof window.renderBulkAddBody === 'function' ? window.renderBulkAddBody : null;
            if (name === 'renderMasterSOP') return typeof window.renderMasterSOP === 'function' ? window.renderMasterSOP : null;
            if (name === 'renderStagedBatchItems') return typeof window.renderStagedBatchItems === 'function' ? window.renderStagedBatchItems : null;
            if (name === 'renderArchiveList') return typeof window.renderArchiveList === 'function' ? window.renderArchiveList : null;
            if (name === 'renderProductionTelemetryPreview') return typeof window.renderProductionTelemetryPreview === 'function' ? window.renderProductionTelemetryPreview : null;
            if (name === 'renderVelocityzFGI') return typeof window.renderVelocityzFGI === 'function' ? window.renderVelocityzFGI : null;
            if (name === 'renderSOPAuditLogRows') return typeof window.renderSOPAuditLogRows === 'function' ? window.renderSOPAuditLogRows : null;
            if (name === 'renderSimulatorOrder') return typeof window.renderSimulatorOrder === 'function' ? window.renderSimulatorOrder : null;
            if (name === 'renderCeoTerminal') return typeof window.renderCeoTerminal === 'function' ? window.renderCeoTerminal : null;
            if (name === 'renderUnifiedBuilderTable') return typeof window.renderUnifiedBuilderTable === 'function' ? window.renderUnifiedBuilderTable : null;
            if (name === 'renderLtvWhalesTable') return typeof window.renderLtvWhalesTable === 'function' ? window.renderLtvWhalesTable : null;
            if (name === 'renderDashboardCharts') return typeof window.renderDashboardCharts === 'function' ? window.renderDashboardCharts : null;
            if (name === 'renderSocialzCharts') return typeof window.renderSocialzCharts === 'function' ? window.renderSocialzCharts : null;
            if (name === 'renderPaperProfileTable') return typeof window.renderPaperProfileTable === 'function' ? window.renderPaperProfileTable : null;
            if (name === 'renderPresetDropdown') return typeof window.renderPresetDropdown === 'function' ? window.renderPresetDropdown : null;
            if (name === 'renderParcelPresetDropdown') return typeof window.renderParcelPresetDropdown === 'function' ? window.renderParcelPresetDropdown : null;

            return null;
        } catch (_e) {
            return null;
        }
    };

    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
        console.warn("[Realtime Sync] supabaseClient not found. Aborting sync.");
        return;
    }
    // Window/document/auth listeners must exist exactly once per page.
    if (window.__neoRealtimeSyncBooted) {
        console.warn("[Realtime Sync] Already booted. Skipping duplicate boot.");
        return;
    }
    window.__neoRealtimeSyncBooted = true;

    const client = supabaseClient;
    const CHANNEL_TOPIC = 'neogleamz-global-sync';
    const FOCUS_GUARD_CAP_MS = 10000;       // owner decision Q4: max deferral while a guarded field has focus
    const TIER2_GAP_MS = 120000;            // owner decision Q2: full reload after a 2+ minute gap
    const TIER2_REASONS = ['visible', 'online', 'resubscribed', 'token', 'retry'];
    const CAP_EXEMPT_RENDERS = ['loadData', 'fetchSalesData']; // full reloads never interrupt typing (Q2)
    const REMOVE_CHANNEL_TIMEOUT_MS = 3000;
    // DB table name -> taskEngineDB cache key (task-engine.js:15).
    const TASK_CACHE_KEYS = Object.freeze({
        taskz: 'taskz', cyclez: 'cyclez', projectz: 'projectz', teams: 'teams',
        task_comments: 'comments', task_activity: 'activity', tagz: 'tagz'
    });

    const state = {
        channel: null,
        generation: 0,
        lastStatus: null,
        attempt: 0,
        retryTimer: null,
        intentional: false,
        lastSubscribedAt: 0,
        hiddenAt: 0,
        offlineAt: 0,
        lostAt: 0,
        joinedTokenHash: null,
        signedIn: false,
        indicator: 'initial',
        indicatorHidden: true,
        lastSyncAt: 0,
        catchUpFailed: false,
        catchUpAttempt: 0,
        catchUpRetryTimer: null,
        loadFailed: false,   // set by the neogleamz:ledger-load-failed event from loadData (assets/js/system-app-core.js)
        authEpoch: 0         // bumped on sign-out so a catch-up that started before it cannot touch state afterwards
    };

    const errMsg = (e) => (e && e.message) ? e.message : String(e || 'unknown error');

    let pendingRenders = new Set();
    let debounceTimers = {};
    let guardedEl = null;          // the element currently holding our one blur listener
    let deferralWatchdog = null;   // hard cap timer for deferred renders

    const GUARDED_TAGS = ['INPUT', 'TEXTAREA', 'SELECT'];
    const GUARDED_SCOPE = '.table-wrap, .task-list, .executive-pane, .te-flyout, .te-task-rows-wrapper, .task-item-content';

    function isGuardedFocus(el) {
        return !!(el && GUARDED_TAGS.includes(el.tagName) && typeof el.closest === 'function' && el.closest(GUARDED_SCOPE));
    }

    function runQueuedRender(fn) {
        const renderFn = getGlobal(fn);
        if (typeof renderFn === 'function') {
            console.log(`[Realtime Sync] Executing queued render: ${fn}`);
            try {
                renderFn();
            } catch (e) {
                console.error(`[Realtime Sync] Queued render ${fn} failed:`, e);
            }
        }
    }

    function detachBlur() {
        if (guardedEl) {
            guardedEl.removeEventListener('blur', onGuardedBlur);
            guardedEl = null;
        }
    }

    function armBlur(el) {
        if (guardedEl === el) return;
        detachBlur();
        guardedEl = el;
        el.addEventListener('blur', onGuardedBlur, { once: true });
    }

    function clearWatchdog() {
        if (deferralWatchdog) {
            clearTimeout(deferralWatchdog);
            deferralWatchdog = null;
        }
    }

    function armWatchdog() {
        if (deferralWatchdog) return;
        deferralWatchdog = setTimeout(onDeferralCap, FOCUS_GUARD_CAP_MS);
    }

    // Flush deferred renders. `respectExempt` keeps full reloads (loadData) pending while a guarded field still has focus.
    function flushPending(respectExempt) {
        const stillTyping = respectExempt && isGuardedFocus(document.activeElement);
        const fns = Array.from(pendingRenders).filter(fn => !(stillTyping && CAP_EXEMPT_RENDERS.includes(fn)));
        fns.forEach(fn => pendingRenders.delete(fn));
        clearWatchdog();
        if (pendingRenders.size > 0) {
            // Only cap-exempt reloads remain: wait for the user to leave the field (re-checked every cap period).
            armBlur(document.activeElement);
            armWatchdog();
        } else {
            detachBlur();
        }
        fns.forEach(runQueuedRender);
    }

    function onGuardedBlur() {
        guardedEl = null; // { once: true } already removed the listener
        setTimeout(() => {
            if (pendingRenders.size === 0) return;
            const active = document.activeElement;
            if (isGuardedFocus(active)) {
                // Focus moved to another guarded field (e.g. Tab): keep pending, re-arm on the new element.
                armBlur(active);
                armWatchdog();
                return;
            }
            flushPending(false);
        }, 150);
    }

    function onDeferralCap() {
        deferralWatchdog = null;
        if (pendingRenders.size === 0) return;
        console.log(`[Realtime Sync] Focus guard cap (${FOCUS_GUARD_CAP_MS} ms) reached: flushing queued renders.`);
        flushPending(true);
    }

    // ACTIVE FOCUS GUARD (bounded)
    // Prevents UI focus stealing if a user is currently typing in a grid or pane. Deferred renders flush on
    // blur, on the next unfocused queueRender, or after FOCUS_GUARD_CAP_MS at the latest (full reloads excepted).
    // Drops every queued/deferred repaint and its timers (sign-out and test dispose share this one sequence).
    function discardQueuedRenders() {
        pendingRenders.clear();
        Object.keys(debounceTimers).forEach(k => clearTimeout(debounceTimers[k]));
        debounceTimers = {};
        clearWatchdog();
        detachBlur();
    }

    function queueRender(renderFnStr) {
        if (!state.signedIn) return; // signed out: nothing may repaint (events only arrive on a joined, signed-in channel)
        const active = document.activeElement;
        if (isGuardedFocus(active)) {
            pendingRenders.add(renderFnStr);
            armBlur(active);
            armWatchdog();
            return;
        }
        if (pendingRenders.size > 0) flushPending(false);
        if (debounceTimers[renderFnStr]) clearTimeout(debounceTimers[renderFnStr]);
        debounceTimers[renderFnStr] = setTimeout(() => {
            delete debounceTimers[renderFnStr];
            const renderFn = getGlobal(renderFnStr);
            if (typeof renderFn === 'function') {
                try {
                    renderFn();
                } catch (e) {
                    console.error(`[Realtime Sync] Queued render ${renderFnStr} failed:`, e);
                }
            }
        }, 50);
    }

    // The selected work order (`currentWO`, system-app-core.js) is read through typeof, as in getGlobal above.
    function getSelectedWO() {
        try {
            return typeof currentWO !== 'undefined' ? currentWO : null;
        } catch (_e) {
            return null;
        }
    }

    // Live update of a work order that is already in the list. When it is the selected order, the incoming copy is
    // merged INTO the selected object (same object, so currentWO and the list entry stay one object) and the
    // user's own not-yet-echoed step clicks are kept. Any other order is replaced as before.
    function mergeIntoSelectedWO(existing, incoming) {
        const sel = getSelectedWO();
        const isSelected = !!sel && typeof sel === 'object' && (sel === existing || String(sel.wo_id) === String(incoming.wo_id));
        if (!isSelected) return incoming;
        try {
            const res = NeoRealtimeSync.reconcileSelected(sel, incoming, window.neoWoPending, Date.now());
            if (res.unreadable && typeof window.sysLog === 'function') {
                window.sysLog('A live update of the selected work order had an unreadable step block; kept the local copy.', true);
            }
            return sel;
        } catch (e) {
            console.warn('[Realtime Sync] Work order merge failed, using the incoming copy:', errMsg(e));
            return incoming;
        }
    }

    // The selected print job (`currentPrintJob`, print-module.js) is read through typeof, like getSelectedWO.
    function getSelectedPrintJob() {
        try {
            return typeof currentPrintJob !== 'undefined' ? currentPrintJob : null;
        } catch (_e) {
            return null;
        }
    }

    // Live update of a print job that is already in the list. When it is the selected job, the incoming copy is
    // merged INTO the selected object (same object, so currentPrintJob and the list entry stay one object) and the
    // user's own not-yet-echoed changes are kept. Any other job is replaced as before.
    function mergeIntoSelectedJob(existing, incoming) {
        const sel = getSelectedPrintJob();
        const isSelected = !!sel && typeof sel === 'object' && (sel === existing || String(sel.id) === String(incoming.id));
        if (!isSelected) return incoming;
        try {
            const res = NeoRealtimeSync.reconcileSelectedJob(sel, incoming, window.neoPrintPending, Date.now());
            if (res.unreadable && typeof window.sysLog === 'function') {
                window.sysLog('A live update of the selected print job had an unreadable step block; kept the local copy.', true);
            }
            return sel;
        } catch (e) {
            console.warn('[Realtime Sync] Print job merge failed, using the incoming copy:', errMsg(e));
            return incoming;
        }
    }

    function handleChange(payload) {
        const table = payload.table;
        const eventType = payload.eventType;
        const newRecord = payload.new;
        const oldRecord = payload.old;

        // A sales ledger catch-up fetch is in flight: remember this event so the in-place replace cannot lose it.
        const ledgerRefresh = window.neoLedgerRefresh;
        if (table === 'sales_ledger' && ledgerRefresh && ledgerRefresh.inFlight && ledgerRefresh.touched) {
            const touchedRec = eventType === 'DELETE' ? (oldRecord || {}) : (newRecord || {});
            if (touchedRec.id !== undefined && touchedRec.id !== null) {
                ledgerRefresh.touched.set(String(touchedRec.id), { eventType, record: touchedRec });
            }
        }

        console.log(`[Realtime Sync] Mutated [${table}] via [${eventType}]`);
        
        // Dispatch global event for custom listeners that need highly specific granular updates
        window.dispatchEvent(new CustomEvent('neogleamz:realtime', { detail: payload }));

        const taskEngineDB = getGlobal('taskEngineDB');
        const inventoryDB = getGlobal('inventoryDB');
        const workOrdersDB = getGlobal('workOrdersDB');
        const salesDB = getGlobal('salesDB');

        // 1. Task Engine Cache Updates
        // The DB table name and the taskEngineDB cache key differ for comments/activity (task-engine.js:15).
        const cacheKey = Object.prototype.hasOwnProperty.call(TASK_CACHE_KEYS, table) ? TASK_CACHE_KEYS[table] : null;
        if (cacheKey && taskEngineDB && taskEngineDB[cacheKey]) {
            const dbArray = taskEngineDB[cacheKey];
            if (eventType === 'INSERT') {
                if (!dbArray.some(r => r.id === newRecord.id)) {
                    // Comments/activity are fetched newest first, so a live row goes to the front; other tables append.
                    const newestFirst = table === 'task_comments' || table === 'task_activity';
                    // The acting tab pushed an id-less activity line locally before saving; adopt the echoed row instead of duplicating it.
                    const localIdx = table === 'task_activity'
                        ? dbArray.findIndex(r => (r.id === undefined || r.id === null) && r.task_id === newRecord.task_id && r.action_text === newRecord.action_text)
                        : -1;
                    if (localIdx !== -1) dbArray[localIdx] = newRecord;
                    else if (newestFirst) dbArray.unshift(newRecord);
                    else dbArray.push(newRecord);
                }
            } else if (eventType === 'UPDATE') {
                const idx = dbArray.findIndex(r => r.id === newRecord.id);
                if (idx !== -1) dbArray[idx] = newRecord;
            } else if (eventType === 'DELETE') {
                const oldId = (oldRecord || {}).id;
                const idx = dbArray.findIndex(r => String(r.id) === String(oldId));
                if (idx !== -1) {
                    dbArray.splice(idx, 1);
                } else {
                    queueRender('teFetchAllData');
                }
            }
            queueRender('teRenderTaskGrid');
            queueRender('teOpenTaskContext');
        }

        // 2. Inventory Cache Updates
        if (table === 'inventory_consumption' && inventoryDB) {
            if (eventType === 'INSERT' || eventType === 'UPDATE') {
                inventoryDB[newRecord.item_key] = newRecord;
            } else if (eventType === 'DELETE') {
                delete inventoryDB[oldRecord.item_key];
            }
            queueRender('renderInventoryTable');
            queueRender('renderFgiTable');
            queueRender('renderBarcodzGrid');
            queueRender('renderLabelzGrid');
            queueRender('renderVelocityzFGI');
        }

        // 3. Work Orders Cache
        if (table === 'work_orders' && workOrdersDB) {
            // Rehydrate missing human-readable name from UUID map (Same fix as print_queue)
            if (newRecord && newRecord.product_item_uuid && window.uuidToNameMap) {
                let mappedName = window.uuidToNameMap[newRecord.product_item_uuid];
                if (mappedName) {
                    newRecord.product_name = mappedName.startsWith('RECIPE:::') ? mappedName.replace('RECIPE:::', '') : mappedName;
                }
            }

            if (eventType === 'INSERT') {
                if (!workOrdersDB.some(r => String(r.wo_id) === String(newRecord.wo_id))) workOrdersDB.push(newRecord);
            } else if (eventType === 'UPDATE') {
                const idx = workOrdersDB.findIndex(r => String(r.wo_id) === String(newRecord.wo_id));
                if (idx !== -1) workOrdersDB[idx] = mergeIntoSelectedWO(workOrdersDB[idx], newRecord);
            } else if (eventType === 'DELETE') {
                const oldId = (oldRecord || {}).wo_id;
                if (oldId !== undefined && oldId !== null && window.neoWoPending) window.neoWoPending.clear(oldId);
                const idx = workOrdersDB.findIndex(r => String(r.wo_id) === String(oldId));
                if (idx !== -1) {
                    workOrdersDB.splice(idx, 1);
                } else {
                    queueRender('loadData');
                }
            }
            queueRender('renderWOList');
            queueRender('renderActiveWO');
            queueRender('renderArchiveList');
            queueRender('renderStagedBatchItems');
            queueRender('renderProductionTelemetryPreview');
        }

        // 3b. Print Queue Cache
        const printQueueDB = getGlobal('printQueueDB');
        if (table === 'print_queue' && printQueueDB) {
            if (newRecord) {
                newRecord.part_name = newRecord.part_name || '';
                if (window.uuidToNameMap && newRecord.part_item_uuid) {
                    let mappedName = window.uuidToNameMap[newRecord.part_item_uuid];
                    if (mappedName && mappedName.startsWith('RECIPE:::')) {
                        newRecord.part_name = mappedName.replace('RECIPE:::', '');
                    } else if (mappedName) {
                        newRecord.part_name = mappedName;
                    }
                }
                if (!newRecord.part_name) newRecord.part_name = 'Unknown Part';
            }

            if (eventType === 'INSERT') {
                if (!printQueueDB.some(r => String(r.id) === String(newRecord.id))) printQueueDB.unshift(newRecord);
            } else if (eventType === 'UPDATE') {
                const idx = printQueueDB.findIndex(r => String(r.id) === String(newRecord.id));
                if (idx !== -1) printQueueDB[idx] = mergeIntoSelectedJob(printQueueDB[idx], newRecord);
            } else if (eventType === 'DELETE') {
                const oldId = (oldRecord || {}).id;
                if (oldId !== undefined && oldId !== null && window.neoPrintPending) window.neoPrintPending.clear(oldId);
                const idx = printQueueDB.findIndex(r => String(r.id) === String(oldId));
                if (idx !== -1) {
                    printQueueDB.splice(idx, 1);
                } else {
                    queueRender('refreshPrintQueue');
                }
            }
            queueRender('renderPrintQueue');
            queueRender('renderActivePrintJob');
        }

        // 4. Sales Ledger Cache
        if (table === 'sales_ledger' && salesDB) {
            if (newRecord && newRecord.recipe_item_uuid && window.uuidToNameMap && window.uuidToNameMap[newRecord.recipe_item_uuid]) {
                newRecord.internal_recipe_name = window.uuidToNameMap[newRecord.recipe_item_uuid].replace('RECIPE:::', '');
            }
            // A line change makes the stored order header untrustworthy for that order: use the lines until a header
            // load that began after this event. The order id is resolved from the cached row BEFORE any mutation
            // (a DELETE event carries only the line id). Never throws.
            try {
                const markStale = (id) => {
                    if (typeof window.markSalesOrderHeaderStale === 'function') window.markSalesOrderHeaderStale(id);
                };
                const lineId = eventType === 'DELETE' ? (oldRecord || {}).id : (newRecord || {}).id;
                const cachedRow = salesDB.find(r => String(r.id) === String(lineId));
                if (eventType === 'DELETE' && !cachedRow) {
                    if (typeof window.markAllSalesOrderHeadersStale === 'function') window.markAllSalesOrderHeadersStale();
                } else {
                    if (cachedRow) markStale(cachedRow.order_id);
                    if (eventType !== 'DELETE' && newRecord) markStale(newRecord.order_id);
                }
            } catch (_staleErr) {
                console.warn('[Realtime Sync] Order header stale mark failed.');
            }
            if (eventType === 'INSERT') {
                if (!salesDB.some(r => String(r.id) === String(newRecord.id))) salesDB.push(newRecord);
            } else if (eventType === 'UPDATE') {
                const idx = salesDB.findIndex(r => String(r.id) === String(newRecord.id));
                if (idx !== -1) salesDB[idx] = newRecord;
            } else if (eventType === 'DELETE') {
                const oldId = (oldRecord || {}).id;
                const idx = salesDB.findIndex(r => String(r.id) === String(oldId));
                if (idx !== -1) {
                    salesDB.splice(idx, 1);
                } else {
                    queueRender('loadData');
                }
            }
            SALES_REPAINT_FNS.forEach(fn => queueRender(fn));
        }

        // 4b. Shopify Webhook Logs (project summary fields and immediately drop heavy JSONB payload)
        if (table === 'shopify_webhook_logs') {
            const rec = eventType === 'DELETE' ? (oldRecord || {}) : (newRecord || {});
            const p = (rec.payload && typeof rec.payload === 'object') ? rec.payload : {};
            const slim = {
                id: rec.id,
                shopify_event_id: rec.shopify_event_id,
                topic: rec.topic,
                status: rec.status,
                created_at: rec.created_at,
                order_name: p.name || null,
                fulfill_order_id: p.order_id ? String(p.order_id) : null,
                product_title: p.title || null,
                total_price: p.total_price || null,
                financial_status: p.financial_status || null,
                fulfillment_status: p.fulfillment_status || null,
                carrier: p.tracking_company || null,
                tracking: (Array.isArray(p.tracking_numbers) && p.tracking_numbers[0]) || p.tracking_number || null,
                tags: p.tags || null
            };
            if (typeof window.applyWebhookLogRealtimeEvent === 'function') {
                window.applyWebhookLogRealtimeEvent(eventType, slim);
            }
        }

        // 5. Storefront Aliases Cache
        if (table === 'storefront_aliases') {
            const aliasDB = getGlobal('aliasDB');
            const aliasMetadataDB = getGlobal('aliasMetadataDB');

            if (eventType === 'INSERT' || eventType === 'UPDATE') {
                if (aliasDB) {
                    let mappedRecipeName = (window.uuidToNameMap && newRecord.recipe_item_uuid) ? window.uuidToNameMap[newRecord.recipe_item_uuid] : null;
                    if (mappedRecipeName) {
                        mappedRecipeName = mappedRecipeName.replace('RECIPE:::', '');
                    }
                    const uniqueKey = newRecord.shopify_sku || newRecord.product_sku;
                    aliasDB[uniqueKey] = mappedRecipeName;
                    if (newRecord.shopify_sku && newRecord.product_sku !== newRecord.shopify_sku) {
                        aliasDB[newRecord.product_sku] = mappedRecipeName;
                    }
                }
                if (aliasMetadataDB) {
                    const uniqueKey = newRecord.shopify_sku || newRecord.product_sku;
                    aliasMetadataDB[uniqueKey] = {
                        barcode_value: newRecord.barcode_value || null,
                        is_shopify_synced: !!newRecord.is_shopify_synced,
                        is_primary: !!newRecord.is_primary,
                        platform: newRecord.platform || (newRecord.is_shopify_synced ? 'Shopify Webhook' : 'Local Emulator'),
                        shopify_sku: newRecord.shopify_sku || null,
                        product_sku: newRecord.product_sku || null,
                        matched_shopify_sku: newRecord.matched_shopify_sku || null
                    };
                    if (newRecord.shopify_sku && newRecord.product_sku !== newRecord.shopify_sku) {
                        aliasMetadataDB[newRecord.product_sku] = {
                            ...aliasMetadataDB[uniqueKey],
                            is_memory_only: true
                        };
                    }
                }
            } else if (eventType === 'DELETE') {
                if (aliasDB) {
                    delete aliasDB[oldRecord.product_sku];
                    if (oldRecord.shopify_sku) delete aliasDB[oldRecord.shopify_sku];
                }
                if (aliasMetadataDB) {
                    delete aliasMetadataDB[oldRecord.product_sku];
                    if (oldRecord.shopify_sku) delete aliasMetadataDB[oldRecord.shopify_sku];
                }
            }

            // Re-run orphan scanner to update badge state & local cache
            const scanFn = getGlobal('scanOrphanStorefrontSKUs');
            if (typeof scanFn === 'function') {
                scanFn();
            }

            // Rebuild physical barcode cache and spooler
            const buildCacheFn = getGlobal('buildBarcodzCache');
            if (typeof buildCacheFn === 'function') {
                buildCacheFn();
            }
            const renderGridFn = getGlobal('renderBarcodzGrid');
            if (typeof renderGridFn === 'function') {
                renderGridFn(true);
            }

            queueRender('renderAliasManager');
        }

        // 6. Product Recipes Cache
        if (table === 'product_recipes') {
            const productsDB = getGlobal('productsDB');
            const laborDB = getGlobal('laborDB');
            const pricingDB = getGlobal('pricingDB');
            const isSubassemblyDB = getGlobal('isSubassemblyDB');

            if (eventType === 'INSERT' || eventType === 'UPDATE') {
                try {
                    let mappedName = window.uuidToNameMap ? window.uuidToNameMap[newRecord.product_item_uuid] : undefined;
                    let pName = mappedName ? (mappedName.startsWith('RECIPE:::') ? mappedName.replace('RECIPE:::', '') : mappedName) : undefined;
                    if (!pName) return;

                    let rawComps = (typeof newRecord.components === 'string') ? JSON.parse(newRecord.components) : (newRecord.components || []);
                    let comps = [];
                    rawComps.forEach(c => {
                        let converted = { ...c };
                        if (converted.item_uuid && window.uuidToNameMap) {
                            let mappedKey = window.uuidToNameMap[converted.item_uuid];
                            if (mappedKey) converted.item_key = mappedKey;
                            else converted.item_key = converted.item_uuid;
                        }
                        comps.push(converted);
                    });
                    comps.msrp = parseFloat(newRecord.msrp) || 0;
                    comps.is_subassembly = !!newRecord.is_subassembly;
                    comps.affiliate_pct = parseFloat(newRecord.affiliate_pct) || 0;
                    comps.warranty_pct = parseFloat(newRecord.warranty_pct) || 0;
                    comps.is_3d_print = !!newRecord.is_3d_print;
                    comps.is_label = !!newRecord.is_label;
                    comps.label_emoji = newRecord.label_emoji || '';
                    comps.print_time_mins = parseFloat(newRecord.print_time_mins) || 0;
                    comps.print_grams = parseFloat(newRecord.print_grams) || 0;
                    comps.filament_item_key = newRecord.filament_item_key || "";
                    
                    if (productsDB) productsDB[pName] = comps;
                    if (laborDB) laborDB[pName] = { time: parseFloat(newRecord.labor_time_mins) || 0, rate: parseFloat(newRecord.labor_rate_hr) || 0 };
                    if (pricingDB) pricingDB[pName] = { msrp: parseFloat(newRecord.msrp) || 0, wholesale: parseFloat(newRecord.wholesale_price) || 0 };
                    if (isSubassemblyDB) isSubassemblyDB[pName] = !!newRecord.is_subassembly;
                } catch (e) {
                    console.error("[Realtime Sync] Failed to parse product_recipes components:", e);
                }
            } else if (eventType === 'DELETE') {
                let mappedName = window.uuidToNameMap ? window.uuidToNameMap[oldRecord.product_item_uuid] : undefined;
                let pName = mappedName ? (mappedName.startsWith('RECIPE:::') ? mappedName.replace('RECIPE:::', '') : mappedName) : undefined;
                if (!pName) return;

                if (productsDB) delete productsDB[pName];
                if (laborDB) delete laborDB[pName];
                if (pricingDB) delete pricingDB[pName];
                if (isSubassemblyDB) delete isSubassemblyDB[pName];
            }

            // Trigger UI updates for recipes
            queueRender('renderProductList');
            queueRender('populateDropdowns');
            queueRender('updateHubStats');
            queueRender('renderAnalyticsDashboard');
            queueRender('renderProductBOM');
            queueRender('renderRecipeManager');
            queueRender('renderLabelzGrid');
            queueRender('renderBarcodzGrid');

            // Re-run orphan scanner to update alias status
            const scanFn = getGlobal('scanOrphanStorefrontSKUs');
            if (typeof scanFn === 'function') {
                scanFn();
            }
            queueRender('renderAliasManager');
        }

        // 7. Full Landed Costs Cache
        if (table === 'full_landed_costs') {
            const finalResults = getGlobal('finalResults');
            const mapToUI = getGlobal('mapToUI');

            if (finalResults && typeof mapToUI === 'function') {
                if (eventType === 'INSERT' || eventType === 'UPDATE') {
                    const mapped = mapToUI([newRecord])[0];
                    if (mapped) {
                        const idx = finalResults.findIndex(r => r._RowKey === mapped._RowKey);
                        if (idx !== -1) {
                            finalResults[idx] = mapped;
                        } else {
                            finalResults.push(mapped);
                        }
                    }
                } else if (eventType === 'DELETE') {
                    const rowKey = String(oldRecord.parcel_no) + ':::' + String(oldRecord.di_item_id);
                    const idx = finalResults.findIndex(r => r._RowKey === rowKey);
                    if (idx !== -1) {
                        finalResults.splice(idx, 1);
                    }
                }

                // Re-build caches and tables
                const buildCatalogCache = getGlobal('buildCatalogCache');
                if (typeof buildCatalogCache === 'function') {
                    buildCatalogCache();
                }
                const renderColToggles = getGlobal('renderColToggles');
                if (typeof renderColToggles === 'function') {
                    renderColToggles();
                }
                queueRender('renderActiveTable');
            }
        }

        // 8. Production SOPs Cache
        if (table === 'production_sops') {
            const sopsDB = getGlobal('sopsDB');

            if (sopsDB) {
                if (eventType === 'INSERT' || eventType === 'UPDATE') {
                    sopsDB[newRecord.product_name] = (typeof newRecord.steps === 'string') ? JSON.parse(newRecord.steps) : (newRecord.steps || []);
                } else if (eventType === 'DELETE') {
                    delete sopsDB[oldRecord.product_name];
                }
                queueRender('renderProductList');
                queueRender('renderMasterSOP');
            }
        }

        // 9. Socialz Audience Cache
        if (table === 'socialz_audience') {
            const socialzSkaters = getGlobal('socialzSkaters');
            const updateFilterDropdownOptions = getGlobal('updateFilterDropdownOptions');

            if (socialzSkaters) {
                const mapSkater = (row) => ({
                    id: row.id,
                    name: row.name || '',
                    region: row.region || '',
                    location: row.location || '',
                    type: row.skater_type || '',
                    isFavorite: !!row.is_favorite,
                    style: row.style || '',
                    summary: row.summary || '',
                    viralUrl: row.viral_url || '',
                    contactInfo: row.contact_info || '',
                    collabTier: row.collab_tier || '',
                    collabStatus: row.collab_status || '',
                    handles: { ig: row.handle_ig || '', tt: row.handle_tt || '', yt: row.handle_yt || '', fb: row.handle_fb || '' },
                    links: { ig: row.link_ig || '', tt: row.link_tt || '', yt: row.link_yt || '', fb: row.link_fb || '' },
                    followers: { ig: parseFloat(row.followers_ig) || 0, tt: parseFloat(row.followers_tt) || 0, yt: parseFloat(row.followers_yt) || 0, fb: parseFloat(row.followers_fb) || 0 },
                    rawFollowers: parseFloat(row.raw_followers) || 0,
                    avatarUrl: row.avatar_url || ''
                });

                if (eventType === 'INSERT') {
                    socialzSkaters.push(mapSkater(newRecord));
                } else if (eventType === 'UPDATE') {
                    const idx = socialzSkaters.findIndex(s => s.id === newRecord.id);
                    if (idx !== -1) {
                        socialzSkaters[idx] = mapSkater(newRecord);
                    }
                } else if (eventType === 'DELETE') {
                    const idx = socialzSkaters.findIndex(s => s.id === oldRecord.id);
                    if (idx !== -1) {
                        socialzSkaters.splice(idx, 1);
                    }
                }

                if (typeof updateFilterDropdownOptions === 'function') {
                    updateFilterDropdownOptions();
                }
                queueRender('renderSkaters');
                queueRender('renderDashboardCharts');
                queueRender('renderSocialzCharts');
            }
        }

        // 10. Label Designs & Templates
        if (table === 'label_designs' || table === 'label_templates') {
            queueRender('renderLabelzGrid');
        }

        // 11. Packerz SOPs
        if (table === 'pack_ship_sops') {
            queueRender('renderSOPAuditLogRows');
        }

        // 12. Paper Profiles
        if (table === 'paper_profiles') {
            queueRender('renderPaperProfileTable');
            queueRender('renderPresetDropdown');
            queueRender('renderParcelPresetDropdown');
        }

    }

    // ==========================================
    // LIVE SYNC STATUS LABEL (#liveSyncStatus)
    // ==========================================
    // Fixed strings only, via textContent / className / setAttribute. Raw errors go to the console, never the DOM.
    function formatClock(ts) {
        try {
            return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        } catch (_e) {
            return new Date(ts).toISOString().slice(11, 19);
        }
    }

    function setIndicator(stateName, opts = {}) {
        const def = INDICATOR_STATES[stateName] || INDICATOR_STATES.initial;
        const hide = !!opts.hidden;
        if (!hide && !state.signedIn) return; // the login screen must never show a live-sync label
        state.indicator = INDICATOR_STATES[stateName] ? stateName : 'initial';
        state.indicatorHidden = hide;
        const el = document.getElementById('liveSyncStatus');
        if (!el) return;
        el.hidden = hide;
        // The mod-* classes set display:block, which beats the [hidden] UA rule; inline display wins over both.
        el.style.display = hide ? 'none' : '';
        el.className = 'status-bar ' + (hide ? 'status-idle' : def.cls);
        el.setAttribute('data-state', hide ? 'hidden' : state.indicator);
        if (el.textContent !== def.text) el.textContent = def.text; // role="status" announces text changes only
        el.setAttribute('title', state.lastSyncAt ? 'Last synced ' + formatClock(state.lastSyncAt) : def.text);
    }

    // Re-derive the label from current state (after a catch-up or a transient label).
    // Label for a healthy channel, in precedence order: catch-up failed, then loadData failed, then connected.
    function connectedIndicator() {
        if (state.catchUpFailed) return 'error';
        if (state.loadFailed) return 'loadError';
        return 'connected';
    }

    function settleIndicator() {
        if (!state.signedIn) return;
        if (navigator.onLine === false) return setIndicator('offline');
        if (state.lastStatus === 'SUBSCRIBED') return setIndicator(connectedIndicator());
        if (state.catchUpFailed) return setIndicator('error');
        if (state.attempt >= 3) return setIndicator('error');
        if (state.attempt > 0) return setIndicator('reconnecting');
        return setIndicator('initial');
    }

    function markLost(ts) {
        if (!state.lostAt) state.lostAt = ts;
    }

    // ==========================================
    // CHANNEL LIFECYCLE
    // ==========================================
    // All connect/teardown work is serialized through one promise chain so overlapping triggers
    // (auth events, retry timer, visibility, online) can never build two channels at once.
    let lifecycle = Promise.resolve();
    function enqueue(op) {
        lifecycle = lifecycle.then(op).catch(e => console.warn('[Realtime Sync] Lifecycle step failed:', errMsg(e)));
        return lifecycle;
    }

    function clearRetry() {
        if (state.retryTimer) {
            clearTimeout(state.retryTimer);
            state.retryTimer = null;
        }
    }

    function clearCatchUpRetry() {
        if (state.catchUpRetryTimer) {
            clearTimeout(state.catchUpRetryTimer);
            state.catchUpRetryTimer = null;
        }
    }

    async function teardown(intentional) {
        state.intentional = !!intentional;
        clearRetry();
        state.generation += 1; // late callbacks from the old channel (e.g. its CLOSED) are now ignored
        state.lastStatus = null;
        const old = state.channel;
        state.channel = null;
        if (!old) return;
        let timeoutId = null;
        try {
            await Promise.race([
                Promise.resolve(client.removeChannel(old)),
                new Promise(resolve => { timeoutId = setTimeout(resolve, REMOVE_CHANNEL_TIMEOUT_MS); })
            ]);
        } catch (e) {
            console.warn('[Realtime Sync] removeChannel failed:', errMsg(e));
        } finally {
            if (timeoutId) clearTimeout(timeoutId);
        }
    }

    async function connect() {
        const gen = ++state.generation;
        let session = null;
        try {
            const res = await client.auth.getSession();
            session = res && res.data ? res.data.session : null;
        } catch (e) {
            console.warn('[Realtime Sync] getSession failed:', errMsg(e));
        }
        if (gen !== state.generation) return;
        if (!session || !session.access_token) {
            // Logged out / login screen: the auth listener calls connect() after SIGNED_IN.
            state.signedIn = false;
            state.joinedTokenHash = null;
            setIndicator('initial', { hidden: true });
            return;
        }
        state.signedIn = true;
        // Explicit token push BEFORE the join, so the channel never joins as anon (RLS would silently drop every event).
        if (client.realtime && typeof client.realtime.setAuth === 'function') {
            try {
                await Promise.resolve(client.realtime.setAuth(session.access_token));
            } catch (e) {
                console.warn('[Realtime Sync] Token push failed:', errMsg(e));
            }
        }
        console.log(`[Realtime Sync] join token role: ${NeoRealtimeSync.decodeJwtRole(session.access_token)}`);
        if (gen !== state.generation) return;
        state.joinedTokenHash = hashString(session.access_token);
        state.intentional = false;
        state.lastStatus = null;
        if (state.indicatorHidden || state.indicator === 'initial') setIndicator('initial');
        else if (state.indicator === 'offline') setIndicator('reconnecting');

        // supabase-js returns the EXISTING channel for a topic that is still registered (and .on() after
        // subscribe() throws), so fall back to a per-generation topic if the old one has not been released yet.
        const fullTopic = 'realtime:' + CHANNEL_TOPIC;
        const topicTaken = typeof client.getChannels === 'function' && client.getChannels().some(c => c && c.topic === fullTopic);
        const channel = client.channel(topicTaken ? `${CHANNEL_TOPIC}-${gen}` : CHANNEL_TOPIC);
        state.channel = channel;
        channel
            .on('postgres_changes', { event: '*', schema: 'public' }, handleChange)
            .subscribe((status, err) => onChannelStatus(gen, status, err));
    }

    function reconnect() {
        return enqueue(async () => {
            await teardown(false);
            await connect();
        });
    }

    function scheduleRetry() {
        if (!state.signedIn) return;             // signed out: no channel to rebuild
        if (state.retryTimer) return;            // one retry timer at a time
        if (navigator.onLine === false) return;  // wait for the 'online' event instead of hammering
        const delay = NeoRealtimeSync.nextBackoffMs(Math.max(0, state.attempt - 1));
        state.retryTimer = setTimeout(() => {
            state.retryTimer = null;
            if (state.lastStatus === 'SUBSCRIBED') return; // the library rejoined by itself
            reconnect();
        }, delay);
    }

    function onChannelStatus(gen, status, err) {
        if (gen !== state.generation) return; // stale callback from a removed channel
        state.lastStatus = status;
        const isFailure = FAILURE_STATUSES.includes(status) || (status === 'CLOSED' && !state.intentional);
        if (isFailure) {
            state.attempt += 1;
            markLost(Date.now());
        }
        const action = NeoRealtimeSync.statusToAction(status, {
            intentional: state.intentional,
            attempt: state.attempt,
            online: navigator.onLine !== false
        });
        if (action.noop) return;
        if (action.log === 'warn') {
            console.warn(`[Realtime Sync] Channel status ${status} (attempt ${state.attempt}).`, err ? errMsg(err) : '');
        }
        if (status === 'SUBSCRIBED') {
            console.log("[Realtime Sync] Connected to PostgreSQL replication stream.");
            state.lastSubscribedAt = Date.now();
        }
        if (action.resetBackoff) state.attempt = 0;
        if (action.cancelRetry) clearRetry();
        if (state.signedIn) setIndicator(action.indicator === 'connected' ? connectedIndicator() : action.indicator);
        if (action.scheduleRetry) scheduleRetry();
        if (action.catchUp) scheduler.request('resubscribed');
    }

    // ==========================================
    // CATCH-UP (realtime does not replay missed events)
    // ==========================================
    function isShown(id) {
        const el = document.getElementById(id);
        return !!(el && typeof el.getClientRects === 'function' && el.getClientRects().length > 0);
    }

    function repaintSalesViews() {
        SALES_REPAINT_FNS.forEach(fn => {
            // PACKERZ re-queries Supabase and flashes a loading row; only refresh it when it is on screen.
            if (fn === 'fetchUnfulfilledOrders' && !isShown('packerzAwaitingQueue')) return;
            queueRender(fn);
        });
    }

    function scheduleCatchUpRetry() {
        if (!state.signedIn) return;
        if (state.catchUpRetryTimer) return;
        state.catchUpAttempt += 1;
        const delay = NeoRealtimeSync.nextBackoffMs(state.catchUpAttempt - 1);
        state.catchUpRetryTimer = setTimeout(() => {
            state.catchUpRetryTimer = null;
            scheduler.request('retry');
        }, delay);
    }

    async function runCatchUp({ reasons }) {
        if (!state.signedIn) return;
        if (navigator.onLine === false) return settleIndicator();
        if (typeof window.refreshSalesLedger !== 'function') return;
        const epoch = state.authEpoch;
        const reasonList = Array.from(reasons || []);
        const gapMs = state.lostAt ? Date.now() - state.lostAt : 0;
        const longGap = gapMs >= TIER2_GAP_MS;
        if (longGap && (state.indicator === 'connected' || state.indicator === 'reconnecting')) setIndicator('refreshing');

        // Tier 1 (always first): the sales ledger only.
        let res;
        try {
            res = await window.refreshSalesLedger({ reason: reasonList.join(',') });
        } catch (e) {
            res = { ok: false, error: e };
        }
        // Signed out (or out and back in) while the fetch was in flight: its result belongs to the old session.
        if (!state.signedIn || epoch !== state.authEpoch) return;
        if (res && res.skipped) return settleIndicator(); // boot: loadData has not stamped the ledger yet
        if (!res || res.ok === false) {
            state.catchUpFailed = true;
            console.warn('[Realtime Sync] Orders could not be refreshed:', res && res.refused ? res.refused : errMsg(res && res.error));
            setIndicator('error');
            scheduleCatchUpRetry(); // stale rows stay on screen
            return;
        }
        state.catchUpFailed = false;
        state.catchUpAttempt = 0;
        clearCatchUpRetry();
        state.lastSyncAt = Date.now();
        if (res.changed || res.headersChanged) {
            if (res.changed) {
                console.log(`[Realtime Sync] Catch-up (${reasonList.join(', ')}): sales ledger changed (+${res.added || 0} / -${res.removed || 0}), repainting.`);
            } else {
                console.log(`[Realtime Sync] Catch-up (${reasonList.join(', ')}): order headers changed, repainting.`);
            }
            repaintSalesViews();
        }

        // Tier 2 (only after a 2+ minute gap): everything else piggybacks on loadData(true), through the focus guard.
        if (longGap && reasonList.some(r => TIER2_REASONS.includes(r))) {
            console.log(`[Realtime Sync] Catch-up after a ${Math.round(gapMs / 1000)}s gap: queueing full reload (loadData).`);
            queueRender('loadData');
            state.lostAt = 0;
        } else if (state.lastStatus === 'SUBSCRIBED' && document.visibilityState !== 'hidden' && navigator.onLine !== false) {
            state.lostAt = 0;
        }
        settleIndicator();
    }

    const scheduler = NeoRealtimeSync.createCatchUpScheduler({ run: runCatchUp });
    NeoRealtimeSync.requestCatchUp = (reason) => scheduler.request(reason || 'manual');

    // ==========================================
    // AUTH, VISIBILITY AND NETWORK TRIGGERS (registered exactly once)
    // ==========================================
    function handleAuthEvent(event, session) {
        if (event === 'SIGNED_OUT') {
            state.signedIn = false;
            state.authEpoch += 1;
            // Synchronous cleanup (teardown below is async and can take seconds): nothing may fire after logout.
            discardQueuedRenders();
            scheduler.cancel();
            clearRetry();
            clearCatchUpRetry();
            state.catchUpFailed = false;
            state.catchUpAttempt = 0;
            state.loadFailed = false;
            state.attempt = 0;
            state.lostAt = 0;
            state.lastSyncAt = 0;
            enqueue(async () => {
                await teardown(true);
                state.joinedTokenHash = null;
                setIndicator('initial', { hidden: true });
            });
            return;
        }
        if (event !== 'SIGNED_IN' && event !== 'INITIAL_SESSION' && event !== 'TOKEN_REFRESHED') return;
        if (!session || !session.access_token) return;
        const tokenHash = hashString(session.access_token);
        enqueue(async () => {
            // auth-js re-emits SIGNED_IN on every tab refocus with the SAME token: no rejoin needed then.
            if (state.channel && state.joinedTokenHash === tokenHash) return;
            await teardown(false);
            await connect();
            scheduler.request(event === 'TOKEN_REFRESHED' ? 'token' : 'login');
        });
    }

    function onBecameVisible(reason) {
        if (!state.signedIn) return;
        enqueue(async () => {
            let session = null;
            try {
                // Lets supabase-js refresh an expired token after sleep (TOKEN_REFRESHED follows).
                const res = await client.auth.getSession();
                session = res && res.data ? res.data.session : null;
            } catch (e) {
                console.warn('[Realtime Sync] getSession failed:', errMsg(e));
            }
            if (!session || !session.access_token) return;
            const tokenChanged = state.joinedTokenHash !== hashString(session.access_token);
            const unhealthy = !state.channel || (state.lastStatus !== null && state.lastStatus !== 'SUBSCRIBED');
            if (tokenChanged || unhealthy) {
                await teardown(false);
                await connect();
            }
        });
        // Always: a half-dead socket after sleep can still read SUBSCRIBED for a while.
        scheduler.request(reason);
    }

    const onVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
            state.hiddenAt = Date.now();
            markLost(state.hiddenAt);
            return;
        }
        onBecameVisible('visible');
    };
    const onPageShow = (e) => {
        if (e && e.persisted) onBecameVisible('visible');
    };
    const onOnline = () => {
        if (!state.signedIn) return;
        console.log('[Realtime Sync] Network back online: reconnecting.');
        setIndicator('reconnecting');
        reconnect();
        scheduler.request('online');
    };
    const onOffline = () => {
        state.offlineAt = Date.now();
        markLost(state.offlineAt);
        clearRetry();
        clearCatchUpRetry();
        if (state.signedIn) setIndicator('offline');
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // loadData (assets/js/system-app-core.js) reports its outcome with fixed-name events that carry no error text.
    const onLedgerLoadFailed = () => {
        state.loadFailed = true;
        settleIndicator();
    };
    const onLedgerLoaded = () => {
        if (!state.loadFailed) return;
        state.loadFailed = false;
        settleIndicator();
    };
    window.addEventListener('neogleamz:ledger-load-failed', onLedgerLoadFailed);
    window.addEventListener('neogleamz:ledger-loaded', onLedgerLoaded);

    let authSubscription = null;
    try {
        // Deferred: supabase-js can deadlock if the callback awaits other auth calls synchronously.
        const res = client.auth.onAuthStateChange((event, session) => {
            setTimeout(() => handleAuthEvent(event, session), 0);
        });
        authSubscription = res && res.data ? res.data.subscription : null;
    } catch (e) {
        console.warn('[Realtime Sync] Could not register auth listener:', errMsg(e));
    }

    // Diagnostics for tests and the console (no secrets).
    NeoRealtimeSync._debug = () => ({
        generation: state.generation,
        lastStatus: state.lastStatus,
        attempt: state.attempt,
        indicator: state.indicator,
        signedIn: state.signedIn,
        pendingRenders: pendingRenders.size
    });
    NeoRealtimeSync._queueRender = queueRender;
    // Test hook: removes every listener/timer this boot registered, so a fresh boot can be evaluated.
    NeoRealtimeSync._dispose = async () => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pageshow', onPageShow);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        if (authSubscription && typeof authSubscription.unsubscribe === 'function') authSubscription.unsubscribe();
        scheduler.cancel();
        clearCatchUpRetry();
        window.removeEventListener('neogleamz:ledger-load-failed', onLedgerLoadFailed);
        window.removeEventListener('neogleamz:ledger-loaded', onLedgerLoaded);
        discardQueuedRenders();
        state.signedIn = false;
        await teardown(true);
        window.__neoRealtimeSyncBooted = false;
    };

    enqueue(connect);

})();
