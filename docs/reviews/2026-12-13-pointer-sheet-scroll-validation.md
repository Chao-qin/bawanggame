# Review Report

## Context

- PR: #132（`fix/pointer-sheet-scroll`）
- Base SHA: `ba74e2e`
- Head SHA: `e3f745c`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default（harness 未暴露该项设置）
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `validation`（只做独立验证，不重复 diff review / feature audit；源码只读，除本报告外未改动工作树）

范围：转屏（设备竖屏、页面被 90° 旋转）下弹层拖动新增的 PointerEvent 兜底，以及 `verify-runtime-sheets` 的 SHEET-8 覆盖质量。重点检查 pointer-only 是否真的成立、坐标是否按转屏布局映射、是否与 touch 路径双驱动、picker/横向列表是否被误捕获、定时器与 `pointercancel` 清理。

## Findings

### [P3] Pointer 路径无条件信任“已被 orientation.js 映射过”的 `clientY`，没有原始坐标兜底 — `apps/web/src/rotated-scroll.js:132-159`

Trigger -> call path/state -> incorrect result -> affected scenario:

- **Trigger**：只派发 PointerEvent、不派发 Touch 事件的 WebView，且 `orientation.js` 的 `installCoordinateShim` 无法在 PointerEvent 实例上写入 own `clientX/clientY`（`Object.defineProperty` 被拒绝或事件不可扩展）。
- **Call path**：`pointerDown` 保存 `event.clientY`（物理纵轴）→ 80ms 后 `activatePointer` 选中 scroller → `pointerMove` 计算 `event.clientY - pointer.clientY`。此时差值沿物理纵轴，而转屏布局的纵向轴是物理横轴。
- **Wrong result**：横向拖动（用户以为在上下滚）得到 0 位移；纵向拖动会按错误轴滚动。该路径不会抛错，只会“拖不动/拖错方向”，与 touch 路径已有的 `innerWidth - touch.clientX` 兜底不对称。
- **Affected scenario**：本 PR 明确要覆盖的“touch 不可靠的 WebView”；如果该 WebView 同时拒绝改写 pointer 事件坐标，兜底失效。
- **Fix**：给 PointerEvent 也留一份坐标兜底（例如 `orientation.js` 对 pointer 事件 stash 布局点，或在 pointer 侧无法确认映射时用 `innerWidth - event.clientX` 推导布局 Y）。至少在文档/注释中写明该前提，并加一个“pointer 事件未被映射”的负向测试。

### [P3] Pointer 激活没有检查已有 touch drag，且 `pointerDown` 会重置 `touchSeen` — `apps/web/src/rotated-scroll.js:105-159`

- **Trigger**：某个浏览器先派发 `touchstart`、后派发同一手指的 `pointerdown`（Chrome 159 实测顺序是 pointerdown → touchstart，但这是事实观察而非代码保证），或触摸进行中又出现一个 `isPrimary !== false` 的 pointerdown。
- **Call path**：`start()` 已建立 `drag` → 随后 `pointerDown` 把 `touchSeen = false`、清空并新建 `pointer`、启动 80ms 定时器 → `activatePointer` 未检查 `drag`，选中同一 scroller 后激活 → 之后 `touchmove` 与 `pointermove` 同时改写 `scrollTop`。
- **Wrong result**：同一次拖动可能被两套输入各滚一次（双倍滚动）。当前 Chrome 事件顺序下不会触发；`SHEET-4` 真实 CDP 触摸结果 `100 → 320`（恰好 +220）也说明本环境未双驱动。
- **Affected scenario**：事件顺序与 Chrome 不同的 WebView。没有实机证据表明存在，因此不阻塞。
- **Fix**：`pointerDown`/`activatePointer` 增加 `if (drag) return`，或只在没有 `drag` 时重置 `touchSeen`；补一个“touchstart 先于 pointerdown”的单元测试固定该行为。

### [P3] SHEET-8 证明了合成 pointer 路径，但无法证明真实 WebView 的“只发 pointer、不发 touch”场景 — `apps/web/verify-runtime-sheets.mjs:297-314`

- **Trigger**：运行 `verify:runtime-sheets` 的横屏分支。
- **Call path**：SHEET-8 用 `target.dispatchEvent(new PointerEvent(...))` 直接派发；浏览器不会因此补发 Touch 事件（本轮用 window capture 计数确认 `touchstart/touchmove` 均为 0），负向控制也确认没有 pointer 监听时 `scrollTop` 保持 100，因此它确实覆盖了新代码。
- **Gap**：合成事件仍依赖页面内 orientation shim 能改写 PointerEvent 的 `clientY`（实测 pointerdown 的 physical `clientY=422` 被映射为 layout `clientY=171`）。它不能证明“某 WebView 完全不派发 touch”以及“该 WebView 的 pointer 仍可被映射”；后者正是 P3-1 的前提。
- **Affected scenario**：只影响验证信心，不影响当前 headless 行为。
- **Fix**：在目标 WebView/真机上记录一次真实指针事件序列与 `clientY`，或在脚本中加“映射被禁用”的负向用例并断言当前行为（预期失败/明确记录）。

## Verification

### 自动化结果（head `e3f745c`）

| 检查 | 结果 | 关键证据 |
| --- | --- | --- |
| `node --test apps/web/src/rotated-scroll.test.js` | **8/8 PASS** | 含新 `layoutY` 分支与 retarget touch 用例 |
| `pnpm test:web` | **398/398 PASS** | 4.5s，无失败 |
| `LAYOUT=landscape VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` | **13/13 PASS** | `SHEET-0..8` 全 PASS；`SHEET-4 scrolled 320`；`SHEET-8 pointerOnly 160`；`SHEET-5/6 retargeted 160`；`SHEET-7 sheltered 100` |
| `LAYOUT=portrait ... verify-runtime-sheets.mjs` | **8/8 PASS** | `turned:false`；`SHEET-4 scrolled 305` |
| `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-saves.mjs` | **12/12 PASS + 2 SKIP**（覆盖 17 项中的 12 项） | `SAVE-1/2/2B`、`BACKUP-1..4` PASS；`SAVE-3/4/8`、`SAVE-5/6` 因本机无 `VERIFY_J2ME_FILE`/`VERIFY_MRP_FILE` fixture 跳过。**未取得任务描述的 17/17**，属环境缺 fixture，非本 PR 代码路径 |

### SHEET-8 真实性、双驱动与清理（独立补充检查）

在验证脚本副本（`/private/var/folders/.../T/opencode/pointer-extra.mjs`，未提交）中追加 7 项检查，全部 PASS：

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 无 touch 泄漏 + pointer 看到映射后的布局 Y | **PASS** | pointer-only 期间 touch 计数 0；pointerdown physical `clientY=422` 在 document 监听处为 layout `171`，与元素布局中心一致；`scrollTop 100 → 160` |
| 旧代码负向控制 | **PASS** | 在 window capture 阻断 pointer 传播（等价旧代码只监听 touch）后，同一序列 `scrollTop` 保持 100 |
| 同一手指 touch + pointer 混合 | **PASS** | touch-only `100 → 140`；同时派发 pointer 仍为 `140`，无双倍滚动 |
| 迟到的 touchstart 接管 | **PASS** | pointer 先 `100 → 120`；touchend 后 touch 接管到 `180`；随后 stale pointermove 仍 `180` |
| pointer 不捕获横向列表 | **PASS** | 构造 `overflow-x:auto` 的可横向滚动列表，pointer 拖动后 sheet 仍为 100 |
| fullscreen 把 pointer retarget 到 `#root` | **PASS** | `scrollTop 100 → 160` |
| `pointercancel` 清理 | **PASS** | 取消前 160，cancel 后再次 pointermove 仍 160 |

真实触摸的事件顺序（CDP `Input.dispatchTouchEvent`，Chrome 159 headless）实测为 `pointerdown → touchstart → pointermove → touchmove ...`。这解释了为何普通触摸不会双驱动：`touchstart` 在 80ms 前到达并清掉 pointer。真实触摸 SHEET-4 的 `100 → 320`（恰好 +220）也与此一致。

### 环境

- 页面/服务：Vite dev server `http://127.0.0.1:5173/`，`lsof` 确认 cwd 为本 worktree（PID 80165）；`/api`、Flash 资源由另一 worktree 的 8080 服务提供（本任务未改这些路径）。
- 浏览器：Google Chrome 159.0.8154.59，`--headless=new` + CDP `Emulation.setDeviceMetricsOverride {390×844, dpr 2, mobile}` + touch emulation；与 `verify-runtime-sheets.mjs` 默认环境一致。
- Android 模拟器：本机仅有 `xiaochao-api35` AVD，启动后状态为 `offline`，按时间盒要求未继续等待/操作，已停止进程；**本轮无模拟器/真机触摸证据**。
- 只读验证：除本报告外未修改源码；临时脚本均在系统临时目录。

## Residual Risk

- **真实用户浏览器仍未知**：没有目标 WebView/真机样本；无法确认该浏览器是“只发 pointer”“pointer 也不能映射”，还是“touch 事件存在但 `screenX` 恒为 0”。
- **pointer events 可能也不可用**：若目标 WebView 连 pointer 都不派发，本兜底无效；此场景本轮无法构造。
- **P3-1/P3-2 的边界未实测**：pointer 坐标映射失败、touchstart 晚于 pointerdown 的顺序，均只有代码层判断，没有实机证据。
- **全屏真实手势未复测**：SHEET-5/6 与补充的 retarget pointer 均为合成事件；真实 fullscreen + 手指拖动未验证。
- **未验证平台**：iOS Safari、Firefox、封装 RN WebView；Chrome 159 headless 不能替代 Android WebView。
- **saves 17/17 未复现**：本机缺少 J2ME/MRP fixture，只得到 12/12 + 2 SKIP；该路径与本 PR 改动无交集，但任务要求的数字未取得。
- 既有的 touch 路径边界仍存在：`screenX` 恒为 0 且无 stash 时，`axis()` 仍可能退化为常量轴（本 PR 的 `layoutY` 新分支只覆盖 raw wrapper 场景）。

## Decision

- `pass`

无 P0/P1/P2。新增的 pointer 兜底在自动化与独立补充检查中行为正确：SHEET-8 确实只依赖 pointer（touch 计数为 0），坐标使用映射后的布局 `clientY`，旧代码在同一序列下不滚动；touch 仍为主路径，混合输入无双驱动，横向列表与 `pointercancel` 均未被误捕获。剩余三项 P3 为边界/验证覆盖问题，已记录修复建议，不阻塞合并。