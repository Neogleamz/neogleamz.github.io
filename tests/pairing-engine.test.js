/**
 * @jest-environment jsdom
 *
 * fix/security-must-fix Batch 2 (S1) - pure helpers for the Hub-to-phone pairing tools.
 * Plan: docs/plans/fix-security-must-fix-pass2.md (Implementation Steps, step 1).
 *
 * Each pairing gets a fresh random one-time id (32 lowercase hex) that travels only in the
 * QR link's fragment, is claimed by the first phone, and expires on fixed limits. Photos from the
 * capture page are accepted only for paths the Hub itself issued during the pairing.
 */
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

const ENGINE_PATH = path.join(__dirname, '..', 'assets', 'js', 'pairing-engine.js');
const PE = require('../assets/js/pairing-engine.js');

const HEX32 = /^[0-9a-f]{32}$/;
const ID_A = '0123456789abcdef0123456789abcdef';
const NONCE_1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const NONCE_2 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const T0 = 1_700_000_000_000;
const PREFIX = 'https://example-project.supabase.co/storage/v1/object/public/sop-media/';

describe('module shape', () => {
    test('exports via module.exports and attaches the same object to window.PairingEngine', () => {
        expect(typeof PE).toBe('object');
        expect(window.PairingEngine).toBe(PE);
    });

    test('limit constants match the approved values', () => {
        expect(PE.UNCLAIMED_TTL_MS).toBe(10 * 60 * 1000);
        expect(PE.CLAIMED_MAX_MS).toBe(4 * 60 * 60 * 1000);
        expect(PE.MAX_UPLOAD_PERMISSIONS).toBe(50);
    });

    test('message names match the Hub-to-phone contract', () => {
        expect(PE.MESSAGES).toEqual({
            PAIRING_ACK: 'PAIRING_ACK',
            PAIRING_REFUSED: 'PAIRING_REFUSED',
            UPLOAD_PERMISSION_REQUEST: 'UPLOAD_PERMISSION_REQUEST',
            UPLOAD_PERMISSION: 'UPLOAD_PERMISSION'
        });
        expect(Object.isFrozen(PE.MESSAGES)).toBe(true);
    });

    test('the exported API object is frozen', () => {
        expect(Object.isFrozen(PE)).toBe(true);
    });
});

describe('source checks', () => {
    const src = fs.readFileSync(ENGINE_PATH, 'utf8');

    test('never uses Math.random', () => {
        expect(src).not.toMatch(/Math\.random/);
    });

    test('never reads account or sign-in data', () => {
        expect(src).not.toMatch(/currentUser|getSession|getUser|accessToken|access_token|refreshToken|localStorage/);
    });

    test('has no var declarations', () => {
        expect(src).not.toMatch(/(^|[^\w.])var\s/m);
    });

    test('draws the QR locally (no third-party QR service)', () => {
        expect(src).not.toMatch(/qrserver|chart\.googleapis|https?:\/\//);
    });
});

describe('randomHex / generatePairingId / isValidPairingId', () => {
    test('generates 32 lowercase hex characters from the injected source', () => {
        const id = PE.generatePairingId(webcrypto);
        expect(id).toMatch(HEX32);
    });

    test('2000 generated ids are unique', () => {
        const seen = new Set();
        for (let i = 0; i < 2000; i++) seen.add(PE.generatePairingId(webcrypto));
        expect(seen.size).toBe(2000);
    });

    test('maps bytes to hex deterministically (two hex characters per byte)', () => {
        const fixed = { getRandomValues: (buf) => { for (let i = 0; i < buf.length; i++) buf[i] = i === 0 ? 0x0f : 0xa0; return buf; } };
        expect(PE.generatePairingId(fixed)).toBe('0f' + 'a0'.repeat(15));
        expect(PE.randomHex(fixed, 4)).toBe('0fa0a0a0');
    });

    test('fails closed when the random source is missing or broken', () => {
        expect(() => PE.generatePairingId()).toThrow();
        expect(() => PE.generatePairingId(null)).toThrow();
        expect(() => PE.generatePairingId({})).toThrow();
        expect(() => PE.generatePairingId({ getRandomValues: 'nope' })).toThrow();
        expect(() => PE.generatePairingId({ getRandomValues: () => new Uint8Array(8) })).toThrow();
        expect(() => PE.generatePairingId({ getRandomValues: () => null })).toThrow();
        expect(() => PE.generatePairingId({ getRandomValues: () => { throw new Error('boom'); } })).toThrow();
        expect(() => PE.generatePairingId({ getRandomValues: () => [1, 2, 3] })).toThrow();
    });

    test('randomHex rejects bad byte counts', () => {
        expect(() => PE.randomHex(webcrypto, 0)).toThrow();
        expect(() => PE.randomHex(webcrypto, -1)).toThrow();
        expect(() => PE.randomHex(webcrypto, 1.5)).toThrow();
        expect(() => PE.randomHex(webcrypto, 70000)).toThrow();
        expect(PE.randomHex(webcrypto, 4)).toMatch(/^[0-9a-f]{8}$/);
    });

    test('never calls Math.random', () => {
        const spy = jest.spyOn(Math, 'random');
        PE.generatePairingId(webcrypto);
        PE.generateDeviceNonce(webcrypto);
        PE.randomHex(webcrypto, 4);
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    test('isValidPairingId accepts exactly 32 lowercase hex', () => {
        expect(PE.isValidPairingId(ID_A)).toBe(true);
        expect(PE.isValidPairingId(PE.generatePairingId(webcrypto))).toBe(true);
    });

    test.each([
        ['uppercase', ID_A.toUpperCase()],
        ['31 chars', ID_A.slice(1)],
        ['33 chars', ID_A + 'a'],
        ['non-hex', 'g' + ID_A.slice(1)],
        ['path pieces', '../' + ID_A.slice(3)],
        ['slash', ID_A.slice(0, 16) + '/' + ID_A.slice(17)],
        ['leading space', ' ' + ID_A.slice(1)],
        ['trailing newline', ID_A.slice(1) + '\n'],
        ['empty', ''],
    ])('isValidPairingId rejects %s', (_label, value) => {
        expect(PE.isValidPairingId(value)).toBe(false);
    });

    test.each([[null], [undefined], [123], [{}], [[ID_A]]])('isValidPairingId rejects non-string %p', (value) => {
        expect(PE.isValidPairingId(value)).toBe(false);
    });
});

describe('generateDeviceNonce / isValidDeviceNonce', () => {
    test('generates a 32-hex device nonce and validates it', () => {
        const n = PE.generateDeviceNonce(webcrypto);
        expect(n).toMatch(HEX32);
        expect(PE.isValidDeviceNonce(n)).toBe(true);
    });

    test('fails closed without a random source', () => {
        expect(() => PE.generateDeviceNonce()).toThrow();
    });

    test('rejects bad nonces', () => {
        expect(PE.isValidDeviceNonce(NONCE_1.toUpperCase())).toBe(false);
        expect(PE.isValidDeviceNonce(NONCE_1.slice(1))).toBe(false);
        expect(PE.isValidDeviceNonce(null)).toBe(false);
        expect(PE.isValidDeviceNonce(42)).toBe(false);
    });
});

describe('pairing lifecycle', () => {
    test('createPairing returns a fresh waiting pairing', () => {
        const p = PE.createPairing(ID_A, T0);
        expect(p).toEqual({ id: ID_A, createdAt: T0, claimedAt: null, deviceNonce: null, permissionsIssued: 0 });
        expect(PE.pairingState(p, T0)).toBe('waiting');
    });

    test('createPairing refuses an invalid id or time', () => {
        expect(() => PE.createPairing('abc', T0)).toThrow();
        expect(() => PE.createPairing(ID_A.toUpperCase(), T0)).toThrow();
        expect(() => PE.createPairing(ID_A, NaN)).toThrow();
        expect(() => PE.createPairing(ID_A, '1')).toThrow();
    });

    test('unclaimed boundary: 599,999 ms is waiting, 600,000 ms is expired', () => {
        const p = PE.createPairing(ID_A, T0);
        expect(PE.pairingState(p, T0 + 599_999)).toBe('waiting');
        expect(PE.pairingState(p, T0 + 600_000)).toBe('expired');
    });

    test('pairingState treats bad input as expired', () => {
        expect(PE.pairingState(null, T0)).toBe('expired');
        expect(PE.pairingState({}, T0)).toBe('expired');
        expect(PE.pairingState(PE.createPairing(ID_A, T0), NaN)).toBe('expired');
    });

    test('first valid claim wins and does not mutate the input', () => {
        const p = PE.createPairing(ID_A, T0);
        const r = PE.claimPairing(p, NONCE_1, T0 + 1000);
        expect(r.ok).toBe(true);
        expect(r.reclaimed).toBe(false);
        expect(r.pairing.deviceNonce).toBe(NONCE_1);
        expect(r.pairing.claimedAt).toBe(T0 + 1000);
        expect(PE.pairingState(r.pairing, T0 + 1000)).toBe('claimed');
        expect(p.deviceNonce).toBeNull();
    });

    test('the same device may re-claim after a reconnect, keeping the original claim time', () => {
        const first = PE.claimPairing(PE.createPairing(ID_A, T0), NONCE_1, T0 + 1000).pairing;
        const again = PE.claimPairing(first, NONCE_1, T0 + 50_000);
        expect(again.ok).toBe(true);
        expect(again.reclaimed).toBe(true);
        expect(again.pairing.claimedAt).toBe(T0 + 1000);
    });

    test('a claimed pairing stays claimed past the unclaimed limit', () => {
        const claimed = PE.claimPairing(PE.createPairing(ID_A, T0), NONCE_1, T0 + 1000).pairing;
        expect(PE.pairingState(claimed, T0 + 60 * 60 * 1000)).toBe('claimed');
    });

    test('a different device is refused with a reason', () => {
        const claimed = PE.claimPairing(PE.createPairing(ID_A, T0), NONCE_1, T0 + 1000).pairing;
        const r = PE.claimPairing(claimed, NONCE_2, T0 + 2000);
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('claimed_by_other');
        expect(r.pairing).toBe(claimed);
    });

    test('a claim after the unclaimed limit is refused', () => {
        const p = PE.createPairing(ID_A, T0);
        const r = PE.claimPairing(p, NONCE_1, T0 + PE.UNCLAIMED_TTL_MS);
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('expired');
    });

    test('a claimed pairing expires at the 4-hour cap and cannot be re-claimed', () => {
        const claimed = PE.claimPairing(PE.createPairing(ID_A, T0), NONCE_1, T0 + 1000).pairing;
        expect(PE.pairingState(claimed, T0 + 1000 + PE.CLAIMED_MAX_MS - 1)).toBe('claimed');
        expect(PE.pairingState(claimed, T0 + 1000 + PE.CLAIMED_MAX_MS)).toBe('expired');
        const r = PE.claimPairing(claimed, NONCE_1, T0 + 1000 + PE.CLAIMED_MAX_MS);
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('expired');
    });

    test('an invalid nonce is refused', () => {
        const p = PE.createPairing(ID_A, T0);
        for (const bad of [null, '', 'abc', NONCE_1.toUpperCase(), 7]) {
            const r = PE.claimPairing(p, bad, T0 + 1);
            expect(r.ok).toBe(false);
            expect(r.reason).toBe('invalid_nonce');
        }
    });

    test('an invalid pairing object is refused', () => {
        const r = PE.claimPairing(null, NONCE_1, T0);
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('invalid_pairing');
    });
});

describe('upload permission counter', () => {
    const claimedAt = (t) => PE.claimPairing(PE.createPairing(ID_A, T0), NONCE_1, t).pairing;

    test('refuses before the pairing is claimed', () => {
        const r = PE.consumeUploadPermission(PE.createPairing(ID_A, T0), T0 + 1);
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('not_claimed');
    });

    test('refuses after expiry', () => {
        const p = claimedAt(T0 + 1);
        const r = PE.consumeUploadPermission(p, T0 + 1 + PE.CLAIMED_MAX_MS);
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('not_claimed');
    });

    test('enforces the cap of 50 and counts down', () => {
        let p = claimedAt(T0 + 1);
        expect(PE.uploadPermissionsLeft(p)).toBe(50);
        for (let i = 0; i < 50; i++) {
            const r = PE.consumeUploadPermission(p, T0 + 2);
            expect(r.ok).toBe(true);
            expect(r.pairing.permissionsIssued).toBe(i + 1);
            p = r.pairing;
        }
        expect(PE.uploadPermissionsLeft(p)).toBe(0);
        const over = PE.consumeUploadPermission(p, T0 + 3);
        expect(over.ok).toBe(false);
        expect(over.reason).toBe('limit_reached');
        expect(over.pairing).toBe(p);
    });

    test('does not mutate the input pairing', () => {
        const p = claimedAt(T0 + 1);
        PE.consumeUploadPermission(p, T0 + 2);
        expect(p.permissionsIssued).toBe(0);
    });

    test('uploadPermissionsLeft is 0 for bad input', () => {
        expect(PE.uploadPermissionsLeft(null)).toBe(0);
    });
});

describe('buildPairingUrl / parsePairingIdFromHash', () => {
    test('puts the id only in the fragment', () => {
        const url = PE.buildPairingUrl({ base: 'https://neogleamz.github.io', page: 'tools/remote-capture.html', id: ID_A });
        expect(url).toBe(`https://neogleamz.github.io/tools/remote-capture.html#${ID_A}`);
        const [beforeHash, afterHash] = url.split('#');
        expect(beforeHash).not.toContain(ID_A);
        expect(afterHash).toBe(ID_A);
    });

    test('handles a trailing slash on base and a leading slash on page', () => {
        const a = PE.buildPairingUrl({ base: 'http://127.0.0.1:5500/', page: 'tools/remote-scanner.html', id: ID_A });
        const b = PE.buildPairingUrl({ base: 'http://127.0.0.1:5500', page: '/tools/remote-scanner.html', id: ID_A });
        expect(a).toBe(`http://127.0.0.1:5500/tools/remote-scanner.html#${ID_A}`);
        expect(b).toBe(a);
    });

    test('keeps a base path', () => {
        const url = PE.buildPairingUrl({ base: 'https://example.com/hub/', page: 'tools/remote-scanner.html', id: ID_A });
        expect(url).toBe(`https://example.com/hub/tools/remote-scanner.html#${ID_A}`);
    });

    test('encodes params into the query and skips empty values', () => {
        const url = PE.buildPairingUrl({
            base: 'https://neogleamz.github.io',
            page: 'tools/remote-scanner.html',
            id: ID_A,
            params: { item: 'A&B =#?', n: 3, skip: null, gone: undefined }
        });
        expect(url).toBe(`https://neogleamz.github.io/tools/remote-scanner.html?item=A%26B%20%3D%23%3F&n=3#${ID_A}`);
        expect(url.split('#')[0]).not.toContain(ID_A);
    });

    test('refuses to put the id into a param', () => {
        expect(() => PE.buildPairingUrl({ base: 'https://neogleamz.github.io', page: 'tools/a.html', id: ID_A, params: { x: ID_A } })).toThrow();
        expect(() => PE.buildPairingUrl({ base: 'https://neogleamz.github.io', page: 'tools/a.html', id: ID_A, params: { x: 'pre' + ID_A } })).toThrow();
    });

    test('refuses bad input', () => {
        const ok = { base: 'https://neogleamz.github.io', page: 'tools/a.html', id: ID_A };
        expect(() => PE.buildPairingUrl({ ...ok, id: 'short' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, base: 'javascript:alert(1)' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, base: 'ftp://x.example' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, base: 'https://x.example/?q=1' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, base: 'https://x.example/#f' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, page: '../secret.html' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, page: 'https://evil.example/a.html' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, page: '//evil.example/a.html' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, page: 'tools/a.html?x=1' })).toThrow();
        expect(() => PE.buildPairingUrl({ ...ok, page: '' })).toThrow();
        expect(() => PE.buildPairingUrl()).toThrow();
    });

    test('parsePairingIdFromHash returns the id for "#<id>"', () => {
        expect(PE.parsePairingIdFromHash('#' + ID_A)).toBe(ID_A);
    });

    test.each([
        ['no hash sign', ID_A],
        ['empty', ''],
        ['just hash', '#'],
        ['uppercase', '#' + ID_A.toUpperCase()],
        ['too short', '#' + ID_A.slice(1)],
        ['extra chars', '#' + ID_A + '&x=1'],
        ['double hash', '##' + ID_A],
        ['key=value', '#id=' + ID_A],
        ['encoded', '#' + encodeURIComponent('<' + ID_A.slice(1))],
        ['null', null],
        ['number', 5],
    ])('parsePairingIdFromHash rejects %s', (_label, value) => {
        expect(PE.parsePairingIdFromHash(value)).toBeNull();
    });

    test('round trip: the parser reads back what the builder wrote', () => {
        const id = PE.generatePairingId(webcrypto);
        const url = PE.buildPairingUrl({ base: 'https://neogleamz.github.io/', page: 'tools/remote-capture.html', id, params: { a: 'b' } });
        expect(PE.parsePairingIdFromHash(new URL(url).hash)).toBe(id);
    });
});

describe('sanitizeMediaFolder', () => {
    test.each([[''], ['a'], ['a/b_c-1'], ['SOP_Media/Station-2/step_10']])('accepts %p', (value) => {
        expect(PE.sanitizeMediaFolder(value)).toBe(value);
    });

    test.each([
        ['dot-dot', '..'],
        ['single dot', '.'],
        ['traversal in middle', 'a/../b'],
        ['leading slash', '/a'],
        ['trailing slash', 'a/'],
        ['double slash', 'a//b'],
        ['backslash', 'a\\b'],
        ['space', 'a b'],
        ['encoded dot', '%2e%2e'],
        ['encoded in segment', 'a/%2e'],
        ['control character', 'a\u0000b'],
        ['newline', 'a\nb'],
        ['tab', 'a\tb'],
        ['dot in name', 'a.b'],
        ['unicode', 'café'],
        ['very long', 'a'.repeat(300)],
        ['very long segments', Array(40).fill('abcdefgh').join('/')],
        ['quote', 'a"b'],
        ['angle', '<a>'],
    ])('rejects %s', (_label, value) => {
        expect(PE.sanitizeMediaFolder(value)).toBeNull();
    });

    test.each([[null], [undefined], [5], [{}], [['a']]])('rejects non-string %p', (value) => {
        expect(PE.sanitizeMediaFolder(value)).toBeNull();
    });
});

describe('buildCaptureFileName / buildCapturePath', () => {
    test('builds remote-<ms>-<8 hex>.jpg', () => {
        expect(PE.buildCaptureFileName(T0, 'deadbeef')).toBe(`remote-${T0}-deadbeef.jpg`);
        expect(PE.buildCaptureFileName(0, '00000000')).toBe('remote-0-00000000.jpg');
    });

    test('pattern check matches what the builder writes', () => {
        expect(PE.isValidCaptureFileName(PE.buildCaptureFileName(T0, 'deadbeef'))).toBe(true);
        expect(PE.isValidCaptureFileName('remote-1-DEADBEEF.jpg')).toBe(false);
        expect(PE.isValidCaptureFileName('../remote-1-deadbeef.jpg')).toBe(false);
        expect(PE.isValidCaptureFileName('remote-1-deadbeef.jpg.exe')).toBe(false);
        expect(PE.isValidCaptureFileName(null)).toBe(false);
    });

    test('never contains caller text: refuses anything but a time and 8 lowercase hex', () => {
        expect(() => PE.buildCaptureFileName(T0, '../x')).toThrow();
        expect(() => PE.buildCaptureFileName(T0, 'DEADBEEF')).toThrow();
        expect(() => PE.buildCaptureFileName(T0, 'deadbee')).toThrow();
        expect(() => PE.buildCaptureFileName(T0, 'deadbeef0')).toThrow();
        expect(() => PE.buildCaptureFileName(T0, 12345678)).toThrow();
        expect(() => PE.buildCaptureFileName(-1, 'deadbeef')).toThrow();
        expect(() => PE.buildCaptureFileName(1.5, 'deadbeef')).toThrow();
        expect(() => PE.buildCaptureFileName('123', 'deadbeef')).toThrow();
        expect(() => PE.buildCaptureFileName(NaN, 'deadbeef')).toThrow();
    });

    test('buildCapturePath joins folder and file', () => {
        const f = PE.buildCaptureFileName(T0, 'deadbeef');
        expect(PE.buildCapturePath('a/b_c-1', f)).toBe(`a/b_c-1/${f}`);
        expect(PE.buildCapturePath('', f)).toBe(f);
    });

    test('buildCapturePath returns null for a bad folder or a file name the builder did not make', () => {
        const f = PE.buildCaptureFileName(T0, 'deadbeef');
        expect(PE.buildCapturePath('../x', f)).toBeNull();
        expect(PE.buildCapturePath('a/', f)).toBeNull();
        expect(PE.buildCapturePath(null, f)).toBeNull();
        expect(PE.buildCapturePath('a', 'evil.jpg')).toBeNull();
        expect(PE.buildCapturePath('a', '../' + f)).toBeNull();
        expect(PE.buildCapturePath('a', null)).toBeNull();
    });
});

describe('issuedPathFromMediaUrl / isIssuedMediaUrl', () => {
    const f = `remote-${T0}-deadbeef.jpg`;
    const issued = [`sop/step_1/${f}`, f];

    test('accepts a URL whose path equals an issued path under the exact prefix', () => {
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], issued, PREFIX)).toBe(true);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[1], issued, PREFIX)).toBe(true);
        expect(PE.issuedPathFromMediaUrl(PREFIX + issued[0], issued, PREFIX)).toBe(issued[0]);
    });

    test('accepts a Set of issued paths and a prefix without trailing slash', () => {
        const set = new Set(issued);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], set, PREFIX.slice(0, -1))).toBe(true);
    });

    test.each([
        ['path not issued', PREFIX + 'sop/step_1/remote-1-00000000.jpg'],
        ['look-alike host', PREFIX.replace('supabase.co', 'supabase.co.evil.example') + issued[0]],
        ['look-alike host prefix', PREFIX.replace('https://', 'https://evil') + issued[0]],
        ['http downgrade', PREFIX.replace('https://', 'http://') + issued[0]],
        ['other bucket', PREFIX.replace('sop-media', 'other') + issued[0]],
        ['query string', PREFIX + issued[0] + '?x=../../a'],
        ['query string changing path', PREFIX + 'x?/' + issued[0]],
        ['fragment', PREFIX + issued[0] + '#x'],
        ['encoded dots', PREFIX + 'sop/%2e%2e/' + issued[0]],
        ['encoded slash', PREFIX + issued[0].replace('/', '%2F')],
        ['dot segments', PREFIX + 'sop/../' + issued[0]],
        ['backslash', PREFIX + issued[0].replace('/', '\\')],
        ['suffix', PREFIX + issued[0] + 'x'],
        ['prefix only', PREFIX],
        ['empty', ''],
    ])('rejects %s', (_label, url) => {
        expect(PE.isIssuedMediaUrl(url, issued, PREFIX)).toBe(false);
        expect(PE.issuedPathFromMediaUrl(url, issued, PREFIX)).toBeNull();
    });

    test('rejects bad argument types', () => {
        expect(PE.isIssuedMediaUrl(null, issued, PREFIX)).toBe(false);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], null, PREFIX)).toBe(false);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], 'sop', PREFIX)).toBe(false);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], issued, '')).toBe(false);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], issued, null)).toBe(false);
        expect(PE.isIssuedMediaUrl(PREFIX + issued[0], issued, 'javascript:x/')).toBe(false);
    });
});

describe('renderQrToImage', () => {
    const DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

    function makeImg(src) {
        const img = document.createElement('img');
        if (src) img.src = src;
        return img;
    }

    test('sets the image source to the data URL from the QR library', async () => {
        const img = makeImg();
        const lib = { toDataURL: jest.fn(() => Promise.resolve(DATA_URL)) };
        const onError = jest.fn();
        const ok = await PE.renderQrToImage(img, 'https://neogleamz.github.io/tools/a.html#' + ID_A, 240, onError, lib);
        expect(ok).toBe(true);
        expect(img.getAttribute('src')).toBe(DATA_URL);
        expect(onError).not.toHaveBeenCalled();
        expect(lib.toDataURL).toHaveBeenCalledTimes(1);
        const [text, opts] = lib.toDataURL.mock.calls[0];
        expect(text).toContain(ID_A);
        expect(opts.width).toBe(240);
    });

    test('falls back to window.QRCode when no library is passed', async () => {
        const img = makeImg();
        window.QRCode = { toDataURL: jest.fn(() => Promise.resolve(DATA_URL)) };
        try {
            const ok = await PE.renderQrToImage(img, 'text', 200, jest.fn());
            expect(ok).toBe(true);
            expect(img.getAttribute('src')).toBe(DATA_URL);
        } finally {
            delete window.QRCode;
        }
    });

    test('a missing library calls the error callback and leaves no stale image', async () => {
        const img = makeImg('data:image/png;base64,OLD');
        const onError = jest.fn();
        const ok = await PE.renderQrToImage(img, 'text', 200, onError, null);
        expect(ok).toBe(false);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
        expect(img.hasAttribute('src')).toBe(false);
    });

    test('a library without toDataURL calls the error callback', async () => {
        const img = makeImg('data:image/png;base64,OLD');
        const onError = jest.fn();
        expect(await PE.renderQrToImage(img, 'text', 200, onError, {})).toBe(false);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(img.hasAttribute('src')).toBe(false);
    });

    test('a rejected promise calls the error callback and leaves no stale image', async () => {
        const img = makeImg('data:image/png;base64,OLD');
        const onError = jest.fn();
        const lib = { toDataURL: () => Promise.reject(new Error('qr failed')) };
        expect(await PE.renderQrToImage(img, 'text', 200, onError, lib)).toBe(false);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(img.hasAttribute('src')).toBe(false);
    });

    test('a library that throws synchronously calls the error callback', async () => {
        const img = makeImg();
        const onError = jest.fn();
        const lib = { toDataURL: () => { throw new Error('sync'); } };
        expect(await PE.renderQrToImage(img, 'text', 200, onError, lib)).toBe(false);
        expect(onError).toHaveBeenCalledTimes(1);
    });

    test('a result that is not an image data URL is refused', async () => {
        const img = makeImg();
        const onError = jest.fn();
        const lib = { toDataURL: () => Promise.resolve('javascript:alert(1)') };
        expect(await PE.renderQrToImage(img, 'text', 200, onError, lib)).toBe(false);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(img.hasAttribute('src')).toBe(false);
    });

    test('bad element or text calls the error callback without touching the library', async () => {
        const lib = { toDataURL: jest.fn(() => Promise.resolve(DATA_URL)) };
        const onError = jest.fn();
        expect(await PE.renderQrToImage(null, 'text', 200, onError, lib)).toBe(false);
        expect(await PE.renderQrToImage(makeImg(), '', 200, onError, lib)).toBe(false);
        expect(await PE.renderQrToImage(makeImg(), 42, 200, onError, lib)).toBe(false);
        expect(onError).toHaveBeenCalledTimes(3);
        expect(lib.toDataURL).not.toHaveBeenCalled();
    });

    test('works without an error callback', async () => {
        const img = makeImg();
        await expect(PE.renderQrToImage(img, 'text', 200, undefined, null)).resolves.toBe(false);
    });

    test('a bad size falls back to the default', async () => {
        const lib = { toDataURL: jest.fn(() => Promise.resolve(DATA_URL)) };
        await PE.renderQrToImage(makeImg(), 'text', 'huge', jest.fn(), lib);
        await PE.renderQrToImage(makeImg(), 'text', 5, jest.fn(), lib);
        await PE.renderQrToImage(makeImg(), 'text', 99999, jest.fn(), lib);
        expect(lib.toDataURL.mock.calls[0][1].width).toBe(PE.QR_DEFAULT_SIZE);
        expect(lib.toDataURL.mock.calls[1][1].width).toBe(PE.QR_DEFAULT_SIZE);
        expect(lib.toDataURL.mock.calls[2][1].width).toBe(PE.QR_DEFAULT_SIZE);
    });

    test('a later draw wins over an earlier one that finishes last', async () => {
        const img = makeImg();
        let resolveFirst;
        const lib = {
            toDataURL: jest.fn()
                .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
                .mockImplementationOnce(() => Promise.resolve('data:image/png;base64,NEW'))
        };
        const first = PE.renderQrToImage(img, 'old', 200, jest.fn(), lib);
        const second = PE.renderQrToImage(img, 'new', 200, jest.fn(), lib);
        expect(await second).toBe(true);
        resolveFirst('data:image/png;base64,OLD');
        expect(await first).toBe(false);
        expect(img.getAttribute('src')).toBe('data:image/png;base64,NEW');
    });
});
