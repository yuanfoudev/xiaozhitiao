## 小纸条 · 长文转图卡

粘贴一篇文字，选一种排版，小纸条会把它分成一组 1080 × 1440 的 PNG 图卡。支持标题、段落、引用、列表和可选的昵称与头像署名。排版和绘图都在本地完成。

![同一篇散步随笔在便签、备忘录、深色、渐变和黑曜五种主题下的首页](docs/themes.png)

## 本地体验

在仓库根目录启动静态服务器，无需安装 npm 依赖。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

打开 [本地预览](http://127.0.0.1:8000/dev/index.dev.html)，把[示例随笔](fixtures/sample_long.md)的原文粘贴到输入框，选择主题并生成，左右滑动查看分页。开发页使用模拟接口，保存、发笔记和赞赏都不会触发真实平台操作。

## 修改与验证

- 调整字号、间距和配色，从 [themes.js](src/themes.js) 开始。
- 修改换行、分页和发布标题，查看 [layout.js](src/layout.js) 和 [排版测试](tests/layout.test.js)。
- 画布渲染、署名和平台调用在 [app.js](src/app.js)，浏览器模拟实现在 [mock-xhs.js](dev/mock-xhs.js)。

使用 Node.js 22.4+、Bash 和 zip。浏览器回归另需 Chrome 与 unzip，默认使用 macOS 的 Chrome 路径，其他环境可设置 CHROME_PATH。

```sh
node --test                # 仅运行单元测试
bash scripts/check.sh      # 测试并生成 dist/ 和 xhs-card-minitool.zip
node scripts/review.mjs    # 构建后运行浏览器回归，截图保存在 _review/
```

构建会重建 dist/ 并覆盖同名 ZIP。只有 src/ 中的运行文件进入包内。发布到小红书前，请自行核对平台最新规范、权限和真机表现。公开版不包含平台审核工具或账号配置。

## 许可

原创代码采用 [MIT](LICENSE)。随附的字体子集沿用 SIL OFL 1.1，详见[第三方声明](THIRD_PARTY_NOTICES.md)。本项目由个人开发，与小红书官方无隶属关系。
