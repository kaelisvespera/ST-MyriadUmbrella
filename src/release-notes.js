export const releaseVersion = '0.1.57';

export const releaseNotesHtml = `
<details class="tool-sheet tool-disclosure tool-release-notes">
    <summary>版本更新说明 <b class="tool-release-version">v${releaseVersion}</b><span aria-hidden="true"></span></summary>
    <div class="tool-release-copy">
        <section>
            <h4>本版 · v${releaseVersion}</h4>
            <ul>
                <li>预设条目分组按首个成员在原生预设里的位置显示，组内沿用原条目顺序；与 Zero 一致。</li>
            </ul>
        </section>
        <section>
            <h4>上一版 · v0.1.56</h4>
            <ul>
                <li>TT 原生预设下拉和 Zero 的缝合等预设下拉可折叠分组，并共用折叠状态；搜索仍会显示收起组里的匹配项。</li>
            </ul>
        </section>
    </div>
</details>`;
