# maopao-revival — 冒泡（MRP/SkyEngine）游戏复活

复活斯凯 SkyEngine 平台（`*#220807#`）的冒泡 MRP 游戏，跑进我们的浏览器虚拟手机。

- 调研与验证结论：[docs/research.md](docs/research.md)
- 运行时：`vendor/vmrp.github.io`（vmrp GPL-3.0 网页版，1.8MB WASM + 664 个内置 MRP 游戏，零 CDN 依赖）
- 播放器内核：`runtime/mrp/vmrp/`（本仓库打补丁重编的 vmrp，原生执行系统层 `memcpy`，见其 README）；vendor 提供 `fs/` 与 `midi.js`

## 启动

需要时可将上游运行时克隆到本项目约定的目录。以下命令在仓库根目录执行。

```bash
git clone https://github.com/vmrp/vmrp.github.io.git maopao-revival/vendor/vmrp.github.io
```

Docker 部署使用 [Web 部署说明](../README.md#docker--render) 中的 MRP 挂载配置。

```zsh
./serve.sh          # 独立运行，端口 8090
# 或直接用 小潮霸王 的 8080（已软链接挂载）：
open http://127.0.0.1:8080/maopao/index.html
```

直达游戏（与 小潮霸王 的 `?jar=` 同构）：

```
http://127.0.0.1:8080/maopao/vmrp_v1.0/main.html?f=/maopao/public/mrps/<游戏名>.mrp
```

## 按键

- 0-9 数字键；`↑↓←→` 方向；Enter = 确认；Q/E = 左/右软键；`-`/`=` = `*`/`#`
- 触屏可用页面下方虚拟键盘

## 已验证可玩样本（2026-11-08）

- `176gymjs.mrp`《野蛮女教师》✅ 交互正常
- `1000_240320_gld.mrp` ✅ 交互正常
- 2048.mrp、3010xx 批次 ❌ 坏样本（游戏自身缺文件，见 research.md 证据）

## 游戏大厅

`hall/index.html`：静态大厅页（搜索 + 664 卡片，点击进 vmrp player）。manifest 由 `tools/gen_manifest.py` 离线解析 MRP 头生成（GBK 字段）。原站 index.html 的数据库是浏览器本地 IndexedDB、空的，不用它。

- 8080 入口：`http://127.0.0.1:8080/maopao/hall/`
- 小潮霸王 首页已加「冒泡社区」入口按钮（index.html 一处，data-en/data-zh）
- **手机壳整合**：挂载态下游戏直接进 `小潮霸王/maopao.html` —— 与 J2ME 游戏共用同一套手机外观（main.css/feedback.css 的圆形 D-pad、数字键、按键动画），内核换成 vmrp wasm。键码桥 `Module._c_event`（0/1=按下/松开；0-9 数字、10=*、11=#、12-15 方向、16 挂机、17/18 软键、20 确认、23 清除），支持物理键盘（Enter=确认、Q/E=软键、Esc=挂机、Backspace=清除）与多指虚拟键。js_dialog/js_edit/js_text/js_playSound 等 13 个 vmrp 页面回调全部重实现（对话框/输入框覆盖层 + MIDI）。独立部署（8090 根路径）时自动回退 vmrp 原生页。

## 结构

```
probe.mjs            CDP 端到端探针（截图/按键/像素哈希）
serve.sh             启动脚本
tools/gen_manifest.py  MRP 头解析 -> hall/manifest.json
hall/                游戏大厅页（静态）
vendor/              上游克隆（.gitignore，不入库；hall 以软链接挂进 vmrp.github.io）
docs/                调研报告 + 证据截图
```

## 合规

vmrp GPL-3.0；`.mrp` 游戏为专有作品，仅限个人本地怀旧研究，不得再分发。
## 商城图片

Web 和 Android 使用同一批缩略图，来源是当前 vmrp 镜像的 MRP 游戏包。经过目视筛选的图标、封面和标题画面记录在 `tools/artwork-sources.json`。提取脚本支持常规图片、gzip 包装的 RGB565 位图、`.bmp256` 调色板 BMP、`.pna`/`.slg` 小容器、ASBM `.b16`、256 色调色板 `.pic`、P2 `.pic`，以及使用 `.png` 扩展名的冒泡调色板位图。没有可用图像的包会生成带游戏名称的独立封面，因此游戏目录中的每个 MRP 包都有对应图片。

需要更新图片时，安装 Python 的 Pillow，然后在仓库根目录运行 `python3 maopao-revival/tools/gen_artwork.py`。脚本读取现有目录，只更新 Web 源图片和对应索引，不复制游戏包。命令会分别报告提取的游戏图片、生成的名称封面和总覆盖数。

MRP 没有统一的图标字段，很多包也不使用 `icon.bmp`/`cover.bmp` 这类固定名字。要扩大覆盖面时先运行扫描器：

```bash
python3 maopao-revival/tools/scan_artwork.py
```

它会把未被 `artwork-sources.json` 覆盖的游戏全部扫一遍，按内容解码图片、排除跨游戏重复的平台/发行商 Logo，并把候选写成 `.artwork-scan/candidates.json`、`.artwork-scan/suggestions.json` 和带编号的联系表 `.artwork-scan/sheets/`。人工看完联系表后，把确认的 `游戏文件 → 资源名` 加进 `tools/artwork-sources.json`，再运行 `gen_artwork.py` 生成缩略图。若一个包里出现多个同名资源，`suggestions.json` 会给出 `{"asset": "...", "index": N}` 对象，原样复制即可精确定位；字符串形式仍按旧行为取第一个同名资源。没有确认素材的包由生成器创建名称封面。扫描结果和联系表属于临时产物，不提交。`apps/web/public/` 在 `.gitignore` 中，但 `mrp-artwork/` 是有意提交的缩略图，生成后需要用 `git add -f apps/web/public/mrp-artwork` 加入版本控制。

解码器的单元测试：

```bash
python3 -m unittest maopao-revival/tools/test_mrp_artwork.py
```
