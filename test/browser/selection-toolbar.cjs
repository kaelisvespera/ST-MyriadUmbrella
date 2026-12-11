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

async function checkTouchReselection(page) {
    const offsets = await page.evaluate(() => {
        const text = document.querySelector('.mes_text p').firstChild;
        const selection = getSelection();
        const set = (start, end) => {
            selection.setBaseAndExtent(text, start, text, end);
            document.dispatchEvent(new Event('selectionchange'));
            return [selection.anchorOffset, selection.focusOffset];
        };
        set(1, 4);
        set(1, 6);
        const drag = set(2, 8);
        const adjacentWord = set(8, 10);
        set(8, 11);
        const newWord = set(14, 16);
        return {drag, adjacentWord, newWord};
    });
    assert.deepEqual(offsets, {drag: [1, 8], adjacentWord: [8, 10], newWord: [14, 16]});
}

async function checkCrossScreenRecovery(page) {
    const result = await page.evaluate(() => {
        const chat = document.querySelector("#chat");
        const text = chat.querySelector(".mes_text p").firstChild;
        const selection = getSelection();
        const trigger = () => document.dispatchEvent(new Event("selectionchange"));
        for (const end of [5, 9]) { selection.setBaseAndExtent(text, end, text, 2); trigger(); }
        chat.dispatchEvent(new Event("scroll"));
        selection.setBaseAndExtent(document.body, 0, document.body, document.body.childNodes.length);
        trigger();
        return { sameText: selection.anchorNode === text && selection.focusNode === text,
            anchor: selection.anchorOffset, focus: selection.focusOffset };
    });
    assert.deepEqual(result, {sameText: true, anchor: 9, focus: 2});
}

async function checkReleaseNotes(page) {
    await page.setViewportSize({width: 320, height: 750});
    await page.evaluate(async () => {
        const {mountToolbox} = await import("/src/settings.js");
        const {homeCss} = await import("/src/home-style.js");
        const host = document.createElement("div"); host.id = "release-notes-test";
        host.style.cssText = "position:fixed;z-index:2147483647;inset:0;overflow:auto;--tt-ink:#222;--tt-surface:#f5f5f3;background:#f5f5f3";
        document.body.append(host);
        const root = host.attachShadow({mode:"open"});
        const style = document.createElement("style"); style.textContent = homeCss;
        const toolbox = document.createElement("div"); root.append(style, toolbox);
        const noop = () => {};
        window.notesTest = mountToolbox(toolbox, {apply:noop,manageDock:noop,addDock:noop,revealDock:noop,mountWordCount:noop,openSelectionSettings:noop,openGlobalSearch:noop});
    });
    const details = page.locator("#release-notes-test .tool-release-notes");
    assert.equal(await details.locator(".tool-release-copy").isVisible(), false);
    await details.locator("summary").press("Enter");
    assert.equal(await details.locator(".tool-release-copy").isVisible(), true);
    assert.match(await details.innerText(), /v0\.1\.59/);
    assert.match(await details.innerText(), /v0\.1\.58/);
    assert.equal(await details.locator('.tool-release-copy section').count(), 2);
    assert.doesNotMatch(await details.innerText(), /v0\.1\.57/);
    assert.equal(await details.evaluate(el => el.scrollWidth <= el.clientWidth + 2), true);
    assert.equal(await page.evaluate(() => window.notesTest.handleBack()), true);
    assert.equal(await details.locator(".tool-release-copy").isVisible(), false);
    await page.evaluate(() => document.querySelector("#release-notes-test").remove());
    await page.setViewportSize({width: 390, height: 844});
}
async function checkActionSettings(page) {
    await page.locator("#chat").evaluate(el => { el.scrollTop = 0; });
    await page.evaluate(() => window.cleanup.openSettings());
    const actions = page.locator('#qjs-selection-enable-delete, #qjs-selection-enable-replace, #qjs-selection-enable-edit');
    assert.equal(await page.locator('#qjs-selection-confirm-delete').isChecked(), true);
    assert.equal(await page.locator('#qjs-selection-enable-mask').isChecked(), false);
    for (const action of await actions.all()) await action.evaluate(el => el.click());
    await page.locator('#qjs-selection-panel-close').click();
    await page.evaluate(() => { window.geometryHits = 0; });
    await page.evaluate(selectWord, '示例');
    await sample(page);
    assert.equal(await page.locator('#qjs-selection-toolbar').isVisible(), false);
    assert.equal(await page.evaluate(() => window.geometryHits), 0);
    await page.evaluate(() => window.cleanup.openSettings());
    await page.locator('#qjs-selection-enable-replace').evaluate(el => el.click());
    await page.locator('#qjs-selection-panel-close').click();
    await page.evaluate(selectWord, '示例');
    await page.locator('#qjs-selection-replace').waitFor();
    assert.equal(await page.locator('#qjs-selection-toolbar button:visible').count(), 1);
}

async function checkInlineViewport(page) {
    const chat = page.locator('#chat');
    await chat.evaluate(el => {
        el.scrollTop = 0;
        el.style.setProperty('overflow-anchor', 'auto', 'important');
        el.style.setProperty('padding-bottom', '17px');
    });
    await page.evaluate(selectWord, '示例');
    await page.locator('#qjs-selection-inline-edit').click();
    const editor = page.getByRole('textbox', {name:'编辑选中文字'});
    await editor.waitFor();
    await page.evaluate(() => {
        window.mockKeyboardViewport = height => {
            Object.defineProperty(visualViewport, 'height', {configurable:true, value: height});
            visualViewport.dispatchEvent(new Event('resize'));
        };
        mockKeyboardViewport(410);
    });
    await page.waitForFunction(() => parseFloat(document.querySelector('#chat').style.paddingBottom) > 17);
    await chat.evaluate(el => {el.scrollTop += 500;});
    await page.locator('#qjs-selection-inline-actions').waitFor({state:'hidden'});
    const manual = await chat.evaluate(el => el.scrollTop);
    await page.evaluate(() => mockKeyboardViewport(844));
    await page.waitForFunction(() => document.querySelector('#chat').style.paddingBottom === '17px');
    assert.ok(Math.abs(await chat.evaluate(el => el.scrollTop) - manual) < 2);
    assert.equal(await editor.count(), 1, 'closing the keyboard keeps the existing editor');
    await page.evaluate(() => { window.cleanup.handleBack(); delete visualViewport.height; });
    assert.equal(await chat.evaluate(el => el.style.getPropertyValue('overflow-anchor')), 'auto');
    assert.equal(await chat.evaluate(el => el.style.getPropertyPriority('overflow-anchor')), 'important');
    assert.equal(await editor.count(), 0);
}

async function checkThemedPlacement(page) {
    await page.evaluate(() => {
        document.querySelector('.mes').style.paddingTop = '250px';
        document.querySelector('.mes_text p + p').style.marginTop = '110px';
        document.querySelector('#chat').style.bottom = '60px';
    });
    for (const css of ['body { zoom: .72 }', 'body { height:100dvh; transform:translate(16px,-100px) }',
        '[role=toolbar] { transition:all .3s ease-in-out !important }']) {
        const style = await page.addStyleTag({content:css});
        for (const word of ['示例', '测试选区']) {
            await page.evaluate(selectWord, word);
            // Sample each paint, including the first placement after reselecting.
            const frames = await page.evaluate(async () => {
                const actual = [];
                for (let i = 0; i < 12; ++i) {
                    await new Promise(requestAnimationFrame);
                    const focus = getSelection().getRangeAt(0).cloneRange();
                    focus.collapse(false);
                    const r = focus.getBoundingClientRect(), box = document.getElementById('qjs-selection-toolbar').getBoundingClientRect();
                    actual.push([box.top - r.bottom, box.left, box.width, r.right]);
                }
                return actual;
            });
            assert.ok(frames.every(([gap]) => Math.abs(gap - 22) < 1), css + ' placed a visible frame away from its selected word: ' + JSON.stringify(frames));
            assert.ok(frames.every(([, x, width, end]) => x <= end + 13 && x + width >= end - 1), css + ' detached toolbar horizontally');
        }
        await style.evaluate(el => el.remove());
    }
}

async function checkFoldedSave(page) {
    await page.evaluate(() => window.cleanup.openSettings());
    await page.locator("#qjs-selection-enable-edit").evaluate(el => { if (!el.checked) el.click(); });
    await page.locator("#qjs-selection-panel-close").click();
    const top = await page.evaluate(() => {
        const ctx = window.SillyTavern.getContext(), chat = document.getElementById('chat');
        const body = chat.querySelector('.mes_text');
        const raw = '<details><summary>Outer</summary><details><summary>Inner</summary><p>Above</p><p>Repeat phrase here.</p></details></details><details><summary>Other</summary><p>Repeat phrase here.</p></details>';
        ctx.chat[0].mes = raw;
        body.innerHTML = raw;
        body.querySelectorAll('details')[0].open = true;
        body.querySelectorAll('details')[1].open = true;
        const rerender = () => {
            const row = chat.querySelector('.mes');
            const fresh = row.cloneNode(true);
            fresh.querySelector('.mes_text').innerHTML = ctx.chat[0].mes;
            row.replaceWith(fresh);
            chat.scrollTop = 0;
        };
        ctx.updateMessageBlock = rerender;
        ctx.updateMessages = () => { setTimeout(rerender, 24); };
        ctx.eventSource.emit = async () => {};
        const target = body.querySelector('details details p:last-child');
        chat.scrollTop = 260;
        return target.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    });
    await page.evaluate(selectWord, 'Repeat phrase');
    await page.locator('#qjs-selection-inline-edit').click();
    const input = page.locator('.qjs-selection-inline-input');
    await input.fill('Updated words');
    await page.evaluate(() => mockKeyboardViewport(480));
    await page.locator('#qjs-selection-inline-save').click();
    await page.waitForFunction(() => window.SillyTavern.getContext().chat[0].mes.includes('Updated words here.'));
    await page.evaluate(() => setTimeout(() => mockKeyboardViewport(844), 100));
    await page.waitForTimeout(300);
    const result = await page.evaluate(() => {
        const chat = document.getElementById('chat');
        const [outer, inner, other] = chat.querySelectorAll('.mes_text details');
        return {open:[outer.open, inner.open, other.open],
            top:inner.querySelector('p:last-child').getBoundingClientRect().top - chat.getBoundingClientRect().top,
            edited:inner.querySelector('p:last-child').textContent,
            untouched:other.querySelector('p').textContent};
    });
    assert.deepEqual(result.open, [true, true, false]);
    assert.ok(Math.abs(result.top - top) < 3, JSON.stringify({top, result}));
    assert.equal(result.edited, 'Updated words here.');
    assert.equal(result.untouched, 'Repeat phrase here.');
}

async function checkGenerationLifecycle(page) {
    await page.locator('#chat').evaluate(el => { el.scrollTop = 0; });
    const toolbar = page.locator('#qjs-selection-toolbar');
    const choose = () => page.evaluate(selectWord, '\u793a\u4f8b');
    const emit = (name, dryRun = false) => page.evaluate(([type, dry]) =>
        window.emitGeneration(type, 'normal', {}, dry), [name, dryRun]);

    // Command-only/invalid command: native starts its pipeline, then exits without ENDED or STOPPED.
    await emit('GENERATION_STARTED');
    await choose();
    await toolbar.waitFor({state: 'visible'});

    // Prompt-only inspection must not take away a visible selection.
    await emit('GENERATION_STARTED', true);
    await emit('GENERATION_AFTER_COMMANDS', true);
    assert.equal(await toolbar.isVisible(), true);

    // The same STARTED event can eventually lead to real non-streaming generation.
    await emit('GENERATION_STARTED');
    await emit('GENERATION_AFTER_COMMANDS');
    await page.evaluate(() => { document.body.dataset.generating = 'true'; });
    await choose();
    await toolbar.waitFor({state: 'hidden'});
    await emit('GENERATION_ENDED');
    await choose();
    await sample(page);
    assert.equal(await toolbar.isVisible(), false, 'host still reports an active generation');
    await page.evaluate(() => { delete document.body.dataset.generating; });
    await choose();
    await toolbar.waitFor({state: 'visible'});

    // Swiping and a live stream both suppress selection, independent of terminal events.
    await page.evaluate(() => { document.body.dataset.swiping = 'true'; });
    await choose();
    await toolbar.waitFor({state: 'hidden'});
    await page.evaluate(() => {
        const c = window.SillyTavern.getContext();
        c.streamingProcessor = {isFinished: false};
        delete document.body.dataset.swiping;
    });
    await choose();
    await toolbar.waitFor({state: 'hidden'});
    await page.evaluate(() => {
        window.SillyTavern.getContext().streamingProcessor.isFinished = true;
        window.emitGeneration('GENERATION_STOPPED');
    });
    await choose();
    await toolbar.waitFor({state: 'visible'});
}


async function checkFrameToolbar(page) {
    await page.evaluate(() => window.cleanup.openSettings());
    const dialog = page.locator('#qjs-selection-panel-dialog');
    assert.equal(await dialog.evaluate(el => getComputedStyle(el).backdropFilter), 'none');
    await page.locator('#qjs-selection-enable-mask').evaluate(el => { if (!el.checked) el.click(); });
    await page.locator('#qjs-selection-panel-close').click();
    await page.evaluate(async () => {
        const frame = document.createElement('iframe');
        frame.id = 'selection-reader';
        frame.style.cssText = 'display:block;width:100%;height:320px;border:0';
        const load = new Promise(resolve => frame.addEventListener('load', resolve, {once:true}));
        frame.srcdoc = '<p style="margin-top:120px">alpha reader</p>';
        document.querySelector('.mes_text').append(frame);
        await load;
        frame.scrollIntoView({block:'center'});
        const text = frame.contentDocument.querySelector('p').firstChild;
        frame.contentDocument.getSelection().setBaseAndExtent(text, 0, text, 5);
    });
    const toolbar = page.locator('#qjs-selection-toolbar');
    await toolbar.waitFor({state:'visible'});
    assert.equal(await page.locator('#qjs-selection-toolbar button:visible').count(), 1);
    const geometry = await page.evaluate(() => {
        const f = document.getElementById('selection-reader'), fo = f.getBoundingClientRect();
        const selection = f.contentDocument.getSelection().getRangeAt(0).getBoundingClientRect();
        const button = document.getElementById('qjs-selection-toolbar').getBoundingClientRect();
        return {insideFrame: button.top > fo.top && button.bottom < fo.bottom,
            gap: Math.max(button.top - fo.top - selection.bottom, fo.top + selection.top - button.bottom)};
    });
    assert.ok(geometry.insideFrame && geometry.gap >= 0 && geometry.gap < 70, JSON.stringify(geometry));
}

async function checkAndroidSelection(page) {
    await page.evaluate(async () => {
        window.cleanup();
        window.__TAURITAVERN_HOST__ = {kind: 'mobile'};
        Object.defineProperty(navigator, 'userAgent', {configurable: true, value: 'Mozilla/5.0 (Linux; Android 15)'});
        const chat = document.querySelector('#chat');
        chat.innerHTML = '<div class="mes" mesid="0"><div class="mes_text"><p>one two three four five</p></div></div>';
        chat.style.cssText = '';
        chat.scrollTop = 0;
        const ctx = window.SillyTavern.getContext();
        delete ctx.extensionSettings.st_tavern_tools.selectionHelperOptions;
        const {installSelectionHelper} = await import('/src/selection-helper.js');
        window.cleanup = installSelectionHelper();
        window.touchSelection = type => document.querySelector('.mes_text p').dispatchEvent(new PointerEvent(type, {
            bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7, cancelable: true,
        }));
    });
    const toolbar = page.locator('#qjs-selection-toolbar');
    await page.evaluate(() => window.touchSelection('pointerdown'));
    await page.evaluate(selectWord, 'two');
    await page.waitForTimeout(220);
    assert.equal(await toolbar.isVisible(), false, 'keep out of the way while a finger is still down');
    await page.evaluate(() => window.touchSelection('pointerup'));
    await toolbar.waitFor();
    const center = await sample(page);
    assert.ok(center.toolbar[1] >= center.selection[3] + 35, 'reserve space below native handles');
    assert.equal(await page.evaluate(() => String(getSelection())), 'two');
    await page.evaluate(selectWord, 'three');
    assert.equal(await toolbar.isVisible(), false, 'native handle movement also hides the bar without pointer events');
    await toolbar.waitFor();
    await page.evaluate(() => {
        const row = document.querySelector('.mes');
        row.style.paddingTop = '0px';
        row.querySelector('p').style.marginTop = 0;
    });
    await page.waitForFunction(() => {
        const chat = document.querySelector('#chat').getBoundingClientRect();
        const box = document.querySelector('#qjs-selection-toolbar').getBoundingClientRect();
        return Math.abs(box.bottom - (chat.bottom - 8)) <= 2;
    });
    const docked = await sample(page);
    assert.ok(docked.toolbar[1] >= docked.selection[3] + 80, 'top selection reserves the possible flipped native menu');
    await page.evaluate(() => {
        const row = document.querySelector('.mes');
        row.style.paddingTop = '680px';
        window.touchSelection('pointerdown');
        window.touchSelection('pointercancel');
    });
    await toolbar.waitFor();
    const nearBottom = await sample(page);
    assert.ok(nearBottom.toolbar[3] <= nearBottom.selection[1] - 75, 'short space below uses the far side of the native menu');
    await page.evaluate(() => getSelection().removeAllRanges());
    await toolbar.waitFor({state: 'hidden'});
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
            const ctx = {chat, chatId: 'reading', characterId: 1,
                extensionSettings: {st_tavern_tools: {selectionHelperOptions: {persistentEye: true}}}, saveSettingsDebounced() {}};
            const events = new Map();
            ctx.eventTypes = Object.fromEntries(['GENERATION_STARTED', 'GENERATION_AFTER_COMMANDS',
                'GENERATION_ENDED', 'GENERATION_STOPPED'].map(name => [name, name]));
            ctx.eventSource = {
                on(name, fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); },
                removeListener(name, fn) { events.get(name)?.delete(fn); },
            };
            window.emitGeneration = (name, ...args) => {
                for (const fn of events.get(name) ?? []) fn(...args);
            };
            window.SillyTavern = {getContext: () => ctx};
            const {installSelectionHelper} = await import('/src/selection-helper.js');
            window.cleanup = installSelectionHelper();
        });
        await page.evaluate(selectWord, '示例');
        await page.getByRole('toolbar', {name: '选中文字操作'}).waitFor();
        assert.deepEqual(await page.locator('#qjs-selection-toolbar button:visible').evaluateAll(buttons => buttons.map(b => b.title)),
            ['删除选中文字', '替换选中文字', '编辑选中文字']);
        assert.equal(await page.locator('#qjs-selection-eye, #qjs-selection-float, #qjs-selection-persistent-eye').count(), 0);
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
        // Both rows precede the selection. Growing the first moves the selected
        // text without resizing it, the chat, or even its immediate neighbour.
        await page.evaluate(() => {
            const chat = document.getElementById('chat');
            chat.style.overflowAnchor = 'none';
            const fragment = document.createDocumentFragment();
            for (const label of ['earlier', 'adjacent']) {
                const row = document.createElement('div');
                row.className = 'mes'; row.dataset.reflow = label;
                row.style.cssText = 'height:1px;min-height:0;padding:0';
                fragment.append(row);
            }
            chat.prepend(fragment);
        });
        const beforeReflow = await sample(page);
        await page.evaluate(() => { document.querySelector('[data-reflow=earlier]').style.height = '81px'; });
        await page.waitForFunction(previous => Math.abs(
            document.getElementById('qjs-selection-toolbar').getBoundingClientRect().top - previous - 80) < 2,
            beforeReflow.toolbar[1]);
        const afterReflow = await sample(page);
        assert.equal(afterReflow.active[1] - beforeReflow.active[1], 80, 'preceding row moved only the selection position');
        assert.ok(afterReflow.activeGap <= 36, 'toolbar followed the stationary selection after preceding content grew');
        await page.evaluate(() => {
            const later = document.createElement('div'); later.dataset.reflow = 'later';
            later.append(document.createTextNode(''));
            document.getElementById('chat').append(later);
        });
        await sample(page);
        const subsequentHits = await page.evaluate(async () => {
            const later = document.querySelector('[data-reflow=later]');
            window.geometryHits = 0;
            for (let i = 0; i < 8; i++) {
                later.firstChild.appendData('abc');
                document.getElementById('chat').append(document.createComment('following row marker'));
                await new Promise(resolve => requestAnimationFrame(resolve));
            }
            return window.geometryHits;
        });
        assert.equal(subsequentHits, 0, 'streaming tokens below the selection should not reposition the toolbar');
        await page.evaluate(() => { document.querySelectorAll('[data-reflow]').forEach(row => row.remove()); });
        await checkThemedPlacement(page);
        await checkTouchReselection(page);
        await checkCrossScreenRecovery(page);
        await checkReleaseNotes(page);
        await checkInlineViewport(page);
        await checkActionSettings(page);
        await checkGenerationLifecycle(page);
        await checkFoldedSave(page);
        await checkFrameToolbar(page);
        await checkAndroidSelection(page);
        assert.deepEqual(errors, []);
        await page.evaluate(() => window.cleanup());
    } finally { await browser.close(); }
}
run().catch(e => {console.error(e); process.exitCode = 1;});
