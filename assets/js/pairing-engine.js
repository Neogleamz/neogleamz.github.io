/**
 * pairing-engine.js - pure helpers for the Hub-to-phone pairing tools
 * (PACKERZ packing camera and STOCKPILEZ cycle count, plus the two phone pages under tools/).
 *
 * Every pairing uses a fresh random one-time id (16 bytes from the caller's secure random
 * source, shown as 32 lowercase hex). The id travels only in the QR link's fragment, the QR is
 * drawn locally, the first phone to complete the handshake claims the pairing, and fixed limits
 * end it. Photos from the capture page are accepted only for paths the Hub issued itself.
 *
 * Classic browser script (no dependencies): attaches to window.PairingEngine and, under Jest or
 * Node, exports the same frozen object through module.exports.
 * Plan: docs/plans/fix-security-must-fix-pass2.md (Approach S1, design item 1).
 */
(function (root) {
    'use strict';

    /** An unclaimed pairing expires after 10 minutes. */
    const UNCLAIMED_TTL_MS = 10 * 60 * 1000;
    /** A claimed pairing ends after 4 hours at the latest (measured from the first claim). */
    const CLAIMED_MAX_MS = 4 * 60 * 60 * 1000;
    /** At most 50 one-file upload permissions per pairing. */
    const MAX_UPLOAD_PERMISSIONS = 50;
    /** Default QR image size in pixels, used when the caller passes no usable size. */
    const QR_DEFAULT_SIZE = 256;
    const QR_MIN_SIZE = 64;
    const QR_MAX_SIZE = 1024;

    const ID_BYTES = 16;
    const MAX_RANDOM_BYTES = 65536;

    /** Broadcast event names of the Hub-to-phone message contract. */
    const MESSAGES = Object.freeze({
        PAIRING_ACK: 'PAIRING_ACK',
        PAIRING_REFUSED: 'PAIRING_REFUSED',
        UPLOAD_PERMISSION_REQUEST: 'UPLOAD_PERMISSION_REQUEST',
        UPLOAD_PERMISSION: 'UPLOAD_PERMISSION'
    });

    const HEX32_RE = /^[0-9a-f]{32}$/;
    const HEX8_RE = /^[0-9a-f]{8}$/;
    const HASH_ID_RE = /^#([0-9a-f]{32})$/;
    const FOLDER_RE = /^[A-Za-z0-9_-]{1,64}(\/[A-Za-z0-9_-]{1,64})*$/;
    const FOLDER_MAX_LEN = 200;
    const CAPTURE_NAME_RE = /^remote-(0|[1-9][0-9]{0,15})-[0-9a-f]{8}\.jpg$/;
    const BASE_RE = /^https?:\/\/[^\s/?#\\@]+(\/[^\s?#\\]*)?$/;
    const PAGE_RE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9]+)*(\/[A-Za-z0-9_-]+(\.[A-Za-z0-9]+)*)*$/;
    const PARAM_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
    const PREFIX_RE = /^https?:\/\/[^\s/?#\\@%]+\/[^\s?#\\%]*$/;
    const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

    function isSafeNonNegativeInt(n) {
        return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    }

    function isFiniteNumber(n) {
        return typeof n === 'number' && Number.isFinite(n);
    }

    // ---------------------------------------------------------------- random ids

    /**
     * Returns byteCount random bytes as lowercase hex, two characters per byte.
     * cryptoLike must offer getRandomValues (the browser's window.crypto, or Node's webcrypto).
     * Throws when the source is missing, throws, or returns fewer bytes than asked; there is no
     * weaker fallback.
     */
    function randomHex(cryptoLike, byteCount) {
        if (!Number.isInteger(byteCount) || byteCount < 1 || byteCount > MAX_RANDOM_BYTES) {
            throw new RangeError('PairingEngine: byteCount must be an integer from 1 to 65536');
        }
        if (!cryptoLike || typeof cryptoLike.getRandomValues !== 'function') {
            throw new Error('PairingEngine: no secure random source available');
        }
        const buf = new Uint8Array(byteCount);
        const out = cryptoLike.getRandomValues(buf);
        if (!out || typeof out.length !== 'number' || out.length !== byteCount || typeof out.BYTES_PER_ELEMENT !== 'number' || out.BYTES_PER_ELEMENT !== 1) {
            throw new Error('PairingEngine: secure random source returned an unexpected result');
        }
        let hex = '';
        for (let i = 0; i < byteCount; i++) {
            const b = out[i];
            if (!Number.isInteger(b) || b < 0 || b > 255) {
                throw new Error('PairingEngine: secure random source returned an unexpected result');
            }
            hex += (b < 16 ? '0' : '') + b.toString(16);
        }
        return hex;
    }

    /** A fresh one-time pairing id: 32 lowercase hex characters (128 random bits). */
    function generatePairingId(cryptoLike) {
        return randomHex(cryptoLike, ID_BYTES);
    }

    /** True only for exactly 32 lowercase hex characters. */
    function isValidPairingId(s) {
        return typeof s === 'string' && HEX32_RE.test(s);
    }

    /** A per-tab device nonce for the phone pages: 32 lowercase hex characters. */
    function generateDeviceNonce(cryptoLike) {
        return randomHex(cryptoLike, ID_BYTES);
    }

    /** True only for exactly 32 lowercase hex characters. */
    function isValidDeviceNonce(s) {
        return typeof s === 'string' && HEX32_RE.test(s);
    }

    // ---------------------------------------------------------------- lifecycle

    /**
     * Creates a new, unclaimed pairing record. Throws on an invalid id or time.
     * @returns {{id:string, createdAt:number, claimedAt:null, deviceNonce:null, permissionsIssued:number}}
     */
    function createPairing(id, nowMs) {
        if (!isValidPairingId(id)) throw new TypeError('PairingEngine: invalid pairing id');
        if (!isFiniteNumber(nowMs)) throw new TypeError('PairingEngine: invalid time');
        return { id: id, createdAt: nowMs, claimedAt: null, deviceNonce: null, permissionsIssued: 0 };
    }

    function isPairingShape(p) {
        return !!p && typeof p === 'object' && isValidPairingId(p.id) && isFiniteNumber(p.createdAt) &&
            (p.claimedAt === null || isFiniteNumber(p.claimedAt)) &&
            (p.deviceNonce === null || isValidDeviceNonce(p.deviceNonce));
    }

    /**
     * 'waiting' (unclaimed, inside the 10-minute window), 'claimed' (inside the 4-hour cap) or
     * 'expired'. Anything malformed counts as 'expired'.
     */
    function pairingState(pairing, nowMs) {
        if (!isPairingShape(pairing) || !isFiniteNumber(nowMs)) return 'expired';
        if (pairing.claimedAt === null || pairing.deviceNonce === null) {
            return nowMs - pairing.createdAt < UNCLAIMED_TTL_MS ? 'waiting' : 'expired';
        }
        return nowMs - pairing.claimedAt < CLAIMED_MAX_MS ? 'claimed' : 'expired';
    }

    /**
     * The first valid claim wins. The same device (same nonce) may claim again after a reconnect;
     * the original claim time is kept so the 4-hour cap is not extended. A different device, an
     * expired pairing or an invalid nonce is refused. The input pairing is never changed.
     * @returns {{ok:true, pairing:object, reclaimed:boolean} | {ok:false, pairing:any, reason:'invalid_pairing'|'invalid_nonce'|'expired'|'claimed_by_other'}}
     */
    function claimPairing(pairing, deviceNonce, nowMs) {
        if (!isPairingShape(pairing)) return { ok: false, pairing: pairing, reason: 'invalid_pairing' };
        if (!isValidDeviceNonce(deviceNonce)) return { ok: false, pairing: pairing, reason: 'invalid_nonce' };
        const state = pairingState(pairing, nowMs);
        if (state === 'expired') return { ok: false, pairing: pairing, reason: 'expired' };
        if (state === 'claimed') {
            if (pairing.deviceNonce === deviceNonce) return { ok: true, pairing: pairing, reclaimed: true };
            return { ok: false, pairing: pairing, reason: 'claimed_by_other' };
        }
        const claimed = Object.assign({}, pairing, { claimedAt: nowMs, deviceNonce: deviceNonce });
        return { ok: true, pairing: claimed, reclaimed: false };
    }

    /** How many one-file upload permissions this pairing may still be given (0 for bad input). */
    function uploadPermissionsLeft(pairing) {
        if (!isPairingShape(pairing) || !isSafeNonNegativeInt(pairing.permissionsIssued)) return 0;
        return Math.max(0, MAX_UPLOAD_PERMISSIONS - pairing.permissionsIssued);
    }

    /**
     * Counts one upload permission against the pairing's cap. Only a claimed, unexpired pairing
     * qualifies. The input pairing is never changed.
     * @returns {{ok:true, pairing:object} | {ok:false, pairing:any, reason:'not_claimed'|'limit_reached'}}
     */
    function consumeUploadPermission(pairing, nowMs) {
        if (pairingState(pairing, nowMs) !== 'claimed') return { ok: false, pairing: pairing, reason: 'not_claimed' };
        if (uploadPermissionsLeft(pairing) <= 0) return { ok: false, pairing: pairing, reason: 'limit_reached' };
        return { ok: true, pairing: Object.assign({}, pairing, { permissionsIssued: pairing.permissionsIssued + 1 }) };
    }

    // ---------------------------------------------------------------- links

    /**
     * Builds the phone link: {base}/{page}[?params]#{id}. The id goes only in the fragment (which
     * browsers do not send to any web server) and may not appear in any param. Params with a null
     * or undefined value are skipped; keys and values are URI-encoded. Throws on bad input.
     * @param {{base:string, page:string, id:string, params?:Object<string, string|number|boolean|null|undefined>}} opts
     */
    function buildPairingUrl(opts) {
        if (!opts || typeof opts !== 'object') throw new TypeError('PairingEngine: options required');
        const base = opts.base;
        const page = opts.page;
        const id = opts.id;
        const params = opts.params;
        if (!isValidPairingId(id)) throw new TypeError('PairingEngine: invalid pairing id');
        if (typeof base !== 'string' || !BASE_RE.test(base)) throw new TypeError('PairingEngine: invalid base address');
        if (typeof page !== 'string') throw new TypeError('PairingEngine: invalid page');
        const cleanPage = page.charAt(0) === '/' && page.charAt(1) !== '/' ? page.slice(1) : page;
        if (!PAGE_RE.test(cleanPage)) throw new TypeError('PairingEngine: invalid page');
        const cleanBase = base.replace(/\/+$/, '');

        const parts = [];
        if (params !== undefined && params !== null) {
            if (typeof params !== 'object' || Array.isArray(params)) throw new TypeError('PairingEngine: params must be an object');
            Object.keys(params).forEach(function (key) {
                const value = params[key];
                if (value === null || value === undefined) return;
                if (!PARAM_KEY_RE.test(key)) throw new TypeError('PairingEngine: invalid param name');
                if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
                    throw new TypeError('PairingEngine: invalid param value');
                }
                const text = String(value);
                if (text.indexOf(id) !== -1) throw new Error('PairingEngine: the pairing id belongs in the fragment only');
                parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(text));
            });
        }
        return cleanBase + '/' + cleanPage + (parts.length ? '?' + parts.join('&') : '') + '#' + id;
    }

    /** Reads the pairing id from a location hash of the exact form "#<32 lowercase hex>"; else null. */
    function parsePairingIdFromHash(hash) {
        if (typeof hash !== 'string') return null;
        const m = HASH_ID_RE.exec(hash);
        return m ? m[1] : null;
    }

    // ---------------------------------------------------------------- media paths

    /**
     * Returns the folder unchanged when it is '' (the bucket root) or segments of letters,
     * numbers, '_' and '-' joined by single '/' (at most 64 characters per segment and 200 in
     * total); returns null for anything else. Note: '' is a valid result, so compare with null.
     */
    function sanitizeMediaFolder(folder) {
        if (typeof folder !== 'string') return null;
        if (folder === '') return '';
        if (folder.length > FOLDER_MAX_LEN || !FOLDER_RE.test(folder)) return null;
        return folder;
    }

    /** True for a file name of the exact form buildCaptureFileName writes. */
    function isValidCaptureFileName(name) {
        return typeof name === 'string' && CAPTURE_NAME_RE.test(name);
    }

    /**
     * Hub-chosen capture file name: remote-<ms>-<8 lowercase hex>.jpg. Takes no caller text;
     * throws unless nowMs is a non-negative safe integer and randomHex8 is 8 lowercase hex.
     */
    function buildCaptureFileName(nowMs, randomHex8) {
        if (!isSafeNonNegativeInt(nowMs)) throw new TypeError('PairingEngine: invalid time');
        if (typeof randomHex8 !== 'string' || !HEX8_RE.test(randomHex8)) throw new TypeError('PairingEngine: expected 8 lowercase hex characters');
        return 'remote-' + nowMs + '-' + randomHex8 + '.jpg';
    }

    /**
     * Joins a sanitized folder and a capture file name into a storage path ('' folder means the
     * bucket root). Returns null when either part fails its check.
     */
    function buildCapturePath(folder, fileName) {
        const cleanFolder = sanitizeMediaFolder(folder);
        if (cleanFolder === null || !isValidCaptureFileName(fileName)) return null;
        return cleanFolder === '' ? fileName : cleanFolder + '/' + fileName;
    }

    function isValidCapturePath(p) {
        if (typeof p !== 'string') return false;
        const slash = p.lastIndexOf('/');
        const folder = slash === -1 ? '' : p.slice(0, slash);
        const name = slash === -1 ? p : p.slice(slash + 1);
        return buildCapturePath(folder, name) === p;
    }

    function hasIssued(issuedPaths, p) {
        if (issuedPaths instanceof Set) return issuedPaths.has(p);
        if (Array.isArray(issuedPaths)) return issuedPaths.indexOf(p) !== -1;
        return false;
    }

    /**
     * Returns the storage path for a public media URL only when the URL is exactly
     * <publicPrefix><path>, the path has the capture-path shape (no query, fragment, encoding,
     * backslash or dot segments) and the path is one the Hub issued during this pairing
     * (issuedPaths: Array or Set). Returns null otherwise. A missing trailing '/' on the prefix
     * is added.
     */
    function issuedPathFromMediaUrl(url, issuedPaths, publicPrefix) {
        if (typeof url !== 'string' || typeof publicPrefix !== 'string' || !PREFIX_RE.test(publicPrefix)) return null;
        if (!(issuedPaths instanceof Set) && !Array.isArray(issuedPaths)) return null;
        const prefix = publicPrefix.charAt(publicPrefix.length - 1) === '/' ? publicPrefix : publicPrefix + '/';
        if (url.length <= prefix.length || url.slice(0, prefix.length) !== prefix) return null;
        const rest = url.slice(prefix.length);
        if (/[?#%\\]/.test(rest) || !isValidCapturePath(rest)) return null;
        return hasIssued(issuedPaths, rest) ? rest : null;
    }

    /** Boolean form of issuedPathFromMediaUrl. */
    function isIssuedMediaUrl(url, issuedPaths, publicPrefix) {
        return issuedPathFromMediaUrl(url, issuedPaths, publicPrefix) !== null;
    }

    // ---------------------------------------------------------------- QR (browser)

    const qrTokens = typeof WeakMap === 'function' ? new WeakMap() : null;

    /**
     * Draws a QR code for text into an <img> locally with the QR library's toDataURL (the library
     * pinned in index.html; qrLib defaults to window.QRCode). The old image is removed first, so a
     * failure never leaves a stale code on screen. On a missing library, a rejected or thrown
     * call, or a result that is not an image data URL, onError(err) is called. When a newer draw
     * starts on the same image, the older one is dropped silently. Never throws.
     * @returns {Promise<boolean>} true when the image now shows this QR code.
     */
    function renderQrToImage(imgEl, text, size, onError, qrLib) {
        const fail = function (msg, cause) {
            if (typeof onError === 'function') {
                const err = new Error('PairingEngine: ' + msg);
                if (cause !== undefined) err.cause = cause;
                try { onError(err); } catch (_e) { /* the caller's handler must not break the draw */ }
            }
            return false;
        };
        if (!imgEl || typeof imgEl.setAttribute !== 'function' || typeof imgEl.removeAttribute !== 'function') {
            return Promise.resolve(fail('no image element'));
        }
        const token = {};
        if (qrTokens) qrTokens.set(imgEl, token);
        const isCurrent = function () { return !qrTokens || qrTokens.get(imgEl) === token; };
        imgEl.removeAttribute('src');

        if (typeof text !== 'string' || text === '') return Promise.resolve(fail('no QR text'));
        const lib = qrLib !== undefined ? qrLib : (typeof root !== 'undefined' && root ? root.QRCode : undefined);
        if (!lib || typeof lib.toDataURL !== 'function') return Promise.resolve(fail('QR library not loaded'));
        const width = Number.isInteger(size) && size >= QR_MIN_SIZE && size <= QR_MAX_SIZE ? size : QR_DEFAULT_SIZE;

        let pending;
        try {
            pending = Promise.resolve(lib.toDataURL(text, { width: width, margin: 1, errorCorrectionLevel: 'M' }));
        } catch (err) {
            return Promise.resolve(isCurrent() ? fail('QR drawing failed', err) : false);
        }
        return pending.then(function (dataUrl) {
            if (!isCurrent()) return false;
            if (typeof dataUrl !== 'string' || !IMAGE_DATA_URL_RE.test(dataUrl)) return fail('QR library returned an unexpected result');
            imgEl.setAttribute('src', dataUrl);
            return true;
        }, function (err) {
            if (!isCurrent()) return false;
            imgEl.removeAttribute('src');
            return fail('QR drawing failed', err);
        });
    }

    // ---------------------------------------------------------------- server-checked links
    // Plan: docs/plans/fix-hub-followups-pass2.md (Builder A). The Hub registers each link with
    // the server before showing the QR code and removes it when the screen closes or renews.

    /** Link name prefixes for the two Hub-to-phone tools (cycle count, packing camera). */
    const LINK_TOPIC_PREFIXES = Object.freeze({
        cc: 'neogleamz-cc-sync-',
        camera: 'neogleamz-camera-sync-'
    });
    /** The only link names the server accepts: one of the prefixes plus a 32-hex pairing id. */
    const LINK_TOPIC_RE = /^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$/;
    /** Channel option for every link: opens it with server-checked access. */
    const LINK_CHANNEL_OPTIONS = Object.freeze({ config: Object.freeze({ private: true }) });
    /**
     * A fresh copy of the link channel option for each channel() call. The client library rewrites
     * the options object it is given, so it must never receive the frozen constant above.
     */
    function linkChannelOptions() {
        return { config: { private: true } };
    }
    /** Links older than this are cleared by the Hub when it registers a new one. */
    const LINK_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;

    /** Builds the link name for kind 'cc' or 'camera'; throws a TypeError on bad input. */
    function linkTopic(kind, id) {
        if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(LINK_TOPIC_PREFIXES, kind)) {
            throw new TypeError('PairingEngine: unknown link kind');
        }
        if (!isValidPairingId(id)) throw new TypeError('PairingEngine: invalid pairing id');
        return LINK_TOPIC_PREFIXES[kind] + id;
    }

    /** True only for a link name of exactly one of the two shapes. */
    function isValidLinkTopic(s) {
        return typeof s === 'string' && LINK_TOPIC_RE.test(s);
    }

    /**
     * Registers a link with the server (client: the database client, injected). First clears
     * links older than 24 hours (best effort: errors there are ignored), then inserts a row with
     * the topic only; the server sets the owner and the expiry. nowMs is optional (defaults to the
     * current time) and only sets the clean-up cutoff. Never throws.
     * @returns {Promise<{ok:true} | {ok:false, reason:'invalid_topic'|'failed'} | {ok:false, reason:'rejected', message:string}>}
     */
    async function registerLink(client, topic, nowMs) {
        if (!isValidLinkTopic(topic)) return { ok: false, reason: 'invalid_topic' };
        const now = isFiniteNumber(nowMs) ? nowMs : Date.now();
        try {
            const cutoff = new Date(now - LINK_CLEANUP_AGE_MS).toISOString();
            await client.from('phone_links').delete().lt('created_at', cutoff);
        } catch (_e) {
            // best-effort clean-up; the registration below decides the result
        }
        try {
            const res = await client.from('phone_links').insert({ topic: topic });
            if (!res || typeof res !== 'object') return { ok: false, reason: 'failed' };
            if (res.error) {
                const msg = res.error && typeof res.error.message === 'string' ? res.error.message : String(res.error);
                return { ok: false, reason: 'rejected', message: msg };
            }
            return { ok: true };
        } catch (_e) {
            return { ok: false, reason: 'failed' };
        }
    }

    /**
     * Removes a registered link (client injected). Callers may fire and forget. Never throws.
     * @returns {Promise<{ok:boolean}>}
     */
    async function revokeLink(client, topic) {
        if (!isValidLinkTopic(topic)) return { ok: false };
        try {
            const res = await client.from('phone_links').delete().eq('topic', topic);
            return { ok: !!res && typeof res === 'object' && !res.error };
        } catch (_e) {
            return { ok: false };
        }
    }

    // ---------------------------------------------------------------- save-count input bounds

    /** Largest quantity a phone save-count message may carry. */
    const AUDIT_QTY_MAX = 1000000;
    /** Longest notes text a phone save-count message may set. */
    const AUDIT_NOTES_MAX = 500;
    const DECIMAL_RE = /^[0-9]{1,7}(\.[0-9]{1,6})?$/;

    /**
     * A quantity from 0 to AUDIT_QTY_MAX (decimals allowed), or null. Accepts a number or a plain
     * decimal string ("7", "2.25"); refuses negatives, NaN, Infinity, blank, hex, exponent and
     * non-number values (booleans, arrays, objects).
     */
    function boundedAuditQuantity(v) {
        let n;
        if (typeof v === 'number') n = v;
        else if (typeof v === 'string' && DECIMAL_RE.test(v)) n = Number(v);
        else return null;
        if (!Number.isFinite(n) || n < 0 || n > AUDIT_QTY_MAX) return null;
        return n === 0 ? 0 : n;
    }

    /** Notes text cut to AUDIT_NOTES_MAX characters (never splitting a two-part character); '' for non-strings. */
    function boundedAuditNotes(s) {
        if (typeof s !== 'string') return '';
        if (s.length <= AUDIT_NOTES_MAX) return s;
        let out = s.slice(0, AUDIT_NOTES_MAX);
        const last = out.charCodeAt(out.length - 1);
        if (last >= 0xD800 && last <= 0xDBFF) out = out.slice(0, -1);
        return out;
    }

    const PairingEngine = Object.freeze({
        UNCLAIMED_TTL_MS: UNCLAIMED_TTL_MS,
        CLAIMED_MAX_MS: CLAIMED_MAX_MS,
        MAX_UPLOAD_PERMISSIONS: MAX_UPLOAD_PERMISSIONS,
        QR_DEFAULT_SIZE: QR_DEFAULT_SIZE,
        MESSAGES: MESSAGES,
        randomHex: randomHex,
        generatePairingId: generatePairingId,
        isValidPairingId: isValidPairingId,
        generateDeviceNonce: generateDeviceNonce,
        isValidDeviceNonce: isValidDeviceNonce,
        createPairing: createPairing,
        pairingState: pairingState,
        claimPairing: claimPairing,
        uploadPermissionsLeft: uploadPermissionsLeft,
        consumeUploadPermission: consumeUploadPermission,
        buildPairingUrl: buildPairingUrl,
        parsePairingIdFromHash: parsePairingIdFromHash,
        sanitizeMediaFolder: sanitizeMediaFolder,
        isValidCaptureFileName: isValidCaptureFileName,
        buildCaptureFileName: buildCaptureFileName,
        buildCapturePath: buildCapturePath,
        issuedPathFromMediaUrl: issuedPathFromMediaUrl,
        isIssuedMediaUrl: isIssuedMediaUrl,
        renderQrToImage: renderQrToImage,
        LINK_TOPIC_PREFIXES: LINK_TOPIC_PREFIXES,
        LINK_TOPIC_RE: LINK_TOPIC_RE,
        LINK_CHANNEL_OPTIONS: LINK_CHANNEL_OPTIONS,
        linkChannelOptions: linkChannelOptions,
        linkTopic: linkTopic,
        isValidLinkTopic: isValidLinkTopic,
        registerLink: registerLink,
        revokeLink: revokeLink,
        AUDIT_QTY_MAX: AUDIT_QTY_MAX,
        AUDIT_NOTES_MAX: AUDIT_NOTES_MAX,
        boundedAuditQuantity: boundedAuditQuantity,
        boundedAuditNotes: boundedAuditNotes
    });

    if (typeof root !== 'undefined' && root) root.PairingEngine = PairingEngine;
    if (typeof module !== 'undefined' && module && module.exports) module.exports = PairingEngine;
})(typeof window !== 'undefined' ? window : undefined);
