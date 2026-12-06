const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const source = path.resolve(process.argv[2] || path.join(__dirname, '../../src'));
const origin = 'https://mask-frames.test';
const html = '<style>body{margin:0}#chat{position:fixed;top:40px;left:25px;width:300px;height:250px;overflow:auto}' +
    '.mes_text{padding:10px}iframe{width:205px;height:95px;border:4px solid;transform:scale(.85,1.1);transform-origin:top left}</style>' +
    '<div id="chat"><div class="mes" mesid="7"><div class="mes_text" id="area"><iframe id="one"></iframe></div></div>' +
    '<div style="height:650px"></div></div><iframe id="outside"></iframe>';

async function run() {
    const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH});
    try {
        const page = await browser.newPage({viewport: {width: 400, height: 600}});
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin === 'https://other.test') return route.fulfill({contentType: 'text/html', body: '<p>Foreign</p>'});
            if (url.origin !== origin) return route.abort();
            if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
            if (['/selection-mask-frames.js', '/viewport.js'].includes(url.pathname)) {
                return route.fulfill({contentType: 'text/javascript', path: path.join(source, url.pathname.slice(1))});
            }
            return route.abort();
        });
        await page.goto(origin);
        await page.evaluate(async () => {
            const {observeMaskFrames} = await import('/selection-mask-frames.js');
            window.probe = {
                events: [], layouts: 0, pick: null,
                load(frame, body) {
                    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
                    frame.srcdoc = body;
                    return loaded;
                },
                select(doc, selector, backwards = false) {
                    const text = doc.querySelector(selector).firstChild;
                    doc.getSelection().setBaseAndExtent(text, backwards ? 5 : 0, text, backwards ? 0 : 5);
                },
            };
            probe.stop = observeMaskFrames(document.querySelector('#chat'), pick => {
                probe.pick = pick;
                probe.events.push(pick?.selected ?? null);
            }, () => probe.layouts++);
            await probe.load(one, '<p>alpha story</p><button>hello guard</button><div style="height:600px"></div>');
            probe.select(one.contentDocument, 'p');
        });
        const selected = text => page.waitForFunction(text => window.probe.pick?.selected === text, text);
        await selected('alpha');
        const geometry = await page.evaluate(() => {
            const {pick} = probe;
            const frame = pick.frame, outer = frame.getBoundingClientRect(), focus = pick.range.cloneRange();
            focus.collapse(false);
            const caret = focus.getBoundingClientRect();
            return {
                anchor: pick.getAnchorRect(), lines: pick.getClientRects().length, id: pick.id,
                namedArea: pick.area.id, sameDoc: pick.doc === one.contentDocument,
                x: outer.left + (frame.clientLeft + caret.left) * outer.width / frame.offsetWidth,
                y: outer.top + (frame.clientTop + caret.top) * outer.height / frame.offsetHeight,
            };
        });
        assert.equal(geometry.id, 7);
        assert.equal(geometry.namedArea, 'area');
        assert.ok(geometry.sameDoc && geometry.lines > 0);
        assert.ok(Math.abs(geometry.x - geometry.anchor.left) < .25 && Math.abs(geometry.y - geometry.anchor.top) < .25);
        await page.evaluate(() => one.contentWindow.scrollTo(0, 220));
        await page.waitForFunction(() => probe.layouts > 0 && probe.pick.getAnchorRect() === null);
        await page.evaluate(() => { one.contentWindow.scrollTo(0, 0); document.querySelector('#chat').scrollTop = 260; });
        await page.waitForFunction(() => !probe.pick.getClientRects().length);
        await page.evaluate(() => { document.querySelector('#chat').scrollTop = 0; probe.select(one.contentDocument, 'button'); });
        await page.waitForFunction(() => probe.pick === null);
        await page.evaluate(() => probe.select(one.contentDocument, 'p', true));
        await selected('alpha');
        await page.evaluate(async () => {
            probe.previous = probe.pick;
            await probe.load(one, '<p>bravo text</p><iframe></iframe>');
        });
        await page.waitForFunction(() => probe.pick === null);
        assert.equal(await page.evaluate(() => probe.previous.getAnchorRect()), null);
        await page.evaluate(async () => {
            const nested = one.contentDocument.querySelector('iframe');
            await probe.load(nested, '<p>third term</p>');
            probe.select(nested.contentDocument, 'p');
        });
        await selected('third');
        await page.evaluate(async () => {
            one.remove();
            await probe.load(outside, '<p>other page</p>');
            probe.select(outside.contentDocument, 'p');
            const foreign = document.createElement('iframe'), opaque = document.createElement('iframe');
            foreign.src = 'https://other.test/';
            opaque.setAttribute('sandbox', '');
            opaque.srcdoc = '<p>opaque</p>';
            const loaded = [foreign, opaque].map(f => new Promise(resolve => f.addEventListener('load', resolve, {once: true})));
            document.querySelector('#area').append(foreign, opaque);
            await Promise.all(loaded);
            if (foreign.contentDocument || opaque.contentDocument) throw new Error('Expected two unreadable frames');
        });
        assert.equal(await page.evaluate(() => probe.pick), null);
        await page.evaluate(async () => {
            const late = document.createElement('iframe');
            late.id = 'late';
            document.querySelector('#area').append(late);
            await probe.load(late, '<p>later text</p>');
            probe.select(late.contentDocument, 'p');
        });
        await selected('later');
        const after = await page.evaluate(async () => {
            const old = probe.pick;
            probe.stop();
            const count = probe.events.length;
            probe.select(late.contentDocument, 'p', true);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            return { count, actual: probe.events.length, detached: old.getAnchorRect(), selected: probe.pick };
        });
        assert.equal(after.count, after.actual);
        assert.equal(after.detached, null);
        assert.equal(after.selected, null);
        assert.deepEqual(errors, []);
        console.log('PASS same-origin mask frame geometry, clipping, reload, nested frames, isolation and teardown');
    } finally {
        await browser.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
