const fs = require('fs');
const path = require('path');

const MODULE_PATH = path.resolve(__dirname, '../assets/js/system-tools-module.js');
const MAX = 32000;

function loadModule() {
    const scriptContent = fs.readFileSync(MODULE_PATH, 'utf-8');
    eval(scriptContent);
}

describe('splitLongBackupCells / joinSplitBackupCells (pure helpers)', () => {
    beforeEach(() => {
        window.sysLog = jest.fn();
        window.setMasterStatus = jest.fn();
        loadModule();
    });

    test('helpers are exposed on window', () => {
        expect(typeof window.splitLongBackupCells).toBe('function');
        expect(typeof window.joinSplitBackupCells).toBe('function');
    });

    test('a 100,000-char value splits into col, col__part2, col__part3, col__part4, each <= 32,000 chars, and rejoins exactly', () => {
        let big = '';
        for (let i = 0; big.length < 100000; i++) big += 'chunk' + i + ' ';
        big = big.slice(0, 100000);
        const rows = [{ id: 1, suggestion: big }];
        const out = window.splitLongBackupCells(rows, MAX);
        expect(Object.keys(out[0])).toEqual(expect.arrayContaining(['id', 'suggestion', 'suggestion__part2', 'suggestion__part3', 'suggestion__part4']));
        expect(out[0].suggestion__part5).toBeUndefined();
        ['suggestion', 'suggestion__part2', 'suggestion__part3', 'suggestion__part4'].forEach(k => {
            expect(out[0][k].length).toBeLessThanOrEqual(MAX);
            expect(out[0][k].length).toBeGreaterThan(0);
        });
        const back = window.joinSplitBackupCells({ ...out[0] });
        expect(back).toEqual({ id: 1, suggestion: big });
        expect(Object.keys(back).some(k => k.includes('__part'))).toBe(false);
    });

    test('default max keeps every cell under the 32,767 Excel limit', () => {
        const out = window.splitLongBackupCells([{ a: 'x'.repeat(310000) }]);
        Object.values(out[0]).forEach(v => expect(v.length).toBeLessThanOrEqual(32000));
        expect(window.joinSplitBackupCells({ ...out[0] }).a.length).toBe(310000);
    });

    test('boundary: exactly max chars is untouched; max + 1 splits into two parts', () => {
        const exact = 'a'.repeat(MAX);
        expect(window.splitLongBackupCells([{ c: exact }], MAX)[0]).toEqual({ c: exact });
        const over = 'a'.repeat(MAX + 1);
        const out = window.splitLongBackupCells([{ c: over }], MAX)[0];
        expect(out.c.length + out.c__part2.length).toBe(MAX + 1);
        expect(out.c__part3).toBeUndefined();
        expect(window.joinSplitBackupCells({ ...out }).c).toBe(over);
    });

    test('multi-byte / emoji text survives, and a surrogate pair is never cut in half at the boundary', () => {
        // 31,999 ascii + an emoji (2 UTF-16 units) puts the pair across the 32,000 cut
        const s = 'a'.repeat(MAX - 1) + '😀' + 'é中'.repeat(5000) + '😀';
        const out = window.splitLongBackupCells([{ t: s }], MAX)[0];
        Object.values(out).forEach(v => {
            expect(v.length).toBeLessThanOrEqual(MAX);
            const first = v.charCodeAt(0);
            const last = v.charCodeAt(v.length - 1);
            expect(first >= 0xDC00 && first <= 0xDFFF).toBe(false); // starts with a low surrogate
            expect(last >= 0xD800 && last <= 0xDBFF).toBe(false);   // ends with a high surrogate
        });
        expect(window.joinSplitBackupCells({ ...out }).t).toBe(s);
    });

    test('short values and non-strings are untouched; rows without long cells gain no columns', () => {
        const rows = [{ id: 1, n: 5, b: true, nul: null, o: { x: 1 }, s: 'short' }, { id: 2, s: 'x'.repeat(MAX) }];
        const out = window.splitLongBackupCells(rows, MAX);
        expect(out).toEqual(rows);
        expect(Object.keys(out[0])).toEqual(['id', 'n', 'b', 'nul', 'o', 's']);
        // long non-string (should not occur, but must not throw or change)
        expect(window.splitLongBackupCells([{ n: 123456789 }], 3)).toEqual([{ n: 123456789 }]);
    });

    test('does not mutate the input rows and tolerates non-array input', () => {
        const rows = [{ a: 'z'.repeat(70000) }];
        const copy = JSON.parse(JSON.stringify(rows));
        window.splitLongBackupCells(rows, MAX);
        expect(rows).toEqual(copy);
        expect(window.splitLongBackupCells(null, MAX)).toBeNull();
        expect(window.splitLongBackupCells([], MAX)).toEqual([]);
    });

    test('only the over-long row gets part keys; other rows are unchanged', () => {
        const out = window.splitLongBackupCells([{ id: 1, v: 'short' }, { id: 2, v: 'y'.repeat(70000) }], MAX);
        expect(Object.keys(out[0])).toEqual(['id', 'v']);
        expect(Object.keys(out[1])).toEqual(expect.arrayContaining(['id', 'v', 'v__part2', 'v__part3']));
    });

    test('join only consumes __partN when the base column exists and parts are consecutive from 2', () => {
        // real column that happens to end in __part2 with no base column: left alone
        expect(window.joinSplitBackupCells({ id: 1, orphan__part2: 'keep me' })).toEqual({ id: 1, orphan__part2: 'keep me' });
        // gap in parts (part3 without part2): part3 is left alone
        expect(window.joinSplitBackupCells({ c: 'A', c__part3: 'C' })).toEqual({ c: 'A', c__part3: 'C' });
        // normal
        expect(window.joinSplitBackupCells({ c: 'A', c__part2: 'B', c__part3: 'C', d: 'x' })).toEqual({ c: 'ABC', d: 'x' });
        // a part that is not a string is not joined
        expect(window.joinSplitBackupCells({ c: 'A', c__part2: 7 })).toEqual({ c: 'A', c__part2: 7 });
    });

    test('split refuses to overwrite a real column whose name equals a generated part name', () => {
        expect(() => window.splitLongBackupCells([{ c: 'q'.repeat(70000), c__part2: 'real' }], MAX)).toThrow(/c__part2/);
    });
});

describe('executeExport with a long cell', () => {
    let msgEl;
    beforeEach(() => {
        document.body.innerHTML = '<button id="btnExportBackup"></button><div id="exportBackupMsg" class="mod-status status-idle" style="display:none;"></div>';
        msgEl = document.getElementById('exportBackupMsg');
        window.alert = jest.fn();
        window.sysLog = jest.fn();
        window.setMasterStatus = jest.fn();
        window.executeWithButtonAction = jest.fn(async (id, t1, t2, cb) => { await cb(); });
        window.XLSX = {
            utils: {
                book_new: jest.fn(() => ({})),
                // mimic the real library: refuses cells over the Excel limit
                json_to_sheet: jest.fn((rows) => {
                    rows.forEach(r => Object.values(r).forEach(v => {
                        if (typeof v === 'string' && v.length > 32767) throw new Error('Text length must not exceed 32767 characters');
                    }));
                    return { rows };
                }),
                book_append_sheet: jest.fn()
            },
            writeFile: jest.fn()
        };
        window.supabaseClient = { rpc: jest.fn(), from: jest.fn() };
        loadModule();
    });

    test('a 310,000-char tipz.suggestion exports without throwing; the sheet has the part columns', async () => {
        const big = 'tip '.repeat(77500); // 310,000 chars
        // Every listed table exists in the database (the normal case).
        const listed = [...fs.readFileSync(MODULE_PATH, 'utf-8').matchAll(/tableName:\s*'([a-z_]+)'/g)].map(m => m[1]);
        window.supabaseClient.rpc.mockResolvedValue({ data: listed.map(n => ({ table_name: n })), error: null });
        window.supabaseClient.from.mockImplementation((name) => ({
            select: jest.fn().mockResolvedValue({ data: name === 'tipz' ? [{ id: 'a', suggestion: big }, { id: 'b', suggestion: 'tiny' }] : [], error: null })
        }));

        await window.executeExport();

        expect(window.XLSX.writeFile).toHaveBeenCalledTimes(1);
        expect(msgEl.textContent).toBe('Backup downloaded.');
        expect(window.setMasterStatus).not.toHaveBeenCalledWith('Export Error', 'mod-error');
        const tipzCall = window.XLSX.utils.json_to_sheet.mock.calls.map(c => c[0]).find(rows => rows.length === 2);
        expect(Object.keys(tipzCall[0])).toEqual(expect.arrayContaining(['suggestion', 'suggestion__part2']));
        expect(tipzCall[0].suggestion__part10).toBeDefined();
        expect(tipzCall[1].suggestion__part2).toBeUndefined();
        expect(window.joinSplitBackupCells({ ...tipzCall[0] }).suggestion).toBe(big);
    });
});

describe('restore joins split cells before the upsert', () => {
    let upsert;
    beforeEach(() => {
        document.body.innerHTML = '<input id="importBackupFile"><input id="importBackupFileTest"><div id="restorePreview" style="display:none"></div><div id="restoreCheckboxes"></div><div id="backupProgressTerminal"></div>';
        window.alert = jest.fn();
        window.sysLog = jest.fn();
        window.setMasterStatus = jest.fn();
        window.setSysProgress = jest.fn();
        window.setModuleStatus = jest.fn();
        window.importTrace = jest.fn();
        window.safeHTML = (h) => h;
        upsert = jest.fn().mockResolvedValue({ error: null });
        window.supabaseClient = { from: jest.fn(() => ({ upsert })) };
        loadModule();
    });

    test('reading the workbook and committing the restore sends the full value and no __part keys', async () => {
        const big = 'Z'.repeat(100000);
        const split = [{ id: 'a', suggestion: big.slice(0, 32000), suggestion__part2: big.slice(32000, 64000), suggestion__part3: big.slice(64000, 96000), suggestion__part4: big.slice(96000) }, { id: 'b', suggestion: 'tiny' }];
        window.XLSX = {
            read: jest.fn(() => ({ SheetNames: ['Tipz'], Sheets: { Tipz: {} } })),
            utils: { sheet_to_json: jest.fn(() => split.map(r => ({ ...r }))) }
        };
        window.openSandboxModal = jest.fn((data, name, a, title, b, ctx) => { window.__ctx = ctx; });

        const input = document.getElementById('importBackupFile');
        Object.defineProperty(input, 'files', { value: [new File([new Uint8Array([1, 2, 3])], 'b.xlsx')] });
        window.handleFileSelect(input, false);
        await new Promise(r => setTimeout(r, 50));

        // the staged rows (preview + restore) are already joined
        document.querySelectorAll('.restore-chk').forEach(c => { c.checked = true; });
        expect(document.querySelectorAll('.restore-chk').length).toBe(1);
        await window.executeRestore();
        const stagedRows = window.openSandboxModal.mock.calls[0][0].Tipz;
        expect(stagedRows[0].suggestion).toBe(big);
        expect(Object.keys(stagedRows[0]).some(k => k.includes('__part'))).toBe(false);

        await window.__ctx.customCommitFn();
        expect(upsert).toHaveBeenCalledTimes(1);
        const payload = upsert.mock.calls[0][0];
        expect(payload[0].suggestion).toBe(big);
        expect(JSON.stringify(payload)).not.toContain('__part');
        expect(payload[1]).toEqual({ id: 'b', suggestion: 'tiny' });
    });

    test('commit also joins rows that still carry parts (defence in depth)', async () => {
        window.XLSX = { read: jest.fn(() => ({ SheetNames: ['Tipz'], Sheets: { Tipz: {} } })), utils: { sheet_to_json: jest.fn(() => [{ id: 'a', suggestion: 'AB' }]) } };
        window.openSandboxModal = jest.fn((d, n, a, t, b, ctx) => { window.__ctx = ctx; });
        const input = document.getElementById('importBackupFile');
        Object.defineProperty(input, 'files', { value: [new File([new Uint8Array([1])], 'b.xlsx')] });
        window.handleFileSelect(input, false);
        await new Promise(r => setTimeout(r, 50));
        document.querySelectorAll('.restore-chk').forEach(c => { c.checked = true; });
        await window.executeRestore();
        await window.__ctx.customCommitFn();
        expect(upsert.mock.calls[0][0]).toEqual([{ id: 'a', suggestion: 'AB' }]);
    });
});
