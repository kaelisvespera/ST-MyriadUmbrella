const BLOCKS = 'p,li,summary,pre,blockquote,h1,h2,h3,h4,h5,h6,td,th,div';

export function detailsState(container) {
    return Array.from(container.querySelectorAll('details'), element => ({
        open: element.open,
        summary: element.querySelector('summary')?.textContent.trim() ?? '',
    }));
}

export function restoreDetails(row, states) {
    if (!states.length) return;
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
        if (element.open !== state.open) element.open = state.open;
    }
}

export function floorAnchor(body, target, selector = BLOCKS) {
    const block = target.closest(selector);
    const blocks = Array.from(body.querySelectorAll(selector));
    const i = blocks.indexOf(block);
    return { i, selector, count: blocks.length, text: i < 0 ? '' : block.textContent.trim(), top: (i < 0 ? body : block).getBoundingClientRect().top };
}

export function findFloorAnchor(body, anchor) {
    const blocks = Array.from(body.querySelectorAll(anchor.selector));
    if (anchor.i < 0) return body;
    const fallback = blocks[Math.min(anchor.i, blocks.length - 1)] ?? body;
    if (blocks.length === anchor.count || !anchor.text) return fallback;
    const matches = blocks.filter(block => block.textContent.trim() === anchor.text);
    return matches.length === 1 ? matches[0] : fallback;
}

export const usableHeight = () => Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity);
export const manualScrollEvents = ['pointerdown', 'touchmove', 'wheel'];

export function afterEditViewport(baseline, run) {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    let frame, deadline;
    const classes = new MutationObserver(schedule);
    function stop() {
        cancelAnimationFrame(frame);
        clearTimeout(deadline);
        classes.disconnect();
        window.removeEventListener('resize', schedule);
        viewport?.removeEventListener('resize', schedule);
    }
    function finish() {
        stop();
        run();
    }
    function schedule() {
        cancelAnimationFrame(frame);
        // Two quiet frames let TT finish its own layout and virtual-list scroll.
        frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                if (baseline !== null && (baseline - usableHeight() > 28
                    || root.classList.contains('mfi-inner-ui-kb-freeze')
                    || root.classList.contains('mfi-external-kb-freeze'))) return;
                finish();
            });
        });
    }
    if (baseline !== null) {
        classes.observe(root, { attributes: true, attributeFilter: ['class'] });
        window.addEventListener('resize', schedule, { passive: true });
        viewport?.addEventListener('resize', schedule, { passive: true });
    }
    deadline = setTimeout(finish, 650);
    schedule();
    return stop;
}

export function watchRenderedMessage(chat, row, currentRow, restore) {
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
