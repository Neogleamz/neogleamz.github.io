/**
 * PROFIT FORENSICZ (STATZ profit breakdown) - journal builder + dialog renderer.
 *
 * Plan: docs/plans/feat-statz-profit-forensicz-1.md (sections 4, 6, 7, 8).
 *
 * SECURITY CONTRACT (plan 7.1):
 *  - No database string is ever placed into an HTML string. The dialog is built from static
 *    markup in index.html plus <template> clones and createElement, with textContent only.
 *  - Attributes carry only integer indices and allowlisted enum keys, never an order id, SKU,
 *    tracking number, city, state or zip.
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
    const PAGE_SIZE = 200;
    const PAGING_THRESHOLD = 1000;
    const BUILD_SPINNER_ROWS = 2000;

    const LENS_KEYS = Object.freeze(['gross', 'net', 'roc', 'unit', 'cogs']);
    const FOCUS_KEYS = Object.freeze(['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'units']);
    const RANGE_KEYS = Object.freeze(['all', 'ytd', 'd90', 'd30']);
    const FLAG_KEYS = Object.freeze(['lost', 'noreconcile', 'nolabel', 'feesest']);
    const SCOPE_KEYS = Object.freeze(['range', 'search', 'flag', 'focus']);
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
        'Refund record': 'refund'
    });

    const FLAG_INFO = Object.freeze({
        lost: { title: 'Lost money', sev: 'critical', icon: '!' },
        noreconcile: { title: 'Doesn’t reconcile', sev: 'critical', icon: '!' },
        nolabel: { title: 'Shipped with no label cost', sev: 'warning', icon: '▲' },
        feesest: { title: 'Fees are estimates', sev: 'info', icon: 'i' }
    });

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
    const RANGE_LABEL = Object.freeze({ all: 'All time', ytd: 'Year to date', d90: 'Last 90 days', d30: 'Last 30 days' });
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

    function emptyCents() {
        const c = {};
        CENT_KEYS.forEach(function (k) { c[k] = 0; });
        return c;
    }

    // ---------------------------------------------------------------------------------
    // Journal builder (plan 4.2). Pure and read-only: never mutates rows, never calls the engine.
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
            basis: { fees: 'None', postage: 'None', cogs: 'None' }, postageSource: '',
            flags: [], lines: [], searchBlob: '',
            taxCollectedCents: 0, cogsSnapshotCents: 0, cogsFallbackCents: 0, actualInputs: false, refundCount: 0
        };

        let productSales = 0; let discount = 0; let ship = 0; let tax = 0; let credit = 0;
        let concession = 0; let taxRefunded = 0; let fee = 0; let postage = 0; let cogs = 0; let engineNet = 0;
        let anyFulfilled = false; let anyRevenueRow = false; let anyMissingPostage = false;
        const types = new Set();
        const cogsBases = new Set();
        const skus = []; const recipes = [];
        let carrierRow = null;
        const lineEntries = [];

        for (let li = 0; li < rows.length; li++) {
            const r = rows[li];
            const ep = r.engineParts || EMPTY_PARTS;
            const tKey = typeKeyOf(r.transaction_type);
            types.add(tKey);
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
        order.basis.fees = fee !== 0 ? 'Estimated' : 'None';
        order.basis.postage = postage !== 0 ? 'Recorded' : (noLabel ? 'Missing' : 'None');
        order.basis.cogs = cogsBases.size === 0 ? 'None' : (cogsBases.size === 1 ? Array.from(cogsBases)[0] : 'Mixed');
        // Order-level postage source (allowlisted key only): the source of the rows that carry postage,
        // 'mixed' when they disagree, 'not_required' for a confirmed no-label order, '' when nothing applies.
        const postSources = new Set();
        lineEntries.forEach(function (e) { if (e.post !== 0) postSources.add(e.postSourceKey); });
        if (postSources.size === 0) order.postageSource = lineEntries.some(function (e) { return e.postSourceKey === 'not_required'; }) ? 'not_required' : '';
        else order.postageSource = postSources.size === 1 ? Array.from(postSources)[0] : 'mixed';

        if (engineNet < 0) order.flags.push('lost');
        if (residual !== 0) order.flags.push('noreconcile');
        if (noLabel) order.flags.push('nolabel');
        if (fee !== 0) order.flags.push('feesest');
        order.actualInputs = order.basis.fees === 'None' && order.basis.postage !== 'Missing' && order.basis.cogs !== 'Live fallback' && order.basis.cogs !== 'Mixed';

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
        if (taxPass !== 0) push(-1, 'TAX_PASSTHROUGH', taxPass, 'Pass-through', NOTES.none);
        if (fees !== 0) push(-1, 'PROCESSING_FEES', fees, 'Estimated', NOTES.estimate);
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
            refundOrderCount: 0, feeOrderCount: 0, flagCounts: { lost: 0, noreconcile: 0, nolabel: 0, feesest: 0 }
        };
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
    /** Plain-text search (operators deferred to B2): every space-separated token must appear in the blob. */
    function matchesQuery(order, tokens) {
        for (let i = 0; i < tokens.length; i++) if (order.searchBlob.indexOf(tokens[i]) === -1) return false;
        return true;
    }
    /** Orders in range + search, before the Red Flag filter. Returns an array of order indexes. */
    function filterPre(orders, range, query, now) {
        const from = rangeFromKey(range, now);
        const tokens = query ? query.split(' ') : [];
        const out = [];
        for (let i = 0; i < orders.length; i++) {
            const o = orders[i];
            if (from > 0 && (o.dateKey === 0 || o.dateKey < from)) continue;
            if (tokens.length && !matchesQuery(o, tokens)) continue;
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
    function csvFileName(now) {
        const d = now || new Date();
        const name = 'profit-forensicz-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + '.csv';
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

    /** Returns the memoized journal for the current window.processedSalesDB, or null before the engine has run. */
    function getJournal() {
        const rows = window.processedSalesDB;
        if (!Array.isArray(rows)) return null;
        let j = journalMemo.get(rows);
        if (!j) {
            const t0 = Date.now();
            j = buildProfitJournal(rows);
            lastBuildMs = Date.now() - t0;
            journalMemo.set(rows, j);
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

    // ---------------------------------------------------------------------------------
    // Dialog state
    // ---------------------------------------------------------------------------------

    let dlg = null;
    let refs = null;
    let journal = null;
    let view = null;              // { pre, scope, ledger, sums, preFlagSums }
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
        return map;
    }

    function freshState(lens, sort) {
        return { lens: lens, range: 'all', q: '', flag: null, focus: null, sort: { key: sort.key, dir: sort.dir }, drawerOrderId: null };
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

    function computeView() {
        const orders = journal.orders;
        const pre = filterPre(orders, state.range, state.q);
        const scope = filterFlag(orders, pre, state.flag);
        const sums = summarizeOrders(orders, scope);
        const preSums = summarizeOrders(orders, pre);
        let flagSub = { lost: 0, noreconcile: 0, feesest: 0 };
        for (let i = 0; i < pre.length; i++) {
            const o = orders[pre[i]];
            if (o.flags.indexOf('lost') !== -1) flagSub.lost += o.cents.net;
            if (o.flags.indexOf('noreconcile') !== -1) flagSub.noreconcile += o.cents.residual;
            if (o.flags.indexOf('feesest') !== -1) flagSub.feesest += -o.cents.fees;
        }
        const sorted = sortScope(orders, scope, state.sort, getCollator());
        view = { pre: pre, scope: scope, ledger: sorted, sums: sums, preSums: preSums, flagSub: flagSub };
        return view;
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

    function lensValues(c, unitsKept, sums) {
        const net = c.net;
        const cogsPos = -c.cogs;
        const taxPos = -c.taxPassthrough;
        return {
            gross: { value: fmtCents(c.gross), note: fmtCents(taxPos) + ' tax excluded' },
            net: { value: fmtCents(net), note: fmtPct(c.gross > 0 ? net / c.gross : NaN) + ' of gross revenue' },
            roc: { value: cogsPos > 0 ? ((net / cogsPos) * 100).toFixed(1) + '%' : '—', note: 'net ÷ COGS' },
            unit: { value: unitsKept > 0 ? fmtCents(Math.round(net / unitsKept)) : '—', note: unitsKept + (unitsKept === 1 ? ' unit' : ' units') + ' customers kept' },
            cogs: {
                value: fmtCents(cogsPos),
                note: (cogsPos > 0 ? Math.round((sums.cogsSnapshotCents / cogsPos) * 100) : 0) + '% frozen at sale'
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
        if (state.range !== 'all') make('range', 'Range', RANGE_LABEL[state.range]);
        if (state.q) make('search', 'Search', state.q);
        if (state.flag) make('flag', 'Flag', FLAG_INFO[state.flag].title);
        if (state.focus) make('focus', 'Sorted by', FOCUS_NAME[state.focus]);
        refs['clear-all'].hidden = box.children.length === 0;
        refs.count.textContent = view.scope.length + ' of ' + journal.orders.length + ' orders · ' + RANGE_LABEL[state.range];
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

    function renderFlags() {
        const ps = view.preSums;
        const sub = {
            lost: fmtCents(view.flagSub.lost) + ' net across these orders',
            noreconcile: 'Engine and journal differ by ' + fmtSigned(view.flagSub.noreconcile),
            nolabel: (function () {
                // Aging is all-time (ignores this dialog's filters); fall back to the original sentence.
                try { return nolabelSubtext(labelCostAging(journal)); } catch (_e) { return NOLABEL_SENTENCE; }
            })(),
            feesest: fmtCents(view.flagSub.feesest) + ' estimated, not read from payouts'
        };
        let any = false;
        refs.shell.querySelectorAll('.pf-rrow[data-pf-flag]').forEach(function (b) {
            const key = b.getAttribute('data-pf-flag');
            if (!FLAG_SET.has(key)) return;
            const n = ps.flagCounts[key];
            if (n > 0 && key !== 'feesest') any = true;
            b.setAttribute('aria-pressed', state.flag === key ? 'true' : 'false');
            b.setAttribute('data-pf-zero', n === 0 ? 'true' : 'false');
            b.querySelector('.pf-rsub').textContent = n === 0 ? 'None in this scope' : sub[key];
            b.querySelector('.pf-rcount').textContent = String(n);
        });
        refs.allclear.hidden = any || !journal.orders.length;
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
        o.flags.forEach(function (f) {
            const chip = el('span', 'pf-chip', FLAG_INFO[f].icon + ' ' + (f === 'lost' ? 'Loss' : (f === 'noreconcile' ? 'Gap' : (f === 'nolabel' ? 'No label' : 'Est. fee'))));
            chip.setAttribute('data-pf-sev', FLAG_INFO[f].sev);
            fc.appendChild(chip);
        });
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
        renderHeadline();
        renderCrumbs();
        renderLenses();
        renderReceipt();
        renderWalk();
        renderFlags();
        renderLedger();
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
        const memoized = Array.isArray(rows) && journalMemo.has(rows);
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
        state.q = normalizeQuery(r.q);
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

    function stepBack() {
        if (state.drawerOrderId !== null) { closeDrawer(true); return; }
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

    function hasStepBack() { return state.drawerOrderId !== null || !!refs.search.value; }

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
     * Opens the PROFIT FORENSICZ dialog.
     * @param {{lens?:string, trigger?:Element, resume?:Object}} [opts]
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
        state.range = key;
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
        if (key === 'range') state.range = 'all';
        else if (key === 'search') { window.clearTimeout(searchTimer); state.q = ''; refs.search.value = ''; }
        else if (key === 'flag') state.flag = null;
        else { state.focus = null; state.sort = { key: LENS_INFO[state.lens].sort.key, dir: LENS_INFO[state.lens].sort.dir }; }
        renderAll();
    };
    window.click_pfClearAll = function () {
        if (!ready()) return;
        window.clearTimeout(searchTimer);
        state.range = 'all'; state.q = ''; state.flag = null; state.focus = null;
        state.sort = { key: LENS_INFO[state.lens].sort.key, dir: LENS_INFO[state.lens].sort.dir };
        refs.search.value = '';
        renderAll();
        refs.search.focus();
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

    /** Zero-refresh after a write: new processedSalesDB (journal memo miss), hub cards, PF dialog, Actual Net list. */
    function repaintAfterLabelSave() {
        ['renderSalesTable', 'renderActualNetList', 'updateHubStats'].forEach(function (name) {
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
        const o = selectedOrder();
        if (!o) return;
        if (typeof window.openSandboxForOrder !== 'function') { setStatus('error', 'The Sandbox is not available on this page.', false); return; }
        const orderId = o.orderId;
        resumeState = {
            orderId: orderId, lens: state.lens, range: state.range, q: state.q, flag: state.flag, focus: state.focus,
            sort: { key: state.sort.key, dir: state.sort.dir }, scrollTop: refs.twrap.scrollTop, pending: false, restoreFocus: false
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

    window.click_pfRetry = function () {
        if (!isOpen()) return;
        const rows = window.processedSalesDB;
        if (Array.isArray(rows)) journalMemo.delete(rows);
        setStatus(null);
        startBuild();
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

    // ---------------------------------------------------------------------------------
    // Export CSV (behind PF_EXPORT_ENABLED) and Print P&L
    // ---------------------------------------------------------------------------------

    function downloadCsv() {
        const csv = '\uFEFF' + buildCsv(journal, view.ledger);
        const blob = new window.Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = window.URL.createObjectURL(blob);
        const a = window.document.createElement('a');
        a.href = url;
        a.download = csvFileName();
        window.document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(function () { window.URL.revokeObjectURL(url); }, 1000);
    }

    window.click_pfExportCsv = async function () {
        if (!PF_EXPORT_ENABLED || !ready()) return;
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
        let scopeText = RANGE_LABEL[state.range] + ' · ' + view.scope.length + ' of ' + journal.orders.length + ' orders';
        if (state.q) scopeText += ' · search "' + state.q + '"';
        if (state.flag) scopeText += ' · flag: ' + FLAG_INFO[state.flag].title;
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

    window.addEventListener('neogleamz:processed-sales', function () {
        scheduleIdleBuild();
        if (!isOpen() || !refs) return;
        // Re-render from fresh data, preserving scope, scroll and focus. The search input node is never replaced.
        const active = window.document.activeElement;
        const focusIdx = active && active.closest && active.closest('tr.pf-row') ? parseIdx(active.closest('tr.pf-row').getAttribute('data-pf-idx')) : -1;
        if (focusIdx >= 0 && journal && journal.orders[focusIdx]) activeRowOrderId = journal.orders[focusIdx].orderId;
        focusAfterBuild = focusIdx >= 0 ? activeRowOrderId : null;
        startBuild();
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
        BUCKETS: BUCKETS,
        CSV_HEADER: CSV_HEADER,
        postageSourceKey: postageSourceKey,
        postageSourceText: postageSourceText,
        labelCostAging: labelCostAging,
        nolabelSubtext: nolabelSubtext,
        paintLabelCostAging: paintLabelCostAging,
        lastBuildMs: function () { return lastBuildMs; }
    };
})();
