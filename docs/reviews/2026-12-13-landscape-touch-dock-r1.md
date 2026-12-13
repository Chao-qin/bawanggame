# Review Report

## Context

- PR: #129 (`fix/landscape-touch-and-dock`, owner `Chao-qin`)
- Base SHA: `98685f9` (`origin/main`)
- Head SHA: `1d5da33`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default (not exposed by the harness)
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `diff` + `feature-audit`（本轮不单独执行 validation；平台行为见 Verification 与 Residual Risk）

## Findings

### [P3] 新增单测只命中事件属性回退，没有覆盖生产首选的 WeakMap / shim 路径 — apps/web/src/rotated-scroll.test.js:86-110

Trigger: 之后有人改动 `orientation.js` 的 `stash()` 键名、`inside()` 判定、window→document 的监听顺序，或 `layoutY` 的 `readLayoutTouches(event)` 首选分支。

Call path: 测试直接在事件上伪造 `__xiaochaoLayoutTouches` 后调用 `installTurnedScroll`（`rotated-scroll.test.js:97-109`）→ 从不加载 `orientation.js` 的 shim，也从不调用 `readLayoutTouches`；而生产顺序是 `installCoordinateShim` 的 window capture（`orientation.js:109-126`）先写 WeakMap，`installTurnedScroll` 的 document capture（`rotated-scroll.js:68-71`）再读（`rotated-scroll.js:22-27`）。

Wrong result: 首选通道若被改坏，7 个单测仍全绿；只有实现者手动/模拟器证据才能发现。当前分支我另做隔离探针（见 Verification）证明这条链路今天是对的，但没有任何回归测试锁住它。测试名 “the layout points stashed on the event by orientation.js” 也高估了覆盖范围——`orientation.js` 并未参与该用例。

Affected scenarios: 只在 `screenX` 恒为 0 的目标 WebView 上暴露；该平台恰好也是只有 stash 可用、事件属性可能被拒（`orientation.js:18-20` 自述）的平台。

Fix: 用 `createOrientationController(fakeWindow)` 装 shim，派发一个 `touchstart`（`screenX: 0`），断言 `readLayoutTouches(event)` 返回布局点，再把同一事件交给 `installTurnedScroll`；或至少把用例拆成“WeakMap 通道”和“事件属性回退”两条并改名。

### [P3] stash 契约在源码头注释、标准文档与 changeset 中的描述不一致 / 已过时 — apps/web/src/orientation.js:10-12、docs/ui-development-standards.md:73-80、.changeset/turned-touch-stash-and-side-dock.md:5

Trigger: 维护者按 `orientation.js` 头注释或 `docs/ui-development-standards.md` 实现新的转页触摸读取器，或按 changeset 理解本次修复。

Call path: 头注释仍写 “a touch reader that needs the turned axis takes it from `screenX` (see rotated-scroll.js) instead of trusting a remapped clientY”；标准文档与 changeset 只说 “`orientation.js` 把映射后的坐标缓存在事件对象上（`__xiaochaoLayoutTouches`），`rotated-scroll.js` 优先读取它”。

Wrong result: 实际实现的首选读取是模块内 WeakMap 经 `readLayoutTouches(event)` 暴露（`orientation.js:18-26`、`rotated-scroll.js:6,23`），事件属性只是同一份点的第二通道。只按文档写 `event.__xiaochaoLayoutTouches` 的读取器，在“事件对象不可扩展、own property 被拒”的 WebView 上会读不到；头注释则会把后来者引回 `screenX`（即本次要修的退化路径）。三处都不提 `readLayoutTouches`。

Affected scenarios: 后续转页触摸读取器、release note 读者、代码考古。

Fix: 把 `orientation.js:10-12` 改为指向 `readLayoutTouches`；在 `docs/ui-development-standards.md` 该条与 changeset 中补一句“模块 WeakMap 经 `readLayoutTouches(event)` 读取优先，事件属性为同一次 dispatch 的第二通道”，并修正 changeset 里“优先读取事件对象”的表述。

### [P3] `changedTouches` / `targetTouches` 的 stash 没有任何读者，仍在每次 touch 事件上分配 — apps/web/src/orientation.js:114-123

Trigger: 游戏画面/弹层上的任意 `touchstart`、`touchmove`、`touchend`（转页时每次都要跑 `onEvent`）。

Call path: `onEvent` 一次性读取三个列表（`orientation.js:114-118`）→ 逐个 `layoutPoints`+`stash`（`:119`）。全仓库对 `__xiaochaoLayoutChangedTouches`、`__xiaochaoLayoutTargetTouches` 只有写入、没有读取；`rotated-scroll.js` 只读 `touches`。`stash` 的 WeakMap 分支也只对 `__xiaochaoLayoutTouches` 生效（`:106`）。

Wrong result: 功能上无错误，但每次 touch 事件多分配 2 个数组和每个触点 2 个点对象（120Hz 触摸移动、多指时更明显），并给后续读者一个“这两份已被消费”的错误暗示。

Affected scenarios: 低端机 MRP/J2ME 游戏内的触摸密集操作。

Fix: 只保留 `touches` 的 stash（保留 `remap` 对三个列表的处理），或在注释里写明另外两份的预留用途。

### [P3] 旧规格仍把“折叠球固定在顶部中间、横屏不可拖”写成现行结论 — docs/superpowers/specs/2026-11-15-simulator-app-shell-design.md:67

Trigger: 维护者按该规格核对横屏折叠球位置，或据此恢复“顶部居中 + 禁用拖动”。

Call path: 该行写 “Superseded by PR #126: … the collapsed toggle is pinned top-centre instead of over the control column”。本 PR 把 `App.jsx` 的横屏 pin 与拖动锁整体回退（`App.jsx:158-179,393-394`），并删除 `mobile-ui.css` 的横屏圆角覆盖（`mobile-ui.css:767-769` 附近），折叠球重新侧边停靠、可拖动。

Wrong result: 规格与当前实现相反；本 PR 已同步 `docs/ui-development-standards.md`，却没给这条历史规格加回退说明。

Affected scenarios: 后续横屏工具栏改造、新人按规格实现。

Fix: 在该行追加一句“v1.2.2 / PR #129 起折叠球恢复侧边停靠并重新允许拖动”，或标注该结论已作废。

## Verification

- Commands（均在 `/Users/huangqinchao/work/project/xiaochao-bawang-wt-landscape-touch-dock`，只读）:
  - `git diff --check origin/main...HEAD` → 干净，无空白错误。
  - `git diff --stat origin/main...HEAD` → 仅 8 个文件（1 changeset、3 个 `apps/web/src` 实现、1 单测、1 verify、1 文档），无 `public/`、`dist/`、APK 等生成物，`git status --short` 为空。
  - `node --test apps/web/src/rotated-scroll.test.js` → 7 pass / 0 fail。
  - `pnpm test:web` → 396 pass / 0 fail（`apps/web/src/*.test.js`、`keyboard`、`runtime`、`runtime/j2me`）。注意 PR 证据写 395/395：base 是 395，本 PR 新增 1 个用例，head 应为 396；请实现者更正证据数字，不影响结论。
  - `esbuild apps/web/src/App.jsx --loader:.jsx=jsx --outfile=/dev/null` → 解析通过（未跑 `vite build`，它会改写 `dist/`/`public/`，违反本次只读约束）。
  - 隔离探针（`node --input-type=module`，`createOrientationController(fakeWindow)` + `installTurnedScroll`，按 window capture → document capture 顺序派发；`screenX` 全程为 `0`）：
    - `touchstart` 物理 `(300,300)` → stash `[[300,90]]`；`touchmove` 物理 `(350,300)` → stash `[[300,40]]`（布局 Y 90→40）；`scrollTop 0 → 50`，即物理右滑让转页弹层向下滚，与 `screenX` 路径同向。
    - 对照组 1（移出 `#root`，无 stash，`screenX` 恒 0）→ `scrollTop` 保持 0：确认这正是本 PR 修掉的旧退化，且只在两条 stash 都缺失时出现。
    - 对照组 2（无 stash，`screenX` 100→150）→ `scrollTop 0 → 50`：`screenX` 回退未被破坏。
- Device/runtime: 无。未重跑 `pnpm verify:runtime-sheets`（需浏览器 + 8080/5173 服务）与 Android adb；这两项采用 PR 证据（landscape 9/9、portrait 8/8；模拟器 adb 转页 sheet `0→143.2`、强制 `screenX=0` 仍 `0→143.2`、原生横屏正常、侧边停靠恢复）。
- Result: diff 与 feature audit 未发现 P0/P1/P2；符号方向、回退优先级、监听顺序与清理均与 `docs/ui-development-standards.md` 的新描述一致。

## Residual Risk

- 未验证的平台或场景：
  - `screenX` 恒为 0 的目标 WebView 只有模拟器证据，没有真机；iOS Safari、Firefox、封装 RN WebView 均未测。
  - 转页与原生横屏下“拖动折叠球”的交互没有自动化检查（`verify-runtime-sheets.mjs` 只测停靠位置，不测拖动）；本轮只核对了坐标链路（pointer 事件被 remap、`getBoundingClientRect` 同步 remap）与默认左停靠的 CSS 计算。
  - 真实刘海/挖孔（非零、非对称 `env(safe-area-inset-*)`）未测；verify 在 insets 全 0 下运行。
  - 全屏、J2ME/Flash 的游戏自请求方向只做了共享代码推断，未单独跑启动 boot。
- 外部依赖：
  - `readLayoutTouches` 依赖 shim 与 `rotated-scroll` 共享同一个 `orientation.js` 模块实例；当前单入口构建满足。若未来拆包/复制导致两份实例，WeakMap 会静默 miss 并退回事件属性（功能仍可用），不会报错，排查时需注意。
  - 若某引擎跨 dispatch 复用同一个 `Touch` 包装对象，`layoutPoints` 会读到已 remap 的坐标而二次映射（`mapped` 只保护 `remap`，不保护 stash）。现有目标引擎（Android Chrome/WebView）按事件新建包装对象，未观察到该行为，仅作风险记录。
- 仍需人工确认：
  - 折叠球恢复侧边停靠后，转页时它会落在物理顶边并可能压住游戏左侧控制列的对应键位（`docs/ui-development-standards.md` 已写明“may float over the game/keys”）。这是用户明确要求的取舍，不是缺陷；建议真机确认遮挡程度可接受。
  - `SHEET-1D` 只覆盖默认左停靠；用户把球拖到右侧后该断言会失败（当前 verify 不拖动，故稳定）。若后续要覆盖右停靠，应按 `data-dock` 计算左右两侧的净空。
  - PR 证据中的 `test:web 395/395` 与 head 实际的 396 不一致，请更正。

## Decision

- `pass`

仅 4 条 P3，均不阻塞合并；建议在 R1 后一并清理（文档与测试契约两条优先）。