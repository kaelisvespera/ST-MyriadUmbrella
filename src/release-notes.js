export const releaseVersion = '0.1.51';

export const releaseNotesHtml = `
<details class="tool-sheet tool-disclosure tool-release-notes">
    <summary>版本更新说明 <b class="tool-release-version">v${releaseVersion}</b><span aria-hidden="true"></span></summary>
    <div class="tool-release-copy">
        <section>
            <h4>这一版 · v${releaseVersion}</h4>
            <ul>
                <li>选中文字助手同步 M61 v1.2.2，设置界面在手机上更紧凑。</li>
                <li>新增临时打码与五种样式，可在设置里开启。点打码文字可恢复，聊天原文不会保存打码效果。</li>
                <li>新增「删除前确认」开关，默认开启。原位编辑在收起键盘时尽量保留手动滚动的位置。</li>
            </ul>
        </section>
        <section>
            <h4>上一版 · v0.1.50</h4>
            <ul>
                <li>手机跨屏选字时，页面意外选中整屏可恢复为原来的选区。</li>
                <li>优化重复文字的定位；原位编辑时，保存和取消在选区右下方。</li>
            </ul>
        </section>
    </div>
</details>`;
