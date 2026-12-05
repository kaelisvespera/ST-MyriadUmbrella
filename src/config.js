import { getHost } from './host.js';
import { MAX_DOCK_COLUMNS, MAX_DOCK_ROWS } from './dock-geometry.js';

// Retain the existing key so renaming the extension keeps users' settings.
export const KEY = 'st_tavern_tools';
const defaults = { dock: false, floatingPositions: false, sendReroll: false, locateReply: false, editor: false, floorEditor: false, dropdownBeautify: false, recentChatGroups: false, wordCount: false, timeFormat: false, lorebookEmbed: false, detailsCollapse: false, toast: 'off', dockItems: [], presetToggles: false, presetGrouping: false, presetGroupingEditButtonInMenu: false, presetMobileWholeRowDrag: true, presetVueDragLocked: false, foldersEnabled: false, charLayout: 'grid' };

function removeLegacyEye(config) {
    if (Object.hasOwn(config.selectionHelperOptions ?? {}, 'persistentEye')) {
        config.selectionHelperOptions = { ...config.selectionHelperOptions };
        delete config.selectionHelperOptions.persistentEye;
    }
    return config;
}

export function readConfig() {
    const config = { ...defaults, floorActions: [], selectionHelper: false, classCopier: false, globalSearch: false,
        ...getHost().extensionSettings[KEY] };
    config.toast = config.toast === 'off' ? 'off' : 'bar';
    config.charLayout = ['grid', 'stack', 'columns'].includes(config.charLayout) ? config.charLayout : 'grid';
    config.dockColumns = Number.isInteger(config.dockColumns) ? Math.max(1, Math.min(MAX_DOCK_COLUMNS, config.dockColumns)) : 1;
    config.dockRows = Number.isInteger(config.dockRows) ? Math.max(0, Math.min(MAX_DOCK_ROWS, config.dockRows)) : 0;
    delete config.charImage;
    return removeLegacyEye(config);
}

export function writeConfig(patch) {
    const ctx = getHost();
    const next = removeLegacyEye({ ...readConfig(), ...patch });
    ctx.extensionSettings[KEY] = next;
    ctx.saveSettingsDebounced();
    return next;
}
