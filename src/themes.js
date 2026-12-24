(function () {
  'use strict';
  const sans = '"PingFang SC", "Hiragino Sans GB", sans-serif';
  const fallback = '"Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif';
  const family = '"NoteSerif", ' + fallback;
  function styles(title, heading, body, quote, gap, itemGap) {
    function block(pair, bold, spacing, indent) {
      return { size: pair[0], height: pair[1], bold, gap: spacing, indent: indent || 0 };
    }
    return {
      title: block(title, true, 0),
      heading: block(heading, true, gap + 8),
      body: block(body, false, gap),
      item: block(body, false, itemGap, 40),
      quote: Object.assign(block(quote, false, gap, 34), { right: 28, pad: 22 })
    };
  }
  function box(c, color, x, y, w, h, r) {
    c.fillStyle = color;
    if (!r) return c.fillRect(x,y,w,h);
    c.beginPath();
    c.moveTo(x+r,y);
    c.arcTo(x+w,y,x+w,y+h,r);
    c.arcTo(x+w,y+h,x,y+h,r);
    c.arcTo(x,y+h,x,y,r);
    c.arcTo(x,y,x+w,y,r);
    c.fill();
  }
  function credit(c, info, x, y, size, color) {
    // XZT-SIGNATURE-001 仅昵称决定署名，头像只影响横向偏移。
    if (!info.name) return;
    c.save();
    if (info.avatar) {
      const diameter = size === 40 ? 90 : 62;
      c.save();
      c.beginPath();
      c.arc(x+diameter/2,y,diameter/2,0,2*Math.PI);
      c.clip();
      c.drawImage(info.avatar,x,y-diameter/2,diameter,diameter);
      c.strokeStyle = '#EBE8DC';
      c.lineWidth = 3;
      c.stroke();
      c.restore();
      x += diameter + (size === 40 ? 24 : 16);
    }
    c.fillStyle = color;
    c.font = '500 ' + size + 'px ' + info.family;
    // XZT-SIGNATURE-002 The optional bio shares the author's row height, so paging never moves.
    c.fillText(info.name,x,info.bio ? y-size*0.5 : y,976-x);
    if (info.bio) {
      c.globalAlpha = 0.76;
      c.font = '500 ' + Math.round(size*0.68) + 'px ' + info.family;
      c.fillText(info.bio,x,y+size*0.66,976-x);
    }
    c.restore();
  }
  function panel(c, fill, shadow, radius, height) {
    c.save();
    c.shadowColor = shadow;
    c.shadowBlur = radius;
    c.shadowOffsetY = 12;
    box(c,fill,60,60,960,height-120,30);
    c.restore();
  }
  function footer(c, info, lines, index, styles = this.styles) {
    credit(c,info,this.x,Math.min((this.pageHeight || 1440)-156,lines[lines.length-1].y + styles[lines[lines.length-1].kind].height + 118),36,this.palette.muted);
  }
  const themes = {
    yuanfou: {
      label:'便签', credit, paperNote:true, family, fallback, x:88, top:88, bottom:1352,
      palette:{ paper:'#FFFCF7', ink:'#1F1A17', muted:'#66605B', quote:'#F7F3EA', bar:'#D8CEBE' },
      styles:styles([64,88],[50,72],[44,74],[40,68],38,26),
      // XZT-SIGNATURE-001 有昵称才保留页头。
      start(info, title) { return info.name ? 182 + (title ? 34 : 40) : this.top; },
      header(c, info, lines, index) {
        const height = this.pageHeight || 1440;
        box(c,this.palette.paper,0,0,1080,height);
        c.strokeStyle = '#EBE8DC';
        c.lineWidth = 2;
        for (const d of [25,33]) c.strokeRect(d,d,1080-2*d,height-2*d);
        if (!index) credit(c,info,88,135,40,this.palette.ink);
      },
      footer() {}
    },
    memo: {
      label:'备忘录', family, fallback, x:64, top:88, bottom:1320, unsignedBottom:1380,
      palette:{ paper:'#fff', ink:'#454545', muted:'#655537', quote:'#fff8e8', bar:'#ffb000' },
      styles:styles([78,104],[56,84],[46,82],[46,82],78,36),
      header(c) {
        box(c,this.palette.paper,0,0,1080,this.pageHeight || 1440);
        c.fillStyle = '#edaa00';
        c.font = '36px '+sans;
        c.fillText('〈 备忘录',28,52);
        c.strokeStyle = c.fillStyle;
        c.lineWidth = 3;
        c.beginPath(); c.arc(940,51,19,0,Math.PI*2); c.stroke();
        for (const dx of [-9,0,9]) box(c,c.fillStyle,938+dx,49,4,4);
        c.beginPath();
        c.moveTo(996,46); c.lineTo(996,70); c.lineTo(1028,70); c.lineTo(1028,46);
        c.moveTo(1012,56); c.lineTo(1012,30); c.lineTo(1001,41);
        c.moveTo(1012,30); c.lineTo(1023,41); c.stroke();
      },
      footer(c,info) { credit(c,info,64,(this.pageHeight || 1440)-68,34,this.palette.muted); }
    },
    easy: {
      label:'深色', titleGap:88, family, fallback, x:127, top:126, bottom:1230, unsignedBottom:1330,
      palette:{ paper:'#171717', ink:'#fafafa', title:'#fff3d0', muted:'#bababa', quote:'#242424', bar:'#ded1b2' },
      styles:styles([44,62],[39,60],[35,63],[35,60],60,28),
      header(c,info,lines) {
        const height = this.pageHeight || 1440;
        const g = c.createLinearGradient(0,0,1080,height);
        g.addColorStop(0,'#c3b1fa'); g.addColorStop(1,'#f6edce');
        box(c,g,0,0,1080,height);
        panel(c,'#090909','rgba(0,0,0,.65)',54,height);
        const titles = lines.filter(l => l.kind === 'title');
        const split = titles.length ? titles[titles.length-1].y + 96 : 72;
        if (titles.length) box(c,this.palette.paper,88,88,904,split-88);
        // XZT-SIGNATURE-001 有昵称才切分页脚。
        const signed = info.name;
        const limit = height - (signed ? 188 : 76);
        if (split < limit) box(c,this.palette.paper,88,split+16,904,limit-split);
        if (signed) box(c,this.palette.paper,88,height-154,904,94);
      },
      footer(c,info) { credit(c,info,165,(this.pageHeight || 1440)-107,29,this.palette.muted); }
    },
    tempA: {
      label:'渐变', family, fallback, x:116, top:126, bottom:1200, unsignedBottom:1314,
      palette:{ paper:'#fff', ink:'#0b0b0b', muted:'#888', quote:'#eff7fa', bar:'#66b7ce' },
      styles:styles([64,98],[54,82],[49,80],[46,76],94,42),
      header(c) {
        const height = this.pageHeight || 1440;
        const g = c.createLinearGradient(0,0,0,height);
        g.addColorStop(0,'#69d4c4'); g.addColorStop(1,'#5896f8');
        box(c,g,0,0,1080,height);
        panel(c,this.palette.paper,'rgba(38,54,85,.32)',32,height);
      },
      footer(c,info) { credit(c,info,116,(this.pageHeight || 1440)-156,36,this.palette.muted); }
    },
    blacksun: {
      label:'黑曜', family, fallback, x:120, top:120, bottom:1190, unsignedBottom:1314,
      palette:{ paper:'#010510', ink:'#f5f5f6', title:'#fff', muted:'#989aa6', quote:'#121625', bar:'#989ad9' },
      styles:styles([66,96],[54,82],[49,80],[46,76],88,40),
      header(c) {
        const height = this.pageHeight || 1440;
        box(c,'#101014',0,0,1080,height);
        c.save(); c.shadowColor = '#bdbdf2'; c.shadowBlur = 66;
        box(c,'#b4b4c6',57,56,966,height-114,33);
        c.restore();
        box(c,this.palette.paper,60,60,960,height-120,30);
      },
      glow:true, footer
    }
  };
  if (typeof module !== 'undefined') module.exports = themes;
  else window.CardThemes = themes;
}());
