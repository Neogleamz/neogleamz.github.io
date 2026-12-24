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
