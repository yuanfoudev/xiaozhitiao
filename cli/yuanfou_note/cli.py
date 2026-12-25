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
        usage="xiaozhitiao FILE [options]\n       xiaozhitiao help",
        description="Turn a text file into image cards, one long image, covers or a PDF.",
        epilog="""examples:
  xiaozhitiao note.txt                               3:4 cards, saved in ./out
  xiaozhitiao note.txt --theme dark                  pick another style
  xiaozhitiao note.txt --mode long                   one long image
  xiaozhitiao note.txt --mode cover --covers 1:1,16:9
  xiaozhitiao note.txt --format pdf                  one PDF with bookmarks

Drawing needs Chrome, Edge, Chromium or EgoLite in Applications.
Everything runs on this Mac. Full guide: https://github.com/yuanfoudev/xiaozhitiao""",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        add_help=False,
    )
    ap.add_argument("input", metavar="FILE", help="text or Markdown file to draw")

    out = ap.add_argument_group("output")
    out.add_argument("--theme", choices=[*theme.THEMES, *theme.LABELS], default=theme.DEFAULT_THEME,
                     metavar="STYLE", help=", ".join(theme.THEMES) + " (default: paper)")
    out.add_argument("--mode", choices=["slice", "long", "cover"], default="slice",
                     help="slice: pages (default); long: one tall image; cover: cover images")
    out.add_argument("--format", choices=["png", "pdf"], default="png",
                     help="png (default) or a single pdf, pages only")
    out.add_argument("--size", default="1080x1440", metavar="WxH", help="page size in pixels (default: 1080x1440)")
    out.add_argument("--density", choices=["compact", "original"], default="compact",
                     help="original: larger text and a stacked header, for paper and teal")
    out.add_argument("--out-dir", default=DEFAULT_OUT_DIR, metavar="DIR", help="where to save files (default: out)")
    out.add_argument("--prefix", default="", metavar="NAME", help="file name prefix (default: input name and date)")

    sign = ap.add_argument_group("title and signature")
    sign.add_argument("--title", default="", help="title of the first page (default: the first heading)")
    sign.add_argument("--author", help="name shown on the card")
    sign.add_argument("--avatar", metavar="IMAGE", help="image path, a saved preset, or none")
    sign.add_argument("--subtitle", default="", metavar="TEXT", help="line below the name")
    sign.add_argument("--footer", default="", metavar="TEXT", help="closing line on the last page")

    cover = ap.add_argument_group("covers, with --mode cover")
    cover.add_argument("--covers", metavar="RATIOS",
                       help="1:1, 3:4, 4:3, 9:16, 16:9, 2.35:1, comma separated (default: 1:1,3:4,2.35:1)")
    cover.add_argument("--cover-page", type=int, default=1, metavar="N", help="page to use as the cover (default: 1)")
    cover.add_argument("--cover-style", type=Path, metavar="JSON", help="custom colors and font, for paper and teal")

    more = ap.add_argument_group("more")
    more.add_argument("--remote-images", action="store_true",
                      help="allow downloading images linked in the text (needs Node.js)")
    more.add_argument("--pdf-credit", action="store_true", help="add a project link to the last PDF page")
    more.add_argument("--keep-tmp", action="store_true", help="keep temporary files for debugging")
    more.add_argument("--version", action="version", version=f"%(prog)s {__version__}", help="show the version")
    more.add_argument("-h", "--help", action="help", help="show this help")
    return ap


def main(argv: list[str] | None = None) -> int:
    ap = build_parser()
    argv = sys.argv[1:] if argv is None else argv
    # A file really named "help" still wins.
    if not argv or (argv == ["help"] and not Path("help").is_file()):
        ap.print_help()
        return 0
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
