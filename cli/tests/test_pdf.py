import tempfile
import unittest
from pathlib import Path

from yuanfou_note.renderer import RenderOptions, RenderError, render_markdown_text


class TestPDF(unittest.TestCase):
    def test_format_and_credit(self):
        with tempfile.TemporaryDirectory() as td:
            for kwargs in (dict(format='pdf', mode='long'), dict(pdf_credit=True), dict(format='txt')):
                with self.assertRaises(RenderError):
                    render_markdown_text('正文', RenderOptions(out_dir=Path(td), **kwargs))
            self.assertEqual(list(Path(td).iterdir()), [])

    def test_navigation(self):
        with tempfile.TemporaryDirectory() as td:
            raw = ('# 手册\n\n1. [读后文](#末%20章)\n2. [[#末 章|末尾]]\n- [缺项](#缺)\n'
                   '- [重复](#重复)\n\n## 重复\n## 重复\n' + '正文。' * 500 +
                   '\n## 末 章\n#### 子节\n\n```\n# ignore\n```')
            for credit in (False, True):
                opts = RenderOptions(out_dir=Path(td), format='pdf', pdf_credit=credit,
                                     avatar='none', prefix='book')
                result = render_markdown_text(raw, opts)
                self.assertGreater(result['page_count'], 1)
                self.assertEqual(len(result['outputs']), 1)
                self.assertEqual(result['bookmarks'], 5)
                self.assertEqual(result['internal_links'], 2)
                path = Path(td) / 'book.pdf'
                self.assertEqual(list(Path(td).iterdir()), [path])
                pdf = path.read_bytes()
                self.assertTrue(pdf.startswith(b'%PDF-1.7'))
                self.assertEqual(pdf.count(b'/Subtype /Image'), result['page_count'])
                self.assertEqual(pdf.count(b'/S /URI'), int(credit))
                self.assertEqual(pdf.count(b'/Subtype /Link'), 2 + int(credit))
                self.assertTrue(pdf.endswith(b'%%EOF\n'))
