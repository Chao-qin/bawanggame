# Review Report

## Context

- PR: #130 `fix: scroll sheets when fullscreen retargets touches`
- Base SHA: `466c6ed` (origin/main)
- Head SHA: `f969b75`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: 低 reasoning
- Context budget: 模型上限内，审查上下文 < 300k tokens
- Review round: `R1`
- Review pass: `diff` + `feature-audit`（未执行 validation pass：真机无法复现全屏重定向，浏览器侧只做了只读冒烟，见 Verification）

## Findings

### [P2] 目标弹层没有可滚动后代时，兜底会滚动它下面另一个弹层 — apps/web/src/rotated-scroll.js:68-70

Trigger：横屏（`forcedRotation='cw'`）+ 全屏浏览器把触摸 target 重定向到 `#root` + `elementFromPoint` 命中了最上层弹层，但该弹层内没有纵向滚动容器（antd `Picker` 的 `.adm-popup.pickerPopup` 轮盘列是 `overflow: hidden`；`.adm-center-popup` 确认框内容通常也不滚；或命中的是 `.adm-mask`）。

Call path：`installTurnedScroll.start` → `dragScroller` → `turnedScroller(event.target=#root)` 返回 `null` → target 命中 root 分支 → `elementFromPoint` 返回 picker 内部节点 → `turnedScroller(hit)` 返回 `null` → `under || openPopupScroller(doc, view)` 无条件执行 → `openPopupScroller` 倒序跳过 picker，取到更早挂载的设置面板 `.runtimeSettingsTabs > .adm-tabs-content`。

错误结果：手指在 picker/确认框/遮罩上纵向拖动时，下方设置面板的 `scrollTop` 被改写，并在 `touchmove` 中 `preventDefault()`；picker 轮盘与遮罩手势被劫持，背景弹层可见地跳动。这不是“没有更好选择”的盲区：`elementFromPoint` 命中了一个明确的弹层，代码知道手指不在下层面板，却仍回退到它。

Affected scenario：`RuntimeSettingsSheet` 的「模拟器」页打开 `Picker`（`EmulatorSettings`，picker popup 晚于设置 sheet 挂载，DOM 顺序在下层却 z-index 更高）；设置面板上弹出的确认框；全屏重定向浏览器里在遮罩上拖动。可用仓库模块复现：构造 `[sheetPopup, pickerPopup]`、`elementFromPoint → pickerColumn`、`touch target = #root`，`sheetContent.scrollTop` 从 0 变为 40。

Fix：把兜底限定在“没命中任何弹层”时。例如 `const hitPopup = hit?.closest?.(POPUPS)`；当 `hitPopup` 存在且 `under` 为空时返回 `null`（或只在 `hitPopup` 内找），仅当 `hit` 为空、是 root/body/全屏元素或不属于任何 popup 时才调用 `openPopupScroller`。同时建议要求候选 scroller 的 `getBoundingClientRect()` 与映射点相交，并保持 `turnedScroller` 的“横向列表优先”语义。

### [P3] 全屏 root 映射（本次核心改动）没有直接测试，SHEET-5 在缺少该映射时仍会通过 — apps/web/src/orientation.js:64-67, apps/web/src/rotated-scroll.test.js:112, apps/web/verify-runtime-sheets.mjs:220-268

Trigger：`containsTarget` 对 `event.target === #root` 的映射被移除或写错。

Call path：`onEvent` 不再为 root 目标写入 `__xiaochaoLayoutTouches` → `dragScroller` 的 `point` 为空 → 走 `openPopupScroller` → `layoutY` 退回 `-screenX`。SHEET-5 的合成触摸带的 `screenX` 可用，因此断言 `retargeted > 100` 仍然成立。已用仓库模块验证：无 stash 时同一手势仍得到 `scrollTop = 60`。

错误结果：自动化无法发现“root 不再映射”的回归；orientation.test.js 也没有任何 target 为 `#root` 的用例，新增单测虽然间接依赖 stash（其 `doc` 没有 `querySelectorAll`），但 stash 是测试自己写死的，并未经过 `installCoordinateShim`。

Fix：在 `orientation.test.js` 增加用例：turned + target=`#root` 时 `readLayoutTouches(event)` 存在且坐标等于映射值；并让 SHEET-5 的 `Touch` 使用 `screenX: 0`（或断言 stash/`elementFromPoint` 路径被使用），使该检查只能在 root 映射生效时通过。

### [P3] `body`/`documentElement` 分支被接受但 orientation 不映射，缺少映射点时静默降级 — apps/web/src/rotated-scroll.js:65, apps/web/src/orientation.js:67

Trigger：浏览器把触摸重定向到 `<body>` 或 `<html>`（`dragScroller` 明确接受这两者），且 WebView 的 `screenX` 恒为 0（仓库已有记录）。

Call path：`containsTarget(body/documentElement)` 为 false → 不写 `__xiaochaoLayoutTouches` → `dragScroller` 直接 `openPopupScroller` → `start` 的 `layoutY` 退回 `-screenX`（常量 0）或 remapped clientY（document 级监听拿不到）。

错误结果：这类浏览器上弹层选择退化为“最后一个弹层猜测”，拖动量恒为 0，仍然不能滚动；注释宣称支持的 body 路径实际不可用。

Fix：二选一——把 `doc.body`、`doc.documentElement` 也纳入 `containsTarget`（坐标属于被旋转页面，映射是合理的）；或在 `dragScroller` 去掉这两个分支并在注释中明确只支持全屏元素 `#root`。

### [P3] `openPopupScroller` 的扫描语义与 `turnedScroller` 不一致，且每次重定向 touchstart 全量扫描 — apps/web/src/rotated-scroll.js:44-57

Trigger：最后一个可见 popup 内含横向滚动容器（`scrolls` 命中 `overflowX`）且其内部有纵向滚动后代；或 popup 无滚动后代。

Call path：`openPopupScroller` 对横向容器 `continue` 后继续遍历其后代，`turnedScroller` 则是横向祖先直接 `return null`（横向手势优先）。因此兜底会在“应让给横向列表”的场景选中一个纵向后代。

错误结果：可能滚动横向轮播里的子列表，或滚动手势落在并非用户所指的容器上；另外每个被重定向的 touchstart 都对 popup 全子树调用 `getComputedStyle`（首个可滚动元素前停止，本仓库 sheet 约几十个节点，暂未测量真机开销）。

Fix：遇到横向滚动容器时跳过整棵子树；只接受矩形与映射点相交的候选；如保留全量扫描，补充一次低端 Android 的 touchstart 耗时记录，或改为缓存 selector 结果并在 popup 变更时失效。

### [P3] changeset 文案与验证范围不准确 — .changeset/fullscreen-touch-retarget.md:1-6

- “`rotated-scroll.js` 会在**按钮目标**下……” 措辞错误，实际条件是“触摸目标被重定向到根元素/全屏元素（`#root`）”。
- “新增全屏重定向触点的浏览器回归检查”略有夸大：`verify-runtime-sheets.mjs` 的 SHEET-5/6 只 `dispatchEvent` 合成 `TouchEvent`（target=`#root`），从不调用 `requestFullscreen`，也没有进入 top layer，真实全屏重定向仍只有实现者的模拟器人工观察。
- 证据里的 `test:web 396/396` 与 HEAD 不符：本次在 HEAD 实测为 397/397（新增用例计入）。

Fix：修正 changeset 用词（“根元素目标”），把“浏览器回归检查”表述为“合成重定向触摸的回归检查”，并更新验证计数。

## Verification

- Commands:
  - `git diff --check` → 无输出（exit 0）
  - `node --test apps/web/src/rotated-scroll.test.js` → 8/8 pass
  - `pnpm test:web` → 397/397 pass（HEAD，含新增用例）
  - `pnpm --filter @xiaochao/web exec vite build --outDir <临时目录>` → 构建成功（未写入仓库 `public/`）
  - `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 全部 PASS（SHEET-0…SHEET-6，landscape）
  - `LAYOUT=portrait VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 全部 PASS（无 SHEET-5/6，portrait）
  - 使用真实 `rotated-scroll.js` 的 Node 复现：无 stash 时 root 目标仍滚动 60（证明 SHEET-5 不隔离 root 映射）；上层 picker 无滚动容器时下层 sheet 被滚动 40（证明 P2 路径）
- Device/runtime: macOS + Chrome headless（CDP，390×844 触摸仿真）对 Vite dev server；未进入真实 fullscreen，未使用真实 Android 设备。
- Result: diff 无空白/生成物问题，改动仅 6 个文件，工作树干净；核心滚动链路在合成条件下可用，但存在 P2 兜底误选弹层。

## Residual Risk

- 未验证的平台或场景：
  - 真实全屏触摸重定向（top layer、真实 `Touch` 对象、真实 `elementFromPoint`）未复现；SHEET-5/6 是合成事件，Chrome 模拟器上“正常/旋转全屏可用”无法证明用户浏览器修复。
  - 用户实际浏览器/WebView 型号与版本未知，根因（target 重定向）仍属推断。
  - 真实 Android 低端机上的 touchstart 扫描耗时未测量。
  - 全屏 + picker/对话框叠加场景未在真机验证（P2 由代码路径与 Node 复现支撑）。
- 外部依赖：`antd-mobile` 5.43.0 Popup/Picker/Dialog 的 DOM 结构（`.adm-popup`、`.adm-center-popup`、`display:none` 关闭态、`destroyOnClose`/`forceRender`）是兜底选择的前提。
- 仍需人工确认：用户在问题浏览器上安装本次构建后，全屏横屏设置面板能否正常滚动；`containsTarget` 现在也会重映射“target 为 #root 的鼠标/点击事件”（未发现消费 clientX/Y 的此类监听），需在真机确认无副作用。
- 无 P0/P1。

## Decision

- `fix_required`（P2 修复后重新执行 diff review + feature audit；P3 建议同轮处理）

---

# R2 Review

## Context

- PR: #130 `fix: scroll sheets when fullscreen retargets touches`
- Base SHA: `466c6ed` (origin/main)
- Head SHA: `c3b2171`（R2 diff 范围 `f969b75..c3b2171`）
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: 低 reasoning
- Context budget: 模型上限内，审查上下文 < 300k tokens
- Review round: `R2`
- Review pass: `diff` + `feature-audit` + `validation`（浏览器触摸冒烟；真机仍无法复现）

## R1 Findings Resolution

| R1 finding | 状态 | 证据 |
| --- | --- | --- |
| [P2] 无滚动容器的上层弹层让下层 sheet 滚动 | **已修复** | `dragScroller` 在 `hit.closest(POPUPS)` 时返回 `under`（可为 null），不再回退；`openPopupScroller` 只扫描最后一个可见 popup，无纵向容器即返回 null。真实模块复现：手指在 picker → `sheet.scrollTop` 保持 100（R1 为 40）；手指在 sheet 内容 → 140；盲命中 + 顶层无滚动 popup → 100。SHEET-7 通过。 |
| [P3] root 映射无直接测试 / SHEET-5 不隔离 | 大部分修复 | SHEET-5/6 改为 `screenX: 0`，缺少 stash 时拖动量为 0，检查会失败；orientation 的 target=`#root` 单测仍未新增。 |
| [P3] body/documentElement 不映射 | 已修复 | `containsTarget` 加入 `doc.body`、`doc.documentElement`；`dragScroller` 的这两个分支现在能拿到映射点。 |
| [P3] openPopupScroller 语义/性能 | 部分修复 | 只扫顶层 popup（工作量下降）；横向容器“跳过但不停止下钻”的差异仍保留（见下）。 |
| [P3] changeset 措辞 | 部分修复 | “按钮目标”已改为“全屏根元素作为 target”；“浏览器回归检查”仍为合成事件表述。 |

## Findings

### [P3] R2 新增分支没有单元测试 — apps/web/src/rotated-scroll.js:47-57,69-73; apps/web/src/orientation.js:67

R2 未改动 `rotated-scroll.test.js`/`orientation.test.js`，因此三处新逻辑只有浏览器侧覆盖或完全无覆盖：

1. `dragScroller` 的 popup 所有权分支（`hit.closest(POPUPS) → return under`）：仅 SHEET-7 覆盖（合成 `elementFromPoint`）。
2. `openPopupScroller` 的“顶层无可滚动容器即返回 null”：SHEET-7 走的是所有权分支，`elementFromPoint` 被替换为 popup 内节点，**没有**触发这条早退；本次只用一次性 Node 脚本验证（盲命中 + picker 顶层 → 100）。
3. `containsTarget` 对 `body`/`documentElement` 的映射：无任何测试。

Fix：在 `rotated-scroll.test.js` 增加“popup 命中但无 scroller → 不滚动下层”和“最后一个可见 popup 无 scroller → null”的用例（可把 `openPopupScroller` 导出或通过 `installTurnedScroll` 驱动）；在 `orientation.test.js` 增加 body/documentElement target 的 stash 断言。

### [P3] “最上层弹层”实际是 DOM 顺序最后一个可见 popup — apps/web/src/rotated-scroll.js:45-58

Trigger：某个 popup 的 z-index 高于另一个但挂载更早（DOM 在前），且后者（DOM 在后）无纵向滚动容器。

Call path：`openPopupScroller` 从 `popups.length - 1` 逆序取第一个 `display !== 'none'` 的 popup，扫描后 `return null`。

错误结果：盲命中场景下，真正可见且可滚动的上层弹层不会被选中，拖动变成无操作；若 DOM 在后的 popup 有其它可滚容器，也可能选到 z-index 更低者。

本应用当前顺序成立：`RuntimeSettingsSheet` 的 `forceRender` popup 在 player 启动时挂载（DOM 早、z 1001），picker/Dialog/确认框随后挂载（DOM 后、z 1004-1010），因此已覆盖的场景无回归。Fix：按 `getComputedStyle(popup).zIndex`（或 `--z-index` 计算值）选最高者，或在注释中明确“挂载顺序即层级顺序”的约束，避免未来新增低 z-index 晚挂载 popup 时静默失效。

### [P3] changeset 仍称 SHEET-5/6/7 为“全屏…浏览器回归检查” — .changeset/fullscreen-touch-retarget.md:5

现文案：“新增全屏重定向触点的浏览器回归检查”。这些检查在普通（非 fullscreen）页面中 `dispatchEvent` 合成 `TouchEvent`（target=`#root`，`screenX: 0`），从不调用 `requestFullscreen`，不进入 top layer，也未使用真实触摸。建议改为“合成全屏重定向触摸的回归检查”，并在 PR 描述里保留“真实全屏行为仅模拟器人工观察”的限定；`openPopupScroller` 横向下钻差异也应同步到 `docs/ui-development-standards.md` 或代码注释。

## Verification

- Commands:
  - `git diff --check f969b75..c3b2171` → 无输出（exit 0）；改动仅 4 个文件，无生成物
  - `node --test apps/web/src/rotated-scroll.test.js apps/web/src/orientation.test.js` → 15/15 pass
  - `pnpm test:web` → 397/397 pass（HEAD `c3b2171`）
  - `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 12/12 PASS（SHEET-0…SHEET-7，landscape）
  - 真实模块 Node 复现（三次）：pick 命中 → `100`；sheet 内容命中 → `140`；盲命中且顶层 picker 无 scroller → `100`
- Device/runtime: macOS + Chrome headless（CDP，390×844 触摸仿真）对 Vite dev server；未进入真实 fullscreen，未用真机。
- Result: P2 的误选弹层路径已消除；sheet 自身拖动、SHEET-5/6 映射路径与 SHEET-7 所有权路径均通过。
- 观察（非阻塞）：本机第一次运行 `verify-runtime-sheets` 时在 SHEET-4 读取 `.adm-tabs-content` 得到 `null`（真实拖动后 sheet 被关闭/卸载，前序 SHEET-2/3 已通过），第二次以 `VERIFY_SCREENSHOTS` 运行 12/12 通过；同一命令在 R1 也通过过，暂判为验证脚本的时序抖动（真实拖动 + `closeOnMaskClick`/scheme 页面切换），未能确定性复现，建议后续给 SHEET-4 增加“sheet 仍打开”的断言以区分产品问题与脚本抖动。

## Residual Risk

- 未验证的平台或场景：
  - 真实全屏重定向（top layer、真实 `Touch`/`elementFromPoint`）仍未复现；SHEET-5/6/7 是合成事件。
  - 用户浏览器/WebView 型号未知，target 重定向仍是推断根因。
  - 全屏 + picker/确认框叠加、DOM/z-index 顺序、真实 Android 低端机 touchstart 开销均未真机验证。
  - SHEET-4 曾单次失败（见上），需在 R3 或后续 CI 中观察是否复现。
- 外部依赖：`antd-mobile` 5.43.0 popup 的 `display:none` 关闭态、`forceRender`、portal 挂载顺序。
- 仍需人工确认：问题浏览器安装新构建后全屏横屏设置面板可滚动；body/documentElement target 的鼠标/点击坐标重映射无副作用。
- 无 P0/P1/P2 未决；R2 发现均为 P3，可记录后交付。

## Decision

- `pass`（R1 的 P2 已通过代码路径、Node 复现与 SHEET-7 验证；剩余 P3 已记录）