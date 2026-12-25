"""XZT-CLI-THEME-001 / XZT-CLI-BROWSER-001."""
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from yuanfou_note import renderer, theme
from yuanfou_note.cli import build_parser, main
from yuanfou_note.renderer import RenderError, RenderOptions, render_markdown_text

RICH = "# 标题\n\n正文**粗体**\n\n1. 一\n\n- 二\n\n### 小节\n\n> 引用\n\n```\ncode\n```"


class TestThemeOptions(unittest.TestCase):
    def test_names(self):
        parse = build_parser().parse_args
        self.assertEqual(parse(["a.md"]).theme, "paper")
        for label, name in theme.LABELS.items():
            key = renderer._theme_key(RenderOptions(theme=label))
            self.assertEqual(key, renderer._theme_key(RenderOptions(theme=name)))
        self.assertEqual(set(theme.LABELS.values()), set(theme.THEMES))

    def test_help_is_english(self):
        shown = []
        for argv in ([], ["help"]):
            with patch("sys.stdout", new=io.StringIO()) as out:
                self.assertEqual(main(argv), 0)
            shown.append(out.getvalue())
        self.assertEqual(shown[0], shown[1])
        self.assertIn("xiaozhitiao note.txt --mode long", shown[0])
        self.assertNotRegex(shown[0], r"[\u3000-\u9fff]")

    def test_unsupported_combinations(self):
        for kwargs in (dict(theme="unknown"), dict(theme="dark", density="original"),
                       dict(theme="onyx", mode="cover", cover_style=Path("x.json"))):
            with self.assertRaises(RenderError):
                render_markdown_text("正文", RenderOptions(**kwargs))

    def test_browser_order(self):
        with tempfile.TemporaryDirectory() as td:
            first, second = Path(td, "ego"), Path(td, "chrome")
            second.touch(mode=0o755)
            with patch.object(renderer, "BROWSERS", (str(first), str(second))), patch.dict(os.environ):
                os.environ.pop("EGO_LITE_PATH", None)
                self.assertEqual(renderer.find_browser(), str(second))
                first.touch(mode=0o755)
                self.assertEqual(renderer.find_browser(), str(first))
                os.environ["EGO_LITE_PATH"] = "/custom"
                self.assertEqual(renderer.find_browser(), "/custom")

    def test_browser_stays_isolated(self):
        with patch.object(renderer, "_ensure_ego_lite"), patch.object(renderer.subprocess, "run") as run:
            run.return_value.returncode = 0
            renderer._run_ego_lite("/browser", ["file:///a.html"], user_data_dir=Path("/tmp/p"))
        command = run.call_args.args[0]
        for flag in ("--use-mock-keychain", "--headless=new", "--user-data-dir=/tmp/p"):
            self.assertIn(flag, command)


@unittest.skipUnless(os.path.isfile(renderer.EGO_LITE_PATH), "未安装可用的浏览器")
class TestThemeRendering(unittest.TestCase):
    def test_each_theme_in_every_mode(self):
        with tempfile.TemporaryDirectory() as td:
            seen = set()
            for name in theme.THEMES:
                for kwargs in (dict(), dict(mode="long"), dict(format="pdf"),
                               dict(mode="cover", covers="3:4,1:1")):
                    with self.subTest(theme=name, **kwargs):
                        # The trailing code block has no preset metrics (signature row must survive).
                        result = render_markdown_text(RICH, RenderOptions(
                            out_dir=Path(td), theme=name, author="作者", subtitle="副标", avatar="none", **kwargs))
                        data = Path(result["outputs"][0]["path"]).read_bytes()
                        self.assertNotIn(data, seen)
                        seen.add(data)
