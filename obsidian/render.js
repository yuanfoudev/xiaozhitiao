'use strict';
const {t}=require('./i18n');
const {totalmem} = require('node:os');
const themes = require('../src/themes');
const layout = require('../src/layout');
const engine = require('../src/engine');
const inline=require('./inline');
const pdf=require('../src/pdf');
const { preferences, pageRatios } = require('./support');

const logicalWidth = 1080, pageHeight = 1440;
const fonts = {
  pingfang: '"PingFang SC", system-ui, sans-serif',
  classic: 'Georgia, "PingFang SC", "Hiragino Sans GB", sans-serif',
  sans: 'system-ui, "PingFang SC", sans-serif',
  serif: '"XztSerif", ' + themes.yuanfou.fallback
};

function customTheme({paper,ink,fontSize,lineHeight,padding}) {
  const base = themes.yuanfou;
  const styles = {};
  for (const [key,style] of Object.entries(base.styles)) {
    const size=fontSize ? style.size*fontSize/base.styles.body.size : style.size;
    // Preserve the note's distinct heading, body and quote metrics until edited.
    const height=lineHeight==null ? style.height*(fontSize ? fontSize/base.styles.body.size : 1)
      : fontSize ? size*lineHeight : Math.round(size*lineHeight);
    styles[key] = {...style,size,height};
  }
  return {
    ...base, x:padding, top:padding, bottom:pageHeight-padding, styles,
    palette:paper.toLowerCase()===base.palette.paper.toLowerCase() && ink.toLowerCase()===base.palette.ink.toLowerCase()
      ? base.palette : {paper,ink,muted:ink,quote:ink+'0D',bar:ink+'66'},
    header(ctx) {
      ctx.fillStyle=this.palette.paper;
      ctx.fillRect(0,0,logicalWidth,this.pageHeight);
    }
  };
}

function tooTall(reason=t('画布无法容纳全文')) {
  return Object.assign(Error(reason+t('，可调小字号、缩短选区或选择分页')),{code:'TOO_TALL'});
}

// Position the avatar and both text rows as one unit within the theme margins.
function signature(ctx,theme,author,avatar,y,family) {
  const name=author.name.trim(), bio=author.bio.trim();
  const rows=[];
  if (name) rows.push({text:name,font:'700 34px '+family,color:theme.palette.ink});
  if (bio) rows.push({text:bio,font:'500 26px '+family,color:theme.palette.muted});
  ctx.save();
  const room=logicalWidth-2*theme.x;
  const offset=avatar ? 80+(rows.length ? 20 : 0) : 0;
  const width=Math.min(room-offset,Math.max(0,...rows.map(row=>{
    ctx.font=row.font;
    return ctx.measureText(row.text).width;
  })));
  const x=theme.x+(room-offset-width)*({left:0,center:0.5,right:1}[author.align]);
  if (avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x+40,y,40,0,2*Math.PI);
    ctx.clip();
    ctx.drawImage(avatar,x,y-40,80,80);
    ctx.restore();
  }
  rows.forEach((row,i)=>{
    ctx.textAlign='left';
    ctx.font=row.font;
    ctx.fillStyle=row.color;
    ctx.fillText(row.text,x+offset,y+(rows.length===1 ? 0 : i ? 22 : -18),width);
  });
  ctx.restore();
}

function watermark(ctx,w,height) {
  const text=w.text.trim();
  if (!w.enabled || !text || !w.opacity) return;
  ctx.save();
  ctx.font='500 '+w.size+'px '+fonts.sans;
  ctx.fillStyle=w.color;
  ctx.globalAlpha=w.opacity;
  ctx.textAlign='center';
  const step={sparse:500,medium:350,dense:230}[w.density];
  const width=Math.min(step-40,ctx.measureText(text).width);
  const pitch=Math.max(step*0.66,w.size+30);
  const angle=-w.angle*Math.PI/180;
  // Rotate each tile independently so work stays linear even for long notes.
  const reach=Math.abs(Math.sin(angle))*width/2+w.size;
  for (let row=-Math.floor((height/2+reach)/pitch);row*pitch<=height/2+reach;row++) {
    const origin=logicalWidth/2+(row%2 ? step/2 : 0);
    for (let x=origin-Math.ceil(origin/step)*step;x<logicalWidth+step/2;x+=step) {
      ctx.save();
      ctx.translate(x,height/2+row*pitch);
      ctx.rotate(angle);
      ctx.fillText(text,0,0,width);
      ctx.restore();
    }
  }
  ctx.restore();
}

// XZT-OB-EXCERPT-001: reserve the ellipsis with the next block, even at page top.
const excerptEllipsis={
  height:116,
  paint(ctx,line,theme,info) {
    ctx.save();
    ctx.fillStyle=theme.palette.muted;
    ctx.globalAlpha=.76;
    ctx.font='500 '+(theme.styles.body.size*info.fontScale)+'px '+info.family;
    ctx.textAlign='left';
    ctx.textBaseline='alphabetic';
    // Center the ink, including fonts whose ellipsis sits near the baseline.
    const m=ctx.measureText('…');
    const x=540+(m.actualBoundingBoxLeft-m.actualBoundingBoxRight)/2;
    const y=line.y+line.style.height/2+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2;
    ctx.fillText('…',x,y);
    ctx.restore();
  }
};

// XZT-OB-003 Preview and export use the same fitted lines and canvas.
function compose(doc, source, prefs) {
  const {theme:key,size:preset,mode,custom,width,ratio,pageNumbers,pdf:isPdf,pdfCredit,author,showFilename,watermark:mark}=preferences(prefs);
  // Older custom styles inherit the preset. An explicit size is already scaled.
  const size=key==='custom' && custom.fontSize ? 'medium' : preset;
  const base=key==='custom' ? customTheme(custom) : themes[key];
  const long=mode==='long', scale=width/logicalWidth;
  const info={name:'',avatar:null,alignTop:long,family:key==='custom'?fonts[custom.font]:fonts.serif};
  const tables=require('./tables');
  const grids=new Map(),blocks=[],levels=[];
  // Parse each visible excerpt separately. No sentinel text reaches the
  // renderer and a fence or a table cannot swallow the next excerpt.
  for(const value of source.excerpts||[source.text]) {
    const sourceLines=[],targets=new Map();
    const parsed=tables.scan(value,grids,source.text,sourceLines);
    let blockIndex=0,quoted=false;
    let first=!blocks.length,fence='';
    const normalized=parsed.plain.split(/\r?\n/).map((line,index)=>{
      const trimmed=line.trim(),edge=/^(\x60{3,}|~{3,})/.exec(trimmed)?.[1];
      if(edge) {
        if(!fence)fence=edge;
        else if(edge.startsWith(fence))fence='';
      }
      const isQuote=trimmed.startsWith('> ');
      const addsBlock=trimmed && trimmed!=='---' && !(quoted && isQuote);
      quoted=isQuote;
      if(addsBlock){
        const target=source.anchors?.[sourceLines[index]];
        if(!fence && target)targets.set(blockIndex,target);
        blockIndex++;
      }
      if(!trimmed)return line;
      const title=first;
      first=false;
      const heading=/^(#{1,6})[ \t]+(.+)$/.exec(trimmed);
      if(!heading)return line;
      if(fence)return '\u200b'+line;
      levels.push(heading[1].length);
      return (title && heading[1]==='#'?'# ':'## ')+heading[2];
    }).join('\n');
    const part=layout.parse(normalized).blocks;
    for(const [i,target] of targets)if(part[i])part[i].pdfTarget=target;
    if(blocks.length && part.length)part[0].leading=excerptEllipsis;
    for(const block of part)blocks.push(block);
  }
  info.math=source.math;
  let headingIndex=0;
  for(const block of blocks)if(block.kind==='title'||block.kind==='heading')block.depth=levels[headingIndex++];
  if (!blocks.length) throw Error(t('没有可排版的正文'));
  const title=showFilename && !source.selection && source.title?.trim();
  if (title && title!==blocks[0].text) {
    if (blocks[0].kind==='title') blocks[0].kind='heading';
    blocks.unshift({kind:'title',text:title});
  }
  const canvas=doc.createElement('canvas');
  const ctx=canvas.getContext('2d');
  if (!ctx) throw Error(t('当前环境无法绘制图卡'));

  // Keep shared engine coordinates at 1080 regardless of export resolution.
  const avatar=author.avatar && source.avatarImage;
  const signed=author.enabled && (author.name.trim() || author.bio.trim() || avatar);
  // XZT-OB-RATIO-001. Horizontal cards still paginate at the configured
  // width. Keep template borders clear without consuming the whole short edge.
  const [rw,rh]=pageRatios[ratio];
  const landscape=!long && rw>rh;
  const outputHeight=Math.ceil(width*rh/rw);
  let logicalHeight=long ? Number.MAX_SAFE_INTEGER : landscape ? outputHeight/scale : logicalWidth*rh/rw;
  const compact=logicalHeight<600;
  const authorSpace=compact?96:120;
  const above=signed && author.position==='top' ? authorSpace : 0;
  const below=signed && !above ? authorSpace : 0;
  const numbers=!long && pageNumbers ? (compact?38:56) : 0;
  const limit=landscape ? Math.max(logicalHeight*.18,key==='easy'?94:88) : Infinity;
  const top=Math.min(base.top,limit);
  const margin=Math.min(pageHeight-(base.unsignedBottom||base.bottom),limit);
  const theme={...base,top:top+above,unsignedBottom:logicalHeight-margin-below-numbers};
  theme.highlight=inline.markColor(key,theme.palette.ink);
  theme.codePaper=theme.palette.ink+'1A';
  const factor=size==='small' ? 0.85 : size==='large' ? 1.25 : 1;
  // A custom line height can exceed the entire landscape text area.
  // Cap only the metrics that cannot fit a single line, keeping prefs intact.
  const room=theme.unsignedBottom-theme.top;
  if(landscape){
    theme.styles={...base.styles};
    for(const [kind,s] of Object.entries(base.styles)){
      const maximum=(room-2*(s.pad||0)-1)/factor;
      if(s.height>maximum)theme.styles[kind]={...s,height:maximum,size:Math.min(s.size,maximum/1.15)};
    }
  }
  info.fontScale=factor;
  for(const block of blocks) {
    if(block.kind!=='heading'||!block.depth)continue;
    const base=block.depth===1?theme.styles.title:theme.styles.heading;
    const ratio=factor*(1-Math.max(0,block.depth-2)*.065);
    block.style={...base,size:base.size*ratio,height:base.height*ratio,gap:theme.styles.heading.gap};
  }
  require('./math').place(blocks,theme,info);
  inline.prepare(blocks,info,theme);
  require('./images').placeImages(blocks,source.images,theme);
  const expanded=grids.size?tables.expand(ctx,blocks,grids,theme,info,size):{blocks};
  // XZT-PDF-002 Excerpts cannot import the note outline, even on Select All.
  if(!long && isPdf && !source.selection)pdf.markRows(expanded.blocks);
  const fitted=engine.fit(ctx,expanded.blocks,theme,info,size,layout);
  if (!fitted.pages.length) throw Error(t('没有可排版的正文'));
  if (long) {
    if (fitted.pages.length!==1) throw tooTall();
    const last=fitted.pages[0].at(-1);
    const style=last.style || fitted.styles[last.kind];
    logicalHeight=Math.ceil(last.y+style.height+(style.pad||0)+margin+below);
  }
  theme.pageHeight=logicalHeight;
  const height=long ? Math.ceil(logicalHeight*width/logicalWidth) : outputHeight;
  // Budget for the preview, encoded image and clipboard copies. Probe the
  // actual renderer instead of assuming a browser-specific maximum height.
  if (long && width*height*4 > Math.min(totalmem()/16,512*1024*1024))
    throw tooTall(t('长图 ')+width+' × '+height+t(' px 需要的内存过多'));
  canvas.width=width;
  canvas.height=height;
  if (long && ctx.getImageData) {
    try {
      ctx.fillStyle='#fff';
      ctx.fillRect(0,height-1,1,1);
      if(ctx.getImageData(0,height-1,1,1).data[3]!==255) throw tooTall();
      ctx.clearRect(0,height-1,1,1);
    } catch {
      canvas.width=1;
      throw tooTall(t('当前画布无法绘制 ')+width+' × '+height+t(' px 的长图'));
    }
  }
  if (scale!==1) ctx.scale(scale,landscape?scale:height/logicalHeight);
  const model={...fitted,theme,info};
  const nav=!long && isPdf ? pdf.navigation(model,logicalHeight,pdfCredit) : null;
  return {
    nav,
    warning:expanded.folded?t('表格过宽或单行过高，已按行列出各字段。'):'',
    canvas,width,height,count:model.pages.length,
    draw(i) {
      if (!Number.isInteger(i) || !model.pages[i]) throw Error(t('图卡页码无效'));
      engine.draw(ctx,i,model);
      watermark(ctx,mark,logicalHeight);
      const foot=logicalHeight-margin;
      if (signed) signature(ctx,theme,author,avatar,above ? top+40 : foot-numbers-40,info.family);
      if (numbers) {
        ctx.save();
        ctx.textAlign='center';
        ctx.font='500 24px '+fonts.sans;
        ctx.fillStyle=theme.palette.muted;
        ctx.fillText((i+1)+' / '+model.pages.length,logicalWidth/2,foot-12);
        ctx.restore();
      }
      // XZT-PDF-003 Use the bottom margin, outside page numbers and author.
      if(nav?.credit && i===model.pages.length-1){
        pdf.drawCredit(ctx,nav,t('由小纸条排版生成'),theme.palette.muted,fonts.sans);
      }
      return canvas;
    }
  };
}

// XZT-OB-011 Sample text and the empty-state mark never enter saved settings.
function watermarkSample(doc,prefs) {
  const mark=prefs.watermark;
  const empty=!mark.text.trim();
  const sample={...prefs,author:{enabled:false},mode:'long',width:1080,
    watermark:{...mark,text:empty?t('小纸条'):mark.text}};
  const source={selection:true,text:t('# 雨后的河边\n\n风把水面吹出细细的波纹。\n沿着石桥往前走，天色渐渐亮了。')};
  const caption=!mark.opacity?t('水印预览 · 不透明度为 0%，水印不可见'):
    empty?t('水印预览 ·「小纸条」仅作示例，填写文字后才会导出水印'):t('水印预览');
  return {caption,canvas:compose(doc,source,sample).draw(0)};
}
module.exports = {compose,watermarkSample};
