/**
 * chore/backend-security-hardening Batch 3 - Content-Security-Policy (CSP) guards.
 *
 * The page's CSP is a single <meta> tag in index.html. This test reads index.html and assets/js/*.js
 * as text, parses the policy with a tiny parser and runs pure rule functions over it. Each rule is
 * also fed small known-bad policies (the self-tests at the bottom) so a rule that stops biting fails.
 * Plan: docs/plans/chore-backend-security-hardening-pass3.md (Test Plan).
 *
 * Batch 3 adds object-src, base-uri and form-action (they do not fall back to default-src), removes
 * 'unsafe-eval' from script-src and removes four unused connect-src entries.
 * Batch 4 (section "script placement") pins zero inline <script> blocks, the policy tag before every
 * script, and the exact local script load order. Plan: docs/plans/chore-backend-security-hardening-pass4.md.
 * Batch 5 removes 'unsafe-inline' from script-src, pins zero inline handlers, and pins the absence of
 * other inline-script routes. Plan: docs/plans/chore-backend-security-hardening-pass5.md.
 */
const fs = require('fs');
const path = require('path');
const { Buffer } = require('buffer');

const ROOT = path.join(__dirname, '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const JS_DIR = path.join(ROOT, 'assets', 'js');
const JS_FILES = fs
    .readdirSync(JS_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => ({ name: `assets/js/${f}`, src: fs.readFileSync(path.join(JS_DIR, f), 'utf8') }));

// Ratchet pins. If the browser sweep ever proves a library needs 'unsafe-eval', flip this to true and
// name the library and version in this comment.
const EXPECT_UNSAFE_EVAL = false;
// Removed in Batch 5; re-adding it must fail this test.
const EXPECT_UNSAFE_INLINE = false;
// Hash sources allowed in script-src. Empty: no inline script is allowed by hash either.
const EXPECTED_SCRIPT_HASHES = [];
// The local engine host is an allowed connect-src entry (NEXUZ -> BRAINZ).
const EXPECT_LOCAL_ENGINE = true;
// SOCIALZ -> ROSTER uses this host; it stays an allowed connect-src entry.
const EXPECT_CORS_PROXY = true;

const EXPECT = {
    unsafeEval: EXPECT_UNSAFE_EVAL,
    unsafeInline: EXPECT_UNSAFE_INLINE,
    localEngine: EXPECT_LOCAL_ENGINE,
    corsProxy: EXPECT_CORS_PROXY,
};

const LOCAL_ENGINE_HOST = 'http://127.0.0.1:4000';
const CORS_PROXY_HOST = 'https://corsproxy.io';
const PROJECT_HOST = 'https://qefmeivpjyaukbwadgaz.supabase.co';
const REQUIRED_CONNECT_SOURCES = ["'self'", PROJECT_HOST, 'https://*.supabase.co', 'wss://*.supabase.co'];
const REMOVED_CONNECT_HOSTS = [
    'https://cdn.jsdelivr.net',
    'https://cdnjs.cloudflare.com',
    'https://unpkg.com',
    'https://unavatar.io',
];
const EXACT_PINS = {
    'default-src': "'self'",
    'object-src': "'none'",
    'base-uri': "'self'",
    'form-action': "'self'",
};
// Ignored when the policy is delivered by a <meta> tag; adding them would only look protective.
const META_IGNORED = ['frame-ancestors', 'report-uri', 'report-to', 'sandbox'];
const SCHEME_ONLY = /^[a-z][a-z0-9+.-]*:$/i;

// ---------------------------------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------------------------------
function stripHtmlComments(html) {
    return html.replace(/<!--[\s\S]*?-->/g, '');
}

function findCspMetaTags(html) {
    return stripHtmlComments(html).match(/<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/gi) || [];
}

function contentOf(tag) {
    const m = tag.match(/\scontent\s*=\s*"([^"]*)"/i);
    return m ? m[1] : null;
}

function parsePolicy(text) {
    return text
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const [name, ...sources] = part.split(/\s+/);
            return { name: name.toLowerCase(), sources };
        });
}

/** Browsers honour only the first occurrence of a directive, so the map keeps the first. */
function directiveMap(directives) {
    const map = new Map();
    for (const d of directives) {
        if (!map.has(d.name)) map.set(d.name, d.sources);
    }
    return map;
}

function originOfUrl(url) {
    const m = url.match(/^((?:https?|wss?):)?\/\/([^/?#"'\s]+)/i);
    if (!m) return null;
    return `${(m[1] || 'https:').toLowerCase()}//${m[2].toLowerCase()}`;
}

function externalScriptTags(html) {
    return stripHtmlComments(html).match(/<script\b[^>]*\ssrc\s*=\s*["'](?:https?:)?\/\/[^"']+["'][^>]*>/gi) || [];
}

function srcOf(tag) {
    const m = tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i);
    return m ? m[1] : null;
}

/** Origins of literal absolute URLs passed straight to fetch(). Template hosts (`${...}`) are skipped. */
function literalFetchOrigins(files) {
    const found = [];
    const re = /\bfetch\(\s*['"`]((?:https?|wss?):\/\/[^/'"`$?#\s]+)/g;
    for (const { name, src } of files) {
        let m;
        while ((m = re.exec(src)) !== null) found.push({ file: name, origin: originOfUrl(m[1]) });
    }
    return found;
}

function originAllowed(origin, sources) {
    if (sources.includes(origin)) return true;
    const [scheme, host] = origin.split('//');
    return sources.some((s) => {
        const m = s.match(/^([a-z]+:)\/\/\*\.(.+)$/i);
        return Boolean(m) && m[1].toLowerCase() === scheme && host.endsWith(`.${m[2].toLowerCase()}`);
    });
}

// ---------------------------------------------------------------------------------------------------
// Rules (pure; each returns a list of problems, empty when clean)
// ---------------------------------------------------------------------------------------------------
function checkStructure(directives) {
    const problems = [];
    const seen = new Set();
    for (const d of directives) {
        if (seen.has(d.name)) problems.push(`duplicate directive ${d.name} (only the first is used)`);
        seen.add(d.name);
    }
    for (const name of META_IGNORED) {
        if (seen.has(name)) problems.push(`${name} has no effect in a meta-tag policy`);
    }
    return problems;
}

function checkPins(map, expect) {
    const problems = [];
    for (const [name, want] of Object.entries(EXACT_PINS)) {
        const got = map.get(name);
        if (!got) problems.push(`${name} missing`);
        else if (got.join(' ') !== want) problems.push(`${name} is "${got.join(' ')}", expected "${want}"`);
    }
    const script = map.get('script-src') || [];
    if (script.includes("'unsafe-eval'") !== expect.unsafeEval) {
        problems.push(`script-src 'unsafe-eval' should be ${expect.unsafeEval ? 'present' : 'absent'}`);
    }
    if (script.includes("'unsafe-inline'") !== expect.unsafeInline) {
        problems.push(`script-src 'unsafe-inline' should be ${expect.unsafeInline ? 'present' : 'absent'}`);
    }
    return problems;
}

function checkScriptSrc(map, loadedOrigins) {
    const script = map.get('script-src');
    if (!script) return ['script-src missing'];
    const problems = [];
    for (const s of script) {
        if (s.startsWith("'")) {
            if (s.toLowerCase() === "'unsafe-hashes'") problems.push("script-src must not use 'unsafe-hashes'");
        } else if (s === '*' || SCHEME_ONLY.test(s)) {
            problems.push(`script-src source "${s}" is too broad`);
        } else if (s.includes('*')) {
            problems.push(`script-src source "${s}" is a wildcard host`);
        } else if (!/^https:\/\/[^/*]+$/i.test(s)) {
            problems.push(`script-src source "${s}" is not a full https origin`);
        }
    }
    const hosts = script.filter((s) => /^https:\/\//i.test(s)).map((s) => s.toLowerCase());
    for (const origin of new Set(loadedOrigins)) {
        if (!hosts.includes(origin)) problems.push(`script host ${origin} is loaded but not allowed by script-src`);
    }
    for (const host of hosts) {
        if (!loadedOrigins.includes(host)) problems.push(`script-src allows ${host} but no external script loads from it`);
    }
    return problems;
}

/**
 * Batch 5: apart from 'self' and the pinned hash list, script-src carries no keyword or hash source that
 * would let inline script back in. ('unsafe-inline' and 'unsafe-eval' are covered by checkPins.)
 */
function checkScriptKeywordSources(map, allowedHashes) {
    const script = map.get('script-src');
    if (!script) return ['script-src missing'];
    const problems = [];
    for (const s of script.filter((x) => x.startsWith("'"))) {
        const lower = s.toLowerCase();
        if (lower === "'self'" || lower === "'unsafe-inline'" || lower === "'unsafe-eval'") continue;
        if (/^'sha(?:256|384|512)-/.test(lower)) {
            if (!allowedHashes.includes(s)) problems.push(`script-src keyword/hash source ${s} is not in the pinned hash list`);
        } else {
            problems.push(`script-src keyword/hash source ${s} is not allowed`);
        }
    }
    return problems;
}

function checkConnectSrc(map, fetchOrigins, expect) {
    const connect = map.get('connect-src');
    if (!connect) return ['connect-src missing'];
    const problems = [];
    for (const s of connect) {
        if (s === '*' || SCHEME_ONLY.test(s)) problems.push(`connect-src source "${s}" is too broad`);
    }
    for (const host of REMOVED_CONNECT_HOSTS) {
        if (connect.includes(host)) problems.push(`connect-src should not list ${host} (removed in Batch 3, unused)`);
    }
    for (const src of REQUIRED_CONNECT_SOURCES) {
        if (!connect.includes(src)) problems.push(`connect-src is missing required source ${src}`);
    }
    if (connect.includes(LOCAL_ENGINE_HOST) !== expect.localEngine) {
        problems.push(`connect-src local engine host should be ${expect.localEngine ? 'present' : 'absent'}`);
    }
    if (connect.includes(CORS_PROXY_HOST) !== expect.corsProxy) {
        problems.push(`connect-src ${CORS_PROXY_HOST} should be ${expect.corsProxy ? 'present' : 'absent'}`);
    }
    if (map.has('upgrade-insecure-requests')) {
        problems.push('upgrade-insecure-requests would rewrite the local engine host calls to https');
    }
    for (const { file, origin } of fetchOrigins) {
        if (!originAllowed(origin, connect)) problems.push(`${file} fetches ${origin}, which connect-src does not allow`);
    }
    return problems;
}

function checkScriptIntegrity(tags) {
    return tags
        .filter((tag) => !/\sintegrity\s*=\s*["']sha384-/i.test(tag) || !/\scrossorigin\b/i.test(tag))
        .map((tag) => `external script without sha384 integrity + crossorigin: ${srcOf(tag)}`);
}

// ---------------------------------------------------------------------------------------------------
// The live policy
// ---------------------------------------------------------------------------------------------------
const CSP_TAGS = findCspMetaTags(INDEX_HTML);
const POLICY_TEXT = CSP_TAGS.length ? contentOf(CSP_TAGS[0]) || '' : '';
const DIRECTIVES = parsePolicy(POLICY_TEXT);
const POLICY = directiveMap(DIRECTIVES);
const SCRIPT_TAGS = externalScriptTags(INDEX_HTML);
const LOADED_ORIGINS = SCRIPT_TAGS.map((tag) => originOfUrl(srcOf(tag) || ''));
const FETCH_ORIGINS = literalFetchOrigins([{ name: 'index.html', src: INDEX_HTML }, ...JS_FILES]);

describe('CSP meta tag (index.html)', () => {
    test('exactly one CSP meta tag, with content, inside <head>', () => {
        expect(CSP_TAGS).toHaveLength(1);
        expect(POLICY_TEXT.length).toBeGreaterThan(0);
        const stripped = stripHtmlComments(INDEX_HTML);
        const headEnd = stripped.search(/<\/head>/i);
        expect(headEnd).toBeGreaterThan(-1);
        expect(stripped.indexOf(CSP_TAGS[0])).toBeLessThan(headEnd);
    });

    test('no duplicate directives and no directives that a meta tag ignores', () => {
        expect(checkStructure(DIRECTIVES)).toEqual([]);
    });

    test("pins: default-src 'self', object-src 'none', base-uri 'self', form-action 'self', unsafe-eval/unsafe-inline ratchets", () => {
        expect(checkPins(POLICY, EXPECT)).toEqual([]);
    });

    test('script-src is tight and matches the external scripts actually loaded, both ways', () => {
        expect(LOADED_ORIGINS.length).toBeGreaterThan(0);
        expect(checkScriptSrc(POLICY, LOADED_ORIGINS)).toEqual([]);
    });

    test("script-src keyword/hash sources: only 'self' and the pinned hash list (no nonce, strict-dynamic or unsafe-hashes)", () => {
        expect(checkScriptKeywordSources(POLICY, EXPECTED_SCRIPT_HASHES)).toEqual([]);
    });

    test('connect-src: required sources present, removed hosts absent, every literal fetch() origin allowed', () => {
        expect(checkConnectSrc(POLICY, FETCH_ORIGINS, EXPECT)).toEqual([]);
    });

    test('every external script carries sha384 integrity and crossorigin', () => {
        expect(checkScriptIntegrity(SCRIPT_TAGS)).toEqual([]);
    });
});

describe('directive justification guards', () => {
    test("no <base>, <object>, <embed> or <applet> markup (object-src 'none' and base-uri 'self' stay safe)", () => {
        const offenders = [{ name: 'index.html', src: stripHtmlComments(INDEX_HTML) }, ...JS_FILES]
            // Lower-case markup only, so JSDoc types such as Array<Object> are not mistaken for tags.
            .filter(({ src }) => /<(?:base|object|embed|applet)[\s>/]/.test(src) || /createElement\(\s*['"`](?:base|object|embed|applet)['"`]/i.test(src))
            .map(({ name }) => name);
        expect(offenders).toEqual([]);
    });

    test("no <form> in index.html posts to another URL (form-action 'self' stays safe)", () => {
        const forms = stripHtmlComments(INDEX_HTML).match(/<form\b[^>]*>/gi) || [];
        expect(forms.filter((tag) => /\saction\s*=/i.test(tag))).toEqual([]);
        expect(/\sformaction\s*=/i.test(INDEX_HTML)).toBe(false);
    });
});

// ---------------------------------------------------------------------------------------------------
// Batch 4: script placement. index.html holds no inline <script> blocks; every script is an external
// classic file in a pinned order, and the CSP tag comes before the first script.
// Plan: docs/plans/chore-backend-security-hardening-pass4.md (Step 1).
// ---------------------------------------------------------------------------------------------------
const EXPECTED_SCRIPT_TOTAL = 40; // 13 CDN + 27 local
const EXPECTED_CDN_COUNT = 13;
const EXPECTED_LOCAL_ORDER = [
    'system-version', 'system-event-delegator', 'system-theme-boot', 'system-app-core',
    'neogleamz-engine', 'pairing-engine', 'kpi-reports-module', 'profit-forensicz-module', 'system-realtime-sync',
    'system-tools-module', 'bom-module', 'inventory-module', 'packerz-module', 'production-module',
    'sales-module', 'analytics-module', 'ceo-module', 'task-engine', 'print-module', 'scraper-module',
    'socialz-module', 'tipz-module', 'barcodz-module', 'label-designer', 'labelz-module',
    'system-nav-scroll', 'editz-dispatch-module',
];
// Local scripts whose stamp is deliberately not the version-script format. None since 2026-12-25
// (label-designer moved from a fixed "?v=1" to the normal stamp so the version script bumps it).
const VERSION_STAMP_EXCEPTIONS = {};
// Lines in index.html that hold an on<event>= attribute. Batch 5 took this from 13 to 0 (hover moved to
// stylesheet classes, the snapshot resizer to a data-mousedown token); script-src no longer allows them.
const MAX_INLINE_HANDLER_LINES = 0;
const CHARSET_BYTE_LIMIT = 1024;

function scriptTagsOf(html) {
    const stripped = stripHtmlComments(html);
    return [...stripped.matchAll(/<script\b[^>]*>/gi)].map((m) => ({ tag: m[0], index: m.index, src: srcOf(m[0]) }));
}

function isLocalSrc(src) {
    return Boolean(src) && !/^(?:https?:)?\/\//i.test(src);
}

function localNameOf(src) {
    return path.basename(src.split('?')[0], '.js');
}

function checkNoInlineScripts(html) {
    return scriptTagsOf(html)
        .filter((t) => !t.src)
        .map((t) => `inline <script> block at offset ${t.index}`);
}

function checkCspFirst(html) {
    const stripped = stripHtmlComments(html);
    const csp = findCspMetaTags(html);
    if (csp.length !== 1) return [`expected exactly one CSP tag, found ${csp.length}`];
    const cspAt = stripped.indexOf(csp[0]);
    const firstScript = stripped.search(/<script\b/i);
    if (firstScript !== -1 && firstScript < cspAt) return ['a <script> tag appears before the CSP meta tag'];
    return [];
}

function checkCharset(html) {
    const m = html.match(/<meta\s+charset\s*=\s*["']?utf-8["']?\s*\/?>/i);
    if (!m) return ['no <meta charset="UTF-8"> tag'];
    const problems = [];
    const endBytes = Buffer.byteLength(html.slice(0, m.index + m[0].length), 'utf8');
    if (endBytes > CHARSET_BYTE_LIMIT) problems.push(`charset tag ends at byte ${endBytes}, beyond ${CHARSET_BYTE_LIMIT}`);
    const csp = findCspMetaTags(html);
    if (csp.length && html.indexOf(csp[0]) < m.index) problems.push('charset tag must come before the CSP tag');
    return problems;
}

function checkLocalOrder(html, expected) {
    const got = scriptTagsOf(html).filter((t) => isLocalSrc(t.src)).map((t) => localNameOf(t.src));
    return JSON.stringify(got) === JSON.stringify(expected) ? [] : [`local script order is ${got.join(', ')}`];
}

function checkClassicScripts(html) {
    return scriptTagsOf(html)
        .filter((t) => isLocalSrc(t.src))
        .filter((t) => /\stype\s*=\s*["']module["']/i.test(t.tag) || /\s(?:async|defer)\b/i.test(t.tag))
        .map((t) => `local script is not a classic blocking script: ${t.src}`);
}

function definitionCount(src, name) {
    const re = new RegExp(`(?:^|[^\\w.$])(?:window\\.)?${name}\\s*=\\s*(?:async\\s+)?function\\b|function\\s+${name}\\s*\\(`, 'g');
    return (src.match(re) || []).length;
}

function inlineHandlerLineCount(html) {
    return html.split(/\r?\n/).filter((line) => /\son[a-z]+\s*=\s*["']/i.test(line)).length;
}

describe('script placement (Batch 4)', () => {
    const TAGS = scriptTagsOf(INDEX_HTML);
    const LOCAL = TAGS.filter((t) => isLocalSrc(t.src));
    const CDN = TAGS.filter((t) => t.src && !isLocalSrc(t.src));

    test('index.html holds no inline <script> blocks; 40 script tags (13 CDN + 27 local)', () => {
        expect(checkNoInlineScripts(INDEX_HTML)).toEqual([]);
        expect(TAGS).toHaveLength(EXPECTED_SCRIPT_TOTAL);
        expect(CDN).toHaveLength(EXPECTED_CDN_COUNT);
        expect(LOCAL).toHaveLength(EXPECTED_LOCAL_ORDER.length);
    });

    test('the CSP meta tag comes before the first <script>', () => {
        expect(checkCspFirst(INDEX_HTML)).toEqual([]);
    });

    test('charset comes before the CSP tag and within the first 1024 bytes', () => {
        expect(checkCharset(INDEX_HTML)).toEqual([]);
    });

    test('local scripts load in the pinned order', () => {
        expect(checkLocalOrder(INDEX_HTML, EXPECTED_LOCAL_ORDER)).toEqual([]);
    });

    test('system-app-core loads after the supabase-js and DOMPurify tags; system-theme-boot sits in <head> before the first <style>', () => {
        const at = (pred) => TAGS.findIndex(pred);
        const core = at((t) => isLocalSrc(t.src) && localNameOf(t.src) === 'system-app-core');
        const supa = at((t) => /@supabase\/supabase-js@/.test(t.src || ''));
        const purify = at((t) => /dompurify/i.test(t.src || ''));
        expect(core).toBeGreaterThan(-1);
        expect(supa).toBeGreaterThan(-1);
        expect(purify).toBeGreaterThan(-1);
        expect(core).toBeGreaterThan(supa);
        expect(core).toBeGreaterThan(purify);

        const stripped = stripHtmlComments(INDEX_HTML);
        const boot = TAGS.find((t) => isLocalSrc(t.src) && localNameOf(t.src) === 'system-theme-boot');
        expect(boot).toBeDefined();
        expect(boot.index).toBeLessThan(stripped.search(/<\/head>/i));
        expect(boot.index).toBeLessThan(stripped.search(/<style\b/i));
    });

    test('local scripts are classic, exist on disk and carry a version stamp', () => {
        expect(checkClassicScripts(INDEX_HTML)).toEqual([]);
        for (const t of LOCAL) {
            const [file, query = ''] = t.src.split('?');
            expect(fs.existsSync(path.join(ROOT, file))).toBe(true);
            const stamp = (query.match(/(?:^|&)v=([^&]+)/) || [])[1];
            const name = localNameOf(t.src);
            if (VERSION_STAMP_EXCEPTIONS[name]) expect(stamp).toBe(VERSION_STAMP_EXCEPTIONS[name]);
            else expect(stamp).toMatch(/^v\.\d{4}\.\d{2}\.\d{2}\.\d{4}$/);
        }
    });

    test('the snapshot manager functions are defined once, in inventory-module.js only', () => {
        const inventory = JS_FILES.find((f) => f.name === 'assets/js/inventory-module.js');
        expect(inventory).toBeDefined();
        for (const name of ['openSnapshotManager', 'closeSnapshotManager', 'handleCreateSnapshot']) {
            expect(definitionCount(inventory.src, name)).toBe(1);
            const elsewhere = [{ name: 'index.html', src: INDEX_HTML }, ...JS_FILES]
                .filter((f) => f.name !== inventory.name && definitionCount(f.src, name) > 0)
                .map((f) => f.name);
            expect(elsewhere).toEqual([]);
        }
    });

    test('no inline on<event>= attribute lines remain in index.html', () => {
        expect(inlineHandlerLineCount(INDEX_HTML)).toBeLessThanOrEqual(MAX_INLINE_HANDLER_LINES);
    });

    test('the Force Sync input uses the delegator token, not an inline key handler', () => {
        const tag = (INDEX_HTML.match(/<input\b[^>]*\sid="forceSyncInput"[^>]*>/) || [])[0];
        expect(tag).toBeDefined();
        expect(/\sonkey(?:press|down|up)\s*=/i.test(tag)).toBe(false);
        expect(tag).toContain('data-keydown="keydown_enter_triggerForceSync"');
    });

    describe('rule self-tests (each Batch 4 rule bites on a bad fixture)', () => {
        const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">';
        const GOOD = `<html><head><meta charset="UTF-8">${CSP}<script src="assets/js/a.js?v=1"></script></head><body><script src="assets/js/b.js?v=1"></script></body></html>`;

        test('the good fixture is clean', () => {
            expect(checkNoInlineScripts(GOOD)).toEqual([]);
            expect(checkCspFirst(GOOD)).toEqual([]);
            expect(checkCharset(GOOD)).toEqual([]);
            expect(checkLocalOrder(GOOD, ['a', 'b'])).toEqual([]);
            expect(checkClassicScripts(GOOD)).toEqual([]);
        });

        test('an inline script block is caught', () => {
            expect(checkNoInlineScripts(GOOD.replace('</body>', '<script>let x = 1;</script></body>'))).toHaveLength(1);
        });

        test('an inline script inside an HTML comment is ignored', () => {
            expect(checkNoInlineScripts(GOOD.replace('</body>', '<!-- <script>x()</script> --></body>'))).toEqual([]);
        });

        test('a CSP tag after a script is caught', () => {
            const bad = GOOD.replace(CSP, '').replace('</head>', `${CSP}</head>`);
            expect(checkCspFirst(bad).some((p) => p.includes('before the CSP'))).toBe(true);
        });

        test('charset pushed past 1024 bytes or after the CSP tag is caught', () => {
            const late = GOOD.replace('<meta charset="UTF-8">', `<!-- ${'x'.repeat(1100)} --><meta charset="UTF-8">`);
            expect(checkCharset(late).some((p) => p.includes('beyond'))).toBe(true);
            const after = GOOD.replace('<meta charset="UTF-8">', '').replace(CSP, `${CSP}<meta charset="UTF-8">`);
            expect(checkCharset(after).some((p) => p.includes('before the CSP'))).toBe(true);
        });

        test('a swapped local load order is caught', () => {
            expect(checkLocalOrder(GOOD, ['b', 'a'])).toHaveLength(1);
        });

        test('a module, async or defer local script is caught', () => {
            expect(checkClassicScripts(GOOD.replace('a.js?v=1"', 'a.js?v=1" type="module"'))).toHaveLength(1);
            expect(checkClassicScripts(GOOD.replace('a.js?v=1"', 'a.js?v=1" defer'))).toHaveLength(1);
            expect(checkClassicScripts(GOOD.replace('a.js?v=1"', 'a.js?v=1" async'))).toHaveLength(1);
        });

        test('definition counting sees window.x = function, function x( and ignores calls', () => {
            expect(definitionCount('window.foo = function() {}', 'foo')).toBe(1);
            expect(definitionCount('function foo() {}', 'foo')).toBe(1);
            expect(definitionCount('foo(); window.foo(); other.foo = function() {}', 'foo')).toBe(0);
        });

        test('inline handler lines are counted', () => {
            expect(inlineHandlerLineCount('<div onmouseover="a()"></div>\n<p data-click="x"></p>\r\n<i onblur=\'b()\'></i>')).toBe(2);
        });
    });
});

// ---------------------------------------------------------------------------------------------------
// Batch 5: no other inline-script routes. With 'unsafe-inline' gone from script-src these would be
// refused by the browser anyway; the pins keep the source from growing new ones.
// Plan: docs/plans/chore-backend-security-hardening-pass5.md (Step 1).
// ---------------------------------------------------------------------------------------------------
// The one known on<event>= line left inside a run-time template (inventory-module.js:2803): the sanitizer
// strips it. The system-app-core and tipz-module lines became delegator tokens in fix/hub-bug-fixes pass 1.
// The count must not grow.
const MAX_JS_INLINE_HANDLER_LINES = 1;
const INLINE_SCRIPT_ROUTES = [
    ['setAttribute(on...)', /setAttribute\(\s*['"`]on/i],
    ["createElement('script')", /createElement\(\s*['"`]script['"`]/i],
    ['new Function(', /\bnew\s+Function\s*\(/],
    ['eval(', /\beval\s*\(/],
    ['string argument to setTimeout/setInterval', /\bset(?:Timeout|Interval)\s*\(\s*['"`]/],
    ['<script inside a template', /<script\b/i],
];

function checkNoJavascriptUrls(html) {
    return /javascript:/i.test(stripHtmlComments(html)) ? ['index.html contains a javascript: URL'] : [];
}

function checkInlineScriptRoutes(files) {
    const problems = [];
    for (const { name, src } of files) {
        for (const [label, re] of INLINE_SCRIPT_ROUTES) {
            if (re.test(src)) problems.push(`${name} contains ${label}`);
        }
    }
    return problems;
}

function jsInlineHandlerLineCount(files) {
    return files.reduce((sum, { src }) => sum + inlineHandlerLineCount(src), 0);
}

describe('no other inline-script routes (Batch 5)', () => {
    test('index.html has no javascript: URL', () => {
        expect(checkNoJavascriptUrls(INDEX_HTML)).toEqual([]);
    });

    test('assets/js has no setAttribute(on...), script element creation, new Function, eval, string timers or <script in templates', () => {
        expect(checkInlineScriptRoutes(JS_FILES)).toEqual([]);
    });

    test('inline on<event>= attribute lines in assets/js do not grow past the 1 known dead template handler', () => {
        expect(jsInlineHandlerLineCount(JS_FILES)).toBeLessThanOrEqual(MAX_JS_INLINE_HANDLER_LINES);
    });

    describe('rule self-tests (each Batch 5 route rule bites on a bad fixture)', () => {
        test('a javascript: URL is caught, but not inside an HTML comment', () => {
            expect(checkNoJavascriptUrls('<a href="javascript:void(0)">x</a>')).toHaveLength(1);
            expect(checkNoJavascriptUrls('<!-- javascript:x --><p></p>')).toEqual([]);
        });

        test.each([
            ['setAttribute(on...)', "el.setAttribute('onclick', 'x()');"],
            ["createElement('script')", "const s = document.createElement('script');"],
            ['new Function(', "const f = new Function('return 1');"],
            ['eval(', "window.eval('1');"],
            ['string argument to setTimeout/setInterval', "setTimeout('tick()', 10);"],
            ['<script inside a template', 'el.innerHTML = `<script>x()</script>`;'],
        ])('%s is caught', (label, src) => {
            expect(checkInlineScriptRoutes([{ name: 'fixture.js', src }])).toEqual([`fixture.js contains ${label}`]);
        });

        test('clean code is not flagged', () => {
            const src = "setTimeout(() => run(), 10); el.addEventListener('click', go); const scriptName = 'a';";
            expect(checkInlineScriptRoutes([{ name: 'fixture.js', src }])).toEqual([]);
        });

        test('inline handler lines in script files are counted across files', () => {
            const files = [
                { name: 'a.js', src: 'html += `<i onblur="x()"></i>`;\nconst ok = 1;' },
                { name: 'b.js', src: "html += '<b onmouseover=\"y()\"></b>';" },
            ];
            expect(jsInlineHandlerLineCount(files)).toBe(2);
        });
    });
});

describe('rule self-tests (each rule bites on a known-bad policy)', () => {
    const GOOD =
        "default-src 'self'; script-src 'self' https://cdn.example.test; " +
        `connect-src 'self' ${PROJECT_HOST} https://*.supabase.co wss://*.supabase.co ${LOCAL_ENGINE_HOST} ${CORS_PROXY_HOST}; ` +
        "object-src 'none'; base-uri 'self'; form-action 'self';";
    const LOADED = ['https://cdn.example.test'];
    const FETCHED = [
        { file: 'fixture.js', origin: LOCAL_ENGINE_HOST },
        { file: 'fixture.js', origin: 'https://abc.supabase.co' },
    ];

    function allProblems(policyText, loaded = LOADED, fetched = FETCHED) {
        const directives = parsePolicy(policyText);
        const map = directiveMap(directives);
        return [
            ...checkStructure(directives),
            ...checkPins(map, EXPECT),
            ...checkScriptSrc(map, loaded),
            ...checkScriptKeywordSources(map, EXPECTED_SCRIPT_HASHES),
            ...checkConnectSrc(map, fetched, EXPECT),
        ];
    }

    test('the good fixture is clean', () => {
        expect(allProblems(GOOD)).toEqual([]);
    });

    test('parser reads the tag, not a comment that mentions a directive', () => {
        const html = "<!-- report-uri <meta http-equiv=\"Content-Security-Policy\" content=\"x\"> --><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'\">";
        const tags = findCspMetaTags(html);
        expect(tags).toHaveLength(1);
        expect(contentOf(tags[0])).toBe("default-src 'self'");
    });

    test.each([
        ['wildcard in script-src', (p) => p.replace("script-src 'self'", "script-src 'self' *"), 'too broad'],
        ['scheme-only script source', (p) => p.replace("script-src 'self'", "script-src 'self' https:"), 'too broad'],
        ['unused script host', (p) => p.replace("script-src 'self'", "script-src 'self' https://unused.example.test"), 'no external script loads'],
        ["'unsafe-eval' re-added", (p) => p.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'"), "'unsafe-eval' should be absent"],
        ["'unsafe-inline' re-added", (p) => p.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"), "'unsafe-inline' should be absent"],
        ['script hash added', (p) => p.replace("script-src 'self'", "script-src 'self' 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='"), 'not in the pinned hash list'],
        ['script nonce added', (p) => p.replace("script-src 'self'", "script-src 'self' 'nonce-abc123'"), 'keyword/hash source'],
        ["'strict-dynamic' added", (p) => p.replace("script-src 'self'", "script-src 'self' 'strict-dynamic'"), 'keyword/hash source'],
        ["'unsafe-hashes' added", (p) => p.replace("script-src 'self'", "script-src 'self' 'unsafe-hashes'"), 'keyword/hash source'],
        ['form-action deleted', (p) => p.replace(" form-action 'self';", ''), 'form-action missing'],
        ['object-src loosened', (p) => p.replace("object-src 'none'", "object-src 'self'"), 'object-src is'],
        ['removed host re-added', (p) => p.replace("connect-src 'self'", "connect-src 'self' https://unpkg.com"), 'removed in Batch 3'],
        ['scheme-only connect source', (p) => p.replace("connect-src 'self'", "connect-src 'self' https:"), 'too broad'],
        ['upgrade-insecure-requests added', (p) => `${p} upgrade-insecure-requests;`, 'upgrade-insecure-requests'],
        ['frame-ancestors in a meta policy', (p) => `${p} frame-ancestors 'none';`, 'no effect in a meta-tag'],
        ['duplicate directive', (p) => `${p} script-src 'self';`, 'duplicate directive'],
    ])('%s', (_label, mutate, expected) => {
        const problems = allProblems(mutate(GOOD));
        expect(problems.some((msg) => msg.includes(expected))).toBe(true);
    });

    test('a loaded script host missing from script-src is caught', () => {
        const problems = allProblems(GOOD, [...LOADED, 'https://other.example.test']);
        expect(problems.some((msg) => msg.includes('loaded but not allowed'))).toBe(true);
    });

    test('a literal fetch() origin missing from connect-src is caught', () => {
        const problems = allProblems(GOOD, LOADED, [...FETCHED, { file: 'fixture.js', origin: 'https://elsewhere.example.test' }]);
        expect(problems.some((msg) => msg.includes('connect-src does not allow'))).toBe(true);
    });

    test('a script tag without integrity is caught', () => {
        expect(checkScriptIntegrity(['<script src="https://cdn.example.test/a.js"></script>'])).toHaveLength(1);
    });
});
