# Review Report

## Context

- PR: #132 `fix: drive turned sheets from pointer events when touch is unavailable`（branch `fix/pointer-sheet-scroll`）
- Base SHA: `ba74e2e` (`origin/main`)
- Head SHA: `e3f745c`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: 默认（harness 未暴露该设置）
- Context budget: < 300k tokens
- Review round: `R1`
- Review pass: `diff` + `feature-audit` + partial `validation`（headless Chrome 对已运行的 5173 dev server；无真机）

## Verification Summary

| 检查 | 结果 |
| --- | --- |
| `git diff --check origin/main...HEAD` | **exit 2**：`.changeset/pointer-sheet-fallback.md:6: new blank line at EOF.` |
| `node --test apps/web/src/rotated-scroll.test.js` | 8 pass / 0 fail |
| `pnpm test:web` | 398 pass / 0 fail |
| `pnpm --filter @xiaochao/web exec vite build --outDir <tmp>` | 构建成功 |
| `VERIFY_CDP_PORT=9351 VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` | 横屏 13/13 PASS，`SHEET-8 pointerOnly=160`，`SHEET-4 100→320`（拖 220px，恰好 1:1） |
| `LAYOUT=portrait … verify-runtime-sheets.mjs` | 竖屏 8/8 PASS，`SHEET-4 100→305` |
| 真实模块 Node 复现（反射/事件序列） | 见下；复现了 P2-1 与 P3-1/P3-3 的行为 |

## Findings

### [P2] 指针路径假定 `clientY` 已被 orientation 重映射；重映射缺失时同一手势不滚动，跨轴拖动反而滚动弹层 — apps/web/src/rotated-scroll.js:135-159

Trigger：转页（`forcedRotation='cw'`）+ 该浏览器**不派发 Touch 事件**（本次 PR 的目标场景）+ `orientation.js` 没能给 `PointerEvent` 写入 own `clientX/clientY`（`installCoordinateShim` 未运行/在装 shim 时抛错、或 WebView 拒绝 own property——正是 changeset 里“坐标未映射”的那类设备）。

Call path：`pointerDown` 存下 `event.clientX/clientY`（:149）→ 80ms `activatePointer` 或位移 ≥6px 激活（:135-144、:154）→ `pointerMove` 用 `event.clientY - pointer.clientY` 当“布局纵向”增量（:156）→ 直接写 `scrollTop`（:157）。

错误结果（用真实 `rotated-scroll.js` 复现，`innerWidth=390`、sheet 900/300）：

- 未重映射、沿真实布局轴拖 60px（物理 `clientX` 190→130，`clientY` 不变）：`scrollTop` 保持 `100`，完全不滚。
- 未重映射、跨轴拖 60px（物理 `clientY` 300→240，`clientX` 不变）：`scrollTop` 从 `100` 变成 `160`，即用户在弹层上做“横向”手势时弹层被纵向滚走。

Remapped 路径正常（同一复现 100→160），所以问题只在“坐标未映射”分支；但该分支恰是 PR 描述和自己 changeset 声明要覆盖的场景之一，且 `layoutY` 的 Touch 路径已经用 `innerWidth - clientX` 做了同类兜底（:30-32），Pointer 路径没有对应处理。

Affected scenarios：不派发 Touch 且拒绝/丢失 own property 的 WebView；shim 安装失败的转页页面。指针兜底要么无效，要么在手势方向错误时误滚。

Fix：在指针路径记录“本次 pointer 事件是否带 orientation 写入的 own `clientX`”（`Object.prototype.hasOwnProperty.call(event,'clientX')`，与 `layoutY` 同一判据），未映射时把纵向轴换成 `view.innerWidth - event.clientX`；位移阈值、`delta` 和 `pointer.clientX/clientY` 的存点都用同一映射后的轴。补一条单测/浏览器检查走“无 own property 的 PointerEvent”。

### [P3] `SHEET-4`/`SHEET-8` 只断言 `> 100`，无法发现 touch+pointer 双写（本 PR 的主要回归风险）— apps/web/verify-runtime-sheets.mjs:217、:298-314

Trigger：以后有人让两条路径同时激活（例如去掉 `start` 里的 `clearPointer()`，或事件顺序变化）。

Call path：`SHEET-4` 只检查 `scrolled > 100`；实际 220px 拖动得到 `100→320`，若同时被 pointer 再写一次会变成 `540`，同样 `>100` 而 PASS。`SHEET-8` 只验证 pointer-only 能滚，没有 touch 事件参与。

错误结果：本次改动最核心的“不能双滚”没有自动断言；`pnpm test:web` 也完全不执行该脚本（脚本需要 dev server + Flash 样例），新增的 timer/orphan/pointercancel 逻辑在 CI 里零覆盖。

Affected scenarios：回归保护；不改变当前 headless 结果（当前实测 320 = 220px 拖动，无双滚）。

Fix：把 `SHEET-4` 改成断言 `scrolled === 100 + 220`（或 ±2px 容差）；在 `rotated-scroll.test.js` 增加 `pointerOnly`、`pointercancel 后不再滚`、`touch 主路径 + pointer 同时到达只滚一次`、`pointer 先激活后延迟 touchstart 不跳变` 四个用例（可直接复用现有 fake doc 写法）；`SHEET-8` 增加一个 `target = #root`、`elementFromPoint` 命中 sheet 的 pointer 变体，覆盖 root 重定向在 pointer 路径下的映射。

### [P3] `pointerDown` 不检查已有 `drag`，事件顺序反过来时两条路径会同时写 `scrollTop` — apps/web/src/rotated-scroll.js:145-151

Trigger：某 WebView 对同一触点先派发 `touchstart` 再派发 `pointerdown`（非规范顺序；本 PR 目标正是不明实现的 WebView），或以后有人手动补发 pointer 事件。

Call path：`start` 已建立 `drag`（:111-113）→ 之后 `pointerDown` 执行 `touchSeen=false; clearPointer(); pointer=…`（:147-150），把“touch 已接管”的状态抹掉 → 80ms 后 `activatePointer` 的守卫 `(touchSeen && !pointer.orphan)` 通过（:136）→ 两条路径同时持有 `scroller`。

错误结果（真实模块复现）：`touchstart 200 → touchmove 170` 得 `130`；插入 `pointerdown(170)` 并等 80ms 后，`pointermove(140)` 与 `touchmove(140)` 都继续写 `scrollTop`（最终 160）。两者锚点不同，最多可相差激活阈值 6px，后续每个事件互相覆盖；若未来改动锚点/阈值，就会放大成可见跳动。

Affected scenarios：非规范事件顺序的 WebView；调试/测试里手动派发 pointer 之后的真实触摸。

Fix：`pointerDown` 开头 `if (drag) return`（或 `start` 建立 drag 后让 pointer 永久让位到本次联系人结束）；`activatePointer` 也加 `if (drag) return`，把“同一时刻只有一个 writer”写成显式不变量。

### [P3] raw `clientX` 兜底实际只覆盖 `#root` 之外的 target，与 changeset 的“screenX=0 / 全屏重定向”说法不符，且对这些 target 映射方向是错的 — apps/web/src/rotated-scroll.js:22-33、.changeset/pointer-sheet-fallback.md:6

Trigger：维护者按 changeset/注释理解该分支的适用范围；或页面存在挂到 `document.body`（`#root` 之外）的可滚动弹层。

Call path：`orientation.js` 的 window capture 对 `containsTarget`（`#root`、`body`、`documentElement`、root 子树）一律写 `__xiaochaoLayoutTouches`，`layoutY` 第一分支直接返回 stash（:23-24）→ 只要 target 在 root/body/html 内，raw 分支不可达；反过来，target 在 `#root` 之外（例如 `KeypadPiece` 的 `getContainer` 回退到 `document.body`，`apps/web/src/runtime/KeypadPiece.jsx:53`）时 raw 分支会命中，但该元素并没有被 CSS 旋转，`innerWidth - clientX` 不是它的纵向轴。

错误结果：`screenX=0` 与全屏重定向两个已由 stash 覆盖的场景被重复宣称修复；真正会走 raw 分支的 `body` portal 弹层会按旋转轴滚动（与改动前的 `-screenX` 同样错误，非新回归，但“fallback 正确性”未被验证）。

Affected scenarios：body portal 的可滚动弹层；shim 安装失败时 raw 分支才是有效兜底（此时 Pointer 路径见 P2-1）。

Fix：把注释/changeset 改成“仅在 orientation 未写 stash 时（shim 未安装/失败、target 在 `#root` 外）使用原始 `clientX`”；若确实要支持 body portal，改为按 target 是否在 `#root` 内选择映射或在 `containsTarget` 语义上统一，并补一个 raw 分支的直接单测（无 stash、无 own `clientX`、`screenX=0`）。

### [P3] 空白检查未通过：changeset 末尾多一个空行 — .changeset/pointer-sheet-fallback.md:6

Trigger：按 `AGENTS.md` 提交前运行 `git diff --check`。

错误结果：`git diff --check origin/main...HEAD` exit 2，`new blank line at EOF`；改动内容本身（patch bump、双语说明）匹配仓库 changeset 约定，仅末尾 `\n\n` 多余。

Fix：去掉文件末尾多余空行。

## Notes On The Reviewed Behaviour

- 双滚（正常触摸路径）：真实 Chrome 220px 拖动 `scrollTop 100→320`（1:1），`SHEET-8` pointer-only 100→160；单元复现中 `touch 主路径 + pointer` 也只滚一次，`clearPointer()` 的行为符合预期。
- 定时器清理：`pointerup`/`pointercancel`/卸载 cleanup 都清 timer；`pointercancel` 后 `pointermove` 不再滚（复现 100 不变）。
- 延迟 `touchstart`：pointer 先激活、touchstart 后到会清掉 pointer 并由 touch 接管，复现最终 160，无跳变/双滚。
- `openPopupScroller` 的 popup 归属语义由 `scrollerAt` 原样保留，`SHEET-7` 仍 PASS；pointer 与 touch 共用同一选容器逻辑。
- 改动范围仅 4 个文件，无无关文件/生成物；`docs/ui-development-standards.md` 新增说明与实现基本一致（除 P3-4 的适用范围表述）。

## Residual Risk

- 用户报错的具体浏览器/WebView 仍未知；本次只在 headless Chrome 390×844（转页）与竖屏 390×844 验证，未在 Android/iOS 真机、封装 RN WebView、Firefox 上跑。
- 未进入真实 fullscreen（SHEET-5/6/8 都是合成事件）；全屏 top-layer 下的 pointer 坐标与高频率 pointermove 未验证。
- 指针路径 preventDefault 不能阻止浏览器合成器自身的原生滚动；若存在“派发 pointer 但仍做原生滚动”的 WebView，`scrollTop` 手写 + 原生滚动可能叠加。本次没有该设备的证据，仅列为风险。
- `verify-runtime-sheets.mjs` 不在 `pnpm test:web`/CI 内，新增路径的常规回归保护仍依赖人工运行 dev server。
- 未验证 `SHEET-8` 在竖屏（无转页）下的行为；该脚本竖屏分支不执行它。

## Decision

- `fix_required`（P2-1 为指针兜底在“坐标未映射”分支的实际错误行为；P3 建议随本 PR 一并处理，其中 P3-3/P3-4/P3-5 成本很小。无 P0/P1，无 Android 平台验证阻塞。）