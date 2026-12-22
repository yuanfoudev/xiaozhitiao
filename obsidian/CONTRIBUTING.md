## Contributing to Xiaozhitiao · 小纸条开发指南

## Suggest a change or open a pull request

- [Open an issue](https://github.com/yuanfoudev/obsidian-xiaozhitiao/issues/new) with the smallest example that shows the problem, your OS and Obsidian version, and expected vs. actual output. Use fictional content and remove personal paths or avatars.
- For a code change, fork the plugin repository, create a branch and [open a pull request](https://github.com/yuanfoudev/obsidian-xiaozhitiao/compare) against `main`. Include a regression test and, for layout changes, before and after images. Check one light and one dark theme, a long image and paginated cards.
- Keep note rendering local and selection-only exports limited to selected text. Leave generated bundles and personal settings out of the PR. Documentation and translation fixes are welcome on their own.

## Build and test

Use Node.js 22 or later. No dependency installation is required.

```sh
node --test tests/ob*.test.js
node scripts/build-obsidian.mjs
```

For verification, run `npm run build` in a clean checkout. It writes `main.js` and `styles.css` next to the existing manifest. The direct Node command above keeps the working directory clean.

The installable files are in `.build/xiaozhitiao/`. This repository contains the plugin and the shared rendering sources it needs from [Xiaozhitiao](https://github.com/yuanfoudev/xiaozhitiao). The build extracts controls and styles from the shared HTML and CSS. Report bugs in [Issues](https://github.com/yuanfoudev/obsidian-xiaozhitiao/issues) with a minimal, non-sensitive example.

Code is licensed under [MIT](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/LICENSE). Bundled Noto Serif SC font subsets are distributed under the [SIL Open Font License](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/src/assets/fonts/OFL.json).

## 提建议或提交 PR

- [反馈问题](https://github.com/yuanfoudev/obsidian-xiaozhitiao/issues/new)时，请写清系统和 Obsidian 版本、预期效果和实际结果，附一小段能复现的虚构笔记，去掉个人路径和头像。
- 改代码时，先 Fork 插件仓库，新建分支，向 `main` [发起 PR](https://github.com/yuanfoudev/obsidian-xiaozhitiao/compare)。请补回归测试。排版改动附前后对比图，至少检查一个亮色和一个深色主题，分别验长图和分页。
- 笔记在本机处理，导出选区时只取选中内容。不要提交生成的安装文件和个人设置。单独改进文档、翻译或补一个复现样例也很有帮助。

## 构建与测试

使用 Node.js 22 或更高版本，无需安装依赖。在干净的插件仓库中运行 `npm run build` 可在根目录复建 `main.js` 和 `styles.css`。日常开发使用下方命令，产物单独存放。

```sh
node --test tests/ob*.test.js
node scripts/build-obsidian.mjs
```

安装文件位于 `.build/xiaozhitiao/`。本仓库包含插件及其所需的[小纸条主项目](https://github.com/yuanfoudev/xiaozhitiao)共享渲染源码。构建时从共用 HTML 和 CSS 提取控件和样式。请在 [Issues](https://github.com/yuanfoudev/obsidian-xiaozhitiao/issues) 中附上不含敏感信息的最小复现示例。

代码采用 [MIT](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/LICENSE) 许可。随附的 Noto Serif SC 字体子集采用 [SIL Open Font License](https://github.com/yuanfoudev/obsidian-xiaozhitiao/blob/main/src/assets/fonts/OFL.json)。
