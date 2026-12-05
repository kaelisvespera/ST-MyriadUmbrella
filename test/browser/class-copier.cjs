const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const src = fs.realpathSync(process.argv[2] || path.join(__dirname, '../../src'));
const origin = 'https://class-copier.test';
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{margin:40px}select,button{font:18px sans-serif;margin:6px}select{width:150px;height:45px}#host{margin-top:180px}</style>' +
    '<select id="appearance"><option>One</option><option>Two</option></select><button id="a:b" class="foo/bar">Action</button><div id="host"></div>';

async function check(browser, mobile) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: mobile, isMobile: mobile });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({contentType:'text/html', body:html});
        if (/^\/src\/[\w-]+\.js$/.test(url.pathname)) return route.fulfill({contentType:'text/javascript',path:path.join(src,path.basename(url.pathname))});
        return route.fulfill({status:404,body:''});
    });
    try {
        await page.goto(origin);
        await page.evaluate(async () => {
            window.copies = [];
            window.actions = [];
            Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{writeText: async text => copies.push(text)}});
            document.getElementById('a:b').addEventListener('click', e => actions.push(e.isTrusted));
            document.getElementById('host').attachShadow({mode:'open'}).innerHTML = '<button id="shadow:action" class="a/b" style="outline-color:red">Inside</button>';
            const {installDropdownBeautify} = await import('/src/dropdown-beautify.js');
            const {installClassCopier} = await import('/src/class-copier.js');
            window.dropStop = installDropdownBeautify('st');
            window.installCopier = installClassCopier;
            window.copier = installClassCopier();
        });
        const button = page.locator('#qjs-class-copier'), select = page.locator('#appearance'), list=page.locator('#gr-global-dropdown-container');
        const action = page.locator('[id="a:b"]'), inner = page.locator('[id="shadow:action"]');
        const activate = locator => mobile ? locator.tap() : locator.click();
        const pair = async locator => {
            const b=await locator.boundingBox(), x=b.x+b.width/2, y=b.y+b.height/2;
            if (mobile) { await page.touchscreen.tap(x,y);await page.touchscreen.tap(x,y); }
            else await page.mouse.dblclick(x,y,{delay:24});
        };
        const read = () => page.evaluate(()=>copies);
        const expectCopy = async (locator, expected) => {
            const count=(await read()).length;
            await activate(locator);
            await page.waitForFunction(n=>copies.length>n,count);
            assert.equal((await read()).at(-1),expected);
        };
        await activate(button);
        if (!mobile) {
            await inner.hover();
            assert.equal(await inner.evaluate(el=>el.style.outlineStyle), 'solid');
        }
        await expectCopy(inner,'#shadow\\:action.a\\/b');
        await expectCopy(action,'#a\\:b.foo\\/bar');
        const previous=await read();
        await pair(action);
        assert.deepEqual(await page.evaluate(()=>actions),[true]);
        await page.waitForTimeout(330);
        assert.deepEqual(await read(),previous);

        await expectCopy(select,'#appearance');
        assert.equal(await list.count(),0);
        await pair(select);
        await list.waitFor();
        const option=list.locator('.gr-option[data-index="1"]');
        const selector=await option.evaluate(el=>'.'+Array.from(el.classList).map(CSS.escape).join('.'));
        await expectCopy(option,selector);
        assert.equal(await select.inputValue(),'One');
        assert.equal(await list.isVisible(),true);
        await pair(option);
        await page.waitForFunction(()=>document.getElementById('appearance').value==='Two');
        assert.equal(await list.count(),0);
        if (mobile) assert.equal(await page.evaluate(()=>copier.handleBack()),true);
        else await page.keyboard.press('Escape');
        assert.equal(await button.getAttribute('aria-pressed'),'false');
        assert.equal(await page.evaluate(()=>copier.handleBack()),false);
        assert.equal(await inner.evaluate(el=>el.style.outlineColor),'red');
        assert.equal(await inner.evaluate(el=>el.style.outlineStyle),'');
        await activate(select); await list.waitFor();
        await activate(list.locator('.gr-option[data-index="0"]'));
        await page.waitForFunction(()=>document.getElementById('appearance').value==='One');
        if (!mobile) {
            const rect=await button.boundingBox();
            await button.evaluate(el=>el.addEventListener('pointerdown',e=>{window.dragId=e.pointerId;},{once:true}));
            await page.mouse.move(rect.x+15,rect.y+15); await page.mouse.down();
            const reads = await button.evaluate(async el => {
                const measure = el.getBoundingClientRect.bind(el);
                let count = 0;
                el.getBoundingClientRect = () => { count++; return measure(); };
                for (let i=0;i<20;i++) {
                    el.dispatchEvent(new PointerEvent('pointermove',{pointerId:window.dragId,clientX:90+i,clientY:300+i}));
                    window.visualViewport.dispatchEvent(new Event('scroll'));
                }
                const beforeFrame = count;
                await new Promise(requestAnimationFrame);
                delete el.getBoundingClientRect;
                return [beforeFrame,count];
            });
            assert.deepEqual(reads,[0,1],'drag and viewport events in one frame share one geometry read');
            await page.mouse.move(50,390,{steps:5}); await page.mouse.up();
            assert.equal(await button.getAttribute('aria-pressed'),'false');
            const placed=await button.boundingBox();
            assert.ok(Math.abs(placed.x-35)<2 && Math.abs(placed.y-375)<2,'release commits the final pointer position');
            await page.evaluate(()=>{copier();window.copier=installCopier();});
            const restored=await button.boundingBox();
            assert.ok(Math.abs(placed.y-restored.y)<2 && Math.abs(placed.x-restored.x)<2);
            await page.setViewportSize({width:320,height:280});
            await page.waitForFunction(()=>document.getElementById('qjs-class-copier').getBoundingClientRect().bottom<=280);
        }
        await activate(button);await activate(action);
        const before=await read();
        const afterDispose = await button.evaluate(async el => {
            let reads=0;
            const measure=el.getBoundingClientRect.bind(el);
            el.getBoundingClientRect=()=>{ reads++; return measure(); };
            window.visualViewport.dispatchEvent(new Event('resize'));
            window.copier();await new Promise(requestAnimationFrame);
            return reads;
        });
        assert.equal(afterDispose,0,'disabling cancels pending viewport layout');
        await page.waitForTimeout(330);
        assert.deepEqual(await read(),before);
        assert.equal(await button.count(),0);
        await activate(action);
        assert.deepEqual(await page.evaluate(()=>actions),[true,true]);
        assert.deepEqual(errors,[]);
        console.log('PASS', mobile?'touch':'mouse','clipboard, native double activation, actual dropdown, exit and teardown');
    } finally { await page.close(); }
}
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
    try {await check(browser,false);await check(browser,true);} finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
