/**
 * @jest-environment jsdom
 *
 * chore/backend-security-hardening Batch 5 - the label designer print routine (window.click_ldPrintState
 * in assets/js/label-designer.js) escapes interpolated label values in the print document.
 * Text values are written as text, numeric layout fields are coerced to numbers and keyword style fields
 * are limited to the values the designer offers.
 *
 * The golden master below is the exact document the routine wrote BEFORE the change, for a fixed input
 * with ordinary values (including an apostrophe and double quotes). It must stay byte-identical.
 * Loads the REAL label-designer.js; the barcode library, the SKU lookup and canvas export are stubs.
 * No copy of production logic lives in this file.
 * Plan: docs/plans/chore-backend-security-hardening-pass5.md (Step 5).
 */

const BARCODE_DATA_URL = 'data:image/png;base64,R09MREVO';

// Captured from the routine before the Batch 5 change, for the input built in beforeEach; one entry per line.
const GOLDEN = [
    "",
    "        <html><head>",
    "        <style>",
    "            @media print {",
    "                @page { size: 2.25in 1.25in; margin: 0; }",
    "                body { margin: 0; padding: 0; }",
    "            }",
    "            body { margin: 0; background: white; }",
    "            .ld-page { position: relative; width: 2.25in; height: 1.25in; overflow: hidden; page-break-after: always; }",
    "        </style>",
    "        </head><body>",
    "    <div class=\"ld-page\">",
    "                        <div style=\"position:absolute; left:0.1in; top:0.1in; width:1.5in; height:0.3in; font-size:14pt; font-weight:bold; text-align:center; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:center; overflow:hidden;\"><span>Men's Haloz Kit</span></div>",
    "                    ",
    "                            <div style=\"position:absolute; left:0.1in; top:0.4in; width:1.5in; height:0.5in; display:flex; flex-direction:column; justify-content:center; align-items:center;\">",
    "                                <img src=\"data:image/png;base64,R09MREVO\" style=\"width:100%; flex:1; min-height:0; object-fit:fill;\" />",
    "                                <div style=\"font-family:sans-serif; font-size:10pt; color:black; text-align:center; padding-top:2px;\">HALOZ-001</div>",
    "                            </div>",
    "                        ",
    "                        <div style=\"position:absolute; left:0.1in; top:0.95in; width:2in; height:0.2in; font-size:10pt; font-weight:normal; text-align:right; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:flex-end; overflow:hidden;\"><span>SKU: SKU-15</span></div>",
    "                    ",
    "                        <div style=\"position:absolute; left:0.05in; top:1.1in; width:1.2in; height:0.1in; font-size:6pt; font-weight:normal; text-align:left; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:flex-start; overflow:hidden;\"><span>Made by \"Neogleamz\"</span></div>",
    "                    </div><div class=\"ld-page\">",
    "                        <div style=\"position:absolute; left:0.1in; top:0.1in; width:1.5in; height:0.3in; font-size:14pt; font-weight:bold; text-align:center; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:center; overflow:hidden;\"><span>Men's Haloz Kit</span></div>",
    "                    ",
    "                            <div style=\"position:absolute; left:0.1in; top:0.4in; width:1.5in; height:0.5in; display:flex; flex-direction:column; justify-content:center; align-items:center;\">",
    "                                <img src=\"data:image/png;base64,R09MREVO\" style=\"width:100%; flex:1; min-height:0; object-fit:fill;\" />",
    "                                <div style=\"font-family:sans-serif; font-size:10pt; color:black; text-align:center; padding-top:2px;\">HALOZ-001</div>",
    "                            </div>",
    "                        ",
    "                        <div style=\"position:absolute; left:0.1in; top:0.95in; width:2in; height:0.2in; font-size:10pt; font-weight:normal; text-align:right; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:flex-end; overflow:hidden;\"><span>SKU: SKU-15</span></div>",
    "                    ",
    "                        <div style=\"position:absolute; left:0.05in; top:1.1in; width:1.2in; height:0.1in; font-size:6pt; font-weight:normal; text-align:left; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:flex-start; overflow:hidden;\"><span>Made by \"Neogleamz\"</span></div>",
    "                    </div><div class=\"ld-page\">",
    "                        <div style=\"position:absolute; left:0.1in; top:0.1in; width:1.5in; height:0.3in; font-size:14pt; font-weight:bold; text-align:center; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:center; overflow:hidden;\"><span>Trail Lytz</span></div>",
    "                    ",
    "                            <div style=\"position:absolute; left:0.1in; top:0.4in; width:1.5in; height:0.5in; display:flex; flex-direction:column; justify-content:center; align-items:center;\">",
    "                                <img src=\"data:image/png;base64,R09MREVO\" style=\"width:100%; flex:1; min-height:0; object-fit:fill;\" />",
    "                                <div style=\"font-family:sans-serif; font-size:10pt; color:black; text-align:center; padding-top:2px;\">TRAIL-7</div>",
    "                            </div>",
    "                        ",
    "                        <div style=\"position:absolute; left:0.1in; top:0.95in; width:2in; height:0.2in; font-size:10pt; font-weight:normal; text-align:right; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:flex-end; overflow:hidden;\"><span>SKU: SKU-10</span></div>",
    "                    ",
    "                        <div style=\"position:absolute; left:0.05in; top:1.1in; width:1.2in; height:0.1in; font-size:6pt; font-weight:normal; text-align:left; font-family:sans-serif; color:black; display:flex; align-items:center; justify-content:flex-start; overflow:hidden;\"><span>Made by \"Neogleamz\"</span></div>",
    "                    </div></body></html>",
].join('\n');

function standardElements() {
    return [
        { id: 'el_1', type: 'text', x: 0.1, y: 0.1, width: 1.5, height: 0.3, value: '{{PRODUCT_NAME}}', fontSize: 14, fontWeight: 'bold', textAlign: 'center' },
        { id: 'el_2', type: 'barcode', x: 0.1, y: 0.4, width: 1.5, height: 0.5, value: '{{BARCODE}}', fontSize: 10 },
        { id: 'el_3', type: 'text', x: 0.1, y: 0.95, width: 2, height: 0.2, value: 'SKU: {{SKU}}', fontSize: 10, fontWeight: 'normal', textAlign: 'right' },
        { id: 'el_4', type: 'text', x: 0.05, y: 1.1, width: 1.2, height: 0.1, value: 'Made by "Neogleamz"', fontSize: 6, fontWeight: 'normal', textAlign: 'left' },
    ];
}

function standardQueue() {
    return [
        { name: "Men's Haloz Kit", slug: 'HALOZ-001', qty: 2 },
        { name: 'Trail Lytz', slug: 'TRAIL-7', qty: 1 },
    ];
}

let iframeDoc;
let written;
let originalToDataURL;

beforeAll(() => {
    // Fake timers: the load-time template fetch and the print dialog timer never fire.
    jest.useFakeTimers();
    originalToDataURL = window.HTMLCanvasElement.prototype.toDataURL;
    window.HTMLCanvasElement.prototype.toDataURL = () => BARCODE_DATA_URL;
    window.safeHTML = (h) => h;
    require('../assets/js/label-designer.js');

    const iframe = document.createElement('iframe');
    iframe.id = 'ldPrintEngineIframe';
    document.body.appendChild(iframe);
    iframeDoc = iframe.contentWindow.document;
    jest.spyOn(iframeDoc, 'open').mockImplementation(() => iframeDoc);
    jest.spyOn(iframeDoc, 'close').mockImplementation(() => {});
    jest.spyOn(iframeDoc, 'write').mockImplementation((s) => { written.push(s); });
});

afterAll(() => {
    window.HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
    jest.useRealTimers();
});

beforeEach(() => {
    written = [];
    window.bwipjs = { toCanvas: jest.fn() };
    window.getItemSKUValue = jest.fn((name) => `SKU-${name.length}`);
    window.ldState.widthIn = 2.25;
    window.ldState.heightIn = 1.25;
    window.ldState.elements = standardElements();
    window.barcodzSpoolQueue = standardQueue();
});

function print() {
    window.click_ldPrintState();
    expect(written).toHaveLength(1);
    const html = written[0];
    const parsed = new window.DOMParser().parseFromString(html, 'text/html');
    return { html, parsed };
}

describe('label print document: golden master', () => {
    test('the golden master was captured (non-empty)', () => {
        expect(GOLDEN.length).toBeGreaterThan(1000);
    });

    test('ordinary values produce a byte-identical document', () => {
        const { html } = print();
        expect(html).toBe(GOLDEN);
    });
});

describe('label print document: escapes interpolated label values', () => {
    const NAME = '<img src=x id="ldProbeName">A & B <b>bold</b>';
    const SKU = '<i id="ldProbeSku">s</i>';
    const SLUG = '<u id="ldProbeSlug">1</u>';
    const STATIC_TEXT = '<svg id="ldProbeText"></svg>Note';

    test('markup characters in product name, SKU, barcode caption and template text are written as text', () => {
        window.barcodzSpoolQueue = [{ name: NAME, slug: SLUG, qty: 1 }];
        window.getItemSKUValue = jest.fn(() => SKU);
        window.ldState.elements[3].value = STATIC_TEXT;
        const { parsed } = print();

        expect(parsed.querySelector('#ldProbeName, #ldProbeSku, #ldProbeSlug, #ldProbeText, b, i, u, svg')).toBeNull();
        const images = [...parsed.querySelectorAll('img')];
        expect(images.map((img) => img.getAttribute('src'))).toEqual([BARCODE_DATA_URL]);

        const spans = [...parsed.querySelectorAll('.ld-page span')].map((s) => s.textContent);
        expect(spans).toEqual([NAME, `SKU: ${SKU}`, STATIC_TEXT]);
        const caption = parsed.querySelector('.ld-page img').nextElementSibling;
        expect(caption.textContent).toBe(SLUG);
        // The barcode library still receives the raw value (it draws pixels, not markup).
        expect(window.bwipjs.toCanvas.mock.calls[0][1].text).toBe(SLUG);
    });

    test('a non-numeric layout field falls back to a number and cannot add style declarations', () => {
        const el = window.ldState.elements[0];
        el.x = '1in;background:url(https://example.test/a.png)';
        el.y = '0.5';
        el.width = '1in"><b id="ldProbeWidth">';
        el.fontSize = '10pt;color:red';
        window.ldState.widthIn = '2in;}</style><b id="ldProbePage">';
        const { html, parsed } = print();

        expect(html).not.toContain('background:url');
        expect(html).not.toContain('color:red');
        expect(parsed.querySelector('#ldProbeWidth, #ldProbePage, b')).toBeNull();
        const style = parsed.querySelector('.ld-page div').getAttribute('style');
        expect(style).toContain('left:0in;');
        expect(style).toContain('top:0.5in;');
        expect(style).toContain('width:0in;');
        expect(style).toContain('font-size:10pt;');
        expect(html).toContain('@page { size: 2.25in 1.25in; margin: 0; }');
        expect(html).toContain('.ld-page { position: relative; width: 2.25in; height: 1.25in;');
    });

    test('a keyword field outside the allow-list falls back to its default', () => {
        const el = window.ldState.elements[0];
        el.fontWeight = 'bold;background:red';
        el.textAlign = 'center;background:red';
        const { html, parsed } = print();

        expect(html).not.toContain('background:red');
        const style = parsed.querySelector('.ld-page div').getAttribute('style');
        expect(style).toContain('font-weight:normal;');
        expect(style).toContain('text-align:left;');
        expect(style).toContain('justify-content:flex-start;');
    });

    test('allowed keyword values pass through unchanged', () => {
        const el = window.ldState.elements[0];
        el.fontWeight = '700';
        el.textAlign = 'right';
        const { parsed } = print();
        const style = parsed.querySelector('.ld-page div').getAttribute('style');
        expect(style).toContain('font-weight:700;');
        expect(style).toContain('text-align:right;');
        expect(style).toContain('justify-content:flex-end;');
    });
});

// --- Hub bug fixes pass 1, item 5: replacement-pattern text and the print quantity -------------------
// A product name, SKU or barcode that contains "$&", "$'", a back-tick-dollar pair or "$1" must print
// exactly as typed (String.replace treats those as special unless a replacer function is used), and the
// spool quantity is coerced to a whole number from 0 to 500.

const TRICKY = [
    { label: '$&', value: 'Pro $& Kit' },
    { label: "$'", value: "Pro $' Kit" },
    { label: '`$ (back-tick dollar)', value: 'Pro $`' + ' Kit' },
    { label: '$1', value: 'Pro $1 Kit' },
];

function pageCount(html) {
    return (html.match(/class="ld-page"/g) || []).length;
}

describe('label print document: replacement-pattern text prints literally', () => {
    test.each(TRICKY)('print: product name, SKU and barcode containing $label stay literal', ({ value }) => {
        window.barcodzSpoolQueue = [{ name: value, slug: value, qty: 1 }];
        window.getItemSKUValue = jest.fn(() => value);
        const { parsed } = print();

        const spans = [...parsed.querySelectorAll('.ld-page span')].map((s) => s.textContent);
        expect(spans).toEqual([value, `SKU: ${value}`, 'Made by "Neogleamz"']);
        const caption = parsed.querySelector('.ld-page img').nextElementSibling;
        expect(caption.textContent).toBe(value);
        expect(window.bwipjs.toCanvas.mock.calls[0][1].text).toBe(value);
    });

    test.each(TRICKY)('preview: product name, SKU and barcode containing $label stay literal', ({ value }) => {
        document.body.insertAdjacentHTML('beforeend', '<div id="ldCanvas"></div>');
        try {
            window.barcodzSpoolQueue = [{ name: value, slug: value, qty: 1 }];
            window.getItemSKUValue = jest.fn(() => value);
            window.ldState.previewSlug = value;
            window.ldState.selectedId = null;
            window.ldState.elements = [
                { id: 'el_a', type: 'text', x: 0.1, y: 0.1, width: 1.5, height: 0.3, value: '{{PRODUCT_NAME}}', fontSize: 14, fontWeight: 'bold', textAlign: 'center' },
                { id: 'el_b', type: 'text', x: 0.1, y: 0.5, width: 1.5, height: 0.3, value: 'SKU: {{SKU}}', fontSize: 10, fontWeight: 'normal', textAlign: 'left' },
            ];
            window.click_ldAddBarcode();
            const canvas = document.getElementById('ldCanvas');
            const spans = [...canvas.querySelectorAll('span')].map((s) => s.textContent);
            expect(spans).toEqual([value, `SKU: ${value}`]);
            const caption = canvas.querySelector('canvas').nextElementSibling;
            expect(caption.textContent).toBe(value);
            expect(window.bwipjs.toCanvas.mock.calls[0][1].text).toBe(value);
        } finally {
            window.ldState.previewSlug = null;
            document.getElementById('ldCanvas').remove();
        }
    });
});

describe('label print document: quantity is a whole number from 0 to 500', () => {
    beforeEach(() => {
        window.setMasterStatus = jest.fn();
        window.ldState.elements = [window.ldState.elements[0]];
    });
    afterEach(() => {
        delete window.setMasterStatus;
    });

    test.each([
        ['3', 3],
        [3, 3],
        [-1, 0],
        ['abc', 0],
        ['', 0],
        [null, 0],
        [undefined, 0],
        [2.7, 2],
        ['2.7', 2],
        [NaN, 0],
        [500, 500],
    ])('quantity %p prints %p pages', (qty, expected) => {
        window.barcodzSpoolQueue = [{ name: 'Trail Lytz', slug: 'TRAIL-7', qty }];
        if (expected === 0) {
            // Nothing to print: the routine still writes one (empty) document, with no pages in it.
            const { html } = print();
            expect(pageCount(html)).toBe(0);
        } else {
            const { html } = print();
            expect(pageCount(html)).toBe(expected);
        }
        expect(window.setMasterStatus).not.toHaveBeenCalled();
    });

    test('a huge quantity is capped at 500 and the status bar says so', () => {
        window.barcodzSpoolQueue = [{ name: 'Trail Lytz', slug: 'TRAIL-7', qty: 1e9 }];
        const { html } = print();
        expect(pageCount(html)).toBe(500);
        expect(window.setMasterStatus).toHaveBeenCalledTimes(1);
        const [msg, cls] = window.setMasterStatus.mock.calls[0];
        expect(msg).toContain('500');
        expect(msg.toLowerCase()).toContain('capped');
        expect(cls).toBe('mod-error');
    });

    test('600 is capped to 500; two items add up and only the capped one is cut', () => {
        window.barcodzSpoolQueue = [
            { name: 'A', slug: 'A-1', qty: 600 },
            { name: 'B', slug: 'B-1', qty: '2' },
        ];
        const { html } = print();
        expect(pageCount(html)).toBe(502);
        expect(window.setMasterStatus).toHaveBeenCalledTimes(1);
    });

    test('the print-verification pop-up carries the capped sentence and the real total', () => {
        window.click_confirmPrintSuccess = jest.fn();
        const iframe = document.getElementById('ldPrintEngineIframe');
        iframe.contentWindow.print = jest.fn();
        jest.clearAllTimers();
        try {
            window.barcodzSpoolQueue = [{ name: 'Trail Lytz', slug: 'TRAIL-7', qty: 600 }];
            print();
            jest.advanceTimersByTime(4000);
            const modal = document.getElementById('printConfirmModal');
            expect(modal).not.toBeNull();
            expect(modal.textContent).toContain('500');
            expect(modal.textContent.toLowerCase()).toContain('capped');
            expect(modal.querySelector('[data-total]').getAttribute('data-total')).toBe('500');
        } finally {
            const modal = document.getElementById('printConfirmModal');
            if (modal) modal.remove();
            delete window.click_confirmPrintSuccess;
            jest.clearAllTimers();
        }
    });

    test('the pop-up has no capped sentence when nothing was capped', () => {
        window.click_confirmPrintSuccess = jest.fn();
        const iframe = document.getElementById('ldPrintEngineIframe');
        iframe.contentWindow.print = jest.fn();
        jest.clearAllTimers();
        try {
            window.barcodzSpoolQueue = [{ name: 'Trail Lytz', slug: 'TRAIL-7', qty: 3 }];
            print();
            jest.advanceTimersByTime(4000);
            const modal = document.getElementById('printConfirmModal');
            expect(modal).not.toBeNull();
            expect(modal.textContent.toLowerCase()).not.toContain('capped');
            expect(modal.querySelector('[data-total]').getAttribute('data-total')).toBe('3');
        } finally {
            const modal = document.getElementById('printConfirmModal');
            if (modal) modal.remove();
            delete window.click_confirmPrintSuccess;
            jest.clearAllTimers();
        }
    });
});
