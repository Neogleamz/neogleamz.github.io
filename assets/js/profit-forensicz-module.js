/**
 * PROFIT FORENSICZ (STATZ profit breakdown) - journal builder + dialog renderer.
 *
 * Plans: docs/plans/feat-statz-profit-forensicz-1.md (Phase 1, sections 4, 6, 7, 8) and
 *        docs/plans/feat-profit-forensicz-phase-2-1.md (Phase 2: search filters, date ranges, group-by,
 *        four new Red Flagz, one scope resolver).
 *
 * SECURITY CONTRACT (plan 7.1):
 *  - No database string is ever placed into an HTML string. The dialog is built from static
 *    markup in index.html plus <template> clones and createElement, with textContent only.
 *  - Attributes carry only integer indices and allowlisted enum keys, never an order id, SKU,
 *    tracking number, city, state or zip.
 *  - Ship-to state (Phase 3 Batch 3, docs/plans/feat-profit-forensicz-phase-3-pass3.md) is the stored code read
 *    through the engine accessor and kept only if it is in the module's own state allowlist; its display name
 *    comes from that allowlist, never from database text.
 *  - The only innerHTML use is the serialization read of a detached print container.
 *  - Export CSV is built from an explicit column allowlist (never the engine row spread).
 *
 * The module is a classic script wrapped in an IIFE and has no load-time DOM access, so tests
 * can `require` it. Browser APIs outside the ESLint globals list are reached through `window`.
 */
(function () {
    'use strict';

    // ---------------------------------------------------------------------------------
    // Flags and constants
    // ---------------------------------------------------------------------------------

    /** Export CSV enabled 2026-12-23 after the Q-E re-confirmation (disable_signup = true). Set back to false immediately if sign-ups or anonymous sign-ins are ever re-enabled. */
    const PF_EXPORT_ENABLED = true;

    const PREF_KEY = 'sk8lytz_forensicz_v1';
    /** SAVED VIEWS (Phase 3 Batch 5): its own browser-storage key, so a damaged views blob can never reset the lens/sort preference. */
    const VIEWS_KEY = 'sk8lytz_forensicz_views_v1';
    const VIEWS_MAX = 20;
    const VIEW_NAME_MAX = 40;
    const VIEW_SUMMARY_MAX = 160;
    const PAGE_SIZE = 200;
    const PAGING_THRESHOLD = 1000;
    const BUILD_SPINNER_ROWS = 2000;

    const LENS_KEYS = Object.freeze(['gross', 'net', 'roc', 'unit', 'cogs']);
    const FOCUS_KEYS = Object.freeze(['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'units']);
    const RANGE_KEYS = Object.freeze(['all', 'ytd', 'd90', 'd30', 'qtd', 'lq', 'custom']);
    /** Push order = ledger chip order: the most severe flags first. */
    const FLAG_KEYS = Object.freeze(['lost', 'noreconcile', 'unknowntype', 'nolabel', 'drift', 'taxcostonly', 'cogsfallback', 'feesest']);
    const SCOPE_KEYS = Object.freeze(['range', 'search', 'flag', 'focus', 'group']);
    const GROUP_KEYS = Object.freeze(['none', 'month', 'product', 'channel', 'type', 'state']);
    const GROUP_SET = new Set(GROUP_KEYS);
    const GROUP_NAME = Object.freeze({ none: 'No grouping', month: 'Month', product: 'Product', channel: 'Channel', type: 'Type', state: 'State' });
    /** Informational flags: shown and counted, but they never block the "No data problems" line. */
    const INFO_FLAGS = new Set(['feesest', 'cogsfallback']);
    /** Stored net_profit vs engine net: differences above this many cents raise the `drift` flag. */
    const DRIFT_TOLERANCE_CENTS = 5;
    const PIVOT_MAX_GROUPS = 200;
    /** Pivot footer labels (screen and Print P&L): the footer sums every group, so under a drill it says so. */
    const PIVOT_FOOT_LABEL = 'All groups';
    const PIVOT_FOOT_DRILL_LABEL = 'All groups (before drill-in)';
    const DRILL_FOLDED_TEXT = 'The group you had selected is now part of "All other", so it was cleared.';
    const GROUP_KEY_MAX = 200;
    const GROUP_LABEL_MAX = 60;
    const SORT_KEYS = Object.freeze(['date', 'order', 'channel', 'units', 'charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'flags']);
    const LENS_SET = new Set(LENS_KEYS);
    const FOCUS_SET = new Set(FOCUS_KEYS);
    const RANGE_SET = new Set(RANGE_KEYS);
    const FLAG_SET = new Set(FLAG_KEYS);
    const SCOPE_SET = new Set(SCOPE_KEYS);
    const SORT_SET = new Set(SORT_KEYS);

    const CHANNEL_LABEL = Object.freeze({ web: 'Web', ebay: 'eBay', etsy: 'Etsy', tiktok: 'TikTok', manual: 'Manual', draft: 'Draft', other: 'Other' });

    const TYPE_ALLOWLIST = new Set([
        'Standard', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange', 'Exchange Replacement',
        'Warranty', 'Gift', 'IGNORE', 'Refund', 'Partial Refund', 'Cancelled', 'Refunded - Restocked',
        'Refunded - Scrapped', 'Refunded - Warranty', 'NEEDS ATTENTION'
    ]);
    /** Same definition as sales-module.js KEPT_UNIT_TYPES (Net per Unit denominator). */
    const KEPT_UNIT_TYPES = new Set(['Standard', 'Exchange Replacement', 'Refund']);

    const BUCKETS = Object.freeze(['PRODUCT_SALES', 'DISCOUNTS', 'SHIPPING_COLLECTED', 'TAX_COLLECTED', 'EXCHANGE_CREDIT', 'REFUNDS', 'TAX_PASSTHROUGH', 'PROCESSING_FEES', 'LABEL_POSTAGE', 'COGS', 'RESIDUAL']);
    const BUCKET_LABEL = Object.freeze({
        PRODUCT_SALES: 'Product sales', DISCOUNTS: 'Discounts', SHIPPING_COLLECTED: 'Shipping collected',
        TAX_COLLECTED: 'Sales tax collected', EXCHANGE_CREDIT: 'Exchange credit', REFUNDS: 'Refund to customer',
        TAX_PASSTHROUGH: 'Sales tax owed (pass-through)', PROCESSING_FEES: 'Processing fees',
        LABEL_POSTAGE: 'Label postage', COGS: 'Parts and labor (COGS)', RESIDUAL: 'Unexplained difference'
    });
    const NOTES = Object.freeze({
        none: '',
        carrier: 'Charged once per order',
        estimate: 'Estimated from the gateway rate card',
        actual: 'Real fee from the Shopify payment record',
        report: 'Real fee from the channel report',
        taxExact: 'Refunded tax from the Shopify refund record',
        taxEstimated: 'Refunded tax estimated pro rata from the order total',
        recorded: 'Label cost on file',
        missing: 'Shipped, but no label cost recorded',
        snapshot: 'Cost frozen at sale',
        fallback: 'No snapshot saved, using today’s recipe cost',
        residual: 'Engine net minus the journal lines above'
    });

    /**
     * sales_ledger.postage_source -> display text. The raw database string is NEVER rendered: an
     * allowed value maps to fixed text here, NULL/undefined to "Source not recorded", anything else
     * to "Source not recognised" (migration 20261224010000, plan feat-label-cost-source-1.md 2.5).
     */
    const POSTAGE_SOURCE_LABEL = Object.freeze({
        label_tag: 'Source: Shopify order tag', billing_csv: 'Source: Shopify Billing CSV', manual: 'Source: entered by hand',
        etsy_statement: 'Source: Etsy statement', not_required: 'Source: no label needed'
    });
    const POSTAGE_SOURCE_NONE = 'Source not recorded';
    const POSTAGE_SOURCE_UNKNOWN = 'Source not recognised';
    /** Allowlisted key for a raw source: an allowed value, 'not_recorded' (NULL) or 'unrecognised'. */
    function postageSourceKey(src) {
        if (src === null || src === undefined || src === '') return 'not_recorded';
        const s = String(src);
        return Object.prototype.hasOwnProperty.call(POSTAGE_SOURCE_LABEL, s) ? s : 'unrecognised';
    }
    /** Fixed display text for a key returned by postageSourceKey(). */
    function postageSourceText(key) {
        if (Object.prototype.hasOwnProperty.call(POSTAGE_SOURCE_LABEL, key)) return POSTAGE_SOURCE_LABEL[key];
        return key === 'not_recorded' ? POSTAGE_SOURCE_NONE : POSTAGE_SOURCE_UNKNOWN;
    }

    /**
     * ORDER X-RAY "Label cost" box (plan feat-label-cost-source-3.md 3.5-3.7). Fixed text only: the
     * typed amount is reflected only after parsing to integer cents, and no database string is shown.
     */
    const LABEL_MSG = Object.freeze({
        empty: 'Type the label cost in dollars, for example 4.55.',
        not_number: 'That is not a dollar amount. Use numbers only, for example 4.55.',
        zero: 'The cost must be more than $0.00. If no label was needed, use the other button.',
        negative: 'The cost cannot be negative.',
        decimals: 'Use at most two decimal places, for example 4.55.',
        too_big: 'That is above the $500.00 limit. Check for a typo.',
        protected_invoice: 'This order’s label cost came from an invoice or statement, so it is locked here. To change it, import a corrected file or ask for help.',
        no_active_line: 'Every line on this order is cancelled, returned or exchanged, so there is nothing to attach a label cost to.',
        no_rows: 'This order was not found in the ledger. Reload and try again.',
        stale: 'This order changed while you were working (probably a new update from Shopify). The numbers were refreshed. Check them and try again.',
        stale_unrefreshed: 'This order changed while you were working (probably a new update from Shopify). The numbers on screen may be out of date. Close this panel and open the order again to see the latest, then try again.',
        partial_refreshed: 'The numbers on screen were refreshed. Check the order, then save again.',
        partial_unrefreshed: 'The numbers on screen may be out of date. Close this panel and open the order again, check it, then save again.',
        offline: 'You appear to be offline.',
        unavailable: 'Saving is not available on this page.',
        noop: 'Nothing to change.',
        cancelled: 'Nothing was changed.',
        saving: 'Saving...'
    });
    /** Old-source phrase for the "Replace it?" question (allowlisted keys only; invoice keys never get here). */
    const LABEL_SOURCE_PHRASE = Object.freeze({
        label_tag: 'from a Shopify order tag', manual: 'entered by hand', not_required: 'marked no label needed', not_recorded: 'source not recorded'
    });
    const LABEL_LOCKED_KEYS = new Set(['billing_csv', 'etsy_statement', 'unrecognised']);

    const BASIS_ATTR = Object.freeze({
        'Snapshot': 'snapshot', 'Live fallback': 'fallback', 'Mixed': 'fallback', 'Estimated': 'estimated',
        'Recorded': 'recorded', 'Missing': 'missing', 'Engine': 'engine', 'Pass-through': 'passthrough',
        'Refund record': 'refund', 'Actual': 'actual', 'Channel report': 'report', 'Exact': 'actual'
    });
    /**
     * Fee and refunded-tax basis read from the engine's carrier row (fixed engine values only; any other
     * value falls back to a safe default). The rejected-fee reason maps to fixed text; no stored source
     * string is ever kept on the order or shown.
     */
    const FEE_BASIS_SET = new Set(['Actual', 'Channel report', 'Estimated', 'None']);
    const FEE_REJECT_TEXT = Object.freeze({ invalid: 'not a number', negative: 'below zero', conflict: 'rows disagree', 'over-cap': 'above the fee cap' });
    const TAX_BASIS_SET = new Set(['Exact', 'Estimated', 'None']);

    const FLAG_INFO = Object.freeze({
        lost: { title: 'Lost money', sev: 'critical', icon: '!' },
        noreconcile: { title: 'Doesn’t reconcile', sev: 'critical', icon: '!' },
        unknowntype: { title: 'Order type the engine does not know', sev: 'critical', icon: '!' },
        nolabel: { title: 'Shipped with no label cost', sev: 'warning', icon: '▲' },
        drift: { title: 'Stored net differs from the engine', sev: 'warning', icon: '▲' },
        taxcostonly: { title: 'Sales tax on a cost-only order', sev: 'warning', icon: '▲' },
        cogsfallback: { title: 'Costed at today’s recipe price', sev: 'info', icon: 'i' },
        feesest: { title: 'Fees are estimates', sev: 'info', icon: 'i' }
    });
    /** Short ledger chip text per flag (at most 3 chips per row, then "+N"). */
    const FLAG_CHIP = Object.freeze({
        lost: 'Loss', noreconcile: 'Gap', unknowntype: 'Odd type', nolabel: 'No label', drift: 'Net drift',
        taxcostonly: 'Tax', cogsfallback: 'Live cost', feesest: 'Est. fee'
    });
    const CHIP_MAX = 3;

    /**
     * Ship-to states (50 states + DC + 5 territories), Phase 3 Batch 3. Each order's state is the 2-letter code the
     * database derives into sales_orders.ship_state (public.us_state_code), read through the engine accessor
     * window.getSalesOrderShipState and accepted only if it is in STATE_NAME; anything else, or a store that is not
     * loaded, is 'unknown'. Province text on the ledger rows is never read, stored, displayed or exported.
     * STATE_LOOKUP only parses text the USER types into a `state:` filter (cut to 64, lowercase, dots removed,
     * trimmed, whitespace to "-"); the database routine holds the same 115 keys (a test compares them).
     */
    const STATE_UNKNOWN = 'unknown';
    const US_STATES = Object.freeze([
        ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'],
        ['CT', 'Connecticut'], ['DE', 'Delaware'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'],
        ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'],
        ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'],
        ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'],
        ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'],
        ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'],
        ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'],
        ['WI', 'Wisconsin'], ['WY', 'Wyoming'], ['DC', 'District of Columbia'], ['PR', 'Puerto Rico'], ['VI', 'U.S. Virgin Islands'],
        ['GU', 'Guam'], ['AS', 'American Samoa'], ['MP', 'Northern Mariana Islands']
    ]);
    function normStateText(raw) {
        return String(raw === null || raw === undefined ? '' : raw).slice(0, 64).toLowerCase().replace(/\./g, '').trim().replace(/\s+/g, '-');
    }
    const STATE_NAME = new Map();
    const STATE_LOOKUP = new Map();
    US_STATES.forEach(function (p) {
        STATE_NAME.set(p[0], p[1]);
        STATE_LOOKUP.set(p[0].toLowerCase(), p[0]);
        STATE_LOOKUP.set(normStateText(p[1]), p[0]);
    });
    [['washington-dc', 'DC'], ['virgin-islands', 'VI'], ['united-states-virgin-islands', 'VI']].forEach(function (p) { STATE_LOOKUP.set(p[0], p[1]); });

    /** User-typed state text (code or name) -> canonical 2-letter code, or null (typo, hostile, empty). Input parsing only. */
    function stateCodeFromText(text) {
        const code = STATE_LOOKUP.get(normStateText(text));
        return code === undefined ? null : code;
    }
    /** [key, code] pairs of the typed-text lookup (test seam: compared key for key with the database routine). */
    function stateLookupEntries() {
        return Array.from(STATE_LOOKUP.entries());
    }
    /** An order's ship-to state key: the stored code when it is an allowlisted state, else 'unknown'. Never throws. */
    function storedStateKeyOf(orderId) {
        if (typeof window.getSalesOrderShipState !== 'function') return STATE_UNKNOWN;
        let code;
        try { code = window.getSalesOrderShipState(orderId); } catch (_e) { return STATE_UNKNOWN; }
        return typeof code === 'string' && STATE_NAME.has(code) ? code : STATE_UNKNOWN;
    }
    function stateLabel(key) {
        const name = STATE_NAME.get(key);
        return name === undefined ? 'Unknown' : name;
    }

    const LENS_INFO = Object.freeze({
        gross: { label: 'Gross Revenue (ex-tax)', sort: { key: 'gross', dir: 'desc' } },
        net: { label: 'Net Profit', sort: { key: 'net', dir: 'asc' } },
        roc: { label: 'Return on COGS', sort: { key: 'net', dir: 'asc' } },
        unit: { label: 'Net per Unit Sold', sort: { key: 'net', dir: 'asc' } },
        cogs: { label: 'COGS (Frozen at Sale)', sort: { key: 'cogs', dir: 'asc' } }
    });

    const FOCUS_NAME = Object.freeze({
        charges: 'Customer charges', refunds: 'Refunds', tax: 'Sales tax', gross: 'Gross revenue', fees: 'Processing fees',
        postage: 'Label postage', cogs: 'COGS', net: 'Net profit', units: 'Units kept'
    });
    /** focus key -> ledger column key */
    const FOCUS_COL = Object.freeze({ charges: 'charges', refunds: 'refunds', tax: 'tax', gross: 'gross', fees: 'fees', postage: 'postage', cogs: 'cogs', net: 'net', units: 'units' });
    /** The only search text a launcher may pre-fill (STATZ month bar): `month:` plus YYYY-MM, after normalizeQuery. */
    const LAUNCH_QUERY_RE = /^month:\d{4}-\d{2}$/;
    const RANGE_LABEL = Object.freeze({ all: 'All time', ytd: 'Year to date', d90: 'Last 90 days', d30: 'Last 30 days', qtd: 'This quarter', lq: 'Last quarter', custom: 'Custom range' });
    const COL_ORDER = Object.freeze(['date', 'order', 'channel', 'units', 'charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'flags']);
    const MONEY_COLS = Object.freeze(['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net']);

    const WALK_ROWS = Object.freeze([
        { key: 'charges', name: 'Customer charges', kind: 'total' },
        { key: 'refunds', name: 'Refunds and concessions', kind: 'step' },
        { key: 'tax', name: 'Sales tax (pass-through)', kind: 'pass' },
        { key: 'gross', name: 'Gross revenue (ex-tax)', kind: 'total' },
        { key: 'fees', name: 'Processing fees', kind: 'step' },
        { key: 'postage', name: 'Label postage', kind: 'step' },
        { key: 'cogs', name: 'COGS (frozen at sale)', kind: 'step' },
        { key: 'net', name: 'Net profit', kind: 'total' }
    ]);

    const CENT_KEYS = Object.freeze(['charges', 'refunds', 'taxPassthrough', 'gross', 'fees', 'postage', 'cogs', 'net', 'residual']);
    const EMPTY_PARTS = Object.freeze({
        productSales: 0, discount: 0, shipCollected: 0, taxCollected: 0, taxRefunded: 0, exchangeCredit: 0,
        concession: 0, postageInNet: 0, postageBasis: 'None', postageSource: null, cogsBasis: 'None', isCarrier: false
    });

    // ---------------------------------------------------------------------------------
    // Pure helpers
    // ---------------------------------------------------------------------------------

    /** Round half away from zero to integer cents (0.285 -> 29, -0.285 -> -29, 1.005 -> 101). Never -0. */
    function toCents(x) {
        const n = Number(x);
        if (!isFinite(n) || n === 0) return 0;
        const sign = n < 0 ? -1 : 1;
        const out = sign * Math.round(Math.abs(n) * 100 + 1e-7);
        return out === 0 ? 0 : out;
    }

    const moneyFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    function fmtCents(c) {
        const v = Number(c) || 0;
        return (v < 0 ? '−' : '') + '$' + moneyFmt.format(Math.abs(v) / 100);
    }
    function fmtSigned(c) {
        const v = Number(c) || 0;
        return (v > 0 ? '+' : (v < 0 ? '−' : '')) + '$' + moneyFmt.format(Math.abs(v) / 100);
    }
    function fmtPct(ratio, digits) {
        return isFinite(ratio) ? (ratio * 100).toFixed(digits === undefined ? 1 : digits) + '%' : '—';
    }

    function cmpPlain(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }
    /** Empty/NULL keys sort last; otherwise plain comparison (never localeCompare). */
    function cmpKeyLast(a, b) {
        const sa = (a === null || a === undefined) ? '' : String(a);
        const sb = (b === null || b === undefined) ? '' : String(b);
        if (sa === sb) return 0;
        if (sa === '') return 1;
        if (sb === '') return -1;
        return cmpPlain(sa, sb);
    }

    function normChannel(src) {
        const s = String(src === null || src === undefined ? 'web' : src).toLowerCase().trim();
        if (s === '') return 'web';
        if (s.indexOf('ebay') !== -1) return 'ebay';
        if (s.indexOf('etsy') !== -1) return 'etsy';
        if (s.indexOf('tiktok') !== -1 || s.indexOf('tik tok') !== -1) return 'tiktok';
        if (s.indexOf('manual') !== -1) return 'manual';
        if (s.indexOf('draft') !== -1) return 'draft';
        if (s.indexOf('shopify') !== -1 || s.indexOf('web') !== -1) return 'web';
        return 'other';
    }

    function parseDateParts(raw) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw === null || raw === undefined ? '' : raw));
        if (!m) return { date: '', dateKey: 0, month: '' };
        const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
        if (mo < 1 || mo > 12 || d < 1 || d > 31) return { date: '', dateKey: 0, month: '' };
        return { date: m[1] + '-' + m[2] + '-' + m[3], dateKey: y * 10000 + mo * 100 + d, month: m[1] + '-' + m[2] };
    }

    function typeKeyOf(t) {
        const s = String(t === null || t === undefined || t === '' ? 'Standard' : t);
        return TYPE_ALLOWLIST.has(s) ? s : 'other';
    }
    /** 'Refunded - Restocked' -> 'refunded-restocked' (allowlisted type keys only, never user text). */
    function typeSlug(k) {
        return String(k).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
    /** Search tokens for one type key: the whole slug plus each hyphen word ('refunded-restocked', 'refunded', 'restocked'). */
    function typeTokensOf(k) {
        const slug = typeSlug(k);
        const out = [slug];
        slug.split('-').forEach(function (w) { if (w && out.indexOf(w) === -1) out.push(w); });
        return out;
    }
    /** Every value `type:` accepts (built once from TYPE_ALLOWLIST + 'other'); anything else is `bad_type`. */
    const TYPE_VALUE_SET = (function () {
        const s = new Set(['other']);
        TYPE_ALLOWLIST.forEach(function (k) { typeTokensOf(k).forEach(function (t) { s.add(t); }); });
        return s;
    })();
    /** Caps a label at GROUP_LABEL_MAX characters plus an ellipsis. */
    function capLabel(s) {
        const t = String(s);
        return t.length > GROUP_LABEL_MAX ? t.slice(0, GROUP_LABEL_MAX) + '…' : t;
    }
    /** Finite stored money (number or numeric string), else null (NULL, '', non-numeric). */
    function storedMoney(v) {
        if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
        if (typeof v !== 'number' && typeof v !== 'string') return null;
        if (typeof v === 'string' && v.trim() === '') return null;
        const n = Number(v);
        return isFinite(n) ? n : null;
    }

    function emptyCents() {
        const c = {};
        CENT_KEYS.forEach(function (k) { c[k] = 0; });
        return c;
    }

    // ---------------------------------------------------------------------------------
    // Journal builder (plan 4.2). Read-only: never mutates rows. Its only engine call is the read-only ship-to
    // state accessor (Phase 3 Batch 3), so the journal is rebuilt when the state version changes (getJournal).
    // ---------------------------------------------------------------------------------

    function cmpRow(a, b) {
        return cmpKeyLast(a.line_item_id, b.line_item_id) || cmpKeyLast(a.id, b.id) || cmpKeyLast(a.storefront_sku, b.storefront_sku);
    }

    function buildOrder(orderId, group, idx, entries) {
        const rows = group.slice().sort(cmpRow);
        const order = {
            idx: idx, orderId: orderId, date: '', dateKey: 0, month: '', channel: 'web',
            typeKeys: [], lineCount: rows.length, unitsKept: 0,
            cents: emptyCents(), engineNetCents: 0,
            basis: { fees: 'None', postage: 'None', cogs: 'None' }, postageSource: '', feeRejected: '', taxRefundBasis: 'None',
            flags: [], lines: [], searchBlob: '',
            taxCollectedCents: 0, cogsSnapshotCents: 0, cogsFallbackCents: 0, actualInputs: false, refundCount: 0,
            // Phase 2 (additive; journal version stays 1). Group keys and filter blobs, computed once here.
            stateKey: STATE_UNKNOWN, leadKey: '', leadLabel: '', carrierType: 'Standard', typeTokens: [],
            skuBlob: '', recipeBlob: '', orderLower: '', storedNetCents: null, driftCents: 0
        };

        let productSales = 0; let discount = 0; let ship = 0; let tax = 0; let credit = 0;
        let concession = 0; let taxRefunded = 0; let fee = 0; let postage = 0; let cogs = 0; let engineNet = 0;
        let anyFulfilled = false; let anyRevenueRow = false; let anyMissingPostage = false;
        const types = new Set();
        const cogsBases = new Set();
        const skus = []; const recipes = [];
        let carrierRow = null;
        const lineEntries = [];
        let storedNet = 0; let storedAll = rows.length > 0;

        for (let li = 0; li < rows.length; li++) {
            const r = rows[li];
            const ep = r.engineParts || EMPTY_PARTS;
            const tKey = typeKeyOf(r.transaction_type);
            types.add(tKey);
            const sn = storedMoney(r.net_profit);
            if (sn === null) storedAll = false; else storedNet += toCents(sn);
            if (ep.isCarrier && carrierRow === null) carrierRow = r;
            const qty = Number(r.qty_sold) || 0;
            if (KEPT_UNIT_TYPES.has(r.transaction_type || 'Standard')) order.unitsKept += qty;

            const ps = toCents(ep.productSales);
            const disc = toCents(ep.discount);
            const rowFee = toCents(r.fee);
            const rowPost = toCents(ep.postageInNet);
            const rowCogs = toCents(r.cogs);
            productSales += ps; discount += disc;
            ship += toCents(ep.shipCollected); tax += toCents(ep.taxCollected); credit += toCents(ep.exchangeCredit);
            concession += toCents(ep.concession); taxRefunded += toCents(ep.taxRefunded);
            fee += rowFee; postage += rowPost; cogs += rowCogs;
            engineNet += toCents(r.net);

            const status = String(r.fulfillment_status || '').toLowerCase();
            const lStatus = String(r.lineitem_fulfillment_status || '').toLowerCase();
            if (status === 'fulfilled' || lStatus === 'fulfilled') anyFulfilled = true;
            if (ps !== 0) anyRevenueRow = true;
            if (ep.postageBasis === 'Missing' && ps !== 0) anyMissingPostage = true;

            const cogsBasis = rowCogs !== 0 ? (ep.cogsBasis === 'Snapshot' || ep.cogsBasis === 'Live fallback' ? ep.cogsBasis : 'None') : 'None';
            if (rowCogs !== 0 && cogsBasis !== 'None') {
                cogsBases.add(cogsBasis);
                if (cogsBasis === 'Snapshot') order.cogsSnapshotCents += rowCogs; else order.cogsFallbackCents += rowCogs;
            }

            const sku = String(r.storefront_sku === null || r.storefront_sku === undefined ? '' : r.storefront_sku);
            const recipe = String(r.internal_recipe_name === null || r.internal_recipe_name === undefined ? '' : r.internal_recipe_name);
            skus.push(sku); recipes.push(recipe);
            order.lines.push({ sku: sku, recipe: recipe, qty: qty, type: tKey, cogsCents: rowCogs, cogsBasis: cogsBasis, revenueCents: ps - disc });
            lineEntries.push({ lineIdx: li, ps: ps, disc: disc, post: rowPost, cogs: rowCogs, cogsBasis: cogsBasis, postBasis: ep.postageBasis, postSourceKey: postageSourceKey(ep.postageSource) });
        }

        const head = carrierRow || rows[0] || {};
        order.channel = normChannel(head.Source);
        let dp = parseDateParts(head.sale_date);
        if (dp.dateKey === 0) {
            for (let k = 0; k < rows.length && dp.dateKey === 0; k++) dp = parseDateParts(rows[k].sale_date);
        }
        order.date = dp.date; order.dateKey = dp.dateKey; order.month = dp.month;
        order.typeKeys = Array.from(types).sort(cmpPlain);

        const charges = productSales - discount + ship + tax + credit;
        const refunds = 0 - concession; // `0 - x`, never `-x`: integer cents must never be -0
        const taxPass = 0 - (tax - taxRefunded);
        const gross = charges + refunds + taxPass;
        const fees = 0 - fee;
        const post = 0 - postage;
        const cg = 0 - cogs;
        const residual = engineNet - (gross + fees + post + cg);
        order.cents = { charges: charges, refunds: refunds, taxPassthrough: taxPass, gross: gross, fees: fees, postage: post, cogs: cg, net: engineNet, residual: residual };
        order.engineNetCents = engineNet;
        order.taxCollectedCents = tax;
        order.refundCount = concession !== 0 ? 1 : 0;

        const noLabel = anyRevenueRow && anyFulfilled && postage === 0 && anyMissingPostage;
        // Fee basis comes from the engine (carrier row). Fail-safe: a missing or unknown value, or 'None'
        // beside a non-zero fee, reads Estimated when there is a fee and None when there is not.
        const cep = (carrierRow && carrierRow.engineParts) || EMPTY_PARTS;
        const fb = cep.feeBasis;
        const fbKnown = typeof fb === 'string' && FEE_BASIS_SET.has(fb) && !(fb === 'None' && fee !== 0);
        order.basis.fees = fbKnown ? fb : (fee !== 0 ? 'Estimated' : 'None');
        order.feeRejected = (typeof cep.feeRejected === 'string' && Object.prototype.hasOwnProperty.call(FEE_REJECT_TEXT, cep.feeRejected)) ? cep.feeRejected : '';
        order.taxRefundBasis = (typeof cep.taxRefundBasis === 'string' && TAX_BASIS_SET.has(cep.taxRefundBasis)) ? cep.taxRefundBasis : 'None';
        order.basis.postage = postage !== 0 ? 'Recorded' : (noLabel ? 'Missing' : 'None');
        order.basis.cogs = cogsBases.size === 0 ? 'None' : (cogsBases.size === 1 ? Array.from(cogsBases)[0] : 'Mixed');
        // Order-level postage source (allowlisted key only): the source of the rows that carry postage,
        // 'mixed' when they disagree, 'not_required' for a confirmed no-label order, '' when nothing applies.
        const postSources = new Set();
        lineEntries.forEach(function (e) { if (e.post !== 0) postSources.add(e.postSourceKey); });
        if (postSources.size === 0) order.postageSource = lineEntries.some(function (e) { return e.postSourceKey === 'not_required'; }) ? 'not_required' : '';
        else order.postageSource = postSources.size === 1 ? Array.from(postSources)[0] : 'mixed';

        // Group keys and filter fields (plan feat-profit-forensicz-phase-2-1.md section 6).
        order.carrierType = typeKeyOf(head.transaction_type);
        // Ship-to state: the stored code from the engine's state store (never the rows' province text).
        order.stateKey = storedStateKeyOf(orderId);
        // Lead line: largest revenue, then largest COGS, then lowest line index (rows are already in a fixed order).
        let lead = -1;
        for (let k = 0; k < order.lines.length; k++) {
            const a = order.lines[k];
            if (lead === -1) { lead = k; continue; }
            const b = order.lines[lead];
            if (a.revenueCents > b.revenueCents || (a.revenueCents === b.revenueCents && a.cogsCents > b.cogsCents)) lead = k;
        }
        if (lead !== -1) {
            const ln = order.lines[lead];
            if (ln.recipe !== '') { order.leadKey = ('r:' + ln.recipe).slice(0, GROUP_KEY_MAX); order.leadLabel = capLabel(ln.recipe); }
            else if (ln.sku !== '') { order.leadKey = ('s:' + ln.sku).slice(0, GROUP_KEY_MAX); order.leadLabel = capLabel(ln.sku); }
        }
        const tokens = [];
        order.typeKeys.forEach(function (k) { typeTokensOf(k).forEach(function (t) { if (tokens.indexOf(t) === -1) tokens.push(t); }); });
        order.typeTokens = tokens.sort(cmpPlain);
        order.skuBlob = skus.join('\u0001').toLowerCase();
        order.recipeBlob = recipes.join('\u0001').toLowerCase();
        order.orderLower = String(orderId).toLowerCase();
        order.storedNetCents = storedAll ? storedNet : null;
        order.driftCents = storedAll ? engineNet - storedNet : 0;

        // Flags are pushed in FLAG_KEYS order (the first ledger chips are the most severe).
        if (engineNet < 0) order.flags.push('lost');
        if (residual !== 0) order.flags.push('noreconcile');
        if (types.has('other')) order.flags.push('unknowntype');
        if (noLabel) order.flags.push('nolabel');
        if (storedAll && Math.abs(order.driftCents) > DRIFT_TOLERANCE_CENTS) order.flags.push('drift');
        if (carrierRow !== null && carrierRow.isCostOnlyItem === true && tax !== 0) order.flags.push('taxcostonly');
        if (order.basis.cogs === 'Live fallback' || order.basis.cogs === 'Mixed') order.flags.push('cogsfallback');
        if (order.basis.fees === 'Estimated') order.flags.push('feesest');
        // A real fee or no fee is recorded data; only an estimated fee keeps the order out of "Actual inputs".
        order.actualInputs = order.basis.fees !== 'Estimated' && order.basis.postage !== 'Missing' && order.basis.cogs !== 'Live fallback' && order.basis.cogs !== 'Mixed';

        // Entries, in a fixed order so the journal is identical for any input permutation.
        const push = function (lineIdx, bucket, cents, basis, note) {
            entries.push({ orderIdx: idx, lineIdx: lineIdx, bucket: bucket, cents: cents, basis: basis, note: note });
        };
        lineEntries.forEach(function (e) {
            if (e.ps !== 0) push(e.lineIdx, 'PRODUCT_SALES', e.ps, 'Engine', NOTES.none);
            if (e.disc !== 0) push(e.lineIdx, 'DISCOUNTS', 0 - e.disc, 'Engine', NOTES.none);
        });
        if (ship !== 0) push(-1, 'SHIPPING_COLLECTED', ship, 'Engine', NOTES.carrier);
        if (tax !== 0) push(-1, 'TAX_COLLECTED', tax, 'Engine', NOTES.carrier);
        if (credit !== 0) push(-1, 'EXCHANGE_CREDIT', credit, 'Engine', NOTES.none);
        if (refunds !== 0) push(-1, 'REFUNDS', refunds, 'Refund record', NOTES.none);
        // Labels only: the amounts above are unchanged, so every identity still holds.
        const taxBasis = (concession !== 0 && order.taxRefundBasis !== 'None') ? order.taxRefundBasis : 'Pass-through';
        const taxNote = taxBasis === 'Exact' ? NOTES.taxExact : (taxBasis === 'Estimated' ? NOTES.taxEstimated : NOTES.none);
        if (taxPass !== 0) push(-1, 'TAX_PASSTHROUGH', taxPass, taxBasis, taxNote);
        let feeNote = NOTES.estimate;
        if (order.basis.fees === 'Actual') feeNote = NOTES.actual;
        else if (order.basis.fees === 'Channel report') feeNote = NOTES.report;
        else if (order.feeRejected !== '') feeNote = NOTES.estimate + ' · Stored fee not used (' + FEE_REJECT_TEXT[order.feeRejected] + ')';
        if (fees !== 0) push(-1, 'PROCESSING_FEES', fees, order.basis.fees, feeNote);
        lineEntries.forEach(function (e) {
            if (e.post !== 0) push(e.lineIdx, 'LABEL_POSTAGE', 0 - e.post, 'Recorded', NOTES.recorded + ' · ' + postageSourceText(e.postSourceKey));
        });
        if (noLabel) push(-1, 'LABEL_POSTAGE', 0, 'Missing', NOTES.missing);
        lineEntries.forEach(function (e) {
            if (e.cogs !== 0) push(e.lineIdx, 'COGS', 0 - e.cogs, e.cogsBasis === 'None' ? 'Engine' : e.cogsBasis, e.cogsBasis === 'Snapshot' ? NOTES.snapshot : (e.cogsBasis === 'Live fallback' ? NOTES.fallback : NOTES.none));
        });
        push(-1, 'RESIDUAL', residual, 'Engine', NOTES.residual);

        const typeLabels = order.typeKeys.map(function (k) { return k.toLowerCase(); });
        order.searchBlob = [orderId].concat(skus, recipes, [CHANNEL_LABEL[order.channel]], typeLabels).join('\u0001').toLowerCase();
        return order;
    }

    function summarizeOrders(orders, idxs) {
        const s = {
            orderCount: 0, rowCount: 0, cents: emptyCents(), unitsKept: 0, taxCollectedCents: 0,
            cogsSnapshotCents: 0, cogsFallbackCents: 0, closesCount: 0, closesTotal: 0, actualInputsCount: 0,
            refundOrderCount: 0, feeOrderCount: 0, flagCounts: {}
        };
        // Built from FLAG_KEYS, never a literal: `counts[missingKey]++` would silently become NaN.
        for (let f = 0; f < FLAG_KEYS.length; f++) s.flagCounts[FLAG_KEYS[f]] = 0;
        const n = idxs ? idxs.length : orders.length;
        for (let i = 0; i < n; i++) {
            const o = orders[idxs ? idxs[i] : i];
            s.orderCount++; s.rowCount += o.lineCount;
            for (let k = 0; k < CENT_KEYS.length; k++) s.cents[CENT_KEYS[k]] += o.cents[CENT_KEYS[k]];
            s.unitsKept += o.unitsKept; s.taxCollectedCents += o.taxCollectedCents;
            s.cogsSnapshotCents += o.cogsSnapshotCents; s.cogsFallbackCents += o.cogsFallbackCents;
            if (o.cents.residual === 0) s.closesCount++;
            if (o.actualInputs) s.actualInputsCount++;
            if (o.refundCount) s.refundOrderCount++;
            if (o.basis.fees === 'Estimated') s.feeOrderCount++;
            for (let f = 0; f < o.flags.length; f++) s.flagCounts[o.flags[f]]++;
        }
        s.closesTotal = s.orderCount;
        return s;
    }

    /**
     * Builds the profit journal from engine-processed rows (window.processedSalesDB).
     * @param {Array} processedRows - rows returned by window.runForensicAccounting (with engineParts).
     * @returns {{version:number, orders:Array, entries:Array, summary:Object, orderIndex:Map}}
     */
    function buildProfitJournal(processedRows) {
        const list = Array.isArray(processedRows) ? processedRows : [];
        const groups = new Map(); // Map, not {}: "__proto__" and "constructor" are legal order ids
        for (let i = 0; i < list.length; i++) {
            const r = list[i];
            if (!r) continue;
            const key = String(r.order_id === null || r.order_id === undefined ? '' : r.order_id);
            let g = groups.get(key);
            if (!g) { g = []; groups.set(key, g); }
            g.push(r);
        }
        const ids = Array.from(groups.keys()).sort(cmpPlain);
        const orders = []; const entries = []; const orderIndex = new Map();
        for (let i = 0; i < ids.length; i++) {
            orders.push(buildOrder(ids[i], groups.get(ids[i]), i, entries));
            orderIndex.set(ids[i], i);
        }
        const summary = summarizeOrders(orders, null);
        return { version: 1, orders: orders, entries: entries, summary: summary, orderIndex: orderIndex };
    }

    // ---------------------------------------------------------------------------------
    // Scope, sort, headline math (pure)
    // ---------------------------------------------------------------------------------

    function localDateKey(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
    function rangeFromKey(range, now) {
        const t = now || new Date();
        if (range === 'ytd') return t.getFullYear() * 10000 + 101;
        if (range === 'd90' || range === 'd30') {
            const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() - (range === 'd90' ? 90 : 30));
            return localDateKey(d);
        }
        return 0;
    }
    function normalizeQuery(raw) {
        return String(raw === null || raw === undefined ? '' : raw).toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    /** Plain-text search: every plain token must appear in the order's search blob. */
    function matchesQuery(order, tokens) {
        for (let i = 0; i < tokens.length; i++) if (order.searchBlob.indexOf(tokens[i]) === -1) return false;
        return true;
    }

    // ---- Calendar helpers (integer arithmetic only; Date is never given user text) ----

    function daysInMonth(y, m) {
        if (m === 2) return (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28;
        return (m === 4 || m === 6 || m === 9 || m === 11) ? 30 : 31;
    }
    /** Real calendar date with a year from 2000 to 2100. */
    function isValidDateParts(y, m, d) {
        return Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) &&
            y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
    }
    /** 'YYYY-MM-DD' -> YYYYMMDD integer, or 0 when the text is not a real date in range. */
    function dateKeyFromText(raw) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw === null || raw === undefined ? '' : raw));
        if (!m) return 0;
        const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
        return isValidDateParts(y, mo, d) ? y * 10000 + mo * 100 + d : 0;
    }
    /** A YYYYMMDD integer that is a real date in range. */
    function isValidDateKey(k) {
        return Number.isInteger(k) && isValidDateParts(Math.floor(k / 10000), Math.floor(k / 100) % 100, k % 100);
    }
    function dateKeyText(k) {
        return String(Math.floor(k / 10000)) + '-' + String(Math.floor(k / 100) % 100).padStart(2, '0') + '-' + String(k % 100).padStart(2, '0');
    }
    function isValidCustom(from, to) { return isValidDateKey(from) && isValidDateKey(to) && from <= to; }

    /**
     * Date window as YYYYMMDD integers; `to = 0` is open-ended, `{0, 0}` is all time. Local-time boundaries.
     * qtd = first day of the current calendar quarter; lq = the last full calendar quarter (in Q1 it is Q4
     * of the prior year); custom = the validated `custom.from`/`custom.to` (invalid -> all time).
     */
    function rangeBounds(range, now, custom) {
        const t = now || new Date();
        const y = t.getFullYear(); const m0 = t.getMonth();
        if (range === 'ytd' || range === 'd90' || range === 'd30') return { from: rangeFromKey(range, t), to: 0 };
        if (range === 'qtd') return { from: y * 10000 + (Math.floor(m0 / 3) * 3 + 1) * 100 + 1, to: 0 };
        if (range === 'lq') {
            let q = Math.floor(m0 / 3) - 1; let qy = y;
            if (q < 0) { q = 3; qy = y - 1; }
            const lastMonth = q * 3 + 3;
            return { from: qy * 10000 + (q * 3 + 1) * 100 + 1, to: qy * 10000 + lastMonth * 100 + daysInMonth(qy, lastMonth) };
        }
        if (range === 'custom' && custom && isValidCustom(custom.from, custom.to)) return { from: custom.from, to: custom.to };
        return { from: 0, to: 0 };
    }
    /** Fixed display text for a range (custom shows "YYYY-MM-DD to YYYY-MM-DD" built from validated integers). */
    function rangeText(st) {
        if (st.range === 'custom' && isValidCustom(st.from, st.to)) return dateKeyText(st.from) + ' to ' + dateKeyText(st.to);
        return RANGE_SET.has(st.range) && st.range !== 'custom' ? RANGE_LABEL[st.range] : RANGE_LABEL.all;
    }

    // ---- Period windows for COMPARE PERIODS (Phase 3 Batch 4). YYYYMMDD integers only; Date.UTC gets integer arguments and is
    //      read back with the UTC getters, so a daylight-saving change can never move a day. ----

    /** Calendar-day add or subtract across month, year and leap boundaries. */
    function addDaysToKey(key, n) {
        const d = new Date(Date.UTC(Math.floor(key / 10000), Math.floor(key / 100) % 100 - 1, (key % 100) + n));
        return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    }
    /** Same month and day `years` away; Feb 29 becomes Feb 28 in a year that is not a leap year. */
    function shiftKeyYears(key, years) {
        const y = Math.floor(key / 10000) + years;
        const m = Math.floor(key / 100) % 100;
        return y * 10000 + m * 100 + Math.min(key % 100, daysInMonth(y, m));
    }
    /** Inclusive number of days from `from` to `to`. */
    function spanDays(from, to) {
        const a = Date.UTC(Math.floor(from / 10000), Math.floor(from / 100) % 100 - 1, from % 100);
        const b = Date.UTC(Math.floor(to / 10000), Math.floor(to / 100) % 100 - 1, to % 100);
        return Math.round((b - a) / 86400000) + 1;
    }
    /** First day of the calendar quarter that contains `key`. */
    function quarterStartKey(key) {
        const m = Math.floor(key / 100) % 100;
        return Math.floor(key / 10000) * 10000 + (Math.floor((m - 1) / 3) * 3 + 1) * 100 + 1;
    }

    /**
     * The shown window and the window it is compared with (pure, injected `now`). The current window is the shown range; an
     * open-ended preset ends today. Previous period: YTD -> last year to date; 30 / 90 days and Custom -> the equal-length
     * window ending the day before; This quarter -> the quarter before from its first day for the same number of elapsed days,
     * never past its last day; Last quarter -> the full quarter before it. Same period last year: both bounds one year back
     * (Feb 29 -> Feb 28). Any mode other than 'yoy' is read as 'prev'.
     * @param {string} range - a RANGE_KEYS value.
     * @param {string} mode - 'prev' or 'yoy'.
     * @param {Date} now - injected clock.
     * @param {{from:number, to:number}} [custom] - validated custom bounds (range 'custom' only).
     * @returns {{ok:true, current:{from:number, to:number}, compared:{from:number, to:number}}|{ok:false, reason:('alltime'|'outside')}}
     */
    function periodWindows(range, mode, now, custom) {
        if (!RANGE_SET.has(range) || range === 'all') return { ok: false, reason: 'alltime' };
        const cust = custom || {};
        if (range === 'custom' && !isValidCustom(cust.from, cust.to)) return { ok: false, reason: 'alltime' };
        const t = now || new Date();
        const b = rangeBounds(range, t, cust);
        if (b.from === 0) return { ok: false, reason: 'alltime' };
        const cur = { from: b.from, to: b.to > 0 ? b.to : localDateKey(t) };
        let cmp;
        if (mode === 'yoy' || range === 'ytd') {
            cmp = { from: shiftKeyYears(cur.from, -1), to: shiftKeyYears(cur.to, -1) };
        } else if (range === 'qtd' || range === 'lq') {
            const prevEnd = addDaysToKey(cur.from, -1);
            const prevStart = quarterStartKey(prevEnd);
            const end = range === 'qtd' ? Math.min(addDaysToKey(prevStart, spanDays(cur.from, cur.to) - 1), prevEnd) : prevEnd;
            cmp = { from: prevStart, to: end };
        } else {
            const end = addDaysToKey(cur.from, -1);
            cmp = { from: addDaysToKey(end, 1 - spanDays(cur.from, cur.to)), to: end };
        }
        if (!isValidCustom(cmp.from, cmp.to)) return { ok: false, reason: 'outside' };
        return { ok: true, current: cur, compared: cmp };
    }

    // ---- Search filter grammar (plan section 5). Static patterns only; user text only meets indexOf / Map.get / Set.has. ----

    const OPERATOR_MAP = new Map([
        ['net', 'net'], ['gross', 'gross'], ['charges', 'charges'], ['residual', 'residual'],
        ['fees', 'fees'], ['postage', 'postage'], ['cogs', 'cogs'], ['refunds', 'refunds'], ['tax', 'tax'],
        ['units', 'units'], ['type', 'type'], ['ch', 'ch'], ['channel', 'ch'], ['state', 'state'], ['flag', 'flag'],
        ['month', 'month'], ['quarter', 'quarter'], ['q', 'quarter'], ['date', 'date'], ['sku', 'sku'], ['recipe', 'recipe'], ['order', 'order']
    ]);
    /** canonical money filter -> [order.cents field, absolute value?] */
    const MONEY_FIELD = new Map([
        ['net', ['net', false]], ['gross', ['gross', false]], ['charges', ['charges', false]], ['residual', ['residual', false]],
        ['fees', ['fees', true]], ['postage', ['postage', true]], ['cogs', ['cogs', true]], ['refunds', ['refunds', true]], ['tax', ['taxPassthrough', true]]
    ]);
    const TEXT_FIELD = new Map([['sku', 'skuBlob'], ['recipe', 'recipeBlob'], ['order', 'orderLower']]);
    const CHANNEL_VALUE = new Map([['web', 'web'], ['shopify', 'web'], ['ebay', 'ebay'], ['etsy', 'etsy'], ['tiktok', 'tiktok'], ['manual', 'manual'], ['draft', 'draft'], ['other', 'other']]);
    const QUERY_REASON = Object.freeze({
        unknown_filter: 'not a known filter',
        need_value: 'needs a value after the colon (no spaces, for example net:>5)',
        bad_money: 'use a dollar amount such as 5 or 12.50 (at most 2 decimals)',
        bad_cost_sign: 'cost filters take positive amounts',
        bad_range: 'the first value must not be above the second',
        bad_units: 'use a whole number',
        bad_date: 'use a real date such as 2026-03-31',
        bad_month: 'use a month such as 2026-03',
        bad_quarter: 'use a quarter such as 2026q2',
        bad_type: 'not a known order type (see the cheat sheet)',
        bad_channel: 'use web, ebay, etsy, tiktok, manual, draft or other',
        bad_state: 'use a US state name or 2-letter code',
        bad_flag: 'not a known Red Flag key',
        bad_text: 'use 1 to 40 characters',
        negation: 'excluding with a minus is not supported yet',
        too_many: 'too many filters (8 is the limit)',
        state_not_loaded: 'ship-to states are not loaded yet'
    });
    const MAX_CLAUSES = 8;
    const TEXT_VALUE_MAX = 40;

    /** Strict money: '10.5' -> 1050, '-0' -> 0. Returns null unless the static pattern matches. Bounded to +-1e9 cents. */
    function moneyCents(s) {
        if (!/^-?\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
        const neg = s.charAt(0) === '-';
        const body = neg ? s.slice(1) : s;
        const dot = body.indexOf('.');
        const whole = dot === -1 ? body : body.slice(0, dot);
        const frac = dot === -1 ? '' : body.slice(dot + 1);
        const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
        return neg ? 0 - cents : cents;
    }
    function unitsValue(s) {
        if (!/^\d{1,6}$/.test(s)) return null;
        const n = Number(s);
        return n <= 100000 ? n : null;
    }
    function monthValue(s) {
        const m = /^(\d{4})-(\d{2})$/.exec(s);
        if (!m) return null;
        const y = Number(m[1]); const mo = Number(m[2]);
        return (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12) ? y * 100 + mo : null;
    }
    function dateValue(s) { const k = dateKeyFromText(s); return k === 0 ? null : k; }

    /**
     * Shared comparator/range grammar: `a..b`, or [< <= > >= =] then one value. `conv` returns an integer
     * or null. Strict comparators become inclusive integer bounds. Returns {lo, hi} or {err}.
     */
    function parseBounds(v, conv, badKey, opts) {
        const o = opts || {};
        const dd = v.indexOf('..');
        if (dd !== -1) {
            if (o.noRange) return { err: badKey };
            const a = v.slice(0, dd); const b = v.slice(dd + 2);
            if (a === '' || b === '') return { err: badKey };
            if (o.cost && (a.charAt(0) === '-' || b.charAt(0) === '-')) return { err: 'bad_cost_sign' };
            const lo = conv(a); const hi = conv(b);
            if (lo === null || hi === null) return { err: badKey };
            if (lo > hi) return { err: 'bad_range' };
            return { lo: lo, hi: hi };
        }
        let op = '=';
        let rest = v;
        if (v.indexOf('<=') === 0 || v.indexOf('>=') === 0) { op = v.slice(0, 2); rest = v.slice(2); }
        else if (v.charAt(0) === '<' || v.charAt(0) === '>' || v.charAt(0) === '=') { op = v.charAt(0); rest = v.slice(1); }
        if (rest === '') return { err: 'need_value' };
        if (o.noCompare && op !== '=') return { err: badKey };
        if (o.cost && rest.charAt(0) === '-') return { err: 'bad_cost_sign' };
        const x = conv(rest);
        if (x === null) return { err: badKey };
        if (op === '<') return { lo: -Infinity, hi: x - 1 };
        if (op === '<=') return { lo: -Infinity, hi: x };
        if (op === '>') return { lo: x + 1, hi: Infinity };
        if (op === '>=') return { lo: x, hi: Infinity };
        return { lo: x, hi: x };
    }

    /** One clause from a known filter name and its value: {clause} or {err}. */
    function parseClause(name, v) {
        if (v === '') return { err: 'need_value' };
        if (MONEY_FIELD.has(name)) {
            const mf = MONEY_FIELD.get(name);
            const b = parseBounds(v, function (s) { return moneyCents(s); }, 'bad_money', { cost: mf[1] });
            return b.err ? b : { clause: { kind: 'money', field: mf[0], abs: mf[1], lo: b.lo, hi: b.hi } };
        }
        if (name === 'units') {
            const b = parseBounds(v, unitsValue, 'bad_units');
            return b.err ? b : { clause: { kind: 'units', lo: b.lo, hi: b.hi } };
        }
        if (name === 'date') {
            const b = parseBounds(v, dateValue, 'bad_date');
            return b.err ? b : { clause: { kind: 'date', lo: b.lo, hi: b.hi } };
        }
        if (name === 'month') {
            const b = parseBounds(v, monthValue, 'bad_month', { noCompare: true });
            return b.err ? b : { clause: { kind: 'month', lo: b.lo, hi: b.hi } };
        }
        if (name === 'quarter') {
            const m = /^(\d{4})-?q([1-4])$/.exec(v);
            if (!m || Number(m[1]) < 2000 || Number(m[1]) > 2100) return { err: 'bad_quarter' };
            const y = Number(m[1]); const qn = Number(m[2]);
            return { clause: { kind: 'date', lo: y * 10000 + (qn * 3 - 2) * 100 + 1, hi: y * 10000 + (qn * 3) * 100 + daysInMonth(y, qn * 3) } };
        }
        if (name === 'type') return TYPE_VALUE_SET.has(v) ? { clause: { kind: 'type', value: v } } : { err: 'bad_type' };
        if (name === 'ch') return CHANNEL_VALUE.has(v) ? { clause: { kind: 'ch', value: CHANNEL_VALUE.get(v) } } : { err: 'bad_channel' };
        if (name === 'state') {
            // `unknown` (and the older alias `other`) selects orders with no stored ship-to state.
            if (v === 'other' || v === STATE_UNKNOWN) return { clause: { kind: 'state', value: STATE_UNKNOWN } };
            const code = stateCodeFromText(v);
            return code === null ? { err: 'bad_state' } : { clause: { kind: 'state', value: code } };
        }
        if (name === 'flag') return FLAG_SET.has(v) ? { clause: { kind: 'flag', value: v } } : { err: 'bad_flag' };
        if (TEXT_FIELD.has(name)) {
            if (v.length > TEXT_VALUE_MAX) return { err: 'bad_text' };
            return { clause: { kind: 'text', field: TEXT_FIELD.get(name), value: v } };
        }
        return { err: 'unknown_filter' };
    }

    let parseMemoQ = null;
    let parseMemo = null;
    /**
     * Splits a normalized query into plain words, filter clauses and pieces that are NOT applied.
     * Never throws. `overflow` counts clause pieces past the 8-clause limit that are folded into one
     * `too_many` entry. `clauseText[i]` is the typed piece that produced `clauses[i]` (used to name a clause that is
     * not applied, see effectiveQuery). Memoized on the last query string.
     * @returns {{plain:string[], clauses:Object[], clauseText:string[], invalid:{text:string, reasonKey:string}[], overflow:number}}
     */
    function parseQuery(q) {
        const query = typeof q === 'string' ? q : '';
        if (parseMemo !== null && parseMemoQ === query) return parseMemo;
        let out;
        try {
            out = { plain: [], clauses: [], clauseText: [], invalid: [], overflow: 0 };
            const tokens = query ? query.split(' ') : [];
            let tooMany = null;
            for (let i = 0; i < tokens.length; i++) {
                const tok = tokens[i];
                if (tok === '') continue;
                const colon = tok.indexOf(':');
                if (colon <= 0) { out.plain.push(tok); continue; }
                const key = tok.slice(0, colon);
                const value = tok.slice(colon + 1);
                if (OPERATOR_MAP.has(key)) {
                    const r = parseClause(OPERATOR_MAP.get(key), value);
                    if (r.err) { out.invalid.push({ text: tok, reasonKey: r.err }); continue; }
                    if (out.clauses.length >= MAX_CLAUSES) {
                        if (tooMany === null) { tooMany = { text: tok, reasonKey: 'too_many' }; out.invalid.push(tooMany); } else out.overflow++;
                        continue;
                    }
                    out.clauses.push(r.clause);
                    out.clauseText.push(tok);
                } else if (/^[a-z]{1,12}$/.test(key)) {
                    out.invalid.push({ text: tok, reasonKey: 'unknown_filter' });
                } else if ((key.charAt(0) === '-' || key.charAt(0) === '!') && /^[a-z]{1,12}$/.test(key.slice(1))) {
                    out.invalid.push({ text: tok, reasonKey: 'negation' });
                } else {
                    out.plain.push(tok);
                }
            }
        } catch (_e) {
            out = { plain: query ? query.split(' ').filter(function (t) { return t !== ''; }) : [], clauses: [], clauseText: [], invalid: [{ text: query.slice(0, 80), reasonKey: 'unknown_filter' }], overflow: 0 };
        }
        parseMemoQ = query;
        parseMemo = out;
        return out;
    }

    function matchClause(o, c) {
        switch (c.kind) {
            case 'money': {
                const raw = o.cents[c.field];
                const v = c.abs ? Math.abs(raw) : raw;
                return v >= c.lo && v <= c.hi;
            }
            case 'units': return o.unitsKept >= c.lo && o.unitsKept <= c.hi;
            case 'date': return o.dateKey > 0 && o.dateKey >= c.lo && o.dateKey <= c.hi;
            case 'month': {
                if (o.dateKey === 0) return false;
                const mk = Math.floor(o.dateKey / 100);
                return mk >= c.lo && mk <= c.hi;
            }
            case 'type': return o.typeTokens.indexOf(c.value) !== -1;
            case 'ch': return o.channel === c.value;
            case 'state': return o.stateKey === c.value;
            case 'flag': return o.flags.indexOf(c.value) !== -1;
            case 'text': return String(o[c.field] || '').indexOf(c.value) !== -1;
            default: return false;
        }
    }
    /** Plain words (AND substring, as in Phase 1) plus every applied clause (AND). */
    function matchOrder(o, parsed) {
        if (!parsed) return true;
        if (parsed.plain.length && !matchesQuery(o, parsed.plain)) return false;
        for (let i = 0; i < parsed.clauses.length; i++) if (!matchClause(o, parsed.clauses[i])) return false;
        return true;
    }

    /**
     * Orders in range + search, before the Red Flag filter. Returns an array of order indexes.
     * The 4-argument form keeps working; `opts = { custom: {from, to}, parsed }` is optional.
     */
    function filterPre(orders, range, query, now, opts) {
        const o5 = opts || {};
        const b = rangeBounds(range, now, o5.custom);
        const parsed = o5.parsed || parseQuery(query || '');
        const bounded = b.from > 0 || b.to > 0;
        const noQuery = parsed.clauses.length === 0 && parsed.plain.length === 0;
        const out = [];
        for (let i = 0; i < orders.length; i++) {
            const o = orders[i];
            if (bounded && o.dateKey === 0) continue;
            if (b.from > 0 && o.dateKey < b.from) continue;
            if (b.to > 0 && o.dateKey > b.to) continue;
            if (!noQuery && !matchOrder(o, parsed)) continue;
            out.push(i);
        }
        return out;
    }
    function filterFlag(orders, idxs, flag) {
        if (!flag) return idxs;
        const out = [];
        for (let i = 0; i < idxs.length; i++) if (orders[idxs[i]].flags.indexOf(flag) !== -1) out.push(idxs[i]);
        return out;
    }

    // ---- Group-by (plan section 6) ----

    /** Group key of one order for an allowlisted dimension ('' = undated / unmapped). */
    function keyOf(o, dim) {
        switch (dim) {
            case 'month': return o.month;
            case 'product': return o.leadKey;
            case 'channel': return o.channel;
            case 'type': return o.carrierType;
            case 'state': return o.stateKey;
            default: return '';
        }
    }
    /** Fixed or capped display label for a group key (always rendered with textContent). */
    function groupLabel(dim, key) {
        if (dim === 'month') return key || 'Undated';
        if (dim === 'product') return key ? capLabel(key.slice(2)) : 'Unmapped';
        if (dim === 'channel') return Object.prototype.hasOwnProperty.call(CHANNEL_LABEL, key) ? CHANNEL_LABEL[key] : CHANNEL_LABEL.other;
        if (dim === 'type') return key === 'other' ? 'Other type' : (TYPE_ALLOWLIST.has(key) ? key : 'Other type');
        if (dim === 'state') return stateLabel(key);
        return '';
    }

    /**
     * Ranked raw groups over `idxs` for one dimension: [{key, idxs, gross}] in pivot row order. Month rows
     * are newest first (undated last); the others are gross high to low, ties by key. [] for an invalid or
     * 'none' dimension. Shared by groupOrders (rows + fold) and reresolveDrill (is the drill still shown).
     */
    function rankGroups(orders, idxs, dim) {
        if (!GROUP_SET.has(dim) || dim === 'none') return [];
        const list = idxs || orders.map(function (_o, i) { return i; });
        const map = new Map();
        for (let i = 0; i < list.length; i++) {
            const o = orders[list[i]];
            const k = keyOf(o, dim);
            let g = map.get(k);
            if (!g) { g = { key: k, idxs: [], gross: 0 }; map.set(k, g); }
            g.idxs.push(list[i]);
            g.gross += o.cents.gross;
        }
        const all = Array.from(map.values());
        if (dim === 'month') {
            all.sort(function (a, b) {
                if (a.key === b.key) return 0;
                if (a.key === '') return 1;
                if (b.key === '') return -1;
                return cmpPlain(b.key, a.key);
            });
        } else {
            all.sort(function (a, b) { return (b.gross - a.gross) || cmpPlain(a.key, b.key); });
        }
        return all;
    }

    /**
     * Pivot groups over `idxs` for one dimension: [{key, label, idxs, sums, fold}]. Every order lands in
     * exactly one group, in rankGroups order. Past PIVOT_MAX_GROUPS the rest fold into one non-drillable
     * "All other" row so the table still totals to the scope. summarizeOrders runs only for the shown
     * groups and the fold.
     */
    function groupOrders(orders, idxs, dim) {
        if (!GROUP_SET.has(dim) || dim === 'none') return [];
        const all = rankGroups(orders, idxs, dim);
        const shown = all.slice(0, PIVOT_MAX_GROUPS);
        const out = shown.map(function (g) {
            return { key: g.key, label: groupLabel(dim, g.key), idxs: g.idxs, sums: summarizeOrders(orders, g.idxs), fold: false };
        });
        if (all.length > PIVOT_MAX_GROUPS) {
            const rest = all.slice(PIVOT_MAX_GROUPS);
            const foldIdxs = [];
            rest.forEach(function (g) { for (let i = 0; i < g.idxs.length; i++) foldIdxs.push(g.idxs[i]); });
            out.push({ key: null, label: 'All other (' + rest.length + ' groups)', idxs: foldIdxs, sums: summarizeOrders(orders, foldIdxs), fold: true });
        }
        return out;
    }

    /** True when `gsel` is a drill that applies to dimension `dim`. */
    function drillActive(dim, gsel) {
        return !!gsel && GROUP_SET.has(dim) && dim !== 'none' && gsel.dim === dim && typeof gsel.key === 'string';
    }

    /**
     * The one scope owner (dialog and tests run this same code). spec = {range, from, to, parsed|q, flag, dim, gsel}.
     *  base        = range AND search filters
     *  groupSource = base AND flag             (what the pivot groups; the drill is not applied)
     *  scoped      = base AND drill            (Red Flagz counts and subtotals)
     *  scope       = base AND flag AND drill   (walk, tiles, headline, ledger, totals row, CSV, print)
     */
    function resolveScope(orders, spec, now) {
        const s = spec || {};
        const parsed = s.parsed || parseQuery(typeof s.q === 'string' ? s.q : '');
        const base = filterPre(orders, s.range, null, now, { custom: { from: s.from, to: s.to }, parsed: parsed });
        const flag = FLAG_SET.has(s.flag) ? s.flag : null;
        const drill = drillActive(s.dim, s.gsel);
        const groupSource = filterFlag(orders, base, flag);
        let scoped = base;
        let scope = groupSource;
        if (drill) {
            const dim = s.dim; const key = s.gsel.key;
            scoped = base.filter(function (i) { return keyOf(orders[i], dim) === key; });
            scope = groupSource.filter(function (i) { return keyOf(orders[i], dim) === key; });
        }
        return { base: base, groupSource: groupSource, scoped: scoped, scope: scope, drill: drill, parsed: parsed };
    }

    const SORT_COST_COLS = new Set(['refunds', 'tax', 'fees', 'postage', 'cogs']);
    function defaultDir(key) {
        if (key === 'order' || key === 'channel') return 'asc';
        if (SORT_COST_COLS.has(key)) return 'asc'; // costs are signed negative: ascending = largest cost first
        return 'desc';
    }
    function sortValue(o, key) {
        switch (key) {
            case 'date': return o.dateKey;
            case 'units': return o.unitsKept;
            case 'flags': return o.flags.length;
            case 'tax': return o.cents.taxPassthrough;
            default: return o.cents[key];
        }
    }
    function sortScope(orders, idxs, sort, collator) {
        const dir = sort.dir === 'asc' ? 1 : -1;
        const key = SORT_SET.has(sort.key) ? sort.key : 'net';
        const text = key === 'order' || key === 'channel';
        const copy = idxs.slice();
        copy.sort(function (a, b) {
            const oa = orders[a]; const ob = orders[b];
            let c;
            if (text) {
                c = key === 'order' ? collator.compare(oa.orderId, ob.orderId) : collator.compare(CHANNEL_LABEL[oa.channel], CHANNEL_LABEL[ob.channel]);
            } else {
                c = sortValue(oa, key) - sortValue(ob, key);
            }
            c = c * dir;
            if (c !== 0) return c;
            c = ob.dateKey - oa.dateKey;
            return c !== 0 ? c : a - b;
        });
        return copy;
    }

    /** "Per $100 customers paid" with largest-remainder rounding so the parts add to exactly $100.00. */
    function headlineParts(c, unitsKept) {
        const parts = [
            { key: 'tax', label: 'sales tax', v: -c.taxPassthrough },
            { key: 'fees', label: 'fees', v: -c.fees },
            { key: 'postage', label: 'postage', v: -c.postage },
            { key: 'cogs', label: 'parts', v: -c.cogs },
            { key: 'kept', label: 'kept', v: c.net }
        ];
        const base = parts.reduce(function (s, p) { return s + p.v; }, 0);
        if (base <= 0) return null;
        const rows = parts.map(function (p) { const exact = (p.v / base) * 10000; return { key: p.key, label: p.label, exact: exact, cents: Math.floor(exact) }; });
        let left = 10000 - rows.reduce(function (s, r) { return s + r.cents; }, 0);
        rows.slice().sort(function (a, b) { return (b.exact - b.cents) - (a.exact - a.cents); }).forEach(function (r) { if (left > 0) { r.cents++; left--; } });
        return { rows: rows, base: base, unitsKept: unitsKept };
    }

    // ---------------------------------------------------------------------------------
    // CSV builder (kept behind PF_EXPORT_ENABLED; unit-tested)
    // ---------------------------------------------------------------------------------

    const CSV_HEADER = Object.freeze(['order_id', 'date', 'channel', 'types', 'units_kept', 'charges', 'refunds', 'tax_passthrough', 'gross_ex_tax', 'fees', 'fee_basis', 'postage', 'postage_basis', 'cogs', 'cogs_basis', 'net', 'residual', 'flags', 'postage_source']);
    /** Finite numbers stay numeric, numeric strings pass, formula prefixes get a leading quote. */
    function csvCell(v) {
        if (typeof v === 'number') return isFinite(v) ? v.toFixed(2) : '';
        if (v === null || v === undefined) return '';
        const s = String(v);
        if (/^-?\d+(\.\d+)?$/.test(s)) return s;
        const guarded = /^\s*[=+\-@\t\r＝＋－＠]/.test(s) ? "'" + s : s;
        return '"' + guarded.replace(/"/g, '""') + '"';
    }
    function buildCsv(journal, idxs) {
        const orders = journal.orders;
        const lines = [CSV_HEADER.map(csvCell).join(',')];
        const n = idxs ? idxs.length : orders.length;
        for (let i = 0; i < n; i++) {
            const o = orders[idxs ? idxs[i] : i];
            const money = function (c) { return c / 100; };
            lines.push([
                o.orderId, o.date, CHANNEL_LABEL[o.channel], o.typeKeys.join(' | '), String(o.unitsKept),
                money(o.cents.charges), money(o.cents.refunds), money(o.cents.taxPassthrough), money(o.cents.gross),
                money(o.cents.fees), o.basis.fees, money(o.cents.postage), o.basis.postage,
                money(o.cents.cogs), o.basis.cogs, money(o.cents.net), money(o.cents.residual), o.flags.join(' | '),
                o.postageSource // allowlisted key from postageSourceKey(), never the raw database string
            ].map(csvCell).join(','));
        }
        return lines.join('\r\n');
    }
    /** Fixed-form file name; `filtered` adds the fixed '-filtered' suffix (L-1). No user text ever enters it. */
    function csvFileName(now, filtered) {
        const d = now || new Date();
        const name = 'profit-forensicz-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + (filtered === true ? '-filtered' : '') + '.csv';
        return name.replace(/[^A-Za-z0-9._-]/g, '');
    }

    // ---------------------------------------------------------------------------------
    // Memoized accessor (WeakMap keyed on the processedSalesDB array) + idle pre-build
    // ---------------------------------------------------------------------------------

    const journalMemo = new WeakMap();
    let lastBuildMs = 0;

    function log(msg, isError) {
        try { if (typeof window.sysLog === 'function') window.sysLog('[PROFIT FORENSICZ] ' + msg, !!isError, null, true); } catch (_e) { /* logging is best effort */ }
    }

    /** journal -> ship-to state version it was built with (kept beside the journal, never a key on it). */
    const journalStateVersion = new WeakMap();

    /** Version of the engine's ship-to state store (content or status change); 0 when the engine is absent. */
    function shipStateVersion() {
        if (typeof window.getSalesOrderShipStateVersion !== 'function') return 0;
        try {
            const v = window.getSalesOrderShipStateVersion();
            return typeof v === 'number' ? v : 0;
        } catch (_e) { return 0; }
    }

    /** True when the memo holds a journal for these rows built with the current ship-to state version. */
    function isJournalFresh(rows) {
        const j = journalMemo.get(rows);
        return !!j && journalStateVersion.get(j) === shipStateVersion();
    }

    /**
     * Returns the memoized journal for the current window.processedSalesDB, or null before the engine has run.
     * Rebuilt when the rows change or the ship-to state version moved (a state load after the first build).
     */
    function getJournal() {
        const rows = window.processedSalesDB;
        if (!Array.isArray(rows)) return null;
        const version = shipStateVersion();
        let j = journalMemo.get(rows);
        if (!j || journalStateVersion.get(j) !== version) {
            const t0 = Date.now();
            j = buildProfitJournal(rows);
            lastBuildMs = Date.now() - t0;
            journalMemo.set(rows, j);
            journalStateVersion.set(j, version);
            log('journal built: ' + rows.length + ' rows, ' + j.orders.length + ' orders, ' + lastBuildMs + ' ms');
        }
        return j;
    }

    // ---------------------------------------------------------------------------------
    // Label-cost aging (recurrence guard, plan feat-label-cost-source-2.md section 6).
    // Derived from the memoized journal only: no query, no column. The date shown is the ORDER date of
    // the newest order with a label cost, not the day the cost was entered (nothing stores that day).
    // It ignores the dialog's filters on purpose: the guard is about the system, not the current view.
    // ---------------------------------------------------------------------------------

    const agingMemo = new WeakMap();
    const AGING_CLEAR = Object.freeze({ state: 'clear', lastDate: '', missingSince: 0, missingTotal: 0 });

    /**
     * @returns {{state: 'clear'|'never'|'lapsed'|'gaps', lastDate: string, missingSince: number, missingTotal: number}}
     * lastDate is the YYYY-MM-DD order date of the newest order whose postage is Recorded ('' if none);
     * missingTotal counts every `nolabel` order; missingSince those dated strictly after lastDate.
     */
    function labelCostAging(j) {
        if (!j || !Array.isArray(j.orders)) return AGING_CLEAR;
        const hit = agingMemo.get(j);
        if (hit) return hit;
        let lastKey = 0; let lastDate = '';
        const missingKeys = [];
        j.orders.forEach(function (o) {
            if (o.basis && o.basis.postage === 'Recorded' && o.dateKey > lastKey) { lastKey = o.dateKey; lastDate = o.date; }
            if (Array.isArray(o.flags) && o.flags.indexOf('nolabel') !== -1) missingKeys.push(o.dateKey);
        });
        const missingTotal = missingKeys.length;
        const missingSince = missingKeys.filter(function (k) { return k > lastKey; }).length;
        let state = 'gaps';
        if (missingTotal === 0) state = 'clear';
        else if (lastKey === 0) state = 'never';
        else if (missingSince > 0) state = 'lapsed';
        const out = Object.freeze({ state: state, lastDate: lastDate, missingSince: missingSince, missingTotal: missingTotal });
        agingMemo.set(j, out);
        return out;
    }

    const NOLABEL_SENTENCE = 'Postage is missing, so net is overstated';

    /** Red Flagz `nolabel` subtext: the original sentence plus the aging sentence (fixed templates). */
    function nolabelSubtext(aging) {
        if (!aging) return NOLABEL_SENTENCE;
        if (aging.state === 'never') return NOLABEL_SENTENCE + '. No order has a label cost on file yet.';
        if (aging.state === 'lapsed') {
            return NOLABEL_SENTENCE + '. Newest order with a label cost: ' + aging.lastDate + '. ' + aging.missingSince +
                (aging.missingSince === 1 ? ' shipped order since has none.' : ' shipped orders since have none.');
        }
        if (aging.state === 'gaps') return NOLABEL_SENTENCE + '. Newest order with a label cost: ' + aging.lastDate + '.';
        return NOLABEL_SENTENCE;
    }

    const LABEL_CHECK_ERROR_TITLE = 'The label-cost check could not run. Open PROFIT FORENSICZ for details.';

    /**
     * STATZ hub passive line (#statStatzLabelRow / #statStatzLabelNote). Hidden while loading and while
     * nothing has lapsed; shown for 'lapsed' / 'never'; shows "Check unavailable" when the build failed.
     * textContent and a fixed-template title only. Null-safe when the elements are absent.
     */
    function paintLabelCostAging(j, errorMessage) {
        const row = window.document.getElementById('statStatzLabelRow');
        const note = window.document.getElementById('statStatzLabelNote');
        if (!row || !note) return;
        if (errorMessage) {
            note.textContent = 'Check unavailable';
            row.setAttribute('title', LABEL_CHECK_ERROR_TITLE);
            row.style.display = '';
            return;
        }
        const a = labelCostAging(j);
        if (a.state === 'lapsed') {
            note.textContent = a.missingSince + ' missing since ' + a.lastDate;
            row.setAttribute('title', 'Newest order with a label cost: ' + a.lastDate + ' (order date, not the day the cost was entered). ' +
                a.missingSince + (a.missingSince === 1 ? ' shipped order since has none.' : ' shipped orders since have none.'));
        } else if (a.state === 'never') {
            note.textContent = 'None on file';
            row.setAttribute('title', 'No order has a label cost on file yet. ' + a.missingTotal +
                (a.missingTotal === 1 ? ' shipped order has none.' : ' shipped orders have none.'));
        } else {
            row.style.display = 'none';
            row.removeAttribute('title');
            return;
        }
        row.style.display = '';
    }

    let idleHandle = null;
    let idleIsTimeout = false;
    function scheduleIdleBuild() {
        cancelIdleBuild();
        const run = function () {
            idleHandle = null;
            try {
                paintLabelCostAging(getJournal(), '');
            } catch (e) {
                log('idle build failed: ' + (e && e.message), true);
                try { paintLabelCostAging(null, (e && e.message) || 'unknown error'); } catch (_e) { /* painter is best effort */ }
            }
        };
        if (typeof window.requestIdleCallback === 'function') {
            idleIsTimeout = false;
            idleHandle = window.requestIdleCallback(run, { timeout: 2000 });
        } else {
            idleIsTimeout = true;
            idleHandle = window.setTimeout(run, 200);
        }
    }
    function cancelIdleBuild() {
        if (idleHandle === null) return;
        if (idleIsTimeout) window.clearTimeout(idleHandle);
        else if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleHandle);
        idleHandle = null;
    }

    // ---------------------------------------------------------------------------------
    // Persistence (allowlist-validated, try/catch)
    // ---------------------------------------------------------------------------------

    function defaultPrefs() { return { v: 1, lens: 'net', sort: { key: 'net', dir: 'asc' } }; }
    function loadPrefs() {
        const out = defaultPrefs();
        try {
            const raw = window.localStorage.getItem(PREF_KEY);
            if (!raw) return out;
            const p = JSON.parse(raw);
            if (!p || p.v !== 1) return out;
            if (LENS_SET.has(p.lens)) out.lens = p.lens;
            if (p.sort && SORT_SET.has(p.sort.key) && (p.sort.dir === 'asc' || p.sort.dir === 'desc')) out.sort = { key: p.sort.key, dir: p.sort.dir };
        } catch (_e) { /* storage unavailable or corrupt: defaults */ }
        return out;
    }
    function savePrefs(lens, sort) {
        try { window.localStorage.setItem(PREF_KEY, JSON.stringify({ v: 1, lens: lens, sort: { key: sort.key, dir: sort.dir } })); } catch (_e) { /* storage unavailable */ }
    }

    // ---- SAVED VIEWS storage and pure helpers (Phase 3 Batch 5). Stored data is untrusted: every entry is rebuilt field by
    //      field from allow-listed keys and the live frozen sets; nothing is merged, spread or copied wholesale. ----

    /** Every fixed sentence of the SAVED VIEWS panel (a view name is only ever placed between the quote pieces, as text). */
    const VIEW_TEXT = Object.freeze({
        empty: 'No saved views yet.',
        error: 'Saved views are not available in this browser (storage is blocked). Every other control still works.',
        noName: 'Type a name for the view first.',
        full: 'You can keep up to 20 saved views. Delete one first, or save under an existing name to replace it.',
        writeFail: 'This browser could not store the view (storage is full or blocked). Nothing was saved.',
        deleteFail: 'This browser could not update the saved views (storage is full or blocked). Nothing was deleted.',
        wait: 'Wait for the profit journal to finish loading, then try again.',
        drill: 'A drill-in row is not part of a saved view.',
        savedLead: 'Saved "',
        savedEnd: '".',
        savedReplaced: '" (replaced the view with that name).',
        appliedLead: 'Applied saved view "',
        deletedLead: 'Deleted "',
        quoteEnd: '".',
        applyLabel: 'Apply saved view ',
        deleteLabel: 'Delete saved view '
    });
    /** Raw characters read from a stored or typed name before cleaning (bounds the work on a tampered blob). */
    const VIEW_NAME_RAW_MAX = 400;

    /**
     * True for a code point that must never appear in a view name: C0 and C1 control characters, zero-width characters,
     * text-direction marks and overrides, and a lone surrogate half.
     * @param {number} cp - code point.
     * @returns {boolean}
     */
    function isHiddenNameChar(cp) {
        return cp <= 0x1F || (cp >= 0x7F && cp <= 0x9F) || (cp >= 0x200B && cp <= 0x200F) || (cp >= 0x202A && cp <= 0x202E) ||
            (cp >= 0x2060 && cp <= 0x206F) || cp === 0xFEFF || cp === 0x061C || cp === 0x180E || (cp >= 0xD800 && cp <= 0xDFFF);
    }

    /**
     * Cleans a view name: tabs, line breaks and the line / paragraph separators become spaces; every other control,
     * zero-width and text-direction character is removed; whitespace is collapsed and trimmed; the result is cut to
     * VIEW_NAME_MAX code points (an emoji is never split). A non-string gives ''.
     * @param {*} raw - typed or stored name.
     * @returns {string}
     */
    function cleanViewName(raw) {
        if (typeof raw !== 'string') return '';
        const spaced = raw.slice(0, VIEW_NAME_RAW_MAX).replace(/[\t\n\v\f\r\u2028\u2029]/g, ' ');
        const kept = Array.from(spaced).filter(function (ch) { return !isHiddenNameChar(ch.codePointAt(0)); }).join('');
        const flat = kept.replace(/\s+/g, ' ').trim();
        return Array.from(flat).slice(0, VIEW_NAME_MAX).join('').trim();
    }

    /**
     * Plain object check for untrusted parsed data (arrays, class instances and primitives are rejected).
     * @param {*} x
     * @returns {boolean}
     */
    function isPlainRecord(x) {
        if (x === null || typeof x !== 'object' || Array.isArray(x)) return false;
        const proto = Object.getPrototypeOf(x);
        return proto === Object.prototype || proto === null;
    }

    /**
     * Validates one saved view and builds a fresh object with exactly the keys name, range, from, to, q, flag, focus,
     * group, lens, sort (in that order). Bad enums fall back (lens net, range all, group none, flag and focus null, sort to
     * the lens default); custom dates are kept only when isValidCustom passes; the search goes through normalizeQuery;
     * focus is kept only when the sort column is that focus's column. Never throws.
     * @param {*} raw - stored entry or a capture.
     * @returns {?{name:string, range:string, from:number, to:number, q:string, flag:?string, focus:?string, group:string, lens:string, sort:{key:string, dir:string}}}
     *   null when raw is not a plain object or its name is empty after cleaning.
     */
    function sanitizeView(raw) {
        try {
            if (!isPlainRecord(raw)) return null;
            const name = cleanViewName(raw.name);
            if (!name) return null;
            const lens = typeof raw.lens === 'string' && LENS_SET.has(raw.lens) ? raw.lens : 'net';
            let range = typeof raw.range === 'string' && RANGE_SET.has(raw.range) ? raw.range : 'all';
            let from = 0;
            let to = 0;
            if (range === 'custom') {
                if (isValidCustom(raw.from, raw.to)) { from = raw.from; to = raw.to; } else { range = 'all'; }
            }
            const q = typeof raw.q === 'string' ? normalizeQuery(raw.q) : '';
            const flag = typeof raw.flag === 'string' && FLAG_SET.has(raw.flag) ? raw.flag : null;
            const group = typeof raw.group === 'string' && GROUP_SET.has(raw.group) ? raw.group : 'none';
            const s = isPlainRecord(raw.sort) ? raw.sort : null;
            const sortKey = s && typeof s.key === 'string' && SORT_SET.has(s.key) ? s.key : null;
            const sortDir = s && (s.dir === 'asc' || s.dir === 'desc') ? s.dir : null;
            const sort = sortKey !== null && sortDir !== null ? { key: sortKey, dir: sortDir } : { key: LENS_INFO[lens].sort.key, dir: LENS_INFO[lens].sort.dir };
            const focus = typeof raw.focus === 'string' && FOCUS_SET.has(raw.focus) && FOCUS_COL[raw.focus] === sort.key ? raw.focus : null;
            return { name: name, range: range, from: from, to: to, q: q, flag: flag, focus: focus, group: group, lens: lens, sort: sort };
        } catch (_e) {
            return null;
        }
    }

    /**
     * Parses the stored views blob. Requires a plain object with v === 1 and an array `views`; each entry goes through
     * sanitizeView (bad entries dropped, good neighbours kept); at most VIEWS_MAX views are returned. Never throws.
     * @param {*} text - the stored string.
     * @returns {Array<Object>} sanitized views (empty for anything malformed).
     */
    function parseViewsBlob(text) {
        if (typeof text !== 'string' || text === '') return [];
        let p;
        try { p = JSON.parse(text); } catch (_e) { return []; }
        if (!isPlainRecord(p) || p.v !== 1 || !Array.isArray(p.views)) return [];
        const out = [];
        for (let i = 0; i < p.views.length && out.length < VIEWS_MAX; i++) {
            const v = sanitizeView(p.views[i]);
            if (v) out.push(v);
        }
        return out;
    }

    /**
     * Captures the scope controls of a dialog state under a name (the drill, panel states and the X-Ray are never read).
     * @param {Object} st - dialog state (or any object with the same fields).
     * @param {*} name - typed name (cleaned here).
     * @returns {?Object} a sanitized view, or null when the name is empty or st is not an object.
     */
    function captureView(st, name) {
        if (!st || typeof st !== 'object') return null;
        const sort = st.sort && typeof st.sort === 'object' ? { key: st.sort.key, dir: st.sort.dir } : null;
        return sanitizeView({
            name: name, range: st.range, from: st.from, to: st.to, q: st.q, flag: st.flag,
            focus: st.focus, group: st.group, lens: st.lens, sort: sort
        });
    }

    /**
     * Pure insert-or-replace by name (case-insensitive): the same name replaces that view in place; a new name is appended
     * unless the list already holds VIEWS_MAX views. Never mutates `list`.
     * @param {Array<Object>} list - current views.
     * @param {Object} view - a sanitized view.
     * @returns {{list:Array<Object>, replaced:boolean, full:boolean}}
     */
    function upsertView(list, view) {
        const src = Array.isArray(list) ? list.slice() : [];
        if (!view || typeof view.name !== 'string') return { list: src, replaced: false, full: false };
        const key = view.name.toLowerCase();
        const at = src.findIndex(function (v) { return !!v && typeof v.name === 'string' && v.name.toLowerCase() === key; });
        if (at !== -1) { src[at] = view; return { list: src, replaced: true, full: false }; }
        if (src.length >= VIEWS_MAX) return { list: src, replaced: false, full: true };
        src.push(view);
        return { list: src, replaced: false, full: false };
    }

    /**
     * One-line summary of a view from the frozen label maps plus the saved search text, for example
     * "Last 30 days · Search: ch:ebay · Flag: Lost money · Group: Channel · Lens: Net Profit". At most VIEW_SUMMARY_MAX
     * code points: when too long, the search text (the only free text) is shortened with an ellipsis so every constant
     * label, the lens included, still shows. '' for an invalid view.
     * @param {*} raw - a view (re-validated here).
     * @returns {string}
     */
    function savedViewSummary(raw) {
        const v = sanitizeView(raw);
        if (!v) return '';
        const build = function (search) {
            const parts = [v.range === 'custom' ? dateKeyText(v.from) + ' to ' + dateKeyText(v.to) : RANGE_LABEL[v.range]];
            if (search) parts.push('Search: ' + search);
            if (v.flag) parts.push('Flag: ' + FLAG_INFO[v.flag].title);
            if (v.focus) parts.push('Sorted by: ' + FOCUS_NAME[v.focus]);
            if (v.group !== 'none') parts.push('Group: ' + GROUP_NAME[v.group]);
            parts.push('Lens: ' + LENS_INFO[v.lens].label);
            return parts.join(' · ');
        };
        let text = build(v.q);
        const over = Array.from(text).length - VIEW_SUMMARY_MAX;
        if (over > 0 && v.q) {
            const qChars = Array.from(v.q);
            const keep = qChars.length - over - 1; // one place for the ellipsis
            text = build(keep > 0 ? qChars.slice(0, keep).join('') + '…' : '…');
        }
        const cps = Array.from(text);
        return cps.length <= VIEW_SUMMARY_MAX ? text : cps.slice(0, VIEW_SUMMARY_MAX - 1).join('') + '…';
    }

    /**
     * Panel decision (Loading does not apply: the browser read is synchronous).
     * @param {{ok:boolean, views:Array}} load - result of loadViews (or the cached equivalent).
     * @returns {{kind:'error'|'empty'|'success', text:string}}
     */
    function viewsPanelView(load) {
        if (!load || load.ok !== true) return { kind: 'error', text: VIEW_TEXT.error };
        if (!Array.isArray(load.views) || load.views.length === 0) return { kind: 'empty', text: VIEW_TEXT.empty };
        return { kind: 'success', text: '' };
    }

    /**
     * Reads the saved views. ok is false only when browser storage itself cannot be read; a missing or corrupt blob is
     * ok with an empty list (the next save then replaces only this key).
     * @returns {{ok:boolean, views:Array<Object>}}
     */
    function loadViews() {
        let raw;
        try {
            raw = window.localStorage.getItem(VIEWS_KEY);
        } catch (_e) {
            return { ok: false, views: [] };
        }
        return { ok: true, views: parseViewsBlob(raw) };
    }

    /**
     * Writes `{ v: 1, views }` under VIEWS_KEY (each view re-validated, at most VIEWS_MAX). Never throws.
     * @param {Array<Object>} list - views to store.
     * @returns {boolean} false when the browser refused the write (blocked or full).
     */
    function saveViews(list) {
        try {
            const views = [];
            const src = Array.isArray(list) ? list : [];
            for (let i = 0; i < src.length && views.length < VIEWS_MAX; i++) {
                const v = sanitizeView(src[i]);
                if (v) views.push(v);
            }
            window.localStorage.setItem(VIEWS_KEY, JSON.stringify({ v: 1, views: views }));
            return true;
        } catch (_e) {
            return false;
        }
    }

    // ---------------------------------------------------------------------------------
    // Dialog state
    // ---------------------------------------------------------------------------------

    let dlg = null;
    let refs = null;
    let journal = null;
    let view = null;              // computeView(): { pre, groupSource, scoped, scope, drill, parsed, ledger, sums, preSums, flagSub, groups, now }
    let state = null;
    let lifeAbort = null;
    let renderAbort = null;
    let observer = null;
    let searchTimer = null;
    let buildTimer = null;
    let resumeState = null;
    let sandboxListener = null;
    let triggerEl = null;
    let lastEscapeAt = 0;
    let pagedFrom = 0;
    let activeRowOrderId = null;
    let focusAfterBuild = null;
    let collator = null;
    let buildErrorMessage = '';
    let labelBusy = false;          // a label-cost save is in flight (both buttons and the input are disabled)
    let labelNote = null;           // { orderId, tone, text } message of the Label cost box (fixed text only)
    let labelShownOrderId = null;   // order the Label cost box last rendered (an order change clears input and note)
    let viewsCache = [];            // SAVED VIEWS: the sanitized list last read from or written to browser storage
    let viewsOk = true;             // SAVED VIEWS: false when the last storage read threw (the panel's Error state)
    let viewsBusy = false;          // SAVED VIEWS: a save or delete is running (Save, Apply and Delete clicks are ignored)

    function getCollator() {
        if (!collator) collator = new Intl.Collator('en', { numeric: true });
        return collator;
    }

    function isOpen() { return !!(dlg && dlg.open); }

    function collectRefs(root) {
        const map = {};
        root.querySelectorAll('[data-pf-ref]').forEach(function (el) { map[el.getAttribute('data-pf-ref')] = el; });
        map.search = root.querySelector('#pfSearch');
        map.headline = root.querySelector('#pfHeadline');
        map.tplRow = window.document.getElementById('pfTplLedgerRow');
        map.tplLine = window.document.getElementById('pfTplXrayLine');
        map.tplEntry = window.document.getElementById('pfTplXrayEntry');
        map.tplPivotRow = window.document.getElementById('pfTplPivotRow'); // optional: a missing pivot never blocks the dialog
        return map;
    }

    function freshState(lens, sort) {
        return {
            lens: lens, range: 'all', q: '', flag: null, focus: null, sort: { key: sort.key, dir: sort.dir }, drawerOrderId: null,
            from: 0, to: 0, group: 'none', gsel: null, customOpen: false, taxOpen: false, cmpOpen: false, cmpMode: 'prev', viewsOpen: false
        };
    }

    function parseIdx(raw) {
        const n = Number(raw);
        return Number.isInteger(n) && n >= 0 ? n : -1;
    }

    // ---------------------------------------------------------------------------------
    // Status region (all dialog feedback goes here: a top-layer <dialog> hides toasts)
    // ---------------------------------------------------------------------------------

    function setStatus(kind, text, retry) {
        if (!refs || !refs.status) return;
        if (!kind) {
            refs.status.hidden = true;
            refs.status.removeAttribute('data-pf-kind');
            refs['status-text'].textContent = '';
            refs.retry.hidden = true;
            return;
        }
        refs.status.hidden = false;
        refs.status.setAttribute('data-pf-kind', kind === 'error' ? 'error' : (kind === 'loading' ? 'loading' : 'info'));
        refs['status-text'].textContent = text;
        refs.retry.hidden = !retry;
    }

    // ---------------------------------------------------------------------------------
    // Scope computation
    // ---------------------------------------------------------------------------------

    /** Per-flag money subtotals over `idxs` (fixed formulas; nolabel uses the aging sentence instead). */
    function flagSubtotals(orders, idxs) {
        const sub = { lost: 0, noreconcile: 0, drift: 0, taxcostonly: 0, cogsfallback: 0, feesest: 0 };
        for (let i = 0; i < idxs.length; i++) {
            const o = orders[idxs[i]];
            const f = o.flags;
            if (!f.length) continue;
            if (f.indexOf('lost') !== -1) sub.lost += o.cents.net;
            if (f.indexOf('noreconcile') !== -1) sub.noreconcile += o.cents.residual;
            if (f.indexOf('drift') !== -1) sub.drift += Math.abs(o.driftCents);
            if (f.indexOf('taxcostonly') !== -1) sub.taxcostonly += o.taxCollectedCents;
            if (f.indexOf('cogsfallback') !== -1) sub.cogsfallback += o.cogsFallbackCents;
            if (f.indexOf('feesest') !== -1) sub.feesest += -o.cents.fees;
        }
        return sub;
    }

    /**
     * While the ship-to states are not loaded ('unloaded' or 'error'), a typed `state:` clause would silently match
     * every order (state:unknown) or none (state:tx). Such clauses are moved to the not-applied list with the fixed
     * reason `state_not_loaded`, so the hint shows it and Export / Print pause. Returns a copy; the memoized parse
     * object is never changed. Any other parse is returned as is.
     */
    function effectiveQuery(parsed) {
        if (shipStatesReady() || !parsed.clauses.some(function (c) { return c.kind === 'state'; })) return parsed;
        const out = { plain: parsed.plain.slice(), clauses: [], clauseText: [], invalid: parsed.invalid.slice(), overflow: parsed.overflow };
        parsed.clauses.forEach(function (c, i) {
            const text = parsed.clauseText && typeof parsed.clauseText[i] === 'string' ? parsed.clauseText[i] : 'state';
            if (c.kind === 'state') { out.invalid.push({ text: text, reasonKey: 'state_not_loaded' }); return; }
            out.clauses.push(c);
            out.clauseText.push(text);
        });
        return out;
    }

    function computeView() {
        const orders = journal.orders;
        // Read the clock once per render (L-5): every range in this render uses the same "now".
        const now = new Date();
        // Defensive normalization: a custom range without valid dates means all time.
        if (state.range === 'custom' && !isValidCustom(state.from, state.to)) { state.range = 'all'; state.from = 0; state.to = 0; }
        if (!GROUP_SET.has(state.group)) state.group = 'none';
        if (state.gsel && !drillActive(state.group, state.gsel)) state.gsel = null;
        const parsed = effectiveQuery(parseQuery(state.q));
        const r = resolveScope(orders, { range: state.range, from: state.from, to: state.to, parsed: parsed, flag: state.flag, dim: state.group, gsel: state.gsel }, now);
        const sums = summarizeOrders(orders, r.scope);
        const preSums = summarizeOrders(orders, r.scoped); // Red Flagz counts: range + filters + drill, ignoring the flag (D-2)
        const sorted = sortScope(orders, r.scope, state.sort, getCollator());
        view = {
            pre: r.base, groupSource: r.groupSource, scoped: r.scoped, scope: r.scope, drill: r.drill, parsed: parsed,
            ledger: sorted, sums: sums, preSums: preSums, flagSub: flagSubtotals(orders, r.scoped), groups: [], now: now
        };
        return view;
    }

    /**
     * Drops a drill whose group is no longer a shown pivot row (after a refresh, Sandbox return or filter change).
     * Returns false when the drill stays, 'gone' when its group left the grouped scope, or 'folded' when the
     * group still exists but now sits inside the non-drillable "All other" row (past PIVOT_MAX_GROUPS).
     */
    function reresolveDrill() {
        if (!view.drill) return false;
        const key = state.gsel.key;
        const ranked = rankGroups(journal.orders, view.groupSource, state.group);
        if (ranked.slice(0, PIVOT_MAX_GROUPS).some(function (g) { return g.key === key; })) return false;
        const folded = ranked.some(function (g) { return g.key === key; });
        state.gsel = null;
        computeView();
        return folded ? 'folded' : 'gone';
    }

    // ---------------------------------------------------------------------------------
    // Rendering (textContent / createElement / template clones only)
    // ---------------------------------------------------------------------------------

    function el(tag, className, text) {
        const e = window.document.createElement(tag);
        if (className) e.className = className;
        if (text !== undefined && text !== null) e.textContent = text;
        return e;
    }

    /**
     * The five headline measures as numbers (pure; the one shared formula of the tiles and COMPARE PERIODS, Phase 3 Batch 4).
     * gross and net are the summed cents; cogs is the positive COGS; unit is net per unit kept in whole cents (null with no
     * unit kept); roc is net / COGS in percent (null with no COGS).
     * @param {Object} c - summarizeOrders(...).cents.
     * @param {number} unitsKept - summarizeOrders(...).unitsKept.
     * @returns {{gross:number, net:number, cogs:number, unit:?number, roc:?number}}
     */
    function kpiValues(c, unitsKept) {
        const net = c.net;
        const cogs = -c.cogs;
        return {
            gross: c.gross,
            net: net,
            cogs: cogs,
            unit: unitsKept > 0 ? Math.round(net / unitsKept) : null,
            roc: cogs > 0 ? (net / cogs) * 100 : null
        };
    }

    function lensValues(c, unitsKept, sums) {
        const k = kpiValues(c, unitsKept);
        const taxPos = -c.taxPassthrough;
        return {
            gross: { value: fmtCents(k.gross), note: fmtCents(taxPos) + ' tax excluded' },
            net: { value: fmtCents(k.net), note: fmtPct(c.gross > 0 ? k.net / c.gross : NaN) + ' of gross revenue' },
            roc: { value: k.roc !== null ? k.roc.toFixed(1) + '%' : '—', note: 'net ÷ COGS' },
            unit: { value: k.unit !== null ? fmtCents(k.unit) : '—', note: unitsKept + (unitsKept === 1 ? ' unit' : ' units') + ' customers kept' },
            cogs: {
                value: fmtCents(k.cogs),
                note: (k.cogs > 0 ? Math.round((sums.cogsSnapshotCents / k.cogs) * 100) : 0) + '% frozen at sale'
            }
        };
    }

    function renderHeadline() {
        const node = refs.headline;
        const sums = view.sums;
        node.replaceChildren();
        if (!journal.orders.length) { node.textContent = 'No orders have been synced yet.'; return; }
        if (!view.scope.length) { node.textContent = 'No orders in this scope. Widen the date range or clear the filters.'; return; }
        const hp = headlineParts(sums.cents, sums.unitsKept);
        if (!hp) {
            node.textContent = 'Customers paid nothing for these ' + view.scope.length + ' orders, and they cost ' + fmtCents(Math.abs(sums.cents.net)) + ' in postage, parts and fees.';
            return;
        }
        node.appendChild(el('span', 'pf-hl-lead', 'Per $100 customers paid: '));
        hp.rows.forEach(function (r, i) {
            if (i > 0) node.appendChild(window.document.createTextNode(' · '));
            const kept = r.key === 'kept';
            node.appendChild(el('span', kept ? 'pf-hl-kept' : 'pf-hl-part', '$' + moneyFmt.format(Math.abs(r.cents) / 100) + ' ' + (kept && r.cents < 0 ? 'lost' : r.label)));
        });
    }

    function renderCrumbs() {
        const box = refs.crumbs;
        box.replaceChildren();
        const make = function (scopeKey, label, value) {
            const li = el('li', 'pf-crumb-item');
            const b = el('button', 'pf-crumb');
            b.type = 'button';
            b.setAttribute('data-click', 'click_pfRemoveScope');
            b.setAttribute('data-pf-scope', scopeKey);
            b.setAttribute('aria-label', 'Remove this scope filter');
            b.appendChild(window.document.createTextNode(label + ' '));
            b.appendChild(el('b', null, value));
            b.appendChild(el('span', 'pf-crumb-x', 'Remove'));
            li.appendChild(b);
            box.appendChild(li);
        };
        if (state.range !== 'all') make('range', 'Range', rangeText(state));
        if (state.q) make('search', view.parsed && view.parsed.invalid.length ? 'Search (part not applied)' : 'Search', state.q);
        if (state.flag) make('flag', 'Flag', FLAG_INFO[state.flag].title);
        if (view.drill) make('group', 'Group: ' + GROUP_NAME[state.group], state.gsel.label);
        if (state.focus) make('focus', 'Sorted by', FOCUS_NAME[state.focus]);
        refs['clear-all'].hidden = box.children.length === 0;
        refs.count.textContent = view.scope.length + ' of ' + journal.orders.length + ' orders · ' + rangeText(state);
        refs.shell.querySelectorAll('[data-pf-range]').forEach(function (b) {
            b.setAttribute('aria-pressed', b.getAttribute('data-pf-range') === state.range ? 'true' : 'false');
        });
    }

    function renderLenses() {
        const vals = lensValues(view.sums.cents, view.sums.unitsKept, view.sums);
        refs.shell.querySelectorAll('.pf-lens').forEach(function (b) {
            const key = b.getAttribute('data-pf-lens');
            if (!LENS_SET.has(key)) return;
            const on = key === state.lens;
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.setAttribute('tabindex', on ? '0' : '-1');
            b.querySelector('.pf-value').textContent = vals[key].value;
            b.querySelector('.pf-note').textContent = vals[key].note;
        });
    }

    function operand(label, value, action) {
        // action: null (static), { lens: key } or { focus: key }
        let node;
        if (!action) {
            node = el('span', 'pf-term pf-static');
        } else {
            node = el('button', 'pf-term');
            node.type = 'button';
            if (action.lens && LENS_SET.has(action.lens)) {
                node.setAttribute('data-click', 'click_pfLens');
                node.setAttribute('data-pf-lens', action.lens);
            } else if (action.focus && FOCUS_SET.has(action.focus)) {
                node.setAttribute('data-click', 'click_pfFocus');
                node.setAttribute('data-pf-focus', action.focus);
            }
        }
        node.appendChild(el('small', null, label));
        node.appendChild(el('b', null, value));
        return node;
    }

    function renderReceipt() {
        const body = refs['receipt-body'];
        const note = refs['receipt-note'];
        body.replaceChildren();
        const c = view.sums.cents;
        const u = view.sums.unitsKept;
        const items = [];
        const op = function (t) { return el('span', 'pf-op', t); };
        let text;
        if (state.lens === 'gross') {
            items.push(operand('Customer charges', fmtCents(c.charges), { focus: 'charges' }), op('−'),
                operand('Refunds', fmtCents(-c.refunds), { focus: 'refunds' }), op('−'),
                operand('Sales tax', fmtCents(-c.taxPassthrough), { focus: 'tax' }), op('='),
                el('span', 'pf-term pf-result'));
            items[items.length - 1].appendChild(el('small', null, 'Gross revenue'));
            items[items.length - 1].appendChild(el('b', null, fmtCents(c.gross)));
            text = 'Sales tax is collected for the state and passed through, so it never counts as revenue.';
        } else if (state.lens === 'net') {
            items.push(operand('Gross revenue', fmtCents(c.gross), { lens: 'gross' }), op('−'),
                operand('Fees', fmtCents(-c.fees), { focus: 'fees' }), op('−'),
                operand('Postage', fmtCents(-c.postage), { focus: 'postage' }), op('−'),
                operand('COGS', fmtCents(-c.cogs), { focus: 'cogs' }));
            if (c.residual !== 0) items.push(op(c.residual > 0 ? '+' : '−'), operand('Unexplained', fmtCents(Math.abs(c.residual)), null));
            items.push(op('='), el('span', 'pf-term pf-result'));
            items[items.length - 1].appendChild(el('small', null, 'Net profit'));
            items[items.length - 1].appendChild(el('b', null, fmtCents(c.net)));
            text = 'Click any amount to sort the ledger by it. Fees are estimates; postage and COGS come from recorded data.';
        } else if (state.lens === 'roc') {
            items.push(operand('Net profit', fmtCents(c.net), { lens: 'net' }), op('÷'),
                operand('COGS', fmtCents(-c.cogs), { lens: 'cogs' }), op('='), el('span', 'pf-term pf-result'));
            items[items.length - 1].appendChild(el('small', null, 'Return on COGS'));
            items[items.length - 1].appendChild(el('b', null, -c.cogs > 0 ? ((c.net / -c.cogs) * 100).toFixed(1) + '%' : '—'));
            text = 'Net profit earned for every $1 of parts and labor shipped. Pick a date range for a trailing view.';
        } else if (state.lens === 'unit') {
            items.push(operand('Net profit', fmtCents(c.net), { lens: 'net' }), op('÷'),
                operand('Units kept', String(u), { focus: 'units' }), op('='), el('span', 'pf-term pf-result'));
            items[items.length - 1].appendChild(el('small', null, 'Net per unit'));
            items[items.length - 1].appendChild(el('b', null, u > 0 ? fmtCents(Math.round(c.net / u)) : '—'));
            text = 'Units kept counts Standard, Exchange Replacement and Refund lines. Gifts, warranty and ignored lines are left out.';
        } else {
            const snap = view.sums.cogsSnapshotCents; const fb = view.sums.cogsFallbackCents;
            items.push(operand('Snapshot at sale', fmtCents(snap), { focus: 'cogs' }), op('+'),
                operand('Today’s-cost fallback', fmtCents(fb), { focus: 'cogs' }), op('='), el('span', 'pf-term pf-result'));
            items[items.length - 1].appendChild(el('small', null, 'COGS'));
            items[items.length - 1].appendChild(el('b', null, fmtCents(-c.cogs)));
            text = 'Each line keeps the cost saved when its order arrived, so editing a recipe never rewrites past profit.';
        }
        items.forEach(function (n) { body.appendChild(n); });
        note.textContent = text;
        refs.receipt.setAttribute('aria-labelledby', 'pfTab-' + state.lens);
    }

    function walkMeta(key, s) {
        const c = s.cents;
        switch (key) {
            case 'charges': return 'Products + shipping − discounts + tax';
            case 'refunds': return s.refundOrderCount ? s.refundOrderCount + (s.refundOrderCount === 1 ? ' order refunded in full or part' : ' orders refunded in full or part') : 'No refunds in scope';
            case 'tax': return 'Collected for the state, never revenue';
            case 'gross': return 'Goods and shipping customers paid for';
            case 'fees': return c.fees === 0 ? 'No gateway fees' : s.feeOrderCount + ' of ' + s.orderCount + ' orders estimated';
            case 'postage': return s.flagCounts.nolabel ? s.flagCounts.nolabel + (s.flagCounts.nolabel === 1 ? ' shipped order has no label cost' : ' shipped orders have no label cost') : 'Every shipped order has a label cost';
            case 'cogs': return c.cogs === 0 ? 'Nothing shipped' : Math.round((s.cogsSnapshotCents / -c.cogs) * 100) + '% frozen at sale';
            default: return fmtPct(c.gross > 0 ? c.net / c.gross : NaN) + ' of gross revenue';
        }
    }

    function renderWalk() {
        const s = view.sums; const c = s.cents;
        const vals = { charges: c.charges, refunds: c.refunds, tax: c.taxPassthrough, gross: c.gross, fees: c.fees, postage: c.postage, cogs: c.cogs, net: c.net };
        // Geometry: totals start at zero; steps float from the running value.
        let run = 0; const geo = []; const marks = [0];
        WALK_ROWS.forEach(function (r) {
            const amt = vals[r.key];
            let a; let z;
            if (r.kind === 'total') { a = 0; z = amt; run = amt; } else { a = run; z = run + amt; run = z; }
            marks.push(a, z);
            geo.push({ r: r, amt: amt, a: a, z: z });
        });
        const dmin = Math.min.apply(null, marks); const dmax = Math.max.apply(null, marks);
        const span = (dmax - dmin) || 1;
        geo.forEach(function (g) {
            const btn = refs.shell.querySelector('.pf-wrow[data-pf-focus="' + g.r.key + '"]');
            if (!btn) return;
            const nil = g.amt === 0;
            const left = ((Math.min(g.a, g.z) - dmin) / span) * 100;
            const width = nil ? 0 : (Math.abs(g.z - g.a) / span) * 100;
            const bar = btn.querySelector('.pf-bar');
            bar.style.setProperty('--pf-l', left.toFixed(3) + '%');
            bar.style.setProperty('--pf-w', width.toFixed(3) + '%');
            bar.setAttribute('data-pf-tone', g.r.kind === 'total' ? (g.r.key === 'net' ? 'net' : 'total') : (g.r.kind === 'pass' ? 'pass' : (g.z - g.a < 0 ? 'out' : 'in')));
            btn.setAttribute('data-pf-nil', nil ? 'true' : 'false');
            const valueText = g.r.kind === 'total' ? fmtCents(g.amt) : fmtSigned(g.amt);
            btn.querySelector('.pf-wamt').textContent = valueText;
            btn.querySelector('.pf-wmeta').textContent = walkMeta(g.r.key, s);
            const share = (g.r.key === 'charges' || c.gross <= 0) ? '' : (g.r.key === 'gross' ? '100%' : fmtPct(Math.abs(g.amt) / c.gross));
            btn.querySelector('.pf-wpct').textContent = share;
            btn.setAttribute('aria-pressed', state.focus === g.r.key ? 'true' : 'false');
            btn.setAttribute('aria-label', g.r.name + ': ' + valueText + (share ? ', ' + share + ' of gross revenue' : '') + '. Sort the ledger by this amount.');
        });

        // Integrity pills
        refs.closes.textContent = 'Closes to the cent ' + s.closesCount + '/' + s.closesTotal;
        refs.closes.setAttribute('data-pf-tone', s.closesCount === s.closesTotal ? 'ok' : 'warn');
        refs.actual.textContent = 'Actual inputs ' + s.actualInputsCount + '/' + s.orderCount;
        refs.actual.setAttribute('data-pf-tone', 'neutral');
        refs.actual.title = 'Orders whose fees, postage and COGS all come from recorded data instead of estimates';

        const bad = s.orderCount - s.closesCount;
        refs.unexplained.hidden = bad === 0;
        if (bad > 0) {
            refs['unexplained-text'].textContent = 'Unexplained ' + fmtSigned(c.residual) + ' in ' + bad + (bad === 1 ? ' order' : ' orders');
        }
        refs.residual.textContent = bad === 0 ? '✓ Residual $0.00' : 'Residual ' + fmtSigned(c.residual) + ' across ' + bad + (bad === 1 ? ' order' : ' orders');
        refs.residual.setAttribute('data-pf-tone', bad === 0 ? 'ok' : 'warn');
    }

    // ---- STATZ pane views (B3.2). Pure reads of the journal; no dialog state, no database text. ----

    /**
     * Gross revenue (ex-tax) and net profit per order month, in integer cents. Orders without a usable date
     * (`order.month === ''`, from parseDateParts) go to `undated`, so months + undated always equal
     * `journal.summary.cents.gross / net`. Months are sorted oldest first. Never throws.
     * @param {Object|null} j - result of getJournal() / buildProfitJournal().
     * @returns {{months:{key:string, gross:number, net:number}[], undated:{gross:number, net:number}}}
     */
    function monthlySeries(j) {
        const out = { months: [], undated: { gross: 0, net: 0 } };
        if (!j || typeof j !== 'object' || !Array.isArray(j.orders)) return out;
        const acc = new Map(); // Map, not {}: keys are data
        for (let i = 0; i < j.orders.length; i++) {
            const o = j.orders[i];
            if (!o || !o.cents) continue;
            const key = typeof o.month === 'string' ? o.month : '';
            if (key === '') {
                out.undated.gross += o.cents.gross;
                out.undated.net += o.cents.net;
                continue;
            }
            let m = acc.get(key);
            if (!m) { m = { key: key, gross: 0, net: 0 }; acc.set(key, m); }
            m.gross += o.cents.gross;
            m.net += o.cents.net;
        }
        Array.from(acc.keys()).sort(cmpPlain).forEach(function (k) { out.months.push(acc.get(k)); });
        return out;
    }

    /** One compact walk row: a button that opens the dialog on the Net Profit lens, focused on `r.key`. */
    function compactRow(r, text) {
        const b = el('button', 'pf-cwrow');
        b.type = 'button';
        b.setAttribute('data-click', 'click_openProfitForensicz');
        b.setAttribute('data-pf-lens', 'net');
        b.setAttribute('data-pf-focus', r.key);
        b.setAttribute('data-pf-kind', r.kind);
        b.setAttribute('aria-label', r.name + ': ' + text + '. Open PROFIT FORENSICZ sorted by this amount.');
        const sign = el('span', 'pf-cwsign', r.kind === 'total' ? '=' : '−');
        sign.setAttribute('aria-hidden', 'true');
        b.appendChild(sign);
        b.appendChild(el('span', 'pf-cwlabel', r.name));
        b.appendChild(el('span', 'pf-cwamt', text));
        return b;
    }

    /**
     * STATZ pane compact profit walk: the eight WALK_ROWS with the same amount text as the dialog walk,
     * plus the dialog's residual line. Loading (journal null): a status line and eight "--" rows.
     * Empty (no orders): "No orders yet". Fixed labels and formatted numbers only (textContent).
     * @param {Element|null} container
     * @param {Object|null} j - the memoized journal, or null while the sales ledger is loading.
     */
    function renderCompactWalk(container, j) {
        if (!container) return;
        container.textContent = '';
        if (!j || typeof j !== 'object' || !Array.isArray(j.orders)) {
            container.setAttribute('aria-busy', 'true');
            const wait = el('p', 'pf-cstatus', 'Waiting for the sales ledger...');
            wait.setAttribute('role', 'status');
            container.appendChild(wait);
            WALK_ROWS.forEach(function (r) { container.appendChild(compactRow(r, '--')); });
            return;
        }
        container.setAttribute('aria-busy', 'false');
        if (j.orders.length === 0) {
            container.appendChild(el('p', 'pf-cempty', 'No orders yet'));
            return;
        }
        const s = j.summary; const c = s.cents;
        const vals = { charges: c.charges, refunds: c.refunds, tax: c.taxPassthrough, gross: c.gross, fees: c.fees, postage: c.postage, cogs: c.cogs, net: c.net };
        WALK_ROWS.forEach(function (r) {
            container.appendChild(compactRow(r, r.kind === 'total' ? fmtCents(vals[r.key]) : fmtSigned(vals[r.key])));
        });
        const bad = s.orderCount - s.closesCount;
        const res = el('p', 'pf-cresidual', bad === 0 ? '✓ Residual $0.00' : 'Residual ' + fmtSigned(c.residual) + ' across ' + bad + (bad === 1 ? ' order' : ' orders'));
        res.setAttribute('role', 'status');
        res.setAttribute('data-pf-tone', bad === 0 ? 'ok' : 'warn');
        container.appendChild(res);
    }

    function renderFlags() {
        const ps = view.preSums;
        const unknownN = ps.flagCounts.unknowntype;
        const sub = {
            lost: fmtCents(view.flagSub.lost) + ' net across these orders',
            noreconcile: 'Engine and journal differ by ' + fmtSigned(view.flagSub.noreconcile),
            unknowntype: unknownN === 1 ? '1 order uses a type the engine does not know' : unknownN + ' orders use a type the engine does not know',
            nolabel: (function () {
                // Aging is all-time (ignores this dialog's filters); fall back to the original sentence.
                try { return nolabelSubtext(labelCostAging(journal)); } catch (_e) { return NOLABEL_SENTENCE; }
            })(),
            drift: 'Stored net differs from the engine by ' + fmtCents(view.flagSub.drift) + ' in total. CEO and SIMULATORZ read the stored value',
            taxcostonly: fmtCents(view.flagSub.taxcostonly) + ' of sales tax sits on a gift, warranty or other cost-only order',
            cogsfallback: fmtCents(view.flagSub.cogsfallback) + ' costed at today’s recipe price, so past profit can move',
            feesest: fmtCents(view.flagSub.feesest) + ' estimated, not read from payouts'
        };
        let any = false;
        refs.shell.querySelectorAll('.pf-rrow[data-pf-flag]').forEach(function (b) {
            const key = b.getAttribute('data-pf-flag');
            if (!FLAG_SET.has(key)) return;
            const n = ps.flagCounts[key];
            if (n > 0 && !INFO_FLAGS.has(key)) any = true;
            b.setAttribute('aria-pressed', state.flag === key ? 'true' : 'false');
            b.setAttribute('data-pf-zero', n === 0 ? 'true' : 'false');
            b.querySelector('.pf-rsub').textContent = n === 0 ? 'None in this scope' : sub[key];
            b.querySelector('.pf-rcount').textContent = String(n);
        });
        // "No data problems" counts every non-informational flag, whether or not its row is in the markup.
        FLAG_KEYS.forEach(function (k) { if (!INFO_FLAGS.has(k) && ps.flagCounts[k] > 0) any = true; });
        refs.allclear.hidden = any || !journal.orders.length;
    }

    // ---- search filter hint, custom range panel (B2.2). Fixed text and the user's own tokens, via textContent only. ----

    /** Fixed-text warning for pieces of the search that are NOT applied (null when everything applied). */
    function queryHintText(parsed) {
        if (!parsed || !parsed.invalid.length) return null;
        const total = parsed.invalid.length + parsed.overflow;
        const shown = parsed.invalid.slice(0, 3).map(function (inv) {
            const reason = Object.prototype.hasOwnProperty.call(QUERY_REASON, inv.reasonKey) ? QUERY_REASON[inv.reasonKey] : QUERY_REASON.unknown_filter;
            return inv.text + ' (' + reason + ')';
        });
        const more = total - shown.length;
        return 'Not applied: ' + shown.join('; ') + (more > 0 ? '; and ' + more + ' more' : '') +
            '. Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works.';
    }

    function renderScopeControls() {
        const hintText = queryHintText(view.parsed);
        const hint = refs.qhint;
        if (hint) {
            hint.hidden = hintText === null;
            hint.textContent = hintText === null ? '' : hintText;
        }
        if (hintText === null) refs.search.removeAttribute('aria-invalid'); else refs.search.setAttribute('aria-invalid', 'true');
        const panel = refs['range-panel'];
        if (panel) panel.hidden = !state.customOpen;
        const customBtn = refs.shell.querySelector('[data-pf-range="custom"]');
        if (customBtn) customBtn.setAttribute('aria-expanded', state.customOpen ? 'true' : 'false');
    }

    function setRangeMsg(text) {
        const m = refs && refs['range-msg'];
        if (!m) return;
        m.hidden = !text;
        m.textContent = text || '';
    }

    /** Resets the custom-range panel (hidden, empty inputs, no message). Values are only written here and on open. */
    function resetRangePanel() {
        if (!refs) return;
        if (state) state.customOpen = false;
        if (refs['range-from']) refs['range-from'].value = '';
        if (refs['range-to']) refs['range-to'].value = '';
        setRangeMsg('');
        if (refs['range-panel']) refs['range-panel'].hidden = true;
    }

    // ---- GROUP BY pivot (B2.2). Fail-soft: its own try/catch, never touches the ledger's refs. ----

    const PIVOT_STATE_LOADING = 'Loading ship-to states...';
    const PIVOT_STATE_ERROR = 'Ship-to states did not load. Pick State again to try again.';
    const PIVOT_MONEY = Object.freeze(['charges', 'refunds', 'taxPassthrough', 'gross', 'fees', 'postage', 'cogs', 'net']);
    const PIVOT_TOTAL_KEYS = Object.freeze(['orders', 'units', 'charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net']);

    function pivotCells(s) {
        const c = s.cents;
        return [String(s.orderCount), String(s.unitsKept)].concat(PIVOT_MONEY.map(function (k) { return fmtCents(c[k]); }));
    }

    function setPivotMessage(text) {
        const msg = refs && refs['pivot-msg'];
        const wrap = refs && refs['pivot-wrap'];
        if (msg) { msg.hidden = !text; msg.textContent = text || ''; }
        if (wrap) wrap.hidden = true;
    }

    /** Loading state of the pivot (no journal yet). */
    function paintPivotWaiting() {
        if (refs && refs['pivot-msg']) setPivotMessage('Waiting for the sales ledger...');
    }

    function renderPivot() {
        if (!refs['pivot-msg'] || !refs['pivot-wrap'] || !refs['pivot-rows'] || !refs.tplPivotRow) return;
        refs.shell.querySelectorAll('[data-pf-group]').forEach(function (b) {
            b.setAttribute('aria-pressed', b.getAttribute('data-pf-group') === state.group ? 'true' : 'false');
        });
        view.groups = [];
        if (state.group === 'none') { setPivotMessage('Pick a grouping to see where money is made or lost.'); return; }
        // Grouping by State needs the stored ship-to states: never show an all-"Unknown" pivot as if it were fact.
        if (state.group === 'state' && !shipStatesReady()) {
            setPivotMessage(window.salesOrderShipStateStatus === 'unloaded' ? PIVOT_STATE_LOADING : PIVOT_STATE_ERROR);
            return;
        }
        try {
            const groups = groupOrders(journal.orders, view.groupSource, state.group);
            view.groups = groups;
            if (!groups.length) { setPivotMessage('No groups in this scope'); return; }
            const body = refs['pivot-rows'];
            const frag = window.document.createDocumentFragment();
            groups.forEach(function (g, i) {
                const tr = refs.tplPivotRow.content.firstElementChild.cloneNode(true);
                const head = tr.firstElementChild;
                const btn = head.querySelector('.pf-pbtn');
                if (g.fold) {
                    head.replaceChildren();
                    head.textContent = g.label;
                    tr.setAttribute('data-pf-fold', 'true');
                } else {
                    btn.textContent = g.label;
                    btn.setAttribute('data-pf-gidx', String(i));
                    const on = view.drill && state.gsel.key === g.key;
                    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
                    if (on) tr.setAttribute('data-pf-selected', 'true');
                }
                const vals = pivotCells(g.sums);
                const tds = tr.querySelectorAll('td');
                for (let k = 0; k < tds.length && k < vals.length; k++) tds[k].textContent = vals[k];
                if (g.sums.cents.net < 0 && tds[vals.length - 1]) tds[vals.length - 1].setAttribute('data-pf-neg', 'true');
                frag.appendChild(tr);
            });
            body.replaceChildren(frag);
            // The footer sums every group (the drill is not applied), so under a drill it is labelled as such.
            if (refs['pivot-foot-label']) refs['pivot-foot-label'].textContent = view.drill ? PIVOT_FOOT_DRILL_LABEL : PIVOT_FOOT_LABEL;
            const totals = pivotCells(summarizeOrders(journal.orders, view.groupSource));
            refs['pivot-table'].querySelectorAll('[data-pf-ptotal]').forEach(function (cell) {
                const k = PIVOT_TOTAL_KEYS.indexOf(cell.getAttribute('data-pf-ptotal'));
                if (k !== -1) cell.textContent = totals[k];
            });
            refs['pivot-msg'].hidden = true;
            refs['pivot-msg'].textContent = '';
            refs['pivot-wrap'].hidden = false;
        } catch (e) {
            view.groups = [];
            refs['pivot-rows'].replaceChildren();
            setPivotMessage('Group-by is unavailable. The bridge and ledger are still correct.');
            log('group-by failed: ' + (e && e.message ? e.message : 'unknown error'), true);
        }
    }

    // ---- TAX BY STATE panel (Phase 3 Batch 3). Built with el() / textContent only; state names come from STATE_NAME. ----

    const TAX_TEXT = Object.freeze({
        loading: 'Loading ship-to states...',
        updating: 'Updating tax by state...',
        error: 'Ship-to states could not be loaded, so tax cannot be split by state right now.',
        journal: 'Tax by state is unavailable until the profit journal loads.',
        mismatch: 'Tax by state could not be reconciled with the sales tax total, so it is hidden.',
        empty: 'No tax recorded for this range.'
    });
    const TAX_MISMATCH_LOG = 'tax by state did not reconcile with the sales tax total; the panel is hidden';
    const TAX_TOTAL_KEYS = Object.freeze(['orders', 'charged', 'refunded', 'net']);

    /**
     * Sales tax per ship-to state over `idxs` (pure, integer cents, no new field on the order). Per order:
     * charged = taxCollectedCents, net = 0 - cents.taxPassthrough (the amount passed through to the state),
     * refunded = charged - net. Rows are net high to low, ties by code, Unknown last; the totals are the footer
     * and their net equals 0 - summarizeOrders(...).cents.taxPassthrough of the same scope.
     * @param {{orders:Array}} j - the profit journal.
     * @param {number[]} idxs - order indexes in scope.
     * @returns {{rows:{key:string, label:string, orders:number, charged:number, refunded:number, net:number}[],
     *   totals:{orders:number, charged:number, refunded:number, net:number}}}
     */
    function taxByState(j, idxs) {
        const orders = j && Array.isArray(j.orders) ? j.orders : [];
        const list = Array.isArray(idxs) ? idxs : orders.map(function (_o, i) { return i; });
        const acc = new Map(); // Map, not {}: a key is never used as an object property name
        const totals = { orders: 0, charged: 0, refunded: 0, net: 0 };
        for (let i = 0; i < list.length; i++) {
            const o = orders[list[i]];
            const key = STATE_NAME.has(o.stateKey) ? o.stateKey : STATE_UNKNOWN;
            const charged = o.taxCollectedCents;
            const net = 0 - o.cents.taxPassthrough;
            const refunded = charged - net;
            let g = acc.get(key);
            if (!g) { g = { key: key, label: stateLabel(key), orders: 0, charged: 0, refunded: 0, net: 0 }; acc.set(key, g); }
            g.orders += 1; g.charged += charged; g.refunded += refunded; g.net += net;
            totals.orders += 1; totals.charged += charged; totals.refunded += refunded; totals.net += net;
        }
        const rows = Array.from(acc.values()).sort(function (a, b) {
            const au = a.key === STATE_UNKNOWN; const bu = b.key === STATE_UNKNOWN;
            if (au !== bu) return au ? 1 : -1;
            return (b.net - a.net) || cmpPlain(a.key, b.key);
        });
        return { rows: rows, totals: totals };
    }

    /**
     * What the TAX BY STATE panel shows (pure; every text is a fixed constant). Order of checks: store not loaded
     * (loading), store failed or unknown (error, with Try again), no result (error), footer net differs from the
     * sales tax pass-through of the same scope (mismatch: no figures, no Try again), nothing taxed (empty), else success.
     * @param {{storeStatus:string, result:?{rows:Array, totals:Object}, expectedNetCents:number}} input
     * @returns {{kind:('loading'|'error'|'mismatch'|'empty'|'success'), text:string, retry:boolean, rows?:Array, totals?:Object}}
     */
    function taxPanelView(input) {
        const p = input || {};
        if (p.storeStatus === 'unloaded') return { kind: 'loading', text: TAX_TEXT.loading, retry: false };
        if (p.storeStatus !== 'ok') return { kind: 'error', text: TAX_TEXT.error, retry: true };
        const r = p.result;
        if (!r || !Array.isArray(r.rows) || !r.totals) return { kind: 'error', text: TAX_TEXT.error, retry: true };
        if (r.totals.net !== p.expectedNetCents) return { kind: 'mismatch', text: TAX_TEXT.mismatch, retry: false };
        const anyTax = r.rows.some(function (x) { return x.charged !== 0 || x.refunded !== 0 || x.net !== 0; });
        if (!anyTax) return { kind: 'empty', text: TAX_TEXT.empty, retry: false };
        return { kind: 'success', text: '', retry: false, rows: r.rows, totals: r.totals };
    }

    /** Shows a fixed message instead of the table (old figures are cleared); the Try again wrapper only when asked. */
    function paintTaxUnavailable(text, withRetry) {
        if (!refs) return;
        if (refs['tax-wrap']) refs['tax-wrap'].hidden = true;
        if (refs['tax-rows']) refs['tax-rows'].replaceChildren();
        if (refs['tax-msg']) { refs['tax-msg'].hidden = false; refs['tax-msg'].textContent = text; }
        if (refs['tax-retry-wrap']) refs['tax-retry-wrap'].hidden = !withRetry;
    }

    /** Closed: hidden and collapsed, no work. Open: paints exactly what taxPanelView decides for the current scope. */
    function renderTaxPanel() {
        if (!refs || !refs['tax-panel']) return;
        const open = !!(state && state.taxOpen);
        refs['tax-panel'].hidden = !open;
        if (refs['tax-open']) refs['tax-open'].setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) return;
        if (!journal || !view) { paintTaxUnavailable(TAX_TEXT.updating, false); return; }
        let result;
        try {
            result = taxByState(journal, view.scope);
        } catch (e) {
            result = null; // taxPanelView turns a missing result into the Error state
            log('tax by state failed: ' + (e && e.message ? e.message : 'unknown error'), true);
        }
        const v = taxPanelView({ storeStatus: window.salesOrderShipStateStatus, result: result, expectedNetCents: 0 - view.sums.cents.taxPassthrough });
        if (v.kind !== 'success') {
            if (v.kind === 'mismatch') log(TAX_MISMATCH_LOG, true);
            paintTaxUnavailable(v.text, v.retry);
            return;
        }
        if (!refs['tax-rows'] || !refs['tax-table'] || !refs['tax-wrap']) return;
        const frag = window.document.createDocumentFragment();
        v.rows.forEach(function (r) {
            const tr = el('tr');
            const head = el('th', null, r.label);
            head.scope = 'row';
            head.setAttribute('data-pf-tax-state', 'true');
            tr.appendChild(head);
            [String(r.orders), fmtCents(r.charged), fmtCents(r.refunded), fmtCents(r.net)].forEach(function (t) { tr.appendChild(el('td', 'pf-num', t)); });
            frag.appendChild(tr);
        });
        refs['tax-rows'].replaceChildren(frag);
        const t = v.totals;
        const foot = { orders: String(t.orders), charged: fmtCents(t.charged), refunded: fmtCents(t.refunded), net: fmtCents(t.net) };
        refs['tax-table'].querySelectorAll('[data-pf-ttotal]').forEach(function (cell) {
            const k = cell.getAttribute('data-pf-ttotal');
            if (TAX_TOTAL_KEYS.indexOf(k) !== -1) cell.textContent = foot[k];
        });
        if (refs['tax-msg']) { refs['tax-msg'].hidden = true; refs['tax-msg'].textContent = ''; }
        if (refs['tax-retry-wrap']) refs['tax-retry-wrap'].hidden = true;
        refs['tax-wrap'].hidden = false;
    }

    /** Collapses the panel on open (like resetRangePanel); the retry timer of an earlier open is already cleared. */
    function resetTaxPanel() {
        if (!refs) return;
        if (refs['tax-panel']) refs['tax-panel'].hidden = true;
        if (refs['tax-open']) refs['tax-open'].setAttribute('aria-expanded', 'false');
        if (refs['tax-retry']) refs['tax-retry'].disabled = false;
    }

    /** Close button, a second press of the open button, and the Escape ladder: collapse and return focus to the open button. */
    function closeTaxPanel() {
        state.taxOpen = false;
        renderTaxPanel();
        if (refs && refs['tax-open']) refs['tax-open'].focus({ preventScroll: true });
    }

    // ---- COMPARE PERIODS panel (Phase 3 Batch 4, docs/plans/feat-profit-forensicz-phase-3-pass4.md). Built with el() /
    //      textContent only. Every text is a fixed constant, or a constant plus integers validated as calendar dates or counts. ----

    const CMP_TEXT = Object.freeze({
        updating: 'Updating the comparison...',
        journal: 'Comparison is unavailable until the profit journal loads. Use Retry above.',
        error: 'The comparison could not be calculated. The figures above are not affected.',
        alltime: 'All time has no earlier period to compare with. Pick YTD, 90 days, 30 days, This quarter, Last quarter or Custom above.',
        datefilter: 'Your search or group already picks specific dates (month:, date:, quarter: or a Month group), so there is no date range to move. Remove it, or pick a date range button above.',
        outside: 'The comparison dates would fall before 2000-01-01, which is outside the supported dates.',
        emptyLead: 'No orders between ',
        emptyTail: ', so there is nothing to compare with. Pick another range, or switch the comparison.',
        // Same words as the static cmp-note paragraph in index.html (a test pins that they match).
        note: 'Both columns use the same totals routine as the headline, so This period always equals the figures above. A dash means there is nothing to divide by, or no value on one side. Return on COGS changes are in percentage points.',
        feesTail: ' in the compared period. Estimated fees come from the gateway rate card; actual fees are used where the order has them.'
    });
    const CMP_FAIL_LOG = 'period comparison could not be calculated; the panel shows the error text';
    const CMP_MODE_SET = new Set(['prev', 'yoy']);
    const CMP_MODE_LABEL = Object.freeze({ prev: 'Previous period', yoy: 'Same period last year' });
    /** Reasons that show a fixed notice instead of the table (not an error). */
    const CMP_UNAVAILABLE = new Set(['alltime', 'datefilter', 'outside']);
    /** Comparison rows in display order: allowlisted key (the only value written to data-pf-crow), fixed label, value kind. */
    const CMP_ROWS = Object.freeze([
        Object.freeze({ key: 'orders', label: 'Orders', kind: 'count' }),
        Object.freeze({ key: 'units', label: 'Units kept', kind: 'count' }),
        Object.freeze({ key: 'gross', label: 'Gross revenue', kind: 'money' }),
        Object.freeze({ key: 'fees', label: 'Fees', kind: 'money' }),
        Object.freeze({ key: 'postage', label: 'Postage', kind: 'money' }),
        Object.freeze({ key: 'cogs', label: 'COGS', kind: 'money' }),
        Object.freeze({ key: 'net', label: 'Net profit', kind: 'money' }),
        Object.freeze({ key: 'unit', label: 'Net per unit', kind: 'money' }),
        Object.freeze({ key: 'roc', label: 'Return on COGS', kind: 'points' })
    ]);
    const CMP_DASH = '—';

    /**
     * Totals of the compared period (pure). The compared scope is the headline's own resolveScope call with only the dates
     * replaced by the validated compared window (range 'custom'), then summarizeOrders: same search, flag and drill, no
     * second formula. Returns before reading any order when a search clause or a Month drill already picks dates
     * ('datefilter'), when there is no earlier period ('alltime') or when a window is not a valid date range ('outside'),
     * so an invalid window can never fall back to all time.
     * @param {Array} orders - journal orders.
     * @param {{range:string, from:number, to:number, mode:string, parsed?:Object, q?:string, flag:?string, dim:string,
     *   gsel:?Object, windows?:Object}} spec - the dialog scope plus mode; `windows` (a periodWindows result) is optional.
     * @param {Date} now - injected clock.
     * @returns {{ok:false, reason:string}|{ok:true, windows:Object, scope:number[], sums:Object}}
     */
    function comparePeriod(orders, spec, now) {
        const s = spec || {};
        const parsed = s.parsed || effectiveQuery(parseQuery(typeof s.q === 'string' ? s.q : ''));
        const picksDates = parsed.clauses.some(function (c) { return c.kind === 'date' || c.kind === 'month'; });
        if (picksDates || (s.dim === 'month' && drillActive(s.dim, s.gsel))) return { ok: false, reason: 'datefilter' };
        const w = s.windows || periodWindows(s.range, s.mode, now, { from: s.from, to: s.to });
        if (!w || w.ok !== true) return { ok: false, reason: w && CMP_UNAVAILABLE.has(w.reason) ? w.reason : 'alltime' };
        const c = w.compared;
        const cur = w.current;
        if (!c || !cur || !isValidCustom(c.from, c.to) || !isValidCustom(cur.from, cur.to)) return { ok: false, reason: 'outside' };
        const r = resolveScope(orders, { range: 'custom', from: c.from, to: c.to, parsed: parsed, flag: s.flag, dim: s.dim, gsel: s.gsel }, now);
        return { ok: true, windows: w, scope: r.scope, sums: summarizeOrders(orders, r.scope) };
    }

    /** -0 becomes 0 (a cost of zero is a sign flip of 0); null stays null. */
    function noNegZero(v) { return v === null ? null : v + 0; }
    /** Sign, then |v| to `digits` decimals, then the suffix; a value that rounds to zero has no sign ("0.0%", never "-0.0%"). */
    function signedFixed(v, digits, suffix) {
        const t = Math.abs(v).toFixed(digits);
        if (Number(t) === 0) return t + suffix;
        return (v > 0 ? '+' : '−') + t + suffix;
    }
    function cmpMeasures(s) {
        const c = s.cents;
        const k = kpiValues(c, s.unitsKept);
        const m = { orders: s.orderCount, units: s.unitsKept, gross: k.gross, fees: -c.fees, postage: -c.postage, cogs: k.cogs, net: k.net, unit: k.unit, roc: k.roc };
        Object.keys(m).forEach(function (key) { m[key] = noNegZero(m[key]); });
        return m;
    }
    function cmpValueText(kind, v) {
        if (v === null) return CMP_DASH;
        if (kind === 'count') return String(v);
        if (kind === 'points') return v.toFixed(1) + '%'; // the Return on COGS tile format
        return fmtCents(v);
    }
    function cmpChangeText(kind, d) {
        if (d === null) return CMP_DASH;
        if (kind === 'count') return signedFixed(d, 0, '');
        if (kind === 'points') return signedFixed(d, 1, ' pts');
        return fmtSigned(d);
    }
    function cmpCount(n) { return Number.isInteger(n) && n >= 0 ? n : 0; }

    /**
     * Comparison table rows (pure): this period, compared period, change (this minus compared) and change % (change divided
     * by the absolute compared figure). Costs are positive amounts. Orders and units come from summarizeOrders; the five
     * headline measures from kpiValues (the tiles' own formula). Change % is a dash when the compared figure is 0 or a side
     * has no value; Return on COGS changes are percentage points with no %.
     * @param {Object} curSums - summarizeOrders of the shown scope (the headline).
     * @param {Object} cmpSums - summarizeOrders of the compared scope.
     * @returns {{rows:{key:string, label:string, kind:string, cur:?number, cmp:?number, change:?number, pct:?number,
     *   curText:string, cmpText:string, changeText:string, pctText:string}[], feeNote:string}}
     */
    function compareRows(curSums, cmpSums) {
        const a = cmpMeasures(curSums);
        const b = cmpMeasures(cmpSums);
        const rows = CMP_ROWS.map(function (row) {
            const cur = a[row.key];
            const cmp = b[row.key];
            const change = cur === null || cmp === null ? null : noNegZero(cur - cmp);
            const pct = row.kind === 'points' || change === null || cmp === 0 ? null : noNegZero((change / Math.abs(cmp)) * 100);
            return {
                key: row.key, label: row.label, kind: row.kind, cur: cur, cmp: cmp, change: change, pct: pct,
                curText: cmpValueText(row.kind, cur), cmpText: cmpValueText(row.kind, cmp),
                changeText: cmpChangeText(row.kind, change), pctText: pct === null ? CMP_DASH : signedFixed(pct, 1, '%')
            };
        });
        const fa = cmpCount(curSums.feeOrderCount); const fb = cmpCount(cmpSums.feeOrderCount);
        const feeNote = fa > 0 || fb > 0
            ? 'Fees: ' + fa + ' of ' + cmpCount(curSums.orderCount) + ' orders estimated this period, ' + fb + ' of ' + cmpCount(cmpSums.orderCount) + CMP_TEXT.feesTail
            : '';
        return { rows: rows, feeNote: feeNote };
    }

    /** "<lead> (<fixed label>): YYYY-MM-DD to YYYY-MM-DD, N days" from a validated window. */
    function cmpWindowLine(lead, label, w) {
        const n = spanDays(w.from, w.to);
        return lead + ' (' + label + '): ' + dateKeyText(w.from) + ' to ' + dateKeyText(w.to) + ', ' + n + (n === 1 ? ' day' : ' days');
    }

    /**
     * What the COMPARE PERIODS panel shows (pure). Order of checks: no journal (loading), no result (error), a fixed notice
     * (unavailable: alltime, datefilter, outside), anything malformed (error), no orders in the compared window (empty: the
     * sentence names the two validated dates, the window lines stay), else success. Texts come from CMP_TEXT only.
     * @param {{ready:boolean, result:?Object, table:?Object, range:string, mode:string}} input
     * @returns {{kind:('loading'|'error'|'unavailable'|'empty'|'success'), text:string, windows?:{current:string, compared:string},
     *   rows?:Array, note?:string}}
     */
    function comparePanelView(input) {
        const p = input || {};
        const error = { kind: 'error', text: CMP_TEXT.error };
        if (!p.ready) return { kind: 'loading', text: CMP_TEXT.updating };
        const r = p.result;
        if (!r) return error;
        if (r.ok !== true) return CMP_UNAVAILABLE.has(r.reason) ? { kind: 'unavailable', text: CMP_TEXT[r.reason] } : error;
        const w = r.windows;
        const rangeOk = p.range !== 'all' && RANGE_SET.has(p.range);
        if (!rangeOk || !w || !w.current || !w.compared || !r.sums ||
            !isValidCustom(w.current.from, w.current.to) || !isValidCustom(w.compared.from, w.compared.to)) return error;
        const lines = {
            current: cmpWindowLine('This period', RANGE_LABEL[p.range], w.current),
            compared: cmpWindowLine('Compared', CMP_MODE_LABEL[p.mode === 'yoy' ? 'yoy' : 'prev'], w.compared)
        };
        if (r.sums.orderCount === 0) {
            return { kind: 'empty', text: CMP_TEXT.emptyLead + dateKeyText(w.compared.from) + ' and ' + dateKeyText(w.compared.to) + CMP_TEXT.emptyTail, windows: lines };
        }
        const t = p.table;
        if (!t || !Array.isArray(t.rows) || t.rows.length !== CMP_ROWS.length) return error;
        return { kind: 'success', text: '', windows: lines, rows: t.rows, note: CMP_TEXT.note + (t.feeNote ? ' ' + t.feeNote : '') };
    }

    /** Text and visibility of one panel line (an empty text hides it). */
    function setCmpLine(node, text) {
        if (!node) return;
        node.hidden = !text;
        node.textContent = text || '';
    }

    /** aria-pressed on the two static mode buttons (allowlisted values only; no attribute is written from data). */
    function paintCompareModes(mode) {
        const box = refs && refs['cmp-modes'];
        if (!box) return;
        box.querySelectorAll('[data-pf-cmode]').forEach(function (b) {
            b.setAttribute('aria-pressed', b.getAttribute('data-pf-cmode') === mode ? 'true' : 'false');
        });
    }

    /** Shows one fixed message instead of the window lines and the table (old figures are cleared). */
    function paintCompareUnavailable(text) {
        if (!refs) return;
        if (refs['cmp-wrap']) refs['cmp-wrap'].hidden = true;
        if (refs['cmp-rows']) refs['cmp-rows'].replaceChildren();
        setCmpLine(refs['cmp-win-cur'], '');
        setCmpLine(refs['cmp-win-cmp'], '');
        setCmpLine(refs['cmp-note'], '');
        if (refs['cmp-msg']) { refs['cmp-msg'].hidden = false; refs['cmp-msg'].textContent = text; }
    }

    /** Closed: hidden and collapsed, no work. Open: paints exactly what comparePanelView decides for the current scope. */
    function renderComparePanel() {
        if (!refs || !refs['cmp-panel']) return;
        const open = !!(state && state.cmpOpen);
        refs['cmp-panel'].hidden = !open;
        if (refs['cmp-open']) refs['cmp-open'].setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) return;
        const mode = CMP_MODE_SET.has(state.cmpMode) ? state.cmpMode : 'prev';
        paintCompareModes(mode);
        if (!journal || !view) { paintCompareUnavailable(buildErrorMessage ? CMP_TEXT.journal : CMP_TEXT.updating); return; }
        let result;
        let table = null;
        try {
            const windows = periodWindows(state.range, mode, view.now, { from: state.from, to: state.to });
            result = comparePeriod(journal.orders, {
                range: state.range, from: state.from, to: state.to, mode: mode, parsed: view.parsed,
                flag: state.flag, dim: state.group, gsel: state.gsel, windows: windows
            }, view.now);
            // "This period" is the headline's own totals (view.sums), never recomputed.
            if (result.ok) table = compareRows(view.sums, result.sums);
        } catch (_e) {
            result = null; // comparePanelView turns a missing result into the Error state
            table = null;
            log(CMP_FAIL_LOG, true);
        }
        const v = comparePanelView({ ready: true, result: result, table: table, range: state.range, mode: mode });
        if (v.kind !== 'success' && v.kind !== 'empty') { paintCompareUnavailable(v.text); return; }
        setCmpLine(refs['cmp-win-cur'], v.windows.current);
        setCmpLine(refs['cmp-win-cmp'], v.windows.compared);
        if (v.kind === 'empty') {
            if (refs['cmp-wrap']) refs['cmp-wrap'].hidden = true;
            if (refs['cmp-rows']) refs['cmp-rows'].replaceChildren();
            setCmpLine(refs['cmp-note'], '');
            if (refs['cmp-msg']) { refs['cmp-msg'].hidden = false; refs['cmp-msg'].textContent = v.text; }
            return;
        }
        if (!refs['cmp-rows'] || !refs['cmp-wrap']) return;
        const frag = window.document.createDocumentFragment();
        CMP_ROWS.forEach(function (row, i) {
            const r = v.rows[i];
            const tr = el('tr');
            const head = el('th', null, row.label);
            head.scope = 'row';
            head.setAttribute('data-pf-crow', row.key);
            tr.appendChild(head);
            [r.curText, r.cmpText, r.changeText, r.pctText].forEach(function (t) { tr.appendChild(el('td', 'pf-num', t)); });
            frag.appendChild(tr);
        });
        refs['cmp-rows'].replaceChildren(frag);
        setCmpLine(refs['cmp-msg'], '');
        setCmpLine(refs['cmp-note'], v.note);
        refs['cmp-wrap'].hidden = false;
    }

    /** Collapses the panel on open (like resetTaxPanel): hidden, button collapsed, Previous period pressed, no old rows. */
    function resetComparePanel() {
        if (!refs) return;
        if (refs['cmp-panel']) refs['cmp-panel'].hidden = true;
        if (refs['cmp-open']) refs['cmp-open'].setAttribute('aria-expanded', 'false');
        paintCompareModes('prev');
        if (refs['cmp-wrap']) refs['cmp-wrap'].hidden = true;
        if (refs['cmp-rows']) refs['cmp-rows'].replaceChildren();
    }

    /** Close button, a second press of the open button, and the Escape ladder: collapse and return focus to the open button. */
    function closeComparePanel() {
        state.cmpOpen = false;
        renderComparePanel();
        if (refs && refs['cmp-open']) refs['cmp-open'].focus({ preventScroll: true });
    }

    // ---- SAVED VIEWS panel (Phase 3 Batch 5, docs/plans/feat-profit-forensicz-phase-3-pass5.md). Built with el() / textContent
    //      only. A view name and its saved search text are browser-storage text: they reach the page only as text nodes and as
    //      the value of aria-label on nodes built here; a view is addressed by its integer index (data-pf-vidx), never by name. ----

    /**
     * Text and visibility of one SAVED VIEWS line (an empty text hides it).
     * @param {?Element} node - the line element (may be missing in old markup).
     * @param {string} text - fixed text, or a fixed sentence around a cleaned view name.
     */
    function setViewsLine(node, text) {
        if (!node) return;
        node.hidden = !text;
        node.textContent = text || '';
    }

    /**
     * The status line for the last SAVED VIEWS action (role="status").
     * @param {string} text - empty clears and hides it.
     */
    function setViewsMsg(text) {
        setViewsLine(refs && refs['views-msg'], text);
    }

    /** Moves keyboard focus to the panel title (after opening, and after a Delete removed the pressed button). */
    function focusViewsTitle() {
        const title = dlg ? dlg.querySelector('#pfViewsTitle') : null;
        if (title) title.focus({ preventScroll: true });
    }

    /** Reads browser storage into viewsCache / viewsOk (a read that throws is the Error state; a corrupt blob is Empty). */
    function readViewsIntoCache() {
        const r = loadViews();
        viewsOk = r.ok;
        viewsCache = r.views;
    }

    /**
     * Integer index of a row button's data-pf-vidx, bounds-checked against the shown list; -1 for anything else
     * (missing, negative, fractional, text, out of range, or not an element).
     * @param {*} el_ - the clicked element passed by the delegator.
     * @returns {number}
     */
    function viewIndexOf(el_) {
        const raw = el_ && typeof el_.getAttribute === 'function' ? el_.getAttribute('data-pf-vidx') : null;
        if (typeof raw !== 'string' || !/^\d{1,3}$/.test(raw)) return -1;
        const idx = parseIdx(raw);
        return idx >= 0 && idx < viewsCache.length ? idx : -1;
    }

    /**
     * Runs a browser-storage write behind the UI mutex (typeof-guarded: without the helper the write runs directly).
     * @param {string|Element|null} target - button id or element for executeWithButtonAction.
     * @param {string} busyText - label while running.
     * @param {string} doneText - label after success.
     * @param {function(): Promise<void>} run - throws when the write failed.
     * @returns {Promise<boolean>} true when run completed without throwing.
     */
    function runViewsMutex(target, busyText, doneText, run) {
        let p;
        try {
            p = typeof window.executeWithButtonAction === 'function' ? window.executeWithButtonAction(target, busyText, doneText, run) : run();
        } catch (e) {
            p = Promise.reject(e);
        }
        return Promise.resolve(p).then(function () { return true; }, function () { return false; });
    }

    /**
     * Closed: hidden and collapsed, no work. Open: paints the state viewsPanelView decides for the last read of storage
     * (Error hides the form and the list; Empty shows the form; Success lists each view with Apply and Delete).
     */
    function renderViewsPanel() {
        if (!refs || !refs['views-panel']) return;
        const open = !!(state && state.viewsOpen);
        refs['views-panel'].hidden = !open;
        if (refs['views-open']) refs['views-open'].setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) return;
        const v = viewsPanelView({ ok: viewsOk, views: viewsCache });
        const form = refs['views-form'];
        const list = refs['views-list'];
        const line = refs['views-state'];
        if (form) form.hidden = v.kind === 'error';
        if (v.kind !== 'success') {
            if (list) { list.replaceChildren(); list.hidden = true; }
            if (line) { line.hidden = false; line.textContent = v.text; }
            return;
        }
        setViewsLine(line, '');
        if (!list) return;
        const frag = window.document.createDocumentFragment();
        viewsCache.forEach(function (view, i) {
            const li = el('li', 'pf-vrow');
            const text = el('div', 'pf-vtext');
            text.appendChild(el('b', null, view.name));
            text.appendChild(el('small', null, savedViewSummary(view)));
            li.appendChild(text);
            const actions = el('div', 'pf-actions');
            const apply = el('button', 'btn-blue', 'Apply');
            apply.type = 'button';
            apply.setAttribute('data-click', 'click_pfViewApply');
            apply.setAttribute('data-pf-vidx', String(i));
            apply.setAttribute('aria-label', VIEW_TEXT.applyLabel + view.name);
            const del = el('button', 'btn-red', 'Delete');
            del.type = 'button';
            del.setAttribute('data-click', 'click_pfViewDelete');
            del.setAttribute('data-pf-vidx', String(i));
            del.setAttribute('aria-label', VIEW_TEXT.deleteLabel + view.name);
            actions.appendChild(apply);
            actions.appendChild(del);
            li.appendChild(actions);
            frag.appendChild(li);
        });
        list.replaceChildren(frag);
        list.hidden = false;
    }

    /** Collapses the panel on every dialog open (like resetComparePanel): hidden, button collapsed, name box and messages cleared. */
    function resetViewsPanel() {
        if (!refs) return;
        if (state) state.viewsOpen = false;
        viewsBusy = false;
        if (refs['views-panel']) refs['views-panel'].hidden = true;
        if (refs['views-open']) refs['views-open'].setAttribute('aria-expanded', 'false');
        if (refs['views-name']) refs['views-name'].value = '';
        setViewsMsg('');
        setViewsLine(refs['views-state'], '');
        if (refs['views-list']) refs['views-list'].replaceChildren();
    }

    /** Close button, a second press of the open button, the Escape ladder and Apply: collapse and return focus to the open button. */
    function closeViewsPanel() {
        state.viewsOpen = false;
        renderViewsPanel();
        if (refs && refs['views-open']) refs['views-open'].focus({ preventScroll: true });
    }

    /**
     * Save view: cleans the name, applies a pending typed search (flushSearch, as Export and Print do), captures the scope
     * controls (never the drill), re-reads storage and upserts by name. Name and 20-view checks run before the mutex, so a
     * refusal never shows "Saved!"; a failed browser write throws inside the mutex and shows the fixed message.
     * @returns {Promise<boolean>} true when the view was stored.
     */
    function saveCurrentView() {
        const input = refs['views-name'];
        const name = cleanViewName(input ? input.value : '');
        if (!name) {
            setViewsMsg(VIEW_TEXT.noName);
            if (input) input.focus({ preventScroll: true });
            return Promise.resolve(false);
        }
        flushSearch();
        const view = captureView(state, name);
        if (!view) { setViewsMsg(VIEW_TEXT.noName); return Promise.resolve(false); }
        readViewsIntoCache();
        if (!viewsOk) { renderViewsPanel(); return Promise.resolve(false); }
        const up = upsertView(viewsCache, view);
        if (up.full) {
            renderViewsPanel();
            setViewsMsg(VIEW_TEXT.full);
            return Promise.resolve(false);
        }
        const drilled = !!state.gsel;
        viewsBusy = true;
        const run = async function () {
            if (!saveViews(up.list)) throw new Error('Not stored');
            viewsCache = up.list;
            if (input) input.value = '';
            renderViewsPanel();
            setViewsMsg(VIEW_TEXT.savedLead + view.name + (up.replaced ? VIEW_TEXT.savedReplaced : VIEW_TEXT.savedEnd) + (drilled ? ' ' + VIEW_TEXT.drill : ''));
        };
        return runViewsMutex('pfViewSaveBtn', 'Saving...', 'Saved!', run).then(function (ok) {
            viewsBusy = false;
            if (!ok) { renderViewsPanel(); setViewsMsg(VIEW_TEXT.writeFail); }
            return ok;
        });
    }

    /**
     * Apply: sets exactly the controls the buttons set (same order and checks as applyResume), cancels a pending typed
     * search first, resets the drill and the Custom panel, then repaints once. Never writes the lens/sort preference and
     * never touches the Tax or Compare panels (renderAll repaints them).
     * @param {number} idx - bounds-checked index into viewsCache.
     * @returns {boolean} true when applied.
     */
    function applySavedView(idx) {
        if (!ready()) { setViewsMsg(VIEW_TEXT.wait); return false; }
        const v = sanitizeView(viewsCache[idx]);
        if (!v) return false;
        window.clearTimeout(searchTimer);
        state.q = v.q;
        refs.search.value = state.q;
        state.range = v.range;
        state.from = v.from;
        state.to = v.to;
        resetRangePanel();
        state.flag = v.flag;
        state.focus = v.focus;
        state.group = v.group;
        state.sort = { key: v.sort.key, dir: v.sort.dir };
        state.lens = v.lens;
        state.gsel = null;
        state.viewsOpen = false;
        renderViewsPanel();
        renderAll();
        setStatus('info', VIEW_TEXT.appliedLead + v.name + VIEW_TEXT.quoteEnd, false);
        if (v.group === 'state' && !shipStatesReady()) refreshMissingShipStates(false);
        if (refs['views-open']) refs['views-open'].focus({ preventScroll: true });
        return true;
    }

    /**
     * Delete: removes the view at idx (by position, so two views with the same name delete independently) behind the
     * UI mutex; the list repaints at once and focus moves to the panel title (the pressed button is gone).
     * @param {number} idx - bounds-checked index into viewsCache.
     * @param {?Element} btn - the pressed Delete button (label Deleting... then Deleted!).
     * @returns {Promise<boolean>} true when the shorter list was stored.
     */
    function deleteSavedView(idx, btn) {
        const target = viewsCache[idx];
        if (!target) return Promise.resolve(false);
        const name = target.name;
        const next = viewsCache.filter(function (_v, i) { return i !== idx; });
        viewsBusy = true;
        const run = async function () {
            if (!saveViews(next)) throw new Error('Not stored');
            viewsCache = next;
            renderViewsPanel();
            setViewsMsg(VIEW_TEXT.deletedLead + name + VIEW_TEXT.quoteEnd);
            focusViewsTitle();
        };
        return runViewsMutex(btn, 'Deleting...', 'Deleted!', run).then(function (ok) {
            viewsBusy = false;
            if (!ok) setViewsMsg(VIEW_TEXT.deleteFail);
            return ok;
        });
    }

    // ---- Ship-to state read (state-only; the engine decides whether a query is needed). ----

    let shipReadInFlight = null;  // the module's one pending call of window.refreshSalesOrderShipStates
    let shipRetryTimer = null;    // the one trailing retry after a throttled call (cleared when the dialog closes)

    function shipStatesReady() { return window.salesOrderShipStateStatus === 'ok'; }

    /** Unique order ids of the current sales rows, keyed exactly like buildProfitJournal (blank ids skipped). */
    function currentOrderIds() {
        const rows = window.processedSalesDB;
        const ids = [];
        if (!Array.isArray(rows)) return ids;
        const seen = new Set();
        try {
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                if (!r) continue;
                const id = String(r.order_id === null || r.order_id === undefined ? '' : r.order_id);
                if (id === '' || seen.has(id)) continue;
                seen.add(id);
                ids.push(id);
            }
        } catch (_e) { /* a malformed row: pass the ids read so far (the journal build reports the fault) */ }
        return ids;
    }

    function clearShipStateRetry() {
        if (shipRetryTimer !== null) { window.clearTimeout(shipRetryTimer); shipRetryTimer = null; }
    }

    /**
     * Asks the engine to read the ship-to states if any are missing or old. When the state version moved (content
     * or status) and the dialog is open, re-renders through repaintFromFreshData. A throttled call, or a full read
     * that still leaves an order without an entry (missing > 0, e.g. its sales_orders row was written after the
     * read ran; sales_orders is not on realtime), schedules one trailing retry: after retryAfterMs when given
     * (capped at 60 s), else after 20 s (the engine's throttle window). The retry itself never schedules another;
     * closing the dialog cancels it. Never rejects; one call in flight at a time.
     * @param {boolean} fromRetry - true for the trailing retry.
     * @returns {Promise<*>}
     */
    function refreshMissingShipStates(fromRetry) {
        if (shipReadInFlight) return shipReadInFlight;
        if (typeof window.refreshSalesOrderShipStates !== 'function') return Promise.resolve(null);
        const before = shipStateVersion();
        let call;
        try {
            call = Promise.resolve(window.refreshSalesOrderShipStates(undefined, currentOrderIds()));
        } catch (e) {
            call = Promise.resolve({ ok: false, error: e });
        }
        const done = call.then(function (res) { return res; }, function (e) { return { ok: false, error: e }; }).then(function (res) {
            shipReadInFlight = null;
            if (!isOpen()) return res;
            const wantsRetry = !!res && (res.skipped === 'throttled' || (res.ok === true && !res.skipped && Number(res.missing) > 0));
            if (!fromRetry && wantsRetry && shipRetryTimer === null) {
                const wait = Number(res.retryAfterMs);
                shipRetryTimer = window.setTimeout(function () {
                    shipRetryTimer = null;
                    if (isOpen()) refreshMissingShipStates(true);
                }, isFinite(wait) && wait > 0 ? Math.min(wait, 60000) : 20000);
            }
            if (shipStateVersion() !== before) {
                try { repaintFromFreshData(); } catch (e) { log('repaint after the ship-to state read failed: ' + (e && e.message ? e.message : 'unknown error'), true); }
            }
            return res;
        });
        shipReadInFlight = done;
        return done;
    }

    /** "Try again" while the states are not loaded: one read, the panel's button disabled until it settles. */
    function retryShipStates() {
        if (shipReadInFlight) return;
        const btn = refs && refs['tax-retry'];
        if (btn) btn.disabled = true;
        refreshMissingShipStates(false).then(function () { if (btn) btn.disabled = false; });
    }

    // ---- ledger ----

    function buildLedgerRow(o) {
        const tr = refs.tplRow.content.firstElementChild.cloneNode(true);
        tr.setAttribute('data-pf-idx', String(o.idx));
        const cells = tr.children;
        cells[0].textContent = o.date || '—';
        cells[1].textContent = o.orderId;
        cells[2].textContent = CHANNEL_LABEL[o.channel];
        cells[3].textContent = String(o.unitsKept);
        const keys = MONEY_COLS;
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const v = k === 'tax' ? o.cents.taxPassthrough : o.cents[k];
            cells[4 + i].textContent = fmtCents(v);
            if (v === 0) cells[4 + i].setAttribute('data-pf-zero', 'true');
        }
        if (o.cents.net < 0) cells[11].setAttribute('data-pf-neg', 'true');
        const fc = cells[12];
        let shown = 0;
        o.flags.forEach(function (f) {
            if (shown >= CHIP_MAX || !Object.prototype.hasOwnProperty.call(FLAG_CHIP, f)) return;
            const chip = el('span', 'pf-chip', FLAG_INFO[f].icon + ' ' + FLAG_CHIP[f]);
            chip.setAttribute('data-pf-sev', FLAG_INFO[f].sev);
            fc.appendChild(chip);
            shown++;
        });
        if (o.flags.length > shown) {
            const more = el('span', 'pf-chip', '+' + (o.flags.length - shown));
            more.setAttribute('data-pf-sev', 'info');
            more.title = (o.flags.length - shown) + ' more Red Flagz on this order. Open its X-Ray to see them all.';
            fc.appendChild(more);
        }
        if (state.focus) {
            const col = FOCUS_COL[state.focus];
            const v = col === 'units' ? o.unitsKept : (col === 'tax' ? o.cents.taxPassthrough : o.cents[col]);
            if (v === 0) tr.setAttribute('data-pf-dim', 'true');
        }
        if (state.drawerOrderId !== null && state.drawerOrderId === o.orderId) tr.setAttribute('data-pf-open', 'true');
        return tr;
    }

    function appendRows(from, to) {
        const frag = window.document.createDocumentFragment();
        const orders = journal.orders;
        for (let i = from; i < to; i++) frag.appendChild(buildLedgerRow(orders[view.ledger[i]]));
        const sentinel = refs.rows.querySelector('[data-pf-sentinel]');
        if (sentinel) refs.rows.insertBefore(frag, sentinel); else refs.rows.appendChild(frag);
    }

    function emptyRow(text, withClear) {
        const tr = el('tr', 'pf-empty-row');
        const td = el('td');
        td.colSpan = COL_ORDER.length;
        const box = el('div', 'pf-empty');
        box.appendChild(el('b', null, text));
        if (withClear) {
            const b = el('button', 'btn-ghost-base');
            b.type = 'button';
            b.setAttribute('data-click', 'click_pfClearAll');
            b.textContent = 'Clear all';
            box.appendChild(el('span', null, 'Widen the date range or clear the filters.'));
            box.appendChild(b);
        }
        td.appendChild(box);
        tr.appendChild(td);
        return tr;
    }

    function renderLedgerHead() {
        refs.shell.querySelectorAll('[data-pf-sort]').forEach(function (b) {
            const key = b.getAttribute('data-pf-sort');
            if (!SORT_SET.has(key)) return;
            const th = b.closest('th');
            const on = state.sort.key === key;
            th.setAttribute('aria-sort', on ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
            b.setAttribute('data-pf-arrow', on ? (state.sort.dir === 'asc' ? 'up' : 'down') : 'none');
        });
        refs.table.setAttribute('data-pf-focus', state.focus ? FOCUS_COL[state.focus] : 'none');
    }

    function renderTotals() {
        const c = view.sums.cents;
        const t = {
            date: 'Total', order: view.scope.length + (view.scope.length === 1 ? ' order' : ' orders'),
            channel: '', units: String(view.sums.unitsKept), charges: fmtCents(c.charges), refunds: fmtCents(c.refunds),
            tax: fmtCents(c.taxPassthrough), gross: fmtCents(c.gross), fees: fmtCents(c.fees), postage: fmtCents(c.postage),
            cogs: fmtCents(c.cogs), net: fmtCents(c.net), flags: ''
        };
        refs.table.querySelectorAll('[data-pf-total]').forEach(function (td) {
            const k = td.getAttribute('data-pf-total');
            if (Object.prototype.hasOwnProperty.call(t, k)) td.textContent = t[k];
        });
        refs.table.querySelector('tfoot').hidden = view.scope.length === 0;
    }

    function disconnectObserver() {
        if (observer) { observer.disconnect(); observer = null; }
    }

    function renderLedger() {
        disconnectObserver();
        if (renderAbort) renderAbort.abort();
        renderAbort = new window.AbortController();
        const keepScroll = refs.twrap.scrollTop;
        refs.rows.replaceChildren();
        renderLedgerHead();
        renderTotals();
        const n = view.ledger.length;
        refs.table.setAttribute('aria-busy', 'false');
        if (!journal.orders.length) {
            refs.rows.appendChild(emptyRow('No orders yet', false));
            return;
        }
        if (!n) {
            refs.rows.appendChild(emptyRow('No orders match this scope', true));
            return;
        }
        const paged = n > PAGING_THRESHOLD && typeof window.IntersectionObserver === 'function';
        pagedFrom = paged ? Math.min(PAGE_SIZE, n) : n;
        appendRows(0, pagedFrom);
        if (paged && pagedFrom < n) addSentinel(n);
        applyRoving();
        refs.twrap.scrollTop = keepScroll;
    }

    function addSentinel(total) {
        const tr = el('tr', 'pf-sentinel');
        tr.setAttribute('data-pf-sentinel', 'true');
        const td = el('td', null, 'Loading more orders…');
        td.colSpan = COL_ORDER.length;
        tr.appendChild(td);
        refs.rows.appendChild(tr);
        const signal = renderAbort.signal;
        observer = new window.IntersectionObserver(function (entriesList) {
            if (signal.aborted) return;
            if (!entriesList.some(function (e) { return e.isIntersecting; })) return;
            const next = Math.min(pagedFrom + PAGE_SIZE, total);
            appendRows(pagedFrom, next);
            pagedFrom = next;
            if (pagedFrom >= total) { disconnectObserver(); tr.remove(); }
            applyRoving();
        }, { root: refs.twrap });
        observer.observe(tr);
    }

    /** Roving tabindex: exactly one ledger row is in the tab order. */
    function applyRoving() {
        const rows = refs.rows.querySelectorAll('tr.pf-row');
        if (!rows.length) return;
        let active = null;
        if (activeRowOrderId !== null && journal.orderIndex.has(activeRowOrderId)) {
            active = refs.rows.querySelector('tr.pf-row[data-pf-idx="' + journal.orderIndex.get(activeRowOrderId) + '"]');
        }
        if (!active) active = rows[0];
        rows.forEach(function (r) { r.setAttribute('tabindex', r === active ? '0' : '-1'); });
    }

    function rowByOrderId(orderId) {
        if (!journal.orderIndex.has(orderId)) return null;
        return refs.rows.querySelector('tr.pf-row[data-pf-idx="' + journal.orderIndex.get(orderId) + '"]');
    }

    // ---- X-Ray drawer ----

    function selectedOrder() {
        if (!journal || state.drawerOrderId === null) return null;
        if (!journal.orderIndex.has(state.drawerOrderId)) return null;
        return journal.orders[journal.orderIndex.get(state.drawerOrderId)];
    }

    function renderDrawer() {
        const box = refs.xray;
        const o = selectedOrder();
        refs['ledger-main'].setAttribute('data-pf-drawer', o ? 'open' : 'closed');
        if (!o) { box.hidden = true; renderLabelSection(null); return; }
        box.hidden = false;
        refs['xr-id'].textContent = o.orderId;
        refs['xr-meta'].textContent = (o.date || 'No date') + ' · ' + CHANNEL_LABEL[o.channel] + ' · ' + o.typeKeys.join(', ');

        const pos = view.ledger.indexOf(o.idx);
        refs['xr-prev'].disabled = pos <= 0;
        refs['xr-next'].disabled = pos === -1 || pos >= view.ledger.length - 1;

        const c = o.cents;
        const mini = [
            ['Customer charges', fmtCents(c.charges)], ['Refunds', fmtSigned(c.refunds)], ['Sales tax', fmtSigned(c.taxPassthrough)],
            ['Gross revenue (ex-tax)', fmtCents(c.gross)], ['Processing fees', fmtSigned(c.fees)], ['Label postage', fmtSigned(c.postage)],
            ['COGS', fmtSigned(c.cogs)]
        ];
        if (c.residual !== 0) mini.push(['Unexplained', fmtSigned(c.residual)]);
        mini.push(['Net profit', fmtCents(c.net)]);
        const dl = refs['xr-mini'];
        dl.replaceChildren();
        mini.forEach(function (p) {
            const row = el('div', 'pf-mini-row');
            row.appendChild(el('dt', null, p[0]));
            row.appendChild(el('dd', null, p[1]));
            dl.appendChild(row);
        });

        const linesBox = refs['xr-lines'];
        linesBox.replaceChildren();
        if (!o.lines.length) {
            linesBox.appendChild(el('li', 'pf-xl-empty', 'No line items (orphan order)'));
        } else {
            o.lines.forEach(function (ln) {
                const li = refs.tplLine.content.firstElementChild.cloneNode(true);
                li.querySelector('.name').textContent = ln.recipe || ln.sku || 'Unmapped line';
                li.querySelector('.qty').textContent = '×' + ln.qty;
                li.querySelector('.type').textContent = ln.type === 'other' ? 'Other type' : ln.type;
                li.querySelector('.cogs').textContent = fmtCents(-ln.cogsCents);
                const badge = li.querySelector('.pf-badge');
                const attr = ln.cogsBasis !== 'None' ? BASIS_ATTR[ln.cogsBasis] : null;
                if (attr) { badge.textContent = ln.cogsBasis; badge.setAttribute('data-pf-basis', attr); } else { badge.remove(); }
                linesBox.appendChild(li);
            });
        }

        const entriesBox = refs['xr-entries'];
        entriesBox.replaceChildren();
        let sum = 0;
        for (let i = 0; i < journal.entries.length; i++) {
            const e = journal.entries[i];
            if (e.orderIdx !== o.idx) continue;
            sum += e.cents;
            if (e.bucket === 'RESIDUAL' && e.cents === 0) continue;
            const li = refs.tplEntry.content.firstElementChild.cloneNode(true);
            li.querySelector('.sign').textContent = e.cents > 0 ? '+' : (e.cents < 0 ? '−' : '=');
            li.querySelector('.label').textContent = BUCKET_LABEL[e.bucket] + (e.lineIdx >= 0 && o.lines[e.lineIdx] ? ' · ' + (o.lines[e.lineIdx].recipe || o.lines[e.lineIdx].sku) : '');
            li.querySelector('.amount').textContent = fmtSigned(e.cents);
            const badge = li.querySelector('.pf-badge');
            const attr = BASIS_ATTR[e.basis];
            if (attr) { badge.textContent = e.basis; badge.setAttribute('data-pf-basis', attr); } else { badge.remove(); }
            if (e.note) li.title = e.note;
            entriesBox.appendChild(li);
        }
        const ok = sum === o.engineNetCents && c.residual === 0;
        const check = refs['xr-check'];
        check.setAttribute('data-pf-tone', ok ? 'ok' : 'warn');
        check.textContent = ok
            ? '✓ The journal adds up to ' + fmtCents(sum) + ', matching the engine net. Residual $0.00.'
            : '! The journal shows ' + fmtSigned(c.residual) + ' that the engine counted but no line explains. Engine net ' + fmtCents(o.engineNetCents) + '.';

        const fl = refs['xr-flags'];
        fl.replaceChildren();
        o.flags.forEach(function (f) {
            const li = el('li', 'pf-xflag');
            li.setAttribute('data-pf-sev', FLAG_INFO[f].sev);
            li.appendChild(el('span', 'pf-ricon', FLAG_INFO[f].icon));
            li.appendChild(el('span', null, FLAG_INFO[f].title));
            fl.appendChild(li);
        });
        refs['xr-flags-wrap'].hidden = o.flags.length === 0;
        renderLabelSection(o);
    }

    // ---- X-Ray "Label cost" box (B4e). textContent only, fixed templates only. ----

    function labelNowText(o) {
        const cost = 0 - o.cents.postage;
        if (cost > 0) {
            const key = o.postageSource || 'not_recorded';
            let src;
            if (key === 'mixed') src = 'Source: more than one';
            else if (LABEL_LOCKED_KEYS.has(key)) src = postageSourceText(key) + ' (locked here)';
            else src = postageSourceText(key);
            return 'On file: ' + fmtCents(cost) + '. ' + src + '.';
        }
        if (o.postageSource === 'not_required') return 'Marked: no label was needed.';
        if (o.basis.postage === 'Missing') return 'No label cost on file. This order shipped, so it is flagged.';
        return 'No label cost on file.';
    }

    function applyLabelBusy() {
        if (!refs) return;
        ['xr-label-amount', 'xr-label-save', 'xr-label-none'].forEach(function (k) { if (refs[k]) refs[k].disabled = labelBusy; });
        if (refs['xr-label-wrap']) refs['xr-label-wrap'].setAttribute('aria-busy', labelBusy ? 'true' : 'false');
    }

    function paintLabelNote() {
        const msg = refs && refs['xr-label-msg'];
        if (!msg) return;
        const show = !!labelNote && labelShownOrderId !== null && labelNote.orderId === labelShownOrderId;
        msg.hidden = !show;
        msg.textContent = show ? labelNote.text : '';
        if (show) msg.setAttribute('data-pf-tone', labelNote.tone); else msg.removeAttribute('data-pf-tone');
    }

    function setLabelNote(orderId, tone, text) {
        labelNote = { orderId: orderId, tone: tone === 'warn' ? 'warn' : 'ok', text: String(text) };
        paintLabelNote();
    }

    /** Shows the box for the open order; an order change (Prev/Next/close) clears the typed amount and the message. */
    function renderLabelSection(o) {
        if (!refs || !refs['xr-label-wrap']) return;
        const input = refs['xr-label-amount'];
        const orderId = o ? o.orderId : null;
        if (orderId !== labelShownOrderId) {
            labelShownOrderId = orderId;
            if (input) { input.value = ''; input.removeAttribute('aria-invalid'); }
            if (labelNote && labelNote.orderId !== orderId) labelNote = null;
        }
        refs['xr-label-wrap'].hidden = !o;
        if (o && refs['xr-label-now']) refs['xr-label-now'].textContent = labelNowText(o);
        paintLabelNote();
        applyLabelBusy();
    }

    function renderAll() {
        if (!refs || !journal) return;
        if (refs.status.getAttribute('data-pf-kind') === 'info') setStatus(null);
        computeView();
        const drillDropped = reresolveDrill();
        renderHeadline();
        renderScopeControls();
        renderCrumbs();
        renderLenses();
        renderReceipt();
        renderWalk();
        renderFlags();
        renderPivot();
        renderTaxPanel();
        renderComparePanel();
        renderLedger();
        if (drillDropped) setStatus('info', drillDropped === 'folded' ? DRILL_FOLDED_TEXT : 'The group you had selected is no longer in this scope, so it was cleared.', false);
        if (state.drawerOrderId !== null && !journal.orderIndex.has(state.drawerOrderId)) {
            state.drawerOrderId = null;
            setStatus('info', 'The order you had open is no longer in the ledger, so the X-Ray was closed.', false);
        }
        renderDrawer();
    }

    /** Fallback tiles from window.salesEngineTotals when the journal could not be built (Error state). */
    function renderFallbackTiles() {
        const t = window.salesEngineTotals;
        refs.shell.querySelectorAll('.pf-lens').forEach(function (b) {
            const key = b.getAttribute('data-pf-lens');
            const v = b.querySelector('.pf-value');
            const n = b.querySelector('.pf-note');
            if (!t) { v.textContent = '--'; n.textContent = ''; return; }
            const net = Number(t.net) || 0; const cogs = Number(t.cogs) || 0; const kept = Number(t.unitsKept) || 0;
            const gross = typeof t.grossExTax === 'number' ? t.grossExTax : (Number(t.captured) || 0);
            const map = { gross: fmtCents(toCents(gross)), net: fmtCents(toCents(net)), roc: cogs > 0 ? ((net / cogs) * 100).toFixed(1) + '%' : '—', unit: kept > 0 ? fmtCents(toCents(net / kept)) : '—', cogs: fmtCents(toCents(cogs)) };
            v.textContent = map[key]; n.textContent = 'engine totals';
        });
    }

    function showLoading(rowCount) {
        refs.shell.setAttribute('aria-busy', 'true');
        setStatus('loading', 'Reconciling ' + rowCount + ' rows…', false);
        refs.table.setAttribute('aria-busy', 'true');
        if (state && state.taxOpen) paintTaxUnavailable(TAX_TEXT.updating, false);
        if (state && state.cmpOpen) paintCompareUnavailable(CMP_TEXT.updating);
    }

    function finishBuild() {
        buildTimer = null;
        refs.shell.setAttribute('aria-busy', 'false');
        try {
            journal = getJournal();
            buildErrorMessage = '';
        } catch (e) {
            journal = null;
            buildErrorMessage = e && e.message ? String(e.message) : 'unknown error';
            log('journal build failed: ' + buildErrorMessage, true);
        }
        if (!journal) {
            if (buildErrorMessage) {
                setStatus('error', 'Profit journal unavailable (' + buildErrorMessage + '). The tiles below show the engine totals.', true);
                renderFallbackTiles();
            } else {
                setStatus('loading', 'Waiting for the sales ledger to load…', true);
                renderFallbackTiles();
            }
            refs.rows.replaceChildren();
            refs.rows.appendChild(emptyRow(buildErrorMessage ? 'Ledger unavailable' : 'No orders yet', false));
            if (buildErrorMessage) { if (refs['pivot-msg']) setPivotMessage('Group-by is unavailable until the profit journal loads.'); } else paintPivotWaiting();
            // An open TAX BY STATE panel never keeps old figures beside a failed or missing journal.
            if (state && state.taxOpen) paintTaxUnavailable(buildErrorMessage ? TAX_TEXT.journal : TAX_TEXT.updating, !!buildErrorMessage);
            // Nor does an open COMPARE PERIODS panel (the status bar's Retry is the way back).
            if (state && state.cmpOpen) paintCompareUnavailable(buildErrorMessage ? CMP_TEXT.journal : CMP_TEXT.updating);
            return;
        }
        setStatus(null);
        if (resumeState && resumeState.pending) applyResume();
        renderAll();
        if (resumeState && resumeState.restoreFocus) finishResume();
        if (focusAfterBuild !== null) {
            const row = rowByOrderId(focusAfterBuild);
            focusAfterBuild = null;
            if (row) { row.setAttribute('tabindex', '0'); row.focus({ preventScroll: true }); }
        }
    }

    function startBuild() {
        const rows = window.processedSalesDB;
        const count = Array.isArray(rows) ? rows.length : 0;
        if (buildTimer !== null) { window.clearTimeout(buildTimer); buildTimer = null; }
        const memoized = Array.isArray(rows) && isJournalFresh(rows);
        if (!memoized && count > BUILD_SPINNER_ROWS) {
            showLoading(count);
            buildTimer = window.setTimeout(finishBuild, 30);
        } else {
            finishBuild();
        }
    }

    // ---------------------------------------------------------------------------------
    // Resume (Open in Sandbox round trip)
    // ---------------------------------------------------------------------------------

    function applyResume() {
        const r = resumeState;
        if (LENS_SET.has(r.lens)) state.lens = r.lens;
        if (RANGE_SET.has(r.range)) state.range = r.range;
        // Phase 2 fields, each re-validated: custom dates by calendar check, group by allowlist, drill by shape.
        if (state.range === 'custom') {
            if (isValidCustom(r.from, r.to)) { state.from = r.from; state.to = r.to; } else { state.range = 'all'; }
        }
        state.group = GROUP_SET.has(r.group) ? r.group : 'none';
        const g = r.gsel;
        state.gsel = (g && typeof g === 'object' && g.dim === state.group && state.group !== 'none' &&
            typeof g.key === 'string' && g.key.length <= GROUP_KEY_MAX)
            ? { dim: g.dim, key: g.key, label: capLabel(typeof g.label === 'string' ? g.label : '') }
            : null;
        state.q = normalizeQuery(typeof r.q === 'string' ? r.q : '');
        refs.search.value = state.q;
        state.flag = FLAG_SET.has(r.flag) ? r.flag : null;
        state.focus = FOCUS_SET.has(r.focus) ? r.focus : null;
        if (r.sort && SORT_SET.has(r.sort.key) && (r.sort.dir === 'asc' || r.sort.dir === 'desc')) state.sort = { key: r.sort.key, dir: r.sort.dir };
        state.drawerOrderId = journal.orderIndex.has(r.orderId) ? r.orderId : null;
        activeRowOrderId = state.drawerOrderId;
        r.pending = false;
        r.restoreFocus = true;
    }
    function finishResume() {
        const r = resumeState;
        resumeState = null;
        refs.twrap.scrollTop = Number(r.scrollTop) || 0;
        const row = state.drawerOrderId !== null ? rowByOrderId(state.drawerOrderId) : null;
        if (row) { row.setAttribute('tabindex', '0'); row.focus({ preventScroll: true }); }
    }

    function clearSandboxListener() {
        if (sandboxListener) { window.removeEventListener('neogleamz:sandbox-closed', sandboxListener); sandboxListener = null; }
    }

    // ---------------------------------------------------------------------------------
    // Keyboard, cancel and close handling (bound once per open)
    // ---------------------------------------------------------------------------------

    /**
     * Escape ladder (L-3), one step per press: X-Ray, then the custom-range panel, then the COMPARE PERIODS panel,
     * then the SAVED VIEWS panel, then the TAX BY STATE panel (top to bottom on the page), then the pivot drill, then
     * the search/filter text, then close the dialog.
     */
    function stepBack() {
        if (state.drawerOrderId !== null) { closeDrawer(true); return; }
        if (state.customOpen) {
            state.customOpen = false;
            setRangeMsg('');
            if (view) renderScopeControls(); else if (refs['range-panel']) refs['range-panel'].hidden = true;
            const c = refs.shell.querySelector('[data-pf-range="custom"]');
            if (c) c.focus();
            return;
        }
        if (state.cmpOpen) { closeComparePanel(); return; }
        if (state.viewsOpen) { closeViewsPanel(); return; }
        if (state.taxOpen) { closeTaxPanel(); return; }
        if (state.gsel) {
            state.gsel = null;
            if (ready()) renderAll();
            const g = refs.shell.querySelector('[data-pf-group="' + (GROUP_SET.has(state.group) ? state.group : 'none') + '"]');
            if (g) g.focus();
            return;
        }
        if (refs.search.value) {
            window.clearTimeout(searchTimer);
            refs.search.value = '';
            state.q = '';
            renderAll();
            refs.search.focus();
            return;
        }
        closeDialog();
    }

    function hasStepBack() { return state.drawerOrderId !== null || state.customOpen || !!state.cmpOpen || !!state.viewsOpen || !!state.taxOpen || !!state.gsel || !!refs.search.value; }

    function moveActiveRow(delta) {
        const rows = Array.from(refs.rows.querySelectorAll('tr.pf-row'));
        if (!rows.length) return;
        const cur = window.document.activeElement && window.document.activeElement.closest ? window.document.activeElement.closest('tr.pf-row') : null;
        let i = cur ? rows.indexOf(cur) : rows.findIndex(function (r) { return r.getAttribute('tabindex') === '0'; });
        i = Math.max(0, Math.min(rows.length - 1, (i === -1 ? 0 : i + delta)));
        rows.forEach(function (r, k) { r.setAttribute('tabindex', k === i ? '0' : '-1'); });
        const target = rows[i];
        activeRowOrderId = journal.orders[parseIdx(target.getAttribute('data-pf-idx'))].orderId;
        target.focus();
        target.scrollIntoView({ block: 'nearest' });
    }

    function onKeydown(e) {
        const plain = !(e.ctrlKey || e.metaKey || e.altKey);
        // task-engine.js binds a document-level 't'/'c' shortcut: keep plain keys inside the dialog.
        if (plain) e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            lastEscapeAt = Date.now();
            stepBack();
            return;
        }
        const tag = e.target && e.target.tagName ? e.target.tagName : '';
        const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        // Enter in the label-cost amount box presses "Save label cost" (same delegator + mutex path as a click).
        if (e.key === 'Enter' && plain && refs['xr-label-amount'] && e.target === refs['xr-label-amount']) {
            e.preventDefault();
            if (refs['xr-label-save']) refs['xr-label-save'].click();
            return;
        }
        // Enter in either custom date box presses "Apply range" (same delegator path as a click).
        if (e.key === 'Enter' && plain && e.target && (e.target === refs['range-from'] || e.target === refs['range-to'])) {
            e.preventDefault();
            if (refs['range-apply']) refs['range-apply'].click();
            return;
        }
        // Enter in the SAVED VIEWS name box presses "Save view" (same delegator + mutex path as a click).
        if (e.key === 'Enter' && plain && refs['views-name'] && e.target === refs['views-name']) {
            e.preventDefault();
            if (refs['views-save']) refs['views-save'].click();
            return;
        }
        if (e.key === '/' && !typing && plain) { e.preventDefault(); refs.search.focus(); return; }
        if (typing || !plain || !journal) return;
        const inLedger = !!(e.target && e.target.closest && e.target.closest('[data-pf-ref="twrap"]'));
        if (e.key === 'ArrowDown' && inLedger) { e.preventDefault(); moveActiveRow(1); return; }
        if (e.key === 'ArrowUp' && inLedger) { e.preventDefault(); moveActiveRow(-1); return; }
        if (e.key === 'j') { e.preventDefault(); moveActiveRow(1); return; }
        if (e.key === 'k') { e.preventDefault(); moveActiveRow(-1); return; }
        if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('pf-row')) { e.preventDefault(); e.target.click(); return; }
        if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && e.target && e.target.getAttribute && e.target.getAttribute('role') === 'tab') {
            e.preventDefault();
            const i = LENS_KEYS.indexOf(state.lens);
            const next = LENS_KEYS[(i + (e.key === 'ArrowRight' ? 1 : LENS_KEYS.length - 1)) % LENS_KEYS.length];
            setLens(next, true);
        }
    }

    function onCancel(e) {
        // Fallback for browsers that fire `cancel` instead of (or after) a prevented Escape keydown.
        if (Date.now() - lastEscapeAt < 80) { e.preventDefault(); return; }
        if (hasStepBack()) { e.preventDefault(); stepBack(); }
    }

    function onDialogClose() {
        const toSandbox = dlg.returnValue === 'sandbox';
        if (lifeAbort) { lifeAbort.abort(); lifeAbort = null; }
        if (renderAbort) { renderAbort.abort(); renderAbort = null; }
        disconnectObserver();
        window.clearTimeout(searchTimer);
        if (buildTimer !== null) { window.clearTimeout(buildTimer); buildTimer = null; }
        clearShipStateRetry();
        cancelIdleBuild();
        if (!toSandbox) { resumeState = null; clearSandboxListener(); }
        const back = triggerEl && triggerEl.isConnected ? triggerEl : null;
        triggerEl = null;
        if (!toSandbox && back && typeof back.focus === 'function') back.focus();
    }

    function closeDialog() {
        if (isOpen()) dlg.close();
    }

    function closeDrawer(focusRow) {
        const id = state.drawerOrderId;
        state.drawerOrderId = null;
        renderDrawer();
        refs.rows.querySelectorAll('tr[data-pf-open]').forEach(function (r) { r.removeAttribute('data-pf-open'); });
        if (focusRow && id !== null) {
            const row = rowByOrderId(id);
            if (row) { row.setAttribute('tabindex', '0'); row.focus({ preventScroll: true }); }
        }
    }

    // ---------------------------------------------------------------------------------
    // Public open
    // ---------------------------------------------------------------------------------

    /**
     * Launcher scope (B3.2): optional focus / range / query from a STATZ pane launcher. Every value is
     * re-validated here: focus by FOCUS_SET, range by RANGE_SET (never 'custom'), query normalized and then
     * accepted only in the exact `month:YYYY-MM` shape. Invalid values are ignored silently. Runs after the
     * search-box reset so the reset cannot erase the query; the query is only ever a plain input value.
     * Not saved to preferences.
     */
    function applyLaunchScope(o) {
        if (FOCUS_SET.has(o.focus)) {
            state.focus = o.focus;
            state.sort = { key: FOCUS_COL[o.focus], dir: defaultDir(FOCUS_COL[o.focus]) };
        }
        if (RANGE_SET.has(o.range) && o.range !== 'custom') state.range = o.range;
        if (typeof o.query === 'string') {
            const q = normalizeQuery(o.query);
            if (LAUNCH_QUERY_RE.test(q)) {
                window.clearTimeout(searchTimer);
                state.q = q;
                refs.search.value = q;
            }
        }
    }

    /**
     * Opens the PROFIT FORENSICZ dialog.
     * `focus` (walk row key), `range` (preset key, never 'custom') and `query` (`month:YYYY-MM` only) are
     * optional launcher scope, validated by applyLaunchScope and ignored on a resume open. While the dialog is
     * already open the call returns true and ignores every option.
     * @param {{lens?:string, trigger?:Element, resume?:Object, focus?:string, range?:string, query?:string}} [opts]
     * @returns {boolean} false when the dialog markup or native <dialog> support is missing (caller falls back).
     */
    window.openProfitForensicz = function (opts) {
        const o = opts || {};
        dlg = window.document.getElementById('profitForensiczModal');
        if (!dlg || typeof dlg.showModal !== 'function') return false;
        if (dlg.open) return true;
        refs = collectRefs(dlg);
        if (!refs.shell || !refs.rows || !refs.search || !refs.tplRow) return false;

        const prefs = loadPrefs();
        const resuming = !!o.resume && typeof o.resume === 'object';
        if (!resuming) { resumeState = null; clearSandboxListener(); }
        triggerEl = o.trigger && o.trigger.isConnected ? o.trigger : (window.document.activeElement || null);

        let lens = prefs.lens; let sort = prefs.sort;
        if (LENS_SET.has(o.lens) && o.lens !== prefs.lens) { lens = o.lens; sort = LENS_INFO[lens].sort; }
        else if (LENS_SET.has(o.lens)) { lens = o.lens; }
        state = freshState(lens, sort);
        activeRowOrderId = null;
        labelNote = null;
        labelShownOrderId = null;
        if (resuming) { resumeState = o.resume; resumeState.pending = true; }
        refs.search.value = '';
        refs.search.removeAttribute('aria-invalid');
        if (refs.qhint) { refs.qhint.hidden = true; refs.qhint.textContent = ''; }
        resetRangePanel();
        resetTaxPanel();
        resetComparePanel();
        resetViewsPanel();
        if (!resuming) applyLaunchScope(o);
        paintPivotWaiting();
        journal = null; view = null;

        dlg.returnValue = '';
        dlg.showModal();
        lifeAbort = new window.AbortController();
        const sig = { signal: lifeAbort.signal };
        dlg.addEventListener('keydown', onKeydown, sig);
        dlg.addEventListener('cancel', onCancel, sig);
        dlg.addEventListener('close', onDialogClose, sig);

        ensureExportButton();
        setStatus(null);
        const tab = refs.shell.querySelector('.pf-lens[data-pf-lens="' + state.lens + '"]');
        refs.shell.querySelectorAll('.pf-lens').forEach(function (b) {
            const on = b === tab;
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.setAttribute('tabindex', on ? '0' : '-1');
        });
        if (tab) tab.focus();
        // Ship-to states: the engine reads them only when not loaded, an order has no entry, or the last read is old.
        refreshMissingShipStates(false);
        startBuild();
        return true;
    };

    function ensureExportButton() {
        const existing = window.document.getElementById('pfExportBtn');
        if (!PF_EXPORT_ENABLED) { if (existing) existing.remove(); return; }
        if (existing || !refs.actions) return;
        const b = el('button', 'btn-green', 'Export CSV');
        b.id = 'pfExportBtn';
        b.type = 'button';
        b.setAttribute('data-click', 'click_pfExportCsv');
        refs.actions.insertBefore(b, refs.actions.firstChild);
    }

    // ---------------------------------------------------------------------------------
    // Delegator handlers (tokens in plan 4.4). Every attribute value is allowlist-validated.
    // ---------------------------------------------------------------------------------

    function ready() { return isOpen() && !!journal && !!view; }

    function setLens(key, focusTab) {
        if (!LENS_SET.has(key) || !state) return;
        state.lens = key;
        if (!state.focus) state.sort = { key: LENS_INFO[key].sort.key, dir: LENS_INFO[key].sort.dir };
        savePrefs(state.lens, state.sort);
        if (ready()) renderAll();
        if (focusTab) {
            const t = refs.shell.querySelector('.pf-lens[data-pf-lens="' + key + '"]');
            if (t) t.focus();
        }
    }

    window.click_pfClose = function () { closeDialog(); };
    window.click_pfLens = function (el_) {
        if (!isOpen()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-lens') : null;
        if (!LENS_SET.has(key)) return;
        setLens(key, el_.getAttribute('role') === 'tab');
    };
    window.click_pfFocus = function (el_) {
        if (!ready()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-focus') : null;
        if (!FOCUS_SET.has(key)) return;
        state.focus = state.focus === key ? null : key;
        state.sort = state.focus ? { key: FOCUS_COL[key], dir: defaultDir(FOCUS_COL[key]) } : { key: LENS_INFO[state.lens].sort.key, dir: LENS_INFO[state.lens].sort.dir };
        renderAll();
        const b = refs.shell.querySelector('.pf-wrow[data-pf-focus="' + key + '"]');
        if (b) b.focus({ preventScroll: true });
    };
    window.click_pfRange = function (el_) {
        if (!ready()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-range') : null;
        if (!RANGE_SET.has(key)) return;
        if (key === 'custom') {
            // "Custom" only opens or closes the panel; the scope changes only on a valid "Apply range".
            state.customOpen = !state.customOpen;
            setRangeMsg('');
            if (state.customOpen) {
                const on = state.range === 'custom' && isValidCustom(state.from, state.to);
                if (refs['range-from']) refs['range-from'].value = on ? dateKeyText(state.from) : '';
                if (refs['range-to']) refs['range-to'].value = on ? dateKeyText(state.to) : '';
            }
            renderScopeControls();
            if (state.customOpen && refs['range-from']) refs['range-from'].focus();
            return;
        }
        state.range = key;
        state.from = 0; state.to = 0;
        state.customOpen = false;
        setRangeMsg('');
        renderAll();
    };
    const RANGE_MSG = Object.freeze({
        blank: 'Pick both a start date and an end date.',
        invalid: 'Use real dates between 2000-01-01 and 2100-12-31.',
        reversed: 'The start date must not be after the end date.'
    });
    /** "Apply range" (L-4): any blank, impossible or reversed date changes nothing and shows a fixed message. */
    window.click_pfRangeApply = function () {
        if (!ready()) return;
        const fromEl = refs['range-from']; const toEl = refs['range-to'];
        if (!fromEl || !toEl) return;
        const rawFrom = typeof fromEl.value === 'string' ? fromEl.value.trim() : '';
        const rawTo = typeof toEl.value === 'string' ? toEl.value.trim() : '';
        if (rawFrom === '' || rawTo === '') { setRangeMsg(RANGE_MSG.blank); return; }
        const f = dateKeyFromText(rawFrom); const t = dateKeyFromText(rawTo);
        if (f === 0 || t === 0) { setRangeMsg(RANGE_MSG.invalid); return; }
        if (f > t) { setRangeMsg(RANGE_MSG.reversed); return; }
        state.range = 'custom'; state.from = f; state.to = t;
        setRangeMsg('');
        renderAll();
    };
    window.click_pfFlag = function (el_) {
        if (!ready()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-flag') : null;
        if (!FLAG_SET.has(key)) return;
        state.flag = state.flag === key ? null : key;
        renderAll();
    };
    window.click_pfRemoveScope = function (el_) {
        if (!ready()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-scope') : null;
        if (!SCOPE_SET.has(key)) return;
        if (key === 'range') { state.range = 'all'; state.from = 0; state.to = 0; resetRangePanel(); }
        else if (key === 'search') { window.clearTimeout(searchTimer); state.q = ''; refs.search.value = ''; }
        else if (key === 'flag') state.flag = null;
        else if (key === 'group') state.gsel = null;
        else { state.focus = null; state.sort = { key: LENS_INFO[state.lens].sort.key, dir: LENS_INFO[state.lens].sort.dir }; }
        renderAll();
    };
    /** Clears range (incl. custom dates), filters, flag, drill and focus; keeps the group-by choice (a view mode, like the lens). */
    window.click_pfClearAll = function () {
        if (!ready()) return;
        window.clearTimeout(searchTimer);
        state.range = 'all'; state.from = 0; state.to = 0; state.q = ''; state.flag = null; state.focus = null; state.gsel = null;
        state.sort = { key: LENS_INFO[state.lens].sort.key, dir: LENS_INFO[state.lens].sort.dir };
        refs.search.value = '';
        resetRangePanel();
        renderAll();
        refs.search.focus();
    };
    window.click_pfGroup = function (el_) {
        if (!ready()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-group') : null;
        if (!GROUP_SET.has(key)) return;
        if (key !== state.group) { state.group = key; state.gsel = null; }
        renderAll();
        // Picking State (even when already selected) reads the ship-to states again while they are not loaded.
        if (key === 'state' && !shipStatesReady()) refreshMissingShipStates(false);
    };
    /** TAX BY STATE open button: toggles the panel (a second press closes it and keeps focus on the button). */
    window.click_pfTaxOpen = function () {
        if (!isOpen() || !state) return;
        if (state.taxOpen) { closeTaxPanel(); return; }
        if (!ready()) return;
        state.taxOpen = true;
        renderTaxPanel();
        const panel = refs['tax-panel'];
        if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest' });
        const title = dlg.querySelector('#pfTaxTitle');
        if (title) title.focus({ preventScroll: true });
        if (!shipStatesReady()) refreshMissingShipStates(false);
    };
    /** TAX BY STATE Close: works with or without a journal (it is the way back from every panel state). */
    window.click_pfTaxClose = function () {
        if (!isOpen() || !state) return;
        closeTaxPanel();
    };
    /** COMPARE PERIODS open button: toggles the panel (a second press closes it and keeps focus on the button). */
    window.click_pfCompareOpen = function () {
        if (!isOpen() || !state) return;
        if (state.cmpOpen) { closeComparePanel(); return; }
        if (!ready()) return;
        state.cmpOpen = true;
        renderComparePanel();
        const panel = refs['cmp-panel'];
        if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest' });
        const title = dlg.querySelector('#pfCompareTitle');
        if (title) title.focus({ preventScroll: true });
    };
    /** COMPARE PERIODS Close: works with or without a journal (it is the way back from every panel state). */
    window.click_pfCompareClose = function () {
        if (!isOpen() || !state) return;
        closeComparePanel();
    };
    /** Previous period / Same period last year: only the allowlisted data-pf-cmode values are accepted. */
    window.click_pfCompareMode = function (el_) {
        if (!isOpen() || !state || !state.cmpOpen) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-cmode') : null;
        if (!CMP_MODE_SET.has(key)) return;
        state.cmpMode = key;
        renderComparePanel();
        if (typeof el_.focus === 'function') el_.focus({ preventScroll: true });
    };
    /** SAVED VIEWS open button: toggles the panel (a second press closes it and keeps focus on the button); opening re-reads storage. */
    window.click_pfViewsOpen = function () {
        if (!isOpen() || !state) return;
        if (state.viewsOpen) { closeViewsPanel(); return; }
        if (!ready()) return;
        state.viewsOpen = true;
        readViewsIntoCache();
        setViewsMsg('');
        renderViewsPanel();
        const panel = refs['views-panel'];
        if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest' });
        focusViewsTitle();
    };
    /** SAVED VIEWS Close: works with or without a journal (it is the way back from every panel state). */
    window.click_pfViewsClose = function () {
        if (!isOpen() || !state) return;
        closeViewsPanel();
    };
    /** Save view: ignored while a save or delete runs, or while browser storage cannot be read (the form is hidden then). */
    window.click_pfViewSave = function () {
        if (!isOpen() || !state || !state.viewsOpen || viewsBusy || !viewsOk) return;
        return saveCurrentView();
    };
    /** Apply: only the integer data-pf-vidx of a row button rides on the click (never a name). */
    window.click_pfViewApply = function (el_) {
        if (!isOpen() || !state || !state.viewsOpen || viewsBusy) return;
        const idx = viewIndexOf(el_);
        if (idx < 0) return;
        applySavedView(idx);
    };
    /** Delete: only the integer data-pf-vidx of a row button rides on the click (never a name). */
    window.click_pfViewDelete = function (el_) {
        if (!isOpen() || !state || !state.viewsOpen || viewsBusy) return;
        const idx = viewIndexOf(el_);
        if (idx < 0) return;
        return deleteSavedView(idx, el_ instanceof window.HTMLElement ? el_ : null);
    };
    /** Pivot row drill: toggles the drill for that group. Only an integer index rides on the button. */
    window.click_pfGroupRow = function (el_) {
        if (!ready() || !view || !Array.isArray(view.groups)) return;
        const idx = parseIdx(el_ && el_.getAttribute ? el_.getAttribute('data-pf-gidx') : '');
        if (idx < 0 || idx >= view.groups.length) return;
        const g = view.groups[idx];
        if (!g || g.fold || typeof g.key !== 'string' || state.group === 'none') return;
        const same = !!state.gsel && state.gsel.dim === state.group && state.gsel.key === g.key;
        state.gsel = same ? null : { dim: state.group, key: g.key, label: g.label };
        renderAll();
        // Groups come from the grouped scope, which ignores the drill, so the same index is the same group.
        const b = refs['pivot-rows'] ? refs['pivot-rows'].querySelector('[data-pf-gidx="' + idx + '"]') : null;
        if (b) b.focus({ preventScroll: true });
    };
    window.click_pfSort = function (el_) {
        if (!ready()) return;
        const key = el_ && el_.getAttribute ? el_.getAttribute('data-pf-sort') : null;
        if (!SORT_SET.has(key)) return;
        state.sort = state.sort.key === key ? { key: key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: key, dir: defaultDir(key) };
        if (state.focus && FOCUS_COL[state.focus] !== key) state.focus = null;
        savePrefs(state.lens, state.sort);
        renderAll();
        const b = refs.shell.querySelector('[data-pf-sort="' + key + '"]');
        if (b) b.focus({ preventScroll: true });
    };
    window.click_pfOpenXray = function (el_) {
        if (!ready()) return;
        const idx = parseIdx(el_ && el_.getAttribute ? el_.getAttribute('data-pf-idx') : '');
        if (idx < 0 || idx >= journal.orders.length) return;
        state.drawerOrderId = journal.orders[idx].orderId;
        activeRowOrderId = state.drawerOrderId;
        refs.rows.querySelectorAll('tr[data-pf-open]').forEach(function (r) { r.removeAttribute('data-pf-open'); });
        const row = rowByOrderId(state.drawerOrderId);
        if (row) row.setAttribute('data-pf-open', 'true');
        renderDrawer();
        refs['xr-title'].focus({ preventScroll: true });
    };
    function stepXray(delta) {
        if (!ready() || state.drawerOrderId === null) return;
        const cur = journal.orderIndex.get(state.drawerOrderId);
        const pos = view.ledger.indexOf(cur);
        const next = pos + delta;
        if (pos === -1 || next < 0 || next >= view.ledger.length) return;
        state.drawerOrderId = journal.orders[view.ledger[next]].orderId;
        activeRowOrderId = state.drawerOrderId;
        refs.rows.querySelectorAll('tr[data-pf-open]').forEach(function (r) { r.removeAttribute('data-pf-open'); });
        const row = rowByOrderId(state.drawerOrderId);
        if (row) { row.setAttribute('data-pf-open', 'true'); row.scrollIntoView({ block: 'nearest' }); }
        renderDrawer();
    }
    window.click_pfXrayPrev = function () { stepXray(-1); };
    window.click_pfXrayNext = function () { stepXray(1); };
    window.click_pfCloseXray = function () { if (ready()) closeDrawer(true); };

    // ---- Label cost save (B4e): validate, pre-check, confirm, then fresh read + compare-and-set inside the mutex ----

    function labelEngineReady() {
        return typeof window.parseLabelCostInput === 'function' && typeof window.buildOrderPostagePlan === 'function' &&
            typeof window.fetchOrderPostageRows === 'function' && typeof window.commitOrderPostagePlan === 'function' &&
            typeof window.getCachedOrderPostageRows === 'function';
    }
    function labelClient() { return typeof supabaseClient !== 'undefined' ? supabaseClient : null; }

    function labelConfirmText(plan, kind) {
        const keys = plan.confirm.oldSourceKeys;
        const phrase = keys.length > 1 ? 'from more than one source' : (LABEL_SOURCE_PHRASE[keys[0]] || LABEL_SOURCE_PHRASE.not_recorded);
        const old = fmtCents(plan.confirm.oldTotalCents);
        if (kind === 'set') return 'This order already has a label cost of ' + old + ' (' + phrase + '). Replace it with ' + fmtCents(plan.confirm.newTotalCents) + '?';
        return 'This order has a label cost of ' + old + ' (' + phrase + '). Mark it as "no label was needed" and remove that cost?';
    }

    /** Zero-refresh after a write: new processedSalesDB (journal memo miss), hub cards, PF dialog. */
    function repaintAfterLabelSave() {
        ['renderSalesTable', 'updateHubStats'].forEach(function (name) {
            if (typeof window[name] !== 'function') return;
            try { window[name](); } catch (e) { log(name + ' failed after a label cost save: ' + (e && e.message ? e.message : 'unknown error'), true); }
        });
    }

    /** Log-safe token: a short id-like string, else '?' (no markup or free text can reach the log). */
    function labelLogToken(v) {
        const s = (v === null || v === undefined) ? '' : String(v);
        return /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : '?';
    }
    const LABEL_AUDIT_MAX_ROWS = 50;

    /**
     * Audit trail for a save that wrote rows (saved, or partial): one System Log line with every planned
     * row's before-value (row id, old cost, allowlisted old source key) and whether it was written, so a
     * cleared row can be put back while the page stays open. Ids, numbers and fixed keys only. Never throws.
     */
    function logLabelBeforeValues(orderId, plan, written, total, complete) {
        try {
            const ups = (plan && Array.isArray(plan.updates)) ? plan.updates : [];
            const parts = ups.slice(0, LABEL_AUDIT_MAX_ROWS).map(function (u, i) {
                const oc = (u.oldCost === null || u.oldCost === undefined) ? 'null'
                    : (isFinite(Number(u.oldCost)) ? fmtCents(toCents(u.oldCost)) : '?');
                return labelLogToken(u.id) + ' was ' + oc + ' [' + postageSourceKey(u.oldSource) + '] ' + (i < written ? 'written' : 'NOT written');
            });
            if (ups.length > LABEL_AUDIT_MAX_ROWS) parts.push('(+' + (ups.length - LABEL_AUDIT_MAX_ROWS) + ' more not listed)');
            log('label cost before-values, order ' + orderId + ' (' + (complete ? 'saved' : 'partial') + ', ' + written + ' of ' + total + ' rows written): ' +
                parts.join('; '), !complete);
        } catch (_e) { /* the audit line is best effort; it must never break the save flow */ }
    }

    function finishLabelSave(orderId, kind, pre, outcome) {
        let tone = 'warn';
        let text;
        let changed = true;
        if (outcome.kind === 'saved') {
            const plan = outcome.plan;
            // Only siblings that held a cost count as "cleared"; zero-cost marker clears are in the audit log only.
            const cleared = plan.updates.slice(0, -1).filter(u => Math.round(Number(u.oldCost || 0) * 100) !== 0).length;
            tone = 'ok';
            text = kind === 'set'
                ? 'Saved. Label cost is now ' + fmtCents(plan.confirm.newTotalCents) + ' (entered by hand). Before: ' + fmtCents(plan.confirm.oldTotalCents) + '.'
                : 'Saved. Marked: no label was needed. Before: ' + fmtCents(plan.confirm.oldTotalCents) + '.';
            if (cleared === 1) text += ' 1 other line was cleared so the order is counted once.';
            else if (cleared > 1) text += ' ' + cleared + ' other lines were cleared so the order is counted once.';
            if (state && state.drawerOrderId === orderId && refs && refs['xr-label-amount']) {
                refs['xr-label-amount'].value = '';
                refs['xr-label-amount'].removeAttribute('aria-invalid');
            }
            log('label cost saved: order ' + orderId + ' ' + fmtCents(plan.confirm.oldTotalCents) + ' [' + (plan.confirm.oldSourceKeys.join('+') || 'none') + '] -> ' +
                fmtCents(plan.confirm.newTotalCents) + ' [' + (kind === 'set' ? 'manual' : 'not_required') + '], ' + plan.updates.length + ' row(s) written');
        } else if (outcome.kind === 'stale') {
            text = outcome.refreshed ? LABEL_MSG.stale : LABEL_MSG.stale_unrefreshed;
        } else if (outcome.kind === 'partial') {
            text = 'Part of the change was saved (' + outcome.written + ' of ' + outcome.total + ' lines). ' +
                (outcome.refreshed ? LABEL_MSG.partial_refreshed : LABEL_MSG.partial_unrefreshed);
        } else {
            changed = false;
            text = 'Could not save. Nothing was changed. The label cost on file is still ' + fmtCents(pre.confirm.oldTotalCents) + '.';
        }
        if (outcome.kind !== 'saved') {
            // The System Log gets the DB error code only (never the DB message text); full detail stays in the console.
            const code = outcome.error && outcome.error.code !== undefined && outcome.error.code !== null && outcome.error.code !== ''
                ? 'error code ' + labelLogToken(outcome.error.code) : 'no code';
            console.error('[PROFIT FORENSICZ] label cost save did not complete (' + outcome.kind + ')', outcome.error || '');
            log('label cost save for order ' + orderId + ' did not complete (' + outcome.kind + '): ' + code, true);
        }
        labelNote = { orderId: orderId, tone: tone, text: text };
        if (changed) repaintAfterLabelSave();
        if (isOpen() && journal && state) renderLabelSection(selectedOrder());
    }

    async function saveLabel(kind) {
        if (!ready() || labelBusy) return;
        const o = selectedOrder();
        if (!o) return;
        const orderId = o.orderId;
        const input = refs['xr-label-amount'];
        if (!labelEngineReady()) { setLabelNote(orderId, 'warn', LABEL_MSG.unavailable); return; }

        // 1. Validate BEFORE the mutex, so a bad amount never flashes "Saved!".
        let action = { kind: 'none' };
        if (kind === 'set') {
            const parsed = window.parseLabelCostInput(input ? input.value : '');
            if (!parsed.ok) {
                if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
                setLabelNote(orderId, 'warn', LABEL_MSG[parsed.code] || LABEL_MSG.not_number);
                return;
            }
            if (input) input.removeAttribute('aria-invalid');
            action = { kind: 'set', cents: parsed.cents };
        }
        if (window.navigator && window.navigator.onLine === false) { setLabelNote(orderId, 'warn', LABEL_MSG.offline); return; }
        const client = labelClient();
        if (!client) { setLabelNote(orderId, 'warn', LABEL_MSG.unavailable); return; }

        // 2. Pre-check against the cached rows: refusal, nothing to do, or a "Replace it?" question.
        const pre = window.buildOrderPostagePlan(window.getCachedOrderPostageRows(orderId), action);
        if (pre.refuse) { setLabelNote(orderId, 'warn', LABEL_MSG[pre.refuse.code] || LABEL_MSG.unavailable); return; }
        if (pre.noop) { setLabelNote(orderId, 'ok', LABEL_MSG.noop); return; }
        if (pre.needsConfirm && !window.confirm(labelConfirmText(pre, action.kind))) { setLabelNote(orderId, 'ok', LABEL_MSG.cancelled); return; }

        // 3. Fresh read, re-plan (must match the pre-check), then compare-and-set per row.
        labelBusy = true;
        applyLabelBusy();
        setLabelNote(orderId, 'ok', LABEL_MSG.saving);
        let outcome = null;
        const run = async function () {
            const fresh = await window.fetchOrderPostageRows(client, orderId);
            if (!fresh || fresh.error || !Array.isArray(fresh.data)) { outcome = { kind: 'failed', error: fresh && fresh.error }; throw new Error('Not saved'); }
            const plan = window.buildOrderPostagePlan(fresh.data, action);
            if (plan.refuse || plan.noop || plan.fingerprint !== pre.fingerprint || plan.targetId !== pre.targetId || (plan.needsConfirm && !pre.needsConfirm)) {
                outcome = { kind: 'stale' };
                throw new Error('Not saved');
            }
            const res = await window.commitOrderPostagePlan(client, plan);
            // Audit first, before anything else can throw (the later refresh/repaint must not lose it).
            if (res && res.written > 0) logLabelBeforeValues(orderId, plan, res.written, res.total, !!res.ok);
            if (!res || !res.ok) {
                const written = res ? res.written : 0;
                outcome = written > 0
                    ? { kind: 'partial', written: written, total: res.total, error: res.error, plan: plan }
                    : { kind: res && res.conflict ? 'stale' : 'failed', error: res ? res.error : null };
                throw new Error('Not saved');
            }
            outcome = { kind: 'saved', plan: plan };
        };
        try {
            try {
                if (typeof window.executeWithButtonAction === 'function') {
                    await window.executeWithButtonAction(kind === 'set' ? 'pfLabelSaveBtn' : 'pfLabelNoneBtn', 'Saving...', 'Saved!', run);
                } else {
                    await run();
                }
            } catch (e) {
                if (!outcome) outcome = { kind: 'failed', error: e }; // typed outcomes (incl. a completed save) are kept
            }
            if (outcome.kind === 'stale' || outcome.kind === 'partial') {
                // "Refreshed" is claimed only when the ledger reload reports ok === true.
                let refreshed = false;
                if (typeof window.refreshSalesLedger === 'function') {
                    try {
                        const rr = await window.refreshSalesLedger({ reason: 'label-cost' });
                        refreshed = !!(rr && rr.ok === true);
                    } catch (_e) { refreshed = false; /* never rejects; belt and braces */ }
                }
                outcome.refreshed = refreshed;
            }
        } finally {
            labelBusy = false;
            applyLabelBusy();
        }
        finishLabelSave(orderId, action.kind, pre, outcome);
    }

    function runLabelSave(kind) {
        return saveLabel(kind).catch(function (e) {
            labelBusy = false;
            applyLabelBusy();
            console.error('[PROFIT FORENSICZ] label cost save failed', e);
            log('label cost save failed: ' + (e && e.message ? e.message : 'unknown error'), true);
        });
    }
    window.click_pfSaveLabelCost = function () { return runLabelSave('set'); };
    window.click_pfMarkNoLabel = function () { return runLabelSave('none'); };

    window.click_pfOpenSandbox = function () {
        if (!ready()) return;
        flushSearch();
        const o = selectedOrder();
        if (!o) return;
        if (typeof window.openSandboxForOrder !== 'function') { setStatus('error', 'The Sandbox is not available on this page.', false); return; }
        const orderId = o.orderId;
        resumeState = {
            orderId: orderId, lens: state.lens, range: state.range, q: state.q, flag: state.flag, focus: state.focus,
            sort: { key: state.sort.key, dir: state.sort.dir }, scrollTop: refs.twrap.scrollTop, pending: false, restoreFocus: false,
            from: state.from, to: state.to, group: state.group,
            gsel: state.gsel ? { dim: state.gsel.dim, key: state.gsel.key, label: state.gsel.label } : null
        };
        clearSandboxListener();
        sandboxListener = function () {
            clearSandboxListener();
            const r = resumeState;
            if (!r) return;
            window.openProfitForensicz({ resume: r });
        };
        window.addEventListener('neogleamz:sandbox-closed', sandboxListener);
        dlg.close('sandbox');
        window.openSandboxForOrder(orderId);
    };

    window.click_pfCopySummary = function () {
        if (!ready()) return;
        const o = selectedOrder();
        if (!o) return;
        const lines = ['Order ' + o.orderId + ' · ' + (o.date || 'no date') + ' · ' + CHANNEL_LABEL[o.channel] + ' · ' + o.typeKeys.join(', ')];
        journal.entries.forEach(function (e) {
            if (e.orderIdx !== o.idx || (e.bucket === 'RESIDUAL' && e.cents === 0)) return;
            lines.push(BUCKET_LABEL[e.bucket] + ': ' + fmtSigned(e.cents) + ' [' + e.basis + ']');
        });
        lines.push('Net profit: ' + fmtCents(o.cents.net));
        const text = lines.join('\n');
        try {
            window.navigator.clipboard.writeText(text).then(
                function () { setStatus('info', 'Copied the summary for this order.', false); },
                function () { setStatus('error', 'The browser blocked the clipboard.', false); }
            );
        } catch (_e) {
            setStatus('error', 'The clipboard is not available here.', false);
        }
    };

    /** Shared by the status-bar Retry and the TAX BY STATE "Try again": rebuild, and read the states again if they are not loaded. */
    window.click_pfRetry = function () {
        if (!isOpen()) return;
        // The rebuild and the state read disable or hide the TAX BY STATE "Try again": keep keyboard focus in the panel.
        if (refs && refs['tax-retry'] && document.activeElement === refs['tax-retry']) {
            const title = dlg && dlg.querySelector('#pfTaxTitle');
            if (title) title.focus({ preventScroll: true });
        }
        const rows = window.processedSalesDB;
        if (Array.isArray(rows)) journalMemo.delete(rows);
        setStatus(null);
        startBuild();
        if (!shipStatesReady()) retryShipStates();
    };

    let searchPending = '';
    window.input_pfSearch = function (el_) {
        if (!isOpen()) return;
        searchPending = el_ && typeof el_.value === 'string' ? el_.value : '';
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(function () {
            state.q = normalizeQuery(searchPending);
            if (ready()) renderAll();
        }, 150);
    };
    /** Applies typed-but-pending search text now (a click inside the 150 ms debounce must use the new scope). */
    function flushSearch() {
        if (!refs || !refs.search || !state) return;
        window.clearTimeout(searchTimer);
        const q = normalizeQuery(refs.search.value);
        if (q !== state.q) {
            state.q = q;
            if (ready()) renderAll();
        }
    }
    /**
     * D-5: Export and Print pause while a search filter is invalid (an unapplied piece could make an
     * accountant think the file is filtered). Flushes a pending search first.
     */
    function outputAllowed() {
        flushSearch();
        if (view && view.parsed && view.parsed.invalid.length > 0) {
            setStatus('info', 'Fix or remove the highlighted search filter first.', false);
            refs.search.focus();
            return false;
        }
        return true;
    }
    /** True when the listed orders are anything other than plain, unfiltered All time (group-by or focus alone do not count). */
    function isFilteredScope() {
        return state.range !== 'all' || state.q !== '' || !!state.flag || !!(view && view.drill);
    }

    // ---------------------------------------------------------------------------------
    // Export CSV (behind PF_EXPORT_ENABLED) and Print P&L
    // ---------------------------------------------------------------------------------

    function downloadCsv() {
        const csv = '\uFEFF' + buildCsv(journal, view.ledger);
        const blob = new window.Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = window.URL.createObjectURL(blob);
        const a = window.document.createElement('a');
        a.href = url;
        a.download = csvFileName(new Date(), isFilteredScope());
        window.document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(function () { window.URL.revokeObjectURL(url); }, 1000);
    }

    window.click_pfExportCsv = async function () {
        if (!PF_EXPORT_ENABLED || !ready()) return;
        if (!outputAllowed()) return;
        const run = async function () {
            try { downloadCsv(); } catch (e) { setStatus('error', 'Export failed: ' + (e && e.message ? e.message : 'unknown error'), false); throw e; }
        };
        if (typeof window.executeWithButtonAction === 'function') {
            try { await window.executeWithButtonAction('pfExportBtn', 'Exporting...', 'Exported!', run); } catch (_e) { /* already shown in the status region */ }
        } else {
            try { await run(); } catch (_e) { /* already shown in the status region */ }
        }
    };

    const PRINT_HEAD = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Profit Forensicz</title>' +
        '<style>body{font-family:Arial,sans-serif;padding:20px;color:#0f172a}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #e2e8f0;padding-bottom:4px}' +
        'p{font-size:12px;color:#475569;margin:2px 0}table{width:100%;border-collapse:collapse;font-size:11px}th,td{padding:4px 6px;border:1px solid #cbd5e1;text-align:left}' +
        'th{background:#f1f5f9}td.n,th.n{text-align:right;font-family:Consolas,monospace}tfoot td{font-weight:bold;background:#f8fafc}</style></head><body>';

    function th(text, num) { const e = el('th', num ? 'n' : null, text); e.scope = 'col'; return e; }
    function td(text, num) { return el('td', num ? 'n' : null, text); }

    function buildPrintBody() {
        const root = el('div');
        const s = view.sums; const c = s.cents;
        root.appendChild(el('h1', null, 'PROFIT FORENSICZ - P&L'));
        let scopeText = rangeText(state) + ' · ' + view.scope.length + ' of ' + journal.orders.length + ' orders';
        if (state.q) scopeText += ' · search "' + state.q + '"';
        if (state.flag) scopeText += ' · flag: ' + FLAG_INFO[state.flag].title;
        if (view.drill) scopeText += ' · Group: ' + GROUP_NAME[state.group] + ' ' + state.gsel.label;
        root.appendChild(el('p', null, scopeText));
        root.appendChild(el('p', null, 'Generated ' + new Date().toLocaleString() + '. Fees are estimates; the ledger totals row equals the bridge.'));

        root.appendChild(el('h2', null, 'Penny Bridge'));
        const walk = el('table');
        const wb = el('tbody');
        const rowsDef = [['Customer charges', c.charges], ['Refunds and concessions', c.refunds], ['Sales tax (pass-through)', c.taxPassthrough], ['Gross revenue (ex-tax)', c.gross], ['Processing fees', c.fees], ['Label postage', c.postage], ['COGS (frozen at sale)', c.cogs]];
        if (c.residual !== 0) rowsDef.push(['Unexplained', c.residual]);
        rowsDef.push(['Net profit', c.net]);
        rowsDef.forEach(function (r) { const tr = el('tr'); tr.appendChild(td(r[0], false)); tr.appendChild(td(fmtCents(r[1]), true)); wb.appendChild(tr); });
        walk.appendChild(wb);
        root.appendChild(walk);

        root.appendChild(el('h2', null, 'Red Flagz'));
        const ft = el('table'); const fb = el('tbody');
        FLAG_KEYS.forEach(function (k) { const tr = el('tr'); tr.appendChild(td(FLAG_INFO[k].title, false)); tr.appendChild(td(String(s.flagCounts[k]), true)); fb.appendChild(tr); });
        ft.appendChild(fb);
        root.appendChild(ft);

        if (state.group !== 'none' && GROUP_SET.has(state.group) && Array.isArray(view.groups) && view.groups.length) {
            root.appendChild(el('h2', null, 'Group by ' + GROUP_NAME[state.group]));
            const pt = el('table'); const ph = el('thead'); const phr = el('tr');
            phr.appendChild(th('Group', false));
            ['Orders', 'Units', 'Charges', 'Refunds', 'Tax', 'Gross', 'Fees', 'Postage', 'COGS', 'Net'].forEach(function (t) { phr.appendChild(th(t, true)); });
            ph.appendChild(phr); pt.appendChild(ph);
            const pb = el('tbody');
            view.groups.forEach(function (g) {
                const tr = el('tr');
                tr.appendChild(td(g.label, false));
                pivotCells(g.sums).forEach(function (v) { tr.appendChild(td(v, true)); });
                pb.appendChild(tr);
            });
            pt.appendChild(pb);
            const pf = el('tfoot'); const pfr = el('tr');
            pfr.appendChild(td(view.drill ? PIVOT_FOOT_DRILL_LABEL : PIVOT_FOOT_LABEL, false));
            pivotCells(summarizeOrders(journal.orders, view.groupSource)).forEach(function (v) { pfr.appendChild(td(v, true)); });
            pf.appendChild(pfr); pt.appendChild(pf);
            root.appendChild(pt);
        }

        root.appendChild(el('h2', null, 'Order Ledger'));
        const lt = el('table'); const lh = el('thead'); const hr = el('tr');
        ['Date', 'Order', 'Channel', 'Units'].forEach(function (t) { hr.appendChild(th(t, false)); });
        ['Charges', 'Refunds', 'Tax', 'Gross', 'Fees', 'Postage', 'COGS', 'Net'].forEach(function (t) { hr.appendChild(th(t, true)); });
        lh.appendChild(hr); lt.appendChild(lh);
        const lb = el('tbody');
        view.ledger.forEach(function (i) {
            const o = journal.orders[i]; const tr = el('tr');
            tr.appendChild(td(o.date, false)); tr.appendChild(td(o.orderId, false)); tr.appendChild(td(CHANNEL_LABEL[o.channel], false)); tr.appendChild(td(String(o.unitsKept), true));
            [o.cents.charges, o.cents.refunds, o.cents.taxPassthrough, o.cents.gross, o.cents.fees, o.cents.postage, o.cents.cogs, o.cents.net].forEach(function (v) { tr.appendChild(td(fmtCents(v), true)); });
            lb.appendChild(tr);
        });
        lt.appendChild(lb);
        const lf = el('tfoot'); const fr = el('tr');
        fr.appendChild(td('Total', false)); fr.appendChild(td(view.scope.length + ' orders', false)); fr.appendChild(td('', false)); fr.appendChild(td(String(s.unitsKept), true));
        [c.charges, c.refunds, c.taxPassthrough, c.gross, c.fees, c.postage, c.cogs, c.net].forEach(function (v) { fr.appendChild(td(fmtCents(v), true)); });
        lf.appendChild(fr); lt.appendChild(lf);
        root.appendChild(lt);
        return root;
    }

    window.click_pfPrintPnl = function () {
        if (!ready()) return;
        if (!outputAllowed()) return;
        try {
            // Serialization of a detached container escapes every text node; the sanitizer is a second layer.
            const bodyHtml = buildPrintBody().innerHTML;
            const printWin = window.open('', '_blank', 'width=1000,height=800');
            if (!printWin) { setStatus('error', 'Pop-up blocked. Allow pop-ups for this site, then try Print P&L again.', false); return; }
            printWin.document.write(PRINT_HEAD + window.DOMPurify.sanitize(bodyHtml) + '</body></html>');
            printWin.document.close();
            printWin.document.title = 'Profit Forensicz P&L';
            window.setTimeout(function () { try { printWin.print(); } catch (_e) { /* user closed the window */ } }, 250);
        } catch (e) {
            setStatus('error', 'Print failed: ' + (e && e.message ? e.message : 'unknown error'), false);
        }
    };

    // ---------------------------------------------------------------------------------
    // Events and hub keyboard access
    // ---------------------------------------------------------------------------------

    /**
     * Re-render an open dialog from fresh data (new sales rows, or a changed ship-to state store), preserving scope,
     * scroll and focus. The search input node is never replaced. The journal memo rebuilds itself when the rows or
     * the state version changed.
     */
    function repaintFromFreshData() {
        if (!isOpen() || !refs) return;
        const active = window.document.activeElement;
        const focusIdx = active && active.closest && active.closest('tr.pf-row') ? parseIdx(active.closest('tr.pf-row').getAttribute('data-pf-idx')) : -1;
        if (focusIdx >= 0 && journal && journal.orders[focusIdx]) activeRowOrderId = journal.orders[focusIdx].orderId;
        focusAfterBuild = focusIdx >= 0 ? activeRowOrderId : null;
        startBuild();
    }

    window.addEventListener('neogleamz:processed-sales', function () {
        scheduleIdleBuild();
        if (!isOpen() || !refs) return;
        repaintFromFreshData();
        refreshMissingShipStates(false);
    });

    window.document.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (isOpen()) return;
        const t = e.target;
        if (!t || typeof t.closest !== 'function') return;
        const row = t.closest('.kpi-row[role="button"]');
        if (!row) return;
        e.preventDefault();
        row.click();
    });

    // Namespaced handle for the STATZ pane charts and tests.
    window.buildProfitJournal = buildProfitJournal;
    window.getProfitJournal = getJournal;
    window.ProfitForensicz = {
        PF_EXPORT_ENABLED: PF_EXPORT_ENABLED,
        buildProfitJournal: buildProfitJournal,
        getJournal: getJournal,
        summarizeOrders: summarizeOrders,
        filterPre: filterPre,
        filterFlag: filterFlag,
        sortScope: sortScope,
        headlineParts: headlineParts,
        lensValues: lensValues,
        buildCsv: buildCsv,
        csvCell: csvCell,
        csvFileName: csvFileName,
        toCents: toCents,
        normalizeQuery: normalizeQuery,
        fmtCents: fmtCents,
        // B3.2 STATZ pane: compact bridge card and monthly chart series (read-only views of the journal).
        renderCompactWalk: renderCompactWalk,
        monthlySeries: monthlySeries,
        BUCKETS: BUCKETS,
        CSV_HEADER: CSV_HEADER,
        postageSourceKey: postageSourceKey,
        postageSourceText: postageSourceText,
        labelCostAging: labelCostAging,
        nolabelSubtext: nolabelSubtext,
        paintLabelCostAging: paintLabelCostAging,
        // Phase 2 test seams (pure functions and frozen allowlists only).
        parseQuery: parseQuery,
        matchOrder: matchOrder,
        rangeBounds: rangeBounds,
        resolveScope: resolveScope,
        groupOrders: groupOrders,
        isValidDateParts: isValidDateParts,
        // Phase 3 Batch 3 test seams: typed state text parser, its lookup entries (parity with the database routine),
        // the tax-by-state accumulator and the panel decision (pure functions only).
        stateCodeFromText: stateCodeFromText,
        stateLookupEntries: stateLookupEntries,
        taxByState: taxByState,
        taxPanelView: taxPanelView,
        // Phase 3 Batch 4 test seams (docs/plans/feat-profit-forensicz-phase-3-pass4.md): date windows, the comparison
        // totals, its rows, the panel decision and the shared headline formula (pure functions only).
        periodWindows: periodWindows,
        comparePeriod: comparePeriod,
        compareRows: compareRows,
        comparePanelView: comparePanelView,
        kpiValues: kpiValues,
        addDaysToKey: addDaysToKey,
        shiftKeyYears: shiftKeyYears,
        // Phase 3 Batch 5 test seams (docs/plans/feat-profit-forensicz-phase-3-pass5.md): saved-view constants, the pure
        // cleaning / validation / capture / summary helpers, the panel decision and the two browser-storage helpers.
        VIEWS_KEY: VIEWS_KEY,
        VIEWS_MAX: VIEWS_MAX,
        VIEW_NAME_MAX: VIEW_NAME_MAX,
        cleanViewName: cleanViewName,
        sanitizeView: sanitizeView,
        parseViewsBlob: parseViewsBlob,
        captureView: captureView,
        upsertView: upsertView,
        savedViewSummary: savedViewSummary,
        viewsPanelView: viewsPanelView,
        loadViews: loadViews,
        saveViews: saveViews,
        FLAG_KEYS: FLAG_KEYS,
        GROUP_KEYS: GROUP_KEYS,
        lastBuildMs: function () { return lastBuildMs; }
    };
})();
