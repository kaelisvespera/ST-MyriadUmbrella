const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const src = fs.realpathSync(process.argv[2] || path.join(__dirname, '../../src'));
const origin = 'https://dropdown-plugin-selects.test';
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{margin:50px}button,select{font:18px sans-serif;min-height:40px}dialog{width:260px;height:280px}</style>' +
    '<iframe hidden></iframe><div id="plugin"></div><div id="shadow"></div><dialog id="book"><div class="chat_world"><div class="range-block-range wide100p"></div></div></dialog>';
async function check(browser,mobile) {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:mobile,hasTouch:mobile});
    try {
        const errors=[];
        page.on('pageerror', e=>errors.push(e.message));
        await page.route('**/*',route=>{
            const u=new URL(route.request().url());
            if (u.origin!==origin) return route.abort();
            if (u.pathname==='/') return route.fulfill({contentType:'text/html',body:html});
            if (/^\/src\/[\w-]+\.js$/.test(u.pathname)) return route.fulfill({contentType:'text/javascript',path:path.join(src,path.basename(u.pathname))});
            return route.fulfill({status:404,body:''});
        });
        await page.goto(origin);
        const foreign=await page.evaluate(async()=>{
            const foreignDoc=document.querySelector('iframe').contentDocument;
            const add=(doc,root,id)=>{
                const select=doc.createElement('select');
                select.id=id;select.innerHTML='<option>First</option><option>Second</option>';
                root.append(select);return select;
            };
            const foreign=add(foreignDoc,document.getElementById('plugin'),'adopted');
            const shadow=document.getElementById('shadow').attachShadow({mode:'open'});
            add(document,shadow,'inside-shadow');
            const nested=document.createElement('dialog');nested.id='shadow-modal';shadow.append(nested);
            add(document,nested,'inside-dialog');
            const book=add(document,document.querySelector('#book .range-block-range'),'book-select');
            book.className='chat_world_info_selector select2-hidden-accessible';
            book.setAttribute('data-select2-id','book-select');book.hidden=true;
            const face=document.createElement('span');face.className='select2-container';
            face.innerHTML='<span class="select2-selection__rendered" id="select2-book-select-container">First</span>';book.after(face);
            const excluded=add(document,document.getElementById('plugin'),'other-select2');
            excluded.className='select2-hidden-accessible';excluded.hidden=true;
            const own=document.createElement('span');own.className='select2-container';own.innerHTML='<span id="select2-other-select2-container" class="select2-selection__rendered">Other plugin</span>';excluded.after(own);
            document.addEventListener('change',()=>{window.documentChanges=(window.documentChanges||0)+1;});
            const {installDropdownBeautify}=await import('/src/dropdown-beautify.js');
            window.stopDropdown=installDropdownBeautify('st');
            return foreign instanceof Element;
        });
        assert.equal(foreign,false,'an iframe-created element keeps its creation realm after adoption');
        const activate=locator=>mobile?locator.tap():locator.click();
        const list=page.locator('#gr-global-dropdown-container');
        for (const id of ['adopted','inside-shadow','book-select','inside-dialog']){
            const select=page.locator('#'+id);
            if (id==='book-select') await page.locator('#book').evaluate(d=>d.showModal());
            if (id==='inside-dialog') await page.locator('#shadow-modal').evaluate(d=>d.showModal());
            if (id==='inside-shadow'&&!mobile){await select.focus();await page.keyboard.press('Enter');}
            else await activate(id==='book-select'?page.locator('#select2-book-select-container'):select);
            await list.waitFor({timeout:1400});
            await activate(list.locator('.gr-option[data-index="1"]'));
            await page.waitForFunction(key=>{
                const el=document.getElementById(key)||document.getElementById('shadow').shadowRoot.getElementById(key);
                return el.value==='Second';
            },id,{timeout:1400}).catch(error=>{throw new Error('Unable to choose '+id+' on '+(mobile?'touch':'mouse')+' / '+errors.join('; '),{cause:error});});
            assert.equal(await list.count(),0);
            if(id==='book-select')await page.locator('#book').evaluate(d=>d.close());
            if(id==='inside-dialog')await page.locator('#shadow-modal').evaluate(d=>d.close());
        }
        await activate(page.locator('#select2-other-select2-container'));assert.equal(await list.count(),0);
        await page.evaluate(()=>stopDropdown());
        assert.equal(await list.count(),0);assert.deepEqual(errors,[]);
        console.log('PASS',mobile?'touch':'mouse/keyboard','adopted, shadow, modal and chat lorebook selectors');
    }finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
    try{await check(browser,false);await check(browser,true);}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
