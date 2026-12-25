"""小纸条 CLI 入口（薄壳，只负责参数解析与错误退出）。"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

from . import __version__, theme
from .renderer import (
    DEFAULT_OUT_DIR,
    RenderError,
    RenderOptions,
    render_markdown_file,
)


def _default_prefix(md_path: Path) -> str:
    stem = re.sub(r"[^A-Za-z0-9]+", "_", md_path.stem).strip("_").lower()
    date_str = datetime.now().strftime("%Y%m%d")
    return f"yuanfou_note_{stem}_{date_str}" if stem else f"yuanfou_note_{date_str}"


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="xiaozhitiao",
        description="小纸条本地渲染与小红书 3:4 长文智能切片工具",
    )
    ap.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    ap.add_argument("input", help="输入 Markdown 文件路径")
    ap.add_argument("--theme", choices=[*theme.THEMES, *theme.LABELS], default=theme.DEFAULT_THEME,
                    metavar="样式", help="样式，中英文名都可以："
                    + "、".join(f"{en}={zh}" for zh, en in theme.LABELS.items()) + "。默认 paper")
    ap.add_argument(
        "--mode",
        choices=["slice", "long", "cover"],
        default="slice",
        help="slice=3:4 智能分页切片（默认，适配小红书）；long=单张自适应长图；cover=多比例封面",
    )
    ap.add_argument(
        "--density",
        choices=["compact", "original"],
        default="compact",
        help="compact=小红书 3:4 舒适密度（默认，横排头）；original=大字竖排头",
    )
    ap.add_argument(
        "--size",
        default="1080x1440",
        help="目标像素尺寸（默认 1080x1440 小红书高清 3:4；可选 750x1000 或 1125x1500）",
    )
    ap.add_argument("--covers", help="封面比例，逗号分隔，默认 1:1,3:4,2.35:1")
    ap.add_argument("--cover-page", type=int, default=1, help="封面取自第几张分页图卡，默认第 1 张")
    ap.add_argument("--cover-style", type=Path, help="可选的自定义封面样式 JSON")
    ap.add_argument("--format", choices=["png", "pdf"], default="png", help="默认 PNG，分页模式可选 PDF 合册")
    ap.add_argument("--pdf-credit", action="store_true", help="在 PDF 末页显示小纸条项目链接")
    ap.add_argument("--out-dir", default=DEFAULT_OUT_DIR, help="输出目录（默认 out，可由本机配置覆盖）")
    ap.add_argument("--prefix", default="", help="输出文件名前缀（英文下划线；默认自动生成带日期前缀）")
    ap.add_argument("--author", help="顶部作者名（优先于 frontmatter）")
    ap.add_argument("--subtitle", default="", help="作者名下方副标（可选）")
    ap.add_argument("--title", default="", help="首张大标题（留空则自动取首行 H1，无 H1 则按卡片 1 无标题渲染）")
    ap.add_argument("--footer", default="", help="末页落款文字（可选）")
    ap.add_argument(
        "--avatar",
        help="头像选择：本机预设名、none（隐藏）或本地图片路径",
    )
    ap.add_argument("--remote-images", action="store_true",
                    help="本次允许请求公网图片及跳转地址，HTTP 为明文，需安装 Node.js")
    ap.add_argument("--keep-tmp", action="store_true", help="保留临时 HTML、素材和 trace.json 便于排查")
    return ap


def main(argv: list[str] | None = None) -> int:
    ap = build_parser()
    args = ap.parse_args(argv)
    md_path = Path(os.path.expanduser(args.input)).resolve()
    prefix = args.prefix.strip() or _default_prefix(md_path)

    opts = RenderOptions(
        mode=args.mode,
        covers=args.covers, cover_page=args.cover_page, cover_style=args.cover_style,
        format=args.format,
        pdf_credit=args.pdf_credit,
        density=args.density,
        theme=args.theme,
        size=args.size,
        out_dir=Path(os.path.expanduser(args.out_dir)),
        prefix=prefix,
        author=args.author,
        subtitle=args.subtitle,
        title=args.title,
        footer=args.footer,
        avatar=args.avatar,
        keep_tmp=args.keep_tmp,
        remote_images=args.remote_images,
    )
    try:
        res = render_markdown_file(md_path, opts)
    except RenderError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
