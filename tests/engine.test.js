const test = require('node:test');
const assert = require('node:assert/strict');
const layout = require('../src/layout');
const themes = require('../src/themes');
const engine = require('../src/engine');
const measure = (s, style) => Array.from(s).length * style.size;

test('XZT-ENGINE-001 shared fit uses the mobile line and page geometry', () => {
  const blocks = layout.parse('# 标题\n\n> 摘录\n\n'+'河边散步。'.repeat(200)).blocks;
  const theme = themes.yuanfou;
  const info = { family: theme.family, name: '河边小记' };
  const ctx = {measureText(s) { return {width: Array.from(s).length * parseFloat(this.font.split(' ')[1])}; }};
  const model = engine.fit(ctx,blocks,theme,info,'medium',layout);
  assert.deepEqual(model.pages,layout.fit(blocks,measure,theme,info).pages);
  assert.equal(model.pages.flat().map(x=>x.text).join(''),blocks.map(b=>b.text).join(''));
});

test('refuse an impossible first row instead of an endless empty page', () => {
  const tiny = {...themes.yuanfou, bottom: 90};
  assert.throws(()=>layout.paginate([{kind:'body',text:'第一行'}],measure,tiny),/溢出/);
});

test('末页落款保留正文，不单独生成落款页', () => {
  const body = {kind:'body',text:'河'.repeat(20*17)};
  const note = {kind:'endnote',text:'后记',lines:['后记'],style:{height:78,gap:36}};
  const pages = layout.paginate([body,note],measure);
  assert.equal(pages.length,2);
  assert.equal(pages[1].at(-1).kind,'endnote');
  assert.equal(pages[1][0].kind,'body');
  assert.equal(pages.flat().map(r=>r.text).join(''),body.text+note.text);
});

test('代码行保留缩进、空格符号和尾部空格', () => {
  const raw = '    A␣ B   ';
  const rows = layout.wrap(raw, 5, s=>s.length, 0, true);
  assert.equal(rows.join(''),raw);
  assert.ok(rows.every(r=>r.length <= 5));
});
