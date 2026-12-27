/**
 * @jest-environment jsdom
 *
 * fix/security-must-fix (Batch 2, S1) - Hub wiring of the one-time pairing tools.
 * Loads the REAL pairing-engine.js and the REAL packerz-module.js (as a classic script, as in the
 * browser) with a mocked realtime/storage client, and reads system-app-core.js as source.
 * Plan: docs/plans/fix-security-must-fix-pass2.md (Approach S1, design items 2 and 4).
 * fix/hub-followups Batch 2: server-checked links (registered before the QR is drawn, removed on
 * every exit) and the device code on every Hub camera message. Plan: docs/plans/fix-hub-followups-pass2.md.
 */
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const HEX32 = /^[0-9a-f]{32}$/;
const PREFIX = 'neogleamz-camera-sync-';
const PUBLIC_BASE = 'https://proj.supabase.co/storage/v1/object/public/sop-media/';
const NONCE_A = 'a'.repeat(32);
const NONCE_B = 'b'.repeat(32);
const REQ_ID = 'c'.repeat(32);
const DATA_URL = 'data:image/png;base64,QUJD';
const PRIVATE_OPTS = { config: { private: true } };
const SECURE_LINK_ERROR = 'Could not start a secure link. Reload the Hub and try again.';

const FIXTURE = `
    <div id="sopSnapshotModal" style="display:none">
        <div id="sopSnapshotSelectionArea"></div>
        <div id="sopSnapshotWebcamArea"></div>
        <div id="sopSnapshotRemoteArea">
            <div id="sopSnapshotRemoteStatus"></div>
            <div id="sopSnapshotQRCodeContainer"><img id="sopSnapshotQRCodeImg" src="" alt="Scan to capture" /></div>
            <div id="sopSnapshotStagedThumbnails"></div>
            <div id="sopSnapshotProgressBanner"></div>
            <div id="pcLocalIPOverrideContainer"><input id="pcLocalIPInput" /></div>
        </div>
    </div>
    <video id="sopSnapshotVideo"></video>
`;

// ---------------------------------------------------------------- mocked realtime + storage client
const channels = [];
const storageCalls = { signed: [], remove: [] };
let signedUploadResult = null;

// Link registration calls on the database client, in order: { op: 'cleanup'|'insert'|'revoke'|'channel', ... }.
const linkCalls = [];
let linkInsertImpl = null;   // optional (row) => Promise; default: accepted

function makeChannel(name, opts) {
    const ch = { name, opts, handlers: {}, sent: [], removed: false, statusCb: null };
    ch.on = jest.fn((type, filter, cb) => { ch.handlers[filter.event] = cb; return ch; });
    ch.subscribe = jest.fn((cb) => { ch.statusCb = cb; return ch; });
    ch.send = jest.fn((msg) => { ch.sent.push(msg); return Promise.resolve('ok'); });
    return ch;
}

const mockClient = {
    channel: jest.fn((name, opts) => {
        rewriteLikeLibrary(opts);
        linkCalls.push({ op: 'channel', topic: name });
        const ch = makeChannel(name, opts); channels.push(ch); return ch;
    }),
    removeChannel: jest.fn((ch) => { ch.removed = true; }),
    from: jest.fn((table) => ({
        insert: jest.fn((row) => {
            linkCalls.push({ op: 'insert', table, row });
            return linkInsertImpl ? linkInsertImpl(row) : Promise.resolve({ data: null, error: null });
        }),
        delete: jest.fn(() => ({
            lt: jest.fn((col) => { linkCalls.push({ op: 'cleanup', table, col }); return Promise.resolve({ error: null }); }),
            eq: jest.fn((col, value) => { linkCalls.push({ op: 'revoke', table, col, value }); return Promise.resolve({ error: null }); })
        }))
    })),
    storage: {
        from: jest.fn(() => ({
            getPublicUrl: (p) => ({ data: { publicUrl: PUBLIC_BASE + p } }),
            createSignedUploadUrl: jest.fn((p) => {
                storageCalls.signed.push(p);
                return Promise.resolve(signedUploadResult || { data: { signedUrl: 'https://proj.supabase.co/upload?token=t', path: p, token: 'tok-123' }, error: null });
            }),
            remove: jest.fn((paths) => { storageCalls.remove.push(paths); return Promise.resolve({ error: null }); })
        }))
    }
};

const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const lastChannel = () => channels[channels.length - 1];
const fire = (ch, event, payload) => ch.handlers[event]({ type: 'broadcast', event, payload });
const status = () => document.getElementById('sopSnapshotRemoteStatus').textContent;
const qrSrc = () => document.getElementById('sopSnapshotQRCodeImg').getAttribute('src');
const sentOf = (ch, event) => ch.sent.filter((m) => m.event === event).map((m) => m.payload);
const revokedTopics = () => linkCalls.filter((c) => c.op === 'revoke').map((c) => c.value);
const insertedTopics = () => linkCalls.filter((c) => c.op === 'insert').map((c) => c.row.topic);

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.aliasDB = {};
    window.aliasMetadataDB = {};
    window.uuidMap = {};
    window.currentUser = { id: '11111111-2222-3333-4444-555555555555', email: 'op@example.test' };
    window.supabaseClient = mockClient;
    window.QRCode = { toDataURL: jest.fn(() => Promise.resolve(DATA_URL)) };
    require('../assets/js/neogleamz-engine.js');
    window.eval(read('assets/js/pairing-engine.js'));
    window.isPackerzListenerBound = false;
    window.eval(read('assets/js/packerz-module.js'));
    // The media folder is module state; set it through the real navigation function with the grid refresh stubbed.
    window.refreshSOPMediaGrid = jest.fn();
});
const setFolder = (f) => window.navigateSOPMediaFolder(f);

beforeEach(() => {
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    localStorage.clear();
    setFolder('guides/haloz');
    signedUploadResult = null;
    linkInsertImpl = null;
    storageCalls.signed.length = 0;
    storageCalls.remove.length = 0;
    window.click_closeSOPSnapshotCamera();
    channels.length = 0;
    linkCalls.length = 0;
    mockClient.channel.mockClear();
    mockClient.removeChannel.mockClear();
});

afterEach(() => {
    jest.useRealTimers();
});

async function startPaired(nonce) {
    window.openSOPSnapshotCamera();
    window.startSOPRemoteMobileMode();
    await flush();
    const ch = lastChannel();
    fire(ch, 'MOBILE_CONNECT', { deviceNonce: nonce || NONCE_A });
    return ch;
}

async function issuePermission(ch, nonce) {
    fire(ch, 'UPLOAD_PERMISSION_REQUEST', { requestId: REQ_ID, deviceNonce: nonce || NONCE_A });
    await flush();
    return sentOf(ch, 'UPLOAD_PERMISSION').pop();
}

describe('packerz camera pairing', () => {
    test('opening the camera modal opens no pairing channel', () => {
        window.openSOPSnapshotCamera();
        expect(mockClient.channel).not.toHaveBeenCalled();
    });

    test('remote mode opens one channel named from a fresh 32-hex id and draws the QR locally', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        expect(channels).toHaveLength(1);
        const name = channels[0].name;
        expect(name.startsWith(PREFIX)).toBe(true);
        const id = name.slice(PREFIX.length);
        expect(id).toMatch(HEX32);
        expect(name).not.toContain(window.currentUser.id);
        expect(qrSrc()).toBe(DATA_URL);
        const qrText = window.QRCode.toDataURL.mock.calls.pop()[0];
        expect(qrText.endsWith('/tools/remote-capture.html#' + id)).toBe(true);
        expect(qrText).not.toContain('?');
        expect(status()).toBe('Waiting for phone to scan...');
    });

    test('each remote-mode start ends the previous pairing and uses a new id', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        window.startSOPRemoteMobileMode();
        await flush();
        expect(channels).toHaveLength(2);
        expect(channels[0].removed).toBe(true);
        expect(channels[0].name).not.toBe(channels[1].name);
        expect(revokedTopics()).toContain(channels[0].name);
    });

    test('handshake: the first nonce gets PAIRING_ACK, another device gets PAIRING_REFUSED, nothing carries a session', async () => {
        const ch = await startPaired(NONCE_A);
        fire(ch, 'MOBILE_CONNECT', { deviceNonce: NONCE_B });
        fire(ch, 'MOBILE_CONNECT', { deviceNonce: NONCE_A });
        expect(sentOf(ch, 'PAIRING_ACK')).toEqual([{ deviceNonce: NONCE_A }, { deviceNonce: NONCE_A }]);
        expect(sentOf(ch, 'PAIRING_REFUSED')).toEqual([{ deviceNonce: NONCE_B, reason: 'claimed_by_other' }]);
        const all = JSON.stringify(ch.sent);
        expect(all).not.toMatch(/access_?token|refresh_?token|accessToken|refreshToken|session/i);
        expect(status()).toContain('Phone Linked');
    });

    test('an invalid nonce is refused without echoing it', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const ch = lastChannel();
        fire(ch, 'MOBILE_CONNECT', { deviceNonce: '<b>x</b>' });
        expect(sentOf(ch, 'PAIRING_REFUSED')).toEqual([{ deviceNonce: null, reason: 'invalid_nonce' }]);
        expect(sentOf(ch, 'PAIRING_ACK')).toEqual([]);
    });

    test('phone messages before the claim are ignored', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const ch = lastChannel();
        fire(ch, 'UPLOAD_PERMISSION_REQUEST', { requestId: REQ_ID, deviceNonce: NONCE_A });
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + 'guides/haloz/remote-1-0000abcd.jpg', deviceNonce: NONCE_A });
        await flush();
        expect(storageCalls.signed).toEqual([]);
        expect(ch.sent).toEqual([]);
        expect(window.remoteStagedPhotosCount).toBe(0);
    });

    test('upload permission: Hub chooses folder and name, replies {requestId, path, token}', async () => {
        const ch = await startPaired();
        const reply = await issuePermission(ch);
        expect(storageCalls.signed).toHaveLength(1);
        expect(storageCalls.signed[0]).toMatch(/^guides\/haloz\/remote-\d+-[0-9a-f]{8}\.jpg$/);
        expect(reply).toEqual({ requestId: REQ_ID, path: storageCalls.signed[0], token: 'tok-123', deviceNonce: NONCE_A });
    });

    test('upload permission requests with the wrong nonce or a bad request id are ignored', async () => {
        const ch = await startPaired();
        fire(ch, 'UPLOAD_PERMISSION_REQUEST', { requestId: REQ_ID, deviceNonce: NONCE_B });
        fire(ch, 'UPLOAD_PERMISSION_REQUEST', { requestId: REQ_ID });
        fire(ch, 'UPLOAD_PERMISSION_REQUEST', { requestId: '../x', deviceNonce: NONCE_A });
        await flush();
        expect(storageCalls.signed).toEqual([]);
        expect(sentOf(ch, 'UPLOAD_PERMISSION')).toEqual([]);
    });

    test('a media folder that fails the check gets an error reply and an error status, no permission', async () => {
        setFolder('../other');
        const ch = await startPaired();
        const reply = await issuePermission(ch);
        expect(storageCalls.signed).toEqual([]);
        expect(reply.requestId).toBe(REQ_ID);
        expect(typeof reply.error).toBe('string');
        expect(reply.token).toBeUndefined();
        expect(status()).toContain('cannot take phone uploads');
    });

    test('a storage failure gets an error reply', async () => {
        signedUploadResult = { data: null, error: new Error('denied') };
        const ch = await startPaired();
        const reply = await issuePermission(ch);
        expect(reply).toEqual({ requestId: REQ_ID, error: expect.any(String), deviceNonce: NONCE_A });
    });

    test('permissions are capped at 50 per pairing', async () => {
        const ch = await startPaired();
        for (let i = 0; i < 50; i++) await issuePermission(ch);
        expect(storageCalls.signed).toHaveLength(50);
        const reply = await issuePermission(ch);
        expect(storageCalls.signed).toHaveLength(50);
        expect(reply.error).toContain('50');
    });

    test('"photo done" is accepted only for a path issued during this pairing', async () => {
        const ch = await startPaired();
        const { path: issued } = await issuePermission(ch);
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + 'guides/haloz/remote-1-0000abcd.jpg', deviceNonce: NONCE_A });
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: 'https://evil.example/' + issued, deviceNonce: NONCE_A });
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_B });
        expect(window.remoteStagedPhotosCount).toBe(0);
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_A });
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_A });
        expect(window.remoteStagedPhotosCount).toBe(1);
        expect(window.remoteSessionUploadedUrls).toEqual([PUBLIC_BASE + issued]);
    });

    test('phone delete requests act only on photos uploaded during this pairing; the Hub removes the issued path', async () => {
        const ch = await startPaired();
        const { path: issued } = await issuePermission(ch);
        fire(ch, 'REMOTE_PHOTO_DELETE', { imageUrl: PUBLIC_BASE + 'guides/haloz/other.jpg', deviceNonce: NONCE_A });
        await flush();
        expect(storageCalls.remove).toEqual([]);
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_A });
        fire(ch, 'REMOTE_PHOTO_DELETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_B });
        await flush();
        expect(storageCalls.remove).toEqual([]);
        fire(ch, 'REMOTE_PHOTO_DELETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_A });
        await flush();
        expect(storageCalls.remove).toEqual([[issued]]);
        expect(window.remoteStagedPhotosCount).toBe(0);
    });

    test('Close, Back and Save & Close each remove the channel and its link; later phone messages do nothing', async () => {
        for (const exit of ['click_closeSOPSnapshotCamera', 'click_backToSOPCameraSelection', 'click_saveRemoteMobileStagedPhotos']) {
            const ch = await startPaired();
            window[exit]();
            expect(ch.removed).toBe(true);
            expect(window.cameraSyncChannel).toBeNull();
            expect(revokedTopics()).toContain(ch.name);
            const before = ch.sent.length;
            fire(ch, 'UPLOAD_PERMISSION_REQUEST', { requestId: REQ_ID, deviceNonce: NONCE_A });
            fire(ch, 'MOBILE_CONNECT', { deviceNonce: NONCE_A });
            await flush();
            expect(storageCalls.signed).toEqual([]);
            expect(ch.sent.length).toBe(before);
        }
    });

    test('an unclaimed pairing is replaced after 10 minutes with a new id and a redrawn QR', async () => {
        jest.useFakeTimers();
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const first = lastChannel();
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS - 1);
        await flush();
        expect(channels).toHaveLength(1);
        jest.advanceTimersByTime(1);
        await flush();
        expect(channels).toHaveLength(2);
        expect(first.removed).toBe(true);
        expect(revokedTopics()).toContain(first.name);
        expect(lastChannel().name).not.toBe(first.name);
        expect(lastChannel().opts).toEqual(PRIVATE_OPTS);
    });

    test('a claimed pairing is not renewed and ends at the 4-hour cap', async () => {
        jest.useFakeTimers();
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const ch = lastChannel();
        fire(ch, 'MOBILE_CONNECT', { deviceNonce: NONCE_A });
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS + 1);
        expect(channels).toHaveLength(1);
        expect(ch.removed).toBe(false);
        jest.advanceTimersByTime(window.PairingEngine.CLAIMED_MAX_MS);
        expect(ch.removed).toBe(true);
        expect(status()).toContain('4-hour limit');
    });

    test('Update on the IP override redraws the QR for the same pairing (no new id)', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const id = lastChannel().name.slice(PREFIX.length);
        document.getElementById('pcLocalIPInput').value = '192.168.1.50';
        window.QRCode.toDataURL.mockClear();
        window.click_updateLocalIPQRCode();
        await flush();
        expect(channels).toHaveLength(1);
        const qrText = window.QRCode.toDataURL.mock.calls[0][0];
        expect(qrText).toContain('192.168.1.50');
        expect(qrText.endsWith('#' + id)).toBe(true);
    });

    test('no secure random source: visible error, no channel, no QR', async () => {
        const saved = window.crypto;
        Object.defineProperty(window, 'crypto', { value: undefined, configurable: true });
        try {
            window.openSOPSnapshotCamera();
            window.startSOPRemoteMobileMode();
            await flush();
            expect(mockClient.channel).not.toHaveBeenCalled();
            expect(insertedTopics()).toEqual([]);
            expect(qrSrc()).toBeNull();
            expect(status()).toBe('Could not create a secure pairing code. Reload the Hub and try again.');
        } finally {
            Object.defineProperty(window, 'crypto', { value: saved, configurable: true });
        }
    });

    test('opens server-checked camera link', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        expect(channels).toHaveLength(1);
        const ch = channels[0];
        expect(ch.opts).toEqual(PRIVATE_OPTS);
        expect(mockClient.channel.mock.calls[0][1]).toEqual(PRIVATE_OPTS);
        // The link is registered (topic only) before the channel opens and before the QR is drawn.
        const ops = linkCalls.map((c) => c.op);
        expect(ops.indexOf('insert')).toBeGreaterThan(-1);
        expect(ops.indexOf('insert')).toBeLessThan(ops.indexOf('channel'));
        const insert = linkCalls.find((c) => c.op === 'insert');
        expect(insert.row).toEqual({ topic: ch.name });
        expect(qrSrc()).toBe(DATA_URL);
    });

    test('secure-link error and no QR on registration failure', async () => {
        for (const impl of [
            () => Promise.resolve({ data: null, error: { message: 'denied' } }),
            () => Promise.reject(new Error('network down'))
        ]) {
            linkInsertImpl = impl;
            window.QRCode.toDataURL.mockClear();
            window.openSOPSnapshotCamera();
            window.startSOPRemoteMobileMode();
            await flush();
            expect(mockClient.channel).not.toHaveBeenCalled();
            expect(window.cameraSyncChannel).toBeNull();
            expect(qrSrc()).toBeNull();
            expect(window.QRCode.toDataURL).not.toHaveBeenCalled();
            expect(status()).toBe(SECURE_LINK_ERROR);
        }
    });

    test('no stale channel after stop during registration', async () => {
        let release;
        linkInsertImpl = () => new Promise((resolve) => { release = resolve; });
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const [topic] = insertedTopics();
        expect(typeof topic).toBe('string');
        window.click_closeSOPSnapshotCamera();
        release({ data: null, error: null });
        await flush();
        expect(mockClient.channel).not.toHaveBeenCalled();
        expect(window.cameraSyncChannel).toBeNull();
        // The row that landed after Close is removed again.
        const last = linkCalls[linkCalls.length - 1];
        expect(last).toEqual(expect.objectContaining({ op: 'revoke', value: topic }));
    });

    test('a start replaced during registration opens only the newer link', async () => {
        const releases = [];
        linkInsertImpl = () => new Promise((resolve) => { releases.push(resolve); });
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        window.startSOPRemoteMobileMode();
        await flush();
        const [first, second] = insertedTopics();
        releases.forEach((r) => r({ data: null, error: null }));
        await flush();
        expect(channels).toHaveLength(1);
        expect(channels[0].name).toBe(second);
        expect(revokedTopics()).toContain(first);
        expect(revokedTopics()).not.toContain(second);
    });

    test('a refused secure join stops the pairing and shows the secure-link error', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const ch = lastChannel();
        ch.statusCb('CHANNEL_ERROR', new Error('denied'));
        expect(ch.removed).toBe(true);
        expect(window.cameraSyncChannel).toBeNull();
        expect(revokedTopics()).toContain(ch.name);
        expect(qrSrc()).toBeNull();
        expect(status()).toBe(SECURE_LINK_ERROR);

        // After a successful join, a later drop is left to the client's own rejoin.
        window.startSOPRemoteMobileMode();
        await flush();
        const ch2 = lastChannel();
        ch2.statusCb('SUBSCRIBED');
        ch2.statusCb('CHANNEL_ERROR');
        ch2.statusCb('TIMED_OUT');
        expect(ch2.removed).toBe(false);
        expect(window.cameraSyncChannel).toBe(ch2);
    });

    test('a secure join refused while the QR code is being drawn leaves no QR code', async () => {
        let finishDraw;
        window.QRCode.toDataURL.mockImplementationOnce(() => new Promise((resolve) => { finishDraw = resolve; }));
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
        await flush();
        const ch = lastChannel();
        expect(typeof finishDraw).toBe('function');
        ch.statusCb('TIMED_OUT');
        finishDraw(DATA_URL);
        await flush();
        expect(qrSrc()).toBeNull();
        expect(status()).toBe(SECURE_LINK_ERROR);
    });

    test('Hub camera messages carry the device code', async () => {
        const ch = await startPaired(NONCE_A);
        // a refusal for another device keeps that device's own code
        fire(ch, 'MOBILE_CONNECT', { deviceNonce: NONCE_B });
        expect(sentOf(ch, 'PAIRING_REFUSED')).toEqual([{ deviceNonce: NONCE_B, reason: 'claimed_by_other' }]);
        const { path: issued } = await issuePermission(ch);
        fire(ch, 'REMOTE_CAPTURE_COMPLETE', { imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_A });
        await window.deleteRemoteStagedPhoto(PUBLIC_BASE + issued);
        expect(sentOf(ch, 'PC_PHOTO_DELETE')).toEqual([{ imageUrl: PUBLIC_BASE + issued, deviceNonce: NONCE_A }]);

        await window.click_discardRemoteMobileStagedPhotos();
        const discard = sentOf(ch, 'PC_DISCARD_AND_BACK');
        expect(discard).toHaveLength(1);
        expect(discard[0].deviceNonce).toBe(NONCE_A);

        const ch2 = await startPaired(NONCE_B);
        window.click_saveRemoteMobileStagedPhotos();
        const save = sentOf(ch2, 'PC_SAVE_AND_CLOSE');
        expect(save).toHaveLength(1);
        expect(save[0].deviceNonce).toBe(NONCE_B);

        for (const m of ch.sent.concat(ch2.sent)) {
            expect(typeof m.payload.deviceNonce === 'string' || m.payload.deviceNonce === null).toBe(true);
        }
    });

    test('source: every camera channel opens with the server-checked option', () => {
        const src = read('assets/js/packerz-module.js');
        const calls = src.match(/\.channel\([^\n]*/g) || [];
        expect(calls.length).toBeGreaterThan(0);
        for (const c of calls) expect(c).toContain('linkChannelOptions()');
    });

    test('source: no pairing id from account data, no outside QR host, no session hand-over, no wake-up broadcast', () => {
        const src = read('assets/js/packerz-module.js');
        const start = src.indexOf('// PACKING CAMERA PAIRING');
        const end = src.indexOf('window.click_handleMobileRemoteOverlayTap');
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const section = src.slice(start, end);
        expect(section).not.toMatch(/currentUser/);
        expect(src).not.toMatch(/api\.qrserver\.com/);
        expect(src).not.toMatch(/SESSION_TRANSFER|refresh_token|access_token/);
        expect(src).not.toMatch(/auth\.getSession/);
        expect(src).not.toContain('LAUNCH_MOBILE_SHUTTER');
        expect(src).not.toContain('initializeCameraSyncChannel');
        expect(section).not.toMatch(/Math\.random/);
    });
});

describe('boot sequence', () => {
    const core = read('assets/js/system-app-core.js');

    test('no pairing channel is opened at boot', () => {
        expect(core).not.toContain('initializeCameraSyncChannel');
        expect(core).not.toMatch(/camera-sync/);
        expect(core).not.toMatch(/\.channel\(/);
    });

    test('the BRAINZ pane-open branch fills the backup list', () => {
        const start = core.indexOf('function showNexlPane(');
        const end = core.indexOf('\n    }', start);
        const body = core.slice(start, end);
        expect(body).toMatch(/paneId === 'brainz'[^\n]*window\.fetchSqlBackups\(\)/);
    });
});

/** Mirrors the client library, which replaces `config` on the options object it is given (throws on a frozen object). */
function rewriteLikeLibrary(opts) {
    if (opts && !Reflect.set(opts, 'config', Object.assign({}, opts.config))) {
        throw new TypeError("Cannot assign to read only property 'config' of object");
    }
}
