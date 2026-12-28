/**
 * feat/profit-forensicz-phase-3 Batch 1 - shopify-webhook ORDER HEADER DECISION block and handler wiring.
 *
 * The webhook is Deno TypeScript and cannot be imported by Jest, so this test reads the REAL source,
 * extracts the block between the ORDER HEADER DECISION sentinels, strips its (deliberately few) type
 * annotations and evaluates it (same loader pattern as tests/webhook-refunded-amount.test.js).
 * The handler lines are not executed here; they are pinned as source text at the end of this file.
 *
 * What it guards: one public.sales_orders header row per order that mirrors what the order's ledger
 * lines carry (so the header equals the lines), and a header write that can never fail the order.
 * Plan: docs/plans/feat-profit-forensicz-phase-3-pass1.md, Step 1b and Step 4. All fixtures are synthetic.
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'shopify-webhook', 'index.ts'), 'utf8');
const HBEGIN = '// --- ORDER HEADER DECISION (BEGIN) ---';
const HEND = '// --- ORDER HEADER DECISION (END) ---';
const REND = '// --- REFUNDED AMOUNT DECISION (END) ---';
const HAS_BLOCK = SRC.indexOf(HBEGIN) !== -1 && SRC.indexOf(HEND) > SRC.indexOf(HBEGIN);
const HBLOCK = HAS_BLOCK ? SRC.slice(SRC.indexOf(HBEGIN), SRC.indexOf(HEND) + HEND.length) : '';
/** The request handler only (everything from serve( onwards), as tests/edge-function-security.test.js slices it. */
const HANDLER = SRC.slice(Math.max(0, SRC.indexOf('serve(async')));

/** Every column of public.sales_orders (plan § Database Changes). The webhook never sends id or created_at. */
const TABLE_COLUMNS = [
    'id', 'order_id', 'sale_date', 'source', 'shipping_collected', 'tax_collected', 'order_total',
    'outstanding_balance', 'refunded_amount', 'refunded_tax', 'ship_province', 'ship_country',
    'written_by', 'created_at', 'updated_at'
];
const PAYLOAD_KEYS = [
    'order_id', 'sale_date', 'source', 'shipping_collected', 'tax_collected', 'order_total',
    'outstanding_balance', 'refunded_amount', 'ship_province', 'ship_country', 'written_by', 'updated_at'
];
const MONEY_KEYS = ['shipping_collected', 'tax_collected', 'order_total', 'outstanding_balance', 'refunded_amount'];

/** Only `: string` / `: number` / `: any` annotations (each optionally `[]`) are allowed in the block. */
function stripTypes(block) {
    return block.replace(/(\w)\s*:\s*(?:string|number|any)(\[\])?(?=\s*[)=,])/g, '$1');
}
function loadHeader() {
    if (!HAS_BLOCK) throw new Error('ORDER HEADER DECISION block not found in shopify-webhook/index.ts');
    return new Function(`${stripTypes(HBLOCK)}\nreturn { buildOrderHeaderPayload };`)();
}
const count = (s, re) => (s.match(re) || []).length;

/** A synthetic order with one active line (the handler's in-scope values). */
const baseInput = (over) => Object.assign({
    orderId: '#9001',
    saleDate: '2026-12-01',
    source: 'web',
    shipping: 6.72,
    tax: 1.5,
    orderTotal: 31.22,
    outstandingBalance: 0,
    refundedAmount: 0,
    refundedTax: null,
    hasActiveLine: true,
    shipProvince: 'Ohio',
    shipCountry: 'United States'
}, over || {});

// ---------------------------------------------------------------------------------------------
// Sentinel block
// ---------------------------------------------------------------------------------------------
describe('ORDER HEADER DECISION sentinel block', () => {
    test('exists once, BEGIN before END, after the REFUNDED AMOUNT DECISION block and before serve(async', () => {
        expect(SRC.split(HBEGIN)).toHaveLength(2);
        expect(SRC.split(HEND)).toHaveLength(2);
        expect(SRC.indexOf(HBEGIN)).toBeLessThan(SRC.indexOf(HEND));
        expect(SRC.indexOf(REND)).toBeGreaterThan(-1);
        expect(SRC.indexOf(REND)).toBeLessThan(SRC.indexOf(HBEGIN));
        expect(SRC.indexOf(HEND)).toBeLessThan(SRC.indexOf('serve(async'));
    });

    test('is self-contained: no import, Deno., supabase., await, database write or network call', () => {
        expect(HAS_BLOCK).toBe(true);
        expect(HBLOCK).not.toMatch(/\bimport\b/);
        expect(HBLOCK).not.toMatch(/Deno\./);
        expect(HBLOCK).not.toMatch(/supabase\./);
        expect(HBLOCK).not.toMatch(/\bawait\b|\basync\s*(?:function\b|\()/);
        expect(HBLOCK).not.toMatch(/\.insert\(|\.update\(|\.upsert\(|\.delete\(/);
        expect(HBLOCK).not.toMatch(/\bfetch\(/);
        expect(HBLOCK).not.toMatch(/\.action/);
    });

    test('uses only the allowed annotations: the stripped block compiles as plain JavaScript', () => {
        expect(HAS_BLOCK).toBe(true);
        expect(() => new Function(stripTypes(HBLOCK))).not.toThrow();
        expect(HBLOCK).not.toMatch(/function\s+\w+\s*\([^)]*\)\s*:/);
        expect(HBLOCK).not.toMatch(/\b(Record|Array|Promise|Map|Set)\s*</);
        expect(HBLOCK).not.toMatch(/\bas\s+(any|string|number|unknown)\b/);
        expect(HBLOCK).not.toMatch(/\binterface\s+\w+|\btype\s+\w+\s*=/);
        expect(HBLOCK).not.toMatch(/:\s*boolean\b/);
    });

    test('buildOrderHeaderPayload is defined exactly once in the webhook source', () => {
        expect(count(SRC, /function buildOrderHeaderPayload\(/g)).toBe(1);
    });

    test('states why an order with no active line gets zeros', () => {
        expect(HBLOCK).toMatch(/mirrors the lines; Batch 2 compares header and lines/);
    });
});

// ---------------------------------------------------------------------------------------------
// buildOrderHeaderPayload (loaded from the REAL source)
// ---------------------------------------------------------------------------------------------
describe('buildOrderHeaderPayload', () => {
    let H;
    beforeAll(() => { H = loadHeader(); });

    test('an order with an active line takes shipping, tax, order total and balance from the order', () => {
        const p = H.buildOrderHeaderPayload(baseInput({ outstandingBalance: 4.1 }));
        expect(p.order_id).toBe('#9001');
        expect(p.sale_date).toBe('2026-12-01');
        expect(p.source).toBe('web');
        expect(p.shipping_collected).toBe(6.72);
        expect(p.tax_collected).toBe(1.5);
        expect(p.order_total).toBe(31.22);
        expect(p.outstanding_balance).toBe(4.1);
        expect(p.refunded_amount).toBe(0);
        expect(p.ship_province).toBe('Ohio');
        expect(p.ship_country).toBe('United States');
    });

    test('an order with no active line gets zeros for those four (mirrors the lines)', () => {
        const p = H.buildOrderHeaderPayload(baseInput({ hasActiveLine: false, outstandingBalance: 4.1, refundedAmount: 31.22 }));
        expect(p.shipping_collected).toBe(0);
        expect(p.tax_collected).toBe(0);
        expect(p.order_total).toBe(0);
        expect(p.outstanding_balance).toBe(0);
        // The refund stays: every returned line carries it.
        expect(p.refunded_amount).toBe(31.22);
        expect(p.order_id).toBe('#9001');
    });

    test('a missing hasActiveLine flag counts as no active line', () => {
        const p = H.buildOrderHeaderPayload(baseInput({ hasActiveLine: undefined }));
        expect(p.shipping_collected).toBe(0);
        expect(p.order_total).toBe(0);
    });

    test('refunded_amount is the order total refund, in whole cents (float sums settle to the cent)', () => {
        expect(H.buildOrderHeaderPayload(baseInput({ refundedAmount: 11.97 })).refunded_amount).toBe(11.97);
        expect(H.buildOrderHeaderPayload(baseInput({ refundedAmount: 0 + 5.00 + 6.97 })).refunded_amount).toBe(11.97);
        expect(H.buildOrderHeaderPayload(baseInput({ refundedAmount: '11.97' })).refunded_amount).toBe(11.97);
    });

    test.each([[null], [undefined], [NaN], ['abc'], [-1], [Infinity]])('unknown refunded tax %p leaves the refunded_tax key out', (v) => {
        const p = H.buildOrderHeaderPayload(baseInput({ refundedAmount: 11.97, refundedTax: v }));
        expect(Object.prototype.hasOwnProperty.call(p, 'refunded_tax')).toBe(false);
    });

    test('known refunded tax is included when the order has a refund (0 included too)', () => {
        expect(H.buildOrderHeaderPayload(baseInput({ refundedAmount: 11.97, refundedTax: 0.94 })).refunded_tax).toBe(0.94);
        const zero = H.buildOrderHeaderPayload(baseInput({ refundedAmount: 11.97, refundedTax: 0 }));
        expect(Object.prototype.hasOwnProperty.call(zero, 'refunded_tax')).toBe(true);
        expect(zero.refunded_tax).toBe(0);
    });

    test('known refunded tax with no refund is left out (the lines store it only on refund-carrying rows)', () => {
        const p = H.buildOrderHeaderPayload(baseInput({ refundedAmount: 0, refundedTax: 0.94 }));
        expect(Object.prototype.hasOwnProperty.call(p, 'refunded_tax')).toBe(false);
    });

    test('text fields are cut to 64 characters', () => {
        const long = 'P'.repeat(100);
        const p = H.buildOrderHeaderPayload(baseInput({ shipProvince: long, shipCountry: 'C'.repeat(65), source: 'S'.repeat(200) }));
        expect(p.ship_province).toBe('P'.repeat(64));
        expect(p.ship_country).toBe('C'.repeat(64));
        expect(p.source).toBe('S'.repeat(64));
    });

    test('text is trimmed like the backfill and CSV import; empty, blank or missing text becomes null', () => {
        expect(H.buildOrderHeaderPayload(baseInput({ shipProvince: ' Ohio ' })).ship_province).toBe('Ohio');
        [null, undefined, '', '   '].forEach((v) => {
            const p = H.buildOrderHeaderPayload(baseInput({ shipProvince: v, shipCountry: v, source: v }));
            expect(p.ship_province).toBeNull();
            expect(p.ship_country).toBeNull();
            expect(p.source).toBeNull();
        });
    });

    test('sale_date must be YYYY-MM-DD, otherwise null', () => {
        expect(H.buildOrderHeaderPayload(baseInput({ saleDate: 'garbage' })).sale_date).toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ saleDate: null })).sale_date).toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ saleDate: '2026-12-01T10:00:00Z' })).sale_date).toBeNull();
    });

    test("written_by is 'webhook' and updated_at is a current ISO time string", () => {
        const before = Date.now();
        const p = H.buildOrderHeaderPayload(baseInput());
        const after = Date.now();
        expect(p.written_by).toBe('webhook');
        expect(typeof p.updated_at).toBe('string');
        expect(p.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        const t = Date.parse(p.updated_at);
        expect(t).toBeGreaterThanOrEqual(before);
        expect(t).toBeLessThanOrEqual(after);
    });

    test('no key outside the table columns; never id, created_at or a hash column', () => {
        const without = H.buildOrderHeaderPayload(baseInput());
        expect(Object.keys(without).sort()).toEqual(PAYLOAD_KEYS.slice().sort());
        const withTax = H.buildOrderHeaderPayload(baseInput({ refundedAmount: 2, refundedTax: 0.1 }));
        expect(Object.keys(withTax).sort()).toEqual(PAYLOAD_KEYS.concat(['refunded_tax']).sort());
        [without, withTax].forEach((p) => {
            Object.keys(p).forEach((k) => expect(TABLE_COLUMNS).toContain(k));
            expect(p).not.toHaveProperty('id');
            expect(p).not.toHaveProperty('created_at');
            Object.keys(p).forEach((k) => expect(k).not.toMatch(/hash/));
        });
    });

    test.each([[NaN], [Infinity], [-Infinity], [-5], ['abc'], [undefined], [null], [''], [{}]])(
        'non-finite, negative or non-numeric money %p becomes 0 (never NaN)', (v) => {
            const p = H.buildOrderHeaderPayload(baseInput({
                shipping: v, tax: v, orderTotal: v, outstandingBalance: v, refundedAmount: v
            }));
            MONEY_KEYS.forEach((k) => {
                expect(p[k]).toBe(0);
                expect(Number.isNaN(p[k])).toBe(false);
            });
        });

    test('money is whole cents, rounded half up like the engine and SQL round(x, 2)', () => {
        const p = H.buildOrderHeaderPayload(baseInput({ shipping: 6.725, tax: 1.005, orderTotal: 0.1 + 0.2, outstandingBalance: '4.10' }));
        expect(p.shipping_collected).toBe(6.73);
        expect(p.tax_collected).toBe(1.01);
        expect(p.order_total).toBe(0.3);
        expect(p.outstanding_balance).toBe(4.1);
        MONEY_KEYS.forEach((k) => expect(p[k]).toBe(Math.round(p[k] * 100) / 100));
    });

    test('money above the table limit (10,000,000.00) gives no header at all', () => {
        expect(H.buildOrderHeaderPayload(baseInput({ orderTotal: 10000000 }))).not.toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ orderTotal: 10000000.01 }))).toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ refundedAmount: 2, refundedTax: 10000000.01 }))).toBeNull();
    });

    test('an order id that is empty or longer than 64 characters gives no header (it is never cut)', () => {
        expect(H.buildOrderHeaderPayload(baseInput({ orderId: '' }))).toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ orderId: null }))).toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ orderId: 'O'.repeat(65) }))).toBeNull();
        expect(H.buildOrderHeaderPayload(baseInput({ orderId: 'O'.repeat(64) })).order_id).toBe('O'.repeat(64));
        expect(H.buildOrderHeaderPayload(baseInput({ orderId: 12345 })).order_id).toBe('12345');
    });

    test.each([[null], [undefined], ['text'], [42]])('input %p gives null', (v) => {
        expect(H.buildOrderHeaderPayload(v)).toBeNull();
    });

    test('does not change its input', () => {
        const input = baseInput({ refundedAmount: 11.97, refundedTax: 0.94 });
        const copy = JSON.parse(JSON.stringify(input));
        H.buildOrderHeaderPayload(input);
        expect(input).toEqual(copy);
    });
});

// ---------------------------------------------------------------------------------------------
// Handler wiring pins (source text; the handler runs on Deno and is not executed by Jest)
// ---------------------------------------------------------------------------------------------
describe('handler wiring (header write after the ledger writes)', () => {
    const ALIAS_AWAIT = 'await Promise.all(aliasUpsertPromises)';
    const PROCESSED = "from('shopify_webhook_logs').update({ status: 'processed' })";
    // The order path is the last one in the handler (the products path earlier has its own alias await).
    const aliasAt = HANDLER.lastIndexOf(ALIAS_AWAIT);
    const processedAt = HANDLER.lastIndexOf(PROCESSED);
    const SECTION = (aliasAt > -1 && processedAt > aliasAt) ? HANDLER.slice(aliasAt, processedAt) : '';

    test('the handler builds the header once and upserts it once, on order_id', () => {
        expect(count(HANDLER, /buildOrderHeaderPayload\(/g)).toBe(1);
        expect(count(SRC, /from\('sales_orders'\)\.upsert\(/g)).toBe(1);
        expect(SRC).toMatch(/from\('sales_orders'\)\.upsert\(headerPayload, \{ onConflict: 'order_id' \}\)/);
    });

    test('the header write sits after every ledger write and the alias upserts, before the processed log update', () => {
        expect(aliasAt).toBeGreaterThan(-1);
        expect(processedAt).toBeGreaterThan(aliasAt);
        const upsertAt = HANDLER.indexOf("from('sales_orders').upsert(");
        expect(upsertAt).toBeGreaterThan(aliasAt);
        expect(upsertAt).toBeLessThan(processedAt);
        expect(upsertAt).toBeGreaterThan(HANDLER.lastIndexOf("from('sales_ledger').insert("));
        expect(upsertAt).toBeGreaterThan(HANDLER.lastIndexOf("from('sales_ledger')"));
        expect(SECTION).toContain("from('sales_orders').upsert(");
    });

    test('a failed header write removes that order header (best effort) and is logged with a reference code', () => {
        expect(SECTION).toMatch(/from\('sales_orders'\)\.delete\(\)\.eq\('order_id', orderIdStr\)/);
        expect(count(SRC, /from\('sales_orders'\)\.delete\(/g)).toBe(1);
        expect(SECTION).toMatch(/const headerRef = buildErrorRef\(\);/);
        expect(SECTION).toMatch(/console\.error\(`\[shopify-webhook\] \$\{headerRef\}/);
        expect(SECTION).toMatch(/\btry\s*\{/);
        expect(SECTION).toMatch(/\bcatch\s*\(/);
    });

    test('the header section never answers, never fails the log and never logs the payload or error text', () => {
        expect(SECTION.length).toBeGreaterThan(0);
        expect(SECTION).not.toMatch(/\breturn\b/);
        expect(SECTION).not.toMatch(/new Response\(/);
        expect(SECTION).not.toMatch(/status: 'failed'/);
        expect(SECTION).not.toMatch(/\bthrow\b/);
        const logs = SECTION.match(/console\.(?:error|warn|log)\([^;]*;/g) || [];
        logs.forEach((line) => {
            expect(line).not.toMatch(/headerPayload|\.message\b|\.details\b|\.hint\b/);
        });
    });

    test('the header section writes only sales_orders', () => {
        const tables = (SECTION.match(/from\('([a-z_]+)'\)/g) || []).map((m) => m.slice(6, -2));
        expect(tables.length).toBeGreaterThan(0);
        tables.forEach((t) => expect(t).toBe('sales_orders'));
    });

    test('the header inputs come from the ledger rows of this delivery (active line, refund) and the order', () => {
        expect(SECTION).toContain('const headerHasActiveLine = ledgerRows.some((r: any) => r.isFirstRow);');
        expect(SECTION).toMatch(/headerRefundedAmount = ledgerRows\.reduce\(/);
        expect(SECTION).toMatch(/refundedTax: orderRefundedTax,/);
        expect(SECTION).toMatch(/orderId: orderIdStr,/);
        expect(SECTION).toMatch(/source: order\.source_name \|\| 'API Event',/);
    });

    test('the ledger insert literal still matches the handler (header is purely additive)', () => {
        // The ledger payload keys are pinned in tests/webhook-label-tags.test.js; here: no ledger key
        // carries a header column name, so nothing header-only leaked into the ledger rows.
        const start = SRC.indexOf('ledgerRows.push({');
        expect(start).toBeGreaterThan(-1);
        const literal = SRC.slice(start, SRC.indexOf('});', start));
        ['shipping_collected', 'tax_collected', 'order_total', 'outstanding_balance', 'ship_province', 'ship_country', 'written_by']
            .forEach((k) => expect(literal).not.toContain(`${k}:`));
    });
});
