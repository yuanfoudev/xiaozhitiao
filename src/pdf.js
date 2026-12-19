(function () {
'use strict';

// XZT-PDF-002 Only a complete, local, standalone link can become a hit area.
// Keep the visible line number so another identical label cannot inherit a link.
function localTarget(line) {
  const entry=line.trim().replace(/^(?:[-*+] |\d+[.)]\s+)/,'');
  const wiki=/^\[\[#([^|\]]+)(?:\|[^\]]+)?\]\]$/.exec(entry);
  const md=/^\[[^\]]+\]\(#(.+)\)$/.exec(entry);
  if(wiki)return wiki[1];
  if(md)try{return decodeURIComponent(md[1]);}catch{return null;}
  return null;
}

function markRows(blocks) {
  for(const block of blocks){
    if(!block.depth && !block.pdfTarget)continue;
    const decorate=block.decorate;
    block.decorate=(row,cursor)=>{
      if(block.depth)row.heading={title:block.text,depth:block.depth};
      if(block.pdfTarget)row.target=block.pdfTarget;
      return decorate ? decorate(row,cursor) : cursor+row.text.length;
    };
  }
}

const key=s=>s.trim().normalize('NFC').toLowerCase().replace(/\s+/g,' ');
function navigation(model,logicalHeight,credit){
  const headings=[],links=[],targets=new Map(),pending=[];
  const add=(name,h)=>{
    const prev=targets.get(name);
    targets.set(name,prev===undefined||prev===h?h:null);
  };
  model.pages.forEach((lines,page)=>{
    for(const row of lines){
      if(row.heading && row.first){
        const h={...row.heading,page,y:row.y};
        headings.push(h);
        const name=key(h.title);
        add(name,h);
        add(name.replaceAll(' ','-'),h);
      }
      if(row.target){
        const height=(row.style||model.styles[row.kind]).height;
        pending.push({page,y:row.y,height,name:key(row.target)});
      }
    }
  });
  for(const item of pending){
    const target=targets.get(item.name);
    if(target)links.push({...item,target});
  }
  return {headings,links,logicalHeight,credit};
}

// A small fixed PDF vocabulary: JPEG pages, internal destinations, outlines
// and one opt-in URI. Never interpolate a user string into a PDF operator.
function titleHex(s){
  let hex='FEFF';
  for(let i=0;i<s.length;i++)hex+=s.charCodeAt(i).toString(16).padStart(4,'0');
  return hex;
}
const ref=n=>n+' 0 R';
const pageId=i=>3+3*i;
function drawCredit(ctx,nav,label,color,font,offset=23){
  ctx.save();
  ctx.font='500 22px '+font;
  ctx.fillStyle=color;
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillText(label,540,nav.logicalHeight-offset,370);
  ctx.restore();
}
function outline(headings,rootId,dest){
  const root={id:rootId,depth:0,children:[]},stack=[root],nodes=[root];
  for(const h of headings){
    while(stack.at(-1).depth>=h.depth)stack.pop();
    const parent=stack.at(-1);
    const node={...h,id:rootId+nodes.length,parent,children:[],prev:parent.children.at(-1)};
    if(node.prev)node.prev.next=node;
    parent.children.push(node);
    stack.push(node);
    nodes.push(node);
  }
  return nodes.map(n=>{
    const kids=n.children;
    let body=n===root?'/Type /Outlines':'/Title <'+titleHex(n.title)+'> /Parent '+ref(n.parent.id)+' /Dest '+dest(n);
    if(n.prev)body+=' /Prev '+ref(n.prev.id);
    if(n.next)body+=' /Next '+ref(n.next.id);
    if(kids.length)body+=' /First '+ref(kids[0].id)+' /Last '+ref(kids.at(-1).id)+' /Count '+(n===root?kids.length:-kids.length);
    return body;
  });
}

// XZT-PDF-001 Stream each JPEG before drawing the next page. No second layout.
async function* pdfStream(model,encode,{cli=false}={}){
  const project=cli?'https://github.com/yuanfoudev/xiaozhitiao':'https://github.com/yuanfoudev/obsidian-xiaozhitiao';
  const {count,nav,width,height}=model;
  const H=nav.logicalHeight/2;
  const dest=h=>'['+ref(pageId(h.page))+' /XYZ 0 '+Math.min(H,Math.ceil(H-h.y/2+8))+' 0]';
  const outlines=nav.headings.length>0,root=pageId(count);
  const offsets=[0];
  let pos=0;
  const emit=value=>{
    const data=typeof value==='string'?Uint8Array.from(value,c=>c.charCodeAt(0)):value;
    pos+=data.length;
    if(pos>9999999999)throw Error('PDF > 10 GB');
    return data;
  };
  const start=id=>{offsets[id]=pos;return emit(id+' 0 obj\n<< ');};
  const end=' >>\nendobj\n';
  yield emit('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  yield start(1);
  yield emit('/Type /Catalog /Pages 2 0 R'+(outlines?' /Outlines '+ref(root):'')+end);
  yield start(2);
  yield emit('/Type /Pages /Count '+count+' /Kids ['+Array.from({length:count},(_,i)=>ref(pageId(i))).join(' ')+']'+end);
  for(let i=0;i<count;i++){
    const id=pageId(i),annots=[];
    const hit=(x,y,w,h,action)=>annots.push('<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect ['+
      [x,H-y-h,x+w,H-y].map(v=>v.toFixed(2)).join(' ')+'] '+action+' >>');
    for(const l of nav.links)if(l.page===i)hit(12,l.y/2,516,l.height/2,'/Dest '+dest(l.target));
    // XZT-PDF-003 The visible credit and the link share the same opt-in flag.
    if(nav.credit && i===count-1)hit(175,H-(cli?40:21),190,20,'/A << /S /URI /URI ('+project+') >>');
    yield start(id);
    yield emit('/Type /Page /Parent 2 0 R /MediaBox [0 0 540 '+H+'] /Resources << /XObject << /Im '+ref(id+1)+
      ' >> >> /Contents '+ref(id+2)+(annots.length?' /Annots ['+annots.join(' ')+']':'')+end);
    const data=await encode(i);
    yield start(id+1);
    yield emit('/Type /XObject /Subtype /Image /Width '+width+' /Height '+height+
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>\nstream\n');
    yield emit(data);
    yield emit('\nendstream\nendobj\n');
    const commands='q 540 0 0 '+H+' 0 0 cm /Im Do Q\n';
    yield start(id+2);
    yield emit('/Length '+commands.length+' >>\nstream\n'+commands+'endstream\nendobj\n');
  }
  if(outlines){
    let id=root;
    for(const body of outline(nav.headings,root,dest)){yield start(id++);yield emit(body+end);}
  }
  const xref=pos;
  yield emit('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
const api={localTarget,markRows,navigation,drawCredit,pdfStream};
if(typeof module!=='undefined')module.exports=api;
else window.CardPDF=api;
})();
