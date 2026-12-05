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
const actions = between(actionsSource, 'async function handlePresetPromptActionButtonClick(', 'async function promptPresetPromptDeleteChoice(');
const ttHandler = between(ttSource, 'this.handleInspect = (event) => {', '\n        };') + '\n};';
const origin = 'https://preset-inspect.test';
const vue = path.join(root, 'src/baibai-preset/vendor/vue.esm-browser.prod.js');

async function check(browser, mobile) {
    const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1200, height: 720 }, isMobile: mobile, hasTouch: mobile });
    try {
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => {
            const url = route.request().url();
            if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>li{min-height:44px}</style><div id="app"></div><div id="popup" hidden></div>' });
            if (url === origin + '/vue.js') return route.fulfill({ path: vue, contentType: 'text/javascript' });
            return route.abort();
        });
        await page.goto(origin);
        await page.evaluate(async ({ render, actions, ttHandler }) => {
            const { h, createApp } = await import('/vue.js');
            const popup = document.querySelector('#popup');
            const INJECTION_POSITION = { ABSOLUTE: 1 };
            const getPresetPromptIdFromAction = node => node.closest('li')?.dataset.pmIdentifier;
            const closePresetPromptActionMenus = () => {};
            const log = [];
            const promptManager = {
                configuration: { prefix: 'completion_' },
                isPromptInspectionAllowed: prompt => prompt.identifier !== 'blocked',
                clearEditForm() {},
                clearInspectForm() { popup.hidden = true; popup.textContent = ''; },
                messages: {
                    hasItemWithIdentifier: id => ['chatHistory', 'grouped'].includes(id),
                    getItemByIdentifier: id => id === 'chatHistory' ? 'Synthetic history' : 'Synthetic group content',
                },
                loadMessagesIntoInspectForm(messages) { popup.textContent = messages; },
                showPopup(area) { log.push(area); popup.hidden = false; },
            };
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
        }, { render, actions, ttHandler });
        const activate = selector => mobile ? page.locator(selector).tap() : page.locator(selector).click();
        await activate('[data-case=top] a');
        assert.equal(await page.locator('#popup:visible').textContent({ timeout: 1200 }).catch(() => null), 'Synthetic history', 'Chat History opens the native inspector');
        await activate('[data-case=group] mark');
        assert.equal(await page.locator('#popup:visible').textContent(), 'Synthetic group content');
        assert.equal(await page.locator('[data-case=favorite] a, [data-case=blocked] a').count(), 0);
        await activate('[data-case=empty] a');
        assert.equal(await page.locator('#popup:visible').count(), 0);
        assert.deepEqual(await page.evaluate(() => window.popupLog), ['inspect', 'inspect']);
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
