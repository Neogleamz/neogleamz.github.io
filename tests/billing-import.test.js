/**
 * @jest-environment jsdom
 *
 * feat/label-cost-source Batch 1 - Shopify Billing CSV importer helpers.
 * Uses the REAL helpers from assets/js/neogleamz-engine.js (system-tools-module.js is not loadable
 * in Jest, so the importer delegates every decision to these pure functions).
 * Plan: docs/plans/feat-label-cost-source-1.md section 6.
 */
const fs = require('fs');
const path = require('path');

beforeAll(() => {
    window.sysLog = jest.fn();
    require('../assets/js/neogleamz-engine.js');
});

const HEADERS = { categoryKey: 'Charge category', orderKey: 'Order', amountKey: 'Amount' };
const csvRow = (category, order, amount) => ({ 'Charge category': category, Order: order, Amount: amount });

// ---------- amount parser ----------
describe('parseBillingAmountCents (strict, string-based, integer cents)', () => {
    test.each([
        ['9.11', 911], ['$9.11', 911], ['9.11 USD', 911], ['  $9.11 usd ', 911], ['9.1', 910], ['9', 900],
        ['0.01', 1], ['500.00', 50000], [9.11, 911], [4.5, 450], [12, 1200]
    ])('accepts %p -> %i cents', (raw, cents) => {
        expect(window.parseBillingAmountCents(raw)).toEqual({ ok: true, cents, reason: '' });
    });

    test('thousands separators parse exactly (cap raised for the check)', () => {
        expect(window.parseBillingAmountCents('1,234.56', { maxCents: 1000000 })).toEqual({ ok: true, cents: 123456, reason: '' });
        expect(window.parseBillingAmountCents('$1,234.56 USD', { maxCents: 1000000 }).cents).toBe(123456);
        expect(window.parseBillingAmountCents('1,23.45', { maxCents: 1000000 }).ok).toBe(false);
    });

    test.each([
        ['', 'empty amount'], ['   ', 'empty amount'], [null, 'empty amount'], [undefined, 'empty amount'],
        ['abc', 'amount is not a number'], [NaN, 'amount is not a number'], [Infinity, 'amount is not a number'],
        ['0', 'zero amount'], ['0.00', 'zero amount'], [0, 'zero amount'],
        ['-9.11', 'negative'], ['$-9.11', 'negative'], [-9.11, 'negative'], ['(9.11)', 'parentheses'],
        ['9.111', 'more than 2 decimals'], ['1.005', 'more than 2 decimals'], [1.005, 'more than 2 decimals'],
        ['500.01', 'cap'], ['1,234.56', 'cap'], ['9.11.2', 'amount is not a number'], ['1e3', 'amount is not a number']
    ])('rejects %p with a reason containing %p', (raw, reason) => {
        const r = window.parseBillingAmountCents(raw);
        expect(r.ok).toBe(false);
        expect(r.cents).toBe(0);
        expect(r.reason).toContain(reason);
    });

    test('no float drift: cents are exact for inputs that drift as floats', () => {
        expect(window.parseBillingAmountCents('0.29').cents).toBe(29);      // 0.29 * 100 = 28.999999999999996
        expect(window.parseBillingAmountCents('4.35').cents).toBe(435);     // 4.35 * 100 = 434.99999999999994
        expect(window.parseBillingAmountCents('1.15').cents).toBe(115);
        const sum = ['0.10', '0.20'].reduce((s, v) => s + window.parseBillingAmountCents(v).cents, 0);
        expect(sum).toBe(30);
    });
});

// ---------- header detection ----------
describe('detectBillingCsvHeaders', () => {
    test('both known category spellings are accepted', () => {
        expect(window.detectBillingCsvHeaders([csvRow('Shipping', '#1', '1')])).toMatchObject({ ok: true, categoryKey: 'Charge category', orderKey: 'Order', amountKey: 'Amount' });
        expect(window.detectBillingCsvHeaders([{ 'Charge Category': 'Shipping', Order: '#1', Amount: '1' }])).toMatchObject({ ok: true, categoryKey: 'Charge Category' });
    });

    test('headers are collected across rows (SheetJS omits empty cells per row)', () => {
        const res = window.detectBillingCsvHeaders([{ 'Charge category': 'App' }, { Order: '#1', Amount: '2' }]);
        expect(res.ok).toBe(true);
    });

    test('a missing column fails closed with an error naming the headers that were found', () => {
        const res = window.detectBillingCsvHeaders([{ Category: 'Shipping', 'Order name': '#1', Total: '1' }]);
        expect(res.ok).toBe(false);
        expect(res.missing).toEqual(['Charge category', 'Order', 'Amount']);
        expect(res.error).toContain('Charge category, Order, Amount');
        expect(res.error).toContain('Headers found: Category, Order name, Total');
        expect(window.detectBillingCsvHeaders([]).error).toContain('Headers found: (none)');
    });
});

// ---------- normalizer ----------
describe('normalizeBillingCharges', () => {
    test('base tag extraction, label categories, non-# rows counted as skipped, bad tags rejected', () => {
        const rows = [
            csvRow('Shipping labels', '#1055-F1', '4.55'),  // row 2
            csvRow('Shipping label', '#1055', '$1.00'),      // row 3
            csvRow('return', '#1060', '6'),                  // row 4
            csvRow('Label adjustment', '#1061', '2.10'),     // row 5
            csvRow('Shipping', 'Order 1062', '3.00'),        // row 6: no # tag
            csvRow('Shipping', '', '3.00'),                  // row 7: no order
            csvRow('App fee', '#1063', '9.99'),              // row 8: not a label charge
            csvRow('Shipping', '#ABC-1', '3.00'),            // row 9: not #digits
            csvRow('Shipping', '#1064', '(3.00)'),           // row 10: credit
            csvRow('Shipping', '#1065', '3.001'),            // row 11: 3 decimals
            csvRow('Shipping', "#1066'); drop table--", '1') // row 12: hostile tag never reaches a query
        ];
        const n = window.normalizeBillingCharges(rows, HEADERS);
        expect(n.charges).toEqual([
            { rowNum: 2, orderId: '#1055', cents: 455 },
            { rowNum: 3, orderId: '#1055', cents: 100 },
            { rowNum: 4, orderId: '#1060', cents: 600 },
            { rowNum: 5, orderId: '#1061', cents: 210 }
        ]);
        expect(n.skippedNoOrder).toEqual([{ rowNum: 6 }, { rowNum: 7 }]);
        expect(n.ignoredNonLabel).toBe(1);
        expect(n.rejected.map(r => [r.rowNum, r.reason])).toEqual([
            [9, 'order tag is not #<digits>'],
            [10, 'negative amount (parentheses); credits are reported, never stored'],
            [11, 'more than 2 decimals'],
            [12, 'order tag is not #<digits>']
        ]);
        expect(n.charges.every(c => /^#\d+$/.test(c.orderId))).toBe(true);
    });
});

// ---------- plan builder ----------
const L = (id, order_id, cost = 0) => ({ id, order_id, actual_shipping_cost: cost });
const norm = (charges, extra = {}) => ({ charges, rejected: [], skippedNoOrder: [], ...extra });
const C = (rowNum, orderId, cents) => ({ rowNum, orderId, cents });

describe('buildBillingImportPlan', () => {
    test('one label per row; extra labels pooled into the first row; rows without a label zeroed', () => {
        const plan = window.buildBillingImportPlan(
            norm([C(2, '#100', 455), C(3, '#100', 300), C(4, '#100', 120), C(5, '#200', 700)]),
            [L('b', '#100', 9.99), L('a', '#100', 0), L('c', '#200', 1), L('d', '#200', 2), L('e', '#300', 5)]
        );
        expect(plan.updates).toEqual([
            { id: 'a', order_id: '#100', actual_shipping_cost: 5.75, old_shipping_cost: 0 },   // 4.55 + pooled 1.20
            { id: 'b', order_id: '#100', actual_shipping_cost: 3, old_shipping_cost: 9.99 },
            { id: 'c', order_id: '#200', actual_shipping_cost: 7, old_shipping_cost: 1 },
            { id: 'd', order_id: '#200', actual_shipping_cost: 0, old_shipping_cost: 2 }       // zeroed sibling
        ]);
        expect(plan.totalCents).toBe(1575);
        expect(plan.matchedOrders).toBe(2);
        // Order totals equal the CSV: no double count across rows (F-A).
        const byOrder = (o) => plan.updates.filter(u => u.order_id === o).reduce((s, u) => s + Math.round(u.actual_shipping_cost * 100), 0);
        expect(byOrder('#100')).toBe(875);
        expect(byOrder('#200')).toBe(700);
        // Ledger rows of orders not in the CSV are never touched.
        expect(plan.updates.some(u => u.id === 'e')).toBe(false);
    });

    test('F-B: only rows that receive a cost > 0 are source-stamp candidates; zeroed siblings are not', () => {
        const plan = window.buildBillingImportPlan(norm([C(2, '#200', 700)]), [L('c', '#200'), L('d', '#200', 2)]);
        expect(plan.sourceStampIds).toEqual(['c']);
        expect(plan.updates.find(u => u.id === 'd').actual_shipping_cost).toBe(0);
        // Batch 1: no update object carries a postage_source key.
        expect(plan.updates.every(u => !('postage_source' in u))).toBe(true);
        expect(Object.keys(plan.updates[0]).sort()).toEqual(['actual_shipping_cost', 'id', 'old_shipping_cost', 'order_id']);
    });

    test('unmatched CSV orders are always reported, even when other orders match', () => {
        const plan = window.buildBillingImportPlan(norm([C(2, '#100', 455), C(3, '#999', 300), C(4, '#999', 100)]), [L('a', '#100')]);
        expect(plan.unmatchedInLedger).toEqual([{ orderId: '#999', cents: 400, labels: 2 }]);
        expect(plan.totalCents).toBe(455);
        expect(plan.matchedOrders).toBe(1);
    });

    test('rejected and no-order rows pass through to the report', () => {
        const rejected = [{ rowNum: 9, order: '#1', reason: 'zero amount' }];
        const plan = window.buildBillingImportPlan(norm([], { rejected, skippedNoOrder: [{ rowNum: 3 }] }), []);
        expect(plan.rejected).toBe(rejected);
        expect(plan.skippedNoOrder).toEqual([{ rowNum: 3 }]);
        expect(plan.updates).toEqual([]);
        expect(plan.totalCents).toBe(0);
    });

    test('deterministic and idempotent: any CSV or ledger order gives the same plan; a re-import is all "unchanged"', () => {
        const charges = [C(2, '#100', 455), C(3, '#100', 300), C(4, '#100', 120), C(5, '#200', 700), C(6, '#30', 250)];
        const ledger = [L('b', '#100'), L('a', '#100'), L('c', '#200'), L('d', '#200'), L('f', '#30')];
        const ref = window.buildBillingImportPlan(norm(charges), ledger);
        const reversed = window.buildBillingImportPlan(norm(charges.slice().reverse()), ledger.slice().reverse());
        expect(reversed).toEqual(ref);
        expect(ref.updates.map(u => u.order_id)).toEqual(['#30', '#100', '#100', '#200', '#200']); // numeric order-id order
        // Apply the plan, then import the same CSV again: identical plan, every row already equal.
        const applied = ledger.map(r => ({ ...r, actual_shipping_cost: ref.updates.find(u => u.id === r.id).actual_shipping_cost }));
        const again = window.buildBillingImportPlan(norm(charges), applied);
        expect(again.updates.map(u => [u.id, u.actual_shipping_cost])).toEqual(ref.updates.map(u => [u.id, u.actual_shipping_cost]));
        expect(again.unchangedCount).toBe(again.updates.length);
    });

    test('integer-cent pooling has no float drift', () => {
        const charges = Array.from({ length: 10 }, (_v, i) => C(i + 2, '#1', 10)); // ten $0.10 labels
        const plan = window.buildBillingImportPlan(norm(charges), [L('a', '#1')]);
        expect(plan.updates[0].actual_shipping_cost).toBe(1);
        expect(plan.totalCents).toBe(100);
    });
});

// ---------- paged, chunked ledger lookup ----------
/** PostgREST-like mock: select/in/gt/order/limit with a server max_rows cap. */
function makeClient(allRows, serverCap, failOnCall = -1) {
    const calls = [];
    return {
        calls,
        from(table) {
            const state = { table, after: null, limit: Infinity, inList: null, cols: '' };
            const builder = {
                select(cols) { state.cols = cols; return builder; },
                in(col, list) { state.inCol = col; state.inList = list.slice(); return builder; },
                gt(col, value) { state.after = value; return builder; },
                order(col, o) { state.ordered = col === 'id' && o && o.ascending === true; return builder; },
                limit(n) { state.limit = n; return builder; },
                then(resolve, reject) {
                    calls.push({ ...state });
                    if (calls.length - 1 === failOnCall) return Promise.resolve({ data: null, error: { message: 'boom' } }).then(resolve, reject);
                    const page = allRows
                        .filter(r => !state.inList || state.inList.includes(r.order_id))
                        .filter(r => state.after === null || r.id > state.after)
                        .sort((a, b) => (a.id < b.id ? -1 : 1))
                        .slice(0, Math.min(state.limit, serverCap));
                    return Promise.resolve({ data: page, error: null }).then(resolve, reject);
                }
            };
            return builder;
        }
    };
}
function ledgerFixture(orders, rowsPerOrder) {
    const rows = [];
    for (let o = 0; o < orders; o++) {
        for (let k = 0; k < rowsPerOrder; k++) rows.push({ id: `id-${String(o).padStart(5, '0')}-${k}`, order_id: `#${1000 + o}`, actual_shipping_cost: 0 });
    }
    return rows;
}

describe('fetchBillingLedgerRows (chunked .in() + keyset pages)', () => {
    test('2,500 orders x 2 rows under a 1,000-row server cap: every row exactly once, chunks of 100', async () => {
        const rows = ledgerFixture(2500, 2);
        const client = makeClient(rows, 1000);
        const ids = rows.map(r => r.order_id);
        const res = await window.fetchBillingLedgerRows(client, ids);
        expect(res.error).toBeNull();
        expect(res.data).toHaveLength(5000);
        expect(new Set(res.data.map(r => r.id)).size).toBe(5000);
        expect(client.calls.every(c => c.table === 'sales_ledger' && c.ordered && c.inCol === 'order_id' && c.inList.length <= 100)).toBe(true);
        expect(client.calls.every(c => c.cols === 'id, order_id, actual_shipping_cost')).toBe(true); // no postage_source before G1
        expect(new Set(client.calls.map(c => c.inList.join('|'))).size).toBe(25);
    });

    test('a server cap smaller than one chunk is paged by id, not truncated', async () => {
        const rows = ledgerFixture(100, 30); // 3,000 rows in one chunk
        const client = makeClient(rows, 1000);
        const res = await window.fetchBillingLedgerRows(client, rows.map(r => r.order_id));
        expect(res.data).toHaveLength(3000);
        expect(client.calls.length).toBe(4); // 3 full pages + the empty stop page
    });

    test('an error on any page returns { data: null, error } (never a partial silent result)', async () => {
        const rows = ledgerFixture(300, 2); // 3 chunks, 2 calls each (data page + empty stop page)
        const ok = await window.fetchBillingLedgerRows(makeClient(rows, 1000), rows.map(r => r.order_id));
        expect(ok.data).toHaveLength(600);
        const failed = await window.fetchBillingLedgerRows(makeClient(rows, 1000, 3), rows.map(r => r.order_id)); // fails mid chunk 2
        expect(failed.data).toBeNull();
        expect(failed.error).toEqual({ message: 'boom' });
    });

    test('ids that are not #digits never reach the query; no ids means no request', async () => {
        const client = makeClient(ledgerFixture(3, 1), 1000);
        await window.fetchBillingLedgerRows(client, ['#1000', '#1000', "#1001') or 1=1--", 'x', 42, '#1002']);
        expect(client.calls[0].inList).toEqual(['#1000', '#1002']);
        const empty = makeClient([], 1000);
        expect(await window.fetchBillingLedgerRows(empty, [])).toEqual({ data: [], error: null });
        expect(empty.calls).toHaveLength(0);
        expect((await window.fetchBillingLedgerRows(null, ['#1'])).error).toBeInstanceOf(Error);
    });
});

// ---------- dry run + rollback CSV ----------
describe('dry run and rollback CSV', () => {
    test('the whole preview path (headers -> normalize -> lookup -> plan) issues reads only', async () => {
        const writes = [];
        const client = makeClient([L('a', '#1055', 1.5), L('b', '#1055', 0)], 1000);
        ['update', 'upsert', 'insert', 'delete'].forEach(m => { client[m] = () => writes.push(m); });
        const rows = [csvRow('Shipping label', '#1055-F1', '4.55')];
        const headers = window.detectBillingCsvHeaders(rows);
        const n = window.normalizeBillingCharges(rows, headers);
        const { data } = await window.fetchBillingLedgerRows(client, n.charges.map(c => c.orderId));
        const plan = window.buildBillingImportPlan(n, data);
        expect(plan.updates.map(u => u.actual_shipping_cost)).toEqual([4.55, 0]);
        expect(writes).toEqual([]);
        expect(client.calls.every(c => typeof c.cols === 'string')).toBe(true);
    });

    test('rollback CSV: fixed header, no hash columns, formula prefixes neutralized, exact money', () => {
        const csv = window.buildBillingRollbackCsv([
            { id: '=cmd|"/c calc"!A1', order_id: '#1055', actual_shipping_cost: 4.55, old_shipping_cost: 0 },
            { id: 'abc', order_id: '+SUM(A1)', actual_shipping_cost: 0, old_shipping_cost: 9.99, customer_email_hash: 'zzz' },
            { id: '\tTAB', order_id: '@x', actual_shipping_cost: 1.005, old_shipping_cost: 2 }
        ]);
        const lines = csv.split('\r\n');
        expect(lines[0]).toBe('"id","order_id","old_actual_shipping_cost","new_actual_shipping_cost"');
        expect(csv).not.toMatch(/hash|zzz/i);
        expect(lines[1]).toBe('"\'=cmd|""/c calc""!A1","#1055",0.00,4.55');
        expect(lines[2]).toBe('"abc","\'+SUM(A1)",9.99,0.00');
        expect(lines[3]).toBe('"\'\tTAB","\'@x",2.00,1.01');
        expect(window.buildBillingRollbackCsv([])).toBe(lines[0]);
    });
});

// ---------- static guards on the importer source ----------
describe('importer source guards (system-tools-module.js)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'system-tools-module.js'), 'utf8');
    const start = src.indexOf('// --- SHOPIFY BILLING CSV IMPORTER ---');
    const end = src.indexOf('// CENTRALIZED SOP LAYOUT TEMPLATE GENERATOR');
    const block = src.slice(start, end);

    test('the importer block exists and delegates to the tested helpers', () => {
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        ['detectBillingCsvHeaders', 'normalizeBillingCharges', 'fetchBillingLedgerRows', 'buildBillingImportPlan', 'buildBillingRollbackCsv'].forEach(fn => {
            expect(block).toContain(`window.${fn}(`);
        });
    });

    test('no parseFloat, no var, no postage_source write, no inline handlers, no ternary safeHTML', () => {
        expect(block).not.toMatch(/parseFloat\(/);
        expect(block).not.toMatch(/\bvar\s/);
        expect(block).not.toMatch(/postage_source\s*:/);
        expect(block).not.toMatch(/<[^>]*\son\w+\s*=/i); // no inline handler in any HTML string
        expect(block).not.toMatch(/window\.safeHTML\s*\?/);
        expect(block).not.toMatch(/Bypassing Supabase Connection/);
        expect(block).toMatch(/billingUploadInFlight/);
        // The rollback CSV is downloaded before the write loop starts.
        expect(block.indexOf('downloadBillingRollbackCsv(updatesToApply)')).toBeLessThan(block.indexOf(".update({ actual_shipping_cost"));
        expect(block).toMatch(/URL\.revokeObjectURL/);
    });
});
