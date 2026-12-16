const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const CardThemes = require('../src/themes');
const layout = require('../src/layout');

test('黑曜沿用 blacksun，风格标签不再含黑日', () => {
  assert.equal(CardThemes.blacksun.label, '黑曜');
  assert.ok(Object.values(CardThemes).every(theme => !theme.label.includes('黑日')));
});

function setup(context = {}) {
  const calls = [];
  function element() {
    return {
      value: '', children: [], dataset: {}, style: {},
      appendChild(child) { this.children.push(child); this.firstChild = this.children[0]; },
      setAttribute(key, value) { this[key] = String(value); },
      removeAttribute(key) { delete this[key]; },
      addEventListener(key, fn) { this[key] = fn; }
    };
  }
  const ids = {};
  const document = {
    getElementById(id) { return ids[id] ||= element(); },
    createTextNode: String,
    createElement(tag) {
      if (tag !== 'canvas') return element();
      return {
        getContext: () => ({ measureText: () => ({ width: 20 }), fillText() {}, fillRect() {}, strokeRect() {}, ...context }),
        toDataURL() { calls.push('export'); return 'data:image/png,'; }
      };
    }
  };
  const CardLayout = { ...layout };
  for (const key of ['parse','fit']) {
    CardLayout[key] = (...args) => { calls.push(key); return layout[key](...args); };
  }
  const window = { CardThemes, CardLayout, CardEngine: require('../src/engine'), addEventListener() {}, scrollTo() {} };
  runInNewContext(readFileSync(require.resolve('../src/app'), 'utf8'), {
    window, document, console, Image: element, setTimeout, clearTimeout,
    requestAnimationFrame: fn => fn(), cancelAnimationFrame() {}
  });
  return { ids, calls };
}

test('切换五种风格只更新选中态，点击生成后才排版并导出', async () => {
  const { ids, calls } = setup();
  ids.source.value = '一段示例文字';
  const choices = ids.themes.children;
  assert.equal(choices.length, 5);
  for (const choice of [...choices.slice(1), choices[0]]) {
    choice.click();
    assert.deepEqual(choices.filter(c => c['aria-pressed'] === 'true'), [choice]);
    assert.deepEqual(calls, []);
  }
  await ids.generate.click();
  assert.deepEqual(calls, ['parse','fit','export']);
  assert.equal(ids.result.hidden, false);
});

test('引用在每页按块绘制右侧两处圆角，保留连续文字和左侧竖线', async () => {
  const corners = [], bars = [], text = [];
  const { ids, calls } = setup({
    measureText: s => ({ width: s.length * 40 }),
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {},
    arcTo(...args) { corners.push(args); },
    fillRect(x,y,w,h) { if (w === 6) bars.push(h); },
    fillText(s) { text.push(s); }
  });
  const quote = '春水'.repeat(300);
  ids.source.value = '> 短句\n\n> ' + quote;
  await ids.generate.click();
  const count = calls.filter(c => c === 'export').length;
  assert.ok(count > 1);
  assert.equal(corners.length, (count + 1) * 2);
  assert.ok(corners.every(c => c[4] === 12));
  assert.equal(bars.length, count + 1);
  assert.equal(text.join(''), '短句' + quote);
});
