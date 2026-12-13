# Review Report

## Context

- PR: #126 (branch `fix/landscape-modal-scroll`)
- Base SHA: `b981e85` (`origin/main`)
- Head SHA: `980c236` (previous round head `107c308`)
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default (not exposed by the harness)
- Context budget: 300k tokens
- Review round: `R2`
- Review pass: `diff` + `feature-audit` + partial `validation` (headless Chrome against the already-running 5173 dev server; no Android/iOS device)

## Findings

### R1 Findings Disposition

| R1 finding | Disposition | Evidence |
| --- | --- | --- |
| P2 toolbars hidden on boot **and failure** removed J2ME/MRP's only on-screen 返回大厅 | **Fixed for the failure state**（v1.2.0 的报障场景）；启动态仍隐藏，降级为 P3（见下） | `mobile-ui.css:695-701` 只留 `.runtimeStarting`；实测 `runtimeFailed` 时工具栏 `visibility: visible`，`elementFromPoint` 在折叠球上命中按钮（即使叠一张 z-150 的失败卡片） |
| P3 collapsed toggle over the left control column | **Resolved by design change**（顶部居中 + 横屏禁用拖动）；新的居中误差见 P3-1 | `App.jsx:161-169`、`mobile-ui.css:767-771`；实测横屏拖拽不再移动 |
| P3 stale strip comments/docs | **Mostly fixed**；`verify-runtime-sheets.mjs:201` 与 `docs/superpowers/specs/2026-11-15-mobile-keypad-feedback-design.md` 未改，且本次新写出两处“失败态也隐藏工具栏”的新旧描述 | P3-3、P3-4、P3-5 |
| P3 dead `body.viewport-landscape .keypadLayer` rule | **Fixed**（规则删除） | `runtime-keypad.css:94-102` 只剩基础规则 |
| P3 inverted axis comment | **Partially fixed**（`rotated-scroll.test.js:53` 已改为不带方向的表述；`verify-runtime-sheets.mjs:201` 仍是反的） | P3-4 |
| P3 SHEET-1/1C assume zero/symmetric insets | **Not fixed**（P3 允许记录后合并） | P3-6 |
| P3 SHEET-1 no longer asserts the `::after` box | **Not fixed**，并且新增的 `boot.toggleCenterDelta` 也没有任何断言 | P3-6 |
| P3 changeset missing trailing newline | **Fixed** | `tail -c 20` 以 `0a` 结尾 |

### [P3] 横屏折叠球在原生横屏（非旋转回退）下偏右 12px，并溢出自己的 44px 工具条盒 — apps/web/src/App.jsx:161-164、apps/web/src/mobile-ui.css:743-749

Trigger: 设备本身就是横屏（`body.viewport-landscape`、`viewportOrientation='landscape'`），视口宽度 ≥ 640px，工具栏处于折叠态。这是 Android Chrome 全屏锁定方向、或用户直接把手机横过来时的常见路径，不经过 `orientation.js` 的 90° 回退。

Call path: `App.jsx:161-164` 横屏分支返回 `{ top: max(10px,safe-top); left: 50%; right: auto; transform: translateX(-50%) }` → `translateX(-50%)` 按工具条 44px 的 border box 居中 → 但 `.runtimeToolbar` 的 Uno shortcut 还带着 `px-2 … sm:px-3`，而折叠态 `runtimeToolbarCollapsed: '… p-0'`（`uno.config.js:27,30`）与它在生成 CSS 里同权重，先后顺序决定胜负。视口 ≥ 640px 时 `sm:px-3` 命中并生效，`p-0` 被覆盖，工具条内容盒左侧留 12px；44px 的按钮从内容盒左缘开始，于是按钮整体右移 12px 并溢出父盒 12px。

Wrong result: 可见的折叠球圆心比 player 圆心偏右 12px（不是“顶部居中”）；按钮右缘比工具条的盒右缘多出 12px。实测（headless Chrome，844×390，Flash “Fruit Madness”，默认折叠）：`player 0..844 cx=422`、`toolbar 400..444 cx=422`、`toggle 412..456 cx=434`（`dx=12`，`offsetLeft=12`），`getComputedStyle(toolbar).paddingLeft='12px'`、`matchMedia('(min-width:640px)').matches=true`。同一份代码在旋转回退里（物理 390 宽 → `sm` 不命中 → `p-0` 生效，padding 0）`toggle cx=422`、`dx=0`。因此本次新增的 `SHEET-1D`（`verify-runtime-sheets.mjs:158-169`，只用 390×844 的物理视口）天然看不到这个偏差；它的名字还声称 “clear of the control columns”，实际只断言了水平中心 ≤1px。

第二个不一致：折叠球以 `left:50%`（整个 player）居中，而展开工具栏（`mobile-ui.css:793-802`）以 `safe-left + (100% − safe-left − safe-right)/2`（安全区内的 stage）居中。左右安全区不对称（刘海/挖孔/宿主注入）时两者相差 `(safe-left − safe-right)/2`，与 `App.jsx:158-160` 注释 “top centre (where the expanded toolbar is)” 不符；`SHEET-1D` 对比的是 player 中心，也测不到这种情形。

Affected scenarios: 原生横屏下的所有运行时（J2ME/MRP/Flash）、桌面宽窗口；带不对称安全区的横屏。纯视觉，不阻塞点击（按钮自身仍是 <button>，可点）。

Fix: 在 `body.viewport-landscape .player .runtimeToolbarCollapsed` 上显式写 `padding: 0`（不要依赖 Uno 类之间的源码顺序），并让折叠态和展开态用同一条水平基准（`left: calc(var(--safe-area-left, 0px) + (100% - var(--safe-area-left, 0px) - var(--safe-area-right, 0px)) / 2)`，或明确记录“折叠球以 player 居中、展开条以 stage 居中”为设计）；给 `SHEET-1D` 增加一个原生横屏运行（844×390，不触发旋转）或至少同时断言 `toggle.top` 与 `toggleCenterDelta <= 1`。

### [P3] J2ME/MRP 启动态仍隐藏工具栏：慢加载/挂住的启动过程没有屏幕内取消入口（R1 P2 的加载半边） — apps/web/src/mobile-ui.css:695-701

Trigger: 从游戏库进入 J2ME 或 MRP 关卡，内核心/脚本仍在加载（`runtimeStarting`）且加载变慢或挂住（弱网、缓存里的 bundle 与 `classes.jar` 预取卡住、CDN 对 35 个脚本中的某一个长时间无响应）。

Call path: `App.jsx:428`（`J2MEPlayer` / `MrpPlayer`）→ `J2MEPlayer.jsx:156` / `MrpPlayer.jsx:83` 在 `loading && !error` 时渲染 `RuntimeStatus.RuntimeLoading`（`RuntimeStatus.jsx:16-19`，只有品牌标记和一行文案，没有任何按钮）→ `usePlayerFlag('runtimeStarting')` 给 `.player` 加类 → `mobile-ui.css:695-701` 把 `.runtimeToolbar` 设成 `visibility:hidden; pointer-events:none`。父层 `RuntimeFrame` 的唯一超时兜底是 `!frameReady` 时的 30s `stalled`（`App.jsx:559-577`），而帧页面在挂载时就把 `RUNTIME_READY_MESSAGE` 发出去了（`App.jsx:487-493`），`frameReady` 在 J2ME 脚本开始加载前就已经为真，所以这个兜底不会覆盖内核心加载阶段。

Wrong result: 整个启动过程（含无超时的挂住）没有屏幕内的“返回大厅/取消”；`RuntimeLoading` 自身没有按钮，工具栏被隐藏。改动前（PR #126 之前）工具栏在启动态是可见可点的，这一半是本次引入的回归。仍在的平台退路是系统返回键/浏览器后退（`App.jsx:296-302` → 确认对话框），所以不是完全锁死；PWA/独立窗口、没有浏览器后退按钮的封装宿主上退路更弱。

Affected scenarios: 弱网或离线的 J2ME/MRP 启动；用户点错游戏想立刻退出；内核心挂住时的长时间等待。

Fix: 三选一：①启动态也保留工具栏（当初隐藏它是为了去掉左侧 56px 竖条造成的接缝，现在 stage 已等于 player、`::after` 已整屏铺底，不再有这个视觉问题）；②给 `RuntimeLoading` 一个“取消/返回大厅”按钮（帧内走 `postMessage`，与 `FlashPlayer.jsx:322` 的 `canReturn` 一致）；③给启动加超时，超时后落到已有 `onLeave` 的 `RuntimeFailure`。同时建议补一条 `SHEET-1E`：`runtimeFailed` 下工具栏必须可见，目前失败态这条 P2 修复没有任何自动检查覆盖（`verify-runtime-sheets.mjs` 只注入 `runtimeStarting`）。

### [P3] 失败态不再隐藏工具栏，但 `docs/ui-development-standards.md` 与 changeset 仍写“启动/失败都隐藏” — docs/ui-development-standards.md:78-80、.changeset/turned-sheet-scroll-and-stage.md:5

Trigger: 维护者或发布说明读者。

Wrong result: `docs/ui-development-standards.md:78-80` 写“A runtime boot **or failure** layer paints the whole player surface …, and the toolbar stays hidden while it does”，changeset 写“启动/失败遮罩覆盖整屏并隐藏工具栏”。`980c236` 之后只有 `runtimeStarting` 隐藏（`mobile-ui.css:698`），失败态保留工具栏（这正是本轮修复的内容）。两处都与代码相反，而且都是本轮行为变更时留下的新描述。

Affected scenarios: 后续改动可能按文档把失败态也隐藏回去（等于回退本轮 P2 修复）；release note 与实际行为不一致。

Fix: 改成“启动时隐藏；失败态保留，因为 J2ME/MRP 的 返回大厅 是失败面板上唯一的屏幕内出口”（`mobile-ui.css:695-697` 的注释已经是这个措辞，照抄即可）。

### [P3] “转 90° 后布局向下 = 屏幕向右”的错误注释仍在校验脚本里 — apps/web/verify-runtime-sheets.mjs:201

Trigger: 以后有人按注释核对轴向。

Wrong result: `// A turned sheet scrolls down when the finger moves right (its own down is the screen's right).` 括号仍是反的：`toLayoutPoint(x,y,width)=[y,width−x]` 加 `translateX(var(--viewport-height)) rotate(90deg)`（`mobile-ui.css:1273-1283`）得到布局 +Y = 物理 −X，即布局的“向下”在屏幕左侧。R1 已指出 `rotated-scroll.test.js:53` 与这里两处；本轮只改了测试那一处，`rotated-scroll.js:14-16` 的正确表述与这里仍然互相矛盾。

Affected scenarios: 仅可读性，但轴向注释写反是这类 bug 最容易被人“修回去”的原因。

Fix: 与 `rotated-scroll.js:14-16` 统一为 “its own down is the screen’s left”。

### [P3] 旧的键盘反馈规格仍要求被删除的 56px 左列 — docs/superpowers/specs/2026-11-15-mobile-keypad-feedback-design.md:33-35、57-59

Trigger: 维护者按规格核对横屏工具栏。

Wrong result: 验收与设计两处仍写 “A collapsed landscape toolbar retains the existing 56px safe-area column on the left so it cannot cover the direction pad” / “Preserve the existing 56px left safe-area column while the toolbar is collapsed in landscape”。PR #126 已删除 `--runtime-toolbar-strip`，折叠球改为顶部居中且横屏不可拖动。R1 要求“要么给运行时留 44px 通道，要么明确记录并更新规格”；本轮做了后者的一半（`docs/ui-development-standards.md:79-80` 记了“无左侧竖条”），但这份带验收条件的规格没跟上。

Affected scenarios: 后续按规格恢复 56px 列会重新引入“游戏偏心 + 启动竖条”，正是本 PR 修掉的问题。

Fix: 在该规格的验收/设计段加一行历史说明：“PR #126 删除 56px 左列，改为顶部居中且横屏不可拖动；折叠球不再落在方向键列内”，或同步改写原句。

### [P3] 校验覆盖仍不完整：安全区假设、`::after` 盒、启动探针里未断言的 `toggleCenterDelta` — apps/web/verify-runtime-sheets.mjs:140-153、158-169

Trigger: 在带刘海/挖孔的横屏设备、非零或不对称 inset 下运行 `verify:runtime-sheets`；或以后有人删掉 `::after { inset:0 }`；或调整折叠球几何。

Wrong result: ①`SHEET-1` / `SHEET-1C` 仍用 `stage.left<=1 && centerDelta<=1` 与 `stage.width>=player.width-1`，在真实 `env(safe-area-inset-*)` 下会误报；②`overlay` 只查 `content/position/background`，`::after` 的覆盖盒仍未验证（名字仍是 “paints the whole player”）；③本轮在启动探针里新读的 `toggleCenterDelta`（`:134`、`:144`）只作为 detail 打印，没有任何断言，而 `SHEET-1D` 只在旋转回退那一遍跑、只比较水平中心——原生横屏的 12px 偏差（P3-1）就是这样漏掉的；启动探针实测该值是 149.77/158（那一刻工具栏还是展开的，`viewportOrientation` 状态尚未落定），也说明它不能直接当断言用。

Affected scenarios: 仅测试覆盖度；不阻塞当前 CI（headless Chrome 的 insets 为 0）。

Fix: 用计算后的 `--safe-area-left/right` 算期望中心；在启动探针里读 `after.inset` 或与挂在 player 上的探针比较；把 `SHEET-1D` 扩成原生横屏 + 旋转回退两种运行，并同时断言 `top` 与可点击/不可拖动。

## Verification

### 本次 reviewer 执行

- `git diff --check`（含 `origin/main...HEAD`）→ exit 0；`git status --short` 为空；HEAD `980c236`，base `b981e85`，R2 范围 `107c308..980c236` 只含本次修复。
- `node --test apps/web/src/rotated-scroll.test.js` → 6 pass / 0 fail。
- `pnpm test:web` → 395 pass / 0 fail（与实现者声明一致）。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → 横屏 8/8：`turned:true`、stage `{0,0,844,390}` == player、`centerDelta:0`、`toolbarVisibility:hidden`、`SHEET-1D {collapsed:true, centerDelta:0}`、`SHEET-4 scrollTop 100 → 320`。
- `LAYOUT=portrait … verify-runtime-sheets.mjs` → 竖屏 7/7：stage `{0,66,390,778}`、`centerDelta:0`、`SHEET-4 100 → 305`。
- 独立只读 CDP 探针（headless Chrome + 已运行的 5173，未启动任何服务；reviewer 未修改源码）：
  - 旋转回退 390×844（横屏布局）：`stage == player {0,0,844,390}`；折叠球 `400..444 × 10..54`，`cx=422`（`dx=0`），`transform=matrix(1,0,0,1,-22,0)`；`runtimeStarting` → 工具栏 `hidden`，`runtimeFailed` → `visible`；在折叠球中心 `elementFromPoint` 命中按钮 SVG，即使叠一张 `inset:20px;z-index:150` 的假失败卡片仍然命中；鼠标拖动折叠球（+140,+120）后 inline style 与 rect 完全不变（横屏不可拖）。
  - 原生横屏 844×390（不旋转）：`stage == player`、折叠球 `412..456`、`cx=434`（`dx=12`）、工具条 padding-left 12px；`runtimeStarting` hidden / `runtimeFailed` visible。
  - 竖屏 390×844：折叠球 `0..44 × 189..233`、`transform=matrix(1,0,0,1,0,-22)`；鼠标拖动后 `top 25% → 39.2%`（竖屏拖动未回归）；启动 hidden / 失败 visible。
  - 原生横屏设置面板：方案页 `scrollHeight 918 / clientHeight 320`，纵向拖动 `scrollTop 100 → 285`（不旋转时原生滚动仍正常）。
- 符号推导复核：布局 +Y = 物理 −X，`axis = −screenX` 与旧 `ΔclientY`（= `−ΔphysicalX`）同向；`SHEET-4` 实测 100 → 320 与“内容跟手”一致。

### 证据范围限制

- 实现者所称“Android Chrome 每个监听器新建 Touch 包装对象”仍未在本机复现；本次改用 `screenX` 后不依赖该前提（`screenX` 不在 remap 列表内），所以不阻塞判断。Android 模拟器 adb 数据（turned `scrollTop 0→143`、native landscape canvas/player 居中）属于实现者证据，reviewer 未重跑。
- 未执行 `verify.mjs`（需要 J2ME/Flash fixture）、`verify-runtime-saves`、`verify-gamepad`、`app-contract`、`dropdowns`、`pnpm build`，实现者报告的结果未复核。
- 未在 Android 模拟器/真机、iOS Safari、Firefox、封装 RN WebView 上运行；未验证真实刘海屏的 `env(safe-area-inset-*)` 数值。

## Residual Risk

- 未验证平台/场景：Android Chrome 真机触摸（remap 失效路径）、iOS Safari 与独立 PWA、Firefox、封装 RN WebView 横屏、刘海/挖孔屏、真机启动/失败态退出路径。
- `Touch.screenX` 在个别浏览器/WebView 上若恒为 `0`（数值型），`axis` 会退化成常量而不是回退到 `clientY`，转页弹层将滚不动（R1 遗留，本轮未变）。建议真机确认，或在 `start` 时做一次“屏幕轴是否变化”的探活后决定是否回退。
- `SHEET-4` 可能被浏览器原生滚动“蒙混过关”；本轮没有把 R1 用过的 `touch-action:none` 隔离写进 `verify-runtime-sheets.mjs`。
- 折叠球现在浮在游戏画面顶部中央（原生横屏实测与 Flash 画面重叠 44×3，因为该画面 top=51；J2ME 横屏 `#display-container` 占满整列高度，重叠可达 44×44）。`docs/superpowers/specs/2026-11-23-runtime-lifecycle-t9-keypad-design.md:100,114` 已把“工具栏压住画面顶部”记为 main 上同样存在的 P3；本轮只是把折叠态也移到同一锚点，未新增控制区遮挡（方向键/软键在四角，不受影响）。
- 原生横屏下折叠球不可拖动（`App.jsx:166` 的有意行为）；此前鼠标用户可以把它拖到左右两侧。桌面宽窗口（`viewport-landscape`）同样失去该拖动手势，状态不持久化，影响有限。
- 未改动的旧问题：横屏展开工具栏本身仍覆盖游戏画面上沿；`verify-runtime-sheets` 的 `overlay` 颜色断言依赖浅色主题的 `--ui-stage`。
- 外部依赖：headless Chrome 版本与 5173 dev server 由实现者保持运行。

## Decision

- `pass`（R1 的 P2 在失败态已修复并有本轮的浏览器证据；R2 无 P0/P1/P2，余下 6 条 P3 记录后随后续任务处理，不阻塞合并）
