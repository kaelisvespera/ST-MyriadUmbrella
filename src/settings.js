import { readConfig, writeConfig } from './config.js';
import { mountTimeFormatSettings } from './time-format-settings.js';
import { getDropdownTheme } from './dropdown-beautify.js';
import { notify } from './host.js';
import { releaseNotesHtml } from './release-notes.js';
import { quickRepliesEnabled, setQuickRepliesEnabled } from './reroll.js';

export function mountToolbox(root, { apply, manageDock, addDock, revealDock, mountWordCount, openSelectionSettings, openGlobalSearch }) {
    root.classList.add('toolbox');
    root.innerHTML = `
      ${releaseNotesHtml}
      <section class="tool-group" aria-labelledby="tools-chat-title">
        <h3 id="tools-chat-title"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i>生成与回复</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>生成完成后定位新消息</span><input type="checkbox" data-setting="locateReply"></label>
          <label class="tool-control"><span>发送旁重 roll<small>单击重生成 · 双击重 roll · 长按回填</small></span><input type="checkbox" data-setting="sendReroll" aria-label="发送旁重 roll"></label>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-edit-title">
        <h3 id="tools-edit-title"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i>正文编辑</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>正文局部编辑<small>连点正文三下，编辑段落或选区</small></span><input type="checkbox" data-setting="editor"></label>
          <label class="tool-control"><span>整楼编辑<small>连点正文四下，打开原生编辑器</small></span><input type="checkbox" data-setting="floorEditor"></label>
          <div class="tool-parent">
            <label class="tool-control"><span>选中文字助手<small>选中同一楼的正文后，可编辑、删除或替换所选文字</small></span><input type="checkbox" data-setting="selectionHelper"></label>
            <div class="tool-children tool-actions" data-selection-actions hidden>
              <button type="button">选中文字助手设置</button>
            </div>
          </div>
          <div class="tool-parent">
            <label class="tool-control"><span>全局搜索与替换<small>搜索聊天、角色卡、人设、世界书与预设</small></span><input type="checkbox" data-setting="globalSearch"></label>
            <div class="tool-children tool-actions" data-global-search-actions hidden>
              <button type="button">打开全局搜索</button>
            </div>
          </div>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-reading-title">
        <h3 id="tools-reading-title"><i class="fa-solid fa-book-open" aria-hidden="true"></i>聊天阅读</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>折叠区块底部收起</span><input type="checkbox" data-setting="detailsCollapse"></label>
          <div class="tool-parent">
            <label class="tool-control"><span>楼层字数统计<small>在消息操作区显示统计按钮</small></span><input type="checkbox" data-setting="wordCount"></label>
            <details class="tool-children tool-disclosure" data-word-count-actions hidden>
              <summary>统计设置<span aria-hidden="true"></span></summary>
              <div data-word-count-panel></div>
            </details>
          </div>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-qr-title">
        <h3 id="tools-qr-title"><i class="fa-solid fa-bolt" aria-hidden="true"></i>QR 快捷按钮</h3>
        <div class="tool-sheet tool-qr">
          <label class="tool-control"><span>重新生成</span><input type="checkbox" data-qr="重新生成" aria-label="在 QR 栏显示重新生成"></label>
          <label class="tool-control"><span>回退输入</span><input type="checkbox" data-qr="回退输入" aria-label="在 QR 栏显示回退输入"></label>
          <label class="tool-control"><span>回顶</span><input type="checkbox" data-qr="回顶" aria-label="在 QR 栏显示回顶"></label>
          <label class="tool-control"><span>回底</span><input type="checkbox" data-qr="回底" aria-label="在 QR 栏显示回底"></label>
          <label class="tool-control"><span>回楼层</span><input type="checkbox" data-qr="回楼层" aria-label="在 QR 栏显示回楼层"></label>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-dock-title">
        <h3 id="tools-dock-title"><i class="fa-solid fa-layer-group" aria-hidden="true"></i>悬浮球</h3>
        <div class="tool-sheet">
          <div class="tool-parent">
            <label class="tool-control"><span>悬浮球收纳</span><input type="checkbox" data-setting="dock" aria-label="启用悬浮球收纳"></label>
            <div class="tool-children tool-actions" role="group" aria-label="悬浮球收纳操作" data-dock-actions hidden>
              <button type="button" data-reveal>显示收纳球</button>
              <button type="button" data-manage>管理</button>
              <button type="button" data-add>点选添加</button>
            </div>
          </div>
          <label class="tool-control"><span>记住悬浮球位置</span><input type="checkbox" data-setting="floatingPositions"></label>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-appearance-title">
        <h3 id="tools-appearance-title"><i class="fa-solid fa-palette" aria-hidden="true"></i>界面外观</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>类名复制器<small>用浮球进入点选复制模式</small></span><input type="checkbox" data-setting="classCopier"></label>
          <div class="tool-parent">
            <label class="tool-control"><span>下拉选项框美化</span><input type="checkbox" data-setting="dropdownBeautify"></label>
            <div class="tool-children tool-notice" role="group" aria-label="下拉选项框美化设置" data-dropdown-actions hidden>
              <label for="toolbox-dropdown-theme">下拉框主题</label>
              <select id="toolbox-dropdown-theme"><option value="st">跟随 ST 主题</option><option value="day">白天</option><option value="night">夜间</option></select>
            </div>
          </div>
          <div class="tool-parent" data-time-format-row>
            <label class="tool-control"><span>聊天时间格式<small>自定义每条消息旁的时间</small></span><input type="checkbox" data-setting="timeFormat"></label>
            <details class="tool-children tool-disclosure" data-time-format-actions hidden>
              <summary>时间格式设置<span aria-hidden="true"></span></summary>
              <div class="time-format-settings"></div>
            </details>
          </div>
          <div class="tool-notice">
            <label for="toolbox-notice">通知外观</label>
            <select id="toolbox-notice" data-toast><option value="off">酒馆原样</option><option value="bar">顶部长细条</option></select>
            <button type="button" data-preview aria-label="示例通知">预览</button>
          </div>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-cards-title">
        <h3 id="tools-cards-title"><i class="fa-regular fa-folder-open" aria-hidden="true"></i>角色与首页</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>角色卡文件夹</span><input type="checkbox" data-setting="foldersEnabled"></label>
          <label class="tool-control"><span>首页聊天按角色分组<small>各组默认折叠</small></span><input type="checkbox" data-setting="recentChatGroups"></label>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-world-title">
        <h3 id="tools-world-title"><i class="fa-solid fa-globe" aria-hidden="true"></i>世界书</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>世界书自动回写<small>保存世界书后更新角色卡内嵌副本</small></span><input type="checkbox" data-setting="lorebookEmbed"></label>
        </div>
      </section>
      <section class="tool-group" aria-labelledby="tools-preset-title">
        <h3 id="tools-preset-title"><i class="fa-solid fa-sliders" aria-hidden="true"></i>预设</h3>
        <div class="tool-sheet">
          <label class="tool-control"><span>随卡保存预设开关</span><input type="checkbox" data-setting="presetToggles"></label>
          <div class="tool-parent">
            <label class="tool-control"><span>预设分组</span><input type="checkbox" data-setting="presetGrouping"></label>
            <div class="tool-children" role="group" aria-label="预设分组的子选项" data-preset-group-actions hidden>
              <label class="tool-control"><span>手机预设条目整条拖拽</span><input type="checkbox" data-setting="presetMobileWholeRowDrag"></label>
              <label class="tool-control"><span>把编辑按钮收进菜单</span><input type="checkbox" data-setting="presetGroupingEditButtonInMenu"></label>
            </div>
          </div>
        </div>
      </section>
    `;
    const config = readConfig();
    const dock = root.querySelector('[data-setting="dock"]');
    const dockActions = root.querySelector('[data-dock-actions]');
    const grouping = root.querySelector('[data-setting="presetGrouping"]');
    const groupActions = root.querySelector('[data-preset-group-actions]');
    const dropdown = root.querySelector('[data-setting="dropdownBeautify"]');
    const dropdownActions = root.querySelector('[data-dropdown-actions]');
    const dropdownTheme = root.querySelector('#toolbox-dropdown-theme');
    dropdownTheme.value = getDropdownTheme(config.dropdownTheme);
    dropdownTheme.addEventListener('change', () => { writeConfig({ dropdownTheme: dropdownTheme.value }); apply(); });
    const wordCount = root.querySelector('[data-setting="wordCount"]');
    const wordActions = root.querySelector('[data-word-count-actions]');
    const wordPanel = root.querySelector('[data-word-count-panel]');
    const selectionHelper = root.querySelector('[data-setting="selectionHelper"]');
    const selectionActions = root.querySelector('[data-selection-actions]');
    selectionActions.querySelector('button').addEventListener('click', openSelectionSettings);
    const globalSearch = root.querySelector('[data-setting="globalSearch"]');
    const globalSearchActions = root.querySelector('[data-global-search-actions]');
    globalSearchActions.querySelector('button').addEventListener('click', openGlobalSearch);
    wordActions.addEventListener('toggle', () => {
        if (wordActions.open && wordCount.checked) void mountWordCount(wordPanel);
    });
    const timeFormat = root.querySelector('[data-setting="timeFormat"]');
    const timeActions = root.querySelector('[data-time-format-actions]');
    const timePanel = timeActions.querySelector('.time-format-settings');
    timeActions.addEventListener('toggle', () => {
        if (timeActions.open && timeFormat.checked && !timePanel.hasChildNodes()) {
            mountTimeFormatSettings(timePanel, readConfig, writeConfig, apply);
        }
    });
    const syncActions = () => {
        dockActions.hidden = !dock.checked;
        groupActions.hidden = !grouping.checked;
        dropdownActions.hidden = !dropdown.checked;
        wordActions.hidden = !wordCount.checked;
        selectionActions.hidden = !selectionHelper.checked;
        globalSearchActions.hidden = !globalSearch.checked;
        timeActions.hidden = !timeFormat.checked;
        if (!timeFormat.checked) timeActions.open = false;
        if (!wordCount.checked) wordActions.open = false;
    };
    for (const input of root.querySelectorAll('[data-setting]')) {
        input.checked = config[input.dataset.setting];
        input.addEventListener('change', () => {
            writeConfig({ [input.dataset.setting]: input.checked });
            syncActions();
            apply();
        });
    }
    syncActions();
    const toast = root.querySelector('[data-toast]');
    toast.value = config.toast;
    toast.addEventListener('change', () => { writeConfig({ toast: toast.value }); apply(); });
    root.querySelector('[data-preview]').addEventListener('click', () => notify('这是一条示例通知，原来的点击与关闭操作会保留。', 'success'));
    root.querySelector('[data-manage]').addEventListener('click', manageDock);
    root.querySelector('[data-add]').addEventListener('click', addDock);
    root.querySelector('[data-reveal]').addEventListener('click', revealDock);
    const replies = root.querySelectorAll('[data-qr]');
    const refresh = () => { for (const qr of replies) qr.checked = quickRepliesEnabled(undefined, qr.dataset.qr); };
    refresh();
    for (const qr of replies) qr.addEventListener('change', async () => {
        for (const input of replies) input.disabled = true;
        try {
            await setQuickRepliesEnabled(qr.checked, undefined, qr.dataset.qr);
        } catch (error) {
            console.error('[千机伞] 更改 QR 显示失败', error);
            notify(error.name === 'QuickReplyRenameError' || !globalThis.quickReplyApi ? error.message : '更改 QR 显示失败，请重试。', 'warning');
        } finally { refresh(); for (const input of replies) input.disabled = false; }
    });
    return {
        refresh,
        openTimeFormat() {
            if (timeFormat.checked) timeActions.open = true;
            root.querySelector('[data-time-format-row]').scrollIntoView({ block: 'start', behavior: 'instant' });
        },
        handleBack() {
            const releaseNotes = root.querySelector('.tool-release-notes[open]');
            if (releaseNotes) { releaseNotes.open = false; return true; }
            if (timeActions.open && !timeActions.hidden) {
                const child = timePanel.querySelector('details[open]');
                if (child) child.open = false;
                else timeActions.open = false;
                return true;
            }
            if (!wordActions.open || wordActions.hidden) return false;
            const child = wordPanel.querySelector('details[open]');
            const expanded = wordPanel.querySelector('.wc-toggle-rule[aria-expanded="true"]');
            if (child) child.open = false;
            else if (expanded) expanded.click();
            else wordActions.open = false;
            return true;
        },
    };
}
