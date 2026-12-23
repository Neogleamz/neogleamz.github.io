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
});
