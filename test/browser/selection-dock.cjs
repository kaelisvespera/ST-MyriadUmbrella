const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const source = fs.realpathSync(process.argv[2] || path.join(__dirname, '../../src'));
const origin = 'https://selection-dock.test';
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>#chat{position:fixed;inset:35px 0 60px;overflow:auto}.mes{padding:300px 18px 0}button{font:inherit}</style>' +
    '<main id="chat"><div class="mes" mesid="0"><div class="mes_text">Select a word here.</div></div></main>';

async function main() {
    const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
    try {
        const page = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
            if (!/^\/src\/[\w-]+\.js$/.test(url.pathname)) return route.fulfill({status: 404,body:''});
            return route.fulfill({contentType:'text/javascript', path:path.join(source,path.basename(url.pathname))});
        });
        await page.goto(origin);
        const sample = await page.evaluate(async () => {
            const text = document.querySelector('.mes_text').firstChild;
            const settings = {dockItems: [], selectionHelperOptions: {persistentEye: true}};
            const context = {chat:[{mes:text.data,swipe_id:0}], chatId:'a',characterId:1,
                extensionSettings:{st_tavern_tools:settings}, saveSettingsDebounced(){}};
            window.SillyTavern={getContext:()=>context};
            const {installSelectionHelper} = await import('/src/selection-helper.js');
            const {installFloatingPositions} = await import('/src/floating-positions.js');
            const {floatingTarget,findTarget,isDockedTarget} = await import('/src/dock-targets.js');
            const {installDock} = await import('/src/dock.js');
            const helper = installSelectionHelper();
            const range = document.createRange(); range.setStart(text,0); range.setEnd(text,6);
            getSelection().addRange(range); document.dispatchEvent(new Event('selectionchange'));
            const settle=async()=>{for(let i=0;i<6;i++)await new Promise(requestAnimationFrame);};
            await settle();
            const toolbar=document.getElementById('qjs-selection-toolbar');
            // Match the independent helper's DOM, which has its own positioning code.
            const standalone=document.createElement('div');standalone.id='tsd-toolbar';
            for(const action of ['eye','delete','replace','inline-edit']){
                const button=document.createElement('button');
                button.id='tsd-'+action;
                standalone.append(button);
            }
            Object.assign(standalone.style,{position:'fixed',display:'flex',width:'132px',height:'30px',left:'38px',top:'200px'});
            const eye=document.createElement('button');eye.id='tsd-float';
            Object.assign(eye.style,{position:'fixed',width:'30px',height:'30px',top:'250px'});
            document.body.append(standalone,eye);
            const ids=[toolbar.id,standalone.id,'qjs-selection-eye','qjs-selection-float',eye.id];
            const memory=Object.fromEntries(ids.map(id=>['id:'+id,{fingerprint:{elementId:id},x:18,y:34,peek:0}]));
            localStorage.setItem('st-tavern-tools-floating-positions',JSON.stringify(memory));
            const y=()=>Math.round(toolbar.getBoundingClientRect().top);
            const first=y();
            const observed=[];
            const nativeObserve=MutationObserver.prototype.observe;
            MutationObserver.prototype.observe=function(element,options){
                if(options.attributes&&ids.includes(element.id))observed.push(element.id);
                return nativeObserve.call(this,element,options);
            };
            const memoryTool=installFloatingPositions();await settle();
            MutationObserver.prototype.observe=nativeObserve;
            const restored=y(),standaloneTop=standalone.getBoundingClientRect().top;
            const hit=element=>floatingTarget({composedPath:()=>[element.firstElementChild,element,document.body,document.documentElement,document,window]})?.id||null;
            const candidates=[hit(toolbar),hit(standalone)];
            const validatedEye=findTarget({elementId:eye.id})===eye;
            const child=findTarget({elementId:standalone.querySelector('button').id})?.id||null;
            memoryTool.destroy();
            context.extensionSettings.st_tavern_tools.dockItems=ids.map(id=>({key:'id:'+id,fingerprint:{elementId:id},name:id}));
            const dock=installDock();dock.reveal();await settle();
            const docked=[isDockedTarget(toolbar),isDockedTarget(standalone)];
            const eyeDocked=isDockedTarget(eye);
            const slots=document.getElementById('st-tools-dock').shadowRoot.querySelectorAll('.slot').length;
            const retiredNodes=document.querySelectorAll('#qjs-selection-eye,#qjs-selection-float').length;
            dock.destroy();helper();
            return {first,restored,standaloneTop,candidates,validatedEye,child,docked,eyeDocked,observed,slots,retiredNodes};
        });
        console.log(JSON.stringify(sample));
        assert.equal(sample.restored, sample.first,'stored position must not replace the selection anchor');
        assert.equal(sample.standaloneTop,200,'leave the standalone selection toolbar under its own control');
        assert.deepEqual(sample.candidates,[null,null]);
        assert.equal(sample.child,null);
        assert.deepEqual(sample.docked,[false,false]);
        assert.equal(sample.validatedEye,true,'the standalone M61 eye can still be identified');
        assert.equal(sample.eyeDocked,true,'the standalone M61 eye can still be collected');
        assert.deepEqual(sample.observed,['tsd-float'],'stale preferences must not install attribute observers');
        assert.equal(sample.slots,1,'only the standalone M61 eye should occupy a slot');
        assert.equal(sample.retiredNodes,0,'old preferences must not recreate the retired built-in controls');
    } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
