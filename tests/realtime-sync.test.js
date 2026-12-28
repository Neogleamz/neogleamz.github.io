/**
 * @jest-environment jsdom
 *
 * system-realtime-sync.js: pure helpers (status mapping, backoff, catch-up scheduler, JWT role decode),
 * the engine's planLedgerReplace, and the channel lifecycle against a mock Supabase client
 * (status handling, backoff reconnect, token push + forced resubscribe, catch-up triggers,
 * listener hygiene, bounded focus guard, handler regression).
 * Plan: docs/plans/fix-orderz-missing-latest-orders-1.md (section 8).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'assets/js/system-realtime-sync.js'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
// loadData moved out of index.html into this file (chore/backend-security-hardening Batch 4).
const APP_CORE = fs.readFileSync(path.join(ROOT, 'assets/js/system-app-core.js'), 'utf8');
const LABEL_MARKUP = (INDEX_HTML.match(/<span id="liveSyncStatus"[^>]*>[^<]*<\/span>/g) || []);

const b64url = (obj) => window.btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const makeJwt = (claims) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.c2lnbmF0dXJl`;
const TOKEN_A = makeJwt({ role: 'authenticated', sub: 'user-a', exp: 4102444800 });
const TOKEN_B = makeJwt({ role: 'authenticated', sub: 'user-a', exp: 4102448400 });

async function settle(ms = 0) {
    await jest.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 30; i++) await Promise.resolve();
    await jest.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 30; i++) await Promise.resolve();
}

function loadPure() {
    delete window.NeoRealtimeSync;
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

// ---------------------------------------------------------------- pure helpers
describe('pure helpers (no client)', () => {
    let N;
    beforeAll(() => { N = loadPure(); });

    test('loads without a client and exposes only pure helpers (no lifecycle)', () => {
        expect(typeof N.statusToAction).toBe('function');
        expect(typeof N.nextBackoffMs).toBe('function');
        expect(typeof N.createCatchUpScheduler).toBe('function');
        expect(typeof N.decodeJwtRole).toBe('function');
        expect(N.requestCatchUp).toBeUndefined();
    });

    test('statusToAction table', () => {
        expect(N.statusToAction('SUBSCRIBED', {})).toEqual({ indicator: 'connected', resetBackoff: true, cancelRetry: true, catchUp: true });
        expect(N.statusToAction('CHANNEL_ERROR', { attempt: 1 })).toMatchObject({ indicator: 'reconnecting', scheduleRetry: true, log: 'warn' });
        expect(N.statusToAction('TIMED_OUT', { attempt: 2 })).toMatchObject({ indicator: 'reconnecting', scheduleRetry: true });
        expect(N.statusToAction('CLOSED', { intentional: true })).toEqual({ indicator: 'initial', scheduleRetry: false });
        expect(N.statusToAction('CLOSED', { intentional: false, attempt: 1 })).toMatchObject({ indicator: 'reconnecting', scheduleRetry: true });
        expect(N.statusToAction('SOMETHING_NEW', {})).toEqual({ noop: true });
        expect(N.statusToAction('CHANNEL_ERROR', { attempt: 3 })).toMatchObject({ indicator: 'error', scheduleRetry: true });
        expect(N.statusToAction('TIMED_OUT', { attempt: 7 })).toMatchObject({ indicator: 'error' });
        expect(N.statusToAction('CHANNEL_ERROR', { attempt: 1, online: false })).toMatchObject({ indicator: 'offline', scheduleRetry: false });
    });

    test('nextBackoffMs: equal-jitter envelope, capped at 30 s, non-decreasing lower bound', () => {
        let prevLow = 0;
        for (let attempt = 0; attempt <= 8; attempt++) {
            const capN = Math.min(30000, 1000 * Math.pow(2, attempt));
            const low = N.nextBackoffMs(attempt, () => 0);
            const high = N.nextBackoffMs(attempt, () => 1);
            expect(low).toBe(capN / 2);
            expect(high).toBe(capN);
            expect(high).toBeLessThanOrEqual(30000);
            expect(low).toBeGreaterThanOrEqual(prevLow);
            prevLow = low;
        }
        expect(N.nextBackoffMs(50, () => 0.5)).toBeLessThanOrEqual(30000);
        expect(N.nextBackoffMs(-3, () => NaN)).toBe(500);
    });

    test('decodeJwtRole never throws and returns only the role', () => {
        expect(N.decodeJwtRole(TOKEN_A)).toBe('authenticated');
        expect(N.decodeJwtRole(makeJwt({ role: 'anon' }))).toBe('anon');
        expect(N.decodeJwtRole(makeJwt({ role: 'service_role' }))).toBe('unknown');
        expect(N.decodeJwtRole('garbage')).toBe('unknown');
        expect(N.decodeJwtRole('')).toBe('unknown');
        expect(N.decodeJwtRole(null)).toBe('unknown');
        expect(N.decodeJwtRole('a.%%%not-base64%%%.c')).toBe('unknown');
        expect(N.decodeJwtRole('sb_publishable_xxx')).toBe('unknown');
    });

    describe('createCatchUpScheduler (fake clock)', () => {
        beforeEach(() => jest.useFakeTimers());
        afterEach(() => jest.useRealTimers());

        test('10 rapid requests give one run with merged reasons', async () => {
            const run = jest.fn().mockResolvedValue(undefined);
            const s = N.createCatchUpScheduler({ run });
            ['visible', 'online', 'visible', 'login', 'token', 'visible', 'online', 'resubscribed', 'visible', 'visible'].forEach(r => s.request(r));
            await jest.advanceTimersByTimeAsync(1499);
            expect(run).not.toHaveBeenCalled();
            await jest.advanceTimersByTimeAsync(1);
            expect(run).toHaveBeenCalledTimes(1);
            expect(Array.from(run.mock.calls[0][0].reasons).sort()).toEqual(['login', 'online', 'resubscribed', 'token', 'visible']);
        });

        test('minimum gap of 10 s between runs; orderz-open alone uses 30 s', async () => {
            const run = jest.fn().mockResolvedValue(undefined);
            const s = N.createCatchUpScheduler({ run });
            s.request('visible');
            await jest.advanceTimersByTimeAsync(1500); // run #1 at t=1500
            expect(run).toHaveBeenCalledTimes(1);
            s.request('online');
            await jest.advanceTimersByTimeAsync(9000); // t=10500 < 11500
            expect(run).toHaveBeenCalledTimes(1);
            await jest.advanceTimersByTimeAsync(1000); // t=11500
            expect(run).toHaveBeenCalledTimes(2);

            s.request('orderz-open');
            await jest.advanceTimersByTimeAsync(29000); // t=40500 < 41500
            expect(run).toHaveBeenCalledTimes(2);
            await jest.advanceTimersByTimeAsync(1000);
            expect(run).toHaveBeenCalledTimes(3);
        });

        test('requests during a run give exactly one rerun', async () => {
            let release;
            const run = jest.fn(() => new Promise(r => { release = r; }));
            const s = N.createCatchUpScheduler({ run });
            s.request('visible');
            await jest.advanceTimersByTimeAsync(1500);
            expect(s.isBusy()).toBe(true);
            s.request('online');
            s.request('token');
            s.request('online');
            release();
            await jest.advanceTimersByTimeAsync(0);
            expect(s.isBusy()).toBe(false);
            await jest.advanceTimersByTimeAsync(20000);
            expect(run).toHaveBeenCalledTimes(2);
            expect(Array.from(run.mock.calls[1][0].reasons).sort()).toEqual(['online', 'token']);
            release();
            await jest.advanceTimersByTimeAsync(60000);
            expect(run).toHaveBeenCalledTimes(2);
        });

        test('cancel() clears the pending timer and reasons', async () => {
            const run = jest.fn().mockResolvedValue(undefined);
            const s = N.createCatchUpScheduler({ run });
            s.request('visible');
            s.cancel();
            await jest.advanceTimersByTimeAsync(60000);
            expect(run).not.toHaveBeenCalled();
            expect(jest.getTimerCount()).toBe(0);
        });
    });
});

// ---------------------------------------------------------------- engine: planLedgerReplace
describe('planLedgerReplace (engine)', () => {
    beforeAll(() => { require('../assets/js/neogleamz-engine.js'); });
    const rows = () => [
        { id: 'a', order_id: '#1', total: 10 },
        { id: 'b', order_id: '#2', total: 20 },
        { id: 'c', order_id: '#3', total: 30 }
    ];

    test('refuses an empty fetch against a non-empty cache', () => {
        expect(window.planLedgerReplace(rows(), [], 'x')).toMatchObject({ ok: false, reason: 'empty-fetch', changed: false });
        expect(window.planLedgerReplace([], [], null)).toMatchObject({ ok: true });
    });

    test('changed is false when identical, true for add / remove / edit', () => {
        const fp = window.computeLedgerFingerprint(rows());
        expect(window.planLedgerReplace(rows(), rows(), fp)).toMatchObject({ ok: true, changed: false, added: 0, removed: 0 });
        expect(window.planLedgerReplace(rows(), [...rows(), { id: 'd', order_id: '#4', total: 1 }], fp)).toMatchObject({ changed: true, added: 1, removed: 0 });
        expect(window.planLedgerReplace(rows(), rows().slice(0, 2), fp)).toMatchObject({ changed: true, added: 0, removed: 1 });
        const edited = rows();
        edited[1].total = 21;
        expect(window.planLedgerReplace(rows(), edited, fp)).toMatchObject({ changed: true, added: 0, removed: 0 });
    });

    test('fingerprint is stable under row order', () => {
        expect(window.computeLedgerFingerprint(rows())).toBe(window.computeLedgerFingerprint(rows().reverse()));
    });
});

// ---------------------------------------------------------------- lifecycle with a mock client
function makeClient(initialSession) {
    const order = [];
    const live = [];
    const all = [];
    const client = {
        _session: initialSession,
        _authCb: null,
        order,
        all,
        channel: jest.fn((topic) => {
            const ch = {
                topic: 'realtime:' + topic,
                handlers: [],
                statusCb: null,
                on: jest.fn(function(type, filter, cb) { this.handlers.push({ type, filter, cb }); return this; }),
                subscribe: jest.fn(function(cb) { order.push('subscribe'); this.statusCb = cb; return this; })
            };
            live.push(ch);
            all.push(ch);
            return ch;
        }),
        removeChannel: jest.fn(async (ch) => {
            const i = live.indexOf(ch);
            if (i !== -1) live.splice(i, 1);
            if (ch.statusCb) ch.statusCb('CLOSED'); // removing a channel emits CLOSED (must be ignored)
            return 'ok';
        }),
        getChannels: () => live.slice(),
        realtime: { setAuth: jest.fn(() => { order.push('setAuth'); }) },
        auth: {
            getSession: jest.fn(async () => ({ data: { session: client._session } })),
            onAuthStateChange: jest.fn((cb) => {
                client._authCb = cb;
                return { data: { subscription: { unsubscribe: jest.fn() } } };
            })
        },
        from: jest.fn()
    };
    return client;
}

describe('channel lifecycle (mock client)', () => {
    let client;
    let N;
    let online;
    let visibility;
    let logSpy;
    const label = () => document.getElementById('liveSyncStatus');
    const latest = () => client.all[client.all.length - 1];
    const T = () => N.INDICATOR_STATES;

    async function boot(session = { access_token: TOKEN_A }) {
        client = makeClient(session);
        window.supabaseClient = client;
        window.__neoRealtimeSyncBooted = false;
        delete window.NeoRealtimeSync;
        window.eval(SRC);
        N = window.NeoRealtimeSync;
        await settle();
    }

    async function fireAuth(event, session) {
        client._authCb(event, session);
        await settle();
    }

    beforeEach(() => {
        jest.useFakeTimers();
        document.body.innerHTML = '<div class="top-controls">' + LABEL_MARKUP.join('') + '</div>' +
            '<div class="table-wrap"><select id="s1"><option>A</option></select><input id="i2"></div><input id="free">';
        online = true;
        visibility = 'visible';
        Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        jest.spyOn(console, 'error').mockImplementation(() => {});
        window.salesDB = [];
        window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: true, changed: false });
        window.renderSalesTable = jest.fn();
        window.updateHubStats = jest.fn();
        window.loadData = jest.fn();
    });

    afterEach(async () => {
        if (N && typeof N._dispose === 'function') {
            const p = N._dispose();
            await settle();
            await p;
        }
        jest.restoreAllMocks();
        jest.useRealTimers();
        delete window.refreshSalesLedger;
        delete window.loadData;
    });

    test('index.html carries exactly one non-interactive #liveSyncStatus label', () => {
        expect(LABEL_MARKUP).toHaveLength(1);
        expect(INDEX_HTML.split('id="liveSyncStatus"').length - 1).toBe(1);
        expect(LABEL_MARKUP[0]).toMatch(/role="status"/);
        expect(LABEL_MARKUP[0]).toMatch(/aria-live="polite"/);
        expect(LABEL_MARKUP[0]).not.toMatch(/\son[a-z]+=|data-click|<button/i);
    });

    test('boot with a session: token pushed before subscribe, connected after SUBSCRIBED, one catch-up', async () => {
        await boot();
        expect(client.realtime.setAuth).toHaveBeenCalledWith(TOKEN_A);
        expect(client.order).toEqual(['setAuth', 'subscribe']);
        expect(client.channel).toHaveBeenCalledWith('neogleamz-global-sync');
        expect(label().getAttribute('data-state')).toBe('initial');
        expect(label().hidden).toBe(false);

        latest().statusCb('SUBSCRIBED');
        expect(label().getAttribute('data-state')).toBe('connected');
        expect(label().textContent).toBe('Live');
        expect(label().className).toBe('status-bar mod-success');

        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);

        const logged = logSpy.mock.calls.map(c => c.join(' ')).join('\n');
        expect(logged).toContain('[Realtime Sync] join token role: authenticated');
        expect(logged).not.toContain(TOKEN_A);
    });

    test('boot without a session: label hidden, no channel', async () => {
        await boot(null);
        expect(client.channel).not.toHaveBeenCalled();
        expect(label().hidden).toBe(true);
        expect(label().style.display).toBe('none');
    });

    test('CHANNEL_ERROR: fixed text via textContent, backoff rebuilds a NEW channel, late CLOSED ignored', async () => {
        await boot();
        const first = latest();
        first.statusCb('SUBSCRIBED');
        first.statusCb('CHANNEL_ERROR', new Error('socket gone'));
        first.statusCb('CHANNEL_ERROR', new Error('socket gone')); // second error must not stack a second retry
        expect(label().textContent).toBe(T().reconnecting.text);
        expect(label().children).toHaveLength(0);
        expect(N._debug().attempt).toBe(2);

        await settle(1000); // attempt index 1 => delay <= 2000; nothing yet below the floor of 1000
        await settle(1100);
        expect(client.removeChannel).toHaveBeenCalledWith(first);
        expect(client.channel).toHaveBeenCalledTimes(2);
        expect(latest()).not.toBe(first);
        // The removed channel's CLOSED (emitted inside removeChannel) did not touch state:
        expect(N._debug().lastStatus).toBe(null);
        expect(N._debug().attempt).toBe(2);
        await settle(60000);
        expect(client.channel).toHaveBeenCalledTimes(2);
    });

    test('three failures give error; SUBSCRIBED resets attempt and state', async () => {
        await boot();
        latest().statusCb('CHANNEL_ERROR');
        expect(label().getAttribute('data-state')).toBe('reconnecting');
        await settle(1100);
        latest().statusCb('CHANNEL_ERROR');
        expect(label().getAttribute('data-state')).toBe('reconnecting');
        await settle(2100);
        latest().statusCb('TIMED_OUT');
        expect(label().getAttribute('data-state')).toBe('error');
        expect(label().textContent).toBe(T().error.text);
        expect(label().className).toBe('status-bar mod-error');
        latest().statusCb('SUBSCRIBED');
        expect(N._debug().attempt).toBe(0);
        expect(label().getAttribute('data-state')).toBe('connected');
    });

    test('offline: no retry while offline; online reconnects and catches up', async () => {
        await boot();
        latest().statusCb('SUBSCRIBED');
        await settle(2000);
        window.refreshSalesLedger.mockClear();

        online = false;
        window.dispatchEvent(new window.Event('offline'));
        expect(label().getAttribute('data-state')).toBe('offline');
        latest().statusCb('CHANNEL_ERROR');
        expect(label().getAttribute('data-state')).toBe('offline');
        await settle(60000);
        expect(client.channel).toHaveBeenCalledTimes(1);

        online = true;
        window.dispatchEvent(new window.Event('online'));
        await settle();
        expect(client.channel).toHaveBeenCalledTimes(2);
        latest().statusCb('SUBSCRIBED');
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(label().getAttribute('data-state')).toBe('connected');
    });

    test('visible: always requests a catch-up even when SUBSCRIBED; five in a row yield one run; no rebuild', async () => {
        await boot();
        latest().statusCb('SUBSCRIBED');
        await settle(15000);
        window.refreshSalesLedger.mockClear();
        for (let i = 0; i < 5; i++) document.dispatchEvent(new window.Event('visibilitychange'));
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(client.channel).toHaveBeenCalledTimes(1);
    });

    test('listener hygiene: five resubscribe cycles register window/document/auth listeners once', async () => {
        const docAdd = jest.spyOn(document, 'addEventListener');
        const winAdd = jest.spyOn(window, 'addEventListener');
        await boot();
        for (let i = 0; i < 5; i++) {
            latest().statusCb('CHANNEL_ERROR');
            await settle(31000);
        }
        expect(client.channel).toHaveBeenCalledTimes(6);
        const count = (spy, type) => spy.mock.calls.filter(c => c[0] === type).length;
        expect(count(docAdd, 'visibilitychange')).toBe(1);
        expect(count(winAdd, 'online')).toBe(1);
        expect(count(winAdd, 'offline')).toBe(1);
        expect(count(winAdd, 'pageshow')).toBe(1);
        expect(count(winAdd, 'neogleamz:ledger-load-failed')).toBe(1);
        expect(count(winAdd, 'neogleamz:ledger-loaded')).toBe(1);
        expect(client.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
        // A second eval of the file in the same page is refused (no duplicate listeners).
        window.eval(SRC);
        expect(client.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
        expect(count(docAdd, 'visibilitychange')).toBe(1);
    });

    test('auth: TOKEN_REFRESHED pushes the token and forces a new channel; same-token SIGNED_IN is a no-op', async () => {
        await boot();
        latest().statusCb('SUBSCRIBED');
        await settle(15000);
        window.refreshSalesLedger.mockClear();

        await fireAuth('SIGNED_IN', { access_token: TOKEN_A }); // auth-js re-emits this on every tab refocus
        expect(client.channel).toHaveBeenCalledTimes(1);

        client._session = { access_token: TOKEN_B };
        await fireAuth('TOKEN_REFRESHED', { access_token: TOKEN_B });
        expect(client.realtime.setAuth).toHaveBeenLastCalledWith(TOKEN_B);
        expect(client.channel).toHaveBeenCalledTimes(2);
        expect(client.removeChannel).toHaveBeenCalledTimes(1);
        latest().statusCb('SUBSCRIBED');
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(Array.from(window.refreshSalesLedger.mock.calls[0][0].reason.split(',')).sort()).toEqual(['resubscribed', 'token']);
    });

    test('auth: fresh login (booted on the login screen) joins with the pushed token', async () => {
        await boot(null);
        expect(client.channel).not.toHaveBeenCalled();
        client._session = { access_token: TOKEN_A };
        await fireAuth('SIGNED_IN', { access_token: TOKEN_A });
        expect(client.order).toEqual(['setAuth', 'subscribe']);
        expect(label().hidden).toBe(false);
        latest().statusCb('SUBSCRIBED');
        expect(label().getAttribute('data-state')).toBe('connected');
    });

    test('auth: SIGNED_OUT tears down and hides the label', async () => {
        await boot();
        latest().statusCb('SUBSCRIBED');
        client._session = null;
        await fireAuth('SIGNED_OUT', null);
        expect(client.removeChannel).toHaveBeenCalledTimes(1);
        expect(label().hidden).toBe(true);
        expect(label().style.display).toBe('none');
        expect(N._debug().signedIn).toBe(false);
    });

    test('focus guard: deferred while a guarded <select> has focus, flushed by the 10 s cap', async () => {
        await boot();
        const s1 = document.getElementById('s1');
        const addSpy = jest.spyOn(s1, 'addEventListener');
        s1.focus();
        for (let i = 0; i < 5; i++) N._queueRender('renderSalesTable');
        await settle(9000);
        expect(window.renderSalesTable).not.toHaveBeenCalled();
        expect(addSpy.mock.calls.filter(c => c[0] === 'blur')).toHaveLength(1); // no listener accumulation
        await settle(1100);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(N._debug().pendingRenders).toBe(0);
    });

    test('focus guard: Tab to another guarded field keeps renders pending, then they flush on leaving', async () => {
        await boot();
        const s1 = document.getElementById('s1');
        const i2 = document.getElementById('i2');
        s1.focus();
        N._queueRender('renderSalesTable');
        i2.focus(); // blur on s1, focus lands on a guarded input
        await settle(300);
        expect(window.renderSalesTable).not.toHaveBeenCalled();
        document.getElementById('free').focus(); // leaves the guarded scope
        await settle(300);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
    });

    test('focus guard: a focused element removed from the DOM does not strand renders', async () => {
        await boot();
        const s1 = document.getElementById('s1');
        s1.focus();
        N._queueRender('renderSalesTable');
        s1.remove();
        await settle(10100);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
    });

    test('focus guard: an unfocused queueRender drains pending renders first', async () => {
        await boot();
        const s1 = document.getElementById('s1');
        s1.focus();
        N._queueRender('renderSalesTable');
        // Focus leaves; the next render request arrives before the 150 ms blur flush, so it must drain first.
        document.getElementById('free').focus();
        N._queueRender('updateHubStats');
        await settle(100);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(window.updateHubStats).toHaveBeenCalledTimes(1);
    });

    test('focus guard: full reload (loadData) is never forced by the cap while the user is typing', async () => {
        await boot();
        const s1 = document.getElementById('s1');
        s1.focus();
        N._queueRender('loadData');
        N._queueRender('renderSalesTable');
        await settle(10100);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(window.loadData).not.toHaveBeenCalled();
        await settle(10100);
        expect(window.loadData).not.toHaveBeenCalled();
        document.getElementById('free').focus();
        await settle(300);
        expect(window.loadData).toHaveBeenCalledWith(true);
    });

    test('handler regression: a sales_ledger INSERT reaches salesDB and queues renderSalesTable', async () => {
        await boot();
        const binding = latest().handlers[0];
        expect(binding.type).toBe('postgres_changes');
        expect(binding.filter).toEqual({ event: '*', schema: 'public' });
        const events = [];
        const onRt = (e) => events.push(e.detail);
        window.addEventListener('neogleamz:realtime', onRt);
        const row = { id: 'row-1083', order_id: '#1083', Source: 'web' };
        binding.cb({ table: 'sales_ledger', eventType: 'INSERT', new: row, old: {} });
        window.removeEventListener('neogleamz:realtime', onRt);
        expect(window.salesDB).toContain(row);
        expect(events).toHaveLength(1);
        await settle(60);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(window.updateHubStats).toHaveBeenCalledTimes(1);
    });

    test('handler records sales_ledger events into neoLedgerRefresh.touched while a refresh is in flight', async () => {
        await boot();
        window.neoLedgerRefresh = { inFlight: true, touched: new Map() };
        latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'DELETE', new: {}, old: { id: 'gone-1' } });
        latest().handlers[0].cb({ table: 'work_orders', eventType: 'INSERT', new: { wo_id: 'w1' }, old: {} });
        expect(Array.from(window.neoLedgerRefresh.touched.keys())).toEqual(['gone-1']);
        window.neoLedgerRefresh = { inFlight: false, touched: new Map() };
    });

    // ------------------------------------------------------------ Phase 3 Batch 2: line events mark order headers stale
    describe('sales_ledger line events mark the order header stale', () => {
        const hdrRow = (id) => ({ order_id: id, shipping_collected: 5, tax_collected: 1, refunded_amount: 0, refunded_tax: null });
        // Loads usable headers for the given orders; the token is taken after any earlier mark, so the apply clears them.
        const loadHeaders = (ids) => {
            const token = window.beginSalesOrderHeaderLoad();
            window.applySalesOrderHeadersResult({ data: ids.map(hdrRow), error: null }, token);
        };
        const usable = (id) => window.getUsableSalesOrderHeader(id);

        beforeAll(() => { require('../assets/js/neogleamz-engine.js'); });

        test('INSERT of a line marks its order stale; other orders keep their header', async () => {
            await boot();
            loadHeaders(['#X', '#Y']);
            expect(usable('#X')).not.toBeNull();
            latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'INSERT', new: { id: 'l1', order_id: '#X' }, old: {} });
            expect(usable('#X')).toBeNull();
            expect(usable('#Y')).not.toBeNull();
            await settle(60);
            expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        });

        test('UPDATE marks the new order id and, when the cached row had a different one, the old id too', async () => {
            await boot();
            window.salesDB = [{ id: 'l1', order_id: '#OLD' }, { id: 'l2', order_id: '#KEEP' }];
            loadHeaders(['#OLD', '#NEW', '#KEEP']);
            latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'UPDATE', new: { id: 'l1', order_id: '#NEW' }, old: { id: 'l1' } });
            expect(usable('#OLD')).toBeNull();
            expect(usable('#NEW')).toBeNull();
            expect(usable('#KEEP')).not.toBeNull();
            expect(window.salesDB[0].order_id).toBe('#NEW');
        });

        test('UPDATE with an unchanged order id marks just that order', async () => {
            await boot();
            window.salesDB = [{ id: 'l1', order_id: '#A' }];
            loadHeaders(['#A', '#B']);
            latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'UPDATE', new: { id: 'l1', order_id: '#A', shipping: 9 }, old: { id: 'l1' } });
            expect(usable('#A')).toBeNull();
            expect(usable('#B')).not.toBeNull();
        });

        test('DELETE resolves the order id from the cached row before the splice (the event carries only the id)', async () => {
            await boot();
            window.salesDB = [{ id: 'l1', order_id: '#GONE' }, { id: 'l2', order_id: '#STAY' }];
            loadHeaders(['#GONE', '#STAY']);
            latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'DELETE', new: {}, old: { id: 'l1' } });
            expect(window.salesDB.map(r => r.id)).toEqual(['l2']);
            expect(usable('#GONE')).toBeNull();
            expect(usable('#STAY')).not.toBeNull();
        });

        test('DELETE of an id that is not cached marks every header stale and still reloads', async () => {
            await boot();
            window.salesDB = [{ id: 'l2', order_id: '#STAY' }];
            loadHeaders(['#GONE', '#STAY']);
            latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'DELETE', new: {}, old: { id: 'ghost' } });
            expect(usable('#GONE')).toBeNull();
            expect(usable('#STAY')).toBeNull();
            await settle(200);
            expect(window.loadData).toHaveBeenCalledWith(true);
        });

        test('a missing stale-mark function never breaks the handler', async () => {
            await boot();
            const saved = window.markSalesOrderHeaderStale;
            const savedAll = window.markAllSalesOrderHeadersStale;
            window.markSalesOrderHeaderStale = undefined;
            window.markAllSalesOrderHeadersStale = undefined;
            window.salesDB = [];
            expect(() => latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'INSERT', new: { id: 'l9', order_id: '#Z' }, old: {} })).not.toThrow();
            expect(() => latest().handlers[0].cb({ table: 'sales_ledger', eventType: 'DELETE', new: {}, old: { id: 'ghost' } })).not.toThrow();
            expect(window.salesDB.map(r => r.id)).toEqual(['l9']);
            window.markSalesOrderHeaderStale = saved;
            window.markAllSalesOrderHeadersStale = savedAll;
        });
    });

    describe('catch-up repaint condition', () => {
        const REPAINT_LIST = ['renderSalesTable', 'fetchUnfulfilledOrders', 'renderSimulatorOrder', 'renderCeoTerminal',
            'renderUnifiedBuilderTable', 'renderLtvWhalesTable', 'renderVelocityzFGI', 'renderAnalyticsDashboard', 'updateHubStats'];

        test('the shared sales repaint list is unchanged', async () => {
            await boot();
            expect(Array.from(N.SALES_REPAINT_FNS)).toEqual(REPAINT_LIST);
        });

        test('a catch-up where only the headers changed repaints the sales views', async () => {
            await boot();
            window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: true, headersChanged: true });
            latest().statusCb('SUBSCRIBED');
            await settle(2000);
            expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
            expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
            expect(window.updateHubStats).toHaveBeenCalledTimes(1);
        });

        test('a catch-up where nothing changed does not repaint', async () => {
            await boot();
            window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: true, changed: false });
            latest().statusCb('SUBSCRIBED');
            await settle(2000);
            expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
            expect(window.renderSalesTable).not.toHaveBeenCalled();
        });

        test('a changed ledger still repaints and keeps its log line', async () => {
            await boot();
            window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: true, changed: true, added: 2, removed: 1 });
            latest().statusCb('SUBSCRIBED');
            await settle(2000);
            expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
            const logged = logSpy.mock.calls.map(c => c.join(' ')).join('\n');
            expect(logged).toContain('sales ledger changed (+2 / -1)');
        });
    });

    test('catch-up failure: error label, salesDB untouched, follow-up scheduled', async () => {
        await boot();
        window.salesDB = [{ id: 'keep', order_id: '#1' }];
        const before = window.salesDB.slice();
        window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: false, error: new Error('network') });
        latest().statusCb('SUBSCRIBED');
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(label().getAttribute('data-state')).toBe('error');
        expect(label().textContent).toBe(T().error.text);
        expect(window.salesDB).toEqual(before);
        await settle(12000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(2);

        window.refreshSalesLedger.mockResolvedValue({ ok: true, changed: true, added: 1, removed: 0 });
        await settle(15000);
        expect(label().getAttribute('data-state')).toBe('connected');
        expect(label().getAttribute('title')).toMatch(/^Last synced /);
        expect(window.renderSalesTable).toHaveBeenCalled();
    });

    test('tier 2: a gap under 120 s does not queue loadData; 120 s+ does, after tier 1', async () => {
        await boot();
        latest().statusCb('SUBSCRIBED');
        await settle(15000);
        window.refreshSalesLedger.mockClear();

        visibility = 'hidden';
        document.dispatchEvent(new window.Event('visibilitychange'));
        await settle(60000);
        visibility = 'visible';
        document.dispatchEvent(new window.Event('visibilitychange'));
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(window.loadData).not.toHaveBeenCalled();

        visibility = 'hidden';
        document.dispatchEvent(new window.Event('visibilitychange'));
        await settle(130000);
        visibility = 'visible';
        document.dispatchEvent(new window.Event('visibilitychange'));
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(2);
        expect(window.loadData).toHaveBeenCalledWith(true);
        expect(window.refreshSalesLedger.mock.invocationCallOrder[1]).toBeLessThan(window.loadData.mock.invocationCallOrder[0]);
    });

    test('orderz-open requests a catch-up through window.NeoRealtimeSync.requestCatchUp', async () => {
        await boot();
        latest().statusCb('SUBSCRIBED');
        await settle(40000);
        window.refreshSalesLedger.mockClear();
        N.requestCatchUp('orderz-open');
        await settle(2000);
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(window.refreshSalesLedger.mock.calls[0][0].reason).toBe('orderz-open');
    });

    // ------------------------------------------------------------ item 1: DELETE-miss refetches
    describe('item 1: cache-miss DELETE refetches point at real functions', () => {
        test('source no longer mentions the dead names, and every queued name has a getGlobal branch', () => {
            expect(SRC).not.toContain('teFetchTaskEngineData');
            expect(SRC).not.toContain('fetchWorkOrders');
            expect(SRC).not.toContain('fetchInventoryData');
            const getGlobalSrc = SRC.slice(SRC.indexOf('const getGlobal ='), SRC.indexOf('if (typeof supabaseClient'));
            const queued = Array.from(SRC.matchAll(/queueRender\('([A-Za-z0-9_]+)'\)/g)).map(m => m[1]);
            const repaintBlock = SRC.match(/SALES_REPAINT_FNS = Object\.freeze\(\[([\s\S]*?)\]\)/)[1];
            const repaint = Array.from(repaintBlock.matchAll(/'([A-Za-z0-9_]+)'/g)).map(m => m[1]);
            expect(repaint.length).toBeGreaterThan(5);
            const missing = Array.from(new Set([...queued, ...repaint])).filter(n => !getGlobalSrc.includes(`name === '${n}'`));
            expect(missing).toEqual([]);
        });

        test('taskz DELETE of an unknown id reloads the task data once (two quick events merge); a known id does not', async () => {
            await boot();
            window.taskEngineDB = { taskz: [{ id: 't1' }], cyclez: [], projectz: [], teams: [], comments: [], activity: [], tagz: [] };
            window.teFetchAllData = jest.fn();
            window.teRenderTaskGrid = jest.fn();
            const cb = latest().handlers[0].cb;
            cb({ table: 'taskz', eventType: 'DELETE', new: {}, old: { id: 'ghost' } });
            cb({ table: 'taskz', eventType: 'DELETE', new: {}, old: { id: 'ghost' } });
            await settle(200);
            expect(window.teFetchAllData).toHaveBeenCalledTimes(1);

            window.teFetchAllData.mockClear();
            cb({ table: 'taskz', eventType: 'DELETE', new: {}, old: { id: 't1' } });
            await settle(200);
            expect(window.taskEngineDB.taskz).toHaveLength(0);
            expect(window.teFetchAllData).not.toHaveBeenCalled();
            delete window.teFetchAllData;
            delete window.teRenderTaskGrid;
        });

        test('work_orders DELETE of an unknown id reloads via loadData(true); a known id splices and does not', async () => {
            await boot();
            window.workOrdersDB = [{ wo_id: 'w1' }];
            const cb = latest().handlers[0].cb;
            cb({ table: 'work_orders', eventType: 'DELETE', new: {}, old: { wo_id: 'ghost' } });
            await settle(200);
            expect(window.loadData).toHaveBeenCalledTimes(1);
            expect(window.loadData).toHaveBeenCalledWith(true);

            window.loadData.mockClear();
            cb({ table: 'work_orders', eventType: 'DELETE', new: {}, old: { wo_id: 'w1' } });
            await settle(200);
            expect(window.workOrdersDB).toHaveLength(0);
            expect(window.loadData).not.toHaveBeenCalled();
            delete window.workOrdersDB;
        });
    });

    // ------------------------------------------------------------ selected work order: live-update merge
    describe('work_orders UPDATE merges into the selected order', () => {
        let cb;
        const row = (id, wip, extra = {}) => ({ wo_id: id, status: 'Pending', wip_state: wip, ...extra });
        beforeEach(async () => {
            await boot();
            window.renderWOList = jest.fn();
            window.renderActiveWO = jest.fn();
            window.renderArchiveList = jest.fn();
            window.renderStagedBatchItems = jest.fn();
            window.renderProductionTelemetryPreview = jest.fn();
            cb = latest().handlers[0].cb;
        });
        afterEach(() => {
            if (window.neoWoPending) { window.neoWoPending.clear('w1'); window.neoWoPending.clear('w2'); }
            ['workOrdersDB', 'currentWO', 'renderWOList', 'renderActiveWO', 'renderArchiveList',
                'renderStagedBatchItems', 'renderProductionTelemetryPreview', 'sysLog'].forEach(k => { delete window[k]; });
        });

        test('the selected order stays one object with its list entry and gains the other session\'s fields', () => {
            const selected = row('w1', { k1: true });
            const block = selected.wip_state;
            window.workOrdersDB = [row('w0', {}), selected];
            window.currentWO = selected;
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', { k1: true, k9: 'theirs' }, { status: 'In Progress' }), old: {} });
            expect(window.workOrdersDB[1]).toBe(selected);
            expect(window.currentWO).toBe(selected);
            expect(selected.wip_state).toBe(block);
            expect(selected.wip_state).toEqual({ k1: true, k9: 'theirs' });
            expect(selected.status).toBe('In Progress');
        });

        test('a detached selected copy (same id, different object) is merged and put back in the list', () => {
            const selected = row('w1', { k1: true });
            const inList = row('w1', { k1: true });
            window.workOrdersDB = [inList];
            window.currentWO = selected;
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', { k1: true, k9: 1 }), old: {} });
            expect(window.workOrdersDB[0]).toBe(selected);
            expect(selected.wip_state).toEqual({ k1: true, k9: 1 });
        });

        test('an UPDATE for a different order replaces the list entry and leaves the selected object alone', () => {
            const selected = row('w1', { k1: true });
            const other = row('w2', { a: 1 });
            window.workOrdersDB = [selected, other];
            window.currentWO = selected;
            const incoming = row('w2', { a: 2 }, { status: 'Completed' });
            cb({ table: 'work_orders', eventType: 'UPDATE', new: incoming, old: {} });
            expect(window.workOrdersDB[1]).toBe(incoming);
            expect(selected).toEqual(row('w1', { k1: true }));
            expect(window.workOrdersDB[0]).toBe(selected);
        });

        test('nothing selected: the list entry is replaced as before and nothing throws', () => {
            window.workOrdersDB = [row('w1', {})];
            window.currentWO = null;
            const incoming = row('w1', { a: 1 });
            expect(() => cb({ table: 'work_orders', eventType: 'UPDATE', new: incoming, old: {} })).not.toThrow();
            expect(window.workOrdersDB[0]).toBe(incoming);
            delete window.currentWO;
            const again = row('w1', { a: 2 });
            expect(() => cb({ table: 'work_orders', eventType: 'UPDATE', new: again, old: {} })).not.toThrow();
            expect(window.workOrdersDB[0]).toBe(again);
        });

        test('an UPDATE for an order that is not in the list changes nothing', () => {
            window.workOrdersDB = [row('w1', {})];
            window.currentWO = window.workOrdersDB[0];
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('zzz', {}), old: {} });
            expect(window.workOrdersDB).toHaveLength(1);
        });

        test('INSERT still appends once; DELETE still splices and clears the order\'s pending notes', () => {
            window.workOrdersDB = [row('w1', {})];
            window.currentWO = null;
            cb({ table: 'work_orders', eventType: 'INSERT', new: row('w2', {}), old: {} });
            cb({ table: 'work_orders', eventType: 'INSERT', new: row('w2', {}), old: {} });
            expect(window.workOrdersDB.map(r => r.wo_id)).toEqual(['w1', 'w2']);
            window.neoWoPending.mark('w1', { wip: { k1: true } }, Date.now());
            cb({ table: 'work_orders', eventType: 'DELETE', new: {}, old: { wo_id: 'w1' } });
            expect(window.workOrdersDB.map(r => r.wo_id)).toEqual(['w2']);
            expect(window.neoWoPending.entries('w1')).toEqual([]);
        });

        test('a pending local key survives an older echo; its own echo clears the note', () => {
            const selected = row('w1', { k1: true });
            window.workOrdersDB = [selected];
            window.currentWO = selected;
            window.neoWoPending.mark('w1', { wip: { k1: true } }, Date.now());
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', { k9: 'theirs' }), old: {} });
            expect(selected.wip_state).toEqual({ k9: 'theirs', k1: true });
            expect(window.neoWoPending.entries('w1')).toHaveLength(1);
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', { k9: 'theirs', k1: true }), old: {} });
            expect(selected.wip_state).toEqual({ k9: 'theirs', k1: true });
            expect(window.neoWoPending.entries('w1')).toEqual([]);
        });

        test('a pending status is kept against an older echo on the selected order', () => {
            const selected = row('w1', {}, { status: 'In Progress' });
            window.workOrdersDB = [selected];
            window.currentWO = selected;
            window.neoWoPending.mark('w1', { fields: { status: 'In Progress' } }, Date.now());
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', {}, { status: 'Pending' }), old: {} });
            expect(selected.status).toBe('In Progress');
        });

        test('the name rehydration still lands on the merged order', () => {
            window.uuidToNameMap = { 'uuid-1': 'RECIPE:::Wheel Kit' };
            const selected = row('w1', {});
            window.workOrdersDB = [selected];
            window.currentWO = selected;
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', {}, { product_item_uuid: 'uuid-1' }), old: {} });
            expect(selected.product_name).toBe('Wheel Kit');
            delete window.uuidToNameMap;
        });

        test('an unreadable incoming step block keeps the local block and writes one System Log line', () => {
            const selected = row('w1', { k1: true });
            window.workOrdersDB = [selected];
            window.currentWO = selected;
            window.sysLog = jest.fn();
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', '{broken', { status: 'In Progress' }), old: {} });
            expect(selected.wip_state).toEqual({ k1: true });
            expect(selected.status).toBe('In Progress');
            expect(window.sysLog).toHaveBeenCalledTimes(1);
            expect(window.sysLog.mock.calls[0][1]).toBe(true);
        });

        test('the queued renders still run after a merged update', async () => {
            const selected = row('w1', { k1: true });
            window.workOrdersDB = [selected];
            window.currentWO = selected;
            cb({ table: 'work_orders', eventType: 'UPDATE', new: row('w1', { k1: true, k9: 1 }), old: {} });
            await settle(60);
            expect(window.renderWOList).toHaveBeenCalledTimes(1);
            expect(window.renderActiveWO).toHaveBeenCalledWith('w1');
            expect(window.renderArchiveList).toHaveBeenCalledTimes(1);
            expect(window.renderStagedBatchItems).toHaveBeenCalledTimes(1);
            expect(window.renderProductionTelemetryPreview).toHaveBeenCalledTimes(1);
        });
    });

    // ------------------------------------------------------------ selected print job: live-update merge
    describe('print_queue UPDATE merges into the selected job', () => {
        let cb;
        const job = (id, wip, extra = {}) => ({ id, status: 'Queued', qty: 1, wo_id: 'WO-1', wip_state: wip, ...extra });
        beforeEach(async () => {
            await boot();
            window.renderPrintQueue = jest.fn();
            window.reconcilePrintSelection = jest.fn();
            window.renderActivePrintJob = jest.fn();
            window.refreshPrintQueue = jest.fn();
            cb = latest().handlers[0].cb;
        });
        afterEach(() => {
            if (window.neoPrintPending) { window.neoPrintPending.clear('p1'); window.neoPrintPending.clear('p2'); }
            ['printQueueDB', 'currentPrintJob', 'renderPrintQueue', 'reconcilePrintSelection', 'renderActivePrintJob',
                'refreshPrintQueue', 'uuidToNameMap', 'sysLog'].forEach(k => { delete window[k]; });
        });

        test('the selected job stays one object with its list entry and gains the other session\'s key and status', () => {
            const selected = job('p1', { k1: true });
            const block = selected.wip_state;
            window.printQueueDB = [job('p0', {}), selected];
            window.currentPrintJob = selected;
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', { k1: true, k9: 'theirs' }, { status: 'Printing' }), old: {} });
            expect(window.printQueueDB[1]).toBe(selected);
            expect(window.currentPrintJob).toBe(selected);
            expect(selected.wip_state).toBe(block);
            expect(selected.wip_state).toEqual({ k1: true, k9: 'theirs' });
            expect(selected.status).toBe('Printing');
        });

        test('a detached selected copy (same id, different object) is merged and put back in the list', () => {
            const selected = job('p1', { k1: true });
            const inList = job('p1', { k1: true });
            window.printQueueDB = [inList];
            window.currentPrintJob = selected;
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', { k1: true, k9: 1 }), old: {} });
            expect(window.printQueueDB[0]).toBe(selected);
            expect(selected.wip_state).toEqual({ k1: true, k9: 1 });
        });

        test('an UPDATE for a different job replaces that list entry only and leaves the selected object alone', () => {
            const selected = job('p1', { k1: true });
            const other = job('p2', { a: 1 });
            window.printQueueDB = [selected, other];
            window.currentPrintJob = selected;
            const incoming = job('p2', { a: 2 }, { status: 'Completed' });
            cb({ table: 'print_queue', eventType: 'UPDATE', new: incoming, old: {} });
            expect(window.printQueueDB[1]).toBe(incoming);
            expect(window.printQueueDB[0]).toBe(selected);
            expect(selected.wip_state).toEqual({ k1: true });
            expect(selected.status).toBe('Queued');
        });

        test('nothing selected: the list entry is replaced as before and nothing throws', () => {
            window.printQueueDB = [job('p1', {})];
            window.currentPrintJob = null;
            const incoming = job('p1', { a: 1 });
            expect(() => cb({ table: 'print_queue', eventType: 'UPDATE', new: incoming, old: {} })).not.toThrow();
            expect(window.printQueueDB[0]).toBe(incoming);
            delete window.currentPrintJob;
            const again = job('p1', { a: 2 });
            expect(() => cb({ table: 'print_queue', eventType: 'UPDATE', new: again, old: {} })).not.toThrow();
            expect(window.printQueueDB[0]).toBe(again);
        });

        test('an UPDATE for a job that is not in the list changes nothing', () => {
            window.printQueueDB = [job('p1', {})];
            window.currentPrintJob = window.printQueueDB[0];
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('zzz', {}), old: {} });
            expect(window.printQueueDB).toHaveLength(1);
            expect(window.printQueueDB[0].id).toBe('p1');
        });

        test('INSERT appends once and keeps the selection; DELETE splices and clears the job\'s pending notes', async () => {
            const selected = job('p1', {});
            window.printQueueDB = [selected];
            window.currentPrintJob = selected;
            cb({ table: 'print_queue', eventType: 'INSERT', new: job('p2', {}), old: {} });
            cb({ table: 'print_queue', eventType: 'INSERT', new: job('p2', {}), old: {} });
            expect(window.printQueueDB.map(r => r.id)).toEqual(['p2', 'p1']);
            expect(window.currentPrintJob).toBe(selected);
            window.neoPrintPending.mark('p1', { wip: { k1: true } }, Date.now());
            cb({ table: 'print_queue', eventType: 'DELETE', new: {}, old: { id: 'p1' } });
            expect(window.printQueueDB.map(r => r.id)).toEqual(['p2']);
            expect(window.neoPrintPending.entries('p1')).toEqual([]);
            await settle(200);
            expect(window.refreshPrintQueue).not.toHaveBeenCalled();
            cb({ table: 'print_queue', eventType: 'DELETE', new: {}, old: { id: 'ghost' } });
            await settle(200);
            expect(window.refreshPrintQueue).toHaveBeenCalledTimes(1);
        });

        test('a pending local key survives an older echo; its own echo clears the note', () => {
            const selected = job('p1', { k1: true });
            window.printQueueDB = [selected];
            window.currentPrintJob = selected;
            window.neoPrintPending.mark('p1', { wip: { k1: true } }, Date.now());
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', { k9: 'theirs' }), old: {} });
            expect(selected.wip_state).toEqual({ k9: 'theirs', k1: true });
            expect(window.neoPrintPending.entries('p1')).toHaveLength(1);
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', { k9: 'theirs', k1: true }), old: {} });
            expect(selected.wip_state).toEqual({ k9: 'theirs', k1: true });
            expect(window.neoPrintPending.entries('p1')).toEqual([]);
        });

        test('a pending status survives an older echo on the selected job', () => {
            const selected = job('p1', {}, { status: 'Printing' });
            window.printQueueDB = [selected];
            window.currentPrintJob = selected;
            window.neoPrintPending.mark('p1', { fields: { status: 'Printing' } }, Date.now());
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', {}, { status: 'Queued' }), old: {} });
            expect(selected.status).toBe('Printing');
        });

        test('the part name lookup still lands on the merged job (RECIPE prefix removed, fallback kept)', () => {
            window.uuidToNameMap = { 'uuid-1': 'RECIPE:::Wheel Core' };
            const selected = job('p1', {});
            window.printQueueDB = [selected];
            window.currentPrintJob = selected;
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', {}, { part_item_uuid: 'uuid-1' }), old: {} });
            expect(selected.part_name).toBe('Wheel Core');
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', {}, { part_item_uuid: 'uuid-missing' }), old: {} });
            expect(selected.part_name).toBe('Unknown Part');
        });

        test('queued renders: the list once, then the selection check, then the selected job panel', async () => {
            const selected = job('p1', { k1: true });
            window.printQueueDB = [selected];
            window.currentPrintJob = selected;
            cb({ table: 'print_queue', eventType: 'UPDATE', new: job('p1', { k1: true, k9: 1 }), old: {} });
            await settle(60);
            expect(window.renderPrintQueue).toHaveBeenCalledTimes(1);
            expect(window.reconcilePrintSelection).toHaveBeenCalled();
            expect(window.renderActivePrintJob).toHaveBeenCalledWith('p1');
            expect(window.reconcilePrintSelection.mock.invocationCallOrder[0])
                .toBeLessThan(window.renderActivePrintJob.mock.invocationCallOrder[0]);
        });

        test('the selection check runs even when the selected job was deleted by another session', async () => {
            const selected = job('p1', {});
            window.printQueueDB = [selected];
            window.currentPrintJob = selected;
            window.reconcilePrintSelection = jest.fn(() => { window.currentPrintJob = null; });
            cb({ table: 'print_queue', eventType: 'DELETE', new: {}, old: { id: 'p1' } });
            await settle(60);
            expect(window.reconcilePrintSelection).toHaveBeenCalledTimes(1);
            expect(window.renderActivePrintJob).not.toHaveBeenCalled();
        });
    });

    // ------------------------------------------------------------ item 2: task comments / activity cache keys
    describe('item 2: task_comments and task_activity use the comments / activity cache keys', () => {
        let cb;
        beforeEach(async () => {
            await boot();
            window.taskEngineDB = { taskz: [], cyclez: [], projectz: [], teams: [], comments: [], activity: [], tagz: [] };
            window.teRenderTaskGrid = jest.fn();
            cb = latest().handlers[0].cb;
        });
        afterEach(() => {
            delete window.taskEngineDB;
            delete window.teRenderTaskGrid;
        });

        test('comments: INSERT prepends, no task_comments key, no double, UPDATE replaces, DELETE removes, grid repaints', async () => {
            window.taskEngineDB.comments.push({ id: 'c0', task_id: 't1', text: 'old' });
            cb({ table: 'task_comments', eventType: 'INSERT', new: { id: 'c1', task_id: 't1', text: 'hi' }, old: {} });
            cb({ table: 'task_comments', eventType: 'INSERT', new: { id: 'c1', task_id: 't1', text: 'hi' }, old: {} });
            expect(window.taskEngineDB.comments.map(r => r.id)).toEqual(['c1', 'c0']);
            expect(window.taskEngineDB.task_comments).toBeUndefined();
            cb({ table: 'task_comments', eventType: 'UPDATE', new: { id: 'c1', task_id: 't1', text: 'edited' }, old: {} });
            expect(window.taskEngineDB.comments[0].text).toBe('edited');
            cb({ table: 'task_comments', eventType: 'DELETE', new: {}, old: { id: 'c1' } });
            expect(window.taskEngineDB.comments.map(r => r.id)).toEqual(['c0']);
            await settle(60);
            expect(window.teRenderTaskGrid).toHaveBeenCalled();
        });

        test('activity: INSERT lands in activity; an id-less local row of the same task and text is adopted, not duplicated', () => {
            const local = { task_id: 't1', actor_type: 'me', action_text: 'Status changed to Done', timestamp: 'x' };
            window.taskEngineDB.activity.push(local);
            cb({ table: 'task_activity', eventType: 'INSERT', new: { id: 'a1', task_id: 't1', action_text: 'Status changed to Done', timestamp: 'x' }, old: {} });
            expect(window.taskEngineDB.activity).toHaveLength(1);
            expect(window.taskEngineDB.activity[0].id).toBe('a1');
            expect(window.taskEngineDB.task_activity).toBeUndefined();
            // The same echo again, and different text, behave normally.
            cb({ table: 'task_activity', eventType: 'INSERT', new: { id: 'a1', task_id: 't1', action_text: 'Status changed to Done' }, old: {} });
            expect(window.taskEngineDB.activity).toHaveLength(1);
            cb({ table: 'task_activity', eventType: 'INSERT', new: { id: 'a2', task_id: 't1', action_text: 'Status changed to Open' }, old: {} });
            expect(window.taskEngineDB.activity.map(r => r.id)).toEqual(['a2', 'a1']);
        });

        test('taskz INSERT still appends; an unknown table is ignored', () => {
            window.taskEngineDB.taskz.push({ id: 'a' });
            cb({ table: 'taskz', eventType: 'INSERT', new: { id: 'b' }, old: {} });
            expect(window.taskEngineDB.taskz.map(r => r.id)).toEqual(['a', 'b']);
            expect(() => cb({ table: 'constructor', eventType: 'INSERT', new: { id: 'z' }, old: {} })).not.toThrow();
            expect(window.taskEngineDB.constructor).toBe(Object);
        });
    });

    // ------------------------------------------------------------ item 7: debounced render safety net
    test('item 7: a throwing debounced render is contained and does not block the next one', async () => {
        await boot();
        window.renderSalesTable = jest.fn(() => { throw new Error('x'); });
        N._queueRender('renderSalesTable');
        N._queueRender('updateHubStats');
        await expect(settle(100)).resolves.toBeUndefined();
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(window.updateHubStats).toHaveBeenCalledTimes(1);
        expect(console.error).toHaveBeenCalled();
    });

    // ------------------------------------------------------------ item 5: sign-out discards queued work
    describe('item 5: sign-out clears queued repaints, timers and state', () => {
        test('a deferred (focus-guarded) render never fires after sign-out and the blur listener is removed', async () => {
            await boot();
            latest().statusCb('SUBSCRIBED');
            const s1 = document.getElementById('s1');
            const removeSpy = jest.spyOn(s1, 'removeEventListener');
            s1.focus();
            N._queueRender('renderSalesTable');
            N._queueRender('loadData');
            expect(N._debug().pendingRenders).toBe(2);
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            expect(N._debug().pendingRenders).toBe(0);
            expect(removeSpy.mock.calls.some(c => c[0] === 'blur')).toBe(true);
            await settle(30000);
            expect(window.renderSalesTable).not.toHaveBeenCalled();
            expect(window.loadData).not.toHaveBeenCalled();
        });

        test('a debounced (unfocused) render pending at sign-out does not fire', async () => {
            await boot();
            latest().statusCb('SUBSCRIBED');
            N._queueRender('renderSalesTable');
            client._session = null;
            client._authCb('SIGNED_OUT', null);
            await jest.advanceTimersByTimeAsync(1);
            await settle(200);
            expect(window.renderSalesTable).not.toHaveBeenCalled();
        });

        test('queueRender is a no-op while signed out', async () => {
            await boot(null);
            N._queueRender('renderSalesTable');
            await settle(200);
            expect(window.renderSalesTable).not.toHaveBeenCalled();
            expect(N._debug().pendingRenders).toBe(0);
        });

        test('a reconnect retry pending at sign-out never builds a channel', async () => {
            await boot();
            latest().statusCb('CHANNEL_ERROR');
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            const built = client.channel.mock.calls.length;
            await settle(60000);
            expect(client.channel).toHaveBeenCalledTimes(built);
        });

        test('catch-up failure state does not leak into the next login', async () => {
            await boot();
            window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: false, error: new Error('network') });
            latest().statusCb('SUBSCRIBED');
            await settle(2000);
            expect(label().getAttribute('data-state')).toBe('error');
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: true, changed: false });
            client._session = { access_token: TOKEN_A };
            await fireAuth('SIGNED_IN', { access_token: TOKEN_A });
            latest().statusCb('SUBSCRIBED');
            expect(label().getAttribute('data-state')).toBe('connected');
        });
    });

    // ------------------------------------------------------------ item 6: stale catch-up result after logout
    describe('item 6: an in-flight catch-up finishing after sign-out is ignored', () => {
        function pendingLedger() {
            let resolve;
            window.refreshSalesLedger = jest.fn(() => new Promise(r => { resolve = r; }));
            return (v) => resolve(v);
        }

        test('failure result after sign-out: label stays hidden, no retry', async () => {
            await boot();
            const resolve = pendingLedger();
            latest().statusCb('SUBSCRIBED');
            await settle(2000); // catch-up now in flight
            expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            resolve({ ok: false, error: new Error('anon fetch') });
            await settle(60000);
            expect(label().hidden).toBe(true);
            expect(label().getAttribute('data-state')).toBe('hidden');
            expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        });

        test('success result after sign-out: no repaint, no full reload', async () => {
            await boot();
            const resolve = pendingLedger();
            latest().statusCb('SUBSCRIBED');
            await settle(2000);
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            resolve({ ok: true, changed: true, added: 1, removed: 0 });
            await settle(60000);
            expect(window.renderSalesTable).not.toHaveBeenCalled();
            expect(window.loadData).not.toHaveBeenCalled();
            expect(label().hidden).toBe(true);
        });

        test('sign out and straight back in: the old run\'s failure does not mark the new session', async () => {
            await boot();
            const resolve = pendingLedger();
            latest().statusCb('SUBSCRIBED');
            await settle(2000);
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            client._session = { access_token: TOKEN_A };
            await fireAuth('SIGNED_IN', { access_token: TOKEN_A });
            latest().statusCb('SUBSCRIBED');
            resolve({ ok: false, error: new Error('old session') });
            await settle(100);
            expect(label().getAttribute('data-state')).toBe('connected');
        });

        test('a late CHANNEL_ERROR after sign-out does not un-hide the label', async () => {
            await boot();
            const ch = latest();
            ch.statusCb('SUBSCRIBED');
            client._session = null;
            client._authCb('SIGNED_OUT', null);
            await jest.advanceTimersByTimeAsync(1); // SIGNED_OUT handled; async teardown not finished
            ch.statusCb('CHANNEL_ERROR', new Error('late'));
            await settle(60000);
            expect(label().hidden).toBe(true);
            expect(label().getAttribute('data-state')).toBe('hidden');
        });
    });

    // ------------------------------------------------------------ item 3: loadData failure on the label
    describe('item 3: loadData failure is shown on the live-sync label', () => {
        const fail = () => window.dispatchEvent(new window.CustomEvent('neogleamz:ledger-load-failed', { detail: { reason: 'load-data' } }));
        const ok = () => window.dispatchEvent(new window.CustomEvent('neogleamz:ledger-loaded'));

        test('failed shows the fixed loadError text; a later good load returns to connected', async () => {
            await boot();
            latest().statusCb('SUBSCRIBED');
            fail();
            expect(label().getAttribute('data-state')).toBe('loadError');
            expect(label().textContent).toBe(T().loadError.text);
            expect(T().loadError.text).toBe("Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again.");
            expect(label().children).toHaveLength(0);
            expect(label().className).toBe('status-bar mod-error');
            ok();
            expect(label().getAttribute('data-state')).toBe('connected');
            expect(label().textContent).toBe('Live');
        });

        test('signed out: the event does not un-hide the label', async () => {
            await boot(null);
            fail();
            expect(label().hidden).toBe(true);
            expect(label().getAttribute('data-state')).toBe('hidden');
        });

        test('precedence: catch-up failure beats loadError; a reconnecting channel shows reconnecting, then loadError once SUBSCRIBED', async () => {
            await boot();
            latest().statusCb('SUBSCRIBED');
            fail();
            latest().statusCb('CHANNEL_ERROR');
            expect(label().getAttribute('data-state')).toBe('reconnecting');
            await settle(1100);
            latest().statusCb('SUBSCRIBED');
            expect(label().getAttribute('data-state')).toBe('loadError');
            await settle(2000);

            window.refreshSalesLedger = jest.fn().mockResolvedValue({ ok: false, error: new Error('network') });
            document.dispatchEvent(new window.Event('visibilitychange'));
            await settle(15000);
            expect(label().getAttribute('data-state')).toBe('error');
        });

        test('the failure flag is cleared by sign-out', async () => {
            await boot();
            latest().statusCb('SUBSCRIBED');
            fail();
            client._session = null;
            await fireAuth('SIGNED_OUT', null);
            client._session = { access_token: TOKEN_A };
            await fireAuth('SIGNED_IN', { access_token: TOKEN_A });
            latest().statusCb('SUBSCRIBED');
            expect(label().getAttribute('data-state')).toBe('connected');
        });

        test('loadData (system-app-core.js) dispatches both events with fixed codes and returns { ok }', () => {
            const body = APP_CORE.slice(APP_CORE.indexOf('async function loadData('), APP_CORE.indexOf('function switchTab('));
            expect(body).toContain("'neogleamz:ledger-loaded'");
            expect(body).toContain("'neogleamz:ledger-load-failed'");
            expect(body).toMatch(/return \{ ok: true \}/);
            expect(body).toMatch(/return \{ ok: false \}/);
            const failDispatch = body.match(/neogleamz:ledger-load-failed'[^;]*;/)[0];
            expect(failDispatch).toContain("reason: 'load-data'");
            expect(failDispatch).not.toMatch(/err|message/);
        });
    });
});
