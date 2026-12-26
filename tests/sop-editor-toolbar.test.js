/**
 * @jest-environment jsdom
 *
 * fix/hub-bug-fixes pass 2, item G (opener and markup half).
 * - The SOP editor toolbar gets one "Library" button that opens the SOP Media Library (token click_openSOPMediaLibrary).
 * - The media library window's close button says "Close" in red (btn-red) at 48px; its header action buttons are 48px.
 * - Clicking the dark background around four windows closes them (the old check compared the click target with the
 *   page body, so it never matched); a click inside the window does not close it.
 * - The toolbar bar wraps instead of clipping; the cycle-count history rows get a CSS hover rule.
 * - Escapes: stored checklist text inside the editor textarea, the required shipping box SKU, the attachment row URL,
 *   and the paper-profile table always goes through window.safeHTML.
 *
 * Loads the REAL system-tools-module.js, production-module.js, system-event-delegator.js and the REAL engine
 * (safeHTML with the real DOMPurify). index.html is read as text for the markup pins.
 * Plan: docs/plans/fix-hub-bug-fixes-pass2.md (G2).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const INDEX_HTML = read('index.html');
const TOOLS_SRC = read('assets/js/system-tools-module.js');
const DELEGATOR_SRC = read('assets/js/system-event-delegator.js');

const sanitizedNode = (html) => {
    const host = document.createElement('div');
    host.innerHTML = window.safeHTML(html);
    return host;
};

// The picker modal's markup, cut out of index.html (from its opening tag to the next modal comment block).
const pickerMarkup = () => {
    const start = INDEX_HTML.indexOf('<div id="sopMediaPickerModal"');
    const end = INDEX_HTML.indexOf('SOP WEBRTC SNAPSHOT MODAL', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return INDEX_HTML.slice(start, end);
};

beforeAll(() => {
    document.body.innerHTML = '<div id="host"></div>';
    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;
    window.sysLog = jest.fn();
    window.setMasterStatus = jest.fn();
    require('../assets/js/neogleamz-engine.js');
    window.eval(read('assets/js/production-module.js'));
    window.eval(read('assets/js/system-tools-module.js'));
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
});

afterAll(() => {
    delete window.DOMPurify;
    delete global.DOMPurify;
});

beforeEach(() => {
    document.body.innerHTML = '<div id="host"></div>';
    window.sysLog = jest.fn();
});

afterEach(() => {
    jest.restoreAllMocks();
});

const libraryButtons = (root) => root.querySelectorAll('.sop-editor-checklist-btn-bar [data-click="click_openSOPMediaLibrary"]');

describe('SOP editor toolbar: Library button', () => {
    const cases = [];
    ['packerz', 'batches', 'layerz'].forEach((t) => {
        cases.push([t, 'Haloz']);
        cases.push([t, 'unknown']);
    });

    test.each(cases)('%s editor (item %s): exactly one enabled Library button in the toolbar', (sopType, prodId) => {
        const root = sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType, prodId, qaText: '', rowsHtml: '' }));
        const btns = libraryButtons(root);
        expect(btns).toHaveLength(1);
        const btn = btns[0];
        expect(btn.tagName).toBe('BUTTON');
        expect(btn.hasAttribute('disabled')).toBe(false);
        expect(btn.textContent).toContain('Library');
        expect(btn.getAttribute('title')).toBeTruthy();
        expect(btn.getAttribute('style')).toMatch(/min-height:\s*48px/);
        expect(Array.from(btn.attributes).some((a) => /^on/i.test(a.name))).toBe(false);
    });

    test('the Library button is also present when prodId is omitted', () => {
        const root = sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'batches' }));
        expect(libraryButtons(root)).toHaveLength(1);
    });

    test.each([['packerz'], ['batches'], ['layerz']])('%s view-only layout has no Library button', (sopType) => {
        const root = sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: false, sopType, prodId: 'Haloz' }));
        expect(root.querySelectorAll('[data-click="click_openSOPMediaLibrary"]')).toHaveLength(0);
    });

    test('clicking the Library button (real delegator) calls window.openSOPMediaLibrary once', () => {
        window.openSOPMediaLibrary = jest.fn();
        const host = document.getElementById('host');
        host.appendChild(sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'packerz', prodId: 'unknown' })));
        libraryButtons(host)[0].click();
        expect(window.openSOPMediaLibrary).toHaveBeenCalledTimes(1);
        delete window.openSOPMediaLibrary;
    });

    test('a click on the token with no library function loaded does not throw', () => {
        delete window.openSOPMediaLibrary;
        const host = document.getElementById('host');
        host.appendChild(sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'packerz', prodId: 'Haloz' })));
        expect(() => libraryButtons(host)[0].click()).not.toThrow();
    });

    test('the delegator case sits next to click_openSOPTokenGuide', () => {
        const guideAt = DELEGATOR_SRC.indexOf("case 'click_openSOPTokenGuide':");
        const libAt = DELEGATOR_SRC.indexOf("case 'click_openSOPMediaLibrary':");
        expect(guideAt).toBeGreaterThan(-1);
        expect(libAt).toBeGreaterThan(-1);
        expect(Math.abs(libAt - guideAt)).toBeLessThan(300);
    });
});

describe('SOP media library window markup (index.html)', () => {
    test('the close button is red btn-red, says exactly Close, is 48px tall, keeps its token', () => {
        const box = document.createElement('div');
        box.innerHTML = pickerMarkup(); // test-only parse of the repo's own static markup
        const close = box.querySelector('[data-click="click_closeSOPMediaPicker"]');
        expect(close).not.toBeNull();
        expect(close.classList.contains('btn-red')).toBe(true);
        expect(close.classList.contains('modal-close-btn')).toBe(false);
        expect(close.textContent.trim()).toBe('Close');
        expect(close.getAttribute('style')).toMatch(/min-height:\s*48px/);
    });

    test('no X glyphs in the window markup', () => {
        const m = pickerMarkup();
        expect(m).not.toContain('✕');
        expect(m).not.toContain('×');
        expect(m).not.toContain('&times;');
    });

    test('the sub-heading and TAKE PHOTO button carry the ids the library code uses', () => {
        const box = document.createElement('div');
        box.innerHTML = pickerMarkup();
        const sub = box.querySelector('#sopMediaSubtitle');
        const photo = box.querySelector('#sopMediaTakePhotoBtn');
        expect(sub).not.toBeNull();
        expect(photo).not.toBeNull();
        expect(photo.getAttribute('data-click')).toBe('click_openSOPSnapshotCamera');
    });

    test('NEW FOLDER, TAKE PHOTO and UPLOAD are at least 48px tall', () => {
        const box = document.createElement('div');
        box.innerHTML = pickerMarkup();
        const folder = box.querySelector('[data-click="click_createSOPMediaFolder"]');
        const photo = box.querySelector('[data-click="click_openSOPSnapshotCamera"]');
        const upload = box.querySelector('#sopMediaUploadInput').closest('label');
        [folder, photo, upload].forEach((el) => {
            expect(el).not.toBeNull();
            expect(el.getAttribute('style')).toMatch(/min-height:\s*48px/);
        });
    });
});

describe('CSS rules (index.html inline style)', () => {
    const ruleBody = (selector) => {
        const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}');
        const m = INDEX_HTML.match(re);
        return m ? m[1] : null;
    };

    test('the SOP editor toolbar bar wraps instead of clipping', () => {
        const body = ruleBody('.sop-editor-checklist-btn-bar');
        expect(body).not.toBeNull();
        expect(body).toMatch(/flex-wrap:\s*wrap\b/);
        expect(body).not.toMatch(/flex-wrap:\s*nowrap/);
    });

    test('cycle-count history rows have a hover rule (border and background, !important)', () => {
        const body = ruleBody('.stockz-audit-details:hover');
        expect(body).not.toBeNull();
        expect(body).toMatch(/border-color:[^;]*!important/);
        expect(body).toMatch(/background:[^;]*!important/);
    });
});

describe('background click closes the window, a click inside does not (real delegator)', () => {
    const overlays = [
        ['sopMediaPickerModal', 'click_if_event_target_this_closeSOPM', 'closeSOPMediaPicker'],
        ['sopAuditLogModal', 'click_if_event_target_this_closeSOPA', 'closeSOPAuditLog'],
        ['sopTokenGuideModal', 'click_if_event_target_this_closeSOPT', 'closeSOPTokenGuide'],
    ];

    const mountOverlay = (id, token) => {
        const overlay = document.createElement('div');
        overlay.id = id;
        overlay.setAttribute('data-click', token);
        overlay.style.display = 'flex';
        const dialog = document.createElement('div');
        dialog.className = 'dialog';
        const text = document.createElement('span');
        text.textContent = 'inside';
        dialog.appendChild(text);
        overlay.appendChild(dialog);
        document.getElementById('host').appendChild(overlay);
        return { overlay, text };
    };

    test.each(overlays)('%s: clicking the overlay itself closes it', (id, token, fnName) => {
        window[fnName] = jest.fn();
        const { overlay } = mountOverlay(id, token);
        overlay.click();
        expect(window[fnName]).toHaveBeenCalledTimes(1);
        delete window[fnName];
    });

    test.each(overlays)('%s: clicking inside the window does not close it', (id, token, fnName) => {
        window[fnName] = jest.fn();
        const { text } = mountOverlay(id, token);
        text.click();
        expect(window[fnName]).not.toHaveBeenCalled();
        delete window[fnName];
    });

    test('packerzArchiveModal: clicking the overlay hides it', () => {
        const { overlay } = mountOverlay('packerzArchiveModal', 'click_if_event_target_this_this_styl');
        overlay.click();
        expect(overlay.style.display).toBe('none');
    });

    test('packerzArchiveModal: clicking inside the window leaves it open', () => {
        const { overlay, text } = mountOverlay('packerzArchiveModal', 'click_if_event_target_this_this_styl');
        text.click();
        expect(overlay.style.display).toBe('flex');
    });

    test('the four overlay tokens in index.html belong to these ids', () => {
        expect(INDEX_HTML).toMatch(/id="sopMediaPickerModal"[^>]*data-click="click_if_event_target_this_closeSOPM"/);
        expect(INDEX_HTML).toMatch(/id="sopAuditLogModal"[^>]*data-click="click_if_event_target_this_closeSOPA"/);
        expect(INDEX_HTML).toMatch(/id="packerzArchiveModal"[^>]*data-click="click_if_event_target_this_this_styl"/);
        expect(INDEX_HTML).toMatch(/id="sopTokenGuideModal"[^>]*data-click="click_if_event_target_this_closeSOPT"/);
    });

    test('no comparison against the listener\'s this remains', () => {
        expect(DELEGATOR_SRC).not.toMatch(/event\.target\s*===\s*this/);
    });
});

describe('escapes', () => {
    test('checklist text containing a closing textarea tag stays inside the textarea as text', () => {
        const qaText = '# Step\n</textarea><b>x</b>\n& done < > "q" \'s';
        const root = sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'packerz', prodId: 'Haloz', qaText }));
        const ta = root.querySelector('#productionAdminQA');
        expect(ta).not.toBeNull();
        expect(ta.value).toBe(qaText);
        expect(root.querySelectorAll('b').length).toBe(
            sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'packerz', prodId: 'Haloz', qaText: '' })).querySelectorAll('b').length
        );
        expect(Array.from(root.querySelectorAll('b')).some((b) => b.textContent === 'x')).toBe(false);
    });

    test('plain checklist text is unchanged', () => {
        const root = sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'batches', prodId: 'Haloz', qaText: '# A\n[INPUT] B' }));
        expect(root.querySelector('#productionAdminQA').value).toBe('# A\n[INPUT] B');
    });

    test('the required shipping box SKU with markup renders as text', () => {
        const sku = 'BOX-1 <b>bold</b> & "q"';
        const root = sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: false, sopType: 'packerz', prodId: 'Haloz', requiredBoxSku: sku }));
        expect(Array.from(root.querySelectorAll('b')).some((b) => b.textContent === 'bold')).toBe(false);
        expect(root.textContent).toContain(`📦 ${sku}`);
    });

    test('the attachment row URL with double and single quotes reads back exactly', () => {
        const url = 'https://files.example.test/a"b\'c&d<e>.png';
        const root = sanitizedNode(window.generateEditableSOPRow({ text: 'x', attachments: [{ type: 'img', url }] }, 0, 'Haloz', 'packerz'));
        const input = root.querySelector('input.m-url');
        expect(input).not.toBeNull();
        expect(input.value).toBe(url);
        expect(Array.from(input.attributes).map((a) => a.name).sort()).toEqual(['class', 'placeholder', 'style', 'type', 'value'].sort());
    });

    test('paper-profile table: rows still render as table rows through window.safeHTML', () => {
        document.body.innerHTML = '<table><tbody id="paperProfileTableBody"></tbody></table>';
        window.activePaperProfiles = [
            { n: 'Letter', w: 8.5, h: 11 },
            { n: 'A4', w: 8.27, h: 11.69 },
        ];
        const spy = jest.spyOn(window, 'safeHTML');
        window.eval('renderPaperProfileTable()');
        expect(spy).toHaveBeenCalled();
        const tbody = document.getElementById('paperProfileTableBody');
        expect(tbody.querySelectorAll('tr')).toHaveLength(2);
        expect(tbody.querySelectorAll('td')).toHaveLength(8);
        expect(tbody.querySelectorAll('[data-app-click="edit-paper-profile"]')).toHaveLength(2);
    });

    test('paper-profile table source: no fallback branch, no raw assignment', () => {
        const start = TOOLS_SRC.indexOf('function renderPaperProfileTable()');
        const end = TOOLS_SRC.indexOf('let paperDraggedIdx', start);
        expect(start).toBeGreaterThan(-1);
        const body = TOOLS_SRC.slice(start, end);
        expect(body).not.toMatch(/if\s*\(\s*window\.safeHTML\s*\)/);
        expect(body).not.toMatch(/tbody\.innerHTML\s*=\s*h\s*;/);
        expect(body).toMatch(/window\.safeHTML\(/);
    });
});
