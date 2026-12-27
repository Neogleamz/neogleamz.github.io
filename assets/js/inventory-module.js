/**
 * @typedef {Object} InventoryConsumptionRow
 * @property {string} item_key
 * @property {number} consumed_qty
 * @property {number} manual_adjustment
 * @property {number} produced_qty
 * @property {number} sold_qty
 * @property {number} min_stock
 * @property {number} scrap_qty
 * @property {number} [prototype_consumed_qty]
 * @property {number} [assembly_consumed_qty]
 * @property {number} [production_consumed_qty]
 * @property {number} [prototype_produced_qty]
 * @property {number} [rop_lead_time_days]
 */
// --- 8. INVENTORY MANAGERS & REORDER LOGIC ---
const invStyles = document.createElement('style');
invStyles.innerHTML = window.safeHTML(`
.inv-cat-header { background: rgba(255,255,255,0.03); transition: background 0.2s; cursor: pointer; padding:10px 15px; border-bottom:1px solid rgba(255,255,255,0.1); border-radius: 6px 6px 0 0; }
.inv-cat-header:hover { background: rgba(255,255,255,0.06); }
.cc-dropdown-item { padding:8px 10px; cursor:pointer; font-size:13px; border-bottom:1px solid var(--border-color); background: transparent; }
.cc-dropdown-item:hover { background: var(--brand-dark); }
`);
document.head.appendChild(invStyles);

let savedFgiState = null;
try { savedFgiState = JSON.parse(localStorage.getItem('fgiCategoryState')); } catch(_e) { console.warn('Invalid FGI State cache cleared.'); localStorage.removeItem('fgiCategoryState'); }
window.fgiCategoryState = savedFgiState || { 'cat-retail': true, 'cat-sub': true, 'cat-print': true, 'cat-label': true };
window.toggleFgiCategory = function(cat) { 
    window.fgiCategoryState[cat] = !window.fgiCategoryState[cat]; 
    localStorage.setItem('fgiCategoryState', JSON.stringify(window.fgiCategoryState));
    renderFgiTable(); 
};
function sortFGI(cat, c) { if(isResizing) return; let base=currentFgiSort[cat]||{column:'n',direction:'asc'}; currentFgiSort[cat] = { column: c, direction: base.column===c && base.direction==='asc' ? 'desc' : 'asc' }; window.saveSort('currentFgiSort', currentFgiSort); renderFgiTable(); }
function sortInventory(c) { if(isResizing) return; currentInvSort = { column: c, direction: currentInvSort.column===c && currentInvSort.direction==='asc' ? 'desc' : 'asc' }; window.saveSort('currentInvSort', currentInvSort); window.renderInventoryTable(); window.updateCcMngrStock(); }

function renderFgiTable() {
    const wrap = document.getElementById('fgiTableWrap'); if(!wrap) return;
    if (!currentFgiSort || typeof currentFgiSort.column !== 'undefined') {
        currentFgiSort = {
            'cat-retail': { column: 'n', direction: 'asc' },
            'cat-sub': { column: 'n', direction: 'asc' },
            'cat-print': { column: 'n', direction: 'asc' },
            'cat-label': { column: 'n', direction: 'asc' }
        };
    }

    const getTh = (cat, col, label, color) => `<th class="${currentFgiSort[cat].column===col?'sorted-'+currentFgiSort[cat].direction:''} text-right" data-app-click="sortFgi" data-cat="${cat}" data-col="${col}" style="${color ? 'border-bottom:2px solid '+color+';' : ''}">${label}</th>`;
    const getNameTh = (cat) => `<th class="${currentFgiSort[cat].column==='n'?'sorted-'+currentFgiSort[cat].direction:''}" data-app-click="sortFgi" data-cat="${cat}" data-col="n">Product Name</th>`;

    const schemas = {
        'cat-retail': `<tr>${getNameTh('cat-retail')} ${getTh('cat-retail','b','PROD','#3b82f6')} ${getTh('cat-retail','pb','PROTO','#8b5cf6')} ${getTh('cat-retail','sold','SOLD','#ef4444')} ${getTh('cat-retail','warranty','WRTY','#fbbf24')} ${getTh('cat-retail','s','STOCK','#10b981')} ${getTh('cat-retail','ms','MIN','#f97316')} ${getTh('cat-retail','tv','ASSETS')} ${getTh('cat-retail','net','NET')} ${getTh('cat-retail','msrpv','MSRP')}</tr>`,
        'cat-sub': `<tr>${getNameTh('cat-sub')} ${getTh('cat-sub','b','PROD','#3b82f6')} ${getTh('cat-sub','pb','PROTO','#8b5cf6')} ${getTh('cat-sub','sold','SOLD','#ef4444')} ${getTh('cat-sub','c_prod','CONS','#ef4444')} ${getTh('cat-sub','yld','YLD %','#ec4899')} ${getTh('cat-sub','scrap','SCRAP','#ef4444')} ${getTh('cat-sub','warranty','WRTY','#fbbf24')} ${getTh('cat-sub','s','STOCK','#10b981')} ${getTh('cat-sub','ms','MIN','#f97316')} ${getTh('cat-sub','tv','ASSETS')}</tr>`,
        'cat-print': `<tr>${getNameTh('cat-print')} ${getTh('cat-print','b','PROD','#3b82f6')} ${getTh('cat-print','pb','PROTO','#8b5cf6')} ${getTh('cat-print','sold','SOLD','#ef4444')} ${getTh('cat-print','c_prod','CONS','#ef4444')} ${getTh('cat-print','yld','YLD %','#ec4899')} ${getTh('cat-print','scrap','SCRAP','#ef4444')} ${getTh('cat-print','s','STOCK','#10b981')} ${getTh('cat-print','ms','MIN','#f97316')} ${getTh('cat-print','tv','ASSETS')}</tr>`,
        'cat-label': `<tr>${getNameTh('cat-label')} ${getTh('cat-label','b','PROD','#3b82f6')} ${getTh('cat-label','sold','SOLD','#ef4444')} ${getTh('cat-label','c_prod','CONS','#ef4444')} ${getTh('cat-label','s','STOCK','#10b981')} ${getTh('cat-label','ms','MIN','#f97316')} ${getTh('cat-label','tv','ASSETS')}</tr>`
    };

    let h = ``;
    let a = Object.keys(productsDB).map(p => { 
        let k = `RECIPE:::${p}`; let i = inventoryDB[k] || {produced_qty: 0, sold_qty: 0, consumed_qty: 0, prototype_produced_qty: 0, scrap_qty: 0, manual_adjustment: 0}; 
        let b = parseFloat(i.produced_qty) || 0; let pb = parseFloat(i.prototype_produced_qty) || 0; let sold = parseFloat(i.sold_qty) || 0; 
        let c_prod = parseFloat(i.production_consumed_qty) || 0; let c_proto = parseFloat(i.prototype_consumed_qty) || 0; let scrap = parseFloat(i.scrap_qty) || 0; let adj = parseFloat(i.manual_adjustment) || 0;
        let warranty = 0; if (typeof salesDB !== 'undefined') { warranty = salesDB.filter(s => s.internal_recipe_name === p && (s.transaction_type === 'Replacement / Warranty' || s.transaction_type === 'Warranty')).reduce((sum, s) => sum + (parseFloat(s.qty_sold) || 0), 0); }
        let s = b - sold - c_prod - scrap + adj - Math.max(0, c_proto - pb);
        let breakdown = calculateProductBreakdown(p);
        let tv = s * breakdown.total;
        let is3D = !!(productsDB[p] && productsDB[p].is_3d_print);
        let ms = parseFloat(i.min_stock) || 0;
        let unit_msrp = (typeof getEngineLiveMsrp === 'function') ? getEngineLiveMsrp(p) : 0;
        let msrpv = s * unit_msrp;
        let total_net = unit_msrp > 0 ? (unit_msrp - breakdown.total) * s : 0;
        let isLabel = !!(productsDB[p] && productsDB[p].is_label);
        let yld = 100; let total_attempt = b + pb; let good_qty = total_attempt - scrap; if (total_attempt > 0) yld = (good_qty / total_attempt) * 100;
        return { k: k, n: p, b: b, pb: pb, yld: yld, scrap: scrap, warranty: warranty, sold: sold, c_prod: c_prod, s: s, ms: ms, tc: breakdown.total, msrpv: msrpv, tv: tv, net: total_net, isSub: !!isSubassemblyDB[p], is3D: is3D, isLabel: isLabel }; 
    });
    if(a.length===0){ h += "<div style='text-align:center; padding: 20px; color:var(--text-muted);'>No finished goods.</div>"; }
    else {
        let sortFn = (cat) => (x,y) => { let cfg = currentFgiSort[cat] || {column:'n', direction:'asc'}; let u = x[cfg.column]; let v = y[cfg.column]; if (typeof u === 'number' && typeof v === 'number') return cfg.direction === 'asc' ? u - v : v - u; u = (u||"").toString().toLowerCase(); v = (v||"").toString().toLowerCase(); if(u<v) return cfg.direction==='asc'?-1:1; if(u>v) return cfg.direction==='asc'?1:-1; return 0; };
        let groups = [
            { id: 'cat-retail', name: 'Retail Products', icn: '📦', items: a.filter(x => !x.is3D && !x.isSub && !x.isLabel).sort(sortFn('cat-retail')) },
            { id: 'cat-sub',    name: 'Sub-Assemblies',  icn: '⚙️',  items: a.filter(x => x.isSub && !x.is3D).sort(sortFn('cat-sub')) },
            { id: 'cat-print',  name: '3D Prints',       icn: '🖨️',  items: a.filter(x => x.is3D).sort(sortFn('cat-print')) },
            { id: 'cat-label',  name: 'Custom Labels',   icn: '🏷️',  items: a.filter(x => x.isLabel).sort(sortFn('cat-label')) }
        ];


        groups.forEach(g => {
            if(g.items.length === 0) return;
            let isExp = window.fgiCategoryState[g.id] !== false;
            let chevron = isExp ? '▼' : '▶';
            
            h += `<div class="neo-category-row" data-app-click="toggleFgiCat" data-cat="${g.id}">
                <span style="font-weight:900; color:var(--text-heading); font-size:12px; text-transform:uppercase; letter-spacing:1px; display:flex; align-items:center; gap:8px;">
                     <span class="cat-arrow" style="color:var(--text-muted); width:20px; text-align:center;">${chevron}</span> 
                     <span>${g.icn} ${g.name}</span>
                </span>
                <span style="color:var(--text-muted); font-size:12px; font-weight:bold;">(${g.items.length})</span>
            </div>`;


            if(isExp) {
                h += `<table class="neo-table" style="width:100%; margin-bottom:0; background:rgba(0,0,0,0.1); border-top:none; border-radius: 0 0 6px 6px;">`;
                h += `<thead>${schemas[g.id]}</thead><tbody>`;
                
                g.items.forEach(x => { 
                    let sk = String(x.k).replace(/'/g, "\\'").replace(/"/g, '&quot;'); 
                    let netColor = x.net > 0 ? '#10b981' : (x.net < 0 ? '#ef4444' : 'var(--text-muted)');
                    let isLow = x.ms > 0 && x.s < x.ms; 
                    let sc = x.s < 0 ? 'negative-stock' : (isLow ? 'low-stock' : 'highlight-calc');
                    let yldColor = x.yld >= 90 ? '#10b981' : (x.yld >= 75 ? '#f59e0b' : '#ef4444');
                    
                    let trHtml = `<tr class="${g.id}">`;
                    trHtml += `<td tabindex="0" class="trunc-col" style="font-weight:bold; color:var(--text-main); padding-left:25px;">${x.n}</td>`;
                    
                    if (g.id === 'cat-retail') {
                        trHtml += `<td class="text-right" style="color:#3b82f6;">${x.b.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#8b5cf6;">${x.pb.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.sold.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#fbbf24; font-weight:bold;">${x.warranty.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right ${sc}" style="font-weight:bold;">${x.s.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#f97316; font-weight:bold; text-decoration: underline dotted; cursor: pointer;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="planning">${x.ms.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="font-weight:bold; color:#10b981;">$${x.tv.toFixed(2)}</td>`;
                        trHtml += `<td class="text-right" style="font-weight:bold; color:${netColor};">$${x.net.toFixed(2)}</td>`;
                        trHtml += `<td class="text-right" style="font-weight:bold; color:var(--text-main);">$${(x.msrpv||0).toFixed(2)}</td>`;
                    }
                    else if (g.id === 'cat-sub') {
                        trHtml += `<td class="text-right" style="color:#3b82f6;">${x.b.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#8b5cf6;">${x.pb.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.sold.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.c_prod.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:${yldColor}; font-weight:bold;">${x.yld.toFixed(1)}%</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444; font-weight:bold;">${x.scrap.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#fbbf24; font-weight:bold;">${x.warranty.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right ${sc}" style="font-weight:bold;">${x.s.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#f97316; font-weight:bold; text-decoration: underline dotted; cursor: pointer;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="planning">${x.ms.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="font-weight:bold; color:#10b981;">$${x.tv.toFixed(2)}</td>`;
                    }
                    else if (g.id === 'cat-print') {
                        trHtml += `<td class="text-right" style="color:#3b82f6;">${x.b.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#8b5cf6;">${x.pb.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.sold.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.c_prod.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:${yldColor}; font-weight:bold;">${x.yld.toFixed(1)}%</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444; font-weight:bold;">${x.scrap.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right ${sc}" style="font-weight:bold;">${x.s.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#f97316; font-weight:bold; text-decoration: underline dotted; cursor: pointer;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="planning">${x.ms.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="font-weight:bold; color:#10b981;">$${x.tv.toFixed(2)}</td>`;
                    }
                    else if (g.id === 'cat-label') {
                        trHtml += `<td class="text-right" style="color:#3b82f6;">${x.b.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.sold.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#ef4444;">${x.c_prod.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right ${sc}" style="font-weight:bold;">${x.s.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="color:#f97316; font-weight:bold; text-decoration: underline dotted; cursor: pointer;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="planning">${x.ms.toFixed(2).replace(/\.?0+$/,'')}</td>`;
                        trHtml += `<td class="text-right" style="font-weight:bold; color:#10b981;">$${x.tv.toFixed(2)}</td>`;
                    }
                    
                    trHtml += `</tr>`;
                    h += trHtml;
                });
                h += `</tbody></table>`;
            }
        });
    }
    wrap.innerHTML = window.safeHTML(h); applyTableInteractivity('fgiTableWrap');
}

let SUPPLIER_LEAD_TIME_DAYS = parseFloat(localStorage.getItem('neogleamz_default_lead_time')) || 5;

window.editGlobalLeadTime = function() {
    let current = SUPPLIER_LEAD_TIME_DAYS;
    let fallback = prompt("Enter the Global Fallback Lead Time (in days) to use when an item has no specific lead time set:", current);
    if(fallback !== null) {
        let val = parseFloat(fallback);
        if(!isNaN(val) && val >= 0) {
            SUPPLIER_LEAD_TIME_DAYS = val;
            localStorage.setItem('neogleamz_default_lead_time', val);
            if(typeof renderInventoryTable === 'function') renderInventoryTable();
            const globalLeadEl = document.getElementById('stockzAuditGlobalLeadValPreview');
            if (globalLeadEl) {
                globalLeadEl.innerText = `Global Default: ${val} days`;
            }
            alert(`Global fallback lead time seamlessly updated to ${val} days.`);
        } else {
            alert("Invalid number. Must be a positive numerical value.");
        }
    }
};

const SAFETY_STOCK_MULTIPLIER = 1.10;

window.calculateTrailingVelocity = function(item_key, days=30) {
    if (typeof salesDB === 'undefined' || salesDB.length === 0) return 0;
    let cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    
    let totalQty = 0;
    salesDB.forEach(s => {
        let rawDate = s.sale_date || s['Created at'] || s['Date'] || new Date().toISOString();
        let sDate = new Date(rawDate);
        if (isNaN(sDate.getTime())) return;
        
        let type = s.transaction_type;
        if (sDate >= cutoff && type !== 'Refund' && type !== 'Return') {
            let pName = s.internal_recipe_name;
            let qty = parseFloat(s.qty_sold) || parseFloat(s['Lineitem quantity']) || 1;
            
            if (pName && productsDB[pName]) {
                if (item_key === `RECIPE:::${pName}`) {
                    totalQty += qty;
                } else if (typeof getRawMaterials === 'function') {
                    let required = getRawMaterials(pName, qty);
                    if (required[item_key]) {
                        totalQty += required[item_key];
                    }
                }
            }
        }
    });

    return totalQty / days;
};

window.calculateDynamicROP = function(velocity, leadTimeDays) {
    if (velocity <= 0 || leadTimeDays <= 0) return 0;
    return (velocity * leadTimeDays) * SAFETY_STOCK_MULTIPLIER;
};

let invColumnFilters = {};
window.updateInvColumnFilter = function(col, val) {
    invColumnFilters[col] = val;
    renderInventoryTable();
};

function renderInventoryTable() {
    const wrap = document.getElementById('invTableWrap'); if(!wrap) return;
    renderFgiTable();
    let focusCol = document.activeElement ? document.activeElement.getAttribute('data-col') : null;
    let qStr = "";
    let searchEl = document.getElementById('rawInvSearch');
    if (searchEl) qStr = searchEl.value.toLowerCase().trim();

    const getTh = (col, label, isRight = false, borderBottom = "") => {
        let sCls = (currentInvSort.column === col ? 'sorted-' + currentInvSort.direction : '');
        if (isRight) sCls += " text-right";
        let style = `background: var(--bg-th); box-shadow: inset -1px 0 0 var(--border-color); border: none;`;
        if (borderBottom) style += ` border-bottom: 2px solid ${borderBottom};`;
        else style += ` box-shadow: inset 0 -1px 0 var(--border-color), inset -1px 0 0 var(--border-color);`;
        return `<th class="${sCls}" data-app-click="sortInv" data-col="${col}" style="${style}">${label}</th>`;
    };

    let ths = getTh('np', 'Neogleamz Product') +
              getTh('nn', 'Neogleamz Name') +
              getTh('n', 'Item Name') +
              getTh('p', 'Purchased', true) +
              getTh('c', 'CONS', true, '#ef4444') +
              getTh('pc', 'PROTO', true, '#8b5cf6') +
              getTh('prc', 'PROD', true, '#3b82f6') +
              getTh('sq', 'SCRAP', true, '#b91c1c') +
              getTh('a', 'ADJMT', true, '#0ea5e9') +
              getTh('ms', 'MIN', true, '#f97316') +
              getTh('ld', 'LEAD', true, '#14b8a6') +
              getTh('s', 'STOCK', true, '#f59e0b') +
              getTh('tp', 'ASSETS', true);

    let keys = ['np', 'nn', 'n', 'p', 'c', 'pc', 'prc', 'sq', 'a', 'ms', 'ld', 's', 'tp'];
    let filterRow = `<tr style="background: rgba(0,0,0,0.1);">` + keys.map(k => {
        let val = invColumnFilters[k] || "";
        return `<th style="background: var(--bg-panel); box-shadow: inset 0 -1px 0 var(--border-color), inset -1px 0 0 var(--border-color); border: none; padding: 4px;">
            <input type="text" data-col="${k}" value="${val.replace(/"/g, '&quot;')}" placeholder="Filter..." data-keyup="keyup_window_updateInvColumnFilter" data-colkey="${k}" data-click="click_stopProp" style="width: 100%; padding: 4px; font-size: 11px; background: var(--bg-card); border: 1px solid var(--border-color); color: var(--text-color); border-radius: 4px; box-sizing: border-box;">
        </th>`;
    }).join('') + `</tr>`;

    let h = `<table style="width:100%; border-collapse: separate; border-spacing: 0;"><thead><tr>${ths}</tr>${filterRow}</thead><tbody>`;
    let a = Object.keys(catalogCache).map(k => {
        let c = catalogCache[k], _f = fmtKey(k), i = inventoryDB[k]||{consumed_qty:0, manual_adjustment:0, min_stock:0, scrap_qty:0, prototype_consumed_qty:0, assembly_consumed_qty:0, production_consumed_qty:0, prototype_produced_qty:0, rop_lead_time_days:5};
        let s=c.totalQty-i.consumed_qty-i.scrap_qty+i.manual_adjustment;
        let up=c.avgUnitCost||0;
        let tp=s*up;
        return {
            k:k,
            np:c.neoProd || "",
            nn:c.neoName || "",
            n:c.itemName || "",
            p:c.totalQty,
            c:i.consumed_qty,
            sq:i.scrap_qty,
            a:i.manual_adjustment,
            ms:i.min_stock,
            ld:parseFloat(i.rop_lead_time_days)||SUPPLIER_LEAD_TIME_DAYS,
            s:s,
            up:up,
            tp:tp,
            pc: (i.prototype_consumed_qty||0),
            prc: (i.production_consumed_qty||0)
        };
    });

    if (qStr !== "") {
        a = a.filter(x => 
            String(x.np).toLowerCase().includes(qStr) ||
            String(x.nn).toLowerCase().includes(qStr) ||
            String(x.n).toLowerCase().includes(qStr)
        );
    }

    Object.keys(invColumnFilters).forEach(col => {
        let fStr = (invColumnFilters[col] || "").toLowerCase().trim();
        if (fStr !== "") {
            a = a.filter(x => String(x[col] ?? "").toLowerCase().includes(fStr));
        }
    });

    if(a.length===0){ h += "<tr><td colspan='13' style='text-align:center;'>No matching inventory.</td></tr>"; }
    else {
        a.sort((x,y) => {
            let u = x[currentInvSort.column]; let v = y[currentInvSort.column];
            if (typeof u === 'number' && typeof v === 'number') return currentInvSort.direction === 'asc' ? u - v : v - u;
            u = (u||"").toString().toLowerCase(); v = (v||"").toString().toLowerCase();
            if(u<v) return currentInvSort.direction==='asc'?-1:1;
            if(u>v) return currentInvSort.direction==='asc'?1:-1;
            return 0;
        });
        a.forEach(x => { 
            let vel = window.calculateTrailingVelocity(x.k, 30);
            let dynamicROP = window.calculateDynamicROP(vel, x.ld);
            let finalTarget = Math.max(x.ms, dynamicROP);
            
            let isLow = finalTarget > 0 && x.s <= finalTarget; 
            let sc = x.s<0 ? 'negative-stock' : (isLow ? 'low-stock' : 'highlight-calc'); 
            let sk = String(x.k).replace(/'/g, "\\'").replace(/"/g, '&quot;'); 
            
            let ropPill = (dynamicROP > 0 && isLow) ? `<span style="background:#ef4444; color:#fff; border-radius:12px; font-size:10px; padding:1px 6px; font-weight:bold; margin-left:8px; animation: ropPulse 1.5s infinite;">🚨 ROP: ${dynamicROP.toFixed(1).replace(/\.?0+$/,'')} (Lead: ${x.ld}d)</span>` : '';
            
            h += `<tr>
                <td tabindex="0" class="trunc-col" style="font-weight:bold; color:#0ea5e9;">${x.np}</td>
                <td tabindex="0" class="trunc-col" style="font-weight:bold; color:var(--text-heading);">${x.nn} ${ropPill}</td>
                <td tabindex="0" class="trunc-col" style="font-weight:bold; color:#64748b;">${x.n}</td>
                <td class="text-right">${x.p.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="color:#ef4444;">${x.c.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="color:#8b5cf6;">${x.pc.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="color:#3b82f6;">${x.prc.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="color:#b91c1c;">${x.sq.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="color:#0ea5e9; text-decoration: underline dotted; cursor: pointer; font-weight: bold;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="audit">${x.a!==0?(x.a>0?'+':'')+x.a.toFixed(2).replace(/\.?0+$/,''):'0'}</td>
                <td class="text-right" style="color:#f97316; text-decoration: underline dotted; cursor: pointer; font-weight: bold;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="planning">${x.ms.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="color:#14b8a6; text-decoration: underline dotted; cursor: pointer; font-weight: bold;" data-click="click_openStockzAuditModal" data-key="${sk}" data-tab="planning">${x.ld}</td>
                <td class="text-right ${sc}" style="font-weight:bold;">${x.s.toFixed(2).replace(/\.?0+$/,'')}</td>
                <td class="text-right" style="font-weight:bold; color:#10b981;">$${x.tp.toFixed(2)}</td>
            </tr>`;
        });
    }
    wrap.innerHTML = window.safeHTML(h + `</tbody></table>`);
    applyTableInteractivity('invTableWrap');
    if (focusCol) {
        let inp = wrap.querySelector(`input[data-col="${focusCol}"]`);
        if (inp) {
            inp.focus();
            inp.setSelectionRange(inp.value.length, inp.value.length);
        }
    }
}

async function handleInvEdit(cell, key, p, c, a, sq, mode) {
    try { 
        let rKey = key.replace(/"/g, '"').replace(/\\'/g, "'"); let v = parseFloat(cell.innerText.replace(/[^0-9.-]+/g,"")); 
        if(isNaN(v)) { cell.innerText = oldValTemp; return alert("Valid number required."); } 
        
        if(!inventoryDB[rKey]) inventoryDB[rKey] = {consumed_qty:0, manual_adjustment:0, produced_qty:0, sold_qty:0, min_stock:0, scrap_qty:0, prototype_consumed_qty:0, assembly_consumed_qty:0, production_consumed_qty:0, prototype_produced_qty:0, rop_lead_time_days:5};
        let payload = { item_uuid: window.uuidMap[rKey], consumed_qty: inventoryDB[rKey].consumed_qty, manual_adjustment: inventoryDB[rKey].manual_adjustment, produced_qty: inventoryDB[rKey].produced_qty, sold_qty: inventoryDB[rKey].sold_qty, min_stock: inventoryDB[rKey].min_stock, scrap_qty: inventoryDB[rKey].scrap_qty, prototype_consumed_qty: inventoryDB[rKey].prototype_consumed_qty||0, assembly_consumed_qty: inventoryDB[rKey].assembly_consumed_qty||0, production_consumed_qty: inventoryDB[rKey].production_consumed_qty||0, prototype_produced_qty: inventoryDB[rKey].prototype_produced_qty||0, rop_lead_time_days: parseFloat(inventoryDB[rKey].rop_lead_time_days)||5 };

        
        if(mode === 'produced_qty') { payload.produced_qty = Math.abs(v); if(payload.produced_qty === inventoryDB[rKey].produced_qty) return; }
        else if(mode === 'prototype_produced_qty') { payload.prototype_produced_qty = Math.abs(v); if(payload.prototype_produced_qty === (inventoryDB[rKey].prototype_produced_qty||0)) return; }
        else if(mode === 'sold_qty') { payload.sold_qty = Math.abs(v); if(payload.sold_qty === inventoryDB[rKey].sold_qty) return; }
        else if(mode === 'fgi_stock') { 
            let p = parseFloat(inventoryDB[rKey].produced_qty) || 0;
            let pb = parseFloat(inventoryDB[rKey].prototype_produced_qty) || 0;
            let sold = parseFloat(inventoryDB[rKey].sold_qty) || 0;
            let c_prod = parseFloat(inventoryDB[rKey].production_consumed_qty) || 0;
            let c_proto = parseFloat(inventoryDB[rKey].prototype_consumed_qty) || 0;
            let sq = parseFloat(inventoryDB[rKey].scrap_qty) || 0;
            let a = parseFloat(inventoryDB[rKey].manual_adjustment) || 0;
            payload.manual_adjustment = v - (p - sold - c_prod - sq - Math.max(0, c_proto - pb)); 
            if(payload.manual_adjustment === a) return; 
        }
        else if(mode === 'consumed_qty') { payload.consumed_qty = Math.abs(v); if(payload.consumed_qty === c) return; } 
        else if(mode === 'prototype_consumed_qty') { 
            payload.prototype_consumed_qty = Math.abs(v); let old = parseFloat(inventoryDB[rKey].prototype_consumed_qty)||0;
            if(payload.prototype_consumed_qty === old) return; 
            payload.consumed_qty = (parseFloat(inventoryDB[rKey].consumed_qty)||0) + (payload.prototype_consumed_qty - old);
        } 
        else if(mode === 'assembly_consumed_qty') { payload.assembly_consumed_qty = Math.abs(v); if(payload.assembly_consumed_qty === (inventoryDB[rKey].assembly_consumed_qty||0)) return; } 
        else if(mode === 'production_consumed_qty') { 
            payload.production_consumed_qty = Math.abs(v); let old = parseFloat(inventoryDB[rKey].production_consumed_qty)||0;
            if(payload.production_consumed_qty === old) return; 
            payload.consumed_qty = (parseFloat(inventoryDB[rKey].consumed_qty)||0) + (payload.production_consumed_qty - old);
        } 
        else if(mode === 'stock') { payload.manual_adjustment = v - (p - c - sq); if(payload.manual_adjustment === a) return; }
        else if(mode === 'manual_adjustment') { payload.manual_adjustment = v; if(payload.manual_adjustment === a) return; }
        else if(mode === 'min_stock') { payload.min_stock = Math.abs(v); if(payload.min_stock === inventoryDB[rKey].min_stock) return; }
        else if(mode === 'scrap_qty') { payload.scrap_qty = Math.abs(v); if(payload.scrap_qty === (inventoryDB[rKey].scrap_qty||0)) return; }
        else if(mode === 'rop_lead_time_days') { payload.rop_lead_time_days = Math.abs(v); if(payload.rop_lead_time_days === (parseFloat(inventoryDB[rKey].rop_lead_time_days)||5)) return; }

        sysLog(`Inv Edit: [${rKey}] ${mode} to ${v}`); setMasterStatus("Updating...", "mod-working"); 
        const { error } = await supabaseClient.from('inventory_consumption').upsert(payload, {onConflict:'item_uuid'}); 
        if(error) throw new Error(error.message); 
        
        inventoryDB[rKey] = payload;
        setMasterStatus("Adjusted!", "mod-success"); cell.classList.add('edited-success'); 
        setTimeout(()=>cell.classList.remove('edited-success'),1000); setTimeout(()=>setMasterStatus("Ready.", "status-idle"),2000); 
        window.renderInventoryTable(); window.updateCcMngrStock(); if(typeof renderAnalyticsDashboard === 'function' && document.getElementById('paneSalezAnalyticz')?.style.display === 'flex') renderAnalyticsDashboard();
    } catch(e) { sysLog(e.message, true); setMasterStatus("Error", "mod-error"); cell.innerText = oldValTemp; }
}

window.resetInventoryConsumptionLocally = async function() {
    inventoryDB = {};
    if (typeof window.renderInventoryTable === 'function') window.renderInventoryTable();
    if (typeof window.updateCcMngrStock === 'function') window.updateCcMngrStock();
};

window.resetInventoryConsumption = async function() {
    if (!confirm("⚠️ WARNING: This will completely WIPE all inventory and FGI quantities to 0. Are you absolutely sure?")) return;
    try {
        setSysProgress(30, 'working');
        sysLog("Resetting all inventory consumption to zero...");
        
        const { error: delErr } = await supabaseClient
            .from('inventory_consumption')
            .delete()
            .neq('item_uuid', '00000000-0000-0000-0000-000000000000'); // Standard dummy UUID for delete all
            
        if (delErr) throw delErr;
        
        await window.resetInventoryConsumptionLocally();
        
        setSysProgress(100, 'success');
        sysLog("Inventory completely reset.");
        showToast("✅ All stock levels have been wiped.");
        setTimeout(() => setSysProgress(0, 'working'), 3000);
    } catch(e) {
        setSysProgress(100, 'error');
        sysLog("Reset error: " + e.message, true);
        showToast("Reset Error: " + e.message, 'error');
    }
};

/**
 * Creates a global snapshot of the entire inventory_consumption table.
 * @param {string} name - User-provided name for the snapshot.
 */
window.createInventorySnapshot = async function(name) {
    try {
        if (!name) name = "Manual Snapshot " + new Date().toLocaleString();
        sysLog(`Creating Snapshot: ${name}...`);
        setSysProgress(20, 'working');

        // 1. Fetch current live state
        const { data, error: fetchErr } = await supabaseClient
            .from('inventory_consumption')
            .select('*');
        
        if (fetchErr) throw fetchErr;
        setSysProgress(50, 'working');

        // 2. Insert into snapshots table
        const { error: insertErr } = await supabaseClient
            .from('inventory_snapshots')
            .insert([{
                name: name,
                snapshot_data: data,
                created_by: 'user' // Could be updated with auth context
            }]);

        if (insertErr) throw insertErr;

        setSysProgress(100, 'success');
        sysLog(`Snapshot "${name}" saved.`);
        showToast(`Snapshot "${name}" saved successfully.`, 'success');
        setTimeout(() => setSysProgress(0, 'working'), 3000);
        
        if (window.fetchInventorySnapshots) window.fetchInventorySnapshots(); // Refresh list
    } catch (e) {
        setSysProgress(100, 'error');
        sysLog(`Snapshot Error: ${e.message}`, true);
        showToast(`Snapshot Error: ${e.message}`, 'error');
    }
};

/**
 * Restores the entire inventory state from a specific snapshot.
 * WARNING: This is destructive to current live data.
 * @param {string} snapshotId - The UUID of the snapshot to restore.
 */
window.restoreInventorySnapshot = async function(snapshotId) {
    try {
        if (!confirm("🚨 WARNING: This will DELETE all current stock levels and REVERT to this snapshot. Proceed?")) return;
        
        sysLog("Restoring Inventory Snapshot...");
        setSysProgress(10, 'working');

        // 1. Fetch the snapshot data
        const { data: snapshot, error: fetchErr } = await supabaseClient
            .from('inventory_snapshots')
            .select('snapshot_data, name')
            .eq('id', snapshotId)
            .single();
        
        if (fetchErr) throw fetchErr;
        if (!snapshot || !snapshot.snapshot_data) throw new Error("Snapshot data missing.");
        setSysProgress(30, 'working');

        // 2. Delete current live state
        const { error: delErr } = await supabaseClient
            .from('inventory_consumption')
            .delete()
            .neq('item_uuid', '00000000-0000-0000-0000-000000000000'); // Standard dummy UUID for delete all
        
        if (delErr) throw delErr;
        setSysProgress(60, 'working');

        // 3. Upgrade legacy string keys OR orphaned UUIDs in snapshot data to active UUIDs before inserting
        const upgradedSnapshotData = snapshot.snapshot_data.map(r => {
            // First, if it has a string key, always try to use the active UUID for that string key
            let activeUuid = r.item_uuid;
            if (r.item_key && window.uuidMap && window.uuidMap[r.item_key]) {
                activeUuid = window.uuidMap[r.item_key];
            } 
            // Otherwise, if it has a UUID but no string key, check if this UUID is an orphaned one that needs translating
            else if (activeUuid && window.uuidToNameMap && window.uuidMap) {
                // Find the human-readable string key this orphaned UUID used to belong to
                let oldStringKey = window.uuidToNameMap[activeUuid];
                if (oldStringKey) {
                    // Find the NEW active UUID for that string key
                    let mappedUuid = window.uuidMap[oldStringKey];
                    if (mappedUuid && mappedUuid !== activeUuid) {
                        activeUuid = mappedUuid;
                    }
                }
            }
            // Construct a clean database row object to prevent sending any non-existent columns (like item_key)
            return {
                item_uuid: activeUuid,
                consumed_qty: parseFloat(r.consumed_qty) || 0,
                manual_adjustment: parseFloat(r.manual_adjustment) || 0,
                produced_qty: parseFloat(r.produced_qty) || 0,
                sold_qty: parseFloat(r.sold_qty) || 0,
                min_stock: parseFloat(r.min_stock) || 0,
                scrap_qty: parseFloat(r.scrap_qty) || 0,
                prototype_consumed_qty: parseFloat(r.prototype_consumed_qty) || 0,
                assembly_consumed_qty: parseFloat(r.assembly_consumed_qty) || 0,
                production_consumed_qty: parseFloat(r.production_consumed_qty) || 0,
                prototype_produced_qty: parseFloat(r.prototype_produced_qty) || 0,
                rop_lead_time_days: parseFloat(r.rop_lead_time_days) || 5
            };
        });

        // 4. Re-inject snapshot rows
        const { error: insertErr } = await supabaseClient
            .from('inventory_consumption')
            .insert(upgradedSnapshotData);

        if (insertErr) throw insertErr;
        setSysProgress(90, 'working');

        const { data: freshData, error: fetchFreshErr } = await supabaseClient.from('inventory_consumption').select('*');
        if (fetchFreshErr) throw fetchFreshErr;

        inventoryDB = {};
        if (freshData) {
            freshData.forEach(r => {
                let keys = (window.uuidToAllNamesMap && r.item_uuid && window.uuidToAllNamesMap[r.item_uuid]) ? window.uuidToAllNamesMap[r.item_uuid] : [r.item_key];
                keys.forEach(mappedKey => {
                    inventoryDB[mappedKey] = {
                        consumed_qty: parseFloat(r.consumed_qty) || 0,
                        manual_adjustment: parseFloat(r.manual_adjustment) || 0,
                        produced_qty: parseFloat(r.produced_qty) || 0,
                        sold_qty: parseFloat(r.sold_qty) || 0,
                        min_stock: parseFloat(r.min_stock) || 0,
                        scrap_qty: parseFloat(r.scrap_qty) || 0,
                        prototype_consumed_qty: parseFloat(r.prototype_consumed_qty) || 0,
                        assembly_consumed_qty: parseFloat(r.assembly_consumed_qty) || 0,
                        production_consumed_qty: parseFloat(r.production_consumed_qty) || 0,
                        prototype_produced_qty: parseFloat(r.prototype_produced_qty) || 0,
                        rop_lead_time_days: parseFloat(r.rop_lead_time_days) || 5
                    };
                });
            });
        }

        window.renderInventoryTable();
        window.updateCcMngrStock();
        
        setSysProgress(100, 'success');
        sysLog(`Restored to: ${snapshot.name}`);
        showToast(`Successfully restored to "${snapshot.name}"`, 'success');
        setTimeout(() => setSysProgress(0, 'working'), 3000);
        
        // Reset Preview Area
        const previewArea = document.getElementById('snapshotPreviewArea');
        const previewActions = document.getElementById('snapshotPreviewActions');
        if (previewArea) previewArea.innerHTML = window.safeHTML('<div style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--text-muted); opacity:0.5;"><span style="font-size:48px;">✅</span><p>Restore Complete.</p></div>');
        if (previewActions) previewActions.style.display = 'none';

        // Close modal if open
        let modal = document.getElementById('snapshotManagerModal');
        if (modal) modal.style.display = 'none';

    } catch (e) {
        setSysProgress(100, 'error');
        sysLog(`Restore Error: ${e.message}`, true);
        showToast(`Restore Error: ${e.message}`, 'error');
    }
};

/**
 * Calculates and displays a visual diff between a snapshot and the current live state.
 * @param {string} snapshotId - UUID of the snapshot.
 */
window.previewInventorySnapshot = async function(snapshotId) {
    const previewArea = document.getElementById('snapshotPreviewArea');
    const previewActions = document.getElementById('snapshotPreviewActions');
    if (!previewArea) return;

    try {
        previewArea.innerHTML = window.safeHTML('<div style="padding:40px; text-align:center; color:var(--text-muted);">Analyzing stock impact...</div>');
        previewActions.style.display = 'none';

        // 1. Fetch Snapshot & Current Live Data in parallel
        const [snapshotRes, currentRes] = await Promise.all([
            supabaseClient.from('inventory_snapshots').select('id, snapshot_data, name').eq('id', snapshotId).single(),
            supabaseClient.from('inventory_consumption').select('*')
        ]);

        if (snapshotRes.error) throw snapshotRes.error;
        if (currentRes.error) throw currentRes.error;

        const snapData = snapshotRes.data.snapshot_data || [];
        
        // Decode all snapshot items to their ultimate string key to ensure deterministic matching
        snapData.forEach(r => {
            r.resolved_string_key = null;
            if (r.item_uuid && window.uuidToNameMap) {
                r.resolved_string_key = window.uuidToNameMap[r.item_uuid];
            }
            if (!r.resolved_string_key) {
                r.resolved_string_key = r.item_key || r.item_uuid;
            }
        });

        const liveData = currentRes.data || [];
        
        // Decode all live items to their ultimate string key
        const liveMap = {};
        liveData.forEach(row => { 
            row.resolved_string_key = null;
            if (row.item_uuid && window.uuidToNameMap) {
                row.resolved_string_key = window.uuidToNameMap[row.item_uuid];
            }
            if (!row.resolved_string_key) {
                row.resolved_string_key = row.item_key || row.item_uuid;
            }
            if (row.resolved_string_key) {
                liveMap[row.resolved_string_key] = row;
            }
        });

        // Group by stable string keys
        const allKeys = new Set([...snapData.map(r => r.resolved_string_key), ...Object.keys(liveMap)]);

        const calculateNet = (r, itemKey) => {
            if (!r) return 0;
            const isProduct = itemKey.startsWith('RECIPE:::');
            if (isProduct) {
                const b = parseFloat(r.produced_qty) || 0;
                const pb = parseFloat(r.prototype_produced_qty) || 0;
                const sold = parseFloat(r.sold_qty) || 0;
                const c_prod = parseFloat(r.production_consumed_qty) || 0;
                const c_proto = parseFloat(r.prototype_consumed_qty) || 0;
                const scrap = parseFloat(r.scrap_qty) || 0;
                const adj = parseFloat(r.manual_adjustment) || 0;
                return b - sold - c_prod - scrap + adj - Math.max(0, c_proto - pb);
            } else {
                const totalQty = (typeof catalogCache !== 'undefined' && catalogCache[itemKey]) ? (catalogCache[itemKey].totalQty || 0) : 0;
                return totalQty - (parseFloat(r.consumed_qty) || 0) - (parseFloat(r.scrap_qty) || 0) + (parseFloat(r.manual_adjustment) || 0);
            }
        };

        // 3. Compare and build delta list
        const deltas = [];
        allKeys.forEach(key => {
            if (!key) return;
            let s = snapData.find(r => r.resolved_string_key === key);
            let l = liveMap[key];

            const sNet = calculateNet(s, key);
            const lNet = calculateNet(l, key);

            if (sNet !== lNet || !s || !l) {
                // Decode the UUID into a human-readable name
                let decodedName = key;
                if (window.uuidToAllNamesMap && window.uuidToAllNamesMap[key] && window.uuidToAllNamesMap[key].length > 0) {
                    decodedName = window.uuidToAllNamesMap[key].join(' | ').replace(/RECIPE:::/g, '');
                } else if (window.uuidToNameMap && window.uuidToNameMap[key]) {
                    decodedName = window.uuidToNameMap[key].replace('RECIPE:::', '');
                }

                deltas.push({
                    key,
                    name: decodedName,
                    current: lNet,
                    target: sNet,
                    diff: sNet - lNet,
                    status: !l ? 'NEW' : (!s ? 'REMOVED' : 'CHANGED')
                });
            }
        });

        // 4. Render Delta Table
        if (deltas.length === 0) {
            previewArea.innerHTML = window.safeHTML(`
                <div style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#10b981; gap:10px;">
                    <span style="font-size:32px;">🎯</span>
                    <p>Current stock matches snapshot exactly. No changes required.</p>
                </div>`);
            return;
        }

        let html = `
            <div style="padding-bottom:15px; border-bottom:1px solid rgba(255,255,255,0.05); margin-bottom:15px; display:flex; align-items:center; justify-content:space-between;">
                <span style="font-size:12px; font-weight:bold; color:#f59e0b;">📦 ${deltas.length} Items Impacted</span>
                <span style="font-size:10px; color:var(--text-muted);">Visualizing Delta for: <strong>${snapshotRes.data.name}</strong></span>
            </div>
            <table style="width:100%; border-collapse:collapse; font-family:'JetBrains Mono', monospace; font-size:12px;">
                <thead>
                    <tr style="text-align:left; color:var(--text-muted); border-bottom:1px solid rgba(255,255,255,0.1);">
                        <th style="padding:10px;">ITEM IDENTITY</th>
                        <th style="padding:10px; text-align:right;">LIVE STOCK</th>
                        <th style="padding:10px; text-align:right;">SNAPSHOT</th>
                        <th style="padding:10px; text-align:right;">IMPACT</th>
                    </tr>
                </thead>
                <tbody>`;

        deltas.forEach(d => {
            const diffColor = d.diff > 0 ? '#10b981' : (d.diff < 0 ? '#ef4444' : 'var(--text-muted)');
            const diffPrefix = d.diff > 0 ? '+' : '';
            html += `
                <tr style="border-bottom:1px solid rgba(255,255,255,0.02); background:${d.status === 'CHANGED' ? 'transparent' : (d.status === 'NEW' ? 'rgba(16,185,129,0.05)' : 'rgba(239,68,68,0.05)')}">
                    <td style="padding:12px 10px; color:var(--text-main); font-weight:bold;">${d.name}</td>
                    <td style="padding:12px 10px; color:var(--text-muted); text-align:right;">${d.current}</td>
                    <td style="padding:12px 10px; color:#f59e0b; font-weight:bold; text-align:right;">${d.target}</td>
                    <td style="padding:12px 10px; color:${diffColor}; font-weight:bold; text-align:right;">${diffPrefix}${d.diff}</td>
                </tr>`;
        });

        html += `</tbody></table>`;
        previewArea.innerHTML = window.safeHTML(html);

        // 5. Setup Action Buttons
        previewActions.style.display = 'flex';
        const commitBtn = document.getElementById('snapshotConfirmRestoreBtn');
        if (commitBtn) {
            commitBtn.onclick = () => window.restoreInventorySnapshot(snapshotId);
        }

    } catch (e) {
        previewArea.innerHTML = window.safeHTML(`<div style="padding:40px; text-align:center; color:#ef4444;">Preview Error: ${e.message}</div>`);
    }
};

/**
 * Fetches the list of available snapshots for the UI.
 */
window.fetchInventorySnapshots = async function() {
    try {
        const { data, error } = await supabaseClient
            .from('inventory_snapshots')
            .select('id, created_at, name')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        
        const listWrap = document.getElementById('snapshotListItems');
        if (!listWrap) return;

        if (!data || data.length === 0) {
            listWrap.innerHTML = window.safeHTML('<div style="padding:20px; color:var(--text-muted); text-align:center;">No snapshots found.</div>');
            return;
        }

        listWrap.innerHTML = window.safeHTML(data.map(s => `
            <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.1); border-radius:8px; padding:12px 15px; display:flex; justify-content:space-between; align-items:center; transition:0.2s hover; margin-bottom:8px; min-width: 0;">
                <div style="display:flex; flex-direction:column; gap:2px; flex:1; min-width: 0; margin-right: 15px;">
                    <span style="font-weight:bold; color:var(--text-main); font-size:13px; line-height:1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${s.name}">${s.name}</span>
                    <span style="font-size:10px; color:var(--text-muted);">${new Date(s.created_at).toLocaleString()}</span>
                </div>
                <div style="display:flex; gap:6px; flex-shrink: 0;">
                    <button class="btn-amber" style="padding:4px 10px; font-size:10px; height:28px; line-height:1; display:flex; align-items:center;" data-app-click="previewSnapshot" data-id="${s.id}">🔬 PREVIEW</button>
                    <button class="btn-red" style="padding:4px 8px; font-size:10px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); height:28px;" data-app-click="deleteSnapshot" data-id="${s.id}">✕</button>
                </div>
            </div>
        `).join(''));

    } catch (e) {
        console.error("Snapshot Fetch Error:", e);
    }
};

/**
 * Deletes a specific snapshot.
 */
window.deleteInventorySnapshot = async function(id) {
    try {
        if (!confirm("Are you sure you want to permanently delete this snapshot?")) return;
        const { error } = await supabaseClient.from('inventory_snapshots').delete().eq('id', id);
        if (error) throw error;
        showToast("Snapshot deleted.", 'success');
        window.fetchInventorySnapshots();
    } catch (e) {
        showToast("Delete failed: " + e.message, 'error');
    }
};

window.openSnapshotManager = function() {
    const modal = document.getElementById('snapshotManagerModal');
    if (modal) {
        modal.style.display = 'flex';
        const leftPane = document.getElementById('snapshotLeftPane');
        const savedWidth = localStorage.getItem('neoSnapshotLeftWidth');
        if (leftPane && savedWidth) leftPane.style.width = savedWidth;
        window.fetchInventorySnapshots();
    }
};

window.closeSnapshotManager = function() {
    const modal = document.getElementById('snapshotManagerModal');
    if (modal) modal.style.display = 'none';
};

/**
 * Standard Neogleamz Resizer Logic for the Dashboard.
 */
window.initSnapshotDashboardResize = function(e) {
    const resizer = document.getElementById('snapshotDashboardResizer');
    const leftPane = document.getElementById('snapshotLeftPane');
    if (!resizer || !leftPane) return;

    let startX = e.clientX;
    let startWidth = leftPane.getBoundingClientRect().width;
    document.body.style.cursor = 'col-resize';
    resizer.classList.add('dragging');

    function onSnapshotMouseMove(e) {
        const delta = e.clientX - startX;
        let newWidth = startWidth + delta;
        
        // Boundaries
        if (newWidth < 300) newWidth = 300;
        if (newWidth > window.innerWidth - 400) newWidth = window.innerWidth - 400;

        leftPane.style.width = newWidth + 'px';
    }

    function onSnapshotMouseUp() {
        document.body.style.cursor = '';
        resizer.classList.remove('dragging');
        localStorage.setItem('neoSnapshotLeftWidth', leftPane.style.width);
        document.removeEventListener('mousemove', onSnapshotMouseMove);
        document.removeEventListener('mouseup', onSnapshotMouseUp);
    }

    document.addEventListener('mousemove', onSnapshotMouseMove);
    document.addEventListener('mouseup', onSnapshotMouseUp);
};

window.handleCreateSnapshot = function() {
    const input = document.getElementById('snapshotNameInput');
    const name = input ? input.value.trim() : "";
    if (!name) {
        showToast("Please enter a name for the snapshot.", 'error');
        return;
    }
    window.createInventorySnapshot(name);
    if (input) input.value = "";
};

window.printReorderReport = function() {
    try {
        let html = `<html><head><title>Neogleamz Reorder Report</title><style>body{font-family:sans-serif; padding:20px;} table{width:100%; border-collapse:collapse; font-size:14px; margin-top: 15px;} th,td{border:1px solid #ccc; padding:8px; text-align:left;} th{background:#f1f5f9;}</style></head><body>`;
        html += `<h2>🚨 Low Stock Reorder Report</h2><p style="color:#64748b; font-size:14px;">Date: ${new Date().toLocaleDateString()}</p>`;
        
        let items = [];
        
        let onHand = {};
        let dependentDemand = {};
        let buildTargets = {};
        let purchaseTargets = {};

        // Helper to evaluate physical stock
        function getStock(k, isProduct) {
            let i = inventoryDB[k] || {};
            if (isProduct) {
                let b = parseFloat(i.produced_qty) || 0; let pb = parseFloat(i.prototype_produced_qty) || 0; 
                let sold = parseFloat(i.sold_qty) || 0; let c_prod = parseFloat(i.production_consumed_qty) || 0; 
                let c_proto = parseFloat(i.prototype_consumed_qty) || 0; let scrap = parseFloat(i.scrap_qty) || 0; 
                let adj = parseFloat(i.manual_adjustment) || 0;
                return b - sold - c_prod - scrap + adj - Math.max(0, c_proto - pb); 
            } else {
                let c = catalogCache[k] || {totalQty:0};
                return c.totalQty - (parseFloat(i.consumed_qty) || 0) - (parseFloat(i.scrap_qty) || 0) + (parseFloat(i.manual_adjustment) || 0);
            }
        }

        // Initialize Physical Stocks
        Object.keys(productsDB).forEach(p => onHand[`RECIPE:::${p}`] = getStock(`RECIPE:::${p}`, true));
        Object.keys(catalogCache).forEach(k => onHand[k] = getStock(k, false));

        // Get effectively available stock considering downstream demand
        function getNet(k) { return (onHand[k] || 0) + (buildTargets[k.replace('RECIPE:::', '')] || 0) + (purchaseTargets[k] || 0) - (dependentDemand[k] || 0); }

        // Iterative MRP Resolution Algorithm
        let changed = true;
        let iter = 0;
        while(changed && iter < 100) {
            changed = false; iter++;
            
            // Re-evaluate FGIs & Sub-Assemblies
            Object.keys(productsDB).forEach(p => {
                let k = `RECIPE:::${p}`;
                let ms = parseFloat((inventoryDB[k]||{}).min_stock) || 0;
                let net = getNet(k);
                let deficit = ms - net; 
                if (deficit > 0.0001) {
                    buildTargets[p] = (buildTargets[p] || 0) + deficit;
                    changed = true; 
                    
                    (productsDB[p] || []).forEach(comp => {
                        let subK = comp.item_key || comp.di_item_id || comp.name;
                        let qPer = parseFloat(comp.quantity || comp.qty) || 1;
                        dependentDemand[subK] = (dependentDemand[subK] || 0) + (qPer * deficit);
                    });
                }
            });

            // Re-evaluate Raw Supply Chain (End of the line)
            Object.keys(catalogCache).forEach(k => {
                let ms = parseFloat((inventoryDB[k]||{}).min_stock) || 0;
                let net = getNet(k);
                let deficit = ms - net;
                if (deficit > 0.0001) {
                    purchaseTargets[k] = (purchaseTargets[k] || 0) + deficit;
                    changed = true;
                }
            });
        }

        // --- Production Targets Build List (Tree View) ---
        html += `<h3>🏭 Production Targets Build List</h3><div style="margin-bottom:20px; padding:15px; background:#fffbdd; border:1px solid #fde047; border-radius:5px; font-size:12px;"><strong>Note:</strong> "On Hand" indicates physical stock at the time of report generation. It does not dynamically deplete for shared components across multiple builds. Refer to the Low Inventory Supply Chain Report below for aggregate raw material ordering deficits.</div>`;

        let deficits = [];
        Object.keys(productsDB).forEach(p => {
            let k = `RECIPE:::${p}`;
            let ms = parseFloat((inventoryDB[k]||{}).min_stock) || 0;
            if (ms <= 0) return;
            let i = inventoryDB[k] || {};
            let b = parseFloat(i.produced_qty) || 0; let pb = parseFloat(i.prototype_produced_qty) || 0; 
            let sold = parseFloat(i.sold_qty) || 0; let c_prod = parseFloat(i.production_consumed_qty) || 0; 
            let c_proto = parseFloat(i.prototype_consumed_qty) || 0; let scrap = parseFloat(i.scrap_qty) || 0; 
            let adj = parseFloat(i.manual_adjustment) || 0;
            let s = b - sold - c_prod - scrap + adj - Math.max(0, c_proto - pb); 
            
            if (s < ms) deficits.push({ n: p, ms: ms, s: s, short: ms - s });
        });

        if (deficits.length === 0) {
            html += `<p style="padding:20px; font-weight:bold; color:#10b981; border:1px solid #cbd5e1; border-radius:5px; background:#f8fafc;">✅ All production products are at or above optimal stock levels.</p>`;
        } else {
            function getStockLocal(k, isProd) {
                let i = inventoryDB[k] || {};
                if (isProd) {
                    let b = parseFloat(i.produced_qty) || 0; let pb = parseFloat(i.prototype_produced_qty) || 0; 
                    let sold = parseFloat(i.sold_qty) || 0; let c_prod = parseFloat(i.production_consumed_qty) || 0; 
                    let c_proto = parseFloat(i.prototype_consumed_qty) || 0; let scrap = parseFloat(i.scrap_qty) || 0; 
                    let adj = parseFloat(i.manual_adjustment) || 0;
                    return b - sold - c_prod - scrap + adj - Math.max(0, c_proto - pb); 
                } else {
                    let c = catalogCache[k] || {totalQty:0};
                    return c.totalQty - (parseFloat(i.consumed_qty) || 0) - (parseFloat(i.scrap_qty) || 0) + (parseFloat(i.manual_adjustment) || 0);
                }
            }

            function buildTree(pName, reqQty) {
                let recipe = productsDB[pName] || [];
                if (recipe.length === 0) return "";
                let thtml = "<ul style='list-style-type:none; padding-left:20px;'>";
                recipe.forEach(comp => {
                    let subK = comp.item_key || comp.di_item_id || comp.name;
                    let qPer = parseFloat(comp.quantity || comp.qty) || 1;
                    let totalReq = qPer * reqQty;
                    let isProd = subK.startsWith('RECIPE:::');
                    let stock = getStockLocal(subK, isProd);
                    let ok = stock >= totalReq;
                    let statStr = ok ? `<span class="stock-badge" style="background:#d1fae5; color:#065f46; display:inline-block; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold; margin-left:8px;">✅ OK</span>` : `<span class="stock-badge" style="background:#fee2e2; color:#991b1b; display:inline-block; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold; margin-left:8px;">🔴 SHORT ${ (totalReq - stock).toFixed(2).replace(/\.?0+$/,'') }</span>`;
                    
                    // unused
                    if (isProd) {
                        let s = subK.replace('RECIPE:::', '');
                        let is3D = !!(productsDB[s] && productsDB[s].is_3d_print);
                        let isSub = !!isSubassemblyDB[s];
                        let icn = is3D ? "🖨️ " : (isSub ? "⚙️ " : "📦 ");
                        displayName = icn + s;
                        thtml += `<li style='margin:5px 0; font-size:14px; display:flex; align-items:flex-start; gap:8px;'><span style='width:12px; flex-shrink:0; font-size:18px; color:#cbd5e1; line-height:1; margin-top:-2px;'>⌞</span><div style="flex:1;"><strong>${displayName}</strong> <span style="color:#64748b; font-size:12px;">(Req: ${totalReq.toFixed(2).replace(/\.?0+$/,'')} | On Hand: ${stock.toFixed(2).replace(/\.?0+$/,'')})</span> ${statStr}`;
                        if (!ok) thtml += buildTree(s, totalReq - stock);
                        thtml += `</li>`;
                    } else {
                        let c = catalogCache[subK];
                        displayName = c ? (c.neoName || c.itemName) : subK;
                        thtml += `<li style='margin:5px 0; font-size:14px; display:flex; align-items:flex-start; gap:8px;'><span style='width:12px; flex-shrink:0; font-size:18px; color:#cbd5e1; line-height:1; margin-top:-2px;'>⌞</span><div style="flex:1;">🧵 <strong>${displayName}</strong> <span style="color:#64748b; font-size:12px;">(Req: ${totalReq.toFixed(2).replace(/\.?0+$/,'')} | On Hand: ${stock.toFixed(2).replace(/\.?0+$/,'')})</span> ${statStr}</div></li>`;
                    }
                });
                thtml += "</ul>";
                return thtml;
            }

            deficits.sort((a,b) => b.short - a.short).forEach(d => {
                let is3D = !!(productsDB[d.n] && productsDB[d.n].is_3d_print);
                let isSub = !!isSubassemblyDB[d.n];
                let icn = is3D ? "🖨️ " : (isSub ? "⚙️ " : "📦 ");
                html += `<div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:5px; padding:15px; margin-bottom:15px;">`;
                html += `<div style="font-size:16px; font-weight:bold; color:#0f172a;">${icn} ${d.n} <span style="font-size:13px; font-weight:normal; color:#64748b; margin-left:10px;">(Target: ${d.ms.toFixed(2).replace(/\.?0+$/,'')} | Current: ${d.s.toFixed(2).replace(/\.?0+$/,'')} | Must Build: <span style="color:#f97316; font-weight:bold;">${d.short.toFixed(2).replace(/\.?0+$/,'')}</span>)</span></div>`;
                html += buildTree(d.n, d.short);
                html += `</div>`;
            });
        }
        
        html += `<br><hr style="border:none; border-top:1px solid #cbd5e1; margin:20px 0;">`;

        html += `<h3>📦 Supply Chain Deficits (Order These)</h3>`;
        
        Object.keys(purchaseTargets).forEach(k => {
            let c = catalogCache[k] || {}; let _f = fmtKey(k); let i = inventoryDB[k] || {};
            let currentStock = onHand[k] || 0;
            let ms = parseFloat(i.min_stock) || 0;
            let depDemand = dependentDemand[k] || 0;
            let short = purchaseTargets[k];
            items.push({nn: c.neoName, n: c.itemName, sp: c.spec, s: currentStock, ms: ms, short: short, depDemand: depDemand, cost: short * (c.avgUnitCost || 0)}); 
        });

        if(items.length === 0) { 
            html += `<p style="padding:20px; font-weight:bold; color:#10b981; border:1px solid #cbd5e1; border-radius:5px; background:#f8fafc;">✅ All monitored raw stock levels are optimal.</p>`; 
        } 
        else {
            html += `<table><thead><tr><th>Neogleamz Name</th><th>Item Name</th><th>Spec</th><th>STOCK</th><th>Dep. Req</th><th>Min Target</th><th>Shortfall</th><th>Est. Cost to Restock</th></tr></thead><tbody>`;
            let grandTotal = 0;
            items.sort((a,b) => b.cost - a.cost).forEach(x => { grandTotal += x.cost; let displaySpec = x.sp === '(Mixed Specs)' ? '' : x.sp; html += `<tr><td>${x.nn || ''}</td><td>${x.n}</td><td>${displaySpec}</td><td style="color:#ef4444; font-weight:bold;">${x.s.toFixed(2).replace(/\.?0+$/,'')}</td><td style="color:#64748b;">${x.depDemand > 0 ? x.depDemand.toFixed(2).replace(/\.?0+$/,'') : '-'}</td><td>${x.ms.toFixed(2).replace(/\.?0+$/,'')}</td><td style="font-weight:bold;">${x.short.toFixed(2).replace(/\.?0+$/,'')}</td><td>$${x.cost.toFixed(2)}</td></tr>`; });
            html += `<tr><td colspan="7" style="text-align:right; font-weight:bold; padding-top: 15px;">Total Capital Required:</td><td style="font-weight:bold; padding-top: 15px;">$${grandTotal.toFixed(2)}</td></tr>`;
            html += `</tbody></table>`;
        }
        html += `</body></html>`; let win = window.open('', '', 'width=900,height=700'); const safe = DOMPurify.sanitize(html); win.document.write(safe); win.document.close(); setTimeout(() => win.print(), 250);
    } catch (e) { sysLog(e.message, true); }
}

// ========================================================

// ========================================================
// ========================================================
// ========================================================
// ========================================================
// ========================================================
// VELOCITYZ FORECASTING & ROP MODAL LOGIC
// ========================================================
let velocityzState = {};
window.velocityzTreeState = window.velocityzTreeState || {};

window.openVelocityzModal = function() {
    let matrixInput = document.getElementById('velocityzMatrixDays');
    let multiInput = document.getElementById('velocityzMultiplier');
    if(matrixInput) matrixInput.value = 30;
    if(multiInput) multiInput.value = 1.0;
    
    window.recomputeVelocityzBaseline();
    document.getElementById('velocityzModal').style.display = 'flex';
};

window.recomputeVelocityzBaseline = function() {
    let matrixInput = document.getElementById('velocityzMatrixDays');
    let multiInput = document.getElementById('velocityzMultiplier');
    let matrixDays = matrixInput ? parseFloat(matrixInput.value) : 30;
    let multiplier = multiInput ? parseFloat(multiInput.value) : 1.0;
    
    if (isNaN(matrixDays) || matrixDays < 1) matrixDays = 30;
    if (isNaN(multiplier) || multiplier <= 0) multiplier = 1.0;

    velocityzState = {};

    if (typeof salesDB !== 'undefined' && salesDB.length > 0) {
        let baselineCutoff = new Date();
        baselineCutoff.setDate(baselineCutoff.getDate() - 30);
        
        let matrixCutoff = new Date();
        matrixCutoff.setDate(matrixCutoff.getDate() - matrixDays);
        
        salesDB.forEach(s => {
            let rawDate = s.sale_date || s['Created at'] || s['Date'] || new Date().toISOString();
            let saleDate = new Date(rawDate);
            if (isNaN(saleDate.getTime())) return;

            let type = s.transaction_type;
            if (type !== 'Refund' && type !== 'Return' && type !== 'IGNORE' && type !== 'Pre-Ship Exchange') {
                let pName = s.internal_recipe_name;
                let qtySold = parseFloat(s.qty_sold) || parseFloat(s['Lineitem quantity']) || 1;
                
                if (pName && productsDB[pName]) {
                    if (!velocityzState[pName]) {
                        velocityzState[pName] = { baselineDaily: 0, matrixDaily: 0, forecastQty: 0 };
                    }
                    
                    if (saleDate >= baselineCutoff) {
                        velocityzState[pName].baselineDaily += (qtySold / 30);
                    }
                    if (saleDate >= matrixCutoff) {
                        velocityzState[pName].matrixDaily += (qtySold / matrixDays);
                    }
                }
            }
        });
    }

    // Only compute forecasts for items that actually have valid FGI sales data
    Object.keys(velocityzState).forEach(pName => {
        let customTotal = velocityzState[pName].matrixDaily * matrixDays * multiplier;
        velocityzState[pName].forecastQty = Math.ceil(customTotal);
    });

    window.renderVelocityzFGI();
    window.runVelocityzExplosion();
};

window.closeVelocityzModal = function() {
    document.getElementById('velocityzModal').style.display = 'none';
};

window.resetVelocityzForecast = function() {
    let matrixInput = document.getElementById('velocityzMatrixDays');
    let multiInput = document.getElementById('velocityzMultiplier');
    if(matrixInput) matrixInput.value = 30;
    if(multiInput) multiInput.value = 1.0;

    window.velocityzTreeState = {}; // Fold everything back up
    window.recomputeVelocityzBaseline();
};

window.updateVelocityzForecast = function(pName, val) {
    let parsed = parseFloat(val);
    if (isNaN(parsed) || parsed < 0) parsed = 0;
    if (velocityzState[pName]) {
        velocityzState[pName].forecastQty = parsed;
        window.runVelocityzExplosion();
    }
};

window.renderVelocityzFGI = function() {
    let tbody = document.getElementById('velocityzFgiList');
    if (!tbody) return;
    
    let html = '';
    let keys = Object.keys(velocityzState).sort();
    
    if (keys.length === 0) {
        let tempDiv = document.createElement('div');
        tempDiv.innerHTML = window.safeHTML(
            '<table><tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 15px;">No FGI history found.</td></tr></table>');
        tbody.innerHTML = tempDiv.querySelector('table').innerHTML;
        return;
    }

    let matrixInput = document.getElementById('velocityzMatrixDays');
    let multiInput = document.getElementById('velocityzMultiplier');
    let matrixDays = matrixInput ? parseFloat(matrixInput.value) || 30 : 30;
    let multiplier = multiInput ? parseFloat(multiInput.value) || 1.0 : 1.0;

    keys.forEach(pName => {
        let st = velocityzState[pName];
        let bDaily = st.baselineDaily;
        let mDaily = st.matrixDaily;
        let mTotal = mDaily * matrixDays * multiplier;
        
        let is3D = !!(productsDB[pName] && productsDB[pName].is_3d_print);
        let isLabel = !!(productsDB[pName] && productsDB[pName].is_label);
        let isSub = !!(typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[pName]);
        let icn = is3D ? "🖨️" : (isLabel ? "🏷️" : (isSub ? "⚙️" : "📦"));
        
        html += `<tr style="border-bottom: 1px solid var(--border-color);">
            <td>
                <div style="display: flex; align-items: center; gap: 6px; font-weight: bold; color: var(--text-heading);">
                    <span>${icn}</span> <span>${pName}</span>
                </div>
            </td>
            <td class="text-right" style="color: var(--text-muted);">${bDaily.toFixed(2).replace(/\.?0+$/,'')}</td>
            <td class="text-right" style="color: #10b981; font-weight: bold;">${mDaily.toFixed(2).replace(/\.?0+$/,'')}</td>
            <td class="text-right" style="color: #8b5cf6; font-weight: bold;">${mTotal.toFixed(1).replace(/\.?0+$/,'')}</td>
            <td class="text-right">
                <input type="number" min="0" value="${st.forecastQty}" 
                       data-app-input="forecast" data-item="${pName.replace(/'/g, "&apos;")}" 
                       style="width: 70px; text-align: right; background: var(--bg-input); border: 1px solid #f59e0b; color: #f59e0b; font-weight: bold; padding: 4px;">
            </td>
        </tr>`;
    });
    
    let tempDiv = document.createElement('div');
    tempDiv.innerHTML = window.safeHTML(`<table>${html}</table>`);
    tbody.innerHTML = tempDiv.querySelector('table').innerHTML;
};

window.buildVelocityzTreeHTML = function(pName, reqQty, isRoot = false, idPath = "") {
    let recipe = productsDB[pName] || [];
    if (recipe.length === 0) {
        if (isRoot) return `<div style="padding: 15px; color: #ef4444; font-size: 12px; font-weight: bold; background: rgba(239, 68, 68, 0.1); border-radius: 6px; margin-top: 10px;">⚠️ No Bill of Materials (Recipe) defined for this product in the catalog.</div>`;
        return "";
    }
    
    let html = `<ul style="list-style-type:none; padding-left: ${isRoot ? '0' : '20px'}; border-left: ${isRoot ? 'none' : '1px dashed var(--border-color)'}; margin: ${isRoot ? '0' : '5px 0 0 10px'};">`;
    
    recipe.forEach(comp => {
        let subK = comp.item_key || comp.di_item_id || comp.name;
        let qPer = parseFloat(comp.quantity || comp.qty) || 1;
        let totalReq = qPer * reqQty;
        
        let isProd = subK.startsWith('RECIPE:::');
        // unused
        
        if (isProd) {
            let s = subK.replace('RECIPE:::', '');
            let is3D = !!(productsDB[s] && productsDB[s].is_3d_print);
            let isLabel = !!(productsDB[s] && productsDB[s].is_label);
            let isSub = !!(typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[s]);
            let icn = is3D ? "🖨️ " : (isLabel ? "🏷️ " : (isSub ? "⚙️ " : "📦 "));
            displayName = icn + s;
            
            let childId = idPath + '_' + s.replace(/\W/g, '_');
            let childHtml = window.buildVelocityzTreeHTML(s, totalReq, false, childId);
            
            if (childHtml) {
                let isOpen = window.velocityzTreeState && window.velocityzTreeState[childId] ? "open" : "";
                html += `<li style="margin-bottom: 8px;">
                    <details id="${childId}" ${isOpen}>
                        <summary style="cursor: pointer; display: inline-flex; align-items: center; user-select: none;">
                            <span style="font-weight: bold; color: var(--text-heading); font-size: 13px;">${displayName}</span>
                            <span style="background: var(--bg-panel); color: #f97316; font-size: 11px; font-weight: 900; padding: 2px 8px; border-radius: 12px; border: 1px solid #f97316; margin-left: 10px;">${totalReq.toFixed(2).replace(/\.?0+$/,'')}</span>
                        </summary>
                        ${childHtml}
                    </details>
                </li>`;
            } else {
                html += `<li style="margin-bottom: 5px; padding: 4px 0; display: flex; align-items: center;">
                    <span style="color: var(--text-heading); font-size: 13px;">${displayName}</span>
                    <span style="color: #f97316; font-size: 12px; font-weight: bold; margin-left: auto;">${totalReq.toFixed(2).replace(/\.?0+$/,'')}</span>
                </li>`;
            }
        } else {
            let c = typeof catalogCache !== 'undefined' ? catalogCache[subK] : null;
            if (c) displayName = '🧵 ' + (c.neoName || c.itemName);
            else displayName = '🧵 ' + subK;
            
            html += `<li style="margin-bottom: 5px; padding: 4px 0; display: flex; align-items: center;">
                <span style="color: var(--text-muted); font-size: 13px;">${displayName}</span>
                <span style="color: #0ea5e9; font-size: 12px; font-weight: bold; margin-left: auto;">${totalReq.toFixed(2).replace(/\.?0+$/,'')}</span>
            </li>`;
        }
    });
    
    html += `</ul>`;
    return html;
};

window.runVelocityzExplosion = function() {
    let outContainer = document.getElementById('velocityzBOMList');
    if (!outContainer) return;

    window.velocityzTreeState = window.velocityzTreeState || {};
    outContainer.querySelectorAll('details').forEach(det => {
        if (det.id) {
            window.velocityzTreeState[det.id] = det.hasAttribute('open');
        }
    });

    let html = '';
    let hasData = false;

    Object.keys(velocityzState).forEach(pName => {
        let fcast = velocityzState[pName].forecastQty;
        if (fcast > 0) {
            hasData = true;
            let rootId = 'vel_rt_' + pName.replace(/\W/g, '_');
            
            let is3D = !!(productsDB[pName] && productsDB[pName].is_3d_print);
            let isLabel = !!(productsDB[pName] && productsDB[pName].is_label);
            let isSub = !!(typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[pName]);
            let icn = is3D ? "🖨️ " : (isLabel ? "🏷️ " : (isSub ? "⚙️ " : "📦 "));
            let typeTag = is3D ? "3D PRINT" : (isLabel ? "CUSTOM LABEL" : (isSub ? "SUB-ASSEMBLY" : "RETAIL GOOD"));

            let treeHtml = window.buildVelocityzTreeHTML(pName, fcast, true, rootId);
            
            let isOpen = window.velocityzTreeState[rootId] ? "open" : "";
            
            html += `<div style="background: var(--bg-container); border: 1px solid var(--border-color); border-radius: 8px; padding: 15px; margin-bottom: 15px; box-shadow: 0 4px 6px var(--shadow-color);">
                <details id="${rootId}" ${isOpen}>
                    <summary style="cursor: pointer; display: flex; justify-content: space-between; align-items: center; user-select: none; border-bottom: 2px solid var(--border-color); padding-bottom: 10px; margin-bottom: 5px;">
                        <span style="font-weight: 900; color: #f97316; font-size: 16px; text-transform: uppercase; display: flex; align-items: center;">
                            ${icn} ${pName} 
                            <span style="font-size: 10px; margin-left: 10px; padding: 2px 6px; background: rgba(0,0,0,0.2); border-radius: 4px; border: 1px solid #f97316; color: #f97316;">${typeTag}</span>
                        </span>
                        <span style="background: rgba(249, 115, 22, 0.1); color: #f97316; font-size: 14px; font-weight: 900; padding: 4px 12px; border-radius: 20px; border: 1px solid #f97316;">${fcast} TARGET</span>
                    </summary>
                    ${treeHtml}
                </details>
            </div>`;
        }
    });

    if (!hasData) {
        html = '<div style="text-align: center; color: var(--text-muted); padding: 50px;">Input forecast targets to explode BOM</div>';
    }

    outContainer.innerHTML = window.safeHTML(html);
};

// ========================================================
// REMOTE MOBILE BARCODE SCANNER BRIDGE
// ========================================================
// One-time pairing (window.PairingEngine, assets/js/pairing-engine.js):
// - Each time the cycle-count modal opens, a fresh random 128-bit pairing id is created from the
//   browser's secure random source. It lives only in memory here, names the channel and travels
//   only in the QR link's fragment; the QR is drawn locally. The screen shows the last 4
//   characters only.
// - The phone's handshake (MOBILE_CONNECT) carries its device nonce. The first valid device claims
//   the pairing and gets PAIRING_ACK; any other device gets PAIRING_REFUSED with a reason. The
//   phone is given nothing but the channel itself.
// - Every phone message is ignored unless the pairing is claimed, unexpired and the message
//   carries the claiming device's nonce (ccIsFromPairedPhone).
// - An unclaimed pairing is replaced after 10 minutes (new id, new QR); a claimed one ends at the
//   4-hour cap. The channel is removed and the timer cleared on every way out of the modal.
// - Server-checked links (docs/plans/fix-hub-followups-pass2.md): the link is registered with the
//   server before the channel opens or the QR code is drawn, the channel is opened with the
//   server-checked option, and the link is removed on every way out. If the server refuses the
//   registration or the join, the modal shows an error; there is no fallback to an unchecked link.
window.ccSyncChannel = null;
let ccPairing = null;       // current pairing record (memory only)
let ccPairingTimer = null;  // unclaimed renewal or claimed cap
let ccLinkTopic = null;     // registered link name of the current (or starting) pairing
let ccStartSeq = 0;         // bumped by every start and stop; an older start still in flight then gives up
let currentPreviewMode = 'phone'; // phone | pc | both

const CC_PAIRING_ERROR_TEXT = 'Could not create a secure pairing code. Reload the Hub and try again.';
const CC_SECURE_LINK_ERROR_TEXT = 'Could not start a secure link. Reload the Hub and try again.';
const CC_LINK_ERROR_TEXT = 'Could not build the pairing link. Check the IP override and click Update.';
const CC_FRAME_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const CC_QR_SIZE = 256;

function ccSetPairingStatus(text, color) {
    const el = document.getElementById('stockzAuditMobileSyncStatus');
    if (!el) return;
    el.textContent = text;
    el.style.color = color || 'var(--text-muted)';
}

function ccShowPairingCode(pairingId) {
    const el = document.getElementById('stockzAuditMobileSessionDetails');
    if (el) el.textContent = pairingId ? `Pairing code ends …${pairingId.slice(-4)}` : '';
}

function ccShowPairingError(text) {
    ccSetPairingStatus(text || CC_PAIRING_ERROR_TEXT, '#ef4444');
    ccShowPairingCode(null);
}

function ccPairingIsClaimed() {
    return !!(ccPairing && window.PairingEngine && window.PairingEngine.pairingState(ccPairing, Date.now()) === 'claimed');
}

/** True only for a message on the current pairing's channel from the device that claimed it. */
function ccIsFromPairedPhone(pairingId, envelope) {
    if (!ccPairing || ccPairing.id !== pairingId || !ccPairingIsClaimed()) return false;
    const payload = envelope ? envelope.payload : null;
    return !!payload && typeof payload === 'object' && payload.deviceNonce === ccPairing.deviceNonce;
}

/**
 * True when a phone-sent item key is one of the item list's own option values (the same list the
 * phone's directory was built from). The blank "choose" option counts only when allowBlank is set.
 * Compares strings only, never looks a key up on an object.
 */
function ccIsKnownAuditItem(value, allowBlank) {
    if (typeof value !== 'string') return false;
    if (value === '') return !!allowBlank;
    const select = document.getElementById('stockzAuditItemSelect');
    if (!select) return false;
    for (let i = 0; i < select.options.length; i++) {
        if (select.options[i].value === value) return true;
    }
    return false;
}

/**
 * Sends to the phone only while a claimed, unexpired pairing exists. Every message carries the
 * claiming device's code so the phone can tell it is addressed to it.
 */
function ccSendToPhone(event, payload) {
    if (!window.ccSyncChannel || !ccPairingIsClaimed()) return Promise.resolve();
    const body = Object.assign({}, payload || {}, { deviceNonce: ccPairing.deviceNonce });
    return window.ccSyncChannel.send({ type: 'broadcast', event: event, payload: body }).catch(() => {});
}

/**
 * Reads a slider value sent by the phone: only a finite number or a non-empty numeric string is
 * used, kept inside the slider's own min/max. Anything else leaves the slider unchanged.
 * Returns true when the slider was written.
 */
function ccApplyPhoneSliderValue(slider, raw) {
    if (!slider) return false;
    let num;
    if (typeof raw === 'number') {
        num = raw;
    } else if (typeof raw === 'string' && raw.trim() !== '') {
        num = Number(raw);
    } else {
        return false;
    }
    if (!Number.isFinite(num)) return false;
    const min = slider.min === '' ? NaN : Number(slider.min);
    const max = slider.max === '' ? NaN : Number(slider.max);
    if (Number.isFinite(min)) num = Math.max(min, num);
    if (Number.isFinite(max)) num = Math.min(max, num);
    slider.value = String(num);
    return true;
}

/**
 * The planning display the phone mirrors (PC_STOCK_UPDATE and PC_PLANNING_UPDATE). The alert is
 * sent as a state name only ('reorder' or 'healthy'); the phone owns the badge text and colours.
 */
function ccBuildPlanningPayload() {
    const planning = {
        minTarget: document.getElementById('stockzAuditMinSlider')?.value || 0,
        leadTime: document.getElementById('stockzAuditLeadSlider')?.value || 0,
        velocityText: document.getElementById('stockzAuditVelocityPreview')?.innerText || '0.00 / day',
        ropText: document.getElementById('stockzAuditROPValPreview')?.innerText || '0.00 units'
    };
    const alertState = document.getElementById('stockzAuditAlertStatusBadge')?.dataset.alertState;
    if (alertState === 'reorder' || alertState === 'healthy') planning.alertState = alertState;
    return planning;
}

/** A stock number for the phone tiles: a finite number, otherwise 0. */
function ccTileNumber(value) {
    const num = parseFloat(value);
    return Number.isFinite(num) ? num : 0;
}

/** A stored number for the phone history rows: a finite number, otherwise null. */
function ccHistoryNumber(value) {
    const num = parseFloat(value);
    return Number.isFinite(num) ? num : null;
}

/** Stored text for the phone history rows: plain text cut to a fixed length. */
function ccHistoryText(value, max) {
    return String(value === null || value === undefined ? '' : value).slice(0, max);
}

const CC_HISTORY_MAX_ROWS = 100;

function ccClearPairingTimer() {
    if (ccPairingTimer) {
        clearTimeout(ccPairingTimer);
        ccPairingTimer = null;
    }
}

function ccResetPhonePanel() {
    currentPreviewMode = 'phone';
    const statusIndicator = document.getElementById('stockzAuditScannerStatusIndicator');
    const qrContainer = document.getElementById('stockzAuditMobileQRContainer');
    const screenContainer = document.getElementById('stockzAuditMobilePreviewContainer');
    const placeholder = document.getElementById('stockzAuditPhoneOnlyPlaceholder');
    const screen = document.getElementById('stockzAuditMobilePreviewScreen');
    if (statusIndicator) {
        statusIndicator.style.background = '#ef4444';
        statusIndicator.style.boxShadow = '0 0 10px #ef4444';
    }
    if (qrContainer) qrContainer.style.display = 'flex';
    if (screenContainer) screenContainer.style.display = 'none';
    if (placeholder) placeholder.style.display = 'none';
    if (screen) screen.removeAttribute('src');
}

/** Schedules the next lifetime check: 10-minute renewal while waiting, 4-hour cap once claimed. */
function ccSchedulePairingTimer() {
    ccClearPairingTimer();
    const PE = window.PairingEngine;
    if (!ccPairing || !PE) return;
    const pairingId = ccPairing.id;
    const deadline = ccPairing.claimedAt !== null
        ? ccPairing.claimedAt + PE.CLAIMED_MAX_MS
        : ccPairing.createdAt + PE.UNCLAIMED_TTL_MS;
    ccPairingTimer = setTimeout(() => {
        ccPairingTimer = null;
        if (!ccPairing || ccPairing.id !== pairingId) return;
        const modal = document.getElementById('stockzAuditModal');
        if (modal && modal.style.display === 'none') {
            window.stopCcPairing();
            return;
        }
        if (PE.pairingState(ccPairing, Date.now()) === 'expired') {
            sysLog('[Realtime Scanner] Pairing expired. Creating a fresh one-time QR code.');
            window.startCcPairing().catch(() => {}); // never rejects; failures show in the modal
        } else {
            ccSchedulePairingTimer();
        }
    }, Math.max(0, deadline - Date.now()) + 50);
}

/** Builds the phone link for this pairing (id in the fragment only), honouring the IP override. */
function ccBuildPairingUrl(pairingId) {
    const savedIP = localStorage.getItem('neogleamz_pc_local_ip');
    let base;
    if (savedIP && (savedIP.startsWith('http://') || savedIP.startsWith('https://'))) {
        base = savedIP;
    } else {
        let host = window.location.host;
        if (savedIP) {
            const port = window.location.port ? `:${window.location.port}` : '';
            host = `${savedIP}${port}`;
        }
        base = `${window.location.protocol}//${host}`;
    }
    return window.PairingEngine.buildPairingUrl({ base: base, page: 'tools/remote-scanner.html', id: pairingId });
}

/** Draws (or redraws) the QR code for the current pairing locally. */
function ccRenderPairingQr() {
    const PE = window.PairingEngine;
    const img = document.getElementById('stockzAuditMobileQRCodeImg');
    if (!ccPairing || !PE) {
        if (img) img.removeAttribute('src');
        ccShowPairingError();
        return Promise.resolve(false);
    }
    const pairingId = ccPairing.id;
    let url;
    try {
        url = ccBuildPairingUrl(pairingId);
    } catch (err) {
        sysLog(`[Realtime Scanner] Pairing link could not be built: ${err.message}`, true);
        if (img) img.removeAttribute('src');
        ccSetPairingStatus(CC_LINK_ERROR_TEXT, '#ef4444');
        return Promise.resolve(false);
    }
    if (!ccPairingIsClaimed()) ccSetPairingStatus('Generating one-time QR code...');
    return PE.renderQrToImage(img, url, CC_QR_SIZE, (err) => {
        sysLog(`[Realtime Scanner] QR code could not be drawn: ${err.message}`, true);
    }).then((ok) => {
        if (!ccPairing || ccPairing.id !== pairingId) {
            // The pairing ended while drawing (Close, refused join): never leave its QR on screen.
            // A newer draw would have made ok false, so this only clears this pairing's own code.
            if (ok && img) img.removeAttribute('src');
            return false;
        }
        if (ok) {
            if (!ccPairingIsClaimed()) ccSetPairingStatus('Waiting for phone to scan...');
        } else {
            // No QR, no pairing: fail closed (the modal's Close button stays usable).
            window.stopCcPairing();
            ccShowPairingError();
        }
        return ok;
    });
}

/**
 * Opens the server-checked channel for one registered pairing and wires the handshake plus the
 * guarded phone handlers. Throws (opening nothing) when the pairing helper lacks the link API.
 */
function ccOpenPairingChannel(pairingId) {
    const PE = window.PairingEngine;
    if (!PE || typeof PE.linkTopic !== 'function' || typeof PE.linkChannelOptions !== 'function') {
        throw new Error('pairing helper is out of date');
    }
    const channel = supabaseClient.channel(PE.linkTopic('cc', pairingId), PE.linkChannelOptions());
    window.ccSyncChannel = channel;

    // Handshake: the phone's ping carries its device nonce; reply with PAIRING_ACK or PAIRING_REFUSED.
    channel.on('broadcast', { event: 'MOBILE_CONNECT' }, (envelope) => {
        if (!ccPairing || ccPairing.id !== pairingId) return;
        const payload = envelope ? envelope.payload : null;
        const nonce = payload && typeof payload === 'object' ? payload.deviceNonce : null;
        const result = PE.claimPairing(ccPairing, nonce, Date.now());
        if (!result.ok) {
            sysLog(`[Realtime Scanner] Pairing request refused (${result.reason}).`, true);
            if (PE.isValidDeviceNonce(nonce)) {
                channel.send({
                    type: 'broadcast',
                    event: PE.MESSAGES.PAIRING_REFUSED,
                    payload: { deviceNonce: nonce, reason: result.reason }
                }).catch(() => {});
            }
            return;
        }
        ccPairing = result.pairing;
        if (!result.reclaimed) {
            sysLog('[Realtime Scanner] Phone linked to this one-time pairing.');
            ccSchedulePairingTimer();
        }
        channel.send({
            type: 'broadcast',
            event: PE.MESSAGES.PAIRING_ACK,
            payload: { deviceNonce: nonce }
        }).catch(() => {});

        // Update UI states to connected
        ccSetPairingStatus('Phone Linked', '#10b981');
        const statusIndicator = document.getElementById('stockzAuditScannerStatusIndicator');
        const qrContainer = document.getElementById('stockzAuditMobileQRContainer');
        const screenContainer = document.getElementById('stockzAuditMobilePreviewContainer');
        const placeholder = document.getElementById('stockzAuditPhoneOnlyPlaceholder');

        if (statusIndicator) {
            statusIndicator.style.background = '#10b981';
            statusIndicator.style.boxShadow = '0 0 10px #10b981';
        }
        if (qrContainer) qrContainer.style.display = 'none';
        if (screenContainer) screenContainer.style.display = 'flex';
        if (placeholder) placeholder.style.display = (currentPreviewMode === 'phone') ? 'flex' : 'none';

        // Send the grouped item dropdown directory list to the phone cockpit
        const select = document.getElementById('stockzAuditItemSelect');
        const items = [];
        if (select) {
            for (let i = 0; i < select.options.length; i++) {
                const opt = select.options[i];
                if (opt.value) {
                    items.push({ value: opt.value, text: opt.text });
                }
            }
        }
        ccSendToPhone('ITEM_DIRECTORY', { items: items });

        // Push initial stock balances in case an item is already selected
        window.updateCcMngrStock();
    });

    // Listen for phone-side frame stream broadcasts (image data URLs only)
    channel.on('broadcast', { event: 'REMOTE_FRAME_STREAM' }, (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        const frame = envelope.payload.frame;
        if (typeof frame === 'string' && CC_FRAME_RE.test(frame)) {
            const screenNew = document.getElementById('stockzAuditMobilePreviewScreen');
            if (screenNew) screenNew.src = frame;
        }
    });

    // Listen for phone-side mode switcher updates
    channel.on('broadcast', { event: 'MOBILE_PREVIEW_MODE_CHANGED' }, (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        const payload = envelope.payload;
        if (payload.mode === 'phone' || payload.mode === 'pc' || payload.mode === 'both') {
            currentPreviewMode = payload.mode;

            const auditModal = document.getElementById('stockzAuditModal');
            if (auditModal && auditModal.style.display !== 'none') {
                const qrContainer = document.getElementById('stockzAuditMobileQRContainer');
                const streamContainer = document.getElementById('stockzAuditMobilePreviewContainer');
                const placeholder = document.getElementById('stockzAuditPhoneOnlyPlaceholder');

                if (qrContainer) qrContainer.style.display = 'none';
                if (streamContainer) streamContainer.style.display = 'flex';
                if (placeholder) placeholder.style.display = (payload.mode === 'phone') ? 'flex' : 'none';
            }
        }
    });

    // Listen for instantaneous phone barcode scan decodes
    channel.on('broadcast', { event: 'REMOTE_BARCODE_SCAN' }, (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        const barcode = envelope.payload.barcode;
        if (typeof barcode === 'string' && barcode) {
            sysLog(`[Realtime Scanner] Received remote scan lock: ${barcode}`);
            window.onScanSuccess(barcode);
        }
    });

    // Listen for phone discard trigger: closing the modal ends the pairing
    channel.on('broadcast', { event: 'MOBILE_DISCARD_AND_BACK' }, (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        sysLog(`[Realtime Scanner] Mobile shutter clicked Discard`);
        window.closeCycleCountManager();
    });

    // Listen for phone-side item dropdown selection changes
    channel.on('broadcast', { event: 'MOBILE_ITEM_SELECTED' }, (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        const value = envelope.payload.value;
        if (!ccIsKnownAuditItem(value, true)) {
            sysLog('[Realtime Scanner] Ignored a phone item selection that is not in the item list.', true);
            return;
        }
        window.selectStockzAuditItem(value);
    });

    // Listen for phone-side planning slider changes
    channel.on('broadcast', { event: 'MOBILE_PLANNING_UPDATE' }, (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        const payload = envelope.payload;
        const minSlider = document.getElementById('stockzAuditMinSlider');
        const leadSlider = document.getElementById('stockzAuditLeadSlider');
        if (ccApplyPhoneSliderValue(minSlider, payload.minTarget)) {
            const minPreview = document.getElementById('stockzAuditMinValPreview');
            if (minPreview) minPreview.textContent = minSlider.value;
        }
        if (ccApplyPhoneSliderValue(leadSlider, payload.leadTime)) {
            const leadPreview = document.getElementById('stockzAuditLeadValPreview');
            if (leadPreview) leadPreview.textContent = leadSlider.value + ' days';
        }
        if (typeof window.updateStockzAuditROPSimulator === 'function') {
            window.updateStockzAuditROPSimulator();
        }
        // Send the recalculated reorder number, velocity and alert back so the phone is not stale.
        if (window.currentAuditItemKey) {
            ccSendToPhone('PC_PLANNING_UPDATE', { itemKey: window.currentAuditItemKey, planning: ccBuildPlanningPayload() });
        }
    });

    // Listen for mobile cockpit counts saving (supporting both Next and Close)
    channel.on('broadcast', { event: 'MOBILE_SAVE_COUNT' }, async (envelope) => {
        if (!ccIsFromPairedPhone(pairingId, envelope)) return;
        const payload = envelope.payload;
        // Only a listed item and a quantity from 0 to the cap are used; notes are cut to the cap.
        const qty = PE.boundedAuditQuantity(payload.qty);
        if (qty === null) {
            sysLog('[Realtime Scanner] Ignored a phone count with a missing or out-of-range quantity.', true);
            showToast('Phone count ignored: the quantity must be a number from 0 to ' + PE.AUDIT_QTY_MAX.toLocaleString() + '.', 'error');
            return;
        }
        if (!ccIsKnownAuditItem(payload.value, false)) {
            sysLog('[Realtime Scanner] Ignored a phone count for an item that is not in the item list.', true);
            return;
        }
        const auditModal = document.getElementById('stockzAuditModal');
        if (!auditModal || auditModal.style.display !== 'flex') return;
        if (payload.value !== window.currentAuditItemKey) return;

        const countInput = document.getElementById('stockzAuditCountInput');
        const deltaInput = document.getElementById('stockzAuditDeltaInput');
        const reasonSelect = document.getElementById('stockzAuditReasonSelect');
        const notesInput = document.getElementById('stockzAuditNotesInput');

        const validReasons = ['Periodic Stock Audit', 'Damaged / Expired Goods', 'Prototype Consumed', 'Production Consumed', 'Supplier Shortage / Overage'];
        if (payload.reasonCode && !validReasons.includes(payload.reasonCode)) {
            showToast("Outdated mobile scanner version detected. Requesting mobile reload...", "error");
            await ccSendToPhone('PC_OUTDATED_MOBILE', {});
            return;
        }
        if (reasonSelect && payload.reasonCode) reasonSelect.value = payload.reasonCode;
        if (notesInput && typeof payload.notes === 'string') notesInput.value = PE.boundedAuditNotes(payload.notes);

        if (payload.auditMode === 'delta') {
            const expected = window.currentAuditItemExpectedStock || 0;
            const delta = qty - expected;
            if (deltaInput) deltaInput.value = delta;
            if (countInput) countInput.value = '';
            // Switch UI to delta mode
            const deltaBtn = document.getElementById('stockzAuditModeBtn_delta');
            if (deltaBtn) window.switchStockzAuditMode(deltaBtn);
        } else {
            if (countInput) countInput.value = qty;
            if (deltaInput) deltaInput.value = '';
            // Switch UI to reconciliation mode
            const reconBtn = document.getElementById('stockzAuditModeBtn_reconciliation');
            if (reconBtn) window.switchStockzAuditMode(reconBtn);
        }

        window.updateStockzAuditDeltaValuation();

        await window.submitStockzAudit();

        if (payload.close) {
            window.closeStockzAuditModal({ phoneSaved: true });
        }
    });

    // A join the server refuses (or that times out) before the first success ends the pairing
    // with the secure-link error; nothing falls back to an unchecked link. After the first
    // success the client rejoins by itself, so later reports are only logged.
    let joined = false;
    channel.subscribe((status) => {
        sysLog(`[Realtime Scanner] Channel subscription: ${status}`);
        if (status === 'SUBSCRIBED') {
            joined = true;
            return;
        }
        if (joined || (status !== 'CHANNEL_ERROR' && status !== 'TIMED_OUT')) return;
        if (!ccPairing || ccPairing.id !== pairingId) return;
        sysLog(`[Realtime Scanner] Secure link refused (${status}).`, true);
        window.stopCcPairing();
        const img = document.getElementById('stockzAuditMobileQRCodeImg');
        if (img) img.removeAttribute('src');
        ccShowPairingError(CC_SECURE_LINK_ERROR_TEXT);
    });
}

/**
 * Starts a fresh one-time pairing for the cycle-count modal (ending any previous one): registers
 * the link with the server, then opens its server-checked channel and draws its QR code.
 * Asynchronous; resolves true when the QR code is on its way, false (with a visible error, or
 * silently when a newer start or a Close replaced it) when it cannot start. Never rejects.
 */
window.startCcPairing = async function() {
    window.stopCcPairing();
    const seq = ++ccStartSeq;
    ccResetPhonePanel();
    ccShowPairingCode(null);
    ccSetPairingStatus('Generating one-time QR code...');
    const img = document.getElementById('stockzAuditMobileQRCodeImg');
    if (img) img.removeAttribute('src');

    // Ends this start with an error state, unless a newer start or a Close already replaced it.
    const failClosed = (text) => {
        if (seq !== ccStartSeq) return false;
        window.stopCcPairing();
        if (img) img.removeAttribute('src');
        ccShowPairingError(text);
        return false;
    };

    const PE = window.PairingEngine;
    let pairing;
    let topic;
    try {
        if (!PE) throw new Error('pairing engine not loaded');
        if (typeof supabaseClient === 'undefined' || !supabaseClient) throw new Error('Supabase client is not initialized yet');
        if (typeof PE.linkTopic !== 'function' || typeof PE.registerLink !== 'function') throw new Error('pairing helper is out of date');
        const pairingId = PE.generatePairingId(window.crypto);
        pairing = PE.createPairing(pairingId, Date.now());
        topic = PE.linkTopic('cc', pairingId);
    } catch (err) {
        sysLog(`[Realtime Scanner] Pairing could not start: ${err.message}`, true);
        return failClosed();
    }

    try {
        // The link is stored on the server before any channel opens or any QR code is drawn.
        ccLinkTopic = topic;
        const reg = await PE.registerLink(supabaseClient, topic);
        if (seq !== ccStartSeq) {
            // Closed or restarted while registering: remove this link again and open nothing.
            PE.revokeLink(supabaseClient, topic).catch(() => {});
            return false;
        }
        if (!reg || !reg.ok) {
            sysLog(`[Realtime Scanner] Secure link was not registered (${reg ? reg.reason : 'failed'}).`, true);
            ccLinkTopic = null;
            return failClosed(CC_SECURE_LINK_ERROR_TEXT);
        }
        ccPairing = pairing;
        ccOpenPairingChannel(pairing.id);
        // A join refused at once has already ended the pairing and shown the error.
        if (seq !== ccStartSeq) return false;

        sysLog(`[Realtime Scanner] New one-time pairing ${pairing.id}`);
        ccSchedulePairingTimer();
        ccShowPairingCode(pairing.id);
        ccRenderPairingQr();
        return true;
    } catch (err) {
        sysLog(`[Realtime Scanner] Secure link could not start: ${err.message}`, true);
        return failClosed(CC_SECURE_LINK_ERROR_TEXT);
    }
};

/** True while a pairing is active or its link is still being registered. */
function ccPairingActiveOrStarting() {
    return !!(ccPairing || ccLinkTopic);
}

/**
 * Ends the current pairing: cancels a start still registering, clears the timer, tells a linked
 * phone the session is over (closeEvent, default PC_DISCARD_AND_BACK), removes the channel and
 * then removes the link from the server.
 */
window.stopCcPairing = function(closeEvent) {
    ccStartSeq++;
    ccClearPairingTimer();
    const channel = window.ccSyncChannel;
    const pairing = ccPairing;
    const topic = ccLinkTopic;
    window.ccSyncChannel = null;
    ccPairing = null;
    ccLinkTopic = null;
    // Fire and forget: the helper never throws and reports failure in its result only.
    const revoke = () => {
        const PE = window.PairingEngine;
        if (!topic || !PE || typeof PE.revokeLink !== 'function') return;
        if (typeof supabaseClient === 'undefined' || !supabaseClient) return;
        PE.revokeLink(supabaseClient, topic).catch(() => {});
    };
    if (!channel) {
        revoke();
        return;
    }
    const removeIt = () => {
        try {
            if (typeof supabaseClient !== 'undefined' && supabaseClient) supabaseClient.removeChannel(channel);
        } catch (err) { console.warn(err); }
        revoke();
    };
    if (pairing && pairing.claimedAt !== null) {
        let sent;
        try {
            sent = channel.send({
                type: 'broadcast',
                event: closeEvent || 'PC_DISCARD_AND_BACK',
                payload: { timestamp: Date.now(), deviceNonce: pairing.deviceNonce }
            });
        } catch (err) { console.warn(err); }
        Promise.resolve(sent).catch(() => {}).then(removeIt);
    } else {
        removeIt();
    }
};

window.stopCycleCount = async function(closeEvent) {
    window.stopCcPairing(closeEvent);
};

window._lastScannedBarcode = null;
window._lastScannedTime = 0;

window.onScanSuccess = function(decodedText) {
    let now = Date.now();
    if (window._lastScannedBarcode === decodedText && (now - window._lastScannedTime) < 3000) {
        return;
    }
    window._lastScannedBarcode = decodedText;
    window._lastScannedTime = now;
    let beep = document.getElementById('scanner-beep');
    if (beep) {
        beep.currentTime = 0;
        beep.play().catch((err)=>{ sysLog("Scanner beep audio playback blocked/failed: " + err); });
    }

    let actualKey;
    let pName = decodedText.replace('RECIPE:::', '');
    
    // Validate barcode exists in system
    if(productsDB[pName]) {
        actualKey = `RECIPE:::${pName}`;
    } else if(catalogCache[decodedText] || (typeof isSubassemblyDB !== 'undefined' && isSubassemblyDB[pName])) {
        actualKey = decodedText;
    } else {
        // Attempt reverse lookup for 9-digit physical barcodes
        if (typeof window.getItemBarcodeValue === 'function') {
            if (typeof productsDB !== 'undefined') {
                for (let k in productsDB) {
                    if (window.getItemBarcodeValue(k) === decodedText) {
                        actualKey = `RECIPE:::${k}`;
                        break;
                    }
                }
            }
            if (!actualKey && typeof catalogCache !== 'undefined') {
                for (let k in catalogCache) {
                    let checkName = k.replace('RECIPE:::', '');
                    if (window.getItemBarcodeValue(checkName) === decodedText) {
                        actualKey = k;
                        break;
                    }
                }
            }
        }
        
        if (!actualKey) {
            sysLog(`Barcode Error: Not recognized - ${decodedText}`, true);
            alert("Barcode not recognized in system: " + decodedText);
            return;
        }
    }
    
    // Select the item in the unified Stockz Audit dropdown
    let selectEl = document.getElementById('stockzAuditItemSelect');
    if (selectEl) {
        selectEl.value = actualKey;
        
        if (selectEl.value !== actualKey) {
            let n = pName;
            if (catalogCache[actualKey]) n = catalogCache[actualKey].neoName || catalogCache[actualKey].itemName;
            sysLog(`Scanner parsed valid key ${actualKey} but it was not in select list natively. Forcing injection.`);
            let opt = document.createElement("option");
            opt.value = actualKey;
            opt.text = n;
            selectEl.appendChild(opt);
            selectEl.value = actualKey;
        }
    }
    
    // Update the console views
    window.selectStockzAuditItem(actualKey);
    
    // Focus the appropriate input field based on current mode
    setTimeout(() => {
        let input = document.getElementById('stockzAuditCountInput');
        if (input && window.currentAuditMode === 'reconciliation') {
            input.focus();
            input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
            let deltaInput = document.getElementById('stockzAuditDeltaInput');
            if (deltaInput) {
                deltaInput.focus();
                deltaInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }, 100);
};

window.resumeCycleCount = function() {
    // compatibility stub
};

// ========================================================
// CYCLE COUNT MANAGER MODAL LOGIC
// ========================================================


window.populateStockzAuditDropdown = function() {
    let select = document.getElementById('stockzAuditItemSelect');
    if (!select) return;
    
    let baseSelectHtml = '<option value="">-- Choose Item --</option>';
    
    let safeProductsDB = (typeof productsDB !== 'undefined') ? productsDB : (window.productsDB || {});
    let safeIsSubassemblyDB = (typeof isSubassemblyDB !== 'undefined') ? isSubassemblyDB : (window.isSubassemblyDB || {});
    let safeCatalogCache = (typeof catalogCache !== 'undefined') ? catalogCache : (window.catalogCache || {});

    let allProds = Object.keys(safeProductsDB).sort();
    let printProds = allProds.filter(p => safeProductsDB[p] && safeProductsDB[p].is_3d_print);
    let labelProds = allProds.filter(p => safeProductsDB[p] && safeProductsDB[p].is_label);
    
    let retailProds = allProds.filter(p => !safeIsSubassemblyDB[p] && !printProds.includes(p) && !labelProds.includes(p));
    let subProds = allProds.filter(p => safeIsSubassemblyDB[p] && !printProds.includes(p) && !labelProds.includes(p));
    let realPrintProds = printProds.filter(p => !labelProds.includes(p));
    
    let optGroups = {
        retail: '<div class="stockz-audit-dropdown-header" style="padding:6px 10px; font-weight:bold; background:var(--bg-body); font-size:11px; color:#FF8C00;">📦 RETAIL PRODUCTS</div>',
        sub: '<div class="stockz-audit-dropdown-header" style="padding:6px 10px; font-weight:bold; background:var(--bg-body); font-size:11px; color:#FF8C00;">⚙️ SUB-ASSEMBLIES</div>',
        print: '<div class="stockz-audit-dropdown-header" style="padding:6px 10px; font-weight:bold; background:var(--bg-body); font-size:11px; color:#FF8C00;">🖨️ 3D PRINTS</div>',
        label: '<div class="stockz-audit-dropdown-header" style="padding:6px 10px; font-weight:bold; background:var(--bg-body); font-size:11px; color:#FF8C00;">🏷️ CUSTOM LABELZ</div>',
        raw: '<div class="stockz-audit-dropdown-header" style="padding:6px 10px; font-weight:bold; background:var(--bg-body); font-size:11px; color:#FF8C00;">🔩 RAW MATERIALS</div>'
    };

    let nativeGroups = {
        retail: '<optgroup label="📦 RETAIL PRODUCTS">',
        sub: '<optgroup label="⚙️ SUB-ASSEMBLIES">',
        print: '<optgroup label="🖨️ 3D PRINTS">',
        label: '<optgroup label="🏷️ CUSTOM LABELZ">',
        raw: '<optgroup label="🔩 RAW MATERIALS">'
    };
    
    let mkItem = (val, txt) => {
        let safeVal = String(val).replace(/'/g, "\\'").replace(/"/g, '&quot;');
        let safeTxt = String(txt).replace(/'/g, "\\'").replace(/"/g, '&quot;');
        return `<div class="stockz-audit-dropdown-item" style="padding:8px 10px; cursor:pointer; font-size:13px; border-bottom:1px solid var(--border-color); color:var(--text-main);" data-click="click_selectStockzAuditItem" data-val="${safeVal}" data-txt="${safeTxt}">${txt}</div>`;
    };

    let mkOpt = (val, txt) => {
        let safeVal = String(val).replace(/'/g, "\\'").replace(/"/g, '&quot;');
        return `<option value="${safeVal}">${txt}</option>`;
    };
    
    retailProds.forEach(k => { optGroups.retail += mkItem(`RECIPE:::${k}`, `📦 ${k}`); nativeGroups.retail += mkOpt(`RECIPE:::${k}`, `📦 ${k}`); });
    subProds.forEach(k => { optGroups.sub += mkItem(`RECIPE:::${k}`, `⚙️ ${k}`); nativeGroups.sub += mkOpt(`RECIPE:::${k}`, `⚙️ ${k}`); });
    realPrintProds.forEach(k => { optGroups.print += mkItem(`RECIPE:::${k}`, `🖨️ ${k}`); nativeGroups.print += mkOpt(`RECIPE:::${k}`, `🖨️ ${k}`); });
    labelProds.forEach(k => { optGroups.label += mkItem(`RECIPE:::${k}`, `🏷️ ${k}`); nativeGroups.label += mkOpt(`RECIPE:::${k}`, `🏷️ ${k}`); });
    
    let rawArr = Object.entries(safeCatalogCache).sort((a,b) => {
        let na = a[1].neoName || a[1].itemName || '';
        let nb = b[1].neoName || b[1].itemName || '';
        return na.localeCompare(nb);
    });
    rawArr.forEach(([itemKey, r]) => {
        let n = r.neoName || r.itemName;
        optGroups.raw += mkItem(itemKey, `🔩 ${n}`);
        nativeGroups.raw += mkOpt(itemKey, `🔩 ${n}`);
    });

    if (retailProds.length > 0) nativeGroups.retail += '</optgroup>';
    if (subProds.length > 0) nativeGroups.sub += '</optgroup>';
    if (realPrintProds.length > 0) nativeGroups.print += '</optgroup>';
    if (labelProds.length > 0) nativeGroups.label += '</optgroup>';
    if (rawArr.length > 0) nativeGroups.raw += '</optgroup>';
    
    let finalHtml = '';
    let finalNativeHtml = baseSelectHtml;

    if (retailProds.length > 0) { finalHtml += optGroups.retail; finalNativeHtml += nativeGroups.retail; }
    if (subProds.length > 0) { finalHtml += optGroups.sub; finalNativeHtml += nativeGroups.sub; }
    if (realPrintProds.length > 0) { finalHtml += optGroups.print; finalNativeHtml += nativeGroups.print; }
    if (labelProds.length > 0) { finalHtml += optGroups.label; finalNativeHtml += nativeGroups.label; }
    if (rawArr.length > 0) { finalHtml += optGroups.raw; finalNativeHtml += nativeGroups.raw; }
    
    const dropdownEl = document.getElementById('stockzAuditDropdown');
    if (dropdownEl) dropdownEl.innerHTML = window.safeHTML(finalHtml);
    select.innerHTML = window.safeHTML(finalNativeHtml);
    window.cachedStockzAuditOptions = finalHtml;
};

window.filterStockzAuditItems = function() {
    let term = document.getElementById('stockzAuditSearch').value.toLowerCase().trim();
    let dropdown = document.getElementById('stockzAuditDropdown');
    if (!dropdown) return;
    
    if (!window.cachedStockzAuditOptions) return;
    
    if (term === '') {
        dropdown.innerHTML = window.safeHTML(window.cachedStockzAuditOptions);
        dropdown.style.display = 'none';
        return;
    }
    
    dropdown.innerHTML = window.safeHTML(window.cachedStockzAuditOptions);
    
    let items = dropdown.querySelectorAll('.stockz-audit-dropdown-item');
    items.forEach(o => {
        if (!o.innerText.toLowerCase().includes(term)) {
            o.remove();
        }
    });
    
    if (dropdown.querySelectorAll('.stockz-audit-dropdown-item').length > 0) {
        dropdown.style.display = 'block';
    } else {
        dropdown.innerHTML = window.safeHTML(
            '<div style="padding:10px; color:var(--text-muted); text-align:center;">No items found.</div>');
        dropdown.style.display = 'block';
    }
};

window.selectStockzAuditItem = function(itemKey) {
    let safeProductsDB = (typeof productsDB !== 'undefined') ? productsDB : (window.productsDB || {});
    let safeInventoryDB = (typeof inventoryDB !== 'undefined') ? inventoryDB : (window.inventoryDB || {});
    let safeCatalogCache = (typeof catalogCache !== 'undefined') ? catalogCache : (window.catalogCache || {});

    const renderEmptyGrid = () => {
        const grid = document.getElementById('stockzAuditBalancesGrid');
        if (!grid) return;
        grid.style.gridTemplateColumns = 'repeat(6, 1fr)';
        grid.innerHTML = window.safeHTML(`
            <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                <div style="font-size:9px; text-transform:uppercase; color:var(--text-muted); font-weight:800; letter-spacing:0.5px;">Purchased</div>
                <div id="stockzAuditVal_purchased" style="font-size:16px; font-weight:900; color:var(--text-heading); margin-top:5px;">—</div>
            </div>
            <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                <div style="font-size:9px; text-transform:uppercase; color:#8b5cf6; font-weight:800; letter-spacing:0.5px;">Proto Consumed</div>
                <div id="stockzAuditVal_proto_cons" style="font-size:16px; font-weight:900; color:#8b5cf6; margin-top:5px;">—</div>
            </div>
            <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                <div style="font-size:9px; text-transform:uppercase; color:#3b82f6; font-weight:800; letter-spacing:0.5px;">Prod Consumed</div>
                <div id="stockzAuditVal_prod_cons" style="font-size:16px; font-weight:900; color:#3b82f6; margin-top:5px;">—</div>
            </div>
            <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                <div style="font-size:9px; text-transform:uppercase; color:#ef4444; font-weight:800; letter-spacing:0.5px;">Total Consumed</div>
                <div id="stockzAuditVal_consumed" style="font-size:16px; font-weight:900; color:#ef4444; margin-top:5px;">—</div>
            </div>
            <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                <div style="font-size:9px; text-transform:uppercase; color:#b91c1c; font-weight:800; letter-spacing:0.5px;">Scrapped</div>
                <div id="stockzAuditVal_scrapped" style="font-size:16px; font-weight:900; color:#b91c1c; margin-top:5px;">—</div>
            </div>
            <div style="background:rgba(245,158,11,0.05); border:2px solid #f59e0b; padding:10px 10px; border-radius:8px; text-align:center; box-shadow:0 0 10px rgba(245,158,11,0.1);">
                <div style="font-size:9px; text-transform:uppercase; color:#f59e0b; font-weight:900; letter-spacing:0.5px;">Expected Stock</div>
                <div id="stockzAuditVal_stock" style="font-size:18px; font-weight:900; color:#f59e0b; margin-top:5px;">—</div>
            </div>
        `);
    };

    if (!itemKey) {
        window.currentAuditItemKey = null;
        window.currentAuditItemExpectedStock = 0;
        window.currentAuditItemAvgCost = 0;
        
        document.getElementById('stockzAuditItemSelect').value = '';
        document.getElementById('stockzAuditSearch').value = '';
        document.getElementById('stockzAuditDropdown').style.display = 'none';
        
        renderEmptyGrid();
        
        const countInput = document.getElementById('stockzAuditCountInput');
        const deltaInput = document.getElementById('stockzAuditDeltaInput');
        const notesInput = document.getElementById('stockzAuditNotesInput');
        if (countInput) countInput.value = '';
        if (deltaInput) deltaInput.value = '';
        if (notesInput) notesInput.value = '';
        
        document.getElementById('stockzAuditMinSlider').value = 0;
        document.getElementById('stockzAuditLeadSlider').value = 5;
        
        window.updateStockzAuditDeltaValuation();
        window.updateStockzAuditROPSimulator();
        
        document.getElementById('stockzAuditScannerItemName').innerText = 'Scan Any Item';
        document.getElementById('stockzAuditScannerExpected').innerText = 'No active item selected';

        return;
    }
    
    window.currentAuditItemKey = itemKey;
    
    const select = document.getElementById('stockzAuditItemSelect');
    if (select) {
        select.value = itemKey;
        const opt = select.options[select.selectedIndex];
        if (opt) {
            document.getElementById('stockzAuditSearch').value = opt.text;
        }
    }
    document.getElementById('stockzAuditDropdown').style.display = 'none';
    
    let label = itemKey;
    if (itemKey.startsWith('RECIPE:::')) {
        let p = itemKey.replace('RECIPE:::', '');
        if (safeProductsDB[p]) {
            label = `${p} (${safeProductsDB[p].description || 'Finished Goods'})`;
        }
    } else {
        if (safeCatalogCache[itemKey]) {
            label = `${itemKey} (${safeCatalogCache[itemKey].neoName || safeCatalogCache[itemKey].itemName})`;
        }
    }
    
    document.getElementById('stockzAuditScannerItemName').innerText = label;
    
    const countInput = document.getElementById('stockzAuditCountInput');
    const deltaInput = document.getElementById('stockzAuditDeltaInput');
    const notesInput = document.getElementById('stockzAuditNotesInput');
    const reasonSelect = document.getElementById('stockzAuditReasonSelect');
    
    if (countInput) countInput.value = '';
    if (deltaInput) deltaInput.value = '';
    if (notesInput) notesInput.value = '';
    if (reasonSelect) reasonSelect.selectedIndex = 0;
    
    let i = safeInventoryDB[itemKey] || {consumed_qty:0, manual_adjustment:0, min_stock:0, scrap_qty:0, prototype_consumed_qty:0, assembly_consumed_qty:0, production_consumed_qty:0, prototype_produced_qty:0, rop_lead_time_days:5, produced_qty:0, sold_qty:0};
    
    let expectedStock;
    let purchasedOrProduced;
    let consumed;
    let scrapped = parseFloat(i.scrap_qty) || 0;
    let avgCost;
    
    if (itemKey.startsWith('RECIPE:::')) {
        let p = itemKey.replace('RECIPE:::', '');
        let b = parseFloat(i.produced_qty) || 0;
        let pb = parseFloat(i.prototype_produced_qty) || 0;
        let sold = parseFloat(i.sold_qty) || 0;
        let c_prod = parseFloat(i.production_consumed_qty) || 0;
        let c_proto = parseFloat(i.prototype_consumed_qty) || 0;
        let scrap = parseFloat(i.scrap_qty) || 0;
        let adj = parseFloat(i.manual_adjustment) || 0;
        expectedStock = b - sold - c_prod - scrap + adj - Math.max(0, c_proto - pb);
        purchasedOrProduced = b;
        consumed = sold + c_prod;
        let breakdown = calculateProductBreakdown(p);
        avgCost = breakdown.total || 0;
    } else {
        let c = safeCatalogCache[itemKey] || {totalQty:0, avgUnitCost:0};
        expectedStock = parseFloat(c.totalQty || 0) - parseFloat(i.consumed_qty || 0) - parseFloat(i.scrap_qty || 0) + parseFloat(i.manual_adjustment || 0);
        purchasedOrProduced = parseFloat(c.totalQty || 0);
        consumed = parseFloat(i.consumed_qty || 0);
        avgCost = parseFloat(c.avgUnitCost) || 0;
    }
    
    window.currentAuditItemExpectedStock = expectedStock;
    window.currentAuditItemAvgCost = avgCost;
    
    const grid = document.getElementById('stockzAuditBalancesGrid');
    if (grid) {
        if (itemKey.startsWith('RECIPE:::')) {
            let b = parseFloat(i.produced_qty) || 0;
            let pb = parseFloat(i.prototype_produced_qty) || 0;
            let sold = parseFloat(i.sold_qty) || 0;
            let c_prod = parseFloat(i.production_consumed_qty) || 0;
            let c_proto = parseFloat(i.prototype_consumed_qty) || 0;
            let scrap = parseFloat(i.scrap_qty) || 0;
            
            grid.style.gridTemplateColumns = 'repeat(6, 1fr)';
            grid.innerHTML = window.safeHTML(`
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#3b82f6; font-weight:800; letter-spacing:0.5px;">Prod Produced</div>
                    <div id="stockzAuditVal_purchased" style="font-size:16px; font-weight:900; color:#3b82f6; margin-top:5px;">${b.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#8b5cf6; font-weight:800; letter-spacing:0.5px;">Proto Produced</div>
                    <div id="stockzAuditVal_proto_prod" style="font-size:16px; font-weight:900; color:#8b5cf6; margin-top:5px;">${pb.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#ef4444; font-weight:800; letter-spacing:0.5px;">Prod Consumed</div>
                    <div id="stockzAuditVal_consumed" style="font-size:16px; font-weight:900; color:#ef4444; margin-top:5px;">${(sold + c_prod).toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#8b5cf6; font-weight:800; letter-spacing:0.5px;">Proto Consumed</div>
                    <div id="stockzAuditVal_proto_cons" style="font-size:16px; font-weight:900; color:#8b5cf6; margin-top:5px;">${c_proto.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#b91c1c; font-weight:800; letter-spacing:0.5px;">Scrapped</div>
                    <div id="stockzAuditVal_scrapped" style="font-size:16px; font-weight:900; color:#b91c1c; margin-top:5px;">${scrap.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:rgba(245,158,11,0.05); border:2px solid #f59e0b; padding:10px 10px; border-radius:8px; text-align:center; box-shadow:0 0 10px rgba(245,158,11,0.1);">
                    <div style="font-size:9px; text-transform:uppercase; color:#f59e0b; font-weight:900; letter-spacing:0.5px;">Expected Stock</div>
                    <div id="stockzAuditVal_stock" style="font-size:18px; font-weight:900; color:#f59e0b; margin-top:5px;">${expectedStock.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
            `);
        } else {
            let c_proto = parseFloat(i.prototype_consumed_qty) || 0;
            let c_prod = parseFloat(i.production_consumed_qty) || 0;
            grid.style.gridTemplateColumns = 'repeat(6, 1fr)';
            grid.innerHTML = window.safeHTML(`
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:var(--text-muted); font-weight:800; letter-spacing:0.5px;">Purchased</div>
                    <div id="stockzAuditVal_purchased" style="font-size:16px; font-weight:900; color:var(--text-heading); margin-top:5px;">${purchasedOrProduced.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#8b5cf6; font-weight:800; letter-spacing:0.5px;">Proto Consumed</div>
                    <div id="stockzAuditVal_proto_cons" style="font-size:16px; font-weight:900; color:#8b5cf6; margin-top:5px;">${c_proto.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#3b82f6; font-weight:800; letter-spacing:0.5px;">Prod Consumed</div>
                    <div id="stockzAuditVal_prod_cons" style="font-size:16px; font-weight:900; color:#3b82f6; margin-top:5px;">${c_prod.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#ef4444; font-weight:800; letter-spacing:0.5px;">Total Consumed</div>
                    <div id="stockzAuditVal_consumed" style="font-size:16px; font-weight:900; color:#ef4444; margin-top:5px;">${consumed.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:var(--bg-panel); border:1px solid var(--border-color); padding:10px 10px; border-radius:8px; text-align:center;">
                    <div style="font-size:9px; text-transform:uppercase; color:#b91c1c; font-weight:800; letter-spacing:0.5px;">Scrapped</div>
                    <div id="stockzAuditVal_scrapped" style="font-size:16px; font-weight:900; color:#b91c1c; margin-top:5px;">${scrapped.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
                <div style="background:rgba(245,158,11,0.05); border:2px solid #f59e0b; padding:10px 10px; border-radius:8px; text-align:center; box-shadow:0 0 10px rgba(245,158,11,0.1);">
                    <div style="font-size:9px; text-transform:uppercase; color:#f59e0b; font-weight:900; letter-spacing:0.5px;">Expected Stock</div>
                    <div id="stockzAuditVal_stock" style="font-size:18px; font-weight:900; color:#f59e0b; margin-top:5px;">${expectedStock.toFixed(2).replace(/\.?0+$/,'')}</div>
                </div>
            `);
        }
    }
    
    document.getElementById('stockzAuditScannerExpected').innerText = `Expected: ${expectedStock.toFixed(2).replace(/\.?0+$/,'')} units`;
    
    window.updateStockzAuditDeltaValuation();
    
    let minStock = parseFloat(i.min_stock) || 0;
    document.getElementById('stockzAuditMinSlider').value = minStock;
    
    let leadTime = parseFloat(i.rop_lead_time_days) || (typeof SUPPLIER_LEAD_TIME_DAYS !== 'undefined' ? SUPPLIER_LEAD_TIME_DAYS : 5);
    document.getElementById('stockzAuditLeadSlider').value = leadTime;
    
    window.updateStockzAuditROPSimulator();
    
    // Keep a linked phone in step with the selected item (sent only to a claimed pairing).
    if (ccPairingIsClaimed()) {
        let payloadToSend = {
            itemKey: itemKey,
            netStock: expectedStock,
            scrapped: scrapped,
            cost: avgCost || 0,
            planning: ccBuildPlanningPayload()
        };

        if (itemKey.startsWith('RECIPE:::')) {
            let b = parseFloat(i.produced_qty) || 0;
            let pb = parseFloat(i.prototype_produced_qty) || 0;
            let sold = parseFloat(i.sold_qty) || 0;
            let c_prod = parseFloat(i.production_consumed_qty) || 0;
            let c_proto = parseFloat(i.prototype_consumed_qty) || 0;
            payloadToSend.purchased = b.toFixed(2).replace(/\.?0+$/,'');
            payloadToSend.proto = pb.toFixed(2).replace(/\.?0+$/,'');
            payloadToSend.prod = c_prod.toFixed(2).replace(/\.?0+$/,'');
            payloadToSend.cons = (sold + c_prod).toFixed(2).replace(/\.?0+$/,'');
            // The phone builds its six tiles from these numbers (same order as the recipe grid above).
            payloadToSend.tiles = [b, pb, sold + c_prod, c_proto, scrapped, expectedStock].map(ccTileNumber);
        } else {
            let c = safeCatalogCache[itemKey] || {totalQty:0};
            let c_proto = parseFloat(i.prototype_consumed_qty) || 0;
            let c_prod = parseFloat(i.production_consumed_qty) || 0;
            payloadToSend.purchased = (parseFloat(c.totalQty) || 0).toFixed(2).replace(/\.?0+$/,'');
            payloadToSend.proto = c_proto.toFixed(2).replace(/\.?0+$/,'');
            payloadToSend.prod = c_prod.toFixed(2).replace(/\.?0+$/,'');
            payloadToSend.cons = (parseFloat(i.consumed_qty) || 0).toFixed(2).replace(/\.?0+$/,'');
            // The phone builds its six tiles from these numbers (same order as the raw-item grid above).
            payloadToSend.tiles = [parseFloat(c.totalQty) || 0, c_proto, c_prod, parseFloat(i.consumed_qty) || 0, scrapped, expectedStock].map(ccTileNumber);
        }

        ccSendToPhone('PC_STOCK_UPDATE', payloadToSend);
    }
};

window.toggleStockzAuditScanner = async function() {
    const card = document.getElementById('stockzAuditScannerCard');
    if (!card) return;
    
    if (card.style.display === 'none') {
        card.style.display = 'flex';
        await window.switchStockzAuditCameraRoute(document.getElementById('stockzAuditCameraRoute_pc'));
    } else {
        card.style.display = 'none';
        await window.stopStockzAuditWebcam();
    }
};

window.updateLocalIPQRCode_audit = function() {
    const input = document.getElementById('pcLocalIPInput_audit');
    if (!input) return;
    const ip = input.value.trim();
    if (!ip) return alert("Please enter a valid IP address or host URL.");
    
    let savedIP = ip;
    if (ip.startsWith('http://') || ip.startsWith('https://')) {
        localStorage.setItem('neogleamz_pc_local_ip', ip);
    } else {
        const cleanIp = ip.replace(/^https?:\/\//i, '').split(':')[0].split('/')[0];
        localStorage.setItem('neogleamz_pc_local_ip', cleanIp);
        savedIP = cleanIp;
    }
    
    // Redraw the QR for the same pairing (no new id); start one if none is active. A start still
    // registering draws its QR later and picks up the new host then.
    if (ccPairing) {
        ccRenderPairingQr();
    } else if (!ccPairingActiveOrStarting()) {
        window.startCcPairing().catch(() => {}); // never rejects; failures show in the modal
    }
    alert("QR code updated with host override: " + savedIP);
};

window.updateCcMngrStock = function() {
    if (window.currentAuditItemKey) {
        window.selectStockzAuditItem(window.currentAuditItemKey);
    }
};

window.openCycleCountManager = function() {
    window.openStockzAuditModal('', 'audit');
};

window.closeCycleCountManager = function() {
    window.closeStockzAuditModal();
};

window.resumeCycleCount = function() {
    // compatibility stub
};

// ====== STOCKZ AUDIT & PLANNING CONSOLE MODAL LOGIC ======
window.currentAuditItemKey = null;
window.currentAuditItemExpectedStock = 0;
window.currentAuditItemAvgCost = 0;
window.currentAuditMode = 'reconciliation';
window.currentCameraRoute = 'pc';
window.stockzAuditWebcamScanner = null;

window.switchStockzAuditMode = function(btn) {
    const mode = btn.getAttribute('data-mode');
    if (!mode) return;
    
    window.currentAuditMode = mode;
    
    const reconPanel = document.getElementById('stockzAuditPanel_reconciliation');
    const deltaPanel = document.getElementById('stockzAuditPanel_delta');
    
    if (mode === 'reconciliation') {
        if (reconPanel) reconPanel.style.display = 'flex';
        if (deltaPanel) deltaPanel.style.display = 'none';
    } else {
        if (reconPanel) reconPanel.style.display = 'none';
        if (deltaPanel) deltaPanel.style.display = 'flex';
    }
    
    const reconBtn = document.getElementById('stockzAuditModeBtn_reconciliation');
    const deltaBtn = document.getElementById('stockzAuditModeBtn_delta');
    
    if (reconBtn && deltaBtn) {
        if (mode === 'reconciliation') {
            reconBtn.classList.add('active');
            reconBtn.style.background = 'rgba(14, 165, 233, 0.15)';
            reconBtn.style.border = '1px solid #0ea5e9';
            reconBtn.style.color = '#0ea5e9';
            reconBtn.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.3)';
            reconBtn.style.fontWeight = '900';
            
            deltaBtn.classList.remove('active');
            deltaBtn.style.background = 'transparent';
            deltaBtn.style.border = '1px solid transparent';
            deltaBtn.style.color = 'rgba(255, 255, 255, 0.4)';
            deltaBtn.style.boxShadow = 'none';
            deltaBtn.style.fontWeight = '800';
        } else {
            deltaBtn.classList.add('active');
            deltaBtn.style.background = 'rgba(14, 165, 233, 0.15)';
            deltaBtn.style.border = '1px solid #0ea5e9';
            deltaBtn.style.color = '#0ea5e9';
            deltaBtn.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.3)';
            deltaBtn.style.fontWeight = '900';
            
            reconBtn.classList.remove('active');
            reconBtn.style.background = 'transparent';
            reconBtn.style.border = '1px solid transparent';
            reconBtn.style.color = 'rgba(255, 255, 255, 0.4)';
            reconBtn.style.boxShadow = 'none';
            reconBtn.style.fontWeight = '800';
        }
    }
    
    const countInput = document.getElementById('stockzAuditCountInput');
    const deltaInput = document.getElementById('stockzAuditDeltaInput');
    if (countInput) countInput.value = '';
    if (deltaInput) deltaInput.value = '';
    
    window.updateStockzAuditDeltaValuation();
};

window.decrementStockzAuditDelta = function() {
    const input = document.getElementById('stockzAuditDeltaInput');
    if (!input) return;
    let val = parseFloat(input.value) || 0;
    val = Math.round((val - 1) * 100) / 100;
    input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

window.incrementStockzAuditDelta = function() {
    const input = document.getElementById('stockzAuditDeltaInput');
    if (!input) return;
    let val = parseFloat(input.value) || 0;
    val = Math.round((val + 1) * 100) / 100;
    input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

window.decrementStockzAuditCount = function() {
    const input = document.getElementById('stockzAuditCountInput');
    if (!input) return;
    let val = parseFloat(input.value) || 0;
    val = Math.max(0, Math.round((val - 1) * 100) / 100);
    input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

window.incrementStockzAuditCount = function() {
    const input = document.getElementById('stockzAuditCountInput');
    if (!input) return;
    let val = parseFloat(input.value) || 0;
    val = Math.round((val + 1) * 100) / 100;
    input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

window.switchStockzAuditCameraRoute = async function(btn) {
    const route = btn.getAttribute('data-route');
    if (!route) return;
    
    window.currentCameraRoute = route;
    
    const pcPanel = document.getElementById('stockzAuditCameraPanel_pc');
    const phonePanel = document.getElementById('stockzAuditCameraPanel_phone');
    
    if (route === 'pc') {
        if (pcPanel) pcPanel.style.display = 'flex';
        if (phonePanel) phonePanel.style.display = 'none';
        await window.startStockzAuditWebcam();
    } else {
        if (pcPanel) pcPanel.style.display = 'none';
        if (phonePanel) phonePanel.style.display = 'flex';
        
        // Reset mobile preview state so QR is always visible initially
        const qrContainer = document.getElementById('stockzAuditMobileQRContainer');
        const streamContainer = document.getElementById('stockzAuditMobilePreviewContainer');
        const placeholder = document.getElementById('stockzAuditPhoneOnlyPlaceholder');
        
        if (qrContainer) qrContainer.style.display = 'flex';
        if (streamContainer) streamContainer.style.display = 'none';
        if (placeholder) placeholder.style.display = 'none';
        
        await window.stopStockzAuditWebcam();
    }
    
    const pcBtn = document.getElementById('stockzAuditCameraRoute_pc');
    const phoneBtn = document.getElementById('stockzAuditCameraRoute_phone');
    
    if (pcBtn && phoneBtn) {
        if (route === 'pc') {
            pcBtn.classList.add('active');
            pcBtn.style.background = 'rgba(14, 165, 233, 0.15)';
            pcBtn.style.border = '1px solid #0ea5e9';
            pcBtn.style.color = '#0ea5e9';
            pcBtn.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.3)';
            pcBtn.style.fontWeight = '900';
            
            phoneBtn.classList.remove('active');
            phoneBtn.style.background = 'transparent';
            phoneBtn.style.border = '1px solid transparent';
            phoneBtn.style.color = 'rgba(255, 255, 255, 0.4)';
            phoneBtn.style.boxShadow = 'none';
            phoneBtn.style.fontWeight = '800';
        } else {
            phoneBtn.classList.add('active');
            phoneBtn.style.background = 'rgba(14, 165, 233, 0.15)';
            phoneBtn.style.border = '1px solid #0ea5e9';
            phoneBtn.style.color = '#0ea5e9';
            phoneBtn.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.3)';
            phoneBtn.style.fontWeight = '900';
            
            pcBtn.classList.remove('active');
            pcBtn.style.background = 'transparent';
            pcBtn.style.border = '1px solid transparent';
            pcBtn.style.color = 'rgba(255, 255, 255, 0.4)';
            pcBtn.style.boxShadow = 'none';
            pcBtn.style.fontWeight = '800';
        }
    }
};

window.startStockzAuditWebcam = async function() {
    if (window.stockzAuditWebcamScanner) return;
    
    const startBtn = document.getElementById('stockzAuditStartWebcamBtn');
    const stopBtn = document.getElementById('stockzAuditStopWebcamBtn');
    
    if (startBtn) startBtn.style.display = 'none';
    if (stopBtn) stopBtn.style.display = 'inline-block';
    
    try {
        if (typeof Html5Qrcode === 'undefined') {
            throw new Error("Html5Qrcode engine is not loaded in window.");
        }
        
        window.stockzAuditWebcamScanner = new Html5Qrcode("stockzAuditLocalReader");
        
        const devices = await Html5Qrcode.getCameras();
        const selectContainer = document.getElementById('stockzAuditDeviceSelectContainer');
        const selectBox = document.getElementById('stockzAuditDeviceSelect');
        
        if (devices && devices.length > 0 && selectBox && selectContainer) {
            selectBox.innerHTML = '';
            devices.forEach(device => {
                const opt = document.createElement('option');
                opt.value = device.id;
                opt.text = device.label || `Camera ${selectBox.options.length + 1}`;
                selectBox.appendChild(opt);
            });
            selectContainer.style.display = 'flex';
            
            await window.startStockzAuditWebcamWithDevice(devices[0].id);
        } else {
            if (selectContainer) selectContainer.style.display = 'none';
            await window.stockzAuditWebcamScanner.start(
                { facingMode: "environment" },
                { 
                    fps: 30,
                    disableFlip: true,
                    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
                    qrbox: function(vw, _vh) { return { width: Math.floor(vw * 0.55), height: Math.floor(vw * 0.25) }; },
                    aspectRatio: 1.0
                },
                async (decodedText) => {
                    window.onScanSuccess(decodedText);
                },
                () => {}
            );
        }
    } catch(err) {
        sysLog(`Audit Webcam initialization error: ${err.message || err}`, true);
        alert("Webcam error: " + (err.message || err));
        await window.stopStockzAuditWebcam();
    }
};

window.startStockzAuditWebcamWithDevice = async function(deviceId) {
    if (!window.stockzAuditWebcamScanner) return;
    try {
        if (window.stockzAuditWebcamScanner.getState() === 2) {
            await window.stockzAuditWebcamScanner.stop();
        }
        await window.stockzAuditWebcamScanner.start(
            deviceId,
            { 
                fps: 30,
                    disableFlip: true,
                    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
                    qrbox: function(vw, _vh) { return { width: Math.floor(vw * 0.55), height: Math.floor(vw * 0.25) }; },
                    aspectRatio: 1.0
            },
            async (decodedText) => {
                window.onScanSuccess(decodedText);
            },
            () => {}
        );
    } catch(err) {
        sysLog(`Audit Webcam device start error: ${err.message || err}`, true);
    }
};

window.change_handleStockzAuditDeviceChange = function(event) {
    if (event && event.target && event.target.value) {
        window.startStockzAuditWebcamWithDevice(event.target.value);
    }
};

window.stopStockzAuditWebcam = async function() {
    const startBtn = document.getElementById('stockzAuditStartWebcamBtn');
    const stopBtn = document.getElementById('stockzAuditStopWebcamBtn');
    const selectContainer = document.getElementById('stockzAuditDeviceSelectContainer');
    
    if (startBtn) startBtn.style.display = 'inline-block';
    if (stopBtn) stopBtn.style.display = 'none';
    if (selectContainer) selectContainer.style.display = 'none';
    
    if (window.stockzAuditWebcamScanner) {
        try {
            if (window.stockzAuditWebcamScanner.getState() === 2) {
                await window.stockzAuditWebcamScanner.stop();
            }
        } catch (e) {
            console.error("Error stopping webcam scanner:", e);
        }
        window.stockzAuditWebcamScanner = null;
    }
    
    const readerEl = document.getElementById('stockzAuditLocalReader');
    if (readerEl) readerEl.innerHTML = window.safeHTML('');
};

window.openStockzAuditModal = function(itemKey, preSelectTab = 'audit') {
    const modal = document.getElementById('stockzAuditModal');
    if (!modal) return;
    const wasOpen = modal.style.display === 'flex';
    modal.style.display = 'flex';

    // A fresh one-time phone pairing each time the modal opens (kept while it stays open, and not
    // restarted while its link is still being registered).
    if (!wasOpen || !ccPairingActiveOrStarting()) {
        window.startCcPairing().catch(() => {}); // never rejects; failures show in the modal
    }

    const submitBtn = document.getElementById('stockzAuditSubmitBtn');
    if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.display = 'inline-block';
        submitBtn.innerText = "💾 RECORD AUDIT";
    }
    
    window.currentAuditMode = 'delta';
    window.currentCameraRoute = 'pc';
    
    const countInput = document.getElementById('stockzAuditCountInput');
    const deltaInput = document.getElementById('stockzAuditDeltaInput');
    const notesInput = document.getElementById('stockzAuditNotesInput');
    const reasonSelect = document.getElementById('stockzAuditReasonSelect');
    
    if (countInput) countInput.value = '';
    if (deltaInput) deltaInput.value = '';
    if (notesInput) notesInput.value = '';
    if (reasonSelect) reasonSelect.selectedIndex = 0;
    
    const globalLeadEl = document.getElementById('stockzAuditGlobalLeadValPreview');
    if (globalLeadEl) {
        globalLeadEl.innerText = `Global Default: ${SUPPLIER_LEAD_TIME_DAYS} days`;
    }
    
    const ipOverride = document.getElementById('stockzAuditLocalIPOverrideContainer');
    if (ipOverride) {
        const isLocalDev = window.location.hostname === 'localhost' || 
                           window.location.hostname === '127.0.0.1' || 
                           window.location.hostname.startsWith('192.168.') ||
                           window.location.hostname.startsWith('10.');
        ipOverride.style.display = isLocalDev ? 'flex' : 'none';
    }
    
    const reconPanel = document.getElementById('stockzAuditPanel_reconciliation');
    const deltaPanel = document.getElementById('stockzAuditPanel_delta');
    if (reconPanel) reconPanel.style.display = 'none';
    if (deltaPanel) deltaPanel.style.display = 'flex';
    
    const pcPanel = document.getElementById('stockzAuditCameraPanel_pc');
    const phonePanel = document.getElementById('stockzAuditCameraPanel_phone');
    if (pcPanel) pcPanel.style.display = 'flex';
    if (phonePanel) phonePanel.style.display = 'none';
    
    const reconBtn = document.getElementById('stockzAuditModeBtn_reconciliation');
    const deltaBtn = document.getElementById('stockzAuditModeBtn_delta');
    if (reconBtn && deltaBtn) {
        deltaBtn.classList.add('active');
        deltaBtn.style.background = 'rgba(14, 165, 233, 0.15)';
        deltaBtn.style.border = '1px solid #0ea5e9';
        deltaBtn.style.color = '#0ea5e9';
        deltaBtn.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.3)';
        deltaBtn.style.fontWeight = '900';
        
        reconBtn.classList.remove('active');
        reconBtn.style.background = 'transparent';
        reconBtn.style.border = '1px solid transparent';
        reconBtn.style.color = 'rgba(255, 255, 255, 0.4)';
        reconBtn.style.boxShadow = 'none';
        reconBtn.style.fontWeight = '800';
    }
    
    const pcBtn = document.getElementById('stockzAuditCameraRoute_pc');
    const phoneBtn = document.getElementById('stockzAuditCameraRoute_phone');
    if (pcBtn && phoneBtn) {
        pcBtn.classList.add('active');
        pcBtn.style.background = 'rgba(14, 165, 233, 0.15)';
        pcBtn.style.border = '1px solid #0ea5e9';
        pcBtn.style.color = '#0ea5e9';
        pcBtn.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.3)';
        pcBtn.style.fontWeight = '900';
        
        phoneBtn.classList.remove('active');
        phoneBtn.style.background = 'transparent';
        phoneBtn.style.border = '1px solid transparent';
        phoneBtn.style.color = 'rgba(255, 255, 255, 0.4)';
        phoneBtn.style.boxShadow = 'none';
        phoneBtn.style.fontWeight = '800';
    }
    
    const readerEl = document.getElementById('stockzAuditLocalReader');
    if (readerEl) readerEl.innerHTML = window.safeHTML('');
    const startBtn = document.getElementById('stockzAuditStartWebcamBtn');
    const stopBtn = document.getElementById('stockzAuditStopWebcamBtn');
    if (startBtn) startBtn.style.display = 'inline-block';
    if (stopBtn) stopBtn.style.display = 'none';
    
    // Seed dropdown populations
    window.populateStockzAuditDropdown();
    
    if (itemKey) {
        window.selectStockzAuditItem(itemKey);
    } else {
        window.selectStockzAuditItem('');
    }
    
    const preBtn = document.getElementById(`stockzAuditBtn_${preSelectTab}`);
    if (preBtn) {
        window.switchStockzAuditTab(preBtn);
    }
};

window.closeStockzAuditModal = async function(opts) {
    // Every way out of the modal ends the phone pairing (channel removed, timer cleared).
    const phoneSaved = !!(opts && opts.phoneSaved === true);
    await window.stopCycleCount(phoneSaved ? 'PC_SAVE_AND_CLOSE' : 'PC_DISCARD_AND_BACK');
    await window.stopStockzAuditWebcam();
    const modal = document.getElementById('stockzAuditModal');
    if (modal) modal.style.display = 'none';
    window.currentAuditItemKey = null;
};

window.switchStockzAuditTab = function(btn) {
    const tabName = btn.getAttribute('data-tab');
    if (!tabName) return;
    
    window.currentStockzAuditTab = tabName;
    
    const tabs = ['audit', 'planning', 'history'];
    tabs.forEach(t => {
        const tabEl = document.getElementById(`stockzAuditTab_${t}`);
        if (tabEl) tabEl.style.display = 'none';
        
        const btnEl = document.getElementById(`stockzAuditBtn_${t}`);
        if (btnEl) {
            btnEl.classList.remove('active');
            btnEl.style.borderBottom = '3px solid transparent';
            btnEl.style.color = 'var(--text-muted)';
        }
    });
    
    const activeTab = document.getElementById(`stockzAuditTab_${tabName}`);
    if (activeTab) {
        activeTab.style.display = 'flex';
    }
    
    const activeBtn = document.getElementById(`stockzAuditBtn_${tabName}`);
    if (activeBtn) {
        activeBtn.classList.add('active');
        activeBtn.style.borderBottom = '3px solid #0ea5e9';
        activeBtn.style.color = 'var(--text-heading)';
    }

    // Dynamic submit button configuration based on active tab
    const submitBtn = document.getElementById('stockzAuditSubmitBtn');
    if (submitBtn) {
        if (tabName === 'history') {
            submitBtn.style.display = 'none';
        } else {
            submitBtn.style.display = 'inline-block';
            submitBtn.disabled = false;
            submitBtn.innerText = (tabName === 'planning') ? "💾 COMMIT CHANGES" : "💾 RECORD AUDIT";
        }
    }

    if (tabName === 'history') {
        window.refreshStockzAuditHistory();
    }
};

/** Escapes stored text for the history list template (text and quoted attribute values). */
function ccEscapeHistoryText(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

window.refreshStockzAuditHistory = async function() {
    const historyContainer = document.getElementById('stockzAuditHistoryContent');
    if (!historyContainer) return;
    
    historyContainer.innerHTML = `<div style="text-align:center; padding:40px; color:var(--text-muted); font-size:13px; font-weight:bold;">🔍 Loading adjustment history...</div>`;

    // The item this history belongs to; a linked phone gets plain rows for it (never markup).
    const phoneItemKey = window.currentAuditItemKey || null;
    const sendHistoryToPhone = (status, rows) => {
        if (phoneItemKey) ccSendToPhone('PC_HISTORY_UPDATE', { itemKey: phoneItemKey, status: status, rows: rows });
    };

    try {
        let query = supabaseClient.from('inventory_adjustments_log').select('*');

        if (window.currentAuditItemKey) {
            const uuid = window.uuidMap ? window.uuidMap[window.currentAuditItemKey] : null;
            if (uuid) {
                query = query.eq('item_uuid', uuid);
            } else {
                query = query.eq('item_uuid', '00000000-0000-0000-0000-000000000000');
            }
        }
        
        // Increase query limit to 100 to scale better with a long history
        const { data, error } = await query.order('created_at', { ascending: false }).limit(100);
        
        if (error) throw error;
        
        if (!data || data.length === 0) {
            historyContainer.innerHTML = window.safeHTML(`<div style="text-align:center; padding:40px; color:var(--text-muted); font-size:13px; font-weight:bold;">📂 No recent adjustments logged ${window.currentAuditItemKey ? 'for this item' : 'sitewide'}.</div>`);
            sendHistoryToPhone('empty', []);
            return;
        }

        const phoneRows = [];
        
        let h = `<style>
            .stockz-audit-details::-webkit-details-marker { display: none !important; }
            .stockz-audit-details summary { list-style: none !important; }
            .stockz-audit-details summary::-webkit-details-marker { display: none !important; }
            .stockz-audit-details[open] .details-arrow { transform: rotate(90deg); }
        </style>`;
        
        data.forEach(row => {
            const dateStr = new Date(row.created_at).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
            
            let itemKey = row.item_key;
            if (!itemKey && row.item_uuid && window.uuidToAllNamesMap) {
                const names = window.uuidToAllNamesMap[row.item_uuid];
                if (names && names.length > 0) {
                    itemKey = names[0];
                }
            }
            itemKey = itemKey || 'Unknown Item';
            
            const isRecipe = itemKey.startsWith('RECIPE:::');
            const cleanName = itemKey.replace('RECIPE:::', '');
            let displayName = cleanName;
            if (!isRecipe && typeof catalogCache !== 'undefined' && catalogCache[itemKey]) {
                const c = catalogCache[itemKey];
                displayName = c.itemName || displayName;
                if (c.neoName) displayName = `${c.neoName} (${displayName})`;
            }
            
            const deltaVal = parseFloat(row.delta) || 0;
            const deltaBadgeColor = deltaVal > 0 ? '#10b981' : '#ef4444';
            const deltaSign = deltaVal > 0 ? '+' : '';
            const valImpact = parseFloat(row.valuation_impact) || 0;
            const valColor = valImpact >= 0 ? '#10b981' : '#ef4444';
            const valSign = valImpact >= 0 ? '+' : '';
            const safeName = ccEscapeHistoryText(displayName);
            const safeReason = ccEscapeHistoryText(row.reason_code);
            const safeOperator = ccEscapeHistoryText(row.operator_email);
            const safeNotes = ccEscapeHistoryText(row.notes);

            if (phoneRows.length < CC_HISTORY_MAX_ROWS) {
                phoneRows.push({
                    itemName: ccHistoryText(displayName, 120),
                    isRecipe: isRecipe,
                    reasonCode: ccHistoryText(row.reason_code, 60),
                    delta: ccHistoryNumber(row.delta),
                    valuationImpact: ccHistoryNumber(row.valuation_impact),
                    operatorEmail: ccHistoryText(row.operator_email, 120),
                    dateText: ccHistoryText(dateStr, 40),
                    previousStock: ccHistoryNumber(row.previous_stock),
                    countedStock: ccHistoryNumber(row.counted_stock),
                    avgUnitCost: ccHistoryNumber(row.avg_unit_cost),
                    notes: ccHistoryText(row.notes, 500)
                });
            }

            // Row hover highlight comes from the .stockz-audit-details:hover CSS rule in index.html.
            h += `
            <details class="stockz-audit-details" style="background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:6px; margin-bottom:6px; overflow:hidden; backdrop-filter:blur(4px); transition:all 0.2s; flex-shrink:0;">
                <summary style="padding:8px 12px; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:12px; user-select:none; outline:none;">
                    <!-- Left: Name and type with ellipsis to prevent vertical wrap layout explosion -->
                    <div style="display:flex; align-items:center; gap:8px; overflow:hidden; min-width:0; flex:1;">
                        <span style="color:var(--text-muted); font-size:9px; transition:transform 0.2s; display:inline-block;" class="details-arrow">▶</span>
                        <span style="font-weight:800; color:var(--text-heading); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${safeName}">${safeName}</span>
                        <span style="font-size:9px; color:var(--text-muted); font-family:monospace; background:rgba(0,0,0,0.3); padding:1px 4px; border-radius:3px; border:1px solid rgba(255,255,255,0.05); flex-shrink:0;">${isRecipe ? 'FG' : 'Raw'}</span>
                    </div>
                    <!-- Right: Reason tag, Delta badge, and Valuation impact -->
                    <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                        <span style="color:#0ea5e9; font-weight:800; font-size:9px; background:rgba(14,165,233,0.1); padding:2px 6px; border-radius:4px; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${safeReason}">${safeReason}</span>
                        <span style="background:${deltaBadgeColor}15; color:${deltaBadgeColor}; border:1px solid ${deltaBadgeColor}40; border-radius:4px; font-size:10px; font-weight:900; padding:1px 6px; font-family:monospace; min-width:40px; text-align:center;">${deltaSign}${deltaVal.toFixed(2).replace(/\.?0+$/,'')}</span>
                        <span style="color:${valColor}; font-size:10px; font-weight:900; font-family:monospace; min-width:65px; text-align:right;">${valSign}$${Math.abs(valImpact).toFixed(2)}</span>
                    </div>
                </summary>
                
                <!-- Expanded Contents -->
                <div style="padding:10px 12px 12px 30px; border-top:1px solid rgba(255,255,255,0.03); background:rgba(0,0,0,0.15); display:flex; flex-direction:column; gap:6px; font-size:11px; color:var(--text-main);">
                    <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                        <div>
                            <span style="color:var(--text-muted);">Operator:</span> <strong style="color:var(--text-heading);">${safeOperator}</strong>
                        </div>
                        <div>
                            <span style="color:var(--text-muted);">Date & Time:</span> <span style="font-family:monospace; color:var(--text-heading);">${dateStr}</span>
                        </div>
                    </div>
                    <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; border-top:1px dashed rgba(255,255,255,0.05); padding-top:6px; margin-top:2px;">
                        <div>
                            <span style="color:var(--text-muted);">System Stock Prior:</span> <strong style="font-family:monospace; color:var(--text-heading);">${parseFloat(row.previous_stock).toFixed(2).replace(/\.?0+$/,'')}</strong>
                        </div>
                        <div>
                            <span style="color:var(--text-muted);">Physical Counted:</span> <strong style="font-family:monospace; color:var(--text-heading);">${parseFloat(row.counted_stock).toFixed(2).replace(/\.?0+$/,'')}</strong>
                        </div>
                        <div>
                            <span style="color:var(--text-muted);">Avg Unit Cost:</span> <strong style="font-family:monospace; color:var(--text-heading);">$${parseFloat(row.avg_unit_cost || 0).toFixed(2)}</strong>
                        </div>
                    </div>
                    ${row.notes ? `
                    <div style="background:rgba(14,165,233,0.05); border-left:3px solid #0ea5e9; padding:6px 10px; border-radius:0 4px 4px 0; font-style:italic; color:var(--text-heading); margin-top:4px; font-size:11px;">
                        "${safeNotes}"
                    </div>` : ''}
                </div>
            </details>`;
        });
        
        historyContainer.innerHTML = window.safeHTML(h);
        sendHistoryToPhone(phoneRows.length ? 'ok' : 'empty', phoneRows);
    } catch(e) {
        const message = (e && e.message) ? String(e.message) : 'Unknown error';
        sysLog(`[Audit History Load Error] ${message}`, true);
        // The message is shown as text; the phone gets only the error state, never the message.
        const errorLine = document.createElement('div');
        errorLine.style.cssText = 'text-align:center; padding:40px; color:#ef4444; font-size:13px; font-weight:bold;';
        errorLine.textContent = '✕ Error loading history: ' + message;
        historyContainer.replaceChildren(errorLine);
        sendHistoryToPhone('error', []);
    }
};

window.clearStockzAuditHistory = async function() {
    if (!confirm("⚠️ DANGER: This will permanently DELETE all historical adjustments and write-offs in the forensic log! Are you absolutely sure?")) return;
    if (!confirm("🚨 LAST WARNING: This action is completely destructive and cannot be undone. Wipe all audit history logs now?")) return;
    
    try {
        setMasterStatus("Wiping Logs...", "mod-working");
        sysLog("Wiping forensic inventory adjustments log...");
        
        const { error } = await supabaseClient
            .from('inventory_adjustments_log')
            .delete()
            .neq('reason_code', 'nonexistent_placeholder_to_force_delete');
            
        if (error) throw error;
        
        sysLog("Forensic adjustments log completely wiped.");
        if (typeof showToast === 'function') showToast("✅ Audit history log has been wiped.", "success");
        setMasterStatus("Logs Wiped", "mod-success");
        setTimeout(() => setMasterStatus("Ready", "mod-success"), 3000);
        
        await window.refreshStockzAuditHistory();
    } catch(e) {
        sysLog(`[Clear History Error] ${e.message}`, true);
        alert("Failed to wipe history log: " + e.message);
        setMasterStatus("Error", "mod-error");
    }
};

window.updateStockzAuditDeltaValuation = function() {
    const deltaRes = document.getElementById('stockzAuditDeltaResult');
    const newStockRes = document.getElementById('stockzAuditNewStockResult');
    const valRes = document.getElementById('stockzAuditValuationResult');
    
    if (!deltaRes || !newStockRes || !valRes) return;
    
    let delta = 0;
    let newStock = window.currentAuditItemExpectedStock;
    let hasValue = false;
    
    if (window.currentAuditMode === 'reconciliation') {
        const countInput = document.getElementById('stockzAuditCountInput');
        if (countInput) {
            let countedStr = countInput.value.trim();
            if (countedStr !== "") {
                let counted = parseFloat(countedStr);
                if (!isNaN(counted)) {
                    delta = counted - window.currentAuditItemExpectedStock;
                    newStock = counted;
                    hasValue = true;
                } else {
                    deltaRes.innerText = "Error";
                    deltaRes.style.color = "#ef4444";
                    newStockRes.innerText = "Error";
                    newStockRes.style.color = "#ef4444";
                    valRes.innerText = "Error";
                    valRes.style.color = "#ef4444";
                    return;
                }
            }
        }
    } else {
        const deltaInput = document.getElementById('stockzAuditDeltaInput');
        if (deltaInput) {
            let deltaStr = deltaInput.value.trim();
            if (deltaStr !== "") {
                let deltaVal = parseFloat(deltaStr);
                if (!isNaN(deltaVal)) {
                    delta = deltaVal;
                    newStock = window.currentAuditItemExpectedStock + deltaVal;
                    hasValue = true;
                } else {
                    deltaRes.innerText = "Error";
                    deltaRes.style.color = "#ef4444";
                    newStockRes.innerText = "Error";
                    newStockRes.style.color = "#ef4444";
                    valRes.innerText = "Error";
                    valRes.style.color = "#ef4444";
                    return;
                }
            }
        }
    }
    
    let cost = window.currentAuditItemAvgCost || 0;
    let valuationImpact = delta * cost;
    
    if (!hasValue) {
        deltaRes.innerText = "0.00";
        deltaRes.style.color = "var(--text-muted)";
        newStockRes.innerText = window.currentAuditItemExpectedStock.toFixed(2).replace(/\.?0+$/,'');
        newStockRes.style.color = "var(--text-muted)";
        valRes.innerText = "$0.00";
        valRes.style.color = "var(--text-muted)";
        return;
    }
    
    if (delta > 0) {
        deltaRes.innerText = `+${delta.toFixed(2)}`;
        deltaRes.style.color = "#10b981";
    } else if (delta < 0) {
        deltaRes.innerText = `${delta.toFixed(2)}`;
        deltaRes.style.color = "#ef4444";
    } else {
        deltaRes.innerText = "0.00";
        deltaRes.style.color = "var(--text-muted)";
    }
    
    newStockRes.innerText = newStock.toFixed(2).replace(/\.?0+$/,'');
    newStockRes.style.color = "var(--text-heading)";
    
    if (valuationImpact > 0) {
        valRes.innerText = `+$${valuationImpact.toFixed(2)}`;
        valRes.style.color = "#10b981";
    } else if (valuationImpact < 0) {
        valRes.innerText = `-$${Math.abs(valuationImpact).toFixed(2)}`;
        valRes.style.color = "#ef4444";
    } else {
        valRes.innerText = "$0.00";
        valRes.style.color = "var(--text-muted)";
    }
};

window.updateStockzAuditROPSimulator = function() {
    const key = window.currentAuditItemKey;
    if (!key) return;
    const minVal = parseFloat(document.getElementById('stockzAuditMinSlider').value) || 0;
    const leadVal = parseFloat(document.getElementById('stockzAuditLeadSlider').value) || 0;
    
    document.getElementById('stockzAuditMinValPreview').innerText = minVal.toFixed(2).replace(/\.?0+$/,'');
    document.getElementById('stockzAuditLeadValPreview').innerText = `${leadVal} days`;
    
    const vel = window.calculateTrailingVelocity(key, 30);
    const rop = (vel * leadVal) * 1.10;
    
    document.getElementById('stockzAuditVelocityPreview').innerText = `${vel.toFixed(2)} / day`;
    document.getElementById('stockzAuditROPValPreview').innerText = `${rop.toFixed(2)} units`;
    
    document.getElementById('stockzAuditROPFormulaPreview').innerText = `ROP = (${vel.toFixed(2)} * ${leadVal}) * 1.10 = ${rop.toFixed(2)} units`;
    
    const expected = window.currentAuditItemExpectedStock || 0;
    const target = Math.max(minVal, rop);
    const badge = document.getElementById('stockzAuditAlertStatusBadge');
    if (badge) {
        if (expected <= target) {
            badge.textContent = "🚨 REORDER ALERT";
            badge.style.background = "#ef4444";
            badge.dataset.alertState = 'reorder';
        } else {
            badge.textContent = "✅ Stock Healthy";
            badge.style.background = "#10b981";
            badge.dataset.alertState = 'healthy';
        }
    }
};

window.submitStockzAudit = async function() {
    const submitBtn = document.getElementById('stockzAuditSubmitBtn');
    if (submitBtn && submitBtn.disabled) return;
    
    await window.executeWithButtonAction(submitBtn, '⚡ COMMITTING...', '✅ SUCCESS', async () => {
        const key = window.currentAuditItemKey;
        if (!key) { alert("No active audit item key found."); return; }
        
        let safeInventoryDB = (typeof inventoryDB !== 'undefined') ? inventoryDB : (window.inventoryDB || {});
        let i = safeInventoryDB[key] || {consumed_qty:0, manual_adjustment:0, min_stock:0, scrap_qty:0, prototype_consumed_qty:0, assembly_consumed_qty:0, production_consumed_qty:0, prototype_produced_qty:0, rop_lead_time_days:5, produced_qty:0, sold_qty:0};
        
        const minSlider = document.getElementById('stockzAuditMinSlider');
        const leadSlider = document.getElementById('stockzAuditLeadSlider');
        const reasonSelect = document.getElementById('stockzAuditReasonSelect');
        const notesInput = document.getElementById('stockzAuditNotesInput');
        
        const minVal = parseFloat(minSlider.value) || 0;
        const leadVal = parseFloat(leadSlider.value) || 5;
        
        let countedIsValid = false;
        let counted = 0;
        let delta = 0;
        
        if (window.currentAuditMode === 'reconciliation') {
            const countInput = document.getElementById('stockzAuditCountInput');
            if (countInput) {
                const countedStr = countInput.value.trim();
                if (countedStr !== "") {
                    counted = parseFloat(countedStr);
                    if (isNaN(counted)) {
                        alert("Please enter a valid physical count quantity."); return;
                    }
                    delta = counted - window.currentAuditItemExpectedStock;
                    countedIsValid = true;
                }
            }
        } else {
            const deltaInput = document.getElementById('stockzAuditDeltaInput');
            if (deltaInput) {
                const deltaStr = deltaInput.value.trim();
                if (deltaStr !== "") {
                    delta = parseFloat(deltaStr);
                    if (isNaN(delta)) {
                        alert("Please enter a valid adjustment delta offset."); return;
                    }
                    counted = window.currentAuditItemExpectedStock + delta;
                    countedIsValid = true;
                }
            }
        }
        
        setMasterStatus("Recording...", "mod-working");
        
        if (countedIsValid) {
            const logPayload = {
                item_uuid: window.uuidMap[key],
                operator_id: window.currentUser ? window.currentUser.id : null,
                operator_email: window.currentUser ? window.currentUser.email : 'guest_operator',
                previous_stock: window.currentAuditItemExpectedStock,
                counted_stock: counted,
                delta: delta,
                avg_unit_cost: window.currentAuditItemAvgCost || 0,
                valuation_impact: delta * (window.currentAuditItemAvgCost || 0),
                reason_code: reasonSelect.value,
                notes: notesInput.value.trim()
            };
            
            const { error: logErr } = await supabaseClient.from('inventory_adjustments_log').insert([logPayload]);
            if (logErr) {
                sysLog(`[Audit Log Error] ${logErr.message}`, true);
                setMasterStatus("Error", "mod-error");
                throw new Error("Failed to save audit transaction log: " + logErr.message);
            }
        }
        
        let consumed_qty = parseFloat(i.consumed_qty) || 0;
        let manual_adjustment = parseFloat(i.manual_adjustment) || 0;
        let scrap_qty = parseFloat(i.scrap_qty) || 0;
        let prototype_consumed_qty = parseFloat(i.prototype_consumed_qty) || 0;
        let production_consumed_qty = parseFloat(i.production_consumed_qty) || 0;
        
        if (countedIsValid) {
            let reason = (reasonSelect.value || '').trim();
            let isScrap = reason === 'Damaged / Expired Goods';
            let isProto = reason === 'Prototype Consumed';
            let isProd = reason === 'Production Consumed';

            if (delta < 0) {
                let absDelta = Math.abs(delta);
                if (isScrap) {
                    scrap_qty += absDelta;
                } else if (isProto) {
                    prototype_consumed_qty += absDelta;
                    if (!key.startsWith('RECIPE:::')) {
                        consumed_qty += absDelta;
                    }
                } else if (isProd) {
                    if (key.startsWith('RECIPE:::')) {
                        production_consumed_qty += absDelta;
                    } else {
                        consumed_qty += absDelta;
                        production_consumed_qty += absDelta;
                    }
                } else {
                    manual_adjustment += delta;
                }
            } else {
                if (isScrap) {
                    let decrease = Math.min(scrap_qty, delta);
                    scrap_qty -= decrease;
                    manual_adjustment += (delta - decrease);
                } else if (isProto) {
                    let decreaseProto = Math.min(prototype_consumed_qty, delta);
                    prototype_consumed_qty -= decreaseProto;
                    if (!key.startsWith('RECIPE:::')) {
                        let decreaseCons = Math.min(consumed_qty, delta);
                        consumed_qty -= decreaseCons;
                    }
                    manual_adjustment += (delta - decreaseProto);
                } else if (isProd) {
                    if (key.startsWith('RECIPE:::')) {
                        let decreaseProd = Math.min(production_consumed_qty, delta);
                        production_consumed_qty -= decreaseProd;
                        manual_adjustment += (delta - decreaseProd);
                    } else {
                        let decreaseProd = Math.min(production_consumed_qty, delta);
                        production_consumed_qty -= decreaseProd;
                        let decreaseCons = Math.min(consumed_qty, delta);
                        consumed_qty -= decreaseCons;
                        manual_adjustment += (delta - decreaseProd);
                    }
                } else {
                    manual_adjustment += delta;
                }
            }
        }
        
        let savePayload = {
            item_uuid: window.uuidMap[key],
            consumed_qty: consumed_qty,
            manual_adjustment: manual_adjustment,
            produced_qty: i.produced_qty || 0,
            sold_qty: i.sold_qty || 0,
            min_stock: minVal,
            scrap_qty: scrap_qty,
            prototype_consumed_qty: prototype_consumed_qty,
            assembly_consumed_qty: i.assembly_consumed_qty || 0,
            production_consumed_qty: production_consumed_qty,
            prototype_produced_qty: i.prototype_produced_qty || 0,
            rop_lead_time_days: leadVal
        };
        
        const { error: saveErr } = await supabaseClient.from('inventory_consumption').upsert(savePayload, {onConflict:'item_uuid'});
        if (saveErr) {
            sysLog(`[Inventory Upsert Error] ${saveErr.message}`, true);
            setMasterStatus("Error", "mod-error");
            throw new Error("Failed to save inventory updates: " + saveErr.message);
        }
        
        if (typeof inventoryDB !== 'undefined') {
            inventoryDB[key] = savePayload;
        }
        if (window.inventoryDB) {
            window.inventoryDB[key] = savePayload;
        }
        
        sysLog(`Audit transaction processed for ${key}.`);
        if (typeof showToast === 'function') showToast("✅ Audit saved successfully", "success");
        setMasterStatus("Audit Saved", "mod-success");
        setTimeout(() => setMasterStatus("Ready", "mod-success"), 3000);
        
        // Re-render UI
        const countInput = document.getElementById('stockzAuditCountInput');
        const deltaInput = document.getElementById('stockzAuditDeltaInput');
        if (countInput) countInput.value = '';
        if (deltaInput) deltaInput.value = '';
        window.selectStockzAuditItem(key);
        
        if (typeof renderInventoryTable === 'function') renderInventoryTable();
        if (typeof renderFgiTable === 'function') renderFgiTable();
        
        if (typeof window.refreshStockzAuditHistory === 'function') {
            await window.refreshStockzAuditHistory();
        }
        
        if (typeof renderAnalyticsDashboard === 'function' && document.getElementById('paneSalezAnalyticz')?.style.display === 'flex') {
            renderAnalyticsDashboard();
        }
        
        // Let executeWithButtonAction naturally restore the button text via data attributes
        if (submitBtn) {
            submitBtn.dataset.originalText = (window.currentStockzAuditTab === 'planning') ? "💾 COMMIT CHANGES" : "💾 RECORD AUDIT";
        }
    });
};

// ====== GLOBAL BINDINGS ======
if (typeof window !== 'undefined') {
    window.resetInventoryConsumption = typeof resetInventoryConsumption !== 'undefined' ? resetInventoryConsumption : undefined;
    window.renderInventoryTable = typeof renderInventoryTable !== 'undefined' ? renderInventoryTable : undefined;
    window.renderFgiTable = typeof renderFgiTable !== 'undefined' ? renderFgiTable : undefined;
    window.sortInventory = typeof sortInventory !== 'undefined' ? sortInventory : undefined;
    window.sortFGI = typeof sortFGI !== 'undefined' ? sortFGI : undefined;
}


// --- INVENTORY EVENT DELEGATION ---
document.addEventListener('focusin', (e) => {
    if (e.target.dataset.appFocus === 'storeOldValInv') {
        if(typeof storeOldVal === 'function') storeOldVal(e.target);
    }
});
document.addEventListener('focusout', (e) => {
    if (e.target.dataset.appBlur === 'handleInvEdit') {
        let d = e.target.dataset;
        if(typeof handleInvEdit === 'function') handleInvEdit(e.target, d.key, parseFloat(d.p)||0, parseFloat(d.c)||0, parseFloat(d.a)||0, parseFloat(d.sq)||0, d.mode);
    }
});
document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-app-click]');
    if (!btn) return;
    const action = btn.dataset.appClick;
    if (action === 'sortFgi') { if(typeof sortFGI === 'function') sortFGI(btn.dataset.cat, btn.dataset.col); }
    if (action === 'sortInv') { if(typeof sortInventory === 'function') sortInventory(btn.dataset.col); }
    if (action === 'toggleFgiCat') { if(typeof toggleFgiCategory === 'function') toggleFgiCategory(btn.dataset.cat); }
    if (action === 'previewSnapshot') { if(typeof window.previewInventorySnapshot === 'function') window.previewInventorySnapshot(btn.dataset.id); }
    if (action === 'deleteSnapshot') { if(typeof window.deleteInventorySnapshot === 'function') window.deleteInventorySnapshot(btn.dataset.id); }
});
document.addEventListener('input', (e) => {
    if (e.target.dataset.appInput === 'forecast') {
        if(typeof window.updateVelocityzForecast === 'function') window.updateVelocityzForecast(e.target.dataset.item, e.target.value);
    }
    if (e.target.id === 'stockzAuditCountInput' || e.target.id === 'stockzAuditDeltaInput') {
        if(typeof window.updateStockzAuditDeltaValuation === 'function') window.updateStockzAuditDeltaValuation();
    }
    if (e.target.id === 'stockzAuditMinSlider' || e.target.id === 'stockzAuditLeadSlider') {
        if(typeof window.updateStockzAuditROPSimulator === 'function') window.updateStockzAuditROPSimulator();
    }
});

// Audit Scanner Global Click Wrappers
if (typeof window !== 'undefined') {
    window.click_startStockzAuditWebcam = function(_e) { window.startStockzAuditWebcam(); };
    window.click_stopStockzAuditWebcam = function(_e) { window.stopStockzAuditWebcam(); };
    window.click_switchStockzAuditCameraRoute = function(e) { window.switchStockzAuditCameraRoute(e.target.closest('button')); };
    window.click_toggleStockzAuditScanner = function(_e) { window.toggleStockzAuditScanner(); };
    window.click_submitStockzAudit = function(_e) { window.submitStockzAudit(); };
    window.click_closeStockzAuditModal = function(_e) { window.closeStockzAuditModal(); };
    window.click_switchStockzAuditTab = function(e) { window.switchStockzAuditTab(e.target.closest('button')); };
    window.click_switchStockzAuditMode = function(e) { window.switchStockzAuditMode(e.target.closest('button')); };
    window.click_decrementStockzAuditDelta = function(_e) { window.decrementStockzAuditDelta(); };
    window.click_incrementStockzAuditDelta = function(_e) { window.incrementStockzAuditDelta(); };
    window.click_decrementStockzAuditCount = function(_e) { window.decrementStockzAuditCount(); };
    window.click_incrementStockzAuditCount = function(_e) { window.incrementStockzAuditCount(); };
    window.click_clearStockzAuditHistory = function(_e) { window.clearStockzAuditHistory(); };
    window.click_refreshStockzAuditHistory = function(_e) { window.refreshStockzAuditHistory(); };
    window.click_updateLocalIPQRCode_audit = function(_e) { window.updateLocalIPQRCode_audit(); };
}

