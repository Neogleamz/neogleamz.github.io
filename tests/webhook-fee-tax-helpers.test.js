/**
 * feat/profit-numbers-fix Batch 3 - shopify-webhook FEE TAX DECISIONS block and handler wiring.
 *
 * The webhook is Deno TypeScript and cannot be imported by Jest, so this test reads the REAL source,
 * extracts the block between the FEE TAX DECISIONS sentinels, strips its (deliberately few) type
 * annotations and evaluates it (same loader pattern as tests/webhook-label-tags.test.js 12-30).
 * The handler edits are not executed here; they are pinned as source text at the end of this file.
 * Plan: docs/plans/feat-profit-numbers-fix-pass3.md, "Test plan". All fixtures are synthetic.
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'shopify-webhook', 'index.ts'), 'utf8');
const FBEGIN = '// --- FEE TAX DECISIONS (BEGIN) ---';
const FEND = '// --- FEE TAX DECISIONS (END) ---';
const PEND = '// --- LABEL POSTAGE PRECEDENCE (END) ---';
const HAS_BLOCK = SRC.indexOf(FBEGIN) !== -1 && SRC.indexOf(FEND) > SRC.indexOf(FBEGIN);
const FBLOCK = HAS_BLOCK ? SRC.slice(SRC.indexOf(FBEGIN), SRC.indexOf(FEND) + FEND.length) : '';
/** The request handler only (everything from serve( onwards), as tests/edge-function-security.test.js slices it. */
const HANDLER = SRC.slice(Math.max(0, SRC.indexOf('serve(async')));

/** Only `: string` / `: number` / `: any` annotations (each optionally `[]`) are allowed in the block. */
function stripTypes(block) {
    return block.replace(/(\w)\s*:\s*(?:string|number|any)(\[\])?(?=\s*[)=,])/g, '$1');
}
function loadFeeTax() {
    if (!HAS_BLOCK) throw new Error('FEE TAX DECISIONS block not found in shopify-webhook/index.ts');
    return new Function(`${stripTypes(FBLOCK)}\nreturn { isRealFeeSource, moneyToCents, storedFeeLock, feeWriteDecision, updatedRowNet, refundedTaxFromRefunds, refundedTaxForRow };`)();
}
const count = (s, re) => (s.match(re) || []).length;
const cents = (dollars) => Math.round(dollars * 100);

// ---------------------------------------------------------------------------------------------
// Sentinel block
// ---------------------------------------------------------------------------------------------
describe('FEE TAX DECISIONS sentinel block', () => {
    test('exists once, BEGIN before END, after the postage precedence block and before serve(async', () => {
        expect(SRC.split(FBEGIN)).toHaveLength(2);
        expect(SRC.split(FEND)).toHaveLength(2);
        expect(SRC.indexOf(FBEGIN)).toBeLessThan(SRC.indexOf(FEND));
        expect(SRC.indexOf(PEND)).toBeGreaterThan(-1);
        expect(SRC.indexOf(PEND)).toBeLessThan(SRC.indexOf(FBEGIN));
        expect(SRC.indexOf(FEND)).toBeLessThan(SRC.indexOf('serve(async'));
    });

    test('is self-contained: no import, Deno., supabase., parseFloat( or .action anywhere in it (comments included)', () => {
        expect(HAS_BLOCK).toBe(true);
        expect(FBLOCK).not.toMatch(/\bimport\b/);
        expect(FBLOCK).not.toMatch(/Deno\./);
        expect(FBLOCK).not.toMatch(/supabase\./);
        expect(FBLOCK).not.toMatch(/parseFloat\(/);
        expect(FBLOCK).not.toMatch(/\.action/);
        expect(FBLOCK).not.toMatch(/\bawait\b/);
    });

    test('uses only the allowed annotations: the stripped block compiles as plain JavaScript', () => {
        expect(HAS_BLOCK).toBe(true);
        expect(() => new Function(stripTypes(FBLOCK))).not.toThrow();
        // No return types, generics, casts or type declarations.
        expect(FBLOCK).not.toMatch(/function\s+\w+\s*\([^)]*\)\s*:/);
        expect(FBLOCK).not.toMatch(/\b(Record|Array|Promise|Map|Set)\s*</);
        expect(FBLOCK).not.toMatch(/\bas\s+(any|string|number|unknown)\b/);
        expect(FBLOCK).not.toMatch(/\binterface\s+\w+|\btype\s+\w+\s*=/);
        expect(FBLOCK).not.toMatch(/:\s*boolean\b/);
    });
});

// ---------------------------------------------------------------------------------------------
// Pure functions (loaded from the REAL source)
// ---------------------------------------------------------------------------------------------
describe('pure helpers', () => {
    let F;
    beforeAll(() => { F = loadFeeTax(); });

    describe('isRealFeeSource', () => {
        test.each(['shopify_order_tx', 'shopify_balance_tx', 'channel_report'])('%p is a REAL source', (src) => {
            expect(F.isRealFeeSource(src)).toBe(true);
        });
        test.each([
            ['estimated'], [null], [undefined], [''], ['SHOPIFY_ORDER_TX'], ['shopify_order_tx '], [' channel_report'],
            ['<i data-probe="fs">shopify_order_tx</i>'], [42], [{}], [['shopify_order_tx']]
        ])('%p is not a REAL source (exact string match only)', (src) => {
            expect(F.isRealFeeSource(src)).toBe(false);
        });
    });

    describe('moneyToCents', () => {
        test.each([
            ['2.50', 250], [2.5, 250], [' 1.00 ', 100], ['-0.42', -42], [0, 0], ['0', 0], ['0.00', 0], [0.1 + 0.2, 30], ['3.29', 329]
        ])('%p -> %p cents', (v, c) => {
            expect(F.moneyToCents(v)).toBe(c);
        });
        test.each([[null], [undefined], [''], ['   '], ['abc'], [NaN], [Infinity], [-Infinity], ['Infinity'], [{}], [[]]])('%p -> null', (v) => {
            expect(F.moneyToCents(v)).toBeNull();
        });
    });

    describe('storedFeeLock', () => {
        test('empty, not an array, NULL or estimated sources -> unlocked with 0 cents', () => {
            expect(F.storedFeeLock([])).toEqual({ locked: false, feeCents: 0 });
            expect(F.storedFeeLock(null)).toEqual({ locked: false, feeCents: 0 });
            expect(F.storedFeeLock(undefined)).toEqual({ locked: false, feeCents: 0 });
            expect(F.storedFeeLock('rows')).toEqual({ locked: false, feeCents: 0 });
            expect(F.storedFeeLock([{ fee_source: null, transaction_fees: 3.29 }, { fee_source: 'estimated', transaction_fees: 3.29 }]))
                .toEqual({ locked: false, feeCents: 0 });
        });

        test('one REAL row on a non-first row -> locked with that fee', () => {
            const rows = [
                { id: 1, fee_source: 'estimated', transaction_fees: 9.99 },
                { id: 2, fee_source: 'shopify_order_tx', transaction_fees: '2.75' }
            ];
            expect(F.storedFeeLock(rows)).toEqual({ locked: true, feeCents: 275 });
        });

        test('two REAL rows -> the larger fee; an estimate on a sibling row never counts', () => {
            expect(F.storedFeeLock([
                { fee_source: 'shopify_balance_tx', transaction_fees: 2.1 },
                { fee_source: 'channel_report', transaction_fees: 2.75 },
                { fee_source: 'estimated', transaction_fees: 50 }
            ])).toEqual({ locked: true, feeCents: 275 });
        });

        test('a REAL row with a negative or unreadable stored fee -> still locked, fee 0', () => {
            expect(F.storedFeeLock([{ fee_source: 'shopify_order_tx', transaction_fees: -1 }])).toEqual({ locked: true, feeCents: 0 });
            expect(F.storedFeeLock([{ fee_source: 'shopify_order_tx', transaction_fees: 'abc' }])).toEqual({ locked: true, feeCents: 0 });
            expect(F.storedFeeLock([{ fee_source: 'shopify_order_tx', transaction_fees: null }])).toEqual({ locked: true, feeCents: 0 });
            // a readable real fee beside an unreadable one still wins
            expect(F.storedFeeLock([
                { fee_source: 'shopify_order_tx', transaction_fees: 'abc' },
                { fee_source: 'shopify_order_tx', transaction_fees: 1.5 }
            ])).toEqual({ locked: true, feeCents: 150 });
        });

        test('wrong-case or markup sources -> unlocked; null and odd entries never throw', () => {
            expect(F.storedFeeLock([{ fee_source: 'SHOPIFY_ORDER_TX', transaction_fees: 2.75 }])).toEqual({ locked: false, feeCents: 0 });
            expect(F.storedFeeLock([{ fee_source: '<i data-probe="fs">channel_report</i>', transaction_fees: 2.75 }])).toEqual({ locked: false, feeCents: 0 });
            expect(() => F.storedFeeLock([null, undefined, 7, 'x', {}])).not.toThrow();
            expect(F.storedFeeLock([null, undefined, 7, 'x', {}])).toEqual({ locked: false, feeCents: 0 });
        });
    });

    describe('feeWriteDecision', () => {
        const UNLOCKED = { locked: false, feeCents: 0 };
        const LOCKED = { locked: true, feeCents: 275 };

        test('unlocked (new order or estimated order): the fresh estimate is written and used for the net', () => {
            expect(F.feeWriteDecision(UNLOCKED, true, 3.29)).toEqual({ locked: false, fee: 3.29, netFee: 3.29 });
            expect(F.feeWriteDecision(UNLOCKED, false, 0)).toEqual({ locked: false, fee: 0, netFee: 0 });
        });

        test('locked + first active row: fee not written (0), the net uses the stored real fee', () => {
            expect(F.feeWriteDecision(LOCKED, true, 3.29)).toEqual({ locked: true, fee: 0, netFee: 2.75 });
        });

        test('locked + any other row: the net uses 0 (the real fee is charged once per order)', () => {
            expect(F.feeWriteDecision(LOCKED, false, 0)).toEqual({ locked: true, fee: 0, netFee: 0 });
            expect(F.feeWriteDecision(LOCKED, false, 3.29)).toEqual({ locked: true, fee: 0, netFee: 0 });
        });

        test.each([[NaN], [undefined], [null], ['abc'], [Infinity]])('garbage fresh fee %p -> 0', (bad) => {
            expect(F.feeWriteDecision(UNLOCKED, true, bad)).toEqual({ locked: false, fee: 0, netFee: 0 });
        });

        test('a missing lock object is treated as unlocked', () => {
            expect(F.feeWriteDecision(null, true, 3.29)).toEqual({ locked: false, fee: 3.29, netFee: 3.29 });
        });
    });

    describe('updatedRowNet (cent-exact; price 100, discount 10, shipping 8, label 6.50, COGS 20)', () => {
        const ROW = { subtotal: 100, shipping: 8, discount_amount: 10 };

        test('unlocked estimate 3.29 -> 68.21', () => {
            const v = F.updatedRowNet(false, ROW, 3.29, 6.5, 20);
            expect(cents(v)).toBe(6821);
            expect(v).toBeCloseTo(68.21, 9);
        });

        test('locked real fee 2.75 -> 68.75', () => {
            const v = F.updatedRowNet(false, ROW, 2.75, 6.5, 20);
            expect(cents(v)).toBe(6875);
            expect(v).toBeCloseTo(68.75, 9);
        });

        test('returned row -> -(cogs) - postage = -26.50, the fee ignored', () => {
            expect(cents(F.updatedRowNet(true, ROW, 2.75, 6.5, 20))).toBe(-2650);
            expect(cents(F.updatedRowNet(true, ROW, 0, 6.5, 20))).toBe(-2650);
        });

        test('tax is never part of the net', () => {
            const withTax = { ...ROW, taxes: 5 };
            expect(cents(F.updatedRowNet(false, withTax, 3.29, 6.5, 20))).toBe(6821);
        });
    });

    // -----------------------------------------------------------------------------------------
    // Scenarios: the real helpers composed the way the retry loop wires them
    // -----------------------------------------------------------------------------------------
    describe('scenarios', () => {
        const ACTIVE = { subtotal: 100, shipping: 8, discount_amount: 10 };

        test('new order: no stored rows, so the fresh estimate is written (the literal stamps estimated, payout 0)', () => {
            const lock = F.storedFeeLock([]);
            expect(lock).toEqual({ locked: false, feeCents: 0 });
            const fd = F.feeWriteDecision(lock, true, 3.29);
            expect(fd).toEqual({ locked: false, fee: 3.29, netFee: 3.29 });
            const start = SRC.indexOf('ledgerRows.push({');
            const literal = SRC.slice(start, SRC.indexOf('});', start));
            expect(literal).toContain("fee_source: 'estimated',");
            expect(literal).toMatch(/actual_payout:\s*0,/);
        });

        test('update with a stored real fee preserved and net recomputed', () => {
            const existing = [
                { id: 1, line_item_id: 'L1', fee_source: 'shopify_order_tx', transaction_fees: 2.75, actual_payout: 100.25 },
                { id: 2, line_item_id: 'L2', fee_source: null, transaction_fees: 0, actual_payout: 0 }
            ];
            const lock = F.storedFeeLock(existing);
            expect(lock).toEqual({ locked: true, feeCents: 275 });
            const first = F.feeWriteDecision(lock, true, 3.29);
            expect(first).toEqual({ locked: true, fee: 0, netFee: 2.75 });
            expect(cents(F.updatedRowNet(false, ACTIVE, first.netFee, 6.5, 20))).toBe(6875);
            const second = F.feeWriteDecision(lock, false, 0);
            expect(second.netFee).toBe(0);
            // The stored rows are inputs only: nothing in them is changed by the decision.
            expect(existing[0]).toEqual({ id: 1, line_item_id: 'L1', fee_source: 'shopify_order_tx', transaction_fees: 2.75, actual_payout: 100.25 });
        });

        test('update with an estimated fee refreshed (fee and source written)', () => {
            const lock = F.storedFeeLock([
                { id: 1, fee_source: 'estimated', transaction_fees: 9.99 },
                { id: 2, fee_source: null, transaction_fees: 0 }
            ]);
            expect(lock.locked).toBe(false);
            const fd = F.feeWriteDecision(lock, true, 3.29);
            expect(fd).toEqual({ locked: false, fee: 3.29, netFee: 3.29 });
            expect(cents(F.updatedRowNet(false, ACTIVE, fd.netFee, 6.5, 20))).toBe(6821);
        });

        test('capture row moving after a return: the real fee is charged once, on the new first active row', () => {
            // Row A was the first row and holds the real fee; it is now returned. Row B is the new first active row.
            const existing = [
                { id: 'A', line_item_id: '1', transaction_type: 'Refunded - Restocked', fee_source: 'shopify_balance_tx', transaction_fees: 2.75 },
                { id: 'B', line_item_id: '2', transaction_type: 'Standard', fee_source: null, transaction_fees: 0 }
            ];
            const lock = F.storedFeeLock(existing);
            expect(lock).toEqual({ locked: true, feeCents: 275 });
            const a = F.feeWriteDecision(lock, false, 0);
            const b = F.feeWriteDecision(lock, true, 3.29);
            expect(a).toEqual({ locked: true, fee: 0, netFee: 0 });
            expect(b).toEqual({ locked: true, fee: 0, netFee: 2.75 });
            expect(cents(F.updatedRowNet(true, { subtotal: 0, shipping: 0, discount_amount: 0 }, a.netFee, 0, 20))).toBe(-2000);
            expect(cents(F.updatedRowNet(false, ACTIVE, b.netFee, 6.5, 20))).toBe(6875);
            // A new line inserted into the locked order gets fee 0, even if it would be the first active row.
            const c = F.feeWriteDecision(lock, false, 0);
            expect(c.fee).toBe(0);
            expect(F.feeWriteDecision(lock, true, 3.29).fee).toBe(0);
            // Stored nets add up to exactly one real fee.
            expect(cents(a.netFee + b.netFee + c.netFee)).toBe(275);
        });

        test('ghost cancel carries no payout key', () => {
            const start = SRC.indexOf('const ghostUpdate');
            expect(start).toBeGreaterThan(-1);
            const literal = SRC.slice(start, SRC.indexOf('};', start));
            expect(literal).not.toMatch(/actual_payout/);
            expect(literal).toContain("transaction_type: 'Cancelled'");
        });
    });

    describe('refundedTaxFromRefunds (exact refunded tax from refund records)', () => {
        const lineRefund = (...taxes) => ({ refund_line_items: taxes.map((t, k) => ({ line_item_id: 100 + k, quantity: 1, total_tax: t })), order_adjustments: [] });
        const shipRefund = (tax, extra) => ({
            refund_line_items: [],
            order_adjustments: [{ kind: 'shipping_refund', amount: '-8.00', tax_amount: tax }].concat(extra || [])
        });
        const amountOnly = () => ({
            refund_line_items: [],
            order_adjustments: [{ kind: 'refund_discrepancy', amount: '-5.00', tax_amount: '0.00' }],
            transactions: [{ kind: 'refund', status: 'success', amount: '5.00' }]
        });

        test.each([[null], [undefined], [[]]])('%p -> null', (v) => {
            expect(F.refundedTaxFromRefunds(v)).toBeNull();
        });

        test('one line item total_tax 2.50 -> 2.5', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('2.50')])).toBe(2.5);
        });

        test('a zero line tax is an exact 0, not unknown', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('0.00')])).toBe(0);
        });

        test('shipping refund tax_amount -0.42 -> 0.42 (absolute value)', () => {
            expect(F.refundedTaxFromRefunds([shipRefund('-0.42')])).toBe(0.42);
        });

        test('line + shipping refund in one refund -> the sum, in cents (2.50 + 0.42 = 2.92)', () => {
            const r = lineRefund('2.50');
            r.order_adjustments = [{ kind: 'shipping_refund', amount: '-8.00', tax_amount: '-0.42' }];
            expect(F.refundedTaxFromRefunds([r])).toBe(2.92);
        });

        test('several refunds -> the sum (1.10 + 2.20 + 0.33 = 3.63)', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('1.10'), lineRefund('2.20'), shipRefund('0.33')])).toBe(3.63);
            expect(F.refundedTaxFromRefunds([lineRefund('0.10', '0.20')])).toBe(0.3);
        });

        test('an amount-only refund -> null (no tax is attributed)', () => {
            expect(F.refundedTaxFromRefunds([amountOnly()])).toBeNull();
            expect(F.refundedTaxFromRefunds([amountOnly(), amountOnly()])).toBeNull();
        });

        test('shipping refund plus an extra amount-only adjustment -> the shipping tax only', () => {
            expect(F.refundedTaxFromRefunds([shipRefund('0.00', [{ kind: 'refund_discrepancy', amount: '-2.00', tax_amount: '0.00' }])])).toBe(0);
            expect(F.refundedTaxFromRefunds([shipRefund('-0.42', [{ kind: 'refund_discrepancy', amount: '-2.00', tax_amount: '-9.99' }])])).toBe(0.42);
        });

        test('a mixed list (one known shape, one amount-only) -> the known sum', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('1.25'), amountOnly()])).toBe(1.25);
            expect(F.refundedTaxFromRefunds([amountOnly(), shipRefund('-0.50')])).toBe(0.5);
        });

        test('negative and positive values give the same result; numbers work as well as strings', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('-2.50')])).toBe(2.5);
            expect(F.refundedTaxFromRefunds([lineRefund(2.5)])).toBe(2.5);
            expect(F.refundedTaxFromRefunds([lineRefund(-2.5)])).toBe(2.5);
            expect(F.refundedTaxFromRefunds([shipRefund(-0.42)])).toBe(0.42);
            expect(F.refundedTaxFromRefunds([shipRefund(0.42)])).toBe(0.42);
        });

        test('an unreadable or missing tax value on a known-shape refund -> null (never exact from garbage)', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('abc')])).toBeNull();
            expect(F.refundedTaxFromRefunds([lineRefund('')])).toBeNull();
            expect(F.refundedTaxFromRefunds([{ refund_line_items: [{ line_item_id: 1, quantity: 1 }] }])).toBeNull();
            expect(F.refundedTaxFromRefunds([{ refund_line_items: [], order_adjustments: [{ kind: 'shipping_refund', amount: '-8.00' }] }])).toBeNull();
            expect(F.refundedTaxFromRefunds([shipRefund('abc')])).toBeNull();
            // one unreadable refund spoils the whole order value
            expect(F.refundedTaxFromRefunds([lineRefund('1.00'), lineRefund('abc')])).toBeNull();
        });

        test('absurdly large -> null (above the column size, 99,999,999.99)', () => {
            expect(F.refundedTaxFromRefunds([lineRefund('123456789.00')])).toBeNull();
            expect(F.refundedTaxFromRefunds([lineRefund('1e12')])).toBeNull();
        });

        test("cent rounding: '2.499' -> 2.5", () => {
            expect(F.refundedTaxFromRefunds([lineRefund('2.499')])).toBe(2.5);
        });

        test('never throws on null entries or odd shapes', () => {
            const odd = [[null], [{}], [undefined, 7, 'x'], 'notarray', {}, 42, [{ refund_line_items: null }],
                [{ refund_line_items: 'x' }], [{ refund_line_items: [null] }], [{ order_adjustments: [null] }], [{ order_adjustments: 'x' }]];
            odd.forEach((v) => {
                expect(() => F.refundedTaxFromRefunds(v)).not.toThrow();
                const out = F.refundedTaxFromRefunds(v);
                expect(out === null || (typeof out === 'number' && isFinite(out))).toBe(true);
            });
            expect(F.refundedTaxFromRefunds([null])).toBeNull();
            expect(F.refundedTaxFromRefunds([{}])).toBeNull();
            expect(F.refundedTaxFromRefunds('notarray')).toBeNull();
            expect(F.refundedTaxFromRefunds({})).toBeNull();
        });
    });

    describe('refundedTaxForRow', () => {
        test('the order value only on a row with a positive refunded amount', () => {
            expect(F.refundedTaxForRow(2.5, 30)).toBe(2.5);
            expect(F.refundedTaxForRow(0, 30)).toBe(0);
        });
        test.each([[0], [null], [undefined], [-5], [NaN]])('row refunded amount %p -> null', (amt) => {
            expect(F.refundedTaxForRow(2.5, amt)).toBeNull();
        });
        test('an unknown order value stays null; a NaN order value is null', () => {
            expect(F.refundedTaxForRow(null, 30)).toBeNull();
            expect(F.refundedTaxForRow(NaN, 30)).toBeNull();
        });
    });
});

// ---------------------------------------------------------------------------------------------
// Handler wiring pins (source text; the handler runs on Deno and is not executed by Jest)
// ---------------------------------------------------------------------------------------------
describe('handler wiring (index.ts retry loop and insert literal)', () => {
    test('the fee lock is read once per attempt, after the existing-rows select and before the per-row loop', () => {
        const lockAt = SRC.indexOf('const feeLock = storedFeeLock(existingRecords || []);');
        expect(lockAt).toBeGreaterThan(SRC.indexOf('const { data: existingRecords } = await supabase'));
        expect(lockAt).toBeLessThan(SRC.indexOf('ledgerRows.forEach(baseRow => {'));
        expect(count(SRC, /storedFeeLock\(existingRecords \|\| \[\]\)/g)).toBe(1);
    });

    test('the update branch uses feeWriteDecision and updatedRowNet (net from fd.netFee); no payout is computed', () => {
        expect(SRC).toMatch(/const fd = feeWriteDecision\(feeLock,/);
        expect(SRC).toContain('updatedRowNet(isReturnedRow, row, fd.netFee, dbShippingCost, dbCogs)');
        expect(SRC).not.toMatch(/\bupdatedPayout\b/);
        expect(SRC).not.toMatch(/row\.actual_payout\s*=/);
    });

    test('the update payload never carries a payout; a locked order loses its fee and fee source keys; an unknown refunded tax never blanks a stored one', () => {
        const payloadAt = SRC.indexOf('const updatePayload = { ...row };');
        expect(payloadAt).toBeGreaterThan(-1);
        const updateCall = SRC.indexOf("supabase.from('sales_ledger').update(updatePayload)", payloadAt);
        expect(updateCall).toBeGreaterThan(payloadAt);
        const body = SRC.slice(payloadAt, updateCall);
        expect(body).toContain('delete updatePayload.actual_payout;');
        const lockedAt = body.indexOf('if (fd.locked)');
        expect(lockedAt).toBeGreaterThan(-1);
        const lockedBranch = body.slice(lockedAt, lockedAt + 200);
        expect(lockedBranch).toContain('delete updatePayload.transaction_fees;');
        expect(lockedBranch).toContain('delete updatePayload.fee_source;');
        expect(body).toContain('if (updatePayload.refunded_tax === null) delete updatePayload.refunded_tax;');
    });

    test('a new line in a locked order gets fee 0 and its stored net moves by the same cents', () => {
        const elseAt = SRC.indexOf("updatePromises.push(supabase.from('sales_ledger').update(updatePayload)");
        expect(elseAt).toBeGreaterThan(-1);
        const insertBranch = SRC.slice(elseAt, SRC.indexOf('insertRows.push(row);', elseAt));
        expect(insertBranch).toContain('feeLock.locked');
        expect(insertBranch).toMatch(/row\.transaction_fees\s*=\s*0;/);
        expect(count(insertBranch, /row\.net_profit\s*=/g)).toBeGreaterThanOrEqual(2);
    });

    test('every value ever assigned to fee_source in index.ts is the literal estimated', () => {
        const assigned = [...SRC.matchAll(/fee_source\s*(?::|=(?!=))\s*([^;,\n}]+)/g)].map((m) => m[1].trim());
        expect(assigned.length).toBeGreaterThanOrEqual(1);
        assigned.forEach((v) => expect(v).toBe("'estimated'"));
    });

    test('refunded tax is computed once per order and stored only through refundedTaxForRow', () => {
        expect(SRC).toContain('const orderRefundedTax = refundedTaxFromRefunds(order.refunds);');
        const rowAmt = SRC.indexOf('const rowRefundedAmount =');
        const rowTax = SRC.indexOf('const rowRefundedTax = refundedTaxForRow(orderRefundedTax, rowRefundedAmount);');
        expect(rowAmt).toBeGreaterThan(-1);
        expect(rowTax).toBeGreaterThan(rowAmt);
        const start = SRC.indexOf('ledgerRows.push({');
        const literal = SRC.slice(start, SRC.indexOf('});', start));
        expect(literal).toContain('refunded_tax: rowRefundedTax,');
        expect(literal).toContain('transaction_fees: rowFee,');
        expect(literal).toMatch(/actual_payout:\s*0,/);
    });

    test('the old payout estimate is gone (truePayout, rowPayout)', () => {
        expect(SRC).not.toMatch(/\btruePayout\b/);
        expect(SRC).not.toMatch(/\browPayout\b/);
    });

    test('ghost cancel: no actual_payout anywhere in the ghost block', () => {
        const start = SRC.indexOf('existingToCancel.forEach((ghost: any) => {');
        expect(start).toBeGreaterThan(-1);
        const body = SRC.slice(start, SRC.indexOf('if (insertRows.length > 0)', start));
        expect(body).not.toMatch(/actual_payout/);
        expect(body).toContain("transaction_type: 'Cancelled'");
    });

    test('the handler reads and parses the body no more often than before (no new req.arrayBuffer(), JSON.parse( or .action)', () => {
        expect(count(HANDLER, /req\.arrayBuffer\(\)/g)).toBe(2);
        expect(count(HANDLER, /JSON\.parse\(/g)).toBe(2);
        expect(count(SRC, /\.action\b/g)).toBe(1);
    });
});
