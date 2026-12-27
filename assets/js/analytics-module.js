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
let waterfallChart = null;
let expenseDoughnut = null;
let trendsChart = null;

window.sortAnalytics = function(c) { 
    if(isResizing) return; 
    currentAnalyticsSort = { column: c, direction: currentAnalyticsSort.column===c && currentAnalyticsSort.direction==='asc' ? 'desc' : 'asc' }; 
    window.saveSort('currentAnalyticsSort', currentAnalyticsSort);
    renderAnalyticsDashboard(); 
}

function renderAnalyticsDashboard() {
    try {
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

        // PROFIT FORENSICZ: the charts read the memoized profit journal so the waterfall, doughnut and
        // trends close to the same cents as the STATZ hub cards and the PROFIT FORENSICZ dialog.
        let journal = null;
        try {
            journal = (typeof window.getProfitJournal === 'function') ? window.getProfitJournal() : null;
        } catch (jErr) {
            sysLog('Profit journal unavailable, STATZ charts use engine totals: ' + jErr.message, true);
        }
        let journalBacked = !!(journal && journal.orders.length);

        let trendData = {}; // { 'YYYY-MM-DD': { captured: 0, net: 0 } } (captured = Gross Revenue ex-tax when journal-backed)

        if (journalBacked) {
            journal.orders.forEach(o => {
                let dt = o.date || 'Unknown';
                if(!trendData[dt]) trendData[dt] = { captured: 0, net: 0 };
                trendData[dt].captured += o.cents.gross / 100;
                trendData[dt].net += o.cents.net / 100;
            });
        } else {
            processedSalesDB.forEach(s => {
                let dt = s.sale_date || 'Unknown';
                // Trace exact "Captured" values (resolves discounts/shipping/tax) to match actual payouts
                let lineCaptured = (parseFloat(s.total) || 0) + (parseFloat(s.exchAdj) || 0);

                // Inherit the dynamically corrected net profit straight from the master ledger math
                let lineNet = parseFloat(s.net) || 0;

                if(!trendData[dt]) trendData[dt] = { captured: 0, net: 0 };
                trendData[dt].captured += lineCaptured;
                trendData[dt].net += lineNet;
            });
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

        // --- CHART 1: WATERFALL (PROFIT DERIVATION) ---
        renderWaterfallChart(totals, journalBacked ? journal : null);

        // --- CHART 2: DOUGHNUT (EXPENSE DISTRIBUTION) ---
        renderExpenseDoughnut(totals, journalBacked ? journal : null);

        // --- CHART 3: TRENDS (REVENUE VS PROFIT) ---
        renderTrendsChart(trendData, journalBacked);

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

/**
 * Renders the primary financial waterfall chart indicating gross to net progression.
 * When a profit journal is supplied the bars are: Customer Charges, Refunds, Sales Tax, GROSS (ex-tax),
 * Fees, Postage, COGS, (Unexplained when the journal does not close), NET PROFIT.
 * @param {TrueNetWaterfallToken} t - The financial totals token (fallback when no journal).
 * @param {Object|null} journal - Result of window.getProfitJournal(), or null.
 */
function renderWaterfallChart(t, journal) {
    try {
        const ctx = document.getElementById('waterfallChart');
        if (!ctx) return;
        destroyChartOn(ctx, waterfallChart);
        waterfallChart = null;

        let labels; let data; let colors;
        if (journal) {
            const c = journal.summary.cents;
            const d = (v) => v / 100;
            let run = d(c.charges);
            labels = ['Customer Charges', 'Refunds', 'Sales Tax', 'GROSS (ex-tax)', 'Fees', 'Postage', 'True COGS'];
            colors = ['#6366f1', '#fb7185', '#94a3b8', '#4338ca', '#94a3b8', '#fbbf24', '#f43f5e'];
            data = [[0, run]];
            [d(c.refunds), d(c.taxPassthrough)].forEach(step => { data.push([run, run + step]); run += step; });
            data.push([0, d(c.gross)]);
            run = d(c.gross);
            [d(c.fees), d(c.postage), d(c.cogs)].forEach(step => { data.push([run, run + step]); run += step; });
            if (c.residual !== 0) {
                labels.push('Unexplained');
                colors.push('#ef4444');
                data.push([run, run + d(c.residual)]);
            }
            labels.push('NET PROFIT');
            colors.push('#10b981');
            data.push([0, d(c.net)]);
        } else {
            const netSales = t.gross - t.discounts;
            labels = ['Gross Sales', 'Discounts', 'True COGS', 'Shipping', 'Fees', 'NET PROFIT'];
            data = [
                [0, t.gross],                       // Gross Sales
                [t.gross, netSales],                // Discounts
                [netSales, netSales - t.cogs],      // COGS
                [netSales - t.cogs, netSales - t.cogs - t.shipping], // Shipping
                [netSales - t.cogs - t.shipping, netSales - t.cogs - t.shipping - t.stripe], // Stripe Fees
                [0, t.net]                          // Net Profit (Final)
            ];
            colors = [
                '#6366f1', // Indigo
                '#fb7185', // Rose (Loss)
                '#f43f5e', // Red (Loss)
                '#fbbf24', // Amber (Loss)
                '#94a3b8', // Blue Gray (Loss)
                '#10b981'  // Emerald (Profit)
            ];
        }

        waterfallChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Financial Flow',
                    data: data,
                    backgroundColor: colors,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (context) => {
                                const val = context.raw;
                                const diff = Math.abs(val[1] - val[0]);
                                return `$${diff.toLocaleString(undefined, {minimumFractionDigits:2})}`;
                            }
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: true, ticks: { font: { size: 9 }, callback: v => '$' + v.toLocaleString() } },
                    x: { ticks: { font: { size: 9 } } }
                }
            }
        });
    } catch(e) { sysLog('Waterfall chart render error: ' + e.message, true); }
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

/**
 * Renders the time-series trends chart mapping captured revenue versus net profit.
 * @param {Object} trendData - Dictionary mapping YYYY-MM-DD dates to {captured, net} totals.
 * @param {boolean} [journalBacked] - True when `captured` is Gross Revenue (ex-tax) from the profit journal.
 */
function renderTrendsChart(trendData, journalBacked) {
    try {
        const ctx = document.getElementById('trendsChart');
        if (!ctx) return;
        destroyChartOn(ctx, trendsChart);
        trendsChart = null;

        const sortedDates = Object.keys(trendData).sort();
        const capturedVals = sortedDates.map(d => trendData[d].captured);
        const netVals = sortedDates.map(d => trendData[d].net);

        trendsChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: sortedDates,
                datasets: [
                    {
                        label: journalBacked ? 'Gross Revenue (ex-tax)' : 'Captured Revenue',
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


