"""Desktop-only profile and shared font references. Layout lives in src/."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FONT_DIR = ROOT / "src" / "assets" / "fonts"
# A checkout keeps its settings beside the code. Installed copies are replaced on
# upgrade, so theirs live in the home directory.
PRIVATE = ROOT / "cli" / ".private"
if not PRIVATE.is_dir():
    PRIVATE = Path.home() / ".config" / "xiaozhitiao"
PROFILE = PRIVATE / "paper.json"
original = json.loads(PROFILE.read_text(encoding="utf-8"))["density"]["original"] if PROFILE.is_file() else None

# XZT-CLI-THEME-001 Public names map to the keys in src/themes.js. "teal" is the
# desktop-only palette drawn by cli/desktop.js.
THEMES = {"paper": "yuanfou", "notes": "memo", "dark": "easy",
          "gradient": "tempA", "onyx": "blacksun", "teal": "teal"}
LABELS = {"便签": "paper", "备忘录": "notes", "深色": "dark",
          "渐变": "gradient", "黑曜": "onyx", "青墨": "teal"}
DEFAULT_THEME = "paper"


def compute_canvas_geometry(out_w: int, out_h: int) -> tuple[int, int, int]:
    """根据目标像素尺寸返回 (css_w, css_h, dpr)，确保 dpr 永远为整数（2 或 1）。"""
    if out_w % 2 == 0 and out_h % 2 == 0:
        return out_w // 2, out_h // 2, 2
    return out_w, out_h, 1
