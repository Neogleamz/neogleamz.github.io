/**
 * @jest-environment jsdom
 *
 * PROFIT FORENSICZ Phase 0 — forensic engine fixtures (plan docs/plans/feat-statz-profit-forensicz-1.md §9.2/§9.3).
 * Calls the REAL engine (assets/js/neogleamz-engine.js), never a replica.
 *
 * Owner answers for feat/profit-numbers-fix Batch 1 "Engine corrections" (plan
 * docs/plans/feat-profit-numbers-fix-pass1.md), all defaults accepted 2026-12-26:
 *  Q1 D19a (refund-loss lines: Refunded - Warranty / Scrapped / Restocked): CHANGE. The line keeps the
 *     value the customer paid; only the money actually refunded is deducted, at order level.
 *  Q2 D19b (Exchange Replacement value): CHANGE. When the order has a donor row, the replacement rows
 *     together carry at most the donor value plus money recorded on the replacement row itself
 *     (its own `total` above zero); the list-price excess is not revenue.
 *  Q3 D19c (donor label counted twice): CHANGE, narrow rule. A donor row's label cost is dropped only when
 *     a non-donor, non-voided row of the same order has the same cost to the cent AND the same non-empty
 *     tracking number.
 *  Q4 D20 (order total used as a line's revenue): CHANGE. Gift / Warranty / NEEDS ATTENTION never take a
 *     line value, the order total or the outstanding balance as revenue.
 *  Q5 D21 (cost-only rows carry costs only): CHANGE. Gift / Warranty / NEEDS ATTENTION add $0 to net, Gross
 *     and the fee base; they keep COGS and label cost; order-level shipping/tax/credit on them still count (Q-J).
 *  Q6 D20 fallback for ordinary rows: KEEP. Standard / Refund rows with no line value still take the order
 *     total (pin FX-D20-2).
 *  Q7 #1017 / #1019: free swaps of the returned item (the order total is the original order), as D19b assumes.
 *  Q8 #1041 missing discount on the warranty line: leave the data alone (no engine cap at the order total).
 *  Q9 BACKFILL gap for legacy "Refunded -" rows: deferred to Batch 2 (analytics-module.js is not touched here).
 */

// Live BOM cost stub (per unit). FX-1 uses recipe C, whose live cost (25) differs from its snapshot (20).
const LIVE_COST = { A: 20.00, B: 10.00, C: 25.00 };

beforeAll(() => {
    document.body.innerHTML = `
        <div id="statStatzRev">--</div>
        <div id="statStatzNet">--</div>
        <div id="statStatzRoi">--</div>
        <div id="statStatzAvgProf">--</div>
        <div id="statStatzRawExp">--</div>
        <div id="statOrderzTotal">--</div>
        <div id="statOrderzUnits">--</div>
        <div id="statOrderzShopify">--</div>
        <div id="statOrderzAon">--</div>
        <div id="statOrderzBurden">--</div>
    `;
    window.sysLog = jest.fn();
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn((name) => LIVE_COST[name] || 0);
});

beforeEach(() => {
    LIVE_COST.A = 20.00;
    LIVE_COST.B = 10.00;
    LIVE_COST.C = 25.00;
});

// ---------- helpers ----------
let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-0000-0000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#FX',
        line_item_id: null,
        transaction_type: 'Standard',
        Source: 'web',
        fulfillment_status: 'fulfilled',
        lineitem_fulfillment_status: 'fulfilled',
        'Outstanding Balance': 0,
        internal_recipe_name: 'A',
        qty_sold: 1,
        actual_sale_price: 0,
        discount_amount: 0,
        shipping: 0,
        taxes: 0,
        total: 0,
        refunded_amount: 0,
        actual_shipping_cost: 0,
        cogs_at_sale: null,
        ...over
    };
}

const cents = (x) => Math.round(x * 100);
const sumCents = (rows, f) => rows.reduce((s, r) => s + cents(f(r)), 0);

/** Order-level summary in integer cents, built only from engine output. */
function summarize(processed) {
    const ep = (r) => r.engineParts;
    const productSales = sumCents(processed, r => ep(r).productSales);
    const discounts = sumCents(processed, r => ep(r).discount);
    const ship = sumCents(processed, r => ep(r).shipCollected);
    const tax = sumCents(processed, r => ep(r).taxCollected);
    const credit = sumCents(processed, r => ep(r).exchangeCredit);
    const refunds = sumCents(processed, r => ep(r).concession);
    const taxRefunded = sumCents(processed, r => ep(r).taxRefunded);
    const charges = productSales - discounts + ship + tax + credit;
    const taxPassthrough = tax - taxRefunded;
    const gross = charges - refunds - taxPassthrough;
    const fees = sumCents(processed, r => r.fee);
    const postage = sumCents(processed, r => ep(r).postageInNet);
    const cogs = sumCents(processed, r => r.cogs);
    const net = cents(processed.reduce((s, r) => s + r.net, 0));
    const captured = cents(processed.reduce((s, r) => s + (r.engineGrossCaptured || 0), 0));
    const residual = net - (gross - fees - postage - cogs);
    return { charges, refunds, tax, taxRefunded, taxPassthrough, gross, fees, postage, cogs, net, captured, residual };
}

const run = (rows) => window.runForensicAccounting(rows.map(r => ({ ...r })));

// ---------- Batch 1 fixtures (plan feat-profit-numbers-fix-pass1.md test plan; synthetic, shaped like the named orders) ----------
const B1_FX = {
    // D19a: refund-loss lines keep paid revenue; only money actually refunded is deducted.
    'FX-D19a-1': () => [ // #1041 shape: no money refunded
        line({ transaction_type: 'Refunded - Warranty', line_item_id: '1', actual_sale_price: 80, discount_amount: 8, total: 0, cogs_at_sale: 20 }),
        line({ line_item_id: '2', actual_sale_price: 80, discount_amount: 8, total: 144, cogs_at_sale: 20 })
    ],
    'FX-D19a-2': () => [ // #1014 shape: refund smaller than the line, replacement without a donor
        line({ transaction_type: 'Refunded - Warranty', line_item_id: '1', actual_sale_price: 140, discount_amount: 21, shipping: 7, total: 211, refunded_amount: 34, actual_shipping_cost: 20, cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 85, total: 0, actual_shipping_cost: 6.50, cogs_at_sale: 19 })
    ],
    'FX-D19a-3': () => [ // #1037 shape: refund equal to the line
        line({ transaction_type: 'Refunded - Restocked', actual_sale_price: 140, total: 140, refunded_amount: 140, actual_shipping_cost: 24, cogs_at_sale: 10 })
    ],
    'FX-D19a-4': () => [ // no money refunded
        line({ transaction_type: 'Refunded - Scrapped', actual_sale_price: 50, total: 50, refunded_amount: 0, actual_shipping_cost: 4, cogs_at_sale: 12 })
    ],
    'FX-D19a-5': () => [ // refund above the line
        line({ transaction_type: 'Refunded - Scrapped', actual_sale_price: 50, total: 50, refunded_amount: 60, actual_shipping_cost: 4, cogs_at_sale: 12 })
    ],
    'FX-D19a-6': () => [ // pin: a voided row still absorbs its own refund
        line({ line_item_id: '1', actual_sale_price: 100, total: 100, cogs_at_sale: 20 }),
        line({ transaction_type: 'Cancelled', line_item_id: '2', actual_sale_price: 50, total: 0, refunded_amount: 50, cogs_at_sale: 10 })
    ],
    // D19b: replacement revenue capped at the donor value plus money on the replacement row.
    'FX-D19b-1': () => [ // #1017 shape
        line({ transaction_type: 'Post-Ship Exchange', line_item_id: '1', actual_sale_price: 140, discount_amount: 18, shipping: 10, total: 262, actual_shipping_cost: 24, cogs_at_sale: 20 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 6, cogs_at_sale: 28 })
    ],
    'FX-D19b-2': () => [ // pin: money recorded on the replacement row widens the allowance
        line({ transaction_type: 'Post-Ship Exchange', line_item_id: '1', actual_sale_price: 140, discount_amount: 18, shipping: 10, total: 262, actual_shipping_cost: 24, cogs_at_sale: 20 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 8, actual_shipping_cost: 6, cogs_at_sale: 28 })
    ],
    'FX-D19b-3': () => [ // pin: no donor, no cap
        line({ transaction_type: 'Exchange Replacement', actual_sale_price: 85, total: 0, actual_shipping_cost: 6, cogs_at_sale: 19 })
    ],
    'FX-D19b-4': () => [ // free-swap donor (value $0)
        line({ transaction_type: 'Post-Ship Exchange', line_item_id: '1', actual_sale_price: 13, discount_amount: 13, total: 0, cogs_at_sale: 0 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 50, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })
    ],
    'FX-D19b-5': () => [ // two replacements share the donor allowance in carrier-key order
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '5001', actual_sale_price: 100, total: 100, lineitem_fulfillment_status: 'pending', cogs_at_sale: 20 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '5002', actual_sale_price: 60, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '5003', actual_sale_price: 60, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })
    ],
    // D19c: a donor label equal (cost and tracking) to a non-donor label is counted once.
    'FX-D19c-1': () => [ // #1019 labels only
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, shipping: 7, total: 267, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 28 })
    ],
    'FX-D19c-2': () => [ // #1019 exact shape: D19b and D19c together
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, discount_amount: 13, shipping: 7, total: 254, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 28 })
    ],
    'FX-D19c-3': () => [ // pin: same cost, different tracking -> both labels count
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, shipping: 7, total: 267, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T2', cogs_at_sale: 28 })
    ],
    'FX-D19c-4': () => [ // pin: two Standard rows with the same cost and tracking -> both labels count
        line({ line_item_id: '1', actual_sale_price: 50, total: 100, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 10 }),
        line({ line_item_id: '2', actual_sale_price: 50, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 10 })
    ],
    'FX-D19c-5': () => [ // pin: same cost, tracking on the donor only -> both labels count
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, shipping: 7, total: 267, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 7.50, tracking_number: '  ', cogs_at_sale: 28 })
    ],
    'FX-D19c-6': () => [ // pin: the matching row is voided -> the donor label counts
        line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 130, shipping: 7, total: 267, actual_shipping_cost: 7.50, tracking_number: 'T1', lineitem_fulfillment_status: 'pending', cogs_at_sale: 28 }),
        line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 130, total: 0, actual_shipping_cost: 6, cogs_at_sale: 28 }),
        line({ transaction_type: 'Cancelled', line_item_id: '3', actual_sale_price: 10, total: 0, actual_shipping_cost: 7.50, tracking_number: 'T1', cogs_at_sale: 1 })
    ],
    // D20: the order total is never a cost-only line's revenue.
    'FX-D20-1': () => [
        line({ transaction_type: 'Gift', line_item_id: '1', actual_sale_price: 25, discount_amount: 25, total: 100, actual_shipping_cost: 0, cogs_at_sale: 8 }),
        line({ line_item_id: '2', actual_sale_price: 100, total: 0, actual_shipping_cost: 6, cogs_at_sale: 20 })
    ],
    'FX-D20-2': () => [ // pin (Q6): a Standard row with no line value still takes the order total
        line({ internal_recipe_name: 'Z', actual_sale_price: 0, total: 100 })
    ],
    // D21: cost-only rows carry costs only.
    'FX-D21-2': () => [
        line({ transaction_type: 'Gift', actual_sale_price: 40, discount_amount: 10, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })
    ],
    'FX-D21-3': () => [ // shipping the customer paid on a warranty box still counts (Q-J)
        line({ transaction_type: 'Warranty', actual_sale_price: 100, shipping: 6, total: 6, actual_shipping_cost: 5, cogs_at_sale: 10 })
    ]
};

// ---------- fixtures (§9.2) ----------
const FX = {
    'FX-1': () => [line({ internal_recipe_name: 'C', actual_sale_price: 100, discount_amount: 10, shipping: 8, taxes: 5, total: 103, cogs_at_sale: 20.00, actual_shipping_cost: 6.50 })],
    'FX-2a': () => [line({ actual_sale_price: 100, qty_sold: 2, total: 200, cogs_at_sale: null, actual_shipping_cost: 7.00 })],
    'FX-2b': () => [line({ actual_sale_price: 100, qty_sold: 2, total: 200, cogs_at_sale: 36.00, actual_shipping_cost: 7.00 })],
    'FX-3': () => [
        line({ transaction_type: 'Gift', actual_sale_price: 25, discount_amount: 25, total: 0, cogs_at_sale: 8.00, actual_shipping_cost: 5.00, line_item_id: '3001' }),
        line({ actual_sale_price: 80, shipping: 6, taxes: 4, total: 90, cogs_at_sale: 30.00, actual_shipping_cost: 0, line_item_id: '3002' })
    ],
    'FX-4': () => [
        line({ transaction_type: 'Pre-Ship Exchange', actual_sale_price: 100, shipping: 7, total: 107, lineitem_fulfillment_status: 'pending', cogs_at_sale: 20, actual_shipping_cost: 0 }),
        line({ transaction_type: 'Exchange Replacement', actual_sale_price: 80, total: 0, cogs_at_sale: 15, actual_shipping_cost: 6 })
    ],
    'FX-5': () => [
        line({ transaction_type: 'Post-Ship Exchange', actual_sale_price: 100, shipping: 7, total: 107, cogs_at_sale: 20, actual_shipping_cost: 6 }),
        line({ transaction_type: 'Exchange Replacement', actual_sale_price: 100, total: 0, cogs_at_sale: 20, actual_shipping_cost: 6 })
    ],
    'FX-6': () => [line({ transaction_type: 'IGNORE', actual_sale_price: 50, shipping: 5, total: 55, refunded_amount: 55, actual_shipping_cost: 4, cogs_at_sale: 10 })],
    'FX-7': () => [line({ transaction_type: 'Refund', actual_sale_price: 100, shipping: 8, taxes: 6, total: 114, refunded_amount: 30, actual_shipping_cost: 6, cogs_at_sale: 20 })],
    'FX-8': () => [line({ Source: 'eBay', actual_sale_price: 50, total: 50, actual_shipping_cost: 5, cogs_at_sale: 10 })],
    'FX-9': () => [line({ actual_sale_price: 60, total: 60, actual_shipping_cost: 0, cogs_at_sale: 15 })],
    'FX-10': () => [line({ transaction_type: 'Gift', actual_sale_price: 40, discount_amount: 40, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })],
    'FX-11': () => [line({ transaction_type: 'Warranty', actual_sale_price: 100, total: 0, actual_shipping_cost: 5, cogs_at_sale: 10 })],
    ...B1_FX
};

describe('Cent quantizer (Q-I: half away from zero)', () => {
    test.each([
        [0.285, 0.29], [-0.285, -0.29], [1.005, 1.01], [2.675, 2.68],
        [0, 0], [-0, 0], [NaN, 0], [Infinity, 0], [undefined, 0], ['3.287', 3.29]
    ])('quantizeEngineMoney(%p) -> %p', (input, expected) => {
        const out = window.quantizeEngineMoney(input);
        expect(out).toBe(expected);
        expect(Object.is(out, -0)).toBe(false);
    });
});

describe('Engine fixtures FX-1 ... FX-11 (exact cents)', () => {
    test('FX-1: snapshot-first COGS, tax memo, fee quantized', () => {
        const p = run(FX['FX-1']());
        const s = summarize(p);
        expect(s).toMatchObject({ charges: 10300, tax: 500, gross: 9800, fees: 329, postage: 650, cogs: 2000, net: 6821, residual: 0 });
        expect(p[0].engineParts).toMatchObject({ v: 1, cogsLine: 20, cogsBasis: 'Snapshot', productSales: 100, discount: 10, shipCollected: 8, taxCollected: 5, feeBasis: 'Estimated', postageBasis: 'Recorded', isCarrier: true, carrierTier: 1 });
        // engineGrossCaptured keeps tax (fee base unchanged); Gross ex-tax removes it.
        expect(s.captured).toBe(10300);
        expect(s.captured - s.taxPassthrough).toBe(9800);
    });

    test('FX-2a: live fallback COGS multiplies unit cost by qty', () => {
        const p = run(FX['FX-2a']());
        const s = summarize(p);
        expect(s).toMatchObject({ fees: 610, cogs: 4000, net: 14690, residual: 0 });
        expect(p[0].engineParts.cogsBasis).toBe('Live fallback');
        expect(p[0].engineParts.cogsLine).toBe(40);
    });

    test('FX-2b: snapshot is a line total and is NEVER multiplied by qty', () => {
        const p = run(FX['FX-2b']());
        const s = summarize(p);
        expect(s).toMatchObject({ cogs: 3600, net: 15090, residual: 0 });
        expect(p[0].engineParts.cogsBasis).toBe('Snapshot');
    });

    test('FX-3: deterministic carrier (revenue-bearing fulfilled row), both input orders', () => {
        const rows = FX['FX-3']();
        const a = run([rows[0], rows[1]]);
        const b = run([rows[1], rows[0]]);
        [a, b].forEach(p => {
            const s = summarize(p);
            expect(s).toMatchObject({ charges: 9000, tax: 400, gross: 8600, fees: 291, postage: 500, cogs: 3800, net: 4009, residual: 0 });
            expect(s.captured).toBe(9000); // old engine: $80.00 when the Gift row came first
            const carrier = p.find(r => r.engineParts.isCarrier);
            expect(carrier.line_item_id).toBe('3002');
            expect(carrier.engineParts.carrierTier).toBe(1);
        });
        // Rows are returned in input order.
        expect(a[0].id).toBe(rows[0].id);
        expect(b[0].id).toBe(rows[1].id);
    });

    test('FX-4: pre-ship exchange credit counts inside charges (C12)', () => {
        const p = run(FX['FX-4']());
        const s = summarize(p);
        expect(s).toMatchObject({ charges: 10700, gross: 10700, fees: 340, postage: 600, cogs: 1500, net: 8260, residual: 0 });
        const carrier = p.find(r => r.engineParts.isCarrier);
        expect(carrier.transaction_type).toBe('Exchange Replacement');
        expect(carrier.engineParts.exchangeCredit).toBe(20);
    });

    test('FX-5: post-ship exchange keeps the donor label cost', () => {
        const s = summarize(run(FX['FX-5']()));
        expect(s).toMatchObject({ fees: 340, gross: 10700, postage: 1200, cogs: 2000, net: 7160, residual: 0 });
    });

    test('FX-6: IGNORE-only order has no carrier (no fee, credit or concession)', () => {
        const p = run(FX['FX-6']());
        const s = summarize(p);
        expect(s).toMatchObject({ charges: 0, refunds: 0, gross: 0, fees: 0, postage: 0, cogs: 0, net: 0, captured: 0, residual: 0 });
        expect(p[0].engineParts.isCarrier).toBe(false);
        expect(p[0].applied_order_refund).toBeUndefined();
    });

    test('FX-7: partial refund keeps the line, deducts the non-tax share from net (Q-G, Q-H)', () => {
        const p = run(FX['FX-7']());
        const s = summarize(p);
        expect(s).toMatchObject({ fees: 361, refunds: 3000, taxRefunded: 158, charges: 11400, taxPassthrough: 442, gross: 7958, postage: 600, cogs: 2000, net: 4997, residual: 0 });
        expect(p[0].applied_order_refund).toBe(30);
        // engineGrossCaptured still subtracts the full concession and keeps tax.
        expect(s.captured).toBe(8400);
    });

    test('FX-8: eBay blended fee', () => {
        const p = run(FX['FX-8']());
        expect(summarize(p)).toMatchObject({ fees: 1194, net: 2306, residual: 0 });
        expect(p[0].engineParts.feeBasis).toBe('Estimated');
    });

    test('FX-9: missing postage is flagged Missing, not guessed', () => {
        const p = run(FX['FX-9']());
        expect(summarize(p)).toMatchObject({ fees: 204, postage: 0, net: 4296, residual: 0 });
        expect(p[0].engineParts.postageBasis).toBe('Missing');
    });

    test('FX-10: fully discounted Gift is a pure loss with no fee', () => {
        const p = run(FX['FX-10']());
        expect(summarize(p)).toMatchObject({ fees: 0, gross: 0, net: -1500, residual: 0 });
        expect(p[0].engineParts.carrierTier).toBe(3);
    });

    test('FX-11 (FX-D21-1): Warranty with a list price carries costs only and closes (D21; was net 8180, residual 10000)', () => {
        const p = run(FX['FX-11']());
        const s = summarize(p);
        expect(s).toMatchObject({ charges: 0, gross: 0, fees: 0, postage: 500, cogs: 1000, net: -1500, residual: 0 });
        expect(p[0].engineParts).toMatchObject({ productSales: 0, discount: 0, feeBasis: 'None' });
        expect(p[0].engineGrossCaptured).toBe(0);
    });
});

describe('Batch 1 D19a: refund-loss lines keep paid revenue, only money refunded is deducted', () => {
    test('FX-D19a-1 (#1041 shape, nothing refunded): both lines count', () => {
        const p = run(FX['FX-D19a-1']());
        expect(summarize(p)).toMatchObject({ charges: 14400, refunds: 0, gross: 14400, fees: 448, postage: 0, cogs: 4000, net: 9952, residual: 0 });
        const rw = p.find(r => r.transaction_type === 'Refunded - Warranty');
        expect(rw.engineParts).toMatchObject({ productSales: 80, discount: 8, isCarrier: false });
        expect(rw.engineGrossCaptured).toBe(72);
        expect(rw.isCostOnlyItem).toBe(true); // kept as-is (ORDERZ Average Order Net denominator)
        expect(rw._carriesRevenue).toBeUndefined(); // private flag never leaks
    });

    test('FX-D19a-2 (#1014 shape): refund 34 applied at order level on the replacement carrier', () => {
        const p = run(FX['FX-D19a-2']());
        expect(summarize(p)).toMatchObject({ charges: 21100, refunds: 3400, gross: 17700, fees: 642, postage: 2650, cogs: 4700, net: 9708, residual: 0 });
        const carrier = p.find(r => r.engineParts.isCarrier);
        expect(carrier.transaction_type).toBe('Exchange Replacement');
        expect(carrier.applied_order_refund).toBe(34);
        expect(carrier.engineParts.productSales).toBe(85); // no donor -> D19b does not cap
    });

    test('FX-D19a-3 (#1037 shape): refund equal to the line, gross 0, the fee stays', () => {
        const p = run(FX['FX-D19a-3']());
        expect(summarize(p)).toMatchObject({ charges: 14000, refunds: 14000, gross: 0, fees: 436, postage: 2400, cogs: 0, net: -2836, residual: 0 });
        expect(p[0].engineParts.carrierTier).toBe(3);
    });

    test('FX-D19a-4: no refund recorded keeps the full line', () => {
        expect(summarize(run(FX['FX-D19a-4']()))).toMatchObject({ charges: 5000, refunds: 0, gross: 5000, fees: 175, postage: 400, cogs: 1200, net: 3225, residual: 0 });
    });

    test('FX-D19a-5: refund above the line deducts the money refunded (gross can go negative)', () => {
        expect(summarize(run(FX['FX-D19a-5']()))).toMatchObject({ charges: 5000, refunds: 6000, gross: -1000, fees: 175, postage: 400, cogs: 1200, net: -2775, residual: 0 });
    });

    test('FX-D19a-6 (pin): a Cancelled row still absorbs its own refund (no concession)', () => {
        const p = run(FX['FX-D19a-6']());
        expect(summarize(p)).toMatchObject({ charges: 10000, refunds: 0, gross: 10000, fees: 320, cogs: 2000, net: 7680, residual: 0 });
        expect(p.some(r => r.applied_order_refund !== undefined)).toBe(false);
    });

    test('refund consumed by exchange credit comes off first (unchanged)', () => {
        // Donor 100 vs replacement 80 leaves 20 credit; a 30 refund consumes it and concedes only 10 on top of a 50 refund-loss line.
        const p = run([
            line({ transaction_type: 'Pre-Ship Exchange', line_item_id: '1', actual_sale_price: 100, total: 150, refunded_amount: 30, lineitem_fulfillment_status: 'pending', cogs_at_sale: 20 }),
            line({ transaction_type: 'Exchange Replacement', line_item_id: '2', actual_sale_price: 80, total: 0, actual_shipping_cost: 6, cogs_at_sale: 15 }),
            line({ transaction_type: 'Refunded - Scrapped', line_item_id: '3', actual_sale_price: 50, total: 0, cogs_at_sale: 5 })
        ]);
        const s = summarize(p);
        expect(s).toMatchObject({ refunds: 1000, residual: 0 });
        expect(s.charges).toBe(13000); // 80 + 50, credit 0 after consumption
        expect(p.find(r => r.engineParts.isCarrier).applied_order_refund).toBe(10);
    });
});

describe('Batch 1 D19b: replacement revenue capped at what the customer was charged', () => {
    test('FX-D19b-1 (#1017 shape): replacement 130 capped at the donor value 122; both labels stay', () => {
        const p = run(FX['FX-D19b-1']());
        expect(summarize(p)).toMatchObject({ charges: 13200, gross: 13200, fees: 413, postage: 3000, cogs: 2800, net: 6987, residual: 0 });
        const rep = p.find(r => r.transaction_type === 'Exchange Replacement');
        expect(rep.engineParts.productSales).toBe(122);
        expect(rep.trueLineCaptured).toBe(122);
        expect(rep.work).toContain('[Replacement Funded]');
        expect(rep.revenueDerivation.startsWith('True Line Value:')).toBe(true);
        expect(rep.revenueDerivation).toContain('capped from $130.00 list');
    });

    test('FX-D19b-2 (pin): money on the replacement row widens the allowance (unchanged 7764)', () => {
        const p = run(FX['FX-D19b-2']());
        expect(summarize(p)).toMatchObject({ net: 7764, residual: 0 });
        expect(p.find(r => r.transaction_type === 'Exchange Replacement').revenueDerivation).not.toContain('capped');
    });

    test('FX-D19b-3 (pin): no donor, no cap', () => {
        expect(summarize(run(FX['FX-D19b-3']()))).toMatchObject({ charges: 8500, fees: 277, net: 5723, residual: 0 });
    });

    test('FX-D19b-4: a $0 free-swap donor gives the replacement $0 revenue', () => {
        const p = run(FX['FX-D19b-4']());
        expect(summarize(p)).toMatchObject({ charges: 0, gross: 0, fees: 0, postage: 500, cogs: 1000, net: -1500, residual: 0 });
        expect(p.find(r => r.transaction_type === 'Exchange Replacement').engineParts.productSales).toBe(0);
    });

    test('FX-D19b-5: two replacements share the allowance in carrier-key order, for every input order', () => {
        const rows = FX['FX-D19b-5']();
        const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
        perms.forEach(order => {
            const p = run(order.map(k => rows[k]));
            const byLi = Object.fromEntries(p.map(r => [r.line_item_id, r]));
            expect(byLi['5002'].trueLineCaptured).toBe(60);
            expect(byLi['5003'].trueLineCaptured).toBe(40);
            expect(summarize(p)).toMatchObject({ charges: 10000, gross: 10000, fees: 320, postage: 1000, cogs: 2000, net: 6680, residual: 0 });
        });
    });

    test('FX-4 (pin): donor worth more than the replacement is not capped', () => {
        const p = run(FX['FX-4']());
        expect(p.find(r => r.transaction_type === 'Exchange Replacement').engineParts.productSales).toBe(80);
        expect(summarize(p).net).toBe(8260);
    });
});

describe('Batch 1 D19c: a donor label equal to a non-donor label is counted once', () => {
    test('FX-D19c-1 (#1019 labels only): one label counted', () => {
        const p = run(FX['FX-D19c-1']());
        expect(summarize(p)).toMatchObject({ charges: 13700, fees: 427, postage: 750, cogs: 2800, net: 9723, residual: 0 });
        const donor = p.find(r => r.transaction_type === 'Pre-Ship Exchange');
        expect(donor.actShipCost).toBe(0);
        expect(donor.engineParts.postageBasis).toBe('None');
    });

    test('FX-D19c-2 (#1019 exact shape): D19b and D19c together', () => {
        expect(summarize(run(FX['FX-D19c-2']()))).toMatchObject({ charges: 12400, fees: 390, postage: 750, cogs: 2800, net: 8460, residual: 0 });
    });

    test.each([
        ['FX-5 (same cost, no tracking)', 'FX-5', 1200],
        ['FX-D19b-1 (different costs)', 'FX-D19b-1', 3000],
        ['FX-D19c-3 (different tracking)', 'FX-D19c-3', 1500],
        ['FX-D19c-4 (two Standard rows)', 'FX-D19c-4', 1500],
        ['FX-D19c-5 (blank tracking on one row)', 'FX-D19c-5', 1500],
        ['FX-D19c-6 (matching row is voided)', 'FX-D19c-6', 1350]
    ])('pin %s: both labels count', (_name, id, postage) => {
        expect(summarize(run(FX[id]()))).toMatchObject({ postage, residual: 0 });
    });

    test('pins: exact nets for the negative cases', () => {
        expect(summarize(run(FX['FX-D19c-3']())).net).toBe(8973);
        expect(summarize(run(FX['FX-D19c-4']())).net).toBe(6180);
        expect(summarize(run(FX['FX-D19c-5']())).net).toBe(8973);
        expect(summarize(run(FX['FX-D19c-6']())).net).toBe(9123);
    });
});

describe('Batch 1 D20 / D21: cost-only rows carry costs only', () => {
    test('FX-D20-1: a fully discounted Gift never inherits the order total', () => {
        const p = run(FX['FX-D20-1']());
        expect(summarize(p)).toMatchObject({ charges: 10000, gross: 10000, fees: 320, postage: 600, cogs: 2800, net: 6280, residual: 0 });
        expect(p.find(r => r.transaction_type === 'Gift').trueLineCaptured).toBe(0);
    });

    test('FX-D20-2 (pin, Q6): a Standard row with no line value keeps the order-total fallback', () => {
        expect(summarize(run(FX['FX-D20-2']()))).toMatchObject({ charges: 10000, fees: 320, net: 9680, residual: 0 });
    });

    test('FX-D21-2: a part-discounted Gift adds nothing to net, Gross or the fee base', () => {
        expect(summarize(run(FX['FX-D21-2']()))).toMatchObject({ charges: 0, gross: 0, fees: 0, postage: 500, cogs: 1000, net: -1500, residual: 0 });
    });

    test('FX-D21-3: shipping collected on a Warranty carrier still counts (Q-J)', () => {
        expect(summarize(run(FX['FX-D21-3']()))).toMatchObject({ charges: 600, gross: 600, fees: 47, postage: 500, cogs: 1000, net: -947, residual: 0 });
    });

    test('a cost-only row never takes the Outstanding Balance as revenue', () => {
        const p = run([line({ transaction_type: 'NEEDS ATTENTION', actual_sale_price: 0, total: 40, 'Outstanding Balance': 40, cogs_at_sale: 10 })]);
        expect(summarize(p)).toMatchObject({ charges: 0, fees: 0, net: -1000, residual: 0 });
    });
});

describe('Legacy-field regressions (values the pre-Phase-0 engine got wrong)', () => {
    const legacy = (p) => ({
        net: cents(p.reduce((s, r) => s + r.net, 0)),
        cogs: cents(p.reduce((s, r) => s + r.cogs, 0)),
        captured: cents(p.reduce((s, r) => s + (r.engineGrossCaptured || 0), 0))
    });
    test('FX-1 net uses the snapshot, not live cost (old: 6321)', () => {
        expect(legacy(run(FX['FX-1']())).net).toBe(6821);
    });
    test('FX-2b COGS is the snapshot line total (old: live 4000)', () => {
        expect(legacy(run(FX['FX-2b']())).cogs).toBe(3600);
    });
    test('FX-3 [Gift, Standard] captured keeps ship + tax (old: 8000)', () => {
        const rows = FX['FX-3']();
        expect(legacy(run([rows[0], rows[1]])).captured).toBe(9000);
    });
    test('FX-6 IGNORE-only nets to zero (old: -545, captured -500)', () => {
        expect(legacy(run(FX['FX-6']()))).toMatchObject({ net: 0, captured: 0 });
    });
    test('FX-7 refund tax share stays out of net (old: 4839)', () => {
        expect(legacy(run(FX['FX-7']())).net).toBe(4997);
    });
});

describe('Global dataset (FX-1, 2a, 3, 4, 5, 6, 7, 8, 9, 10)', () => {
    test('totals, kept units and derived hub ratios', () => {
        const ids = ['FX-1', 'FX-2a', 'FX-3', 'FX-4', 'FX-5', 'FX-6', 'FX-7', 'FX-8', 'FX-9', 'FX-10'];
        const all = [];
        const total = { charges: 0, refunds: 0, taxPassthrough: 0, gross: 0, fees: 0, postage: 0, cogs: 0, net: 0, captured: 0 };
        ids.forEach(id => {
            const p = run(FX[id]());
            all.push(...p);
            const s = summarize(p);
            Object.keys(total).forEach(k => { total[k] += s[k]; });
        });
        expect(total).toEqual({ charges: 83100, refunds: 3000, taxPassthrough: 1342, gross: 78758, fees: 3669, postage: 5250, cogs: 18800, net: 51039, captured: 80100 });

        const kept = new Set(['Standard', 'Exchange Replacement', 'Refund']);
        const unitsKept = all.reduce((u, r) => u + (kept.has(r.transaction_type) ? (parseFloat(r.qty_sold) || 0) : 0), 0);
        expect(unitsKept).toBe(9);
        expect(Math.round(total.net / unitsKept)).toBe(5671);
        expect(Math.round(total.net / 8)).toBe(6380);
        expect(((total.net / total.cogs) * 100).toFixed(1)).toBe('271.5');
    });
});

describe('Snapshot isolation', () => {
    test('recipe cost change moves fallback rows only', () => {
        const fx1Before = summarize(run(FX['FX-1']())).net;
        const fx2aBefore = summarize(run(FX['FX-2a']())).net;
        LIVE_COST.A = 30.00;
        LIVE_COST.C = 99.00;
        expect(summarize(run(FX['FX-1']())).net).toBe(fx1Before);
        expect(summarize(run(FX['FX-2a']())).net).toBe(fx2aBefore - 2000);
    });

    test('type zeroing never touches engineParts.cogsLine (writers persist the unzeroed value)', () => {
        const p = run([line({ transaction_type: 'IGNORE', actual_sale_price: 50, total: 50, cogs_at_sale: 12.34 })]);
        expect(p[0].cogs).toBe(0);
        expect(p[0].engineParts.cogsLine).toBe(12.34);
        expect(p[0].engineParts.cogsBasis).toBe('Snapshot');
    });
});

describe('Carrier tiers', () => {
    test('tier 2: revenue-bearing unfulfilled row beats a fulfilled Gift', () => {
        const p = run([
            line({ transaction_type: 'Gift', actual_sale_price: 10, discount_amount: 10, line_item_id: '1' }),
            line({ actual_sale_price: 50, shipping: 5, total: 55, fulfillment_status: 'unfulfilled', lineitem_fulfillment_status: 'pending', line_item_id: '2' })
        ]);
        const carrier = p.find(r => r.engineParts.isCarrier);
        expect(carrier.line_item_id).toBe('2');
        expect(carrier.engineParts.carrierTier).toBe(2);
    });

    test('digit-only line ids compare by length then lexicographically; NULL/empty last', () => {
        const p = run([
            line({ line_item_id: '', actual_sale_price: 10, total: 10 }),
            line({ line_item_id: '100', actual_sale_price: 10, total: 10 }),
            line({ line_item_id: '99', actual_sale_price: 10, total: 10 }),
            line({ line_item_id: null, actual_sale_price: 10, total: 10 })
        ]);
        const carrier = p.find(r => r.engineParts.isCarrier);
        expect(carrier.line_item_id).toBe('99');
        expect(p.filter(r => r.engineParts.isCarrier)).toHaveLength(1);
    });
});

// ---------- permutation property test (§9.3) ----------
function mulberry32(seed) {
    let a = seed >>> 0;
    return function() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const ALL_TYPES = ['Standard', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange', 'Exchange Replacement', 'Warranty', 'Gift', 'IGNORE', 'Refund', 'Partial Refund', 'Cancelled', 'Refunded - Restocked', 'Refunded - Scrapped', 'Refunded - Warranty', 'NEEDS ATTENTION'];

function randomOrder(rand, n) {
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const money = (max) => Math.round(rand() * max * 100) / 100;
    const count = 1 + Math.floor(rand() * 4);
    const rows = [];
    for (let k = 0; k < count; k++) {
        rows.push(line({
            order_id: `#R${n}`,
            line_item_id: pick([null, '', String(1000 + Math.floor(rand() * 50)), String(Math.floor(rand() * 9999999))]),
            transaction_type: pick(ALL_TYPES),
            Source: pick(['web', 'eBay', 'manual', 'etsy']),
            fulfillment_status: pick(['fulfilled', 'unfulfilled', 'partial', null]),
            lineitem_fulfillment_status: pick(['fulfilled', 'pending', null]),
            internal_recipe_name: pick(['A', 'B', 'C', 'Z']),
            qty_sold: 1 + Math.floor(rand() * 3),
            actual_sale_price: money(120),
            discount_amount: rand() < 0.3 ? money(20) : 0,
            shipping: k === 0 ? money(12) : (rand() < 0.2 ? money(12) : 0),
            taxes: k === 0 ? money(9) : 0,
            total: rand() < 0.6 ? money(200) : 0,
            refunded_amount: rand() < 0.25 ? money(80) : 0,
            actual_shipping_cost: rand() < 0.6 ? money(9) : 0,
            cogs_at_sale: rand() < 0.5 ? money(40) : null,
            'Outstanding Balance': rand() < 0.1 ? money(30) : 0
        }));
    }
    return rows;
}

function rowSignature(r) {
    return {
        net: r.net, fee: r.fee, cogs: r.cogs, actShipCost: r.actShipCost,
        engineGrossCaptured: r.engineGrossCaptured,
        applied_order_refund: r.applied_order_refund,
        engineParts: r.engineParts
    };
}

describe('Permutation invariance', () => {
    test('every fixture: per-row values by id identical for reversed input', () => {
        Object.keys(FX).forEach(id => {
            const rows = FX[id]();
            const fwd = run(rows);
            const rev = run([...rows].reverse());
            const byId = new Map(rev.map(r => [r.id, rowSignature(r)]));
            fwd.forEach(r => expect(rowSignature(r)).toEqual(byId.get(r.id)));
        });
    });

    test('300 seeded random orders: shuffled input yields identical per-row values by id', () => {
        const rand = mulberry32(20261223);
        for (let n = 0; n < 300; n++) {
            const rows = randomOrder(rand, n);
            const shuffled = [...rows];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(rand() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            const a = run(rows);
            const b = run(shuffled);
            const byId = new Map(b.map(r => [r.id, rowSignature(r)]));
            a.forEach(r => expect(rowSignature(r)).toEqual(byId.get(r.id)));
            // Exactly one carrier unless the order is all IGNORE.
            const allIgnore = rows.every(r => r.transaction_type === 'IGNORE');
            expect(a.filter(r => r.engineParts.isCarrier)).toHaveLength(allIgnore ? 0 : 1);
            // Gross identity holds for every order: Σ engineGrossCaptured = charges − refunds.
            const s = summarize(a);
            expect(s.captured).toBe(s.charges - s.refunds);
        }
    });
});

// ---------- Batch 1 seeded property test: exchange-heavy orders (own seed; the shared generator above is untouched) ----------
const EXCH_TYPES = ['Standard', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange', 'Exchange Replacement', 'Exchange Replacement',
    'Refunded - Warranty', 'Refunded - Scrapped', 'Refunded - Restocked', 'Gift', 'Warranty', 'Cancelled'];

function exchangeOrder(rand, n) {
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const money = (max) => Math.round(rand() * max * 100) / 100;
    const count = 2 + Math.floor(rand() * 4);
    const shared = `TRK${n}`;
    const rows = [];
    for (let k = 0; k < count; k++) {
        rows.push(line({
            order_id: `#X${n}`,
            line_item_id: pick([null, String(2000 + k), String(2000 + Math.floor(rand() * 9))]),
            transaction_type: pick(EXCH_TYPES),
            Source: pick(['web', 'eBay', 'manual']),
            fulfillment_status: pick(['fulfilled', 'unfulfilled']),
            lineitem_fulfillment_status: pick(['fulfilled', 'pending']),
            internal_recipe_name: pick(['A', 'B', 'Z']),
            qty_sold: 1 + Math.floor(rand() * 2),
            actual_sale_price: money(150),
            discount_amount: rand() < 0.3 ? money(20) : 0,
            shipping: k === 0 ? money(12) : 0,
            taxes: k === 0 ? money(9) : 0,
            total: rand() < 0.5 ? money(300) : 0,
            refunded_amount: rand() < 0.3 ? money(120) : 0,
            actual_shipping_cost: pick([0, 5, 7.57]),
            tracking_number: pick([shared, shared, null, '', `TRK${n}-${k}`]),
            cogs_at_sale: rand() < 0.6 ? money(40) : null
        }));
    }
    return rows;
}

describe('Batch 1 seeded property test (exchange-heavy orders)', () => {
    test('400 seeded orders: permutation-stable, one carrier, Σ captured = charges − refunds, residual 0 on the constrained shape', () => {
        const rand = mulberry32(20261226);
        let constrained = 0;
        for (let n = 0; n < 400; n++) {
            const rows = exchangeOrder(rand, n);
            const shuffled = [...rows];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(rand() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            const a = run(rows);
            const b = run(shuffled);
            const byId = new Map(b.map(r => [r.id, rowSignature(r)]));
            a.forEach(r => expect(rowSignature(r)).toEqual(byId.get(r.id)));
            expect(a.filter(r => r.engineParts.isCarrier)).toHaveLength(1);
            a.forEach(r => expect(r._carriesRevenue).toBeUndefined());
            const s = summarize(a);
            expect(s.captured).toBe(s.charges - s.refunds);
            // Constrained shape: shipping on one (non-voided) row and no voided row at all.
            if (!rows.some(r => r.transaction_type === 'Cancelled')) {
                constrained += 1;
                expect(s.residual).toBe(0);
            }
        }
        expect(constrained).toBeGreaterThan(100);
    });
});

describe('Transaction type dropdown', () => {
    test("'Refund' is a selectable option so a Refund row does not render as Standard", () => {
        const html = window.getTransactionTypeOptions('Refund');
        expect(html).toMatch(/value="Refund" selected/);
    });
});

describe('STATZ hub card (syncStatzStats via neogleamz:processed-sales)', () => {
    test('stays at -- (Loading) until the engine has published totals', () => {
        delete window.salesEngineTotals;
        window.dispatchEvent(new CustomEvent('neogleamz:processed-sales', { detail: { rowCount: 0, orderCount: 0 } }));
        expect(document.getElementById('statStatzRev').textContent).toBe('--');
        expect(document.getElementById('statStatzNet').textContent).toBe('--');
    });

    test('paints Gross ex-tax, Net, Return on COGS and Net per kept unit', () => {
        window.processedSalesDB = [];
        window.salesEngineTotals = { captured: 801, grossExTax: 787.58, net: 510.39, cogs: 188, unitsKept: 9, units: 11, burdenPct: 0 };
        window.dispatchEvent(new CustomEvent('neogleamz:processed-sales', { detail: { rowCount: 0, orderCount: 0 } }));
        const read = (id) => document.getElementById(id).innerText;
        expect(read('statStatzRev')).toBe('$' + (787.58).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        expect(read('statStatzNet')).toBe('$' + (510.39).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        expect(read('statStatzRoi')).toBe('271.5%');
        expect(read('statStatzAvgProf')).toBe('$56.71');
        expect(read('statStatzRawExp')).toBe('$188.00');
        // ORDERZ keeps the legacy unit count (Q-B).
        expect(read('statOrderzUnits')).toBe('11');
    });
});
