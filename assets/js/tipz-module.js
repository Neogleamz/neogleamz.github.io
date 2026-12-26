    let currentTipzData = [];
    let currentNewTipPriority = 'Medium';

    // Stored suggestions are database rich text: they go through the strict stored-text sanitizer before
    // they are embedded. If that engine helper is missing, the text is shown escaped (fail closed, never raw).
    function tipzStoredHTML(html) {
        if (typeof window.safeStoredHTML === 'function') return window.safeStoredHTML(html);
        const div = document.createElement('div');
        div.textContent = (html === null || html === undefined) ? '' : String(html);
        return div.innerHTML;
    }
    
    function setNewTipPriority(prio) {
        currentNewTipPriority = prio;
        const h = document.getElementById('newTipPrioHigh');
        const m = document.getElementById('newTipPrioMed');
        const l = document.getElementById('newTipPrioLow');
        
        [h,m,l].forEach(btn => {
            btn.style.background = 'transparent';
            btn.style.color = 'var(--text-muted)';
            btn.style.borderColor = 'var(--border-color)';
        });
        
        if(prio === 'High') { h.style.background = '#ef444420'; h.style.color = '#ef4444'; h.style.borderColor = '#ef444440'; }
        else if(prio === 'Medium') { m.style.background = '#f59e0b20'; m.style.color = '#f59e0b'; m.style.borderColor = '#f59e0b40'; }
        else if(prio === 'Low') { l.style.background = '#3b82f620'; l.style.color = '#3b82f6'; l.style.borderColor = '#3b82f640'; }
    }

    async function fetchAndRenderTipz() {
        const container = document.getElementById('tipzListContainer');
        container.innerHTML = window.safeHTML(`<div style="text-align:center; color:var(--text-muted); padding: 20px;">Loading Tipz...</div>`);
        
        try {
            if (typeof supabaseClient === 'undefined') {
                container.innerHTML = window.safeHTML(`<div style="text-align:center; color:#ef4444; padding: 20px;">Supabase client not found. Cannot load tipz.</div>`);
                return;
            }
            
            const { data, error } = await supabaseClient.from('tipz').select('*').order('created_at', { ascending: false });
            
            if (error) {
                console.warn("Could not fetch tipz:", error);
                if (error.code === 'PGRST204') {
                    container.innerHTML = window.safeHTML(`<div style="text-align:center; color:#ef4444; padding: 20px;">Schema error: It looks like you haven't added the priority & status columns yet! Run the SQL snippet.</div>`);
                } else {
                    let errMsg = `<div style="text-align:center; color:#ef4444; padding: 20px;">Failed to load tipz: ${error.message}</div>`;
                    container.innerHTML = window.safeHTML(errMsg);
                }
                return;
            }
            
            currentTipzData = data || [];
            
            // Client-side Sort: Rank by status (Open first) then Priority (High > Medium > Low) then Date (Newest first)
            const priorityWeight = { "High": 3, "Medium": 2, "Low": 1, "None": 0 };
            currentTipzData.sort((a,b) => {
                let statusA = a.status || "Open";
                let statusB = b.status || "Open";
                if(statusA !== statusB) return statusA === "Closed" ? 1 : -1;
                
                let pA = priorityWeight[a.priority || "Medium"] || 0;
                let pB = priorityWeight[b.priority || "Medium"] || 0;
                if(pA !== pB) return pB - pA;
                
                return new Date(b.created_at) - new Date(a.created_at);
            });
            
            if (currentTipzData.length === 0) {
                container.innerHTML = window.safeHTML(`<div style="text-align:center; color:var(--text-muted); padding: 20px;">No tipz submitted yet! Be the first!</div>`);
                return;
            }
            
            let html = `<div style="display:flex; flex-direction:column; gap:8px;">`;
            const rtToolbarHtml = typeof getRTToolbar === 'function' ? getRTToolbar() : '';
            
            const prioBtn = (t, label, color, isAct) => 
                `<button style="font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px; cursor:pointer; transition:0.2s; background:${isAct ? color+'20' : 'transparent'}; color:${isAct ? color : 'var(--text-muted)'}; border:1px solid ${isAct ? color+'40' : 'var(--border-color)'}; margin-right:2px;" data-click="click_setTipzPriority" data-id="${t.id}" data-label="${label === 'Med' ? 'Medium' : label}">${label}</button>`;

            currentTipzData.forEach(t => {
                let st = t.status || 'Open';
                let pr = t.priority || 'Medium';
                
                let stColor = st === 'Closed' ? '#10b981' : '#8b5cf6';
                let opacity = st === 'Closed' ? '0.6' : '1';
                
                html += `
                <div class="sop-step-row" style="background:var(--bg-panel); border:1px solid var(--border-color); border-radius:8px; padding:6px 10px; opacity: ${opacity}; display:flex; flex-direction:column; gap:4px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                    <div style="display:flex; flex-direction:row; justify-content:space-between; align-items:center; gap:8px;">
                        <div class="sop-controls-container hover-opacity-full" style="flex-grow:1; opacity: 0.3; transition: opacity 0.2s; overflow-x:auto;">
                            ${rtToolbarHtml}
                        </div>
                        
                        <div style="display:flex; align-items:center; flex-shrink:0;">
                            ${prioBtn(t, 'High', '#ef4444', pr === 'High')}
                            ${prioBtn(t, 'Med', '#f59e0b', pr === 'Medium')}
                            ${prioBtn(t, 'Low', '#3b82f6', pr === 'Low')}
                            <span style="margin:0 4px; color:var(--border-color);">|</span>
                            <span style="font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px; background:${stColor}20; color:${stColor}; border:1px solid ${stColor}40; cursor:pointer;" data-click="click_toggleTipzStatus" data-id="${t.id}" data-st="${st}" title="Click to Toggle Status">${st}</span>
                            <button class="icon-btn" style="width:20px; height:20px; padding:0; font-size:12px; color:#ef4444; margin-left:4px;" data-click="click_deleteTipz" data-id="${t.id}" title="Delete Tip">🗑️</button>
                        </div>
                    </div>
                    
                    <div class="sop-text-container" style="border:1px solid transparent; border-radius:4px; transition:0.2s;">
                        <div id="tip_editor_${t.id}" class="sop-text-rich" contenteditable="true" data-id="${t.id}" data-blur="blur_saveTipzInline" data-focus="focus_tipzEditorHighlight" style="font-size:14px; color:var(--text-main); line-height:1.4; outline:none; min-height:22px; padding:2px 4px;">${tipzStoredHTML(t.suggestion)}</div>
                    </div>
                </div>`;
            });
            html += `</div>`;
            container.innerHTML = window.safeHTML(html);
        } catch (error) {
            console.error(error);
            let errMsg = `<div style="text-align:center; color:#ef4444; padding: 20px;">Exception fetching tipz: ${error.message}</div>`;
            container.innerHTML = window.safeHTML(errMsg);
        }
    }

    function openTipzModal() {
        document.getElementById('tipzModal').style.display = 'flex';
        document.getElementById('tipzTextarea').innerHTML = '';
        if (typeof getRTToolbar === 'function') {
            document.getElementById('tipzMainToolbar').innerHTML = getRTToolbar();
        }
        setNewTipPriority('Medium');
        fetchAndRenderTipz();
        setTimeout(() => document.getElementById('tipzTextarea').focus(), 100);
    }
    
    function closeTipzModal() {
        document.getElementById('tipzModal').style.display = 'none';
    }
    
    async function submitTipzSuggestion() {
        const textElement = document.getElementById('tipzTextarea');
        let text = textElement.innerHTML;
        
        // Basic check if it's empty or just whitespace/br tags
        if (!textElement.textContent.trim() && !text.includes('<img')) {
            alert("Please enter a suggestion before submitting.");
            return;
        }
        
        const prio = currentNewTipPriority;
        
        try {
            if (typeof supabaseClient !== 'undefined') {
                const userEmail = localStorage.getItem('neo_user_email') || document.getElementById('loginEmail')?.value || 'unknown_user';
                
                const { error } = await supabaseClient.from('tipz').insert({ 
                    suggestion: text,
                    user_email: userEmail,
                    priority: prio,
                    status: 'Open'
                });
                
                if (error) {
                    console.warn("Tipz table insert failed.", error);
                    alert("Failed to submit suggestion. Error: " + error.message);
                    return;
                }
            }
            textElement.innerHTML = '';
            setNewTipPriority('Medium');
            fetchAndRenderTipz();
        } catch (error) {
            console.error("Tipz submission error:", error);
            alert("Failed to submit suggestion.");
        }
    }

    async function saveTipzInline(id) {
        let editor = document.getElementById(`tip_editor_${id}`);
        if (!editor) return;
        
        let newHtml = editor.innerHTML;
        editor.parentElement.style.border = '1px solid transparent';
        editor.parentElement.style.background = 'transparent';
        
        let originalText = currentTipzData.find(x => x.id === id)?.suggestion || '';
        if (newHtml === originalText) return; // No change
        
        // Prevent empty save
        if (!editor.textContent.trim() && !newHtml.includes('<img')) {
            alert("Tip cannot be empty. Deleting instead?");
            editor.innerHTML = window.safeHTML(tipzStoredHTML(originalText));
            return;
        }
        
        const {error} = await supabaseClient.from('tipz').update({suggestion: newHtml}).eq('id', id);
        if(!error) {
            // Update local cache so next blur doesn't think it changed
            let t = currentTipzData.find(x => x.id === id);
            if (t) t.suggestion = newHtml;
        } else {
            alert("Error updating: " + error.message);
        }
    }

    // Delegator targets (data-blur / data-focus tokens on the tip editor; replace the dead inline onblur / onfocus).
    const tipzSavesInFlight = new Set();
    window.saveTipzInline = saveTipzInline;
    window.blur_saveTipzInline = async function(el) {
        const raw = el.getAttribute('data-id');
        const id = raw === null || raw.trim() === '' ? NaN : Number(raw);
        if (!Number.isFinite(id)) return;
        if (tipzSavesInFlight.has(id)) return; // fast blur-focus-blur must not write twice
        tipzSavesInFlight.add(id);
        try {
            await window.saveTipzInline(id);
        } catch (err) {
            console.error('Tipz inline save failed:', err);
        } finally {
            tipzSavesInFlight.delete(id);
        }
    };
    window.focus_tipzEditorHighlight = function(el) {
        if (!el.parentElement) return;
        el.parentElement.style.border = '1px solid #0ea5e9';
        el.parentElement.style.background = 'var(--bg-input)';
    };

    async function deleteTipz(id) {
        if(confirm("Are you sure you want to permanently delete this Tip?")) {
            const {error} = await supabaseClient.from('tipz').delete().eq('id', id);
            if(!error) fetchAndRenderTipz();
            else alert("Error deleting: " + error.message);
        }
    }

    async function setTipzPriority(id, prio) {
        const {error} = await supabaseClient.from('tipz').update({priority: prio}).eq('id', id);
        if(!error) fetchAndRenderTipz();
        else alert("Error updating priority: " + error.message);
    }

    async function toggleTipzStatus(id, currentStatus) {
        let newStatus = currentStatus === 'Open' ? 'Closed' : 'Open';
        const {error} = await supabaseClient.from('tipz').update({status: newStatus}).eq('id', id);
        if(!error) fetchAndRenderTipz();
        else alert("Error updating status: " + error.message);
    }
