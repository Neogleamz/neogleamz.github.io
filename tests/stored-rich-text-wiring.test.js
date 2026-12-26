/**
 * @jest-environment jsdom
 *
 * fix/hub-followups item 2 (production-module.js call sites).
 * Stored SOP text is passed through the stricter stored-rich-text sanitizer (window.safeStoredHTML) BEFORE it is
 * embedded in a template: the SOP row editor, the SOP step viewer in the work-order pane, the checklist / telemetry
 * line parser (raw line first, then parse, so the parser's own tokens still work) and the SOP print window.
 * If the stricter sanitizer is missing the text is shown as plain text (fail closed), never raw.
 *
 * Loads the REAL engine (with the real DOMPurify) and the REAL production-module.js.
 * Plan: docs/plans/fix-hub-followups.md (Agent P).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// Stored text carrying action attributes next to legitimate editor formatting.
const STORED = '<b>Bold</b> <img src="https://e.test/p.png" data-click="click_exampleAction"> ' +
    '<span data-blur="blur_exampleAction" contenteditable="true" tabindex="0">edit me</span> ' +
    '<img src="https://e.test/z.png" data-click="click_openImage" data-url="https://e.test/z.png">';

const FIXTURE = `
    <div id="woMainArea"></div><div id="woTitle"></div><div id="woQtyTarget"></div><div id="woBadge"></div>
    <span id="woStartTime"></span><span id="woEndTime"></span>
    <button id="pipe-Queued"></button><button id="pipe-Picking"></button><button id="pipe-Production"></button><button id="pipe-Completed"></button>
    <div id="sect-Queued"></div><div id="sect-Picking"></div><div id="sect-Production"></div><div id="sect-Completed"></div>
    <div id="woPickList"></div><div id="woSOPList"></div><div id="inlineSaveContainer"></div>
    <div id="host"></div>`;

let realStored;

const mount = (html) => {
    const host = document.getElementById('host');
    host.innerHTML = window.safeHTML(html);
    return host;
};

// Action attributes that must never survive from stored text.
const actionLeft = (root) => root.querySelectorAll('[data-click="click_exampleAction"], [data-blur], [tabindex]').length;

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;
    window.sysLog = jest.fn();
    window.setMasterStatus = jest.fn();
    window._pipelineTimerInterval = 1; // no live timer in tests
    require('../assets/js/neogleamz-engine.js');
    realStored = window.safeStoredHTML;
    window.eval(read('assets/js/production-module.js'));
});

afterAll(() => {
    delete window.DOMPurify;
    delete global.DOMPurify;
});

beforeEach(() => {
    document.body.innerHTML = FIXTURE;
    window.sysLog = jest.fn();
    window.safeStoredHTML = realStored;
    window.sopsDB = {};
    window.productsDB = {};
    window.isSubassemblyDB = {};
    window.catalogCache = {};
    window.activePrintContext = null;
    window.activePrintTargetOverride = null;
    localStorage.clear();
});

const inProductionWO = () => ({ wo_id: 'WO-1', product_name: 'Haloz', qty: 1, status: 'In Production', label: null, routing: {}, wip_state: {} });

describe('wiring: each site passes the stored string to window.safeStoredHTML and embeds its result', () => {
    const marker = () => jest.fn(() => '<em class="stored-clean">CLEAN</em>');

    test('SOP row editor', () => {
        window.safeStoredHTML = marker();
        const host = mount(window.generateEditableSOPRow({ text: STORED }, 0, 'Haloz', 'batches'));
        expect(window.safeStoredHTML).toHaveBeenCalledWith(STORED);
        const rich = host.querySelector('.sop-text-rich');
        expect(rich.querySelector('em.stored-clean')).not.toBeNull();
        expect(rich.innerHTML).not.toContain('edit me');
    });

    test('SOP step viewer (work-order pane)', () => {
        window.safeStoredHTML = marker();
        const wo = inProductionWO();
        window.workOrdersDB = [wo];
        window.currentWO = wo;
        window.sopsDB = { Haloz: { steps: [{ text: STORED, attachments: [] }], qaChecks: [] } };
        window.renderActiveWO('WO-1');
        expect(window.safeStoredHTML).toHaveBeenCalledWith(STORED);
        const list = document.getElementById('woSOPList');
        expect(list.querySelector('.chk-text em.stored-clean')).not.toBeNull();
        expect(list.innerHTML).not.toContain('edit me');
    });

    test('checklist / telemetry line parser sanitizes the raw line before parsing', () => {
        window.safeStoredHTML = jest.fn((s) => s.replace(/ data-click="click_exampleAction"/g, ''));
        const line = '- <img src="https://e.test/p.png" data-click="click_exampleAction">Check [INPUT]';
        const out = window.parseProductionTelemetryLine(line, 3);
        expect(window.safeStoredHTML).toHaveBeenCalledWith(line);
        expect(out).not.toContain('click_exampleAction');
        expect(out).toContain('<input type="text"');
    });

    test('print window: checklist lines, rich-text steps and the product rich text', () => {
        window.safeStoredHTML = jest.fn((s) => String(s).replace(/ data-click="click_exampleAction"/g, ''));
        const written = printFull();
        expect(window.safeStoredHTML).toHaveBeenCalledWith('- ' + STORED);
        expect(window.safeStoredHTML).toHaveBeenCalledWith(STORED);
        expect(written).not.toContain('click_exampleAction');
    });
});

function printFull() {
    const wo = inProductionWO();
    window.currentWO = wo;
    window.workOrdersDB = [wo];
    window.sopsDB = { Haloz: { steps: [{ text: STORED }], qaChecks: ['- ' + STORED] } };
    window.productsDB = { Haloz: { sop_richtext: STORED } };
    const doc = { write: jest.fn(), close: jest.fn() };
    window.open = jest.fn(() => ({ document: doc, print: jest.fn() }));
    window.executeSopPrint('full');
    expect(doc.write).toHaveBeenCalledTimes(1);
    return doc.write.mock.calls[0][0];
}

describe('end to end with the real stricter sanitizer', () => {
    test('the engine exposes window.safeStoredHTML', () => {
        expect(typeof realStored).toBe('function');
    });

    test('SOP row editor: no action attribute survives; formatting and the zoom image stay', () => {
        const host = mount(window.generateEditableSOPRow({ text: STORED }, 0, 'Haloz', 'batches'));
        const rich = host.querySelector('.sop-text-rich');
        expect(actionLeft(rich)).toBe(0);
        expect(rich.querySelectorAll('[contenteditable]').length).toBe(0);
        expect(rich.querySelector('b').textContent).toBe('Bold');
        expect(rich.querySelector('img[data-click="click_openImage"]')).not.toBeNull();
        // the row's own editor controls are untouched
        expect(rich.getAttribute('contenteditable')).toBe('true');
        expect(host.querySelector('[data-click="click_addSOPRow"]')).not.toBeNull();
    });

    test('SOP step viewer: no action attribute survives in the step text or the checklist lines', () => {
        const wo = inProductionWO();
        window.workOrdersDB = [wo];
        window.currentWO = wo;
        window.sopsDB = { Haloz: {
            steps: [{ text: STORED, attachments: [] }],
            qaChecks: ['- ' + STORED, '> <span data-click="click_exampleAction">sub note</span>', '[IMG:https://e.test/q.png]']
        } };
        window.renderActiveWO('WO-1');
        const list = document.getElementById('woSOPList');
        expect(actionLeft(list)).toBe(0);
        expect(list.querySelectorAll('.chk-text [contenteditable]').length).toBe(0);
        expect(list.querySelector('.chk-text b').textContent).toBe('Bold');
        // the parser's own token for a standalone image still renders with its zoom behaviour
        expect(list.querySelector('img[src="https://e.test/q.png"][data-click="click_openImage"]')).not.toBeNull();
        expect(list.textContent).toContain('sub note');
    });

    test('line parser: its own tokens still work after the raw line is sanitized', () => {
        const P = window.parseProductionTelemetryLine;
        const checkbox = P('- <img src="https://e.test/p.png" data-click="click_exampleAction">Check [INPUT] [BARCODE:AB-1]', 2);
        expect(checkbox).not.toContain('click_exampleAction');
        expect(checkbox).toContain('<input type="text"');
        expect(checkbox).toContain('class="sop-barcode-svg"');
        expect(checkbox).toContain('data-value="AB-1"');

        const sub = P('> <b>sub</b> text', 1);
        expect(sub).toContain('padding-left:4px'); // the "> " sub-line branch is still chosen
        expect(sub).toContain('<b>sub</b>');

        expect(P('# Header <span data-click="click_exampleAction">x</span>', 0)).toContain('color:#10b981');
        expect(P('# Header <span data-click="click_exampleAction">x</span>', 0)).not.toContain('click_exampleAction');
        expect(P('[IMG:https://e.test/a.png]', 0)).toContain('data-click="click_openImage"');
        expect(P('[CAMERA] Box photo', 4)).toContain('data-click="click_workerTakePhoto"');
        expect(P('[INPUT] Serial', 5)).toContain('Serial');
        expect(P('[QR:ABC]', 6)).toContain('class="sop-qr-canvas"');
    });

    test('line parser: a quote inside a marker value cannot add an attribute to the generated element', () => {
        const P = window.parseProductionTelemetryLine;
        const lines = [
            '[IMG:https://e.test/a.png" data-click="click_exampleAction" x="]',
            '- step [IMG:https://e.test/a.png" data-click="click_exampleAction" x="]',
            '- step [PDF:https://e.test/a.pdf" data-click="click_exampleAction" x="]',
            '- step [VID:https://e.test/a.mp4" data-click="click_exampleAction" x="]',
            '[BARCODE:AB" data-click="click_exampleAction" x="]',
            '- step [BARCODE:AB" data-click="click_exampleAction" x="]',
            '[QR:AB" data-click="click_exampleAction" x="]',
            '- step [QR:AB" data-click="click_exampleAction" x="]',
            '[CAMERA] Box" data-click="click_exampleAction" x="',
            '# head [IMG:https://e.test/a.png" data-app-click="exampleAction" x="]'
        ];
        lines.forEach((line, i) => {
            const host = mount(P(line, i));
            expect(host.querySelectorAll('[data-click="click_exampleAction"], [data-app-click="exampleAction"], [x]').length).toBe(0);
        });
        // marker text kept inside a stored attribute (title, alt, link) is not expanded into a control
        ['<span title="[PDF:https://e.test/x]">t</span>', '<img src="https://e.test/a.png" alt="[VID:https://e.test/v.mp4]">',
            '<a href="https://e.test/[IMG:https://e.test/i.png]">l</a>'].forEach((stored, i) => {
            const host = mount(P('- ' + stored, i));
            expect(host.querySelectorAll('[data-click="click_openPdf"], [data-click="click_openVideo"], [data-click="click_openImage"]').length).toBe(0);
        });
        // values with quotes still reach the element as plain attribute text
        const bc = mount(P('[BARCODE:A"B]', 0)).querySelector('svg.sop-barcode-svg');
        expect(bc.getAttribute('data-value')).toBe('A"B');
        // a clean marker still works
        expect(mount(P('[IMG:https://e.test/a.png]', 0)).querySelector('img[data-click="click_openImage"][data-url="https://e.test/a.png"]')).not.toBeNull();
    });

    test('print window: no action attribute survives in the written document', () => {
        const written = printFull();
        const doc = new window.DOMParser().parseFromString(written, 'text/html');
        expect(actionLeft(doc)).toBe(0);
        expect(doc.querySelectorAll('[contenteditable]').length).toBe(0);
        expect(doc.querySelector('b').textContent).toBe('Bold');
    });
});

describe('fail closed: without window.safeStoredHTML the stored text is plain text, never raw', () => {
    beforeEach(() => { delete window.safeStoredHTML; });

    test('SOP row editor', () => {
        const host = mount(window.generateEditableSOPRow({ text: STORED }, 0, 'Haloz', 'batches'));
        const rich = host.querySelector('.sop-text-rich');
        expect(rich.querySelector('b, img, span')).toBeNull();
        expect(rich.textContent).toContain('<b>Bold</b>');
    });

    test('SOP step viewer', () => {
        const wo = inProductionWO();
        window.workOrdersDB = [wo];
        window.currentWO = wo;
        window.sopsDB = { Haloz: { steps: [{ text: STORED, attachments: [] }], qaChecks: [] } };
        window.renderActiveWO('WO-1');
        const text = document.querySelector('#woSOPList .chk-text');
        expect(text.querySelector('b')).toBeNull();
        expect(actionLeft(document.getElementById('woSOPList'))).toBe(0);
        expect(text.textContent).toContain('<b>Bold</b>');
    });

    test('line parser keeps its tokens and shows stored markup as text', () => {
        const out = window.parseProductionTelemetryLine('> <b>x</b> [INPUT]', 0);
        expect(out).toContain('padding-left:4px');
        expect(out).toContain('&lt;b&gt;x&lt;/b&gt;');
        expect(out).toContain('<input type="text"');
    });

    test('print window', () => {
        const written = printFull();
        const doc = new window.DOMParser().parseFromString(written, 'text/html');
        expect(actionLeft(doc)).toBe(0);
        expect(doc.querySelector('b')).toBeNull();
    });
});
