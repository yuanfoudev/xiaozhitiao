'use strict';
const {t}=require('./i18n');
const engine=require('../src/engine');
const inline=require('./inline');
const layout=require('../src/layout');

// XZT-OB-010 Only inspect text already filtered for selection and private links.
function cells(line) {
  const result=[];
  let cell='',pipes=0;
  for(const ch of line.trim()) {
    if(ch==='|' && cell.endsWith('\\')) cell=cell.slice(0,-1)+'|';
    else if(ch==='|') {result.push(cell.trim());cell='';pipes++;}
    else cell+=ch;
  }
  if(!pipes)return null;
  result.push(cell.trim());
  if(!result[0])result.shift();
  if(!result.at(-1))result.pop();
  return result;
}

function scan(text,tables=new Map(),original=text,sourceLines=[]) {
  const lines=text.split(/\r\n?|\n/), plain=[];
  let marker='\uE000', fence='', partial=false;
  while(original.includes(marker))marker+='\uE001';
  for(let i=0;i<lines.length;i++) {
    sourceLines[plain.length]=i;
    const line=lines[i];
    const delimiter=line.trim().match(/^(\x60{3,}|~{3,})/);
    if(delimiter) {
      if(!fence)fence=delimiter[1];
      else if(line.trim().startsWith(fence))fence='';
      plain.push(line);continue;
    }
    const head=!fence && cells(line);
    const rule=head && cells(lines[i+1]||'');
    if(!rule?.length || !head.length || head.length!==rule.length || !rule.every(s=>/^:?-+:?$/.test(s))) {
      if(head && (head.length>1 || /^\s*\|/.test(line)))partial=true;
      plain.push(line);continue;
    }
    const align=rule.map(s=>s.endsWith(':') ? s.startsWith(':')?'center':'right':'left');
    const rows=[];
    i++;
    while(i+1<lines.length) {
      const row=cells(lines[i+1]);
      if(!row || row.length>head.length)break;
      while(row.length<head.length)row.push('');
      rows.push(row);i++;
    }
    const id=marker+tables.size;
    tables.set(id,{head,align,rows});
    plain.push('',id,'');
  }
  return {plain:plain.join('\n'),tables,partial};
}

function grid(ctx,table,theme,info,body) {
  const {head,rows,align}=table;
  const width=1080-2*theme.x;
  const size=Math.round(body.size*.86),pad=Math.round(size*.43);
  const step=Math.round(size*1.48),multi=head.length>=3;
  const cells=new Map();
  function content(value) {
    if(!cells.has(value))cells.set(value,inline.typeset(value.replace(/<br\s*\/?>/gi,'\n'),info,theme));
    return cells.get(value);
  }
  const font=bold=>engine.font({bold,size},info.family);
  // Reserve space for compact numeric values before distributing the rest.
  const minimum=head.map(()=>3*size+2*pad);
  const desired=head.map(()=>0),numbers=head.map(()=>0);
  for(const row of [head,...rows]) {
    ctx.font=font(row===head);
    row.forEach((s,i)=>{
      const rich=content(s);
      s=rich.text;
      const measured=Math.ceil(rich.measure(ctx,s,{bold:row===head,size},0))+2*pad;
      desired[i]=Math.max(desired[i],Math.min(width*2,measured));
      if(multi && /^[¥￥$€+\-]?\d[\d.,:%/年月日\-]*$/.test(s) && measured<=width*.45)
        numbers[i]=Math.max(numbers[i],measured);
    });
  }
  const sum=values=>values.reduce((a,b)=>a+b,0);
  const widths=minimum.map((min,i)=>multi?Math.min(min,Math.max(2*size+2*pad,desired[i])):min);
  let remaining=width-sum(widths);
  if(remaining<0)return null;
  for(const targets of [numbers,desired]) {
    const needs=targets.map((w,i)=>Math.max(0,w-widths[i]));
    const total=sum(needs);
    if(!total)continue;
    const share=Math.min(1,remaining/total);
    needs.forEach((need,i)=>{widths[i]+=need*share;});
    remaining=Math.max(0,remaining-total);
  }
  widths.forEach((_,i)=>{widths[i]+=remaining/widths.length;});
  function measure(row) {
    const bold=row===head;
    ctx.font=font(bold);

    const lines=row.map((value,i)=>{
      const rich=content(value),style={bold,size,height:step,maxWidth:widths[i]-2*pad};
      let cursor=0;
      const measure=(s,start)=>rich.measure(ctx,s,style,start);
      return layout.wrap(rich.text,widths[i]-2*pad,measure,0,false,!!rich.spans.length).map(text=>{
        const line={text};
        if(rich.spans.length) {
          cursor=rich.decorate(line,cursor);
          line.style=style;
          line.width=measure(text,cursor-text.length);
        }
        return line;
      });
    });
    const height=2*pad+step*Math.max(1,...lines.map(col=>col.length));
    return {height,paint(c,y){
      const {ink,quote}=theme.palette;
      let x=theme.x;
      c.save();
      if(bold) {c.fillStyle=quote;c.fillRect(x,y,width,height);}
      c.font=font(bold);
      c.fillStyle=ink;
      c.textBaseline='middle';
      lines.forEach((column,i)=>{
        const dx=align[i]==='center'?widths[i]/2:align[i]==='right'?widths[i]-pad:pad;
        c.textAlign=align[i];
        column.forEach((line,j)=>{
          const cy=y+height/2+(j-(column.length-1)/2)*step;
          if(!line.paintText) {
            c.fillText(line.text,x+dx,cy,widths[i]-2*pad);
            return;
          }
          const shift=align[i]==='center'?line.width/2:align[i]==='right'?line.width:0;
          c.save();
          c.textAlign='left';
          line.paintText(c,x+dx-shift,cy,line.style);
          c.restore();
        });
        x+=widths[i];
        if(multi && i<widths.length-1) {
          c.globalAlpha=.13;
          c.fillRect(Math.round(x)-1,y,2,height-2);
          c.globalAlpha=1;
        }
      });
      c.globalAlpha=.17;
      c.fillRect(theme.x,y+height-2,width,2);
      c.restore();
    }};
  }
  return {header:measure(head),rows:rows.map(measure)};
}

// Use the shared engine's atomic block and paint hooks. Each fragment includes
// its own header and fits a page without slicing a cell or duplicating a row.
function expand(ctx,blocks,tables,theme,info,size) {
  const result=[];
  const fit=parts=>engine.fit(ctx,parts,theme,{...info,alignTop:true},size,layout);
  const {styles}=fit([{kind:'body',text:'M'}]);
  const room=theme.unsignedBottom-theme.top;
  let folded=false;
  for(const block of blocks) {
    const table=tables.get(block.text);
    if(!table || block.kind!=='body'){result.push(block);continue;}
    const firstRoom=room-(block.leading?.height||0);
    const g=grid(ctx,table,theme,info,styles.body);
    if(!g || g.header.height+(g.rows[0]?.height||0)>firstRoom || g.rows.some(r=>r.height+g.header.height>room)) {
      folded=true;
      const from=result.length;
      if(!table.rows.length)result.push({kind:'body',text:table.head.join(' · ')});
      for(const row of table.rows)row.forEach((cell,i)=>result.push({
        kind:'body',text:(table.head[i]||t('第')+(i+1)+t('列'))+'：'+(cell||'—'),continuation:i>0
      }));
      if(block.leading)result[from].leading=block.leading;
      inline.prepare(result.slice(from),info,theme);
      continue;
    }
    const gap=styles.body.gap;
    let available=firstRoom;
    if(!info.alignTop && result.length) {
      const last=fit(result).pages.at(-1).at(-1);
      const style=last.style||styles[last.kind];
      available=theme.unsignedBottom-last.y-style.height-(style.pad||0)
        -(block.leading?.height || (last.kind==='title'?(theme.titleGap||40):gap))-(block.rule && theme.paperNote?50:0);
    }
    let at=0;
    do {
      const first=at===0, part=[g.header];
      let height=g.header.height;
      if(height+(g.rows[at]?.height||0)>available)available=first?firstRoom:room;
      while(at<g.rows.length && height+g.rows[at].height<=available) {
        height+=g.rows[at].height;
        part.push(g.rows[at++]);
      }
      result.push({kind:'body',lines:[''],leading:first?block.leading:undefined,style:{...styles.body,gap,height},rule:first && block.rule,
        paint(c,line){let y=line.y;for(const row of part){row.paint(c,y);y+=row.height;}}
      });
      available=room;
    }while(at<g.rows.length);
  }
  return {blocks:result,folded};
}
module.exports={scan,expand};
