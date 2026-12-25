English · [简体中文](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/README.zh-CN.md) · [Website](https://xiaozhitiao.happyfou.com/en/)

Copy selected passages as an image or export a long note as a bookmarked PDF in Obsidian Desktop. Layout and export run locally.

![The same note in five styles, from light paper to dark glass](./themes.png)

![20-second demo of copying a selection, pasting it into a chat and switching styles in the full-note preview](./demo.gif)

## Share a passage

In editing view, select some text, right-click and choose `Copy selection as image`. Paste into a chat or document. Nothing is saved to disk. If the selection needs checking or is too large for one image, a preview opens first.

### Combine separate passages on Mac

Want to share the question at the start of a meeting note and the decision at the end?

1. Select the question. Scroll down and hold Option (⌥) while dragging over the decision.
2. To remove one selection, hold Option and click inside it. A plain click clears all selections.
3. Right-click inside a selection and choose `Copy selection as image`.

Passages keep their original order. A centered ellipsis marks any visible text skipped between selections.

## Export a PDF

- Whole note. Click the paper crane, switch to `Pages`, choose PDF under `File format`, then click `Save PDF`. Adjust the aspect ratio, style and page numbers in the preview. The cards are saved in order as a single file.
- Selected passages. Select text and right-click `Export selection as PDF…`. You can include several separate selections. These PDFs omit bookmarks and internal navigation.

In a whole note, headings become PDF bookmarks. Standalone entries such as `[label](#heading)` and `[[#heading|label]]` link to a unique heading in the same note. Missing or ambiguous targets stay as text. No extra contents page is inserted.

Pages are images without a searchable text layer. The optional last-page credit links to the project and is off by default.

## Export a whole note

Click the paper crane in the left ribbon or choose `Xiaozhitiao: Export entire note as images or PDF…` from the command palette. This opens the entire note, even when text is selected.

- Start with one long image or choose `Pages` for 3:4, 1:1, 9:16, 4:3, 16:9 or 2.35:1 cards. Copy the current page or save the set as PNG or JPG.
- Pick one of five styles or save your own colors, font, size, line spacing and margins under `Custom`. You can add a byline, avatar, watermark and page numbers.
- Set the output width from 320 to 4096 px. The layout scales from 1080 px, so changing the resolution keeps line breaks intact.

![Full-note preview with a quote, a table and style controls](./preview.png)

### What appears in the image?

- Use six heading levels, `*italics*`, `~~strikethrough~~` and backticks for inline code. Obsidian comments between double percent signs are hidden.
- Write inline math as `$E=mc^2$` or a centered equation as `$$\frac{a}{b}$$`. Common LaTeX math runs locally using Obsidian’s MathJax. Include the dollar signs when selecting a formula. Check the preview for a warning and the original text if conversion fails.
- Use `==highlight==`, `**bold**` or `==**both**==` on one source line. Include both markers when selecting text. Formatting carries across automatic line and page breaks.
- Embed a PNG, JPEG or static WebP from your vault with `![[image.png]]` or `![caption](images/photo.jpg)`. Give each image its own line. It scales to fit one page and keeps its proportions. Width hints are ignored.
- Table headers repeat across pages. Select the header and separator along with the rows. Very wide rows may appear as labeled fields.
- Exporting a note automatically includes public PNG, JPEG and static WebP embeds such as `![Caption](https://cdn.example.com/photo?w=800)`. Select the full embed in editing view. Reading view selections provide text only. Regular links and bare URLs stay as text.
- Unavailable images, images inside tables and unsupported embeds appear as placeholders. Complex equations and HTML may look different. Check the preview before sharing. If a long image exceeds the canvas limit, switch to pages.

## Install on desktop

In Settings → Community plugins → Browse, search for `Xiaozhitiao`, then install and enable it. In Settings → Hotkeys, search for the same name to assign a shortcut.

For manual installation, download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/yuanfoudev/obsidian-xiaozhitiao/releases/latest). Put them in `<vault>/.obsidian/plugins/xiaozhitiao/`, reload Obsidian and enable the plugin. Keep your existing `data.json` when updating.

## Where your data goes

When you preview, export or copy a selection, the plugin reuses readable images in the current note when possible. It may request HTTP(S) images in the exported content again and follow redirects. Hosts receive your IP and image requests including query parameters. HTTP is unencrypted. No login cookies are sent. The plugin leaves the note and attachment folder untouched. Only export trusted notes.

Use direct image links. No provider setup is needed. Sharing and login pages are unsupported. Each image is limited to 16 MiB and 24 megapixels, with a 32 MiB download budget and about 30 seconds for network requests per export. Blocked, expired or unsupported images may appear as placeholders.

Rendering runs locally. The plugin does not upload your notes. Each export gets a subfolder in `~/Downloads/小纸条/`. If you choose a custom folder, files go directly there, even outside the vault. The path stays on this device.

Your optional byline, resized avatar and watermark are stored in the vault and may sync with it. Review sensitive content before sharing.

## Help improve Xiaozhitiao

Did a passage come out differently than you expected? [Share an idea or report a problem](https://github.com/yuanfoudev/obsidian-xiaozhitiao/issues) with a short, anonymized Markdown example and the result you wanted. We welcome [pull requests](https://github.com/yuanfoudev/obsidian-xiaozhitiao/pulls) for rendering fixes, test cases, documentation and translations. [Read the contribution guide](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/CONTRIBUTING.md).

[Star on GitHub](https://github.com/yuanfoudev/obsidian-xiaozhitiao) · [Follow @yuanfoudev](https://github.com/yuanfoudev)
