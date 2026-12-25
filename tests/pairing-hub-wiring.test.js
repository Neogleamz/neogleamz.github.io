/**
 * @jest-environment jsdom
 *
 * fix/security-must-fix (Batch 2, S1) - Hub wiring of the one-time pairing tools.
 * Loads the REAL pairing-engine.js and the REAL packerz-module.js (as a classic script, as in the
 * browser) with a mocked realtime/storage client, and reads system-app-core.js as source.
 * Plan: docs/plans/fix-security-must-fix-pass2.md (Approach S1, design items 2 and 4).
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

function makeChannel(name) {
    const ch = { name, handlers: {}, sent: [], removed: false };
    ch.on = jest.fn((type, filter, cb) => { ch.handlers[filter.event] = cb; return ch; });
    ch.subscribe = jest.fn(() => ch);
    ch.send = jest.fn((msg) => { ch.sent.push(msg); return Promise.resolve('ok'); });
    return ch;
}

const mockClient = {
    channel: jest.fn((name) => { const ch = makeChannel(name); channels.push(ch); return ch; }),
    removeChannel: jest.fn((ch) => { ch.removed = true; }),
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

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const lastChannel = () => channels[channels.length - 1];
const fire = (ch, event, payload) => ch.handlers[event]({ type: 'broadcast', event, payload });
const status = () => document.getElementById('sopSnapshotRemoteStatus').textContent;
const qrSrc = () => document.getElementById('sopSnapshotQRCodeImg').getAttribute('src');
const sentOf = (ch, event) => ch.sent.filter((m) => m.event === event).map((m) => m.payload);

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
    storageCalls.signed.length = 0;
    storageCalls.remove.length = 0;
    window.click_closeSOPSnapshotCamera();
    channels.length = 0;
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
        window.startSOPRemoteMobileMode();
        await flush();
        expect(channels).toHaveLength(2);
        expect(channels[0].removed).toBe(true);
        expect(channels[0].name).not.toBe(channels[1].name);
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
        const ch = lastChannel();
        fire(ch, 'MOBILE_CONNECT', { deviceNonce: '<b>x</b>' });
        expect(sentOf(ch, 'PAIRING_REFUSED')).toEqual([{ deviceNonce: null, reason: 'invalid_nonce' }]);
        expect(sentOf(ch, 'PAIRING_ACK')).toEqual([]);
    });

    test('phone messages before the claim are ignored', async () => {
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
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
        expect(reply).toEqual({ requestId: REQ_ID, path: storageCalls.signed[0], token: 'tok-123' });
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
        expect(reply).toEqual({ requestId: REQ_ID, error: expect.any(String) });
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

    test('Close, Back and Save & Close each remove the channel; later phone messages do nothing', async () => {
        for (const exit of ['click_closeSOPSnapshotCamera', 'click_backToSOPCameraSelection', 'click_saveRemoteMobileStagedPhotos']) {
            const ch = await startPaired();
            window[exit]();
            expect(ch.removed).toBe(true);
            expect(window.cameraSyncChannel).toBeNull();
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
        const first = lastChannel();
        jest.advanceTimersByTime(window.PairingEngine.UNCLAIMED_TTL_MS - 1);
        expect(channels).toHaveLength(1);
        jest.advanceTimersByTime(1);
        expect(channels).toHaveLength(2);
        expect(first.removed).toBe(true);
        expect(lastChannel().name).not.toBe(first.name);
    });

    test('a claimed pairing is not renewed and ends at the 4-hour cap', async () => {
        jest.useFakeTimers();
        window.openSOPSnapshotCamera();
        window.startSOPRemoteMobileMode();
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
            expect(qrSrc()).toBeNull();
            expect(status()).toBe('Could not create a secure pairing code. Reload the Hub and try again.');
        } finally {
            Object.defineProperty(window, 'crypto', { value: saved, configurable: true });
        }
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
