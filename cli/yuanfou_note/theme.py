"""Desktop-only profile and shared font references. Layout lives in src/."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FONT_DIR = ROOT / "src" / "assets" / "fonts"
PROFILE = ROOT / "cli" / ".private" / "paper.json"
framed = PROFILE.is_file()
original = json.loads(PROFILE.read_text(encoding="utf-8"))["density"]["original"] if framed else None


def compute_canvas_geometry(out_w: int, out_h: int) -> tuple[int, int, int]:
    """根据目标像素尺寸返回 (css_w, css_h, dpr)，确保 dpr 永远为整数（2 或 1）。"""
    if out_w % 2 == 0 and out_h % 2 == 0:
        return out_w // 2, out_h // 2, 2
    return out_w, out_h, 1
