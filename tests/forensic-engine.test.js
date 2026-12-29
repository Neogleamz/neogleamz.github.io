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
 *
 * Owner answers for feat/profit-numbers-fix Batch 2 "Schema + engine fees / refunded tax" (plan
 * docs/plans/feat-profit-numbers-fix-pass2.md), all defaults accepted 2026-12-26:
 *  Q6  Old payout backfill: unknown. A read-only review list is produced; the engine ignores stored payouts
 *      under every key (the dead payout branch is removed, pin FF-5).
 *  Q7  Configuration re-check: reported in the step report, nothing changed.
 *  Q8  No importers for eBay / Etsy / TikTok statements in this task; those channels use the dated rate table.
 *  Q9  eBay rate: the table is seeded equal to today's constants (23.88%, no flat fee), so no number moves.
 *  Q10 Restated approvals: rate panel in B3; refunded orders keep their real fee (pin FF-R); API version
 *      pinned; no force-sync enrichment.
 *  Q11 The rate table is readable and writable by admin accounts only.
 *  Q12 Rate history is append-only by convention (one rule for every command).
 *  Q13 The read-only Shopify probe runs at the start of B3, not B2.
 *  Q14 The BRAINZ backup restore is not fee-locked (a restore is a deliberate whole-database overwrite).
 *  Q15 Keep the new channel_fee_rates table and add it to the backup list in this batch.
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
    window.channelFeeRatesDB = null; // no rate table unless a test sets one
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

// ---------- Batch 2 fixtures (plan feat-profit-numbers-fix-pass2.md test plan; synthetic) ----------
const REAL = 'shopify_order_tx';
// FX-1 base shape: price 100, discount 10, shipping 8, tax 5, total 103, snapshot COGS 20, label 6.50.
// Estimate fee 103 x 0.029 + 0.30 = 3.287 -> 3.29; net 90 + 8 - 3.29 - 6.50 - 20 = 68.21.
const fx1 = (over) => line({ internal_recipe_name: 'C', actual_sale_price: 100, discount_amount: 10, shipping: 8, taxes: 5, total: 103, cogs_at_sale: 20.00, actual_shipping_cost: 6.50, ...over });
// FF-2 shape: carrier is row 1 (line id '1'); captured 60 + 40 + 8 + 5 = 113; estimate 3.277 + 0.30 -> 3.58.
const ff2 = (o1, o2) => [
    line({ line_item_id: '1', actual_sale_price: 60, shipping: 8, taxes: 5, total: 0, cogs_at_sale: 10, ...o1 }),
    line({ line_item_id: '2', actual_sale_price: 40, total: 113, cogs_at_sale: 10, ...o2 })
];
// eBay shape (FX-8): captured 50; estimate 50 x 0.2388 = 11.94; cap 30% = 15.00. Same shape on web: estimate 1.75, cap 7.50.
const shape50 = (over) => line({ Source: 'eBay', actual_sale_price: 50, total: 50, actual_shipping_cost: 5, cogs_at_sale: 10, ...over });
// FX-7 shape: captured 114; estimate 3.306 + 0.30 -> 3.61; concession 30; pro-rata refunded tax 30 x 6 / 114 = 1.5789 -> 1.58.
const fx7 = (over) => line({ transaction_type: 'Refund', actual_sale_price: 100, shipping: 8, taxes: 6, total: 114, refunded_amount: 30, actual_shipping_cost: 6, cogs_at_sale: 20, ...over });
// FT-6 shape: two rows; captured 100 + 20 + 8 + tax.
const ft6 = (tax, rt1, rt2) => [
    line({ transaction_type: 'Refund', line_item_id: '1', actual_sale_price: 100, shipping: 8, taxes: tax, total: 128 + tax, refunded_amount: 30, actual_shipping_cost: 6, cogs_at_sale: 20, refunded_tax: rt1 }),
    line({ line_item_id: '2', actual_sale_price: 20, total: 0, cogs_at_sale: 5, refunded_tax: rt2 })
];

const B2_FX = {
    'FF-1': () => [fx1({ fee_source: REAL, transaction_fees: 2.75 })],
    'FF-1-balance': () => [fx1({ fee_source: 'shopify_balance_tx', transaction_fees: 2.75 })],
    'FF-1-report': () => [fx1({ fee_source: 'channel_report', transaction_fees: 2.75 })],
    'FF-2': () => ff2({}, { fee_source: REAL, transaction_fees: 3.50 }),
    'FF-3a': () => [fx1({ fee_source: REAL, transaction_fees: -1.00 })],
    'FF-3b-ok': () => [fx1({ fee_source: REAL, transaction_fees: 15.45 })],
    'FF-3b-over': () => [fx1({ fee_source: REAL, transaction_fees: 15.46 })],
    'FF-3c-ebay-ok': () => [shape50({ fee_source: REAL, transaction_fees: 15.00 })],
    'FF-3c-ebay-over': () => [shape50({ fee_source: REAL, transaction_fees: 15.01 })],
    'FF-3c-web-ok': () => [shape50({ Source: 'web', fee_source: REAL, transaction_fees: 7.50 })],
    'FF-3c-web-over': () => [shape50({ Source: 'web', fee_source: REAL, transaction_fees: 7.51 })],
    'FF-3d-conflict': () => ff2({ fee_source: REAL, transaction_fees: 3.00 }, { fee_source: REAL, transaction_fees: 3.50 }),
    'FF-3d-equal': () => ff2({ fee_source: 'shopify_balance_tx', transaction_fees: 3.50 }, { fee_source: REAL, transaction_fees: '3.50' }),
    'FF-3d-zero-and-real': () => ff2({ fee_source: REAL, transaction_fees: 0 }, { fee_source: REAL, transaction_fees: 3.50 }),
    'FF-3e-invalid': () => [fx1({ fee_source: REAL, transaction_fees: 'abc' })],
    'FF-3e-null-fee': () => [fx1({ fee_source: REAL, transaction_fees: null })],
    'FF-3e-hostile': () => [fx1({ fee_source: '<img src=x onerror=alert(1)>', transaction_fees: 2.00 })],
    'FF-3e-case': () => [fx1({ fee_source: 'SHOPIFY_ORDER_TX', transaction_fees: 2.00 })],
    'FF-3e-padded': () => [fx1({ fee_source: ' shopify_order_tx', transaction_fees: 2.00 })],
    'FF-3f': () => [fx1({ fee_source: REAL, transaction_fees: 0 })],
    'FF-4-null': () => [fx1({ fee_source: null, transaction_fees: 2.00 })],
    'FF-4-empty': () => [fx1({ fee_source: '', transaction_fees: 2.00 })],
    'FF-4-estimated': () => [fx1({ fee_source: 'estimated', transaction_fees: 2.00 })],
    'FF-5': () => [fx1({ dbActualPayout: 90, actual_payout: 90 })],
    'FF-6': () => [line({ internal_recipe_name: 'Z', actual_sale_price: 0, total: 0, fee_source: REAL, transaction_fees: 0.50 })],
    'FF-R': () => [fx7({ fee_source: REAL, transaction_fees: 3.00 })],
    'FT-1': () => [fx7({ refunded_tax: 2.50 })],
    'FT-2': () => [fx7({ refunded_tax: 0 })],
    'FT-3a': () => [fx7({ refunded_tax: 9.00 })],
    'FT-3b': () => [fx7({ refunded_tax: 5, refunded_amount: 3 })],
    'FT-4-null': () => [fx7({ refunded_tax: null })],
    'FT-4-empty': () => [fx7({ refunded_tax: '' })],
    'FT-4-negative': () => [fx7({ refunded_tax: -1 })],
    'FT-4-text': () => [fx7({ refunded_tax: 'abc' })],
    'FT-6a': () => ft6(6, 2.50, 4.00),
    'FT-6b': () => ft6(3.50, 2.50, 4.00),
    'FT-6c': () => [fx1({ refunded_tax: 2.00 })]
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
    ...B1_FX,
    ...B2_FX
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

// =====================================================================================================
// Batch 2: real fees, dated fee-rate table, exact refunded tax (plan feat-profit-numbers-fix-pass2.md)
// Cents below are hand-derived from the engine arithmetic (see the shape comments above B2_FX).
// =====================================================================================================
const feeOf = (p) => p.find(r => r.engineParts.isCarrier);

describe('Batch 2 fee source contract (FF fixtures)', () => {
    test('FF-1: a real fee on the carrier row replaces the estimate (98 - 2.75 - 6.50 - 20 = 68.75)', () => {
        const p = run(FX['FF-1']());
        expect(summarize(p)).toMatchObject({ fees: 275, net: 6875, residual: 0 });
        expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Actual', feeSource: 'shopify_order_tx', feeRejected: '' });
    });

    test('FF-1 variants: balance transactions are Actual, a channel report is badged Channel report', () => {
        const b = run(FX['FF-1-balance']());
        expect(summarize(b)).toMatchObject({ fees: 275, net: 6875 });
        expect(feeOf(b).engineParts).toMatchObject({ feeBasis: 'Actual', feeSource: 'shopify_balance_tx', feeRejected: '' });
        const c = run(FX['FF-1-report']());
        expect(summarize(c)).toMatchObject({ fees: 275, net: 6875 });
        expect(feeOf(c).engineParts).toMatchObject({ feeBasis: 'Channel report', feeSource: 'channel_report', feeRejected: '' });
    });

    test('FF-2: a real fee stored on a non-carrier row is used, for both input orders', () => {
        const rows = FX['FF-2']();
        [rows, [...rows].reverse()].forEach(order => {
            const p = run(order);
            expect(summarize(p)).toMatchObject({ fees: 350, gross: 10800, cogs: 2000, net: 8450, residual: 0 });
            const carrier = feeOf(p);
            expect(carrier.line_item_id).toBe('1');
            expect(carrier.fee).toBe(3.5);
            expect(carrier.engineParts).toMatchObject({ feeBasis: 'Actual', feeSource: 'shopify_order_tx', feeRejected: '' });
            const other = p.find(r => !r.engineParts.isCarrier);
            expect(other.fee).toBe(0);
            expect(other.engineParts).toMatchObject({ feeBasis: 'None', feeSource: '', feeRejected: '', taxRefundBasis: 'None' });
        });
    });

    test('FF-3a: a negative real fee is rejected and the estimate is used', () => {
        const p = run(FX['FF-3a']());
        expect(summarize(p)).toMatchObject({ fees: 329, net: 6821, residual: 0 });
        expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Estimated', feeSource: '', feeRejected: 'negative' });
    });

    test('FF-3b: the 15% cap on $103.00 is $15.45 (accepted) and $15.46 is rejected (whole-cent compare)', () => {
        const ok = run(FX['FF-3b-ok']());
        expect(summarize(ok)).toMatchObject({ fees: 1545, net: 5605, residual: 0 });
        expect(feeOf(ok).engineParts).toMatchObject({ feeBasis: 'Actual', feeRejected: '' });
        const over = run(FX['FF-3b-over']());
        expect(summarize(over)).toMatchObject({ fees: 329, net: 6821, residual: 0 });
        expect(feeOf(over).engineParts).toMatchObject({ feeBasis: 'Estimated', feeSource: '', feeRejected: 'over-cap' });
    });

    test('FF-3c: eBay cap is 30% ($15.00 of $50), web cap is 15% ($7.50 of $50)', () => {
        expect(summarize(run(FX['FF-3c-ebay-ok']()))).toMatchObject({ fees: 1500, net: 2000, residual: 0 });
        const eo = run(FX['FF-3c-ebay-over']());
        expect(summarize(eo)).toMatchObject({ fees: 1194, net: 2306, residual: 0 });
        expect(feeOf(eo).engineParts.feeRejected).toBe('over-cap');
        expect(summarize(run(FX['FF-3c-web-ok']()))).toMatchObject({ fees: 750, net: 2750, residual: 0 });
        const wo = run(FX['FF-3c-web-over']());
        expect(summarize(wo)).toMatchObject({ fees: 175, net: 3325, residual: 0 });
        expect(feeOf(wo).engineParts.feeRejected).toBe('over-cap');
    });

    test('FF-3d: two different real fees conflict (estimate 3.58); equal copies are accepted (3.50)', () => {
        const c = run(FX['FF-3d-conflict']());
        expect(summarize(c)).toMatchObject({ fees: 358, net: 8442, residual: 0 });
        expect(feeOf(c).engineParts).toMatchObject({ feeBasis: 'Estimated', feeSource: '', feeRejected: 'conflict' });
        const e = run(FX['FF-3d-equal']());
        expect(summarize(e)).toMatchObject({ fees: 350, net: 8450, residual: 0 });
        expect(feeOf(e).engineParts.feeRejected).toBe('');
        // A real zero next to a real non-zero is not a conflict; the largest value wins.
        const z = run(FX['FF-3d-zero-and-real']());
        expect(summarize(z)).toMatchObject({ fees: 350, net: 8450, residual: 0 });
        expect(feeOf(z).engineParts).toMatchObject({ feeBasis: 'Actual', feeRejected: '' });
    });

    test('FF-3e: a real source with a non-numeric fee is invalid; hostile or wrong-case sources are estimates and never echoed', () => {
        ['FF-3e-invalid', 'FF-3e-null-fee'].forEach(id => {
            const p = run(FX[id]());
            expect(summarize(p)).toMatchObject({ fees: 329, net: 6821, residual: 0 });
            expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Estimated', feeSource: '', feeRejected: 'invalid' });
        });
        ['FF-3e-hostile', 'FF-3e-case', 'FF-3e-padded'].forEach(id => {
            const p = run(FX[id]());
            expect(summarize(p)).toMatchObject({ fees: 329, net: 6821, residual: 0 });
            expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Estimated', feeSource: '', feeRejected: '' });
            expect(JSON.stringify(p[0].engineParts)).not.toMatch(/img|onerror|SHOPIFY/);
        });
    });

    test('FF-3f (pin, Review Focus): a real fee of exactly $0 is accepted as a real zero', () => {
        const p = run(FX['FF-3f']());
        expect(summarize(p)).toMatchObject({ fees: 0, net: 7150, residual: 0 });
        expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Actual', feeSource: 'shopify_order_tx', feeRejected: '' });
    });

    test('FF-4: a stored fee with no real source (NULL, empty, estimated) is ignored, exactly as today', () => {
        ['FF-4-null', 'FF-4-empty', 'FF-4-estimated'].forEach(id => {
            const p = run(FX[id]());
            expect(summarize(p)).toMatchObject({ fees: 329, net: 6821, residual: 0 });
            expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Estimated', feeSource: '', feeRejected: '' });
        });
    });

    test('FF-5 (red first): a stored payout under any key is ignored (old dead branch gave fee 13.00)', () => {
        const p = run(FX['FF-5']());
        expect(summarize(p)).toMatchObject({ fees: 329, net: 6821, residual: 0 });
        expect(feeOf(p).fee).toBe(3.29);
    });

    test('FF-6: a real fee on an order with a $0 captured base is rejected over-cap (documented limitation)', () => {
        const p = run(FX['FF-6']());
        expect(summarize(p)).toMatchObject({ fees: 0, net: 0, residual: 0 });
        expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'None', feeSource: '', feeRejected: 'over-cap' });
    });

    test('FF-R (Q-F4): a refunded order keeps its real fee (79 - (30 - 1.58) = 50.58)', () => {
        const p = run(FX['FF-R']());
        expect(summarize(p)).toMatchObject({ fees: 300, taxRefunded: 158, gross: 7958, net: 5058, residual: 0 });
        expect(feeOf(p).engineParts).toMatchObject({ feeBasis: 'Actual', feeSource: 'shopify_order_tx', taxRefundBasis: 'Estimated' });
    });

    test('an estimated order emits the new keys with their neutral values', () => {
        const p = run(FX['FX-1']());
        expect(p[0].engineParts).toMatchObject({ v: 1, feeBasis: 'Estimated', feeSource: '', feeRejected: '', taxRefundBasis: 'None' });
        const ig = run(FX['FX-6']());
        expect(ig[0].engineParts).toMatchObject({ feeBasis: 'None', feeSource: '', feeRejected: '', taxRefundBasis: 'None' });
    });
});

// ---------- dated fee-rate table ----------
const SEEDS = () => [
    { id: 's1', channel: 'web', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01' },
    { id: 's2', channel: 'ebay', pct_rate: 0.2388, flat_fee: 0, effective_from: '2000-01-01' },
    { id: 's3', channel: 'etsy', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01' },
    { id: 's4', channel: 'tiktok', pct_rate: 0.029, flat_fee: 0.3, effective_from: '2000-01-01' },
    { id: 's5', channel: 'manual', pct_rate: 0, flat_fee: 0, effective_from: '2000-01-01' }
];
// The same seeds typed the way numeric(7,5) / numeric(10,2) text would arrive if serialized as strings.
const SEEDS_TEXT = () => [
    { id: 't1', channel: 'web', pct_rate: '0.02900', flat_fee: '0.30', effective_from: '2000-01-01' },
    { id: 't2', channel: 'ebay', pct_rate: '0.23880', flat_fee: '0.00', effective_from: '2000-01-01' },
    { id: 't3', channel: 'etsy', pct_rate: '0.02900', flat_fee: '0.30', effective_from: '2000-01-01' },
    { id: 't4', channel: 'tiktok', pct_rate: '0.02900', flat_fee: '0.30', effective_from: '2000-01-01' },
    { id: 't5', channel: 'manual', pct_rate: '0.00000', flat_fee: '0.00', effective_from: '2000-01-01' }
];

describe('Batch 2 dated fee-rate table (FR fixtures)', () => {
    test('FR-rate-1: the latest row dated on or before the sale wins; no sale date means the latest row', () => {
        window.channelFeeRatesDB = [...SEEDS(), { id: 'n1', channel: 'web', pct_rate: 0.03, flat_fee: 0.25, effective_from: '2026-06-01' }];
        // 103 x 0.03 + 0.25 = 3.34 -> net 98 - 3.34 - 6.50 - 20 = 68.16
        expect(summarize(run([fx1({ sale_date: '2026-05-31' })]))).toMatchObject({ fees: 329, net: 6821, residual: 0 });
        expect(summarize(run([fx1({ sale_date: '2026-06-01' })]))).toMatchObject({ fees: 334, net: 6816, residual: 0 });
        expect(summarize(run([fx1({ sale_date: '2026-06-01T15:04:05+00:00' })]))).toMatchObject({ fees: 334, net: 6816 });
        expect(summarize(run([fx1({ sale_date: null })]))).toMatchObject({ fees: 334, net: 6816, residual: 0 });
        expect(summarize(run([fx1({})]))).toMatchObject({ fees: 334, net: 6816 });
        // The table is read regardless of row order.
        window.channelFeeRatesDB = [{ id: 'n1', channel: 'web', pct_rate: 0.03, flat_fee: 0.25, effective_from: '2026-06-01' }, ...SEEDS()].reverse();
        expect(summarize(run([fx1({ sale_date: '2026-05-31' })])).fees).toBe(329);
        expect(summarize(run([fx1({ sale_date: '2026-06-02' })])).fees).toBe(334);
    });

    test('FR-rate-1b: the carrier row\'s sale date drives the lookup, for any input order', () => {
        window.channelFeeRatesDB = [...SEEDS(), { id: 'n1', channel: 'web', pct_rate: 0.03, flat_fee: 0.25, effective_from: '2026-06-01' }];
        const rows = ff2({ sale_date: '2026-06-05' }, { sale_date: '2026-05-01' });
        // carrier is row 1 (2026-06-05): 113 x 0.03 + 0.25 = 3.64
        expect(summarize(run(rows)).fees).toBe(364);
        expect(summarize(run([...rows].reverse())).fees).toBe(364);
    });

    test('FR-rate-2: no table, an empty table, or an invalid latest row all fall back to 3.29', () => {
        [undefined, null, [], 'not-an-array', {}].forEach(db => {
            window.channelFeeRatesDB = db;
            expect(summarize(run([fx1({ sale_date: '2026-12-01' })])).fees).toBe(329);
        });
        const bad = [
            { channel: 'web', pct_rate: 2, flat_fee: 0.3, effective_from: '2026-01-01' },
            { channel: 'web', pct_rate: 'abc', flat_fee: 0.3, effective_from: '2026-01-02' },
            { channel: 'web', pct_rate: 0.05, flat_fee: -1, effective_from: '2026-01-03' },
            { channel: 'web', pct_rate: 0.05, flat_fee: 'x', effective_from: '2026-01-04' },
            { channel: 'web', pct_rate: -0.01, flat_fee: 0, effective_from: '2026-01-05' },
            { channel: 'web', pct_rate: null, flat_fee: 0, effective_from: '2026-01-06' },
            { channel: 'web', pct_rate: '', flat_fee: 0, effective_from: '2026-01-07' },
            { channel: 'web', pct_rate: 0.05, flat_fee: null, effective_from: '2026-01-08' },
            { channel: 'web', pct_rate: Infinity, flat_fee: 0, effective_from: '2026-01-09' },
            { channel: 'web', pct_rate: 0.05, flat_fee: 0, effective_from: 'garbage' },
            { channel: 'web', pct_rate: 0.05, flat_fee: 0, effective_from: null },
            null,
            'row'
        ];
        bad.forEach(b => {
            window.channelFeeRatesDB = [...SEEDS(), b];
            expect(summarize(run([fx1({ sale_date: '2026-12-01' })])).fees).toBe(329);
            window.channelFeeRatesDB = [b];
            expect(summarize(run([fx1({ sale_date: '2026-12-01' })])).fees).toBe(329);
        });
        // An invalid latest row is skipped and the previous valid row applies.
        window.channelFeeRatesDB = [...SEEDS(), { channel: 'web', pct_rate: 0.03, flat_fee: 0.25, effective_from: '2026-06-01' }, { channel: 'web', pct_rate: 2, flat_fee: 0, effective_from: '2026-07-01' }];
        expect(summarize(run([fx1({ sale_date: '2026-12-01' })])).fees).toBe(334);
    });

    test('FR-rate-3: an eBay row with a flat fee (13.6% + 0.40 from 2026-12-01)', () => {
        window.channelFeeRatesDB = [...SEEDS(), { id: 'e1', channel: 'ebay', pct_rate: 0.136, flat_fee: 0.40, effective_from: '2026-12-01' }];
        // 50 x 0.136 + 0.40 = 7.20 -> net 50 - 7.20 - 5 - 10 = 27.80
        expect(summarize(run([shape50({ sale_date: '2026-12-05' })]))).toMatchObject({ fees: 720, net: 2780, residual: 0 });
        expect(summarize(run([shape50({ sale_date: '2026-11-30' })]))).toMatchObject({ fees: 1194, net: 2306, residual: 0 });
        // ebay-us is eBay too
        expect(summarize(run([shape50({ Source: 'ebay-us', sale_date: '2026-12-05' })])).fees).toBe(720);
    });

    test('a rate row for one channel never applies to another channel', () => {
        window.channelFeeRatesDB = [{ channel: 'etsy', pct_rate: 0.10, flat_fee: 1, effective_from: '2000-01-01' }];
        expect(summarize(run([fx1({ sale_date: '2026-12-01' })])).fees).toBe(329); // web order: constants
        expect(summarize(run([fx1({ Source: 'Etsy', sale_date: '2026-12-01' })])).fees).toBe(1130); // 10.30 + 1
    });

    test('FR-grid: seeded table, no table and the old inline formula are strictly equal (no tolerance)', () => {
        const oldFormula = (amt, source) => {
            const a = parseFloat(amt) || 0;
            if (a <= 0) return 0;
            const s = source ? String(source).toLowerCase().trim() : 'web';
            if (s.includes('manual')) return 0;
            if (s.includes('ebay')) return a * 0.2388;
            return (a * 0.029) + 0.30;
        };
        const AMTS = [0.01, 1, 9.99, 49.5, 123.45, 1000, 103, 113, 114, 0, -5, '103.00', 'x'];
        const SRCS = [undefined, null, '', 'web', 'eBay', 'ebay-us', 'etsy', 'tiktok', 'manual', 'shopify_draft_order', '3890849', 3890849, ' EBAY ', 'Manual Invoice'];
        const DATES = [undefined, null, '', '2026-12-26', '1999-12-31', '2026-06-01T00:00:00Z'];
        let checked = 0;
        AMTS.forEach(a => SRCS.forEach(s => {
            const expected = oldFormula(a, s);
            window.channelFeeRatesDB = null;
            expect(window.getEngineStripeFee(a, s)).toBe(expected);
            DATES.forEach(d => {
                window.channelFeeRatesDB = null;
                expect(window.getEngineStripeFee(a, s, d)).toBe(expected);
                window.channelFeeRatesDB = SEEDS();
                expect(window.getEngineStripeFee(a, s, d)).toBe(expected);
                window.channelFeeRatesDB = SEEDS_TEXT();
                expect(window.getEngineStripeFee(a, s, d)).toBe(expected);
                checked += 3;
            });
        }));
        expect(checked).toBeGreaterThan(3000);
    });
});

// ---------- exact refunded tax ----------
describe('Batch 2 exact refunded tax (FT fixtures)', () => {
    test('FT-1: refunded_tax 2.50 is used exactly (net 78.39 - 27.50 = 50.89)', () => {
        const p = run(FX['FT-1']());
        expect(summarize(p)).toMatchObject({ taxRefunded: 250, gross: 8050, fees: 361, net: 5089, residual: 0 });
        expect(p[0].engineParts.taxRefundBasis).toBe('Exact');
    });

    test('FT-2: refunded_tax 0 means captured, none refunded', () => {
        const p = run(FX['FT-2']());
        expect(summarize(p)).toMatchObject({ taxRefunded: 0, gross: 7800, net: 4839, residual: 0 });
        expect(p[0].engineParts.taxRefundBasis).toBe('Exact');
    });

    test('FT-3: capped at the order tax and at the concession', () => {
        const a = run(FX['FT-3a']());
        expect(summarize(a)).toMatchObject({ taxRefunded: 600, gross: 8400, net: 5439, residual: 0 });
        expect(a[0].engineParts.taxRefundBasis).toBe('Exact');
        const b = run(FX['FT-3b']());
        expect(summarize(b)).toMatchObject({ taxRefunded: 300, net: 7839, residual: 0 });
    });

    test('FT-4: NULL, empty, negative or text is unknown and the pro-rata line runs unchanged', () => {
        ['FT-4-null', 'FT-4-empty', 'FT-4-negative', 'FT-4-text'].forEach(id => {
            const p = run(FX[id]());
            expect(summarize(p)).toMatchObject({ fees: 361, taxRefunded: 158, gross: 7958, net: 4997, residual: 0 });
            expect(p[0].engineParts.taxRefundBasis).toBe('Estimated');
        });
        const p = run(FX['FX-7']());
        expect(p[0].engineParts.taxRefundBasis).toBe('Estimated');
    });

    test('FT-5: exact 2.50 versus pro-rata 1.58 moves net and Gross by exactly +92 cents', () => {
        const exact = summarize(run(FX['FT-1']()));
        const est = summarize(run(FX['FT-4-null']()));
        expect(exact.net - est.net).toBe(92);
        expect(exact.gross - est.gross).toBe(92);
    });

    test('FT-6: the largest stored value across rows is used, then capped; no concession means None', () => {
        const a = run(FX['FT-6a']());
        expect(summarize(a)).toMatchObject({ taxRefunded: 400, gross: 10200, fees: 419, net: 6681, residual: 0 });
        expect(feeOf(a).engineParts.taxRefundBasis).toBe('Exact');
        expect(summarize(run([...FX['FT-6a']()].reverse()))).toMatchObject({ taxRefunded: 400, net: 6681 });
        const b = run(FX['FT-6b']());
        expect(summarize(b)).toMatchObject({ taxRefunded: 350, gross: 10150, fees: 411, net: 6639, residual: 0 });
        const c = run(FX['FT-6c']());
        expect(summarize(c)).toMatchObject({ taxRefunded: 0, net: 6821, residual: 0 });
        expect(c[0].engineParts.taxRefundBasis).toBe('None');
    });
});

// ---------- Batch 2 seeded property test (own seed; the shared generators above are untouched) ----------
const FEE_SOURCES = [null, undefined, '', 'estimated', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report', 'shopify_order_tx', '<b onmouseover=x>', 'SHOPIFY_ORDER_TX'];
const REAL_SET = new Set(['shopify_order_tx', 'shopify_balance_tx', 'channel_report']);

function feeOrder(rand, n) {
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const money = (max) => Math.round(rand() * max * 100) / 100;
    const rows = randomOrder(rand, n);
    rows.forEach(r => {
        r.order_id = `#F${n}`;
        r.fee_source = pick(FEE_SOURCES);
        r.transaction_fees = pick([null, 0, money(6), money(6), money(40), -1, 'abc']);
        r.actual_payout = rand() < 0.3 ? money(200) : null;
        if (rand() < 0.3) r.dbActualPayout = money(200);
        r.refunded_tax = pick([null, undefined, '', 0, money(10), money(3), -2, 'x']);
    });
    return rows;
}

describe('Batch 2 seeded property test (fee sources, payouts, refunded tax)', () => {
    test('300 seeded orders: permutation-stable, estimates ignore stored values, caps hold, identities hold', () => {
        const rand = mulberry32(20261227);
        const q2 = window.quantizeEngineMoney;
        const c = (x) => Math.round(q2(x) * 100);
        let accepted = 0;
        let realOrders = 0;
        for (let n = 0; n < 300; n++) {
            const rows = feeOrder(rand, n);
            const shuffled = [...rows];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(rand() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            const a = run(rows);
            const b = run(shuffled);
            const byId = new Map(b.map(r => [r.id, rowSignature(r)]));
            a.forEach(r => expect(rowSignature(r)).toEqual(byId.get(r.id)));

            const allIgnore = rows.every(r => r.transaction_type === 'IGNORE');
            expect(a.filter(r => r.engineParts.isCarrier)).toHaveLength(allIgnore ? 0 : 1);

            const s = summarize(a);
            expect(s.captured).toBe(s.charges - s.refunds);

            const hasReal = rows.some(r => REAL_SET.has(r.fee_source));
            if (hasReal) realOrders += 1;
            if (!hasReal) {
                const zeroed = run(rows.map(r => ({ ...r, transaction_fees: 0, actual_payout: 0, dbActualPayout: 0 })));
                const z = new Map(zeroed.map(r => [r.id, rowSignature(r)]));
                a.forEach(r => expect(rowSignature(r)).toEqual(z.get(r.id)));
            }

            a.forEach(r => {
                const ep = r.engineParts;
                expect(['Actual', 'Channel report', 'Estimated', 'None']).toContain(ep.feeBasis);
                expect(['', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report']).toContain(ep.feeSource);
                expect(['', 'invalid', 'negative', 'conflict', 'over-cap']).toContain(ep.feeRejected);
                expect(['Exact', 'Estimated', 'None']).toContain(ep.taxRefundBasis);
                expect(c(ep.taxRefunded)).toBeLessThanOrEqual(c(ep.concession));
                expect(c(ep.taxRefunded)).toBeLessThanOrEqual(c(ep.taxCollected));
                expect(c(ep.taxRefunded)).toBeGreaterThanOrEqual(0);
                if (!ep.isCarrier) expect(ep).toMatchObject({ feeSource: '', feeRejected: '', taxRefundBasis: 'None' });
                if (ep.isCarrier && ep.feeSource !== '') {
                    accepted += 1;
                    // Fee base = sum of line revenue + order shipping + order tax + unspent exchange credit.
                    const base = a.reduce((t, x) => t + x.trueLineCaptured, 0)
                        + Math.max(0, ...rows.map(x => parseFloat(x.shipping || 0)))
                        + Math.max(0, ...rows.map(x => parseFloat(x.taxes || 0)))
                        + ep.exchangeCredit;
                    const pct = String(r.Source).toLowerCase().includes('ebay') ? 30 : 15;
                    expect(c(r.fee) * 100).toBeLessThanOrEqual(c(base) * pct);
                    expect(c(r.fee)).toBeGreaterThanOrEqual(0);
                }
            });
        }
        expect(realOrders).toBeGreaterThan(50);
        expect(accepted).toBeGreaterThan(10);
    });
});

// ---------- PROFIT FORENSICZ Phase 3 Batch 1: order header helpers (plan feat-profit-forensicz-phase-3-pass1.md Step 1a) ----------
// The header helpers are the single JavaScript statement of the order-header rule: each money value is the
// largest value across the order's lines (0 minimum), exactly what runForensicAccounting harvests today.
const HDR_COLUMNS = ['order_id', 'sale_date', 'source', 'shipping_collected', 'tax_collected', 'order_total',
    'outstanding_balance', 'refunded_amount', 'refunded_tax', 'ship_province', 'ship_country', 'written_by', 'updated_at'];

const HDR_FX = {
    'single line': () => [
        line({ order_id: '#H1', line_item_id: '1', actual_sale_price: 50, shipping: 5.5, taxes: 3.25, total: 58.75, sale_date: '2026-03-01', shipping_province: 'Ohio', shipping_country: 'United States' })
    ],
    'two lines, shipping 0 | 6.72 (refund on the second line)': () => [
        line({ order_id: '#H2', line_item_id: '1', actual_sale_price: 60, shipping: 0, taxes: 0, total: 0, refunded_amount: 0 }),
        line({ order_id: '#H2', line_item_id: '2', transaction_type: 'Refund', actual_sale_price: 50, shipping: 6.72, taxes: 9.82, total: 121.53, refunded_amount: 28.6 })
    ],
    'shipping on the second line only': () => [
        line({ order_id: '#H3', line_item_id: '1', actual_sale_price: 80, shipping: 0, total: 95.08 }),
        line({ order_id: '#H3', line_item_id: '2', actual_sale_price: 20, shipping: 10.09, taxes: 1.5, total: 0 })
    ],
    'identical refund on both lines': () => [
        line({ order_id: '#H4', line_item_id: '1', actual_sale_price: 50, total: 100, refunded_amount: 90.37, taxes: 4 }),
        line({ order_id: '#H4', line_item_id: '2', actual_sale_price: 50, total: 100, refunded_amount: 90.37, taxes: 4 })
    ],
    'all-returned order with zero shipping': () => [
        line({ order_id: '#H5', line_item_id: '1', transaction_type: 'Refunded - Restocked', actual_sale_price: 40, total: 40, refunded_amount: 40 }),
        line({ order_id: '#H5', line_item_id: '2', transaction_type: 'Refunded - Restocked', actual_sale_price: 30, total: 0, refunded_amount: 0 })
    ],
    'a line with a NaN / text value': () => [
        line({ order_id: '#H6', line_item_id: '1', actual_sale_price: 30, shipping: 'abc', taxes: NaN, refunded_amount: 'n/a', total: 34.1, refunded_tax: 'x' }),
        line({ order_id: '#H6', line_item_id: '2', actual_sale_price: 10, shipping: 4.1, taxes: 2.2, refunded_amount: 5, total: 0 })
    ],
    'refunded tax present on one line only': () => [
        line({ order_id: '#H7', line_item_id: '1', actual_sale_price: 60, shipping: 6, taxes: 5, total: 71, refunded_amount: 0, refunded_tax: null }),
        line({ order_id: '#H7', line_item_id: '2', actual_sale_price: 20, total: 0, refunded_amount: 20, refunded_tax: 1.23 })
    ],
    'negative values are ignored (0 minimum)': () => [
        line({ order_id: '#H8', line_item_id: '1', actual_sale_price: 25, shipping: -3, taxes: -1, refunded_amount: -2, total: -5, 'Outstanding Balance': -4, refunded_tax: -1 })
    ]
};

describe('Phase 3 order header: deriveOrderHeaderFromRows', () => {
    test('empty or missing input returns null', () => {
        expect(window.deriveOrderHeaderFromRows([])).toBeNull();
        expect(window.deriveOrderHeaderFromRows(null)).toBeNull();
        expect(window.deriveOrderHeaderFromRows(undefined)).toBeNull();
    });

    test('returns whole cents for every money field, largest value across lines', () => {
        const h = window.deriveOrderHeaderFromRows(HDR_FX['two lines, shipping 0 | 6.72 (refund on the second line)']());
        expect(h).toEqual({
            orderId: '#H2', shippingCents: 672, taxCents: 982, refundedAmountCents: 2860, refundedTaxCents: null,
            orderTotalCents: 12153, outstandingBalanceCents: 0,
            saleDate: null, source: 'web', shipProvince: null, shipCountry: null
        });
    });

    test('single line: text fields and money copied', () => {
        const h = window.deriveOrderHeaderFromRows(HDR_FX['single line']());
        expect(h).toMatchObject({ orderId: '#H1', shippingCents: 550, taxCents: 325, orderTotalCents: 5875, saleDate: '2026-03-01', source: 'web', shipProvince: 'Ohio', shipCountry: 'United States' });
    });

    test('NaN / text values are ignored; refunded tax unknown stays null', () => {
        const h = window.deriveOrderHeaderFromRows(HDR_FX['a line with a NaN / text value']());
        expect(h).toMatchObject({ shippingCents: 410, taxCents: 220, refundedAmountCents: 500, orderTotalCents: 3410, refundedTaxCents: null });
        Object.values(h).forEach(v => { if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true); });
    });

    test('refunded tax: largest finite value >= 0, else null', () => {
        expect(window.deriveOrderHeaderFromRows(HDR_FX['refunded tax present on one line only']()).refundedTaxCents).toBe(123);
        expect(window.deriveOrderHeaderFromRows([line({ order_id: '#Z', refunded_tax: 0 })]).refundedTaxCents).toBe(0);
        expect(window.deriveOrderHeaderFromRows([line({ order_id: '#Z', refunded_tax: '2.50' }), line({ order_id: '#Z', refunded_tax: 1 })]).refundedTaxCents).toBe(250);
    });

    test('negative values never go below 0', () => {
        const h = window.deriveOrderHeaderFromRows(HDR_FX['negative values are ignored (0 minimum)']());
        expect(h).toMatchObject({ shippingCents: 0, taxCents: 0, refundedAmountCents: 0, orderTotalCents: 0, outstandingBalanceCents: 0, refundedTaxCents: null });
    });

    test('outstanding balance is the largest across lines', () => {
        const h = window.deriveOrderHeaderFromRows([
            line({ order_id: '#OB', line_item_id: '1', 'Outstanding Balance': 12.345 }),
            line({ order_id: '#OB', line_item_id: '2', 'Outstanding Balance': 7 })
        ]);
        expect(h.outstandingBalanceCents).toBe(1235);
    });

    test('text comes from the first non-empty line in (line_item_id, id) order', () => {
        const rows = [
            line({ order_id: '#T', line_item_id: null, Source: 'ebay', shipping_province: 'Texas', shipping_country: 'US', sale_date: '2026-01-09' }),
            line({ order_id: '#T', line_item_id: '10', Source: 'etsy', shipping_province: 'Ohio', shipping_country: 'United States', sale_date: '2026-01-02' }),
            line({ order_id: '#T', line_item_id: '9', Source: '', shipping_province: '  ', shipping_country: null, sale_date: null })
        ];
        const h = window.deriveOrderHeaderFromRows(rows);
        expect(h).toMatchObject({ source: 'etsy', shipProvince: 'Ohio', shipCountry: 'United States', saleDate: '2026-01-02' });
    });

    test('input order cannot change the result (every fixture, reversed and rotated)', () => {
        Object.values(HDR_FX).forEach(fx => {
            const rows = fx();
            const base = window.deriveOrderHeaderFromRows(rows);
            const rev = window.deriveOrderHeaderFromRows([...rows].reverse());
            const rot = window.deriveOrderHeaderFromRows([...rows.slice(1), rows[0]]);
            expect(rev).toEqual(base);
            expect(rot).toEqual(base);
        });
    });

    test('does not change its input rows', () => {
        const rows = HDR_FX['two lines, shipping 0 | 6.72 (refund on the second line)']();
        const snap = JSON.parse(JSON.stringify(rows));
        window.deriveOrderHeaderFromRows(rows);
        expect(JSON.parse(JSON.stringify(rows))).toEqual(snap);
    });
});

describe('Phase 3 order header: parity with runForensicAccounting', () => {
    const VOID = new Set(['Cancelled', 'IGNORE', 'Partial Refund']);
    const DONOR = new Set(['Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange']);
    const allFixtures = () => ({ ...HDR_FX, ...Object.fromEntries(Object.entries(B1_FX).map(([k, f]) => [`B1 ${k}`, f])) });

    test('carrier shipping, tax, refund, refunded tax and order total equal the header cents', () => {
        let checked = 0;
        Object.entries(allFixtures()).forEach(([name, fx]) => {
            const rows = fx();
            const h = window.deriveOrderHeaderFromRows(rows);
            const out = run(rows);
            const carrier = out.find(r => r.engineParts.isCarrier);
            // rawOrderTotal (largest line total) is on every row, carrier or not.
            out.forEach(r => expect([name, cents(window.quantizeEngineMoney(r.rawOrderTotal))]).toEqual([name, h.orderTotalCents]));
            if (!carrier) return;
            const ep = carrier.engineParts;
            if (!VOID.has(carrier.transaction_type || 'Standard')) {
                expect([name, cents(ep.shipCollected)]).toEqual([name, h.shippingCents]);
                expect([name, cents(ep.taxCollected)]).toEqual([name, h.taxCents]);
            }
            // The concession is the refund minus credit / voided money, never above the header refund.
            expect(cents(ep.concession)).toBeLessThanOrEqual(h.refundedAmountCents);
            const plain = rows.every(r => !VOID.has(r.transaction_type || 'Standard') && !DONOR.has(r.transaction_type || 'Standard'));
            if (plain) expect([name, cents(ep.concession)]).toEqual([name, h.refundedAmountCents]);
            if (ep.taxRefundBasis === 'Exact') {
                expect(cents(ep.taxRefunded)).toBe(Math.min(h.refundedTaxCents, cents(ep.concession), cents(ep.taxCollected)));
            }
            if (ep.taxRefundBasis === 'Estimated') expect(h.refundedTaxCents).toBeNull();
            checked += 1;
        });
        expect(checked).toBeGreaterThan(20);
    });

    test('refunded tax present on one line only is used exactly by the engine and the header', () => {
        const rows = HDR_FX['refunded tax present on one line only']();
        const carrier = run(rows).find(r => r.engineParts.isCarrier);
        expect(carrier.engineParts.taxRefundBasis).toBe('Exact');
        expect(cents(carrier.engineParts.taxRefunded)).toBe(window.deriveOrderHeaderFromRows(rows).refundedTaxCents);
    });
});

describe('Phase 3 order header: buildSalesOrderHeaderPayloads', () => {
    const NOW = '2026-12-28T12:00:00.000Z';

    test('groups lines by order_id: one payload per order, exact columns, csv_import', () => {
        const rows = [
            ...HDR_FX['two lines, shipping 0 | 6.72 (refund on the second line)'](),
            ...HDR_FX['refunded tax present on one line only']()
        ];
        const out = window.buildSalesOrderHeaderPayloads(rows, NOW);
        expect(out).toHaveLength(2);
        const byId = Object.fromEntries(out.map(p => [p.order_id, p]));
        expect(byId['#H2']).toEqual({
            order_id: '#H2', sale_date: null, source: 'web',
            shipping_collected: 6.72, tax_collected: 9.82, order_total: 121.53, outstanding_balance: 0,
            refunded_amount: 28.6, ship_province: null, ship_country: null,
            written_by: 'csv_import', updated_at: NOW
        });
        expect(byId['#H7'].refunded_tax).toBe(1.23);
        expect(Object.keys(byId['#H7']).sort()).toEqual([...HDR_COLUMNS].sort());
    });

    test('unknown refunded tax leaves the key out', () => {
        const [p] = window.buildSalesOrderHeaderPayloads(HDR_FX['single line'](), NOW);
        expect(Object.prototype.hasOwnProperty.call(p, 'refunded_tax')).toBe(false);
    });

    test('never an id, never a hash column, never a key outside the table columns', () => {
        const rows = HDR_FX['single line']().map(r => ({ ...r, customer_email_hash: 'h', shipping_name_hash: 'n', engineParts: { v: 1 } }));
        const out = window.buildSalesOrderHeaderPayloads(rows, NOW);
        out.forEach(p => {
            expect(p).not.toHaveProperty('id');
            Object.keys(p).forEach(k => {
                expect(HDR_COLUMNS).toContain(k);
                expect(k).not.toMatch(/hash/);
            });
        });
    });

    test('text fields are cut to 64 characters; a bad date becomes null', () => {
        const long = 'P'.repeat(80);
        const [p] = window.buildSalesOrderHeaderPayloads([line({ order_id: '#L', Source: long, shipping_province: long, shipping_country: long, sale_date: 'not a date' })], NOW);
        expect(p.source).toHaveLength(64);
        expect(p.ship_province).toHaveLength(64);
        expect(p.ship_country).toHaveLength(64);
        expect(p.sale_date).toBeNull();
    });

    test('a timestamp-shaped sale date keeps its date part', () => {
        const [p] = window.buildSalesOrderHeaderPayloads([line({ order_id: '#D', sale_date: '2026-05-04T10:00:00Z' })], NOW);
        expect(p.sale_date).toBe('2026-05-04');
    });

    test('updated_at defaults to an ISO timestamp', () => {
        const [p] = window.buildSalesOrderHeaderPayloads(HDR_FX['single line']());
        expect(typeof p.updated_at).toBe('string');
        expect(new Date(p.updated_at).toISOString()).toBe(p.updated_at);
    });

    test('rows without an order id, or an order id over 64 characters, are skipped; empty input gives []', () => {
        expect(window.buildSalesOrderHeaderPayloads([line({ order_id: '' }), line({ order_id: null }), line({ order_id: 'x'.repeat(65) })], NOW)).toEqual([]);
        expect(window.buildSalesOrderHeaderPayloads([], NOW)).toEqual([]);
        expect(window.buildSalesOrderHeaderPayloads(null, NOW)).toEqual([]);
    });

    test('an order with a money value above the 10,000,000 limit is skipped (the lines stay the source)', () => {
        const out = window.buildSalesOrderHeaderPayloads([line({ order_id: '#BIG', total: 20000000 }), ...HDR_FX['single line']()], NOW);
        expect(out.map(p => p.order_id)).toEqual(['#H1']);
    });

    test('money values are dollars at 2 decimals equal to the derived cents', () => {
        Object.values(HDR_FX).forEach(fx => {
            const rows = fx();
            const h = window.deriveOrderHeaderFromRows(rows);
            const [p] = window.buildSalesOrderHeaderPayloads(rows, NOW);
            expect(cents(p.shipping_collected)).toBe(h.shippingCents);
            expect(cents(p.tax_collected)).toBe(h.taxCents);
            expect(cents(p.refunded_amount)).toBe(h.refundedAmountCents);
            expect(cents(p.order_total)).toBe(h.orderTotalCents);
            expect(cents(p.outstanding_balance)).toBe(h.outstandingBalanceCents);
        });
    });
});

describe('Phase 3 order header: commitSalesOrderHeaders', () => {
    const NOW = '2026-12-28T12:00:00.000Z';
    const payloads = (n) => Array.from({ length: n }, (_v, i) => ({
        order_id: `#C${i}`, sale_date: null, source: 'web', shipping_collected: 0, tax_collected: 0, order_total: 0,
        outstanding_balance: 0, refunded_amount: 0, ship_province: null, ship_country: null, written_by: 'csv_import', updated_at: NOW
    }));
    const mockClient = (results) => {
        const calls = [];
        const tables = [];
        let i = 0;
        const client = {
            from: jest.fn((table) => {
                tables.push(table);
                return {
                    upsert: jest.fn(async (chunk, opts) => {
                        calls.push({ chunk, opts });
                        const r = results[i++];
                        if (r instanceof Error) throw r;
                        return r || { data: null, error: null };
                    }),
                    delete: jest.fn(() => { throw new Error('delete must never be called'); }),
                    insert: jest.fn(() => { throw new Error('insert must never be called'); }),
                    update: jest.fn(() => { throw new Error('update must never be called'); })
                };
            })
        };
        return { client, calls, tables };
    };

    test('chunks of 200, insert-if-absent on order_id, only sales_orders', async () => {
        const { client, calls, tables } = mockClient([]);
        const res = await window.commitSalesOrderHeaders(client, payloads(450));
        expect(res).toEqual({ ok: true, written: 450 });
        expect(calls.map(c => c.chunk.length)).toEqual([200, 200, 50]);
        calls.forEach(c => expect(c.opts).toEqual({ onConflict: 'order_id', ignoreDuplicates: true }));
        expect(new Set(tables)).toEqual(new Set(['sales_orders']));
    });

    test('an empty list never calls the client', async () => {
        const { client } = mockClient([]);
        expect(await window.commitSalesOrderHeaders(client, [])).toEqual({ ok: true, written: 0 });
        expect(await window.commitSalesOrderHeaders(client, null)).toEqual({ ok: true, written: 0 });
        expect(client.from).not.toHaveBeenCalled();
    });

    test('an error object resolves { ok: false, error } and stops; never throws', async () => {
        const err = { message: 'permission denied', code: '42501' };
        const { client, calls } = mockClient([{ data: null, error: null }, { data: null, error: err }]);
        const res = await window.commitSalesOrderHeaders(client, payloads(450));
        expect(res).toEqual({ ok: false, written: 200, error: err });
        expect(calls).toHaveLength(2);
    });

    test('a thrown client error resolves { ok: false } and does not throw', async () => {
        const boom = new Error('network down');
        const { client } = mockClient([boom]);
        const res = await window.commitSalesOrderHeaders(client, payloads(3));
        expect(res.ok).toBe(false);
        expect(res.written).toBe(0);
        expect(res.error).toBe(boom);
    });

    test('a missing client resolves { ok: false } without throwing', async () => {
        const res = await window.commitSalesOrderHeaders(null, payloads(1));
        expect(res.ok).toBe(false);
        expect(res.written).toBe(0);
    });

    test('a payload key outside the table columns is refused before any write', async () => {
        const { client } = mockClient([]);
        const bad = payloads(2);
        bad[1].id = 'abc';
        const res = await window.commitSalesOrderHeaders(client, bad);
        expect(res.ok).toBe(false);
        expect(client.from).not.toHaveBeenCalled();
    });
});

// ---------- PROFIT FORENSICZ Phase 3 Batch 2: the engine reads the order header (plan feat-profit-forensicz-phase-3-pass2.md) ----------
// Only the live pass passes a header (opts.header = { shipping, tax, refunded, refundedTax } in dollars;
// refundedTax null = unknown). A header is used only when it is usable and the order has a carrier; when it
// agrees with the line maxima in whole cents nothing moves. Expected values below are computed by hand.
describe('Phase 3 Batch 2: engine reads the order header', () => {
    const normHeader = (rows) => {
        const h = window.deriveOrderHeaderFromRows(rows);
        return {
            shipping: h.shippingCents / 100,
            tax: h.taxCents / 100,
            refunded: h.refundedAmountCents / 100,
            refundedTax: h.refundedTaxCents === null ? null : h.refundedTaxCents / 100
        };
    };
    const runH = (rows, header) => window.runForensicAccounting(rows.map(r => ({ ...r })), { header });
    const PART_NUMS = ['cogsLine', 'productSales', 'discount', 'shipCollected', 'taxCollected', 'taxRefunded', 'exchangeCredit', 'concession', 'postageInNet', 'carrierTier'];
    /** Per-row whole-cent view of every money output the plan pins. */
    const centView = (out) => out.map(r => ({
        net: cents(r.net), fee: cents(r.fee), cogs: cents(r.cogs), actShipCost: cents(r.actShipCost),
        engineGrossCaptured: cents(r.engineGrossCaptured),
        applied_order_refund: r.applied_order_refund === undefined ? 'absent' : cents(r.applied_order_refund),
        parts: Object.fromEntries(PART_NUMS.map(k => [k, cents(r.engineParts[k])])),
        keys: Object.keys(r).sort().join(',')
    }));
    const hdrRow = (orderId, over) => ({
        id: `hdr-${orderId}`, order_id: orderId, shipping_collected: 6.72, tax_collected: 1.5, refunded_amount: 0,
        refunded_tax: null, written_by: 'backfill', updated_at: '2026-12-28T00:00:00Z', ...over
    });
    const loadHeaders = (rows) => window.applySalesOrderHeadersResult({ data: rows, error: null }, window.beginSalesOrderHeaderLoad());

    beforeEach(() => {
        // Fresh header store for every test: an empty load clears the map and every stale mark.
        loadHeaders([]);
    });

    test('1. header-on equals header-off over every fixture (given and reversed order, no new key)', () => {
        const all = { ...FX, ...HDR_FX, ...Object.fromEntries(Object.entries(B1_FX).map(([k, f]) => [`B1 ${k}`, f])) };
        let checked = 0;
        Object.entries(all).forEach(([name, fx]) => {
            const rows = fx();
            const header = normHeader(rows);
            [rows, [...rows].reverse()].forEach(input => {
                const off = run(input);
                const on = runH(input, header);
                expect([name, centView(on)]).toEqual([name, centView(off)]);
                expect([name, on]).toEqual([name, off]);
            });
            checked += 1;
        });
        expect(checked).toBeGreaterThan(60);
    });

    test('2. IGNORE-only order with a non-zero header stays 0', () => {
        const rows = FX['FX-6']();
        const header = { shipping: 6.72, tax: 7.15, refunded: 90.37, refundedTax: 7.15 };
        const off = run(rows);
        const on = runH(rows, header);
        expect(on).toEqual(off);
        expect(on[0].net).toBe(0);
        expect(on[0].engineParts).toMatchObject({ shipCollected: 0, taxCollected: 0, concession: 0, taxRefunded: 0, isCarrier: false });
        expect(on[0].applied_order_refund).toBeUndefined();
    });

    test('3. an order that mixes a voided line and a revenue line keeps the voided-refund subtraction', () => {
        const rows = B1_FX['FX-D19a-6']();
        const header = normHeader(rows);
        expect(header.refunded).toBe(50); // the voided line's value
        const off = run(rows);
        const on = runH(rows, header);
        const conc = (out) => out.find(r => r.engineParts.isCarrier).engineParts.concession;
        expect(conc(off)).toBe(0);
        expect(conc(on)).toBe(0);
        expect(on).toEqual(off);
    });

    test('4. unusable headers fall back to lines (ignored whole)', () => {
        const rows = FX['FX-7']();
        const off = run(rows);
        // Every other field disagrees with the lines, so a partly-used header would move a number.
        const good = { shipping: 20, tax: 10, refunded: 50, refundedTax: 1 };
        const missingTax = { ...good };
        delete missingTax.tax;
        const missingRt = { ...good };
        delete missingRt.refundedTax;
        const bad = [
            { ...good, shipping: -1 },
            { ...good, tax: NaN },
            { ...good, refunded: '30' },
            { ...good, shipping: 10000000.01 },
            { ...good, tax: Infinity },
            { ...good, refundedTax: -1 },
            { ...good, refundedTax: '1' },
            missingTax,
            missingRt,
            null,
            undefined,
            [20, 10, 50, 1],
            'header'
        ];
        bad.forEach((h, i) => {
            expect([i, window.isUsableSalesOrderHeader(h)]).toEqual([i, false]);
            expect([i, runH(rows, h)]).toEqual([i, off]);
        });
        // A bad options argument is ignored too.
        [null, 'x', 5, {}, { header: null }].forEach(o => {
            expect(window.runForensicAccounting(rows.map(r => ({ ...r })), o)).toEqual(off);
        });
        expect(window.isUsableSalesOrderHeader(good)).toBe(true);
        expect(window.isUsableSalesOrderHeader({ ...good, shipping: 10000000, refundedTax: null })).toBe(true);
        expect(runH(rows, good)).not.toEqual(off); // the same header, valid, is read
    });

    test('5. NULL refunded tax falls back to lines; a known 0 is a known zero', () => {
        // Lines carry a stored refunded tax of 2.50 (FT-1 shape): NULL in the header keeps it.
        const rowsKnown = B2_FX['FT-1']();
        const offK = run(rowsKnown);
        const onK = runH(rowsKnown, { shipping: 8, tax: 6, refunded: 30, refundedTax: null });
        const carrier = (out) => out.find(r => r.engineParts.isCarrier).engineParts;
        expect(carrier(onK)).toMatchObject({ taxRefundBasis: 'Exact', taxRefunded: 2.5 });
        expect(onK).toEqual(offK);
        // Lines unknown (FT-4 shape): header-off is the estimate 30 x 6 / 114 -> 1.58; header 0 is exact 0.
        const rowsUnknown = B2_FX['FT-4-null']();
        expect(carrier(run(rowsUnknown))).toMatchObject({ taxRefundBasis: 'Estimated', taxRefunded: 1.58 });
        const onZero = runH(rowsUnknown, { shipping: 8, tax: 6, refunded: 30, refundedTax: 0 });
        expect(carrier(onZero)).toMatchObject({ taxRefundBasis: 'Exact', taxRefunded: 0 });
    });

    test('6. a disagreeing header wins (the deliberate world)', () => {
        // Carrier: price 100, discount 10, shipping 8, tax 5, total 103, COGS 20, label 6.50, stored REAL fee 2.75.
        // Second line: price 20, COGS 5. Header: shipping +5.00, tax +1.00, refund +10.00 against the lines.
        const rows = [
            line({ order_id: '#W', line_item_id: '1', actual_sale_price: 100, discount_amount: 10, shipping: 8, taxes: 5, total: 103, cogs_at_sale: 20, actual_shipping_cost: 6.50, fee_source: REAL, transaction_fees: 2.75 }),
            line({ order_id: '#W', line_item_id: '2', actual_sale_price: 20, total: 0, cogs_at_sale: 5 })
        ];
        const off = run(rows);
        // Header-off by hand: carrier net 90 + 8 - 2.75 - 6.50 - 20 = 68.75; gross 90 + 8 + 5 = 103; second line net 20 - 5 = 15.
        expect(cents(off[0].net)).toBe(6875);
        expect(cents(off[0].engineGrossCaptured)).toBe(10300);
        expect(off[0].applied_order_refund).toBeUndefined();

        // Known refunded tax 0.50 in the header (lines unknown): Exact min(0.50, 10, 6) = 0.50.
        const on = runH(rows, { shipping: 13, tax: 6, refunded: 10, refundedTax: 0.5 });
        const c = on[0];
        expect(c.engineParts).toMatchObject({ isCarrier: true, shipCollected: 13, taxCollected: 6, concession: 10, taxRefunded: 0.5, taxRefundBasis: 'Exact' });
        expect(c.applied_order_refund).toBe(10);
        expect(cents(c.fee)).toBe(275); // stored real fee: cap 15% of (90 + 20 + 13 + 6) = 19.35, accepted
        // Gross shifts by exactly +5.00 + 1.00 - 10.00: 103 - 4 = 99.
        expect(cents(c.engineGrossCaptured)).toBe(10300 + 500 + 100 - 1000);
        // Carrier net shifts by the shipping difference minus the concession's non-tax share: 68.75 + 5 - (10 - 0.50) = 64.25.
        expect(cents(c.net)).toBe(6875 + 500 - (1000 - 50));
        // The non-carrier line is unchanged.
        expect(centView([on[1]])).toEqual(centView([off[1]]));
        expect(cents(on[1].net)).toBe(1500);
        // No new key: the only extra key is the existing concession key, present on any refunded order.
        expect(Object.keys(c).filter(k => k !== 'applied_order_refund').sort()).toEqual(Object.keys(off[0]).sort());
        const refundedByLines = run(rows.map((r, i) => (i === 0 ? { ...r, refunded_amount: 10 } : r)));
        expect(Object.keys(c).sort()).toEqual(Object.keys(refundedByLines[0]).sort());

        // Unknown refunded tax in the header and on the lines: pro-rata estimate 10 x 6 / 129 = 0.4651 -> 0.47.
        const onEst = runH(rows, { shipping: 13, tax: 6, refunded: 10, refundedTax: null });
        expect(onEst[0].engineParts).toMatchObject({ taxRefunded: 0.47, taxRefundBasis: 'Estimated' });
        expect(cents(onEst[0].net)).toBe(6875 + 500 - (1000 - 47));
    });

    test('7. the header applies only with a carrier', () => {
        // All IGNORE (no carrier): case 2. Tier-4 voided carrier: shipping and tax stay out, as today.
        const rows = [line({ order_id: '#V', transaction_type: 'Cancelled', actual_sale_price: 50, shipping: 5, taxes: 2, total: 0, refunded_amount: 50, cogs_at_sale: 10 })];
        const off = run(rows);
        const on = runH(rows, { shipping: 9, tax: 3, refunded: 50, refundedTax: null });
        [off, on].forEach(out => {
            expect(out[0].engineParts).toMatchObject({ isCarrier: true, carrierTier: 4, shipCollected: 0, taxCollected: 0 });
        });
        const ignoreOnly = FX['FX-6']();
        expect(runH(ignoreOnly, { shipping: 9, tax: 3, refunded: 50, refundedTax: null })).toEqual(run(ignoreOnly));
    });

    test('8. shipping on a non-carrier line: a matching header moves no line net', () => {
        const rows = HDR_FX['two lines, shipping 0 | 6.72 (refund on the second line)']();
        const off = run(rows);
        const on = runH(rows, normHeader(rows));
        expect(on.map(r => cents(r.net))).toEqual(off.map(r => cents(r.net)));
        expect(on).toEqual(off);
    });

    test('9. stale marks', () => {
        loadHeaders([hdrRow('#1'), hdrRow('#2')]);
        expect(window.getUsableSalesOrderHeader('#1')).toMatchObject({ shipping: 6.72, tax: 1.5, refunded: 0, refundedTax: null });
        expect(window.isUsableSalesOrderHeader(window.getUsableSalesOrderHeader('#1'))).toBe(true);
        window.markSalesOrderHeaderStale('#1');
        expect(window.getUsableSalesOrderHeader('#1')).toBeNull();
        expect(window.getUsableSalesOrderHeader('#2')).not.toBeNull();
        expect(() => {
            window.markSalesOrderHeaderStale(42);
            window.markSalesOrderHeaderStale(null);
            window.markSalesOrderHeaderStale(undefined);
            window.markSalesOrderHeaderStale({ id: '#2' });
        }).not.toThrow();
        expect(window.getUsableSalesOrderHeader('#2')).not.toBeNull();
        window.markAllSalesOrderHeadersStale();
        expect(window.getUsableSalesOrderHeader('#1')).toBeNull();
        expect(window.getUsableSalesOrderHeader('#2')).toBeNull();
        expect(window.getUsableSalesOrderHeader(42)).toBeNull();
    });

    test('10. a load racing a line event keeps the mark', () => {
        loadHeaders([hdrRow('#X'), hdrRow('#Y')]);
        window.markSalesOrderHeaderStale('#Y'); // marked BEFORE the load starts: cleared by the apply
        const token = window.beginSalesOrderHeaderLoad();
        window.markSalesOrderHeaderStale('#X'); // a line event arrives DURING the fetch: kept
        window.applySalesOrderHeadersResult({ data: [hdrRow('#X'), hdrRow('#Y')], error: null }, token);
        expect(window.getUsableSalesOrderHeader('#X')).toBeNull();
        expect(window.getUsableSalesOrderHeader('#Y')).not.toBeNull();
        // Same for the all-stale mark.
        const t2 = window.beginSalesOrderHeaderLoad();
        window.markAllSalesOrderHeadersStale();
        window.applySalesOrderHeadersResult({ data: [hdrRow('#Y')], error: null }, t2);
        expect(window.getUsableSalesOrderHeader('#Y')).toBeNull();
        loadHeaders([hdrRow('#Y')]);
        expect(window.getUsableSalesOrderHeader('#Y')).not.toBeNull();
    });

    test('11. apply semantics: error, empty, invalid rows dropped whole, changed flag', () => {
        const first = loadHeaders([hdrRow('#1'), hdrRow('#2')]);
        expect(first).toMatchObject({ status: 'ok', count: 2, dropped: 0, changed: true });
        expect(window.salesOrderHeadersStatus).toBe('ok');

        const err = window.applySalesOrderHeadersResult({ data: null, error: { message: 'denied' } }, window.beginSalesOrderHeaderLoad());
        expect(err).toMatchObject({ status: 'error', count: 0, changed: true });
        expect(window.salesOrderHeadersStatus).toBe('error');
        expect(window.salesOrderHeadersDB.size).toBe(0);
        expect(window.getUsableSalesOrderHeader('#1')).toBeNull();
        [undefined, null, 'x', { data: 'rows', error: null }].forEach(bad => {
            expect(window.applySalesOrderHeadersResult(bad, window.beginSalesOrderHeaderLoad()).status).toBe('error');
        });

        expect(loadHeaders([])).toMatchObject({ status: 'empty', count: 0 });
        expect(window.salesOrderHeadersStatus).toBe('empty');

        const mixed = loadHeaders([
            hdrRow('#1'),
            hdrRow('#2', { shipping_collected: -1 }),
            hdrRow('#3', { tax_collected: 'abc' }),
            hdrRow('#4', { refunded_tax: -2 }),
            hdrRow('#5', { refunded_amount: 10000000.01 }),
            hdrRow(42),
            hdrRow(''),
            null,
            hdrRow('#6', { shipping_collected: '4.10', refunded_tax: '0.00' })
        ]);
        expect(mixed).toMatchObject({ status: 'ok', count: 2, dropped: 7 });
        expect(window.getUsableSalesOrderHeader('#2')).toBeNull();
        expect(window.getUsableSalesOrderHeader('#6')).toMatchObject({ shipping: 4.1, refundedTax: 0 });

        const a = loadHeaders([hdrRow('#1'), hdrRow('#2')]);
        expect(a.changed).toBe(true);
        expect(loadHeaders([hdrRow('#2'), hdrRow('#1')]).changed).toBe(false); // row order does not matter
        expect(loadHeaders([hdrRow('#1'), hdrRow('#2', { tax_collected: 1.51 })]).changed).toBe(true);
    });

    test('12. paging past 1000 rows: every header once, only the 8 columns, only sales_orders', async () => {
        const makeClient = (total, cap, failOnPage) => {
            const all = Array.from({ length: total }, (_v, i) => hdrRow(`#${String(i + 1).padStart(5, '0')}`, { id: `h${i}` }));
            const tables = [];
            const selects = [];
            let pages = 0;
            const client = {
                from: jest.fn((table) => {
                    tables.push(table);
                    const st = { after: null, limit: Infinity };
                    const q = {
                        select: (cols) => { selects.push(cols); return q; },
                        gt: (col, key) => { expect(col).toBe('order_id'); st.after = key; return q; },
                        order: (col, o) => { expect(col).toBe('order_id'); expect(o).toEqual({ ascending: true }); return q; },
                        limit: (n) => {
                            pages += 1;
                            if (failOnPage && pages === failOnPage) return Promise.resolve({ data: null, error: { message: 'page failed' } });
                            const rows = all.filter(r => st.after === null || r.order_id > st.after).slice(0, Math.min(n, cap));
                            return Promise.resolve({ data: rows, error: null });
                        }
                    };
                    return q;
                })
            };
            return { client, tables, selects };
        };
        for (const cap of [1000, 600]) {
            const { client, tables, selects } = makeClient(2500, cap);
            const res = await window.fetchAllSalesOrderHeaders(client);
            expect(res.error).toBeNull();
            expect(res.data).toHaveLength(2500);
            expect(new Set(res.data.map(r => r.order_id)).size).toBe(2500);
            expect(new Set(tables)).toEqual(new Set(['sales_orders']));
            selects.forEach(s => {
                expect(s.split(',').map(c => c.trim()).sort()).toEqual(
                    ['id', 'order_id', 'shipping_collected', 'tax_collected', 'refunded_amount', 'refunded_tax', 'written_by', 'updated_at'].sort());
            });
        }
        const failing = makeClient(2500, 1000, 2);
        const bad = await window.fetchAllSalesOrderHeaders(failing.client);
        expect(bad.data).toBeNull();
        expect(bad.error).toBeTruthy();
        const throwing = { from: () => { throw new Error('network down'); } };
        await expect(window.fetchAllSalesOrderHeaders(throwing)).resolves.toMatchObject({ data: null });
        await expect(window.fetchAllSalesOrderHeaders(null)).resolves.toMatchObject({ data: null });
    });

    test('13. invalidate marks stale first, deletes only sales_orders rows in chunks of 200, never throws', async () => {
        const makeClient = (results) => {
            const tables = [];
            const calls = [];
            let i = 0;
            let staleAtCall = null;
            const client = {
                from: jest.fn((table) => {
                    tables.push(table);
                    return {
                        delete: () => ({
                            in: async (col, ids) => {
                                if (staleAtCall === null) staleAtCall = window.getUsableSalesOrderHeader('#1') === null;
                                calls.push({ col, ids });
                                const r = results[i++];
                                if (r instanceof Error) throw r;
                                return r || { data: null, error: null };
                            }
                        }),
                        upsert: () => { throw new Error('upsert must never be called'); },
                        insert: () => { throw new Error('insert must never be called'); },
                        update: () => { throw new Error('update must never be called'); },
                        select: () => { throw new Error('select must never be called'); }
                    };
                })
            };
            return { client, tables, calls, staleFirst: () => staleAtCall };
        };

        loadHeaders([hdrRow('#1'), hdrRow('#2')]);
        const ok = makeClient([]);
        await expect(window.invalidateSalesOrderHeaders(ok.client, ['#1'])).resolves.toMatchObject({ ok: true, deleted: 1 });
        expect(ok.calls).toEqual([{ col: 'order_id', ids: ['#1'] }]);
        expect(ok.staleFirst()).toBe(true);
        expect(new Set(ok.tables)).toEqual(new Set(['sales_orders']));
        expect(window.salesOrderHeadersDB.has('#1')).toBe(false);
        expect(window.getUsableSalesOrderHeader('#2')).not.toBeNull();

        const many = makeClient([]);
        const ids = Array.from({ length: 450 }, (_v, i) => `#M${i}`);
        await expect(window.invalidateSalesOrderHeaders(many.client, ids)).resolves.toMatchObject({ ok: true, deleted: 450 });
        expect(many.calls.map(c => c.ids.length)).toEqual([200, 200, 50]);

        loadHeaders([hdrRow('#1'), hdrRow('#2')]);
        const failing = makeClient([{ data: null, error: { message: 'denied' } }]);
        const res = await window.invalidateSalesOrderHeaders(failing.client, ['#1']);
        expect(res.ok).toBe(false);
        expect(window.salesOrderHeadersDB.has('#1')).toBe(true); // kept in the map ...
        expect(window.getUsableSalesOrderHeader('#1')).toBeNull(); // ... but marked stale

        loadHeaders([hdrRow('#1')]);
        const throwing = makeClient([new Error('network down')]);
        await expect(window.invalidateSalesOrderHeaders(throwing.client, ['#1'])).resolves.toMatchObject({ ok: false });
        expect(window.getUsableSalesOrderHeader('#1')).toBeNull();
        await expect(window.invalidateSalesOrderHeaders({ from: () => { throw new Error('x'); } }, ['#1'])).resolves.toMatchObject({ ok: false });
        await expect(window.invalidateSalesOrderHeaders(null, ['#1'])).resolves.toMatchObject({ ok: false });
        await expect(window.invalidateSalesOrderHeaders(ok.client, [])).resolves.toMatchObject({ ok: true, deleted: 0 });
    });

    test('14. diffLedgerOrderIds: added, removed and changed lines; order independent', () => {
        const a = line({ order_id: '#A', line_item_id: '1', total: 10 });
        const b = line({ order_id: '#B', line_item_id: '1', total: 20 });
        const c = line({ order_id: '#C', line_item_id: '1', total: 30 });
        const d = line({ order_id: '#D', line_item_id: '1', total: 40 });
        const current = [a, b, c];
        expect(window.diffLedgerOrderIds(current, current.map(r => ({ ...r })))).toEqual([]);
        expect(window.diffLedgerOrderIds(current, [c, a, b].map(r => ({ ...r })))).toEqual([]);
        const fetched = [{ ...a }, { ...b, shipping: 7 }, { ...d }]; // b changed, c removed, d added
        expect([...window.diffLedgerOrderIds(current, fetched)].sort()).toEqual(['#B', '#C', '#D']);
        expect([...window.diffLedgerOrderIds([...current].reverse(), [...fetched].reverse())].sort()).toEqual(['#B', '#C', '#D']);
        // A line that moves to another order flags both orders.
        expect([...window.diffLedgerOrderIds([a], [{ ...a, order_id: '#Z' }])].sort()).toEqual(['#A', '#Z']);
        expect(window.diffLedgerOrderIds(null, undefined)).toEqual([]);
    });

    test('15. the drift check compares the header with the line maxima', () => {
        const ignoreRows = [line({ order_id: '#I', transaction_type: 'IGNORE', actual_sale_price: 50, shipping: 6.72, taxes: 7.15, total: 55, refunded_amount: 90.37, refunded_tax: 7.15 })];
        const stdRows = [line({ order_id: '#S', actual_sale_price: 50, shipping: 5, taxes: 2, total: 57 })];
        const rtRows = [line({ order_id: '#R', actual_sale_price: 50, shipping: 5, taxes: 2, total: 57, refunded_amount: 10, refunded_tax: 0.5 })];
        const groups = { '#I': ignoreRows, '#S': stdRows, '#R': rtRows, '#N': [line({ order_id: '#N', total: 9 })] };
        loadHeaders([
            // The all-IGNORE order: the engine reports 0, the header equals the line maxima -> not drift.
            hdrRow('#I', { shipping_collected: 6.72, tax_collected: 7.15, refunded_amount: 90.37, refunded_tax: 7.15 }),
            hdrRow('#S', { shipping_collected: 5.01, tax_collected: 2 }), // 1 cent off -> drift
            hdrRow('#R', { shipping_collected: 5, tax_collected: 2, refunded_amount: 10, refunded_tax: null }) // NULL vs known -> falls back
        ]);
        const rep = window.computeSalesOrderHeaderDrift(groups);
        expect(rep).toMatchObject({ status: 'ok', orders: 4, withHeader: 3, missing: 1, stale: 0, drift: 1, fallsBack: 1, driftOrderIds: ['#S'] });
        expect(typeof rep.signature).toBe('string');
        expect(window.getSalesOrderHeaderDrift()).toEqual(rep);
        // The same input gives the same signature; a stale mark changes it.
        expect(window.computeSalesOrderHeaderDrift(groups).signature).toBe(rep.signature);
        window.markSalesOrderHeaderStale('#S');
        const rep2 = window.computeSalesOrderHeaderDrift(groups);
        expect(rep2).toMatchObject({ stale: 1, drift: 0 });
        expect(rep2.signature).not.toBe(rep.signature);
        // driftOrderIds is capped at 20.
        const many = {};
        const rows = [];
        for (let i = 0; i < 30; i++) {
            const id = `#D${String(i).padStart(2, '0')}`;
            many[id] = [line({ order_id: id, shipping: 1 })];
            rows.push(hdrRow(id, { shipping_collected: 2 }));
        }
        loadHeaders(rows);
        const rep3 = window.computeSalesOrderHeaderDrift(many);
        expect(rep3.drift).toBe(30);
        expect(rep3.driftOrderIds).toHaveLength(20);
        // A Map of groups is accepted too.
        expect(window.computeSalesOrderHeaderDrift(new Map(Object.entries(many))).drift).toBe(30);
    });

    test('16. the four synthetic worlds: only the deliberately disagreeing order moves', () => {
        const worldFx = { ...FX, ...HDR_FX };
        const orders = Object.fromEntries(Object.entries(worldFx).map(([k, f]) => [k, f()]));
        const names = Object.keys(orders);
        /** Runs every order with the header the world gives it (null = no header) and returns the moved names. */
        const movedIn = (headerFor) => names.filter(name => {
            const rows = orders[name];
            const header = headerFor(name, rows);
            const out = header === null ? run(rows) : runH(rows, header);
            return JSON.stringify(centView(out)) !== JSON.stringify(centView(run(rows)));
        });
        expect(movedIn(() => null)).toEqual([]); // (a) no headers
        expect(movedIn((_n, rows) => normHeader(rows))).toEqual([]); // (b) headers derived from lines
        expect(movedIn((n, rows) => (names.indexOf(n) % 2 === 0 ? normHeader(rows) : null))).toEqual([]); // (c) half
        // (d) one carrier order (FX-1) gets +5.00 shipping, +1.00 tax, +10.00 refund against its lines.
        const moved = movedIn((n, rows) => {
            const h = normHeader(rows);
            return n === 'FX-1' ? { ...h, shipping: h.shipping + 5, tax: h.tax + 1, refunded: h.refunded + 10 } : h;
        });
        expect(moved).toEqual(['FX-1']);
    });

    test('17. static: no var, no HTML sink, no payout token, no refunded tax key write', () => {
        const engine = window.runForensicAccounting.toString();
        expect(engine).not.toMatch(/\bvar\s/);
        expect(engine).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
        expect(engine).not.toMatch(/dbActualPayout|actual_payout|exactPayoutTotal/);
        ['isUsableSalesOrderHeader', 'fetchAllSalesOrderHeaders', 'beginSalesOrderHeaderLoad', 'applySalesOrderHeadersResult',
            'getUsableSalesOrderHeader', 'markSalesOrderHeaderStale', 'markAllSalesOrderHeadersStale', 'invalidateSalesOrderHeaders',
            'diffLedgerOrderIds', 'computeSalesOrderHeaderDrift', 'getSalesOrderHeaderDrift', 'refreshSalesLedger'].forEach(name => {
            expect([name, typeof window[name]]).toEqual([name, 'function']);
            const src = window[name].toString();
            expect([name, /\bvar\s/.test(src)]).toEqual([name, false]);
            expect([name, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(src)]).toEqual([name, false]);
            expect([name, /refunded_tax['"]?\s*:(?!:)/.test(src)]).toEqual([name, false]);
            expect([name, /\.refunded_tax\s*=(?!=)/.test(src)]).toEqual([name, false]);
        });
    });
});

describe('Phase 3 Batch 2: the ledger refresh reads the order header', () => {
    const hdrRow = (orderId, over) => ({
        id: `hdr-${orderId}`, order_id: orderId, shipping_collected: 5, tax_collected: 1, refunded_amount: 0,
        refunded_tax: null, written_by: 'backfill', updated_at: '2026-12-28T00:00:00Z', ...over
    });
    let saved;
    beforeEach(() => {
        saved = { ledger: window.fetchAllSalesLedgerRows, headers: window.fetchAllSalesOrderHeaders, salesDB: window.salesDB, at: window.neoLedgerLoadedAt, fp: window.neoLedgerFingerprint };
        window.applySalesOrderHeadersResult({ data: [], error: null }, window.beginSalesOrderHeaderLoad());
    });
    afterEach(() => {
        window.fetchAllSalesLedgerRows = saved.ledger;
        window.fetchAllSalesOrderHeaders = saved.headers;
        window.salesDB = saved.salesDB;
        window.neoLedgerLoadedAt = saved.at;
        window.neoLedgerFingerprint = saved.fp;
    });
    const seed = (rows) => {
        window.salesDB = rows;
        window.neoLedgerLoadedAt = 1;
        window.neoLedgerFingerprint = window.computeLedgerFingerprint(rows);
    };

    test('unchanged ledger: headers applied, headersChanged only when they changed', async () => {
        const rows = [line({ order_id: '#1', total: 10 }), line({ order_id: '#2', total: 20 })];
        seed(rows);
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: rows.map(r => ({ ...r })), error: null });
        window.fetchAllSalesOrderHeaders = jest.fn().mockResolvedValue({ data: [hdrRow('#1'), hdrRow('#2')], error: null });
        const res = await window.refreshSalesLedger({});
        expect(res).toEqual({ ok: true, changed: false, added: 0, removed: 0, headersChanged: true });
        expect(window.getUsableSalesOrderHeader('#1')).not.toBeNull();
        const again = await window.refreshSalesLedger({});
        expect(again).toEqual({ ok: true, changed: false, added: 0, removed: 0 });
    });

    test('changed ledger: the changed orders are marked stale after the apply; others keep their header', async () => {
        const rows = [line({ order_id: '#1', total: 10 }), line({ order_id: '#2', total: 20 })];
        seed(rows);
        const fetched = [{ ...rows[0] }, { ...rows[1], shipping: 4 }, line({ order_id: '#3', total: 5 })];
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: fetched, error: null });
        window.fetchAllSalesOrderHeaders = jest.fn().mockResolvedValue({ data: [hdrRow('#1'), hdrRow('#2'), hdrRow('#3')], error: null });
        const res = await window.refreshSalesLedger({});
        expect(res).toMatchObject({ ok: true, changed: true, added: 1, removed: 0, headersChanged: true });
        expect(window.getUsableSalesOrderHeader('#1')).not.toBeNull();
        expect(window.getUsableSalesOrderHeader('#2')).toBeNull();
        expect(window.getUsableSalesOrderHeader('#3')).toBeNull();
    });

    test('a header error clears the map (lines used) and never fails the ledger refresh', async () => {
        const rows = [line({ order_id: '#1', total: 10 })];
        seed(rows);
        window.applySalesOrderHeadersResult({ data: [hdrRow('#1')], error: null }, window.beginSalesOrderHeaderLoad());
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: rows.map(r => ({ ...r })), error: null });
        window.fetchAllSalesOrderHeaders = jest.fn().mockRejectedValue(new Error('boom'));
        const res = await window.refreshSalesLedger({});
        expect(res).toEqual({ ok: true, changed: false, added: 0, removed: 0, headersChanged: true });
        expect(window.salesOrderHeadersStatus).toBe('error');
        expect(window.getUsableSalesOrderHeader('#1')).toBeNull();
    });

    test('a refused or failed ledger fetch, and a skipped refresh, do no header work', async () => {
        const rows = [line({ order_id: '#1', total: 10 })];
        seed(rows);
        window.applySalesOrderHeadersResult({ data: [hdrRow('#1')], error: null }, window.beginSalesOrderHeaderLoad());
        window.fetchAllSalesOrderHeaders = jest.fn().mockResolvedValue({ data: [], error: null });
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: [], error: null });
        expect((await window.refreshSalesLedger({})).refused).toBe('empty-fetch');
        window.fetchAllSalesLedgerRows = jest.fn().mockResolvedValue({ data: null, error: new Error('x') });
        expect((await window.refreshSalesLedger({})).ok).toBe(false);
        expect(window.salesOrderHeadersStatus).toBe('ok');
        expect(window.getUsableSalesOrderHeader('#1')).not.toBeNull();
        window.neoLedgerLoadedAt = undefined;
        expect(await window.refreshSalesLedger({})).toEqual({ skipped: 'not-loaded' });
        expect(window.salesOrderHeadersStatus).toBe('ok');
    });
});

// ---------- PROFIT FORENSICZ Phase 3 Batch 3: stored ship-to state (plan feat-profit-forensicz-phase-3-pass3.md) ----------
// The ship-to state lives in its own store, filled only by a separate state-only read (order_id, ship_state).
// The money header select, normalizer and apply stay exactly as Batch 2 left them, so no state value (good,
// bad or missing) can reach a money number. Each test starts from a reset store and seeds it explicitly.
describe('Phase 3 Batch 3: stored ship-to state', () => {
    const fs = require('fs');
    const path = require('path');
    const ENGINE_PATH = path.join(__dirname, '..', 'assets', 'js', 'neogleamz-engine.js');
    const JS_DIR = path.join(__dirname, '..', 'assets', 'js');
    const MONEY_COLUMNS = ['id', 'order_id', 'shipping_collected', 'tax_collected', 'refunded_amount', 'refunded_tax', 'written_by', 'updated_at'];
    const MONEY_FIELDS = ['orderId', 'shipping', 'tax', 'refunded', 'refundedTax'];
    const COVERED = { ok: true, skipped: 'covered' };
    const NOW = '2026-12-28T12:00:00.000Z';

    const hdrRow = (orderId, over) => ({
        id: `hdr-${orderId}`, order_id: orderId, shipping_collected: 6.72, tax_collected: 1.5, refunded_amount: 0,
        refunded_tax: null, written_by: 'backfill', updated_at: '2026-12-28T00:00:00Z', ...over
    });
    const loadHeaders = (rows) => window.applySalesOrderHeadersResult({ data: rows, error: null }, window.beginSalesOrderHeaderLoad());
    const stRow = (orderId, code) => ({ order_id: orderId, ship_state: code });
    const seedStates = (rows) => window.applySalesOrderShipStatesResult({ data: rows, error: null });
    const resetStates = () => {
        if (typeof window.__resetSalesOrderShipStatesForTest === 'function') window.__resetSalesOrderShipStatesForTest();
    };
    const ver = () => window.getSalesOrderShipStateVersion();
    const stateOf = (id) => window.getSalesOrderShipState(id);
    const refresh = (client, ids) => window.refreshSalesOrderShipStates(client, ids);
    const moneyView = (id) => {
        const h = window.getUsableSalesOrderHeader(id);
        return h === null ? null : Object.fromEntries(MONEY_FIELDS.map(k => [k, h[k]]));
    };

    /** Mock client for keyset reads of sales_orders: records tables, selects, keyset calls and reads. */
    const pagedClient = (rows, opts = {}) => {
        const rec = { tables: [], selects: [], gtCols: [], orders: [], pages: 0, reads: 0 };
        const client = {
            from: jest.fn((table) => {
                rec.tables.push(table);
                if (opts.throwOnFrom) throw new Error('network down');
                const st = { after: null };
                const q = {
                    select: (cols) => { rec.selects.push(cols); return q; },
                    gt: (col, key) => { rec.gtCols.push(col); st.after = key; return q; },
                    order: (col, o) => { rec.orders.push([col, o]); return q; },
                    limit: (n) => {
                        rec.pages += 1;
                        if (st.after === null) rec.reads += 1;
                        if (opts.fail) return Promise.resolve({ data: null, error: { message: 'page failed' } });
                        if (opts.failOnPage && rec.pages === opts.failOnPage) return Promise.resolve({ data: null, error: { message: 'page failed' } });
                        const cap = opts.cap || n;
                        const page = rows.filter(r => st.after === null || r.order_id > st.after).slice(0, Math.min(n, cap));
                        return Promise.resolve({ data: page, error: null });
                    }
                };
                return q;
            })
        };
        return { client, rec };
    };

    beforeEach(() => {
        resetStates();
        loadHeaders([]);
    });
    afterEach(() => {
        jest.useRealTimers();
    });

    test('8. money loader untouched: HEADER_SELECT is the 8 Batch 2 columns and ship_state is not in the money path', async () => {
        const src = fs.readFileSync(ENGINE_PATH, 'utf8');
        const selectLines = src.split(/\r?\n/).filter(l => /const HEADER_SELECT = /.test(l));
        expect(selectLines).toEqual(["    const HEADER_SELECT = 'id, order_id, shipping_collected, tax_collected, refunded_amount, refunded_tax, written_by, updated_at';"]);
        const between = (start, end) => {
            const i = src.indexOf(start);
            const j = src.indexOf(end, i + 1);
            expect([start, i > -1, j > i]).toEqual([start, true, true]);
            return src.slice(i, j);
        };
        const normalizer = between('const normalizeHeaderRow = ', 'window.fetchAllSalesOrderHeaders = ');
        expect(normalizer).not.toMatch(/ship_?state/i);
        ['applySalesOrderHeadersResult', 'isUsableSalesOrderHeader', 'fetchAllSalesOrderHeaders', 'getUsableSalesOrderHeader'].forEach(name => {
            expect([name, /ship_?state/i.test(window[name].toString())]).toEqual([name, false]);
        });
        // Behaviour: the money query still selects exactly those 8 columns, from sales_orders only.
        const { client, rec } = pagedClient([hdrRow('#1'), hdrRow('#2')]);
        const res = await window.fetchAllSalesOrderHeaders(client);
        expect(res.error).toBeNull();
        expect(res.data).toHaveLength(2);
        expect(rec.selects.length).toBeGreaterThan(0);
        rec.selects.forEach(s => expect(s.split(',').map(c => c.trim())).toEqual(MONEY_COLUMNS));
        expect(new Set(rec.tables)).toEqual(new Set(['sales_orders']));
    });

    test('9. an extra ship_state on header rows is ignored by the money path (any value)', () => {
        const base = [hdrRow('#1'), hdrRow('#2', { refunded_amount: 5, refunded_tax: 0.4, tax_collected: '2.25' })];
        const plain = loadHeaders(base.map(r => ({ ...r })));
        expect(plain).toMatchObject({ status: 'ok', count: 2, dropped: 0 });
        const plainViews = ['#1', '#2'].map(moneyView);
        const extras = ['TX', 'ZZ', 'tx', 'Texas', null, 42, { code: 'TX' }, 'T'.repeat(3000)];
        extras.forEach((value, n) => {
            const res = loadHeaders(base.map(r => ({ ...r, ship_state: value })));
            expect([n, { status: res.status, count: res.count, dropped: res.dropped }])
                .toEqual([n, { status: plain.status, count: plain.count, dropped: plain.dropped }]);
            ['#1', '#2'].forEach((id, i) => {
                const h = window.getUsableSalesOrderHeader(id);
                expect([n, id, h !== null]).toEqual([n, id, true]);
                expect([n, moneyView(id)]).toEqual([n, plainViews[i]]);
                expect([n, Object.keys(h).filter(k => /state/i.test(k))]).toEqual([n, []]);
            });
        });
        // Loading money headers never fills the state store.
        expect(window.salesOrderShipStateStatus).toBe('unloaded');
        expect(stateOf('#1')).toBeNull();
    });

    test('10. accessor and state machine; the two stores never touch each other', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));
        expect(window.salesOrderShipStateStatus).toBe('unloaded');
        expect(stateOf('#1')).toBeNull();

        window.applySalesOrderShipStatesResult({ data: null, error: { message: 'denied' } });
        expect(window.salesOrderShipStateStatus).toBe('error');
        expect(stateOf('#1')).toBeNull();

        seedStates([stRow('#1', 'TX'), stRow('#2', null), stRow('#3', 'OH')]);
        expect(window.salesOrderShipStateStatus).toBe('ok');
        expect(stateOf('#1')).toBe('TX');
        expect(stateOf('#3')).toBe('OH');
        expect(stateOf('#2')).toBeNull();
        expect(stateOf('#9')).toBeNull();
        [42, null, undefined, {}, '', ['#1']].forEach(bad => expect(stateOf(bad)).toBeNull());

        const res = seedStates([
            stRow('#a', 'tx'), stRow('#b', 'T1'), stRow('#c', 42), stRow('#d', { code: 'TX' }), stRow('#e', 'T'.repeat(3000)),
            stRow('#f', 'TEX'), stRow('#g', ' TX'), stRow('#h', 'TX\n'),
            stRow('', 'TX'), stRow('   ', 'TX'), stRow('x'.repeat(65), 'TX'), stRow(42, 'TX'), stRow(null, 'TX'),
            null, 'row', ['#z', 'TX'],
            stRow('#ok', 'CA'), stRow('x'.repeat(64), 'NY')
        ]);
        expect(res).toMatchObject({ status: 'ok', count: 10 });
        ['#a', '#b', '#c', '#d', '#e', '#f', '#g', '#h'].forEach(id => expect([id, stateOf(id)]).toEqual([id, null]));
        expect(stateOf('#ok')).toBe('CA');
        expect(stateOf('x'.repeat(64))).toBe('NY');
        expect(stateOf('x'.repeat(65))).toBeNull();
        expect(stateOf('#1')).toBeNull(); // the map was replaced

        // Money stale marks and the money delete path leave the states alone.
        loadHeaders([hdrRow('#1'), hdrRow('#3')]);
        seedStates([stRow('#1', 'TX'), stRow('#3', 'OH')]);
        const vBefore = ver();
        window.markSalesOrderHeaderStale('#1');
        window.markAllSalesOrderHeadersStale();
        const delClient = { from: () => ({ delete: () => ({ in: async () => ({ data: null, error: null }) }) }) };
        await expect(window.invalidateSalesOrderHeaders(delClient, ['#3'])).resolves.toMatchObject({ ok: true, deleted: 1 });
        expect(stateOf('#1')).toBe('TX');
        expect(stateOf('#3')).toBe('OH');
        expect(ver()).toBe(vBefore);

        // A state-read error (and a throwing client) leaves every money header and the header status unchanged,
        // both after a good state load and from a store that never loaded.
        for (const fromState of ['ok', 'unloaded']) {
            loadHeaders([hdrRow('#1'), hdrRow('#3', { tax_collected: 2.25 })]);
            if (fromState === 'unloaded') resetStates();
            const mapRef = window.salesOrderHeadersDB;
            const before = ['#1', '#3'].map(moneyView);
            window.applySalesOrderShipStatesResult({ data: null, error: { message: 'column does not exist' } });
            const thrown = await refresh({ from: () => { throw new Error('network down'); } }, ['#new']);
            expect([fromState, thrown.ok]).toEqual([fromState, false]);
            jest.advanceTimersByTime(20000); // past the 20-second throttle that applies while the store is 'ok'
            const failed = pagedClient([], { fail: true });
            expect([fromState, (await refresh(failed.client, ['#new'])).ok]).toEqual([fromState, false]);
            expect([fromState, window.salesOrderHeadersStatus]).toEqual([fromState, 'ok']);
            expect(window.salesOrderHeadersDB).toBe(mapRef);
            expect([fromState, ['#1', '#3'].map(moneyView)]).toEqual([fromState, before]);
            expect(before.every(v => v !== null)).toBe(true);
        }
        expect(window.salesOrderShipStateStatus).toBe('error');

        // A money-header load error does not blank the states.
        resetStates();
        seedStates([stRow('#1', 'TX')]);
        window.applySalesOrderHeadersResult({ data: null, error: { message: 'x' } }, window.beginSalesOrderHeaderLoad());
        expect(window.salesOrderHeadersStatus).toBe('error');
        expect(window.salesOrderShipStateStatus).toBe('ok');
        expect(stateOf('#1')).toBe('TX');
    });

    test('11. apply semantics and the version rule', () => {
        const apply = (r) => window.applySalesOrderShipStatesResult(r);
        expect(Number.isInteger(ver())).toBe(true);

        // unloaded -> error (non-array result): bump.
        let before = ver();
        expect(apply({ data: 'rows', error: null })).toEqual({ status: 'error', count: 0, changed: true });
        expect(ver()).toBeGreaterThan(before);
        // error again while 'error': no bump.
        before = ver();
        expect(apply({ data: null, error: { message: 'x' } })).toEqual({ status: 'error', count: 0, changed: false });
        expect(ver()).toBe(before);
        // error -> ok with zero rows: bump.
        before = ver();
        expect(seedStates([])).toEqual({ status: 'ok', count: 0, changed: true });
        expect(ver()).toBeGreaterThan(before);
        // unloaded -> ok with zero rows: bump.
        resetStates();
        before = ver();
        expect(seedStates([])).toEqual({ status: 'ok', count: 0, changed: true });
        expect(ver()).toBeGreaterThan(before);
        // unloaded -> error for every malformed result, never throwing.
        [null, undefined, 'x', 42, { data: null, error: null }, Object.freeze({ data: null, error: Object.freeze({ message: 'f' }) })].forEach((bad, n) => {
            resetStates();
            const b = ver();
            let out;
            expect(() => { out = apply(bad); }).not.toThrow();
            expect([n, out]).toEqual([n, { status: 'error', count: 0, changed: true }]);
            expect([n, ver() > b]).toEqual([n, true]);
        });

        // A content change bumps; an identical reload (any row order) does not.
        before = ver();
        expect(seedStates([stRow('#1', 'TX'), stRow('#2', null)])).toEqual({ status: 'ok', count: 2, changed: true });
        expect(ver()).toBeGreaterThan(before);
        before = ver();
        expect(seedStates([stRow('#2', null), stRow('#1', 'TX')])).toEqual({ status: 'ok', count: 2, changed: false });
        expect(ver()).toBe(before);
        [
            [stRow('#1', 'TX'), stRow('#2', 'OH')], // a value changes
            [stRow('#1', 'TX')], // an id goes
            [stRow('#1', 'TX'), stRow('#3', null)] // an id changes
        ].forEach((rows, n) => {
            const b = ver();
            expect([n, seedStates(rows).changed]).toEqual([n, true]);
            expect([n, ver() > b]).toEqual([n, true]);
        });

        // An error or malformed result after a good load keeps the map and the status, and does not bump.
        before = ver();
        const evil = {};
        Object.defineProperty(evil, 'order_id', { get() { throw new Error('boom'); } });
        [{ data: null, error: { message: 'x' } }, { data: 'rows', error: null }, null, undefined, 'x', 42,
            Object.freeze({ data: null, error: Object.freeze({ message: 'f' }) }), { data: [evil], error: null }].forEach((bad, n) => {
            let out;
            expect(() => { out = apply(bad); }).not.toThrow();
            expect([n, out]).toEqual([n, { status: 'ok', count: 2, changed: false }]);
        });
        expect(ver()).toBe(before);
        expect(window.salesOrderShipStateStatus).toBe('ok');
        expect(stateOf('#1')).toBe('TX');

        // A frozen good result is read without being changed.
        const frozen = Object.freeze({ data: Object.freeze([Object.freeze(stRow('#1', 'CA'))]), error: null });
        expect(apply(frozen)).toEqual({ status: 'ok', count: 1, changed: true });
        expect(stateOf('#1')).toBe('CA');

        // The test seam resets to 'unloaded' and bumps.
        before = ver();
        window.__resetSalesOrderShipStatesForTest();
        expect(ver()).toBeGreaterThan(before);
        expect(window.salesOrderShipStateStatus).toBe('unloaded');
        expect(stateOf('#1')).toBeNull();
    });

    test('12. state-only read: covered, missing ids, staleness, keyset paging, throttle, in-flight sharing, no client', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));
        loadHeaders([hdrRow('#00001'), hdrRow('#00002')]);
        const moneyRef = window.salesOrderHeadersDB;
        const moneyBefore = ['#00001', '#00002'].map(moneyView);
        const rows = Array.from({ length: 2500 }, (_v, i) => stRow(`#${String(i + 1).padStart(5, '0')}`, i % 5 === 0 ? null : 'TX'));

        // Unloaded: reads; exactly order_id, ship_state from sales_orders; keyset pages past 1000 (also under a 600 cap).
        for (const cap of [1000, 600]) {
            resetStates();
            const { client, rec } = pagedClient(rows, { cap });
            const before = ver();
            await expect(refresh(client, ['#00001'])).resolves.toEqual({ ok: true, changed: true, missing: 0 });
            expect(ver()).toBeGreaterThan(before);
            expect(window.salesOrderShipStateStatus).toBe('ok');
            expect(new Set(rec.tables)).toEqual(new Set(['sales_orders']));
            rec.selects.forEach(s => expect(s.split(',').map(c => c.trim())).toEqual(['order_id', 'ship_state']));
            expect(new Set(rec.gtCols)).toEqual(new Set(['order_id']));
            rec.orders.forEach(o => expect(o).toEqual(['order_id', { ascending: true }]));
            expect(rec.reads).toBe(1);
            expect(rec.pages).toBeGreaterThan(3);
            expect(stateOf('#00001')).toBeNull();
            expect(stateOf('#00002')).toBe('TX');
            expect(stateOf('#01001')).toBeNull();
            expect(stateOf('#01002')).toBe('TX');
            expect(stateOf('#02500')).toBe('TX');
        }

        // Covered (store ok, every valid id has an entry, last good read fresh): no client call. Blank, over-long
        // and non-text ids never force a read.
        const c2 = pagedClient(rows);
        await expect(refresh(c2.client, ['#00001', '#02500', '', '   ', 'x'.repeat(65), 42, null])).resolves.toEqual(COVERED);
        await expect(refresh(c2.client, [])).resolves.toEqual(COVERED);
        await expect(refresh(c2.client, undefined)).resolves.toEqual(COVERED);
        expect(c2.client.from).not.toHaveBeenCalled();

        // A missing id inside 20 seconds of the last read start: throttled, with the time left.
        jest.advanceTimersByTime(5000);
        const t = await refresh(c2.client, ['#09999']);
        expect(t).toEqual({ ok: true, skipped: 'throttled', retryAfterMs: 15000 });
        expect(c2.client.from).not.toHaveBeenCalled();
        jest.advanceTimersByTime(14999);
        expect((await refresh(c2.client, ['#09999'])).retryAfterMs).toBe(1);
        // After 20 seconds the missing id reads again.
        jest.advanceTimersByTime(1);
        await expect(refresh(c2.client, ['#09999'])).resolves.toEqual({ ok: true, changed: false, missing: 1 });
        expect(c2.rec.reads).toBe(1);

        // Ten minutes after the last good read: reads again even with every id covered.
        const c3 = pagedClient(rows);
        jest.advanceTimersByTime(10 * 60 * 1000 - 1);
        await expect(refresh(c3.client, ['#00001'])).resolves.toEqual(COVERED);
        jest.advanceTimersByTime(1);
        await expect(refresh(c3.client, ['#00001'])).resolves.toEqual({ ok: true, changed: false, missing: 0 });
        expect(c3.rec.reads).toBe(1);

        // A content change is reported, and the map is replaced (an id no longer returned loses its entry).
        jest.advanceTimersByTime(20000);
        const changedRows = rows.map(r => (r.order_id === '#00001' ? stRow('#00001', 'OH') : r));
        await expect(refresh(pagedClient(changedRows).client, ['#nope'])).resolves.toEqual({ ok: true, changed: true, missing: 1 });
        expect(stateOf('#00001')).toBe('OH');
        jest.advanceTimersByTime(20000);
        await expect(refresh(pagedClient([stRow('#00001', 'OH')]).client, ['#nope'])).resolves.toEqual({ ok: true, changed: true, missing: 1 });
        expect(stateOf('#02500')).toBeNull();
        expect(stateOf('#00001')).toBe('OH');

        // A page error or a throwing client returns ok:false and keeps the good map and status.
        jest.advanceTimersByTime(20000);
        const failing = pagedClient(rows, { failOnPage: 2 });
        const bad = await refresh(failing.client, ['#nope']);
        expect(bad.ok).toBe(false);
        expect(window.salesOrderShipStateStatus).toBe('ok');
        expect(stateOf('#00001')).toBe('OH');
        jest.advanceTimersByTime(20000);
        const thrown = await refresh(pagedClient(rows, { throwOnFrom: true }).client, ['#nope']);
        expect(thrown.ok).toBe(false);
        expect(window.salesOrderShipStateStatus).toBe('ok');
        expect(stateOf('#00001')).toBe('OH');

        // A store that is not 'ok' is never throttled.
        resetStates();
        const e1 = pagedClient([], { fail: true });
        expect((await refresh(e1.client, ['#1'])).ok).toBe(false);
        expect(window.salesOrderShipStateStatus).toBe('error');
        expect((await refresh(e1.client, ['#1'])).ok).toBe(false);
        expect(e1.rec.reads).toBe(2);
        await expect(refresh(pagedClient(rows).client, ['#1'])).resolves.toEqual({ ok: true, changed: true, missing: 1 });
        expect(window.salesOrderShipStateStatus).toBe('ok');

        // Two simultaneous calls share one read.
        resetStates();
        const d = pagedClient(rows);
        const p1 = refresh(d.client, ['#1']);
        const p2 = refresh(d.client, ['#1']);
        await expect(p1).resolves.toEqual({ ok: true, changed: true, missing: 1 });
        await expect(p2).resolves.toEqual({ ok: true, changed: true, missing: 1 });
        expect(d.rec.reads).toBe(1);

        // No client (none passed and no global, or no from()): ok:false, status and version untouched.
        expect(typeof globalThis.supabaseClient).toBe('undefined');
        for (const fromState of ['unloaded', 'ok']) {
            resetStates();
            if (fromState === 'ok') seedStates([stRow('#1', 'TX')]);
            jest.advanceTimersByTime(20000);
            const vb = ver();
            for (const none of [undefined, null, {}, { from: 'x' }]) {
                await expect(refresh(none, ['#missing'])).resolves.toEqual({ ok: false, skipped: 'no-client' });
            }
            expect([fromState, window.salesOrderShipStateStatus, ver()]).toEqual([fromState, fromState, vb]);
        }

        // The money store was never touched by any of it.
        expect(window.salesOrderHeadersDB).toBe(moneyRef);
        expect(window.salesOrderHeadersStatus).toBe('ok');
        expect(['#00001', '#00002'].map(moneyView)).toEqual(moneyBefore);
    });

    test('12b. a good read reports how many passed ids still have no entry; skipped and failed results carry no count', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));
        const rows = [stRow('#A1', 'TX'), stRow('#A2', null)];

        // A read that leaves a passed id without an entry (its header row not committed yet): missing 1. Blank,
        // over-long and non-text ids are never counted.
        const r1 = await refresh(pagedClient(rows).client, ['#A1', '#NEW', '', '   ', 'x'.repeat(65), 42, null]);
        expect(r1).toEqual({ ok: true, changed: true, missing: 1 });

        // A read that covers every passed id: missing 0 (an entry with an empty state counts as covered; a
        // repeated id is counted once).
        jest.advanceTimersByTime(20000);
        const r2 = await refresh(pagedClient([...rows, stRow('#NEW', 'OH')]).client, ['#A1', '#A2', '#NEW', '#NEW']);
        expect(r2).toEqual({ ok: true, changed: true, missing: 0 });

        // Skipped results carry no count.
        const covered = await refresh(pagedClient(rows).client, ['#A1', '#NEW']);
        expect(covered).toEqual(COVERED);
        const throttled = await refresh(pagedClient(rows).client, ['#LATER']);
        expect(throttled.skipped).toBe('throttled');
        expect(throttled).not.toHaveProperty('missing');

        // Two callers sharing one in-flight read each get their own count and their own object.
        resetStates();
        const shared = pagedClient(rows);
        const p1 = refresh(shared.client, ['#A1']);
        const p2 = refresh(shared.client, ['#A1', '#Z1', '#Z2']);
        const [s1, s2] = await Promise.all([p1, p2]);
        expect(s1).toEqual({ ok: true, changed: true, missing: 0 });
        expect(s2).toEqual({ ok: true, changed: true, missing: 2 });
        expect(s1).not.toBe(s2);
        expect(shared.rec.reads).toBe(1);

        // A failed read carries no count.
        resetStates();
        const failed = await refresh(pagedClient([], { fail: true }).client, ['#A1']);
        expect(failed.ok).toBe(false);
        expect(failed).not.toHaveProperty('missing');
    });

    test('13. money untouched: a state store seeded for every order changes no engine output (header on and off)', () => {
        const normHeader = (rows) => {
            const h = window.deriveOrderHeaderFromRows(rows);
            return {
                shipping: h.shippingCents / 100,
                tax: h.taxCents / 100,
                refunded: h.refundedAmountCents / 100,
                refundedTax: h.refundedTaxCents === null ? null : h.refundedTaxCents / 100
            };
        };
        const runH = (rows, header) => window.runForensicAccounting(rows.map(r => ({ ...r })), { header });
        const PART_NUMS = ['cogsLine', 'productSales', 'discount', 'shipCollected', 'taxCollected', 'taxRefunded', 'exchangeCredit', 'concession', 'postageInNet', 'carrierTier'];
        const centView = (out) => out.map(r => ({
            net: cents(r.net), fee: cents(r.fee), cogs: cents(r.cogs), actShipCost: cents(r.actShipCost),
            engineGrossCaptured: cents(r.engineGrossCaptured),
            applied_order_refund: r.applied_order_refund === undefined ? 'absent' : cents(r.applied_order_refund),
            parts: Object.fromEntries(PART_NUMS.map(k => [k, cents(r.engineParts[k])])),
            keys: Object.keys(r).sort().join(',')
        }));
        const all = { ...FX, ...HDR_FX, ...Object.fromEntries(Object.entries(B1_FX).map(([k, f]) => [`B1 ${k}`, f])) };
        const CODES = ['TX', 'OH', null, 'CA'];
        let checked = 0;
        Object.entries(all).forEach(([name, fx]) => {
            const rows = fx();
            const header = normHeader(rows);
            [rows, [...rows].reverse()].forEach(input => {
                resetStates();
                const offPlain = run(input);
                const offHeader = runH(input, header);
                const ids = [...new Set(input.map(r => String(r.order_id)))];
                seedStates(ids.map((id, i) => stRow(id, CODES[i % CODES.length])));
                expect(window.salesOrderShipStateStatus).toBe('ok');
                const onPlain = run(input);
                const onHeader = runH(input, header);
                expect([name, centView(onPlain)]).toEqual([name, centView(offPlain)]);
                expect([name, onPlain]).toEqual([name, offPlain]);
                expect([name, centView(onHeader)]).toEqual([name, centView(offHeader)]);
                expect([name, onHeader]).toEqual([name, offHeader]);
                expect([name, centView(onHeader)]).toEqual([name, centView(offPlain)]); // header-on equals header-off
                onHeader.forEach(r => expect([name, Object.keys(r).filter(k => /^ship_?state$/i.test(k))]).toEqual([name, []]));
            });
            checked += 1;
        });
        expect(checked).toBeGreaterThan(60);
    });

    test('14. write guard: no header payload carries ship_state, and a payload with it is refused before any write', async () => {
        const rows = Object.values(HDR_FX).flatMap(fx => fx()).map(r => ({
            ...r, shipping_province: 'Texas', shipping_country: 'United States', ship_state: 'TX', shipState: 'TX'
        }));
        const out = window.buildSalesOrderHeaderPayloads(rows, NOW);
        expect(out.length).toBeGreaterThan(5);
        out.forEach(p => {
            expect([p.order_id, Object.prototype.hasOwnProperty.call(p, 'ship_state')]).toEqual([p.order_id, false]);
            expect([p.order_id, Object.keys(p).filter(k => !HDR_COLUMNS.includes(k))]).toEqual([p.order_id, []]);
        });
        for (const value of ['TX', null]) {
            const client = { from: jest.fn(() => { throw new Error('must not be called'); }) };
            const res = await window.commitSalesOrderHeaders(client, [out[0], { ...out[1], ship_state: value }]);
            expect(res.ok).toBe(false);
            expect(client.from).not.toHaveBeenCalled();
        }
    });

    test('15. static: the state functions carry no var, no HTML sink, no refunded tax key; the test seam lives in the engine only', () => {
        const names = ['applySalesOrderShipStatesResult', 'getSalesOrderShipState', 'getSalesOrderShipStateVersion',
            'refreshSalesOrderShipStates', '__resetSalesOrderShipStatesForTest'];
        names.forEach(name => {
            expect([name, typeof window[name]]).toEqual([name, 'function']);
            const src = window[name].toString();
            expect([name, /\bvar\s/.test(src)]).toEqual([name, false]);
            expect([name, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(src)]).toEqual([name, false]);
            expect([name, /refunded_tax['"]?\s*:(?!:)/.test(src)]).toEqual([name, false]);
            expect([name, /\.refunded_tax\s*=(?!=)/.test(src)]).toEqual([name, false]);
        });
        // The whole new block: same rules, and no reference to the money header store.
        const src = fs.readFileSync(ENGINE_PATH, 'utf8');
        const start = src.indexOf('ORDER SHIP-TO STATE STORE');
        expect(start).toBeGreaterThan(-1);
        const end = src.indexOf('})();', start);
        expect(end).toBeGreaterThan(start);
        const block = src.slice(start, end);
        expect(block).not.toMatch(/\bvar\s/);
        expect(block).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
        expect(block).not.toMatch(/refunded_tax/);
        expect(block).not.toMatch(/salesOrderHeadersDB|salesOrderHeadersStatus|staleMarks|SalesOrderHeaderStale|SalesOrderHeadersStale|invalidateSalesOrderHeaders|HEADER_SELECT|HEADER_COLUMNS/);
        // The test-only seam is named in the engine and in no other browser file.
        const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) return walk(p);
            return /\.(js|mjs|html)$/.test(e.name) ? [p] : [];
        });
        const users = walk(JS_DIR).filter(p => fs.readFileSync(p, 'utf8').includes('__resetSalesOrderShipStatesForTest'))
            .map(p => path.relative(JS_DIR, p).replace(/\\/g, '/'));
        expect(users).toEqual(['neogleamz-engine.js']);
        const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
        expect(indexHtml.includes('__resetSalesOrderShipStatesForTest')).toBe(false);
    });
});
