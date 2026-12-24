const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');

// XZT-POST-CAPTION-001
async function publish(text, { on = true, stored, tool = {} } = {}) {
  const ids = {}, notes = [], writes = [];
  function element() {
    return {
      value: '', children: [], dataset: {}, style: { setProperty() {} },
      appendChild(child) { this.children.push(child); this.firstChild = this.children[0]; },
      setAttribute(key, value) { this[key] = String(value); },
      removeAttribute(key) { delete this[key]; },
      addEventListener(key, fn) { this[key] = fn; }
    };
  }
  const document = {
    getElementById: id => ids[id] ||= element(),
    createTextNode: String,
    createElement: tag => tag !== 'canvas' ? element() : {
      getContext: () => ({ measureText: s => ({ width: s.length * 20 }), fillText() {}, fillRect() {}, strokeRect() {},
        beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {}, fill() {} }),
      toDataURL: () => 'data:image/png,'
    }
  };
  const window = {
    CardThemes: require('../src/themes'), CardLayout: require('../src/layout'), CardEngine: require('../src/engine'),
    CardControls: require('../src/controls'), CardPager: require('../src/pager'), addEventListener() {}, scrollTo() {},
    xhs: { miniTool: {
      getStorage: async ({ key }) => ({ data: key === 'caption' ? stored : undefined }),
      setStorage: async args => { writes.push(args); return { errMsg: 'setStorage:ok' }; },
      writeTempFile: async () => ({ filePath: 'x.png' }),
      postNote: async note => { notes.push(note); return {}; },
      ...tool
    } }
  };
  runInNewContext(readFileSync(require.resolve('../src/app'), 'utf8'), {
    window, document, console, Image: element, setTimeout: fn => setTimeout(fn, 0), clearTimeout,
    requestAnimationFrame: fn => fn(), cancelAnimationFrame() {}
  });
  await new Promise(resolve => setTimeout(resolve, 5));
  if (on) {
    ids.captionToggle.checked = true;
    ids.captionToggle.change();
  }
  ids.source.value = text;
  await ids.generate.click();
  await ids.post.click();
  assert.equal(notes.length, 1);
  return { note: notes[0], ids, writes };
}

test('默认不带正文，标题照常预填', async () => {
  const { note, ids } = await publish('# 周末散步\n\n沿着河走。', { on: false });
  assert.equal(note.title, '周末散步');
  assert.ok(!('content' in note));
  assert.equal(ids.captionNote.textContent, '');
});
test('正文去掉排版符号，标题不重复，保留段落、换行与话题', async () => {
  const { note } = await publish('# 周末散步\n\n## 桥边\n第一行\n第二行有**重点**和`代码`\n\n> 引用一\n> 引用二\n\n- 甲\n- 乙\n\n---\n### 小节\n见[链接](https://a.b) #散步 3 * 4');
  assert.equal(note.title, '周末散步');
  assert.equal(note.content, '桥边\n\n第一行\n第二行有重点和代码\n\n引用一\n引用二\n\n甲\n乙\n\n小节\n见链接 #散步 3 * 4');
});
test('没有一级标题时用开头预填，只有整段成为标题才从正文去掉', async () => {
  let { note } = await publish('雨后的石桥\n\n天亮了。');
  assert.equal(note.title, '雨后的石桥');
  assert.equal(note.content, '天亮了。');
  ({ note } = await publish('今天下雨了。我没有带伞。'));
  assert.equal(note.title, '今天下雨了');
  assert.equal(note.content, '今天下雨了。我没有带伞。');
  ({ note } = await publish('天刚亮的时候，沿河的早餐店已经开门了而且排起了长长的队伍。'));
  assert.equal(note.title, '天刚亮的时候');
  assert.ok(note.content.startsWith('天刚亮的时候，沿河'));
});
test('一级标题超过 20 字时标题截短，全文标题留在正文', async () => {
  const title = '一二三四五六七八九十'.repeat(3);
  const { note } = await publish('# ' + title + '\n\n正文。');
  assert.equal(Array.from(note.title).length, 20);
  assert.equal(note.content, title + '\n\n正文。');
});
test('超过 1000 字在句末截断并提示，没有句号时不切开表情', async () => {
  const sentence = '这是一句话，用来凑字数。';
  let { note, ids } = await publish('# 长文\n\n' + sentence.repeat(120));
  assert.ok(note.content.length <= 1000 && note.content.length > 900);
  assert.ok(note.content.endsWith('。'));
  assert.equal(ids.captionNote.textContent, '超过 1000 字，只带前 ' + note.content.length + ' 字');
  ({ note } = await publish('# 长文\n\n甲' + '🌱'.repeat(700)));
  assert.equal(note.content.length, 999);
  assert.ok(note.content.isWellFormed());
  ({ note } = await publish('# 长文\n\n' + '字'.repeat(1000)));
  assert.equal(note.content.length, 1000);
});
test('只有标题时不传空正文', async () => {
  const { note, ids } = await publish('# 只有标题');
  assert.ok(!('content' in note));
  assert.equal(ids.captionNote.textContent, '没有可带入的正文');
});
test('记住开关，下次打开自动恢复，读取失败不影响发布', async () => {
  const { writes } = await publish('正文');
  assert.ok(writes.some(w => w.key === 'caption' && w.data === 'on'));
  const { note } = await publish('标题\n\n正文。', { on: false, stored: 'on' });
  assert.equal(note.content, '正文。');
  const failed = await publish('标题\n\n正文。', { on: false, tool: { getStorage: async () => { throw Error(); } } });
  assert.ok(!('content' in failed.note));
});
