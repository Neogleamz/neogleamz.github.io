/**
 * @jest-environment jsdom
 *
 * fix/hub-bug-fixes pass 2, item G (G1): SOP Media Library.
 * - A "library mode" (browse and manage: upload, new folder, move, delete) opened by
 *   window.openSOPMediaLibrary(); it never inserts into, or retargets, an editor box.
 * - The grid cards, breadcrumb, error text and worker-photo result are built with DOM calls, so
 *   folder / file names, paths, URLs and error messages always render as text.
 * - Drag-and-drop moves accept only the picker's own drag data with a clean relative path.
 * - Folder delete removes every nested file (depth cap 10, batches of 100).
 * - One busy lock is shared by upload / new folder / move / delete.
 *
 * Loads the REAL packerz-module.js as a classic script (window.eval, so its function declarations
 * become window properties as in the browser), the REAL engine (safeHTML, parseSafeMediaUrl,
 * refuseUnsafeUrl) and the REAL DOMPurify. Supabase storage is mocked.
 * Plan: docs/plans/fix-hub-bug-fixes-pass2.md (G1).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const NOW = 1700000000000;
const INSERT_SUBTITLE = 'Browse folders, upload files, and insert image tokens into your checklist.';
const BASE_URL = 'https://files.example.test/sop-media/';

const FIXTURE = `
    <div id="sopMediaPickerModal" style="display:none">
        <div id="sopMediaSubtitle">${INSERT_SUBTITLE}</div>
        <button data-click="click_createSOPMediaFolder">NEW FOLDER</button>
        <button id="sopMediaTakePhotoBtn" data-click="click_openSOPSnapshotCamera" style="display:flex">TAKE PHOTO</button>
        <input type="file" id="sopMediaUploadInput">
        <button data-click="click_closeSOPMediaPicker">Close</button>
        <span id="sopMediaBreadcrumb"></span>
        <div id="sopMediaUploadStatus" style="display:none"></div>
        <div id="sopMediaGrid"></div>
    </div>
    <textarea id="productionAdminQA"></textarea>
    <div id="worker-photo-res-ctx1" style="display:none"></div>
`;

// ---------------------------------------------------------------- mocked Supabase storage
let tree;
let listMock;
let uploadMock;
let getPublicUrlMock;
let moveMock;
let copyMock;
let removeMock;
let fromMock;

function installStorage() {
    tree = { '': [] };
    listMock = jest.fn(async (folder, opts = {}) => {
        const entries = tree[folder] || [];
        const offset = opts.offset || 0;
        const limit = opts.limit || 100;
        return { data: entries.slice(offset, offset + limit), error: null };
    });
    uploadMock = jest.fn(async () => ({ data: {}, error: null }));
    getPublicUrlMock = jest.fn((p) => ({ data: { publicUrl: `${BASE_URL}${p}` } }));
    moveMock = jest.fn(async () => ({ data: {}, error: null }));
    copyMock = jest.fn(async () => ({ data: {}, error: null }));
    removeMock = jest.fn(async () => ({ data: [], error: null }));
    fromMock = jest.fn(() => ({
        list: listMock, upload: uploadMock, getPublicUrl: getPublicUrlMock,
        move: moveMock, copy: copyMock, remove: removeMock
    }));
    window.supabaseClient = { storage: { from: fromMock }, from: jest.fn() };
}

const folder = (name) => ({ name, id: null });
const file = (name, size = 2048) => ({ name, id: `id-${name}`, metadata: { size } });

const $ = (id) => document.getElementById(id);
const grid = () => $('sopMediaGrid');
const statusText = () => $('sopMediaUploadStatus').textContent;
const modalShown = () => $('sopMediaPickerModal').style.display === 'flex';
const pngFile = (name = 'pic.png') => new window.File(['x'], name, { type: 'image/png' });
const removedPaths = () => removeMock.mock.calls.flatMap((c) => c[0]);
const flush = () => new Promise((r) => setTimeout(r, 0));

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

// fake drag data store shared by drag start and drop (no knowledge of the internal type name)
function makeDataTransfer(initial = {}) {
    const store = { ...initial };
    return {
        setData: (t, v) => { store[t] = v; },
        getData: (t) => (Object.prototype.hasOwnProperty.call(store, t) ? store[t] : ''),
        types: () => Object.keys(store)
    };
}
const dropEvent = (dt) => ({ preventDefault: jest.fn(), currentTarget: document.createElement('div'), dataTransfer: dt });
async function internalDrag(sourcePath, destFolder) {
    const dt = makeDataTransfer();
    window.sopHandleDragStart({ dataTransfer: dt }, sourcePath);
    await window.sopHandleDrop(dropEvent(dt), destFolder);
}

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    window.DOMPurify = require('dompurify')(window);
    global.DOMPurify = window.DOMPurify;
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.aliasDB = {};
    window.aliasMetadataDB = {};
    window.uuidMap = {};
    installStorage();
    require('../assets/js/neogleamz-engine.js');
    window.isPackerzListenerBound = false;
    window.eval(read('assets/js/packerz-module.js'));
});

afterAll(() => {
    delete window.DOMPurify;
    delete global.DOMPurify;
});

beforeEach(() => {
    document.body.innerHTML = FIXTURE;
    installStorage();
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.alert = jest.fn();
    window.prompt = jest.fn(() => 'new-folder');
    window.confirm = jest.fn(() => true);
    window.activeSOPTextAreaId = 'productionAdminQA';
    window.activeWorkerPhotoTarget = null;
    window.activeWorkerPhotoLabel = null;
    window.activeRichTextContainer = null;
    window.activeAttachmentInput = null;
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
    if (typeof window.closeSOPMediaPicker === 'function') window.closeSOPMediaPicker();
    jest.restoreAllMocks();
});

// ---------------------------------------------------------------- 1. opener
describe('openSOPMediaLibrary (library mode)', () => {
    test('shows the modal, switches the sub-heading, hides TAKE PHOTO and lists the root', async () => {
        expect(typeof window.openSOPMediaLibrary).toBe('function');
        await window.openSOPMediaLibrary();
        expect(modalShown()).toBe(true);
        expect($('sopMediaSubtitle').textContent).not.toBe(INSERT_SUBTITLE);
        expect($('sopMediaSubtitle').textContent).toMatch(/nothing is inserted/i);
        expect($('sopMediaTakePhotoBtn').style.display).toBe('none');
        expect(listMock).toHaveBeenCalled();
        expect(listMock.mock.calls[0][0]).toBe('');
    });

    test('does not overwrite the editor target or the worker-photo target', async () => {
        window.activeSOPTextAreaId = 'inlineSopQA_7';
        window.activeWorkerPhotoTarget = 'ctx1';
        await window.openSOPMediaLibrary();
        expect(window.activeSOPTextAreaId).toBe('inlineSopQA_7');
        expect(window.activeWorkerPhotoTarget).toBe('ctx1');
    });

    test('works when the sub-heading and TAKE PHOTO ids are absent', async () => {
        $('sopMediaSubtitle').remove();
        $('sopMediaTakePhotoBtn').remove();
        await window.openSOPMediaLibrary();
        expect(modalShown()).toBe(true);
        expect(() => window.closeSOPMediaPicker()).not.toThrow();
    });
});

// ---------------------------------------------------------------- 2. library mode inserts nothing
describe('library mode never inserts; normal mode is unchanged afterwards', () => {
    beforeEach(() => {
        tree[''] = [file('pic.png')];
    });

    test('file cards carry no insert token and insertSOPToken does nothing', async () => {
        await window.openSOPMediaLibrary();
        expect(grid().querySelectorAll('[data-click="click_insertSOPToken"]')).toHaveLength(0);
        expect(grid().querySelectorAll('.packerz-sop-delete-btn')).toHaveLength(1);
        window.insertSOPToken(`[IMG:${BASE_URL}pic.png]`);
        expect($('productionAdminQA').value).toBe('');
        expect(modalShown()).toBe(true);
    });

    test('closeSOPMediaPicker resets the mode: photo button back, cards carry the token again', async () => {
        await window.openSOPMediaLibrary();
        window.closeSOPMediaPicker();
        expect($('sopMediaPickerModal').style.display).toBe('none');
        expect($('sopMediaTakePhotoBtn').style.display).not.toBe('none');
        expect($('sopMediaSubtitle').textContent).toBe(INSERT_SUBTITLE);
        await window.openSOPMediaPicker('productionAdminQA');
        const tokens = grid().querySelectorAll('[data-click="click_insertSOPToken"]');
        expect(tokens).toHaveLength(1);
        expect(tokens[0].getAttribute('data-token')).toBe(`[IMG:${BASE_URL}pic.png]`);
    });

    test('a normal open straight after the library (no close) is back in insert mode', async () => {
        await window.openSOPMediaLibrary();
        await window.openSOPMediaPicker('productionAdminQA');
        expect($('sopMediaTakePhotoBtn').style.display).not.toBe('none');
        expect(window.activeSOPTextAreaId).toBe('productionAdminQA');
        window.insertSOPToken(`[IMG:${BASE_URL}pic.png]`);
        expect($('productionAdminQA').value).toBe(`[IMG:${BASE_URL}pic.png]`);
        expect($('sopMediaPickerModal').style.display).toBe('none');
    });
});

// ---------------------------------------------------------------- 3. upload
describe('uploadSOPMedia', () => {
    test('library mode: uploads into the current folder, inserts nothing, no "inserting token"', async () => {
        tree.a = [];
        await window.openSOPMediaLibrary();
        window.navigateSOPMediaFolder('a');
        await flush();
        await window.uploadSOPMedia(pngFile());
        expect(uploadMock).toHaveBeenCalledTimes(1);
        expect(uploadMock.mock.calls[0][0]).toBe(`a/${NOW}-pic.png`);
        expect($('productionAdminQA').value).toBe('');
        expect(statusText()).toContain('✅ Uploaded');
        expect(statusText()).not.toMatch(/inserting token/i);
        expect(modalShown()).toBe(true);
    });

    test('normal mode with no target box: uploads but skips the insert', async () => {
        await window.openSOPMediaPicker('missingBox');
        await window.uploadSOPMedia(pngFile());
        expect(uploadMock).toHaveBeenCalledTimes(1);
        expect($('productionAdminQA').value).toBe('');
        expect(statusText()).toContain('✅ Uploaded');
        expect(statusText()).not.toMatch(/inserting token/i);
    });

    test('normal mode with a target box: inserts the token as before', async () => {
        await window.openSOPMediaPicker('productionAdminQA');
        await window.uploadSOPMedia(pngFile());
        expect($('productionAdminQA').value).toBe(`[IMG:${BASE_URL}${NOW}-pic.png]`);
        expect(statusText()).toMatch(/inserting token/i);
        expect($('sopMediaPickerModal').style.display).toBe('none');
    });
});

// ---------------------------------------------------------------- 4. names render as text
describe('grid, breadcrumb and error text render names as text', () => {
    const EVIL_FOLDER = '<img src=x onerror=alert(1)>';
    const ODD_FILE = 'a"b&c<d>.png';

    test('folder and file names with markup and quotes', async () => {
        tree[''] = [folder(EVIL_FOLDER), file(ODD_FILE)];
        await window.openSOPMediaPicker('productionAdminQA');
        const imgs = Array.from(grid().querySelectorAll('img'));
        expect(imgs).toHaveLength(1);
        expect(imgs[0].getAttribute('src').startsWith(BASE_URL)).toBe(true);
        expect(grid().querySelector('[onerror]')).toBeNull();

        const nav = grid().querySelector('[data-click="click_navigateSOPMediaFolder"]');
        expect(nav.getAttribute('data-path')).toBe(EVIL_FOLDER);
        expect(nav.textContent).toContain(EVIL_FOLDER);
        const folderDelete = grid().querySelector('[data-click="click_deleteSOPMedia"][data-folder="true"]');
        expect(folderDelete.getAttribute('data-path')).toBe(EVIL_FOLDER);

        const fileDelete = grid().querySelector('.packerz-sop-delete-btn');
        expect(fileDelete.getAttribute('data-path')).toBe(ODD_FILE);
        expect(fileDelete.getAttribute('data-folder')).toBe('false');
        expect(grid().querySelector(`[title="${ODD_FILE.replace(/"/g, '\\"')}"]`)).not.toBeNull();
        expect(grid().textContent).toContain(ODD_FILE);
        expect(grid().textContent).toContain('2 KB');
        const token = grid().querySelector('[data-click="click_insertSOPToken"]').getAttribute('data-token');
        expect(token).toBe(`[IMG:${window.parseSafeMediaUrl(BASE_URL + ODD_FILE)}]`);
    });

    test('a non-https file URL shows the document icon (no image)', async () => {
        tree[''] = [file('pic.png')];
        getPublicUrlMock.mockImplementation((p) => ({ data: { publicUrl: `http://files.example.test/${p}` } }));
        await window.openSOPMediaPicker('productionAdminQA');
        expect(grid().querySelectorAll('img')).toHaveLength(0);
        expect(grid().textContent).toContain('📄');
    });

    test('the parent-folder card is still shown inside a folder; an empty folder says so', async () => {
        tree.a = [file('pic.png')];
        tree.b = [];
        await window.openSOPMediaPicker('productionAdminQA');
        window.navigateSOPMediaFolder('a');
        await flush();
        expect(grid().textContent).toContain('Parent Folder');
        expect(grid().querySelector('.packerz-sop-delete-btn').getAttribute('data-path')).toBe('a/pic.png');
        window.navigateSOPMediaFolder('b');
        await flush();
        expect(grid().textContent).toContain('This folder is empty.');
    });

    test('breadcrumb parts with & and < are text', async () => {
        const p = 'R&D/a<b>c';
        tree[p] = [];
        await window.openSOPMediaPicker('productionAdminQA');
        window.navigateSOPMediaFolder(p);
        await flush();
        const bc = $('sopMediaBreadcrumb');
        expect(bc.querySelector('b')).toBeNull();
        expect(bc.textContent).toContain('R&D');
        expect(bc.textContent).toContain('a<b>c');
        const crumbs = Array.from(bc.querySelectorAll('[data-click="click_navigateSOPMediaFolder"]'));
        expect(crumbs.map((c) => c.getAttribute('data-path'))).toEqual(['', 'R&D']);
    });

    test('an error message with markup is text', async () => {
        listMock.mockResolvedValueOnce({ data: null, error: { message: '<img src=x onerror=alert(1)>boom' } });
        await window.openSOPMediaPicker('productionAdminQA');
        expect(grid().querySelector('img')).toBeNull();
        expect(grid().textContent).toContain('Could not load media library: <img src=x onerror=alert(1)>boom');
        expect(grid().textContent).toContain('sop-media');
    });

    test('empty root shows the empty state', async () => {
        await window.openSOPMediaPicker('productionAdminQA');
        expect(grid().textContent).toContain('No files yet. Upload your first image above.');
    });
});

// ---------------------------------------------------------------- 5. worker-photo branch
describe('insertSOPToken worker-photo branch', () => {
    beforeEach(() => {
        window.activeWorkerPhotoTarget = 'ctx1';
        window.activeWorkerPhotoLabel = 'Box "A" photo';
    });

    test.each([['javascript', 'javascript:alert(1)'], ['http', 'http://example.test/a.png']])(
        '%s URL is refused: refuseUnsafeUrl called, nothing built', (_l, url) => {
            const refuse = jest.spyOn(window, 'refuseUnsafeUrl');
            window.insertSOPToken(`[IMG:${url}]`);
            expect(refuse).toHaveBeenCalledTimes(1);
            expect($('worker-photo-res-ctx1').children).toHaveLength(0);
            expect(window.activeWorkerPhotoTarget).toBeNull();
        });

    test('an https URL builds the image and hidden input; label and URL read back exactly', () => {
        const url = 'https://example.test/p.jpg"onerror="alert(1)';
        const safe = window.parseSafeMediaUrl(url);
        window.insertSOPToken(`[IMG:${url}]`);
        const box = $('worker-photo-res-ctx1');
        expect(box.style.display).toBe('block');
        const img = box.querySelector('img');
        const input = box.querySelector('input.packerz-qa-input');
        expect(img).not.toBeNull();
        expect(img.hasAttribute('onerror')).toBe(false);
        expect(img.getAttribute('src')).toBe(safe);
        expect(img.getAttribute('data-click')).toBe('click_openImage');
        expect(img.getAttribute('data-url')).toBe(safe);
        expect(input.type).toBe('hidden');
        expect(input.getAttribute('data-label')).toBe('Box "A" photo');
        expect(input.value).toBe(safe);
        expect(window.activeWorkerPhotoTarget).toBeNull();
    });
});

// ---------------------------------------------------------------- 6. drag and drop
describe('drag-and-drop move', () => {
    test('a plain-text drop from outside calls nothing on storage', async () => {
        const dt = makeDataTransfer({ 'text/plain': 'pic.png' });
        await window.sopHandleDrop(dropEvent(dt), 'a');
        expect(moveMock).not.toHaveBeenCalled();
        expect(copyMock).not.toHaveBeenCalled();
        expect(removeMock).not.toHaveBeenCalled();
    });

    test.each([['parent segment', '../pic.png'], ['nested parent', 'a/../../pic.png'], ['empty segment', 'a//pic.png'],
        ['leading slash', '/pic.png'], ['empty', '']])('source path with %s is ignored', async (_l, src) => {
        await internalDrag(src, 'a');
        expect(moveMock).not.toHaveBeenCalled();
        expect(copyMock).not.toHaveBeenCalled();
        expect(removeMock).not.toHaveBeenCalled();
    });

    test.each([['parent segment', '../x'], ['leading slash', '/x'], ['empty segment', 'x//y']])(
        'destination with %s is ignored', async (_l, dest) => {
            await internalDrag('pic.png', dest);
            expect(moveMock).not.toHaveBeenCalled();
        });

    test('a valid internal drag moves the file', async () => {
        await internalDrag('pic.png', 'a');
        expect(moveMock).toHaveBeenCalledWith('pic.png', 'a/pic.png');
        expect(statusText()).toContain('Moved successfully');
    });

    test('a valid internal drag to the root folder moves the file', async () => {
        await internalDrag('a/pic.png', '');
        expect(moveMock).toHaveBeenCalledWith('a/pic.png', 'pic.png');
    });

    test('falls back to copy + remove when move is refused', async () => {
        moveMock.mockResolvedValueOnce({ data: null, error: { message: 'Object not found' } });
        await internalDrag('pic.png', 'a');
        expect(copyMock).toHaveBeenCalledWith('pic.png', 'a/pic.png');
        expect(removeMock).toHaveBeenCalledWith(['pic.png']);
    });

    test('a copy whose original cannot be removed reports it instead of "moved"', async () => {
        moveMock.mockResolvedValueOnce({ data: null, error: { message: 'Object not found' } });
        removeMock.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
        await internalDrag('pic.png', 'a');
        expect(statusText()).toContain('original could not be removed');
        expect(statusText()).not.toContain('Moved successfully');
    });
});

// ---------------------------------------------------------------- 7. recursive folder delete
describe('deleteSOPMedia folder delete is recursive', () => {
    test('removes every nested file and every placeholder', async () => {
        tree.a = [folder('b'), file('top.png'), file('.emptyFolderPlaceholder')];
        tree['a/b'] = [file('c1.png'), file('c2.png'), file('.emptyFolderPlaceholder')];
        await window.deleteSOPMedia('a', true);
        const removed = removedPaths();
        expect(new Set(removed)).toEqual(new Set([
            'a/top.png', 'a/.emptyFolderPlaceholder', 'a/b/c1.png', 'a/b/c2.png', 'a/b/.emptyFolderPlaceholder'
        ]));
        expect(removed).toHaveLength(new Set(removed).size);
        expect(statusText()).toContain('✅ Deleted successfully.');
    });

    test('removes in batches of at most 100', async () => {
        tree.big = Array.from({ length: 250 }, (_v, i) => file(`f${i}.png`));
        await window.deleteSOPMedia('big', true);
        expect(removeMock.mock.calls.length).toBe(3);
        removeMock.mock.calls.forEach((c) => expect(c[0].length).toBeLessThanOrEqual(100));
        expect(removedPaths()).toHaveLength(251);
    });

    test('a folder nested deeper than 10 levels deletes nothing and reports the error', async () => {
        let p = 'd0';
        for (let i = 1; i <= 12; i++) {
            tree[p] = [folder(`d${i}`)];
            p = `${p}/d${i}`;
        }
        tree[p] = [file('deep.png')];
        await window.deleteSOPMedia('d0', true);
        expect(removeMock).not.toHaveBeenCalled();
        expect(statusText()).toContain('❌ Delete failed');
    });

    test('a failure part-way reports the error and refreshes the grid', async () => {
        tree.big = Array.from({ length: 150 }, (_v, i) => file(`f${i}.png`));
        removeMock
            .mockResolvedValueOnce({ data: [], error: null })
            .mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
        const listsBefore = () => listMock.mock.calls.filter((c) => c[0] === '').length;
        await window.deleteSOPMedia('big', true);
        expect(statusText()).toContain('❌ Delete failed: denied');
        expect(listsBefore()).toBeGreaterThan(0);
    });

    test('a single file delete removes just that file', async () => {
        await window.deleteSOPMedia('a/pic.png', false);
        expect(removeMock).toHaveBeenCalledWith(['a/pic.png']);
    });

    test('a cancelled confirm removes nothing', async () => {
        window.confirm = jest.fn(() => false);
        await window.deleteSOPMedia('a', true);
        expect(removeMock).not.toHaveBeenCalled();
        expect(listMock).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------- 8. busy lock
describe('busy lock shared by media actions', () => {
    test('two uploads started together make one storage call', async () => {
        const d = deferred();
        uploadMock.mockImplementationOnce(() => d.promise);
        await window.openSOPMediaLibrary();
        const p1 = window.uploadSOPMedia(pngFile('one.png'));
        const p2 = window.uploadSOPMedia(pngFile('two.png'));
        expect(statusText()).toContain('Another media action is still running');
        d.resolve({ data: {}, error: null });
        await Promise.all([p1, p2]);
        expect(uploadMock).toHaveBeenCalledTimes(1);
    });

    test('an upload plus a new folder make one storage call; controls disabled while busy', async () => {
        const d = deferred();
        uploadMock.mockImplementationOnce(() => d.promise);
        await window.openSOPMediaLibrary();
        const p1 = window.uploadSOPMedia(pngFile());
        expect(document.querySelector('[data-click="click_createSOPMediaFolder"]').disabled).toBe(true);
        expect($('sopMediaUploadInput').disabled).toBe(true);
        const p2 = window.createSOPMediaFolder();
        expect(statusText()).toContain('Another media action is still running');
        d.resolve({ data: {}, error: null });
        await Promise.all([p1, p2]);
        expect(uploadMock).toHaveBeenCalledTimes(1);
        expect(document.querySelector('[data-click="click_createSOPMediaFolder"]').disabled).toBe(false);
        expect($('sopMediaUploadInput').disabled).toBe(false);
    });

    test('a move or delete while busy does nothing', async () => {
        const d = deferred();
        uploadMock.mockImplementationOnce(() => d.promise);
        await window.openSOPMediaLibrary();
        const p1 = window.uploadSOPMedia(pngFile());
        await internalDrag('pic.png', 'a');
        await window.deleteSOPMedia('a/pic.png', false);
        expect(moveMock).not.toHaveBeenCalled();
        expect(removeMock).not.toHaveBeenCalled();
        d.resolve({ data: {}, error: null });
        await p1;
    });

    test('the lock releases after an error', async () => {
        uploadMock.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
        await window.openSOPMediaLibrary();
        await window.uploadSOPMedia(pngFile());
        expect(statusText()).toContain('❌ Upload failed: boom');
        await window.uploadSOPMedia(pngFile());
        expect(uploadMock).toHaveBeenCalledTimes(2);
    });

    test('the lock releases after a thrown error', async () => {
        uploadMock.mockRejectedValueOnce(new Error('network'));
        await window.openSOPMediaLibrary();
        await window.uploadSOPMedia(pngFile());
        await window.createSOPMediaFolder();
        expect(uploadMock).toHaveBeenCalledTimes(2);
    });

    test('a cancelled prompt or confirm leaves it released', async () => {
        await window.openSOPMediaLibrary();
        window.prompt = jest.fn(() => null);
        await window.createSOPMediaFolder();
        window.confirm = jest.fn(() => false);
        await window.deleteSOPMedia('a', true);
        expect(uploadMock).not.toHaveBeenCalled();
        await window.uploadSOPMedia(pngFile());
        expect(uploadMock).toHaveBeenCalledTimes(1);
    });

    test('new folder still creates the placeholder in the current folder', async () => {
        await window.openSOPMediaLibrary();
        window.prompt = jest.fn(() => 'zz test');
        await window.createSOPMediaFolder();
        expect(uploadMock).toHaveBeenCalledTimes(1);
        expect(uploadMock.mock.calls[0][0]).toBe('zz-test/.emptyFolderPlaceholder');
        expect(statusText()).toContain('✅ Folder "zz-test" created');
    });
});

// ---------------------------------------------------------------- 9. source pins
describe('source pins (packerz-module.js)', () => {
    const src = read('assets/js/packerz-module.js');
    const slice = (from, to) => {
        const a = src.indexOf(from);
        const b = src.indexOf(to, a + 1);
        expect(a).toBeGreaterThan(-1);
        expect(b).toBeGreaterThan(a);
        return src.slice(a, b);
    };

    test('the grid builder assigns no innerHTML', () => {
        expect(slice('async function refreshSOPMediaGrid', 'async function uploadSOPMedia')).not.toContain('innerHTML');
    });

    test('the breadcrumb builder assigns no innerHTML', () => {
        expect(slice('function updateSOPMediaBreadcrumb', 'function sopHandleDragStart')).not.toContain('innerHTML');
    });

    test('the worker-photo branch assigns no innerHTML', () => {
        expect(slice('if (window.activeWorkerPhotoTarget)', "if (window.activeSOPTextAreaId === 'richText')")).not.toContain('innerHTML');
    });

    test('no safeHTML ternary fallback in the file', () => {
        expect(src).not.toMatch(/window\.safeHTML\s*\?/);
    });
});

describe('SOP viewer step media: attachment URLs are fully attribute-escaped', () => {
    const src = read('assets/js/packerz-module.js');

    test('the step media URL escape covers & " \' < > (no quote no-op, no backslash)', () => {
        const line = src.split(/\r?\n/).find(l => /let safeUrl = .*m\.url/.test(l));
        expect(line).toBeDefined();
        expect(line).toContain("replace(/&/g, '&amp;')");
        expect(line).toContain("replace(/\"/g, '&quot;')");
        expect(line).toContain("replace(/'/g, '&#39;')");
        expect(line).toContain("replace(/</g, '&lt;')");
        expect(line).toContain("replace(/>/g, '&gt;')");
        expect(line).not.toContain('"\\\'"');
    });
});

describe('status line and busy upload details', () => {
    test('an older pending hide does not hide a newer status message', () => {
        jest.useFakeTimers();
        try {
            window.hideSOPMediaStatusLater(2000);
            window.setSOPMediaStatus('newer message', '#0ea5e9');
            jest.advanceTimersByTime(2500);
            expect($('sopMediaUploadStatus').style.display).toBe('block');
            expect(statusText()).toBe('newer message');
        } finally {
            jest.useRealTimers();
        }
    });
});
