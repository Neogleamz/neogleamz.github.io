/**
 * @jest-environment jsdom
 *
 * Retirement guard: the old Actual Net popup code and its click-router cases, repaint-list entry and
 * lint globals were removed once PROFIT FORENSICZ took over the ACTUAL NET button. This test keeps the
 * retired names from coming back and checks that the neighbouring Sandbox close path still works.
 * Plan: docs/plans/feat-profit-forensicz-phase-2-pass4.md (Step 1a).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const RETIRED_TOKENS = ['actualNet', 'ActualNet', '_netSortKey', 'net-modal', 'net-child'];
const TEXT_EXT = new Set(['.js', '.mjs', '.css', '.html', '.json', '.svg', '.txt', '.md']);

function listFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        return e.isDirectory() ? listFiles(full) : [full];
    });
}

describe('retired Actual Net code stays removed', () => {
    test('no retired name appears in index.html, assets/ or eslint.config.mjs', () => {
        const files = [path.join(ROOT, 'index.html'), path.join(ROOT, 'eslint.config.mjs')]
            .concat(listFiles(path.join(ROOT, 'assets')).filter((f) => TEXT_EXT.has(path.extname(f).toLowerCase())));
        const hits = [];
        files.forEach((f) => {
            const text = fs.readFileSync(f, 'utf8');
            RETIRED_TOKENS.forEach((t) => {
                if (text.includes(t)) hits.push(`${path.relative(ROOT, f).replace(/\\/g, '/')}: ${t}`);
            });
        });
        expect(hits).toEqual([]);
    });

    test('click router has no retired sort cases and keeps its neighbours', () => {
        const src = read('assets/js/system-event-delegator.js');
        expect(src).not.toContain('click_actualNetSort_');
        ['click_closeMathSimulator', 'click_commitSimToLedger', 'click_openLtvModal'].forEach((token) => {
            expect(src).toContain(token);
        });
    });

    test('realtime repaint list keeps the live simulator and CEO terminal repaints', () => {
        const src = read('assets/js/system-realtime-sync.js');
        const list = src.slice(src.indexOf('SALES_REPAINT_FNS = Object.freeze(['), src.indexOf(']);', src.indexOf('SALES_REPAINT_FNS = Object.freeze([')));
        expect(list).toContain('renderSimulatorOrder');
        expect(list).toContain('renderCeoTerminal');
        expect(list).not.toContain('renderActualNetList');
    });

    test('closeMathSimulator still signals sandbox-closed once, after the ledger re-render', () => {
        const src = read('assets/js/sales-module.js');
        const start = src.indexOf('function closeMathSimulator');
        const end = src.indexOf('function initMathSimulator');
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const order = [];
        const renderSalesTable = () => order.push('renderSalesTable');
        const filterSales = () => order.push('filterSales');
        const onClosed = () => order.push('event');
        window.addEventListener('neogleamz:sandbox-closed', onClosed);
        try {
            const fn = new Function('renderSalesTable', 'filterSales', `${src.slice(start, end)}\nreturn closeMathSimulator;`)(renderSalesTable, filterSales);
            fn();
        } finally {
            window.removeEventListener('neogleamz:sandbox-closed', onClosed);
        }
        expect(order).toEqual(['renderSalesTable', 'filterSales', 'event']);
    });
});
