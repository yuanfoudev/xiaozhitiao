<p align="center"><img src="docs/crane.png" alt="折纸鹤" width="88"></p>
<h2 align="center">小纸条 · Xiaozhitiao</h2>
<p align="center"><a href="./README.md">English</a> · 简体中文</p>
<p align="center">写下的话，折成小纸条。</p>
<p align="center"><a href="https://xiaozhitiao.happyfou.com/">官网</a> · <a href="#手机上做图">小红书小工具</a> · <a href="#电脑上做图">macOS 命令行</a> · <a href="#obsidian">Obsidian</a> · <a href="https://happyfou.com/posts/xiaohongshu-minitool-from-0-to-1/">开发手记</a> · <a href="LICENSE">MIT</a></p>

小纸条把文字排成图卡。手机上粘贴文字即可出图。用 macOS 命令行或 Obsidian 桌面插件，还能把整篇 Markdown 笔记排成一本带书签的 PDF。排版和导出都在本机完成。

![同一篇随笔在便签、备忘录、深色、渐变、黑曜五种手机模板下的首页](docs/themes.png)

## 手机上做图

在小红书「小纸条」里粘贴文字，选一种风格，按需添加头像、昵称和签名。生成后左右滑动检查分页，再保存到相册或打开笔记发布页。预览时可以直接换风格、调字号。打开「发笔记带正文」，正文会一起带进发布页，标题也会预填，发布前都能修改。超过 18 张时仍能保存全部，调整到 18 张以内才能打开发布页。

| 粘贴文字，选便签 | 查看第一张 | 滑到第二张 |
|:---:|:---:|:---:|
| ![输入示例](docs/article.png) | ![首图](docs/preview_1.png) | ![第二张图卡](docs/preview_2.png) |

上图用的是[《周六去河边散步》](fixtures/sample_long.md)。把原文里的 `# `、`## `、`> ` 和 `- ` 一起复制，标题、小标题、引用和列表就会各自排版。

## 电脑上做图

同一篇随笔，在 macOS 上用命令行生成三张图卡。点击图片查看原尺寸。

<p align="center">
  <a href="docs/walk_01.png"><img width="32%" src="docs/walk_01.png" alt="桥边与旧书店"></a>
  <a href="docs/walk_02.png"><img width="32%" src="docs/walk_02.png" alt="散步随笔第二页"></a>
  <a href="docs/walk_03.png"><img width="32%" src="docs/walk_03.png" alt="散步随笔末页"></a>
</p>

需要 macOS 和 Google Chrome（Edge、Chromium、EgoLite 也可以）。已在 M 系列芯片的 Mac 上验证，Intel 芯片未验证。安装后换成你自己的 Markdown 文件：

```sh
brew install yuanfoudev/tap/xiaozhitiao
xiaozhitiao 文章.md --out-dir out --prefix walk
```

加上 `--theme` 可以换样式：便签、备忘录、深色、渐变、黑曜、青墨。例如 `--theme 备忘录`。输入 `xiaozhitiao help` 查看全部参数（英文）。

从 `out/walk_01.png` 开始查看。默认每张 1080 × 1440，按画布上的实际文字宽度断行、分页。只想导出一张长图，可以这样做。

```sh
xiaozhitiao 文章.md --mode long --out-dir out --prefix letter
```

### 把 Markdown 导出为 PDF

把同一篇文章按阅读顺序合成一份 PDF，直接发给读者。

```sh
xiaozhitiao 文章.md --format pdf --out-dir out --prefix booklet
```

打开 `out/booklet.pdf`。一到六级标题会生成书签，独立成行且能唯一定位的文内目录链接可以跳转。PDF 沿用分页版式，正文是图片，没有可搜索的文字层。默认仍然导出 PNG。需要在 PDF 末页注明制作工具时，加上 `--pdf-credit`。

命令行还支持正文插图、作者副标题和末页落款。OB 导出或复制选段时会尝试加载嵌入的网络图片。命令行默认离线，加 `--remote-images` 可加载网络图片（需要 Node.js 20+）。只渲染可信文稿，详见[桌面使用说明](cli/README.md)。

## Obsidian

https://github.com/user-attachments/assets/262bce3a-3b74-4ac4-97c7-cca67fbac28e

在 Obsidian 桌面版选中文字，右键选择「导出选中内容为图片」，即可粘贴到聊天窗口。也可以选择「导出选中内容为 PDF…」，只保存选中的段落。

导出整篇笔记时，点击纸鹤，切换到「分页」，将「文件格式」设为 PDF，点击「保存 PDF」。整篇导出保留标题书签，选区导出不带整篇导航。

[中文安装与使用说明](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/README.zh-CN.md) · [下载插件](https://github.com/yuanfoudev/obsidian-xiaozhitiao/releases/latest)

## 本地预览手机界面

在仓库根目录启动静态服务器。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

打开[开发页](http://127.0.0.1:8000/dev/index.dev.html)，用浏览器的手机视图体验。截图取自这个页面。保存、发笔记和赞赏使用模拟接口，不会触发真实操作。

## 开发与验证

小红书小工具和桌面命令行共用[断行和分页](src/layout.js)、[Canvas 测量与绘制](src/engine.js)、[模板](src/themes.js)和 [Noto Serif SC 字体](src/assets/fonts/)。手机端的[编辑、预览与发布](src/app.js)留在小工具里。PC 端由 Python 读取文稿和本地素材，通过 Chrome 或 EgoLite 调用同一个引擎，最后校验并写出 PNG。

对比两端时，请使用同一份文字、署名、头像、画布尺寸和便签配置。副标题、落款、插图和富文本等[桌面扩展](cli/desktop.js)会改变可用版面，相关代码不随手机 ZIP 分发。

```sh
(cd cli && python3 -m unittest discover -s tests)
bash scripts/check.sh
node scripts/review.mjs --desktop  # 五主题回归并比对同款便签的两端 PNG，省略 --desktop 可仅测手机端
```

小工具测试与打包需要 Node.js 22.4+、Bash 和 zip。构建会重建 `dist/` 并覆盖 `xiaozhitiao.zip`，包内仅含手机端运行文件。浏览器回归另需 EgoLite 与 unzip，非默认安装位置可设置 `EGO_LITE_PATH`。截图输出至 `_review/`。

## 许可

原创代码采用 [MIT](LICENSE)。随附的字体子集沿用 SIL OFL 1.1，详见[第三方声明](THIRD_PARTY_NOTICES.md)。本项目由个人开发，与小红书官方无隶属关系。

## 支持项目

如果小纸条帮你省下了排版的时间，欢迎[给项目点个 Star](https://github.com/yuanfoudev/xiaozhitiao)。我会继续分享自己在工作和生活中使用的工具，欢迎[关注我](https://github.com/yuanfoudev)。
