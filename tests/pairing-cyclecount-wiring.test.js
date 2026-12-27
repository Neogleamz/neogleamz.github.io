/**
 * @jest-environment jsdom
 *
 * fix/security-must-fix Batch 2 (S1) - cycle-count pairing wiring in STOCKPILEZ
 * (assets/js/inventory-module.js) and the phone scanner page (tools/remote-scanner.html).
 * Plan: docs/plans/fix-security-must-fix-pass2.md (Approach S1, design items 3 and 5).
 *
 * Each time the cycle-count modal opens, the Hub creates a fresh one-time pairing with
 * window.PairingEngine. The channel is named from the pairing id only, the QR is drawn locally,
 * the screen shows only the last 4 characters, the first phone to complete the handshake is
 * acknowledged with PAIRING_ACK and every other device gets PAIRING_REFUSED. Phone messages are
 * ignored unless the pairing is claimed, unexpired and the message carries the claiming device's
 * nonce. The channel is removed and the timers cleared on every way out of the modal.
 *
 * fix/hub-followups Batch 2 of 2 (docs/plans/fix-hub-followups-pass2.md): the Hub registers each
 * link with the server before it opens the channel or draws the QR code, opens it with the
 * server-checked option, removes it on every exit, and never falls back to an unchecked link.
 * startCcPairing is asynchronous (resolves true or false, never rejects).
 */
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

const ROOT = path.join(__dirname, '..');
const INVENTORY_SRC = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'inventory-module.js'), 'utf8');
const SCANNER_SRC = fs.readFileSync(path.join(ROOT, 'tools', 'remote-scanner.html'), 'utf8');
const INDEX_SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const NONCE_1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const NONCE_2 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const HEX32 = /^[0-9a-f]{32}$/;
const USER_ID = '11111111-2222-3333-4444-555555555555';

/** Returns the source of the cycle-count pairing block (bridge header up to the next section). */
function bridgeBlock() {
    const start = INVENTORY_SRC.indexOf('REMOTE MOBILE BARCODE SCANNER BRIDGE');
    const end = INVENTORY_SRC.indexOf('window._lastScannedBarcode');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return INVENTORY_SRC.slice(start, end);
}

// ------------------------------------------------------------------ fake Realtime client

const channels = [];
let joinStatus = 'SUBSCRIBED';   // the status the fake server reports when a channel subscribes
function makeChannel(name, opts) {
    const handlers = {};
    const ch = {
        name,
        opts,
        handlers,
        removed: false,
        statusCb: null,
        on: jest.fn((type, filter, cb) => {
            handlers[filter.event] = cb;
            return ch;
        }),
        send: jest.fn(() => Promise.resolve('ok')),
        subscribe: jest.fn((cb) => {
            ch.statusCb = cb;
            if (typeof cb === 'function') cb(joinStatus);
            return ch;
        }),
        emit(event, payload) {
            const h = handlers[event];
            if (!h) return undefined;
            return h({ event, payload, type: 'broadcast' });
        },
        sentEvents() { return ch.send.mock.calls.map((c) => c[0]); }
    };
    channels.push(ch);
    return ch;
}

async function flush() {
    for (let i = 0; i < 40; i++) await Promise.resolve();
}

function currentChannel() {
    return channels[channels.length - 1];
}

// ------------------------------------------------------------------ fake link table
// linkCalls records ['insert', row] / ['delete', topic] / ['clear-old', cutoff] in call order.
const linkCalls = [];
let insertResult = () => Promise.resolve({ error: null });
function linkTable() {
    return {
        insert: jest.fn((row) => { linkCalls.push(['insert', row]); return insertResult(row); }),
        delete: jest.fn(() => ({
            lt: jest.fn((col, v) => { linkCalls.push(['clear-old', v]); return Promise.resolve({ error: null }); }),
            eq: jest.fn((col, v) => { linkCalls.push(['delete', v]); return Promise.resolve({ error: null }); })
        }))
    };
}
const inserted = () => linkCalls.filter((c) => c[0] === 'insert').map((c) => c[1]);
const deleted = () => linkCalls.filter((c) => c[0] === 'delete').map((c) => c[1]);

/** A promise with its resolve function, for holding a registration open. */
function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const SECURE_LINK_ERROR = 'Could not start a secure link. Reload the Hub and try again.';
const PRIVATE_OPTS = { config: { private: true } };

beforeAll(() => {
    document.body.innerHTML = [
        '<div id="stockzAuditModal" style="display:none"></div>',
        '<span id="stockzAuditScannerStatusIndicator"></span>',
        '<div id="stockzAuditMobileQRContainer"><img id="stockzAuditMobileQRCodeImg"></div>',
        '<div id="stockzAuditMobilePreviewContainer" style="display:none"><img id="stockzAuditMobilePreviewScreen"></div>',
        '<div id="stockzAuditPhoneOnlyPlaceholder"></div>',
        '<span id="stockzAuditMobileSyncStatus">Awaiting guest connection on Wi-Fi...</span>',
        '<div id="stockzAuditMobileSessionDetails">Session Token: Loading...</div>',
        '<input id="pcLocalIPInput_audit" value="">',
        '<select id="stockzAuditItemSelect"><option value="">--</option><option value="RAW-BEARING">Bearing</option></select>',
        '<textarea id="stockzAuditNotesInput"></textarea>'
    ].join('');

    let mockStorage = {};
    window.localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(mockStorage, k) ? mockStorage[k] : null),
        setItem: (k, v) => { mockStorage[k] = String(v); },
        removeItem: (k) => { delete mockStorage[k]; },
        clear: () => { mockStorage = {}; }
    };
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') {
        Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    }

    window.currentUser = { id: USER_ID, email: 'owner@example.com' };
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.QRCode = { toDataURL: jest.fn(() => Promise.resolve('data:image/png;base64,QUJD')) };
    window.supabaseClient = {
        channel: jest.fn((name, opts) => { rewriteLikeLibrary(opts); return makeChannel(name, opts); }),
        removeChannel: jest.fn((ch) => { ch.removed = true; return Promise.resolve('ok'); }),
        from: jest.fn(() => linkTable())
    };

    require('../assets/js/pairing-engine.js');
    require('../assets/js/neogleamz-engine.js');
    require('../assets/js/inventory-module.js');
});

beforeEach(async () => {
    jest.useRealTimers();
    if (typeof window.stopCcPairing === 'function') window.stopCcPairing();
    await flush();
    channels.length = 0;
    linkCalls.length = 0;
    joinStatus = 'SUBSCRIBED';
    insertResult = () => Promise.resolve({ error: null });
    window.supabaseClient.channel.mockClear();
    window.supabaseClient.removeChannel.mockClear();
    window.QRCode.toDataURL.mockClear();
    window.localStorage.clear();
    document.getElementById('stockzAuditModal').style.display = 'flex';
    window.onScanSuccess = jest.fn();
    window.selectStockzAuditItem = jest.fn();
    window.updateCcMngrStock = jest.fn();
    window.submitStockzAudit = jest.fn(() => Promise.resolve());
});

afterEach(() => {
    jest.useRealTimers();
});

describe('cycle-count pairing: start', () => {
    test('exposes start/stop helpers', () => {
        expect(typeof window.startCcPairing).toBe('function');
        expect(typeof window.stopCcPairing).toBe('function');
    });

    test('opens a channel named only from a fresh 32-hex pairing id (no account data)', async () => {
        await expect(window.startCcPairing()).resolves.toBe(true);
        await flush();
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
        const name = window.supabaseClient.channel.mock.calls[0][0];
        const m = /^neogleamz-cc-sync-([0-9a-f]+)$/.exec(name);
        expect(m).not.toBeNull();
        expect(m[1]).toMatch(HEX32);
        expect(name).not.toContain(USER_ID);
        expect(name).not.toContain('guest');
    });

    test('opens server-checked link: registered first, then opened with the checked option', async () => {
        await window.startCcPairing();
        const name = window.supabaseClient.channel.mock.calls[0][0];
        expect(window.supabaseClient.channel.mock.calls[0][1]).toEqual(PRIVATE_OPTS);
        expect(window.supabaseClient.channel.mock.calls[0][1]).not.toBe(window.PairingEngine.LINK_CHANNEL_OPTIONS);
        expect(Object.isFrozen(window.supabaseClient.channel.mock.calls[0][1])).toBe(false);
        // the link row carries the name only; the server decides owner and expiry
        expect(inserted()).toEqual([{ topic: name }]);
    });

    test('a new pairing id each time', async () => {
        await window.startCcPairing();
        const first = window.supabaseClient.channel.mock.calls[0][0];
        await window.startCcPairing();
        const second = window.supabaseClient.channel.mock.calls[1][0];
        expect(first).not.toBe(second);
        expect(channels[0].removed).toBe(true);
    });

    test('shows the loading text while the link is registered, with no QR code yet', async () => {
        const hold = deferred();
        insertResult = () => hold.promise;
        const img = document.getElementById('stockzAuditMobileQRCodeImg');
        img.setAttribute('src', 'data:image/png;base64,T0xE');
        const started = window.startCcPairing();
        await flush();
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe('Generating one-time QR code...');
        expect(img.getAttribute('src')).toBeNull();
        expect(window.supabaseClient.channel).not.toHaveBeenCalled();
        expect(window.QRCode.toDataURL).not.toHaveBeenCalled();
        hold.resolve({ error: null });
        await expect(started).resolves.toBe(true);
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['a refused registration', () => Promise.resolve({ error: { message: 'denied' } })],
        ['a failed request', () => Promise.reject(new Error('offline'))]
    ])('shows secure-link error and draws no QR when registration fails (%s)', async (_label, result) => {
        insertResult = result;
        await expect(window.startCcPairing()).resolves.toBe(false);
        await flush();
        expect(window.supabaseClient.channel).not.toHaveBeenCalled();
        expect(window.QRCode.toDataURL).not.toHaveBeenCalled();
        expect(document.getElementById('stockzAuditMobileQRCodeImg').getAttribute('src')).toBeNull();
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe(SECURE_LINK_ERROR);
        expect(document.getElementById('stockzAuditMobileSessionDetails').textContent).toBe('');
    });

    test.each([['CHANNEL_ERROR'], ['TIMED_OUT']])('a refused secure join (%s) stops the pairing and shows the secure-link error', async (status) => {
        joinStatus = status;
        await expect(window.startCcPairing()).resolves.toBe(false);
        await flush();
        const ch = currentChannel();
        expect(ch.removed).toBe(true);
        expect(window.QRCode.toDataURL).not.toHaveBeenCalled();
        expect(document.getElementById('stockzAuditMobileQRCodeImg').getAttribute('src')).toBeNull();
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe(SECURE_LINK_ERROR);
        expect(deleted()).toEqual([ch.name]);
        // nothing reopens it, and no unchecked channel is ever tried
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        expect(ch.send).not.toHaveBeenCalled();
    });

    test('a secure join refused while the QR code is being drawn leaves no QR code', async () => {
        let finishDraw;
        window.QRCode.toDataURL.mockImplementationOnce(() => new Promise((r) => { finishDraw = r; }));
        let refuse;
        window.supabaseClient.channel.mockImplementationOnce((name, opts) => {
            const c = makeChannel(name, opts);
            c.subscribe = jest.fn((cb) => { refuse = () => cb('CHANNEL_ERROR'); return c; });
            return c;
        });
        await expect(window.startCcPairing()).resolves.toBe(true);
        refuse();
        finishDraw('data:image/png;base64,QUJD');
        await flush();
        expect(currentChannel().removed).toBe(true);
        expect(document.getElementById('stockzAuditMobileQRCodeImg').getAttribute('src')).toBeNull();
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe(SECURE_LINK_ERROR);
    });

    test('a join problem after the first success keeps the pairing (the client rejoins by itself)', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.statusCb('CHANNEL_ERROR');
        ch.statusCb('TIMED_OUT');
        await flush();
        expect(ch.removed).toBe(false);
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        await flush();
        expect(ch.sentEvents().some((m) => m.event === 'PAIRING_ACK')).toBe(true);
    });

    test('no stale channel after stop during registration', async () => {
        const hold = deferred();
        insertResult = () => hold.promise;
        const started = window.startCcPairing();
        await flush();
        const topic = inserted()[0].topic;
        await window.closeStockzAuditModal();
        const removedBefore = deleted().filter((t) => t === topic).length;
        hold.resolve({ error: null });
        await expect(started).resolves.toBe(false);
        await flush();
        expect(window.supabaseClient.channel).not.toHaveBeenCalled();
        expect(window.QRCode.toDataURL).not.toHaveBeenCalled();
        // the row stored after Close is removed again once the registration finishes
        expect(deleted().filter((t) => t === topic).length).toBe(removedBefore + 1);
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).not.toBe(SECURE_LINK_ERROR);
    });

    test('a restart during registration opens only the newest link', async () => {
        const hold = deferred();
        insertResult = () => hold.promise;
        const first = window.startCcPairing();
        await flush();
        const firstTopic = inserted()[0].topic;
        insertResult = () => Promise.resolve({ error: null });
        await expect(window.startCcPairing()).resolves.toBe(true);
        const removedBefore = deleted().filter((t) => t === firstTopic).length;
        hold.resolve({ error: null });
        await expect(first).resolves.toBe(false);
        await flush();
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
        expect(window.supabaseClient.channel.mock.calls[0][0]).not.toBe(firstTopic);
        expect(deleted().filter((t) => t === firstTopic).length).toBe(removedBefore + 1);
        expect(deleted()).not.toContain(currentChannel().name);
        expect(currentChannel().removed).toBe(false);
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe('Waiting for phone to scan...');
    });

    test('opening the already-open modal while the link registers does not start a second link', async () => {
        const hold = deferred();
        insertResult = () => hold.promise;
        document.getElementById('stockzAuditModal').style.display = 'none';
        window.openStockzAuditModal('', 'audit');
        await flush();
        window.openStockzAuditModal('', 'audit');
        await flush();
        expect(inserted()).toHaveLength(1);
        hold.resolve({ error: null });
        await flush();
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
        expect(window.supabaseClient.channel.mock.calls[0][0]).toBe(inserted()[0].topic);
    });

    test('draws the QR locally with the id in the fragment only, and shows only the last 4 characters', async () => {
        await window.startCcPairing();
        await flush();
        const id = currentChannel().name.replace('neogleamz-cc-sync-', '');
        expect(window.QRCode.toDataURL).toHaveBeenCalledTimes(1);
        const url = window.QRCode.toDataURL.mock.calls[0][0];
        expect(url.endsWith('/tools/remote-scanner.html#' + id)).toBe(true);
        expect(url.split('#')[0]).not.toContain(id);
        expect(url).not.toMatch(/session=/);
        expect(document.getElementById('stockzAuditMobileQRCodeImg').getAttribute('src')).toBe('data:image/png;base64,QUJD');
        const details = document.getElementById('stockzAuditMobileSessionDetails').textContent;
        expect(details).toBe('Pairing code ends …' + id.slice(-4));
        expect(details).not.toContain(id);
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe('Waiting for phone to scan...');
    });

    test('fails closed with a visible error when no secure random source exists', async () => {
        const saved = Object.getOwnPropertyDescriptor(window, 'crypto');
        Object.defineProperty(window, 'crypto', { value: undefined, configurable: true });
        try {
            await expect(window.startCcPairing()).resolves.toBe(false);
        } finally {
            Object.defineProperty(window, 'crypto', saved);
        }
        expect(window.supabaseClient.channel).not.toHaveBeenCalled();
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent)
            .toBe('Could not create a secure pairing code. Reload the Hub and try again.');
    });

    test('fails closed with a visible error when the QR library is missing', async () => {
        const savedQr = window.QRCode;
        window.QRCode = undefined;
        try {
            await window.startCcPairing();
            await flush();
        } finally {
            window.QRCode = savedQr;
        }
        expect(document.getElementById('stockzAuditMobileQRCodeImg').getAttribute('src')).toBeNull();
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent)
            .toBe('Could not create a secure pairing code. Reload the Hub and try again.');
    });
});

describe('cycle-count pairing: handshake', () => {
    test('the first device gets PAIRING_ACK; no session or token is ever sent', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1, timestamp: 1 });
        await flush();
        const ack = ch.sentEvents().find((m) => m.event === 'PAIRING_ACK');
        expect(ack).toBeDefined();
        expect(ack.payload).toEqual({ deviceNonce: NONCE_1 });
        const everything = JSON.stringify(ch.sentEvents());
        expect(everything).not.toMatch(/token|access_|refresh|SESSION_TRANSFER/i);
        expect(document.getElementById('stockzAuditMobileSyncStatus').textContent).toBe('Phone Linked');
    });

    test('a second device is refused with a reason; the first device can re-claim', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_2 });
        await flush();
        const refused = ch.sentEvents().find((m) => m.event === 'PAIRING_REFUSED');
        expect(refused).toBeDefined();
        expect(refused.payload).toEqual({ deviceNonce: NONCE_2, reason: 'claimed_by_other' });
        ch.send.mockClear();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        await flush();
        expect(ch.sentEvents().some((m) => m.event === 'PAIRING_ACK' && m.payload.deviceNonce === NONCE_1)).toBe(true);
    });

    test('a handshake without a valid nonce gets no reply', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { timestamp: 1 });
        ch.emit('MOBILE_CONNECT', { deviceNonce: 'not-a-nonce' });
        ch.emit('MOBILE_CONNECT', undefined);
        await flush();
        expect(ch.send).not.toHaveBeenCalled();
    });
});

describe('cycle-count pairing: one guard on every phone message', () => {
    const GUARDED = [
        ['REMOTE_BARCODE_SCAN', { barcode: 'RAW-BEARING' }, () => window.onScanSuccess],
        ['MOBILE_ITEM_SELECTED', { value: 'RAW-BEARING' }, () => window.selectStockzAuditItem],
        ['MOBILE_SAVE_COUNT', { value: 'RAW-BEARING', qty: 3 }, () => window.submitStockzAudit]
    ];

    test.each(GUARDED)('%s is ignored before the claim, without a nonce, with another nonce', async (event, payload, spy) => {
        await window.startCcPairing();
        const ch = currentChannel();
        window.currentAuditItemKey = 'RAW-BEARING';
        ch.emit(event, Object.assign({ deviceNonce: NONCE_1 }, payload));
        await flush();
        expect(spy()).not.toHaveBeenCalled();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit(event, Object.assign({}, payload));
        ch.emit(event, Object.assign({ deviceNonce: NONCE_2 }, payload));
        await flush();
        expect(spy()).not.toHaveBeenCalled();
        ch.emit(event, Object.assign({ deviceNonce: NONCE_1 }, payload));
        await flush();
        expect(spy()).toHaveBeenCalledTimes(1);
    });

    test('planning, preview and frame messages are guarded too; frames must be image data URLs', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        const screen = document.getElementById('stockzAuditMobilePreviewScreen');
        screen.removeAttribute('src');
        ch.emit('REMOTE_FRAME_STREAM', { deviceNonce: NONCE_1, frame: 'data:image/jpeg;base64,QUJD' });
        expect(screen.getAttribute('src')).toBeNull();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit('REMOTE_FRAME_STREAM', { deviceNonce: NONCE_1, frame: 'https://example.com/x.jpg' });
        expect(screen.getAttribute('src')).toBeNull();
        ch.emit('REMOTE_FRAME_STREAM', { deviceNonce: NONCE_1, frame: 'data:image/jpeg;base64,QUJD' });
        expect(screen.getAttribute('src')).toBe('data:image/jpeg;base64,QUJD');
        for (const ev of ['MOBILE_PLANNING_UPDATE', 'MOBILE_PREVIEW_MODE_CHANGED', 'MOBILE_DISCARD_AND_BACK']) {
            expect(typeof ch.handlers[ev]).toBe('function');
        }
    });

    test('every phone-originated handler calls the guard first (source check)', () => {
        const block = bridgeBlock();
        const events = ['REMOTE_FRAME_STREAM', 'MOBILE_PREVIEW_MODE_CHANGED', 'REMOTE_BARCODE_SCAN',
            'MOBILE_DISCARD_AND_BACK', 'MOBILE_ITEM_SELECTED', 'MOBILE_PLANNING_UPDATE', 'MOBILE_SAVE_COUNT'];
        for (const ev of events) {
            const re = new RegExp("event: '" + ev + "' \\}, (?:async )?\\(envelope\\) => \\{\\s*if \\(!ccIsFromPairedPhone\\(pairingId, envelope\\)\\) return;");
            expect(block).toMatch(re);
        }
    });

    test.each([
        ['negative', -1],
        ['above the cap', 1000001],
        ['not a number', 'abc'],
        ['exponent text', '1e3'],
        ['infinite', Infinity],
        ['a boolean', true],
        ['missing', undefined]
    ])('bounds remote save-count input: ignores a quantity that is %s', async (_label, qty) => {
        await window.startCcPairing();
        const ch = currentChannel();
        window.currentAuditItemKey = 'RAW-BEARING';
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        await ch.emit('MOBILE_SAVE_COUNT', { deviceNonce: NONCE_1, value: 'RAW-BEARING', qty });
        await flush();
        expect(window.submitStockzAudit).not.toHaveBeenCalled();
    });

    test('bounds remote save-count input: zero and the cap are accepted; long notes are cut', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        window.currentAuditItemKey = 'RAW-BEARING';
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        const notes = document.getElementById('stockzAuditNotesInput');
        await ch.emit('MOBILE_SAVE_COUNT', { deviceNonce: NONCE_1, value: 'RAW-BEARING', qty: 0, notes: 'n'.repeat(600) });
        await flush();
        expect(window.submitStockzAudit).toHaveBeenCalledTimes(1);
        expect(notes.value).toHaveLength(window.PairingEngine.AUDIT_NOTES_MAX);
        await ch.emit('MOBILE_SAVE_COUNT', { deviceNonce: NONCE_1, value: 'RAW-BEARING', qty: '1000000', notes: 'ok' });
        await flush();
        expect(window.submitStockzAudit).toHaveBeenCalledTimes(2);
        expect(notes.value).toBe('ok');
    });

    test.each([['NOT-IN-LIST'], ['constructor'], ['__proto__'], ['toString'], [42]])('refuses unknown item keys: %p', async (key) => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit('MOBILE_ITEM_SELECTED', { deviceNonce: NONCE_1, value: key });
        window.currentAuditItemKey = key;
        await ch.emit('MOBILE_SAVE_COUNT', { deviceNonce: NONCE_1, value: key, qty: 3 });
        await flush();
        expect(window.selectStockzAuditItem).not.toHaveBeenCalled();
        expect(window.submitStockzAudit).not.toHaveBeenCalled();
        window.currentAuditItemKey = null;
    });

    test('an item selection for a listed key (or the blank choice) is passed on', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit('MOBILE_ITEM_SELECTED', { deviceNonce: NONCE_1, value: 'RAW-BEARING' });
        ch.emit('MOBILE_ITEM_SELECTED', { deviceNonce: NONCE_1, value: '' });
        expect(window.selectStockzAuditItem.mock.calls).toEqual([['RAW-BEARING'], ['']]);
    });

    test('messages to the claimed pairing are ignored once it has expired', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        const PE = window.PairingEngine;
        jest.setSystemTime(Date.now() + PE.CLAIMED_MAX_MS);
        ch.emit('REMOTE_BARCODE_SCAN', { deviceNonce: NONCE_1, barcode: 'X' });
        expect(window.onScanSuccess).not.toHaveBeenCalled();
    });
});

describe('cycle-count pairing: every exit removes the channel and clears timers', () => {
    test('the modal Close removes the channel; later messages are ignored', async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        await window.closeStockzAuditModal();
        await flush();
        expect(window.supabaseClient.removeChannel).toHaveBeenCalledWith(ch);
        expect(ch.sentEvents().some((m) => m.event === 'PC_DISCARD_AND_BACK')).toBe(true);
        ch.emit('REMOTE_BARCODE_SCAN', { deviceNonce: NONCE_1, barcode: 'X' });
        expect(window.onScanSuccess).not.toHaveBeenCalled();
        expect(document.getElementById('stockzAuditModal').style.display).toBe('none');
    });

    test("the phone's Discard closes the modal and removes the channel", async () => {
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit('MOBILE_DISCARD_AND_BACK', { deviceNonce: NONCE_1 });
        await flush();
        expect(window.supabaseClient.removeChannel).toHaveBeenCalledWith(ch);
        expect(document.getElementById('stockzAuditModal').style.display).toBe('none');
    });

    test('removes the link on Close, renewal and phone Discard', async () => {
        // Close
        await window.startCcPairing();
        const closed = currentChannel().name;
        await window.closeStockzAuditModal();
        await flush();
        expect(deleted()).toEqual([closed]);

        // phone Discard
        document.getElementById('stockzAuditModal').style.display = 'flex';
        await window.startCcPairing();
        const discarded = currentChannel();
        discarded.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        discarded.emit('MOBILE_DISCARD_AND_BACK', { deviceNonce: NONCE_1 });
        await flush();
        expect(deleted()).toEqual([closed, discarded.name]);

        // renewal of an unclaimed link
        document.getElementById('stockzAuditModal').style.display = 'flex';
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        await window.startCcPairing();
        const renewed = currentChannel().name;
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS + 100);
        await flush();
        expect(currentChannel().name).not.toBe(renewed);
        expect(deleted()).toEqual([closed, discarded.name, renewed]);
        expect(inserted().map((r) => r.topic)).toEqual([closed, discarded.name, renewed, currentChannel().name]);
    });

    test('no timer survives Close (no new pairing appears later)', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        await window.startCcPairing();
        await window.closeStockzAuditModal();
        const count = window.supabaseClient.channel.mock.calls.length;
        jest.advanceTimersByTime(window.PairingEngine.CLAIMED_MAX_MS + window.PairingEngine.UNCLAIMED_TTL_MS);
        expect(window.supabaseClient.channel.mock.calls.length).toBe(count);
    });
});

describe('cycle-count pairing: renewal and IP override', () => {
    test('an unclaimed pairing is replaced after 10 minutes and the QR is redrawn', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        await window.startCcPairing();
        await flush();
        const first = currentChannel();
        expect(window.QRCode.toDataURL).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS + 100);
        await flush();
        expect(first.removed).toBe(true);
        const second = currentChannel();
        expect(second).not.toBe(first);
        expect(second.name).not.toBe(first.name);
        expect(window.QRCode.toDataURL).toHaveBeenCalledTimes(2);
        expect(window.QRCode.toDataURL.mock.calls[1][0]).toContain('#' + second.name.replace('neogleamz-cc-sync-', ''));
    });

    test('a claimed pairing is not replaced at 10 minutes', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        await window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS + 100);
        await flush();
        expect(currentChannel()).toBe(ch);
        expect(ch.removed).toBe(false);
    });

    test('"Update" on the IP override redraws the QR for the same pairing', async () => {
        await window.startCcPairing();
        await flush();
        const ch = currentChannel();
        const id = ch.name.replace('neogleamz-cc-sync-', '');
        document.getElementById('pcLocalIPInput_audit').value = '192.168.1.50';
        window.updateLocalIPQRCode_audit();
        await flush();
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
        expect(window.QRCode.toDataURL).toHaveBeenCalledTimes(2);
        const url = window.QRCode.toDataURL.mock.calls[1][0];
        expect(url).toContain('192.168.1.50');
        expect(url.endsWith('#' + id)).toBe(true);
    });
});

describe('source checks: inventory-module.js', () => {
    test('no pairing id built from account data, no Math.random in the pairing block', () => {
        const block = bridgeBlock();
        expect(block).not.toMatch(/currentUser/);
        expect(block).not.toMatch(/Math\.random/);
        expect(block).toMatch(/generatePairingId\(window\.crypto\)/);
        expect(block).toMatch(/channel\(PE\.linkTopic\('cc', pairingId\), PE\.linkChannelOptions\(\)\)/);
        expect(block).not.toMatch(/`neogleamz-cc-sync-\$\{/);
    });

    test('pins fail-closed link start: registration is awaited before the channel opens', () => {
        const start = INVENTORY_SRC.indexOf('window.startCcPairing = async function');
        expect(start).toBeGreaterThan(-1);
        const body = INVENTORY_SRC.slice(start, INVENTORY_SRC.indexOf('\n};', start));
        const reg = body.indexOf('await PE.registerLink(supabaseClient, topic)');
        const open = body.indexOf('ccOpenPairingChannel(');
        expect(reg).toBeGreaterThan(-1);
        expect(open).toBeGreaterThan(reg);
        expect(body).not.toMatch(/\.channel\(/);
    });

    test('no third-party QR host and no session or token transfer anywhere in the module', () => {
        expect(INVENTORY_SRC).not.toMatch(/qrserver/i);
        expect(INVENTORY_SRC).not.toMatch(/SESSION_TRANSFER/);
        expect(INVENTORY_SRC).not.toMatch(/access_token|refresh_token|accessToken|refreshToken/);
        expect(INVENTORY_SRC).not.toMatch(/auth\.getSession|auth\.session/);
        expect(INVENTORY_SRC).not.toMatch(/ccSessionId|session=/);
    });

    test('the modal Close stops the pairing', () => {
        const start = INVENTORY_SRC.indexOf('window.closeStockzAuditModal = ');
        const body = INVENTORY_SRC.slice(start, INVENTORY_SRC.indexOf('};', start));
        expect(body).toMatch(/stopCycleCount|stopCcPairing/);
    });
});

describe('source checks: tools/remote-scanner.html', () => {
    test('loads the pairing engine before the inline script', () => {
        const engineTag = SCANNER_SRC.indexOf('<script src="../assets/js/pairing-engine.js"></script>');
        const inline = SCANNER_SRC.indexOf('<script>');
        expect(engineTag).toBeGreaterThan(-1);
        expect(engineTag).toBeLessThan(inline);
    });

    test('reads the pairing id from the fragment, keeps a per-tab nonce, and never sets a session', () => {
        expect(SCANNER_SRC).toMatch(/(PairingEngine|PE)\.parsePairingIdFromHash\(window\.location\.hash\)/);
        expect(SCANNER_SRC).toMatch(/payload\.deviceNonce !== deviceNonce/);
        expect(SCANNER_SRC).not.toMatch(/LAUNCH_MOBILE_SCANNER/);
        expect(SCANNER_SRC).toMatch(/sessionStorage/);
        expect(SCANNER_SRC).toMatch(/generateDeviceNonce\(window\.crypto\)/);
        expect(SCANNER_SRC).not.toMatch(/setSession/);
        expect(SCANNER_SRC).not.toMatch(/SESSION_TRANSFER|accessToken|refreshToken/);
        expect(SCANNER_SRC).not.toMatch(/params\.get\('session'\)/);
        expect(SCANNER_SRC).toMatch(/PAIRING_ACK/);
        expect(SCANNER_SRC).toMatch(/PAIRING_REFUSED/);
    });

    test('opens server-checked link: the page builds the link name with the engine and the checked option', () => {
        expect(SCANNER_SRC).toMatch(/PE\.linkTopic\('cc', pairingId\)/);
        expect(SCANNER_SRC).toMatch(/PE\.isValidLinkTopic\(channelName\)/);
        expect(SCANNER_SRC).toMatch(/supabaseClient\.channel\(channelName, PE\.linkChannelOptions\(\)\)/);
        expect(SCANNER_SRC).not.toMatch(/\.channel\(channelName\)/);
    });

    /**
     * Runs the page's inline script (wrapped in a function so each load is isolated) against the
     * page's own markup and a fake Realtime client, inside this test window.
     */
    function loadScannerPage(hash, storedNonce, pageJoinStatus) {
        const w = window;
        let host = document.getElementById('scannerPageHost');
        if (!host) {
            host = document.createElement('div');
            host.id = 'scannerPageHost';
            document.body.appendChild(host);
        }
        const bodyStart = SCANNER_SRC.indexOf('>', SCANNER_SRC.indexOf('<body')) + 1;
        const inlineStart = SCANNER_SRC.lastIndexOf('<script>');
        host.innerHTML = SCANNER_SRC.slice(bodyStart, inlineStart);
        window.location.hash = hash;
        window.sessionStorage.clear();
        if (storedNonce) window.sessionStorage.setItem('sk8lytz_cc_scanner_device_nonce', storedNonce);
        navigator.vibrate = () => true;

        const pageChannels = [];
        const client = {
            channel: jest.fn((name, opts) => {
                rewriteLikeLibrary(opts);
                const handlers = {};
                const rawSend = jest.fn(() => Promise.resolve('ok'));
                const ch = {
                    name,
                    opts,
                    handlers,
                    rawSend,
                    send: rawSend,
                    on(type, filter, cb) { handlers[filter.event] = cb; return ch; },
                    subscribe(cb) { cb(pageJoinStatus || 'SUBSCRIBED'); return ch; },
                    emit(event, payload) { if (handlers[event]) handlers[event]({ event, payload }); }
                };
                pageChannels.push(ch);
                return ch;
            }),
            removeChannel: jest.fn(),
            auth: { setSession: jest.fn() }
        };

        const saved = {
            supabase: window.supabase,
            safeHTML: window.safeHTML,
            setInterval: window.setInterval,
            clearInterval: window.clearInterval,
            addEventListener: window.addEventListener
        };
        const intervals = [];
        const ready = [];
        window.supabase = { createClient: jest.fn(() => client) };
        window.Html5Qrcode = function () { return { start: jest.fn(() => Promise.resolve()), stop: jest.fn(), clear: jest.fn() }; };
        window.setInterval = (fn) => { intervals.push(fn); return intervals.length; };
        window.clearInterval = () => {};
        window.addEventListener = (type, fn, opts) => {
            if (type === 'DOMContentLoaded') ready.push(fn);
            else saved.addEventListener.call(window, type, fn, opts);
        };
        try {
            const inline = SCANNER_SRC.slice(inlineStart + '<script>'.length, SCANNER_SRC.indexOf('</script>', inlineStart));
            new Function(inline)();
            ready.forEach((fn) => fn());
        } finally {
            window.addEventListener = saved.addEventListener;
            window.setInterval = saved.setInterval;
            window.clearInterval = saved.clearInterval;
            window.safeHTML = saved.safeHTML;
            window.supabase = saved.supabase;
        }
        return { w, client, pageChannels, intervals };
    }

    const PAGE_ID = '0123456789abcdef0123456789abcdef';

    test('page: a bad or missing fragment stops before any channel is opened', () => {
        const { w, client } = loadScannerPage('#not-an-id');
        expect(client.channel).not.toHaveBeenCalled();
        expect(w.document.getElementById('statusText').innerText).toBe('Pairing Code Missing');
    });

    test('page: joins the channel named from the fragment id and pings with its device nonce', () => {
        const { w, pageChannels, intervals } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        expect(pageChannels).toHaveLength(1);
        expect(pageChannels[0].name).toBe('neogleamz-cc-sync-' + PAGE_ID);
        expect(pageChannels[0].opts).toEqual(PRIVATE_OPTS);
        intervals[0]();
        const ping = pageChannels[0].rawSend.mock.calls[0][0];
        expect(ping.event).toBe('MOBILE_CONNECT');
        expect(ping.payload.deviceNonce).toBe(NONCE_1);
        expect(w.sessionStorage.getItem('sk8lytz_cc_scanner_device_nonce')).toBe(NONCE_1);
    });

    test.each([['CHANNEL_ERROR'], ['TIMED_OUT']])('page: a refused secure join (%s) shows the secure-link message and sends nothing', (status) => {
        const { w, client, pageChannels, intervals } = loadScannerPage('#' + PAGE_ID, NONCE_1, status);
        const ch = pageChannels[0];
        expect(w.document.getElementById('statusText').innerText).toBe('Could not join the secure link');
        expect(w.document.getElementById('statusSubtext').innerText).toBe('Scan the new QR code on your PC.');
        expect(intervals).toHaveLength(0);
        expect(ch.rawSend).not.toHaveBeenCalled();
        expect(client.removeChannel).toHaveBeenCalledWith(ch);
        expect(client.channel).toHaveBeenCalledTimes(1);
        // a late acknowledgement cannot revive it
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        expect(w.document.getElementById('statusText').innerText).toBe('Could not join the secure link');
    });

    test('page: creates and keeps a fresh nonce when none is stored', () => {
        const { w, pageChannels, intervals } = loadScannerPage('#' + PAGE_ID);
        const stored = w.sessionStorage.getItem('sk8lytz_cc_scanner_device_nonce');
        expect(stored).toMatch(HEX32);
        intervals[0]();
        expect(pageChannels[0].rawSend.mock.calls[0][0].payload.deviceNonce).toBe(stored);
    });

    test('page: PAIRING_ACK for another device is ignored; for this device it starts the cockpit', () => {
        const { w, pageChannels, client } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        const ch = pageChannels[0];
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_2 });
        expect(w.document.getElementById('statusText').innerText).toBe('Securing handshake...');
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        expect(w.document.getElementById('statusText').innerText).toBe('Bridge Connected ✓');
        expect(client.auth.setSession).not.toHaveBeenCalled();
    });

    test('page: every later message carries the device nonce', () => {
        const { pageChannels } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        const ch = pageChannels[0];
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        ch.rawSend.mockClear();
        ch.send({ type: 'broadcast', event: 'REMOTE_BARCODE_SCAN', payload: { barcode: 'X' } });
        ch.send({ type: 'broadcast', event: 'MOBILE_DISCARD_AND_BACK' });
        expect(ch.send).not.toBe(ch.rawSend);
        expect(ch.rawSend.mock.calls[0][0]).toEqual({ type: 'broadcast', event: 'REMOTE_BARCODE_SCAN', payload: { barcode: 'X', deviceNonce: NONCE_1 } });
        expect(ch.rawSend.mock.calls[1][0].payload).toEqual({ deviceNonce: NONCE_1 });
    });

    test('page: PAIRING_REFUSED for this device shows the reason and leaves the channel', () => {
        const { w, pageChannels, client } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        const ch = pageChannels[0];
        ch.emit('PAIRING_REFUSED', { deviceNonce: NONCE_2, reason: 'expired' });
        expect(client.removeChannel).not.toHaveBeenCalled();
        ch.emit('PAIRING_REFUSED', { deviceNonce: NONCE_1, reason: 'claimed_by_other' });
        expect(w.document.getElementById('statusText').innerText).toBe('Pairing code already used or expired');
        expect(w.document.getElementById('statusSubtext').innerText).toBe('Another device is already linked. Scan the new QR code on your PC.');
        expect(client.removeChannel).toHaveBeenCalledWith(ch);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        expect(w.document.getElementById('statusText').innerText).toBe('Pairing code already used or expired');
    });

    test('library tags are pinned to the Hub versions with integrity and crossorigin', () => {
        const supa = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.110\.0" integrity="sha384-DjOvX\/sJLsmbMrw4wTvf6l3kiGBjdxyOO6X2MTFwOOXGkjN\/mE08BoDzrpaaIjil" crossorigin="anonymous"><\/script>/;
        expect(SCANNER_SRC).toMatch(supa);
        expect(INDEX_SRC).toMatch(supa);
        const html5 = '<script src="https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js" integrity="sha384-c9d8RFSL+u3exBOJ4Yp3HUJXS4znl9f+z66d1y54ig+ea249SpqR+w1wyvXz/lk+" crossorigin="anonymous"></script>';
        expect(SCANNER_SRC).toContain(html5);
        expect(INDEX_SRC).toContain(html5);
        expect(SCANNER_SRC).not.toMatch(/supabase-js@2"/);
    });
});

/** Mirrors the client library, which replaces `config` on the options object it is given (throws on a frozen object). */
function rewriteLikeLibrary(opts) {
    if (opts && !Reflect.set(opts, 'config', Object.assign({}, opts.config))) {
        throw new TypeError("Cannot assign to read only property 'config' of object");
    }
}
