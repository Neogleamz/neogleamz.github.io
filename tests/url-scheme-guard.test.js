/**
 * @jest-environment jsdom
 *
 * fix/click-openpdf-scheme-check - https-only URL guard.
 * Loads the REAL engine (helpers), the REAL production-module.js as a classic script (so the real
 * openMediaModal / saveMasterSOP are on window), the REAL system-event-delegator.js and the REAL
 * packerz-module.js. No copy of any production logic lives in this file.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const REFUSAL = 'Blocked: link is not a secure (https) URL.';
const POPUP = 'Pop-up blocked. Allow pop-ups for this site, then try again.';
const OK_URL = 'https://example.test/docs/a.pdf';

const FIXTURE = `
    <div id="mediaModal"></div>
    <div id="mediaContainer"></div>
    <div id="sopSnapshotStagedThumbnails"></div>
    <div id="sopMediaPickerModal"></div>
    <div id="richEditor" contenteditable="true"></div>
    <div id="buttons"></div>
    <select id="sopMasterProductSelect"><option value="Haloz" selected>Haloz</option></select>
    <button id="btnSaveMasterSOP">SAVE</button>
    <div id="sopMasterEditorArea"></div>
`;

let originals = {};

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    // Minimal globals used when packerz-module loads (same set as tests/unified-parity.test.js).
    window.aliasDB = {};
    window.aliasMetadataDB = {};
    window.uuidMap = { 'RECIPE:::Haloz': 'mock-uuid-haloz' };
    window.setMasterStatus = jest.fn();
    window.runForensicAccounting = jest.fn().mockImplementation((lines) => lines);
    window.renderAliasManager = jest.fn();
    window.renderSalesTable = jest.fn();
    window.renderInventoryTable = jest.fn();
    window.renderAnalyticsDashboard = jest.fn();
    window.buildBarcodzCache = jest.fn();
    window.renderBarcodzGrid = jest.fn();
    window.alert = jest.fn();

    require('../assets/js/neogleamz-engine.js');
    // Real production-module as a classic script: openMediaModal becomes window.openMediaModal as in the browser.
    window.eval(read('assets/js/production-module.js'));
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    window.isPackerzListenerBound = false;
    require('../assets/js/packerz-module.js');

    originals = {
        parseSafeMediaUrl: window.parseSafeMediaUrl,
        refuseUnsafeUrl: window.refuseUnsafeUrl,
        openSafeUrl: window.openSafeUrl,
        openSafeMedia: window.openSafeMedia,
        openMediaModal: window.openMediaModal
    };
});

beforeEach(() => {
    jest.clearAllMocks();
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.open = jest.fn(() => ({ opener: 'x' }));
    window.alert = jest.fn();
    const container = document.getElementById('mediaContainer');
    container.innerHTML = '';
    document.getElementById('mediaModal').style.display = '';
    document.getElementById('buttons').innerHTML = '';
    document.getElementById('sopSnapshotStagedThumbnails').innerHTML = '';
    document.getElementById('richEditor').innerHTML = '';
});

afterEach(() => {
    Object.keys(originals).forEach((k) => { window[k] = originals[k]; });
    window.activeSOPTextAreaId = null;
    window.activeRichTextContainer = null;
    window.activeRichTextRange = null;
});

const REFUSED = [
    ['R1', 'javascript:alert(1)'],
    ['R2', 'JaVaScRiPt:alert(1)'],
    ['R3', '  \n javascript:alert(1)'],
    ['R4', 'java\tscript:alert(1)'],
    ['R5', 'data:text/html,<b>x</b>'],
    ['R6', 'vbscript:msgbox(1)'],
    ['R7', 'blob:https://example.test/00000000-0000-0000-0000-000000000000'],
    ['R8', 'file:///etc/hosts'],
    ['R9', 'http://example.test/a.pdf'],
    ['R10', '//example.test/a.pdf'],
    ['R11', '/relative/path.pdf'],
    ['R12', 'relative.pdf'],
    ['R13', 'https://user:pass@example.test/x'],
    ['R14', 'https://user@example.test/x'],
    ['R15', 'https://:pass@example.test/x'],
    ['R16a', 'ftp://example.test/x'],
    ['R16b', 'ws://example.test/x'],
    ['R16c', 'about:blank'],
    ['R17', 'https://'],
    ['R18a', ''],
    ['R18b', '   '],
    ['R18c', null],
    ['R18d', undefined],
    ['R18e', 42],
    ['R18f', true],
    ['R18g', {}],
    ['R18h', []],
    ['R18i', new String('https://example.test/')]
];

// ---------------- 6.2 parseSafeMediaUrl ----------------
describe('parseSafeMediaUrl', () => {
    test.each([
        ['P1', 'https://qefmeivpjyaukbwadgaz.supabase.co/storage/v1/object/public/sop-media/sops/batches/x/1_file.pdf'],
        ['P2', 'https://drive.google.com/file/d/AbC123_-xyz/preview'],
        ['P3', 'https://drive.google.com/thumbnail?id=AbC123_-xyz&sz=w1000'],
        ['P4', 'https://contoso.sharepoint.com/:b:/s/site/EAbc123?e=xyz&action=embedview']
    ])('%s allowed and returned unchanged', (_id, input) => {
        expect(window.parseSafeMediaUrl(input)).toBe(input);
    });

    test('P5 trims surrounding whitespace', () => {
        expect(window.parseSafeMediaUrl('  \n https://example.test/a.pdf \t ')).toBe('https://example.test/a.pdf');
    });

    test('P6 lowercases scheme and host', () => {
        expect(window.parseSafeMediaUrl('HTTPS://Example.TEST/a')).toBe('https://example.test/a');
    });

    test('P7 percent-encodes space, double quote, < and >', () => {
        const out = window.parseSafeMediaUrl('https://example.test/a b.pdf?x="y"<z>');
        expect(out).not.toBeNull();
        expect(out.startsWith('https://')).toBe(true);
        expect(out).not.toMatch(/[\s"<>]/);
    });

    test.each(REFUSED)('%s refused and never throws', (_id, input) => {
        expect(() => window.parseSafeMediaUrl(input)).not.toThrow();
        expect(window.parseSafeMediaUrl(input)).toBeNull();
    });
});

// ---------------- 6.3 refuseUnsafeUrl / openSafeUrl / openSafeMedia ----------------
describe('refuseUnsafeUrl', () => {
    test('F1 uses showToast with the static message and error type', () => {
        window.refuseUnsafeUrl();
        expect(window.showToast).toHaveBeenCalledTimes(1);
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test('F2 falls back to sysLog when showToast is missing', () => {
        delete window.showToast;
        expect(() => window.refuseUnsafeUrl()).not.toThrow();
        expect(window.sysLog).toHaveBeenCalledWith(REFUSAL, true);
    });

    test('F3 falls back to console.warn when both are missing; never alerts', () => {
        delete window.showToast;
        delete window.sysLog;
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        expect(() => window.refuseUnsafeUrl()).not.toThrow();
        expect(warn).toHaveBeenCalledWith(REFUSAL);
        expect(window.alert).not.toHaveBeenCalled();
        warn.mockRestore();
    });

    test('F4 never echoes the URL in toast or log', () => {
        const marker = 'ZZ_UNIQUE_MARKER_91';
        window.openSafeUrl(`javascript:alert('${marker}')`);
        const allArgs = JSON.stringify([window.showToast.mock.calls, window.sysLog.mock.calls]);
        expect(allArgs).not.toContain(marker);
    });
});

describe('openSafeUrl', () => {
    test('O1 opens with exactly (href, "_blank") and severs opener', () => {
        const handle = { opener: 'x' };
        window.open = jest.fn(() => handle);
        expect(window.openSafeUrl(OK_URL)).toBe(true);
        expect(window.open).toHaveBeenCalledTimes(1);
        expect(window.open.mock.calls[0]).toEqual([OK_URL, '_blank']);
        expect(handle.opener).toBeNull();
        expect(window.showToast).not.toHaveBeenCalled();
    });

    test.each([
        ['R1', 'javascript:alert(1)'],
        ['R5', 'data:text/html,<b>x</b>'],
        ['R9', 'http://example.test/a.pdf'],
        ['R13', 'https://user:pass@example.test/x'],
        ['null', null]
    ])('O2 %s refused: no open, one error toast, no alert', (_id, input) => {
        expect(window.openSafeUrl(input)).toBe(false);
        expect(window.open).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledTimes(1);
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
        expect(window.alert).not.toHaveBeenCalled();
    });

    test('O3 pop-up blocked (null handle) shows the pop-up toast', () => {
        window.open = jest.fn(() => null);
        expect(window.openSafeUrl(OK_URL)).toBe(false);
        expect(window.showToast).toHaveBeenCalledTimes(1);
        expect(window.showToast).toHaveBeenCalledWith(POPUP, 'error');
    });

    test('O4 opener setter that throws still returns true', () => {
        const handle = {};
        Object.defineProperty(handle, 'opener', { set() { throw new Error('restricted'); } });
        window.open = jest.fn(() => handle);
        let result;
        expect(() => { result = window.openSafeUrl(OK_URL); }).not.toThrow();
        expect(result).toBe(true);
    });

    test('O5 window.open throwing is caught and shows the pop-up toast', () => {
        window.open = jest.fn(() => { throw new Error('boom'); });
        let result;
        expect(() => { result = window.openSafeUrl(OK_URL); }).not.toThrow();
        expect(result).toBe(false);
        expect(window.showToast).toHaveBeenCalledWith(POPUP, 'error');
    });

    test('O6 without showToast uses sysLog', () => {
        delete window.showToast;
        expect(() => window.openSafeUrl('javascript:alert(1)')).not.toThrow();
        expect(window.sysLog).toHaveBeenCalledWith(REFUSAL, true);
    });
});

describe('openSafeMedia', () => {
    test.each(['img', 'vid', 'iframe'])('M1 %s allowed URL reaches openMediaModal with the normalized href', (type) => {
        const spy = jest.spyOn(window, 'openMediaModal');
        expect(window.openSafeMedia('HTTPS://Example.TEST/m', type)).toBe(true);
        expect(spy).toHaveBeenCalledWith('https://example.test/m', type);
        spy.mockRestore();
    });

    test('M2 refused URL never reaches openMediaModal', () => {
        const spy = jest.spyOn(window, 'openMediaModal');
        expect(window.openSafeMedia('javascript:alert(1)', 'img')).toBe(false);
        expect(spy).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
        spy.mockRestore();
    });

    test.each(['bogus', undefined, 'IMG'])('M3 render type %s refused without a user toast', (type) => {
        const spy = jest.spyOn(window, 'openMediaModal');
        expect(window.openSafeMedia(OK_URL, type)).toBe(false);
        expect(spy).not.toHaveBeenCalled();
        expect(window.sysLog).toHaveBeenCalledWith('[URL Guard] Unsupported media type', true);
        expect(window.showToast).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    test('M4 missing openMediaModal fails closed', () => {
        delete window.openMediaModal;
        let result;
        expect(() => { result = window.openSafeMedia(OK_URL, 'img'); }).not.toThrow();
        expect(result).toBe(false);
        expect(window.sysLog).toHaveBeenCalledWith('[URL Guard] openMediaModal unavailable', true);
    });
});

// ---------------- 6.4 consumers: delegator ----------------
function addButton(attrs) {
    const b = document.createElement('button');
    Object.keys(attrs).forEach((k) => b.setAttribute(k, attrs[k]));
    b.textContent = 'btn';
    document.getElementById('buttons').appendChild(b);
    return b;
}
const modal = () => document.getElementById('mediaModal');
const mediaBox = () => document.getElementById('mediaContainer');

describe('delegator data-click consumers', () => {
    test('D1 click_openPdf with an allowed URL opens (href, "_blank")', () => {
        addButton({ 'data-click': 'click_openPdf', 'data-url': OK_URL }).click();
        expect(window.open).toHaveBeenCalledTimes(1);
        expect(window.open.mock.calls[0]).toEqual([OK_URL, '_blank']);
    });

    test.each([
        ['R1', 'javascript:alert(1)'],
        ['R5', 'data:text/html,<b>x</b>'],
        ['R9', 'http://example.test/a.pdf'],
        ['R10', '//example.test/a.pdf'],
        ['R13', 'https://user:pass@example.test/x'],
        ['missing', null]
    ])('D2 click_openPdf %s refused', (_id, url) => {
        const attrs = { 'data-click': 'click_openPdf' };
        if (url !== null) attrs['data-url'] = url;
        addButton(attrs).click();
        expect(window.open).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledTimes(1);
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test.each([['click_openVideo', 'VIDEO'], ['click_openImage', 'IMG']])('D3 %s with an allowed URL renders the modal', (token, tag) => {
        addButton({ 'data-click': token, 'data-url': 'HTTPS://Example.TEST/clip' }).click();
        expect(modal().style.display).toBe('flex');
        const child = mediaBox().firstElementChild;
        expect(child.tagName).toBe(tag);
        expect(child.getAttribute('src')).toBe('https://example.test/clip');
    });

    test.each(['click_openVideo', 'click_openImage'])('D4 %s with a refused URL touches nothing', (token) => {
        addButton({ 'data-click': token, 'data-url': 'javascript:alert(1)' }).click();
        expect(modal().style.display).toBe('');
        expect(mediaBox().innerHTML).toBe('');
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test('D5 missing openSafeUrl fails closed', () => {
        delete window.openSafeUrl;
        const b = addButton({ 'data-click': 'click_openPdf', 'data-url': OK_URL });
        expect(() => b.click()).not.toThrow();
        expect(window.open).not.toHaveBeenCalled();
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes('[URL Guard]') && c[1] === true)).toBe(true);
    });

    test('D6 missing openSafeMedia fails closed', () => {
        delete window.openSafeMedia;
        const b = addButton({ 'data-click': 'click_openImage', 'data-url': OK_URL });
        expect(() => b.click()).not.toThrow();
        expect(modal().style.display).toBe('');
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes('[URL Guard]') && c[1] === true)).toBe(true);
    });
});

// ---------------- 6.4 consumers: packerz ----------------
describe('packerz data-app-click consumers', () => {
    test('K1 openWindowBlank with an allowed URL', () => {
        addButton({ 'data-app-click': 'openWindowBlank', 'data-url': OK_URL }).click();
        expect(window.open).toHaveBeenCalledTimes(1);
        expect(window.open.mock.calls[0]).toEqual([OK_URL, '_blank']);
    });

    test.each(['javascript:alert(1)', 'http://example.test/a.pdf', 'https://user:pass@example.test/x'])('K2 openWindowBlank refuses %s', (url) => {
        addButton({ 'data-app-click': 'openWindowBlank', 'data-url': url }).click();
        expect(window.open).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test.each([['img', 'IMG'], ['vid', 'VIDEO'], ['iframe', 'IFRAME']])('K3 openMediaContext %s with an allowed URL', (type, tag) => {
        addButton({ 'data-app-click': 'openMediaContext', 'data-type': type, 'data-url': 'HTTPS://Example.TEST/m' }).click();
        expect(modal().style.display).toBe('flex');
        const child = mediaBox().firstElementChild;
        expect(child.tagName).toBe(tag);
        expect(child.getAttribute('src')).toBe('https://example.test/m');
    });

    test('K4 openMediaContext with a refused URL', () => {
        addButton({ 'data-app-click': 'openMediaContext', 'data-type': 'iframe', 'data-url': 'javascript:alert(1)' }).click();
        expect(modal().style.display).toBe('');
        expect(mediaBox().innerHTML).toBe('');
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test.each([['bogus'], [null]])('K5 openMediaContext with data-type %s', (type) => {
        const attrs = { 'data-app-click': 'openMediaContext', 'data-url': OK_URL };
        if (type !== null) attrs['data-type'] = type;
        addButton(attrs).click();
        expect(modal().style.display).toBe('');
        expect(window.showToast).not.toHaveBeenCalled();
        expect(window.sysLog).toHaveBeenCalledWith('[URL Guard] Unsupported media type', true);
    });

    test('K6 staged remote thumbnail opens the normalized href', () => {
        window.handleRemoteCaptureCompleteOnPC('https://example.test/p.jpg');
        const img = document.querySelector('#sopSnapshotStagedThumbnails img');
        expect(img).not.toBeNull();
        img.click();
        expect(window.open).toHaveBeenCalledTimes(1);
        expect(window.open.mock.calls[0]).toEqual(['https://example.test/p.jpg', '_blank']);
    });

    test('K7 refused remote URL: nothing staged, nothing opens', () => {
        const before = (window.remoteSessionUploadedUrls || []).length;
        const count = window.remoteStagedPhotosCount;
        window.handleRemoteCaptureCompleteOnPC('http://example.test/p.jpg');
        expect(document.querySelector('#sopSnapshotStagedThumbnails img')).toBeNull();
        expect((window.remoteSessionUploadedUrls || []).length).toBe(before);
        expect(window.remoteStagedPhotosCount).toBe(count);
        expect(window.open).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test('K8 missing openSafeUrl fails closed', () => {
        delete window.openSafeUrl;
        const b = addButton({ 'data-app-click': 'openWindowBlank', 'data-url': OK_URL });
        expect(() => b.click()).not.toThrow();
        expect(window.open).not.toHaveBeenCalled();
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes('[URL Guard]') && c[1] === true)).toBe(true);
    });

    test('K9 (D8b) remote capture with a missing guard helper stages nothing', () => {
        delete window.parseSafeMediaUrl;
        window.handleRemoteCaptureCompleteOnPC('https://example.test/p.jpg');
        expect(document.querySelector('#sopSnapshotStagedThumbnails img')).toBeNull();
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes('[URL Guard]') && c[1] === true)).toBe(true);
    });
});

// ---------------- D8c rich-text image token built with DOM APIs ----------------
describe('packerz rich-text image token (D8c)', () => {
    function armRichText(text, offset) {
        const ed = document.getElementById('richEditor');
        ed.textContent = text;
        const range = document.createRange();
        range.setStart(ed.firstChild, offset);
        range.collapse(true);
        window.activeSOPTextAreaId = 'richText';
        window.activeRichTextContainer = ed;
        window.activeRichTextRange = range;
        return ed;
    }

    test('RT1 inserts an img token at the caret with validated attributes', () => {
        const ed = armRichText('AB', 1);
        const onInput = jest.fn();
        ed.addEventListener('input', onInput);
        window.handleRemoteCaptureCompleteOnPC('https://example.test/p.jpg');
        const img = ed.querySelector('img');
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toBe('https://example.test/p.jpg');
        expect(img.getAttribute('data-url')).toBe('https://example.test/p.jpg');
        expect(img.getAttribute('data-click')).toBe('click_openImage');
        expect(ed.textContent).toBe('A\u00A0B');
        expect(ed.childNodes[1]).toBe(img);
        expect(onInput).toHaveBeenCalled();
        ed.removeEventListener('input', onInput);
    });

    test('RT2 a quote in the URL cannot break out into new attributes', () => {
        const ed = armRichText('AB', 2);
        window.handleRemoteCaptureCompleteOnPC('https://example.test/p.jpg"onerror="alert(1)');
        const img = ed.querySelector('img');
        expect(img).not.toBeNull();
        expect(img.hasAttribute('onerror')).toBe(false);
        expect(img.getAttribute('src')).not.toContain('"');
    });

    test('RT3 the token click opens the image via the guarded delegator', () => {
        const ed = armRichText('AB', 1);
        window.handleRemoteCaptureCompleteOnPC('https://example.test/p.jpg');
        ed.querySelector('img').click();
        expect(modal().style.display).toBe('flex');
        expect(mediaBox().firstElementChild.getAttribute('src')).toBe('https://example.test/p.jpg');
    });

    test('RT4 source no longer builds the token with execCommand insertHTML', () => {
        expect(read('assets/js/packerz-module.js')).not.toContain("execCommand('insertHTML'");
    });
});

// ---------------- production openMediaModal self-guard ----------------
describe('production openMediaModal self-guard', () => {
    test.each([['img', 'IMG'], ['vid', 'VIDEO'], ['iframe', 'IFRAME']])('PM1 %s allowed URL', (type, tag) => {
        window.openMediaModal('HTTPS://Example.TEST/m', type);
        expect(modal().style.display).toBe('flex');
        expect(mediaBox().children.length).toBe(1);
        expect(mediaBox().firstElementChild.tagName).toBe(tag);
        expect(mediaBox().firstElementChild.getAttribute('src')).toBe('https://example.test/m');
    });

    test.each([
        ['R1', 'javascript:alert(1)'],
        ['R5', 'data:text/html,<b>x</b>'],
        ['R9', 'http://example.test/a.pdf'],
        ['R13', 'https://user:pass@example.test/x'],
        ['null', null]
    ])('PM2 %s refused: container and modal untouched', (_id, url) => {
        mediaBox().innerHTML = '<span id="marker">keep</span>';
        window.openMediaModal(url, 'iframe');
        expect(document.getElementById('marker')).not.toBeNull();
        expect(modal().style.display).toBe('');
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
    });

    test.each(['bogus', undefined])('PM3 render type %s refused', (type) => {
        mediaBox().innerHTML = '<span id="marker">keep</span>';
        window.openMediaModal(OK_URL, type);
        expect(document.getElementById('marker')).not.toBeNull();
        expect(modal().style.display).toBe('');
        expect(window.sysLog).toHaveBeenCalledWith('[URL Guard] Unsupported media type', true);
    });

    test('PM4 missing parseSafeMediaUrl fails closed', () => {
        delete window.parseSafeMediaUrl;
        mediaBox().innerHTML = '<span id="marker">keep</span>';
        expect(() => window.openMediaModal(OK_URL, 'img')).not.toThrow();
        expect(document.getElementById('marker')).not.toBeNull();
        expect(modal().style.display).toBe('');
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes('[URL Guard]') && c[1] === true)).toBe(true);
    });

    test('PM5 closeMediaModal still hides and empties after a successful open', () => {
        window.openMediaModal(OK_URL, 'img');
        window.closeMediaModal();
        expect(modal().style.display).toBe('none');
        expect(mediaBox().innerHTML).toBe('');
    });
});

// ---------------- D8a SOP editor save path ----------------
describe('saveMasterSOP attachment URL guard (D8a)', () => {
    let upsert;

    function buildEditor(urls) {
        const area = document.getElementById('sopMasterEditorArea');
        area.innerHTML = '';
        const row = document.createElement('div');
        row.className = 'sop-step-row';
        const rich = document.createElement('div');
        rich.className = 'sop-text-rich';
        rich.textContent = 'Step one';
        row.appendChild(rich);
        urls.forEach((u) => {
            const mr = document.createElement('div');
            mr.className = 'media-row';
            const sel = document.createElement('select');
            sel.className = 'm-type';
            const opt = document.createElement('option');
            opt.value = 'doc'; opt.selected = true;
            sel.appendChild(opt);
            const inp = document.createElement('input');
            inp.className = 'm-url';
            inp.value = u;
            mr.appendChild(sel);
            mr.appendChild(inp);
            row.appendChild(mr);
        });
        area.appendChild(row);
        return area;
    }

    beforeEach(() => {
        upsert = jest.fn(async () => ({ error: null }));
        window.supabaseClient = { from: jest.fn(() => ({ upsert })) };
        window.executeWithButtonAction = jest.fn(async (_id, _a, _b, cb) => cb());
        window.sopsDB = {};
        window.setMasterStatus = jest.fn();
    });

    test('SV1 a non-https attachment URL blocks the save: no mutex, no DB write, input focused', async () => {
        const area = buildEditor(['http://example.test/a.pdf']);
        await window.saveMasterSOP();
        expect(window.executeWithButtonAction).not.toHaveBeenCalled();
        expect(window.supabaseClient.from).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(REFUSAL, 'error');
        expect(document.activeElement).toBe(area.querySelector('.m-url'));
    });

    test('SV2 empty URL fields stay allowed; valid URLs are saved normalized', async () => {
        buildEditor(['', 'HTTPS://Example.TEST/a.pdf']);
        await window.saveMasterSOP();
        expect(window.executeWithButtonAction).toHaveBeenCalledTimes(1);
        expect(upsert).toHaveBeenCalledTimes(1);
        const saved = upsert.mock.calls[0][0].steps.steps[0].attachments;
        expect(saved).toEqual([{ type: 'doc', url: '' }, { type: 'doc', url: 'https://example.test/a.pdf' }]);
        expect(window.showToast).not.toHaveBeenCalled();
    });

    test('SV3 missing guard helper blocks a save that has a URL (fail closed)', async () => {
        delete window.parseSafeMediaUrl;
        buildEditor([OK_URL]);
        await window.saveMasterSOP();
        expect(window.executeWithButtonAction).not.toHaveBeenCalled();
        expect(window.supabaseClient.from).not.toHaveBeenCalled();
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes('[URL Guard]') && c[1] === true)).toBe(true);
    });
});

// ---------------- S1 source tripwire ----------------
describe('source tripwire', () => {
    const FILES = [
        'assets/js/neogleamz-engine.js',
        'assets/js/system-event-delegator.js',
        'assets/js/packerz-module.js',
        'assets/js/production-module.js'
    ];

    test.each(FILES)('S1 %s has no raw attribute-to-window.open path', (rel) => {
        const src = read(rel);
        expect(src).not.toContain('window.open(el.getAttribute');
        expect(src).not.toContain('window.open(btn.dataset.url');
        expect(src).not.toContain('window.open(imageUrl');
    });

    test('S1 production-module has no safeHTML ternary', () => {
        expect(read('assets/js/production-module.js')).not.toMatch(/window\.safeHTML\s*\?/);
    });

    test('S2 (D8b) the REMOTE_CAPTURE_COMPLETE broadcast validates before handing off', () => {
        const src = read('assets/js/packerz-module.js');
        const start = src.indexOf("event: 'REMOTE_CAPTURE_COMPLETE'");
        const end = src.indexOf("event: 'REMOTE_PHOTO_DELETE'");
        const block = src.slice(start, end);
        expect(start).toBeGreaterThan(-1);
        const guardAt = block.indexOf('parseSafeMediaUrl(payload.imageUrl)');
        expect(guardAt).toBeGreaterThan(-1);
        expect(guardAt).toBeLessThan(block.indexOf('handleRemoteCaptureCompleteOnPC('));
        expect(block).not.toContain('${payload.imageUrl}');
    });
});
