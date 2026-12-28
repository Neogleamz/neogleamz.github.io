/**
 * @typedef {Object} TrueNetWaterfallToken
 * @property {number} gross
 * @property {number} discounts
 * @property {number} captured
 * @property {number} cogs
 * @property {number} shipping
 * @property {number} stripe
 * @property {number} net
 */
// --- PROFITABILITY DASHBOARD MODULE ---
let expenseDoughnut = null;
let trendsChart = null;
/** The window.processedSalesDB array the STATZ pane last painted (identity check for the repaint listener). */
let statzPaintedRows = null;
let statzRepaintTimer = 0;
/** A real order month key (YYYY-MM, month 01-12): the only text a month bar label or click may carry. */
const STATZ_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function statzPaneVisible() {
    const p = document.getElementById('paneSalezAnalyticz');
    return !!p && p.style.display === 'flex';
}

// Zero-refresh (B3.2): repaint the STATZ pane when new sales data is published, only while the pane is
// visible. Debounced 50 ms, and skipped when a direct renderAnalyticsDashboard() call already painted the
// same rows. Registered once at load; the event detail is never read.
window.addEventListener('neogleamz:processed-sales', function () {
    if (!statzPaneVisible()) return;
    window.clearTimeout(statzRepaintTimer);
    statzRepaintTimer = window.setTimeout(function () {
        statzRepaintTimer = 0;
        if (statzPaneVisible() && statzPaintedRows !== window.processedSalesDB) renderAnalyticsDashboard();
    }, 50);
});

window.sortAnalytics = function(c) { 
    if(isResizing) return; 
    currentAnalyticsSort = { column: c, direction: currentAnalyticsSort.column===c && currentAnalyticsSort.direction==='asc' ? 'desc' : 'asc' }; 
    window.saveSort('currentAnalyticsSort', currentAnalyticsSort);
    renderAnalyticsDashboard(); 
}

function renderAnalyticsDashboard() {
    try {
        statzPaintedRows = window.processedSalesDB;
        // 1. Raw Material Value (Sunk Capital)
        let rawInvValue = 0;
        Object.keys(catalogCache).forEach(k => { 
            let s = catalogCache[k].totalQty - (inventoryDB[k]?.consumed_qty||0) - (inventoryDB[k]?.scrap_qty||0) + (inventoryDB[k]?.manual_adjustment||0); 
            rawInvValue += (s * catalogCache[k].avgUnitCost); 
        });
        
        // 2. Built Goods Value (Retail Products + Sub-Assemblies on shelf)
        let builtInvValue = 0;
        Object.keys(productsDB).forEach(p => { 
            let k = `RECIPE:::${p}`; let s = (inventoryDB[k]?.produced_qty||0) - (inventoryDB[k]?.sold_qty||0); 
            builtInvValue += (s * getEngineTrueCogs(p)); 
        });


        
        // --- INHERIT MASTER LEDGER PHYSICS ---
        // We inherit identical math from the sales-module instantly to perfectly support Warranty/Exchange logic offsets
        let totals = window.salesEngineTotals || { gross: 0, discounts: 0, captured: 0, cogs: 0, shipping: 0, stripe: 0, net: 0 };
        let processedSalesDB = window.processedSalesDB || salesDB;

        // PROFIT FORENSICZ: the compact walk card, the doughnut and the monthly chart read the memoized profit
        // journal, so they close to the same cents as the STATZ hub rows and the PROFIT FORENSICZ dialog.
        // Pane state: Loading (no processed rows yet) / Error (module missing, or the journal, card or series
        // throws) / Empty (no orders) / Success.
        const pf = window.ProfitForensicz;
        const hasRows = Array.isArray(window.processedSalesDB);
        let journal = null;
        let paneState = hasRows ? 'success' : 'loading';
        let errorText = '';
        if (!pf || typeof window.getProfitJournal !== 'function') {
            paneState = 'error';
            errorText = 'PROFIT FORENSICZ module not loaded';
        } else if (hasRows) {
            try {
                journal = window.getProfitJournal();
                if (!journal || !Array.isArray(journal.orders)) throw new Error('no journal for the processed rows');
                if (journal.orders.length === 0) paneState = 'empty';
            } catch (jErr) {
                journal = null;
                paneState = 'error';
                errorText = jErr.message;
            }
        }

        // Update KPI Cards
        let elRaw = document.getElementById('kpiRawInv');
        if (elRaw) elRaw.innerText = `$${rawInvValue.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
        
        let elBuilt = document.getElementById('kpiBuiltInv');
        if (elBuilt) elBuilt.innerText = `$${builtInvValue.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
        
        // Gross Revenue (ex-tax): same number as the STATZ hub row (Q-K). Falls back to captured
        // only when totals predate the Phase 0 engine fields.
        let grossExTax = (typeof totals.grossExTax === 'number') ? totals.grossExTax : (totals.captured || 0);
        let elRev = document.getElementById('kpiTotalRev');
        if (elRev) elRev.innerText = `$${grossExTax.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
        
        let elProfit = document.getElementById('kpiTotalProfit');
        if (elProfit) elProfit.innerText = `$${totals.net.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})}`;

        // --- CARD 1: COMPACT PROFIT WALK (DOM only; a throw switches the pane to Error) ---
        const walkEl = document.getElementById('statzCompactWalk');
        if (paneState !== 'error') {
            try {
                pf.renderCompactWalk(walkEl, paneState === 'loading' ? null : journal);
            } catch (bErr) {
                paneState = 'error';
                errorText = bErr.message;
            }
        }
        let series = null;
        if (paneState === 'success') {
            try {
                series = pf.monthlySeries(journal);
            } catch (sErr) {
                paneState = 'error';
                errorText = sErr.message;
            }
        } else if (paneState !== 'error') {
            series = { months: [], undated: { gross: 0, net: 0 } };
        }
        if (paneState === 'error') {
            journal = null;
            series = null;
            paintWalkError(walkEl, totals, grossExTax);
            sysLog('Profit journal unavailable, STATZ pane uses engine totals: ' + errorText, true);
        }

        // Daily fallback (Error only): engine rows; a label is a YYYY-MM-DD date or 'Unknown', never raw text.
        let trendData = {}; // { 'YYYY-MM-DD' | 'Unknown': { captured: 0, net: 0 } }
        if (series === null) {
            (Array.isArray(processedSalesDB) ? processedSalesDB : []).forEach(s => {
                let dt = (typeof s.sale_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.sale_date)) ? s.sale_date : 'Unknown';
                // Trace exact "Captured" values (resolves discounts/shipping/tax) to match actual payouts
                let lineCaptured = (parseFloat(s.total) || 0) + (parseFloat(s.exchAdj) || 0);

                // Inherit the dynamically corrected net profit straight from the master ledger math
                let lineNet = parseFloat(s.net) || 0;

                if(!trendData[dt]) trendData[dt] = { captured: 0, net: 0 };
                trendData[dt].captured += lineCaptured;
                trendData[dt].net += lineNet;
            });
        }

        // --- CHART 2: DOUGHNUT (EXPENSE DISTRIBUTION) ---
        renderExpenseDoughnut(totals, paneState === 'success' ? journal : null);

        // --- CHART 3: TRENDS (MONTHLY BARS, OR THE DAILY LINE IN THE ERROR STATE) ---
        renderTrendsChart(trendData, series);

        // 4. Matrix (FILTERED to hide Sub-Assemblies)
        renderProfitabilityMatrix();

    } catch(e) { console.error("Analytics Error:", e); sysLog(e.message, true); }
}

/**
 * Destroys the module-level chart instance AND any chart Chart.js still has registered on the canvas,
 * so a repaint never ghosts over a previous instance.
 */
function destroyChartOn(ctx, tracked) {
    if (tracked) tracked.destroy();
    if (typeof Chart !== 'undefined' && typeof Chart.getChart === 'function') {
        const stale = Chart.getChart(ctx);
        if (stale) stale.destroy();
    }
}

/** Dollars -> "$1,234.56", the same text the STATZ KPI cards show. */
function statzUsd(v) {
    return '$' + (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * STATZ compact walk card, Error state: a fixed message plus three engine totals as text (textContent only),
 * so the card is never blank when the profit journal or the PROFIT FORENSICZ module is unavailable.
 * @param {Element|null} container
 * @param {TrueNetWaterfallToken} totals - window.salesEngineTotals (or the zero fallback).
 * @param {number} grossExTax - the same Gross revenue (ex-tax) number as the KPI card.
 */
function paintWalkError(container, totals, grossExTax) {
    if (!container) return;
    container.textContent = '';
    container.setAttribute('aria-busy', 'false');
    const msg = document.createElement('p');
    msg.className = 'pf-cstatus';
    msg.setAttribute('role', 'status');
    msg.textContent = 'Profit bridge unavailable. Showing engine totals.';
    container.appendChild(msg);
    [['Gross revenue (ex-tax)', grossExTax], ['COGS', totals.cogs], ['Net profit', totals.net]].forEach(pair => {
        const p = document.createElement('p');
        p.className = 'pf-cstatus';
        p.textContent = pair[0] + ': ' + statzUsd(pair[1]);
        container.appendChild(p);
    });
}

/**
 * Renders the expense distribution doughnut chart for visualizing COGS, Shipping, and Fees.
 * @param {TrueNetWaterfallToken} t - The financial totals token (fallback when no journal).
 * @param {Object|null} journal - Result of window.getProfitJournal(), or null.
 */
function renderExpenseDoughnut(t, journal) {
    try {
        const ctx = document.getElementById('expenseDoughnut');
        if (!ctx) return;
        destroyChartOn(ctx, expenseDoughnut);
        expenseDoughnut = null;

        // Journal-backed postage is "as included in net" (voided rows excluded), so the slices tie to the bridge.
        let slices = [t.cogs, t.shipping, t.stripe, Math.max(0, t.net)];
        if (journal) {
            const c = journal.summary.cents;
            slices = [-c.cogs / 100, -c.postage / 100, -c.fees / 100, Math.max(0, c.net) / 100];
        }

        expenseDoughnut = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['COGS', 'Postage', 'Fees', 'Net Profit'],
                datasets: [{
                    data: slices,
                    backgroundColor: ['#f43f5e', '#fbbf24', '#94a3b8', '#10b981'],
                    borderWidth: 0,
                    hoverOffset: 10
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 9 }, color: '#94a3b8', padding: 10 } }
                }
            }
        });
    } catch(e) { sysLog('Expense doughnut render error: ' + e.message, true); }
}

/** Cents -> "$1,234.56" / "−$1.00": the PROFIT FORENSICZ formatter, or a local fallback when that module is missing. */
function statzFmtCents(cents) {
    const pf = window.ProfitForensicz;
    if (pf && typeof pf.fmtCents === 'function') return pf.fmtCents(cents);
    const v = Number(cents) || 0;
    return (v < 0 ? '−' : '') + '$' + (Math.abs(v) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Month-bar click: opens PROFIT FORENSICZ on the Net Profit lens, All time, searching `month:YYYY-MM`.
 * The index is mapped through the chart's own month keys (the Undated bar sits past the end and never opens);
 * the key is re-validated before use. A missing, refusing or throwing opener shows the shared toast.
 * @param {Array} els - Chart.js active elements from options.onClick.
 * @param {string[]} monthKeys - validated YYYY-MM keys, in bar order.
 */
function openStatzMonth(els, monthKeys) {
    if (!Array.isArray(els) || els.length === 0 || !els[0]) return;
    const idx = els[0].index;
    if (!Number.isInteger(idx) || idx < 0 || idx >= monthKeys.length) return;
    const key = monthKeys[idx];
    if (typeof key !== 'string' || !STATZ_MONTH_RE.test(key)) return;
    let opened = false;
    try {
        opened = typeof window.openProfitForensicz === 'function' && window.openProfitForensicz({ lens: 'net', range: 'all', query: 'month:' + key }) !== false;
    } catch (pfErr) {
        sysLog('[STATZ] PROFIT FORENSICZ failed to open for a month bar: ' + pfErr.message, true);
    }
    if (opened) return;
    sysLog('[STATZ] PROFIT FORENSICZ is unavailable for the month bar click.', true);
    if (typeof window.pfUnavailableToast === 'function') window.pfUnavailableToast();
}

/**
 * Renders the STATZ trends chart.
 * With a monthly series (journal-backed): clustered bars of Gross revenue (ex-tax) and Net profit per month,
 * plus an "Undated" bar when undated orders carry a non-zero amount; a month bar opens PROFIT FORENSICZ.
 * Without one (Error fallback): the daily line of captured revenue vs. net profit from the engine rows.
 * @param {Object} trendData - Dictionary mapping YYYY-MM-DD (or 'Unknown') to {captured, net} totals (fallback only).
 * @param {Object|null} series - ProfitForensicz.monthlySeries() result (integer cents), or null for the fallback.
 */
function renderTrendsChart(trendData, series) {
    try {
        const ctx = document.getElementById('trendsChart');
        if (!ctx) return;
        destroyChartOn(ctx, trendsChart);
        trendsChart = null;
        const titleEl = document.getElementById('trendsChartTitle');

        if (series) {
            if (titleEl) titleEl.textContent = 'Monthly Gross Revenue vs. Net Profit';
            // Labels are validated YYYY-MM keys; anything else is folded into Undated so the bars still add up.
            const monthKeys = []; const grossVals = []; const netVals = [];
            let undatedGross = series.undated.gross; let undatedNet = series.undated.net;
            series.months.forEach(m => {
                if (typeof m.key === 'string' && STATZ_MONTH_RE.test(m.key)) {
                    monthKeys.push(m.key); grossVals.push(m.gross / 100); netVals.push(m.net / 100);
                } else {
                    undatedGross += m.gross; undatedNet += m.net;
                }
            });
            const labels = monthKeys.slice();
            if (undatedGross !== 0 || undatedNet !== 0) {
                labels.push('Undated'); grossVals.push(undatedGross / 100); netVals.push(undatedNet / 100);
            }
            trendsChart = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [
                        { label: 'Gross revenue (ex-tax)', data: grossVals, backgroundColor: '#6366f1', borderRadius: 4 },
                        { label: 'Net profit', data: netVals, backgroundColor: '#10b981', borderRadius: 4 }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    onClick: (evt, els) => openStatzMonth(els, monthKeys),
                    plugins: {
                        legend: { position: 'top', align: 'end', labels: { boxWidth: 12, font: { size: 10 }, padding: 8 } },
                        tooltip: { callbacks: { label: (c) => c.dataset.label + ': ' + statzFmtCents(Math.round(Number(c.raw) * 100)) } }
                    },
                    scales: {
                        x: { grid: { display: false }, ticks: { font: { size: 9 } } },
                        y: { beginAtZero: true, ticks: { font: { size: 9 }, callback: v => '$' + v.toLocaleString() } }
                    }
                }
            });
            return;
        }

        if (titleEl) titleEl.textContent = 'Revenue vs. Profit Trends';
        const sortedDates = Object.keys(trendData).sort();
        const capturedVals = sortedDates.map(d => trendData[d].captured);
        const netVals = sortedDates.map(d => trendData[d].net);

        trendsChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: sortedDates,
                datasets: [
                    {
                        label: 'Captured Revenue',
                        data: capturedVals,
                        borderColor: '#6366f1',
                        backgroundColor: 'rgba(99, 102, 241, 0.1)',
                        fill: true,
                        tension: 0.4
                    },
                    {
                        label: 'Net Profit',
                        data: netVals,
                        borderColor: '#10b981',
                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                        fill: true,
                        tension: 0.4
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'top', align: 'end', labels: { boxWidth: 12, font: { size: 10 }, padding: 8 } }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { font: { size: 9 } } },
                    y: { beginAtZero: true, ticks: { font: { size: 9 }, callback: v => '$' + v.toLocaleString() } }
                }
            }
        });
    } catch(e) { sysLog('Trends chart render error: ' + e.message, true); }
}

/**
 * Renders the dense profitability matrix for all standard retail products.
 * Includes column sorting and financial derivations based on the master ledger.
 */
function renderProfitabilityMatrix() {
    try {
    let wrap = document.getElementById('analyticsTableWrap'); if(!wrap) return;
    let ths = `
        <th class="${currentAnalyticsSort.column==='n'?'sorted-'+currentAnalyticsSort.direction:''}" data-click="click_sortAnalytics" data-col="n">Retail Product</th>
        <th class="${currentAnalyticsSort.column==='tc'?'sorted-'+currentAnalyticsSort.direction:''} text-right" data-click="click_sortAnalytics" data-col="tc">True COGS</th>
        <th class="${currentAnalyticsSort.column==='ms'?'sorted-'+currentAnalyticsSort.direction:''} text-right" data-click="click_sortAnalytics" data-col="ms">Live MSRP</th>
        <th class="${currentAnalyticsSort.column==='mg'?'sorted-'+currentAnalyticsSort.direction:''} text-right" data-click="click_sortAnalytics" data-col="mg">Gross Margin %</th>
        <th class="${currentAnalyticsSort.column==='ts'?'sorted-'+currentAnalyticsSort.direction:''} text-right" data-click="click_sortAnalytics" data-col="ts">Total Units Sold</th>
        <th class="${currentAnalyticsSort.column==='tp'?'sorted-'+currentAnalyticsSort.direction:''} text-right" data-click="click_sortAnalytics" data-col="tp">Actual Net Profit</th>
    `;
    let h = `<table style="width:100%;"><thead><tr>${ths}</tr></thead><tbody>`;

    let a = Object.keys(productsDB).filter(p => !isSubassemblyDB[p] && !(productsDB[p] && productsDB[p].is_3d_print) && !(productsDB[p] && productsDB[p].is_label)).map(p => {
        let tc = getEngineTrueCogs(p); 
        let ms = getEngineLiveMsrp(p); 
        let mg = ms > 0 ? ((ms - tc) / ms) * 100 : 0;
        let ts = 0; let tp = 0;
        
        let pArray = window.processedSalesDB || salesDB;
        pArray.filter(s => s.internal_recipe_name === p).forEach(s => { 
            let qty = parseFloat(s.qty_sold) || 0;
            // Simply inherit the fully corrected net from the master matrix
            let net = parseFloat(s.net) || 0;
            tp += net;
            ts += qty; 
        });
        return { n: p, tc: tc, ms: ms, mg: mg, ts: ts, tp: tp };
    });

    if(a.length===0){ h += "<tr><td colspan='6' style='text-align:center;'>No retail products defined yet.</td></tr>"; }
    else {
        a.sort((x, y) => {
            let u = x[currentAnalyticsSort.column];
            let v = y[currentAnalyticsSort.column];
            
            // Numeric sorting
            if (typeof u === 'number' && typeof v === 'number') {
                return currentAnalyticsSort.direction === 'asc' ? u - v : v - u;
            }
            
            // Lexicographical sorting
            u = (u || "").toString().toLowerCase();
            v = (v || "").toString().toLowerCase();
            
            if (u < v) return currentAnalyticsSort.direction === 'asc' ? -1 : 1;
            if (u > v) return currentAnalyticsSort.direction === 'asc' ? 1 : -1;
            return 0;
        });
        a.forEach(x => { 
            let badgeClass = x.mg >= 50 ? 'margin-good' : (x.mg >= 25 ? 'margin-ok' : 'margin-bad');
            let profitColor = x.tp < 0 ? '#ef4444' : '#10b981';
            h += `<tr><td tabindex="0" class="trunc-col" style="font-weight:bold; color:var(--text-heading);">📦 ${x.n}</td><td class="text-right" style="color:#ef4444;">$${x.tc.toFixed(2)}</td><td class="text-right" style="color:#0ea5e9;">$${x.ms.toFixed(2)}</td><td class="text-right"><span class="margin-badge ${badgeClass}">${x.mg.toFixed(1)}%</span></td><td class="text-right" style="font-weight:bold;">${x.ts.toFixed(0)}</td><td class="text-right" style="font-weight:bold; color:${profitColor};">$${x.tp.toFixed(2)}</td></tr>`; 
        });
    }
        wrap.innerHTML = window.safeHTML(h + `</tbody></table>`); applyTableInteractivity('analyticsTableWrap');
    } catch(e) { sysLog('Profitability matrix render error: ' + e.message, true); }
}

window.backfillFinancials = async function(context = 'sales') {
    if(!confirm("This will recalculate fees and profit for ALL historical sales based on CURRENT engine rules and sync them to the database. Continue?")) return;

    // UI mutex: lock the clicked ↻ BACKFILL button against double-submit while the DB writes run.
    let btnToken = context === 'billing' ? 'click_backfillFinancials_billing' : 'click_backfillFinancials_sales';
    let btn = document.querySelector(`[data-click="${btnToken}"]`);
    if (btn && typeof window.executeWithButtonAction === 'function') {
        try {
            await window.executeWithButtonAction(btn, '↻ BACKFILLING...', '✅ BACKFILLED', () => runFinancialBackfill(context));
        } catch (_e) {
            // Already reported to the terminal, sysLog and master status by runFinancialBackfill.
        }
    } else {
        try { await runFinancialBackfill(context); } catch (_e) { /* already reported */ }
    }
};

async function runFinancialBackfill(context) {
    let terminalId = context === 'billing' ? 'billingProgressTerminal' : 'syncProgressTerminal';
    let tracer = context === 'billing' ? billingTrace : syncTrace;

    let t = document.getElementById(terminalId); if(t) t.innerHTML = "";
    if (typeof tracer === 'function') tracer("INITIALIZING RAPID FORENSIC BACKFILL...", false);
    
    try {
        setMasterStatus("Grouping Ledger...", "mod-working");
        setSysProgress(10, 'working');
        sysLog("Starting forensic financial backfill for all existing sales...");

        // 1. Group by Order ID for Forensic Reconciliation
        let backfillGroups = {};
        salesDB.forEach(s => {
            if(!backfillGroups[s.order_id]) backfillGroups[s.order_id] = [];
            backfillGroups[s.order_id].push(s);
        });

        let orderIds = Object.keys(backfillGroups);
        let totalOrders = orderIds.length;
        let processedOrders = 0;
        let totalRowsUpdated = 0;

        if (typeof tracer === 'function') tracer(`Engaging Forensic Engine for ${totalOrders} order clusters (${salesDB.length} lines)...`);

        for(let oid of orderIds) {
            let forensicResults = window.runForensicAccounting(backfillGroups[oid]);
            
            for(let sim of forensicResults) {
                let roundedFee = Math.round(sim.fee * 100) / 100;
                let roundedNet = Math.round(sim.net * 100) / 100;

                // COGS snapshot guard: only fill a missing (null/0) snapshot, with the engine's
                // UNZEROED line cost (never the type-zeroed `sim.cogs`). Existing snapshots stay frozen.
                // Writer lock: an order that stores a REAL fee source (payment record) keeps its fee; only
                // the estimate is ever replaced. net_profit is always refreshed.
                let backfillPayload = { net_profit: roundedNet, ...(typeof window.feePersistFields === 'function' ? window.feePersistFields(forensicResults, roundedFee) : { transaction_fees: roundedFee }) };
                if (!(parseFloat(sim.cogs_at_sale) > 0) && sim.engineParts && sim.engineParts.cogsLine > 0) {
                    backfillPayload.cogs_at_sale = sim.engineParts.cogsLine;
                }

                // Match each row by its own unique id: exactly one update per row. This also refreshes the
                // legacy "Refunded -" rows that have no line_item_id (they used to be skipped).
                // Defensive fallback to the old order + SKU match only for a row object with no id.
                let query = supabaseClient.from('sales_ledger').update(backfillPayload);
                if (sim.id) {
                    query = query.eq('id', sim.id);
                } else {
                    query = query.eq('order_id', oid).eq('storefront_sku', sim.storefront_sku);
                }

                const { error } = await query;
                
                if(error) {
                    sysLog(`Backfill row error [${oid} | ${sim.storefront_sku}]: ${error.message}`, true);
                } else {
                    totalRowsUpdated++;
                }
            }

            processedOrders++;
            
            // UI Status Update
            if(processedOrders % 5 === 0 || processedOrders === totalOrders) {
                let prog = 10 + (processedOrders / totalOrders) * 85;
                setSysProgress(prog);
                setMasterStatus(`Backfilling: ${processedOrders}/${totalOrders} orders`, "mod-working");
                if (typeof tracer === 'function') tracer(`Processed ${oid} (${backfillGroups[oid].length} lines)`);
            }
        }

        sysLog(`Successfully backfilled ${totalRowsUpdated} records across ${processedOrders} orders.`);
        if (typeof tracer === 'function') tracer(`PROCESS COMPLETE. ${totalRowsUpdated} records finalized under Forensic Parity.`, false);
        setMasterStatus("Backfill Complete!", "mod-success");
        setSysProgress(100, 'success');
        
        // Refresh local data to reflect the newly persisted IDs/values
        if(typeof loadData === 'function') await loadData(true);
        renderAnalyticsDashboard();
        
    } catch(e) {
        sysLog("Backfill Error: " + e.message, true);
        if (typeof tracer === 'function') tracer(`CRITICAL FAULT: ${e.message}`, true);
        setMasterStatus("Backfill Failed", "mod-error");
        throw e; // lets the button mutex show its error state
    }
}


