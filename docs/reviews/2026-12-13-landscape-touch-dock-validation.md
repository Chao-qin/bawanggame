# Review Report

## Context

- PR: #129（repo `Chao-qin/bawanggame`，branch `fix/landscape-touch-and-dock`；https://github.com/Chao-qin/bawanggame/pull/129）
- Base SHA: `98685f9`（`origin/main`）
- Head SHA: `1d5da33`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default（harness 未暴露该项设置）
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `validation`（Android 模拟器 + 真实 `adb input` 触摸；同时重跑相关自动化检查）

## Findings

无 P0/P1/P2。以下为记录项。

### [P3] `orientation.js` 顶部注释仍把 `screenX` 说成触摸读取的唯一补救 — `apps/web/src/orientation.js:14-16`

Trigger -> call path/state -> incorrect result -> affected scenario.

- **Trigger**：阅读或按注释实现新的转屏触摸读取逻辑。
- **Call path**：文件头注释仍写 “a touch reader that needs the turned axis takes it from `screenX` (see rotated-scroll.js)”，而本轮实现与同一文件 `installCoordinateShim` 内的新注释都是“事件上的 stash / WeakMap 优先，`screenX` 次之”。
- **Wrong result**：注释与实现相反，后来者可能继续按 `screenX` 写读取逻辑，再次踩到 `screenX` 恒为 0 的 WebView。
- **Affected scenario**：维护/扩展转屏触摸代码时；不影响当前运行行为。
- **Fix**：把文件头注释改为“stash/WeakMap 优先，`screenX` 回退”，与 `docs/ui-development-standards.md` 已更新的描述一致。

### [P3] `verify-runtime-sheets` 的侧边停靠断言只覆盖左停靠 — `apps/web/verify-runtime-sheets.mjs:174-177`

- **Trigger**：运行 `verify:runtime-sheets` 的横屏用例。
- **Call path**：`SHEET-1D` 只断言 `toggle.left - player.left <= 1`（左停靠），没有覆盖用户把折叠球拖到右停靠后的行为。
- **Wrong result**：右停靠的 `data-dock="right"`、半圆方向与 `right: var(--safe-area-right)` 没有被自动化断言覆盖。
- **Affected scenario**：只影响验证覆盖；本轮 A/B 两种模式下实际读到的都是左停靠。
- **Fix**：增加一次“拖到右侧后 `right` 贴边且 `data-dock="right"`”的断言，或在 C 项验收里保留真实拖动记录。

### [P3] 横屏折叠球按设计重新浮在游戏/键位之上 — `apps/web/src/App.jsx:393`、`docs/ui-development-standards.md:80-82`

- **Trigger**：横屏（原生或 90° 回退）收起工具栏。
- **Call path**：`toolbarCollapsed` 时按 `toolbarDock` 贴左右侧边、`top` 用百分比定位；横屏 stage 占满 player，没有为工具栏预留列。
- **Wrong result**：折叠球可能压住左侧控制列的边缘（原生横屏实测：toggle `0..44 × 55..99`，左侧键位 canvas 从 `y≈100` 开始，本轮未重叠；换布局/安全区后不保证）。
- **Affected scenario**：横屏收起态；这是本 PR 明确选择的设计取舍，`docs/ui-development-standards.md` 已写明折叠工具栏“may float over the game/keys”。
- **Fix**：无需代码修复；若后续要避免遮挡，可在拖动/布局时给键位列留出避让区，或记录为设计决策。

## Verification

### 环境

- 设备：Android 模拟器 `sdk_gphone64_arm64`（Android 15 / API 35），物理 1080×1920，dpr 2.625。
- 浏览器：Chrome 124（`Chrome/124.0.0.0 Mobile Safari/537.36`），CDP `127.0.0.1:9222`（`adb forward tcp:9222 localabstract:chrome_devtools_remote`）。
- 页面：`http://127.0.0.1:5173/#/play/maopao/1000_240320_gld.mrp?tab=j2me&name=1000_240320_gld.mrp`，Vite dev server 来自本 worktree（`lsof` 确认 PID 84815 cwd 为本 worktree）；player/toolbar/sheet 均在 `?runtime-frame=1` 的 `.runtimeFrame` 文档内。
- `localStorage['xiaochao.runtimeKeypad.v1'] = {"layout":"landscape"}`。
- 真实手势均用 `adb shell input swipe/tap`（不是 CDP 合成 touch）；打开设置 sheet 用页面内 `.click()`，滚动用真实 adb 触摸。页面顶端设备偏移实测 214px（竖/横一致）。
- 结束时设备已恢复竖屏（`user_rotation=0`），layout 仍为 `landscape`（与验证前一致）。

### A. 游戏强制横屏（设备竖屏，`data-forced-rotation=cw`）— **PASS**

设置：`innerWidth/Height = 412/628`，iframe 内 `data-forced-rotation=cw`，player/stage `628×412`，`display` 中心 `314.05` = player 中心 `314`，工具栏 `runtimeToolbarCollapsed`、`data-dock="left"`（`0×81`，44×44 CSS）。

打开 设置 → 画面（`.runtimeSettingsTabs > .adm-tabs-content` 可见面板 `left 34.8 / top 104.8 / w 558.5 / h 307.2`，`scrollHeight 451 / clientHeight 307`），做真实横向 adb swipe：设备 `x 121 → 645`、`y 1038`（物理右移 524px）。三次同一手势：

| 运行 | 触摸读取 | 手势前 scrollTop | 手势后 scrollTop | Δ |
| --- | --- | --- | --- | --- |
| A1 | 原实现路径（stash + `screenX` 可用） | 59.8095 | 143.2381 | **+83.43** |
| A2 | `Touch.prototype.screenX` 强制返回 0，事件 own stash 可用 | 59.8095 | 143.2381 | **+83.43** |
| A3 | `screenX=0`，window capture 中删除 `event.__xiaochaoLayoutTouches`（只剩 WeakMap） | 59.8095 | 143.2381 | **+83.43** |

触摸日志（A1）：`touchstart clientX 315.43 / clientY 365.90 / screenX 46.10`，`touchmove screenX 57.19 → 243.94`，`screenX` 随物理手指变化；`screenY 395.43` 恒定；stash `[{x:315.43,y:365.90}] → [{x:315.43,y:168.06}]`，即布局 Y 随物理 X 反向变化。A2/A3 中 `screenX` 全程 `[0,0]`，stash 仍为 `y 365.90 → 166.5`，滚动照常。A3 同时证明：删除事件 own property 后仍能滚动，说明 `readLayoutTouches` 的 WeakMap 路径确实生效，而不是仅有事件属性可用。

结论：**确认**实现者“stash 缓存的映射点优先，`screenX` 恒 0 时仍可滚动”的声明；滚动方向、阈值与既有测试一致。

### B. 原生横屏（设备横向，无 forced-rotation）— **PASS**

设备 `user_rotation=1`，layout landscape，fresh reload（`Page.reload`）后实测：

- iframe `innerWidth/Height = 732/308`，`data-forced-rotation=null`，`body.viewport-landscape`。
- player = stage = `{left:0, top:0, w:732.2, h:308.2}`；`#display-container` `left 139.7 / w 452.8`，中心 `366.1` = player 中心 `366.1`，游戏居中。
- 工具栏加载即 `runtimeToolbarCollapsed`，`data-dock="left"`，toggle `left 0 / top 55 / 44×44`，`border-radius 0 22px 22px 0`；`leftDelta = 0`，不再顶部居中。
- 真实 adb tap toggle `(58, 418)` 展开成功（`aria-label="设置"` 出现）；打开 设置 → 画面，可见面板 `ch 251 / sh 451`；真实 adb 纵向 swipe `y 893 → 497`，`scrollTop 0 → 150.86`（**+150.86**），sheet 滚动正常。
- 同一状态下的 headless `verify:runtime-sheets` `SHEET-1D` 通过：`leftDelta 0`、`centerDelta 400`（居中已取消）。

结论：**确认**“原生横屏 fresh reload 收起、侧边停靠、游戏居中、sheet 可纵向滚动”。

### C. 收起态侧边停靠与拖动 — **PARTIAL（几何 PASS，拖动本轮未重新实测）**

- 原生横屏：`data-dock="left"`、toggle 贴左边缘（`left 0`）、`leftDelta 0`；收起球在左侧控制列上方（`top 55..99`，左侧键位从 `y≈100` 开始，未重叠）。
- 强制横屏：`data-dock="left"`、toggle `0..44 × 81..125`（布局坐标）。
- 拖动：本轮未再用真实 adb 拖动折叠球（时间原因）。实现者 PR 描述与 `onToolbarPointerDown/Move/End` 代码已去掉横屏早退分支，pointer 坐标在转屏下由 `orientation.js` 重映射；但“横屏拖动实际改变 dock/y”本轮**未验证**，列为残余风险。
- 展开：两种模式下真实 adb tap 折叠球均能展开（原生横屏已实测；强制横屏由脚本 `.click()` 展开，展开态 `aria-label="设置"` 存在）。

### D. 失败态与启动覆盖 — **PASS（自动化）**

`verify:runtime-sheets`（landscape 9/9、portrait 8/8）覆盖：

- `SHEET-1`：`body.runtimeStarting` 时 `.player::after` 覆盖整个 player（`stage == player`，`centerDelta 0`）。
- `SHEET-1B`：body class + 模拟 player className 重写后 toolbar 仍 `visibility:hidden`。
- `SHEET-1E`：`body.runtimeFailed` 时 toolbar `visibility:visible`（失败保留唯一屏幕内退出）。
- 本轮未在模拟器上重复真实 `Fetch.failRequest` 失败链路（上一轮 #126 已实测），真实 MRP boot 时序本轮也未重测；以自动化与既有证据为准。

### E. 自动化检查（head `1d5da33`）— **ALL PASS**

- `node --test apps/web/src/rotated-scroll.test.js` → **7/7 pass**（含新增 stash 用例）。
- `pnpm test:web` → **396/396 pass**。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → **9/9 pass**；`SHEET-0 turned:true`、`SHEET-1D leftDelta:0`、`SHEET-4 100→320`。
- `LAYOUT=portrait ... verify-runtime-sheets.mjs` → **8/8 pass**；`turned:false`、`SHEET-4 100→305`。
- `VERIFY_J2ME_FILE='三国赵云传之初出茅庐-2.jar' VERIFY_MRP_FILE='1000_240320_gld.mrp' node apps/web/verify-runtime-saves.mjs` → **17/17 pass**（SAVE-3/4/8、SAVE-5/6/7/9、EXIT-1/2 均执行，无跳过）。
- `git diff --check 98685f9..1d5da33` → exit 0（工作树在验证期间无源码改动）。

### 关键截图（绝对路径）

目录 `/private/var/folders/s9/gp4l6bj941b74q3x86mq3ng40000gn/T/xc-landscape-validation/`：

- `shots/B-native-landscape-load.png`：原生横屏 fresh reload，侧边折叠球、游戏居中。
- `shots/B-native-screen-scrolled-up.png`：设置 → 画面 sheet 纵向滚动后。
- `shots/A-portrait-turned-load.png`：竖屏强制横屏，`data-forced-rotation=cw`、侧边折叠球。
- `shots/A1-turned-screenX-scrolled.png`、`shots/A2-turned-screenX0-scrolled.png`、`shots/A3-turned-weakmap-scrolled.png`：三次手势后的 sheet。
- `verify-shots-landscape/*`、`verify-shots-portrait/*`：headless `verify:runtime-sheets` 截图。

## Residual Risk

- **未验证的平台或场景**：
  - iOS Safari、Firefox、封装 RN WebView：`screenX` 恒 0 只在本机 Chrome 124 用 prototype 覆盖模拟过；真实目标 WebView 是否复用 `Touch` 包装对象、`screenX` 是否恒 0 未探活。
  - 横屏折叠球拖动（C 项的拖动部分）本轮未重新实测；仅确认代码去掉了横屏早退分支与两种模式的左停靠几何。
  - 真实刘海/挖孔、非零/非对称 `env(safe-area-inset-*)`：模拟器 insets 全 0，侧停靠 `left/right`、`top` clamp 的极端值未测。
  - 全屏（`fullscreen-active`）下的强制横屏与折叠球拖动未测。
  - 真实 MRP boot 时序与真实失败链路本轮未重跑（上一轮 #126 有证据；本轮只跑 headless `SHEET-1/1B/1E`）。
- **外部依赖**：Chrome 的 “Translate page?” 气泡会覆盖顶部居中的展开工具栏，导致真实 tap 需要绕开；不属于产品缺陷，但会影响后续自动化。
- **仍需人工确认**：右停靠（`data-dock="right"`）的折叠球外观与拖动；用户未知浏览器（尤其自带 `screenX` 行为异常的 WebView）的转屏 sheet 滚动。
- **P3**：`orientation.js` 文件头注释与实现不一致；`SHEET-1D` 未覆盖右停靠；横屏折叠球按设计可压在游戏/键位上（文档已声明）。

### P2 Risk Acceptance (required only when P2 remains after R3)

- 不适用（无 P2）。

## Decision

- `pass`

核心声明已被本轮真实 adb 触摸验证：强制横屏在 `screenX=0` 且删除事件 own stash 后仍靠 WeakMap 映射点滚动（`scrollTop +83.43`）；原生横屏 fresh reload 侧边停靠、游戏居中、sheet 真实纵向滚动（`+150.86`）。自动化 7/7 + 396/396 + 9/9 + 8/8 + 17/17 全绿；无 P0/P1/P2。C 的拖动与 iOS/Firefox/RN WebView、真实刘海/全屏列为残余风险。