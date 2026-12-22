'use strict';
const engine=require('../src/engine');

// XZT-OB-017 Only parse text left after filtering and selection. Pair delimiters
// within a line. Unbalanced runs, comparisons with spaces and code stay literal.
function parse(value) {
  const tokens=[], stack=[];
  const pattern=/\\(?:==|\*{1,2}|_{1,2}|~~|\x60|\\)|\x60+|={2,}|\*+|_+|~{2,}|[\ue100-\uf8ff]|\n/g;
  const markers={'==':'highlight','**':'bold','__':'bold','*':'italic','_':'italic','~~':'strike'};
  let last=0;
  for(let match;(match=pattern.exec(value));) {
    const s=match[0], i=match.index;
    if(s==='\n'){stack.length=0;continue;}
    let part=s;
    if(s[0]==='\\')part=s.slice(1);
    else if(s[0]==='\x60'){
      let end=i+s.length;
      while((end=value.indexOf(s,end))>=0 && value[end+s.length]==='\x60') {
        while(value[end]==='\x60')end++;
      }
      if(end<0 || value.slice(i,end).includes('\n'))continue;
      part=value.slice(i+s.length,end);
      pattern.lastIndex=end+s.length;
    } else if(!markers[s] && !/[\ue100-\uf8ff]/.test(s))continue;
    // Avoid treating compact comparisons (a==b && c==d) as emphasis.
    if((s==='==' || s[0]==='_') && /\w/.test(value[i-1]||'') && /\w/.test(value[pattern.lastIndex]||''))continue;
    if(i>last)tokens.push({part:value.slice(last,i)});
    const token={part,code:s[0]==='\x60'};
    tokens.push(token);
    last=pattern.lastIndex;
    if(markers[s]){
      const flag=markers[s];
      if(stack.at(-1)?.delimiter===s && i>0 && !/\s/.test(value[i-1])){
        stack.pop().token.open=flag;
        token.close=flag;
      }else if(last<value.length && !/\s/.test(value[last]) && !stack.some(x=>x.flag===flag)){
        stack.push({flag,token,delimiter:s});
      }
    }
  }
  if(!tokens.length)return {text:value,spans:[]};
  tokens.push({part:value.slice(last)});
  const active={bold:false,highlight:false},spans=[];
  let text='';
  for(const token of tokens) {
    if(token.open)active[token.open]=true;
    else if(token.close)active[token.close]=false;
    else if(token.part) {
      const start=text.length;
      text+=token.part;
      if(token.code || Object.values(active).some(Boolean) || /^[\ue100-\uf8ff]$/.test(token.part))
        spans.push({start,end:text.length,...active,...(token.code?{code:true}:{})});
    }
  }
  return {text,spans};
}

const marks={yuanfou:'#FFE397',memo:'#FFE16A',easy:'#624A19',tempA:'#AEE9E3',blacksun:'#433874'};
function markColor(key,ink) {
  if(marks[key])return marks[key];
  const n=parseInt(ink.slice(1),16);
  return ((n>>16)*299+((n>>8)&255)*587+(n&255)*114)>135000?'#594311':'#FFE394';
}

// Use identical runs and font weights in the line breaker and canvas painter.
function typeset(raw,info,theme) {
  const {text,spans}=parse(raw);
  function runs(ctx,line,style,start,x,y) {
    const end=start+line.length;
    let pos=start,width=0;
    function piece(to,span) {
      if(to<=pos)return;
      const part=line.slice(pos-start,to-start);
      const eq=info.math?.get(part);
      const fontSize=span?.code?style.size*.91:style.size;
      ctx.font=(span?.italic?'italic ':'')+engine.font({bold:style.bold || span?.bold,size:fontSize},
        span?.code?'Menlo, Consolas, monospace':info.family);
      const limit=style.maxWidth??(1080-2*theme.x-(style.indent||0)-(style.right||0));
      const scale=eq && Math.min(style.size/eq.em,style.height*.94/eq.h,limit/eq.w);
      const w=eq?eq.w*scale:ctx.measureText(part).width;
      if(x!==undefined) {
        if(span?.highlight || span?.code) {
          ctx.save();
          ctx.shadowBlur=0;
          ctx.fillStyle=span.highlight?theme.highlight:theme.codePaper;
          const height=Math.min(style.height,style.size*1.16);
          ctx.fillRect(x+width,y-height/2,w,height);
          ctx.restore();
        }
        if(eq)eq.paint(ctx,x+width,y-eq.h*scale/2,scale,ctx.fillStyle);
        else ctx.fillText(part,x+width,y);
        if(span?.strike)ctx.fillRect(x+width,y-style.size*.045,w,Math.max(1,style.size*.055));
      }
      pos=to;
      width+=w;
    }
    let lo=0,hi=spans.length;
    while(lo<hi) {
      const mid=(lo+hi)>>1;
      if(spans[mid].end<=start)lo=mid+1;
      else hi=mid;
    }
    for(let i=lo;i<spans.length && spans[i].start<end;i++) {
      piece(spans[i].start);
      piece(Math.min(end,spans[i].end),spans[i]);
    }
    piece(end);
    return width;
  }
  function decorate(row,cursor) {
    const start=text.indexOf(row.text,cursor);
    if(start<0)throw Error('Inline text offset mismatch');
    row.paintText=(ctx,x,y,style)=>runs(ctx,row.text,style,start,x,y);
    return start+row.text.length;
  }
  return {text,spans,measure:runs,decorate};
}

function prepare(blocks,info,theme) {
  let fence='';
  for(const block of blocks) {
    if(block.lines || block.spans || !block.text)continue;
    const edge=/^(\x60{3,}|~{3,})/.exec(block.text)?.[1];
    if(edge){
      if(!fence)fence=edge;
      else if(edge.startsWith(fence))fence='';
      continue;
    }
    if(fence || !/==|\*|_|~~|\x60|[\ue100-\uf8ff]/.test(block.text))continue;
    const rich=typeset(block.text,info,theme);
    block.text=rich.text;
    if(rich.spans.length)Object.assign(block,rich);
  }
}
module.exports={parse,typeset,prepare,markColor};
