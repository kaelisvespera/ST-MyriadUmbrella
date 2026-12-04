const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

// node test/browser/selection-toolbar.cjs [src-directory]
const source = fs.realpathSync(process.argv[2] || path.join(__dirname, '../../src'));
const origin = 'https://selection-position.test';
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}body{margin:0;color:#161616;font:20px/1.7 serif}#paper{position:fixed;top:24%;bottom:17%;left:0;right:0;background:#f5f5f3}
#chat{position:fixed;z-index:1;inset:50px 0 60px;overflow:auto} .mes{min-height:1340px;padding:437px 18px 0}
.mes_text{max-width:340px}#send_form{position:fixed;inset:auto 0 0;height:54px}
</style></head><body><div id="paper" hidden aria-hidden="true"></div>
<main id="chat"><div class="mes" mesid="0"><div class="mes_text"><p>这是一段用于移动端排版测试的文字，其中示例位于第二行。</p><p>第二段用于测试选区变化。</p></div></div></main><div id="send_form"></div></body></html>`;

function selectWord(word) {
    const p = [...document.querySelectorAll('.mes_text p')].find(p => p.textContent.includes(word));
    const text = p.firstChild;
    const i = text.data.indexOf(word);
    const range = document.createRange();
    range.setStart(text, i);
    range.setEnd(text, i + word.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
}

function measure() {
    const selection = getSelection();
    const selected = selection.getRangeAt(0).getBoundingClientRect();
    const caret = document.createRange();
    caret.setStart(selection.focusNode, selection.focusOffset);
    caret.collapse(true);
    const active = caret.getBoundingClientRect();
    const toolbar = document.getElementById('qjs-selection-toolbar').getBoundingClientRect();
    const box = r => [r.left, r.top, r.right, r.bottom].map(Math.round);
    const gap = r => Math.round(Math.max(0, toolbar.top - r.bottom, r.top - toolbar.bottom));
    return {selection: box(selected), active: box(active), toolbar: box(toolbar), distance: gap(selected), activeGap: gap(active)};
}

function selectAcrossLines(reverse) {
    const [first, second] = Array.from(document.querySelectorAll('.mes_text p'), p => p.firstChild);
    const selection = getSelection();
    if (reverse) selection.setBaseAndExtent(second, 5, first, 4);
    else selection.setBaseAndExtent(first, 4, second, 5);
    document.dispatchEvent(new Event('selectionchange'));
}

async function sample(page) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return page.evaluate(measure);
}

async function run() {
    const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH});
    try {
        const page = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
            if (/^\/src\/[\w-]+\.js$/.test(url.pathname)) {
                return route.fulfill({contentType: 'text/javascript', body: fs.readFileSync(path.join(source, path.basename(url.pathname)))});
            }
            return route.fulfill({status: 404, body: ''});
        });
        await page.goto(origin, {waitUntil: 'networkidle'});
        await page.evaluate(async () => {
            const chat = [{mes: document.querySelector('.mes_text').textContent, swipe_id: 0}];
            const ctx = {chat, chatId: 'reading', characterId: 1, extensionSettings: {}};
            window.SillyTavern = {getContext: () => ctx};
            const {installSelectionHelper} = await import('/src/selection-helper.js');
            window.cleanup = installSelectionHelper();
        });
        await page.evaluate(selectWord, '示例');
        await page.getByRole('toolbar', {name: '选中文字操作'}).waitFor();
        const baseline = await sample(page);
        await page.evaluate(() => {
            const hitTest = document.elementsFromPoint.bind(document);
            window.geometryHits = 0;
            document.elementsFromPoint = (...point) => {window.geometryHits++; return hitTest(...point);};
        });
        await page.evaluate(() => { document.getElementById('paper').hidden = false; });
        await sample(page);
        await page.evaluate(() => {window.geometryHits = 0;});
        // The 0.1.42 positioning loop resamples after 350 ms even with the finger lifted.
        await page.waitForTimeout(800);
        const decorated = await sample(page);
        const idleHits = await page.evaluate(() => window.geometryHits);
        await page.evaluate(() => {document.getElementById('chat').scrollTop += 74;});
        const scrolled = await sample(page);
        await page.evaluate(selectWord, '测试选区');
        const changed = await sample(page);
        await page.evaluate(() => {document.getElementById('paper').hidden = true;});
        await page.evaluate(selectWord, '示例');
        const withoutButton = await sample(page);
        const obstacle = await page.evaluate(([x1, y1, x2, y2]) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = '菜单';
            Object.assign(button.style, {position: 'fixed', zIndex: '90', width: '44px', height: '44px',
                top: ((y1 + y2) / 2 - 22) + 'px', left: ((x1 + x2) / 2 - 22) + 'px'});
            document.body.append(button);
            const b = button.getBoundingClientRect();
            return [b.left, b.top, b.right, b.bottom];
        }, withoutButton.toolbar);
        await page.evaluate(selectWord, '测试选区');
        await sample(page);
        await page.evaluate(selectWord, '示例');
        const nearbyButton = await sample(page);
        await page.evaluate(() => {
            document.querySelector('body > button:last-child').remove();
            const box = getSelection().getRangeAt(0).getBoundingClientRect();
            const row = document.querySelector('.mes');
            const oldPadding = parseFloat(getComputedStyle(row).paddingTop);
            row.style.paddingTop = (oldPadding + visualViewport.height - 138 - box.bottom) + 'px';
            document.querySelector('#chat').style.bottom = '130px';
        });
        await page.evaluate(selectWord, '示例');
        const nearBottom = await sample(page);
        await page.evaluate(() => {
            document.querySelector('.mes').style.paddingTop = '180px';
            document.querySelector('.mes_text p + p').style.marginTop = '160px';
            document.getElementById('chat').scrollTop = 0;
        });
        await page.evaluate(selectAcrossLines, false);
        const forward = await sample(page);
        await page.evaluate(selectAcrossLines, true);
        const backward = await sample(page);
        await page.evaluate(selectWord, '示例');
        await sample(page);
        await page.evaluate(() => {
            const chat = document.getElementById('chat');
            const rect = getSelection().getRangeAt(0).getBoundingClientRect();
            chat.scrollTop += rect.bottom - chat.getBoundingClientRect().top + 8;
        });
        const outsideChat = await sample(page);
        await page.evaluate(() => {document.getElementById('chat').scrollTop = 0;});
        const restored = await sample(page);
        console.log(JSON.stringify({baseline, decorated, idleHits, scrolled, changed, nearbyButton, obstacle, nearBottom, forward, backward, outsideChat, restored}));
        assert.deepEqual(errors, []);
        assert.deepEqual(baseline.selection, decorated.selection, 'selection stayed put');
        assert.ok(Math.abs(baseline.toolbar[1] - decorated.toolbar[1]) <= 2, 'stationary selection moved when an inert layer appeared behind the chat');
        assert.equal(idleHits, 0, 'stationary selection should not continually hit-test whether any controls could have moved');
        for (const step of [baseline, decorated, scrolled, changed, nearbyButton, nearBottom]) {
            assert.ok(step.distance <= 36, `detached from selected word by ${step.distance}px`);
            assert.ok(step.toolbar[0] >= 0 && step.toolbar[1] >= 0 && step.toolbar[2] <= 390 && step.toolbar[3] <= 844);
        }
        const delta = boxes => boxes[1].toolbar[1] - boxes[0].toolbar[1] - (boxes[1].selection[1] - boxes[0].selection[1]);
        assert.ok(Math.abs(delta([decorated, scrolled])) <= 2, 'toolbar must follow the selected text during chat scrolling');
        const [x1, y1, x2, y2] = nearbyButton.toolbar;
        assert.ok(x2 <= obstacle[0] || x1 >= obstacle[2] || y2 <= obstacle[1] || y1 >= obstacle[3], 'nearby toolbar should avoid a real 44 px button');
        assert.ok(nearBottom.toolbar[3] <= nearBottom.selection[1], 'near the chat bottom, place the toolbar above the word');
        assert.deepEqual(forward.selection, backward.selection, 'range unchanged between forward and backward selection');
        assert.ok(forward.active[1] - backward.active[1] >= 150, 'fixture has separate active line fragments');
        assert.ok(forward.activeGap <= 36 && backward.activeGap <= 36, 'follow the actively selected end across multiple lines');
        assert.ok(outsideChat.selection[3] < 50 && outsideChat.selection[1] >= 0, 'selection left chat but stayed within outer viewport');
        assert.deepEqual(outsideChat.toolbar, [0, 0, 0, 0], 'hide for selection scrolled outside the visible chat');
        assert.ok(restored.toolbar[2] > restored.toolbar[0] && restored.activeGap <= 36, 'restore toolbar at selection when scrolled into view');
        await page.evaluate(() => { document.querySelector('.mes_text').style.paddingTop = '37px'; });
        await page.waitForFunction(previous => {
            const toolbar = document.getElementById('qjs-selection-toolbar').getBoundingClientRect();
            return Math.abs(toolbar.top - previous - 37) < 2;
        }, restored.toolbar[1]);
        await page.evaluate(() => window.cleanup());
    } finally { await browser.close(); }
}
run().catch(e => {console.error(e); process.exitCode = 1;});
