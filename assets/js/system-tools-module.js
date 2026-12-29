/**
 * @typedef {Object} AppSettingsRow
 * @property {string} setting_key
 * @property {any} setting_value
 * @property {string|null} description
 */
/* global sysLog, prompt, loadParserConfig, setSysProgress, DOMParser, XLSX, FileReader, loadParcelConfig, executeWithButtonAction, setMasterStatus, loadData, showToast, TextDecoder */
/* eslint-disable no-unused-vars */
// --- 12. PARSERS & FILE SYNC ---
function setModuleStatus(id, m, t) { try{let e=document.getElementById(id); e.innerText=m; e.className=`mod-status ${t}`;}catch(x){ console.error(x); } }

// Global Configuration Object for RegEx Settings
const DEFAULT_PARSER_RULES = {
    regexOrderNum: "DO\\d+",
    regexOrderDate: "\\d{4}-\\d{2}-\\d{2}",
    regexOrderTotal: "Total Amount:.*?[￥$]\\s*([\\d.]+)",
    regexPostage: "Postage Inclusive:.*?[￥$]\\s*([\\d.]+)",
    regexMakeup: "\\(Make up[：:]\\s*(?:US\\s*\\$|CN\\s*￥)\\s*([\\d.]+)\\)",
    regexLineItemNum: "DI\\d{11}",
    regexItemName: "DI\\d{11}\\s+([^\\n]+)",
    regexUnitPrice: "(?:US \\$|CN ￥)\\s*([\\d.]+)",
    regexQuantity: "(?:US \\$|CN ￥).*?\\n(\\d+)",
    regexSpecs: "(?:Specification model|specification|Product specifications|model|Color|size|power|Light color|Applicable Model)[：:]\\s*([^\\n\\t\\r]+)"
};
const DEFAULT_PARCEL_RULES = {
    regexParcelNum: "PN\\d{11}",
    regexActualPaid: "Actual Paid\\s*:\\s*US \\$\\s*([\\d.]+)",
    regexChargeableWeight: "Actual Chargeable Weight\\s*(\\d+)\\s*g",
    regexFeeStructure: "{FEE_NAME}\\s*(?:US \\$|CN ￥)\\s*([\\d.]+)",
    regexDeductionStructure: "{FEE_NAME}\\s*-\\s*(?:US \\$|CN ￥)\\s*([\\d.]+)",
    regexLineItemNum: "DI\\d{11}",
    regexItemName: "DI\\d{11}\\s+([^\\n]+)",
    regexQuantity: "\\n(\\d+)\\n\\d+(?:\\n|$)",
    regexGroupWeight: "\\n\\d+\\n(\\d+)(?:\\n|$)",
    regexSpecs: "(?:specification|Color|model|Product specifications|Specification model|size|power|Light color|Applicable Model)[：:]\\s*(.*)"
};

window.escapeHtmlForRegex = function(text) {
    if (!text) return "";
    return text.toString()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
};

window.PARSER_PROFILES = [];
window.ACTIVE_PROFILE_INDEX = 0;
window.PARSER_RULES = null;

window.PARCEL_PROFILES = [];
window.ACTIVE_PARCEL_PROFILE_INDEX = 0;
window.PARCEL_RULES = null;

window.loadParserConfig = function() {
    try {
        let stored = localStorage.getItem('neogleamz_parser_profiles');
        if (stored) {
            let data = JSON.parse(stored);
            window.PARSER_PROFILES = data.profiles || [{name: "Factory Default", rules: {...DEFAULT_PARSER_RULES}}];
            
            // Auto-repair missing essential keys that were wiped in v.2026.04.07.bug
            window.PARSER_PROFILES.forEach(p => {
                if(!p.rules.regexItemName) p.rules.regexItemName = DEFAULT_PARSER_RULES.regexItemName;
                if(!p.rules.regexQuantity) p.rules.regexQuantity = DEFAULT_PARSER_RULES.regexQuantity;
            });
            window.PARCEL_PROFILES.forEach(p => {
                if(!p.rules.regexGroupWeight) p.rules.regexGroupWeight = DEFAULT_PARCEL_RULES.regexGroupWeight;
            });
            // Force strict adherence on memory block 0
            if (window.PARSER_PROFILES[0] && window.PARSER_PROFILES[0].name === "Factory Default") {
                window.PARSER_PROFILES[0].rules = {...DEFAULT_PARSER_RULES};
            }

            window.ACTIVE_PROFILE_INDEX = data.active !== undefined ? data.active : 0;
            if(!window.PARSER_PROFILES[window.ACTIVE_PROFILE_INDEX]) window.ACTIVE_PROFILE_INDEX = 0;
            window.PARSER_RULES = window.PARSER_PROFILES[window.ACTIVE_PROFILE_INDEX].rules;
        } else {
            let oldStorage = localStorage.getItem('neogleamz_parser_rules');
            if (oldStorage) {
                window.PARSER_PROFILES = [
                    {name: "Factory Default", rules: {...DEFAULT_PARSER_RULES}},
                    {name: "Legacy Custom Profile", rules: JSON.parse(oldStorage)}
                ];
                window.ACTIVE_PROFILE_INDEX = 1;
                window.PARSER_RULES = window.PARSER_PROFILES[1].rules;
            } else {
                window.PARSER_PROFILES = [{name: "Factory Default", rules: {...DEFAULT_PARSER_RULES}}];
                window.ACTIVE_PROFILE_INDEX = 0;
                window.PARSER_RULES = window.PARSER_PROFILES[0].rules;
            }
        }
    } catch(e) {
        sysLog("Parser profile load failed: " + e.message, true);
        window.PARSER_PROFILES = [{name: "Factory Default", rules: {...DEFAULT_PARSER_RULES}}];
        window.ACTIVE_PROFILE_INDEX = 0;
        window.PARSER_RULES = window.PARSER_PROFILES[0].rules;
    }
};

window.saveStorageProfiles = function() {
    localStorage.setItem('neogleamz_parser_profiles', JSON.stringify({
        active: window.ACTIVE_PROFILE_INDEX,
        profiles: window.PARSER_PROFILES
    }));
};

window.getCurrentUIRules = function() {
    return {
        regexOrderNum: document.getElementById('regexOrderNum').value.trim(),
        regexOrderDate: document.getElementById('regexOrderDate').value.trim(),
        regexOrderTotal: document.getElementById('regexOrderTotal').value.trim(),
        regexPostage: document.getElementById('regexFeeStructure').value.trim(),
        regexMakeup: document.getElementById('regexSecondaryFee').value.trim(),
        regexLineItemNum: document.getElementById('regexLineItemNum').value.trim(),
        regexItemName: document.getElementById('regexItemName').value.trim(),
        regexQuantity: document.getElementById('regexQuantity').value.trim(),
        regexUnitPrice: document.getElementById('regexUnitPrice').value.trim(),
        regexSpecs: document.getElementById('regexSpecs').value.trim()
    };
};

window.toggleRawOrderView = function() {
    let ta = document.getElementById('liveRegexPlaygroundPayload');
    let btn = document.getElementById('btnToggleView');
    if (window._isOrderRawView) {
        ta.value = window.__LATEST_RAW_ORDER_DUMP || "";
        window._isOrderRawView = false;
        if (btn) btn.innerHTML = window.safeHTML("👁️ VIEW SOURCE HTML");
    } else {
        ta.value = window.__LATEST_RAW_ORDER_HTML_DUMP || "No HTML source cached. Please run a test or import sandbox.";
        window._isOrderRawView = true;
        if (btn) btn.innerHTML = window.safeHTML("👁️ VIEW EXTRACTED TEXT");
    }
    window.evaluateAllRegex();
};

window.openParserConfig = function() {
    window.openGlobalRegexPlayground("orders");
};

window.renderPresetDropdown = function() {
    let sel = document.getElementById('regexPresetSelect');
    if(!sel) return;
    sel.innerHTML = window.safeHTML("");
    window.PARSER_PROFILES.forEach((p, idx) => {
        let opt = document.createElement('option');
        opt.value = idx; opt.innerText = p.name;
        if(idx === window.ACTIVE_PROFILE_INDEX) opt.selected = true;
        sel.appendChild(opt);
    });
    
    let btnDelete = document.getElementById('btnDeletePreset');
    let btnOver = document.getElementById('btnOverwritePreset');
    if (window.ACTIVE_PROFILE_INDEX === 0) {
        if(btnDelete) btnDelete.style.display = 'none';
        if(btnOver) btnOver.style.display = 'none';
    } else {
        if(btnDelete) btnDelete.style.display = 'inline-block';
        if(btnOver) btnOver.style.display = 'inline-block';
    }
};
window.closeParserConfig = function() { document.getElementById('globalRegexPlaygroundModalContainer').style.display = 'none'; };

window.restoreDefaultParserRules = function() {
    let sel = document.getElementById('regexPresetSelect');
    if (sel) { sel.value = 0; window.loadSelectedRegexPreset(); }
};

window.loadSelectedRegexPreset = function() {
    let sel = document.getElementById('regexPresetSelect');
    window.ACTIVE_PROFILE_INDEX = parseInt(sel.value);
    window.PARSER_RULES = window.PARSER_PROFILES[window.ACTIVE_PROFILE_INDEX].rules;
    window.saveStorageProfiles();
    window.openParserConfig();
};

window.saveRegexPresetAsNew = function() {
    let name = prompt("Enter a name for this new Extraction Profile:");
    if(!name || name.trim() === "") { sysLog("Validation Error: Profile name cannot be empty.", true); return; }
    window.PARSER_PROFILES.push({name: name.trim(), rules: window.getCurrentUIRules()});
    window.ACTIVE_PROFILE_INDEX = window.PARSER_PROFILES.length - 1;
    window.PARSER_RULES = window.PARSER_PROFILES[window.ACTIVE_PROFILE_INDEX].rules;
    window.saveStorageProfiles();
    window.renderPresetDropdown();
    sysLog(`Success: Saved new profile: ${name}`);
    alert(`Successfully saved new profile: ${name}`);
};

window.overwriteCurrentRegexPreset = function() {
    if(window.ACTIVE_PROFILE_INDEX === 0) { sysLog("Validation Error: Cannot overwrite the Factory Default profile.", true); alert("Cannot overwrite the Factory Default profile."); return; }
    let cur = window.PARSER_PROFILES[window.ACTIVE_PROFILE_INDEX];
    if(confirm(`Overwrite profile [ ${cur.name} ] with the current visual rules?`)) {
        cur.rules = window.getCurrentUIRules();
        window.PARSER_RULES = cur.rules;
        window.saveStorageProfiles();
        sysLog(`Success: Profile [ ${cur.name} ] automatically updated!`);
        alert(`Profile [ ${cur.name} ] automatically updated!`);
    }
};

window.deleteRegexPreset = function() {
    if(window.ACTIVE_PROFILE_INDEX === 0) { sysLog("Validation Error: Factory Default cannot be deleted.", true); alert("Factory Default cannot be deleted."); return; }
    let cur = window.PARSER_PROFILES[window.ACTIVE_PROFILE_INDEX];
    if(confirm(`DANGER: Are you sure you want to completely erase the [ ${cur.name} ] profile?`)) {
        window.PARSER_PROFILES.splice(window.ACTIVE_PROFILE_INDEX, 1);
        window.ACTIVE_PROFILE_INDEX = 0; // fallback to default
        window.PARSER_RULES = window.PARSER_PROFILES[0].rules;
        window.saveStorageProfiles();
        sysLog(`Success: Profile [ ${cur.name} ] deleted!`);
        window.openParserConfig();
    }
};

window.__LATEST_RAW_ORDER_DUMP = "";

window.UI_COLOR_MAP = {
    regexOrderNum: { text: '#ec4899', bg: 'rgba(236,72,153,0.4)' },
    regexParcelNum: { text: '#ec4899', bg: 'rgba(236,72,153,0.4)' },
    regexOrderDate: { text: '#8b5cf6', bg: 'rgba(139,92,246,0.4)' },
    regexActualPaid: { text: '#8b5cf6', bg: 'rgba(139,92,246,0.4)' },
    regexOrderTotal: { text: '#10b981', bg: 'rgba(16,185,129,0.4)' },
    regexChargeableWeight: { text: '#10b981', bg: 'rgba(16,185,129,0.4)' },
    regexPostage: { text: '#f43f5e', bg: 'rgba(244,63,94,0.4)' },
    regexSecondaryFee: { text: '#d946ef', bg: 'rgba(217,70,239,0.4)' },
    regexFeeStructure: { text: '#f43f5e', bg: 'rgba(244,63,94,0.4)' },
    regexDeductionStructure: { text: '#d946ef', bg: 'rgba(217,70,239,0.4)' },
    regexLineItemNum: { text: '#06b6d4', bg: 'rgba(6,182,212,0.4)' },
    regexParcelLineItemNum: { text: '#06b6d4', bg: 'rgba(6,182,212,0.4)' },
    regexItemName: { text: '#eab308', bg: 'rgba(234,179,8,0.4)' },
    regexParcelItemName: { text: '#eab308', bg: 'rgba(234,179,8,0.4)' },
    regexUnitPrice: { text: '#84cc16', bg: 'rgba(132,204,22,0.4)' },
    regexQuantity: { text: '#3b82f6', bg: 'rgba(59,130,246,0.4)' },
    regexParcelQuantity: { text: '#3b82f6', bg: 'rgba(59,130,246,0.4)' },
    regexGroupWeight: { text: '#a855f7', bg: 'rgba(168,85,247,0.4)' },
    regexSpecs: { text: '#f59e0b', bg: 'rgba(245,158,11,0.4)' },
    regexParcelSpecs: { text: '#f59e0b', bg: 'rgba(245,158,11,0.4)' }
};

window._regexParseTimer = null;
window.evaluateAllRegex = function() {
    clearTimeout(window._regexParseTimer);
    window._regexParseTimer = setTimeout(() => {
        let ids = [];
        if (window.EXTRACTOR_CONFIGS && window.EXTRACTOR_CONFIGS.orders) {
            window.EXTRACTOR_CONFIGS.orders.groups.forEach(g => g.fields.forEach(f => ids.push(f.id)));
        }
        
        let targetTxt = document.getElementById('liveRegexPlaygroundPayload').value || "";
        let searchQ = (document.getElementById('liveRegexSearchBox')?.value || "").trim();
        
        let regionsToHighlight = [];
        if (searchQ) {
            try {
                let searchRegex = new RegExp(searchQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
                let searchIter;
                if(String.prototype.matchAll) searchIter = targetTxt.matchAll(searchRegex);
                if (searchIter) {
                    for (const m of searchIter) {
                        regionsToHighlight.push({ start: m.index, end: m.index + m[0].length, id: 'SEARCH' });
                    }
                }
            } catch(e) { console.error(e); }
        }

        ids.forEach(id => {
            let extractedArray = window.evaluateLiveRegex(id, targetTxt, true); // true = raw array bypass
            if (extractedArray && extractedArray.length > 0) {
                extractedArray.forEach(extObj => {
                    if(extObj.str && extObj.str.trim() !== '') {
                        regionsToHighlight.push({ start: extObj.start, end: extObj.end, id: id });
                    }
                });
            }
        });

        // Sort descending because we insert spans index-forward
        regionsToHighlight.sort((a,b) => a.start - b.start);

        let safeTxt = "";
        let lastIndex = 0;
        
        regionsToHighlight.forEach(region => {
            if (region.start < lastIndex) return; // skip overlap
            if (region.end <= region.start) return; // skip empty
            
            let cID = region.id;
            let textColor = '#10b981';
            let bgColor = 'rgba(16,185,129,0.4)';
            
            if (cID === 'SEARCH') {
                textColor = '#f59e0b';
                bgColor = 'rgba(245,158,11,0.6)';
            } else if (window.UI_COLOR_MAP[cID]) {
                textColor = window.UI_COLOR_MAP[cID].text;
                bgColor = window.UI_COLOR_MAP[cID].bg;
            }

            safeTxt += window.escapeHtmlForRegex(targetTxt.substring(lastIndex, region.start));
            let matchText = window.escapeHtmlForRegex(targetTxt.substring(region.start, region.end));
            safeTxt += `<mark style="background:${bgColor}; color:${textColor}; border-radius:3px; box-shadow:0 0 5px ${bgColor.replace('0.4','0.5').replace('0.6','0.8')}; padding:1px 0;">${matchText}</mark>`;
            lastIndex = region.end;
        });
        
        safeTxt += window.escapeHtmlForRegex(targetTxt.substring(lastIndex));

        let hlLayer = document.getElementById('liveRegexHighlightLayer');
        if(hlLayer) hlLayer.innerHTML = window.safeHTML(safeTxt);

    }, 300);
};

window.evaluateLiveRegex = function(id, manualTargetTxt = null, returnAll = false) {
    let el = document.getElementById(id);
    let inputStr = el ? (el.value || "") : "";
    let targetTxt = manualTargetTxt !== null ? manualTargetTxt : document.getElementById('liveRegexPlaygroundPayload').value;
    let badge = document.getElementById('eval_' + id);
    
    if(!badge) return null;

    if(!inputStr || inputStr.trim() === "") {
        badge.innerText = "Empty Rule"; badge.style.color = "#cbd5e1"; return null;
    }
    
    try {
        let regexSingle = new RegExp(inputStr, "di");
        let singleMatch = targetTxt.match(regexSingle);
        
        // Setup global iterator map safely
        let globalRegex = new RegExp(inputStr, "dgi");
        let allMatchesIter;
        if(String.prototype.matchAll) {
            allMatchesIter = targetTxt.matchAll(globalRegex);
        } else {
            // Polyfill if matchAll somehow fails
            return null;
        }

        let allResults = [];
        for (const m of allMatchesIter) {
            if (returnAll) {
                let val = m[1] !== undefined ? m[1] : m[0];
                let sIndex = m.index;
                if (m.indices && m.indices[1]) {
                    sIndex = m.indices[1][0];
                } else if (m[1] !== undefined && m[0] && m[1]) {
                    let offset = m[0].lastIndexOf(m[1]);
                    if (offset !== -1) sIndex += offset;
                }
                allResults.push({ str: val, start: sIndex, end: sIndex + val.length });
            } else {
                allResults.push(m[1] !== undefined ? m[1] : m[0]);
            }
        }

        if(singleMatch && allResults.length > 0) {
            let result = singleMatch[1] !== undefined ? singleMatch[1] : singleMatch[0];
            badge.innerText = `Matched (${allResults.length}): [ ${result} ]`;
            badge.style.color = window.UI_COLOR_MAP[id] ? window.UI_COLOR_MAP[id].text : "#10b981";
            
            return returnAll ? allResults : result;
        } else {
            badge.innerText = "NO MATCH";
            badge.style.color = "#ef4444"; // red
            return null;
        }
    } catch(e) {
        sysLog("Regex live parse error: " + e.message, true);
        badge.innerText = "SYNTAX ERR";
        badge.style.color = "#ef4444";
        return null;
    }
};

// Bootstrap Configuration
loadParserConfig();

window.loadParcelConfig = function() {
    try {
        let stored = localStorage.getItem('neogleamz_parcel_profiles');
        if (stored) {
            let data = JSON.parse(stored);
            window.PARCEL_PROFILES = data.profiles || [{name: "Factory Default", rules: {...DEFAULT_PARCEL_RULES}}];
            window.ACTIVE_PARCEL_PROFILE_INDEX = data.active !== undefined ? data.active : 0;
            if(!window.PARCEL_PROFILES[window.ACTIVE_PARCEL_PROFILE_INDEX]) window.ACTIVE_PARCEL_PROFILE_INDEX = 0;
            window.PARCEL_RULES = window.PARCEL_PROFILES[window.ACTIVE_PARCEL_PROFILE_INDEX].rules;
        } else {
            window.PARCEL_PROFILES = [{name: "Factory Default", rules: {...DEFAULT_PARCEL_RULES}}];
            window.ACTIVE_PARCEL_PROFILE_INDEX = 0;
            window.PARCEL_RULES = window.PARCEL_PROFILES[0].rules;
        }
    } catch(e) {
        sysLog("Highlight overlay error: " + e.message, true);
        window.PARCEL_PROFILES = [{name: "Factory Default", rules: {...DEFAULT_PARCEL_RULES}}];
        window.ACTIVE_PARCEL_PROFILE_INDEX = 0;
        window.PARCEL_RULES = window.PARCEL_PROFILES[0].rules;
    }
};

window.saveParcelProfiles = function() {
    localStorage.setItem('neogleamz_parcel_profiles', JSON.stringify({
        active: window.ACTIVE_PARCEL_PROFILE_INDEX,
        profiles: window.PARCEL_PROFILES
    }));
};

window.getCurrentParcelUIRules = function() {
    return {
        regexParcelNum: document.getElementById('regexParcelNum').value.trim(),
        regexActualPaid: document.getElementById('regexActualPaid').value.trim(),
        regexChargeableWeight: document.getElementById('regexChargeableWeight').value.trim(),
        regexFeeStructure: document.getElementById('regexFeeStructure').value.trim(),
        regexDeductionStructure: document.getElementById('regexDeductionStructure').value.trim(),
        regexLineItemNum: document.getElementById('regexParcelLineItemNum').value.trim(),
        regexItemName: document.getElementById('regexParcelItemName').value.trim(),
        regexQuantity: document.getElementById('regexParcelQuantity').value.trim(),
        regexGroupWeight: document.getElementById('regexGroupWeight').value.trim(),
        regexSpecs: document.getElementById('regexParcelSpecs').value.trim()
    };
};

window.toggleRawParcelView = function() {
    let ta = document.getElementById('liveParcelRegexPlaygroundPayload');
    let btn = document.getElementById('btnToggleView');
    if (window._isParcelRawView) {
        ta.value = window.__LATEST_RAW_PARCEL_DUMP || "";
        window._isParcelRawView = false;
        if (btn) btn.innerHTML = window.safeHTML("👁️ VIEW SOURCE HTML");
    } else {
        ta.value = window.__LATEST_RAW_PARCEL_HTML_DUMP || "No HTML source cached. Please run a test or import sandbox.";
        window._isParcelRawView = true;
        if (btn) btn.innerHTML = window.safeHTML("👁️ VIEW EXTRACTED TEXT");
    }
    window.evaluateAllParcelRegex();
};

window.openParcelConfig = function() {
    window.openGlobalRegexPlayground("parcels");
};

window.renderParcelPresetDropdown = function() {
    let sel = document.getElementById('parcelPresetSelect');
    if(!sel) return;
    sel.innerHTML = window.safeHTML("");
    window.PARCEL_PROFILES.forEach((p, idx) => {
        let opt = document.createElement('option');
        opt.value = idx; opt.innerText = p.name;
        if(idx === window.ACTIVE_PARCEL_PROFILE_INDEX) opt.selected = true;
        sel.appendChild(opt);
    });
    
    let btnDelete = document.getElementById('btnDeletePreset');
    let btnOver = document.getElementById('btnOverwritePreset');
    if (window.ACTIVE_PARCEL_PROFILE_INDEX === 0) {
        if(btnDelete) btnDelete.style.display = 'none';
        if(btnOver) btnOver.style.display = 'none';
    } else {
        if(btnDelete) btnDelete.style.display = 'inline-block';
        if(btnOver) btnOver.style.display = 'inline-block';
    }
};
window.closeParcelConfig = function() { document.getElementById('globalRegexPlaygroundModalContainer').style.display = 'none'; };

window.restoreDefaultParcelRules = function() {
    let sel = document.getElementById('parcelPresetSelect');
    if (sel) { sel.value = 0; window.loadSelectedParcelRegexPreset(); }
};

window.loadSelectedParcelRegexPreset = function() {
    let sel = document.getElementById('parcelPresetSelect');
    window.ACTIVE_PARCEL_PROFILE_INDEX = parseInt(sel.value);
    window.PARCEL_RULES = window.PARCEL_PROFILES[window.ACTIVE_PARCEL_PROFILE_INDEX].rules;
    window.saveParcelProfiles();
    window.openParcelConfig();
};

window.saveParcelRegexPresetAsNew = function() {
    let name = prompt("Enter a name for this new Parcel Extraction Profile:");
    if(!name || name.trim() === "") { sysLog("Validation Error: Parcel profile name cannot be empty.", true); return; }
    window.PARCEL_PROFILES.push({name: name.trim(), rules: window.getCurrentParcelUIRules()});
    window.ACTIVE_PARCEL_PROFILE_INDEX = window.PARCEL_PROFILES.length - 1;
    window.PARCEL_RULES = window.PARCEL_PROFILES[window.ACTIVE_PARCEL_PROFILE_INDEX].rules;
    window.saveParcelProfiles();
    window.renderParcelPresetDropdown();
    sysLog(`Success: Saved new parcel profile: ${name}`);
    alert(`Successfully saved new profile: ${name}`);
};

window.overwriteCurrentParcelRegexPreset = function() {
    if(window.ACTIVE_PARCEL_PROFILE_INDEX === 0) { sysLog("Validation Error: Cannot overwrite the Factory Default profile.", true); alert("Cannot overwrite the Factory Default profile."); return; }
    let cur = window.PARCEL_PROFILES[window.ACTIVE_PARCEL_PROFILE_INDEX];
    if(confirm(`Overwrite profile [ ${cur.name} ] with the current visual rules?`)) {
        cur.rules = window.getCurrentParcelUIRules();
        window.PARCEL_RULES = cur.rules;
        window.saveParcelProfiles();
        sysLog(`Success: Parcel profile [ ${cur.name} ] automatically updated!`);
        alert(`Profile [ ${cur.name} ] automatically updated!`);
    }
};

window.deleteParcelRegexPreset = function() {
    if(window.ACTIVE_PARCEL_PROFILE_INDEX === 0) { sysLog("Validation Error: Factory Default cannot be deleted.", true); alert("Factory Default cannot be deleted."); return; }
    let cur = window.PARCEL_PROFILES[window.ACTIVE_PARCEL_PROFILE_INDEX];
    if(confirm(`DANGER: Are you sure you want to completely erase the [ ${cur.name} ] profile?`)) {
        window.PARCEL_PROFILES.splice(window.ACTIVE_PARCEL_PROFILE_INDEX, 1);
        window.ACTIVE_PARCEL_PROFILE_INDEX = 0; // fallback to default
        window.PARCEL_RULES = window.PARCEL_PROFILES[0].rules;
        sysLog(`Success: Parcel profile [ ${cur.name} ] deleted!`);
        window.saveParcelProfiles();
        window.openParcelConfig();
    }
};

window.__LATEST_RAW_PARCEL_DUMP = "";

window._parcelRegexParseTimer = null;
window.evaluateAllParcelRegex = function() {
    clearTimeout(window._parcelRegexParseTimer);
    window._parcelRegexParseTimer = setTimeout(() => {
        let ids = [];
        if (window.EXTRACTOR_CONFIGS && window.EXTRACTOR_CONFIGS.parcels) {
            window.EXTRACTOR_CONFIGS.parcels.groups.forEach(g => g.fields.forEach(f => ids.push(f.id)));
        }
        
        let targetTxt = document.getElementById('liveParcelRegexPlaygroundPayload').value || "";
        let searchQ = (document.getElementById('liveParcelRegexSearchBox')?.value || "").trim();
        
        let regionsToHighlight = [];
        if (searchQ) {
            try {
                let searchRegex = new RegExp(searchQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
                let searchIter;
                if(String.prototype.matchAll) searchIter = targetTxt.matchAll(searchRegex);
                if (searchIter) {
                    for (const m of searchIter) {
                        regionsToHighlight.push({ start: m.index, end: m.index + m[0].length, id: 'SEARCH' });
                    }
                }
            } catch(e) { console.error(e); }
        }

        ids.forEach(id => {
            let extractedArray = window.evaluateLiveParcelRegex(id, targetTxt, true); // true = raw array bypass
            if (extractedArray && extractedArray.length > 0) {
                extractedArray.forEach(extObj => {
                    if(extObj.str && extObj.str.trim() !== '') {
                        regionsToHighlight.push({ start: extObj.start, end: extObj.end, id: id });
                    }
                });
            }
        });

        // Sort descending because we insert spans index-forward
        regionsToHighlight.sort((a,b) => a.start - b.start);

        // Map distributed weights dynamically
        let distributedWeightIndexes = new Set();
        let lastWeightIdx = -1;
        let itemsSince = 0;
        
        for (let i = 0; i < regionsToHighlight.length; i++) {
            let r = regionsToHighlight[i];
            if (r.id === 'regexParcelItemName') {
                if (lastWeightIdx !== -1) itemsSince++;
            } else if (r.id === 'regexGroupWeight') {
                if (lastWeightIdx !== -1 && itemsSince > 1) distributedWeightIndexes.add(lastWeightIdx);
                lastWeightIdx = i;
                itemsSince = 0;
            }
        }
        if (lastWeightIdx !== -1 && itemsSince > 0) distributedWeightIndexes.add(lastWeightIdx);

        let safeTxt = "";
        let lastIndex = 0;
        
        regionsToHighlight.forEach((region, rIdx) => {
            if (region.start < lastIndex) return; // skip overlap
            if (region.end <= region.start) return; // skip empty
            
            let cID = region.id;
            let textColor = '#10b981';
            let bgColor = 'rgba(16,185,129,0.4)';
            
            if (cID === 'SEARCH') {
                textColor = '#f59e0b';
                bgColor = 'rgba(245,158,11,0.6)';
            } else if (window.UI_COLOR_MAP[cID]) {
                textColor = window.UI_COLOR_MAP[cID].text;
                bgColor = window.UI_COLOR_MAP[cID].bg;
            }

            safeTxt += window.escapeHtmlForRegex(targetTxt.substring(lastIndex, region.start));
            let matchText = window.escapeHtmlForRegex(targetTxt.substring(region.start, region.end));
            let emojiPrefix = (cID === 'regexGroupWeight' && distributedWeightIndexes.has(rIdx)) ? `<span style="font-size:11px; margin-right:4px;">🧮</span>` : "";
            safeTxt += `<mark style="background:${bgColor}; color:${textColor}; border-radius:3px; box-shadow:0 0 5px ${bgColor.replace('0.4','0.5').replace('0.6','0.8')}; padding:1px 0;">${emojiPrefix}${matchText}</mark>`;
            lastIndex = region.end;
        });
        
        safeTxt += window.escapeHtmlForRegex(targetTxt.substring(lastIndex));

        let hlLayer = document.getElementById('liveParcelRegexHighlightLayer');
        if(hlLayer) hlLayer.innerHTML = window.safeHTML(safeTxt);

    }, 300);
};

window.evaluateLiveParcelRegex = function(id, manualTargetTxt = null, returnAll = false) {
    let el = document.getElementById(id);
    let inputStr = el ? (el.value || "") : "";
    let targetTxt = manualTargetTxt !== null ? manualTargetTxt : document.getElementById('liveParcelRegexPlaygroundPayload').value;
    let badge = document.getElementById('eval_' + id);
    
    if(!badge) return null;

    if(!inputStr || inputStr.trim() === "") {
        badge.innerText = "Empty Rule"; badge.style.color = "#cbd5e1"; return null;
    }
    
    try {
        let regexStr = inputStr;
        if(id === 'regexFeeStructure' || id === 'regexDeductionStructure') {
             regexStr = regexStr.replace("{FEE_NAME}", "Actual Shipping Fee"); // test interpolation
        }
        
        let regexSingle = new RegExp(regexStr, "di");
        let singleMatch = targetTxt.match(regexSingle);
        
        // Setup global iterator map safely
        let globalRegex = new RegExp(regexStr, "dgi");
        let allMatchesIter;
        if(String.prototype.matchAll) {
            allMatchesIter = targetTxt.matchAll(globalRegex);
        } else {
            // Polyfill if matchAll somehow fails
            return null;
        }

        let allResults = [];
        for (const m of allMatchesIter) {
            if (returnAll) {
                let val = m[1] !== undefined ? m[1] : m[0];
                let sIndex = m.index;
                if (m.indices && m.indices[1]) {
                    sIndex = m.indices[1][0];
                } else if (m[1] !== undefined && m[0] && m[1]) {
                    let offset = m[0].lastIndexOf(m[1]);
                    if (offset !== -1) sIndex += offset;
                }
                allResults.push({ str: val, start: sIndex, end: sIndex + val.length });
            } else {
                allResults.push(m[1] !== undefined ? m[1] : m[0]);
            }
        }

        if(singleMatch && allResults.length > 0) {
            let result = singleMatch[1] !== undefined ? singleMatch[1] : singleMatch[0];
            badge.innerText = `Matched (${allResults.length}): [ ${result} ]`;
            badge.style.color = window.UI_COLOR_MAP[id] ? window.UI_COLOR_MAP[id].text : "#10b981";
            
            return returnAll ? allResults : result;
        } else {
            badge.innerText = "NO MATCH";
            badge.style.color = "#ef4444"; // red
            return null;
        }
    } catch(e) {
        sysLog("Order extractor fault: " + e.message, true);
        badge.innerText = "SYNTAX ERR";
        badge.style.color = "#ef4444";
        return null;
    }
};

loadParcelConfig();

// Safe event listener binding (Production)
const orderFilesEl = document.getElementById('orderFiles');
if (orderFilesEl) orderFilesEl.addEventListener('change', async(e)=>{if(e.target.files.length>0) await runFileImport(e.target, 'orders', false);});
const parcelFilesEl = document.getElementById('parcelFiles');
if (parcelFilesEl) parcelFilesEl.addEventListener('change', async(e)=>{if(e.target.files.length>0) await runFileImport(e.target, 'parcels', false);});

// Safe event listener binding (Sandbox Test Mode)
const orderFilesTestEl = document.getElementById('orderFilesTest');
if (orderFilesTestEl) orderFilesTestEl.addEventListener('change', async(e)=>{if(e.target.files.length>0) await runFileImport(e.target, 'orders', true);});
const parcelFilesTestEl = document.getElementById('parcelFilesTest');
if (parcelFilesTestEl) parcelFilesTestEl.addEventListener('change', async(e)=>{if(e.target.files.length>0) await runFileImport(e.target, 'parcels', true);});

// Global Sandbox Visualization Engine
window.__sandboxData = [];
window.__sandboxData2 = null;
window.__sandboxSortCol = null;
window.__sandboxSortCol2 = null;
window.__sandboxSortAsc = true;
window.__sandboxSortAsc2 = true;
window.__sandboxTitle = "";
window.__sandboxTitle2 = "";
window.__sandboxTable1Title = "Table 1 (Primary)";
window.__sandboxTable2Title = "Table 2 (Secondary)";

window.openSandboxModal = async function(payload, title, payload2=null, table1Title="Table 1 (Primary)", table2Title="Table 2 (Secondary)", liveImportMeta=null) {
    let isMultiSheet = typeof payload === 'object' && !Array.isArray(payload) && payload !== null;
    
    if (isMultiSheet) {
        window.__sandboxDataDict = payload;
        window.__sandboxData = null;
        window.__sandboxData2 = null;
    } else {
        window.__sandboxDataDict = null;
        window.__sandboxData = payload && payload.length ? [...payload] : [];
        window.__sandboxData2 = payload2 && payload2.length ? [...payload2] : null;
    }

    window.__sandboxTitle = title || "data_payload";
    window.__pendingLiveImportMeta = liveImportMeta;
    
    let actionFooter = document.getElementById('sandboxActionFooter');
    let btnDiscard = document.getElementById('btnSandboxDiscard');
    let btnSync = document.getElementById('btnSandboxSync');
    let btnClose = document.getElementById('btnSandboxClose');
    let titleEl = document.getElementById('sandboxModalTitle');
    let hdrBg = document.getElementById('sandboxDataModal').querySelector('div > div:first-child');
    let modalWrapper = document.getElementById('sandboxDataModal').firstElementChild;

    if(actionFooter) actionFooter.style.display = "flex";

    if (liveImportMeta && !liveImportMeta.isTestMode) {
        window.__sandboxTitle += " [⚠️ LIVE STAGING]";
        titleEl.style.color = "#ef4444"; 
        if(hdrBg) hdrBg.style.background = "rgba(239, 68, 68, 0.1)"; 
        if(modalWrapper) modalWrapper.style.border = "1px solid #ef4444";
        if(btnDiscard) btnDiscard.style.display = "block";
        if(btnSync) btnSync.style.display = "block";
        if(btnClose) btnClose.style.display = "none";
    } else {
        if(liveImportMeta && liveImportMeta.isTestMode) window.__sandboxTitle += " [🛡️ SANDBOX STAGING]";
        titleEl.style.color = "#f59e0b"; 
        if(hdrBg) hdrBg.style.background = "rgba(245, 158, 11, 0.1)"; 
        if(modalWrapper) modalWrapper.style.border = "1px dashed #f59e0b";
        if(btnDiscard) btnDiscard.style.display = "none";
        if(btnSync) btnSync.style.display = "none";
        if(btnClose) btnClose.style.display = "block";
    }

    if (liveImportMeta && liveImportMeta.resObj) {
        if(btnSync) {
            btnSync.innerHTML = window.safeHTML("⏳ CALCULATING DIFFS...");
            btnSync.disabled = true;
        }
        if (typeof window.applyDifferentialHighlighting === 'function') {
            if (window.__sandboxData) {
                window.__sandboxData = await window.applyDifferentialHighlighting(window.__sandboxData, liveImportMeta.resObj.table, liveImportMeta.resObj.conflict);
            }
            if (window.__sandboxData2 && liveImportMeta.resObj.table2) {
                window.__sandboxData2 = await window.applyDifferentialHighlighting(window.__sandboxData2, liveImportMeta.resObj.table2, liveImportMeta.resObj.conflict2);
            }
        }
        if(btnSync) {
            btnSync.innerHTML = window.safeHTML("✅ UPLOAD & SYNC");
            btnSync.disabled = false;
        }
    }

    window.__sandboxTable1Title = table1Title;
    window.__sandboxTable2Title = table2Title;
    window.__sandboxSortCol = null;
    window.__sandboxSortCol2 = null;
    window.__sandboxSortAsc = true;
    window.__sandboxSortAsc2 = true;

    window.__sandboxCollapseStateDict = {};
    window.__sandboxSortStateDict = {};
    window.__sandboxSearchStateDict = {};

    let dictPayload = window.__sandboxDataDict;
    if (dictPayload) {
        Object.keys(dictPayload).forEach(k => {
            window.__sandboxCollapseStateDict[k] = true;
            window.__sandboxSortStateDict[k] = {col: null, asc: true};
            window.__sandboxSearchStateDict[k] = "";
        });
    }

    window._renderSandboxModal();
    document.getElementById('sandboxDataModal').style.display = 'flex';
};

window.sandboxToggleSheet = function(sName) {
    if (window.__sandboxCollapseStateDict) {
        window.__sandboxCollapseStateDict[sName] = !window.__sandboxCollapseStateDict[sName];
        window._renderSandboxModal();
    }
};

window.sortSandboxDict = function(col, sName) {
    if (!window.__sandboxSortStateDict) return;
    const st = window.__sandboxSortStateDict[sName];
    if (st.col === col) st.asc = !st.asc;
    else { st.col = col; st.asc = true; }
    
    let arr = window.__sandboxDataDict[sName];
    arr.sort((a,b) => {
        let v1 = a[col]; let v2 = b[col];
        if(typeof v1 === 'string') v1 = v1.toLowerCase();
        if(typeof v2 === 'string') v2 = v2.toLowerCase();
        if (v1 < v2) return st.asc ? -1 : 1;
        if (v1 > v2) return st.asc ? 1 : -1;
        return 0;
    });
    window._renderSandboxModal();
};

window.sandboxSearchDict = function(sName, term) {
    if(window.__sandboxSearchStateDict) {
        window.__sandboxSearchStateDict[sName] = term.toLowerCase();
        window._renderSandboxModal();
    }
};

window.sortSandboxModal = function(col, tableNum=1) {
    let targetData = tableNum === 2 ? window.__sandboxData2 : window.__sandboxData;
    if(!targetData || !targetData.length) return;
    
    let isAsc = true;
    if (tableNum === 2) {
        if (window.__sandboxSortCol2 === col) window.__sandboxSortAsc2 = !window.__sandboxSortAsc2;
        else { window.__sandboxSortCol2 = col; window.__sandboxSortAsc2 = true; }
        isAsc = window.__sandboxSortAsc2;
    } else {
        if (window.__sandboxSortCol === col) window.__sandboxSortAsc = !window.__sandboxSortAsc;
        else { window.__sandboxSortCol = col; window.__sandboxSortAsc = true; }
        isAsc = window.__sandboxSortAsc;
    }
    
    targetData.sort((a,b) => {
        let v1 = a[col]; let v2 = b[col];
        if(typeof v1 === 'string') v1 = v1.toLowerCase();
        if(typeof v2 === 'string') v2 = v2.toLowerCase();
        if (v1 < v2) return isAsc ? -1 : 1;
        if (v1 > v2) return isAsc ? 1 : -1;
        return 0;
    });
    
    window._renderSandboxModal();
};

window._renderSandboxModal = function() {
    let payload = window.__sandboxData;
    let dictPayload = window.__sandboxDataDict;
    let isSuperbuy = window.__sandboxTitle.includes('PRODUCTION_FWD_SYNC') || window.__sandboxTitle.includes('PRODUCTION_ORDER_SYNC');
    
    let legendHTML = isSuperbuy 
        ? `<div style="font-size:11px; margin-top:8px; display:flex; gap:15px; font-weight:bold; letter-spacing:1px; color:#94a3b8;"><span style="color:#64748b;">■ RAW API DATA</span> <span style="color:#c084fc;">■ NEOGLEAMZ ENGINE MATH</span></div>`
        : `<div style="font-size:11px; margin-top:8px; display:flex; gap:15px; font-weight:bold; letter-spacing:1px; color:#94a3b8;"><span style="color:#3b82f6;">■ ORIGINAL CSV HEADER</span> <span style="color:#f59e0b;">■ DATABASE COLUMN NAME</span> <span style="color:#c084fc;">■ NEOGLEAMZ ENGINE MATH</span></div>`;

    document.getElementById('sandboxModalTitle').innerHTML = window.safeHTML(window.__sandboxTitle + legendHTML);
    
    let body = document.getElementById('sandboxModalBody');
    if ((!payload || payload.length === 0) && !dictPayload) {
        body.innerHTML = window.safeHTML(
            "<div style='color:#ef4444; font-weight:bold;'>Error: Evaluated payload array is physically empty.</div>"
        );
    } else {
        let renderTable = (data, title, tableNum, isDict=false, dictName=null) => {
            let sortCol = isDict ? window.__sandboxSortStateDict[dictName].col : (tableNum === 2 ? window.__sandboxSortCol2 : window.__sandboxSortCol);
            let sortAsc = isDict ? window.__sandboxSortStateDict[dictName].asc : (tableNum === 2 ? window.__sandboxSortAsc2 : window.__sandboxSortAsc);
            let cols = Object.keys(data[0] || {}).filter(k => !k.startsWith('_'));
            
            let h = ``;
            if(title) h += `<h3 style="color:#10b981; margin: 15px 0 10px 0; font-size:14px;">${title} <span style="font-size:11px; color:#64748b; font-weight:normal;">(${data.length} records)</span></h3>`;
            
            let csvHeaderMap = {
                'order_id': '[A] Name',
                'sale_date': '[P] Created at',
                'storefront_sku': '[R] Lineitem name',
                'qty_sold': '[Q] Lineitem quantity',
                'actual_sale_price': '[S] Lineitem price',
                'subtotal': '[I] Subtotal',
                'shipping': '[J] Shipping',
                'taxes': '[K] Taxes',
                'discount_code': '[M] Discount Code',
                'discount_amount': '[N] Discount Amount',
                'total': '[L] Total',
                'customer_email_hash': '[B] Email',
                'customer_phone_hash': '[BS] Phone',
                'shipping_name_hash': '[AI] Shipping Name',
                'shipping_address_hash': '[AK] Shipping Address1',
                'lineitem_fulfillment_status': '[X] Lineitem fulfillment status',
                'tags': '[BE] Tags',
                'currency': '[H] Currency',
                'shipping_method': '[O] Shipping Method',
                'shipping_city': '[AN] Shipping City',
                'shipping_province': '[AP] Shipping Province',
                'shipping_zip': '[AO] Shipping Zip',
                'shipping_country': '[AQ] Shipping Country',
                'payment_method': '[AV] Payment Method',
                'financial_status': '[C] Financial Status',
                'fulfillment_status': '[E] Fulfillment Status',
                'Source': '[BG] Source',
                'Outstanding Balance': '[AZ] Outstanding Balance',
                'lineitem_compare_at_price': '[T] Lineitem compare at price',
                'risk_level': '[BF] Risk Level'
            };

            h += `<table style="width:100%; text-align:left; border-collapse:collapse; white-space:nowrap; margin-bottom: 20px;">`;
            h += `<thead><tr>`;
            cols.forEach(c => {
                let indicator = sortCol === c ? (sortAsc ? " <span style='color:#fff;'>▲</span>" : " <span style='color:#fff;'>▼</span>") : "";
                
                let computedColumns = ['internal_recipe_name', 'transaction_type', 'total_dist_weight_g', 'unit_weight_g', 'unit_china_landed_price', 'net_profit', 'transaction_fees', 'cogs_at_sale', 'makeup_fee', 'order_total', '_is_distributed', 'net', 'actShipCost', 'trueLineCaptured', 'revenueDerivation', 'work', 'rawOrderTotal', 'rawItemRevenue', 'liveCogs', 'stripeFee', 'actPayout', 'trueLineCapture', 'forensic_subtotal', 'forensic_discount_amount', 'forensic_shipping', 'forensic_taxes', 'forensic_total', 'forensic_sale_price', 'forensic_out_bal', 'uiIdx', 'cogs', 'fee'];
                let isComputed = computedColumns.includes(c) || computedColumns.includes(c.toLowerCase());
                
                let displayC = c;
                let colorRule = "color:#f59e0b; border-bottom:2px solid rgba(245,158,11,0.5);"; 
                if (isComputed) {
                    displayC = "🧮 " + c;
                    colorRule = "color:#c084fc; border-bottom:2px solid rgba(192,132,252,0.6);";
                } else if (c.toLowerCase().endsWith("_hash")) {
                    displayC = "🔐 " + c;
                    colorRule = "color:#fbbf24; border-bottom:2px solid rgba(251,191,36,0.6);";
                }
                
                let dualHeaderHTML;
                if (isSuperbuy) {
                    if (isComputed) {
                        dualHeaderHTML = `
                            <div style="font-size:11px; color:#c084fc; font-weight:800; margin-bottom:4px; border-bottom: 1px dashed rgba(255,255,255,0.1); padding-bottom: 4px; text-transform:uppercase; letter-spacing:1px;">🧮 ENGINE MATH</div>
                            <div style="color:#c084fc; font-size:10px;">${displayC}${indicator}</div>
                        `;
                    } else {
                        dualHeaderHTML = `
                            <div style="font-size:11px; color:#64748b; font-weight:800; margin-bottom:4px; border-bottom: 1px dashed rgba(255,255,255,0.1); padding-bottom: 4px; text-transform:uppercase; letter-spacing:1px;">[API] RAW DATA</div>
                            <div style="color:#f59e0b; font-size:10px;">${displayC}${indicator}</div>
                        `;
                    }
                } else {
                    let csvLabel = csvHeaderMap[c];
                    if (!csvLabel) csvLabel = isComputed ? '🧮 ENGINE MATH' : 'RAW DATA';
                    let isCsvComputed = isComputed || csvLabel === '🧮 ENGINE MATH';
                    let csvColor = isCsvComputed ? '#c084fc' : '#3b82f6';
                    let prefixStr = isCsvComputed ? '' : '[CSV] ';
                    
                    dualHeaderHTML = `
                        <div style="font-size:11px; color:${csvColor}; font-weight:800; margin-bottom:4px; border-bottom: 1px dashed rgba(255,255,255,0.1); padding-bottom: 4px; text-transform:uppercase; letter-spacing:1px;">${prefixStr}${csvLabel}</div>
                        <div style="color:${colorRule.includes('c084fc') ? '#c084fc' : '#f59e0b'}; font-size:10px;">${displayC}${indicator}</div>
                    `;
                }
                
                if (isDict) {
                    h += `<th data-click="click_sortSandboxDict" data-sort-col="${c}" data-sheet-name="${dictName}" style="padding:10px 15px; position:sticky; top:0; background:rgba(0,0,0,0.8); text-transform:uppercase; font-size:10px; letter-spacing:1px; cursor:pointer; z-index:10; ${colorRule}" title="Sort by ${c}">${dualHeaderHTML}</th>`;
                } else {
                    h += `<th data-click="click_sortSandboxModal" data-sort-col="${c}" data-table-num="${tableNum}" style="padding:10px 15px; position:sticky; top:0; background:var(--bg-panel); text-transform:uppercase; font-size:10px; letter-spacing:1px; cursor:pointer; z-index:10; ${colorRule}" title="Sort by ${c}">${dualHeaderHTML}</th>`;
                }
            });
            h += `</tr></thead><tbody>`;
            data.forEach(row => {
                h += `<tr>`;
                cols.forEach(c => {
                    let rawVal = row[c];
                    let val = typeof rawVal === 'object' && rawVal !== null ? JSON.stringify(rawVal) : String(rawVal === undefined || rawVal === null ? "" : rawVal);
                    
                    let cellColor = "color:#cbd5e1;";
                    let prefix = "";
                    let cLow = c.toLowerCase();
                    
                    let isDiff = row._diffs && Object.prototype.hasOwnProperty.call(row._diffs, c);
                    let diffStyles = "";
                    let diffTooltip = val.replace(/"/g, '&quot;');
                    
                    if (isDiff) {
                        cellColor = "color:#ef4444; font-weight:800; background:rgba(239,68,68,0.1); vertical-align:top;";
                        diffStyles = "border: 1px dashed #ef4444; cursor: help;";
                        let oldVal = String(row._diffs[c]).replace(/"/g, '&quot;');
                        let newVal = val.replace(/"/g, '&quot;');
                        prefix = ``;
                        val = `<div style="display:flex; flex-direction:column; gap:4px; padding-top:2px;">
                                 <div style="font-size:9px; color:#f87171; font-weight:bold;">[DB: ${oldVal}]</div>
                                 <div style="color:#fecaca;">[NEW: ${newVal}]</div>
                               </div>`;
                        diffTooltip = `[EXISTING DB]: ${oldVal} vs [IMPORTED CSV]: ${newVal}`;
                    } else if (cLow === 'transaction_type' || cLow === 'unit_weight_g' || cLow === 'unit_china_landed_price' || cLow === 'net_profit' || cLow === 'transaction_fees' || cLow === 'cogs_at_sale') {
                        cellColor = "color:#e9d5ff; font-weight:800; background:rgba(168,85,247,0.05);";
                        prefix = `<span style="font-size:10px; margin-right:4px;">🧮</span>`;
                    } else if (cLow === 'total_dist_weight_g' && row._is_distributed) {
                        cellColor = "color:#e9d5ff; font-weight:800; background:rgba(168,85,247,0.05);";
                        prefix = `<span style="font-size:10px; margin-right:4px;">🧮</span>`;
                    } else if (cLow === 'order_total' && (parseFloat(row.makeup_fee) > 0)) {
                        cellColor = "color:#e9d5ff; font-weight:800; background:rgba(168,85,247,0.05);";
                        prefix = `<span style="font-size:10px; margin-right:4px;">🧮</span>`;
                    } else if (cLow.endsWith("_hash") && row[c]) {
                        cellColor = "color:#fde68a; font-family:'Courier New', monospace; font-size:9px;";
                        prefix = `<span style="font-size:10px; margin-right:4px;">🔐</span>`;
                    }
                    
                    h += `<td style="padding:8px 15px; border-bottom:1px solid rgba(255,255,255,0.05); font-family:monospace; max-width:250px; overflow:hidden; text-overflow:ellipsis; ${cellColor} ${diffStyles}" title="${diffTooltip}">${prefix}${val}</td>`
                });
                h += `</tr>`;
            });
            h += `</tbody></table>`;
            return h;
        };
        
        let finalHtml = ``;
        if (dictPayload) {
            let sheets = Object.keys(dictPayload);
            sheets.forEach((sName, idx) => {
                let sData = dictPayload[sName];
                if (sData && sData.length > 0) {
                    let isCollapsed = window.__sandboxCollapseStateDict[sName];
                    let searchTerm = window.__sandboxSearchStateDict[sName] || "";
                    
                    finalHtml += `<div style="margin-bottom:10px; border:1px solid rgba(255,255,255,0.1); border-radius:6px; overflow:hidden;">`;
                    finalHtml += `<div data-click="click_sandboxToggleSheet" data-sheet-name="${sName}" style="padding:12px 15px; background:var(--bg-panel); cursor:pointer; display:flex; justify-content:space-between; align-items:center;">
                        <span style="color:#10b981; font-weight:bold; font-size:14px;">📄 Page ${idx+1} <span style="color:#64748b; margin:0 8px;">—</span> Database Table: <span style="color:#f59e0b; font-family:monospace; letter-spacing:0.5px;">${sName}</span></span>
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span style="font-size:11px; color:#64748b; font-weight:bold;">${sData.length} records</span>
                            <span style="color:#94a3b8; font-size:14px; font-weight:bold;">${isCollapsed ? '▼' : '▲'}</span>
                        </div>
                    </div>`;
                    
                    if (!isCollapsed) {
                        let displayData = sData;
                        if (searchTerm) {
                            displayData = sData.filter(r => JSON.stringify(Object.values(r)).toLowerCase().includes(searchTerm));
                        }
                        
                        finalHtml += `<div style="padding:15px; background:rgba(0,0,0,0.3); border-top:1px solid rgba(255,255,255,0.05); overflow-x:auto;">`;
                        finalHtml += `<div style="margin-bottom:15px; display:flex; align-items:center; gap:10px;">
                            <span style="color:#94a3b8; font-size:11px; font-weight:bold;">🔍 ROW SEARCH:</span>
                            <input type="text" data-keyup="keyup_sandboxSearch" data-sheet-name="${sName}" value="${searchTerm.replace(/"/g, '&quot;')}" placeholder="Enter keyword to instantly filter array..." style="flex:1; padding:8px 12px; font-size:12px; background:var(--bg-panel); border:1px solid rgba(255,255,255,0.1); border-radius:4px; color:#fff;">
                        </div>`;
                        
                        if (displayData.length > 0) {
                            finalHtml += renderTable(displayData, null, null, true, sName);
                        } else {
                            finalHtml += `<div style="color:#ef4444; font-size:12px; font-weight:bold; padding:20px; text-align:center;">❌ No records within the [${sName}] array matched the real-time search query.</div>`;
                        }
                        finalHtml += `</div>`;
                    }
                    finalHtml += `</div>`;
                }
            });
        } else {
            finalHtml = renderTable(window.__sandboxData, window.__sandboxTable1Title, 1, false);
            if (window.__sandboxData2 && window.__sandboxData2.length > 0) {
                finalHtml += renderTable(window.__sandboxData2, window.__sandboxTable2Title, 2, false);
            }
        }
        body.innerHTML = window.safeHTML(finalHtml);
    }
};

function importTrace(msg, isErr=false, termId='importzProgressTerminal') {
    let t = document.getElementById(termId);
    if(t) {
        let line = document.createElement('div');
        line.style.color = isErr ? '#ef4444' : (termId === 'importzProgressTerminal' ? '#38bdf8' : '#f59e0b');
        line.style.paddingBottom = '3px';
        line.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
        line.innerText = `> ${msg}`;
        t.appendChild(line);
        t.parentElement.scrollTop = t.parentElement.scrollHeight;
    }
}

async function runFileImport(inputNode, type, isTestMode = false) {
    if(!inputNode.files.length) return;
    
    // Safety check interceptor: Prevents accidental live production imports while experimental mathematical constraints are active in RAM
    if (!isTestMode) {
        if (type === 'orders') {
            let isNotDefault = window.ACTIVE_PROFILE_INDEX !== 0;
            let currentStr = JSON.stringify(window.PARSER_RULES || {});
            let defaultStr = JSON.stringify((window.PARSER_PROFILES && window.PARSER_PROFILES[0]) ? window.PARSER_PROFILES[0].rules : window.DEFAULT_PARSER_RULES);
            if (isNotDefault || currentStr !== defaultStr) {
                 let safe = confirm("⚠️ SECURITY INTERCEPT ⚠️\n\nYou are attempting to execute a LIVE Database Import using a Custom or Temporary RegEx Extraction Profile!\n\nIf you proceed, this experimental logic will be permanently written to the raw production Supabase database tables.\n\nAre you ABSOLUTELY sure you want to run this experimental code against live data?");
                 if(!safe) { inputNode.value = ""; return; }
            }
        } else if (type === 'parcels') {
            let isNotDefault = window.ACTIVE_PARCEL_PROFILE_INDEX !== 0;
            let currentStr = JSON.stringify(window.PARCEL_RULES || {});
            let defaultStr = JSON.stringify((window.PARCEL_PROFILES && window.PARCEL_PROFILES[0]) ? window.PARCEL_PROFILES[0].rules : window.DEFAULT_PARCEL_RULES);
            if (isNotDefault || currentStr !== defaultStr) {
                 let safe = confirm("⚠️ SECURITY INTERCEPT ⚠️\n\nYou are attempting to execute a LIVE Parcel Database Import using a Custom RegEx Profile!\n\nIf you proceed, this experimental logic will be permanently written to the raw production Supabase database tables.\n\nAre you ABSOLUTELY sure you want to run this experimental code against live data?");
                 if(!safe) { inputNode.value = ""; return; }
            }
        }
    }
    
    let termId = type === 'orders' ? 'importzProgressTerminal' : 'parcelzProgressTerminal';
    let term = document.getElementById(termId); if(term) term.innerHTML = window.safeHTML("");
    
    importTrace(`INITIALIZING IMPORT PROTOCOL: [${type.toUpperCase()}]`, false, termId);
    if(isTestMode) importTrace(`🧪 DRY RUN SANDBOX ENGAGED: Bypassing Supabase Connection.`, false, termId);
    importTrace(`Loaded ${inputNode.files.length} payload file(s) into memory matrix.`, false, termId);
    let statId = type === 'orders' ? 'statusOrders' : 'statusParcels';
    setSysProgress(20, 'working'); setModuleStatus(statId, "⏳ Parsing...", "mod-working"); inputNode.disabled = true;
    try {
        let resObj = type === 'orders' ? await extractOrders(inputNode.files, isTestMode) : await extractParcels(inputNode.files, isTestMode);
        if (resObj.count > 0) {
            importTrace(`Data successfully extracted globally! Detected ${resObj.count} valid dictionary instances.`, false, termId);
            
            if (isTestMode) {
                importTrace(`🧪 SANDBOX INTERCEPT: Array diverted directly to visual inspector.`, true, termId);
                setSysProgress(100, 'success'); setModuleStatus(statId, "🧪 Test Parsed!", "mod-success"); 
                
                let testImportContext = { resObj: resObj, isTestMode: true };
                
                if (typeof window.openSandboxModal === 'function') {
                    if (resObj.data2) {
                        window.openSandboxModal(resObj.data, `SANDBOX_${type.toUpperCase()}_RESULTS`, resObj.data2, `${resObj.table} (Primary)`, `${resObj.table2} (Secondary)`, testImportContext);
                    } else {
                        window.openSandboxModal(resObj.data, `SANDBOX_${type.toUpperCase()}_RESULTS`, null, `${resObj.table} (Primary)`, null, testImportContext);
                    }
                }
                
                inputNode.value = ""; 
                setTimeout(()=> { setModuleStatus(statId, "Ready.", "status-idle"); setSysProgress(0,'working'); }, 3000);
                inputNode.disabled = false;
            } else {
                importTrace(`⚠️ PRODUCTION STAGING INTERCEPT: Array diverted to visual inspector for approval.`, true, termId);
                setSysProgress(100, 'success'); setModuleStatus(statId, "⚠️ Waiting for Sync...", "mod-working"); 
                
                let liveImportContext = { resObj: resObj, statId: statId, termId: termId, type: type, inputNodeId: inputNode.id };
                if (typeof window.openSandboxModal === 'function') {
                    if (resObj.data2) window.openSandboxModal(resObj.data, `PRODUCTION_${type.toUpperCase()}_TARGETS`, resObj.data2, `${resObj.table} (Primary)`, `${resObj.table2} (Secondary)`, liveImportContext);
                    else window.openSandboxModal(resObj.data, `PRODUCTION_${type.toUpperCase()}_TARGETS`, null, `${resObj.table} (Primary)`, null, liveImportContext);
                }
                // We keep inputNode disabled during staging block. It releases during the commit phase.
            }
        } else { 
            importTrace(`HALT WARNING: Zero valid DOM items located in the payload targets.`, true, termId);
            setSysProgress(100, 'error'); setModuleStatus(statId, "❌ No data.", "mod-error"); setTimeout(()=>setSysProgress(0,'working'),3000); 
            inputNode.disabled = false;
        }
    } catch(e) { 
        importTrace(`CRITICAL FAULT: ${e.message}`, true, termId);
        sysLog(e.message, true); setSysProgress(100, 'error'); setModuleStatus(statId, "❌ Error.", "mod-error"); setTimeout(()=>setSysProgress(0,'working'),3000); 
        inputNode.disabled = false;
    }
}

window.commitSandboxImport = async function() {
    let ctx = window.__pendingLiveImportMeta;
    if (!ctx) return;
    
    let btnSync = document.getElementById('btnSandboxSync');
    let btnCancel = document.getElementById('btnSandboxDiscard');
    
    if (btnSync) {
        btnSync.innerHTML = window.safeHTML("⏳ SYNCING TO CLOUD...");
        btnSync.disabled = true;
        btnSync.style.opacity = "0.7";
    }
    if (btnCancel) btnCancel.style.display = "none";
    
    let termId = ctx.termId; let statId = ctx.statId; let resObj = ctx.resObj;
    
    try {
        if (ctx.customCommitFn && typeof ctx.customCommitFn === 'function') {
            importTrace(`▶ Execution Phase: Delegating cloud execution to Custom Commit Handler...`, false, termId);
            await ctx.customCommitFn();
            importTrace(`✅ SUCCESS: Custom Commit Handler resolved successfully.`, false, termId);
        } else {
            importTrace(`▶ Execution Phase: Cloud Upsert initialized. Target DB: [${resObj.table}]`, false, termId);
            if(resObj.data.length > 0) importTrace(`▶ Payload Size: ${resObj.count} records. Writing Columns: ${Object.keys(resObj.data[0]).join(', ')}`, false, termId);
            
            sysLog(`Pushing ${resObj.count} items...`); setSysProgress(80, 'working');
            const {data: retData, error} = await supabaseClient.from(resObj.table).upsert(resObj.data, {onConflict: resObj.conflict}).select(); 
            if(error) throw new Error(error.message);
            
            importTrace(`✅ SUCCESS: Upserted and verified ${retData ? retData.length : resObj.data.length} records in [${resObj.table}].`, false, termId);
            
            // Boy Scout Rule: Improved missing conflict string formatting
            importTrace(`🔒 INTEGRITY: Primary keys resolved via conflict strategy: '${resObj.conflict || "Inferred/Insert"}'.`, false, termId);
        }
        
        if (!ctx.customCommitFn && resObj.data2) { 
            importTrace(`▶ Secondary Target: [${resObj.table2}] (${resObj.data2.length} child records)`, false, termId);
            const {data: retData2, error2} = await supabaseClient.from(resObj.table2).upsert(resObj.data2, {onConflict: resObj.conflict2}).select(); 
            if(error2) throw new Error(error2.message); 
            importTrace(`✅ SUCCESS: Upserted and verified ${retData2 ? retData2.length : resObj.data2.length} records in [${resObj.table2}].`, false, termId);
            importTrace(`🔒 INTEGRITY: Secondary conflict strategy: '${resObj.conflict2 || "Inferred/Insert"}'.`, false, termId);
        }
        
        if (btnSync) {
            btnSync.innerHTML = window.safeHTML("✅ SYNCED SUCCESSFULLY!");
            btnSync.style.opacity = "1";
        }
        
        importTrace(`💯 UPLOAD CYCLE COMPLETE: Local application data sync triggered.`, false, termId);
        setSysProgress(100, 'success'); setModuleStatus(statId, `✅ Synced!`, 'mod-success'); 
        
        let fileInput = document.getElementById(ctx.inputNodeId);
        if(fileInput) { fileInput.value = ""; fileInput.disabled = false; }
        
        setTimeout(() => { 
            document.getElementById('sandboxDataModal').style.display = 'none';
            if (btnSync) {
                btnSync.innerHTML = window.safeHTML("✅ UPLOAD & SYNC");
                btnSync.disabled = false;
            }
            setSysProgress(0,'working'); 
            if(typeof syncAndCalculate === 'function') syncAndCalculate(); 
        }, 1500);
    } catch(e) {
        if (btnSync) {
            btnSync.innerHTML = window.safeHTML("❌ SYNC FAILED");
            btnSync.style.backgroundColor = "#ef4444";
        }
    
        sysLog("Sync payload exception: " + e.message, true);
        importTrace(`CRITICAL STAGING FAULT: ${e.message}`, true, termId);
        sysLog(e.message, true); setSysProgress(100, 'error'); setModuleStatus(statId, "❌ Sync Error.", "mod-error"); 
        
        let fileInput = document.getElementById(ctx.inputNodeId);
        if(fileInput) fileInput.disabled = false;
        
        setTimeout(() => { 
            document.getElementById('sandboxDataModal').style.display = 'none';
            if (btnSync) {
                btnSync.innerHTML = window.safeHTML("✅ UPLOAD & SYNC");
                btnSync.disabled = false;
                btnSync.style.backgroundColor = "";
                btnSync.style.opacity = "1";
            }
            setSysProgress(0,'working'); 
        }, 3000); 
    }
    window.__pendingLiveImportMeta = null;
};

window.cancelSandboxImport = function() {
    let ctx = window.__pendingLiveImportMeta;
    document.getElementById('sandboxDataModal').style.display = 'none';
    window.__pendingLiveImportMeta = null;
    
    if (ctx) {
        let termId = ctx.termId;
        let statId = ctx.statId;
        importTrace(`🗑️ STAGING ABORTED: Payload discarded securely.`, true, termId);
        setModuleStatus(statId, "Cancelled.", "status-idle");
        setSysProgress(0, 'working');
        
        let fileInput = document.getElementById(ctx.inputNodeId);
        if(fileInput) { 
            fileInput.value = ""; 
            fileInput.disabled = false; 
        }
    }
};

async function extractOrders(files, isTestMode=false) {
    let a = [];
    for(let f of files) {
        let _fText = await f.text();
        window.__LATEST_RAW_ORDER_HTML_DUMP = _fText;
        const d = new DOMParser().parseFromString(_fText, 'text/html');
        let validBlocks = Array.from(d.querySelectorAll('tbody, table, .order-list-item')).filter(el=>el.innerText.includes("Order No：") || el.innerText.match(new RegExp(window.PARSER_RULES.regexOrderNum)));
        
        if (validBlocks.length > 0) {
            window.__LATEST_RAW_ORDER_DUMP = validBlocks.map((b, idx) => {
                let cleaned = b.innerText.split('\n').map(l=>l.trim()).filter(l=>l.length>0).join('\n');
                return `[📦 ORDER INSTANCE ${idx + 1}]\n---------------------------------------\n` + cleaned;
            }).join('\n\n\n');
        }

        validBlocks.forEach(b => {
            let bt = b.innerText; 
            let oNo = (bt.match(new RegExp(window.PARSER_RULES.regexOrderNum))||["N/A"])[0]; 
            let dt = (bt.match(new RegExp(window.PARSER_RULES.regexOrderDate))||[""])[0]; 
            
            let tMatch = bt.match(new RegExp(window.PARSER_RULES.regexOrderTotal, "i"));
            let oTot = tMatch ? parseFloat(tMatch[1]) : 0; 
            
            let pMatch = bt.match(new RegExp(window.PARSER_RULES.regexPostage, "i"));
            let post = pMatch ? parseFloat(pMatch[1]) : 0;
            
            let mMatch = bt.match(new RegExp(window.PARSER_RULES.regexMakeup, "i"));
            let makeup = mMatch ? parseFloat(mMatch[1]) : 0;
            oTot += makeup; // Dynamically folds Make Up fee directly into the distributive Order Total
            
            let trs = Array.from(b.querySelectorAll('tr')).filter(r=>r.innerText.match(new RegExp(window.PARSER_RULES.regexLineItemNum)));  
            let tq=0; let tBaseCost = 0;
            
            trs.forEach(r=>{ 
                let cs=r.querySelectorAll('td'); 
                if(cs.length>=3) { 
                    let qMatch = r.innerText.match(new RegExp(window.PARSER_RULES.regexQuantity, "i"));
                    let q = qMatch && qMatch[1] ? parseInt(qMatch[1]) : (parseInt(cs[2].innerText.replace(/[^0-9]/g,''))||1);
                    
                    let upMatch = r.innerText.match(new RegExp(window.PARSER_RULES.regexUnitPrice)); 
                    let up = upMatch ? parseFloat(upMatch[1]) : 0; 
                    tq += q; tBaseCost += (up * q); 
                } 
            });
            
            tBaseCost += makeup; // Make up fees explicitly inflate the known physical baseline goods cost
            
            let hiddenFee = oTot - tBaseCost; if (hiddenFee < 0) hiddenFee = 0; let feePerItem = tq > 0 ? (hiddenFee / tq) : 0;
            
            trs.forEach(r => {
                let m = r.innerText.match(new RegExp(window.PARSER_RULES.regexLineItemNum)); 
                if(m && !r.innerText.includes("Order No：")){
                    let id = m[0], pn = ""; 
                    
                    let nameMatch = r.innerText.match(new RegExp(window.PARSER_RULES.regexItemName, "i"));
                    if(nameMatch && nameMatch[1]) pn = nameMatch[1].trim();
                    
                    if(!pn) {
                        for (let l of Array.from(r.querySelectorAll('a'))) {
                            let t = l.getAttribute('title'), x = l.innerText.trim();
                            if (t && t.length > 10) { pn = t; break; }
                            if (x && x.length > 15 && !x.includes("DI26") && !x.toLowerCase().includes("superbuy") && !x.toLowerCase().includes("contact")) { pn = x; break; }
                        }
                        if(!pn || pn.toLowerCase().includes("product-img")) Array.from(r.querySelectorAll('img')).forEach(i=>{let a=i.getAttribute('alt'); if(a&&a.length>10&&!a.includes("代购商品")){pn=a;return;}});
                    }
                    
                    pn = pn.replace('代购商品','').trim(); 
                    
                    let sm = r.innerText.match(new RegExp(window.PARSER_RULES.regexSpecs, "i"));
                    let sp = sm && sm[1] ? sm[1].trim() : "";
                    
                    if(sp && pn.includes(sp)) pn=pn.replace(sp,'').trim(); 
                    pn=pn.replace(/[-\s,：:]+$/,'').trim();
                    
                    let tId = r.innerText.match(/(?:ALIBABA|TB|Order):([\d-]+)/i)?r.innerText.match(/(?:ALIBABA|TB|Order):([\d-]+)/i)[1]:""; 
                    
                    let upM = r.innerText.match(new RegExp(window.PARSER_RULES.regexUnitPrice)); 
                    let up = upM ? parseFloat(upM[1]) : 0; 
                    
                    // USER REQUEST: Fold the invoice logic directly into the raw unit_price baseline
                    up = up + (tq > 0 ? (makeup / tq) : 0);
                    
                    let qMatchLast = r.innerText.match(new RegExp(window.PARSER_RULES.regexQuantity, "i"));
                    let q = qMatchLast && qMatchLast[1] ? parseInt(qMatchLast[1]) : (parseInt(r.querySelectorAll('td')[2]?.innerText.replace(/[^0-9]/g,''))||1);
                    
                    let uclp = up + feePerItem;
                    
                    a.push({di_item_id:id, order_date:dt, order_no:oNo, alibaba_order:tId, item_name:pn, specification:sp, unit_price:parseFloat(up.toFixed(4)), quantity:q, postage:post, order_total:oTot, unit_china_landed_price:parseFloat(uclp.toFixed(4)), makeup_fee: makeup});
                }
            });
        });
    } return { count: a.length, table: 'raw_orders', conflict: 'di_item_id', data: a };
}

async function extractParcels(files, isTestMode=false) {
    let sum=[], itm=[];
    for(let f of files) {
        let _fText = await f.text();
        window.__LATEST_RAW_PARCEL_HTML_DUMP = _fText;
        const d = new DOMParser().parseFromString(_fText, 'text/html'); const bt = d.body.textContent.replace(/\s+/g,' ');
        let pm = bt.match(new RegExp(window.PARCEL_RULES.regexParcelNum, "i")); if(!pm) continue; let pNo = pm[0];
        
        // UNCONDITIONAL CACHING FOR PLAYGROUND: Force physical line breaks between all table cells/rows
        let vHtml = _fText.replace(/<\/(td|tr|div|p|li)>/gi, '</$1>\n').replace(/<br\s*\/?>/gi, '\n');
        let vD = new DOMParser().parseFromString(vHtml, 'text/html');
        let cleaned = vD.body.innerText.split('\n').map(l=>l.trim()).filter(l=>l.length>0).join('\n');
        window.__LATEST_RAW_PARCEL_DUMP = `[📦 PARCEL INSTANCE]\n---------------------------------------\n` + cleaned;

        let am = bt.match(new RegExp(window.PARCEL_RULES.regexActualPaid, "i")); if(!am) continue; let aP = parseFloat(am[1]); 
        let ab = bt.substring(bt.indexOf(am[0]) + am[0].length);
        let awMatch = ab.match(new RegExp(window.PARCEL_RULES.regexChargeableWeight, "i")); let aW = awMatch ? parseInt(awMatch[1]) : 0;
        
        let xc = (n, isD=false) => { 
            let rule = isD ? window.PARCEL_RULES.regexDeductionStructure : window.PARCEL_RULES.regexFeeStructure;
            rule = rule.replace("{FEE_NAME}", n);
            let m = ab.match(new RegExp(rule, 'i')); return m ? parseFloat(m[1]) : 0; 
        };
        
        sum.push({ parcel_no:pNo, actual_paid:aP, actual_chargeable_weight_g:aW, actual_shipping_fee:xc("Actual Shipping Fee"), first_tier_cost:xc("1st"), second_tier_cost:xc("2nd"), custom_clearance_fee:xc("Custom Clearance Fee"), remote_area_surcharge:xc("Remote area surcharge"), fuel_surcharge:xc("Fuel Surcharge"), operating_cost:xc("Operating Cost"), tax:xc("Tax"), insurance:xc("Insurance"), storage_fee:xc("Storage Fee"), epe_loose_filling:xc("EPE Loose Filling"), corner_protector:xc("Corner Protector"), moister_barrier_bag:xc("Moister-Barrier Bag"), packing_video:xc("Whole-Process Packing Video"), one_percent_discount:xc("1% Discount",true), points_discount:xc("Points Discount",true), coupon_discount:xc("Coupon Discount",true), discount_code:xc("Discount code Discount",true) });
        
        d.querySelectorAll('table').forEach(t=>{
            if(t.rows[0]&&t.rows[0].textContent.toLowerCase().includes('item name')&&t.rows[0].textContent.toLowerCase().includes('operation')) {
                let cb=[], cbw=0; const pb=()=>{ if(cb.length>0){ let tq=cb.reduce((s,i)=>s+i.q,0); if(tq===0) tq=1; let isDist = cb.length>1; cb.forEach(i=>itm.push({parcel_no:pNo, di_item_id:i.d, item_name:i.n, specification:i.s, quantity:i.q, total_dist_weight_g:Math.round(cbw*(i.q/tq)), unit_weight_g:Math.round((cbw*(i.q/tq))/(i.q||1)*100)/100, _is_distributed:isDist})); cb=[]; } };
                for(let j=1; j<t.rows.length; j++){
                    let cs=t.rows[j].cells; if(cs.length>=3){
                        let rn=cs[0]?cs[0].textContent.replace(/View Inspection/g,'').replace(/\s+/g,' ').trim():''; if(!rn) continue;
                        
                        let dm = rn.match(new RegExp(window.PARCEL_RULES.regexLineItemNum, "i"));
                        let dc = dm ? dm[0] : ''; 
                        let rw = dc ? rn.replace(dc,'').trim() : rn;
                        
                        let sm = rw.match(new RegExp(window.PARCEL_RULES.regexSpecs, "i"));
                        let sp = sm && sm[1] ? sm[1].trim() : ''; 
                        let fn = rw;
                        
                        let nameMatch = rn.match(new RegExp(window.PARCEL_RULES.regexItemName, "i"));
                        if (nameMatch && nameMatch[1]) {
                            fn = nameMatch[1].trim();
                        } else {
                            if(sm && sm[0]) { fn = rw.replace(sm[0], '').trim(); }
                            if(sp && fn.includes(sp)) { fn = fn.replace(sp,'').trim(); }
                        }
                        fn = fn.replace(/[-\s,：:]+$/,'').trim();
                        
                        let qMatch = rn.match(new RegExp(window.PARCEL_RULES.regexQuantity, "i"));
                        let q = qMatch && qMatch[1] ? parseInt(qMatch[1]) : (parseInt(cs[1]?cs[1].textContent.trim():0)||0);
                        
                        let pw=parseInt(cs[2]?cs[2].textContent.trim():'');
                        if(!isNaN(pw)){pb(); cbw=pw; cb.push({d:dc,n:fn,s:sp,q:q});} else cb.push({d:dc,n:fn,s:sp,q:q});
                    }
                } pb();
            }
        });
    } return { count: sum.length, table: 'raw_parcel_summary', conflict: 'parcel_no', data: sum, table2: 'raw_parcel_items', conflict2: 'parcel_no, di_item_id', data2: itm };
}

async function syncAndCalculate() {
    let termId = 'recalcProgressTerminal';
    await executeWithButtonAction('btnCalc', '🧮 CALCULATING...', '✅ CALCULATED!', async () => {
        let term = document.getElementById(termId); if(term) term.innerHTML = window.safeHTML("");
        if (typeof importTrace === 'function') importTrace(`INITIALIZING TRUE COST WATERFALL ENGINE`, false, termId);
        if (typeof importTrace === 'function') importTrace(`▶ Fetching Cloud Memory shards [raw_orders, raw_parcel_summary, raw_parcel_items, full_landed_costs]...`, false, termId);
        
        setMasterStatus("⚙️ Downloading data...", "mod-working"); sysLog("Sync/Calc..."); setSysProgress(20, 'working');
        const [oR, sR, iR, eR] = await Promise.all([ supabaseClient.from('raw_orders').select('*'), supabaseClient.from('raw_parcel_summary').select('*'), supabaseClient.from('raw_parcel_items').select('*'), supabaseClient.from('full_landed_costs').select('parcel_no, di_item_id, neogleamz_name, neogleamz_product, quantity, lot_multiplier') ]);
        if(oR.error) throw new Error(oR.error.message); if(sR.error) throw new Error(sR.error.message); if(iR.error) throw new Error(iR.error.message);
        
        if (typeof importTrace === 'function') importTrace(`✅ Shards Locked: Orders (${(oR.data||[]).length}), Parcels (${(sR.data||[]).length}), Items (${(iR.data||[]).length})`, false, termId);
        if(!iR.data||iR.data.length===0) { 
            if (typeof importTrace === 'function') importTrace(`CRITICAL FAULT: Payload physically empty. Halted.`, true, termId);
            sysLog("No raw items.", true); setSysProgress(0, 'working'); return; 
        }
        
        if (typeof importTrace === 'function') importTrace(`▶ Executing Matrix Distillation & Weight Cross-Referencing...`, false, termId);
        sysLog("Calculating Math..."); setSysProgress(60, 'working'); setMasterStatus("🧮 Calculating...", "mod-working");
        
        let eM={}; if(eR.data) eR.data.forEach(r => eM[`${r.parcel_no}_${r.di_item_id}`]=r);
        let oM={}; (oR.data||[]).forEach(o => oM[o.di_item_id]=o); let sM={}; (sR.data||[]).forEach(s => sM[s.parcel_no]=s);
        let pT={}; iR.data.forEach(i => { if(!pT[i.parcel_no]) pT[i.parcel_no]={w:0}; pT[i.parcel_no].w += Number(i.total_dist_weight_g)||0; });
        let dI=[];
        
        iR.data.forEach(i => {
            let pN=i.parcel_no, d=i.di_item_id; let o=oM[d]||{}, s=sM[pN]||{}, e=eM[`${pN}_${d}`]||{};
            let q=e.quantity||i.quantity||1; let mult = e.lot_multiplier || 1; let up=Number(o.unit_price)||0; let uclp=Number(o.unit_china_landed_price)||up; let tw=Number(i.total_dist_weight_g)||0; let psc=Number(s.actual_paid)||0; let ptw=pT[pN].w||1;
            let uws = q > 0 ? ((tw / ptw) * psc / q) : 0; 
            let fuc = uclp + uws;
            let roundedUws = Math.round(uws * 10000) / 10000;
            let roundedFuc = Math.round(fuc * 10000) / 10000;
            let roundedTotal = Math.round(fuc * q * 100) / 100;
            
            dI.push({ parcel_no:pN, di_item_id:d, item_name:i.item_name||o.item_name||"", specification:i.specification||o.specification||"", quantity:q, lot_multiplier:mult, neogleamz_name:e.neogleamz_name||'', neogleamz_product:e.neogleamz_product||'', total_dist_weight_g:tw, unit_weight_g:i.unit_weight_g, order_date:o.order_date, order_no:o.order_no, alibaba_order:o.alibaba_order, order_unit_price:up, order_postage:o.postage, order_total:o.order_total, unit_china_landed_price:uclp, actual_paid:s.actual_paid, actual_chargeable_weight_g:s.actual_chargeable_weight_g, actual_shipping_fee:s.actual_shipping_fee, first_tier_cost:s.first_tier_cost, second_tier_cost:s.second_tier_cost, custom_clearance_fee:s.custom_clearance_fee, remote_area_surcharge:s.remote_area_surcharge, fuel_surcharge:s.fuel_surcharge, operating_cost:s.operating_cost, tax:s.tax, insurance:s.insurance, storage_fee:s.storage_fee, epe_loose_filling:s.epe_loose_filling, corner_protector:s.corner_protector, moister_barrier_bag:s.moister_barrier_bag, packing_video:s.packing_video, one_percent_discount:s.one_percent_discount, points_discount:s.points_discount, coupon_discount:s.coupon_discount, discount_code:s.discount_code, unit_ship_weight:roundedUws, final_cost_weight:roundedFuc, total_cost_weight:roundedTotal });
        });
        
        if (typeof importTrace === 'function') importTrace(`✅ Reconciliation Successful. Writing ${dI.length} normalized components to Master Ledger.`, false, termId);
        sysLog(`Pushing ${dI.length} rows...`); setSysProgress(80, 'working');
        
        const {error} = await supabaseClient.from('full_landed_costs').upsert(dI, {onConflict:'parcel_no, di_item_id'}); if(error) throw new Error(error.message);
        
        if (typeof importTrace === 'function') importTrace(`💯 CLOUD UPSERT COMPLETE: True Cost math dynamically synchronized to A.I. CFO Database.`, false, termId);
        if(typeof loadData === 'function') await loadData(true); 
        
        setSysProgress(100, 'success'); setMasterStatus(`✅ Calculated!`, "mod-success"); 
        setTimeout(()=>{setSysProgress(0,'working');}, 3000);
    }).catch(error => {
        let termId = 'recalcProgressTerminal';
        if (typeof importTrace === 'function') importTrace(`CRITICAL ENGINE FAULT: ${error.message}`, true, termId);
        setSysProgress(100, 'error'); sysLog(error.message, true); setMasterStatus("❌ Calc Error.", "mod-error"); 
        setTimeout(()=>setSysProgress(0,'working'), 3000);
    });
}

// --- 13. NEW BACKUP & RESTORE SYSTEM ---
const APP_TABLES = [
    { tableName: 'app_settings', sheetName: 'App_Settings', conflictKey: 'setting_key' },
    { tableName: 'channel_fee_rates', sheetName: 'Channel_Fee_Rates', conflictKey: 'id' },
    { tableName: 'cyclez', sheetName: 'Cyclez', conflictKey: 'id' },
    { tableName: 'full_landed_costs', sheetName: 'Master_Ledger', conflictKey: 'parcel_no, di_item_id' },
    { tableName: 'inventory_adjustments_log', sheetName: 'Inventory_Adjustments_Log', conflictKey: 'id' },
    { tableName: 'inventory_consumption', sheetName: 'Inventory', conflictKey: 'item_uuid' },
    { tableName: 'inventory_snapshots', sheetName: 'Inventory_Snapshots', conflictKey: 'id' },
    { tableName: 'label_designs', sheetName: 'Label_Designs', conflictKey: 'id' },
    { tableName: 'label_templates', sheetName: 'Label_Templates', conflictKey: 'id' },
    { tableName: 'pack_ship_sops', sheetName: 'Pack_Ship_SOPs', conflictKey: 'recipe_item_uuid' },
    { tableName: 'print_queue', sheetName: 'Print_Queue', conflictKey: 'id' },
    { tableName: 'product_recipes', sheetName: 'Recipes', conflictKey: 'product_item_uuid' },
    { tableName: 'production_sops', sheetName: 'SOPs', conflictKey: 'product_item_uuid' },
    { tableName: 'projectz', sheetName: 'Projectz', conflictKey: 'id' },
    { tableName: 'raw_orders', sheetName: 'Raw_Orders', conflictKey: 'di_item_id' },
    { tableName: 'raw_parcel_items', sheetName: 'Raw_Parcel_Items', conflictKey: 'parcel_no, di_item_id' },
    { tableName: 'raw_parcel_summary', sheetName: 'Raw_Parcel_Summary', conflictKey: 'parcel_no' },
    { tableName: 'sales_ledger', sheetName: 'Sales_Ledger', conflictKey: 'id' },
    // generatedColumns: columns the database computes by itself; a restore must not send them.
    { tableName: 'sales_orders', sheetName: 'Sales_Orders', conflictKey: 'order_id', generatedColumns: ['ship_state'] },
    { tableName: 'socialz_audience', sheetName: 'Socialz_Users', conflictKey: 'name' },
    { tableName: 'sop_archives', sheetName: 'SOP_Archives', conflictKey: 'id' },
    { tableName: 'storefront_aliases', sheetName: 'Storefront_Aliases', conflictKey: 'storefront_sku' },
    { tableName: 'tagz', sheetName: 'Tagz', conflictKey: 'id' },
    { tableName: 'task_activity', sheetName: 'Task_Activity', conflictKey: 'id' },
    { tableName: 'task_comments', sheetName: 'Task_Comments', conflictKey: 'id' },
    { tableName: 'taskz', sheetName: 'Taskz', conflictKey: 'id' },
    { tableName: 'teams', sheetName: 'Teams', conflictKey: 'id' },
    { tableName: 'tipz', sheetName: 'Tipz', conflictKey: 'id' },
    { tableName: 'work_orders', sheetName: 'Work_Orders', conflictKey: 'wo_id' }
];

const IGNORED_TABLES = [
    'registered_groups', 'shared_scenes', 'sk8lytz_app_settings', 'parsed_session_stats', 'crew_members', 'crew_memberships', 'user_profiles', 'crew_sessions', 'push_tokens', 'crews', 'admin_audit_logs', 'user_saved_presets', 'daemon_status', 'registered_devices', 'custom_builder_presets', 'led_diagnostics', 'sk8lytz_picks', 'remote_debug_logs', 'skate_sessions', 'product_catalog', 'telemetry_errors', 'spatial_ref_sys', 'telemetry_snapshots', 'discovered_devices_telemetry', 'skate_spots', 'hardware_blacklist', 'feature_flags', 'user_lifetime_stats', 'device_group_members', 'production_wos', 'team_members', 'task_dependencies', 'task_templates', 'template_subtasks', 'shopify_webhook_logs',
    // SK8Lytz phone app tables: the Hub never reads or writes them; listed here only so the export guard skips them.
    'crash_telemetry', 'spot_sessions',
    // Fix 2026-12-28: website table of short-lived phone pairing links (each expires within 5 hours); never worth restoring.
    // It shipped on neither list, so the export guard stopped every XLSX backup.
    'phone_links'
];

// Backup list (NEXUZ -> BRAINZ). Filled when the BRAINZ pane opens and after FULL SQL BACKUP.
// 4 states: Loading / Error (engine offline or request refused) / Empty / Success. Options are built with textContent.
let sqlBackupListRequest = 0;
window.fetchSqlBackups = async function() {
    const select = document.getElementById('sqlBackupSelect');
    if (!select) return;
    const requestId = ++sqlBackupListRequest;

    const showStatusLine = (text) => {
        select.replaceChildren();
        const opt = document.createElement('option');
        opt.value = '';
        opt.disabled = true;
        opt.selected = true;
        opt.textContent = text;
        select.appendChild(opt);
    };

    showStatusLine('Loading backups...');
    let backups;
    try {
        const res = await fetch('http://127.0.0.1:4000/api/vault/sql-backups');
        if (!res.ok) throw new Error('Backup list request refused');
        const data = await res.json();
        if (!data || !Array.isArray(data.backups)) throw new Error('Unexpected backup list');
        backups = data.backups;
    } catch (_e) {
        if (requestId === sqlBackupListRequest) showStatusLine('Local engine offline. Start START_NEO_ENGINE.bat, then click CONNECT ENGINE.');
        return;
    }
    if (requestId !== sqlBackupListRequest) return;

    // Only show data dumps; each is paired with a schema dump of the same time stamp.
    const dataFiles = backups.filter(f => typeof f === 'string' && f.startsWith('data_')).sort().reverse();
    if (dataFiles.length === 0) {
        showStatusLine('No backups yet. Click FULL SQL BACKUP.');
        return;
    }

    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '-- Select Backup to Restore --';
    select.appendChild(placeholder);
    dataFiles.forEach(f => {
        const opt = document.createElement('option');
        opt.value = f;
        opt.textContent = f;
        select.appendChild(opt);
    });
};

window.executeSqlBackup = async function() {
    let term = document.getElementById('backupProgressTerminal');
    if(!term) return;
    
    await window.executeWithButtonAction('btnSqlBackup', '⏳ BACKING UP...', '✅ SAVED!', async () => {
        term.innerHTML += '<div style="color:#f59e0b">[' + new Date().toLocaleTimeString() + '] ⏳ Requesting Full SQL Backup from Local Engine...</div>';
        term.scrollTop = term.scrollHeight;
        try {
            let res = await fetch('http://127.0.0.1:4000/api/vault/sql-backup', { method: 'POST' });
            
            const reader = res.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let done = false;
            
            while (!done) {
                const { value, done: doneReading } = await reader.read();
                done = doneReading;
                if (value) {
                    let text = decoder.decode(value, { stream: true });
                    text.split('\n').forEach(line => {
                        if (line.trim()) {
                            let color = '#38bdf8';
                            if (line.includes('ERROR:')) color = '#ef4444';
                            else if (line.includes('SUCCESS')) color = '#a3e635';
                            term.innerHTML += `<div style="color:${color}">${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`;
                        }
                    });
                    term.scrollTop = term.scrollHeight;
                }
            }
            setTimeout(() => { if (window.fetchSqlBackups) window.fetchSqlBackups(); }, 4000); // refresh list
        } catch(e) {
            let catchTerm = document.getElementById('backupProgressTerminal');
            if(catchTerm) catchTerm.innerHTML += '<div style="color:#ef4444">[' + new Date().toLocaleTimeString() + '] ❌ Failed to contact engine.</div>';
        }
        let finalTerm = document.getElementById('backupProgressTerminal');
        if(finalTerm) finalTerm.scrollTop = finalTerm.scrollHeight;
    });
};

window.executeSqlRestore = async function(target) {
    let select = document.getElementById('sqlBackupSelect');
    if (!select || !select.value) {
        alert("Please select a backup file to restore.");
        return;
    }
    
    if (target === 'production') {
        let confirmLive = confirm("⚠️ CRITICAL WARNING ⚠️\n\nYou are about to DESTROY and OVERWRITE the LIVE PRODUCTION DATABASE.\nAre you absolutely sure?");
        if (!confirmLive) return;
        
        let confirmTwice = confirm("LAST CHANCE: Type 'RESTORE' to obliterate production data and overwrite.");
        // We can't actually prompt for text in confirm(), so we just double confirm
        if (!confirmTwice) return;
    } else {
        let confirmSandbox = confirm("🧪 You are about to restore this backup into the LOCAL SANDBOX. Continue?");
        if (!confirmSandbox) return;
    }
    
    let term = document.getElementById('backupProgressTerminal');
    if(term) {
        term.innerHTML += '<div style="color:#ef4444">[' + new Date().toLocaleTimeString() + '] 🔥 Executing SQL Restore to ' + target.toUpperCase() + '...</div>';
        term.scrollTop = term.scrollHeight;
    }
    
    try {
        let res = await fetch('http://127.0.0.1:4000/api/vault/sql-restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file: select.value, target: target })
        });
        
        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let done = false;
        
        while (!done) {
            const { value, done: doneReading } = await reader.read();
            done = doneReading;
            if (value) {
                let text = decoder.decode(value, { stream: true });
                if(term) {
                    text.split('\n').forEach(line => {
                        if (line.trim()) {
                            let color = '#a3e635';
                            if (line.includes('ERROR:')) color = '#ef4444';
                            term.innerHTML += `<div style="color:${color}">${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`;
                        }
                    });
                    term.scrollTop = term.scrollHeight;
                }
            }
        }
    } catch(e) {
        if(term) {
            term.innerHTML += '<div style="color:#ef4444">[' + new Date().toLocaleTimeString() + '] ❌ Failed to contact engine.</div>';
            term.scrollTop = term.scrollHeight;
        }
    }
};

// Reason line under the export button (#exportBackupMsg). Text only (textContent), never markup.
// States: hidden (idle / while exporting), mod-error (reason), mod-success ("Backup downloaded.", cleared after 4 s).
let exportBackupMsgTimer = null;
function setExportBackupMsg(text, cls) {
    clearTimeout(exportBackupMsgTimer);
    const el = document.getElementById('exportBackupMsg');
    if (!el) return;
    if (!text) {
        el.textContent = '';
        el.className = 'mod-status status-idle';
        el.style.display = 'none';
        return;
    }
    el.textContent = text;
    el.className = `mod-status ${cls}`;
    el.style.display = 'block';
    if (cls === 'mod-success') {
        exportBackupMsgTimer = setTimeout(() => setExportBackupMsg(''), 4000);
    }
}

// Excel refuses any cell over 32,767 characters (a few tipz.suggestion rich-text values are ~310,000).
// On export an over-long text cell is split into `col`, `col__part2`, `col__part3`, ...; on restore the parts
// are joined back. Parts are only consumed when the base column exists, the parts are consecutive from 2,
// and each part is a string, so a real column that merely ends in `__partN` is left alone.
const BACKUP_CELL_MAX = 32000; // safely below the 32,767 limit
window.splitLongBackupCells = function(rows, maxLen = BACKUP_CELL_MAX) {
    if (!Array.isArray(rows)) return rows;
    return rows.map(row => {
        if (!row || typeof row !== 'object') return row;
        let out = null;
        for (const key of Object.keys(row)) {
            const val = row[key];
            if (typeof val !== 'string' || val.length <= maxLen) continue;
            if (!out) out = { ...row };
            let pos = 0; let part = 1;
            while (pos < val.length) {
                let end = Math.min(pos + maxLen, val.length);
                const last = val.charCodeAt(end - 1);
                // never cut a surrogate pair (emoji) in half
                if (end < val.length && end > pos + 1 && last >= 0xD800 && last <= 0xDBFF) end--;
                const name = part === 1 ? key : `${key}__part${part}`;
                if (part > 1 && Object.prototype.hasOwnProperty.call(row, name)) {
                    throw new Error(`Backup column "${name}" collides with the split-cell marker for "${key}"`);
                }
                out[name] = val.slice(pos, end);
                pos = end; part++;
            }
        }
        return out || row;
    });
};

window.joinSplitBackupCells = function(row) {
    if (!row || typeof row !== 'object') return row;
    const out = { ...row };
    for (const key of Object.keys(row)) {
        if (/__part\d+$/.test(key) || typeof out[key] !== 'string') continue;
        let n = 2; let joined = out[key];
        while (Object.prototype.hasOwnProperty.call(row, `${key}__part${n}`) && typeof row[`${key}__part${n}`] === 'string') {
            joined += row[`${key}__part${n}`];
            delete out[`${key}__part${n}`];
            n++;
        }
        out[key] = joined;
    }
    return out;
};

window.executeExport = async function() {
    await executeWithButtonAction('btnExportBackup', '⏳ EXPORTING...', '✅ EXPORTED!', async () => {
        setExportBackupMsg('');
        setMasterStatus("Exporting...", "mod-working"); sysLog("Exporting full system backup...");

        const { data: activeTables, error: rpcError } = await supabaseClient.rpc('get_active_schema_tables');
        if (rpcError) throw rpcError;
        
        const validAppTables = APP_TABLES.map(t => t.tableName);
        const activeTableNames = activeTables.map(t => t.table_name);
        
        const unhandledTables = activeTableNames.filter(t => !validAppTables.includes(t) && !IGNORED_TABLES.includes(t));
        
        if (unhandledTables.length > 0) {
            const msg = `FATAL EXPORT ERROR: Unhandled active tables found: ${unhandledTables.join(', ')}. Please update APP_TABLES or IGNORED_TABLES.`;
            const guardError = new Error(msg);
            guardError.exportReason = `Export stopped: the database has tables the backup does not know about (${unhandledTables.join(', ')}). Nothing was exported.`;
            throw guardError;
        }

        const wb = XLSX.utils.book_new();
        async function addSheet(tableName, sheetName) {
            const { data, error } = await supabaseClient.from(tableName).select('*');
            if (error) throw error;
            let exportData = data;
            if (tableName === 'product_recipes') {
                exportData = data.map(r => ({ product_item_uuid: r.product_item_uuid, components: JSON.stringify(r.components), labor_time_mins: r.labor_time_mins, labor_rate_hr: r.labor_rate_hr, msrp: r.msrp, wholesale_price: r.wholesale_price, is_subassembly: r.is_subassembly }));
            } else if (tableName === 'production_sops') {
                exportData = data.map(r => ({ product_item_uuid: r.product_item_uuid, steps: JSON.stringify(r.steps) }));
            } else if (tableName === 'work_orders') {
                exportData = data.map(r => ({ ...r, wip_state: JSON.stringify(r.wip_state), routing: JSON.stringify(r.routing || {}) }));
            } else if (tableName === 'pack_ship_sops') {
                exportData = data.map(r => ({ ...r, instruction_json: typeof r.instruction_json === 'object' ? JSON.stringify(r.instruction_json) : r.instruction_json }));
            } else if (tableName === 'sop_archives') {
                exportData = data.map(r => ({ ...r, telemetry_json: typeof r.telemetry_json === 'object' ? JSON.stringify(r.telemetry_json) : r.telemetry_json }));
            }
            exportData = window.splitLongBackupCells(exportData);
            const ws = XLSX.utils.json_to_sheet(exportData); XLSX.utils.book_append_sheet(wb, ws, sheetName);
        }
        
        // A listed table that does not exist in the database yet (client shipped before its migration) is skipped, not fatal.
        const notCreatedYet = [];
        for (const tbl of APP_TABLES) {
            if (!activeTableNames.includes(tbl.tableName)) { notCreatedYet.push(tbl.tableName); continue; }
            await addSheet(tbl.tableName, tbl.sheetName);
        }
        if (notCreatedYet.length > 0) sysLog(`Backup skipped tables not created yet: ${notCreatedYet.join(', ')}`);

        const now = new Date(); const dateStr = now.toISOString().split('T')[0]; const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');
        XLSX.writeFile(wb, `Neogleamz_Full_Backup_${dateStr}_${timeStr}.xlsx`);
        setMasterStatus("Export Complete!", "mod-success");
        setExportBackupMsg(notCreatedYet.length > 0 ? `Backup downloaded (skipped tables not created yet: ${notCreatedYet.join(', ')}).` : 'Backup downloaded.', 'mod-success');
        setTimeout(()=>{ setMasterStatus("Ready.", "status-idle"); }, 3000);
    }).catch(e => {
        sysLog(e.message, true); setMasterStatus("Export Error", "mod-error");
        const reason = e.exportReason || (e.code === '42501' ? 'Export needs an admin account.' : `Export failed: ${e.message || e}`);
        setExportBackupMsg(reason, 'mod-error');
    });
}

let pendingRestoreData = {};

window.cancelRestore = function() {
    let termId = 'backupProgressTerminal';
    document.getElementById('restorePreview').style.display = 'none';
    document.getElementById('importBackupFile').value = '';
    document.getElementById('importBackupFileTest').value = '';
    importTrace(`🗑️ RESTORE ABORTED: Payload discarded securely.`, true, termId);
    setMasterStatus("Ready.", "status-idle");
    setSysProgress(0, 'working');
    pendingRestoreData = {};
};

window.handleFileSelect = function(input, isTestMode = false) {
    const file = input.files[0]; if (!file) return;
    
    let termId = 'backupProgressTerminal';
    let term = document.getElementById(termId); if(term) term.innerHTML = window.safeHTML("");
    
    importTrace(`INITIALIZING RESTORE PROTOCOL`, false, termId);
    if(isTestMode) importTrace(`🧪 DRY RUN SANDBOX ENGAGED: Parsing Payload without writing to Supabase.`, false, termId);
    importTrace(`Loaded payload file into memory matrix: ${file.name} (${Math.round(file.size/1024)} KB)`, false, termId);
    
    setSysProgress(20, 'working'); setModuleStatus("statusBackup", "⏳ Parsing...", "mod-working");

    const reader = new FileReader();
    reader.onload = function(e) {
        importTrace(`Parsing XLSX Workbook Sheets...`, false, termId);
        try {
            const data = new Uint8Array(e.target.result); 
            const workbook = XLSX.read(data, {type: 'array'});
            pendingRestoreData = {}; let html = '';
            
            workbook.SheetNames.forEach(sheetName => {
                const roa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]).map(r => window.joinSplitBackupCells(r));
                if(roa.length > 0) { 
                    pendingRestoreData[sheetName] = roa; 
                    importTrace(`Processed Sheet [${sheetName}]: ${roa.length} valid row(s).`, false, termId);
                    html += `<label style="display:flex; align-items:center; justify-content:flex-start; gap:10px; font-size:13px; margin:6px 0; color:var(--text-main); font-weight:bold;"><input type="checkbox" class="restore-chk" value="${sheetName}" checked style="width:16px; height:16px; margin:0; flex-shrink:0; cursor:pointer;"> Restore ${sheetName.replace(/_/g, ' ')} (${roa.length} rows)</label>`; 
                }
            });
            
            if (isTestMode) {
                if (typeof window.openSandboxModal === 'function') {
                    importTrace(`🧪 SANDBOX INTERCEPT: Array diverted directly to visual inspector.`, true, termId);
                    setSysProgress(100, 'success'); setModuleStatus("statusBackup", "🧪 Test Parsed!", "mod-success"); 
                    window.openSandboxModal(pendingRestoreData, `BACKUP_RESTORE_SANDBOX`, null, `Sandbox Multi-sheet Renderer`);
                    input.value = '';
                    setTimeout(()=> { setModuleStatus("statusBackup", "Ready.", "status-idle"); setSysProgress(0,'working'); }, 3000);
                }
            } else {
                document.getElementById('restoreCheckboxes').innerHTML = window.safeHTML(html); 
                document.getElementById('restorePreview').style.display = 'block';
                importTrace(`⚠️ PRODUCTION STAGING INTERCEPT: Select target sheets to inspect.`, true, termId);
                setSysProgress(100, 'success'); setModuleStatus("statusBackup", "⚠️ Select targets...", "mod-working"); 
            }
        } catch(err) {
            importTrace(`CRITICAL FAULT: ${err.message}`, true, termId);
            sysLog(err.message, true);
            setSysProgress(100, 'error'); setModuleStatus("statusBackup", "❌ Parse Error.", "mod-error");
            input.value = '';
            setTimeout(()=> { setModuleStatus("statusBackup", "Ready.", "status-idle"); setSysProgress(0,'working'); }, 3000);
        }
    };
    reader.readAsArrayBuffer(file);
}

window.executeRestore = async function() {
    let termId = 'backupProgressTerminal';
    const checkboxes = document.querySelectorAll('.restore-chk:checked');
    if(checkboxes.length === 0) { 
        importTrace(`CRITICAL FAULT: No sheets selected.`, true, termId);
        sysLog("Validation Error: Backup Restoral aborted, no sheets selected.", true); 
        return alert("Select at least one sheet."); 
    }
    
    let filteredData = {};
    for (let chk of checkboxes) {
        filteredData[chk.value] = pendingRestoreData[chk.value];
    }
    
    if (typeof window.openSandboxModal === 'function') {
        importTrace(`⚠️ PRODUCTION STAGING INTERCEPT: Filtered array diverted to visual inspector.`, true, termId);
        let liveImportContext = {
            termId: termId,
            statId: "statusBackup",
            inputNodeId: "importBackupFile",
            customCommitFn: async () => {
                await commitLiveRestore(filteredData);
            }
        };
        window.openSandboxModal(filteredData, `PRODUCTION_BACKUP_TARGETS`, null, `Sandbox Multi-sheet Renderer`, null, liveImportContext);
    }
}

async function commitLiveRestore(dataDict) {
    let termId = 'backupProgressTerminal';
    const sheetNames = Object.keys(dataDict);
    
    try {
        setMasterStatus("Restoring...", "mod-working"); setSysProgress(20, 'working');
        importTrace(`▶ Execution Phase: Cloud Upsert initialized. Target: Supabase DB.`, false, termId);

        let iterIdx = 1; let ttlChecks = sheetNames.length;
        for (let sheetName of sheetNames) {
            const rawData = dataDict[sheetName].map(r => window.joinSplitBackupCells(r)); // join any split long cells before the row is written
            sysLog(`Restoring sheet: ${sheetName}`);
            
            let tableName = ''; let conflictKey = ''; let parsedData = rawData;
            
            const appTbl = APP_TABLES.find(t => t.sheetName === sheetName);
            if (appTbl) {
                tableName = appTbl.tableName;
                conflictKey = appTbl.conflictKey;
            }
            
            if (sheetName === 'Recipes') { parsedData = rawData.map(r => ({ ...r, components: JSON.parse(r.components || '[]') })); } 
            else if (sheetName === 'Work_Orders') { parsedData = rawData.map(r => ({ ...r, wip_state: JSON.parse(r.wip_state || '{}'), routing: JSON.parse(r.routing || '{}') })); } 
            else if (sheetName === 'SOPs') { parsedData = rawData.map(r => ({ ...r, steps: JSON.parse(r.steps || '[]') })); }
            else if (sheetName === 'Pack_Ship_SOPs') { parsedData = rawData.map(r => ({ ...r, instruction_json: typeof r.instruction_json === 'string' && r.instruction_json.startsWith('{') ? JSON.parse(r.instruction_json) : r.instruction_json })); }
            else if (sheetName === 'SOP_Archives') { parsedData = rawData.map(r => ({ ...r, telemetry_json: typeof r.telemetry_json === 'string' && r.telemetry_json.startsWith('[') ? JSON.parse(r.telemetry_json) : r.telemetry_json })); }
            
            if (appTbl && Array.isArray(appTbl.generatedColumns) && appTbl.generatedColumns.length > 0) {
                const skipCols = new Set(appTbl.generatedColumns); // never mutate the staged rows: copy, then drop the database-computed keys
                parsedData = parsedData.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !skipCols.has(k))));
            }
            
            if (tableName) {
                importTrace(`▶ Upserting ${parsedData.length} records into [${tableName}]... (${iterIdx}/${ttlChecks})`, false, termId);
                const { error } = await supabaseClient.from(tableName).upsert(parsedData, { onConflict: conflictKey });
                if (error) { importTrace(`❌ FAIL: Write to [${tableName}] rejected: ${error.message}`, true, termId); throw error; }
                importTrace(`✅ SUCCESS: [${tableName}] safely synchronized.`, false, termId);
            }
            iterIdx++;
        }
        
        importTrace(`💯 RESTORE COMPLETE: All target sheets restored to Cloud memory.`, false, termId);
        setMasterStatus("Complete!", "mod-success"); 
        
        document.getElementById('restorePreview').style.display = 'none';
        document.getElementById('importBackupFile').value = '';
        pendingRestoreData = {};
        
        if(typeof loadData === 'function') await loadData(true);
    } catch(e) { 
        sysLog(e.message, true); 
        importTrace(`CRITICAL FAULT DURING UPSERT: ${e.message}`, true, termId);
        setMasterStatus("Restore Error", "mod-error"); 
        throw e;
    }
}

// ----------------------------------------------------
// UNIFIED TEMPLATE-DRIVEN REGEX PLAYGROUND BUILDER
// ----------------------------------------------------
window.EXTRACTOR_CONFIGS = {
    orders: {
        title: "Orderz RegEx Playground",
        rulesKey: "PARSER_RULES",
        profilesKey: "PARSER_PROFILES",
        activeProfileIdxKey: "ACTIVE_PROFILE_INDEX",
        evaluatorFn: "evaluateLiveRegex",
        evaluatorAllFn: "evaluateAllRegex",
        saveNewFn: "saveRegexPresetAsNew",
        overwriteFn: "overwriteCurrentRegexPreset",
        deleteFn: "deleteRegexPreset",
        onDropdownChangeFn: "loadSelectedRegexPreset",
        closeModalFn: "closeParserConfig",
        applyBtnFn: "window.PARSER_RULES=window.getCurrentUIRules(); window.closeParserConfig();",
        livePlaygroundPayloadId: "liveRegexPlaygroundPayload",
        searchBoxId: "liveRegexSearchBox",
        toggleViewFn: "toggleRawOrderView",
        resetFn: "restoreDefaultParserRules",
        presetDropdownId: "regexPresetSelect",
        groups: [
            {
                table: "raw_orders",
                label_suffix: "ORDER METADATA",
                icon: "🗂️",
                color: "#38bdf8",
                fields: [
                    { id: "regexOrderNum", prop: "regexOrderNum", label: "Order Number (DO String)", type: "input", color: "#ec4899", placeholder: "/DO\\\\d+/" },
                    { id: "regexOrderDate", prop: "regexOrderDate", label: "Order Date Structure", type: "input", color: "#8b5cf6", placeholder: "/\\\\d{4}-\\\\d{2}-\\\\d{2}/" },
                    { id: "regexOrderTotal", prop: "regexOrderTotal", label: "Total Amount Parser (Capture Group 1)", type: "input", color: "#10b981", placeholder: "/Total Amount:.*?[￥$]\\\\s*([\\\\d.]+)/i" },
                    { id: "regexFeeStructure", prop: "regexPostage", label: "Postage Deductions ({FEE_NAME} intercepts string)", type: "input", color: "#f43f5e", placeholder: "/{FEE_NAME}\\\\s*-\\\\s*(?:US \\\\$|CN ￥)\\\\s*([\\\\d.]+)/" },
                    { id: "regexSecondaryFee", prop: "regexMakeup", label: "Secondary Make Up Fee (Capture Group 1)", type: "input", color: "#d946ef", placeholder: "/Make up the postage\\\\s*(?:US \\\\$|CN ￥)\\\\s*([\\\\d.]+)/" }
                ]
            },
            {
                table: "raw_orders",
                label_suffix: "LINE ITEMS",
                icon: "📦",
                color: "#ec4899",
                fields: [
                    { id: "regexLineItemNum", prop: "regexLineItemNum", label: "Line Item Internal Number (DI String)", type: "input", color: "#06b6d4", placeholder: "/DI\\\\d+/" },
                    { id: "regexAlibabaOrder", prop: "regexAlibabaOrder", label: "Alibaba Target Order ID", type: "readonly", color: "#64748b", placeholder: "🤖 System Auto-Extracted via (?:ALIBABA|TB|Order) pattern." },
                    { id: "regexUnitPrice", prop: "regexUnitPrice", label: "Unit Price Identifier (Capture Group 1)", type: "input", color: "#6366f1", placeholder: "/Unit\\\\s*Price.*?([\\\\d.]+)/i" },
                    { id: "regexItemName", prop: "regexItemName", label: "Item Name Parser (Capture Group 1)", type: "input", color: "#eab308", placeholder: "/DI\\\\d+\\\\s+([^\\\\n]+)/" },
                    { id: "regexQuantity", prop: "regexQuantity", label: "Quantity Identifier (Capture Group 1)", type: "input", color: "#3b82f6", placeholder: "/(?:US \\\\$|CN ￥).*?\\\\n(\\\\d+)/" },
                    { id: "regexSpecs", prop: "regexSpecs", label: "Product Specification Tag (Capture Group 1)", type: "textarea", height: "50px", color: "#f59e0b", placeholder: "/(?:Specification model|specification|Product specifications.../" },
                    { id: "regexChinaLanded", prop: "regexChinaLanded", label: "Unit China Landed Price (Calculated)", type: "readonly", color: "#94a3b8", placeholder: "🧮 Math Object: (Unit Price) + (Fees ÷ Total Qty)." }
                ]
            }
        ]
    },
    parcels: {
        title: "Parcelz RegEx Playground",
        rulesKey: "PARCEL_RULES",
        profilesKey: "PARCEL_PROFILES",
        activeProfileIdxKey: "ACTIVE_PARCEL_PROFILE_INDEX",
        evaluatorFn: "evaluateLiveParcelRegex",
        evaluatorAllFn: "evaluateAllParcelRegex",
        saveNewFn: "saveParcelRegexPresetAsNew",
        overwriteFn: "overwriteCurrentParcelRegexPreset",
        deleteFn: "deleteParcelRegexPreset",
        onDropdownChangeFn: "loadSelectedParcelRegexPreset",
        closeModalFn: "closeParcelConfig",
        applyBtnFn: "window.PARCEL_RULES=window.getCurrentParcelUIRules(); window.closeParcelConfig();",
        livePlaygroundPayloadId: "liveParcelRegexPlaygroundPayload",
        searchBoxId: "liveParcelRegexSearchBox",
        toggleViewFn: "toggleRawParcelView",
        resetFn: "restoreDefaultParcelRules",
        presetDropdownId: "parcelPresetSelect",
        groups: [
            {
                table: "raw_parcel_summary",
                label_suffix: "METADATA",
                icon: "🗂️",
                color: "#38bdf8",
                fields: [
                    { id: "regexParcelNum", prop: "regexParcelNum", label: "Parcel Number", type: "input", color: "#ec4899", placeholder: "/PN\\\\d{11}/" },
                    { id: "regexActualPaid", prop: "regexActualPaid", label: "Total Actual Paid", type: "input", color: "#8b5cf6", placeholder: "/Actual Paid\\\\s*:\\\\s*US \\\\$\\\\s*([\\\\d.]+)/" },
                    { id: "regexChargeableWeight", prop: "regexChargeableWeight", label: "Chargeable Weight", type: "input", color: "#10b981", placeholder: "/Actual Chargeable Weight\\\\s*(\\\\d+)\\\\s*g/" },
                    { id: "regexFeeStructure", prop: "regexFeeStructure", label: "Base Fee Extractor ({FEE_NAME} intercepts string)", type: "input", color: "#f43f5e", placeholder: "/{FEE_NAME}\\\\s*(?:US \\\\$|CN ￥)\\\\s*([\\\\d.]+)/" },
                    { id: "regexDeductionStructure", prop: "regexDeductionStructure", label: "Base Deduction Extractor ({FEE_NAME} intercepts string)", type: "input", color: "#d946ef", placeholder: "/{FEE_NAME}\\\\s*-\\\\s*(?:US \\\\$|CN ￥)\\\\s*([\\\\d.]+)/" }
                ]
            },
            {
                table: "raw_parcel_items",
                label_suffix: "LINE ITEMS",
                icon: "📦",
                color: "#ec4899",
                fields: [
                    { id: "regexParcelLineItemNum", prop: "regexLineItemNum", label: "Line Item Number (DI String)", type: "input", color: "#06b6d4", placeholder: "/DI\\\\d+/" },
                    { id: "regexParcelItemName", prop: "regexItemName", label: "Item Name Parser (Capture Group 1)", type: "input", color: "#eab308", placeholder: "/DI\\\\d+\\\\s+([^\\\\n]+)/" },
                    { id: "regexParcelQuantity", prop: "regexQuantity", label: "Quantity Identifier (Capture Group 1)", type: "input", color: "#3b82f6", placeholder: "/\\\\n(\\\\d+)\\\\n\\\\d+(?:\\\\n|$)/" },
                    { id: "regexGroupWeight", prop: "regexGroupWeight", label: "Base Group Weight Extractor (Capture Group 1)", type: "input", color: "#a855f7", placeholder: "/\\\\n\\\\d+\\\\n(\\\\d+)(?:\\\\n|$)/" },
                    { id: "regexParcelSpecs", prop: "regexSpecs", label: "Product Specification Tag", type: "textarea", height: "50px", color: "#f59e0b", placeholder: "/(?:specification|Color|model)[：:]\\\\s*(.*)/" },
                    { id: "regexTotalDistWeight", prop: "regexTotalDistWeight", label: "Total Dist. Weight (Calculated G)", type: "readonly", color: "#7c3aed", placeholder: "🧮 Math Object: Base Weight split dynamically by Unit Array." },
                    { id: "regexUnitWeight", prop: "regexUnitWeight", label: "Unit Weight (Calculated G)", type: "readonly", color: "#c084fc", placeholder: "🧮 Math Object: (Total Dist. Weight) ÷ (Quantity)." }
                ]
            }
        ]
    }
};

window.openGlobalRegexPlayground = function(type) {
    if (type === "orders" && !window.PARSER_RULES) loadParserConfig();
    if (type === "parcels" && !window.PARCEL_RULES) loadParcelConfig();
    
    let conf = window.EXTRACTOR_CONFIGS[type];
    if (!conf) return;

    let h = `<div id="globalRegexModalWrapper" data-regex-type="${type}" style="background:var(--bg-panel); border:1px solid var(--border-color); border-radius:12px; width:98vw; height:94vh; margin-top:30px; display:flex; flex-direction:column; box-shadow:0 15px 50px rgba(0,0,0,0.5);">
        <div style="padding:15px 25px; border-bottom:1px solid rgba(255,255,255,0.1); display:flex; align-items:center; background:rgba(56, 189, 248, 0.1); border-radius:12px 12px 0 0; position:relative;">
            <div style="flex:1;">
                <h2 style="margin:0; font-size:18px; color:#38bdf8; display:flex; align-items:center; gap:10px;">⚙️ <span>${conf.title}</span></h2>
                <p style="margin:4px 0 0 0; font-size:12px; color:var(--text-muted); padding-right:30px;">Visually verify logic mappings. As you type, the engine evaluates your strings instantly against the cached target.</p>
            </div>
            <div style="display:flex; align-items:center; gap:15px; margin-top:-6px;">
                <button type="button" data-app-click="open-regex-helper" style="cursor:pointer; font-size:13px; color:#10b981; text-decoration:none; display:flex; align-items:center; justify-content:center; gap:5px; border:1px solid #10b981; padding:0 15px; border-radius:6px; background:rgba(16, 185, 129, 0.1); max-width:max-content; height:32px;">📚 REGEX HELPER ENGINE ↗</button>
                <button data-app-click="close-regex-modal" class="btn-red-muted" style="font-size:13px; font-weight:bold; height:32px; width: max-content; padding: 0 15px;" title="Close Window">Close</button>
            </div>
        </div>
        
        <div style="display:flex; flex:1; overflow:hidden;">
            <!-- Left Column: Input Fields -->
            <div style="flex:1; padding:15px; overflow-y:auto; border-right:1px solid rgba(255,255,255,0.05); display:flex; flex-direction:column; gap:8px; max-width:400px; font-size:11px;">
                
                <div style="padding:10px; border:1px solid rgba(${type==='orders'?'56, 189, 248':'245, 158, 11'}, 0.3); background:rgba(${type==='orders'?'56, 189, 248':'245, 158, 11'}, 0.05); border-radius:8px; display:flex; flex-direction:column; gap:6px;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span style="font-size:11px; color:#fff; font-weight:bold;">Active Regex Profile</span>
                        <div style="display:flex; gap:6px;">
                            <button data-app-click="save-new-regex-preset" class="btn-blue-muted btn-sm" style="font-size:9px;">💾 Save As New</button>
                            <button id="btnOverwritePreset" data-app-click="overwrite-regex-preset" class="btn-orange-muted btn-sm" style="font-size:9px; display:none;">🔄 Overwrite</button>
                            <button id="btnDeletePreset" data-app-click="delete-regex-preset" class="btn-red-muted btn-sm" style="font-size:9px; display:none;">🗑️ Delete</button>
                        </div>
                    </div>
                    <select id="${conf.presetDropdownId}" class="input-dark" style="font-size:11px; padding:4px; width:100%; border:1px solid ${type==='orders'?'#38bdf8':'#f59e0b'};" data-app-change="regex-preset-dropdown"></select>
                </div>`;

    conf.groups.forEach((g, gIdx) => {
        let suffixHTML = g.label_suffix ? `<span style="opacity:0.7; font-size:10px;">(${g.label_suffix})</span>` : ``;
        h += `<div style="margin: 10px 0 0 0; padding-bottom:5px; border-bottom:2px solid ${g.color}; cursor:pointer;" data-app-click="toggle-regex-group" data-group-type="${type}" data-group-idx="${gIdx}">
            <h3 style="margin:0; font-size:12px; color:${g.color}; text-transform:uppercase; display:flex; justify-content:space-between; align-items:center;">
                <span>${g.icon} ${g.table} ${suffixHTML}</span> <span style="font-size:10px; opacity:0.5;">▼</span>
            </h3>
        </div>
        <div id="dynGrp_${type}_${gIdx}" style="display:flex; flex-direction:column; gap:8px;">`;
        
        g.fields.forEach(f => {
            h += `<div style="padding-bottom:10px; border-bottom:1px dashed rgba(255,255,255,0.1);">
                    <h4 style="margin:0 0 4px 0; color:${f.color}; font-size:11px;">${f.label}</h4>`;
            
            
            if (f.type === "textarea") {
                 h += `<textarea id="${f.id}" data-app-keyup="evaluate-regex-field" data-field-id="${f.id}" style="width:100%; height:${f.height}; font-family:monospace; background:black; color:#10b981; resize:vertical; padding:6px; border:1px solid var(--border-color); border-radius:6px; font-size:10px;" placeholder="${f.placeholder}"></textarea>`;
            } else if (f.type === "readonly") {
                 h += `<div style="width:100%; font-family:monospace; background:rgba(0,0,0,0.5); color:${f.color}; font-size:11px; padding:6px; border:1px solid ${f.color}40; border-radius:4px; display:flex; align-items:center; gap:6px;">${f.placeholder}</div>`;
            } else {
                 h += `<input type="text" id="${f.id}" data-app-keyup="evaluate-regex-field" data-field-id="${f.id}" style="width:100%; font-family:monospace; background:black; color:#10b981; font-size:11px;" placeholder="${f.placeholder}">`;
            }
            if (f.type !== "readonly") h += `<div id="eval_${f.id}" style="font-size:10px; margin-top:4px; min-height:12px; color:#cbd5e1;"></div>`;
            h += `</div>`;
        });
        h += `</div>`;
    });

    h += `</div>
            <!-- Right Column: Live Target Payload -->
            <div style="flex:1; padding:20px; background:rgba(0,0,0,0.3); border-radius: 0 0 12px 0; display:flex; flex-direction:column;">
                <h3 style="margin:0 0 10px 0; color:#f59e0b; display:flex; justify-content:space-between; align-items:center;">
                    🎯 Live Target Text Payload
                    <div style="display:flex; gap:6px;">
                        <button id="btnToggleView" data-app-click="toggle-regex-view" class="btn-slate-muted btn-sm" style="font-size:10px;">👁️ VIEW SOURCE HTML</button>
                        <button data-app-click="reset-regex-defaults" class="btn-red-muted btn-sm" style="font-size:10px;">RESET TO DEFAULTS</button>
                    </div>
                </h3>
                <input type="text" id="${conf.searchBoxId}" class="input-dark" style="margin-bottom:10px; font-size:12px; font-family:monospace; width:100%;" placeholder="🔍 Search:   Type to instantly find and highlight string matches..." data-app-keyup="evaluate-regex-all">
                
                <div class="grid-stack" style="flex:1; border:1px solid rgba(255,255,255,0.1); border-radius:6px; overflow:hidden;">
                    <textarea id="${conf.livePlaygroundPayloadId}" style="width:100%; height:100%; background:transparent; color:transparent; caret-color:#10b981; font-family:monospace; font-size:11px; padding:10px; resize:none; border:none; z-index:1;" data-app-input="evaluate-regex-all" spellcheck="false"></textarea>
                    
                    <!-- Visualization Layer below the transparent text -->
                    <div id="${type}liveRegexHighlightLayer" style="width:100%; height:100%; font-family:monospace; font-size:11px; padding:10px; pointer-events:none; z-index:0; overflow:hidden; white-space:pre-wrap; word-wrap:break-word; color:#cbd5e1; background:black;"></div>
                </div>
            </div>
        </div>
        
        <!-- Modal Footer -->
        <div style="padding:15px 25px; background:var(--bg-panel); border-top:1px solid rgba(255,255,255,0.1); display:flex; justify-content:flex-end; gap:10px; border-radius:0 0 12px 12px;">
            <button class="btn-red-muted" data-app-click="close-regex-modal">Cancel</button>
            <button class="btn-green-neon" style="padding:10px 25px; font-weight:bold;" data-app-click="apply-regex-rules">✅ APPLY ACTIVE RULES (TEMPORARY)</button>
        </div>
    </div>`;

    document.getElementById("globalRegexPlaygroundModalContainer").innerHTML = window.safeHTML(h);
    document.getElementById("globalRegexPlaygroundModalContainer").style.display = "flex";

    // Bind scroll syncing between textarea and highlight layer safely
    let payloadBox = document.getElementById(conf.livePlaygroundPayloadId);
    let hlLayer = document.getElementById(type + "liveRegexHighlightLayer");
    if (payloadBox && hlLayer) {
        if (payloadBox._scrollSyncHandler) { payloadBox.removeEventListener("scroll", payloadBox._scrollSyncHandler); }
        payloadBox._scrollSyncHandler = function() {
            hlLayer.scrollTop = payloadBox.scrollTop;
            hlLayer.scrollLeft = payloadBox.scrollLeft;
        };
        payloadBox.addEventListener("scroll", payloadBox._scrollSyncHandler);
    }

    // Explicit backward compatibility for older hardcoded spans
    // Note: older evaluateLiveRegex functions look directly for 'liveRegexHighlightLayer'
    if (type === "orders") hlLayer.id = "liveRegexHighlightLayer";
    if (type === "parcels") hlLayer.id = "liveParcelRegexHighlightLayer";

    // Now populate the generated interface with the current active rules mapped in JSON
    let activeRules = window[conf.rulesKey];
    conf.groups.forEach(g => {
        g.fields.forEach(f => {
            let el = document.getElementById(f.id);
            if(el) el.value = activeRules[f.prop] || "";
        });
    });

    if (type === "orders") {
        document.getElementById(conf.livePlaygroundPayloadId).value = window.__LATEST_RAW_ORDER_DUMP || "";
        window._isOrderRawView = false;
        if(typeof window.renderPresetDropdown === 'function') window.renderPresetDropdown();
        if(typeof window.evaluateAllRegex === 'function') setTimeout(window.evaluateAllRegex, 50);
    } else {
        document.getElementById(conf.livePlaygroundPayloadId).value = window.__LATEST_RAW_PARCEL_DUMP || "";
        window._isParcelRawView = false;
        if(typeof window.renderParcelPresetDropdown === 'function') window.renderParcelPresetDropdown();
        if(typeof window.evaluateAllParcelRegex === 'function') setTimeout(window.evaluateAllParcelRegex, 50);
    }
};



// ==================== PAPER PROFILES MGR ====================
window.activePaperProfiles = [
    { n: 'Dymo 2.25" x 1.25"', w: 2.25, h: 1.25 },
    { n: 'Dymo Address 1.125" x 3.5"', w: 3.5, h: 1.125 },
    { n: 'Dymo Return 0.75" x 2"', w: 2, h: 0.75 },
    { n: 'Dymo Multi 2.125" x 1"', w: 2.125, h: 1 },
    { n: 'Square 1.0" x 1.0"', w: 1, h: 1 },
    { n: 'Standard 3.0" x 1.0"', w: 3, h: 1 },
    { n: 'Shipping 4.0" x 6.0"', w: 4, h: 6 },
    { n: 'A4 Sheet List', w: 8.5, h: 11 }
];

window.loadPaperProfiles = async function() {
    try {
        const { data, error } = await supabaseClient.from('app_settings').select('setting_value').eq('setting_key', 'paper_profiles').single();
        if (data && data.setting_value) {
            let val = data.setting_value;
            if (typeof val === 'string') {
                try { val = JSON.parse(val); } catch(e) { /* ignore */ }
            }
            if (Array.isArray(val)) {
                window.activePaperProfiles = val;
            } else {
                console.warn("Paper profiles cloud config was not an array. Resetting.");
                await savePaperProfiles(false);
            }
        } else {
            await savePaperProfiles(false);
        }
    } catch(e) {
        sysLog("Paper Profile Init Error: " + e.message, true);
        console.warn("No paper profiles cloud config found: " + e.message);
    }
    renderPaperProfileTable();
    renderPaperProfileDropdowns();
}

async function savePaperProfiles(silent = false) {
    if (!silent) setMasterStatus("Saving Papers...", "mod-working");
    try {
        await supabaseClient.from('app_settings').upsert({ setting_key: 'paper_profiles', setting_value: window.activePaperProfiles });
        if (!silent) {
            setMasterStatus("Profiles Saved!", "mod-success");
            setTimeout(() => setMasterStatus("Ready.", "status-idle"), 2000);
            renderPaperProfileDropdowns();
        }
    } catch(e) {
        sysLog("Table fetch failed: " + e.message, true);
        if (!silent) setMasterStatus("Error Saving", "mod-error");
    }
}

let editingPaperIdx = -1;

function renderPaperProfileTable() {
    const tbody = document.getElementById('paperProfileTableBody');
    if (!tbody) return;
    let h = '';
    window.activePaperProfiles.forEach((p, idx) => {
        if (editingPaperIdx === idx) {
             h += `<tr data-app-dragover="paperDragOver" data-app-drop="paperDragDrop" data-idx="${idx}" style="display: table-row !important;">`;
             h += `<td style="width: 45% !important; display: table-cell !important; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;"><input type="text" id="inlineEditN_${idx}" value="${p.n.replace(/"/g, '&quot;')}" style="width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; display: block !important; padding: 6px; font-size: 12px; background: var(--bg-input); color: white; border: 1px solid var(--border-color); border-radius: 4px;"></td>`;
             h += `<td style="width: 18% !important; display: table-cell !important; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;"><input type="number" step="any" id="inlineEditW_${idx}" value="${p.w}" style="width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; display: block !important; padding: 6px; font-size: 12px; text-align: right; background: var(--bg-input); color: white; border: 1px solid var(--border-color); border-radius: 4px;"></td>`;
             h += `<td style="width: 18% !important; display: table-cell !important; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;"><input type="number" step="any" id="inlineEditH_${idx}" value="${p.h}" style="width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; display: block !important; padding: 6px; font-size: 12px; text-align: right; background: var(--bg-input); color: white; border: 1px solid var(--border-color); border-radius: 4px;"></td>`;
             h += `<td style="width: 19% !important; display: table-cell !important; padding: 10px; text-align: center; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;">
                      <div style="display: flex; justify-content: center; gap: 6px;">
                          <button class="btn-green btn-action-dense" style="width: auto !important; min-width: auto !important; height: 28px !important; min-height: auto !important; padding: 4px 10px !important; font-size: 11px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; font-family: 'Righteous', sans-serif;" data-app-click="save-paper-inline" data-idx="${idx}">SAVE</button>
                      </div>
                   </td>`;
             h += `</tr>`;
        } else {
             h += `<tr draggable="true" data-app-dragstart="paperDragStart" data-app-dragover="paperDragOver" data-app-drop="paperDragDrop" data-app-dragend="paperDragEnd" data-idx="${idx}" style="display: table-row !important; cursor: grab; user-select: none;">`;
             h += `<td style="width: 45% !important; display: table-cell !important; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); font-weight: bold; white-space: normal; word-break: break-word; vertical-align: middle;"><span style="cursor: grab; margin-right: 8px; opacity: 0.5;">☰</span>${p.n}</td>`;
             h += `<td style="width: 18% !important; display: table-cell !important; padding: 10px; text-align: right; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;">${p.w}"</td>`;
             h += `<td style="width: 18% !important; display: table-cell !important; padding: 10px; text-align: right; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;">${p.h}"</td>`;
             h += `<td style="width: 19% !important; display: table-cell !important; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); vertical-align: middle;">
                      <div style="display: flex; justify-content: center; gap: 6px;">
                          <button class="btn-ghost-base btn-ghost-brand btn-action-dense" style="width: 28px !important; min-width: 28px !important; height: 28px !important; min-height: 28px !important; padding: 0 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; font-size: 12px !important;" data-app-click="edit-paper-profile" data-idx="${idx}">✏️</button>
                          <button class="btn-red-muted btn-action-dense" style="width: 28px !important; min-width: 28px !important; height: 28px !important; min-height: 28px !important; padding: 0 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; font-size: 12px !important;" data-app-click="delete-paper-profile" data-idx="${idx}">🗑️</button>
                      </div>
                   </td>`;
             h += `</tr>`;
        }
    });
    // Always sanitize (no unsanitized fallback). Bare <tr> markup is dropped by the HTML parser outside a table,
    // so sanitize inside a table wrapper and move the cleaned rows into the live tbody as nodes.
    const temp = document.createElement('div');
    temp.innerHTML = window.safeHTML(`<table><tbody>${h}</tbody></table>`);
    const tbodySanitized = temp.querySelector('tbody');
    tbody.replaceChildren(...(tbodySanitized ? Array.from(tbodySanitized.childNodes) : []));
}

let paperDraggedIdx = null;

window.paperDragStart = function(e, idx) {
    paperDraggedIdx = idx;
    if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
    }
    const tr = e.target.closest('tr');
    if (tr) {
        tr.style.opacity = '0.4';
    }
};

window.paperDragOver = function(e) {
    e.preventDefault();
    if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move';
    }
};

window.paperDragDrop = function(e, targetIdx) {
    e.preventDefault();
    if (paperDraggedIdx !== null && paperDraggedIdx !== targetIdx) {
        const draggedItem = window.activePaperProfiles[paperDraggedIdx];
        window.activePaperProfiles.splice(paperDraggedIdx, 1);
        window.activePaperProfiles.splice(targetIdx, 0, draggedItem);
        
        renderPaperProfileTable();
        savePaperProfiles(false);
    }
    paperDraggedIdx = null;
};

window.paperDragEnd = function(e) {
    const tr = e.target.closest('tr');
    if (tr) {
        tr.style.opacity = '1';
    }
    paperDraggedIdx = null;
};

// Delegate drag events globally
document.addEventListener('dragstart', (e) => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    const el = e.target.closest('[data-app-dragstart]');
    if (el && el.dataset.appDragstart === 'paperDragStart') {
        const idx = parseInt(el.getAttribute('data-idx'));
        if (!isNaN(idx)) window.paperDragStart(e, idx);
    }
});

document.addEventListener('dragover', (e) => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    const el = e.target.closest('[data-app-dragover]');
    if (el && el.dataset.appDragover === 'paperDragOver') {
        window.paperDragOver(e);
    }
});

document.addEventListener('drop', (e) => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    const el = e.target.closest('[data-app-drop]');
    if (el && el.dataset.appDrop === 'paperDragDrop') {
        const idx = parseInt(el.getAttribute('data-idx'));
        if (!isNaN(idx)) window.paperDragDrop(e, idx);
    }
});

document.addEventListener('dragend', (e) => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    const el = e.target.closest('[data-app-dragend]');
    if (el && el.dataset.appDragend === 'paperDragEnd') {
        window.paperDragEnd(e);
    }
});

function editPaperProfile(idx) {
    editingPaperIdx = idx;
    renderPaperProfileTable();
}

function saveInlineEditPaper(idx) {
    const n = document.getElementById(`inlineEditN_${idx}`).value.trim();
    const w = parseFloat(document.getElementById(`inlineEditW_${idx}`).value);
    const h = parseFloat(document.getElementById(`inlineEditH_${idx}`).value);
    if (!n || isNaN(w) || isNaN(h) || w <= 0 || h <= 0) { sysLog("Validation Error: Invalid paper dimensions.", true); return alert('Invalid paper dimensions.'); }
    
    window.activePaperProfiles[idx] = { n, w, h };
    editingPaperIdx = -1;
    renderPaperProfileTable();
    savePaperProfiles(false);
}

window.addPaperProfile = function() {
    const n = document.getElementById('newPaperName').value.trim();
    const w = parseFloat(document.getElementById('newPaperW').value);
    const h = parseFloat(document.getElementById('newPaperH').value);
    if (!n || isNaN(w) || isNaN(h) || w <= 0 || h <= 0) { sysLog("Validation Error: Invalid paper dimensions.", true); return alert('Invalid paper dimensions.'); }
    
    window.activePaperProfiles.push({ n, w, h });
    
    document.getElementById('newPaperName').value = '';
    document.getElementById('newPaperW').value = '';
    document.getElementById('newPaperH').value = '';
    renderPaperProfileTable();
    savePaperProfiles(false);
}

function deletePaperProfile(idx) {
    if(!confirm("Delete this Paper Profile?")) return;
    window.activePaperProfiles.splice(idx, 1);
    renderPaperProfileTable();
    savePaperProfiles(false);
}

function renderPaperProfileDropdowns() {
    const lists = ['barcodzSizeSelect', 'labelzSizeSelect', 'labelzDesignerSize'];
    lists.forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        let pValStr = sel.value; 
        let pName = "";
        if (pValStr) {
            try { pName = JSON.parse(pValStr).n; } catch(e) { console.warn("Paper profile JSON parse skipped:", e.message); }
        }
        
        let h = '';
        window.activePaperProfiles.forEach(p => {
            let jsonStr = JSON.stringify(p).replace(/"/g, '&quot;');
            let selStr = p.n === pName ? ' selected' : '';
            h += `<option value="${jsonStr}"${selStr}>${p.n}</option>`;
        });
        sel.innerHTML = window.safeHTML(h);
    });
}
// ============================================================
// SYSTEM TOOLS EVENT DELEGATION
// Combats memory leaks and enforces Vanilla DOM Mastery
// ============================================================
document.addEventListener('click', function(e) {
    let appClick = e.target.closest('[data-app-click]');
    if (!appClick) return;
    
    let action = appClick.getAttribute('data-app-click');
    let modalWrapper = appClick.closest('[data-regex-type]');
    let type = modalWrapper ? modalWrapper.getAttribute('data-regex-type') : null;
    let conf = type ? window.EXTRACTOR_CONFIGS[type] : null;

    if (action === 'open-regex-helper') {
        e.stopPropagation(); e.preventDefault();
        window.open('https://regex101.com/', '_blank');
        return false;
    }
    if (action === 'close-regex-modal' && conf && typeof window[conf.closeModalFn] === 'function') {
        window[conf.closeModalFn]();
    }
    if (action === 'save-new-regex-preset' && conf && typeof window[conf.saveNewFn] === 'function') {
        window[conf.saveNewFn]();
    }
    if (action === 'overwrite-regex-preset' && conf && typeof window[conf.overwriteFn] === 'function') {
        window[conf.overwriteFn]();
    }
    if (action === 'delete-regex-preset' && conf && typeof window[conf.deleteFn] === 'function') {
        window[conf.deleteFn]();
    }
    if (action === 'toggle-regex-group') {
        let gIdx = appClick.getAttribute('data-group-idx');
        let el = document.getElementById(`dynGrp_${type}_${gIdx}`);
        if(el) el.style.display = el.style.display === 'none' ? 'flex' : 'none';
    }
    if (action === 'toggle-regex-view' && conf && typeof window[conf.toggleViewFn] === 'function') {
        window[conf.toggleViewFn]();
    }
    if (action === 'reset-regex-defaults' && conf && typeof window[conf.resetFn] === 'function') {
        window[conf.resetFn]();
    }
    if (action === 'apply-regex-rules' && conf) {
        if(type === 'orders') { window.PARSER_RULES=window.getCurrentUIRules(); window.closeParserConfig(); }
        else { window.PARCEL_RULES=window.getCurrentParcelUIRules(); window.closeParcelConfig(); }
    }
    
    // Sandbox specific
    if (action === 'sort-sandbox-modal') {
        if(typeof window.sortSandboxModal === 'function') window.sortSandboxModal(appClick.getAttribute('data-sort-col'), parseInt(appClick.getAttribute('data-table-num')));
    }

    // Paper Profile specific
    if (action === 'save-paper-inline') {
        saveInlineEditPaper(parseInt(appClick.getAttribute('data-idx')));
    }
    if (action === 'edit-paper-profile') {
        editPaperProfile(parseInt(appClick.getAttribute('data-idx')));
    }
    if (action === 'delete-paper-profile') {
        deletePaperProfile(parseInt(appClick.getAttribute('data-idx')));
    }
});

document.addEventListener('keyup', function(e) {
    if (e.target.matches('[data-app-keyup="evaluate-regex-field"]')) {
        let fId = e.target.getAttribute('data-field-id');
        let modalWrapper = e.target.closest('[data-regex-type]');
        let type = modalWrapper ? modalWrapper.getAttribute('data-regex-type') : null;
        let conf = type ? window.EXTRACTOR_CONFIGS[type] : null;
        if (conf && typeof window[conf.evaluatorFn] === 'function') window[conf.evaluatorFn](fId);
    }
    if (e.target.matches('[data-app-keyup="evaluate-regex-all"]')) {
        let modalWrapper = e.target.closest('[data-regex-type]');
        let type = modalWrapper ? modalWrapper.getAttribute('data-regex-type') : null;
        let conf = type ? window.EXTRACTOR_CONFIGS[type] : null;
        if (conf && typeof window[conf.evaluatorAllFn] === 'function') window[conf.evaluatorAllFn]();
    }
});

document.addEventListener('input', function(e) {
    if (e.target.matches('[data-app-input="evaluate-regex-all"]')) {
        let modalWrapper = e.target.closest('[data-regex-type]');
        let type = modalWrapper ? modalWrapper.getAttribute('data-regex-type') : null;
        let conf = type ? window.EXTRACTOR_CONFIGS[type] : null;
        if (conf && typeof window[conf.evaluatorAllFn] === 'function') window[conf.evaluatorAllFn]();
    }
});

document.addEventListener('change', function(e) {
    if (e.target.matches('[data-app-change="regex-preset-dropdown"]')) {
        let modalWrapper = e.target.closest('[data-regex-type]');
        let type = modalWrapper ? modalWrapper.getAttribute('data-regex-type') : null;
        let conf = type ? window.EXTRACTOR_CONFIGS[type] : null;
        if (conf && typeof window[conf.onDropdownChangeFn] === 'function') window[conf.onDropdownChangeFn]();
    }
});

// --- SHOPIFY BILLING CSV IMPORTER ---
function billingTrace(msg, isErr=false) {
    let t = document.getElementById('billingProgressTerminal');
    if(t) {
        let line = document.createElement('div');
        line.style.color = isErr ? '#ef4444' : '#38bdf8';
        line.style.paddingBottom = '3px';
        line.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
        line.innerText = `> ${msg}`;
        t.appendChild(line);
        t.parentElement.scrollTop = t.parentElement.scrollHeight;
    }
}

// Ignores a second file-change event while a billing file is still being parsed (reset in `finally`).
// The live commit itself is locked separately by btnSandboxSync inside window.commitSandboxImport.
let billingUploadInFlight = false;
const BILLING_MAX_FILE_BYTES = 10 * 1024 * 1024; // a monthly Billing CSV is a few hundred KB
const BILLING_TRACE_LIST_MAX = 25;

/** Writes up to BILLING_TRACE_LIST_MAX report lines (text only: billingTrace uses innerText). */
function billingTraceList(items, toLine, isErr) {
    items.slice(0, BILLING_TRACE_LIST_MAX).forEach(item => billingTrace(`   ${toLine(item)}`, isErr));
    if (items.length > BILLING_TRACE_LIST_MAX) billingTrace(`   ...and ${items.length - BILLING_TRACE_LIST_MAX} more`, isErr);
}

/** Downloads the rollback CSV (id, order_id, old and new cost, old and new source) through a Blob URL, then revokes it. */
function downloadBillingRollbackCsv(updates) {
    const csv = window.buildBillingRollbackCsv(updates);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `billing-import-rollback-${stamp}.csv`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

window.change_handleShopifyBillingUpload = async function(e) {
    if(!e.target || e.target.files.length === 0) return;
    const input = e.target;
    if (billingUploadInFlight) {
        billingTrace("A billing file is still being processed. Wait for it to finish, then choose the file again.", true);
        input.value = '';
        return;
    }
    billingUploadInFlight = true;
    const finishUpload = () => { billingUploadInFlight = false; input.value = ''; };
    const file = input.files[0];
    const isTestMode = input.id === 'ceoBillingCsvUploadTest';

    let t = document.getElementById('billingProgressTerminal'); if(t) t.innerHTML = window.safeHTML("");
    billingTrace("INITIALIZING BILLING SYNC PROTOCOL...", false);
    if(isTestMode) billingTrace("🧪 DRY RUN SANDBOX ENGAGED: the ledger is READ to build the preview; nothing is written.", false);

    sysLog("Initializing Shopify Billing Importer...", false);
    setSysProgress(10, 'working');
    billingTrace(`Loaded Payload: ${file.name} (${Math.round(file.size/1024)} KB)`);
    if (file.size > BILLING_MAX_FILE_BYTES) {
        const msg = `File is ${Math.round(file.size / 1024)} KB, above the ${BILLING_MAX_FILE_BYTES / 1024 / 1024} MB limit for a Billing CSV. Nothing was imported.`;
        billingTrace(`ERROR: ${msg}`, true);
        alert(msg);
        setSysProgress(100, 'error');
        finishUpload();
        return;
    }

    const reader = new FileReader();
    reader.onload = async function(evt) {
        try {
            setSysProgress(30, 'working');
            const data = new Uint8Array(evt.target.result);
            const workbook = XLSX.read(data, {type: 'array'});
            if(workbook.SheetNames.length === 0) throw new Error("CSV file appears to be empty or corrupted.");

            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const roa = XLSX.utils.sheet_to_json(firstSheet);

            if(roa.length === 0) throw new Error("No data rows found in the provided CSV file.");

            billingTrace(`File parsed successfully. Target rows length: ${roa.length}`);

            // Fail closed on a renamed export: the error names the headers that were found.
            const headers = window.detectBillingCsvHeaders(roa);
            if (!headers.ok) throw new Error(headers.error);

            // Strict cents parsing + order-tag shape check (no parseFloat, no silent skips).
            const normalized = window.normalizeBillingCharges(roa, headers);
            billingTrace(`Label charges: ${normalized.charges.length} valid | ${normalized.rejected.length} rejected | ${normalized.skippedNoOrder.length} without an order tag | ${normalized.ignoredNonLabel} non-label rows ignored`);
            if (normalized.rejected.length > 0) {
                billingTrace(`⚠ ${normalized.rejected.length} label charge(s) rejected (review by hand; nothing is stored for them):`, true);
                billingTraceList(normalized.rejected, r => `Row ${r.rowNum} (${r.order}): ${r.reason}`, true);
            }

            if (normalized.charges.length === 0) {
                const msg = `No shipping charges with valid order tags (#1234) in this CSV. Rejected: ${normalized.rejected.length}. Without an order tag: ${normalized.skippedNoOrder.length}.`;
                alert(msg);
                billingTrace(`ERROR: ${msg}`, true);
                setSysProgress(100, 'success');
                return;
            }

            setSysProgress(50, 'working');
            billingTrace(`Found ${normalized.charges.length} shipping charges. Cross-referencing sales_ledger (read-only, chunked and paged)...`, false);

            // Fetch relevant ledger targets: chunked .in() + keyset paging on id (no URL-length or 1,000-row cap).
            const orderTagsList = normalized.charges.map(c => c.orderId);
            const { data: ledgerRows, error: ledgerError } = await window.fetchBillingLedgerRows(supabaseClient, orderTagsList);
            if(ledgerError || !ledgerRows) throw new Error("Failed to fetch target orders from the database: " + ((ledgerError && ledgerError.message) || 'unknown error'));

            // Distribute labels one per row (deterministic id order), pool extras into the first row,
            // zero the rest (see window.buildBillingImportPlan).
            const plan = window.buildBillingImportPlan(normalized, ledgerRows);
            const updatesToApply = plan.updates;

            if (plan.unmatchedInLedger.length > 0) {
                billingTrace(`⚠ ${plan.unmatchedInLedger.length} CSV order(s) are not in the ledger (nothing written for them):`, true);
                billingTraceList(plan.unmatchedInLedger, u => `${u.orderId}: $${(u.cents / 100).toFixed(2)} across ${u.labels} label(s)`, true);
            }

            // Orders whose postage was entered by hand or from a marketplace statement are skipped whole
            // (owner Q-B2-2). Clear their postage_source by SQL to re-open one for import.
            if (plan.protectedSkipped.length > 0) {
                billingTrace(`⚠ ${plan.protectedSkipped.length} order(s) skipped: their postage is protected (entered by hand or from a statement). Nothing written for them:`, true);
                billingTraceList(plan.protectedSkipped, p => `${p.orderId}: CSV $${(p.cents / 100).toFixed(2)} not applied (source: ${p.source})`, true);
            }

            if (updatesToApply.length === 0) {
                const msg = plan.protectedSkipped.length > 0 && plan.matchedOrders === 0
                    ? `Every matched order holds protected postage (entered by hand or from a statement). Nothing to write. Protected orders skipped: ${plan.protectedSkipped.length}.`
                    : "Extracted shipping costs did not match any historical orders in the current Ledger.";
                alert(msg);
                billingTrace(msg, true);
                setSysProgress(100, 'success');
                return;
            }

            billingTrace(`Plan: ${plan.matchedOrders} order(s) matched | ${updatesToApply.length} ledger row(s) to set (${plan.unchangedCount} already equal) | ${plan.sourceStampIds.length} row(s) will be marked as Billing CSV | ${plan.protectedSkipped.length} protected order(s) skipped | ${plan.rejected.length} rejected | ${plan.unmatchedInLedger.length} not in ledger | total label cost $${(plan.totalCents / 100).toFixed(2)}`);
            if (plan.notRequiredOverridden > 0) {
                billingTrace(`⚠ ${plan.notRequiredOverridden} "no label needed" marker(s) overridden: the CSV shows a label was bought for those orders.`, true);
            }

            setSysProgress(80, 'working');

            // Delegate back to Sandbox Visual Engine to enforce Zero-Bypass
            if (isTestMode) {
                billingTrace(`🧪 SANDBOX INTERCEPT: no database write will happen from this preview.`, true);
                billingTrace(`Payload matrix cleanly routed directly to Global Data Modal.`, false);
                setSysProgress(100, 'success');
                let testImportContext = {
                    resObj: { table: 'sales_ledger', conflict: 'id', count: updatesToApply.length, data: updatesToApply },
                    isTestMode: true
                };
                if (typeof window.openSandboxModal === 'function') {
                    window.openSandboxModal(updatesToApply, "SANDBOX_BILLING_IMPORTS", null, "sales_ledger (Primary)", null, testImportContext);
                }
                return;
            }

            billingTrace(`▶ Routing Production payload to Modal for final review...`, false);

            let liveImportContext = {
                termId: 'billingProgressTerminal',
                statId: 'statusOrders',
                inputNodeId: input.id,
                action: 'UPDATE',
                table: 'sales_ledger',
                count: updatesToApply.length,
                resObj: { table: 'sales_ledger', count: updatesToApply.length, data: updatesToApply },
                customCommitFn: async function() {
                    // Rollback file first: old cost and source per row, downloaded BEFORE the first write.
                    downloadBillingRollbackCsv(updatesToApply);
                    billingTrace(`💾 Rollback CSV downloaded (${updatesToApply.length} rows, old and new cost and source per row).`);
                    billingTrace(`▶ Execution Phase: Updating database securely...`, false);
                    let successCount = 0;
                    let writtenCents = 0;
                    for (let updateObj of updatesToApply) {
                        // The only client write of the postage source column: 'billing_csv' on rows that receive a cost,
                        // null on a zeroed tag/CSV sibling, otherwise the old value (window.buildBillingImportPlan).
                        const { error } = await supabaseClient
                            .from('sales_ledger')
                            .update({ actual_shipping_cost: updateObj.actual_shipping_cost, postage_source: updateObj.postage_source })
                            .eq('id', updateObj.id);

                        if (error) {
                            // Stop on the first failure. Re-running the same CSV is safe: the importer SETS values.
                            const stopMsg = `Stopped at Order ${updateObj.order_id}: ${error.message}. ${successCount} of ${updatesToApply.length} rows were written before the stop; re-import the same CSV to finish, or restore from the rollback CSV.`;
                            billingTrace(`❌ ${stopMsg}`, true);
                            throw new Error(stopMsg);
                        }
                        successCount++;
                        writtenCents += Math.round(updateObj.actual_shipping_cost * 100);
                    }
                    billingTrace(`✅ Successfully updated ${successCount} ledger rows with actual shipping costs.`);
                    billingTrace(`💰 Total shipping cost mapped to Ledger: $${(writtenCents / 100).toFixed(2)}`);
                    billingTrace("COMPLETED ALL PROCEDURES. Synchronized data to live database objects.");
                    setTimeout(() => showToast(`✅ Success! ${successCount} shipping costs structurally updated.`), 10);
                    if (typeof window.loadData === 'function') window.loadData(true); // refresh sales board dynamically
                }
            };

            if (typeof window.openSandboxModal === 'function') {
                window.openSandboxModal(
                    updatesToApply,
                    `PRODUCTION_BILLING_IMPORTS`,
                    null,
                    `sales_ledger (Primary)`,
                    null,
                    liveImportContext
                );
            } else {
                throw new Error("Sandbox engine not found. Aborting execution for safety.");
            }

            setSysProgress(100, 'success');

        } catch(err) {
            billingTrace(`CRITICAL FAULT: ${err.message}`, true);
            sysLog("CSV Parsing Error: " + err.message, true);
            alert(`Billing CSV import stopped: ${err.message}`);
            setSysProgress(100, 'error');
        } finally {
            finishUpload();
        }
    };
    reader.onerror = function(err) {
        billingTrace(`CRITICAL FAULT: FileReader failed`, true);
        sysLog("FileReader failed: " + err, true);
        setSysProgress(100, 'error');
        finishUpload();
    };
    reader.readAsArrayBuffer(file);
};

// ============================================================
// CENTRALIZED SOP LAYOUT TEMPLATE GENERATOR
// ============================================================

/**
 * Dynamically builds unified horizontal split-pane grid layout HTML for all
 * SOP Viewer and Editor configurations (Batchez, Layerz, Packerz) in both 
 * full-screen and inline modes.
 * 
 * @param {Object} options Configuration parameters for the template.
 * @param {boolean} [options.isEdit=true] Whether layout is in edit or read-only view state.
 * @param {string} [options.sopType='batches'] The product SOP type target ('batches' or 'packerz').
 * @param {string} [options.prodId='unknown'] Unique identifier for the associated product.
 * @param {string} [options.grpId='dashboard'] Sizing/context group identifier (set to dynamic card ID for inline modes).
 * @param {string} [options.requiredBoxSku=''] [View Mode only] Required box SKU/shipping harness to display.
 * @param {string} [options.qaChecksHtml=''] [View Mode only] Sanitized pre-rendered HTML list of mandatory QA parameters.
 * @param {string} [options.stepsHtml=''] [View Mode only] Sanitized pre-rendered HTML list of procedure/instruction steps.
 * @param {string} [options.viewerHtml=''] [View Mode only] Alternative fallback for pre-rendered instruction steps.
 * @param {string} [options.qaText=''] [Edit Mode only] Raw text value of the telemetry checklist textarea.
 * @param {string} [options.rowsHtml=''] [Edit Mode only] Dynamic list elements for procedure builder steps.
 * @returns {string} The fully composed high-fidelity HTML split-pane string.
 */
window.buildUnifiedSopLayoutHTML = function(options) {
    // Function-local (no shared global name): makes an item name safe inside a double-quoted HTML attribute; the browser decodes it on read.
    const sopAttrEscape = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const isEdit = options.isEdit !== false;
    const sopType = options.sopType || 'batches'; // 'batches' or 'packerz'
    const prodId = options.prodId || 'unknown';
    const prodIdAttr = sopAttrEscape(prodId);
    const grpId = options.grpId || 'dashboard';
    const isInline = grpId !== 'dashboard';
    
    // Sizing and Resizer Identifiers
    let leftPaneId, wrapperId, previewColId, resizerId, rightPaneId;
    if (isInline) {
        leftPaneId = 'sopViewerLeftPane';
        wrapperId = 'sopViewerSplitWrapper';
        previewColId = 'sopViewerPreviewCol';
        resizerId = 'sopViewerResizer';
        rightPaneId = 'sopViewerRightPane';
    } else {
        leftPaneId = 'productionSopLeftPane';
        wrapperId = 'productionSopSplitWrapper';
        previewColId = 'masterSopPreviewCol';
        resizerId = 'productionSopResizer';
        rightPaneId = 'productionSopRightPane';
    }

    if (!isEdit) {
        // VIEW ONLY STATE FOR ALL INLINE SOP WORKFLOWS (BATCHEZ, LAYERZ, PACKERZ)
        const requiredBoxSku = options.requiredBoxSku || '';
        const qaChecksHtml = options.qaChecksHtml || '';
        const stepsHtml = options.stepsHtml || options.viewerHtml || '';
        
        let requiredHarnessHtml = '';
        if (requiredBoxSku) {
            requiredHarnessHtml = `
                <div style="background:rgba(245,158,11,0.1); border:1px solid #F59E0B; border-radius:12px; padding:20px; margin-bottom:10px;">
                    <div style="font-size:11px; font-weight:900; color:#F59E0B; margin-bottom:5px; letter-spacing:1px;">REQUIRED SHIPPING HARNESS</div>
                    <div style="font-size:18px; font-weight:900; color:var(--text-heading); font-family:monospace;">📦 ${sopAttrEscape(requiredBoxSku)}</div>
                </div>
            `;
        }
        
        return `
            <div id="${leftPaneId}" style="flex:0 0 50%; display:flex; flex-direction:column; background:var(--bg-container); min-width:300px;">
                <div style="padding:25px; display:flex; flex-direction:column; flex-grow:1; overflow-y:auto;">
                    <div style="font-size:11px; font-weight:900; color:#F59E0B; margin-bottom:15px; letter-spacing:1px; display:flex; justify-content:space-between; align-items:center;">
                        <span>MANDATORY QUALITY ASSURANCE CHECKS</span>
                        ${sopType === 'packerz' ? '<button data-click="click_checkAllPackerzQA" class="btn-ghost-green" style="padding: 4px 8px; font-size: 11px; border-radius: 4px; border: 1px solid #10b981; color: #10b981; background: transparent; cursor: pointer;">☑️ Check All</button>' : ''}
                    </div>
                    <div id="sopViewerQAList" style="display:flex; flex-direction:column; gap:4px; margin-bottom:10px;">
                        ${qaChecksHtml}
                    </div>
                </div>
                <div style="padding:25px; border-top:2px solid var(--border-color); background:rgba(16,185,129,0.05);">
                    <button id="btnSopSignoff" class="btn-green" style="width:100%; padding:18px; font-size:15px; border-radius:10px; font-weight:900; letter-spacing:1px; cursor:not-allowed; opacity:0.5; transition:all 0.3s;" data-click="click_signoffPackerzQA">
                        COMPLETE QA CHECKS
                    </button>
                </div>
            </div>
            <div id="${resizerId}" class="h-resizer" data-mousedown="mousedown_initLiveSopResize_event"></div>
            <div id="${rightPaneId}" style="flex:1; display:flex; flex-direction:column; overflow-y:auto; padding:30px; background:var(--bg-body); gap:20px;">
                ${requiredHarnessHtml}
                <div id="sopViewerBody" style="display:flex; flex-direction:column; gap:20px;">
                    ${stepsHtml}
                </div>
            </div>
        `;
    }

    // EDIT STATE FOR ALL (BATCHEZ, LAYERZ, PACKERZ)
    const checklistHeader = sopType === 'packerz' ? '3. CHECKLIST' : 'CHECKLIST';
    const richTextHeader = sopType === 'packerz' ? '4. Packing Instructions (Rich Text)' : '4. Rich Text Instructions';
    
    const qaTextareaId = 'productionAdminQA';
    const qaPreviewId = 'productionAdminQAPreview';
    const rowsWrapperId = sopType === 'packerz' ? 'packerzSopEditorArea' : 'sopMasterEditorArea';
    const addRowClickAttr = sopType === 'packerz' ? 'data-click="click_addPackerzSOPRow"' : 'data-click="click_addDashboardSOPRow"';

    const cameraClickAction = 'click_openSOPSnapshotCamera_production';

    let printBtn = `<button class="sop-print-btn" data-click="click_printActiveSOP" style="background:rgba(16,185,129,0.1); border:1px solid #10b981; color:#10b981;">🖨️ Print</button>`;
    // No item chosen yet (prodId 'unknown'): the button is disabled with a hint and never opens the file picker.
    const uploadNeedsItem = String(prodId).toLowerCase() === 'unknown';
    const uploadBtnAttrs = uploadNeedsItem
        ? 'disabled aria-disabled="true" title="Select an item first" style="background:rgba(59,130,246,0.15); border:1px solid #3b82f6; color:#3b82f6; opacity:0.5; cursor:not-allowed;"'
        : 'title="Upload File to Supabase" style="background:rgba(59,130,246,0.15); border:1px solid #3b82f6; color:#3b82f6;"';
    let uploadBtn = `<button data-mousedown="mousedown_sopDirectUpload" data-prodid="${prodIdAttr}" data-soptype="${sopType}" data-target-textarea="${qaTextareaId}" ${uploadBtnAttrs}>☁️ Upload</button>`;
    let photoBtn = `<button data-click="${cameraClickAction}" style="background:rgba(245,158,11,0.15); border:1px solid #F59E0B; color:#F59E0B;">📸 Photo</button>`;
    let guideBtn = `<button data-click="click_openSOPTokenGuide" style="background:rgba(245,158,11,0.1); border:1px solid #F59E0B; color:#F59E0B;">❓ Guide</button>`;
    let previewBtn = `<button data-click="click_toggleDashboardPreview" style="background:rgba(59,130,246,0.1); border:1px solid #3b82f6; color:#3b82f6;">👁️ Preview</button>`;
    // Opens the SOP Media Library in browse-and-manage mode; needs no item, so it is never disabled.
    const libraryBtn = `<button data-click="click_openSOPMediaLibrary" title="Open the SOP Media Library" style="background:rgba(14,165,233,0.15); border:1px solid #0ea5e9; color:#0ea5e9; min-height:48px;">📎 Library</button>`;

    // Stored checklist text goes inside <textarea>: escape & < > so a line holding a closing textarea tag stays text.
    const qaTextValue = String(options.qaText || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rowsHtml = options.rowsHtml || '';
    
    const mainInputHandler = 'data-input="input_renderDashboardTelemetryPreview"';

    const rightPaneInner = `<div style="background:var(--bg-container); border-radius:12px; padding:20px; border:1px solid var(--border-color); display:flex; flex-direction:column; flex-grow:1; overflow-y:auto;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                      <h3 style="margin:0; color:var(--text-heading); font-size:16px;">${richTextHeader}</h3>
                  </div>
                  <div id="${rowsWrapperId}" style="display:flex; flex-direction:column; gap:15px; overflow-y:auto; flex-grow:1;">${rowsHtml}</div>
                  <button class="btn-green" style="margin-top:20px; padding:15px; font-size:14px; font-weight:bold; letter-spacing:1px; outline:1px dashed #10b981; outline-offset:-4px; width: 100% !important;" ${addRowClickAttr} data-prodid="${prodIdAttr}" data-soptype="${sopType}">+ ADD PROCEDURE STEP</button>
               </div>`;

    const mousedownHandler = 'mousedown_initProductionSopResize_event';

    return `
        <div id="${leftPaneId}" style="flex:0 0 65%; min-width:30px; display:flex; flex-direction:row; gap:15px; padding:0 20px 0 0; background:transparent; border-right:1px solid transparent; overflow:hidden;">
            <!-- Column 1: Config & Input -->
            <div style="flex:1; background:var(--bg-panel); border-radius:12px; padding:20px; border:1px solid var(--border-color); display:flex; flex-direction:column; min-width:320px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px; flex-wrap:wrap; gap:10px;">
                    <h3 style="margin:0; color:var(--text-heading); font-size:16px;">${checklistHeader}</h3>
                    <div class="sop-editor-checklist-btn-bar">
                        ${printBtn}
                        ${uploadBtn}
                        ${photoBtn}
                        ${guideBtn}
                        ${libraryBtn}
                        ${previewBtn}
                    </div>
                </div>
                <div style="font-size:11px; color:var(--text-muted); line-height:1.8; margin-bottom:10px; background:var(--bg-bar); padding:8px 12px; border-radius:6px;">
                    <b style="color:#10b981; font-family:monospace;"># </b>Header &nbsp;·&nbsp;
                    <b style="color:var(--text-muted); font-family:monospace;">&gt; </b>Subtext &nbsp;·&nbsp;
                    <b style="color:#F59E0B; font-family:monospace;">[INPUT]</b> Field &nbsp;·&nbsp;
                    <b style="color:#0ea5e9; font-family:monospace;">[SCAN:itemKey]</b> Bin Scan &nbsp;·&nbsp;
                    <b style="color:#a78bfa; font-family:monospace;">[IMG:url]</b> Image &nbsp;·&nbsp;
                    <b style="color:#f472b6; font-family:monospace;">[BARCODE:val]</b> Barcode &nbsp;·&nbsp;
                    <b style="color:#fb923c; font-family:monospace;">[QR:val]</b> QR Code &nbsp;·&nbsp;
                    <b style="color:#10b981; font-family:monospace;">[CAMERA]</b> Take Photo
                    &nbsp;— <span style="color:#ef4444; cursor:pointer; font-weight:900;" data-click="click_openSOPTokenGuide">❓ Full Guide</span>
                </div>
                <textarea id="${qaTextareaId}" ${mainInputHandler} placeholder="# Checklist Step" style="flex-grow:1; width:100%; padding:15px; border-radius:8px; border:1px solid var(--border-input); background:var(--bg-input); color:var(--text-main); resize:none; font-size:12px; font-family:monospace; line-height:1.5; outline:none; min-height:150px; white-space:nowrap;">${qaTextValue}</textarea>
            </div>
            
            <!-- Column 2: Live Preview Render -->
            <div id="${previewColId}" style="flex:1; background:var(--bg-container); border-radius:12px; padding:20px; border:1px solid var(--border-color); display:flex; flex-direction:column; min-width:0;">
                <div style="font-size:11px; font-weight:900; color:#F59E0B; margin-bottom:15px; letter-spacing:1px; text-transform:uppercase;">CHECKLIST PREVIEW</div>
                <div id="${qaPreviewId}" style="flex-grow:1; display:flex; flex-direction:column; gap:4px; overflow-y:auto; padding-right:10px;">
                    <div style="text-align:center; padding:40px; color:var(--text-muted); font-size:13px; font-style:italic;">Type in the telemetry editor to preview elements.</div>
                </div>
            </div>
        </div>
        
        <div id="${resizerId}" class="h-resizer" data-mousedown="${mousedownHandler}"></div>
        
        <div id="${rightPaneId}" style="flex:1; padding-left:12px; display:flex; flex-direction:column; overflow-y:auto; background:transparent; border-left:1px solid transparent;">
            ${rightPaneInner}
        </div>
    `;
};

// ============================================================
// UNIVERSAL SOP RESIZER ENGINE
// ============================================================

window.unifiedSopResizing = false;
window.unifiedSopLeftPaneId = null;
window.unifiedSopWrapperId = null;
window.unifiedSopPreviewColId = null;
window.unifiedSopIsInline = false;

/**
 * Initializes the universal horizontal split-pane grid resizing parameters and event listeners.
 * @function initUnifiedSopResizer
 * @param {MouseEvent} e - The mouse event initiating the resize action.
 * @param {string} leftPaneId - DOM ID of the left pane column component.
 * @param {string} wrapperId - DOM ID of the outer split-pane wrapper container.
 * @param {string} previewColId - DOM ID of the checklist preview column container.
 * @param {boolean} isInline - Whether the editor is being resized in inline mode.
 */
window.initUnifiedSopResizer = function(e, leftPaneId, wrapperId, previewColId, isInline) {
    if(e) e.preventDefault();
    window.unifiedSopResizing = true;
    window.unifiedSopLeftPaneId = leftPaneId;
    window.unifiedSopWrapperId = wrapperId;
    window.unifiedSopPreviewColId = previewColId;
    window.unifiedSopIsInline = isInline;
    
    document.body.style.cursor = 'col-resize';
    document.addEventListener('mousemove', window.doUnifiedSopResize);
    document.addEventListener('mouseup', window.stopUnifiedSopResize);
};

window.doUnifiedSopResize = function(e) {
    if(!window.unifiedSopResizing) return;
    const wrapper = document.getElementById(window.unifiedSopWrapperId);
    const leftPane = document.getElementById(window.unifiedSopLeftPaneId);
    if(!wrapper || !leftPane) return;

    const rect = wrapper.getBoundingClientRect();
    let newWidth = e.clientX - rect.left - 20;
    let minWidth = 300;

    let maxBound;
    if (window.unifiedSopIsInline) {
        maxBound = rect.width - 350;
    } else {
        const previewCol = window.unifiedSopPreviewColId ? document.getElementById(window.unifiedSopPreviewColId) : null;
        let isPreviewOpen = previewCol && previewCol.style.display !== 'none';
        maxBound = isPreviewOpen ? (rect.width * 0.70) : (rect.width * 0.35);
    }

    if(newWidth < minWidth) newWidth = minWidth;
    if(newWidth > maxBound) newWidth = maxBound;

    leftPane.style.flex = `0 0 ${newWidth}px`;
    leftPane.style.width = newWidth + 'px';
};

window.stopUnifiedSopResize = function() {
    if(window.unifiedSopResizing) {
        window.unifiedSopResizing = false;
        document.body.style.cursor = 'default';
        document.removeEventListener('mousemove', window.doUnifiedSopResize);
        document.removeEventListener('mouseup', window.stopUnifiedSopResize);
    }
};


// --- 14. LOCAL ENGINE & SANDBOX AUTOMATION ---
window.pingLocalEngine = async function() {
    let indicator = document.getElementById('engineStatusIndicator');
    let term = document.getElementById('engineTerminal');
    if(!indicator || !term) return;
    
    try {
        let res = await fetch('http://127.0.0.1:4000/ping');
        if (res.ok) {
            indicator.innerHTML = '> LOCAL_ENGINE: CONNECTED';
            indicator.style.color = '#a3e635';
            term.innerHTML += '<div>[' + new Date().toLocaleTimeString() + '] 🟢 Engine Ping Successful. Ready.</div>';
            
            let btnConnect = document.getElementById('btnEngineConnect');
            if(btnConnect) {
                btnConnect.classList.remove('btn-amber');
                btnConnect.classList.add('btn-green-neon');
                btnConnect.innerHTML = '<i class="fa-solid fa-plug-circle-check"></i> ENGINE CONNECTED';
            }
            
            let btnChaos = document.getElementById('btnChaosMonkey');
            if(btnChaos) btnChaos.disabled = false;

            // Refill the SQL backup list now that the engine answers.
            if (typeof window.fetchSqlBackups === 'function') window.fetchSqlBackups();
        }
    } catch (e) {
        indicator.innerHTML = '> LOCAL_ENGINE: DISCONNECTED';
        indicator.style.color = '#ef4444';
        term.innerHTML += '<div style="color:#ef4444">[' + new Date().toLocaleTimeString() + '] ❌ Fetch Error: </div>';
    }
    term.scrollTop = term.scrollHeight;
};

window.executeSandboxBackupStart = async function() {
    let term = document.getElementById('engineTerminal');
    if(!term) return;
    
    term.innerHTML += '<div>[' + new Date().toLocaleTimeString() + '] ⏳ Requesting Sandbox Backup & Start...</div>';
    term.scrollTop = term.scrollHeight;
    try {
        let res = await fetch('http://127.0.0.1:4000/api/sandbox/backup-and-start', { method: 'POST' });
        
        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let done = false;
        
        while (!done) {
            const { value, done: doneReading } = await reader.read();
            done = doneReading;
            if (value) {
                let text = decoder.decode(value, { stream: true });
                text.split('\n').forEach(line => {
                    if (line.trim()) {
                        let color = '#a3e635';
                        if (line.includes('ERROR:')) color = '#ef4444';
                        term.innerHTML += `<div style="color:${color}">${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`;
                    }
                });
                term.scrollTop = term.scrollHeight;
            }
        }
    } catch(e) {
        term.innerHTML += '<div style="color:#ef4444">[' + new Date().toLocaleTimeString() + '] ❌ Failed to contact engine. Check connection.</div>';
    }
    term.scrollTop = term.scrollHeight;
};

window.toggleSandboxMode = function() {
    let current = localStorage.getItem('neogleamz_sandbox_mode');
    if (current === 'true') {
        localStorage.setItem('neogleamz_sandbox_mode', 'false');
    } else {
        localStorage.setItem('neogleamz_sandbox_mode', 'true');
    }
    window.location.reload();
};

// Auto-run on load to set button text and auto-connect to engine if active
document.addEventListener('DOMContentLoaded', () => {
    if (localStorage.getItem('neogleamz_sandbox_mode') === 'true') {
        let btn = document.getElementById('btnToggleSandboxMode');
        if(btn) {
            btn.innerHTML = '✅ EXIT SANDBOX MODE';
            btn.style.background = '#22c55e'; // turn green to exit
        }
        // Auto-ping engine since we are in sandbox mode!
        setTimeout(() => { if(window.pingLocalEngine) window.pingLocalEngine(); }, 1000);
    }
});

window.runChaosMonkey = function() {
    let term = document.getElementById('engineTerminal');
    if(!term) return;
    
    if (localStorage.getItem('neogleamz_sandbox_mode') !== 'true') {
        term.innerHTML += '<div style="color:#ef4444">[' + new Date().toLocaleTimeString() + '] ❌ QA Chaos Monkey CANNOT run in Production! Enable Sandbox Mode first!</div>';
        return;
    }
    
    term.innerHTML += '<div style="color:#f59e0b">[' + new Date().toLocaleTimeString() + '] 🐒 Chaos Monkey unleashed. Simulating UI interactions...</div>';
    term.scrollTop = term.scrollHeight;
    
    let clickables = Array.from(document.querySelectorAll('[data-click]'))
        .filter(el => {
            let act = el.getAttribute('data-click').toLowerCase();
            return !act.includes('delete') && !act.includes('export') && !act.includes('restore') && !act.includes('sync');
        });
        
    clickables = clickables.sort(() => 0.5 - Math.random()).slice(0, 20);
    
    let i = 0;
    let interval = setInterval(() => {
        if (i >= clickables.length) {
            clearInterval(interval);
            term.innerHTML += '<div style="color:#a3e635">[' + new Date().toLocaleTimeString() + '] 🟢 Chaos testing cycle complete. Check DB logs for UUID crashes.</div>';
            term.scrollTop = term.scrollHeight;
            return;
        }
        let el = clickables[i];
        let action = el.getAttribute('data-click');
        
        term.innerHTML += '<div style="color:#64748b">  ... Clicking target: ' + action + '</div>';
        term.scrollTop = term.scrollHeight;
        
        try {
            el.click();
        } catch(e) {
            term.innerHTML += '<div style="color:#ef4444">  ❌ Error on ' + action + ': ' + e.message + '</div>';
        }
        i++;
    }, 500);
};

// --- CHANNEL FEES PANEL (BEGIN) ---
// NEXUZ -> SALEZ card: shows the dated per-channel processing-fee rates and appends new ones.
// Append-only: rows are only read and inserted here. All text on screen is built with textContent.
(function () {
    const CH_LABEL = Object.freeze({ web: 'Web', ebay: 'eBay', etsy: 'Etsy', tiktok: 'TikTok', manual: 'Manual' });
    const MSG = Object.freeze({
        channel: 'Choose a channel.',
        pct: 'Percent fee: enter 0 to 100 with up to 3 decimals, for example 2.9.',
        flat: 'Flat fee: enter dollars with up to 2 decimals, for example 0.30.',
        date: 'Effective from: enter a real date from 2000-01-01 up to one year ahead.',
        note: 'Note: keep it to 120 characters or fewer.',
        duplicate: 'A rate for that channel and date already exists. Pick a different date.',
        admin: 'Only admin accounts can change rates.',
        generic: 'Could not save the rate. Try again.'
    });
    const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
    let retryBusy = false;

    const byId = (id) => document.getElementById(id);
    const pad2 = (n) => String(n).padStart(2, '0');
    const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    const toNum = (v) => {
        if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
        if (typeof v === 'string' && v.trim() !== '') return Number(v);
        return NaN;
    };
    // Show or hide with the inline display value only (no hidden attribute: an inline display would override it).
    const setShown = (el, on, shownDisplay) => { if (el) el.style.display = on ? shownDisplay : 'none'; };

    /**
     * Checks the five form values. Pure: no DOM, no network.
     * @param {{channel:string, pct:string, flat:string, date:string, note:string}} raw - Typed form values.
     * @returns {{ok:true, row:{channel:string, pct_rate:number, flat_fee:number, effective_from:string, note:(string|null)}}|{ok:false, errors:string[]}}
     */
    window.validateChannelFeeInput = function (raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const channel = typeof src.channel === 'string' ? src.channel : '';
        const pct = typeof src.pct === 'string' ? src.pct : '';
        const flat = typeof src.flat === 'string' ? src.flat : '';
        const date = typeof src.date === 'string' ? src.date : '';
        const note = typeof src.note === 'string' ? src.note.trim() : '';
        const errors = [];

        if (!Object.prototype.hasOwnProperty.call(CH_LABEL, channel)) errors.push(MSG.channel);

        // Percent is typed as a percent and stored as a fraction. Integer math keeps 2.9 -> 0.029 exact.
        let pctRate = null;
        if (pct === '100') {
            pctRate = 1;
        } else if (/^\d{1,2}(\.\d{1,3})?$/.test(pct)) {
            const parts = pct.split('.');
            const thousandths = Number(parts[0]) * 1000 + Number(((parts[1] || '') + '000').slice(0, 3));
            pctRate = Number((thousandths / 100000).toFixed(5));
        } else {
            errors.push(MSG.pct);
        }

        let flatFee = null;
        if (/^\d{1,6}(\.\d{1,2})?$/.test(flat)) flatFee = Number(flat);
        else errors.push(MSG.flat);

        let dateOk = false;
        const m = DATE_RE.exec(date);
        if (m) {
            const asDate = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
            const latest = new Date();
            latest.setDate(latest.getDate() + 366);
            dateOk = ymd(asDate) === date && date >= '2000-01-01' && date <= ymd(latest);
        }
        if (!dateOk) errors.push(MSG.date);

        if (note.length > 120) errors.push(MSG.note);

        if (errors.length > 0) return { ok: false, errors: errors };
        return { ok: true, row: { channel: channel, pct_rate: pctRate, flat_fee: flatFee, effective_from: date, note: note === '' ? null : note } };
    };

    /** Repaints the card from window.channelFeeRatesStatus / window.channelFeeRatesDB. Never rebuilds the form fields. */
    window.renderChannelFeePanel = function () {
        const status = byId('chFeeStatus');
        const list = byId('chFeeList');
        if (!status || !list) return;
        const st = window.channelFeeRatesStatus;
        const rows = Array.isArray(window.channelFeeRatesDB) ? window.channelFeeRatesDB : [];
        const isError = st === 'error';
        const isLoading = !isError && st !== 'ok' && st !== 'empty';
        setShown(byId('chFeeBanner'), isError, 'flex');
        setShown(byId('chFeeForm'), !isError && !isLoading, 'flex');
        list.replaceChildren();

        if (isLoading) { status.textContent = 'Loading rates...'; return; }
        if (isError) { status.textContent = ''; return; }
        if (st === 'empty' || rows.length === 0) { status.textContent = 'No custom rates, built-in defaults apply'; return; }
        status.textContent = '';

        // Pass 1: decide which rows are readable and which one is current per channel (latest date on or before today).
        const today = ymd(new Date());
        const entries = [];
        const currentByChannel = new Map();
        rows.forEach((r) => {
            let entry = null;
            if (r && typeof r === 'object') {
                const pct = toNum(r.pct_rate);
                const flat = toNum(r.flat_fee);
                const readable = Object.prototype.hasOwnProperty.call(CH_LABEL, r.channel)
                    && Number.isFinite(pct) && Number.isFinite(flat)
                    && typeof r.effective_from === 'string' && DATE_RE.test(r.effective_from);
                if (readable) {
                    entry = { row: r, pct: pct, flat: flat };
                    const best = currentByChannel.get(r.channel);
                    if (r.effective_from <= today && (!best || r.effective_from > best.row.effective_from)) currentByChannel.set(r.channel, entry);
                }
            }
            entries.push(entry);
        });

        // Pass 2: one list line per row, text only.
        entries.forEach((entry) => {
            const li = document.createElement('li');
            li.style.padding = '8px 10px';
            li.style.borderBottom = '1px solid var(--border-color)';
            li.style.fontSize = '12px';
            if (!entry) {
                li.setAttribute('data-ch-fee-row', 'unreadable');
                li.style.color = 'var(--text-muted)';
                li.textContent = 'Unreadable rate row';
                list.appendChild(li);
                return;
            }
            li.setAttribute('data-ch-fee-row', 'rate');
            const isCurrent = currentByChannel.get(entry.row.channel) === entry;
            const parts = [
                CH_LABEL[entry.row.channel],
                String(Number((entry.pct * 100).toFixed(3))) + '%',
                '$' + entry.flat.toFixed(2),
                entry.row.effective_from
            ];
            if (entry.row.note) parts.push(String(entry.row.note));
            if (isCurrent) {
                li.setAttribute('data-ch-fee-current', 'true');
                li.style.fontWeight = '700';
                parts.push('Current');
            }
            li.textContent = parts.join(' · ');
            list.appendChild(li);
        });
    };

    // Soft-fail read of the whole rate table. Never throws; the caller applies the result.
    const loadRates = async () => {
        try {
            return await supabaseClient.from('channel_fee_rates').select('*').order('effective_from', { ascending: false });
        } catch (_e) {
            return { data: null, error: { code: 'load' } };
        }
    };

    /** SAVE RATE: validate, insert one row, reload the table, repaint every affected view. Rejects with a fixed text on failure. */
    window.click_chFeeAddRate = async function () {
        if (!byId('chFeeCard')) return;
        const res = window.validateChannelFeeInput({
            channel: byId('chFeeChannel').value,
            pct: byId('chFeePct').value,
            flat: byId('chFeeFlat').value,
            date: byId('chFeeDate').value,
            note: byId('chFeeNote').value
        });
        if (!res.ok) {
            byId('chFeeStatus').textContent = res.errors.join(' ');
            return;
        }
        await window.executeWithButtonAction('chFeeAddRateBtn', 'SAVING...', '✅ SAVED', async () => {
            let out;
            try {
                out = await supabaseClient.from('channel_fee_rates').insert([res.row]);
            } catch (cause) {
                throw new Error(MSG.generic, { cause: cause });
            }
            if (out && out.error) {
                const code = out.error.code;
                throw new Error(code === '23505' ? MSG.duplicate : (code === '42501' ? MSG.admin : MSG.generic));
            }
            window.applyChannelFeeRatesResult(await loadRates());
            ['chFeePct', 'chFeeFlat', 'chFeeDate', 'chFeeNote'].forEach((id) => { const f = byId(id); if (f) f.value = ''; });
            window.renderChannelFeePanel();
            if (typeof window.renderSalesTable === 'function') window.renderSalesTable();
            if (typeof window.renderAnalyticsDashboard === 'function') window.renderAnalyticsDashboard();
        });
    };

    /** RETRY: shows Loading at once, reloads the rate table (read only), then repaints. */
    window.click_chFeeRetry = async function () {
        if (retryBusy) return;
        retryBusy = true;
        try {
            window.channelFeeRatesStatus = 'loading';
            window.renderChannelFeePanel();
            window.applyChannelFeeRatesResult(await loadRates());
            window.renderChannelFeePanel();
        } finally {
            retryBusy = false;
        }
    };

    // Ledger repaints (and rate-table reloads) announce themselves with this event.
    window.addEventListener('neogleamz:processed-sales', () => { window.renderChannelFeePanel(); });

    if (byId('chFeeCard')) window.renderChannelFeePanel();
})();
// --- CHANNEL FEES PANEL (END) ---
