const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../src/layout');
const { convert } = require('../cli/blocks');

test('普通稿与手机按块一致，段内换行、空行、引文及分隔线不混淆', () => {
  const source = '# 游记\n## 河边\n---\n第一行\n第二行\n\n另段\n> 一\n>   二\n\n> 三\n- 甲\n- 乙\n# 延伸\n---';
  assert.deepEqual(convert({ title: '游记' }, [
    { kind: 'h2', html: '河边' }, { kind: 'hr' },
    { kind: 'p', html: '第一行<br>第二行' }, { kind: 'p', html: '另段' },
    { kind: 'quote', html: '一<br>  二' }, { kind: 'quote', html: '三' },
    { kind: 'ul_item', html: '甲' }, { kind: 'ul_item', html: '乙' },
    { kind: 'h1', html: '延伸' }, { kind: 'hr' },
  ]), parse(source).blocks);
});

test('标题由上游提取，保留下游收到的所有一级标题和独立列表编号', () => {
  assert.deepEqual(convert({ title: '指定 & 名' }, [
    { kind: 'h1', html: '原题' }, { kind: 'h3', html: '方法' },
    { kind: 'ol_item', html: '17. <strong>首项</strong>' },
    { kind: 'ul_item', html: '2. 文本' },
  ]), [
    { kind: 'title', text: '指定 & 名' }, { kind: 'heading', text: '原题', rule: false },
    { kind: 'subheading', text: '方法', rule: false },
    { kind: 'item', marker: '17.', text: '首项', rule: false, spans: [{ start: 0, end: 2, bold: true }] },
    { kind: 'item', text: '2. 文本', rule: false },
  ]);
});

test('嵌套样式按解码后 UTF-16 位置分段，跨行引用计入换行符', () => {
  const [quote, body, next] = convert({}, [
    { kind: 'quote', html: '🦢<strong>风<em>雨</em></strong><br><span class="link">A&amp;B</span>' },
    { kind: 'p', html: '&lt;em&gt;&amp;lt;&quot;&#x27;<br><code> x  &lt;br&gt;</code>' },
  ]);
  assert.equal(quote.text, '🦢风雨\nA&B');
  assert.deepEqual(quote.spans, [
    { start: 2, end: 3, bold: true }, { start: 3, end: 4, bold: true, italic: true },
    { start: 5, end: 8, link: true },
  ]);
  assert.equal(body.text, "<em>&lt;\"'");
  assert.ok(!body.spans);
  assert.equal(next.text, ' x  <br>');
  assert.deepEqual(next.spans, [{ start: 0, end: 8, code: true }]);
});

test('代码逐字保留，图注和路径不作 HTML 解析，连续分隔符合并', () => {
  const code = '\t  a < b\n\n  ';
  assert.deepEqual(convert({}, [
    { kind: 'hr' }, { kind: 'hr' }, { kind: 'code', raw_text: code },
    { kind: 'image', alt: 'A & B', src: '/tmp/有 空格.png' },
  ]), [
    { kind: 'code', text: code, rule: true },
    { kind: 'image', text: 'A & B', src: '/tmp/有 空格.png', rule: false },
  ]);
  assert.throws(() => convert({}, [{ kind: 'unknown' }]), /Unsupported/);
});

test('未指定标题时将中途首个一级标题置顶，后续一级标题转成小节', () => {
  const source = '序言\n---\n# 游记\n开头\n# 附录';
  assert.deepEqual(convert({ title: '' }, [
    { kind: 'p', html: '序言' }, { kind: 'hr' }, { kind: 'h1', html: '游记' },
    { kind: 'p', html: '开头' }, { kind: 'h1', html: '附录' },
  ]), parse(source).blocks);
});
