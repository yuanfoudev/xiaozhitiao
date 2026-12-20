(function () {
  'use strict';

  // Only the tags emitted by markdown_parser.render_inline. Decode entities
  // after tokenizing so literal markup in the document stays plain text.
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'" };
  const flags = { strong: 'bold', em: 'italic', code: 'code', span: 'link' };

  function inline(html) {
    let text = '';
    const spans = [], active = {};
    for (const token of html.split(/(<\/?(?:strong|em|code)>|<span class="link">|<\/span>|<br>)/)) {
      if (!token) continue;
      if (token === '<br>') {
        text += '\n';
        continue;
      }
      const tag = /^<(\/?)(strong|em|code|span)(?: class="link")?>$/.exec(token);
      if (tag) {
        const flag = flags[tag[2]];
        if (tag[1]) delete active[flag];
        else active[flag] = true;
        continue;
      }
      const start = text.length;
      text += token.replace(/&(amp|lt|gt|quot|#x27);/g, (_, entity) => entities[entity]);
      if (Object.keys(active).length) spans.push({ start, end: text.length, ...active });
    }
    return spans.length ? { text, spans } : { text };
  }

  function convert(config, payload) {
    const blocks = [];
    if (config.title) blocks.push({ kind: 'title', text: config.title });
    if(config.pdf && config.promotedTitle)blocks[0].depth=1;
    function annotate(item,raw,prefix=""){
      if(!config.pdf)return item;
      const target=window.CardPDF.localTarget(raw);
      if(!target)return item;
      item.pdfTarget=target;
      const wiki=/^\[\[#([^|\]]+)(?:\|([^\]]+))?\]\]$/.exec(raw.trim());
      if(wiki)item.text=prefix+(wiki[2]||wiki[1]);
      return item;
    }
    let rule = false;
    for (const block of payload) {
      const { kind, html, raw_text } = block;
      if (kind === 'hr') {
        rule = true;
        continue;
      }
      if (kind === 'h1' && blocks[0]?.kind !== 'title') {
        const content = html === undefined ? { text: raw_text } : inline(html);
        blocks.unshift({ kind: 'title', ...content, ...(config.pdf?{depth:1}:{}) });
      } else if (kind === 'p') {
        // Python groups consecutive lines into a paragraph. The mobile
        // layout keeps one block per line and suppresses the gap inside it.
        const lines = html === undefined ? raw_text.split('\n') : html.split('<br>');
        const rawLines = config.pdf ? raw_text.split('\n') : [];
        lines.forEach((line, i) => {
          const content = html === undefined ? { text: line } : inline(line);
          blocks.push(annotate({ kind: 'body', rule: rule && i === 0, continuation: i > 0, ...content },rawLines[i]));
        });
      } else if (kind === 'code') {
        blocks.push({ kind, rule, text: raw_text });
      } else if (kind === 'image') {
        blocks.push({ kind, rule, text: block.alt || '', ...(block.bitmap ? {bitmap:block.bitmap} : {src:block.src}) });
      } else {
        const mapped = { h1: 'heading', h2: 'heading', h3: 'subheading', h4:'subheading', h5:'subheading', h6:'subheading',
          quote: 'quote', ul_item: 'item', ol_item: 'ol_item' }[kind];
        if (!mapped) throw new Error('Unsupported desktop block: ' + kind);
        let source = html ?? raw_text;
        const item = { kind: mapped, rule };
        if (kind === 'quote') {
          const separator = html === undefined ? '\n' : '<br>';
          source = source.split(separator).map(line => line.trim()).join(separator);
        }
        if(config.pdf && /^h[1-6]$/.test(kind))item.depth=Number(kind[1]);
        Object.assign(item,html===undefined?{text:source}:inline(source));
        // Keep the number inside the painted text, including rich-text offsets.
        // Only strip it for the PDF destination lookup, never for drawing.
        if(config.pdf && kind==='ol_item'){
          const prefix=/^\p{Nd}+\.\s+/u.exec(raw_text)?.[0] || '';
          annotate(item,raw_text.slice(prefix.length),prefix);
        }else if(config.pdf && mapped==='item'){
          annotate(item,raw_text);
        }
        blocks.push(item);
      }
      rule = false;
    }
    return blocks;
  }

  if (typeof module !== 'undefined') module.exports = { convert };
  else window.DesktopBlocks = { convert };
}());
