"""Cover exports use the original page and a single width."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from yuanfou_note.renderer import RenderOptions, RenderError, render_markdown_text


class TestCovers(unittest.TestCase):
    def test_second_page_only_and_ratios(self):
        raw = "# 不取首页\n\n" + "\n".join(f"第{i}行 **文字**" for i in range(18))
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)
            style = folder / "custom.json"
            style.write_text(json.dumps({"custom": {"paper": "#faf6ee", "padding": 76}}))
            def render(**kwargs):
                result = render_markdown_text(raw, RenderOptions(
                    out_dir=folder, keep_tmp=True, size="750x1000", author="", avatar="none", **kwargs))
                work = Path(result["workdir"])
                self.addCleanup(shutil.rmtree, work)
                return result, json.loads((work / "trace.json").read_text())
            _, pages = render()
            result, trace = render(mode="cover", cover_page=2, cover_style=style,
                                   covers="3:4,4:3,1:1,9:16,16:9,2.35:1,1:1")
            self.assertEqual([o["height"] for o in result["outputs"]], [1000,563,750,1334,422,320])
            expected = "".join(row["text"] for row in pages[1])
            for o, rows in zip(result["outputs"],trace,strict=True):
                self.assertEqual(o["width"],750)
                self.assertTrue(Path(o["path"]).is_file())
                self.assertEqual("".join(row["text"] for row in rows),expected)

    def test_reject_invalid_batch(self):
        with tempfile.TemporaryDirectory() as td:
            for kwargs in (dict(covers="1:1,400x500"),dict(covers=""),dict(cover_page=0),
                           dict(cover_page=5),dict(format="pdf"),dict(size="4200x5600")):
                with self.assertRaises(RenderError):
                    render_markdown_text("封面", RenderOptions(out_dir=Path(td), mode="cover",
                                                          author="", avatar="none", **kwargs))
            self.assertFalse(list(Path(td).iterdir()))
