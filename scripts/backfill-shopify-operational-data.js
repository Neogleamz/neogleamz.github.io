'use strict';
/**
 * Shopify real-fee and refunded-tax backfill (feat/profit-numbers-fix, Batch 4).
 * Plan: docs/plans/feat-profit-numbers-fix-pass4.md. Tests: tests/shopify-fee-backfill.test.js.
 *
 * What it does, per website Shopify order (ledger Source exactly 'web' or 'shopify_draft_order'):
 *   - reads Shopify's own payment record (every successful SALE or CAPTURE and its fee entries) and,
 *     when the fee is trustworthy, stores it on ONE ledger row (the payment row: largest total above 0,
 *     lowest id on a tie) with the real fee source label and the real payout (captured minus fee);
 *   - stores the exact refunded sales tax on the rows that carry a refund, using the same rule as the
 *     shopify-webhook FEE TAX DECISIONS block (ported line for line; a Jest parity test compares them).
 * Anything unreadable stays unknown and is skipped. Unknown is never written as zero.
 * It writes only four columns (transaction_fees, fee_source, actual_payout, refunded_tax) and never
 * net_profit or cogs_at_sale. It reads and writes no personal or operational order fields.
 *
 * Modes:
 *   node scripts/backfill-shopify-operational-data.js              PREVIEW (default, read-only)
 *   node scripts/backfill-shopify-operational-data.js --preview    PREVIEW (same)
 *       Reads the ledger and Shopify, prints one line per order and the totals, writes under scratch/:
 *       the preview CSV, the rollback CSV (before-values of every in-scope row) and the rollback SQL
 *       (restores the four columns of every row the plan would write), then prints the plan
 *       fingerprint and the exact apply command. Changes nothing in the database.
 *   node scripts/backfill-shopify-operational-data.js --apply --confirm <plan fingerprint>
 *       Re-reads everything fresh, re-plans, and refuses unless the fresh plan fingerprint equals the
 *       one given. Writes a new rollback CSV and SQL BEFORE the first update, then updates row by row
 *       (each update keyed by id and guarded with IS NULL on the columns it fills, so a row changed
 *       since the preview is skipped and reported). Exits non-zero when any write failed or was skipped.
 *
 * Settings (read from .env.local in the current folder, or from the shell; values are never printed):
 *   SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, SHOPIFY_CLIENT_ID,
 *   SHOPIFY_CLIENT_SECRET, SHOPIFY_DOMAIN (store host, defaults to the store's myshopify host),
 *   SHOPIFY_API_VERSION (optional, validated, defaults to DEFAULT_API_VERSION below).
 *
 * Output hygiene: failures print one fixed sentence plus an HTTP status or a database code only.
 * No token, key, response body or raw error object is ever printed or written to a file.
 * Requiring this file has no side effects (Jest loads it); main() runs only from the command line.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------
const DEFAULT_API_VERSION = '2026-01';
const DEFAULT_SHOPIFY_DOMAIN = 'neogleamz.myshopify.com';
/** The only ledger sources this script may read for planning or write: website Shopify orders. */
const SHOPIFY_SOURCES = ['web', 'shopify_draft_order'];
/** Fee sources that come from a payment record (same set as the engine and the webhook). */
const REAL_FEE_SOURCES = ['shopify_order_tx', 'shopify_balance_tx', 'channel_report'];
/** The one fee source value this script ever writes. */
const WRITE_FEE_SOURCE = 'shopify_order_tx';
/** The only columns this script ever writes. */
const ALLOWED_COLUMNS = ['transaction_fees', 'fee_source', 'actual_payout', 'refunded_tax'];
/** Columns filled only when still empty: each write carries an IS NULL guard for these. */
const GUARDED_COLUMNS = ['fee_source', 'refunded_tax'];
/** Fee columns that must always be written together (a fee never goes in without its label). */
const FEE_COLUMNS = ['transaction_fees', 'fee_source', 'actual_payout'];
/** Values the rollback SQL may restore into fee_source (the column's check constraint, plus NULL). */
const RESTORABLE_FEE_SOURCES = [null, 'estimated', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFIRM_RE = /^[0-9a-f]{16}$/;
const API_VERSION_RE = /^\d{4}-(01|04|07|10)$/;
const SHOPIFY_HOST_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const SHOPIFY_ORDER_ID_RE = /^\d{1,20}$/;
/** A real fee above this share of the captured amount is not trusted (the engine rejects it too). */
const FEE_CAP_PERCENT = 15;
/** Largest value numeric(10,2) holds, in cents (same bound as the webhook). */
const REFUNDED_TAX_MAX_CENTS = 9999999999;
const RETRY_CAP_MS = 10000;
const RETRY_MAX_ATTEMPTS = 3;
const SHOPIFY_PAUSE_MS = 250;
const LEDGER_PAGE_SIZE = 1000;
const LEDGER_MAX_PAGES = 100;
const SHOPIFY_MAX_PAGES = 200;
const ORDER_ID_CHUNK = 50;
const FILE_PREFIX = 'feat-profit-numbers-fix-b4';

/** Ledger columns the planner needs (financial fields only; no name, contact, address or tracking). */
const LEDGER_COLUMNS = 'id, order_id, Source, linked_order_id, line_item_id, total, transaction_fees, fee_source, actual_payout, refunded_amount, refunded_tax, net_profit, transaction_type';
/** Columns of the source-context read used only to detect an order that mixes sources. */
const CONTEXT_COLUMNS = 'id, order_id, Source';

/** Shopify GraphQL: the order's transactions with amounts and fee entries (nothing else). */
const TX_QUERY = 'query OrderFees($id: ID!) { order(id: $id) { id transactions { kind status test '
    + 'amountSet { shopMoney { amount currencyCode } } fees { amount { amount currencyCode } } } } }';

const MSG = {
    unexpected: 'Backfill stopped by an unexpected error. Nothing more was written.',
    noFetch: 'This Node.js has no built-in fetch. Use Node 18 or newer.',
    badUrl: 'SUPABASE_URL is not a valid https address.',
    badDomain: 'SHOPIFY_DOMAIN must be the store host, like your-store.myshopify.com.',
    missing: 'Missing settings (add them to .env.local; names only shown): ',
    ledgerPages: 'The ledger read went past its page safety limit. Nothing written.',
    contextFull: 'The source check read hit its row limit. Nothing written.',
    shopifyPages: 'The Shopify order list went past its page safety limit. Nothing written.',
    tokenMissing: 'Shopify answered the token request without a token. Nothing written.',
    ordersShape: 'Shopify order list answer was not readable. Nothing written.',
    badRollback: 'Rollback files could not be built for every row. Nothing written.',
    fileExists: 'A scratch output file with the same name already exists. Nothing written.'
};

/** A stop with a fixed, safe sentence (the only error text main() prints). */
class RunStop extends Error {
    constructor(safeText) {
        super('run stopped');
        this.name = 'RunStop';
        this.safeText = safeText;
    }
}

// ---------------------------------------------------------------------------------------------
// Pure functions (exported; no network, no database, no file access)
// ---------------------------------------------------------------------------------------------

/**
 * Command-line flags (process.argv.slice(2)) to { mode, confirm, error }.
 * No flags or --preview: preview. --apply needs --confirm <16 hex>. Anything else is an error with a
 * fixed text that never echoes the argument.
 */
function parseArgs(argv) {
    const fail = (msg) => ({ mode: null, confirm: null, error: msg });
    const args = Array.isArray(argv) ? argv.slice() : [];
    let apply = false;
    let preview = false;
    let confirm = null;
    let sawConfirm = false;
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--apply') {
            if (apply) return fail('Give --apply only once.');
            apply = true;
        } else if (a === '--preview') {
            if (preview) return fail('Give --preview only once.');
            preview = true;
        } else if (a === '--confirm') {
            if (sawConfirm) return fail('Give --confirm only once.');
            sawConfirm = true;
            const v = args[i + 1];
            i++;
            if (typeof v !== 'string' || !CONFIRM_RE.test(v)) {
                return fail('The --confirm value must be the 16-character plan fingerprint printed by the preview.');
            }
            confirm = v;
        } else {
            return fail('Unknown option. Use --preview (the default) or --apply --confirm <plan fingerprint>.');
        }
    }
    if (apply && preview) return fail('Use either --preview or --apply, not both.');
    if (sawConfirm && !apply) return fail('--confirm is only used together with --apply.');
    if (apply && !confirm) return fail('--apply needs --confirm <plan fingerprint> from the preview.');
    return apply ? { mode: 'apply', confirm, error: null } : { mode: 'preview', confirm: null, error: null };
}

/** True for a Shopify release version string: YYYY-01, YYYY-04, YYYY-07 or YYYY-10. */
function isValidApiVersion(v) {
    return typeof v === 'string' && API_VERSION_RE.test(v);
}

/** The API version to request: the setting when valid, the default when unset, else a fixed error. */
function resolveApiVersion(env) {
    const e = (env && typeof env === 'object') ? env : {};
    if (!Object.prototype.hasOwnProperty.call(e, 'SHOPIFY_API_VERSION') || e.SHOPIFY_API_VERSION === undefined) {
        return { version: DEFAULT_API_VERSION, error: null };
    }
    if (!isValidApiVersion(e.SHOPIFY_API_VERSION)) {
        return { version: null, error: 'SHOPIFY_API_VERSION must look like YYYY-01, YYYY-04, YYYY-07 or YYYY-10.' };
    }
    return { version: e.SHOPIFY_API_VERSION, error: null };
}

/** True only for a ledger row whose Source is exactly one of the website Shopify sources. */
function isShopifyScopeRow(row) {
    return !!row && typeof row === 'object' && SHOPIFY_SOURCES.indexOf(row.Source) !== -1;
}

/** Exact match against the real (payment-record) fee sources. */
function isRealFeeSource(src) {
    return typeof src === 'string' && REAL_FEE_SOURCES.indexOf(src) !== -1;
}

/** The stored Shopify order id of a row as trimmed text, or null. */
function linkOf(row) {
    if (!row || row.linked_order_id === null || row.linked_order_id === undefined) return null;
    const t = String(row.linked_order_id).trim();
    return t === '' ? null : t;
}

/**
 * Groups rows by order_id and keeps only orders made entirely of scope rows.
 * An order mixing a scope and a non-scope source is skipped (mixed-sources); an order whose rows point
 * at two different Shopify ids is skipped (conflicting-links). Orders with no scope row are ignored.
 */
function groupScopedOrders(rows) {
    const all = new Map();
    (Array.isArray(rows) ? rows : []).forEach((r) => {
        if (!r || typeof r !== 'object') return;
        const key = String(r.order_id);
        if (!all.has(key)) all.set(key, []);
        all.get(key).push(r);
    });
    const orders = new Map();
    const skipped = [];
    all.forEach((orderRows, key) => {
        const scoped = orderRows.filter(isShopifyScopeRow);
        if (scoped.length === 0) return;
        if (scoped.length !== orderRows.length) {
            skipped.push({ orderId: key, reason: 'mixed-sources' });
            return;
        }
        const links = new Set(scoped.map(linkOf).filter((x) => x !== null));
        if (links.size > 1) {
            skipped.push({ orderId: key, reason: 'conflicting-links' });
            return;
        }
        orders.set(key, scoped);
    });
    return { orders, skipped };
}

/** Shopify order name to the list of Shopify ids (as text) carrying that name. */
function buildNameIndex(shopifyOrders) {
    const idx = new Map();
    (Array.isArray(shopifyOrders) ? shopifyOrders : []).forEach((o) => {
        if (!o || typeof o !== 'object' || o.id === null || o.id === undefined) return;
        const name = String(o.name);
        if (!idx.has(name)) idx.set(name, []);
        idx.get(name).push(String(o.id));
    });
    return idx;
}

/**
 * The Shopify id of one ledger order: the stored id wins (and must exist in Shopify's list, with no
 * fall back to the name); otherwise the order name, only when exactly one Shopify order carries it.
 */
function resolveShopifyId(orderRows, nameIndex) {
    const rows = Array.isArray(orderRows) ? orderRows : [];
    const idx = nameIndex instanceof Map ? nameIndex : new Map();
    const known = new Set();
    idx.forEach((ids) => ids.forEach((id) => known.add(id)));
    const link = rows.map(linkOf).find((x) => x !== null);
    if (link) {
        return known.has(link) ? { id: link, via: 'linked', reason: null } : { id: null, via: null, reason: 'id-not-in-shopify' };
    }
    const name = rows.length ? String(rows[0].order_id) : '';
    const ids = idx.get(name) || [];
    if (ids.length === 1) return { id: ids[0], via: 'name', reason: null };
    return { id: null, via: null, reason: ids.length > 1 ? 'ambiguous-name' : 'no-match' };
}

/** A number or numeric string to integer cents; null for anything empty, non-numeric or non-finite (webhook contract). */
function moneyToCents(value) {
    let n = NaN;
    if (typeof value === 'number') {
        n = value;
    } else if (typeof value === 'string') {
        const t = value.trim();
        if (t === '') return null; // Number('') is 0, so empty text is rejected explicitly
        n = Number(t);
    } else {
        return null;
    }
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100);
}

/**
 * Shopify GraphQL transactions to the order's captured amount and real fee, in cents.
 * Only SALE or CAPTURE with status SUCCESS count. Any counted transaction that is a test, non-USD,
 * unreadable or without a fee list makes the whole order unknown; so do no capture, a summed fee of
 * zero or below, and a fee above FEE_CAP_PERCENT of the captured amount. Unknown never has a fee value.
 */
function summarizeCaptures(transactions) {
    const unknown = (reason, count) => ({ state: 'unknown', reason, captureCents: null, feeCents: null, captureCount: count || 0 });
    const list = Array.isArray(transactions) ? transactions : [];
    let captureCents = 0;
    let feeCents = 0;
    let count = 0;
    for (const t of list) {
        if (!t || typeof t !== 'object') continue;
        if ((t.kind !== 'SALE' && t.kind !== 'CAPTURE') || t.status !== 'SUCCESS') continue;
        count++;
        if (t.test) return unknown('test-transaction', count);
        const money = (t.amountSet && typeof t.amountSet === 'object') ? t.amountSet.shopMoney : null;
        if (!money || typeof money !== 'object') return unknown('unreadable-amount', count);
        if (money.currencyCode !== 'USD') return unknown('non-usd', count);
        const c = moneyToCents(money.amount);
        if (c === null) return unknown('unreadable-amount', count);
        if (!Array.isArray(t.fees) || t.fees.length === 0) return unknown('missing-fee', count);
        for (const f of t.fees) {
            const fm = (f && typeof f === 'object') ? f.amount : null;
            if (!fm || typeof fm !== 'object') return unknown('unreadable-amount', count);
            if (fm.currencyCode !== 'USD') return unknown('non-usd', count);
            const fc = moneyToCents(fm.amount);
            if (fc === null) return unknown('unreadable-amount', count);
            feeCents += fc;
        }
        captureCents += c;
    }
    if (count === 0) return unknown('no-capture', 0);
    if (feeCents === 0) return unknown('zero-fee', count);
    if (feeCents < 0) return unknown('negative-fee', count);
    if (feeCents * 100 > captureCents * FEE_CAP_PERCENT) return unknown('over-cap', count);
    return { state: 'known', reason: null, captureCents, feeCents, captureCount: count };
}

/**
 * Exact refunded tax (dollars) from the refund records, or null when it is not known.
 * Line-for-line port of refundedTaxFromRefunds in supabase/functions/shopify-webhook/index.ts
 * (FEE TAX DECISIONS block): only refunds with at least one refund line item or one shipping-refund
 * adjustment contribute; a refund with neither (amount only) adds nothing; values summed as absolute cents.
 */
function refundedTaxFromRefunds(refunds) {
    try {
        if (!Array.isArray(refunds) || refunds.length === 0) return null;
        let known = false;
        let totalCents = 0;
        for (let i = 0; i < refunds.length; i++) {
            const r = refunds[i];
            if (!r || typeof r !== 'object') continue;
            const lines = Array.isArray(r.refund_line_items) ? r.refund_line_items : [];
            const adjustments = Array.isArray(r.order_adjustments) ? r.order_adjustments : [];
            const shipping = adjustments.filter((a) => a && typeof a === 'object' && a.kind === 'shipping_refund');
            if (lines.length === 0 && shipping.length === 0) continue;
            known = true;
            for (let k = 0; k < lines.length; k++) {
                const line = lines[k];
                const c = (line && typeof line === 'object') ? moneyToCents(line.total_tax) : null;
                if (c === null) return null;
                totalCents += Math.abs(c);
            }
            for (let k = 0; k < shipping.length; k++) {
                const c = moneyToCents(shipping[k].tax_amount);
                if (c === null) return null;
                totalCents += Math.abs(c);
            }
        }
        if (!known || totalCents > REFUNDED_TAX_MAX_CENTS) return null;
        return totalCents / 100;
    } catch (_e) {
        return null;
    }
}

/** The order's refunded tax goes only on rows that carry a positive refunded amount (webhook port). */
function refundedTaxForRow(orderTax, rowRefundedAmount) {
    if (typeof orderTax !== 'number' || !Number.isFinite(orderTax)) return null;
    return (typeof rowRefundedAmount === 'number' && rowRefundedAmount > 0) ? orderTax : null;
}

/** Sum of successful refund transactions in cents (report-only comparison with the ledger). */
function shopifyRefundedCents(refunds) {
    let total = 0;
    (Array.isArray(refunds) ? refunds : []).forEach((r) => {
        if (!r || typeof r !== 'object' || !Array.isArray(r.transactions)) return;
        r.transactions.forEach((t) => {
            if (t && t.kind === 'refund' && t.status === 'success') {
                const c = moneyToCents(t.amount);
                if (c !== null) total += c;
            }
        });
    });
    return total;
}

/** The payment row: the largest total above 0, lowest id on a tie; null when no row is above 0. */
function pickPaymentRow(orderRows) {
    let best = null;
    let bestCents = 0;
    (Array.isArray(orderRows) ? orderRows : []).forEach((r) => {
        if (!r || typeof r !== 'object') return;
        const c = moneyToCents(r.total);
        if (c === null || c <= 0) return;
        if (best === null || c > bestCents || (c === bestCents && String(r.id) < String(best.id))) {
            best = r;
            bestCents = c;
        }
    });
    return best;
}

/** A trustworthy known capture summary (re-checked here so a hand-built object cannot write a bad fee). */
function isKnownCaptures(cap) {
    return !!cap && cap.state === 'known'
        && Number.isInteger(cap.captureCents) && Number.isInteger(cap.feeCents)
        && cap.feeCents > 0 && cap.feeCents * 100 <= cap.captureCents * FEE_CAP_PERCENT;
}

/** True when a stored value is present (not NULL, undefined or empty text). */
function isPresent(v) {
    return v !== null && v !== undefined && v !== '';
}

/**
 * One order's plan. facts = { shopifyId, via, captures (summarizeCaptures output), refunds (Shopify
 * refund records), reason (optional, why the id is unresolved) }.
 * Returns { orderId, shopifyId, via, state, reasons, flags, writes: [{ id, source, payload, guards }], summary }.
 * States: unresolved (no writes), already-real (a row already holds a real fee source: no writes at all),
 * unknown (no fee write; a refunded-tax write may still exist), known (fee write planned).
 * Never mutates its inputs. refunded_amount, net_profit and cogs_at_sale are never written.
 */
function planOrder(orderRows, facts) {
    const rows = (Array.isArray(orderRows) ? orderRows : []).filter((r) => r && typeof r === 'object');
    const f = (facts && typeof facts === 'object') ? facts : {};
    const shopifyId = isPresent(f.shopifyId) ? String(f.shopifyId) : null;
    const refunds = Array.isArray(f.refunds) ? f.refunds : null;
    const pay = pickPaymentRow(rows);
    const cap = (f.captures && typeof f.captures === 'object') ? f.captures : null;
    const orderTax = refundedTaxFromRefunds(refunds);
    const ledgerRefundedCents = rows.reduce((m, r) => {
        const c = moneyToCents(r.refunded_amount);
        return (c !== null && c > m) ? c : m;
    }, 0);
    const summary = {
        rowCount: rows.length,
        paymentRowId: pay ? String(pay.id) : null,
        ledgerTotalCents: pay ? moneyToCents(pay.total) : null,
        storedFeeCents: pay ? moneyToCents(pay.transaction_fees) : null,
        storedFeeSource: pay && isPresent(pay.fee_source) ? String(pay.fee_source) : null,
        captureCents: cap && Number.isInteger(cap.captureCents) ? cap.captureCents : null,
        feeCents: null,
        payoutCents: null,
        refundedTaxCents: orderTax === null ? null : moneyToCents(orderTax),
        ledgerRefundedCents,
        shopifyRefundedCents: refunds === null ? null : shopifyRefundedCents(refunds)
    };
    const plan = {
        orderId: rows.length ? String(rows[0].order_id) : null,
        shopifyId,
        via: shopifyId ? (f.via || null) : null,
        state: 'unknown',
        reasons: [],
        flags: [],
        writes: [],
        summary
    };

    // (1) Unresolved Shopify id: nothing is written.
    if (!shopifyId) {
        plan.state = 'unresolved';
        plan.reasons.push(isPresent(f.reason) ? String(f.reason) : 'unresolved');
        return plan;
    }
    // An order that already holds a real fee source anywhere is not touched at all (tax included).
    if (rows.some((r) => isRealFeeSource(r.fee_source))) {
        plan.state = 'already-real';
        plan.reasons.push('already-real');
        return plan;
    }

    const byId = new Map();
    const addWrite = (r, payload, guard) => {
        const key = String(r.id);
        if (!byId.has(key)) byId.set(key, { id: r.id, source: r.Source, payload: {}, guards: [] });
        const w = byId.get(key);
        Object.assign(w.payload, payload);
        if (w.guards.indexOf(guard) === -1) w.guards.push(guard);
        w.guards.sort();
    };

    // (2) Fee write: known captures, a payment row, and an empty fee source on that row.
    if (!cap) {
        plan.reasons.push('no-capture');
    } else if (!isKnownCaptures(cap)) {
        plan.reasons.push(cap.state === 'known' ? 'invalid-captures' : String(cap.reason || 'no-capture'));
    } else if (!pay) {
        plan.reasons.push('no-payment-row');
    } else if (isPresent(pay.fee_source)) {
        // The webhook stamps new rows with its estimate label; the IS NULL guard would skip the row anyway.
        plan.reasons.push('webhook-estimated');
    } else {
        plan.state = 'known';
        summary.feeCents = cap.feeCents;
        summary.payoutCents = cap.captureCents - cap.feeCents;
        addWrite(pay, {
            transaction_fees: cap.feeCents / 100,
            fee_source: WRITE_FEE_SOURCE,
            actual_payout: (cap.captureCents - cap.feeCents) / 100
        }, 'fee_source');
        // (3) Review flag: exchanges legitimately differ; the write stays planned.
        if (moneyToCents(pay.total) !== cap.captureCents) plan.flags.push('amount-differs');
    }

    // (3) Report only: Shopify's refunded total differs from the ledger's largest refunded amount.
    if (refunds !== null && summary.shopifyRefundedCents !== ledgerRefundedCents) plan.flags.push('refund-amount-differs');

    // (4) Refunded tax: rows with a positive refunded amount and an empty refunded_tax; never overwrite.
    rows.forEach((r) => {
        const amtCents = moneyToCents(r.refunded_amount);
        if (amtCents === null || amtCents <= 0) return;
        const v = refundedTaxForRow(orderTax, amtCents / 100);
        if (v === null) return;
        if (isPresent(r.refunded_tax)) {
            const stored = moneyToCents(r.refunded_tax);
            if ((stored === null || stored !== moneyToCents(v)) && plan.flags.indexOf('tax-differs') === -1) plan.flags.push('tax-differs');
            return;
        }
        addWrite(r, { refunded_tax: v }, 'refunded_tax');
    });

    // (5) At most one merged payload per row.
    plan.writes = [...byId.values()];
    return plan;
}

/** Stable deep copy with sorted object keys (fingerprint input). */
function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') {
        const o = {};
        Object.keys(v).sort().forEach((k) => { o[k] = canon(v[k]); });
        return o;
    }
    return v;
}

/**
 * Plan fingerprint: the first 16 hex characters of SHA-256 over every write (id, payload, guards),
 * sorted by id with sorted keys, so only what the preview listed can be applied.
 */
function planFingerprint(plan) {
    const writes = [];
    (Array.isArray(plan) ? plan : []).forEach((o) => {
        (o && Array.isArray(o.writes) ? o.writes : []).forEach((w) => {
            writes.push({ id: String(w.id), payload: canon(w.payload || {}), guards: (Array.isArray(w.guards) ? w.guards : []).slice().sort() });
        });
    });
    writes.sort((a, b) => (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));
    return crypto.createHash('sha256').update(JSON.stringify(writes)).digest('hex').slice(0, 16);
}

/** A CSV text cell: spreadsheet-formula guard (leading apostrophe), then RFC 4180 quoting. */
function csvTextCell(v) {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
}

/** A CSV money cell: fixed 2 decimals; empty for null or unreadable values. */
function csvNumberCell(v) {
    const c = moneyToCents(v);
    if (c === null) return '';
    return (c / 100).toFixed(2);
}

/** Cents to a fixed 2-decimal text, or empty. */
function centsCell(c) {
    return Number.isInteger(c) ? (c / 100).toFixed(2) : '';
}

const ROLLBACK_CSV_HEADER = 'id,order_id,source,transaction_fees,fee_source,actual_payout,refunded_amount,refunded_tax,net_profit';

/** Rollback CSV of the before-values (all touched columns plus refunded_amount and net_profit for reference). */
function buildRollbackCsv(rows) {
    const lines = [ROLLBACK_CSV_HEADER];
    (Array.isArray(rows) ? rows : []).forEach((r) => {
        lines.push([
            csvTextCell(r.id), csvTextCell(r.order_id), csvTextCell(r.Source),
            csvNumberCell(r.transaction_fees), csvTextCell(r.fee_source), csvNumberCell(r.actual_payout),
            csvNumberCell(r.refunded_amount), csvNumberCell(r.refunded_tax), csvNumberCell(r.net_profit)
        ].join(','));
    });
    return lines.join('\r\n') + '\r\n';
}

/** An allow-listed SQL money literal: NULL or a fixed 2-decimal number; anything else throws. */
function sqlMoney(v) {
    if (!isPresent(v)) return 'NULL';
    const c = moneyToCents(v);
    if (c === null) throw new Error('Rollback value is not a number; nothing built.');
    return (c / 100).toFixed(2);
}

/**
 * Rollback SQL: one transaction, one UPDATE per row restoring exactly transaction_fees, fee_source,
 * actual_payout and refunded_tax. Built only from fixed-decimal numbers, NULL, allow-listed fee source
 * values and UUID-checked ids; any other row makes it throw before returning anything.
 */
function buildRollbackSql(rows) {
    const out = ['BEGIN;'];
    (Array.isArray(rows) ? rows : []).forEach((r) => {
        if (!r || typeof r.id !== 'string' || !UUID_RE.test(r.id)) throw new Error('Rollback row id is not a UUID; nothing built.');
        const src = isPresent(r.fee_source) ? r.fee_source : null;
        if (RESTORABLE_FEE_SOURCES.indexOf(src) === -1) throw new Error('Rollback fee source is not a known value; nothing built.');
        const srcSql = src === null ? 'NULL' : "'" + src + "'";
        out.push(`UPDATE public.sales_ledger SET transaction_fees = ${sqlMoney(r.transaction_fees)}, fee_source = ${srcSql}, `
            + `actual_payout = ${sqlMoney(r.actual_payout)}, refunded_tax = ${sqlMoney(r.refunded_tax)} WHERE id = '${r.id.toLowerCase()}';`);
    });
    out.push('COMMIT;');
    return out.join('\n') + '\n';
}

const PREVIEW_CSV_HEADER = ['order', 'via', 'shopify_id', 'rows', 'payment_row', 'captured', 'real_fee', 'payout',
    'stored_fee', 'stored_fee_source', 'fee_difference', 'new_refunded_tax', 'shopify_refunded_tax', 'ledger_refunded',
    'shopify_refunded', 'state', 'reasons', 'flags', 'writes'];

/** The refunded tax value this plan writes (first tax write), or null. */
function plannedTaxCents(p) {
    const w = (p && Array.isArray(p.writes) ? p.writes : []).find((x) => x && x.payload && 'refunded_tax' in x.payload);
    return w ? moneyToCents(w.payload.refunded_tax) : null;
}

/** Preview CSV: one line per order plan (order numbers and amounts only), text cells formula-guarded. */
function buildPreviewCsv(plan) {
    const lines = [PREVIEW_CSV_HEADER.join(',')];
    (Array.isArray(plan) ? plan : []).forEach((p) => {
        if (!p || typeof p !== 'object') return;
        const s = (p.summary && typeof p.summary === 'object') ? p.summary : {};
        const feeDiff = (Number.isInteger(s.feeCents) && Number.isInteger(s.storedFeeCents)) ? s.feeCents - s.storedFeeCents : null;
        lines.push([
            csvTextCell(p.orderId), csvTextCell(p.via), csvTextCell(p.shopifyId),
            Number.isInteger(s.rowCount) ? String(s.rowCount) : '', csvTextCell(s.paymentRowId),
            centsCell(s.captureCents), centsCell(s.feeCents), centsCell(s.payoutCents),
            centsCell(s.storedFeeCents), csvTextCell(s.storedFeeSource), centsCell(feeDiff),
            centsCell(plannedTaxCents(p)), centsCell(s.refundedTaxCents), centsCell(s.ledgerRefundedCents),
            centsCell(s.shopifyRefundedCents), csvTextCell(p.state),
            csvTextCell((p.reasons || []).join(' ')), csvTextCell((p.flags || []).join(' ')),
            String(Array.isArray(p.writes) ? p.writes.length : 0)
        ].join(','));
    });
    return lines.join('\r\n') + '\r\n';
}

/** The rel="next" URL from a Shopify Link header, or null. */
function parseNextLink(headerValue) {
    if (typeof headerValue !== 'string' || headerValue === '') return null;
    const parts = headerValue.split(',');
    for (let i = 0; i < parts.length; i++) {
        const m = parts[i].match(/<([^>]+)>\s*;\s*rel="next"/);
        if (m) return m[1];
    }
    return null;
}

/**
 * Wait before retry number `attempt + 1`, or null to stop. Only 429 and 5xx retry; Retry-After (seconds)
 * is honoured and capped at RETRY_CAP_MS; at most RETRY_MAX_ATTEMPTS tries in total.
 */
function retryDelayMs(status, retryAfterHeader, attempt) {
    if (!(status === 429 || (typeof status === 'number' && status >= 500 && status <= 599))) return null;
    if (!(attempt >= 1) || attempt >= RETRY_MAX_ATTEMPTS) return null;
    if (retryAfterHeader !== null && retryAfterHeader !== undefined && String(retryAfterHeader).trim() !== '') {
        const s = Number(retryAfterHeader);
        if (Number.isFinite(s) && s >= 0) return Math.min(RETRY_CAP_MS, Math.round(s * 1000));
    }
    return Math.min(RETRY_CAP_MS, 1000 * Math.pow(2, attempt - 1));
}

/** Fixed failure sentences. Takes only a kind and a status; a status that is not a plain code is dropped. */
function safeMessage(kind, status) {
    const BASE = {
        token: 'Shopify access token request failed',
        orders: 'Shopify order list request failed',
        transactions: 'Shopify payment record request failed',
        database: 'Database request failed'
    };
    const base = Object.prototype.hasOwnProperty.call(BASE, kind) ? BASE[kind] : 'Request failed';
    if (typeof status === 'number' && Number.isInteger(status)) return `${base} (HTTP ${status}).`;
    if (typeof status === 'string' && /^[A-Za-z0-9]{1,10}$/.test(status)) return `${base} (code ${status}).`;
    return `${base}.`;
}

/** A finite number of whole cents. */
function isWholeCents(v) {
    return typeof v === 'number' && Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
}

/** Throws (fixed text) unless one write passes the write fence. */
function checkWriteFence(w, seen) {
    if (!w || typeof w !== 'object') throw new Error('Write fence: malformed write.');
    if (typeof w.id !== 'string' || !UUID_RE.test(w.id)) throw new Error('Write fence: bad row id.');
    if (seen.has(w.id.toLowerCase())) throw new Error('Write fence: row written twice.');
    seen.add(w.id.toLowerCase());
    if (SHOPIFY_SOURCES.indexOf(w.source) === -1) throw new Error('Write fence: row outside the Shopify sources.');
    const p = w.payload;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Write fence: malformed payload.');
    const keys = Object.keys(p);
    if (keys.length === 0) throw new Error('Write fence: empty payload.');
    keys.forEach((k) => { if (ALLOWED_COLUMNS.indexOf(k) === -1) throw new Error('Write fence: column not allowed.'); });
    const guards = Array.isArray(w.guards) ? w.guards : null;
    if (!guards) throw new Error('Write fence: guards missing.');
    guards.forEach((g) => { if (GUARDED_COLUMNS.indexOf(g) === -1 || !(g in p)) throw new Error('Write fence: unexpected guard.'); });
    GUARDED_COLUMNS.forEach((g) => { if (g in p && guards.indexOf(g) === -1) throw new Error('Write fence: guard missing.'); });
    const feeKeys = FEE_COLUMNS.filter((k) => k in p);
    if (feeKeys.length !== 0 && feeKeys.length !== FEE_COLUMNS.length) throw new Error('Write fence: fee columns must be written together.');
    if ('fee_source' in p && p.fee_source !== WRITE_FEE_SOURCE) throw new Error('Write fence: fee source not allowed.');
    if ('transaction_fees' in p && !(isWholeCents(p.transaction_fees) && p.transaction_fees > 0)) throw new Error('Write fence: fee must be above zero.');
    if ('actual_payout' in p && !(isWholeCents(p.actual_payout) && p.actual_payout >= 0)) throw new Error('Write fence: bad payout.');
    if ('refunded_tax' in p && !(isWholeCents(p.refunded_tax) && p.refunded_tax >= 0 && Math.round(p.refunded_tax * 100) <= REFUNDED_TAX_MAX_CENTS)) {
        throw new Error('Write fence: bad refunded tax.');
    }
}

/**
 * Applies every write of the plan. The whole plan passes the write fence BEFORE the first call
 * (allowed columns, the literal fee source, scope sources, UUID ids, IS NULL guards).
 * Each update: sales_ledger, keyed by id, guarded with IS NULL, selecting id back. Zero rows back means
 * the row changed since the preview (an update matching nothing raises no error, so it is detected here).
 * Returns { updated, changedSinceReview: [ids], failed: [ids] }; one failure does not stop the run.
 */
async function applyPlan(client, plan, onProgress) {
    const writes = [];
    (Array.isArray(plan) ? plan : []).forEach((o) => {
        (o && Array.isArray(o.writes) ? o.writes : []).forEach((w) => writes.push(w));
    });
    const seen = new Set();
    writes.forEach((w) => checkWriteFence(w, seen));

    const res = { updated: 0, changedSinceReview: [], failed: [] };
    for (const w of writes) {
        let outcome;
        try {
            let q = client.from('sales_ledger').update(w.payload).eq('id', w.id);
            w.guards.forEach((g) => { q = q.is(g, null); });
            const { data, error } = await q.select('id');
            if (error) outcome = 'failed';
            else if (!Array.isArray(data) || data.length === 0) outcome = 'changed';
            else outcome = 'updated';
        } catch (_dbErr) {
            outcome = 'failed';
        }
        if (outcome === 'updated') res.updated++;
        else if (outcome === 'changed') res.changedSinceReview.push(w.id);
        else res.failed.push(w.id);
        if (typeof onProgress === 'function') onProgress(w.id, outcome);
    }
    return res;
}

// ---------------------------------------------------------------------------------------------
// I/O functions (not unit-tested; exercised by the preview run)
// ---------------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Terminal-safe short text (printable ASCII only). */
function printable(v, max) {
    return String(v === null || v === undefined ? '' : v).replace(/[^\x20-\x7e]/g, '?').slice(0, max || 40);
}

/** Settings from the shell overlaid with .env.local in the current folder (manual parse, nothing printed). */
function loadEnvLocal() {
    const env = Object.assign({}, process.env);
    let text;
    try {
        text = fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8');
    } catch (_readErr) {
        return env; // no file: the settings may come from the shell
    }
    text.split(/\r?\n/).forEach((line) => {
        const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
        if (match) env[match[1]] = (match[2] || '').replace(/(^['"]|['"]$)/g, '').trim();
    });
    return env;
}

/** Validated run settings, or { error } with a fixed text (setting names only, never values). */
function readConfig(env) {
    const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
    const required = [
        ['SUPABASE_URL', supabaseUrl],
        ['SUPABASE_SERVICE_ROLE_KEY', env.SUPABASE_SERVICE_ROLE_KEY],
        ['SHOPIFY_CLIENT_ID', env.SHOPIFY_CLIENT_ID],
        ['SHOPIFY_CLIENT_SECRET', env.SHOPIFY_CLIENT_SECRET]
    ];
    const missing = required.filter((pair) => !isPresent(pair[1])).map((pair) => pair[0]);
    if (missing.length) return { error: MSG.missing + missing.join(', ') };
    let urlOk;
    try { urlOk = new URL(supabaseUrl).protocol === 'https:'; } catch (_urlErr) { urlOk = false; }
    if (!urlOk) return { error: MSG.badUrl };
    const domain = isPresent(env.SHOPIFY_DOMAIN) ? String(env.SHOPIFY_DOMAIN).trim().toLowerCase() : DEFAULT_SHOPIFY_DOMAIN;
    if (!SHOPIFY_HOST_RE.test(domain)) return { error: MSG.badDomain };
    const version = resolveApiVersion(env);
    if (version.error) return { error: version.error };
    return {
        error: null,
        config: {
            supabaseUrl,
            serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
            clientId: env.SHOPIFY_CLIENT_ID,
            clientSecret: env.SHOPIFY_CLIENT_SECRET,
            domain,
            apiVersion: version.version
        }
    };
}

/** The service-role database client (created only at run time). */
function createDb(config) {
    const { createClient } = require('@supabase/supabase-js');
    return createClient(config.supabaseUrl, config.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * One Shopify HTTP call: https on the configured store host only, /admin/ paths only, no redirects,
 * retry on 429 and 5xx per retryDelayMs. Returns { ok, status, res }; never reads or prints a failure body.
 */
async function shopifyFetch(ctx, url, options) {
    let parsed;
    try { parsed = new URL(url); } catch (_urlErr) { parsed = null; }
    if (!parsed || parsed.protocol !== 'https:' || parsed.hostname !== ctx.domain || parsed.pathname.indexOf('/admin/') !== 0) {
        return { ok: false, status: null, res: null };
    }
    const opts = Object.assign({}, options || {});
    opts.headers = Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, opts.headers || {});
    if (ctx.token) opts.headers['X-Shopify-Access-Token'] = ctx.token;
    opts.redirect = 'error';
    for (let attempt = 1; attempt <= RETRY_MAX_ATTEMPTS; attempt++) {
        let res;
        try { res = await fetch(parsed.toString(), opts); } catch (_netErr) { res = null; }
        if (res && res.ok) {
            const served = res.headers.get('x-shopify-api-version');
            if (isValidApiVersion(served) || served === 'unstable') ctx.servedVersion = served;
            return { ok: true, status: res.status, res };
        }
        const status = res ? res.status : null;
        const delay = retryDelayMs(res ? status : 503, res ? res.headers.get('retry-after') : null, attempt);
        if (delay === null) return { ok: false, status, res: null };
        await sleep(delay);
    }
    return { ok: false, status: null, res: null };
}

/** Client-credentials token exchange; prints only success or the HTTP status. */
async function getShopifyAccessToken(ctx, config) {
    console.log('Requesting a Shopify access token...');
    const r = await shopifyFetch(ctx, `https://${ctx.domain}/admin/oauth/access_token`, {
        method: 'POST',
        body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'client_credentials' })
    });
    if (!r.ok) throw new RunStop(safeMessage('token', r.status));
    let tokenValue;
    try {
        const data = await r.res.json();
        tokenValue = data && typeof data.access_token === 'string' && data.access_token !== '' ? data.access_token : null;
    } catch (_parseErr) {
        tokenValue = null;
    }
    if (!tokenValue) throw new RunStop(MSG.tokenMissing);
    ctx.token = tokenValue;
    console.log('Shopify access token received.');
}

/** Every Shopify order (id, name, currency, refunds), following page links. */
async function fetchShopifyOrders(ctx) {
    const orders = [];
    let url = `${ctx.base}/orders.json?status=any&limit=250&fields=id,name,currency,financial_status,total_price,refunds`;
    for (let page = 0; page < SHOPIFY_MAX_PAGES && url; page++) {
        const r = await shopifyFetch(ctx, url, { method: 'GET' });
        if (!r.ok) throw new RunStop(safeMessage('orders', r.status));
        let list;
        try {
            const data = await r.res.json();
            list = data && Array.isArray(data.orders) ? data.orders : null;
        } catch (_parseErr) {
            list = null;
        }
        if (!list) throw new RunStop(MSG.ordersShape);
        list.forEach((o) => {
            if (!o || typeof o !== 'object' || o.id === null || o.id === undefined) return;
            orders.push({
                id: String(o.id),
                name: String(o.name),
                currency: typeof o.currency === 'string' ? o.currency : null,
                refunds: Array.isArray(o.refunds) ? o.refunds : null
            });
        });
        url = parseNextLink(r.res.headers.get('link'));
    }
    if (url) throw new RunStop(MSG.shopifyPages);
    return orders;
}

/** Shopify's own order count (status any), or null when it cannot be read (report only). */
async function fetchShopifyOrderCount(ctx) {
    const r = await shopifyFetch(ctx, `${ctx.base}/orders/count.json?status=any`, { method: 'GET' });
    if (!r.ok) return null;
    try {
        const data = await r.res.json();
        return data && Number.isInteger(data.count) ? data.count : null;
    } catch (_parseErr) {
        return null;
    }
}

/** One order's transactions and fee entries via GraphQL; { ok, transactions } or { ok: false, status }. */
async function fetchTransactions(ctx, shopifyId) {
    if (!SHOPIFY_ORDER_ID_RE.test(String(shopifyId))) return { ok: false, status: null };
    const body = JSON.stringify({ query: TX_QUERY, variables: { id: `gid://shopify/Order/${shopifyId}` } });
    for (let attempt = 1; attempt <= RETRY_MAX_ATTEMPTS; attempt++) {
        const r = await shopifyFetch(ctx, `${ctx.base}/graphql.json`, { method: 'POST', body });
        if (!r.ok) return { ok: false, status: r.status };
        let data;
        try { data = await r.res.json(); } catch (_parseErr) { data = null; }
        if (!data || typeof data !== 'object') return { ok: false, status: r.status };
        const errors = Array.isArray(data.errors) ? data.errors : [];
        const throttled = errors.some((x) => x && x.extensions && x.extensions.code === 'THROTTLED');
        if (throttled) {
            const delay = retryDelayMs(429, null, attempt);
            if (delay === null) return { ok: false, status: 429 };
            await sleep(delay);
            continue;
        }
        if (errors.length) return { ok: false, status: 'graphql' };
        const order = data.data && data.data.order;
        if (!order || !Array.isArray(order.transactions)) return { ok: false, status: 'noorder' };
        return { ok: true, transactions: order.transactions };
    }
    return { ok: false, status: 429 };
}

/** Every website Shopify ledger row (keyset paging by id; only the planner's columns). */
async function fetchLedgerRows(db) {
    const rows = [];
    let afterId = null;
    for (let page = 0; page < LEDGER_MAX_PAGES; page++) {
        let q = db.from('sales_ledger').select(LEDGER_COLUMNS).in('Source', SHOPIFY_SOURCES);
        if (afterId !== null) q = q.gt('id', afterId);
        const { data, error } = await q.order('id', { ascending: true }).limit(LEDGER_PAGE_SIZE);
        if (error) throw new RunStop(safeMessage('database', error.code));
        if (!data || data.length === 0) return rows;
        rows.push(...data);
        afterId = data[data.length - 1].id;
    }
    throw new RunStop(MSG.ledgerPages);
}

/**
 * Rows of the same orders that sit under any OTHER source (id, order_id, Source only), so an order that
 * mixes a website and a marketplace source is detected and skipped instead of planned.
 */
async function fetchSourceContext(db, orderIds) {
    const ids = [...new Set(orderIds.map((x) => String(x)))];
    const others = [];
    for (let i = 0; i < ids.length; i += ORDER_ID_CHUNK) {
        const chunk = ids.slice(i, i + ORDER_ID_CHUNK);
        const { data, error } = await db.from('sales_ledger').select(CONTEXT_COLUMNS).in('order_id', chunk).limit(LEDGER_PAGE_SIZE);
        if (error) throw new RunStop(safeMessage('database', error.code));
        if (Array.isArray(data) && data.length >= LEDGER_PAGE_SIZE) throw new RunStop(MSG.contextFull);
        (data || []).forEach((r) => { if (!isShopifyScopeRow(r)) others.push(r); });
    }
    return others;
}

/** Reads the ledger and Shopify and builds every order plan (shared by preview and apply). */
async function collectPlans(config) {
    if (typeof fetch !== 'function') throw new RunStop(MSG.noFetch);
    const db = createDb(config);
    const ctx = {
        domain: config.domain,
        base: `https://${config.domain}/admin/api/${config.apiVersion}`,
        token: null,
        servedVersion: null
    };

    console.log('Reading website Shopify ledger rows...');
    const scopeRows = (await fetchLedgerRows(db)).filter(isShopifyScopeRow);
    const contextRows = await fetchSourceContext(db, scopeRows.map((r) => r.order_id));
    console.log(`Ledger: ${scopeRows.length} website Shopify row(s); ${contextRows.length} row(s) of the same orders under another source.`);

    await getShopifyAccessToken(ctx, config);
    const shopifyOrders = await fetchShopifyOrders(ctx);
    const shopifyCount = await fetchShopifyOrderCount(ctx);
    console.log(`Shopify: ${shopifyOrders.length} order(s) listed; store count ${shopifyCount === null ? 'unreadable' : shopifyCount}.`);
    if (shopifyCount !== null && shopifyCount !== shopifyOrders.length) {
        console.warn('WARNING: Shopify listed a different number of orders than its own count. Unlisted orders resolve as unknown.');
    }

    const { orders, skipped } = groupScopedOrders(scopeRows.concat(contextRows));
    const nameIndex = buildNameIndex(shopifyOrders);
    const shopifyById = new Map(shopifyOrders.map((o) => [o.id, o]));
    const plans = skipped.map((s) => ({
        orderId: s.orderId, shopifyId: null, via: null, state: 'skipped', reasons: [s.reason], flags: [], writes: [], summary: null
    }));
    const keys = [...orders.keys()].sort();
    for (let k = 0; k < keys.length; k++) {
        const orderId = keys[k];
        const rows = orders.get(orderId);
        const resolved = resolveShopifyId(rows, nameIndex);
        if (!resolved.id) {
            plans.push(planOrder(rows, { shopifyId: null, via: null, reason: resolved.reason }));
            continue;
        }
        const so = shopifyById.get(resolved.id);
        const refunds = so ? so.refunds : null;
        if (rows.some((r) => isRealFeeSource(r.fee_source))) {
            plans.push(planOrder(rows, { shopifyId: resolved.id, via: resolved.via, captures: null, refunds }));
            continue;
        }
        console.log(`  reading payment record ${k + 1}/${keys.length}: ${printable(orderId, 20)}`);
        const tx = await fetchTransactions(ctx, resolved.id);
        if (!tx.ok) {
            console.warn(`  ${printable(orderId, 20)}: ${safeMessage('transactions', tx.status)} Order skipped.`);
            plans.push({
                orderId, shopifyId: resolved.id, via: resolved.via, state: 'fetch-failed', reasons: ['fetch-failed'],
                flags: [], writes: [], summary: null
            });
        } else {
            plans.push(planOrder(rows, { shopifyId: resolved.id, via: resolved.via, captures: summarizeCaptures(tx.transactions), refunds }));
        }
        await sleep(SHOPIFY_PAUSE_MS);
    }
    plans.sort((a, b) => (String(a.orderId) < String(b.orderId) ? -1 : (String(a.orderId) > String(b.orderId) ? 1 : 0)));
    return { plans, scopeRows, servedVersion: ctx.servedVersion, db };
}

/** Writes one new file under scratch/ (never overwrites); returns its path relative to the repo. */
function writeScratchFile(fileName, content) {
    const dir = path.join(__dirname, '..', 'scratch');
    fs.mkdirSync(dir, { recursive: true });
    const full = path.join(dir, fileName);
    try {
        fs.writeFileSync(full, content, { encoding: 'utf8', flag: 'wx' });
    } catch (_writeErr) {
        throw new RunStop(MSG.fileExists);
    }
    return path.join('scratch', fileName);
}

function fileStamp() {
    return new Date().toISOString().replace(/[:.]/g, '-');
}

/** The ledger rows a list of plans writes (before-values from the read). */
function rowsWrittenBy(plans, scopeRows) {
    const ids = new Set();
    plans.forEach((p) => (p.writes || []).forEach((w) => ids.add(String(w.id))));
    return scopeRows.filter((r) => ids.has(String(r.id)));
}

/** Builds and writes the rollback CSV (every in-scope row) and SQL (every row the plan writes). */
function writeRollbackFiles(label, stamp, plans, scopeRows) {
    let csv;
    let sql;
    const touched = rowsWrittenBy(plans, scopeRows);
    try {
        csv = buildRollbackCsv(scopeRows);
        sql = buildRollbackSql(touched);
    } catch (_buildErr) {
        throw new RunStop(MSG.badRollback);
    }
    const csvPath = writeScratchFile(`${FILE_PREFIX}-rollback-${label}-${stamp}.csv`, csv);
    const sqlPath = writeScratchFile(`${FILE_PREFIX}-rollback-${label}-${stamp}.sql`, sql);
    const subCent = touched.filter((r) => typeof r.actual_payout === 'number' && !isWholeCents(r.actual_payout)).length;
    return { csvPath, sqlPath, touchedCount: touched.length, subCent };
}

function money(c) {
    return Number.isInteger(c) ? (c / 100).toFixed(2) : '-';
}

/** Prints the per-order table and the totals. */
function printPlanReport(plans) {
    console.log('');
    console.log('ORDER     STATE          CAPTURED      FEE   PAYOUT  REF.TAX  REASONS / FLAGS');
    plans.forEach((p) => {
        const s = p.summary || {};
        const extra = [(p.reasons || []).join(' '), (p.flags || []).length ? 'flags: ' + p.flags.join(' ') : ''].filter(Boolean).join(' | ');
        console.log(`${printable(p.orderId, 9).padEnd(9)} ${printable(p.state, 13).padEnd(13)} ${money(s.captureCents).padStart(9)} `
            + `${money(s.feeCents).padStart(8)} ${money(s.payoutCents).padStart(8)} ${money(plannedTaxCents(p)).padStart(8)}  ${printable(extra, 80)}`);
    });

    const tally = (list) => list.reduce((m, x) => { m[x] = (m[x] || 0) + 1; return m; }, {});
    const fmtTally = (t) => Object.keys(t).sort().map((k) => `${k} ${t[k]}`).join(', ') || 'none';
    const byState = tally(plans.map((p) => p.state));
    const unknownReasons = tally(plans.filter((p) => p.state === 'unknown').flatMap((p) => p.reasons));
    const unresolvedReasons = tally(plans.filter((p) => p.state === 'unresolved' || p.state === 'skipped').flatMap((p) => p.reasons));
    const flags = tally(plans.flatMap((p) => p.flags || []));
    const writes = plans.flatMap((p) => p.writes || []);
    const feeWrites = writes.filter((w) => 'fee_source' in w.payload);
    const taxWrites = writes.filter((w) => 'refunded_tax' in w.payload);
    const feeSum = feeWrites.reduce((m, w) => m + moneyToCents(w.payload.transaction_fees), 0);
    const diffSum = plans.filter((p) => p.state === 'known' && p.summary && Number.isInteger(p.summary.storedFeeCents))
        .reduce((m, p) => m + (p.summary.feeCents - p.summary.storedFeeCents), 0);
    const taxSum = taxWrites.reduce((m, w) => m + moneyToCents(w.payload.refunded_tax), 0);

    console.log('');
    console.log(`Orders by state: ${fmtTally(byState)}`);
    console.log(`Unknown fee, by reason: ${fmtTally(unknownReasons)}`);
    console.log(`Unresolved or skipped, by reason: ${fmtTally(unresolvedReasons)}`);
    console.log(`Flags for review: ${fmtTally(flags)}`);
    console.log(`Planned writes: ${writes.length} row(s); real fee on ${feeWrites.length} row(s) totalling ${money(feeSum)}; `
        + `refunded tax on ${taxWrites.length} row(s) totalling ${money(taxSum)}.`);
    console.log(`Real fee minus the stored fee on the fee rows: ${money(diffSum)} (stored column only; the engine replay is authoritative).`);
}

async function runPreview(config) {
    console.log('PREVIEW (read-only): nothing in the database will change.');
    const { plans, scopeRows, servedVersion } = await collectPlans(config);
    printPlanReport(plans);
    const stamp = fileStamp();
    const previewPath = writeScratchFile(`${FILE_PREFIX}-preview-${stamp}.csv`, buildPreviewCsv(plans));
    const rb = writeRollbackFiles('preview', stamp, plans, scopeRows);
    const fp = planFingerprint(plans);
    console.log('');
    console.log(`Shopify API version requested ${config.apiVersion}; served ${servedVersion || 'not reported'}.`);
    console.log(`Preview CSV: ${previewPath}`);
    console.log(`Rollback CSV (every in-scope row): ${rb.csvPath}`);
    console.log(`Rollback SQL (the ${rb.touchedCount} row(s) the plan writes): ${rb.sqlPath}`);
    if (rb.subCent) console.log(`Note: ${rb.subCent} old payout value(s) carry sub-cent digits; the rollback SQL restores them to the cent.`);
    console.log(`Plan fingerprint: ${fp}`);
    console.log('No rows were written. After review, apply exactly this plan with:');
    console.log(`  node scripts/backfill-shopify-operational-data.js --apply --confirm ${fp}`);
}

async function runApply(config, confirm) {
    console.log('APPLY: re-reading the ledger and Shopify and re-planning before any write.');
    const { plans, scopeRows, servedVersion, db } = await collectPlans(config);
    printPlanReport(plans);
    console.log(`Shopify API version requested ${config.apiVersion}; served ${servedVersion || 'not reported'}.`);
    const fp = planFingerprint(plans);
    if (fp !== confirm) {
        console.error('REFUSED: the fresh plan differs from the reviewed preview (fingerprint mismatch). Nothing written. Run the preview again.');
        process.exitCode = 2;
        return;
    }
    const writeCount = plans.reduce((m, p) => m + (p.writes || []).length, 0);
    if (writeCount === 0) {
        console.log('The plan has no writes. Nothing to do.');
        return;
    }
    const stamp = fileStamp();
    const rb = writeRollbackFiles('apply', stamp, plans, scopeRows);
    console.log(`Rollback CSV written before any update: ${rb.csvPath}`);
    console.log(`Rollback SQL written before any update: ${rb.sqlPath}`);
    if (rb.subCent) console.log(`Note: ${rb.subCent} old payout value(s) carry sub-cent digits; the rollback SQL restores them to the cent.`);

    let done = 0;
    const result = await applyPlan(db, plans, () => {
        done++;
        if (done % 10 === 0 || done === writeCount) console.log(`  ${done}/${writeCount} update(s) sent`);
    });
    console.log('');
    console.log(`Result: updated ${result.updated}, changed since review ${result.changedSinceReview.length}, failed ${result.failed.length}.`);
    result.changedSinceReview.forEach((id) => console.log(`  changed since review (not written): ${printable(id, 36)}`));
    result.failed.forEach((id) => console.log(`  failed (not written): ${printable(id, 36)}`));

    // A rollback limited to the rows actually updated (skipped or failed rows must not be "restored").
    const skippedIds = new Set(result.changedSinceReview.concat(result.failed).map((x) => String(x)));
    const updatedRows = rowsWrittenBy(plans, scopeRows).filter((r) => !skippedIds.has(String(r.id)));
    try {
        const sqlPath = writeScratchFile(`${FILE_PREFIX}-rollback-apply-${stamp}-updated-only.sql`, buildRollbackSql(updatedRows));
        console.log(`Rollback SQL for the ${updatedRows.length} updated row(s) only: ${sqlPath}`);
    } catch (_rbErr) {
        console.warn('WARNING: the updated-only rollback SQL could not be written; use the full rollback SQL above minus the skipped rows.');
    }
    if (result.changedSinceReview.length || result.failed.length) process.exitCode = 1;
}

async function main(argv) {
    const args = parseArgs(argv);
    if (args.error) {
        console.error(args.error);
        process.exitCode = 2;
        return;
    }
    const cfg = readConfig(loadEnvLocal());
    if (cfg.error) {
        console.error(cfg.error);
        process.exitCode = 1;
        return;
    }
    try {
        if (args.mode === 'apply') await runApply(cfg.config, args.confirm);
        else await runPreview(cfg.config);
    } catch (caught) {
        const text = (caught instanceof RunStop) ? caught.safeText : MSG.unexpected;
        console.error(text);
        process.exitCode = 1;
    }
}

module.exports = {
    SHOPIFY_SOURCES,
    parseArgs,
    isValidApiVersion,
    resolveApiVersion,
    isShopifyScopeRow,
    groupScopedOrders,
    buildNameIndex,
    resolveShopifyId,
    moneyToCents,
    summarizeCaptures,
    refundedTaxFromRefunds,
    refundedTaxForRow,
    shopifyRefundedCents,
    pickPaymentRow,
    planOrder,
    planFingerprint,
    csvTextCell,
    csvNumberCell,
    buildRollbackCsv,
    buildRollbackSql,
    buildPreviewCsv,
    parseNextLink,
    retryDelayMs,
    safeMessage,
    applyPlan
};

if (require.main === module) {
    main(process.argv.slice(2));
}
