<p align="center"><img src="docs/crane.png" alt="折纸鹤" width="88"></p>
<h2 align="center">小纸条 · Xiaozhitiao</h2>
<p align="center">写下的话，折成小纸条。</p>
<p align="center"><a href="#手机上做图">小红书小工具</a> · <a href="#电脑上做图">macOS 命令行</a> · <a href="https://happyfou.com/posts/xiaohongshu-minitool-from-0-to-1/">开发手记</a> · <a href="LICENSE">MIT</a></p>

把文字排成一组 3:4 的 PNG 图卡。手机上粘贴文字、选风格，电脑上直接渲染 Markdown 文件。两端都在本地排版，无需自建服务。

![同一篇随笔在便签、备忘录、深色、渐变、黑曜五种手机模板下的首页](docs/themes.png)

## 手机上做图

在小红书「小纸条」里粘贴文字，选一种风格，按需添加昵称和头像。生成后左右滑动检查分页，再保存到相册或打开笔记发布页。长文超过 18 张时，请先保存全部图片，当前版本的发布入口只会带入前 18 张。

| 粘贴文字，选便签 | 查看第一张 | 滑到第二张 |
|:---:|:---:|:---:|
| ![输入示例](docs/article.png) | ![首图](docs/preview_1.png) | ![第二张图卡](docs/preview_2.png) |

上图用的是[《周六去河边散步》](fixtures/sample_long.md)。把原文里的 `# `、`## `、`> ` 和 `- ` 一起复制，标题、小标题、引用和列表就会各自排版。

## 电脑上做图

同一篇随笔，在 macOS 上用命令行生成三张青墨风格的图卡。点击图片查看原尺寸。

<p align="center">
  <a href="docs/walk_01.png"><img width="32%" src="docs/walk_01.png" alt="桥边与旧书店"></a>
  <a href="docs/walk_02.png"><img width="32%" src="docs/walk_02.png" alt="散步随笔第二页"></a>
  <a href="docs/walk_03.png"><img width="32%" src="docs/walk_03.png" alt="散步随笔末页"></a>
</p>

需要 Python 3.10+、Google Chrome 和 macOS 自带的 `sips`。无需安装 Python 第三方包。

```sh
git clone https://github.com/yuanfoudev/xiaozhitiao.git
cd xiaozhitiao
python3 cli/render.py fixtures/sample_long.md --out-dir out --prefix walk
```

从 `out/walk_01.png` 开始查看。默认每张 1080 × 1440，浏览器先测量实际行高再分页。只想导出一张长图，可以这样做。

```sh
python3 cli/render.py cli/examples/sample_short.md --mode long --out-dir out --prefix letter
```

命令行还支持正文插图、作者副标题和末页落款。只渲染可信的本地文稿，详见[桌面使用说明](cli/README.md)。

## 本地预览手机界面

在仓库根目录启动静态服务器。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

打开[开发页](http://127.0.0.1:8000/dev/index.dev.html)，用浏览器的手机视图体验。截图取自这个页面。保存、发笔记和赞赏使用模拟接口，不会触发真实操作。

## 开发与验证

手机端的[五套主题](src/themes.js)、[分页逻辑](src/layout.js)和[画布渲染](src/app.js)使用 JavaScript。桌面端的[排版引擎](cli/yuanfou_note/)使用 Python 调用 Chrome。两端共用示例文章，字体和版心不同，分页位置也会不同。

```sh
(cd cli && python3 -m unittest discover -s tests)
bash scripts/check.sh
node scripts/review.mjs
```

小工具测试与打包需要 Node.js 22.4+、Bash 和 zip。构建会重建 `dist/` 并覆盖 `xhs-card-minitool.zip`，包内仅含手机端运行文件。浏览器回归另需 Chrome 与 unzip，非默认安装位置可设置 `CHROME_PATH`。截图输出至 `_review/`。

## 许可

原创代码采用 [MIT](LICENSE)。随附的字体子集沿用 SIL OFL 1.1，详见[第三方声明](THIRD_PARTY_NOTICES.md)。本项目由个人开发，与小红书官方无隶属关系。
