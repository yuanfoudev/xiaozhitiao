'use strict';
// XZT-WEB-001 Keep decoded images only while referenced by the current draft.
// Auto-load only parsed HTTPS embeds. A failed URL needs an explicit retry.
function imagePanel(refresh,tr){
  const el=id=>document.getElementById(id);
  const cache=new Map(),failed=new Map();
  const load=el('load'),replace=el('replace'),file=el('file');
  let links=[],pending,chosen,controller,active;
  function host(link){
    try{
      const url=new URL(link);
      const name=url.hostname;
      if(url.protocol!=='https:'||url.username||url.password||url.port||
        !name.includes('.')||/(^|\.)(localhost|local|internal|lan)\.?$|^\d+\.\d+\.\d+\.\d+$/.test(name))return '';
      return name;
    }catch{return ''}
  }
  const viewer=link=>/^(www\.)?ibb\.co$/i.test(host(link));
  const available=link=>host(link)&&!viewer(link);
  function update(){
    const missing=links.filter(link=>!cache.has(link));
    pending=missing[0];
    const remote=missing.filter(available);
    el('media').hidden=!missing.length||!!controller;
    load.hidden=!remote.length;
    load.disabled=!!controller;
    replace.hidden=!pending||!!controller;
    if(!pending||controller)return;
    const msg=viewer(pending)?tr('ImgBB 分享页，请换用 i.ibb.co 图片直链或选择原图。','ImgBB share page. Use an i.ibb.co image URL or choose the original file.'):
      !host(pending)?tr('请使用 HTTPS 图片直链或选择本地图片。','Use an HTTPS image URL or a local file.'):
      tr('外部图片来自 ','External image from ')+host(pending);
    el('feedback').textContent=failed.get(pending)||msg;
    load.textContent=tr('重试','Retry');
    load.title=[...new Set(remote.map(host))].join(', ');
    replace.title=pending;
  }
  function prepare(source){
    links=[...new Set((source.attachments||[]).map(a=>a.link))];
    for(const [link,image] of cache)if(!links.includes(link)){image.close();cache.delete(link)}
    for(const link of failed.keys())if(!links.includes(link))failed.delete(link);
    if(controller&&!links.includes(active)){
      controller.abort();
      controller=null;
    }
    const fresh=links.filter(link=>available(link)&&!cache.has(link)&&!failed.has(link));
    if(fresh.length&&!controller)resolve(fresh);
    source.images=new Map();
    for(const {key,link} of source.attachments||[]){
      if(cache.has(link))source.images.set(key,cache.get(link));
      else source.text=source.text.replace(key,controller?'…':tr('〔图片未加载〕','[Image unavailable]'));
    }
    update();
    return source;
  }
  // Adapter for the byte reads used by the OB image size inspector.
  async function decode(blob){
    if(blob.size>16*1024*1024)throw Error('size');
    const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer);
    const budget=48000000-[...cache.values()].reduce((n,img)=>n+img.width*img.height,0);
    const info=Xzt.inspect(Object.assign(bytes,{
      readBigUInt64BE:i=>view.getBigUint64(i),readUInt32BE:i=>view.getUint32(i),
      readUInt16BE:i=>view.getUint16(i),readUInt16LE:i=>view.getUint16(i,true),
      readUIntLE:i=>view.getUint16(i,true)+view.getUint8(i+2)*65536,
      toString:(_,a,b)=>String.fromCharCode(...bytes.subarray(a,b))
    }),budget);
    return createImageBitmap(new Blob([bytes],{type:info.type}));
  }
  async function fetchImage(url,signal,budget){
    const res=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',mode:'cors'});
    if(!res.ok||!res.body)throw Error('http');
    const reader=res.body.getReader(),chunks=[];
    let size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      budget.left-=value.byteLength;
      if(size>16*1024*1024||budget.left<0){await reader.cancel();throw Error('size')}
      chunks.push(value);
    }
    return new Blob(chunks);
  }
  async function resolve(list,local){
    if(controller)return;
    const job=controller=new AbortController();
    const timeout=setTimeout(()=>job.abort(),30000),budget={left:32*1024*1024};
    update();
    try{
      for(const link of list){
        if(!links.includes(link))continue;
        active=link;
        try{
          const image=await decode(local||await fetchImage(link,job.signal,budget));
          if(job.signal.aborted||!links.includes(link)){image.close();throw Error('aborted')}
          cache.set(link,image);
          failed.delete(link);
        }catch(e){
          if(controller!==job)break;
          failed.set(link,e.message==='size'?tr('图片过大，请压缩后重试。','Image too large. Try a smaller file.'):
            local?tr('请选择有效的 PNG、JPG 或 WebP。','Choose a valid PNG, JPG or WebP.'):
            tr('图片加载失败，请检查直链、跨域权限或改用本地图片。','Check the image URL and CORS permissions, or choose a local file.'));
          if(job.signal.aborted||budget.left<=0)break;
        }
      }
    }finally{
      clearTimeout(timeout);
      if(controller===job){
        if(job.signal.aborted||budget.left<=0){
          for(const link of list)if(links.includes(link)&&!cache.has(link)&&!failed.has(link))
            failed.set(link,tr('本次加载超时或超过大小限制，请重试。','Batch timed out or exceeded the size limit. Retry.'));
        }
        controller=null;
        refresh();
      }
    }
  }
  load.onclick=()=>resolve(links.filter(l=>!cache.has(l)&&available(l)));
  replace.onclick=()=>{chosen=pending;file.click()};
  file.onchange=()=>{
    if(file.files.length&&chosen===pending)resolve([chosen],file.files[0]);
    file.value='';
  };
  return {prepare,missing:()=>!!pending};
}
