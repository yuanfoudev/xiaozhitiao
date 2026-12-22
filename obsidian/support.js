'use strict';
const {t}=require('./i18n');
const fs = require('node:fs/promises');
const path = require('node:path');
const themes = require('../src/themes');

// XZT-OB-004 Only one saved template, and no executable CSS in its settings.
const defaults = Object.freeze({
  paper:themes.yuanfou.palette.paper, ink:themes.yuanfou.palette.ink,
  font:'serif', fontSize:null, lineHeight:null, padding:themes.yuanfou.x
});

function normalizeCustom(obj) {
  const color = key => typeof obj?.[key] === 'string' && /^#[\da-f]{6}$/i.test(obj[key]) ? obj[key] : defaults[key];
  const number = (key,min,max) => Number.isFinite(obj?.[key])
    ? Math.max(min,Math.min(max,obj[key])) : defaults[key];
  return {
    paper:color('paper'), ink:color('ink'),
    font:['classic','serif','sans','pingfang'].includes(obj?.font) ? obj.font : defaults.font,
    fontSize:Number.isFinite(obj?.fontSize) ? Math.round(number('fontSize',24,72)*10)/10 : null,
    lineHeight:number('lineHeight',1.3,2.6), padding:Math.round(number('padding',48,180))
  };
}

// XZT-OB-007 Keep user text intact while editing. Never load an avatar URL.
const bounded = (n,min,max,fallback) => Number.isFinite(n) ? Math.max(min,Math.min(max,n)) : fallback;
const string = value => typeof value === 'string' ? value : '';

// XZT-OB-012 Bound output memory independently of the logical layout width.
// XZT-OB-RATIO-001. One aspect per export, using the existing width.
const pageRatios=Object.freeze({'3:4':[3,4],'1:1':[1,1],'9:16':[9,16],
  '4:3':[4,3],'16:9':[16,9],'2.35:1':[47,20]});
const widthRange={min:320,max:4096};
const validWidth=n=>Number.isInteger(n) && n>=widthRange.min && n<=widthRange.max;
function preferences(obj) {
  const a=obj?.author || {}, w=obj?.watermark || {};
  const avatar=string(a.avatar);
  const custom = obj?.custom && typeof obj.custom === 'object' && !Array.isArray(obj.custom)
    ? normalizeCustom(obj.custom) : null;
  return {
    theme: Object.keys(themes).includes(obj?.theme) || (obj?.theme === 'custom' && custom) ? obj.theme : 'yuanfou',
    size: ['small','medium','large'].includes(obj?.size) ? obj.size : 'medium',
    mode: obj?.mode === 'pages' ? 'pages' : 'long',
    custom,
    showFilename: obj?.showFilename === true,
    width: validWidth(obj?.width) ? obj.width : 1080,
    format: obj?.format === 'jpg' ? 'jpg' : 'png',
    ratio: Object.hasOwn(pageRatios,obj?.ratio) ? obj.ratio : '3:4',
    pdf:obj?.pdf===true, pdfCredit:obj?.pdfCredit===true,
    pageNumbers: obj?.pageNumbers === true,
    author: {
      enabled:a.enabled === true, name:string(a.name), bio:string(a.bio),
      avatar:avatar.length <= 2*1024*1024 && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar) ? avatar : '',
      align:['left','center'].includes(a.align) ? a.align : 'right',
      position:a.position === 'top' ? 'top' : 'bottom'
    },
    watermark: {
      enabled:w.enabled === true, text:string(w.text),
      color:/^#[a-f0-9]{6}$/i.test(string(w.color)) ? w.color : '#cccccc',
      size:bounded(w.size,10,100,22), opacity:bounded(w.opacity,0,1,0.2),
      angle:bounded(w.angle,-180,180,30),
      density:['sparse','dense'].includes(w.density) ? w.density : 'medium'
    }
  };
}

// XZT-OB-001 Offsets refer to the original editor buffer, including CRLFs.
// Omitted ranges mean the full note. An empty selection must never export it.
function input(raw, ranges, origin) {
  let start = 0;
  if (/^\uFEFF?---[ \t]*\r?\n/.test(raw)) {
    const head = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(raw);
    if (!head) throw Error(t('请先补全笔记开头的属性分隔线'));
    start = head[0].length;
  }
  // XZT-OB-EXCERPT-001: normalize offsets before privacy filtering. Adjacent
  // or overlapping selections must never duplicate text or split a token.
  const spans=[];
  for(const {from,to} of ranges ? [...ranges].sort((a,b)=>a.from-b.from) : [{from:0,to:raw.length}]) {
    if(ranges && from>=to)continue;
    const last=spans.at(-1);
    if(last && from<=last.to)last.to=Math.max(last.to,to);
    else spans.push({from,to});
  }
  if (!spans.length) throw Error(t('请先选中要导出的文字'));
  // Resolve hidden ranges before slicing, including selections inside a URL.
  const hidden = [], targets=new Map(), offsets=[];
  const token = /%%[\s\S]*?(?:%%|$)|<!--[\s\S]*?(?:-->|$)|!?\[\[[^\]\n]+\]\]|!?\[(?:\\[\s\S]|[^\\\[\]]|\[(?:\\[\s\S]|[^\\\[\]])*\])*\]\(/g;
  token.lastIndex = start;
  for (let match; (match=token.exec(raw));) {
    const i=match.index, s=match[0];
    if(!ranges && (s.startsWith('[[#') || raw[token.lastIndex]==='#')){
      const left=raw.lastIndexOf('\n',i-1)+1,right=raw.indexOf('\n',i);
      const target=require('../src/pdf').localTarget(raw.slice(left,right<0?raw.length:right));
      if(target)targets.set(i,target);
    }
    const omit=(a,b,image=false)=>hidden.push({a,b,image});
    if (s.startsWith('%%') || s.startsWith('<!--')) {
      omit(i,token.lastIndex);
    } else if (s.endsWith(']]')) {
      if (s.startsWith('!')) omit(i,token.lastIndex,true);
      else {
        const pipe=s.lastIndexOf('|');
        omit(i,i+Math.max(2,pipe>=0 ? pipe+1 : s.lastIndexOf('/')+1));
        omit(token.lastIndex-2,token.lastIndex);
      }
    } else {
      let depth=1, end=token.lastIndex, closing='';
      while (depth && end<raw.length) {
        const c=raw[end++];
        if (c==='\\' && end<raw.length) end++;
        else if (closing) { if(c===closing) closing=''; }
        else if (c==='<' && !raw.slice(token.lastIndex,end-1).trim()) closing='>';
        else if ((c==='"' || c==="'") && /\s/.test(raw[end-2])) closing=c;
        else if (c==='(') depth++;
        else if (c===')') depth--;
      }
      if (depth) throw Error(t('链接括号未闭合，请先检查笔记中的链接'));
      if (s.startsWith('!') || s.includes('![')) omit(i,end,true);
      else {
        omit(i,i+1);
        omit(token.lastIndex-2,end);
      }
      token.lastIndex=end;
    }
  }
  // Link labels can contain comments. Scan independently because a whole
  // link is consumed as one token above. Overlapping hidden ranges form a union.
  for (const marker of [/%%[\s\S]*?(?:%%|$)/g, /<!--[\s\S]*?(?:-->|$)/g]) {
    marker.lastIndex=start;
    for (let m; (m=marker.exec(raw));) hidden.push({a:m.index,b:marker.lastIndex});
  }
  // Reference definitions may occur outside the selection or wrap onto the next line.
  const defs=/^ {0,3}\[([^\]\n]+)\]:[ \t]*(?:\r?\n[ \t]*)?[^\r\n]*/gm;
  defs.lastIndex=start;
  const keys=new Set();
  for(let m;(m=defs.exec(raw));){
    keys.add(m[1].toLowerCase());
    hidden.push({a:m.index,b:defs.lastIndex});
  }
  if(keys.size) {
    const refs=/\[([^\]\n]+)\]\[([^\]\n]*)\]/g;
    refs.lastIndex=start;
    for(let m;(m=refs.exec(raw));) {
      if(keys.has((m[2]||m[1]).toLowerCase())) {
        hidden.push({a:m.index,b:m.index+1},{a:m.index+1+m[1].length,b:refs.lastIndex});
      }
    }
  }
  hidden.sort((x,y)=>x.a-y.a || y.b-x.b);
  // XZT-OB-016 Record references separately, after privacy and selection checks.
  const attachments=[];
  let marker='\uE002';
  while(raw.includes(marker))marker+='\uE003';
  const literal=[];
  if(origin && raw.includes('![')){
    let fence='',begin;
    for(const m of raw.matchAll(/^.*$/gm)){
      const line=m[0], edge=/^\s*(```+|~~~+)/.exec(line)?.[1];
      if(fence){
        if(edge && edge[0]===fence[0] && edge.length>=fence.length) {
          literal.push([begin,m.index+line.length]); fence='';
        }
      }else if(edge){fence=edge;begin=m.index;}
      else if(line.includes('\x60') || line.replace(/!\[\[[^\]]+\]\]/g,'').includes('|'))
        literal.push([m.index,m.index+line.length]);
    }
    if(fence)literal.push([begin,raw.length]);
  }
  let warning=false;
  // Only inspect gaps for visibility. Never resolve an omitted attachment
  // or propagate its path, placeholder, or warning to the selected output.
  function visibleGap(cursor,end) {
    for(const {a,b,image} of hidden) {
      if(a>=end)break;
      if(b<=cursor)continue;
      if(image || /\S/.test(raw.slice(cursor,a)))return true;
      cursor=b;
    }
    return cursor<end && /\S/.test(raw.slice(cursor,end));
  }
  function excerpt({from,to}) {
    const end=Math.min(to,raw.length);
    let cursor=Math.max(from,start), value='';
    for (const {a,b,image} of hidden) {
      if (a>=end) break;
      if (b<=cursor) continue;
      if (a>cursor) value+=raw.slice(cursor,a);
      if(targets.has(a) && a>=cursor)offsets.push([value.length,targets.get(a)]);
      if (image && cursor<end) {
        const complete=origin && from<=a && b<=end && cursor<=a && attachments.length<64;
        const link=complete && !literal.some(([l,r])=>a>=l && a<r) &&
          require('./images').target(raw.slice(a,b));
        // XZT-REMOTE-001: an escaped marker or indented code is not an embed.
        const literalRemote=link && /^https?:\/\//i.test(link) &&
          (raw[a-1]==='\\' || /^(?: {4}|\t)/.test(raw.slice(raw.lastIndexOf('\n',a-1)+1,a)));
        if(link && !literalRemote) {
          const key=marker+attachments.length+marker;
          attachments.push({key,link});
          value+='\n\n'+key+'\n\n';
        } else {
          value+=t('〔嵌入内容〕');
          warning=true;
        }
      }
      cursor=b;
    }
    return value+(cursor<end ? raw.slice(cursor,end) : '');
  }
  const excerpts=[],anchors={};
  let previous;
  for(const span of spans) {
    const visible=excerpt(span);
    if(offsets.length){
      let line=0,at=visible.length-visible.trimStart().length;
      for(const [offset,target] of offsets){
        line+=visible.slice(at,offset).split(/\r\n?|\n/).length-1;
        anchors[line]=target;
        at=offset;
      }
    }
    const value=visible.replace(/^\* /gm,'- ').trim();
    if(!value)continue;
    if(!previous || visibleGap(previous.to,span.from))excerpts.push(value);
    else excerpts[excerpts.length-1]+='\n\n'+value;
    previous=span;
  }
  const text=excerpts.join('\n\n');
  warning ||= /^(?:\s*```|\s*>\s*\[!)/m.test(text);
  if (!text) throw Error(t('没有可排版的正文'));
  const extra=attachments.length?{attachments,origin}:{};
  if(offsets.length)extra.anchors=anchors;
  if(excerpts.length>1)extra.excerpts=excerpts;
  if(require('./tables').scan(text).partial) {
    return {...extra,text,warning:t('表格不完整，相关内容按文本显示。可连同表头和分隔行一起选择。')+(warning?t('部分内容以占位符显示。'):''),selection:!!ranges};
  }
  return {...extra,text,warning:warning?t('部分内容按文本或占位符显示，请检查预览'):'',selection:!!ranges};
}

// XZT-OB-005 A selected folder may be a watched folder or a removable disk.
// Do not re-create it when offline, and do not redirect output to a default.
async function checkDirectory(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || dir.includes('\0')) {
    throw Error(t('请选择本机的绝对目录'));
  }
  const selected=path.normalize(dir);
  try {
    if (!(await fs.stat(selected)).isDirectory()) throw Error();
    await fs.access(selected,fs.constants.W_OK | fs.constants.X_OK);
  } catch {
    throw Error(t('导出目录不可用或不可写，请在「设置 → 小纸条」中重新选择：')+selected);
  }
  return selected;
}

// Publish only complete files. A watcher can move an image right after this call.
// Hard linking within the same volume is atomic and refuses existing names.
async function publishFlat(dir, tmp, names) {
  const installed=[];
  try {
    for (const name of names) {
      const src=path.join(tmp,name+'.part'), dst=path.join(dir,name);
      await fs.link(src,dst);
      installed.push([src,dst]);
    }
  } catch (err) {
    for (const [src,dst] of installed) {
      const current=await fs.lstat(dst).catch(()=>null);
      const staged=await fs.stat(src);
      if (current && current.dev===staged.dev && current.ino===staged.ino) {
        await fs.unlink(dst).catch(()=>{});
      }
    }
    throw Error(t('导出未完成，请检查所选目录与权限：')+err.message);
  }
}

// XZT-OB-002 Stage the batch privately and expose it only after every image succeeds.
async function exportPages(dir, title, count, render, {flat=false,format='png'}={}) {
  if (!['jpg','png','pdf'].includes(format) || (format==='pdf' && count!==1)) throw Error(t('不支持的图片格式'));
  if (!(count>0)) throw Error(t('没有可导出的图卡'));
  const stem = Array.from(title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/^\.+/,'').trim() || t('小纸条')).slice(0,54).join('');
  if (flat) dir=await checkDirectory(dir);
  else await fs.mkdir(dir,{recursive:true});
  const tmp = await fs.mkdtemp(path.join(dir,'.xzt-'));
  const id=path.basename(tmp).slice(5);
  const batch=path.join(dir,stem+'-'+id);
  const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15);
  const prefix=flat ? [stem,stamp,id].join('_') : stem;
  const names=[];
  try {
    for (let i=0;i<count;i++) {
      const number = String(i+1).padStart(Math.max(2,String(count).length),'0');
      const name=format==='pdf'?prefix+'.pdf':prefix+'_'+number+'.'+format;
      names.push(name);
      await fs.writeFile(path.join(tmp,flat ? name+'.part' : name),await render(i),{flag:'wx'});
    }
    if (flat) {
      await publishFlat(dir,tmp,names);
      return dir;
    }
    await fs.rename(tmp,batch);
    return batch;
  } finally {
    await fs.rm(tmp,{recursive:true,force:true});
  }
}
// XZT-OB-008 Pagination is local to a single modal, even for older data.
function persistentPreferences(obj) {
  return preferences({...obj,mode:'long',pdf:false});
}
module.exports = {pageRatios,widthRange,validWidth,persistentPreferences,checkDirectory,input,preferences,exportPages,defaults,normalizeCustom};
