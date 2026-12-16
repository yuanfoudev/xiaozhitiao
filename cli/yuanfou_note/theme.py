"""小纸条 · 青墨。逻辑画布按整数倍率输出 PNG。"""

from __future__ import annotations

import json
from pathlib import Path

BASE_DESIGN_WIDTH = 1125
TOKENS = {
    "bg": "#FAFBF7", "border": "#CADAD3", "text": "#192C2B",
    "text_muted": "#375C55", "text_subtle": "#526D66", "quote_bg": "#E6F1EC",
    "quote_bar": "#28725D", "code_bg": "#E9EEEB",
}
COMPACT = {
    "header_layout": "row", "header_mb": 48, "avatar_size": 76, "avatar_gap": 20,
    "author_size": 34, "author_lh": 48, "subtitle_size": 28, "subtitle_lh": 38,
    "subtitle_mt": 4, "title_size": 72, "title_lh": 96, "title_mt": 40,
    "body_size": 44, "body_lh": 72, "block_gap": 32, "list_gap": 22,
    "h1_size": 58, "h1_lh": 80, "h2_size": 50, "h2_lh": 72,
    "h3_size": 46, "h3_lh": 68, "quote_size": 40, "quote_lh": 64,
    "code_size": 32, "code_lh": 52, "footer_size": 30, "footer_lh": 44, "img_max_h": 620,
}
DENSITY_PROFILES = {
    "compact": COMPACT,
    "original": dict(COMPACT, header_layout="column", body_size=56, body_lh=94,
                     block_gap=46, title_size=80, title_lh=108, list_gap=34),
}
# A local paper profile keeps existing desktop layouts reproducible.
profile = Path(__file__).resolve().parents[1] / ".private" / "paper.json"
framed = profile.is_file()
if framed:
    paper = json.loads(profile.read_text(encoding="utf-8"))
    TOKENS, DENSITY_PROFILES = paper["colors"], paper["density"]


def compute_canvas_geometry(out_w: int, out_h: int) -> tuple[int, int, int]:
    """根据目标像素尺寸返回 (css_w, css_h, dpr)，确保 dpr 永远为整数（2 或 1）。"""
    if out_w % 2 == 0 and out_h % 2 == 0:
        return out_w // 2, out_h // 2, 2
    return out_w, out_h, 1


def build_css(
    density: str = "compact",
    css_w: int = 540,
    css_h: int = 720,
    dpr: int = 2,
) -> str:
    t = TOKENS
    p = DENSITY_PROFILES[density]
    k = css_w / BASE_DESIGN_WIDTH

    def px(base_val: int) -> int:
        return max(1, int(round(base_val * k)))

    # 双层细边框始终严格对齐整数物理像素（2x 下 1px = 2 物理像素；1x 下 2px = 2 物理像素）
    border_px = 1 if dpr >= 2 else 2
    frame_gap_px = max(2, int(round(6 * k)))
    outer_pad_top = px(24)
    outer_pad_side = px(24)
    outer_pad_bottom = px(24)
    inner_pad = px(56)

    if not framed:
        frame_gap_px = 0
        outer_pad_side, outer_pad_top, outer_pad_bottom = px(82), px(68), px(76)
        inner_pad = 0
    frame = f'{border_px}px solid {t["border"]}' if framed else 'none'
    accent = '' if framed else f'border-top: {px(10)}px solid {t["quote_bar"]}; padding-top: {px(30)}px;'
    if p["header_layout"] == "row":
        author_block_css = f"""
.author-block {{
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: {px(int(p["avatar_gap"]))}px;
}}
.author-meta {{
  display: flex;
  flex-direction: column;
  justify-content: center;
}}
.author-avatar {{
  width: {px(int(p["avatar_size"]))}px;
  height: {px(int(p["avatar_size"]))}px;
  border-radius: 50%;
  object-fit: cover;
  display: block;
  flex: none;
}}
"""
    else:
        author_block_css = f"""
.author-block {{
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}}
.author-meta {{
  display: flex;
  flex-direction: column;
}}
.author-avatar {{
  width: {px(int(p["avatar_size"]))}px;
  height: {px(int(p["avatar_size"]))}px;
  border-radius: 50%;
  object-fit: cover;
  display: block;
  margin-bottom: {px(int(p["avatar_gap"]))}px;
}}
"""

    return f"""
* {{
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}}

html, body {{
  width: {css_w}px;
  background: {t["bg"]};
  color: {t["text"]};
  font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}}

.card {{
  width: {css_w}px;
  background: {t["bg"]};
  padding: {outer_pad_top}px {outer_pad_side}px {outer_pad_bottom}px {outer_pad_side}px;
  position: relative;
  overflow: hidden;
}}

.card.slice-mode {{
  height: {css_h}px;
}}

.card.long-mode {{
  min-height: {px(600)}px;
}}

.frame-outer {{
  width: 100%;
  height: 100%;
  border: {frame};
  padding: {frame_gap_px}px;
  display: flex;
  flex-direction: column;
}}

.frame-inner {{
  width: 100%;
  flex: 1;
  border: {frame};
  padding: {inner_pad}px;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}}

.card-header {{
  {accent}
  margin-bottom: {px(int(p["header_mb"]))}px;
  flex: none;
}}

{author_block_css}

.author-avatar.light-bg {{
  border: {border_px}px solid {t["border"]};
}}

.author-name {{
  font-family: "PingFang SC", "Hiragino Sans GB", sans-serif;
  font-size: {px(int(p["author_size"]))}px;
  font-weight: 500;
  line-height: {px(int(p["author_lh"]))}px;
  color: {t["text"]};
}}

.author-subtitle {{
  font-family: "PingFang SC", "Hiragino Sans GB", sans-serif;
  font-size: {px(int(p["subtitle_size"]))}px;
  font-weight: 400;
  line-height: {px(int(p["subtitle_lh"]))}px;
  color: {t["text_muted"]};
  margin-top: {px(int(p["subtitle_mt"]))}px;
}}

.doc-title {{
  font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif;
  font-size: {px(int(p["title_size"]))}px;
  font-weight: 700;
  line-height: {px(int(p["title_lh"]))}px;
  color: {t["text"]};
  margin-top: {px(int(p["title_mt"]))}px;
  letter-spacing: 0;
}}

.card-body {{
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}}

.blk {{
  margin-bottom: {px(int(p["block_gap"]))}px;
  word-break: break-word;
  overflow-wrap: anywhere;
}}

.blk:last-child {{
  margin-bottom: 0;
}}

.blk-p {{
  font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif;
  font-size: {px(int(p["body_size"]))}px;
  font-weight: 400;
  line-height: {px(int(p["body_lh"]))}px;
  color: {t["text"]};
  letter-spacing: 0;
}}

.blk-h1 {{
  font-family: "Songti SC", "STSong", Georgia, serif;
  font-size: {px(int(p["h1_size"]))}px;
  font-weight: 700;
  line-height: {px(int(p["h1_lh"]))}px;
  color: {t["text"]};
  margin-top: {px(6)}px;
}}

.blk-h2 {{
  font-family: "Songti SC", "STSong", Georgia, serif;
  font-size: {px(int(p["h2_size"]))}px;
  font-weight: 700;
  line-height: {px(int(p["h2_lh"]))}px;
  color: {t["text"]};
  margin-top: {px(8)}px;
}}

.blk-h3 {{
  font-family: "Songti SC", "STSong", Georgia, serif;
  font-size: {px(int(p["h3_size"]))}px;
  font-weight: 700;
  line-height: {px(int(p["h3_lh"]))}px;
  color: {t["text"]};
  margin-top: {px(4)}px;
}}

.blk-ul_item {{
  font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif;
  font-size: {px(int(p["body_size"]))}px;
  font-weight: 400;
  line-height: {px(int(p["body_lh"]))}px;
  color: {t["text"]};
  padding-left: {px(42)}px;
  position: relative;
  margin-bottom: {px(int(p["list_gap"]))}px;
}}

.blk-ul_item::before {{
  content: "•";
  position: absolute;
  left: {px(8)}px;
  top: 0;
  color: {t["text_muted"]};
}}

.blk-ol_item {{
  font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif;
  font-size: {px(int(p["body_size"]))}px;
  font-weight: 400;
  line-height: {px(int(p["body_lh"]))}px;
  color: {t["text"]};
  margin-bottom: {px(int(p["list_gap"]))}px;
}}

.blk-quote {{
  font-family: "Songti SC", "STSong", Georgia, serif;
  font-size: {px(int(p["quote_size"]))}px;
  line-height: {px(int(p["quote_lh"]))}px;
  color: {t["text_muted"]};
  background: {t["quote_bg"]};
  border-left: {px(6)}px solid {t["quote_bar"]};
  padding: {px(22)}px {px(30)}px;
  border-radius: 0 {px(12)}px {px(12)}px 0;
}}

.blk-code {{
  font-family: "SF Mono", "Menlo", "Consolas", monospace;
  font-size: {px(int(p["code_size"]))}px;
  line-height: {px(int(p["code_lh"]))}px;
  color: {t["text"]};
  background: {t["code_bg"]};
  border: {border_px}px solid {t["border"]};
  border-radius: {px(12)}px;
  padding: {px(20)}px {px(24)}px;
  white-space: pre-wrap;
}}

.blk-hr {{
  border: none;
  border-top: {border_px}px solid {t["border"]};
  margin: {px(10)}px 0 {px(int(p["block_gap"]))}px 0;
}}

.blk-image {{
  text-align: center;
}}

.blk-image img {{
  max-width: 100%;
  max-height: {px(int(p["img_max_h"]))}px;
  border-radius: {px(24)}px;
  display: block;
  margin: 0 auto;
  object-fit: contain;
}}

.blk-image .caption {{
  margin-top: {px(14)}px;
  font-size: {px(26)}px;
  color: {t["text_subtle"]};
}}

.card-body strong {{
  font-weight: 700;
  color: #110E0C;
}}

.card-body code {{
  font-family: "SF Mono", "Menlo", monospace;
  font-size: 0.85em;
  background: {t["code_bg"]};
  padding: {px(2)}px {px(10)}px;
  border-radius: {px(6)}px;
}}

.card-body .link {{
  text-decoration: underline;
  text-underline-offset: {px(8)}px;
  text-decoration-color: {t["quote_bar"]};
}}

.card-footer-note {{
  margin-top: {px(38)}px;
  padding-top: {px(26)}px;
  border-top: {border_px}px solid {t["border"]};
  font-family: "PingFang SC", "Hiragino Sans GB", sans-serif;
  font-size: {px(int(p["footer_size"]))}px;
  line-height: {px(int(p["footer_lh"]))}px;
  color: {t["text_muted"]};
  flex: none;
}}
"""
