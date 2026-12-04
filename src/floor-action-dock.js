import { discoverFloorActions, findFloorAction, FLOOR_ACTION_REGION, STREAM_COLLECTED_KEYS } from './floor-action-adapters.js';
import { readConfig, writeConfig } from './config.js';
import { getHost, notify } from './host.js';
import { floorActionIcons } from './floor-action-icons.js';

const ROW = '.mes[mesid]';
const MARK = 'data-st-tools-floor-hidden';
const editFocus = new Map([
    ['st:mes_edit', '#curEditTextarea'],
    ['st:mes_reasoning_edit', '.reasoning_edit_textarea'],
    ['st:mes_edit_add_reasoning', '.reasoning_edit_textarea'],
]);
const nativeConfirm = new Set(['st:mes_edit_delete', 'st:mes_reasoning_delete', 'st:mes_edit_copy']);
export const floorSourceCss = `#chat [${MARK}]{position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;clip-path:inset(50%)!important;overflow:hidden!important}`;

// The TT chat surface can contain unmounted history spacers. Never substitute
// a neighbouring message when the reading line falls in a spacer or a gap.
function readingPosition(chat, previous) {
    if (!chat) return null;
    const rect = chat.getBoundingClientRect();
    const view = window.visualViewport;
    const top = Math.max(rect.top, view?.offsetTop || 0);
    const bottom = Math.min(rect.bottom, (view?.offsetTop || 0) + (view?.height || innerHeight));
    if (bottom <= top || !rect.width) return null;
    const mid = (top + bottom) / 2;
    if (previous?.parentElement === chat) {
        const box = previous.getBoundingClientRect();
        if (box.top <= mid && box.bottom > mid) return { row: previous };
    }
    const rows = chat.children;
    let lo = 0, hi = rows.length;
    while (lo < hi) {
        const i = Math.floor((lo + hi) / 2);
        const el = rows[i];
        const box = el.getBoundingClientRect();
        if (box.bottom <= mid) lo = i + 1;
        else if (box.top > mid) hi = i;
        else return el.matches(ROW) ? { row: el } : { edge: el };
    }
    // A font or image can move a message into a theme's inter-message gap.
    // Watch its edge for resizing, but leave every action disabled in the gap.
    return { edge: rows[lo] || rows[lo - 1] };
}

function address(row, ctx = getHost()) {
    if (!row || row.parentElement !== document.getElementById('chat')) return null;
    const id = row.getAttribute('mesid');
    if (!/^\d+$/.test(id)) return null;
    const chatId = ctx.getCurrentChatId?.() ?? ctx.chatId;
    const message = ctx.chat?.[id];
    if (chatId == null || !message) return null;
    const swipe = String(message.swipe_id ?? 0);
    if (row.hasAttribute('swipeid') && row.getAttribute('swipeid') !== swipe) return null;
    return { row, id, chatId, chat: ctx.chat, character: ctx.characterId, group: ctx.groupId, message, swipe, text: message.mes };
}

function sameAddress(a, b) {
    return a && b && a.row === b.row && a.id === b.id && a.chat === b.chat && a.chatId === b.chatId
        && a.character === b.character && a.group === b.group && a.message === b.message && a.swipe === b.swipe && a.text === b.text;
}

function cssGlyph(value) {
    // TT appends a CSS alternative after the quoted glyph: content: "…" / "".
    const content = value?.trim().match(/^"([^"]*)"(?=\s*\/|$)|^'([^']*)'(?=\s*\/|$)/u);
    if (!content) return '';
    const glyph = content[1] ?? content[2];
    const escaped = glyph.match(/^\\([0-9a-f]{1,6})\s?$/i);
    if (!escaped) return glyph.includes('\\') ? '' : glyph;
    const code = Number.parseInt(escaped[1], 16);
    return code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

function paintIcon(slot, entry, label) {
    const key = slot.dataset.floorKey;
    if (Object.hasOwn(floorActionIcons, key)) {
        if (!slot.firstElementChild) {
            slot.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${floorActionIcons[key]}"/></svg>`;
        }
        return;
    }
    if (!entry && slot.hasChildNodes()) return;
    const source = entry?.source;
    const icon = source?.matches('.fa,.fas,.far,.fab,[class*="fa-"]') ? source : source?.querySelector('i,[class*="fa-"]') || source;
    // Font Awesome defines the glyph on the element. Themes can replace its
    // pseudo-element content or font, so prefer the original icon definition.
    const faGlyph = icon && cssGlyph(getComputedStyle(icon).getPropertyValue('--fa'));
    const brands = icon?.matches('.fab,.fa-brands');
    const familyVariable = brands ? '--fa-style-family-brands' : '--fa-style-family-classic';
    const faFamily = faGlyph && getComputedStyle(document.documentElement).getPropertyValue(familyVariable).trim();
    const style = !faGlyph && icon && getComputedStyle(icon, '::before');
    const nativeGlyph = cssGlyph(style?.content);
    const glyph = faGlyph || nativeGlyph;
    const text = glyph || Array.from(label).slice(0, 2).join('');
    if (slot.textContent !== text) slot.textContent = text;
    slot.style.fontFamily = faGlyph ? faFamily || (brands ? '"Font Awesome 6 Brands"' : '"Font Awesome 6 Free"') : nativeGlyph ? style.fontFamily : '';
    slot.style.fontWeight = faGlyph ? (icon?.matches('.far,.fa-regular,.fab,.fa-brands') ? '400' : '900') : nativeGlyph ? style.fontWeight : '';
    slot.classList.toggle('has-glyph', Boolean(glyph));
}

export function installFloorActions({ list, label, renderManager, onChange }) {
    let selected = new Map();
    const saved = readConfig().floorActions;
    for (const item of Array.isArray(saved) ? saved : []) {
        if (typeof item?.key === 'string' && typeof item.label === 'string') selected.set(item.key, item.label);
    }
    const slots = new Map();
    const hidden = new Map();
    const projected = new Map();
    const confirmedImages = new WeakMap();
    const imageClicks = new WeakMap();
    let imageClickSequence = 0;
    let chat, currentRow, activeEditor, frame = 0, open = false, managing = false, disposed = false;
    let dirtyCurrent = true, revision = 0;
    const dirty = new Set();
    const restore = node => {
        const oldTab = hidden.get(node);
        if (node.getAttribute('tabindex') === '-1') {
            if (oldTab == null) node.removeAttribute('tabindex');
            else node.setAttribute('tabindex', oldTab);
        }
        node.removeAttribute(MARK);
        hidden.delete(node);
    };
    function confirmedImage(row) {
        const pin = confirmedImages.get(row);
        return pin && sameAddress(pin.target, address(row)) ? pin.source : null;
    }
    function sources(row, all = false) {
        return row && (selected.size || all) ? discoverFloorActions(row, all ? null : selected, confirmedImage(row), restoreCopiedImage) : [];
    }
    function restoreCopiedImage(source) {
        if (hidden.has(source) || !source.hasAttribute(MARK)) return;
        // cloneNode(true) copies the projection attributes but not our ownership of the button.
        const tab = source.getAttribute(MARK);
        if (source.getAttribute('tabindex') === '-1') {
            if (tab.startsWith('tab:')) source.setAttribute('tabindex', tab.slice(4));
            else source.removeAttribute('tabindex');
        }
        source.removeAttribute(MARK);
    }
    function rememberImageClick(event) {
        const source = event.target.closest?.('.bbi-tag-action');
        if (!source || source.closest('.mes_text,.mes_reasoning_content') || !source.closest('.mes_buttons,.extraMesButtons')) return;
        const sequence = ++imageClickSequence;
        if (!event.isTrusted) return;
        const target = address(source.closest(ROW));
        const root = document.getElementById('bbi-app-host')?.shadowRoot;
        if (!target || !root || root.querySelector('.bbi-picker-overlay')) return;
        imageClicks.set(event, { target, source, root, previousMount: root.lastElementChild, revision, sequence });
    }
    function confirmImageClick(event) {
        const click = imageClicks.get(event);
        if (!click || click.sequence !== imageClickSequence) return;
        const { target, source, root, previousMount } = click;
        // BaiBai mounts a container during the source click, then displays the picker on the next frame.
        // An inert clone must not receive credit for another click that opens a picker later.
        const mount = root.lastElementChild;
        if (!mount || mount === previousMount) return;
        requestAnimationFrame(() => {
            if (disposed || click.sequence !== imageClickSequence || revision !== click.revision || root.lastElementChild !== mount
                || !sameAddress(target, address(target.row)) || source.closest(ROW) !== target.row) return;
            const floor = root.querySelector('.bbi-picker-overlay .bbi-picker-floor');
            if (floor?.textContent.trim() !== '#' + target.id) return;
            confirmedImages.set(target.row, { target, source });
            mark(target.row);
            schedule();
        });
    }
    function projectRow(row, entries) {
        const wanted = new Set(entries.filter(e => selected.has(e.key)).flatMap(e => e.sources || [e.source]));
        for (const node of projected.get(row) || []) if (!wanted.has(node)) restore(node);
        for (const node of wanted) {
            if (hidden.has(node)) continue;
            const oldTab = node.getAttribute('tabindex');
            hidden.set(node, oldTab);
            node.setAttribute(MARK, node.classList.contains('bbi-tag-action') && oldTab !== null ? 'tab:' + oldTab : '');
            node.tabIndex = -1;
        }
        if (wanted.size) projected.set(row, wanted);
        else projected.delete(row);
    }
    function schedule() {
        if (!frame && (dirty.size || (open && selected.size) || managing)) frame = requestAnimationFrame(refresh);
    }
    function refresh() {
        frame = 0;
        const position = open || managing ? readingPosition(chat, currentRow) : null;
        const row = position?.row ?? null;
        const redraw = row !== currentRow || dirtyCurrent || (row && dirty.has(row));
        currentRow = row;
        if (redraw || !row) observeReadingRows(managing || selected.size ? row || position?.edge : null);
        let currentEntries;
        const ctx = getHost();
        for (const other of dirty) {
            if (other.parentElement !== chat) continue;
            const entries = address(other, ctx) ? sources(other, managing && other === row) : [];
            projectRow(other, entries);
            if (other === row) currentEntries = entries;
        }
        dirty.clear();
        dirtyCurrent = false;
        if (!redraw || (!open && !managing)) return;
        const target = address(row, ctx);
        const entries = target ? currentEntries ?? sources(row, managing) : [];
        if (target && selected.size && !currentEntries) projectRow(row, entries);
        label.textContent = target ? '第 ' + target.id + ' 楼' : '无目标楼层';
        for (const [key, slot] of slots) {
            const entry = entries.find(e => e.key === key);
            const title = entry?.label || selected.get(key);
            slot.disabled = !entry?.source;
            slot.setAttribute('aria-label', title + (target ? ' · 第 ' + target.id + ' 楼' : ''));
            slot.title = slot.getAttribute('aria-label');
            if (entry?.pressed == null) slot.removeAttribute('aria-pressed');
            else slot.setAttribute('aria-pressed', String(entry.pressed));
            paintIcon(slot, entry, title);
        }
        if (managing) renderManager(entries, target?.id);
    }
    function mark(row) {
        if (row?.matches(ROW) && row.parentElement === chat) dirty.add(row);
    }
    function markMounted() {
        if (chat) for (const row of chat.children) mark(row);
    }
    function recordsChanged(records) {
        const inserted = new Set();
        function markChange(row, added) {
            mark(row);
            if (row?.parentElement === chat && row.matches('.last_mes[mesid]') && added) inserted.add(row);
        }
        const editor = document.getElementById('curEditTextarea');
        if (activeEditor !== editor) {
            if (selected.has('st:mes_edit')) markMounted();
            mark(editor?.closest(ROW));
            activeEditor = editor;
            dirtyCurrent = true;
        }
        for (const rec of records) {
            const el = rec.target;
            if (el === chat) {
                for (const node of rec.addedNodes) if (node.nodeType === 1) markChange(node, true);
                if (rec.removedNodes.length) {
                    for (const node of rec.removedNodes) {
                        if (projected.has(node) && node.parentElement !== chat) projectRow(node, []);
                        dirty.delete(node);
                    }
                }
                dirtyCurrent = true;
                continue;
            }
            const body = el.closest('.mes_text,.mes_reasoning_content');
            if (body && editor?.parentElement !== body) continue;
            const row = el.closest(ROW);
            if (!row || row.parentElement !== chat) continue;
            if (el !== row && !el.closest(FLOOR_ACTION_REGION)) {
                // Text/HTML token updates can be very frequent. A new header or
                // toolbar is structural; its detached message body is not.
                if (el.closest('.mes_reasoning')) continue;
                if (rec.type === 'attributes' && !el.matches('.mes_block,.ch_name,.mes_reasoning_details')) continue;
            }
            markChange(row, rec.type === 'childList' && Array.from(rec.addedNodes).some(n => n.nodeType === 1));
        }
        // Plugins can insert actions after our scheduled refresh. Collect late controls
        // in the mutation microtask so a theme cannot paint them for one frame.
        if (inserted.size && STREAM_COLLECTED_KEYS.some(key => selected.has(key))
            && document.body.matches('[data-generating="true"],[data-swiping="true"]')) {
            const ctx = getHost();
            for (const row of inserted) if (address(row, ctx)) projectRow(row, sources(row));
        }
        schedule();
    }
    const observer = new MutationObserver(recordsChanged);
    const hostObserver = new MutationObserver(() => {
        if (selected.size) markMounted();
        invalidate();
    });
    const resize = new ResizeObserver(() => schedule());
    let readingRows = [];
    function observeReadingRows(row) {
        // A nearby message can reflow across the reading line without scrolling or resizing #chat.
        const next = row ? [row.previousElementSibling, row, row.nextElementSibling].filter(Boolean) : [];
        for (const node of readingRows) if (!next.includes(node)) resize.unobserve(node);
        for (const node of next) if (!readingRows.includes(node)) resize.observe(node, { box: 'border-box' });
        readingRows = next;
    }
    let chatMasked = false;
    function syncDrawerVisibility() {
        if (!chat || (!selected.size && !managing)) return;
        const style = getComputedStyle(chat);
        const masked = style.visibility !== 'visible' || style.display === 'none' || style.pointerEvents === 'none';
        if (masked === chatMasked) return;
        chatMasked = masked;
        // Some themes temporarily hide the whole chat behind TT's settings drawer.
        // Rows rendered or checked while it was hidden may have lost their projections.
        if (!masked && selected.size) markMounted();
        invalidate();
    }
    function observe() {
        observer.disconnect();
        hostObserver.disconnect();
        if (!chat || (!selected.size && !managing)) return;
        syncDrawerVisibility();
        observer.observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: [
            'class','style','title','aria-label','aria-pressed','aria-disabled','disabled','hidden','open','mesid','swipeid',
            'is_system','bookmark_link','data-media-display','data-index','data-running','data-action','data-command','data-i18n',
            'data-message-role','data-has-content','data-reasoning-state','data-tooltip','inert','aria-hidden',
        ] });
        hostObserver.observe(document.body, { attributes: true, attributeFilter: ['class','data-generating','data-swiping'] });
    }
    function invalidate() { dirtyCurrent = true; schedule(); }
    function connect() {
        const next = document.getElementById('chat');
        if (chat === next) return;
        chat?.removeEventListener('scroll', schedule);
        chat?.removeEventListener('load', schedule, true);
        chat?.removeEventListener('toggle', schedule, true);
        chat?.removeEventListener('click', rememberImageClick, true);
        chat?.removeEventListener('click', confirmImageClick);
        resize.disconnect();
        readingRows = [];
        for (const node of hidden.keys()) restore(node);
        projected.clear(); dirty.clear();
        chat = next;
        activeEditor = document.getElementById('curEditTextarea');
        currentRow = null;
        if (chat) {
            chat.addEventListener('scroll', schedule, { passive: true });
            chat.addEventListener('load', schedule, true);
            chat.addEventListener('toggle', schedule, true);
            chat.addEventListener('click', rememberImageClick, true);
            chat.addEventListener('click', confirmImageClick);
            resize.observe(chat);
            if (selected.size) markMounted();
        }
        observe();
        invalidate();
    }
    function createSlot(key, title) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'slot floor-slot';
        slot.dataset.floorKey = key;
        slot.disabled = true;
        slot.title = title;
        let gesture;
        function capture() {
            const target = address(readingPosition(chat, currentRow)?.row);
            const entry = target && findFloorAction(target.row, key, confirmedImage(target.row));
            return { target, source: entry?.source, editor: entry?.editor, revision, order: selected };
        }
        slot.addEventListener('pointerdown', event => {
            if (event.isPrimary && event.button === 0) gesture = capture();
        });
        slot.addEventListener('pointercancel', () => { gesture = { target: null }; });
        slot.addEventListener('keydown', event => {
            if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) gesture = capture();
        });
        slot.addEventListener('click', event => {
            event.stopPropagation();
            const pinned = gesture || capture();
            gesture = null;
            const target = pinned.target;
            const entry = target && sameAddress(target, address(target.row)) && findFloorAction(target.row, key, confirmedImage(target.row));
            if (!pinned.source || pinned.order !== selected || pinned.revision !== revision || entry?.source !== pinned.source || entry.editor !== pinned.editor) {
                notify('这条楼层操作已变化，请重新点选。');
            } else if (key === 'st:mes_bookmark' && event.shiftKey) {
                notify('请在楼层原旗标上使用 Shift 替换检查点。');
            } else {
                const editorSelector = editFocus.get(key);
                const editTop = editorSelector ? chat.scrollTop : null;
                const ctx = getHost();
                const popups = nativeConfirm.has(key) && ctx.Popup?.util?.popups;
                const before = popups && new Set(popups);
                const { shiftKey, ctrlKey, altKey, metaKey, clientX, clientY } = event;
                pinned.source.dispatchEvent(new MouseEvent('click', {
                    bubbles: true, composed: true, cancelable: true, view: window, detail: event.detail,
                    shiftKey, ctrlKey, altKey, metaKey, clientX, clientY,
                }));
                const isCurrent = () => !disposed && revision === pinned.revision && sameAddress(target, address(target.row))
                    && target.row.contains(pinned.source) && (!pinned.editor || target.row.contains(pinned.editor));
                // These native handlers await their own confirmation before
                // looking up chat[id]. TT resolves with popup.value after
                // onClose. Validate there too, including the closing animation.
                const opened = before && popups.filter(p => !before.has(p) && p.type === ctx.POPUP_TYPE?.CONFIRM);
                if (opened?.length === 1) {
                    const popup = opened[0];
                    const onClose = popup.onClose;
                    popup.onClose = async function (...args) {
                        try { await onClose?.apply(this, args); }
                        finally {
                            if (this.value && !isCurrent()) {
                                this.result = this.value = null;
                                notify('楼层已变化，本次操作已取消。');
                            }
                        }
                    };
                }
                // TT focuses the new textarea and only restores the tail row's
                // scroll position itself. Keep the same reading position on
                // older messages too, before the browser paints that focus jump.
                if (editTop !== null && chat.scrollTop !== editTop && sameAddress(target, address(target.row))
                    && target.row.querySelector(editorSelector)) {
                    if (ctx.scrollChatSurfaceTo) ctx.scrollChatSurfaceTo({ top: editTop, behavior: 'instant' });
                    else chat.scrollTop = editTop;
                }
            }
            invalidate();
        });
        return slot;
    }
    function mountSlots() {
        for (const [key, slot] of slots) if (!selected.has(key)) { slot.remove(); slots.delete(key); }
        const firstFloat = list.querySelector(':scope > :not(.floor-slot)');
        for (const [key,title] of selected) {
            let slot = slots.get(key);
            if (!slot) { slot = createSlot(key, title); slots.set(key, slot); }
            list.insertBefore(slot, firstFloat);
        }
    }
    function saveSelection(next) {
        writeConfig({ floorActions: Array.from(next, ([key, label]) => ({ key, label })) });
        // A press that started in the previous layout must not activate on release.
        selected = next;
    }
    mountSlots();
    connect();
    const ctx = getHost();
    const events = ['CHAT_CHANGED','MESSAGE_SWIPED','MESSAGE_UPDATED','MESSAGE_DELETED','GENERATION_ENDED','SETTINGS_UPDATED']
        .map(name => ctx.eventTypes?.[name]).filter(Boolean);
    function hostChanged() { connect(); invalidate(); }
    for (const name of events) ctx.eventSource?.on(name, hostChanged);
    const identityEvents = ['CHAT_CHANGED','GENERATION_STARTED','MESSAGE_SWIPED'].map(n => ctx.eventTypes?.[n]).filter(Boolean);
    const disarm = () => { revision++; };
    for (const name of identityEvents) ctx.eventSource?.on(name, disarm);
    document.addEventListener('tt-drawer-state-change', syncDrawerVisibility, true);
    window.visualViewport?.addEventListener('scroll', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    return {
        get size() { return selected.size; },
        get choices() { return selected; },
        connect, mountSlots,
        setOpen(value) {
            if (value === open) return;
            open = value;
            if (open) invalidate();
            else if (!managing) observeReadingRows(null);
        },
        setManaging(value) {
            if (disposed) return;
            managing = value;
            if (!managing && !open) observeReadingRows(null);
            observe(); invalidate();
        },
        move(key, targetKey) {
            if (disposed || key === targetKey || !selected.has(key) || !selected.has(targetKey)) return false;
            const keys = [...selected.keys()];
            const from = keys.indexOf(key), to = keys.indexOf(targetKey);
            keys.splice(from, 1);
            keys.splice(to, 0, key);
            saveSelection(new Map(keys.map(id => [id, selected.get(id)])));
            const slot = slots.get(key), target = slots.get(targetKey);
            const focused = list.getRootNode().activeElement === slot;
            list.insertBefore(slot, from < to ? target.nextSibling : target);
            if (focused) slot.focus({ preventScroll: true });
            invalidate();
            return true;
        },
        select(key, title, enabled) {
            const next = new Map(selected);
            if (enabled) next.set(key, title);
            else next.delete(key);
            saveSelection(next);
            mountSlots();
            observe();
            markMounted();
            invalidate();
            onChange();
        },
        destroy() {
            disposed = true;
            document.removeEventListener('tt-drawer-state-change', syncDrawerVisibility, true);
            cancelAnimationFrame(frame);
            resize.disconnect(); observer.disconnect(); hostObserver.disconnect();
            chat?.removeEventListener('scroll', schedule);
            chat?.removeEventListener('load', schedule, true);
            chat?.removeEventListener('toggle', schedule, true);
            chat?.removeEventListener('click', rememberImageClick, true);
            chat?.removeEventListener('click', confirmImageClick);
            for (const name of events) ctx.eventSource?.removeListener(name, hostChanged);
            for (const name of identityEvents) ctx.eventSource?.removeListener(name, disarm);
            window.visualViewport?.removeEventListener('scroll', schedule);
            window.visualViewport?.removeEventListener('resize', schedule);
            for (const node of hidden.keys()) restore(node);
        },
    };
}
