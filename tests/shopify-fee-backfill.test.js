/**
 * feat/profit-numbers-fix Batch 4 - Shopify real-fee and refunded-tax backfill script.
 *
 * Tests the PURE functions exported by scripts/backfill-shopify-operational-data.js (names and shapes are
 * fixed by docs/plans/feat-profit-numbers-fix-pass4.md, "What changes, by file" and "Test plan").
 * The script must be requirable with no side effects: no .env.local read, no Supabase client, no network,
 * no process.exit and no process.argv access at load time. This file mocks all of those while requiring,
 * so a script that still runs on load fails here per test instead of crashing the runner.
 *
 * The parity case loads the REAL webhook FEE TAX DECISIONS block (same loader as
 * tests/webhook-fee-tax-helpers.test.js 10-29) and compares refunded-tax outputs on the same fixtures.
 * Default jsdom environment (tests/setup.js touches window). All fixtures are synthetic.
 */
const fs = require('fs');
const path = require('path');

// A shared counter (jest.isolateModules re-runs the factory, so a per-instance jest.fn would miss calls).
const mockCreateClientCalls = { n: 0 };
jest.mock('@supabase/supabase-js', () => ({
    createClient: () => { mockCreateClientCalls.n += 1; throw new Error('createClient must not be called on require'); }
}));

const ROOT = path.join(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT, 'scripts', 'backfill-shopify-operational-data.js');
const SCRIPT_SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const ENV_EXAMPLE = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
const WEBHOOK_SRC = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'shopify-webhook', 'index.ts'), 'utf8');

// ---------------------------------------------------------------------------------------------
// Webhook block loader (same pattern as tests/webhook-fee-tax-helpers.test.js 13-29)
// ---------------------------------------------------------------------------------------------
const FBEGIN = '// --- FEE TAX DECISIONS (BEGIN) ---';
const FEND = '// --- FEE TAX DECISIONS (END) ---';
const HAS_BLOCK = WEBHOOK_SRC.indexOf(FBEGIN) !== -1 && WEBHOOK_SRC.indexOf(FEND) > WEBHOOK_SRC.indexOf(FBEGIN);
const FBLOCK = HAS_BLOCK ? WEBHOOK_SRC.slice(WEBHOOK_SRC.indexOf(FBEGIN), WEBHOOK_SRC.indexOf(FEND) + FEND.length) : '';
function stripTypes(block) {
    return block.replace(/(\w)\s*:\s*(?:string|number|any)(\[\])?(?=\s*[)=,])/g, '$1');
}
function loadWebhookFeeTax() {
    if (!HAS_BLOCK) throw new Error('FEE TAX DECISIONS block not found in shopify-webhook/index.ts');
    return new Function(`${stripTypes(FBLOCK)}\nreturn { moneyToCents, refundedTaxFromRefunds, refundedTaxForRow };`)();
}

// ---------------------------------------------------------------------------------------------
// Guarded require of the script (records every load-time side effect)
// ---------------------------------------------------------------------------------------------
const EXPORT_FUNCTIONS = [
    'parseArgs', 'isValidApiVersion', 'resolveApiVersion', 'isShopifyScopeRow', 'groupScopedOrders',
    'buildNameIndex', 'resolveShopifyId', 'moneyToCents', 'summarizeCaptures', 'refundedTaxFromRefunds',
    'refundedTaxForRow', 'shopifyRefundedCents', 'pickPaymentRow', 'planOrder', 'planFingerprint',
    'csvTextCell', 'csvNumberCell', 'buildRollbackCsv', 'buildRollbackSql', 'buildPreviewCsv',
    'parseNextLink', 'retryDelayMs', 'safeMessage', 'applyPlan'
];
const SECRET_ENV = ['SUPABASE_URL', 'VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SHOPIFY_CLIENT_ID',
    'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_DOMAIN', 'SHOPIFY_API_VERSION'];

const LOAD = { mod: null, error: null, envReads: [], fetchCalls: 0, exitCalls: 0, argvReads: 0, createClientCalls: 0 };

(function guardedRequire() {
    const realRead = fs.readFileSync;
    const savedEnv = {};
    SECRET_ENV.forEach((k) => { savedEnv[k] = process.env[k]; delete process.env[k]; });
    const savedFetch = global.fetch;
    const savedExit = process.exit;
    const argvDesc = Object.getOwnPropertyDescriptor(process, 'argv');
    const realArgv = process.argv;
    const savedConsole = { log: console.log, error: console.error, warn: console.warn };
    const readSpy = jest.spyOn(fs, 'readFileSync').mockImplementation(function (p, ...rest) {
        if (/\.env(\.local)?$/.test(String(p))) {
            LOAD.envReads.push(String(p));
            const err = new Error('ENOENT (blocked by test)');
            err.code = 'ENOENT';
            throw err;
        }
        return realRead.call(fs, p, ...rest);
    });
    global.fetch = () => { LOAD.fetchCalls += 1; return Promise.reject(new Error('network blocked by test')); };
    process.exit = () => { LOAD.exitCalls += 1; throw new Error('process.exit called on require'); };
    Object.defineProperty(process, 'argv', {
        configurable: true,
        get() { LOAD.argvReads += 1; return realArgv; }
    });
    console.log = () => {};
    console.error = () => {};
    console.warn = () => {};
    try {
        jest.isolateModules(() => { LOAD.mod = require(SCRIPT_PATH); });
    } catch (e) {
        LOAD.error = new Error('Script could not be required without side effects: ' + (e && e.message));
        LOAD.mod = null;
    } finally {
        console.log = savedConsole.log;
        console.error = savedConsole.error;
        console.warn = savedConsole.warn;
        Object.defineProperty(process, 'argv', argvDesc || { value: realArgv, writable: true, configurable: true, enumerable: true });
        process.exit = savedExit;
        global.fetch = savedFetch;
        readSpy.mockRestore();
        SECRET_ENV.forEach((k) => { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; });
        LOAD.createClientCalls = mockCreateClientCalls.n;
    }
    if (LOAD.mod && typeof LOAD.mod.parseArgs !== 'function') {
        LOAD.error = new Error('Script loaded but does not export the planned pure functions (module.exports missing)');
    }
})();

/** The loaded module, or a per-test failure with the load error. */
function S() {
    if (LOAD.error) throw LOAD.error;
    if (!LOAD.mod) throw new Error('Script module not loaded');
    return LOAD.mod;
}

// ---------------------------------------------------------------------------------------------
// Synthetic fixtures
// ---------------------------------------------------------------------------------------------
const U = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const REAL = 'shopify_order_tx';
const ALLOWED_COLS = ['transaction_fees', 'fee_source', 'actual_payout', 'refunded_tax'];

function row(over) {
    return Object.assign({
        id: U(1), order_id: '#T001', Source: 'web', transaction_type: 'Standard', total: 0, taxes: 0,
        transaction_fees: 0, fee_source: null, actual_payout: 0, refunded_amount: 0, refunded_tax: null,
        linked_order_id: null, currency: 'USD', net_profit: 0
    }, over);
}
const ABSENT = Symbol('absent');
function fee(amount, cur) { return { amount: { amount, currencyCode: cur || 'USD' } }; }
function tx(kind, amount, fees, opts) {
    const o = opts || {};
    const t = {
        kind, status: o.status || 'SUCCESS', test: !!o.test,
        amountSet: { shopMoney: { amount, currencyCode: o.cur || 'USD' } }
    };
    if (fees !== ABSENT) t.fees = fees;
    return t;
}
const lineRefund = (...taxes) => ({ refund_line_items: taxes.map((t, k) => ({ line_item_id: 100 + k, quantity: 1, total_tax: t })), order_adjustments: [] });
const shipRefund = (tax, extra) => ({
    refund_line_items: [],
    order_adjustments: [{ kind: 'shipping_refund', amount: '-8.00', tax_amount: tax }].concat(extra || [])
});
const amountOnly = (amt) => ({
    refund_line_items: [],
    order_adjustments: [{ kind: 'refund_discrepancy', amount: '-' + (amt || '5.00'), tax_amount: '0.00' }],
    transactions: [{ kind: 'refund', status: 'success', amount: amt || '5.00' }]
});
const withRefundTx = (refund, ...amounts) => Object.assign({}, refund, {
    transactions: amounts.map((a) => ({ kind: 'refund', status: 'success', amount: a }))
});
const KNOWN_139 = () => S().summarizeCaptures([tx('CAPTURE', '139.99', [fee('4.36')])]);
const UNKNOWN_EMPTY = () => S().summarizeCaptures([tx('SALE', '139.99', [])]);
const factsFor = (captures, refunds, over) => Object.assign({ shopifyId: '5001', via: 'linked', captures, refunds: refunds === undefined ? [] : refunds }, over);
const cents = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 100));

// =============================================================================================
// 1. Loadable without side effects
// =============================================================================================
describe('loadable without side effects', () => {
    test('require succeeds and returns every planned export', () => {
        const M = S();
        EXPORT_FUNCTIONS.forEach((name) => {
            expect({ name, type: typeof M[name] }).toEqual({ name, type: 'function' });
        });
        expect(M.SHOPIFY_SOURCES).toEqual(['web', 'shopify_draft_order']);
    });

    test('require reads no .env file, calls no network, never calls process.exit or createClient, never reads process.argv', () => {
        expect(LOAD.error).toBeNull();
        expect(LOAD.envReads).toEqual([]);
        expect(LOAD.fetchCalls).toBe(0);
        expect(LOAD.exitCalls).toBe(0);
        expect(LOAD.createClientCalls).toBe(0);
        expect(LOAD.argvReads).toBe(0);
    });

    test('main() sits behind the require.main guard and the exports are plain module.exports', () => {
        expect(SCRIPT_SRC).toMatch(/if\s*\(\s*require\.main\s*===\s*module\s*\)/);
        expect(SCRIPT_SRC).toMatch(/module\.exports\s*=/);
    });
});

// =============================================================================================
// 2. parseArgs
// =============================================================================================
describe('parseArgs (argv = the user flags only, i.e. process.argv.slice(2))', () => {
    const FP = 'abcd1234abcd1234';
    const isError = (r) => r && r.mode === null && typeof r.error === 'string' && r.error.length > 0;

    test('no flags or --preview -> preview', () => {
        expect(S().parseArgs([])).toEqual({ mode: 'preview', confirm: null, error: null });
        expect(S().parseArgs(['--preview'])).toEqual({ mode: 'preview', confirm: null, error: null });
    });

    test('--apply --confirm <16 hex> -> apply (flag order free)', () => {
        expect(S().parseArgs(['--apply', '--confirm', FP])).toEqual({ mode: 'apply', confirm: FP, error: null });
        expect(S().parseArgs(['--confirm', FP, '--apply'])).toEqual({ mode: 'apply', confirm: FP, error: null });
    });

    test('--apply alone -> error, no mode', () => {
        expect(isError(S().parseArgs(['--apply']))).toBe(true);
        expect(isError(S().parseArgs(['--apply', '--confirm']))).toBe(true);
    });

    test('--apply together with --preview -> error (never silently applies)', () => {
        expect(isError(S().parseArgs(['--apply', '--preview', '--confirm', FP]))).toBe(true);
        expect(isError(S().parseArgs(['--preview', '--apply']))).toBe(true);
    });

    test('--confirm without --apply -> error', () => {
        expect(isError(S().parseArgs(['--preview', '--confirm', FP]))).toBe(true);
        expect(isError(S().parseArgs(['--confirm', FP]))).toBe(true);
    });

    test('unknown flag -> error', () => {
        expect(isError(S().parseArgs(['--bogus']))).toBe(true);
        expect(isError(S().parseArgs(['--apply', '--confirm', FP, '--force']))).toBe(true);
        expect(isError(S().parseArgs(['--confirm=' + FP, '--apply']))).toBe(true);
    });

    test.each([['xyz'], ['abcd1234abcd123'], ['abcd1234abcd12345'], ['abcd1234abcd123g'], ['<b>abcd1234</b>'], ['']])(
        'malformed confirm %p -> error', (bad) => {
            expect(isError(S().parseArgs(['--apply', '--confirm', bad]))).toBe(true);
        });

    test('error text is fixed: it never echoes the offending argument', () => {
        const r1 = S().parseArgs(['--<img src=x onerror=1>']);
        expect(isError(r1)).toBe(true);
        expect(r1.error).not.toContain('<img');
        const r2 = S().parseArgs(['--apply', '--confirm', '<script>x</script>']);
        expect(isError(r2)).toBe(true);
        expect(r2.error).not.toContain('<script>');
    });

    test('a fingerprint produced by planFingerprint is accepted by parseArgs', () => {
        const fp = S().planFingerprint([]);
        expect(S().parseArgs(['--apply', '--confirm', fp])).toEqual({ mode: 'apply', confirm: fp, error: null });
    });
});

// =============================================================================================
// 3. API version
// =============================================================================================
describe('API version (SHOPIFY_API_VERSION, default 2026-01)', () => {
    test('default when the variable is not set', () => {
        expect(S().resolveApiVersion({})).toEqual({ version: '2026-01', error: null });
        expect(S().resolveApiVersion({ OTHER: 'x' })).toEqual({ version: '2026-01', error: null });
    });

    test.each([['2026-01'], ['2025-10'], ['2025-04'], ['2024-07']])('%p is valid and used', (v) => {
        expect(S().isValidApiVersion(v)).toBe(true);
        expect(S().resolveApiVersion({ SHOPIFY_API_VERSION: v })).toEqual({ version: v, error: null });
    });

    test.each([['2024-1'], ['latest'], ['2026-02'], [''], ['<script>alert(1)</script>'], ['2026-01 '], ['unstable'], ['26-01']])(
        '%p is rejected with a fixed message that does not echo the value', (v) => {
            expect(S().isValidApiVersion(v)).toBe(false);
            const r = S().resolveApiVersion({ SHOPIFY_API_VERSION: v });
            expect(r.version).toBeNull();
            expect(typeof r.error).toBe('string');
            expect(r.error.length).toBeGreaterThan(0);
            expect(r.error).not.toContain('<script>');
            expect(r.error).not.toContain('unstable');
        });

    test('non-string values are not valid', () => {
        [null, undefined, 202601, {}, ['2026-01']].forEach((v) => expect(S().isValidApiVersion(v)).toBe(false));
    });
});

// =============================================================================================
// 4. Scope and grouping
// =============================================================================================
describe('scope filter and grouping', () => {
    test('isShopifyScopeRow: only web and shopify_draft_order, exact match', () => {
        expect(S().isShopifyScopeRow({ Source: 'web' })).toBe(true);
        expect(S().isShopifyScopeRow({ Source: 'shopify_draft_order' })).toBe(true);
        ['ebay', 'etsy', 'tiktok', 'ebay-us', '3890849', 'manual', 'WEB', ' web', 'web ', '', null, undefined].forEach((src) => {
            expect({ src, inScope: S().isShopifyScopeRow({ Source: src }) }).toEqual({ src, inScope: false });
        });
        expect(S().isShopifyScopeRow(null)).toBe(false);
        expect(S().isShopifyScopeRow({})).toBe(false);
    });

    const MIXED_ROWS = () => [
        row({ id: U(1), order_id: '#T001', Source: 'web', linked_order_id: '5001' }),
        row({ id: U(2), order_id: '#T001', Source: 'web', linked_order_id: '5001' }),
        row({ id: U(3), order_id: '#T002', Source: 'shopify_draft_order' }),
        row({ id: U(4), order_id: '#T003', Source: 'web' }),
        row({ id: U(5), order_id: '#T003', Source: 'shopify_draft_order' }),
        row({ id: U(10), order_id: '#T050', Source: 'ebay', linked_order_id: '5050' }),
        row({ id: U(11), order_id: '#T051', Source: 'etsy' }),
        row({ id: U(12), order_id: '#T052', Source: 'tiktok', linked_order_id: '5052' }),
        row({ id: U(13), order_id: '#T053', Source: '3890849' }),
        row({ id: U(14), order_id: '#T054', Source: 'ebay-us' }),
        row({ id: U(15), order_id: '#T055', Source: 'manual' }),
        row({ id: U(20), order_id: '#T060', Source: 'web' }),
        row({ id: U(21), order_id: '#T060', Source: 'etsy' }),
        row({ id: U(22), order_id: '#T061', Source: 'web', linked_order_id: '6101' }),
        row({ id: U(23), order_id: '#T061', Source: 'web', linked_order_id: '6102' }),
        row({ id: U(24), order_id: '#T062', Source: 'web', linked_order_id: '6200' }),
        row({ id: U(25), order_id: '#T062', Source: 'web', linked_order_id: null })
    ];

    test('web and draft rows are grouped by order_id in input order', () => {
        const { orders } = S().groupScopedOrders(MIXED_ROWS());
        expect(orders instanceof Map).toBe(true);
        expect(orders.get('#T001').map((r) => r.id)).toEqual([U(1), U(2)]);
        expect(orders.get('#T002').map((r) => r.id)).toEqual([U(3)]);
        expect(orders.get('#T003').map((r) => r.id)).toEqual([U(4), U(5)]); // web + draft is allowed (both in scope)
        expect(orders.get('#T062').map((r) => r.id)).toEqual([U(24), U(25)]); // one id and one empty is not a conflict
    });

    test('marketplace, odd and manual rows never appear in orders, even when they carry a Shopify id', () => {
        const { orders, skipped } = S().groupScopedOrders(MIXED_ROWS());
        ['#T050', '#T051', '#T052', '#T053', '#T054', '#T055'].forEach((o) => {
            expect({ o, has: orders.has(o) }).toEqual({ o, has: false });
            expect(skipped.find((s) => s.orderId === o)).toBeUndefined();
        });
        orders.forEach((rows) => rows.forEach((r) => expect(['web', 'shopify_draft_order']).toContain(r.Source)));
    });

    test('an order mixing a scope and a non-scope source is skipped as mixed-sources', () => {
        const { orders, skipped } = S().groupScopedOrders(MIXED_ROWS());
        expect(orders.has('#T060')).toBe(false);
        expect(skipped).toContainEqual({ orderId: '#T060', reason: 'mixed-sources' });
    });

    test('two different stored Shopify ids on one order are skipped as conflicting-links', () => {
        const { orders, skipped } = S().groupScopedOrders(MIXED_ROWS());
        expect(orders.has('#T061')).toBe(false);
        expect(skipped).toContainEqual({ orderId: '#T061', reason: 'conflicting-links' });
    });

    test('order keys are strings and the result is independent of where non-scope rows sit', () => {
        const rows = MIXED_ROWS();
        const a = S().groupScopedOrders(rows);
        const b = S().groupScopedOrders(rows.slice().reverse());
        expect([...a.orders.keys()].sort()).toEqual([...b.orders.keys()].sort());
        expect([...a.orders.keys()].sort()).toEqual(['#T001', '#T002', '#T003', '#T062']);
        expect(a.skipped.map((s) => s.orderId).sort()).toEqual(['#T060', '#T061']);
    });
});

// =============================================================================================
// 5. Id resolution
// =============================================================================================
describe('Shopify id resolution', () => {
    const SHOPIFY = [
        { id: 5001, name: '#T001' }, { id: 5002, name: '#T002' }, { id: 5003, name: '#T003' },
        { id: 5041, name: '#T004' }, { id: 5042, name: '#T004' }
    ];

    test('buildNameIndex maps each name to the list of Shopify ids (as strings)', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        expect(idx instanceof Map).toBe(true);
        expect(idx.get('#T001')).toEqual(['5001']);
        expect(idx.get('#T004')).toEqual(['5041', '5042']);
        expect(idx.get('#T999')).toBeUndefined();
    });

    test('a stored id wins and the name is ignored even if it matches another Shopify order', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        const r = S().resolveShopifyId([row({ order_id: '#T002', linked_order_id: '5001' })], idx);
        expect(r).toEqual({ id: '5001', via: 'linked', reason: null });
        const n = S().resolveShopifyId([row({ order_id: '#T002', linked_order_id: 5001 })], idx);
        expect(n.id).toBe('5001');
        expect(n.via).toBe('linked');
    });

    test('a stored id on any row of the order is used', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        const r = S().resolveShopifyId([row({ id: U(1), order_id: '#T003' }), row({ id: U(2), order_id: '#T003', linked_order_id: '5003' })], idx);
        expect(r).toEqual({ id: '5003', via: 'linked', reason: null });
    });

    test('no stored id and exactly one Shopify order with that name -> resolved via name', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        expect(S().resolveShopifyId([row({ order_id: '#T003' })], idx)).toEqual({ id: '5003', via: 'name', reason: null });
    });

    test('two Shopify orders with the same name -> ambiguous-name, no id', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        const r = S().resolveShopifyId([row({ order_id: '#T004' })], idx);
        expect(r.id).toBeNull();
        expect(r.reason).toBe('ambiguous-name');
    });

    test('no stored id and no name match -> no-match', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        const r = S().resolveShopifyId([row({ order_id: '#T999' })], idx);
        expect(r.id).toBeNull();
        expect(r.reason).toBe('no-match');
    });

    test('a stored id Shopify does not know -> id-not-in-shopify, and no fall back to the name', () => {
        const idx = S().buildNameIndex(SHOPIFY);
        const r = S().resolveShopifyId([row({ order_id: '#T003', linked_order_id: '7777' })], idx);
        expect(r.id).toBeNull();
        expect(r.reason).toBe('id-not-in-shopify');
    });
});

// =============================================================================================
// 6. moneyToCents (same contract as the webhook)
// =============================================================================================
describe('moneyToCents', () => {
    test.each([
        ['2.50', 250], [2.5, 250], [' 1.00 ', 100], ['-0.42', -42], [0, 0], ['0', 0], ['0.00', 0], [0.1 + 0.2, 30], ['3.29', 329], ['139.99', 13999]
    ])('%p -> %p cents', (v, c) => {
        expect(S().moneyToCents(v)).toBe(c);
    });
    test.each([[null], [undefined], [''], ['   '], ['abc'], [NaN], [Infinity], [-Infinity], ['Infinity'], [{}], [[]]])('%p -> null', (v) => {
        expect(S().moneyToCents(v)).toBeNull();
    });
    test('agrees with the webhook moneyToCents on every fixture', () => {
        const W = loadWebhookFeeTax();
        ['2.50', 2.5, ' 1.00 ', '-0.42', 0, '0.00', 0.1 + 0.2, '2.499', '1e3', null, undefined, '', 'abc', NaN, Infinity, {}, [], true]
            .forEach((v) => expect(S().moneyToCents(v)).toBe(W.moneyToCents(v)));
    });
});

// =============================================================================================
// 7. summarizeCaptures (cents)
// =============================================================================================
describe('summarizeCaptures', () => {
    const unknown = (txs, reason) => {
        const r = S().summarizeCaptures(txs);
        expect(r.state).toBe('unknown');
        expect(r.reason).toBe(reason);
        expect(r.feeCents).toBeNull(); // unknown is never zero
        return r;
    };

    test('one capture 139.99 with one fee 4.36 -> known 13999 / 436', () => {
        expect(S().summarizeCaptures([tx('CAPTURE', '139.99', [fee('4.36')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 13999, feeCents: 436, captureCount: 1 });
    });

    test('AUTHORIZATION plus CAPTURE counts only the capture', () => {
        expect(S().summarizeCaptures([tx('AUTHORIZATION', '139.99', [fee('4.36')]), tx('CAPTURE', '139.99', [fee('4.36')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 13999, feeCents: 436, captureCount: 1 });
    });

    test('SALE works; numbers as well as strings', () => {
        expect(S().summarizeCaptures([tx('SALE', '84.99', [fee('2.76')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 8499, feeCents: 276, captureCount: 1 });
        expect(S().summarizeCaptures([tx('SALE', 84.99, [fee(2.76)])]))
            .toEqual({ state: 'known', reason: null, captureCents: 8499, feeCents: 276, captureCount: 1 });
    });

    test('several fee entries on one capture are summed (0.30 + 4.06 = 4.36)', () => {
        expect(S().summarizeCaptures([tx('CAPTURE', '139.99', [fee('0.30'), fee('4.06')])]).feeCents).toBe(436);
    });

    test('two captures 50.00 + 25.00 with fees 1.75 + 1.00 -> 7500 / 275', () => {
        expect(S().summarizeCaptures([tx('CAPTURE', '50.00', [fee('1.75')]), tx('CAPTURE', '25.00', [fee('1.00')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 7500, feeCents: 275, captureCount: 2 });
    });

    test('integer-cent sums: 10.10 + 20.20 with fees 0.33 + 0.66 -> 3030 / 99 exactly', () => {
        const r = S().summarizeCaptures([tx('CAPTURE', '10.10', [fee('0.33')]), tx('CAPTURE', '20.20', [fee('0.66')])]);
        expect(r.captureCents).toBe(3030);
        expect(r.feeCents).toBe(99);
    });

    test('empty fee list -> unknown missing-fee (never 0)', () => {
        unknown([tx('SALE', '139.99', [])], 'missing-fee');
    });

    test('absent or null fees key -> missing-fee', () => {
        unknown([tx('CAPTURE', '139.99', ABSENT)], 'missing-fee');
        unknown([tx('CAPTURE', '139.99', null)], 'missing-fee');
    });

    test('one of two captures without a fee list -> the whole order is unknown', () => {
        unknown([tx('CAPTURE', '50.00', [fee('1.75')]), tx('CAPTURE', '25.00', [])], 'missing-fee');
    });

    test('no transactions, or only a refund / void / authorization -> no-capture', () => {
        unknown([], 'no-capture');
        unknown(null, 'no-capture');
        unknown(undefined, 'no-capture');
        unknown([tx('REFUND', '10.00', [fee('0.30')])], 'no-capture');
        unknown([tx('AUTHORIZATION', '10.00', [fee('0.30')]), tx('VOID', '10.00', [])], 'no-capture');
    });

    test('a test capture -> test-transaction', () => {
        unknown([tx('CAPTURE', '139.99', [fee('4.36')], { test: true })], 'test-transaction');
    });

    test('a non-USD amount or fee currency -> non-usd', () => {
        unknown([tx('CAPTURE', '139.99', [fee('4.36')], { cur: 'CAD' })], 'non-usd');
        unknown([tx('CAPTURE', '139.99', [fee('4.36', 'EUR')])], 'non-usd');
    });

    test('an unreadable or empty amount -> unreadable-amount', () => {
        unknown([tx('CAPTURE', 'abc', [fee('4.36')])], 'unreadable-amount');
        unknown([tx('CAPTURE', '', [fee('4.36')])], 'unreadable-amount');
        unknown([tx('CAPTURE', '139.99', [fee('abc')])], 'unreadable-amount');
    });

    test('a fee total of 0.00 -> zero-fee; negative -> negative-fee', () => {
        unknown([tx('CAPTURE', '139.99', [fee('0.00')])], 'zero-fee');
        unknown([tx('CAPTURE', '139.99', [fee('-0.50')])], 'negative-fee');
    });

    test('15.01% of the capture -> over-cap; exactly 15.00% is known', () => {
        unknown([tx('CAPTURE', '100.00', [fee('15.01')])], 'over-cap');
        expect(S().summarizeCaptures([tx('CAPTURE', '100.00', [fee('15.00')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 10000, feeCents: 1500, captureCount: 1 });
    });

    test('a failed-status capture is ignored', () => {
        expect(S().summarizeCaptures([tx('CAPTURE', '100.00', [fee('3.20')], { status: 'FAILURE' }), tx('CAPTURE', '50.00', [fee('1.75')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 5000, feeCents: 175, captureCount: 1 });
        unknown([tx('CAPTURE', '100.00', [fee('3.20')], { status: 'ERROR' })], 'no-capture');
        // a failed capture with no fee list does not spoil the order
        expect(S().summarizeCaptures([tx('CAPTURE', '100.00', [], { status: 'FAILURE' }), tx('CAPTURE', '50.00', [fee('1.75')])]).state).toBe('known');
    });

    test('a REFUND (or VOID) with a fee entry is ignored for fees', () => {
        expect(S().summarizeCaptures([tx('CAPTURE', '50.00', [fee('1.75')]), tx('REFUND', '50.00', [fee('0.10')]), tx('VOID', '1.00', [fee('9.00')])]))
            .toEqual({ state: 'known', reason: null, captureCents: 5000, feeCents: 175, captureCount: 1 });
    });

    test('never throws on odd shapes', () => {
        [[null], [{}], [7, 'x'], 'notarray', {}, [{ kind: 'CAPTURE', status: 'SUCCESS' }], [{ kind: 'CAPTURE', status: 'SUCCESS', amountSet: null, fees: [null] }]]
            .forEach((v) => {
                expect(() => S().summarizeCaptures(v)).not.toThrow();
                const r = S().summarizeCaptures(v);
                expect(r.state === 'known' ? r.feeCents > 0 : r.feeCents === null).toBe(true);
            });
    });
});

// =============================================================================================
// 8. pickPaymentRow
// =============================================================================================
describe('pickPaymentRow', () => {
    const permutations = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));

    test('largest total above 0 wins; a tie goes to the lowest id; input order does not matter', () => {
        const a = row({ id: U(1), total: 10 });
        const b = row({ id: U(2), total: 50 });
        const c = row({ id: U(3), total: 50 });
        permutations([a, b, c]).forEach((p) => expect(S().pickPaymentRow(p)).toBe(b));
    });

    test('numeric strings are read as money', () => {
        const a = row({ id: U(1), total: '9.99' });
        const b = row({ id: U(2), total: '76.50' });
        expect(S().pickPaymentRow([a, b])).toBe(b);
    });

    test('no row above 0 -> null', () => {
        expect(S().pickPaymentRow([row({ id: U(1), total: 0 }), row({ id: U(2), total: 0 })])).toBeNull();
        expect(S().pickPaymentRow([row({ id: U(1), total: -5 })])).toBeNull();
        expect(S().pickPaymentRow([row({ id: U(1), total: null })])).toBeNull();
        expect(S().pickPaymentRow([])).toBeNull();
    });
});

// =============================================================================================
// 9. planOrder - fee
// =============================================================================================
describe('planOrder: fee write', () => {
    const feeWrite = (plan) => plan.writes.filter((w) => 'fee_source' in w.payload);

    test('single-row order: fee 4.36, source shopify_order_tx, payout 135.63 (13999 - 436 = 13563) on the payment row', () => {
        const rows = [row({ id: U(1), total: 139.99 })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139()));
        expect(plan.orderId).toBe('#T001');
        expect(plan.shopifyId).toBe('5001');
        expect(plan.via).toBe('linked');
        expect(plan.state).toBe('known');
        expect(Array.isArray(plan.reasons)).toBe(true);
        expect(Array.isArray(plan.flags)).toBe(true);
        expect(plan.writes).toHaveLength(1);
        expect(plan.writes[0].id).toBe(U(1));
        expect(plan.writes[0].source).toBe('web');
        expect(plan.writes[0].payload).toEqual({ transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63 });
        expect(plan.writes[0].guards).toEqual(['fee_source']);
    });

    test('two-row order: only the payment row is written; the sibling stale estimate is left alone', () => {
        const rows = [
            row({ id: U(1), order_id: '#T002', total: 60.00, transaction_fees: 2.04 }),
            row({ id: U(2), order_id: '#T002', total: 76.50, transaction_fees: 0 })
        ];
        const captures = S().summarizeCaptures([tx('CAPTURE', '76.50', [fee('2.98')])]);
        const plan = S().planOrder(rows, factsFor(captures));
        expect(plan.writes).toHaveLength(1);
        expect(plan.writes[0].id).toBe(U(2));
        expect(plan.writes[0].payload).toEqual({ transaction_fees: 2.98, fee_source: REAL, actual_payout: 73.52 });
        expect(plan.writes.find((w) => w.id === U(1))).toBeUndefined();
        expect(rows[0].transaction_fees).toBe(2.04); // inputs are never mutated
    });

    test.each([['shopify_order_tx'], ['shopify_balance_tx'], ['channel_report']])(
        'an order where any row already holds the real source %p gets no write at all', (src) => {
            const rows = [
                row({ id: U(1), total: 139.99, refunded_amount: 20, refunded_tax: null }),
                row({ id: U(2), total: 0, fee_source: src, transaction_fees: 4.36 })
            ];
            const plan = S().planOrder(rows, factsFor(KNOWN_139(), [lineRefund('1.00')]));
            expect(plan.writes).toEqual([]);
            expect(plan.state).toBe('already-real');
        });

    test("an 'estimated' fee source on a sibling row is not real and does not block the write", () => {
        const rows = [row({ id: U(1), total: 139.99 }), row({ id: U(2), total: 10, fee_source: 'estimated', transaction_fees: 0.59 })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139()));
        expect(feeWrite(plan)).toHaveLength(1);
        expect(feeWrite(plan)[0].id).toBe(U(1));
    });

    test('unknown captures -> no fee write and no payout; state unknown with the capture reason', () => {
        const rows = [row({ id: U(1), total: 139.99 })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY()));
        expect(plan.writes).toEqual([]);
        expect(plan.state).toBe('unknown');
        expect(plan.reasons).toContain('missing-fee');
    });

    test('no payment row (all totals 0) -> no fee write, reason no-payment-row', () => {
        const rows = [row({ id: U(1), total: 0 }), row({ id: U(2), total: 0 })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139()));
        expect(feeWrite(plan)).toEqual([]);
        expect(plan.state).toBe('unknown');
        expect(plan.reasons).toContain('no-payment-row');
    });

    test('unresolved Shopify id -> no writes at all (even with a known fee and a refund)', () => {
        const rows = [row({ id: U(1), total: 139.99, refunded_amount: 10 })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139(), [lineRefund('1.00')], { shopifyId: null, via: null }));
        expect(plan.writes).toEqual([]);
        expect(plan.state).toBe('unresolved');
    });

    test('amount-differs flag when the capture differs from the payment row total; no flag when equal', () => {
        const differs = S().planOrder([row({ id: U(1), total: 77.00 })], factsFor(S().summarizeCaptures([tx('CAPTURE', '76.50', [fee('2.52')])])));
        expect(differs.flags).toContain('amount-differs');
        expect(feeWrite(differs)).toHaveLength(1); // a flag is for review; the write is still planned
        const same = S().planOrder([row({ id: U(1), total: 139.99 })], factsFor(KNOWN_139()));
        expect(same.flags).not.toContain('amount-differs');
    });

    test('payout cents are exact (integer-cent sums, no float drift): 3030 - 99 = 2931', () => {
        const captures = S().summarizeCaptures([tx('CAPTURE', '10.10', [fee('0.33')]), tx('CAPTURE', '20.20', [fee('0.66')])]);
        const plan = S().planOrder([row({ id: U(1), total: 30.30 })], factsFor(captures));
        expect(plan.writes[0].payload.transaction_fees).toBe(0.99);
        expect(plan.writes[0].payload.actual_payout).toBe(29.31);
    });

    test('a fee write payload never holds net_profit, cogs_at_sale or any column outside the four', () => {
        const rows = [row({ id: U(1), total: 139.99, refunded_amount: 30, refunded_tax: null })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139(), [withRefundTx(lineRefund('2.31'), '30.00')]));
        expect(plan.writes.length).toBeGreaterThan(0);
        plan.writes.forEach((w) => {
            Object.keys(w.payload).forEach((k) => expect(ALLOWED_COLS).toContain(k));
            expect(w.payload).not.toHaveProperty('net_profit');
            expect(w.payload).not.toHaveProperty('cogs_at_sale');
            expect(w.payload).not.toHaveProperty('refunded_amount');
            if ('fee_source' in w.payload) expect(w.payload.fee_source).toBe(REAL);
        });
    });
});

// =============================================================================================
// 10. planOrder - refunded tax and refund amounts
// =============================================================================================
describe('planOrder: refunded tax and refund report', () => {
    const taxWrites = (plan) => plan.writes.filter((w) => 'refunded_tax' in w.payload);

    test('refunded_tax goes only on rows with refunded_amount above 0, guarded refunded_tax IS NULL', () => {
        const rows = [
            row({ id: U(1), total: 0, refunded_amount: 28.60, refunded_tax: null }),
            row({ id: U(2), total: 0, refunded_amount: 0, refunded_tax: null })
        ];
        const refunds = [withRefundTx(lineRefund('2.31'), '28.60')];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), refunds));
        const tw = taxWrites(plan);
        expect(tw).toHaveLength(1);
        expect(tw[0].id).toBe(U(1));
        expect(tw[0].payload).toEqual({ refunded_tax: 2.31 });
        expect(tw[0].guards).toEqual(['refunded_tax']);
    });

    test('unknown captures still allow the tax write (fee and tax are independent)', () => {
        const rows = [row({ id: U(1), total: 139.99, refunded_amount: 10, refunded_tax: null })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), [withRefundTx(lineRefund('0.50'), '10.00')]));
        expect(plan.state).toBe('unknown');
        expect(plan.writes).toHaveLength(1);
        expect(plan.writes[0].payload).toEqual({ refunded_tax: 0.5 });
    });

    test('the payment row with a refund gets one merged payload with both guards', () => {
        const rows = [row({ id: U(1), total: 139.99, refunded_amount: 30, refunded_tax: null })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139(), [withRefundTx(lineRefund('2.31'), '30.00')]));
        expect(plan.writes).toHaveLength(1);
        expect(plan.writes[0].payload).toEqual({ transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63, refunded_tax: 2.31 });
        expect(plan.writes[0].guards).toEqual(['fee_source', 'refunded_tax']);
    });

    test('two rows carrying the (duplicated) refund amount both get the tax', () => {
        const rows = [
            row({ id: U(1), total: 139.99, refunded_amount: 30, refunded_tax: null }),
            row({ id: U(2), total: 0, refunded_amount: 30, refunded_tax: null })
        ];
        const plan = S().planOrder(rows, factsFor(KNOWN_139(), [withRefundTx(lineRefund('2.31'), '30.00')]));
        const tw = taxWrites(plan);
        expect(tw.map((w) => w.id).sort()).toEqual([U(1), U(2)]);
        tw.forEach((w) => expect(w.payload.refunded_tax).toBe(2.31));
        const ids = plan.writes.map((w) => w.id);
        expect(new Set(ids).size).toBe(ids.length); // at most one merged payload per row
    });

    test('a stored differing refunded_tax is never overwritten and is flagged tax-differs', () => {
        const rows = [row({ id: U(1), total: 0, refunded_amount: 30, refunded_tax: 1.00 })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), [withRefundTx(lineRefund('2.31'), '30.00')]));
        expect(taxWrites(plan)).toEqual([]);
        expect(plan.flags).toContain('tax-differs');
    });

    test('a stored equal refunded_tax -> no write and no flag', () => {
        const rows = [row({ id: U(1), total: 0, refunded_amount: 30, refunded_tax: 2.31 })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), [withRefundTx(lineRefund('2.31'), '30.00')]));
        expect(taxWrites(plan)).toEqual([]);
        expect(plan.flags).not.toContain('tax-differs');
    });

    test('unknown tax (amount-only refund) writes nothing', () => {
        const rows = [row({ id: U(1), total: 0, refunded_amount: 5, refunded_tax: null })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), [amountOnly('5.00')]));
        expect(taxWrites(plan)).toEqual([]);
    });

    test('an order with no refunds writes no tax (never 0)', () => {
        const rows = [row({ id: U(1), total: 139.99, refunded_amount: 0 })];
        const plan = S().planOrder(rows, factsFor(KNOWN_139(), []));
        expect(taxWrites(plan)).toEqual([]);
        plan.writes.forEach((w) => expect(w.payload).not.toHaveProperty('refunded_tax'));
    });

    test('a known zero refunded tax is written as an exact 0 on a refunded row', () => {
        const rows = [row({ id: U(1), total: 0, refunded_amount: 10, refunded_tax: null })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), [withRefundTx(lineRefund('0.00'), '10.00')]));
        expect(taxWrites(plan)).toHaveLength(1);
        expect(taxWrites(plan)[0].payload).toEqual({ refunded_tax: 0 });
    });

    test('the written tax equals the webhook rule output for the same refunds', () => {
        const W = loadWebhookFeeTax();
        const refunds = [withRefundTx(lineRefund('1.10', '0.20'), '20.00'), shipRefund('-0.42')];
        const rows = [row({ id: U(1), total: 0, refunded_amount: 20, refunded_tax: null })];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), refunds));
        expect(taxWrites(plan)[0].payload.refunded_tax).toBe(W.refundedTaxForRow(W.refundedTaxFromRefunds(refunds), 20));
        expect(taxWrites(plan)[0].payload.refunded_tax).toBe(1.72);
    });

    test('Shopify refunded total differs from the ledger -> refund-amount-differs flag, and refunded_amount is never written (Q28: report only)', () => {
        const rows = [row({ id: U(1), total: 151.96, refunded_amount: 0, refunded_tax: null })];
        const refunds = [amountOnly('20.00')];
        const plan = S().planOrder(rows, factsFor(S().summarizeCaptures([tx('CAPTURE', '151.96', [fee('4.71')])]), refunds));
        expect(plan.flags).toContain('refund-amount-differs');
        plan.writes.forEach((w) => expect(w.payload).not.toHaveProperty('refunded_amount'));
        expect(plan.writes).toHaveLength(1); // the fee write only
        expect(plan.writes[0].payload).toEqual({ transaction_fees: 4.71, fee_source: REAL, actual_payout: 147.25 });
    });

    test('refunded totals that agree -> no refund-amount-differs flag (largest ledger value is compared)', () => {
        const rows = [
            row({ id: U(1), total: 0, refunded_amount: 20, refunded_tax: null }),
            row({ id: U(2), total: 0, refunded_amount: 0, refunded_tax: null })
        ];
        const plan = S().planOrder(rows, factsFor(UNKNOWN_EMPTY(), [amountOnly('20.00')]));
        expect(plan.flags).not.toContain('refund-amount-differs');
    });
});

// =============================================================================================
// 11. shopifyRefundedCents
// =============================================================================================
describe('shopifyRefundedCents (report-only comparison)', () => {
    test('sums successful refund transactions in cents', () => {
        expect(S().shopifyRefundedCents([amountOnly('20.00')])).toBe(2000);
        expect(S().shopifyRefundedCents([withRefundTx(lineRefund('1.00'), '10.10', '20.20')])).toBe(3030);
        expect(S().shopifyRefundedCents([amountOnly('5.00'), amountOnly('7.25')])).toBe(1225);
    });
    test('failed or non-refund transactions do not count', () => {
        const r = { refund_line_items: [], transactions: [
            { kind: 'refund', status: 'failure', amount: '9.00' },
            { kind: 'sale', status: 'success', amount: '9.00' },
            { kind: 'refund', status: 'success', amount: '1.50' }
        ] };
        expect(S().shopifyRefundedCents([r])).toBe(150);
    });
    test('no refunds -> 0', () => {
        expect(S().shopifyRefundedCents([])).toBe(0);
        expect(S().shopifyRefundedCents(null)).toBe(0);
        expect(S().shopifyRefundedCents(undefined)).toBe(0);
        expect(S().shopifyRefundedCents([lineRefund('1.00')])).toBe(0);
    });
});

// =============================================================================================
// 12. Parity with the webhook (REAL block)
// =============================================================================================
describe('refunded tax parity with the webhook FEE TAX DECISIONS block', () => {
    const FIXTURES = [
        ['none (null)', null],
        ['undefined', undefined],
        ['empty list', []],
        ['line-item tax string', [lineRefund('2.50')]],
        ['zero line tax', [lineRefund('0.00')]],
        ['shipping-refund negative tax', [shipRefund('-0.42')]],
        ['line + shipping in one refund', [Object.assign(lineRefund('2.50'), { order_adjustments: [{ kind: 'shipping_refund', amount: '-8.00', tax_amount: '-0.42' }] })]],
        ['many refunds', [lineRefund('1.10'), lineRefund('2.20'), shipRefund('0.33')]],
        ['two lines in one refund', [lineRefund('0.10', '0.20')]],
        ['amount-only', [amountOnly()]],
        ['two amount-only', [amountOnly(), amountOnly('2.00')]],
        ['shipping plus an amount-only adjustment', [shipRefund('-0.42', [{ kind: 'refund_discrepancy', amount: '-2.00', tax_amount: '-9.99' }])]],
        ['mixed known and amount-only', [lineRefund('1.25'), amountOnly()]],
        ['amount-only then shipping', [amountOnly(), shipRefund('-0.50')]],
        ['numbers instead of strings', [lineRefund(2.5), shipRefund(-0.42)]],
        ['negative line tax', [lineRefund('-2.50')]],
        ["'abc'", [lineRefund('abc')]],
        ['empty tax text', [lineRefund('')]],
        ['missing total_tax field', [{ refund_line_items: [{ line_item_id: 1, quantity: 1 }] }]],
        ['missing tax_amount on shipping', [{ refund_line_items: [], order_adjustments: [{ kind: 'shipping_refund', amount: '-8.00' }] }]],
        ['one unreadable spoils all', [lineRefund('1.00'), lineRefund('abc')]],
        ['huge value', [lineRefund('123456789.00')]],
        ['exponent huge', [lineRefund('1e12')]],
        ['column max', [lineRefund('99999999.99')]],
        ["'2.499'", [lineRefund('2.499')]],
        ['null entry', [null]],
        ['null entries around a known refund', [null, lineRefund('1.00'), undefined]],
        ['empty object', [{}]],
        ['not an array', 'notarray'],
        ['plain object', {}],
        ['null line', [{ refund_line_items: [null] }]],
        ['null adjustment', [{ order_adjustments: [null] }]],
        ['string adjustments', [{ order_adjustments: 'x' }]]
    ];

    test('at least 20 fixtures', () => {
        expect(FIXTURES.length).toBeGreaterThanOrEqual(20);
    });

    test.each(FIXTURES)('refundedTaxFromRefunds: %s -> identical output', (_label, refunds) => {
        const W = loadWebhookFeeTax();
        expect(S().refundedTaxFromRefunds(refunds)).toBe(W.refundedTaxFromRefunds(refunds));
    });

    test('refundedTaxForRow: identical output on a grid of order values and row refunded amounts', () => {
        const W = loadWebhookFeeTax();
        const orderTaxes = [2.5, 0, 1.72, null, undefined, NaN, Infinity, '2.5'];
        const rowAmounts = [30, 0.01, 0, null, undefined, -5, NaN, '30'];
        orderTaxes.forEach((t) => rowAmounts.forEach((a) => {
            expect({ t, a, out: S().refundedTaxForRow(t, a) }).toEqual({ t, a, out: W.refundedTaxForRow(t, a) });
        }));
    });
});

// =============================================================================================
// 13. Plan fingerprint
// =============================================================================================
describe('planFingerprint (over a list of order plans)', () => {
    const PLAN = () => [
        { orderId: '#T001', shopifyId: '5001', via: 'linked', state: 'known', reasons: [], flags: [], writes: [
            { id: U(1), source: 'web', payload: { transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63 }, guards: ['fee_source'] }
        ] },
        { orderId: '#T002', shopifyId: '5002', via: 'name', state: 'known', reasons: [], flags: [], writes: [
            { id: U(2), source: 'shopify_draft_order', payload: { transaction_fees: 2.98, fee_source: REAL, actual_payout: 73.52, refunded_tax: 0.5 }, guards: ['fee_source', 'refunded_tax'] },
            { id: U(3), source: 'shopify_draft_order', payload: { refunded_tax: 0.5 }, guards: ['refunded_tax'] }
        ] }
    ];

    test('16 lowercase hex characters; same plan -> same code', () => {
        const fp = S().planFingerprint(PLAN());
        expect(fp).toMatch(/^[0-9a-f]{16}$/);
        expect(S().planFingerprint(PLAN())).toBe(fp);
        expect(S().planFingerprint([])).toMatch(/^[0-9a-f]{16}$/);
    });

    test('reordering orders, writes or payload keys gives the same code', () => {
        const fp = S().planFingerprint(PLAN());
        const p = PLAN().reverse();
        p.forEach((o) => o.writes.reverse());
        p[1].writes[0].payload = { actual_payout: 135.63, fee_source: REAL, transaction_fees: 4.36 };
        expect(S().planFingerprint(p)).toBe(fp);
    });

    test('changing one cent, one row id, one guard or one column gives a different code', () => {
        const fp = S().planFingerprint(PLAN());
        const cent = PLAN(); cent[0].writes[0].payload.actual_payout = 135.64;
        const id = PLAN(); id[0].writes[0].id = U(9);
        const guard = PLAN(); guard[1].writes[0].guards = ['fee_source'];
        const col = PLAN(); col[1].writes[1].payload = { refunded_tax: 0.5, transaction_fees: 0.5 };
        const dropped = PLAN(); dropped[1].writes.pop();
        [cent, id, guard, col, dropped].forEach((p) => expect(S().planFingerprint(p)).not.toBe(fp));
    });

    test('order plans without writes do not change the code', () => {
        const fp = S().planFingerprint(PLAN());
        const p = PLAN();
        p.push({ orderId: '#T003', shopifyId: null, via: null, state: 'unresolved', reasons: ['no-match'], flags: [], writes: [] });
        expect(S().planFingerprint(p)).toBe(fp);
    });
});

// =============================================================================================
// 14. CSV and rollback files
// =============================================================================================
const ROLLBACK_HEADER = 'id,order_id,source,transaction_fees,fee_source,actual_payout,refunded_amount,refunded_tax,net_profit';
const RB_ROWS = () => [
    row({ id: U(1), order_id: '#T001', Source: 'web', transaction_fees: 4.36, fee_source: null, actual_payout: 135.63, refunded_amount: 0, refunded_tax: null, net_profit: 61.2 }),
    row({ id: U(2), order_id: '#T002', Source: 'shopify_draft_order', transaction_fees: 0, fee_source: 'estimated', actual_payout: null, refunded_amount: 28.6, refunded_tax: 2.31, net_profit: -4.5 }),
    row({ id: U(3), order_id: '=HYPERLINK("x")', Source: 'web', transaction_fees: null, fee_source: null, actual_payout: 0, refunded_amount: null, refunded_tax: 0, net_profit: null })
];
/** Minimal CSV line splitter (handles double-quoted cells with doubled quotes). */
function splitCsvLine(line) {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') { q = false; } else { cur += ch; }
        } else if (ch === '"') { q = true; } else if (ch === ',') { out.push(cur); cur = ''; } else { cur += ch; }
    }
    out.push(cur);
    return out;
}
const csvLines = (csv) => csv.split(/\r?\n/).filter((l) => l !== '');

describe('CSV cells', () => {
    test.each([['=SUM(A1)'], ['+1'], ['-1'], ['@cmd']])('text cell %p gets a leading apostrophe', (v) => {
        const cell = S().csvTextCell(v);
        expect(splitCsvLine(cell)).toEqual(["'" + v]);
    });
    test('plain text stays itself; null and undefined are empty; commas and quotes are quoted', () => {
        expect(S().csvTextCell('#T001')).toBe('#T001');
        expect(S().csvTextCell(null)).toBe('');
        expect(S().csvTextCell(undefined)).toBe('');
        expect(splitCsvLine(S().csvTextCell('a,b'))).toEqual(['a,b']);
        expect(splitCsvLine(S().csvTextCell('say "hi"'))).toEqual(['say "hi"']);
    });
    test('number cells: fixed 2 decimals, negative stays numeric (no apostrophe), empty for null or garbage', () => {
        expect(S().csvNumberCell(-4.5)).toBe('-4.50');
        expect(S().csvNumberCell(4.36)).toBe('4.36');
        expect(S().csvNumberCell('135.63')).toBe('135.63');
        expect(S().csvNumberCell(0)).toBe('0.00');
        expect(S().csvNumberCell(null)).toBe('');
        expect(S().csvNumberCell(undefined)).toBe('');
        expect(S().csvNumberCell('abc')).toBe('');
    });
});

describe('buildRollbackCsv', () => {
    test('exact header, one line per row, every column, empty cells for NULL', () => {
        const lines = csvLines(S().buildRollbackCsv(RB_ROWS()));
        expect(lines[0]).toBe(ROLLBACK_HEADER);
        expect(lines).toHaveLength(4);
        const r1 = splitCsvLine(lines[1]);
        expect(r1).toEqual([U(1), '#T001', 'web', '4.36', '', '135.63', '0.00', '', '61.20']);
        const r2 = splitCsvLine(lines[2]);
        expect(r2).toEqual([U(2), '#T002', 'shopify_draft_order', '0.00', 'estimated', '', '28.60', '2.31', '-4.50']);
    });
    test('a formula-looking order id is apostrophe-guarded; a negative number is not', () => {
        const lines = csvLines(S().buildRollbackCsv(RB_ROWS()));
        const r3 = splitCsvLine(lines[3]);
        expect(r3[1]).toBe('\'=HYPERLINK("x")');
        expect(r3[3]).toBe('');
        expect(r3[7]).toBe('0.00');
        expect(splitCsvLine(lines[2])[8]).toBe('-4.50');
    });
});

describe('buildRollbackSql', () => {
    const UPDATE_RE = /UPDATE\s+(?:public\.)?sales_ledger\s+SET\s+([\s\S]+?)\s+WHERE\s+id\s*=\s*'([0-9a-f-]{36})'\s*;/gi;
    function parseSql(sql) {
        const out = [];
        let m;
        UPDATE_RE.lastIndex = 0;
        while ((m = UPDATE_RE.exec(sql)) !== null) {
            const sets = {};
            m[1].split(',').forEach((part) => {
                const mm = part.trim().match(/^(\w+)\s*=\s*(NULL|-?\d+\.\d{2}|'[a-z_]+')$/);
                if (!mm) throw new Error('unparseable SET part: ' + part);
                const raw = mm[2];
                sets[mm[1]] = raw === 'NULL' ? null : (raw[0] === "'" ? raw.slice(1, -1) : Number(raw));
            });
            out.push({ id: m[2], sets });
        }
        return out;
    }

    test('one transaction: starts with BEGIN; and ends with COMMIT;', () => {
        const sql = S().buildRollbackSql(RB_ROWS()).trim();
        expect(sql.startsWith('BEGIN;')).toBe(true);
        expect(sql.endsWith('COMMIT;')).toBe(true);
        expect((sql.match(/\bBEGIN;/g) || []).length).toBe(1);
        expect((sql.match(/\bCOMMIT;/g) || []).length).toBe(1);
    });

    test('one UPDATE per row restoring exactly the four columns, NULL where the old value was NULL', () => {
        const sql = S().buildRollbackSql(RB_ROWS());
        expect((sql.match(/\bUPDATE\b/gi) || []).length).toBe(3);
        const parsed = parseSql(sql);
        expect(parsed).toHaveLength(3);
        parsed.forEach((p) => expect(Object.keys(p.sets).sort()).toEqual(['actual_payout', 'fee_source', 'refunded_tax', 'transaction_fees']));
        expect(sql).not.toMatch(/net_profit|refunded_amount|cogs_at_sale|DELETE|INSERT|DROP|TRUNCATE/i);
        const byId = new Map(parsed.map((p) => [p.id, p.sets]));
        expect(byId.get(U(1)).fee_source).toBeNull();
        expect(byId.get(U(1)).refunded_tax).toBeNull();
        expect(byId.get(U(2)).actual_payout).toBeNull();
        expect(byId.get(U(3)).transaction_fees).toBeNull();
    });

    test('round trip: parsing the SQL back restores the original values', () => {
        const rows = RB_ROWS();
        const parsed = parseSql(S().buildRollbackSql(rows));
        rows.forEach((r) => {
            const p = parsed.find((x) => x.id === r.id);
            expect(p).toBeDefined();
            expect(cents(p.sets.transaction_fees)).toBe(cents(r.transaction_fees));
            expect(cents(p.sets.actual_payout)).toBe(cents(r.actual_payout));
            expect(cents(p.sets.refunded_tax)).toBe(cents(r.refunded_tax));
            expect(p.sets.fee_source).toBe(r.fee_source);
        });
    });

    test('a row id that is not a UUID makes the builder throw (no SQL emitted), with a message that does not echo the id', () => {
        const bad = RB_ROWS();
        bad[1].id = "x'; DROP TABLE sales_ledger; --";
        const { buildRollbackSql } = S(); // outside the try: a missing module must fail, not count as a throw
        expect(typeof buildRollbackSql).toBe('function');
        let out;
        let err = null;
        try { out = buildRollbackSql(bad); } catch (e) { err = e; }
        expect(err).not.toBeNull();
        expect(out).toBeUndefined();
        expect(String(err && err.message)).not.toContain('DROP TABLE');
        expect(() => buildRollbackSql([row({ id: 42 })])).toThrow();
    });

    test('a fee_source outside the known set makes the builder throw', () => {
        const bad = RB_ROWS();
        bad[0].fee_source = "estimated'); DROP TABLE x; --";
        const { buildRollbackSql } = S();
        expect(typeof buildRollbackSql).toBe('function');
        expect(() => buildRollbackSql(bad)).toThrow();
        ['estimated', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report', null].forEach((fs0) => {
            const ok = RB_ROWS();
            ok[0].fee_source = fs0;
            expect(() => buildRollbackSql(ok)).not.toThrow();
        });
    });
});

describe('buildPreviewCsv', () => {
    test('a header line plus one line per order; text cells are formula-guarded', () => {
        const plan = [
            S().planOrder([row({ id: U(1), total: 139.99 })], factsFor(KNOWN_139())),
            S().planOrder([row({ id: U(2), order_id: '=CMD()', total: 10 })], factsFor(UNKNOWN_EMPTY()))
        ];
        const csv = S().buildPreviewCsv(plan);
        const lines = csvLines(csv);
        expect(lines).toHaveLength(3);
        expect(lines[0].split(',').length).toBeGreaterThan(5);
        expect(csv).toContain('#T001');
        expect(csv).toContain("'=CMD()");
        expect(csv).not.toMatch(/(^|,)=CMD/m);
    });
});

// =============================================================================================
// 15. applyPlan (fake client)
// =============================================================================================
function fakeClient(responder) {
    const calls = [];
    return {
        calls,
        from(table) {
            const rec = { table, chain: [] };
            calls.push(rec);
            const b = {};
            ['update', 'eq', 'is', 'select', 'delete', 'insert', 'upsert', 'match', 'neq', 'in', 'or', 'filter', 'gt', 'order', 'limit'].forEach((m) => {
                b[m] = (...args) => { rec.chain.push([m, ...args]); return b; };
            });
            b.then = (res, rej) => Promise.resolve().then(() => (responder ? responder(rec) : defaultResponse(rec))).then(res, rej);
            return b;
        }
    };
}
function defaultResponse(rec) {
    const eq = rec.chain.find((c) => c[0] === 'eq' && c[1] === 'id');
    return { data: eq ? [{ id: eq[2] }] : [], error: null };
}
const W_FEE = (id, src) => ({ id, source: src || 'web', payload: { transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63 }, guards: ['fee_source'] });
const W_TAX = (id, src) => ({ id, source: src || 'web', payload: { refunded_tax: 2.31 }, guards: ['refunded_tax'] });
const W_BOTH = (id) => ({ id, source: 'web', payload: { transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63, refunded_tax: 2.31 }, guards: ['fee_source', 'refunded_tax'] });
const ORDER = (...writes) => ({ orderId: '#T001', shopifyId: '5001', via: 'linked', state: 'known', reasons: [], flags: [], writes });

describe('applyPlan', () => {
    test('each update is keyed by id with the IS NULL guards and selects id back', async () => {
        const client = fakeClient();
        const res = await S().applyPlan(client, [ORDER(W_FEE(U(1)), W_TAX(U(2))), ORDER(W_BOTH(U(3)))], () => {});
        expect(res).toEqual({ updated: 3, changedSinceReview: [], failed: [] });
        expect(client.calls).toHaveLength(3);
        client.calls.forEach((c) => expect(c.table).toBe('sales_ledger'));
        const byId = (id) => client.calls.find((c) => c.chain.some((x) => x[0] === 'eq' && x[1] === 'id' && x[2] === id));
        const c1 = byId(U(1));
        expect(c1.chain[0]).toEqual(['update', { transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63 }]);
        expect(c1.chain).toContainEqual(['is', 'fee_source', null]);
        expect(c1.chain).not.toContainEqual(['is', 'refunded_tax', null]);
        expect(c1.chain).toContainEqual(['select', 'id']);
        const c2 = byId(U(2));
        expect(c2.chain[0]).toEqual(['update', { refunded_tax: 2.31 }]);
        expect(c2.chain).toContainEqual(['is', 'refunded_tax', null]);
        const c3 = byId(U(3));
        expect(c3.chain).toContainEqual(['is', 'fee_source', null]);
        expect(c3.chain).toContainEqual(['is', 'refunded_tax', null]);
    });

    test('a zero-row result is changed-since-review, not updated; an error is failed and the run continues', async () => {
        const client = fakeClient((rec) => {
            const id = rec.chain.find((c) => c[0] === 'eq')[2];
            if (id === U(1)) return { data: [], error: null };
            if (id === U(2)) return { data: null, error: { code: '42501', message: 'synthetic failure' } };
            return { data: [{ id }], error: null };
        });
        const res = await S().applyPlan(client, [ORDER(W_FEE(U(1)), W_FEE(U(2)), W_FEE(U(3)))]);
        expect(res.updated).toBe(1);
        expect(res.changedSinceReview).toEqual([U(1)]);
        expect(res.failed).toEqual([U(2)]);
        expect(client.calls).toHaveLength(3);
    });

    test('a null data result with no error also counts as changed-since-review', async () => {
        const client = fakeClient(() => ({ data: null, error: null }));
        const res = await S().applyPlan(client, [ORDER(W_FEE(U(1)))]);
        expect(res).toEqual({ updated: 0, changedSinceReview: [U(1)], failed: [] });
    });

    const refuse = async (orders) => {
        const { applyPlan } = S(); // outside the try: a missing module must fail, not count as a refusal
        expect(typeof applyPlan).toBe('function');
        const client = fakeClient();
        let err = null;
        try { await applyPlan(client, orders); } catch (e) { err = e; }
        expect(err).not.toBeNull();
        expect(client.calls).toHaveLength(0); // refused BEFORE any call
    };

    test.each([['ebay'], ['etsy'], ['tiktok'], ['ebay-us'], ['3890849'], ['manual'], [undefined]])(
        'write fence: a write for a %p row is refused before any call (even beside good writes)', async (src) => {
            const bad = W_FEE(U(9));
            bad.source = src;
            await refuse([ORDER(W_FEE(U(1)), bad)]);
        });

    test.each([['net_profit'], ['cogs_at_sale'], ['refunded_amount'], ['tracking_number'], ['Source']])(
        'write fence: a column outside the four (%p) is refused before any call', async (col) => {
            const bad = W_FEE(U(2));
            bad.payload[col] = 1;
            await refuse([ORDER(W_TAX(U(1)), bad)]);
        });

    test.each([['estimated'], ['shopify_balance_tx'], ['channel_report'], ['SHOPIFY_ORDER_TX'], [null], ['']])(
        'write fence: fee_source %p (anything but the literal) is refused before any call', async (val) => {
            const bad = W_FEE(U(1));
            bad.payload.fee_source = val;
            await refuse([ORDER(bad)]);
        });

    test('write fence: a missing IS NULL guard for a written column is refused before any call', async () => {
        const noFeeGuard = W_FEE(U(1)); noFeeGuard.guards = [];
        await refuse([ORDER(noFeeGuard)]);
        const noTaxGuard = W_BOTH(U(1)); noTaxGuard.guards = ['fee_source'];
        await refuse([ORDER(noTaxGuard)]);
    });

    test('write fence: an empty payload or a non-UUID id is refused before any call', async () => {
        await refuse([ORDER({ id: U(1), source: 'web', payload: {}, guards: [] })]);
        await refuse([ORDER(W_FEE("x' or 1=1"))]);
    });

    test('apply never calls delete, insert or upsert, and writes only sales_ledger', async () => {
        const client = fakeClient();
        await S().applyPlan(client, [ORDER(W_FEE(U(1)), W_TAX(U(2)))]);
        client.calls.forEach((c) => {
            expect(c.table).toBe('sales_ledger');
            c.chain.forEach((x) => expect(['delete', 'insert', 'upsert']).not.toContain(x[0]));
        });
    });

    test('end to end: planOrder output goes through applyPlan unchanged', async () => {
        const rows = [row({ id: U(1), total: 139.99, refunded_amount: 30, refunded_tax: null }), row({ id: U(2), total: 0, refunded_amount: 30, refunded_tax: null })];
        const plan = [S().planOrder(rows, factsFor(KNOWN_139(), [withRefundTx(lineRefund('2.31'), '30.00')]))];
        const client = fakeClient();
        const res = await S().applyPlan(client, plan);
        expect(res).toEqual({ updated: 2, changedSinceReview: [], failed: [] });
        const updates = client.calls.map((c) => c.chain[0]);
        expect(updates).toContainEqual(['update', { transaction_fees: 4.36, fee_source: REAL, actual_payout: 135.63, refunded_tax: 2.31 }]);
        expect(updates).toContainEqual(['update', { refunded_tax: 2.31 }]);
    });
});

// =============================================================================================
// 16. Fixed messages, retry, paging
// =============================================================================================
describe('safeMessage (fixed sentences only)', () => {
    test('takes only a kind and a status', () => {
        expect(S().safeMessage.length).toBe(2);
    });
    test('fixed, distinct sentences for token, orders, transactions and database failures', () => {
        const kinds = ['token', 'orders', 'transactions', 'database'];
        const msgs = kinds.map((k) => S().safeMessage(k, 500));
        msgs.forEach((m) => { expect(typeof m).toBe('string'); expect(m.length).toBeGreaterThan(10); });
        expect(new Set(msgs.map((m) => m.replace(/500/g, ''))).size).toBe(4);
        expect(S().safeMessage('token', 401)).toContain('401');
        expect(S().safeMessage('database', '42501')).toContain('42501');
    });
    test('a status that is not a plain code is never echoed', () => {
        const m1 = S().safeMessage('orders', '<b>{"errors":"secret body"}</b>');
        expect(m1).not.toContain('<b>');
        expect(m1).not.toContain('secret body');
        const m2 = S().safeMessage('transactions', { body: 'raw response body' });
        expect(m2).not.toContain('raw response body');
        expect(typeof S().safeMessage('something-else', 500)).toBe('string');
    });
});

describe('parseNextLink and retryDelayMs', () => {
    const NEXT = 'https://example-store.myshopify.com/admin/api/2026-01/orders.json?limit=250&page_info=abc123';
    const PREV = 'https://example-store.myshopify.com/admin/api/2026-01/orders.json?limit=250&page_info=zzz999';

    test('parseNextLink returns the rel="next" URL, or null', () => {
        expect(S().parseNextLink(`<${NEXT}>; rel="next"`)).toBe(NEXT);
        expect(S().parseNextLink(`<${PREV}>; rel="previous", <${NEXT}>; rel="next"`)).toBe(NEXT);
        expect(S().parseNextLink(`<${PREV}>; rel="previous"`)).toBeNull();
        expect(S().parseNextLink('')).toBeNull();
        expect(S().parseNextLink(null)).toBeNull();
        expect(S().parseNextLink(undefined)).toBeNull();
    });

    test('retryDelayMs honours Retry-After (seconds), caps it at 10000 ms, and stops after the third attempt', () => {
        expect(S().retryDelayMs(429, '2', 1)).toBe(2000);
        expect(S().retryDelayMs(429, '120', 1)).toBe(10000);
        expect(S().retryDelayMs(429, '2', 2)).toBe(2000);
        expect(S().retryDelayMs(429, '2', 3)).toBeNull();
        expect(S().retryDelayMs(503, null, 3)).toBeNull();
    });

    test('retryDelayMs backs off on 429 / 5xx without a header; never retries other statuses', () => {
        const d1 = S().retryDelayMs(503, null, 1);
        const d2 = S().retryDelayMs(500, undefined, 2);
        const d3 = S().retryDelayMs(429, 'abc', 1);
        [d1, d2, d3].forEach((d) => { expect(typeof d).toBe('number'); expect(d).toBeGreaterThan(0); expect(d).toBeLessThanOrEqual(10000); });
        [200, 400, 401, 403, 404, 422].forEach((s) => expect(S().retryDelayMs(s, '1', 1)).toBeNull());
    });
});

// =============================================================================================
// 17. Static guards on the script source and .env.example
// =============================================================================================
describe('static guards on the script source', () => {
    test('no var declarations', () => {
        expect(SCRIPT_SRC).not.toMatch(/(^|[;{}(\s])var\s+[A-Za-z_$][\w$]*\s*[=;,]/m);
    });

    test("the literal 'shopify_order_tx' appears and no other fee_source literal is ever assigned", () => {
        expect(SCRIPT_SRC).toContain("'shopify_order_tx'");
        const assigned = [...SCRIPT_SRC.matchAll(/fee_source['"]?\s*[:=]\s*['"`]([^'"`]*)['"`]/g)].map((m) => m[1]);
        assigned.forEach((v) => expect(v).toBe('shopify_order_tx'));
    });

    test('no operational or personal-data write keys remain (customer, hashes, tracking, carrier, tags)', () => {
        expect(SCRIPT_SRC).not.toMatch(/['"]?\b(customer|email_hash|phone_hash|shipping_name_hash|shipping_address_hash|tracking_number|carrier_name|tags)['"]?\s*:/);
        expect(SCRIPT_SRC).not.toMatch(/\bhashPII\b/);
    });

    test('the ledger read is limited to the two Shopify sources; the only table is sales_ledger and there is one update call', () => {
        expect(SCRIPT_SRC).toContain(".in('Source', SHOPIFY_SOURCES)");
        expect(SCRIPT_SRC).not.toMatch(/\.neq\(\s*['"]Source['"]/);
        const froms = [...SCRIPT_SRC.matchAll(/\.from\(\s*([^)]*?)\s*\)/g)].map((m) => m[1]);
        expect(froms.length).toBeGreaterThan(0);
        froms.forEach((t) => expect(t).toBe("'sales_ledger'"));
        expect((SCRIPT_SRC.match(/\.from\(\s*'sales_ledger'\s*\)\s*\.update\(/g) || []).length).toBe(1);
        expect(SCRIPT_SRC).not.toMatch(/\.(delete|insert|upsert|rpc)\(/);
    });

    test('no hard-coded API version other than the default constant; the dead 2024-01 pin is gone', () => {
        const versions = [...SCRIPT_SRC.matchAll(/['"`](\d{4}-\d{2})['"`]/g)].map((m) => m[1]);
        expect(versions).toEqual(['2026-01']);
        expect(SCRIPT_SRC).not.toContain('2024-01');
    });

    test('no console call prints a caught error object, a response body, a stringified value, a token or env', () => {
        const catchNames = [...new Set([...SCRIPT_SRC.matchAll(/catch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g)].map((m) => m[1]))];
        const consoleArgs = [...SCRIPT_SRC.matchAll(/console\.(?:error|log|warn|info)\(([\s\S]*?)\);/g)].map((m) => m[1]);
        expect(consoleArgs.length).toBeGreaterThan(0);
        consoleArgs.forEach((args) => {
            catchNames.forEach((n) => {
                // A leak = the caught object printed as a value (end of an argument, concatenated or
                // interpolated) or its message / stack / body; reading only .code or .status is allowed.
                const bare = new RegExp(`(^|[^\\w$.'"])${n.replace('$', '\\$')}\\s*(?:$|[),+}]|\\.\\s*(?:message|stack|body|response|details|hint|cause)\\b)`);
                expect({ args, leaksCaught: bare.test(args) }).toEqual({ args, leaksCaught: false });
            });
            expect({ args, bad: /JSON\.stringify\(|\.text\(\)|\.json\(\)|process\.env|\b(SUPABASE_KEY|SHOPIFY_CLIENT_SECRET|SHOPIFY_TOKEN|accessToken|access_token)\b/.test(args) })
                .toEqual({ args, bad: false });
        });
    });

    test('no JSON.stringify of a response, body or error anywhere', () => {
        expect(SCRIPT_SRC).not.toMatch(/JSON\.stringify\(\s*(?:res|resp|response|body|json|err|error|e)\s*[),]/);
    });
});

describe('.env.example names (placeholders only)', () => {
    const NAMES = ['SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_DOMAIN', 'SHOPIFY_API_VERSION'];
    test.each(NAMES)('%s is present with a placeholder value', (name) => {
        const m = ENV_EXAMPLE.match(new RegExp(`^${name}=(.*)$`, 'm'));
        expect(m).not.toBeNull();
        const value = (m ? m[1] : '').trim();
        expect(value).toMatch(/^(your[_-][\w.-]*|\d{4}-(01|04|07|10))$/);
    });
    test('SHOPIFY_API_VERSION example is the default 2026-01', () => {
        expect(ENV_EXAMPLE).toMatch(/^SHOPIFY_API_VERSION=2026-01\s*$/m);
    });
});
