const fs = require('fs');
const path = require('path');

const MODULE_PATH = path.resolve(__dirname, '../assets/js/system-tools-module.js');

describe('executeExport Guardrail', () => {
    let mockSupabaseClient;
    let msgEl;

    const tableList = (...names) => ({ data: names.map(n => ({ table_name: n })), error: null });

    beforeEach(() => {
        // Setup mock environment
        document.body.innerHTML = '<button id="btnExportBackup"></button><div id="exportBackupMsg" class="mod-status status-idle" style="display:none;"></div>';
        msgEl = document.getElementById('exportBackupMsg');

        window.alert = jest.fn();
        window.sysLog = jest.fn();
        window.setMasterStatus = jest.fn();
        window.executeWithButtonAction = jest.fn(async (id, t1, t2, cb) => {
            await cb();
        });
        window.XLSX = {
            utils: {
                book_new: jest.fn(() => ({})),
                json_to_sheet: jest.fn(),
                book_append_sheet: jest.fn()
            },
            writeFile: jest.fn()
        };

        mockSupabaseClient = {
            rpc: jest.fn(),
            from: jest.fn()
        };
        window.supabaseClient = mockSupabaseClient;

        // Load the module
        const scriptContent = fs.readFileSync(MODULE_PATH, 'utf-8');
        eval(scriptContent);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('unknown table still stops the export: no file, no alert, reason line shows the table', async () => {
        mockSupabaseClient.rpc.mockResolvedValue(tableList('full_landed_costs', 'product_recipes', 'dummy_unknown_table'));

        await window.executeExport();

        expect(window.alert).not.toHaveBeenCalled();
        expect(window.sysLog).toHaveBeenCalledWith(expect.stringContaining('FATAL EXPORT ERROR'), true);
        expect(window.setMasterStatus).toHaveBeenCalledWith('Export Error', 'mod-error');
        expect(window.XLSX.writeFile).not.toHaveBeenCalled();
        expect(msgEl.style.display).not.toBe('none');
        expect(msgEl.classList.contains('mod-error')).toBe(true);
        expect(msgEl.textContent).toBe('Export stopped: the database has tables the backup does not know about (dummy_unknown_table). Nothing was exported.');
    });

    test('should succeed if all tables are handled', async () => {
        mockSupabaseClient.rpc.mockResolvedValue(tableList('full_landed_costs', 'product_recipes', 'label_designs')); // all three are in APP_TABLES

        mockSupabaseClient.from.mockReturnValue({
            select: jest.fn().mockResolvedValue({ data: [], error: null })
        });

        await window.executeExport();

        expect(window.alert).not.toHaveBeenCalled();
        expect(window.sysLog).not.toHaveBeenCalledWith(expect.stringContaining('FATAL EXPORT ERROR'), true);
        expect(window.XLSX.writeFile).toHaveBeenCalled();
    });

    test('a listed table that does not exist in the database yet is skipped, not fatal: file written, never queried, message names it', async () => {
        // Database has every listed table except channel_fee_rates (e.g. the client shipped before its migration ran).
        const src = fs.readFileSync(MODULE_PATH, 'utf-8');
        const listed = [...src.matchAll(/tableName:\s*'([a-z_]+)'/g)].map(m => m[1]);
        expect(listed).toContain('channel_fee_rates');
        mockSupabaseClient.rpc.mockResolvedValue(tableList(...listed.filter(n => n !== 'channel_fee_rates')));
        mockSupabaseClient.from.mockReturnValue({
            select: jest.fn().mockResolvedValue({ data: [], error: null })
        });

        await window.executeExport();

        expect(mockSupabaseClient.from).not.toHaveBeenCalledWith('channel_fee_rates');
        expect(window.XLSX.writeFile).toHaveBeenCalled();
        expect(window.setMasterStatus).not.toHaveBeenCalledWith('Export Error', 'mod-error');
        expect(msgEl.classList.contains('mod-success')).toBe(true);
        expect(msgEl.textContent).toBe('Backup downloaded (skipped tables not created yet: channel_fee_rates).');
        expect(window.sysLog).toHaveBeenCalledWith('Backup skipped tables not created yet: channel_fee_rates');
    });

    test('crash_telemetry and spot_sessions (phone app tables) are skipped: file written, no alert, never queried', async () => {
        mockSupabaseClient.rpc.mockResolvedValue(tableList('full_landed_costs', 'product_recipes', 'crash_telemetry', 'spot_sessions'));
        const queried = [];
        mockSupabaseClient.from.mockImplementation((name) => {
            queried.push(name);
            return { select: jest.fn().mockResolvedValue({ data: [], error: null }) };
        });

        await window.executeExport();

        expect(window.alert).not.toHaveBeenCalled();
        expect(window.XLSX.writeFile).toHaveBeenCalledTimes(1);
        expect(window.setMasterStatus).not.toHaveBeenCalledWith('Export Error', 'mod-error');
        expect(queried).not.toContain('crash_telemetry');
        expect(queried).not.toContain('spot_sessions');
        expect(queried).toContain('full_landed_costs');
    });

    test('the reason line is hidden while the export runs (start of each run)', async () => {
        msgEl.style.display = 'block';
        msgEl.className = 'mod-status mod-error';
        msgEl.textContent = 'old reason';
        let displayDuringRun = null;
        let textDuringRun = null;
        mockSupabaseClient.rpc.mockImplementation(async () => {
            displayDuringRun = msgEl.style.display;
            textDuringRun = msgEl.textContent;
            return tableList('full_landed_costs');
        });
        mockSupabaseClient.from.mockReturnValue({ select: jest.fn().mockResolvedValue({ data: [], error: null }) });

        await window.executeExport();

        expect(displayDuringRun).toBe('none');
        expect(textDuringRun).toBe('');
    });

    test('RPC error code 42501 shows the admin-account reason', async () => {
        mockSupabaseClient.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for function' } });

        await window.executeExport();

        expect(window.XLSX.writeFile).not.toHaveBeenCalled();
        expect(window.setMasterStatus).toHaveBeenCalledWith('Export Error', 'mod-error');
        expect(msgEl.textContent).toBe('Export needs an admin account.');
        expect(msgEl.classList.contains('mod-error')).toBe(true);
        expect(msgEl.style.display).not.toBe('none');
    });

    test('any other error shows "Export failed: <message>"', async () => {
        mockSupabaseClient.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });

        await window.executeExport();

        expect(window.XLSX.writeFile).not.toHaveBeenCalled();
        expect(msgEl.textContent).toBe('Export failed: boom');
        expect(msgEl.classList.contains('mod-error')).toBe(true);
    });

    test('success shows "Backup downloaded." then clears after 4 seconds', async () => {
        jest.useFakeTimers();
        // Every listed table exists in the database (the normal case).
        const listed = [...fs.readFileSync(MODULE_PATH, 'utf-8').matchAll(/tableName:\s*'([a-z_]+)'/g)].map(m => m[1]);
        mockSupabaseClient.rpc.mockResolvedValue(tableList(...listed));
        mockSupabaseClient.from.mockReturnValue({ select: jest.fn().mockResolvedValue({ data: [], error: null }) });

        await window.executeExport();

        expect(window.XLSX.writeFile).toHaveBeenCalled();
        expect(msgEl.textContent).toBe('Backup downloaded.');
        expect(msgEl.classList.contains('mod-success')).toBe(true);
        expect(msgEl.style.display).not.toBe('none');

        jest.advanceTimersByTime(3900);
        expect(msgEl.textContent).toBe('Backup downloaded.');
        jest.advanceTimersByTime(200);
        expect(msgEl.textContent).toBe('');
        expect(msgEl.style.display).toBe('none');
    });

    test('a table name containing markup is shown as text, no element is created', async () => {
        const evil = '<img src=x onerror=alert(1)>';
        mockSupabaseClient.rpc.mockResolvedValue(tableList('full_landed_costs', evil));

        await window.executeExport();

        expect(msgEl.querySelector('img')).toBeNull();
        expect(msgEl.children.length).toBe(0);
        expect(msgEl.textContent).toContain(evil);
        expect(window.XLSX.writeFile).not.toHaveBeenCalled();
    });

    test('source pin: no table name is on both the backup list and the skip list; the new names are only skipped', () => {
        const src = fs.readFileSync(MODULE_PATH, 'utf-8');
        const appBlock = src.slice(src.indexOf('const APP_TABLES = ['), src.indexOf('const IGNORED_TABLES'));
        const ignoredStart = src.indexOf('const IGNORED_TABLES = [');
        const ignoredBlock = src.slice(ignoredStart, src.indexOf('];', ignoredStart));

        const appNames = [...appBlock.matchAll(/tableName:\s*'([^']+)'/g)].map(m => m[1]);
        const ignoredNames = [...ignoredBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);

        expect(appNames.length).toBeGreaterThan(20);
        expect(ignoredNames.length).toBeGreaterThan(20);
        expect(appNames.filter(n => ignoredNames.includes(n))).toEqual([]);
        expect(ignoredNames).toEqual(expect.arrayContaining(['crash_telemetry', 'spot_sessions']));
        expect(appNames).not.toEqual(expect.arrayContaining(['crash_telemetry']));
        expect(appNames).not.toEqual(expect.arrayContaining(['spot_sessions']));
    });

    test('source pin: channel_fee_rates (website rate table) is on the backup list and not on the skip list', () => {
        const src = fs.readFileSync(MODULE_PATH, 'utf-8');
        const appBlock = src.slice(src.indexOf('const APP_TABLES = ['), src.indexOf('const IGNORED_TABLES'));
        const ignoredStart = src.indexOf('const IGNORED_TABLES = [');
        const ignoredBlock = src.slice(ignoredStart, src.indexOf('];', ignoredStart));

        expect(appBlock).toMatch(/tableName:\s*'channel_fee_rates',\s*sheetName:\s*'Channel_Fee_Rates',\s*conflictKey:\s*'id'/);
        expect(ignoredBlock).not.toContain("'channel_fee_rates'");
        expect('Channel_Fee_Rates'.length).toBeLessThanOrEqual(31);
    });

    test('source pin: sales_orders (website order-header table) is on the backup list and not on the skip list', () => {
        const src = fs.readFileSync(MODULE_PATH, 'utf-8');
        const appBlock = src.slice(src.indexOf('const APP_TABLES = ['), src.indexOf('const IGNORED_TABLES'));
        const ignoredStart = src.indexOf('const IGNORED_TABLES = [');
        const ignoredBlock = src.slice(ignoredStart, src.indexOf('];', ignoredStart));

        expect(appBlock).toMatch(/tableName:\s*'sales_orders',\s*sheetName:\s*'Sales_Orders',\s*conflictKey:\s*'order_id'/);
        expect(ignoredBlock).not.toContain("'sales_orders'");
        expect('Sales_Orders'.length).toBeLessThanOrEqual(31);
    });

    test('source pin: phone_links (short-lived phone pairing links) is on the skip list, not the backup list', () => {
        // Regression: the table shipped 2026-12-26 on neither list, so the export guard stopped every XLSX backup.
        const src = fs.readFileSync(MODULE_PATH, 'utf-8');
        const appBlock = src.slice(src.indexOf('const APP_TABLES = ['), src.indexOf('const IGNORED_TABLES'));
        const ignoredStart = src.indexOf('const IGNORED_TABLES = [');
        const ignoredBlock = src.slice(ignoredStart, src.indexOf('];', ignoredStart));

        expect(ignoredBlock).toContain("'phone_links'");
        expect(appBlock).not.toContain("'phone_links'");
    });

    test('the export runs (no guard stop) when the database also has phone_links', async () => {
        const src = fs.readFileSync(MODULE_PATH, 'utf-8');
        const appBlock = src.slice(src.indexOf('const APP_TABLES = ['), src.indexOf('const IGNORED_TABLES'));
        const listed = [...appBlock.matchAll(/tableName:\s*'([^']+)'/g)].map(m => m[1]);
        mockSupabaseClient.rpc.mockResolvedValue(tableList(...listed, 'phone_links'));
        mockSupabaseClient.from.mockReturnValue({
            select: jest.fn().mockResolvedValue({ data: [], error: null })
        });

        await window.executeExport();

        expect(window.sysLog).not.toHaveBeenCalledWith(expect.stringContaining('FATAL EXPORT ERROR'), true);
        expect(mockSupabaseClient.from).not.toHaveBeenCalledWith('phone_links');
        expect(window.XLSX.writeFile).toHaveBeenCalled();
        expect(msgEl.textContent).toBe('Backup downloaded.');
    });
});
