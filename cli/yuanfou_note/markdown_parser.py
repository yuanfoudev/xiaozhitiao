"""轻量 Markdown 与 frontmatter 解析器（零第三方依赖）。"""

from __future__ import annotations

import html
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class Block:
    kind: str  # h1 | h2 | h3 | p | ul | ol | quote | hr | image | code
    text: str = ""
    items: list[str] = field(default_factory=list)
    src: str = ""
    alt: str = ""


@dataclass
class Document:
    meta: dict[str, str]
    blocks: list[Block]


INLINE_CODE_RE = re.compile(r"`([^`]+)`")
BOLD_RE = re.compile(r"\*\*([^*]+)\*\*|__([^_]+)__")
ITALIC_RE = re.compile(r"(?<!\*)\*([^*]+)\*(?!\*)")
LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
IMAGE_LINE_RE = re.compile(r"^!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)\s*$")
HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*$")
PDF_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")
UL_RE = re.compile(r"^\s*[-*+]\s+(.+?)\s*$")
OL_RE = re.compile(r"^\s*(\d+)\.\s+(.+?)\s*$")
HR_RE = re.compile(r"^\s*(?:---+|___+|\*\*\*+)\s*$")


def render_inline(text: str) -> str:
    """将行内 Markdown 转为安全 HTML。"""
    placeholders: list[str] = []

    def _stash_code(match: re.Match[str]) -> str:
        idx = len(placeholders)
        placeholders.append(f"<code>{html.escape(match.group(1))}</code>")
        return f"\x00CODE{idx}\x00"

    escaped = INLINE_CODE_RE.sub(_stash_code, text)
    escaped = html.escape(escaped)
    escaped = LINK_RE.sub(lambda m: f'<span class="link">{m.group(1)}</span>', escaped)
    escaped = BOLD_RE.sub(lambda m: f"<strong>{m.group(1) or m.group(2)}</strong>", escaped)
    escaped = ITALIC_RE.sub(lambda m: f"<em>{m.group(1)}</em>", escaped)
    for idx, snippet in enumerate(placeholders):
        escaped = escaped.replace(f"\x00CODE{idx}\x00", snippet)
    return escaped


def parse_frontmatter(raw: str) -> tuple[dict[str, str], str]:
    """解析可选顶部 YAML-like frontmatter（单行 key: value）。"""
    lines = raw.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, raw
    end_idx = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end_idx = i
            break
    if end_idx is None:
        return {}, raw
    meta: dict[str, str] = {}
    for line in lines[1:end_idx]:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or ":" not in stripped:
            continue
        key, val = stripped.split(":", 1)
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        meta[key.strip().lower()] = val
    body = "\n".join(lines[end_idx + 1 :])
    return meta, body


def _resolve_image_path(src: str, base_dir: Path | None) -> str:
    src = src.strip()
    if re.match(r"<?https?://", src, re.I):
        src = re.sub(r"""\s+["'][^"']*["']$""", "", src)
        if src.startswith("<") and src.endswith(">"):
            src = src[1:-1]
        return re.sub(r"\\([()])", r"\1", src)
    if src.startswith(("file://", "data:")):
        return src
    expanded = os.path.expanduser(src)
    path = Path(expanded)
    if not path.is_absolute() and base_dir is not None:
        path = (base_dir / path).resolve()
    return str(path)


def parse_markdown(raw: str, base_dir: Path | None = None, *, pdf: bool = False) -> Document:
    """将 Markdown 文本解析为 Document(meta, blocks)。"""
    heading = PDF_HEADING_RE if pdf else HEADING_RE
    meta, body = parse_frontmatter(raw)
    # XZT-REMOTE-001: never fetch images inside hidden multi-line comments.
    # Keep the existing Markdown text flow and suppress only image candidates.
    lines = body.splitlines()
    hidden_images = set()
    if "<!--" in body or "%%" in body:
        close = None
        fence_marker = ""
        for index, line in enumerate(lines):
            if fence_marker:
                if re.fullmatch(fence_marker[0] + "{%d,}" % len(fence_marker), line.strip()):
                    fence_marker = ""
                continue
            edge = re.match(r"^(`{3,}|~{3,})", line.strip())
            if not close and edge:
                fence_marker = edge[1]
                continue
            if close and IMAGE_LINE_RE.match(line.strip()):
                hidden_images.add(index)
            for token in re.findall(r"<!--|-->|%%", line):
                if close == token:
                    close = None
                elif not close and token != "-->":
                    close = "-->" if token == "<!--" else "%%"
    blocks: list[Block] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # 围栏代码块
        fence = re.match(r"^(`{3,}|~{3,})", stripped)
        if fence:
            code_lines: list[str] = []
            i += 1
            while i < n and not re.fullmatch(fence[1][0] + "{%d,}" % len(fence[1]), lines[i].strip()):
                code_lines.append(lines[i])
                i += 1
            if i < n:
                i += 1
            blocks.append(Block(kind="code", text="\n".join(code_lines)))
            continue

        # 分隔线
        if HR_RE.match(line):
            blocks.append(Block(kind="hr"))
            i += 1
            continue

        # 图片独行
        img_m = IMAGE_LINE_RE.match(stripped)
        if img_m:
            if i in hidden_images or (line.startswith(("    ", "\t")) and
                                      re.match(r"<?https?://", img_m.group(2).strip(), re.I)):
                i += 1
                continue
            blocks.append(
                Block(
                    kind="image",
                    alt=img_m.group(1).strip(),
                    src=_resolve_image_path(img_m.group(2), base_dir),
                )
            )
            i += 1
            continue

        # 标题
        h_m = heading.match(stripped)
        if h_m:
            level = len(h_m.group(1))
            blocks.append(Block(kind=f"h{level}", text=h_m.group(2).strip()))
            i += 1
            continue

        # 引用块
        if stripped.startswith(">"):
            q_lines: list[str] = []
            while i < n and lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            blocks.append(Block(kind="quote", text="\n".join(q_lines).strip()))
            continue

        # 无序列表
        if UL_RE.match(line):
            items: list[str] = []
            while i < n:
                m = UL_RE.match(lines[i])
                if not m:
                    break
                items.append(m.group(1).strip())
                i += 1
            blocks.append(Block(kind="ul", items=items))
            continue

        # 有序列表
        if OL_RE.match(line):
            items = []
            while i < n:
                m = OL_RE.match(lines[i])
                if not m:
                    break
                items.append(f"{m.group(1)}. {m.group(2).strip()}")
                i += 1
            blocks.append(Block(kind="ol", items=items))
            continue

        # 普通段落：连续非空非特殊行合并为一段（单换行保留为 <br> 或自然段落）
        p_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i]
            nxt_s = nxt.strip()
            if (
                not nxt_s
                or nxt_s.startswith(("```", "~~~"))
                or nxt_s.startswith(">")
                or HR_RE.match(nxt)
                or IMAGE_LINE_RE.match(nxt_s)
                or heading.match(nxt_s)
                or UL_RE.match(nxt)
                or OL_RE.match(nxt)
            ):
                break
            p_lines.append(nxt_s)
            i += 1
        blocks.append(Block(kind="p", text="\n".join(p_lines)))

    return Document(meta=meta, blocks=blocks)


def blocks_to_payload(blocks: list[Block]) -> list[dict[str, Any]]:
    """序列化块列表供浏览器分页脚本消费。"""
    payload: list[dict[str, Any]] = []
    for blk in blocks:
        if blk.kind in ("h1", "h2", "h3", "h4", "h5", "h6", "p", "quote"):
            payload.append(
                {
                    "kind": blk.kind,
                    "raw_text": blk.text,
                    "html": "<br>".join(render_inline(part) for part in blk.text.split("\n")),
                }
            )
        elif blk.kind in ("ul", "ol"):
            # 拆成独立列表项块，保证跨页时可按条分页而不会整块溢出
            for item in blk.items:
                payload.append(
                    {
                        "kind": f"{blk.kind}_item",
                        "raw_text": item,
                        "html": render_inline(item),
                    }
                )
        elif blk.kind == "code":
            payload.append({"kind": "code", "raw_text": blk.text, "html": html.escape(blk.text)})
        elif blk.kind == "hr":
            payload.append({"kind": "hr"})
        elif blk.kind == "image":
            payload.append({"kind": "image", "src": blk.src, "alt": blk.alt})
    return payload
