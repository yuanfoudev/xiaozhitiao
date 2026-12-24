const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const CardThemes = require('../src/themes');
const layout = require('../src/layout');

const APP_CODE = readFileSync(require.resolve('../src/app'), 'utf8');

function createHarness(options = {}) {
  const calls = [];
  const ids = {};
  let timerSeq = 0;
  const timers = new Map();

  function element(id) {
    return {
      id,
      value: '',
      checked: false,
      hidden: id === 'authorFields' || id === 'portrait' || id === 'result',
      inert: id === 'rewardSheet',
      'aria-hidden': id === 'rewardSheet' ? 'true' : undefined,
      querySelector() { return { cloneNode: () => element('svg') }; },
      disabled: false,
      children: [],
      dataset: {},
      style: {},
      textContent: '',
      appendChild(child) {
        this.children.push(child);
        this.firstChild = this.children[0];
      },
      setAttribute(key, value) { this[key] = String(value); },
      removeAttribute(key) { delete this[key]; },
      addEventListener(type, fn) {
        this._listeners = this._listeners || {};
        (this._listeners[type] = this._listeners[type] || []).push(fn);
      },
      async trigger(type, event = {}) {
        const list = (this._listeners && this._listeners[type]) || [];
        let result;
        for (const fn of list) result = await fn(event);
        return result;
      },
      focus() {}
    };
  }

  const document = {
    documentElement: { style: { setProperty() {} }, classList: { toggle() {} } },
    getElementById(id) { return ids[id] ||= element(id); },
    createTextNode: String,
    createElement(tag) {
      if (tag !== 'canvas') return element(tag);
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          save() {},
          restore() {},
          beginPath() {},
          arc() {},
          clip() {},
          stroke() {},
          moveTo() {},
          lineTo() {},
          arcTo() {},
          fill() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          measureText: s => ({ width: Array.from(s).length * 20 }),
          fillRect() {},
          strokeRect() {},
          fillText() {},
          drawImage() {}
        }),
        toDataURL: () => 'data:image/png;base64,AA=='
      };
    }
  };

  class FakeImage {
    setAttribute(key, value) { this[key] = String(value); }
    set src(value) {
      this._src = value;
      queueMicrotask(() => {
        if (this.onload) this.onload();
      });
    }
    get src() { return this._src; }
  }

  const miniTool = {
    async writeTempFile(args) {
      calls.push(['writeTempFile', args]);
      return { filePath: 'mock/1.png', errMsg: 'writeTempFile:ok' };
    },
    async saveImageToPhotosAlbum(args) {
      calls.push(['saveImageToPhotosAlbum', args]);
      return { errMsg: 'saveImageToPhotosAlbum:ok' };
    },
    async postNote(args) {
      calls.push(['postNote', args]);
      return { errMsg: 'postNote:ok' };
    },
    async setCloseRetentionEnabled(args) {
      calls.push(['setCloseRetentionEnabled', args]);
      return { errMsg: 'setCloseRetentionEnabled:ok' };
    }
  };

  if (options.rewardAuthor !== null) {
    miniTool.rewardAuthor = function (...args) {
      calls.push(['rewardAuthor', args]);
      if (typeof options.rewardAuthor === 'function') return options.rewardAuthor(...args);
      return Promise.resolve({ errMsg: 'rewardAuthor:ok', amount: 66 });
    };
  }

  const xhs = options.noXhs ? undefined : {
    launchOptions: options.noLaunchOptions ? undefined : {
      miniToolEnv: {
        buildVersion: options.buildVersion !== undefined ? options.buildVersion : 9533000
      }
    },
    miniTool
  };

  const window = {
    CardThemes,
    CardLayout: layout,
    CardEngine: require('../src/engine'), CardControls: require('../src/controls'), CardPager: require('../src/pager'),
    xhs,
    addEventListener() {},
    scrollTo() {}
  };

  const errors = [];
  runInNewContext(APP_CODE, {
    window,
    document,
    console: { error(err) { errors.push(err); }, log() {} },
    Image: FakeImage,
    setTimeout(fn, ms) {
      if (ms === 8000 || ms === 4000) {
        const id = ++timerSeq;
        timers.set(id, { fn, ms });
        return id;
      }
      fn();
      return ++timerSeq;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestAnimationFrame: fn => fn(),
    cancelAnimationFrame() {}
  });

  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve));
  };

  async function generateResult(text = '一段正文内容') {
    ids.source.value = text;
    await ids.generate.trigger('click');
    await flush();
  }

  return { ids, calls, timers, errors, window, flush, generateResult };
}

const visible = h => h.ids.rewardSheet['aria-hidden'] === 'false';
const callsOf = (h, name) => h.calls.filter(([method]) => method === name);

async function savedResult(options) {
  const h = createHarness(options);
  assert.equal(visible(h), false);
  await h.generateResult();
  assert.equal(h.ids.result.hidden, false);
  assert.equal(visible(h), false);
  await h.ids.save.trigger('click');
  assert.equal(visible(h), true);
  assert.equal(h.ids.rewardSheet.dataset.variant, 'paper');
  assert.equal(h.ids.status.textContent, '');
  assert.equal(callsOf(h, 'rewardAuthor').length, 0);
  assert.equal(callsOf(h, 'setCloseRetentionEnabled').length, 0);
  return h;
}

test('XZT-REWARD-001: 下次吧或遮罩关闭，再保存和重新生成均不重复弹', async () => {
  for (const buildVersion of [9533000, 9540000]) {
    const h = await savedResult({ buildVersion });
    const { rewardSheet, rewardLater, reward, result, save, back } = h.ids;
    assert.equal(result.inert, true);
    await rewardSheet.trigger('click', { target: reward });
    assert.equal(visible(h), true);
    if (buildVersion === 9533000) await rewardLater.trigger('click');
    else await rewardSheet.trigger('click', { target: rewardSheet });
    assert.equal(visible(h), false);
    assert.equal(result.inert, false);
    await reward.trigger('click');
    assert.equal(callsOf(h, 'rewardAuthor').length, 0);
    await save.trigger('click');
    assert.equal(visible(h), false);
    assert.equal(h.ids.status.textContent, '已保存 1 张');
    await back.trigger('click');
    await h.generateResult('新的正文');
    await save.trigger('click');
    assert.equal(visible(h), false);
    assert.equal(callsOf(h, 'saveImageToPhotosAlbum').length, 3);
  }
});

test('XZT-REWARD-001: 低版本或缺方法保留成功提示，容器外不弹', async () => {
  for (const opts of [{ buildVersion: 9532999 }, { rewardAuthor: null }, { noXhs: true }]) {
    const h = createHarness(opts);
    await h.generateResult();
    await h.ids.save.trigger('click');
    assert.equal(visible(h), false);
    assert.equal(h.ids.status.textContent, opts.noXhs ? '请在小红书 App 内使用' : '已保存 1 张');
    await h.ids.reward.trigger('click');
    assert.equal(callsOf(h, 'rewardAuthor').length, 0);
  }
});

test('XZT-REWARD-001: 发布页打开或失败、保存失败和部分成功均不消耗展示机会', async () => {
  const h = createHarness();
  const tool = h.window.xhs.miniTool;
  await h.generateResult('正文段落。\n\n'.repeat(50));
  assert.ok(h.ids.track.children.length > 1);
  await h.ids.post.trigger('click');
  assert.equal(callsOf(h, 'postNote').length, 1);
  assert.equal(visible(h), false);
  tool.postNote = async () => { throw Error(); };
  await h.ids.post.trigger('click');
  assert.equal(visible(h), false);
  const original = tool.saveImageToPhotosAlbum;
  for (const failAt of [1, 2]) {
    let n = 0;
    tool.saveImageToPhotosAlbum = async args => {
      if (++n !== failAt) return original(args);
      if (failAt === 1) throw Error();
      return { errMsg: 'saveImageToPhotosAlbum:fail' };
    };
    await h.ids.save.trigger('click');
    assert.equal(n, failAt);
    assert.equal(visible(h), false);
    assert.equal(h.ids.status.textContent, '保存失败');
  }
  tool.saveImageToPhotosAlbum = original;
  await h.ids.save.trigger('click');
  assert.equal(visible(h), true);
});

test('XZT-REWARD-001: 只接受卡片内点击，无参调用一次，完成后收起', async () => {
  let finish;
  const h = await savedResult({ rewardAuthor: () => new Promise(resolve => { finish = resolve; }) });
  const { reward } = h.ids;
  const pending = reward.trigger('click');
  assert.equal(reward.disabled, true);
  await reward.trigger('click');
  assert.deepEqual(callsOf(h, 'rewardAuthor'), [['rewardAuthor', []]]);
  finish({ errMsg: 'rewardAuthor:ok', amount: 88 });
  await pending;
  assert.equal(reward.disabled, false);
  assert.equal(visible(h), false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.ids.status.textContent, '');
  assert.deepEqual(h.errors, []);
});

test('XZT-REWARD-001: 挂起 8 秒恢复，允许提前收起并继续操作', async () => {
  for (const closeEarly of [false, true]) {
    const h = await savedResult({ rewardAuthor: () => new Promise(() => {}) });
    const { reward, rewardLater, save, post } = h.ids;
    const pending = reward.trigger('click');
    const [timer] = h.timers.values();
    assert.equal(timer.ms, 8000);
    assert.equal(reward.disabled, true);
    if (closeEarly) {
      await rewardLater.trigger('click');
      await save.trigger('click');
      assert.equal(visible(h), false);
      assert.equal(callsOf(h, 'saveImageToPhotosAlbum').length, 2);
    }
    timer.fn();
    await pending;
    assert.equal(visible(h), false);
    assert.equal(reward.disabled, false);
    assert.equal(save.disabled, false);
    await post.trigger('click');
    assert.equal(callsOf(h, 'postNote').length, 1);
  }
});

test('XZT-REWARD-001: 拒绝或同步抛错均收起并可继续保存', async () => {
  for (const rewardAuthor of [() => Promise.reject(Error()), () => { throw Error(); }]) {
    const h = await savedResult({ rewardAuthor });
    await h.ids.reward.trigger('click');
    assert.equal(h.ids.reward.disabled, false);
    assert.equal(visible(h), false);
    await h.ids.save.trigger('click');
    assert.equal(h.ids.status.textContent, '已保存 1 张');
    assert.deepEqual(h.errors, []);
  }
});
