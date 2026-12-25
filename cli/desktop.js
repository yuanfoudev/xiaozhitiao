// Desktop adapters only. The shared engine owns line breaking, paging and painting.
(function () {
  'use strict';
  const { CardEngine: engine, CardThemes: themes, CardLayout: layout } = window;
  const base = themes.yuanfou;

  async function image(src) {
    const img = new Image();
    await new Promise((resolve,reject)=>{
      img.onload = resolve;
      img.onerror = () => reject(Error('图片解码失败：' + src));
      img.src = src;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw Error('无效图片尺寸');
    return img;
  }

  // XZT-CLI-THEME-001 Presets keep their own frame, margins and signature row.
  // The effective bottom is resolved once, so long images and covers reuse it.
  function presetPaper(config, info, height) {
    const source = themes[config.theme];
    // These presets draw one signature line. A lone subtitle takes its place.
    if (info.subtitle && info.name) info.bio = info.subtitle;
    else if (info.subtitle) info.name = info.subtitle;
    const tail = 1440 - (info.name ? source.bottom : source.unsignedBottom || source.bottom);
    const paper = { ...source, tail, pageHeight:height, bottom:height-tail, unsignedBottom:height-tail };
    const styles = paper.styles = { ...source.styles };
    styles.ol_item = { ...styles.item, indent:0 };
    styles.subheading = { ...styles.heading, size:styles.body.size, height:styles.body.height };
    paper.start = () => source.top;
    paper.footer = function(c, author, lines, index) {
      // Code, pictures and closing notes carry their own metrics.
      const last = lines.at(-1);
      source.footer.call(this,c,author,lines,index,{ [last.kind]:last.style || styles[last.kind] });
    };
    // Same short-page rule as the Obsidian plugin, leaving room for the signature.
    paper.coverMargins = h => {
      const limit = h < 1080 ? Math.max(h*.18,config.theme==='easy' ? 94 : 88) : Infinity;
      const signed = { memo:120, easy:172, tempA:200, blacksun:200 }[config.theme];
      return { top:Math.min(source.top,limit), bottom:Math.min(tail,info.name ? Math.max(limit,signed) : limit) };
    };
    return paper;
  }

  function desktopPaper(config, info, height) {
    if (config.theme !== 'yuanfou' && config.theme !== 'teal') return presetPaper(config,info,height);
    const original = config.density === 'original';
    const paper = { ...base, pageHeight: height, bottom: height - base.top };
    const styles = paper.styles = { ...base.styles };
    if (original) {
      const p = config.original || {};
      const sized = (style, key, size, line, gap) => ({
        ...style, size: p[key + '_size'] || size, height: p[key + '_lh'] || line, gap
      });
      styles.body = sized(styles.body,'body',51,102,p.block_gap || 52);
      styles.item = { ...styles.body, indent: 46, gap: p.list_gap || 36 };
      styles.heading = sized(styles.heading,'h2',58,86,60);
      styles.title = sized(styles.title,'title',84,120,52);
      styles.quote = sized(styles.quote,'quote',46,86,52);
    }
    // Numbered lines use the body ink and left margin, with the original list gap.
    styles.ol_item = { ...styles.item, indent: 0 };
    styles.subheading = { ...styles.heading, size: styles.body.size, height: styles.body.height };
    if (!config.framed) {
      paper.palette = { paper:'#FAFBF7', ink:'#192C2B', muted:'#375C55', quote:'#E6F1EC', bar:'#28725D' };
    }
    const stacked = original && info.name;
    const extra = (info.subtitle ? 52 : 0) + (stacked ? 104 : 0);
    paper.start = (author, title) => base.start(author, title) + extra;
    paper.header = function(c, author, lines, index) {
      if (this.customCover) {
        c.fillStyle=this.palette.paper;
        c.fillRect(0,0,1080,this.pageHeight);
      } else if (config.framed) {
        base.header.call(this,c,stacked || this.coverScale ? { ...author, name:'' } : author,lines,index);
      } else {
        c.fillStyle = this.palette.paper;
        c.fillRect(0,0,1080,this.pageHeight);
        c.fillStyle = this.palette.bar;
        c.fillRect(this.x,45,1080-2*this.x,9);
      }
      if (index) return;
      if(this.coverScale){
        const k=this.coverScale;
        c.save();
        c.translate(this.x*(1-k),this.customCover?0:54*(1-k));
        c.scale(k,k);
      }
      if(!stacked && (!config.framed || this.coverScale))
        base.credit(c,author,this.x,135,40,this.palette.ink);
      if (stacked) {
        c.save();
        if (author.avatar) {
          c.beginPath();
          c.arc(148,148,60,0,2*Math.PI);
          c.clip();
          c.drawImage(author.avatar,88,88,120,120);
        }
        c.restore();
        base.credit(c,{ ...author, avatar:null },this.x,244,48,this.palette.ink);
      }
      if (author.subtitle) {
        c.font = '500 32px ' + author.family;
        c.fillStyle = this.palette.muted;
        const x = !stacked && author.avatar && author.name ? 202 : this.x;
        c.fillText(author.subtitle,x,stacked ? 298 : (author.name ? 199 : 104),1080-this.x-x);
      }
      if(this.coverScale)c.restore();
    };
    return paper;
  }

  // A styled run is measured with exactly the same font used for drawing.
  function inline(block, family) {
    function runs(ctx, text, style, start, x, y) {
      let width = 0, offset = start;
      const end = start + text.length;
      function piece(until, flags = {}) {
        if (until <= offset) return;
        const part = text.slice(offset-start, until-start);
        const weight = flags.bold || style.bold ? 700 : 500;
        ctx.font = (flags.italic ? 'italic ' : '') + weight + ' ' + style.size + 'px ' +
          (flags.code ? 'Menlo, monospace' : family);
        const w = ctx.measureText(part).width;
        if (x !== undefined) {
          if (flags.code) {
            ctx.save();
            ctx.fillStyle = '#8882';
            ctx.fillRect(x+width,y-style.size*.6,w,style.size*1.2);
            ctx.restore();
          }
          ctx.fillText(part,x+width,y);
          if (flags.link) ctx.fillRect(x+width,y+style.size*.62,w,2);
        }
        offset = until;
        width += w;
      }
      for (const span of block.spans) {
        if (span.start >= end) break;
        if (span.end <= offset) continue;
        piece(span.start);
        piece(Math.min(end,span.end),span);
      }
      piece(end);
      return width;
    }
    block.measure = runs;
    block.decorate = (row,cursor) => {
      const start = block.text.indexOf(row.text,cursor);
      if (start < 0) throw Error('行内样式定位失败');
      row.paintText = (c,x,y,style) => runs(c,row.text,style,start,x,y);
      return start + row.text.length;
    };
  }

  function visual(block, height, gap, paint) {
    block.style = { height, gap, indent:0, size:32 };
    block.lines = [block.text];
    block.paint = paint;
  }

  function labels(ctx, text, size, width) {
    ctx.font = '500 ' + size + 'px ' + base.family;
    return layout.wrap(text,width,s=>ctx.measureText(s).width);
  }

  async function extensions(ctx, blocks, paper, info, config) {
    const x = paper.x, width = 1080-2*x;
    const note = labels(ctx,config.footer,30,width);
    const noteHeight = note.length ? 32 + 46*note.length : 0;
    for (const block of blocks) {
      if (block.spans) inline(block,info.family);
      if (block.kind === 'code') {
        const font = '500 32px Menlo, monospace';
        ctx.font = font;
        block.style = { size:32, height:54, gap:36, indent:20, right:20 };
        block.lines = [];
        for (const line of block.text.split('\n')) {
          // Preserve indentation and blank lines while using the shared wrapper.
          const rows = layout.wrap(line.replace(/\t/g,'    '),width-40,
            s=>ctx.measureText(s).width,0,true);
          block.lines.push(...(rows.length ? rows : ['']));
        }
        block.paint = (c,row) => {
          c.fillStyle = paper.palette.quote;
          c.fillRect(x,row.y,width,54);
          c.fillStyle = paper.palette.ink;
          c.font = font;
          c.fillText(row.text,x+20,row.y+27,width-40);
        };
      }
      if (block.kind === 'image') {
        const img = block.bitmap || await image(block.src);
        const caption = labels(ctx,block.text,28,width);
        const h = caption.length ? 14 + caption.length*42 : 0;
        const room = paper.bottom-paper.top-h-(blocks.at(-1)===block && noteHeight ? noteHeight+36 : 0);
        const scale = Math.min(width/img.naturalWidth,Math.min(room,606)/img.naturalHeight);
        const w = img.naturalWidth*scale, ih = img.naturalHeight*scale;
        if (ih < 1) throw Error('图注高度溢出');
        visual(block,ih+h,38,(c,row)=>{
          c.drawImage(img,(1080-w)/2,row.y,w,ih);
          c.fillStyle = paper.palette.muted;
          c.font = '500 28px ' + info.family;
          c.textAlign = 'center';
          caption.forEach((line,i)=>c.fillText(line,540,row.y+ih+35+i*42));
          c.textAlign = 'left';
        });
      }
    }
    if (noteHeight) {
      const footer = {kind:'endnote', text:config.footer};
      visual(footer,noteHeight,36,(c,row)=>{
        c.fillStyle = paper.palette.bar;
        c.fillRect(x,row.y,width,2);
        c.fillStyle = paper.palette.muted;
        c.font = '500 30px ' + info.family;
        note.forEach((line,i)=>c.fillText(line,x,row.y+55+i*46));
      });
      blocks.push(footer);
    }
  }

  // Transport the stream through dump-dom without retaining all page canvases.
  // Chunk boundaries must be multiples of three bytes before base64 concatenation.
  async function encodePdf(model,draw) {
    const stream=window.CardPDF.pdfStream(model,draw,{cli:true});
    if(Uint8Array.prototype.toBase64){
      const chunks=[];
      let size=0;
      for await(const chunk of stream){chunks.push(chunk);size+=chunk.length;}
      const bytes=new Uint8Array(size);
      let offset=0;
      for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      return bytes.toBase64();
    }
    const parts=[];
    let tail='';
    for await(const data of stream){
      for(let i=0;i<data.length;i+=24576){
        const s=tail+String.fromCharCode(...data.subarray(i,i+24576));
        const end=s.length-s.length%3;
        parts.push(btoa(s.slice(0,end)));
        tail=s.slice(end);
      }
    }
    return parts.join('')+btoa(tail);
  }

  // Only cover drawing uses the optional style. Paginate the original
  // document first so --cover-page still refers to the user's slice.
  function renderCovers(canvas,model,paper,info,config,skippedImages) {
    const covers=window.CardCovers;
    const page=model.pages[config.coverPage-1];
    if(!page)throw Error('源切片不存在，共 '+model.pages.length+' 页');
    const theme={...paper},styles={...model.styles};
    const custom=config.coverStyle;
    if(custom){
      const ink=custom.ink||paper.palette.ink;
      theme.palette={paper:custom.paper||paper.palette.paper,ink,muted:ink,quote:ink+'0d',bar:ink+'66'};
      theme.x=theme.top=custom.padding??paper.x;
      info={...info,family:({classic:'Georgia, "PingFang SC", sans-serif',
        pingfang:'"PingFang SC", sans-serif',sans:'system-ui, sans-serif'})[custom.font]||info.family};
      const factor=custom.fontSize ? custom.fontSize/styles.body.size : 1;
      for(const [key,s] of Object.entries(styles)){
        const size=s.size*factor;
        styles[key]={...s,size,height:custom.lineHeight?size*custom.lineHeight:s.height*factor};
      }
      theme.customCover=true;
    }
    const top=Math.max(theme.top,paper.start(info,page[0].kind==='title'));
    theme.header=function(c,author,lines,index){
      this.coverScale=Math.min(1,this.pageHeight/800);
      paper.header.call(this,c,author,lines,index);
    };
    const parts=covers.slice(page,model.styles);
    if(custom)for(const part of parts)if(part.block?.spans)inline(part.block,info.family);
    const batch=covers.compose(canvas,parts,{
      width:config.width,selected:config.covers,layout,engine,info,theme,styles,sourceX:paper.x,
      margins(h){
        if(paper.coverMargins)return paper.coverMargins(h);
        const k=Math.min(1,h/800);
        return {top:top*k+(custom?0:54*(1-k)),bottom:Math.max(custom?28:48,theme.top*k)};
      },
      overflow:r=>Error(r+' 封面内容过多，请取消该比例或选择更短的切片')
    });
    const images=[],trace=[],page_last_kinds=[];
    for(const [i,plan] of batch.plans.entries()){
      batch.draw(i);
      images.push(canvas.toDataURL('image/png'));
      trace.push(plan.lines.map(({text,y,kind,first,rule})=>({text,y,kind,first,rule})));
      page_last_kinds.push(plan.lines.at(-1).kind);
    }
    return {images,trace,page_last_kinds,skippedImages};
  }

  // XZT-CLI-001 Validate every page before returning any files to Python.
  window.renderDesktop = async function(config, payload) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const long = config.mode === 'long', ratio = config.width / 1080;
    const info = { name:config.author, subtitle:config.subtitle, family:base.family,
      avatar:config.avatar ? await image(config.avatar) : null };
    const paper = desktopPaper(config, info, long ? 1e9 : config.height/ratio);
    // Decode once per URL and keep malformed downloads out of page layout.
    let skippedImages=0;
    const decoded=new Map();
    for(const item of payload){
      if(item.remote===undefined)continue;
      const asset=config.remote[item.remote];
      if(asset && !decoded.has(item.remote)){
        decoded.set(item.remote,null);
        try {
          const img=await image(asset.src);
          if(img.naturalWidth*img.naturalHeight===asset.pixels)decoded.set(item.remote,img);
        } catch { /* Invalid image bytes leave a placeholder. */ }
      }
      item.bitmap=decoded.get(item.remote);
      if(!item.bitmap){
        skippedImages++;
        Object.assign(item,{kind:'p',raw_text:'〔嵌入内容〕'});
      }
    }
    const blocks = window.DesktopBlocks.convert(config,payload);
    if (!blocks.length) throw Error('无可渲染内容');
    await extensions(ctx,blocks,paper,info,config);
    if(config.pdf)window.CardPDF.markRows(blocks);
    info.alignTop = long || config.density==='original' || blocks.some(b=>b.style);
    // The published layout engine needs an explicit fixed size for unbounded long canvases.
    const size = info.alignTop || config.pdf ? 'fixed' : 'auto';
    const cover=config.mode==='cover';
    const model = engine.fit(ctx,cover?window.CardCovers.track(blocks):blocks,paper,info,size,layout);
    if(cover)return renderCovers(canvas,model,paper,info,config,skippedImages);
    const {pages,styles} = model;
    if (!pages.length || (long && pages.length !== 1)) throw Error('页数异常');
    if (config.force_overflow) pages[0].at(-1).y = paper.bottom + 1;
    const lower = line => {
      const style = line.style || styles[line.kind];
      return line.y + style.height + (style.pad || 0);
    };
    if (long) {
      const tail = paper.tail ?? paper.top;
      paper.pageHeight = Math.max(600,Math.ceil(lower(pages[0].at(-1))+tail));
      paper.bottom = paper.pageHeight-tail;
    }
    const height = long ? Math.ceil(paper.pageHeight*ratio) : config.height;
    if (Math.max(config.width,height)>32767 || config.width*height>100000000) throw Error('画布尺寸超限，请分段或降低尺寸');
    canvas.width = config.width;
    canvas.height = height;
    ctx.scale(ratio,ratio);
    const images = [], trace = [], page_last_kinds = [];
    const kinds = { body:'p', heading:'h2', subheading:'h3', item:'ul_item' };
    const nav=config.pdf && window.CardPDF.navigation(model,paper.pageHeight,config.pdfCredit);
    function draw(index) {
      const page=pages[index];
      if (!page.length || page.some(line=>lower(line)>paper.bottom+.001)) throw Error('版心溢出或空页');
      engine.draw(ctx,index,{ ...model,theme:paper,info });
      if(nav?.credit && index===pages.length-1){
        window.CardPDF.drawCredit(ctx,nav,'由小纸条排版生成',paper.palette.muted,'system-ui, sans-serif',paper.tail ? 23 : 60);
      }
      trace.push(page.map(({text,y,kind,first,rule})=>({text,y,kind,first,rule})));
      const last = page.at(-1);
      page_last_kinds.push(kinds[last.kind] || last.kind);
    }
    const result={trace,page_last_kinds};
    if(nav){
      // XZT-CLI-PDF-001 Same measured rows, no intermediate PNG files.
      result.pdf=await encodePdf({nav,count:pages.length,width:config.width,height},index=>{
        draw(index);
        const jpeg=canvas.toDataURL('image/jpeg',.95);
        if(!jpeg.startsWith('data:image/jpeg;base64,'))throw Error('JPEG 编码失败');
        const b64=jpeg.slice('data:image/jpeg;base64,'.length);
        if(Uint8Array.fromBase64)return Uint8Array.fromBase64(b64);
        const binary=atob(b64),data=new Uint8Array(binary.length);
        for(let i=0;i<data.length;i++)data[i]=binary.charCodeAt(i);
        return data;
      });
      result.bookmarks=nav.headings.length;
      result.internal_links=nav.links.length;
    }else{
      for(let i=0;i<pages.length;i++){
        draw(i);
        const png=canvas.toDataURL('image/png');
        if(!png.startsWith('data:image/png;base64,'))throw Error('画布导出失败');
        images.push(png);
      }
      result.images=images;
    }
    const first = paper.start(info,blocks[0].kind==='title');
    return {...result,skippedImages,metrics:{
      innerContentH:paper.bottom-paper.top,firstHeaderH:first-paper.top,contHeaderH:0,footerH:blocks.at(-1).kind==='endnote'?blocks.at(-1).style.height:0
    }};
  };
}());
