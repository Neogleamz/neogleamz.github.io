/**
 * feat/label-cost-source Batch 1 - shopify-webhook "Label:" / "Cost:" tag parser.
 *
 * The webhook is Deno TypeScript and cannot be imported by Jest, so this test reads the REAL source,
 * extracts the block between the LABEL TAG PARSER sentinels, strips its (deliberately few) type
 * annotations and evaluates it. Editing the parser in index.ts is what this test guards.
 * Plan: docs/plans/feat-label-cost-source-1.md section 6.
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'shopify-webhook', 'index.ts'), 'utf8');
const BEGIN = '// --- LABEL TAG PARSER (BEGIN) ---';
const END = '// --- LABEL TAG PARSER (END) ---';
const BLOCK = SRC.slice(SRC.indexOf(BEGIN), SRC.indexOf(END) + END.length);

/** Only `: string` and `: string[]` annotations are allowed inside the block (kept strippable on purpose). */
function loadParser() {
    const js = BLOCK.replace(/(\w)\s*:\s*string(\[\])?(?=\s*[)=,])/g, '$1');
    return new Function(`${js}\nreturn { parseLabelTagCents, LABEL_TAG_MAX_CENTS };`)();
}

let P;
let warn;
beforeAll(() => { P = loadParser(); });
beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { warn.mockRestore(); });

describe('sentinel block', () => {
    test('exists once, is self-contained, and the handler uses it', () => {
        expect(SRC.split(BEGIN)).toHaveLength(2);
        expect(SRC.split(END)).toHaveLength(2);
        expect(SRC.indexOf(BEGIN)).toBeLessThan(SRC.indexOf(END));
        expect(BLOCK).not.toMatch(/\bimport\b|Deno\.|supabase\.|parseFloat\(/);
        expect(SRC).toMatch(/const labelTag = parseLabelTagCents\(tagsStr\);/);
        expect(SRC).toMatch(/const tagShippingCost = labelTag\.cents \/ 100;/);
        // The old first-match-only float parser is gone.
        expect(SRC).not.toMatch(/Label:\\s\*\\\$\?\(\\d\+/);
        expect(P.LABEL_TAG_MAX_CENTS).toBe(50000);
    });
});

describe('parseLabelTagCents', () => {
    test.each([
        ['Label: 4.55', 455],
        ['label:$5.00', 500],
        ['Label: 4.5', 450],
        ['Cost: 6', 600],
        ['LABEL: $ 7.25 USD', 725],
        ['Label: 4.55, Cost: 1.20', 575],
        ['VIP, Label: 0.10, Cost: 0.20, Type: Warranty', 30],
        ['Label: 3.33, Label: 3.34', 667],
        ['  Label:9.99  ,wholesale', 999]
    ])('%p -> %i cents (sum of all, exact)', (tags, cents) => {
        expect(P.parseLabelTagCents(tags)).toEqual({ cents, rejected: [] });
        expect(warn).not.toHaveBeenCalled();
    });

    test.each([
        ['Label: abc', 'not a plain dollar value'],
        ['Label: 0', 'greater than zero'],
        ['Label: 0.00', 'greater than zero'],
        ['Label: -3', 'not a plain dollar value'],
        ['Label: 4.555', 'not a plain dollar value'],
        ['Label: 4.55 USPS', 'not a plain dollar value'],
        ['Label:', 'not a plain dollar value'],
        ['Label: 500.01', 'cap'],
        ['Cost: 9999', 'cap']
    ])('%p is rejected with a console.warn and contributes nothing', (tags, why) => {
        const res = P.parseLabelTagCents(tags);
        expect(res.cents).toBe(0);
        expect(res.rejected).toEqual([tags.trim()]);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain(why);
    });

    test('a rejected tag does not block a valid one on the same order', () => {
        expect(P.parseLabelTagCents('Label: abc, Label: 4.55')).toEqual({ cents: 455, rejected: ['Label: abc'] });
        expect(P.parseLabelTagCents('Label: 500.00')).toEqual({ cents: 50000, rejected: [] }); // the cap itself is allowed
    });

    test.each([
        ['Relabel: 3'], ['Mislabel: 3'], ['Recost: 3'], ['Type: Label: 3'], ['Labels: 3'], [''], ['VIP, wholesale']
    ])('%p does not match (keyword must start a tag)', (tags) => {
        expect(P.parseLabelTagCents(tags)).toEqual({ cents: 0, rejected: [] });
    });

    test('null / undefined tags parse to zero', () => {
        expect(P.parseLabelTagCents(null)).toEqual({ cents: 0, rejected: [] });
        expect(P.parseLabelTagCents(undefined)).toEqual({ cents: 0, rejected: [] });
    });

    test('owner Q-5: a retyped tag (same amount, same keyword) counts once; the other keyword records a genuine twin', () => {
        expect(P.parseLabelTagCents('Label: 4.55, label: $4.55')).toEqual({ cents: 455, rejected: [] });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('counted once');
        expect(P.parseLabelTagCents('Label: 4.55, Cost: 4.55')).toEqual({ cents: 910, rejected: [] });
        expect(P.parseLabelTagCents('Label: 4.5, Label: 4.50')).toEqual({ cents: 450, rejected: [] });
    });

    test('Type: parsing in the handler is unchanged', () => {
        expect(SRC).toContain('const typeMatch = tagsStr.match(/Type:\\s*([A-Za-z\\- \\t]+)(?:,|$)/i);');
    });
});

describe('Batch 1 deploy guard (gate G1): no column-dependent code in the webhook', () => {
    test('index.ts never mentions postage_source before the migration is applied', () => {
        expect(BLOCK).not.toMatch(/postage_source/);
        expect(SRC).not.toMatch(/postage_source/);
    });

    test('the ledger insert payload keys are exactly the pre-existing columns (no new key before G1)', () => {
        const start = SRC.indexOf('ledgerRows.push({');
        const end = SRC.indexOf('});', start);
        expect(start).toBeGreaterThan(-1);
        const body = SRC.slice(start + 'ledgerRows.push({'.length, end);
        const keys = (body.match(/^\s*('[^']+'|[A-Za-z_][A-Za-z0-9_]*)\s*:/gm) || []).map(k => k.trim().replace(/:$/, '').trim().replace(/^'|'$/g, ''));
        expect(keys).toEqual([
            'order_id', 'line_item_id', 'sale_date', 'storefront_sku', 'recipe_item_uuid', 'qty_sold', 'actual_sale_price',
            'cogs_at_sale', 'subtotal', 'shipping', 'taxes', 'discount_code', 'discount_amount', 'total', 'Source',
            'Outstanding Balance', 'transaction_fees', 'net_profit', 'financial_status', 'fulfillment_status', 'cancelled_at',
            'cancel_reason', 'lineitem_compare_at_price', 'lineitem_fulfillment_status', 'tags', 'currency', 'shipping_method',
            'shipping_city', 'shipping_province', 'shipping_zip', 'shipping_country', 'payment_method', 'risk_level',
            'customer_email_hash', 'customer_phone_hash', 'shipping_name_hash', 'shipping_address_hash', 'refunded_amount',
            'tracking_number', 'carrier_name', 'actual_shipping_cost', 'actual_payout', 'linked_order_id', 'transaction_type', 'isFirstRow'
        ]);
    });
});
