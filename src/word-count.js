import { getHost } from './host.js';

// 字数统计 v3，原作：黎吧啦；经授权适配千机伞和 TT。
export function installWordCount() {
"use strict";

// --- 全局常量与沙箱穿透 ---
const LOG_PREFIX = '[字数统计]';
const PANEL_ID = 'word-count-settings-panel';
const STORAGE_KEY = 'st_word_count_settings_v7';
const DB_NAME = 'WordCountDB';
const DB_STORE = 'settings';
const DB_VERSION = 1;

// 配置常量（替代魔法数字）
const CONFIG = {
    MAX_INIT_RETRIES: 20,           // 初始化最大重试次数
    RETRY_INTERVAL: 500,            // 重试间隔 (ms)
    PANEL_CHECK_INTERVAL: 2000,     // 面板检查间隔 (ms)
    SCAN_DELAY: 1000,               // 扫描延迟 (ms)
    TEXT_PREVIEW_LENGTH: 150,       // 文本预览长度
    TEXT_PREVIEW_LONG: 300          // 长文本预览长度
};

const parentDoc = document;
const parentWindow = window;
// 使用父窗口的 jQuery 来操作父窗口的 DOM
const $parent = (selector) => parentWindow.$(selector);
// 保留一个用于当前 iframe 的 jQuery 引用
const $local = window.jQuery ?? window.$;
if (!$local) return () => {};
let disposed = false;
const htmlText = value => String(value ?? '').replace(/[&<>"\x27]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "\x27": '&#39;' })[char]);

// 统一的通知函数
function showNotice(type, message, title = '') {
    if (parentWindow.toastr) {
        parentWindow.toastr[type](message, title);
    } else if (type === 'error' || type === 'warning') {
        parentWindow.alert && parentWindow.alert(message);
    }
}

// --- IndexedDB 存储辅助函数 ---
let dbInstance = null;
let cachedSettings = null; // 内存缓存，避免频繁读取

function openDB() {
    return new Promise((resolve, reject) => {
        if (dbInstance) {
            resolve(dbInstance);
            return;
        }
        const request = parentWindow.indexedDB.open(DB_NAME, DB_VERSION);
        request.onerror = () => {
            console.error('[字数统计] IndexedDB 打开失败:', request.error);
            reject(request.error);
        };
        request.onsuccess = () => {
            dbInstance = request.result;
            resolve(dbInstance);
        };
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(DB_STORE)) {
                db.createObjectStore(DB_STORE, { keyPath: 'key' });
            }
        };
    });
}

function saveToIndexedDB(key, value) {
    return openDB().then(db => {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([DB_STORE], 'readwrite');
            const store = transaction.objectStore(DB_STORE);
            const request = store.put({ key, value });
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    });
}

function loadFromIndexedDB(key) {
    return openDB().then(db => {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([DB_STORE], 'readonly');
            const store = transaction.objectStore(DB_STORE);
            const request = store.get(key);
            request.onsuccess = () => {
                resolve(request.result ? request.result.value : null);
            };
            request.onerror = () => reject(request.error);
        });
    });
}

// --- 移动端检测 ---
function isMobile() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
        (parentWindow.SillyTavern && typeof parentWindow.SillyTavern.isMobile === 'function' && parentWindow.SillyTavern.isMobile()) ||
        window.innerWidth <= 768;
}

// --- 配置管理 ---
const PRESET_EXCLUDES = {
    html_comments: { name: 'HTML注释', pattern: '<!--[\\s\\S]*?-->', description: '排除 <!-- 注释内容 --> 格式的HTML注释' }
};

function getDefaultRules() {
    return [
        { id: 'rule_1', name: '正文', mode: 'include', tags: ['content'], scope: 'all', scopeTag: '', enabled: true },
        { id: 'rule_2', name: '思考', mode: 'include', tags: ['think'], scope: 'all', scopeTag: '', enabled: true },
    ];
}

function getDefaultGlobalSettings() {
    return { presetExcludes: [], customExcludeRegexList: [], debugMode: false, includePunctuation: false };
}

function validateRegex(pattern) {
    if (!pattern || !pattern.trim()) return { valid: false, error: '正则表达式为空' };
    try { new RegExp(pattern.trim(), 'gi'); return { valid: true, error: null }; }
    catch (e) { return { valid: false, error: e.message }; }
}

// 规范化单条规则
function normalizeRule(r) {
    return {
        ...r,
        scope: r.scope || 'all',
        scopeTag: r.scopeTag || '',
        enabled: r.enabled !== false
    };
}

// 规范化全局设置
function normalizeGlobalSettings(gs) {
    const result = { ...getDefaultGlobalSettings(), ...gs };
    if (Array.isArray(result.customExcludeRegexList)) {
        result.customExcludeRegexList = result.customExcludeRegexList.map(item =>
            typeof item === 'string' ? { pattern: item, enabled: true } : item
        );
    }
    return result;
}

// 同步获取设置（使用缓存）
function getFreshSettings() {
    // 优先使用内存缓存
    if (cachedSettings) {
        return cachedSettings;
    }

    let rules = getDefaultRules();
    let globalSettings = getDefaultGlobalSettings();

    // 尝试从 localStorage 读取（兼容旧数据）
    try {
        const saved = parentWindow.localStorage.getItem(STORAGE_KEY);
        if (saved) {
            console.log('[字数统计] 从 localStorage 读取设置');
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed.rules) && parsed.rules.length > 0) {
                rules = parsed.rules.map(normalizeRule);
            }
            if (parsed.globalSettings) {
                globalSettings = normalizeGlobalSettings(parsed.globalSettings);
            }
            cachedSettings = { rules, globalSettings };
        }
    } catch (e) {
        console.error('[字数统计] 读取 localStorage 出错', e);
    }

    return { rules, globalSettings };
}

// 异步加载设置（从 IndexedDB）
async function loadSettingsAsync() {
    let rules = getDefaultRules();
    let globalSettings = getDefaultGlobalSettings();

    try {
        // 先尝试从 IndexedDB 读取
        const saved = await loadFromIndexedDB(STORAGE_KEY);
        if (saved) {
            console.log('[字数统计] 从 IndexedDB 读取设置');
            if (Array.isArray(saved.rules) && saved.rules.length > 0) {
                rules = saved.rules.map(normalizeRule);
            }
            if (saved.globalSettings) {
                globalSettings = normalizeGlobalSettings(saved.globalSettings);
            }
            cachedSettings = { rules, globalSettings };
            return cachedSettings;
        }

        // 如果 IndexedDB 没有数据，尝试从 localStorage 迁移
        const legacyData = parentWindow.localStorage.getItem(STORAGE_KEY);
        if (legacyData) {
            console.log('[字数统计] 从 localStorage 迁移数据到 IndexedDB');
            const parsed = JSON.parse(legacyData);
            await saveToIndexedDB(STORAGE_KEY, parsed);
            // 迁移成功后删除 localStorage 的数据
            try {
                // Keep the legacy script’s stored preferences.
            } catch (e) { }
            return loadSettingsAsync(); // 重新从 IndexedDB 读取
        }
    } catch (e) {
        console.error('[字数统计] 加载设置出错:', e);
    }

    cachedSettings = { rules, globalSettings };
    return cachedSettings;
}

// 保存设置（使用 IndexedDB）
async function saveSettings(rules, globalSettings) {
    try {
        console.log('[字数统计] 保存设置到 IndexedDB');
        const data = { rules, globalSettings };
        await saveToIndexedDB(STORAGE_KEY, data);
        cachedSettings = data;
        console.log('[字数统计] IndexedDB 保存成功');
        showNotice('success', '设置已保存!');
    } catch (e) {
        console.error('[字数统计] 保存设置错误:', e);
        // 如果 IndexedDB 失败，fallback 到 localStorage
        try {
            console.log('[字数统计] IndexedDB 失败，尝试 localStorage');
            const dataStr = JSON.stringify({ rules, globalSettings });
            // Keep the legacy script’s stored preferences.
            parentWindow.localStorage.setItem(STORAGE_KEY, dataStr);
            cachedSettings = { rules, globalSettings };
            showNotice('success', '设置已保存!');
        } catch (e2) {
            console.error('[字数统计] localStorage 也失败:', e2);
            showNotice('error', '保存失败: ' + e.message);
        }
    }
}

function generateId() { return 'rule_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5); }

// --- 智能字数统计 (带调试信息) ---
function countWordsDetailed(text, includePunctuation = false) {
    if (!text) return { total: 0, chinese: 0, japanese: 0, korean: 0, english: 0, numbers: 0, punctuation: 0 };
    let cleanText = text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    if (!cleanText) return { total: 0, chinese: 0, japanese: 0, korean: 0, english: 0, numbers: 0, punctuation: 0 };

    const chineseChars = cleanText.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || [];
    const japaneseChars = cleanText.match(/[\u3040-\u309f\u30a0-\u30ff]/g) || [];
    const koreanChars = cleanText.match(/[\uac00-\ud7af]/g) || [];
    const nonCJKText = cleanText.replace(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/g, ' ');
    const englishWords = nonCJKText.match(/[a-zA-Z]+/g) || [];
    const numbers = nonCJKText.match(/\d+/g) || [];
    const punctuation = cleanText.match(/[\u3000-\u303f\uff00-\uffef!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g) || [];

    let total = chineseChars.length + japaneseChars.length + koreanChars.length + englishWords.length + numbers.length;
    if (includePunctuation) total += punctuation.length;

    return {
        total,
        chinese: chineseChars.length,
        japanese: japaneseChars.length,
        korean: koreanChars.length,
        english: englishWords.length,
        numbers: numbers.length,
        punctuation: punctuation.length,
        cleanText: cleanText
    };
}

function countWords(text, includePunctuation = false) { return countWordsDetailed(text, includePunctuation).total; }

function applyExclusions(text, globalSettings) {
    let result = text;
    if (globalSettings.presetExcludes && globalSettings.presetExcludes.length > 0) {
        for (const presetKey of globalSettings.presetExcludes) {
            if (PRESET_EXCLUDES[presetKey]) {
                result = result.replace(new RegExp(PRESET_EXCLUDES[presetKey].pattern, 'gi'), '');
            }
        }
    }
    if (globalSettings.customExcludeRegexList && globalSettings.customExcludeRegexList.length > 0) {
        for (const regexItem of globalSettings.customExcludeRegexList) {
            if (regexItem && regexItem.pattern && regexItem.pattern.trim() && regexItem.enabled) {
                try { result = result.replace(new RegExp(regexItem.pattern.trim(), 'gi'), ''); } catch (e) { }
            }
        }
    }
    return result;
}

function applyScopeFilter(content, scope, scopeTag, debugMode = false) {
    if (debugMode) {
        console.log(`[字数统计] applyScopeFilter调用: scope="${scope}", scopeTag="${scopeTag}", 内容长度=${content.length}`);
    }
    if (scope === 'all' || !scopeTag) {
        return content;
    }

    const closeTagRegex = new RegExp(`<\\/${scopeTag}>`, 'gi');

    if (scope === 'before_tag') {
        const match = closeTagRegex.exec(content);
        if (match) {
            const endPos = match.index + match[0].length;
            return content.substring(0, endPos);
        }
    } else if (scope === 'after_tag') {
        let lastPos = -1, match;
        while ((match = closeTagRegex.exec(content)) !== null) {
            lastPos = match.index + match[0].length;
        }
        if (lastPos > -1) {
            return content.substring(lastPos);
        }
    }
    return content;
}

// --- 面板 UI ---
function renderRuleItem(rule, collapsed = false) {
    const isInclude = rule.mode === 'include';
    const tagsStr = (rule.tags || []).join(', ');
    const isEnabled = rule.enabled !== false;
    const mobile = isMobile();

    return `
    <div class="wc-rule-item ${collapsed ? 'wc-rule-collapsed' : ''}" data-rule-id="${htmlText(rule.id)}" draggable="${!mobile}" style="background: rgba(128,128,128,0.08); border-radius: 6px; padding: 10px 12px; margin-bottom: 8px; opacity: ${isEnabled ? '1' : '0.5'}; cursor: default; transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;">
        <div class="wc-rule-header" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: ${collapsed ? '0' : '8px'};">
            <div style="display: flex; align-items: center; gap: 8px; flex: 1;">
                <div class="wc-drag-handle" style="cursor: ${mobile ? 'pointer' : 'grab'}; padding: 4px 6px; opacity: 0.4; transition: opacity 0.2s; touch-action: none;" title="${mobile ? '长按拖拽排序' : '拖拽排序'}"><i class="fa-solid fa-grip-vertical"></i></div>
                <input type="checkbox" class="wc-rule-enabled" ${isEnabled ? 'checked' : ''} title="启用/禁用此规则" style="cursor: pointer; width: 16px; height: 16px;" />
                <div class="wc-rule-mode-display" style="display: flex; align-items: center; gap: 6px; font-size: 0.9em; opacity: 0.7;"><i class="fa-solid ${isInclude ? 'fa-plus' : 'fa-minus'}"></i><span>${isInclude ? '正选' : '反选'}</span></div>
                <span class="wc-rule-name-display" style="font-size: 0.85em; opacity: 0.8; margin-left: 4px;">${htmlText(rule.name || '未命名')}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 4px;">
                <button class="wc-toggle-rule" style="background: none; border: none; color: #999; cursor: pointer; padding: 2px 6px;" title="${collapsed ? '展开' : '折叠'}"><i class="fa-solid ${collapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i></button>
                <button class="wc-delete-rule" style="background: none; border: none; color: #999; cursor: pointer; padding: 2px 6px;" title="删除"><i class="fa-solid fa-xmark"></i></button>
            </div>
        </div>
        <div class="wc-rule-body" style="display: ${collapsed ? 'none' : 'flex'}; flex-direction: column; gap: 6px;">
            <div style="display: flex; align-items: center; gap: 8px;"><label style="width: 60px; font-size: 0.85em; opacity: 0.8;">名称</label><input class="wc-rule-name text_pole" type="text" value="${htmlText(rule.name || '')}" placeholder="如: 正文" style="flex: 1; padding: 4px 8px;" /></div>
            <div style="display: flex; align-items: center; gap: 8px;"><label style="width: 60px; font-size: 0.85em; opacity: 0.8;">模式</label><select class="wc-rule-mode text_pole" style="flex: 1; padding: 4px 8px;"><option value="include" ${isInclude ? 'selected' : ''}>正选 (统计标签内)</option><option value="exclude" ${!isInclude ? 'selected' : ''}>反选 (排除后统计)</option></select></div>
            <div style="display: flex; align-items: center; gap: 8px;"><label style="width: 60px; font-size: 0.85em; opacity: 0.8;">标签</label><input class="wc-rule-tags text_pole" type="text" value="${htmlText(tagsStr)}" placeholder="多个用逗号分隔" style="flex: 1; padding: 4px 8px;" /></div>
            <div style="display: flex; align-items: center; gap: 8px; padding-top: 4px; border-top: 1px dashed rgba(128,128,128,0.2);"><label style="width: 60px; font-size: 0.85em; opacity: 0.8;">范围</label><select class="wc-rule-scope text_pole" style="flex: 1; padding: 4px 8px;"><option value="all" ${rule.scope === 'all' ? 'selected' : ''}>全部内容</option><option value="before_tag" ${rule.scope === 'before_tag' ? 'selected' : ''}>某标签之前</option><option value="after_tag" ${rule.scope === 'after_tag' ? 'selected' : ''}>某标签之后</option></select></div>
            <div class="wc-scope-tag-row" style="display: ${rule.scope !== 'all' ? 'flex' : 'none'}; align-items: center; gap: 8px;"><label style="width: 60px; font-size: 0.85em; opacity: 0.8;">范围标签</label><input class="wc-rule-scope-tag text_pole" type="text" value="${htmlText(rule.scopeTag || '')}" placeholder="如: think" style="flex: 1; padding: 4px 8px;" /></div>
        </div>
    </div>`;
}

function renderRegexItem(regexItem, index) {
    const pattern = typeof regexItem === 'string' ? regexItem : (regexItem.pattern || '');
    const enabled = typeof regexItem === 'string' ? true : (regexItem.enabled !== false);
    const validation = validateRegex(pattern);
    const isInvalid = pattern && pattern.trim() && !validation.valid;
    return `
    <div class="wc-regex-item" data-index="${index}" style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px; padding: 4px; border-radius: 4px; border: 1px solid ${isInvalid ? 'rgba(220,53,69,0.6)' : 'transparent'}; background: ${isInvalid ? 'rgba(220,53,69,0.1)' : 'transparent'};">
        <input type="checkbox" class="wc-regex-enabled" ${enabled ? 'checked' : ''} title="启用/禁用" style="cursor: pointer; width: 16px; height: 16px;" />
        <input class="wc-regex-input text_pole" type="text" value="${htmlText(pattern)}" placeholder="正则表达式" style="flex: 1; padding: 4px 8px; font-family: monospace; font-size: 0.85em; opacity: ${enabled ? '1' : '0.5'};" />
        <i class="wc-regex-status fa-solid ${isInvalid ? 'fa-triangle-exclamation' : 'fa-check-circle'}" style="color: ${isInvalid ? '#dc3545' : '#28a745'}; opacity: ${pattern && pattern.trim() ? '0.8' : '0'};" title="${isInvalid ? htmlText(validation.error) : '正则有效'}"></i>
        <button class="wc-regex-delete" style="background: none; border: none; color: #999; cursor: pointer; padding: 4px 6px;" title="删除"><i class="fa-solid fa-xmark"></i></button>
    </div>`;
}

function renderPanel() {
    const settings = getFreshSettings();
    const { rules, globalSettings } = settings;
    const debugChecked = globalSettings.debugMode ? 'checked' : '';
    const punctuationChecked = globalSettings.includePunctuation ? 'checked' : '';
    const mobile = isMobile();

    // 所有规则默认折叠
    let rulesHtml = rules.map((r) => renderRuleItem(r, true)).join('');

    let presetsHtml = Object.entries(PRESET_EXCLUDES).map(([key, preset]) => {
        const checked = globalSettings.presetExcludes.includes(key) ? 'checked' : '';
        // 添加点击事件显示描述，因为移动端 title tooltip 不可靠
        return `<label class="wc-preset-label" style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.85em; cursor: pointer; padding: 4px 8px; background: rgba(128,128,128,0.1); border-radius: 4px;"><input type="checkbox" class="wc-preset-exclude" data-preset="${key}" ${checked} /><span>${preset.name}</span><i class="fa-solid fa-circle-question wc-preset-help" data-desc="${preset.description}" style="opacity: 0.4; font-size: 0.75em; cursor: help;"></i></label>`;
    }).join('');

    const regexList = globalSettings.customExcludeRegexList || [];
    let regexHtml = regexList.map((r, i) => renderRegexItem(r, i)).join('');
    const enabledCount = regexList.filter(r => typeof r === 'string' ? true : r.enabled).length;

    const mobileStyles = mobile ? `
        <style>
            #${PANEL_ID}-container .wc-rule-item {
                touch-action: pan-y;
            }
            #${PANEL_ID}-container .wc-drag-handle {
                padding: 8px 10px !important;
            }
            #${PANEL_ID}-container .wc-rule-collapsed .wc-rule-header {
                margin-bottom: 0 !important;
            }
            #${PANEL_ID}-container .wc-move-buttons {
                display: flex;
                gap: 4px;
            }
            #${PANEL_ID}-container .wc-move-btn {
                background: rgba(128,128,128,0.15);
                border: none;
                border-radius: 4px;
                padding: 6px 10px;
                cursor: pointer;
                color: inherit;
                font-size: 0.85em;
            }
            #${PANEL_ID}-container .wc-move-btn:active {
                background: rgba(128,128,128,0.3);
            }
            #${PANEL_ID}-container .wc-collapse-all-btn {
                font-size: 0.8em;
                padding: 4px 8px;
                background: rgba(128,128,128,0.1);
                border: none;
                border-radius: 4px;
                cursor: pointer;
                color: inherit;
            }
        </style>
    ` : '';

    const collapseAllBtn = mobile && rules.length > 2 ? `
        <div style="display: flex; justify-content: flex-end; margin-bottom: 8px;">
            <button class="wc-collapse-all-btn" id="wc-toggle-all-rules">
                <i class="fa-solid fa-compress-alt" style="margin-right: 4px;"></i>
                <span>折叠/展开全部</span>
            </button>
        </div>
    ` : '';

    return `
    ${mobileStyles}
    <div class="list-group-item list-group-item-dark" id="${PANEL_ID}-container" style="opacity: 1 !important; color: var(--smart-theme-body-color) !important;">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header"><b><i class="fa-solid fa-calculator" style="margin-right: 8px; opacity: 0.7;"></i>楼层字数统计 v3</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down"></div></div>
            <div class="inline-drawer-content" style="padding: 12px;">
                <div style="margin-bottom: 10px; font-size: 0.8em; opacity: 0.6;">✨ 英文按单词计数 | 中文按字符计数</div>

                <div style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; padding: 8px; background: rgba(100,149,237,0.1); border-radius: 6px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <input type="checkbox" id="wc-debug-mode" ${debugChecked} style="cursor: pointer;" />
                        <label for="wc-debug-mode" style="font-size: 0.85em; cursor: pointer;"><i class="fa-solid fa-bug" style="margin-right: 4px;"></i>调试模式</label>
                        <span style="font-size: 0.75em; opacity: 0.6;">- 显示匹配内容预览和分类明细</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <input type="checkbox" id="wc-include-punctuation" ${punctuationChecked} style="cursor: pointer;" />
                        <label for="wc-include-punctuation" style="font-size: 0.85em; cursor: pointer;"><i class="fa-solid fa-ellipsis" style="margin-right: 4px;"></i>统计标点</label>
                        <span style="font-size: 0.75em; opacity: 0.6;">- 字数包含标点符号</span>
                    </div>
                </div>

                ${collapseAllBtn}
                <div id="wc-rules-container">${rulesHtml}</div>
                <div style="display: flex; gap: 6px; margin-top: 8px; margin-bottom: 12px;"><button id="wc-add-rule-btn" class="menu_button" style="flex: 1; padding: 6px;"><i class="fa-solid fa-plus" style="margin-right: 6px; opacity: 0.7;"></i>添加规则</button></div>

                <details style="margin-top: 12px; background: rgba(128,128,128,0.05); border-radius: 6px; padding: 8px;">
                    <summary style="cursor: pointer; font-size: 0.9em; opacity: 0.8; margin-bottom: 8px;"><i class="fa-solid fa-filter" style="margin-right: 6px;"></i>全局排除设置</summary>
                    <div style="padding: 8px 0;">
                        <div style="font-size: 0.8em; opacity: 0.6; margin-bottom: 6px;">预置排除：</div>
                        <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px;">${presetsHtml}</div>
                        <div style="font-size: 0.8em; opacity: 0.6; margin-bottom: 6px; display: flex; justify-content: space-between;"><span>自定义排除正则：</span><span id="wc-regex-count" style="font-size: 0.75em; background: rgba(128,128,128,0.15); padding: 2px 6px; border-radius: 3px;">${enabledCount}/${regexList.length} 启用</span></div>
                        <div id="wc-regex-list">${regexHtml}</div>
                        <button id="wc-add-regex-btn" class="menu_button" style="width: 100%; padding: 4px; font-size: 0.85em; margin-top: 4px;"><i class="fa-solid fa-plus" style="margin-right: 4px;"></i>添加正则</button>
                    </div>
                </details>
                <div style="display: flex; gap: 6px; margin-top: 12px;"><button id="wc-save-btn" class="menu_button" style="flex: 1; padding: ${mobile ? '12px' : '8px'}; background: var(--smart-theme-accent-color); font-size: ${mobile ? '1em' : 'inherit'}; -webkit-tap-highlight-color: transparent;"><i class="fa-solid fa-check" style="margin-right: 6px;"></i>保存设置</button></div>
            </div>
        </div>
    </div>`;
}

function updateRegexCount() {
    const $panel = $parent(`#${PANEL_ID}-container`);
    const total = $panel.find('.wc-regex-item').length;
    const enabled = $panel.find('.wc-regex-enabled:checked').length;
    $panel.find('#wc-regex-count').text(`${enabled}/${total} 启用`);
}

async function showPanel() {
    let $panelContainer = $parent(`#${PANEL_ID}`);
    if ($panelContainer.length === 0) {
        const $extSettings = $parent('#extensions_settings');
        if ($extSettings.length) { $extSettings.append(`<div id='${PANEL_ID}'></div>`); $panelContainer = $parent(`#${PANEL_ID}`); }
    }
    if (!disposed && $panelContainer.length && $panelContainer.html().trim() === '') {
        // 异步加载设置后再渲染面板
        await loadSettingsAsync();
        $panelContainer.html(renderPanel());
        bindPanelEvents();
    }
}

// 从面板DOM收集当前设置
function collectSettingsFromPanel() {
    const $panel = $parent(`#${PANEL_ID}-container`);
    if (!$panel || !$panel.length) {
        return null;
    }

    const rules = [];
    $panel.find('.wc-rule-item').each(function () {
        const $item = parentWindow.$(this);
        rules.push({
            id: $item.data('rule-id'),
            name: $item.find('.wc-rule-name').val().trim(),
            mode: $item.find('.wc-rule-mode').val(),
            tags: $item.find('.wc-rule-tags').val().trim().split(',').map(t => t.trim()).filter(t => t),
            scope: $item.find('.wc-rule-scope').val(),
            scopeTag: $item.find('.wc-rule-scope-tag').val().trim(),
            enabled: $item.find('.wc-rule-enabled').is(':checked')
        });
    });

    const presetExcludes = [];
    $panel.find('.wc-preset-exclude:checked').each(function () {
        presetExcludes.push(parentWindow.$(this).data('preset'));
    });

    const customExcludeRegexList = [];
    $panel.find('.wc-regex-item').each(function () {
        const pattern = parentWindow.$(this).find('.wc-regex-input').val().trim();
        if (pattern) {
            customExcludeRegexList.push({
                pattern,
                enabled: parentWindow.$(this).find('.wc-regex-enabled').is(':checked')
            });
        }
    });

    const debugMode = $panel.find('#wc-debug-mode').is(':checked');
    const includePunctuation = $panel.find('#wc-include-punctuation').is(':checked');

    return {
        rules,
        globalSettings: { presetExcludes, customExcludeRegexList, debugMode, includePunctuation }
    };
}

// 执行保存操作的函数
function doSaveSettings() {
    try {
        console.log('[字数统计] doSaveSettings 被调用');
        const settings = collectSettingsFromPanel();
        if (!settings) {
            throw new Error('找不到面板容器');
        }
        console.log('[字数统计] 收集到规则:', settings.rules.length);
        saveSettings(settings.rules, settings.globalSettings);
    } catch (e) {
        console.error('[字数统计] doSaveSettings 错误:', e);
        parentWindow.alert && parentWindow.alert('保存过程出错: ' + e.message);
    }
}

// 使用父窗口 jQuery 绑定事件，解决跨 iframe 事件执行问题
// 关键：将 handler 封装后存储到父窗口全局，确保事件在父窗口上下文中执行
function bindNativeClick(element, handler) {
    const el = element?.jquery ? element[0] : element;
    el?.addEventListener('click', event => {
        if (disposed) return;
        event.preventDefault();
        event.stopPropagation();
        handler.call(el, event);
    });
}

function bindPanelEvents() {
    const $panel = $parent(`#${PANEL_ID}-container`);
    const mobile = isMobile();

    // 折叠/展开全部按钮
    const toggleAllBtn = $panel.find('#wc-toggle-all-rules')[0];
    if (toggleAllBtn) {
        bindNativeClick(toggleAllBtn, function () {
            const $rules = $panel.find('.wc-rule-item');
            const allCollapsed = $rules.filter('.wc-rule-collapsed').length === $rules.length;

            $rules.each(function () {
                const $rule = parentWindow.$(this);
                if (allCollapsed) {
                    $rule.removeClass('wc-rule-collapsed');
                    $rule.find('.wc-rule-body').slideDown(200);
                    $rule.find('.wc-toggle-rule i').removeClass('fa-chevron-down').addClass('fa-chevron-up');
                    $rule.find('.wc-rule-header').css('margin-bottom', '8px');
                } else {
                    $rule.addClass('wc-rule-collapsed');
                    $rule.find('.wc-rule-body').slideUp(200);
                    $rule.find('.wc-toggle-rule i').removeClass('fa-chevron-up').addClass('fa-chevron-down');
                    $rule.find('.wc-rule-header').css('margin-bottom', '0');
                }
            });
        });
    }

    // 添加规则按钮
    const addRuleBtn = $panel.find('#wc-add-rule-btn')[0];
    if (addRuleBtn) {
        bindNativeClick(addRuleBtn, function () {
            const newRule = { id: generateId(), name: '', mode: 'include', tags: [], scope: 'all', scopeTag: '', enabled: true };
            $panel.find('#wc-rules-container').append(renderRuleItem(newRule, false));
            const $newItem = $panel.find('#wc-rules-container .wc-rule-item').last();
            bindRuleItemEvents($newItem);
            if (!mobile) {
                bindDragEvents($newItem);
            } else {
                bindMobileDragEvents($newItem);
            }
            $newItem.find('.wc-rule-name').focus();
        });
    }

    $panel.find('.wc-rule-item').each(function () {
        bindRuleItemEvents(parentWindow.$(this));
        if (!mobile) {
            bindDragEvents(parentWindow.$(this));
        } else {
            bindMobileDragEvents(parentWindow.$(this));
        }
    });

    // 添加正则按钮
    const addRegexBtn = $panel.find('#wc-add-regex-btn')[0];
    if (addRegexBtn) {
        bindNativeClick(addRegexBtn, function () {
            const $list = $panel.find('#wc-regex-list');
            $list.append(renderRegexItem({ pattern: '', enabled: true }, $list.find('.wc-regex-item').length));
            bindRegexItemEvents($list.find('.wc-regex-item').last());
            $list.find('.wc-regex-item').last().find('.wc-regex-input').focus();
            updateRegexCount();
        });
    }

    $panel.find('.wc-regex-item').each(function () { bindRegexItemEvents(parentWindow.$(this)); });

    // 保存按钮 - 使用原生事件绑定
    const saveBtn = $panel.find('#wc-save-btn')[0];
    if (saveBtn) {
        console.log('[字数统计] 绑定保存按钮事件');
        bindNativeClick(saveBtn, function () {
            console.log('[字数统计] 保存按钮被点击');
            doSaveSettings();
        });
    } else {
        console.error('[字数统计] 未找到保存按钮');
    }

    // 帮助图标点击事件（移动端显示提示）
    $panel.find('.wc-preset-help').each(function () {
        const $help = parentWindow.$(this);
        $help.off('.wchelp').on('click.wchelp touchend.wchelp', function (e) {
            e.preventDefault();
            e.stopPropagation();
            const desc = $help.data('desc') || $help.attr('data-desc');
            if (desc) {
                if (parentWindow.toastr) {
                    parentWindow.toastr.info(desc, 'HTML注释说明', { timeOut: 4000 });
                } else {
                    parentWindow.alert && parentWindow.alert(desc);
                }
            }
        });
    });
}

function bindRuleItemEvents($item) {
    const mobile = isMobile();
    const item = $item[0];
    if (!item) return;

    // 折叠/展开按钮
    const toggleBtn = $item.find('.wc-toggle-rule')[0];
    if (toggleBtn) {
        bindNativeClick(toggleBtn, function () {
            const $body = $item.find('.wc-rule-body');
            const $icon = $item.find('.wc-toggle-rule i');
            const $header = $item.find('.wc-rule-header');

            if ($body.is(':visible')) {
                $body.slideUp(200);
                $icon.removeClass('fa-chevron-up').addClass('fa-chevron-down');
                $item.addClass('wc-rule-collapsed');
                $header.css('margin-bottom', '0');
            } else {
                $body.slideDown(200);
                $icon.removeClass('fa-chevron-down').addClass('fa-chevron-up');
                $item.removeClass('wc-rule-collapsed');
                $header.css('margin-bottom', '8px');
            }
        });
    }

    // 删除按钮
    const deleteBtn = $item.find('.wc-delete-rule')[0];
    if (deleteBtn) {
        bindNativeClick(deleteBtn, function () {
            $item.fadeOut(200, function () { parentWindow.$(this).remove(); });
        });
    }

    $item.find('.wc-rule-enabled').off('change').on('change', function () {
        $item.css('opacity', parentWindow.$(this).is(':checked') ? '1' : '0.5');
    });

    $item.find('.wc-rule-mode').off('change').on('change', function () {
        const isInclude = parentWindow.$(this).val() === 'include';
        $item.find('.wc-rule-mode-display').html(`<i class="fa-solid ${isInclude ? 'fa-plus' : 'fa-minus'}"></i><span>${isInclude ? '正选' : '反选'}</span>`);
    });

    $item.find('.wc-rule-scope').off('change').on('change', function () {
        $item.find('.wc-scope-tag-row').toggle(parentWindow.$(this).val() !== 'all');
    });

    $item.find('.wc-rule-name').off('input').on('input', function () {
        const name = parentWindow.$(this).val().trim() || '未命名';
        $item.find('.wc-rule-name-display').text(name);
    });

    $item.find('.wc-drag-handle').off('mouseenter mouseleave').on('mouseenter', function () {
        parentWindow.$(this).css('opacity', '1');
    }).on('mouseleave', function () {
        parentWindow.$(this).css('opacity', '0.4');
    });
}

// --- 桌面端拖拽排序功能 ---
let draggedItem = null;
let dragPlaceholder = null;

function bindDragEvents($item) {
    const itemEl = $item[0];
    if (!itemEl) return;

    itemEl.addEventListener('dragstart', function (e) {
        draggedItem = this;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/html', this.innerHTML);

        setTimeout(() => {
            parentWindow.$(this).css({
                'opacity': '0.4',
                'transform': 'scale(0.98)',
                'box-shadow': '0 4px 12px rgba(0,0,0,0.15)'
            });
        }, 0);

        dragPlaceholder = parentDoc.createElement('div');
        dragPlaceholder.className = 'wc-drag-placeholder';
        dragPlaceholder.style.cssText = 'height: 4px; background: rgba(100, 149, 237, 0.6); border-radius: 2px; margin: 4px 0; transition: opacity 0.15s;';
    });

    itemEl.addEventListener('dragend', function (e) {
        parentWindow.$(this).css({
            'opacity': parentWindow.$(this).find('.wc-rule-enabled').is(':checked') ? '1' : '0.5',
            'transform': 'scale(1)',
            'box-shadow': 'none'
        });

        if (dragPlaceholder && dragPlaceholder.parentNode) {
            dragPlaceholder.parentNode.removeChild(dragPlaceholder);
        }
        draggedItem = null;
        dragPlaceholder = null;

        $parent('.wc-rule-item').css('border-top', '').css('border-bottom', '');
    });

    itemEl.addEventListener('dragover', function (e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';

        if (!draggedItem || draggedItem === this) return;

        const $this = parentWindow.$(this);
        const $container = $this.parent();
        const rect = this.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;

        if (dragPlaceholder && dragPlaceholder.parentNode) {
            dragPlaceholder.parentNode.removeChild(dragPlaceholder);
        }

        if (e.clientY < midY) {
            $container[0].insertBefore(dragPlaceholder, this);
        } else {
            $container[0].insertBefore(dragPlaceholder, this.nextSibling);
        }
    });

    itemEl.addEventListener('drop', function (e) {
        e.preventDefault();
        e.stopPropagation();

        if (!draggedItem || draggedItem === this) return;

        const $container = parentWindow.$(this).parent();

        if (dragPlaceholder && dragPlaceholder.parentNode) {
            $container[0].insertBefore(draggedItem, dragPlaceholder);
            dragPlaceholder.parentNode.removeChild(dragPlaceholder);
        }

        if (parentWindow.toastr) {
            parentWindow.toastr.info('规则顺序已调整，请保存设置', '', { timeOut: 2000 });
        }
    });

    itemEl.addEventListener('dragleave', function (e) {
        const rect = this.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right ||
            e.clientY < rect.top || e.clientY > rect.bottom) {
            parentWindow.$(this).css('border-top', '').css('border-bottom', '');
        }
    });
}

// --- 移动端触摸拖拽排序功能 ---
let touchDraggedItem = null;
let touchStartY = 0;
let touchStartTime = 0;
let longPressTimer = null;
let isDragging = false;
let touchPlaceholder = null;
let originalIndex = -1;

function bindMobileDragEvents($item) {
    const itemEl = $item[0];
    if (!itemEl) return;

    const $handle = $item.find('.wc-drag-handle');
    const handleEl = $handle[0];
    if (!handleEl) return;

    handleEl.addEventListener('touchstart', function (e) {
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
        touchDraggedItem = $item;

        longPressTimer = setTimeout(() => {
            if (touchDraggedItem) {
                isDragging = true;
                originalIndex = $item.index();

                $item.css({
                    'opacity': '0.7',
                    'transform': 'scale(1.02)',
                    'box-shadow': '0 4px 16px rgba(0,0,0,0.2)',
                    'z-index': '1000',
                    'position': 'relative'
                });

                touchPlaceholder = parentWindow.$('<div class="wc-touch-placeholder" style="height: 4px; background: rgba(100, 149, 237, 0.6); border-radius: 2px; margin: 4px 0;"></div>');

                if (navigator.vibrate) {
                    navigator.vibrate(50);
                }

                if (parentWindow.toastr) {
                    parentWindow.toastr.info('拖拽模式已激活', '', { timeOut: 1000 });
                }
            }
        }, 500);
    }, { passive: true });

    handleEl.addEventListener('touchmove', function (e) {
        if (!isDragging || !touchDraggedItem) return;

        e.preventDefault();

        const touch = e.touches[0];
        const currentY = touch.clientY;

        const $container = $parent('#wc-rules-container');
        const $rules = $container.find('.wc-rule-item');

        $container.find('.wc-touch-placeholder').remove();

        let insertBefore = null;
        $rules.each(function () {
            if (this === touchDraggedItem[0]) return;

            const rect = this.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;

            if (currentY < midY && !insertBefore) {
                insertBefore = this;
                return false;
            }
        });

        if (insertBefore) {
            parentWindow.$(insertBefore).before(touchPlaceholder);
        } else {
            $container.append(touchPlaceholder);
        }
    }, { passive: false });

    handleEl.addEventListener('touchend', function (e) {
        clearTimeout(longPressTimer);

        if (isDragging && touchDraggedItem) {
            const $container = $parent('#wc-rules-container');
            const $placeholder = $container.find('.wc-touch-placeholder');

            if ($placeholder.length) {
                $placeholder.before(touchDraggedItem);
                $placeholder.remove();

                const newIndex = touchDraggedItem.index();
                if (newIndex !== originalIndex) {
                    if (parentWindow.toastr) {
                        parentWindow.toastr.info('规则顺序已调整，请保存设置', '', { timeOut: 2000 });
                    }
                }
            }

            touchDraggedItem.css({
                'opacity': touchDraggedItem.find('.wc-rule-enabled').is(':checked') ? '1' : '0.5',
                'transform': 'scale(1)',
                'box-shadow': 'none',
                'z-index': '',
                'position': ''
            });
        }

        touchDraggedItem = null;
        isDragging = false;
        touchPlaceholder = null;
        originalIndex = -1;
    });
}

function bindRegexItemEvents($item) {
    const deleteBtn = $item.find('.wc-regex-delete')[0];
    if (deleteBtn) {
        bindNativeClick(deleteBtn, function () {
            $item.fadeOut(150, function () { parentWindow.$(this).remove(); updateRegexCount(); });
        });
    }

    $item.find('.wc-regex-enabled').off('change').on('change', function () {
        $item.find('.wc-regex-input').css('opacity', parentWindow.$(this).is(':checked') ? '1' : '0.5');
        updateRegexCount();
    });

    $item.find('.wc-regex-input').off('input').on('input', function () {
        const pattern = parentWindow.$(this).val().trim();
        const validation = validateRegex(pattern);
        const $status = $item.find('.wc-regex-status');
        if (!pattern) {
            $status.css('opacity', '0');
            $item.css({ 'border-color': 'transparent', 'background': 'transparent' });
        } else if (validation.valid) {
            $status.removeClass('fa-triangle-exclamation').addClass('fa-check-circle').css({ 'color': '#28a745', 'opacity': '0.8' }).attr('title', '正则有效');
            $item.css({ 'border-color': 'transparent', 'background': 'transparent' });
        } else {
            $status.removeClass('fa-check-circle').addClass('fa-triangle-exclamation').css({ 'color': '#dc3545', 'opacity': '0.8' }).attr('title', validation.error);
            $item.css({ 'border-color': 'rgba(220,53,69,0.6)', 'background': 'rgba(220,53,69,0.1)' });
        }
    });
}

// --- 核心逻辑 ---
function mainLogic() {
    const root = document.getElementById('chat');
    if (!root) return () => {};
    function injectButton(row) {
        if (row.querySelector('.th-content-counter-btn')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'th-content-counter-btn st-tools-word-count menu_button fa-solid fa-chart-column';
        button.title = '统计字数';
        button.setAttribute('aria-label', button.title);
        button.style.cssText = 'border:0;background:none;color:var(--SmartThemeBodyColor);margin:0';
        const actions = row.querySelector('.mes_buttons, .mes-buttons, .mes_footer');
        if (actions) actions.append(button);
        else row.querySelector('.mes_text')?.after(button);
    }
    const onClick = event => {
        const button = event.target.closest?.('.st-tools-word-count');
        if (!button || !root.contains(button)) return;
        event.stopPropagation();
        const row = button.closest('.mes[mesid]');
        const index = Number(row?.getAttribute('mesid'));
        if (Number.isInteger(index) && index >= 0) void handleCountClick(index);
    };

    function truncateText(text, maxLen = 100) {
        if (!text) return '';
        const cleaned = text.replace(/\s+/g, ' ').trim();
        return cleaned.length > maxLen ? cleaned.substring(0, maxLen) + '...' : cleaned;
    }

    async function handleCountClick(messageId) {
        try {
            const context = getHost();
            const message = context.chat?.[messageId];
            if (typeof message?.mes !== 'string') return showNotice('warning', '未找到消息');

            // 优先从面板收集实时设置，否则使用缓存
            const panelSettings = collectSettingsFromPanel();
            let rules, globalSettings;

            if (panelSettings && panelSettings.rules.length > 0) {
                rules = panelSettings.rules;
                globalSettings = panelSettings.globalSettings;
            } else {
                const saved = getFreshSettings();
                rules = saved.rules;
                globalSettings = saved.globalSettings;
            }

            if (rules.length === 0) return parentWindow.toastr.warning('未设置统计规则');

            const messageText = message.mes;
            let rawContent = applyExclusions(messageText, globalSettings);
            let summaryItems = [];

            const includePunct = globalSettings.includePunctuation || false;

            for (const rule of rules) {
                if (!rule.name || rule.enabled === false) continue;
                let scopedContent = applyScopeFilter(rawContent, rule.scope, rule.scopeTag, globalSettings.debugMode);
                let count = 0, details = [], matchedContents = [], finalProcessedContent = '';

                if (rule.tags.length === 0) {
                    const d = countWordsDetailed(scopedContent, includePunct);
                    count = d.total;
                    finalProcessedContent = scopedContent;
                    if (globalSettings.debugMode) {
                        matchedContents.push({ tag: '范围内全部', content: truncateText(d.cleanText, 300), fullContent: d.cleanText, isFinalText: true });
                    }
                    details.push({ tag: '范围内全部', matches: 1, chars: count, breakdown: d });
                } else if (rule.mode === 'include') {
                    let combinedContent = '';
                    for (const tagName of rule.tags) {
                        const regex = new RegExp(`<${tagName}>([\\s\\S]*?)<\/${tagName}>`, 'gi');
                        const matches = [...scopedContent.matchAll(regex)];
                        let tagTotal = 0, tagDetails = null;
                        matches.forEach(m => {
                            const d = countWordsDetailed(m[1], includePunct);
                            tagTotal += d.total;
                            tagDetails = tagDetails || { chinese: 0, japanese: 0, korean: 0, english: 0, numbers: 0, punctuation: 0 };
                            tagDetails.chinese += d.chinese;
                            tagDetails.japanese += d.japanese;
                            tagDetails.korean += d.korean;
                            tagDetails.english += d.english;
                            tagDetails.numbers += d.numbers;
                            tagDetails.punctuation += d.punctuation;
                            combinedContent += m[1] + '\n';
                            if (globalSettings.debugMode) matchedContents.push({ tag: tagName, content: truncateText(m[1], 150), fullContent: m[1] });
                        });
                        count += tagTotal;
                        if (matches.length > 0) details.push({ tag: tagName, matches: matches.length, chars: tagTotal, breakdown: tagDetails });
                    }
                    finalProcessedContent = combinedContent.trim();
                } else {
                    let processedContent = scopedContent;
                    for (const tagName of rule.tags) {
                        const regex = new RegExp(`<${tagName}>[\\s\\S]*?<\\/${tagName}>`, 'gi');
                        const matches = [...processedContent.matchAll(regex)];
                        if (matches.length > 0) {
                            let tagTotal = 0;
                            matches.forEach(m => {
                                const inner = m[0].match(new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
                                if (inner) {
                                    tagTotal += countWords(inner[1], includePunct);
                                }
                            });
                            details.push({ tag: tagName, matches: matches.length, chars: tagTotal });
                            processedContent = processedContent.replace(regex, '');
                        }
                    }
                    const finalDetails = countWordsDetailed(processedContent, includePunct);
                    count = finalDetails.total;
                    finalProcessedContent = processedContent;
                    if (globalSettings.debugMode) {
                        matchedContents.push({
                            tag: '最终文本',
                            content: truncateText(finalDetails.cleanText, 300),
                            fullContent: finalDetails.cleanText,
                            isFinalText: true
                        });
                    }
                }

                const scopeLabel = rule.scope === 'all' ? '' : (rule.scope === 'before_tag' ? `<${rule.scopeTag}>之前` : `<${rule.scopeTag}>之后`);
                summaryItems.push({
                    name: rule.name,
                    count,
                    mode: rule.tags.length === 0 ? '范围' : (rule.mode === 'include' ? '正选' : '反选'),
                    details,
                    tags: rule.tags,
                    scopeLabel,
                    matchedContents,
                    isInclude: rule.mode === 'include' || rule.tags.length === 0,
                    finalProcessedContent: finalProcessedContent,
                    remainingBreakdown: (rule.mode !== 'include' && rule.tags.length > 0) ? countWordsDetailed(finalProcessedContent, includePunct) : null
                });
            }

            const mobile = isMobile();
            let resultsHtml = `<div style="display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 15px;">`;
            summaryItems.forEach(item => {
                resultsHtml += `<div style="flex: 1; min-width: ${mobile ? '80px' : '100px'}; background: rgba(128,128,128,0.1); border-radius: 8px; padding: ${mobile ? '10px' : '12px'}; text-align: center;"><div style="font-size: 0.8em; opacity: 0.6; margin-bottom: 4px;">${htmlText(item.name)}</div><div style="font-size: ${mobile ? '1.4em' : '1.6em'}; font-weight: 500;">${item.count}</div><div style="font-size: 0.7em; opacity: 0.5;">词/字</div></div>`;
            });
            resultsHtml += `</div>`;

            if (globalSettings.debugMode) {
                resultsHtml += `<details open style="margin-top: 8px; background: rgba(100,149,237,0.08); border-radius: 6px; padding: 10px; border: 1px solid rgba(100,149,237,0.3); max-height: ${mobile ? '300px' : '400px'}; overflow-y: auto;"><summary style="cursor: pointer; font-size: 0.9em; margin-bottom: 10px; color: #6495ed;"><i class="fa-solid fa-microscope" style="margin-right: 6px;"></i>调试信息</summary>`;

                summaryItems.forEach((item, itemIdx) => {
                    resultsHtml += `<div style="margin-bottom: 12px; padding: 8px; background: rgba(0,0,0,0.1); border-radius: 4px;"><div style="font-weight: 500; margin-bottom: 6px;">${item.mode === '正选' ? '➕' : '➖'} ${htmlText(item.name)}</div>`;

                    if (item.details.length > 0) {
                        if (item.isInclude) {
                            resultsHtml += `<div style="font-size: 0.8em; opacity: 0.7; margin-bottom: 4px;"><i class="fa-solid fa-chart-pie" style="margin-right: 4px;"></i>标签统计:</div>`;
                        } else {
                            resultsHtml += `<div style="font-size: 0.8em; opacity: 0.7; margin-bottom: 4px;"><i class="fa-solid fa-filter-circle-xmark" style="margin-right: 4px;"></i>已排除标签:</div>`;
                        }
                        item.details.forEach(d => {
                            resultsHtml += `<div style="padding: 4px 8px; font-size: 0.85em;"><code>&lt;${htmlText(d.tag)}&gt;</code> ${d.matches}处, ${d.chars}词/字`;
                            if (d.breakdown) resultsHtml += ` <span style="opacity: 0.6;">(中:${d.breakdown.chinese} 日:${d.breakdown.japanese} 韩:${d.breakdown.korean} 英:${d.breakdown.english} 数:${d.breakdown.numbers})</span>`;
                            resultsHtml += `</div>`;
                        });
                    }

                    if (!item.isInclude && item.remainingBreakdown) {
                        const rb = item.remainingBreakdown;
                        resultsHtml += `<div style="font-size: 0.8em; opacity: 0.7; margin-top: 8px; margin-bottom: 4px;"><i class="fa-solid fa-chart-pie" style="margin-right: 4px;"></i>剩余内容统计:</div>`;
                        resultsHtml += `<div style="padding: 4px 8px; font-size: 0.85em;"><strong>${rb.total}</strong> 词/字 <span style="opacity: 0.6;">(中:${rb.chinese} 日:${rb.japanese} 韩:${rb.korean} 英:${rb.english} 数:${rb.numbers})</span></div>`;
                    }

                    if (item.matchedContents && item.matchedContents.length > 0) {
                        if (item.isInclude) {
                            resultsHtml += `<div style="margin-top: 6px; font-size: 0.8em; opacity: 0.7;"><i class="fa-solid fa-file-lines" style="margin-right: 4px;"></i>匹配内容预览:</div>`;
                            item.matchedContents.slice(0, 3).forEach((mc, idx) => {
                                resultsHtml += `<div style="margin: 4px 0; padding: 6px; background: rgba(255,255,255,0.05); border-radius: 3px; font-size: 0.8em; font-family: monospace; word-break: break-all;"><span style="opacity: 0.5;">#${idx + 1} &lt;${htmlText(mc.tag)}&gt;:</span><br/>${htmlText(mc.content)}</div>`;
                            });
                            if (item.matchedContents.length > 3) resultsHtml += `<div style="font-size: 0.75em; opacity: 0.5;">... 还有 ${item.matchedContents.length - 3} 处匹配</div>`;
                        } else {
                            const finalTextItem = item.matchedContents.find(mc => mc.isFinalText);
                            if (finalTextItem) {
                                resultsHtml += `<div style="margin-top: 6px; font-size: 0.8em; opacity: 0.7;"><i class="fa-solid fa-file-lines" style="margin-right: 4px;"></i>排除后剩余文本预览:</div>`;
                                resultsHtml += `<div style="margin: 4px 0; padding: 6px; background: rgba(255,255,255,0.05); border-radius: 3px; font-size: 0.8em; font-family: monospace; word-break: break-all; max-height: 150px; overflow-y: auto;">${htmlText(finalTextItem.content)}</div>`;
                            }
                        }
                    }

                    resultsHtml += `<div style="margin-top: 8px; display: flex; justify-content: flex-end;">`;
                    resultsHtml += `<button class="wc-copy-rule-btn menu_button" data-rule-idx="${itemIdx}" style="padding: ${mobile ? '8px 12px' : '6px 10px'}; font-size: 1em; min-width: ${mobile ? '44px' : '36px'}; -webkit-tap-highlight-color: transparent;" title="复制此规则文本"><i class="fa-regular fa-clipboard"></i></button>`;
                    resultsHtml += `</div>`;

                    resultsHtml += `</div>`;
                });

                resultsHtml += `</details>`;
            }

            resultsHtml += `<details style="margin-top: 8px;"><summary style="cursor: pointer; opacity: 0.6; font-size: 0.85em; margin-bottom: 8px;">规则详情</summary><div style="padding: 10px; background: rgba(128,128,128,0.05); border-radius: 6px; font-size: 0.85em;">`;
            summaryItems.forEach(item => {
                resultsHtml += `<div style="margin-bottom: 8px;"><span style="opacity: 0.5;">${item.mode === '正选' ? '+' : '−'}</span> <strong>${htmlText(item.name)}</strong>`;
                if (item.scopeLabel) resultsHtml += ` <span style="font-size: 0.8em; background: rgba(100,149,237,0.2); padding: 1px 6px; border-radius: 3px;">${htmlText(item.scopeLabel)}</span>`;
                resultsHtml += ` → ${item.tags.map(t => `<code>${htmlText(t)}</code>`).join(' ')}</div>`;
            });
            resultsHtml += `</div></details>`;
            resultsHtml += `<div style="margin-top: 10px; font-size: 0.75em; opacity: 0.5; text-align: center;">统计规则: 英文按单词计 | 中日韩按字符计</div>`;

            let finalHtml = `<style>.wc-popup code { background: rgba(128,128,128,0.15); padding: 1px 5px; border-radius: 3px; font-size: 0.9em; } .wc-popup .wc-copy-rule-btn:hover { opacity: 0.8; }</style><div class="wc-popup">${resultsHtml}</div>`;

            context.callGenericPopup(finalHtml, context.POPUP_TYPE.TEXT, '', { wider: true });

            if (globalSettings.debugMode) {
                setTimeout(() => {
                    parentWindow.$('.wc-copy-rule-btn').each(function () {
                        const btn = this;
                        bindNativeClick(btn, async function () {
                            const ruleIdx = parseInt(parentWindow.$(btn).data('rule-idx'));
                            const item = summaryItems[ruleIdx];
                            if (item && item.finalProcessedContent) {
                                const textToCopy = item.finalProcessedContent.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

                                let copySuccess = false;

                                if (!copySuccess && parentWindow.builtin && typeof parentWindow.builtin.copyText === 'function') {
                                    try {
                                        await parentWindow.builtin.copyText(textToCopy);
                                        copySuccess = true;
                                    } catch (e) { console.warn('builtin.copyText failed:', e); }
                                }

                                if (!copySuccess && parentWindow.navigator && parentWindow.navigator.clipboard) {
                                    try {
                                        await parentWindow.navigator.clipboard.writeText(textToCopy);
                                        copySuccess = true;
                                    } catch (e) { console.warn('parent clipboard failed:', e); }
                                }

                                if (!copySuccess) {
                                    try {
                                        const textarea = parentDoc.createElement('textarea');
                                        textarea.value = textToCopy;
                                        textarea.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;';
                                        parentDoc.body.appendChild(textarea);
                                        textarea.focus();
                                        textarea.select();
                                        textarea.setSelectionRange(0, textToCopy.length);
                                        copySuccess = parentDoc.execCommand('copy');
                                        parentDoc.body.removeChild(textarea);
                                    } catch (e) { console.warn('execCommand failed:', e); }
                                }

                                if (copySuccess) {
                                    parentWindow.$(btn).find('i').removeClass('fa-clipboard').addClass('fa-check');
                                    setTimeout(() => parentWindow.$(btn).find('i').removeClass('fa-check').addClass('fa-clipboard'), 1500);
                                    if (parentWindow.toastr) parentWindow.toastr.success(`已复制「${htmlText(item.name)}」`);
                                } else {
                                    if (parentWindow.toastr) parentWindow.toastr.error('复制失败，请手动选择文本复制');
                                }
                            } else {
                                if (parentWindow.toastr) parentWindow.toastr.warning('没有可复制的内容');
                            }
                        });
                    });
                }, 100);
            }
        } catch (e) { console.error(e); if (parentWindow.toastr) parentWindow.toastr.error('统计出错: ' + e.message); }
    }

    const scan = () => root.querySelectorAll('.mes[mesid]').forEach(injectButton);
    const observer = new MutationObserver(records => {
        for (const record of records) {
            if (!record.addedNodes.length) continue;
            const row = record.target.closest?.('.mes[mesid]');
            if (row) injectButton(row);
            for (const node of record.addedNodes) {
                if (node.matches?.('.mes[mesid]')) injectButton(node);
                node.querySelectorAll?.('.mes[mesid]').forEach(injectButton);
            }
        }
    });
    observer.observe(root, { childList: true, subtree: true });
    root.addEventListener('click', onClick);
    scan();
    return () => {
        observer.disconnect();
        root.removeEventListener('click', onClick);
        root.querySelectorAll('.st-tools-word-count').forEach(button => button.remove());
    };
}

const stop = mainLogic();
void loadSettingsAsync().then(() => { if (!disposed) return showPanel(); });
return () => {
    disposed = true;
    stop();
    document.getElementById(PANEL_ID)?.remove();
    dbInstance?.close();
};
}
