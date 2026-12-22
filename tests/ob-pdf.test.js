'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {input,preferences}=require('../obsidian/support');
const {compose}=require('../obsidian/render');
const {pdfStream}=require('../src/pdf');
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),getImageData:()=>({data:[255,255,255,255]}),measureText:s=>({width:s.length*40})},{get:(o,k)=>o[k]||(()=>{})});
const doc={createElement:()=>({getContext:()=>ctx})};
const raw='- [看后文](#第二%20章)\n- [[#第二 章|跳转]]\n## 第一章\n'+'长文\n'.repeat(60)+'## 第二 章\n### 子标题\n内容';
const options={mode:'pages',pdf:true};
async function bytes(model){
  const chunks=[];
  for await(const chunk of pdfStream(model,()=>Buffer.from([255,216,255,217])))chunks.push(chunk);
  return Buffer.concat(chunks).toString('latin1');
}
test('whole note: same pagination, real anchors, hierarchy and optional credit',async()=>{
  const src=input(raw);
  for(const ratio of ['1:1','3:4','9:16','4:3','16:9','2.35:1']){
    const m=compose(doc,src,{...options,ratio});
    assert.equal(m.count,compose(doc,src,{mode:'pages',ratio}).count);
    assert.deepEqual(m.nav.headings.map(h=>h.title),['第一章','第二 章','子标题']);
    assert.equal(m.nav.links.length,2);
    // On a wide page the following subsection may move to a later page.
    assert.ok(m.nav.links.every(l=>l.target===m.nav.headings[1]));
    if(['1:1','3:4','9:16'].includes(ratio))assert.ok(m.nav.links.every(l=>l.target.page===m.count-1));
    const file=await bytes(m);
    assert.ok(file.startsWith('%PDF-'));
    assert.equal((file.match(/\/Subtype \/Link/g)||[]).length,2);
    assert.ok(!file.includes('/URI'));
    assert.equal((await bytes(compose(doc,src,{...options,ratio,pdfCredit:true}))).split('/S /URI').length,2);
  }
});
test('selection, duplicate headings, missing targets and private comments',async()=>{
  const src=input(raw,[{from:0,to:raw.length}]);
  assert.equal(compose(doc,src,options).nav.headings.length,0);
  const m=compose(doc,input(raw+'\n## 第二 章\n%%## 私人%%\n[未找到](#no)'),options);
  assert.equal(m.nav.links.length,0);
  assert.equal(m.nav.headings.length,4);
  assert.equal(preferences({}).pdfCredit,false);
});

test('anchor positions survive comments, tables and multiline quotes; ignore fenced links',()=>{
  const text=['%%hidden','inside%%','> a','> b','|a|b|','|---|---|','|x|y|','```','[a](#标题)','```','- [[#标题|读这里]]','## 标题'].join('\n');
  const m=compose(doc,input(text),options);
  assert.equal(m.nav.links.length,1);
  assert.equal(m.nav.links[0].target.title,'标题');
  assert.equal(compose(doc,input(text),{...options,mode:'long'}).nav,null);
});

test('failed PDF stream leaves no partial file and never overwrites a previous delivery',async t=>{
  const {exportPages}=require('../obsidian/support');
  const fs=require('node:fs/promises'),path=require('node:path');
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'xzt-pdf-'));
  t.after(()=>fs.rm(dir,{force:true,recursive:true}));
  const m=compose(doc,input(raw),options);
  const save=fn=>exportPages(dir,'册子',1,()=>pdfStream(m,fn),{flat:true,format:'pdf'});
  await save(()=>Buffer.from('jpg'));
  const files=await fs.readdir(dir);
  assert.match(files[0],/\.pdf$/);
  await assert.rejects(save(i=>{if(i)throw Error('encode');return Buffer.from('jpg');}),/encode/);
  assert.deepEqual(await fs.readdir(dir),files);
});

test('all themes: credit is opt-in, last page only and does not change pagination',()=>{
  const calls=[];
  ctx.fillText=s=>calls.push(s);
  for(const theme of [...Object.keys(require('../src/themes')),'custom']){
    const prefs={...options,theme,custom:{fontSize:33,padding:48},pageNumbers:true,author:{enabled:true,name:'author'}};
    const a=compose(doc,input(raw),prefs);
    const b=compose(doc,input(raw),{...prefs,pdfCredit:true});
    assert.equal(a.count,b.count);
    for(const m of [a,b]){
      for(let i=0;i<m.count;i++){
        calls.length=0;
        m.draw(i);
        assert.equal(calls.includes('由小纸条排版生成'),m===b&&i===b.count-1);
      }
    }
  }
});
