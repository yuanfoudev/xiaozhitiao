(function () {
  'use strict';
  const themes = typeof module !== 'undefined' ? require('./themes') : window.CardThemes;
  const { styles, bottom } = themes.yuanfou;
  function parse(source) {
    const blocks = [];
    let title = '', previousBody = false, divider = false, previousQuote = false;
    for (const raw of source.split(/\r\n?|\n/)) {
      const line = raw.trim();
      // XZT-TYPE-001 Consecutive quoted lines share a frame but keep their line breaks.
      const quoted = line.startsWith('> ');
      if (quoted && previousQuote) {
        blocks[blocks.length - 1].text += '\n' + line.slice(2).trim();
        continue;
      }
      previousQuote = quoted;
      if (!line) {
        previousBody = false;
        continue;
      }
      if (line === '---') {
        divider = true;
        previousBody = false;
        continue;
      }
      const rule = divider;
      divider = false;
      const match = /^(##|#|-|>) (.+)$/.exec(line);
      if (!match) {
        blocks.push({ kind: 'body', rule, text: line, continuation: previousBody });
        previousBody = true;
        continue;
      }
      previousBody = false;
      const text = match[2].trim();
      if (match[1] === '#' && !title) {
        title = text;
        blocks.unshift({ kind: 'title', text });
      } else {
        blocks.push({ rule, kind: ({ '#': 'heading', '##': 'heading', '-': 'item', '>': 'quote' })[match[1]], text });
      }
    }
    return { title, blocks };
  }

  function wrap(text, limit, measure, offset = 0, preserveSpace = false, rich = false) {
    if (text.includes('\n')) {
      const rows = [];
      for (const part of text.split('\n')) {
        rows.push(...wrap(part, limit, measure, offset, preserveSpace, rich));
        offset += part.length + 1;
      }
      return rows;
    }
    // 句末符号跟随前一个字或单词。仅在整词放不下时再按码点拆分。
    const tokens = text.match(/[a-zA-Z0-9_]+(?:['’-][a-zA-Z0-9_]+)*|\s+|./gu) || [];
    const closing = /^[，。、；：！？」』）】”’…,.!?;:)]$/;
    const units = [];
    for (const token of tokens) {
      if (!preserveSpace && closing.test(token) && units.length) {
        // Styled offsets refer to the original string. Bind the space and
        // punctuation to the prior unit instead of deleting an interior space.
        let suffix = token;
        if (/^\s+$/.test(units[units.length - 1])) {
          const space = units.pop();
          if (rich) suffix = space + token;
        }
        if (units.length) {
          units[units.length - 1] += suffix;
          continue;
        }
      }
      units.push(token);
    }
    const lines = [];
    let line = '';
    function flush() {
      const output = preserveSpace ? line : line.trim();
      if (output) lines.push(output);
      offset += line.length;
      line = '';
    }
    for (const unit of units) {
      if (measure(line + unit, offset) <= limit) {
        line += unit;
        continue;
      }
      flush();
      if (!preserveSpace && !unit.trim()) { offset += unit.length; continue; }
      if (measure(unit, offset) <= limit) {
        line = unit;
        continue;
      }
      const chars = Array.from(unit);
      let end = chars.length - 1;
      while (!preserveSpace && end > 0 && closing.test(chars[end])) end--;
      for (let i = 0; i <= end; i++) {
        const part = i === end ? chars.slice(end).join('') : chars[i];
        if (measure(line + part, offset) > limit) flush();
        line += part;
      }
    }
    flush();
    return lines;
  }

  function paginate(blocks, measure, theme = themes.yuanfou, info = {}, styles = theme.styles) {
    const { top, x } = theme;
    // XZT-SIGNATURE-001 无昵称使用未署名底边。
    const bottom = info.name ? theme.bottom : theme.unsignedBottom || theme.bottom;
    const pages = [];
    const styleFor = block => block.style || styles[block.kind];
    const rows = blocks.map(block => {
      if (block.lines) return block.lines;
      const style = styleFor(block);
      return wrap(block.text, 1080 - 2*x - style.indent - (style.right || 0), (s, start) => measure(s, style, block, start), 0, false, !!block.spans);
    });
    let page = [], y = theme.start ? theme.start(info, blocks[0] && blocks[0].kind === 'title') : top;
    function advance() {
      if (page.length) pages.push(page);
      page = [];
      y = top;
    }
    blocks.forEach((block, index) => {
      const style = styleFor(block), pad = style.pad || 0;
      let lines = rows[index];
      const next = blocks[index+1], prev = blocks[index-1];
      const rule = block.rule && theme.paperNote;
      let gap = block.continuation ? 0 : style.gap;
      if (prev && prev.kind === 'title') gap = theme.titleGap || 40;
      if (rule) gap += 50;
      let keep = style.height + 2*pad;
      if ((block.kind === 'heading' || block.kind === 'subheading') && next) {
        const after = styleFor(next);
        keep = lines.length*style.height + after.gap + Math.min(3,rows[index+1].length)*after.height + 2*(after.pad || 0);
      }
      const endNote = next && next.kind === 'endnote';
      const reserve = endNote ? styleFor(next).gap + styleFor(next).height : 0;
      if (endNote && keep + reserve > bottom - top) throw Error('落款与末行高度溢出');
      // An optional leading decoration travels with the first row. It
      // replaces the paragraph gap and counts even on a brand new page.
      const leading=block.leading;
      if(leading)gap=leading.height;
      if (page.length && y + gap + Math.min(keep + reserve,bottom-top) > bottom) advance();
      if(leading) {
        page.push({kind:'body',y,style:leading,paint:leading.paint});
        y+=gap;
      } else if (page.length) y += gap;
      let start = 0, consumed = 0, cursor = 0;
      const naturalBreak = theme.paperNote && block.kind === 'body' && !block.spans;
      while (start < lines.length) {
        y += pad;
        const capacity = Math.floor((bottom-y-pad)/style.height);
        if (capacity < 1) throw Error('版心溢出，无法完整排入一行');
        let end = Math.min(start+capacity,lines.length), reflow = false;
        // Leave room for the last row and its note on the same page.
        if (reserve && end === lines.length && y + (end-start)*style.height + pad + reserve > bottom) {
          if (end === start+1) throw Error('落款溢出');
          end--;
        }
        // 元否长段落跨页时优先在末尾 48 字内断句，保留原文空格。
        if (naturalBreak && end < lines.length && capacity >= 3) {
          const head = lines.slice(start,end).join('');
          const tail = head.slice(-Math.min(48,Math.floor(head.length*0.45)));
          const sentence = /[。！？；][^。！？；]+$/.exec(tail);
          if (sentence && !/[。！？；]$/.test(tail)) {
            let remaining = sentence[0].length-1;
            while (remaining >= lines[end-1].length) remaining -= lines[--end].length;
            if (remaining) {
              lines[end-1] = lines[end-1].slice(0,-remaining);
              reflow = true;
            }
          }
        }
        for (let i=start; i<end; i++) {
          const row = { text:lines[i], y, kind:block.kind, first:i === 0, rule:rule && !i && !!page.length };
          if (block.style) row.style = style;
          if (block.marker) row.marker = block.marker;
          if (block.paint) row.paint = block.paint;
          if (block.decorate) cursor = block.decorate(row, cursor);
          page.push(row);
          y += style.height;
        }
        if (naturalBreak && end < lines.length) {
          // 根据非空白字符数定位原文切口，保留英文单词间的空格。
          let left = lines.slice(start,end).join('').replace(/\s/g,'').length;
          while (left && consumed < block.text.length) {
            if (!/\s/.test(block.text[consumed++])) left--;
          }
          if (reflow) {
            lines = lines.slice(0,end).concat(wrap(block.text.slice(consumed).trim(),1080-2*x,s => measure(s,style)));
          }
        }
        start = end;
        if (start < lines.length) advance();
      }
      y += pad;
    });
    advance();
    return pages;
  }

  function shortTitle(title) {
    const chars = Array.from(title);
    if (chars.length <= 20) return title;
    const pairs = { '“':'”', '‘':'’', '「':'」', '『':'』', '【':'】', '《':'》', '（':'）', '(':')', '[':']', '{':'}', '〈':'〉' };
    const stack = [];
    let end = 0;
    for (let i = 0; i < 20; i++) {
      const ch = chars[i];
      if (pairs[ch]) stack.push(pairs[ch]);
      else if (ch === stack[stack.length-1]) stack.pop();
      else if (ch === '"' || (ch === "'" && !(/[a-z]/i.test(chars[i-1] || '') && /[a-z]/i.test(chars[i+1])))) stack.push(ch);
      else if (Object.values(pairs).includes(ch)) break;
      if (!stack.length) end = i+1;
    }
    return chars.slice(0,end).join('').replace(/[\s，。、；：！？…—,.!?;:、·~～\-]+$/u,'');
  }

  function publication(title, count) {
    return {
      title: shortTitle(title),
      // XZT-POST-018 Keep the full set for saving, even above the post limit.
      count, canPublish: count >= 1 && count <= 18
    };
  }
  function scaledStyles(theme, scale) {
    const styles = {};
    for (const kind of Object.keys(theme.styles)) {
      const base = theme.styles[kind];
      styles[kind] = Object.assign({}, base, { size: base.size * scale, height: base.height * scale });
    }
    return styles;
  }
  // XZT-SIZE-001 The chosen size never depends on the text length.
  function fit(blocks, measure, theme = themes.yuanfou, info = {}, size = 'medium') {
    const scale = size === 'small' ? 0.85 : size === 'large' ? 1.25 : 1;
    const styles = scale === 1 ? theme.styles : scaledStyles(theme, scale);
    const pages = paginate(blocks, measure, theme, info, styles);
    if (pages.length === 1 && !info.alignTop) {
      const top = theme.start ? theme.start(info, blocks[0].kind === 'title') : theme.top;
      const bottom = info.name ? theme.bottom : theme.unsignedBottom || theme.bottom;
      const lines = pages[0], last = lines[lines.length - 1];
      const style = last.style || styles[last.kind];
      const height = last.y + style.height + (style.pad || 0) - top;
      if (height < (bottom-top)*0.43) {
        for (const line of lines) line.y += (bottom-top-height) / 2;
      }
    }
    return { pages, styles, scale };
  }
  const api = { fit, parse, wrap, paginate, publication, styles, bottom };
  if (typeof module !== 'undefined') module.exports = api;
  else window.CardLayout = api;
}());
