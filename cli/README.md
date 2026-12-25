## 小纸条 · 桌面命令行

将 Markdown 导出为分页 PDF、一组 3:4 图卡或一张连续长图。Python 处理输入、个人配置和图片交付，浏览器在后台加载手机端共用的 Canvas 引擎完成断行、分页和绘制，不会打开窗口。默认使用便签样式。

### 安装

需要 macOS，以及 Chrome、Edge、Chromium、EgoLite 中的任意一个浏览器。已在 M 系列芯片的 Mac 上验证，Intel 芯片未验证。用 Homebrew 安装：

```sh
brew install yuanfoudev/tap/xiaozhitiao
xiaozhitiao 文章.md --theme 备忘录
```

输入 `xiaozhitiao help` 查看全部参数（英文）。

也可以直接运行仓库代码，需要 Python 3.10 或更高版本，无需第三方包。下文的 `python3 cli/render.py` 都可以换成 `xiaozhitiao`。

程序在应用程序目录里依次查找 EgoLite、Chrome、Edge 和 Chromium，用找到的第一个，与系统默认浏览器无关。Safari 和 Firefox 不能用来出图。装在别处时，用环境变量 `EGO_LITE_PATH` 指定可执行文件。每次运行都使用临时浏览器资料，不读取你的登录信息和浏览记录。

运行仓库代码时，请保留 `src/` 和 `cli/` 目录。命令行与手机端共用 `src/assets/fonts/` 中的 Noto Serif SC，正文、引用和昵称用 Medium，标题用 Bold。子集缺字时由系统字体补齐，字体文件缺失或损坏时停止出图。

### 渲染示例

以下命令在仓库根目录执行。

```sh
python3 cli/render.py fixtures/sample_long.md --out-dir out --prefix walk
python3 cli/render.py cli/examples/sample_short.md --mode long --out-dir out --prefix letter
```

打开 `out/walk_01.png` 查看第一张，后续页按序编号。第二条命令生成 `out/letter_long.png`。命令行会打印 JSON，列出实际页数、文件路径和像素尺寸。重新使用相同前缀会覆盖同名图片，旧的多余页不会自动删除。

桌面端一次渲染整篇文章，不受小红书单次发布张数限制。全部 PNG 通过完整性和尺寸检查后，程序才向输出目录交付。若长图超过单边 32767 像素或总计 1 亿像素，请改用默认分页模式。

### 选择样式

```sh
python3 cli/render.py fixtures/sample_long.md --theme dark --out-dir out --prefix walk
```

| `--theme` | 中文名 | 说明 |
|---|---|---|
| `paper` | 便签 | 默认样式 |
| `notes` | 备忘录 | |
| `dark` | 深色 | |
| `gradient` | 渐变 | |
| `onyx` | 黑曜 | |
| `teal` | 青墨 | 仅命令行提供，0.2.0 之前的公开版默认样式 |

中英文名都可以用。分页、长图、封面和 PDF 均支持全部样式。备忘录、深色、渐变和黑曜把署名放在页脚。`--density original` 和 `--cover-style` 只能和便签、青墨一起用。

### 用一张切片生成多种比例的封面

```sh
python3 cli/render.py cli/examples/sample_short.md --mode cover --covers 1:1,3:4,16:9 --out-dir out --prefix letter
```

默认取分页的第 1 张。用 `--cover-page 2` 指定第 2 张。可选比例为 `1:1`、`3:4`、`4:3`、`9:16`、`16:9` 和 `2.35:1`，默认生成 `1:1,3:4,2.35:1`。每种比例只出一张 PNG，共用 `--size` 的宽度。原始宽高决定如何分页，封面高度按比例向上取整。文件名包含来源页和比例，例如 `letter_cover_01_16x9.png`。

沿用当前 CLI 版式与署名。也可传 `--cover-style style.json` 指定样式，文件只需填写想调整的字段。可直接传 Obsidian 插件的设置 JSON，仅读取其中的 `custom` 样式，不会自动查找笔记库或读取作者资料作为署名。

```json
{"paper":"#F4EEE1","ink":"#17493A","font":"serif","fontSize":48,"lineHeight":1.6,"padding":88}
```

字体可用 `serif`、`sans`、`classic` 或 `pingfang`。样式仅应用于封面，不改变取页范围。某个比例放不下时会提示并停止整批输出，可去掉该比例或换一页。原有 `--remote-images` 规则仍然适用。

### PDF 合册

```sh
python3 cli/render.py fixtures/sample_long.md --format pdf --out-dir out --prefix booklet --avatar none --author ""
```

默认输出仍为 PNG。选择 PDF 时，只生成 `out/booklet.pdf`，同名文件沿用原交付规则覆盖。此格式仅支持分页，不能与 `--mode long` 同用。可选 `--pdf-credit` 在末页添加指向小纸条主仓的署名，默认关闭。它与个人头像、作者名和落款相互独立。

PDF 正文为图片，不含可搜索的文字层。根据一到六级标题生成书签，独立行或列表项中的 `[目录项](#标题)`、`[[#标题|目录项]]` 只跳到唯一匹配的同篇标题，不插入目录页。CLI 使用自己的便签版式，不读取 Obsidian 的自定义样式、页码或偏好。合册代码在 `src/pdf.js`，仅桌面端使用。

命令返回的 JSON 中，`outputs[0].path` 是 PDF 路径，`page_count`、`bookmarks`、`internal_links` 分别为实际页数、书签数和内部链接区域数。处理长文时，浏览器和 Python 之间仍需传递整份文件。

### 纸张与署名

| 参数 | 用途 |
|---|---|
| `--mode slice` | 默认按 3:4 分页。改为 `long` 时根据正文调整高度 |
| `--size 1080x1440` | 默认尺寸，也可用 `750x1000`、`1125x1500` 或自定义宽高 |
| `--density original` | 较大字号和竖排页头。默认 `compact` 使用横排页头 |
| `--author`、`--subtitle` | 署名及副标题。默认署名为「小纸条」 |
| `--avatar` | 默认无头像。传入本地图片路径或用 `none` 强制隐藏 |
| `--title`、`--footer` | 首图标题及末页落款。未指定标题时将首个一级标题提升到首图 |

未提供副标题和落款时不预留相应空间。支持本地图片及图注、引用、列表、三级标题、粗体、斜体、链接文字和代码。桌面端的输入语法比手机端丰富，相同文本中的 Markdown 标记可能产生不同结果。

也可以把这段放在 Markdown 开头，每行一个字段。

```markdown
---
author: 河边散步的人
subtitle: 周末手记
footer: 下周再来
---

# 周六去河边散步
```

只处理可信的 Markdown。正文插图相对于 Markdown 文件解析，头像路径相对于运行命令的目录解析。默认只使用本地文件。请检查文章中的图片和署名，确保它们适合出现在输出中。

### 网络图片

用 `python3 cli/render.py article.md --remote-images` 允许本次加载独占一行的 Markdown 图片，例如 `![说明](https://cdn.example.com/photo?w=800)`。网络图片功能需要 PATH 中可用的 Node.js 20 或更高版本。支持公网 HTTP(S) 直链返回的 PNG、JPEG 和静态 WebP。普通链接、裸网址、分享页和登录页不转为图片。

站点和跳转目标能收到 IP 与图片请求（含查询参数），HTTP 为明文。不会发送登录 Cookie。网络图片进入本次临时渲染页面，任务结束后删除该页面，即使使用 `--keep-tmp` 也不保留。不会向笔记目录保存附件。

单张上限 16 MiB、2400 万像素，每次最多请求 64 个不同地址，合计最多 32 MiB、4800 万像素，网络请求总等待时间约 30 秒。未开启、链接失效、缺少 Node.js 或无法获取的网络图片会显示占位符，返回 JSON 包含 `skipped_images` 和 `warning`。

### 本机默认值

公开版默认将图片写入当前目录的 `out/`。Homebrew 安装的版本在 `~/.config/xiaozhitiao/config.json` 配置本机偏好，运行仓库代码时使用 `cli/.private/config.json`。例如：

```json
{
  "out_dir": "~/Pictures/Cards",
  "author": "河边散步的人",
  "avatar": "ink",
  "presets": { "ink": "assets/ink.png" }
}
```

预设路径从配置文件所在目录起算，上例需自行放置 `assets/ink.png`。`cli/.private/` 已加入 Git 忽略规则。署名和头像的优先级依次为命令行、文章头部、本机配置、内置默认值。

### 验证

```sh
(cd cli && python3 -m unittest discover -s tests -v)
```

排查分页时加 `--keep-tmp`，返回 JSON 中的 `workdir` 指向调试目录。`trace.json` 按页记录排版行；目录内可能含原稿、头像和插图，请勿公开，排查完后及时清理。

测试包括实际渲染、超长段落分页、输出尺寸与溢出检查。没有安装上述浏览器时，渲染用例会跳过。
