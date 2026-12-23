/**
 * @jest-environment jsdom
 *
 * PROFIT FORENSICZ Phase 0 (P0.9) — sales_ledger keyset pager.
 * Uses the REAL helpers from assets/js/neogleamz-engine.js.
 */

beforeAll(() => {
    window.sysLog = jest.fn();
    require('../assets/js/neogleamz-engine.js');
});

function makeRows(n) {
    const rows = [];
    for (let i = 0; i < n; i++) {
        const day = String((i % 28) + 1).padStart(2, '0');
        rows.push({
            id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
            order_id: `#${1000 + Math.floor(i / 2)}`,
            sale_date: i % 97 === 0 ? null : `2026-${String((i % 12) + 1).padStart(2, '0')}-${day}`
        });
    }
    // Shuffle storage order so the pager cannot rely on insertion order.
    return rows.reverse();
}

/** Minimal PostgREST-like mock: select/gt/order/limit, server-side `max_rows` cap. */
function makeClient(allRows, serverCap, failOnCall = -1) {
    const calls = [];
    return {
        calls,
        from(table) {
            const state = { table, after: null, limit: Infinity, ordered: false };
            const builder = {
                select() { return builder; },
                gt(col, value) { state.after = value; state.gtCol = col; return builder; },
                order(col, o) { state.ordered = col === 'id' && o && o.ascending === true; return builder; },
                limit(n) { state.limit = n; return builder; },
                then(resolve, reject) {
                    calls.push({ ...state });
                    if (calls.length - 1 === failOnCall) {
                        return Promise.resolve({ data: null, error: { message: 'boom' } }).then(resolve, reject);
                    }
                    const page = allRows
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

describe('fetchAllSalesLedgerRows (keyset on id)', () => {
    test.each([[1000, 4], [500, 6]])('server cap %i: every id exactly once, stops on an empty page (%i calls)', async (cap, expectedCalls) => {
        const rows = makeRows(2500);
        const client = makeClient(rows, cap);
        const res = await window.fetchAllSalesLedgerRows(client);
        expect(res.error).toBeNull();
        expect(res.data).toHaveLength(2500);
        expect(new Set(res.data.map(r => r.id)).size).toBe(2500);
        expect(client.calls).toHaveLength(expectedCalls);
        expect(client.calls.every(c => c.table === 'sales_ledger' && c.ordered && c.limit === 1000)).toBe(true);
        expect(client.calls[0].after).toBeNull();
        expect(client.calls[1].gtCol).toBe('id');
    });

    test('sorts client-side by sale_date DESC (NULL first, like Postgres DESC), then id DESC', async () => {
        const res = await window.fetchAllSalesLedgerRows(makeClient(makeRows(300), 1000));
        const data = res.data;
        const nullCount = data.filter(r => r.sale_date === null).length;
        expect(nullCount).toBeGreaterThan(0);
        expect(data.slice(0, nullCount).every(r => r.sale_date === null)).toBe(true);
        for (let i = 1; i < data.length; i++) {
            const a = data[i - 1];
            const b = data[i];
            if (a.sale_date === null || b.sale_date === null) continue;
            expect(a.sale_date >= b.sale_date).toBe(true);
            if (a.sale_date === b.sale_date) expect(a.id > b.id).toBe(true);
        }
    });

    test('an error on any page returns { data: null, error } (Error state, never a partial load)', async () => {
        const res = await window.fetchAllSalesLedgerRows(makeClient(makeRows(2500), 1000, 1));
        expect(res.data).toBeNull();
        expect(res.error).toEqual({ message: 'boom' });
    });

    test('empty table returns an empty array (Empty state)', async () => {
        const res = await window.fetchAllSalesLedgerRows(makeClient([], 1000));
        expect(res).toEqual({ data: [], error: null });
    });
});

describe('fetchAllRowsByKeyset (pure pager)', () => {
    test('de-duplicates rows that reappear across pages', async () => {
        const pages = [
            [{ id: 'a' }, { id: 'b' }],
            [{ id: 'b' }, { id: 'c' }],
            []
        ];
        let n = 0;
        const res = await window.fetchAllRowsByKeyset(async () => ({ data: pages[n++], error: null }), { pageSize: 2 });
        expect(res.data.map(r => r.id)).toEqual(['a', 'b', 'c']);
    });

    test('a pager that cannot advance fails instead of looping', async () => {
        const res = await window.fetchAllRowsByKeyset(async () => ({ data: [{ id: 'same' }], error: null }), { pageSize: 1 });
        expect(res.data).toBeNull();
        expect(res.error).toBeInstanceOf(Error);
    });

    test('a thrown fetch becomes { data: null, error }', async () => {
        const res = await window.fetchAllRowsByKeyset(async () => { throw new Error('network'); });
        expect(res.data).toBeNull();
        expect(res.error.message).toBe('network');
    });

    test('stops at the hard page cap', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        let n = 0;
        const res = await window.fetchAllRowsByKeyset(async () => ({ data: [{ id: `k${String(n++).padStart(4, '0')}` }], error: null }), { pageSize: 1, maxPages: 5 });
        expect(n).toBe(5);
        expect(res.data).toHaveLength(5);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});
