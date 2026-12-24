(function () {
  'use strict';
  const REWARD_SHEET_VARIANT = 'paper';
  const rewardSheet = document.getElementById('rewardSheet');
  rewardSheet.dataset.variant = REWARD_SHEET_VARIANT;
  const layout = window.CardLayout;
  const byId = id => document.getElementById(id);
  const crane = byId('crane');
  const controls = window.CardControls;
  const moveCrane = action => controls.moveCrane(crane,action);
  crane.addEventListener('click', () => moveCrane('flutter'));
  moveCrane('flutter');
  const source = byId('source');
  const generate = byId('generate'), save = byId('save'), post = byId('post'), reward = byId('reward');
  const result = byId('result'), status = byId('status');
  const editor = byId('editor'), track = byId('track'), back = byId('back');
  const viewport = byId('viewport');
  const themes = window.CardThemes;
  let theme = themes.yuanfou, size = 'medium', pages = [], plan, busy = false;
  let content, pending, reflowing = false;
  const sheet = document.createElement('canvas');
  sheet.width = 1080;
  sheet.height = 1440;
  const ctx = sheet.getContext && sheet.getContext('2d');
  if (!layout || !ctx || !sheet.toDataURL) return;
  const engine = window.CardEngine;

  let exports = [];
  async function exportPage(index, model) {
    engine.draw(ctx, index, model);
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
  function release(images) {
    for (const page of images) if (page.blob) URL.revokeObjectURL(page.url);
  }

  // XZT-PREVIEW-001 Stage a complete set before swapping the visible and exportable pages.
  async function render(choice) {
    const { parsed, author, loaded } = content;
    const family = loaded ? choice.theme.family : choice.theme.fallback;
    const info = { ...author, family };
    const fitted = engine.fit(ctx, parsed.blocks, choice.theme, info, choice.size, layout);
    if (!fitted.pages.length) throw Error('没有可生成的卡片');
    const model = { ...choice, ...fitted, info, images: [] };
    try {
      for (let i = 0; i < model.pages.length; i++) {
        const page = await exportPage(i, model);
        model.images.push(page);
        if (pending) {
          release(model.images);
          return null;
        }
        const img = new Image();
        img.id = 'page-' + i;
        img.alt = '第 ' + (i+1) + ' 页';
        img.src = page.url;
        page.img = img;
      }
      const first = model.images[0].img;
      if (first.decode) await first.decode();
      return model;
    } catch (error) {
      release(model.images);
      throw error;
    }
  }

  // XZT-POST-CAPTION-001 The post form gets plain text, never the card's Markdown marks.
  const captionLimit = 1000;
  const plain = text => text
    .replace(/^#{3,6} +/gm, '')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .trim();
  function firstPhrase(text) {
    const line = text.split('\n')[0];
    const sentence = (/^.*?[。！？!?](?=.)/u.exec(line) || [line])[0].replace(/。$/, '');
    if (Array.from(sentence).length <= 20) return sentence;
    // Prefer a pause over a cut through the middle of a phrase.
    const head = Array.from(sentence).slice(0,20).join('');
    const pause = Math.max(...Array.from('，、；：,;:', c => head.lastIndexOf(c)));
    return pause >= 6 ? head.slice(0,pause) : sentence;
  }
  function draftPost({ title, blocks }) {
    const parts = blocks.map(block => ({ ...block, text: plain(block.text) })).filter(block => block.text);
    let heading = plain(title);
    // Without a level-one heading, the opening line suggests an editable title.
    if (!heading && parts.length) heading = firstPhrase(parts[0].text);
    // Drop the opening only when the title already carries all of it.
    if (parts.length && parts[0].text.replace(/。$/, '') === heading &&
        Array.from(heading).length <= 20) parts.shift();
    let text = '', last;
    for (const block of parts) {
      const tight = last && (block.continuation || (block.kind === 'item' && last.kind === 'item'));
      text += (last ? (tight ? '\n' : '\n\n') : '') + block.text;
      last = block;
    }
    const total = text.length;
    if (total > captionLimit) {
      let head = '';
      for (const ch of text) {
        if (head.length + ch.length > captionLimit) break;
        head += ch;
      }
      const end = Math.max(...Array.from('。！？!?\n', c => head.lastIndexOf(c)));
      text = (end >= captionLimit / 2 ? head.slice(0,end+1) : head).trim();
    }
    return { heading, text, total };
  }

  function show(model) {
    const previous = exports;
    const previousPage = result.hidden ? 0 : Math.max(0,index);
    theme = model.theme;
    size = model.size;
    pages = model.pages;
    exports = model.images;
    const draft = draftPost(content.parsed);
    plan = { ...layout.publication(draft.heading, pages.length), caption: draft };
    track.textContent = dots.textContent = '';
    for (const page of exports) {
      track.appendChild(page.img);
      dots.appendChild(document.createElement('span'));
    }
    editor.hidden = true;
    result.hidden = false;
    pager.reset();
    viewport.scrollLeft = Math.min(previousPage,pages.length-1) * (viewport.clientWidth || 0);
    index = -1;
    preview();
    release(previous);
    byId('limitHint').textContent = !plan.canPublish ?
      '共 ' + pages.length + ' 张，发笔记最多 18 张。请调小字号、精简文字或保存全部。' :
      captionToggle.checked && draft.total > captionLimit ?
      '正文超过 ' + captionLimit + ' 字，只带前 ' + draft.text.length + ' 字' : '';
    for (const button of byId('themes').children) {
      button.setAttribute('aria-pressed', themes[button.dataset.theme] === theme);
    }
    markChoice(model);
  }

  const sizeKeys = controls.sizes;
  function markChoice(choice) {
    for (const button of byId('previewThemes').children) {
      button.setAttribute('aria-pressed', themes[button.dataset.style] === choice.theme);
    }
    for (const key of sizeKeys) byId('size-' + key).setAttribute('aria-pressed', key === choice.size);
  }

  function lockActions(locked) {
    byId('readerToggle').disabled = busy;
    back.disabled = save.disabled = locked;
    post.disabled = locked || !plan || !plan.canPublish;
    for (const button of byId('previewThemes').children) button.disabled = busy;
    for (const key of sizeKeys) byId('size-' + key).disabled = busy;
  }

  // One canvas, one running job, one replaceable request.
  let desired;
  async function adjust(change) {
    if (busy || result.hidden) return;
    desired = { ...(desired || { theme, size }), ...change };
    pending = desired;
    markChoice(desired);
    if (reflowing) return;
    reflowing = true;
    lockActions(true);
    clearTimeout(statusTimer);
    status.textContent = '';
    byId('reflowHint').textContent = '排版中…';
    try {
      while (pending) {
        const next = pending;
        pending = null;
        if (next.theme === theme && next.size === size) continue;
        try {
          const model = await render(next);
          if (!model) continue;
          if (pending) release(model.images);
          else show(model);
        } catch (error) {
          if (pending) continue;
          console.error(error);
          markChoice({ theme, size });
          status.textContent = '排版失败，已保留原图，请重试';
          statusTimer = setTimeout(() => { status.textContent = ''; }, 3000);
        }
      }
    } finally {
      desired = null;
      reflowing = false;
      byId('reflowHint').textContent = '';
      lockActions(false);
    }
  }

  const dots = byId('dots');
  let index = -1;
  function preview() {
    if (result.hidden || !pages.length) return;
    const current = Math.max(0, Math.min(pages.length - 1,
      Math.round(viewport.scrollLeft / (viewport.clientWidth || 1))));
    if (index === current) return;
    index = current;
    for (const img of track.children) img.setAttribute('aria-hidden', img !== track.children[index]);
    controls.highlight(dots,index);
    byId('pageLabel').textContent = (index+1)+' / '+pages.length;
    byId('count').textContent = '第 '+(index+1)+' 页，共 '+pages.length+' 页';
  }
  const pager = window.CardPager.attach(viewport, {
    count: () => pages.length, index: () => index, preview, hidden: () => result.hidden
  });

  function clear() {
    setPanel(false);
    clearTimeout(statusTimer);
    viewport.scrollLeft = 0;
    result.hidden = true;
    pages = [];
    pager.reset();
    index = -1;
    sheet.width = 1080;
    track.textContent = dots.textContent = byId('count').textContent = '';
    release(exports);
    content = plan = null;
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
  const nickname = byId('nickname'), bio = byId('bio'), photo = byId('photo'), portrait = byId('portrait');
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
  // XZT-SIGNATURE-002 Stored only when filled, so earlier caches keep their exact shape.
  const bioLimit = 24;
  function currentBio() {
    return Array.from((bio.value || '').trim()).slice(0,bioLimit).join('').trim();
  }
  function serializeSignature() {
    const text = currentBio();
    return JSON.stringify({
      enabled: Boolean(authorToggle.checked),
      name: currentName(),
      avatar: avatar ? avatar.src : '',
      ...(text && { bio: text })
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
      const line = typeof value.bio === 'string' && !/[\r\n]/.test(value.bio) &&
        Array.from(value.bio).length <= bioLimit ? value.bio.trim() : '';
      if (!enabled && !name && !url && !line) return;
      if (url && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(url)) return;
      const img = url ? await imageFrom(url) : null;
      if (edited || (url && !img)) return;
      saved = JSON.stringify({ enabled, name, avatar: url, ...(line && { bio: line }) });
      nickname.value = name;
      bio.value = line;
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
  // XZT-POST-CAPTION-001 Off until the user opts in. The choice is remembered on this device.
  const captionToggle = byId('captionToggle');
  let captionTouched = false;
  captionToggle.addEventListener('change', () => {
    captionTouched = true;
    if (olderThan(9460) || !available('setStorage')) return;
    const data = captionToggle.checked ? 'on' : 'off';
    writes = writes.then(() => call('setStorage', { key: 'caption', data })).catch(() => {});
  });
  async function restoreCaption() {
    if (olderThan(9460) || !available('getStorage')) return;
    try {
      const { data } = await call('getStorage', { key: 'caption' });
      if (captionTouched || data !== 'on') return;
      captionToggle.checked = true;
    } catch (error) { /* 无可用缓存 */ }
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
  function limitBio() {
    bio.value = Array.from(bio.value).slice(0,bioLimit).join('');
  }
  bio.addEventListener('input', event => {
    edited = true;
    if (!event.isComposing) limitBio();
  });
  bio.addEventListener('compositionend', limitBio);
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
  // XZT-MOTION-001 Keep transforms off the horizontal scroller: it owns edge resistance.
  const motionOK = () => typeof result.animate === 'function' &&
    !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const ease = 'cubic-bezier(.22,.72,.22,1)';
  let homeY = 0, homePosition;
  function transitionPages(enter) {
    const duration = enter ? 280 : 240;
    const animations = [];
    const slide = (node, frames, delay = 0) => {
      animations.push(node.animate(frames, {
        duration:duration-delay, delay, fill:'both', easing:ease
      }));
    };
    editor.hidden = false;
    editor.inert = result.inert = true;
    window.scrollTo(0,homeY);
    restoreText(homePosition);
    document.body.classList.add('turning');
    if (enter && plan.canPublish) result.classList.add('ready-to-post');
    const home = { transform:'translateX(0)', opacity:1 };
    const behind = { transform:'translateX(-9%)', opacity:0.08 };
    const right = { transform:'translateX(100%)', opacity:1 };
    slide(editor,enter ? [home,behind] : [behind,home]);
    slide(result,enter ? [right,home] : [home,right]);
    if (enter) {
      slide(track,[{transform:'scale(.96)'},{transform:'scale(1)'}]);
      slide(result.querySelector('footer'),[{transform:'translateY(14px)',opacity:0},home],55);
    }
    return Promise.all(animations.map(a => a.finished)).catch(()=>{}).then(() => {
      editor.hidden = enter;
      result.hidden = !enter;
      animations.forEach(a=>a.cancel());
      editor.inert = result.inert = false;
      document.body.classList.remove('turning');
      result.classList.remove('ready-to-post');
    });
  }

  function goBack() {
    if (busy || reflowing || result.hidden || !rewardSheet.inert) return;
    function finishBack() {
      clear();
      busy = generate.disabled = false;
      window.scrollTo(0,homeY);
      restoreText(homePosition);
    }
    if (!motionOK()) return finishBack();
    busy = generate.disabled = true;
    return transitionPages(false).then(finishBack);
  }

  function minimumLoading(ms = 400) {
    // Start the minimum display time after the loading state has painted.
    return new Promise(resolve => requestAnimationFrame(() =>
      requestAnimationFrame(() => setTimeout(resolve, ms))));
  }
  async function generateCards() {
    if (busy || expanded) return;
    const parsed = layout.parse(source.value);
    if (!parsed.blocks.length) return source.focus();
    moveCrane('fold');
    homeY = window.scrollY || 0;
    homePosition = textPosition();
    clear();
    busy = generate.disabled = source.readOnly = true;
    generate.textContent = '生成中';
    generate.setAttribute('aria-busy','true');
    const animated = motionOK();
    const minimum = minimumLoading(animated ? 120 : 400);
    try {
      edited = true;
      authorToggle.disabled = captionToggle.disabled = nickname.disabled = bio.disabled = photo.disabled = true;
      const enabled = Boolean(authorToggle.checked);
      const name = currentName();
      // XZT-SIGNATURE-001 开关关闭不画作者且保留数据；有变化写 storage，不阻塞生成。
      const author = enabled ? { name, avatar, bio: currentBio() } : { name: '', avatar: null };
      persistSignature(serializeSignature());
      const loaded = await bounded(loadSerif(),3000);
      content = { parsed, author, loaded };
      size = 'medium';
      const model = await render({ theme, size });
      await minimum;
      show(model);
      if (animated) await transitionPages(true);
      window.scrollTo(0,0);
    } catch (error) {
      clear();
      status.textContent = '生成失败，请重试';
      console.error(error);
    } finally {
      await minimum;
      authorToggle.disabled = captionToggle.disabled = nickname.disabled = bio.disabled = photo.disabled = false;
      generate.removeAttribute('aria-busy');
      generate.textContent = '生成卡片';
      busy = generate.disabled = source.readOnly = false;
      if (!result.hidden) lockActions(false);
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
  // XZT-CAPSULE-001 Share the host capsule's row. Older hosts keep content below their buttons.
  const root = document.documentElement;
  function alignTop(info) {
    if (!info) return;
    const buttons = info.menuButtons || {};
    const visible = r => r && r.width > 0 && r.height > 0;
    const capsule = visible(buttons.capsule) && buttons.capsule;
    const safe = Math.max((info.safeArea && info.safeArea.top) || 0, info.statusBarHeight || 0);
    const top = capsule ? Math.max(0, (capsule.top + capsule.bottom) / 2 - 22) :
      [buttons.back, buttons.me, buttons.share].filter(visible).reduce((n, r) => Math.max(n, r.bottom), safe);
    if (!Number.isFinite(top) || !(top || capsule)) return;
    const width = info.windowWidth || window.innerWidth;
    root.classList.toggle('capsule', Boolean(capsule));
    root.style.setProperty('--content-top', top + 'px');
    root.style.setProperty('--bar-right', (capsule ? Math.max(0, width - capsule.left) + 8 : 0) + 'px');
    root.style.setProperty('--capsule-edge', (capsule ? Math.max(12, width - capsule.right) : 12) + 'px');
    preview();
  }
  async function safeArea() {
    if (!available('getWindowInfo') || olderThan(9490)) return;
    try { alignTop(await call('getWindowInfo', {})); }
    catch (error) { /* 保留 CSS 安全区 */ }
  }
  // XZT-KEYBOARD-001 A keyboard shrinks some WebViews. Only a real window change may relayout the page.
  let pageWidth = 0, pageHeight = 0, resettle;
  function fitViewport(first) {
    if (!root || !root.style) return;
    clearTimeout(resettle);
    const typing = document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
    const apply = () => {
      pageWidth = window.innerWidth;
      pageHeight = window.innerHeight;
      root.style.setProperty('--app-height', pageHeight + 'px');
      root.classList.toggle('short', pageHeight <= 720);
      safeArea();
    };
    if (first === true) {
      const env = window.xhs && window.xhs.launchOptions && window.xhs.launchOptions.miniToolEnv;
      try { alignTop(env && env.windowInfo); } catch (error) { /* 等接口返回 */ }
      return apply();
    }
    if (window.innerWidth !== pageWidth || window.innerHeight > pageHeight) return apply();
    if (window.innerHeight < pageHeight && !typing) resettle = setTimeout(() => {
      if (window.innerHeight !== pageHeight) apply();
    }, 500);
  }
  let statusTimer;
  async function deliver(publish) {
    // XZT-POST-018 Never hand the bridge a partial set.
    if (!panel.hidden || busy || reflowing || !pages.length || (publish && !plan.canPublish)) return;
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
    busy = true;
    lockActions(true);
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
        const note = { pageType: 'photo_publish', title: plan.title, mediaInfo: { image_resources: images } };
        if (captionToggle.checked && plan.caption.text) note.content = plan.caption.text;
        await call('postNote', note);
      } else message = '已保存 ' + saved + ' 张';
    } catch (err) {
      message = err && err.message === outside ? outside : '保存失败';
    } finally {
      await minimum;
      button.removeAttribute('aria-busy');
      button.textContent = label;
      busy = false;
      lockActions(false);
      // XZT-REWARD-001 全部图片保存成功才弹。postNote 只确认打开发布页，无法确认发出。
      if (!publish && saved === count && count > 0 && offerReward(saved)) message = '';
      status.textContent = message;
      if (message) statusTimer = setTimeout(() => { status.textContent = ''; },4000);
    }
  }

  // XZT-EDIT-001 Resize the existing textarea so selections and undo survive.
  const composer = byId('composer'), expand = byId('expandText'), finish = byId('finishText');
  let expanded = false, editorScroll = 0, lastScroll = null;
  function countText() {
    const length = Array.from(source.value.replace(/\s/g, '')).length;
    byId('wordCount').textContent = length + ' 字';
  }
  function textPosition() {
    const max = source.scrollHeight - source.clientHeight;
    // A taller viewport may have clamped the old position to its own bottom.
    // Preserve the requested offset until the user actually moves or edits.
    if (expanded && lastScroll && (max <= 1 ||
        (!lastScroll.bottom && lastScroll.top > max && source.scrollTop >= max-1))) {
      return lastScroll;
    }
    return { top: source.scrollTop, bottom: max > 1 && max - source.scrollTop <= 2 };
  }
  function restoreText(position) {
    lastScroll = position;
    source.scrollTop = position.bottom ? source.scrollHeight : position.top;
  }
  function fitEditor() {
    if (!expanded) return;
    const position = textPosition();
    const view = window.visualViewport;
    // Match the original line width across both states to avoid rewrapping.
    source.style.maxWidth = (editor.clientWidth - 2) + 'px';
    composer.style.setProperty('--edit-top', (view ? view.offsetTop : 0) + 'px');
    composer.style.setProperty('--edit-height', (view ? view.height : window.innerHeight) + 'px');
    restoreText(position);
  }
  // Thumb length and position reflect just the scrollable text, excluding the tools.
  const thumb = byId('scrollThumb');
  let fadeThumb;
  function updateThumb(scrolling) {
    const height = source.clientHeight, range = source.scrollHeight-height;
    if (!height || range <= 1) {
      thumb.style.opacity = '0';
      return;
    }
    const rail = height-18;
    const length = Math.max(22,rail*height/source.scrollHeight);
    const progress = Math.max(0,Math.min(1,source.scrollTop/range));
    thumb.style.height = length+'px';
    thumb.style.top = (source.offsetTop+9)+'px';
    thumb.style.transform = 'translateY('+Math.round(progress*(rail-length))+'px)';
    if (scrolling) {
      clearTimeout(fadeThumb);
      thumb.style.opacity = '1';
      fadeThumb = setTimeout(()=>{ thumb.style.opacity = '0'; },800);
    }
  }
  source.addEventListener('scroll', () => {
    // Leaving the clamped edge invalidates the pre-expansion anchor.
    if (expanded && source.scrollTop < source.scrollHeight-source.clientHeight-2) lastScroll = null;
    updateThumb(true);
  }, {passive:true});
  source.addEventListener('input', () => updateThumb(false));
  if (window.ResizeObserver) new ResizeObserver(()=>updateThumb(false)).observe(source);

  // XZT-EDIT-002 The sheet grows out of the box while its text stays opaque and unscaled.
  // Closing keeps the full-screen layout until the sheet has shrunk back into place.
  const space = byId('composerSpace'), tools = finish.parentNode;
  let settle = null;
  const frame = () => ({
    box: composer.getBoundingClientRect(),
    text: source.getBoundingClientRect().top - source.scrollTop
  });
  function morphEditor(before, after, on, done) {
    const full = (on ? after : before).box, small = (on ? before : after).box;
    const edge = n => Math.max(0,n) + 'px';
    const clip = 'inset(' + [small.top-full.top, full.right-small.right, full.bottom-small.bottom, small.left-full.left]
      .map(edge).join(' ') + ' round 12px)';
    const shift = 'translateY(' + (on ? before.text-after.text : after.text-before.text) + 'px)';
    const options = { duration:280, easing:ease, fill:'both' };
    const run = (node, from, to) => node.animate(on ? [from,to] : [to,from], options);
    document.body.classList.add('morphing');
    const animations = [
      run(composer, { clipPath:clip }, { clipPath:'inset(0px 0px 0px 0px round 0px)' }),
      run(source, { transform:shift }, { transform:'translateY(0px)' }),
      run(tools, { opacity:0 }, { opacity:1 })
    ];
    const finishMorph = settle = () => {
      settle = null;
      animations.forEach(animation => animation.cancel());
      document.body.classList.remove('morphing');
      if (done) done();
    };
    Promise.all(animations.map(animation => animation.finished))
      .then(() => { if (settle === finishMorph) finishMorph(); }, () => {});
  }

  function layoutEditor(on) {
    if (on) space.style.height = composer.offsetHeight + 'px';
    space.hidden = !on;
    document.body.classList.toggle('editing', on);
    if (!on) source.style.maxWidth = '';
  }
  function setExpanded(on) {
    if (busy || expanded === on) return;
    if (settle) settle();
    const { selectionStart, selectionEnd, selectionDirection } = source;
    const position = textPosition(), scroll = source.scrollTop;
    const before = motionOK() ? frame() : null;
    expand.setAttribute('aria-expanded', String(on));
    if (on) {
      editorScroll = window.scrollY;
      lastScroll = position;
      layoutEditor(true);
      expanded = true;
      expand.hidden = true;
      finish.hidden = false;
      for (const child of editor.children) if (child !== composer) child.inert = true;
      fitEditor();
      source.focus({ preventScroll: true });
      source.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
      restoreText(position);
      countText();
      if (before) morphEditor(before,frame(),true);
      return;
    }
    // The selection survives blur. Setting it again could reopen the iOS keyboard.
    source.blur();
    expanded = false;
    finish.hidden = true;
    const close = () => {
      layoutEditor(false);
      expand.hidden = false;
      for (const child of editor.children) child.inert = false;
      expand.focus({ preventScroll: true });
      window.scrollTo(0,editorScroll);
      restoreText(position);
      countText();
      if (before) tools.animate([{opacity:0},{opacity:1}],{duration:140,easing:'ease-out'});
    };
    if (!before) return close();
    // Measure the resting place in the same task, before anything is painted.
    const width = source.style.maxWidth;
    layoutEditor(false);
    window.scrollTo(0,editorScroll);
    restoreText(position);
    const after = frame();
    layoutEditor(true);
    source.style.maxWidth = width;
    source.scrollTop = scroll;
    morphEditor(before,after,false,close);
  }
  source.addEventListener('input', event => {
    if (event && event.inputType === 'insertFromPaste') moveCrane('nod');
    if (expanded && source.scrollHeight > source.clientHeight) lastScroll = null;
    countText();
  });
  countText();
  expand.addEventListener('click', () => setExpanded(true));
  finish.addEventListener('click', () => setExpanded(false));
  window.addEventListener('resize', fitEditor);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitEditor);
    window.visualViewport.addEventListener('scroll', fitEditor);
  }

  // XZT-READER-001 The sheet replaces the action row. Dismissing keeps all changes.
  const panel = byId('readerPanel'), readerToggle = byId('readerToggle');
  function setPanel(open) {
    panel.hidden = !open;
    byId('outputActions').hidden = open;
    readerToggle.setAttribute('aria-expanded', String(open));
  }
  readerToggle.addEventListener('click', () => {
    if (busy || result.hidden) return;
    setPanel(true);
    if (document.activeElement === readerToggle) byId('panelGrip').focus({preventScroll:true});
  });
  function dismissPanel() {
    if (panel.hidden) return;
    setPanel(false);
    if (readerToggle.focus) readerToggle.focus({preventScroll:true});
  }
  byId('panelGrip').addEventListener('click', dismissPanel);
  viewport.addEventListener('click', dismissPanel);
  let origin;
  panel.addEventListener('touchstart', e => {
    origin = e.touches.length === 1 ? e.touches[0] : null;
  }, {passive:true});
  panel.addEventListener('touchcancel', () => { origin = null; });
  panel.addEventListener('touchend', e => {
    if (!origin) return;
    const point = e.changedTouches[0];
    const dy = point.clientY - origin.clientY, dx = point.clientX - origin.clientX;
    origin = null;
    if (dy >= 36 && dy > Math.abs(dx)) {
      if (e.cancelable) e.preventDefault();
      dismissPanel();
    }
  }, {passive:false});
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (expanded) setExpanded(false);
    else dismissPanel();
  });
  const themeButton = id => controls.swatch(document,id,themes[id].label,theme === themes[id]);
  Object.keys(themes).forEach(id => {
    const button = themeButton(id);
    button.dataset.theme = id;
    button.addEventListener('click', () => {
      if (busy) return;
      theme = themes[id];
      for (const choice of Array.from(byId('themes').children)) choice.setAttribute('aria-pressed',choice === button);
    });
    byId('themes').appendChild(button);
    const option = themeButton(id);
    option.dataset.style = id;
    option.addEventListener('click', () => adjust({ theme: themes[id] }));
    byId('previewThemes').appendChild(option);
  });
  for (const key of sizeKeys) {
    byId('size-' + key).addEventListener('click', () => adjust({ size: key }));
  }
  back.addEventListener('click', goBack);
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
  window.addEventListener('resize', () => { preview(); fitViewport(); });
  fitViewport(true);
  restoreSignature();
  restoreCaption();
  generate.disabled = false;
  status.textContent = '';
}());

// 禁用双指缩放：iOS WebView 可能忽略 user-scalable=no，这里兜底拦截手势与多指触摸。
if (typeof document.addEventListener === 'function') {
  ['gesturestart','gesturechange','gestureend'].forEach(type =>
    document.addEventListener(type, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}
