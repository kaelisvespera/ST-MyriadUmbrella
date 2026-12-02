import { getHost } from './host.js';

// Retain the existing key so renaming the extension keeps users' settings.
export const KEY = 'st_tavern_tools';
const defaults = { dock: false, floatingPositions: false, sendReroll: false, locateReply: false, editor: false, floorEditor: false, dropdownBeautify: false, recentChatGroups: false, wordCount: false, timeFormat: false, lorebookEmbed: false, detailsCollapse: false, toast: 'off', dockItems: [], presetToggles: false, presetGrouping: false, presetGroupingEditButtonInMenu: false, presetMobileWholeRowDrag: true, presetVueDragLocked: false, foldersEnabled: false, charLayout: 'grid' };

export function readConfig() {
    const config = { ...defaults, floorActions: [], ...getHost().extensionSettings[KEY] };
    config.toast = config.toast === 'off' ? 'off' : 'bar';
    config.charLayout = ['grid', 'stack', 'columns'].includes(config.charLayout) ? config.charLayout : 'grid';
    delete config.charImage;
    return config;
}

export function writeConfig(patch) {
    const ctx = getHost();
    const next = { ...readConfig(), ...patch };
    ctx.extensionSettings[KEY] = next;
    ctx.saveSettingsDebounced();
    return next;
}
