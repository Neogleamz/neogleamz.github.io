/**
 * @jest-environment jsdom
 *
 * fix/hub-followups item 2 - stricter sanitizer for database-sourced rich text.
 *
 * Rich text saved by the Tipz and SOP editors is stored in the database and later rendered inside app
 * templates. Stored text needs a stricter sanitizer than the shared window.safeHTML, which stays unchanged
 * for the app's own templates.
 * window.safeStoredHTML(html) is a separate, explicitly configured sanitizer for that stored text: it keeps
 * the formatting the editors produce and the one legitimate image pattern (an image whose src and
 * data-url are the same validated https address, with data-click="click_openImage"), and removes
 * everything that can act on click, focus, change, input or edit.
 *
 * Loads the REAL engine on top of the REAL dompurify package, the REAL packerz-module.js and the REAL
 * tipz-module.js. print-module.js is pinned at source level (its render path needs the whole Hub).
 * No copy of production logic lives in this file.
 * Plan: docs/plans/fix-hub-followups.md (Item 2 design, Agent S).
 */
const fs = require('fs');
const path = require('path');
const createDOMPurify = require('dompurify');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const IMG = 'https://cdn.example.test/sop/step-1.png';

/** Parses sanitizer output into an inert container for structural assertions. */
function parse(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    return tpl.content;
}

// ---------------------------------------------------------------- mocked Supabase client
let tableData = {};
function makeQuery(table) {
    const self = {
        select() { return self; },
        eq() { return self; },
        order() { return self; },
        then(resolve, reject) {
            const row = tableData[table];
            const result = typeof row === 'function' ? row() : { data: row || [], error: null };
            return Promise.resolve(result).then(resolve, reject);
        }
    };
    return self;
}
const mockClient = { from: jest.fn((table) => makeQuery(table)) };

beforeAll(() => {
    window.DOMPurify = createDOMPurify(window);
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.aliasDB = {};
    window.aliasMetadataDB = {};
    window.uuidMap = {};
    window.supabaseClient = mockClient;
    window.getItemBarcodeValue = () => 'NGZ-ITEM-1';
    window.buildUnifiedSopLayoutHTML = () =>
        '<div id="sopViewerBody"></div><div id="sopViewerQAList"></div><button id="btnSopSignoff">SIGN OFF</button>';
    require('../assets/js/neogleamz-engine.js');
    window.isPackerzListenerBound = false;
    window.eval(read('assets/js/packerz-module.js'));
    // tipz-module is a classic script with top-level bindings; wrap it so it cannot collide with packerz.
    window.eval(`(function(){\n${read('assets/js/tipz-module.js')}\nwindow.__fetchAndRenderTipz = fetchAndRenderTipz;\n})();`);
});

afterAll(() => {
    delete window.DOMPurify;
});

// ===================================================================================================
describe('safeStoredHTML removes every action, focus and edit hook', () => {
    const TOKENS = [
        'data-click', 'data-mousedown', 'data-keyup', 'data-keydown', 'data-blur', 'data-focus',
        'data-change', 'data-input', 'data-mouseover', 'data-mouseout', 'data-submit',
        'data-app-click', 'data-app-keyup', 'data-app-change', 'data-app-input', 'data-id', 'data-sku', 'data-target'
    ];

    test.each(TOKENS)('%s is stripped and the text is kept', (attr) => {
        const out = window.safeStoredHTML(`<span ${attr}="click_logout">Hello</span>`);
        expect(out).toBe('<span>Hello</span>');
    });

    test('action tokens are stripped from every kind of element, including the image token on a non-image', () => {
        const out = window.safeStoredHTML(
            '<div data-click="click_deleteTipz" data-id="4">a</div>' +
            '<b data-blur="blur_updateDBCell">b</b>' +
            '<a href="https://example.test/" data-click="click_openImage" data-url="https://example.test/">c</a>' +
            '<li data-app-click="exampleAction">d</li>'
        );
        expect(out).not.toMatch(/data-/);
        expect(out).toContain('<div>a</div>');
        expect(out).toContain('<b>b</b>');
    });

    test('contenteditable, tabindex, autofocus, id, name and class are stripped', () => {
        const out = window.safeStoredHTML('<div contenteditable="true" tabindex="0" autofocus id="tipzListContainer" name="x" class="modal-overlay active">t</div>');
        expect(out).toBe('<div>t</div>');
    });

    test('inline event handlers are stripped', () => {
        const out = window.safeStoredHTML(`<span onclick="alert(1)" onmouseover="alert(2)" onfocus="alert(3)">t</span><img src="${IMG}" onerror="alert(4)" onload="alert(5)">`);
        expect(out).not.toMatch(/\bon[a-z]+=|alert/);
        expect(out).toContain('<span>t</span>');
    });

    test('frames, media, forms and controls are removed (button text survives as plain text)', () => {
        const out = window.safeStoredHTML(
            '<iframe src="https://example.test/"></iframe><video src="https://example.test/v.mp4"><source src="https://example.test/v.webm"></video>' +
            '<form action="https://example.test/"><input value="x"><textarea>t</textarea><select><option>o</option></select></form>' +
            '<button data-click="click_logout">Delete all</button><object data="https://example.test/"></object><embed src="https://example.test/">' +
            '<script>alert(1)</script><style>body{display:none}</style><svg><a href="https://example.test/">s</a></svg><link rel="stylesheet" href="https://example.test/x.css"><meta http-equiv="refresh" content="0">'
        );
        expect(out).not.toMatch(/<(iframe|video|source|form|input|textarea|select|option|button|object|embed|script|style|svg|link|meta)\b/i);
        expect(out).not.toMatch(/alert|display:none/);
        expect(out).toContain('Delete all');
    });

    test.each([
        ['javascript:', 'javascript:alert(1)'],
        ['data:', 'data:text/html,<b>x</b>'],
        ['http:', 'http://example.test/'],
        ['relative path', '/settings'],
        ['fragment', '#tipzListContainer'],
        ['protocol-relative', '//example.test/x'],
        ['credentials in the URL', 'https://user:pw@example.test/']
    ])('a link with a %s href loses the href and keeps its text', (_label, href) => {
        const out = window.safeStoredHTML(`<a href="${href}">go</a>`);
        expect(out).toBe('<a>go</a>');
    });

    test.each([
        ['javascript:', 'javascript:alert(1)'],
        ['data: SVG', 'data:image/svg+xml;base64,AAAA'],
        ['data: non-image', 'data:text/html;base64,AAAA'],
        ['data: image without base64', 'data:image/png,AAAA'],
        ['http:', 'http://example.test/a.png'],
        ['relative path', 'a.png']
    ])('an image with a %s src is removed entirely', (_label, src) => {
        const out = window.safeStoredHTML(`x<img src="${src}">y`);
        expect(out).toBe('xy');
    });

    test.each(['png', 'jpeg', 'jpg', 'gif', 'webp'])('a pasted %s picture (inline base64 data) is kept, without any action token', (kind) => {
        const src = `data:image/${kind};base64,iVBORw0KGgo=`;
        const box = parse(window.safeStoredHTML(`x<img src="${src}" data-click="click_openImage" data-url="${src}" onerror="y()">y`));
        const img = box.querySelector('img');
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toBe(src);
        expect(img.hasAttribute('data-click')).toBe(false);
        expect(img.hasAttribute('data-url')).toBe(false);
        expect(img.hasAttribute('onerror')).toBe(false);
    });

    test('link target: only _blank survives, and it always gets rel="noopener noreferrer"', () => {
        const box = parse(window.safeStoredHTML(
            '<a href="https://example.test/a" target="_blank" rel="opener">a</a><a href="https://example.test/b" target="_self">b</a><a href="https://example.test/c" target="hubFrame">c</a>'
        ));
        const [a, b, c] = box.querySelectorAll('a');
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toBe('noopener noreferrer');
        expect(b.hasAttribute('target')).toBe(false);
        expect(b.hasAttribute('rel')).toBe(false);
        expect(c.hasAttribute('target')).toBe(false);
    });

    test('styles: positioning, layering, url() and negative margins are dropped; text formatting stays', () => {
        const out = window.safeStoredHTML(
            '<div style="position:fixed; top:0; left:0; z-index:99999; width:100vw; height:100vh; background-image:url(https://example.test/x.png); color:red; margin-top:-200px; font-size:18px; transform:scale(9); pointer-events:none; opacity:0">t</div>'
        );
        const el = parse(out).querySelector('div');
        const style = el.getAttribute('style');
        expect(style).not.toMatch(/position|z-index|top|left|url|transform|pointer-events|opacity|-200px/);
        expect(style).toContain('color: red');
        expect(style).toContain('font-size: 18px');
    });

    test('font attributes with unexpected values are dropped', () => {
        const out = window.safeStoredHTML('<font color="red;background:url(x)" size="999" face="Arial">t</font>');
        expect(out).toBe('<font face="Arial">t</font>');
    });
});

// ===================================================================================================
describe('safeStoredHTML keeps what the editors produce', () => {
    test.each([
        '<b>bold</b> <i>italic</i> <u>under</u> <strike>gone</strike> <s>s</s> <strong>strong</strong> <em>em</em>',
        'line one<br>line two',
        '<p>para</p><div>block</div>',
        '<ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>',
        '<font color="#ff0000" size="5">big red</font>',
        '<font color="rgb(16, 185, 129)">green</font>',
        '<div style="text-align: center;">centered</div>',
        '<span style="color: rgb(239, 68, 68); background-color: rgb(255, 255, 0);">marked</span>',
        '<h2>Heading</h2><blockquote>quote</blockquote><hr>',
        '<a href="https://example.test/guide">guide</a>',
        '<a href="mailto:ops@example.test">mail</a>',
        'Plain text with &lt;angle&gt; &amp; ampersand'
    ])('round-trips unchanged: %s', (html) => {
        expect(window.safeStoredHTML(html)).toBe(html);
    });

    test('the legitimate SOP editor image (src + data-click="click_openImage" + data-url, same https address) is kept', () => {
        const html = `<img src="${IMG}" style="max-height:100px; border-radius:6px; vertical-align:middle; cursor:zoom-in; margin:2px;" data-click="click_openImage" data-url="${IMG}">`;
        const img = parse(window.safeStoredHTML(html)).querySelector('img');
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toBe(IMG);
        expect(img.getAttribute('data-click')).toBe('click_openImage');
        expect(img.getAttribute('data-url')).toBe(IMG);
        const style = img.getAttribute('style');
        for (const part of ['max-height: 100px', 'border-radius: 6px', 'vertical-align: middle', 'cursor: zoom-in', 'margin: 2px']) {
            expect(style).toContain(part);
        }
    });

    test('a plain https image with no token is kept', () => {
        const img = parse(window.safeStoredHTML(`<img src="${IMG}" alt="step" loading="lazy">`)).querySelector('img');
        expect(img.getAttribute('src')).toBe(IMG);
        expect(img.getAttribute('alt')).toBe('step');
        expect(img.getAttribute('loading')).toBe('lazy');
    });
});

// ===================================================================================================
describe('malformed image tokens lose the token pair (the image itself stays when its src is valid)', () => {
    test.each([
        ['a different action', `<img src="${IMG}" data-click="click_deleteTipz" data-url="${IMG}">`],
        ['an http data-url', `<img src="${IMG}" data-click="click_openImage" data-url="http://cdn.example.test/sop/step-1.png">`],
        ['a javascript: data-url', `<img src="${IMG}" data-click="click_openImage" data-url="javascript:alert(1)">`],
        ['a data-url that differs from src', `<img src="${IMG}" data-click="click_openImage" data-url="https://other.example.test/x.png">`],
        ['a missing data-url', `<img src="${IMG}" data-click="click_openImage">`],
        ['a data-url with no action', `<img src="${IMG}" data-url="${IMG}">`]
    ])('%s', (_label, html) => {
        const img = parse(window.safeStoredHTML(html)).querySelector('img');
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toBe(IMG);
        expect(img.hasAttribute('data-click')).toBe(false);
        expect(img.hasAttribute('data-url')).toBe(false);
    });
});

// ===================================================================================================
describe('safeStoredHTML input handling and fail-closed fallback', () => {
    test('null / undefined give an empty string; numbers become text', () => {
        expect(window.safeStoredHTML(null)).toBe('');
        expect(window.safeStoredHTML(undefined)).toBe('');
        expect(window.safeStoredHTML(42)).toBe('42');
    });

    test('without DOMPurify the input is escaped as plain text (no markup survives)', () => {
        const saved = window.DOMPurify;
        delete window.DOMPurify;
        try {
            const out = window.safeStoredHTML('<b data-click="click_logout">x</b> & y');
            expect(out).toBe('&lt;b data-click="click_logout"&gt;x&lt;/b&gt; &amp; y');
        } finally {
            window.DOMPurify = saved;
        }
    });

    test('when DOMPurify cannot run (returns the string untouched) the input is escaped as plain text', () => {
        const saved = window.DOMPurify;
        window.DOMPurify = { sanitize: (dirty) => dirty, isSupported: false };
        try {
            const out = window.safeStoredHTML('<b data-click="click_logout">x</b>');
            expect(out).toBe('&lt;b data-click="click_logout"&gt;x&lt;/b&gt;');
        } finally {
            window.DOMPurify = saved;
        }
    });
});

// ===================================================================================================
describe('the shared window.safeHTML is unchanged (about 300 app-template call sites rely on it)', () => {
    // Captured from window.safeHTML BEFORE this change, against the same dompurify package.
    const PINS = [
        ['<div id="tip_editor_7" class="sop-text-rich" contenteditable="true" data-id="7" data-blur="blur_saveTipzInline" data-focus="focus_tipzEditorHighlight" style="font-size:14px;">x</div>',
         '<div id="tip_editor_7" class="sop-text-rich" contenteditable="true" data-id="7" data-blur="blur_saveTipzInline" data-focus="focus_tipzEditorHighlight" style="font-size:14px;">x</div>'],
        ['<button class="icon-btn" data-click="click_deleteTipz" data-id="7" title="Delete Tip">Delete</button>',
         '<button class="icon-btn" data-click="click_deleteTipz" data-id="7" title="Delete Tip">Delete</button>'],
        ['<input type="checkbox" class="packerz-qa-check" data-label="A &quot;b&quot;" checked disabled data-app-change="sopSignoffCheck">',
         '<input type="checkbox" class="packerz-qa-check" data-label="A &quot;b&quot;" checked="" disabled="" data-app-change="sopSignoffCheck">'],
        ['<iframe loading="lazy" src="https://drive.google.com/file/d/x/preview" allow="autoplay" allowfullscreen frameborder="0"></iframe>',
         '<iframe loading="lazy" src="https://drive.google.com/file/d/x/preview" allow="autoplay" allowfullscreen="" frameborder="0"></iframe>'],
        ['<video preload="none" src="https://x.test/v.mp4" muted playsinline></video>',
         '<video preload="none" src="https://x.test/v.mp4" muted="" playsinline=""></video>'],
        ['<select data-change="change_execRT" data-action="fontSize"><option value="3" selected>Normal</option></select>',
         '<select data-change="change_execRT" data-action="fontSize"><option value="3" selected="">Normal</option></select>'],
        ['<a href="javascript:alert(1)" onclick="alert(2)" target="_blank">x</a>',
         '<a target="_blank">x</a>'],
        ['<img src="https://x.test/a.png" data-click="click_openImage" data-url="https://x.test/a.png" onerror="alert(1)">',
         '<img src="https://x.test/a.png" data-click="click_openImage" data-url="https://x.test/a.png">'],
        ['<div tabindex="0" data-keydown="keydown_enter_x" data-mousedown="mousedown_execRT">k</div>',
         '<div tabindex="0" data-keydown="keydown_enter_x" data-mousedown="mousedown_execRT">k</div>']
    ];

    test.each(PINS)('safeHTML(%s) is byte-identical to before', (input, expected) => {
        expect(window.safeHTML(input)).toBe(expected);
    });

    test('calling safeStoredHTML leaves no config or hook behind that changes safeHTML', () => {
        window.safeStoredHTML('<b data-click="click_logout" contenteditable="true">x</b><img src="https://x.test/a.png" data-click="click_openImage" data-url="https://x.test/a.png">');
        for (const [input, expected] of PINS) {
            expect(window.safeHTML(input)).toBe(expected);
        }
    });
});

// ===================================================================================================
describe('stored rich text is sanitized before it is embedded (wiring)', () => {
    const HOSTILE = '<span data-click="click_logout" tabindex="0" contenteditable="true">x</span>';

    test('Tipz: a stored suggestion keeps its formatting but loses its action tokens; the editor keeps its own tokens', async () => {
        document.body.innerHTML = '<div id="tipzListContainer"></div>';
        tableData = {
            tipz: [{ id: 1, suggestion: `<b>Tip</b> ${HOSTILE}<div data-app-click="exampleAction">y</div>`, status: 'Open', priority: 'High', created_at: '2026-12-26T00:00:00Z' }]
        };
        await window.__fetchAndRenderTipz();
        const editor = document.getElementById('tip_editor_1');
        expect(editor).not.toBeNull();
        expect(editor.getAttribute('data-blur')).toBe('blur_saveTipzInline');
        expect(editor.getAttribute('data-focus')).toBe('focus_tipzEditorHighlight');
        expect(editor.querySelector('b').textContent).toBe('Tip');
        expect(editor.querySelectorAll('[data-click], [data-app-click], [tabindex], [contenteditable]')).toHaveLength(0);
    });

    test('PACKERZ SOP viewer: stored step text and QA lines lose their action tokens; the module still emits its own', async () => {
        document.body.innerHTML = '<div id="sopViewerModal" style="display:none"><div id="sopViewerTitle"></div><div id="sopViewerSubtitle"></div><div id="sopViewerHeaderButtons"></div><div id="sopViewerSplitWrapper"></div></div>';
        tableData = {
            sales_ledger: [],
            pack_ship_sops: [{
                required_box_sku: '',
                instruction_json: JSON.stringify({
                    steps: [{ text: `<b>Fold the box</b> ${HOSTILE}<img src="${IMG}" data-click="click_openImage" data-url="${IMG}">`, media: [] }],
                    qaChecks: [
                        `- Check A ${HOSTILE}`,
                        `> Sub B <span data-app-click="exampleAction">s</span>`,
                        `# Header <span data-click="click_logout">h</span>`,
                        `[INPUT] Label <span data-click="click_logout">c</span>`,
                        `[SCAN:Item <span data-click="click_logout">i</span>]`
                    ]
                })
            }]
        };
        await window.loadActiveSOP('ORD-1', 'SKU-1', 'Haloz', 'packerz');

        const body = document.getElementById('sopViewerBody');
        expect(body.querySelector('b').textContent).toBe('Fold the box');
        expect(body.querySelectorAll('span[data-click], span[tabindex], span[contenteditable]')).toHaveLength(0);
        const img = body.querySelector('img[data-click]');
        expect(img.getAttribute('data-click')).toBe('click_openImage');
        expect(img.getAttribute('data-url')).toBe(IMG);

        const qa = document.getElementById('sopViewerQAList');
        expect(qa.querySelectorAll('[data-click]')).toHaveLength(0);
        expect(qa.querySelectorAll('span[data-app-click], span[tabindex], span[contenteditable]')).toHaveLength(0);
        // every remaining module token sits on a control the module itself builds
        qa.querySelectorAll('[data-app-click], [data-app-change], [data-app-keyup]').forEach((el) => {
            expect(['INPUT', 'BUTTON']).toContain(el.tagName);
        });
        expect(qa.querySelectorAll('input.packerz-qa-check[data-app-change="sopSignoffCheck"]')).toHaveLength(2);
        expect(qa.querySelectorAll('button[data-app-click="openScanner"]')).toHaveLength(1);
        expect(qa.textContent).toContain('Check A');
        expect(qa.textContent).toContain('Sub B');
        expect(qa.textContent).toContain('Header');
        expect(qa.textContent).toContain('Label');
    });

    test('PACKERZ SOP viewer: a quote inside a media, barcode or QR marker cannot add an attribute', async () => {
        document.body.innerHTML = '<div id="sopViewerModal" style="display:none"><div id="sopViewerTitle"></div><div id="sopViewerSubtitle"></div><div id="sopViewerHeaderButtons"></div><div id="sopViewerSplitWrapper"></div></div>';
        const inject = '" data-click="click_logout" data-app-click="exampleAction" x="';
        tableData = {
            sales_ledger: [],
            pack_ship_sops: [{
                required_box_sku: '',
                instruction_json: JSON.stringify({
                    steps: [{ text: 'Step', media: [] }],
                    qaChecks: [
                        `- A [IMG:https://e.test/a.png${inject}]`,
                        `- B [PDF:https://e.test/a.pdf${inject}]`,
                        `> C [VID:https://e.test/a.mp4${inject}]`,
                        `# D [BARCODE:AB${inject}]`,
                        `- E [QR:AB${inject}]`,
                        `- F [IMG:https://e.test/ok.png]`
                    ]
                })
            }]
        };
        await window.loadActiveSOP('ORD-1', 'SKU-1', 'Haloz', 'packerz');
        const qa = document.getElementById('sopViewerQAList');
        expect(qa.querySelectorAll('[data-click], [x], [data-app-click="exampleAction"]')).toHaveLength(0);
        // a clean marker still renders its own control
        expect(qa.querySelector('img[data-app-click="openMediaContext"][data-url="https://e.test/ok.png"]')).not.toBeNull();
    });

    test('PACKERZ QA archive: stored telemetry text and snapshot lines lose action tokens; input values stay intact', () => {
        document.body.innerHTML = '<div id="sopAuditLogBody"></div>';
        window.renderSOPAuditLogRows([{
            order_id: 'ORD-1',
            items: [{
                internal_recipe_name: 'Haloz',
                qa_passed_at: '2026-12-26T00:00:00Z',
                packer_telemetry: [
                    { type: 'check', text: `Check A ${HOSTILE}`, valid: true },
                    { type: 'input', text: `Label <b data-click="click_logout">c</b>`, value: 'v1" data-click="click_logout' },
                    { type: 'operator', email: 'op@example.test' }
                ],
                sop_snapshot: { qaChecks: [`- Snap ${HOSTILE}`], steps: [] }
            }]
        }]);
        const out = document.getElementById('sopAuditLogBody');
        out.querySelectorAll('[data-click]').forEach((el) => {
            expect(['click_toggleOriginalBlueprint', 'click_toggleSOPAuditDetail', 'click_unarchivePackerzOrder']).toContain(el.getAttribute('data-click'));
        });
        expect(out.querySelectorAll('span[tabindex], span[contenteditable], b[data-click]')).toHaveLength(0);
        expect(out.textContent).toContain('Check A');
        expect(out.textContent).toContain('Snap');
        const input = out.querySelector('input[disabled]');
        expect(input.getAttribute('value')).toBe('v1" data-click="click_logout');
        expect(input.hasAttribute('data-click')).toBe(false);
    });

    test('PACKERZ print SOP: without the line parser, stored step and QA text is sanitized before it enters the print document', () => {
        const write = jest.fn();
        window.open = jest.fn(() => ({ document: { write, close: jest.fn() }, print: jest.fn() }));
        window.currentActiveSopRecipe = 'Haloz';
        window.currentActiveSopData = { steps: [{ text: `Step ${HOSTILE}` }], qaChecks: [`- Check ${HOSTILE}`, `# Head ${HOSTILE}`] };
        expect(typeof window.parseProductionTelemetryLine).toBe('undefined');
        window.executeSopPrint('full');
        expect(write).toHaveBeenCalledTimes(1);
        const doc = write.mock.calls[0][0];
        expect(doc).not.toMatch(/data-click|tabindex|contenteditable/);
        expect(doc).toContain('Step <span>x</span>');
        expect(doc).toContain('Check <span>x</span>');
    });

    test('print-module (LAYERZ SOP list): stored step text and the parser fallback go through safeStoredHTML (source pin)', () => {
        const src = read('assets/js/print-module.js');
        const start = src.indexOf('// SOP logic for Printing stage');
        const end = src.indexOf('sopList.innerHTML = window.safeHTML(htmlOut);', start);
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = src.slice(start, end);
        expect(block).toContain('parseProductionTelemetryLine(q, qIdx) : window.safeStoredHTML(q)');
        expect(block).toContain('${window.safeStoredHTML(s.text)}');
        expect(block).not.toMatch(/\$\{s\.text\}/);
        expect(block).not.toMatch(/: q;/);
    });
});
