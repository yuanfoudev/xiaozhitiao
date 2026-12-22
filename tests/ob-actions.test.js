'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const path=require('node:path');
const {setLanguage}=require('../obsidian/i18n');

function pluginFor(language,view) {
  // Exercise the actual registrations without invoking the OS clipboard.
  const entry=path.resolve(__dirname,'../obsidian/main.js');
  const local=createRequire(entry);
  const commands=[],seen=[];
  const api={Plugin:class {}, Modal:class {},getLanguage:()=>language,addIcon(){}};
  const mod={};
  vm.runInNewContext(fs.readFileSync(entry,'utf8'),{module:mod,require(id){
    if(id==='obsidian')return api;
    if(id==='electron'||id==='./assets')return {};
    if(id==='./settings')return {PreferencesTab:class {}};
    return local(id);
  }});
  const p=new mod.exports();
  Object.assign(p,{app:{loadLocalStorage(){},workspace:{getActiveViewOfType:()=>view,on(_,cb){p.menu=cb;}}},
    loadData:()=>({quick:false}),addSettingTab(){},registerEvent(){},addCommand(c){commands.push(c);},
    addRibbonIcon(_,label,fn){p.ribbon=fn;},async present(source,mode){seen.push([source.text,mode]);}});
  return {p,commands,seen};
}

for(const language of ['zh-CN','en','fr']){
  test('three actions, exact scope and captured text: '+language,async t=>{
    t.after(()=>setLanguage('zh'));
    const raw='首行\n显示水印\n尾行';
    let selected=true;
    const editor={getValue:()=>raw,somethingSelected:()=>selected,listSelections:()=>[{anchor:3,head:7}],posToOffset:n=>n};
    const view={editor,file:{basename:'标题'},getMode:()=>'source'};
    const {p,commands,seen}=pluginFor(language,view);
    await p.onload();
    const [note,copy]=commands;
    const names=language==='zh-CN'?['导出全部内容为图片或 PDF…','导出选中内容为图片','导出选中内容为 PDF…']:['Export entire note as images or PDF…','Copy selection as image','Export selection as PDF…'];
    assert.deepEqual(commands.map(c=>c.name),names);
    const items=[];
    const menu={addItem(fn){const i={setTitle(n){this.name=n;return this;},setIcon(){return this;},onClick(cb){this.click=cb;}};fn(i);items.push(i);}};
    p.menu(menu,editor,view);
    assert.deepEqual(items.map(i=>i.name),[names[1],names[2],names[0]]);
    assert.equal(copy.checkCallback(true),true);
    copy.checkCallback(false);note.checkCallback(false);p.ribbon();
    selected=false;
    assert.equal(copy.checkCallback(false),false);
    await items[0].click();await items[1].click();await items[2].click();
    assert.deepEqual(seen,[['显示水印','copy'],[raw,'note'],[raw,'note'],['显示水印','copy'],['显示水印','pdf'],[raw,'note']]);
    items.length=0;p.menu(menu,editor,view);
    assert.deepEqual(items.map(i=>i.name),[names[0]]);
    await assert.rejects(p.run(view,'copy'),language==='zh-CN'?/选中/:/Select text/);
  });
}
