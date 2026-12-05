export const releaseVersion = '0.1.50';

export const releaseNotesHtml = `
<details class="tool-sheet tool-disclosure tool-release-notes">
    <summary>版本更新说明 <b class="tool-release-version">v${releaseVersion}</b><span aria-hidden="true"></span></summary>
    <div class="tool-release-copy">
        <section>
            <h4>这一版 · v${releaseVersion}</h4>
            <ul>
                <li>手机跨屏选字时，页面意外选中整屏可恢复为原来的选区。</li>
                <li>优化重复文字的定位；原位编辑时，保存和取消在选区右下方。</li>
            </ul>
        </section>
        <section>
            <h4>上一版 · v0.1.49</h4>
            <ul><li>打开预设分组时也能查看 Chat History。</li></ul>
        </section>
    </div>
</details>`;
