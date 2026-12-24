// Run after check.sh. Only a fresh, isolated local EgoLite profile receives the fixture.
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
// XZT-EGO-001 Use an isolated EgoLite profile, never the system browser profile.
const egoPath = process.env.EGO_LITE_PATH || '/Applications/ego lite.app/Contents/MacOS/ego lite';
if (!existsSync(egoPath)) throw Error('未找到 EgoLite，请检查 EGO_LITE_PATH');
const server = createServer((req,res) => {
  const path = req.url.slice(1).split('?')[0];
  if (!/^(dev|src|src\/assets\/fonts|fixtures\/refs)\/[a-zA-Z0-9_.-]+$/.test(path)) return res.writeHead(404).end();
  const types = {woff2:'font/woff2',js:'text/javascript',css:'text/css',html:'text/html; charset=utf-8',png:'image/png',jpg:'image/jpeg'};
  try {
    const bytes = readFileSync(path);
    res.writeHead(200,{'Content-Type':types[path.split('.').pop()]}).end(bytes);
  } catch { res.writeHead(404).end(); }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const profile = mkdtempSync(join(tmpdir(), 'card-review-'));
const browser = spawn(egoPath, [
  '--headless=new', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-sync', '--remote-debugging-pipe', 'about:blank'
], { stdio: ['ignore','ignore','ignore','pipe','pipe'] });
const pending = new Map();
let seq = 0, sessionId, buffer = '';
browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  const parts = (buffer + chunk).split('\0');
  buffer = parts.pop();
  for (const part of parts) {
    const msg = JSON.parse(part);
    if (pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});
function command(method, params = {}) {
  return new Promise((done, fail) => {
    const id = ++seq;
    const timer = setTimeout(() => fail(Error(method + ' timeout')), 15000);
    pending.set(id, msg => {
      clearTimeout(timer);
      if (msg.error) fail(Error(msg.error.message));
      else done(msg.result);
    });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}
async function evaluate(expression) {
  const r = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description);
  return r.result.value;
}
async function until(expression) {
  for (let i = 0; i < 210; i++) {
    if (await evaluate(expression)) return;
    await wait(40);
  }
  throw Error(expression + ' timeout: ' + await evaluate('document.body.innerText'));
}
async function open(file) {
  const url = file.startsWith('dev/') ? 'http://127.0.0.1:'+server.address().port+'/'+file : pathToFileURL(resolve(file)).href;
  await command('Page.navigate', { url });
  await until('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete"');
}
const size = (width, height) => command('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 1 });
async function click(id) {
  await evaluate('document.getElementById("' + id + '").click()');
  if (id==='back') await until('result.hidden && !editor.hidden && !generate.disabled');
}
const fill = text => evaluate('document.querySelector("textarea").value = ' + JSON.stringify(text) + ';document.querySelector("textarea").dispatchEvent(new Event("input"))');
try {
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  sessionId = (await command('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const unpacked = join(profile, 'unpacked');
  execFileSync('unzip', ['-q', 'xiaozhitiao.zip', '-d', unpacked]);
  const entry = join(unpacked, 'index.html');
  await size(360, 800);
  await command('Emulation.setScriptExecutionDisabled', { value: true });
  await command('Page.navigate', { url: pathToFileURL(entry).href });
  await wait(400);
  const tree = await command('DOM.getDocument');
  const { outerHTML } = await command('DOM.getOuterHTML', { nodeId: tree.root.nodeId });
  assert.match(outerHTML, /小纸条/);
  assert.match(outerHTML, /id="generate" disabled/);
  const { nodeId } = await command('DOM.querySelector', { nodeId: tree.root.nodeId, selector: 'h1' });
  assert.ok((await command('DOM.getBoxModel', { nodeId })).model.height > 0);
  await command('Emulation.setScriptExecutionDisabled', { value: false });
  await command("Page.navigate", { url: "about:blank" });
  await until("location.href === 'about:blank'");
  await open(entry);
  await until('!document.querySelector("#generate").disabled');
  await fill('正文');
  await click('generate');
  await until('!result.hidden && !save.disabled');
  assert.ok(await evaluate('document.fonts.check("700 44px NoteSerif") && document.fonts.check("500 44px NoteSerif")'));
  for (const id of ['save', 'post']) {
    await click(id);
    await until('!save.disabled');
    assert.equal(await evaluate('document.querySelector("#status").textContent'), '请在小红书 App 内使用');
  }
  assert.ok(await evaluate('dots.children.length===1 && dots.firstChild.className==="current" && count.textContent==="第 1 页，共 1 页"'));
  await size(390,844);
  await open('dev/index.dev.html');
  const raw = readFileSync('fixtures/sample_long.md','utf8');
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
  const dir = '_review/v1.5/';
  mkdirSync(dir,{recursive:true});
  async function shot(file) {
    await wait(120);
    const snapshot = await command('Page.captureScreenshot',{format:'png'});
    writeFileSync(dir+file+'.png',Buffer.from(snapshot.data,'base64'));
  }
  await command('Emulation.setTouchEmulationEnabled',{enabled:true});
  async function swipe(from,to) {
    for (let i=0;i<=10;i++) {
      const type = i ? 'touchMove' : 'touchStart';
      await command('Input.dispatchTouchEvent',{type,touchPoints:[{x:from+(to-from)*i/10,y:380+i*3}]});
      await wait(20);
    }
    await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await wait(700);
    console.log(await evaluate('({left:document.getElementById("viewport").scrollLeft,width:document.getElementById("viewport").scrollWidth,page:count.textContent})'));
  }
  async function checkPager() {
    const left = () => evaluate('document.getElementById("viewport").scrollLeft');
    async function check(x) {
      await wait(370);
      assert.equal(await left(), x, 'pager should settle at ' + x);
    }
    async function drag(dx, steps, interval) {
      const start = dx > 0 ? 270 : 95;
      for (let i=0; i<=steps; i++) {
        await command('Input.dispatchTouchEvent', {
          type:i ? 'touchMove' : 'touchStart',
          touchPoints:[{x:start-dx*i/steps, y:320+i}]
        });
        if (i<steps) await wait(interval);
      }
      await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await drag(100,10,38);
    await check(390);
    await drag(-55,3,16);
    await check(0);
    await drag(40,8,43);
    await check(0);
    await click('readerToggle');
    await wait(210);
    await drag(100,8,40);
    await check(390);
    assert.ok(await evaluate('!readerPanel.hidden'));
    await command('Input.dispatchMouseEvent',{type:'mousePressed',x:80,y:310,button:'left',clickCount:1,buttons:1});
    for (let i=1; i<=8; i++) await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:80+i*22,y:310,button:'left',buttons:1});
    await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:256,y:310,button:'left',clickCount:1});
    await check(0);
    assert.ok(await evaluate('!readerPanel.hidden'));
    for (let i=0; i<5; i++) await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:200,y:310,deltaX:25,deltaY:0});
    await check(390);
    assert.ok(await evaluate('!readerPanel.hidden'));
    await click('viewport');
    assert.ok(await evaluate('readerPanel.hidden'));
    await drag(-120,8,30);
    await check(0);
    console.log('Touch, mouse, wheel and panel swipe PASS');
  }
  const summaries = {};
  // XZT-EDIT-001: use one textarea, including with a reduced keyboard viewport.
  await size(320,568);
  await fill('在河边停一会儿。\n'.repeat(65));
  await evaluate('source.scrollTop=source.scrollHeight-source.clientHeight-100;window.nearEnd=source.scrollTop');
  await click('expandText');
  await wait(360);
  await click('finishText');
  await wait(360);
  assert.ok(await evaluate('Math.abs(source.scrollTop-nearEnd)<=1'));
  await click('expandText');
  await wait(250);
  await evaluate('source.scrollTop=560');
  await wait(100);
  await evaluate('source.scrollTop=source.scrollHeight');
  await wait(120);
  await click('finishText');
  await wait(360);
  assert.ok(await evaluate('source.scrollHeight-source.clientHeight-source.scrollTop<=2'));
  await fill(body.repeat(3));
  await evaluate('window.originalSource=source;source.setSelectionRange(300,304);source.scrollTop=240');
  await until('Number(getComputedStyle(scrollThumb).opacity)>0 && scrollThumb.offsetWidth===3');
  await wait(1100);
  assert.equal(await evaluate('getComputedStyle(scrollThumb).opacity'),'0');
  await click('expandText');
  assert.ok(await evaluate('composer.getAnimations().some(a=>a.effect.getTiming().duration===280)'));
  assert.ok(await evaluate('source===originalSource && document.activeElement===source && source.selectionStart===300 && source.selectionEnd===304 && source.scrollTop===240'));
  await size(320,300);
  await until('composer.getBoundingClientRect().height<=301');
  await evaluate('source.setRangeText("改写",300,304,"end");source.dispatchEvent(new Event("input"));source.scrollTop=350');
  await click('finishText');
  assert.ok(await evaluate('composer.getAnimations().some(a=>a.effect.getTiming().duration===280)'));
  await size(320,568);
  await wait(400);
  assert.ok(await evaluate('source.value.slice(300,302)==="改写" && source.selectionEnd===302 && source.scrollTop===350 && finishText.hidden'));
  await evaluate('source.setSelectionRange(source.value.length-2,source.value.length);source.scrollTop=source.scrollHeight');
  await click('expandText');
  await size(320,295);
  await until('composer.offsetHeight<=296');
  const bottomPinned = 'source.scrollHeight-source.scrollTop-source.clientHeight<=2';
  assert.ok(await evaluate(bottomPinned));
  await evaluate('source.setRangeText("末",source.value.length-2,source.value.length,"end")');
  await size(320,568);
  await until('composer.offsetHeight>=565');
  await click('finishText');
  await wait(360);
  assert.ok(await evaluate(bottomPinned+' && source.value.endsWith("末")'));
  await size(390,844);
  await fill('在河边停一会儿。\n'.repeat(18));
  await evaluate('source.setSelectionRange(source.value.length-2,source.value.length);source.scrollTop=source.scrollHeight;window.lineWidth=source.clientWidth');
  await click('expandText');
  await until('source.clientWidth===lineWidth && source.scrollHeight===source.clientHeight');
  await click('finishText');
  await wait(360);
  assert.ok(await evaluate(bottomPinned+' && source.scrollTop>0'));
  await fill(body);
  await click('generate');
  await until('result.getAnimations().some(a=>a.effect.getTiming().duration===280)');
  await until('!result.hidden && !save.disabled');
  assert.ok(await evaluate('!previewThemes.offsetHeight && !fontSizes.offsetHeight'));
  await click('readerToggle');
  assert.ok(await evaluate('previewThemes.offsetHeight && fontSizes.offsetHeight && !outputActions.offsetHeight && [...themes.children].every((b,i)=>b.innerHTML===previewThemes.children[i].innerHTML)'));
  assert.ok(await evaluate('document.getElementById("size-medium").getAttribute("aria-pressed")==="true" && fontSizes.children.length===3'));
  await click('size-small');
  await until('!save.disabled');
  await evaluate('previewThemes.lastChild.click()');
  await until('!save.disabled && previewThemes.lastChild.getAttribute("aria-pressed")==="true"');
  await click('size-medium');
  await until('!save.disabled && previewThemes.lastChild.getAttribute("aria-pressed")==="true" && document.getElementById("size-medium").getAttribute("aria-pressed")==="true"');
  assert.ok(await evaluate('!readerPanel.hidden && outputActions.hidden'));
  await click('viewport');
  assert.ok(await evaluate('!previewThemes.offsetHeight && !fontSizes.offsetHeight'));
  await evaluate('back.click()');
  await until('result.getAnimations().some(a=>a.effect.getTiming().duration===240)');
  await until('result.hidden && !editor.hidden');
  assert.equal(await evaluate('source.value'),body);
  console.log('Scroll thumb, edit, forward and back motion PASS');
  // XZT-KEYBOARD-001 / XZT-CAPSULE-001 / XZT-EDIT-002
  await size(390,844);
  await open('dev/index.dev.html?capsule=1');
  await fill('在河边停一会儿，看水。\n'.repeat(40));
  const layout = `JSON.stringify([composer,themes,generate,crane].map(n=>{const r=n.getBoundingClientRect();return [r.top,r.height]}))`;
  await until('document.documentElement.classList.contains("capsule")');
  const middle = sel => evaluate(`(r=>Math.round((r.top+r.bottom)/2))(document.querySelector('${sel}').getBoundingClientRect())`);
  assert.equal(await middle('h1'),67);
  await shot('capsule_home');
  const still = await evaluate(layout);
  for (const id of ['source','nickname']) {
    if (id==='nickname') await evaluate('authorToggle.checked||authorToggle.click()');
    const before = await evaluate(layout);
    if (id==='source') assert.equal(before,still);
    await evaluate(id+'.focus({preventScroll:true})');
    await size(390,510);
    await wait(120);
    assert.equal(await evaluate(layout),before,id+' keyboard must not move the page');
    await evaluate(id+'.blur()');
    await size(390,844);
    await wait(120);
    assert.equal(await evaluate(layout),before);
  }
  await evaluate('authorToggle.click();source.scrollTop=60');
  const textTop = 'source.getBoundingClientRect().top-source.scrollTop';
  for (const id of ['expandText','finishText']) {
    const from = await evaluate(textTop);
    await evaluate(`${id}.click();window.held=[composer,source,finishText.parentNode].flatMap(n=>n.getAnimations()).filter(a=>a.effect.getTiming().duration===280);held.forEach(a=>{a.pause();a.currentTime=0})`);
    assert.ok(Math.abs(await evaluate(textTop)-from)<1.5,id+' text must start where it was');
    assert.equal(await evaluate('getComputedStyle(composer).opacity+getComputedStyle(source).opacity'),'11');
    for (const at of [40,90,160]) {
      await evaluate('held.forEach(a=>{a.currentTime='+at+'})');
      await shot('morph_'+id+'_'+at);
    }
    await evaluate('held.forEach(a=>{a.currentTime=279.9})');
    const last = await evaluate(textTop);
    await evaluate('held.forEach(a=>a.play())');
    await until('!document.body.classList.contains("morphing")');
    assert.ok(Math.abs(await evaluate(textTop)-last)<1.5,id+' text must not jump at the end');
    if (id==='expandText') {
      assert.equal(await middle('#finishText'),67);
      assert.ok(await evaluate('finishText.getBoundingClientRect().right<=291'));
      await shot('capsule_edit');
    }
  }
  assert.equal(await evaluate(layout),still);
  await click('generate');
  await until('!result.hidden && !save.disabled');
  await wait(320);
  assert.equal(await middle('#back'),67);
  assert.equal(await middle('.preview-title'),67);
  await shot('capsule_result');
  await click('back');
  console.log('Keyboard, capsule row and editor morph PASS');
  await evaluate('localStorage.clear()');
  await open('dev/index.dev.html');
  await fill('给未来的自己写一张纸条。\n\n记下今天路过的小巷，\n窗边的光，还有刚读完的那本书。\n下次翻到这一页，会想起什么？');
  await evaluate('document.fonts.ready.then(()=>true)');
  await shot('input');
  const icon = await evaluate(`(async()=>{
    const svg = document.querySelector('.mark').cloneNode(true);
    svg.setAttribute('width',400); svg.setAttribute('height',300);
    const img = new Image();
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode();
    const c=document.createElement('canvas'); c.width=c.height=512;
    const ctx=c.getContext('2d'); ctx.fillStyle='#f6f3ed'; ctx.fillRect(0,0,512,512);
    ctx.drawImage(img,56,106); return c.toDataURL();
  })()`);
  writeFileSync(dir+'icon_crane.png',Buffer.from(icon.split(',')[1],'base64'));
  await fill(body);
  await evaluate(`window.drawFonts=[];
    const originalDraw = CardEngine.draw;
    CardEngine.draw = (...args) => {
      window.drawCount = (window.drawCount || 0) + 1;
      return originalDraw(...args);
    };
    const paint=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(...args){
      if(this.canvas.width===1080) drawFonts.push([args[0],this.font]);
      return paint.apply(this,args);
    }`);
  await evaluate(`window.liveURLs = new Set();
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => {const url = create(blob); liveURLs.add(url); return url;};
    URL.revokeObjectURL = url => {liveURLs.delete(url); revoke(url);};
    new MutationObserver(() => {
      if (generate.hasAttribute('aria-busy')) window.startTime=performance.now();
      else window.loadingMs=performance.now()-startTime;
    }).observe(generate,{attributes:true,attributeFilter:['aria-busy']});`);
  await evaluate(`window.overview=document.createElement('canvas');
    overview.width=1800; overview.height=480;
    window.times={};
    for (const btn of [save,post]) new MutationObserver(()=>{
      if(btn.hasAttribute('aria-busy')) times[btn.id]=performance.now();
      else times[btn.id]=performance.now()-times[btn.id];
    }).observe(btn,{attributes:true,attributeFilter:['aria-busy']});`);
  for (const id of ['yuanfou','memo','easy','tempA','blacksun']) {
    await evaluate('window.drawCount=0;drawFonts.length=0;mock.saves.length=mock.notes.length=0;document.querySelector("[data-theme='+id+']").click()');
    assert.ok(await evaluate('drawCount===0 && track.children.length===0 && !generate.disabled && document.querySelector("[data-theme='+id+']").getAttribute("aria-pressed")==="true"'));
    await click('generate');
    if (id === 'yuanfou') await shot('loading');
    await until('!result.hidden && !save.disabled');
    const draws = await evaluate('drawCount');
    const texts = await evaluate('drawFonts');
    assert.ok(texts.length && texts.every(([t,f])=>t==='〈 备忘录'||f.includes('NoteSerif')));
    assert.ok(texts.every(([t])=>t==='〈 备忘录'||t==='•'||body.includes(t)),id+' unexpected text');
    await evaluate('overview.getContext("2d").drawImage(track.firstChild,'+Object.keys(summaries).length*360+',0,360,480)');
    assert.equal(draws, await evaluate('track.children.length'));
    if (id === 'yuanfou') {
      await shot('preview_1');
      const metrics = await evaluate(`({loadingMs, draws:drawCount, urls:liveURLs.size,
        left:track.firstChild.getBoundingClientRect().left, width:track.firstChild.clientWidth})`);
      assert.ok(metrics.loadingMs >= 400 && metrics.urls === draws);
      assert.equal(metrics.left,10);
      assert.equal(metrics.width,370);
      const evidence = await evaluate(`(async()=>{
        const samples = [];
        for(const [weight,variant,size] of [[500,'Medium',44],[700,'Bold',64]]) {
          const alias = new FontFace('Control'+weight,'url(../src/assets/fonts/NotoSerifSC-'+variant+'.subset.woff2)',{weight:String(weight)});
          document.fonts.add(await alias.load());
          const actual = drawFonts.find(([text,font])=>font.includes(size+'px') && font.includes('NoteSerif'))[1];
          const c=document.createElement('canvas');c.width=480;c.height=100;
          const ctx=c.getContext('2d');
          function pixels(font) {
            ctx.clearRect(0,0,480,100);ctx.font=font;ctx.fillText('数据口径问数',0,75);
            return c.toDataURL();
          }
          const raster = pixels(actual);
          samples.push({actual, matchesFile:raster===pixels(weight+' '+size+'px Control'+weight),
            differsFromFallback:raster!==pixels(actual.replace(/"?NoteSerif"?,[ ]*/,''))});
        }
        return samples;
      })()`);
      assert.ok(evidence.every(x=>x.matchesFile && x.differsFromFallback));
      console.log(evidence);
      await checkPager();
      await swipe(100,300);

      assert.ok(await evaluate('dots.children.length===track.children.length && dots.children[0].className==="current" && count.textContent==="第 1 页，共 "+track.children.length+" 页"'));
      await swipe(310,80);
      assert.ok(await evaluate('dots.children.length===track.children.length && dots.children[1].className==="current" && count.textContent==="第 2 页，共 "+track.children.length+" 页"'));
      await shot('preview_2');
      assert.ok(await evaluate('document.getElementById("viewport").scrollHeight===document.getElementById("viewport").clientHeight && document.getElementById("viewport").scrollLeft===390'));
      metrics.swipeDraws = await evaluate('drawCount') - draws;
      assert.equal(metrics.swipeDraws,0);
      assert.equal(await evaluate('track.children[1].getBoundingClientRect().left'),10);
      writeFileSync(dir+'swipe.json',JSON.stringify(metrics,null,2));
      console.log(metrics);
      await swipe(80,310);
      await evaluate('document.getElementById("viewport").scrollLeft=9999');
      await until('dots.lastChild.className==="current"');
      assert.equal(await evaluate('track.lastChild.getBoundingClientRect().left'),10);
      await swipe(268,160);
      assert.ok(await evaluate('track.lastChild.getBoundingClientRect().left===10 && !document.getElementById("viewport").style.transform'));
      await size(390,480);
      await until('track.lastChild.getBoundingClientRect().height<=document.getElementById("viewport").clientHeight');
      assert.ok(await evaluate('document.getElementById("viewport").scrollHeight===document.getElementById("viewport").clientHeight'));
      await size(390,844);
      await evaluate('document.getElementById("viewport").scrollLeft=0');
      await until('dots.firstChild.className==="current"');
    }
    await evaluate('document.querySelector("#save").click();document.querySelector("#save").click()');
    assert.ok(await evaluate('save.disabled && post.disabled && back.disabled && save.textContent==="保存中" && getComputedStyle(save,"::before").animationName==="spin"'));
    if (id==='yuanfou') await shot('save_loading');
    await until('!post.disabled');
    assert.ok(await evaluate('times.save>=400 && save.textContent==="保存到相册" && !back.disabled'));
    const count = await evaluate('mock.saves.length');
    if (id==='yuanfou') {
      assert.ok(await evaluate('!rewardSheet.inert && /^✓ 已保存 \\d+ 张$/.test(rewardTitle.textContent)'));
      await click('rewardLater');
    } else assert.equal(await evaluate('document.querySelector("#status").textContent'),'已保存 '+count+' 张');
    assert.equal(await evaluate('document.querySelector("#count").textContent'),'第 1 页，共 '+count+' 页');
    await click('post');
    assert.ok(await evaluate('save.disabled && post.disabled && back.disabled && post.textContent==="打开中" && getComputedStyle(post,"::before").animationName==="spin"'));
    await until('mock.notes.length === 1 && !post.disabled');
    assert.ok(await evaluate('times.post>=400 && post.textContent==="去发笔记" && !back.disabled'));
    const note = await evaluate('mock.notes[0]');
    assert.equal(note.pageType,'photo_publish');
    assert.equal(note.title,'周六去河边散步');
    assert.equal(note.mediaInfo.image_resources.length,count);
    assert.equal(await evaluate('drawCount'), draws);
    summaries[id] = { imageCount:count,title:note.title };
    for (let i=0;i<count;i++) {
      const data = await evaluate('mock.files[mock.saves['+i+'].filePath]');
      assert.ok(await evaluate('mock.files[mock.notes[0].mediaInfo.image_resources['+i+'].url]===mock.files[mock.saves['+i+'].filePath]'));
      const png = Buffer.from(data.split(',')[1],'base64');
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1080,1440]);
      if (!i || id==='yuanfou') writeFileSync(dir+id+'_page_'+(i+1)+'.png',png);
    }
    await click('back');
    assert.equal(await evaluate('liveURLs.size'),0);
    await evaluate('Object.keys(mock.files).forEach(k=>delete mock.files[k])');
  }
  // XZT-ENGINE-001 Compare actual mobile exports against desktop with the same
  // paper and no signature. Keep the regular phone-only check Python-free.
  if (process.argv.includes('--desktop')) {
    const out = join(profile, 'desktop');
    const count = Number(execFileSync('python3', ['-c', `
from pathlib import Path
import sys
from cli.yuanfou_note import renderer
renderer.theme.framed = True
opts = renderer.RenderOptions(author='', avatar='none', out_dir=Path(sys.argv[1]), prefix='sample')
print(renderer.render_markdown_file(Path('fixtures/sample_long.md'), opts)['page_count'])
`, out], {encoding:'utf8'}));
    assert.equal(count, summaries.yuanfou.imageCount);
    for (let page=1; page<=count; page++) {
      const phone = readFileSync(dir+'yuanfou_page_'+page+'.png');
      const desktop = readFileSync(join(out, 'sample_'+String(page).padStart(2,'0')+'.png'));
      assert.ok(phone.equals(desktop), '不同端的便签出图不一致，第 '+page+' 页');
    }
    console.log('Desktop parity PASS', count);
  }
  writeFileSync(dir+'themes.png',Buffer.from((await evaluate('overview.toDataURL()')).split(',')[1],'base64'));
  await evaluate('document.querySelector("[data-theme=yuanfou]").click()');
  for (const [name,text] of [
    ['short','愿你今天也能遇见好天气。'],
    ['medium','清晨出门时，巷口的早餐铺刚开门，蒸笼里的白雾慢慢散开。路边的桂花开了，风一吹，香气就跟着我走了一路。\n\n经过河边的时候，看见一只白鹭停在桥下。它安静地等着，直到水面上浮起一圈涟漪。\n\n我把这几分钟记了下来。下次再走这条路，也许能发现别的风景。']
  ]) {
    await fill(text);
    await evaluate('drawFonts.length=0');
    await click('generate');
    await until('!result.hidden && !save.disabled');
    assert.ok(await evaluate('track.children.length===1 && document.getElementById("viewport").scrollLeft===0'));
    const font = await evaluate('drawFonts.find(([t])=>t!=="河边小记")[1]');
    const size = Number(font.match(/([0-9.]+)px/)[1]);
    console.log(name,size);
    assert.equal(size,44);
    await click('save');
    await until('!save.disabled');
    const data = await evaluate('mock.files[mock.saves[mock.saves.length-1].filePath]');
    writeFileSync(dir+name+'.png',Buffer.from(data.split(',')[1],'base64'));
    await click('back');
  }
  await evaluate('document.fonts.load=async()=>{throw Error("font unavailable")}');
  for (const id of Object.keys(summaries)) {
    await fill('# 标题\n## 小标题\n正文\n- 列表\n> 引用');
    await evaluate('drawFonts.length=0;document.querySelector("[data-theme='+id+']").click()');
    await click('generate');
    await until('!result.hidden && !save.disabled');
    const fonts = new Map(await evaluate('drawFonts'));
    for (const t of ['标题','小标题','正文','列表','引用']) {
      const font = fonts.get(t);
      assert.ok(font.includes('Songti SC') && !font.includes('NoteSerif'));
      assert.match(font, t.endsWith('标题') ? /^(bold|700) / : /^500 /);
    }
    await click('back');
  }
  await open('dev/index.dev.html');
  await evaluate('HTMLCanvasElement.prototype.toBlob=undefined');
  await fill(body);
  await click('generate');
  await until('!result.hidden && !save.disabled');
  await click('save');
  await until('!document.querySelector("#save").disabled');
  await click('rewardLater');
  await evaluate('xhs.miniTool.saveImageToPhotosAlbum=async()=>{throw Error()}');
  await click('save');
  await until('document.querySelector("#status").textContent==="保存失败"');
  await click('back');
  await size(320,640);
  await fill(body.repeat(8));
  await click('generate');
  await until('!result.hidden && !save.disabled');
  assert.equal(await evaluate('document.documentElement.scrollWidth'),320);
  assert.ok(await evaluate('track.children.length>18 && post.disabled && !save.disabled'));
  await click('post');
  assert.equal(await evaluate('mock.notes.length'),0);
  // XZT-POST-018: no partial handoff, even after a successful local save.
  await open('dev/index.dev.html');
  for (const target of [18,19]) {
    const article = await evaluate(`(()=>{
      let text='';
      for (let n=0;n<600;n++){
        text+='散步日记\\n';
        const {blocks}=CardLayout.parse(text);
        if(CardLayout.fit(blocks,()=>100,CardThemes.yuanfou,{}).pages.length===${target}) return text;
      }
      throw Error('failed to construct boundary fixture');
    })()`);
    await fill(article);
    await click('generate');
    await until('!result.hidden && !save.disabled');
    assert.equal(await evaluate('track.children.length'),target);
    if (target===18) {
      await click('post');
      await until('mock.notes.length===1 && !post.disabled');
      assert.equal(await evaluate('mock.notes[0].mediaInfo.image_resources.length'),18);
      await click('back');
    } else {
      assert.ok(await evaluate('post.disabled && limitHint.offsetHeight>0 && limitHint.textContent.includes("19")'));
      await click('post');
      await click('save');
      await until('!save.disabled');
      assert.ok(await evaluate('post.disabled && mock.notes.length===1 && mock.saves.length===19'));
      if (await evaluate('!rewardSheet.inert')) await click('rewardLater');
      await click('readerToggle');
      await click('size-small');
      await until('!post.disabled && !save.disabled && track.children.length<=18');
      assert.ok(await evaluate('!limitHint.offsetHeight'));
    }
  }
  // XZT-PREVIEW-001: burst changes, rollback, and exact PNG handoff.
  await open('dev/index.dev.html');
  await fill(body);
  await click('generate');
  await until('!result.hidden && !save.disabled');
  assert.ok(await evaluate(`(()=>{
    const choose=id=>document.querySelector('#previewThemes [data-style='+id+']').click();
    readerToggle.click();choose('memo');
    document.getElementById('size-small').click();
    choose('easy');
    document.getElementById('size-large').click();
    return save.disabled && post.disabled;
  })()`));
  const selected = 'document.querySelector("#previewThemes [data-style=easy]").getAttribute("aria-pressed")==="true" && document.getElementById("size-large").getAttribute("aria-pressed")==="true"';
  await until('!save.disabled && '+selected);
  await shot('preview_large');
  await evaluate(`window.beforeImages=Array.from(track.children,img=>img.src);
    window.originalBlob=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(){window.failedRender=true;throw Error("injected")}`);
  await click('size-medium');
  await until('window.failedRender && !save.disabled');
  await evaluate('HTMLCanvasElement.prototype.toBlob=window.originalBlob');
  assert.ok(await evaluate(selected+' && !post.disabled && JSON.stringify(beforeImages)===JSON.stringify(Array.from(track.children,img=>img.src))'));
  await click('viewport');
  await click('post');
  await until('mock.notes.length===1 && !post.disabled');
  assert.ok(await evaluate(`(async()=>{
    const images=mock.notes[0].mediaInfo.image_resources;
    if(images.length!==track.children.length) return false;
    for(const [i,img] of Array.from(track.children).entries()){
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=reject;
        fetch(img.src).then(r=>r.blob()).then(b=>reader.readAsDataURL(b)).catch(reject);
      });
      if(data!==mock.files[images[i].url]) return false;
    }
    return true;
  })()`));
  await click('readerToggle');
  await click('size-medium');
  await until('!save.disabled && document.getElementById("size-medium").getAttribute("aria-pressed")==="true"');
  await open('dev/index.dev.html');
  await fill(body);
  await evaluate('document.fonts.load=()=>new Promise(()=>{});window.started=performance.now()');
  await click('generate');
  await until('!result.hidden && !save.disabled');
  const fontElapsed = await evaluate('performance.now()-started');
  assert.ok(fontElapsed >= 3000 && fontElapsed < 4000);
  console.log('document.fonts.load',fontElapsed,'ms');
  await open('dev/index.dev.html');
  await fill(body);
  await evaluate('xhs.miniTool.setStorage=()=>new Promise(()=>{});authorToggle.click();nickname.value="挂起测试";window.started=performance.now()');
  await click('generate');
  await until('!result.hidden && !save.disabled');
  const storageElapsed = await evaluate('performance.now()-started');
  assert.ok(storageElapsed < 2000);
  console.log('setStorage hung',storageElapsed,'ms');

  // 作者开关七态验收截图 -> _review/xzt-signature-1-0-1-r2/
  const sigDir = '_review/xzt-signature-1-0-1-r2/';
  mkdirSync(sigDir,{recursive:true});
  async function shotSig(file) {
    await wait(120);
    const snapshot = await command('Page.captureScreenshot',{format:'png'});
    writeFileSync(sigDir+file+'.png',Buffer.from(snapshot.data,'base64'));
  }
  async function saveFirstPage(file) {
    await evaluate('mock.saves.length=0');
    await click('save');
    await until('mock.saves.length > 0 && !save.disabled');
    if (await evaluate('!rewardSheet.inert')) await click('rewardLater');
    const data = await evaluate('mock.files[mock.saves[0].filePath]');
    writeFileSync(sigDir+file+'.png',Buffer.from(data.split(',')[1],'base64'));
  }
  await size(390,844);
  await open('dev/index.dev.html');
  await evaluate('localStorage.clear()');
  await open('dev/index.dev.html');
  await until('!generate.disabled');
  await evaluate('document.fonts.ready.then(()=>true)');
  await fill(body);
  assert.ok(await evaluate('!authorToggle.checked && authorFields.hidden && nickname.value==="" && portrait.hidden'));
  await shotSig('01-first-visit-off');

  await click('authorToggle');
  await until('authorToggle.checked && !authorFields.hidden && localStorage.getItem("signature") === JSON.stringify({enabled:true,name:"",avatar:""})');
  await evaluate('nickname.value="河边小记";nickname.dispatchEvent(new Event("input"))');
  await click('generate');
  await until('!result.hidden && !save.disabled');
  await until('localStorage.getItem("signature") === JSON.stringify({enabled:true,name:"河边小记",avatar:""})');
  await saveFirstPage('03-card-name-only');
  await click('back');

  const sigDoc = await command('DOM.getDocument');
  const photoNode = await command('DOM.querySelector', { nodeId: sigDoc.root.nodeId, selector: '#photo' });
  await command('DOM.setFileInputFiles', { nodeId: photoNode.nodeId, files: [resolve('fixtures/refs/mock_avatar.jpg')] });
  await until('!portrait.hidden && portrait.src.startsWith("data:image/jpeg;base64,")');
  const avatarLen = await evaluate('portrait.src.length');
  assert.ok(avatarLen <= 20*1024, 'avatar data URL should be <= 20KB, got ' + avatarLen);
  await shotSig('02-on-filled');

  await click('generate');
  await until('!result.hidden && !save.disabled');
  await until('(()=>{const s=JSON.parse(localStorage.getItem("signature")||"{}");return s.enabled===true && s.name==="河边小记" && s.avatar.startsWith("data:image/jpeg;base64,");})()');
  await saveFirstPage('04-card-name-and-avatar');

  await open('dev/index.dev.html');
  await until('authorToggle.checked && !authorFields.hidden && nickname.value==="河边小记" && !portrait.hidden && portrait.src.startsWith("data:image/jpeg;base64,")');
  await evaluate('document.fonts.ready.then(()=>true)');
  await fill(body);
  await shotSig('05-restored-on');

  await click('authorToggle');
  await until('!authorToggle.checked && authorFields.hidden && nickname.value==="河边小记" && !portrait.hidden');
  await until('(()=>{const s=JSON.parse(localStorage.getItem("signature")||"{}");return s.enabled===false && s.name==="河边小记" && s.avatar.startsWith("data:image/jpeg;base64,");})()');
  await click('generate');
  await until('!result.hidden && !save.disabled');
  await saveFirstPage('06-card-switch-off');
  await click('back');

  await click('authorToggle');
  await until('authorToggle.checked && !authorFields.hidden && nickname.value==="河边小记" && !portrait.hidden && portrait.src.startsWith("data:image/jpeg;base64,")');
  await until('(()=>{const s=JSON.parse(localStorage.getItem("signature")||"{}");return s.enabled===true && s.name==="河边小记" && s.avatar.startsWith("data:image/jpeg;base64,");})()');
  await shotSig('07-reopened-preserved');

  const rewardDir = '_review/xzt-1-0-2-r2/';
  mkdirSync(rewardDir,{recursive:true});
  async function shotReward(file) {
    await wait(300);
    const snapshot = await command('Page.captureScreenshot',{format:'png'});
    writeFileSync(rewardDir+file+'.png',Buffer.from(snapshot.data,'base64'));
  }
  await evaluate('localStorage.clear()');
  for (const variant of ['plain','paper','legacy']) {
    const legacy = variant === 'legacy';
    await size(390,844);
    await open('dev/index.dev.html?buildVersion='+(legacy ? 9532999 : 9533000));
    await fill(body);
    await click('generate');
    await until('!result.hidden && !save.disabled');
    assert.ok(await evaluate('rewardSheet.dataset.variant==="paper" && getComputedStyle(rewardSheet).visibility==="hidden"'));
    for (const width of [320,390]) {
      await size(width,844);
      assert.ok(await evaluate(`(()=>{
        const tip=document.querySelector("#result .follow-tip"), r=tip.getBoundingClientRect();
        const t=document.querySelector('.preview-title').getBoundingClientRect();
        return Math.abs(r.left+r.right-innerWidth)<1.5 && Math.abs(t.left+t.right-innerWidth)<1.5 && r.top>=back.getBoundingClientRect().bottom-1 &&
          r.height<=32 && r.width>0 && getComputedStyle(tip).fontSize==="13px" &&
          tip.textContent==="♥ 点右上角 ··· 关注作者" && tip.tabIndex===-1;
      })()`));
    }
    if (variant==='plain') {
      await shotReward('01-follow');
      await evaluate('rewardSheet.dataset.variant="plain"');
    }
    await click('save');
    await until('mock.saves.length===track.children.length && !save.disabled');
    assert.equal(await evaluate('mock.rewards.length'),0);
    if (legacy) {
      assert.ok(await evaluate('getComputedStyle(rewardSheet).visibility==="hidden" && document.getElementById("status").textContent==="已保存 "+mock.saves.length+" 张"'));
      await shotReward('04-legacy');
      continue;
    }
    await until('rewardSheet.getAttribute("aria-hidden")==="false" && document.activeElement===rewardSheet');
    await shotReward(variant==='plain' ? '02-plain' : '03-paper');
    assert.ok(await evaluate(`(()=>{
      const card=document.querySelector(".reward-card"), rect=card.getBoundingClientRect();
      return result.inert && rect.bottom===innerHeight && card.scrollHeight===card.clientHeight &&
        rewardMark.querySelector("svg").clientWidth===44 &&
        getComputedStyle(rewardTitle).fontFamily.includes("NoteSerif")===${variant==='paper'};
    })()`));
    if (variant==='plain') {
      await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:140,y:180}]});
      await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      await click('reward');
      await until('mock.rewards.length===1 && !reward.disabled');
      assert.equal(await evaluate('mock.rewards[0].argCount'),0);
    }
    await until('getComputedStyle(rewardSheet).visibility==="hidden" && !result.inert');
    await click('save');
    await until('!save.disabled');
    assert.equal(await evaluate('getComputedStyle(rewardSheet).visibility'),'hidden');
  }
  console.log((await command('Browser.getVersion')).product, summaries, 'static, touch, overflow, author-switch 7-state, xzt-1-0-2-r2 follow/plain/paper/legacy PASS');
} finally {
  server.close();
  if (browser.exitCode === null) {
    const closed = once(browser, 'close');
    browser.kill();
    await closed;
  }
  rmSync(profile, { recursive:true, force:true, maxRetries:3 });
}
