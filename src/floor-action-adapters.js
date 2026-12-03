// Only inspect ST's action containers. A message can contain arbitrary rendered
// HTML, including buttons and markup that looks exactly like an ST toolbar.
export const FLOOR_ACTION_REGION = [
    '.mes_buttons', '.mes-buttons', '.extraMesButtons', '.mes_footer', '.mes_reasoning_actions',
    '.swipe_left', '.swipeRightBlock', '.blai-diff-btn-bottom', '.th-content-counter-btn',
    '.rbt-mes-actions', '.rbt-mes-swipes', '.mes_edit_buttons', '#curEditTextarea', '.reasoning_edit_textarea',
    '.bai-bai-toolkit-message-edit-bottom-actions',
].join(',');

// Keep these recognized sources collected while TT locks the streaming toolbar.
export const STREAM_COLLECTED_KEYS = ['favorite', 'image', 'count'];

const toolbar = '.mes_buttons,.mes-buttons,.extraMesButtons,.mes_footer,.mes_reasoning_actions';
const controls = 'button,a[href],input[type="button"],[role="button"],[role="menuitem"],.mes_button,.menu_button,.interactable,.custom_interactable';
const excluded = '.extraMesButtonsHint,.edit_button:not(.mes_reasoning_delete),.mes_edit_done,.mes_edit_cancel,.tt-control-shell,[contenteditable="true"],'
    + '.rbt-edit-save,.rbt-edit-cancel,.rbt-edit-more,[data-bai-bai-toolkit-bottom-action],'
    + '.mes_text,.mes_reasoning,form,input:not([type="button"]),select,textarea,[aria-haspopup="menu"],[aria-haspopup="true"],[role="menu"],[aria-expanded]';
const native = new Set([
    'mes_translate', 'sd_message_gen', 'mes_narrate', 'mes_prompt', 'mes_hide', 'mes_unhide',
    'mes_media_gallery', 'mes_media_list', 'mes_embed', 'mes_swipe_picker', 'mes_create_bookmark',
    'mes_create_branch', 'mes_copy', 'mes_bookmark', 'mes_edit', 'mes_reasoning_close_all',
    'mes_reasoning_copy', 'mes_reasoning_edit', 'mes_reasoning_delete', 'swipe_left', 'swipe_right',
    'mes_edit_delete', 'mes_edit_up', 'mes_edit_down', 'mes_edit_copy', 'mes_edit_add_reasoning',
]);
const extensions = [
    ['th-chat-search-mes-favorite', 'favorite', '收藏', 'fa-heart'],
    ['bbi-tag-action', 'image', '柏宝绘', 'fa-palette'],
    ['th-content-counter-btn', 'count', '字数统计', 'fa-chart-simple'],
    ['blai-diff-btn', 'rewrite', '词汇映射', 'fa-clock-rotate-left'],
    ['bby-message-rewrite-action', 'pen', 'AI 标注改写', 'fa-pen-nib'],
    ['sp-anchor-btn', 'coordinate', '构画 · 收藏此楼', 'fa-map-pin'],
];
const genericClass = /^(?:fa(?:s|r|b|l|d)?|fa-.+|mes_button|menu_button|interactable|custom_interactable|not_focusable|active|selected|disabled|enabled|open|checked|on|off|is-.+)$/;

// Some themes force every overflow child to display:inline-flex!important,
// including ST's mutually exclusive and extension-dependent placeholders.
function nativeAvailable(name, row) {
    const body = row.ownerDocument.body;
    switch (name) {
        // TT 2.5.1 resolves the active chat again after asynchronous storage
        // and naming. A numeric floor alone cannot bind these writes to a chat.
        case 'mes_create_bookmark':
        case 'mes_create_branch': return false;
        case 'mes_translate': return body.classList.contains('translate');
        case 'sd_message_gen': return body.classList.contains('sd');
        case 'mes_narrate': return body.classList.contains('tts') && row.getAttribute('is_system') !== 'true';
        case 'mes_hide': return row.getAttribute('is_system') !== 'true';
        case 'mes_unhide': return row.getAttribute('is_system') === 'true';
        case 'mes_media_gallery': return row.dataset.mediaDisplay === 'gallery';
        case 'mes_media_list': return row.dataset.mediaDisplay === 'list';
        case 'mes_bookmark': return Boolean(row.getAttribute('bookmark_link'));
        case 'swipe_left':
        case 'swipe_right': {
            const view = row.ownerDocument.defaultView;
            const host = view.SillyTavern || view.Luker;
            const chat = host?.getContext?.()?.chat;
            return row.classList.contains('last_mes') && Number(row.getAttribute('mesid')) === chat?.length - 1
                && !body.classList.contains('hideAllSwipeButtons')
                && (row.classList.contains('swipes_visible') || (name === 'swipe_right' && row.classList.contains('last_swipe')));
        }
        default: return true;
    }
}

function actionName(source) {
    const name = source.getAttribute('aria-label') || source.title || source.dataset.tooltip
        || source.querySelector('svg title')?.textContent || source.value || source.textContent;
    return name?.trim().split('\n')[0].trim().slice(0, 150) || '';
}

function describe(source, row, keys, activeEditor, editor) {
    if (source.matches(excluded) || typeof source.click !== 'function') return null;
    const classes = [...source.classList];
    const [, extensionKey, extensionLabel, extensionIcon] = extensions.find(([name]) => source.classList.contains(name)) || [];
    const nativeClass = classes.find(name => native.has(name));
    let key = extensionKey || (nativeClass && 'st:' + nativeClass);
    if (key && keys && !keys.has(key)) return null;
    if (extensionKey === 'rewrite' && source.dataset.index !== row.getAttribute('mesid')) return null;
    if (extensionKey === 'coordinate' && (!source.matches('button[data-sp-anchor-entry="inline"],button[data-sp-anchor-entry="menu"]')
        || source.classList.contains('sp-anchor-busy'))) return null;
    let label = extensionLabel || actionName(source);
    if (!label) return null;
    const editOnly = source.closest('.mes_edit_buttons,.bai-bai-toolkit-message-edit-bottom-actions');
    const value = source.getAttribute('aria-pressed');
    if (extensionKey === 'coordinate' && value === 'true') label = '构画 · 取消收藏此楼';
    if (!key) {
        const signature = classes.filter(name => !genericClass.test(name)).sort().join(' ');
        const action = source.dataset.action || source.dataset.command;
        const owner = source.closest('[script_id],[data-extension-id]');
        const namespace = row.contains(owner) ? owner.getAttribute('script_id') || owner.dataset.extensionId : '';
        // A translated label alone does not identify the same plugin across
        // user/assistant rows, where unrelated controls may never coexist.
        if (!signature && !namespace && !action) return null;
        key = 'ext:' + JSON.stringify([editOnly ? 'edit' : 'message', namespace, signature,
            action || source.dataset.i18n || label]);
        if (keys && !keys.has(key)) return null;
    }
    if (nativeClass && !nativeAvailable(nativeClass, row)) return null;
    if (editOnly && !editor) return null;
    if ((extensionKey === 'pen' || nativeClass?.startsWith('mes_edit_')) && !editOnly) return null;
    let requiredEditor = editOnly ? editor : undefined;
    if (nativeClass === 'mes_reasoning_delete') {
        const details = source.closest('.mes_reasoning_actions')?.closest('details.mes_reasoning_details[open]');
        requiredEditor = details?.querySelector(':scope > textarea.reasoning_edit_textarea');
        if (!requiredEditor || editor) return null;
    }
    // ST saves the previous editor before opening another message.
    if (nativeClass === 'mes_edit') {
        if (activeEditor) return null;
        if (source.ownerDocument.defaultView.getComputedStyle(source, '::after').content === '"批注"') label = '批注（编辑消息）';
    }
    const iconSource = classes.some(name => name.startsWith('fa-')) ? source : source.querySelector('i,span[class*="fa-"]');
    const icon = extensionIcon ? 'fa-solid ' + extensionIcon : [...(iconSource?.classList || [])]
        .filter(name => /^(?:fa[srldb]?|fa-[a-z0-9-]+)$/.test(name)).join(' ');
    // Normal bookmark navigation captures owner and filename before awaiting.
    // Leave the native flag in place for its separate Shift/replace gesture.
    if (nativeClass === 'mes_bookmark') label = '打开检查点';
    return { key, label, icon, source, sources: nativeClass === 'mes_bookmark' ? [] : [source], editor: requiredEditor,
        pressed: value === 'true' || value === 'false' ? value === 'true' : undefined };
}

function collectSources(row, editor, trackImageMenu) {
    const sources = [];
    let firstExtra;
    function visitControls(container) {
        if (trackImageMenu && !firstExtra && container.classList.contains('extraMesButtons')) firstExtra = container;
        for (const node of container.children) {
            if (node.matches(excluded)) continue;
            if (node.matches(toolbar)) visitControls(node);
            else if (node.matches(controls)) {
                // A plugin can wrap several independent actions in an ST-styled
                // div. Only offer the individual controls.
                if (node.querySelector(controls)) visitControls(node);
                else sources.push(node);
            } else if (node.children.length && !node.matches('svg,details,form,input,select,textarea,a')) {
                visitControls(node);
            }
        }
    }
    function visitStructure(container) {
        for (const node of container.children) {
            if (node.matches(toolbar) || (editor && node.matches('.mes_edit_buttons'))) visitControls(node);
            else if (node.matches('.mes_block,.ch_name,.mes_reasoning_details,.mes_reasoning_summary,.swipeRightBlock,.rbt-mes-actions,.rbt-mes-swipes')) visitStructure(node);
            else if (node.matches('.swipe_left,.swipe_right,.blai-diff-btn-bottom,.th-content-counter-btn')) sources.push(node);
        }
    }
    visitStructure(row);
    // BaiBai mounts its secondary editor toolbar immediately after the actual
    // textarea inside .mes_text. Never search formatted message content for it.
    const bottom = editor?.nextElementSibling;
    if (bottom?.matches('.bai-bai-toolkit-message-edit-bottom-actions')) visitControls(bottom);
    return { sources, firstExtra };
}

function selectImageAction(candidates, firstExtra, confirmedImageNode, resolve) {
    if (candidates.length === 1) return resolve(candidates[0]);
    if (candidates.some(({ source }) => source.dataset.running === '1')) return null;

    let selected = candidates.find(({ source }) => source === confirmedImageNode);
    if (!selected) {
        // BaiBai 0.3.9 appends its own button directly to the first overflow menu.
        // A DOM clone can have identical attributes without the original click listener.
        const canonical = candidates.filter(({ source }) => source.matches('div.mes_button.fa-solid.fa-palette[role="button"]')
            && source.title === '生成生图 tag（可选段落；不选则整楼由 AI 自选）');
        if (canonical.length === 1 && canonical[0].source.parentElement === firstExtra) selected = canonical[0];
    }
    if (selected) return resolve(selected);
    if (candidates.filter(entry => resolve(entry)?.source).length < 2) return null;
    return { key: 'image', label: '柏宝绘', source: null, sources: [],
        unavailableHint: '同楼有多个入口，请在楼层上点一次能打开选段的调色盘' };
}

export function discoverFloorActions(row, keys = null, confirmedImageNode = null, restoreCopiedImage = null) {
    if (!row?.matches('.mes[mesid]') || !/^\d+$/.test(row.getAttribute('mesid'))) return [];
    const styles = new Map();
    const view = row.ownerDocument.defaultView;
    const generating = row.classList.contains('last_mes') && row.ownerDocument.body.matches('[data-generating="true"],[data-swiping="true"]');
    function style(node) {
        if (!styles.has(node)) styles.set(node, view.getComputedStyle(node));
        return styles.get(node);
    }
    function available(source) {
        if (source.matches(':disabled,[aria-disabled="true"],.disabled') || style(source).pointerEvents === 'none') return false;
        for (let node = source; node; node = node.parentElement) {
            if (node.matches('[aria-disabled="true"],fieldset:disabled,.disabled')) return false;
            // ST normally collapses the overflow menu while all its individual
            // actions stay available. Tool-call rows explicitly hide the whole group.
            const overflow = node.classList.contains('extraMesButtons');
            if (node.matches('.mes_buttons,.mes_reasoning_actions')) {
                if (row.matches('.smallSysMes[data-message-role="tool"]') && !source.classList.contains('mes_edit')) return false;
            }
            if (node.hidden || node.inert || style(node).visibility === 'hidden' || style(node).visibility === 'collapse'
                || (!overflow && (node.style.display === 'none' || style(node).display === 'none' || node.getAttribute('aria-hidden') === 'true'))) return false;
            if (node === row) return true;
        }
        return false;
    }
    function resolve(entry) {
        // TT locks the last toolbar. Keep verified originals collected even if a theme still shows it.
        // The dock hides "sources" but will only dispatch a click to "source".
        const { key, source } = entry;
        if (generating && source.closest('.mes_buttons,.mes_reasoning_actions')) {
            return STREAM_COLLECTED_KEYS.includes(key) ? { ...entry, source: null, unavailableHint: '本楼回复生成或切换中' } : null;
        }
        if (key === 'image' && source.dataset.running === '1') {
            return { ...entry, source: null, unavailableHint: '本楼不可用' };
        }
        return available(source) ? entry : null;
    }
    const activeEditor = row.ownerDocument.getElementById('curEditTextarea');
    const editor = activeEditor?.matches('textarea.edit_textarea') && activeEditor.parentElement?.matches('.mes_block > .mes_text')
        && activeEditor.closest('.mes') === row ? activeEditor : null;
    const entries = new Map();
    const imageCandidates = [];
    const { sources, firstExtra } = collectSources(row, editor, !keys || keys.has('image'));
    for (const source of sources) {
        if (restoreCopiedImage && source.classList.contains('bbi-tag-action')) restoreCopiedImage(source);
        const entry = describe(source, row, keys, activeEditor, editor);
        if (entry?.key === 'image') {
            if (!imageCandidates.length) entries.set('image', null);
            imageCandidates.push(entry);
            continue;
        }
        const resolved = entry && resolve(entry);
        if (!resolved) continue;
        if (!entries.has(entry.key)) entries.set(entry.key, resolved);
        else {
            const existing = entries.get(entry.key);
            // Only merge explicitly supported pairs supplied by the same plugin.
            const isPair = (top, bottom) =>
                (source.matches(top) && existing.source.matches(bottom)) || (source.matches(bottom) && existing.source.matches(top));
            if (existing?.sources.length === 1
                && ((entry.key === 'rewrite' && isPair('.blai-diff-btn-top', '.blai-diff-btn-bottom'))
                    || (entry.key === 'pen' && isPair('[data-bby-placement="top"]', '[data-bby-placement="bottom"]'))
                    || (entry.key === 'coordinate' && existing.pressed === entry.pressed && isPair('[data-sp-anchor-entry="inline"]', '[data-sp-anchor-entry="menu"]')))) {
                existing.sources.push(source);
            } else entries.set(entry.key, null);
        }
    }
    if (imageCandidates.length) entries.set('image', selectImageAction(imageCandidates, firstExtra, confirmedImageNode, resolve));
    return [...entries.values()].filter(Boolean);
}

export function findFloorAction(row, key, confirmedImageNode = null) {
    const entry = discoverFloorActions(row, new Set([key]), confirmedImageNode)[0];
    return entry?.source ? entry : null;
}
