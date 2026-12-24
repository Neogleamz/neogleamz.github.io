/**
 * @jest-environment jsdom
 *
 * chore/backend-security-hardening Batch 4 - Force Sync Enter key moves from an inline attribute to
 * the event delegator (token keydown_enter_triggerForceSync on #forceSyncInput).
 * Loads the REAL system-event-delegator.js; window.triggerForceSync is a stub. No copy of production
 * logic lives in this file. Plan: docs/plans/chore-backend-security-hardening-pass4.md (Step 1).
 */

const TOKEN = 'keydown_enter_triggerForceSync';

const FIXTURE = `
    <div id="forceSyncModal">
        <input type="text" id="forceSyncInput" data-keydown="${TOKEN}">
        <input type="text" id="otherInput">
    </div>
`;

function press(target, key, extra = {}) {
    const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
    target.dispatchEvent(ev);
    return ev;
}

let input;
let other;

beforeAll(() => {
    document.body.innerHTML = FIXTURE;
    window.sysLog = jest.fn();
    require('../assets/js/system-event-delegator.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    input = document.getElementById('forceSyncInput');
    other = document.getElementById('otherInput');
});

beforeEach(() => {
    window.sysLog = jest.fn();
    window.triggerForceSync = jest.fn();
});

describe('Force Sync Enter key (delegated keydown)', () => {
    test('Enter in the Force Sync box calls triggerForceSync exactly once', () => {
        press(input, 'Enter');
        expect(window.triggerForceSync).toHaveBeenCalledTimes(1);
    });

    test.each(['a', 'Tab', 'Escape', '1'])('key %s does nothing and logs nothing', (key) => {
        press(input, key);
        expect(window.triggerForceSync).not.toHaveBeenCalled();
        expect(window.sysLog).not.toHaveBeenCalled();
    });

    test('Enter that confirms an IME composition does nothing', () => {
        const ev = press(input, 'Enter', { isComposing: true });
        expect(ev.isComposing).toBe(true);
        expect(window.triggerForceSync).not.toHaveBeenCalled();
        expect(window.sysLog).not.toHaveBeenCalled();
    });

    test('Enter in an element without the token does nothing', () => {
        press(other, 'Enter');
        press(document.body, 'Enter');
        expect(window.triggerForceSync).not.toHaveBeenCalled();
    });

    test('the listener reads the function at fire time (a later wrapper is the one called)', () => {
        const wrapper = jest.fn();
        window.triggerForceSync = wrapper;
        press(input, 'Enter');
        expect(wrapper).toHaveBeenCalledTimes(1);
    });

    test('a missing triggerForceSync is tolerated', () => {
        delete window.triggerForceSync;
        expect(() => press(input, 'Enter')).not.toThrow();
    });

    test('an error thrown by triggerForceSync is caught and logged, not escaped', () => {
        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const windowErrors = [];
        const onError = (e) => windowErrors.push(e);
        window.addEventListener('error', onError);
        window.triggerForceSync = jest.fn(() => { throw new Error('boom'); });
        try {
            press(input, 'Enter');
            expect(window.triggerForceSync).toHaveBeenCalledTimes(1);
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
