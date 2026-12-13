# Review Report

## Context

- PR: #130（repo `Chao-qin/bawanggame`，branch `fix/fullscreen-sheet-scroll`）
- Base SHA: `466c6ed`（`origin/main`）
- Head SHA: `c3b2171`（`fix: keep a scrollerless popup from moving the sheet below`；前一个 head 为 `f969b75`）
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default（harness 未暴露该项设置）
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `validation`（headless 浏览器回归 + 单测 + 真实 `adb` 触摸的部分观察）

## Findings

无 P0/P1/P2。以下为 P3 记录项。

### [P3] 两条新回归各自只覆盖一半回退路径 — `apps/web/verify-runtime-sheets.mjs:220-298`

Trigger -> call path/state -> incorrect result -> affected scenario.

- **Trigger**：分别回退 `orientation.js` 的 root-target 映射，或回退 `openPopupScroller` 的“最上层无滚动容器即返回 null”。
- **Call path**：`SHEET-5` 的 root 目标事件即使没有被 `orientation.js` 映射，`dragScroller` 仍会走 `openPopupScroller` 并找到 sheet（`scrollTop 100 → 160`），所以它不能单独证明映射分支；`SHEET-7` 用 `elementFromPoint` 命中假弹层，先被 `dragScroller` 的 `hit.closest(POPUPS)` 守卫拦下并返回 `under = null`，因此不会执行到 `openPopupScroller` 的 `return null`。
- **Wrong result**：删除 `containsTarget` 的 root 分支，或删除 `openPopupScroller` 的 `return null`，现有回归仍可能全绿；前者让用户浏览器重定向场景退化为仅弹层兜底，后者让“无映射点”路径重新滚到 sheet。
- **Affected scenario**：后续维护与故障回归；当前运行行为正确。
- **Fix**：`orientation.test.js` 增加 root 目标事件的 stash 断言；`SHEET-7` 增加一个没有映射点（例如目标事件不带 stash）的分支，直接验证 `openPopupScroller` 只扫描最上层并返回 null。

### [P3] 非 `POPUPS` 模态层（`.exitConfirm`）仍可能让 sheet 在下面滚动 — `apps/web/src/rotated-scroll.js:59-76`、`apps/web/src/App.jsx:438-448`

Trigger -> call path/state -> incorrect result -> affected scenario.

- **Trigger**：退出确认 `.exitConfirm` 与设置 sheet 同时打开，且触摸被重定向到 `#root`。
- **Call path**：`dragScroller` 命中确认框内部元素，`hit.closest(POPUPS)` 为 null（`.exitConfirm` 不是 `.adm-popup`/`.adm-center-popup`）→ `under` 为 null → `openPopupScroller` 选中 sheet 并滚动。
- **Wrong result**：手指在确认框上拖动，下面的 sheet 滚动。
- **Affected scenario**：正常返回流程先关 sheet 再弹确认（`closeOverlay`），本轮未构造出共存状态；若存在其它路径让二者共存，则该问题可达。
- **Fix**：把 `.exitConfirm` 等应用内模态层纳入“命中即拥有手势”的判定，或给 `openPopupScroller` 增加一个“当前有模态层时返回 null”的守卫。

### [P3] 顶层弹层只按 `display:none` 判可见，可能挡住宿主 sheet — `apps/web/src/rotated-scroll.js:44-57`

Trigger -> call path/state -> incorrect result -> affected scenario.

- **Trigger**：一个尺寸为 0、`visibility:hidden`、`opacity:0` 或关闭动画中的 `.adm-popup` 排在 sheet 之后，且没有纵向滚动容器。
- **Call path**：`openPopupScroller` 从 DOM 末尾找到该顶层弹层，`display` 不是 `none`，扫描无滚动容器后直接 `return null`。
- **Wrong result**：这是失败安全方向——不会滚错层，但手指在 sheet 上的重定向拖动完全失效，直到该弹层卸载。
- **Affected scenario**：全屏重定向 + 弹层关闭动画/隐藏态共存；未实测到。当前页面实测只有 sheet 一个弹层。
- **Fix**：用 `visibility`/`opacity`/`getClientRects().length` 或 `elementFromPoint` 复核顶层是否真正可见，再决定是否返回 null；或只在弹层真正覆盖触摸点时短路。

### [P3] 重定向兜底在每次 touchstart 全量扫描弹层 — `apps/web/src/rotated-scroll.js:44-57`

Trigger -> call path/state -> incorrect result -> affected scenario.

- **Trigger**：全屏重定向导致映射点缺失或 `elementFromPoint` 返回根元素，且 sheet 内容较大。
- **Call path**：`openPopupScroller` 对顶层弹层的所有后代调用 `getComputedStyle` + `getBoundingClientRect`，直到找到滚动容器。
- **Wrong result**：单次手势开始时产生 O(弹层元素数) 的强制样式/布局读取，低端机可能首帧卡顿；仅兜底路径。
- **Affected scenario**：低端机全屏 + 大设置页；未做帧时间测量。
- **Fix**：优先用 `elementFromPoint` 结果；兜底缓存上一次的滚动容器并在弹层关闭时失效，或只检查已知内容节点。

## Verification

### A. Android 模拟器（Chrome 124 / CDP 9222 / Vite 5173）— **未完成（部分观察）**

- 环境：`sdk_gphone64_arm64`（Android 15 / API 35），物理 1080×1920，dpr 2.625；验证时为原生横屏（`user_rotation=1`），Chrome 视口 `732×308` CSS，未进入 fullscreen（`document.fullscreenElement === null`）。
- 可见目标按 `document.visibilityState` 选取：8 个 page target 中只有 1 个 `visible`（其余 `Runtime.evaluate` 超时），实际页面为 `http://127.0.0.1:5173/#/play/flash/fruit-madness.swf?tab=flash&name=Fruit+Madness`；`/json/list` 中该 target 的 URL 是旧值，证实不能按列表 URL 选目标。
- 真实 adb 操作：`input tap 58 392` 展开工具栏（CSS→物理 y 偏移实测 ≈190），`input tap 1218 292` 打开 设置 sheet；DOM 读到 `.runtimeSettingsTabs > .adm-tabs-content` `clientHeight 251 / scrollHeight 263`。sheet 能打开，但没有完成真实手指滚动（该 tab 只有 12px 可滚），也未进入 native/forced fullscreen。
- 未观察到 `event.target === #root`，没有 fullscreen 滚动/截图证据；按时间要求不阻塞，列为残余风险。
- 结束状态已恢复：`user_rotation=0`，视口 `412×628`，`document.fullscreenElement === null`，sheet 已关闭；`localStorage` 的 `landscape` 布局未改动。
- 截图：`/private/var/folders/s9/gp4l6bj941b74q3x86mq3ng40000gn/T/xc-fullscreen-validation/shots/00-current-landscape.png`、`.../shots/99-restored-portrait.png`。

### B. Headless 浏览器回归（head `c3b2171`）— **PASS**

- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → **12/12 PASS**：
  - `SHEET-4 {scrolled:320}`、`SHEET-5 {retargeted:160}`、`SHEET-6 {blindRetarget:160}`、`SHEET-7 {sheltered:100}`。
- `LAYOUT=portrait ...` → **8/8 PASS**（单独运行时；与 `pnpm test:web` 并行的一次运行出现 `timeout Runtime.evaluate`，单独重跑全绿，属资源竞争而非产品失败）。
- `SHEET-7` 的差分含义：假 `.adm-popup` 被追加为最后一个弹层、`elementFromPoint` 返回其子节点、起点 `scrollTop=100`，断言仍为 100。旧逻辑（f969b75）在假弹层无滚动容器时会继续找到 sheet 并滚动；`c3b2171` 的 `hit.closest(POPUPS)` 守卫使 `under = null`，不再走弹层兜底，断言通过。
- `SHEET-5` 仍不是 `orientation.js` 映射的差分测试（见 P3 第一条）：回退映射但保留弹层兜底时它仍会 160。

### C. 单测与既有回归 — **PASS**

- `node --test apps/web/src/orientation.test.js apps/web/src/rotated-scroll.test.js` → **15/15 pass**（`rotated-scroll` 8/8，含 root-target 用例；`orientation` 7/7）。
- `pnpm test:web` → **397/397 pass**（head `c3b2171`）。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ VERIFY_J2ME_FILE='三国赵云传之初出茅庐-2.jar' VERIFY_MRP_FILE='1000_240320_gld.mrp' node apps/web/verify-runtime-saves.mjs` → **17/17 pass**（带 fixtures，无 SKIP；该结果在 `c3b2171` 提交前的工作树运行，内容与提交的 scroll 相关改动一致，saves 链路不经过本次改动的触摸回退）。
- `git diff --check 466c6ed..c3b2171` 仍有 `.changeset/fullscreen-touch-retarget.md:6: new blank line at EOF.`（仅空白，建议提交前修掉）。

### D. 错误/隐藏弹层选择 — **代码复核 + `SHEET-7` 覆盖**

- 映射点命中弹层：`c3b2171` 由该弹层拥有手势，即使它没有纵向滚动容器也不会落到 sheet（`SHEET-7` 覆盖）。
- 映射点缺失：`openPopupScroller` 只扫描最上层非 `display:none` 弹层，无滚动容器即返回 null；不再滚到下层。
- 仍存在：`.exitConfirm` 不在 `POPUPS` 内；若它与 sheet 同开，映射点路径仍会落到 sheet（P3）。`body`/`documentElement` 已在 `orientation.js` 放行（`containsTarget`），此前的死路径已修复。
- 运行页面实测弹层集合只有设置 sheet 一个；未构造出确认框与 sheet 共存的真实状态。

### E. 结论边界

合成 `TouchEvent` 只能证明“代码在事件被重定向到 `#root` 后能工作”，不能证明用户浏览器真的会重定向。模拟器 Chrome 124 未复现该重定向，也未完成全屏真实触摸。用户设备上确认问题所需的最小日志：fullscreen 下 `window` capture 记录的 `touchstart.target`（预期 `#root`）、`readLayoutTouches(event)` 是否存在、sheet `scrollTop` 前后值；若 `target === #root` 但 stash 为空，则 P3 第一条为真问题。

## New Head Changes

`c3b2171` 在原 `f969b75` 之上提交了此前工作树的修复：

- `orientation.js`：`containsTarget` 放行 `body`/`documentElement`。
- `rotated-scroll.js`：命中 `POPUPS` 的层级拥有手势（`hit.closest(POPUPS)` 时返回 `under`）；`openPopupScroller` 只扫描最上层可见弹层，无滚动容器即 `return null`。
- `verify-runtime-sheets.mjs`：新增 `SHEET-7`，并把 `SHEET-5/6` 合成触摸的 `screenX/screenY` 置 0。
- `.changeset` 文案小改；新增未跟踪 `docs/reviews/2026-12-13-fullscreen-touch-retarget-r1.md`（R1 diff review 记录，不属于本 PR 源码）。

本报告以 `c3b2171` 为最终判定；`f969b75` 的旧结果仅保留为前后对比，不再作为交付证据。

## Residual Risk

- **未验证的平台或场景**：
  - 用户浏览器真实 fullscreen 触摸重定向（`#root`/`body`/`documentElement`）未在目标设备观察；模拟器 Chrome 124 未复现。
  - 模拟器真实 adb 的 fullscreen sheet 滚动、native 与 forced-turn 完整手势未跑完；只有打开 sheet 的真实 tap。
  - iOS Safari、Firefox、RN WebView 的全屏重定向行为未测。
  - `.exitConfirm` 与 sheet 共存、0 尺寸/隐藏态弹层遮挡、低端机兜底扫描帧时间未实测。
- **外部依赖**：Vite dev server 5173 与模拟器 Chrome CDP 9222 由外部会话维持；`/json/list` URL 会过期，必须按 `document.visibilityState` 选目标。
- **仍需人工确认**：`SHEET-5` 增加映射点断言；`SHEET-7` 增加无映射点分支；`.changeset` 末尾空行；最终 PR 是否清理未跟踪的 R1 review 文档（不应进入 PR）。
- **P3**：回归差分覆盖不完整；`.exitConfirm` 不在模态判定内；顶层可见性只查 `display`；兜底扫描成本。

### P2 Risk Acceptance (required only when P2 remains after R3)

- 不适用（无 P2）。

## Decision

- `pass`

`c3b2171` 已修复 R1 的 P2（无滚动容器弹层不应滚动下层 sheet），`SHEET-7` 差分通过（`100 → 100`），横屏 12/12、竖屏 8/8、单测 15/15、`pnpm test:web` 397/397、saves 17/17。无 P0/P1/P2；真实设备 fullscreen 重定向与模拟器全屏真实触摸未复现，列入残余风险；4 条 P3 建议合并前或后续任务处理。