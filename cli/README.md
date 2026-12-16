## 小纸条 · 桌面命令行

将 Markdown 变成青墨配色的宋体便签。桌面版使用一套便签风格，可以调节密度、添加插图和末页落款，或输出一张连续长图。

需要 macOS、Python 3.10 或更高版本、安装在应用程序目录的 Google Chrome 和系统自带的 `sips`。无需安装 Python 第三方包。

### 渲染示例

以下命令在仓库根目录执行。

```sh
python3 cli/render.py fixtures/sample_long.md --out-dir out --prefix walk
python3 cli/render.py cli/examples/sample_short.md --mode long --out-dir out --prefix letter
```

打开 `out/walk_01.png` 查看第一张，后续页按序编号。第二条命令生成 `out/letter_long.png`。命令行会打印 JSON，列出实际页数、文件路径和像素尺寸。重新使用相同前缀会覆盖同名图片，旧的多余页不会自动删除。

### 纸张与署名

| 参数 | 用途 |
|---|---|
| `--mode slice` | 默认按 3:4 分页。改为 `long` 时根据正文调整高度 |
| `--size 1080x1440` | 默认尺寸，也可用 `750x1000`、`1125x1500` |
| `--density original` | 较大字号和竖排页头。默认 `compact` 使用横排页头 |
| `--author`、`--subtitle` | 署名及副标题。默认署名为「小纸条」 |
| `--avatar` | 默认无头像。传入本地图片路径或用 `none` 强制隐藏 |
| `--title`、`--footer` | 首图标题及末页落款。未指定标题时自动提取首个正文块的一级标题 |

也可以把这段放在 Markdown 开头，每行一个字段。

```markdown
---
author: 河边散步的人
subtitle: 周末手记
footer: 下周再来
---

# 周六去河边散步
```

只处理可信的 Markdown。正文插图相对于 Markdown 文件解析，头像路径相对于运行命令的目录解析。仅使用本地文件，先检查文章中的图片和署名，确保它们适合出现在输出中。

### 本机默认值

公开版默认将图片写入当前目录的 `out/`。可以在 `cli/.private/config.json` 配置本机偏好，无需修改源码。例如：

```json
{
  "out_dir": "~/Pictures/Cards",
  "author": "河边散步的人",
  "avatar": "ink",
  "presets": { "ink": "assets/ink.png" }
}
```

预设路径从 `cli/.private/` 起算，上例需自行放置 `cli/.private/assets/ink.png`。整份私有目录已加入 Git 忽略规则。署名和头像的优先级依次为命令行、文章头部、本机配置、内置默认值。

### 验证

```sh
(cd cli && python3 -m unittest discover -s tests -v)
```

测试包括实际渲染、超长段落分页、输出尺寸与溢出检查。未安装 Chrome 时渲染用例会跳过。
