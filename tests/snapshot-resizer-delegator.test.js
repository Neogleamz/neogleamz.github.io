/**
 * @jest-environment jsdom
 *
 * chore/backend-security-hardening Batch 5 - the snapshot dashboard divider moves from an inline
 * onmousedown attribute to the event delegator (token mousedown_initSnapshotDashboardResize_event on
 * #snapshotDashboardResizer). Loads the REAL system-event-delegator.js; window.initSnapshotDashboardResize
 * is a stub. No copy of production logic lives in this file.
 * Plan: docs/plans/chore-backend-security-hardening-pass5.md (Step 1).
 */

const TOKEN = 'mousedown_initSnapshotDashboardResize_event';

const FIXTURE = `
    <div id="snapshotDashboard">
        <div id="snapshotLeftPane"></div>
        <div id="snapshotDashboardResizer" class="h-resizer" data-mousedown="${TOKEN}"><span id="resizerChild"></span></div>
        <div id="otherPane"></div>
    </div>
`;

function mousedown(target, clientX = 321) {
    const ev = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX, clientY: 10 });
    target.dispatchEvent(ev);
    return ev;
}

let resizer;
let child;
let other;

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    window.sysLog = jest.fn();
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    resizer = document.getElementById('snapshotDashboardResizer');
    child = document.getElementById('resizerChild');
    other = document.getElementById('otherPane');
});

beforeEach(() => {
    window.sysLog = jest.fn();
    window.initSnapshotDashboardResize = jest.fn();
});

describe('snapshot dashboard divider (delegated mousedown)', () => {
    test('mousedown on the divider calls initSnapshotDashboardResize once with the same event', () => {
        const ev = mousedown(resizer, 321);
        expect(window.initSnapshotDashboardResize).toHaveBeenCalledTimes(1);
        const [arg] = window.initSnapshotDashboardResize.mock.calls[0];
        expect(arg).toBe(ev);
        expect(arg.clientX).toBe(321);
    });

    test('mousedown on a child of the divider is routed the same way', () => {
        mousedown(child, 55);
        expect(window.initSnapshotDashboardResize).toHaveBeenCalledTimes(1);
        expect(window.initSnapshotDashboardResize.mock.calls[0][0].clientX).toBe(55);
    });

    test('mousedown on an element without the token does nothing', () => {
        mousedown(other);
        mousedown(document.body);
        expect(window.initSnapshotDashboardResize).not.toHaveBeenCalled();
    });

    test('a missing initSnapshotDashboardResize is tolerated', () => {
        delete window.initSnapshotDashboardResize;
        expect(() => mousedown(resizer)).not.toThrow();
    });

    test('an error thrown by initSnapshotDashboardResize is caught and logged, not escaped', () => {
        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const windowErrors = [];
        const onError = (e) => windowErrors.push(e);
        window.addEventListener('error', onError);
        window.initSnapshotDashboardResize = jest.fn(() => { throw new Error('boom'); });
        try {
            mousedown(resizer);
            expect(window.initSnapshotDashboardResize).toHaveBeenCalledTimes(1);
            expect(windowErrors).toHaveLength(0);
            const errorLines = window.sysLog.mock.calls.filter((c) => c[1] === true);
            expect(errorLines).toHaveLength(1);
            expect(errorLines[0][0]).toContain(TOKEN);
            expect(errorLines[0][0]).toContain('boom');
        } finally {
            window.removeEventListener('error', onError);
            consoleSpy.mockRestore();
        }
    });
});
