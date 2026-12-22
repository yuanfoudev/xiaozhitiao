'use strict';
const {t}=require('./i18n');

// XZT-OB-018. Only process already filtered, selected text. Placeholders are
// single code points so the existing line breaker cannot split a formula.
function split(text) {
  const parts=[];
  let fence='',at=0;
  const pattern=/^ *(\x60{3,}|~{3,}).*$|\x60+|\\[\x60$\\]|\${1,}/gm;
  for(let m;(m=pattern.exec(text));) {
    const [,edge]=m;
    if(edge) {
      if(!fence)fence=edge;
      else if(edge.startsWith(fence))fence='';
      continue;
    }
    if(fence || m[0][0]==='\\')continue;
    const start=pattern.lastIndex;
    if(m[0][0]==='\x60') {
      const close=text.indexOf(m[0],start);
      if(close>=0 && !text.slice(start,close).includes('\n'))pattern.lastIndex=close+m[0].length;
      continue;
    }
    const display=m[0]==='$$';
    if(!display && (m[0]!=='$' || /\s/.test(text[start])))continue;
    let j=start;
    for(;j<text.length;j++) {
      if(text[j]==='\\'){j++;continue;}
      if(text[j]==='\n' && (!display || text[j+1]==='\n'))break;
      if(text[j]==='$')break;
    }
    if(!text.startsWith(m[0],j) || j===start)continue;
    if(!display && (/\s/.test(text[j-1]) || /[\d$]/.test(text[j+1])))continue;
    const end=j+m[0].length,tex=text.slice(start,j).trim();
    if(!tex)continue;
    parts.push(text.slice(at,m.index),{tex,display,raw:text.slice(m.index,end)});
    pattern.lastIndex=at=end;
  }
  parts.push(text.slice(at));
  return parts;
}

// Do not let user TeX load extensions, install macros, link out or inject HTML.
// Only inert MathML layout elements can reach the local image rasterizer.
function check(tex) {
  if(tex.length>2048 || /\\(?:require|usepackage|def|gdef|edef|xdef|let|newcommand|renewcommand|newenvironment|csname|href|url|class|cssId|style|html\w*|includegraphics|input|write|read|unicode|label|ref|tag|catcode|Declare\w*)\b/i.test(tex))
    throw Error('unsupported TeX');
}
const allowed=new Set('math mrow mi mn mo mtext ms mspace msqrt mroot mfrac msub msup msubsup mover munder munderover mtable mtr mtd mstyle mpadded mphantom menclose mmultiscripts mprescripts none'.split(' '));
async function raster(doc,mml,display) {
  const xml=new DOMParser().parseFromString(mml,'application/xml');
  const root=xml.documentElement;
  // MathJax's noundefined extension turns unknown commands into red text.
  if([...xml.querySelectorAll('mtext[mathcolor="red"]')].some(n=>n.textContent.startsWith('\\')))throw Error('unknown command');
  if(root.localName!=='math' || xml.querySelector('merror,parsererror,[data-mjx-error]'))throw Error('invalid formula');
  for(const node of [root,...root.querySelectorAll('*')]) {
    if(node.namespaceURI!=='http://www.w3.org/1998/Math/MathML'||!allowed.has(node.localName))throw Error('unsupported MathML');
    for(const attr of [...node.attributes]) {
      if(!/^(xmlns|display|displaystyle|scriptlevel|mathvariant|stretchy|fence|separator|accent|accentunder|movablelimits|largeop|columnalign|rowalign|linethickness|width|height|depth|lspace|rspace|symmetric|notation)$/.test(attr.name) || /url\s*\(/i.test(attr.value))
        node.removeAttributeNode(attr);
    }
  }
  const math=doc.importNode(root,true);
  const em=80;
  math.setAttribute('style','display:inline math;font: '+em+'px math;math-style:'+(display?'normal':'compact')+';color:black');
  const probe=doc.createElement('span');
  probe.style.cssText='position:fixed;left:-10000px;top:0;visibility:hidden;width:max-content;line-height:1;pointer-events:none';
  probe.appendChild(math);doc.body.appendChild(probe);
  let bounds;
  try {bounds=math.getBoundingClientRect();} finally {probe.remove();}
  const w=Math.ceil(bounds.width)+12,h=Math.ceil(bounds.height)+12;
  if(w<=12||h<=12||w>6000||h>2400||w*h>4000000)throw Error('formula too large');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><foreignObject x="6" y="6" width="'+(w-6)+'" height="'+(h-6)+'">'+
    new XMLSerializer().serializeToString(math)+'</foreignObject></svg>';
  const image=doc.createElement('img');
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await image.decode();
  const canvas=doc.createElement('canvas');canvas.width=w;canvas.height=h;
  const c=canvas.getContext('2d',{willReadFrequently:true});
  c.drawImage(image,0,0);
  if(!c.getImageData(0,0,w,h).data.some((v,i)=>i%4===3 && v>0))throw Error('empty formula');
  c.globalCompositeOperation='source-in';
  let last;
  return {w,h,em,display,paint(ctx,x,y,scale,color){
    if(color!==last){c.fillStyle=last=color;c.fillRect(0,0,w,h);}
    ctx.drawImage(canvas,x,y,w*scale,h*scale);
  }};
}

async function prepare(source,render) {
  if(!source.text.includes('$'))return source;
  const excerpts=[], math=new Map(),cache=new Map();
  let cp=0xe100, attempts=0,failed=false,pixels=0;
  for(const value of source.excerpts||[source.text]) {
    let text='';
    for(const part of split(value)) {
      if(typeof part==='string'){text+=part;continue;}
      try {
        check(part.tex);
        if(!cache.has(part.raw)){
          if(++attempts>100 || pixels>12000000)throw Error('math budget');
          const formula=await render(part.tex,part.display);
          pixels+=formula.w*formula.h;
          cache.set(part.raw,formula);
        }
        while(source.text.includes(String.fromCharCode(cp)))cp++;
        if(cp>0xf8ff)throw Error('math markers');
        const key=String.fromCharCode(cp++);
        math.set(key,cache.get(part.raw));
        text+=part.display?'\n\n'+key+'\n\n':key;
      }catch{
        failed=true;
        text+=part.raw.split('\n').map(s=>'\x60'+s+'\x60').join('\n');
      }
    }
    excerpts.push(text);
  }
  const warning=[source.warning,failed?t('部分公式无法排版，已保留原文。'):''].filter(Boolean).join(' ');
  return {...source,text:excerpts.join('\n\n'),excerpts,math,warning};
}

async function load(source,doc,loadMathJax) {
  let ready;
  return prepare(source,async(tex,display)=>{
    await (ready??=loadMathJax());
    const mj=doc.defaultView.MathJax;
    const mml=await (mj.tex2mmlPromise||mj.tex2mml).call(mj,tex,{display});
    return raster(doc,mml,display);
  });
}

function place(blocks,theme,info) {
  if(!info.math?.size)return;
  for(const b of blocks){
    const eq=info.math.get(b.text);
    if(!eq?.display)continue;
    const size=theme.styles.body.size*(info.fontScale||1);
    const scale=Math.min(size*1.25/eq.em,(1080-2*theme.x)/eq.w,(theme.unsignedBottom-theme.top-(b.leading?.height||0)-1)/eq.h);
    const height=Math.ceil(eq.h*scale);
    Object.assign(b,{lines:[''],style:{...theme.styles.body,pad:0,height},continuation:false,
      paint(ctx,line){eq.paint(ctx,(1080-eq.w*scale)/2,line.y,scale,theme.palette.ink);}
    });
  }
}
module.exports={split,check,prepare,load,place};
