"""小纸条自动化测试（含协议锚 YUANFOU-NOTE-SLICE-001 反向拦截力验证）。"""

from __future__ import annotations

import os
import json
import shutil
from unittest.mock import patch
import tempfile
import unittest
from pathlib import Path

from yuanfou_note.markdown_parser import parse_frontmatter, parse_markdown
from yuanfou_note.renderer import (
    AVATAR_PRESETS,
    EGO_LITE_PATH,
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

    def test_shared_serif(self) -> None:
        from yuanfou_note.renderer import _build_job
        job = _build_job({"title": "</script><h1>123</h1>"}, [])
        for face in ("Medium", "Bold"):
            asset = REPO_ROOT.parent / "src" / "assets" / "fonts" / f"NotoSerifSC-{face}.subset.woff2"
            self.assertTrue(asset.is_file())
            self.assertIn(asset.as_uri(), job)
        for path in ("src/themes.js", "src/layout.js", "src/engine.js", "cli/blocks.js", "cli/desktop.js"):
            self.assertIn((REPO_ROOT.parent / path).as_uri(), job)
        self.assertNotIn("</script><h1>123", job)

    def test_metadata_and_local_paths(self):
        from yuanfou_note.renderer import _prepare_assets_and_blocks
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            art = REPO_ROOT.parent / "fixtures" / "refs" / "mock_avatar.jpg"
            shutil.copyfile(art, base / "图片.jpg")
            sample = "---\nauthor: 稿件作者\nsubtitle: 稿件副题\nfooter: 完\n---\n# 开头\n\n![图注](图片.jpg)"
            doc = parse_markdown(sample, base)
            opts = RenderOptions(author="自定", title="另起标题", avatar="none")
            config, payload = _prepare_assets_and_blocks(doc, opts, base)
            self.assertEqual(config["author"], "自定")
            self.assertEqual(config["subtitle"], "稿件副题")
            self.assertEqual(config["footer"], "完")
            self.assertEqual(config["title"], "另起标题")
            self.assertEqual(payload[0]["raw_text"], "开头")
            self.assertEqual(payload[-1]["alt"], "图注")
            self.assertEqual((base / payload[-1]["src"]).read_bytes(), art.read_bytes())
            config, payload = _prepare_assets_and_blocks(doc, RenderOptions(avatar="none"), base)
            self.assertEqual(config["author"], "稿件作者")
            self.assertEqual(config["title"], "开头")
            self.assertEqual(len(payload), 1)
            with patch("yuanfou_note.renderer.subprocess.run") as request:
                config, payload = _prepare_assets_and_blocks(
                    parse_markdown("![图](https://example.com/ref.jpg?signature=secret)"),
                    RenderOptions(avatar="none", remote_images=False), base)
                request.assert_not_called()
                self.assertEqual(config["remote"], {})
                self.assertEqual(payload[0]["remote"], 0)
                self.assertNotIn("secret", str(payload))

    def test_remote_urls_only_from_visible_standalone_images(self):
        from yuanfou_note.renderer import _prepare_assets_and_blocks
        text = """---
logo: ![](https://private.example.org/a)
---
~~~
![](https://private.example.org/b)
~~~
<!--
![](https://private.example.org/c)
-->
%%
![](https://private.example.org/d)
%%
[link](https://private.example.org/e)
https://private.example.org/f
![](https://cdn.example.org/a(1)?s=x%2Fy)
![again](https://cdn.example.org/a(1)?s=x%2Fy)
"""
        with tempfile.TemporaryDirectory() as td, patch("yuanfou_note.renderer.subprocess.run") as request:
            request.return_value.stdout = "[null]"
            config, payload = _prepare_assets_and_blocks(
                parse_markdown(text), RenderOptions(avatar="none", remote_images=True), Path(td))
            request.assert_called_once()
            self.assertEqual(json.loads(request.call_args.kwargs["input"]), ["https://cdn.example.org/a(1)?s=x%2Fy"])
            self.assertNotIn("s=x%2Fy", str(payload))
            self.assertEqual([i["remote"] for i in payload if "remote" in i], [0, 0])

    def test_missing_egolite_writes_nothing(self):
        with tempfile.TemporaryDirectory() as td:
            options = RenderOptions(ego_lite_path=str(Path(td) / "missing"), out_dir=Path(td))
            with self.assertRaisesRegex(RenderError, "找不到浏览器.*Google Chrome"):
                render_markdown_text("测试", options)
            self.assertEqual(list(Path(td).iterdir()), [])

    def test_failed_delivery_rolls_back(self):
        from yuanfou_note.renderer import _deliver
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            (out / "a.png").write_bytes(b"previous")
            replace = os.replace
            def fail_second(src, dst):
                if Path(dst) == out / "b.png":
                    raise OSError("disk full")
                return replace(src, dst)
            with patch("os.replace", side_effect=fail_second), self.assertRaises(OSError):
                _deliver(out, [("a.png", b"first"), ("b.png", b"second")])
            self.assertEqual((out / "a.png").read_bytes(), b"previous")
            self.assertEqual(list(out.iterdir()), [out / "a.png"])

    def test_broken_second_page_writes_nothing(self):
        import base64
        from yuanfou_note.renderer import _validate_pages
        header = "data:image/png;base64,"
        png = (REPO_ROOT.parent / "docs" / "crane.png").read_bytes()
        data = {"images": [header + base64.b64encode(png).decode(), header + "YWJj"],
                "trace": [[{}], [{}]], "page_last_kinds": ["p", "p"]}
        with self.assertRaisesRegex(RenderError, "第 2 页"):
            _validate_pages(data, RenderOptions(size="512x512"))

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
        with patch.dict(AVATAR_PRESETS, {"demo": Path("demo.jpg")}):
            self.assertEqual(resolve_avatar_spec("demo"), Path("demo.jpg"))
        self.assertEqual(resolve_avatar_spec("local.jpg"), Path("local.jpg"))
        self.assertIsNone(resolve_avatar_spec("none"))


@unittest.skipUnless(os.path.isfile(EGO_LITE_PATH), "未安装可用的浏览器")
class TestEgoLiteRenderer(unittest.TestCase):
    def test_trace_and_single_browser_invocation(self):
        with tempfile.TemporaryDirectory() as td:
            options = RenderOptions(out_dir=Path(td), author="", avatar="none", keep_tmp=True)
            from yuanfou_note.renderer import _run_ego_lite
            with patch("yuanfou_note.renderer._run_ego_lite", wraps=_run_ego_lite) as run:
                result = render_markdown_text("# 示例\n\n" + "测试分页。" * 130, options)
            work = Path(result["workdir"])
            self.addCleanup(shutil.rmtree, work)
            self.assertEqual(run.call_count, 1)
            trace = json.loads((work / "trace.json").read_text())
            self.assertGreater(len(trace), 1)
            self.assertEqual(len(trace), result["page_count"])

    def test_inline_spaces_before_punctuation(self):
        with tempfile.TemporaryDirectory() as td:
            opts = RenderOptions(out_dir=Path(td), avatar="none", keep_tmp=True)
            raw = "请看 **注意** ，后文。" * 60
            result = render_markdown_text(raw, opts)
            work = Path(result["workdir"])
            self.addCleanup(shutil.rmtree, work)
            pages = json.loads((work / "trace.json").read_text())
            lines = [row["text"] for page in pages for row in page]
            self.assertEqual("".join(lines).replace(" ", ""), raw.replace("**","").replace(" ",""))
            self.assertTrue(all(not s.startswith("，") for s in lines))

    def test_extended_content_and_footer(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            doc = ("# 周末\n\n### 书店\n\n![图注](refs/mock_avatar.jpg)\n\n"
                   "1. **春天**到了\n2. `A+B`\n\n```\n    A␣ B   \n```\n\n" + "读书。" * 180)
            opts = RenderOptions(out_dir=out, subtitle="周末", footer="完", keep_tmp=True, avatar="none")
            result = render_markdown_text(doc, opts, REPO_ROOT.parent / "fixtures")
            work = Path(result["workdir"])
            self.addCleanup(shutil.rmtree, work)
            pages = json.loads((work / "trace.json").read_text())
            rows = [line for page in pages for line in page]
            self.assertEqual([r["text"] for r in rows if r["kind"] == "image"], ["图注"])
            self.assertEqual([r["text"] for r in rows if r["kind"] == "code"], ["    A␣ B   "])
            self.assertEqual([r["text"] for r in rows if r["kind"] == "ol_item"], ["1. 春天到了", "2. A+B"])
            self.assertEqual("".join(r["text"] for r in rows if r["kind"] == "body"), "读书。" * 180)
            self.assertGreater(len(pages[-1]), 1)
            self.assertEqual(pages[-1][-1]["text"], "完")

    def test_bad_image_and_font_stop_delivery(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "out"
            opts = RenderOptions(out_dir=out, avatar="none")
            (Path(td) / "bad.png").write_bytes(b"broken")
            with self.assertRaises(RenderError):
                render_markdown_text("第一段\n\n![图](bad.png)", opts, Path(td))
            with patch("yuanfou_note.theme.FONT_DIR", Path(td)), self.assertRaises(RenderError):
                render_markdown_text("第一段", opts)
            self.assertEqual(list(out.glob("*.png")), [])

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
