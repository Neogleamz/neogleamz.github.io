    // --- NATIVE EVENT DISPATCHERS FOR EDITZ TAB (Bypassing DOMPurify) ---
    window.keyup_window_updateColumnFilter = function(input) {
        let k = input.getAttribute('data-colkey');
        let isSimple = input.getAttribute('data-issimple') === 'true';
        if (typeof window.updateColumnFilter === 'function') {
            window.updateColumnFilter(k, input.value, isSimple);
        }
    };
    window.keyup_window_updateInvColumnFilter = function(input) {
        let k = input.getAttribute('data-colkey');
        if (typeof window.updateInvColumnFilter === 'function') {
            window.updateInvColumnFilter(k, input.value);
        }
    };
    window.focus_storeOldVal = function(cell) {
        if (typeof storeOldVal === 'function') storeOldVal(cell);
    };
    window.blur_updateDBCell = function(cell) {
        let rowKey = cell.getAttribute('data-rowkey');
        let k = cell.getAttribute('data-colkey');
        let isN = cell.getAttribute('data-isn') === 'true';
        if (typeof updateDBCell === 'function') updateDBCell(cell, rowKey, k, isN);
    };
    window.change_window_onEditzBulkChange = function(input) {
        let rowKey = input.getAttribute('data-rowkey');
        let k = input.getAttribute('data-colkey');
        let isN = input.getAttribute('data-isn') === 'true';
        if (typeof window.onEditzBulkChange === 'function') window.onEditzBulkChange(input, rowKey, k, isN);
    };
