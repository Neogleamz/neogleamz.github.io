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
 */
const fs = require('fs');
const path = require('path');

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
// Batch 5 removes this and flips the pin.
const EXPECT_UNSAFE_INLINE = true;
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

describe('rule self-tests (each rule bites on a known-bad policy)', () => {
    const GOOD =
        "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.example.test; " +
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
