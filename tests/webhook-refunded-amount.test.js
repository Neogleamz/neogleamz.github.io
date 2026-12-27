/**
 * fix/refund-amount-sync Batch 1 - shopify-webhook REFUNDED AMOUNT DECISION block and handler wiring.
 *
 * The webhook is Deno TypeScript and cannot be imported by Jest, so this test reads the REAL source,
 * extracts the block between the REFUNDED AMOUNT DECISION sentinels, strips its (deliberately few)
 * type annotations and evaluates it (same loader pattern as tests/webhook-fee-tax-helpers.test.js 10-29).
 * The handler lines are not executed here; they are pinned as source text at the end of this file.
 *
 * What it guards: the order's refunded amount must land on every fully returned row AND on the order's
 * first active row, so a refund with no returned line item (shipping-only or amount-only) is recorded.
 * The rule before webhook v54 stored it on returned rows only and silently dropped such refunds.
 * Plan: docs/plans/fix-refund-amount-sync.md, "Test plan". All fixtures are synthetic.
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'shopify-webhook', 'index.ts'), 'utf8');
const RBEGIN = '// --- REFUNDED AMOUNT DECISION (BEGIN) ---';
const REND = '// --- REFUNDED AMOUNT DECISION (END) ---';
const FBEGIN = '// --- FEE TAX DECISIONS (BEGIN) ---';
const FEND = '// --- FEE TAX DECISIONS (END) ---';
const HAS_BLOCK = SRC.indexOf(RBEGIN) !== -1 && SRC.indexOf(REND) > SRC.indexOf(RBEGIN);
const RBLOCK = HAS_BLOCK ? SRC.slice(SRC.indexOf(RBEGIN), SRC.indexOf(REND) + REND.length) : '';
const FBLOCK = SRC.slice(SRC.indexOf(FBEGIN), SRC.indexOf(FEND) + FEND.length);
/** The request handler only (everything from serve( onwards), as tests/edge-function-security.test.js slices it. */
const HANDLER = SRC.slice(Math.max(0, SRC.indexOf('serve(async')));

/** Only `: string` / `: number` / `: any` annotations (each optionally `[]`) are allowed in the block. */
function stripTypes(block) {
    return block.replace(/(\w)\s*:\s*(?:string|number|any)(\[\])?(?=\s*[)=,])/g, '$1');
}
function loadRefundedAmount() {
    if (!HAS_BLOCK) throw new Error('REFUNDED AMOUNT DECISION block not found in shopify-webhook/index.ts');
    return new Function(`${stripTypes(RBLOCK)}\nreturn { orderRefundedTotal, rowRefundedAmountFor };`)();
}
/** The existing refunded-tax helpers, used only to show the #1063 shape stores refunded tax 0. */
function loadFeeTax() {
    return new Function(`${stripTypes(FBLOCK)}\nreturn { refundedTaxFromRefunds, refundedTaxForRow };`)();
}
const count = (s, re) => (s.match(re) || []).length;

/**
 * The pre-v54 handler line, kept verbatim as a labelled constant so the regression fixture can prove it
 * tells the old rule from the new one. It is evaluated here only; it is not in the webhook any more.
 */
const PRE_V54_RULE_LINE = 'const rowRefundedAmount = isReturned ? orderTotalRefunded : 0;';
function preV54Rule(orderTotalRefunded, isReturned) {
    return new Function('orderTotalRefunded', 'isReturned', `${PRE_V54_RULE_LINE}\nreturn rowRefundedAmount;`)(orderTotalRefunded, isReturned);
}

/** Synthetic refund records in Shopify's shape. Amounts are strings, as Shopify sends them. */
const tx = (amount, kind, status) => ({ kind: kind || 'refund', status: status || 'success', amount });
const refundWith = (...transactions) => ({ refund_line_items: [], order_adjustments: [], transactions });

/**
 * Row placement the way the handler loop computes it (index.ts line-item loop): isReturned when no net
 * units remain; isFirstActiveRow is the first non-returned line. Returns each row's stored amount.
 */
function placeRows(R, orderTotal, lines) {
    let orderLevelAssigned = false;
    return lines.map((line) => {
        const netQty = Math.max(0, line.qty - (line.refundedQty || 0));
        const isReturned = netQty === 0 && line.qty > 0;
        const isFirstActiveRow = !isReturned && !orderLevelAssigned;
        if (isFirstActiveRow) orderLevelAssigned = true;
        return { isReturned, isFirstActiveRow, amount: R.rowRefundedAmountFor(orderTotal, isReturned, isFirstActiveRow) };
    });
}

// ---------------------------------------------------------------------------------------------
// Sentinel block
// ---------------------------------------------------------------------------------------------
describe('REFUNDED AMOUNT DECISION sentinel block', () => {
    test('exists once, BEGIN before END, after the FEE TAX DECISIONS block and before serve(async', () => {
        expect(SRC.split(RBEGIN)).toHaveLength(2);
        expect(SRC.split(REND)).toHaveLength(2);
        expect(SRC.indexOf(RBEGIN)).toBeLessThan(SRC.indexOf(REND));
        expect(SRC.indexOf(FEND)).toBeGreaterThan(-1);
        expect(SRC.indexOf(FEND)).toBeLessThan(SRC.indexOf(RBEGIN));
        expect(SRC.indexOf(REND)).toBeLessThan(SRC.indexOf('serve(async'));
    });

    test('is self-contained: no import, Deno., supabase., await, database write or network call', () => {
        expect(HAS_BLOCK).toBe(true);
        expect(RBLOCK).not.toMatch(/\bimport\b/);
        expect(RBLOCK).not.toMatch(/Deno\./);
        expect(RBLOCK).not.toMatch(/supabase\./);
        expect(RBLOCK).not.toMatch(/\bawait\b/);
        expect(RBLOCK).not.toMatch(/\.insert\(|\.update\(|\.upsert\(|\.delete\(/);
        expect(RBLOCK).not.toMatch(/\bfetch\(/);
        expect(RBLOCK).not.toMatch(/\.action/);
    });

    test('uses only the allowed annotations: the stripped block compiles as plain JavaScript', () => {
        expect(HAS_BLOCK).toBe(true);
        expect(() => new Function(stripTypes(RBLOCK))).not.toThrow();
        expect(RBLOCK).not.toMatch(/function\s+\w+\s*\([^)]*\)\s*:/);
        expect(RBLOCK).not.toMatch(/\b(Record|Array|Promise|Map|Set)\s*</);
        expect(RBLOCK).not.toMatch(/\bas\s+(any|string|number|unknown)\b/);
        expect(RBLOCK).not.toMatch(/\binterface\s+\w+|\btype\s+\w+\s*=/);
        expect(RBLOCK).not.toMatch(/:\s*boolean\b/);
    });

    test('each function is defined exactly once in the webhook source', () => {
        expect(count(SRC, /function orderRefundedTotal\(/g)).toBe(1);
        expect(count(SRC, /function rowRefundedAmountFor\(/g)).toBe(1);
    });
});

// ---------------------------------------------------------------------------------------------
// Pure functions (loaded from the REAL source)
// ---------------------------------------------------------------------------------------------
describe('pure helpers', () => {
    let R;
    beforeAll(() => { R = loadRefundedAmount(); });

    describe('orderRefundedTotal (case 1: the order total)', () => {
        test('total_refunded present -> that amount', () => {
            expect(R.orderRefundedTotal('11.97', [])).toBe(11.97);
            expect(R.orderRefundedTotal('11.97', undefined)).toBe(11.97);
            expect(R.orderRefundedTotal(11.97, null)).toBe(11.97);
        });

        test.each([[null], [undefined], [''], ['abc'], ['0'], ['0.00']])('total_refunded %p with no refunds -> 0', (v) => {
            expect(R.orderRefundedTotal(v, [])).toBe(0);
            expect(R.orderRefundedTotal(v, undefined)).toBe(0);
            expect(R.orderRefundedTotal(v, null)).toBe(0);
        });

        test('total_refunded empty -> the sum of successful refund transactions (one refund of 11.97)', () => {
            expect(R.orderRefundedTotal(null, [refundWith(tx('11.97'))])).toBe(11.97);
            expect(R.orderRefundedTotal('', [refundWith(tx('11.97'))])).toBe(11.97);
            expect(R.orderRefundedTotal('0.00', [refundWith(tx('11.97'))])).toBe(11.97);
        });

        test('two refunds of 5.00 and 6.97 -> 11.97 (float sum, exactly as the handler did it)', () => {
            const v = R.orderRefundedTotal(null, [refundWith(tx('5.00')), refundWith(tx('6.97'))]);
            expect(v).toBeCloseTo(11.97, 9);
            expect(v).toBe(0 + parseFloat('5.00') + parseFloat('6.97'));
        });

        test('several transactions in one refund are all summed', () => {
            expect(R.orderRefundedTotal(null, [refundWith(tx('1.50'), tx('2.25'))])).toBeCloseTo(3.75, 9);
        });

        test('pending, failed, errored and non-refund transactions add nothing', () => {
            const refunds = [refundWith(
                tx('11.97'),
                tx('100.00', 'refund', 'pending'),
                tx('200.00', 'refund', 'failure'),
                tx('300.00', 'refund', 'error'),
                tx('400.00', 'sale', 'success'),
                tx('500.00', 'capture', 'success')
            )];
            expect(R.orderRefundedTotal(null, refunds)).toBe(11.97);
            expect(R.orderRefundedTotal(null, [refundWith(tx('9.00', 'refund', 'pending'))])).toBe(0);
        });

        test('a refund with no transactions array adds nothing', () => {
            expect(R.orderRefundedTotal(null, [{ refund_line_items: [] }])).toBe(0);
            expect(R.orderRefundedTotal(null, [{ refund_line_items: [] }, refundWith(tx('4.00'))])).toBe(4);
        });

        test('a successful refund transaction with no amount adds 0', () => {
            expect(R.orderRefundedTotal(null, [refundWith({ kind: 'refund', status: 'success' })])).toBe(0);
        });

        test.each([[null], [undefined], [{}], [42]])('refunds %p (not an array) -> 0', (v) => {
            expect(R.orderRefundedTotal(null, v)).toBe(0);
        });

        test('a non-zero total_refunded wins over the transactions (no double count)', () => {
            expect(R.orderRefundedTotal('11.97', [refundWith(tx('11.97'))])).toBe(11.97);
            expect(R.orderRefundedTotal('5.00', [refundWith(tx('6.97'))])).toBe(5);
        });
    });

    describe('rowRefundedAmountFor (case 2: row placement)', () => {
        test('a fully returned row gets the order total', () => {
            expect(R.rowRefundedAmountFor(30, true, false)).toBe(30);
        });
        test('the first active row gets the order total', () => {
            expect(R.rowRefundedAmountFor(30, false, true)).toBe(30);
        });
        test('any other active row gets 0', () => {
            expect(R.rowRefundedAmountFor(30, false, false)).toBe(0);
        });
        test('a zero order total stays 0 everywhere', () => {
            expect(R.rowRefundedAmountFor(0, true, false)).toBe(0);
            expect(R.rowRefundedAmountFor(0, false, true)).toBe(0);
        });

        test('one returned line and two active lines: returned row and first active row carry it, the other row 0', () => {
            const rows = placeRows(R, 30, [{ qty: 1, refundedQty: 1 }, { qty: 1 }, { qty: 2 }]);
            expect(rows.map((r) => r.amount)).toEqual([30, 30, 0]);
            expect(rows.map((r) => r.isFirstActiveRow)).toEqual([false, true, false]);
        });

        test('every line returned: each returned row carries the total and there is no active row', () => {
            const rows = placeRows(R, 45, [{ qty: 1, refundedQty: 1 }, { qty: 2, refundedQty: 2 }]);
            expect(rows.map((r) => r.amount)).toEqual([45, 45]);
            expect(rows.some((r) => r.isFirstActiveRow)).toBe(false);
        });

        test('a partly returned line is still active (first active row)', () => {
            const rows = placeRows(R, 12.5, [{ qty: 3, refundedQty: 1 }, { qty: 1 }]);
            expect(rows.map((r) => r.amount)).toEqual([12.5, 0]);
        });
    });

    describe('case 3: the shipping-only refund on a one-line order (the regression)', () => {
        // One line item, no refunded line items, a shipping_refund adjustment and one 11.97 refund transaction.
        const shippingOnlyRefund = () => ({
            refund_line_items: [],
            order_adjustments: [{ kind: 'shipping_refund', amount: '-11.97', tax_amount: '0.00' }],
            transactions: [tx('11.97')]
        });
        const LINES = [{ qty: 1 }];

        test.each([['11.97'], [null]])('total_refunded %p: the only (first active) row stores 11.97', (totalRefunded) => {
            const refunds = [shippingOnlyRefund()];
            const orderTotal = R.orderRefundedTotal(totalRefunded, refunds);
            expect(orderTotal).toBe(11.97);
            const rows = placeRows(R, orderTotal, LINES);
            expect(rows).toEqual([{ isReturned: false, isFirstActiveRow: true, amount: 11.97 }]);
        });

        test('the refunded tax that goes with it is 0 (the repair values: 11.97 and 0)', () => {
            const F = loadFeeTax();
            const refunds = [shippingOnlyRefund()];
            const rowAmount = R.rowRefundedAmountFor(R.orderRefundedTotal('11.97', refunds), false, true);
            expect(F.refundedTaxForRow(F.refundedTaxFromRefunds(refunds), rowAmount)).toBe(0);
        });

        test('the pre-v54 rule stores 0 on the same fixture, so this fixture tells the old rule from the new one', () => {
            const orderTotal = R.orderRefundedTotal('11.97', [shippingOnlyRefund()]);
            expect(preV54Rule(orderTotal, false)).toBe(0);
            expect(R.rowRefundedAmountFor(orderTotal, false, true)).toBe(11.97);
            // The old line is not in the webhook any more.
            expect(SRC).not.toContain(PRE_V54_RULE_LINE);
        });
    });

    describe('case 4: an amount-only partial refund on a two-line order', () => {
        test('refund of 5.00 with no line items: first active row 5.00, second row 0', () => {
            const refunds = [{ refund_line_items: [], order_adjustments: [{ kind: 'refund_discrepancy', amount: '-5.00', tax_amount: '0.00' }], transactions: [tx('5.00')] }];
            const orderTotal = R.orderRefundedTotal(null, refunds);
            expect(orderTotal).toBe(5);
            expect(placeRows(R, orderTotal, [{ qty: 1 }, { qty: 1 }]).map((r) => r.amount)).toEqual([5, 0]);
            expect(placeRows(R, R.orderRefundedTotal('5.00', refunds), [{ qty: 1 }, { qty: 1 }]).map((r) => r.amount)).toEqual([5, 0]);
        });
    });
});

// ---------------------------------------------------------------------------------------------
// Case 5: handler wiring pins (source text; the handler runs on Deno and is not executed by Jest)
// ---------------------------------------------------------------------------------------------
describe('handler wiring (index.ts line-item loop, insert literal and update path)', () => {
    const TOTAL_LINE = 'const orderTotalRefunded = orderRefundedTotal(order.total_refunded, order.refunds);';
    const ROW_LINE = 'const rowRefundedAmount = rowRefundedAmountFor(orderTotalRefunded, isReturned, isFirstActiveRow);';
    const TAX_LINE = 'const rowRefundedTax = refundedTaxForRow(orderRefundedTax, rowRefundedAmount);';

    test('the handler calls each helper exactly once, with the order and row inputs', () => {
        expect(count(HANDLER, /orderRefundedTotal\(/g)).toBe(1);
        expect(count(HANDLER, /rowRefundedAmountFor\(/g)).toBe(1);
        expect(HANDLER).toContain(TOTAL_LINE);
        expect(HANDLER).toContain(ROW_LINE);
    });

    test('the old inline arithmetic is gone from the handler', () => {
        expect(HANDLER).not.toMatch(/parseFloat\(order\.total_refunded\)/);
        expect(HANDLER).not.toMatch(/kind === 'refund'/);
        expect(HANDLER).not.toMatch(/let orderTotalRefunded\b/);
    });

    test('first active row is still the first non-returned line', () => {
        expect(HANDLER).toContain('const isFirstActiveRow = !isReturned && !orderLevelAssigned;');
        expect(HANDLER).toContain('if (isFirstActiveRow) orderLevelAssigned = true;');
    });

    test('order: first-active rule, then the order total, then the row amount, then the row refunded tax', () => {
        const firstActive = HANDLER.indexOf('const isFirstActiveRow = !isReturned && !orderLevelAssigned;');
        const total = HANDLER.indexOf(TOTAL_LINE);
        const row = HANDLER.indexOf(ROW_LINE);
        const tax = HANDLER.indexOf(TAX_LINE);
        expect(firstActive).toBeGreaterThan(-1);
        expect(total).toBeGreaterThan(firstActive);
        expect(row).toBeGreaterThan(total);
        expect(tax).toBeGreaterThan(row);
        expect(HANDLER.indexOf('const rowRefundedAmount =')).toBe(row);
    });

    test('the insert literal still stores refunded_amount from the row amount', () => {
        const start = SRC.indexOf('ledgerRows.push({');
        expect(start).toBeGreaterThan(-1);
        const literal = SRC.slice(start, SRC.indexOf('});', start));
        expect(literal).toContain('refunded_amount: rowRefundedAmount,');
        expect(literal).toContain('refunded_tax: rowRefundedTax,');
    });

    test('the update path never drops refunded_amount (a later delivery always rewrites it)', () => {
        expect(SRC).not.toMatch(/delete\s+updatePayload\.refunded_amount/);
    });
});
