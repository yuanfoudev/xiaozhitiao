const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, wrap, paginate, publication, bottom, styles } = require('../src/layout');
const length = s => Array.from(s).length;

test('空输入和分隔线不生成空白页', () => {
  assert.deepEqual(paginate(parse('  \r\n---\n\t').blocks, length), []);
});
test('仅识别约定标记，首个一级标题置顶', () => {
  const doc = parse('开头\n# 标题\n## 小节\n- 条目\n> 引用\n---\n1. **普通**\n# 另一个');
  assert.equal(doc.title, '标题');
  assert.deepEqual(doc.blocks.map(b => b.kind), ['title','body','heading','item','quote','body','heading']);
  assert.equal(doc.blocks[5].text, '1. **普通**');
});
test('标点随前字回退，连续标点不落行首', () => {
  for (const mark of Array.from('，。、；：！？」』').concat(['！」','。”'])) {
    const text = '一二三四' + mark + '五六七八';
    const rows = wrap(text, 4, length);
    assert.equal(rows.join(''), text);
    assert.ok(rows.every(s => length(s) <= 4 && !mark.includes(s[0])));
  }
});
test('保留英文整词，超宽单词才拆分', () => {
  assert.deepEqual(wrap('甲乙 Agent 例', 6, length), ['甲乙','Agent','例']);
  assert.deepEqual(wrap('abcdefghi。', 4, length), ['abcd','efgh','i。']);
});
test('跨页完整保留每行，超出一行时另起一页', () => {
  const text = '甲'.repeat(22 * 40);
  const pages = paginate(parse(text).blocks, s => length(s) * 40);
  assert.deepEqual(pages.map(p => p.length), [17,17,6]);
  assert.equal(pages.flat().map(l => l.text).join(''), text);
  for (const page of pages) {
    assert.equal(page[0].y, 88);
    for (const line of page) assert.ok(line.y + styles[line.kind].height <= bottom);
  }
});
test('发布上限为 18 张，标题按码点截断', () => {
  const title = '甲'.repeat(19) + '😀尾';
  assert.equal(publication(title, 18).count, 18);
  const plan = publication(title, 19);
  assert.equal(plan.count, 19);
  assert.equal(plan.canPublish, false);
  assert.equal(publication(title, 18).canPublish, true);
  assert.equal(plan.title, title.slice(0,-1));
});
test('单换行保留行序，空行增加段间距', () => {
  const [a,b,c] = paginate(parse('甲\n乙\n\n丙').blocks, length)[0];
  assert.equal(b.y - a.y, styles.body.height);
  assert.equal(c.y - b.y, styles.body.height + styles.body.gap);
});

test('截断标题退回配对处并清理孤立标点', () => {
  const prefix = '周六的清晨沿着河边散步最后走到了桥边';
  assert.equal(publication(prefix+'“旧书小店”上',4).title,prefix);
  for (const pair of ['（）','「」','【】','[]','""',"''"]) {
    assert.equal(publication('甲'.repeat(16)+'，'+pair[0]+'长内容'+pair[1],1).title,'甲'.repeat(16));
  }
  assert.equal(publication('甲'.repeat(16)+'“好”！再',1).title,'甲'.repeat(16)+'“好”');
  assert.equal(publication('完整标题？',1).title,'完整标题？');
});
test('各母版按完整视觉行拆长标题、段落、列表和引用', () => {
  for (const theme of Object.values(require('../src/themes'))) {
    for (const kind of Object.keys(theme.styles)) {
      const style = theme.styles[kind];
      const text = '甲乙丙丁'.repeat(360);
      const measure = s => length(s)*style.size;
      const rows = wrap(text,1080-2*theme.x-style.indent-(style.right || 0),measure);
      const pages = paginate([{ kind,text }],measure,theme,{name:'本人'});
      assert.ok(pages.length > 1);
      assert.deepEqual(pages.flat().map(l => l.text),rows);
      for (const page of pages) {
        assert.ok(page[0].y >= theme.top + (style.pad || 0));
        assert.ok(page.at(-1).y + style.height + (style.pad || 0) <= theme.bottom);
      }
    }
  }
});
test('便签长段落按句末回退，续页重新排满且不漏字', () => {
  const text = ('甲'.repeat(342)+'。所以散步还要继续。'+'乙'.repeat(53)).repeat(5);
  const pages = paginate(parse(text).blocks,s => length(s)*44);
  assert.equal(pages.flat().map(l => l.text).join('').replace(/\s/g,''),text.replace(/\s/g,''));
  assert.ok(pages.every(p => p.length && p.at(-1).y+74<=bottom));
});

test('未填昵称时不画页头，首行回到上边距', () => {
  const theme = require('../src/themes').yuanfou;
  const ctx = { fillRect() {}, strokeRect() {}, fillText:assert.fail, drawImage:assert.fail };
  for (const info of [{}, {avatar:{}}]) {
    const [lines] = paginate(parse('# 标题').blocks,length,theme,info);
    assert.equal(lines[0].y,theme.top);
    theme.header(ctx,info,lines,0);
  }
});
test('五种风格默认中号，短文居中且不放大，多页保持原排版', () => {
  const { fit } = require('../src/layout');
  const measure = (text, style) => length(text)*style.size;
  for (const theme of Object.values(require('../src/themes'))) {
    const info = {name:'本人'};
    const top = theme.start ? theme.start(info,false) : theme.top;
    const render = text => fit(parse(text).blocks,measure,theme,info);
    const short = render('今天有风。');
    assert.equal(short.scale,1);
    assert.equal(short.pages[0][0].y + short.styles.body.height/2,(top+theme.bottom)/2);
    const medium = render('甲'.repeat(138));
    assert.equal(medium.scale,1);
    assert.equal(medium.pages.length,1);
    assert.ok(medium.pages[0].at(-1).y + medium.styles.body.height <= theme.bottom);
    for (const [kind,base] of Object.entries(theme.styles)) {
      assert.equal(medium.styles[kind].size, base.size*medium.scale);
      assert.equal(medium.styles[kind].height, base.height*medium.scale);
    }
    const text = '乙'.repeat(600);
    const long = render(text);
    assert.equal(long.scale,1);
    assert.ok(long.pages.length > 1);
    assert.deepEqual(long.pages,paginate(parse(text).blocks,measure,theme,info));
  }
});

test('五个主题小中大比例固定，分页保持全文', () => {
  const { fit } = require('../src/layout');
  const measure = (s, style) => Array.from(s).length * style.size;
  for (const theme of Object.values(require('../src/themes'))) {
    for (const text of ['短句', '河边散步'.repeat(260)]) {
      const { blocks } = parse(text);
      const run = mode => fit(blocks, measure, theme, {}, mode);
      const small = run('small'), large = run('large');
      assert.ok(small.styles.body.size < theme.styles.body.size);
      assert.ok(large.styles.body.size > theme.styles.body.size);
      assert.ok(small.pages.length <= large.pages.length);
      assert.deepEqual([small.scale,run('medium').scale,large.scale],[0.85,1,1.25]);
      for (const result of [small, run('medium'), large]) {
        assert.equal(result.pages.flat().map(line => line.text).join(''), text);
      }
    }
  }
});

test('相邻引用行共用一个框并保留换行，空行或分隔线另起一框', () => {
  const { blocks } = parse('> 甲\n> 乙\n\n> 丙\n---\n> 丁');
  assert.deepEqual(blocks.map(b => b.text), ['甲\n乙', '丙', '丁']);
  const lines = paginate(blocks, length)[0];
  assert.deepEqual(lines.map(l => l.text), ['甲','乙','丙','丁']);
  assert.deepEqual(lines.map(l => l.first), [true,false,true,true]);
});
