export const releaseVersion = '0.1.60';

export const releaseNotesHtml = `
<details class="tool-sheet tool-disclosure tool-release-notes">
    <summary>版本更新说明 <b class="tool-release-version">v${releaseVersion}</b><span aria-hidden="true"></span></summary>
    <div class="tool-release-copy">
        <section>
            <h4>本版 · v${releaseVersion}</h4>
            <ul>
                <li>TT 安卓：选中屏幕顶部的文字时，助手栏保留系统菜单的空间，不再跑到输入栏上方。</li>
            </ul>
        </section>
        <section>
            <h4>上一版 · v0.1.59</h4>
            <ul>
                <li>TT 安卓：选字时助手栏避开手机原生菜单和拖柄。松手后显示，靠近屏幕边缘时优先让位；原生复制、分享照常。</li>
            </ul>
        </section>
    </div>
</details>`;
