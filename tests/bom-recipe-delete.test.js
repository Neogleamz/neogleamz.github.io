/**
 * @jest-environment jsdom
 *
 * chore/pending-db-item (Batch 1 of 1): MAKERZ -> BOM recipe confirm window (Create / Delete Recipe).
 *
 * Loads the REAL assets/js/bom-module.js into jsdom with the confirm-window markup cut from the real
 * index.html, a mocked supabaseClient on window and an executeWithButtonAction stand-in that follows the
 * real wrapper's contract (loading label, success label, error label, then RETHROW, 1-second reset).
 *
 * Rules pinned here:
 *  - a refused delete (database code 23503) shows a fixed "has sales history" text, keeps the window open,
 *    never shows the success label and removes nothing from memory;
 *  - every other delete failure shows a fixed generic text; database text never reaches the page or the log;
 *  - a successful delete still cleans memory and refreshes the lists (zero-refresh); a fault in that clean-up
 *    does not turn a completed delete into an error; failed part-list saves are reported with a fixed text;
 *  - Create Recipe failures show a fixed text and keep the window open instead of showing success.
 * Plus static checks on the migration and rollback SQL files.
 * Plan: docs/plans/chore-pending-db-item.md ("Test plan"). All data is SYNTHETIC.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const INDEX_HTML = read('index.html');
const BOM_SRC = read('assets/js/bom-module.js');
const CORE_SRC = read('assets/js/system-app-core.js');

/** The confirm-window markup: from the recipeActionModal tag up to the next modal (bulkAddModal). */
const MODAL = (() => {
    const at = INDEX_HTML.indexOf('<div id="recipeActionModal"');
    if (at === -1) return '';
    const end = INDEX_HTML.indexOf('<div id="bulkAddModal"', at);
    return end > at ? INDEX_HTML.slice(at, end) : '';
})();

/** Fixed texts (contract with bom-module.js). */
const MSG = Object.freeze({
    hasSales: "This recipe has sales history and can't be deleted.",
    deleteFailed: 'Could not delete the recipe. Try again.',
    createFailed: 'Could not create the recipe. Try again.',
    partListSave: 'Recipe deleted, but some recipes that used it could not be updated. Reload and check them.'
});

/** Database text that must never appear on the page or in the log. */
const RAW = 'update or delete on table "full_landed_costs" violates foreign key constraint "fk_sl_recipe" on table "sales_ledger"';
const RAW_DETAILS = 'Key (item_uuid)=(uuid-alpha) is still referenced from table "sales_ledger".';
const RAW_HINT = 'SECRET-HINT-TEXT';
const SECRET = 'SECRET-DB-TEXT <img src=x>';

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const isShown = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.style && n.style.display === 'none') return false;
    }
    return true;
};
const isRed = (el) => /ef4444|239,\s*68,\s*68/i.test(el.style.color || '');
const pageText = () => document.documentElement.outerHTML;
const logText = () => JSON.stringify(window.sysLog.mock.calls);
const toastText = () => JSON.stringify(window.showToast.mock.calls);
const expectNoRaw = (...extra) => {
    [RAW, RAW_DETAILS, RAW_HINT, SECRET, 'fk_sl_recipe', 'sales_ledger', ...extra].forEach((s) => {
        expect(pageText()).not.toContain(s);
        expect(logText()).not.toContain(s);
        expect(toastText()).not.toContain(s);
    });
};
const deferred = () => {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
};

/**
 * supabaseClient stand-in. Each option is a value, an Error (the call rejects) or a function returning one.
 *  flcDelete: full_landed_costs .delete().eq()    otherDelete: any other table's .delete().eq()
 *  prUpdate:  product_recipes .update().eq()       prInsert: product_recipes .insert()
 *  flcInsert: full_landed_costs .insert().select().single()
 */
function makeClient(opts) {
    const o = Object.assign({
        flcDelete: { data: null, error: null },
        otherDelete: { data: null, error: null },
        prUpdate: { data: null, error: null },
        prInsert: { data: null, error: null },
        flcInsert: { data: { item_uuid: 'uuid-new' }, error: null }
    }, opts || {});
    const log = { deletes: [], updates: [], inserts: [] };
    const settle = (v, arg) => {
        const r = typeof v === 'function' ? v(arg) : v;
        if (r instanceof Error) return Promise.reject(r);
        return Promise.resolve(r);
    };
    const client = {
        from: jest.fn((table) => ({
            delete: jest.fn(() => ({
                eq: jest.fn((col, val) => {
                    log.deletes.push({ table, col, val });
                    return settle(table === 'full_landed_costs' ? o.flcDelete : o.otherDelete, val);
                })
            })),
            update: jest.fn((payload) => ({
                eq: jest.fn((col, val) => {
                    log.updates.push({ table, payload, col, val });
                    return settle(o.prUpdate, val);
                })
            })),
            insert: jest.fn((row) => {
                log.inserts.push({ table, row });
                if (table === 'full_landed_costs') {
                    return { select: jest.fn(() => ({ single: jest.fn(() => settle(o.flcInsert, row)) })) };
                }
                return settle(o.prInsert, row);
            })
        }))
    };
    return { client, log };
}

/** executeWithButtonAction stand-in: same contract as system-app-core.js (labels, rethrow, 1-second reset). */
function makeMutex() {
    return jest.fn(async (btnIdOrEl, loadingStr, successStr, cb) => {
        const btn = typeof btnIdOrEl === 'string' ? document.getElementById(btnIdOrEl) : btnIdOrEl;
        if (btn && btn.disabled) return; // a disabled button cannot be clicked
        let originalText = '';
        if (btn) {
            if (btn._stateTimeout) clearTimeout(btn._stateTimeout);
            originalText = btn.textContent;
            btn.textContent = loadingStr;
            btn.disabled = true;
        }
        try {
            await cb();
            if (btn) btn.textContent = successStr;
        } catch (e) {
            if (btn) btn.textContent = '❌ ERROR: ' + (e.message || 'Failed');
            throw e;
        } finally {
            if (btn) {
                btn._stateTimeout = setTimeout(() => {
                    btn.textContent = originalText;
                    btn.disabled = false;
                    delete btn._stateTimeout;
                }, 1000);
            }
        }
    });
}

function seed() {
    window.productsDB = {
        'Alpha Kit': [{ item_key: 'RAW-1', quantity: 1 }],
        'Bravo Kit': [{ item_key: 'RECIPE:::Alpha Kit', quantity: 2 }, { item_key: 'RAW-2', quantity: 1 }],
        'Charlie Kit': [{ name: 'RECIPE:::Alpha Kit', quantity: 1 }],
        'Delta Kit': [{ item_key: 'RAW-3', quantity: 1 }]
    };
    window.laborDB = {};
    window.pricingDB = {};
    window.isSubassemblyDB = {};
    Object.keys(window.productsDB).forEach((n) => {
        window.laborDB[n] = { time: 0, rate: 0 };
        window.pricingDB[n] = { msrp: 0, wholesale: 0 };
        window.isSubassemblyDB[n] = false;
    });
    window.uuidMap = {
        'RECIPE:::Alpha Kit': 'uuid-alpha',
        'RECIPE:::Bravo Kit': 'uuid-bravo',
        'RECIPE:::Charlie Kit': 'uuid-charlie',
        'RECIPE:::Delta Kit': 'uuid-delta'
    };
    window.uuidToNameMap = {};
    Object.keys(window.uuidMap).forEach((k) => { window.uuidToNameMap[window.uuidMap[k]] = k; });
    window.currentProduct = 'Alpha Kit';
}

const expectAlphaKept = () => {
    expect(window.productsDB['Alpha Kit']).toBeDefined();
    expect(window.laborDB['Alpha Kit']).toBeDefined();
    expect(window.pricingDB['Alpha Kit']).toBeDefined();
    expect(window.isSubassemblyDB['Alpha Kit']).toBeDefined();
    expect(window.uuidMap['RECIPE:::Alpha Kit']).toBe('uuid-alpha');
    expect(window.uuidToNameMap['uuid-alpha']).toBe('RECIPE:::Alpha Kit');
    expect(window.productsDB['Bravo Kit'].some((p) => p.item_key === 'RECIPE:::Alpha Kit')).toBe(true);
    expect(window.currentProduct).toBe('Alpha Kit');
};

beforeAll(() => {
    // jsdom has no innerText; the module sets labels with it, so map it to textContent as a browser would.
    if (!('innerText' in window.HTMLElement.prototype)) {
        Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
            configurable: true,
            get() { return this.textContent; },
            set(v) { this.textContent = v; }
        });
    }
    document.body.innerHTML = MODAL;
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.eval(BOM_SRC);
});

let sb;
beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = MODAL;
    window.executeWithButtonAction = makeMutex();
    window.sysLog = jest.fn();
    window.showToast = jest.fn();
    window.populateDropdowns = jest.fn();
    window.renderProductList = jest.fn();
    window.renderProductBOM = jest.fn();
    seed();
    sb = makeClient();
    window.supabaseClient = sb.client;
});

afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
});

describe('markup cut from index.html', () => {
    test('the confirm window, its text line and its Confirm button exist', () => {
        expect(MODAL.length).toBeGreaterThan(0);
        expect($('recipeActionModal')).not.toBeNull();
        expect($('recipeModalText')).not.toBeNull();
        expect($('recipeModalConfirmBtn').getAttribute('data-click')).toBe('click_submitRecipeModal');
    });
});

// ---------------------------------------------------------------------------------------------
// Delete Recipe: failures
// ---------------------------------------------------------------------------------------------
describe('Delete Recipe: refused because the recipe has sales history (code 23503)', () => {
    beforeEach(() => {
        sb = makeClient({ flcDelete: { data: null, error: { code: '23503', message: RAW, details: RAW_DETAILS, hint: RAW_HINT } } });
        window.supabaseClient = sb.client;
    });

    test('fixed message on the button and in the text line, window stays open, nothing removed', async () => {
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();

        const btn = $('recipeModalConfirmBtn');
        expect(btn.textContent).toContain(MSG.hasSales);
        expect(btn.textContent).not.toContain('DONE');
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect($('recipeModalText').textContent).toBe(MSG.hasSales);
        expect(isRed($('recipeModalText'))).toBe(true);

        expect(sb.log.deletes).toEqual([{ table: 'full_landed_costs', col: 'item_uuid', val: 'uuid-alpha' }]);
        expectAlphaKept();
        expect(sb.log.updates).toHaveLength(0);
        expect(window.renderProductList).not.toHaveBeenCalled();
        expect(window.populateDropdowns).not.toHaveBeenCalled();
        expectNoRaw();
    });

    test('the mutex is used with the existing button and labels', async () => {
        window.showRecipeModal('delete');
        await window.submitRecipeModal();
        expect(window.executeWithButtonAction).toHaveBeenCalledTimes(1);
        const args = window.executeWithButtonAction.mock.calls[0];
        expect(args[0]).toBe('recipeModalConfirmBtn');
        expect(args[1]).toBe('PROCESSING...');
        expect(args[2]).toBe('✅ DONE!');
    });

    test('retry: re-opening clears the message and colour, the button re-enables, a later success deletes', async () => {
        window.showRecipeModal('delete');
        await window.submitRecipeModal();
        const btn = $('recipeModalConfirmBtn');
        expect(btn.disabled).toBe(true);

        jest.advanceTimersByTime(1000);
        expect(btn.disabled).toBe(false);
        expect(btn.textContent).toBe('Delete');

        window.showRecipeModal('delete');
        expect($('recipeModalText').textContent).not.toContain(MSG.hasSales);
        expect($('recipeModalText').textContent).toContain('Alpha Kit');
        expect(isRed($('recipeModalText'))).toBe(false);

        sb = makeClient();
        window.supabaseClient = sb.client;
        await window.submitRecipeModal();
        expect(window.productsDB['Alpha Kit']).toBeUndefined();
        expect(isShown($('recipeActionModal'))).toBe(false);
        expect(btn.textContent).toBe('✅ DONE!');
    });

    test('re-opening before the reset runs also re-enables the button', async () => {
        window.showRecipeModal('delete');
        await window.submitRecipeModal();
        window.showRecipeModal('delete');
        expect($('recipeModalConfirmBtn').disabled).toBe(false);
        expect(isRed($('recipeModalText'))).toBe(false);
    });

    test('a numeric 23503 code is treated the same way', async () => {
        sb = makeClient({ flcDelete: { data: null, error: { code: 23503, message: RAW } } });
        window.supabaseClient = sb.client;
        window.showRecipeModal('delete');
        await window.submitRecipeModal();
        expect($('recipeModalText').textContent).toBe(MSG.hasSales);
        expectAlphaKept();
    });
});

describe('Delete Recipe: other failures show the generic fixed text', () => {
    test.each([
        ['42501', { code: '42501', message: SECRET, details: SECRET, hint: SECRET }],
        ['500', { code: '500', message: SECRET }],
        ['no code', { message: SECRET }],
        ['duplicate key (23505)', { code: '23505', message: SECRET }]
    ])('database error %s', async (_label, error) => {
        sb = makeClient({ flcDelete: { data: null, error } });
        window.supabaseClient = sb.client;
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalConfirmBtn').textContent).toContain(MSG.deleteFailed);
        expect($('recipeModalConfirmBtn').textContent).not.toContain('DONE');
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect($('recipeModalText').textContent).toBe(MSG.deleteFailed);
        expectAlphaKept();
        expect(sb.log.updates).toHaveLength(0);
        expect(window.renderProductList).not.toHaveBeenCalled();
        expectNoRaw();
    });

    test('thrown failure (the call rejects, as a network failure would)', async () => {
        sb = makeClient({ flcDelete: new Error(SECRET) });
        window.supabaseClient = sb.client;
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalConfirmBtn').textContent).toContain(MSG.deleteFailed);
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect($('recipeModalText').textContent).toBe(MSG.deleteFailed);
        expectAlphaKept();
        expectNoRaw();
    });

    test('missing UUID: generic text, no database call, window stays open', async () => {
        delete window.uuidMap['RECIPE:::Alpha Kit'];
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect(sb.log.deletes).toHaveLength(0);
        expect($('recipeModalConfirmBtn').textContent).toContain(MSG.deleteFailed);
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect($('recipeModalText').textContent).toBe(MSG.deleteFailed);
        expect(window.productsDB['Alpha Kit']).toBeDefined();
        expect(window.currentProduct).toBe('Alpha Kit');
    });
});

// ---------------------------------------------------------------------------------------------
// Delete Recipe: success
// ---------------------------------------------------------------------------------------------
describe('Delete Recipe: success path unchanged', () => {
    test('deletes by item_uuid, cleans memory and part lists, refreshes, closes the window', async () => {
        window.showRecipeModal('delete');
        await window.submitRecipeModal();

        expect(sb.log.deletes).toEqual([{ table: 'full_landed_costs', col: 'item_uuid', val: 'uuid-alpha' }]);
        expect(window.productsDB['Alpha Kit']).toBeUndefined();
        expect(window.laborDB['Alpha Kit']).toBeUndefined();
        expect(window.pricingDB['Alpha Kit']).toBeUndefined();
        expect(window.isSubassemblyDB['Alpha Kit']).toBeUndefined();
        expect(window.uuidMap['RECIPE:::Alpha Kit']).toBeUndefined();
        expect(window.uuidToNameMap['uuid-alpha']).toBeUndefined();

        expect(window.productsDB['Bravo Kit']).toEqual([{ item_key: 'RAW-2', quantity: 1 }]);
        expect(window.productsDB['Charlie Kit']).toEqual([]);
        expect(window.productsDB['Delta Kit']).toEqual([{ item_key: 'RAW-3', quantity: 1 }]);

        const ups = sb.log.updates.map((u) => [u.table, u.col, u.val]).sort();
        expect(ups).toEqual([
            ['product_recipes', 'product_item_uuid', 'uuid-bravo'],
            ['product_recipes', 'product_item_uuid', 'uuid-charlie']
        ]);
        sb.log.updates.forEach((u) => {
            expect(JSON.stringify(u.payload.components)).not.toContain('Alpha Kit');
        });

        expect(window.currentProduct).toBeNull();
        expect(window.populateDropdowns).toHaveBeenCalled();
        expect(window.renderProductList).toHaveBeenCalled();
        expect($('recipeModalConfirmBtn').textContent).toBe('✅ DONE!');
        expect(isShown($('recipeActionModal'))).toBe(false);
        expect(window.showToast).not.toHaveBeenCalled();
    });

    test('a fault in the screen clean-up after a real delete does not turn it into an error', async () => {
        window.populateDropdowns = jest.fn(() => { throw new Error('render fault'); });
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect(sb.log.deletes).toHaveLength(1);
        expect($('recipeModalConfirmBtn').textContent).toBe('✅ DONE!');
        expect(isShown($('recipeActionModal'))).toBe(false);
        expect(window.productsDB['Alpha Kit']).toBeUndefined();
        expect(window.currentProduct).toBeNull();
        expect(window.renderProductList).toHaveBeenCalled();
        expect(window.sysLog.mock.calls.some((c) => c[1] === true)).toBe(true);
    });

    test('failed part-list saves after a real delete are reported with a fixed text (error result)', async () => {
        sb = makeClient({ prUpdate: (uuid) => (uuid === 'uuid-bravo' ? { data: null, error: { code: '42501', message: SECRET } } : { data: null, error: null }) });
        window.supabaseClient = sb.client;
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect(sb.log.updates).toHaveLength(2);
        expect($('recipeModalConfirmBtn').textContent).toBe('✅ DONE!');
        expect(isShown($('recipeActionModal'))).toBe(false);
        expect(window.currentProduct).toBeNull();
        expect(window.renderProductList).toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(MSG.partListSave, 'error');
        expect(window.sysLog.mock.calls.some((c) => String(c[0]).includes(MSG.partListSave) && c[1] === true)).toBe(true);
        expectNoRaw();
    });

    test('failed part-list saves after a real delete are reported with a fixed text (rejected call)', async () => {
        sb = makeClient({ prUpdate: (uuid) => (uuid === 'uuid-charlie' ? new Error(SECRET) : { data: null, error: null }) });
        window.supabaseClient = sb.client;
        window.showRecipeModal('delete');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalConfirmBtn').textContent).toBe('✅ DONE!');
        expect(isShown($('recipeActionModal'))).toBe(false);
        expect(window.renderProductList).toHaveBeenCalled();
        expect(window.showToast).toHaveBeenCalledWith(MSG.partListSave, 'error');
        expectNoRaw();
    });

    test('double-click: a second confirm while the first is running sends only one delete', async () => {
        const d = deferred();
        sb = makeClient({ flcDelete: () => d.promise });
        window.supabaseClient = sb.client;
        window.showRecipeModal('delete');
        const p1 = window.submitRecipeModal();
        const p2 = window.submitRecipeModal();
        d.resolve({ data: null, error: null });
        await Promise.all([p1, p2]);
        expect(sb.log.deletes).toHaveLength(1);
        expect(window.productsDB['Alpha Kit']).toBeUndefined();
    });

    test('no recipe selected: nothing is deleted (as before)', async () => {
        window.currentProduct = null;
        await window.submitRecipeModal();
        expect(sb.log.deletes).toHaveLength(0);
    });
});

// ---------------------------------------------------------------------------------------------
// Create Recipe
// ---------------------------------------------------------------------------------------------
describe('Create Recipe', () => {
    const openCreate = (name) => {
        window.showRecipeModal('create');
        $('recipeModalInput').value = name;
    };

    test('success is unchanged: both rows written, lists refreshed, window closed', async () => {
        openCreate('Echo Kit');
        await window.submitRecipeModal();
        expect(sb.log.inserts.map((i) => i.table)).toEqual(['full_landed_costs', 'product_recipes']);
        expect(sb.log.inserts[0].row.item_name).toBe('Echo Kit');
        expect(sb.log.inserts[1].row.product_item_uuid).toBe('uuid-new');
        expect(window.productsDB['Echo Kit']).toEqual([]);
        expect(window.uuidMap['RECIPE:::Echo Kit']).toBe('uuid-new');
        expect(window.currentProduct).toBe('Echo Kit');
        expect(window.renderProductList).toHaveBeenCalled();
        expect(window.renderProductBOM).toHaveBeenCalled();
        expect(window.populateDropdowns).toHaveBeenCalled();
        expect($('recipeModalConfirmBtn').textContent).toBe('✅ DONE!');
        expect(isShown($('recipeActionModal'))).toBe(false);
    });

    test('master row insert error: fixed text, window open, memory rolled back so a retry works', async () => {
        sb = makeClient({ flcInsert: { data: null, error: { code: '23505', message: SECRET } } });
        window.supabaseClient = sb.client;
        openCreate('Echo Kit');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalConfirmBtn').textContent).toContain(MSG.createFailed);
        expect($('recipeModalConfirmBtn').textContent).not.toContain('DONE');
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect($('recipeModalText').textContent).toBe(MSG.createFailed);
        expect(isRed($('recipeModalText'))).toBe(true);
        expect(window.productsDB['Echo Kit']).toBeUndefined();
        expect(window.laborDB['Echo Kit']).toBeUndefined();
        expect(sb.log.inserts.map((i) => i.table)).toEqual(['full_landed_costs']);
        expect(window.currentProduct).toBe('Alpha Kit');
        expect(window.renderProductList).not.toHaveBeenCalled();
        expectNoRaw();

        sb = makeClient();
        window.supabaseClient = sb.client;
        jest.advanceTimersByTime(1000);
        openCreate('Echo Kit');
        expect(isRed($('recipeModalText'))).toBe(false);
        await window.submitRecipeModal();
        expect(window.productsDB['Echo Kit']).toEqual([]);
        expect(isShown($('recipeActionModal'))).toBe(false);
    });

    test('master row insert rejects: fixed text, window open', async () => {
        sb = makeClient({ flcInsert: new Error(SECRET) });
        window.supabaseClient = sb.client;
        openCreate('Echo Kit');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalText').textContent).toBe(MSG.createFailed);
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect(window.productsDB['Echo Kit']).toBeUndefined();
        expectNoRaw();
    });

    test('recipe row insert error: fixed text, window open, the just-created master row is removed', async () => {
        sb = makeClient({ prInsert: { data: null, error: { code: '42501', message: SECRET } } });
        window.supabaseClient = sb.client;
        openCreate('Echo Kit');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalConfirmBtn').textContent).toContain(MSG.createFailed);
        expect(isShown($('recipeActionModal'))).toBe(true);
        expect($('recipeModalText').textContent).toBe(MSG.createFailed);
        expect(window.productsDB['Echo Kit']).toBeUndefined();
        expect(window.uuidMap['RECIPE:::Echo Kit']).toBeUndefined();
        expect(window.uuidToNameMap['uuid-new']).toBeUndefined();
        expect(sb.log.deletes).toEqual([{ table: 'full_landed_costs', col: 'item_uuid', val: 'uuid-new' }]);
        expect(window.currentProduct).toBe('Alpha Kit');
        expectNoRaw();
    });

    test('recipe row insert rejects: fixed text, window open', async () => {
        sb = makeClient({ prInsert: new Error(SECRET) });
        window.supabaseClient = sb.client;
        openCreate('Echo Kit');
        await expect(window.submitRecipeModal()).resolves.toBeUndefined();
        expect($('recipeModalText').textContent).toBe(MSG.createFailed);
        expect(isShown($('recipeActionModal'))).toBe(true);
        expectNoRaw();
    });
});

// ---------------------------------------------------------------------------------------------
// Error mapper
// ---------------------------------------------------------------------------------------------
describe('mapRecipeDeleteError', () => {
    test('is exposed on window', () => {
        expect(typeof window.mapRecipeDeleteError).toBe('function');
    });

    test.each([
        [{ code: '23503', message: RAW }, MSG.hasSales],
        [{ code: 23503, message: RAW }, MSG.hasSales],
        [null, MSG.deleteFailed],
        [undefined, MSG.deleteFailed],
        [{}, MSG.deleteFailed],
        [{ code: '23505', message: SECRET }, MSG.deleteFailed],
        [{ code: '42501', message: SECRET, details: SECRET, hint: SECRET }, MSG.deleteFailed],
        [{ message: SECRET }, MSG.deleteFailed]
    ])('%j -> fixed text', (err, expected) => {
        const out = window.mapRecipeDeleteError(err);
        expect(out).toBe(expected);
        expect(out).not.toContain(SECRET);
        expect(out).not.toContain('fk_sl_recipe');
    });
});

// ---------------------------------------------------------------------------------------------
// Source pins
// ---------------------------------------------------------------------------------------------
describe('source pins', () => {
    const slice = (src, startMarker, endMarker) => {
        const a = src.indexOf(startMarker);
        const b = src.indexOf(endMarker, a + startMarker.length);
        return a !== -1 && b > a ? src.slice(a, b) : '';
    };
    const DELETE_FN = slice(BOM_SRC, 'window.executeDeleteCurrentProduct = async function', 'window.autoCreateCustomLabel');
    const CREATE_FN = slice(BOM_SRC, 'window.executeCreateNewProduct = async function', 'window.executeDeleteCurrentProduct = async function');
    const SUBMIT_FN = slice(BOM_SRC, 'window.submitRecipeModal = async function', 'window.executeCreateNewProduct = async function');

    test('the slices were found', () => {
        expect(DELETE_FN.length).toBeGreaterThan(0);
        expect(CREATE_FN.length).toBeGreaterThan(0);
        expect(SUBMIT_FN.length).toBeGreaterThan(0);
    });

    test('database error text is never copied into an Error', () => {
        expect(DELETE_FN).not.toMatch(/new Error\(\s*\w+\.message\s*\)/);
        expect(CREATE_FN).not.toMatch(/new Error\(\s*\w+\.message\s*\)/);
    });

    test('the message is set with textContent and no innerHTML is used', () => {
        expect(SUBMIT_FN).toMatch(/\.textContent\s*=/);
        expect(SUBMIT_FN).not.toMatch(/innerHTML/);
        expect(DELETE_FN).not.toMatch(/innerHTML/);
        expect(CREATE_FN).not.toMatch(/innerHTML/);
    });

    test('no banned safeHTML ternary in bom-module.js', () => {
        expect(BOM_SRC).not.toMatch(/window\.safeHTML\s*\?/);
    });

    test('the real executeWithButtonAction still rethrows in its error branch', () => {
        const wrap = slice(CORE_SRC, 'async function executeWithButtonAction', 'finally');
        expect(wrap.length).toBeGreaterThan(0);
        expect(wrap).toMatch(/catch\s*\(\s*e\s*\)\s*\{[\s\S]*throw e;/);
    });
});

// ---------------------------------------------------------------------------------------------
// Migration and rollback files (static)
// ---------------------------------------------------------------------------------------------
describe('migration: sales link refuses deleting a recipe with sales history', () => {
    const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
    const files = fs.readdirSync(MIG_DIR).filter((f) => /_sales_link_refuse_recipe_delete\.sql$/.test(f));
    const RAW_SQL = files.length === 1 ? fs.readFileSync(path.join(MIG_DIR, files[0]), 'utf8') : '';
    const strip = (sql) => sql.replace(/\r\n/g, '\n').replace(/--[^\n]*/g, '');
    const SQL = strip(RAW_SQL);
    const norm = SQL.replace(/\s+/g, ' ');
    const TEN = ['fk_sa_recipe', 'fk_pack_sop_recipe', 'fk_recipes_product', 'fk_recipes_filament', 'fk_wo_product',
        'fk_label_product', 'fk_prod_sop_product', 'fk_pq_part', 'fk_inv_consumption_item', 'fk_inv_adj_item'];

    test('exactly one migration file exists and it sorts after 20261227120000', () => {
        expect(files).toHaveLength(1);
        expect(files[0] > '20261227120000').toBe(true);
    });

    test('one transaction with a lock timeout', () => {
        expect(SQL.trim()).toMatch(/^BEGIN;/);
        expect(SQL.trim()).toMatch(/COMMIT;$/);
        expect(norm).toMatch(/SET LOCAL lock_timeout = '5s';/);
    });

    test('header names the plan, the rollback file and the apply command, and warns against db push', () => {
        expect(RAW_SQL).toContain('docs/plans/chore-pending-db-item.md');
        expect(RAW_SQL).toContain('docs/plans/chore-pending-db-item_ROLLBACK.sql');
        expect(RAW_SQL).toContain('npx supabase db query --linked -f supabase/migrations/' + files[0]);
    });

    test('drops and re-adds fk_sl_recipe with ON DELETE RESTRICT ON UPDATE NO ACTION on the same columns', () => {
        expect(norm).toMatch(/ALTER TABLE public\.sales_ledger DROP CONSTRAINT IF EXISTS fk_sl_recipe;/);
        expect(norm).toMatch(/ALTER TABLE public\.sales_ledger ADD CONSTRAINT fk_sl_recipe FOREIGN KEY \(recipe_item_uuid\) REFERENCES public\.full_landed_costs ?\(item_uuid\) ON DELETE RESTRICT ON UPDATE NO ACTION;/);
        const add = (norm.match(/ADD CONSTRAINT fk_sl_recipe[^;]*;/) || [''])[0];
        expect(add).not.toMatch(/DEFERRABLE/i);
        expect(add).not.toMatch(/NOT VALID/i);
        expect(add).not.toMatch(/MATCH FULL/i);
    });

    test('ALTER TABLE only touches public.sales_ledger', () => {
        const alters = norm.match(/ALTER TABLE\s+[^\s;]+/gi) || [];
        expect(alters.length).toBeGreaterThanOrEqual(2);
        alters.forEach((a) => expect(a).toBe('ALTER TABLE public.sales_ledger'));
    });

    test('no rule, right, column, table or schema-cache change', () => {
        [/CREATE POLICY/i, /DROP POLICY/i, /ALTER POLICY/i, /\bGRANT\s/i, /\bREVOKE\s/i, /ALTER\s+COLUMN/i, /ADD\s+COLUMN/i,
            /DROP\s+TABLE/i, /CREATE\s+TABLE/i, /TRUNCATE\s/i, /NOTIFY/i, /db push/i, /\bINSERT\s+INTO\b/i,
            /\bUPDATE\s+public\./i, /ROW LEVEL SECURITY/i].forEach((re) => expect(SQL).not.toMatch(re));
    });

    test('the only data statement is the proof delete inside the expected-refusal block', () => {
        const dels = SQL.match(/\bDELETE\s+FROM\b/gi) || [];
        expect(dels).toHaveLength(1);
        const at = SQL.search(/\bDELETE\s+FROM\s+public\.full_landed_costs\b/i);
        expect(at).toBeGreaterThan(-1);
        const after = SQL.slice(at);
        const handler = after.search(/EXCEPTION\s+WHEN\s+foreign_key_violation\s+THEN/i);
        expect(handler).toBeGreaterThan(-1);
        // An unexpected success raises an ordinary error (not swallowed) before the handler.
        expect(after.slice(0, handler)).toMatch(/RAISE EXCEPTION/);
        // Only the foreign-key refusal is swallowed: no catch-all handler.
        expect(SQL).not.toMatch(/WHEN\s+OTHERS/i);
    });

    test('self-check: the new rule, the ten cascading links, counts, rules, row security and rights', () => {
        expect(SQL).toMatch(/RAISE EXCEPTION/);
        expect(SQL).toMatch(/confdeltype\s*(=|<>)\s*'r'/);
        expect(SQL).toMatch(/confupdtype\s*(=|<>)\s*'a'/);
        expect(SQL).toMatch(/condeferrable/);
        expect(SQL).toMatch(/convalidated/);
        expect(SQL).toMatch(/confdeltype\s*(=|<>)\s*'c'/);
        TEN.forEach((n) => expect(SQL).toContain(`'${n}'`));
        expect(SQL).toMatch(/pg_policies/);
        expect(SQL).toMatch(/relrowsecurity/);
        expect(SQL).toMatch(/relacl/);
        expect(SQL).toMatch(/proacl/);
        expect(SQL).toMatch(/pg_get_constraintdef/);
        expect(SQL).toMatch(/set_config/);
        expect(SQL).toMatch(/current_setting/);
    });

    test('comment on the constraint records the owner decision', () => {
        expect(norm).toMatch(/COMMENT ON CONSTRAINT fk_sl_recipe ON public\.sales_ledger IS/);
    });
});

describe('rollback file', () => {
    const RB_PATH = path.join(ROOT, 'docs', 'plans', 'chore-pending-db-item_ROLLBACK.sql');
    const RB_RAW = fs.existsSync(RB_PATH) ? fs.readFileSync(RB_PATH, 'utf8') : '';
    const RB = RB_RAW.replace(/\r\n/g, '\n').replace(/--[^\n]*/g, '');
    const norm = RB.replace(/\s+/g, ' ');

    test('exists and restores ON DELETE CASCADE ON UPDATE NO ACTION in one transaction', () => {
        expect(RB_RAW.length).toBeGreaterThan(0);
        expect(RB.trim()).toMatch(/^BEGIN;/);
        expect(RB.trim()).toMatch(/COMMIT;$/);
        expect(norm).toMatch(/SET LOCAL lock_timeout = '5s';/);
        expect(norm).toMatch(/ALTER TABLE public\.sales_ledger DROP CONSTRAINT IF EXISTS fk_sl_recipe;/);
        expect(norm).toMatch(/ALTER TABLE public\.sales_ledger ADD CONSTRAINT fk_sl_recipe FOREIGN KEY \(recipe_item_uuid\) REFERENCES public\.full_landed_costs ?\(item_uuid\) ON DELETE CASCADE ON UPDATE NO ACTION;/);
    });

    test('has a self-check and moves no data', () => {
        expect(RB).toMatch(/RAISE EXCEPTION/);
        expect(RB).toMatch(/confdeltype\s*(=|<>)\s*'c'/);
        [/\bDELETE\s+FROM\b/i, /\bINSERT\s+INTO\b/i, /\bUPDATE\s+public\./i, /TRUNCATE\s/i, /\bGRANT\s/i, /\bREVOKE\s/i, /POLICY/i, /NOTIFY/i]
            .forEach((re) => expect(RB).not.toMatch(re));
    });

    test('notes that the screen fix works with either rule', () => {
        expect(RB_RAW).toMatch(/screen/i);
    });
});
