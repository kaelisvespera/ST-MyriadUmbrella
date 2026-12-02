import { BALL_SIZE, DOCK_Z_INDEX, HUB_SIZE, RAIL_PADDING, SLOT_GAP, SLOT_SIZE, layoutDock, settleDock } from './dock-geometry.js';
import { actionTarget, findTarget, fingerprint, floatingTarget, holdTarget, mayChangeFloatingTarget, placeTarget, releaseTarget, suppressCoordinateStart, targetKey } from './dock-targets.js';
import { activateCompatibleTarget, dockCompatibility, dropCompatibleTarget, prepareCompatibleTarget, NATIVE_DOCK_EVENT, REQUEST_BADGE } from './dock-compat.js';
import { readConfig, writeConfig } from './config.js';
import { notify } from './host.js';
import { bindPressActions } from './press.js';
import { icons, shadowHost, bindDialogViewport } from './ui.js';
import { installSyncStatus } from './sync-status.js';
import { floorSourceCss, installFloorActions } from './floor-action-dock.js';
import { createDockManager, createSortControls, dockManagerCss, sortFocus, updateGridSample } from './dock-manager.js';
import { installDockSort } from './dock-float-sort.js';

const POSITION_KEY = 'st-tavern-tools-position';
// Mobile ST fixes body while html establishes the fixed-position containing
// block. Insets alone can then resolve to zero height and clip every control.
const css = `
    :host{position:fixed;inset:0;width:100vw;height:100dvh;z-index:${DOCK_Z_INDEX};pointer-events:none;overflow:hidden}
    .rail{position:absolute;pointer-events:none;border:1px solid color-mix(in srgb,var(--tt-ink) 13%,transparent);border-radius:${HUB_SIZE / 2 + RAIL_PADDING}px;background:var(--tt-surface);box-shadow:0 3px 12px rgba(0,0,0,.08);transition:height 180ms ease,background 180ms ease}
    .rail[data-edge=left]{border-top-left-radius:${8 + RAIL_PADDING}px;border-bottom-left-radius:${8 + RAIL_PADDING}px}.rail[data-edge=right]{border-top-right-radius:${8 + RAIL_PADDING}px;border-bottom-right-radius:${8 + RAIL_PADDING}px}
    .rail.closed{background:transparent;border-color:transparent;box-shadow:none}
    .hub{position:absolute;display:grid;place-items:center;width:${HUB_SIZE}px;height:${HUB_SIZE}px;padding:0;border:1px solid color-mix(in srgb,var(--tt-ink) 48%,transparent);border-radius:${HUB_SIZE / 2}px;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;color:var(--tt-ink);background:var(--tt-surface);opacity:.58;box-shadow:0 2px 8px rgba(0,0,0,.25);transition:opacity 160ms ease,border-radius 180ms ease}
    .hub[aria-expanded=false]{transition:left 180ms ease,top 180ms ease,opacity 160ms ease,border-radius 180ms ease}
    .hub.dragging{transition:none}.hub[data-edge=left]{border-radius:8px ${HUB_SIZE / 2}px ${HUB_SIZE / 2}px 8px}.hub[data-edge=right]{border-radius:${HUB_SIZE / 2}px 8px 8px ${HUB_SIZE / 2}px}
    .hub[aria-expanded=true],.hub.pressed,.hub:focus-visible,.hub.dragging{opacity:1}
    @media(hover:hover){.hub:hover{opacity:1}}
    .hub:focus-visible{outline-offset:-3px}
    .hub svg{stroke-width:1.5}.hub[data-sync=idle]{color:#279f7d}.hub[data-sync=busy]{color:#bb8618}
    .hub[aria-expanded=false][data-edge=left] svg,.hub[aria-expanded=false][data-edge=right] svg{opacity:0}
    .hub[aria-expanded=false][data-edge=left]::after,.hub[aria-expanded=false][data-edge=right]::after{content:'';position:absolute;top:50%;transform:translateY(-50%);width:5px;height:5px;border-radius:50%;background:currentColor;box-shadow:0 0 0 2px color-mix(in srgb,currentColor 12%,transparent)}
    .hub[data-sync=busy]::after{animation:sync-pulse 900ms ease-in-out infinite}@keyframes sync-pulse{0%,100%{opacity:.65}50%{opacity:1}}
    @media(prefers-reduced-motion:reduce){.hub[data-sync=busy]::after{animation:none}}
    .hub[aria-expanded=false][data-edge=left]::after{right:5px}.hub[aria-expanded=false][data-edge=right]::after{left:5px}
    .list{position:absolute;overflow-y:auto;overflow-x:hidden;scrollbar-width:none;pointer-events:auto;overscroll-behavior:contain;display:grid;grid-auto-rows:${SLOT_SIZE}px;align-content:start;gap:${SLOT_GAP}px;scroll-snap-type:y mandatory}.list::-webkit-scrollbar{display:none}
    .list>button{scroll-snap-align:start}
    .slot{display:block;position:relative;flex:none;width:${SLOT_SIZE}px;height:${SLOT_SIZE}px;padding:0;border:0;border-radius:50%;background:transparent!important;touch-action:pan-y}
    .slot[data-busy]::after{content:'';position:absolute;inset:${(SLOT_SIZE - BALL_SIZE) / 2}px;border-radius:50%;pointer-events:none;box-shadow:0 0 3px var(--tt-working-color);animation:dock-breathe 1.4s ease-in-out infinite}
    @keyframes dock-breathe{0%,100%{opacity:.12}50%{opacity:.42}}
    @media(prefers-reduced-motion:reduce){.slot[data-busy]::after{animation:none;opacity:.2}}
    .slot:hover,.slot:focus-visible{outline:1px solid color-mix(in srgb,var(--tt-accent) 45%,transparent);outline-offset:0}
    .slot[hidden]{display:none}
    .floor-slot,.empty{display:grid;place-items:center;flex:none;width:${SLOT_SIZE}px;height:${SLOT_SIZE}px;border-radius:50%;padding:0;color:var(--tt-ink);border:1px solid var(--tt-border);font-size:12px;line-height:1}
    .floor-slot.has-glyph{font-size:17px}.floor-slot[aria-pressed=true]{background:var(--tt-ink)!important;color:var(--tt-surface)}
    .empty{font-size:22px}.floor-label{position:absolute;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:2px 7px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:8px;font-size:12px}
    ${dockManagerCss}
    dialog{pointer-events:auto}
    .pick-note{position:absolute;left:50%;top:20px;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 32px);padding:10px 14px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:12px;pointer-events:auto}
`;

function paintGlow(control, slot, visible) {
    // Work remains owned by the original plugin. The dock projects only its
    // busy signal and color, keeping native static shadows inside the crop.
    const busy = visible && (control.getAttribute('aria-busy') === 'true' || control.matches('.sp-fab-btn.sp-fab-busy,.sp-fab-btn.sp-btn-generating'));
    if (slot.hasAttribute('data-busy') !== busy) slot.toggleAttribute('data-busy', busy);
    // A color transition initially still reports the idle ink. Use its target
    // color rather than freezing that first frame into the working glow.
    const transition = busy ? control.getAnimations().find(animation => animation.transitionProperty === 'color') : null;
    const color = busy ? transition?.effect.getKeyframes().at(-1).color || getComputedStyle(control).color : '';
    if (slot.style.getPropertyValue('--tt-working-color') === color) return;
    if (color) slot.style.setProperty('--tt-working-color', color);
    else slot.style.removeProperty('--tt-working-color');
}

function itemName(item) {
    const { title, elementId, scriptId, classSelector } = item.fingerprint || {};
    return [item.name, title, scriptId, elementId, classSelector]
        .map(value => typeof value === 'string' ? value.trim() : '')
        .find(value => value && value !== '未命名') || '悬浮球';
}

function isSourceAvailable(element, control, binding, checkComputedDisplay = false) {
    if (!element?.isConnected || !control?.isConnected || element.hidden || control.hidden) return false;
    // Some sources leave their outer shadow host in the document when the
    // actionable control has been torn down.
    if (element.shadowRoot && element === control
        && ['tmt-fab-host', 'tmt-card-fab-host', 'qqj-fab-host', 'sp-fab'].includes(element.id)) return false;
    const dockHides = binding?.compatibility && element.style.display === 'none'
        && element.style.getPropertyPriority('display') === 'important'
        && binding.prior.get('display')?.value !== 'none';
    const hidden = node => node.style.display === 'none' || checkComputedDisplay && getComputedStyle(node).display === 'none';
    return (dockHides || !hidden(element)) && (control === element || !hidden(control));
}

export function installDock({ onDrop } = {}) {
    const { host, root } = shadowHost('st-tools-dock', css);
    const nativeTouchStyle = document.createElement('style');
    // The original badge's pointer handlers need touch panning disabled before
    // pointerdown, including when the badge appears after the dock starts.
    nativeTouchStyle.textContent = `${REQUEST_BADGE}{touch-action:none!important}${floorSourceCss}`;
    document.head.append(nativeTouchStyle);
    root.innerHTML += '<div class="rail closed" aria-hidden="true"></div><div id="dock-list" class="list" role="group" aria-label="已收纳的操作和悬浮球" hidden><button type="button" class="empty" aria-label="添加收纳项" title="添加收纳项">+</button></div><span class="floor-label" hidden></span><button type="button" class="hub" aria-controls="dock-list" aria-label="点击展开收纳；长按管理"></button><div class="pick-note" hidden>点一下要收纳的悬浮球 <button type="button" data-floors>选择楼层按钮</button> <button type="button" data-cancel>取消</button></div>';
    document.body.append(host);
    const rail = root.querySelector('.rail');
    const hub = root.querySelector('.hub');
    const list = root.querySelector('.list');
    const empty = root.querySelector('.empty');
    const floorLabel = root.querySelector('.floor-label');
    const pickNote = root.querySelector('.pick-note');
    hub.innerHTML = icons.umbrella;
    const cleanupSync = installSyncStatus(busy => {
        hub.dataset.sync = busy ? 'busy' : 'idle';
        const state = busy ? '正在同步' : '空闲';
        hub.title = `${state}；点击展开或收起；长按管理悬浮球`;
        hub.setAttribute('aria-label', `${state}；点击展开收纳；长按管理`);
    });
    let position = { x: window.innerWidth - HUB_SIZE, y: 100, edge: 'right' };
    try { Object.assign(position, JSON.parse(localStorage.getItem(POSITION_KEY) || '{}')); } catch { /* device-local position is disposable */ }
    let dockConfig = readConfig();
    let items = dockConfig.dockItems;
    let open = false;
    let gesture = null;
    let dragged = false;
    let hubHeld = false;
    let externalDrag = null;
    let itemDrag = null;
    let releasedPointer = null;
    let picking = false;
    let layoutFrame = 0;
    let rebindTimer = 0;
    let manager = null;
    const bindings = new Map();
    const slots = new Map();
    const floors = installFloorActions({ list, label: floorLabel, renderManager: renderFloorChoices, onChange: paint });
    const viewport = () => {
        const view = window.visualViewport;
        return { width: view?.width || innerWidth, height: view?.height || innerHeight, left: view?.offsetLeft || 0, top: view?.offsetTop || 0 };
    };

    function align() {
        const listRect = list.getBoundingClientRect();
        for (const [key, binding] of bindings) {
            const slot = slots.get(key);
            if (!slot || !isSourceAvailable(binding.element, binding.control, binding)) continue;
            const moving = itemDrag?.key === key && itemDrag.active;
            let rect = moving ? { left: itemDrag.x - SLOT_SIZE / 2, top: itemDrag.y - SLOT_SIZE / 2, width: SLOT_SIZE, height: SLOT_SIZE } : slot.getBoundingClientRect();
            if (!moving && open && listRect.height < SLOT_SIZE && rect.bottom > listRect.top && rect.top < listRect.bottom) {
                // A viewport shorter than one slot still shows the original
                // control, scaled into its visible part of the scroll area.
                const top = Math.max(rect.top, listRect.top);
                const size = Math.min(rect.width, Math.min(rect.bottom, listRect.bottom) - top);
                rect = { left: rect.left + (rect.width - size) / 2, top, width: size, height: size, bottom: top + size };
            }
            const visible = moving || (open && rect.top >= listRect.top - 1 && rect.bottom <= listRect.bottom + 1);
            placeTarget(binding, rect, visible);
            paintGlow(binding.control, slot, visible && !moving);
        }
    }
    function scheduleAlign() {
        if (layoutFrame) return;
        layoutFrame = requestAnimationFrame(() => { layoutFrame = 0; align(); });
    }
    function paint() {
        const view = viewport();
        const count = bindings.size + floors.size + 1;
        const layout = layoutDock({ ...view, ...position, open, count, dockColumns: dockConfig.dockColumns, dockRows: dockConfig.dockRows });
        if (manager) updateGridSample(manager, layout);
        const x = view.left + layout.hub.x;
        const y = view.top + layout.hub.y;
        const listX = view.left + layout.listLeft;
        const wide = open && layout.columns > 1;
        Object.assign(hub.style, { left: `${x}px`, top: `${y}px` });
        hub.dataset.edge = position.edge;
        rail.dataset.edge = position.edge;
        hub.setAttribute('aria-expanded', String(open));
        Object.assign(rail.style, {
            left: `${Math.max(view.left, (open ? listX : x) - RAIL_PADDING)}px`,
            top: `${view.top + (wide ? layout.listTop : layout.columnTop) - RAIL_PADDING}px`,
            width: `${(open ? layout.listWidth : HUB_SIZE) + RAIL_PADDING * 2}px`,
            height: `${(wide ? layout.listHeight : layout.columnHeight) + RAIL_PADDING * 2}px`,
        });
        rail.classList.toggle('closed', !open);
        list.hidden = !open;
        Object.assign(list.style, {
            left: `${listX}px`, top: `${view.top + layout.listTop}px`, width: `${layout.listWidth}px`, height: `${layout.listHeight}px`,
            gridTemplateColumns: `repeat(${layout.columns}, ${SLOT_SIZE}px)`,
        });
        floors.setOpen(open);
        floorLabel.hidden = !open || !floors.size;
        floorLabel.style.top = `${y + 5}px`;
        const leftHalf = layout.hub.x + HUB_SIZE / 2 < view.width / 2;
        const labelGap = 5;
        const labelSpace = leftHalf ? view.width - layout.hub.x - HUB_SIZE : layout.hub.x;
        floorLabel.style.maxWidth = `${Math.max(0, labelSpace - labelGap)}px`;
        floorLabel.style.left = `${leftHalf ? x + HUB_SIZE + labelGap : x - labelGap}px`;
        floorLabel.style.transform = leftHalf ? '' : 'translateX(-100%)';
        scheduleAlign();
    }
    function setGridSize(patch) {
        dockConfig = writeConfig(patch);
        paint();
    }
    function release(key, point, pointer) {
        const binding = bindings.get(key);
        if (!binding) return;
        binding.observer.disconnect();
        if (itemDrag?.key === key) itemDrag = null;
        const slot = slots.get(key);
        if (slot) paintGlow(binding.control, slot, false);
        if (point && pointer && binding.compatibility?.nativeDrop) {
            releaseTarget(binding);
            dropCompatibleTarget(binding.element, point, pointer);
        } else releaseTarget(binding, point);
        bindings.delete(key);
        if (point) onDrop?.(binding.element);
    }
    function bindItems() {
        observer.disconnect();
        observer.observe(document.body, { childList: true, subtree: true });
        observer.observe(document.documentElement, { childList: true });
        const claimedElements = new Set();
        let availabilityChanged = false;
        for (const [key, binding] of bindings) {
            if (isSourceAvailable(binding.element, binding.control, binding, true)) claimedElements.add(binding.element);
            else { release(key); availabilityChanged = true; }
        }
        for (const item of items) {
            const id = item.fingerprint?.elementId;
            const shadow = id ? document.getElementById(id)?.shadowRoot : null;
            if (shadow) observer.observe(shadow, { childList: true, subtree: true });
            if (bindings.has(item.key)) continue;
            const element = item.fingerprint && findTarget(item.fingerprint);
            if (!element) continue;
            const control = actionTarget(element);
            if (!isSourceAvailable(element, control, null, true)) {
                const attributes = { attributes: true, attributeFilter: ['hidden', 'style', 'class'] };
                observer.observe(element, attributes);
                if (control !== element) observer.observe(control, attributes);
                continue;
            }
            if (claimedElements.has(element)) continue;
            const binding = holdTarget(element);
            binding.observer = new MutationObserver(records => {
                // Keep the original control's own position and visibility
                // updates while the dock projects it elsewhere.
                for (const key of binding.compatibility?.originalStyles || []) {
                    if (element.style.getPropertyPriority(key) === 'important') continue;
                    binding.prior.set(key, { value: element.style.getPropertyValue(key), priority: '' });
                }
                const classChanged = records.some(record => record.attributeName === 'class');
                if (isSourceAvailable(element, binding.control, binding, classChanged)) scheduleAlign();
                else scheduleRebind();
            });
            const attributes = { attributes: true, attributeFilter: ['style', 'class', 'aria-busy', 'hidden'] };
            binding.observer.observe(element, attributes);
            if (binding.control !== element) binding.observer.observe(binding.control, attributes);
            bindings.set(item.key, binding);
            claimedElements.add(element);
            availabilityChanged = true;
        }
        for (const [key, slot] of slots) slot.hidden = !bindings.has(key);
        if (availabilityChanged) renderManager();
        paint();
    }
    function saveItems() {
        writeConfig({ dockItems: items });
        renderItems();
    }
    function renderItems() {
        for (const slot of slots.values()) slot.remove();
        slots.clear();
        for (const item of items) {
            if (slots.has(item.key)) continue;
            const slot = document.createElement('button');
            slot.type = 'button';
            slot.className = 'slot';
            const name = itemName(item);
            slot.title = name;
            slot.setAttribute('aria-label', `打开${name}`);
            const activate = async () => {
                const binding = bindings.get(item.key);
                if (!binding || !isSourceAvailable(binding.element, binding.control, binding)) return;
                // The slot owns the full hit area; activate the original
                // plugin entry while its original control supplies the visual.
                try {
                    if (binding.compatibility) await activateCompatibleTarget(binding.element, binding.compatibility);
                    else actionTarget(binding.element).click();
                } catch (error) {
                    console.error('[千机伞] 打开收纳球失败', error);
                    notify(error.message || '打开这个悬浮球失败，请重试。', 'warning');
                    return;
                }
                open = false;
                paint();
            };
            slot.addEventListener('click', event => { event.stopPropagation(); void activate(); });
            slot.addEventListener('pointerdown', event => {
                const binding = bindings.get(item.key);
                if (event.button !== 0 || !binding) return;
                itemDrag = { key: item.key, id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false };
                slot.setPointerCapture(event.pointerId);
            });
            slot.addEventListener('pointermove', event => {
                if (!itemDrag || itemDrag.id !== event.pointerId) return;
                const dx = event.clientX - itemDrag.startX, dy = event.clientY - itemDrag.startY;
                if (!itemDrag.active) {
                    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { itemDrag = null; return; }
                    if (Math.abs(dx) < 10) return;
                    itemDrag.active = true;
                    slot.setPointerCapture(event.pointerId);
                }
                event.preventDefault();
                itemDrag.x = event.clientX; itemDrag.y = event.clientY;
                scheduleAlign();
            });
            const finishItemDrag = event => {
                if (!itemDrag || itemDrag.id !== event.pointerId) return;
                const active = itemDrag.active;
                itemDrag = null;
                if (!active) {
                    const binding = bindings.get(item.key);
                    if (event.type === 'pointerup' && binding?.compatibility && (event.pointerType === 'touch' || binding.compatibility.nativeDrop)) {
                        if (binding.compatibility.nativeDrop) prepareCompatibleTarget(binding.element, event);
                        // A collected touch control can finish without click;
                        // consume any trailing click through the existing path.
                        releasedPointer = event.pointerId;
                        void activate();
                    }
                    return;
                }
                const rect = list.getBoundingClientRect();
                const outside = event.clientX < rect.left - 12 || event.clientX > rect.right + 12 || event.clientY < rect.top - 12 || event.clientY > rect.bottom + 12;
                if (event.type === 'pointerup' && outside) remove(item.key, { x: event.clientX, y: event.clientY }, event);
                else scheduleAlign();
                releasedPointer = event.pointerId;
            };
            slot.addEventListener('pointerup', finishItemDrag);
            slot.addEventListener('pointercancel', finishItemDrag);
            slots.set(item.key, slot);
            list.insertBefore(slot, empty);
        }
        bindItems();
    }
    function add(element) {
        const value = fingerprint(element);
        const key = targetKey(value);
        if (bindingsHas(element) || items.some(item => item.key === key || item.fingerprint && findTarget(item.fingerprint) === element)) {
            notify('这个悬浮球已经收纳了。'); return;
        }
        const button = actionTarget(element);
        const name = button.getAttribute('aria-label')?.trim() || button.getAttribute('title')?.trim();
        const item = { key, fingerprint: value, name: value.title || name };
        item.name = itemName(item).slice(0, 60);
        items = [...items, item];
        open = true;
        saveItems();
    }
    function remove(key, point, pointer) {
        release(key, point, pointer);
        items = items.filter(item => item.key !== key);
        saveItems();
        renderManager();
    }
    function pick(value = true) { picking = value; pickNote.hidden = !value; }
    pickNote.querySelector('[data-cancel]').addEventListener('click', () => pick(false));
    pickNote.querySelector('[data-floors]').addEventListener('click', () => { pick(false); showManager(); });
    empty.addEventListener('click', () => pick());

    function moveItem(key, targetKey) {
        if (!manager?.open) return;
        const from = items.findIndex(item => item.key === key);
        const to = items.findIndex(item => item.key === targetKey);
        if (from < 0 || to < 0 || from === to) return;
        const next = items.slice();
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        writeConfig({ dockItems: next });
        items = next;
        const targetSlot = slots.get(targetKey);
        list.insertBefore(slots.get(key), from < to ? targetSlot.nextSibling : targetSlot);
        scheduleAlign();
        renderManager(key);
        manager.querySelector('[data-sort-status]').textContent = `${itemName(moved)}已移至第 ${to + 1} 位，共 ${next.length} 个悬浮球。`;
    }
    function renderManager(movedKey) {
        if (!manager) return;
        const rows = manager.querySelector('[data-rows]');
        const focused = root.activeElement;
        const focusKey = focused?.closest('.manager-row')?.dataset.itemKey;
        let restoreFocus;
        const sortable = items.length > 1;
        manager.querySelector('[data-sort-hint]').hidden = !sortable;
        rows.replaceChildren();
        if (!items.length) {
            const empty = document.createElement('p'); empty.className = 'manager-empty';
            empty.textContent = '还没有收纳悬浮球。点「添加悬浮球」后，选择聊天界面上的原球。';
            rows.append(empty);
        }
        for (const [index, item] of items.entries()) {
            const row = document.createElement('div'); row.className = 'manager-row';
            row.dataset.itemKey = item.key;
            const name = itemName(item);
            const { elementId, scriptId, classSelector } = item.fingerprint || {};
            const source = [scriptId, elementId ? '#' + elementId : classSelector].filter(Boolean).join(' · ');
            const label = document.createElement('span'); label.textContent = name;
            if (source && source !== name) {
                const detail = document.createElement('small');
                detail.textContent = source;
                label.append(detail);
            }
            if (!bindings.has(item.key)) {
                const status = document.createElement('small'); status.className = 'source-state';
                status.textContent = '来源未显示';
                label.append(status);
            }
            const button = document.createElement('button'); button.type = 'button'; button.textContent = '移出';
            button.dataset.remove = '';
            button.setAttribute('aria-label', `移出${name}`);
            button.addEventListener('click', () => remove(item.key));
            if (sortable) {
                row.classList.add('sortable');
                const { handle, steps } = createSortControls(name, items[index - 1]?.key, items[index + 1]?.key, target => moveItem(item.key, target));
                row.append(handle, label, steps, button);
            } else row.append(label, button);
            rows.append(row);
            if (focusKey === item.key) {
                restoreFocus = sortFocus(row, focused.dataset.move, button);
            }
        }
        restoreFocus?.focus({ preventScroll: movedKey !== focusKey });
    }
    let disposeManagerViewport = null;
    let choiceSignature = '';
    let floorView;
    function moveFloor(key, targetKey) {
        if (!manager?.open || !floorView || !floors.move(key, targetKey)) return;
        // Update arrow neighbours before another keypress or tap can reuse the old order.
        renderFloorChoices(floorView.entries, floorView.id, key);
        const keys = [...floors.choices.keys()];
        manager.querySelector('[data-floor-sort-status]').textContent =
            `${floors.choices.get(key)}已移至第 ${keys.indexOf(key) + 1} 位，共 ${keys.length} 个楼层按钮。`;
    }
    function renderFloorChoices(entries, id, movedKey) {
        if (!manager) return;
        floorView = { entries, id };
        const area = manager.querySelector('.floor-choices');
        const choices = new Map(floors.choices);
        for (const entry of entries) choices.set(entry.key, entry.label);
        const availability = new Map(entries.map(entry => [entry.key, entry.unavailableHint || '']));
        const selected = [...floors.choices.keys()];
        const signature = JSON.stringify([id, [...choices], selected, [...availability]]);
        if (signature === choiceSignature) return;
        choiceSignature = signature;
        const focused = root.activeElement;
        const focusKey = area.contains(focused) ? focused.dataset.floorChoice ?? focused.closest('[data-item-key]')?.dataset.itemKey : null;
        let restoreFocus;
        area.querySelector('.panel-heading').hidden = false;
        area.querySelector('.floor-context').textContent = id == null ? '无目标楼层' : `第 ${id} 楼`;
        area.querySelector('[data-floor-sort-hint]').hidden = selected.length < 2;
        const hint = area.querySelector('[data-floor-empty]');
        hint.hidden = Boolean(choices.size);
        if (!choices.size) hint.textContent = id == null ? '把消息滚到阅读区中间，再来选择这楼的按钮。' : '这一楼没有可收纳的按钮。';
        const list = area.querySelector('[data-floor-rows]');
        list.hidden = !choices.size;
        const rows = document.createDocumentFragment();
        // Map insertion order puts the saved selections first, followed by the other available actions.
        let index = 0;
        for (const [key, name] of choices) {
            const row = document.createElement('div'); row.className = 'floor-choice';
            const label = document.createElement('label');
            const text = document.createElement('span'); text.className = 'choice-name'; text.textContent = name;
            const hint = availability.get(key) ?? '本楼不可用';
            if (hint) {
                const state = document.createElement('small'); state.textContent = hint; text.append(state);
            }
            const box = document.createElement('input');
            box.type = 'checkbox'; box.checked = floors.choices.has(key); box.dataset.floorChoice = key;
            box.addEventListener('change', () => floors.select(key, name, box.checked));
            const check = document.createElement('span'); check.className = 'choice-check'; check.append(box);
            label.append(text, check); row.append(label);
            if (box.checked) {
                row.dataset.itemKey = key;
                if (selected.length > 1) {
                    row.classList.add('sortable');
                    const { handle, steps } = createSortControls(name, selected[index - 1], selected[index + 1], target => moveFloor(key, target));
                    row.prepend(handle); row.append(steps);
                }
            }
            rows.append(row);
            if (focusKey === key) restoreFocus = sortFocus(row, focused.dataset.move, box);
            index++;
        }
        list.replaceChildren(rows);
        restoreFocus?.focus({ preventScroll: focusKey !== movedKey });
    }
    function showManager() {
        if (manager) { manager.focus(); return; }
        manager = createDockManager(dockConfig, setGridSize, pick);
        root.append(manager);
        renderManager();
        const disposeFloatSort = installDockSort(manager, manager.querySelector('[data-rows]'), moveItem);
        const disposeFloorSort = installDockSort(manager, manager.querySelector('[data-floor-rows]'), moveFloor);
        // Keep the header at the same height when changing to a shorter tab.
        disposeManagerViewport = bindDialogViewport(manager, 720);
        manager.addEventListener('close', () => {
            disposeFloorSort(); disposeFloatSort(); disposeManagerViewport?.(); disposeManagerViewport = null;
            manager.remove(); manager = null; choiceSignature = ''; floorView = null; floors.setManaging(false);
        }, { once: true });
        manager.showModal();
        floors.setManaging(true);
        paint();
    }

    const toggleHub = () => {
        if (dragged) { dragged = false; return; }
        open = !open;
        if (open) bindItems();
        else paint();
    };
    const cleanupPress = bindPressActions(hub, { click: toggleHub, hold: () => { hubHeld = true; showManager(); } });
    hub.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        const view = viewport();
        const rect = hub.getBoundingClientRect();
        gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left - view.left, top: rect.top - view.top, open };
        dragged = false;
        hubHeld = false;
        hub.classList.add('pressed');
        hub.setPointerCapture(event.pointerId);
    });
    hub.addEventListener('pointermove', event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
        if (!dragged && Math.hypot(dx, dy) < 7) return;
        dragged = true;
        hub.classList.add('dragging');
        open = false;
        position = { x: gesture.left + dx, y: gesture.top + dy, edge: '' };
        paint();
    });
    const finishDrag = event => {
        if (!gesture) return;
        hub.classList.remove('dragging', 'pressed');
        if (dragged) {
            const view = viewport();
            position = settleDock(position, view.width, view.height);
            open = position.edge ? false : gesture.open;
            localStorage.setItem(POSITION_KEY, JSON.stringify(position));
            paint();
        } else if (event.type === 'pointerup' && event.pointerType === 'touch' && !hubHeld) {
            // Edge-clipped touch buttons can receive pointerup without a
            // browser click. Activate here once, consuming any later click.
            releasedPointer = event.pointerId;
            toggleHub();
        }
        gesture = null;
    };
    hub.addEventListener('pointerup', finishDrag);
    hub.addEventListener('pointercancel', finishDrag);

    const onClick = event => {
        // Touch activation and drag release already finished on pointerup.
        // Consume that gesture's trailing click; the next pointerdown clears it.
        if (releasedPointer !== null && event.pointerId === releasedPointer) {
            releasedPointer = null;
            event.preventDefault(); event.stopImmediatePropagation(); return;
        }
        if (event.composedPath().includes(host)) return;
        if (open && floors.size && event.isTrusted && event.target.closest?.('#chat')) { open = false; paint(); }
        if (!picking) return;
        const element = floatingTarget(event);
        if (!element) return;
        event.preventDefault(); event.stopImmediatePropagation();
        pick(false); add(element);
    };
    const onDown = event => {
        if (event[NATIVE_DOCK_EVENT]) return;
        releasedPointer = null;
        if (event.composedPath().includes(host)) return;
        if (open && !(floors.size && event.target.closest?.('#chat'))) { open = false; paint(); }
        const target = floatingTarget(event);
        externalDrag = target && !bindingsHas(target) ? { target, x: event.clientX, y: event.clientY, pointerId: event.pointerId } : null;
    };
    const bindingsHas = element => Array.from(bindings.values()).some(binding => binding.element === element);
    const onUp = event => {
        if (event[NATIVE_DOCK_EVENT]) return;
        const drag = externalDrag;
        externalDrag = null;
        if (!drag || drag.pointerId !== event.pointerId || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 12) return;
        const rect = hub.getBoundingClientRect();
        if (event.clientX >= rect.left - 24 && event.clientX <= rect.right + 24 && event.clientY >= rect.top - 24 && event.clientY <= rect.bottom + 24) {
            if (dockCompatibility(drag.target)?.elementId === 'bbi-app-host') {
                // Let its original pointerup finish edge snapping and Vue's
                // style update before recording the position to restore.
                requestAnimationFrame(() => { if (host.isConnected && drag.target.isConnected) add(drag.target); });
            } else add(drag.target);
        }
    };
    const onKey = event => { if (event.key === 'Escape') pick(false); };
    const cancelExternal = () => { externalDrag = null; };
    const onPointerStart = event => {
        if (event[NATIVE_DOCK_EVENT]) return;
        const path = event.composedPath();
        if (picking && !path.includes(host)) {
            const target = floatingTarget(event);
            if (target && dockCompatibility(target)) { releasedPointer = null; event.stopImmediatePropagation(); return; }
        }
        const point = event.touches?.[0] || event;
        for (const binding of bindings.values()) {
            if (!binding.compatibility?.coordinates) continue;
            const rect = binding.element.getBoundingClientRect();
            if (rect.width && point.clientX >= rect.left && point.clientX <= rect.right && point.clientY >= rect.top && point.clientY <= rect.bottom) {
                suppressCoordinateStart(binding.element); scheduleAlign();
            }
        }
    };
    const pointerStarts = ['pointerdown', 'touchstart', 'mousedown'];
    for (const name of pointerStarts) window.addEventListener(name, onPointerStart, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', cancelExternal, true);
    document.addEventListener('keydown', onKey);
    list.addEventListener('scroll', scheduleAlign, { passive: true });
    root.addEventListener('keydown', event => event.stopPropagation());
    function scheduleRebind() {
        if (rebindTimer) return;
        rebindTimer = setTimeout(() => { rebindTimer = 0; bindItems(); }, 120);
    }
    const observer = new MutationObserver(records => {
        floors.connect();
        // Only missing/recreated selected nodes need lookup. Streaming changes
        // in the chat never require re-projecting every docked control.
        if (!items.length || items.every(item => {
            const binding = bindings.get(item.key);
            return binding ? isSourceAvailable(binding.element, binding.control, binding) : !mayChangeFloatingTarget(records, item.fingerprint);
        })) return;
        scheduleRebind();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    observer.observe(document.documentElement, { childList: true });
    window.addEventListener('resize', paint);
    window.visualViewport?.addEventListener('resize', paint);
    window.visualViewport?.addEventListener('scroll', paint);
    renderItems();
    return {
        manage: showManager,
        pick,
        handleBack() {
            if (manager?.open) { manager.close(); return true; }
            if (picking) { pick(false); return true; }
            if (!open) return false;
            open = false;
            paint();
            return true;
        },
        reveal() { open = true; bindItems(); hub.focus({ preventScroll: true }); },
        destroy() {
            disposeManagerViewport?.(); disposeManagerViewport = null;
            manager?.close();
            nativeTouchStyle.remove();
            for (const name of pointerStarts) window.removeEventListener(name, onPointerStart, true);
            cleanupSync(); cleanupPress(); observer.disconnect();
            floors.destroy();
            clearTimeout(rebindTimer); cancelAnimationFrame(layoutFrame);
            for (const key of Array.from(bindings.keys())) release(key);
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('pointerdown', onDown, true);
            document.removeEventListener('pointerup', onUp, true);
            document.removeEventListener('pointercancel', cancelExternal, true);
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', paint);
            window.visualViewport?.removeEventListener('resize', paint);
            window.visualViewport?.removeEventListener('scroll', paint);
            host.remove();
        },
    };
}
