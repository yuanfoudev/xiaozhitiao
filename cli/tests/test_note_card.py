"""小纸条自动化测试（含协议锚 YUANFOU-NOTE-SLICE-001 反向拦截力验证）。"""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from yuanfou_note.markdown_parser import parse_frontmatter, parse_markdown
from yuanfou_note.renderer import (
    AVATAR_PRESETS,
    CHROME_PATH,
    RenderError,
    RenderOptions,
    parse_size,
    render_markdown_file,
    render_markdown_text,
    resolve_avatar_spec,
)

from yuanfou_note.theme import compute_canvas_geometry


REPO_ROOT = Path(__file__).resolve().parent.parent


class TestMarkdownParser(unittest.TestCase):
    def test_frontmatter_and_blocks(self) -> None:
        raw = "---\nauthor: 读者\nsubtitle: 一线实录\n---\n\n# 大标题\n\n第一段文字\n\n- 列表项一\n- 列表项二\n\n---\n\n> 引用句\n"
        meta, body = parse_frontmatter(raw)
        self.assertEqual(meta["author"], "读者")
        self.assertEqual(meta["subtitle"], "一线实录")
        self.assertIn("# 大标题", body)

        doc = parse_markdown(raw)
        kinds = [b.kind for b in doc.blocks]
        self.assertEqual(kinds, ["h1", "p", "ul", "hr", "quote"])
        self.assertEqual(doc.blocks[2].items, ["列表项一", "列表项二"])

    def test_size_parser(self) -> None:
        self.assertEqual(parse_size("1080x1440"), (1080, 1440))
        self.assertEqual(parse_size("750x1000"), (750, 1000))
        self.assertEqual(parse_size("1125x1500"), (1125, 1500))
        self.assertEqual(compute_canvas_geometry(1080, 1440), (540, 720, 2))
        self.assertEqual(compute_canvas_geometry(750, 1000), (375, 500, 2))
        self.assertEqual(compute_canvas_geometry(1125, 1500), (1125, 1500, 1))
        with self.assertRaises(RenderError):
            parse_size("bad")
        with self.assertRaises(RenderError):
            parse_size("100x200")

    def test_avatar_preset_resolution(self) -> None:
        from unittest.mock import patch
        with patch.dict(AVATAR_PRESETS, {"demo": Path("demo.jpg")}):
            self.assertEqual(resolve_avatar_spec("demo"), Path("demo.jpg"))
        self.assertEqual(resolve_avatar_spec("local.jpg"), Path("local.jpg"))
        self.assertIsNone(resolve_avatar_spec("none"))


@unittest.skipUnless(os.path.isfile(CHROME_PATH), "未安装本机 Google Chrome")
class TestChromeRenderer(unittest.TestCase):
    def test_slice_mode_long_sample(self) -> None:
        with tempfile.TemporaryDirectory(prefix="yn_test_slice_") as td:
            opts = RenderOptions(
                mode="slice",
                size="1080x1440",
                out_dir=Path(td),
                prefix="test_long",
            )
            res = render_markdown_file(REPO_ROOT / "examples" / "sample_long.md", opts)
            self.assertEqual(res["mode"], "slice")
            self.assertEqual(res["dpr"], 2)
            self.assertGreaterEqual(res["page_count"], 2)
            # 纠错固化检查：非末页末尾不得出现孤儿标题或分隔线
            for last_kind in res["page_last_kinds"][:-1]:
                self.assertNotIn(last_kind, ("h1", "h2", "h3", "hr"))
            for item in res["outputs"]:
                self.assertEqual((item["width"], item["height"]), (1080, 1440))
                self.assertTrue(Path(item["path"]).is_file())

    def test_long_mode_short_sample(self) -> None:
        with tempfile.TemporaryDirectory(prefix="yn_test_long_") as td:
            opts = RenderOptions(
                mode="long",
                size="750x1000",
                out_dir=Path(td),
                prefix="test_short",
            )
            res = render_markdown_file(REPO_ROOT / "examples" / "sample_short.md", opts)
            self.assertEqual(res["mode"], "long")
            self.assertEqual(res["page_count"], 1)
            out = res["outputs"][0]
            self.assertEqual(out["width"], 750)
            self.assertGreater(out["height"], 400)
            self.assertTrue(Path(out["path"]).is_file())

    def test_ultra_long_single_paragraph_splits_cleanly(self) -> None:
        # 故意构造一段远超单页容量的纯单段落，验证浏览器行级拆分不溢出
        huge_para = "这是一段专门测试超长单段落自动分页的中文文本，用来验证在没有任何空行分段的情况下，渲染器依然可以按真实排版视觉行切开而不截断半行文字。" * 24
        with tempfile.TemporaryDirectory(prefix="yn_test_huge_") as td:
            opts = RenderOptions(
                mode="slice",
                size="750x1000",
                out_dir=Path(td),
                prefix="test_huge",
                subtitle="超长单段压力测试",
            )
            res = render_markdown_text(huge_para, opts)
            self.assertGreaterEqual(res["page_count"], 2)
            for item in res["outputs"]:
                self.assertEqual((item["width"], item["height"]), (750, 1000))

    def test_negative_overflow_guard_blocks_broken_layout(self) -> None:
        # 协议锚 YUANFOU-NOTE-SLICE-001 反向拦截验证：强制破坏分页把长文塞进单页，断言硬拦报错
        with tempfile.TemporaryDirectory(prefix="yn_test_neg_") as td:
            opts = RenderOptions(
                mode="slice",
                size="750x1000",
                out_dir=Path(td),
                prefix="test_neg",
                _debug_force_overflow=True,
            )
            with self.assertRaises(RenderError) as ctx:
                render_markdown_file(REPO_ROOT / "examples" / "sample_long.md", opts)
            self.assertIn("溢出", str(ctx.exception))

    def test_empty_markdown_rejected(self) -> None:
        with tempfile.TemporaryDirectory(prefix="yn_test_empty_") as td:
            opts = RenderOptions(mode="slice", out_dir=Path(td), prefix="empty")
            with self.assertRaises(RenderError):
                render_markdown_text("   \n\n  ", opts)

    def test_original_density_renders_more_pages_than_compact(self) -> None:
        with tempfile.TemporaryDirectory(prefix="yn_test_density_") as td:
            c_res = render_markdown_file(
                REPO_ROOT / "examples" / "sample_long.md",
                RenderOptions(mode="slice", density="compact", out_dir=Path(td), prefix="c"),
            )
            o_res = render_markdown_file(
                REPO_ROOT / "examples" / "sample_long.md",
                RenderOptions(mode="slice", density="original", out_dir=Path(td), prefix="o"),
            )
            self.assertGreater(o_res["page_count"], c_res["page_count"])


if __name__ == "__main__":
    unittest.main()
