import { getHost, notify, saveEditedMessage } from './host.js';
import { locateDivider, locateText, replaceSpan } from './text-locate.js';
import { editDialog } from './ui.js';
import { COLLAPSE_CONTROL } from './details-collapse.js';
import { mapRenderedMessageOffsetToRawOffset, estimateRawCaretOffsetByRenderedRatio } from './baibai-floor-caret.js';

const FLOOR_HOLD_MS = 3000;
const FLOOR_HOLD_MOVE = 15;
const FLOOR_PRESS = 'st-tools-floor-press';
const NATIVE_EDIT = '#curEditTextarea,.reasoning_edit_textarea';
const BLOCKS = 'p,li,summary,pre,blockquote,h1,h2,h3,h4,h5,h6,td,th,div';
const EDIT_CONTROLS = `button,a,input,textarea,select,[contenteditable]:not([contenteditable="false"]),${COLLAPSE_CONTROL}`;

function targetElement(event) {
    return event.target instanceof Element ? event.target : event.target?.parentElement;
}

function caretRange(x, y) {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    const caret = document.caretPositionFromPoint?.(x, y);
    if (!caret) return null;
    const range = document.createRange();
    range.setStart(caret.offsetNode, caret.offset);
    range.collapse(true);
    return range;
}

function selectedRange() {
    const selection = window.getSelection();
    return selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
}

function sourceText(root, ignored = COLLAPSE_CONTROL) {
    root.querySelectorAll(ignored).forEach(element => element.remove());
    return root.textContent;
}

function clickedText(event, target, container, selection) {
    if (selection && container.contains(selection.commonAncestorContainer)
        && Array.from(selection.getClientRects()).some(rect => event.clientX >= rect.left && event.clientX <= rect.right
            && event.clientY >= rect.top && event.clientY <= rect.bottom)) {
        const text = container.querySelector(COLLAPSE_CONTROL) ? sourceText(selection.cloneContents()) : selection.toString();
        return { range: selection, text, wholeBlock: false };
    }
    const caret = caretRange(event.clientX, event.clientY);
    const node = caret?.startContainer;
    const caretElement = node instanceof Element ? node : node?.parentElement;
    const inBody = node && container.contains(node) && !caretElement?.closest(COLLAPSE_CONTROL);
    const block = (inBody ? caretElement : target)?.closest(BLOCKS);
    if (block && block !== container && container.contains(block)) {
        const range = document.createRange();
        range.selectNodeContents(block);
        const text = sourceText(block.cloneNode(true), `details,ul,ol,${COLLAPSE_CONTROL}`);
        if (text.trim()) return { range, text, wholeBlock: true };
    }
    if (inBody && node.nodeType === Node.TEXT_NODE) {
        const raw = node.textContent;
        caret.setStart(node, raw.lastIndexOf('\n', caret.startOffset - 1) + 1);
        const lineBreak = raw.indexOf('\n', caret.endOffset);
        caret.setEnd(node, lineBreak < 0 ? raw.length : lineBreak);
        return { range: caret, text: caret.toString(), wholeBlock: true };
    }
    if (target !== container) {
        const range = document.createRange();
        range.selectNodeContents(target);
        return { range, text: sourceText(range.cloneContents()), wholeBlock: true };
    }
    return null;
}

function locateEdit(event, target, container, selection, context, message, index, raw) {
    if (target.tagName === 'HR') {
        const dividers = Array.from(container.querySelectorAll('hr'));
        return locateDivider(raw, dividers.indexOf(target), dividers.length);
    }
    const picked = clickedText(event, target, container, selection);
    if (!picked?.text.trim()) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(container);
    prefix.setEnd(picked.range.startContainer, picked.range.startOffset);
    const containsControls = container.querySelector(COLLAPSE_CONTROL);
    return locateText(raw, picked.text, {
        visibleText: containsControls ? sourceText(container.cloneNode(true)) : container.textContent,
        beforeText: containsControls ? sourceText(prefix.cloneContents()) : prefix.toString(),
        wholeBlock: picked.wholeBlock,
        renderText: marked => {
            const template = document.createElement('template');
            template.innerHTML = context.messageFormatting(marked, message.name, message.is_system, message.is_user, index);
            return sourceText(template.content);
        },
    });
}

function detailsState(container) {
    return Array.from(container.querySelectorAll('details'), element => ({
        open: element.open,
        summary: element.querySelector('summary')?.textContent.trim() ?? '',
    }));
}

function restoreDetails(row, states) {
    const details = Array.from(row.querySelectorAll('.mes_text details'));
    const restored = new Set();
    for (const [index, state] of states.entries()) {
        let element = details[index];
        const sameSummary = candidate => (candidate.querySelector('summary')?.textContent.trim() ?? '') === state.summary;
        if (!element || restored.has(element) || !sameSummary(element)) {
            element = details.find(candidate => !restored.has(candidate) && sameSummary(candidate))
                ?? (element && !restored.has(element) ? element : null);
        }
        if (!element) continue;
        restored.add(element);
        element.open = state.open;
    }
}

function floorAnchor(body, target) {
    const block = target.closest(BLOCKS);
    const blocks = Array.from(body.querySelectorAll(BLOCKS));
    const i = blocks.indexOf(block);
    return { i, count: blocks.length, text: i < 0 ? '' : block.textContent.trim(), top: (i < 0 ? body : block).getBoundingClientRect().top };
}

function findFloorAnchor(body, anchor) {
    const blocks = Array.from(body.querySelectorAll(BLOCKS));
    if (anchor.i < 0) return body;
    const fallback = blocks[Math.min(anchor.i, blocks.length - 1)] ?? body;
    if (blocks.length === anchor.count || !anchor.text) return fallback;
    const matches = blocks.filter(block => block.textContent.trim() === anchor.text);
    return matches.length === 1 ? matches[0] : fallback;
}

function restoreFloorAfterEdit(chat, row, body, target, currentRow, openEditor, scrollTo) {
    const anchor = floorAnchor(body, target);
    const offset = anchor.top - chat.getBoundingClientRect().top;
    const details = detailsState(body);
    openEditor();
    const editor = row.querySelector('#curEditTextarea');
    if (!editor) return { editor: null, stop() {} };

    const viewport = window.visualViewport;
    const userEvents = ['pointerdown', 'touchmove', 'wheel'];
    let frame = 0, timer = 0, finished = false;
    function stop() {
        observer.disconnect();
        for (const type of userEvents) window.removeEventListener(type, stop, true);
        viewport?.removeEventListener('resize', schedule);
        cancelAnimationFrame(frame);
        clearTimeout(timer);
    }
    function restore() {
        frame = 0;
        const updated = currentRow();
        const content = updated?.querySelector('.mes_text');
        if (!content || updated.querySelector('#curEditTextarea')) return;
        restoreDetails(updated, details);
        const block = findFloorAnchor(content, anchor);
        const delta = block.getBoundingClientRect().top - chat.getBoundingClientRect().top - offset;
        if (Math.abs(delta) > 1) scrollTo(chat.scrollTop + delta);
    }
    function schedule() {
        if (!frame) frame = requestAnimationFrame(restore);
    }
    const observer = new MutationObserver(() => {
        if (editor.isConnected && currentRow()?.contains(editor)) return;
        if (!currentRow()) { stop(); return; }
        if (!finished) {
            finished = true;
            for (const type of userEvents) window.addEventListener(type, stop, true);
            viewport?.addEventListener('resize', schedule);
            timer = setTimeout(() => { restore(); stop(); }, 500);
        }
        schedule();
    });
    observer.observe(chat, { childList: true, subtree: true });
    return { editor, stop };
}

function watchRenderedMessage(chat, row, currentRow, restore) {
    let saved = false;
    let timeout;
    let deadline;
    let resolve;
    const finished = new Promise(done => { resolve = done; });
    const observer = new MutationObserver(records => {
        const updated = currentRow();
        if (!records.some(record => row.contains(record.target) || updated?.contains(record.target)
            || (updated && Array.from(record.addedNodes).some(node => node.contains(updated))))) return;
        restore();
        if (saved) {
            clearTimeout(timeout);
            timeout = setTimeout(stop, 40);
        }
    });
    observer.observe(chat, { childList: true, subtree: true });
    function stop() {
        observer.disconnect();
        clearTimeout(timeout);
        clearTimeout(deadline);
        resolve();
    }
    return {
        async settle() {
            saved = true;
            restore();
            timeout = setTimeout(stop, 40);
            deadline = setTimeout(stop, 250);
            await finished;
        },
        stop,
    };
}

export function installEditor(readConfig) {
    const chat = document.getElementById('chat');
    if (!chat) return () => {};
    const style = document.createElement('style');
    style.id = 'st-tools-editor-style';
    style.textContent = `
        #chat .mes_text { touch-action: manipulation; }
        #chat .mes_text.st-tools-floor-press { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
        #chat .mes_text hr { position: relative; cursor: pointer; overflow: visible; }
        #chat .mes_text hr::after { content: ""; position: absolute; inset: -15px 0; }
        #st-tools-editor.st-tools-touch-edit .popup-content { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        #st-tools-editor .popup-input { min-height: 50px; max-height: 155px; field-sizing: content; resize: none; overflow-y: auto; }
    `;
    document.head.append(style);

    const { eventSource, eventTypes } = getHost();
    let revision = 0;
    const onChatChange = () => { revision++; cancel(); stopFloorHold(); floorReturn?.stop(); };
    eventSource.on(eventTypes.CHAT_CHANGED, onChatChange);

    let editing = false;
    let disposed = false;
    let activeCleanup;
    let gesture = null;
    let taps = [];
    let lastTouchAt = -Infinity;
    let mouseSelection = null;
    let floorHold;
    let floorReturn;

    // Port the original native pencil route, not a second save implementation.
    const editFloor = (target, body, caret) => {
        if (editing || disposed || !readConfig().floorEditor || !body.isConnected || !body.contains(target) || target.closest(EDIT_CONTROLS)
            || chat.querySelector(NATIVE_EDIT)) return;
        const row = target.closest('.mes[mesid]');
        const pencil = row?.querySelector('.mes_button.mes_edit');
        const context = getHost();
        const index = Number(row?.getAttribute('mesid'));
        const message = context.chat[index];
        if (!pencil || !message || typeof message.mes !== 'string') return;

        let offset;
        if (caret && body.contains(caret.startContainer)) {
            const prefix = document.createRange();
            prefix.selectNodeContents(body);
            prefix.setEnd(caret.startContainer, caret.startOffset);
            const raw = message.mes;
            const visible = sourceText(body.cloneNode(true));
            const at = sourceText(prefix.cloneContents()).length;
            const node = caret.startContainer;
            const clicked = node.nodeType === Node.TEXT_NODE ? { text: node.textContent, offset: caret.startOffset } : null;
            offset = mapRenderedMessageOffsetToRawOffset(raw, visible, at, clicked)
                ?? estimateRawCaretOffsetByRenderedRatio(raw, visible, at);
        }
        window.getSelection()?.removeAllRanges();
        const originalRevision = revision;
        const id = context.getCurrentChatId?.();
        const swipe = message.swipe_id;
        const currentRow = () => {
            const current = getHost();
            if (disposed || revision !== originalRevision || current.chat !== context.chat || current.chat[index] !== message
                || current.getCurrentChatId?.() !== id || message.swipe_id !== swipe) return null;
            return chat.querySelector('.mes[mesid="' + index + '"]');
        };
        floorReturn?.stop();
        const caretNode = caret?.startContainer;
        const caretElement = caretNode instanceof Element ? caretNode : caretNode?.parentElement;
        const anchorTarget = body.contains(caretElement) ? caretElement : target;
        floorReturn = restoreFloorAfterEdit(chat, row, body, anchorTarget, currentRow, () => pencil.click(), top => {
            if (typeof context.scrollChatSurfaceTo === 'function') context.scrollChatSurfaceTo({ top, behavior: 'instant' });
            else chat.scrollTop = top;
        });
        // Let the native editor own focus, then move the caret once.
        const { editor } = floorReturn;
        if (Number.isInteger(offset) && editor instanceof HTMLTextAreaElement) {
            // Textarea values normalize newlines; the raw message can use CRLF.
            const normalizeNewlines = text => text.replace(/\r\n?/g, '\n');
            const prefix = normalizeNewlines(message.mes).indexOf(editor.value);
            const caret = normalizeNewlines(message.mes.slice(0, offset)).length - Math.max(0, prefix);
            const position = Math.max(0, Math.min(caret, editor.value.length));
            editor.setSelectionRange(position, position);
            if (editor.scrollHeight > editor.clientHeight && editor.value.length) {
                editor.scrollTop = (editor.scrollHeight - editor.clientHeight) * position / editor.value.length;
            }
        }
    };

    const stopFloorHold = () => {
        if (!floorHold) return;
        clearTimeout(floorHold.timer);
        floorHold.body.classList.remove(FLOOR_PRESS);
        floorHold = undefined;
    };
    const startFloorHold = event => {
        if (!event.isPrimary || event.button !== 0) return;
        const target = targetElement(event);
        const body = target?.closest('.mes_text');
        if (!body || !readConfig().floorEditor || editing || target.closest(EDIT_CONTROLS)
            || !body.closest('.mes[mesid]')?.querySelector('.mes_button.mes_edit') || chat.querySelector(NATIVE_EDIT)) return;
        const { pointerId, clientX, clientY, pointerType } = event;
        const caret = caretRange(clientX, clientY);
        const press = { pointerId, clientX, clientY, body, fired: false };
        floorHold = press;
        if (pointerType !== 'mouse') body.classList.add(FLOOR_PRESS);
        press.timer = setTimeout(() => {
            if (!readConfig().floorEditor || !body.isConnected) { stopFloorHold(); return; }
            const hit = document.elementFromPoint(clientX, clientY);
            if (!hit || !body.contains(hit) || hit.closest(EDIT_CONTROLS)) { stopFloorHold(); return; }
            press.fired = true;
            taps = [];
            body.classList.remove(FLOOR_PRESS);
            editFloor(hit, body, caret);
        }, FLOOR_HOLD_MS);
    };
    const moveFloorHold = event => {
        if (floorHold?.pointerId === event.pointerId
            && Math.hypot(event.clientX - floorHold.clientX, event.clientY - floorHold.clientY) > FLOOR_HOLD_MOVE) stopFloorHold();
    };
    const endFloorHold = event => {
        if (floorHold?.pointerId !== event.pointerId) return;
        if (floorHold.fired && event.cancelable) event.preventDefault();
        stopFloorHold();
    };
    const guardFloorTouchMenu = event => {
        if (floorHold?.body.classList.contains(FLOOR_PRESS) && floorHold.body.contains(targetElement(event))) event.preventDefault();
    };
    const floorWindowBindings = {
        pointerdown: stopFloorHold, pointermove: moveFloorHold,
        pointerup: endFloorHold, pointercancel: endFloorHold, blur: stopFloorHold,
    };

    const edit = async (event, selection, touch = null) => {
        const target = targetElement(event);
        const container = target?.closest('.mes_text');
        const row = container?.closest('.mes[mesid]');
        if (!row || editing || disposed || !readConfig().editor || target.closest(EDIT_CONTROLS) || chat.querySelector(NATIVE_EDIT)) return;
        const index = Number(row.getAttribute('mesid'));
        if (!Number.isInteger(index) || index < 0) return;
        const context = getHost();
        const message = context.chat[index];
        if (!message || typeof message.mes !== 'string') return;
        const raw = message.mes;
        const swipe = message.swipe_id;
        const originalChatId = context.getCurrentChatId?.();
        const originalRevision = revision;
        const isCurrent = () => {
            if (disposed || revision !== originalRevision) return false;
            const current = getHost();
            return current.chat === context.chat && current.chat[index] === message
                && current.characterId === context.characterId && current.groupId === context.groupId
                && current.getCurrentChatId?.() === originalChatId && message.swipe_id === swipe;
        };

        let span;
        try {
            span = locateEdit(touch ?? event, target, container, selection, context, message, index, raw);
        } catch (error) {
            console.error('[千机伞] 定位正文失败', error);
        }
        if (!span) {
            notify('无法准确定位这段原文，请选中更完整的文字后再试。', 'warning');
            return;
        }

        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        window.getSelection()?.removeAllRanges();
        editing = true;
        const offset = row.getBoundingClientRect().top - chat.getBoundingClientRect().top;
        const details = detailsState(container);
        let userScrolled = false;
        let render;
        let dialog;
        const markScroll = () => { userScrolled = true; };
        const scrollEvents = ['wheel', 'touchmove'];
        const currentRow = () => chat.querySelector('.mes[mesid="' + index + '"]');
        const restore = () => {
            const updated = isCurrent() && currentRow();
            if (updated) restoreDetails(updated, details);
        };
        const cleanup = () => {
            render?.stop();
            for (const name of scrollEvents) chat.removeEventListener(name, markScroll);
        };
        activeCleanup = () => { cleanup(); void dialog?.dismiss(); };
        for (const name of scrollEvents) chat.addEventListener(name, markScroll, { passive: true });

        try {
            dialog = editDialog(context, span.text, touch !== null);
            const text = await dialog.result;
            dialog = null;
            if (disposed || typeof text !== 'string' || text === span.text) return;
            if (!isCurrent() || message.mes !== raw) {
                throw new Error('编辑期间聊天、消息或备选回复已变化，本次未保存。');
            }
            render = watchRenderedMessage(chat, row, currentRow, restore);
            const saved = await saveEditedMessage(context, index, message, replaceSpan(raw, span, text), isCurrent);
            if (!saved || !isCurrent()) return;
            await render.settle();
        } catch (error) {
            console.error('[千机伞] 编辑失败', error);
            if (!disposed) notify(error.message || '文字修改未能完成，请重新打开编辑。', 'error');
        } finally {
            if (touch && !disposed && isCurrent()) {
                // The native keyboard may still be settling after the popup closes.
                await new Promise(resolve => setTimeout(resolve, 300));
            }
            const updated = isCurrent() && currentRow();
            if (updated && !userScrolled) {
                chat.scrollTop += updated.getBoundingClientRect().top - chat.getBoundingClientRect().top - offset;
            }
            cleanup();
            activeCleanup = null;
            editing = false;
            taps = [];
            mouseSelection = null;
        }
    };

    const isTouchMouse = event => {
        const touchOrigin = event.sourceCapabilities?.firesTouchEvents;
        return event.pointerType === 'touch' || touchOrigin === true
            || (event.pointerType !== 'mouse' && touchOrigin !== false && performance.now() - lastTouchAt < 800);
    };
    const mouseDown = event => {
        if (event.detail === 1 && !isTouchMouse(event)) mouseSelection = selectedRange();
    };
    const doubleClick = event => {
        const selection = mouseSelection;
        mouseSelection = null;
        if (!isTouchMouse(event)) void edit(event, selection);
    };
    const cancel = () => { gesture = null; taps = []; mouseSelection = null; };
    const down = event => {
        lastTouchAt = performance.now();
        const target = targetElement(event);
        const container = readConfig().editor && target?.closest('.mes_text');
        if (editing || !container || event.touches.length !== 1 || target.closest(EDIT_CONTROLS)) {
            cancel();
            return;
        }
        const touch = event.touches[0];
        gesture = {
            id: touch.identifier,
            x: touch.clientX, y: touch.clientY,
            time: lastTouchAt, scrollTop: chat.scrollTop,
            container, selection: selectedRange(),
        };
    };
    const move = event => {
        lastTouchAt = performance.now();
        if (!gesture) return;
        const touch = event.touches[0];
        if (event.touches.length !== 1 || touch.identifier !== gesture.id
            || Math.hypot(touch.clientX - gesture.x, touch.clientY - gesture.y) > 15) cancel();
    };
    const up = event => {
        lastTouchAt = performance.now();
        if (!gesture) return;
        const touch = Array.from(event.changedTouches).find(item => item.identifier === gesture.id);
        if (event.touches.length || !touch) {
            cancel();
            return;
        }
        const { container, time, x, y, selection, scrollTop } = gesture;
        gesture = null;
        if (lastTouchAt - time > 500 || Math.abs(chat.scrollTop - scrollTop) > 2
            || targetElement(event)?.closest('.mes_text') !== container
            || Math.hypot(x - touch.clientX, y - touch.clientY) > 15) {
            cancel();
            return;
        }
        const last = taps.at(-1);
        if (last && (lastTouchAt - last.time > 450 || last.container !== container
            || Math.abs(last.scrollTop - scrollTop) > 2
            || Math.hypot(last.x - touch.clientX, last.y - touch.clientY) > 35)) taps = [];
        taps.push({ time: lastTouchAt, x: touch.clientX, y: touch.clientY, container, selection, scrollTop });
        if (taps.length === 3) {
            const chosen = taps[0].selection;
            taps = [];
            // Cancel the actual touchend before opening the dialog to suppress its follow-up click.
            void edit(event, chosen, touch);
        }
    };

    const bindings = {
        mousedown: mouseDown, dblclick: doubleClick, touchstart: down, touchmove: move, touchend: up, touchcancel: cancel,
        pointerdown: startFloorHold, contextmenu: guardFloorTouchMenu, selectstart: guardFloorTouchMenu, scroll: stopFloorHold,
    };
    for (const [name, handler] of Object.entries(floorWindowBindings)) window.addEventListener(name, handler, true);
    for (const [name, handler] of Object.entries(bindings)) chat.addEventListener(name, handler, name === 'touchend' ? { passive: false } : undefined);
    return () => {
        disposed = true;
        activeCleanup?.();
        for (const [name, handler] of Object.entries(bindings)) chat.removeEventListener(name, handler);
        for (const [name, handler] of Object.entries(floorWindowBindings)) window.removeEventListener(name, handler, true);
        eventSource.removeListener(eventTypes.CHAT_CHANGED, onChatChange);
        stopFloorHold();
        floorReturn?.stop();
        style.remove();
        cancel();
    };
}
