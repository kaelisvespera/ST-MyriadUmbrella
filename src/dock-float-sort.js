export function installDockSort(dialog, list, onMove) {
    const panel = list.closest('[role="tabpanel"]');
    const body = dialog.querySelector('.manager-body');
    const tabs = dialog.querySelector('.manager-tabs');
    const win = dialog.ownerDocument.defaultView;
    let cancelDrag;

    function start(event) {
        const handle = event.target.closest('[data-sort-handle]');
        const source = handle?.closest('[data-item-key]');
        if (cancelDrag || !source || source.parentElement !== list || list.childElementCount < 2
            || !event.isPrimary || event.button !== 0) return;

        const id = event.pointerId;
        const root = list.getRootNode();
        const listeners = new AbortController();
        const changes = new MutationObserver(cancel);
        const options = { signal: listeners.signal };
        let x = event.clientX, y = event.clientY;
        const startY = y;
        let dragging = false, target = null, frame = 0;

        function mark(row) {
            if (target === row) return;
            target?.classList.remove('sort-before', 'sort-after');
            target = row;
            if (target) {
                const followsSource = source.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING;
                target.classList.add(followsSource ? 'sort-after' : 'sort-before');
            }
        }
        function hit() {
            // Pointer capture keeps move/up on the list. Hit-test the shadow tree
            // independently so releasing over the sticky tabs or backdrop cancels.
            const row = root.elementFromPoint(x, y)?.closest('[data-item-key]');
            return row?.parentElement === list && row !== source ? row : null;
        }
        function cancel() {
            listeners.abort();
            changes.disconnect();
            win.cancelAnimationFrame(frame);
            mark(null);
            source.classList.remove('sort-source');
            if (list.hasPointerCapture(id)) list.releasePointerCapture(id);
            cancelDrag = null;
        }
        function update() {
            frame = 0;
            if (!dialog.open || source.parentElement !== list) { cancel(); return; }
            const box = body.getBoundingClientRect();
            if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) {
                const top = Math.max(box.top, tabs.getBoundingClientRect().bottom);
                const edge = Math.min(40, (box.bottom - top) / 3);
                const before = body.scrollTop;
                if (edge > 0 && y < top + edge) body.scrollTop -= Math.ceil(Math.min(1, (top + edge - y) / edge) * 10);
                else if (edge > 0 && y > box.bottom - edge) body.scrollTop += Math.ceil((y - box.bottom + edge) / edge * 10);
                if (body.scrollTop !== before) frame = win.requestAnimationFrame(update);
            }
            mark(hit());
        }
        function move(e) {
            if (e.pointerId !== id) return;
            x = e.clientX; y = e.clientY;
            if (!dragging) {
                if (Math.abs(y - startY) < 5) return;
                dragging = true;
                source.classList.add('sort-source');
            }
            if (!frame) frame = win.requestAnimationFrame(update);
        }
        function finish(e) {
            if (e.pointerId !== id) return;
            x = e.clientX; y = e.clientY;
            const dest = dragging && dialog.open && source.parentElement === list && hit();
            cancel();
            if (dest) onMove(source.dataset.itemKey, dest.dataset.itemKey);
        }

        cancelDrag = cancel;
        list.setPointerCapture(id);
        // Switching tabs or rebuilding choices invalidates this gesture, even
        // if a row with the same key is visible again before pointerup.
        changes.observe(list, { childList: true });
        if (panel) changes.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
        list.addEventListener('pointermove', move, options);
        list.addEventListener('pointerup', finish, options);
        list.addEventListener('pointercancel', e => { if (e.pointerId === id) cancel(); }, options);
        list.addEventListener('lostpointercapture', e => { if (e.pointerId === id && e.target === list) cancel(); }, options);
        dialog.addEventListener('close', cancel, options);
        win.addEventListener('blur', cancel, options);
    }

    list.addEventListener('pointerdown', start);
    return () => { cancelDrag?.(); list.removeEventListener('pointerdown', start); };
}
