# Review Report

## Context

- PR: #126 (branch `fix/landscape-modal-scroll`, repo owner `Chao-qin`; https://github.com/Chao-Qin/bawanggame/pull/126)
- Base SHA: `b981e85` (`origin/main`)
- Head SHA: `9f2fa03` (previous round heads: `980c236` R2, `107c308` R1)
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default (not exposed by the harness)
- Context budget: 300k tokens
- Review round: `R3` (final permitted round)
- Review pass: `diff` + `feature-audit` + partial `validation` (headless Chrome against the already-running 5173 dev server; no Android/iOS device)

## R2 Findings Disposition

| R2 finding | Disposition | Evidence |
| --- | --- | --- |
| P3 native-landscape collapsed toggle 12px right / asymmetric safe-area centre basis | **Partly fixed**: `padding: 0 !important` removes the 12px Uno `sm:px-3` offset; the collapsed-vs-expanded horizontal basis is still different | Native landscape 844×390: toolbar `400..444`, toggle `400..444`, `paddingLeft 0`, `toggleCenterDelta 0`. With host insets left 40/right 0: collapsed toggle cx 422, stage/expanded cx 442 (`P3-1` below) |
| P3 startup hides the toolbar, so a slow/hung boot has no on-screen cancel | **Not fixed** | `mobile-ui.css:698-701`; `RuntimeLoading` still has no button (`P3-2`) |
| P3 `docs/ui-development-standards.md` + changeset still say “boot or failure hides the toolbar” | **Fixed** | Both now say boot hides, failure keeps; verified the text |
| P3 reversed axis comment in `verify-runtime-sheets.mjs` | **Fixed semantically**; the continuation line is not indented | `verify-runtime-sheets.mjs:201-202`; `P3-5` |
| P3 old mobile-keypad spec still requires the removed 56px left column | **Not fixed** | `P3-3` |
| P3 verification gaps: safe-area assumptions, unasserted `::after` box/`toggleCenterDelta`, no native-landscape `SHEET-1D` | **Not fixed**; no new assertion covers the padding fix | `P3-4` |

R1's failure-state toolbar P2 remains fixed: a real J2ME failure (blocked `main-all.js`) showed `runtimeFailed`, the toolbar visible, and expanding it then pressing 返回大厅 opened the exit confirmation. R1's other P3 fixes remain in place except the old keypad spec (`P3-3`).

## Findings

### [P3] 横屏折叠球与展开工具栏的水平基准仍不一致：非对称安全区下切换会横跳 — apps/web/src/App.jsx:161-164、apps/web/src/mobile-ui.css:781-783、796-805

Trigger: 原生横屏（不经过 `orientation.js` 90° 回退）且左右安全区不对称（单侧刘海/挖孔、封装宿主注入单侧 inset），工具栏从折叠切到展开或反向。

Call path: `App.jsx:162-164` 折叠态返回 `left: 50%`（以整个 `.player` 为中心）→ `mobile-ui.css:796-805` 展开态用 `left: calc(var(--safe-area-left) + var(--runtime-stage-width) / 2)`（以安全区内的 stage 为中心）；stage 在 `781-783` 被左右安全区 inset。

Wrong result: 两者中心相差 `(safe-left − safe-right) / 2`。实测（原生横屏 844×390，`__XIAOCHAO_RESPONSIVE_HOST__.setInsets({top:0,right:0,bottom:0,left:40})`）：player cx `422`、stage `{left:40,width:804,cx:442}`、折叠球 cx `422`、展开工具栏 cx `442`，即切换时横跳 20px。R2 已记录该半条；本轮只修了 12px padding，没有统一基准，也没有把“折叠球以 player 居中”记为设计。

Affected scenarios: 原生横屏的 J2ME/MRP/Flash、桌面宽窗口、带单侧刘海/挖孔的横屏设备。纯视觉，按钮仍可点。

Fix: 把折叠态也用同一条基准（`left: calc(var(--safe-area-left, 0px) + (100% - var(--safe-area-left, 0px) - var(--safe-area-right, 0px)) / 2)`），或在 `App.jsx:158-160`/`docs/ui-development-standards.md` 明确记录“折叠球以 player 居中、展开条以 stage 居中”并说明理由。

### [P3] 启动态仍隐藏工具栏：慢加载/挂住的 J2ME、MRP 启动没有屏幕内取消入口 — apps/web/src/mobile-ui.css:695-701

Trigger: 从游戏库进入 J2ME/MRP，内核心/脚本仍在加载（`runtimeStarting`）且弱网、缓存 bundle 或某个脚本长时间无响应；或用户点错游戏想在启动中退出。

Call path: `RuntimeLoading`（`RuntimeStatus.jsx:16-19`）没有按钮 → `usePlayerFlag('runtimeStarting')` 给 `.player` 加类 → `mobile-ui.css:698-701` 把 `.runtimeToolbar` 设为 `visibility:hidden; pointer-events:none`。父层 `RuntimeFrame` 的 30s `stalled` 只在 `!frameReady` 时生效（`App.jsx:559-567`），而 frame 在挂载时已发送 ready（`App.jsx:487-493`），所以不覆盖内核心加载阶段。

Wrong result: 整个启动过程（含无超时的挂住）没有屏幕内的“返回大厅/取消”；启动前工具栏可见，这一半是 PR #126 引入的回归。仍有系统返回键/浏览器后退 → `App.jsx:296-302` 的确认路径，所以不是完全锁死，但在独立 PWA/封装宿主上退路更弱。

Affected scenarios: 弱网或离线的 J2ME/MRP 启动、内核心挂住、用户启动后立即想退出。

Fix: 三选一（建议前两项）：①启动态也保留工具栏（stage 已等于 player，`::after` 已铺满，不再有旧竖条接缝）；②给 `RuntimeLoading` 加“取消/返回大厅”；③给启动加超时，落到已有 `onLeave` 的 `RuntimeFailure`。同时建议补 `SHEET-1E`：`runtimeFailed` 下工具栏必须可见。

### [P3] 移动键盘反馈规格仍要求已被删除的 56px 横屏左列 — docs/superpowers/specs/2026-11-15-mobile-keypad-feedback-design.md:33-35、57-59、87

Trigger: 维护者按该规格核对横屏工具栏或实现新键盘布局。

Wrong result: 规格仍写 “A collapsed landscape toolbar retains the existing 56px safe-area column…”、“Preserve the existing 56px left safe-area column…” 和 “collapsed landscape keeps a 56px safe-area column at the left”。PR #126 已删除 `--runtime-toolbar-strip`，折叠球改为顶部居中且横屏不可拖动。R2 已指出；本轮没有加历史说明。

Affected scenarios: 后续按规格恢复 56px 列会重新引入“游戏偏心 + 启动竖条”，正是本 PR 修掉的问题。

Fix: 在这三处加历史说明（PR #126 删除 56px 左列，改为顶部居中、横屏不可拖动，折叠球不再落在方向键列内），或同步改写原句。

### [P3] 校验仍覆盖不到原生横屏与折叠球几何：`SHEET-1D` 只跑旋转回退，`toggleCenterDelta`/`::after` 盒仍未断言，padding 修复无回归检查 — apps/web/verify-runtime-sheets.mjs:127-153、158-169

Trigger: 运行 `verify:runtime-sheets`；或以后有人改折叠球位置、`padding`、`::after { inset:0 }`；或在非零/非对称安全区的设备上运行该脚本。

Wrong result: ①`TOUCH` 固定 390×844，`LANDSCAPE` 只会触发旋转回退；原生横屏 844×390 的折叠球从未被该脚本检查，R2 的 12px 偏差正是这样漏掉的。②启动探针读了 `toggleCenterDelta`（`:134`、`:144`）但只打印、无断言；③`overlay` 只查 `content/position/background`，没有验证 `::after` 的盒子是否覆盖 player；④`SHEET-1`/`1C` 仍假设 `stage.left <= 1` 或 `stage.width >= player.width - 1`，真实 `env(safe-area-inset-*)` 下会误报；⑤本轮新增的 `padding: 0 !important` 没有任何自动检查，回归时只能靠真机发现。

Affected scenarios: 仅测试覆盖与 CI；不阻塞当前 headless（insets 为 0）与真机现状。

Fix: 增加一次原生横屏运行（844×390，不触发旋转），在 `SHEET-1D` 同时断言 `collapsed`、`toggle.top`、`centerDelta <= 1` 和 `getComputedStyle(toolbar).paddingLeft === '0px'`；把 `toggleCenterDelta` 变成断言；用 `after.inset` 或与 player 探针比较验证覆盖盒；用计算后的 `--safe-area-left/right` 算期望中心，或显式声明该检查只适用于零 inset。

### [P3] `verify-runtime-sheets.mjs` 新注释第二行没有缩进 — apps/web/verify-runtime-sheets.mjs:201-202

Trigger: 维护者阅读该校验脚本。

Wrong result: `// A turned sheet scrolls down…` 的续行 `// scroll-down drag. Portrait: up.` 从第 0 列开始，和文件其余注释风格不一致；语义已正确（不再是 R2 指出的反向描述），仅是格式问题，不影响执行。

Affected scenarios: 仅可读性/后续编辑。

Fix: 把第二行缩进到与第一行 `//` 对齐，或合并为一行。

## Verification

### 本次 reviewer 执行

- `git diff --check` 与 `git diff --check origin/main...HEAD` → exit 0；`git status --short` 为空；HEAD `9f2fa03`，base `b981e85`；`origin/fix/landscape-modal-scroll` 与 HEAD 一致。
- `node --test apps/web/src/rotated-scroll.test.js` → 6 pass / 0 fail（含 `screenX` 与 `clientY` 回退用例）。
- `pnpm test:web` → 395 pass / 0 fail。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 横屏 8/8：`turned:true`、stage `{0,0,844,390}` == player、`centerDelta:0`、`toggleCenterDelta:0`、`toolbarVisibility:hidden`、`SHEET-1D {collapsed:true, centerDelta:0}`、`SHEET-4 scrollTop 100 → 320`。
- `LAYOUT=portrait … verify-runtime-sheets.mjs` → 竖屏 7/7：stage `{0,66,390,778}`、`centerDelta:0`、`toolbarVisibility:hidden`、`SHEET-4 100 → 305`。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-app-contract.mjs` → PASS (17/17)。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-dropdowns.mjs` → PASS (10/10)。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-saves.mjs` → all checks passed；Flash/备份检查通过，J2ME/MRP 存档因未提供 fixture 跳过。
- 独立只读 CDP 探针（headless Chrome + 已运行的 5173，reviewer 未启动服务、未改源码）：
  - 原生横屏 Flash 844×390（无 `forcedRotation`）：`body.viewport-landscape`，stage == player `{0,0,844,390}`，工具栏默认折叠、`paddingLeft 0`、toggle `400..444`、`toggleCenterDelta 0`；pointer 拖动 toggle 前后 rect/style 不变（横屏不可拖）；注入 `runtimeStarting` → `hidden`，`runtimeFailed` → `visible`；设置方案页原生纵向拖动 `scrollTop 100 → 305`。
  - 原生横屏 J2ME iframe（`layout-probe.jar`）：同样的 stage == player、折叠、`paddingLeft 0`、`toggleCenterDelta 0`、启动 hidden / 失败 visible。
  - 旋转回退 J2ME iframe（物理 390×844，布局方向 landscape）：`forcedRotation='cw'`、stage == player `{0,0,844,390}`、折叠、`paddingLeft 0`、`toggleCenterDelta 0`；设置方案页 `scrollHeight 2832 / clientHeight 316`，物理向 +220px 横向拖动后 `scrollTop 100 → 320`（iframe 内的 `rotated-scroll.js` 同样生效）。
  - 竖屏 Flash 390×844：工具栏默认展开；折叠后 `0..44 × 189..233`、`paddingLeft 0`；pointer 拖动后 top `189 → 309`（竖屏拖动未回归）；原生纵向拖动方案页 `100 → 305`；启动 hidden / 失败 visible。
  - 真实 J2ME 失败：CDP 阻断 `*main-all.js*` 后 iframe 出现 `runtimeFailed` 和“模拟器资源加载失败…重新加载”，工具栏 `visibility: visible`；折叠态先点 toggle 展开，再点 `.runtimeToolbarBack`，iframe 内出现 `退出当前游戏？` 确认框。
  - 非对称安全区：`setInsets({left:40,right:0})` 后 stage `{left:40,width:804,cx:442}`、折叠球 cx `422`、展开工具栏 cx `442`（见 `P3-1`）。

### 证据范围限制

- 实现者所述“Android Chrome 给每个监听器新建 Touch 包装对象”仍未在本机复现；本次改用 `screenX` 后不依赖该前提，且 headless Chrome 与单元测试覆盖了 `screenX` 路径，但 Android 模拟器/真机 adb 数据未由 reviewer 重跑。
- 未在 Android 模拟器/真机、iOS Safari、Firefox、封装 RN WebView 上运行；未验证真实刘海/挖孔的 `env(safe-area-inset-*)` 数值；未测试 fullscreen。
- 未执行 `verify.mjs`（需要 J2ME/Flash fixture）与 `pnpm build`；`verify-runtime-saves` 的 J2ME/MRP 部分因 fixture 缺失跳过。
- `SHEET-4` 的横向拖动没有像 R1 那样在脚本内用 `touch-action:none` 隔离，可能部分被浏览器原生滚动掩盖；本轮的 iframe J2ME 拖动与单元测试提供了独立证据。

## Residual Risk

- 未验证平台/场景：Android Chrome 真机触摸（remap 失效路径）、iOS Safari 与独立 PWA、Firefox、封装 WebView 横屏、MRP（无 fixture）、fullscreen、真实刘海/挖孔。
- `Touch.screenX` 在个别 WebView 上若恒为数值 `0`，`axis` 会退化成常量而不是走 `clientY` 回退，转页弹层将无法滚动；建议在真机确认，或在 `start` 时做一次“屏幕轴是否变化”的探活后决定是否回退。
- 启动态隐藏工具栏（`P3-2`）仍是本次 PR 的行为回归；系统返回键/浏览器后退提供平台退路，但独立 PWA/封装宿主的屏幕内退路较弱。
- 横屏失败态工具栏默认折叠：用户需先点顶部 toggle 展开才能看到“返回大厅”（失败面板只有“重新加载”）；可达，但比竖屏多一步。
- 非对称安全区下折叠/展开横跳（`P3-1`）与原生横屏校验缺口（`P3-4`）是已记录的 P3，不阻塞合并。
- 未改动的旧问题：横屏展开工具栏覆盖游戏画面上沿；`verify-runtime-sheets` 的 overlay 颜色断言依赖浅色主题 `--ui-stage`。
- 外部依赖：5173 dev server 与 headless Chrome 由实现者保持运行。

## Decision

- `pass`（无 P0/P1/P2；本次 R3 的 P2 级行为回归已不存在，余下 5 条 P3 已记录，可进入后续任务。P3-2 启动态无屏幕内取消仍是已知弱项，但存在平台返回键退路，按 P3 记录。）

## R3 Validation-Fix Addendum — `6fe9e9c`

### Context

- Previous head: `9f2fa03`（R3 review）；fix commit: `6fe9e9c`；base `b981e85`。
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Round: `R3 validation-fix addendum`（不开启新轮次；只审 `git diff 9f2fa03..6fe9e9c` 及调用链）
- Trigger: validation pass 发现 P2 —— `runtimeStarting` 通过 `classList.add` 加到 React 控制的 `.player` 上，`useOrientation` 的 `sync()` 在启动期间触发重渲染后，`App.jsx` 的 `className` 重写会把该 flag 抹掉，boot 遮罩仍在但工具栏重新出现。

### P2 Disposition

**Fixed.** `usePlayerFlag` 现在把 `runtimeStarting` / `runtimeFailed` 加在 `document.body`（`RuntimeStatus.jsx:6-15`），CSS 改为 `body.runtimeStarting .player::after`、`body.runtimeFailed .player::after`、`body.runtimeStarting .player .runtimeToolbar`（`mobile-ui.css:686-701`）。React 重写 `.player.className` 不再能影响该 flag。

本次独立复现（headless Chrome + 5173；J2ME iframe，原生横屏 844×390；用 CDP `Fetch` 暂停 `*main-all.js*` 保持 boot）：

- 启动中：iframe body `runtimeStarting ...`，`.runtimeBoot` 显示，`.player` class `player runtimePlayerToolbarCollapsed`，工具栏 `visibility:hidden` / `pointer-events:none`，`.player::after` content `""`、背景 `rgb(234,223,199)`。
- 强制一次真实 React 状态变化（点击隐藏的 toggle；Player 重渲染，`.player` class 变为 `player`）后：body flag 仍在，工具栏仍 `hidden/none`，`::after` 仍铺满。这正是原 P2 的触发路径。
- 结束暂停并让 `main-all.js` 失败：body 变成 `runtimeFailed`、`.runtimeFailure` 出现、工具栏 `visible/auto`，`::after` 仍铺满。
- 退出路径：展开工具栏 → 返回大厅 → 确认退出；iframe 被移除，hash 回到 `#/library/j2me`，父文档 body 只剩 viewport 类，没有 `runtimeStarting`/`runtimeFailed` 残留。
- iframe 独立性：上述 flag 在 iframe 的 body 上；父文档 body 未被写入，外层 `RuntimeFrameBoot` 与内层 Player 属于两个 document，不存在同一 body 上的双实例冲突。外层 `RuntimeFrameBoot` 的 `RuntimeLoading` 在 frameReady 后卸载并清理。

补充检查：`main.jsx` 没有 `StrictMode`；`usePlayerFlag` 的 effect 是幂等 add/cleanup，StrictMode 双调用也不会泄漏。失败重试（外层 `RuntimeFrame` 的 retry）组件切换时依赖 unmount cleanup 移除旧 flag；未做端到端故障注入，列为残余风险。

### Findings

#### [P3] `SHEET-1B` 的 className 重写不是忠实的 React 重渲染模拟 — apps/web/verify-runtime-sheets.mjs:130-152

Trigger: 维护者依赖该校验证明启动 P2 已修复。

Call path: `:130` 先 `document.body.classList.add('runtimeStarting')`，`:133` 执行 `player.className = player.className`，随后立即读取 computed style。

Wrong result: 对旧实现（flag 加在 `.player`）而言，`player.className = player.className` 读到的字符串**已经包含** `runtimeStarting`，把同一字符串写回并不会移除它；真正移除 flag 的是 React 把 className 改成另一个值（例如 `player runtimePlayerToolbarCollapsed`）。因此该行本身并不模拟原 P2 的 className 变化；新实现是因为 `starting` 改查 `document.body` 才捕获旧实现。当前 fix 的结构是安全的，但测试声明“after a player re-render”强于它实际证明的内容。

Affected scenarios: 测试覆盖/回归保护；不影响当前运行时。

Fix: 把模拟值改成不同的 className（如 `player runtimePlayerToolbarCollapsed`），或真正触发一次 Player 状态变化（点击 toggle / 切换 orientation）后再断言；至少把 `player.className = player.className` 改为 `player.className = 'player'` 并确认 body flag 仍在。

#### [P3] `SHEET-1E` 只验证失败态工具栏可见，未验证失败遮罩/`::after` 或返回按钮可点 — apps/web/verify-runtime-sheets.mjs:156-162

Trigger: 以后有人只改失败态 CSS，或把 failure flag 移回 `.player`。

Wrong result: 检查只做 `body.classList.add('runtimeFailed')` → 读 `toolbar.visibility` → 移除；它不检查 `.runtimeFailure` 是否存在、`::after` 是否仍铺满、或 `返回大厅` 是否可点。当前真实失败路径已由本次独立探针覆盖，但这条自动检查本身较浅。

Affected scenarios: 仅测试覆盖度。

Fix: 同时断言 `::after` 覆盖 player（可复用 `SHEET-1` 的 `overlay` 检查），或在真实失败 fixture/注入 `.runtimeFailure` 后验证工具栏可见且返回按钮可点击。

#### [P3] `RuntimeStatus.jsx` 末尾缺少换行 — apps/web/src/runtime/RuntimeStatus.jsx:29

Trigger: 阅读 diff / 后续工具处理。

Wrong result: `tail -c` 显示文件以 `}` 结束，没有 `0a`；与本仓库其他源文件及 R1 的 changeset 约定不一致。无运行时影响。

Fix: 补一个末尾换行。

### Verification

- `git diff --check` → exit 0；`git diff 9f2fa03..6fe9e9c` 仅含本 fix、R3/验证报告、文档与校验脚本。
- `node --test apps/web/src/rotated-scroll.test.js` → 6 pass / 0 fail。
- `pnpm test:web` → 395 pass / 0 fail。
- `VERIFY_CDP_PORT=9349 VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 横屏 9/9：`turned:true`、stage == player `844×390`、`toolbarVisibility:hidden`、`SHEET-1B`（含 body flag）、`SHEET-1E`、`SHEET-1D {centerDelta:0}`、`SHEET-4 100 → 320`。
- `LAYOUT=portrait VERIFY_CDP_PORT=9350 VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 竖屏 8/8：stage `{0,66,390,778}`、`toolbarVisibility:hidden`、`SHEET-1B`、`SHEET-1E`、`SHEET-4 100 → 325`。
- 独立 CDP 探针：J2ME boot（阻断 `main-all.js`）在原生横屏下验证 `runtimeStarting` 经 React 重渲染仍在、`::after` 铺满、失败切换为 `runtimeFailed`、退出后父文档无 flag；J2ME 失败路径中展开工具栏后 `返回大厅` 打开退出确认并清理 iframe。
- 说明：两次 `verify-runtime-sheets` 并行运行会共用默认 CDP 端口 `9348` 而相互干扰；本次使用不同 `VERIFY_CDP_PORT` 顺序执行，未发现产品代码问题。

### Residual Risk

- 未在 Android 模拟器/真机、iOS、Firefox、封装 WebView 上重跑本次 body-flag 修复；本次独立证据为 headless Chrome。validation 报告的 Android adb 结果仍是上一轮实现者/验证者的证据。
- 外层 `RuntimeFrameBoot` 的失败重试（`retry`）未做端到端故障注入；按 unmount cleanup 代码路径应正确移除旧 flag。
- `usePlayerFlag` 没有引用计数：同一 document 若未来同时挂载两个 `RuntimeLoading`/`RuntimeFailure`，先卸载的一个会移除共享 body class。当前 outer boot 与 inner player 分属不同 document，不触发；新增同文档双实例前需改为计数/状态化。
- `body.runtimeStarting` 是文档级选择器，会覆盖该 document 内任意 `.player`；当前每个 document 只有一个 player。
- fullscreen 未测试；body 选择器与旧 `.player` 选择器在 fullscreen 下走同一祖先链，按 CSS 推导应无差异。
- 上一轮已记录的 P3（非对称安全区基准、启动无屏幕内取消、56px 旧规格、原生横屏校验缺口、注释缩进）仍存在；本 addendum 不重复改变其结论。

### Verdict

- `PASS`（validation P2 已修复并有独立重渲染/失败/退出证据；无 P0/P1/P2。新增 3 条 P3 仅为测试强度与文件格式，可记录后交付。）