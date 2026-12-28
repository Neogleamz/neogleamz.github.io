/**
 * @jest-environment jsdom
 *
 * Batch 2 of feat/profit-numbers-fix (plan docs/plans/feat-profit-numbers-fix-pass2.md):
 * the fee-source helper contract shared by the engine and its callers, plus static guards over the
 * callers' source text (writer lock, soft-fail rate load, no new client writes of the new columns).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

beforeAll(() => {
    window.sysLog = jest.fn();
    require('../assets/js/neogleamz-engine.js');
});

describe('isRealFeeSource: exact matches only', () => {
    test.each([
        ['shopify_order_tx', true],
        ['shopify_balance_tx', true],
        ['channel_report', true],
        ['estimated', false],
        [null, false],
        [undefined, false],
        ['', false],
        [' shopify_order_tx', false],
        ['shopify_order_tx ', false],
        ['SHOPIFY_ORDER_TX', false],
        ['Channel_Report', false],
        ['<img src=x onerror=alert(1)>', false],
        [['shopify_order_tx'], false],
        [{ toString: () => 'shopify_order_tx' }, false],
        [1, false]
    ])('isRealFeeSource(%p) -> %p', (v, expected) => {
        expect(window.isRealFeeSource(v)).toBe(expected);
    });
});

describe('feePersistFields: writer lock', () => {
    test('returns {} when ANY row of the order has a real source, even a non-carrier or a rejected one', () => {
        const rows = [
            { id: 'a', line_item_id: '1', fee_source: null, transaction_fees: 0 },
            { id: 'b', line_item_id: '2', fee_source: 'shopify_order_tx', transaction_fees: -5 }
        ];
        expect(window.feePersistFields(rows, 3.29)).toEqual({});
        expect(window.feePersistFields([{ fee_source: 'channel_report' }], 1)).toEqual({});
        expect(window.feePersistFields([{ fee_source: 'shopify_balance_tx' }], 1)).toEqual({});
    });

    test('returns { transaction_fees } when no row has a real source', () => {
        const rows = [{ fee_source: null }, { fee_source: 'estimated' }, { fee_source: '' }, { fee_source: 'SHOPIFY_ORDER_TX' }, {}];
        expect(window.feePersistFields(rows, 3.29)).toEqual({ transaction_fees: 3.29 });
        expect(window.feePersistFields(rows, 0)).toEqual({ transaction_fees: 0 });
    });

    test('an empty or missing order returns the fee; null rows are skipped', () => {
        expect(window.feePersistFields([], 2)).toEqual({ transaction_fees: 2 });
        expect(window.feePersistFields(null, 2)).toEqual({ transaction_fees: 2 });
        expect(window.feePersistFields(undefined, 2)).toEqual({ transaction_fees: 2 });
        expect(window.feePersistFields([null, undefined], 2)).toEqual({ transaction_fees: 2 });
    });

    test('always returns a fresh object', () => {
        const rows = [{ fee_source: null }];
        const a = window.feePersistFields(rows, 1);
        const b = window.feePersistFields(rows, 1);
        expect(a).not.toBe(b);
        a.transaction_fees = 99;
        expect(window.feePersistFields(rows, 1)).toEqual({ transaction_fees: 1 });
        const e1 = window.feePersistFields([{ fee_source: 'shopify_order_tx' }], 1);
        const e2 = window.feePersistFields([{ fee_source: 'shopify_order_tx' }], 1);
        expect(e1).not.toBe(e2);
        e1.x = 1;
        expect(e2).toEqual({});
    });

    test('works on engine output (the shape the callers pass)', () => {
        const out = window.runForensicAccounting([
            { id: '1', line_item_id: '1', transaction_type: 'Standard', actual_sale_price: 10, total: 10, fee_source: null },
            { id: '2', line_item_id: '2', transaction_type: 'Standard', actual_sale_price: 10, total: 0, fee_source: 'shopify_order_tx', transaction_fees: 0.5 }
        ]);
        expect(window.feePersistFields(out, 0.88)).toEqual({});
    });
});

describe('normalizeFeeChannel', () => {
    test.each([
        ['web', 'web'], ['WEB', 'web'], [undefined, 'web'], [null, 'web'], ['', 'web'], [0, 'web'],
        ['shopify_draft_order', 'web'], ['3890849', 'web'], [3890849, 'web'], ['pos', 'web'],
        ['eBay', 'ebay'], ['ebay-us', 'ebay'], ['  EBAY  ', 'ebay'],
        ['etsy', 'etsy'], ['Etsy Shop', 'etsy'],
        ['tiktok', 'tiktok'], ['TikTok Shop', 'tiktok'],
        ['manual', 'manual'], ['Manual Invoice', 'manual'], ['manual-ebay', 'manual']
    ])('normalizeFeeChannel(%p) -> %p', (src, expected) => {
        expect(window.normalizeFeeChannel(src)).toBe(expected);
    });
});

describe('applyChannelFeeRatesResult: soft-fail rate load', () => {
    afterEach(() => {
        window.channelFeeRatesDB = null;
        window.channelFeeRatesStatus = undefined;
    });

    test('rows -> ok', () => {
        const rows = [{ channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01' }];
        window.applyChannelFeeRatesResult({ data: rows, error: null });
        expect(window.channelFeeRatesStatus).toBe('ok');
        expect(window.channelFeeRatesDB).toEqual(rows);
    });

    test('[] -> empty', () => {
        window.applyChannelFeeRatesResult({ data: [], error: null });
        expect(window.channelFeeRatesStatus).toBe('empty');
        expect(window.channelFeeRatesDB).toEqual([]);
    });

    test('an error -> null + error (even if data is present)', () => {
        window.applyChannelFeeRatesResult({ data: null, error: { message: 'relation does not exist' } });
        expect(window.channelFeeRatesStatus).toBe('error');
        expect(window.channelFeeRatesDB).toBeNull();
        window.applyChannelFeeRatesResult({ data: [{ channel: 'web' }], error: { message: 'x' } });
        expect(window.channelFeeRatesStatus).toBe('error');
        expect(window.channelFeeRatesDB).toBeNull();
    });

    test.each([
        [undefined], [null], [{}], [{ data: 'rows' }], [{ data: { channel: 'web' } }], ['oops'], [42]
    ])('non-array / malformed %p -> error, never throws', (res) => {
        expect(() => window.applyChannelFeeRatesResult(res)).not.toThrow();
        expect(window.channelFeeRatesStatus).toBe('error');
        expect(window.channelFeeRatesDB).toBeNull();
    });

    test('a throwing getter never escapes', () => {
        const evil = { get data() { throw new Error('boom'); }, error: null };
        expect(() => window.applyChannelFeeRatesResult(evil)).not.toThrow();
        expect(window.channelFeeRatesStatus).toBe('error');
        expect(window.channelFeeRatesDB).toBeNull();
    });
});

describe('getEngineStripeFee: three-argument form keeps the two-argument results', () => {
    test('two-argument calls are unchanged without a table', () => {
        window.channelFeeRatesDB = null;
        expect(window.getEngineStripeFee(103, 'web')).toBe(103 * 0.029 + 0.30);
        expect(window.getEngineStripeFee(50, 'eBay')).toBe(50 * 0.2388);
        expect(window.getEngineStripeFee(50, 'manual')).toBe(0);
        expect(window.getEngineStripeFee(0, 'web')).toBe(0);
        expect(window.getEngineStripeFee.length).toBe(3);
    });
});

// ---------- static guards over the callers' source text ----------
// Writes of the fee column: an object-literal key, or an assignment to the property.
const FEE_KEY_RE = /['"]?\btransaction_fees['"]?\s*:(?!:)/g;
const FEE_ASSIGN_RE = /(?:\.transaction_fees|\[\s*['"]transaction_fees['"]\s*\])\s*=(?!=)/g;
// Blank out comments, keeping line breaks so line numbers stay true.
const stripComments = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
const lineOf = (src, idx) => {
    const s = src.lastIndexOf('\n', idx) + 1;
    const e = src.indexOf('\n', idx);
    return src.slice(s, e === -1 ? src.length : e);
};
// A write is allowed only on a line that routes through feePersistFields (this accepts the callers'
// `typeof window.feePersistFields === 'function' ? window.feePersistFields(...) : { transaction_fees: x }`
// load-order fallback; the engine always loads first, so the fallback branch is never taken in the app).
const bareFeeWrites = (src) => [...src.matchAll(FEE_KEY_RE), ...src.matchAll(FEE_ASSIGN_RE)]
    .map(m => lineOf(src, m.index))
    .filter(l => !/feePersistFields\s*\(/.test(l))
    .map(l => l.trim());

describe('static guard: writer lock in sales-module.js and analytics-module.js', () => {
    test.each([
        ['assets/js/sales-module.js', 6],
        ['assets/js/analytics-module.js', 1]
    ])('%s writes transaction_fees only through feePersistFields', (rel, minCalls) => {
        const src = stripComments(read(rel));
        expect(bareFeeWrites(src)).toEqual([]);
        const calls = (src.match(/feePersistFields\s*\(/g) || []).length;
        expect(calls).toBeGreaterThanOrEqual(minCalls);
    });

    test('the guard itself catches a new bare write and ignores display reads', () => {
        const sample = [
            'payload.transaction_fees = sim.fee;',
            'let p = { net_profit: 1, transaction_fees: x };',
            'row["transaction_fees"] = y;',
            'mainRow.transaction_fees = payload.transaction_fees;',
            'let ok = { net_profit: 1, ...window.feePersistFields(rows, fee) };',
            'let f = row.transaction_fees || 0; if (row.transaction_fees === 1) {}'
        ].join('\n');
        expect(bareFeeWrites(sample)).toHaveLength(4);
    });
});

describe('static guard: no client file writes fee_source or refunded_tax', () => {
    const jsFiles = fs.readdirSync(path.join(ROOT, 'assets/js')).filter(f => f.endsWith('.js'));
    // The one allowed line: the sales_orders header payload (PROFIT FORENSICZ Phase 3) copies the
    // refunded tax already stored on the ledger lines into the order header. It never writes sales_ledger.
    const HEADER_COPY = {
        'neogleamz-engine.js': ['if (h.refundedTaxCents !== null) payload.refunded_tax = h.refundedTaxCents / 100;']
    };
    test.each(jsFiles)('assets/js/%s', (f) => {
        const src = stripComments(read(`assets/js/${f}`));
        const writes = [];
        ['fee_source', 'refunded_tax'].forEach(k => {
            const keyRe = new RegExp(`['"]?\\b${k}['"]?\\s*:(?!:)`, 'g');
            const asgRe = new RegExp(`(?:\\.${k}|\\[\\s*['"]${k}['"]\\s*\\])\\s*=(?!=)`, 'g');
            [...src.matchAll(keyRe), ...src.matchAll(asgRe)].forEach(m => writes.push(lineOf(src, m.index).trim()));
        });
        expect(writes).toEqual(HEADER_COPY[f] || []);
    });

    test('the header-copy exemption sits inside buildSalesOrderHeaderPayloads only', () => {
        const src = stripComments(read('assets/js/neogleamz-engine.js'));
        const start = src.indexOf('window.buildSalesOrderHeaderPayloads');
        const end = src.indexOf('window.commitSalesOrderHeaders', start);
        const at = src.indexOf(HEADER_COPY['neogleamz-engine.js'][0]);
        expect(start).toBeGreaterThan(-1);
        expect(at).toBeGreaterThan(start);
        expect(at).toBeLessThan(end);
    });
});

describe('static guard: loadData soft-fails the rate query', () => {
    const core = read('assets/js/system-app-core.js');
    const start = core.indexOf('async function loadData(');
    const body = start === -1 ? '' : core.slice(start, start + 20000);

    test('loadData queries channel_fee_rates with a rejection handler', () => {
        expect(start).toBeGreaterThan(-1);
        const q = body.indexOf("from('channel_fee_rates')");
        expect(q).toBeGreaterThan(-1);
        const around = lineOf(body, q);
        expect(around).toMatch(/\bcatch\b|\.then\(/);
    });

    test('calls applyChannelFeeRatesResult before salesDB is set, and never throws on the rate result', () => {
        const m = body.match(/applyChannelFeeRatesResult\(\s*([A-Za-z_$][\w$]*)\s*\)/);
        expect(m).not.toBeNull();
        const callIdx = body.indexOf(m[0]);
        const salesIdx = body.search(/\bsalesDB\s*=(?!=)/);
        expect(salesIdx).toBeGreaterThan(-1);
        expect(callIdx).toBeLessThan(salesIdx);
        const v = m[1].replace(/\$/g, '\\$');
        body.split('\n').filter(l => /\bthrow\b/.test(l))
            .forEach(l => expect(l).not.toMatch(new RegExp(`\\b${v}\\b`)));
    });

    test('the failure log is fixed text', () => {
        expect(body).toContain('Fee rate table unavailable, built-in rates in use.');
    });
});

describe('static guard: loadData soft-fails the order header query', () => {
    const core = read('assets/js/system-app-core.js');
    const start = core.indexOf('async function loadData(');
    const body = start === -1 ? '' : core.slice(start, start + 20000);

    test('the header query sits on a line with a rejection handler', () => {
        expect(start).toBeGreaterThan(-1);
        const q = body.indexOf('fetchAllSalesOrderHeaders(');
        expect(q).toBeGreaterThan(-1);
        expect(lineOf(body, q)).toMatch(/\bcatch\b|\.then\(/);
    });

    test('applySalesOrderHeadersResult runs before salesDB is set, and no throw line mentions the header result', () => {
        const m = body.match(/applySalesOrderHeadersResult\(\s*([A-Za-z_$][\w$]*)\s*,/);
        expect(m).not.toBeNull();
        const callIdx = body.indexOf(m[0]);
        const salesIdx = body.search(/\bsalesDB\s*=(?!=)/);
        expect(salesIdx).toBeGreaterThan(-1);
        expect(callIdx).toBeLessThan(salesIdx);
        const v = m[1].replace(/\$/g, '\\$');
        body.split('\n').filter(l => /\bthrow\b/.test(l))
            .forEach(l => expect(l).not.toMatch(new RegExp(`\\b${v}\\b`)));
    });

    test('the failure log is fixed text', () => {
        expect(body).toContain('Order header table unavailable, ledger lines in use.');
    });

    test('the header load token is taken before the Promise.all', () => {
        const t = body.indexOf('beginSalesOrderHeaderLoad(');
        const all = body.indexOf('Promise.all');
        expect(t).toBeGreaterThan(-1);
        expect(all).toBeGreaterThan(-1);
        expect(t).toBeLessThan(all);
    });

    test('the header-copy allow-list is unchanged: one refunded_tax write in all client code', () => {
        const allowed = 'if (h.refundedTaxCents !== null) payload.refunded_tax = h.refundedTaxCents / 100;';
        const hits = [];
        fs.readdirSync(path.join(ROOT, 'assets/js')).filter(f => f.endsWith('.js')).forEach(f => {
            stripComments(read('assets/js/' + f)).split('\n').forEach(l => {
                if (/refunded_tax\s*[:=](?!=)/.test(l)) hits.push(f + ': ' + l.trim());
            });
        });
        expect(hits).toEqual(['neogleamz-engine.js: ' + allowed]);
    });
});

describe('static guard: the new engine code', () => {
    const fns = ['getEngineStripeFee', 'normalizeFeeChannel', 'applyChannelFeeRatesResult', 'isRealFeeSource', 'feePersistFields', 'runForensicAccounting'];
    test.each(fns)('%s: no var, no inline handler, no banned ternary, no HTML sink, no payout read', (name) => {
        expect(typeof window[name]).toBe('function');
        const src = window[name].toString();
        expect(src).not.toMatch(/\bvar\s/);
        expect(src).not.toMatch(/\bon[a-z]+\s*=\s*["'`]/i);
        expect(src).not.toMatch(/safeHTML\s*\?/);
        expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
        expect(src).not.toMatch(/dbActualPayout|actual_payout|exactPayoutTotal/);
    });

    test('the engine file has no banned safeHTML ternary', () => {
        expect(read('assets/js/neogleamz-engine.js')).not.toMatch(/window\.safeHTML\s*\?\s*window\.safeHTML/);
    });
});
