/**
 * @jest-environment jsdom
 *
 * feat/label-cost-source Batch 3 (B4e) - per-order label cost entry in the PROFIT FORENSICZ ORDER X-RAY.
 * Part 1 exercises the REAL pure helpers in assets/js/neogleamz-engine.js (planner, parser, fetch,
 * compare-and-set commit) against a recording mock client. Part 2 drives the REAL drawer markup
 * (index.html between PF:BEGIN / PF:END), the REAL profit-forensicz-module.js and the REAL delegator.
 * No copy of production logic lives in this file.
 * Plan: docs/plans/feat-label-cost-source-3.md sections 3 and 5.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ENGINE_SRC = read('assets/js/neogleamz-engine.js');
const MODULE_SRC = read('assets/js/profit-forensicz-module.js');
const DELEGATOR_SRC = read('assets/js/system-event-delegator.js');
const INDEX_HTML = read('index.html');
const PF_BLOCK = INDEX_HTML.slice(INDEX_HTML.indexOf('<!-- PF:BEGIN -->'), INDEX_HTML.indexOf('<!-- PF:END -->') + '<!-- PF:END -->'.length);
const ENTRY_BLOCK = ENGINE_SRC.slice(ENGINE_SRC.indexOf('// --- ORDER POSTAGE ENTRY (BEGIN) ---'), ENGINE_SRC.indexOf('// --- ORDER POSTAGE ENTRY (END) ---'));

beforeAll(() => {
    document.body.innerHTML = PF_BLOCK;
    window.sysLog = jest.fn();
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn(() => 0);
    require('../assets/js/profit-forensicz-module.js');
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    const proto = window.HTMLDialogElement ? window.HTMLDialogElement.prototype : window.HTMLElement.prototype;
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function (rv) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        if (rv !== undefined) this.returnValue = rv;
        this.dispatchEvent(new window.Event('close'));
    };
    window.Element.prototype.scrollIntoView = function () {};
});

// ---------- shared fixtures ----------
/** Minimal planner row (the columns fetchOrderPostageRows selects). */
function prow(id, over) {
    return { id, order_id: '#1001', actual_shipping_cost: 0, postage_source: null, isFirstRow: false, transaction_type: 'Standard', line_item_id: null, ...over };
}
const totalCents = (rows) => rows.reduce((s, r) => s + Math.round(Number(r.actual_shipping_cost || 0) * 100), 0);
/** Applies a plan's updates to plain rows (test-side mirror of the DB effect, not production logic). */
function applyPlan(rows, plan) {
    const byId = new Map(rows.map((r) => [r.id, { ...r }]));
    plan.updates.forEach((u) => { const r = byId.get(u.id); r.actual_shipping_cost = u.cost; r.postage_source = u.source; });
    return Array.from(byId.values());
}

/**
 * Recording Supabase mock. `selectRows()` answers the fresh read; `updateResults` is a queue of
 * results for successive update calls (default: one matched row).
 */
function mockClient(opts = {}) {
    const calls = [];
    const updateResults = (opts.updateResults || []).slice();
    const client = {
        calls,
        from(table) {
            const q = { table, ops: [], kind: 'select' };
            calls.push(q);
            const b = {
                select(cols) { q.ops.push(['select', cols]); return b; },
                update(payload) { q.kind = 'update'; q.ops.push(['update', payload]); return b; },
                eq(col, val) { q.ops.push(['eq', col, val]); return b; },
                is(col, val) { q.ops.push(['is', col, val]); return b; },
                order(col, o) { q.ops.push(['order', col, o]); return b; },
                then(resolve, reject) {
                    let result;
                    if (q.kind === 'update') {
                        const idOp = q.ops.find((o) => o[0] === 'eq' && o[1] === 'id');
                        result = updateResults.length ? updateResults.shift() : { data: [{ id: idOp ? idOp[2] : null }], error: null };
                    } else if (opts.selectError) {
                        result = { data: null, error: opts.selectError };
                    } else {
                        result = { data: opts.selectRows ? opts.selectRows() : [], error: null };
                    }
                    if (opts.pending && q.kind === 'select') return opts.pending.then(() => result).then(resolve, reject);
                    return Promise.resolve(result).then(resolve, reject);
                }
            };
            return b;
        }
    };
    return client;
}
const updatesOf = (client) => client.calls.filter((c) => c.kind === 'update');

// =====================================================================================
// Part 1 - pure engine helpers
// =====================================================================================
describe('parseLabelCostInput (strict cents, $500.00 cap, codes only)', () => {
    test.each([
        ['4.55', 455], ['$4.55', 455], ['4.55 USD', 455], [' 4.55 ', 455], ['4.5', 450], ['4', 400], ['0.01', 1], ['500.00', 50000],
        ['0.29', 29], ['4.35', 435], ['1.15', 115]
    ])('accepts %p as %i cents (no float drift)', (raw, cents) => {
        expect(window.parseLabelCostInput(raw)).toEqual({ ok: true, cents, code: '' });
    });
    test.each([
        ['', 'empty'], ['   ', 'empty'], [null, 'empty'], [undefined, 'empty'],
        ['abc', 'not_number'], ['1e3', 'not_number'], ['4.5.5', 'not_number'], ['0.1+0.2', 'not_number'],
        ['0', 'zero'], ['0.00', 'zero'], ['-1', 'negative'], ['$-4.55', 'negative'], ['(4.55)', 'negative'],
        ['4.555', 'decimals'], ['1.005', 'decimals'], ['500.01', 'too_big'], ['1,234.56', 'too_big']
    ])('rejects %p with code %p and never echoes the input', (raw, code) => {
        const r = window.parseLabelCostInput(raw);
        expect(r).toEqual({ ok: false, cents: 0, code });
    });
});

describe('buildOrderPostagePlan (target row, refusals, confirm, sibling clears)', () => {
    test('single row, nothing on file: cost goes on that row as manual, no confirm', () => {
        const p = window.buildOrderPostagePlan([prow('a')], { kind: 'set', cents: 455 });
        expect(p.ok).toBe(true);
        expect(p.refuse).toBeNull();
        expect(p.noop).toBe(false);
        expect(p.needsConfirm).toBe(false);
        expect(p.targetId).toBe('a');
        expect(p.updates).toEqual([{ id: 'a', cost: 4.55, source: 'manual', oldCost: 0, oldSource: null }]);
        expect(p.confirm).toEqual({ oldTotalCents: 0, oldSourceKeys: [], newTotalCents: 455 });
    });

    test('the isFirstRow allowed row is the target; NULL old cost is carried for an IS NULL compare', () => {
        const rows = [prow('a', { line_item_id: '1' }), prow('b', { line_item_id: '2', isFirstRow: true, actual_shipping_cost: null })];
        const p = window.buildOrderPostagePlan(rows, { kind: 'set', cents: 510 });
        expect(p.targetId).toBe('b');
        expect(p.updates).toEqual([{ id: 'b', cost: 5.1, source: 'manual', oldCost: null, oldSource: null }]);
    });

    test('no isFirstRow flag: first allowed row by (line_item_id, id), digits by length, NULL last, any permutation', () => {
        const rows = [prow('z', { line_item_id: null }), prow('y', { line_item_id: '10' }), prow('x', { line_item_id: '9' })];
        const perms = [[0, 1, 2], [2, 1, 0], [1, 0, 2], [1, 2, 0], [0, 2, 1], [2, 0, 1]];
        perms.forEach((perm) => {
            const p = window.buildOrderPostagePlan(perm.map((i) => rows[i]), { kind: 'set', cents: 100 });
            expect(p.targetId).toBe('x');
            expect(p.fingerprint).toBe(window.buildOrderPostagePlan(rows, { kind: 'set', cents: 100 }).fingerprint);
        });
    });

    test('voided and donor rows are never the target, even when flagged isFirstRow', () => {
        ['Cancelled', 'IGNORE', 'Partial Refund', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange'].forEach((t) => {
            const rows = [prow('a', { line_item_id: '1', transaction_type: t, isFirstRow: true }), prow('b', { line_item_id: '2', transaction_type: 'Exchange Replacement' })];
            expect(window.buildOrderPostagePlan(rows, { kind: 'set', cents: 100 }).targetId).toBe('b');
        });
    });

    test('an order of only voided/donor rows refuses no_active_line; an empty order refuses no_rows', () => {
        const rows = [prow('a', { transaction_type: 'Cancelled' }), prow('b', { transaction_type: 'Pre-Ship Exchange' })];
        const p = window.buildOrderPostagePlan(rows, { kind: 'set', cents: 100 });
        expect(p.ok).toBe(false);
        expect(p.refuse).toEqual({ code: 'no_active_line' });
        expect(p.updates).toEqual([]);
        expect(window.buildOrderPostagePlan([], { kind: 'none' }).refuse).toEqual({ code: 'no_rows' });
        expect(window.buildOrderPostagePlan(null, { kind: 'none' }).refuse).toEqual({ code: 'no_rows' });
    });

    test.each(['billing_csv', 'etsy_statement', 'something_new', ''])('a cost with source %p on ANY row refuses protected_invoice, for both actions', (src) => {
        const rows = [prow('a', { isFirstRow: true }), prow('b', { actual_shipping_cost: 4.55, postage_source: src })];
        ['set', 'none'].forEach((kind) => {
            const p = window.buildOrderPostagePlan(rows, kind === 'set' ? { kind, cents: 100 } : { kind });
            expect(p.refuse).toEqual({ code: 'protected_invoice' });
            expect(p.updates).toEqual([]);
        });
    });

    test('a billing_csv marker with cost 0 is not protected (nothing to replace)', () => {
        const p = window.buildOrderPostagePlan([prow('a', { postage_source: 'billing_csv' })], { kind: 'set', cents: 100 });
        expect(p.refuse).toBeNull();
        expect(p.updates[0]).toMatchObject({ id: 'a', source: 'manual', oldSource: 'billing_csv' });
    });

    test.each([[null, 'not_recorded'], ['label_tag', 'label_tag'], ['manual', 'manual']])('a recorded cost with source %p needs a "Replace it?" confirm', (src, key) => {
        const p = window.buildOrderPostagePlan([prow('a', { actual_shipping_cost: 4.55, postage_source: src })], { kind: 'set', cents: 510 });
        expect(p.needsConfirm).toBe(true);
        expect(p.confirm).toEqual({ oldTotalCents: 455, oldSourceKeys: [key], newTotalCents: 510 });
        expect(p.updates).toEqual([{ id: 'a', cost: 5.1, source: 'manual', oldCost: 4.55, oldSource: src }]);
    });

    test('a not_required marker (cost 0) to a cost needs no confirm', () => {
        const p = window.buildOrderPostagePlan([prow('a', { postage_source: 'not_required' })], { kind: 'set', cents: 300 });
        expect(p.needsConfirm).toBe(false);
        expect(p.updates).toEqual([{ id: 'a', cost: 3, source: 'manual', oldCost: 0, oldSource: 'not_required' }]);
    });

    test('siblings with a cost are cleared to 0 / NULL FIRST, the target is written LAST', () => {
        const rows = [
            prow('t', { line_item_id: '1', isFirstRow: true }),
            prow('s1', { line_item_id: '2', actual_shipping_cost: 3, postage_source: 'label_tag' }),
            prow('s2', { line_item_id: '3', actual_shipping_cost: 2, postage_source: null }),
            prow('s3', { line_item_id: '4', postage_source: 'not_required' }) // cost 0: untouched
        ];
        const p = window.buildOrderPostagePlan(rows, { kind: 'set', cents: 650 });
        expect(p.needsConfirm).toBe(true);
        expect(p.confirm).toEqual({ oldTotalCents: 500, oldSourceKeys: ['label_tag', 'not_recorded'], newTotalCents: 650 });
        expect(p.updates).toEqual([
            { id: 's1', cost: 0, source: null, oldCost: 3, oldSource: 'label_tag' },
            { id: 's2', cost: 0, source: null, oldCost: 2, oldSource: null },
            { id: 't', cost: 6.5, source: 'manual', oldCost: 0, oldSource: null }
        ]);
        expect(totalCents(applyPlan(rows, p))).toBe(650);
    });

    test('"No label was needed" over a cost: confirm, every cost cleared, marker on the target, total 0', () => {
        const rows = [prow('t', { isFirstRow: true, actual_shipping_cost: 4 }), prow('s', { actual_shipping_cost: 1.5, postage_source: 'label_tag' })];
        const p = window.buildOrderPostagePlan(rows, { kind: 'none' });
        expect(p.needsConfirm).toBe(true);
        expect(p.confirm.newTotalCents).toBe(0);
        expect(p.updates[p.updates.length - 1]).toEqual({ id: 't', cost: 0, source: 'not_required', oldCost: 4, oldSource: null });
        const after = applyPlan(rows, p);
        expect(totalCents(after)).toBe(0);
        expect(after.find((r) => r.id === 't').postage_source).toBe('not_required');
    });

    test('noop: same manual cost already on the target; "none" on an order already marked with total 0', () => {
        const a = window.buildOrderPostagePlan([prow('a', { actual_shipping_cost: 4.55, postage_source: 'manual' })], { kind: 'set', cents: 455 });
        expect(a.noop).toBe(true);
        expect(a.needsConfirm).toBe(false);
        expect(a.updates).toEqual([]);
        const b = window.buildOrderPostagePlan([prow('a'), prow('b', { postage_source: 'not_required' })], { kind: 'none' });
        expect(b.noop).toBe(true);
        // Same cents but a tag source is NOT a noop (the source changes to manual).
        expect(window.buildOrderPostagePlan([prow('a', { actual_shipping_cost: 4.55, postage_source: 'label_tag' })], { kind: 'set', cents: 455 }).noop).toBe(false);
    });

    test('bad actions and amounts refuse before any planning', () => {
        [0, -5, 50001, 4.5, NaN, '455'].forEach((cents) => {
            expect(window.buildOrderPostagePlan([prow('a')], { kind: 'set', cents }).refuse).toEqual({ code: 'bad_amount' });
        });
        expect(window.buildOrderPostagePlan([prow('a')], { kind: 'delete' }).refuse).toEqual({ code: 'bad_action' });
        expect(window.buildOrderPostagePlan([prow('a')], null).refuse).toEqual({ code: 'bad_action' });
    });

    test('fingerprint changes when any row cost or source changes, never with row order', () => {
        const base = [prow('a', { actual_shipping_cost: 1 }), prow('b')];
        const fp = window.buildOrderPostagePlan(base, { kind: 'none' }).fingerprint;
        expect(window.buildOrderPostagePlan(base.slice().reverse(), { kind: 'none' }).fingerprint).toBe(fp);
        expect(window.buildOrderPostagePlan([prow('a', { actual_shipping_cost: 1.01 }), prow('b')], { kind: 'none' }).fingerprint).not.toBe(fp);
        expect(window.buildOrderPostagePlan([prow('a', { actual_shipping_cost: 1, postage_source: 'manual' }), prow('b')], { kind: 'none' }).fingerprint).not.toBe(fp);
        expect(window.buildOrderPostagePlan([prow('a', { actual_shipping_cost: 1 }), prow('b'), prow('c')], { kind: 'none' }).fingerprint).not.toBe(fp);
    });

    test('seeded property test: exactly one row holds the cost, total equals the entered cents, only allowed sources written', () => {
        let seed = 20261223;
        const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
        const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
        const TYPES = ['Standard', 'Standard', 'Gift', 'Warranty', 'Exchange Replacement', 'Cancelled', 'IGNORE', 'Pre-Ship Exchange', 'Post-Ship Exchange'];
        const SOURCES = [null, null, 'label_tag', 'manual', 'not_required'];
        let planned = 0;
        for (let n = 0; n < 400; n++) {
            const count = 1 + Math.floor(rnd() * 5);
            const rows = [];
            for (let k = 0; k < count; k++) {
                rows.push(prow('r' + n + '-' + k, {
                    line_item_id: rnd() < 0.3 ? null : String(Math.floor(rnd() * 200)),
                    transaction_type: pick(TYPES), isFirstRow: rnd() < 0.3,
                    actual_shipping_cost: rnd() < 0.5 ? 0 : Math.floor(rnd() * 2000) / 100, postage_source: pick(SOURCES)
                }));
            }
            const cents = 1 + Math.floor(rnd() * 50000);
            const p = window.buildOrderPostagePlan(rows, { kind: 'set', cents });
            if (p.refuse) { expect(p.refuse.code).toBe('no_active_line'); continue; }
            planned++;
            p.updates.forEach((u) => expect(['manual', 'not_required', null]).toContain(u.source));
            expect(p.updates[p.updates.length - 1].id).toBe(p.targetId);
            const after = applyPlan(rows, p);
            expect(after.filter((r) => Math.round(Number(r.actual_shipping_cost) * 100) !== 0)).toHaveLength(1);
            expect(totalCents(after)).toBe(cents);
            const target = after.find((r) => r.id === p.targetId);
            expect(['Cancelled', 'IGNORE', 'Partial Refund', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange']).not.toContain(target.transaction_type);
            const none = window.buildOrderPostagePlan(rows, { kind: 'none' });
            if (!none.noop) expect(totalCents(applyPlan(rows, none))).toBe(0);
        }
        expect(planned).toBeGreaterThan(200);
    });
});

describe('fetchOrderPostageRows (one parameterised read)', () => {
    test('selects the postage columns for one order id, ordered by id', async () => {
        const rows = [prow('a')];
        const c = mockClient({ selectRows: () => rows });
        const res = await window.fetchOrderPostageRows(c, '#1001');
        expect(res).toEqual({ data: rows, error: null });
        expect(c.calls).toHaveLength(1);
        expect(c.calls[0].table).toBe('sales_ledger');
        expect(c.calls[0].ops).toEqual([
            ['select', 'id, order_id, actual_shipping_cost, postage_source, isFirstRow, transaction_type, line_item_id'],
            ['eq', 'order_id', '#1001'],
            ['order', 'id', { ascending: true }]
        ]);
    });
    test('an error, a missing client or a bad id returns { data: null, error }', async () => {
        const err = new Error('boom');
        expect(await window.fetchOrderPostageRows(mockClient({ selectError: err }), '#1')).toEqual({ data: null, error: err });
        expect((await window.fetchOrderPostageRows(null, '#1')).data).toBeNull();
        expect((await window.fetchOrderPostageRows(mockClient(), '')).data).toBeNull();
        expect((await window.fetchOrderPostageRows(mockClient(), 42)).data).toBeNull();
    });
});

describe('commitOrderPostagePlan (compare-and-set per row, stop on first failure)', () => {
    const rows = () => [
        prow('t', { isFirstRow: true, actual_shipping_cost: null }),
        prow('s', { actual_shipping_cost: 3, postage_source: 'label_tag' })
    ];
    afterEach(() => { delete window.salesDB; });

    test('writes only the two columns with id + old cost + old source filters, siblings first', async () => {
        window.salesDB = rows().map((r) => ({ ...r, other: 'kept' }));
        const plan = window.buildOrderPostagePlan(rows(), { kind: 'set', cents: 455 });
        const c = mockClient();
        const res = await window.commitOrderPostagePlan(c, plan);
        expect(res).toEqual({ ok: true, written: 2, total: 2, conflict: false, error: null });
        const ups = updatesOf(c);
        expect(ups.map((u) => u.ops)).toEqual([
            [['update', { actual_shipping_cost: 0, postage_source: null }], ['eq', 'id', 's'], ['eq', 'actual_shipping_cost', 3], ['eq', 'postage_source', 'label_tag'], ['select', 'id']],
            [['update', { actual_shipping_cost: 4.55, postage_source: 'manual' }], ['eq', 'id', 't'], ['is', 'actual_shipping_cost', null], ['is', 'postage_source', null], ['select', 'id']]
        ]);
        ups.forEach((u) => expect(Object.keys(u.ops[0][1]).sort()).toEqual(['actual_shipping_cost', 'postage_source']));
        // In-memory salesDB patched in place with the same two fields.
        expect(window.salesDB.find((r) => r.id === 't')).toMatchObject({ actual_shipping_cost: 4.55, postage_source: 'manual', other: 'kept' });
        expect(window.salesDB.find((r) => r.id === 's')).toMatchObject({ actual_shipping_cost: 0, postage_source: null });
    });

    test('a write matching 0 rows is a conflict: stops, reports written/total, patches only written ids', async () => {
        window.salesDB = rows();
        const plan = window.buildOrderPostagePlan(rows(), { kind: 'set', cents: 455 });
        const c = mockClient({ updateResults: [{ data: [{ id: 's' }], error: null }, { data: [], error: null }] });
        const res = await window.commitOrderPostagePlan(c, plan);
        expect(res).toEqual({ ok: false, written: 1, total: 2, conflict: true, error: null });
        expect(window.salesDB.find((r) => r.id === 's').actual_shipping_cost).toBe(0);
        expect(window.salesDB.find((r) => r.id === 't').actual_shipping_cost).toBeNull();
    });

    test('a DB error on the first write: nothing written, nothing patched, no further writes', async () => {
        window.salesDB = rows();
        const err = { message: 'permission denied' };
        const plan = window.buildOrderPostagePlan(rows(), { kind: 'set', cents: 455 });
        const c = mockClient({ updateResults: [{ data: null, error: err }] });
        const res = await window.commitOrderPostagePlan(c, plan);
        expect(res).toEqual({ ok: false, written: 0, total: 2, conflict: false, error: err });
        expect(updatesOf(c)).toHaveLength(1);
        expect(window.salesDB).toEqual(rows());
    });

    test('a source or cost outside the allowed set throws BEFORE any write', async () => {
        const bad = [
            { id: 'a', cost: 4.55, source: 'billing_csv', oldCost: 0, oldSource: null },
            { id: 'a', cost: 4.55, source: 'label_tag', oldCost: 0, oldSource: null },
            { id: 'a', cost: 0, source: 'manual', oldCost: 0, oldSource: null },
            { id: 'a', cost: 4.55, source: null, oldCost: 0, oldSource: null },
            { id: 'a', cost: 4.55, source: 'not_required', oldCost: 0, oldSource: null },
            { id: 'a', cost: 500.01, source: 'manual', oldCost: 0, oldSource: null },
            { id: 'a', cost: 4.555, source: 'manual', oldCost: 0, oldSource: null },
            { id: '', cost: 4.55, source: 'manual', oldCost: 0, oldSource: null }
        ];
        for (const u of bad) {
            const c = mockClient();
            const good = { id: 'z', cost: 0, source: null, oldCost: 1, oldSource: null };
            await expect(window.commitOrderPostagePlan(c, { updates: [good, u] })).rejects.toThrow();
            expect(c.calls).toHaveLength(0);
        }
        await expect(window.commitOrderPostagePlan(mockClient(), { refuse: { code: 'protected_invoice' }, updates: [] })).rejects.toThrow();
    });
});

describe('Static guard: the engine entry block', () => {
    test('sentinel block exists, has no var / innerHTML, and writes only manual, not_required or null', () => {
        expect(ENTRY_BLOCK.length).toBeGreaterThan(1000);
        const code = ENTRY_BLOCK.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
        expect(code).not.toMatch(/\bvar\s/);
        expect(code).not.toMatch(/innerHTML|insertAdjacentHTML|document\./);
        // Every `source:` written by the planner is null or a ternary of the two allowed literals.
        const sourceRhs = (code.match(/\bsource:\s*[^,}\n]+/g) || []).map((m) => m.replace(/^source:\s*/, '').trim());
        expect(sourceRhs.length).toBeGreaterThanOrEqual(2);
        sourceRhs.forEach((rhs) => {
            const literals = rhs.match(/'[^']*'/g) || [];
            literals.filter((l) => l !== "'set'").forEach((l) => expect(["'manual'", "'not_required'"]).toContain(l));
            if (!literals.length) expect(rhs).toBe('null');
        });
        expect(code).toContain("const ENTRY_WRITABLE_SOURCES = new Set(['manual', 'not_required', null]);");
        // The only update payload carries exactly the two columns.
        const payloads = code.match(/\.update\(\{[^}]*\}\)/g) || [];
        expect(payloads).toEqual(['.update({ actual_shipping_cost: u.cost, postage_source: u.source })']);
    });
});

// =====================================================================================
// Part 2 - ORDER X-RAY "Label cost" box (real markup, real module, real delegator)
// =====================================================================================
let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-0000-0000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#FX', line_item_id: null, transaction_type: 'Standard', Source: 'web', isFirstRow: false,
        fulfillment_status: 'fulfilled', lineitem_fulfillment_status: 'fulfilled', 'Outstanding Balance': 0,
        internal_recipe_name: 'A', storefront_sku: 'SKU-A', qty_sold: 1, actual_sale_price: 40, discount_amount: 0,
        shipping: 0, taxes: 0, total: 40, refunded_amount: 0, actual_shipping_cost: 0, postage_source: null, cogs_at_sale: 5,
        sale_date: '2026-03-01',
        ...over
    };
}
const dlg = () => document.getElementById('profitForensiczModal');
const ref = (name) => dlg().querySelector(`[data-pf-ref="${name}"]`);
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
const LIVE_PICK = (r) => ({ id: r.id, order_id: r.order_id, actual_shipping_cost: r.actual_shipping_cost, postage_source: r.postage_source, isFirstRow: r.isFirstRow, transaction_type: r.transaction_type, line_item_id: r.line_item_id });

/** Stand-in for sales-module renderSalesTable: a NEW processedSalesDB from salesDB, then the event. */
function fakeRenderSalesTable() {
    const groups = new Map();
    window.salesDB.forEach((r) => { if (!groups.has(r.order_id)) groups.set(r.order_id, []); groups.get(r.order_id).push({ ...r }); });
    const out = [];
    groups.forEach((g) => out.push(...window.runForensicAccounting(g)));
    window.processedSalesDB = out;
    window.dispatchEvent(new window.CustomEvent('neogleamz:processed-sales', { detail: { rowCount: out.length } }));
}

describe('ORDER X-RAY Label cost box', () => {
    let client;
    let realRefresh;
    function load(rows) {
        window.salesDB = rows;
        fakeRenderSalesTable();
    }
    function openOrder(orderId) {
        if (!dlg().hasAttribute('open')) window.openProfitForensicz({ lens: 'net', trigger: document.body });
        const j = window.getProfitJournal();
        const idx = j.orderIndex.get(orderId);
        dlg().querySelector(`tr.pf-row[data-pf-idx="${idx}"] td`).click();
        return j.orders[idx];
    }
    const typeAmount = (v) => { ref('xr-label-amount').value = v; };
    const msg = () => ref('xr-label-msg');

    beforeEach(() => {
        window.localStorage.clear();
        if (dlg().hasAttribute('open')) dlg().close();
        client = mockClient({ selectRows: () => window.salesDB.filter((r) => r.order_id === currentOrder).map(LIVE_PICK) });
        window.supabaseClient = client;
        window.executeWithButtonAction = jest.fn(async (_id, _loading, _done, cb) => cb());
        window.confirm = jest.fn(() => true);
        window.showToast = jest.fn();
        window.renderSalesTable = jest.fn(fakeRenderSalesTable);
        window.renderActualNetList = jest.fn();
        window.updateHubStats = jest.fn();
        realRefresh = window.refreshSalesLedger;
        window.refreshSalesLedger = jest.fn(async () => ({ ok: true, changed: false }));
        window.sysLog.mockClear();
        jest.spyOn(console, 'error').mockImplementation(() => {}); // failure paths log technical detail by design
    });
    afterEach(() => {
        console.error.mockRestore();
        if (dlg().hasAttribute('open')) dlg().close();
        window.refreshSalesLedger = realRefresh;
        delete window.supabaseClient;
        expect(window.showToast).not.toHaveBeenCalled();
    });
    let currentOrder = '#A';

    test('markup: three ids once, plain-word buttons with delegator tokens, 48px input, no inline handlers or X glyphs', () => {
        ['pfLabelAmount', 'pfLabelSaveBtn', 'pfLabelNoneBtn'].forEach((id) => {
            expect((PF_BLOCK.match(new RegExp(`id="${id}"`, 'g')) || [])).toHaveLength(1);
        });
        const save = document.getElementById('pfLabelSaveBtn');
        const none = document.getElementById('pfLabelNoneBtn');
        expect(save.textContent).toBe('Save label cost');
        expect(none.textContent).toBe('No label was needed');
        expect(save.getAttribute('data-click')).toBe('click_pfSaveLabelCost');
        expect(none.getAttribute('data-click')).toBe('click_pfMarkNoLabel');
        expect(save.parentElement.classList.contains('pf-xactions')).toBe(true); // inherits the 48px rule
        expect(none.parentElement).toBe(save.parentElement);
        ['click_pfSaveLabelCost', 'click_pfMarkNoLabel'].forEach((t) => {
            expect(DELEGATOR_SRC).toContain(`case '${t}':`);
            expect(typeof window[t]).toBe('function');
        });
        const section = PF_BLOCK.slice(PF_BLOCK.indexOf('data-pf-ref="xr-label-wrap"'), PF_BLOCK.indexOf('data-pf-ref="xr-flags-wrap"'));
        expect(section).not.toMatch(/\son\w+\s*=|style=|[✕×]|&times;|>\s*X\s*</);
        expect(section).toContain('role="status"');
        expect(INDEX_HTML).toMatch(/#profitForensiczModal #pfLabelAmount \{[^}]*min-height: 48px/);
        const input = document.getElementById('pfLabelAmount');
        expect(input.getAttribute('data-pf-ref')).toBe('xr-label-amount');
        expect(input.closest('label').textContent).toContain('Label cost in dollars');
        expect(input.getAttribute('maxlength')).toBe('12');
    });

    test('hidden with no open order; current-state text for every source, fixed text only', () => {
        load([
            line({ order_id: '#MAN', actual_shipping_cost: 4.55, postage_source: 'manual' }),
            line({ order_id: '#CSV', actual_shipping_cost: 4.55, postage_source: 'billing_csv' }),
            line({ order_id: '#NR', postage_source: 'not_required' }),
            line({ order_id: '#MISS' }),
            line({ order_id: '#OPEN', fulfillment_status: 'unfulfilled', lineitem_fulfillment_status: 'unfulfilled' }),
            line({ order_id: '#MIX', line_item_id: '1', actual_shipping_cost: 2, postage_source: 'label_tag' }),
            line({ order_id: '#MIX', line_item_id: '2', actual_shipping_cost: 1, postage_source: 'manual' }),
            line({ order_id: '#HOST', actual_shipping_cost: 3, postage_source: '<img src=x onerror=alert(1)>' })
        ]);
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        expect(ref('xr-label-wrap').hidden).toBe(true);
        const cases = {
            '#MAN': 'On file: $4.55. Source: entered by hand.',
            '#CSV': 'On file: $4.55. Source: Shopify Billing CSV (locked here).',
            '#NR': 'Marked: no label was needed.',
            '#MISS': 'No label cost on file. This order shipped, so it is flagged.',
            '#OPEN': 'No label cost on file.',
            '#MIX': 'On file: $3.00. Source: more than one.',
            '#HOST': 'On file: $3.00. Source not recognised (locked here).'
        };
        Object.keys(cases).forEach((id) => {
            openOrder(id);
            expect(ref('xr-label-wrap').hidden).toBe(false);
            expect(ref('xr-label-now').textContent).toBe(cases[id]);
            expect(msg().hidden).toBe(true);
        });
        expect(dlg().innerHTML).not.toMatch(/<img|onerror/);
        window.click_pfCloseXray();
        expect(ref('xr-label-wrap').hidden).toBe(true);
    });

    test('a bad amount shows the exact message, sets aria-invalid and never enters the mutex', async () => {
        currentOrder = '#A';
        load([line({ order_id: '#A' })]);
        openOrder('#A');
        const cases = [['', 'Type the label cost in dollars, for example 4.55.'], ['abc', 'That is not a dollar amount. Use numbers only, for example 4.55.'],
            ['0', 'The cost must be more than $0.00. If no label was needed, use the other button.'], ['-2', 'The cost cannot be negative.'],
            ['4.555', 'Use at most two decimal places, for example 4.55.'], ['900', 'That is above the $500.00 limit. Check for a typo.']];
        for (const [value, text] of cases) {
            typeAmount(value);
            await window.click_pfSaveLabelCost();
            expect(msg().hidden).toBe(false);
            expect(msg().textContent).toBe(text);
            expect(msg().getAttribute('data-pf-tone')).toBe('warn');
            expect(ref('xr-label-amount').getAttribute('aria-invalid')).toBe('true');
            expect(ref('xr-label-amount').value).toBe(value); // the typed text is kept
        }
        expect(window.executeWithButtonAction).not.toHaveBeenCalled();
        expect(client.calls).toHaveLength(0);
        expect(document.activeElement).toBe(ref('xr-label-amount'));
    });

    test('an invoice-sourced order is refused with a plain message and no query or write', async () => {
        currentOrder = '#L';
        load([line({ order_id: '#L', actual_shipping_cost: 7.25, postage_source: 'billing_csv' })]);
        openOrder('#L');
        typeAmount('5.00');
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('This order’s label cost came from an invoice or statement, so it is locked here. To change it, import a corrected file or ask for help.');
        await window.click_pfMarkNoLabel();
        expect(msg().textContent).toContain('locked here');
        expect(window.confirm).not.toHaveBeenCalled();
        expect(window.executeWithButtonAction).not.toHaveBeenCalled();
        expect(client.calls).toHaveLength(0);
    });

    test('an order of only cancelled lines refuses no_active_line', async () => {
        currentOrder = '#C';
        load([line({ order_id: '#C', transaction_type: 'Cancelled' })]);
        openOrder('#C');
        typeAmount('5');
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('Every line on this order is cancelled, returned or exchanged, so there is nothing to attach a label cost to.');
        expect(client.calls).toHaveLength(0);
    });

    test('"Replace it?" cancelled: exact question, nothing written', async () => {
        currentOrder = '#T';
        load([line({ order_id: '#T', actual_shipping_cost: 3, postage_source: 'label_tag' })]);
        openOrder('#T');
        window.confirm = jest.fn(() => false);
        typeAmount('5.10');
        await window.click_pfSaveLabelCost();
        expect(window.confirm).toHaveBeenCalledWith('This order already has a label cost of $3.00 (from a Shopify order tag). Replace it with $5.10?');
        expect(msg().textContent).toBe('Nothing was changed.');
        expect(window.executeWithButtonAction).not.toHaveBeenCalled();
        expect(client.calls).toHaveLength(0);
        expect(ref('xr-label-amount').value).toBe('5.10');
    });

    test('success through the REAL delegator click: mutex ids/strings, CAS write, message, input cleared, zero-refresh', async () => {
        currentOrder = '#T';
        load([line({ order_id: '#T', line_item_id: '1', isFirstRow: true, actual_shipping_cost: 3, postage_source: 'label_tag' })]);
        const before = window.processedSalesDB;
        openOrder('#T');
        typeAmount('$5.10');
        document.getElementById('pfLabelSaveBtn').click();
        await settle();
        expect(window.executeWithButtonAction).toHaveBeenCalledTimes(1);
        expect(window.executeWithButtonAction.mock.calls[0].slice(0, 3)).toEqual(['pfLabelSaveBtn', 'Saving...', 'Saved!']);
        const ups = updatesOf(client);
        expect(ups).toHaveLength(1);
        expect(ups[0].ops[0]).toEqual(['update', { actual_shipping_cost: 5.1, postage_source: 'manual' }]);
        expect(ups[0].ops).toContainEqual(['eq', 'actual_shipping_cost', 3]);
        expect(ups[0].ops).toContainEqual(['eq', 'postage_source', 'label_tag']);
        expect(msg().textContent).toBe('Saved. Label cost is now $5.10 (entered by hand). Before: $3.00.');
        expect(msg().getAttribute('data-pf-tone')).toBe('ok');
        expect(ref('xr-label-amount').value).toBe('');
        expect(window.renderSalesTable).toHaveBeenCalled();
        expect(window.renderActualNetList).toHaveBeenCalled();
        expect(window.updateHubStats).toHaveBeenCalled();
        expect(window.processedSalesDB).not.toBe(before); // new array -> journal memo miss
        expect(ref('xr-label-now').textContent).toBe('On file: $5.10. Source: entered by hand.');
        expect(ref('xr-mini').textContent).toContain('−$5.10');
        // One sysLog line with old/new totals and source keys, never the raw typed text.
        const logLine = window.sysLog.mock.calls.map((c) => c[0]).find((m) => m.includes('label cost saved'));
        expect(logLine).toContain('$3.00 [label_tag] -> $5.10 [manual]');
        expect(logLine).not.toContain('$5.10 USD');
        // The message survives another processed-sales re-render, and clears when the open order changes.
        fakeRenderSalesTable();
        expect(msg().textContent).toContain('Saved.');
        expect(ref('xr-label-wrap').getAttribute('aria-busy')).toBe('false');
        window.click_pfCloseXray();
        openOrder('#T');
        expect(msg().hidden).toBe(true);
    });

    test('siblings are cleared and the message says so; the order is counted once', async () => {
        currentOrder = '#S';
        load([
            line({ order_id: '#S', line_item_id: '1', actual_shipping_cost: 3, postage_source: 'label_tag' }),
            line({ order_id: '#S', line_item_id: '2', actual_shipping_cost: 2, postage_source: null })
        ]);
        openOrder('#S');
        typeAmount('4.00');
        await window.click_pfSaveLabelCost();
        expect(window.confirm).toHaveBeenCalledWith('This order already has a label cost of $5.00 (from more than one source). Replace it with $4.00?');
        expect(updatesOf(client).map((u) => u.ops[0][1])).toEqual([
            { actual_shipping_cost: 0, postage_source: null },
            { actual_shipping_cost: 4, postage_source: 'manual' }
        ]);
        expect(msg().textContent).toBe('Saved. Label cost is now $4.00 (entered by hand). Before: $5.00. 1 other line was cleared so the order is counted once.');
        expect(window.getProfitJournal().orders.find((o) => o.orderId === '#S').cents.postage).toBe(-400);
    });

    test('"No label was needed" on a flagged order: no confirm, marker written, flag cleared, Prev/Next safe after it leaves the flag scope', async () => {
        currentOrder = '#M';
        load([line({ order_id: '#M' }), line({ order_id: '#N' }), line({ order_id: '#P' })]);
        window.openProfitForensicz({ lens: 'net', trigger: document.body });
        window.click_pfFlag({ getAttribute: () => 'nolabel' });
        openOrder('#M');
        await window.click_pfMarkNoLabel();
        expect(window.confirm).not.toHaveBeenCalled();
        expect(window.executeWithButtonAction.mock.calls[0].slice(0, 3)).toEqual(['pfLabelNoneBtn', 'Saving...', 'Saved!']);
        expect(updatesOf(client)[0].ops[0]).toEqual(['update', { actual_shipping_cost: 0, postage_source: 'not_required' }]);
        expect(msg().textContent).toBe('Saved. Marked: no label was needed. Before: $0.00.');
        expect(ref('xr-label-now').textContent).toBe('Marked: no label was needed.');
        expect(window.getProfitJournal().orders.find((o) => o.orderId === '#M').flags).not.toContain('nolabel');
        // The order left the "Shipped with no label cost" scope: the drawer stays on it, Prev/Next disable, nothing throws.
        expect(ref('xr-id').textContent).toBe('#M');
        expect(ref('xr-prev').disabled).toBe(true);
        expect(ref('xr-next').disabled).toBe(true);
        expect(() => { window.click_pfXrayNext(); window.click_pfXrayPrev(); }).not.toThrow();
    });

    test('conflict on the first write: stale message, ledger refreshed, nothing patched', async () => {
        currentOrder = '#K';
        load([line({ order_id: '#K' })]);
        client = mockClient({ selectRows: () => window.salesDB.filter((r) => r.order_id === '#K').map(LIVE_PICK), updateResults: [{ data: [], error: null }] });
        window.supabaseClient = client;
        openOrder('#K');
        typeAmount('4.55');
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('This order changed while you were working (probably a new update from Shopify). The numbers were refreshed. Check them and try again.');
        expect(msg().getAttribute('data-pf-tone')).toBe('warn');
        expect(window.refreshSalesLedger).toHaveBeenCalledTimes(1);
        expect(window.salesDB[0].actual_shipping_cost).toBe(0);
        expect(ref('xr-label-amount').value).toBe('4.55');
    });

    test('conflict mid-way: "Part of the change was saved (1 of 2 lines)"', async () => {
        currentOrder = '#Q';
        load([
            line({ order_id: '#Q', line_item_id: '1' }),
            line({ order_id: '#Q', line_item_id: '2', actual_shipping_cost: 2, postage_source: 'label_tag' })
        ]);
        client = mockClient({ selectRows: () => window.salesDB.filter((r) => r.order_id === '#Q').map(LIVE_PICK), updateResults: [{ data: [{ id: 'x' }], error: null }, { data: [], error: null }] });
        window.supabaseClient = client;
        openOrder('#Q');
        typeAmount('4.55');
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('Part of the change was saved (1 of 2 lines). The numbers on screen were refreshed. Check the order, then save again.');
        expect(window.refreshSalesLedger).toHaveBeenCalled();
        expect(window.renderSalesTable).toHaveBeenCalled();
    });

    test('a DB error keeps the old value and the typed input; DB error text never reaches the DOM', async () => {
        currentOrder = '#E';
        load([line({ order_id: '#E', actual_shipping_cost: 3, postage_source: 'manual' })]);
        client = mockClient({ selectRows: () => window.salesDB.filter((r) => r.order_id === '#E').map(LIVE_PICK), updateResults: [{ data: null, error: { message: 'boom <img src=x onerror=alert(1)>' } }] });
        window.supabaseClient = client;
        openOrder('#E');
        typeAmount('5');
        await window.click_pfSaveLabelCost();
        expect(window.confirm).toHaveBeenCalledWith('This order already has a label cost of $3.00 (entered by hand). Replace it with $5.00?');
        expect(msg().textContent).toBe('Could not save. Nothing was changed. The label cost on file is still $3.00.');
        expect(ref('xr-label-amount').value).toBe('5');
        expect(ref('xr-label-now').textContent).toBe('On file: $3.00. Source: entered by hand.');
        expect(dlg().innerHTML).not.toMatch(/boom|onerror/);
        expect(window.renderSalesTable).not.toHaveBeenCalled();
    });

    test('stale screen: the fresh read differs from the cache, so nothing is written', async () => {
        currentOrder = '#F';
        load([line({ order_id: '#F' })]);
        client = mockClient({ selectRows: () => window.salesDB.filter((r) => r.order_id === '#F').map((r) => ({ ...LIVE_PICK(r), actual_shipping_cost: 6, postage_source: 'label_tag' })) });
        window.supabaseClient = client;
        openOrder('#F');
        typeAmount('4.55');
        await window.click_pfSaveLabelCost();
        expect(updatesOf(client)).toHaveLength(0);
        expect(msg().textContent).toContain('This order changed while you were working');
        expect(window.refreshSalesLedger).toHaveBeenCalled();
    });

    test('loading state: both buttons and the input are disabled, aria-busy, "Saving..."; a second click is ignored', async () => {
        currentOrder = '#B';
        load([line({ order_id: '#B' })]);
        let release;
        const pending = new Promise((r) => { release = r; });
        client = mockClient({ selectRows: () => window.salesDB.filter((r) => r.order_id === '#B').map(LIVE_PICK), pending });
        window.supabaseClient = client;
        openOrder('#B');
        typeAmount('4.55');
        const first = window.click_pfSaveLabelCost();
        await Promise.resolve();
        expect(ref('xr-label-save').disabled).toBe(true);
        expect(ref('xr-label-none').disabled).toBe(true);
        expect(ref('xr-label-amount').disabled).toBe(true);
        expect(ref('xr-label-wrap').getAttribute('aria-busy')).toBe('true');
        expect(msg().textContent).toBe('Saving...');
        await window.click_pfMarkNoLabel();
        expect(window.executeWithButtonAction).toHaveBeenCalledTimes(1);
        release();
        await first;
        expect(ref('xr-label-save').disabled).toBe(false);
        expect(ref('xr-label-none').disabled).toBe(false);
        expect(ref('xr-label-amount').disabled).toBe(false);
        expect(msg().textContent).toContain('Saved.');
    });

    test('Enter in the amount box presses Save label cost (same delegator + mutex path)', async () => {
        currentOrder = '#G';
        load([line({ order_id: '#G' })]);
        openOrder('#G');
        typeAmount('2.25');
        const ev = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        ref('xr-label-amount').dispatchEvent(ev);
        await settle();
        expect(ev.defaultPrevented).toBe(true);
        expect(window.executeWithButtonAction).toHaveBeenCalledTimes(1);
        expect(window.executeWithButtonAction.mock.calls[0][0]).toBe('pfLabelSaveBtn');
        expect(msg().textContent).toBe('Saved. Label cost is now $2.25 (entered by hand). Before: $0.00.');
    });

    test('noop, offline and missing helpers each show a plain message and write nothing', async () => {
        currentOrder = '#H';
        load([line({ order_id: '#H', actual_shipping_cost: 4.55, postage_source: 'manual' })]);
        openOrder('#H');
        typeAmount('4.55');
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('Nothing to change.');

        const desc = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
        Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
        typeAmount('5');
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('You appear to be offline.');
        if (desc) Object.defineProperty(window.navigator, 'onLine', desc); else delete window.navigator.onLine;

        const saved = window.commitOrderPostagePlan;
        delete window.commitOrderPostagePlan;
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('Saving is not available on this page.');
        window.commitOrderPostagePlan = saved;

        delete window.supabaseClient;
        await window.click_pfSaveLabelCost();
        expect(msg().textContent).toBe('Saving is not available on this page.');
        expect(client.calls).toHaveLength(0);
        expect(window.executeWithButtonAction).not.toHaveBeenCalled();
    });

    test('module source: the Label cost code uses textContent only and never showToast', () => {
        const start = MODULE_SRC.indexOf('// ---- X-Ray "Label cost" box');
        const block = MODULE_SRC.slice(start, MODULE_SRC.indexOf('function renderAll()'));
        expect(start).toBeGreaterThan(0);
        expect(block).not.toMatch(/innerHTML|insertAdjacentHTML|showToast|\bvar\s/);
        const handlers = MODULE_SRC.slice(MODULE_SRC.indexOf('// ---- Label cost save (B4e)'), MODULE_SRC.indexOf('window.click_pfOpenSandbox'));
        expect(handlers).not.toMatch(/innerHTML|insertAdjacentHTML|showToast|\bvar\s|\.value\s*\+/);
        expect(handlers).toContain("window.executeWithButtonAction(kind === 'set' ? 'pfLabelSaveBtn' : 'pfLabelNoneBtn', 'Saving...', 'Saved!', run)");
    });
});
