/**
 * chore/backend-security-hardening Batch 1 - edge-function security guards.
 *
 * The edge functions are Deno TypeScript and cannot be imported by Jest, so (like
 * tests/webhook-label-tags.test.js) this test reads the REAL source as text, extracts the sentinel
 * blocks, strips their few type annotations and evaluates them. Node's built-in Web Crypto computes
 * real HMAC signatures, so the signature test fails if the check ever becomes a plain string compare.
 * Plan: docs/plans/chore-backend-security-hardening-pass1.md (Items 1-3 and Test Plan).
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
// Items 1 + 2: ordering guards in the webhook handler
// ---------------------------------------------------------------------------------------------
describe('shopify-webhook handler ordering', () => {
    const replayStart = WEBHOOK.indexOf("payload.action === 'replay'");
    const nativeStart = WEBHOOK.indexOf('// NATIVE WEBHOOK INGESTION');
    const REPLAY = WEBHOOK.slice(replayStart, nativeStart);

    test("the replay branch is chosen in exactly one place", () => {
        expect(count(WEBHOOK, /action === 'replay'/g)).toBe(1);
        expect(replayStart).toBeGreaterThan(-1);
        expect(nativeStart).toBeGreaterThan(replayStart);
    });

    test('native ingest verifies the signature before the first webhook-log insert, and rejects with 401', () => {
        const verifyCall = WEBHOOK.indexOf('verifyShopifyWebhook(rawBuffer, hmacHeader', nativeStart);
        const firstInsert = WEBHOOK.indexOf("shopify_webhook_logs').insert");
        expect(verifyCall).toBeGreaterThan(nativeStart);
        expect(firstInsert).toBeGreaterThan(verifyCall);
        const between = WEBHOOK.slice(verifyCall, firstInsert);
        expect(between).toMatch(/return new Response\('Unauthorized', \{ status: 401/);
        // The verify function is defined only in the sentinel block.
        expect(count(WEBHOOK, /function verifyShopifyWebhook\(/g)).toBe(1);
    });

    test('replay: bearer token, getUser and admin role are checked before any webhook-log read', () => {
        const order = [
            'if (!token)',
            'auth.getUser(token)',
            "profile?.role !== 'admin'",
            "from('shopify_webhook_logs').select("
        ].map(s => REPLAY.indexOf(s));
        order.forEach(i => expect(i).toBeGreaterThan(-1));
        for (let k = 1; k < order.length; k++) expect(order[k]).toBeGreaterThan(order[k - 1]);
        // The first webhook-log select anywhere in the file is the replay one (after the admin gate).
        expect(WEBHOOK.indexOf("shopify_webhook_logs').select")).toBe(replayStart + REPLAY.indexOf("shopify_webhook_logs').select"));
    });

    test('replay: event id must be a string of at most 200 characters, else a generic 400', () => {
        const adminCheck = REPLAY.indexOf("profile?.role !== 'admin'");
        const typeCheck = REPLAY.indexOf("typeof replayEventId !== 'string'");
        const lenCheck = REPLAY.indexOf('replayEventId.length > 200');
        const audit = REPLAY.indexOf("from('admin_audit_logs').insert(");
        expect(typeCheck).toBeGreaterThan(adminCheck);
        expect(lenCheck).toBeGreaterThan(adminCheck);
        expect(audit).toBeGreaterThan(lenCheck);
        const badReq = REPLAY.slice(lenCheck, audit);
        expect(badReq).toContain('status: 400');
        expect(badReq).not.toMatch(/replayEventId\s*\}|\$\{replayEventId\}/); // generic message, no echo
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
        const responses = count(src, /new Response\(/g);
        const withCors = count(src, /headers:\s*(?:corsHeaders\b|\{\s*\.\.\.corsHeaders\b)/g);
        expect(responses).toBeGreaterThan(0);
        expect(withCors).toBe(responses);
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
        expect(seg).toMatch(/headers:\s*(?:corsHeaders\b|\{\s*\.\.\.corsHeaders\b)/);
    });

    test('the admin gate runs before the first Shopify fetch', () => {
        const firstFetch = FORCE.indexOf('await fetch(');
        expect(FORCE.indexOf('auth.getUser(jwt)')).toBeGreaterThan(-1);
        expect(FORCE.indexOf('auth.getUser(jwt)')).toBeLessThan(firstFetch);
        expect(FORCE.indexOf("profile?.role !== 'admin'")).toBeLessThan(firstFetch);
    });

    test('the proxy still re-signs the order for the webhook', () => {
        expect(FORCE).toContain("'x-shopify-hmac-sha256': hmac");
        expect(FORCE).toContain('const hmac = await generateHmac(rawPayload, SHOPIFY_WEBHOOK_SECRET);');
    });
});
