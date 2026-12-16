(function () {
  'use strict';
  const REWARD_SHEET_VARIANT = 'paper';
  const rewardSheet = document.getElementById('rewardSheet');
  rewardSheet.dataset.variant = REWARD_SHEET_VARIANT;
  const layout = window.CardLayout;
  const byId = id => document.getElementById(id);
  const source = byId('source');
  const generate = byId('generate'), save = byId('save'), post = byId('post'), reward = byId('reward');
  const result = byId('result'), status = byId('status');
  const editor = byId('editor'), track = byId('track'), back = byId('back');
  const viewport = byId('viewport');
  const themes = window.CardThemes;
  let theme = themes.yuanfou, family, info, styles, pages = [], plan, busy = false;
  const sheet = document.createElement('canvas');
  sheet.width = 1080;
  sheet.height = 1440;
  const ctx = sheet.getContext && sheet.getContext('2d');
  if (!layout || !ctx || !sheet.toDataURL) return;
  const font = style => (style.bold ? '700 ' : '500 ') + style.size + 'px ' + family;

  function draw(index) {
    const lines = pages[index], colors = theme.palette;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    theme.header(ctx,info,lines,index);
    lines.forEach((line,i) => {
      const style = styles[line.kind], x = theme.x;
      const y = line.y + style.height / 2;
      if (line.rule) {
        ctx.fillStyle = '#EBE8DC';
        ctx.fillRect(x,line.y-52,1080-2*x,2);
      }
      ctx.font = font(style);
      ctx.fillStyle = colors.muted;
      if (line.kind === 'item' && line.first) ctx.fillText('•', x+8, y);
      if (line.kind === 'quote') {
        const start = !i || line.first ? style.pad : 0;
        const next = lines[i+1];
        const end = !next || next.first ? style.pad : 0;
        ctx.fillStyle = colors.quote;
        ctx.fillRect(x,line.y-start,1080-2*x,style.height+start+end);
        ctx.fillStyle = colors.bar;
        ctx.fillRect(x,line.y-start,6,style.height+start+end);
      }
      const title = line.kind === 'title';
      ctx.fillStyle = title && colors.title ? colors.title :
        line.kind === 'quote' && theme === themes.yuanfou ? colors.muted : colors.ink;
      if (title && theme.glow) {
        ctx.shadowColor = '#9894ff';
        ctx.shadowBlur = 20;
      }
      ctx.fillText(line.text,x+style.indent,y,1080-2*x-style.indent-(style.right || 0));
      ctx.shadowBlur = 0;
    });
    theme.footer(ctx,info,lines,index,styles);
  }

  const exports = [];
  async function exportPage(index) {
    draw(index);
    if (sheet.toBlob && window.URL && URL.createObjectURL) {
      const blob = await new Promise(resolve => sheet.toBlob(resolve, 'image/png'));
      if (blob) return { blob, url: URL.createObjectURL(blob) };
    }
    return { url: sheet.toDataURL('image/png') };
  }
  function fileData(page) {
    if (!page.blob) return page.url;
    // Convert only the current PNG for the bridge, without retaining base64 copies.
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(page.blob);
    });
  }
  async function prepareImages() {
    for (let i = 0; i < pages.length; i++) {
      const page = await exportPage(i);
      exports.push(page);
      const img = new Image();
      img.id = 'page-' + i;
      img.alt = '第 ' + (i+1) + ' 页';
      img.src = page.url;
      track.appendChild(img);
      dots.appendChild(document.createElement('span'));
    }
    const first = track.firstChild;
    if (first.decode) await first.decode();
  }

  const dots = byId('dots');
  let frame, index = -1;
  function preview() {
    if (result.hidden || !pages.length) return;
    const current = Math.max(0, Math.min(pages.length - 1,
      Math.round(viewport.scrollLeft / (viewport.clientWidth || 1))));
    if (index === current) return;
    index = current;
    for (const img of track.children) img.setAttribute('aria-hidden', img !== track.children[index]);
    for (const dot of dots.children) dot.className = '';
    dots.children[index].className = 'current';
    byId('count').textContent = '第 '+(index+1)+' 页，共 '+pages.length+' 页';
  }
  viewport.addEventListener('scroll', () => {
    if (frame == null) frame = requestAnimationFrame(() => {
      frame = null;
      preview();
    });
  });
  function clear() {
    clearTimeout(statusTimer);
    viewport.scrollLeft = 0;
    result.hidden = true;
    pages = [];
    index = -1;
    sheet.width = 1080;
    track.textContent = dots.textContent = byId('count').textContent = '';
    for (const page of exports) if (page.blob) URL.revokeObjectURL(page.url);
    exports.length = 0;

    editor.hidden = false;
    save.disabled = post.disabled = true;
    status.textContent = '';
  }
  function bounded(task, ms) {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), ms);
      function finish(value) { clearTimeout(timer); resolve(value); }
      task.then(finish, () => finish(null));
    });
  }
  const authorToggle = byId('authorToggle'), authorFields = byId('authorFields');
  const nickname = byId('nickname'), photo = byId('photo'), portrait = byId('portrait');
  let avatar = null, edited = false, selection = 0;
  let saved = JSON.stringify({ enabled: false, name: '', avatar: '' }), writes = Promise.resolve();

  function imageFrom(url) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
  function showAvatar(img) {
    avatar = img;
    portrait.hidden = !img;
    if (img) portrait.src = img.src;
    else portrait.removeAttribute('src');
  }
  function currentName() {
    return Array.from((nickname.value || '').trim()).slice(0,16).join('').trim();
  }
  function serializeSignature() {
    return JSON.stringify({
      enabled: Boolean(authorToggle.checked),
      name: currentName(),
      avatar: avatar ? avatar.src : ''
    });
  }
  // XZT-SIGNATURE-001 只回填本地手填值，兼容旧格式无 enabled 时按 name 非空推导，迟到读取不覆盖编辑。
  async function restoreSignature() {
    if (olderThan(9460) || !available('getStorage')) return;
    try {
      const { data } = await call('getStorage', { key: 'signature' });
      if (typeof data !== 'string') return;
      const value = JSON.parse(data);
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          typeof value.name !== 'string' || Array.from(value.name).length > 16 ||
          typeof value.avatar !== 'string' || /[\r\n]/.test(value.name)) return;
      if (value.enabled !== undefined && typeof value.enabled !== 'boolean') return;
      const name = value.name.trim(), url = value.avatar;
      const enabled = value.enabled !== undefined ? value.enabled : Boolean(name);
      if (!enabled && !name && !url) return;
      if (url && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(url)) return;
      const img = url ? await imageFrom(url) : null;
      if (edited || (url && !img)) return;
      saved = JSON.stringify({ enabled, name, avatar: url });
      nickname.value = name;
      showAvatar(img);
      authorToggle.checked = enabled;
      authorFields.hidden = !enabled;
    } catch (error) { /* 无可用缓存 */ }
  }
  // XZT-SIGNATURE-001 只写本地 storage，低版本或失败静默跳过，生成不等待存储。
  function persistSignature(data) {
    if (olderThan(9460) || !available('setStorage')) return;
    writes = writes.then(async () => {
      if (data === saved) return;
      const res = await call('setStorage', { key: 'signature', data });
      if (res && res.errMsg === 'setStorage:ok') saved = data;
    }).catch(() => { /* 本次仍按输入生成 */ });
  }
  function limitName() {
    // XZT-SIGNATURE-001 按码点限制 16 字，避免截断表情。
    nickname.value = Array.from(nickname.value).slice(0,16).join('');
  }
  nickname.addEventListener('input', event => {
    edited = true;
    if (!event.isComposing) limitName();
  });
  nickname.addEventListener('compositionend', limitName);
  // XZT-SIGNATURE-001 开关关闭即隐藏作者行且保留数据，切换时写一次 storage。
  authorToggle.addEventListener('change', () => {
    edited = true;
    authorFields.hidden = !authorToggle.checked;
    persistSignature(serializeSignature());
  });
  photo.addEventListener('change', async () => {
    const file = photo.files[0];
    if (!file) return;
    photo.value = '';
    const current = ++selection;
    let url;
    try {
      url = URL.createObjectURL(file);
      const img = await imageFrom(url);
      if (!img || current !== selection) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 160;
      const w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w,h);
      if (!side) return;
      const thumb = canvas.getContext('2d');
      thumb.fillStyle = '#fff';
      thumb.fillRect(0,0,160,160);
      thumb.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,160,160);
      let jpeg = canvas.toDataURL('image/jpeg',0.85);
      // XZT-SIGNATURE-001 按缓存字符串大小控制在 20 KB 左右，最多重试一次。
      if (jpeg.length > 20*1024) jpeg = canvas.toDataURL('image/jpeg',0.65);
      const next = await imageFrom(jpeg);
      if (next && current === selection) {
        edited = true;
        showAvatar(next);
      }
    } catch (error) { /* 保留原头像 */ }
    finally { if (url) URL.revokeObjectURL(url); }
  });
  async function loadSerif() {
    if (!document.fonts || !document.fonts.load) return false;
    const faces = await Promise.all([500,700].map(weight =>
      document.fonts.load(weight + ' 44px NoteSerif','文章')));
    return faces.every(list => list.length > 0);
  }
  function minimumLoading() {
    // Start the minimum display time after the loading state has painted.
    return new Promise(resolve => requestAnimationFrame(() =>
      requestAnimationFrame(() => setTimeout(resolve, 400))));
  }
  async function generateCards() {
    if (busy) return;
    const parsed = layout.parse(source.value);
    if (!parsed.blocks.length) return source.focus();
    clear();
    busy = generate.disabled = source.readOnly = true;
    generate.textContent = '生成中';
    generate.setAttribute('aria-busy','true');
    const minimum = minimumLoading();
    try {
      edited = true;
      authorToggle.disabled = nickname.disabled = photo.disabled = true;
      const enabled = Boolean(authorToggle.checked);
      const name = currentName();
      // XZT-SIGNATURE-001 开关关闭不画作者且保留数据；有变化写 storage，不阻塞生成。
      const author = enabled ? { name, avatar } : { name: '', avatar: null };
      persistSignature(JSON.stringify({ enabled, name, avatar: avatar ? avatar.src : '' }));
      const loaded = await bounded(loadSerif(),3000);
      // Keep measurement and later exports identical even if fonts arrive late.
      family = loaded ? theme.family : theme.fallback;
      info = Object.assign({}, author, { family });
      let lastStyle;
      const fitted = layout.fit(parsed.blocks, (text, style) => {
        if (style !== lastStyle) ctx.font = font(style);
        lastStyle = style;
        return ctx.measureText(text).width;
      }, theme, info);
      pages = fitted.pages;
      styles = fitted.styles;
      if (!pages.length) return;
      await prepareImages();
      await minimum;
      editor.hidden = true;
      plan = layout.publication(parsed.title, pages.length);
      result.hidden = false;
      viewport.scrollLeft = 0;
      window.scrollTo(0,0);
      preview();
      save.disabled = post.disabled = false;
    } catch (error) {
      clear();
      console.error(error);
    } finally {
      await minimum;
      authorToggle.disabled = nickname.disabled = photo.disabled = false;
      generate.removeAttribute('aria-busy');
      generate.textContent = '生成卡片';
      busy = generate.disabled = source.readOnly = false;
    }
  }

  function available(name) {
    const tool = window.xhs && window.xhs.miniTool;
    return tool && typeof tool[name] === 'function' ? tool : null;
  }
  const outside = '请在小红书 App 内使用';
  function call(name, args) {
    const tool = available(name);
    if (!tool) throw new Error(outside);
    return arguments.length > 1 ? tool[name](args) : tool[name]();
  }
  function olderThan(minimum) {
    const options = window.xhs && window.xhs.launchOptions;
    const version = options && options.miniToolEnv && options.miniToolEnv.buildVersion;
    return version > 0 && Math.floor(version/1000) < minimum;
  }
  let rewardShown = false;
  // XZT-REWARD-001 9.53.3 以下或方法缺失不展示，避免旧客户端无返回。
  function canReward() {
    return !olderThan(9533) && Boolean(available('rewardAuthor'));
  }
  function offerReward(saved) {
    // XZT-REWARD-001 页面内只展示一次，返回编辑、重新生成或关闭均不重置。
    if (rewardShown || !canReward()) return false;
    byId('rewardTitle').textContent = '✓ 已保存 ' + saved + ' 张';
    byId('rewardMark').appendChild(editor.querySelector('.mark').cloneNode(true));
    rewardShown = true;
    result.inert = true;
    rewardSheet.inert = false;
    rewardSheet.setAttribute('aria-hidden', 'false');
    rewardSheet.focus({ preventScroll: true });
    return true;
  }
  function dismissReward() {
    if (rewardSheet.inert) return;
    result.inert = false;
    save.focus();
    rewardSheet.inert = true;
    rewardSheet.setAttribute('aria-hidden', 'true');
  }
  async function rewardAuthor() {
    // XZT-REWARD-001 仅响应卡片内主动点击，防连点，不读取支付结果。
    if (!rewardShown || rewardSheet.inert || reward.disabled) return;
    reward.disabled = true;
    try {
      // XZT-REWARD-001 失败或 8 秒无返回均收起，不影响已完成的保存。
      if (canReward()) await bounded(Promise.resolve(call('rewardAuthor')), 8000);
    } catch (err) { /* 客户端同步抛错也收起 */ }
    finally {
      reward.disabled = false;
      dismissReward();
    }
  }
  async function safeArea() {
    if (!available('getWindowInfo') || olderThan(9490)) return;
    try {
      const info = await call('getWindowInfo', {});
      const buttons = info.menuButtons || {};
      const visible = r => r && r.width > 0 && r.height > 0;
      const rects = visible(buttons.capsule) ? [buttons.capsule] :
        [buttons.back, buttons.me, buttons.share].filter(visible);
      const top = rects.reduce((n, r) => Math.max(n, r.bottom), Math.max((info.safeArea && info.safeArea.top) || 0, info.statusBarHeight || 0));
      if (!Number.isFinite(top) || !top) return;
      document.documentElement.style.setProperty('--content-top', top + 'px');
      preview();
    } catch (error) { /* 保留 CSS 安全区 */ }
  }
  let statusTimer;
  async function deliver(publish) {
    if (busy || !pages.length) return;
    clearTimeout(statusTimer);
    const button = publish ? post : save;
    const label = button.textContent;
    button.textContent = publish ? '打开中' : '保存中';
    button.setAttribute('aria-busy','true');
    const minimum = minimumLoading();
    status.textContent = '';
    let message = '';
    const count = publish ? plan.count : pages.length;
    const images = [];
    let saved = 0;
    busy = back.disabled = post.disabled = save.disabled = true;
    try {
      if (!available('writeTempFile') || !available(publish ? 'postNote' : 'saveImageToPhotosAlbum')) {
        throw new Error(outside);
      }
      if (!publish && olderThan(9420)) throw new Error('保存失败');
      for (let i = 0; i < count; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        const file = await call('writeTempFile', { data: await fileData(exports[i]) });
        if (!file || !file.filePath) throw new Error('临时图片写入失败');
        if (publish) images.push({ url: file.filePath });
        else {
          const res = await call('saveImageToPhotosAlbum', { filePath: file.filePath });
          if (res && res.errMsg && res.errMsg !== 'saveImageToPhotosAlbum:ok') throw res;
          saved++;
        }
      }
      if (publish) {
        await call('postNote', { pageType: 'photo_publish', title: plan.title, mediaInfo: { image_resources: images } });
      } else message = '已保存 ' + saved + ' 张';
    } catch (err) {
      message = err && err.message === outside ? outside : '保存失败';
    } finally {
      await minimum;
      button.removeAttribute('aria-busy');
      button.textContent = label;
      busy = back.disabled = post.disabled = save.disabled = false;
      // XZT-REWARD-001 全部图片保存成功才弹。postNote 只确认打开发布页，无法确认发出。
      if (!publish && saved === count && count > 0 && offerReward(saved)) message = '';
      status.textContent = message;
      if (message) statusTimer = setTimeout(() => { status.textContent = ''; },4000);
    }
  }

  Object.keys(themes).forEach(id => {
    const button = document.createElement('button');
    const swatch = document.createElement('span');
    swatch.className = id;
    for (let i=0; i<5; i++) swatch.appendChild(document.createElement('i'));
    swatch.setAttribute('aria-hidden','true');
    button.appendChild(swatch);
    button.appendChild(document.createTextNode(themes[id].label));
    button.dataset.theme = id;
    button.setAttribute('aria-pressed',theme === themes[id]);
    button.addEventListener('click', () => {
      if (busy) return;
      theme = themes[id];
      for (const choice of Array.from(byId('themes').children)) choice.setAttribute('aria-pressed',choice === button);
    });
    byId('themes').appendChild(button);
  });
  back.addEventListener('click', () => { clear(); window.scrollTo(0,0); });
  generate.addEventListener('click', generateCards);
  save.addEventListener('click', () => deliver(false));
  post.addEventListener('click', () => deliver(true));
  byId('rewardLater').addEventListener('click', dismissReward);
  rewardSheet.addEventListener('click', event => {
    if (event.target === rewardSheet) dismissReward();
  });
  rewardSheet.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismissReward();
  });
  reward.addEventListener('click', rewardAuthor);
  window.addEventListener('resize', () => { preview(); safeArea(); });
  safeArea();
  restoreSignature();
  generate.disabled = false;
  status.textContent = '';
}());

// 禁用双指缩放：iOS WebView 可能忽略 user-scalable=no，这里兜底拦截手势与多指触摸。
if (typeof document.addEventListener === 'function') {
  ['gesturestart','gesturechange','gestureend'].forEach(type =>
    document.addEventListener(type, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}
