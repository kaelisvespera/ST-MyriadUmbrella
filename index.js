import { installSendReroll } from './src/send-reroll.js';
import { readConfig } from './src/config.js';
import { installDock } from './src/dock.js';
import { installFloatingPositions } from './src/floating-positions.js';
import { installEditor } from './src/editor.js';
import { getHost, installSlashCommands, notify } from './src/host.js';
import { migrateQuickReplies, registerCommands } from './src/reroll.js';
import { installHome } from './src/home.js';
import { applyToast } from './src/toast.js';
import { installTheme } from './src/theme.js';
import { installPresetToggles } from './src/preset-toggles.js';
import { installPresetGroups } from './src/preset-groups.js';
import { installCharacterFolders } from './src/character-folders.js';
import { installTauriBack } from './src/tauri-back.js';
import { installDetailsCollapse } from './src/details-collapse.js';
import { installReplyLocation, registerChatNavigationCommands } from './src/chat-navigation.js';
import { installDropdownBeautify } from './src/dropdown-beautify.js';
import { installRecentChatGroups } from './src/recent-chat-groups.js';
import { installWordCount } from './src/word-count.js';
import { installTimeFormat } from './src/time-format.js';
import { installLorebookEmbed } from './src/lorebook-embed.js';
import { installSelectionHelper } from './src/selection-helper.js';
import { installClassCopier } from './src/class-copier.js';
import { installGlobalSearch } from './src/global-search.js';

export { registerDetailsCollapse } from './src/details-collapse.js';

let sendReroll = null;
let dock = null;
let floatingPositions = null;
let editor = null;
let initialized = false;
let cleanupTheme = null;
let home = null;
let cleanupPresetToggles = null;
let presetGroups = null;
let cleanupCharacterFolders = null;
let cleanupTauriBack = null;
let cleanupDetailsCollapse = null;
let cleanupReplyLocation = null;
const commandCleanups = [];

const optionalTools = {
    dropdownBeautify: config => installDropdownBeautify(config.dropdownTheme),
    recentChatGroups: installRecentChatGroups,
    wordCount: installWordCount,
    timeFormat: config => installTimeFormat(config, document.getElementById('chat'), getHost),
    lorebookEmbed: installLorebookEmbed,
    selectionHelper: installSelectionHelper,
    classCopier: installClassCopier,
    globalSearch: installGlobalSearch,
};
const activeTools = new Map();

function apply() {
    const config = readConfig();
    for (const [name, install] of Object.entries(optionalTools)) {
        if (config[name] && !activeTools.has(name)) activeTools.set(name, install(config));
        if (!config[name] && activeTools.has(name)) {
            activeTools.get(name)?.();
            activeTools.delete(name);
        }
    }
    activeTools.get('timeFormat')?.update?.(config);
    activeTools.get('dropdownBeautify')?.setTheme?.(config.dropdownTheme);
    if (floatingPositions && !config.floatingPositions) { floatingPositions.destroy(); floatingPositions = null; }
    if (config.floatingPositions && !floatingPositions) floatingPositions = installFloatingPositions();
    if (dock && !config.dock) { dock.destroy(); dock = null; }
    if (config.dock && !dock) dock = installDock({ onDrop: element => floatingPositions?.rememberDrop(element) });
    if (config.locateReply && !cleanupReplyLocation) cleanupReplyLocation = installReplyLocation();
    if (!config.locateReply && cleanupReplyLocation) { cleanupReplyLocation(); cleanupReplyLocation = null; }
    if ((config.editor || config.floorEditor) && !editor) editor = installEditor(readConfig);
    if (!config.editor && !config.floorEditor && editor) { editor(); editor = null; }
    if (config.detailsCollapse && !cleanupDetailsCollapse) cleanupDetailsCollapse = installDetailsCollapse();
    if (!config.detailsCollapse && cleanupDetailsCollapse) { cleanupDetailsCollapse(); cleanupDetailsCollapse = null; }
    if (config.sendReroll && !sendReroll) sendReroll = installSendReroll();
    if (!config.sendReroll && sendReroll) { sendReroll.destroy(); sendReroll = null; }
    applyToast(config.toast);
    if (config.presetToggles && !cleanupPresetToggles) cleanupPresetToggles = installPresetToggles();
    if (!config.presetToggles && cleanupPresetToggles) { cleanupPresetToggles(); cleanupPresetToggles = null; }
    if (config.presetGrouping && !presetGroups) presetGroups = installPresetGroups();
    if (config.presetGrouping) presetGroups.update(config);
    if (!config.presetGrouping && presetGroups) { presetGroups.destroy(); presetGroups = null; }
    if (config.foldersEnabled && !cleanupCharacterFolders) cleanupCharacterFolders = installCharacterFolders();
    if (!config.foldersEnabled && cleanupCharacterFolders) { cleanupCharacterFolders(); cleanupCharacterFolders = null; }
}

function init() {
    if (initialized) return;
    initialized = true;
    cleanupTheme = installTheme(() => home?.refreshTheme());
    home = installHome({
        apply,
        mountWordCount: target => activeTools.get('wordCount')?.mountSettings?.(target),
        openSelectionSettings: () => activeTools.get('selectionHelper')?.openSettings(),
        openGlobalSearch: () => activeTools.get('globalSearch')?.open(),
        manageDock: () => dock ? dock.manage() : notify('先勾选“悬浮球收纳”，再管理收纳。'),
        addDock: () => dock ? dock.pick() : notify('先勾选“悬浮球收纳”，再点选添加。'),
        revealDock: () => dock ? dock.reveal() : notify('先勾选“悬浮球收纳”，再显示收纳球。'),
    });
    cleanupTauriBack = installTauriBack(() => activeTools.get('classCopier')?.handleBack()
        || activeTools.get('globalSearch')?.handleBack() || activeTools.get('selectionHelper')?.handleBack()
        || home?.handleBack() || dock?.handleBack?.(), window,
        dialog => dialog.closest('#qjs-global-search-panel') && activeTools.get('globalSearch')?.handleBack());
    commandCleanups.push(registerCommands(), registerChatNavigationCommands(), installSlashCommands(getHost(), [{
        name: 'timeformat', aliases: ['tf'], helpString: '打开千机伞的聊天时间格式设置',
        callback: () => { home?.openTimeFormat(); return ''; },
    }]));
    void migrateQuickReplies().catch(error => { console.error('[千机伞] QR 集合更名失败', error); notify(error.message, 'warning'); });
    apply();
}

export function disable() {
    for (const cleanup of commandCleanups.splice(0)) cleanup();
    for (const stop of activeTools.values()) stop?.();
    activeTools.clear();
    const ctx = getHost();
    ctx.eventSource.removeListener(ctx.eventTypes.APP_READY, init);
    cleanupTauriBack?.(); cleanupTauriBack = null;
    cleanupCharacterFolders?.(); cleanupCharacterFolders = null;
    cleanupPresetToggles?.(); cleanupPresetToggles = null;
    presetGroups?.destroy(); presetGroups = null;
    cleanupDetailsCollapse?.(); cleanupDetailsCollapse = null;
    cleanupReplyLocation?.(); cleanupReplyLocation = null;
    sendReroll?.destroy(); sendReroll = null;
    home?.destroy(); home = null;
    floatingPositions?.destroy(); floatingPositions = null;
    dock?.destroy(); dock = null;
    editor?.(); editor = null;
    applyToast('off');
    cleanupTheme?.(); cleanupTheme = null;
}

// Both hosts expose APP_READY via getContext.
getHost().eventSource.on(getHost().eventTypes.APP_READY, init);
