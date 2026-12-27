/**
 * @jest-environment jsdom
 *
 * fix/hub-bug-fixes Batch 2 (items E, F, phone-side sender check, cycle-count history list, owner
 * question 6) - the cycle-count link between STOCKPILEZ (assets/js/inventory-module.js) and the
 * phone scanner page (tools/remote-scanner.html).
 * Plan: docs/plans/fix-hub-bug-fixes-pass2.md.
 *
 * - Phone planning sliders send MOBILE_PLANNING_UPDATE on the page's own channel (the one that adds
 *   the device code), only while the PC has linked the phone, with numbers, coalesced to one send
 *   per 150 ms. The PC converts to a number, keeps each slider inside its range, ignores anything
 *   else, recalculates and sends the new planning display back (PC_PLANNING_UPDATE), which updates
 *   the phone's velocity, reorder number and alert badge without moving the phone's own sliders.
 * - Close Portal tries to close the tab, then shows a plain "You can close this tab now" panel.
 * - The phone's valuation preview uses the per-unit cost the PC sends with each stock update, tied
 *   to the item it belongs to.
 * - The phone accepts PC messages only after the link is made and only when they carry this
 *   device's code; the PC adds the code to every message it sends to the phone.
 * - The cycle-count history list shows stored text as text and has no inline hover handlers.
 */
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

const ROOT = path.join(__dirname, '..');
const INVENTORY_SRC = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'inventory-module.js'), 'utf8');
const SCANNER_SRC = fs.readFileSync(path.join(ROOT, 'tools', 'remote-scanner.html'), 'utf8');

const NONCE_1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const NONCE_2 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const PAGE_ID = '0123456789abcdef0123456789abcdef';
const USER_ID = '11111111-2222-3333-4444-555555555555';

// ------------------------------------------------------------------ PC side: fake Realtime client

const channels = [];
function makeChannel(name, opts) {
    const handlers = {};
    const ch = {
        name,
        opts,
        handlers,
        removed: false,
        on: jest.fn((type, filter, cb) => {
            handlers[filter.event] = cb;
            return ch;
        }),
        send: jest.fn(() => Promise.resolve('ok')),
        subscribe: jest.fn((cb) => { if (typeof cb === 'function') cb('SUBSCRIBED'); return ch; }),
        emit(event, payload) {
            const h = handlers[event];
            if (!h) return undefined;
            return h({ event, payload, type: 'broadcast' });
        },
        sentEvents() { return ch.send.mock.calls.map((c) => c[0]); }
    };
    channels.push(ch);
    return ch;
}

async function flush() {
    for (let i = 0; i < 40; i++) await Promise.resolve();
}

function currentChannel() {
    return channels[channels.length - 1];
}

let historyRows = [];

beforeAll(() => {
    document.body.innerHTML = [
        '<div id="stockzAuditModal" style="display:none"></div>',
        '<span id="stockzAuditScannerStatusIndicator"></span>',
        '<div id="stockzAuditMobileQRContainer"><img id="stockzAuditMobileQRCodeImg"></div>',
        '<div id="stockzAuditMobilePreviewContainer" style="display:none"><img id="stockzAuditMobilePreviewScreen"></div>',
        '<div id="stockzAuditPhoneOnlyPlaceholder"></div>',
        '<span id="stockzAuditMobileSyncStatus"></span>',
        '<div id="stockzAuditMobileSessionDetails"></div>',
        '<input id="pcLocalIPInput_audit" value="">',
        '<select id="stockzAuditItemSelect"><option value="">--</option><option value="RAW-1">One</option></select>',
        // Planning panel, attributes copied from index.html
        '<span id="stockzAuditMinValPreview">0.00</span>',
        '<input type="range" min="0" max="250" step="1" id="stockzAuditMinSlider">',
        '<span id="stockzAuditLeadValPreview">0 days</span>',
        '<input type="range" min="1" max="60" step="1" id="stockzAuditLeadSlider">',
        '<div id="stockzAuditVelocityPreview">0.00 / day</div>',
        '<div id="stockzAuditROPValPreview">0.00 units</div>',
        '<div id="stockzAuditAlertStatusBadge" style="background:#10b981; color:white;">✅ Stock Healthy</div>',
        '<span id="stockzAuditROPFormulaPreview"></span>',
        '<div id="stockzAuditHistoryContent"></div>'
    ].join('');

    let mockStorage = {};
    window.localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(mockStorage, k) ? mockStorage[k] : null),
        setItem: (k, v) => { mockStorage[k] = String(v); },
        removeItem: (k) => { delete mockStorage[k]; },
        clear: () => { mockStorage = {}; }
    };
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') {
        Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    }

    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;

    window.currentUser = { id: USER_ID, email: 'owner@example.com' };
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.QRCode = { toDataURL: jest.fn(() => Promise.resolve('data:image/png;base64,QUJD')) };
    const historyQuery = {
        select: jest.fn(() => historyQuery),
        eq: jest.fn(() => historyQuery),
        order: jest.fn(() => historyQuery),
        limit: jest.fn(() => Promise.resolve({ data: historyRows, error: null })),
        // link registration and removal (fix/hub-followups Batch 2): always accepted here
        insert: jest.fn(() => Promise.resolve({ error: null })),
        delete: jest.fn(() => ({
            lt: jest.fn(() => Promise.resolve({ error: null })),
            eq: jest.fn(() => Promise.resolve({ error: null }))
        }))
    };
    window.supabaseClient = {
        channel: jest.fn((name, opts) => { rewriteLikeLibrary(opts); return makeChannel(name, opts); }),
        removeChannel: jest.fn((ch) => { ch.removed = true; return Promise.resolve('ok'); }),
        from: jest.fn(() => historyQuery)
    };

    require('../assets/js/pairing-engine.js');
    require('../assets/js/neogleamz-engine.js');
    require('../assets/js/inventory-module.js');
});

afterAll(() => {
    delete window.DOMPurify;
    delete global.DOMPurify;
});

beforeEach(async () => {
    jest.useRealTimers();
    if (typeof window.stopCcPairing === 'function') window.stopCcPairing();
    await flush();
    channels.length = 0;
    window.supabaseClient.channel.mockClear();
    window.supabaseClient.removeChannel.mockClear();
    window.localStorage.clear();
    document.getElementById('stockzAuditModal').style.display = 'flex';
    window.onScanSuccess = jest.fn();
    window.selectStockzAuditItem = jest.fn();
    window.updateCcMngrStock = jest.fn();
    window.submitStockzAudit = jest.fn(() => Promise.resolve());
    window.alert = jest.fn();
});

afterEach(() => {
    jest.useRealTimers();
});

/** Starts a pairing on the PC and links NONCE_1; returns the PC channel with its send log cleared. */
async function linkPhoneOnPc() {
    await window.startCcPairing();
    const ch = currentChannel();
    ch.emit('MOBILE_CONNECT', { deviceNonce: NONCE_1 });
    return ch;
}

// ------------------------------------------------------------------ phone page loader

/**
 * Runs the page's inline script (wrapped in a function so each load is isolated) against the page's
 * own markup and a fake Realtime client, inside this test window. Adapted from
 * tests/pairing-cyclecount-wiring.test.js; it also removes the previous load's document listeners so
 * one click reaches only the page loaded last.
 */
const pageDocListeners = [];
function loadScannerPage(hash, storedNonce, pageJoinStatus) {
    while (pageDocListeners.length) {
        const [type, fn, opts] = pageDocListeners.pop();
        document.removeEventListener(type, fn, opts);
    }
    let host = document.getElementById('scannerPageHost');
    if (!host) {
        host = document.createElement('div');
        host.id = 'scannerPageHost';
        document.body.appendChild(host);
    }
    const bodyStart = SCANNER_SRC.indexOf('>', SCANNER_SRC.indexOf('<body')) + 1;
    const inlineStart = SCANNER_SRC.lastIndexOf('<script>');
    host.innerHTML = SCANNER_SRC.slice(bodyStart, inlineStart);
    window.location.hash = hash;
    window.sessionStorage.clear();
    if (storedNonce) window.sessionStorage.setItem('sk8lytz_cc_scanner_device_nonce', storedNonce);
    navigator.vibrate = () => true;

    const pageChannels = [];
    const client = {
        channel: jest.fn((name, opts) => {
            rewriteLikeLibrary(opts);
            const handlers = {};
            const rawSend = jest.fn(() => Promise.resolve('ok'));
            const ch = {
                name,
                opts,
                handlers,
                rawSend,
                send: rawSend,
                on(type, filter, cb) { handlers[filter.event] = cb; return ch; },
                subscribe(cb) { ch.statusCb = cb; cb(pageJoinStatus || 'SUBSCRIBED'); return ch; },
                emit(event, payload) { if (handlers[event]) handlers[event]({ event, payload }); },
                sentOf(event) { return rawSend.mock.calls.map((c) => c[0]).filter((m) => m && m.event === event); }
            };
            pageChannels.push(ch);
            return ch;
        }),
        removeChannel: jest.fn(),
        auth: { setSession: jest.fn() }
    };

    const saved = {
        supabase: window.supabase,
        safeHTML: window.safeHTML,
        setInterval: window.setInterval,
        clearInterval: window.clearInterval,
        addEventListener: window.addEventListener
    };
    const intervals = [];
    const ready = [];
    window.supabase = { createClient: jest.fn(() => client) };
    window.Html5Qrcode = function () { return { start: jest.fn(() => Promise.resolve()), stop: jest.fn(), clear: jest.fn() }; };
    window.setInterval = (fn) => { intervals.push(fn); return intervals.length; };
    window.clearInterval = () => {};
    window.addEventListener = (type, fn, opts) => {
        if (type === 'DOMContentLoaded') ready.push(fn);
        else saved.addEventListener.call(window, type, fn, opts);
    };
    const protoAdd = window.Document.prototype.addEventListener;
    document.addEventListener = function (type, fn, opts) {
        pageDocListeners.push([type, fn, opts]);
        return protoAdd.call(document, type, fn, opts);
    };
    try {
        const inline = SCANNER_SRC.slice(inlineStart + '<script>'.length, SCANNER_SRC.indexOf('</script>', inlineStart));
        new Function(inline)();
        ready.forEach((fn) => fn());
    } finally {
        delete document.addEventListener;
        window.addEventListener = saved.addEventListener;
        window.setInterval = saved.setInterval;
        window.clearInterval = saved.clearInterval;
        window.safeHTML = saved.safeHTML;
        window.supabase = saved.supabase;
    }
    return { client, ch: pageChannels[0], pageChannels };
}

const $ = (id) => document.getElementById(id);

function fire(el, type) {
    el.dispatchEvent(new window.Event(type, { bubbles: true }));
}

function setSliders(min, lead) {
    $('mobileMinSlider').value = String(min);
    $('mobileLeadSlider').value = String(lead);
    fire($('mobileMinSlider'), 'input');
}

function giveDirectory(ch, values) {
    ch.emit('ITEM_DIRECTORY', { deviceNonce: NONCE_1, items: values.map((v) => ({ value: v, text: v })) });
}

function chooseItem(value) {
    const select = $('ccMobileItemSelect');
    select.value = value;
    fire(select, 'change');
}

function typeDelta(v) {
    $('ccMobileDeltaInput').value = String(v);
    fire($('ccMobileDeltaInput'), 'input');
}

function typeCount(v) {
    $('ccMobileCountInput').value = String(v);
    fire($('ccMobileCountInput'), 'input');
}

// ================================================================== E. planning sliders (phone)

describe('E. phone planning sliders send on the page channel', () => {
    test('after the link, a slider move sends MOBILE_PLANNING_UPDATE once with numbers and the device code', () => {
        jest.useFakeTimers();
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        ch.rawSend.mockClear();
        setSliders(40, 7);
        jest.advanceTimersByTime(200);
        const sent = ch.sentOf('MOBILE_PLANNING_UPDATE');
        expect(sent).toHaveLength(1);
        expect(sent[0].payload).toEqual({ minTarget: 40, leadTime: 7, deviceNonce: NONCE_1 });
        expect(typeof sent[0].payload.minTarget).toBe('number');
        expect(typeof sent[0].payload.leadTime).toBe('number');
        // The local preview text still updates at once
        expect($('mobileMinValPreview').innerText).toBe('40');
        expect($('mobileLeadValPreview').innerText).toBe('7 days');
    });

    test('nothing is sent before the link or after the pairing is refused', () => {
        jest.useFakeTimers();
        const first = loadScannerPage('#' + PAGE_ID, NONCE_1);
        setSliders(40, 7);
        jest.advanceTimersByTime(500);
        expect(first.ch.sentOf('MOBILE_PLANNING_UPDATE')).toHaveLength(0);

        const second = loadScannerPage('#' + PAGE_ID, NONCE_1);
        second.ch.emit('PAIRING_REFUSED', { deviceNonce: NONCE_1, reason: 'expired' });
        setSliders(50, 9);
        jest.advanceTimersByTime(500);
        expect(second.ch.sentOf('MOBILE_PLANNING_UPDATE')).toHaveLength(0);
    });

    test('ten fast moves make one send carrying the last value', () => {
        jest.useFakeTimers();
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        for (let i = 1; i <= 10; i++) {
            setSliders(10 + i, 2 + i);
            jest.advanceTimersByTime(10);
        }
        jest.advanceTimersByTime(200);
        const sent = ch.sentOf('MOBILE_PLANNING_UPDATE');
        expect(sent).toHaveLength(1);
        expect(sent[0].payload).toEqual({ minTarget: 20, leadTime: 12, deviceNonce: NONCE_1 });
    });

    test('a long drag keeps sending about every 150 ms and the last value is never dropped', () => {
        jest.useFakeTimers();
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        for (let i = 1; i <= 40; i++) {
            setSliders(i, 5);
            jest.advanceTimersByTime(16);
        }
        jest.advanceTimersByTime(200);
        const sent = ch.sentOf('MOBILE_PLANNING_UPDATE');
        expect(sent.length).toBeGreaterThan(1);
        expect(sent.length).toBeLessThanOrEqual(6);
        expect(sent[sent.length - 1].payload.minTarget).toBe(40);
    });

    test('changing item drops a slider send that is still waiting', () => {
        jest.useFakeTimers();
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        giveDirectory(ch, ['RAW-1', 'RAW-2']);
        chooseItem('RAW-1');
        setSliders(40, 7);
        chooseItem('RAW-2');
        jest.advanceTimersByTime(500);
        expect(ch.sentOf('MOBILE_PLANNING_UPDATE')).toHaveLength(0);
    });

    test('source: the page no longer uses window.syncChannel', () => {
        expect(SCANNER_SRC).not.toContain('window.syncChannel');
    });
});

// ================================================================== E. planning listener (PC)

describe('E. PC planning listener converts, clamps and ignores bad values', () => {
    let savedSim;
    beforeEach(() => {
        savedSim = window.updateStockzAuditROPSimulator;
        window.updateStockzAuditROPSimulator = jest.fn();
    });
    afterEach(() => {
        window.updateStockzAuditROPSimulator = savedSim;
    });

    const MIN_CASES = [['300', '250'], ['-5', '0'], ['40', '40'], [40, '40']];
    const LEAD_CASES = [['0', '1'], ['99', '60'], ['12', '12']];
    const BAD = ['abc', '', null, {}, undefined, '   ', NaN, Infinity];

    test.each(MIN_CASES)('minTarget %p becomes %p', async (raw, expected) => {
        const ch = await linkPhoneOnPc();
        $('stockzAuditMinSlider').value = '10';
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_1, minTarget: raw });
        expect($('stockzAuditMinSlider').value).toBe(expected);
        expect($('stockzAuditMinValPreview').textContent).toBe(expected);
        expect(window.updateStockzAuditROPSimulator).toHaveBeenCalledTimes(1);
    });

    test.each(LEAD_CASES)('leadTime %p becomes %p', async (raw, expected) => {
        const ch = await linkPhoneOnPc();
        $('stockzAuditLeadSlider').value = '5';
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_1, leadTime: raw });
        expect($('stockzAuditLeadSlider').value).toBe(expected);
        expect($('stockzAuditLeadValPreview').textContent).toBe(expected + ' days');
    });

    test.each(BAD.map((b) => [b]))('a bad value %p leaves both sliders as they were', async (raw) => {
        const ch = await linkPhoneOnPc();
        $('stockzAuditMinSlider').value = '10';
        $('stockzAuditLeadSlider').value = '5';
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_1, minTarget: raw, leadTime: raw });
        expect($('stockzAuditMinSlider').value).toBe('10');
        expect($('stockzAuditLeadSlider').value).toBe('5');
    });

    test('a message from an unpaired device is still ignored', async () => {
        const ch = await linkPhoneOnPc();
        $('stockzAuditMinSlider').value = '10';
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_2, minTarget: 99 });
        expect($('stockzAuditMinSlider').value).toBe('10');
        expect(window.updateStockzAuditROPSimulator).not.toHaveBeenCalled();
    });
});

// ================================================================== Owner question 6 (PC echo)

describe('Q6. the PC sends the recalculated planning display back to the phone', () => {
    let savedVel;
    beforeEach(() => {
        savedVel = window.calculateTrailingVelocity;
        window.calculateTrailingVelocity = jest.fn(() => 2);
        window.currentAuditItemKey = 'RAW-1';
        window.currentAuditItemExpectedStock = 0;
    });
    afterEach(() => {
        window.calculateTrailingVelocity = savedVel;
        window.currentAuditItemKey = null;
        window.currentAuditItemExpectedStock = 0;
    });

    test('after applying the sliders it sends PC_PLANNING_UPDATE with the new numbers and the device code', async () => {
        const ch = await linkPhoneOnPc();
        ch.send.mockClear();
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_1, minTarget: 40, leadTime: 7 });
        const sent = ch.sentEvents().filter((m) => m.event === 'PC_PLANNING_UPDATE');
        expect(sent).toHaveLength(1);
        const p = sent[0].payload;
        expect(p.itemKey).toBe('RAW-1');
        expect(p.deviceNonce).toBe(NONCE_1);
        expect(p.planning.minTarget).toBe('40');
        expect(p.planning.leadTime).toBe('7');
        expect(p.planning.velocityText).toBe('2.00 / day');
        expect(p.planning.ropText).toBe('15.40 units');
        expect(p.planning.alertBadgeHtml).toContain('REORDER ALERT');
    });

    test('nothing is echoed for an unpaired device or with no item selected', async () => {
        const ch = await linkPhoneOnPc();
        ch.send.mockClear();
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_2, minTarget: 40, leadTime: 7 });
        window.currentAuditItemKey = null;
        ch.emit('MOBILE_PLANNING_UPDATE', { deviceNonce: NONCE_1, minTarget: 40, leadTime: 7 });
        expect(ch.sentEvents().filter((m) => m.event === 'PC_PLANNING_UPDATE')).toHaveLength(0);
    });

    test('source: the stock update and the echo share one planning builder', () => {
        const uses = INVENTORY_SRC.match(/planning: ccBuildPlanningPayload\(\)/g) || [];
        expect(uses.length).toBe(2);
    });
});

describe('Q6. the phone shows the echoed planning numbers without moving its sliders', () => {
    const ECHO = {
        deviceNonce: NONCE_1,
        itemKey: 'RAW-1',
        planning: {
            minTarget: '40',
            leadTime: '7',
            velocityText: '2.00 / day',
            ropText: '15.40 units',
            alertBadgeHtml: '<div style="background: rgb(239, 68, 68); color: white;">🚨 REORDER ALERT</div>'
        }
    };

    test('velocity, reorder number and badge update; sliders and their labels keep the user value; nothing is sent back', () => {
        jest.useFakeTimers();
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        giveDirectory(ch, ['RAW-1', 'RAW-2']);
        chooseItem('RAW-1');
        setSliders(45, 9);
        jest.advanceTimersByTime(200);
        ch.rawSend.mockClear();

        ch.emit('PC_PLANNING_UPDATE', ECHO);
        jest.advanceTimersByTime(500);

        expect($('mobileVelocityPreview').textContent).toBe('2.00 / day');
        expect($('mobileROPValPreview').textContent).toBe('15.40 units');
        expect($('mobileAlertStatusBadge').textContent).toBe('🚨 REORDER ALERT');
        expect($('mobileAlertStatusBadge').style.background).toContain('rgb(239, 68, 68)');
        expect($('mobileMinSlider').value).toBe('45');
        expect($('mobileLeadSlider').value).toBe('9');
        expect($('mobileMinValPreview').innerText).toBe('45');
        expect(ch.sentOf('MOBILE_PLANNING_UPDATE')).toHaveLength(0);
    });

    test('an echo for a different item than the one selected is ignored', () => {
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        giveDirectory(ch, ['RAW-1', 'RAW-2']);
        chooseItem('RAW-2');
        $('mobileROPValPreview').textContent = '0.00';
        ch.emit('PC_PLANNING_UPDATE', ECHO);
        expect($('mobileROPValPreview').textContent).toBe('0.00');
    });

    test('a full stock update still moves the sliders to the PC values', () => {
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        giveDirectory(ch, ['RAW-1']);
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey: 'RAW-1', netStock: 3, planning: ECHO.planning });
        expect($('mobileMinSlider').value).toBe('40');
        expect($('mobileLeadSlider').value).toBe('7');
        expect($('mobileROPValPreview').textContent).toBe('15.40 units');
        expect($('mobileAlertStatusBadge').textContent).toBe('🚨 REORDER ALERT');
    });
});

// ================================================================== E. Close Portal

describe('E. Close Portal', () => {
    let closeSpy;
    beforeEach(() => { closeSpy = jest.spyOn(window, 'close').mockImplementation(() => {}); });
    afterEach(() => { closeSpy.mockRestore(); });

    test('tries to close the tab, then shows the plain fallback panel and hides the button', () => {
        jest.useFakeTimers();
        loadScannerPage('#' + PAGE_ID, NONCE_1);
        const btn = document.querySelector('[data-click="rt_closePortal"]');
        const panel = $('closePortalFallback');
        expect(panel).not.toBeNull();
        btn.click();
        expect(closeSpy).toHaveBeenCalledTimes(1);
        expect(panel.style.display).toBe('none');
        jest.advanceTimersByTime(700);
        expect(panel.style.display).toBe('flex');
        expect(panel.textContent.trim()).toBe('You can close this tab now');
        expect(btn.style.display).toBe('none');
    });

    test('the button and the panel are at least 48px tall; no glyph close marks in the overlay', () => {
        const btnRule = /\[data-click="rt_closePortal"\]\s*\{([^}]*)\}/.exec(SCANNER_SRC);
        expect(btnRule).not.toBeNull();
        expect(btnRule[1]).toMatch(/min-height:\s*48px/);
        const panelRule = /\.close-portal-fallback\s*\{([^}]*)\}/.exec(SCANNER_SRC);
        expect(panelRule).not.toBeNull();
        expect(panelRule[1]).toMatch(/min-height:\s*48px/);
        expect(panelRule[1]).toMatch(/display:\s*flex|align-items/);
        const start = SCANNER_SRC.indexOf('<div id="scannerSuccessOverlay"');
        const end = SCANNER_SRC.indexOf('<!-- Hidden audio', start);
        const overlay = SCANNER_SRC.slice(start, end);
        expect(overlay).not.toMatch(/✕|×|&times;/);
        expect(overlay).toContain('id="closePortalFallback"');
    });
});

// ================================================================== F. valuation preview

describe('F. phone valuation preview uses the cost the PC sends', () => {
    function linkedPage() {
        const page = loadScannerPage('#' + PAGE_ID, NONCE_1);
        page.ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        giveDirectory(page.ch, ['RAW-1', 'RAW-2', 'RECIPE:::Haloz']);
        return page;
    }

    test.each([['RAW-1'], ['RECIPE:::Haloz']])('delta x cost for %s', (itemKey) => {
        const { ch } = linkedPage();
        chooseItem(itemKey);
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey, netStock: 10, cost: '2.5' });
        typeDelta(4);
        expect($('calcMobileValuation').innerText).toBe('+$10.00');
    });

    test('reconciliation: count 7, expected 10, cost 2.5 reads -$7.50', () => {
        const { ch } = linkedPage();
        chooseItem('RAW-1');
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey: 'RAW-1', netStock: 10, cost: 2.5 });
        typeCount(7);
        expect($('calcMobileReconValuation').innerText).toBe('-$7.50');
    });

    test('the preview refreshes when the stock update arrives', () => {
        const { ch } = linkedPage();
        chooseItem('RAW-1');
        typeDelta(4);
        expect($('calcMobileValuation').innerText).toMatch(/\$0\.00$/);
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey: 'RAW-1', netStock: 10, cost: '2.5' });
        expect($('calcMobileValuation').innerText).toBe('+$10.00');
    });

    test('after the phone picks another item the old cost is dropped until the PC answers', () => {
        const { ch } = linkedPage();
        chooseItem('RAW-1');
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey: 'RAW-1', netStock: 10, cost: '2.5' });
        chooseItem('RAW-2');
        typeDelta(4);
        expect($('calcMobileValuation').innerText).toMatch(/\$0\.00$/);
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey: 'RAW-2', netStock: 10, cost: 3 });
        typeDelta(4);
        expect($('calcMobileValuation').innerText).toBe('+$12.00');
    });

    test.each([[undefined], [null], ['abc'], [{}]])('a cost of %p reads $0.00, never NaN', (cost) => {
        const { ch } = linkedPage();
        chooseItem('RAW-1');
        ch.emit('PC_STOCK_UPDATE', { deviceNonce: NONCE_1, itemKey: 'RAW-1', netStock: 10, cost });
        typeDelta(4);
        expect($('calcMobileValuation').innerText).toMatch(/\$0\.00$/);
        expect($('calcMobileValuation').innerText).not.toContain('NaN');
        typeCount(7);
        expect($('calcMobileReconValuation').innerText).toMatch(/\$0\.00$/);
    });

    test('source: the phone cost reader no longer reads catalogCache; the PC payload keeps cost before the recipe branch', () => {
        const start = SCANNER_SRC.indexOf('function getActiveItemCost()');
        expect(start).toBeGreaterThan(-1);
        const body = SCANNER_SRC.slice(start, SCANNER_SRC.indexOf('\n        }\n', start));
        expect(body).not.toMatch(/catalogCache/);
        const payloadAt = INVENTORY_SRC.indexOf('let payloadToSend = {');
        expect(payloadAt).toBeGreaterThan(-1);
        const costAt = INVENTORY_SRC.indexOf('cost: avgCost || 0', payloadAt);
        const recipeAt = INVENTORY_SRC.indexOf("if (itemKey.startsWith('RECIPE:::'))", payloadAt);
        expect(costAt).toBeGreaterThan(payloadAt);
        expect(costAt).toBeLessThan(recipeAt);
    });
});

// ================================================================== phone-side sender check

describe('phone accepts PC messages only after the link and only with this device code', () => {
    const CASES = [
        ['ITEM_DIRECTORY', { items: [{ value: 'RAW-9', text: 'Nine' }] },
            () => Array.from($('ccMobileItemSelect').options).some((o) => o.value === 'RAW-9')],
        ['PC_STOCK_UPDATE', { itemKey: '', netStock: 33 }, () => window.currentNetStock === 33],
        ['PC_HISTORY_UPDATE', { html: '<p>hist-ok</p>' }, () => $('mobileHistoryContent').textContent.includes('hist-ok')],
        ['PC_OUTDATED_MOBILE', {}, () => window.alert.mock.calls.length > 0],
        ['PC_SAVE_AND_CLOSE', {}, () => $('scannerSuccessOverlay').style.display === 'flex'],
        ['PC_DISCARD_AND_BACK', {}, () => $('scannerSuccessOverlay').style.display === 'flex'],
        ['PC_PREVIEW_MODE_CHANGED', { mode: 'pc' }, () => $('routePC').classList.contains('active')],
        ['PC_PLANNING_UPDATE', { itemKey: '', planning: { ropText: '9.99 units', velocityText: '1.00 / day' } },
            () => $('mobileROPValPreview').textContent === '9.99 units']
    ];

    test.each(CASES)('%s', (event, payload, accepted) => {
        window.currentNetStock = undefined;
        window.alert = jest.fn();
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        expect(typeof ch.handlers[event]).toBe('function');

        ch.emit(event, Object.assign({ deviceNonce: NONCE_1 }, payload));
        expect(accepted()).toBe(false);

        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        ch.emit(event, Object.assign({ deviceNonce: NONCE_2 }, payload));
        ch.emit(event, Object.assign({}, payload));
        expect(accepted()).toBe(false);

        expect(() => ch.handlers[event]({ event })).not.toThrow();
        expect(() => ch.handlers[event](undefined)).not.toThrow();
        expect(() => ch.handlers[event]({ event, payload: null })).not.toThrow();
        expect(accepted()).toBe(false);

        ch.emit(event, Object.assign({ deviceNonce: NONCE_1 }, payload));
        expect(accepted()).toBe(true);
    });
});

describe('server-checked link on both ends', () => {
    test('opens server-checked link on the PC and on the phone page', async () => {
        await linkPhoneOnPc();
        expect(currentChannel().opts).toEqual({ config: { private: true } });
        const { ch } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        expect(ch.name).toBe('neogleamz-cc-sync-' + PAGE_ID);
        expect(ch.opts).toEqual({ config: { private: true } });
    });

    test.each([['CHANNEL_ERROR'], ['TIMED_OUT']])('phone: a refused secure join (%s) before the first success shows the secure-link message and sends no MOBILE_CONNECT', (status) => {
        jest.useFakeTimers();
        const { ch, client } = loadScannerPage('#' + PAGE_ID, NONCE_1, status);
        jest.advanceTimersByTime(5000);
        expect($('statusText').innerText).toBe('Could not join the secure link');
        expect($('statusSubtext').innerText).toBe('Scan the new QR code on your PC.');
        expect(ch.sentOf('MOBILE_CONNECT')).toHaveLength(0);
        expect(client.removeChannel).toHaveBeenCalledWith(ch);
        // the page stays refused: no planning send after a late acknowledgement
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        setSliders(40, 7);
        jest.advanceTimersByTime(500);
        expect(ch.sentOf('MOBILE_PLANNING_UPDATE')).toHaveLength(0);
    });

    test('phone: a join problem after the first success keeps the current behaviour', () => {
        const { ch, client } = loadScannerPage('#' + PAGE_ID, NONCE_1);
        ch.statusCb('CHANNEL_ERROR');
        expect($('statusText').innerText).toBe('Securing handshake...');
        ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        ch.statusCb('TIMED_OUT');
        expect($('statusText').innerText).toBe('Bridge Connected ✓');
        expect(client.removeChannel).not.toHaveBeenCalled();
    });
});

describe('the PC adds the device code to every message it sends to the phone', () => {
    test('messages sent through the phone sender carry the claiming device code', async () => {
        const ch = await linkPhoneOnPc();
        const dir = ch.sentEvents().find((m) => m.event === 'ITEM_DIRECTORY');
        expect(dir).toBeDefined();
        expect(dir.payload.deviceNonce).toBe(NONCE_1);
    });

    test('the closing message carries it too', async () => {
        const ch = await linkPhoneOnPc();
        ch.send.mockClear();
        window.stopCcPairing('PC_SAVE_AND_CLOSE');
        await flush();
        const close = ch.sentEvents().find((m) => m.event === 'PC_SAVE_AND_CLOSE');
        expect(close).toBeDefined();
        expect(close.payload.deviceNonce).toBe(NONCE_1);
        expect(typeof close.payload.timestamp).toBe('number');
    });
});

// ================================================================== cycle-count history list

describe('cycle-count history list shows stored text as text', () => {
    const NAME = '<img src=x onerror=alert(1)>"Name\'s & co';
    const REASON = '"><b id="injB">r</b>';
    const OPERATOR = '<i id="injI">op</i>@example.com';
    const NOTES = '"</div><u id="injU">n</u>';

    test('item name, reason code, operator and notes render as text with exact attribute values', async () => {
        historyRows = [{
            created_at: '2026-12-25T10:00:00Z',
            item_key: NAME,
            reason_code: REASON,
            operator_email: OPERATOR,
            notes: NOTES,
            delta: 2,
            valuation_impact: 1.5,
            previous_stock: 1,
            counted_stock: 3,
            avg_unit_cost: 0.75
        }];
        window.currentAuditItemKey = null;
        await window.refreshStockzAuditHistory();
        const box = $('stockzAuditHistoryContent');
        expect(box.querySelector('img')).toBeNull();
        expect(box.querySelector('#injB')).toBeNull();
        expect(box.querySelector('#injI')).toBeNull();
        expect(box.querySelector('#injU')).toBeNull();
        const details = box.querySelector('details.stockz-audit-details');
        expect(details).not.toBeNull();
        const titles = Array.from(box.querySelectorAll('[title]')).map((el) => el.getAttribute('title'));
        expect(titles).toContain(NAME);
        expect(titles).toContain(REASON);
        expect(box.textContent).toContain(NAME);
        expect(box.textContent).toContain(OPERATOR);
        expect(box.textContent).toContain(NOTES);
        expect(box.querySelector('[onmouseover], [onmouseout]')).toBeNull();
    });

    test('source: no inline hover handlers left in inventory-module.js', () => {
        expect(INVENTORY_SRC).not.toMatch(/onmouseover\s*=\s*["']/);
        expect(INVENTORY_SRC).not.toMatch(/onmouseout\s*=\s*["']/);
    });
});

describe('phone camera start failure shows the real reason and can retry', () => {
    let savedSecure;
    beforeEach(() => { savedSecure = Object.getOwnPropertyDescriptor(window, 'isSecureContext'); });
    afterEach(() => {
        if (savedSecure) Object.defineProperty(window, 'isSecureContext', savedSecure);
        else delete window.isSecureContext;
        delete navigator.mediaDevices;
    });

    function setSecure(secure) {
        Object.defineProperty(window, 'isSecureContext', { value: secure, configurable: true });
        if (secure) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => {} }, configurable: true });
        else delete navigator.mediaDevices;
    }

    async function linkWithCamera(startImpl) {
        const starts = [];
        const page = loadScannerPage('#' + PAGE_ID, NONCE_1);
        window.Html5Qrcode = function () {
            const cam = { start: jest.fn(() => startImpl(starts.length)), stop: jest.fn(), clear: jest.fn() };
            starts.push(cam);
            return cam;
        };
        page.ch.emit('PAIRING_ACK', { deviceNonce: NONCE_1 });
        await flush();
        return { page, starts };
    }

    test.each([
        ['NotAllowedError', 'Camera Blocked'],
        ['NotReadableError', 'Camera In Use'],
        ['NotFoundError', 'No Rear Camera Found'],
        ['WeirdError', 'Camera Could Not Start']
    ])('a secure page with a %s shows "%s", not the insecure-page message', async (name, title) => {
        setSecure(true);
        const err = new Error('x'); err.name = name;
        await linkWithCamera(() => Promise.reject(err));
        expect($('statusText').innerText).toBe(title);
        expect($('statusText').innerText).not.toBe('Insecure Context (HTTP)');
    });

    test('the library\'s text error is read for its reason', async () => {
        setSecure(true);
        await linkWithCamera(() => Promise.reject('Error getting userMedia, error = NotAllowedError: Permission denied'));
        expect($('statusText').innerText).toBe('Camera Blocked');
    });

    test('only a page the browser treats as not secure shows the insecure-page message', async () => {
        setSecure(false);
        await linkWithCamera(() => Promise.reject(new Error('Camera streaming not supported by the browser.')));
        expect($('statusText').innerText).toBe('Insecure Context (HTTP)');
    });

    test('after a failed start, tapping a preview tab tries the camera again', async () => {
        setSecure(true);
        const busy = new Error('busy'); busy.name = 'NotReadableError';
        const { starts } = await linkWithCamera((n) => (n === 1 ? Promise.reject(busy) : Promise.resolve()));
        expect(starts).toHaveLength(1);
        $('routePhone').click();
        await flush();
        expect(starts).toHaveLength(2);
        expect($('statusText').innerText).not.toBe('Camera In Use');
        // once the camera runs, tapping a tab does not start a second one
        $('routeBoth').click();
        await flush();
        expect(starts).toHaveLength(2);
    });
});

/** Mirrors the client library, which replaces `config` on the options object it is given (throws on a frozen object). */
function rewriteLikeLibrary(opts) {
    if (opts && !Reflect.set(opts, 'config', Object.assign({}, opts.config))) {
        throw new TypeError("Cannot assign to read only property 'config' of object");
    }
}
