    // --- ZERO-CACHE SECURITY POLICY ---
    // window.localStorage.clear(); window.sessionStorage.clear();
    console.log("🚀 Neogleamz Zero-Cache Protocol: Local/Session Storage cleared.");

    // --- 1. GLOBAL VARIABLES & SUPABASE ---
    let sbUrl = 'https://qefmeivpjyaukbwadgaz.supabase.co';
    let sbKey = 'sb_publishable_-wsts8Q7fKRYZiDV4n2vMg_-R7Ud3l7';
    if (localStorage.getItem('neogleamz_sandbox_mode') === 'true') {
        sbUrl = 'http://127.0.0.1:54321';
        sbKey = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'; // Modern Local Supabase Anon Key
        
        // Change the header bar color to NEON RED
        document.addEventListener('DOMContentLoaded', () => {
            let header = document.querySelector('.header-area');
            if(header) {
                header.style.backgroundColor = '#b91c1c'; // Tailwind red-700
                header.style.borderBottom = '2px solid #ef4444'; // Tailwind red-500
                header.innerHTML += `<div style="background:#ef4444; color:white; font-weight:900; padding:4px 15px; font-size:11px; letter-spacing:1px; animation: pulse 2s infinite;">[ 🧪 SANDBOX MODE ACTIVE - CONNECTED TO LOCAL DB ]</div>`;
            }
            document.body.style.border = '4px solid #ef4444'; // Red border around entire app
        });
    }

    const supabaseClient = window.supabase.createClient(sbUrl, sbKey, { auth: { storage: window.sessionStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } });
    
    window.getSavedSort = function(key, def) { try { let v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch(e) { return def; } };
    window.saveSort = function(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch(e) {} };

    let finalResults = []; let currentDatazSort = window.getSavedSort('currentDatazSort', { column: 'Order Date', direction: 'desc' }); let currentEditzSort = window.getSavedSort('currentEditzSort', { column: 'Order Date', direction: 'desc' }); let datazColumnFilters = {}; let editzColumnFilters = {};
    let hiddenSimpleCols = new Set(); let simpleColsInitialized = false; const defaultVisibleSimpleCols = new Set(['Item Name', 'Specification', 'Neogleamz Name', 'Neogleamz Product', 'Quantity', 'Lot Multiplier', 'Order Unit Price', 'Unit China Landed Price', 'Unit Shipping Cost ($)', 'Final Landed Cost ($)', 'Total Landed Cost ($)']);
    let productsDB = {}; 
    let laborDB = {}; 
    let pricingDB = {}; 
    let isSubassemblyDB = {}; 
    let currentProduct = null; 
    let catalogCache = {}; 
    /** @type {Object<string, InventoryConsumptionRow>} */
    let inventoryDB = {};  
    /** @type {WorkOrderRow[]} */
    let workOrdersDB = []; 
    let currentWO = null; 
    /** @type {Object<string, ProductionSopRow>} */
    let sopsDB = {}; 
    window.cloudTablePrefs = {}; 
    let oldValTemp = ""; let dragSrcTh = null; let isResizing = false; window.activeInlineSopEditors = {};
    let prefs = { widths: {}, order: [] };
    
    function hideAllExecutivePanes() {
        // Universal Master Killswitch: Clears the viewport 100% before transitions
        document.querySelectorAll('.executive-pane').forEach(p => p.style.setProperty('display', 'none', 'important'));
        document.querySelectorAll('.hub-landing').forEach(p => p.style.setProperty('display', 'none', 'important'));
        
        // Comprehensive Safety Clean for Explicit IDs
        ['stockpilezHubLanding', 'makerzHubLanding', 'revenuezHubLanding', 'paneSyncMaster', 'nexlHubLanding', 'nexlHubLanding'].forEach(id => {
            const el = document.getElementById(id);
            if(el) el.style.setProperty('display', 'none', 'important');
        });
    }
    
    // --- GHOST LOGIC VAPORIZED ---
    // KPI Engine migrated to neogleamz-engine.js
    /** @type {SalesLedgerRow[]} */
    let salesDB = []; 
    let aliasDB = {}; window.aliasDB = aliasDB; 
    /** @type {PrintQueueRow[]} */
    let printQueueDB = [];
    let currentFgiSort = window.getSavedSort('currentFgiSort', { 'cat-retail': { column: 'n', direction: 'asc' }, 'cat-sub': { column: 'n', direction: 'asc' }, 'cat-print': { column: 'n', direction: 'asc' }, 'cat-label': { column: 'n', direction: 'asc' } });
    let currentInvSort = window.getSavedSort('currentInvSort', { column: 'nn', direction: 'asc' }); 
    let currentBOMSort = window.getSavedSort('currentBOMSort', { column: 'nn', direction: 'asc' }); 
    let currentBulkSort = window.getSavedSort('currentBulkSort_v2', { column: 'g', direction: 'asc' }); 
    let currentSalesSort = window.getSavedSort('currentSalesSort', { column: 'd', direction: 'desc' }); 
    let currentAnalyticsSort = window.getSavedSort('currentAnalyticsSort', { column: 'n', direction: 'asc' });
    let bulkAddData = []; 
    let catalogByName = {}; 
    let pendingSalesRows = []; 

    const colMap = { 'Order Date': 'order_date', 'Order No': 'order_no', 'Parcel No': 'parcel_no', 'DI Item ID': 'di_item_id', 'Alibaba Order': 'alibaba_order', 'Item Name': 'item_name', 'Specification': 'specification', 'Neogleamz Name': 'neogleamz_name', 'Neogleamz Product': 'neogleamz_product', 'Lot Multiplier': 'lot_multiplier', 'Quantity': 'quantity', 'Unit Weight (g)': 'unit_weight_g', 'Total Dist Weight (g)': 'total_dist_weight_g', 'Order Unit Price': 'order_unit_price', 'Order Postage': 'order_postage', 'Unit China Landed Price': 'unit_china_landed_price', 'Order Total': 'order_total', 'Actual Paid (Parcel)': 'actual_paid', 'Unit Shipping Cost ($)': 'unit_ship_weight', 'Final Landed Cost ($)': 'final_cost_weight', 'Total Landed Cost ($)': 'total_cost_weight', 'Actual Chargeable Weight (g)': 'actual_chargeable_weight_g', 'Actual Shipping Fee': 'actual_shipping_fee', '1st Tier Cost': 'first_tier_cost', '2nd Tier Cost': 'second_tier_cost', 'Custom Clearance Fee': 'custom_clearance_fee', 'Remote Area Surcharge': 'remote_area_surcharge', 'Fuel Surcharge': 'fuel_surcharge', 'Operating Cost': 'operating_cost', 'Tax': 'tax', 'Insurance': 'insurance', 'Storage Fee': 'storage_fee', 'EPE Loose Filling': 'epe_loose_filling', 'Corner Protector': 'corner_protector', 'Moister-Barrier Bag': 'moister_barrier_bag', 'Packing Video': 'packing_video', '1% Discount': 'one_percent_discount', 'Points Discount': 'points_discount', 'Coupon Discount': 'coupon_discount', 'Discount Code': 'discount_code' };

    function mapToUI(dbData) { return dbData.map(r => ({ '_RowKey': String(r.parcel_no) + ':::' + String(r.di_item_id), 'item_uuid': r.item_uuid, 'Order Date': r.order_date, 'Order No': r.order_no, 'Parcel No': r.parcel_no, 'DI Item ID': r.di_item_id, 'Alibaba Order': r.alibaba_order, 'Item Name': r.item_name, 'Specification': r.specification, 'Neogleamz Name': r.neogleamz_name || '', 'Neogleamz Product': r.neogleamz_product || '', 'Quantity': r.quantity, 'Lot Multiplier': r.lot_multiplier || 1, 'Order Unit Price': r.order_unit_price, 'Unit China Landed Price': r.unit_china_landed_price, 'Unit Shipping Cost ($)': r.unit_ship_weight, 'Final Landed Cost ($)': r.final_cost_weight, 'Order Total': r.order_total, 'Total Landed Cost ($)': r.total_cost_weight, 'Unit Weight (g)': r.unit_weight_g, 'Total Dist Weight (g)': r.total_dist_weight_g, 'Order Postage': r.order_postage, 'Actual Paid (Parcel)': r.actual_paid, 'Actual Chargeable Weight (g)': r.actual_chargeable_weight_g, 'Actual Shipping Fee': r.actual_shipping_fee, '1st Tier Cost': r.first_tier_cost, '2nd Tier Cost': r.second_tier_cost, 'Custom Clearance Fee': r.custom_clearance_fee, 'Remote Area Surcharge': r.remote_area_surcharge, 'Fuel Surcharge': r.fuel_surcharge, 'Operating Cost': r.operating_cost, 'Tax': r.tax, 'Insurance': r.insurance, 'Storage Fee': r.storage_fee, 'EPE Loose Filling': r.epe_loose_filling, 'Corner Protector': r.corner_protector, 'Moister-Barrier Bag': r.moister_barrier_bag, 'Packing Video': r.packing_video, '1% Discount': r.one_percent_discount, 'Points Discount': r.points_discount, 'Coupon Discount': r.coupon_discount, 'Discount Code': r.discount_code })); }

    // --- 2. THEME & SAFETY NET ---
    window.addEventListener('DOMContentLoaded', () => { document.getElementById("themeToggle").innerText = document.documentElement.getAttribute("data-theme") === "dark" ? "☀️ Light" : "🌙 Dark"; });
    function toggleTheme() { const nt = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"; document.documentElement.setAttribute("data-theme", nt); localStorage.setItem("theme", nt); document.getElementById("themeToggle").innerText = nt === "dark" ? "☀️ Light" : "🌙 Dark"; sysLog(`Theme switched to ${nt}.`); saveCloudPrefs(); }

    let systemErrorState = false;

    function sysLog(msg, isError = false, payload = null, isTelemetry = false) { 
        try { 
            const b = document.getElementById('debugLog'); 
            const h = document.getElementById('termHeader'); 
            const i = document.getElementById('termStatusIcon'); 
            if(!b) return; 

            if (isError === true) systemErrorState = true;

            const t = new Date().toLocaleTimeString(); 
            let c = '#10b981';
            if (isError === true) c = '#ef4444';
            if (isTelemetry === true) c = '#64748b';
            
            let htmlPayload = '';
            if (payload !== null) {
                try {
                    let formatted = typeof payload === 'object' ? JSON.stringify(payload, null, 2) : String(payload);
                    const _esc = document.createElement('div'); _esc.textContent = formatted; formatted = _esc.innerHTML;
                    htmlPayload = `<pre style="margin-top: 4px; padding: 6px 10px; background: rgba(0,0,0,0.4); border-left: 2px solid ${c}; border-radius: 4px; font-family: monospace; font-size: 10px; color: var(--text-muted); overflow-x: auto; white-space: pre-wrap; word-wrap: break-word;">${formatted}</pre>`;
                } catch(e) {}
            }
            
            const _m = document.createElement('div'); _m.textContent = msg; const _safeMsg = _m.innerHTML;
            b.insertAdjacentHTML('beforeend', window.safeHTML(`<div style="color: ${c}; margin-bottom: 4px; ${isTelemetry ? 'opacity: 0.7; font-size: 10px;' : ''}">[${t}] ${_safeMsg}${htmlPayload}</div>`));
            b.scrollTop = b.scrollHeight; 

            if(h && i && !isTelemetry) { 
                if (systemErrorState) {
                    h.className = 'sys-error';
                    // We keep the icon red if sticky error is active, even for green messages
                    i.innerText = (isError === true ? '🔴 ' : '⚠️ ') + msg;
                } else {
                    h.className = 'sys-good';
                    i.innerText = '🟢 ' + msg;
                }
            } 
            if(isError === true) console.error(msg, payload || ''); 
            else if (!isTelemetry) console.log(msg, payload || ''); 
        } catch(e) { console.error(e); } 
    }
    
    window.onerror = function(msg, url, lineNo) { if(msg.includes('ResizeObserver')) return false; sysLog(`Code Error: ${msg} (Line: ${lineNo})`, true); return false; };
    window.addEventListener('unhandledrejection', function(event) { sysLog(`Async Error: ${event.reason}`, true); });

    function setSysProgress(val, state = 'working') { try { const b = document.getElementById('sysProgress'); if(b) { b.value = val; b.className = 'prog-' + state; } } catch(e) {} }
    function clearLog() { 
        document.getElementById('debugLog').innerHTML = window.safeHTML('<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; border-bottom:1px solid var(--border-color); padding-bottom:5px;"><span style="font-weight:bold; color:var(--text-muted); font-size:10px; text-transform:uppercase;">Command Center Diagnostics</span><button data-click="click_clearLog" style="width:auto; padding:2px 8px; font-size:10px; background:var(--bg-surface-light); color:var(--text-main); border-radius:4px; border:1px solid var(--border-color); cursor:pointer;">Clear Log</button></div>'); 
        systemErrorState = false; 
        sysLog("Log Cleared. System Monitoring Resumed."); 
        const h = document.getElementById('termHeader');
        if(h) h.className = 'sys-good';
    }
    function toggleTerminal() { 
        try { 
            const b = document.getElementById('debugLog'); 
            const t = document.getElementById('termToggle'); 
            const h = document.getElementById('termHeader'); 
            if (b.style.display === 'none') { 
                b.style.display = 'block'; 
                t.innerText = '▲'; 
                // Authority Check: Bring wrapper to front when expanded
                document.querySelector('.terminal-wrapper').style.zIndex = "100000";
            } else { 
                b.style.display = 'none'; 
                t.innerText = '▼'; 
                document.querySelector('.terminal-wrapper').style.zIndex = "2000";
            } 
        } catch(e) {} 
    }
    function setMasterStatus(msg, type) { try { const e = document.getElementById('statusMaster'); if (e) { e.innerText = msg; e.className = `status-bar ${type}`; } } catch(e) {} }

    // --- 3. PREFS & AUTH ENGINES ---
    window.cloudTablePrefs = {}; 
    
    document.addEventListener('DOMContentLoaded', () => {
        const passInput = document.getElementById('loginPass');
        const loginBtn = document.getElementById('loginBtn');
        if (passInput) passInput.addEventListener('keydown', (e) => { if(e.key === 'Enter') handleLogin(); });
        if (loginBtn) loginBtn.addEventListener('click', handleLogin);
    });

    function saveWOOrderPrefs() { try { window.cloudTablePrefs.woOrder = workOrdersDB.map(w => w.wo_id); saveCloudPrefs(); } catch(e) {} }
    function savePrintOrderPrefs() { try { window.cloudTablePrefs.printOrder = printQueueDB.map(p => p.id); saveCloudPrefs(); } catch(e) {} }
    function saveProductOrderPrefs() { try { window.cloudTablePrefs.productOrder = Object.keys(productsDB).sort(); saveCloudPrefs(); } catch(e) {} }

    // ============================================================
    // §21 GLOBAL TOAST NOTIFICATION UTILITY
    // Use showToast(msg) for non-destructive informational feedback.
    // Use showToast(msg, 'error') for error feedback.
    // Never replace confirm() — that is intentional and correct.
    // ============================================================
    function showToast(msg, type = 'success') {
        const existing = document.getElementById('neoToast');
        if (existing) existing.remove();
        const toast = document.createElement('div');
        toast.id = 'neoToast';
        const bg = type === 'error' ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)';
        const border = type === 'error' ? '#ef4444' : '#10b981';
        const color = type === 'error' ? '#ef4444' : '#10b981';
        toast.style.cssText = `position:fixed; bottom:28px; left:50%; transform:translateX(-50%); background:${bg}; border:1px solid ${border}; color:${color}; padding:12px 28px; border-radius:10px; font-size:13px; font-weight:800; z-index:2000; box-shadow:0 8px 24px rgba(0,0,0,0.5); backdrop-filter:blur(8px); white-space:nowrap; pointer-events:none; transition:opacity 0.4s;`;
        toast.innerText = msg;
        document.body.appendChild(toast);
        setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 400); }, 3200);
    }
    window.showToast = showToast;

    function hydrateUserIdentity(userObj) {
        if (!userObj) return;
        window.currentUser = userObj;
        let email = userObj.email || "System";
        let alias = email.split('@')[0];
        let capitalized = alias.charAt(0).toUpperCase() + alias.slice(1);
        let badge = document.getElementById('activeUserBadge');
        if (badge) badge.innerText = `🚪 ${capitalized}`;
    }

    function setBootProgress(percent, statusText, substatusText) {
        const bar = document.getElementById('bootProgressBar');
        const status = document.getElementById('bootStatusText');
        const substatus = document.getElementById('bootSubStatusText');
        const bootTitle = document.querySelector('.boot-title');
        
        if (bar) bar.style.width = percent + '%';
        if (status) status.innerText = statusText;
        if (substatus) substatus.innerText = substatusText;
        
        const isError = statusText && (
            statusText.toLowerCase().includes("fail") || 
            statusText.toLowerCase().includes("error") || 
            statusText.toLowerCase().includes("denied")
        );
        
        if (isError) {
            if (bootTitle) {
                bootTitle.innerText = "SYSTEM BOOT FAIL";
                bootTitle.style.color = "#ef4444";
                bootTitle.style.textShadow = "0 0 10px rgba(239, 68, 68, 0.4)";
            }
            if (bar) {
                bar.style.background = "#ef4444";
                bar.style.boxShadow = "0 0 12px rgba(239, 68, 68, 0.8)";
            }
            if (status) status.style.color = "#ef4444";
        } else {
            if (bootTitle) {
                bootTitle.innerText = "INITIALIZING SYSTEM";
                bootTitle.style.color = "#10b981";
                bootTitle.style.textShadow = "0 0 10px rgba(16, 185, 129, 0.4)";
            }
            if (bar) {
                bar.style.background = "linear-gradient(90deg, #10b981, #34d399, #6ee7b7)";
                bar.style.boxShadow = "0 0 12px rgba(16, 185, 129, 0.8)";
            }
            if (status) status.style.color = "";
        }
        
        sysLog(`[BOOT] ${percent}% - ${statusText} -> ${substatusText}`, false, null, true);
    }

    async function startBootSequence() {
        const formArea = document.getElementById('loginFormArea');
        const progressArea = document.getElementById('bootProgressArea');
        
        if (formArea) formArea.style.display = 'none';
        if (progressArea) progressArea.style.display = 'block';
        
        const bootVer = document.getElementById('bootVersionText');
        if (bootVer) {
            bootVer.innerText = typeof window.NEOGLEAMZ_VERSION !== 'undefined' ? window.NEOGLEAMZ_VERSION : "Unknown";
        }
        
        document.getElementById('appUI').style.display = 'none';
        document.getElementById('loginUI').style.display = 'flex';
        
        try {
            setBootProgress(0, "Connecting to Service Handshake...", "Contacting secure core...");
            await launchApp();
            setBootProgress(100, "System Ready", "Welcome to Command Center.");
            
            // Graceful delay for visual finish
            await new Promise(resolve => setTimeout(resolve, 800));
            
            document.getElementById('loginUI').style.display = 'none';
            document.getElementById('appUI').style.display = 'flex';

            // Restore login form in background in case of subsequent logout
            if (formArea) formArea.style.display = 'block';
            if (progressArea) progressArea.style.display = 'none';
        } catch(e) {
            setBootProgress(100, "System Boot Fail", e.message);
            
            // Allow operator to digest the red error status before reverting login view
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            const errObj = document.getElementById('loginError');
            if (errObj) {
                errObj.innerText = "System boot fail: " + e.message;
                errObj.style.display = 'block';
            }
            if (formArea) formArea.style.display = 'block';
            if (progressArea) progressArea.style.display = 'none';
            document.getElementById('loginUI').style.display = 'flex';
            document.getElementById('appUI').style.display = 'none';
            throw e;
        }
    }

    async function handleLogin() {
        const email = document.getElementById('loginEmail').value.trim();
        const pass = document.getElementById('loginPass').value.trim();
        const errObj = document.getElementById('loginError');
        errObj.style.display = 'none';
        
        if (!email || !pass) {
            errObj.innerText = "Please enter both email and password.";
            errObj.style.display = 'block';
            return;
        }
        
        const btn = document.getElementById('loginBtn');
        btn.innerText = "Authenticating...";
        btn.disabled = true;
        
        try {
            sysLog("Attempting login...");
            const { data, error } = await supabaseClient.auth.signInWithPassword({ email: email, password: pass });
            if (error) throw new Error(error.message);
            
            hydrateUserIdentity(data.user);
            await startBootSequence();
            sysLog("Authenticated successfully.");
        } catch(e) {
            sysLog("Login error: " + e.message, true);
            errObj.innerText = e.message;
            errObj.style.display = 'block';
        } finally {
            btn.innerText = "Authenticate to Command Center";
            btn.disabled = false;
        }
    }

    async function handleLogout() {
        if (!confirm("Are you sure you want to log out?")) return;
        try {
            sysLog("Logging out...");
            const { error } = await supabaseClient.auth.signOut();
            if (error) throw new Error(error.message);
            sessionStorage.removeItem('activeTab');
            sessionStorage.removeItem('activeInvPane');
            sessionStorage.removeItem('activeProdPane');
            sessionStorage.removeItem('activeSalezPane');
            sessionStorage.removeItem('activeNexlPane');
            document.getElementById('appUI').style.display = 'none';
            document.getElementById('loginUI').style.display = 'flex';
            document.getElementById('loginPass').value = '';
            sysLog("Logged out gracefully.");
        } catch(e) {
            sysLog("Logout Error: " + e.message, true);
            alert("Error logging out: " + e.message);
        }
    }

    window.onload = async () => { try { const { data: { session } } = await supabaseClient.auth.getSession(); if (session) { hydrateUserIdentity(session.user); await startBootSequence(); } else { document.getElementById('loginUI').style.display = 'flex'; document.getElementById('appUI').style.display = 'none'; } } catch(e) { sysLog(e.message, true); } };

    async function loadCloudPrefs() { try { const { data, error } = await supabaseClient.from('app_settings').select('setting_value').eq('setting_key', 'ui_prefs_v2').single(); if (data && data.setting_value) { let p = data.setting_value; if (p.theme) { document.documentElement.setAttribute("data-theme", p.theme); document.getElementById("themeToggle").innerText = p.theme === "dark" ? "☀️ Light" : "🌙 Dark"; localStorage.setItem("theme", p.theme); } if (p.tables) window.cloudTablePrefs = p.tables; if (p.ceoBoard && typeof ceoActiveProducts !== 'undefined') ceoActiveProducts = p.ceoBoard; } } catch(e) { window.cloudTablePrefs = {}; } }
    async function saveCloudPrefs() { try { let theme = document.documentElement.getAttribute("data-theme"); let payload = { theme: theme, tables: window.cloudTablePrefs || {}, ceoBoard: typeof ceoActiveProducts !== 'undefined' ? ceoActiveProducts : [] }; await supabaseClient.from('app_settings').upsert({ setting_key: 'ui_prefs_v2', setting_value: payload }); } catch(e) {} }

    function initHorizontalResizer() {
        const resizer = document.getElementById('stockz-h-resizer');
        const leftTable = document.getElementById('fgiTableWrap');
        const rightTable = document.getElementById('rawTableContainer') || document.getElementById('invTableWrap');
        if (!resizer || !leftTable || !rightTable) return;

        let isResizing = false;
        let startX = 0, startWidth = 0;

        // Reset rigid heights that might have carried from v-resizer logic
        leftTable.style.minHeight = '0';
        leftTable.style.height = 'auto';
        rightTable.style.minHeight = '0';
        rightTable.style.height = 'auto';

        // Set minimum widths
        leftTable.style.minWidth = '200px';
        rightTable.style.minWidth = '200px';

        // Load saved flex-basis or width
        const savedBasis = localStorage.getItem('stockzLeftWidth');
        if (savedBasis) {
            leftTable.style.flex = `0 0 ${savedBasis}`;
        }

        resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            startX = e.clientX;
            startWidth = leftTable.getBoundingClientRect().width;
            document.body.style.cursor = 'col-resize';
            resizer.classList.add('dragging');
            e.preventDefault();
            
            document.addEventListener('mousemove', doNeoResizeH);
            document.addEventListener('mouseup', stopNeoResizeH);
        });

        function doNeoResizeH(e) {
            if (!isResizing) return;
            
            const delta = e.clientX - startX;
            let newWidth = startWidth + delta;
            
            const containerRect = leftTable.parentElement.getBoundingClientRect();
            // Need to account for gap and resizer in container width
            const availableWidth = containerRect.width - resizer.offsetWidth - 15; 
            
            const minW = 200; 
            const maxW = availableWidth - 200; // Right table needs at least 200px
            
            if (newWidth < minW) newWidth = minW;
            if (newWidth > maxW) newWidth = maxW;

            // Convert width back to percentage for fluid resizing when window shifts
            const flexBasisPercent = (newWidth / availableWidth) * 100;
            leftTable.style.flex = `0 0 ${flexBasisPercent}%`;
            // Keep the right table filling the rest gracefully
            rightTable.style.flex = '1 1 0%';
        }

        function stopNeoResizeH() {
            if (isResizing) {
                isResizing = false;
                document.body.style.cursor = '';
                resizer.classList.remove('dragging');
                localStorage.setItem('stockzLeftWidth', leftTable.style.flexBasis);
                document.removeEventListener('mousemove', doNeoResizeH);
                document.removeEventListener('mouseup', stopNeoResizeH);
            }
        }
    }

    async function launchApp() { 
        sysLog("Booting System..."); 
        setMasterStatus("Fetching data...", "mod-working"); 
        
        setBootProgress(10, "Loading UI Preferences", "Checking local user settings and theme...");
        await loadCloudPrefs();
        
        setBootProgress(20, "Loading Paper Configurations", "Caching sizes, types, and print margins...");
        await loadPaperProfiles(); 
        
        setBootProgress(30, "Syncing Secure Ledgers", "Contacting database partitions in parallel...");
        await loadData(); 
        
        setBootProgress(90, "Assembling Interface Structure", "Configuring workspace resizers and columns...");
        initHorizontalResizer();
        
        if (typeof initTaskEngine === 'function') {
            setBootProgress(95, "Initializing Task Engine", "Configuring real-time listeners and handlers...");
            await initTaskEngine();
        }
        
        setBootProgress(100, "System Initialization Complete", "Done.");
    }

    async function executeWithButtonAction(btnIdOrElement, loadingStr, successStr, asyncCallback) {
        const btn = typeof btnIdOrElement === 'string' ? document.getElementById(btnIdOrElement) : btnIdOrElement;
        let originalText = ""; let originalBg = "";
        if(btn) {
            // RACE CONDITION FIX: Clear any pending timeout from a previous click
            if (btn._stateTimeout) {
                clearTimeout(btn._stateTimeout);
            }
            
            // If the current innerHTML isn't the loading or success string, it means the UI was 
            // freshly re-rendered by the app (e.g. switching work orders). Trust the new text!
            let currentSafeText = btn.innerHTML;
            if (currentSafeText !== loadingStr && currentSafeText !== successStr && 
                currentSafeText !== (window.safeHTML(loadingStr)) &&
                currentSafeText !== (window.safeHTML(successStr))) {
                btn.dataset.originalText = currentSafeText;
                btn.dataset.originalBg = btn.style.background || "";
            } else if (!btn.dataset.originalText) {
                btn.dataset.originalText = currentSafeText;
            }
            
            if (!btn.dataset.originalBg && btn.dataset.originalBg !== "") {
                btn.dataset.originalBg = btn.style.background || "";
            }
            
            originalText = btn.dataset.originalText;
            originalBg = btn.dataset.originalBg;

            btn.innerHTML = window.safeHTML(loadingStr); 
            btn.style.opacity = "0.6";
            btn.disabled = true;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        try {
            await asyncCallback();
            if(btn) {
                btn.innerHTML = window.safeHTML(successStr);
                btn.style.background = "#059669";
                btn.style.opacity = "1";
            }
        } catch(e) {
            if(btn) {
                let errMsg = "❌ ERROR: " + (e.message || "Failed");
                btn.innerHTML = window.safeHTML(errMsg);
                btn.style.background = "#ef4444";
                btn.style.opacity = "1";
            }
            throw e;
        } finally {
            if(btn) {
                btn._stateTimeout = setTimeout(() => {
                    btn.innerHTML = window.safeHTML(originalText);
                    btn.style.background = originalBg;
                    btn.disabled = false;
                    delete btn.dataset.originalText;
                    delete btn.dataset.originalBg;
                    delete btn._stateTimeout;
                }, 1000);
            }
        }
    }

    async function loadData(silentUpdate = false) {
        try {
            setSysProgress(10, 'working');
            if (!silentUpdate) setBootProgress(35, "Syncing Secure Ledgers", "Querying full landed costs, recipes, and storefront mappings...");
            // Header load token: taken before the fetch starts so a line event that arrives meanwhile keeps its stale mark.
            const hdrToken = typeof window.beginSalesOrderHeaderLoad === 'function' ? window.beginSalesOrderHeaderLoad() : null;
            const [lR, pR, cR, wR, sR, saleR, aliasR, socR, lblzR, rateR, hdrR] = await Promise.all([ 
                supabaseClient.from('full_landed_costs').select('*').order('created_at', { ascending: false }), 
                supabaseClient.from('product_recipes').select('*'), 
                supabaseClient.from('inventory_consumption').select('*'), 
                supabaseClient.from('work_orders').select('*'), 
                supabaseClient.from('production_sops').select('*'),
                window.fetchAllSalesLedgerRows(supabaseClient), // keyset-paged full load (no 1000-row max_rows truncation)
                supabaseClient.from('storefront_aliases').select('*'),
                supabaseClient.from('socialz_audience').select('*'),
                supabaseClient.from('label_designs').select('*'),
                // Soft-fail (never in the throw list below): a missing or unreadable rate table must not stop the app opening.
                (async () => { try { return await supabaseClient.from('channel_fee_rates').select('*').order('effective_from', { ascending: false }); } catch (rateErr) { return { data: null, error: rateErr }; } })(),
                // Soft-fail like the rate query: a missing or unreadable header table must not stop the app opening.
                (async () => { try { if (typeof window.fetchAllSalesOrderHeaders !== 'function') return { data: null, error: new Error('header loader unavailable') }; return await window.fetchAllSalesOrderHeaders(supabaseClient); } catch (hdrErr) { return { data: null, error: hdrErr }; } })()
            ]);
            // Fee rates: sets window.channelFeeRatesDB / window.channelFeeRatesStatus; the engine falls back to its built-in rates.
            if (typeof window.applyChannelFeeRatesResult === 'function') window.applyChannelFeeRatesResult(rateR);
            if (rateR && rateR.error) { console.warn('Channel fee rates unavailable, built-in rates in use.'); sysLog('Fee rate table unavailable, built-in rates in use.'); }
            // Order headers (sales_orders): applied before salesDB is set; the engine uses the ledger lines when status is not 'ok'. Never in the throw list.
            if (typeof window.applySalesOrderHeadersResult === 'function') {
                const hdrApplied = window.applySalesOrderHeadersResult(hdrR, hdrToken);
                if (hdrApplied && hdrApplied.status === 'error') { console.warn('Order headers unavailable, ledger lines in use.'); sysLog('Order header table unavailable, ledger lines in use.'); }
            }
            
            if (!silentUpdate) setBootProgress(50, "Parsing Ledger Payloads", "Validating schema integrity and mapping landed costs...");
            if (lR.error) throw new Error(lR.error.message); if (pR.error) throw new Error(pR.error.message); 
            if (wR.error) throw new Error(wR.error.message); if (sR.error) throw new Error(sR.error.message);
            if (saleR.error) throw new Error(saleR.error.message); if (aliasR.error) throw new Error(aliasR.error.message);
            if (lblzR && lblzR.error) throw new Error(lblzR.error.message);
            if (socR && socR.error) { console.warn("SOCIALZ DB Warning:", socR.error.message); }
            if (socR && socR.data && typeof initSocialzData === 'function') { initSocialzData(socR.data); }
            
            setSysProgress(30, 'working');
            if (lR.data && lR.data.length > 0) { finalResults = mapToUI(lR.data); if (!simpleColsInitialized) { Object.keys(finalResults[0]).forEach(k => { if (k !== '_RowKey' && !defaultVisibleSimpleCols.has(k)) hiddenSimpleCols.add(k); }); simpleColsInitialized = true; } buildCatalogCache(); renderColToggles(); renderActiveTable(); setMasterStatus("Connected.", "mod-success"); document.getElementById('btnCalcWrapper').style.display = 'flex'; setTimeout(() => { const sm = document.getElementById('statusMaster'); if(sm) sm.style.display = 'none'; }, 3000); } else { setMasterStatus("Database empty.", "status-idle"); document.getElementById('results').innerHTML = window.safeHTML("<p>No data.</p>"); document.getElementById('simpleResults').innerHTML = window.safeHTML("<p>No data.</p>"); }
            
            setSysProgress(50, 'working'); inventoryDB = {}; 
            if (!silentUpdate) setBootProgress(60, "Caching Inventory States", "Re-building local inventoryDB from consumption logs...");
            if (cR.data) { 
                cR.data.forEach(r => {
                    let keys = window.uuidToAllNamesMap && r.item_uuid && window.uuidToAllNamesMap[r.item_uuid] ? window.uuidToAllNamesMap[r.item_uuid] : [r.item_key];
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

            setSysProgress(70, 'working'); 
            if (!silentUpdate) setBootProgress(70, "Compiling Formulas & COGS", "Structuring raw materials, labor, and subassemblies...");
            if (pR.data) { 
                productsDB = {}; laborDB = {}; pricingDB = {}; isSubassemblyDB = {};
                pR.data.forEach(r => { 
                    try { 
                        // Map the UUID back to the human-readable product name for internal DBs
                        let mappedName = r.product_name;
                        if (r.product_item_uuid && window.uuidToNameMap) {
                            let rawMapped = window.uuidToNameMap[r.product_item_uuid];
                            if (rawMapped) {
                                mappedName = rawMapped.replace('RECIPE:::', '');
                            }
                        }

                        // Attach the new columns directly to the components array object
                        // so the Master Engine can find them!
                        let rawComps = r.components || [];
                        let comps = [];
                        rawComps.forEach(c => {
                            let converted = { ...c };
                            if (converted.item_uuid && window.uuidToNameMap) {
                                let mappedKey = window.uuidToNameMap[converted.item_uuid];
                                if (mappedKey) converted.item_key = mappedKey;
                                else converted.item_key = converted.item_uuid; // Fallback to raw UUID if missing
                            }
                            comps.push(converted);
                        });
                        comps.msrp = parseFloat(r.msrp) || 0;
                        comps.is_subassembly = !!r.is_subassembly;
                        comps.affiliate_pct = parseFloat(r.affiliate_pct) || 0;
                        comps.warranty_pct = parseFloat(r.warranty_pct) || 0;
                        comps.is_3d_print = !!r.is_3d_print;
                        comps.is_label = !!r.is_label;
                        comps.label_emoji = r.label_emoji || '';
                        comps.print_time_mins = parseFloat(r.print_time_mins) || 0;
                        comps.print_grams = parseFloat(r.print_grams) || 0;
                        
                        // Handle filament_item_uuid back to key string
                        let fKey = r.filament_item_key || "";
                        if (r.filament_item_uuid && window.uuidToNameMap && window.uuidToNameMap[r.filament_item_uuid]) {
                            fKey = window.uuidToNameMap[r.filament_item_uuid].replace('RECIPE:::', '');
                        }
                        comps.filament_item_key = fKey;
                        
                        if (mappedName) {
                            productsDB[mappedName] = comps; 
                            laborDB[mappedName] = { time: parseFloat(r.labor_time_mins) || 0, rate: parseFloat(r.labor_rate_hr) || 0 }; 
                            pricingDB[mappedName] = { msrp: parseFloat(r.msrp) || 0, wholesale: parseFloat(r.wholesale_price) || 0 };
                            isSubassemblyDB[mappedName] = !!r.is_subassembly;
                        }
                    } catch(e){} 
                }); 
            }
            
            if (!silentUpdate) setBootProgress(80, "Indexing Storefronts & SOPs", "Structuring storefront aliases and SOP version trees...");
            
            // --- MASTER FORENSIC UUID DECODER ---
            // Rehydrates the string names back into the raw DB row objects 
            // so the entire UI can continue functioning natively without a rewrite!
            const mapUUID = (arr, uuidCol, stringCol, prefix = '') => {
                if(!arr) return arr;
                arr.forEach(row => {
                    if(row[uuidCol] && window.uuidToNameMap) {
                        let mappedName = window.uuidToNameMap[row[uuidCol]];
                        if(mappedName) {
                            if(prefix && mappedName.startsWith(prefix)) {
                                row[stringCol] = mappedName.replace(prefix, '');
                            } else {
                                row[stringCol] = mappedName;
                            }
                        }
                    }
                });
                return arr;
            };

            if (wR.data) wR.data = mapUUID(wR.data, 'product_item_uuid', 'product_name', 'RECIPE:::');
            if (saleR.data) saleR.data = mapUUID(saleR.data, 'recipe_item_uuid', 'internal_recipe_name', 'RECIPE:::');
            if (aliasR.data) aliasR.data = mapUUID(aliasR.data, 'recipe_item_uuid', 'internal_recipe_name', 'RECIPE:::');
            if (sR.data) sR.data = mapUUID(sR.data, 'product_item_uuid', 'product_name', 'RECIPE:::');
            
            workOrdersDB = wR.sort_order ? wR.data : (wR.data || []);
            // The selected work order keeps its own copy: merge the freshly loaded row into it (same rule as the live
            // feed, pending local step clicks kept) so it is not left detached from the list. A failure leaves the list as loaded.
            try {
                if (currentWO && window.NeoRealtimeSync && typeof window.NeoRealtimeSync.reconcileSelected === 'function') {
                    const freshIdx = workOrdersDB.findIndex(r => String(r.wo_id) === String(currentWO.wo_id));
                    if (freshIdx !== -1 && workOrdersDB[freshIdx] !== currentWO) {
                        const merged = window.NeoRealtimeSync.reconcileSelected(currentWO, workOrdersDB[freshIdx], window.neoWoPending, Date.now());
                        workOrdersDB[freshIdx] = currentWO;
                        if (merged.unreadable) sysLog('A reloaded work order had an unreadable step block; kept the local copy.', true);
                    }
                }
            } catch (mergeErr) { console.warn('[loadData] Selected work order merge skipped:', mergeErr && mergeErr.message ? mergeErr.message : mergeErr); }
            if(window.cloudTablePrefs.woOrder && window.cloudTablePrefs.woOrder.length > 0) { 
                workOrdersDB.sort((a,b) => { 
                    let iA = window.cloudTablePrefs.woOrder.indexOf(a.wo_id); 
                    let iB = window.cloudTablePrefs.woOrder.indexOf(b.wo_id); 
                    if(iA===-1) iA=9999; if(iB===-1) iB=9999; return iA - iB; 
                }); 
            }
            
            // Apply Print Queue order
            if(window.cloudTablePrefs.printOrder && window.cloudTablePrefs.printOrder.length > 0) {
                printQueueDB.sort((a,b) => {
                    let iA = window.cloudTablePrefs.printOrder.indexOf(a.id);
                    let iB = window.cloudTablePrefs.printOrder.indexOf(b.id);
                    if(iA===-1) iA=9999; if(iB===-1) iB=9999; return iA - iB;
                });
            }

            salesDB = saleR.data || [];
            window.neoLedgerLoadedAt = Date.now(); // realtime catch-up (refreshSalesLedger) only runs after this stamp
            if (typeof window.computeLedgerFingerprint === 'function') window.neoLedgerFingerprint = window.computeLedgerFingerprint(salesDB);
            aliasDB = {};
            window.aliasDB = aliasDB;
            window.aliasMetadataDB = {};
            if (aliasR.data) { 
                aliasR.data.forEach(a => { 
                    let mappedName = undefined;
                    if (a.recipe_item_uuid && window.uuidToNameMap) {
                        let rawMapped = window.uuidToNameMap[a.recipe_item_uuid];
                        if (rawMapped) mappedName = rawMapped.replace('RECIPE:::', '');
                    }
                    const uniqueKey = a.shopify_sku || a.product_sku;
                    aliasDB[uniqueKey] = mappedName; 
                    window.aliasMetadataDB[uniqueKey] = {
                        barcode_value: a.barcode_value || null,
                        is_shopify_synced: !!a.is_shopify_synced,
                        is_primary: !!a.is_primary,
                        platform: a.platform || (a.is_shopify_synced ? 'Shopify Webhook' : 'Local Emulator'),
                        shopify_sku: a.shopify_sku || null,
                        product_sku: a.product_sku || null
                    };
                    // Map legacy non-unique product_sku as a memory-only fallback just in case old code queries it
                    if (a.product_sku && a.product_sku !== uniqueKey) {
                        aliasDB[a.product_sku] = mappedName;
                        window.aliasMetadataDB[a.product_sku] = {
                            ...window.aliasMetadataDB[uniqueKey],
                            is_memory_only: true
                        };
                    }
                }); 
                
                // Rebuild barcodz cache on data reload
                if (typeof buildBarcodzCache === 'function') {
                    buildBarcodzCache();
                }

                // Run background auto-healing check for recipe barcodes
                if (typeof window.autoHealAllRecipes === 'function') {
                    window.autoHealAllRecipes();
                }
            }

            sopsDB = {};
            if (sR.data) { sR.data.forEach(r => { try { sopsDB[r.product_name] = (typeof r.steps === 'string') ? JSON.parse(r.steps) : (r.steps || []); } catch(e) { sopsDB[r.product_name] = []; } }); }

            // RECIPE MANAGER SCANNER
            window.hasRecipeOrphans = false;
            if (typeof catalogCache !== 'undefined' && typeof productsDB !== 'undefined') {
                Object.keys(productsDB).forEach(pName => {
                    let comps = productsDB[pName] || [];
                    comps.forEach(x => {
                        let k = String(x.item_key||x.di_item_id||x.name);
                        if (!k.startsWith('RECIPE:::') && !k.startsWith('BARCODE_LABEL:::') && !catalogCache[k]) {
                            window.hasRecipeOrphans = true;
                        }
                    });
                });
            }
            
            // STOREFRONT SKU SCANNER
            if (typeof window.scanOrphanStorefrontSKUs === 'function') {
                window.scanOrphanStorefrontSKUs();
            }

            if (lblzR && lblzR.data && typeof loadLabelzData === 'function') {
                loadLabelzData(lblzR.data);
            }

            if (!silentUpdate) setBootProgress(85, "Rendering Workspace Views", "Building stockpilez, makerz, fulfillz, and sales grids...");

            renderProductList(); populateDropdowns(); renderInventoryTable(); renderWOList(); renderActiveTable(); renderSalesTable(); renderAnalyticsDashboard(); renderAliasManager(); 
            if (typeof updateHubStats === 'function') updateHubStats();
            
            if (!silentUpdate) {
                let savedTab = sessionStorage.getItem('activeTab') || 'stockpilez';
                switchTab(savedTab, true);
                if (window.hasRecipeOrphans && typeof window.openRecipeManager === 'function') {
                    setTimeout(() => { window.openRecipeManager(); }, 1000);
                }
            }

            const savedVer = localStorage.getItem('NEOGLEAMZ_VER');
            const currentVer = typeof NEOGLEAMZ_VERSION !== 'undefined' ? NEOGLEAMZ_VERSION : "Unknown";
            if (savedVer && savedVer !== currentVer) {
                sysLog(`System Updated: ${savedVer} ➝ ${currentVer}`);
            }
            localStorage.setItem('NEOGLEAMZ_VER', currentVer);
            
            setSysProgress(100, 'success'); sysLog("System Ready " + currentVer + "."); setTimeout(() => setSysProgress(0, 'working'), 3000);
            window.dispatchEvent(new CustomEvent('neogleamz:ledger-loaded')); // clears the live-sync "load error" notice
            return { ok: true };
        } catch (err) {
            setSysProgress(100, 'error'); sysLog(err.message, true); setMasterStatus("❌ Error.", "mod-error");
            // Fixed reason code only: the error text stays in the system log, never on the live-sync label.
            window.dispatchEvent(new CustomEvent('neogleamz:ledger-load-failed', { detail: { reason: 'load-data' } }));
            return { ok: false };
        }
    }

    function switchTab(tabId, isInit = false) { 
        sessionStorage.setItem('activeTab', tabId);
        let target = document.getElementById(tabId + '-tab');
        if (!target) return console.warn(`Tab ${tabId} not found.`);

        document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active')); 
    	document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active')); 
    	
        const btns = document.querySelectorAll('.tab-btn');
        btns.forEach(b => { if((b.getAttribute('onclick') || b.getAttribute('data-click') || '').includes(tabId)) b.classList.add('active'); });

    	target.classList.add('active'); sysLog(`Switched to ${tabId}.`); 
        
        if (typeof hideAllExecutivePanes === 'function') hideAllExecutivePanes();
        
        if (tabId === 'stockpilez') { if(typeof showInventoryPane === 'function') showInventoryPane(isInit ? (sessionStorage.getItem('activeInvPane') || 'hub') : 'hub'); }
        if (tabId === 'makerz') { if(typeof showProductionPane === 'function') showProductionPane(isInit ? (sessionStorage.getItem('activeProdPane') || 'hub') : 'hub'); }
        if (tabId === 'revenuez') { if(typeof showSalezPane === 'function') showSalezPane(isInit ? (sessionStorage.getItem('activeSalezPane') || 'hub') : 'hub'); }
        if (tabId === 'nexuz') { if(typeof showNexlPane === 'function') showNexlPane(isInit ? (sessionStorage.getItem('activeNexlPane') || 'hub') : 'hub'); }
        if (tabId === 'fulfillz') { if(typeof showFulfillzPane === 'function') showFulfillzPane(isInit ? (sessionStorage.getItem('activeFulfillzPane') || 'hub') : 'hub'); }
        if (tabId === 'socialz') { if(typeof showSocialzPane === 'function') showSocialzPane('roster'); }

    	if (tabId === 'ceo') { if(typeof renderCeoTerminal === 'function') renderCeoTerminal(); }
    }

    // --- AUTHORITATIVE HUB TRANSITIONS (UEV 2.2) ---
    // --- REDUNDANT LOGIC VAPORIZED ---

    function showInventoryPane(paneId) {
        sessionStorage.setItem('activeInvPane', paneId);
        hideAllExecutivePanes();
        if (paneId === 'hub') {
            document.getElementById('stockpilezHubLanding').style.setProperty('display', 'flex', 'important');
        } else {
            const mapper = { 'pipeline': 'panePipeline', 'simple': 'paneSimple', 'inventory': 'paneInventory' };
            const pane = document.getElementById(mapper[paneId]);
            if (pane) pane.style.setProperty('display', 'flex', 'important');
            if (paneId == 'pipeline') renderLedgerView(false, 'results');
            if (paneId === 'simple') { renderColToggles(); renderLedgerView(true, 'simpleResults'); }
            if (paneId === 'inventory') renderInventoryTable();
        }
        if (typeof updateHubStats === 'function') updateHubStats();
    }

    function showSalezPane(paneId) {
        sessionStorage.setItem('activeSalezPane', paneId);
        hideAllExecutivePanes();
        if (paneId === 'hub') {
            document.getElementById('revenuezHubLanding').style.setProperty('display', 'flex', 'important');
        } else {
            const pane = document.getElementById('paneSalez' + paneId.charAt(0).toUpperCase() + paneId.slice(1));
            if (pane) pane.style.setProperty('display', 'flex', 'important');
            if (paneId === 'bridge') renderSalesTable();
            // Stale-while-revalidate: paint from memory now, then a debounced sales-only refetch (30 s min gap).
            if (paneId === 'bridge' && window.NeoRealtimeSync && typeof window.NeoRealtimeSync.requestCatchUp === 'function') window.NeoRealtimeSync.requestCatchUp('orderz-open');
            if (paneId === 'analyticz') renderAnalyticsDashboard();
            if (paneId === 'commandz') renderCeoTerminal();
        }
        if (typeof updateHubStats === 'function') updateHubStats();
    }

    function showProductionPane(paneId) {
        sessionStorage.setItem('activeProdPane', paneId);
        hideAllExecutivePanes();
        if (paneId === 'hub') {
            document.getElementById('makerzHubLanding').style.setProperty('display', 'flex', 'important');
        } else {
            const mapping = { 'builder': 'paneProdBuilder', 'production': 'paneProdControl', 'print': 'paneProdPrint' };
            const pane = document.getElementById(mapping[paneId]);
            if (pane) pane.style.setProperty('display', 'flex', 'important');
            if (paneId === 'builder') { if(typeof renderProductList === 'function') renderProductList(); }
            if (paneId === 'production') { if(typeof renderProductionDashboard === 'function') renderProductionDashboard(); }
            if (paneId === 'print') { if(typeof refreshPrintQueue === 'function') refreshPrintQueue(); }
        }
        if (typeof updateHubStats === 'function') updateHubStats();
    }

    function showFulfillzPane(paneId) {
        sessionStorage.setItem('activeFulfillzPane', paneId);
        document.getElementById('fulfillzLanding').style.setProperty('display', 'none', 'important');
        if(document.getElementById('paneFulfillzPackerz')) document.getElementById('paneFulfillzPackerz').style.setProperty('display', 'none', 'important');
        if(document.getElementById('paneFulfillzBarcodz')) document.getElementById('paneFulfillzBarcodz').style.setProperty('display', 'none', 'important');
        if(document.getElementById('paneFulfillzLabelz')) document.getElementById('paneFulfillzLabelz').style.setProperty('display', 'none', 'important');
        
        if (paneId === 'hub') {
            document.getElementById('fulfillzLanding').style.setProperty('display', 'flex', 'important');
        } else {
            const mapping = { 'packerz': 'paneFulfillzPackerz', 'barcodz': 'paneFulfillzBarcodz', 'labelz': 'paneFulfillzLabelz' };
            if(mapping[paneId] && document.getElementById(mapping[paneId])) {
                document.getElementById(mapping[paneId]).style.setProperty('display', 'flex', 'important');
                if(paneId === 'packerz' && typeof fetchUnfulfilledOrders === 'function') setTimeout(fetchUnfulfilledOrders, 100);
                if(paneId === 'barcodz' && typeof renderBarcodzGrid === 'function') setTimeout(renderBarcodzGrid, 100);
                if(paneId === 'labelz' && typeof initLabelzPane === 'function') setTimeout(initLabelzPane, 100);
            }
        }
        sysLog(`Loaded FULFILLZ Console: ${paneId}`);
    }

    function showNexlPane(paneId) {
        sessionStorage.setItem('activeNexlPane', paneId);
        hideAllExecutivePanes();
        if (paneId === 'hub') {
            document.getElementById('nexlHubLanding').style.setProperty('display', 'flex', 'important');
        } else {
            const mapping = { 'importz': 'paneNexlImportz', 'salez': 'paneNexlSalez', 'brainz': 'paneNexlBrainz' };
            const pane = document.getElementById(mapping[paneId]);
            if (pane) pane.style.setProperty('display', 'flex', 'important');
        }
        if (typeof updateHubStats === 'function') updateHubStats();
        sysLog(`Loaded NEXUZ Console: ${paneId}`);
        if(paneId === 'salez' && typeof renderAliasManager === 'function') renderAliasManager();
        if(paneId === 'salez' && typeof window.fetchWebhookLogs === 'function') window.fetchWebhookLogs({ silent: true });
        if(paneId === 'brainz' && typeof window.fetchSqlBackups === 'function') window.fetchSqlBackups();
    }

    // --- SKU ALIAS MANAGER Logic ---
    function renderAliasManager() {
        const list = document.getElementById('aliasManagerList');
        if(!list || typeof aliasDB === 'undefined') return;
        // HTML-attribute escape for database text placed in data-sku / value / placeholder (no backslash; the browser decodes it on getAttribute)
        const aliasAttrEsc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const search = document.getElementById('skuAliasSearch')?.value.toLowerCase() || "";
        
        // 1. Manage sub-tab selection styles and orphan count badge
        const tabActive = document.getElementById('aliasTabActive');
        const tabOrphans = document.getElementById('aliasTabOrphans');
        const orphansBadge = document.getElementById('aliasOrphansBadge');
        
        const orphanCount = (window.orphanSKUs || []).length;
        if (orphansBadge) {
            if (orphanCount > 0) {
                orphansBadge.innerText = orphanCount;
                orphansBadge.style.display = 'inline-block';
            } else {
                orphansBadge.style.display = 'none';
            }
        }
        
        if (window.activeAliasManagerTab === 'orphans') {
            if (tabActive) { tabActive.className = "tab-btn"; tabActive.style.background = "transparent"; tabActive.style.borderColor = "rgba(255,255,255,0.1)"; tabActive.style.color = "var(--text-muted)"; }
            if (tabOrphans) { tabOrphans.className = "tab-btn active"; tabOrphans.style.background = "rgba(239, 68, 68, 0.15)"; tabOrphans.style.borderColor = "#ef4444"; tabOrphans.style.color = "#ef4444"; }
        } else {
            if (tabActive) { tabActive.className = "tab-btn active"; tabActive.style.background = "rgba(139, 92, 246, 0.15)"; tabActive.style.borderColor = "#8b5cf6"; tabActive.style.color = "#c084fc"; }
            if (tabOrphans) { tabOrphans.className = "tab-btn"; tabOrphans.style.background = "transparent"; tabOrphans.style.borderColor = "rgba(255,255,255,0.1)"; tabOrphans.style.color = "var(--text-muted)"; }
        }
        
        let h = "";
        
        if (window.activeAliasManagerTab === 'orphans') {
            // Render unmapped / orphaned storefront SKUs!
            let listOrphans = window.orphanSKUs || [];
            if (search) listOrphans = listOrphans.filter(sku => sku.toLowerCase().includes(search));
            
            if (listOrphans.length === 0) {
                h = `<div style="padding:20px; text-align:center; font-size:11px; color:#10b981; font-weight:bold; font-family:sans-serif;">✨ ZERO UNMAPPED SKUS DETECTED!</div>`;
            } else {
                // Populate all recipes dropdown options once to be highly efficient
                let recipeOptions = `<option value="">-- SELECT TARGET RECIPE --</option>`;
                if (typeof productsDB !== 'undefined') {
                    let sortedProducts = Object.keys(productsDB).sort((a, b) => {
                        let oa = productsDB[a]?.is_3d_print ? 3 : (productsDB[a]?.is_label ? 4 : (isSubassemblyDB[a] ? 2 : 1));
                        let ob = productsDB[b]?.is_3d_print ? 3 : (productsDB[b]?.is_label ? 4 : (isSubassemblyDB[b] ? 2 : 1));
                        return oa !== ob ? oa - ob : a.localeCompare(b);
                    });
                    
                    let retailOpts = "";
                    let subOpts = "";
                    let printOpts = "";
                    let labelOpts = "";
                    
                    sortedProducts.forEach(p => {
                        let pData = productsDB[p] || {};
                        let emoji = pData.is_3d_print ? '🖨️' : (pData.is_label ? (pData.label_emoji || '🏷️') : (isSubassemblyDB[p] ? '⚙️' : '📦'));
                        let optHtml = `<option value="${p.replace(/"/g, '&quot;')}">${emoji} ${p}</option>`;
                        if (pData.is_3d_print) printOpts += optHtml;
                        else if (pData.is_label) labelOpts += optHtml;
                        else if (isSubassemblyDB[p]) subOpts += optHtml;
                        else retailOpts += optHtml;
                    });
                    
                    if (retailOpts) recipeOptions += `<optgroup label="📦 RETAIL PRODUCTS">${retailOpts}</optgroup>`;
                    if (subOpts) recipeOptions += `<optgroup label="⚙️ SUB-ASSEMBLIES">${subOpts}</optgroup>`;
                    if (printOpts) recipeOptions += `<optgroup label="🖨️ 3D PRINTS">${printOpts}</optgroup>`;
                    if (labelOpts) recipeOptions += `<optgroup label="🏷️ CUSTOM LABELS">${labelOpts}</optgroup>`;
                }
                
                listOrphans.forEach(sku => {
                const metadata = window.aliasMetadataDB[sku] || {};
                let keyStr = String(sku);
                let displayTitle = metadata.product_sku || keyStr;
                let selectId = `orphanSelect_${keyStr.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
                h += `<div style="display:flex; flex-direction:column; gap:8px; padding:10px 14px; background:rgba(239, 68, 68, 0.05); border:1px solid rgba(239, 68, 68, 0.2); border-left:4px solid #ef4444; border-radius:6px; margin-bottom:6px; width:100%; box-sizing:border-box;">
                    <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                        <span style="font-family:'Outfit', sans-serif; font-size:13px; font-weight:700; color:#f8fafc; word-break:break-word; line-height:1.2;">${displayTitle}</span>
                        <span style="font-size:9px; font-weight:900; background:rgba(239, 68, 68, 0.15); color:#fca5a5; padding:2px 6px; border-radius:4px; text-transform:uppercase; letter-spacing:0.5px;">Orphan</span>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; width:100%;">
                        <select id="${selectId}" style="flex:1; padding:6px; font-size:11px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:white; font-family:sans-serif; outline:none; height:30px;">
                            ${recipeOptions}
                        </select>
                        <button class="btn-green-neon" data-click="click_resolveOrphanSKUMapping" data-sku="${aliasAttrEsc(sku)}" data-select-id="${selectId}" style="padding:6px 12px; font-size:10px; font-weight:900; border-radius:4px; cursor:pointer; width:auto !important; max-width:80px; height:30px; text-transform:uppercase; display:flex; align-items:center; justify-content:center;">MAP</button>
                    </div>
                </div>`;
            });
            }
        } else {
            // Group active mappings by internal recipe name
            const grouped = {};
            Object.entries(aliasDB).forEach(([sku, recipe]) => {
                if (recipe && (typeof productsDB === 'undefined' || productsDB[recipe])) {
                    if (!grouped[recipe]) grouped[recipe] = [];
                    grouped[recipe].push(sku);
                }
            });
            
            let recipeKeys = Object.keys(grouped);
            if (search) {
                recipeKeys = recipeKeys.filter(recipe => {
                    const matchesRecipe = recipe.toLowerCase().includes(search);
                    const matchesAlias = grouped[recipe].some(sku => sku.toLowerCase().includes(search));
                    return matchesRecipe || matchesAlias;
                });
            }
            recipeKeys.sort();
            
            if (recipeKeys.length === 0) {
                h = `<div style="padding:10px; text-align:center; font-size:10px; color:var(--text-muted);">No mappings found.</div>`;
            } else {
                recipeKeys.forEach(recipeName => {
                    const activeSku = window.getItemSKUValue(recipeName);
                    const activeBarcode = window.getItemBarcodeValue(recipeName);
                    const isExpanded = window.expandedAliasSkus ? window.expandedAliasSkus.has(recipeName) : false;
                    
                    let aliasesHtml = "";
                    grouped[recipeName].forEach(sku => {
                        const metadata = window.aliasMetadataDB[sku] || {};
                        if (metadata.is_memory_only) return;
                        const isPrimary = !!metadata.is_primary;
                        const barcodeVal = metadata.barcode_value || "";
                        const isSynced = !!metadata.is_shopify_synced;
                        
                        let resolvedAliasSku = metadata.shopify_sku || sku;
                        let resolvedAliasBarcode = barcodeVal || "None";
                        let matchType = metadata.platform || (isSynced ? 'Shopify Webhook' : 'Local Emulator');
                        let isShopifyMatch = !!metadata.shopify_sku;

                        if (isSynced) {
                            resolvedAliasSku = metadata.shopify_sku || sku;
                            resolvedAliasBarcode = barcodeVal || "None";
                        } else {
                            const shopifyMatch = typeof window.findShopifyVariantForAlias === 'function' ? window.findShopifyVariantForAlias(sku) : null;

                            if (metadata.matched_shopify_sku) {
                                resolvedAliasSku = metadata.matched_shopify_sku;
                                resolvedAliasBarcode = metadata.barcode_value || "None";
                                matchType = "Shopify Match";
                                isShopifyMatch = true;
                            } else if (shopifyMatch) {
                                resolvedAliasSku = shopifyMatch.sku;
                                resolvedAliasBarcode = shopifyMatch.barcode;
                                matchType = "Shopify Match";
                                isShopifyMatch = true;
                            } else {
                                // Fall back to local emulator values for the specific alias name
                                const aliasFallbackBC = typeof window.getDeterministic9DigitHash === 'function' ? window.getDeterministic9DigitHash(sku) : '';
                                let aliasFallbackSku = '';
                                const isFormattedSku = (str) => {
                                    if (!str) return false;
                                    const clean = str.trim();
                                    return clean.startsWith('NG-') || clean.startsWith('NGZ-') || (clean.length > 3 && !clean.includes(' ') && clean.includes('-'));
                                };
                                if (isFormattedSku(sku)) {
                                    aliasFallbackSku = sku;
                                } else if (typeof window.getDeterministic9DigitHash === 'function') {
                                    const hash4 = String(1000 + (Math.abs(parseInt(aliasFallbackBC, 10)) % 9000));
                                    const nameChunk = sku.trim().substring(0, 13).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
                                    aliasFallbackSku = `NG-${hash4}-${nameChunk}`;
                                }
                                resolvedAliasSku = aliasFallbackSku;
                                resolvedAliasBarcode = barcodeVal || aliasFallbackBC;
                                matchType = "Local Emulator";
                            }
                        }

                        aliasesHtml += `
                        <div style="display:flex; align-items:center; gap:8px; background:rgba(0,0,0,0.15); padding:6px 10px; border-radius:6px; border:1px solid rgba(255,255,255,0.02); margin-bottom:4px; flex-wrap:wrap; width:100%; box-sizing:border-box; border-left: 3px solid ${isPrimary ? '#10b981' : (isShopifyMatch ? 'rgba(16, 185, 129, 0.25)' : '#4b5563')};">
                            <!-- Primary Alias Selection Button -->
                            <button title="Set as Primary Spool Target" data-click="click_togglePrimaryAliasMapping" data-sku="${aliasAttrEsc(sku)}" style="width: auto !important; cursor:pointer; font-size:8px; padding:4px 8px; border-radius:4px; font-weight:900; height:24px; margin:0 4px 0 0; line-height:1; display:flex; align-items:center; justify-content:center; transition: all 0.2s ease; ${isPrimary ? 'background:#10b981 !important; border:1px solid #10b981 !important; color:#000000 !important;' : 'background:rgba(234,179,8,0.15) !important; border:1px solid #eab308 !important; color:#eab308 !important;'};">${isPrimary ? 'LINKED' : 'LINK'}</button>
                            
                            <!-- Storefront SKU name and Resolved SKU/Barcode -->
                            <div style="flex:1; min-width:140px; display:flex; flex-direction:column; gap:2px;">
                                <span style="font-family:'Outfit', sans-serif; font-size:11px; font-weight:700; color:#f8fafc; word-break:break-word;">${metadata.product_sku || sku}</span>
                                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                    <span style="font-family:'JetBrains Mono', monospace; font-size:9px; color:#94a3b8; background:rgba(255,255,255,0.03); padding:1px 4px; border-radius:3px;">SKU: <span style="color:#f8fafc;">${metadata.shopify_sku || metadata.product_sku || sku}</span></span>
                                    <span style="font-family:'JetBrains Mono', monospace; font-size:9px; color:#f97316; background:rgba(249,115,22,0.03); padding:1px 4px; border-radius:3px;">BC: <span style="color:#f97316;">${resolvedAliasBarcode}</span></span>
                                    <span style="font-size:8px; font-weight:900; color:${isShopifyMatch ? '#34d399' : '#64748b'}; text-transform:uppercase; letter-spacing:0.3px;">(${matchType})</span>
                                </div>
                            </div>

                            <!-- Barcode input and Save -->
                            <div style="display:flex; align-items:center; gap:4px; width:220px; max-width:100%;">
                                <span style="font-size:9px; color:var(--text-muted); font-weight:bold; text-transform:uppercase; margin-right:2px;">BC:</span>
                                <input type="text" id="aliasBarcodeVal_${sku.replace(/[^a-zA-Z0-9_-]/g, '_')}" value="${aliasAttrEsc(barcodeVal)}" data-keydown="keydown_enter_saveAliasBarcode" data-sku="${aliasAttrEsc(sku)}" style="flex:1; padding:4px 6px; font-size:10px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:#f8fafc; font-family:'JetBrains Mono', monospace; outline:none; height:24px;" placeholder="${aliasAttrEsc(resolvedAliasBarcode)}">
                                <button class="btn-green-neon" data-click="click_saveAliasBarcode" data-sku="${aliasAttrEsc(sku)}" style="padding:4px 8px; font-size:8px; font-weight:900; border-radius:4px; cursor:pointer; width:auto !important; height:24px; display:flex; align-items:center; justify-content:center;">SAVE</button>
                            </div>

                            <!-- Unlink Button -->
                            <button title="Remove Mapping" class="btn-unlink-alias" data-click="click_removeAliasMapping" data-sku="${aliasAttrEsc(sku)}" style="width: auto !important; cursor:pointer; font-size:8px; padding:4px 8px; border-radius:4px; font-weight:900; height:24px; margin:0; line-height:1; display:flex; align-items:center; justify-content:center;">UNMAP</button>
                        </div>`;
                    });

                    
                    const fallbackBarcode = typeof window.getDeterministic9DigitHash === 'function' ? window.getDeterministic9DigitHash(recipeName) : '';
                    let fallbackSku = '';
                    if (typeof window.getDeterministic9DigitHash === 'function') {
                        const hash4 = String(1000 + (Math.abs(parseInt(fallbackBarcode, 10)) % 9000));
                        const nameChunk = recipeName.trim().substring(0, 13).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
                        fallbackSku = `NG-${hash4}-${nameChunk}`;
                    }

                    h += `<div style="display:flex; flex-direction:column; flex-shrink:0; background:rgba(0,0,0,0.25); border:1px solid rgba(45, 212, 191, 0.2); border-left:4px solid #f97316; border-radius:8px; margin-bottom:6px; width:100%; box-sizing:border-box; overflow:hidden;">
                        <!-- Card Header (Toggle Expansion on Click) -->
                        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; gap:12px; cursor:pointer; user-select:none;" data-click="click_toggleAliasCardExpand" data-sku="${aliasAttrEsc(recipeName)}">
                            <div style="display:flex; align-items:center; gap:6px; flex:1; min-width:0;">
                                <div style="display:flex; flex-direction:column; gap:2px; flex:1; min-width:0;">
                                    <div style="display:flex; align-items:baseline; gap:8px; flex-wrap:wrap;">
                                        <span style="font-family:'Outfit', sans-serif; font-size:13px; font-weight:800; color:#f8fafc;">Internal Recipe: ${recipeName}</span>
                                        <span style="font-family:'JetBrains Mono', monospace; font-size:9px; color:#64748b; font-weight:700;">(Internal Fallback SKU: <span style="color:#94a3b8;">${fallbackSku}</span> | BC: <span style="color:#94a3b8;">${fallbackBarcode}</span>)</span>
                                    </div>
                                    <span style="font-family:'JetBrains Mono', monospace; font-size:10px; color:#94a3b8; font-weight:700;">Spooled -> SKU: <span style="color:#f8fafc;">${activeSku}</span> | Barcode: <span style="color:#f97316;">${activeBarcode}</span></span>
                                </div>
                            </div>
                            <div style="display:flex; align-items:center; gap:8px;">
                                <span style="color:var(--text-muted); font-size:10px; transition: transform 0.2s; transform: ${isExpanded ? 'rotate(180deg)' : 'rotate(0deg)'}; display:inline-block;">▼</span>
                            </div>
                        </div>
                        
                        <!-- Collapsible Details Panel -->
                        ${isExpanded ? `
                        <div style="padding:10px 12px; border-top:1px solid rgba(45, 212, 191, 0.15); background:rgba(0,0,0,0.15); display:flex; flex-direction:column; gap:8px; width:100%; box-sizing:border-box;">
                            <div style="font-size:9px; font-weight:700; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:2px;">Mapped Storefront SKUs & Barcodes</div>
                            <div style="display:flex; flex-direction:column; gap:4px; width:100%;">
                                ${aliasesHtml}
                            </div>
                        </div>
                        ` : ''}
                    </div>`;
                });
            }
        }
        list.innerHTML = window.safeHTML(h);
    }

    // Expose alias manager controls to window scope for system event delegator
    window.expandedAliasSkus = window.expandedAliasSkus || new Set();
    window.toggleAliasCardExpand = function(recipeName) {
        if (!window.expandedAliasSkus) window.expandedAliasSkus = new Set();
        if (window.expandedAliasSkus.has(recipeName)) {
            window.expandedAliasSkus.delete(recipeName);
        } else {
            window.expandedAliasSkus.add(recipeName);
        }
        renderAliasManager();
    };

    window.saveAliasBarcode = async function(sku, newBarcode, btn) {
        const actionCallback = async () => {
            // Use the true shopify_sku from metadata if available, to guarantee perfect matching
            const targetShopifySku = (window.aliasMetadataDB && window.aliasMetadataDB[sku] && window.aliasMetadataDB[sku].shopify_sku) 
                ? window.aliasMetadataDB[sku].shopify_sku 
                : sku;
                
            const { error } = await supabaseClient.from('storefront_aliases')
                .update({ barcode_value: newBarcode })
                .eq('shopify_sku', targetShopifySku);
            if (error) {
                setMasterStatus("Error", "mod-error");
                throw new Error(error.message);
            }
            
            if (window.aliasMetadataDB && window.aliasMetadataDB[sku]) {
                window.aliasMetadataDB[sku].barcode_value = newBarcode;
            }
            
            // Rebuild and refresh print spooler cache
            if (typeof buildBarcodzCache === 'function') buildBarcodzCache();
            if (typeof renderBarcodzGrid === 'function') renderBarcodzGrid(true);
            
            renderAliasManager();
            setMasterStatus("Barcode Saved!", "mod-success");
            setTimeout(() => {
                const sm = document.getElementById('statusMaster');
                if(sm) setMasterStatus("Ready.", "status-idle");
            }, 2000);
        };
        
        if (btn && window.executeWithButtonAction) {
            await window.executeWithButtonAction(btn, "SYNCING...", "✅ SAVED", actionCallback);
        } else {
            setMasterStatus("Saving Barcode...", "mod-working");
            try {
                await actionCallback();
            } catch (err) {
                alert(err.message);
            }
        }
    };

    window.removeAliasMapping = removeAliasMapping;
    window.togglePrimaryAliasMapping = togglePrimaryAliasMapping;



    async function removeAliasMapping(sku, btn) {
        if(!confirm(`Remove mapping for SKU: ${sku}?`)) return;
        
        const actionCallback = async () => {
            const isSynced = window.aliasMetadataDB[sku] ? !!window.aliasMetadataDB[sku].is_shopify_synced : false;
            const targetShopifySku = window.aliasMetadataDB[sku] ? window.aliasMetadataDB[sku].shopify_sku : null;
            
            let query;
            if (isSynced) {
                // Update to null mapping
                query = supabaseClient.from('storefront_aliases')
                    .update({ recipe_item_uuid: null, is_primary: false });
            } else {
                // Delete completely
                query = supabaseClient.from('storefront_aliases').delete();
            }

            if (targetShopifySku) {
                query = query.eq('shopify_sku', targetShopifySku);
            } else {
                query = query.eq('product_sku', sku);
            }
            
            const { error } = await query;
            
            if (error) {
                setMasterStatus("Error", "mod-error");
                throw new Error(error.message);
            }
            
            // Update local caches
            const shopifySku = window.aliasMetadataDB[sku]?.shopify_sku;
            if (isSynced) {
                if (typeof aliasDB !== 'undefined') {
                    aliasDB[sku] = null;
                    if (shopifySku) aliasDB[shopifySku] = null;
                }
                if (window.aliasMetadataDB[sku]) {
                    window.aliasMetadataDB[sku].is_primary = false;
                }
                if (shopifySku && window.aliasMetadataDB[shopifySku]) {
                    window.aliasMetadataDB[shopifySku].is_primary = false;
                }
            } else {
                if (typeof aliasDB !== 'undefined') {
                    delete aliasDB[sku];
                    if (shopifySku) delete aliasDB[shopifySku];
                }
                if (window.aliasMetadataDB) {
                    delete window.aliasMetadataDB[sku];
                    if (shopifySku) delete window.aliasMetadataDB[shopifySku];
                }
            }
            
            // Re-run orphan scanner to update local state immediately
            if (typeof window.scanOrphanStorefrontSKUs === 'function') {
                window.scanOrphanStorefrontSKUs();
            }
            
            // Rebuild and refresh print spooler cache
            if (typeof buildBarcodzCache === 'function') buildBarcodzCache();
            if (typeof renderBarcodzGrid === 'function') renderBarcodzGrid(true);
            
            renderAliasManager();
            setMasterStatus("Unmapped!", "mod-success");
            setTimeout(()=> {
                const sm = document.getElementById('statusMaster');
                if(sm) setMasterStatus("Ready.", "status-idle");
            }, 2000);
        };

        if (btn && window.executeWithButtonAction) {
            await window.executeWithButtonAction(btn, "UNMAPPING...", "✅ REMOVED", actionCallback);
        } else {
            setMasterStatus("Unmapping...", "mod-working");
            try {
                await actionCallback();
            } catch (err) {
                alert(err.message);
            }
        }
    }

    async function togglePrimaryAliasMapping(sku, btn) {
        if (!aliasDB || !aliasDB[sku]) return;
        
        const actionCallback = async () => {
            const itemName = aliasDB[sku];
            const wasPrimary = window.aliasMetadataDB[sku] ? !!window.aliasMetadataDB[sku].is_primary : false;
            const nextPrimaryState = !wasPrimary;
            const shopifySku = window.aliasMetadataDB[sku] ? window.aliasMetadataDB[sku].shopify_sku : null;
            
            if (nextPrimaryState) {
                // Set all other aliases for this recipe to is_primary = false
                let itemUuid = window.uuidMap['RECIPE:::' + itemName];
                const { error: resetError } = await supabaseClient.from('storefront_aliases')
                    .update({ is_primary: false })
                    .eq('recipe_item_uuid', itemUuid);
                    
                if (resetError) {
                    setMasterStatus("Error", "mod-error");
                    throw new Error(resetError.message);
                }
                
                // Set this alias to is_primary = true
                let query = supabaseClient.from('storefront_aliases').update({ is_primary: true });
                if (shopifySku) {
                    query = query.eq('shopify_sku', shopifySku);
                } else {
                    query = query.eq('product_sku', sku);
                }
                const { error: updateError } = await query;
                    
                if (updateError) {
                    setMasterStatus("Error", "mod-error");
                    throw new Error(updateError.message);
                }
                
                // Update local cache
                Object.keys(window.aliasMetadataDB).forEach(s => {
                    if (aliasDB[s] === itemName) {
                        const meta = window.aliasMetadataDB[s];
                        const isTarget = (s === sku || (meta && meta.shopify_sku === sku) || (window.aliasMetadataDB[sku] && window.aliasMetadataDB[sku].shopify_sku === s));
                        window.aliasMetadataDB[s].is_primary = isTarget;
                    }
                });
            } else {
                // Toggle off
                let query = supabaseClient.from('storefront_aliases').update({ is_primary: false });
                if (shopifySku) {
                    query = query.eq('shopify_sku', shopifySku);
                } else {
                    query = query.eq('product_sku', sku);
                }
                const { error: updateError } = await query;
                    
                if (updateError) {
                    setMasterStatus("Error", "mod-error");
                    throw new Error(updateError.message);
                }
                
                if (window.aliasMetadataDB[sku]) {
                    window.aliasMetadataDB[sku].is_primary = false;
                }
                if (shopifySku && window.aliasMetadataDB[shopifySku]) {
                    window.aliasMetadataDB[shopifySku].is_primary = false;
                }
            }
            
            if (window.aliasMetadataDB[sku]) {
                window.aliasMetadataDB[sku].is_primary = nextPrimaryState;
            }
            if (shopifySku && window.aliasMetadataDB[shopifySku]) {
                window.aliasMetadataDB[shopifySku].is_primary = nextPrimaryState;
            }
            
            // Rebuild and refresh print spooler cache
            if (typeof buildBarcodzCache === 'function') buildBarcodzCache();
            if (typeof renderBarcodzGrid === 'function') renderBarcodzGrid(true);
            
            renderAliasManager();
            setMasterStatus("Updated Primary!", "mod-success");
            setTimeout(() => {
                const sm = document.getElementById('statusMaster');
                if(sm) setMasterStatus("Ready.", "status-idle");
            }, 2000);
        };
        
        if (btn && window.executeWithButtonAction) {
            const wasPrimary = window.aliasMetadataDB[sku] ? !!window.aliasMetadataDB[sku].is_primary : false;
            const successTxt = !wasPrimary ? 'LINKED' : 'LINK';
            await window.executeWithButtonAction(btn, "SYNCING...", successTxt, actionCallback);
        } else {
            setMasterStatus("Updating Primary...", "mod-working");
            try {
                await actionCallback();
            } catch (err) {
                alert(err.message);
            }
        }
    }

    function applyTableInteractivity(containerId) {
        const container = document.getElementById(containerId); if(!container) return; 
        const tables = container.querySelectorAll('table');
        if (tables.length === 0) return;


        tables.forEach((table, tIdx) => {
            let tbody = table.querySelector('tbody');
            let tableKeyClass = tbody && tbody.firstElementChild ? tbody.firstElementChild.className : ('t' + tIdx);
            if (!tableKeyClass || tableKeyClass.trim() === '') tableKeyClass = 't' + tIdx;
            
            let uniquePrefsId = containerId + '_' + tableKeyClass.trim();
            
            if(!window.cloudTablePrefs[uniquePrefsId]) window.cloudTablePrefs[uniquePrefsId] = { order: [], widths: {} }; 
            let prefs = window.cloudTablePrefs[uniquePrefsId];
            let headerRow = table.querySelector('thead tr'); if(!headerRow) return; 
            let headers = Array.from(headerRow.children);

            const doNativeAutoFit = (ths) => {
                let allThs = Array.from(headerRow.children);
                let span = document.createElement('span');
                span.style.visibility = 'hidden';
                span.style.position = 'absolute';
                span.style.whiteSpace = 'nowrap';
                document.body.appendChild(span);
                
                ths.forEach(t => {
                    let cTitle = t.innerText.replace(/[\n▲▼✏️]/g,'').trim();
                    if (!cTitle) return;
                    let colIdx = allThs.indexOf(t);
                    
                    let thStyle = window.getComputedStyle(t);
                    span.style.font = thStyle.font;
                    span.style.textTransform = thStyle.textTransform;
                    span.style.letterSpacing = thStyle.letterSpacing;
                    
                    span.innerText = cTitle;
                    let maxW = span.offsetWidth + 18; // 12px padding + 6px resizer
                    
                    if (maxW > 600) maxW = 600; 
                    let optW = maxW + 'px';
                    t.style.width = optW; t.style.minWidth = optW; t.style.maxWidth = optW;
                    prefs.widths[cTitle] = optW;
                });
                
                document.body.removeChild(span);
                table.style.setProperty('table-layout', 'fixed', 'important');
                table.style.setProperty('width', '0px', 'important');
                table.style.setProperty('min-width', '0px', 'important');
                saveCloudPrefs();
            };
            
            if(prefs.order && prefs.order.length > 0) { 
                let newHeaders = []; 
                prefs.order.forEach(title => { 
                    let th = headers.find(h => h.innerText.replace(/[\n▲▼✏️]/g,'').trim() === title); 
                    if(th) newHeaders.push(th); 
                }); 
                headers.forEach(h => { if(!newHeaders.includes(h)) newHeaders.push(h); }); 
                newHeaders.forEach(th => headerRow.appendChild(th)); 
                
                let filterRow = table.querySelector('thead').children[1];
                if (filterRow) {
                    let filterCells = Array.from(filterRow.children);
                    newHeaders.forEach(th => {
                        let originalIdx = headers.indexOf(th);
                        if (filterCells[originalIdx]) filterRow.appendChild(filterCells[originalIdx]);
                    });
                }
                
                let bodyRows = table.querySelectorAll('tbody tr'); 
                bodyRows.forEach(tr => { 
                    let cells = Array.from(tr.children); 
                    newHeaders.forEach(th => { 
                        let originalIdx = headers.indexOf(th); 
                        if(cells[originalIdx]) tr.appendChild(cells[originalIdx]); 
                    }); 
                }); 
                headers = newHeaders; 
            }
            
            table.style.tableLayout = 'auto'; 
            headers.forEach((th) => { 
                let cleanTitle = th.innerText.replace(/[\n▲▼✏️]/g,'').trim(); 
                let trueWidth = Math.max(th.scrollWidth, th.offsetWidth, 100) + 5; 
                let w = prefs.widths[cleanTitle] || trueWidth + 'px'; 
                th.style.width = w; th.style.minWidth = w; th.style.maxWidth = w; 
            }); 
            table.style.setProperty('table-layout', 'fixed', 'important'); 
            table.style.setProperty('width', '0px', 'important');
            table.style.setProperty('min-width', '0px', 'important');
            
            headers.forEach((th) => {
                let cleanTitle = th.innerText.replace(/[\n▲▼✏️]/g,'').trim();
                if(!th.querySelector('.resizer')){ 
                    let rs = document.createElement('div'); rs.className = 'resizer'; th.appendChild(rs); 
                    let x=0, sw=0; 
                    rs.addEventListener('mousedown', e => { 
                        e.stopPropagation(); isResizing = true; x = e.clientX; sw = th.offsetWidth; rs.style.background = '#0ea5e9'; 
                        const move = ev => { let nw = sw + (ev.clientX - x); if(nw < 30) nw = 30; let nwPx = nw + 'px'; th.style.width = nwPx; th.style.minWidth = nwPx; th.style.maxWidth = nwPx; }; 
                        const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); rs.style.background = 'transparent'; setTimeout(()=>isResizing=false, 100); prefs.widths[cleanTitle] = th.style.width; saveCloudPrefs(); }; 
                        document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); 
                    }); 
                    rs.addEventListener('dblclick', e => {
                        e.stopPropagation();
                        doNativeAutoFit([th]);
                    });
                }
                th.draggable = true; 
                th.addEventListener('dragstart', e => { if(isResizing) { e.preventDefault(); return; } dragSrcTh = th; e.dataTransfer.effectAllowed = 'move'; th.classList.add('dragging'); }); 
                th.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }); 
                th.addEventListener('drop', e => { 
                    e.stopPropagation(); dragSrcTh.classList.remove('dragging'); 
                    if(dragSrcTh !== th && !isResizing) { 
                        let allThs = Array.from(headerRow.children); let srcIdx = allThs.indexOf(dragSrcTh); let tgtIdx = allThs.indexOf(th); 
                        if(srcIdx < tgtIdx) th.after(dragSrcTh); else th.before(dragSrcTh); 
                        prefs.order = Array.from(headerRow.children).map(h => h.innerText.replace(/[\n▲▼✏️]/g,'').trim()); 
                        
                        let filterRow = table.querySelector('thead').children[1];
                        if (filterRow) {
                            let fCells = Array.from(filterRow.children);
                            if (fCells[srcIdx] && fCells[tgtIdx]) {
                                if (srcIdx < tgtIdx) fCells[tgtIdx].after(fCells[srcIdx]); else fCells[tgtIdx].before(fCells[srcIdx]);
                            }
                        }

                        table.querySelectorAll('tbody tr').forEach(tr => { let c = Array.from(tr.children); if(c[srcIdx] && c[tgtIdx]) { if(srcIdx < tgtIdx) c[tgtIdx].after(c[srcIdx]); else c[tgtIdx].before(c[srcIdx]); } }); 
                        saveCloudPrefs(); 
                    } 
                }); 
                th.addEventListener('dragend', () => { if(dragSrcTh) dragSrcTh.classList.remove('dragging'); });
            });

            headerRow.addEventListener('dblclick', e => {
                if (e.target.classList.contains('resizer') || e.target.closest('input') || e.target.closest('button')) return;
                doNativeAutoFit(headers);
            });

            let pane = container.closest('.executive-pane, .panel-card');
            if (pane) {
                let headerBar = pane.querySelector('.pane-header-bar');
                if (headerBar && !headerBar.querySelector('.auto-fit-btn')) {
                    let btn = document.createElement('button');
                    btn.className = 'top-action-btn auto-fit-btn';
                    btn.innerHTML = window.safeHTML('↔️ Auto-Fit');
                    btn.style.marginLeft = 'auto';
                    btn.style.marginRight = '10px';
                    btn.style.transform = 'scale(0.85)';
                    btn.title = "Auto-fit all columns";
                    btn.onclick = () => pane.querySelectorAll('thead tr').forEach(hr => hr.dispatchEvent(new MouseEvent('dblclick', {bubbles: true})));
                    headerBar.appendChild(btn);
                }
            }
        });
    }
	function renderColToggles() { if (finalResults.length === 0) return; const c = document.getElementById('colToggleContainer'); if(!c) return; let bHtml = Object.keys(finalResults[0]).filter(k => k !== '_RowKey').map(key => { let isHidden = hiddenSimpleCols.has(key); let safeKey = key.replace(/'/g, "\\'"); let bg = isHidden ? '#ef4444' : '#10b981'; return `<button data-click="click_toggleSimpleCol" data-key="${safeKey}" style="background-color: ${bg}; color: white; padding: 4px 8px; border-radius: 4px; font-size: 11px; border: none; cursor: pointer; width: auto; font-weight: bold; margin: 0;">${key}</button>`; }).join(''); c.innerHTML = window.safeHTML(bHtml); }
    function renderActiveTable() { 
        if (document.getElementById('appUI').style.display === 'none') return;
        const pP = document.getElementById('panePipeline');
        const pS = document.getElementById('paneSimple');
        if (pP && pP.style.display === 'flex') renderLedgerView(false, 'results'); 
        else if (pS && pS.style.display === 'flex') renderLedgerView(true, 'simpleResults'); 
    }
    function toggleSimpleCol(col) { if (hiddenSimpleCols.has(col)) hiddenSimpleCols.delete(col); else hiddenSimpleCols.add(col); renderActiveTable(); renderColToggles(); }
    function sortData(column, keepDirection = false) { if(isResizing) return; const isSimple = (document.getElementById('paneSimple') && document.getElementById('paneSimple').style.display === 'flex'); let activeSort = isSimple ? currentEditzSort : currentDatazSort; if (!keepDirection) { activeSort = { column: column, direction: activeSort.column === column && activeSort.direction === 'asc' ? 'desc' : 'asc' }; if (isSimple) { currentEditzSort = activeSort; window.saveSort('currentEditzSort', currentEditzSort); } else { currentDatazSort = activeSort; window.saveSort('currentDatazSort', currentDatazSort); } } renderActiveTable(); }
    window.updateColumnFilter = function(col, val, isSimple) { if(isSimple) editzColumnFilters[col] = val; else datazColumnFilters[col] = val; renderActiveTable(); }
    function renderLedgerView(isSimple, containerId) {
        if (finalResults.length === 0) return; let keys = Object.keys(finalResults[0]).filter(k => k !== '_RowKey' && (!isSimple || !hiddenSimpleCols.has(k)));
        let qStr = "";
        let searchEl = (containerId === 'results') ? document.getElementById('datazSearch') : document.getElementById('editzSearch');
        if (searchEl) qStr = searchEl.value.toLowerCase().trim();
        let displayResults = finalResults.filter(row => row['Parcel No'] !== 'ORPHAN_PARCEL' && row['Parcel No'] !== 'RECIPE_AUTO');
        if (qStr !== "") displayResults = displayResults.filter(row => Object.values(row).some(v => String(v ?? "").toLowerCase().includes(qStr)));
        let activeColFilters = isSimple ? editzColumnFilters : datazColumnFilters;
        Object.keys(activeColFilters).forEach(col => { let fStr = (activeColFilters[col] || "").toLowerCase().trim(); if (fStr !== "") { displayResults = displayResults.filter(row => String(row[col] ?? "").toLowerCase().includes(fStr)); } });
        let focusCol = document.activeElement ? document.activeElement.getAttribute('data-col') : null;
        let activeSort = isSimple ? currentEditzSort : currentDatazSort; displayResults.sort((a, b) => { let vA = a[activeSort.column]; let vB = b[activeSort.column]; if (typeof vA === 'number' && typeof vB === 'number') return activeSort.direction === 'asc' ? vA - vB : vB - vA; let strA = (vA ?? "").toString().toLowerCase(); let strB = (vB ?? "").toString().toLowerCase(); if (strA < strB) return activeSort.direction === 'asc' ? -1 : 1; if (strA > strB) return activeSort.direction === 'asc' ? 1 : -1; return String(a['_RowKey']).localeCompare(String(b['_RowKey'])); }); 
        let h = "<table style='border-collapse: separate; border-spacing: 0;'><thead><tr>" + keys.map(k => { let sCls = activeSort.column === k ? (activeSort.direction === 'asc' ? 'sorted-asc' : 'sorted-desc') : ''; return `<th class="${sCls}" data-click="click_sortData" data-key="${k.replace(/'/g, "\\'")}" style="position: sticky; top: 0; z-index: 20; background: var(--bg-bar); box-shadow: inset 0 -1px 0 var(--border-color), inset -1px 0 0 var(--border-color); border: none;">${k}</th>`; }).join('') + "</tr>";
        h += "<tr style='background: rgba(0,0,0,0.1);'>" + keys.map(k => { let val = activeColFilters[k] || ""; return `<th style="position: sticky; top: 28px; z-index: 19; background: var(--bg-panel); box-shadow: inset 0 -1px 0 var(--border-color), inset -1px 0 0 var(--border-color); border: none;"><input type="text" data-col="${k.replace(/"/g, '&quot;')}" value="${val.replace(/"/g, '&quot;')}" placeholder="Filter..." data-keyup="keyup_window_updateColumnFilter" data-colkey="${k.replace(/\"/g, '&quot;')}" data-issimple="${isSimple}" data-click="click_stopProp" style="width: 100%; padding: 4px; font-size: 11px; background: var(--bg-card); border: 1px solid var(--border-color); color: var(--text-color); border-radius: 4px;"></th>`; }).join('') + "</tr></thead><tbody>";
        
        if (displayResults.length === 0) {
            h += `<tr><td colspan="${keys.length}" style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 14px;">No records found matching search query.</td></tr>`;
        } else {
            displayResults.forEach(r => { 
                h += "<tr>" + keys.map(k => { 
                    let v = r[k]; 
                    let cls = ""; 
                    let dVal = v; 
                    let isN = typeof v === 'number'; 
                    
                    if (isN) { 
                        cls += ' text-right'; 
                        if (k.includes('Cost') || k.includes('Price') || k.includes('Surcharge') || k.includes('Paid') || k.includes('Shipping Cost ($)')) { 
                            dVal = "$" + v.toFixed(4); 
                            if (k === 'Final Landed Cost ($)') cls += ' highlight-calc'; 
                        } else dVal = v.toFixed(2); 
                    } else if (v == null) dVal = ""; 
                    if (['Item Name', 'Specification', 'Alibaba Order', 'DI Item ID', 'Neogleamz Name', 'Neogleamz Product'].includes(k)) cls += ' trunc-col'; 
                    let isManualRow = String(r['Parcel No']) === 'MANUAL';
                    let isEngineOverride = ['Neogleamz Name', 'Neogleamz Product', 'Lot Multiplier'].includes(k);
                    let isMutable = isEngineOverride || (isManualRow && !['Order Date', 'Parcel No', 'DI Item ID', 'Alibaba Order', 'Order No', 'Final Landed Cost ($)', 'Order Unit Price'].includes(k));
                    
                    if (isMutable) {
                        cls += ' editable';
                        let textStyle = isEngineOverride ? 'color:#0ea5e9; font-weight:bold;' : 'color:var(--text-main); font-weight:bold;';
                        return `<td tabindex="0" class="${cls}" contenteditable="true" style="${textStyle}" data-focus="focus_storeOldVal" data-blur="blur_updateDBCell" data-rowkey="${r._RowKey}" data-colkey="${k.replace(/\"/g, '&quot;')}" data-isn="${isN}">${dVal}</td>`; 
                    } else {
                        return `<td class="${cls}" style="color:var(--text-muted); cursor:default;">${dVal}</td>`;
                    }
                }).join('') + "</tr>"; 
            });
        }
        document.getElementById(containerId).innerHTML = window.safeHTML(h + "</tbody></table>"); applyTableInteractivity(containerId);
        if (focusCol) { let inp = document.querySelector(`input[data-col="${focusCol}"]`); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }
    }
    
    function storeOldVal(cell) { oldValTemp = cell.innerText.trim(); }
    async function updateDBCell(cell, rowKey, uiCol, isN) { try { let newVal = cell.innerText.trim(); if (newVal === oldValTemp) return; let dbVal = newVal; if (isN) { dbVal = parseFloat(newVal.replace(/[^0-9.-]+/g,"")); if (isNaN(dbVal)) { cell.innerText = oldValTemp; return alert("Valid number required."); } } let dbCol = colMap[uiCol]; if(!dbCol) return; sysLog(`Edit: [${dbCol}] to [${dbVal}] on [${rowKey}]`); setMasterStatus("Saving...", "mod-working"); let p = { [dbCol]: dbVal }; let r = finalResults.find(x => x['_RowKey'] === rowKey); if (r && isN) { let cQty = parseFloat(r['Quantity']) || 1; let cTot = parseFloat(r['Total Landed Cost ($)']) || 0; if (dbCol === 'quantity') { let nc = dbVal > 0 ? cTot / dbVal : 0; p['final_cost_weight'] = nc; p['order_unit_price'] = nc; } else if (dbCol === 'total_cost_weight') { let nc = cQty > 0 ? dbVal / cQty : 0; p['final_cost_weight'] = nc; p['order_unit_price'] = nc; } else if (['final_cost_weight', 'unit_ship_weight', 'order_unit_price'].includes(dbCol)) { p['total_cost_weight'] = dbVal * cQty; if(dbCol === 'final_cost_weight') p['order_unit_price'] = dbVal; } } let [pNo, di] = rowKey.split(':::'); const { error } = await supabaseClient.from('full_landed_costs').update(p).eq('parcel_no', pNo).eq('di_item_id', di); if (error) throw new Error(error.message); setMasterStatus("Saved!", "mod-success"); cell.classList.add('edited-success'); setTimeout(() => cell.classList.remove('edited-success'), 1000); await loadData(true); if(typeof window.renderInventoryTable === 'function') window.renderInventoryTable(); setTimeout(() => setMasterStatus("Ready.", "status-idle"), 2000); } catch(err) { sysLog(err.message, true); setMasterStatus("Error", "mod-error"); cell.innerText = oldValTemp; } }
    
    function autofillNeoInfo() {
        let rawName = document.getElementById('m_name').value.trim().toLowerCase();
        let specStr = document.getElementById('m_spec').value.trim().toLowerCase();
        if(!rawName) return alert("Please enter an Item Name (RAW) first.");
        
        for(let k in catalogCache) {
            let entry = catalogCache[k];
            let eName = (entry.itemName || "").toLowerCase();
            let eSpec = (entry.spec || "").toLowerCase();
            
            if(eName === rawName && eSpec === specStr) {
                if(entry.neoName) document.getElementById('m_neo_name').value = entry.neoName;
                if(entry.neoProd) document.getElementById('m_neo_prod').value = entry.neoProd;
                return;
            }
        }
        alert("No exact matching Item Name + Spec found in the ledger to map Neo data from.");
    }
    async function addManualItem() { try { const name = document.getElementById('m_name').value.trim(); const qty = parseFloat(document.getElementById('m_qty').value); const cost = parseFloat(document.getElementById('m_cost').value); const mult = parseFloat(document.getElementById('m_mult').value) || 1; if(!name || isNaN(cost) || isNaN(qty) || qty <= 0 || mult < 1) return alert("Valid Name, Qty, Cost & Multiplier required."); sysLog(`Adding Manual: ${name}`); setMasterStatus("Adding...", "mod-working"); let payload = {}; const stringCols = ['order_date', 'order_no', 'parcel_no', 'di_item_id', 'alibaba_order', 'item_name', 'neogleamz_name', 'neogleamz_product', 'specification']; Object.values(colMap).forEach(dbCol => { if (stringCols.includes(dbCol)) { payload[dbCol] = payload[dbCol] || ""; } else { if (payload[dbCol] === undefined) payload[dbCol] = 0; } }); payload.parcel_no = 'MANUAL'; payload.di_item_id = 'MANUAL-' + Date.now(); payload.order_no = 'MANUAL'; payload.alibaba_order = 'MANUAL'; payload.item_name = name; payload.neogleamz_name = document.getElementById('m_neo_name').value.trim(); payload.neogleamz_product = document.getElementById('m_neo_prod').value.trim(); payload.specification = document.getElementById('m_spec').value.trim(); payload.quantity = qty; payload.lot_multiplier = mult; payload.order_unit_price = cost/qty; payload.unit_china_landed_price = cost/qty; payload.final_cost_weight = cost/qty; payload.total_cost_weight = cost; payload.order_date = new Date().toISOString().split('T')[0]; const { error } = await supabaseClient.from('full_landed_costs').insert(payload); if (error) throw new Error(error.message); ['m_name','m_neo_name','m_spec','m_neo_prod','m_cost'].forEach(id => document.getElementById(id).value = ''); document.getElementById('m_qty').value = '1'; document.getElementById('m_mult').value = '1'; await loadData(true); setMasterStatus("Added!", "mod-success"); setTimeout(() => setMasterStatus("Ready.", "status-idle"), 2000); } catch(err) { sysLog(err.message, true); setMasterStatus("Failed.", "mod-error"); } }
    async function autofillNeoNames() { if (!confirm("Copy Neogleamz Names & Products to identical items missing them?")) return; sysLog("Auto-Fill start..."); setMasterStatus("Auto-filling...", "mod-working"); setSysProgress(20, 'working'); try { let dict = {}; finalResults.forEach(r => { let k = `${String(r['Item Name']).trim()}:::${String(r['Specification']).trim()}`; let nn = String(r['Neogleamz Name']).trim(); let np = String(r['Neogleamz Product']).trim(); if (!dict[k]) dict[k] = { n: "", p: "" }; if (nn && !dict[k].n) dict[k].n = nn; if (np && !dict[k].p) dict[k].p = np; }); let ups = []; finalResults.forEach(r => { let k = `${String(r['Item Name']).trim()}:::${String(r['Specification']).trim()}`; let p = {}; let b = dict[k]; if (b.n && !String(r['Neogleamz Name']).trim()) p.neogleamz_name = b.n; if (b.p && !String(r['Neogleamz Product']).trim()) p.neogleamz_product = b.p; if (Object.keys(p).length > 0) ups.push({ p: r['Parcel No'], d: r['DI Item ID'], pay: p }); }); if (ups.length === 0) { sysLog("Up to date."); setMasterStatus("Up to date!", "mod-success"); setSysProgress(100, 'success'); setTimeout(() => { setMasterStatus("Ready.", "status-idle"); setSysProgress(0, 'working'); }, 3000); return; } sysLog(`Updating ${ups.length} items...`); setSysProgress(50, 'working'); await Promise.all(ups.map(u => supabaseClient.from('full_landed_costs').update(u.pay).eq('parcel_no', u.p).eq('di_item_id', u.d))); sysLog(`Filled ${ups.length}!`); setMasterStatus("Complete!", "mod-success"); setSysProgress(100, 'success'); await loadData(true); setTimeout(() => { setMasterStatus("Ready.", "status-idle"); setSysProgress(0, 'working'), 3000; }); } catch (err) { sysLog(err.message, true); setMasterStatus("Error Auto-Filling", "mod-error"); setSysProgress(100, 'error'); setTimeout(() => setSysProgress(0, 'working'), 3000); } }

    // --- EDITZ BULK EDIT SYSTEM ---
    let editzBulkStagingArray = [];
    let editzBulkModifiedTracking = new Set();
    
    window.click_window_openEditzBulkModal = function() {
        if(finalResults.length === 0) return alert("No data available to edit.");
        // Deep clone finalResults
        editzBulkStagingArray = JSON.parse(JSON.stringify(finalResults));
        editzBulkModifiedTracking.clear();
        document.getElementById('editzBulkSearch').value = '';
        document.getElementById('editzBulkFind').value = '';
        document.getElementById('editzBulkReplace').value = '';
        document.getElementById('editzBulkCommitCount').innerText = 'COMMIT 0 MODIFIED ITEMS';
        document.getElementById('editzBulkModal').style.display = 'flex';
        renderEditzBulkTable();
    };
    
    window.click_window_closeEditzBulkModal = function() {
        if(editzBulkModifiedTracking.size > 0) {
            if(!confirm("You have unsaved changes. Are you sure you want to discard them?")) return;
        }
        document.getElementById('editzBulkModal').style.display = 'none';
        editzBulkStagingArray = [];
        editzBulkModifiedTracking.clear();
    };
    
    window.keyup_window_renderEditzBulkTable = function() {
        renderEditzBulkTable();
    };
    
    function renderEditzBulkTable() {
        let qStr = document.getElementById('editzBulkSearch').value.toLowerCase().trim();
        let displayResults = editzBulkStagingArray;
        if(qStr !== "") displayResults = editzBulkStagingArray.filter(row => Object.values(row).some(v => String(v ?? "").toLowerCase().includes(qStr)));
        
        let container = document.getElementById('editzBulkModalBody');
        if (displayResults.length === 0) { container.innerHTML = window.safeHTML("<div style='color:var(--text-muted);'>No matching rows found.</div>"); return; }
        
        let keys = Object.keys(displayResults[0]).filter(k => k !== '_RowKey');
        
        let h = "<table><thead><tr>" + keys.map(k => `<th>${k}</th>`).join('') + "</tr></thead><tbody>";
        
        displayResults.forEach(r => {
            let rowKey = r['_RowKey'];
            let isModified = editzBulkModifiedTracking.has(rowKey);
            let rowStyle = isModified ? "background: rgba(16, 185, 129, 0.15);" : "";
            
            h += `<tr style="${rowStyle}">` + keys.map(k => {
                let v = r[k];
                let isN = typeof v === 'number';
                let dVal = v ?? "";
                if (isN && (k.includes('Cost') || k.includes('Price') || k.includes('Surcharge') || k.includes('Paid'))) {
                    dVal = Number(v).toFixed(4);
                } else if (isN) {
                    dVal = Number(v).toFixed(2);
                }
                
                let isManualRow = String(r['Parcel No']) === 'MANUAL';
                let isEngineOverride = ['Neogleamz Name', 'Neogleamz Product', 'Lot Multiplier'].includes(k);
                let isMutable = isEngineOverride || (isManualRow && !['Order Date', 'Parcel No', 'DI Item ID', 'Alibaba Order', 'Order No', 'Final Landed Cost ($)', 'Order Unit Price'].includes(k));
                
                if (isMutable) {
                    let textStyle = isEngineOverride ? 'color:#0ea5e9; font-weight:bold;' : 'color:var(--text-main); font-weight:bold;';
                    return `<td class="editable"><input type="text" value="${String(dVal).replace(/"/g, '&quot;')}" style="width:100%; min-width:80px; background:transparent; border:none; ${textStyle} outline:none; font-family:monospace;" data-change="change_window_onEditzBulkChange" data-rowkey="${rowKey.replace(/\"/g, '&quot;')}" data-colkey="${k.replace(/\"/g, '&quot;')}" data-isn="${isN}"></td>`;
                } else {
                    return `<td style="color:var(--text-muted);">${dVal}</td>`;
                }
            }).join('') + "</tr>";
        });
        
        container.innerHTML = window.safeHTML(h + "</tbody></table>");
        document.getElementById('editzBulkCommitCount').innerText = `COMMIT ${editzBulkModifiedTracking.size} MODIFIED ITEMS`;
    }
    
    window.onEditzBulkChange = function(input, rowKey, colKey, isN) {
        let r = editzBulkStagingArray.find(x => x['_RowKey'] === rowKey);
        if(!r) return;
        
        let newVal = input.value.trim();
        if(isN) {
            let numVal = parseFloat(newVal);
            if(isNaN(numVal)) {
                alert("Valid number required.");
                renderEditzBulkTable();
                return;
            }
            r[colKey] = numVal;
        } else {
            r[colKey] = newVal;
        }
        
        editzBulkModifiedTracking.add(rowKey);
        renderEditzBulkTable();
    };
    
    window.click_window_applyBulkFindReplace = function() {
        let col = document.getElementById('editzBulkTargetCol').value;
        let findStr = document.getElementById('editzBulkFind').value;
        let replaceStr = document.getElementById('editzBulkReplace').value;
        
        if(!findStr) return alert("Please enter a 'Find' string.");
        
        // Only target visible rows based on search
        let qStr = document.getElementById('editzBulkSearch').value.toLowerCase().trim();
        let displayResults = editzBulkStagingArray;
        if(qStr !== "") displayResults = editzBulkStagingArray.filter(row => Object.values(row).some(v => String(v ?? "").toLowerCase().includes(qStr)));
        
        let replacedCount = 0;
        
        displayResults.forEach(r => {
            let currentVal = String(r[col] ?? "");
            if(currentVal.includes(findStr)) {
                r[col] = currentVal.split(findStr).join(replaceStr);
                editzBulkModifiedTracking.add(r['_RowKey']);
                replacedCount++;
            }
        });
        
        if(replacedCount > 0) {
            alert(`Replaced ${replacedCount} instances!`);
            renderEditzBulkTable();
        } else {
            alert("No matching instances found in the visible rows for that column.");
        }
    };
    
    window.click_window_commitEditzBulkChanges = async function() {
        if(editzBulkModifiedTracking.size === 0) return alert("No changes to commit.");
        if(!confirm(`Are you sure you want to commit ${editzBulkModifiedTracking.size} modified items to the database?`)) return;
        
        sysLog(`Batch committing ${editzBulkModifiedTracking.size} edits...`);
        setMasterStatus("Batch Saving...", "mod-working");
        let btn = document.querySelector('[data-click="click_window_commitEditzBulkChanges"]');
        let oldText = btn.innerHTML;
        btn.innerHTML = window.safeHTML("⏳ SAVING...");
        
        try {
            let ups = [];
            for(let rowKey of editzBulkModifiedTracking) {
                let r = editzBulkStagingArray.find(x => x['_RowKey'] === rowKey);
                if(!r) continue;
                
                // Compare to finalResults to get ONLY the changed columns
                let orig = finalResults.find(x => x['_RowKey'] === rowKey);
                let payload = {};
                Object.keys(r).forEach(k => {
                    if(k !== '_RowKey' && r[k] !== orig[k]) {
                        let dbCol = colMap[k];
                        if(dbCol) payload[dbCol] = r[k];
                    }
                });
                
                if(Object.keys(payload).length > 0) {
                    let [pNo, di] = rowKey.split(':::');
                    ups.push({ p: pNo, d: di, pay: payload });
                }
            }
            
            if(ups.length > 0) {
                // Bulk updates using Promise.all
                await Promise.all(ups.map(u => supabaseClient.from('full_landed_costs').update(u.pay).eq('parcel_no', u.p).eq('di_item_id', u.d)));
            }
            
            setMasterStatus(`Saved ${ups.length} items!`, "mod-success");
            editzBulkModifiedTracking.clear();
            document.getElementById('editzBulkModal').style.display = 'none';
            btn.innerHTML = window.safeHTML(oldText);
            await loadData(true);
            setTimeout(() => setMasterStatus("Ready.", "status-idle"), 2000);
            
        } catch(err) {
            sysLog(err.message, true);
            setMasterStatus("Error in Batch Commit", "mod-error");
            alert("Error during commit: " + err.message);
            btn.innerHTML = window.safeHTML(oldText);
        }
    };
    // --- END EDITZ BULK EDIT SYSTEM ---

    function fmtKey(key) { let p = key.split(":::"); return { nn: p[0]||"", np: p[1]||"", in: p[2]||"Unknown", sp: p[3]||"" }; }
    async function updateDBCheckbox(chk, rowKey, dbCol) {
        try {
            let val = chk.checked;
            sysLog(`Edit: [${dbCol}] to [${val}] on [${rowKey}]`);
            setMasterStatus("Saving...", "mod-working");
            let [pNo, di] = rowKey.split(':::');
            const { error } = await supabaseClient.from('full_landed_costs').update({ [dbCol]: val }).eq('parcel_no', pNo).eq('di_item_id', di);
            if (error) throw error;
            setMasterStatus("Saved!", "mod-success");
            await loadData(true);
        } catch (err) {
            sysLog(err.message, true);
            setMasterStatus("Error", "mod-error");
            chk.checked = !chk.checked;
        }
    }

    function buildCatalogCache() { 
        catalogCache = {}; 
        catalogByName = {}; 
        window.uuidMap = {};
        window.uuidToNameMap = {};
        window.uuidToAllNamesMap = {};

        finalResults.forEach(r => { 
            let nn = String(r['Neogleamz Name']||"").trim(); 
            let np = String(r['Neogleamz Product']||"").trim(); 
            let inam = String(r['Item Name']||"Unknown").trim(); 
            let sp = String(r['Specification']||"").trim(); 
            let k = nn ? `${nn}:::${np}:::(Grouped Raw Items):::(Mixed Specs)` : `:::${np}:::${inam}:::${sp}`; 
            if (k === ":::::::::Unknown:::") return; 
            
            let parcelNo = r['Parcel No'] || '';
            
            // Register UUID mappings
            if (r.item_uuid) {
                if (!window.uuidToAllNamesMap[r.item_uuid]) window.uuidToAllNamesMap[r.item_uuid] = [];
                
                // Safely map RECIPE items ONLY if they are truly recipes
                if (parcelNo === 'RECIPE_AUTO' && np) {
                    window.uuidMap[`RECIPE:::${np}`] = r.item_uuid;
                    window.uuidToNameMap[r.item_uuid] = `RECIPE:::${np}`;
                    if(!window.uuidToAllNamesMap[r.item_uuid].includes(`RECIPE:::${np}`)) window.uuidToAllNamesMap[r.item_uuid].push(`RECIPE:::${np}`);
                    return; // DO NOT add recipes to raw inventory catalogCache!
                }
                
                // Track the EXACT catalogCache key for reverse mapping!
                window.uuidMap[k] = r.item_uuid;
                
                // It's a raw material. Ensure uuidToNameMap uses the full catalog key, not just the short name!
                // (But only if not already mapped to a RECIPE by a previous row)
                if (!window.uuidToNameMap[r.item_uuid] || !window.uuidToNameMap[r.item_uuid].startsWith('RECIPE:::')) {
                    window.uuidToNameMap[r.item_uuid] = k;
                }
                
                // Map BOTH the full catalog key and the short name for reverse lookup!
                if(!window.uuidToAllNamesMap[r.item_uuid].includes(k)) window.uuidToAllNamesMap[r.item_uuid].push(k);
                
                if(nn) {
                    window.uuidMap[nn] = r.item_uuid;
                    if(!window.uuidToAllNamesMap[r.item_uuid].includes(nn)) window.uuidToAllNamesMap[r.item_uuid].push(nn);
                }
            }

            if(!catalogCache[k]) {
                catalogCache[k] = { 
                    item_uuid: r.item_uuid,
                    neoName: nn, 
                    neoProd: np, 
                    itemName: nn ? "(Grouped Raw Items)" : inam, 
                    spec: nn ? "(Mixed Specs)" : sp, 
                    totalCostSum: 0, 
                    totalQty: 0, 
                    _rn: new Set(), 
                    _rs: new Set(), 
                    is_3d_print: false, 
                    is_filament: false,
                    print_time_mins: 0,
                    is_anchor: (r['Parcel No'] === 'ORPHAN_PARCEL' || r['Parcel No'] === 'RECIPE_AUTO')
                };
            } else if (r['Parcel No'] !== 'ORPHAN_PARCEL' && r['Parcel No'] !== 'RECIPE_AUTO') {
                catalogCache[k].is_anchor = false;
            }
            if (r['3D Print'] === true) catalogCache[k].is_3d_print = true;
            if (r['Filament'] === true) catalogCache[k].is_filament = true;
            if (parseFloat(r['Print Time']) > 0) catalogCache[k].print_time_mins = parseFloat(r['Print Time']);

            catalogCache[k]._rn.add(inam); 
            if(sp) catalogCache[k]._rs.add(sp); 
            let rawQty = parseFloat(r['Quantity']) || 1; 
            let mult = parseFloat(r['Lot Multiplier']) || 1; 
            let actualPieces = rawQty * mult; 
            catalogCache[k].totalCostSum += (parseFloat(r['Total Landed Cost ($)']) || 0); 
            catalogCache[k].totalQty += actualPieces; 
        }); 
        Object.keys(catalogCache).forEach(k => { 
            const item = catalogCache[k];
            item.avgUnitCost = item.totalCostSum / (item.totalQty || 1); 
            if(item._rn && item._rn.size === 1) item.itemName = Array.from(item._rn)[0]; 
            if(item._rs) { 
                if(item._rs.size === 1) item.spec = Array.from(item._rs)[0]; 
                else if(item._rs.size === 0) item.spec = ""; 
            }
            // Populate secondary lookup maps
            if (item.itemName) catalogByName[item.itemName] = item;
            if (item.neoName) catalogByName[item.neoName] = item;
            catalogByName[k] = item;
        }); 
    }
    
        // Removed legacy calculateProductTotal from global scope if it was here.
        // It now lives in neogleamz-engine.js if needed.
    const partSelectorObserver = new ResizeObserver((entries) => {
        for (let entry of entries) {
            let ps = entry.target;
            if(ps.offsetWidth === 0) return;
            let maxChars = Math.max(30, Math.floor(ps.clientWidth / 5.8));
            Array.from(ps.options).forEach(opt => {
                let fTxt = opt.getAttribute('data-fulltxt');
                if(fTxt) {
                    if(fTxt.length > maxChars) {
                        let splitIdx = fTxt.lastIndexOf('   ━━━━   ');
                        if (splitIdx !== -1) {
                            let priceStr = fTxt.substring(splitIdx);
                            let nameStr = fTxt.substring(0, splitIdx);
                            let availChars = maxChars - priceStr.length;
                            if(availChars > 15) {
                                opt.innerText = nameStr.substring(0, availChars - 3) + '...' + priceStr;
                            } else {
                                opt.innerText = fTxt.substring(0, maxChars - 3) + '...';
                            }
                        } else {
                            opt.innerText = fTxt.substring(0, maxChars - 3) + '...';
                        }
                    } else {
                        opt.innerText = fTxt;
                    }
                }
            });
        }
    });

    function populateDropdowns() { 
        try { 
            let retailRecipes = []; let subRecipes = []; let printRecipes = []; let labelRecipes = []; let barcodeLabels = [];
            Object.keys(productsDB).sort().forEach(p => {
                let cost = getEngineTrueCogs(p).toFixed(2);
                let pData = productsDB[p] || {};
                let iconStr = pData.is_3d_print ? '🖨️' : (pData.is_label ? (pData.label_emoji || '🏷️') : (isSubassemblyDB[p] ? '⚙️' : '📦'));
                let htmlStr = `<option value="RECIPE:::${p}">[Product] ${p}   💰 $${cost}/unit</option>`.replace('[Product]', iconStr);
                if(pData.is_3d_print) printRecipes.push(htmlStr);
                else if(pData.is_label) labelRecipes.push(htmlStr);
                else if(isSubassemblyDB[p]) subRecipes.push(htmlStr);
                else retailRecipes.push(htmlStr);
                
                let barcodeStr = `<option value="BARCODE_LABEL:::${p}">🏷️ [Barcode] ${p}   💰 $0.00/unit</option>`;
                barcodeLabels.push(barcodeStr);
            });

            let recipesHtml = `<optgroup label="📦 RETAIL PRODUCTS">${retailRecipes.join('')}</optgroup>`;
            if(subRecipes.length > 0) recipesHtml += `<optgroup label="⚙️ SUB-ASSEMBLIES">${subRecipes.join('')}</optgroup>`;
            if(printRecipes.length > 0) recipesHtml += `<optgroup label="🖨️ 3D PRINTS">${printRecipes.join('')}</optgroup>`;
            if(labelRecipes.length > 0) recipesHtml += `<optgroup label="🏷️ CUSTOM LABELS">${labelRecipes.join('')}</optgroup>`;
            if(barcodeLabels.length > 0) recipesHtml += `<optgroup label="🏷️ PRODUCT BARCODES">${barcodeLabels.join('')}</optgroup>`;

            let raws = `<optgroup label="🔩 RAW COMPONENTS (From Ledger)">` + Object.keys(catalogCache).filter(k => { let d = catalogCache[k]; if (d.is_anchor) return false; if (d.neoName && productsDB[d.neoName] && d.neoName === d.neoProd) return false; if (d.neoName && d.neoName.includes(':::')) return false; if (String(k).startsWith('RECIPE:::')) return false; return true; }).sort((a, b) => { let x = fmtKey(a), y = fmtKey(b); if (x.np && !y.np) return -1; if (!x.np && y.np) return 1; if (x.nn && !y.nn) return -1; if (!x.nn && y.nn) return 1; return x.np.localeCompare(y.np) || x.nn.localeCompare(y.nn) || x.in.localeCompare(y.in); }).map(k => { let d = catalogCache[k]; let np = d.neoProd ? `【${d.neoProd}】` : `【Uncategorized】`; let nn = d.neoName ? `🔸 ${d.neoName}` : ``; let inam = `🔩 ${d.itemName}`; let sp = d.spec && d.spec !== "(Mixed Specs)" ? `⚙️ ${d.spec}` : (d.spec === "(Mixed Specs)" ? `⚙️ (Mixed Specs)` : ``); let textParts = [np]; if (nn) textParts.push(nn); textParts.push(` |  ${inam}`); if (sp) textParts.push(` |  ${sp}`); let cost = d.avgUnitCost.toFixed(4); let fullText = textParts.join('   '); let escaped = String(fullText).replace(/"/g, '&quot;'); return `<option value="${String(k).replace(/"/g, '&quot;')}" data-fulltxt="${escaped}   💰 $${cost}">${escaped}   💰 $${cost}</option>`; }).join('') + `</optgroup>`;
            
            const ps = document.getElementById('partSelector'); if(ps) { ps.innerHTML = window.safeHTML('<option value="">-- Select a Component --</option>' + recipesHtml + raws); partSelectorObserver.observe(ps); }
            
            let sortedProducts = Object.keys(productsDB).sort((a,b) => { let oa = productsDB[a]?.is_3d_print ? 3 : (isSubassemblyDB[a] ? 2 : 1); let ob = productsDB[b]?.is_3d_print ? 3 : (isSubassemblyDB[b] ? 2 : 1); return oa !== ob ? oa - ob : a.localeCompare(b); });
            let retailProds = sortedProducts.filter(p => !isSubassemblyDB[p] && (!productsDB[p] || !productsDB[p].is_3d_print) && (!productsDB[p] || !productsDB[p].is_label));
            let subProds = sortedProducts.filter(p => isSubassemblyDB[p] && (!productsDB[p] || !productsDB[p].is_3d_print) && (!productsDB[p] || !productsDB[p].is_label));
            let printProds = sortedProducts.filter(p => productsDB[p] && productsDB[p].is_3d_print && !productsDB[p].is_label);
            let labelProds = sortedProducts.filter(p => productsDB[p] && productsDB[p].is_label);
            const mapOpts = (arr, char) => arr.map(p => `<option value="${String(p).replace(/"/g, '&quot;')}">${char} ${p}</option>`).join('');

            // Batch builds and routing can use all products — grouped like RECIPEZ
            const nwoRetail = document.getElementById('newWOProductRetail'); if(nwoRetail) nwoRetail.innerHTML = window.safeHTML('<option value="">📦 Select Retail Product</option>' + mapOpts(retailProds, '📦'));
            const nwoSub = document.getElementById('newWOProductSub'); if(nwoSub) nwoSub.innerHTML = window.safeHTML('<option value="">⚙️ Select Sub-Assembly</option>' + mapOpts(subProds, '⚙️'));
            const nwoPrint = document.getElementById('newWOProductPrint'); if(nwoPrint) nwoPrint.innerHTML = window.safeHTML('<option value="">🖨️ Select 3D Print</option>' + mapOpts(printProds, '🖨️'));

            const mboRetail = document.getElementById('multiBatchProductRetail'); if(mboRetail) mboRetail.innerHTML = window.safeHTML('<option value="">📦 Select Retail Product</option>' + mapOpts(retailProds, '📦'));
            const mboSub = document.getElementById('multiBatchProductSub'); if(mboSub) mboSub.innerHTML = window.safeHTML('<option value="">⚙️ Select Sub-Assembly</option>' + mapOpts(subProds, '⚙️'));
            const mboPrint = document.getElementById('multiBatchProductPrint'); if(mboPrint) mboPrint.innerHTML = window.safeHTML('<option value="">🖨️ Select 3D Print</option>' + mapOpts(printProds, '🖨️'));

            // (SOP dropdown now handled in openSOPMasterModal)
            
            // Aliases can link to anything — grouped like RECIPEZ
            const aliasDrop = document.getElementById('aliasRecipeSelect'); if(aliasDrop) aliasDrop.innerHTML = window.safeHTML('<option value="">-- Select Neogleamz Recipe --</option>' + (retailProds.length ? `<optgroup label="📦 RETAIL PRODUCTS">${mapOpts(retailProds, '📦')}</optgroup>` : '') + (subProds.length ? `<optgroup label="⚙️ SUB-ASSEMBLIES">${mapOpts(subProds, '⚙️')}</optgroup>` : '') + (printProds.length ? `<optgroup label="🖨️ 3D PRINTS">${mapOpts(printProds, '🖨️')}</optgroup>` : '') + (labelProds.length ? `<optgroup label="🏷️ CUSTOM LABELS">${mapOpts(labelProds, '🏷️')}</optgroup>` : ''));

        } catch(e) {}
    }
