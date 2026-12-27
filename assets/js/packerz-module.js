window.isPackerzLiveEditing = false;

// ==========================================
// NEXUZ: PACKERZ TERMINAL STYLE INJECTION
// ==========================================
function injectPackerzStyles() {
    if (document.getElementById('packerz-dynamic-styles')) return;
    const style = document.createElement('style');
    style.id = 'packerz-dynamic-styles';
    style.textContent = `
        .packerz-qa-sub-label {
            transition: all 0.2s;
        }
        .packerz-qa-sub-label:hover {
            background: rgba(16,185,129,0.05) !important;
        }
        .packerz-qa-main-label {
            transition: all 0.2s;
        }
        .packerz-qa-main-label:hover {
            border-color: #10b981 !important;
        }
        .packerz-sop-delete-btn {
            transition: all 0.2s;
            opacity: 0.8;
        }
        .packerz-sop-delete-btn:hover {
            opacity: 1 !important;
        }
        .packerz-blueprint-btn {
            transition: all 0.2s;
        }
        .packerz-blueprint-btn:hover {
            background: rgba(14,165,233,0.1) !important;
        }
        .packerz-unarchive-btn {
            transition: all 0.2s;
        }
        .packerz-unarchive-btn:hover {
            background: #ef4444 !important;
            color: white !important;
        }
        .packerz-audit-row {
            transition: all 0.2s;
        }
        .packerz-audit-row:hover {
            background: rgba(16,185,129,0.05) !important;
        }
    `;
    document.head.appendChild(style);
}
injectPackerzStyles();

// ==========================================
// NEXUZ: PACKERZ TERMINAL LOGIC
// ==========================================

/**
 * @typedef {Object} PackerzShipmentPayload
 * @property {string|number} order_id
 * @property {string} sale_date
 * @property {string} customer
 * @property {Array<{sku: string, recipe: string, qty: number, transaction_type: string}>} items
 */

/**
 * Queries Supabase edge nodes to retrieve all orders marked globally as incomplete
 * ("Awaiting Assembly") and updates the awaiting orders queue UI in real time.
 * @async
 * @function fetchUnfulfilledOrders
 * @returns {Promise<void>} Resolves when the unfulfilled orders queue has been fetched and rendered.
 */
async function fetchUnfulfilledOrders() {
    try {
        if (!supabaseClient) return console.error("Supabase client not initialized.");
        const queueContainer = document.getElementById('packerzAwaitingQueue');
        if (!queueContainer) return;

        queueContainer.innerHTML = window.safeHTML(
            '<div style="text-align:center; padding:20px; color:var(--text-muted); font-style:italic;">Querying Supabase edge nodes...</div>'
        );

        // 1. Fetch exactly the physical rows mathematically marked globally as incomplete
        const { data, error } = await supabaseClient
            .from('sales_ledger')
            .select('*')
            .eq('internal_fulfillment_status', 'Awaiting Assembly')
            .order('sale_date', { ascending: true });

        if (error) throw error;

        // 2. Structurally group all the raw line-items mathematically into unified Order Cards
        const groupedOrders = {};
        data.forEach(row => {
            if(!groupedOrders[row.order_id]) {
                groupedOrders[row.order_id] = {
                    order_id: row.order_id,
                    sale_date: row.sale_date,
                    customer: 'Shopify Checkout',
                    items: []
                };
            }
            let mappedRecipe = row.recipe_item_uuid;
            if (window.uuidToAllNamesMap && window.uuidToAllNamesMap[row.recipe_item_uuid]) {
                mappedRecipe = window.uuidToAllNamesMap[row.recipe_item_uuid].join(' | ').replace(/RECIPE:::/g, '');
            } else if (row.internal_recipe_name) {
                mappedRecipe = row.internal_recipe_name;
            }

            groupedOrders[row.order_id].items.push({
                id: row.id,
                line_item_id: row.line_item_id || null,
                sku: row.storefront_sku,
                recipe: mappedRecipe,
                qty: row.qty_sold,
                actual_sale_price: parseFloat(row.actual_sale_price) || 0,
                transaction_type: row.transaction_type || 'Standard',
                qa_cleared_at: row.qa_cleared_at
            });
        });

        // Detect duplicate-line anomalies per order so warehouse staff never double-pack or 2x deduct inventory
        Object.values(groupedOrders).forEach(order => {
            const seenLineItemIds = new Set();
            const seenNullStandardSigs = new Set();
            let hasDup = false;
            order.items.forEach(item => {
                if (item.line_item_id) {
                    const key = String(item.line_item_id).trim();
                    if (seenLineItemIds.has(key)) hasDup = true;
                    seenLineItemIds.add(key);
                } else if (item.transaction_type === 'Standard') {
                    const sig = `${String(item.sku || '').trim()}|${item.qty}|${item.actual_sale_price}`;
                    if (seenNullStandardSigs.has(sig)) hasDup = true;
                    seenNullStandardSigs.add(sig);
                }
            });
            order.hasDuplicateWarning = hasDup;
        });

        const distinctOrderIds = Object.keys(groupedOrders).sort((a, b) => {
            const numA = parseInt(String(a).replace(/[^0-9]/g, ''), 10) || 0;
            const numB = parseInt(String(b).replace(/[^0-9]/g, ''), 10) || 0;
            return numA - numB;
        });

        // 3. Dynamically Blast the global KPI Dashboard Tracker
        const kpiTracker = document.getElementById('kpiUnfulfilledCount');
        if(kpiTracker) kpiTracker.innerText = distinctOrderIds.length.toString();

        const { data: compData } = await supabaseClient
            .from('sales_ledger')
            .select('order_id')
            .eq('internal_fulfillment_status', 'Completed');
        if (compData) {
            const statCompleted = document.getElementById('statPackerzCompleted');
            if (statCompleted) statCompleted.innerText = new Set(compData.map(c => c.order_id)).size.toString();
        }

        if (distinctOrderIds.length === 0) {
            queueContainer.innerHTML = window.safeHTML(
                '<div style="text-align:center; padding:60px; color:#10b981; font-size:14px; font-weight:900; font-style:italic; opacity:0.9;">ALL ACTIVE QUEUES CLEARED!</div>'
            );
            return;
        }

        queueContainer.innerHTML = window.safeHTML('');

        // 4. Architect Physical Order Cards in the DOM Container
        const fragment = document.createDocumentFragment();
        distinctOrderIds.forEach(id => {
            const order = groupedOrders[id];

            const card = document.createElement('div');
            card.className = 'packerz-order-card';
            card.id = 'packerz-card-' + order.order_id;
            card.style.cssText = 'background: var(--bg-container); border: 1px solid var(--border-color); border-radius: 12px; padding: 18px; cursor: pointer; display: flex; flex-direction: column; gap: 8px; transition: all 0.2s; box-shadow: 0 4px 15px var(--shadow-color); border-left: 1px solid var(--border-color);';

            const shortDate = new Date(order.sale_date).toLocaleDateString();
            const itemsPreview = order.items.map(i => `<span style="display:block; margin-top:4px;"><b>${i.qty}x</b> ${i.recipe}</span>`).join('');
            const dupBadgeHtml = order.hasDuplicateWarning
                ? `<div style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.5); color:#ef4444; font-size:10px; font-weight:900; padding:6px 10px; border-radius:6px; letter-spacing:0.5px;">⚠️ DUPLICATE LINE DETECTED — HOLD PACKING</div>`
                : '';

            card.innerHTML = window.safeHTML(`
                <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding-bottom:8px; margin-bottom:4px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <input type="checkbox" class="packerz-queue-cb" data-order-id="${order.order_id}" style="width:16px; height:16px; cursor:pointer;" data-app-click="stopProp">
                        <strong style="color:var(--text-heading); font-size:15px; font-weight:900;">ORDER ${order.order_id}</strong>
                    </div>
                    <span style="font-size:11px; color:#F59E0B; font-weight:900; background:rgba(245,158,11,0.1); padding:4px 10px; border-radius:6px; letter-spacing:0.5px;">${shortDate}</span>
                </div>
                ${dupBadgeHtml}
                <div style="font-size:12px; color:var(--text-main); font-weight:700; background:var(--bg-bar); padding:10px; border-radius:8px;">
                    ${itemsPreview}
                </div>
            `);

            card.dataset.appClick = 'openSopTerminal';
            card.dataset.orderId = order.order_id;
            
            fragment.appendChild(card);
        });
        window.currentPackerzGroupedOrders = groupedOrders;
        queueContainer.appendChild(fragment);

        if (typeof window.teEnsureFulfillmentTasks === 'function') {
            await window.teEnsureFulfillmentTasks(Object.values(groupedOrders));
        }

        loadSOPAuditLog();

    } catch (err) {
        console.error("PACKERZ Fetch Error:", err);
        document.getElementById('packerzAwaitingQueue').innerHTML = window.safeHTML(
            `<div style="color:#ef4444; padding:20px; font-size:12px; font-weight:800;">Data hook structurally failed: ${err.message}</div>`
        );
    }
}



// ============================================================
// BARCODE UTILITIES — Shopify MS Barcodes Unified Parity
// ============================================================

window.getDeterministic9DigitHash = function(str) {
    if (!str) return '100000000';
    let hash = 0;
    const cleanStr = String(str).trim().toLowerCase();
    for (let i = 0; i < cleanStr.length; i++) {
        hash = (hash * 31 + cleanStr.charCodeAt(i)) % 900000000;
    }
    return String(100000000 + Math.abs(hash));
};

window.getItemBarcodeValue = function(itemName) {
    if (!itemName) return '';
    
    // Check if the query is a storefront SKU (maps to an internal recipe)
    const isStorefrontSku = typeof window.aliasDB !== 'undefined' && window.aliasDB[itemName] !== undefined;
    
    if (isStorefrontSku) {
        // Resolve storefront SKU's own barcode
        // 0. Direct Shopify variant match for the specific storefront SKU
        if (typeof window.findShopifyVariantForAlias === 'function') {
            const match = window.findShopifyVariantForAlias(itemName);
            if (match && match.barcode && match.barcode !== 'None') {
                return match.barcode;
            }
        }
        
        // 1. Metadata barcode directly stored for this storefront SKU
        if (typeof window.aliasMetadataDB !== 'undefined' && window.aliasMetadataDB[itemName]) {
            const meta = window.aliasMetadataDB[itemName];
            if (meta.barcode_value) return meta.barcode_value;
        }
        
        // 2. Fallback: use storefront SKU's own deterministic hash (itemName)
        return typeof window.getDeterministic9DigitHash === 'function' ? window.getDeterministic9DigitHash(itemName) : '';
    } else {
        // Query is a recipe name (or raw material)
        const recipeName = itemName;
        const fallbackHash = typeof window.getDeterministic9DigitHash === 'function' ? window.getDeterministic9DigitHash(recipeName) : '';
        
        // Check if there is an alias mapped to this recipe that is marked as PRIMARY
        if (typeof window.aliasMetadataDB !== 'undefined' && typeof window.aliasDB !== 'undefined') {
            const primarySku = Object.keys(window.aliasMetadataDB).find(sku => {
                return window.aliasDB[sku] === recipeName && window.aliasMetadataDB[sku].is_primary;
            });
            if (primarySku) {
                const meta = window.aliasMetadataDB[primarySku];
                return meta.barcode_value || (typeof window.getDeterministic9DigitHash === 'function' ? window.getDeterministic9DigitHash(primarySku) : fallbackHash);
            }
        }
        
        // If no alias is marked as primary, we MUST fall back to the deterministic hash
        return fallbackHash;
    }
};

window.getItemSKUValue = function(itemName) {
    if (!itemName) return '';
    
    // Check if the query is a storefront SKU (maps to an internal recipe)
    const isStorefrontSku = typeof window.aliasDB !== 'undefined' && window.aliasDB[itemName] !== undefined;
    
    const isFormattedSku = (str) => {
        if (!str) return false;
        const clean = str.trim();
        return clean.startsWith('NG-') || clean.startsWith('NGZ-') || (clean.length > 3 && !clean.includes(' ') && clean.includes('-'));
    };
    
    if (isStorefrontSku) {
        // Resolve storefront SKU's own SKU name
        // 0. Direct Shopify variant match for this storefront SKU
        if (typeof window.findShopifyVariantForAlias === 'function') {
            const match = window.findShopifyVariantForAlias(itemName);
            if (match && match.sku) {
                return match.sku;
            }
        }
        
        // 1. Check if we have a Shopify SKU stored in metadata
        if (typeof window.aliasMetadataDB !== 'undefined' && window.aliasMetadataDB[itemName]) {
            const meta = window.aliasMetadataDB[itemName];
            if (meta.shopify_sku) return meta.shopify_sku;
        }
        
        // 2. If the storefront SKU name itself is already a formatted SKU, return it
        if (isFormattedSku(itemName)) {
            return itemName;
        }

        // 3. Fallback: construct a deterministic emulated SKU pattern based on the storefront SKU itself
        const aliasBC = typeof window.getItemBarcodeValue === 'function' ? window.getItemBarcodeValue(itemName) : '';
        const hash4 = String(1000 + (Math.abs(parseInt(aliasBC, 10)) % 9000));
        const nameChunk = itemName.trim().substring(0, 13).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
        return `NG-${hash4}-${nameChunk || 'ITEM'}`;
    } else {
        // Query is a recipe name (or raw material)
        const recipeName = itemName;
        
        // Check if there is an alias mapped to this recipe that is marked as PRIMARY
        if (typeof window.aliasMetadataDB !== 'undefined' && typeof window.aliasDB !== 'undefined') {
            const primarySku = Object.keys(window.aliasMetadataDB).find(sku => {
                return window.aliasDB[sku] === recipeName && window.aliasMetadataDB[sku].is_primary;
            });
            if (primarySku) {
                const meta = window.aliasMetadataDB[primarySku];
                return meta.shopify_sku || window.getItemSKUValue(primarySku);
            }
        }
        
        // If no alias is marked as primary, construct a deterministic emulated SKU pattern
        const hash4 = String(1000 + (Math.abs(parseInt(window.getDeterministic9DigitHash(recipeName), 10)) % 9000));
        const nameChunk = recipeName.trim().substring(0, 13).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
        return `NG-${hash4}-${nameChunk || 'ITEM'}`;
    }
};

// Track scan confirmations per session (reset on modal open)
const scanConfirmations = new Map(); // rowId → true/false
const packerzInFlightCompletions = new Set(); // orderId currently mid-flight in executePackerzCompletion

/**
 * Opens the interactive Packerz SOP terminal for a specific order group, updating the active queue
 * and rendering all individual item cards with their specific QA status and guidelines.
 * @function openPackerzSopTerminal
 * @param {Object} orderGroup - The grouped order object containing order details and items.
 * @returns {void}
 */
function openPackerzSopTerminal(orderGroup) {
    const activeQueue = document.getElementById('packerzActiveQueue');
    if (!activeQueue) return;

    if (typeof window.teSyncTask === 'function') {
        window.teSyncTask('packerz', orderGroup.order_id, 'start');
    }

    // Remove orange selection styling from all cards, and apply full outline to the newly active one
    document.querySelectorAll('.packerz-order-card').forEach(c => {
        c.style.border = '1px solid var(--border-color)';
        c.style.boxShadow = '0 4px 15px var(--shadow-color)';
        c.style.transform = 'scale(1)';
    });
    const activeCard = document.getElementById('packerz-card-' + orderGroup.order_id);
    if(activeCard) {
        activeCard.style.border = '1px solid #F59E0B';
        activeCard.style.boxShadow = '0 0 15px rgba(245, 158, 11, 0.2)';
    }

    let itemsHtml = orderGroup.items.map(i => {
        let t = i.transaction_type || 'Standard';
        let safeRecipe = i.recipe.replace(/'/g,"\\'");
        let isQaPassed = i.qa_cleared_at ? 'true' : 'false';

        let rowStyle = '';
        let qtyStyle = '';
        let btnText = '&#128065; VIEW SOP';
        let btnClass = 'btn-blue';
        let btnStyle = 'flex-shrink:0; white-space:nowrap; padding: 6px 12px; font-weight: 800; font-size: 11px;';

        if (i.qa_cleared_at) {
            rowStyle = 'border-color: #10b981; background: rgba(16,185,129,0.05);';
            qtyStyle = 'box-shadow: 0 0 10px rgba(16,185,129,0.5);';
            btnText = 'QA PASSED ✓';
            btnClass = 'btn-green-neon';
            btnStyle += ' color: white;';
        }

        let rowDomKey = i.id ? String(i.id) : `${orderGroup.order_id}-${i.sku}`;
        let selectHtml = `
            <select class="type-sel" style="background:#1e293b; color:var(--text-main); border:1px solid rgba(255,255,255,0.1); padding:4px 8px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; width:160px; max-width:100%;" 
                data-app-change="updateItemType" data-order-id="${orderGroup.order_id}" data-row-id="${i.id || ''}" data-sku="${i.sku}" data-recipe="${safeRecipe}">
                ${window.getTransactionTypeOptions(t)}
            </select>
        `;
        return `
        <div id="qa-row-${rowDomKey}" class="packerz-qa-row" data-order-id="${orderGroup.order_id}" data-row-id="${i.id || ''}" data-qa-passed="${isQaPassed}" style="background:var(--bg-body); border:1px solid var(--border-color); border-radius:10px; padding:15px; display:flex; flex-direction:column; gap:12px; ${rowStyle}">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:15px;">
                <div style="flex-grow:1; min-width:0;">
                    <span style="font-weight:900; color:var(--text-heading); font-size:14px; letter-spacing:0.5px; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${i.recipe}</span>
                    <span style="font-size:11px; color:var(--text-muted); font-family:monospace; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:3px;">Alias: ${i.sku || 'N/A'}</span>
                </div>
                <div style="background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); font-weight:900; font-size:13px; padding:4px 12px; border-radius:6px; flex-shrink:0; ${qtyStyle}">QTY: ${i.qty}</div>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; border-top:1px solid rgba(255,255,255,0.05); padding-top:12px; flex-wrap:wrap;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span style="font-size:10px; color:var(--text-muted); font-weight:800; text-transform:uppercase;">TYPE:</span>
                    ${selectHtml}
                </div>
                <button id="qa-btn-${rowDomKey}"
                    class="${btnClass}"
                    style="${btnStyle}"
                    data-app-click="loadActiveSOP" data-order-id="${orderGroup.order_id}" data-row-id="${i.id || ''}" data-sku="${i.sku}" data-recipe="${safeRecipe}">
                    ${btnText}
                </button>
            </div>
        </div>
        `;
    }).join('');

    const dupBannerHtml = orderGroup.hasDuplicateWarning
        ? `<div style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.5); color:#fca5a5; font-size:12px; font-weight:800; padding:12px 14px; border-radius:8px; margin-bottom:16px;">⚠️ DUPLICATE LINE DETECTED IN SALES LEDGER — Assembly completion is locked to prevent 2x inventory deduction. Remove or reconcile the duplicate row in ORDERZ before packing.</div>`
        : '';

    activeQueue.innerHTML = window.safeHTML(`
    <div style="padding:25px; background:var(--bg-container); border-radius:12px; border:2px solid ${orderGroup.hasDuplicateWarning ? '#ef4444' : '#F59E0B'}; box-shadow: 0 10px 30px rgba(245,158,11,0.15);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
            <h3 style="margin:0; color:#F59E0B; font-size:18px; font-weight:900; letter-spacing:1px;">ACTIVE TARGET: ${orderGroup.order_id}</h3>
            <span style="font-size:11px; font-weight:900; color:var(--text-muted);">${new Date(orderGroup.sale_date).toLocaleDateString()}</span>
        </div>

        ${dupBannerHtml}
        <p style="font-size:12px; color:var(--text-muted); font-weight:700; margin-bottom:20px;">Review the mandatory Pick-List and clear all SOP QA checks before closing out this active order block.</p>

        <div style="display:flex; flex-direction:column; gap:12px; margin-bottom:25px;">
            ${itemsHtml}
        </div>

        <button id="btnCompleteAssembly_${orderGroup.order_id}" class="btn-orange-neon" style="width:100%; padding:16px; border-radius:10px; font-weight:900; letter-spacing:1px; cursor:not-allowed; opacity:0.5; font-size:14px; transition:transform 0.2s;">
            AWAITING QA CLEARANCE
        </button>
    </div>`);

    validatePackerzAssemblyButton(orderGroup.order_id);
}

window.updatePackerzItemType = async function(orderId, sku, newVal, _safeRecipe, rowId = null) {
    sysLog(`Packerz overriding Sale Type ${orderId}: ${newVal}`);
    let query = supabaseClient.from('sales_ledger').update({transaction_type: newVal});
    if (rowId) {
        query = query.eq('id', rowId);
    } else {
        query = query.eq('order_id', orderId).eq('storefront_sku', sku);
    }
    const { error } = await query;
    if(error) { alert("Error saving type mapping from Packerz: " + error.message); return; }

    // Auto-update local DB if present
    if (typeof salesDB !== 'undefined') {
        let r = rowId
            ? salesDB.find(s => String(s.id) === String(rowId))
            : salesDB.find(s => s.order_id === orderId && s.storefront_sku === sku);
        if (r) r.transaction_type = newVal;
    }
}

function validatePackerzAssemblyButton(orderId) {
    const rows = document.querySelectorAll(`.packerz-qa-row[data-order-id="${orderId}"]`);
    let allPassed = true;
    rows.forEach(r => { if(r.getAttribute('data-qa-passed') !== 'true') allPassed = false; });

    const orderGroup = window.currentPackerzGroupedOrders ? window.currentPackerzGroupedOrders[orderId] : null;
    const hasDup = !!(orderGroup && orderGroup.hasDuplicateWarning);

    const btn = document.getElementById(`btnCompleteAssembly_${orderId}`);
    if(btn) {
        if(hasDup) {
            btn.style.opacity = '0.6';
            btn.style.cursor = 'not-allowed';
            btn.className = 'btn-red';

            btn.innerText = '⚠️ HOLD — DUPLICATE LINE DETECTED';
            delete btn.dataset.appClick;
        } else if(allPassed) {
            btn.style.opacity = '1';
            btn.style.cursor = 'pointer';
            btn.className = 'btn-green-neon';

            btn.innerText = 'ASSEMBLY COMPLETE';
            btn.dataset.appClick = 'executeCompletion';
            btn.dataset.orderId = orderId;
        } else {
            btn.style.opacity = '0.5';
            btn.style.cursor = 'not-allowed';
            btn.className = 'btn-orange-neon';

            btn.innerText = 'AWAITING QA CLEARANCE';
            delete btn.dataset.appClick;
        }
    }
}

let currentPackerzQaOrderId = null;
let currentPackerzQaRowId = null;
let currentPackerzQaSku = null;
let currentPackerzQaRecipe = null;

window.currentActiveSopOrderId = null;
window.currentActiveSopSku = null;
window.currentActiveSopRecipe = null;
window.currentActiveSopType = 'packerz';
window.currentActiveSopData = null;
window.isActiveSopLiveEditing = false;

// Obsolete parallel inline editor helper functions consolidated into Unified Master Modal under Boy Scout Mandate

/**
 * Loads the active Standard Operating Procedure (SOP) view/edit pane for a given order, SKU, and recipe.
 * Clears scanner telemetry, opens the modal, and renders active checklist guidelines.
 * @async
 * @function loadActiveSOP
 * @param {string|number} orderId - The target Order ID or Work Order ID.
 * @param {string} sku - The SKU of the item being checked.
 * @param {string} recipe - The recipe name.
 * @param {string} type - The product context type ('packerz', 'batches', or 'layerz').
 * @param {boolean} [isEditMode=false] - Whether to launch directly in Edit Mode.
 * @returns {Promise<void>} Resolves when the active SOP modal has been loaded and rendered.
 */
// Marker values ([IMG:], [PDF:], [VID:], [BARCODE:], [QR:], [CAMERA]) come from stored text that was already
// sanitized (so & < > are entity-encoded, but quotes are not): quote-escape them before they go into an attribute.
function packerzMarkerAttr(v) {
    return String(v == null ? '' : v).replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

window.loadActiveSOP = async function(orderId, sku, recipe, type = 'packerz', rowId = null) {
    window.currentActiveSopOrderId = orderId;
    window.currentActiveSopRowId = rowId;
    window.currentActiveSopSku = sku;
    window.currentActiveSopRecipe = recipe;
    window.currentActiveSopType = type;
    window.isActiveSopLiveEditing = false;

    // Preserve legacy compatibility inside packerz module
    currentPackerzQaOrderId = orderId;
    currentPackerzQaRowId = rowId;
    currentPackerzQaSku = sku;
    currentPackerzQaRecipe = recipe;
    scanConfirmations.clear();

    const modal = document.getElementById('sopViewerModal');
    if (modal) modal.style.display = 'flex';

    const titleEl = document.getElementById('sopViewerTitle');
    if (titleEl) {
        titleEl.innerHTML = window.safeHTML(`🎯 ACTIVE SOP: ${recipe}`);
    }

    const subtitleEl = document.getElementById('sopViewerSubtitle');
    if (subtitleEl) {
        subtitleEl.innerText = `Target Alias: ${sku} [${type.toUpperCase()}]`;
    }

    const headerButtonsWrapper = document.getElementById('sopViewerHeaderButtons');
    if (headerButtonsWrapper) {
        headerButtonsWrapper.innerHTML = window.safeHTML(
            `<button class="btn-ghost-base btn-ghost-blue" data-click="click_window_openSopPrintModal_pack" style="padding:10px 20px; font-size:14px;">🖨️ Print SOP</button>` +
            `<button class="btn-blue" id="btnPackerzLiveToggleEdit" data-click="click_openActiveSOPEditor" style="padding:10px 20px; font-size:14px; font-weight:900; border-radius:8px;">✏️ EDIT</button>` +
            `<button class="btn-red" style="padding:10px 20px; font-size:14px; font-weight:bold; border-radius:8px;" data-click="click_closePackerzSopViewer">Close</button>`
        );
    }

    const wrapper = document.getElementById('sopViewerSplitWrapper');
    if (!wrapper) return;

    wrapper.innerHTML = window.safeHTML(
        window.buildUnifiedSopLayoutHTML({
            isEdit: false,
            sopType: type,
            grpId: 'inline',
            requiredBoxSku: '',
            qaChecksHtml: '',
            stepsHtml: ''
        })
    );

    // re-grab references after DOM recreation
    let body = document.getElementById('sopViewerBody');
    let qaList = document.getElementById('sopViewerQAList');
    let btnSignoff = document.getElementById('btnSopSignoff');

    if (body) {
        body.innerHTML = window.safeHTML(
            `<div style='padding:40px; text-align:center; color:#10b981; font-weight:900; font-style:italic;'>Fetching restricted SOP clearance logic from Supabase Edge...</div>`
        );
    }
    if (qaList) qaList.innerHTML = window.safeHTML('');
    if (btnSignoff) {
        btnSignoff.style.opacity = '0.5';
        btnSignoff.style.cursor = 'not-allowed';
        btnSignoff.onclick = null;
    }

    try {
        let instructionJson = { steps: [], qaChecks: [] };
        let requiredBoxSku = '';
        let rowData = null;

        // DB State Restoration lookup
        let isCleared = false;
        let archiveTelemetry = null;

        try {
            if (supabaseClient) {
                if (type === 'packerz') {
                    let ledgerQuery = supabaseClient
                        .from('sales_ledger')
                        .select('qa_cleared_at');
                    if (rowId) {
                        ledgerQuery = ledgerQuery.eq('id', rowId);
                    } else {
                        ledgerQuery = ledgerQuery.eq('order_id', orderId).eq('storefront_sku', sku);
                    }
                    const { data: ledgerRows, error: ledgerErr } = await ledgerQuery;
                    if (!ledgerErr && ledgerRows && ledgerRows.length > 0 && ledgerRows[0].qa_cleared_at) {
                        isCleared = true;
                    }
                } else {
                    // Batchez / Layerz: the QA sign-off lives inside the work order's wip_state JSON.
                    const { data: woRows, error: woErr } = await supabaseClient
                        .from('work_orders')
                        .select('wip_state')
                        .eq('wo_id', orderId);
                    let woState = (!woErr && woRows && woRows.length > 0) ? woRows[0].wip_state : null;
                    if (typeof woState === 'string') { try { woState = JSON.parse(woState); } catch (_e) { woState = null; } }
                    if (woState && typeof woState === 'object' && woState.qa_cleared_at) {
                        isCleared = true;
                    }
                }

                if (isCleared) {
                    const { data: archiveRows, error: archiveErr } = await supabaseClient
                        .from('sop_archives')
                        .select('packer_telemetry, qa_passed_at')
                        .eq('order_id', orderId)
                        .eq('internal_recipe_name', recipe)
                        .order('qa_passed_at', { ascending: false });
                    
                    if (!archiveErr && archiveRows && archiveRows.length > 0) {
                        archiveTelemetry = archiveRows[0].packer_telemetry;
                    }
                }
            }
        } catch (dbErr) {
            console.warn("DB QA clear check failed, falling back to dynamic UI: ", dbErr);
        }

        if (type === 'packerz') {
            let targetUuid = window.uuidToAllNamesMap ? Object.keys(window.uuidToAllNamesMap).find(uuid => window.uuidToAllNamesMap[uuid].includes(`RECIPE:::${recipe}`) || window.uuidToAllNamesMap[uuid].includes(recipe)) : recipe;
            const { data: rows, error } = await supabaseClient.from('pack_ship_sops').select('*').eq('recipe_item_uuid', targetUuid);
            if (error) throw error;
            rowData = rows && rows.length > 0 ? rows[0] : null;
            instructionJson = rowData ? JSON.parse(rowData.instruction_json || '{"steps": [], "qaChecks": []}') : { steps: [], qaChecks: [] };
            requiredBoxSku = rowData ? rowData.required_box_sku : '';
        } else {
            let targetUuid = window.uuidToAllNamesMap ? Object.keys(window.uuidToAllNamesMap).find(uuid => window.uuidToAllNamesMap[uuid].includes(`RECIPE:::${recipe}`) || window.uuidToAllNamesMap[uuid].includes(recipe)) : recipe;
            const { data: rows, error } = await supabaseClient.from('production_sops').select('*').eq('product_item_uuid', targetUuid);
            if (error) throw error;
            rowData = rows && rows.length > 0 ? rows[0] : null;
            if (rowData) {
                instructionJson = (typeof rowData.steps === 'string') ? JSON.parse(rowData.steps) : (rowData.steps || { steps: [], qaChecks: [] });
            }
        }

        window.currentActiveSopData = instructionJson;

        const steps = instructionJson.steps && instructionJson.steps.length > 0 
            ? instructionJson.steps 
            : [];
        const qaChecks = instructionJson.qaChecks || [];

        // View Mode: Render visual steps
        let h = '';
        let getDId = (u) => { let match = (u||'').match(/\/(?:file\/d\/|uc\?id=|open\?id=)([a-zA-Z0-9_-]+)/); return match ? match[1] : null; };

        steps.forEach((s, idx) => {
            let mediaHtml = '';
            let stepAttachments = s.attachments && s.attachments.length > 0 ? s.attachments : [s.m1, s.m2, s.m3];
            stepAttachments.forEach(m => {
                if (m && m.url) {
                    let safeUrl = String(m.url).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    let dId = getDId(m.url);
                    if (m.type === 'img') {
                        mediaHtml += `<img loading="lazy" src="${safeUrl}" style="max-height:200px; max-width:100%; object-fit:contain; border-radius:8px; border:1px solid var(--border-color); cursor:zoom-in;" data-app-click="openMediaContext" data-url="${safeUrl}" data-type="img">`;
                    } else {
                        let isNativeVid = !dId && m.type === 'vid' && (safeUrl.includes('.mp4') || safeUrl.includes('.webm') || safeUrl.includes('supabase.co'));
                        if (isNativeVid) {
                            mediaHtml += `<div class="media-thumb grid-stack" style="background:#1e293b; border-radius:8px; overflow:hidden; border:1px solid var(--border-color); cursor:zoom-in;" data-app-click="openMediaContext" data-url="${safeUrl}" data-type="vid"><video preload="none" src="${safeUrl}" style="width:100%; height:100%; object-fit:cover; opacity:0;" muted playsinline></video><div class="overlay-center-flex" style="flex-direction:column; gap:8px; z-index:1;"><i class="fa-solid fa-play" style="font-size:32px; color:white; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.5));"></i><span style="color:white; font-size:11px; font-weight:bold;">NATIVE VIDEO</span></div></div>`;
                        } else {
                            let mediaUrl = dId ? `https://drive.google.com/file/d/${dId}/preview` : safeUrl;
                            if (mediaUrl.includes('sharepoint.com') && !mediaUrl.includes('action=embedview')) mediaUrl += (mediaUrl.includes('?') ? '&' : '?') + 'action=embedview';
                            mediaHtml += `<div class="media-thumb grid-stack" style="border-radius: 8px; overflow: hidden; border: 1px solid var(--border-color); cursor: zoom-in;" data-app-click="openMediaContext" data-url="${mediaUrl}" data-type="iframe"><iframe loading="lazy" src="${mediaUrl}" style="width: 100%; height: 100%; border: none; pointer-events: none;"></iframe></div>`;
                        }
                    }
                }
            });

            h += `
            <div style="background:var(--bg-panel); border:1px solid var(--border-color); border-radius:12px; padding:20px; box-shadow:0 4px 10px rgba(0,0,0,0.1);">
                <div style="font-size:11px; font-weight:900; color:#F59E0B; margin-bottom:10px; letter-spacing:1px;">PROCEDURE STEP ${idx+1}</div>
                <div class="sop-text-rich" style="font-size:15px; line-height:1.5;">${window.safeStoredHTML(s.text)}</div>
                ${mediaHtml ? `<div style="margin-top:15px; padding-top:15px; border-top:1px dashed var(--border-color); display:flex; gap:15px; flex-wrap:wrap;">${mediaHtml}</div>` : ''}
            </div>`;
        });

        if (steps.length === 0) h = `<div style="padding:20px; color:var(--text-muted); font-style:italic;">No visual steps configured. Proceed strictly to QA Checks.</div>`;

        if (requiredBoxSku) {
            h = `
            <div style="background:rgba(245,158,11,0.1); border:1px solid #F59E0B; border-radius:12px; padding:20px; margin-bottom:10px;">
                <div style="font-size:11px; font-weight:900; color:#F59E0B; margin-bottom:5px; letter-spacing:1px;">REQUIRED SHIPPING HARNESS</div>
                <div style="font-size:18px; font-weight:900; color:var(--text-heading); font-family:monospace;">📦 ${requiredBoxSku}</div>
            </div>` + h;
        }

        if (body) body.innerHTML = window.safeHTML(h);

        // View Mode: Render Checkboxes
        if (qaChecks.length === 0) {
            if (qaList) {
                qaList.innerHTML = window.safeHTML(
                    `<div style="color:var(--text-muted); font-size:12px; font-style:italic;">No custom QA parameters required for this module. Free clear.</div>`
                );
            }
            checkPackerzSopSignoffState(); // Automatically unlocks button
        } else {
            let html = '';

            let inlineInputCounter = 0;
            function parseInputs(text) {
                return text.replace(/\[INPUT\]/gi, () => {
                    let disabledAttr = isCleared ? 'disabled' : '';
                    let valAttr = '';
                    if (isCleared) {
                        let inputTelemetry = archiveTelemetry ? archiveTelemetry.filter(t => t.type === 'input') : [];
                        let match = inputTelemetry[inlineInputCounter++];
                        let val = match ? match.value : 'OK';
                        valAttr = `value="${val.replace(/"/g, '&quot;')}"`;
                    }
                    return `<input type="text" data-app-click="stopProp" class="packerz-qa-input" ${valAttr} ${disabledAttr} placeholder="..." style="padding:2px 6px; border-radius:4px; background:rgba(0,0,0,0.3); border:1px solid var(--border-input); color:#10b981; font-family:monospace; font-size:11px; width:100px; text-transform:uppercase; margin:0 6px;" data-app-keyup="sopSignoffCheck">`;
                });
            }

            function parseInlineMedia(text) {
                text = text.replace(/\[PDF:(https?:\/\/[^\]\s"'<>`]+)\]/gi, (_, url) => {
                    const safe = packerzMarkerAttr(url);
                    return `<button type="button" data-app-click="openWindowBlank" data-url="${safe}" style="background:#ef4444; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;" class="packerz-btn-hover">📄 View PDF</button>`;
                });
                text = text.replace(/\[VID:(https?:\/\/[^\]\s"'<>`]+)\]/gi, (_, url) => {
                    const safe = packerzMarkerAttr(url);
                    return `<button type="button" data-app-click="openMediaContext" data-type="vid" data-url="${safe}" style="background:#0ea5e9; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;" class="packerz-btn-hover">🎥 Play Video</button>`;
                });
                text = text.replace(/\[IMG:(https?:\/\/[^\]\s"'<>`]+)\]/gi, (_, url) => {
                    const safe = packerzMarkerAttr(url);
                    if(url.toLowerCase().endsWith('.pdf')) {
                       return `<button type="button" data-app-click="openWindowBlank" data-url="${safe}" style="background:#ef4444; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;" class="packerz-btn-hover">📄 View PDF</button>`;
                    }
                    if(url.toLowerCase().endsWith('.mp4') || url.toLowerCase().endsWith('.webm')) {
                       return `<button type="button" data-app-click="openMediaContext" data-type="vid" data-url="${safe}" style="background:#0ea5e9; color:white; border:none; padding:4px 8px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;" class="packerz-btn-hover">🎥 Play Video</button>`;
                    }
                    return `<img src="${safe}" loading="lazy" style="max-height:100px; max-width:100%; border-radius:6px; border:1px solid var(--border-color); cursor:zoom-in; margin:4px 2px; display:inline-block; vertical-align:middle;" data-app-click="openMediaContext" data-type="img" data-url="${safe}">`;
                });
                text = text.replace(/\[SCAN:([^\]]+)\]/gi, (_, val) => {
                    return `<span style="background:rgba(14,165,233,0.15); border:1px solid #0ea5e9; color:#0ea5e9; padding:2px 8px; border-radius:12px; font-size:10px; font-weight:800; white-space:nowrap; margin:0 4px; vertical-align:middle;">📷 SCAN: ${val.trim()}</span>`;
                });
                text = text.replace(/\[BARCODE:([^\]]+)\]/gi, (_, val) => {
                    const id = `sop-bc-live-${Math.random().toString(36).slice(2,8)}`;
                    return `<svg id="${id}" data-value="${packerzMarkerAttr(val.trim())}" class="sop-barcode-svg" style="max-width:150px; background:white; padding:4px; border-radius:4px; display:inline-block; vertical-align:middle; margin:0 4px;"></svg>`;
                });
                text = text.replace(/\[QR:([^\]]+)\]/gi, (_, val) => {
                    const id = `sop-qr-live-${Math.random().toString(36).slice(2,8)}`;
                    return `<canvas id="${id}" data-value="${packerzMarkerAttr(val.trim())}" class="sop-qr-canvas" style="border-radius:4px; display:inline-block; vertical-align:middle; margin:0 4px; width:45px!important; height:45px!important;"></canvas>`;
                });
                return text;
            }

            qaChecks.forEach((line) => {
                let q = line.trim();
                if(!q) return;

                if (/^\[SCAN:(.+)\]$/i.test(q)) {
                    const itemName = q.match(/^\[SCAN:(.+)\]$/i)[1].trim();
                    const expected = getItemBarcodeValue(itemName);
                    const safeItem = itemName.replace(/"/g, '&quot;');
                    const rowId = `scan-${Math.random().toString(36).slice(2,8)}`;
                    
                    const scanConfirmed = isCleared;
                    scanConfirmations.set(rowId, scanConfirmed);
                    
                    let scanStatusText = scanConfirmed ? '✓ Scanned' : '⏳ Unscan';
                    let scanStatusColor = scanConfirmed ? '#10b981' : '#ef4444';
                    let scanConfirmedAttr = scanConfirmed ? 'true' : 'false';
                    let scanBtnDisabled = scanConfirmed ? 'disabled' : '';
                    let scanBtnOpacity = scanConfirmed ? 'opacity:0.5; cursor:not-allowed;' : '';
                    
                    html += `
                        <div id="scanrow-${rowId}" class="packerz-scan-row" data-expected="${packerzMarkerAttr(expected)}" data-confirmed="${scanConfirmedAttr}"
                             style="background:var(--bg-panel); border:1px solid ${scanConfirmed ? '#10b981' : 'var(--border-color)'}; border-radius:8px; padding:10px 12px; transition:border-color 0.3s;">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                                <div style="display:flex; align-items:center; gap:10px; flex:1; min-width:0;">
                                    <canvas id="scan-qr-${rowId}" width="56" height="56" style="border-radius:4px; flex-shrink:0;"></canvas>
                                    <div style="min-width:0;">
                                        <div style="font-size:12px; font-weight:900; color:var(--text-heading); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">📦 ${window.safeStoredHTML(itemName)}</div>
                                        <div style="font-size:10px; font-family:monospace; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${expected}</div>
                                    </div>
                                </div>
                                <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                                    <span id="scan-status-${rowId}" style="font-size:11px; color:${scanStatusColor}; font-weight:700;">${scanStatusText}</span>
                                    <button id="scan-btn-${rowId}" data-app-click="openScanner" data-expected="${packerzMarkerAttr(expected)}" data-rowid="${rowId}" data-item="${safeItem}" ${scanBtnDisabled} style="padding:6px 10px; background:#0ea5e9; color:white; border:none; border-radius:6px; font-weight:800; font-size:11px; cursor:pointer; white-space:nowrap; ${scanBtnOpacity}">📷 SCAN</button>
                                </div>
                            </div>
                        </div>`;
                    return;
                }

                if (q.startsWith('[INPUT]') && q.match(/\[INPUT\]/gi).length === 1 && q.indexOf('[INPUT]') === 0) {
                    let label = q.replace(/\[INPUT\]/ig, '').trim();
                    let safeLabel = label.replace(/"/g, '&quot;');
                    let valAttr = '';
                    let disabledAttr = '';
                    if (isCleared) {
                        disabledAttr = 'disabled';
                        let match = archiveTelemetry ? archiveTelemetry.find(t => t.type === 'input' && t.text === label) : null;
                        let val = match ? match.value : 'OK';
                        valAttr = `value="${val.replace(/"/g, '&quot;')}"`;
                    }
                    html += `
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:2px; margin-bottom:2px; padding:4px 8px; background:var(--bg-panel); border:1px solid var(--border-color); border-radius:4px;">
                            <label style="font-size:10px; font-weight:900; color:#F59E0B; text-transform:uppercase; flex-shrink:0;">${window.safeStoredHTML(label)}</label>
                            <input type="text" class="packerz-qa-input" data-label="${safeLabel}" ${valAttr} ${disabledAttr} placeholder="..." style="flex:1; padding:4px; border-radius:4px; background:var(--bg-input); border:1px solid var(--border-color); color:#fff; font-family:monospace; font-size:11px;" data-app-keyup="sopSignoffCheck">
                        </div>
                    `;
                } else if (q.startsWith('# ')) {
                    let content = parseInlineMedia(parseInputs(window.safeStoredHTML(q.substring(2).trim())));
                    html += `<div style="font-size:13px; font-weight:900; color:#10b981; margin-top:8px; border-bottom:1px solid rgba(16,185,129,0.3); padding-bottom:2px; margin-bottom:4px; display:flex; align-items:center; flex-wrap:wrap;">${content}</div>`;
                } else if (q.startsWith('> ')) {
                    let subQ = q.substring(2).trim();
                    let safeSubQ = subQ.replace(/"/g, '&quot;');
                    let content = parseInlineMedia(parseInputs(window.safeStoredHTML(subQ)));
                    let checkedAttr = '';
                    let disabledAttr = '';
                    if (isCleared) {
                        disabledAttr = 'disabled';
                        let match = archiveTelemetry ? archiveTelemetry.find(t => t.type === 'check' && t.text === subQ) : null;
                        if (!archiveTelemetry || (match && match.valid)) {
                            checkedAttr = 'checked';
                        }
                    }
                    html += `
                        <label style="display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:11px; font-weight:600; color:var(--text-muted); cursor:pointer; padding:2px 8px 2px 28px; margin-bottom:0; border-radius:4px; transition:all 0.2s;" class="packerz-qa-hover-sub">
                            <input type="checkbox" class="packerz-qa-check" data-label="${safeSubQ}" ${checkedAttr} ${disabledAttr} style="width:12px; height:12px; flex-shrink:0; cursor:pointer;" data-app-change="sopSignoffCheck">
                            <span style="display:flex; align-items:center; flex-wrap:wrap;">${content}</span>
                        </label>
                    `;
                } else {
                    if(q.startsWith('- ')) q = q.substring(2).trim();
                    let safeQ = q.replace(/"/g, '&quot;');
                    let content = parseInlineMedia(parseInputs(window.safeStoredHTML(q)));
                    let checkedAttr = '';
                    let disabledAttr = '';
                    if (isCleared) {
                        disabledAttr = 'disabled';
                        let match = archiveTelemetry ? archiveTelemetry.find(t => t.type === 'check' && t.text === safeQ) : null;
                        if (!archiveTelemetry || (match && match.valid)) {
                            checkedAttr = 'checked';
                        }
                    }
                    html += `
                        <label style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; font-size:12px; font-weight:700; color:var(--text-heading); cursor:pointer; padding:4px 8px; margin-bottom:0; border:1px solid var(--border-color); border-radius:4px; background:var(--bg-panel); transition:all 0.2s;" class="packerz-qa-hover-main">
                            <input type="checkbox" class="packerz-qa-check" data-label="${safeQ}" ${checkedAttr} ${disabledAttr} style="width:14px; height:14px; flex-shrink:0; cursor:pointer;" data-app-change="sopSignoffCheck">
                            <span style="display:flex; align-items:center; flex-wrap:wrap;">${content}</span>
                        </label>
                    `;
                }
            });
            if (qaList) qaList.innerHTML = window.safeHTML(html);

            // Hydrate QR Codes
            if (typeof QRCode !== 'undefined') {
                document.querySelectorAll('#sopViewerQAList canvas[id^="scan-qr-"]').forEach(el => {
                    const rowId = el.id.replace('scan-qr-', '');
                    const row = document.getElementById(`scanrow-${rowId}`);
                    const value = row ? row.dataset.expected : 'NGZ';
                    QRCode.toCanvas(el, value, { width: 56, margin: 0, color: { dark: '#000', light: '#fff' } }).catch(() => {});
                });

                document.querySelectorAll('#sopViewerQAList .sop-qr-canvas').forEach(el => {
                    try {
                        QRCode.toCanvas(el, el.dataset.value || 'https://neogleamz.com', {
                            margin: 1, width: 45, color: { dark: '#000', light: '#fff' }
                        }).catch(()=>{});
                    } catch(e) { console.error(e); }
                });
            }

            // Hydrate Barcodes
            if (typeof JsBarcode !== 'undefined') {
                document.querySelectorAll('#sopViewerQAList .sop-barcode-svg').forEach(el => {
                    try {
                        JsBarcode(el, el.dataset.value || 'NEOGLEAMZ', {
                            format: 'CODE128', width: 1.5, height: 40,
                            displayValue: true, fontSize: 10, margin: 4,
                            lineColor: '#000', background: '#ffffff'
                        });
                    } catch (_e) {
                        el.outerHTML = `<span style="color:#ef4444; font-size:10px;">⚠️ Barcode error</span>`;
                    }
                });
            }

            checkPackerzSopSignoffState(); // Initial check
        }

        if (isCleared && btnSignoff) {
            btnSignoff.innerText = 'QA COMPLETED ✓';
            btnSignoff.className = 'btn-green-neon';
            btnSignoff.style.opacity = '1';
            btnSignoff.style.cursor = 'not-allowed';
            btnSignoff.style.background = '#10b981';
            btnSignoff.style.color = 'white';
            btnSignoff.onclick = null;
        }

    } catch(err) {
        if (body) {
            body.innerHTML = window.safeHTML(
                `<div style='padding:40px 20px; text-align:center; color:#ef4444; font-weight:900;'>SOP Hook Failed: ${err.message}<br><br><span style="color:var(--text-muted); font-size:12px; font-weight:normal;">If this item does not strictly require a physical procedure (e.g. Raw Materials or Legacy Orders), you may click COMPLETE below to securely bypass this check.</span></div>`
            );
        }
        if (qaList) qaList.innerHTML = window.safeHTML('');
        checkPackerzSopSignoffState();
    }
};

window.loadPackerzActiveSOP = async function(orderId, sku, recipe) {
    return window.loadActiveSOP(orderId, sku, recipe, 'packerz');
};

window.executeSopPrint = function(printType) {
    try {
        const recipe = window.currentActiveSopRecipe;
        const sopData = window.currentActiveSopData;
        if(!recipe || !sopData) {
            sysLog("No active SOP data available to print.", true);
            return;
        }

        let pName = recipe;
        let steps = sopData.steps || [];
        let qaChecks = sopData.qaChecks || [];

        // Safety check
        if(!Array.isArray(steps)) steps = Object.keys(steps).map(k => steps[k]);
        if(!Array.isArray(qaChecks)) qaChecks = Object.keys(qaChecks).map(k => qaChecks[k]);

        let hasRichText = steps.length > 0;
        let hasChecklist = qaChecks.length > 0;

        let html = `<html><head><title>Packing SOP - ${pName}</title>
<style>
body { font-family: sans-serif; padding: 20px; font-size: 13px; max-width: 800px; margin: 0 auto; color: #333; }
hr { border: 0; border-top: 2px solid #10b981; margin: 20px 0; }
.header { background: rgba(16,185,129,0.05); padding: 10px; font-weight: bold; font-size: 16px; margin: 25px 0 15px 0; border-left: 5px solid #10b981; border-radius: 4px; }
.step { margin-bottom: 12px; display: flex; align-items: flex-start; gap: 12px; font-size: 14px; line-height: 1.5; }
.step-checkbox { width: 16px; height: 16px; border: 2px solid #ccc; border-radius: 3px; margin-top: 2px; flex-shrink: 0; }
.step-content { flex: 1; }
.telemetry-header { font-weight: bold; font-size: 18px; color: #10b981; margin-top: 15px; margin-bottom: 8px; border-bottom: 1px dashed #ccc; padding-bottom: 4px; }
.telemetry-subtext { font-size: 12px; color: #666; font-style: italic; margin-left: 5px; }
img { max-width: 100%; max-height: 350px; display: block; margin-top: 10px; border-radius: 6px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
a { color: #10b981; font-weight: bold; margin-right: 15px; text-decoration: none; }
h2 { margin: 0 0 5px 0; font-size: 24px; color: #111; }
h3 { margin: 0 0 10px 0; font-size: 16px; color: #555; }
.richtext-container { margin-top: 30px; padding-top: 20px; border-top: 3px solid #F59E0B; }
.richtext-container img { max-width: 100%; height: auto; }
</style></head><body>`;
        
        html += `<h2>Fulfillment & Packing SOP</h2><h3 style="color:#10b981;">Master Recipe: ${pName}</h3><hr>`;

        // CHECKLIST RENDERING (QA Checks)
        if(printType === 'checklist' || printType === 'full') {
            if(!hasChecklist) {
                html += `<p style="color:#666; font-style:italic;">No mandatory QA checklist defined for this pack.</p>`;
            } else {
                html += `<div class="header" style="color:#F59E0B; border-left-color:#F59E0B;">MANDATORY QA CHECKS</div>`;
                qaChecks.forEach((qa, idx) => {
                    let parsedHTML = typeof parseProductionTelemetryLine === 'function' ? parseProductionTelemetryLine(qa, idx) : window.safeStoredHTML(qa);
                    if (qa.startsWith('# ')) {
                        html += `<div class="step-content" style="margin-top:15px; margin-bottom:10px;">${parsedHTML}</div>`;
                    } else {
                        html += `<div class="step">
                                    <div class="step-checkbox"></div>
                                    <div class="step-content">${parsedHTML}</div>
                                 </div>`;
                    }
                });
            }
        }

        // RICH TEXT RENDERING (Visual Steps)
        if(printType === 'richtext' || printType === 'full') {
            if(!hasRichText) {
                if(printType === 'richtext') html += `<p style="color:#666; font-style:italic;">No visual packing steps configured.</p>`;
            } else {
                html += `<div class="richtext-container">
                            <h2 style="color:#F59E0B; margin-bottom:20px;">Packing Instructions</h2>`;
                
                let stepCounter = 1;
                steps.forEach((s) => {
                    html += `<div style="margin-bottom:25px; padding-bottom:15px; border-bottom:1px dashed #ccc;">
                                <strong style="color:#F59E0B; font-size:16px; display:block; margin-bottom:10px;">Pack Step ${stepCounter++}</strong>
                                <div style="font-size:15px; line-height:1.6; white-space:pre-wrap;">${typeof parseProductionTelemetryLine === 'function' ? parseProductionTelemetryLine(s.text || '', -1) : window.safeStoredHTML(s.text)}</div>
                             </div>`;
                });
                
                html += `</div>`;
            }
        }

        html += `</body></html>`;
        
        let win = window.open('', '', 'width=800,height=800');
        const safe = DOMPurify.sanitize(html);
        win.document.write(safe);
        win.document.close();
        setTimeout(() => win.print(), 700);
        
    } catch(e) {
        if(typeof sysLog === 'function') sysLog(`Print SOP Error: ${e.message}`, true);
    }
};

window.executePackerzSopPrint = window.executeSopPrint;

window.checkAllPackerzQA = function(btnElement) {
    const checkboxes = document.querySelectorAll('#sopViewerQAList .packerz-qa-check:not([disabled])');
    let changed = false;
    checkboxes.forEach(cb => {
        if (!cb.checked) {
            cb.checked = true;
            changed = true;
        }
    });
    if (changed && typeof window.checkPackerzSopSignoffState === 'function') {
        window.checkPackerzSopSignoffState();
    } else if (changed && typeof checkPackerzSopSignoffState === 'function') {
        checkPackerzSopSignoffState();
    }
    if (btnElement) {
        btnElement.innerText = '✅ Checked!';
        setTimeout(() => btnElement.innerText = '☑️ Check All', 1500);
    }
};

function checkPackerzSopSignoffState() {
    const checks = document.querySelectorAll('.packerz-qa-check');
    let allValid = true;
    checks.forEach(c => { if(!c.checked) allValid = false; });

    const inputs = document.querySelectorAll('.packerz-qa-input');
    inputs.forEach(i => { if(i.value.trim() === '') allValid = false; });

    document.querySelectorAll('.packerz-scan-row').forEach(row => {
        if (row.dataset.confirmed !== 'true') allValid = false;
    });

    const btnSignoff = document.getElementById('btnSopSignoff');
    if(btnSignoff) {
        const firstCheck = document.querySelector('.packerz-qa-check');
        const firstInput = document.querySelector('.packerz-qa-input');
        if ((firstCheck && firstCheck.disabled) || (firstInput && firstInput.disabled)) {
            btnSignoff.innerText = 'QA COMPLETED ✓';
            btnSignoff.className = 'btn-green-neon';
            btnSignoff.style.opacity = '1';
            btnSignoff.style.cursor = 'not-allowed';
            btnSignoff.style.background = '#10b981';
            btnSignoff.style.color = 'white';
            btnSignoff.onclick = null;
            return;
        }

        if(allValid) {
            btnSignoff.style.opacity = '1';
            btnSignoff.style.cursor = 'pointer';
            btnSignoff.onclick = signoffPackerzQA;
        } else {
            btnSignoff.style.opacity = '0.5';
            btnSignoff.style.cursor = 'not-allowed';
            btnSignoff.onclick = null;
        }
    }
}

async function signoffPackerzQA() {
    const orderId = window.currentActiveSopOrderId || currentPackerzQaOrderId;
    const ledgerRowId = window.currentActiveSopRowId || currentPackerzQaRowId;
    const sku = window.currentActiveSopSku || currentPackerzQaSku;
    const recipe = window.currentActiveSopRecipe || currentPackerzQaRecipe;

    if(!orderId || !sku) return;

    // Zero-Trust checks validation gate
    const checks = document.querySelectorAll('.packerz-qa-check');
    let allValid = true;
    checks.forEach(c => { if(!c.checked) allValid = false; });
    const inputs = document.querySelectorAll('.packerz-qa-input');
    inputs.forEach(i => { if(i.value.trim() === '') allValid = false; });
    document.querySelectorAll('.packerz-scan-row').forEach(row => {
        if (row.dataset.confirmed !== 'true') allValid = false;
    });
    if (!allValid) {
        alert("Cannot complete QA: Please ensure all checklists are completed and all inputs are filled out!");
        return;
    }

    let telemetryData = [];
    document.querySelectorAll('.packerz-qa-check').forEach(c => {
        telemetryData.push({ type: 'check', text: c.getAttribute('data-label'), valid: c.checked });
    });
    document.querySelectorAll('.packerz-qa-input').forEach(i => {
        telemetryData.push({ type: 'input', text: i.getAttribute('data-label'), value: i.value.trim() });
    });
    let operator_email = window.currentUser ? window.currentUser.email : 'guest_operator';
    let operator_id = window.currentUser ? window.currentUser.id : null;
    telemetryData.push({ type: 'operator', email: operator_email, id: operator_id });

    try {
        if(supabaseClient) {
            if (window.currentActiveSopType === 'packerz') {
                let qaQuery = supabaseClient.from('sales_ledger')
                    .update({
                        qa_cleared_at: new Date().toISOString()
                    });
                if (ledgerRowId) {
                    qaQuery = qaQuery.eq('id', ledgerRowId);
                } else {
                    qaQuery = qaQuery.eq('order_id', orderId).eq('storefront_sku', sku);
                }
                const { error: updErr } = await qaQuery;

                if (updErr) {
                    console.error("QA Ledger Update silently rejected heavily:", updErr);
                    alert("Critical Database Warning: Your QA Signoff was not committed to the ledger! " + updErr.message);
                    return;
                }
            } else {
                // For Batchez/Layerz, store the QA sign-off inside the work order's wip_state JSON.
                // Read the fresh wip_state first so keys written by other sessions are kept, merge only the two QA keys.
                const qaClearedAt = new Date().toISOString();
                const qaUser = (window.currentUser && window.currentUser.email) || 'System';

                const { data: freshRows, error: readErr } = await supabaseClient.from('work_orders')
                    .select('wip_state')
                    .eq('wo_id', orderId);
                if (readErr) {
                    console.error("QA Work Order read rejected:", readErr);
                    alert("Critical Database Warning: Your QA Signoff was not committed! " + readErr.message);
                    return;
                }
                if (!freshRows || freshRows.length === 0) {
                    alert("Critical Database Warning: Your QA Signoff was not committed! Work order not found.");
                    return;
                }
                let freshState = freshRows[0].wip_state;
                // Older rows may hold wip_state as a JSON string; parse it so the merge keeps every key.
                if (typeof freshState === 'string') {
                    try { freshState = JSON.parse(freshState); } catch (_e) {
                        alert("Critical Database Warning: Your QA Signoff was not committed! The work order status data could not be read.");
                        return;
                    }
                }
                const baseState = (freshState && typeof freshState === 'object' && !Array.isArray(freshState)) ? freshState : {};
                const mergedState = Object.assign({}, baseState, { qa_cleared_at: qaClearedAt, qa_user: qaUser });

                const { data: updRows, error: updErr } = await supabaseClient.from('work_orders')
                    .update({ wip_state: mergedState })
                    .eq('wo_id', orderId)
                    .select('wo_id');

                if (updErr) {
                    console.error("QA Work Order update rejected:", updErr);
                    alert("Critical Database Warning: Your QA Signoff was not committed! " + updErr.message);
                    return;
                }
                if (!updRows || updRows.length === 0) {
                    alert("Critical Database Warning: Your QA Signoff was not committed! No rows were updated (work order not found or not allowed).");
                    return;
                }

                // Patch the in-memory copies: production saves write the whole wip_state from memory,
                // so a copy without the sign-off would erase it on the next save.
                const patchQaState = (wo) => {
                    if (!wo || wo.wo_id !== orderId) return;
                    if (!wo.wip_state || typeof wo.wip_state !== 'object') wo.wip_state = {};
                    wo.wip_state.qa_cleared_at = qaClearedAt;
                    wo.wip_state.qa_user = qaUser;
                };
                if (typeof workOrdersDB !== 'undefined' && Array.isArray(workOrdersDB)) {
                    workOrdersDB.forEach(patchQaState);
                }
                if (typeof currentWO !== 'undefined') patchQaState(currentWO);
            }
        }
        archiveSOPSnapshot(orderId, sku, recipe, telemetryData);
    } catch(err) {
        console.warn("Audit tracking mathematically failed on the Edge.", err);
    }

    const domKey = ledgerRowId ? String(ledgerRowId) : `${orderId}-${sku}`;
    const rowId = `qa-row-${domKey}`;
    const btnId = `qa-btn-${domKey}`;

    const row = document.getElementById(rowId) || document.getElementById(`qa-row-${orderId}-${sku}`);
    if(row) {
        row.setAttribute('data-qa-passed', 'true');
        row.style.borderColor = '#10b981';
        row.style.background = 'rgba(16,185,129,0.05)';

        let qtyNode = row.querySelector('div:nth-child(2)');
        if(qtyNode) qtyNode.style.boxShadow = '0 0 10px rgba(16,185,129,0.5)';
    }

    const btn = document.getElementById(btnId) || document.getElementById(`qa-btn-${orderId}-${sku}`);
    if(btn) {
        btn.innerText = 'QA PASSED ✓';
        btn.className = 'btn-green-neon';
        btn.style.color = 'white';
    }

    const capturedOrderId = orderId;
    const capturedSopType = window.currentActiveSopType;
    closePackerzSopViewer();
    if (capturedSopType === 'packerz') {
        validatePackerzAssemblyButton(capturedOrderId);
    } else {
        if (typeof window.renderActiveWO === 'function') window.renderActiveWO(capturedOrderId);
    }
}

window.closePackerzSopViewer = function() {
    const modal = document.getElementById('sopViewerModal');
    if (modal) modal.style.display = 'none';
    window.isActiveSopLiveEditing = false;
    window.isPackerzLiveEditing = false;
    currentPackerzQaOrderId = null;
    currentPackerzQaRowId = null;
    currentPackerzQaSku = null;
    currentPackerzQaRecipe = null;
    window.currentActiveSopOrderId = null;
    window.currentActiveSopRowId = null;
    window.currentActiveSopSku = null;
    window.currentActiveSopRecipe = null;
    window.currentActiveSopType = null;
    window.currentActiveSopData = null;
    const btnEdit = document.getElementById('btnPackerzLiveToggleEdit');
    if (btnEdit) {
        btnEdit.innerHTML = '✏️ EDIT';
        btnEdit.className = 'btn-blue';
    }
};

function showPackerzCompletionModal(orderId, lineItems, isBulk = false) {
    return new Promise((resolve) => {
        let standardItems = [];
        let ignoredItems = [];

        lineItems.forEach(r => {
            const isIgnored = r.transaction_type === 'IGNORE' || 
                              r.transaction_type === 'Pre-Ship Exchange' || 
                              r.transaction_type === 'Post-Ship Exchange';
            if (isIgnored) {
                ignoredItems.push(r);
            } else {
                standardItems.push(r);
            }
        });

        // Group items for display if bulk
        const groupItems = (items) => {
            if (!isBulk) return items;
            let grouped = {};
            items.forEach(i => {
                let niceName = i.recipe_item_uuid;
                if (window.uuidToAllNamesMap && window.uuidToAllNamesMap[niceName]) {
                    niceName = window.uuidToAllNamesMap[niceName].join(' | ').replace(/RECIPE:::/g, '');
                }
                let key = `${niceName}|${i.transaction_type || ''}`;
                if (!grouped[key]) grouped[key] = { ...i, internal_recipe_name: niceName, qty_sold: 0 };
                grouped[key].qty_sold += i.qty_sold;
            });
            return Object.values(grouped);
        };

        const displayStandard = groupItems(standardItems);
        const displayIgnored = groupItems(ignoredItems);
        
        let orderIdDisplay = isBulk ? `${orderId.length} ORDERS SELECTED` : `ORDER ID: ${orderId}`;

        let html = `
            <div style="background:var(--bg-container); border:1px solid #10b981; border-radius:12px; box-shadow:0 10px 40px rgba(16,185,129,0.2); width:clamp(320px, 90vw, 500px); max-height:90vh; padding:25px; display:flex; flex-direction:column;">
                <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(16,185,129,0.3); padding-bottom:10px; margin-bottom:15px;">
                    <h3 style="margin:0; font-size:16px; color:#10b981; font-weight:900;">CONFIRM ASSEMBLY</h3>
                    <button id="btnCancelModalTop" class="icon-btn" style="color:var(--text-muted); font-size:16px; font-weight:bold; border:1px solid var(--border-color); cursor:pointer; background:transparent;">✕</button>
                </div>
                <div style="font-size:16px; font-weight:900; margin-bottom:10px; color:#0ea5e9; font-family:monospace; letter-spacing:1px; background:rgba(14,165,233,0.1); border:1px solid rgba(14,165,233,0.3); padding:6px 12px; border-radius:6px; align-self:flex-start;">${orderIdDisplay}</div>
                <p style="color:var(--text-muted); font-size:13px; margin:0 0 15px 0;">Please review the inventory actions below.</p>
                
                <div style="overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:8px; padding-right:5px; margin-bottom:15px;">
                    <strong style="color:var(--text-heading); font-size:12px; font-weight:800; text-transform:uppercase;">Standard Items (Deducting):</strong>
                    ${displayStandard.map(i => `
                        <div style="display:flex; align-items:flex-start; gap:8px; font-size:13px; color:var(--text-heading); background:rgba(255,255,255,0.02); padding:8px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                            <span style="color:#10b981; font-size:14px; margin-top:-1px;">✅</span>
                            <div style="flex:1; display:flex; flex-direction:column; gap:3px;">
                                <span style="font-weight:bold; line-height:1.2;">${i.qty_sold}x ${i.internal_recipe_name || (window.uuidToAllNamesMap && window.uuidToAllNamesMap[i.recipe_item_uuid] ? window.uuidToAllNamesMap[i.recipe_item_uuid].join(' | ').replace(/RECIPE:::/g, '') : i.recipe_item_uuid)}</span>
                                <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase; font-weight:600;">${i.item_type || 'Standard Item'}</span>
                            </div>
                            <span style="background:rgba(16,185,129,0.1); color:#10b981; border:1px solid rgba(16,185,129,0.3); padding:2px 6px; border-radius:4px; font-size:10px; font-weight:900;">DEDUCTING</span>
                        </div>
                    `).join('') || '<div style="color:var(--text-muted); font-size:12px; font-style:italic;">None</div>'}

                    <strong style="color:#F59E0B; margin-top:10px; font-size:12px; font-weight:800; text-transform:uppercase;">Ignored / Exchange:</strong>
                    ${displayIgnored.map(i => `
                        <div style="background:rgba(245,158,11,0.05); border:1px solid rgba(245,158,11,0.2); border-radius:6px; padding:10px; display:flex; justify-content:space-between; align-items:flex-start;">
                            <div style="display:flex; flex-direction:column; gap:3px;">
                                <span style="color:white; font-family:monospace; font-weight:700; font-size:13px; line-height:1.2;">${i.qty_sold}x ${i.internal_recipe_name || (window.uuidToAllNamesMap && window.uuidToAllNamesMap[i.recipe_item_uuid] ? window.uuidToAllNamesMap[i.recipe_item_uuid].join(' | ').replace(/RECIPE:::/g, '') : i.recipe_item_uuid)}</span>
                                <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase; font-weight:600;">${i.item_type || 'Special Item'}</span>
                            </div>
                            <span style="font-size:10px; color:#F59E0B; font-weight:900; text-transform:uppercase; margin-top:2px;">${i.transaction_type}</span>
                        </div>
                    `).join('') || '<div style="color:var(--text-muted); font-size:12px; font-style:italic;">None</div>'}
                </div>

                <div style="display:flex; justify-content:flex-end; gap:10px; border-top:1px solid rgba(16,185,129,0.3); padding-top:15px;">
                    <button id="btnCancelModal" class="btn-secondary" style="padding:8px 16px;">Cancel</button>
                    <button id="btnConfirmModal" class="btn-green-neon" style="padding:8px 16px;">Confirm & Complete</button>
                </div>
            </div>
        `;

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay active';
        overlay.style.display = 'flex';
        overlay.style.alignItems = 'center';
        overlay.style.justifyContent = 'center';
        overlay.innerHTML = window.safeHTML(html);

        document.body.appendChild(overlay);

        const cleanup = (result) => {
            overlay.remove(); 
            resolve(result);
        };

        overlay.querySelector('#btnCancelModalTop').addEventListener('click', () => cleanup(false));
        overlay.querySelector('#btnCancelModal').addEventListener('click', () => cleanup(false));
        overlay.querySelector('#btnConfirmModal').addEventListener('click', () => cleanup(true));
    });
}

/**
 * Executes the final order assembly completion, updating the internal fulfillment status to "Completed"
 * and setting the timestamp in the Supabase sales ledger.
 * @async
 * @function executePackerzCompletion
 * @param {string|number} orderId - The ID of the order being completed.
 * @returns {Promise<void>} Resolves when the completion update is fully synced with the remote database.
 */
async function executePackerzCompletion(orderId) {
    const guardKey = String(orderId);
    if (packerzInFlightCompletions.has(guardKey)) return; // a completion for this order is already mid-flight
    packerzInFlightCompletions.add(guardKey);
    try {
        const btn = document.getElementById(`btnCompleteAssembly_${orderId}`);
        const originalText = btn ? btn.innerText : 'ASSEMBLY COMPLETE';
        if (btn) {
            btn.innerText = 'LOADING...';
            btn.style.opacity = '0.7';
            btn.style.cursor = 'wait';
        }

        // 1. Fetch line items BEFORE confirming, so we can display them in the modal
        const { data: lineItems, error: itemsError } = await supabaseClient
            .from('sales_ledger')
            .select('recipe_item_uuid, qty_sold, transaction_type')
            .eq('order_id', orderId);

        if (btn) {
            btn.innerText = originalText;
            btn.style.opacity = '1';
            btn.style.cursor = 'pointer';
        }

        if (itemsError) throw itemsError;

        // 2. Display dynamic custom modal and await user action
        const isConfirmed = await showPackerzCompletionModal(orderId, lineItems);
        if (!isConfirmed) return;

        await window.executeWithButtonAction(`btnCompleteAssembly_${orderId}`, '📦 SYNCING...', '✅ QA PASSED ✓', async () => {
            // 3. Mutate the status flag to Completed globally across all grouped rows & timestamp it
            const { error } = await supabaseClient
                .from('sales_ledger')
                .update({
                    internal_fulfillment_status: 'Completed',
                    assembly_completed_at: new Date().toISOString()
                })
                .eq('order_id', orderId);

            if(error) throw error;

            // 4. Structurally deduct (upsert) the Inventory ledger
            let invMap = {};
            lineItems.forEach(r => {
                if (r.transaction_type === 'IGNORE' || r.transaction_type === 'Pre-Ship Exchange' || r.transaction_type === 'Post-Ship Exchange') return;
                
                let uuid = r.recipe_item_uuid;
                if(!uuid) return;
                
                let strKey = (window.uuidToNameMap && window.uuidToNameMap[uuid]) ? window.uuidToNameMap[uuid] : uuid;

                if(!invMap[strKey]) {
                    invMap[strKey] = { 
                        uuid: uuid,
                        sold_qty: (inventoryDB[strKey] ? parseFloat(inventoryDB[strKey].sold_qty) || 0 : 0),
                        consumed_qty: (inventoryDB[strKey] ? parseFloat(inventoryDB[strKey].consumed_qty) || 0 : 0)
                    };
                }
                
                let isFGI = false;
                let cStrKey = strKey.replace('RECIPE:::', '');
                if (typeof productsDB !== 'undefined' && productsDB[cStrKey]) isFGI = true;
                if (typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[cStrKey]) isFGI = true;

                if (isFGI) {
                    invMap[strKey].sold_qty += r.qty_sold;
                } else {
                    invMap[strKey].consumed_qty += r.qty_sold;
                }
            });

            let invPayload = Object.keys(invMap).map(strKey => {
                if(!inventoryDB[strKey]) inventoryDB[strKey] = {consumed_qty:0, manual_adjustment:0, produced_qty:0, sold_qty:0, min_stock:0, scrap_qty:0};
                inventoryDB[strKey].sold_qty = invMap[strKey].sold_qty;
                inventoryDB[strKey].consumed_qty = invMap[strKey].consumed_qty;
                return { item_uuid: invMap[strKey].uuid, consumed_qty: inventoryDB[strKey].consumed_qty, manual_adjustment: inventoryDB[strKey].manual_adjustment, produced_qty: inventoryDB[strKey].produced_qty, sold_qty: inventoryDB[strKey].sold_qty, min_stock: inventoryDB[strKey].min_stock, scrap_qty: inventoryDB[strKey].scrap_qty };
            });

            if (invPayload.length > 0) {
                const { error: invError } = await supabaseClient.from('inventory_consumption').upsert(invPayload, {onConflict:'item_uuid'});
                if (invError) throw new Error("Inventory Deduction Error: " + invError.message);
            }

            if (typeof renderInventoryTable === 'function') renderInventoryTable();

            // 2. Clear Active UI Node
            document.getElementById('packerzActiveQueue').innerHTML = window.safeHTML(
                '<div style="text-align:center; padding:40px; color:var(--text-muted); font-size:13px; font-style:italic; opacity:0.6;">Select an order from the queue to functionally open the SOP terminal.</div>'
            );

            if (typeof window.teSyncTask === 'function') {
                await window.teSyncTask('packerz', orderId, 'complete');
            }

            // 3. Re-Sync Live Queue
            fetchUnfulfilledOrders();
        });
    } catch(err) {
        console.error("Completion Error", err);
        alert("CRITICAL ERROR: Failed to close out structural order constraints. \n" + err.message);
    } finally {
        packerzInFlightCompletions.delete(guardKey);
    }
}

/**
 * Unarchives a completed order, returning it to the active queue and dynamically adjusting inventory values.
 * @async
 * @function unarchivePackerzOrder
 * @param {string|number} orderId - The target Order ID.
 * @param {boolean} [skipConfirm=false] - Skip the confirmation prompt.
 * @param {boolean} [skipSync=false] - Skip the UI reload.
 * @returns {Promise<void>} Resolves when the order unarchival process is complete.
 */
window.unarchivePackerzOrder = async function(orderId, skipConfirm = false, skipSync = false) {
    if(!skipConfirm && !confirm(`Are you absolutely sure you want to UNARCHIVE Order ${orderId} and return it to the active queue?`)) return;

    try {
        // 1. Fetch specific line items for this order and structurally refund (upsert) the Inventory ledger
        const { data: lineItems, error: itemsError } = await supabaseClient
            .from('sales_ledger')
            .select('recipe_item_uuid, qty_sold, transaction_type')
            .eq('order_id', orderId);

        if (itemsError) throw itemsError;

        let invMap = {};
        lineItems.forEach(r => {
            if (r.transaction_type === 'IGNORE' || r.transaction_type === 'Pre-Ship Exchange' || r.transaction_type === 'Post-Ship Exchange') return;
            let uuid = r.recipe_item_uuid;
            if(!uuid) return;
            
            let strKey = (window.uuidToNameMap && window.uuidToNameMap[uuid]) ? window.uuidToNameMap[uuid] : uuid;
            
            if(!invMap[uuid]) {
                invMap[uuid] = { 
                    strKey: strKey, 
                    sold_qty: (inventoryDB[strKey] ? parseFloat(inventoryDB[strKey].sold_qty) || 0 : 0),
                    consumed_qty: (inventoryDB[strKey] ? parseFloat(inventoryDB[strKey].consumed_qty) || 0 : 0)
                };
            }
            
            let isFGI = false;
            let cStrKey = strKey.replace('RECIPE:::', '');
            if (typeof productsDB !== 'undefined' && productsDB[cStrKey]) isFGI = true;
            if (typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[cStrKey]) isFGI = true;

            if (isFGI) {
                invMap[uuid].sold_qty -= r.qty_sold;
            } else {
                invMap[uuid].consumed_qty -= r.qty_sold;
            }
        });
        let invPayload = Object.keys(invMap).map(uuid => {
            let strKey = invMap[uuid].strKey;
            if(!inventoryDB[strKey]) inventoryDB[strKey] = {consumed_qty:0, manual_adjustment:0, produced_qty:0, sold_qty:0, min_stock:0, scrap_qty:0};
            inventoryDB[strKey].sold_qty = invMap[uuid].sold_qty;
            inventoryDB[strKey].consumed_qty = invMap[uuid].consumed_qty;
            return { item_uuid: uuid, consumed_qty: inventoryDB[strKey].consumed_qty, manual_adjustment: inventoryDB[strKey].manual_adjustment, produced_qty: inventoryDB[strKey].produced_qty, sold_qty: inventoryDB[strKey].sold_qty, min_stock: inventoryDB[strKey].min_stock, scrap_qty: inventoryDB[strKey].scrap_qty };
        });

        if (invPayload.length > 0) {
            const { error: invError } = await supabaseClient.from('inventory_consumption').upsert(invPayload, {onConflict:'item_uuid'});
            if (invError) throw new Error("Inventory Refund Error: " + invError.message);
        }

        if (typeof renderInventoryTable === 'function') renderInventoryTable();

        const { error } = await supabaseClient
            .from('sales_ledger')
            .update({
                internal_fulfillment_status: 'Awaiting Assembly',
                assembly_completed_at: null,
                qa_cleared_at: null
            })
            .eq('order_id', orderId);

        if(error) throw error;
        if (typeof window.teSyncTask === 'function') { await window.teSyncTask('packerz', orderId, 'restore'); }

        // Immediately delete the snapshot from the archive so it re-enters the QA pipeline cleanly
        await supabaseClient.from('sop_archives').delete().eq('order_id', orderId);

        // Re-Sync Live Queues (using a slight timeout to guarantee Supabase indexing propagation)
        if (!skipSync) {
            setTimeout(() => {
                if (typeof fetchUnfulfilledOrders === 'function') fetchUnfulfilledOrders();
                loadSOPAuditLog();
            }, 400);
        }

    } catch(err) {
        console.error("Unarchive Error", err);
        alert("CRITICAL ERROR: Failed to unarchive order. \n" + err.message);
    }
}


// ==========================================
// PACKERZ: BLUEPRINT ADMIN SOP EDITOR
// ==========================================

// BATCHEZ-Legacy Logic Movers
window.addPackerzSOPRow = function(btn) {
    let newRow = document.createElement('div');
    const sku = btn ? (btn.getAttribute('data-prodid') || currentPackerzQaSku || 'unknown') : (currentPackerzQaSku || 'unknown');
    const sopType = btn ? (btn.getAttribute('data-soptype') || 'packerz') : 'packerz';
    newRow.innerHTML = window.safeHTML(window.generateEditableSOPRow({text:""}, 999, sku, sopType));
    let rowNode = newRow.firstElementChild;
    if (btn && btn.closest) {
        let currentRow = btn.closest('.sop-step-row');
        if (currentRow && currentRow.parentNode) {
            currentRow.parentNode.insertBefore(rowNode, currentRow.nextSibling);
            return;
        }
    }
    let wrapper = document.getElementById('packerzSopEditorArea');
    if (wrapper) wrapper.appendChild(rowNode);
}

// ============================================================
// SOP MEDIA PICKER — Supabase Storage 'sop-media' bucket
// ============================================================

const SOP_MEDIA_BUCKET = 'sop-media';
let currentSOPMediaFolder = '';   // '' = bucket root
window.activeSOPTextAreaId = window.activeSOPTextAreaId || 'productionAdminQA'; // Memory for multi-module targeting

// Library mode: browse and manage only (upload, new folder, move, delete). Nothing is inserted and the
// editor / worker-photo targets are never changed. Reset by closeSOPMediaPicker() and by a normal open.
let sopMediaLibraryMode = false;
// One busy lock shared by upload / new folder / move / delete (released in finally).
let sopMediaBusy = false;
// Drag data type set only by the picker's own drag start; drops carrying anything else are ignored.
const SOP_MEDIA_DRAG_TYPE = 'application/x-neogleamz-sop-media-path';
const SOP_MEDIA_DELETE_MAX_DEPTH = 10;
const SOP_MEDIA_REMOVE_BATCH = 100;
const SOP_MEDIA_LIST_PAGE = 1000;
const SOP_MEDIA_SUBTITLE_INSERT = 'Browse folders, upload files, and insert image tokens into your checklist.';
const SOP_MEDIA_SUBTITLE_LIBRARY = 'Browse, upload, move and delete files. Nothing is inserted into a checklist.';
const SOP_MEDIA_BUSY_TEXT = 'Another media action is still running';

/** A clean relative storage path: non-empty, no leading slash, no empty / "." / ".." segment. */
function isSafeSOPMediaPath(p) {
    if (typeof p !== 'string' || p === '' || p.startsWith('/')) return false;
    return p.split('/').every(seg => seg !== '' && seg !== '.' && seg !== '..');
}

/** Writes plain text to the picker status line; returns the element (or null when absent). */
let sopMediaStatusHideTimer = null;

function setSOPMediaStatus(text, color) {
    // A newer message cancels an older pending hide, so it stays visible.
    if (sopMediaStatusHideTimer) { clearTimeout(sopMediaStatusHideTimer); sopMediaStatusHideTimer = null; }
    const statusEl = document.getElementById('sopMediaUploadStatus');
    if (!statusEl) return null;
    statusEl.style.display = 'block';
    statusEl.style.color = color;
    statusEl.textContent = text;
    return statusEl;
}

function hideSOPMediaStatusLater(ms) {
    if (sopMediaStatusHideTimer) clearTimeout(sopMediaStatusHideTimer);
    sopMediaStatusHideTimer = setTimeout(() => {
        sopMediaStatusHideTimer = null;
        const statusEl = document.getElementById('sopMediaUploadStatus');
        if (statusEl) { statusEl.style.display = 'none'; statusEl.style.color = '#0ea5e9'; }
    }, ms);
}

function setSOPMediaControlsBusy(busy) {
    const folderBtn = document.querySelector('[data-click="click_createSOPMediaFolder"]');
    if (folderBtn) folderBtn.disabled = busy;
    const input = document.getElementById('sopMediaUploadInput');
    if (input) input.disabled = busy;
}

/** Takes the shared busy lock; shows the busy message and returns false when another action runs. */
function sopMediaTryLock() {
    if (sopMediaBusy) {
        setSOPMediaStatus(SOP_MEDIA_BUSY_TEXT, '#f59e0b');
        return false;
    }
    sopMediaBusy = true;
    setSOPMediaControlsBusy(true);
    return true;
}

function sopMediaUnlock() {
    sopMediaBusy = false;
    setSOPMediaControlsBusy(false);
}

/** Shows the library-mode or insert-mode sub-heading and TAKE PHOTO button (both ids optional). */
function applySopMediaMode() {
    const subtitle = document.getElementById('sopMediaSubtitle');
    if (subtitle) subtitle.textContent = sopMediaLibraryMode ? SOP_MEDIA_SUBTITLE_LIBRARY : SOP_MEDIA_SUBTITLE_INSERT;
    const photoBtn = document.getElementById('sopMediaTakePhotoBtn');
    if (photoBtn) photoBtn.style.display = sopMediaLibraryMode ? 'none' : 'flex';
}

/** Library mode counts only while the picker is shown; a picker hidden some other way resets it. */
function isSOPMediaLibraryActive() {
    if (!sopMediaLibraryMode) return false;
    const modal = document.getElementById('sopMediaPickerModal');
    if (modal && modal.style.display === 'none') {
        sopMediaLibraryMode = false;
        applySopMediaMode();
        return false;
    }
    return true;
}

/** True when insertSOPToken has somewhere to put a token. */
function sopMediaHasInsertTarget() {
    if (window.activeWorkerPhotoTarget) return true;
    const id = window.activeSOPTextAreaId;
    if (id === 'richText') return !!window.activeRichTextContainer;
    if (id === 'attachment') return !!window.activeAttachmentInput;
    return !!(id && document.getElementById(id));
}

async function openSOPMediaPicker(taId = 'productionAdminQA', options = {}) {
    sopMediaLibraryMode = !!(options && options.libraryMode);
    if (!sopMediaLibraryMode) window.activeSOPTextAreaId = taId;
    currentSOPMediaFolder = '';
    const modal = document.getElementById('sopMediaPickerModal');
    if (modal) modal.style.display = 'flex';
    applySopMediaMode();
    updateSOPMediaBreadcrumb();
    await refreshSOPMediaGrid();
}

// SOP editor toolbar "Library" button (token click_openSOPMediaLibrary): browse and manage only.
window.openSOPMediaLibrary = function () {
    return openSOPMediaPicker(window.activeSOPTextAreaId, { libraryMode: true });
};

function closeSOPMediaPicker() {
    const modal = document.getElementById('sopMediaPickerModal');
    if (modal) modal.style.display = 'none';
    sopMediaLibraryMode = false;
    applySopMediaMode();
    // Reset upload input so same file can be re-uploaded
    const input = document.getElementById('sopMediaUploadInput');
    if (input) input.value = '';
}

/** Creates an element with optional inline style and plain text (never parsed as HTML). */
function sopMediaEl(tag, cssText, text) {
    const el = document.createElement(tag);
    if (cssText) el.style.cssText = cssText;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
}

/** Replaces the grid with one full-width message line (text only). */
function sopMediaGridMessage(grid, text, cssText) {
    grid.textContent = '';
    grid.appendChild(sopMediaEl('div', cssText || 'grid-column:1/-1; text-align:center; padding:40px; color:var(--text-muted); font-style:italic;', text));
}

async function refreshSOPMediaGrid() {
    const grid = document.getElementById('sopMediaGrid');
    if (!grid) return;
    sopMediaGridMessage(grid, 'Loading...');
    updateSOPMediaBreadcrumb();
    const libraryMode = isSOPMediaLibraryActive();

    try {
        const { data, error } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).list(currentSOPMediaFolder, {
            limit: 300, sortBy: { column: 'name', order: 'asc' }
        });
        if (error) throw error;

        const folders = (data || []).filter(f => f.id === null && f.name !== '.emptyFolderPlaceholder');
        const files   = (data || []).filter(f => f.id !== null && f.name !== '.emptyFolderPlaceholder');

        if (folders.length === 0 && files.length === 0) {
            sopMediaGridMessage(grid, currentSOPMediaFolder ? 'This folder is empty.' : 'No files yet. Upload your first image above.');
            return;
        }
        grid.textContent = '';

        // Back-navigation card (also a drop target for moving a file up one level)
        if (currentSOPMediaFolder) {
            const parentParts = currentSOPMediaFolder.split('/');
            parentParts.pop();
            const parentPath = parentParts.join('/');
            const upCard = sopMediaEl('div', 'background:var(--bg-panel); border:1px dashed var(--border-color); border-radius:8px; cursor:pointer; transition:all 0.2s; display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:110px; gap:6px;');
            upCard.onmouseover = () => upCard.style.borderColor = '#0ea5e9';
            upCard.onmouseout  = () => upCard.style.borderColor = 'var(--border-color)';
            upCard.onclick = () => navigateSOPMediaFolder(parentPath);
            upCard.ondragover = (e) => { e.preventDefault(); upCard.style.borderColor = '#10b981'; };
            upCard.ondragleave = (_e) => { upCard.style.borderColor = 'var(--border-color)'; };
            upCard.ondrop = (e) => sopHandleDrop(e, parentPath);
            upCard.appendChild(sopMediaEl('div', 'font-size:28px; color:var(--text-muted);', '⬆'));
            upCard.appendChild(sopMediaEl('div', 'font-size:10px; color:var(--text-muted); font-weight:700;', 'Parent Folder'));
            grid.appendChild(upCard);
        }

        // Folder cards
        folders.forEach(folder => {
            const fullPath = currentSOPMediaFolder ? `${currentSOPMediaFolder}/${folder.name}` : folder.name;
            const card = sopMediaEl('div', 'background:var(--bg-panel); border:1px solid var(--border-color); border-radius:8px; cursor:pointer; transition:all 0.2s; min-height:110px; padding:8px;');
            card.classList.add('grid-stack');
            card.ondragover = (e) => { e.preventDefault(); card.style.borderColor = '#10b981'; card.style.backgroundColor = 'rgba(16,185,129,0.1)'; };
            card.ondragleave = (_e) => { card.style.borderColor = 'var(--border-color)'; card.style.backgroundColor = 'var(--bg-panel)'; };
            card.ondrop = (e) => sopHandleDrop(e, fullPath);
            card.onmouseover = () => { card.style.borderColor = '#10b981'; card.style.transform = 'translateY(-2px)'; };
            card.onmouseout  = () => { card.style.borderColor = 'var(--border-color)'; card.style.transform = ''; };

            const open = sopMediaEl('div', 'flex-direction:column; gap:6px; z-index:0;');
            open.className = 'overlay-center-flex';
            open.setAttribute('data-click', 'click_navigateSOPMediaFolder');
            open.dataset.path = fullPath;
            open.appendChild(sopMediaEl('div', 'font-size:36px;', '📁'));
            open.appendChild(sopMediaEl('div', 'font-size:10px; color:var(--text-muted); text-align:center; word-break:break-word; font-weight:700;', folder.name));

            const actions = sopMediaEl('div', 'z-index:1;');
            actions.className = 'top-right-action-flex';
            const del = sopMediaEl('button', 'background:rgba(239,68,68,0.15); border:none; color:#ef4444; border-radius:4px; width:22px; height:22px; font-size:10px; cursor:pointer; display:flex; justify-content:center; align-items:center;', '🗑️');
            del.setAttribute('data-click', 'click_deleteSOPMedia');
            del.dataset.path = fullPath;
            del.dataset.folder = 'true';
            del.title = 'Delete Folder';
            actions.appendChild(del);

            card.appendChild(open);
            card.appendChild(actions);
            grid.appendChild(card);
        });

        // File cards
        files.forEach(file => {
            const filePath = currentSOPMediaFolder ? `${currentSOPMediaFolder}/${file.name}` : file.name;
            const { data: urlData } = supabaseClient.storage.from(SOP_MEDIA_BUCKET).getPublicUrl(filePath);
            // URL guard: https only; a refused URL shows the document icon and offers no insert token.
            const safeUrl = (typeof window.parseSafeMediaUrl === 'function') ? window.parseSafeMediaUrl(urlData && urlData.publicUrl) : null;
            const isImg = /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(file.name);
            const sizeKb = file.metadata?.size ? Math.round(file.metadata.size / 1024) : '?';
            const card = sopMediaEl('div', 'background:var(--bg-panel); border:1px solid var(--border-color); border-radius:8px; overflow:hidden; cursor:grab; transition:all 0.2s; display:flex; flex-direction:column;');
            card.draggable = true;
            card.classList.add('grid-stack');
            card.ondragstart = (e) => sopHandleDragStart(e, filePath);
            card.onmouseover = () => { card.style.borderColor = '#0ea5e9'; card.style.transform = 'translateY(-2px)'; };
            card.onmouseout  = () => { card.style.borderColor = 'var(--border-color)'; card.style.transform = ''; };

            const content = sopMediaEl('div', 'flex-grow:1; display:flex; flex-direction:column; z-index:0;');
            if (!libraryMode && safeUrl !== null) {
                content.setAttribute('data-click', 'click_insertSOPToken');
                content.dataset.token = `[IMG:${safeUrl}]`;
            }
            if (isImg && safeUrl !== null) {
                const img = sopMediaEl('img', 'width:100%; height:110px; object-fit:cover; pointer-events:none;');
                img.setAttribute('loading', 'lazy');
                img.setAttribute('src', safeUrl);
                content.appendChild(img);
            } else {
                content.appendChild(sopMediaEl('div', 'height:110px; display:flex; align-items:center; justify-content:center; font-size:36px; pointer-events:none;', '📄'));
            }
            const nameEl = sopMediaEl('div', 'padding:6px 8px; font-size:10px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none;', file.name);
            nameEl.title = file.name;
            content.appendChild(nameEl);
            content.appendChild(sopMediaEl('div', 'padding:0 8px 6px; font-size:10px; color:var(--text-muted); pointer-events:none;', `${sizeKb} KB`));

            const actions = sopMediaEl('div', 'z-index:1;');
            actions.className = 'top-right-action-flex';
            const del = sopMediaEl('button', 'background:rgba(239,68,68,0.85); border:1px solid #ef4444; color:white; border-radius:4px; width:22px; height:22px; font-size:10px; cursor:pointer; display:flex; justify-content:center; align-items:center;', '🗑️');
            del.className = 'packerz-sop-delete-btn';
            del.setAttribute('data-click', 'click_deleteSOPMedia');
            del.dataset.path = filePath;
            del.dataset.folder = 'false';
            del.title = 'Delete File';
            actions.appendChild(del);

            card.appendChild(content);
            card.appendChild(actions);
            grid.appendChild(card);
        });
    } catch(e) {
        grid.textContent = '';
        const box = sopMediaEl('div', 'grid-column:1/-1; text-align:center; padding:20px; color:#ef4444; font-size:12px;',
            `⚠️ Could not load media library: ${(e && e.message) ? e.message : String(e)}`);
        box.appendChild(document.createElement('br'));
        box.appendChild(sopMediaEl('span', 'font-size:11px; color:var(--text-muted);', `Ensure the '${SOP_MEDIA_BUCKET}' bucket exists with public read access.`));
        grid.appendChild(box);
    }
}

async function uploadSOPMedia(file) {
    if (!file) return;

    // Strict web-safe extensions check
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'video/mp4', 'video/webm', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
        alert(`UPLOAD REJECTED: Unsupported File Format.\n\nOnly standard web formats are supported:\n- Images: JPG, PNG, WEBP, GIF, SVG\n- Videos: MP4, WEBM\n- Documents: PDF\n\nExtensions like .AVI, .TIF, or .MOV are generally incompatible with browser playback and restricted by the media bucket.`);
        const input = document.getElementById('sopMediaUploadInput');
        if (input) input.value = '';
        return;
    }

    if (!sopMediaTryLock()) {
        const busyInput = document.getElementById('sopMediaUploadInput');
        if (busyInput) busyInput.value = '';
        return;
    }
    setSOPMediaStatus(`⬆ Uploading ${file.name}...`, '#0ea5e9');

    try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileName = `${Date.now()}-${safeName}`;
        const path = currentSOPMediaFolder ? `${currentSOPMediaFolder}/${fileName}` : fileName;
        const { error } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).upload(path, file, {
            cacheControl: '3600', upsert: false
        });
        if (error) throw error;

        const { data: urlData } = supabaseClient.storage.from(SOP_MEDIA_BUCKET).getPublicUrl(path);
        const where = currentSOPMediaFolder ? ' to ' + currentSOPMediaFolder : '';
        // Insert only in insert mode and only when a target box exists (library mode inserts nothing).
        const canInsert = !isSOPMediaLibraryActive() && sopMediaHasInsertTarget();
        setSOPMediaStatus(canInsert ? `✅ Uploaded${where} — inserting token...` : `✅ Uploaded${where}`, '#10b981');
        if (canInsert) insertSOPToken(`[IMG:${urlData.publicUrl}]`);
        hideSOPMediaStatusLater(2500);
        await refreshSOPMediaGrid();
    } catch(e) {
        setSOPMediaStatus(`❌ Upload failed: ${(e && e.message) ? e.message : String(e)}`, '#ef4444');
    } finally {
        sopMediaUnlock();
        const input = document.getElementById('sopMediaUploadInput');
        if (input) input.value = '';
    }
}

// Inserts a token at the cursor position in the QA textarea
function insertSOPToken(token) {
    // Library mode (toolbar Library button) is browse-and-manage only: never insert anywhere.
    if (isSOPMediaLibraryActive()) return;

    if (window.activeWorkerPhotoTarget) {
        const urlMatch = String(token || '').match(/\[IMG:([^\]]+)\]/i);
        if (urlMatch) {
            // URL guard: validate first; fail closed if the guard helper is missing.
            const safeUrl = (typeof window.parseSafeMediaUrl === 'function') ? window.parseSafeMediaUrl(urlMatch[1]) : null;
            const targetDiv = document.getElementById(`worker-photo-res-${window.activeWorkerPhotoTarget}`);
            if (typeof window.parseSafeMediaUrl !== 'function') {
                if (typeof window.sysLog === 'function') window.sysLog('[URL Guard] parseSafeMediaUrl unavailable; photo not attached', true);
            } else if (safeUrl === null) {
                if (typeof window.refuseUnsafeUrl === 'function') window.refuseUnsafeUrl();
            } else if (targetDiv) {
                targetDiv.style.display = 'block';
                const label = window.activeWorkerPhotoLabel || 'Camera Log';
                // Built with DOM APIs: the URL and label are attribute values, never parsed as HTML.
                const img = document.createElement('img');
                img.setAttribute('src', safeUrl);
                img.setAttribute('loading', 'lazy');
                img.style.cssText = 'max-height:100px; border-radius:6px; border:1px solid var(--border-color); cursor:zoom-in; display:inline-block;';
                img.setAttribute('data-click', 'click_openImage');
                img.setAttribute('data-url', safeUrl);
                const hidden = document.createElement('input');
                hidden.type = 'hidden';
                hidden.className = 'packerz-qa-input';
                hidden.setAttribute('data-label', label);
                hidden.setAttribute('value', safeUrl);
                targetDiv.textContent = '';
                targetDiv.appendChild(img);
                targetDiv.appendChild(hidden);
            }
        }
        window.activeWorkerPhotoTarget = null;
        window.activeWorkerPhotoLabel = null;
        closeSOPMediaPicker();
        return;
    }

    if (window.activeSOPTextAreaId === 'richText') {
        const urlMatch = token.match(/\[IMG:(https?:\/\/[^\]\s"'<>`]+)\]/i);
        if (urlMatch) {
            // URL guard: validate first; fail closed if the guard helper is missing.
            const safeUrl = (typeof window.parseSafeMediaUrl === 'function') ? window.parseSafeMediaUrl(urlMatch[1]) : null;
            if (typeof window.parseSafeMediaUrl !== 'function') {
                if (typeof window.sysLog === 'function') window.sysLog('[URL Guard] parseSafeMediaUrl unavailable; image not inserted', true);
            } else if (safeUrl === null) {
                if (typeof window.refuseUnsafeUrl === 'function') window.refuseUnsafeUrl();
            } else if (window.activeRichTextContainer) {
                const rtc = window.activeRichTextContainer;
                rtc.focus();
                const sel = window.getSelection();
                if (window.activeRichTextRange && sel) {
                    sel.removeAllRanges();
                    sel.addRange(window.activeRichTextRange);
                }
                // Build the image token with DOM APIs (no HTML string parsing of the URL).
                const imgEl = document.createElement('img');
                imgEl.src = safeUrl;
                imgEl.style.cssText = 'max-height:100px; border-radius:6px; vertical-align:middle; cursor:zoom-in; margin:2px;';
                imgEl.setAttribute('data-click', 'click_openImage');
                imgEl.setAttribute('data-url', safeUrl);
                const spacer = document.createTextNode(' ');
                const frag = document.createDocumentFragment();
                frag.appendChild(imgEl);
                frag.appendChild(spacer);
                // Insert at the caret when it sits inside the editor; otherwise append at the end.
                let range = (sel && sel.rangeCount > 0) ? sel.getRangeAt(0) : null;
                if (!range || !rtc.contains(range.commonAncestorContainer)) {
                    range = document.createRange();
                    range.selectNodeContents(rtc);
                    range.collapse(false);
                }
                range.deleteContents();
                range.insertNode(frag);
                // Place the caret after the inserted spacer, as insertHTML did.
                const after = document.createRange();
                after.setStartAfter(spacer);
                after.collapse(true);
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(after);
                }
                // insertHTML fired an input event; keep that side effect for any dirty-state listeners.
                rtc.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }
        window.activeSOPTextAreaId = null;
        window.activeRichTextRange = null;
        window.activeRichTextContainer = null;
        closeSOPMediaPicker();
        return;
    }

    if (window.activeSOPTextAreaId === 'attachment') {
        const urlMatch = token.match(/\[IMG:(https?:\/\/[^\]\s"'<>`]+)\]/i);
        if (urlMatch) {
            const url = urlMatch[1];
            if (window.activeAttachmentInput) {
                window.activeAttachmentInput.value = url;
                // Dispatch input event to trigger any unsaved changes state if needed
                window.activeAttachmentInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }
        window.activeSOPTextAreaId = null;
        window.activeAttachmentInput = null;
        closeSOPMediaPicker();
        return;
    }

    const ta = document.getElementById(window.activeSOPTextAreaId);
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const before = ta.value.substring(0, start);
    const after = ta.value.substring(end);
    // Insert on its own line for block tokens
    const needsNewlineBefore = before.length > 0 && !before.endsWith('\n');
    const needsNewlineAfter = after.length > 0 && !after.startsWith('\n');
    ta.value = before + (needsNewlineBefore ? '\n' : '') + token + (needsNewlineAfter ? '\n' : '') + after;
    ta.focus();

    if (window.activeSOPTextAreaId === 'productionAdminQA' && typeof renderProductionTelemetryPreview === 'function') {
        renderProductionTelemetryPreview();
    } else if (window.activeSOPTextAreaId === 'packerzLiveInlineQA' && typeof renderPackerzLiveInlineTelemetryPreview === 'function') {
        renderPackerzLiveInlineTelemetryPreview();
    } else if (window.activeSOPTextAreaId && window.activeSOPTextAreaId.startsWith('inlineSopQA_') && typeof inlineRenderTelemetryPreview === 'function') {
        inlineRenderTelemetryPreview(window.activeSOPTextAreaId.replace('inlineSopQA_', ''));
    }

    closeSOPMediaPicker();
}

window.click_workerTakePhoto = function(e) {
    if(typeof e !== 'undefined' && e) e.preventDefault();
    let ctx = e.target.dataset.ctx || e.target.closest('.worker-photo-btn')?.dataset.ctx;
    let label = e.target.dataset.label || e.target.closest('.worker-photo-btn')?.dataset.label || 'Camera Log';
    if(ctx) {
        window.activeWorkerPhotoTarget = ctx;
        window.activeWorkerPhotoLabel = label;
        window.activeSOPTextAreaId = null; // Clear out the editor context
        if(typeof openSOPSnapshotCamera === 'function') openSOPSnapshotCamera();
    }
};

// ============================================================
// SOP MEDIA BROWSER — Folder Navigation & Guide
// ============================================================

function navigateSOPMediaFolder(path) {
    currentSOPMediaFolder = path;
    refreshSOPMediaGrid();
}

function updateSOPMediaBreadcrumb() {
    const el = document.getElementById('sopMediaBreadcrumb');
    if (!el) return;
    el.textContent = '';
    // Built with DOM APIs: folder names and paths are text / data attributes, never parsed as HTML.
    const root = document.createElement('span');
    root.style.cssText = 'color:#0ea5e9; font-weight:700;';
    root.textContent = '📁 Root';
    el.appendChild(root);
    if (!currentSOPMediaFolder) return;
    root.style.cursor = 'pointer';
    root.setAttribute('data-click', 'click_navigateSOPMediaFolder');
    root.dataset.path = '';
    const parts = currentSOPMediaFolder.split('/');
    let cum = '';
    parts.forEach((p, i) => {
        cum += (i === 0 ? '' : '/') + p;
        const last = i === parts.length - 1;
        const sep = document.createElement('span');
        sep.style.cssText = 'color:var(--text-muted); margin:0 2px;';
        sep.textContent = '›';
        el.appendChild(document.createTextNode(' '));
        el.appendChild(sep);
        el.appendChild(document.createTextNode(' '));
        const crumb = document.createElement('span');
        crumb.textContent = p;
        if (last) {
            crumb.style.cssText = 'color:var(--text-heading); font-weight:900;';
        } else {
            crumb.style.cssText = 'color:#0ea5e9; cursor:pointer;';
            crumb.setAttribute('data-click', 'click_navigateSOPMediaFolder');
            crumb.dataset.path = cum;
        }
        el.appendChild(crumb);
    });
}

// ---- Drag and Drop Moving ----
function sopHandleDragStart(e, sourcePath) {
    // Only the picker's own drag type is read on drop (a plain-text drop from outside is ignored).
    if (e && e.dataTransfer) e.dataTransfer.setData(SOP_MEDIA_DRAG_TYPE, sourcePath);
}

async function sopHandleDrop(e, destFolder) {
    e.preventDefault();
    const dropTarget = e.currentTarget;
    if (dropTarget && dropTarget.style) {
        dropTarget.style.borderColor = 'var(--border-color)';
        dropTarget.style.backgroundColor = 'var(--bg-panel)';
    }

    const dt = e.dataTransfer;
    const sourcePath = (dt && typeof dt.getData === 'function') ? dt.getData(SOP_MEDIA_DRAG_TYPE) : '';
    // Path checks: clean relative source; destination is the root ('') or a clean relative folder.
    if (!isSafeSOPMediaPath(sourcePath)) return;
    if (typeof destFolder !== 'string' || (destFolder !== '' && !isSafeSOPMediaPath(destFolder))) return;

    const fileName = sourcePath.split('/').pop();
    const destPath = destFolder ? `${destFolder}/${fileName}` : fileName;
    if (sourcePath === destPath) return;

    if (!sopMediaTryLock()) return;
    try {
        setSOPMediaStatus(`📦 Relocating file to ${destFolder || 'Root'}...`, '#f59e0b');

        // Attempt native move (requires UPDATE RLS)
        const { error: moveError } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).move(sourcePath, destPath);
        let finalError = moveError?.message;

        // Fallback: If UPDATE policy blocks .move (Returns Object not found), execute Copy(INSERT) + Remove(DELETE)
        if (moveError) {
            setSOPMediaStatus(`📦 Native move blocked by Edge Policy. Attempting clone bypass...`, '#f59e0b');
            const { error: copyError } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).copy(sourcePath, destPath);
            if (!copyError) {
                const { error: removeError } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).remove([sourcePath]);
                // A failed remove leaves the original in place, so report it instead of "moved".
                finalError = removeError ? `Copied, but the original could not be removed: ${removeError.message}` : null;
            } else {
                finalError = copyError.message;
            }
        }

        if (finalError) {
            setSOPMediaStatus(`❌ Move failed: ${finalError}`, '#ef4444');
        } else {
            setSOPMediaStatus(`✅ Moved successfully.`, '#10b981');
            hideSOPMediaStatusLater(2000);
        }
    } catch (err) {
        setSOPMediaStatus(`❌ Move failed: ${(err && err.message) ? err.message : String(err)}`, '#ef4444');
    } finally {
        sopMediaUnlock();
    }
    // Refresh after every attempt: a partial move (copied, original kept) must show both files.
    await refreshSOPMediaGrid();
}

// ---- Deletion & Creation ----

/** Lists every entry of one folder, page by page. */
async function listAllSOPMediaEntries(folderPath) {
    const bucket = supabaseClient.storage.from(SOP_MEDIA_BUCKET);
    const entries = [];
    for (let page = 0; page < 100; page++) {
        const { data, error } = await bucket.list(folderPath, { limit: SOP_MEDIA_LIST_PAGE, offset: page * SOP_MEDIA_LIST_PAGE });
        if (error) throw error;
        const rows = data || [];
        entries.push(...rows);
        if (rows.length < SOP_MEDIA_LIST_PAGE) break;
    }
    return entries;
}

/**
 * Collects every file path under a folder (all nested levels) plus each folder's placeholder.
 * Refuses (throws, nothing removed) when the folder is nested deeper than SOP_MEDIA_DELETE_MAX_DEPTH.
 */
async function collectSOPMediaFolderPaths(folderPath, depth = 0) {
    if (depth >= SOP_MEDIA_DELETE_MAX_DEPTH) {
        throw new Error(`folders are nested more than ${SOP_MEDIA_DELETE_MAX_DEPTH} levels deep; nothing was deleted.`);
    }
    const paths = [];
    const entries = await listAllSOPMediaEntries(folderPath);
    for (const entry of entries) {
        if (!entry || typeof entry.name !== 'string' || entry.name === '') continue;
        const childPath = `${folderPath}/${entry.name}`;
        if (entry.id === null) {
            paths.push(...await collectSOPMediaFolderPaths(childPath, depth + 1));
        } else {
            paths.push(childPath);
        }
    }
    paths.push(`${folderPath}/.emptyFolderPlaceholder`);
    return Array.from(new Set(paths));
}

window.deleteSOPMedia = async function(path, isFolder) {
    if (!isSafeSOPMediaPath(path)) { setSOPMediaStatus('❌ Delete refused: invalid path.', '#ef4444'); return; }
    if (sopMediaBusy) { setSOPMediaStatus(SOP_MEDIA_BUSY_TEXT, '#f59e0b'); return; }
    if (!confirm(`⚠️ Are you sure you want to permanently delete:\n\n${path}\n\n${isFolder ? `This will permanently delete ALL files and folders inside it (up to ${SOP_MEDIA_DELETE_MAX_DEPTH} levels deep)!` : ""}`)) return;
    if (!sopMediaTryLock()) return;

    setSOPMediaStatus(`🗑️ Deleting...`, '#ef4444');
    try {
        const pathsToDelete = isFolder ? await collectSOPMediaFolderPaths(path, 0) : [path];
        const bucket = supabaseClient.storage.from(SOP_MEDIA_BUCKET);
        for (let i = 0; i < pathsToDelete.length; i += SOP_MEDIA_REMOVE_BATCH) {
            const { error } = await bucket.remove(pathsToDelete.slice(i, i + SOP_MEDIA_REMOVE_BATCH));
            if (error) throw error;
        }
        setSOPMediaStatus(`✅ Deleted successfully.`, '#10b981');
        hideSOPMediaStatusLater(2000);
    } catch (e) {
        setSOPMediaStatus(`❌ Delete failed: ${(e && e.message) ? e.message : String(e)}`, '#ef4444');
    } finally {
        sopMediaUnlock();
    }
    // Refresh on success and on error (a part-way failure may have removed some files).
    await refreshSOPMediaGrid();
}

window.createSOPMediaFolder = async function() {
    if (sopMediaBusy) { setSOPMediaStatus(SOP_MEDIA_BUSY_TEXT, '#f59e0b'); return; }
    const name = prompt('Enter folder name (letters, numbers, hyphens):');
    if (!name || !name.trim()) return;
    const safe = name.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (!safe) { alert('Invalid folder name.'); return; }
    if (!sopMediaTryLock()) return;
    const fullPath = currentSOPMediaFolder ? `${currentSOPMediaFolder}/${safe}/.emptyFolderPlaceholder` : `${safe}/.emptyFolderPlaceholder`;
    let created = false;
    try {
        setSOPMediaStatus(`📁 Creating folder "${safe}"...`, '#0ea5e9');
        const blob = new Blob([''], { type: 'text/plain' });
        const { error } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).upload(fullPath, blob, { upsert: true });
        if (error) throw error;
        setSOPMediaStatus(`✅ Folder "${safe}" created`, '#0ea5e9');
        hideSOPMediaStatusLater(2000);
        created = true;
    } catch (e) {
        setSOPMediaStatus(`❌ Failed: ${(e && e.message) ? e.message : String(e)}`, '#ef4444');
    } finally {
        sopMediaUnlock();
    }
    if (created) await refreshSOPMediaGrid();
}

function openSOPTokenGuide()  { document.getElementById('sopTokenGuideModal').style.display = 'flex'; }
window.closeSOPTokenGuide = function() { document.getElementById('sopTokenGuideModal').style.display = 'none'; }

// ============================================================
// SOP QA ARCHIVE — snapshot SOP at moment of QA sign-off
// Called from signoffPackerzQA() after sales_ledger update
// ============================================================

async function archiveSOPSnapshot(orderId, sku, recipeName, capturedTelemetry) {
    try {
        let targetUuid = window.uuidToAllNamesMap ? Object.keys(window.uuidToAllNamesMap).find(uuid => window.uuidToAllNamesMap[uuid].includes(`RECIPE:::${sku}`) || window.uuidToAllNamesMap[uuid].includes(sku)) : sku;
        
        // Fetch the live SOP at the moment of sign-off (may be null for products without a formal SOP)
        const { data: sopRows } = await supabaseClient
            .from('pack_ship_sops')
            .select('instruction_json, required_box_sku')
            .eq('recipe_item_uuid', targetUuid);
        
        const sopData = sopRows && sopRows.length > 0 ? sopRows[0] : null;
        const telemetryData = capturedTelemetry || [];

        const { error: insErr } = await supabaseClient.from('sop_archives').insert({
            order_id: orderId,
            internal_recipe_name: recipeName,
            qa_passed_at: new Date().toISOString(),
            packer_telemetry: telemetryData,
            sop_snapshot: sopData ? JSON.parse(sopData.instruction_json || '{}') : null,
            required_box_sku: sopData ? (sopData.required_box_sku || '') : ''
        });

        if (insErr) {
            console.error('SOP archive write rejected:', insErr.message, insErr.details);
        }
    } catch(e) {
        console.warn('SOP archive write failed (non-critical):', e.message);
    }
}

// ============================================================
// SOP AUDIT LOG MODAL
// ============================================================

let sopAuditLogCache = [];

window.openSOPAuditLog = async function() {
    document.getElementById('sopAuditLogModal').style.display = 'flex';
    await loadSOPAuditLog();
}

window.closeSOPAuditLog = function() {
    document.getElementById('sopAuditLogModal').style.display = 'none';
}

async function loadSOPAuditLog() {
    const body = document.getElementById('sopAuditLogBody');
    body.innerHTML = window.safeHTML(
        `<div style="text-align:center; padding:40px; color:var(--text-muted);">Loading archive records...</div>`
    );

    try {
        const { data, error } = await supabaseClient
            .from('sop_archives')
            .select('*')
            .order('qa_passed_at', { ascending: false })
            .limit(200);

        if (error) throw error;

        const rawData = data || [];

        if (rawData.length > 0) {
            const orderIds = [...new Set(rawData.map(a => a.order_id))];
            const { data: ledgerData } = await supabaseClient
                .from('sales_ledger')
                .select('order_id, sale_date, assembly_completed_at, internal_fulfillment_status')
                .in('order_id', orderIds);

            let ledgerMap = {};
            if(ledgerData) ledgerData.forEach(row => ledgerMap[row.order_id] = row);

            // Filter out ghost archives where the order was unarchived back to Awaiting Assembly
            const validData = rawData.filter(a => {
                const lp = ledgerMap[a.order_id];
                if (!lp || lp.internal_fulfillment_status !== 'Completed') return false;

                a._sale_date = lp.sale_date;
                a._completed_at = lp.assembly_completed_at;
                return true;
            });

            // Group valid items purely by order_id
            const orderGroups = {};
            validData.forEach(a => {
                let k = a.order_id;
                if (!orderGroups[k]) {
                    orderGroups[k] = {
                        order_id: a.order_id,
                        _sale_date: a._sale_date,
                        _completed_at: a._completed_at,
                        items: {}
                    };
                }

                // Deduplicate item-level snapshots
                let recipeKey = a.internal_recipe_name;
                if (!orderGroups[k].items[recipeKey] || new Date(a.qa_passed_at) > new Date(orderGroups[k].items[recipeKey].qa_passed_at)) {
                    orderGroups[k].items[recipeKey] = a;
                }
            });

            // Convert to array and sort by latest completion mathematically map down
            sopAuditLogCache = Object.values(orderGroups).map(g => {
                g.items = Object.values(g.items);
                return g;
            });
            sopAuditLogCache.sort((a,b) => new Date(b._completed_at) - new Date(a._completed_at));
            // Convert to array and sort by latest completion mathematically map down
            sopAuditLogCache = Object.values(orderGroups).map(g => {
                g.items = Object.values(g.items);
                return g;
            });
            sopAuditLogCache.sort((a,b) => new Date(b._completed_at) - new Date(a._completed_at));

        } else {
            sopAuditLogCache = [];
        }

        renderSOPAuditLogRows(sopAuditLogCache);
    } catch(e) {
        body.innerHTML = window.safeHTML(`<div style="text-align:center; padding:20px; color:#ef4444;">
            ⚠️ Could not load audit log: ${e.message}<br>
            <span style="font-size:11px; color:var(--text-muted);">Make sure the 'sop_archives' table exists in Supabase.</span>
        </div>`);
    }
}

window.filterSOPAuditLog = function() {
    const q = (document.getElementById('sopAuditSearch')?.value || '').toLowerCase().trim();
    if (!q) { renderSOPAuditLogRows(sopAuditLogCache); return; }
    const filtered = sopAuditLogCache.filter(r =>
        (r.order_id || '').toLowerCase().includes(q) ||
        (r.internal_recipe_name || '').toLowerCase().includes(q)
    );
    renderSOPAuditLogRows(filtered);
}

function renderSOPAuditLogRows(rows) {
    const body = document.getElementById('sopAuditLogBody');
    if (!rows || rows.length === 0) {
        body.innerHTML = window.safeHTML(
            `<div style="text-align:center; padding:40px; color:var(--text-muted); font-style:italic;">No QA archive records found yet. Records are created automatically when a QA sign-off is completed.</div>`
        );
        return;
    }

    body.innerHTML = window.safeHTML(rows.map((order, i) => {
        const placedDt = order._sale_date ? new Date(order._sale_date).toLocaleString() : 'N/A';
        const completedDt = order._completed_at ? new Date(order._completed_at).toLocaleString() : 'N/A';

        let totalChecks = 0;
        let totalPassed = 0;
        let recipeNames = [];

        const itemsHtml = (order.items || []).map((item, _idx) => {
            const telemetry = Array.isArray(item.packer_telemetry) ? item.packer_telemetry : [];
            const checks    = telemetry.filter(t => t.type === 'check');
            const inputs    = telemetry.filter(t => t.type === 'input');
            const operator  = telemetry.find(t => t.type === 'operator');
            const operatorEmail = operator ? operator.email : 'guest_operator';
            const passed    = checks.filter(c => c.valid).length;
            const total     = checks.length;

            totalChecks += total;
            totalPassed += passed;
            recipeNames.push(item.internal_recipe_name);

            return `
            <div style="margin-bottom:15px; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:15px;">
                <div style="font-size:13px; font-weight:900; color:#0ea5e9; margin-bottom:10px;">📦 ${item.internal_recipe_name} <span style="font-size:10px; color:var(--text-muted); float:right;">Signed by ${operatorEmail} at ${item.qa_passed_at ? new Date(item.qa_passed_at).toLocaleTimeString() : 'N/A'}</span></div>
                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div>
                        <div style="font-size:11px; font-weight:900; color:#10b981; letter-spacing:1px; margin-bottom:8px;">TELEMETRY CHECKS</div>
                        ${checks.length === 0 ? '<div style="color:var(--text-muted); font-size:12px; font-style:italic;">None recorded</div>' :
                          checks.map(c => `
                            <div style="display:flex; align-items:flex-start; flex-wrap:wrap; gap:8px; font-size:12px; font-weight:700; color:var(--text-heading); padding:4px 8px; margin-bottom:4px; border:1px solid ${c.valid ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}; border-radius:4px; background:var(--bg-panel);">
                                <span style="font-size:14px; line-height:1; flex-shrink:0;">${c.valid ? '✅' : '❌'}</span>
                                <span style="display:flex; align-items:flex-start; flex-wrap:wrap; flex:1; margin-top:1px; color:${c.valid ? '#10b981' : '#ef4444'};">${window.safeStoredHTML(c.text)}</span>
                            </div>
                          `).join('')}
                        ${inputs.length > 0 ? `<div style="font-size:11px; font-weight:900; color:#F59E0B; letter-spacing:1px; margin:10px 0 6px;">INPUT VALUES</div>
                        ${inputs.map(inp => `
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px; padding:4px 8px; background:var(--bg-panel); border:1px solid var(--border-color); border-radius:4px;">
                                <label style="font-size:10px; font-weight:900; color:#F59E0B; text-transform:uppercase; flex-shrink:0;">${window.safeStoredHTML(inp.text)}</label>
                                <input type="text" disabled value="${String(inp.value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}" style="flex:1; padding:4px; border-radius:4px; background:var(--bg-input); border:1px solid var(--border-color); color:#10b981; font-family:monospace; font-size:11px;">
                            </div>
                        `).join('')}` : ''}
                    </div>
                    <div>
                        <button class="packerz-blueprint-btn" data-click="click_toggleOriginalBlueprint" style="background:transparent; border:1px solid #0ea5e9; color:#0ea5e9; padding:6px 12px; border-radius:6px; font-size:10px; font-weight:bold; cursor:pointer;">View Original Blueprint</button>
                        <div style="display:none; font-size:11px; color:var(--text-muted); background:rgba(0,0,0,0.15); padding:10px; border-radius:6px; max-height:150px; overflow-y:auto; font-family:monospace; line-height:1.6; margin-top:8px;">
                            <div style="font-size:10px; font-weight:900; color:#0ea5e9; letter-spacing:1px; margin-bottom:6px;">IMMUTABLE SNAPSHOT:</div>
                            ${formatSOPSnapshotPreview(item.sop_snapshot)}
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('');

        let sumRecipes = recipeNames.join(', ');
        if (sumRecipes.length > 30) sumRecipes = sumRecipes.substring(0, 27) + '...';
        if (!sumRecipes) sumRecipes = "LEGACY ARCHIVE ITEM";

        return `
        <div style="background:var(--bg-panel); border:1px solid var(--border-color); border-radius:10px; overflow:hidden;">
            <!-- Row header —— always visible -->
            <div class="packerz-audit-row" style="display:flex; align-items:center; gap:12px; padding:12px 16px; cursor:pointer;"
                 data-click="click_toggleSOPAuditDetail" data-target="sop-audit-detail-${i}">
                <input type="checkbox" class="packerz-archive-cb" data-order-id="${order.order_id}" style="width:16px; height:16px; cursor:pointer;" data-app-click="stopProp">
                <div style="background:#10b981; color:white; padding:4px 10px; border-radius:20px; font-size:11px; font-weight:900; flex-shrink:0;">✓ QA PASSED</div>
                <div style="font-weight:900; color:var(--text-heading); font-size:13px; max-width:80px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex-shrink:0;">${order.order_id || '—'}</div>
                <div style="font-size:12px; color:#0ea5e9; font-weight:700; flex:1;">${sumRecipes} <span style="color:var(--text-muted); font-size:10px;">(${(order.items || []).length} items)</span></div>

                <!-- Timestamp Block -->
                <div style="display:flex; flex-direction:column; gap:2px; flex-shrink:0; text-align:right;">
                    <div style="font-size:10px; color:var(--text-muted);"><span style="color:#f59e0b; font-weight:bold;">PLACED:</span> ${placedDt}</div>
                    <div style="font-size:10px; color:var(--text-muted);"><span style="color:#10b981; font-weight:bold;">CLOSED:</span> ${completedDt}</div>
                </div>

                <div style="font-size:11px; color:${totalPassed === totalChecks && totalChecks > 0 ? '#10b981' : '#f59e0b'}; font-weight:700; flex-shrink:0; margin-left:10px;">${totalPassed}/${totalChecks} checks</div>
                <button class="packerz-unarchive-btn" data-click="click_unarchivePackerzOrder" data-id="${order.order_id}" style="background:rgba(239,68,68,0.15); color:#ef4444; border:1px solid rgba(239,68,68,0.5); padding:4px 12px; border-radius:4px; font-size:10px; font-weight:900; cursor:pointer; flex: none; white-space: nowrap; width: max-content;">UNARCHIVE</button>
                <div style="color:var(--text-muted); font-size:12px; margin-left:8px;">▼</div>
            </div>

            <!-- Expandable detail -->
            <div id="sop-audit-detail-${i}" style="display:none; padding:16px; border-top:1px solid var(--border-color); background:var(--bg-body);">
                ${itemsHtml}
            </div>
        </div>`;
    }).join(""));
}

window.toggleSOPAuditDetail = function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function formatSOPSnapshotPreview(snapshot) {
    if (!snapshot) return '<span style="color:var(--text-muted);">No snapshot saved.</span>';
    try {
        const steps = snapshot.steps || [];
        const qa    = snapshot.qaChecks || [];
        let out = '';
        if (qa.length) out += qa.map(l => `<div style="color:#10b981;">${window.safeStoredHTML(l)}</div>`).join('');
        if (steps.length) out += `<div style="margin-top:6px; color:#0ea5e9;">${steps.length} packing step(s) recorded.</div>`;
        return out || '<span style="color:var(--text-muted);">Empty SOP snapshot.</span>';
    } catch(e) { return `<span style="color:#ef4444;">Parse error: ${e.message}</span>`; }
}

// ============================================================
// CAMERA SCANNER ENGINE — html5-qrcode
// ============================================================

let _html5QrScanner = null;     // active Html5Qrcode instance
let _activeScanRowId = null;    // which scan row is being confirmed

async function openCameraScanner(expectedValue, rowId, itemName) {
    _activeScanRowId = rowId;

    // Show the modal
    const modal = document.getElementById('sopCameraModal');
    modal.style.display = 'flex';
    document.getElementById('sopCameraItemName').innerText = itemName || expectedValue;
    document.getElementById('sopCameraExpected').innerText = `Expected: ${expectedValue}`;
    document.getElementById('sopCameraStatus').innerText = 'Point at the QR code on the bin label...';
    document.getElementById('sopCameraStatus').style.color = 'rgba(255,255,255,0.7)';

    // Clear previous reader instance
    if (_html5QrScanner) {
        try { await _html5QrScanner.stop(); } catch(e) { console.error(e); }
        _html5QrScanner = null;
    }
    // Clear the DOM element so html5-qrcode can re-mount
    const readerEl = document.getElementById('sopCameraReader');
    readerEl.innerHTML = window.safeHTML('');

    try {
        _html5QrScanner = new Html5Qrcode('sopCameraReader');
        await _html5QrScanner.start(
            { facingMode: 'environment' },   // rear camera
            { 
                fps: 30,
                    disableFlip: true,
                    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
                    qrbox: function(vw, _vh) { return { width: Math.floor(vw * 0.55), height: Math.floor(vw * 0.25) }; },
                    aspectRatio: 1.0, 
                    
                    formatsToSupport: [ window.Html5QrcodeSupportedFormats.QR_CODE, window.Html5QrcodeSupportedFormats.CODE_128 ]
            },
            (decodedText) => handleScanResult(decodedText, expectedValue, rowId),
            () => {}  // suppress per-frame errors
        );
    } catch(err) {
        document.getElementById('sopCameraStatus').innerText = `❌ Camera error: ${err.message || err}`;
        document.getElementById('sopCameraStatus').style.color = '#ef4444';
    }
}

async function closeCameraScanner() {
    if (_html5QrScanner) {
        try { await _html5QrScanner.stop(); } catch(e) { console.error(e); }
        _html5QrScanner = null;
    }
    document.getElementById('sopCameraModal').style.display = 'none';
    document.getElementById('sopCameraReader').innerHTML = window.safeHTML('');
    _activeScanRowId = null;
}

async function handleScanResult(decodedText, expectedValue, rowId) {
    const scanned = (decodedText || '').trim();
    const row     = document.getElementById(`scanrow-${rowId}`);
    const status  = document.getElementById(`scan-status-${rowId}`);
    const btn     = document.getElementById(`scan-btn-${rowId}`);

    if (scanned === expectedValue) {
        // ✅ Match — confirm the row
        closeCameraScanner();
        if (row)    { row.dataset.confirmed = 'true'; row.style.borderColor = '#10b981'; row.style.background = 'rgba(16,185,129,0.06)'; }
        if (status) { status.innerText = '✅ Confirmed'; status.style.color = '#10b981'; }
        if (btn)    { btn.innerText = '✓ SCANNED'; btn.className = 'btn-green-neon'; btn.disabled = true; }
        // Record in the telemetry Map
        scanConfirmations.set(rowId, true);
        checkPackerzSopSignoffState();
    } else {
        // ❌ Mismatch — flash warning, keep camera open
        const statusEl = document.getElementById('sopCameraStatus');
        if (statusEl) {
            statusEl.innerText = `⚠️ Wrong item — scanned: ${scanned}\nExpected: ${expectedValue}`;
            statusEl.style.color = '#ef4444';
            setTimeout(() => {
                statusEl.innerText = 'Point at the QR code on the bin label...';
                statusEl.style.color = 'rgba(255,255,255,0.7)';
            }, 2500);
        }
    }
}

// --- PACKERZ EVENT DELEGATION ---
if (!window.isPackerzListenerBound) {
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-app-click]');
        if (!btn) return;
        const action = btn.dataset.appClick;
        
        if (action === 'openSopTerminal') {
            if(typeof openPackerzSopTerminal === 'function') openPackerzSopTerminal(window.currentPackerzGroupedOrders[btn.dataset.orderId]);
        } else if (action === 'loadActiveSOP') {
            if(typeof window.loadActiveSOP === 'function') window.loadActiveSOP(btn.dataset.orderId, btn.dataset.sku, btn.dataset.recipe, 'packerz', btn.dataset.rowId || null);
        } else if (action === 'signoffQA') {
            if(typeof signoffPackerzQA === 'function') signoffPackerzQA();
        } else if (action === 'openSOPMediaInline') {
            window.activeSOPTextAreaId = 'packerzLiveInlineQA';
            if(typeof openSOPMediaPicker === 'function') openSOPMediaPicker('packerzLiveInlineQA');
        } else if (action === 'openSOPTokenGuide') {
            if(typeof openSOPTokenGuide === 'function') openSOPTokenGuide();
        } else if (action === 'openSOPSnapshotCameraInline') {
            if(typeof click_openSOPSnapshotCameraInline === 'function') click_openSOPSnapshotCameraInline();
        } else if (action === 'togglePackerzSOPPreview') {
            if(typeof toggleHorizontalPreview === 'function') toggleHorizontalPreview('packerzInlineSopLeftPane', 'packerzLiveInlinePreviewCol', btn);
        } else if (action === 'saveInlineSOP') {
            if(typeof savePackerzLiveInlineSOP === 'function') savePackerzLiveInlineSOP();
        } else if (action === 'addInlineSOPRow') {
            if(typeof window.addPackerzSOPRow === 'function') window.addPackerzSOPRow(btn);
        } else if (action === 'openMediaContext') {
            // URL guard: https-only + media type whitelist. Fail closed if the guard helper is missing.
            if (typeof window.openSafeMedia === 'function') {
                window.openSafeMedia(btn.dataset.url, btn.dataset.type);
            } else if (typeof window.sysLog === 'function') {
                window.sysLog('[URL Guard] openSafeMedia unavailable; link blocked', true);
            }
        } else if (action === 'stopProp') {
            e.stopPropagation();
        } else if (action === 'openWindowBlank') {
            e.preventDefault(); e.stopPropagation();
            if (typeof window.openSafeUrl === 'function') {
                window.openSafeUrl(btn.dataset.url);
            } else if (typeof window.sysLog === 'function') {
                window.sysLog('[URL Guard] openSafeUrl unavailable; link blocked', true);
            }
        } else if (action === 'openScanner') {
            if(typeof openCameraScanner === 'function') openCameraScanner(btn.dataset.expected, btn.dataset.rowid, btn.dataset.item);
        } else if (action === 'executeCompletion') {
            if(typeof executePackerzCompletion === 'function') executePackerzCompletion(btn.dataset.orderId);
        }
    });

    document.addEventListener('change', (e) => {
        const el = e.target;
        if (el.dataset.appChange === 'updateItemType') {
            if(typeof updatePackerzItemType === 'function') updatePackerzItemType(el.dataset.orderId, el.dataset.sku, el.value, el.dataset.recipe, el.dataset.rowId || null);
        } else if (el.dataset.appChange === 'sopSignoffCheck') {
            if(typeof checkPackerzSopSignoffState === 'function') checkPackerzSopSignoffState();
        }
    });

    document.addEventListener('input', (e) => {
        const el = e.target;
        if (el.dataset.appInput === 'renderSOPPreview') {
            if(typeof renderPackerzLiveInlineTelemetryPreview === 'function') renderPackerzLiveInlineTelemetryPreview();
        }
    });

    document.addEventListener('keyup', (e) => {
        const el = e.target;
        if (el.dataset.appKeyup === 'sopSignoffCheck') {
            if(typeof checkPackerzSopSignoffState === 'function') checkPackerzSopSignoffState();
        }
    });

    window.isPackerzListenerBound = true;
}

window.click_checkAllArchive = function() {
    document.querySelectorAll('.packerz-archive-cb').forEach(cb => cb.checked = true);
};

window.click_uncheckAllArchive = function() {
    document.querySelectorAll('.packerz-archive-cb').forEach(cb => cb.checked = false);
};

window.click_unarchiveSelectedArchive = async function() {
    const checked = Array.from(document.querySelectorAll('.packerz-archive-cb:checked'));
    if (checked.length === 0) {
        alert("Please select at least one order to unarchive.");
        return;
    }
    if (!confirm(`Are you absolutely sure you want to UNARCHIVE ${checked.length} orders and return them to the active queue?`)) return;

    for (const cb of checked) {
        const id = cb.dataset.orderId;
        if (id) await window.unarchivePackerzOrder(id, true, true);
    }
    
    setTimeout(() => {
        if (typeof fetchUnfulfilledOrders === 'function') fetchUnfulfilledOrders();
        loadSOPAuditLog();
    }, 400);
};

window.click_checkAllQueue = function() {
    document.querySelectorAll('.packerz-queue-cb').forEach(cb => cb.checked = true);
};

window.click_uncheckAllQueue = function() {
    document.querySelectorAll('.packerz-queue-cb').forEach(cb => cb.checked = false);
};

let packerzBulkFulfillInFlight = false;

window.click_bulkAdminFulfillPackerzOrders = async function() {
    if (packerzBulkFulfillInFlight) return;
    const checked = Array.from(document.querySelectorAll('.packerz-queue-cb:checked'));
    if (checked.length === 0) {
        alert("Please select at least one order to bulk fulfill.");
        return;
    }

    const orderIds = checked.map(cb => cb.dataset.orderId);
    const flaggedOrders = orderIds.filter(id => window.currentPackerzGroupedOrders && window.currentPackerzGroupedOrders[id]?.hasDuplicateWarning);
    if (flaggedOrders.length > 0) {
        alert(`Cannot bulk fulfill: Duplicate line items detected on order(s) ${flaggedOrders.join(', ')}. Reconcile in ORDERZ first to prevent 2x inventory deduction.`);
        return;
    }

    packerzBulkFulfillInFlight = true;
    try {
        const { data: lineItems, error: itemsError } = await supabaseClient
            .from('sales_ledger')
            .select('order_id, recipe_item_uuid, qty_sold, transaction_type')
            .in('order_id', orderIds);

        if (itemsError) throw itemsError;

        const isConfirmed = await showPackerzCompletionModal(orderIds, lineItems, true);
        if (!isConfirmed) return;

        const updatePromises = orderIds.map(orderId => supabaseClient
            .from('sales_ledger')
            .update({
                internal_fulfillment_status: 'Completed',
                assembly_completed_at: new Date().toISOString()
            })
            .eq('order_id', orderId)
            .then(res => {
                if (!res.error && typeof window.teSyncTask === 'function') {
                    return window.teSyncTask('packerz', orderId, 'complete').then(() => res);
                }
                return res;
            })
        );
        await Promise.all(updatePromises);

        let invMap = {};
        lineItems.forEach(r => {
            if (r.transaction_type === 'IGNORE' || r.transaction_type === 'Pre-Ship Exchange' || r.transaction_type === 'Post-Ship Exchange') return;
            
            let uuid = r.recipe_item_uuid;
            if(!uuid) return;
            
            let strKey = (window.uuidToNameMap && window.uuidToNameMap[uuid]) ? window.uuidToNameMap[uuid] : uuid;

            if(!invMap[strKey]) {
                invMap[strKey] = { 
                    uuid: uuid,
                    sold_qty: (inventoryDB[strKey] ? parseFloat(inventoryDB[strKey].sold_qty) || 0 : 0),
                    consumed_qty: (inventoryDB[strKey] ? parseFloat(inventoryDB[strKey].consumed_qty) || 0 : 0)
                };
            }
            
            // Increment logic for bulk fulfillment
            let isFGI = false;
            if (typeof productsDB !== 'undefined' && productsDB[strKey.replace('RECIPE:::', '')]) isFGI = true;
            if (typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[strKey.replace('RECIPE:::', '')]) isFGI = true;
            
            if (isFGI) {
                invMap[strKey].sold_qty += r.qty_sold;
            } else {
                invMap[strKey].consumed_qty += r.qty_sold;
            }
        });
        
        let invPayload = Object.keys(invMap).map(strKey => {
            if(!inventoryDB[strKey]) inventoryDB[strKey] = {consumed_qty:0, manual_adjustment:0, produced_qty:0, sold_qty:0, min_stock:0, scrap_qty:0};
            inventoryDB[strKey].sold_qty = invMap[strKey].sold_qty;
            inventoryDB[strKey].consumed_qty = invMap[strKey].consumed_qty;
            return { item_uuid: invMap[strKey].uuid, consumed_qty: inventoryDB[strKey].consumed_qty, manual_adjustment: inventoryDB[strKey].manual_adjustment, produced_qty: inventoryDB[strKey].produced_qty, sold_qty: inventoryDB[strKey].sold_qty, min_stock: inventoryDB[strKey].min_stock, scrap_qty: inventoryDB[strKey].scrap_qty };
        });

        if (invPayload.length > 0) {
            const { error: invError } = await supabaseClient.from('inventory_consumption').upsert(invPayload, {onConflict:'item_uuid'});
            if (invError) throw new Error("Inventory Deduction Error: " + invError.message);
        }

        if (typeof renderInventoryTable === 'function') renderInventoryTable();

        document.getElementById('packerzActiveQueue').innerHTML = window.safeHTML(
            '<div style="text-align:center; padding:40px; color:var(--text-muted); font-size:13px; font-style:italic; opacity:0.6;">Select an order from the queue to functionally open the SOP terminal.</div>'
        );

        fetchUnfulfilledOrders();
        
    } catch(err) {
        console.error("Bulk Completion Error", err);
        alert("CRITICAL ERROR: Failed to execute bulk fulfillment. \n" + err.message);
    } finally {
        packerzBulkFulfillInFlight = false;
    }
};

// ============================================================
// SOP WEBRTC CAMERA SNAPSHOT (AUTHORING)
// ============================================================

let sopSnapshotStream = null;

window.click_openSOPSnapshotCameraInline = function(_e) {
    window.activeSOPTextAreaId = 'packerzLiveInlineQA';
    openSOPSnapshotCamera();
};

window.click_openSOPSnapshotCamera = function(_e) {
    if(window.activeSOPTextAreaId) {
        openSOPSnapshotCamera();
    } else {
        alert("Please click this from within an active SOP editor text area.");
    }
};

window.openSOPSnapshotCamera = async function() {
    const modal = document.getElementById('sopSnapshotModal');
    if(!modal) return;
    
    modal.style.display = 'flex';
    
    // Show Selection Area, Hide Webcam and Remote Areas
    const selArea = document.getElementById('sopSnapshotSelectionArea');
    const webArea = document.getElementById('sopSnapshotWebcamArea');
    const remArea = document.getElementById('sopSnapshotRemoteArea');
    
    if (selArea) selArea.style.display = 'flex';
    if (webArea) webArea.style.display = 'none';
    if (remArea) remArea.style.display = 'none';

    // A phone pairing channel opens only when remote mode starts; end any leftover pairing here.
    endCameraPairing();
};

window.click_closeSOPSnapshotCamera = function() {
    const modal = document.getElementById('sopSnapshotModal');
    const video = document.getElementById('sopSnapshotVideo');
    
    if(sopSnapshotStream) {
        sopSnapshotStream.getTracks().forEach(track => track.stop());
        sopSnapshotStream = null;
    }
    if(video) video.srcObject = null;
    if(modal) modal.style.display = 'none';

    // Remove the pairing channel, clear its timers and drop the pairing
    endCameraPairing();
};

window.click_backToSOPCameraSelection = function() {
    if(sopSnapshotStream) {
        sopSnapshotStream.getTracks().forEach(track => track.stop());
        sopSnapshotStream = null;
    }
    const video = document.getElementById('sopSnapshotVideo');
    if(video) video.srcObject = null;
    
    const selArea = document.getElementById('sopSnapshotSelectionArea');
    const webArea = document.getElementById('sopSnapshotWebcamArea');
    const remArea = document.getElementById('sopSnapshotRemoteArea');
    
    if (selArea) selArea.style.display = 'flex';
    if (webArea) webArea.style.display = 'none';
    if (remArea) remArea.style.display = 'none';

    // Remove the pairing channel, clear its timers and drop the pairing so no phone action is heard
    endCameraPairing();
};

window.selectedSOPCameraId = null;

window.startSOPWebcamMode = async function() {
    const selArea = document.getElementById('sopSnapshotSelectionArea');
    const webArea = document.getElementById('sopSnapshotWebcamArea');
    const video = document.getElementById('sopSnapshotVideo');
    const statusEl = document.getElementById('sopSnapshotStatus');
    const captureBtn = document.getElementById('btnSOPSnapshotCapture');
    
    if (selArea) selArea.style.display = 'none';
    if (webArea) webArea.style.display = 'flex';
    
    if(!video || !statusEl || !captureBtn) return;
    
    statusEl.innerText = "Requesting camera access...";
    statusEl.style.color = "rgba(255,255,255,0.7)";
    captureBtn.style.opacity = '0.5';
    captureBtn.style.cursor = 'not-allowed';
    
    // Stop any existing stream before starting a new one
    if (sopSnapshotStream) {
        sopSnapshotStream.getTracks().forEach(track => track.stop());
        sopSnapshotStream = null;
    }
    
    try {
        const constraints = {
            width: { ideal: 1920 },
            height: { ideal: 1080 }
        };
        
        if (window.selectedSOPCameraId) {
            constraints.deviceId = { exact: window.selectedSOPCameraId };
        } else {
            constraints.facingMode = 'environment';
        }
        
        sopSnapshotStream = await navigator.mediaDevices.getUserMedia({ video: constraints });
        video.srcObject = sopSnapshotStream;
        video.onloadedmetadata = () => {
            video.play();
            statusEl.innerText = "Live Stream Active. Ready to Capture.";
            captureBtn.style.opacity = '1';
            captureBtn.style.cursor = 'pointer';
            
            // Populate devices now that permission is granted
            window.populateSOPWebcamDevices();
        };
    } catch(e) {
        // If a specific camera ID failed, clear it and retry default
        if (window.selectedSOPCameraId) {
            window.selectedSOPCameraId = null;
            window.startSOPWebcamMode();
            return;
        }
        statusEl.innerText = "Camera Access Denied or Unavailable: " + e.message;
        statusEl.style.color = '#ef4444';
        console.error(e);
    }
};

window.populateSOPWebcamDevices = async function() {
    const selectContainer = document.getElementById('sopSnapshotDeviceSelectContainer');
    const selectEl = document.getElementById('sopSnapshotDeviceSelect');
    if (!selectEl) return;
    
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(d => d.kind === 'videoinput');
        
        selectEl.innerHTML = '';
        
        if (videoDevices.length > 1) {
            videoDevices.forEach(device => {
                const opt = document.createElement('option');
                opt.value = device.deviceId;
                opt.textContent = device.label || `Camera ${selectEl.children.length + 1}`;
                if (window.selectedSOPCameraId && device.deviceId === window.selectedSOPCameraId) {
                    opt.selected = true;
                } else if (!window.selectedSOPCameraId && videoDevices[0].deviceId === device.deviceId) {
                    opt.selected = true;
                }
                selectEl.appendChild(opt);
            });
            if (selectContainer) selectContainer.style.display = 'flex';
        } else {
            if (selectContainer) selectContainer.style.display = 'none';
        }
    } catch (err) {
        console.warn("Could not list video devices:", err);
    }
};

window.change_handleSOPWebcamDeviceChange = function(selectEl) {
    if (!selectEl) return;
    window.selectedSOPCameraId = selectEl.value;
    window.startSOPWebcamMode();
};

window.click_captureSOPSnapshot = function() {
    const video = document.getElementById('sopSnapshotVideo');
    const canvas = document.getElementById('sopSnapshotCanvas');
    const statusEl = document.getElementById('sopSnapshotStatus');
    const captureBtn = document.getElementById('btnSOPSnapshotCapture');
    
    if(!video || !canvas || !sopSnapshotStream) return;
    if(captureBtn.style.cursor === 'not-allowed') return;
    
    // Play a brief shutter sound if possible
    try {
        let beep = document.getElementById('scanner-beep');
        if(beep) {
            beep.currentTime = 0;
            beep.play().catch(()=>{});
        }
    } catch(e) { console.warn('Beep playback failed:', e); }
    
    statusEl.innerText = "📸 Capturing and preparing upload...";
    captureBtn.style.opacity = '0.5';
    captureBtn.style.cursor = 'not-allowed';
    
    // Draw current video frame to canvas
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    // Convert to Blob and then File
    canvas.toBlob((blob) => {
        if(!blob) {
            statusEl.innerText = "❌ Capture failed. Please try again.";
            captureBtn.style.opacity = '1';
            captureBtn.style.cursor = 'pointer';
            return;
        }
        
        // Generate a valid File object for the existing upload logic
        const timestamp = Date.now();
        const file = new File([blob], `sop-snapshot-${timestamp}.jpg`, { type: 'image/jpeg' });
        
        // Stop stream and close modal instantly for snappy UX
        click_closeSOPSnapshotCamera();
        
        // Use the existing uploadSOPMedia function
        if(typeof uploadSOPMedia === 'function') {
            uploadSOPMedia(file);
        } else {
            console.error("uploadSOPMedia function not found.");
            alert("Upload failed. Media uploader missing.");
        }
    }, 'image/jpeg', 0.85); // 85% quality JPEG
};

// ============================================================
// PACKING CAMERA PAIRING (Hub side of the Hub-to-phone contract)
// ============================================================
// Every remote-mode start creates a fresh one-time pairing (assets/js/pairing-engine.js). The
// channel name comes from the pairing id only, and the id reaches the phone only inside the
// fragment of the locally drawn QR link. The first phone to complete the handshake claims the
// pairing. Phone messages are acted on only while the pairing is claimed and unexpired, and only
// when they carry the claiming device's nonce. The phone never receives a sign-in session: for
// each photo the Hub issues a one-file upload permission for a path it chose itself.
// Plan: docs/plans/fix-security-must-fix-pass2.md (Approach S1, design item 2).
// Server-checked links: the link is registered with the server before the channel opens and the QR
// code is drawn, opened with the engine's link option, and removed on every exit. No fallback to an
// unchecked link. Every Hub message to the phone carries the linked phone's device code.
// Plan: docs/plans/fix-hub-followups-pass2.md (Builder C2).
window.cameraSyncChannel = null;

const CAMERA_PAIRING_PAGE = 'tools/remote-capture.html';
const CAMERA_PAIRING_QR_SIZE = 256;
const CAMERA_PAIRING_ERROR_TEXT = 'Could not create a secure pairing code. Reload the Hub and try again.';
const CAMERA_SECURE_LINK_ERROR_TEXT = 'Could not start a secure link. Reload the Hub and try again.';
const CAMERA_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

let cameraPairing = null;              // pairing-engine record while remote mode is open, else null
let cameraLinkTopic = null;            // registered link name while a start or a pairing is live, else null
let cameraStartSeq = 0;                // bumped by every start and every end; a start whose number changed is stale
let cameraPairingRenewTimer = null;    // replaces an unclaimed pairing after the 10-minute limit
let cameraPairingEndTimer = null;      // ends a claimed pairing at the 4-hour cap
let cameraIssuedPaths = new Set();     // storage paths this Hub issued upload permissions for in this remote session

function cameraPairingEngine() {
    return (typeof window !== 'undefined' && window.PairingEngine) ? window.PairingEngine : null;
}

function setCameraRemoteStatus(text, color) {
    const el = document.getElementById('sopSnapshotRemoteStatus');
    if (!el) return;
    el.textContent = text;
    el.style.color = color || 'rgba(255,255,255,0.7)';
}

function setCameraLinkedStatus() {
    const count = window.remoteStagedPhotosCount || 0;
    setCameraRemoteStatus(count > 0 ? `📱 Phone Linked ✓ Staged ${count} photo(s) successfully!` : '📱 Phone Linked ✓ Ready to snap!', '#10b981');
}

function clearCameraPairingTimers() {
    if (cameraPairingRenewTimer !== null) { clearTimeout(cameraPairingRenewTimer); cameraPairingRenewTimer = null; }
    if (cameraPairingEndTimer !== null) { clearTimeout(cameraPairingEndTimer); cameraPairingEndTimer = null; }
}

function removeCameraSyncChannel() {
    const channel = window.cameraSyncChannel;
    window.cameraSyncChannel = null;
    if (!channel) return;
    try {
        if (typeof supabaseClient !== 'undefined' && supabaseClient.removeChannel) supabaseClient.removeChannel(channel);
    } catch (e) { console.error('[Realtime Camera] Error removing channel:', e); }
}

/**
 * Removes the pairing channel, clears both timers, drops the pairing, cancels any start still
 * waiting for the server and removes the registered link (every way out of remote mode).
 */
function endCameraPairing() {
    clearCameraPairingTimers();
    removeCameraSyncChannel();
    cameraPairing = null;
    cameraStartSeq++;
    const topic = cameraLinkTopic;
    cameraLinkTopic = null;
    const engine = cameraPairingEngine();
    if (topic && engine && typeof engine.revokeLink === 'function' && typeof supabaseClient !== 'undefined' && supabaseClient) {
        // Fire and forget: revokeLink never throws and reports failure in its result.
        Promise.resolve(engine.revokeLink(supabaseClient, topic)).catch(() => {});
    }
}

/** Sends one message to the phone; adds the linked phone's device code unless the message names its own. */
function sendCameraMessage(event, payload) {
    const channel = window.cameraSyncChannel;
    if (!channel) return;
    const linkedCode = (cameraPairing && typeof cameraPairing.deviceNonce === 'string') ? { deviceNonce: cameraPairing.deviceNonce } : {};
    const body = Object.assign({}, linkedCode, payload || {});
    try {
        Promise.resolve(channel.send({ type: 'broadcast', event: event, payload: body })).catch((err) => {
            console.error(`[Realtime Camera] Failed to send ${event}:`, err);
        });
    } catch (err) {
        console.error(`[Realtime Camera] Failed to send ${event}:`, err);
    }
}

/**
 * The one guard for every phone-originated message after the handshake: returns the payload only
 * when a pairing exists, is claimed and unexpired, and the message carries the claiming device's
 * nonce. Returns null otherwise (the message is ignored).
 */
function cameraPhonePayload(envelope) {
    const engine = cameraPairingEngine();
    if (!engine || !cameraPairing) return null;
    const payload = envelope && envelope.payload;
    if (!payload || typeof payload !== 'object') return null;
    if (engine.pairingState(cameraPairing, Date.now()) !== 'claimed') return null;
    if (typeof payload.deviceNonce !== 'string' || payload.deviceNonce !== cameraPairing.deviceNonce) return null;
    return payload;
}

/** The public URL prefix of the SOP media bucket, read from the storage client itself; null if unavailable. */
function cameraMediaPublicPrefix() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient || !supabaseClient.storage) return null;
    try {
        const probe = 'remote-0-00000000.jpg';
        const res = supabaseClient.storage.from(SOP_MEDIA_BUCKET).getPublicUrl(probe);
        const url = res && res.data && res.data.publicUrl;
        if (typeof url === 'string' && url.endsWith(probe)) return url.slice(0, url.length - probe.length);
    } catch (e) { console.error('[Realtime Camera] Could not read the media URL prefix:', e); }
    return null;
}

/** The storage path for a staged photo URL when this Hub issued it during this remote session; else null. */
function issuedCameraPathForUrl(url) {
    const engine = cameraPairingEngine();
    if (!engine || typeof url !== 'string') return null;
    const prefix = cameraMediaPublicPrefix();
    if (prefix === null) return null;
    return engine.issuedPathFromMediaUrl(url, cameraIssuedPaths, prefix);
}

function cameraPairingBaseUrl() {
    const savedIP = localStorage.getItem('neogleamz_pc_local_ip');
    if (savedIP && (savedIP.startsWith('http://') || savedIP.startsWith('https://'))) return savedIP;
    let host = window.location.host;
    if (savedIP) {
        const port = window.location.port ? `:${window.location.port}` : '';
        host = `${savedIP}${port}`;
    }
    return `${window.location.protocol}//${host}`;
}

/** Draws the QR code for the current pairing locally (no outside QR service). Same pairing id on every redraw. */
function renderCameraPairingQr() {
    const engine = cameraPairingEngine();
    const qrImg = document.getElementById('sopSnapshotQRCodeImg');
    if (!engine || !cameraPairing || !qrImg) return;
    const pairingId = cameraPairing.id;

    let remoteUrl;
    try {
        remoteUrl = engine.buildPairingUrl({ base: cameraPairingBaseUrl(), page: CAMERA_PAIRING_PAGE, id: pairingId });
    } catch (_e) {
        qrImg.removeAttribute('src');
        setCameraRemoteStatus('Could not build the phone link. Check the IP address above and click Update.', '#ef4444');
        sysLog('[Realtime Camera] Phone link could not be built from the saved address.', true);
        return;
    }
    sysLog(`[Realtime Camera] One-time pairing ready: ${pairingId}`);

    if (!cameraPairing || engine.pairingState(cameraPairing, Date.now()) !== 'claimed') {
        setCameraRemoteStatus('Generating one-time QR code...');
    }
    engine.renderQrToImage(qrImg, remoteUrl, CAMERA_PAIRING_QR_SIZE, () => {
        if (!cameraPairing || cameraPairing.id !== pairingId) return;
        setCameraRemoteStatus(CAMERA_PAIRING_ERROR_TEXT, '#ef4444');
    }).then((drawn) => {
        if (!drawn) return;
        if (!cameraPairing || cameraPairing.id !== pairingId) {
            // The pairing ended while drawing (for example a refused secure join): show no stale code.
            qrImg.removeAttribute('src');
            return;
        }
        if (engine.pairingState(cameraPairing, Date.now()) === 'claimed') setCameraLinkedStatus();
        else setCameraRemoteStatus('Waiting for phone to scan...');
    });
}

/** Handshake: the first valid device nonce claims the pairing; the reply never carries a session or token. */
function handleCameraPairingConnect(envelope) {
    const engine = cameraPairingEngine();
    if (!engine || !cameraPairing) return;
    const payload = (envelope && envelope.payload && typeof envelope.payload === 'object') ? envelope.payload : {};
    const nonce = engine.isValidDeviceNonce(payload.deviceNonce) ? payload.deviceNonce : null;
    const result = engine.claimPairing(cameraPairing, payload.deviceNonce, Date.now());
    if (!result.ok) {
        sysLog(`[Realtime Camera] Pairing request refused (${result.reason}).`);
        sendCameraMessage(engine.MESSAGES.PAIRING_REFUSED, { deviceNonce: nonce, reason: result.reason });
        return;
    }
    const firstClaim = !result.reclaimed;
    cameraPairing = result.pairing;
    if (firstClaim) {
        // Claimed: no renewal any more; the pairing ends at Close or at the 4-hour cap.
        if (cameraPairingRenewTimer !== null) { clearTimeout(cameraPairingRenewTimer); cameraPairingRenewTimer = null; }
        const pairingId = cameraPairing.id;
        cameraPairingEndTimer = setTimeout(() => {
            cameraPairingEndTimer = null;
            if (!cameraPairing || cameraPairing.id !== pairingId) return;
            endCameraPairing();
            setCameraRemoteStatus('Phone pairing ended (4-hour limit). Save or discard, then start remote mode again.', '#ef4444');
        }, engine.CLAIMED_MAX_MS);
        sysLog('[Realtime Camera] Phone paired.');
    }
    sendCameraMessage(engine.MESSAGES.PAIRING_ACK, { deviceNonce: cameraPairing.deviceNonce });
    setCameraLinkedStatus();
}

/** Issues a one-file upload permission for a Hub-chosen folder and file name (capped per pairing). */
async function handleCameraUploadPermissionRequest(payload) {
    const engine = cameraPairingEngine();
    if (!engine || !cameraPairing) return;
    const requestId = (typeof payload.requestId === 'string' && CAMERA_REQUEST_ID_RE.test(payload.requestId)) ? payload.requestId : null;
    if (requestId === null) return; // a reply could not be matched to any request
    const pairingId = cameraPairing.id;
    const reply = (body) => {
        if (!cameraPairing || cameraPairing.id !== pairingId) return; // the pairing ended meanwhile
        sendCameraMessage(engine.MESSAGES.UPLOAD_PERMISSION, Object.assign({ requestId: requestId }, body));
    };

    const counted = engine.consumeUploadPermission(cameraPairing, Date.now());
    if (!counted.ok) {
        reply({ error: counted.reason === 'limit_reached'
            ? `Photo limit reached for this pairing (${engine.MAX_UPLOAD_PERMISSIONS}). Save on the PC and pair again.`
            : 'This pairing is no longer active. Scan the new QR code on your PC.' });
        return;
    }
    cameraPairing = counted.pairing;

    const folder = engine.sanitizeMediaFolder(typeof currentSOPMediaFolder === 'string' ? currentSOPMediaFolder : '');
    if (folder === null) {
        setCameraRemoteStatus('This media folder name cannot take phone uploads. Choose another folder in the SOP media picker.', '#ef4444');
        reply({ error: 'The PC media folder cannot take phone uploads. Choose another folder on the PC.' });
        return;
    }
    let storagePath;
    try {
        storagePath = engine.buildCapturePath(folder, engine.buildCaptureFileName(Date.now(), engine.randomHex(window.crypto, 4)));
    } catch (_e) {
        storagePath = null;
    }
    if (!storagePath) {
        reply({ error: 'The PC could not prepare an upload slot.' });
        return;
    }

    try {
        const { data, error } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).createSignedUploadUrl(storagePath);
        if (error) throw error;
        if (!data || typeof data.token !== 'string' || data.token === '') throw new Error('no upload permission returned');
        if (!cameraPairing || cameraPairing.id !== pairingId) return;
        cameraIssuedPaths.add(storagePath);
        reply({ path: storagePath, token: data.token });
    } catch (err) {
        sysLog(`[Realtime Camera] Upload permission could not be issued: ${err && err.message ? err.message : 'unknown error'}`, true);
        reply({ error: 'The PC could not issue an upload permission. Tap Retry.' });
    }
}

/** Ends the pairing and shows the secure-link error (no QR code, no channel, no fallback). */
function failCameraSecureLink(reason) {
    endCameraPairing();
    const qrImg = document.getElementById('sopSnapshotQRCodeImg');
    if (qrImg) qrImg.removeAttribute('src');
    setCameraRemoteStatus(CAMERA_SECURE_LINK_ERROR_TEXT, '#ef4444');
    sysLog(`[Realtime Camera] Secure link could not start (${reason}).`, true);
}

/** Opens the server-checked channel for a registered link (throws if the engine lacks the link helpers). */
function openCameraPairingChannel(pairingId) {
    const engine = cameraPairingEngine();
    const MSG = engine.MESSAGES;
    let joined = false;
    window.cameraSyncChannel = supabaseClient.channel(engine.linkTopic('camera', pairingId), engine.linkChannelOptions());
    window.cameraSyncChannel
        .on('broadcast', { event: 'MOBILE_CONNECT' }, (envelope) => {
            handleCameraPairingConnect(envelope);
        })
        .on('broadcast', { event: MSG.UPLOAD_PERMISSION_REQUEST }, (envelope) => {
            const payload = cameraPhonePayload(envelope);
            if (!payload) return;
            handleCameraUploadPermissionRequest(payload);
        })
        .on('broadcast', { event: 'REMOTE_CAPTURE_START' }, (envelope) => {
            if (!cameraPhonePayload(envelope)) return;
            sysLog(`[Realtime Camera] Phone initiated remote photo upload...`);
            window.handleRemoteCaptureStartOnPC();
        })
        .on('broadcast', { event: 'REMOTE_CAPTURE_SAVING' }, (envelope) => {
            if (!cameraPhonePayload(envelope)) return;
            sysLog(`[Realtime Camera] Phone uploaded photo, saving to active document...`);
            window.handleRemoteCaptureSavingOnPC();
        })
        .on('broadcast', { event: 'REMOTE_CAPTURE_COMPLETE' }, (envelope) => {
            const payload = cameraPhonePayload(envelope);
            if (!payload) return;
            // URL guard: validate the broadcast URL before ANY use (log, token, thumbnail). Refuse and stop if invalid.
            const safeImageUrl = (typeof window.parseSafeMediaUrl === 'function') ? window.parseSafeMediaUrl(payload.imageUrl) : null;
            if (safeImageUrl === null) {
                sysLog('[Realtime Camera] Remote photo URL refused (not a secure https URL).', true);
                if (typeof window.refuseUnsafeUrl === 'function') window.refuseUnsafeUrl();
                return;
            }
            // Only a photo stored at a path this Hub issued during this pairing is staged.
            if (issuedCameraPathForUrl(safeImageUrl) === null) {
                sysLog('[Realtime Camera] Remote photo refused (not a file issued during this pairing).', true);
                return;
            }
            if ((window.remoteSessionUploadedUrls || []).indexOf(safeImageUrl) !== -1) return; // already staged
            sysLog(`[Realtime Camera] Received remote photo URL on PC: ${safeImageUrl}`);
            window.handleRemoteCaptureCompleteOnPC(safeImageUrl);
        })
        .on('broadcast', { event: 'REMOTE_PHOTO_DELETE' }, (envelope) => {
            const payload = cameraPhonePayload(envelope);
            if (!payload) return;
            const url = (typeof window.parseSafeMediaUrl === 'function') ? window.parseSafeMediaUrl(payload.imageUrl) : null;
            // Only photos uploaded during this pairing can be removed from the phone.
            if (url === null || (window.remoteSessionUploadedUrls || []).indexOf(url) === -1) return;
            sysLog(`[Realtime Camera] Phone deleted a staged photo.`);
            window.deleteRemoteStagedPhoto(url, false);
        })
        .on('broadcast', { event: 'MOBILE_DISCARD_AND_BACK' }, (envelope) => {
            if (!cameraPhonePayload(envelope)) return;
            sysLog(`[Realtime Camera] Phone requested discard & back session...`);
            window.click_discardRemoteMobileStagedPhotos(false);
        })
        .on('broadcast', { event: 'MOBILE_SAVE_AND_CLOSE' }, (envelope) => {
            if (!cameraPhonePayload(envelope)) return;
            sysLog(`[Realtime Camera] Phone requested save & close session...`);
            window.click_saveRemoteMobileStagedPhotos(false);
        })
        .subscribe((status) => {
            sysLog(`[Realtime Camera] Subscription status: ${status}`);
            if (status === 'SUBSCRIBED') { joined = true; return; }
            // After the first successful join the client rejoins by itself; before it, a refusal
            // or time-out ends this pairing (no fallback to an unchecked link).
            if (joined || (status !== 'CHANNEL_ERROR' && status !== 'TIMED_OUT')) return;
            if (!cameraPairing || cameraPairing.id !== pairingId) return;
            failCameraSecureLink(`join ${status}`);
        });
}

/**
 * Ends any previous pairing, creates a fresh one, registers its link with the server, then opens
 * its channel and starts the 10-minute renewal timer. Resolves true when the caller may draw the
 * QR code. Fails closed (no weaker fallback) with a visible error. Never rejects.
 */
async function beginCameraPairing() {
    endCameraPairing();
    const engine = cameraPairingEngine();
    const qrImg = document.getElementById('sopSnapshotQRCodeImg');
    if (!engine || typeof engine.linkTopic !== 'function' || typeof engine.registerLink !== 'function' ||
        typeof supabaseClient === 'undefined' || !supabaseClient || typeof supabaseClient.channel !== 'function') {
        if (qrImg) qrImg.removeAttribute('src');
        setCameraRemoteStatus(CAMERA_PAIRING_ERROR_TEXT, '#ef4444');
        sysLog('[Realtime Camera] Pairing could not start (pairing engine or realtime client missing).', true);
        return false;
    }
    const seq = ++cameraStartSeq;
    let pairing;
    let topic;
    try {
        pairing = engine.createPairing(engine.generatePairingId(window.crypto), Date.now());
        topic = engine.linkTopic('camera', pairing.id);
    } catch (e) {
        if (qrImg) qrImg.removeAttribute('src');
        setCameraRemoteStatus(CAMERA_PAIRING_ERROR_TEXT, '#ef4444');
        sysLog(`[Realtime Camera] Pairing could not start: ${e && e.message ? e.message : 'unknown error'}`, true);
        return false;
    }

    // Loading: no QR code until the server has accepted the link.
    cameraLinkTopic = topic;
    if (qrImg) qrImg.removeAttribute('src');
    setCameraRemoteStatus('Generating one-time QR code...');
    const reg = await engine.registerLink(supabaseClient, topic);
    if (seq !== cameraStartSeq) {
        // Closed or restarted while waiting: remove the row that may have landed after the exit.
        if (reg && reg.ok) Promise.resolve(engine.revokeLink(supabaseClient, topic)).catch(() => {});
        return false;
    }
    if (!reg || !reg.ok) {
        cameraLinkTopic = null; // never registered: nothing to remove
        failCameraSecureLink(`registration ${reg && reg.reason ? reg.reason : 'failed'}`);
        return false;
    }

    try {
        cameraPairing = pairing;
        openCameraPairingChannel(pairing.id);
    } catch (e) {
        endCameraPairing();
        if (qrImg) qrImg.removeAttribute('src');
        setCameraRemoteStatus(CAMERA_PAIRING_ERROR_TEXT, '#ef4444');
        sysLog(`[Realtime Camera] Pairing could not start: ${e && e.message ? e.message : 'unknown error'}`, true);
        return false;
    }
    const pairingId = pairing.id;
    cameraPairingRenewTimer = setTimeout(() => {
        cameraPairingRenewTimer = null;
        if (!cameraPairing || cameraPairing.id !== pairingId) return;
        if (engine.pairingState(cameraPairing, Date.now()) === 'claimed') return;
        sysLog('[Realtime Camera] Unclaimed pairing code expired; showing a new one.');
        startCameraPairingAndDrawQr();
    }, engine.UNCLAIMED_TTL_MS);
    return true;
}

/** Starts a fresh pairing and draws its QR code once the link is live. Never rejects. */
function startCameraPairingAndDrawQr() {
    return beginCameraPairing().then((ok) => {
        if (ok) renderCameraPairingQr();
        return ok;
    }).catch((e) => {
        sysLog(`[Realtime Camera] Pairing could not start: ${e && e.message ? e.message : 'unknown error'}`, true);
        return false;
    });
}

/** True while a start is waiting for the server to accept its link. */
function cameraPairingStartPending() {
    return cameraLinkTopic !== null && cameraPairing === null;
}

window.startSOPRemoteMobileMode = function() {
    // Reset our session uploaded URLs tracker and the paths issued for this remote session
    window.remoteSessionUploadedUrls = [];
    cameraIssuedPaths = new Set();

    // Reset remote staged photos count
    window.remoteStagedPhotosCount = 0;

    // Reset staged thumbnails row & progress banner
    const thumbnailsContainer = document.getElementById('sopSnapshotStagedThumbnails');
    if (thumbnailsContainer) {
        thumbnailsContainer.innerHTML = '';
        thumbnailsContainer.style.display = 'none';
    }
    const banner = document.getElementById('sopSnapshotProgressBanner');
    if (banner) {
        banner.style.display = 'none';
        banner.textContent = '';
    }

    const selArea = document.getElementById('sopSnapshotSelectionArea');
    const webArea = document.getElementById('sopSnapshotWebcamArea');
    const remArea = document.getElementById('sopSnapshotRemoteArea');
    const ipInput = document.getElementById('pcLocalIPInput');

    // Toggle localhost IP override helper based on development environment
    const ipHelper = document.getElementById('pcLocalIPOverrideContainer');
    if (ipHelper) {
        const isLocalDev = window.location.hostname === 'localhost' ||
                           window.location.hostname === '127.0.0.1' ||
                           window.location.hostname.startsWith('192.168.') ||
                           window.location.hostname.startsWith('10.');
        ipHelper.style.display = isLocalDev ? 'flex' : 'none';
    }

    if (selArea) selArea.style.display = 'none';
    if (webArea) webArea.style.display = 'none';
    if (remArea) remArea.style.display = 'flex';
    setCameraRemoteStatus('Generating one-time QR code...');

    // Load IP override from localStorage if any
    const savedIP = localStorage.getItem('neogleamz_pc_local_ip');
    if (ipInput) {
        ipInput.value = savedIP || '';
    }

    // A fresh one-time pairing for every remote-mode start (any previous pairing is ended)
    startCameraPairingAndDrawQr();
};

window.click_updateLocalIPQRCode = function() {
    const input = document.getElementById('pcLocalIPInput');
    if (!input) return;

    let ip = input.value.trim();
    if (!ip) {
        localStorage.removeItem('neogleamz_pc_local_ip');
    } else {
        if (ip.startsWith('http://') || ip.startsWith('https://')) {
            localStorage.setItem('neogleamz_pc_local_ip', ip);
        } else {
            ip = ip.replace(/^https?:\/\//i, '').split(':')[0].split('/')[0];
            localStorage.setItem('neogleamz_pc_local_ip', ip);
        }
    }

    // Redraw the QR code for the same pairing (no new id); start one only if none is open. A start
    // still waiting for the server draws with the new address when it finishes.
    if (cameraPairing) {
        renderCameraPairingQr();
    } else if (!cameraPairingStartPending()) {
        startCameraPairingAndDrawQr();
    }
};

window.click_handleMobileRemoteOverlayTap = function() {
    const input = document.getElementById('nativeMobileCameraInput');
    if (input) {
        input.click();
    }
};

window.change_handleNativeMobileCameraCapture = async function(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    const subtext = document.getElementById('mobileRemoteCaptureSubtext');
    if (subtext) {
        subtext.innerText = "⬆ Uploading snapshot to Supabase Storage...";
        subtext.style.color = "#f59e0b";
    }
    
    try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileName = `remote-${Date.now()}-${safeName}`;
        const path = currentSOPMediaFolder ? `${currentSOPMediaFolder}/${fileName}` : fileName;
        
        const { error } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).upload(path, file, {
            cacheControl: '3600', upsert: false
        });
        if (error) throw error;
        
        const { data: urlData } = supabaseClient.storage.from(SOP_MEDIA_BUCKET).getPublicUrl(path);
        
        // Hide overlay instantly
        const overlay = document.getElementById('mobileRemoteCaptureOverlay');
        if (overlay) overlay.style.display = 'none';
        if (subtext) {
            subtext.innerText = "Your desktop requested a photo. Tap anywhere to open your native camera, snap the shot, and send it back instantly!";
            subtext.style.color = "rgba(255,255,255,0.75)";
        }
        
        // Broadcast success to PC
        if (window.cameraSyncChannel) {
            window.cameraSyncChannel.send({
                type: 'broadcast',
                event: 'REMOTE_CAPTURE_COMPLETE',
                payload: { imageUrl: urlData.publicUrl }
            });
        }
        
        // Clear input value so same file can be captured again if retaken
        event.target.value = '';
    } catch (e) {
        if (subtext) {
            subtext.innerText = `❌ Upload failed: ${e.message}\nTap overlay to try again.`;
            subtext.style.color = "#ef4444";
        }
        console.error(e);
    }
};

window.remoteStagedPhotosCount = 0;

window.handleRemoteCaptureStartOnPC = function() {
    const banner = document.getElementById('sopSnapshotProgressBanner');
    if (banner) {
        banner.style.display = 'block';
        banner.style.background = 'rgba(245,158,11,0.15)';
        banner.style.border = '1px solid #F59E0B';
        banner.style.color = '#F59E0B';
        banner.innerText = "📥 UPLOADING TO STORAGE...";
        banner.style.animation = 'pulseRemoteTarget 1.5s infinite ease-in-out';
    }
    
    // Update PC Modal connection status
    const remStatus = document.getElementById('sopSnapshotRemoteStatus');
    if (remStatus) {
        remStatus.innerText = "📥 Phone is uploading snapshot...";
        remStatus.style.color = '#F59E0B';
    }
};

window.handleRemoteCaptureSavingOnPC = function(_imageUrl) {
    const banner = document.getElementById('sopSnapshotProgressBanner');
    if (banner) {
        banner.style.display = 'block';
        banner.style.background = 'rgba(14,165,233,0.15)';
        banner.style.border = '1px solid #0ea5e9';
        banner.style.color = '#0ea5e9';
        banner.innerText = "💾 SAVING TO ACTIVE DOCUMENT...";
        banner.style.animation = 'pulseRemoteTarget 1.5s infinite ease-in-out';
    }
    
    // Update PC Modal connection status
    const remStatus = document.getElementById('sopSnapshotRemoteStatus');
    if (remStatus) {
        remStatus.innerText = "💾 Saving photo to document...";
        remStatus.style.color = '#0ea5e9';
    }
};

window.handleRemoteCaptureCompleteOnPC = function(rawImageUrl) {
    // URL guard: validate before ANY use (tracking array, token, data-url, img.src, thumbnail open).
    // Refuse and stop if invalid; fail closed if the guard helper is missing.
    if (typeof window.parseSafeMediaUrl !== 'function') {
        if (typeof window.sysLog === 'function') window.sysLog('[URL Guard] parseSafeMediaUrl unavailable; remote photo blocked', true);
        return;
    }
    const imageUrl = window.parseSafeMediaUrl(rawImageUrl);
    if (imageUrl === null) {
        if (typeof window.refuseUnsafeUrl === 'function') window.refuseUnsafeUrl();
        return;
    }

    // Stage in session uploads tracking array
    if (!window.remoteSessionUploadedUrls) window.remoteSessionUploadedUrls = [];
    window.remoteSessionUploadedUrls.push(imageUrl);

    // Increment staged count (do not close modal for multi-photo flow!)
    window.remoteStagedPhotosCount = (window.remoteStagedPhotosCount || 0) + 1;
    
    // Insert token / stage the image just like click_captureSOPSnapshot does!
    if (typeof insertSOPToken === 'function') {
        insertSOPToken(`[IMG:${imageUrl}]`);
    }
    
    // Play a brief shutter click sound on the PC for positive feedback
    try {
        let beep = document.getElementById('scanner-beep');
        if (beep) {
            beep.currentTime = 0;
            beep.play().catch(() => {});
        }
    } catch (err) {
        console.warn("PC shutter feedback audio failed:", err);
    }
    
    // Update the live PC modal status count
    const remStatus = document.getElementById('sopSnapshotRemoteStatus');
    if (remStatus) {
        remStatus.innerText = `📱 Phone Linked ✓ Staged ${window.remoteStagedPhotosCount} photo(s) successfully!`;
        remStatus.style.color = '#10b981';
    }
    
    // Update central progress banner as a gorgeous flash!
    const banner = document.getElementById('sopSnapshotProgressBanner');
    if (banner) {
        banner.style.display = 'block';
        banner.style.background = 'rgba(16,185,129,0.2)';
        banner.style.border = '1px solid #10b981';
        banner.style.color = '#10b981';
        banner.innerText = "🎉 PHOTO SAVED AND STAGED!";
        banner.style.animation = 'none'; // clear pulse
        
        // Dynamic border-flash / glow effect on the QR container
        const qrContainer = document.getElementById('sopSnapshotQRCodeContainer');
        if (qrContainer) {
            qrContainer.style.borderColor = '#10b981';
            qrContainer.style.boxShadow = '0 0 25px rgba(16,185,129,0.5)';
            setTimeout(() => {
                qrContainer.style.borderColor = '#0ea5e9';
                qrContainer.style.boxShadow = '0 8px 32px rgba(14, 165, 233, 0.2)';
            }, 1500);
        }
        
        // Clear success flash banner after 2 seconds
        setTimeout(() => {
            if (banner.innerText === "🎉 PHOTO SAVED AND STAGED!") {
                banner.style.display = 'none';
            }
        }, 2000);
    }
    
    // Append Thumbnail Card to row
    const container = document.getElementById('sopSnapshotStagedThumbnails');
    if (container) {
        container.style.display = 'flex';
        
        const card = document.createElement('div');
        card.className = 'staged-thumbnail-card';
        card.setAttribute('data-url', imageUrl);
        card.style.cssText = "position:relative; width:64px; height:64px; border-radius:8px; border:2px solid #10b981; overflow:hidden; cursor:pointer; flex-shrink:0; transition: transform 0.2s;";
        card.onmouseover = () => { card.style.transform = "scale(1.05)"; };
        card.onmouseout = () => { card.style.transform = "scale(1.0)"; };
        
        const img = document.createElement('img');
        img.src = imageUrl;
        img.style.cssText = "width:100%; height:100%; object-fit:cover;";
        img.addEventListener('click', () => {
            if (typeof window.openSafeUrl === 'function') {
                window.openSafeUrl(imageUrl);
            } else if (typeof window.sysLog === 'function') {
                window.sysLog('[URL Guard] openSafeUrl unavailable; link blocked', true);
            }
        });

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = '✕';
        deleteBtn.style.cssText = "position:absolute; top:2px; right:2px; background:rgba(239,68,68,0.9); color:#fff; border:none; border-radius:50%; width:16px; height:16px; font-size:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; font-weight:bold; line-height:1; box-shadow:0 2px 4px rgba(0,0,0,0.5);";
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            window.deleteRemoteStagedPhoto(imageUrl);
        });

        card.appendChild(img);
        card.appendChild(deleteBtn);
        container.appendChild(card);
    }
    
    if (typeof showToast === 'function') {
        showToast(`📱 Remote Photo #${window.remoteStagedPhotosCount} staged!`);
    }
};

window.deleteRemoteStagedPhoto = async function(url, broadcast = true) {
    // 1. Remove the thumbnail card from DOM (matched by attribute value, never by building a selector)
    const thumbs = document.querySelectorAll('#sopSnapshotStagedThumbnails .staged-thumbnail-card');
    thumbs.forEach((card) => { if (card.getAttribute('data-url') === url) card.remove(); });
    
    // 2. Decrement the count
    window.remoteStagedPhotosCount = Math.max(0, (window.remoteStagedPhotosCount || 0) - 1);

    // Remove from our session uploaded tracking array
    if (window.remoteSessionUploadedUrls) {
        const index = window.remoteSessionUploadedUrls.indexOf(url);
        if (index > -1) {
            window.remoteSessionUploadedUrls.splice(index, 1);
        }
    }

    // Delete the stored file only when this Hub issued its path during this remote session
    const filePath = issuedCameraPathForUrl(url);
    if (filePath === null) {
        sysLog('[Realtime Camera] Staged photo removed from the document only (its file was not issued during this pairing).');
    } else {
        try {
            sysLog(`[Realtime Camera] Deleting file from Supabase storage: ${filePath}`);
            const { error } = await supabaseClient.storage.from(SOP_MEDIA_BUCKET).remove([filePath]);
            if (error) {
                console.error("[Realtime Camera] Failed to delete from Supabase storage:", error.message);
            } else {
                cameraIssuedPaths.delete(filePath);
                sysLog('[Realtime Camera] Successfully deleted file from Supabase storage.');
            }
        } catch (e) {
            console.error("[Realtime Camera] Error deleting from Supabase storage:", e);
        }
    }
    
    // 3. Update the modal status label
    const remStatus = document.getElementById('sopSnapshotRemoteStatus');
    if (remStatus) {
        if (window.remoteStagedPhotosCount > 0) {
            remStatus.innerText = `📱 Phone Linked ✓ Staged ${window.remoteStagedPhotosCount} photo(s) successfully!`;
            remStatus.style.color = '#10b981';
        } else {
            remStatus.innerText = "📱 Phone Linked ✓ Ready to snap!";
            remStatus.style.color = '#10b981';
            const container = document.getElementById('sopSnapshotStagedThumbnails');
            if (container) container.style.display = 'none';
        }
    }
    
    // 4. Remove the IMG token from the active textarea!
    const textarea = document.getElementById(window.activeSOPTextAreaId);
    if (textarea) {
        // Strip out the [IMG:url] token, including any trailing newlines/spaces
        const token = `[IMG:${url}]`;
        textarea.value = textarea.value.replace(token, '').trim();
        // Trigger any custom change events if necessary
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }
    
    // 5. Sync back to the phone guest portal if we are initiating from PC (carries the phone's device code)
    if (broadcast) sendCameraMessage('PC_PHOTO_DELETE', { imageUrl: url });
    
    if (typeof showToast === 'function') {
        sysLog(`Staged photo removed: ${url}`);
    }
};

window.click_discardRemoteMobileStagedPhotos = async function(broadcast = true) {
    if (window.remoteSessionUploadedUrls && window.remoteSessionUploadedUrls.length > 0) {
        const urls = [...window.remoteSessionUploadedUrls];
        sysLog(`[Realtime Camera] Discarding ${urls.length} remote capture uploads...`);
        if (typeof showToast === 'function') {
            showToast(`Discarding ${urls.length} uploaded photo(s)...`);
        }
        for (const url of urls) {
            // Delete from Supabase storage and strip from active textarea
            await window.deleteRemoteStagedPhoto(url, true);
        }
    }
    window.remoteSessionUploadedUrls = [];
    
    // Sync back to the phone guest portal if we are initiating from PC (carries the phone's device code)
    if (broadcast) sendCameraMessage('PC_DISCARD_AND_BACK', { timestamp: Date.now() });
    
    // Go back to the selection screen
    window.click_backToSOPCameraSelection();
};

window.click_saveRemoteMobileStagedPhotos = function(broadcast = true) {
    const count = window.remoteStagedPhotosCount || 0;
    if (typeof showToast === 'function') {
        showToast(`🎉 Staged ${count} remote photos successfully!`);
    }
    
    // Reset session uploads array so they aren't deleted later
    window.remoteSessionUploadedUrls = [];
    
    // Sync back to the phone guest portal if we are initiating from PC (carries the phone's device code)
    if (broadcast) sendCameraMessage('PC_SAVE_AND_CLOSE', { timestamp: Date.now() });
    
    // Close the modal completely to return to the active page
    window.click_closeSOPSnapshotCamera();
};
