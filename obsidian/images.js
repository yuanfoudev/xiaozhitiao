'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {t}=require('./i18n');
const {batch,dimensions,inspect}=require('../src/remote-images');

// XZT-OB-016 Only a complete embed in the exported range can request an
// attachment. Never turn a remote URL, an arbitrary path or raw HTML into src.
function target(token) {
  const wiki=token.startsWith('![[');
  if(!wiki && !token.startsWith('!['))return;
  let link;
  if(wiki) link=token.slice(3,-2).split('|')[0].trim();
  else {
    const start=token.indexOf('](');
    if(start<0)return;
    link=token.slice(start+2,-1).trim().replace(/\s+["'][^"']*["']$/,'');
    if(link.startsWith('<') && link.endsWith('>'))link=link.slice(1,-1);
    if(/^https?:\/\//i.test(link))return link.replace(/\\([()])/g,'$1');
    try { link=decodeURIComponent(link.replace(/\\([()])/g,'$1')); } catch {return;}
  }
  if(!link || /[:\\?#\x00-\x1f]/.test(link) || link.startsWith('/') || !/\.(png|jpe?g|webp)$/i.test(link))return;
  return link;
}

function inside(base,file) {
  const rel=path.relative(base,file);
  return rel && !path.isAbsolute(rel) && rel.split(path.sep).every(part=>!part.startsWith('.'));
}

async function attachment(app,link,origin) {
  const {vault,metadataCache}=app;
  const resolved=path.posix.join(path.posix.dirname(origin),link);
  if(resolved.startsWith('../'))throw Error('outside');
  const file=/^\.{1,2}\//.test(link) ? vault.getAbstractFileByPath(resolved) :
    metadataCache.getFirstLinkpathDest(link,origin) || vault.getAbstractFileByPath(resolved);
  if(!file?.extension || !/^(png|jpg|jpeg|webp)$/i.test(file.extension))throw Error('missing');
  const root=await fs.realpath(vault.adapter.getBasePath());
  const full=path.resolve(root,file.path);
  if(!inside(root,full))throw Error('outside');
  const real=await fs.realpath(full);
  if(!inside(root,real))throw Error('outside');
  return real;
}

async function decode(file,budget) {
  const stat=await fs.stat(file);
  if(!stat.isFile() || stat.size>16*1024*1024)throw Error('size');
  return bitmap(await fs.readFile(file),budget);
}

async function bitmap(bytes,budget) {
  const {w,h,type}=inspect(bytes,budget);
  const image=await createImageBitmap(new Blob([bytes],{type}));
  if(image.width*image.height!==w*h) {
    image.close();
    throw Error('unexpected image size');
  }
  return image;
}

// Probe an isolated pixel before drawing any browser-loaded image into the
// export canvas. A tainted probe is discarded without affecting the preview.
async function reuse(element,link,budget) {
  if(!element || !element.complete || element.currentSrc!==new URL(link).href)return;
  const w=element.naturalWidth,h=element.naturalHeight;
  if(!w || !h || w*h>Math.min(24000000,budget) || Math.max(w,h)>32768)return;
  const probe=element.ownerDocument.createElement('canvas');
  probe.width=probe.height=1;
  const ctx=probe.getContext('2d');
  ctx.drawImage(element,0,0,1,1);
  ctx.getImageData(0,0,1,1);
  const image=await createImageBitmap(element);
  if(image.width*image.height===w*h)return image;
  image.close();
}

async function loadImages(source,app,load=decode,allow=false,signal) {
  if(!source.attachments?.length)return source;
  const images=new Map(), cache=new Map();
  const excerpts=[...(source.excerpts||[source.text])];
  let budget=48000000, failed=false, skipped=false;
  const download=allow ? batch(signal) : null;
  for(const {key,link,element} of source.attachments) {
    const remote=/^https?:\/\//i.test(link);
    try {
      if(remote && !download)throw Error('offline');
      const file=remote ? link : await attachment(app,link,source.origin);
      if(!cache.has(file)) {
        cache.set(file,null);
        let image;
        if(remote){
          try {image=await reuse(element,link,budget);} catch { /* cross-origin */ }
          if(!image)image=await bitmap(await download(link),budget);
        }else image=await load(file,budget);
        budget-=image.width*image.height;
        cache.set(file,image);
      }
      if(!cache.get(file))throw Error('missing');
      images.set(key,cache.get(file));
    } catch {
      const index=excerpts.findIndex(s=>s.includes(key));
      if(index>=0)excerpts[index]=excerpts[index].replace(key,t('〔嵌入内容〕'));
      if(remote)skipped=true;else failed=true;
    }
  }
  const warning=[source.warning,skipped?t('网络图片未加载，已用占位符代替。'):'',failed?t('部分本地图片缺失、过大或无法读取，已用占位符代替。'):''].filter(Boolean).join(' ');
  return {...source,text:excerpts.join('\n\n'),excerpts,warning,images,attachments:undefined};
}

function releaseImages(source) {
  if(!source.images)return;
  for(const image of new Set(source.images.values()))image.close();
  source.images.clear();
}

function placeImages(blocks,images,theme) {
  if(!images?.size)return;
  for(const [i,b] of blocks.entries()) {
    const image=images.get(b.text);
    if(!image)continue;
    const scale=Math.min((1080-2*theme.x)/image.width,(theme.unsignedBottom-theme.top-(b.leading?.height||0)-1)/image.height);
    const w=image.width*scale,h=image.height*scale;
    Object.assign(b,{kind:'body',lines:[''],continuation:false,
      style:{...theme.styles.body,height:Math.ceil(h),pad:0},
      paint(ctx,line){ctx.drawImage(image,(1080-w)/2,line.y,w,h);}
    });
    if(blocks[i+1])blocks[i+1].continuation=false;
  }
}
module.exports={target,dimensions,attachment,loadImages,placeImages,releaseImages};
