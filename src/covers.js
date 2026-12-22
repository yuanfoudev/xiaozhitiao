// Desktop only. Cover ratios share the exporter's existing width.
(function(){
  'use strict';
  const ratios=['1:1','3:4','4:3','9:16','16:9','2.35:1'];
  const defaults=['1:1','3:4','2.35:1'];
  const height=(w,ratio)=>{
    if(!ratios.includes(ratio))throw Error('Invalid cover ratio');
    if(ratio==='2.35:1')return Math.ceil(w*20/47);
    const [x,y]=ratio.split(':').map(Number);
    return Math.ceil(w*y/x);
  };

  // XZT-COVER-001. Keep the original block and offsets through pagination.
  // A page can begin mid-sentence or end mid-list. Only the visible range
  // can be rewrapped, even when the next ratio has room for more text.
  function track(blocks) {
    return blocks.map(block=>({...block,decorate(row,cursor){
      const offset=block.text?.indexOf(row.text,cursor)??-1;
      row.origin=block;
      row.offset=offset;
      return block.decorate ? block.decorate(row,cursor) :
        offset<0 ? cursor : offset+row.text.length;
    }}));
  }
  function slice(page,styles) {
    const parts=[];
    for(const row of page) {
      const block=row.origin;
      const original=row.style || styles[row.kind];
      const previous=parts.at(-1);
      if(row.paint){
        parts.push({row,original});
      }else if(previous && previous.block===block && !row.first && !previous.row.paint){
        if(row.offset>=0 && previous.start>=0){
          previous.text=block.text.slice(previous.start,row.offset+row.text.length);
        }else previous.text+=row.text;
      }else{
        parts.push({row,original,block,start:row.offset,text:row.text});
      }
    }
    return parts;
  }

  function scaled(s,k) {
    return {...s,size:s.size*k,height:s.height*k,indent:(s.indent||0)*k,
      right:(s.right||0)*k,pad:(s.pad||0)*k,gap:(s.gap||0)*k};
  }

  // Painted blocks (pictures, formulae, tables) keep their native aspect.
  // Their existing painters work in 1080-wide coordinates.
  function visual(row,original,k) {
    return {...row,style:scaled(original,k),paint(ctx,line,theme,info){
      ctx.save();
      ctx.translate(540*(1-k),line.y);
      ctx.scale(k,k);
      row.paint(ctx,{...row,y:0},theme,info);
      ctx.restore();
    }};
  }

  // Keep short headlines together around a natural pause. Never balance by
  // inserting a break inside a word or changing the source text.
  function headline(rows,text,limit,measure,start,layout,rich){
    if(rows.length<2 || rows.length>4 || text.includes('\n'))return rows;
    const candidates=[rows];
    if(rows.length===2){
      for(const m of text.matchAll(/[，。！？：、；,.:;!?]/gu)){
        const left=text.slice(0,m.index+1).trimEnd(),right=text.slice(m.index+1).trimStart();
        if(right && measure(left,start)<=limit && measure(right,start+text.length-right.length)<=limit)
          candidates.push([left,right]);
      }
    }
    for(let pct=95;pct>=50;pct-=5){
      const wrapped=layout.wrap(text,limit*pct/100,measure,start,false,rich);
      if(wrapped.length!==rows.length)break;
      candidates.push(wrapped);
    }
    function score(lines){
      let cursor=0;
      const widths=lines.map(line=>{
        const at=text.indexOf(line,cursor);
        cursor=at+line.length;
        return measure(line,start+at);
      });
      const pauses=lines.slice(0,-1).filter(l=>/[，。！？：、；,.:;!?]$/.test(l)).length;
      return Math.max(...widths)-Math.min(...widths)-pauses*limit*.34;
    }
    return candidates.reduce((a,b)=>score(b)<score(a)?b:a);
  }

  function arrange(ctx,parts,env,available,factor) {
    const {theme,styles,info,engine,layout}=env;
    const lines=[];
    let y=0;
    for(const {row,original,block,start,text} of parts){
      const previous=lines.at(-1);
      const base=styles[row.kind]||original;
      const size=row.paint ? original :
        block?.depth && row.kind==='heading' ? (styles[row.kind+block.depth]||base) : base;
      const style=scaled(size,factor);
      if(previous){
        if(row.rule)y+=58;
        y+=previous.kind==='title' ? Math.max(theme.titleGap?56:0,(theme.titleGap||40)*factor)
          : block?.continuation ? 0 : style.gap;
      }
      if(row.paint){
        const k=Math.min(factor,available/original.height,(1080-2*theme.x)/Math.max(1,1080-2*env.sourceX));
        const item=visual(row,original,k);
        item.y=y;
        lines.push(item);
        y+=item.style.height;
        continue;
      }
      const limit=1080-2*theme.x-style.indent-style.right;
      const measure=(value,pos)=>{
        if(block?.measure)return block.measure(ctx,value,style,pos);
        ctx.font=engine.font(style,info.family);
        return ctx.measureText(value).width;
      };
      let rows=layout.wrap(text,limit,measure,Math.max(0,start),false,!!block?.spans);
      if(row.kind==='title'||row.kind==='heading')
        rows=headline(rows,text,limit,measure,Math.max(0,start),layout,!!block?.spans);
      if(!rows.length)return {lines:[],used:Infinity};
      let cursor=Math.max(0,start);
      y+=style.pad;
      for(const [n,value] of rows.entries()){
        const line={kind:row.kind,first:row.first && n===0,rule:row.rule && n===0,
          marker:row.marker,text:value,style,y};
        if(block?.decorate)cursor=block.decorate(line,cursor);
        lines.push(line);
        y+=style.height;
      }
      y+=style.pad;
    }
    return {lines,used:y};
  }

  // XZT-COVER-002. Validate every layout before painting any file. Reuse one
  // canvas and let the preview retain only its visible neighbours.
  function compose(canvas,parts,env) {
    const {width,selected,theme,info,styles,engine,finish,overflow}=env;
    const ctx=canvas.getContext('2d');
    const plans=selected.map(ratio=>{
      const pixels=height(width,ratio),h=1080*pixels/width;
      const {top,bottom}=env.margins ? env.margins(h) : env;
      const space=h-top-bottom;
      if(!Number.isSafeInteger(pixels)||pixels>32767||width*pixels>32000000||space<=0)throw overflow(ratio);
      let plan;
      for(let step=20;step>=4;step--){
        const trial=arrange(ctx,parts,env,space,step/20);
        if(trial.lines.length && trial.used<=space+.001 &&
           trial.lines.every(l=>l.paint || l.style.size>=Math.min(16,styles[l.kind].size))){
          plan=trial;break;
        }
      }
      if(!plan)throw overflow(ratio);
      const offset=top+(space-plan.used)/2;
      for(const line of plan.lines)line.y+=offset;
      return {lines:plan.lines,h,height:pixels,ratio,bottom};
    });
    if(!plans.length)throw overflow('');
    return {canvas,width,height:plans[0].height,plans,count:plans.length,
      draw(index){
        const {lines,h,height:pixels,bottom}=plans[index];
        canvas.width=width;
        canvas.height=pixels;
        ctx.scale(width/1080,width/1080);
        const paper={...theme,pageHeight:h,bottom:h-bottom,unsignedBottom:h-bottom};
        engine.draw(ctx,0,{pages:[lines],theme:paper,info,styles});
        finish?.(ctx,paper,h);
        return canvas;
      }};
  }
  const api={ratios,defaults,height,track,slice,compose};
  if(typeof module!=='undefined')module.exports=api;
  else window.CardCovers=api;
}());
