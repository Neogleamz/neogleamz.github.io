/**
 * @jest-environment jsdom
 *
 * fix/hub-bug-fixes pass 1, item 4 (Agent D) - Alias Manager barcode Enter-to-save and TIPZ click-away-save
 * move from dead inline handlers (onkeypress / onblur / onfocus) to delegator tokens, and the alias row/card
 * data-sku attribute is HTML-escaped (no backslash) on every button so SKUs with " or ' resolve exactly.
 *
 * Loads the REAL system-event-delegator.js, the REAL tipz-module.js, the real renderAliasManager() source
 * (sliced out of system-app-core.js, which is a closure and cannot be loaded whole) and the REAL
 * window.safeHTML (sliced out of neogleamz-engine.js) on top of the real dompurify package.
 * Plan: docs/plans/fix-hub-bug-fixes-pass1.md (Approach, item 4).
 */
const fs = require('fs');
const path = require('path');
const createDOMPurify = require('dompurify');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const CORE = read('assets/js/system-app-core.js');
const TIPZ = read('assets/js/tipz-module.js');
const ENGINE = read('assets/js/neogleamz-engine.js');

// --- real code slices ------------------------------------------------------------------------------
function sliceSafeHTML() {
    const start = ENGINE.indexOf('window.safeHTML = function');
    const end = ENGINE.indexOf('\n};', start);
    if (start < 0 || end < 0) throw new Error('safeHTML not found in neogleamz-engine.js');
    return ENGINE.slice(start, end + 3);
}

function sliceRenderAliasManager() {
    const start = CORE.indexOf('function renderAliasManager() {');
    const marker = 'list.innerHTML = window.safeHTML(h);';
    const markerAt = CORE.indexOf(marker, start);
    if (start < 0 || markerAt < 0) throw new Error('renderAliasManager not found in system-app-core.js');
    const end = CORE.indexOf('\n    }', markerAt);
    return CORE.slice(start, end + 6);
}

// Active-mappings branch of the template (rows + card header). The orphan tab is a different view.
const ACTIVE_BRANCH = CORE.slice(CORE.indexOf('// Group active mappings by internal recipe name'), CORE.indexOf('list.innerHTML = window.safeHTML(h);'));

const SKUS = [
    { sku: 'NG-1 plain', recipe: 'Recipe Plain' },
    { sku: 'NG-2 "quoted" 12in', recipe: 'Trail "Pro" Lytz' },
    { sku: "NG-3 it's", recipe: "Lytz's Best" },
    { sku: `NG-4 &amp; "x" 'y'`, recipe: 'R &lt; & "z"' },
];

function press(target, key, extra = {}) {
    const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
    target.dispatchEvent(ev);
    return ev;
}

function fire(target, type) {
    target.dispatchEvent(new window.FocusEvent(type, { bubbles: false }));
}

beforeAll(() => {
    window.DOMPurify = createDOMPurify(window);
    window.eval(sliceSafeHTML());
    window.sysLog = jest.fn();
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    window.eval(sliceRenderAliasManager() + '\nwindow.__renderAliasManager = renderAliasManager;');
    window.eval(TIPZ);
});

afterAll(() => {
    delete window.DOMPurify;
});

// ===================================================================================================
describe('real window.safeHTML keeps the new tokens and still strips hostile handlers', () => {
    test('data-keydown, data-blur, data-focus, data-id, data-sku, contenteditable survive', () => {
        const out = window.safeHTML('<input data-keydown="keydown_enter_saveAliasBarcode" data-sku="a&quot;b"><div contenteditable="true" data-blur="blur_saveTipzInline" data-focus="focus_tipzEditorHighlight" data-id="7"></div>');
        const box = document.createElement('div');
        box.innerHTML = out;
        const input = box.querySelector('input');
        const div = box.querySelector('div');
        expect(input.getAttribute('data-keydown')).toBe('keydown_enter_saveAliasBarcode');
        expect(input.getAttribute('data-sku')).toBe('a"b');
        expect(div.getAttribute('contenteditable')).toBe('true');
        expect(div.getAttribute('data-blur')).toBe('blur_saveTipzInline');
        expect(div.getAttribute('data-focus')).toBe('focus_tipzEditorHighlight');
        expect(div.getAttribute('data-id')).toBe('7');
    });

    test('a hostile onkeypress / onblur / onfocus is stripped', () => {
        const out = window.safeHTML('<input data-keydown="x" onkeypress="alert(1)"><div data-blur="y" onblur="alert(2)" onfocus="alert(3)"></div>');
        expect(out).not.toMatch(/onkeypress|onblur|onfocus|alert/);
        expect(out).toContain('data-keydown="x"');
        expect(out).toContain('data-blur="y"');
    });
});

// ===================================================================================================
describe('Alias Manager: Enter and every row/card button resolve the same SKU and input', () => {
    let list;
    let saveSpy;
    let removeSpy;
    let primarySpy;
    let expandSpy;

    function rows() {
        const inputs = Array.from(list.querySelectorAll('[data-keydown="keydown_enter_saveAliasBarcode"]'));
        return SKUS.map(({ sku, recipe }) => {
            const input = inputs.find((i) => i.getAttribute('data-sku') === sku);
            const row = input ? input.parentElement : null;
            return {
                sku,
                recipe,
                input,
                save: row && row.querySelector('[data-click="click_saveAliasBarcode"]'),
                unmap: input && input.parentElement.parentElement.querySelector('[data-click="click_removeAliasMapping"]'),
                link: input && input.parentElement.parentElement.querySelector('[data-click="click_togglePrimaryAliasMapping"]'),
                header: Array.from(list.querySelectorAll('[data-click="click_toggleAliasCardExpand"]')).find((h) => h.getAttribute('data-sku') === recipe),
            };
        });
    }

    beforeEach(() => {
        document.body.innerHTML = '<div id="aliasManagerList"></div>';
        list = document.getElementById('aliasManagerList');
        window.aliasDB = {};
        window.aliasMetadataDB = {};
        SKUS.forEach(({ sku, recipe }) => {
            window.aliasDB[sku] = recipe;
            window.aliasMetadataDB[sku] = { barcode_value: `BC "${sku.length}"` };
        });
        window.productsDB = {};
        SKUS.forEach(({ recipe }) => { window.productsDB[recipe] = {}; });
        window.expandedAliasSkus = new Set(SKUS.map((s) => s.recipe));
        window.getItemSKUValue = () => 'SKU-X';
        window.getItemBarcodeValue = () => 'BC-X';
        window.orphanSKUs = [];
        window.activeAliasManagerTab = 'active';
        window.sysLog = jest.fn();
        saveSpy = window.saveAliasBarcode = jest.fn();
        removeSpy = window.removeAliasMapping = jest.fn();
        primarySpy = window.togglePrimaryAliasMapping = jest.fn();
        expandSpy = window.toggleAliasCardExpand = jest.fn();
        window.__renderAliasManager();
    });

    test('every SKU (plain, double quote, apostrophe, markup) is read back exactly from all five data-sku sites', () => {
        const r = rows();
        r.forEach((row) => {
            expect(row.input).toBeTruthy();
            expect(row.save.getAttribute('data-sku')).toBe(row.sku);
            expect(row.unmap.getAttribute('data-sku')).toBe(row.sku);
            expect(row.link.getAttribute('data-sku')).toBe(row.sku);
            expect(row.header.getAttribute('data-sku')).toBe(row.recipe);
            expect(row.input.getAttribute('data-sku')).toBe(row.sku);
        });
        // no backslash was injected, and no stray attribute was created by a quote
        expect(list.innerHTML).not.toMatch(/data-sku="[^"]*\\/);
        expect(list.querySelectorAll('[data-sku]').length).toBe(SKUS.length * 5);
    });

    test('the existing barcode value (with a double quote) is not cut short in the input', () => {
        rows().forEach((row) => {
            expect(row.input.value).toBe(`BC "${row.sku.length}"`);
        });
    });

    test('there is no inline key handler on the input; it carries the token', () => {
        rows().forEach((row) => {
            expect(row.input.hasAttribute('onkeypress')).toBe(false);
            expect(row.input.getAttribute('data-keydown')).toBe('keydown_enter_saveAliasBarcode');
        });
    });

    test.each(SKUS.map((s) => [s.sku, s.recipe]))('Enter in the barcode box for %s calls saveAliasBarcode exactly once with preventDefault', (sku) => {
        const row = rows().find((x) => x.sku === sku);
        row.input.value = 'NEW-123';
        const ev = press(row.input, 'Enter');
        expect(ev.defaultPrevented).toBe(true);
        expect(saveSpy).toHaveBeenCalledTimes(1);
        expect(saveSpy.mock.calls[0][0]).toBe(sku);
        expect(saveSpy.mock.calls[0][1]).toBe('NEW-123');
        expect(saveSpy.mock.calls[0][2]).toBe(row.save); // the row's SAVE button (lock target)
    });

    test.each(SKUS.map((s) => [s.sku]))('SAVE click for %s reaches the same input and the same arguments as Enter', (sku) => {
        const row = rows().find((x) => x.sku === sku);
        row.input.value = 'CLICK-9';
        row.save.click();
        expect(saveSpy).toHaveBeenCalledTimes(1);
        expect(saveSpy).toHaveBeenCalledWith(sku, 'CLICK-9', row.save);
    });

    test.each(SKUS.map((s) => [s.sku]))('UNMAP and LINK clicks for %s pass the exact SKU; card header passes the exact recipe', (sku) => {
        const row = rows().find((x) => x.sku === sku);
        row.unmap.click();
        row.link.click();
        row.header.click();
        expect(removeSpy).toHaveBeenCalledWith(sku, row.unmap);
        expect(primarySpy).toHaveBeenCalledWith(sku, row.link);
        expect(expandSpy.mock.calls[0][0]).toBe(row.recipe);
    });

    test('a fast second Enter calls through again with the same button (the lock itself is executeWithButtonAction)', () => {
        const row = rows()[1];
        press(row.input, 'Enter');
        press(row.input, 'Enter');
        expect(saveSpy).toHaveBeenCalledTimes(2);
        expect(saveSpy.mock.calls[0][2]).toBe(row.save);
        expect(saveSpy.mock.calls[1][2]).toBe(row.save);
    });

    test.each(['a', 'Tab', 'Escape', '1', ' '])('key %s does nothing', (key) => {
        const ev = press(rows()[0].input, key);
        expect(ev.defaultPrevented).toBe(false);
        expect(saveSpy).not.toHaveBeenCalled();
    });

    test('Enter that confirms an IME composition does nothing', () => {
        const ev = press(rows()[0].input, 'Enter', { isComposing: true });
        expect(ev.defaultPrevented).toBe(false);
        expect(saveSpy).not.toHaveBeenCalled();
    });

    test('Enter outside a token element does nothing', () => {
        press(document.body, 'Enter');
        press(list, 'Enter');
        expect(saveSpy).not.toHaveBeenCalled();
    });

    test('a missing saveAliasBarcode is tolerated', () => {
        delete window.saveAliasBarcode;
        expect(() => press(rows()[0].input, 'Enter')).not.toThrow();
    });

    test('source: no inline on<event> attribute and every active-branch data-sku goes through the escape helper', () => {
        expect(CORE).not.toMatch(/\bonkeypress\s*=/);
        const sites = ACTIVE_BRANCH.match(/data-sku="[^"]*"/g) || [];
        expect(sites.length).toBe(5);
        sites.forEach((s) => expect(s).toMatch(/^data-sku="\$\{aliasAttrEsc\(/));
        expect(ACTIVE_BRANCH).not.toMatch(/replace\(\/'\/g,\s*"\\\\'"\)/);
    });
});

// ===================================================================================================
describe('TIPZ editor: click-away save and focus outline through tokens', () => {
    function tipRow(id, suggestion) {
        return { id, suggestion, status: 'Open', priority: 'Medium', created_at: '2026-01-01' };
    }

    async function renderTips(rowsData) {
        document.body.innerHTML = '<div id="tipzListContainer"></div>';
        window.supabaseClient = {
            from: () => ({ select: () => ({ order: async () => ({ data: rowsData, error: null }) }) }),
        };
        await window.fetchAndRenderTipz();
    }

    beforeEach(() => {
        window.sysLog = jest.fn();
    });

    test('rendered editor has the three tokens, data-id, contenteditable and no inline handlers', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const editor = document.getElementById('tip_editor_7');
        expect(editor).toBeTruthy();
        expect(editor.getAttribute('data-blur')).toBe('blur_saveTipzInline');
        expect(editor.getAttribute('data-focus')).toBe('focus_tipzEditorHighlight');
        expect(editor.getAttribute('data-id')).toBe('7');
        expect(editor.getAttribute('contenteditable')).toBe('true');
        expect(editor.hasAttribute('onblur')).toBe(false);
        expect(editor.hasAttribute('onfocus')).toBe(false);
    });

    test('blur calls saveTipzInline once with the numeric id', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const real = window.saveTipzInline;
        window.saveTipzInline = jest.fn();
        try {
            fire(document.getElementById('tip_editor_7'), 'blur');
            expect(window.saveTipzInline).toHaveBeenCalledTimes(1);
            expect(window.saveTipzInline).toHaveBeenCalledWith(7);
            expect(typeof window.saveTipzInline.mock.calls[0][0]).toBe('number');
        } finally {
            window.saveTipzInline = real;
        }
    });

    test('a non-number data-id calls nothing', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const real = window.saveTipzInline;
        window.saveTipzInline = jest.fn();
        try {
            const editor = document.getElementById('tip_editor_7');
            editor.setAttribute('data-id', 'abc');
            fire(editor, 'blur');
            editor.setAttribute('data-id', '');
            fire(editor, 'blur');
            expect(window.saveTipzInline).not.toHaveBeenCalled();
        } finally {
            window.saveTipzInline = real;
        }
    });

    test('a second blur while the save is still in flight does not write twice', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const real = window.saveTipzInline;
        let release;
        window.saveTipzInline = jest.fn(() => new Promise((res) => { release = res; }));
        try {
            const editor = document.getElementById('tip_editor_7');
            fire(editor, 'blur');
            fire(editor, 'blur');
            expect(window.saveTipzInline).toHaveBeenCalledTimes(1);
            release();
            await Promise.resolve();
            await Promise.resolve();
            fire(editor, 'blur');
            expect(window.saveTipzInline).toHaveBeenCalledTimes(2);
            release();
            await Promise.resolve();
            await Promise.resolve();
        } finally {
            window.saveTipzInline = real;
        }
    });

    test('a failing save releases the guard and is not an unhandled rejection', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const real = window.saveTipzInline;
        window.saveTipzInline = jest.fn(() => Promise.reject(new Error('boom')));
        const consoleSpy = jest.spyOn(window.console, 'error').mockImplementation(() => {});
        const globalSpy = jest.spyOn(globalThis.console, 'error').mockImplementation(() => {});
        try {
            const editor = document.getElementById('tip_editor_7');
            fire(editor, 'blur');
            await new Promise((r) => setTimeout(r, 0));
            fire(editor, 'blur');
            expect(window.saveTipzInline).toHaveBeenCalledTimes(2);
            await new Promise((r) => setTimeout(r, 0));
        } finally {
            window.saveTipzInline = real;
            consoleSpy.mockRestore();
            globalSpy.mockRestore();
        }
    });

    test('focus shows the outline on the wrapper; the real blur path with an unchanged tip clears it and writes nothing', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const update = jest.fn();
        window.supabaseClient = { from: () => ({ update }) };
        const editor = document.getElementById('tip_editor_7');
        fire(editor, 'focus');
        expect(editor.parentElement.style.border).toMatch(/1px solid/);
        expect(editor.parentElement.style.border).not.toMatch(/transparent/);
        fire(editor, 'blur');
        await Promise.resolve();
        expect(editor.parentElement.style.border).toMatch(/transparent/);
        expect(update).not.toHaveBeenCalled();
    });

    test('focus token calls focus_tipzEditorHighlight with the editor element', async () => {
        await renderTips([tipRow(7, 'hello')]);
        const real = window.focus_tipzEditorHighlight;
        window.focus_tipzEditorHighlight = jest.fn();
        try {
            const editor = document.getElementById('tip_editor_7');
            fire(editor, 'focus');
            expect(window.focus_tipzEditorHighlight).toHaveBeenCalledTimes(1);
            expect(window.focus_tipzEditorHighlight).toHaveBeenCalledWith(editor);
        } finally {
            window.focus_tipzEditorHighlight = real;
        }
    });

    test('source: tipz-module.js and system-app-core.js carry no onkeypress / onblur / onfocus attribute', () => {
        expect(TIPZ).not.toMatch(/\bon(keypress|blur|focus)\s*=/);
        expect(CORE).not.toMatch(/\bon(keypress|blur|focus)\s*=/);
    });
});
