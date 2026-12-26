/**
 * @jest-environment jsdom
 *
 * fix/hub-bug-fixes pass 1, item 3: SOP editor uploads were filed under `sops/<type>/unknown/`.
 * Loads the REAL production-module.js (upload handler, per-row buttons), the REAL engine (safeHTML with the
 * real DOMPurify) and the REAL system-tools-module.js (toolbar Upload button). No copy of production logic
 * lives here.
 *
 * Split of work: the handler / helper / per-row buttons are production-module.js; the toolbar button and the
 * ADD PROCEDURE STEP button are built in system-tools-module.js. The "toolbar (system-tools-module)" cases
 * below can only pass once the toolbar attribute change lands there.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const NOW = 1700000000000;
const QUOTED = 'Trail Lytz "12in" & <b>Co</b>\'s';
const SAFE_PATH = /^sops\/(batches|layerz|packerz)\/[A-Za-z0-9._-]+\/\d+_[A-Za-z0-9._-]+$/;

let uploadMock;
let getPublicUrlMock;
let fromMock;
let clickSpy;

const fixture = () => `
    <select id="sopMasterProductSelect"><option value="Haloz" selected>Haloz</option></select>
    <div id="host"></div>
`;

const mountButton = (attrs) => {
    const host = document.getElementById('host');
    host.innerHTML = '';
    const btn = document.createElement('button');
    Object.keys(attrs).forEach((k) => btn.setAttribute(k, attrs[k]));
    host.appendChild(btn);
    return btn;
};

const pickFile = async (name = 'My Photo (1).png', type = 'image/png') => {
    const input = document.getElementById('sopDirectUploadInput');
    const file = new window.File(['x'], name, { type });
    await input.onchange({ target: { files: [file] } });
};

const sanitizedNode = (html) => {
    const host = document.createElement('div');
    host.innerHTML = window.safeHTML(html);
    return host;
};

beforeAll(() => {
    document.body.innerHTML = fixture();
    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;
    window.sysLog = jest.fn();
    window.setMasterStatus = jest.fn();
    require('../assets/js/neogleamz-engine.js');
    window.eval(read('assets/js/production-module.js'));
    window.eval(read('assets/js/system-tools-module.js'));
});

afterAll(() => {
    delete window.DOMPurify;
    delete global.DOMPurify;
});

beforeEach(() => {
    document.body.innerHTML = fixture();
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    uploadMock = jest.fn(async () => ({ data: {}, error: null }));
    getPublicUrlMock = jest.fn((p) => ({ data: { publicUrl: `https://files.example.test/${p}` } }));
    fromMock = jest.fn(() => ({ upload: uploadMock, getPublicUrl: getPublicUrlMock }));
    window.supabaseClient = { storage: { from: fromMock } };
    clickSpy = jest.spyOn(window.HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('window.buildSopUploadPath (pure helper)', () => {
    test('builds sops/<type>/<item>/<ms>_<file> for batches, layerz and packerz', () => {
        expect(typeof window.buildSopUploadPath).toBe('function');
        ['batches', 'layerz', 'packerz'].forEach((t) => {
            expect(window.buildSopUploadPath(t, 'Haloz', 'photo.png', NOW)).toBe(`sops/${t}/Haloz/${NOW}_photo.png`);
        });
    });

    test('cleans the item name like file names: anything but letters, numbers, dot, dash becomes _', () => {
        expect(window.buildSopUploadPath('packerz', 'Trail Lytz', 'a.png', NOW)).toBe(`sops/packerz/Trail_Lytz/${NOW}_a.png`);
        expect(window.buildSopUploadPath('batches', 'Trail Lytz "12in"', 'a.png', NOW)).toBe(`sops/batches/Trail_Lytz__12in_/${NOW}_a.png`);
        expect(window.buildSopUploadPath('layerz', 'Haloz-2.0', 'a.png', NOW)).toBe(`sops/layerz/Haloz-2.0/${NOW}_a.png`);
    });

    test('cleans the file name as before', () => {
        expect(window.buildSopUploadPath('batches', 'Haloz', 'My Photo (1).png', NOW)).toBe(`sops/batches/Haloz/${NOW}_My_Photo__1_.png`);
    });

    test.each([
        ['empty string', ''],
        ['null', null],
        ['undefined', undefined],
        ['number', 42],
        ['unknown', 'unknown'],
        ['UNKNOWN', 'UNKNOWN'],
        ['padded Unknown', '  Unknown  '],
        ['only separators', '///'],
        ['only dots', '...'],
        ['dot dot', '..'],
        ['single dot', '.'],
        ['only spaces', '   '],
    ])('returns null for item: %s', (_label, id) => {
        expect(window.buildSopUploadPath('batches', id, 'a.png', NOW)).toBeNull();
    });

    test.each([['bogus'], [''], [null], [undefined], ['packerz/../x'], ['Batches']])('returns null for type: %s', (t) => {
        expect(window.buildSopUploadPath(t, 'Haloz', 'a.png', NOW)).toBeNull();
    });

    test('never yields unknown, "..", a backslash, or a separator inside the item part', () => {
        const hostile = [
            '../../etc/passwd', '..\\..\\x', 'a/b', 'a\\b', 'x/../y', '/abs', 'a..b', '%2e%2e/x', 'a/unknown/b',
            'Haloz/../unknown', '....//', 'name\n/../x', 'unknown/x',
        ];
        hostile.forEach((id) => {
            ['batches', 'layerz', 'packerz'].forEach((t) => {
                const p = window.buildSopUploadPath(t, id, '../evil..name.png', NOW);
                if (p === null) return;
                expect(p).toMatch(SAFE_PATH);
                expect(p).not.toContain('..');
                expect(p).not.toContain('\\');
                const parts = p.split('/');
                expect(parts).toHaveLength(4);
                expect(parts[2].toLowerCase()).not.toBe('unknown');
            });
        });
    });
});

describe('triggerSopDirectUpload: refuses with no item', () => {
    const refusedCases = [
        ['batches, no data-prodid', { 'data-soptype': 'batches' }],
        ['layerz, no data-prodid', { 'data-soptype': 'layerz' }],
        ['packerz, no data-prodid', { 'data-soptype': 'packerz' }],
        ['batches, empty data-prodid', { 'data-soptype': 'batches', 'data-prodid': '' }],
        ['packerz, unknown', { 'data-soptype': 'packerz', 'data-prodid': 'unknown' }],
        ['layerz, Unknown', { 'data-soptype': 'layerz', 'data-prodid': 'Unknown' }],
        ['batches, item that cleans to nothing', { 'data-soptype': 'batches', 'data-prodid': '///' }],
        ['no data-soptype, no data-prodid', {}],
    ];

    test.each(refusedCases)('%s: no picker, no upload, visible message', (_label, attrs) => {
        const btn = mountButton(attrs);
        window.triggerSopDirectUpload(btn);
        expect(clickSpy).not.toHaveBeenCalled();
        expect(fromMock).not.toHaveBeenCalled();
        expect(uploadMock).not.toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledTimes(1);
        const [msg, kind] = window.showToast.mock.calls[0];
        expect(msg).toMatch(/select an item first/i);
        expect(kind).toBe('error');
    });

    test('the live editor dropdown is no longer a fallback (sopMasterProductSelect has a value, still refused)', () => {
        expect(document.getElementById('sopMasterProductSelect').value).toBe('Haloz');
        const btn = mountButton({ 'data-soptype': 'batches' });
        window.triggerSopDirectUpload(btn);
        expect(clickSpy).not.toHaveBeenCalled();
        expect(uploadMock).not.toHaveBeenCalled();
    });
});

describe('triggerSopDirectUpload: uploads with an item', () => {
    test.each([['batches'], ['layerz'], ['packerz']])('%s: opens the picker and uploads to the helper path', async (t) => {
        const btn = mountButton({ 'data-soptype': t, 'data-prodid': 'Trail Lytz' });
        window.triggerSopDirectUpload(btn);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(window.showToast).not.toHaveBeenCalled();
        await pickFile('My Photo (1).png');
        expect(fromMock).toHaveBeenCalledWith('sop-media');
        expect(uploadMock).toHaveBeenCalledTimes(1);
        const uploadedPath = uploadMock.mock.calls[0][0];
        expect(uploadedPath).toBe(`sops/${t}/Trail_Lytz/${NOW}_My_Photo__1_.png`);
        expect(uploadedPath).toBe(window.buildSopUploadPath(t, 'Trail Lytz', 'My Photo (1).png', NOW));
        expect(uploadedPath).not.toContain('unknown');
    });

    test('an item name with a path separator cannot add a folder level', async () => {
        const btn = mountButton({ 'data-soptype': 'packerz', 'data-prodid': '../../other/Haloz' });
        window.triggerSopDirectUpload(btn);
        await pickFile('a.png');
        const uploadedPath = uploadMock.mock.calls[0][0];
        expect(uploadedPath).toMatch(SAFE_PATH);
        expect(uploadedPath.split('/')).toHaveLength(4);
        expect(uploadedPath).not.toContain('..');
    });

    test('an existing plain folder name keeps its name', async () => {
        const btn = mountButton({ 'data-soptype': 'batches', 'data-prodid': 'Haloz' });
        window.triggerSopDirectUpload(btn);
        await pickFile('a.png');
        expect(uploadMock.mock.calls[0][0]).toBe(`sops/batches/Haloz/${NOW}_a.png`);
    });

    test('a failed upload still shows the existing failure message and restores the button', async () => {
        uploadMock.mockResolvedValueOnce({ data: null, error: new Error('boom') });
        const btn = mountButton({ 'data-soptype': 'batches', 'data-prodid': 'Haloz' });
        btn.textContent = 'UP';
        window.triggerSopDirectUpload(btn);
        await pickFile('a.png');
        expect(window.alert).toHaveBeenCalledWith('Upload failed: boom');
        expect(btn.textContent).toBe('UP');
    });
});

describe('per-row buttons (production-module.js) read back an item name exactly', () => {
    test('UPLOAD MEDIA and + (add step) buttons: data-prodid round-trips a name with quotes, ampersand, tags', () => {
        const host = sanitizedNode(window.generateEditableSOPRow({ text: 'x' }, 0, QUOTED, 'packerz'));
        const upload = host.querySelector('[data-mousedown="mousedown_sopDirectUpload"]');
        const add = host.querySelector('[data-click="click_addSOPRow"]');
        expect(upload).not.toBeNull();
        expect(add).not.toBeNull();
        expect(upload.getAttribute('data-prodid')).toBe(QUOTED);
        expect(add.getAttribute('data-prodid')).toBe(QUOTED);
        expect(upload.getAttribute('data-soptype')).toBe('packerz');
        // the name did not leak out of the attribute as an element or an extra attribute
        expect(Array.from(host.querySelectorAll('b')).some((b) => b.textContent === 'Co')).toBe(false);
        expect(Array.from(upload.attributes).map((a) => a.name).sort()).toEqual(
            ['data-mousedown', 'data-prodid', 'data-soptype', 'style', 'title', 'type'].sort()
        );
    });

    test('a plain name is unchanged', () => {
        const host = sanitizedNode(window.generateEditableSOPRow({ text: 'x' }, 0, 'Haloz', 'batches'));
        expect(host.querySelector('[data-mousedown="mousedown_sopDirectUpload"]').getAttribute('data-prodid')).toBe('Haloz');
    });

    test('a row for a name with a quote uploads under the cleaned folder, end to end', async () => {
        const host = sanitizedNode(window.generateEditableSOPRow({ text: 'x' }, 0, QUOTED, 'layerz'));
        document.getElementById('host').appendChild(host);
        const upload = host.querySelector('[data-mousedown="mousedown_sopDirectUpload"]');
        window.triggerSopDirectUpload(upload);
        await pickFile('a.png');
        const p = uploadMock.mock.calls[0][0];
        expect(p).toMatch(SAFE_PATH);
        expect(p.startsWith('sops/layerz/Trail_Lytz__12in_____b_Co__b__s/')).toBe(true);
    });
});

describe('toolbar (system-tools-module): Upload button carries the chosen item', () => {
    const build = (prodId, sopType) => sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType, prodId, qaText: '', rowsHtml: '' }));
    const toolbarUpload = (root) => root.querySelector('.sop-editor-checklist-btn-bar [data-mousedown="mousedown_sopDirectUpload"]');

    test.each([['batches'], ['layerz'], ['packerz']])('%s: data-prodid reads back as exactly the item name', (t) => {
        const root = build(QUOTED, t);
        const btn = toolbarUpload(root);
        expect(btn).not.toBeNull();
        expect(btn.getAttribute('data-prodid')).toBe(QUOTED);
        expect(btn.getAttribute('data-soptype')).toBe(t);
        expect(btn.hasAttribute('disabled')).toBe(false);
        expect(btn.getAttribute('data-target-textarea')).toBe('productionAdminQA');
    });

    test('a name with a double quote does not cut the attribute short or add attributes', () => {
        const btn = toolbarUpload(build('A" onclick="x', 'packerz'));
        expect(btn.getAttribute('data-prodid')).toBe('A" onclick="x');
        expect(btn.hasAttribute('onclick')).toBe(false);
    });

    test('no item (unknown): button is disabled with the hint', () => {
        const btn = toolbarUpload(build('unknown', 'packerz'));
        expect(btn.hasAttribute('disabled')).toBe(true);
        expect(btn.getAttribute('title')).toBe('Select an item first');
    });

    test('no item (prodId omitted): button is disabled with the hint', () => {
        const btn = toolbarUpload(sanitizedNode(window.buildUnifiedSopLayoutHTML({ isEdit: true, sopType: 'batches' })));
        expect(btn.hasAttribute('disabled')).toBe(true);
    });

    test('ADD PROCEDURE STEP button reads the name back exactly', () => {
        const root = build(QUOTED, 'packerz');
        const add = root.querySelector('[data-click="click_addPackerzSOPRow"]');
        expect(add.getAttribute('data-prodid')).toBe(QUOTED);
    });

    test('a toolbar button built for a chosen item uploads under that item (real handler)', async () => {
        const root = build('Trail Lytz', 'packerz');
        document.getElementById('host').appendChild(root);
        window.triggerSopDirectUpload(toolbarUpload(root));
        expect(clickSpy).toHaveBeenCalledTimes(1);
        await pickFile('a.png');
        expect(uploadMock.mock.calls[0][0]).toBe(`sops/packerz/Trail_Lytz/${NOW}_a.png`);
    });
});

describe('source pins (production-module.js)', () => {
    const src = read('assets/js/production-module.js');

    test('the removed dropdown id is gone', () => {
        expect(src).not.toContain('packerzAdminRecipeSelect');
    });

    test('no "|| unknown" fallback remains', () => {
        expect(src).not.toMatch(/\|\|\s*['"`]unknown['"`]/);
    });

    test('the handler does not read the live editor dropdown any more', () => {
        const start = src.indexOf('window.triggerSopDirectUpload = function');
        const end = src.indexOf('function extractSOPDataFromUI');
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        expect(src.slice(start, end)).not.toContain('sopMasterProductSelect');
    });

    test('the handler never assigns or builds an unknown folder', () => {
        const start = src.indexOf('window.triggerSopDirectUpload = function');
        const end = src.indexOf('function extractSOPDataFromUI');
        expect(src.slice(start, end)).not.toMatch(/['"`]unknown['"`]/);
    });

    test('the storage path is built only by the helper', () => {
        // exactly one template builds a sops/ path: the helper itself
        expect(src.match(/`sops\/\$\{/g)).toHaveLength(1);
        const helperStart = src.indexOf('window.buildSopUploadPath = function');
        const helperEnd = src.indexOf('window.triggerSopDirectUpload = function');
        expect(src.slice(helperStart, helperEnd)).toMatch(/`sops\/\$\{/);
    });
});
