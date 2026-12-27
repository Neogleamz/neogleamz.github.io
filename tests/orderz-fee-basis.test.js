/**
 * @jest-environment jsdom
 *
 * feat/profit-numbers-fix Batch 3 - ORDERZ ledger "Fee basis" column (replaces the never-filled
 * "Actual Payout" column) and database text shown as text in the ledger row template.
 *
 * Loads the REAL engine and the REAL sales-module.js renderSalesTable (loader pattern of
 * tests/orderz-ledger-visibility.test.js 52-64). Badge text, attribute values and tooltips come from a
 * frozen map keyed by the engine's fixed feeBasis values; a stored fee_source or payout is never shown.
 * Plan: docs/plans/feat-profit-numbers-fix-pass3.md ("Test plan", owner questions 18 and 22).
 * All ids and money values are SYNTHETIC.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SALES_SRC = read('assets/js/sales-module.js');
const INDEX_HTML = read('index.html');

/** Fixed texts (contract with the sales-module builder). */
const FEE_TIP = Object.freeze({
    Actual: 'Real fee from the Shopify payment record',
    'Channel report': 'Real fee from the channel report',
    Estimated: 'Estimated fee from the rate table',
    None: 'No fee on this line'
});
const BADGE = Object.freeze({
    Actual: { text: 'Actual', attr: 'actual' },
    'Channel report': { text: 'Report', attr: 'report' },
    Estimated: { text: 'Estimated', attr: 'estimated' }
});
const FIXED_TIPS = Object.values(FEE_TIP);
const FEE_COL = 16;   // "Stripe/eBay"
const BASIS_COL = 17; // "Fee basis"

let idSeq = 0;
function line(over) {
    idSeq += 1;
    return {
        id: `00000000-0000-4000-8000-${String(idSeq).padStart(12, '0')}`,
        order_id: '#FB', line_item_id: null, transaction_type: 'Standard', Source: 'web',
        fulfillment_status: 'fulfilled', lineitem_fulfillment_status: 'fulfilled', 'Outstanding Balance': 0,
        internal_recipe_name: 'A', storefront_sku: 'SKU-A', qty_sold: 1, actual_sale_price: 0, discount_amount: 0,
        shipping: 0, taxes: 0, total: 0, refunded_amount: 0, actual_shipping_cost: 0, cogs_at_sale: 10,
        sale_date: '2026-12-01',
        ...over
    };
}

/** Real fee stored on the NON-carrier row: the engine still reports it on the carrier (line 1). */
function realFeeOrder() {
    return [
        line({ order_id: '#FB-1', line_item_id: '1', actual_sale_price: 100, total: 100, sale_date: '2026-12-05' }),
        line({ order_id: '#FB-1', line_item_id: '2', storefront_sku: 'SKU-B', internal_recipe_name: 'B', actual_sale_price: 50, total: 0,
            fee_source: 'shopify_order_tx', transaction_fees: 2.75, sale_date: '2026-12-05' })
    ];
}
const estimatedOrder = () => [line({ order_id: '#FB-2', actual_sale_price: 60, total: 60, sale_date: '2026-12-04' })];
const giftOrder = () => [line({ order_id: '#FB-3', transaction_type: 'Gift', actual_sale_price: 40, discount_amount: 40, total: 0, actual_shipping_cost: 5, sale_date: '2026-12-03' })];
const reportOrder = () => [line({ order_id: '#FB-4', Source: 'etsy', actual_sale_price: 80, total: 80, fee_source: 'channel_report', transaction_fees: 3.1, sale_date: '2026-12-02' })];
/** A stored payout and a stored fee_source holding markup: neither may reach the screen. */
const storedPayoutOrder = () => [line({
    order_id: '#FB-5', actual_sale_price: 50, total: 50, actual_payout: 99.99, dbActualPayout: 99.99,
    fee_source: '<b data-probe="fs">fs</b>', transaction_fees: 7.77, sale_date: '2026-12-01'
})];

let renderSalesTable;
const wrap = () => document.getElementById('salesTableWrap');
const bodyRows = () => Array.from(wrap().querySelectorAll('tbody tr'));
const rowId = (tr) => { const el = tr.querySelector('[data-id]'); return el ? el.getAttribute('data-id') : null; };
const processedById = (id) => window.processedSalesDB.find((x) => String(x.id) === String(id));
const renderErrors = () => window.sysLog.mock.calls.filter((c) => String(c[0]).includes('Sales table render error'));

function render(rows, sort) {
    window.salesDB = rows;
    window.currentSalesSort = sort || { column: 'd', direction: 'desc' };
    window.sysLog.mockClear();
    renderSalesTable();
}

beforeAll(() => {
    document.body.innerHTML = '<div id="salesTableWrap"></div><div id="statStatzRev">--</div><div id="statStatzNet">--</div><div id="statStatzRoi">--</div><div id="statStatzAvgProf">--</div><div id="statStatzRawExp">--</div><div id="statOrderzTotal"></div><div id="statOrderzUnits"></div><div id="statOrderzShopify"></div><div id="statOrderzAon"></div><div id="statOrderzBurden"></div>';
    window.sysLog = jest.fn();
    window.currentSalesSort = { column: 'd', direction: 'desc' };
    require('../assets/js/neogleamz-engine.js');
    window.getEngineTrueCogs = jest.fn(() => 10);
    window.saveSort = jest.fn();
    window.eval(read('assets/js/sales-module.js') + '\n;window.__renderSalesTableForTest = renderSalesTable;');
    renderSalesTable = window.__renderSalesTableForTest;
});

describe('ORDERZ header: "Fee basis" replaces "Actual Payout"', () => {
    test('19 columns; the 18th says "Fee basis" with sort key fbasis; no Actual Payout header or payout sort key', () => {
        render([...estimatedOrder()]);
        const ths = Array.from(wrap().querySelectorAll('thead th'));
        expect(ths).toHaveLength(19);
        expect(ths[BASIS_COL].textContent.trim()).toBe('Fee basis');
        expect(ths[BASIS_COL].getAttribute('data-sortcol')).toBe('fbasis');
        expect(ths[FEE_COL].getAttribute('data-sortcol')).toBe('stripe');
        expect(wrap().querySelector('thead').textContent).not.toContain('Actual Payout');
        expect(wrap().querySelector('th[data-sortcol="payout"]')).toBeNull();
        bodyRows().forEach((tr) => expect(tr.children).toHaveLength(19));
    });

    test('the empty table row still spans 19 columns', () => {
        render([]);
        const td = wrap().querySelector('tbody td');
        expect(td.getAttribute('colspan')).toBe('19');
        expect(td.textContent).toContain('No sales synced yet.');
    });
});

describe('Fee basis badge and fee-cell tooltip', () => {
    beforeEach(() => {
        render([...realFeeOrder(), ...estimatedOrder(), ...giftOrder(), ...reportOrder()]);
        expect(renderErrors()).toEqual([]);
    });

    test('real-fee order: the Actual badge sits only on the carrier row; the other row has an empty cell', () => {
        const rows = bodyRows().filter((tr) => tr.children[1].textContent === '#FB-1');
        expect(rows).toHaveLength(2);
        rows.forEach((tr) => {
            const x = processedById(rowId(tr));
            const cell = tr.children[BASIS_COL];
            if (x.engineParts.isCarrier) {
                expect(x.engineParts.feeBasis).toBe('Actual');
                const badges = cell.querySelectorAll('.fee-basis-badge');
                expect(badges).toHaveLength(1);
                expect(badges[0].textContent).toBe('Actual');
                expect(badges[0].getAttribute('data-fee-basis')).toBe('actual');
                expect(badges[0].getAttribute('title')).toBe(FEE_TIP.Actual);
                expect(tr.children[FEE_COL].getAttribute('title')).toBe(FEE_TIP.Actual);
                expect(tr.children[FEE_COL].textContent.trim()).toBe('- $2.75');
                expect(x.feeBasisText).toBe('Actual');
            } else {
                expect(cell.textContent.trim()).toBe('');
                expect(cell.children).toHaveLength(0);
                expect(tr.children[FEE_COL].getAttribute('title')).toBe(FEE_TIP.None);
                expect(x.feeBasisText).toBe('');
            }
        });
        expect(rows.filter((tr) => processedById(rowId(tr)).engineParts.isCarrier)).toHaveLength(1);
    });

    test('estimated order shows Estimated; channel report shows Report; a fee-less order shows no badge', () => {
        const byOrder = (oid) => bodyRows().find((tr) => tr.children[1].textContent === oid);
        const est = byOrder('#FB-2').children[BASIS_COL].querySelector('.fee-basis-badge');
        expect(est.textContent).toBe(BADGE.Estimated.text);
        expect(est.getAttribute('data-fee-basis')).toBe('estimated');
        expect(est.getAttribute('title')).toBe(FEE_TIP.Estimated);
        expect(byOrder('#FB-2').children[FEE_COL].getAttribute('title')).toBe(FEE_TIP.Estimated);

        const rep = byOrder('#FB-4').children[BASIS_COL].querySelector('.fee-basis-badge');
        expect(rep.textContent).toBe(BADGE['Channel report'].text);
        expect(rep.getAttribute('data-fee-basis')).toBe('report');
        expect(rep.getAttribute('title')).toBe(FEE_TIP['Channel report']);
        expect(byOrder('#FB-4').children[FEE_COL].getAttribute('title')).toBe(FEE_TIP['Channel report']);

        const gift = byOrder('#FB-3');
        expect(processedById(rowId(gift)).engineParts.feeBasis).toBe('None');
        expect(gift.children[BASIS_COL].querySelector('.fee-basis-badge')).toBeNull();
        expect(gift.children[BASIS_COL].textContent.trim()).toBe('');
        expect(gift.children[FEE_COL].getAttribute('title')).toBe(FEE_TIP.None);
    });

    test('every fee-cell title and every badge title is one of the fixed strings; badge attributes are the three fixed values', () => {
        bodyRows().forEach((tr) => {
            expect(FIXED_TIPS).toContain(tr.children[FEE_COL].getAttribute('title'));
            const x = processedById(rowId(tr));
            expect(tr.children[FEE_COL].getAttribute('title')).toBe(FEE_TIP[x.engineParts.feeBasis]);
        });
        const badges = Array.from(wrap().querySelectorAll('.fee-basis-badge'));
        expect(badges).toHaveLength(3); // FB-1 carrier, FB-2, FB-4
        badges.forEach((b) => {
            expect(['actual', 'report', 'estimated']).toContain(b.getAttribute('data-fee-basis'));
            expect(FIXED_TIPS).toContain(b.getAttribute('title'));
        });
    });
});

describe('a stored payout and a stored fee_source never reach the screen', () => {
    test('the badge reads Estimated, titles are fixed, and neither stored value nor any markup from them is rendered', () => {
        render([...storedPayoutOrder()]);
        expect(renderErrors()).toEqual([]);
        const tr = bodyRows()[0];
        const badge = tr.children[BASIS_COL].querySelector('.fee-basis-badge');
        expect(badge.textContent).toBe('Estimated');
        expect(badge.getAttribute('data-fee-basis')).toBe('estimated');
        expect(tr.children[FEE_COL].getAttribute('title')).toBe(FEE_TIP.Estimated);
        expect(wrap().querySelectorAll('[data-probe], b').length).toBe(0);
        expect(wrap().innerHTML).not.toContain('data-probe');
        expect(wrap().textContent).not.toContain('99.99');
        expect(wrap().textContent).not.toContain('7.77');
        expect(tr.children[BASIS_COL].textContent.trim()).toBe('Estimated');
        // Estimated fee on $50.00 with the built-in web rate: 50 x 0.029 + 0.30 = 1.75.
        expect(tr.children[FEE_COL].textContent.trim()).toBe('- $1.75');
    });
});

describe('sorting by the Fee basis column', () => {
    const basisSeq = () => bodyRows().map((tr) => {
        const b = tr.children[BASIS_COL].querySelector('.fee-basis-badge');
        return b ? b.textContent.toLowerCase() : '';
    });
    const all = () => [...realFeeOrder(), ...estimatedOrder(), ...giftOrder(), ...reportOrder()];

    test('fbasis ascending and descending order the rows by badge text, and repeat renders give the same order', () => {
        const rows = all(); // one set of ids for every render below
        render(rows, { column: 'fbasis', direction: 'asc' });
        expect(renderErrors()).toEqual([]);
        const asc = basisSeq();
        expect(asc).toEqual(asc.slice().sort());
        const firstOrder = bodyRows().map(rowId);
        render(rows, { column: 'fbasis', direction: 'asc' });
        expect(bodyRows().map(rowId)).toEqual(firstOrder);
        render(rows, { column: 'fbasis', direction: 'desc' });
        const desc = basisSeq();
        expect(desc).toEqual(desc.slice().sort().reverse());
        expect(wrap().querySelector('th[data-sortcol="fbasis"]').className).toContain('sorted-desc');
    });

    test('an old saved sort on the removed payout column does not throw and still renders every row', () => {
        expect(() => render(all(), { column: 'payout', direction: 'asc' })).not.toThrow();
        expect(renderErrors()).toEqual([]);
        expect(bodyRows()).toHaveLength(all().length);
    });
});

// ---------------------------------------------------------------------------------------------
// Owner question 22: database text in the ORDERZ row template is shown as text.
// ---------------------------------------------------------------------------------------------
describe('ORDERZ rows show database text as text (owner question 22)', () => {
    const T = Object.freeze({
        id: 'fb-id-"q\'<i data-probe="id">i</i>',
        order_id: '#FB-Q "o\' <i data-probe="oid">o</i> &amp; &lt;x&gt;',
        Source: 'web "s\' <i data-probe="src">s</i>',
        storefront_sku: 'SKU "k\' <i data-probe="sku">k</i>',
        internal_recipe_name: 'Recipe "r\' <i data-probe="rec">r</i>',
        carrier_name: 'Carrier "c\' <i data-probe="car">c</i>',
        tracking_number: 'TRK "t\' <i data-probe="trk">t</i> &x=1',
        transaction_type: 'Type "y\' <i data-probe="typ">y</i>',
        sale_date: '2026-12-01 "d\' <i data-probe="dt">d</i>'
    });
    let tr;

    beforeAll(() => {
        render([line({ ...T, actual_sale_price: 30, total: 30 })]);
        tr = bodyRows()[0];
    });

    test('no element is created from any database text', () => {
        expect(renderErrors()).toEqual([]);
        expect(wrap().querySelectorAll('[data-probe], i').length).toBe(0);
        expect(bodyRows()).toHaveLength(1);
        expect(tr.children).toHaveLength(19);
        // the only link is the tracking link; the only form control is the type select
        expect(tr.querySelectorAll('a')).toHaveLength(1);
        expect(tr.querySelectorAll('select')).toHaveLength(1);
    });

    test('each text column shows its value literally', () => {
        expect(tr.children[0].textContent).toBe(T.sale_date);
        expect(tr.children[1].textContent).toBe(T.order_id);
        expect(tr.children[2].textContent).toBe(T.Source);
        expect(tr.children[3].textContent).toBe(T.storefront_sku);
        expect(tr.children[4].textContent).toBe(T.internal_recipe_name);
        expect(tr.children[11].textContent).toBe(T.carrier_name);
        expect(tr.querySelector('a').textContent).toBe(T.tracking_number);
    });

    test('every data-order / data-sku / data-id attribute round-trips to the original value', () => {
        const withOrder = Array.from(tr.querySelectorAll('[data-order]'));
        const withSku = Array.from(tr.querySelectorAll('[data-sku]'));
        const withId = Array.from(tr.querySelectorAll('[data-id]'));
        expect(withOrder.length).toBeGreaterThanOrEqual(2); // recipe cell + type select
        expect(withSku.length).toBeGreaterThanOrEqual(2);
        expect(withId.length).toBeGreaterThanOrEqual(2);
        withOrder.forEach((el) => expect(el.getAttribute('data-order')).toBe(T.order_id));
        withSku.forEach((el) => expect(el.getAttribute('data-sku')).toBe(T.storefront_sku));
        withId.forEach((el) => expect(el.getAttribute('data-id')).toBe(T.id));
        // the recipe cell keeps its edit tokens
        const recipe = tr.children[4];
        expect(recipe.getAttribute('data-blur')).toBe('blur_updateSaleCell');
        expect(recipe.getAttribute('data-col')).toBe('internal_recipe_name');
        expect(tr.querySelector('select').getAttribute('data-change')).toBe('change_updateSaleType');
    });

    test('the tracking link keeps its fixed search prefix with the value URL-encoded', () => {
        const a = tr.querySelector('a');
        expect(a.getAttribute('href')).toBe('https://www.google.com/search?q=' + encodeURIComponent(T.tracking_number));
        expect(a.getAttribute('href').startsWith('https://www.google.com/search?q=')).toBe(true);
    });

    test('the transaction type select only offers the fixed type values', () => {
        const values = Array.from(tr.querySelectorAll('select option')).map((o) => o.getAttribute('value'));
        expect(values.length).toBeGreaterThan(0);
        values.forEach((v) => expect(v).not.toContain('data-probe'));
        expect(values).not.toContain(T.transaction_type);
    });

    test('text without markup is unchanged (a plain row renders exactly as before)', () => {
        render([...estimatedOrder()]);
        const plain = bodyRows()[0];
        expect(plain.children[1].textContent).toBe('#FB-2');
        expect(plain.children[3].textContent).toBe('SKU-A');
        expect(plain.children[4].textContent).toBe('A');
        expect(plain.children[11].textContent).toBe('--');
        expect(plain.children[12].textContent.trim()).toBe('--');
        expect(plain.querySelector('[data-sku]').getAttribute('data-sku')).toBe('SKU-A');
    });
});

// ---------------------------------------------------------------------------------------------
// Static guards
// ---------------------------------------------------------------------------------------------
describe('static guards (sales-module.js and index.html)', () => {
    const fnStart = SALES_SRC.indexOf('function renderSalesTable()');
    const fnEnd = SALES_SRC.indexOf('function showSalesTableRenderError(');
    const RENDER_FN = SALES_SRC.slice(fnStart, fnEnd);

    test('renderSalesTable keeps a single innerHTML write (the safeHTML-wrapped table) and never reads a stored fee source or payout', () => {
        expect(fnStart).toBeGreaterThan(-1);
        expect(fnEnd).toBeGreaterThan(fnStart);
        const writes = RENDER_FN.match(/\.innerHTML\s*=[^=]/g) || [];
        expect(writes).toHaveLength(1);
        expect(RENDER_FN).toContain('wrap.innerHTML = window.safeHTML(');
        expect(RENDER_FN).not.toMatch(/insertAdjacentHTML|outerHTML|document\.write/);
        expect(RENDER_FN).not.toMatch(/window\.safeHTML\s*\?/);
        expect(RENDER_FN).not.toMatch(/fee_source|feeSource|dbActualPayout|actual_payout/);
        expect(RENDER_FN).not.toMatch(/payout\s*:\s*'/);
        expect(RENDER_FN).toMatch(/fbasis\s*:\s*'feeBasisText'/);
    });

    test('feeBasisText is a transient display field: set in the totals pass, read by the sort map, never in a write payload', () => {
        const lines = SALES_SRC.split('\n').filter((l) => l.includes('feeBasisText'));
        expect(lines.length).toBeGreaterThanOrEqual(2);
        lines.forEach((l) => {
            expect(/\bx\.feeBasisText\s*=|fbasis\s*:\s*'feeBasisText'/.test(l)).toBe(true);
            expect(l).not.toMatch(/\.(update|insert|upsert)\(/);
        });
    });

    test('index.html has the ORDERZ badge rules for the three fixed attribute values', () => {
        ['actual', 'report', 'estimated'].forEach((v) => {
            expect(INDEX_HTML).toContain(`.fee-basis-badge[data-fee-basis="${v}"]`);
        });
    });
});

describe('unmapped-SKU buttons show database text as text', () => {
    test('both "Map SKU" button templates escape the SKU in the attribute and in the label', () => {
        const lines = SALES_SRC.split('\n').filter((l) => l.includes('Map SKU:'));
        expect(lines.length).toBe(2);
        lines.forEach((l) => {
            expect(l).toContain('data-sku="${orderzEsc(u)}"');
            expect(l).toContain('Map SKU: ${orderzEsc(u)}</button>');
        });
    });
});
