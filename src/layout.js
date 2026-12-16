(function () {
  'use strict';
  const themes = typeof module !== 'undefined' ? require('./themes') : window.CardThemes;
  const { styles, bottom } = themes.yuanfou;
  function parse(source) {
    const blocks = [];
    let title = '', previousBody = false, divider = false;
    for (const raw of source.split(/\r\n?|\n/)) {
      const line = raw.trim();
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

  function wrap(text, limit, measure) {
    // 句末符号跟随前一个字或单词。仅在整词放不下时再按码点拆分。
    const tokens = text.match(/[a-zA-Z0-9_]+(?:['’-][a-zA-Z0-9_]+)*|\s+|./gu) || [];
    const closing = /^[，。、；：！？」』）】”’…,.!?;:)]$/;
    const units = [];
    for (const token of tokens) {
      if (closing.test(token) && units.length) {
        if (/^\s+$/.test(units[units.length - 1])) units.pop();
        if (units.length) {
          units[units.length - 1] += token;
          continue;
        }
      }
      units.push(token);
    }
    const lines = [];
    let line = '';
    function flush() {
      if (line.trim()) lines.push(line.trim());
      line = '';
    }
    for (const unit of units) {
      if (measure(line + unit) <= limit) {
        line += unit;
        continue;
      }
      flush();
      if (!unit.trim()) continue;
      if (measure(unit) <= limit) {
        line = unit;
        continue;
      }
      const chars = Array.from(unit);
      let end = chars.length - 1;
      while (end > 0 && closing.test(chars[end])) end--;
      for (let i = 0; i <= end; i++) {
        const part = i === end ? chars.slice(end).join('') : chars[i];
        if (measure(line + part) > limit) flush();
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
    const rows = blocks.map(block => {
      const style = styles[block.kind];
      return wrap(block.text, 1080 - 2*x - style.indent - (style.right || 0), s => measure(s, style));
    });
    let page = [], y = theme.start ? theme.start(info, blocks[0] && blocks[0].kind === 'title') : top;
    function advance() {
      if (page.length) pages.push(page);
      page = [];
      y = top;
    }
    blocks.forEach((block, index) => {
      const style = styles[block.kind], pad = style.pad || 0;
      let lines = rows[index];
      const next = blocks[index+1], prev = blocks[index-1];
      const rule = block.rule && theme === themes.yuanfou;
      let gap = block.continuation ? 0 : style.gap;
      if (prev && prev.kind === 'title') gap = theme === themes.easy ? 88 : 40;
      if (rule) gap += 50;
      let keep = style.height + 2*pad;
      if (block.kind === 'heading' && next) {
        const after = styles[next.kind];
        keep = lines.length*style.height + after.gap + Math.min(3,rows[index+1].length)*after.height + 2*(after.pad || 0);
      }
      if (page.length && y + gap + Math.min(keep,bottom-top) > bottom) advance();
      if (page.length) y += gap;
      let start = 0, consumed = 0;
      const naturalBreak = theme === themes.yuanfou && block.kind === 'body';
      while (start < lines.length) {
        y += pad;
        const capacity = Math.floor((bottom-y-pad)/style.height);
        let end = Math.min(start+capacity,lines.length), reflow = false;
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
          page.push({ text:lines[i], y, kind:block.kind, first:i === 0, rule:rule && !i && !!page.length });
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
      count: Math.min(count, 18)
    };
  }
  function fit(blocks, measure, theme = themes.yuanfou, info = {}) {
    const pages = paginate(blocks, measure, theme, info);
    const original = { pages, styles: theme.styles, scale: 1 };
    if (pages.length !== 1) return original;
    const top = theme.start ? theme.start(info, blocks[0].kind === 'title') : theme.top;
    // XZT-SIGNATURE-001 无昵称使用未署名底边。
    const bottom = info.name ? theme.bottom : theme.unsignedBottom || theme.bottom;
    const available = bottom - top;
    for (let percent = 140; percent > 100; percent -= 2) {
      const scale = percent / 100;
      const styles = {};
      for (const kind of Object.keys(theme.styles)) {
        const base = theme.styles[kind];
        styles[kind] = Object.assign({}, base, { size: base.size * scale, height: base.height * scale });
      }
      const candidate = paginate(blocks, measure, theme, info, styles);
      if (candidate.length !== 1) continue;
      const lines = candidate[0], last = lines[lines.length - 1];
      const style = styles[last.kind];
      const height = last.y + style.height + (style.pad || 0) - top;
      if (height > available * 0.85) continue;
      if (percent === 140 && height < available * 0.6) {
        for (const line of lines) line.y += (available - height) / 2;
      }
      return { pages: candidate, styles, scale };
    }
    return original;
  }
  const api = { fit, parse, wrap, paginate, publication, styles, bottom };
  if (typeof module !== 'undefined') module.exports = api;
  else window.CardLayout = api;
}());
