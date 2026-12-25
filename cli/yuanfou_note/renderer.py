"""XZT-CLI-001: read Markdown, invoke the shared Canvas engine, deliver complete images."""

import base64
import binascii
import html
import json
import os
import re
import shutil
import struct
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .markdown_parser import Document, blocks_to_payload, parse_markdown
from . import theme

# XZT-CLI-BROWSER-001 Chromium family only, whatever the default browser is.
# Safari has no headless command. An explicit path always wins.
BROWSERS = (
    "/Applications/ego lite.app/Contents/MacOS/ego lite",
    *(f"{folder}/{name}.app/Contents/MacOS/{name}"
      for name in ("Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium")
      for folder in ("/Applications", os.path.expanduser("~/Applications"))),
)


def find_browser() -> str:
    explicit = os.environ.get("EGO_LITE_PATH")
    if explicit:
        return explicit
    return next((p for p in BROWSERS if os.access(p, os.X_OK)), BROWSERS[0])


EGO_LITE_PATH = find_browser()
# Optional machine-local overrides. Never ship the personal profile.
PRIVATE = theme.PRIVATE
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
    mode: str = "slice"  # slice | long | cover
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
    ego_lite_path: str = EGO_LITE_PATH
    # 仅供反向拦截测试注入
    _debug_force_overflow: bool = False
    format: str = "png"
    pdf_credit: bool = False
    remote_images: bool = False
    covers: str | None = None
    cover_page: int = 1
    cover_style: Path | None = None
    theme: str = theme.DEFAULT_THEME


def _theme_key(opts: RenderOptions) -> str:
    name = theme.LABELS.get(opts.theme, opts.theme)
    if name not in theme.THEMES:
        raise RenderError("没有这个样式，可选：" + "、".join(f"{v}（{k}）" for k, v in theme.LABELS.items()))
    if name not in ("paper", "teal"):
        if opts.density == "original":
            raise RenderError("--density original 仅用于便签和青墨")
        if opts.cover_style is not None:
            raise RenderError("--cover-style 仅用于便签和青墨")
    return theme.THEMES[name]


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


# XZT-COVER-002: width is inherited from --size. The height component
# governs the original pagination only, never the generated covers.
COVER_RATIOS = {"1:1": (1, 1), "3:4": (3, 4), "4:3": (4, 3),
                "9:16": (9, 16), "16:9": (16, 9), "2.35:1": (47, 20)}


def _cover_ratios(opts: RenderOptions) -> list[str]:
    if opts.mode != "cover":
        if opts.covers is not None or opts.cover_page != 1 or opts.cover_style is not None:
            raise RenderError("封面选项需要 --mode cover")
        return []
    if opts.cover_page < 1:
        raise RenderError("封面源页从 1 开始")
    raw = "1:1,3:4,2.35:1" if opts.covers is None else opts.covers
    ratios = list(dict.fromkeys(r.strip() for r in raw.split(",")))
    if any(r not in COVER_RATIOS for r in ratios):
        raise RenderError("封面只支持比例：" + ", ".join(COVER_RATIOS))
    width, height = parse_size(opts.size)
    if width > 4096 or height > 32767:
        raise RenderError("封面源尺寸过大")
    return ratios


def _cover_style(path: Path | None) -> dict | None:
    if path is None:
        return None
    if not path.is_file() or path.stat().st_size > 1024 * 1024:
        raise RenderError("请使用有效的封面样式 JSON 文件")
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        data = data.get("custom", data)
    keys = {"paper", "ink", "font", "fontSize", "lineHeight", "padding"}
    if not isinstance(data, dict) or not keys.intersection(data):
        raise RenderError("未找到自定义样式")
    style = {k: v for k, v in data.items() if k in keys and v is not None}
    for k in ("paper", "ink"):
        if k in style and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(style[k])):
            raise RenderError(f"请检查样式颜色 {k}")
    if style.get("font", "serif") not in ("serif", "classic", "pingfang", "sans"):
        raise RenderError("自定义字体无效")
    for k, low, high in [("fontSize", 24, 72), ("lineHeight", 1.3, 2.6), ("padding", 48, 180)]:
        if k in style and (type(style[k]) not in (float, int) or not low <= style[k] <= high):
            raise RenderError(f"请检查样式参数 {k}")
    return style


def _ensure_ego_lite(ego_lite_path: str) -> None:
    if not os.path.isfile(ego_lite_path) or not os.access(ego_lite_path, os.X_OK):
        raise RenderError(f"找不到浏览器：{ego_lite_path}。请安装 Google Chrome 或 EgoLite，"
                          "也可以用环境变量 EGO_LITE_PATH 指定 Chromium 浏览器的可执行文件")


def _run_ego_lite(
    ego_lite_path: str,
    args: list[str],
    user_data_dir: Path | None = None,
    timeout: int = 60,
) -> subprocess.CompletedProcess[str]:
    _ensure_ego_lite(ego_lite_path)
    extra = [f"--user-data-dir={user_data_dir}"] if user_data_dir is not None else []
    cmd = [
        ego_lite_path,
        "--headless=new",
        "--allow-file-access-from-files",
        "--disable-background-networking",
        "--no-first-run",
        "--no-default-browser-check",
        # XZT-CLI-KEYCHAIN-001 Rendering stores no secrets. Never touch the login keychain.
        "--use-mock-keychain",
        # Parallel launches race on Chromium's per-app signature clone and abort.
        "--disable-features=MacAppCodeSignClone",
        "--dump-dom",
        *extra,
        *args,
    ]
    cp = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if cp.returncode != 0:
        raise RenderError(f"浏览器执行失败（code={cp.returncode}）：{cp.stderr.strip()[-400:]}")
    return cp


def _remote_assets(payload: list, enabled: bool) -> dict:
    # XZT-REMOTE-001: only explicit standalone images qualify. Strip all remote
    # URLs before the job HTML or diagnostic traces are generated.
    urls = {}
    for item in payload:
        if item["kind"] != "image" or not re.match(r"https?://", item["src"], re.I):
            continue
        url = item.pop("src")
        if len(url) <= 16384 and (url in urls or len(urls) < 64):
            item["remote"] = urls.setdefault(url, len(urls))
        else:
            item["remote"] = -1
    if not urls or not enabled:
        return {}
    try:
        proc = subprocess.run(["node", str(theme.ROOT / "cli/remote.cjs")],
                              input=json.dumps(list(urls)), text=True, capture_output=True,
                              timeout=35, check=True)
        return dict(enumerate(json.loads(proc.stdout)))
    except (OSError, ValueError, subprocess.SubprocessError):
        return {}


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
    promoted = bool(not title and blocks and blocks[0].kind == "h1")
    if promoted:
        title = blocks[0].text
        blocks = blocks[1:]

    if not blocks and not title:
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
    remote = _remote_assets(payload, opts.remote_images)
    img_idx = 0
    for item in payload:
        if item["kind"] == "image" and "remote" not in item:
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
        "pdf": opts.format == "pdf", "pdfCredit": opts.pdf_credit, "promotedTitle": promoted,
        "author": author,
        "subtitle": subtitle,
        "title": title,
        "footer": footer,
        "avatar": avatar_rel,
        "avatar_light": avatar_is_light,
        "remote": remote,
        "density": opts.density,
        "force_overflow": opts._debug_force_overflow,
    }
    return config, payload


def _build_job(config: dict, payload: list) -> str:
    faces = []
    for weight, name in [(500, "Medium"), (700, "Bold")]:
        font = theme.FONT_DIR / f"NotoSerifSC-{name}.subset.woff2"
        if not font.is_file():
            raise RenderError(f"共享字体不存在：{font}")
        faces.append(f'@font-face {{font-family:NoteSerif;font-weight:{weight};'
                     f'src:url("{font.as_uri()}") format("woff2");}}')
    cover_scripts = ("src/covers.js",) if config.get("mode") == "cover" else ()
    pdf_scripts = ("src/pdf.js",) if config.get("pdf") else ()
    scripts = "".join(
        f'<script src="{(theme.ROOT / file).as_uri()}"></script>'
        for file in ("src/themes.js", "src/layout.js", "src/engine.js", *pdf_scripts, *cover_scripts, "cli/blocks.js", "cli/desktop.js")
    )
    data = json.dumps([config, payload], ensure_ascii=False).replace("<", r"\u003c")
    return f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' file:; img-src file: data: blob:; font-src file:">
<style>#result{{display:none}}{"".join(faces)}</style>{scripts}</head>
<body><pre id="result"></pre>
<script>
(async () => {{
  const output = document.getElementById("result");
  try {{
    await Promise.all([500, 700].map(async weight => {{
      const faces = await document.fonts.load(weight + " 44px NoteSerif", "文章");
      if (!faces.length || faces.some(face => face.status !== "loaded")) throw Error("共享字体加载失败");
    }}));
    await document.fonts.ready;
    const result = await window.renderDesktop(...{data});
    output.textContent = JSON.stringify(result);
  }} catch (error) {{
    output.textContent = JSON.stringify({{error: String(error)}});
  }}
}})();
</script></body></html>"""


def _read_result(dom: str) -> dict:
    start = dom.find('<pre id="result">')
    end = dom.find("</pre>", start)
    if start < 0 or end < 0:
        raise RenderError("浏览器未返回图卡")
    result = json.loads(html.unescape(dom[start + len('<pre id="result">'):end]))
    if not isinstance(result, dict):
        raise RenderError("图卡结果格式错误")
    if result.get("error"):
        raise RenderError(result["error"])
    return result


def _png_size(data: bytes) -> tuple[int, int]:
    if not data.startswith(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"):
        raise ValueError("无效 PNG 文件头")
    offset = 8
    has_pixels = False
    while offset + 12 <= len(data):
        length, kind = struct.unpack_from(">I4s", data, offset)
        end = offset + 8 + length
        if end + 4 > len(data) or binascii.crc32(data[offset+4:end]) != int.from_bytes(data[end:end+4], "big"):
            raise ValueError("PNG 数据损坏")
        if kind == b"IDAT" and length:
            has_pixels = True
        if kind == b"IEND" and not length and has_pixels and end + 4 == len(data):
            return struct.unpack_from(">II", data, 16)
        offset = end + 4
    raise ValueError("PNG 数据不完整")


def _validate_pages(result: dict, opts: RenderOptions) -> tuple[list, list]:
    images = result.get("images")
    trace = result.get("trace")
    kinds = result.get("page_last_kinds")
    if not images or not isinstance(images, list) or (opts.mode == "long" and len(images) != 1):
        raise RenderError("图卡数量异常")
    if not isinstance(trace, list) or not isinstance(kinds, list) or len(images) != len(trace) or len(kinds) != len(images):
        raise RenderError("图卡与分页记录数量不一致")
    width, height = parse_size(opts.size)
    ratios = _cover_ratios(opts)
    if ratios and len(images) != len(ratios):
        raise RenderError("封面与所选比例数量不一致")
    files, outputs = [], []
    for index, image in enumerate(images, 1):
        if not trace[index-1]:
            raise RenderError(f"第 {index} 页空白")
        header = "data:image/png;base64,"
        if not isinstance(image, str) or not image.startswith(header):
            raise RenderError(f"第 {index} 页未生成 PNG")
        try:
            data = base64.b64decode(image[len(header):], validate=True)
            w, h = _png_size(data)
        except ValueError as exc:
            raise RenderError(f"第 {index} 页图片损坏：{exc}") from exc
        if w != width or not h or (opts.mode == "slice" and h != height):
            raise RenderError(f"第 {index} 页尺寸异常：{w}x{h}")
        suffix = "long" if opts.mode == "long" else f"{index:02d}"
        if ratios:
            ratio = ratios[index-1]
            x, y = COVER_RATIOS[ratio]
            if h != (width*y + x-1)//x:
                raise RenderError(f"{ratio} 封面高度异常")
            suffix = f"cover_{opts.cover_page:02d}_{ratio.replace(':', 'x')}"
        name = f"{opts.prefix}_{suffix}.png"
        files.append((name, data))
        outputs.append({"page": index, "path": str(opts.out_dir / name), "width": w, "height": h})
        if ratios:
            outputs[-1].update(ratio=ratio, source_page=opts.cover_page)
    return files, outputs


def _validate_pdf(result: dict, opts: RenderOptions) -> tuple[list, list]:
    """Check the shared writer's page tree and cross-reference table before delivery."""
    trace, kinds = result.get("trace"), result.get("page_last_kinds")
    if not isinstance(trace, list) or not trace or not all(trace) or not isinstance(kinds, list) or len(trace) != len(kinds):
        raise RenderError("PDF 分页记录不完整")
    if not isinstance(result.get("pdf"), str):
        raise RenderError("未收到 PDF")
    try:
        data = base64.b64decode(result["pdf"], validate=True)
    except ValueError as exc:
        raise RenderError("PDF 数据损坏") from exc
    end = re.search(rb"startxref\n(\d+)\n%%EOF\n$", data[-128:])
    if not data.startswith(b"%PDF-1.7\n") or not end:
        raise RenderError("PDF 文件不完整")
    table = data[int(end[1]):].splitlines()
    count = len(trace)
    if len(table) < 3*count+5 or table[0] != b"xref" or table[1] != f"0 {len(table)-7}".encode():
        raise RenderError("PDF 索引损坏")
    for i, row in enumerate(table[3:-5], 1):
        if not row[:10].isdigit() or not data.startswith(f"{i} 0 obj\n".encode(), int(row[:10])):
            raise RenderError("PDF 对象定位错误")
        if i == 2 and not data.startswith(f"2 0 obj\n<< /Type /Pages /Count {count} ".encode(), int(row[:10])):
            raise RenderError("PDF 页数与排版结果不符")
    width, height = parse_size(opts.size)
    name = opts.prefix + ".pdf"
    return [(name, data)], [{"path": str(opts.out_dir / name), "width": width, "height": height, "pages": count}]


def _deliver(out: Path, files: list[tuple[str, bytes]]) -> None:
    """Stage on the target filesystem. Restore existing outputs if publication fails."""
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out, prefix=".xzt-") as td:
        stage = Path(td)
        for name, data in files:
            dst = out / name
            if dst.is_symlink() or (dst.exists() and not dst.is_file()):
                raise RenderError(f"目标不是普通文件：{dst}")
            (stage / (name + ".part")).write_bytes(data)
            if dst.exists():
                shutil.copy2(dst, stage / (name + ".old"))
        installed = []
        try:
            for name, _ in files:
                os.replace(stage / (name + ".part"), out / name)
                installed.append(name)
        except BaseException:
            for name in reversed(installed):
                old = stage / (name + ".old")
                if old.exists():
                    os.replace(old, out / name)
                else:
                    (out / name).unlink(missing_ok=True)
            raise


def render_markdown_file(md_path: Path, opts: RenderOptions) -> dict[str, Any]:
    if not md_path.is_file():
        raise RenderError(f"输入 Markdown 文件不存在：{md_path}")
    try:
        raw = md_path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        raise RenderError(str(exc)) from exc
    return render_markdown_text(raw, opts, base_dir=md_path.parent)


def render_markdown_text(
    raw_markdown: str, opts: RenderOptions, base_dir: Path | None = None
) -> dict[str, Any]:
    # XZT-CLI-PDF-001 Do not change the default PNG output or coerce long images to pages.
    if opts.format not in ("png", "pdf") or (opts.pdf_credit and opts.format != "pdf"):
        raise RenderError("仅支持 PNG 和 PDF，--pdf-credit 仅用于 PDF")
    if opts.format == "pdf" and opts.mode != "slice":
        raise RenderError("PDF 仅支持分页模式 --mode slice")
    if opts.mode not in ("slice", "long", "cover") or opts.density not in ("compact", "original"):
        raise RenderError("不支持的模式或密度")
    if not opts.prefix or Path(opts.prefix).name != opts.prefix:
        raise RenderError("输出前缀只能是文件名")
    theme_key = _theme_key(opts)
    width, height = parse_size(opts.size)
    ratios = _cover_ratios(opts)
    doc = parse_markdown(raw_markdown, base_dir=base_dir, pdf=opts.format == "pdf")
    work = Path(tempfile.mkdtemp(prefix="xiaozhitiao_"))
    try:
        style = _cover_style(opts.cover_style)
        config, payload = _prepare_assets_and_blocks(doc, opts, work)
        if ratios:
            config.update(covers=ratios, coverPage=opts.cover_page, coverStyle=style)
        config.update(width=width, height=height, mode=opts.mode, theme=theme_key, framed=theme_key != "teal", original=theme.original)
        job = work / "render.html"
        job.write_text(_build_job(config, payload), encoding="utf-8")
        process = _run_ego_lite(opts.ego_lite_path, ["--virtual-time-budget=15000", job.as_uri()],
                                user_data_dir=work / "profile")
        rendered = _read_result(process.stdout)
        validate = _validate_pdf if opts.format == "pdf" else _validate_pages
        files, outputs = validate(rendered, opts)
        result = {
            "mode": opts.mode, "density": opts.density,
            "dpr": theme.compute_canvas_geometry(width, height)[2],
            "page_count": len(outputs), "size": f"{width}x{outputs[0]['height']}", "outputs": outputs,
        }
        if ratios:
            result.pop("size")
            result.update(width=width, covers=ratios, source_page=opts.cover_page)
        if rendered.get("skippedImages"):
            result["skipped_images"] = rendered["skippedImages"]
            result["warning"] = ("部分网络图片无法加载，已用占位符代替。请检查 Node.js、网络和图片权限。"
                                 if opts.remote_images else "网络图片已用占位符代替。可用 --remote-images 允许本次加载。")
        if opts.format == "pdf":
            result.update(format="pdf", page_count=len(rendered["trace"]), bookmarks=rendered["bookmarks"],
                          internal_links=rendered["internal_links"], pdf_credit=opts.pdf_credit)
        if opts.mode == "slice":
            result.update(page_last_kinds=rendered["page_last_kinds"], metrics=rendered.get("metrics"))
        if opts.keep_tmp:
            result["workdir"] = str(work)
            (work / "trace.json").write_text(json.dumps(rendered["trace"], ensure_ascii=False), encoding="utf-8")
        _deliver(opts.out_dir, files)
        return result
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        raise RenderError(str(exc)) from exc
    finally:
        if opts.keep_tmp and opts.remote_images:
            (work / "render.html").unlink(missing_ok=True)
        if not opts.keep_tmp:
            shutil.rmtree(work, ignore_errors=True)
