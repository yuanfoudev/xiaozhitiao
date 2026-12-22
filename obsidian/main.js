'use strict';
const {t,setLanguage}=require('./i18n');
const { loadMathJax, getLanguage, Plugin, Setting, Modal, MarkdownView, Notice, setIcon, addIcon } = require('obsidian');
const { clipboard, nativeImage, shell } = require('electron');
const { homedir } = require('node:os');
const path = require('node:path');
const themes = require('../src/themes');
const ui = require('../src/controls');
const pager = require('../src/pager');
const {pdfStream}=require('../src/pdf');
const {compose} = require('./render');
const {loadImages,releaseImages}=require('./images');
const {PreferencesTab,authorFields,watermarkFields}=require('./settings');
const {snapshot,hasSelection}=require('./selection');
const assets = require('./assets');
const { pageRatios, checkDirectory, persistentPreferences, preferences, defaults, normalizeCustom, exportPages } = require('./support');

const directoryKey = 'xiaozhitiao:output-directory';
const outputDir = () => path.join(homedir(),'Downloads','小纸条');
const notify = error => new Notice(t('小纸条 · ')+t(error.message || error));
function action(parent, text, label, fn, cls='') {
  const b=parent.createEl('button',{cls,text,attr:{type:'button','aria-label':label}});
  b.onclick=fn;
  return b;
}
function iconButton(parent, icon, label, fn) {
  const b=action(parent,'',label,fn,'xzt-icon');
  setIcon(b,icon);
  return b;
}

async function avatar(doc,author) {
  if (!author.enabled || !author.avatar) return null;
  const image=doc.createElement('img');
  image.src=author.avatar;
  try { await image.decode(); } catch { throw Error(t('无法载入头像，请重新选择')); }
  return image;
}

function bytes(canvas,format='png') {
  return new Promise((resolve,reject)=>canvas.toBlob(async blob=>{
    try {
      if (!blob) throw Error(t('图片编码失败，请调小字号或选择分页'));
      resolve(Buffer.from(await blob.arrayBuffer()));
    } catch(e) {reject(e);}
  },format==='jpg'?'image/jpeg':'image/png',0.95));
}
async function copy(canvas) {
  const image=nativeImage.createFromBuffer(await bytes(canvas));
  if (image.isEmpty()) throw Error(t('无法复制此图片，请尝试保存或分页'));
  clipboard.writeImage(image);
  new Notice(t('图片已复制到剪贴板'));
}

// These static fragments are extracted from src/index.html at build time.
// Markdown and preferences are never used as markup.
function fragment(parent, key) {
  const doc=parent.ownerDocument;
  const parsed=new doc.defaultView.DOMParser().parseFromString(assets[key],'text/html');
  const el=doc.importNode(parsed.body.firstElementChild,true);
  for (const node of [el,...el.querySelectorAll('[id]')]) {
    if (!node.id) continue;
    node.classList.add('xzt-'+node.id);
    node.removeAttribute('id');
    node.removeAttribute('aria-controls');
  }
  parent.appendChild(el);
  return el;
}

class CardModal extends Modal {
  constructor(plugin, source, prefs) {
    super(plugin.app);
    this.plugin=plugin;
    this.source=source;
    this.prefs=persistentPreferences(prefs);
    this.index=0;
    this.request=0;
    this.scope.register([], 'Escape',()=>{
      this.close();
      return false;
    });
    for (const [key,step] of [['ArrowLeft',-1],['ArrowRight',1]]) {
      this.scope.register([],key,e=>{
        if (this.prefs.mode==='long' || e?.target?.matches?.('input,select')) return;
        this.step(step);
        return false;
      });
    }
  }
  onOpen() {
    this.modalEl.addClass('xzt-modal');
    if(t('小纸条')==='Xiaozhitiao')this.modalEl.addClass('xzt-en');
    const el=this.contentEl;
    this.cardDoc=el.ownerDocument;
    const head=el.createDiv('xzt-head');
    const crane=action(head,'',t('让纸鹤扇扇翅膀'),()=>ui.moveCrane(crane,'flutter'),'xzt-crane');
    fragment(crane,'crane');
    ui.moveCrane(crane,'flutter');
    head.createEl('h2',{text:t('小纸条')});
    const body=el.createDiv('xzt-body');
    const preview=body.createDiv('xzt-preview');
    this.stage=preview.createDiv('xzt-stage');
    this.frame=this.stage.createDiv('xzt-frame');
    this.track=this.frame.createDiv('xzt-track');
    this.prev=iconButton(this.stage,'chevron-left',t('上一张'),()=>this.step(-1));
    this.next=iconButton(this.stage,'chevron-right',t('下一张'),()=>this.step(1));
    this.dots=preview.createDiv('xzt-dots');
    this.counter=preview.createDiv({cls:'xzt-count',attr:{'aria-live':'polite'}});
    this.notice=preview.createDiv({cls:'xzt-warning',attr:{role:'status'}});

    this.side=body.createDiv('xzt-side');
    this.panel=this.side.createDiv('xzt-panel');
    this.form=this.side.createDiv('xzt-form');
    this.form.hidden=true;
    this.options=[];
    this.panel.createEl('h3',{text:t('风格')});
    const controls=fragment(this.panel,'panel');
    controls.hidden=false;
    for(const el of controls.querySelectorAll('[aria-label]'))el.setAttribute('aria-label',t(el.getAttribute('aria-label')));
    const caption=controls.querySelector('.size-caption');
    caption.setText(t(caption.textContent));
    const find=key=>controls.querySelector('.xzt-'+key);
    find('panelGrip').remove();
    this.sizeRow=controls.querySelector('.reader-row');
    const swatches=find('previewThemes');
    controls.prepend(swatches);
    for(const value of ui.sizes) {
      const b=find('size-'+value);
      b.setText(t(b.textContent));
      b.onclick=()=>this.change({size:value});
      this.options.push({b,key:'size',value});
    }
    for (const value of [...Object.keys(themes),'custom']) {
      const cell=swatches.createDiv('xzt-cell');
      const custom=value==='custom';
      const b=ui.swatch(this.cardDoc,custom?'xzt-custom-art':value,custom?t('自定义'):t(themes[value].label),false);
      cell.appendChild(b);
      b.onclick=()=>custom?this.edit():this.change({theme:value});
      this.options.push({b,key:'theme',value});
    }
    controls.after(this.form);
    const modes=this.panel.createDiv('xzt-line');
    modes.createSpan({text:t('导出方式')});
    const group=modes.createDiv('xzt-modes');
    for(const [value,label] of [['long',t('长图')],['pages',t('分页')]]) {
      const b=action(group,label,label,()=>this.change({mode:value}));
      this.options.push({b,key:'mode',value});
    }
    this.pagesBox=this.panel.createDiv('xzt-extra');
    this.ratio=new Setting(this.pagesBox).setName(t('图片比例')).addDropdown(d=>{
      this.ratioSelect=d;
      for(const value of Object.keys(pageRatios)) d.addOption(value,value);
      d.onChange(ratio=>{if(!this.syncing)this.change({ratio});});
    });
    new Setting(this.pagesBox).setName(t('文件格式')).addDropdown(d=>{
      this.pageFormat=d;
      for(const f of ['png','jpg','pdf'])d.addOption(f,f.toUpperCase());
      d.onChange(f=>{
        if(!this.syncing)this.change(f==='pdf'?{pdf:true}:{pdf:false,format:f});
      });
    });
    this.creditBox=this.pagesBox.createDiv('xzt-extra');
    this.credit=this.switch(this.creditBox,t('末页显示小纸条署名'),pdfCredit=>{
      if(this.change({pdfCredit}) && !pdfCredit)new Notice(t('已隐藏。喜欢小纸条，也欢迎把它推荐给朋友。'));
    });
    this.pageNumberToggle=this.switch(this.pagesBox,t('显示页码'),pageNumbers=>this.change({pageNumbers}));
    this.basic=this.panel.createDiv('xzt-basic');
    if(!this.source.selection){
      this.filename=this.switch(this.basic,t('文件名作为标题'),showFilename=>this.change({showFilename}));
    }
    this.fields={};
    for(const [key,label,fill] of [['author',t('显示作者信息'),authorFields],['watermark',t('启用水印'),watermarkFields]]) {
      const toggle=this.switch(this.basic,label,enabled=>this.updateGroup(key,{enabled}));
      const row=this.basic.createDiv('xzt-extra');
      this.fields[key]={toggle,row,fill};
    }
    const more=action(this.panel,t('更多设置'),t('更多设置'),()=>{
      this.close();
      this.app.setting.open();
      this.app.setting.openTabById(this.plugin.manifest.id);
    },'xzt-more');
    setIcon(more.createSpan(),'arrow-up-right');

    const foot=el.createDiv('xzt-foot');
    this.info=foot.createSpan('xzt-info');
    this.actions=foot.createDiv('xzt-actions');
    this.copyBtn=action(this.actions,t('复制到剪贴板'),t('复制到剪贴板'),()=>this.copyPage(),'xzt-save');
    this.saveBtn=action(this.actions,t('保存图片'),t('保存图片'),()=>this.save(),'xzt-post');
    this.pager=pager.attach(this.frame,{
      count:()=>this.model?.count || 0, index:()=>this.index,
      hidden:()=>!this.model || this.prefs.mode!=='pages',
      preview:()=>this.preview()
    });
    this.resize=new this.cardDoc.defaultView.ResizeObserver(()=>{
      if(this.model && this.prefs.mode==='pages') {
        this.frame.scrollLeft=this.frame.clientWidth*this.index;
        this.pager.reset();
      }
    });
    this.resize.observe(this.frame);
    if(!this.change({},false)) this.close();
  }
  switch(el,label,fn) {
    let control;
    new Setting(el).setName(label).addToggle(t=>{control=t;t.onChange(value=>{if(!this.syncing)fn(value);});});
    return control;
  }
  async updateGroup(key,delta,commit=true) {
    const ticket=++this.request;
    const group={...this.prefs[key],...delta};
    if(key==='author' && (delta.avatar!==undefined || delta.enabled)) {
      try {
        const image=await avatar(this.cardDoc,group);
        if(ticket!==this.request || this.closed)return;
        this.source.avatarImage=image;
      } catch(e) {
        this.fields.author.toggle.setValue(this.prefs.author.enabled);
        notify(e);return;
      }
    }
    this.change({[key]:group},commit);
  }
  syncControls() {
    const p=this.prefs;
    this.pagesBox.hidden=p.mode!=='pages';
    this.pageFormat.setValue(p.pdf?'pdf':p.format);
    this.creditBox.hidden=!p.pdf;
    this.credit.setValue(p.pdfCredit);
    this.ratioSelect.setValue(p.ratio);
    this.pageNumberToggle.setValue(p.pageNumbers);
    this.filename?.setValue(p.showFilename);
    for (const [key,field] of Object.entries(this.fields)) {
      const {row,fill,toggle}=field;
      toggle.setValue(p[key].enabled);
      row.hidden=!p[key].enabled;
      if(!row.hidden && !row.childElementCount) fill(row,p[key],(delta,commit)=>this.updateGroup(key,delta,commit),this.app);
      if(row.hidden) row.empty();
    }
    this.sizeRow.hidden=p.theme==='custom';
    this.form.hidden=p.theme!=='custom';
    if(!this.form.hidden && !this.form.childElementCount) this.customFields();
    if(this.form.hidden) this.form.empty();
  }
  step(n) {
    if(this.model && !this.saving) this.pager.go(this.index+n);
  }
  preview() {
    const w=this.frame.clientWidth;
    if (!this.model || !w || this.prefs.mode!=='pages') return;
    const page=Math.max(0,Math.min(this.model.count-1,Math.round(this.frame.scrollLeft/w)));
    if(page!==this.index) { this.index=page; this.paint(); }
  }
  paint() {
    const {count,width,height}=this.model;
    // Only the current page and its immediate neighbours need backing stores.
    for (const [n,slot] of Array.from(this.track.children).entries()) {
      if(Math.abs(n-this.index)>1) { if(slot.firstChild)slot.empty(); continue; }
      if(!slot.firstChild){
        if (count===1) {
          slot.appendChild(this.model.draw(n));
          continue;
        }
        const copy=this.cardDoc.createElement('canvas');
        copy.width=width;
        copy.height=height;
        copy.getContext('2d').drawImage(this.model.draw(n),0,0);
        slot.appendChild(copy);
      }
    }
    this.prev.disabled=this.index===0;
    this.next.disabled=this.index===count-1;
    this.prev.hidden=this.next.hidden=count<2;
    this.dots.hidden=count<2 || count>=16;
    this.counter.hidden=count<16;
    this.counter.setText((this.index+1)+' / '+count);
    ui.highlight(this.dots,this.index);
    const nav=this.model.nav;
    const summary=nav ? 'PDF · '+count+t(' 页')+(nav.headings.length?' · '+nav.headings.length+t(' 个书签'):'') : '';
    this.info.setText(summary || this.prefs.format.toUpperCase()+'  ·  '+width+' × '+height+' px'+(count>1?'  ·  '+count+t(' 张'):''));
    this.copyBtn.setText(count===1?t('复制到剪贴板'):t('复制当前页到剪贴板'));
    this.saveBtn.setText(nav?t('保存 PDF'):count===1?t('保存图片'):t('保存全部图片（')+count+t(' 张）'));
    for (const b of [this.copyBtn,this.saveBtn]) b.setAttribute('aria-label',b.textContent);
  }
  // XZT-OB-003 No silent truncation or implicit export of only the first page.
  change(update,persist=true) {
    if(this.saving) return;
    const prefs=preferences({...this.prefs,...update});
    let model,warning=this.source.warning;
    try {
      model=compose(this.cardDoc,this.source,prefs);
    } catch(e) {
      if(e.code!=='TOO_TALL') {notify(e);return false;}
      warning=e.message;
      model=null;
    }
    const oldCanvas=this.model?.canvas;
    const old=this.prefs.mode;
    const scrollRatio=this.frame.scrollTop/Math.max(1,this.frame.scrollHeight-this.frame.clientHeight);
    this.model=model;
    this.prefs=prefs;
    this.index=old===prefs.mode ? Math.min(this.index,(model?.count||1)-1) : 0;
    this.frame.dataset.mode=prefs.mode;
    this.track.empty();
    if(oldCanvas)oldCanvas.width=1;
    this.dots.empty();
    for(let i=0;model && i<model.count;i++) {
      this.track.createDiv('xzt-page');
      if(model.count<16)this.dots.createSpan();
    }
    this.pager.reset();
    this.saveBtn.disabled=this.copyBtn.disabled=!model;
    if(model) this.paint();
    else {
      this.prev.hidden=this.next.hidden=this.dots.hidden=this.counter.hidden=true;
      this.info.setText(t('长图无法生成'));
      this.track.createDiv({cls:'xzt-overflow',text:warning});
      warning='';
    }
    this.frame.scrollLeft=this.index*this.frame.clientWidth;
    this.frame.scrollTop=old===prefs.mode ? scrollRatio*Math.max(0,this.frame.scrollHeight-this.frame.clientHeight) : 0;
    for(const {b,key,value} of this.options) b.setAttribute('aria-pressed',String(prefs[key]===value));
    if (prefs.theme==='custom' && prefs.custom?.font==='classic' && !this.plugin.classicAvailable) {
      warning=[warning,t('未找到 Georgia 或苹方，缺失字体使用系统回退')].filter(Boolean).join(t('。'));
    }
    // Native controls can emit change events during programmatic updates.
    this.syncing=true;
    try {this.syncControls();} finally {this.syncing=false;}
    this.notice.setText([warning,model?.warning].filter(Boolean).join(' '));
    if(persist) this.plugin.remember(prefs);
    return true;
  }
  // XZT-OB-009 Keep one live template. Presets never overwrite its values.
  edit(persist=true) {
    this.change({theme:'custom',custom:this.prefs.custom||defaults},persist);
  }
  customFields() {
    const draft={...this.prefs.custom};
    const colorRow=this.form.createDiv('xzt-pair');
    const update=()=>{
      if(draft.paper.toLowerCase()===draft.ink.toLowerCase()){
        this.notice.setText(t('文字与背景同色，未保存。请更换颜色'));
        return;
      }
      this.change({custom:normalizeCustom(draft)});
    };
    for(const [k,title] of [['paper',t('背景颜色')],['ink',t('文字颜色')]]) {
      const label=colorRow.createEl('label',{text:title});
      const chip=label.createSpan('xzt-color-chip');
      const box=chip.createEl('input',{attr:{type:'color','aria-label':title}});
      box.value=draft[k];
      chip.style.backgroundColor=box.value;
      const value=label.createSpan({text:box.value.toUpperCase()});
      box.oninput=()=>{chip.style.backgroundColor=box.value;draft[k]=box.value;value.setText(box.value.toUpperCase());update();};
    }
    const row=this.form.createDiv('xzt-field');
    row.createSpan({text:t('字体')});
    const select=row.createEl('select',{attr:{'aria-label':t('字体')}});
    for(const [value,text] of [['serif','Noto Serif SC'],['sans',t('系统黑体')],['pingfang',t('苹方')],['classic',t('经典混排')]]) {
      if(value==='classic' && draft.font!=='classic') continue;
      select.createEl('option',{text,attr:{value}});
    }
    select.value=draft.font;
    select.onchange=()=>{draft.font=select.value;update();};
    const inherited={small:37.4,medium:44,large:55}[this.prefs.size];
    for(const [k,name,min,max,step,unit] of [
      ['fontSize',t('正文字号'),24,72,.1,'px'],
      ['lineHeight',t('行距'),1.3,2.6,.01,t('倍')],
      ['padding',t('页边距'),48,180,1,'px']
    ]) {
      const row=this.form.createDiv('xzt-field xzt-precise');
      row.createSpan({text:name});
      const slider=row.createEl('input',{attr:{type:'range',min,max,step,'aria-label':name}});
      const field=row.createEl('input',{attr:{type:'number',min,max,step,required:'',
        title:min+'–'+max+' '+unit,'aria-label':name+'（'+unit+'）'}});
      row.createEl('small',{text:unit});
      const body=themes.yuanfou.styles.body;
      let last=draft[k]??(k==='lineHeight'?Number((body.height/body.size).toFixed(2)):inherited);
      field.value=slider.value=String(last);
      const apply=n=>{
        if(last===n && draft[k]!=null)return;
        last=draft[k]=n;
        update();
      };
      slider.oninput=()=>{
        field.value=slider.value;
        apply(slider.valueAsNumber);
      };
      field.oninput=()=>{
        if(!field.validity.valid)return;
        slider.value=field.value;
        apply(field.valueAsNumber);
      };
      field.onblur=()=>{
        if(!field.validity.valid)notify(new Error(name+t('可输入 ')+min+'–'+max+' '+unit+t('，已恢复有效值')));
        field.value=String(last);
      };
      field.onkeydown=e=>{
        if(e.key==='Enter'){e.preventDefault();e.stopPropagation();field.blur();}
      };
    }
    this.form.createDiv({cls:'xzt-scale-note',text:t('字号和页边距按 1080 px 版面设置，随输出宽度等比缩放。')});
  }
  async copyPage() {
    if(!this.model || this.saving) return;
    try { await copy(this.track.children[this.index].firstChild); } catch(e) {notify(e);}
  }
  async save() {
    if(!this.model || this.saving) return;
    this.saving=true;
    this.actions.inert=true;
    try {
      const model=this.model;
      this.side.inert=true;
      const chosen=this.plugin.exportDirectory;
      if(model.nav){
        const stream=pdfStream(model,i=>{
          this.saveBtn.setText(t('正在导出 ')+(i+1)+' / '+model.count);
          return bytes(model.draw(i),'jpg');
        });
        const dir=await exportPages(chosen||outputDir(),this.source.title,1,()=>stream,{flat:Boolean(chosen),format:'pdf'});
        new Notice(t('已保存 PDF')+' · '+path.basename(dir));
        if(!chosen)await shell.openPath(dir);
        return;
      }
      const folder=await exportPages(chosen || outputDir(),this.source.title,model.count,i=>{
        this.saveBtn.setText(t('正在导出 ')+(i+1)+' / '+model.count);
        return bytes(model.draw(i),this.prefs.format);
      },{flat:Boolean(chosen),format:this.prefs.format});
      new Notice((model.count===1?t('已导出 1 张图卡'):t('已导出 ')+model.count+t(' 张图卡'))+(chosen ? ' · '+path.basename(chosen) : ''));
      if (!chosen && await shell.openPath(folder)) new Notice(t('请到「下载 / 小纸条」查看图片'));
    } catch(e) {notify(e);}
    finally {
      this.saving=false;
      this.side.inert=this.actions.inert=false;
      if(this.model && !this.closed) this.paint();
      if(this.closed)releaseImages(this.source);
    }
  }
  onClose() {
    this.closed=true;
    this.resize?.disconnect();
    this.pager?.destroy();
    if(this.model && !this.saving)this.model.canvas.width=1;
    if(!this.saving)releaseImages(this.source);
    this.plugin.modals.delete(this);
    if(this.plugin.alive && !this.replaced)this.source.onFinish?.();
    this.contentEl.empty();
  }
}

module.exports=class Xiaozhitiao extends Plugin {
  // Device paths are separate from synced style preferences and modal drafts.
  async setDirectory(dir) {
    const expanded=dir.startsWith('~/') ? path.join(homedir(),dir.slice(2)) : dir;
    const next=expanded==='' ? '' : await checkDirectory(expanded);
    this.app.saveLocalStorage(directoryKey,next || null);
    this.exportDirectory=next;
  }
  useLanguage(locale=getLanguage?.() || document.documentElement.lang || window.localStorage.getItem('language')) {
    setLanguage(locale);
  }
  async onload() {
    this.useLanguage();
    this.exportDirectory=this.app.loadLocalStorage(directoryKey) || '';
    this.prefs=persistentPreferences(await this.loadData());
    this.pending=Promise.resolve();
    this.modals=new Set();
    this.alive=true;
    // A small monochrome mark for Obsidian's ribbon and menus.
    addIcon('xzt-crane','<path d="M5 38 20 26 40 48 79 11 68 42 95 27 69 67 49 83 25 66 18 38Z M25 66 40 48 M68 42 49 83 M40 48 34 13 55 33" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>');
    this.addSettingTab(new PreferencesTab(this.app,this));
    const active=()=>this.app.workspace.getActiveViewOfType(MarkdownView);
    const run=(view,mode)=>this.run(view,mode).catch(notify);
    // XZT-OB-013 The note command never depends on the selection.
    const noteLabel=t('导出全部内容为图片或 PDF…'),pdfLabel=t('导出选中内容为 PDF…'),copyLabel=t('导出选中内容为图片');
    for(const [id,name] of [['note',noteLabel],['copy',copyLabel],['pdf',pdfLabel]]) {
      this.addCommand({id,name,checkCallback:checking=>{
        const view=active();
        if(!view?.file || (id!=='note' && !hasSelection(view)))return false;
        if(!checking)run(view,id);
        return true;
      }});
    }
    this.addRibbonIcon('xzt-crane',noteLabel,()=>run(active(),'note'));
    this.registerEvent(this.app.workspace.on('editor-menu',(menu,editor,view)=>{
      if(!view?.file)return;
      if(editor.somethingSelected()){
        let captured,error;
        try {captured=snapshot(view,'selection',editor);}
        catch(e){error=e;}
        menu.addItem(i=>i.setTitle(copyLabel).setIcon('copy').onClick(()=>{
          if(error)return notify(error);
          return this.present(captured,'copy').catch(notify);
        }));
        menu.addItem(i=>i.setTitle(pdfLabel).setIcon('file-text').onClick(()=>{
          if(error)return notify(error);
          return this.present(captured,'pdf').catch(notify);
        }));
      }
      menu.addItem(i=>i.setTitle(noteLabel).setIcon('xzt-crane').onClick(()=>run(view,'note')));
    }));
  }
  remember(prefs) {
    this.prefs=persistentPreferences(prefs);
    const next=this.prefs;
    this.pending=this.pending.then(()=>this.saveData(next)).catch(()=>new Notice(t('本次偏好未能保存')));
  }
  async run(view,mode) {
    return this.present(snapshot(view,mode==='pdf'?'selection':mode),mode);
  }
  async present(source,mode) {
    const doc=this.app.workspace.containerEl.ownerDocument;
    const prefs=source.sample
      ? {...this.prefs,theme:'custom',custom:this.prefs.custom||defaults}
      : this.prefs;
    const request=Symbol();
    this.latestExport=request;
    // XZT-REMOTE-001. Only explicit export/copy actions reach this point.
    this.download?.abort();
    if(source.attachments){
      const allow=source.attachments.some(a=>/^https?:\/\//i.test(a.link));
      const controller=this.download=new AbortController();
      const notice=allow ? new Notice(t('正在加载网络图片…'),0) : null;
      try {source=await loadImages(source,this.app,undefined,allow,controller.signal);}
      finally {
        notice?.hide();
        if(this.download===controller)this.download=null;
      }
    }
    let modal;
    try {
      if(!this.alive || this.latestExport!==request)return;
      if(source.text.includes('$'))source=await require('./math').load(source,doc,loadMathJax);
      if(!this.alive || this.latestExport!==request)return;
      modal=await this.presentReady(source,mode,doc,prefs,request);
      return modal;
    } finally {
      if(!modal)releaseImages(source);
    }
  }
  async presentReady(source,mode,doc,prefs,request) {
    source={...source,avatarImage:await avatar(doc,prefs.author)};
    if (this.classicAvailable===undefined) {
      const local=['Georgia','PingFangSC-Regular'];
      this.classicAvailable=await Promise.all(local.map(name=>
        new doc.defaultView.FontFace('XztProbe','local("'+name+'")').load()
      )).then(()=>true,()=>false);
    }
    const faces=await Promise.all([500,700].map(w=>doc.fonts.load(w+' 44px XztSerif','文章')));
    if (faces.some(f=>!f.length)) throw Error(t('未能加载小纸条字体，请重新启用插件'));
    if (!this.alive || this.latestExport!==request) return;
    if (mode==='copy') {
      if(!source.selection) throw Error(t('请先选中要导出的文字'));
      let model;
      try {model=compose(doc,source,prefs);}
      catch(e) { if(e.code!=='TOO_TALL') throw e; }
      if (model) {
        const missing=this.prefs.theme==='custom' && this.prefs.custom?.font==='classic' && !this.classicAvailable;
        if (model.count===1 && !source.warning && !model.warning && !missing) {
          try { await copy(model.draw(0)); return; }
          catch {
            if(!this.alive) return;
            new Notice(t('未能复制长图，已保留预览。可保存图片或选择分页'));
          }
        }
        model.canvas.width=1;
        if (model.count>1) new Notice(t('共 ')+model.count+t(' 张，请选择页面或导出全部'));
      }
    }
    // Modal.open uses the focused Obsidian window, including settings pop-outs.
    // Activate the workspace before constructing either kind of preview.
    const win=doc.defaultView;
    if(activeDocument!==doc || source.sample) {
      win.electron?.remote?.getCurrentWindow?.()?.focus();
      win.focus();
      for(let frame=0;activeDocument!==doc && frame<50;frame++)
        await new Promise(resolve=>win.setTimeout(resolve,16));
    }
    if(!this.alive || this.latestExport!==request)return;
    const existing=this.modals.values().next().value;
    if(activeDocument!==doc)throw Error(t('请先回到主窗口再打开预览'));
    if(existing) {
      if(existing.saving)throw Error(t('请等待图片保存完成'));
      if(existing.source.sample && source.sample)return existing;
      existing.replaced=true;
      existing.close();
    }
    const modal=new CardModal(this,source,prefs);
    if(mode==='pdf')Object.assign(modal.prefs,{mode:'pages',pdf:true});
    this.modals.add(modal);
    modal.open();
    return modal;
  }
  onunload() {
    this.alive=false;
    this.download?.abort();
    for (const modal of this.modals) modal.close();
  }
};
