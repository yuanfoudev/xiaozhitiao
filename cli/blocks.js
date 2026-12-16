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
    let rule = false;
    for (const block of payload) {
      const { kind, html, raw_text } = block;
      if (kind === 'hr') {
        rule = true;
        continue;
      }
      if (kind === 'h1' && blocks[0]?.kind !== 'title') {
        const content = html === undefined ? { text: raw_text } : inline(html);
        blocks.unshift({ kind: 'title', ...content });
      } else if (kind === 'p') {
        // Python groups consecutive lines into a paragraph. The mobile
        // layout keeps one block per line and suppresses the gap inside it.
        const lines = html === undefined ? raw_text.split('\n') : html.split('<br>');
        lines.forEach((line, i) => {
          const content = html === undefined ? { text: line } : inline(line);
          blocks.push({ kind: 'body', rule: rule && i === 0, continuation: i > 0, ...content });
        });
      } else if (kind === 'code') {
        blocks.push({ kind, rule, text: raw_text });
      } else if (kind === 'image') {
        blocks.push({ kind, rule, text: block.alt || '', src: block.src });
      } else {
        const mapped = { h1: 'heading', h2: 'heading', h3: 'subheading',
          quote: 'quote', ul_item: 'item', ol_item: 'item' }[kind];
        if (!mapped) throw new Error('Unsupported desktop block: ' + kind);
        let source = html ?? raw_text;
        const item = { kind: mapped, rule };
        if (kind === 'ol_item') {
          const match = /^(\p{Nd}+\.)\s+/u.exec(source);
          if (match) {
            item.marker = match[1];
            source = source.slice(match[0].length);
          }
        }
        if (kind === 'quote') {
          const separator = html === undefined ? '\n' : '<br>';
          source = source.split(separator).map(line => line.trim()).join(separator);
        }
        blocks.push({ ...item, ...(html === undefined ? { text: source } : inline(source)) });
      }
      rule = false;
    }
    return blocks;
  }

  if (typeof module !== 'undefined') module.exports = { convert };
  else window.DesktopBlocks = { convert };
}());
