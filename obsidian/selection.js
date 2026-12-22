'use strict';
const {t}=require('./i18n');
const {input}=require('./support');

// XZT-OB-006 Read once while the editor still owns the selection. The menu
// callback receives only the sanitized excerpt, never a live editor range.
function snapshot(view,mode,editor=view?.editor) {
  if (!view?.file) throw Error(t('请先打开一篇 Markdown 笔记'));
  const editing=view.getMode()==='source';
  const raw=editing?editor.getValue():view.getViewData();
  let ranges;
  if(mode!=='note'){
    if(editing && editor.somethingSelected()){
      ranges=editor.listSelections().map(({anchor,head})=>{
        const a=editor.posToOffset(anchor),b=editor.posToOffset(head);
        return {from:Math.min(a,b),to:Math.max(a,b)};
      }).filter(r=>r.from<r.to).sort((a,b)=>a.from-b.from);
    } else if(!editing) {
      const root=view.containerEl;
      const sel=root.ownerDocument.getSelection();
      if(sel && !sel.isCollapsed && root.contains(sel.anchorNode) && root.contains(sel.focusNode)){
        return {...input(sel.toString()),selection:true,title:t('小纸条选段')};
      }
    }
    if(!ranges && (mode==='selection'||mode==='copy')) ranges=[];
  }
  const source=input(raw,ranges,view.file.path);
  // Limit reuse to already loaded images from this view and this snapshot.
  const targets=source.attachments?.filter(a=>/^https?:\/\//i.test(a.link));
  if(targets?.length && view.containerEl?.querySelectorAll){
    const loaded=new Map();
    for(const img of view.containerEl.querySelectorAll('img')){
      if(img.complete && img.naturalWidth)loaded.set(img.currentSrc,img);
    }
    for(const item of targets){
      try {item.element=loaded.get(new URL(item.link).href);}catch { /* malformed URL */ }
    }
  }
  source.title=source.selection?t('小纸条选段'):view.file.basename;
  return source;
}
function hasSelection(view) {
  if(!view?.file)return false;
  if(view.getMode()==='source')return !!view.editor?.somethingSelected();
  const root=view.containerEl, sel=root?.ownerDocument.getSelection();
  return !!(sel && !sel.isCollapsed && root.contains(sel.anchorNode) && root.contains(sel.focusNode));
}
module.exports={snapshot,hasSelection};
