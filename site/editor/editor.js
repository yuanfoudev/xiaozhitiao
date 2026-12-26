'use strict';
const {compose,ui,themes,i18n,sample}=window.Xzt;
const $=id=>document.getElementById(id);
const input=$('input'),stage=$('stage'),paper=$('paper'),main=document.querySelector('main');
const englishSample=`# A Saturday Walk by the River

## By the bridge

The breakfast shops were just opening. I bought a hot bun and sat by the stone bridge. Across the river, a man in blue was playing the flute. Every few bars he stopped to turn a page.

> A good reason to get up early is that you get to hear the same tune several times.

## After the rain

I waited under the eaves for ten minutes, watching rain drip into a flowerpot. By the time it stopped, the cat at my feet was asleep.

Children were hopping over puddles on the slippery flagstones. A boy folded an old worksheet into a boat and followed it all the way down the street.

## Home

By the time I crossed the bridge again the streetlights were on. The man with the flute was still there. This time he played the whole tune without stopping. A vendor packing up his stall clapped twice.

The bun shop had closed. A chalkboard outside announced tomorrow’s fresh bamboo shoots, with two plump buns drawn in the corner.

At home I drew a map of my walk. Just one winding line, and a small star at each of the four places I stopped.`;
const prefs={theme:'yuanfou',size:'medium',mode:'pages',format:'png',ratio:'3:4'};
let en=location.pathname.startsWith('/en/')||new URLSearchParams(location.search).get('lang')==='en';
let sheet,index=0,timer,ready=false,edited=false;
const tr=(zh,english)=>en?english:zh;
const media=imagePanel(render,tr);
const labels=[...document.querySelectorAll('[data-en]')].map(el=>[el,el.dataset.zh??el.content??el.textContent]);
function group(id,key,choices){
  $(id).replaceChildren();
  for(const [value,label] of choices){
    const b=id==='themes'?ui.swatch(document,value,label,false):document.createElement('button');
    if(id!=='themes')b.textContent=label;
    b.dataset.value=value;
    b.onclick=()=>{prefs[key]=value;render()};
    $(id).append(b);
  }
}
function language(english){
  en=english;
  i18n.setLanguage(en?'en':'zh');
  document.documentElement.lang=tr('zh-CN','en');
  const path=tr('/editor/','/en/editor/');
  if(location.pathname!==path)history.replaceState(null,'',path);
  const canonical=document.querySelector('[rel=canonical]');
  canonical.href=new URL(path,canonical.href).href;
  document.querySelector('[property="og:url"]').content=canonical.href;
  document.querySelector('[property="og:image"]').content=new URL(tr('/assets/og.png','/assets/en/og.png'),canonical.href).href;
  $('home').href=tr('/','/en/');
  for(const [el,zh] of labels){
    if(el.tagName==='META')el.content=tr(zh,el.dataset.en);
    else el.textContent=tr(zh,el.dataset.en);
  }
  for(const b of $('lang').children)b.setAttribute('aria-pressed',(b.lang==='en')===en);
  input.placeholder=tr('粘贴文字或 Markdown','Paste text or Markdown');
  $('prev').ariaLabel=tr('上一张','Previous page');
  $('next').ariaLabel=tr('下一张','Next page');
  if(!edited)input.value=tr(sample,englishSample);
  updateClear();
  group('themes','theme',Object.entries(themes).map(([id,t])=>[id,i18n.t(t.label)]));
  group('size','size',ui.sizes.map((s,i)=>[s,tr(['小','中','大'][i],['S','M','L'][i])]));
  group('format','format',['png','jpg','pdf'].map(f=>[f,f.toUpperCase()]));
  group('mode','mode',[['long',tr('长图','Long')],['pages',tr('分页','Pages')]]);
  render();
}
for(const b of $('lang').children)b.onclick=()=>{
  language(b.lang==='en');
};
function resize(){
  if(!sheet||!stage.clientWidth)return;
  const width=Math.min(stage.clientWidth-36, sheet.width,
    prefs.mode==='long'?Infinity:(stage.clientHeight-40)*sheet.width/sheet.height);
  paper.style.width=Math.max(1,width)+'px';
}
new ResizeObserver(resize).observe(stage);
function invalidate(message){
  if(sheet)sheet.canvas.width=1;
  sheet=null;
  paper.replaceChildren();
  paper.hidden=true;
  $('message').hidden=false;
  $('message').textContent=message;
  $('prev').disabled=$('next').disabled=$('save').disabled=true;
  $('page').textContent='—';
  $('note').textContent='';
}
function show(n){
  if(!sheet)return;
  index=Math.max(0,Math.min(n,sheet.count-1));
  paper.replaceChildren(sheet.draw(index));
  paper.hidden=false;
  $('message').hidden=true;
  stage.scrollTop=0;
  resize();
  $('prev').disabled=!index;
  $('next').disabled=index===sheet.count-1;
  $('page').textContent=(index+1)+' / '+sheet.count;
  $('save').disabled=media.missing();
  if(media.missing()){
    $('note').textContent='';
    return;
  }
  if(prefs.pdf){
    $('note').textContent=tr('合册 · '+sheet.count+' 页','All pages · '+sheet.count);
    return;
  }
  $('note').textContent=sheet.warning||sheet.width+' × '+sheet.height+' px'+(sheet.count>1?tr(' · 当前页',' · Current page'):'');
}
function render(){
  clearTimeout(timer);
  const long=prefs.mode==='long';
  if(long&&prefs.format==='pdf')prefs.format='png';
  $('format').lastElementChild.hidden=long;
  prefs.pdf=prefs.format==='pdf';
  $('save').textContent=tr('下载 ','Download ')+prefs.format.toUpperCase();
  for(const [id,key] of [['format','format'],['themes','theme'],['size','size'],['mode','mode']])
    for(const b of $(id).children)b.setAttribute('aria-pressed',b.dataset.value===prefs[key]);
  $('ratioRow').hidden=prefs.mode==='long';
  $('count').textContent=Array.from(input.value).length+tr(' 字',' characters');
  invalidate(tr('正在排版…','Rendering…'));
  if(!ready)return;
  if(!input.value.trim()){media.prepare({});return invalidate(tr('输入文字后就能看到预览','Add text to preview a card'));}
  try{
    const source=media.prepare(Xzt.parse(input.value,null,'web.md'));
    sheet=compose(document,source,prefs);
    show(index);
  }catch(err){media.prepare({});invalidate(err.message)}
}
function updateClear(){
  $('clear').textContent=input.value?tr('清空','Clear'):tr('载入示例','Load sample');
}
input.oninput=()=>{
  $('media').hidden=true;
  edited=true;
  index=0;
  updateClear();
  $('prev').disabled=$('next').disabled=$('save').disabled=true;
  clearTimeout(timer);
  timer=setTimeout(render,140);
};
$('clear').onclick=()=>{
  const load=!input.value;
  input.value=load?tr(sample,englishSample):'';
  input.oninput();
  edited=!load;
  render();
  input.focus();
};
$('ratio').onchange=()=>{prefs.ratio=$('ratio').value;render()};
$('prev').onclick=()=>show(index-1);
$('next').onclick=()=>show(index+1);
[...$('tabs').children].forEach((tab,i)=>tab.onclick=()=>{
  main.classList.toggle('view',!!i);
  for(const b of $('tabs').children)b.setAttribute('aria-pressed',b===tab);
  resize();
});
function encode(canvas,type){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(blob&&blob.type===type)resolve(blob);
    else reject(Error('encoding'));
  },type,0.95));
}
async function booklet(){
  const chunks=[];
  for await(const part of Xzt.pdfStream(sheet,async i=>{
    $('save').textContent=(i+1)+' / '+sheet.count;
    const jpeg=await encode(sheet.draw(i),'image/jpeg');
    return new Uint8Array(await jpeg.arrayBuffer());
  }))chunks.push(part);
  return new Blob(chunks,{type:'application/pdf'});
}
$('save').onclick=async()=>{
  if(!sheet||media.missing()||main.inert)return;
  const filename=prefs.pdf?'xiaozhitiao.pdf':'xiaozhitiao-'+(index+1)+'.'+prefs.format;
  const header=document.querySelector('header');
  main.inert=header.inert=true;
  const label=$('save').textContent;
  try{
    const blob=prefs.pdf?await booklet():await encode(sheet.canvas,prefs.format==='jpg'?'image/jpeg':'image/png');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=filename;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }catch{
    $('note').textContent=tr('导出失败，请缩短内容后重试','Export failed. Try a shorter note.');
  }finally{
    main.inert=header.inert=false;
    $('save').textContent=label;
    if(prefs.pdf)sheet.draw(index);
  }
};
language(en);
Promise.allSettled([500,700].map(weight=>document.fonts.load(weight+' 32px XztSerif'))).then(()=>{ready=true;render()});

// Reveal the scroll thumb during wheel, keyboard and touch scrolling.
for(const box of [input,stage,document.querySelector('.panel'),$('media')]){
  let hide;
  box.addEventListener('scroll',()=>{
    box.classList.add('scrolling');
    clearTimeout(hide);
    hide=setTimeout(()=>box.classList.remove('scrolling'),750);
  },{passive:true});
}
