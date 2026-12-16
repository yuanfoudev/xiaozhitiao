// XZT-ENGINE-001 Both clients measure and draw on the same logical canvas.
(function () {
  'use strict';
  function fit(ctx, blocks, theme, info, size, layout) {
    return layout.fit(blocks, (text, style, block, start) => {
      if (block && block.measure) return block.measure(ctx, text, style, start);
      ctx.font = font(style, info.family);
      return ctx.measureText(text).width;
    }, theme, info, size);
  }

  const font = (style, family) => (style.bold ? '700 ' : '500 ') + style.size + 'px ' + family;

  function draw(ctx, index, model) {
    const { theme, pages, styles, info } = model;
    const lines = pages[index], colors = theme.palette;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    theme.header(ctx,info,lines,index);
    lines.forEach((line,i) => {
      const style = line.style || styles[line.kind], x = theme.x;
      const y = line.y + style.height / 2;
      if (line.rule) {
        ctx.fillStyle = '#EBE8DC';
        ctx.fillRect(x,line.y-52,1080-2*x,2);
      }
      if (line.paint) {
        line.paint(ctx, line, theme, info);
        return;
      }
      ctx.font = font(style, info.family);
      ctx.fillStyle = colors.muted;
      if (line.kind === 'item' && line.first) ctx.fillText(line.marker || '•', x+8, y);
      if (line.kind === 'quote' && (!i || line.first)) {
        // XZT-TYPE-001 Round only the right edge of each visible quote fragment.
        let end = i;
        while (lines[end+1] && lines[end+1].kind === 'quote' && !lines[end+1].first) end++;
        const top = line.y - style.pad, bottom = lines[end].y + style.height + style.pad;
        const right = 1080 - x;
        ctx.fillStyle = colors.quote;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.arcTo(right, top, right, bottom, 12);
        ctx.arcTo(right, bottom, x, bottom, 12);
        ctx.lineTo(x, bottom);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = colors.bar;
        ctx.fillRect(x, top, 6, bottom - top);
      }
      const title = line.kind === 'title';
      ctx.fillStyle = title && colors.title ? colors.title :
        line.kind === 'quote' && theme.paperNote ? colors.muted : colors.ink;
      if (title && theme.glow) {
        ctx.shadowColor = '#9894ff';
        ctx.shadowBlur = 20;
      }
      if (line.paintText) line.paintText(ctx, x+style.indent, y, style, info);
      else ctx.fillText(line.text,x+style.indent,y,1080-2*x-style.indent-(style.right || 0));
      ctx.shadowBlur = 0;
    });
    theme.footer(ctx,info,lines,index,styles);
  }

  const api = { fit, draw, font };
  if (typeof module !== 'undefined') module.exports = api;
  else window.CardEngine = api;
}());
