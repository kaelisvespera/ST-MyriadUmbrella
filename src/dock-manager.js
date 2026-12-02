import { MAX_DOCK_COLUMNS, MAX_DOCK_ROWS } from './dock-geometry.js';

export const dockManagerCss = `
    .dock-manager[open]{display:flex;flex-direction:column;padding:0;overflow:hidden;border-radius:18px;box-shadow:0 12px 42px color-mix(in srgb,var(--tt-ink) 12%,transparent);--divider:color-mix(in srgb,var(--tt-ink) 14%,transparent);--wash:color-mix(in srgb,var(--tt-ink) 5%,var(--tt-surface))}
    .manager-head,.panel-heading,.layout-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .manager-head{flex:none;padding:12px 18px;border-bottom:1px solid var(--divider)}
    .manager-head h3{margin:0;font-size:20px;line-height:1.3;letter-spacing:.02em}
    .manager-head h3:focus{outline:none}
    .manager-head [data-close]{min-height:40px;padding:4px 18px;background:var(--tt-ink);color:var(--tt-surface);border:0;border-radius:12px;font-weight:600}
    .manager-body{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scroll-padding-top:48px;padding:16px 18px 18px}
    .layout-card{padding:12px 14px 14px;background:var(--wash);border:1px solid var(--divider);border-radius:12px}
    .layout-card h4,.panel-heading strong{font-size:14px;font-weight:650;margin:0}
    .layout-heading{margin-bottom:8px}
    .grid-sample{display:grid;align-content:center;justify-content:end;max-width:70px;height:24px}
    .grid-sample i{width:var(--dot);height:var(--dot);border-radius:50%;background:var(--tt-ink);opacity:.65}
    .layout-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .layout-fields label{display:grid;gap:3px;font-size:12px}
    .layout-fields select{width:100%;min-width:0;min-height:40px;border:1px solid var(--tt-border);border-radius:8px;padding:4px 8px;background:var(--tt-surface);color:var(--tt-ink);font-size:16px}
    .manager-tabs{position:sticky;top:0;z-index:1;display:flex;gap:20px;margin-top:12px;border-bottom:1px solid var(--divider);background:var(--tt-surface)}
    .manager-tabs [role=tab]{min-height:44px;padding:0 2px;background:transparent;border:0;border-radius:0;color:inherit;touch-action:manipulation;user-select:none;-webkit-tap-highlight-color:transparent}
    .manager-tabs [aria-selected=true]{font-weight:700;box-shadow:inset 0 -3px var(--tt-ink)}
    .manager-tabs button:focus-visible,.choice-list input:focus-visible{outline-offset:-2px}
    .manager-panel{padding-top:12px}
    .panel-heading{min-height:38px;margin-bottom:6px}
    .floor-context,.source-state{font-size:12px;font-weight:500;padding:2px 8px;border-radius:7px;background:var(--wash);border:1px solid var(--divider)}
    .choice-list,.float-list:not(:empty){border:1px solid var(--divider);border-radius:11px;overflow:hidden}
    .choice-list label,.manager-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 12px;min-height:46px;margin:0;overflow-wrap:anywhere}
    .floor-choice+.floor-choice,.manager-row+.manager-row{border-top:1px solid var(--divider)}
    .choice-list label{cursor:pointer}.floor-choice[data-item-key]{background:var(--wash)}
    .floor-choice.sortable{display:grid;grid-template-columns:32px minmax(0,1fr) auto 32px;align-items:center;gap:4px;padding:3px 6px}
    .floor-choice.sortable label{display:contents}
    .floor-choice.sortable .sort-handle{grid-area:1/1}
    .floor-choice.sortable .choice-name{grid-area:1/2;display:flex;flex-direction:column;justify-content:center;min-height:40px;overflow-wrap:anywhere}
    .floor-choice.sortable .sort-steps{grid-area:1/3}
    .floor-choice.sortable .choice-check{grid-area:1/4;display:grid;place-items:center;min-height:40px}
    .choice-list input{margin:0;width:19px;height:19px;flex:none;accent-color:var(--tt-ink)}
    .choice-list small,.manager-row small{display:block;font-size:12px;opacity:.8;overflow-wrap:anywhere}
    .manager-row button,.panel-heading [data-pick]{flex:none;min-height:38px;border-radius:8px}
    .manager-row button{border:0;background:transparent;text-decoration:underline;text-underline-offset:3px}
    .manager-row.sortable{display:grid;grid-template-columns:32px minmax(0,1fr) auto auto;gap:6px;padding:6px}
    .sort-handle{display:grid;place-items:center;align-self:stretch;min-height:40px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
    .sort-handle::before{content:'';width:10px;height:15px;background:radial-gradient(circle,currentColor 1.25px,transparent 1.5px) 0 0 / 5px 5px}
    .sort-handle:active{cursor:grabbing}.sort-source{background:var(--wash)}
    .sort-before{box-shadow:inset 0 3px var(--tt-ink)}.sort-after{box-shadow:inset 0 -3px var(--tt-ink)}
    .sort-steps{display:flex;align-items:center;gap:2px}
    .sort-steps button{width:34px;min-height:40px;border:0;border-radius:8px;padding:0;text-decoration:none;font-size:17px;background:var(--wash)}
    .sort-steps button:focus-visible{outline-offset:-2px}
    .manager-row.sortable [data-remove]{padding:4px;min-height:40px}
    .sort-hint{margin:0 0 8px;font-size:12px;opacity:.8}
    .sort-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
    .manager-row .source-state{display:inline-block;margin-top:4px}
    .manager-empty{margin:0;padding:12px;font-size:13px;line-height:1.55}
    @media(max-width:350px),(max-height:490px){.manager-body{padding:10px 12px}.manager-head{padding:7px 12px}.layout-card{padding:8px 10px}.manager-tabs{margin-top:6px}}
`;

export function createSortControls(name, previous, next, moveTo) {
    const handle = document.createElement('span'); handle.className = 'sort-handle'; handle.dataset.sortHandle = '';
    handle.title = '拖动排序'; handle.setAttribute('aria-hidden', 'true');
    const steps = document.createElement('div'); steps.className = 'sort-steps';
    for (const [direction, key, action, arrow] of [['up', previous, '上移', '↑'], ['down', next, '下移', '↓']]) {
        const step = document.createElement('button');
        step.type = 'button'; step.dataset.move = direction; step.textContent = arrow;
        step.title = action + name; step.setAttribute('aria-label', step.title);
        step.disabled = key == null;
        if (!step.disabled) step.addEventListener('click', () => moveTo(key));
        steps.append(step);
    }
    return { handle, steps };
}

export function sortFocus(row, direction, fallback) {
    if (!direction) return fallback;
    const enabled = [...row.querySelectorAll('[data-move]:enabled')];
    return enabled.find(button => button.dataset.move === direction) || enabled[0] || fallback;
}

export function createDockManager(config, setGridSize, startPick) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dock-manager';
    dialog.setAttribute('aria-labelledby', 'dock-manager-title');
    dialog.innerHTML = `
        <header class="manager-head"><h3 id="dock-manager-title" tabindex="-1" autofocus>管理收纳</h3><button type="button" data-close>完成</button></header>
        <div class="manager-body">
            <section class="layout-card" aria-labelledby="dock-layout-title">
                <div class="layout-heading"><h4 id="dock-layout-title">展开布局</h4><div class="grid-sample" aria-hidden="true"></div></div>
                <div class="layout-fields"><label>每行个数<select name="dockColumns"></select></label><label>最多显示行数<select name="dockRows"></select></label></div>
            </section>
            <div class="manager-tabs" role="tablist" aria-label="收纳类型">
                <button type="button" role="tab" id="floor-tab" aria-controls="floor-panel" aria-selected="true">楼层按钮</button>
                <button type="button" role="tab" id="float-tab" aria-controls="float-panel" aria-selected="false" tabindex="-1">悬浮球</button>
            </div>
            <section class="manager-panel floor-choices" id="floor-panel" role="tabpanel" aria-labelledby="floor-tab">
                <div class="panel-heading" hidden><strong>选择收纳的按钮</strong><span class="floor-context"></span></div>
                <p class="sort-hint" data-floor-sort-hint hidden>拖动手柄，或点上下箭头调整已收纳按钮的顺序。</p>
                <div class="choice-list" data-floor-rows hidden></div>
                <p class="manager-empty" data-floor-empty hidden></p>
                <span class="sort-status" role="status" data-floor-sort-status></span>
            </section>
            <section class="manager-panel" id="float-panel" role="tabpanel" aria-labelledby="float-tab" hidden>
                <div class="panel-heading"><strong>已收纳的悬浮球</strong><button type="button" data-pick>＋ 添加悬浮球</button></div>
                <p class="sort-hint" data-sort-hint hidden>拖动左侧手柄，或点上下箭头调整顺序。</p>
                <div class="float-list" data-rows></div>
                <span class="sort-status" role="status" data-sort-status></span>
            </section>
        </div>`;
    for (const select of dialog.querySelectorAll('select')) {
        const columns = select.name === 'dockColumns';
        if (!columns) select.add(new Option('自动', '0'));
        for (let i = 1; i <= (columns ? MAX_DOCK_COLUMNS : MAX_DOCK_ROWS); i++) {
            select.add(new Option(i + (columns ? ' 个' : ' 行'), String(i)));
        }
        select.value = String(config[select.name]);
        select.addEventListener('change', () => setGridSize({ [select.name]: Number(select.value) }));
    }
    const tabs = [...dialog.querySelectorAll('[role=tab]')];
    function activate(tab) {
        for (const item of tabs) {
            const selected = item === tab;
            item.setAttribute('aria-selected', String(selected));
            item.tabIndex = selected ? 0 : -1;
            dialog.querySelector('#' + item.getAttribute('aria-controls')).hidden = !selected;
        }
    }
    for (const tab of tabs) {
        tab.addEventListener('click', () => activate(tab));
        tab.addEventListener('keydown', event => {
            const next = { ArrowRight: tabs[1 - tabs.indexOf(tab)], ArrowLeft: tabs[1 - tabs.indexOf(tab)], Home: tabs[0], End: tabs[1] }[event.key];
            if (!next) return;
            event.preventDefault();
            activate(next);
            next.focus();
        });
    }
    dialog.querySelector('[data-pick]').addEventListener('click', () => { dialog.close(); startPick(); });
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    return dialog;
}

export function updateGridSample(dialog, layout) {
    const grid = dialog.querySelector('.grid-sample');
    const { columns, visibleCount } = layout;
    const signature = columns + '/' + visibleCount;
    if (grid.dataset.shape === signature) return;
    grid.dataset.shape = signature;
    const rows = Math.ceil(visibleCount / columns);
    const gap = Math.min(2, 8 / rows);
    const dot = Math.min(6, (24 - gap * (rows - 1)) / rows);
    grid.style.gap = gap + 'px';
    grid.style.setProperty('--dot', dot + 'px');
    grid.style.gridTemplateColumns = `repeat(${columns}, var(--dot))`;
    grid.replaceChildren(...Array.from({ length: visibleCount }, () => document.createElement('i')));
}
