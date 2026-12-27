/**
 * @jest-environment jsdom
 *
 * feat/profit-numbers-fix Batch 3 - CHANNEL FEES card (NEXUZ -> SALEZ, after the Shopify Billing card).
 *
 * Loads the REAL engine, the REAL system-tools-module.js (fenced section CHANNEL FEES PANEL) and the REAL
 * system-event-delegator.js (loader pattern of tests/sop-editor-toolbar.test.js 42-53), with the card
 * markup cut from the real index.html and a mocked supabaseClient on window. The rate list is built from
 * text only; database text (notes, channel values, error text) is shown as text or replaced by fixed text.
 * Plan: docs/plans/feat-profit-numbers-fix-pass3.md ("Test plan", owner questions 16 and 21).
 * All rates are SYNTHETIC.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const INDEX_HTML = read('index.html');
const TOOLS_SRC = read('assets/js/system-tools-module.js');
const DELEGATOR_SRC = read('assets/js/system-event-delegator.js');

const SEC_BEGIN = '// --- CHANNEL FEES PANEL (BEGIN) ---';
const SEC_END = '// --- CHANNEL FEES PANEL (END) ---';
const SECTION = (TOOLS_SRC.indexOf(SEC_BEGIN) !== -1 && TOOLS_SRC.indexOf(SEC_END) > TOOLS_SRC.indexOf(SEC_BEGIN))
    ? TOOLS_SRC.slice(TOOLS_SRC.indexOf(SEC_BEGIN), TOOLS_SRC.indexOf(SEC_END) + SEC_END.length) : '';
const ALIAS_COMMENT = '<!-- 3b. SKU Alias Manager -->';
/** The card markup: from the tag that carries id="chFeeCard" up to the SKU Alias Manager comment. */
const CARD = (() => {
    const at = INDEX_HTML.indexOf('id="chFeeCard"');
    if (at === -1) return '';
    const start = INDEX_HTML.lastIndexOf('<', at);
    const end = INDEX_HTML.indexOf(ALIAS_COMMENT, at);
    return end > start ? INDEX_HTML.slice(start, end) : '';
})();

/** Fixed texts (contract with the panel builder). */
const TXT = Object.freeze({
    loading: 'Loading rates...',
    bannerTitle: 'Rate table unavailable',
    bannerLine: 'Using built-in defaults',
    empty: 'No custom rates, built-in defaults apply',
    unreadable: 'Unreadable rate row',
    current: 'Current'
});
const MSG = Object.freeze({
    channel: 'Choose a channel.',
    pct: 'Percent fee: enter 0 to 100 with up to 3 decimals, for example 2.9.',
    flat: 'Flat fee: enter dollars with up to 2 decimals, for example 0.30.',
    date: 'Effective from: enter a real date from 2000-01-01 up to one year ahead.',
    note: 'Note: keep it to 120 characters or fewer.',
    duplicate: 'A rate for that channel and date already exists. Pick a different date.',
    admin: 'Only admin accounts can change rates.',
    generic: 'Could not save the rate. Try again.'
});
const TODAY = new Date(2026, 11, 27, 12, 0, 0); // 2026-12-27 local, frozen

const RATES = () => [
    { id: 'r1', channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01', note: null },
    { id: 'r2', channel: 'web', pct_rate: 0.031, flat_fee: 0.3, effective_from: '2026-06-01', note: 'Mid-year change' },
    { id: 'r3', channel: 'web', pct_rate: 0.035, flat_fee: 0.3, effective_from: '2027-03-01', note: 'Announced change' }, // future: not current
    { id: 'r4', channel: 'ebay', pct_rate: 0.2388, flat_fee: 0, effective_from: '2000-01-01', note: null },
    { id: 'r5', channel: 'etsy', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01', note: null },
    { id: 'r6', channel: 'tiktok', pct_rate: '0.04', flat_fee: '0.30', effective_from: '2000-01-01', note: null }
];

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
/**
 * Visible as a browser would show it: style.display 'none' hides; the hidden attribute hides only when no
 * inline display value overrides it (index.html has no global [hidden] rule outside the PF dialog).
 */
const isShown = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
        const disp = n.style ? n.style.display : '';
        if (disp === 'none') return false;
        if (n.hidden && !disp) return false;
    }
    return true;
};
const rateRows = () => Array.from($('chFeeList').querySelectorAll('[data-ch-fee-row="rate"]'));
const unreadableRows = () => Array.from($('chFeeList').querySelectorAll('[data-ch-fee-row="unreadable"]'));
const flush = async () => { for (let i = 0; i < 5; i++) { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); } };
const setState = (status, rows) => { window.channelFeeRatesStatus = status; window.channelFeeRatesDB = rows; };
const fill = (v) => {
    if (v.channel !== undefined) $('chFeeChannel').value = v.channel;
    if (v.pct !== undefined) $('chFeePct').value = v.pct;
    if (v.flat !== undefined) $('chFeeFlat').value = v.flat;
    if (v.date !== undefined) $('chFeeDate').value = v.date;
    if (v.note !== undefined) $('chFeeNote').value = v.note;
};
const settleClick = (p) => Promise.resolve(p).catch(() => {});

/**
 * supabaseClient stand-in. `insert` resolves (or rejects) with `opts.insert`; select('*').order(...) resolves
 * with `opts.select`. Either may be a function (called per use) so a test can hold a promise open.
 */
function makeClient(opts) {
    const log = { from: [], insert: [], select: [], order: [] };
    const client = {
        from: jest.fn((table) => {
            log.from.push(table);
            return {
                insert: jest.fn((rows) => {
                    log.insert.push({ table, rows });
                    const v = typeof opts.insert === 'function' ? opts.insert(rows) : opts.insert;
                    const p = (v instanceof Error) ? Promise.reject(v) : Promise.resolve(v);
                    p.select = () => p;
                    return p;
                }),
                select: jest.fn((cols) => {
                    log.select.push({ table, cols });
                    return {
                        order: jest.fn((col, o) => {
                            log.order.push([col, o]);
                            const v = typeof opts.select === 'function' ? opts.select() : opts.select;
                            return (v instanceof Error) ? Promise.reject(v) : Promise.resolve(v);
                        })
                    };
                })
            };
        })
    };
    return { client, log };
}

/** executeWithButtonAction stand-in: same contract as system-app-core.js (labels, rethrow), plus a busy lock. */
function makeMutex() {
    const busy = new Set();
    const state = { errors: [] };
    const fn = jest.fn(async (btnId, loadingStr, successStr, cb) => {
        if (busy.has(btnId)) return;
        busy.add(btnId);
        const btn = document.getElementById(btnId);
        if (btn) { btn.textContent = loadingStr; btn.disabled = true; }
        try {
            await cb();
            if (btn) btn.textContent = successStr;
        } catch (e) {
            state.errors.push(e);
            if (btn) btn.textContent = '❌ ERROR: ' + (e.message || 'Failed');
            throw e;
        } finally {
            busy.delete(btnId);
            if (btn) btn.disabled = false;
        }
    });
    return { fn, state };
}

let startupStatusText = null;

beforeAll(() => {
    jest.useFakeTimers({ now: TODAY, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    document.body.innerHTML = CARD;
    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;
    window.sysLog = jest.fn();
    window.setMasterStatus = jest.fn();
    window.showToast = jest.fn();
    require('../assets/js/neogleamz-engine.js');
    window.eval(read('assets/js/production-module.js'));
    window.eval(read('assets/js/system-tools-module.js'));
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    const st = document.getElementById('chFeeStatus');
    startupStatusText = st ? st.textContent : null;
});

afterAll(() => {
    jest.useRealTimers();
    delete window.DOMPurify;
    delete global.DOMPurify;
});

let mutex;
let sb;
beforeEach(() => {
    document.body.innerHTML = CARD;
    mutex = makeMutex();
    window.executeWithButtonAction = mutex.fn;
    sb = makeClient({ insert: { data: null, error: null }, select: { data: RATES(), error: null } });
    window.supabaseClient = sb.client;
    window.renderSalesTable = jest.fn();
    window.renderAnalyticsDashboard = jest.fn();
    window.sysLog = jest.fn();
    setState('loading', null);
});

afterEach(() => {
    jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------
// Markup (static, cut from the real index.html)
// ---------------------------------------------------------------------------------------------
describe('card markup in index.html', () => {
    test('the card sits in NEXUZ -> SALEZ right after the Shopify Billing card and before the SKU Alias Manager', () => {
        expect(CARD.length).toBeGreaterThan(0);
        const pane = INDEX_HTML.indexOf('id="paneNexlSalez"');
        const billing = INDEX_HTML.indexOf('💳 SHOPIFY BILLING CSV');
        const card = INDEX_HTML.indexOf('id="chFeeCard"');
        expect(pane).toBeGreaterThan(-1);
        expect(billing).toBeGreaterThan(pane);
        expect(card).toBeGreaterThan(billing);
        expect(card).toBeLessThan(INDEX_HTML.indexOf(ALIAS_COMMENT));
        expect(INDEX_HTML.split('id="chFeeCard"')).toHaveLength(2);
    });

    test('heading, status line, banner with RETRY, list, form fields and SAVE RATE with delegator tokens', () => {
        document.body.innerHTML = CARD;
        expect($('chFeeCard').textContent).toContain('CHANNEL FEES');
        expect($('chFeeStatus').getAttribute('aria-live')).toBe('polite');
        expect($('chFeeBanner')).not.toBeNull();
        expect($('chFeeList')).not.toBeNull();
        const retry = $('chFeeRetryBtn');
        expect(retry.tagName).toBe('BUTTON');
        expect(retry.textContent.trim()).toBe('RETRY');
        expect(retry.getAttribute('data-click')).toBe('click_chFeeRetry');
        expect($('chFeeBanner').contains(retry)).toBe(true);
        const save = $('chFeeAddRateBtn');
        expect(save.tagName).toBe('BUTTON');
        expect(save.textContent.trim()).toBe('SAVE RATE');
        expect(save.getAttribute('data-click')).toBe('click_chFeeAddRate');
        expect($('chFeeForm').contains(save)).toBe(true);
        const ch = $('chFeeChannel');
        expect(ch.tagName).toBe('SELECT');
        expect(Array.from(ch.options).map((o) => [o.value, o.textContent.trim()]))
            .toEqual([['web', 'Web'], ['ebay', 'eBay'], ['etsy', 'Etsy'], ['tiktok', 'TikTok'], ['manual', 'Manual']]);
        expect($('chFeePct').getAttribute('type')).toBe('text');
        expect($('chFeePct').getAttribute('inputmode')).toBe('decimal');
        expect($('chFeeFlat').getAttribute('type')).toBe('text');
        expect($('chFeeFlat').getAttribute('inputmode')).toBe('decimal');
        expect($('chFeeDate').getAttribute('type')).toBe('date');
        expect($('chFeeNote')).not.toBeNull();
        ['chFeeChannel', 'chFeePct', 'chFeeFlat', 'chFeeDate', 'chFeeNote'].forEach((id) => {
            expect($('chFeeForm').contains($(id))).toBe(true);
            expect(document.querySelector(`label[for="${id}"]`)).not.toBeNull();
        });
    });

    test('no inline handler, no position:absolute, no negative margin, no X close, 48px controls, buttons are type=button, unique ids', () => {
        expect(CARD.length).toBeGreaterThan(0);
        expect(CARD).not.toMatch(/\son[a-z]+\s*=/i);
        expect(CARD).not.toMatch(/javascript:/i);
        expect(CARD).not.toMatch(/position\s*:\s*absolute/i);
        expect(CARD).not.toMatch(/margin(?:-[a-z]+)?\s*:[^;"]*-\d/i);
        expect(CARD).not.toMatch(/[✕×]|&times;/);
        expect(CARD).not.toMatch(/>\s*X\s*</);
        expect(CARD).not.toMatch(/<form\b/i);
        const controls = CARD.match(/<(button|input|select|textarea)\b[^>]*>/gi) || [];
        expect(controls.length).toBeGreaterThanOrEqual(7);
        controls.forEach((tag) => {
            if (/type="hidden"/i.test(tag)) return;
            expect(tag).toMatch(/min-height\s*:\s*48px/);
        });
        (CARD.match(/<button\b[^>]*>/gi) || []).forEach((tag) => expect(tag).toMatch(/type="button"/));
        const ids = [...CARD.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
        expect(new Set(ids).size).toBe(ids.length);
        ids.forEach((id) => expect(INDEX_HTML.split(`id="${id}"`)).toHaveLength(2));
    });
});

// ---------------------------------------------------------------------------------------------
// Four states
// ---------------------------------------------------------------------------------------------
describe('four screen states', () => {
    test('the panel is painted at start-up (engine status loading)', () => {
        expect(startupStatusText).toBe(TXT.loading);
    });

    test('loading: "Loading rates...", no banner, Retry hidden, no rows', () => {
        setState('loading', null);
        window.renderChannelFeePanel();
        expect($('chFeeStatus').textContent).toBe(TXT.loading);
        expect(isShown($('chFeeBanner'))).toBe(false);
        expect(isShown($('chFeeRetryBtn'))).toBe(false);
        expect(rateRows()).toHaveLength(0);
    });

    test('error: banner "Rate table unavailable" + "Using built-in defaults", Retry shown, form hidden, no rows', () => {
        setState('error', null);
        window.renderChannelFeePanel();
        expect(isShown($('chFeeBanner'))).toBe(true);
        expect($('chFeeBanner').textContent).toContain(TXT.bannerTitle);
        expect($('chFeeBanner').textContent).toContain(TXT.bannerLine);
        expect(isShown($('chFeeRetryBtn'))).toBe(true);
        expect(isShown($('chFeeForm'))).toBe(false);
        expect(rateRows()).toHaveLength(0);
        expect($('chFeeStatus').textContent).not.toBe(TXT.loading);
    });

    test('empty: "No custom rates, built-in defaults apply" and the form is shown', () => {
        setState('empty', []);
        window.renderChannelFeePanel();
        expect($('chFeeStatus').textContent).toBe(TXT.empty);
        expect(isShown($('chFeeForm'))).toBe(true);
        expect(isShown($('chFeeBanner'))).toBe(false);
        expect(rateRows()).toHaveLength(0);
    });

    test('success: one row per rate, form shown, Current marks the latest rate on or before today per channel', () => {
        setState('ok', RATES());
        window.renderChannelFeePanel();
        expect(isShown($('chFeeBanner'))).toBe(false);
        expect(isShown($('chFeeForm'))).toBe(true);
        expect($('chFeeStatus').textContent).not.toBe(TXT.loading);
        expect($('chFeeStatus').textContent).not.toBe(TXT.empty);
        const rows = rateRows();
        expect(rows).toHaveLength(6);
        const find = (label, date) => rows.find((r) => r.textContent.includes(label) && r.textContent.includes(date));
        const current = rows.filter((r) => r.getAttribute('data-ch-fee-current') === 'true');
        expect(current).toHaveLength(4);
        expect(current).toEqual(expect.arrayContaining([find('Web', '2026-06-01'), find('eBay', '2000-01-01'), find('Etsy', '2000-01-01'), find('TikTok', '2000-01-01')]));
        current.forEach((r) => expect(r.textContent).toContain(TXT.current));
        [find('Web', '2000-01-01'), find('Web', '2027-03-01')].forEach((r) => {
            expect(r.getAttribute('data-ch-fee-current')).not.toBe('true');
            expect(r.textContent).not.toContain(TXT.current);
        });
        // Values: percent shown as a percent, flat fee in dollars, the note as text.
        expect(find('Web', '2026-06-01').textContent).toContain('3.1%');
        expect(find('Web', '2026-06-01').textContent).toContain('$0.30');
        expect(find('Web', '2026-06-01').textContent).toContain('Mid-year change');
        expect(find('eBay', '2000-01-01').textContent).toContain('23.88%');
        expect(find('eBay', '2000-01-01').textContent).toContain('$0.00');
        expect(find('TikTok', '2000-01-01').textContent).toContain('4%');
        expect(find('Etsy', '2000-01-01').textContent).toContain('2.9%');
    });

    test('a neogleamz:processed-sales event repaints the list from the current rate table', () => {
        setState('empty', []);
        window.renderChannelFeePanel();
        expect(rateRows()).toHaveLength(0);
        setState('ok', RATES());
        window.dispatchEvent(new window.CustomEvent('neogleamz:processed-sales', { detail: { rowCount: 1, orderCount: 1 } }));
        expect(rateRows()).toHaveLength(6);
    });
});

// ---------------------------------------------------------------------------------------------
// Hostile data
// ---------------------------------------------------------------------------------------------
describe('database text in the rate list', () => {
    test('a note with markup is shown as text: no element is created and the list markup is escaped', () => {
        const note = '<b data-probe="note">n</b> & "q"';
        setState('ok', [{ id: 'h1', channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01', note }]);
        window.renderChannelFeePanel();
        expect($('chFeeList').querySelectorAll('[data-probe], b').length).toBe(0);
        expect(rateRows()[0].textContent).toContain(note);
        expect($('chFeeList').innerHTML).toContain('&lt;b data-probe');
    });

    test('an unknown channel or an unreadable number shows the fixed unreadable line and never throws', () => {
        setState('ok', [
            ...RATES(),
            { id: 'u1', channel: 'paypal', pct_rate: 0.03, flat_fee: 0.3, effective_from: '2000-01-01', note: null },
            { id: 'u2', channel: '<i data-probe="ch">x</i>', pct_rate: 0.03, flat_fee: 0.3, effective_from: '2000-01-01', note: null },
            { id: 'u3', channel: 'web', pct_rate: 'abc', flat_fee: 0.3, effective_from: '2026-09-01', note: null },
            { id: 'u4', channel: 'web', pct_rate: 0.03, flat_fee: NaN, effective_from: '2026-10-01', note: null }
        ]);
        expect(() => window.renderChannelFeePanel()).not.toThrow();
        expect(unreadableRows()).toHaveLength(4);
        unreadableRows().forEach((r) => {
            expect(r.textContent).toBe(TXT.unreadable);
            expect(r.getAttribute('data-ch-fee-current')).not.toBe('true');
        });
        expect($('chFeeList').querySelectorAll('[data-probe], i').length).toBe(0);
        expect($('chFeeList').textContent).not.toContain('paypal');
        // Unreadable rows never displace the current rate (web stays on 2026-06-01).
        const webCurrent = rateRows().filter((r) => r.getAttribute('data-ch-fee-current') === 'true' && r.textContent.includes('Web'));
        expect(webCurrent).toHaveLength(1);
        expect(webCurrent[0].textContent).toContain('2026-06-01');
    });

    test('null and odd entries in the rate table never throw', () => {
        setState('ok', [null, 7, 'x', {}, ...RATES()]);
        expect(() => window.renderChannelFeePanel()).not.toThrow();
        expect(rateRows()).toHaveLength(6);
        setState('ok', 'not-an-array');
        expect(() => window.renderChannelFeePanel()).not.toThrow();
    });
});

// ---------------------------------------------------------------------------------------------
// Validation (pure)
// ---------------------------------------------------------------------------------------------
describe('window.validateChannelFeeInput', () => {
    const BASE = { channel: 'web', pct: '2.9', flat: '0.30', date: '2026-12-01', note: '' };
    const v = (over) => window.validateChannelFeeInput({ ...BASE, ...over });

    test('a valid form gives exactly the five database keys, percent stored as a fraction', () => {
        expect(v({})).toEqual({ ok: true, row: { channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2026-12-01', note: null } });
    });

    test.each([['2.9', 0.029], ['0.5', 0.005], ['100', 1], ['13.6', 0.136], ['0', 0], ['2.125', 0.02125], ['99.999', 0.99999], ['23.88', 0.2388]])(
        'percent %p -> pct_rate %p (exact)', (pct, frac) => {
            const r = v({ pct });
            expect(r.ok).toBe(true);
            expect(r.row.pct_rate).toBe(frac);
        });

    test.each([[''], ['-1'], ['100.1'], ['101'], ['1e2'], ['2,9'], ['abc'], ['2.1234'], ['.5'], ['100.5']])('percent %p is refused with the fixed message', (pct) => {
        expect(v({ pct })).toEqual({ ok: false, errors: [MSG.pct] });
    });

    test.each([['0.30', 0.3], ['0', 0], ['12.5', 12.5], ['999999.99', 999999.99]])('flat %p -> flat_fee %p', (flat, n) => {
        const r = v({ flat });
        expect(r.ok).toBe(true);
        expect(r.row.flat_fee).toBe(n);
    });

    test.each([['-0.01'], ['1.234'], ['abc'], [''], ['1e2'], ['1000000']])('flat %p is refused with the fixed message', (flat) => {
        expect(v({ flat })).toEqual({ ok: false, errors: [MSG.flat] });
    });

    test.each([['2000-01-01'], ['2024-02-29'], ['2026-12-27'], ['2027-12-27']])('date %p is accepted (2000-01-01 up to 366 days ahead)', (date) => {
        expect(v({ date }).ok).toBe(true);
        expect(v({ date }).row.effective_from).toBe(date);
    });

    test.each([['2026-02-30'], ['20261227'], ['1999-12-31'], ['2028-01-05'], [''], ['2026-13-01'], ['2026-1-5'], ['2025-02-29']])('date %p is refused with the fixed message', (date) => {
        expect(v({ date })).toEqual({ ok: false, errors: [MSG.date] });
    });

    test.each([['paypal'], [''], ['__proto__'], ['constructor']])('channel %p is refused with the fixed message', (channel) => {
        expect(v({ channel })).toEqual({ ok: false, errors: [MSG.channel] });
    });

    test.each(['web', 'ebay', 'etsy', 'tiktok', 'manual'])('channel %p is accepted', (channel) => {
        expect(v({ channel }).row.channel).toBe(channel);
    });

    test('note: trimmed, at most 120 characters, empty stored as NULL, markup kept as plain text', () => {
        expect(v({ note: 'x'.repeat(121) })).toEqual({ ok: false, errors: [MSG.note] });
        expect(v({ note: 'x'.repeat(120) }).row.note).toBe('x'.repeat(120));
        expect(v({ note: '  Holiday rate  ' }).row.note).toBe('Holiday rate');
        expect(v({ note: '   ' }).row.note).toBeNull();
        expect(v({ note: '<b>n</b>' }).row.note).toBe('<b>n</b>');
    });

    test('several bad fields give all their messages in field order', () => {
        expect(window.validateChannelFeeInput({ channel: 'paypal', pct: 'abc', flat: '-1', date: 'x', note: 'y'.repeat(121) }))
            .toEqual({ ok: false, errors: [MSG.channel, MSG.pct, MSG.flat, MSG.date, MSG.note] });
    });

    test('missing or odd input never throws', () => {
        expect(() => window.validateChannelFeeInput(undefined)).not.toThrow();
        expect(() => window.validateChannelFeeInput(null)).not.toThrow();
        expect(window.validateChannelFeeInput(null).ok).toBe(false);
    });
});

// ---------------------------------------------------------------------------------------------
// Add-rate flow
// ---------------------------------------------------------------------------------------------
describe('SAVE RATE (click_chFeeAddRate)', () => {
    const VALID = { channel: 'web', pct: '2.9', flat: '0.30', date: '2027-01-15', note: ' Holiday rate ' };
    const NEW_ROW = { id: 'r7', channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2027-01-15', note: 'Holiday rate' };
    const paint = () => { setState('ok', RATES()); window.renderChannelFeePanel(); };

    test('an invalid form writes nothing, never touches the button and shows the fixed message in the status line', async () => {
        paint();
        fill({ ...VALID, pct: '2,9' });
        await settleClick(window.click_chFeeAddRate());
        expect(sb.log.insert).toHaveLength(0);
        expect(mutex.fn).not.toHaveBeenCalled();
        expect($('chFeeAddRateBtn').textContent.trim()).toBe('SAVE RATE');
        expect($('chFeeStatus').textContent).toContain(MSG.pct);
        expect(window.renderSalesTable).not.toHaveBeenCalled();
    });

    test('a valid form inserts once with exactly five keys, reloads the table, repaints every view and clears the form', async () => {
        sb = makeClient({ insert: { data: null, error: null }, select: { data: [NEW_ROW, ...RATES()], error: null } });
        window.supabaseClient = sb.client;
        paint();
        const apply = jest.spyOn(window, 'applyChannelFeeRatesResult');
        const panel = jest.spyOn(window, 'renderChannelFeePanel');
        fill(VALID);
        await settleClick(window.click_chFeeAddRate());

        expect(mutex.fn).toHaveBeenCalledTimes(1);
        expect(mutex.fn.mock.calls[0].slice(0, 3)).toEqual(['chFeeAddRateBtn', 'SAVING...', '✅ SAVED']);
        expect(typeof mutex.fn.mock.calls[0][3]).toBe('function');
        expect(sb.log.insert).toHaveLength(1);
        expect(sb.log.insert[0].table).toBe('channel_fee_rates');
        expect(sb.log.insert[0].rows).toEqual([{ channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2027-01-15', note: 'Holiday rate' }]);
        expect(Object.keys(sb.log.insert[0].rows[0]).sort()).toEqual(['channel', 'effective_from', 'flat_fee', 'note', 'pct_rate']);
        // reload: select('*').order('effective_from', { ascending: false })
        expect(sb.log.select).toEqual([{ table: 'channel_fee_rates', cols: '*' }]);
        expect(sb.log.order).toEqual([['effective_from', { ascending: false }]]);
        expect(apply).toHaveBeenCalledTimes(1);
        expect(window.channelFeeRatesDB).toEqual([NEW_ROW, ...RATES()]);
        expect(window.channelFeeRatesStatus).toBe('ok');
        expect(panel).toHaveBeenCalledTimes(1);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
        expect(window.renderAnalyticsDashboard).toHaveBeenCalledTimes(1);
        expect(apply.mock.invocationCallOrder[0]).toBeLessThan(panel.mock.invocationCallOrder[0]);
        expect(panel.mock.invocationCallOrder[0]).toBeLessThan(window.renderSalesTable.mock.invocationCallOrder[0]);
        // the list shows the new row; the form is cleared; the button ends on the success label
        expect(rateRows()).toHaveLength(7);
        expect(rateRows().some((r) => r.textContent.includes('2027-01-15') && r.textContent.includes('Holiday rate'))).toBe(true);
        expect($('chFeePct').value).toBe('');
        expect($('chFeeFlat').value).toBe('');
        expect($('chFeeDate').value).toBe('');
        expect($('chFeeNote').value).toBe('');
        expect($('chFeeAddRateBtn').textContent).toBe('✅ SAVED');
    });

    test('the delegator routes the SAVE RATE button to click_chFeeAddRate', async () => {
        paint();
        fill(VALID);
        $('chFeeAddRateBtn').click();
        await flush();
        expect(sb.log.insert).toHaveLength(1);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
    });

    test('a second click while the first save is pending does not insert twice', async () => {
        let release;
        sb = makeClient({ insert: () => new Promise((r) => { release = () => r({ data: null, error: null }); }), select: { data: RATES(), error: null } });
        window.supabaseClient = sb.client;
        paint();
        fill(VALID);
        const first = settleClick(window.click_chFeeAddRate());
        await flush();
        const second = settleClick(window.click_chFeeAddRate());
        await flush();
        expect(sb.log.insert).toHaveLength(1);
        release();
        await first;
        await second;
        expect(sb.log.insert).toHaveLength(1);
        expect(window.renderSalesTable).toHaveBeenCalledTimes(1);
    });

    test('typed values survive a repaint caused by a neogleamz:processed-sales event', () => {
        paint();
        fill(VALID);
        const nodes = ['chFeeChannel', 'chFeePct', 'chFeeFlat', 'chFeeDate', 'chFeeNote'].map($);
        window.dispatchEvent(new window.CustomEvent('neogleamz:processed-sales', { detail: { rowCount: 3, orderCount: 2 } }));
        expect(['chFeeChannel', 'chFeePct', 'chFeeFlat', 'chFeeDate', 'chFeeNote'].map($)).toEqual(nodes);
        expect($('chFeeChannel').value).toBe('web');
        expect($('chFeePct').value).toBe('2.9');
        expect($('chFeeFlat').value).toBe('0.30');
        expect($('chFeeDate').value).toBe('2027-01-15');
        expect($('chFeeNote').value).toBe(' Holiday rate ');
    });

    describe('database errors map to fixed messages; raw error text never reaches the screen', () => {
        const RAW = 'raw-detail-text-7f3a constraint channel_fee_rates_key';
        test.each([
            ['duplicate (23505)', { data: null, error: { code: '23505', message: RAW } }, MSG.duplicate],
            ['not allowed (42501)', { data: null, error: { code: '42501', message: RAW } }, MSG.admin],
            ['other code', { data: null, error: { code: 'XX000', message: RAW } }, MSG.generic],
            ['error without a code', { data: null, error: { message: RAW } }, MSG.generic],
            ['thrown network error', new Error(RAW), MSG.generic]
        ])('%s', async (_name, insertResult, expected) => {
            sb = makeClient({ insert: insertResult, select: { data: RATES(), error: null } });
            window.supabaseClient = sb.client;
            paint();
            fill(VALID);
            await settleClick(window.click_chFeeAddRate());
            expect(sb.log.insert).toHaveLength(1);
            expect(mutex.state.errors).toHaveLength(1);
            expect(mutex.state.errors[0]).toBeInstanceOf(Error);
            expect(mutex.state.errors[0].message).toBe(expected);
            expect($('chFeeAddRateBtn').textContent).toContain(expected);
            expect(document.body.textContent).not.toContain('raw-detail-text');
            expect(document.body.innerHTML).not.toContain('raw-detail-text');
            expect(window.renderSalesTable).not.toHaveBeenCalled();
            expect(window.renderAnalyticsDashboard).not.toHaveBeenCalled();
            expect(sb.log.select).toHaveLength(0);
            // typed values stay so the owner can fix the date and save again
            expect($('chFeeDate').value).toBe('2027-01-15');
        });
    });
});

// ---------------------------------------------------------------------------------------------
// Retry
// ---------------------------------------------------------------------------------------------
describe('RETRY (click_chFeeRetry)', () => {
    test('the button shows Loading at once, then the reloaded state; it only reads', async () => {
        let resolve;
        sb = makeClient({ insert: { data: null, error: null }, select: () => new Promise((r) => { resolve = r; }) });
        window.supabaseClient = sb.client;
        setState('error', null);
        window.renderChannelFeePanel();
        expect(isShown($('chFeeRetryBtn'))).toBe(true);

        $('chFeeRetryBtn').click();
        expect(window.channelFeeRatesStatus).toBe('loading');
        expect($('chFeeStatus').textContent).toBe(TXT.loading);
        expect(isShown($('chFeeRetryBtn'))).toBe(false);

        resolve({ data: RATES(), error: null });
        await flush();
        expect(window.channelFeeRatesStatus).toBe('ok');
        expect(rateRows()).toHaveLength(6);
        expect(isShown($('chFeeBanner'))).toBe(false);
        expect(sb.log.insert).toHaveLength(0);
        expect(sb.log.select).toEqual([{ table: 'channel_fee_rates', cols: '*' }]);
        expect(sb.log.order).toEqual([['effective_from', { ascending: false }]]);
    });

    test('a failed reload (error result or a thrown error) returns to the error state without throwing', async () => {
        sb = makeClient({ insert: { data: null, error: null }, select: { data: null, error: { code: 'XX000', message: 'raw-detail-text' } } });
        window.supabaseClient = sb.client;
        setState('error', null);
        window.renderChannelFeePanel();
        await settleClick(window.click_chFeeRetry());
        await flush();
        expect(window.channelFeeRatesStatus).toBe('error');
        expect(isShown($('chFeeBanner'))).toBe(true);
        expect(document.body.textContent).not.toContain('raw-detail-text');

        sb = makeClient({ insert: { data: null, error: null }, select: new Error('raw-detail-text') });
        window.supabaseClient = sb.client;
        await settleClick(window.click_chFeeRetry());
        await flush();
        expect(window.channelFeeRatesStatus).toBe('error');
        expect(isShown($('chFeeRetryBtn'))).toBe(true);
        expect(document.body.textContent).not.toContain('raw-detail-text');
        expect(sb.log.insert).toHaveLength(0);
    });

    test('an empty reload shows the empty state', async () => {
        sb = makeClient({ insert: { data: null, error: null }, select: { data: [], error: null } });
        window.supabaseClient = sb.client;
        setState('error', null);
        window.renderChannelFeePanel();
        await settleClick(window.click_chFeeRetry());
        await flush();
        expect(window.channelFeeRatesStatus).toBe('empty');
        expect($('chFeeStatus').textContent).toBe(TXT.empty);
    });
});

// ---------------------------------------------------------------------------------------------
// Static guards
// ---------------------------------------------------------------------------------------------
describe('static guards', () => {
    const code = SECTION.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

    test('the fenced panel section exists once in system-tools-module.js', () => {
        expect(TOOLS_SRC.split(SEC_BEGIN)).toHaveLength(2);
        expect(TOOLS_SRC.split(SEC_END)).toHaveLength(2);
        expect(SECTION.length).toBeGreaterThan(0);
    });

    test('text-only DOM building: no var, innerHTML, insertAdjacentHTML, outerHTML, document.write or safeHTML ternary', () => {
        expect(SECTION.length).toBeGreaterThan(0);
        expect(code).not.toMatch(/\bvar\s/);
        expect(code).not.toMatch(/innerHTML/);
        expect(code).not.toMatch(/insertAdjacentHTML/);
        expect(code).not.toMatch(/outerHTML/);
        expect(code).not.toMatch(/document\.write/);
        expect(code).not.toMatch(/safeHTML\s*\?/);
        expect(code).toMatch(/createElement\(/);
        expect(code).toMatch(/textContent/);
    });

    test('append-only: the section inserts through the mutex and never updates, deletes or upserts', () => {
        expect(code).toContain("window.executeWithButtonAction('chFeeAddRateBtn', 'SAVING...', '✅ SAVED'");
        expect(code).toMatch(/\.from\('channel_fee_rates'\)\s*\.insert\(\[/);
        expect(code).not.toMatch(/\.update\(|\.delete\(|\.upsert\(/);
        expect(code).not.toMatch(/error\.message|err\.message/);
        expect(code).toContain("window.addEventListener('neogleamz:processed-sales'");
    });

    test('the delegator has both tokens as explicit cases with typeof guards', () => {
        const caseBody = (token) => {
            const at = DELEGATOR_SRC.indexOf(`case '${token}':`);
            expect(at).toBeGreaterThan(-1);
            const next = DELEGATOR_SRC.indexOf('case \'', at + token.length + 8);
            return DELEGATOR_SRC.slice(at, next === -1 ? at + 600 : next);
        };
        const add = caseBody('click_chFeeAddRate');
        expect(add).toMatch(/typeof window\.click_chFeeAddRate === 'function'/);
        expect(add).toMatch(/\.catch\(/);
        expect(add).toMatch(/break;/);
        const retry = caseBody('click_chFeeRetry');
        expect(retry).toMatch(/typeof window\.click_chFeeRetry === 'function'/);
        expect(retry).toMatch(/break;/);
        expect(DELEGATOR_SRC.split("case 'click_chFeeAddRate':")).toHaveLength(2);
        expect(DELEGATOR_SRC.split("case 'click_chFeeRetry':")).toHaveLength(2);
    });

    test('every token in the card has a delegator case and a window handler', () => {
        const tokens = [...CARD.matchAll(/data-(?:click|change|input)="([A-Za-z_]+)"/g)].map((m) => m[1]);
        expect(tokens).toEqual(expect.arrayContaining(['click_chFeeRetry', 'click_chFeeAddRate']));
        tokens.forEach((t) => {
            expect(DELEGATOR_SRC).toContain(`case '${t}':`);
            expect(typeof window[t]).toBe('function');
        });
        expect(typeof window.renderChannelFeePanel).toBe('function');
        expect(typeof window.validateChannelFeeInput).toBe('function');
    });
});
