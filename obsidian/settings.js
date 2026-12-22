'use strict';
const {t}=require('./i18n');
const {PluginSettingTab, Setting, SuggestModal, Notice} = require('obsidian');
const path = require('node:path');
const {homedir} = require('node:os');
const {watermarkSample}=require('./render');
const {widthRange,validWidth}=require('./support');
const themes = require('../src/themes');

const outputDir = () => path.join(homedir(),'Downloads','小纸条');
const notify = error => new Notice(t('小纸条 · ')+(error.message || error));

function choice(parent, name, value, options, update) {
  return new Setting(parent).setName(name).addDropdown(control=>{
    control.addOptions(options).setValue(String(value))
      .onChange(next=>update(typeof value==='number' ? Number(next) : next));
  });
}

function field(parent, name, value, placeholder, limit, update) {
  new Setting(parent).setName(name).addText(control=>{
    control.inputEl.maxLength=limit;
    control.setPlaceholder(placeholder).setValue(value).onChange(update);
  });
}

// Decode only local raster bytes and keep a square thumbnail without metadata.
async function thumbnail(doc, blob) {
  const image=await doc.defaultView.createImageBitmap(blob);
  try {
    const side=Math.min(image.width,image.height);
    const canvas=doc.createElement('canvas');
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,256,256);
    return canvas.toDataURL('image/png');
  } finally { image.close(); }
}

function chooseVaultImage(app, select) {
  const files=app.vault.getFiles().filter(file=>/^(png|jpe?g|webp)$/i.test(file.extension));
  class Picker extends SuggestModal {
    getSuggestions(query) {
      const term=query.trim().toLowerCase();
      return files.filter(file=>file.path.toLowerCase().includes(term));
    }
    renderSuggestion(file, el) { el.setText(file.path); }
    onChooseSuggestion(file) {
      select(async()=>new Blob([await app.vault.readBinary(file)]));
    }
  }
  const picker=new Picker(app);
  picker.setPlaceholder(t('搜索库中的 PNG、JPG 或 WebP 图片'));
  picker.open();
}

function avatarField(parent, value, update, app) {
  const row=new Setting(parent).setName(t('头像'));
  const doc=parent.ownerDocument;
  const preview=row.controlEl.createEl('img',{attr:{width:'28',height:'28',alt:t('头像')}});
  preview.style.borderRadius='50%';
  const input=row.controlEl.createEl('input',{attr:{type:'file',accept:'image/png,image/jpeg,image/webp'}});
  input.hidden=true;
  let revision=0, remove;
  function show(data) {
    preview.hidden=!data;
    if (data) preview.src=data;
    else preview.removeAttribute('src');
    remove.setDisabled(!data);
  }
  async function select(read) {
    const ticket=++revision;
    try {
      const png=await thumbnail(doc,await read());
      if (ticket!==revision || !parent.isConnected) return;
      show(png);
      update(png);
    } catch {
      if (ticket===revision) notify(t('无法读取头像，请换一张 PNG、JPG 或 WebP 图片'));
    }
  }
  input.onchange=()=>{
    const file=input.files[0];
    input.value='';
    if (file) select(()=>file);
  };
  row.addButton(b=>b.setButtonText(t('上传')).onClick(()=>input.click()))
    .addButton(b=>b.setButtonText(t('从库选择')).onClick(()=>chooseVaultImage(app,select)))
    .addExtraButton(b=>{
      remove=b.setIcon('trash-2').setTooltip(t('移除头像')).onClick(()=>{
        revision++;
        show('');
        update('');
      });
    });
  show(value.startsWith('data:image/png;base64,') ? value : '');
}

function authorFields(parent, author, onChange, app) {
  field(parent,t('昵称'),author.name,t('作者名称'),20,name=>onChange({name}));
  field(parent,t('简介'),author.bio,t('一句话介绍'),32,bio=>onChange({bio}));
  avatarField(parent,author.avatar,avatar=>onChange({avatar}),app);
  choice(parent,t('位置'),author.position,{top:t('顶部'),bottom:t('底部')},position=>onChange({position}));
  choice(parent,t('对齐'),author.align,{left:t('居左'),center:t('居中'),right:t('居右')},align=>onChange({align}));
}

function watermarkFields(parent, watermark, onChange) {
  field(parent,t('文字'),watermark.text,t('水印文字'),12,text=>onChange({text}));
  new Setting(parent).setName(t('颜色')).addColorPicker(c=>c.setValue(watermark.color)
    .onChange(color=>onChange({color})));
  function slider(name,key,min,max,suffix='',factor=1) {
    const value=Math.round(watermark[key]*factor);
    const row=new Setting(parent).setName(name);
    row.controlEl.addClass('xzt-mark-control');
    const label=row.controlEl.createSpan({cls:'xzt-reading',text:value+suffix});
    label.setAttribute('aria-hidden','true');
    row.addSlider(c=>{
      c.setLimits(min,max,1).setValue(value);
      const input=row.controlEl.querySelector('input[type=range]');
      input.setAttribute('aria-label',name);
      const update=(next,commit)=>{
        label.setText(next+suffix);
        input.setAttribute('aria-valuetext',next+suffix);
        onChange({[key]:next/factor},commit);
      };
      // Obsidian's onChange runs at release. Preview every input without writing data.json.
      input.addEventListener('input',()=>update(input.valueAsNumber,false));
      c.onChange(next=>update(next,true));
    });
  }
  slider(t('字号'),'size',10,100,' px');
  slider(t('不透明度'),'opacity',0,100,'%',100);
  slider(t('角度'),'angle',-180,180,'°');
  choice(parent,t('密度'),watermark.density,{sparse:t('稀疏'),medium:t('适中'),dense:t('密集')},density=>onChange({density}));
}

// Commit on blur or Enter so partial input never replaces the last valid width.
function outputWidth(parent,initial,save) {
  const {min,max}=widthRange;
  const row=new Setting(parent).setName(t('图片宽度'))
    .setDesc(t('默认 1080 px，可输入 ')+min+'–'+max+' px');
  const group=row.controlEl.createDiv('xzt-width');
  const field=group.createEl('input',{attr:{type:'number',min,max,step:1,required:'', 'aria-label':t('图片宽度（px）')}});
  group.createSpan({text:'px'});
  let current=initial;
  function commit(n) {
    if(!validWidth(n)) {
      notify(new Error(t('请输入 ')+min+'–'+max+t(' 之间的整数，已恢复原宽度')));
      n=current;
    }
    field.value=String(n);
    if(current!==n){current=n;save(n);}
  }
  field.onchange=field.onblur=()=>commit(field.valueAsNumber);
  field.onkeydown=e=>{
    if(e.key==='Enter' || e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Escape')field.value=String(current);
      else commit(field.valueAsNumber);
      field.blur();
    }
  };
  commit(initial);
}

class PreferencesTab extends PluginSettingTab {
  constructor(app,plugin){ super(app,plugin); this.plugin=plugin; }
  display() {
    const el=this.containerEl;
    el.empty();
    const plugin=this.plugin;
    const prefs=plugin.prefs;
    let preview;
    const refreshSample=(current=plugin.prefs)=>{
      if(!preview)return;
      if(!current.watermark.enabled){preview.empty();return;}
      const sample=watermarkSample(el.ownerDocument,current);
      preview.empty();
      preview.createEl('figcaption',{text:sample.caption});
      preview.appendChild(sample.canvas);
    };
    const save=patch=>{
      plugin.remember({...plugin.prefs,...patch});
      if(patch.watermark || patch.theme || patch.size)refreshSample();
    };
    const group=name=>new Setting(el).setName(name).setHeading();
    const toggle=(name,desc,key)=>new Setting(el).setName(name).setDesc(desc)
      .addToggle(t=>t.setValue(prefs[key]).onChange(value=>save({[key]:value})));

    group(t('默认排版'));
    const options=Object.fromEntries(Object.entries(themes).map(([id,theme])=>[id,t(theme.label)]));
    if (prefs.custom) options.custom=t('自定义');
    choice(el,t('默认模板'),prefs.theme,options,theme=>save({theme}));
    new Setting(el).setClass('xzt-custom-launch').setName(t('自定义样式')).setDesc(t('调整背景颜色、文字颜色、字体、字号、行距和页边距。修改自动保存。'))
      .addButton(b=>b.setButtonText(t('编辑自定义样式')).onClick(()=>plugin.present({
        text:t('# 留一张小纸条\n\n早上出门的时候，巷口的花店刚开门。\n\n> 那朵花，明天就开了。'),sample:true,title:t('样式示例'),
        onFinish:()=>{
          if(!el.isConnected || this.app.setting.activeTab!==this)return;
          const top=el.scrollTop,win=el.ownerDocument.defaultView;
          this.display();
          el.scrollTop=top;
          // A covered settings window may suspend animation frames until focused.
          win.electron?.remote?.getCurrentWindow?.()?.focus();
          win.focus();
          el.querySelector('.xzt-custom-launch button')?.focus({preventScroll:true});
        }
      },'note').catch(notify)));
    choice(el,t('内置风格字号'),prefs.size,{small:t('小'),medium:t('中'),large:t('大')},size=>save({size}));
    toggle(t('文件名作为标题'),t('将文件名作为图卡标题。'),'showFilename');

    group(t('图片导出'));
    outputWidth(el,prefs.width,width=>save({width}));
    choice(el,t('文件格式'),prefs.format,{png:'PNG',jpg:'JPG'},format=>save({format}));
    choice(el,t('分页比例'),prefs.ratio,{'3:4':'3:4','1:1':'1:1','9:16':'9:16'},ratio=>save({ratio}));
    toggle(t('显示页码'),t('仅在分页时生效。'),'pageNumbers');
    const folder=new Setting(el).setName(t('导出目录'));
    const refresh=()=>{
      folder.setDesc((plugin.exportDirectory || outputDir()) +
        (plugin.exportDirectory ? t(' · 图片直接保存到此目录') : t(' · 默认按批次新建子目录')));
    };
    refresh();
    folder.addButton(b=>b.setButtonText(t('选择文件夹')).onClick(async()=>{
      try {
        const dialog=require('electron').remote?.dialog;
        if (!dialog) throw Error(t('当前版本不支持系统目录选择，请使用下方路径输入'));
        const result=await dialog.showOpenDialog({
          title:t('选择小纸条导出目录'),defaultPath:plugin.exportDirectory || outputDir(),
          properties:['openDirectory','createDirectory']
        });
        if(result.canceled || !result.filePaths.length) return;
        await plugin.setDirectory(result.filePaths[0]);
        this.display();
      } catch(e) {notify(e);}
    })).addExtraButton(b=>b.setIcon('rotate-ccw').setTooltip(t('恢复默认导出目录')).onClick(async()=>{
      try { await plugin.setDirectory(''); this.display(); } catch(e) {notify(e);}
    }));
    const details=el.createEl('details');
    details.createEl('summary',{text:t('手动输入目录')});
    let draft=plugin.exportDirectory;
    new Setting(details).setName(t('本机路径')).setDesc(t('可输入绝对路径或以 ~/ 开头的路径。只在本机保存。'))
      .addText(t=>t.setPlaceholder('~/Downloads/…').setValue(draft).onChange(value=>{draft=value;}))
      .addButton(b=>b.setButtonText(t('应用')).onClick(async()=>{
        try {
          if(!draft.trim()) throw Error(t('请填写目录，或点击恢复默认导出目录'));
          await plugin.setDirectory(draft);
          this.display();
        } catch(e) {notify(e);}
      }));

    function section(name,key,fields) {
      group(name);
      const change=(patch,commit=true)=>{
        const next={...plugin.prefs[key],...patch};
        if(commit)save({[key]:next});
        else refreshSample({...plugin.prefs,[key]:next});
      };
      const row=new Setting(el).setName(key==='author'?t('显示作者信息'):t('显示水印'));
      const body=el.createDiv();
      body.hidden=!prefs[key].enabled;
      row.addToggle(t=>t.setValue(prefs[key].enabled).onChange(enabled=>{
        body.hidden=!enabled;
        change({enabled});
      }));
      fields(body,prefs[key],change,plugin.app);
      if(key==='watermark'){
        preview=body.createEl('figure',{cls:'xzt-mark-preview'});
        refreshSample();
      }
    }
    section(t('作者信息'),'author',authorFields);
    section(t('水印'),'watermark',watermarkFields);
    // XZT-OB-015 GitHub links only. No requests on render or export.
    group(t('支持项目'));
    const support=el.createDiv('xzt-support');
    support.createEl('p',{text:t('如果小纸条帮你解决了问题，欢迎在 GitHub 上给项目点个 Star。')});
    support.createEl('p',{text:t('我会继续开源自己在工作和生活中用得上的小工具。感兴趣的话，也欢迎关注我。')});
    const actions=support.createDiv('xzt-support-actions');
    const author='https://github.com/yuanfoudev';
    const project=author+'/obsidian-xiaozhitiao';
    for(const [href,label] of [[project,t('⭐ 给项目点个 Star')],[author,t('关注作者')]]) {
      actions.createEl('a',{text:label,attr:{href,target:'_blank',rel:'noopener noreferrer',title:href}});
    }
  }
}

module.exports={PreferencesTab,authorFields,watermarkFields};
