// Run against the local static site with Playwright available on NODE_PATH.
// No network images are fetched. The fixture is served inside the test browser.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base='http://127.0.0.1:8743/editor/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:['--hide-scrollbars']});
  try{
    const p=await browser.newPage({viewport:{width:1360,height:800}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(5000);
    let requests=0,fail=false;
    let release;
    const gate=new Promise(resolve=>{release=resolve});
    await p.route('https://**/*',async route=>{
      requests++;
      assert(!route.request().headers().referer);
      if(fail)return route.abort();
      await gate;
      return route.fulfill({path:path.join(__dirname,'../site/assets/crane.webp'),
        headers:{'access-control-allow-origin':'*'}});
    });
    await p.goto(base);
    await p.waitForSelector('#save:enabled');
    const measure=()=>p.evaluate(()=>['textarea','#stage','.panel','#themes button','#save','#page'].map(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect();
      return [r.x,r.y,r.width,r.height,el.clientWidth];
    }));
    async function text(value){
      await p.fill('#input',value);
      await p.waitForSelector('#save:enabled');
    }
    await text('Short');
    const initial=await measure();
    await text('Line\n'.repeat(60));
    assert(await p.$eval('#input',el=>el.scrollHeight>el.clientHeight));
    assert.deepEqual(await measure(),initial);
    await p.click('[data-value=long]');
    assert(await p.$eval('#stage',el=>el.scrollHeight>el.clientHeight));
    await p.click('[data-value=pages]');
    await text('Short');
    assert.deepEqual(await measure(),initial);
    await p.fill('#input','# Test\n\n![](https://test.invalid/image)\n\n## End');
    await p.waitForFunction(()=>document.querySelector('#media').hidden&&document.querySelector('#save').disabled);
    await p.waitForTimeout(350);
    assert.equal(requests,1);
    assert(await p.isHidden('#media'));
    await p.fill('#input','# Updated\n\n![](https://test.invalid/image)\n\n## End');
    await p.click('#size button:last-child');
    assert.equal(requests,1);
    release();
    await p.waitForSelector('#save:enabled');
    await text('# Updated\n\n![](https://test.invalid/image)\n\n## End 2');
    assert(await p.isHidden('#media'));
    for(const type of ['jpg','pdf']){
      await p.click('[data-value='+type+']');
      const promise=p.waitForEvent('download');
      await p.click('#save');
      const download=await promise;
      const data=require('node:fs').readFileSync(await download.path());
      if(type==='pdf'){
        assert(data.toString('latin1').startsWith('%PDF-'));
        assert(data.includes('/Outlines'));
      }else assert.equal(data.readUInt16BE(0),0xffd8);
    }
    assert.equal(requests,1);
    fail=true;
    await p.fill('#input','![](https://test.invalid/other)');
    await p.waitForSelector('#load');
    assert(await p.isDisabled('#save'));
    await p.click('#themes button:nth-child(2)');
    assert.equal(requests,2);
    fail=false;
    await p.click('#load');
    await p.waitForSelector('#save:enabled');
    assert.equal(requests,3);
    assert(await p.isHidden('#media'));
    await p.fill('#input','![](https://ibb.co/test)');
    await p.waitForSelector('#replace');
    assert.equal(requests,3);
    assert.deepEqual(errors,[]);
    console.log('Editor checks passed');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
