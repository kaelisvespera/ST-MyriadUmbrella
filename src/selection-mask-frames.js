import { readChatViewport } from './viewport.js';

function clip(rect, left, top, right, bottom) {
    // A collapsed caret can have zero width, but must have a visible line height.
    if (!rect || rect.right < left || rect.left > right || rect.bottom <= top || rect.top >= bottom) return null;
    const x = Math.max(left, rect.left), y = Math.max(top, rect.top);
    const r = Math.min(right, rect.right), b = Math.min(bottom, rect.bottom);
    return b > y && r >= x ? { x, y, left: x, top: y, right: r, bottom: b, width: r - x, height: b - y } : null;
}

function readableDocument(frame) {
    if (frame.hasAttribute('sandbox') && !frame.sandbox.contains('allow-same-origin')) return null;
    return frame.contentDocument;
}

// Returns a projector for one layout pass. Re-read geometry after scrolling or resizing.
function projector(chat, chain) {
    const transforms = [];
    for (const frame of chain) {
        const rect = frame.getBoundingClientRect();
        if (!frame.offsetWidth || !frame.offsetHeight || !rect.width || !rect.height) return () => null;
        const style = frame.ownerDocument.defaultView.getComputedStyle(frame);
        const sx = rect.width / frame.offsetWidth, sy = rect.height / frame.offsetHeight;
        const padX = parseFloat(style.paddingLeft) || 0, padY = parseFloat(style.paddingTop) || 0;
        transforms.push({
            x: rect.left + (frame.clientLeft + padX) * sx,
            y: rect.top + (frame.clientTop + padY) * sy, sx, sy,
            width: frame.clientWidth - padX - (parseFloat(style.paddingRight) || 0),
            height: frame.clientHeight - padY - (parseFloat(style.paddingBottom) || 0),
        });
    }
    const view = readChatViewport(chat);
    if (!view.width || !view.height) return () => null;
    return rect => {
        for (let i = transforms.length - 1; i >= 0; i--) {
            const { x, y, sx, sy, width, height } = transforms[i];
            rect = clip(rect, 0, 0, width, height);
            if (!rect) return null;
            rect = {
                left: x + rect.left * sx, top: y + rect.top * sy,
                right: x + rect.right * sx, bottom: y + rect.bottom * sy,
            };
        }
        return clip(rect, view.left, view.top, view.left + view.width, view.top + view.height);
    };
}

/** Observe only while masking is enabled. A selected frame supplies display ranges, never chat edits. */
export function observeMaskFrames(chat, onSelection, onLayout) {
    let activeDoc = null;
    function forget(doc) {
        if (activeDoc !== doc) return;
        activeDoc = null;
        onSelection(null);
    }
    function layout() {
        if (activeDoc) onLayout();
    }
    function observe(root, chain) {
        const frame = chain.at(-1);
        const doc = frame ? root : chat.ownerDocument;
        const frames = new Map();
        let disposed = false;

        function selectionChanged() {
            const selection = doc.getSelection();
            if (!frame) {
                if (activeDoc && selection?.rangeCount && !selection.isCollapsed) forget(activeDoc);
                return;
            }
            const area = chain[0].closest('.mes_text'), row = area?.closest('.mes[mesid]');
            if (!row || !chat.contains(row) || selection?.rangeCount !== 1 || selection.isCollapsed) return forget(doc);
            const id = Number(row.getAttribute('mesid'));
            const range = selection.getRangeAt(0).cloneRange();
            const selected = range.toString();
            const element = node => node.nodeType === 1 ? node : node.parentElement;
            const control = node => element(node)?.closest('input,textarea,select,button,[contenteditable]:not([contenteditable="false"])');
            if (!Number.isSafeInteger(id) || id < 0 || !selected.trim() || !doc.body?.contains(range.commonAncestorContainer)
                || control(range.startContainer) || control(range.endContainer)) return forget(doc);
            const backwards = selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset;
            const connected = () => !disposed && chat.contains(row) && row.contains(area) && area.contains(chain[0])
                && row.getAttribute('mesid') === String(id) && chain.every(f => f.isConnected)
                && readableDocument(frame) === doc && doc.body?.contains(range.commonAncestorContainer);
            activeDoc = doc;
            onSelection({
                id, area, frame, doc, range, selected,
                getAnchorRect() {
                    if (!connected()) return null;
                    const project = projector(chat, chain);
                    const end = range.cloneRange();
                    end.collapse(backwards);
                    let rect = end.getBoundingClientRect();
                    if (!rect.height) {
                        const rects = range.getClientRects();
                        rect = rects[backwards ? 0 : rects.length - 1];
                    }
                    return rect ? project(rect) : null;
                },
                getClientRects() {
                    if (!connected()) return [];
                    const project = projector(chat, chain);
                    return Array.from(range.getClientRects(), project).filter(Boolean);
                },
            });
        }

        function add(child) {
            if (frames.has(child) || !root.contains(child) || (!frame && !child.closest('.mes[mesid] .mes_text'))) return;
            let current, stop;
            function load() {
                const next = readableDocument(child);
                if (current === next) return;
                stop?.();
                current = next;
                stop = next ? observe(next, [...chain, child]) : null;
            }
            child.addEventListener('load', load);
            frames.set(child, () => {
                child.removeEventListener('load', load);
                stop?.();
            });
            load();
        }
        function remove(child) {
            if (root.contains(child)) return;
            frames.get(child)?.();
            frames.delete(child);
        }
        function visit(node, callback) {
            if (node.nodeType !== 1) return;
            if (node.tagName === 'IFRAME') callback(node);
            else if (node.firstElementChild) node.querySelectorAll('iframe').forEach(callback);
        }
        const observer = new MutationObserver(records => {
            for (const record of records) {
                for (const node of record.removedNodes) visit(node, remove);
                for (const node of record.addedNodes) visit(node, add);
            }
        });
        observer.observe(root, { childList: true, subtree: true });
        root.querySelectorAll('iframe').forEach(add);
        doc.addEventListener('selectionchange', selectionChanged);
        doc.addEventListener('scroll', layout, true);
        doc.defaultView?.addEventListener('resize', layout);
        return () => {
            disposed = true;
            observer.disconnect();
            doc.removeEventListener('selectionchange', selectionChanged);
            doc.removeEventListener('scroll', layout, true);
            doc.defaultView?.removeEventListener('resize', layout);
            for (const stop of frames.values()) stop();
            frames.clear();
            forget(doc);
        };
    }
    return observe(chat, []);
}
