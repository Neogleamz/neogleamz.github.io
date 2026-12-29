/**
 * @typedef {Object} FullLandedCostRow
 * @property {number} raw
 * @property {number} labor
 * @property {number} total
 */

/**
 * @typedef {Object} BomTreeNode
 * @property {string} [item_key]
 * @property {string} [di_item_id]
 * @property {string} [name]
 * @property {number|string} [quantity]
 * @property {number|string} [qty]
 */

// ==========================================
// SYSTEM CONFIGURATIONS
// ==========================================
window.NEOGLEAMZ_CONFIG = {
    STRIPE_PERCENTAGE: 0.029,
    STRIPE_FLAT_FEE: 0.30,
    EBAY_BLENDED_FEE: 0.2388,
    DEFAULT_SHIPPING_COST: 8.00
};

// ==========================================
// GLOBAL ERROR HANDLERS
// ==========================================
window.addEventListener('error', (event) => {
    // Suppress cross-origin and Chrome Extension noise (e.g., LastPass DOM scanning crashes)
    if (!event.error && event.message === 'Script error.') return;
    if (event.filename && event.filename.includes('chrome-extension://')) return;
    if (event.message && event.message.includes('ResizeObserver')) return;

    console.error('System Error:', event.message, event.error);
    if (typeof sysLog === 'function') {
        const errorMsg = event.error?.message || event.message || 'Unknown Error';
        sysLog(`System Fault: ${errorMsg}`, true);
    }
});

window.addEventListener('unhandledrejection', (event) => {
    console.error('Unhandled Promise Rejection:', event.reason);
    if (typeof sysLog === 'function') {
        sysLog(`Network/Promise Fault: ${event.reason?.message || 'Unknown Reason'}`, true);
    }
});
// ==========================================
// SECURITY TOOLS
// ==========================================
window.safeHTML = function(dirtyHTML) {
    if (typeof DOMPurify !== 'undefined') {
        return DOMPurify.sanitize(dirtyHTML, { 
            ADD_TAGS: ['iframe', 'video', 'source'],
            ADD_ATTR: ['target', 'allow', 'allowfullscreen', 'frameborder', 'scrolling', 'muted', 'playsinline', 'preload', 'autoplay', 'loop', 'data-url', 'data-click', 'data-mousedown', 'data-keyup', 'data-blur', 'data-focus', 'data-change', 'data-input', 'data-mouseover', 'data-mouseout', 'data-submit', 'data-colkey', 'data-issimple', 'data-isn', 'data-rowkey', 'data-index', 'data-col', 'data-order', 'data-sku', 'data-isnum', 'data-sortcol', 'data-idx', 'data-oid', 'data-parent-oid', 'contenteditable', 'src', 'loading', 'class', 'style', 'selected', 'value', 'checked', 'type', 'tabindex']
        });
    }
    // Fallback if DOMPurify failed to load
    console.warn("DOMPurify not loaded. Using fallback HTML escaper.");
    const div = document.createElement('div');
    div.innerText = dirtyHTML;
    return div.innerHTML;
};

// ==========================================
// STORED RICH TEXT SANITIZER (database-sourced editor HTML)
// ==========================================
// Rich text that comes back from the database (Tipz suggestions, SOP step text, QA lines, archived
// telemetry) goes through window.safeStoredHTML BEFORE it is embedded in a template; then the whole
// template goes through window.safeHTML as usual. Explicit allow-lists only. No DOMPurify hooks are
// registered, so window.safeHTML is unchanged.
(function() {

const STORED_TAGS = [
    'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'small', 'mark',
    'font', 'span', 'div', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'img',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th'
];

// Attributes allowed per tag ('*' = any allowed tag). Everything else is removed.
const STORED_ATTRS = {
    '*': ['style', 'title', 'align'],
    a: ['href', 'target'],
    font: ['color', 'size', 'face'],
    img: ['src', 'alt', 'width', 'height', 'loading', 'data-click', 'data-url'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
    ol: ['start']
};

const STORED_ATTR_UNION = Array.from(new Set([].concat(...Object.values(STORED_ATTRS))));

// CSS properties kept inside style="". Positioning, layering, transforms, opacity and pointer-events are
// left out so stored text cannot cover or hide the Hub's own controls.
const STORED_CSS_PROPS = new Set([
    'color', 'background-color', 'font', 'font-family', 'font-size', 'font-style', 'font-weight', 'font-variant',
    'text-align', 'text-decoration', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style',
    'text-indent', 'text-transform', 'line-height', 'letter-spacing', 'word-spacing', 'white-space',
    'vertical-align', 'list-style-type',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
    'border-color', 'border-style', 'border-width', 'border-radius',
    'width', 'height', 'max-width', 'max-height', 'min-width', 'min-height',
    'display', 'float', 'clear', 'cursor', 'object-fit'
]);

const SAFE_CSS_VALUE = /^[#(),.%\w\s"'/-]+$/;
const SAFE_COLOR_ATTR = /^#?[\w(),.%\s]+$/;
const SAFE_FONT_SIZE = /^(?:[1-7]|[+-][1-6])$/;
const SAFE_FONT_FACE = /^[\w\s,'"-]+$/;
const SAFE_DIMENSION = /^\d{1,4}(?:%|px)?$/;
const SAFE_ALIGN = /^(?:left|right|center|justify)$/i;
const SAFE_INT = /^\d{1,3}$/;

/** Escapes a value as plain text (fail-closed path when DOMPurify is unavailable). */
function storedEscapeText(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/** Keeps only allow-listed CSS declarations with plain values (no url(), no escapes, no !important). */
function storedFilterStyle(raw) {
    const kept = [];
    String(raw).split(';').forEach((decl) => {
        const idx = decl.indexOf(':');
        if (idx < 1) return;
        const prop = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim();
        if (!STORED_CSS_PROPS.has(prop) || val === '') return;
        if (!SAFE_CSS_VALUE.test(val) || /(?:url|expression|image-set|element)\s*\(/i.test(val)) return;
        if (prop.indexOf('margin') === 0 && /-\s*\.?\d/.test(val)) return; // no negative margins
        kept.push(prop + ': ' + val);
    });
    return kept.length ? kept.join('; ') + ';' : '';
}

/** Inline raster image pasted into an editor (no SVG: only PNG, JPEG, GIF and WebP base64 data). */
const STORED_INLINE_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

/** https-only URL check shared with the link/media openers; mailto: is also allowed for link hrefs. */
function storedSafeUrl(raw, allowMailto) {
    if (typeof window.parseSafeMediaUrl === 'function') {
        const href = window.parseSafeMediaUrl(raw);
        if (href !== null) return href;
    }
    if (allowMailto && typeof raw === 'string' && /^mailto:[^\s<>"'`]+$/i.test(raw.trim())) return raw.trim();
    return null;
}

/** Applies the per-tag attribute rules to one element that DOMPurify already cleaned. */
function storedCleanElement(el) {
    const tag = el.tagName.toLowerCase();
    if (STORED_TAGS.indexOf(tag) === -1) {
        el.remove();
        return;
    }
    const allowed = STORED_ATTRS['*'].concat(STORED_ATTRS[tag] || []);
    Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const value = attr.value;
        if (allowed.indexOf(name) === -1) { el.removeAttribute(attr.name); return; }
        // The checklist parsers expand [PDF:…]-style markers anywhere in the string, so marker text must never
        // survive inside an attribute value.
        if (value.indexOf('[') !== -1) { el.removeAttribute(attr.name); return; }
        let keep = true;
        if (name === 'style') {
            const filtered = storedFilterStyle(value);
            if (filtered) el.setAttribute('style', filtered); else keep = false;
        } else if (name === 'align') keep = SAFE_ALIGN.test(value);
        else if (name === 'color') keep = SAFE_COLOR_ATTR.test(value);
        else if (name === 'size') keep = SAFE_FONT_SIZE.test(value);
        else if (name === 'face') keep = SAFE_FONT_FACE.test(value);
        else if (name === 'width' || name === 'height') keep = SAFE_DIMENSION.test(value);
        else if (name === 'colspan' || name === 'rowspan' || name === 'start') keep = SAFE_INT.test(value);
        else if (name === 'loading') keep = value === 'lazy' || value === 'eager';
        if (!keep) el.removeAttribute(attr.name);
    });

    if (tag === 'a') {
        el.removeAttribute('rel');
        if (el.hasAttribute('href')) {
            const href = storedSafeUrl(el.getAttribute('href'), true);
            if (href === null) el.removeAttribute('href'); else el.setAttribute('href', href);
        }
        if (el.getAttribute('target') === '_blank') el.setAttribute('rel', 'noopener noreferrer');
        else el.removeAttribute('target');
    }

    if (tag === 'img') {
        const rawSrc = el.getAttribute('src');
        // Pictures pasted into the editors are stored inline as raster data images; keep those (no zoom token).
        if (typeof rawSrc === 'string' && STORED_INLINE_IMAGE.test(rawSrc.trim())) {
            el.setAttribute('src', rawSrc.trim());
            el.removeAttribute('data-click');
            el.removeAttribute('data-url');
            return;
        }
        const src = storedSafeUrl(rawSrc, false);
        if (src === null) {
            el.remove();
            return;
        }
        el.setAttribute('src', src);
        // The one legitimate action: the zoom token, paired with a data-url equal to the (validated) src.
        const url = el.hasAttribute('data-url') ? storedSafeUrl(el.getAttribute('data-url'), false) : null;
        const tokenOk = el.getAttribute('data-click') === 'click_openImage' && url !== null && url === src;
        if (tokenOk) {
            el.setAttribute('data-url', url);
        } else {
            el.removeAttribute('data-click');
            el.removeAttribute('data-url');
        }
    }
}

/**
 * Sanitizes rich text read from the database before it is embedded in an app template.
 * Keeps editor formatting (bold, italic, underline, lists, colours, sizes, alignment, https/mailto links)
 * and the zoomable SOP image; removes every action token (data-click, data-app-*, ...), inline handler,
 * contenteditable, tabindex, id/name/class, frames, media, forms and non-https URLs.
 * Fails closed: without a working DOMPurify the input is returned escaped as plain text.
 * @param {*} html - Untrusted stored HTML (null/undefined give '').
 * @returns {string} Sanitized HTML string.
 */
window.safeStoredHTML = function(html) {
    if (html === null || html === undefined) return '';
    const dirty = String(html);
    const purifier = window.DOMPurify;
    if (!purifier || typeof purifier.sanitize !== 'function') {
        console.warn('DOMPurify not loaded. Stored rich text shown as plain text.');
        return storedEscapeText(dirty);
    }
    let frag;
    try {
        frag = purifier.sanitize(dirty, {
            ALLOWED_TAGS: STORED_TAGS,
            ALLOWED_ATTR: STORED_ATTR_UNION,
            ALLOW_DATA_ATTR: false,
            ALLOW_ARIA_ATTR: false,
            ALLOW_UNKNOWN_PROTOCOLS: false,
            FORBID_TAGS: ['iframe', 'video', 'audio', 'source', 'form', 'input', 'button', 'select', 'textarea',
                'option', 'style', 'link', 'meta', 'object', 'embed', 'svg', 'math', 'script', 'template'],
            FORBID_ATTR: ['contenteditable', 'tabindex', 'autofocus', 'id', 'name', 'class', 'srcset', 'rel'],
            KEEP_CONTENT: true,
            RETURN_DOM_FRAGMENT: true
        });
    } catch (_e) {
        frag = null;
    }
    // DOMPurify returns the input string untouched when it cannot run in this browser: fail closed.
    if (!frag || typeof frag !== 'object' || frag.nodeType !== 11) return storedEscapeText(dirty);
    Array.from(frag.querySelectorAll('*')).forEach((el) => {
        if (!frag.contains(el)) return; // already removed together with an ancestor
        storedCleanElement(el);
    });
    const holder = frag.ownerDocument.createElement('div');
    holder.appendChild(frag);
    return holder.innerHTML;
};

})();

// ==========================================
// URL SCHEME GUARD (https-only link/media openers)
// ==========================================
// Wrapped in an IIFE so the private helpers add no global lexical bindings; the public API hangs off window.
(function() {

/**
 * Shows a static, user-facing error message. Never echoes caller-supplied data.
 * Order of preference: showToast (error style), sysLog (error), console.warn. Never throws.
 * @param {string} msg - A STATIC message literal.
 * @returns {void}
 */
function urlGuardNotify(msg) {
    try {
        if (typeof window.showToast === 'function') {
            window.showToast(msg, 'error');
        } else if (typeof window.sysLog === 'function') {
            window.sysLog(msg, true);
        } else {
            console.warn(msg);
        }
    } catch (_e) {
        try { console.warn(msg); } catch (_e2) { /* nothing left to report to */ }
    }
}

/**
 * Writes a static developer/audit line to the system log when it exists. Never throws.
 * @param {string} msg - A STATIC message literal (never a URL).
 * @returns {void}
 */
function urlGuardLog(msg) {
    try {
        if (typeof window.sysLog === 'function') window.sysLog(msg, true);
    } catch (_e) { /* logging must never break the caller */ }
}

/**
 * Validates a link or media URL. Only absolute https URLs with a host and no credentials pass.
 * Pure: no side effects, never throws.
 * @param {*} raw - Untrusted value (usually a data-url attribute or DB column).
 * @returns {string|null} The normalized href, or null when refused.
 */
window.parseSafeMediaUrl = function(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch (_e) {
        return null;
    }
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username !== '' || parsed.password !== '' || parsed.hostname === '') return null;
    return parsed.href;
};

/**
 * Tells the user a link was refused. Static text only; the URL is never shown or logged.
 * @returns {void}
 */
window.refuseUnsafeUrl = function() {
    urlGuardNotify('Blocked: link is not a secure (https) URL.');
    urlGuardLog('[URL Guard] Refused unsafe link');
};

/**
 * Opens a validated https URL in a new tab with the opener link severed.
 * Must be called synchronously from a click handler (user gesture).
 * @param {*} raw - Untrusted URL value.
 * @returns {boolean} true when a tab was opened.
 */
window.openSafeUrl = function(raw) {
    const href = window.parseSafeMediaUrl(raw);
    if (href === null) {
        window.refuseUnsafeUrl();
        return false;
    }
    let win;
    try {
        win = window.open(href, '_blank');
    } catch (_e) {
        urlGuardLog('[URL Guard] window.open failed');
        win = null;
    }
    if (!win) {
        urlGuardNotify('Pop-up blocked. Allow pop-ups for this site, then try again.');
        return false;
    }
    try { win.opener = null; } catch (_e) { /* benign: handle may be restricted */ }
    return true;
};

/**
 * Opens a validated https URL in the shared media modal.
 * @param {*} raw - Untrusted URL value.
 * @param {string} renderType - One of 'img', 'vid', 'iframe'.
 * @returns {boolean} true when the media modal was asked to render.
 */
window.openSafeMedia = function(raw, renderType) {
    const href = window.parseSafeMediaUrl(raw);
    if (href === null) {
        window.refuseUnsafeUrl();
        return false;
    }
    if (renderType !== 'img' && renderType !== 'vid' && renderType !== 'iframe') {
        urlGuardLog('[URL Guard] Unsupported media type');
        return false;
    }
    if (typeof window.openMediaModal !== 'function') {
        urlGuardLog('[URL Guard] openMediaModal unavailable');
        return false;
    }
    window.openMediaModal(href, renderType);
    return true;
};

})();

/**
 * Recursively calculates the exact raw material and labor cost of any given Recipe.
 * Uses optional chaining and null-coalescing to prevent faults on undefined references.
 * @param {string} pName - The internal recipe name to resolve.
 * @returns {{raw: number, labor: number, total: number}} Cost breakdown object.
 */
window.calculateProductBreakdown = function(pName, visited = new Set()) {
    let res = { raw: 0, labor: 0, total: 0 };
    if (!pName || typeof productsDB === 'undefined' || !productsDB[pName]) return res;
    
    if (visited.has(pName)) {
        console.warn("Circular dependency detected for:", pName);
        return res;
    }
    
    // Create a new set so we don't accidentally block sibling branches
    let branchVisited = new Set(visited);
    branchVisited.add(pName);

    const components = productsDB[pName] || [];
    components.forEach(item => {
        let key = item?.item_key || item?.di_item_id || item?.name;
        if (!key) return; // Prevent crashes on empty objects

        let qty = parseFloat(item?.quantity || item?.qty) || 1;
        if (key.startsWith('RECIPE:::')) {
            let sub = window.calculateProductBreakdown(key.replace('RECIPE:::', ''), branchVisited);
            res.raw += (sub?.total || 0) * qty; 
        } else if (typeof catalogCache !== 'undefined' && catalogCache[key]) {
            res.raw += (parseFloat(catalogCache[key]?.avgUnitCost) || 0) * qty;
        }
    });
    
    if (typeof laborDB !== 'undefined' && laborDB[pName]) {
        let l = laborDB[pName];
        res.labor = ((parseFloat(l?.time) || 0) / 60) * (parseFloat(l?.rate) || 0);
    }
    
    res.total = res.raw + res.labor;
    return res;
};

/**
 * Convenience wrapper returning just the Total True Cost of Goods Sold.
 * @param {string} pName - Internal recipe name.
 * @returns {number} The total COGS.
 */
window.getEngineTrueCogs = function(pName) { return window.calculateProductBreakdown(pName).total; };
window.calculateProductTotal = window.getEngineTrueCogs;

/**
 * Recursively computes a flat map of all raw materials needed to produce a recipe.
 * @param {string} pName - Internal recipe name.
 * @param {number} [qty=1] - Multiplier.
 * @returns {Object.<string, number>} key-value pairs of raw material IDs and total quantity required.
 */
window.getRawMaterials = function(pName, qty = 1, visited = new Set()) {
    let res = {};
    if (!pName || typeof productsDB === 'undefined' || !productsDB[pName]) return res;

    if (visited.has(pName)) {
        console.warn("Circular dependency detected in getRawMaterials for:", pName);
        return res;
    }
    
    let branchVisited = new Set(visited);
    branchVisited.add(pName);

    const components = productsDB[pName] || [];
    components.forEach(item => {
        let key = item?.item_key || item?.di_item_id || item?.name;
        if (!key) return;

        let compQty = (parseFloat(item?.quantity || item?.qty) || 1) * qty;
        if (key.startsWith('RECIPE:::')) {
            let sub = window.getRawMaterials(key.replace('RECIPE:::', ''), compQty, branchVisited);
            Object.keys(sub).forEach(k => {
                res[k] = (res[k] || 0) + sub[k];
            });
        } else {
            res[key] = (res[key] || 0) + compQty;
        }
    });

    return res;
};

// Fee-rate table state (public.channel_fee_rates, loaded soft-fail by loadData through
// applyChannelFeeRatesResult). null = no table yet: the built-in constants apply.
// Status: 'loading' until the first load, then 'ok' (rows), 'empty' (zero rows) or 'error' (failed).
if (window.channelFeeRatesDB === undefined) window.channelFeeRatesDB = null;
if (window.channelFeeRatesStatus === undefined) window.channelFeeRatesStatus = 'loading';

/**
 * Maps a raw sales_ledger "Source" value to a fee channel. Check order is the historical one
 * (manual first, then eBay), so 'ebay-us' is eBay and anything unknown (shopify_draft_order, a blank,
 * a numeric source) is web.
 * @param {*} source - Raw source value.
 * @returns {'manual'|'ebay'|'etsy'|'tiktok'|'web'} Fee channel.
 */
window.normalizeFeeChannel = function(source) {
    const src = source ? String(source).toLowerCase().trim() : 'web';
    if (src.includes('manual')) return 'manual';
    if (src.includes('ebay')) return 'ebay';
    if (src.includes('etsy')) return 'etsy';
    if (src.includes('tiktok')) return 'tiktok';
    return 'web';
};

/**
 * Strict numeric parse for stored money/rate values: finite numbers, or non-blank numeric strings.
 * Anything else (null, '', 'abc', objects, Infinity) is NaN.
 * @param {*} v - Raw value.
 * @returns {number} Parsed value or NaN.
 */
const engineStrictNumber = (v) => {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v);
        return isFinite(n) ? n : NaN;
    }
    return NaN;
};

/**
 * Finds the rate-table row for a channel: the row with the latest effective_from on or before the sale
 * date (YYYY-MM-DD string compare; no usable sale date = the latest row). Rows with a non-finite or
 * negative value, a percent above 1, or a malformed date are skipped as if absent.
 * @param {string} channel - Normalized fee channel.
 * @param {*} saleDate - Sale date (YYYY-MM-DD or an ISO timestamp), optional.
 * @returns {{pct:number, flat:number}|null} The rate, or null when the built-in constants apply.
 */
const findChannelFeeRate = (channel, saleDate) => {
    const table = window.channelFeeRatesDB;
    if (!Array.isArray(table) || table.length === 0) return null;
    const dateRe = /^\d{4}-\d{2}-\d{2}/;
    const sale = (typeof saleDate === 'string' && dateRe.test(saleDate)) ? saleDate.slice(0, 10) : null;
    let best = null;
    let bestFrom = '';
    table.forEach(row => {
        if (!row || typeof row !== 'object' || row.channel !== channel) return;
        const from = (typeof row.effective_from === 'string' && dateRe.test(row.effective_from)) ? row.effective_from.slice(0, 10) : null;
        if (from === null) return;
        const pct = engineStrictNumber(row.pct_rate);
        const flat = engineStrictNumber(row.flat_fee);
        if (!(pct >= 0 && pct <= 1) || !(flat >= 0)) return;
        if (sale !== null && from > sale) return;
        if (best === null || from > bestFrom) {
            best = { pct, flat };
            bestFrom = from;
        }
    });
    return best;
};

/**
 * Calculates the estimated platform transaction fee for a captured amount.
 * Uses the dated per-channel rate table (window.channelFeeRatesDB) when it has a valid row for the
 * channel dated on or before the sale; otherwise the built-in constants (manual 0, eBay blended %,
 * everything else the Stripe formula). The seed rows equal the constants, so the arithmetic is the same
 * two operations on the same doubles (bit-identical). The result is NOT quantized here.
 * @param {number} amt - Total Capture Amount string stripped into pure float.
 * @param {string} [source="web"] - Sales channel (eBay, web, etc.)
 * @param {string} [saleDate] - Sale date (YYYY-MM-DD); omitted = the latest rate row.
 * @returns {number} The computed transaction overhead.
 */
window.getEngineStripeFee = function(amt, source, saleDate) {
    const parsedAmt = parseFloat(amt) || 0;
    if (parsedAmt <= 0) return 0; // Prevent 30-cent phantom fees on $0 captures

    const channel = window.normalizeFeeChannel(source);
    const rate = findChannelFeeRate(channel, saleDate);
    if (rate !== null) return (parsedAmt * rate.pct) + rate.flat;

    if (channel === 'manual') return 0; // Manual invoices/cash bypass gateways
    if (channel === 'ebay') {
        return parsedAmt * window.NEOGLEAMZ_CONFIG.EBAY_BLENDED_FEE;
    }
    return (parsedAmt * window.NEOGLEAMZ_CONFIG.STRIPE_PERCENTAGE) + window.NEOGLEAMZ_CONFIG.STRIPE_FLAT_FEE;
};

/**
 * Stores the result of the soft-fail rate-table query. Never throws.
 * Sets window.channelFeeRatesDB (array, or null on error / non-array) and window.channelFeeRatesStatus
 * ('ok' rows loaded, 'empty' zero rows, 'error' failed).
 * @param {{data:*, error:*}} res - Supabase query result.
 * @returns {'ok'|'empty'|'error'} The new status.
 */
window.applyChannelFeeRatesResult = function(res) {
    let db = null;
    let status = 'error';
    try {
        if (res && typeof res === 'object' && !res.error && Array.isArray(res.data)) {
            db = res.data.slice();
            status = db.length > 0 ? 'ok' : 'empty';
        }
    } catch (_e) {
        db = null;
        status = 'error';
    }
    window.channelFeeRatesDB = db;
    window.channelFeeRatesStatus = status;
    return status;
};

// Fee sources that come from a payment record (not our own estimate). Exact string match only.
const REAL_FEE_SOURCES = new Set(['shopify_order_tx', 'shopify_balance_tx', 'channel_report']);

/**
 * True only for a REAL fee source, by exact string match (no trimming, no case folding).
 * @param {*} src - Raw sales_ledger.fee_source value.
 * @returns {boolean}
 */
window.isRealFeeSource = function(src) {
    return typeof src === 'string' && REAL_FEE_SOURCES.has(src);
};

/**
 * Writer lock: the fee fields a DB writer may persist for an order. Returns {} when ANY row of the
 * order carries a REAL stored fee_source (even if the engine rejected that fee), so a stored real fee is
 * never replaced by an estimate; otherwise { transaction_fees: fee }. Always a fresh object.
 * @param {Array} orderRows - The order's rows (ledger rows or engine output).
 * @param {number} fee - The engine fee the caller would write.
 * @returns {Object}
 */
window.feePersistFields = function(orderRows, fee) {
    const rows = Array.isArray(orderRows) ? orderRows : [];
    const locked = rows.some(r => r !== null && typeof r === 'object' && window.isRealFeeSource(r.fee_source));
    return locked ? {} : { transaction_fees: fee };
};

window.getTransactionTypeOptions = function(selectedValue) {
    const opts = [
        { val: 'Standard', color: 'var(--text-main)' },
        { val: 'Pre-Ship Exchange', color: 'var(--text-main)' },
        { val: 'Post-Ship Exchange', color: 'var(--text-main)' },
        { val: 'Scrapped Exchange', color: 'var(--text-main)' },
        { val: 'Exchange Replacement', color: 'var(--text-main)' },
        { val: 'Warranty', color: 'var(--text-main)' },
        { val: 'Gift', color: 'var(--text-main)' },
        { val: 'IGNORE', color: 'var(--text-main)' },
        { val: 'Refund', color: '#8b5cf6' },
        { val: 'Partial Refund', color: '#8b5cf6' },
        { val: 'Cancelled', color: '#ef4444' },
        { val: 'Refunded - Restocked', color: '#f59e0b' },
        { val: 'Refunded - Scrapped', color: '#f59e0b' },
        { val: 'Refunded - Warranty', color: '#f59e0b' },
        { val: 'NEEDS ATTENTION', color: '#ef4444', weight: 'bold' }
    ];
    return opts.map(o => {
        let style = `background:var(--bg-panel); color:${o.color};`;
        if (o.weight) style += ` font-weight:${o.weight};`;
        return `<option style="${style}" value="${o.val}" ${selectedValue === o.val ? 'selected' : ''}>${o.val}</option>`;
    }).join('');
};

window.getEngineLiveMsrp = function(pName) { return typeof pricingDB !== 'undefined' && pricingDB[pName] ? parseFloat(pricingDB[pName]?.msrp) || 0 : 0; };

/**
 * Primary engine formula for generating explicit Net Profit figures from raw CSV captures.
 * @param {number} gross - The base gross revenue of the specific line items.
 * @param {number} shipCol - Displayed shipping collected from the customer.
 * @param {number} tax - Collected tax.
 * @param {number} disc - Total promotional discount string.
 * @param {number} actShip - The physical flat rate or calculated cost to ship the order.
 * @param {string} pName - The specific tracked Recipe name.
 * @param {number} [qty=1] - Quantity sold of this specific line item.
 * @param {string} [source="web"] - Web/eBay source for Stripe fee modulation.
 * @returns {number} Accurate single-instance net profit.
 */
window.getHistoricalNetProfit = function(gross, shipCol, tax, disc, actShip, pName, qty = 1, source = "web") {
    let captured = (parseFloat(gross) || 0) + (parseFloat(shipCol) || 0) + (parseFloat(tax) || 0) - (parseFloat(disc) || 0);
    let fee = window.getEngineStripeFee(captured, source);
    let cogs = window.getEngineTrueCogs(pName) * (parseFloat(qty) || 1);
    return (parseFloat(gross) || 0) + (parseFloat(shipCol) || 0) - (parseFloat(disc) || 0) - fee - (parseFloat(actShip) || 0) - cogs;
};

/**
 * Generates forward-looking metrics anticipating marketing spend, warranty burden, and margin health.
 */
window.getEnginePredictiveMetrics = function(msrp, cogs, fsThreshold, cac, aff, warr) {
    let sCol = (parseFloat(msrp) || 0) >= (parseFloat(fsThreshold) || 0) ? 0 : window.NEOGLEAMZ_CONFIG.DEFAULT_SHIPPING_COST;
    let aShip = window.NEOGLEAMZ_CONFIG.DEFAULT_SHIPPING_COST; 
    let fee = window.getEngineStripeFee((parseFloat(msrp) || 0) + sCol, "web");
    let net = (parseFloat(msrp) || 0) + sCol - (parseFloat(cogs) || 0) - fee - aShip - (parseFloat(cac) || 0) - (parseFloat(aff) || 0) - (parseFloat(warr) || 0);
    let margin = msrp > 0 ? (net / msrp) * 100 : 0;
    return { net: net, stripe: fee, aff: aff, cac: cac, warr: warr, margin: margin, ship: sCol, oop: msrp + sCol, merchantShipMargin: sCol - aShip };
};


/**
 * Quantizes a dollar amount to whole cents, rounding half away from zero (owner policy Q-I).
 * A 1e-7 epsilon absorbs binary float drift (1.005 -> 1.01, 2.675 -> 2.68, -0.285 -> -0.29).
 * Non-finite input (NaN, Infinity, undefined) returns 0. Never returns -0.
 * @param {number|string} x - Dollar amount.
 * @returns {number} Dollar amount quantized to 2 decimals.
 */
window.quantizeEngineMoney = function(x) {
    const n = Number(x);
    if (!isFinite(n) || n === 0) return 0;
    const sign = n < 0 ? -1 : 1;
    const out = (sign * Math.round(Math.abs(n) * 100 + 1e-7)) / 100;
    return out === 0 ? 0 : out;
};

/**
 * Unified Singleton for all revenue shifting, cost suppression, and line-item slicing.
 * This is the Authoritative Forensic Engine for Neogleamz.
 *
 * Every processed row keeps its legacy fields and gains one additive key, `engineParts`
 * (v1): { v, cogsLine, cogsBasis, productSales, discount, shipCollected, taxCollected,
 * taxRefunded, exchangeCredit, concession, feeBasis, feeSource, feeRejected, taxRefundBasis,
 * postageInNet, postageBasis, postageSource, isCarrier, carrierTier }. `postageSource` is the raw sales_ledger.postage_source
 * (string or null); it is never rendered directly (PF maps it through a fixed label table). `engineParts` is NOT a database column; every DB writer must
 * strip it (see the CSV import blocklist in sales-module.js).
 *
 * Order-level money (fee, shipping/tax memo, exchange credit, refund concession) is
 * attached to ONE deterministic carrier row chosen independently of input order
 * (tiers 1-4, see the carrier block below). Rows are returned in input order.
 *
 * Line revenue rules (owner answers 2026-12-26, plan feat-profit-numbers-fix-pass1.md):
 * - Refund-loss lines (Refunded - Warranty / Scrapped / Restocked) keep what the customer paid; only the
 *   money actually refunded is deducted, once, at order level (D19a). Voided lines still absorb their own refund.
 * - Exchange Replacement rows on an order with a donor carry at most the donor value plus money recorded
 *   on the replacement rows, spent in carrier-key order; the list-price excess is not revenue (D19b).
 * - A donor's label cost is dropped when a non-donor, non-voided row has the same cost to the cent and the
 *   same non-empty tracking number, so one physical label is counted once (D19c).
 * - Gift / Warranty / NEEDS ATTENTION lines carry costs only: no list value, order total or balance
 *   becomes their revenue (D20 / D21); order-level shipping/tax/credit on them still count (Q-J).
 *
 * Fee and refunded-tax contract (plan feat-profit-numbers-fix-pass2.md, ADR DR-4):
 * - A fee is REAL only when a row's `fee_source` is exactly 'shopify_order_tx', 'shopify_balance_tx' or
 *   'channel_report'. The order's real fee is the largest such `transaction_fees` across its rows. It is
 *   rejected (estimate used, reason in `feeRejected`) when any real row's fee is non-numeric ('invalid'),
 *   below zero ('negative'), two real rows hold different non-zero cent values ('conflict'), or it is above
 *   15% of the captured amount, 30% for eBay ('over-cap'); all compared in whole cents. A real $0 is
 *   accepted; refunded orders keep their real fee (Q-F4).
 * - Any other `fee_source` (NULL, '', 'estimated', unknown or wrong-case text) means estimate: a stored
 *   `transaction_fees` is ignored and the dated rate table (getEngineStripeFee with the carrier's
 *   sale_date) applies. Stored payouts are never read under any key.
 * - `feeBasis`: 'Actual' (Shopify sources), 'Channel report', 'Estimated' (estimate, fee non-zero) or
 *   'None' (fee 0). `feeSource` is the accepted fixed value or ''. `taxRefundBasis`: 'Exact' (stored
 *   `refunded_tax`, the largest finite value >= 0 across rows, capped at the concession and the order tax),
 *   'Estimated' (pro-rata, unchanged) or 'None' (no concession or no tax). Carrier row only; other rows
 *   get 'None' / ''.
 *
 * Order header (PROFIT FORENSICZ Phase 3 Batch 2, ADR DR-15): `opts.header` = { shipping, tax, refunded,
 * refundedTax } in dollars (refundedTax null = unknown). When it passes window.isUsableSalesOrderHeader and the
 * order has a carrier, it replaces the line maxima for shipping, tax, refunded amount and (when known) refunded
 * tax; the carrier row's net gets the shipping difference. Anything else is ignored whole and the lines are
 * used. No argument = the ledger lines only (the result is identical to before). No key is added to any row.
 * @param {Array} rows - Group of rows sharing the same Order ID.
 * @param {{header?: ?{shipping: number, tax: number, refunded: number, refundedTax: ?number}}} [opts]
 * @returns {Array} Processed rows with forensic net profit and inherited attributes.
 */
window.runForensicAccounting = function(rows, opts) {
    if (!rows || rows.length === 0) return [];

    const q2 = window.quantizeEngineMoney;
    const DONOR_TYPES = new Set(['Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange']);
    const VOID_TYPES = new Set(['Cancelled', 'IGNORE', 'Partial Refund']);
    const COST_ONLY_TYPES = new Set(['Gift', 'Warranty', 'NEEDS ATTENTION', 'IGNORE', 'Cancelled', 'Partial Refund', 'Refunded - Restocked', 'Refunded - Scrapped', 'Refunded - Warranty']);
    // Lines shipped for free: they carry costs only, never revenue (D20 / D21, Master Reference §10.D).
    const CARRY_COST_ONLY_TYPES = new Set(['Gift', 'Warranty', 'NEEDS ATTENTION']);
    const typeOf = (r) => r.transaction_type || 'Standard';

    // Live BOM cost cache scoped to this engine pass only (discarded at return, so BOM edits are never stale).
    const liveUnitCogsCache = new Map();
    const getLiveUnitCogs = (recipe) => {
        const key = String(recipe ?? '');
        if (!liveUnitCogsCache.has(key)) liveUnitCogsCache.set(key, parseFloat(window.getEngineTrueCogs(recipe)) || 0);
        return liveUnitCogsCache.get(key);
    };

    // --- DETERMINISTIC CARRIER ROW (input-order independent) ---
    // Order by (line_item_id, id, input index): NULL/'' last; digit-only strings by (length, lexicographic);
    // otherwise plain < / > (never localeCompare).
    const cmpCarrierKey = (a, b) => {
        const sa = (a === null || a === undefined) ? '' : String(a).trim();
        const sb = (b === null || b === undefined) ? '' : String(b).trim();
        if (sa === sb) return 0;
        if (sa === '') return 1;
        if (sb === '') return -1;
        if (/^\d+$/.test(sa) && /^\d+$/.test(sb) && sa.length !== sb.length) return sa.length - sb.length;
        return sa < sb ? -1 : 1;
    };
    const isFulfilledRow = (r) => String(r.fulfillment_status || '').toLowerCase() === 'fulfilled' || String(r.lineitem_fulfillment_status || '').toLowerCase() === 'fulfilled';
    const isRevenueBearingType = (t) => !DONOR_TYPES.has(t) && !COST_ONLY_TYPES.has(t);
    const carrierOrder = rows.map((_r, i) => i).sort((a, b) =>
        cmpCarrierKey(rows[a].line_item_id, rows[b].line_item_id) || cmpCarrierKey(rows[a].id, rows[b].id) || (a - b));
    const carrierTiers = [
        (r) => isRevenueBearingType(typeOf(r)) && isFulfilledRow(r),          // 1. revenue-bearing, fulfilled
        (r) => isRevenueBearingType(typeOf(r)),                               // 2. revenue-bearing, not yet fulfilled
        (r) => !VOID_TYPES.has(typeOf(r)) && !DONOR_TYPES.has(typeOf(r)),     // 3. any non-voided, non-donor row
        () => true                                                            // 4. any row (unless all IGNORE)
    ];
    let carrierIdx = -1;
    let carrierTier = 0;
    if (!rows.every(r => typeOf(r) === 'IGNORE')) {
        for (let t = 0; t < carrierTiers.length && carrierIdx === -1; t++) {
            const hit = carrierOrder.find(i => carrierTiers[t](rows[i]));
            if (hit !== undefined) { carrierIdx = hit; carrierTier = t + 1; }
        }
    }

    // 1. RAW DATA HARVESTING
    let totalOrderCaptured = 0; // Inflated CSV total
    let hasDbCosts = false;
    let maxCsvShipCost = 0;
    let firstRowWithMaxShipCostIndex = -1;
    let orderRefundTotal = 0;
    let totalOrderOutstanding = 0;
    let totalShipping = 0;
    let totalTaxes = 0;
    let donorCreditPool = 0;
    // Value of voided lines (Cancelled / IGNORE / Partial Refund): a refund up to this amount is the
    // voided line's own money coming back, not a concession. Refund-loss lines (Refunded - Warranty /
    // Scrapped / Restocked) no longer feed it: they keep their paid revenue (D19a).
    let voidedRefundPool = 0;
    let donorCount = 0;
    let donorValueTotal = 0;
    let replacementOwnMoney = 0;
    // REAL fee harvest (ADR DR-4): whole-cent values of rows whose fee_source is a REAL value, plus the
    // trust flags. A stored payout is never read under any key (the old payout branch was removed).
    const realFeeCents = [];
    let realFeeInvalid = false;
    // Exact refunded tax: largest finite stored value >= 0 across rows; -1 = unknown on every row.
    let storedRefundedTax = -1;

    // Harvest in carrier-key order (not input order) so float sums are identical for any permutation.
    carrierOrder.forEach(i => {
        const r = rows[i];
        let t = parseFloat(r.total || 0);
        if (t > totalOrderCaptured) totalOrderCaptured = t;

        if (window.isRealFeeSource(r.fee_source)) {
            const storedFee = engineStrictNumber(r.transaction_fees);
            if (isNaN(storedFee)) realFeeInvalid = true;
            else realFeeCents.push({ cents: Math.round(q2(storedFee) * 100), src: r.fee_source });
        }
        const rt = engineStrictNumber(r.refunded_tax);
        if (rt >= 0 && rt > storedRefundedTax) storedRefundedTax = rt;

        let sc = parseFloat(r.actual_shipping_cost || r.actualShipCost || 0);
        if (sc > 0) hasDbCosts = true;
        
        if (sc > maxCsvShipCost) {
            maxCsvShipCost = sc;
            firstRowWithMaxShipCostIndex = i;
        }
        
        let refAmt = parseFloat(r.refunded_amount) || 0;
        if (refAmt > orderRefundTotal) orderRefundTotal = refAmt;
        
        let outBal = parseFloat(r['Outstanding Balance']) || 0;
        if (outBal > totalOrderOutstanding) totalOrderOutstanding = outBal;

        let s = parseFloat(r.shipping || 0);
        if (s > totalShipping) totalShipping = s;
        
        let tx = parseFloat(r.taxes || 0);
        if (tx > totalTaxes) totalTaxes = tx;

        let type = r.transaction_type || 'Standard';
        let val = (parseFloat(r.actual_sale_price || 0) * parseFloat(r.qty_sold || 1)) - parseFloat(r.discount_amount || 0);
        
        if (type === 'Pre-Ship Exchange' || type === 'Post-Ship Exchange' || type === 'Scrapped Exchange') {
            donorCreditPool += val;
            donorCount += 1;
            donorValueTotal += val;
        } else if (type === 'Cancelled' || type === 'IGNORE' || type === 'Partial Refund') {
            voidedRefundPool += val;
        } else if (type === 'Exchange Replacement' && t > 0) {
            replacementOwnMoney += t;
        }
    });

    // ORDER HEADER (Phase 3 Batch 2): a usable header replaces the order-level money harvested above, only
    // when the order has a carrier (an all-IGNORE order keeps 0). Everything below (fee base and cap, exchange
    // credit, concession and the voided-refund subtraction, refunded-tax estimate, Gross, engineParts) reads
    // these variables, so the whole order uses one source. A value equal to the line maximum in whole cents
    // keeps the line value (nothing moves). Refunded tax null = unknown: the lines' value stays.
    const lineMaxShipping = totalShipping;
    let headerApplied = false;
    const header = (opts !== null && typeof opts === 'object') ? opts.header : undefined;
    if (carrierIdx !== -1 && header !== undefined && header !== null && window.isUsableSalesOrderHeader(header)) {
        const centsOf = (x) => Math.round(q2(x) * 100);
        if (centsOf(header.shipping) !== centsOf(totalShipping)) totalShipping = header.shipping;
        if (centsOf(header.tax) !== centsOf(totalTaxes)) totalTaxes = header.tax;
        if (centsOf(header.refunded) !== centsOf(orderRefundTotal)) orderRefundTotal = header.refunded;
        if (header.refundedTax !== null && (storedRefundedTax < 0 || centsOf(header.refundedTax) !== centsOf(storedRefundedTax))) {
            storedRefundedTax = header.refundedTax;
        }
        headerApplied = true;
    }

    carrierOrder.forEach(i => {
        const r = rows[i];
        let type = r.transaction_type || 'Standard';
        if (type === 'Exchange Replacement') {
            let val = (parseFloat(r.actual_sale_price || 0) * parseFloat(r.qty_sold || 1)) - parseFloat(r.discount_amount || 0);
            donorCreditPool -= val;
        }
    });

    let exchangeBalanceCredit = Math.max(0, donorCreditPool);
    let consumedCredit = Math.min(exchangeBalanceCredit, orderRefundTotal);
    let unspentExchangeCredit = exchangeBalanceCredit - consumedCredit;
    
    let trueConcessionRefund = Math.max(0, orderRefundTotal - consumedCredit - voidedRefundPool);

    // D19b: with a donor on the order, the replacement rows together carry at most what the customer was
    // charged for the swap: the surrendered donor value plus money recorded on the replacement rows
    // themselves. The allowance is spent in carrier-key order (never input order); the list-price excess is
    // not revenue. No donor, or a donor worth at least the replacements, changes nothing.
    const replacementCap = new Map();
    if (donorCount > 0) {
        let allowanceLeft = q2(Math.max(0, donorValueTotal) + replacementOwnMoney);
        carrierOrder.forEach(i => {
            const r = rows[i];
            if ((r.transaction_type || 'Standard') !== 'Exchange Replacement') return;
            const own = (parseFloat(r.actual_sale_price || 0) * parseFloat(r.qty_sold || 1)) - parseFloat(r.discount_amount || 0);
            if (own > allowanceLeft) {
                replacementCap.set(i, allowanceLeft);
                allowanceLeft = 0;
            } else if (own > 0) {
                allowanceLeft = q2(allowanceLeft - own);
            }
        });
    }

    // D19c: a donor's label is the same physical label as a non-donor, non-voided row's when both record the
    // same cost to the cent AND the same non-empty tracking number; count it once (on the non-donor row).
    // Decided by values only, so it is input-order independent. Stored row costs are never changed.
    const labelKey = (r) => {
        const trk = (r.tracking_number === null || r.tracking_number === undefined) ? '' : String(r.tracking_number).trim();
        const cost = parseFloat(r.actual_shipping_cost || r.actualShipCost || 0) || 0;
        return (trk === '' || cost <= 0) ? null : `${trk}|${Math.round(cost * 100)}`;
    };
    const nonDonorLabelKeys = new Set();
    rows.forEach(r => {
        const t = typeOf(r);
        if (DONOR_TYPES.has(t) || VOID_TYPES.has(t)) return;
        const key = labelKey(r);
        if (key !== null) nonDonorLabelKeys.add(key);
    });

    let processed = rows.map((r, i) => {
        let type = r.transaction_type || 'Standard';
        let status = (r.fulfillment_status || '').toLowerCase();
        let lStatus = (r.lineitem_fulfillment_status || '').toLowerCase();

        // SNAPSHOT-FIRST COGS: cogs_at_sale is a LINE TOTAL frozen at sale time and is never
        // multiplied by qty again. Only the live BOM fallback is multiplied by qty.
        let cogsSnapshot = parseFloat(r.cogs_at_sale);
        let cogsLine;
        let cogsBasis;
        if (cogsSnapshot > 0) {
            cogsLine = q2(cogsSnapshot);
            cogsBasis = 'Snapshot';
        } else {
            cogsLine = q2(getLiveUnitCogs(r.internal_recipe_name) * (parseFloat(r.qty_sold) || 1));
            cogsBasis = cogsLine !== 0 ? 'Live fallback' : 'None';
        }
        // Transaction-type rules below zero `cogs`; `cogsLine` stays unzeroed for snapshot writers.
        let cogs = cogsLine;
        let actShipCost;
        
        let isAbandonedPartial = (status !== 'pending' && status !== 'unfulfilled') && (lStatus === 'pending' || lStatus === 'unfulfilled');
        
        if (type === 'Pre-Ship Exchange' || type === 'IGNORE' || type === 'Cancelled' || isAbandonedPartial) { 
            cogs = 0; 
        }
        if (type === 'Post-Ship Exchange' || type === 'Refunded - Restocked') {
            cogs = 0;
        }
        if (type === 'Scrapped Exchange') {
            // cogs is preserved strictly for scraped returns
            // actShipCost assignment removed as it is overwritten later
        }

        let lineRevenue = (parseFloat(r.actual_sale_price || 0) * parseFloat(r.qty_sold || 1)) - parseFloat(r.discount_amount || 0);
        let work;
        let revenueDerivation;
        
        let newSubtotal = r.subtotal;
        let newDiscount = r.discount_amount;
        let newShipping = r.shipping;
        let newTaxes = r.taxes;
        let newTotal = r.total;
        let newSalePrice = r.actual_sale_price;
        let newOutBal = r['Outstanding Balance'];
        
        const isExchangeDonor = type === 'Pre-Ship Exchange' || type === 'Post-Ship Exchange' || type === 'Scrapped Exchange';
        const isVoided = type === 'Cancelled' || type === 'IGNORE' || type === 'Partial Refund';
        const isRefundLoss = type === 'Refunded - Warranty' || type === 'Refunded - Scrapped' || type === 'Refunded - Restocked';
        
        if (isExchangeDonor || isVoided) {
            let surrenderedVal = lineRevenue;
            lineRevenue = 0;
            work = isExchangeDonor ? `[Exchange Donor] (Surrendered $${surrenderedVal.toFixed(2)})` : `[Voided/Refunded] (Surrendered $${surrenderedVal.toFixed(2)})`;
            revenueDerivation = isExchangeDonor ? `Surrendered to Replacement ($${surrenderedVal.toFixed(2)} -> $0.00)` : `Refunded/Voided ($0.00)`;
        } else if (isRefundLoss) {
            // D19a: the line keeps what the customer paid; the money actually refunded comes off at order level.
            work = `[Refund-Loss Line: $${lineRevenue.toFixed(2)}]`;
            revenueDerivation = `Paid value kept: $${lineRevenue.toFixed(2)} (refund applied at order level)`;
        } else if (type === 'Exchange Replacement') {
            work = `[Replacement Funded]`;
            if (replacementCap.has(i)) {
                const listVal = lineRevenue;
                lineRevenue = replacementCap.get(i);
                revenueDerivation = `True Line Value: $${lineRevenue.toFixed(2)} (capped from $${listVal.toFixed(2)} list)`;
            } else {
                revenueDerivation = `True Line Value: $${lineRevenue.toFixed(2)}`;
            }
            newTotal = lineRevenue;
        } else if (CARRY_COST_ONLY_TYPES.has(type)) {
            // D20 / D21: a line shipped for free never takes its list value, the order total or the
            // outstanding balance as revenue. It keeps its COGS and label cost.
            const listVal = lineRevenue;
            lineRevenue = 0;
            work = `[Cost-Only Line] (List $${listVal.toFixed(2)} not counted)`;
            revenueDerivation = `Cost-only line (list value not counted): $0.00`;
        } else {
            let ob = parseFloat(r['Outstanding Balance'] || 0);
            let tot = parseFloat(r.total || 0);
            if (ob > 0) lineRevenue = ob;
            else if (tot > 0 && lineRevenue === 0) lineRevenue = tot;
            
            work = `[Standard Line: $${lineRevenue.toFixed(2)}]`;
            revenueDerivation = `Calculated: $${lineRevenue.toFixed(2)}`;
        }

        let src = r['Source'] || 'web';
        let fee = 0;

        if (hasDbCosts) {
            actShipCost = parseFloat(r.actual_shipping_cost || r.actualShipCost || 0);
            if (isExchangeDonor && nonDonorLabelKeys.size > 0) {
                const key = labelKey(r);
                if (key !== null && nonDonorLabelKeys.has(key)) actShipCost = 0; // same label already counted (D19c)
            }
        } else {
            actShipCost = (i === firstRowWithMaxShipCostIndex) ? maxCsvShipCost : 0;
        }

        if (!hasDbCosts && (type === 'Pre-Ship Exchange' || type === 'IGNORE' || type === 'Cancelled' || isAbandonedPartial || type === 'Scrapped Exchange')) {
            actShipCost = 0;
        }

        let net = lineRevenue + parseFloat(r.forensic_shipping ?? r.shipping ?? 0) - fee - actShipCost - cogs;
        if (isVoided) net = 0;

        let isCostOnlyItem = (type === 'Gift' || type === 'Warranty' || type === 'NEEDS ATTENTION' || type === 'IGNORE' || type === 'Cancelled' || type === 'Partial Refund' || type === 'Refunded - Restocked' || type === 'Refunded - Scrapped' || type === 'Refunded - Warranty');
        // Private (deleted before return): does this row's line value count as revenue? True for every
        // non-donor, non-voided row except Gift / Warranty / NEEDS ATTENTION; true for refund-loss rows (D19a),
        // which deliberately stay isCostOnlyItem (ORDERZ Average Order Net counts orders by that flag).
        const carriesRevenue = !isExchangeDonor && !isVoided && !CARRY_COST_ONLY_TYPES.has(type);

        return { 
            ...r, 
            forensic_subtotal: newSubtotal,
            forensic_discount_amount: newDiscount,
            forensic_shipping: newShipping,
            forensic_taxes: newTaxes,
            forensic_total: newTotal,
            forensic_sale_price: newSalePrice,
            forensic_out_bal: newOutBal,
            isCostOnlyItem,
            uiIdx: i, 
            cogs, fee, net, actShipCost,
            trueLineCaptured: lineRevenue,
            revenueDerivation: revenueDerivation,
            work: work,
            rawOrderTotal: totalOrderCaptured,
            rawItemRevenue: lineRevenue,
            liveCogs: cogs, stripeFee: fee, actualShipCost: actShipCost,
            _tempLineRevenue: lineRevenue,
            _carriesRevenue: carriesRevenue,
            _src: src,
            _cogsLine: cogsLine,
            _cogsBasis: cogsBasis
        };
    });

    let activeLineRevenueSum = carrierOrder.reduce((sum, i) => sum + processed[i]._tempLineRevenue, 0);
    let trueOrderCaptured = activeLineRevenueSum + totalShipping + totalTaxes + unspentExchangeCredit;

    // Order-level money exists only when the order has a carrier (an all-IGNORE order has none:
    // no fee, no exchange credit, no refund concession, net $0.00).
    const hasCarrier = carrierIdx !== -1;
    let orderStripeFee = 0;
    // Fee contract (ADR DR-4): an accepted REAL fee replaces the estimate. feeSource is only ever one of
    // the fixed REAL values or '' (a raw fee_source string is never echoed); feeRejected is '' or one of
    // 'invalid' | 'negative' | 'conflict' | 'over-cap'.
    let orderFeeSource = '';
    let orderFeeRejected = '';
    if (hasCarrier) {
        const carrierRow = processed[carrierIdx];
        let realFee = null;
        if (realFeeInvalid) {
            orderFeeRejected = 'invalid';
        } else if (realFeeCents.length > 0) {
            // Order-level real fee = the largest stored value (any row may hold it; input order cannot matter).
            // realFeeCents is in carrier-key order, so the reported source is input-order independent too.
            let top = realFeeCents[0];
            realFeeCents.forEach(f => { if (f.cents > top.cents) top = f; });
            const nonZero = new Set(realFeeCents.filter(f => f.cents !== 0).map(f => f.cents));
            // Cap in whole cents: fee <= 15% of the order's captured amount (30% for eBay).
            const capPct = window.normalizeFeeChannel(carrierRow._src) === 'ebay' ? 30 : 15;
            const capturedCents = Math.round(q2(trueOrderCaptured) * 100);
            if (realFeeCents.some(f => f.cents < 0)) orderFeeRejected = 'negative';
            else if (nonZero.size > 1) orderFeeRejected = 'conflict';
            else if (top.cents * 100 > capturedCents * capPct) orderFeeRejected = 'over-cap';
            else realFee = top;
        }
        if (realFee !== null) {
            orderStripeFee = q2(realFee.cents / 100);
            orderFeeSource = realFee.src;
        } else {
            orderStripeFee = q2(window.getEngineStripeFee(trueOrderCaptured, carrierRow._src, carrierRow.sale_date));
        }
    }
    const orderCredit = hasCarrier ? unspentExchangeCredit : 0;
    const orderConcession = hasCarrier ? trueConcessionRefund : 0;
    // A voided carrier (tier 4 only) keeps shipping/tax out of both net and Gross, as before.
    const carrierChargesMemo = hasCarrier && !VOID_TYPES.has(typeOf(processed[carrierIdx]));
    const orderShipCollected = carrierChargesMemo ? totalShipping : 0;
    // Header shipping minus the line maximum, in whole cents (0 unless a header replaced the shipping).
    const orderShipHeaderDelta = (headerApplied && carrierChargesMemo)
        ? (Math.round(q2(totalShipping) * 100) - Math.round(q2(lineMaxShipping) * 100)) / 100
        : 0;
    const orderTaxCollected = carrierChargesMemo ? totalTaxes : 0;
    // Refunded tax: the exact stored value when one exists (capped at the concession and the order tax),
    // else the pro-rata estimate (owner default Q-H): concession x order tax / order charges.
    let orderTaxRefunded = 0;
    let orderTaxRefundBasis = 'None';
    if (orderConcession > 0 && orderTaxCollected > 0) {
        if (storedRefundedTax >= 0) {
            orderTaxRefunded = q2(Math.min(storedRefundedTax, orderConcession, orderTaxCollected));
            orderTaxRefundBasis = 'Exact';
        } else {
            orderTaxRefunded = trueOrderCaptured > 0
                ? q2(Math.min(orderTaxCollected, orderConcession * orderTaxCollected / trueOrderCaptured))
                : 0;
            orderTaxRefundBasis = 'Estimated';
        }
    }
    // Order-level (not row-level) "no label needed": postage_source 'not_required' on ANY row of the
    // order turns a $0 postage row from 'Missing' into 'None', which suppresses the RED FLAG `nolabel`.
    // A recorded cost > 0 always stays 'Recorded'. Arithmetic is unchanged. Before the column exists
    // (migration 20261224010000 not applied) `postage_source` is undefined and this is always false.
    const orderLabelNotRequired = rows.some(r => r.postage_source === 'not_required');

    processed.forEach((r, i) => {
        let isDonor = r.transaction_type === 'Pre-Ship Exchange' || r.transaction_type === 'Post-Ship Exchange' || r.transaction_type === 'Scrapped Exchange';
        let isVoided = r.transaction_type === 'Cancelled' || r.transaction_type === 'IGNORE' || r.transaction_type === 'Partial Refund';
        const isCarrier = i === carrierIdx;

        r.fee = isCarrier ? orderStripeFee : 0;
        r.stripeFee = r.fee;

        if (!isVoided && !isDonor) {
            // Standard, Refund, Exchange Replacement and refund-loss rows (their line value), plus
            // Gift / Warranty / NEEDS ATTENTION (line value fixed at $0, costs only).
            r.net = r._tempLineRevenue + parseFloat(r.forensic_shipping || r.shipping || 0) - r.fee - r.actShipCost - r.cogs;
            if (isCarrier && orderCredit > 0) {
                r.net += orderCredit;
            }
        } else {
            // Apply order-level fee and unspent credit to Donors/Voided if they are the carrier row
            r.net -= r.fee;
            if (isCarrier && orderCredit > 0) {
                r.net += orderCredit;
            }
        }
        // Per-line net adds each line's own shipping copy; a header whose shipping differs from the line
        // maximum reaches net through the carrier row only (exactly 0 whenever they agree in whole cents).
        if (isCarrier && orderShipHeaderDelta !== 0) {
            r.net += orderShipHeaderDelta;
        }

        // engineGrossCaptured = customer charges after the refund concession, INCLUDING tax (fee base unchanged).
        r.engineGrossCaptured = r._carriesRevenue ? r.trueLineCaptured : 0;
        if (isCarrier) {
            // Cost-only carriers (Gift/Warranty/...) now also carry the order's shipping/tax/credit (Q-J).
            r.engineGrossCaptured += orderCredit + orderShipCollected + orderTaxCollected;
        }

        if (isCarrier && orderConcession > 0) {
            // Refunded tax was never in net, so only the non-tax share of the concession reduces net (Q-H).
            r.net -= (orderConcession - orderTaxRefunded);
            r.engineGrossCaptured -= orderConcession;
            r.applied_order_refund = orderConcession;
        } else {
            delete r.applied_order_refund; // drop a stale value carried in from a previously processed row
        }

        const revenueBearing = r._carriesRevenue;
        const hasLineRevenue = revenueBearing && r._tempLineRevenue !== 0;
        const lineDiscount = parseFloat(r.discount_amount || 0) || 0;
        let postageBasis = 'Missing';
        if (isVoided) postageBasis = 'None';
        else if (r.actShipCost > 0) postageBasis = 'Recorded';
        else if (isDonor) postageBasis = 'None';
        else if (orderLabelNotRequired) postageBasis = 'None'; // owner confirmed no label: not "Missing"

        r.engineParts = {
            v: 1,
            cogsLine: r._cogsLine,
            cogsBasis: r._cogsBasis,
            productSales: hasLineRevenue ? q2(r._tempLineRevenue + lineDiscount) : 0,
            discount: hasLineRevenue ? q2(lineDiscount) : 0,
            shipCollected: isCarrier ? q2(orderShipCollected) : 0,
            taxCollected: isCarrier ? q2(orderTaxCollected) : 0,
            taxRefunded: isCarrier ? orderTaxRefunded : 0,
            exchangeCredit: isCarrier ? q2(orderCredit) : 0,
            concession: isCarrier ? q2(orderConcession) : 0,
            feeBasis: (isCarrier && orderFeeSource !== '')
                ? (orderFeeSource === 'channel_report' ? 'Channel report' : 'Actual')
                : (r.fee !== 0 ? 'Estimated' : 'None'),
            feeSource: isCarrier ? orderFeeSource : '',
            feeRejected: isCarrier ? orderFeeRejected : '',
            taxRefundBasis: isCarrier ? orderTaxRefundBasis : 'None',
            postageInNet: isVoided ? 0 : q2(r.actShipCost),
            postageBasis: postageBasis,
            postageSource: (typeof r.postage_source === 'string' && r.postage_source !== '') ? r.postage_source : null,
            isCarrier: isCarrier,
            carrierTier: isCarrier ? carrierTier : 0
        };

        delete r._tempLineRevenue;
        delete r._carriesRevenue;
        delete r._src;
        delete r._cogsLine;
        delete r._cogsBasis;
    });

    return processed;
};

// ==========================================
// UNIVERSAL DIFFERENTIAL ENGINE (STRICT FORENSICS)
// ==========================================
/**
 * Asynchronous Universal Differential Engine
 * Cross-references a payload against live Supabase data to find mathematical or string discrepancies.
 * Used exclusively by the Sandbox Modal.
 * @param {Array} payload - The matrix of imported data to check.
 * @param {string} table - The target database table.
 * @param {string} conflictStr - Optional conflict keys.
 * @returns {Promise<Array>} The payload with injected _diffs tracking.
 */
window.applyDifferentialHighlighting = async function(payload, table, conflictStr) {
    if (!payload || payload.length === 0 || !table) return payload;
    
    let conflictKeys = conflictStr ? conflictStr.split(',').map(s=>s.trim()) : [];
    if (table === 'sales_ledger' && conflictKeys.length === 0) {
        if (payload.some(r => r.id !== undefined && r.id !== null && r.id !== '')) {
            conflictKeys = ['id'];
        } else if (payload.some(r => r.line_item_id !== undefined && r.line_item_id !== null && r.line_item_id !== '')) {
            conflictKeys = ['order_id', 'line_item_id'];
        } else {
            conflictKeys = ['order_id', 'storefront_sku'];
        }
    }
    if (table === 'raw_orders' && conflictKeys.length === 0) conflictKeys = ['di_item_id'];
    if (table === 'raw_parcel_summary' && conflictKeys.length === 0) conflictKeys = ['parcel_no'];
    if (table === 'raw_parcel_items' && conflictKeys.length === 0) conflictKeys = ['parcel_no', 'di_item_id'];
    
    if (conflictKeys.length === 0 || !conflictKeys[0]) return payload;

    let primaryKey = conflictKeys[0];
    let rawValues = [...new Set(payload.map(r => r[primaryKey]))].filter(v => v !== undefined && v !== null && v !== '');
    if (rawValues.length === 0) return payload;
    
    // Normalize to handle `#1005` vs `1005` database inconsistencies
    let fetchValuesSet = new Set();
    rawValues.forEach(v => {
        let strV = String(v).trim();
        fetchValuesSet.add(strV);
        if (strV.startsWith('#')) fetchValuesSet.add(strV.replace(/^#/, ''));
        else fetchValuesSet.add('#' + strV);
    });
    let fetchValues = Array.from(fetchValuesSet);
    
    let existingData = [];
    let dbErrorStr = "";
    if (typeof supabaseClient !== 'undefined') {
        try {
            for (let i = 0; i < fetchValues.length; i += 100) {
                let chunk = fetchValues.slice(i, i + 100);
                let { data, error } = await supabaseClient.from(table).select('*').in(primaryKey, chunk);
                if (error) dbErrorStr += error.message + " | ";
                if (data) existingData = existingData.concat(data);
            }
        } catch(e) {
            console.error("Diff Engine DB Fetch Error:", e);
            dbErrorStr += String(e) + " | ";
        }
    }

    if (existingData.length === 0) {
        if (typeof syncTrace === 'function') syncTrace(`[DB ZERO | PK:${primaryKey} | Val0:${fetchValues[0] || 'none'} | Err: ${dbErrorStr}] Differential highlighting bypassed due to 0 matches.`, true);
        return payload;
    }

    let foundCount = 0;
    let diffCount = 0;

    payload.forEach(sim => {
        let existingRow = existingData.find(ex => {
            return conflictKeys.every(k => {
                let vEx = String(ex[k]).trim().toLowerCase().replace(/\s+/g, ' ');
                let vSim = String(sim[k]).trim().toLowerCase().replace(/\s+/g, ' ');
                if (k === 'order_id' || k === 'parcel_no') {
                    vEx = vEx.replace(/^#/, '');
                    vSim = vSim.replace(/^#/, '');
                }
                return vEx === vSim;
            });
        });
        
        if (existingRow) {
            foundCount++;
            let diffs = {};
            Object.keys(sim).forEach(k => {
                if (k.startsWith('_')) return; // Ignore internal tracking keys
                let v1 = sim[k]; 
                let v2 = existingRow[k];
                if (v1 === undefined || v2 === undefined || v1 === null || v2 === null) return;
                
                // Pure Math Unification
                if (typeof v1 === 'number' && typeof v2 === 'number') {
                    if (Math.abs(v1 - v2) > 0.001) diffs[k] = v2;
                } else if (String(v1) !== String(v2)) {
                    let f1 = parseFloat(v1); let f2 = parseFloat(v2);
                    if (!isNaN(f1) && !isNaN(f2) && String(v1).trim() !== "" && String(v2).trim() !== "") {
                        if (Math.abs(f1 - f2) > 0.001) diffs[k] = v2;
                    } else {
                        // String mismatch
                        diffs[k] = v2;
                    }
                }
            });
            if (Object.keys(diffs).length > 0) {
                diffCount++;
                sim._diffs = diffs;
            }
        }
    });

    if (typeof syncTrace === 'function') {
        syncTrace(`[Diff Engine] DB Matches: ${foundCount} | Mismatches Found: ${diffCount} | Total DB Rows Scanned: ${existingData.length}`, diffCount > 0);
    }
    return payload;
};

// ==========================================
// UNIVERSAL HELPERS

// ==========================================
window.getPrintTime = function(partName, visited = new Set()) {
    if (visited.has(partName)) return 0;
    
    let branchVisited = new Set(visited);
    branchVisited.add(partName);

    let cat = typeof catalogByName !== 'undefined' ? catalogByName[partName] : null;
    if (cat && parseFloat(cat.print_time_mins) > 0) return parseFloat(cat.print_time_mins);
    
    let recipe = typeof productsDB !== 'undefined' ? productsDB[partName] : null;
    if (recipe) {
        if (parseFloat(recipe.print_time_mins) > 0) return parseFloat(recipe.print_time_mins);
        let total = 0;
        recipe.forEach(comp => {
            let k = String(comp.item_key || comp.di_item_id || comp.name);
            let q = parseFloat(comp.quantity || comp.qty) || 1;
            if (k.startsWith('RECIPE:::')) {
                total += (window.getPrintTime(k.replace('RECIPE:::', ''), branchVisited) * q);
            } else {
                let cc = typeof catalogByName !== 'undefined' ? catalogByName[k] : null;
                if (cc && cc.is_3d_print) {
                    total += (parseFloat(cc.print_time_mins) || 0) * q;
                }
            }
        });
        return total;
    }
    return 0;
};

// ==========================================
// CENTRAL KPI RENDER ENGINE (MIGRATED & AUDITED)
// ==========================================

/**
 * Surgically sets the text content of a DOM element by ID with a micro-pulse animation.
 * @param {string} id - The target element ID.
 * @param {string|number} val - The content to write safely to the DOM.
 */
const setStat = (id, val) => { 
    const el = document.getElementById(id); 
    if (el) { 
        el.innerText = val; 
        el.classList.add('pulse-orange'); 
        setTimeout(() => el.classList.remove('pulse-orange'), 4000); 
    } 
};

/**
 * Formats a raw number or string representation with standard locale thousands separators.
 * @param {number|string} n - The raw numeric value.
 * @returns {string} The formatted local representation.
 */
const fmtNum = (n) => (!isNaN(n) && n !== null) ? Number(n).toLocaleString() : n;

/**
 * Formats a raw number into a highly-precise locale USD currency string.
 * @param {number|string} n - The raw monetary value.
 * @returns {string} The formatted USD string.
 */
const fmtMoney = (n) => (!isNaN(n) && n !== null) ? '$' + Number(n).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2}) : n;

function syncDatazStats() {
    if (typeof finalResults === 'undefined') return;
    let parcels = new Set(), totalWt = 0;
    let absoluteRawSpend = 0, pureGoodsCost = 0;
    let processedOrdersForPureGoods = new Set();
    let visibleRecords = 0;
    finalResults.forEach(s => {
        let pno = s['Parcel No'];
        if (pno === 'ORPHAN_PARCEL' || pno === 'RECIPE_AUTO') return;
        visibleRecords++;

        if (pno && String(pno).trim().toUpperCase() !== 'MANUAL') {
            if (!parcels.has(pno)) {
                parcels.add(pno);
                totalWt += parseFloat(s['Actual Chargeable Weight (g)']) || 0;
            }
        }
        
        absoluteRawSpend += parseFloat(s['Total Landed Cost ($)']) || 0;
        
        let uCost = parseFloat(s['Order Unit Price']) || parseFloat(s.order_unit_price) || 0;
        let qVal = parseFloat(s['Quantity']) || parseFloat(s.quantity) || 1;
        let goodsCost = 0;
        if (uCost > 0) {
            goodsCost = (uCost * qVal);
        } else {
            let orderId = s['Order No'] || s.order_no || pno || s.parcel_no;
            if (orderId && !processedOrdersForPureGoods.has(orderId)) {
                goodsCost = parseFloat(s['Order Total']) || parseFloat(s.order_total) || 0;
                processedOrdersForPureGoods.add(orderId);
            }
        }
        pureGoodsCost += goodsCost;
    });
    
    let totalLogisticsSpend = absoluteRawSpend - pureGoodsCost;
    if (totalLogisticsSpend < 0) totalLogisticsSpend = 0; // Safeguard
    
    setStat('statDatazRecords', fmtNum(visibleRecords));
    setStat('statDatazParcels', fmtNum(parcels.size));
    setStat('statDatazPaid', fmtMoney(totalLogisticsSpend));
    setStat('statDatazWt', fmtNum(totalWt));
    setStat('statDatazTotalCost', fmtMoney(absoluteRawSpend));
}

function syncEditzStats() {
    if (typeof catalogCache === 'undefined') return;
    let cKeys = Object.keys(catalogCache);
    let usedSet = new Set(), assigned = 0;
    let subAssyCount = 0;
    let retailCount = 0;
    let printsCount = 0;
    let labelCount = 0;
    
    if(typeof productsDB !== 'undefined'){
        Object.keys(productsDB).forEach(pName => {
            let pArr = productsDB[pName];
            pArr.forEach(c => usedSet.add(c.item_key || c.di_item_id || c.name));
            
            let isSub = typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[pName];
            let isPrint = !!(pArr.is_3d_print);
            let isLabel = !!(pArr.is_label);
            
            if (isLabel) {
                labelCount++;
            } else if (isSub) {
                subAssyCount++;
            } else if (isPrint) {
                printsCount++;
            } else {
                retailCount++;
            }
        });
    }
    
    cKeys.forEach(k => { 
        if (usedSet.has(k)) assigned++;
    });

    setStat('statEditzRetail', fmtNum(retailCount));
    setStat('statEditzLabels', fmtNum(labelCount));
    setStat('statEditzPrints', fmtNum(printsCount));
    setStat('statEditzSubAssy', fmtNum(subAssyCount));
    setStat('statEditzRaw', fmtNum(cKeys.length));
    setStat('statEditzOrphan', fmtNum(cKeys.length - assigned));
}

function syncStockzStats() {
    if (typeof inventoryDB === 'undefined') return;
    let fgiUnits = 0, alerts = 0, fgiVal = 0, rawCount = 0;
    
    if (typeof catalogCache !== 'undefined') {
        Object.keys(catalogCache).forEach(k => {
            let c = catalogCache[k];
            let i = inventoryDB[k] || {consumed_qty:0, manual_adjustment:0, min_stock:0, scrap_qty:0};
            let s = (c.totalQty || 0) - (i.consumed_qty || 0) - (i.scrap_qty || 0) + (i.manual_adjustment || 0);
            if (s < (i.min_stock || 0)) alerts++;
            rawCount += Math.max(0, s);
        });
    }

    const hasSubassemblyDB = typeof isSubassemblyDB !== 'undefined';

    if (typeof productsDB !== 'undefined') {
        Object.keys(productsDB).forEach(p => {
            let k = `RECIPE:::` + p;
            let i = inventoryDB[k] || {produced_qty:0, sold_qty:0};
            let s = (i.produced_qty || 0) - (i.sold_qty || 0);
            if (!hasSubassemblyDB || !isSubassemblyDB[p]) {
                fgiUnits += Math.max(0, s);
            }
            fgiVal += Math.max(0, s) * window.getEngineTrueCogs(p); 
            if (s < 0) alerts++;
        });
    }

    let maxOverallYield = 0;
    if (typeof productsDB !== 'undefined' && typeof catalogCache !== 'undefined') {
        let simStock = {};
        Object.keys(catalogCache).forEach(k => {
            let i = inventoryDB[k] || {consumed_qty:0, manual_adjustment:0, min_stock:0, scrap_qty:0};
            simStock[k] = (catalogCache[k].totalQty || 0) - (i.consumed_qty || 0) - (i.scrap_qty || 0) + (i.manual_adjustment || 0);
        });
        Object.keys(productsDB).filter(p => hasSubassemblyDB && isSubassemblyDB[p]).forEach(p => {
            let k = `RECIPE:::` + p;
            let i = inventoryDB[k] || {produced_qty:0, sold_qty:0};
            simStock[k] = (i.produced_qty || 0) - (i.sold_qty || 0);
        });

        function simCanBuild(recipeName, stockTracker, undoLog = []) {
            if (!productsDB[recipeName] || productsDB[recipeName].length === 0) return false;
            
            let localUndo = [];
            for (let comp of productsDB[recipeName]) {
                let compKey = comp.item_key || comp.di_item_id || comp.name;
                let reqQty = parseFloat(comp.quantity) || 1;
                if (String(compKey).startsWith('RECIPE:::')) {
                    let subName = String(compKey).replace('RECIPE:::', '');
                    let availablePrebuilt = stockTracker[compKey] || 0;
                    if (availablePrebuilt >= reqQty) {
                        localUndo.push({ key: compKey, prev: availablePrebuilt });
                        stockTracker[compKey] -= reqQty;
                    } else {
                        let needed = reqQty - availablePrebuilt;
                        localUndo.push({ key: compKey, prev: availablePrebuilt });
                        stockTracker[compKey] = 0;
                        
                        let possible = true;
                        for (let i = 0; i < needed; i++) {
                            if (!simCanBuild(subName, stockTracker, localUndo)) {
                                possible = false;
                                break;
                            }
                        }
                        if (!possible) {
                            for (let j = localUndo.length - 1; j >= 0; j--) {
                                stockTracker[localUndo[j].key] = localUndo[j].prev;
                            }
                            return false;
                        }
                    }
                } else {
                    let avail = stockTracker[compKey] || 0;
                    if (avail < reqQty) {
                        for (let j = localUndo.length - 1; j >= 0; j--) {
                            stockTracker[localUndo[j].key] = localUndo[j].prev;
                        }
                        return false;
                    }
                    localUndo.push({ key: compKey, prev: avail });
                    stockTracker[compKey] -= reqQty;
                }
            }
            undoLog.push(...localUndo);
            return true;
        }

        let buildable = true;
        let retailRecipes = Object.keys(productsDB).filter(p => !hasSubassemblyDB || !isSubassemblyDB[p]);
        let loopGuard = 0;
        while (buildable && retailRecipes.length > 0 && loopGuard < 100000) {
            loopGuard++;
            let builtAny = false;
            for (let p of retailRecipes) {
                if (simCanBuild(p, simStock)) {
                    maxOverallYield++;
                    builtAny = true;
                }
            }
            if (!builtAny) buildable = false;
        }
    }
    
    setStat('statStockzUnits', fmtNum(fgiUnits));
    setStat('statStockzAlerts', fmtNum(alerts));
    setStat('statStockzFgiVal', fmtMoney(fgiVal));
    setStat('statStockzMaxYield', fmtNum(maxOverallYield));
    setStat('statStockzRawCount', fmtNum(rawCount));
}

function syncRecipezStats() {
    if (typeof productsDB === 'undefined') return;
    let keys = Object.keys(productsDB);
    setStat('statRecipezActive', fmtNum(keys.length));
    let maxCost = 0, missing = 0, totalMargin = 0, marginCount = 0;
    keys.forEach(p => {
        let cost = window.getEngineTrueCogs(p);
        let msrp = window.getEngineLiveMsrp(p);
        if (cost > maxCost) maxCost = cost;
        
        let prod = productsDB[p];
        if (prod.bom) {
            prod.bom.forEach(b => { if (typeof catalogCache !== 'undefined' && !catalogCache[b.id]) missing++; });
        }
        
        if (msrp > 0 && cost > 0) {
            totalMargin += ((msrp - cost) / msrp) * 100;
            marginCount++;
        }
    });
    setStat('statRecipezMargin', marginCount > 0 ? (totalMargin/marginCount).toFixed(1) + '%' : '0.0%');
    setStat('statRecipezCost', fmtMoney(maxCost));
    setStat('statRecipezMaster', keys.length > 0 ? String(keys[0]).substring(0,12) : 'NONE');
    setStat('statRecipezMissing', fmtNum(missing));
}

function syncBatchezStats() {
    if (typeof workOrdersDB === 'undefined') return;
    let active = workOrdersDB.filter(w => w.status !== 'Completed' && w.status !== 'Archived');
    setStat('statBatchezBuilt', fmtNum(active.length));
    let units = 0, laborMins = 0, msrpVal = 0, pulls = 0;
    active.forEach(w => {
        let q = (w.qty || 0);
        units += q;
        let lTime = typeof laborDB !== 'undefined' && laborDB[w.product_name] ? laborDB[w.product_name].time : 0;
        let pMsrp = typeof pricingDB !== 'undefined' && pricingDB[w.product_name] ? pricingDB[w.product_name].msrp : 0;
        laborMins += q * (parseFloat(lTime) || 0);
        msrpVal += q * (parseFloat(pMsrp) || 0);
        if (w.materials_pulled) pulls++;
    });
    setStat('statBatchezUnits', fmtNum(units));
    setStat('statBatchezComps', pulls + '/' + active.length);
    setStat('statBatchezTime', fmtNum(Math.round(laborMins/60)) + ' hrs');
    setStat('statBatchezVal', fmtMoney(msrpVal));
}

function syncLayerzStats() {
    if (typeof printQueueDB === 'undefined') return;
    let active = printQueueDB.filter(p => !p.completed && !p.failed && p.status !== 'Archived');
    let done = printQueueDB.filter(p => p.completed && !p.failed && p.status !== 'Archived').length;
    setStat('statLayerzJobs', fmtNum(active.filter(p => p.status === 'Printing').length));
    setStat('statLayerzDone', fmtNum(done));
    setStat('statLayerzPending', fmtNum(active.filter(p => p.status === 'Queued').length));

    let mat = 0;
    active.forEach(p => {
        let wt = 0;
        let cat = typeof catalogByName !== 'undefined' ? catalogByName[p.part_name] : null;
        if (cat) wt = parseFloat(cat.unit_weight_g) || 0;
        
        mat += (wt * (p.qty || 1));
    });
    setStat('statLayerzMat', fmtNum(Math.round(mat)));

    let total_farm_produced = 0;
    let total_farm_scrap = 0;
    if (typeof productsDB !== 'undefined' && typeof inventoryDB !== 'undefined') {
        Object.keys(productsDB).forEach(pName => {
            let is3D = !!(productsDB[pName] && productsDB[pName].is_3d_print);
            if(is3D) {
                let k = `RECIPE:::${pName}`;
                let i = inventoryDB[k] || {};
                total_farm_produced += (parseFloat(i.produced_qty) || 0) + (parseFloat(i.prototype_produced_qty) || 0);
                total_farm_scrap += parseFloat(i.scrap_qty) || 0;
            }
        });
    }
    if(total_farm_produced > 0) {
        let farm_yield = ((total_farm_produced - total_farm_scrap) / total_farm_produced) * 100;
        setStat('statLayerzScrap', farm_yield.toFixed(1) + '%');
    } else {
        setStat('statLayerzScrap', '100%');
    }
}

function syncOrderzStats() {
    let pArray = window.processedSalesDB;
    let pTotals = window.salesEngineTotals;
    if (pArray && pTotals) {
        let shopify = 0;
        pArray.forEach(s => {
            let so = (s.Source || "").toLowerCase();
            if (so.includes("shopify")) shopify++;
        });
        let orderCount = new Set(pArray.map(x => x.order_id)).size;
        setStat('statOrderzTotal', fmtNum(orderCount));
        
        let validAonOrders = new Set(pArray.filter(x => 
            !x.isCostOnlyItem && 
            x.transaction_type !== 'Pre-Ship Exchange' &&
            x.transaction_type !== 'Post-Ship Exchange' &&
            x.transaction_type !== 'Scrapped Exchange' &&
            x.transaction_type !== 'Exchange Replacement'
        ).map(x => x.order_id)).size;
        let aon = validAonOrders > 0 ? (pTotals.net / validAonOrders) : 0;
        setStat('statOrderzUnits', fmtNum(pTotals.units || 0));
        setStat('statOrderzShopify', fmtNum(shopify));
        setStat('statOrderzAon', fmtMoney(aon));
        setStat('statOrderzBurden', (pTotals.burdenPct || 0).toFixed(1) + '%');
    } else if (typeof salesDB !== 'undefined') {
        let orderSetForVal = new Set();
        let units = 0, shopify = 0, val = 0;
        salesDB.forEach(s => {
            units += (parseFloat(s.quantity || s.qty_sold) || 1);
            if (s.order_id && !orderSetForVal.has(s.order_id)) {
                val += parseFloat(s.total) || 0;
                orderSetForVal.add(s.order_id);
            }
            let so = (s.source || s.Source || "").toLowerCase();
            if (so.includes("shopify")) shopify++;
        });
        setStat('statOrderzTotal', fmtNum(orderSetForVal.size));
        let aon = orderSetForVal.size > 0 ? (val / orderSetForVal.size) : 0;
        setStat('statOrderzUnits', fmtNum(units));
        setStat('statOrderzShopify', fmtNum(shopify));
        setStat('statOrderzAon', fmtMoney(aon));
        setStat('statOrderzVal', fmtMoney(val));
    }
}

function syncStatzStats() {
    // Loading state: until renderSalesTable() has run the engine, leave every hub value at '--'
    // instead of painting a misleading $0.00.
    const totals = window.salesEngineTotals;
    if (!totals) return;

    const net = Number(totals.net) || 0;
    const cogs = Number(totals.cogs) || 0;
    const unitsKept = Number(totals.unitsKept) || 0;
    const grossExTax = (typeof totals.grossExTax === 'number') ? totals.grossExTax : (Number(totals.captured) || 0);

    const returnOnCogs = cogs > 0 ? (net / cogs) * 100 : 0;
    const netPerUnit = unitsKept > 0 ? (net / unitsKept) : 0;

    setStat('statStatzRev', fmtMoney(grossExTax));          // Gross Revenue (ex-tax)
    setStat('statStatzNet', fmtMoney(net));                 // Net Profit
    setStat('statStatzRoi', returnOnCogs.toFixed(1) + '%'); // Return on COGS
    setStat('statStatzAvgProf', fmtMoney(netPerUnit));      // Net per Unit Sold (kept units)
    setStat('statStatzRawExp', fmtMoney(cogs));             // COGS (Frozen at Sale)
}

function syncSimulatorzStats() {
    if (typeof productsDB === 'undefined') return;
    let keys = Object.keys(productsDB);
    if (keys.length > 0) {
        let totNet = 0, totMsrp = 0, totShip = 0;
        keys.forEach(p => {
            let msrp = window.getEngineLiveMsrp(p);
            let cogs = window.getEngineTrueCogs(p);
            let sim = window.getEnginePredictiveMetrics(msrp, cogs, 75.00, 0, 0, 0); 
            totNet += sim.net;
            totMsrp += msrp;
            totShip += sim.merchantShipMargin;
        });
        let avgNet = totNet / keys.length;
        let avgMsrp = totMsrp / keys.length;
        let avgMargin = avgMsrp > 0 ? (avgNet / avgMsrp) * 100 : 0;
        
        setStat('statSimzCac', '$0.00'); 
        setStat('statSimzMarg', avgMargin.toFixed(1) + '%');
        setStat('statSimzShip', fmtMoney(totShip / keys.length));
        setStat('statSimzLev', 'LOCKED');
        setStat('statSimzHealth', 'OPTIMAL');
    } else {
        setStat('statSimzCac', '$0.00'); 
        setStat('statSimzMarg', '--');
        setStat('statSimzShip', '--');
        setStat('statSimzLev', '--');
        setStat('statSimzHealth', 'NO ALIAS');
    }
}

function syncImportzStats() {
    let syncCount = localStorage.getItem('statImpzSyncs') || 0;
    setStat('statImpzSyncs', fmtNum(parseInt(syncCount)));
    if (typeof finalResults !== 'undefined') {
        let capex = 0, customs = 0, weight = 0, pkgs = new Set();
        let absoluteRawSpend = 0, pureGoodsCost = 0;
        let processedOrdersForTotal = new Set();
        
        finalResults.forEach(r => {
            let uCost = parseFloat(r['Order Unit Price']) || parseFloat(r.order_unit_price) || 0;
            let qVal = parseFloat(r['Quantity']) || parseFloat(r.quantity) || 1;
            
            let pno = r['Parcel No'] || r.parcel_no;
            let orderId = r['Order No'] || r.order_no || pno;
            
            let goodsCost = 0;
            if (uCost > 0) {
                goodsCost = (uCost * qVal);
            } else {
                if (orderId && !processedOrdersForTotal.has(orderId)) {
                    goodsCost = parseFloat(r['Order Total']) || parseFloat(r.order_total) || 0;
                    processedOrdersForTotal.add(orderId);
                }
            }
            capex += goodsCost;
            
            absoluteRawSpend += parseFloat(r['Total Landed Cost ($)']) || parseFloat(r.total_cost_weight) || 0;
            pureGoodsCost += goodsCost;

            if (pno && String(pno).trim().toUpperCase() !== 'MANUAL') {
                if (!pkgs.has(pno)) {
                    pkgs.add(pno);
                    customs += parseFloat(r['Custom Clearance Fee']) || parseFloat(r.custom_clearance_fee) || 0;
                    weight += parseFloat(r['Actual Chargeable Weight (g)']) || parseFloat(r.actual_chargeable_weight_g) || 0;
                }
            }
        });
        
        let freight = absoluteRawSpend - pureGoodsCost;
        if (freight < 0) freight = 0;
        
        setStat('statImpzSpend', fmtMoney(capex));
        setStat('statImpzCus', fmtMoney(customs));
        setStat('statImpzShip', fmtMoney(freight));
        setStat('statImpzWt', fmtNum(weight));
    } else {
        setStat('statImpzSpend', '--');
        setStat('statImpzCus', '--');
        setStat('statImpzShip', '--');
        setStat('statImpzWt', '--');
    }
}

function syncSalezStats() {
    if (typeof aliasDB === 'undefined') return;
    let mapped = Object.keys(aliasDB).length;
    setStat('statSalzMap', fmtNum(mapped));
    
    let unmappedS = 0, unmappedE = 0, rev30 = 0, net30 = 0;
    let processedOrdersFor30hRev = new Set();
    if (typeof salesDB !== 'undefined') {
        let now = new Date();
        salesDB.forEach(s => {
            let dt = new Date(s.sale_date || s.date);
            if ((now - dt) < 2592000000) {
                if (s.order_id && !processedOrdersFor30hRev.has(s.order_id)) {
                    rev30 += parseFloat(s.total) || 0;
                    processedOrdersFor30hRev.add(s.order_id);
                }
                net30 += parseFloat(s.net_profit) || 0;
            }
            if (!aliasDB[s.storefront_sku]) {
                let src = (s.source||"").toLowerCase();
                if (src.includes('shopify')) unmappedS++;
                if (src.includes('etsy')) unmappedE++;
            }
        });
    }
    setStat('statSalzOrd30', fmtNum(processedOrdersFor30hRev.size));
    setStat('statSalzNet30', fmtMoney(net30));
    setStat('statSalz30d', fmtMoney(rev30));
    setStat('statSalzHealth', (unmappedS + unmappedE) === 0 ? 'NOMINAL' : 'UNMAPPED ALIAS');
}

function syncBrainzStats() {
    setStat('statBrnzSync', (performance.now() / 1000).toFixed(2) + 's');
    setStat('statBrnzCache', fmtNum(document.getElementsByTagName('*').length) + ' Nodes');
    let lastSync = localStorage.getItem('lastBrainSync') || 'NEVER';
    let tDiff = lastSync !== 'NEVER' ? Math.round((Date.now() - parseInt(lastSync))/60000) + 'm ago' : lastSync;
    setStat('statBrnzBack', tDiff);
    setStat('statBrnzBld', 'V.3.1.5');
    setStat('statBrnzErr', typeof systemErrorState !== 'undefined' && systemErrorState ? 'ACTIVE FAULT' : '0');
}

function syncFulfillzStats() {
    if (typeof fetchUnfulfilledOrders === 'function') fetchUnfulfilledOrders();
}

window.updateHubStats = function() {
    const modules = [
        { name: "DATAZ", func: syncDatazStats },
        { name: "EDITZ", func: syncEditzStats },
        { name: "STOCKZ", func: syncStockzStats },
        { name: "RECIPEZ", func: syncRecipezStats },
        { name: "BATCHEZ", func: syncBatchezStats },
        { name: "LAYERZ", func: syncLayerzStats },
        { name: "ORDERZ", func: syncOrderzStats },
        { name: "STATZ", func: syncStatzStats },
        { name: "SIMULATORZ", func: syncSimulatorzStats },
        { name: "IMPORTZ", func: syncImportzStats },
        { name: "SALEZ", func: syncSalezStats },
        { name: "BRAINZ", func: syncBrainzStats },
        { name: "FULFILLZ", func: syncFulfillzStats }
    ];

    modules.forEach(mod => {
        try {
            mod.func();
        } catch (e) {
            console.warn(`[Engine] Diagnostic Fault in module ${mod.name}:`, e);
        }
    });
};

// ==========================================
// UNIVERSAL UI FLEX-BOM RESIZER
// ==========================================
let isNeoSidebarResizing = false;
let activeResizingSidebarId = null;

window.initNeoSidebarResizer = function(e) {
    if(e) e.preventDefault();
    isNeoSidebarResizing = true;
    document.body.style.cursor = 'ew-resize';
    document.addEventListener('mousemove', window.doNeoSidebarResize);
    document.addEventListener('mouseup', window.stopNeoSidebarResize);
};

window.doNeoSidebarResize = function(e) {
    if(!isNeoSidebarResizing) return;
    
    const layouts = document.querySelectorAll('.bom-layout');
    let activeWrapper = null;
    let sidebar = null;
    
    for (let layout of layouts) {
        if (layout.offsetParent !== null) { // is visible
            const s = layout.querySelector('.bom-sidebar, .task-sidebar');
            if (s) {
                activeWrapper = layout;
                sidebar = s;
                break;
            }
        }
    }
    
    // Fallback logic for Packerz Terminal Main Kanban Board
    if(!sidebar && document.getElementById('packerzKanbanWrapper')?.offsetParent !== null) {
        activeWrapper = document.getElementById('packerzKanbanWrapper');
        sidebar = document.getElementById('packerzKanbanLeftCol');
    }
    
    if (!sidebar || !activeWrapper) return;
    
    const rect = activeWrapper.getBoundingClientRect();
    const paddingLeft = parseFloat(window.getComputedStyle(activeWrapper).paddingLeft) || 0;
    let newWidth = e.clientX - rect.left - paddingLeft;
    
    if (newWidth < 280) newWidth = 280;
    if (newWidth > rect.width - 250) newWidth = rect.width - 250; // Dynamic guard against crushing the right pane
    
    // Absolute max guard only applies to standard BOM sidebars, not 50/50 Kanbans
    if (activeWrapper.classList.contains('bom-layout')) {
        if (newWidth > 700) newWidth = 700; 
    }
    
    // Track active ID for local caching
    if (sidebar.id) activeResizingSidebarId = sidebar.id;
    
    // Aggressive CSS math overrides
    sidebar.style.width = newWidth + 'px';
    sidebar.style.minWidth = newWidth + 'px';
    sidebar.style.flex = `0 0 ${newWidth}px`;
};

window.stopNeoSidebarResize = function() {
    if (isNeoSidebarResizing && activeResizingSidebarId) {
        const p = document.getElementById(activeResizingSidebarId);
        if (p) {
            localStorage.setItem(`neoResizer_${activeResizingSidebarId}`, p.style.width);
        }
    }
    
    isNeoSidebarResizing = false;
    activeResizingSidebarId = null;
    document.body.style.cursor = '';
    document.removeEventListener('mousemove', window.doNeoSidebarResize);
    document.removeEventListener('mouseup', window.stopNeoSidebarResize);
};

window.restoreNeoSidebarSizes = function() {
    const idsToRestore = [
        'packerzKanbanLeftCol', 
        'packerzLiveSopLeftPane', 
        'barcodzSidebar', 
        'labelzSidebar',
        'recipezSidebar', 
        'batchezSidebar', 
        'layerzSidebar',
        'ceo-sidebar'
    ];
    
    for (let id of idsToRestore) {
        const cachedWidth = localStorage.getItem(`neoResizer_${id}`);
        if (cachedWidth) {
            const el = document.getElementById(id);
            if (el) {
                el.style.width = cachedWidth;
                el.style.minWidth = cachedWidth;
                el.style.flex = `0 0 ${cachedWidth}`;
            }
        }
    }
    
    // Restore Simulator Vertical Height
    const cachedHeight = localStorage.getItem('neoResizer_math-simulator-sandbox');
    if (cachedHeight) {
        const el = document.getElementById('math-simulator-sandbox');
        if (el) {
            el.style.height = cachedHeight;
            el.style.minHeight = cachedHeight;
            el.style.flex = `0 0 ${cachedHeight}`;
        }
    }
};

// ==========================================
// SIMULATOR VERTICAL RESIZER LOGIC
// ==========================================
let isNeoSimulatorResizing = false;

window.initNeoSimulatorVResizer = function(e) {
    if(e) e.preventDefault();
    isNeoSimulatorResizing = true;
    document.body.style.cursor = 'ns-resize';
    document.addEventListener('mousemove', window.doNeoSimulatorVResize);
    document.addEventListener('mouseup', window.stopNeoSimulatorVResize);
};

window.doNeoSimulatorVResize = function(e) {
    if(!isNeoSimulatorResizing) return;
    
    const sandbox = document.getElementById('math-simulator-sandbox');
    const container = document.getElementById('math-simulator-split-container');
    if (!sandbox || !container) return;
    
    const rect = container.getBoundingClientRect();
    let newHeight = e.clientY - rect.top;
    
    // Constraints
    if (newHeight < 200) newHeight = 200;
    if (newHeight > rect.height - 150) newHeight = rect.height - 150;
    
    sandbox.style.height = newHeight + 'px';
    sandbox.style.minHeight = newHeight + 'px';
    sandbox.style.flex = `0 0 ${newHeight}px`;
};

window.stopNeoSimulatorVResize = function() {
    if (isNeoSimulatorResizing) {
        const sandbox = document.getElementById('math-simulator-sandbox');
        if (sandbox) {
            localStorage.setItem('neoResizer_math-simulator-sandbox', sandbox.style.height);
        }
    }
    
    isNeoSimulatorResizing = false;
    document.body.style.cursor = '';
    document.removeEventListener('mousemove', window.doNeoSimulatorVResize);
    document.removeEventListener('mouseup', window.stopNeoSimulatorVResize);
};

// Fire on Engine Boot
document.addEventListener('DOMContentLoaded', window.restoreNeoSidebarSizes);
window.restoreNeoSidebarSizes(); // Fire immediately just in case DOM is already loaded

// ==========================================
// UNIVERSAL UI DROPDOWN MEMORY
// ==========================================
window.initNeoDropdownMemory = function() {
    const selects = document.querySelectorAll('.neo-cache-select');
    selects.forEach(select => {
        if(!select.id) return;
        
        // Restore from cache if exists
        const cachedVal = localStorage.getItem(`neoSelect_${select.id}`);
        if(cachedVal) {
            select.value = cachedVal;
        }
        
        // Listen for future changes
        select.addEventListener('change', function(e) {
            localStorage.setItem(`neoSelect_${e.target.id}`, e.target.value);
        });
    });
};

// Boot dropdown memory
document.addEventListener('DOMContentLoaded', window.initNeoDropdownMemory);
window.initNeoDropdownMemory();

// ==========================================
// PROCESSED-SALES HUB REPAINT (zero-refresh)
// ==========================================
// renderSalesTable() dispatches `neogleamz:processed-sales` right after it publishes
// window.salesEngineTotals / window.processedSalesDB. Repaint only the two hub cards that read
// them (not the full 13-module updateHubStats sweep).
window.addEventListener('neogleamz:processed-sales', () => {
    try {
        syncStatzStats();
        syncOrderzStats();
    } catch (e) {
        console.warn('[Engine] processed-sales hub repaint failed:', e);
    }
});

// ==========================================
// KEYSET PAGER (sales ledger full load)
// ==========================================
/**
 * Pulls every row of a table page by page, ordered by a unique, immutable key.
 * Stops only on an EMPTY page (never on a short page), so a server `max_rows` cap lower than
 * `pageSize` cannot end the load early. Rows are de-duplicated by key. Any page error returns
 * `{ data: null, error }` so callers show an Error state instead of a silent partial load.
 * @param {function((string|number|null), number): Promise<{data: Array, error: *}>} fetchPage - (afterKey, pageSize) => page.
 * @param {{pageSize?: number, maxPages?: number, key?: string}} [opts]
 * @returns {Promise<{data: (Array|null), error: *}>}
 */
window.fetchAllRowsByKeyset = async function(fetchPage, opts = {}) {
    const pageSize = opts.pageSize || 1000;
    const maxPages = opts.maxPages || 100;
    const key = opts.key || 'id';
    const byKey = new Map();
    let afterKey = null;
    try {
        for (let page = 0; page < maxPages; page++) {
            const res = await fetchPage(afterKey, pageSize);
            if (!res || res.error) return { data: null, error: (res && res.error) || new Error('Ledger page fetch failed') };
            const rows = Array.isArray(res.data) ? res.data : [];
            if (rows.length === 0) return { data: Array.from(byKey.values()), error: null };
            rows.forEach(row => {
                if (row && row[key] !== undefined && row[key] !== null) byKey.set(String(row[key]), row);
            });
            const lastRow = rows[rows.length - 1];
            const nextKey = lastRow ? lastRow[key] : null;
            if (nextKey === undefined || nextKey === null || nextKey === afterKey) {
                return { data: null, error: new Error('Ledger pager could not advance past key ' + String(afterKey)) };
            }
            afterKey = nextKey;
        }
        console.warn(`[Engine] Keyset pager stopped at the ${maxPages}-page safety cap (${byKey.size} rows loaded).`);
        return { data: Array.from(byKey.values()), error: null };
    } catch (e) {
        return { data: null, error: e };
    }
};

/**
 * Loads the full `sales_ledger` (keyset pages of 1000 on `id`), then sorts client-side by
 * sale_date DESC (NULL dates first, matching Postgres DESC), then id DESC.
 * @param {Object} [client] - Supabase client (defaults to the global supabaseClient).
 * @returns {Promise<{data: (Array|null), error: *}>}
 */
window.fetchAllSalesLedgerRows = async function(client) {
    const db = client || (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
    if (!db) return { data: null, error: new Error('Supabase client unavailable') };
    const res = await window.fetchAllRowsByKeyset((afterKey, pageSize) => {
        let q = db.from('sales_ledger').select('*');
        if (afterKey !== null) q = q.gt('id', afterKey);
        return q.order('id', { ascending: true }).limit(pageSize);
    }, { pageSize: 1000, maxPages: 100, key: 'id' });
    if (res.error || !res.data) return res;
    const keyOf = (v) => (v === null || v === undefined) ? '' : String(v);
    res.data.sort((a, b) => {
        const da = keyOf(a.sale_date);
        const dbDate = keyOf(b.sale_date);
        if (da !== dbDate) {
            if (da === '') return -1;
            if (dbDate === '') return 1;
            return da < dbDate ? 1 : -1;
        }
        const ia = keyOf(a.id);
        const ib = keyOf(b.id);
        if (ia === ib) return 0;
        return ia < ib ? 1 : -1;
    });
    return res;
};

// ==========================================
// ORDER HEADER (sales_orders): one row per order (PROFIT FORENSICZ Phase 3, plan
// docs/plans/feat-profit-forensicz-phase-3-pass1.md). Pure helpers plus one injected-client writer.
// These helpers never add a key to the rows runForensicAccounting returns. The read path (Batch 2) is the
// next block.
// ==========================================
(function () {
    const HEADER_TEXT_MAX = 64;
    const HEADER_MONEY_MAX_CENTS = 1000000000; // 10,000,000.00, the table's CHECK limit
    const HEADER_CHUNK = 200;
    const HEADER_COLUMNS = new Set(['order_id', 'sale_date', 'source', 'shipping_collected', 'tax_collected', 'order_total',
        'outstanding_balance', 'refunded_amount', 'refunded_tax', 'ship_province', 'ship_country', 'written_by', 'updated_at']);

    // Same key order as the engine's carrier row: NULL/'' last; digit-only strings by (length, lexicographic);
    // otherwise plain < / > (never localeCompare).
    const cmpHeaderKey = (a, b) => {
        const sa = (a === null || a === undefined) ? '' : String(a).trim();
        const sb = (b === null || b === undefined) ? '' : String(b).trim();
        if (sa === sb) return 0;
        if (sa === '') return 1;
        if (sb === '') return -1;
        if (/^\d+$/.test(sa) && /^\d+$/.test(sb) && sa.length !== sb.length) return sa.length - sb.length;
        return sa < sb ? -1 : 1;
    };
    const toCents = (dollars) => Math.round(window.quantizeEngineMoney(dollars) * 100);
    const firstText = (ordered, field) => {
        for (const r of ordered) {
            const v = r[field];
            if (v === null || v === undefined) continue;
            const s = String(v).trim();
            if (s !== '') return s;
        }
        return null;
    };

    /**
     * Derives one order's header from its sales_ledger lines with the engine's exact current rules
     * (runForensicAccounting's harvest loop): shipping, tax, refunded amount, outstanding balance and order
     * total are each the largest value across the lines, starting at 0 (negatives and non-numbers ignored;
     * parsed with parseFloat like the engine). Refunded tax is the largest finite value >= 0 (strict parse),
     * else null (unknown). Money is whole cents via window.quantizeEngineMoney. Text (order id, sale date,
     * source, ship-to province and country) comes from the first line with a non-empty value in
     * (line_item_id, id) order, so input order cannot change the result. Input rows are not changed.
     * @param {Array<Object>} rows - sales_ledger lines of ONE order.
     * @returns {?{orderId: string, shippingCents: number, taxCents: number, refundedAmountCents: number,
     *   refundedTaxCents: ?number, orderTotalCents: number, outstandingBalanceCents: number,
     *   saleDate: ?string, source: ?string, shipProvince: ?string, shipCountry: ?string}} Null for empty input.
     */
    window.deriveOrderHeaderFromRows = function (rows) {
        if (!Array.isArray(rows) || rows.length === 0) return null;
        const ordered = rows
            .map((r, i) => ({ r: r || {}, i }))
            .sort((a, b) => cmpHeaderKey(a.r.line_item_id, b.r.line_item_id) || cmpHeaderKey(a.r.id, b.r.id) || (a.i - b.i))
            .map(x => x.r);
        let ship = 0;
        let tax = 0;
        let refunded = 0;
        let outstanding = 0;
        let total = 0;
        let refundedTax = -1;
        ordered.forEach(r => {
            const s = parseFloat(r.shipping || 0);
            if (s > ship) ship = s;
            const tx = parseFloat(r.taxes || 0);
            if (tx > tax) tax = tx;
            const ref = parseFloat(r.refunded_amount) || 0;
            if (ref > refunded) refunded = ref;
            const ob = parseFloat(r['Outstanding Balance']) || 0;
            if (ob > outstanding) outstanding = ob;
            const t = parseFloat(r.total || 0);
            if (t > total) total = t;
            const rt = engineStrictNumber(r.refunded_tax);
            if (rt >= 0 && rt > refundedTax) refundedTax = rt;
        });
        return {
            orderId: firstText(ordered, 'order_id') || '',
            shippingCents: toCents(ship),
            taxCents: toCents(tax),
            refundedAmountCents: toCents(refunded),
            refundedTaxCents: refundedTax >= 0 ? toCents(refundedTax) : null,
            orderTotalCents: toCents(total),
            outstandingBalanceCents: toCents(outstanding),
            saleDate: firstText(ordered, 'sale_date'),
            source: firstText(ordered, 'Source'),
            shipProvince: firstText(ordered, 'shipping_province'),
            shipCountry: firstText(ordered, 'shipping_country')
        };
    };

    /**
     * Groups sales_ledger lines by order_id and builds one sales_orders insert object per order, using
     * only the table's columns: order_id, sale_date, source, shipping_collected, tax_collected, order_total,
     * outstanding_balance, refunded_amount, refunded_tax (left OUT when unknown), ship_province, ship_country,
     * written_by ('csv_import'), updated_at. Never an id or a hash column. Text is cut to 64 characters; a
     * sale date that is not YYYY-MM-DD becomes null. Lines with an empty order id, or one longer than 64
     * characters, are skipped, as is an order with a money value above 10,000,000 (the table would refuse
     * it; the lines stay the source for that order).
     * @param {Array<Object>} rows - sales_ledger lines (any number of orders).
     * @param {string} [nowIso] - updated_at value (defaults to the current time).
     * @returns {Array<Object>} One payload per order, in first-seen order.
     */
    window.buildSalesOrderHeaderPayloads = function (rows, nowIso) {
        if (!Array.isArray(rows) || rows.length === 0) return [];
        const updatedAt = (typeof nowIso === 'string' && nowIso !== '') ? nowIso : new Date().toISOString();
        const groups = new Map();
        rows.forEach(r => {
            if (!r || r.order_id === null || r.order_id === undefined) return;
            const key = String(r.order_id);
            if (key.trim() === '' || key.length > HEADER_TEXT_MAX) return;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(r);
        });
        const cap = (s) => (s === null ? null : s.slice(0, HEADER_TEXT_MAX));
        const out = [];
        groups.forEach((lines, orderId) => {
            const h = window.deriveOrderHeaderFromRows(lines);
            if (!h) return;
            const money = [h.shippingCents, h.taxCents, h.refundedAmountCents, h.orderTotalCents, h.outstandingBalanceCents];
            if (h.refundedTaxCents !== null) money.push(h.refundedTaxCents);
            if (money.some(c => !Number.isFinite(c) || c < 0 || c > HEADER_MONEY_MAX_CENTS)) return;
            const date = h.saleDate === null ? '' : h.saleDate.slice(0, 10);
            const payload = {
                order_id: orderId,
                sale_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
                source: cap(h.source),
                shipping_collected: h.shippingCents / 100,
                tax_collected: h.taxCents / 100,
                order_total: h.orderTotalCents / 100,
                outstanding_balance: h.outstandingBalanceCents / 100,
                refunded_amount: h.refundedAmountCents / 100,
                ship_province: cap(h.shipProvince),
                ship_country: cap(h.shipCountry),
                written_by: 'csv_import',
                updated_at: updatedAt
            };
            if (h.refundedTaxCents !== null) payload.refunded_tax = h.refundedTaxCents / 100;
            out.push(payload);
        });
        return out;
    };

    /**
     * Writes header payloads to sales_orders, insert-if-absent: one
     * `upsert(chunk, { onConflict: 'order_id', ignoreDuplicates: true })` per chunk of 200, so an existing
     * header (webhook or backfill) is never overwritten. Never deletes, never touches another table, never
     * throws. A payload key outside the table's columns refuses the whole batch before any write.
     * @param {Object} client - Supabase client (injected).
     * @param {Array<Object>} payloads - From window.buildSalesOrderHeaderPayloads.
     * @returns {Promise<{ok: boolean, written: number, error?: *}>} written = payloads sent in successful chunks.
     */
    window.commitSalesOrderHeaders = async function (client, payloads) {
        if (!Array.isArray(payloads) || payloads.length === 0) return { ok: true, written: 0 };
        const badKey = payloads.some(p => !p || typeof p !== 'object' || Object.keys(p).some(k => !HEADER_COLUMNS.has(k)));
        if (badKey) return { ok: false, written: 0, error: new Error('Order header payload has a field outside the sales_orders columns') };
        if (!client || typeof client.from !== 'function') return { ok: false, written: 0, error: new Error('Supabase client unavailable') };
        let written = 0;
        for (let i = 0; i < payloads.length; i += HEADER_CHUNK) {
            const chunk = payloads.slice(i, i + HEADER_CHUNK);
            let res;
            try {
                res = await client.from('sales_orders').upsert(chunk, { onConflict: 'order_id', ignoreDuplicates: true });
            } catch (e) {
                return { ok: false, written, error: e };
            }
            if (res && res.error) return { ok: false, written, error: res.error };
            written += chunk.length;
        }
        return { ok: true, written };
    };
})();

// ==========================================
// ORDER HEADER READ PATH (PROFIT FORENSICZ Phase 3 Batch 2, plan docs/plans/feat-profit-forensicz-phase-3-pass2.md)
// In-memory header store, soft-fail loader, session stale marks, best-effort removal after a local money
// edit, ledger diff and drift check. The live engine pass passes one order's usable header to
// runForensicAccounting(rows, { header }); every other caller stays on the ledger lines. Nothing here adds a
// key to an engine row, and header values are numbers only (never rendered).
// ==========================================
(function () {
    const HEADER_MONEY_MAX = 10000000; // the table's CHECK limit, in dollars
    const HEADER_ID_MAX = 64;
    const HEADER_DELETE_CHUNK = 200;
    const HEADER_SELECT = 'id, order_id, shipping_collected, tax_collected, refunded_amount, refunded_tax, written_by, updated_at';
    const HEADER_SELECT_COLUMNS = HEADER_SELECT.split(',').map(c => c.trim());
    const DRIFT_ID_CAP = 20;

    // Stale marks: every mark takes the next sequence number; a load clears only marks taken before it began.
    let staleSeq = 0;
    const staleMarks = new Map();
    let allStaleSeq = 0;
    let lastHeaderFingerprint = null;
    let lastDriftReport = null;

    window.salesOrderHeadersDB = new Map();
    window.salesOrderHeadersStatus = 'unloaded';

    const currentMap = () => (window.salesOrderHeadersDB instanceof Map ? window.salesOrderHeadersDB : new Map());
    const isOrderIdText = (id) => typeof id === 'string' && id.trim() !== '' && id.length <= HEADER_ID_MAX;
    const toCents = (dollars) => Math.round(window.quantizeEngineMoney(dollars) * 100);
    const inRange = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= HEADER_MONEY_MAX;
    const isMarkedStale = (orderId) => allStaleSeq > 0 || staleMarks.has(orderId);

    /**
     * True when `h` is a usable order header for runForensicAccounting: a plain object whose shipping, tax and
     * refunded are finite numbers from 0 to 10,000,000 and whose refundedTax is null (unknown) or such a
     * number. Strings, NaN, Infinity, negatives, a missing field, null, undefined and arrays are refused.
     * @param {*} h - Candidate header { shipping, tax, refunded, refundedTax } in dollars.
     * @returns {boolean}
     */
    window.isUsableSalesOrderHeader = function (h) {
        if (h === null || typeof h !== 'object' || Array.isArray(h)) return false;
        if (!inRange(h.shipping) || !inRange(h.tax) || !inRange(h.refunded)) return false;
        return h.refundedTax === null || inRange(h.refundedTax);
    };

    /**
     * Turns one sales_orders row into the normalized header, or null when anything is unusable (the row is
     * then dropped whole). Numeric strings are accepted (numeric columns may arrive as text); refunded tax
     * NULL or absent means unknown.
     * @param {*} row - Raw sales_orders row.
     * @returns {?{orderId: string, shipping: number, tax: number, refunded: number, refundedTax: ?number}}
     */
    const normalizeHeaderRow = (row) => {
        if (row === null || typeof row !== 'object' || Array.isArray(row)) return null;
        if (!isOrderIdText(row.order_id)) return null;
        const rawRefundedTax = row.refunded_tax;
        const header = {
            orderId: row.order_id,
            shipping: engineStrictNumber(row.shipping_collected),
            tax: engineStrictNumber(row.tax_collected),
            refunded: engineStrictNumber(row.refunded_amount),
            refundedTax: (rawRefundedTax === null || rawRefundedTax === undefined) ? null : engineStrictNumber(rawRefundedTax)
        };
        return window.isUsableSalesOrderHeader(header) ? Object.freeze(header) : null;
    };

    /**
     * Reads every sales_orders header with keyset pages of 1000 on order_id (stops only on an empty page, so a
     * server row cap cannot truncate the load). Selects only the eight read columns. Never throws.
     * @param {Object} [client] - Supabase client (defaults to the global supabaseClient).
     * @returns {Promise<{data: (Array|null), error: *}>} Any page error gives { data: null, error }.
     */
    window.fetchAllSalesOrderHeaders = async function (client) {
        try {
            const db = client || (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
            if (!db || typeof db.from !== 'function') return { data: null, error: new Error('Supabase client unavailable') };
            return await window.fetchAllRowsByKeyset((afterKey, pageSize) => {
                let q = db.from('sales_orders').select(HEADER_SELECT);
                if (afterKey !== null) q = q.gt('order_id', afterKey);
                return q.order('order_id', { ascending: true }).limit(pageSize);
            }, { pageSize: 1000, maxPages: 100, key: 'order_id' });
        } catch (e) {
            return { data: null, error: e };
        }
    };

    /**
     * Starts a header load: returns the current stale-mark sequence number. Call it BEFORE the fetch starts
     * and pass the token to applySalesOrderHeadersResult, so a line event that arrives during the fetch keeps
     * its stale mark.
     * @returns {number} Load token.
     */
    window.beginSalesOrderHeaderLoad = function () {
        return staleSeq;
    };

    /**
     * Stores the result of the soft-fail header query. Never throws. An error or a non-array result sets
     * status 'error' and CLEARS the map (a stale map is worse than none: the lines are used); zero usable rows
     * sets 'empty'; otherwise 'ok', with every unusable row dropped whole and counted. Clears only the stale
     * marks taken at or before `token`.
     * @param {{data:*, error:*}} result - Query result from fetchAllSalesOrderHeaders.
     * @param {number} token - From beginSalesOrderHeaderLoad (a non-number clears no stale mark).
     * @returns {{status: ('ok'|'empty'|'error'), count: number, dropped: number, changed: boolean}}
     *   changed = the loaded rows differ from the previous map (fingerprint of the read columns).
     */
    window.applySalesOrderHeadersResult = function (result, token) {
        const next = new Map();
        const kept = [];
        let status = 'error';
        let dropped = 0;
        try {
            if (result && typeof result === 'object' && !result.error && Array.isArray(result.data)) {
                result.data.forEach(row => {
                    const header = normalizeHeaderRow(row);
                    if (header === null) {
                        dropped += 1;
                        return;
                    }
                    next.set(header.orderId, header);
                    kept.push(Object.fromEntries(HEADER_SELECT_COLUMNS.map(c => [c, row[c] === undefined ? null : row[c]])));
                });
                status = next.size > 0 ? 'ok' : 'empty';
            }
        } catch (_e) {
            next.clear();
            kept.length = 0;
            status = 'error';
        }
        if (status === 'error') {
            next.clear();
            kept.length = 0;
            dropped = 0;
        }
        const emptyFingerprint = window.computeLedgerFingerprint([]);
        const fingerprint = window.computeLedgerFingerprint(kept);
        const changed = fingerprint !== (lastHeaderFingerprint === null ? emptyFingerprint : lastHeaderFingerprint);
        lastHeaderFingerprint = fingerprint;
        if (typeof token === 'number' && Number.isFinite(token)) {
            staleMarks.forEach((seq, orderId) => { if (seq <= token) staleMarks.delete(orderId); });
            if (allStaleSeq <= token) allStaleSeq = 0;
        }
        window.salesOrderHeadersDB = next;
        window.salesOrderHeadersStatus = status;
        return { status, count: next.size, dropped, changed };
    };

    /**
     * The usable header of one order, or null when headers are not loaded ('ok'), the order has none, it is
     * marked stale (or all headers are), or it is unusable.
     * @param {string} orderId
     * @returns {?{orderId: string, shipping: number, tax: number, refunded: number, refundedTax: ?number}}
     */
    window.getUsableSalesOrderHeader = function (orderId) {
        if (window.salesOrderHeadersStatus !== 'ok' || typeof orderId !== 'string') return null;
        if (isMarkedStale(orderId)) return null;
        const header = currentMap().get(orderId);
        return (header && window.isUsableSalesOrderHeader(header)) ? header : null;
    };

    /**
     * Marks one order's header stale for this session (in memory only): the lines are used for it until a
     * header load that began after this mark. Non-string or empty ids are ignored. Never throws.
     * @param {string} orderId
     */
    window.markSalesOrderHeaderStale = function (orderId) {
        if (typeof orderId !== 'string' || orderId === '') return;
        staleSeq += 1;
        staleMarks.set(orderId, staleSeq);
    };

    /**
     * Marks every header stale for this session (in memory only), for example when a line event cannot be
     * tied to an order. Never throws.
     */
    window.markAllSalesOrderHeadersStale = function () {
        staleSeq += 1;
        allStaleSeq = staleSeq;
    };

    /**
     * Keeps headers truthful after a local money edit: marks the orders stale at once, then best-effort removes
     * their sales_orders rows (`delete().in('order_id', chunk)`, chunks of 200) and drops them from the map on
     * success. Touches only sales_orders. Never throws; a failure returns ok:false and keeps the stale marks.
     * @param {Object} client - Supabase client (injected).
     * @param {Array<string>} orderIds
     * @returns {Promise<{ok: boolean, deleted: number, error?: *}>} deleted = ids sent in successful chunks.
     */
    window.invalidateSalesOrderHeaders = async function (client, orderIds) {
        const ids = Array.isArray(orderIds) ? [...new Set(orderIds.filter(isOrderIdText))] : [];
        ids.forEach(id => window.markSalesOrderHeaderStale(id));
        if (ids.length === 0) return { ok: true, deleted: 0 };
        if (!client || typeof client.from !== 'function') return { ok: false, deleted: 0, error: new Error('Supabase client unavailable') };
        let deleted = 0;
        for (let i = 0; i < ids.length; i += HEADER_DELETE_CHUNK) {
            const chunk = ids.slice(i, i + HEADER_DELETE_CHUNK);
            let res;
            try {
                res = await client.from('sales_orders').delete().in('order_id', chunk);
            } catch (e) {
                return { ok: false, deleted, error: e };
            }
            if (res && res.error) return { ok: false, deleted, error: res.error };
            const map = currentMap();
            chunk.forEach(id => map.delete(id));
            deleted += chunk.length;
        }
        return { ok: true, deleted };
    };

    /** Order-independent signature of one ledger row (every field, keys sorted). */
    const rowSignature = (row) => {
        if (row === null || typeof row !== 'object') return String(row);
        return Object.keys(row).sort().map(k => {
            let v;
            try { v = JSON.stringify(row[k]); } catch (_e) { v = String(row[k]); }
            return k + '=' + (v === undefined ? 'undefined' : v);
        }).join('\u0002');
    };
    const rowKey = (row) => {
        const id = (row && typeof row === 'object') ? row.id : undefined;
        return (id === null || id === undefined) ? '\u0000' + rowSignature(row) : 'id:' + String(id);
    };
    const orderIdOf = (row) => {
        const v = (row && typeof row === 'object') ? row.order_id : undefined;
        return (v === null || v === undefined) ? '' : String(v);
    };

    /**
     * Order ids of the lines added, removed or changed between two ledger snapshots (compared by id and a
     * per-row signature; a line that moves to another order flags both orders). Pure; input order does not
     * matter.
     * @param {Array<Object>} currentRows - The cached ledger.
     * @param {Array<Object>} fetchedRows - The new snapshot.
     * @returns {string[]} Sorted unique order ids (non-empty).
     */
    window.diffLedgerOrderIds = function (currentRows, fetchedRows) {
        const index = (rows) => {
            const m = new Map();
            (Array.isArray(rows) ? rows : []).forEach(r => m.set(rowKey(r), r));
            return m;
        };
        const before = index(currentRows);
        const after = index(fetchedRows);
        const out = new Set();
        before.forEach((row, key) => {
            const other = after.get(key);
            if (other === undefined) {
                out.add(orderIdOf(row));
            } else if (rowSignature(other) !== rowSignature(row)) {
                out.add(orderIdOf(row));
                out.add(orderIdOf(other));
            }
        });
        after.forEach((row, key) => { if (!before.has(key)) out.add(orderIdOf(row)); });
        out.delete('');
        return [...out].sort((a, b) => (a < b ? -1 : (a > b ? 1 : 0)));
    };

    /**
     * Compares each loaded, non-stale header with its order's line maxima (deriveOrderHeaderFromRows: the
     * header's own definition, never the engine output, so an all-IGNORE order does not flag) in whole cents
     * for shipping, tax, refunded amount and refunded tax. A NULL header refunded tax against known lines
     * counts as `fallsBack` (the engine keeps the lines' value), not drift. Stores the report for
     * getSalesOrderHeaderDrift; changes nothing else.
     * @param {Object<string, Array>|Map<string, Array>} orderGroups - Ledger lines grouped by order id.
     * @returns {{status: string, orders: number, withHeader: number, missing: number, stale: number,
     *   drift: number, fallsBack: number, driftOrderIds: string[], signature: string}}
     *   driftOrderIds holds the first 20 (sorted); signature changes whenever any count or listed id changes.
     */
    window.computeSalesOrderHeaderDrift = function (orderGroups) {
        const entries = orderGroups instanceof Map
            ? [...orderGroups.entries()]
            : ((orderGroups && typeof orderGroups === 'object') ? Object.entries(orderGroups) : []);
        const map = currentMap();
        const status = typeof window.salesOrderHeadersStatus === 'string' ? window.salesOrderHeadersStatus : 'unloaded';
        let orders = 0;
        let withHeader = 0;
        let missing = 0;
        let stale = 0;
        let fallsBack = 0;
        const driftIds = [];
        entries.forEach(([orderId, lines]) => {
            orders += 1;
            const header = map.get(String(orderId));
            if (!header) {
                missing += 1;
                return;
            }
            withHeader += 1;
            if (isMarkedStale(String(orderId))) {
                stale += 1;
                return;
            }
            const derived = window.deriveOrderHeaderFromRows(lines);
            if (!derived) return;
            let differs = toCents(header.shipping) !== derived.shippingCents
                || toCents(header.tax) !== derived.taxCents
                || toCents(header.refunded) !== derived.refundedAmountCents;
            if (header.refundedTax === null) {
                if (derived.refundedTaxCents !== null) fallsBack += 1;
            } else if (derived.refundedTaxCents === null || toCents(header.refundedTax) !== derived.refundedTaxCents) {
                differs = true;
            }
            if (differs) driftIds.push(String(orderId));
        });
        driftIds.sort((a, b) => (a < b ? -1 : (a > b ? 1 : 0)));
        const driftOrderIds = driftIds.slice(0, DRIFT_ID_CAP);
        const signature = [status, orders, withHeader, missing, stale, driftIds.length, fallsBack, driftOrderIds.join('\u0001')].join('|');
        lastDriftReport = { status, orders, withHeader, missing, stale, drift: driftIds.length, fallsBack, driftOrderIds, signature };
        return { ...lastDriftReport, driftOrderIds: [...driftOrderIds] };
    };

    /**
     * The last drift report from computeSalesOrderHeaderDrift (a copy), or an all-zero report before the first.
     * @returns {{status: string, orders: number, withHeader: number, missing: number, stale: number,
     *   drift: number, fallsBack: number, driftOrderIds: string[], signature: string}}
     */
    window.getSalesOrderHeaderDrift = function () {
        if (lastDriftReport === null) {
            const status = typeof window.salesOrderHeadersStatus === 'string' ? window.salesOrderHeadersStatus : 'unloaded';
            return { status, orders: 0, withHeader: 0, missing: 0, stale: 0, drift: 0, fallsBack: 0, driftOrderIds: [], signature: '' };
        }
        return { ...lastDriftReport, driftOrderIds: [...lastDriftReport.driftOrderIds] };
    };
})();

// ==========================================
// ORDER SHIP-TO STATE STORE (PROFIT FORENSICZ Phase 3 Batch 3, plan docs/plans/feat-profit-forensicz-phase-3-pass3.md)
// The 2-letter ship-to state the database derives into sales_orders.ship_state. It has its own store, status
// and version, filled only by a separate state-only read (order_id, ship_state), so a missing column, a failed
// read or a bad value can only make the state views say "not loaded": it shares nothing with the money header
// store above and never adds a key to an engine row. Values are validated codes (^[A-Z]{2}$) or null.
// ==========================================
(function () {
    const SHIP_STATE_ID_MAX = 64;
    const SHIP_STATE_CODE = /^[A-Z]{2}$/;
    const SHIP_STATE_SELECT = 'order_id, ship_state';
    const SHIP_STATE_FRESH_MS = 10 * 60 * 1000; // a good read older than this is read again
    const SHIP_STATE_THROTTLE_MS = 20 * 1000; // while 'ok', at most one read started per window

    let shipStates = new Map();
    let shipStateVersion = 0;
    let lastGoodReadAt = null;
    let lastReadStartedAt = null;
    let inFlightRead = null;
    let generation = 0; // bumped by the test seam so a read started before a reset never lands after it

    window.salesOrderShipStateStatus = 'unloaded';

    const isShipStateOrderId = (id) => typeof id === 'string' && id.trim() !== '' && id.length <= SHIP_STATE_ID_MAX;
    const toShipStateCode = (v) => (typeof v === 'string' && SHIP_STATE_CODE.test(v) ? v : null);
    const sameShipStates = (a, b) => {
        if (a.size !== b.size) return false;
        for (const [k, v] of b) {
            if (!a.has(k) || a.get(k) !== v) return false;
        }
        return true;
    };

    /**
     * Version of the state store: goes up whenever the map content or the status changes (unloaded to ok,
     * unloaded to error, error to ok, a content change); an identical reload leaves it alone.
     * @returns {number}
     */
    window.getSalesOrderShipStateVersion = function () {
        return shipStateVersion;
    };

    /**
     * Stores the result of the state-only read. Never throws. A good result (an array of rows) replaces the map
     * and sets 'ok': rows with an order id that is not non-empty text of at most 64 characters are skipped; a
     * ship_state that is not exactly two capital letters is stored as null. An error, a non-array or an
     * unreadable result sets 'error' only when the store was 'unloaded'; a good map and status are kept.
     * @param {{data: *, error: *}} result - Query result with rows { order_id, ship_state }.
     * @returns {{status: ('unloaded'|'ok'|'error'), count: number, changed: boolean}}
     *   count = entries in the store; changed = the version moved.
     */
    window.applySalesOrderShipStatesResult = function (result) {
        let next = null;
        try {
            if (result && typeof result === 'object' && !result.error && Array.isArray(result.data)) {
                const built = new Map();
                result.data.forEach(row => {
                    if (row === null || typeof row !== 'object' || Array.isArray(row)) return;
                    const orderId = row.order_id;
                    if (!isShipStateOrderId(orderId)) return;
                    built.set(orderId, toShipStateCode(row.ship_state));
                });
                next = built;
            }
        } catch (_e) {
            next = null;
        }
        const prevStatus = window.salesOrderShipStateStatus;
        let changed = false;
        if (next !== null) {
            changed = prevStatus !== 'ok' || !sameShipStates(shipStates, next);
            shipStates = next;
            window.salesOrderShipStateStatus = 'ok';
            lastGoodReadAt = Date.now();
        } else if (prevStatus === 'unloaded') {
            window.salesOrderShipStateStatus = 'error';
            changed = true;
        }
        if (changed) shipStateVersion += 1;
        return { status: window.salesOrderShipStateStatus, count: shipStates.size, changed };
    };

    /**
     * The stored 2-letter ship-to state of one order, or null when the store is not 'ok', the id is not text,
     * the order has no entry, or its entry is empty.
     * @param {string} orderId
     * @returns {?string}
     */
    window.getSalesOrderShipState = function (orderId) {
        if (window.salesOrderShipStateStatus !== 'ok' || typeof orderId !== 'string') return null;
        const code = shipStates.get(orderId);
        return typeof code === 'string' ? code : null;
    };

    /** One keyset read of (order_id, ship_state), applied unless the store was reset meanwhile. Never throws. */
    const readShipStates = async (db, readGeneration) => {
        let res;
        try {
            res = await window.fetchAllRowsByKeyset((afterKey, pageSize) => {
                let q = db.from('sales_orders').select(SHIP_STATE_SELECT);
                if (afterKey !== null) q = q.gt('order_id', afterKey);
                return q.order('order_id', { ascending: true }).limit(pageSize);
            }, { pageSize: 1000, maxPages: 100, key: 'order_id' });
        } catch (e) {
            res = { data: null, error: e };
        }
        if (readGeneration !== generation) return { ok: false, changed: false, error: new Error('State store was reset') };
        const good = !!res && !res.error && Array.isArray(res.data);
        const applied = window.applySalesOrderShipStatesResult(good ? res : { data: null, error: (res && res.error) || new Error('State read failed') });
        return good ? { ok: true, changed: applied.changed } : { ok: false, changed: applied.changed, error: res && res.error };
    };

    /**
     * A copy of a good read's result with `missing` = how many of the caller's valid ids (each counted once)
     * still have no entry in the store. Any other result is returned as it is. A copy, so callers sharing one
     * in-flight read each get their own count.
     */
    const withMissingCount = (res, ids) => {
        if (!res || res.ok !== true || res.skipped) return res;
        let missing = 0;
        new Set(ids).forEach(id => { if (!shipStates.has(id)) missing += 1; });
        return Object.assign({}, res, { missing });
    };

    /**
     * State-only read of sales_orders (order_id, ship_state; keyset pages of 1000 on order_id). Never throws,
     * reads no other table and touches nothing but this store. Decision order: a read already in flight is
     * shared; store 'ok' + every valid id (non-empty text, at most 64 characters) has an entry + last good
     * read under 10 minutes old resolves { ok: true, skipped: 'covered' }; store 'ok' + a read started under
     * 20 seconds ago resolves { ok: true, skipped: 'throttled', retryAfterMs } (a store that is not 'ok' is
     * never throttled); no usable client resolves { ok: false, skipped: 'no-client' } and changes nothing;
     * otherwise it reads and applies through applySalesOrderShipStatesResult. A good read (its own or a shared
     * one) resolves { ok: true, changed, missing }: missing = how many of this caller's valid ids (each counted
     * once) still have no entry, for example an order whose sales_orders row was not committed yet when the read
     * ran. Skipped and failed results carry no missing count.
     * @param {Object} [client] - Supabase client (defaults to the global supabaseClient).
     * @param {Array<string>} [orderIds] - Order ids the caller needs a state entry for.
     * @returns {Promise<{ok: boolean, changed?: boolean, missing?: number,
     *   skipped?: ('covered'|'throttled'|'no-client'), retryAfterMs?: number, error?: *}>}
     */
    window.refreshSalesOrderShipStates = async function (client, orderIds) {
        try {
            const ids = Array.isArray(orderIds) ? orderIds.filter(isShipStateOrderId) : [];
            if (inFlightRead) return withMissingCount(await inFlightRead, ids);
            const now = Date.now();
            if (window.salesOrderShipStateStatus === 'ok') {
                const fresh = lastGoodReadAt !== null && now - lastGoodReadAt < SHIP_STATE_FRESH_MS;
                if (fresh && ids.every(id => shipStates.has(id))) return { ok: true, skipped: 'covered' };
                if (lastReadStartedAt !== null && now - lastReadStartedAt < SHIP_STATE_THROTTLE_MS) {
                    return { ok: true, skipped: 'throttled', retryAfterMs: SHIP_STATE_THROTTLE_MS - (now - lastReadStartedAt) };
                }
            }
            const db = client || (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
            if (!db || typeof db.from !== 'function') return { ok: false, skipped: 'no-client' };
            lastReadStartedAt = now;
            const read = readShipStates(db, generation);
            inFlightRead = read;
            try {
                return withMissingCount(await read, ids);
            } finally {
                if (inFlightRead === read) inFlightRead = null;
            }
        } catch (e) {
            return { ok: false, error: e };
        }
    };

    /**
     * TEST-ONLY seam (never called by production code): status back to 'unloaded', map cleared, throttle
     * clock, freshness clock and in-flight read cleared, version bumped.
     */
    window.__resetSalesOrderShipStatesForTest = function () {
        shipStates = new Map();
        lastGoodReadAt = null;
        lastReadStartedAt = null;
        inFlightRead = null;
        generation += 1;
        window.salesOrderShipStateStatus = 'unloaded';
        shipStateVersion += 1;
    };
})();

// ==========================================
// SALES LEDGER CATCH-UP REFRESH (sales-only, no repaint)
// ==========================================
// Used by system-realtime-sync.js after a reconnect / wake / online / login / ORDERZ open, because Realtime
// never replays events missed while the channel was down. Cheap: one keyset pass over sales_ledger only
// (loadData fetches 9 tables). Never touches the DOM; the realtime module owns the repaint list.
// Plan: docs/plans/fix-orderz-missing-latest-orders-1.md (S2).

/** Realtime events that arrive while a refresh fetch is in flight are recorded here (keyed by id). */
window.neoLedgerRefresh = window.neoLedgerRefresh || { inFlight: false, touched: new Map() };

/**
 * Order-independent djb2 fingerprint of ledger rows: id + every field (keys sorted), rows sorted by id.
 * @param {Array<Object>} rows
 * @returns {string}
 */
window.computeLedgerFingerprint = function(rows) {
    const list = Array.isArray(rows) ? rows.slice() : [];
    const idOf = (r) => (r && r.id !== undefined && r.id !== null) ? String(r.id) : '';
    list.sort((a, b) => {
        const ia = idOf(a);
        const ib = idOf(b);
        if (ia === ib) return 0;
        return ia < ib ? -1 : 1;
    });
    let h = 5381;
    const feed = (s) => {
        for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    };
    list.forEach(row => {
        feed(idOf(row));
        feed('\u0001');
        if (row && typeof row === 'object') {
            Object.keys(row).sort().forEach(k => {
                let v;
                try { v = JSON.stringify(row[k]); } catch (_e) { v = String(row[k]); }
                feed(k);
                feed('=');
                feed(v === undefined ? 'undefined' : v);
                feed('\u0002');
            });
        }
        feed('\u0003');
    });
    return (h >>> 0).toString(16) + ':' + list.length;
};

/**
 * Pure decision: may the fetched rows replace the in-memory ledger, and did anything change?
 * Refuses an EMPTY fetch when the cache is not empty: an anon / expired token makes RLS return zero rows
 * with no error, and replacing would blank ORDERZ to "No sales synced yet.".
 * @param {Array<Object>} currentRows
 * @param {Array<Object>} fetchedRows
 * @param {string|null} lastFingerprint - fingerprint of the last server snapshot applied.
 * @returns {{ok: boolean, reason: string, changed: boolean, added: number, removed: number, fingerprint: (string|null)}}
 */
window.planLedgerReplace = function(currentRows, fetchedRows, lastFingerprint) {
    const current = Array.isArray(currentRows) ? currentRows : [];
    const fetched = Array.isArray(fetchedRows) ? fetchedRows : [];
    if (fetched.length === 0 && current.length > 0) {
        return { ok: false, reason: 'empty-fetch', changed: false, added: 0, removed: 0, fingerprint: null };
    }
    const idOf = (r) => String(r && r.id);
    const currentIds = new Set(current.map(idOf));
    const fetchedIds = new Set(fetched.map(idOf));
    let added = 0;
    fetchedIds.forEach(id => { if (!currentIds.has(id)) added += 1; });
    let removed = 0;
    currentIds.forEach(id => { if (!fetchedIds.has(id)) removed += 1; });
    const fingerprint = window.computeLedgerFingerprint(fetched);
    const changed = added > 0 || removed > 0 || fingerprint !== lastFingerprint;
    return { ok: true, reason: changed ? 'changed' : 'unchanged', changed, added, removed, fingerprint };
};

/** Same rule as loadData's mapUUID(saleR.data, 'recipe_item_uuid', 'internal_recipe_name', 'RECIPE:::'). */
function rehydrateLedgerRecipeName(row) {
    if (!row || !row.recipe_item_uuid || !window.uuidToNameMap) return;
    const mappedName = window.uuidToNameMap[row.recipe_item_uuid];
    if (!mappedName) return;
    row.internal_recipe_name = mappedName.startsWith('RECIPE:::') ? mappedName.replace('RECIPE:::', '') : mappedName;
}

function getLiveSalesDB() {
    if (typeof salesDB !== 'undefined' && Array.isArray(salesDB)) return salesDB;
    return Array.isArray(window.salesDB) ? window.salesDB : null;
}

let ledgerRefreshPromise = null;

/**
 * Re-reads sales_ledger and replaces the in-memory `salesDB` IN PLACE (same array reference) when it changed.
 * Coalesces concurrent calls into one in-flight promise. Never rejects.
 * The order headers (sales_orders) are re-read in parallel (soft-fail) and applied on both ok paths that
 * compare the ledger (changed and unchanged); orders whose lines changed are marked stale for this session.
 * A skipped, superseded, failed or refused ledger refresh does no header work.
 * @param {{reason?: string}} [opts]
 * @returns {Promise<Object>} {skipped} | {ok:false, error, refused?} | {ok:true, changed:false} | {ok:true, changed:true, added, removed};
 *   the ok results also carry `headersChanged: true` when the header map changed (the key is absent otherwise).
 */
window.refreshSalesLedger = function(opts = {}) {
    if (ledgerRefreshPromise) return ledgerRefreshPromise;
    const tracker = window.neoLedgerRefresh;
    ledgerRefreshPromise = (async () => {
        if (!window.neoLedgerLoadedAt) return { skipped: 'not-loaded' };
        const current = getLiveSalesDB();
        if (!current) return { skipped: 'not-loaded' };
        tracker.inFlight = true;
        tracker.touched = new Map();
        try {
            // Order headers are read in parallel with the ledger (soft-fail: a header failure never fails the
            // refresh, it only means the ledger lines are used). The token is taken before either fetch starts.
            const hdrToken = window.beginSalesOrderHeaderLoad();
            const client = typeof supabaseClient !== 'undefined' ? supabaseClient : undefined;
            const [res, hdrRes] = await Promise.all([
                (async () => {
                    try {
                        return await window.fetchAllSalesLedgerRows(client);
                    } catch (e) {
                        return { data: null, error: e };
                    }
                })(),
                (async () => {
                    try {
                        return await window.fetchAllSalesOrderHeaders(client);
                    } catch (e) {
                        return { data: null, error: e };
                    }
                })()
            ]);
            /** Applies the header result; adds headersChanged: true to the result only when the header map changed. */
            const withHeaders = (out) => {
                const hdr = window.applySalesOrderHeadersResult(hdrRes, hdrToken);
                if (hdr.status === 'error' && hdr.changed) console.warn('[Engine] Order header table unavailable during the ledger refresh, ledger lines in use.');
                if (hdr.changed) out.headersChanged = true;
                return out;
            };
            if (!res || res.error || !Array.isArray(res.data)) {
                return { ok: false, error: (res && res.error) || new Error('Sales ledger refresh returned no data') };
            }
            // loadData reassigned salesDB while we were fetching: it already holds a newer snapshot (and newer headers).
            if (getLiveSalesDB() !== current) return { ok: true, changed: false, skipped: 'superseded' };

            const rows = res.data;
            rows.forEach(rehydrateLedgerRecipeName);
            const plan = window.planLedgerReplace(current, rows, window.neoLedgerFingerprint || null);
            if (!plan.ok) {
                console.warn(`[Engine] Sales ledger refresh refused (${plan.reason}); keeping ${current.length} cached rows.`);
                return { ok: false, refused: plan.reason, error: new Error('Sales ledger refresh refused: ' + plan.reason) };
            }
            if (!plan.changed) {
                if (opts && opts.reason) console.log(`[Engine] Sales ledger refresh (${opts.reason}): no change.`);
                return withHeaders({ ok: true, changed: false, added: 0, removed: 0 });
            }

            // Orders whose lines were added, removed or changed, computed BEFORE the in-place replace; their
            // headers are marked stale after the header apply, so the lines are used for them until the next load.
            const changedOrderIds = window.diffLedgerOrderIds(current, rows);

            // Replace in place so every holder of the array reference stays valid.
            current.length = 0;
            for (let i = 0; i < rows.length; i++) current.push(rows[i]);

            // Re-apply realtime events that landed during the fetch (a mid-fetch webhook row must not be lost).
            tracker.touched.forEach((entry, id) => {
                const idx = current.findIndex(r => String(r.id) === id);
                if (entry.eventType === 'DELETE') {
                    if (idx !== -1) current.splice(idx, 1);
                    return;
                }
                const rec = entry.record;
                if (!rec) return;
                rehydrateLedgerRecipeName(rec);
                if (idx !== -1) current[idx] = rec;
                else current.push(rec);
            });

            window.neoLedgerLoadedAt = Date.now();
            window.neoLedgerFingerprint = plan.fingerprint;
            const out = withHeaders({ ok: true, changed: true, added: plan.added, removed: plan.removed });
            changedOrderIds.forEach(id => window.markSalesOrderHeaderStale(id));
            return out;
        } finally {
            tracker.inFlight = false;
            tracker.touched = new Map();
        }
    })();
    const done = () => { ledgerRefreshPromise = null; };
    ledgerRefreshPromise.then(done, done);
    return ledgerRefreshPromise;
};

// ==========================================
// SHOPIFY BILLING CSV (label postage) - pure helpers
// ==========================================
// Used by window.change_handleShopifyBillingUpload (system-tools-module.js), which cannot be
// loaded by Jest; these live here so tests/billing-import.test.js exercises the real code.
// All money is integer cents, parsed from the STRING form of the amount (never parseFloat * 100).
// Dollars appear only at the boundary, through window.quantizeEngineMoney.
// Plan: docs/plans/feat-label-cost-source-1.md (sections 2.3 and 4, Batch 1).

/** Largest single label charge accepted from a Billing CSV row ($500.00); anything above is a typo. */
window.BILLING_LABEL_MAX_CENTS = 50000;

/**
 * Strict dollar-amount parser. Accepts `9.11`, `$9.11`, `9.11 USD`, `1,234.56` (and the numeric
 * cells SheetJS produces for them). Rejects empty, non-numeric, zero, negative, parentheses-negative,
 * more than 2 decimals and anything above the cap, each with a reason string (owner Q-9).
 * @param {string|number} raw - Cell value.
 * @param {{maxCents?: number}} [opts]
 * @returns {{ok: boolean, cents: number, reason: string}}
 */
window.parseBillingAmountCents = function(raw, opts = {}) {
    const maxCents = opts.maxCents || window.BILLING_LABEL_MAX_CENTS;
    const fail = (reason) => ({ ok: false, cents: 0, reason });
    if (raw === null || raw === undefined) return fail('empty amount');
    if (typeof raw === 'number' && !isFinite(raw)) return fail('amount is not a number');
    let s = String(raw).trim();
    if (s === '') return fail('empty amount');
    if (/^\(.*\)$/.test(s)) return fail('negative amount (parentheses); credits are reported, never stored');
    if (/^-/.test(s) || /^\$\s*-/.test(s)) return fail('negative amount; credits are reported, never stored');
    s = s.replace(/^\$\s*/, '').replace(/\s*usd$/i, '');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    if (/^\d+\.\d{3,}$/.test(s)) return fail('more than 2 decimals');
    const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) return fail('amount is not a number');
    const cents = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
    if (cents === 0) return fail('zero amount');
    if (cents > maxCents) return fail(`amount above the $${(maxCents / 100).toFixed(2)} cap`);
    return { ok: true, cents, reason: '' };
};

/**
 * Finds the three Billing CSV columns the importer needs. Matching is trimmed and case-insensitive,
 * so both known spellings ("Charge category" / "Charge Category") work. A missing column produces
 * a specific error listing the headers that WERE found (fail closed on a renamed export).
 * @param {Array<Object>} rows - SheetJS sheet_to_json output.
 * @returns {{ok: boolean, categoryKey: string, orderKey: string, amountKey: string, headersFound: string[], missing: string[], error: string}}
 */
window.detectBillingCsvHeaders = function(rows) {
    const found = [];
    const seen = new Set();
    (Array.isArray(rows) ? rows : []).forEach(row => {
        if (!row || typeof row !== 'object') return;
        Object.keys(row).forEach(k => { if (!seen.has(k)) { seen.add(k); found.push(k); } });
    });
    const pick = (name) => found.find(k => String(k).trim().toLowerCase() === name) || '';
    const categoryKey = pick('charge category');
    const orderKey = pick('order');
    const amountKey = pick('amount');
    const missing = [];
    if (!categoryKey) missing.push('Charge category');
    if (!orderKey) missing.push('Order');
    if (!amountKey) missing.push('Amount');
    const error = missing.length
        ? `Billing CSV is missing required column(s): ${missing.join(', ')}. Headers found: ${found.length ? found.join(', ') : '(none)'}`
        : '';
    return { ok: missing.length === 0, categoryKey, orderKey, amountKey, headersFound: found, missing, error };
};

/**
 * Normalizes Billing CSV rows into label charges. A row is a label charge when its category
 * contains "shipping" or "label", or is exactly "return". The order tag is trimmed, reduced to its
 * base ("#1055-F1" -> "#1055") and must then match /^#\d+$/ before it can reach a query.
 * @param {Array<Object>} rows - SheetJS sheet_to_json output.
 * @param {{categoryKey: string, orderKey: string, amountKey: string}} headers - from detectBillingCsvHeaders.
 * @returns {{charges: Array<{rowNum: number, orderId: string, cents: number}>, rejected: Array<{rowNum: number, order: string, reason: string}>, skippedNoOrder: Array<{rowNum: number}>, ignoredNonLabel: number}}
 */
window.normalizeBillingCharges = function(rows, headers) {
    const out = { charges: [], rejected: [], skippedNoOrder: [], ignoredNonLabel: 0 };
    (Array.isArray(rows) ? rows : []).forEach((row, i) => {
        const rowNum = i + 2; // spreadsheet row number (row 1 is the header)
        const cell = (k) => (row && k && row[k] !== undefined && row[k] !== null) ? row[k] : '';
        const cType = String(cell(headers.categoryKey)).toLowerCase().trim();
        const isLabelCharge = cType.includes('shipping') || cType.includes('label') || cType === 'return';
        if (!isLabelCharge) { out.ignoredNonLabel++; return; }
        const orderTag = String(cell(headers.orderKey)).trim();
        if (!orderTag.startsWith('#')) { out.skippedNoOrder.push({ rowNum }); return; }
        const orderId = orderTag.split('-')[0].trim();
        if (!/^#\d+$/.test(orderId)) {
            out.rejected.push({ rowNum, order: orderTag.slice(0, 40), reason: 'order tag is not #<digits>' });
            return;
        }
        const amt = window.parseBillingAmountCents(cell(headers.amountKey));
        if (!amt.ok) { out.rejected.push({ rowNum, order: orderId, reason: amt.reason }); return; }
        out.charges.push({ rowNum, orderId, cents: amt.cents });
    });
    return out;
};

/**
 * Builds the importer's update plan. Per order, label charges are sorted (largest first, then CSV
 * row) and handed one per ledger row in `id` order; extra labels are pooled into the FIRST row and
 * rows left without a label are set to 0 so a stale value cannot double count (plan F-A). Both
 * sorts make the plan identical for any CSV or ledger row order, so a re-import is a no-op.
 * Postage source (Batch 2, plan feat-label-cost-source-2.md section 3.7):
 * - A row that receives a cost > 0 gets `billing_csv`; `sourceStampIds` lists exactly those ids.
 * - A zeroed sibling whose old source is `label_tag` or `billing_csv` is cleared to null (the cost
 *   went, so its source goes too: plan F-B); any other old source (null, `not_required`) is kept.
 * - An order holding a cost > 0 whose source is `manual`, `etsy_statement` or any unrecognised value
 *   is skipped WHOLE (never partially) and reported in `protectedSkipped` (owner Q-B2-2); it is not
 *   counted in `matchedOrders` / `totalCents`. Legacy null, `label_tag`, `billing_csv` and
 *   `not_required` orders are overwritten (the CSV is the authority); `notRequiredOverridden`
 *   counts the "no label needed" rows that now receive a cost.
 * - `unchangedCount` counts a row only when both its cost and its source are unchanged.
 * @param {{charges: Array, rejected?: Array, skippedNoOrder?: Array}} normalized - from normalizeBillingCharges.
 * @param {Array<{id: string, order_id: string, actual_shipping_cost: (number|null), postage_source: (string|null)}>} ledgerRows
 * @returns {{updates: Array<{id: string, order_id: string, actual_shipping_cost: number, old_shipping_cost: number, postage_source: (string|null), old_postage_source: (string|null)}>, rejected: Array, skippedNoOrder: Array, unmatchedInLedger: Array<{orderId: string, cents: number, labels: number}>, protectedSkipped: Array<{orderId: string, cents: number, source: string}>, sourceStampIds: string[], notRequiredOverridden: number, matchedOrders: number, totalCents: number, unchangedCount: number}}
 */
window.buildBillingImportPlan = function(normalized, ledgerRows) {
    const q2 = window.quantizeEngineMoney;
    const charges = (normalized && Array.isArray(normalized.charges)) ? normalized.charges : [];
    const costQueue = new Map(); // Map, not {}: order ids are data
    charges.forEach(c => {
        if (!costQueue.has(c.orderId)) costQueue.set(c.orderId, []);
        costQueue.get(c.orderId).push(c);
    });
    costQueue.forEach(list => list.sort((a, b) => (b.cents - a.cents) || (a.rowNum - b.rowNum)));

    const rowsByOrder = new Map();
    (Array.isArray(ledgerRows) ? ledgerRows : []).forEach(lr => {
        if (!lr || !costQueue.has(lr.order_id)) return;
        if (!rowsByOrder.has(lr.order_id)) rowsByOrder.set(lr.order_id, []);
        rowsByOrder.get(lr.order_id).push(lr);
    });

    const updates = [];
    const sourceStampIds = [];
    const unmatchedInLedger = [];
    const protectedSkipped = [];
    let notRequiredOverridden = 0;
    let totalCents = 0;
    let unchangedCount = 0;
    const OVERWRITABLE_SOURCES = ['label_tag', 'billing_csv', 'not_required']; // plus null (legacy)
    const oldSourceOf = (lr) => (lr.postage_source === undefined || lr.postage_source === null) ? null : lr.postage_source;
    const isProtected = (lr) => {
        const src = oldSourceOf(lr);
        return src !== null && !OVERWRITABLE_SOURCES.includes(src) &&
            Math.round(q2(lr.actual_shipping_cost) * 100) > 0;
    };
    const orderIds = Array.from(costQueue.keys()).sort((a, b) => (a.length - b.length) || (a < b ? -1 : (a > b ? 1 : 0)));
    orderIds.forEach(orderId => {
        const queue = costQueue.get(orderId);
        const rows = (rowsByOrder.get(orderId) || []).slice().sort((a, b) => {
            const ia = String(a.id); const ib = String(b.id);
            return ia < ib ? -1 : (ia > ib ? 1 : 0);
        });
        const orderCents = queue.reduce((s, c) => s + c.cents, 0);
        if (rows.length === 0) {
            unmatchedInLedger.push({ orderId, cents: orderCents, labels: queue.length });
            return;
        }
        // Whole-order skip: a hand-entered or statement postage is never overwritten or split.
        const guard = rows.find(isProtected);
        if (guard) {
            protectedSkipped.push({ orderId, cents: orderCents, source: String(oldSourceOf(guard)) });
            return;
        }
        const rowCents = rows.map((_r, i) => (i < queue.length ? queue[i].cents : 0));
        for (let k = rows.length; k < queue.length; k++) rowCents[0] += queue[k].cents; // pool extras into the first row
        rows.forEach((lr, i) => {
            const oldCost = q2(lr.actual_shipping_cost);
            const newCost = q2(rowCents[i] / 100);
            const oldSource = oldSourceOf(lr);
            let newSource = oldSource;
            if (rowCents[i] > 0) {
                newSource = 'billing_csv';
                sourceStampIds.push(lr.id);
                if (oldSource === 'not_required') notRequiredOverridden++;
            } else if (oldSource === 'label_tag' || oldSource === 'billing_csv') {
                newSource = null;
            }
            if (newCost === oldCost && newSource === oldSource) unchangedCount++;
            updates.push({
                id: lr.id,
                order_id: lr.order_id,
                actual_shipping_cost: newCost,
                old_shipping_cost: oldCost,
                postage_source: newSource,
                old_postage_source: oldSource
            });
        });
        totalCents += orderCents;
    });
    return {
        updates,
        rejected: (normalized && normalized.rejected) || [],
        skippedNoOrder: (normalized && normalized.skippedNoOrder) || [],
        unmatchedInLedger,
        protectedSkipped,
        sourceStampIds,
        notRequiredOverridden,
        matchedOrders: orderIds.length - unmatchedInLedger.length - protectedSkipped.length,
        totalCents,
        unchangedCount
    };
};

/**
 * Loads the ledger rows the importer may touch: order ids are de-duplicated, re-validated against
 * /^#\d+$/, sent in chunks (default 100 per request, no URL-length risk) and every chunk is keyset
 * paged on `id` (no 1,000-row cap). Any page error returns `{ data: null, error }`, never a partial set.
 * Selects postage_source too (migration 20261224010000 is applied) so the plan can protect
 * hand-entered / statement postage and record the old source in the rollback CSV.
 * @param {Object} client - Supabase client.
 * @param {string[]} orderIds
 * @param {{chunkSize?: number, pageSize?: number}} [opts]
 * @returns {Promise<{data: (Array|null), error: *}>}
 */
window.fetchBillingLedgerRows = async function(client, orderIds, opts = {}) {
    if (!client) return { data: null, error: new Error('Supabase client unavailable') };
    const chunkSize = opts.chunkSize || 100;
    const pageSize = opts.pageSize || 1000;
    const ids = Array.from(new Set((Array.isArray(orderIds) ? orderIds : []).filter(id => typeof id === 'string' && /^#\d+$/.test(id))));
    const all = [];
    for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize);
        const res = await window.fetchAllRowsByKeyset((afterKey, size) => {
            let q = client.from('sales_ledger').select('id, order_id, actual_shipping_cost, postage_source').in('order_id', chunk);
            if (afterKey !== null) q = q.gt('id', afterKey);
            return q.order('id', { ascending: true }).limit(size);
        }, { pageSize, maxPages: 1000, key: 'id' });
        if (res.error || !res.data) return { data: null, error: res.error || new Error('Ledger lookup failed') };
        res.data.forEach(r => all.push(r));
    }
    return { data: all, error: null };
};

/**
 * Rollback CSV for a Billing import (downloaded before the first write): id, order_id, old and new
 * cost, then old and new postage source (appended, so the first four column positions never move;
 * an empty source cell means NULL). Text cells starting with = + - @ (or full-width), tab or CR get
 * a leading quote; no hash columns.
 * @param {Array<{id: string, order_id: string, actual_shipping_cost: number, old_shipping_cost: number, postage_source: (string|null), old_postage_source: (string|null)}>} updates
 * @returns {string} CRLF-separated CSV text.
 */
window.buildBillingRollbackCsv = function(updates) {
    const text = (v) => {
        const s = (v === null || v === undefined) ? '' : String(v);
        const guarded = /^\s*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(s) ? "'" + s : s;
        return '"' + guarded.replace(/"/g, '""') + '"';
    };
    const money = (v) => window.quantizeEngineMoney(v).toFixed(2);
    const lines = ['"id","order_id","old_actual_shipping_cost","new_actual_shipping_cost","old_postage_source","new_postage_source"'];
    (Array.isArray(updates) ? updates : []).forEach(u => {
        lines.push([
            text(u.id), text(u.order_id), money(u.old_shipping_cost), money(u.actual_shipping_cost),
            text(u.old_postage_source), text(u.postage_source)
        ].join(','));
    });
    return lines.join('\r\n');
};

// --- ORDER POSTAGE ENTRY (BEGIN) ---
// Per-order "Save label cost" / "No label was needed" from the PROFIT FORENSICZ ORDER X-RAY drawer.
// Plan: docs/plans/feat-label-cost-source-3.md section 3 (B4e). Pure planner + client-injected commit;
// no DOM and no display strings here (codes only; profit-forensicz-module.js maps codes to fixed text).
// All money is integer cents; dollars appear only at the boundary through window.quantizeEngineMoney.
// The ONLY postage_source values ever written: 'manual' (a typed cost), 'not_required' (no label) and
// null (the explicit clear of a sibling row). Invoice and statement values are never replaced here.
(function () {
    const ENTRY_EXCLUDED_TYPES = new Set(['Cancelled', 'IGNORE', 'Partial Refund', 'Pre-Ship Exchange', 'Post-Ship Exchange', 'Scrapped Exchange']);
    const ENTRY_REPLACEABLE_SOURCES = new Set(['label_tag', 'manual', 'not_required']); // plus null (legacy)
    const ENTRY_WRITABLE_SOURCES = new Set(['manual', 'not_required', null]);
    const ENTRY_SELECT = 'id, order_id, actual_shipping_cost, postage_source, isFirstRow, transaction_type, line_item_id';

    const q2 = (x) => window.quantizeEngineMoney(x);
    const costCentsOf = (r) => Math.round(q2(r && r.actual_shipping_cost) * 100);
    const sourceOf = (r) => (!r || r.postage_source === undefined || r.postage_source === null) ? null : String(r.postage_source);
    const sourceKeyOf = (src) => (src === null ? 'not_recorded' : src);
    const typeOf = (r) => (r && r.transaction_type) ? String(r.transaction_type) : 'Standard';
    const isFirst = (r) => !!r && (r.isFirstRow === true || r.isFirstRow === 'true');
    // Same ordering semantics as cmpCarrierKey inside runForensicAccounting: NULL/'' last, digit-only
    // strings by (length, text), otherwise plain < / > (never localeCompare).
    const cmpKey = (a, b) => {
        const sa = (a === null || a === undefined) ? '' : String(a).trim();
        const sb = (b === null || b === undefined) ? '' : String(b).trim();
        if (sa === sb) return 0;
        if (sa === '') return 1;
        if (sb === '') return -1;
        if (/^\d+$/.test(sa) && /^\d+$/.test(sb) && sa.length !== sb.length) return sa.length - sb.length;
        return sa < sb ? -1 : 1;
    };
    const cmpRows = (a, b) => cmpKey(a.line_item_id, b.line_item_id) || cmpKey(a.id, b.id);

    /**
     * Strict label-cost input parser (same money parser and $500.00 cap as the Billing CSV importer).
     * Never echoes the input; returns a code for the UI to map to fixed text.
     * @param {string} raw - Text typed into the amount box.
     * @returns {{ok: boolean, cents: number, code: (''|'empty'|'not_number'|'negative'|'decimals'|'zero'|'too_big')}}
     */
    window.parseLabelCostInput = function (raw) {
        const text = (raw === null || raw === undefined) ? '' : String(raw);
        const r = window.parseBillingAmountCents(text, { maxCents: window.BILLING_LABEL_MAX_CENTS });
        if (r.ok && Number.isInteger(r.cents) && r.cents > 0 && r.cents <= window.BILLING_LABEL_MAX_CENTS) {
            return { ok: true, cents: r.cents, code: '' };
        }
        const reason = String(r.reason || '');
        let code = 'not_number';
        if (reason.indexOf('empty') === 0) code = 'empty';
        else if (reason.indexOf('negative') === 0) code = 'negative';
        else if (reason.indexOf('more than 2 decimals') === 0) code = 'decimals';
        else if (reason.indexOf('zero') === 0) code = 'zero';
        else if (reason.indexOf('amount above') === 0) code = 'too_big';
        return { ok: false, cents: 0, code };
    };

    /**
     * Stable fingerprint of an order's postage state: (id, cost cents, source) of every row, id-sorted.
     * @param {Array<Object>} rows
     * @returns {string}
     */
    function postageFingerprint(rows) {
        return rows.map(r => [String(r.id), costCentsOf(r), sourceOf(r) === null ? '\u0000' : sourceOf(r)].join('\u0001'))
            .sort()
            .join('\u0002');
    }

    /**
     * Builds the per-order postage write plan (pure; plan section 3.3-3.4).
     * Target = the allowed (not voided, not donor) row flagged isFirstRow (lowest line_item_id, id),
     * else the first allowed row by (line_item_id, id). Every other row holding a cost is cleared to
     * cost 0 / source null so the order total equals the entered value; zero-cost sibling markers
     * (label_tag, and not_required on a "set") are cleared the same way. Siblings first, target LAST.
     * Any row whose source is not label_tag / manual / not_required / NULL refuses the whole order.
     * @param {Array<Object>} rows - The order's ledger rows (fresh or cached).
     * @param {{kind: 'set', cents: number}|{kind: 'none'}} action
     * @returns {{ok: boolean, refuse: (null|{code: string}), noop: boolean, needsConfirm: boolean,
     *   confirm: {oldTotalCents: number, oldSourceKeys: string[], newTotalCents: number},
     *   targetId: (string|number|null), updates: Array<{id: *, cost: number, source: (string|null), oldCost: *, oldSource: (string|null)}>,
     *   fingerprint: string}}
     */
    window.buildOrderPostagePlan = function (rows, action) {
        const list = (Array.isArray(rows) ? rows : []).filter(r => r && r.id !== undefined && r.id !== null);
        const out = {
            ok: false, refuse: null, noop: false, needsConfirm: false,
            confirm: { oldTotalCents: 0, oldSourceKeys: [], newTotalCents: 0 },
            targetId: null, updates: [], fingerprint: postageFingerprint(list)
        };
        const refuse = (code) => { out.refuse = { code }; return out; };
        const kind = action && action.kind;
        if (kind !== 'set' && kind !== 'none') return refuse('bad_action');
        const cents = kind === 'set' ? action.cents : 0;
        if (kind === 'set' && !(Number.isInteger(cents) && cents > 0 && cents <= window.BILLING_LABEL_MAX_CENTS)) return refuse('bad_amount');
        if (list.length === 0) return refuse('no_rows');

        // Invoice / statement / unrecognised values are the highest authority: never replaced here (Q-B3-2).
        // Source-only rule: such a row is protected at ANY cost, including 0 and NULL, and on ANY row of the
        // order (voided and donor rows too), so one protected row refuses the whole order (fail closed).
        const isProtected = (r) => sourceOf(r) !== null && !ENTRY_REPLACEABLE_SOURCES.has(sourceOf(r));
        if (list.some(isProtected)) return refuse('protected_invoice');

        const sorted = list.slice().sort(cmpRows);
        const allowed = sorted.filter(r => !ENTRY_EXCLUDED_TYPES.has(typeOf(r)));
        if (allowed.length === 0) return refuse('no_active_line');
        const target = allowed.find(isFirst) || allowed[0];
        out.targetId = target.id;

        const withCost = sorted.filter(r => costCentsOf(r) !== 0);
        const keys = new Set(withCost.map(r => sourceKeyOf(sourceOf(r))));
        out.confirm.oldTotalCents = withCost.reduce((s, r) => s + costCentsOf(r), 0);
        out.confirm.oldSourceKeys = Array.from(keys).sort();
        out.confirm.newTotalCents = cents;

        const others = sorted.filter(r => r !== target);
        const othersWithCost = others.filter(r => costCentsOf(r) !== 0);
        // Zero-cost sibling markers that no longer match the order once it is saved: a stale label_tag
        // (both actions) and, when a cost is set, a not_required "no label" marker. Cleared to 0 / NULL.
        const isMarker = (r) => costCentsOf(r) === 0 && (sourceOf(r) === 'label_tag' || (kind === 'set' && sourceOf(r) === 'not_required'));
        const othersMarker = others.filter(isMarker);
        // Target already holds exactly this hand-entered cost and no sibling holds a cost.
        const sameManual = kind === 'set' && othersWithCost.length === 0 && costCentsOf(target) === cents && sourceOf(target) === 'manual';
        if (kind === 'set') {
            out.noop = sameManual && othersMarker.length === 0;
        } else {
            out.noop = withCost.length === 0 && list.some(r => sourceOf(r) === 'not_required') &&
                !list.some(r => costCentsOf(r) === 0 && sourceOf(r) === 'label_tag');
        }
        out.ok = true;
        if (out.noop) return out;

        // Something recorded would be replaced or removed (legacy NULL, label_tag or manual). Clearing a
        // zero-cost marker loses no recorded money, so a marker-only cleanup never asks "Replace it?".
        out.needsConfirm = withCost.length > 0 && !sameManual;
        const rawCost = (r) => (r.actual_shipping_cost === undefined || r.actual_shipping_cost === null) ? null : r.actual_shipping_cost;
        others.forEach(r => {
            if (costCentsOf(r) === 0 && !isMarker(r)) return;
            out.updates.push({ id: r.id, cost: 0, source: null, oldCost: rawCost(r), oldSource: sourceOf(r) });
        });
        out.updates.push({
            id: target.id,
            cost: kind === 'set' ? q2(cents / 100) : 0,
            source: kind === 'set' ? 'manual' : 'not_required',
            oldCost: rawCost(target),
            oldSource: sourceOf(target)
        });
        return out;
    };

    /**
     * Rows of one order from the in-memory ledger (live salesDB, else window.processedSalesDB).
     * Read-only copies of the postage fields; never the live objects.
     * @param {string} orderId
     * @returns {Array<Object>}
     */
    window.getCachedOrderPostageRows = function (orderId) {
        const live = getLiveSalesDB();
        const src = Array.isArray(live) ? live : (Array.isArray(window.processedSalesDB) ? window.processedSalesDB : []);
        const key = String(orderId);
        return src.filter(r => r && String(r.order_id) === key).map(r => ({
            id: r.id, order_id: r.order_id, actual_shipping_cost: r.actual_shipping_cost,
            postage_source: r.postage_source === undefined ? null : r.postage_source,
            isFirstRow: r.isFirstRow, transaction_type: r.transaction_type, line_item_id: r.line_item_id
        }));
    };

    /**
     * Fresh read of one order's rows (one parameterised query, ordered by id). Never a partial result.
     * @param {Object} client - Supabase client.
     * @param {string} orderId
     * @returns {Promise<{data: (Array|null), error: *}>}
     */
    window.fetchOrderPostageRows = async function (client, orderId) {
        if (!client || typeof client.from !== 'function') return { data: null, error: new Error('Supabase client unavailable') };
        if (typeof orderId !== 'string' || orderId === '') return { data: null, error: new Error('Invalid order id') };
        try {
            const res = await client.from('sales_ledger').select(ENTRY_SELECT).eq('order_id', orderId).order('id', { ascending: true });
            if (!res || res.error || !Array.isArray(res.data)) return { data: null, error: (res && res.error) || new Error('Ledger lookup failed') };
            return { data: res.data, error: null };
        } catch (e) {
            return { data: null, error: e };
        }
    };

    /**
     * Writes a plan from buildOrderPostagePlan, one compare-and-set update per row, in plan order
     * (siblings first, target last). Only actual_shipping_cost and postage_source are sent. A write
     * that matches 0 rows is a conflict (PostgREST returns no error for it). Stops on the first failure.
     * After each successful write the matching in-memory salesDB row is patched with the same two fields.
     * Throws BEFORE any write if the plan carries a source or cost outside the allowed set.
     * @param {Object} client - Supabase client.
     * @param {Object} plan
     * @returns {Promise<{ok: boolean, written: number, total: number, conflict: boolean, error: *}>}
     */
    window.commitOrderPostagePlan = async function (client, plan) {
        const updates = (plan && Array.isArray(plan.updates)) ? plan.updates : null;
        if (!updates || (plan && plan.refuse)) throw new Error('Invalid postage plan');
        updates.forEach(u => {
            if (!u || u.id === undefined || u.id === null || u.id === '') throw new Error('Postage plan row has no id');
            if (!ENTRY_WRITABLE_SOURCES.has(u.source)) throw new Error('Refusing to write a postage source other than manual, not_required or null');
            const c = Math.round(Number(u.cost) * 100);
            if (typeof u.cost !== 'number' || !isFinite(u.cost) || u.cost !== q2(u.cost) || c < 0 || c > window.BILLING_LABEL_MAX_CENTS) throw new Error('Postage plan cost is out of range');
            if (u.source === 'manual' && c === 0) throw new Error('A hand-entered cost must be above zero');
            if (u.source !== 'manual' && c !== 0) throw new Error('Only a hand-entered row may carry a cost');
        });
        const total = updates.length;
        if (!client || typeof client.from !== 'function') return { ok: false, written: 0, total, conflict: false, error: new Error('Supabase client unavailable') };
        const live = getLiveSalesDB();
        let written = 0;
        for (let i = 0; i < updates.length; i++) {
            const u = updates[i];
            let res;
            try {
                let q = client.from('sales_ledger').update({ actual_shipping_cost: u.cost, postage_source: u.source }).eq('id', u.id);
                q = (u.oldCost === null || u.oldCost === undefined) ? q.is('actual_shipping_cost', null) : q.eq('actual_shipping_cost', u.oldCost);
                q = (u.oldSource === null || u.oldSource === undefined) ? q.is('postage_source', null) : q.eq('postage_source', u.oldSource);
                res = await q.select('id');
            } catch (e) {
                res = { data: null, error: e };
            }
            if (!res || res.error) return { ok: false, written, total, conflict: false, error: (res && res.error) || new Error('Update failed') };
            if (!Array.isArray(res.data) || res.data.length === 0) return { ok: false, written, total, conflict: true, error: null };
            written += 1;
            if (Array.isArray(live)) {
                live.forEach(r => {
                    if (r && String(r.id) === String(u.id)) { r.actual_shipping_cost = u.cost; r.postage_source = u.source; }
                });
            }
        }
        return { ok: true, written, total, conflict: false, error: null };
    };
})();
// --- ORDER POSTAGE ENTRY (END) ---