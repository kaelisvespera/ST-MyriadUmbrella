// 功能参考飞鸟的类名复制器：https://github.com/milidraco2-sketch/class-copier
import { readPanelViewport } from './viewport.js';
import { isDockedTarget } from './dock-targets.js';

const positionKey = 'st-tavern-tools-class-copier-position';
const doubleTapMs = 300;

function selectorFor(element) {
    const id = element.id ? '#' + CSS.escape(element.id) : '';
    const classes = Array.from(element.classList, name => '.' + CSS.escape(name)).join('');
    return id + classes || CSS.escape(element.localName);
}

async function writeSelector(selector) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(selector);
            return;
        }
    } catch { /* A restricted WebView may still support the native copy event. */ }
    function writeToEvent(event) {
        if (!event.clipboardData) return;
        event.clipboardData.setData('text/plain', selector);
        event.preventDefault();
        event.stopImmediatePropagation();
        copied = true;
    }
    let copied = false;
    window.addEventListener('copy', writeToEvent, true);
    try { document.execCommand('copy'); }
    finally { window.removeEventListener('copy', writeToEvent, true); }
    if (!copied) throw new Error('clipboard unavailable');
}

export function installClassCopier() {
    const lifetime = new AbortController();
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'qjs-class-copier';
    button.setAttribute('aria-label', '类名复制器');
    button.setAttribute('aria-pressed', 'false');
    button.title = '开启类名复制模式';
    button.innerHTML = '<i class="fa-solid fa-copy" aria-hidden="true"></i>';
    const status = document.createElement('output');
    status.id = 'qjs-class-copier-status';
    status.setAttribute('role', 'status');
    status.hidden = true;
    const style = document.createElement('style');
    style.textContent = [
        '#qjs-class-copier{position:fixed;left:0;top:0;z-index:2147483000;box-sizing:border-box;width:40px;height:40px;padding:0;margin:0;display:grid;place-items:center;border-radius:50%;border:1px solid var(--SmartThemeBorderColor,#777);background:var(--SmartThemeBlurTintColor,#333);color:var(--SmartThemeBodyColor,#fff);font-size:17px;cursor:grab;touch-action:none;user-select:none;transition:none}',
        '#qjs-class-copier[aria-pressed=true]{outline:2px solid #43bb91;outline-offset:1px}',
        '#qjs-class-copier-status:not([hidden]){position:fixed;z-index:2147483001;bottom:12%;left:50%;transform:translateX(-50%);box-sizing:border-box;max-width:90vw;width:max-content;padding:.45em .75em;border-radius:6px;background:var(--SmartThemeBlurTintColor,#333);color:var(--SmartThemeBodyColor,#fff);border:1px solid var(--SmartThemeBorderColor,#777);overflow-wrap:anywhere;pointer-events:none}',
    ].join('\n');
    document.head.append(style);
    document.body.append(button, status);

    let mode = null, highlight = null, previousOutline = [];
    let pending = null, press = null, passing = false, drag = null, suppressClick = false;
    let statusTimer = 0, feedbackVersion = 0, placementFrame = 0;
    let preferred = null;
    try {
        const saved = JSON.parse(localStorage.getItem(positionKey));
        if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) preferred = saved;
    } catch { /* storage is optional */ }

    function place(point = preferred) {
        if (isDockedTarget(button)) return;
        const view = readPanelViewport(), box = button.getBoundingClientRect();
        const right = view.left + view.width - box.width - 4, bottom = view.top + view.height - box.height - 4;
        const x = Math.max(view.left + 4, Math.min(point?.x ?? right - 8, right));
        const y = Math.max(view.top + 4, Math.min(point?.y ?? view.top + 76, bottom));
        if (!box.width || !box.height) return;
        const dx = x - box.left, dy = y - box.top;
        if (Math.abs(dx) > .1 || Math.abs(dy) > .1) {
            const css = getComputedStyle(button);
            const left = parseFloat(css.left) + dx * button.offsetWidth / box.width;
            const top = parseFloat(css.top) + dy * button.offsetHeight / box.height;
            if (Math.abs(dx) > .1) button.style.left = left + 'px';
            if (Math.abs(dy) > .1) button.style.top = top + 'px';
        }
        return { x, y };
    }
    function schedulePlacement() {
        if (placementFrame) return;
        placementFrame = requestAnimationFrame(() => {
            placementFrame = 0;
            place(drag?.point ?? preferred);
        });
    }
    place();
    const on = (target, name, listener) => target?.addEventListener(name, listener, { signal: lifetime.signal });
    on(window, 'resize', schedulePlacement);
    on(window.visualViewport, 'resize', schedulePlacement);
    on(window.visualViewport, 'scroll', schedulePlacement);

    function paint(element) {
        if (element === highlight) return;
        for (const {property, value, priority, written} of previousOutline) {
            const inline = highlight.style;
            if (inline.getPropertyValue(property) !== written || inline.getPropertyPriority(property) !== 'important') continue;
            if (value) inline.setProperty(property, value, priority);
            else inline.removeProperty(property);
        }
        highlight = element?.style ? element : null;
        previousOutline = [];
        if (highlight) {
            const inline = highlight.style;
            previousOutline = ['outline-style','outline-color','outline-width'].map(property => ({
                property, value: inline.getPropertyValue(property), priority: inline.getPropertyPriority(property),
            }));
            inline.setProperty('outline', '2px solid #43bb91', 'important');
            for (const saved of previousOutline) saved.written = inline.getPropertyValue(saved.property);
        }
    }
    async function copy(selector) {
        const ticket = ++feedbackVersion;
        let message;
        try { await writeSelector(selector); message = '已复制 ' + selector; }
        catch { message = '复制失败：' + selector; }
        if (!mode || ticket !== feedbackVersion) return;
        status.textContent = message;
        status.hidden = false;
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => { status.hidden = true; }, 2200);
    }
    function cancelPending() {
        if (pending) clearTimeout(pending.timer);
        pending = null;
    }
    function firstTap(element, x, y) {
        if (pending) { void copy(pending.selector); cancelPending(); }
        const selector = selectorFor(element);
        pending = { element, x, y, selector, timer: setTimeout(() => { pending = null; void copy(selector); }, doubleTapMs) };
    }
    function target(event) {
        const path = event.composedPath();
        if (path.includes(button) || path.includes(status)) return null;
        if (path.some(node => node.matches?.('[data-setting="classCopier"]') ||
            (node.localName === 'label' && node.control?.dataset.setting === 'classCopier'))) return null;
        return path.find(node => node.nodeType === 1);
    }
    function intercept(event) {
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
    }
    function down(event) {
        const el = target(event);
        passing = false;
        press = null;
        if (!el || !event.isPrimary || event.button !== 0) return;
        passing = pending?.element === el && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) <= 12;
        if (passing) { cancelPending(); return; }
        press = { el, id: event.pointerId, x: event.clientX, y: event.clientY };
        intercept(event);
    }
    function up(event) {
        if (press?.id !== event.pointerId) return;
        const { el, x, y } = press;
        press = null;
        if (Math.hypot(event.clientX - x, event.clientY - y) <= 12 && el.isConnected) firstTap(el, x, y);
        intercept(event);
    }
    function stopMode() {
        if (!mode) return false;
        mode.abort();
        mode = null; press = null; passing = false;
        cancelPending(); paint(null); clearTimeout(statusTimer); feedbackVersion++;
        status.hidden = true;
        button.setAttribute('aria-pressed', 'false'); button.title = '开启类名复制模式';
        return true;
    }
    function startMode() {
        mode = new AbortController();
        button.setAttribute('aria-pressed', 'true');
        button.title = '退出类名复制模式';
        const capture = (name, listener) => window.addEventListener(name, listener, { capture: true, passive: false, signal: mode.signal });
        capture('pointerdown', down);
        capture('pointerup', up);
        capture('pointercancel', () => { press = null; passing = false; });
        // The dropdown opens on mousedown or touchend. Let the second physical
        // gesture reach the original handlers, including their mobile click deduplication.
        for (const name of ['mousedown', 'mouseup', 'touchstart', 'touchend', 'click']) capture(name, event => {
            if (passing || !target(event) || event.button > 0 || (name === 'click' && event.detail === 0)) return;
            if (name === 'touchstart') event.stopImmediatePropagation();
            else intercept(event);
        });
        capture('pointerover', event => { if (event.pointerType !== 'touch') paint(target(event)); });
        capture('pointerout', event => { if (!event.relatedTarget) paint(null); });
        capture('keydown', event => { if (event.key === 'Escape') { intercept(event); stopMode(); } });
    }

    on(button, 'pointerdown', event => {
        if (event.button !== 0 || !event.isPrimary || isDockedTarget(button)) return;
        suppressClick = false;
        const rect = button.getBoundingClientRect();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
        button.setPointerCapture(event.pointerId);
    });
    on(button, 'pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (!suppressClick && Math.hypot(dx, dy) < 6) return;
        suppressClick = true;
        drag.point = {x: drag.left + dx, y: drag.top + dy};
        schedulePlacement();
    });
    on(button, 'pointerup', event => {
        if (drag?.id !== event.pointerId) return;
        if (suppressClick) {
            cancelAnimationFrame(placementFrame); placementFrame = 0;
            const final = place({ x: drag.left + event.clientX - drag.x, y: drag.top + event.clientY - drag.y });
            if (final) {
                preferred = final;
                try { localStorage.setItem(positionKey, JSON.stringify(preferred)); } catch { /* storage is optional */ }
            }
        }
        drag = null;
    });
    on(button, 'pointercancel', () => { drag = null; });
    on(button, 'click', event => {
        if (suppressClick && event.detail) { suppressClick = false; return; }
        if (!stopMode()) startMode();
    });
    function dispose() {
        stopMode();
        lifetime.abort();
        cancelAnimationFrame(placementFrame);
        button.remove(); status.remove(); style.remove();
    }
    dispose.handleBack = stopMode;
    return dispose;
}
