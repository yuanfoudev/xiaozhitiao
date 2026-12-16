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

test('切换五种风格只更新选中态，点击生成后才排版并导出', async () => {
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
        getContext: () => ({ measureText: () => ({ width: 20 }), fillText() {}, fillRect() {}, strokeRect() {} }),
        toDataURL() { calls.push('export'); return 'data:image/png,'; }
      };
    }
  };
  const CardLayout = { ...layout };
  for (const key of ['parse','fit']) {
    CardLayout[key] = (...args) => { calls.push(key); return layout[key](...args); };
  }
  const window = { CardThemes, CardLayout, addEventListener() {}, scrollTo() {} };
  runInNewContext(readFileSync(require.resolve('../src/app'), 'utf8'), {
    window, document, console, Image: element, setTimeout, clearTimeout,
    requestAnimationFrame: fn => fn(), cancelAnimationFrame() {}
  });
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
