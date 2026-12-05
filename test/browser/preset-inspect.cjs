const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../..');
const renderSource = fs.readFileSync(path.join(root, 'src/baibai-preset/preset/vueRender.js'), 'utf8');
const actionsSource = fs.readFileSync(path.join(root, 'src/baibai-preset/preset/listActions.js'), 'utf8');
const ttSource = fs.readFileSync(process.argv[2], 'utf8').replace(/\r\n/g, '\n');
function between(text, start, end) {
    const from = text.indexOf(start);
    const to = text.indexOf(end, from + start.length);
    assert.ok(from >= 0 && to > from, start);
    return text.slice(from, to);
}
const render = between(renderSource, 'function renderPresetVuePromptNameCell(', 'function renderPresetVueIcon(');
const actions = between(actionsSource, 'let pendingChatHistoryInspection', 'async function promptPresetPromptDeleteChoice(');
const ttHandler = between(ttSource, 'this.handleInspect = (event) => {', '\n        };') + '\n};';
const openAiSource = fs.readFileSync(path.join(path.dirname(process.argv[2]), 'openai.js'), 'utf8').replace(/\r\n/g, '\n');
const ttTryGenerate = between(openAiSource, 'promptManager.tryGenerate = () => {', '\n    };') + '\n};';
const ttLoad = between(ttSource, '    loadMessagesIntoInspectForm(messages) {', '\n    /**').trim();
const ttShow = between(ttSource, "    showPopup(area = 'edit') {", '\n    /**').trim();
const origin = 'https://preset-inspect.test';
const vue = path.join(root, 'src/baibai-preset/vendor/vue.esm-browser.prod.js');

async function check(browser, mobile) {
    const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1200, height: 720 }, isMobile: mobile, hasTouch: mobile });
    try {
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => {
            const url = route.request().url();
            if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>li{min-height:44px}</style><div id="app"></div><div id="completion_prompt_manager_popup" hidden><div id="completion_prompt_manager_popup_inspect" style="display:none"><div id="completion_prompt_manager_popup_entry_form_inspect_list"></div></div></div>' });
            if (url === origin + '/vue.js') return route.fulfill({ path: vue, contentType: 'text/javascript' });
            return route.abort();
        });
        await page.goto(origin);
        await page.evaluate(async ({ render, actions, ttHandler, ttTryGenerate, ttLoad, ttShow }) => {
            const { h, createApp } = await import('/vue.js');
            const popup = document.querySelector('#completion_prompt_manager_popup');
            const messagesList = popup.querySelector('#completion_prompt_manager_popup_entry_form_inspect_list');
            const INJECTION_POSITION = { ABSOLUTE: 1 };
            const getPresetPromptIdFromAction = node => node.closest('li')?.dataset.pmIdentifier;
            const closePresetPromptActionMenus = () => {};
            const log = [];
            const t = strings => strings.join('');
            const toastr = { info: message => window.previewNotices.push(message) };
            let chatId = 'synthetic-chat';
            let busy = false;
            const main_api = 'openai';
            const getCurrentChatId = () => chatId;
            const isPresetGenerationActive = () => busy;
            const isPresetGroupingEnabled = () => true;
            const oai_settings = { preset_settings_openai: 'synthetic-preset' };
            const LOG_PREFIX = '[fixture]';
            let rebuilds = 0;
            let runMode = 'succeed';
            let finishRebuild = null;
            window.previewNotices = [];
            const promptManager = {
                configuration: { prefix: 'completion_' },
                isPromptInspectionAllowed: prompt => prompt.identifier !== 'blocked',
                clearEditForm() {},
                clearInspectForm() { popup.hidden = true; messagesList.replaceChildren(); },
                activeCharacter: {},
                _fixtureAssemble: async (type, options, dryRun) => {
                    if (type !== 'normal' || dryRun !== true || Object.keys(options).length !== 0) throw new Error('Unexpected live generation');
                    rebuilds++;
                    if (runMode === 'wait') await new Promise(resolve => { finishRebuild = resolve; });
                    if (runMode !== 'missing') promptManager.messages = fixtures;
                },
                messages: null,
            };
            const fixtures = {
                    hasItemWithIdentifier: id => ['chatHistory', 'grouped'].includes(id),
                    getItemByIdentifier: id => ({ getCollection: () => [new Message(id === 'chatHistory' ? 'Synthetic history' : 'Synthetic group content')] }),
            };
            class Message {
                constructor(content) { this.content = content; this.role = 'user'; this.identifier = 'fixture'; }
                getTokens() { return 2; }
            }
            const escapeHtml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
            const setTopLevelDrawerOpen = (element, open) => { log.push('inspect'); element.hidden = !open; };
            const methods = eval('({' + ttLoad + ',' + ttShow.replace('this.#formElement', 'this.fixtureFormElement') + '})');
            Object.assign(promptManager, methods, { fixtureFormElement: () => popup });
            new Function('promptManager', 'characters', 'this_chid', 'Generate', ttTryGenerate)(promptManager, [{}], 0, promptManager._fixtureAssemble);
            new Function(ttHandler).call(promptManager);
            function renderPresetVueIcon(h, className, title) { return h('span', { class: className, title }); }
            function renderPresetVuePromptSearchHighlight(h, name) { return h('mark', null, name); }
            const draw = eval(actions + render + '\nrenderPresetVuePromptNameCell');
            const row = (id, label, options) => h('li', { class: 'completion_prompt_manager_prompt', 'data-pm-identifier': id, 'data-case': options.name },
                [draw(h, { identifier: id, name: label, marker: true, role: 'system' }, 'completion_', options)]);
            const app = createApp({ render: () => h('ul', null, [
                row('chatHistory', 'Chat History', { name: 'top' }),
                h('li', null, [h('ul', null, [row('grouped', 'Grouped entry', { name: 'group', searchView: true })])]),
                row('chatHistory', 'Chat History', { name: 'favorite', allowInspect: false }),
                row('empty', 'Empty marker', { name: 'empty' }),
                row('blocked', 'Restricted', { name: 'blocked' }),
            ])});
            app.mount('#app');
            window.popupLog = log;
            window.previewProbe = {
                rebuilds: () => rebuilds,
                reset(mode, nextBusy = false) { promptManager.messages = null; promptManager.clearInspectForm(); runMode = mode; busy = nextBusy; },
                switchChat() { chatId = 'other-chat'; },
                finish() { finishRebuild(); },
            };
        }, { render, actions, ttHandler, ttTryGenerate, ttLoad, ttShow });
        const activate = selector => mobile ? page.locator(selector).tap() : page.locator(selector).click();
        await activate('[data-case=top] a');
        assert.equal(await page.locator('#completion_prompt_manager_popup:visible .inline-drawer-content').textContent({ timeout: 1200 }).catch(() => null), 'Synthetic history', 'Chat History opens the native inspector');
        assert.equal(await page.evaluate(() => previewProbe.rebuilds()), 1);
        await activate('[data-case=top] a');
        assert.equal(await page.evaluate(() => previewProbe.rebuilds()), 1, 'reuse an existing native history preview');
        await activate('[data-case=group] mark');
        assert.equal(await page.locator('#completion_prompt_manager_popup:visible .inline-drawer-content').textContent(), 'Synthetic group content');
        assert.equal(await page.locator('[data-case=favorite] a, [data-case=blocked] a').count(), 0);
        await activate('[data-case=empty] a');
        assert.equal(await page.locator('#completion_prompt_manager_popup:visible .inline-drawer-content').count(), 0);
        assert.deepEqual(await page.evaluate(() => window.popupLog), ['inspect', 'inspect', 'inspect']);
        await page.evaluate(() => previewProbe.reset('missing'));
        await activate('[data-case=top] a');
        await page.waitForFunction(() => previewNotices.length === 1, null, { timeout: 1200 });
        await page.evaluate(() => previewProbe.reset('missing', true));
        await activate('[data-case=top] a');
        await page.waitForFunction(() => previewNotices.length === 2, null, { timeout: 1200 });
        assert.equal(await page.evaluate(() => previewProbe.rebuilds()), 2, 'do not rebuild during generation');
        await page.evaluate(() => previewProbe.reset('wait'));
        await activate('[data-case=top] a');
        await activate('[data-case=top] a');
        assert.equal(await page.evaluate(() => previewProbe.rebuilds()), 3, 'avoid duplicate rebuilds');
        await page.evaluate(() => { previewProbe.switchChat(); previewProbe.finish(); });
        assert.equal(await page.locator('#completion_prompt_manager_popup:visible .inline-drawer-content').count(), 0, 'a delayed preview does not open in the next chat');
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
}
(async () => {
    const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
    try {
        for (const mobile of [true, false]) await check(browser, mobile);
        console.log('Preset inspector passed on touch and mouse');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
