export const releaseVersion = '0.1.53';

export const releaseNotesHtml = `
<details class="tool-sheet tool-disclosure tool-release-notes">
    <summary>版本更新说明 <b class="tool-release-version">v${releaseVersion}</b><span aria-hidden="true"></span></summary>
    <div class="tool-release-copy">
        <section>
            <h4>本版 · v${releaseVersion}</h4>
            <ul>
                <li>修复选中文字助手修改折叠块内文字后跳位：保留折叠块的展开状态，并回到刚才的段落。</li>
            </ul>
        </section>
        <section>
            <h4>上一版 · v0.1.52</h4>
            <ul>
                <li>修复 ST / TT 执行斜杠命令后，选中文字助手无法再次打开的问题，不用重启酒馆。</li>
            </ul>
        </section>
    </div>
</details>`;
