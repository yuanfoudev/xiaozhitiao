const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const CardThemes = require('../src/themes');
const layout = require('../src/layout');

const APP_CODE = readFileSync(require.resolve('../src/app'), 'utf8');
const VALID_AVATAR = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

function createHarness(options = {}) {
  const store = new Map(Object.entries(options.initialStore || {}));
  const calls = [];
  const drawCalls = [];
  const thumbOps = [];
  const ids = {};

  function element(id) {
    return {
      id,
      value: '',
      checked: false,
      hidden: id === 'authorFields' || id === 'portrait' || id === 'result',
      disabled: false,
      files: [],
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

  let canvasCount = 0;
  const document = {
    documentElement: { style: { setProperty() {} }, classList: { toggle() {} } },
    getElementById(id) { return ids[id] ||= element(id); },
    createTextNode: String,
    createElement(tag) {
      if (tag !== 'canvas') return element(tag);
      const isSheet = canvasCount++ === 0;
      if (isSheet) {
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
            fillText(text, x, y) { drawCalls.push({ op: 'fillText', text, x, y }); },
            drawImage(img, x, y, w, h) { drawCalls.push({ op: 'drawImage', img, x, y, w, h }); }
          }),
          toDataURL: () => 'data:image/png;base64,AA=='
        };
      }
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          fillStyle: '',
          fillRect() {},
          drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
            thumbOps.push({ op: 'drawImage', sx, sy, sw, sh, dx, dy, dw, dh });
          }
        }),
        toDataURL(type, quality) {
          thumbOps.push({ op: 'toDataURL', type, quality });
          if (options.thumbDataUrl) return options.thumbDataUrl(quality);
          return VALID_AVATAR;
        }
      };
    }
  };

  class FakeImage {
    setAttribute(key, value) { this[key] = String(value); }
    set src(value) {
      this._src = value;
      this.naturalWidth = options.imageSize ? options.imageSize.w : 160;
      this.naturalHeight = options.imageSize ? options.imageSize.h : 160;
      queueMicrotask(() => {
        const fail = typeof options.failImage === 'function'
          ? options.failImage(value)
          : Boolean(options.failImage);
        if (fail) {
          if (this.onerror) this.onerror(new Error('decode failed'));
        } else {
          if (this.onload) this.onload();
        }
      });
    }
    get src() { return this._src; }
  }

  const miniTool = options.miniTool !== undefined ? options.miniTool : {
    async setStorage(args) {
      calls.push(['setStorage', args]);
      if (options.setStorage) return options.setStorage(args, store);
      store.set(args.key, args.data);
      return { errMsg: 'setStorage:ok' };
    },
    async getStorage(args) {
      calls.push(['getStorage', args]);
      if (options.getStorage) return options.getStorage(args, store);
      return { data: store.has(args.key) ? store.get(args.key) : null };
    }
  };

  const xhs = options.noXhs ? undefined : {
    launchOptions: {
      miniToolEnv: {
        buildVersion: options.buildVersion !== undefined ? options.buildVersion : 9510000
      }
    },
    miniTool
  };

  const revoked = [];
  const URL = {
    createObjectURL: file => 'blob:mock-' + (file.name || 'file'),
    revokeObjectURL: url => revoked.push(url)
  };

  const window = {
    CardThemes,
    CardLayout: layout,
    CardEngine: require('../src/engine'), CardControls: require('../src/controls'), CardPager: require('../src/pager'),
    xhs,
    URL,
    addEventListener() {},
    scrollTo() {}
  };

  const errors = [];
  runInNewContext(APP_CODE, {
    window,
    document,
    console: { error(err) { errors.push(err); }, log() {} },
    Image: FakeImage,
    URL,
    setTimeout: fn => { fn(); return 1; },
    clearTimeout() {},
    requestAnimationFrame: fn => fn(),
    cancelAnimationFrame() {}
  });

  const flush = () => new Promise(resolve => setImmediate(resolve));
  return { ids, store, calls, drawCalls, thumbOps, revoked, errors, flush };
}

test('首次进入默认关闭；开关切换写入一次，生成内容变化再写入，开关关闭不画且保留数据', async () => {
  const h = createHarness();
  await h.flush();

  // 首次进入默认关闭，不显示头像/昵称行
  assert.equal(h.ids.authorToggle.checked, false);
  assert.equal(h.ids.authorFields.hidden, true);
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 0);

  // 打开开关即写一次 setStorage
  h.ids.authorToggle.checked = true;
  await h.ids.authorToggle.trigger('change');
  await h.flush();
  assert.equal(h.ids.authorFields.hidden, false);
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 1);
  assert.equal(h.store.get('signature'), JSON.stringify({ enabled: true, name: '', avatar: '' }));

  // 超过 16 码点截断，填写昵称与头像后生成再写一次
  h.ids.nickname.value = '  一二三四五六七八九十甲乙丙丁戊己庚  ';
  await h.ids.nickname.trigger('input', { isComposing: false });
  assert.equal(Array.from(h.ids.nickname.value).length, 16);

  h.ids.nickname.value = '  小红薯  ';
  await h.ids.nickname.trigger('input', { isComposing: false });
  h.ids.photo.files = [{ name: 'a.jpg' }];
  await h.ids.photo.trigger('change');
  await h.flush();
  assert.equal(h.ids.portrait.src, VALID_AVATAR);

  h.ids.source.value = '测试正文';
  await h.ids.generate.trigger('click');
  await h.flush();
  const expectedOn = JSON.stringify({ enabled: true, name: '小红薯', avatar: VALID_AVATAR });
  assert.equal(h.store.get('signature'), expectedOn);
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 2);
  assert.ok(h.drawCalls.some(c => c.op === 'fillText' && c.text === '小红薯'));
  assert.ok(h.drawCalls.some(c => c.op === 'drawImage'));

  // 内容无变化再次生成，不重复写 setStorage
  await h.ids.back.trigger('click');
  await h.ids.generate.trigger('click');
  await h.flush();
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 2);

  // 关闭开关：写一次 enabled=false，隐藏行但保留昵称和头像数据，生成不画作者
  await h.ids.back.trigger('click');
  h.drawCalls.length = 0;
  h.ids.authorToggle.checked = false;
  await h.ids.authorToggle.trigger('change');
  await h.flush();
  assert.equal(h.ids.authorFields.hidden, true);
  assert.equal(h.ids.nickname.value, '  小红薯  ');
  assert.equal(h.ids.portrait.src, VALID_AVATAR);
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 3);
  assert.equal(h.store.get('signature'), JSON.stringify({ enabled: false, name: '小红薯', avatar: VALID_AVATAR }));

  await h.ids.generate.trigger('click');
  await h.flush();
  assert.equal(h.ids.result.hidden, false);
  assert.ok(!h.drawCalls.some(c => c.op === 'fillText' && c.text === '小红薯'));
  assert.ok(!h.drawCalls.some(c => c.op === 'drawImage'));
  // 生成时未变化不重复写
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 3);

  // 关闭后再打开开关：头像和昵称数据仍在
  await h.ids.back.trigger('click');
  h.ids.authorToggle.checked = true;
  await h.ids.authorToggle.trigger('change');
  await h.flush();
  assert.equal(h.ids.authorFields.hidden, false);
  assert.equal(h.ids.nickname.value, '  小红薯  ');
  assert.equal(h.ids.portrait.src, VALID_AVATAR);

  // 清空昵称后生成：清除存储中的昵称，照常生成且不画作者
  h.drawCalls.length = 0;
  h.ids.nickname.value = '';
  await h.ids.nickname.trigger('input', { isComposing: false });
  await h.ids.generate.trigger('click');
  await h.flush();
  assert.equal(h.ids.result.hidden, false);
  assert.ok(!h.drawCalls.some(c => c.op === 'drawImage'));
  assert.equal(h.store.get('signature'), JSON.stringify({ enabled: true, name: '', avatar: VALID_AVATAR }));
});

test('回填开启态与关闭态，且兼容旧格式无 enabled 字段', async () => {
  // 新格式 enabled=true：开关打开并回填头像昵称
  const hOn = createHarness({
    initialStore: {
      signature: JSON.stringify({ enabled: true, name: '小红薯', avatar: VALID_AVATAR })
    }
  });
  await hOn.flush();
  assert.equal(hOn.ids.authorToggle.checked, true);
  assert.equal(hOn.ids.authorFields.hidden, false);
  assert.equal(hOn.ids.nickname.value, '小红薯');
  assert.equal(hOn.ids.portrait.hidden, false);
  assert.equal(hOn.ids.portrait.src, VALID_AVATAR);

  // 新格式 enabled=false：开关关闭，但头像昵称已回填在隐藏行里，打开开关即出现
  const hOff = createHarness({
    initialStore: {
      signature: JSON.stringify({ enabled: false, name: '隐藏作者', avatar: VALID_AVATAR })
    }
  });
  await hOff.flush();
  assert.equal(hOff.ids.authorToggle.checked, false);
  assert.equal(hOff.ids.authorFields.hidden, true);
  assert.equal(hOff.ids.nickname.value, '隐藏作者');
  assert.equal(hOff.ids.portrait.hidden, false);
  assert.equal(hOff.ids.portrait.src, VALID_AVATAR);

  // 打开开关即显现已有数据
  hOff.ids.authorToggle.checked = true;
  await hOff.ids.authorToggle.trigger('change');
  await hOff.flush();
  assert.equal(hOff.ids.authorFields.hidden, false);
  assert.equal(hOff.ids.nickname.value, '隐藏作者');
  assert.equal(hOff.ids.portrait.src, VALID_AVATAR);

  // 旧格式（无 enabled）：name 非空视为 enabled=true
  const hLegacyOn = createHarness({
    initialStore: {
      signature: JSON.stringify({ name: '旧版作者', avatar: VALID_AVATAR })
    }
  });
  await hLegacyOn.flush();
  assert.equal(hLegacyOn.ids.authorToggle.checked, true);
  assert.equal(hLegacyOn.ids.authorFields.hidden, false);
  assert.equal(hLegacyOn.ids.nickname.value, '旧版作者');
  assert.equal(hLegacyOn.ids.portrait.src, VALID_AVATAR);

  // 旧格式（无 enabled）：name 为空但有头像，视为 enabled=false 并保留头像在隐藏行
  const hLegacyOff = createHarness({
    initialStore: {
      signature: JSON.stringify({ name: '', avatar: VALID_AVATAR })
    }
  });
  await hLegacyOff.flush();
  assert.equal(hLegacyOff.ids.authorToggle.checked, false);
  assert.equal(hLegacyOff.ids.authorFields.hidden, true);
  assert.equal(hLegacyOff.ids.portrait.src, VALID_AVATAR);
});

test('非法缓存数据当作无署名，开关保持关闭且不报错', async () => {
  const invalidPayloads = [
    null,
    123,
    '',
    '{broken-json',
    'null',
    '[]',
    '{}',
    JSON.stringify({ enabled: 'true', name: '合法', avatar: '' }),
    JSON.stringify({ enabled: 1, name: '合法', avatar: '' }),
    JSON.stringify({ name: 123, avatar: '' }),
    JSON.stringify({ name: 'ok', avatar: null }),
    JSON.stringify({ enabled: false, name: '   ', avatar: '' }),
    JSON.stringify({ name: '一'.repeat(17), avatar: '' }),
    JSON.stringify({ name: '含\n换行', avatar: '' }),
    JSON.stringify({ enabled: true, name: '合法', avatar: 'https://example.com/avatar.jpg' }),
    JSON.stringify({ enabled: true, name: '合法', avatar: 'data:image/png;base64,AA==' })
  ];

  for (const data of invalidPayloads) {
    const h = createHarness({ getStorage: async () => ({ data }) });
    await h.flush();
    assert.equal(h.ids.authorToggle.checked, false, `payload should be ignored: ${String(data)}`);
    assert.equal(h.ids.authorFields.hidden, true);
    assert.equal(h.ids.nickname.value, '');
    assert.equal(h.ids.portrait.src, undefined);
  }

  // 头像格式合法但图片解码失败时当作无署名
  const brokenImg = createHarness({
    initialStore: { signature: JSON.stringify({ enabled: true, name: '合法', avatar: VALID_AVATAR }) },
    failImage: true
  });
  await brokenImg.flush();
  assert.equal(brokenImg.ids.authorToggle.checked, false);
  assert.equal(brokenImg.ids.authorFields.hidden, true);
  assert.equal(brokenImg.ids.nickname.value, '');
});

test('存储接口缺失、版本低于 9460、抛错或挂起时不阻塞生成', async () => {
  const scenarios = [
    { label: '无 xhs 容器', opts: { noXhs: true } },
    { label: '缺 storage 接口', opts: { miniTool: {} } },
    { label: '客户端版本低于 9460', opts: { buildVersion: 9459999 } },
    {
      label: '读写均抛错',
      opts: {
        getStorage: async () => { throw new Error('read fail'); },
        setStorage: async () => { throw new Error('write fail'); }
      }
    },
    {
      label: 'setStorage 永不返回',
      opts: { setStorage: () => new Promise(() => {}) }
    }
  ];

  for (const { label, opts } of scenarios) {
    const h = createHarness(opts);
    await h.flush();
    h.ids.source.value = '正文内容';
    h.ids.authorToggle.checked = true;
    await h.ids.authorToggle.trigger('change');
    h.ids.nickname.value = '测试用户';
    await h.ids.generate.trigger('click');
    await h.flush();
    assert.equal(h.ids.result.hidden, false, `${label}: 应照常进入预览`);
    assert.equal(h.ids.save.disabled, false, `${label}: 保存按钮应可用`);
    assert.ok(h.drawCalls.some(c => c.op === 'fillText' && c.text === '测试用户'), `${label}: 本次仍应画署名`);
    if (opts.buildVersion === 9459999) {
      assert.equal(h.calls.length, 0, '版本低于 9460 不应调用 storage 接口');
    }
  }

  // buildVersion 等于 9460 边界时正常写入
  const atBoundary = createHarness({ buildVersion: 9460000 });
  await atBoundary.flush();
  atBoundary.ids.source.value = '边界正文';
  atBoundary.ids.authorToggle.checked = true;
  await atBoundary.ids.authorToggle.trigger('change');
  atBoundary.ids.nickname.value = '边界用户';
  await atBoundary.ids.generate.trigger('click');
  await atBoundary.flush();
  assert.equal(atBoundary.store.get('signature'), JSON.stringify({ enabled: true, name: '边界用户', avatar: '' }));
});

test('选图居中裁切 160x160、超 20KB 降质重试，取消或解码失败保留原头像', async () => {
  const oversized = 'data:image/jpeg;base64,' + 'A'.repeat(21 * 1024);
  const h = createHarness({
    imageSize: { w: 400, h: 200 },
    thumbDataUrl: q => (q >= 0.8 ? oversized : VALID_AVATAR)
  });
  await h.flush();

  h.ids.photo.files = [{ name: 'pic.jpg' }];
  await h.ids.photo.trigger('change');
  await h.flush();

  const crop = h.thumbOps.find(op => op.op === 'drawImage');
  assert.deepEqual(crop, { op: 'drawImage', sx: 100, sy: 0, sw: 200, sh: 200, dx: 0, dy: 0, dw: 160, dh: 160 });
  assert.deepEqual(
    h.thumbOps.filter(op => op.op === 'toDataURL').map(op => op.quality),
    [0.85, 0.65]
  );
  assert.equal(h.ids.portrait.src, VALID_AVATAR);
  assert.equal(h.ids.portrait.hidden, false);
  assert.deepEqual(h.revoked, ['blob:mock-pic.jpg']);

  // 取消选图保留原头像
  h.ids.photo.files = [];
  await h.ids.photo.trigger('change');
  assert.equal(h.ids.portrait.src, VALID_AVATAR);

  // 解码失败保留原头像不报错
  const hFail = createHarness({
    initialStore: { signature: JSON.stringify({ enabled: true, name: '原名', avatar: VALID_AVATAR }) },
    failImage: url => url.startsWith('blob:')
  });
  await hFail.flush();
  assert.equal(hFail.ids.portrait.src, VALID_AVATAR);
  hFail.ids.photo.files = [{ name: 'bad.jpg' }];
  await hFail.ids.photo.trigger('change');
  await hFail.flush();
  assert.equal(hFail.ids.portrait.src, VALID_AVATAR);
  assert.deepEqual(hFail.revoked, ['blob:mock-bad.jpg']);
});

test('只有头像无昵称时不画署名，按未署名排版', () => {
  const length = s => Array.from(s).length;
  const fakeAvatar = { src: VALID_AVATAR };

  for (const [id, theme] of Object.entries(CardThemes)) {
    const texts = [];
    const rects = [];
    let drawImages = 0;
    const ctx = {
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
      fillRect(x, y, w, h) { rects.push({ x, y, w, h }); },
      strokeRect() {},
      fillText(text, x, y) { texts.push({ text, x, y }); },
      drawImage() { drawImages++; }
    };

    const info = { name: '', avatar: fakeAvatar, family: theme.family };
    const [lines] = layout.paginate(layout.parse('# 标题\n正文').blocks, s => length(s) * 40, theme, info);
    if (id === 'yuanfou') {
      assert.equal(lines[0].y, theme.top, 'yuanfou 只有头像无昵称时首行应回到上边距');
    }

    theme.header(ctx, info, lines, 0);
    theme.footer(ctx, info, lines, 0, theme.styles);

    assert.equal(drawImages, 0, `${id}: 只有头像无昵称不应画头像`);
    assert.ok(texts.every(t => t.text === '〈 备忘录'), `${id}: 只有头像无昵称不应画署名文字`);
    if (id === 'easy') {
      assert.ok(!rects.some(r => r.y === 1286), 'easy 只有头像无昵称不应切分页脚盒');
    }

    if (theme.unsignedBottom) {
      const shortBlocks = layout.parse('今天有风。').blocks;
      const measure = (s, st) => length(s) * st.size;
      const unsignedFit = layout.fit(shortBlocks, measure, theme, info);
      const signedFit = layout.fit(shortBlocks, measure, theme, { name: '署名', family: theme.family });
      const top = theme.start ? theme.start(info, false) : theme.top;
      assert.equal(
        unsignedFit.pages[0][0].y + unsignedFit.styles.body.height / 2,
        (top + theme.unsignedBottom) / 2,
        `${id}: 只有头像无昵称时 fit 应使用 unsignedBottom`
      );
      assert.ok(unsignedFit.pages[0][0].y > signedFit.pages[0][0].y, `${id}: 无署名底边应高于有署名`);

      const blocks = layout.parse('# 标题\n' + '甲'.repeat(2000)).blocks;
      const unsignedPages = layout.paginate(blocks, measure, theme, info);
      const signedPages = layout.paginate(blocks, measure, theme, { name: '署名', family: theme.family });
      const maxUnsignedY = Math.max(...unsignedPages.flat().map(l => l.y + theme.styles[l.kind].height));
      const maxSignedY = Math.max(...signedPages.flat().map(l => l.y + theme.styles[l.kind].height));
      assert.ok(maxUnsignedY <= theme.unsignedBottom);
      assert.ok(maxSignedY <= theme.bottom);
      assert.ok(unsignedPages[0].length > signedPages[0].length || maxUnsignedY > theme.bottom, `${id}: paginate 应使用 unsignedBottom`);
    }
  }
});

test('只有昵称画署名且从原头像 x 起画不留空位，有头像时再偏移', () => {
  const length = s => Array.from(s).length;
  const expectedStart = {
    yuanfou: { x: 88, shift: 90 + 24 },
    memo: { x: 64, shift: 62 + 16 },
    easy: { x: 165, shift: 62 + 16 },
    tempA: { x: 116, shift: 62 + 16 },
    blacksun: { x: 120, shift: 62 + 16 }
  };

  for (const [id, theme] of Object.entries(CardThemes)) {
    const runDraw = info => {
      const texts = [];
      const rects = [];
      let drawImages = 0;
      const ctx = {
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
        fillRect(x, y, w, h) { rects.push({ x, y, w, h }); },
        strokeRect() {},
        fillText(text, x, y, maxWidth) { texts.push({ text, x, y, maxWidth }); },
        drawImage() { drawImages++; }
      };
      const [lines] = layout.paginate(layout.parse('# 标题\n正文').blocks, s => length(s) * 40, theme, info);
      theme.header(ctx, info, lines, 0);
      theme.footer(ctx, info, lines, 0, theme.styles);
      return { texts, rects, drawImages, lines };
    };

    const nameOnly = runDraw({ name: '小红薯', avatar: null, family: theme.family });
    const nameDraw = nameOnly.texts.find(t => t.text === '小红薯');
    assert.ok(nameDraw, `${id}: 只有昵称应画署名`);
    assert.equal(nameOnly.drawImages, 0, `${id}: 只有昵称不应画头像`);
    assert.equal(nameDraw.x, expectedStart[id].x, `${id}: 只有昵称应从原头像 x 起画`);
    assert.equal(nameDraw.maxWidth, 976 - expectedStart[id].x);
    if (id === 'yuanfou') {
      assert.equal(nameOnly.lines[0].y, 216, 'yuanfou 只有昵称应保留页头起始位');
    }
    if (id === 'easy') {
      assert.ok(nameOnly.rects.some(r => r.y === 1286), 'easy 只有昵称应切分页脚盒');
    }

    const withAvatar = runDraw({ name: '小红薯', avatar: { src: VALID_AVATAR }, family: theme.family });
    const shiftedDraw = withAvatar.texts.find(t => t.text === '小红薯');
    assert.equal(withAvatar.drawImages, 1, `${id}: 有头像应画头像`);
    assert.equal(shiftedDraw.x, expectedStart[id].x + expectedStart[id].shift, `${id}: 有头像时昵称应向右偏移`);
  }
});

test('开关开启但昵称仅空白时视为未填，照常生成且不绘制署名', async () => {
  const h = createHarness();
  await h.flush();
  h.ids.source.value = '一段文字';
  h.ids.authorToggle.checked = true;
  await h.ids.authorToggle.trigger('change');
  h.ids.nickname.value = '   ';
  await h.ids.generate.trigger('click');
  await h.flush();
  assert.equal(h.ids.result.hidden, false);
  assert.ok(!h.drawCalls.some(c => c.op === 'fillText' && c.text.trim() === ''));
  // 开关切换时写过一次，生成时 name 仍为 '' 未变化不再重写
  assert.equal(h.calls.filter(([m]) => m === 'setStorage').length, 1);
});

test('XZT-SIGNATURE-002: 签名画在昵称下方、限 24 字并保存，无昵称不画，不改变分页', async () => {
  const h = createHarness();
  await h.flush();
  h.ids.authorToggle.checked = true;
  await h.ids.authorToggle.trigger('change');
  h.ids.nickname.value = '小红薯';
  h.ids.bio.value = '字'.repeat(30);
  await h.ids.bio.trigger('input', { isComposing: false });
  assert.equal(h.ids.bio.value, '字'.repeat(24));
  h.ids.bio.value = ' 慢慢写 ';
  h.ids.source.value = '测试正文';
  await h.ids.generate.trigger('click');
  await h.flush();
  const at = text => h.drawCalls.find(c => c.op === 'fillText' && c.text === text);
  assert.ok(at('慢慢写').y > at('小红薯').y);
  assert.equal(at('慢慢写').x, at('小红薯').x);
  assert.equal(JSON.parse(h.store.get('signature')).bio, '慢慢写');
  const y = at('测试正文').y;
  await h.ids.back.trigger('click');
  h.drawCalls.length = 0;
  h.ids.bio.value = '';
  await h.ids.generate.trigger('click');
  await h.flush();
  assert.equal(at('测试正文').y, y);
  assert.ok(!('bio' in JSON.parse(h.store.get('signature'))));
  await h.ids.back.trigger('click');
  h.drawCalls.length = 0;
  h.ids.nickname.value = '';
  h.ids.bio.value = '慢慢写';
  await h.ids.generate.trigger('click');
  await h.flush();
  assert.ok(!at('慢慢写'));
});
