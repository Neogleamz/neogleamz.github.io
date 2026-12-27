/**
 * fix/hub-followups Batch 2 of 2 - source pins for the Hub-to-phone links (cycle count, packing camera).
 * Nothing is executed: the four modules are read as text and checked against the plan
 * docs/plans/fix-hub-followups-pass2.md. Pins cover the intended end state of the code.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const INVENTORY = 'assets/js/inventory-module.js';
const PACKERZ = 'assets/js/packerz-module.js';
const SCANNER = 'tools/remote-scanner.html';
const CAPTURE = 'tools/remote-capture.html';
const GLOBAL_SYNC = 'assets/js/system-realtime-sync.js';
const LINK_FILES = [INVENTORY, PACKERZ, SCANNER, CAPTURE];

const HUB_ERROR_TEXT = 'Could not start a secure link. Reload the Hub and try again.';
const PHONE_ERROR_TEXT = 'Could not join the secure link';
/** The server-checked options: a fresh copy from the engine, or the literal object (never the frozen constant). */
const OPTIONS_RE = /\blinkChannelOptions\s*\(\s*\)$|^\{\s*config\s*:\s*\{\s*private\s*:\s*true\s*,?\s*\}\s*,?\s*\}$/;

// ---------------------------------------------------------------- small source helpers

/** True when the pattern is found; used instead of toMatch so a failure does not print a whole file. */
const has = (text, re) => (typeof text === 'string' ? re.test(text) : false);

/** Replaces comments with spaces (same length), leaving strings and templates intact. */
function stripComments(src) {
    let out = '';
    let i = 0;
    const n = src.length;
    while (i < n) {
        const c = src[i];
        const d = src[i + 1];
        if (c === '/' && d === '/') {
            while (i < n && src[i] !== '\n') { out += ' '; i++; }
        } else if (c === '/' && d === '*') {
            const end = src.indexOf('*/', i + 2);
            const stop = end === -1 ? n : end + 2;
            while (i < stop) { out += src[i] === '\n' ? '\n' : ' '; i++; }
        } else if (c === '\'' || c === '"') {
            out += c; i++;
            while (i < n && src[i] !== c && src[i] !== '\n') {
                if (src[i] === '\\') { out += src[i++]; }
                out += src[i++];
            }
            if (i < n) out += src[i++];
        } else if (c === '`') {
            out += c; i++;
            let depth = 0;
            while (i < n) {
                if (src[i] === '\\') { out += src[i++] + (src[i] || ''); i++; continue; }
                if (depth === 0 && src[i] === '`') break;
                if (src[i] === '$' && src[i + 1] === '{') { depth++; out += '${'; i += 2; continue; }
                if (depth > 0 && src[i] === '}') depth--;
                out += src[i++];
            }
            if (i < n) out += src[i++];
        } else {
            out += c; i++;
        }
    }
    return out;
}

/** Index of the bracket that closes the one at openIdx (string/template aware), or -1. */
function matchClose(src, openIdx) {
    const open = src[openIdx];
    const close = { '(': ')', '{': '}', '[': ']' }[open];
    let depth = 0;
    for (let i = openIdx; i < src.length; i++) {
        const c = src[i];
        if (c === '\'' || c === '"') {
            i++;
            while (i < src.length && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') i++; i++; }
        } else if (c === '`') {
            i++;
            let tdepth = 0;
            while (i < src.length) {
                if (src[i] === '\\') { i += 2; continue; }
                if (tdepth === 0 && src[i] === '`') break;
                if (src[i] === '$' && src[i + 1] === '{') { tdepth++; i += 2; continue; }
                if (tdepth > 0 && src[i] === '}') tdepth--;
                i++;
            }
        } else if (c === open) {
            depth++;
        } else if (c === close) {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

/** Splits an argument list on top-level commas (brackets, strings and templates respected). */
function splitArgs(text) {
    const args = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(' || c === '{' || c === '[') {
            const end = matchClose(text, i);
            if (end === -1) break;
            i = end;
        } else if (c === '\'' || c === '"' || c === '`') {
            // skip to the closing quote the same way matchClose does
            let j = i + 1;
            if (c === '`') {
                let tdepth = 0;
                while (j < text.length) {
                    if (text[j] === '\\') { j += 2; continue; }
                    if (tdepth === 0 && text[j] === '`') break;
                    if (text[j] === '$' && text[j + 1] === '{') { tdepth++; j += 2; continue; }
                    if (tdepth > 0 && text[j] === '}') tdepth--;
                    j++;
                }
            } else {
                while (j < text.length && text[j] !== c) { if (text[j] === '\\') j++; j++; }
            }
            i = j;
        } else if (c === ',') {
            args.push(text.slice(start, i).trim());
            start = i + 1;
        }
    }
    const last = text.slice(start).trim();
    if (last !== '') args.push(last);
    return args;
}

/** Code the page runs: the whole file for .js, the inline script blocks for .html. */
function codeOf(rel) {
    const raw = read(rel);
    if (!rel.endsWith('.html')) return stripComments(raw);
    const blocks = [];
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(raw)) !== null) blocks.push(m[1]);
    return stripComments(blocks.join('\n'));
}

/** Every `.channel(` call in the code: { args: string[], text }. */
function channelCalls(code) {
    const calls = [];
    const re = /\.channel\s*\(/g;
    let m;
    while ((m = re.exec(code)) !== null) {
        const open = m.index + m[0].length - 1;
        const close = matchClose(code, open);
        if (close === -1) continue;
        const inner = code.slice(open + 1, close);
        calls.push({ args: splitArgs(inner), text: inner.trim() });
    }
    return calls;
}

/** Body text of a named function (declaration or `x.name = function` assignment), or null. */
function functionBody(code, name) {
    const re = new RegExp('(?:function\\s+' + name + '\\b|\\b' + name + '\\s*=\\s*(?:async\\s+)?function\\b)\\s*\\(');
    const m = re.exec(code);
    if (!m) return null;
    const paramsOpen = m.index + m[0].length - 1;
    const paramsClose = matchClose(code, paramsOpen);
    if (paramsClose === -1) return null;
    const bodyOpen = code.indexOf('{', paramsClose);
    if (bodyOpen === -1) return null;
    const bodyClose = matchClose(code, bodyOpen);
    if (bodyClose === -1) return null;
    return code.slice(bodyOpen, bodyClose + 1);
}

// ---------------------------------------------------------------- helper self-checks

describe('source helpers used by the pins', () => {
    test('read call arguments and function bodies correctly', () => {
        const code = stripComments("// a.channel(x)\nconst c = a.channel(f('x,y', {z:[1,2]}), OPTS); /* b.channel(q) */\nfunction go(a) { return `${a},)`; }");
        const calls = channelCalls(code);
        expect(calls).toHaveLength(1);
        expect(calls[0].args).toEqual(["f('x,y', {z:[1,2]})", 'OPTS']);
        expect(functionBody(code, 'go')).toBe('{ return `${a},)`; }');
    });
});

// ---------------------------------------------------------------- the pins

describe('Hub phone-link channels', () => {
    test.each(LINK_FILES)('pins server-checked link channels: %s', (rel) => {
        const calls = channelCalls(codeOf(rel));
        expect(calls.length).toBeGreaterThanOrEqual(1);
        calls.forEach((call) => {
            expect(call.args.length).toBe(2);
            expect(call.args[1]).toMatch(OPTIONS_RE);
        });
    });

    test('pins no one-argument channel on any link path', () => {
        LINK_FILES.forEach((rel) => {
            const code = codeOf(rel);
            // a link name built inline or through the old prefix constant must never reach a one-argument call
            channelCalls(code).forEach((call) => {
                if (/neogleamz-(cc|camera)-sync|linkTopic|CHANNEL_PREFIX|channelName/.test(call.text)) {
                    expect(call.args.length).toBe(2);
                }
            });
            expect(has(code, /\.channel\s*\(\s*CAMERA_PAIRING_CHANNEL_PREFIX\b/)).toBe(false);
        });
    });

    test('pins one shared option object in the engine', () => {
        const PE = require('../assets/js/pairing-engine.js');
        expect(PE.LINK_CHANNEL_OPTIONS).toEqual({ config: { private: true } });
        expect(Object.isFrozen(PE.LINK_CHANNEL_OPTIONS)).toBe(true);
        const a = PE.linkChannelOptions();
        expect(a).toEqual(PE.LINK_CHANNEL_OPTIONS);
        expect(a).not.toBe(PE.linkChannelOptions());
        expect(Object.isFrozen(a)).toBe(false);
    });

    test('pins link names built by the engine in the Hub modules', () => {
        const inv = codeOf(INVENTORY);
        const pk = codeOf(PACKERZ);
        expect(has(inv, /linkTopic\(\s*'cc'\s*,/)).toBe(true);
        expect(has(pk, /linkTopic\(\s*'camera'\s*,/)).toBe(true);
        expect(has(inv, /`neogleamz-cc-sync-\$\{/)).toBe(false);
    });
});

describe('Hub link start order', () => {
    const cases = [
        { file: INVENTORY, start: 'startCcPairing', open: 'ccOpenPairingChannel' },
        { file: PACKERZ, start: 'beginCameraPairing', open: 'openCameraPairingChannel' }
    ];

    test.each(cases)('pins fail-closed link start: $start', ({ file, start, open }) => {
        const body = functionBody(codeOf(file), start);
        expect(body).not.toBeNull();
        expect(has(body, /\.channel\s*\(/)).toBe(false);
        const reg = body.search(/\bregisterLink\s*\(/);
        const opened = body.search(new RegExp('\\b' + open + '\\s*\\('));
        expect(reg).toBeGreaterThan(-1);
        expect(opened).toBeGreaterThan(reg);
        // a refused registration returns before the channel is opened
        expect(has(body.slice(reg, opened), /return\s+false/)).toBe(true);
        // the registration result is awaited, so the QR code can only follow a stored link
        expect(has(body.slice(0, reg), /await\s+[\w$.]*\s*$/)).toBe(true);
    });

    test.each(cases)('pins the channel opener only after registration: $open', ({ file, open }) => {
        const code = codeOf(file);
        const body = functionBody(code, open);
        expect(body).not.toBeNull();
        expect(channelCalls(body)).toHaveLength(1);
    });
});

describe('Hub link revocation', () => {
    test.each([
        [INVENTORY, 'stopCcPairing'],
        [PACKERZ, 'endCameraPairing']
    ])('pins link revocation on every exit: %s', (file, fn) => {
        const body = functionBody(codeOf(file), fn);
        expect(body).not.toBeNull();
        expect(has(body, /\brevokeLink\s*\(/)).toBe(true);
    });

    test('pins every Hub exit routed through the revoking function', () => {
        const inv = codeOf(INVENTORY);
        const pk = codeOf(PACKERZ);
        // renewal and Close go through the stop/end functions, which revoke
        expect(has(functionBody(inv, 'startCcPairing'), /\bstopCcPairing\s*\(/)).toBe(true);
        expect(has(functionBody(pk, 'beginCameraPairing'), /\bendCameraPairing\s*\(/)).toBe(true);
    });
});

describe('secure-link messages', () => {
    test.each([INVENTORY, PACKERZ])('pins the secure-link error text in the Hub module: %s', (rel) => {
        expect(read(rel).includes(HUB_ERROR_TEXT)).toBe(true);
    });

    test.each([SCANNER, CAPTURE])('pins the secure-link error text on the phone page: %s', (rel) => {
        expect(read(rel).includes(PHONE_ERROR_TEXT)).toBe(true);
    });
});

describe('global data-sync channel', () => {
    test('leaves the global data-sync channel as it is', () => {
        const code = codeOf(GLOBAL_SYNC);
        const calls = channelCalls(code);
        expect(calls.length).toBeGreaterThanOrEqual(1);
        calls.forEach((call) => {
            expect(call.args.length).toBe(1);
            expect(call.text).toMatch(/CHANNEL_TOPIC/);
        });
        expect(has(code, /\bprivate\s*:/)).toBe(false);
        expect(has(code, /LINK_CHANNEL_OPTIONS|linkChannelOptions|linkTopic|registerLink/)).toBe(false);
        expect(has(code, /const CHANNEL_TOPIC = 'neogleamz-global-sync';/)).toBe(true);
    });
});
