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
const PBEGIN = '// --- LABEL POSTAGE PRECEDENCE (BEGIN) ---';
const PEND = '// --- LABEL POSTAGE PRECEDENCE (END) ---';
const PBLOCK = SRC.slice(SRC.indexOf(PBEGIN), SRC.indexOf(PEND) + PEND.length);

/** Only `: string` / `: number` / `: any` annotations (each optionally `[]`) are allowed in the blocks (kept strippable on purpose). */
function stripTypes(block) {
    return block.replace(/(\w)\s*:\s*(?:string|number|any)(\[\])?(?=\s*[)=,])/g, '$1');
}
function loadParser() {
    return new Function(`${stripTypes(BLOCK)}\nreturn { parseLabelTagCents, LABEL_TAG_MAX_CENTS };`)();
}
/** Batch 2: the order-level postage precedence block (plan feat-label-cost-source-2.md section 3.3). */
function loadPrecedence() {
    return new Function(`${stripTypes(PBLOCK)}\nreturn { resolveOrderPostage, postageForRow, ghostPostage, postageCents };`)();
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

describe('Batch 2 write contract (K1): postage_source is written only as label_tag or NULL', () => {
    test('the parser block never mentions postage_source', () => {
        expect(BLOCK).not.toMatch(/postage_source/);
    });

    test('every value assigned to postage_source in index.ts is the literal label_tag or null', () => {
        const assigned = [...SRC.matchAll(/postage_source\s*(?::|=(?!=))\s*([^;,\n}]+)/g)].map(m => m[1].trim());
        expect(assigned.length).toBeGreaterThanOrEqual(3);
        assigned.forEach(v => expect(["'label_tag'", 'null']).toContain(v));
        // exactly the four writes the plan names (update stamp/clear, insert stamp, ghost clear)
        expect(SRC).toContain("if (pp.source === 'label_tag') updatePayload.postage_source = 'label_tag';");
        expect(SRC).toContain('else if (pp.source === null) updatePayload.postage_source = null;');
        expect(SRC).toContain('else delete updatePayload.postage_source;');
        expect(SRC).toContain("if (pp.source === 'label_tag') row.postage_source = 'label_tag';");
        expect(SRC).toMatch(/ghostUpdate\.postage_source = null;/);
    });

    test('the ledger insert literal carries no postage_source key (only the per-attempt row copy does)', () => {
        const start = SRC.indexOf('ledgerRows.push({');
        const end = SRC.indexOf('});', start);
        expect(SRC.slice(start, end)).not.toMatch(/postage_source/);
    });

    test('the ledger insert payload keys are exactly the 47 stored columns (fee_source and refunded_tax included)', () => {
        const start = SRC.indexOf('ledgerRows.push({');
        const end = SRC.indexOf('});', start);
        expect(start).toBeGreaterThan(-1);
        const body = SRC.slice(start + 'ledgerRows.push({'.length, end);
        const keys = (body.match(/^\s*('[^']+'|[A-Za-z_][A-Za-z0-9_]*)\s*:/gm) || []).map(k => k.trim().replace(/:$/, '').trim().replace(/^'|'$/g, ''));
        expect(keys).toEqual([
            'order_id', 'line_item_id', 'sale_date', 'storefront_sku', 'recipe_item_uuid', 'qty_sold', 'actual_sale_price',
            'cogs_at_sale', 'subtotal', 'shipping', 'taxes', 'discount_code', 'discount_amount', 'total', 'Source',
            'Outstanding Balance', 'transaction_fees', 'fee_source', 'net_profit', 'financial_status', 'fulfillment_status', 'cancelled_at',
            'cancel_reason', 'lineitem_compare_at_price', 'lineitem_fulfillment_status', 'tags', 'currency', 'shipping_method',
            'shipping_city', 'shipping_province', 'shipping_zip', 'shipping_country', 'payment_method', 'risk_level',
            'customer_email_hash', 'customer_phone_hash', 'shipping_name_hash', 'shipping_address_hash', 'refunded_amount',
            'refunded_tax', 'tracking_number', 'carrier_name', 'actual_shipping_cost', 'actual_payout', 'linked_order_id', 'transaction_type', 'isFirstRow'
        ]);
    });
});

// ---------------------------------------------------------------------------------------------
// Batch 2 (B4b): order-level postage precedence. Plan docs/plans/feat-label-cost-source-2.md 3.3.
// ---------------------------------------------------------------------------------------------
describe('precedence sentinel block', () => {
    test('exists once after the parser block, is self-contained, and only parses cents in one place', () => {
        expect(SRC.split(PBEGIN)).toHaveLength(2);
        expect(SRC.split(PEND)).toHaveLength(2);
        expect(SRC.indexOf(END)).toBeLessThan(SRC.indexOf(PBEGIN));
        expect(SRC.indexOf(PBEGIN)).toBeLessThan(SRC.indexOf(PEND));
        expect(PBLOCK).not.toMatch(/\bimport\b|Deno\.|supabase\.|\bawait\b/);
        expect(PBLOCK.match(/parseFloat\(/g)).toHaveLength(1);
        expect(PBLOCK).toContain('const dollars = parseFloat(value);');
        expect(PBLOCK).toContain('Math.round(dollars * 100)');
        // the parser block is still evaluated on its own and unaffected by the new block
        expect(BLOCK).not.toContain(PBEGIN);
    });
});

describe('order-level postage precedence (decision table rows 1-21)', () => {
    let R;
    beforeAll(() => { R = loadPrecedence(); });

    /** An existing sales_ledger row of order #1001. */
    const E = (id, dollars, src) => ({
        id, order_id: '#1001', line_item_id: 'L' + id, actual_shipping_cost: dollars, postage_source: src
    });

    /**
     * Simulates one webhook attempt the way index.ts wires the block: one decision for the order, then
     * postageForRow for every incoming row (match = existing id, or null for an insert) and ghostPostage
     * for every existing row that no incoming row matched.
     */
    function apply(existing, T, incoming) {
        const byId = new Map(existing.map(r => [String(r.id), r]));
        const hasFirst = incoming.some(i => i.first);
        const decision = R.resolveOrderPostage(existing, T, hasFirst);
        const rows = incoming.map(i => R.postageForRow(decision, i.match != null ? byId.get(String(i.match)) : null, !!i.first, T));
        const matched = new Set(incoming.filter(i => i.match != null).map(i => String(i.match)));
        const ghosts = existing.filter(r => !matched.has(String(r.id))).map(r => ({
            id: r.id, clear: R.ghostPostage(r).clear
        }));
        return { decision, rows, ghosts };
    }
    /** The stored state after an attempt (what the DB holds). Inserts get ids 'N0', 'N1', ... */
    function stored(existing, T, incoming) {
        const res = apply(existing, T, incoming);
        const byId = new Map(existing.map(r => [String(r.id), r]));
        const out = incoming.map((i, k) => {
            const old = i.match != null ? byId.get(String(i.match)) : null;
            const id = i.match != null ? i.match : 'N' + k;
            const pp = res.rows[k];
            const src = pp.source === undefined ? (old ? old.postage_source : null) : pp.source;
            return E(id, pp.cents / 100, src);
        });
        return { res, out };
    }
    const FIRST2 = (a, b) => [{ match: a, first: true }, { match: b, first: false }];
    const sumCents = rows => rows.reduce((s, r) => s + r.cents, 0);

    test('row 1: new order, no tag -> all rows 0, source omitted', () => {
        const { decision, rows } = apply([], 0, FIRST2(null, null));
        expect(decision).toEqual({ mode: 'idle', clearIds: [], warn: '' });
        expect(rows).toEqual([{ cents: 0, source: undefined }, { cents: 0, source: undefined }]);
    });

    test('row 2: new order, tag -> first active T label_tag, others 0 omitted', () => {
        const { decision, rows } = apply([], 455, FIRST2(null, null));
        expect(decision.mode).toBe('adopt');
        expect(rows).toEqual([{ cents: 455, source: 'label_tag' }, { cents: 0, source: undefined }]);
    });

    test('row 3: all cost 0 NULL, no tag -> unchanged', () => {
        const { decision, rows } = apply([E(1, 0, null), E(2, 0, null)], 0, FIRST2(1, 2));
        expect(decision.mode).toBe('idle');
        expect(rows).toEqual([{ cents: 0, source: undefined }, { cents: 0, source: undefined }]);
    });

    test('row 4: all cost 0 NULL, tag -> adopted on the first active row, others unchanged', () => {
        const { decision, rows } = apply([E(1, 0, null), E(2, 0, null)], 455, FIRST2(1, 2));
        expect(decision).toEqual({ mode: 'adopt', clearIds: [], warn: '' });
        expect(rows).toEqual([{ cents: 455, source: 'label_tag' }, { cents: 0, source: undefined }]);
    });

    test('row 5: first active not_required, tag -> label_tag replaces it, with a warning', () => {
        const { decision, rows } = apply([E(1, 0, 'not_required'), E(2, 0, 'not_required')], 455, FIRST2(1, 2));
        expect(decision.mode).toBe('adopt');
        expect(decision.warn).toContain('no label needed');
        expect(decision.warn).toContain('455 cents');
        expect(rows).toEqual([{ cents: 455, source: 'label_tag' }, { cents: 0, source: undefined }]);
    });

    test('row 6: label_tag X, tag removed -> unchanged (removal never erases)', () => {
        const { decision, rows } = apply([E(1, 4.55, 'label_tag'), E(2, 0, null)], 0, FIRST2(1, 2));
        expect(decision.mode).toBe('idle');
        expect(rows).toEqual([{ cents: 455, source: undefined }, { cents: 0, source: undefined }]);
    });

    test('row 7: label_tag X, same tag replayed -> same values rewritten', () => {
        const { rows } = apply([E(1, 4.55, 'label_tag'), E(2, 0, null)], 455, FIRST2(1, 2));
        expect(rows).toEqual([{ cents: 455, source: 'label_tag' }, { cents: 0, source: undefined }]);
    });

    test('row 8: label_tag X, corrected tag -> new T', () => {
        const { rows } = apply([E(1, 4.55, 'label_tag'), E(2, 0, null)], 600, FIRST2(1, 2));
        expect(rows).toEqual([{ cents: 600, source: 'label_tag' }, { cents: 0, source: undefined }]);
    });

    test('row 9: label_tag on a different row -> moved to the first active, old row cleared with explicit NULL', () => {
        const { decision, rows } = apply([E(1, 0, null), E(2, 4.55, 'label_tag')], 600, FIRST2(1, 2));
        expect(decision).toEqual({ mode: 'adopt', clearIds: ['2'], warn: '' });
        expect(rows).toEqual([{ cents: 600, source: 'label_tag' }, { cents: 0, source: null }]);
        expect(sumCents(rows)).toBe(600); // no double count
    });

    test.each(['billing_csv', 'manual', 'etsy_statement'])('rows 10-12: %s cost > 0 is protected; tag ignored with a warning', (src) => {
        const existing = [E(1, 0, null), E(2, 7.1, src)];
        const { decision, rows } = apply(existing, 455, FIRST2(1, 2));
        expect(decision.mode).toBe('keep');
        expect(decision.warn).toContain('455 cents ignored');
        expect(decision.warn).toContain('710 cents kept');
        expect(rows).toEqual([{ cents: 0, source: undefined }, { cents: 710, source: undefined }]);
        // a tag equal to the stored total is silent
        expect(apply(existing, 710, FIRST2(1, 2)).decision.warn).toBe('');
        // tag on the protected row itself: still kept
        expect(apply([E(1, 7.1, src)], 455, [{ match: 1, first: true }]).rows).toEqual([{ cents: 710, source: undefined }]);
    });

    test('rows 10-12 fail safe: an unrecognised source string, or not_required with a cost, is protected', () => {
        expect(apply([E(1, 3, 'weird_value')], 455, [{ match: 1, first: true }]).rows).toEqual([{ cents: 300, source: undefined }]);
        expect(apply([E(1, 3, 'not_required')], 455, [{ match: 1, first: true }]).rows).toEqual([{ cents: 300, source: undefined }]);
    });

    test('row 13: legacy NULL cost, no tag -> unchanged, source stays NULL', () => {
        const { decision, rows } = apply([E(1, 5, null)], 0, [{ match: 1, first: true }]);
        expect(decision.mode).toBe('idle');
        expect(rows).toEqual([{ cents: 500, source: undefined }]);
    });

    test('row 14 (owner Q-B2-4): an agreeing tag never stamps a legacy row', () => {
        const { decision, rows } = apply([E(1, 5, null)], 500, [{ match: 1, first: true }]);
        expect(decision).toEqual({ mode: 'keep', clearIds: [], warn: '' });
        expect(rows).toEqual([{ cents: 500, source: undefined }]);
    });

    test('row 15: legacy NULL cost, disagreeing tag -> unchanged, warning names both numbers', () => {
        const { decision, rows } = apply([E(1, 5, null)], 455, [{ match: 1, first: true }]);
        expect(decision.mode).toBe('keep');
        expect(decision.warn).toContain('455');
        expect(decision.warn).toContain('500');
        expect(rows).toEqual([{ cents: 500, source: undefined }]);
    });

    test.each([null, 'billing_csv'])('row 16: mixed %p + label_tag rows -> unchanged everywhere, "mixed" warning', (src) => {
        const { decision, rows } = apply([E(1, 5, src), E(2, 4.55, 'label_tag')], 600, FIRST2(1, 2));
        expect(decision.mode).toBe('keep');
        expect(decision.clearIds).toEqual([]);
        expect(decision.warn).toContain('mixed postage rows left as is');
        expect(rows).toEqual([{ cents: 500, source: undefined }, { cents: 455, source: undefined }]);
    });

    test('row 17: a protected source with cost 0 is treated as no cost (behaves like row 4)', () => {
        const { decision, rows } = apply([E(1, 0, 'billing_csv'), E(2, 0, null)], 455, FIRST2(1, 2));
        expect(decision.mode).toBe('adopt');
        expect(rows).toEqual([{ cents: 455, source: 'label_tag' }, { cents: 0, source: undefined }]);
    });

    test.each([['billing_csv'], [null]])('row 18: a line inserted into a %p order gets 0 and no source', (src) => {
        const { decision, rows } = apply([E(1, 5, src)], 455, [{ match: null, first: true }, { match: 1, first: false }]);
        expect(decision.mode).toBe('keep');
        expect(rows).toEqual([{ cents: 0, source: undefined }, { cents: 500, source: undefined }]);
    });

    test('row 19: a ghost holding a tag cost, or a zero cost, is cleared', () => {
        expect(R.ghostPostage(E(1, 4.55, 'label_tag'))).toEqual({ clear: true });
        expect(R.ghostPostage(E(1, 0, null))).toEqual({ clear: true });
        expect(R.ghostPostage(E(1, 0, 'billing_csv'))).toEqual({ clear: true });
        const { ghosts } = apply([E(1, 4.55, 'label_tag'), E(2, 0, null)], 0, [{ match: 2, first: true }]);
        expect(ghosts).toEqual([{ id: 1, clear: true }]);
    });

    test.each([['billing_csv'], ['manual'], ['etsy_statement'], [null], ['weird_value']])(
        'row 20 (owner Q-B2-3): a ghost holding a %p cost is left untouched', (src) => {
            expect(R.ghostPostage(E(1, 5, src))).toEqual({ clear: false });
        });

    test('row 21: no active row -> the tag is not stored and a stored tag cost is not erased', () => {
        const all = apply([E(1, 4.55, 'label_tag')], 600, [{ match: 1, first: false }]);
        expect(all.decision.mode).toBe('keep');
        expect(all.decision.warn).toContain('no active line');
        expect(all.rows).toEqual([{ cents: 455, source: undefined }]);
        const fresh = apply([], 600, [{ match: null, first: false }]);
        expect(fresh.rows).toEqual([{ cents: 0, source: undefined }]);
    });

    test('float safety: stored floats and numeric strings compare in integer cents', () => {
        expect(R.postageCents(4.55)).toBe(455);
        expect(R.postageCents('4.55')).toBe(455);
        expect(R.postageCents(0.1 + 0.2)).toBe(30);
        expect(R.postageCents(null)).toBe(0);
        expect(R.postageCents('abc')).toBe(0);
        expect(apply([E(1, 0.1 + 0.2, 'billing_csv')], 30, [{ match: 1, first: true }]).decision.warn).toBe('');
        expect(apply([E(1, '4.55', null)], 455, [{ match: 1, first: true }]).decision.warn).toBe('');
    });

    test('a zero or invalid tag never changes anything', () => {
        [0, -5, NaN, undefined].forEach(T => {
            expect(R.resolveOrderPostage([E(1, 4.55, 'label_tag')], T)).toEqual({ mode: 'idle', clearIds: [], warn: '' });
        });
    });

    // Fixtures without ghosts, used by the invariants below.
    const FIXTURES = [
        [[], 0, FIRST2(null, null)],
        [[], 455, FIRST2(null, null)],
        [[E(1, 0, null), E(2, 0, null)], 455, FIRST2(1, 2)],
        [[E(1, 0, 'not_required'), E(2, 0, 'not_required')], 455, FIRST2(1, 2)],
        [[E(1, 4.55, 'label_tag'), E(2, 0, null)], 0, FIRST2(1, 2)],
        [[E(1, 4.55, 'label_tag'), E(2, 0, null)], 600, FIRST2(1, 2)],
        [[E(1, 0, null), E(2, 4.55, 'label_tag')], 600, FIRST2(1, 2)],
        [[E(1, 0, null), E(2, 7.1, 'billing_csv')], 455, FIRST2(1, 2)],
        [[E(1, 0, null), E(2, 7.1, 'manual')], 455, FIRST2(1, 2)],
        [[E(1, 5, null)], 455, [{ match: 1, first: true }]],
        [[E(1, 5, null), E(2, 4.55, 'label_tag')], 600, FIRST2(1, 2)],
        [[E(1, 0, 'billing_csv'), E(2, 0, null)], 455, FIRST2(1, 2)],
        [[E(1, 5, 'billing_csv')], 455, [{ match: null, first: true }, { match: 1, first: false }]],
        [[E(1, 0, null), E(2, 4.55, 'label_tag')], 600, [{ match: null, first: true }, { match: 1, first: false }, { match: 2, first: false }]]
    ];

    test.each(FIXTURES.map((f, i) => [i, ...f]))('invariant #%i: order total is the original (idle/keep) or T (adopt), never both', (_i, existing, T, incoming) => {
        const { decision, rows } = apply(existing, T, incoming);
        const before = existing.reduce((s, r) => s + R.postageCents(r.actual_shipping_cost), 0);
        expect(sumCents(rows)).toBe(decision.mode === 'adopt' ? T : before);
        rows.forEach(r => expect([undefined, null, 'label_tag']).toContain(r.source));
        rows.filter(r => r.source === 'label_tag').forEach(r => expect(r.cents).toBeGreaterThan(0));
        rows.filter(r => r.source === null).forEach(r => expect(r.cents).toBe(0));
        if (decision.mode !== 'adopt') rows.forEach(r => expect(r.source).toBeUndefined());
    });

    test.each(FIXTURES.map((f, i) => [i, ...f]))('idempotence #%i: replaying the same tag leaves the stored state identical', (_i, existing, T, incoming) => {
        const first = stored(existing, T, incoming).out;
        const replayIncoming = incoming.map((i, k) => ({ match: first[k].id, first: i.first }));
        const second = stored(first, T, replayIncoming).out;
        expect(second).toEqual(first);
    });
});

describe('handler wiring (index.ts retry loop)', () => {
    test('one decision per attempt, from every existing row, before the per-row loop', () => {
        const decide = SRC.indexOf('const postageDecision = resolveOrderPostage(existingRecords || [], labelTag.cents, hasActiveRow);');
        expect(decide).toBeGreaterThan(SRC.indexOf("const { data: existingRecords } = await supabase"));
        expect(decide).toBeLessThan(SRC.indexOf('ledgerRows.forEach(baseRow => {'));
        expect(SRC).toContain('const hasActiveRow = ledgerRows.some((r: any) => r.isFirstRow);');
        expect(SRC).toContain('if (postageDecision.warn) console.warn(`[LabelPostage] ${orderIdStr}: ${postageDecision.warn}`);');
    });

    test('the row-local "any tag > 0 wins" merge is gone; update and insert use the decision', () => {
        expect(SRC).not.toMatch(/row\.actual_shipping_cost > 0\s*\?\s*row\.actual_shipping_cost/);
        expect(SRC).toContain('const pp = postageForRow(postageDecision, existing && existing.id ? existing : null, !!row.isFirstRow, labelTag.cents);');
        expect(SRC).toContain('const dbShippingCost = pp.cents / 100;');
        // insert: cost and stored net move by the same cents (row 18)
        expect(SRC).toContain('row.net_profit = Math.round((row.net_profit + (row.actual_shipping_cost - pp.cents / 100)) * 100) / 100;');
        expect(SRC).toContain('row.actual_shipping_cost = pp.cents / 100;');
    });

    test('ghost cancel zeroes the cost only when ghostPostage says so', () => {
        const start = SRC.indexOf('existingToCancel.forEach((ghost: any) => {');
        expect(start).toBeGreaterThan(-1);
        const body = SRC.slice(start, SRC.indexOf('if (insertRows.length > 0)', start));
        expect(body).toContain('if (ghostPostage(ghost).clear) {');
        expect(body).toContain('ghostUpdate.actual_shipping_cost = 0;');
        expect(body).not.toMatch(/actual_shipping_cost:\s*0/);
        expect(body).toContain("transaction_type: 'Cancelled'");
    });

    test('existing guards are untouched (monotonic, transaction_type preservation, 23505 retry, HMAC)', () => {
        expect(SRC).toContain('if (updatePayload.tracking_number === null && existing.tracking_number !== null) delete updatePayload.tracking_number;');
        expect(SRC).toContain("existing.transaction_type !== 'Refunded - Restocked'");
        expect(SRC).toContain("if (insertErr.code === '23505' && attempt < MAX_ATTEMPTS - 1) {");
        expect(SRC).toContain("const hmacHeader = req.headers.get('x-shopify-hmac-sha256');");
    });
});
