// Run with Node and Playwright. Set CHROMIUM_PATH to use an installed Chromium browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const assets = path.resolve(__dirname, '../tavernium/app/src/main/assets/bainiao');
const origin = 'https://bainiao.local';
async function run() {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    try {
        const page = await browser.newPage({ reducedMotion: 'reduce' });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            const file = path.join(assets, path.basename(url.pathname));
            if (url.origin === origin && fs.existsSync(file) && fs.statSync(file).isFile()) {
                return route.fulfill({ path: file });
            }
            return route.fulfill({ status: 404, body: '' });
        });
        await page.addInitScript(() => {
            window.mockState = { url: 'https://one.invalid', browserOpen: true, dark: false };
            window.libraryRequests = [];
            window.BainiaoNative = { dispatch(raw) {
                const { id, action } = JSON.parse(raw);
                if (action === 'characters') {
                    window.libraryRequests.push(id);
                    return;
                }
                const value = action === 'state' ? window.mockState : {};
                queueMicrotask(() => window.BainiaoApp.resolve(id, { ok: true, value }));
            } };
        });
        await page.goto(origin + '/home.html');
        await page.waitForFunction(() => window.BainiaoApp?.ready);
        const click = id => page.locator('#' + id).click();
        const count = () => page.evaluate(() => window.libraryRequests.length);
        const respond = (index, value) => page.evaluate(([position, cards]) => {
            window.BainiaoApp.resolve(window.libraryRequests[position], { ok: true, value: cards });
        }, [index, value]);

        await click('bn-library-open');
        await click('bn-library-refresh');
        await click('bn-library-refresh');
        assert.equal(await count(), 1, 'repeated refreshes share the in-flight request');
        await click('bn-library-back');
        await respond(0, [{ name: 'First', avatar: 'first.png' }]);
        assert.equal(await page.locator('#bn-cards button').count(), 0, 'hidden library builds no cover nodes');
        await click('bn-library-open');
        assert.equal(await count(), 1);
        assert.equal(await page.locator('#bn-cards button').innerText(), 'First');

        await click('bn-library-refresh');
        await page.evaluate(() => {
            window.mockState.url = 'https://two.invalid';
            window.BainiaoApp.stateChanged(window.mockState);
        });
        await click('bn-library-refresh');
        await respond(1, [{ name: 'Wrong account', avatar: 'old.png' }]);
        assert.equal(await page.locator('#bn-cards button').count(), 0, 'late reply from the first connection is ignored');
        await respond(2, [{ name: 'Second', avatar: 'second.png' }]);
        assert.equal(await page.locator('#bn-cards button').innerText(), 'Second');

        await click('bn-library-refresh');
        await page.evaluate(() => window.BainiaoApp.stateChanged({ browserOpen: false }));
        await respond(3, [{ name: 'After close', avatar: 'after.png' }]);
        assert.equal(await page.locator('#bn-cards button').count(), 0, 'closing the session invalidates its outstanding read');
        assert.deepEqual(errors, []);
        console.log('Passed home library coalescing, hidden view, connection change and close checks.');
    } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
