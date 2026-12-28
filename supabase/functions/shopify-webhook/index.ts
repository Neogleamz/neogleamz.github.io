// deno-lint-ignore-file no-explicit-any
import { serve } from "std/http/server.ts"
import { createClient } from "@supabase/supabase-js"

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

async function hashPII(rawStr: any) {
    if (rawStr === null || rawStr === undefined) return null;
    const str = String(rawStr);
    if (str.trim() === '') return null;
    const msgUint8 = new TextEncoder().encode(str.trim().toLowerCase());
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}
// --- CORS ALLOWLIST (BEGIN) ---
// Byte-identical copy in shopify-webhook/index.ts and shopify-force-sync/index.ts:
// tests/edge-function-security.test.js compares the two blocks and evaluates this one, so keep it
// self-contained: no imports, no outer variables, and only `: string` / `: any` annotations.
// An allowed origin is echoed exactly; any other or missing origin gets NO allow-origin header
// (never a wildcard). Server-to-server callers (Shopify, the force-sync proxy call, scripts) send no
// Origin header, so CORS does not apply to them.
const CORS_ALLOWED_ORIGINS: string[] = [
    'https://neogleamz.github.io',
    'http://127.0.0.1:5500',
    'http://localhost:5500'
];

function buildCorsHeaders(originHeader: any) {
    const headers: any = {
        'Vary': 'Origin',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
    };
    if (typeof originHeader === 'string' && CORS_ALLOWED_ORIGINS.indexOf(originHeader) !== -1) {
        headers['Access-Control-Allow-Origin'] = originHeader;
    }
    return headers;
}
// --- CORS ALLOWLIST (END) ---

// --- ERROR REPLY (BEGIN) ---
// Byte-identical copy in shopify-webhook/index.ts and shopify-force-sync/index.ts:
// tests/edge-function-security.test.js compares the two blocks and evaluates this one, so keep it
// self-contained: no imports, no outer variables (the platform crypto is reached as globalThis.crypto),
// and only `: string` / `: any` annotations.
// Every reply is JSON with the per-request CORS headers. A server fault answers with one fixed sentence
// plus a short reference code; the full detail is logged server-side under the same code and is never
// returned to the caller.
const SERVER_FAULT_MESSAGE = 'The request could not be completed. Please try again, or report this reference code.';

function replyHeaders(corsHeaders: any) {
    return { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
}

function buildErrorRef() {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    return 'REF-' + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function serverFaultBody(ref: string) {
    return { error: `${SERVER_FAULT_MESSAGE} (ref ${ref})`, ref };
}
// --- ERROR REPLY (END) ---

// --- SIGNATURE VERIFY (BEGIN) ---
// tests/edge-function-security.test.js extracts and evaluates this exact block with Node's Web
// Crypto, so keep it self-contained: no imports, no outer variables, and only the `: string`,
// `: ArrayBuffer` and `: Uint8Array | null` annotations. crypto.subtle.verify is the platform's
// built-in HMAC check (no hand-written comparison of the header against a computed digest).
function base64ToUint8Array(base64: string): Uint8Array | null {
    try {
        const binaryStr = atob(base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
        }
        return bytes;
    } catch {
        return null;
    }
}

async function verifyShopifyWebhook(rawBuffer: ArrayBuffer, hmacHeader: string, secret: string) {
    if (!secret || !hmacHeader) return false;
    const sigBytes = base64ToUint8Array(hmacHeader);
    if (!sigBytes) return false;
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify']
    );
    return await crypto.subtle.verify('HMAC', key, sigBytes, rawBuffer);
}
// --- SIGNATURE VERIFY (END) ---

// --- REQUEST ROUTING (BEGIN) ---
// tests/edge-function-security.test.js extracts and evaluates this exact block, so keep it
// self-contained: no imports, no outer variables (the platform crypto is reached as globalThis.crypto),
// and only `: string` / `: any` annotations.
//
// Which request data is trusted, and why:
// - A request that carries a signature header is always handled as a signed delivery. Its signature is
//   verified over the raw bytes BEFORE anything is parsed, so the parsed body is trusted only once verified.
// - The topic and event-id headers are NOT covered by the signature (it covers the body only). They are
//   format-checked here (text, not blank, at most 200 characters, no control characters) and used only
//   for routing and the duplicate-delivery check. A delivery without an event id gets a stable id derived
//   from a SHA-256 of its signed bytes, so the duplicate check still applies to it.
// - A request without a signature header is never a delivery. It must come from a signed-in admin, its
//   body is capped and parsed only after that check, and the only thing it may ask for is a replay of a
//   stored event (the replayed body always comes from storage, never from the request).
const HEADER_VALUE_MAX_LENGTH = 200;
const UNSIGNED_BODY_MAX_BYTES = 4096;
const SAFE_EVENT_ID_PATTERN = /^[A-Za-z0-9._:+-]+$/;

/** 'signed' when a non-blank signature header is present (always verified first), otherwise 'admin'. */
function classifyRequest(signatureHeader: any) {
    return typeof signatureHeader === 'string' && signatureHeader.trim() !== '' ? 'signed' : 'admin';
}

/** A metadata value must be text, not blank, at most 200 characters, with no control characters. */
function isValidHeaderValue(value: any) {
    if (typeof value !== 'string') return false;
    if (value.trim() === '' || value.length > HEADER_VALUE_MAX_LENGTH) return false;
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code < 32 || code === 127) return false;
    }
    return true;
}

/** An admin-supplied event id is a lookup key and appears in log lines, so it is limited to safe characters. */
function isSafeEventId(value: any) {
    return isValidHeaderValue(value) && SAFE_EVENT_ID_PATTERN.test(value);
}

/** Stable event id for a delivery that arrived without one: 'sha256-' plus the hex digest of the signed bytes. */
async function deriveEventId(rawBuffer: any) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', rawBuffer);
    return 'sha256-' + Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
// --- REQUEST ROUTING (END) ---
// GRAPHQL Fetch completely removed due to Shopify Dev Dashboard API constraints.
// System strictly relies on Webhook pushed payloads.

// recipe_item_uuid is a uuid column. Raw items (and any unmapped SKU) legitimately have
// no recipe, so we must store null rather than a product-name string (which would throw
// 22P02 invalid input syntax for type uuid and abort the whole ledger insert).
const isUuid = (s: any) =>
    typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// --- LABEL TAG PARSER (BEGIN) ---
// tests/webhook-label-tags.test.js extracts and evaluates this exact block, so keep it
// self-contained: no imports, no outer variables, and only `: string` / `: string[]` annotations.
const LABEL_TAG_MAX_CENTS = 50000; // $500.00: a single label above this is a typo, never stored

/**
 * Sums every "Label:" / "Cost:" postage tag on a Shopify order, in integer cents (owner Q-5).
 * - The keyword must START a tag (Shopify tags are comma-separated), so "Relabel: 3" never matches.
 * - The amount is parsed as a string ("4.55", "$4.55", "4.5", "6", "4.55 USD"), never parseFloat.
 * - Every distinct amount is summed: a second tag is a second (or return) label.
 * - The same amount retyped under the same keyword ("Label: 4.55" and "label: $4.55") counts ONCE.
 *   A genuine second label at the identical price is recorded with the other keyword ("Cost: 4.55").
 * - Zero, negative, non-numeric, more than 2 decimals, trailing text, or above the cap is rejected
 *   with a console.warn (never silent) and contributes nothing (owner Q-9).
 * @returns {{cents: number, rejected: string[]}} Summed cents and the rejected tags (for logs only).
 */
function parseLabelTagCents(tagsStr: string) {
    const rejected: string[] = [];
    const seen = new Set();
    let cents = 0;
    String(tagsStr ?? '').split(',').forEach((rawTag) => {
        const tag = rawTag.trim();
        const kw = /^(label|cost)\s*:\s*(.*)$/i.exec(tag);
        if (!kw) return;
        const amt = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?(?:\s*usd)?$/i.exec(kw[2].trim());
        if (!amt) {
            rejected.push(tag);
            console.warn(`[LabelTag] Rejected "${tag}": amount is not a plain dollar value (max 2 decimals).`);
            return;
        }
        const tagCents = Number(amt[1]) * 100 + Number((amt[2] || '').padEnd(2, '0'));
        if (!(tagCents > 0)) {
            rejected.push(tag);
            console.warn(`[LabelTag] Rejected "${tag}": amount must be greater than zero.`);
            return;
        }
        if (tagCents > LABEL_TAG_MAX_CENTS) {
            rejected.push(tag);
            console.warn(`[LabelTag] Rejected "${tag}": amount is above the ${LABEL_TAG_MAX_CENTS / 100} dollar cap.`);
            return;
        }
        const dedupeKey = kw[1].toLowerCase() + ':' + tagCents;
        if (seen.has(dedupeKey)) {
            console.warn(`[LabelTag] "${tag}" repeats an amount already counted under the same keyword; counted once.`);
            return;
        }
        seen.add(dedupeKey);
        cents += tagCents;
    });
    return { cents, rejected };
}
// --- LABEL TAG PARSER (END) ---

// --- LABEL POSTAGE PRECEDENCE (BEGIN) ---
// tests/webhook-label-tags.test.js extracts and evaluates this exact block too, so keep it
// self-contained: no imports, no outer variables, and only `: string` / `: number` / `: any`
// annotations (each optionally `[]`), with no return types or generics.
// Plan: docs/plans/feat-label-cost-source-2.md section 3.3 (precedence decision table).
//
// Postage is an ORDER-level fact (the engine sums it across rows), so it is decided once per order
// from ALL existing rows plus the summed tag, never row by row:
// - A row with cost > 0 whose postage_source is anything but 'label_tag' is PROTECTED from a tag:
//   'billing_csv', 'manual', 'etsy_statement', legacy NULL (every pre-June cost), a contradictory
//   'not_required' with a cost, and any unrecognised value (fail safe). One protected row keeps the
//   whole order as is ('keep'); an agreeing tag never stamps a legacy row (owner Q-B2-4).
// - Otherwise a tag > 0 is ADOPTED on the first active row as 'label_tag', and every other row that
//   still holds an older tag cost is cleared to 0 with an explicit NULL source (no double count).
// - No valid tag ('idle') changes nothing: removing a tag never erases a stored cost.
// - An order with no active row cannot carry the tag, so the tag is not stored ('keep' plus a warning).
// - Ghost rows (line removed in Shopify): a tag cost or a zero cost is cleared; a protected or legacy
//   cost is left untouched (owner Q-B2-3).

/** Stored dollars (number or numeric string) to integer cents. Comparisons never use float equality. */
function postageCents(value: any) {
    const dollars = parseFloat(value);
    return Number.isFinite(dollars) ? Math.round(dollars * 100) : 0;
}

/**
 * Decides the order-level postage outcome.
 * @returns {{mode: 'idle'|'keep'|'adopt', clearIds: string[], warn: string}}
 */
function resolveOrderPostage(existingRows: any[], tagCents: number, hasFirstActive: any = true) {
    const rows = Array.isArray(existingRows) ? existingRows : [];
    const tag = Number.isFinite(tagCents) && tagCents > 0 ? Math.round(tagCents) : 0;
    if (tag <= 0) return { mode: 'idle', clearIds: [], warn: '' };

    const tagRowIds: string[] = [];
    let storedCents = 0;
    let protectedRows = 0;
    let noLabelMarker = false;
    rows.forEach((r: any) => {
        if (!r) return;
        const cents = postageCents(r.actual_shipping_cost);
        if (!(cents > 0)) {
            if (r.postage_source === 'not_required') noLabelMarker = true;
            return;
        }
        storedCents += cents;
        if (r.postage_source === 'label_tag') tagRowIds.push(String(r.id));
        else protectedRows++;
    });

    if (protectedRows > 0) {
        let warn = '';
        if (tagRowIds.length > 0) {
            warn = `mixed postage rows left as is (tag ${tag} cents, stored ${storedCents} cents).`;
        } else if (tag !== storedCents) {
            warn = `tag ${tag} cents ignored; protected stored postage ${storedCents} cents kept.`;
        }
        return { mode: 'keep', clearIds: [], warn };
    }
    if (!hasFirstActive) {
        return { mode: 'keep', clearIds: [], warn: `tag ${tag} cents not stored: the order has no active line to carry it.` };
    }
    const warn = noLabelMarker ? `tag ${tag} cents adopted over a "no label needed" marker.` : '';
    return { mode: 'adopt', clearIds: tagRowIds, warn };
}

/**
 * The postage for one row under the order decision.
 * source: undefined = leave the column out of the write; null = explicit clear; 'label_tag' = stamp.
 * existingRow is null for an insert (a new line), whose kept cost is therefore 0.
 */
function postageForRow(decision: any, existingRow: any, isFirstActive: any, tagCents: number) {
    const kept = existingRow ? postageCents(existingRow.actual_shipping_cost) : 0;
    if (!decision || decision.mode !== 'adopt') return { cents: kept, source: undefined };
    if (isFirstActive) return { cents: Math.round(tagCents), source: 'label_tag' };
    if (existingRow && decision.clearIds.indexOf(String(existingRow.id)) !== -1) return { cents: 0, source: null };
    return { cents: kept, source: undefined };
}

/** A ghost row's postage is cleared only when it is a tag cost or already zero (rows 19-20). */
function ghostPostage(existingRow: any) {
    const cents = existingRow ? postageCents(existingRow.actual_shipping_cost) : 0;
    const source = existingRow ? existingRow.postage_source : null;
    return { clear: !(cents > 0) || source === 'label_tag' };
}
// --- LABEL POSTAGE PRECEDENCE (END) ---

// --- FEE TAX DECISIONS (BEGIN) ---
// tests/webhook-fee-tax-helpers.test.js extracts and evaluates this exact block, so keep it
// self-contained: no outer variables, no async code, and only `: string` / `: number` / `: any`
// annotations (each optionally `[]`), with no return types or generics.
// Plan: docs/plans/feat-profit-numbers-fix-pass3.md (webhook section).
//
// Fee: a fee stored from a payment record (a REAL source) is never replaced by the webhook's own
// estimate. The lock is order-wide: if any stored row of the order holds a REAL source, no row of
// that order gets a fee or fee source written, and the order's first active row takes the stored
// real fee into its stored net (every other row takes 0), so the fee is counted once per order.
// Refunded tax: exact line-item tax plus shipping-refund tax from the refund records, as a positive
// dollar amount; unknown (null) whenever a needed value is missing or unreadable.

/** Fee sources that come from a payment record. Exact string match only (no trimming or case folding). */
const WEBHOOK_REAL_FEE_SOURCES = ['shopify_order_tx', 'shopify_balance_tx', 'channel_report'];
/** Largest value the refunded tax column holds (numeric(10,2)), in cents. */
const REFUNDED_TAX_MAX_CENTS = 9999999999;

function isRealFeeSource(src: any) {
    return typeof src === 'string' && WEBHOOK_REAL_FEE_SOURCES.indexOf(src) !== -1;
}

/** A number or numeric string to integer cents; null for anything empty, non-numeric or non-finite. */
function moneyToCents(value: any) {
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

/** Order-wide lock from the stored rows: locked when any row holds a REAL fee source. */
function storedFeeLock(existingRows: any[]) {
    const rows = Array.isArray(existingRows) ? existingRows : [];
    let locked = false;
    let feeCents = 0;
    rows.forEach((r: any) => {
        if (!r || typeof r !== 'object' || !isRealFeeSource(r.fee_source)) return;
        locked = true;
        const c = moneyToCents(r.transaction_fees);
        if (c !== null && c >= 0 && c > feeCents) feeCents = c;
    });
    return { locked, feeCents };
}

/**
 * What one updated row writes and uses for its net. Unlocked: the fresh estimate for both.
 * Locked: no fee written (0) and the net uses the stored real fee on the first active row only.
 */
function feeWriteDecision(lock: any, isFirstRow: any, freshFee: any) {
    const fresh = (typeof freshFee === 'number' && Number.isFinite(freshFee)) ? freshFee : 0;
    if (!lock || lock.locked !== true) return { locked: false, fee: fresh, netFee: fresh };
    const storedCents = (typeof lock.feeCents === 'number' && Number.isFinite(lock.feeCents)) ? lock.feeCents : 0;
    return { locked: true, fee: 0, netFee: isFirstRow ? storedCents / 100 : 0 };
}

/** Stored net for an updated row. Returned row: -cogs - postage. Sales tax is never part of the net. */
function updatedRowNet(isReturnedRow: any, row: any, netFee: number, dbShippingCost: number, dbCogs: number) {
    if (isReturnedRow) return -(dbCogs) - (dbShippingCost);
    return row.subtotal + row.shipping - row.discount_amount - netFee - dbShippingCost - dbCogs;
}

/**
 * Exact refunded tax (dollars) from the refund records, or null when it is not known.
 * Only refunds with at least one refund line item or one shipping-refund adjustment contribute;
 * a refund with neither (amount only) adds nothing. Values are summed as absolute cents.
 */
function refundedTaxFromRefunds(refunds: any) {
    try {
        if (!Array.isArray(refunds) || refunds.length === 0) return null;
        let known = false;
        let totalCents = 0;
        for (let i = 0; i < refunds.length; i++) {
            const r = refunds[i];
            if (!r || typeof r !== 'object') continue;
            const lines = Array.isArray(r.refund_line_items) ? r.refund_line_items : [];
            const adjustments = Array.isArray(r.order_adjustments) ? r.order_adjustments : [];
            const shipping = adjustments.filter((a: any) => a && typeof a === 'object' && a.kind === 'shipping_refund');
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

/** The order's refunded tax goes only on rows that carry a positive refunded amount. */
function refundedTaxForRow(orderTax: any, rowRefundedAmount: any) {
    if (typeof orderTax !== 'number' || !Number.isFinite(orderTax)) return null;
    return (typeof rowRefundedAmount === 'number' && rowRefundedAmount > 0) ? orderTax : null;
}
// --- FEE TAX DECISIONS (END) ---

// --- REFUNDED AMOUNT DECISION (BEGIN) ---
// tests/webhook-refunded-amount.test.js extracts and evaluates this exact block, so keep it
// self-contained: no outer variables, no async code, and only `: string` / `: number` / `: any`
// annotations, with no return types or generics.
// Plan: docs/plans/fix-refund-amount-sync.md.
//
// The order's refunded amount is Shopify's total_refunded; when that is empty or 0 it is the sum of
// the successful refund transactions. It is stored on every fully returned row AND on the order's
// first active row, so a refund with no returned line (shipping-only or amount-only) is recorded too.

/** The order's total refunded amount in dollars (a plain float sum, unchanged from the handler). */
function orderRefundedTotal(totalRefunded: any, refunds: any) {
    let orderTotalRefunded = parseFloat(totalRefunded) || 0;
    if (orderTotalRefunded === 0 && refunds && refunds.length > 0) {
        refunds.forEach((r: any) => {
            if (r.transactions) {
                r.transactions.forEach((t: any) => {
                    if (t.kind === 'refund' && t.status === 'success') {
                        orderTotalRefunded += parseFloat(t.amount || 0);
                    }
                });
            }
        });
    }
    return orderTotalRefunded;
}

/** What one row stores: the order total on a fully returned row or the first active row, else 0. */
function rowRefundedAmountFor(orderTotal: number, isReturned: any, isFirstActiveRow: any) {
    return (isReturned || isFirstActiveRow) ? orderTotal : 0;
}
// --- REFUNDED AMOUNT DECISION (END) ---

// --- ORDER HEADER DECISION (BEGIN) ---
// tests/webhook-order-header.test.js extracts and evaluates this exact block, so keep it
// self-contained: no outer variables, no async code, and only `: string` / `: number` / `: any`
// annotations, with no return types or generics.
// Plan: docs/plans/feat-profit-forensicz-phase-3-pass1.md (Step 4).
//
// Builds the public.sales_orders row (one per order) from values the handler already has. The header
// mirrors what the order's ledger lines carry, so header and lines agree:
// - Shipping, tax, order total and outstanding balance sit on the first active line only. When the
//   order has no active line (every line returned or cancelled) the lines carry 0 for all four, and so
//   does the header (mirrors the lines; Batch 2 compares header and lines).
// - The refunded amount is the order's total refund (the lines carry it on returned rows and the
//   first active row).
// - Refunded tax is written only when it is known and the order has a refund (the lines store it only
//   on refund-carrying rows). Otherwise the key is left out, so a stored value is never blanked.
// Money is whole cents, finite, at least 0 (anything else is 0), rounded half up like the engine.
// Text is kept as given and cut to 64 characters. A header that would break the table's limits
// (order id empty or over 64 characters, money over 10,000,000.00) is not built: null is returned.

const ORDER_HEADER_TEXT_MAX = 64;
const ORDER_HEADER_MAX_CENTS = 1000000000;

/** A money value in whole cents (half up); 0 when it is not a finite number above 0. */
function orderHeaderCents(value: any) {
    const n = typeof value === 'number' ? value : ((typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100 + 1e-7);
}

/** Text trimmed and cut to 64 characters (code points), the same rule as the backfill and the CSV upload; null when missing or blank. */
function orderHeaderText(value: any) {
    if (value === null || value === undefined) return null;
    const s = String(value).trim();
    if (s === '') return null;
    return Array.from(s).slice(0, ORDER_HEADER_TEXT_MAX).join('');
}

/** The sales_orders upsert payload for one order, or null when no valid header can be built. */
function buildOrderHeaderPayload(input: any) {
    if (!input || typeof input !== 'object') return null;
    const orderId = (input.orderId === null || input.orderId === undefined) ? '' : String(input.orderId);
    const orderIdLength = Array.from(orderId).length;
    if (orderIdLength < 1 || orderIdLength > ORDER_HEADER_TEXT_MAX) return null;

    const active = input.hasActiveLine === true;
    const shippingCents = active ? orderHeaderCents(input.shipping) : 0;
    const taxCents = active ? orderHeaderCents(input.tax) : 0;
    const totalCents = active ? orderHeaderCents(input.orderTotal) : 0;
    const balanceCents = active ? orderHeaderCents(input.outstandingBalance) : 0;
    const refundedCents = orderHeaderCents(input.refundedAmount);

    const rt = input.refundedTax;
    const refundedTaxKnown = refundedCents > 0 && typeof rt === 'number' && Number.isFinite(rt) && rt >= 0;
    const refundedTaxCents = refundedTaxKnown ? Math.round(rt * 100 + 1e-7) : 0;

    const allCents = [shippingCents, taxCents, totalCents, balanceCents, refundedCents, refundedTaxCents];
    if (allCents.some((c: number) => c > ORDER_HEADER_MAX_CENTS)) return null;

    const saleDate = (typeof input.saleDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.saleDate)) ? input.saleDate : null;

    const payload: any = {
        order_id: orderId,
        sale_date: saleDate,
        source: orderHeaderText(input.source),
        shipping_collected: shippingCents / 100,
        tax_collected: taxCents / 100,
        order_total: totalCents / 100,
        outstanding_balance: balanceCents / 100,
        refunded_amount: refundedCents / 100,
        ship_province: orderHeaderText(input.shipProvince),
        ship_country: orderHeaderText(input.shipCountry),
        written_by: 'webhook',
        updated_at: new Date().toISOString()
    };
    if (refundedTaxKnown) payload.refunded_tax = refundedTaxCents / 100;
    return payload;
}
// --- ORDER HEADER DECISION (END) ---

serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    if (!corsHeaders['Access-Control-Allow-Origin']) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: replyHeaders(corsHeaders) });
    }
    return new Response(null, { status: 204, headers: replyHeaders(corsHeaders) });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: replyHeaders(corsHeaders) })
  }

  const hmacHeader = req.headers.get('x-shopify-hmac-sha256');
  const shopifySecret = Deno.env.get('SHOPIFY_WEBHOOK_SECRET');
  let topic = req.headers.get('x-shopify-topic');
  const shopifyEventId = req.headers.get('x-shopify-webhook-id');
  // REQUEST ROUTING block: the signature header alone decides the path; the body is not read yet.
  const requestKind = classifyRequest(hmacHeader);

  let activeEventId: string | null = null;

  try {
    // Initialize Supabase Admin Client
    const supabase = createClient(supabaseUrl, supabaseKey)
    let payload: any = null;

    if (requestKind === 'admin') {
        // UI MANUALLY TRIGGERED REPLAY — no signature header, so an authenticated admin JWT is required
        // before the body is read.
        const authHeader = req.headers.get('authorization') || '';
        const token = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (!token) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Missing bearer token' }), {
                status: 401,
                headers: replyHeaders(corsHeaders)
            });
        }
        const { data: userData, error: userErr } = await supabase.auth.getUser(token);
        if (userErr || !userData?.user) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Invalid session token' }), {
                status: 401,
                headers: replyHeaders(corsHeaders)
            });
        }
        const { data: profile, error: profErr } = await supabase
            .from('user_profiles')
            .select('role')
            .eq('user_id', userData.user.id)
            .single();
        if (profErr || profile?.role !== 'admin') {
            return new Response(JSON.stringify({ error: 'Forbidden: Admin role required' }), {
                status: 403,
                headers: replyHeaders(corsHeaders)
            });
        }

        // Small body cap, then parse. A replay request carries only an action and an event id.
        const adminBuffer = await req.arrayBuffer();
        if (adminBuffer.byteLength > UNSIGNED_BODY_MAX_BYTES) {
            return new Response(JSON.stringify({ error: 'Request too large' }), {
                status: 413,
                headers: replyHeaders(corsHeaders)
            });
        }
        let adminRequest: any = null;
        try {
            adminRequest = JSON.parse(new TextDecoder().decode(adminBuffer));
        } catch {
            return new Response(JSON.stringify({ error: 'Bad request: body must be valid JSON' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }
        if (adminRequest === null || typeof adminRequest !== 'object' || adminRequest.action !== 'replay') {
            return new Response(JSON.stringify({ error: 'Bad request: unsupported action' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }

        // Input check: the event id is used as a lookup key, stored in the audit row and logged.
        const replayEventId = adminRequest.shopify_event_id;
        if (typeof replayEventId !== 'string' || replayEventId.length > 200 || !isSafeEventId(replayEventId)) {
            return new Response(JSON.stringify({ error: 'Bad request: invalid event id' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }

        // Audit trail (fail-closed): one admin_audit_logs row per replay, written with the
        // service-role client. Replay has no target user, so target_user_id is the admin too
        // (the column is NOT NULL with a foreign key to auth.users).
        const adminId = userData.user.id;
        const { error: auditErr } = await supabase.from('admin_audit_logs').insert({
            admin_id: adminId,
            target_user_id: adminId,
            action: 'webhook_replay',
            reason: replayEventId
        });
        if (auditErr) {
            console.error(`[WebhookReplay] audit row failed; replay refused (admin ${adminId}, event ${replayEventId}, code ${auditErr.code})`);
            return new Response(JSON.stringify({ error: 'Replay refused: audit log could not be written' }), {
                status: 500,
                headers: replyHeaders(corsHeaders)
            });
        }
        console.log(`[WebhookReplay] admin ${adminId} replayed event ${replayEventId}`);

        activeEventId = replayEventId;
        const { data: logEntry } = await supabase.from('shopify_webhook_logs').select('*').eq('shopify_event_id', activeEventId).single();
        if (!logEntry) {
            return new Response(JSON.stringify({ error: 'Log not found' }), {
                status: 404,
                headers: replyHeaders(corsHeaders)
            });
        }

        // Strictly replace caller payload & topic with stored DB record (prevent field injection)
        payload = structuredClone(logEntry.payload);
        topic = logEntry.topic || null;
    } else {
        // SIGNED SHOPIFY DELIVERY (NATIVE WEBHOOK INGESTION): verify the signature over the raw bytes
        // before anything is parsed.
        const rawBuffer = await req.arrayBuffer();
        if (!hmacHeader || !await verifyShopifyWebhook(rawBuffer, hmacHeader, shopifySecret || '')) {
            console.error("HMAC Verification Failed! Unauthorized access attempt.");
            return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: replyHeaders(corsHeaders) });
        }

        try {
            payload = JSON.parse(new TextDecoder().decode(rawBuffer));
        } catch {
            return new Response(JSON.stringify({ error: 'Bad request: body must be valid JSON' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }
        if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
            return new Response(JSON.stringify({ error: 'Bad request: body must be a JSON object' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }

        // The topic and event-id headers are not signed: format check only (REQUEST ROUTING block).
        if ((topic !== null && !isValidHeaderValue(topic)) || (shopifyEventId !== null && !isValidHeaderValue(shopifyEventId))) {
            return new Response(JSON.stringify({ error: 'Bad request: invalid request metadata' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }

        activeEventId = shopifyEventId !== null ? shopifyEventId : await deriveEventId(rawBuffer);
        const { error: logErr } = await supabase.from('shopify_webhook_logs').insert({
            shopify_event_id: activeEventId,
            topic: topic,
            payload: payload,
            status: 'pending'
        });
        if (logErr) {
            if (logErr.code === '23505') {
                // Short-circuit duplicate webhook deliveries already processed or actively in-flight
                const { data: existingLog } = await supabase
                    .from('shopify_webhook_logs')
                    .select('status, created_at')
                    .eq('shopify_event_id', activeEventId)
                    .single();
                const ageMs = existingLog?.created_at
                    ? (Date.now() - new Date(existingLog.created_at).getTime())
                    : Infinity;
                if (existingLog && (existingLog.status === 'processed' || (existingLog.status === 'pending' && ageMs < 120_000))) {
                    return new Response(JSON.stringify({ success: true, deduplicated: true }), {
                        status: 200,
                        headers: replyHeaders(corsHeaders)
                    });
                }
                // Stale pending or failed delivery: reclaim for retry
                await supabase
                    .from('shopify_webhook_logs')
                    .update({ status: 'pending' })
                    .eq('shopify_event_id', activeEventId);
            } else {
                console.error('Failed to log webhook', logErr);
            }
        }
    }

    // TOPIC ROUTER: If it's a product update/create, securely ingest the barcode
    if (topic === 'products/update' || topic === 'products/create') {
        const product = payload;
        const aliasUpsertPromises: any[] = [];
        
        if (product.variants && Array.isArray(product.variants)) {
            product.variants.forEach((variant: any) => {
                const sku = (variant.sku || "").trim();
                const barcode = String(variant.barcode || "").trim();
                if (sku) {
                    const upsertPayload: any = {
                        product_sku: sku,
                        is_shopify_synced: true,
                        platform: 'Shopify Webhook',
                        shopify_sku: sku
                    };
                    if (barcode) {
                        upsertPayload.barcode_value = barcode;
                    }
                    
                    aliasUpsertPromises.push(
                        supabase.from('storefront_aliases').upsert(upsertPayload, { onConflict: 'product_sku' })
                    );
                }
            });
        }
        
        if (aliasUpsertPromises.length > 0) {
            await Promise.all(aliasUpsertPromises).catch(err => {
                console.error("Failed to sync product variants:", err);
            });
        }
        if (activeEventId) {
            await supabase.from('shopify_webhook_logs').update({ status: 'processed' }).eq('shopify_event_id', activeEventId);
        }
        return new Response(JSON.stringify({ success: true, mode: 'product_update' }), {
            status: 200,
            headers: replyHeaders(corsHeaders)
        });
    }

    // TOPIC ROUTER: If it's a pure fulfillment create, handle lightweight tracking update
    if (topic === 'fulfillments/create') {
        const tracking_number = payload.tracking_numbers?.[0] || payload.tracking_number || null;
        const carrier_name = payload.tracking_company || null;
        const updateFields: Record<string, any> = { fulfillment_status: 'fulfilled' };
        if (tracking_number) updateFields.tracking_number = tracking_number;
        if (carrier_name) updateFields.carrier_name = carrier_name;

        const fulfilledLineItemIds = Array.isArray(payload.line_items)
            ? payload.line_items
                .map((li: any) => (li?.id !== null && li?.id !== undefined && String(li.id).trim() !== '') ? String(li.id).trim() : null)
                .filter(Boolean)
            : [];

        if (tracking_number || carrier_name) {
            if (fulfilledLineItemIds.length > 0) {
                const { data: updatedRows } = await supabase.from('sales_ledger')
                    .update(updateFields)
                    .eq('linked_order_id', String(payload.order_id))
                    .in('line_item_id', fulfilledLineItemIds)
                    .select('id');
                // Fallback for legacy rows whose line_item_id is NULL
                if (!updatedRows || updatedRows.length === 0) {
                    await supabase.from('sales_ledger')
                        .update(updateFields)
                        .eq('linked_order_id', String(payload.order_id));
                }
            } else {
                await supabase.from('sales_ledger')
                    .update(updateFields)
                    .eq('linked_order_id', String(payload.order_id));
            }
        }
        if (activeEventId) {
            await supabase.from('shopify_webhook_logs').update({ status: 'processed' }).eq('shopify_event_id', activeEventId);
        }
        return new Response(JSON.stringify({ success: true, mode: 'fulfillment_update' }), {
            status: 200,
            headers: replyHeaders(corsHeaders)
        });
    }

    // Default to full Order parsing
    const order = payload;

    // Supabase Admin Client already initialized at top of block
    // 1. Fetch alias mapping to convert Shopify SKUs to Internal Recipes
    const { data: aliases } = await supabase.from('storefront_aliases').select('*')
    const aliasMap: Record<string, string> = {}
    const titleMap: Record<string, string> = {}
    if (aliases) {
        aliases.forEach((a: any) => { 
            if (a.product_sku) aliasMap[a.product_sku] = a.recipe_item_uuid;
            if (a.shopify_sku) aliasMap[a.shopify_sku] = a.recipe_item_uuid;
            if (a.barcode_value) aliasMap[a.barcode_value] = a.recipe_item_uuid;
            
            if (a.shopify_sku && a.product_sku) titleMap[a.shopify_sku] = a.product_sku;
            if (a.barcode_value && a.product_sku) titleMap[a.barcode_value] = a.product_sku;
        })
    }

    // 1b. Load recipe + cost data to compute COGS server-side (mirrors browser calculateProductBreakdown)
    const [{ data: allRecipes }, { data: allCosts }] = await Promise.all([
        supabase.from('product_recipes').select('product_item_uuid,components,labor_time_mins,labor_rate_hr'),
        supabase.from('full_landed_costs').select('item_uuid,parcel_no,item_name,neogleamz_name,total_cost_weight,quantity,lot_multiplier')
    ]);

    // uuid → recipe components map
    const recipeByUuid: Record<string, any[]> = {};
    // uuid → labor map
    const laborByUuid: Record<string, { time: number; rate: number }> = {};
    if (allRecipes) {
        allRecipes.forEach((r: any) => {
            recipeByUuid[r.product_item_uuid] = r.components || [];
            laborByUuid[r.product_item_uuid] = { time: parseFloat(r.labor_time_mins) || 0, rate: parseFloat(r.labor_rate_hr) || 0 };
        });
    }

    // Build uuid -> name mapping for sub-assemblies (stored in full_landed_costs with parcel_no = 'RECIPE_AUTO')
    const subassemblyUuidMap: Record<string, string> = {};
    if (allCosts) {
        allCosts.forEach((c: any) => {
            if (c.parcel_no === 'RECIPE_AUTO' || c.parcel_no === 'ORPHAN_PARCEL') {
                const name = c.item_name || c.neogleamz_name;
                if (name) subassemblyUuidMap[name] = c.item_uuid;
            }
        });
    }

    // item_uuid → average unit cost map (weighted average across all purchase batches)
    const avgCostByUuid: Record<string, number> = {};
    if (allCosts) {
        const totals: Record<string, { sumCost: number; sumQty: number }> = {};
        allCosts.forEach((c: any) => {
            if (!c.item_uuid || c.parcel_no === 'RECIPE_AUTO' || c.parcel_no === 'ORPHAN_PARCEL') return;
            const qty = (parseFloat(c.quantity) || 1) * (parseFloat(c.lot_multiplier) || 1);
            const totalCost = parseFloat(c.total_cost_weight) || 0;
            if (!totals[c.item_uuid]) totals[c.item_uuid] = { sumCost: 0, sumQty: 0 };
            totals[c.item_uuid].sumCost += totalCost;
            totals[c.item_uuid].sumQty += qty;
        });
        Object.entries(totals).forEach(([uuid, t]) => {
            avgCostByUuid[uuid] = t.sumQty > 0 ? (t.sumCost / t.sumQty) : 0;
        });
    }

    // Recursive COGS resolver — mirrors window.calculateProductBreakdown
    const computeCogs = (recipeUuid: string, visited = new Set<string>()): number => {
        if (!recipeUuid || visited.has(recipeUuid)) return 0;
        const branch = new Set(visited);
        branch.add(recipeUuid);

        const components = recipeByUuid[recipeUuid] || [];
        let raw = 0;
        components.forEach((comp: any) => {
            const qty = parseFloat(comp.quantity || comp.qty) || 1;
            if (comp.item_key && comp.item_key.startsWith('RECIPE:::')) {
                // Sub-assembly
                const subName = comp.item_key.replace('RECIPE:::', '');
                const subUuid = comp.item_uuid || subassemblyUuidMap[subName] || aliases?.find((a: any) => 
                    a.product_sku === subName || a.product_sku === `RECIPE:::${subName}`
                )?.recipe_item_uuid;
                if (subUuid) {
                    raw += computeCogs(subUuid, branch) * qty;
                }
            } else if (comp.item_uuid && avgCostByUuid[comp.item_uuid]) {
                // Raw material
                raw += avgCostByUuid[comp.item_uuid] * qty;
            }
        });

        const labor = laborByUuid[recipeUuid]
            ? (laborByUuid[recipeUuid].time / 60) * laborByUuid[recipeUuid].rate
            : 0;

        return raw + labor;
    };


    // 2. Map Shopify Data to Neogleamz `sales_ledger` format
      const dateStr = order.created_at ? order.created_at.split('T')[0] : new Date().toISOString().split('T')[0];
      
      // Order level aggregations
      const ship = parseFloat(order.total_shipping_price_set?.shop_money?.amount || 0);
      const tax = parseFloat(order.total_tax) || 0;
      const tot = parseFloat(order.total_price) || 0;
      const balance = parseFloat(order.total_outstanding) || 0;
      const fee = (tot * 0.029) + 0.30; // Stripe/Shopify Payments Processing Rate

      const ledgerRows: any[] = [];
      const invUpdates: any[] = []; // Initialize invUpdates here
      const aliasUpsertPromises: any[] = []; // Track background alias upserts

      const orderIdStr = order.name || String(order.id); // Define orderIdStr here

      // Pre-calculate refunded quantities by line_item_id
      const refundedLineItems: Record<string, number> = {};
      if (order.refunds) {
          order.refunds.forEach((r: any) => {
              if (r.refund_line_items) {
                  r.refund_line_items.forEach((ri: any) => {
                      const liId = String(ri.line_item_id);
                      refundedLineItems[liId] = (refundedLineItems[liId] || 0) + (parseInt(ri.quantity) || 0);
                  });
              }
          });
      }

      // Exact refunded tax for the whole order from the refund records (FEE TAX DECISIONS block);
      // null when it is not known. Stored only on rows that carry the refunded amount.
      const orderRefundedTax = refundedTaxFromRefunds(order.refunds);

      // No API available to fetch exact payouts or historical tracking on initial order load.
      // System will fallback to estimated fees. Real tracking injected later via fulfillments/create webhook.
      // No payout is estimated here: new rows store 0 and updates never write the payout.
      const trueFee = fee;

      let trackNum = null;
      let carrName = null;
      if (order.fulfillments && order.fulfillments.length > 0) {
          const f = order.fulfillments[0];
          trackNum = f.tracking_numbers?.[0] || f.tracking_number || null;
          carrName = f.tracking_company || null;
      }

      // Shopify tags are a comma-separated string
      const tagsStr = String(order.tags || "");
      
      // Extract Label Cost: sum of every "Label:" / "Cost:" tag, parsed in integer cents
      // (e.g. "Label: 4.55, Cost: $5.00" -> 9.55). Converted to dollars once, here.
      const labelTag = parseLabelTagCents(tagsStr);
      const tagShippingCost = labelTag.cents / 100;

      // Extract Transaction Type (e.g. "Type: Warranty", "Type: Gift", "Type: Pre-Ship Exchange")
      let tagTransactionType: string | null = null;
      const typeMatch = tagsStr.match(/Type:\s*([A-Za-z\- \t]+)(?:,|$)/i);
      if (typeMatch && typeMatch[1]) {
          tagTransactionType = typeMatch[1].trim();
      }

      // extData shippingCost falls back to tag extraction if present
      const extData = { trackingNumber: trackNum, carrierName: carrName, shippingCost: tagShippingCost };
      const piiEmail = await hashPII(order.email);
      const piiPhone = await hashPII(order.phone || order.customer?.phone);
      const piiShipName = await hashPII(order.shipping_address?.name);
      const piiShipAddr = await hashPII(order.shipping_address?.address1);

      let orderLevelAssigned = false; // Ensure order-level fees go to the first ACTIVE row only

      if(order.line_items) {
        order.line_items.forEach((item: any, _index: any) => {
          const skuName = titleMap[item.sku] || titleMap[item.name] || titleMap[item.title] || item.title || item.name || item.sku;
          const qty = parseInt(item.quantity) || 1;
          const price = parseFloat(item.price) || 0;

          const lineItemId = (item.id !== null && item.id !== undefined && String(item.id).trim() !== '')
              ? String(item.id).trim()
              : null;
          const refundedQty = lineItemId ? (refundedLineItems[lineItemId] || 0) : 0;
          const netQty = Math.max(0, qty - refundedQty);
          // isReturned = this line item was fully returned/refunded (no net units remain)
          // qty_sold stays as the original qty (1) — the TYPE label explains the situation
          const isReturned = netQty === 0 && qty > 0;
          // isFirstActiveRow = the first non-returned item, which receives all order-level aggregates
          const isFirstActiveRow = !isReturned && !orderLevelAssigned;
          if (isFirstActiveRow) orderLevelAssigned = true;
          
          // Map to internal recipe name by checking SKU first, then full item name, then product title
          const internalName = aliasMap[item.sku] || aliasMap[skuName] || aliasMap[item.name] || aliasMap[item.title] || item.name || item.title;
          console.log(` -> Mapping SKU: [${skuName}] to Internal Recipe: [${internalName}]`);

          // Auto-upsert/register storefront alias mapping using official variant SKU
          if (item.sku) {
              const cleanItemSku = String(item.sku).trim();
              const targetSku = cleanItemSku;
              
              const itemTitle = (item.title === 'Default Title' || item.name.includes(item.title)) ? '' : ` - ${item.title}`;
              const fullTitle = `${item.name}${itemTitle}`.trim();

              const upsertPayload: any = {
                  product_sku: fullTitle || targetSku,
                  is_shopify_synced: true,
                  platform: 'Shopify Webhook',
                  shopify_sku: cleanItemSku || null
              };
              
              // Only inject barcode_value if it exists, explicitly preventing null overwrites
              if (item.barcode) {
                  upsertPayload.barcode_value = String(item.barcode).trim();
              }

              const aliasPromise = supabase.from('storefront_aliases').upsert(upsertPayload, { onConflict: 'shopify_sku' });
              aliasUpsertPromises.push(aliasPromise);
          }

          // Sum accurate discount allocations — only for active (non-returned) items
          let lineDiscount = 0;
          if (!isReturned && item.discount_allocations && item.discount_allocations.length > 0) {
            lineDiscount = item.discount_allocations.reduce((sum: any, d: any) => sum + parseFloat(d.amount || 0), 0);
          }

          // Order-level aggregates (fees, shipping, refunded amount) only go to the FIRST ACTIVE row.
          // Returned rows are purely informational — they carry no financial impact.
          const rowShip = isFirstActiveRow ? ship : 0;
          const rowTax = isFirstActiveRow ? tax : 0;
          const rowFee = isFirstActiveRow ? trueFee : 0;
          const rowBalance = isFirstActiveRow ? balance : 0;
          const rowCartTotal = isFirstActiveRow ? tot : 0;
          const rowActualShippingCost = isFirstActiveRow ? extData.shippingCost : 0;

          // Returned rows: subtotal = 0 (no revenue captured, item came back)
          // Active rows: subtotal = price * qty
          const subtotal = isReturned ? 0 : price * qty;

          // refunded_amount (order-level) is stored on returned rows AND on the first active (capture) row,
          // so amount-only partial refunds (no returned line) are recorded too. It is NOT deducted from the
          // stored net_profit here; the client forensic engine applies the concession once per order
          // (it takes the max across rows, so the duplicate on the capture row cannot double count).
          // The rule lives in the REFUNDED AMOUNT DECISION block (tests/webhook-refunded-amount.test.js).
          const orderTotalRefunded = orderRefundedTotal(order.total_refunded, order.refunds);
          const rowRefundedAmount = rowRefundedAmountFor(orderTotalRefunded, isReturned, isFirstActiveRow);
          const rowRefundedTax = refundedTaxForRow(orderRefundedTax, rowRefundedAmount);
          
          // Deduce Transaction Type Native Match
          let itemFulfill = String(item.fulfillment_status || "pending").trim().toLowerCase();
          if (itemFulfill === 'null' || itemFulfill === '') itemFulfill = 'pending';
          const fStat = String(order.financial_status || "").trim().toLowerCase();
          
          let tType = 'Standard';
          if (isReturned) {
              // Derive the refund label from the order tag to reflect why it was returned,
              // not just that it was restocked (it may have been defective, exchanged, etc.)
              if (tagTransactionType) {
                  tType = `Refunded - ${tagTransactionType}`;
              } else {
                  tType = 'Refunded - Restocked';
              }
          } else {
              if (tot === 0 && fStat !== 'refunded') {
                  tType = 'NEEDS ATTENTION';
              } else if (itemFulfill === 'pending' || itemFulfill === 'unfulfilled') {
                  // A paid, not-yet-shipped order is a normal pending sale -> stays 'Standard'.
                  // Genuine exchanges/warranties are set via the Shopify "Type:" tag override below.
                  if (fStat === 'refunded' || fStat === 'partially_refunded') tType = 'Cancelled';
              } else if (fStat === 'refunded' || fStat === 'partially_refunded') {
                  tType = 'Refund';
              }

              // Override deduction with Explicit Tag if present
              if (tagTransactionType) {
                  tType = tagTransactionType;
              }
          }

          const recipeUuidForRow = isUuid(internalName) ? internalName : null;
          const cogsAtSale = recipeUuidForRow ? computeCogs(recipeUuidForRow) * qty : 0;

          // Returned rows: net = -(cogs_at_sale) - (actual_shipping_cost) i.e. the true cost of the warranty/return.
          // Active rows: net = subtotal + shipping - discount - fees - label cost - cogs.
          // Sales tax is a pass-through owed to the state, never profit, so it is excluded from net.
          const net = isReturned
              ? -(cogsAtSale) - rowActualShippingCost
              : (subtotal + rowShip - lineDiscount - rowFee - rowActualShippingCost - cogsAtSale);

          ledgerRows.push({
            order_id: orderIdStr,
            line_item_id: lineItemId,
            sale_date: dateStr,
            storefront_sku: skuName,
            recipe_item_uuid: recipeUuidForRow,
            qty_sold: qty,
            actual_sale_price: price,
            cogs_at_sale: cogsAtSale,
            subtotal: subtotal,
            shipping: rowShip,
            taxes: rowTax,
            discount_code: '',
            discount_amount: lineDiscount,
            total: rowCartTotal,
            Source: order.source_name || 'API Event',
            'Outstanding Balance': rowBalance,
            transaction_fees: rowFee,
            fee_source: 'estimated',
            net_profit: net,
            // EXTENDED ORDER DATA (NON-PII)
            financial_status: order.financial_status || null,
            fulfillment_status: order.fulfillment_status || null,
            cancelled_at: order.cancelled_at || null,
            cancel_reason: order.cancel_reason || null,
            lineitem_compare_at_price: parseFloat(item.compare_at_price) || 0,
            lineitem_fulfillment_status: item.fulfillment_status || null,
            tags: order.tags || null,
            currency: order.currency || null,
            shipping_method: order.shipping_lines && order.shipping_lines.length > 0 ? order.shipping_lines[0].title : null,
            shipping_city: order.shipping_address ? order.shipping_address.city : null,
            shipping_province: order.shipping_address ? order.shipping_address.province : null,
            shipping_zip: order.shipping_address ? order.shipping_address.zip : null,
            shipping_country: order.shipping_address ? order.shipping_address.country : null,
            payment_method: order.payment_gateway_names ? order.payment_gateway_names.join(', ') : null,
            risk_level: null,
            customer_email_hash: piiEmail,
            customer_phone_hash: piiPhone,
            shipping_name_hash: piiShipName,
            shipping_address_hash: piiShipAddr,
            refunded_amount: rowRefundedAmount,
            refunded_tax: rowRefundedTax,
            tracking_number: extData.trackingNumber,
            carrier_name: extData.carrierName,
            actual_shipping_cost: rowActualShippingCost,
            actual_payout: 0,
            linked_order_id: String(order.id),
            transaction_type: tType,
            isFirstRow: isFirstActiveRow
          });

          invUpdates.push({
            item_key: `RECIPE:::${internalName}`,
            sold_qty_increment: netQty
          });
        });
      }

    // 3. Inject to Database (Race-Safe Upsert Loop with Monotonic Merge)
    const MAX_ATTEMPTS = 3;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { data: existingRecords } = await supabase
        .from('sales_ledger')
        .select('*')
        .eq('order_id', orderIdStr);

      // Order-level postage precedence (LABEL POSTAGE PRECEDENCE block): decided once per attempt
      // from every existing row of the order plus the summed tag, so a tag never overwrites a
      // protected (Billing CSV / manual / Etsy / legacy) cost and never double counts across rows.
      const hasActiveRow = ledgerRows.some((r: any) => r.isFirstRow);
      const postageDecision = resolveOrderPostage(existingRecords || [], labelTag.cents, hasActiveRow);
      if (postageDecision.warn) console.warn(`[LabelPostage] ${orderIdStr}: ${postageDecision.warn}`);

      // Order-level fee lock (FEE TAX DECISIONS block): decided once per attempt from every existing
      // row, so a stored real fee is never replaced by the estimate, whichever row holds it.
      const feeLock = storedFeeLock(existingRecords || []);

      const insertRows: any[] = [];
      const updatePromises: any[] = [];

      ledgerRows.forEach(baseRow => {
        const row = { ...baseRow };
        const existing = existingRecords?.find((e: any) =>
          String(e.order_id) === String(row.order_id) &&
          (e.line_item_id && row.line_item_id
            ? String(e.line_item_id) === String(row.line_item_id)
            : String(e.storefront_sku) === String(row.storefront_sku))
        );
        const pp = postageForRow(postageDecision, existing && existing.id ? existing : null, !!row.isFirstRow, labelTag.cents);

        if (existing && existing.id) {
          // Postage comes from the order-level decision: an adopted tag on the first active row,
          // an explicit clear of a stale tag row, or the stored cost kept as is.
          const dbShippingCost = pp.cents / 100;
          const dbCogs = parseFloat(existing.cogs_at_sale) || row.cogs_at_sale || 0;

          // Recalculate Net Profit preserving the database's cost data (the payout is never written here).
          // Fee: unlocked orders use the fresh estimate; a locked order's first active row uses the
          // stored real fee and every other row uses 0.
          const isReturnedRow = String(existing.transaction_type || '').startsWith('Refunded -') ||
            String(row.transaction_type || '').startsWith('Refunded -');
          const fd = feeWriteDecision(feeLock, !!row.isFirstRow, row.transaction_fees);
          const updatedNetProfit = updatedRowNet(isReturnedRow, row, fd.netFee, dbShippingCost, dbCogs); // tax excluded (pass-through)

          row.actual_shipping_cost = dbShippingCost;
          row.cogs_at_sale = dbCogs;
          row.net_profit = updatedNetProfit;

          const updatePayload = { ...row };
          delete updatePayload.id;
          delete updatePayload.created_at;
          // Never overwrite a stored payout.
          delete updatePayload.actual_payout;
          // A locked order keeps its stored real fee and fee source on every row.
          if (fd.locked) {
            delete updatePayload.transaction_fees;
            delete updatePayload.fee_source;
          }
          // An unknown refunded tax never blanks a stored one.
          if (updatePayload.refunded_tax === null) delete updatePayload.refunded_tax;

          // Monotonic guards: never regress tracking, carrier, or fulfillment status from an out-of-order webhook
          if (updatePayload.tracking_number === null && existing.tracking_number !== null) delete updatePayload.tracking_number;
          if (updatePayload.carrier_name === null && existing.carrier_name !== null) delete updatePayload.carrier_name;
          if (
            String(existing.fulfillment_status || '').toLowerCase() === 'fulfilled' &&
            String(updatePayload.fulfillment_status || '').toLowerCase() !== 'fulfilled'
          ) {
            delete updatePayload.fulfillment_status;
          }
          if (
            String(existing.lineitem_fulfillment_status || '').toLowerCase() === 'fulfilled' &&
            String(updatePayload.lineitem_fulfillment_status || '').toLowerCase() !== 'fulfilled'
          ) {
            delete updatePayload.lineitem_fulfillment_status;
          }

          // Preserve manually-set transaction_type (e.g. 'Warranty', 'Post-ship exchange')
          if (
            existing.transaction_type &&
            existing.transaction_type !== 'Standard' &&
            existing.transaction_type !== 'Sale' &&
            existing.transaction_type !== 'Refunded - Restocked'
          ) {
            delete updatePayload.transaction_type;
          }

          // Postage source: stamp only an adopted tag, clear only a stale tag row; otherwise the key
          // is absent so a protected or legacy source is never touched.
          if (pp.source === 'label_tag') updatePayload.postage_source = 'label_tag';
          else if (pp.source === null) updatePayload.postage_source = null;
          else delete updatePayload.postage_source;

          updatePromises.push(supabase.from('sales_ledger').update(updatePayload).eq('id', existing.id));
        } else {
          // A new line in an order whose postage is protected or legacy gets 0 (no second postage);
          // its stored net moves by the same cents. Never an explicit NULL source on insert.
          if (Math.round((Number(row.actual_shipping_cost) || 0) * 100) !== pp.cents) {
            row.net_profit = Math.round((row.net_profit + (row.actual_shipping_cost - pp.cents / 100)) * 100) / 100;
            row.actual_shipping_cost = pp.cents / 100;
          }
          if (pp.source === 'label_tag') row.postage_source = 'label_tag';
          // A new line in an order locked to a stored real fee gets fee 0 (the estimate is not stored);
          // its stored net moves by the same cents. If it is the first active row it takes the stored
          // real fee into its net instead, so the order's stored nets still count that fee once.
          if (feeLock.locked) {
            const insertFd = feeWriteDecision(feeLock, !!row.isFirstRow, row.transaction_fees);
            const feeDeltaCents = Math.round((Number(row.transaction_fees) || 0) * 100) - Math.round(insertFd.netFee * 100);
            if (feeDeltaCents !== 0) {
              row.net_profit = Math.round((row.net_profit + feeDeltaCents / 100) * 100) / 100;
            }
            row.transaction_fees = 0;
          }
          insertRows.push(row);
        }
      });

      // Ghost Row Detection: Identify items physically removed from the order in Shopify
      const existingToCancel = existingRecords?.filter((e: any) =>
        !ledgerRows.some(r =>
          String(r.order_id) === String(e.order_id) &&
          (e.line_item_id && r.line_item_id
            ? String(r.line_item_id) === String(e.line_item_id)
            : String(r.storefront_sku) === String(e.storefront_sku))
        )
      );

      if (existingToCancel && existingToCancel.length > 0) {
        existingToCancel.forEach((ghost: any) => {
          const ghostUpdate: any = {
            transaction_type: 'Cancelled',
            net_profit: 0,
            cogs_at_sale: 0
          };
          // Removing a line does not un-buy a label: a protected or legacy cost (and its source) is
          // left untouched; a tag cost or zero cost is cleared (source sent only when it changes).
          if (ghostPostage(ghost).clear) {
            ghostUpdate.actual_shipping_cost = 0;
            if (ghost.postage_source !== null && ghost.postage_source !== undefined) ghostUpdate.postage_source = null;
          }
          updatePromises.push(
            supabase.from('sales_ledger')
              .update(ghostUpdate)
              .eq('id', ghost.id)
          );
        });
      }

      if (insertRows.length > 0) {
        const { error: insertErr } = await supabase.from('sales_ledger').insert(insertRows);
        if (insertErr) {
          if (insertErr.code === '23505' && attempt < MAX_ATTEMPTS - 1) {
            // Concurrent webhook won the race via idx_sales_ledger_order_line_item_unique;
            // re-read existing rows on next attempt and converge cleanly via UPDATE.
            console.warn(`[shopify-webhook] Unique constraint 23505 for ${orderIdStr} (attempt ${attempt + 1}/${MAX_ATTEMPTS}) — retrying merge.`);
            continue;
          }
          const ref = buildErrorRef();
          console.error(`[shopify-webhook] ${ref} ledger insert failed`, insertErr);
          if (activeEventId) await supabase.from('shopify_webhook_logs').update({ status: 'failed' }).eq('shopify_event_id', activeEventId);
          return new Response(JSON.stringify(serverFaultBody(ref)), {
            status: 500,
            headers: replyHeaders(corsHeaders)
          });
        }
      }

      if (updatePromises.length > 0) {
        const results = await Promise.all(updatePromises);
        const firstError = results.find(r => r.error);
        if (firstError && firstError.error) {
          const ref = buildErrorRef();
          console.error(`[shopify-webhook] ${ref} ledger update failed`, firstError.error);
          if (activeEventId) await supabase.from('shopify_webhook_logs').update({ status: 'failed' }).eq('shopify_event_id', activeEventId);
          return new Response(JSON.stringify(serverFaultBody(ref)), {
            status: 500,
            headers: replyHeaders(corsHeaders)
          });
        }
      }

      break;
    }
    
    // Await all background storefront alias upserts
    if (aliasUpsertPromises.length > 0) {
        await Promise.all(aliasUpsertPromises).catch(err => {
            console.error("Failed to auto-sync storefront aliases in background:", err);
        });
    }

    // Order header (ORDER HEADER DECISION block): one sales_orders row per order, written after the
    // ledger lines and mirroring them. Non-fatal by design: on any failure the order's header row is
    // removed (best effort) so readers use the lines, and the order is still answered 200 and logged
    // as processed. Only a reference code and the database error code are logged, never the payload.
    if (ledgerRows.length > 0) {
        const headerHasActiveLine = ledgerRows.some((r: any) => r.isFirstRow);
        // The order's refund as this delivery's lines carry it (every row that carries it holds the same total).
        const headerRefundedAmount = ledgerRows.reduce((m: number, r: any) => Math.max(m, Number(r.refunded_amount) || 0), 0);
        let headerFailure = '';
        try {
            const headerPayload = buildOrderHeaderPayload({
                orderId: orderIdStr,
                saleDate: dateStr,
                source: order.source_name || 'API Event',
                shipping: ship,
                tax: tax,
                orderTotal: tot,
                outstandingBalance: balance,
                refundedAmount: headerRefundedAmount,
                refundedTax: orderRefundedTax,
                hasActiveLine: headerHasActiveLine,
                shipProvince: order.shipping_address ? order.shipping_address.province : null,
                shipCountry: order.shipping_address ? order.shipping_address.country : null
            });
            if (!headerPayload) {
                headerFailure = 'invalid';
            } else {
                const { error: headerErr } = await supabase.from('sales_orders').upsert(headerPayload, { onConflict: 'order_id' });
                if (headerErr) headerFailure = String(headerErr.code || 'unknown').slice(0, 16);
            }
        } catch (_headerEx) {
            headerFailure = 'exception';
        }
        if (headerFailure) {
            const headerRef = buildErrorRef();
            console.error(`[shopify-webhook] ${headerRef} order header write failed (${headerFailure}); header removed, lines stay the source`);
            try {
                await supabase.from('sales_orders').delete().eq('order_id', orderIdStr);
            } catch (_deleteEx) {
                // Best effort only: the order itself is already stored.
            }
        }
    }

    // NOTE: Inventory updates via API edge function would require reading current qty and adding to it,
    // or utilizing a Postgres RPC function.

    if (activeEventId) {
        await supabase.from('shopify_webhook_logs').update({ status: 'processed' }).eq('shopify_event_id', activeEventId);
    }

    return new Response(JSON.stringify({ success: true, count: ledgerRows.length }), {
      headers: replyHeaders(corsHeaders),
      status: 200
    })

  } catch (err: any) {
    // Malformed input is answered with a 400 before this point; anything reaching here is a server fault.
    const ref = buildErrorRef();
    console.error(`[shopify-webhook] ${ref} unhandled error`, err)
    if (activeEventId) {
        const supabase = createClient(supabaseUrl, supabaseKey)
        await supabase.from('shopify_webhook_logs').update({ status: 'failed' }).eq('shopify_event_id', activeEventId);
    }
    return new Response(JSON.stringify(serverFaultBody(ref)), {
      status: 500,
      headers: replyHeaders(corsHeaders)
    })
  }
})
