/**
 * chore/backend-security-hardening Batch 1 - edge-function security guards.
 *
 * The edge functions are Deno TypeScript and cannot be imported by Jest, so (like
 * tests/webhook-label-tags.test.js) this test reads the REAL source as text, extracts the sentinel
 * blocks, strips their few type annotations and evaluates them. Node's built-in Web Crypto computes
 * real HMAC signatures, so the signature test fails if the check ever becomes a plain string compare.
 * Plan: docs/plans/chore-backend-security-hardening-pass1.md (Items 1-3 and Test Plan).
 * Follow-up plan: docs/plans/chore-backend-security-followups.md Batch 1 (request routing, request-data
 * format checks, fixed-sentence error replies with a reference code, force-sync input checks).
 *
 * The suite runs under the repo's jsdom environment, so Node's real Web Crypto, atob, TextEncoder and
 * Buffer are required explicitly and handed to the evaluated block.
 */
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
const { atob, Buffer } = require('buffer');
const { TextEncoder } = require('util');

const ROOT = path.join(__dirname, '..');
const WEBHOOK = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'shopify-webhook', 'index.ts'), 'utf8');
const FORCE = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'shopify-force-sync', 'index.ts'), 'utf8');
const CONFIG = fs.readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8');

function block(src, name) {
    const begin = `// --- ${name} (BEGIN) ---`;
    const end = `// --- ${name} (END) ---`;
    const b = src.indexOf(begin);
    const e = src.indexOf(end);
    if (b === -1 || e === -1 || e < b) return '';
    return src.slice(b, e + end.length);
}
function count(src, re) {
    return (src.match(re) || []).length;
}

const SIG = block(WEBHOOK, 'SIGNATURE VERIFY');
const CORS_WEBHOOK = block(WEBHOOK, 'CORS ALLOWLIST');
const CORS_FORCE = block(FORCE, 'CORS ALLOWLIST');
const ROUTING = block(WEBHOOK, 'REQUEST ROUTING');
const REPLY_WEBHOOK = block(WEBHOOK, 'ERROR REPLY');
const REPLY_FORCE = block(FORCE, 'ERROR REPLY');
const FS_INPUT = block(FORCE, 'FORCE SYNC INPUT');
/** The request handler only (everything from serve( onwards), so sentinel blocks never count as handler code. */
const WEBHOOK_HANDLER = WEBHOOK.slice(Math.max(0, WEBHOOK.indexOf('serve(async')));
const FORCE_HANDLER = FORCE.slice(Math.max(0, FORCE.indexOf('serve(async')));

/**
 * Every `new Response(...)` call in a source, matched by brackets (quoted text is skipped, so a
 * bracket inside a message cannot end the call early).
 */
function responseCalls(src) {
    const out = [];
    let from = 0;
    for (;;) {
        const start = src.indexOf('new Response(', from);
        if (start === -1) break;
        let i = start + 'new Response('.length;
        let depth = 1;
        let quote = null;
        while (i < src.length && depth > 0) {
            const ch = src[i];
            if (quote) {
                if (ch === '\\') { i += 2; continue; }
                if (ch === quote) quote = null;
            } else if (ch === "'" || ch === '"' || ch === '`') {
                quote = ch;
            } else if (ch === '(') {
                depth++;
            } else if (ch === ')') {
                depth--;
            }
            i++;
        }
        out.push({ start, text: src.slice(start, i) });
        from = i;
    }
    return out;
}
/** Positions of the given markers inside `src`; every marker must exist and appear in the given order. */
function expectInOrder(src, markers) {
    const pos = markers.map(m => src.indexOf(m));
    markers.forEach((m, k) => {
        if (pos[k] === -1) throw new Error(`marker not found: ${m}`);
    });
    for (let k = 1; k < pos.length; k++) {
        if (!(pos[k] > pos[k - 1])) throw new Error(`"${markers[k]}" must come after "${markers[k - 1]}"`);
    }
    return pos;
}

/** The signature block may only use `: string`, `: ArrayBuffer` params and a `: Uint8Array | null` return type. */
function stripSigTypes(code) {
    return code
        .replace(/\)\s*:\s*Uint8Array\s*\|\s*null(?=\s*\{)/g, ')')
        .replace(/(\w)\s*:\s*(?:string|ArrayBuffer)(?=\s*[),])/g, '$1');
}
/** The CORS block may only use `: string` / `: any` annotations (each optionally `[]`). */
function stripCorsTypes(code) {
    return code.replace(/(\w)\s*:\s*(?:string|any)(\[\])?(?=\s*[)=,])/g, '$1');
}
function loadSig() {
    // Pass the platform primitives explicitly so the evaluated code uses Node's real Web Crypto.
    return new Function('crypto', 'atob', 'TextEncoder',
        `${stripSigTypes(SIG)}\nreturn { base64ToUint8Array, verifyShopifyWebhook };`)(nodeCrypto.webcrypto, atob, TextEncoder);
}
function loadCors(code) {
    return new Function(`${stripCorsTypes(code)}\nreturn { CORS_ALLOWED_ORIGINS, buildCorsHeaders };`)();
}
/**
 * Evaluates a `: string` / `: any`-only sentinel block. The blocks reach the platform crypto only through
 * `globalThis.crypto`, so Node's real Web Crypto is handed in as that name.
 */
function loadBlock(code, names) {
    return new Function('globalThis', `${stripCorsTypes(code)}\nreturn { ${names.join(', ')} };`)({ crypto: nodeCrypto.webcrypto });
}

// ---------------------------------------------------------------------------------------------
// Item 2: signature primitive (behavioural + static guards)
// ---------------------------------------------------------------------------------------------
describe('shopify-webhook SIGNATURE VERIFY block', () => {
    const SECRET = 'test-webhook-secret-not-real';
    const BODY = JSON.stringify({ id: 1001, name: '#1001', total_price: '12.34' });
    const toBuf = (s) => {
        const u8 = new TextEncoder().encode(s);
        return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    };
    const sign = (body, secret) => nodeCrypto.createHmac('sha256', secret).update(body).digest('base64');
    let S;
    beforeAll(() => { S = loadSig(); });

    test('exists once and is self-contained', () => {
        expect(SIG).not.toBe('');
        expect(WEBHOOK.split('// --- SIGNATURE VERIFY (BEGIN) ---')).toHaveLength(2);
        expect(WEBHOOK.split('// --- SIGNATURE VERIFY (END) ---')).toHaveLength(2);
        expect(SIG).not.toMatch(/\bimport\b|Deno\.|supabase\.|corsHeaders/);
        expect(SIG).toContain('function base64ToUint8Array(');
        expect(SIG).toContain('async function verifyShopifyWebhook(');
    });

    test('a correct signature over the exact body verifies', async () => {
        await expect(S.verifyShopifyWebhook(toBuf(BODY), sign(BODY, SECRET), SECRET)).resolves.toBe(true);
    });

    test('one flipped byte in the body fails', async () => {
        const tampered = BODY.replace('12.34', '12.35');
        await expect(S.verifyShopifyWebhook(toBuf(tampered), sign(BODY, SECRET), SECRET)).resolves.toBe(false);
    });

    test('one flipped byte in the signature fails; a truncated signature fails', async () => {
        const raw = Buffer.from(sign(BODY, SECRET), 'base64');
        raw[0] ^= 0x01;
        await expect(S.verifyShopifyWebhook(toBuf(BODY), raw.toString('base64'), SECRET)).resolves.toBe(false);
        const short = Buffer.from(sign(BODY, SECRET), 'base64').subarray(0, 16).toString('base64');
        await expect(S.verifyShopifyWebhook(toBuf(BODY), short, SECRET)).resolves.toBe(false);
    });

    test('a signature made with a different secret fails', async () => {
        await expect(S.verifyShopifyWebhook(toBuf(BODY), sign(BODY, 'other-secret'), SECRET)).resolves.toBe(false);
    });

    test.each([
        ['non-base64', '!!!not*base64!!!'],
        ['empty', ''],
        ['missing (undefined)', undefined],
        ['missing (null)', null]
    ])('a %s header fails', async (_label, header) => {
        await expect(S.verifyShopifyWebhook(toBuf(BODY), header, SECRET)).resolves.toBe(false);
    });

    test('an empty or missing secret fails even with a signature made from an empty key', async () => {
        await expect(S.verifyShopifyWebhook(toBuf(BODY), sign(BODY, ''), '')).resolves.toBe(false);
        await expect(S.verifyShopifyWebhook(toBuf(BODY), sign(BODY, SECRET), undefined)).resolves.toBe(false);
    });

    test('base64ToUint8Array decodes valid base64 and returns null for invalid input', () => {
        expect(Array.from(S.base64ToUint8Array('AQID'))).toEqual([1, 2, 3]);
        expect(S.base64ToUint8Array('%%%')).toBeNull();
    });

    test('static: uses the platform HMAC verify with a verify-only key, never a hand-written compare', () => {
        expect(SIG).toContain("crypto.subtle.verify('HMAC'");
        expect(SIG).toMatch(/\[\s*'verify'\s*\]/);
        expect(SIG).not.toContain('crypto.subtle.sign');
        expect(SIG).not.toContain('crypto.subtle.digest');
        // No equality comparison anywhere in the block (header, digest or bytes).
        expect(SIG).not.toMatch(/[!=]==?/);
        // No XOR / OR accumulation and no loop inside the verify function (no hand-rolled compare).
        expect(SIG).not.toMatch(/\^=|\|=/);
        const verifyFn = SIG.slice(SIG.indexOf('async function verifyShopifyWebhook('));
        expect(verifyFn).not.toMatch(/\bfor\s*\(|\bwhile\s*\(|\.every\(|\.some\(/);
    });
});

// ---------------------------------------------------------------------------------------------
// Follow-ups Batch 1: REQUEST ROUTING block (signed delivery vs admin request; request-data format)
// ---------------------------------------------------------------------------------------------
describe('shopify-webhook REQUEST ROUTING block', () => {
    const toBuf = (s) => {
        const u8 = new TextEncoder().encode(s);
        return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    };
    let R;
    beforeAll(() => {
        R = loadBlock(ROUTING, ['classifyRequest', 'isValidHeaderValue', 'isSafeEventId', 'deriveEventId',
            'HEADER_VALUE_MAX_LENGTH', 'UNSIGNED_BODY_MAX_BYTES']);
    });

    test('exists once and is self-contained', () => {
        expect(ROUTING).not.toBe('');
        expect(WEBHOOK.split('// --- REQUEST ROUTING (BEGIN) ---')).toHaveLength(2);
        expect(WEBHOOK.split('// --- REQUEST ROUTING (END) ---')).toHaveLength(2);
        expect(ROUTING).not.toMatch(/\bimport\b|Deno\.|supabase\.|corsHeaders|\breq\b/);
        expect(R.HEADER_VALUE_MAX_LENGTH).toBe(200);
        expect(R.UNSIGNED_BODY_MAX_BYTES).toBeGreaterThan(0);
        expect(R.UNSIGNED_BODY_MAX_BYTES).toBeLessThanOrEqual(16384);
    });

    test('a request with a signature header is always a signed delivery; routing reads the header only', () => {
        expect(R.classifyRequest.length).toBe(1);
        expect(R.classifyRequest('c2lnbmF0dXJl')).toBe('signed');
        expect(R.classifyRequest('not even base64 !!')).toBe('signed'); // still verified (and refused) on the signed path
    });

    test.each([
        ['empty', ''],
        ['whitespace', '   \t '],
        ['missing (null)', null],
        ['missing (undefined)', undefined],
        ['not text', 123]
    ])('a %s signature header counts as absent (admin request)', (_label, header) => {
        expect(R.classifyRequest(header)).toBe('admin');
    });

    test.each([
        ['orders/create'],
        ['products/update'],
        ['b54557e4-bdd9-4b37-8a5f-bf7d70bcd043'],
        ['x'.repeat(200)]
    ])('metadata value %p is accepted', (value) => {
        expect(R.isValidHeaderValue(value)).toBe(true);
    });

    test.each([
        ['too long', 'x'.repeat(201)],
        ['empty', ''],
        ['blank after trimming', '   '],
        ['line break', 'orders/create\nx'],
        ['carriage return', 'orders/create\rx'],
        ['tab', 'orders\tcreate'],
        ['nul character', 'orders\u0000create'],
        ['delete character', 'orders\u007fcreate'],
        ['not text (number)', 42],
        ['missing (null)', null],
        ['not text (object)', {}]
    ])('metadata value that is %s is rejected', (_label, value) => {
        expect(R.isValidHeaderValue(value)).toBe(false);
    });

    test.each([
        ['b54557e4-bdd9-4b37-8a5f-bf7d70bcd043'],
        ['force-sync-5551234567-2026-01-15T10:20:30-05:00'],
        ['force-sync-5551234567-2026-01-15T10:20:30.000Z'],
        ['force-sync-5551234567-2026-01-15T10:20:30+01:00'],
        ['custom-1766500000000'],
        ['sha256-' + 'a'.repeat(64)]
    ])('admin event id %p uses only safe characters', (value) => {
        expect(R.isSafeEventId(value)).toBe(true);
    });

    test.each([
        ['space', 'abc def'],
        ['angle bracket', 'abc<def'],
        ['quote', "abc'def"],
        ['percent', 'abc%0a'],
        ['line break', 'abc\ndef'],
        ['too long', 'a'.repeat(201)],
        ['empty', ''],
        ['not text', 12345]
    ])('admin event id with %s is rejected', (_label, value) => {
        expect(R.isSafeEventId(value)).toBe(false);
    });

    test('a delivery without an event id gets a stable id from a SHA-256 of its signed bytes', async () => {
        const body = JSON.stringify({ id: 1001, name: '#1001' });
        const a = await R.deriveEventId(toBuf(body));
        const b = await R.deriveEventId(toBuf(body));
        const other = await R.deriveEventId(toBuf(body.replace('1001', '1002')));
        expect(a).toBe(b);
        expect(a).not.toBe(other);
        expect(a).toBe('sha256-' + nodeCrypto.createHash('sha256').update(body).digest('hex'));
        expect(R.isSafeEventId(a)).toBe(true);
        expect(R.isValidHeaderValue(a)).toBe(true);
    });

    test('static: the derived id uses the platform SHA-256, never a clock value', () => {
        expect(ROUTING).toContain("crypto.subtle.digest('SHA-256'");
        expect(WEBHOOK).not.toMatch(/custom-\$\{Date\.now\(\)\}/);
        expect(WEBHOOK_HANDLER).not.toMatch(/Date\.now\(\)\}`/);
    });
});

// ---------------------------------------------------------------------------------------------
// Items 1 + 2 (updated in follow-ups Batch 1): ordering guards in the webhook handler
// ---------------------------------------------------------------------------------------------
describe('shopify-webhook handler ordering', () => {
    const routeCall = WEBHOOK.indexOf('const requestKind = classifyRequest(hmacHeader);');
    const adminStart = WEBHOOK.indexOf("if (requestKind === 'admin') {");
    const signedStart = WEBHOOK.indexOf('// SIGNED SHOPIFY DELIVERY');
    const routerStart = WEBHOOK.indexOf('// TOPIC ROUTER');
    const REPLAY = WEBHOOK.slice(adminStart, signedStart);
    const SIGNED = WEBHOOK.slice(signedStart, routerStart);
    const replayStart = adminStart;

    test('the request kind is decided once, from the signature header, before the body is read', () => {
        expect(count(WEBHOOK, /classifyRequest\(/g)).toBe(2); // definition + the one call
        expect(count(WEBHOOK, /requestKind ===/g)).toBe(1);
        expect(routeCall).toBeGreaterThan(WEBHOOK.indexOf('serve(async'));
        expect(adminStart).toBeGreaterThan(routeCall);
        expect(signedStart).toBeGreaterThan(adminStart);
        expect(routerStart).toBeGreaterThan(signedStart);
        // Nothing reads or parses the body before the branch is chosen.
        const beforeBranch = WEBHOOK.slice(WEBHOOK.indexOf('serve(async'), adminStart);
        expect(beforeBranch).not.toMatch(/req\.(?:arrayBuffer|json|text|formData|blob)\(|JSON\.parse\(/);
        // The body field no longer chooses the branch: the only action check is inside the admin path.
        expect(count(WEBHOOK, /\.action\b/g)).toBe(1);
        expect(REPLAY).toMatch(/\.action !== 'replay'/);
        expect(WEBHOOK).not.toMatch(/payload\.action/);
    });

    test('the body is read and parsed exactly once per path', () => {
        expect(count(WEBHOOK_HANDLER, /req\.arrayBuffer\(\)/g)).toBe(2);
        expect(count(WEBHOOK_HANDLER, /JSON\.parse\(/g)).toBe(2);
        expect(count(REPLAY, /req\.arrayBuffer\(\)/g)).toBe(1);
        expect(count(SIGNED, /req\.arrayBuffer\(\)/g)).toBe(1);
        expect(count(REPLAY, /JSON\.parse\(/g)).toBe(1);
        expect(count(SIGNED, /JSON\.parse\(/g)).toBe(1);
    });

    test('signed path: signature verified before parsing, before the format checks and before the first log insert', () => {
        const [, verifyCall, parse] = expectInOrder(SIGNED, [
            'const rawBuffer = await req.arrayBuffer();',
            'verifyShopifyWebhook(rawBuffer, hmacHeader',
            'JSON.parse(',
            'isValidHeaderValue(topic)',
            'isValidHeaderValue(shopifyEventId)',
            'await deriveEventId(rawBuffer)',
            "from('shopify_webhook_logs').insert("
        ]);
        const refusal = SIGNED.slice(verifyCall, parse);
        expect(refusal).toContain('return new Response(');
        expect(refusal).toContain('status: 401');
        // The first webhook-log insert anywhere in the file is the signed one.
        expect(WEBHOOK.indexOf("shopify_webhook_logs').insert")).toBe(signedStart + SIGNED.indexOf("shopify_webhook_logs').insert"));
        // The verify function is defined only in the sentinel block.
        expect(count(WEBHOOK, /function verifyShopifyWebhook\(/g)).toBe(1);
    });

    test('signed path: a body that is not a JSON object gets a fixed 400 (never the parser text)', () => {
        const parse = SIGNED.indexOf('JSON.parse(');
        const formatCheck = SIGNED.indexOf('isValidHeaderValue(topic)');
        const seg = SIGNED.slice(parse, formatCheck);
        expect(seg).toMatch(/catch\s*\{/);
        expect(seg).toContain('status: 400');
        expect(seg).toMatch(/typeof payload !== 'object'/);
        expect(seg).toMatch(/Array\.isArray\(payload\)/);
        expect(seg).not.toMatch(/\.message\b/);
    });

    test('signed path: topic and event id are format-checked (generic 400); a missing id is derived, never a clock value', () => {
        const lineStart = SIGNED.lastIndexOf('\n', SIGNED.indexOf('isValidHeaderValue(topic)'));
        const seg = SIGNED.slice(lineStart, SIGNED.indexOf("from('shopify_webhook_logs').insert("));
        expect(seg).toMatch(/topic !== null && !isValidHeaderValue\(topic\)/);
        expect(seg).toMatch(/shopifyEventId !== null && !isValidHeaderValue\(shopifyEventId\)/);
        expect(count(seg, /status: 400/g)).toBeGreaterThanOrEqual(1);
        expect(seg).toMatch(/activeEventId = shopifyEventId !== null \? shopifyEventId : await deriveEventId\(rawBuffer\);/);
        expect(seg).not.toMatch(/\$\{(?:topic|shopifyEventId)\}/); // no echo of the header values
    });

    test('admin path: bearer, user lookup and role check come before the body read, the parse, the event-id check, the audit insert and the log read', () => {
        expectInOrder(REPLAY, [
            'if (!token)',
            'auth.getUser(token)',
            "profile?.role !== 'admin'",
            'await req.arrayBuffer()',
            'UNSIGNED_BODY_MAX_BYTES',
            'JSON.parse(',
            ".action !== 'replay'",
            'isSafeEventId(replayEventId)',
            "from('admin_audit_logs').insert(",
            'if (auditErr)',
            "from('shopify_webhook_logs').select("
        ]);
        // Nothing reads or parses the body before the admin role check.
        const beforeGate = REPLAY.slice(0, REPLAY.indexOf("profile?.role !== 'admin'"));
        expect(beforeGate).not.toMatch(/req\.(?:arrayBuffer|json|text|formData|blob)\(|JSON\.parse\(/);
        expect(count(WEBHOOK_HANDLER, /req\.(?:json|text|formData|blob)\(/g)).toBe(0);
        // The first webhook-log select anywhere in the file is the replay one (after the admin gate).
        expect(WEBHOOK.indexOf("shopify_webhook_logs').select")).toBe(replayStart + REPLAY.indexOf("shopify_webhook_logs').select"));
    });

    test('admin path: an oversized body is refused with 413 before parsing', () => {
        const cap = REPLAY.lastIndexOf('\n', REPLAY.indexOf('UNSIGNED_BODY_MAX_BYTES'));
        const parse = REPLAY.indexOf('JSON.parse(');
        const seg = REPLAY.slice(cap, parse);
        expect(seg).toMatch(/\.byteLength > UNSIGNED_BODY_MAX_BYTES/);
        expect(seg).toContain('status: 413');
    });

    test('admin path: malformed JSON or a missing action gets a fixed 400', () => {
        const parse = REPLAY.indexOf('JSON.parse(');
        const eventCheck = REPLAY.indexOf('isSafeEventId(replayEventId)');
        const seg = REPLAY.slice(parse, eventCheck);
        expect(seg).toMatch(/catch\s*\{/);
        expect(count(seg, /status: 400/g)).toBeGreaterThanOrEqual(2);
        expect(seg).not.toMatch(/\.message\b/);
    });

    test('replay: event id must be safe text of at most 200 characters, else a generic 400', () => {
        const adminCheck = REPLAY.indexOf("profile?.role !== 'admin'");
        const typeCheck = REPLAY.indexOf("typeof replayEventId !== 'string'");
        const lenCheck = REPLAY.indexOf('replayEventId.length > 200');
        const safeCheck = REPLAY.indexOf('!isSafeEventId(replayEventId)');
        const audit = REPLAY.indexOf("from('admin_audit_logs').insert(");
        expect(typeCheck).toBeGreaterThan(adminCheck);
        expect(lenCheck).toBeGreaterThan(adminCheck);
        expect(safeCheck).toBeGreaterThan(adminCheck);
        expect(audit).toBeGreaterThan(lenCheck);
        expect(audit).toBeGreaterThan(safeCheck);
        const badReq = REPLAY.slice(lenCheck, audit);
        expect(badReq).toContain('status: 400');
        expect(badReq).not.toMatch(/replayEventId\s*\}|\$\{replayEventId\}/); // generic message, no echo
    });

    test('replay: the audit-failure log line carries the database error code', () => {
        const auditErr = REPLAY.indexOf('if (auditErr)');
        const failLine = REPLAY.slice(auditErr, REPLAY.indexOf('return new Response(', auditErr));
        expect(failLine).toMatch(/console\.error\(`\[WebhookReplay\][^`]*\$\{auditErr\.code\}/);
    });

    test('replay: one admin_audit_logs row is written before the log read; failure returns 500 and stops', () => {
        const audit = REPLAY.indexOf("from('admin_audit_logs').insert(");
        const auditErr = REPLAY.indexOf('if (auditErr)');
        const logRead = REPLAY.indexOf("from('shopify_webhook_logs').select(");
        expect(audit).toBeGreaterThan(-1);
        expect(auditErr).toBeGreaterThan(audit);
        expect(logRead).toBeGreaterThan(auditErr);
        const insertCall = REPLAY.slice(audit, auditErr);
        expect(insertCall).toContain('admin_id: adminId');
        expect(insertCall).toContain('target_user_id: adminId');
        expect(insertCall).toContain("action: 'webhook_replay'");
        expect(insertCall).toContain('reason: replayEventId');
        const failBranch = REPLAY.slice(auditErr, logRead);
        expect(failBranch).toContain('return new Response(');
        expect(failBranch).toContain('status: 500');
        expect(count(WEBHOOK, /from\('admin_audit_logs'\)/g)).toBe(1);
    });

    test('replay: console lines carry the admin id and event id only (no payload or log content)', () => {
        const lines = REPLAY.split('\n').filter(l => l.includes('[WebhookReplay]'));
        expect(lines.length).toBeGreaterThanOrEqual(1);
        lines.forEach(l => {
            expect(l).toMatch(/console\.(log|error|warn)\(/);
            expect(l).not.toMatch(/payload|logEntry|userData|profile/);
        });
    });

    test('replay: the payload is replaced from the stored row, never merged', () => {
        const logRead = REPLAY.indexOf("from('shopify_webhook_logs').select(");
        const replace = REPLAY.indexOf('payload = structuredClone(logEntry.payload);');
        expect(replace).toBeGreaterThan(logRead);
        expect(REPLAY).not.toMatch(/\.\.\.payload|Object\.assign\(\s*payload/);
        expect(REPLAY).toContain('topic = logEntry.topic || null;');
        expect(REPLAY).toContain('activeEventId = replayEventId;');
    });
});

// ---------------------------------------------------------------------------------------------
// Item 3: CORS allowlist (identical block in both functions)
// ---------------------------------------------------------------------------------------------
describe('CORS ALLOWLIST block', () => {
    const ALLOWED = ['https://neogleamz.github.io', 'http://127.0.0.1:5500', 'http://localhost:5500'];
    const REJECTED = [
        'https://evil.example',
        'null',
        'https://neogleamz.github.io.evil.example',
        'https://evilneogleamz.github.io',
        'https://neogleamz.github.io/',
        'https://neogleamz.github.i',
        'http://neogleamz.github.io',
        ' https://neogleamz.github.io',
        'http://127.0.0.1:55000',
        'http://localhost:5501',
        '*',
        '',
        null,
        undefined
    ];
    const ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';
    let C;
    beforeAll(() => { C = loadCors(CORS_WEBHOOK); });

    test('exists once in each function and the two blocks are byte-identical', () => {
        expect(CORS_WEBHOOK).not.toBe('');
        expect(CORS_FORCE).not.toBe('');
        [WEBHOOK, FORCE].forEach(src => {
            expect(src.split('// --- CORS ALLOWLIST (BEGIN) ---')).toHaveLength(2);
            expect(src.split('// --- CORS ALLOWLIST (END) ---')).toHaveLength(2);
        });
        expect(CORS_FORCE).toBe(CORS_WEBHOOK);
        expect(CORS_WEBHOOK).not.toMatch(/\bimport\b|Deno\.|supabase\./);
    });

    test('the allowlist is exactly the live site and the two local Live Server origins', () => {
        expect([...C.CORS_ALLOWED_ORIGINS].sort()).toEqual([...ALLOWED].sort());
    });

    test.each(ALLOWED)('allowed origin %p is echoed exactly', (origin) => {
        const h = C.buildCorsHeaders(origin);
        expect(h['Access-Control-Allow-Origin']).toBe(origin);
        expect(h.Vary).toBe('Origin');
        expect(h['Access-Control-Allow-Headers']).toBe(ALLOW_HEADERS);
        expect(h['Access-Control-Allow-Methods']).toBe('POST, OPTIONS');
    });

    test.each(REJECTED.map(o => [o]))('origin %p gets no allow-origin header (never a wildcard)', (origin) => {
        const h = C.buildCorsHeaders(origin);
        expect(Object.prototype.hasOwnProperty.call(h, 'Access-Control-Allow-Origin')).toBe(false);
        expect(Object.values(h)).not.toContain('*');
        expect(h.Vary).toBe('Origin');
        expect(h['Access-Control-Allow-Headers']).toBe(ALLOW_HEADERS);
        expect(h['Access-Control-Allow-Methods']).toContain('OPTIONS');
    });

    test('every call returns a fresh object (one request cannot leak into the next)', () => {
        const a = C.buildCorsHeaders('https://neogleamz.github.io');
        a.Vary = 'mutated';
        expect(C.buildCorsHeaders('https://evil.example').Vary).toBe('Origin');
        expect(C.buildCorsHeaders('https://evil.example')).not.toHaveProperty('Access-Control-Allow-Origin');
    });

    test.each([['shopify-webhook', WEBHOOK], ['shopify-force-sync', FORCE]])('%s: no wildcard allow-origin and no module-level headers object', (_name, src) => {
        expect(src).not.toMatch(/Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]/);
        expect(src).not.toMatch(/corsHeaders\s*=\s*\{/);
        expect(count(src, /const corsHeaders\b/g)).toBe(1);
    });

    test.each([['shopify-webhook', WEBHOOK], ['shopify-force-sync', FORCE]])('%s: the handler builds per-request headers as its first statement', (_name, src) => {
        expect(src).toMatch(/serve\(async \(req(?::\s*Request)?\) => \{\s*const corsHeaders = buildCorsHeaders\(req\.headers\.get\('origin'\)\);/);
    });

    test.each([['shopify-webhook', WEBHOOK], ['shopify-force-sync', FORCE]])('%s: every Response carries the per-request CORS headers', (_name, src) => {
        // Every reply builds its headers through replyHeaders(corsHeaders), which spreads the per-request
        // CORS headers (checked by evaluation in the ERROR REPLY block tests below).
        const calls = responseCalls(src);
        expect(calls.length).toBeGreaterThan(0);
        calls.forEach(c => expect(c.text).toMatch(/headers:\s*replyHeaders\(corsHeaders\)/));
        expect(count(src, /headers:\s*replyHeaders\(corsHeaders\)/g)).toBe(calls.length);
    });

    test.each([['shopify-webhook', WEBHOOK], ['shopify-force-sync', FORCE]])('%s: OPTIONS answers 204 for an allowed origin and 403 otherwise', (_name, src) => {
        const start = src.indexOf("req.method === 'OPTIONS'");
        expect(start).toBeGreaterThan(-1);
        const seg = src.slice(start, src.indexOf("req.method !== 'POST'", start));
        expect(seg).toContain("if (!corsHeaders['Access-Control-Allow-Origin'])");
        expect(seg).toContain('status: 403');
        expect(seg).toContain('status: 204');
        expect(seg.indexOf('status: 403')).toBeLessThan(seg.indexOf('status: 204'));
    });
});

// ---------------------------------------------------------------------------------------------
// Deploy flags (config.toml is read, never edited)
// ---------------------------------------------------------------------------------------------
describe('deploy flags in supabase/config.toml', () => {
    function section(name) {
        const start = CONFIG.indexOf(`[functions.${name}]`);
        if (start === -1) return '';
        const next = CONFIG.indexOf('\n[', start + 1);
        return CONFIG.slice(start, next === -1 ? undefined : next);
    }
    test('shopify-webhook keeps platform JWT verification off (Shopify signs; replay checks the admin itself)', () => {
        expect(section('shopify-webhook')).toMatch(/^verify_jwt\s*=\s*false\s*$/m);
    });
    test('shopify-force-sync keeps platform JWT verification on', () => {
        expect(section('shopify-force-sync')).toMatch(/^verify_jwt\s*=\s*true\s*$/m);
    });
});

// ---------------------------------------------------------------------------------------------
// shopify-force-sync guards
// ---------------------------------------------------------------------------------------------
describe('shopify-force-sync', () => {
    test('non-POST/OPTIONS methods get a 405 with CORS headers before the body is read', () => {
        const guard = FORCE.indexOf("req.method !== 'POST'");
        const bodyRead = FORCE.indexOf('req.json(');
        expect(guard).toBeGreaterThan(FORCE.indexOf("req.method === 'OPTIONS'"));
        expect(bodyRead).toBeGreaterThan(guard);
        const seg = FORCE.slice(guard, bodyRead);
        expect(seg).toContain('status: 405');
        expect(seg).toMatch(/headers:\s*replyHeaders\(corsHeaders\)/);
    });

    test('the admin gate runs before the first Shopify fetch', () => {
        const firstFetch = FORCE.indexOf('await fetch(');
        expect(FORCE.indexOf('auth.getUser(jwt)')).toBeGreaterThan(-1);
        expect(FORCE.indexOf('auth.getUser(jwt)')).toBeLessThan(firstFetch);
        expect(FORCE.indexOf("profile?.role !== 'admin'")).toBeLessThan(firstFetch);
    });

    test('order of checks: method, bearer, user, admin role, body parse, Shopify configuration, then outbound work', () => {
        expectInOrder(FORCE_HANDLER, [
            "req.method !== 'POST'",
            'if (!jwt)',
            'auth.getUser(jwt)',
            "profile?.role !== 'admin'",
            'await req.json()',
            "Deno.env.get('SHOPIFY_CLIENT_ID')",
            'await fetch('
        ]);
        // No body read and no Shopify configuration read before the admin gate.
        const beforeGate = FORCE_HANDLER.slice(0, FORCE_HANDLER.indexOf("profile?.role !== 'admin'"));
        expect(beforeGate).not.toMatch(/req\.(?:json|text|arrayBuffer)\(|Deno\.env\.get\('SHOPIFY_/);
        expect(count(FORCE_HANDLER, /req\.(?:json|text|arrayBuffer)\(/g)).toBe(1);
    });

    test('a malformed or non-object body gets a fixed 400', () => {
        const parse = FORCE_HANDLER.indexOf('await req.json()');
        const seg = FORCE_HANDLER.slice(parse, FORCE_HANDLER.indexOf("Deno.env.get('SHOPIFY_CLIENT_ID')"));
        expect(seg).toMatch(/catch\s*\{/);
        expect(seg).toMatch(/body === null \|\| typeof body !== 'object' \|\| Array\.isArray\(body\)/);
        expect(count(seg, /status: 400/g)).toBeGreaterThanOrEqual(3); // bad body, missing number, bad number
        expect(seg).not.toMatch(/\.message\b/);
    });

    test('the order number is converted and checked before any outbound request; no string method on the raw value', () => {
        const check = FORCE_HANDLER.indexOf('normalizeOrderNumber(body.order_id)');
        expect(check).toBeGreaterThan(-1);
        expect(check).toBeLessThan(FORCE_HANDLER.indexOf('await fetch('));
        expect(FORCE).not.toMatch(/order_id\.(?:replace|trim|toString|split|slice)\(/);
        expect(FORCE).not.toMatch(/\$\{order_id/);
    });

    test('catalog sync runs only for the exact boolean true', () => {
        expect(FORCE_HANDLER).toContain('const syncCatalog = body.sync_catalog === true;');
        expect(FORCE_HANDLER).toContain('if (syncCatalog) {');
        expect(FORCE_HANDLER).not.toMatch(/if \(sync_catalog\)/);
    });

    test('every Shopify reply is checked for success before it is read', () => {
        ['authRes', 'productsRes', 'listRes', 'orderRes'].forEach(name => {
            const call = FORCE_HANDLER.indexOf(`const ${name} = await fetch(`);
            const okCheck = FORCE_HANDLER.indexOf(`if (!${name}.ok)`, call);
            const read = FORCE_HANDLER.indexOf(`await ${name}.json()`, call);
            expect(call).toBeGreaterThan(-1);
            expect(okCheck).toBeGreaterThan(call);
            expect(read).toBeGreaterThan(okCheck);
        });
        // The order payload must exist before it is signed and proxied.
        expectInOrder(FORCE_HANDLER, ['await orderRes.json()', "typeof orderData.order !== 'object'", 'const rawPayload = JSON.stringify(orderData.order);']);
    });

    test('follow-on catalog pages are fetched only from the configured shop admin API host', () => {
        const linkParse = FORCE_HANDLER.indexOf("productsRes.headers.get('Link')");
        const seg = FORCE_HANDLER.slice(linkParse, FORCE_HANDLER.indexOf('pageCount++', linkParse));
        expect(seg).toMatch(/isShopifyAdminPageUrl\(nextMatch\[1\], SHOPIFY_DOMAIN\)/);
        expect(seg.indexOf('isShopifyAdminPageUrl(')).toBeLessThan(seg.indexOf('nextPageUrl = nextMatch[1];'));
    });

    test('the success reply does not echo the proxied webhook reply', () => {
        const success = responseCalls(FORCE).filter(c => /success: true/.test(c.text));
        expect(success.length).toBe(2);
        success.forEach(c => expect(c.text).not.toMatch(/proxyText|details:/));
    });

    test('the proxy still re-signs the order for the webhook', () => {
        expect(FORCE).toContain("'x-shopify-hmac-sha256': hmac");
        expect(FORCE).toContain('const hmac = await generateHmac(rawPayload, SHOPIFY_WEBHOOK_SECRET);');
    });
});

describe('shopify-force-sync FORCE SYNC INPUT block', () => {
    const DOMAIN = 'example-shop.myshopify.com';
    let F;
    beforeAll(() => { F = loadBlock(FS_INPUT, ['normalizeOrderNumber', 'isShopifyAdminPageUrl', 'ORDER_NUMBER_MAX_LENGTH']); });

    test('exists once and is self-contained', () => {
        expect(FS_INPUT).not.toBe('');
        expect(FORCE.split('// --- FORCE SYNC INPUT (BEGIN) ---')).toHaveLength(2);
        expect(FS_INPUT).not.toMatch(/\bimport\b|Deno\.|supabase\.|corsHeaders|\bfetch\(/);
        expect(F.ORDER_NUMBER_MAX_LENGTH).toBe(40);
    });

    test.each([
        ['1001', '1001'],
        ['#1001', '1001'],
        ['  #1001  ', '1001'],
        [1001, '1001'],
        ['NG-1001', 'NG-1001'],
        ['A'.repeat(40), 'A'.repeat(40)]
    ])('order number %p becomes %p', (input, out) => {
        expect(F.normalizeOrderNumber(input)).toBe(out);
    });

    test.each([
        ['empty', ''],
        ['spaces only', '    '],
        ['hash only', '#'],
        ['too long', 'A'.repeat(41)],
        ['punctuation', '1001;x'],
        ['markup', '<b>1</b>'],
        ['inner space', '10 01'],
        ['query text', '1001&status=any'],
        ['fraction', 10.5],
        ['negative number', -5],
        ['not a number', NaN],
        ['object', {}],
        ['array', ['1001']],
        ['boolean', true],
        ['null', null],
        ['undefined', undefined]
    ])('order number that is %s is refused', (_label, input) => {
        expect(F.normalizeOrderNumber(input)).toBeNull();
    });

    test.each([
        [`https://${DOMAIN}/admin/api/2024-01/products.json?limit=250&page_info=abc`],
        [`https://EXAMPLE-SHOP.myshopify.com/admin/api/2024-01/products.json?page_info=abc`]
    ])('page link %p is allowed', (url) => {
        expect(F.isShopifyAdminPageUrl(url, DOMAIN)).toBe(true);
    });

    test.each([
        ['plain http', `http://${DOMAIN}/admin/api/2024-01/products.json`],
        ['other host', 'https://other.example/admin/api/2024-01/products.json'],
        ['look-alike host', `https://${DOMAIN}.other.example/admin/api/2024-01/products.json`],
        ['user info', `https://user@${DOMAIN}/admin/api/2024-01/products.json`],
        ['other port', `https://${DOMAIN}:8443/admin/api/2024-01/products.json`],
        ['other path', `https://${DOMAIN}/products.json`],
        ['not a URL', 'not a url'],
        ['empty', ''],
        ['null', null]
    ])('page link with %s is refused', (_label, url) => {
        expect(F.isShopifyAdminPageUrl(url, DOMAIN)).toBe(false);
    });
});

// ---------------------------------------------------------------------------------------------
// Follow-ups Batch 1: fixed-sentence error replies with a reference code (both functions)
// ---------------------------------------------------------------------------------------------
describe('ERROR REPLY block', () => {
    let E;
    beforeAll(() => { E = loadBlock(REPLY_WEBHOOK, ['replyHeaders', 'buildErrorRef', 'serverFaultBody', 'SERVER_FAULT_MESSAGE']); });

    test('exists once in each function and the two blocks are byte-identical', () => {
        expect(REPLY_WEBHOOK).not.toBe('');
        [WEBHOOK, FORCE].forEach(src => {
            expect(src.split('// --- ERROR REPLY (BEGIN) ---')).toHaveLength(2);
            expect(src.split('// --- ERROR REPLY (END) ---')).toHaveLength(2);
        });
        expect(REPLY_FORCE).toBe(REPLY_WEBHOOK);
        expect(REPLY_WEBHOOK).not.toMatch(/\bimport\b|Deno\.|supabase\.|\breq\b/);
    });

    test('replyHeaders keeps every CORS header and adds the JSON content type and nosniff on a fresh object', () => {
        const cors = { Vary: 'Origin', 'Access-Control-Allow-Origin': 'https://neogleamz.github.io' };
        const h = E.replyHeaders(cors);
        expect(h).toEqual({
            Vary: 'Origin',
            'Access-Control-Allow-Origin': 'https://neogleamz.github.io',
            'Content-Type': 'application/json',
            'X-Content-Type-Options': 'nosniff'
        });
        expect(h).not.toBe(cors);
        expect(cors).not.toHaveProperty('Content-Type');
    });

    test('a reference code is short, safe text and differs between calls', () => {
        const a = E.buildErrorRef();
        const b = E.buildErrorRef();
        expect(a).toMatch(/^REF-[0-9A-F]{8}$/);
        expect(b).toMatch(/^REF-[0-9A-F]{8}$/);
        expect(a).not.toBe(b);
    });

    test('the server-fault reply is one fixed sentence plus the reference code and nothing else', () => {
        const body = E.serverFaultBody('REF-0A1B2C3D');
        expect(Object.keys(body).sort()).toEqual(['error', 'ref']);
        expect(body.ref).toBe('REF-0A1B2C3D');
        expect(body.error).toBe(`${E.SERVER_FAULT_MESSAGE} (ref REF-0A1B2C3D)`);
        expect(E.SERVER_FAULT_MESSAGE).not.toMatch(/\$\{/);
    });
});

describe.each([['shopify-webhook', WEBHOOK], ['shopify-force-sync', FORCE]])('%s error replies', (_name, src) => {
    const calls = responseCalls(src);

    test('there are no other ways to build a reply', () => {
        expect(src).not.toMatch(/Response\.(?:json|error|redirect)\(/);
        expect(calls.length).toBeGreaterThan(0);
    });

    test('every reply body is JSON (or empty for the preflight)', () => {
        calls.forEach(c => {
            expect(c.text).toMatch(/^new Response\(\s*(?:JSON\.stringify\(|null\s*,)/);
        });
        expect(calls.filter(c => /^new Response\(\s*null\s*,/.test(c.text)).map(c => /status: 204/.test(c.text))).toEqual([true]);
    });

    test('no reply body carries error text, database text or a proxied reply', () => {
        calls.forEach(c => {
            expect(c.text).not.toMatch(/\.message\b|\.details\b|\.hint\b|proxyText|\berr\b|Err\b|firstError|String\(e/);
        });
    });

    test('every error value is a fixed sentence, the server-fault body, or the validated order number', () => {
        calls.forEach(c => {
            const m = /error:\s*([\s\S]*?)\s*\}\s*\)\s*,/.exec(c.text);
            if (!m) {
                // No inline error key: either a success body, an empty preflight, or the server-fault body.
                if (/error/.test(c.text)) expect(c.text).toMatch(/JSON\.stringify\(serverFaultBody\(ref\)\)/);
                return;
            }
            const value = m[1];
            const fixed = /^'[^'\\]*'$/.test(value);
            const orderEcho = value === '`Order #${cleanOrderId} not found in Shopify.`';
            expect({ value, ok: fixed || orderEcho }).toEqual({ value, ok: true });
        });
    });

    test('every server-fault reply is a 500 whose reference code was logged first', () => {
        const faultCalls = calls.filter(c => c.text.includes('serverFaultBody('));
        expect(faultCalls.length).toBeGreaterThan(0);
        faultCalls.forEach(c => {
            expect(c.text).toContain('JSON.stringify(serverFaultBody(ref))');
            expect(c.text).toContain('status: 500');
            const refDecl = src.lastIndexOf('const ref = buildErrorRef();', c.start);
            expect(refDecl).toBeGreaterThan(-1);
            const seg = src.slice(refDecl, c.start);
            expect(seg).toMatch(/console\.error\(`[^`]*\$\{ref\}/);
        });
    });

    test('the final catch answers with the server-fault body, never the error text', () => {
        const lastCatch = src.lastIndexOf('} catch (err: any) {');
        expect(lastCatch).toBeGreaterThan(-1);
        const tail = src.slice(lastCatch);
        expect(tail).toContain('const ref = buildErrorRef();');
        expect(tail).toContain('JSON.stringify(serverFaultBody(ref))');
        expect(tail).toContain('status: 500');
        expect(tail).not.toMatch(/err\.message|status: 400/);
    });
});
