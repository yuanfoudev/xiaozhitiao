<p align="center"><img src="docs/crane.png" alt="Paper crane" width="88"></p>
<h2 align="center">Xiaozhitiao · 小纸条</h2>
<p align="center">English · <a href="./README.zh-CN.md">简体中文</a></p>
<p align="center">Fold your words into little notes.</p>
<p align="center"><a href="https://xiaozhitiao.happyfou.com/en/">Website</a> · <a href="#mobile">Xiaohongshu</a> · <a href="#macos">macOS CLI</a> · <a href="#obsidian">Obsidian</a> · <a href="https://happyfou.com/en/posts/xiaohongshu-minitool-from-0-to-1/">Build story</a> · <a href="LICENSE">MIT</a></p>

Turn text into image cards on your phone. On the desktop, use the macOS CLI or the Obsidian plugin to turn a Markdown note into images or a single bookmarked PDF. Everything renders locally.

![The same essay in five mobile styles](docs/themes.png)

## Mobile

Open 小纸条 in Xiaohongshu, paste your text and pick a style. Add an avatar, nickname and short bio if you like. Swipe through the cards, then save them to Photos or open the post editor. You can switch styles and adjust text size in the preview. Turn on 发笔记带正文 to carry your text into the post editor. The title is prefilled too, and both stay editable before you post. You can save all cards, but must reduce the set to 18 or fewer to open the post editor.

| Paste text and choose the note style | Review page one | Swipe to page two |
|:---:|:---:|:---:|
| ![Input](docs/article.png) | ![First card](docs/preview_1.png) | ![Second card](docs/preview_2.png) |

Try [A Saturday Walk by the River](fixtures/sample_long.md), the Chinese essay shown above. Keep the `# `, `## `, `> ` and `- ` markers for headings, subheadings, quotes and lists.

## macOS

The CLI renders the same essay as three cards. Click a card to view it at full size.

<p align="center">
  <a href="docs/walk_01.png"><img width="32%" src="docs/walk_01.png" alt="Bridge and bookshop"></a>
  <a href="docs/walk_02.png"><img width="32%" src="docs/walk_02.png" alt="Second page"></a>
  <a href="docs/walk_03.png"><img width="32%" src="docs/walk_03.png" alt="Last page"></a>
</p>

Requires macOS and Google Chrome (Edge, Chromium and EgoLite also work). Tested on Apple silicon. Intel Macs are untested. Install the command, then point it at your own Markdown file.

```sh
brew install yuanfoudev/tap/xiaozhitiao
xiaozhitiao note.md --out-dir out --prefix walk
```

Pick a style with `--theme`: `paper`, `notes`, `dark`, `gradient`, `onyx` or `teal`. Run `xiaozhitiao help` to see every option.

Start with `out/walk_01.png`. Cards default to 1080 × 1440 pixels. Line and page breaks use measured text widths. For a single long image, run the following command.

```sh
xiaozhitiao note.md --mode long --out-dir out --prefix letter
```

### Export Markdown as a PDF

To share the same essay as a single file, run this command.

```sh
xiaozhitiao note.md --format pdf --out-dir out --prefix booklet
```

Open `out/booklet.pdf`. Headings (H1–H6) become bookmarks. Standalone links to unique headings in the same document remain clickable. The PDF uses paginated cards as images without a searchable text layer. PNG remains the default. Add `--pdf-credit` to include a project link on the last page.

The CLI also supports inline images, author subtitles and closing signatures. Exporting a note or copying a selection in Obsidian can request embedded remote images. The CLI loads them only with `--remote-images` (Node.js 20+). Only render trusted notes. See the [desktop guide](cli/README.md).

## Obsidian

https://github.com/user-attachments/assets/262bce3a-3b74-4ac4-97c7-cca67fbac28e

In Obsidian Desktop, right-click a selection and choose `Copy selection as image` to paste it into a chat. Choose `Export selection as PDF…` to save just the selected passages.

For a complete note, click the paper crane, switch to `Pages`, set `File format` to PDF and click `Save PDF`. Whole notes include heading bookmarks. Selections omit document navigation.

[Installation and usage](https://github.com/yuanfoudev/obsidian-xiaozhitiao) · [Download the plugin](https://github.com/yuanfoudev/obsidian-xiaozhitiao/releases/latest)

## Preview the mobile interface locally

Start a static server from the repository root.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open the [development page](http://127.0.0.1:8000/dev/index.dev.html) in mobile view. The screenshots come from this page. Saving, posting and tipping are simulated.

## Development and testing

The mobile tool and CLI share [line wrapping and pagination](src/layout.js), [Canvas measurement and rendering](src/engine.js), [themes](src/themes.js) and [Noto Serif SC fonts](src/assets/fonts/). [Editing, preview and posting](src/app.js) stay on mobile. On macOS, Python reads local files, runs the same engine in Chrome or EgoLite, validates the PNGs and writes them to disk.

For comparisons, match the text, byline, avatar, canvas size and note settings. [Desktop extensions](cli/desktop.js) such as subtitles, signatures, images and rich text affect layout and are excluded from the mobile ZIP.

```sh
(cd cli && python3 -m unittest discover -s tests)
bash scripts/check.sh
node scripts/review.mjs --desktop
```

The last command checks five themes and compares matching note PNGs across platforms. Omit `--desktop` for mobile only.

Testing and packaging require Node.js 22.4+, Bash and zip. Building recreates `dist/` and overwrites `xiaozhitiao.zip` with mobile runtime files only. Browser tests also require EgoLite and unzip. Set `EGO_LITE_PATH` for a nonstandard installation. Screenshots go to `_review/`.

## License

Original code is licensed under [MIT](LICENSE). Font subsets retain SIL OFL 1.1. See [third-party notices](THIRD_PARTY_NOTICES.md). This independent project is unaffiliated with Xiaohongshu.

## Support the project

If Xiaozhitiao saves you time, [star the project](https://github.com/yuanfoudev/xiaozhitiao). I share tools I use at work and at home. [Follow me on GitHub](https://github.com/yuanfoudev).
