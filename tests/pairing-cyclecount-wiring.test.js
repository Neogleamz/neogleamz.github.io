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
function makeChannel(name) {
    const handlers = {};
    const ch = {
        name,
        handlers,
        removed: false,
        on: jest.fn((type, filter, cb) => {
            handlers[filter.event] = cb;
            return ch;
        }),
        send: jest.fn(() => Promise.resolve('ok')),
        subscribe: jest.fn((cb) => { if (typeof cb === 'function') cb('SUBSCRIBED'); return ch; }),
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
    for (let i = 0; i < 10; i++) await Promise.resolve();
}

function currentChannel() {
    return channels[channels.length - 1];
}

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
        '<select id="stockzAuditItemSelect"><option value="">--</option><option value="RAW-BEARING">Bearing</option></select>'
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
        channel: jest.fn((name) => makeChannel(name)),
        removeChannel: jest.fn((ch) => { ch.removed = true; return Promise.resolve('ok'); })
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
        expect(window.startCcPairing()).toBe(true);
        await flush();
        expect(window.supabaseClient.channel).toHaveBeenCalledTimes(1);
        const name = window.supabaseClient.channel.mock.calls[0][0];
        const m = /^neogleamz-cc-sync-([0-9a-f]+)$/.exec(name);
        expect(m).not.toBeNull();
        expect(m[1]).toMatch(HEX32);
        expect(name).not.toContain(USER_ID);
        expect(name).not.toContain('guest');
    });

    test('a new pairing id each time', async () => {
        window.startCcPairing();
        const first = window.supabaseClient.channel.mock.calls[0][0];
        window.startCcPairing();
        const second = window.supabaseClient.channel.mock.calls[1][0];
        expect(first).not.toBe(second);
        expect(channels[0].removed).toBe(true);
    });

    test('draws the QR locally with the id in the fragment only, and shows only the last 4 characters', async () => {
        window.startCcPairing();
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
            expect(window.startCcPairing()).toBe(false);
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
            window.startCcPairing();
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
        window.startCcPairing();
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
        window.startCcPairing();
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
        window.startCcPairing();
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
        window.startCcPairing();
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
        window.startCcPairing();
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

    test('messages to the claimed pairing are ignored once it has expired', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        window.startCcPairing();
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
        window.startCcPairing();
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
        window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        ch.emit('MOBILE_DISCARD_AND_BACK', { deviceNonce: NONCE_1 });
        await flush();
        expect(window.supabaseClient.removeChannel).toHaveBeenCalledWith(ch);
        expect(document.getElementById('stockzAuditModal').style.display).toBe('none');
    });

    test('no timer survives Close (no new pairing appears later)', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        window.startCcPairing();
        await window.closeStockzAuditModal();
        const count = window.supabaseClient.channel.mock.calls.length;
        jest.advanceTimersByTime(window.PairingEngine.CLAIMED_MAX_MS + window.PairingEngine.UNCLAIMED_TTL_MS);
        expect(window.supabaseClient.channel.mock.calls.length).toBe(count);
    });
});

describe('cycle-count pairing: renewal and IP override', () => {
    test('an unclaimed pairing is replaced after 10 minutes and the QR is redrawn', async () => {
        jest.useFakeTimers({ now: 1_700_000_000_000 });
        window.startCcPairing();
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
        window.startCcPairing();
        const ch = currentChannel();
        ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS + 100);
        await flush();
        expect(currentChannel()).toBe(ch);
        expect(ch.removed).toBe(false);
    });

    test('"Update" on the IP override redraws the QR for the same pairing', async () => {
        window.startCcPairing();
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
        expect(block).toMatch(/channel\(`neogleamz-cc-sync-\$\{pairingId\}`\)/);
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

    /**
     * Runs the page's inline script (wrapped in a function so each load is isolated) against the
     * page's own markup and a fake Realtime client, inside this test window.
     */
    function loadScannerPage(hash, storedNonce) {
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
            channel: jest.fn((name) => {
                const handlers = {};
                const rawSend = jest.fn(() => Promise.resolve('ok'));
                const ch = {
                    name,
                    handlers,
                    rawSend,
                    send: rawSend,
                    on(type, filter, cb) { handlers[filter.event] = cb; return ch; },
                    subscribe(cb) { cb('SUBSCRIBED'); return ch; },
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
        intervals[0]();
        const ping = pageChannels[0].rawSend.mock.calls[0][0];
        expect(ping.event).toBe('MOBILE_CONNECT');
        expect(ping.payload.deviceNonce).toBe(NONCE_1);
        expect(w.sessionStorage.getItem('sk8lytz_cc_scanner_device_nonce')).toBe(NONCE_1);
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
