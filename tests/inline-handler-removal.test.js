/**
 * chore/backend-security-hardening Batch 5 - the last inline event-handler attributes in index.html
 * are gone. Hover looks moved to stylesheet classes (base look stays inline, so the hover rules carry
 * !important); the snapshot dashboard divider uses a data-mousedown delegator token.
 * Reads index.html as text; no copy of production logic lives in this file.
 * Plan: docs/plans/chore-backend-security-hardening-pass5.md (Step 1).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

/** The main stylesheet: the first <style> block in index.html. */
const MAIN_STYLE = (() => {
    const open = INDEX_HTML.search(/<style\b[^>]*>/i);
    const start = INDEX_HTML.indexOf('>', open) + 1;
    const end = INDEX_HTML.indexOf('</style>', start);
    return open === -1 || end === -1 ? '' : INDEX_HTML.slice(start, end);
})();
const ALL_STYLES = [...INDEX_HTML.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');

// Converted elements -> new class; declarations copied from the old onmouseover handlers.
const HOVER_RULES = {
    'sop-source-webcam-card': [['border-color', '#f59e0b']],
    'sop-source-remote-card': [['border-color', '#0ea5e9']],
    'stockz-audit-stepper-btn': [['background', 'rgba(14,165,233,0.1)'], ['border-color', '#0ea5e9']],
    'stockz-audit-leadtime-btn': [['background', 'rgba(20,184,166,0.15)']],
    'stockz-audit-clear-btn': [['background', 'rgba(239,68,68,0.15)']],
    'stockz-audit-refresh-btn': [['background', 'rgba(14,165,233,0.1)']],
};
const CONVERTED = [
    ['click_startSOPWebcamMode', 'sop-source-webcam-card'],
    ['click_startSOPRemoteMobileMode', 'sop-source-remote-card'],
    ['click_decrementStockzAuditDelta', 'stockz-audit-stepper-btn'],
    ['click_incrementStockzAuditDelta', 'stockz-audit-stepper-btn'],
    ['click_decrementStockzAuditCount', 'stockz-audit-stepper-btn'],
    ['click_incrementStockzAuditCount', 'stockz-audit-stepper-btn'],
    ['click_window_editGlobalLeadTime', 'stockz-audit-leadtime-btn'],
    ['click_clearStockzAuditHistory', 'stockz-audit-clear-btn'],
    ['click_refreshStockzAuditHistory', 'stockz-audit-refresh-btn'],
];
// Their old hover never showed (the class sets the same properties with !important), so the handlers
// were deleted and no hover class was added. Their class list must stay exactly as it was.
const SUPPRESSED = [
    ['click_backToSOPCameraSelection', ['btn-red-muted']],
    ['click_discardRemoteMobileStagedPhotos', ['btn-red-muted']],
    ['click_saveRemoteMobileStagedPhotos', ['btn-green']],
];
const RESIZER_TOKEN = 'mousedown_initSnapshotDashboardResize_event';

function tagByAttr(attr, value) {
    const re = new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\s${attr}="${value}"[^>]*>`, 'gi');
    return INDEX_HTML.match(re) || [];
}

function classesOf(tag) {
    const m = tag.match(/\sclass="([^"]*)"/i);
    return m ? m[1].trim().split(/\s+/) : [];
}

function hasInlineHandler(tag) {
    return /\son[a-z]+\s*=\s*["']/i.test(tag);
}

function stripCssComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Every `.name:hover { ... }` rule body in the given CSS, with the brace depth where it starts. */
function hoverRules(css, name) {
    const clean = stripCssComments(css);
    const re = new RegExp(`\\.${name}:hover\\s*\\{([^}]*)\\}`, 'g');
    return [...clean.matchAll(re)].map((m) => {
        let depth = 0;
        for (const c of clean.slice(0, m.index)) {
            if (c === '{') depth++;
            else if (c === '}') depth--;
        }
        return { body: m[1], depth };
    });
}

function declarations(body) {
    return body
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => {
            const m = d.match(/^([a-z-]+)\s*:\s*(.+?)\s*(!important)?$/i);
            return m ? { prop: m[1].toLowerCase(), value: m[2].replace(/\s+/g, '').toLowerCase(), important: Boolean(m[3]) } : { raw: d };
        });
}

describe('inline handler removal (Batch 5)', () => {
    test('no onmouseover, onmouseout or onmousedown attribute anywhere in index.html', () => {
        expect(INDEX_HTML.match(/\sonmouse(?:over|out|down)\s*=/gi) || []).toEqual([]);
    });

    test.each(CONVERTED)('%s carries %s and no inline handler', (token, cls) => {
        const tags = tagByAttr('data-click', token);
        expect(tags).toHaveLength(1);
        expect(classesOf(tags[0])).toContain(cls);
        expect(hasInlineHandler(tags[0])).toBe(false);
    });

    test.each(Object.entries(HOVER_RULES))('.%s:hover in the main stylesheet has the exact declarations, each !important', (cls, expected) => {
        const rules = hoverRules(MAIN_STYLE, cls);
        expect(rules).toHaveLength(1);
        expect(rules[0].depth).toBe(0); // top level, not inside an @media block
        const got = declarations(rules[0].body);
        expect(got).toEqual(expected.map(([prop, value]) => ({ prop, value, important: true })));
    });

    test.each(Object.keys(HOVER_RULES))('class %s is defined exactly once across the page styles', (cls) => {
        const selectors = stripCssComments(ALL_STYLES).match(new RegExp(`\\.${cls}(?![\\w-])`, 'g')) || [];
        expect(selectors).toHaveLength(1);
    });

    test.each(SUPPRESSED)('%s keeps exactly its classes %j and has no inline handler', (token, classes) => {
        const tags = tagByAttr('data-click', token);
        expect(tags).toHaveLength(1);
        expect(classesOf(tags[0])).toEqual(classes);
        expect(hasInlineHandler(tags[0])).toBe(false);
    });

    test('#snapshotDashboardResizer is an h-resizer wired by the data-mousedown token', () => {
        const tags = tagByAttr('id', 'snapshotDashboardResizer');
        expect(tags).toHaveLength(1);
        expect(classesOf(tags[0])).toEqual(['h-resizer']);
        expect(tags[0]).toContain(`data-mousedown="${RESIZER_TOKEN}"`);
        expect(hasInlineHandler(tags[0])).toBe(false);
    });

    describe('helper self-tests', () => {
        test('declarations() reads prop, value and !important', () => {
            expect(declarations(' background: rgba(1, 2, 3, 0.1) !important; border-color:#fff ')).toEqual([
                { prop: 'background', value: 'rgba(1,2,3,0.1)', important: true },
                { prop: 'border-color', value: '#fff', important: false },
            ]);
        });

        test('hoverRules() reports the brace depth (a rule inside @media is depth 1)', () => {
            const css = '.a:hover { color:red; } @media (max-width: 10px) { .b:hover { color:blue; } }';
            expect(hoverRules(css, 'a')[0].depth).toBe(0);
            expect(hoverRules(css, 'b')[0].depth).toBe(1);
        });

        test('hasInlineHandler() spots an on<event> attribute', () => {
            expect(hasInlineHandler('<div onmouseover="x()">')).toBe(true);
            expect(hasInlineHandler('<div data-click="x">')).toBe(false);
        });
    });
});
