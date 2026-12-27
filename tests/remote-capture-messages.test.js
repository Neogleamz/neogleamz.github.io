/**
 * @jest-environment jsdom
 *
 * fix/hub-followups Batch 2 - the PACKERZ camera phone page (tools/remote-capture.html).
 * Plan: docs/plans/fix-hub-followups-pass2.md (Builder C2).
 *
 * - The page opens its link with the server-checked option and a validated link name.
 * - A refused join before the first successful one shows the secure-link message, ends the page's
 *   session and sends nothing; a drop after a successful join keeps the old "Bridge Disconnected".
 * - Hub messages are acted on only when they carry this tab's device code (a message without one,
 *   or with another device's code, is ignored).
 *
 * The page's inline script runs against its own markup and a fake realtime/storage client, wrapped
 * in a function so each load is isolated (same approach as tests/remote-scanner-bridge.test.js).
 */
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

const ROOT = path.join(__dirname, '..');
const PAGE_SRC = fs.readFileSync(path.join(ROOT, 'tools', 'remote-capture.html'), 'utf8');

const PAGE_ID = '0123456789abcdef0123456789abcdef';
const NONCE_1 = 'a'.repeat(32);
const NONCE_2 = 'b'.repeat(32);
const NONCE_KEY = 'sk8lytz_capture_device_nonce';
const PUBLIC_BASE = 'https://proj.supabase.co/storage/v1/object/public/sop-media/';
const ISSUED_PATH = 'guides/haloz/remote-1-0000abcd.jpg';
const PRIVATE_OPTS = { config: { private: true } };

const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const $ = (id) => document.getElementById(id);
const statusTitle = () => $('statusText').textContent;

beforeAll(() => {
    require('../assets/js/pairing-engine.js');
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') {
        Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    }
    navigator.vibrate = () => true;
});

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
});

const pageDocListeners = [];
/** Loads the page's markup and inline script with a fake client; returns the client and its channel. */
function loadCapturePage(hash, storedNonce) {
    while (pageDocListeners.length) {
        const [type, fn, opts] = pageDocListeners.pop();
        document.removeEventListener(type, fn, opts);
    }
    let host = document.getElementById('capturePageHost');
    if (!host) {
        host = document.createElement('div');
        host.id = 'capturePageHost';
        document.body.appendChild(host);
    }
    const bodyStart = PAGE_SRC.indexOf('>', PAGE_SRC.indexOf('<body')) + 1;
    const engineTag = PAGE_SRC.indexOf('<script src="../assets/js/pairing-engine.js"');
    const inlineStart = PAGE_SRC.indexOf('<script>', engineTag);
    host.innerHTML = PAGE_SRC.slice(bodyStart, engineTag);
    window.location.hash = hash;
    window.sessionStorage.clear();
    if (storedNonce) window.sessionStorage.setItem(NONCE_KEY, storedNonce);

    const uploads = [];
    const pageChannels = [];
    const client = {
        channel: jest.fn((name, opts) => {
            rewriteLikeLibrary(opts);
            const handlers = {};
            const ch = {
                name,
                opts,
                handlers,
                statusCb: null,
                send: jest.fn(() => Promise.resolve('ok')),
                on(type, filter, cb) { handlers[filter.event] = cb; return ch; },
                subscribe(cb) { ch.statusCb = cb; return ch; },
                emit(event, payload) { if (handlers[event]) handlers[event]({ type: 'broadcast', event, payload }); },
                sentOf(event) { return ch.send.mock.calls.map((c) => c[0]).filter((m) => m && m.event === event); }
            };
            pageChannels.push(ch);
            return ch;
        }),
        removeChannel: jest.fn(),
        storage: {
            from: jest.fn(() => ({
                uploadToSignedUrl: jest.fn((p, token) => { uploads.push({ p, token }); return Promise.resolve({ error: null }); }),
                getPublicUrl: (p) => ({ data: { publicUrl: PUBLIC_BASE + p } })
            }))
        }
    };

    const saved = { supabase: window.supabase, addEventListener: window.addEventListener };
    const ready = [];
    window.supabase = { createClient: jest.fn(() => client) };
    window.addEventListener = (type, fn, opts) => {
        if (type === 'DOMContentLoaded') ready.push(fn);
        else if (type !== 'hashchange') saved.addEventListener.call(window, type, fn, opts);
    };
    const protoAdd = window.Document.prototype.addEventListener;
    document.addEventListener = function (type, fn, opts) {
        pageDocListeners.push([type, fn, opts]);
        return protoAdd.call(document, type, fn, opts);
    };
    try {
        const inline = PAGE_SRC.slice(inlineStart + '<script>'.length, PAGE_SRC.indexOf('</script>', inlineStart));
        new Function(inline)();
        ready.forEach((fn) => fn());
    } finally {
        delete document.addEventListener;
        window.addEventListener = saved.addEventListener;
        window.supabase = saved.supabase;
    }
    return { client, ch: pageChannels[0], uploads };
}

/** Loads the page, joins, and receives the Hub's acknowledgement for this tab. */
function loadPaired() {
    const page = loadCapturePage('#' + PAGE_ID, NONCE_1);
    page.ch.statusCb('SUBSCRIBED');
    page.ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
    return page;
}

/** Takes one photo through the page: request, the Hub's permission reply (with the given code), upload. */
async function takePhoto(page, replyNonce) {
    const input = $('cameraInput');
    const file = new window.File(['x'], 'p.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new window.Event('change'));
    await flush();
    const req = page.ch.sentOf('UPLOAD_PERMISSION_REQUEST').pop();
    expect(req).toBeDefined();
    const reply = { requestId: req.payload.requestId, path: ISSUED_PATH, token: 'tok-1' };
    if (replyNonce !== undefined) reply.deviceNonce = replyNonce;
    page.ch.emit('UPLOAD_PERMISSION', reply);
    await flush();
    return req.payload.requestId;
}

const thumbCount = () => document.querySelectorAll('#phoneStagedThumbnailsContainer .phone-staged-thumbnail-card').length;

describe('camera phone page link', () => {
    test('opens server-checked camera link', () => {
        const { client, ch } = loadCapturePage('#' + PAGE_ID, NONCE_1);
        expect(client.channel).toHaveBeenCalledTimes(1);
        expect(ch.name).toBe(window.PairingEngine.linkTopic('camera', PAGE_ID));
        expect(window.PairingEngine.isValidLinkTopic(ch.name)).toBe(true);
        expect(ch.opts).toEqual(PRIVATE_OPTS);
    });

    test('an invalid pairing code opens no link', () => {
        const { client } = loadCapturePage('#nothex', NONCE_1);
        expect(client.channel).not.toHaveBeenCalled();
        expect(statusTitle()).toBe('Pairing Code Missing');
    });

    test('a refused join before the first connect shows the secure-link message and sends nothing', () => {
        for (const st of ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED']) {
            const { client, ch } = loadCapturePage('#' + PAGE_ID, NONCE_1);
            ch.statusCb(st);
            expect(statusTitle()).toBe('Could not join the secure link');
            expect($('statusSubtext').textContent).toBe('Scan the new QR code on your PC.');
            expect(client.removeChannel).toHaveBeenCalledWith(ch);
            expect(ch.send).not.toHaveBeenCalled();
            // a late join of the removed channel does nothing
            ch.statusCb('SUBSCRIBED');
            expect(ch.send).not.toHaveBeenCalled();
        }
    });

    test('a drop after a successful join keeps the reconnect message', () => {
        const { client, ch } = loadCapturePage('#' + PAGE_ID, NONCE_1);
        ch.statusCb('SUBSCRIBED');
        expect(ch.sentOf('MOBILE_CONNECT')).toHaveLength(1);
        ch.statusCb('CHANNEL_ERROR');
        expect(statusTitle()).toBe('Bridge Disconnected');
        expect(client.removeChannel).not.toHaveBeenCalled();
    });
});

describe('phone ignores Hub control messages without the device code', () => {
    test('the acknowledgement must name this tab', () => {
        const { ch } = loadCapturePage('#' + PAGE_ID, NONCE_1);
        ch.statusCb('SUBSCRIBED');
        ch.emit('PAIRING_ACK', {});
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_2 });
        expect(statusTitle()).toBe('Securing Handshake...');
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        expect(statusTitle()).toBe('Bridge Connected ✓');
    });

    test('a refusal must name this tab', () => {
        const { client, ch } = loadCapturePage('#' + PAGE_ID, NONCE_1);
        ch.statusCb('SUBSCRIBED');
        ch.emit('PAIRING_REFUSED', { reason: 'expired' });
        ch.emit('PAIRING_REFUSED', { deviceNonce: null, reason: 'expired' });
        ch.emit('PAIRING_REFUSED', { deviceNonce: NONCE_2, reason: 'expired' });
        expect(client.removeChannel).not.toHaveBeenCalled();
        ch.emit('PAIRING_REFUSED', { deviceNonce: NONCE_1, reason: 'expired' });
        expect(client.removeChannel).toHaveBeenCalledWith(ch);
        expect(statusTitle()).toBe('Pairing code already used or expired');
    });

    test('Save & Close from the Hub needs the device code', () => {
        const { client, ch } = loadPaired();
        ch.emit('PC_SAVE_AND_CLOSE', { timestamp: 1 });
        ch.emit('PC_SAVE_AND_CLOSE', { timestamp: 1, deviceNonce: NONCE_2 });
        expect($('phoneSuccessOverlay').style.display).not.toBe('flex');
        expect(client.removeChannel).not.toHaveBeenCalled();
        ch.emit('PC_SAVE_AND_CLOSE', { timestamp: 1, deviceNonce: NONCE_1 });
        expect($('phoneSuccessOverlay').style.display).toBe('flex');
        expect(client.removeChannel).toHaveBeenCalledWith(ch);
    });

    test('Discard from the Hub needs the device code', () => {
        const { client, ch } = loadPaired();
        ch.emit('PC_DISCARD_AND_BACK', { timestamp: 1 });
        ch.emit('PC_DISCARD_AND_BACK', { timestamp: 1, deviceNonce: NONCE_2 });
        expect(statusTitle()).toBe('Bridge Connected ✓');
        expect(client.removeChannel).not.toHaveBeenCalled();
        ch.emit('PC_DISCARD_AND_BACK', { timestamp: 1, deviceNonce: NONCE_1 });
        expect(statusTitle()).toBe('Session Discarded ✓');
        expect(client.removeChannel).toHaveBeenCalledWith(ch);
    });

    test('an upload permission reply needs the device code', async () => {
        const page = loadPaired();
        await takePhoto(page, undefined);
        expect(page.uploads).toEqual([]);
        // the open request is still waiting for a reply that names this tab
        const req = page.ch.sentOf('UPLOAD_PERMISSION_REQUEST').pop();
        page.ch.emit('UPLOAD_PERMISSION', { requestId: req.payload.requestId, path: ISSUED_PATH, token: 'tok-1', deviceNonce: NONCE_2 });
        await flush();
        expect(page.uploads).toEqual([]);
        page.ch.emit('UPLOAD_PERMISSION', { requestId: req.payload.requestId, path: ISSUED_PATH, token: 'tok-1', deviceNonce: NONCE_1 });
        await flush();
        expect(page.uploads).toEqual([{ p: ISSUED_PATH, token: 'tok-1' }]);
        expect(page.ch.sentOf('REMOTE_CAPTURE_COMPLETE')).toHaveLength(1);
        expect(thumbCount()).toBe(1);
    });

    test('photo removal and the shutter reset from the Hub need the device code', async () => {
        const page = loadPaired();
        await takePhoto(page, NONCE_1);
        expect(thumbCount()).toBe(1);
        const url = PUBLIC_BASE + ISSUED_PATH;

        page.ch.emit('PC_PHOTO_DELETE', { imageUrl: url });
        page.ch.emit('PC_PHOTO_DELETE', { imageUrl: url, deviceNonce: NONCE_2 });
        page.ch.emit('LAUNCH_MOBILE_SHUTTER', {});
        page.ch.emit('LAUNCH_MOBILE_SHUTTER', { deviceNonce: NONCE_2 });
        expect(thumbCount()).toBe(1);

        page.ch.emit('PC_PHOTO_DELETE', { imageUrl: url, deviceNonce: NONCE_1 });
        await flush();
        expect(thumbCount()).toBe(0);
        // the phone does not echo a Hub-initiated removal back to the Hub
        expect(page.ch.sentOf('REMOTE_PHOTO_DELETE')).toEqual([]);

        await takePhoto(page, NONCE_1);
        expect(thumbCount()).toBe(1);
        page.ch.emit('LAUNCH_MOBILE_SHUTTER', { deviceNonce: NONCE_1 });
        expect(thumbCount()).toBe(0);
    });

    test('source: the page opens its link only with the server-checked option', () => {
        const calls = PAGE_SRC.match(/\.channel\([^\n]*/g) || [];
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('linkChannelOptions()');
        expect(PAGE_SRC).not.toMatch(/payload\.deviceNonce === undefined/);
    });
});

/** Mirrors the client library, which replaces `config` on the options object it is given (throws on a frozen object). */
function rewriteLikeLibrary(opts) {
    if (opts && !Reflect.set(opts, 'config', Object.assign({}, opts.config))) {
        throw new TypeError("Cannot assign to read only property 'config' of object");
    }
}
