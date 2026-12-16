"""小纸条渲染与智能分页引擎。

协议锚 YUANFOU-NOTE-SLICE-001：
- 判断对象：长文 Markdown 渲染为多张 3:4 便签切片时的分页断行边界与输出尺寸校验。
- 必须行为：基于 Chrome 真实排版盒模型测高分页，保证单页首末行完整落在版心安全区内
  （超长单段按视觉行拆块），逐张校验像素尺寸精确等于目标规格，异常直接非零退出。
- 禁止行为：按固定像素高度硬切导致文字拦腰截断或边框残缺；产出空白页或静默吞错；
  把临时 HTML 写入 Workspace 目录。
"""

from __future__ import annotations

import html
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .markdown_parser import Document, blocks_to_payload, parse_markdown
from .theme import DENSITY_PROFILES, build_css, compute_canvas_geometry

CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# Optional machine-local overrides. Never ship the personal profile.
PRIVATE = Path(__file__).resolve().parents[1] / ".private"
PROFILE = PRIVATE / "config.json"
SETTINGS = json.loads(PROFILE.read_text(encoding="utf-8")) if PROFILE.is_file() else {}
DEFAULT_OUT_DIR = os.path.expanduser(SETTINGS.get("out_dir", "out"))
DEFAULT_AUTHOR = SETTINGS.get("author", "小纸条")
AVATAR_PRESETS = {k: PRIVATE / v for k, v in SETTINGS.get("presets", {}).items()}
DEFAULT_AVATAR = AVATAR_PRESETS.get(SETTINGS.get("avatar"))


def resolve_avatar_spec(spec: str | Path | None) -> Path | None:
    """解析头像参数：支持本地预设名、none 或本地文件路径。"""
    if spec is None:
        return None
    text = str(spec).strip()
    if not text or text.lower() == "none":
        return None
    key = text.lower()
    if key in AVATAR_PRESETS:
        return AVATAR_PRESETS[key]
    return Path(os.path.expanduser(text))

SIZE_PRESETS: dict[str, tuple[int, int]] = {
    "1080x1440": (1080, 1440),
    "750x1000": (750, 1000),
    "1125x1500": (1125, 1500),
}


class RenderError(RuntimeError):
    """渲染或协议校验失败时抛出，由 CLI 转非零退出。"""


@dataclass
class RenderOptions:
    mode: str = "slice"  # slice | long
    density: str = "compact"  # compact（小红书 3:4 舒适密度）| original（大字）
    size: str = "1080x1440"
    out_dir: Path = Path(DEFAULT_OUT_DIR)
    prefix: str = "yuanfou_note"
    author: str | None = None
    subtitle: str = ""
    title: str = ""
    footer: str = ""
    avatar: str | Path | None = None
    keep_tmp: bool = False
    chrome_path: str = CHROME_PATH
    # 仅供反向拦截测试注入：强制关闭自动防溢出保护以验证检查器拦得住
    _debug_force_overflow: bool = False


def parse_size(size_str: str) -> tuple[int, int]:
    if size_str in SIZE_PRESETS:
        return SIZE_PRESETS[size_str]
    m = re.fullmatch(r"(\d+)x(\d+)", size_str.strip().lower())
    if not m:
        raise RenderError(f"不支持的尺寸格式：{size_str}（示例：750x1000 或 1125x1500）")
    w, h = int(m.group(1)), int(m.group(2))
    if w < 300 or h < 300:
        raise RenderError(f"尺寸过小：{w}x{h}（宽和高均须 >= 300）")
    return w, h


def _ensure_chrome(chrome_path: str) -> None:
    if not os.path.isfile(chrome_path):
        raise RenderError(f"找不到 Google Chrome：{chrome_path}")


def _run_chrome(
    chrome_path: str,
    args: list[str],
    user_data_dir: Path | None = None,
    timeout: int = 60,
) -> subprocess.CompletedProcess[str]:
    _ensure_chrome(chrome_path)
    extra = [f"--user-data-dir={user_data_dir}"] if user_data_dir is not None else []
    cmd = [
        chrome_path,
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--no-first-run",
        "--no-default-browser-check",
        *extra,
        *args,
    ]
    cp = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if cp.returncode != 0:
        raise RenderError(f"Chrome 执行失败（code={cp.returncode}）：{cp.stderr.strip()[-400:]}")
    return cp


def _read_image_dims(path: Path) -> tuple[int, int]:
    cp = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(path)], capture_output=True, text=True)
    if cp.returncode != 0:
        raise RenderError(f"sips 读取尺寸失败：{path} ({cp.stderr.strip()})")
    nums = [int(n) for n in re.findall(r"pixel(?:Width|Height):\s*(\d+)", cp.stdout)]
    if len(nums) != 2:
        raise RenderError(f"无法解析图片像素尺寸：{path}\n{cp.stdout}")
    return nums[0], nums[1]


def _prepare_assets_and_blocks(
    doc: Document,
    opts: RenderOptions,
    work_dir: Path,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """解析最终元信息、将本地头像与正文图片复制到临时目录并返回序列化块。"""
    meta = dict(doc.meta)
    author = opts.author if opts.author is not None else meta.get("author", DEFAULT_AUTHOR)
    subtitle = opts.subtitle or meta.get("subtitle", "")
    footer = opts.footer or meta.get("footer", "")
    title = opts.title or meta.get("title", "")

    blocks = list(doc.blocks)
    # 若未显式指定 title，且首个块是 H1，自动提升为首张卡片的大标题，避免正文重复
    if not title and blocks and blocks[0].kind == "h1":
        title = blocks[0].text
        blocks = blocks[1:]

    if not blocks:
        raise RenderError("Markdown 正文为空，无法生成便签卡片")

    avatar_rel = ""
    avatar_is_light = False
    spec = opts.avatar if opts.avatar is not None else meta.get("avatar", DEFAULT_AVATAR)
    avatar_src = resolve_avatar_spec(spec)
    if avatar_src is not None:
        if not Path(avatar_src).is_file():
            raise RenderError(f"头像文件不存在：{avatar_src}")
        ext = Path(avatar_src).suffix or ".png"
        dst_avatar = work_dir / f"avatar{ext}"
        shutil.copyfile(avatar_src, dst_avatar)
        avatar_rel = dst_avatar.name
        light = AVATAR_PRESETS.get(SETTINGS.get("light_avatar"))
        avatar_is_light = light is not None and avatar_src.resolve() == light.resolve()

    payload = blocks_to_payload(blocks)
    img_idx = 0
    for item in payload:
        if item["kind"] == "image":
            src = item["src"]
            if src.startswith(("http://", "https://", "data:")):
                raise RenderError("正文图片请使用本地文件")
            local = Path(src[7:] if src.startswith("file://") else src)
            if not local.is_file():
                raise RenderError(f"正文引用图片不存在：{local}")
            img_idx += 1
            dst = work_dir / f"img_{img_idx}{local.suffix or '.png'}"
            shutil.copyfile(local, dst)
            item["src"] = dst.name

    config = {
        "author": author,
        "subtitle": subtitle,
        "title": title,
        "footer": footer,
        "avatar": avatar_rel,
        "avatar_light": avatar_is_light,
        "density": opts.density,
        "force_overflow": opts._debug_force_overflow,
    }
    return config, payload


def _build_header_html(config: dict[str, Any]) -> str:
    parts: list[str] = ['<div class="card-header"><div class="author-block">']
    if config["avatar"]:
        cls = "author-avatar light-bg" if config.get("avatar_light") else "author-avatar"
        parts.append(f'<img class="{cls}" src="{html.escape(config["avatar"])}" alt="avatar">')
    parts.append('<div class="author-meta">')
    if config["author"]:
        parts.append(f'<div class="author-name">{html.escape(config["author"])}</div>')
    if config["subtitle"]:
        parts.append(f'<div class="author-subtitle">{html.escape(config["subtitle"])}</div>')
    parts.append("</div></div>")
    if config["title"]:
        parts.append(f'<h1 class="doc-title">{html.escape(config["title"])}</h1>')
    parts.append("</div>")
    return "".join(parts)


def _build_cont_header_html(config: dict[str, Any]) -> str:
    # 1:1 遵循原版简洁纸感：续页不塞多余横条页眉，双框内直接顶格承接正文
    return ""


def _build_footer_html(config: dict[str, Any]) -> str:
    if not config["footer"]:
        return ""
    safe = "<br>".join(html.escape(line) for line in config["footer"].split("\n"))
    return f'<div class="card-footer-note">{safe}</div>'


def _render_block_html(blk: dict[str, Any]) -> str:
    kind = blk["kind"]
    if kind == "hr":
        return '<hr class="blk blk-hr">'
    if kind == "image":
        cap = f'<div class="caption">{html.escape(blk.get("alt", ""))}</div>' if blk.get("alt") else ""
        return f'<div class="blk blk-image"><img src="{html.escape(blk["src"])}" alt="">{cap}</div>'
    if kind == "code":
        return f'<pre class="blk blk-code">{blk["html"]}</pre>'
    return f'<div class="blk blk-{kind}">{blk["html"]}</div>'


# 协议锚 YUANFOU-NOTE-SLICE-001：浏览器内真实盒模型分页与溢出自检脚本
PAGINATE_JS = r"""
(function () {
  const SAFE_MARGIN = Math.max(4, Math.round(window.__NOTE_DATA__.cssH * 0.007));
  const MIN_SPLIT_REMAIN = Math.round(window.__NOTE_DATA__.cssH * 0.20);

  function makeBlockEl(blk) {
    if (blk.kind === "hr") {
      const hr = document.createElement("hr");
      hr.className = "blk blk-hr";
      return hr;
    }
    if (blk.kind === "image") {
      const wrap = document.createElement("div");
      wrap.className = "blk blk-image";
      const img = document.createElement("img");
      img.src = blk.src;
      wrap.appendChild(img);
      if (blk.alt) {
        const cap = document.createElement("div");
        cap.className = "caption";
        cap.textContent = blk.alt;
        wrap.appendChild(cap);
      }
      return wrap;
    }
    if (blk.kind === "code") {
      const pre = document.createElement("pre");
      pre.className = "blk blk-code";
      pre.innerHTML = blk.html;
      return pre;
    }
    const div = document.createElement("div");
    div.className = "blk blk-" + blk.kind;
    div.innerHTML = blk.html;
    return div;
  }

  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function splitTextBlockToFit(blk, stage, currentBlocks, maxBodyH) {
    // 针对纯文本/超长段落，在 Chrome 真实盒模型下二分寻找最大可容纳前缀，保证绝不劈断半行
    const raw = blk.raw_text || "";
    if (!raw || raw.length < 4) return null;

    const testFit = (prefixText) => {
      stage.innerHTML = "";
      for (const prev of currentBlocks) stage.appendChild(makeBlockEl(prev));
      const candidate = {
        kind: blk.kind,
        raw_text: prefixText,
        html: prefixText.split("\n").map(escapeHtml).join("<br>"),
      };
      stage.appendChild(makeBlockEl(candidate));
      return Math.ceil(stage.getBoundingClientRect().height) <= maxBodyH;
    };

    let lo = 1;
    let hi = raw.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (testFit(raw.slice(0, mid))) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best < 2) return null;

    // 尽量避开英文单词或数字正中间切断
    let cut = best;
    if (cut < raw.length && /[A-Za-z0-9]/.test(raw[cut - 1]) && /[A-Za-z0-9]/.test(raw[cut])) {
      let back = cut;
      while (back > Math.max(1, cut - 14) && /[A-Za-z0-9]/.test(raw[back - 1])) back--;
      if (back > 1) cut = back;
    }
    // 中文自然断句优化：尽量回退到近期句末标点或逗号，避免把双字词或半句话硬劈跨页
    const minKeep = Math.max(24, Math.floor(cut * 0.55));
    const lookback = Math.min(48, cut - minKeep);
    if (lookback > 0 && !/[。！？；.!?\n]/.test(raw[cut - 1])) {
      const windowStr = raw.slice(cut - lookback, cut);
      let punctOffset = -1;
      for (const pat of [/[。！？；]/g, /[，、；：,]/g]) {
        let m;
        let lastEnd = -1;
        while ((m = pat.exec(windowStr)) !== null) lastEnd = m.index + 1;
        if (lastEnd > 0) {
          punctOffset = lastEnd;
          break;
        }
      }
      if (punctOffset > 0) {
        cut = cut - lookback + punctOffset;
      }
    }
    const headText = raw.slice(0, cut).replace(/\s+$/, "");
    const tailText = raw.slice(cut).replace(/^\s+/, "");
    if (!headText || !tailText) return null;
    return [
      { kind: blk.kind, raw_text: headText, html: headText.split("\n").map(escapeHtml).join("<br>") },
      { kind: blk.kind, raw_text: tailText, html: tailText.split("\n").map(escapeHtml).join("<br>") },
    ];
  }

  function measureOuterH(el) {
    if (!el) return 0;
    const cs = getComputedStyle(el);
    return el.getBoundingClientRect().height + parseFloat(cs.marginTop || "0") + parseFloat(cs.marginBottom || "0");
  }

  function runPagination() {
    const data = window.__NOTE_DATA__;
    const probeCard = document.getElementById("probe-card");
    const probeInner = probeCard.querySelector(".frame-inner");
    const csInner = getComputedStyle(probeInner);
    const innerContentH = probeInner.clientHeight
      - parseFloat(csInner.paddingTop)
      - parseFloat(csInner.paddingBottom);

    const firstHeaderH = measureOuterH(document.getElementById("probe-first-header")?.firstElementChild);
    const contHeaderH = measureOuterH(document.getElementById("probe-cont-header")?.firstElementChild);
    const footerH = measureOuterH(document.getElementById("probe-footer")?.firstElementChild);
    const stage = document.getElementById("measure-stage");
    const innerContentW = probeInner.clientWidth
      - parseFloat(csInner.paddingLeft)
      - parseFloat(csInner.paddingRight);
    stage.style.width = innerContentW + "px";

    const maxHFirst = Math.floor(innerContentH - firstHeaderH - SAFE_MARGIN);
    const maxHCont = Math.floor(innerContentH - contHeaderH - SAFE_MARGIN);

    const measureBlocksH = (blks) => {
      stage.innerHTML = "";
      for (const b of blks) stage.appendChild(makeBlockEl(b));
      return Math.ceil(stage.getBoundingClientRect().height);
    };

    const pages = [];
    if (data.config.force_overflow) {
      // 反向验证模式：故意全部塞进第一页，触发后续溢出拦截器
      pages.push(data.blocks.slice());
    } else {
      const queue = data.blocks.slice();
      let cur = [];
      let pageIdx = 0;

      const flushPage = () => {
        // 防孤儿标题/页尾分隔线：若页末是 h1/h2/h3/hr 且前有内容，顺延到下一页与正文同行
        while (cur.length > 1 && ["h1", "h2", "h3", "hr"].includes(cur[cur.length - 1].kind)) {
          queue.unshift(cur.pop());
        }
        pages.push(cur);
        cur = [];
        pageIdx++;
        // 新页顶部不放孤立的分隔线
        while (queue.length > 0 && queue[0].kind === "hr") {
          queue.shift();
        }
      };

      while (queue.length > 0) {
        const maxH = pageIdx === 0 ? maxHFirst : maxHCont;
        const blk = queue.shift();
        if (cur.length === 0 && blk.kind === "hr") continue;
        const tryList = cur.concat([blk]);
        const hTry = measureBlocksH(tryList);

        if (hTry <= maxH) {
          cur.push(blk);
          continue;
        }

        // 放不下：判断该整体换页还是按视觉行拆块
        const curH = cur.length > 0 ? measureBlocksH(cur) : 0;
        const remainH = maxH - curH;
        const singleH = measureBlocksH([blk]);
        const splittable = ["p", "quote", "code", "ul_item", "ol_item"].includes(blk.kind) && Boolean(blk.raw_text);

        if (cur.length > 0 && singleH <= maxHCont && (!splittable || remainH < MIN_SPLIT_REMAIN)) {
          // 短块放不下且剩余空间不大：干净换到下一页，不撕裂短段落
          queue.unshift(blk);
          flushPage();
          continue;
        }

        if (splittable) {
          const splitRes = splitTextBlockToFit(blk, stage, cur, maxH);
          if (splitRes) {
            cur.push(splitRes[0]);
            queue.unshift(splitRes[1]);
            flushPage();
            continue;
          }
        }

        if (cur.length > 0) {
          queue.unshift(blk);
          flushPage();
          continue;
        }

        // 单块本身已超整页且不可再拆（如极高图片已由 CSS max-height 限制，兜底直接放入由后置溢出检测把关）
        cur.push(blk);
        flushPage();
      }

      if (cur.length > 0) {
        pages.push(cur);
      }

      // 处理末页落款：若加上落款会溢出，将末页最后一块顺延到新页（避免出现光秃秃只有落款的孤儿页）
      if (footerH > 0 && pages.length > 0) {
        const lastIdx = pages.length - 1;
        const lastMaxH = (lastIdx === 0 ? maxHFirst : maxHCont) - footerH;
        const lastBodyH = measureBlocksH(pages[lastIdx]);
        if (lastBodyH > lastMaxH) {
          const lastPage = pages[lastIdx];
          if (lastPage.length > 1) {
            const moved = lastPage.pop();
            pages.push([moved]);
          } else {
            // 仅剩一块，尝试把这一块拆一部分带到末页，若不能拆则单独给落款开页
            const sole = lastPage[0];
            const splittable = ["p", "quote", "code"].includes(sole.kind) && Boolean(sole.raw_text);
            const splitRes = splittable ? splitTextBlockToFit(sole, stage, [], lastMaxH) : null;
            if (splitRes) {
              pages[lastIdx] = [splitRes[0]];
              pages.push([splitRes[1]]);
            } else {
              pages.push([]);
            }
          }
        }
      }
    }

    // 二次真实验收：逐页按正式 DOM 渲染并实测是否发生越界溢出或空白页
    const verifyRoot = document.getElementById("verify-root");
    verifyRoot.innerHTML = "";
    const overflowPages = [];
    const emptyPages = [];
    const total = pages.length;

    for (let idx = 0; idx < total; idx++) {
      const pageBlks = pages[idx];
      const isFirst = idx === 0;
      const isLast = idx === total - 1;
      if (pageBlks.length === 0 && !(isLast && footerH > 0)) {
        emptyPages.push(idx + 1);
      }
      const card = document.createElement("div");
      card.className = "card slice-mode";
      const outer = document.createElement("div");
      outer.className = "frame-outer";
      const inner = document.createElement("div");
      inner.className = "frame-inner";

      if (isFirst) {
        inner.insertAdjacentHTML("beforeend", data.firstHeaderHtml);
      } else {
        inner.insertAdjacentHTML("beforeend", data.contHeaderHtml);
      }
      const body = document.createElement("div");
      body.className = "card-body";
      for (const b of pageBlks) body.appendChild(makeBlockEl(b));
      inner.appendChild(body);
      if (isLast && data.footerHtml) {
        inner.insertAdjacentHTML("beforeend", data.footerHtml);
      }
      outer.appendChild(inner);
      card.appendChild(outer);
      verifyRoot.appendChild(card);

      const innerRect = inner.getBoundingClientRect();
      const cs = getComputedStyle(inner);
      const safeBottom = innerRect.bottom - parseFloat(cs.paddingBottom) + 1;
      const lastChild = body.lastElementChild;
      const footerEl = inner.querySelector(".card-footer-note");
      const actualBottom = footerEl
        ? footerEl.getBoundingClientRect().bottom
        : (lastChild ? lastChild.getBoundingClientRect().bottom : innerRect.top);
      if (actualBottom > safeBottom || body.scrollHeight > body.clientHeight + 1) {
        overflowPages.push({
          page: idx + 1,
          actualBottom: Math.round(actualBottom),
          safeBottom: Math.round(safeBottom),
        });
      }
    }

    document.body.setAttribute(
      "data-layout-result",
      JSON.stringify({
        pages,
        overflow_pages: overflowPages,
        empty_pages: emptyPages,
        metrics: { innerContentH, firstHeaderH, contHeaderH, footerH },
      })
    );
  }

  function waitImagesAndRun() {
    const imgs = [...document.querySelectorAll("img")];
    Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
            })
      )
    ).then(() => {
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(runPagination);
      } else {
        runPagination();
      }
    });
  }

  window.addEventListener("load", waitImagesAndRun);
})();
"""


def _build_measure_html(
    config: dict[str, Any],
    payload: list[dict[str, Any]],
    css_w: int,
    css_h: int,
    dpr: int,
) -> str:
    first_header = _build_header_html(config)
    cont_header = _build_cont_header_html(config)
    footer_html = _build_footer_html(config)

    # 预加载全部本地图片，确保 measure 时能拿到真实尺寸
    preload_imgs = []
    if config["avatar"]:
        preload_imgs.append(f'<img src="{html.escape(config["avatar"])}">')
    for blk in payload:
        if blk["kind"] == "image":
            preload_imgs.append(f'<img src="{html.escape(blk["src"])}">')

    data_json = json.dumps(
        {
            "config": config,
            "blocks": payload,
            "cssW": css_w,
            "cssH": css_h,
            "firstHeaderHtml": first_header,
            "contHeaderHtml": cont_header,
            "footerHtml": footer_html,
        },
        ensure_ascii=False,
    ).replace("</", "<\\/")

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>{build_css(config["density"], css_w=css_w, css_h=css_h, dpr=dpr)}</style>
</head>
<body>
<div style="display:none">{"".join(preload_imgs)}</div>
<div id="probe-card" class="card slice-mode">
  <div class="frame-outer">
    <div class="frame-inner">
      <div id="probe-first-header">{first_header}</div>
      <div id="probe-cont-header">{cont_header}</div>
      <div id="probe-footer">{footer_html}</div>
    </div>
  </div>
</div>
<div id="measure-stage" style="display:flex;flex-direction:column;height:auto;visibility:hidden;position:absolute;left:-9999px;top:0;"></div>
<div id="verify-root"></div>
<script>window.__NOTE_DATA__ = {data_json};</script>
<script>{PAGINATE_JS}</script>
</body>
</html>
"""


def _build_single_page_html(
    config: dict[str, Any],
    page_blocks: list[dict[str, Any]],
    page_num: int,
    total_pages: int,
    mode: str,
    css_w: int,
    css_h: int,
    dpr: int,
) -> str:
    is_first = page_num == 1
    is_last = page_num == total_pages
    header_html = _build_header_html(config) if is_first else _build_cont_header_html(config)
    footer_html = _build_footer_html(config) if is_last else ""
    body_html = "".join(_render_block_html(b) for b in page_blocks)
    mode_cls = "slice-mode" if mode == "slice" else "long-mode"

    long_measure_script = ""
    if mode == "long":
        long_measure_script = """
<script>
window.addEventListener("load", function () {
  const imgs = [...document.querySelectorAll("img")];
  Promise.all(imgs.map(i => i.complete ? Promise.resolve() : new Promise(r => { i.onload = r; i.onerror = r; })))
    .then(() => {
      const card = document.querySelector(".card");
      const h = Math.ceil(card.getBoundingClientRect().height);
      document.body.setAttribute("data-long-height", String(h));
    });
});
</script>
"""

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>{build_css(config["density"], css_w=css_w, css_h=css_h, dpr=dpr)}</style>
</head>
<body>
<div class="card {mode_cls}">
  <div class="frame-outer">
    <div class="frame-inner">
      {header_html}
      <div class="card-body">{body_html}</div>
      {footer_html}
    </div>
  </div>
</div>
{long_measure_script}
</body>
</html>
"""


def _extract_attr_json(dom_html: str, attr_name: str) -> Any:
    m = re.search(rf'{re.escape(attr_name)}="([^"]+)"', dom_html)
    if not m:
        raise RenderError(f"浏览器版面测算未返回 {attr_name}")
    return json.loads(html.unescape(m.group(1)))


def render_markdown_file(md_path: Path, opts: RenderOptions) -> dict[str, Any]:
    """将 Markdown 文件渲染为便签图片并输出校验结果。"""
    if not md_path.is_file():
        raise RenderError(f"输入 Markdown 文件不存在：{md_path}")
    raw = md_path.read_text(encoding="utf-8")
    return render_markdown_text(raw, opts, base_dir=md_path.parent)


def render_markdown_text(
    raw_markdown: str,
    opts: RenderOptions,
    base_dir: Path | None = None,
) -> dict[str, Any]:
    if opts.mode not in ("slice", "long"):
        raise RenderError(f"不支持的渲染模式：{opts.mode}（仅支持 slice 或 long）")
    if opts.density not in DENSITY_PROFILES:
        raise RenderError(f"不支持的密度档位：{opts.density}（仅支持 {' / '.join(DENSITY_PROFILES)}）")

    if not opts.prefix or Path(opts.prefix).name != opts.prefix:
        raise RenderError("输出前缀只能是文件名")
    out_w, out_h = parse_size(opts.size)
    css_w, css_h, dpr = compute_canvas_geometry(out_w, out_h)
    doc = parse_markdown(raw_markdown, base_dir=base_dir)

    work_dir = Path(tempfile.mkdtemp(prefix="yuanfou_note_"))
    chrome_profile = work_dir / "chrome_profile"
    chrome_profile.mkdir(exist_ok=True)
    keep = opts.keep_tmp
    try:
        config, payload = _prepare_assets_and_blocks(doc, opts, work_dir)
        opts.out_dir.mkdir(parents=True, exist_ok=True)
        outputs: list[dict[str, Any]] = []

        if opts.mode == "slice":
            measure_html = work_dir / "measure.html"
            measure_html.write_text(
                _build_measure_html(config, payload, css_w=css_w, css_h=css_h, dpr=dpr),
                encoding="utf-8",
            )
            dom = _run_chrome(
                opts.chrome_path,
                [
                    f"--force-device-scale-factor={dpr}",
                    f"--window-size={css_w},{css_h}",
                    "--virtual-time-budget=3000",
                    "--dump-dom",
                    f"file://{measure_html}",
                ],
                user_data_dir=chrome_profile,
            )
            layout = _extract_attr_json(dom.stdout, "data-layout-result")
            pages = layout.get("pages") or []
            overflow_pages = layout.get("overflow_pages") or []
            empty_pages = layout.get("empty_pages") or []

            # 协议锚 YUANFOU-NOTE-SLICE-001：硬拦溢出与空白页
            if not pages:
                raise RenderError("分页结果为空，拒绝输出")
            if empty_pages:
                raise RenderError(f"检测到空白页（页码 {empty_pages}），拒绝输出")
            if overflow_pages:
                raise RenderError(f"检测到版面溢出（{overflow_pages}），拒绝输出")

            total = len(pages)
            for idx, page_blocks in enumerate(pages, start=1):
                page_html = work_dir / f"page_{idx:02d}.html"
                page_html.write_text(
                    _build_single_page_html(
                        config, page_blocks, idx, total, mode="slice", css_w=css_w, css_h=css_h, dpr=dpr
                    ),
                    encoding="utf-8",
                )
                shot = work_dir / f"{opts.prefix}_{idx:02d}.png"
                _run_chrome(
                    opts.chrome_path,
                    [
                        f"--force-device-scale-factor={dpr}",
                        f"--window-size={css_w},{css_h}",
                        "--virtual-time-budget=2000",
                        f"--screenshot={shot}",
                        f"file://{page_html}",
                    ],
                    user_data_dir=chrome_profile,
                )
                if not shot.is_file():
                    raise RenderError(f"第 {idx} 页截图未生成：{shot}")
                w, h = _read_image_dims(shot)
                if (w, h) != (out_w, out_h):
                    raise RenderError(f"第 {idx} 页尺寸为 {w}x{h}，与目标 {out_w}x{out_h} 不一致")
                dst = opts.out_dir / f"{opts.prefix}_{idx:02d}.png"
                shutil.copyfile(shot, dst)
                outputs.append({"page": idx, "path": str(dst), "width": w, "height": h})

            result = {
                "mode": "slice",
                "density": opts.density,
                "dpr": dpr,
                "page_count": total,
                "size": f"{out_w}x{out_h}",
                "outputs": outputs,
                "page_last_kinds": [p[-1]["kind"] if p else None for p in pages],
                "metrics": layout.get("metrics"),
            }
        else:
            # long 模式：先测自然总高度，再按精确整数 DPR 截图
            long_html = work_dir / "long.html"
            long_html.write_text(
                _build_single_page_html(
                    config, payload, 1, 1, mode="long", css_w=css_w, css_h=css_h, dpr=dpr
                ),
                encoding="utf-8",
            )
            dom = _run_chrome(
                opts.chrome_path,
                [
                    f"--force-device-scale-factor={dpr}",
                    f"--window-size={css_w},1600",
                    "--virtual-time-budget=3000",
                    "--dump-dom",
                    f"file://{long_html}",
                ],
                user_data_dir=chrome_profile,
            )
            m = re.search(r'data-long-height="(\d+)"', dom.stdout)
            if not m:
                raise RenderError("长图模式未能测出自然高度 data-long-height")
            measured_css_h = int(m.group(1))
            if measured_css_h < 150:
                raise RenderError(f"长图测算高度异常：{measured_css_h}px")
            shot = work_dir / f"{opts.prefix}_long.png"
            _run_chrome(
                opts.chrome_path,
                [
                    f"--force-device-scale-factor={dpr}",
                    f"--window-size={css_w},{measured_css_h}",
                    "--virtual-time-budget=2000",
                    f"--screenshot={shot}",
                    f"file://{long_html}",
                ],
                user_data_dir=chrome_profile,
            )
            if not shot.is_file():
                raise RenderError(f"长图截图未生成：{shot}")
            w, h = _read_image_dims(shot)
            expected_h = measured_css_h * dpr
            if w != out_w or abs(h - expected_h) > 2:
                raise RenderError(f"长图尺寸异常：{w}x{h}（预期约 {out_w}x{expected_h}）")
            dst = opts.out_dir / f"{opts.prefix}_long.png"
            shutil.copyfile(shot, dst)
            outputs.append({"page": 1, "path": str(dst), "width": w, "height": h})
            result = {
                "mode": "long",
                "density": opts.density,
                "dpr": dpr,
                "page_count": 1,
                "size": f"{w}x{h}",
                "outputs": outputs,
            }

        if keep:
            result["workdir"] = str(work_dir)
        return result
    except Exception:
        keep = True
        raise
    finally:
        if not keep and work_dir.exists():
            shutil.rmtree(work_dir, ignore_errors=True)
