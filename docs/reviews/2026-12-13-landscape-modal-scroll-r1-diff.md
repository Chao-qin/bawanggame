# Review Report

## Context

- PR: #126 (branch `fix/landscape-modal-scroll`)
- Base SHA: `b981e85` (`origin/main`)
- Head SHA: `107c308`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default (not exposed by the harness)
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `diff` + `feature-audit` + partial `validation` (headless Chrome only; no Android/真机)

## Findings

### [P2] 启动/失败时隐藏工具栏移除了 J2ME/MRP 唯一的屏幕内退出入口 — apps/web/src/mobile-ui.css:697-701

Trigger: 从游戏库进入 J2ME 或 MRP 关卡、帧内运行时尚在加载（`runtimeStarting`），或内核心/资源加载失败（`runtimeFailed`）时，用户需要退出时。

Call path: `App.jsx:794-795` → `RuntimeFrame`（iframe）→ `App.jsx:494-496` `RuntimeFramePage` → `Player` → `J2MEPlayer.jsx:156` 或 `MrpPlayer.jsx:83` 渲染 `RuntimeStatus.RuntimeFailure`（两处都没有传 `onLeave`）/ `RuntimeLoading` → `RuntimeStatus.jsx:6-14` 的 `usePlayerFlag` 给 `.player` 加上 `runtimeStarting` / `runtimeFailed` → 本次新增的 `mobile-ui.css:697-701` 把 `.runtimeToolbar` 设为 `visibility: hidden`。

Wrong result: 帧内 `Player` 工具栏（`.runtimeToolbar`）原本浮在 stage 之外、层级在 `::after`（z-139）与 `.runtimeFailure`（z-150）之上，是可用控件；现在整条工具栏不可见也不可点。J2ME/MRP 的失败面板只有「重新加载」（`RuntimeFailure` 默认 `window.location.reload()`），加载中面板连按钮都没有。屏幕内不再有「返回大厅」，只剩 Android 返回键 / 浏览器后退（`App.jsx:289-295` → `setConfirming(true)`）。父层的 30s `stalled` 兜底（`App.jsx:554`、`569`，带 `onLeave`）只在 `frameReady` 之前有效，而内核心加载发生在 `frameReady` 之后。

Affected scenarios: 弱网或离线启动 J2ME/MRP；模拟器内核心下载挂住（该阶段没有超时，`RuntimeLoading` 会一直停留，工具栏以前是唯一的取消入口）；PWA/独立窗口、iOS/iPadOS 等没有浏览器后退按钮、封装宿主又没有硬件返回键的环境。可稳定复现（构造内核心 404 即可）。

Fix: 三选一（建议前两项）：给 `J2MEPlayer.jsx:156`、`MrpPlayer.jsx:83` 的 `RuntimeFailure` 传 `onLeave`（帧内用 `postMessage` 退出，和 `FlashPlayer.jsx:322` 的 `canReturn` 分支一致）；或只在 `runtimeStarting` 时隐藏工具栏、`runtimeFailed` 保留（失败态不存在“启动竖条”这个视觉问题）；或失败面板中补一个「返回大厅」。另外 `mobile-ui.css:695-696` 的注释依据「a failed runtime still has its own 重新加载 / 返回大厅 buttons」对 J2ME、MRP 两个运行时并不成立，需要与该注释一起修正。

### [P3] 折叠工具栏现在浮在运行时左侧控制列上，旧规格的“不遮挡方向键”约束被移除 — apps/web/src/mobile-ui.css:773-775

Trigger: 横屏（`body.viewport-landscape`）默认折叠工具栏（`App.jsx:149`：非 portrait 房间默认 `toolbarCollapsed = true`），或用户把折叠球拖到左侧任意高度。

Call path: 本次把 `body.viewport-landscape .player .playerStage` 的左侧 inset 从 `--runtime-toolbar-strip`（56px + 安全区）改成安全区，同时删除 `--runtime-toolbar-strip`；折叠工具栏仍固定在左安全区边缘（`uno.config.js:44` preflight、`App.jsx:393`），整条 stage 现在从 x=0 开始。

Wrong result: 之前 56px 预留列保证这个 44px 的折叠球永远落在 stage 之外；现在它落在 stage 内。实测（headless Chrome 844×390，Flash “Fruit Madness”，`viewport-landscape`，默认折叠）：stage `0..844`、折叠工具栏 `0..44`、按钮 `12..56 × 76..120`、左侧键盘半区 `.flashKeypadNav` `0..230 × 80..310`，即 44×40 的重叠区；该处落在转盘以外，暂未证明挡住按键，只影响拖动/点击归属。J2ME 侧按 CSS 常量推算（`runtime/j2me/style/main.css:1017-1019`、`1023-1034`）：默认 `y=0.25` 的折叠球底部比左软键 `#choice` 顶部只高 2–4px（390/375/360 高），把折叠球拖到 0.4–0.6 高度就会压在 `#nav` 的 dpad 或左右软键上。`docs/superpowers/specs/2026-11-15-mobile-keypad-feedback-design.md` 的验收条件明确要求“collapsed landscape toolbar retains the existing 56px safe-area column on the left so it cannot cover the direction pad”，本次改动直接违反该条。

Affected scenarios: 横屏所有运行时（J2ME/MRP/Flash）的左侧方向键/软键区；用户拖动过的折叠球位置会记住（`toolbarDock.y`）。

Fix: 保留全屏 stage 以恢复居中，但让运行时自己为折叠球留出通道（例如折叠态在 stage 内给 `#nav`/`#numpad` 的左侧/右侧加一个 44px 级别的 `--runtime-toolbar-lane`，只在 `runtimeToolbarCollapsed` 时生效，见 `runtime-keypad.css` 与 J2ME 键盘 CSS）；或者明确记录“工具栏可以与游戏控制区重叠”为已接受行为并更新该规格/`docs/ui-development-standards.md`。当前两者都没有做。

### [P3] 失败层/舞台相关注释与文档仍描述已被删除的工具栏竖条 — apps/web/src/mobile-ui.css:683-685、784-787；RuntimeStatus.jsx:4-5；verify.mjs:893-894；docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md:29

Trigger: 维护者阅读这些位置的说明。

Wrong result: `mobile-ui.css:683-685` 仍说“The landscape stage is inset by the toolbar strip, and the boot/failure layer only covers the stage. The strip then shows…”，与紧接其后的规则（stage 不再 inset、启动/失败时整屏遮蔽且工具栏隐藏）直接矛盾；`mobile-ui.css:784-787` 仍说横屏工具栏“centred on the stage (between the toolbar strip and the right safe area)”“(strip + left inset − right inset) / 2”，而代码已改成安全区；`RuntimeStatus.jsx:4-5`、`verify.mjs:893-894` 同样引用 strip；`docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md:29` 说“遮罩和工具栏仍在其上”，与本 PR 的隐藏行为相反。

Affected scenarios: 后续改动容易按旧注释回退或重复处理；规格文档与实际行为不一致。

Fix: 改写上述注释为当前几何（横屏 stage = 安全区、工具栏浮在 stage 上方、启动/失败时隐藏）；规格文件是历史记录，加一行“后续 PR #126 移除了 56px 竖条并在启动/失败态隐藏工具栏”即可。

### [P3] `body.viewport-landscape .keypadLayer` 规则在本次改动后变成与基础规则完全相同的无效覆盖 — apps/web/src/runtime/runtime-keypad.css:103

Trigger: 阅读/维护键盘层内边距。

Wrong result: 基础规则（`:99`）已是 `padding-left: max(8px, var(--safe-area-left, 0px))`，`:103` 的横屏覆盖现在逐字相同，等于死规则；它同时让人以为横屏仍需要额外的左侧留白。`keypadLayer` 的几何被 `KeypadPiece.jsx:117` 读取，保留一条无意义规则容易在下次改动时被误当成仍有语义。

Affected scenarios: 代码可维护性；无运行时行为差异。

Fix: 删除 `:103`（或改为只保留 `padding-left: 0` 之类真正需要的差异）。

### [P3] 新增测试/校验注释把“转 90° 后布局向下 = 屏幕向右”写反了 — apps/web/src/rotated-scroll.test.js:53；apps/web/verify-runtime-sheets.mjs:187

Trigger: 以后有人按注释核对轴向。

Wrong result: `toLayoutPoint(x, y, width) = [y, width - x]`（`orientation.js:19-21`）配合 `transform: translateX(var(--viewport-height)) rotate(90deg)`（`mobile-ui.css:1276`）得到布局 +Y = 物理 −X，即布局的“向下”在屏幕左侧，而不是右侧。断言本身是对的（向右拖 → 手指朝布局上方 → `scrollTop` 增大），只是括号里的解释反了。新代码头注释 `rotated-scroll.js:14-16` 写的是正确方向，两处注释互相矛盾。

Affected scenarios: 仅文档/测试可读性，但轴向注释写反是这类 bug 最容易被“修回去”的原因。

Fix: 把两处括号改成“its down is the screen’s left”（或直接写“toward the content’s top is the screen’s right”）。

### [P3] SHEET-1/1C 的居中与铺满断言假设左右安全区为 0 或对称 — apps/web/verify-runtime-sheets.mjs:141-151

Trigger: 在带刘海/挖孔的横屏设备（`--safe-area-left` 与 `--safe-area-right` 不等），或封装宿主注入了不对称 inset 时运行 `verify:runtime-sheets`。

Wrong result: 正确布局是“在安全区内居中”，此时 `centerDelta = |left − right| / 2 > 1`、`stage.width < player.width − 1`，SHEET-1 / SHEET-1C 会误报失败。headless Chrome 的 insets 为 0，所以现状下能通过。

Affected scenarios: 该检查在真机/刘海屏上不可用；不阻塞当前 CI。

Fix: 用计算后的 `--safe-area-left` / `--safe-area-right` 计算期望中心（`player.left + safeLeft + (player.width − safeLeft − safeRight)/2`）再比较，或显式声明该检查只在零 inset 环境下有效。

### [P3] SHEET-1 不再校验启动层的实际绘制范围 — apps/web/verify-runtime-sheets.mjs:149

Trigger: 以后有人删掉 `.player.runtimeStarting::after` 的 `inset: 0`，或改回只覆盖 stage。

Wrong result: `overlay` 只检查 `content` / `position` / `background`，覆盖范围改由 `stage.left <= 1 && centerDelta <= 1` 间接承担；横屏 stage 现在恰好等于 player，所以 `::after` 的盒子不再被验证。检查名称仍是 “paints the whole player”。当前语义仍成立（`.runtimeBoot` 与 stage 同大），但断言与名称已脱节。

Affected scenarios: 仅测试覆盖度。

Fix: 在 boot 探针里同时读取 `after.inset` / 用 `player.getBoundingClientRect()` 与一个挂在 player 上的探针比较，或把检查名改成实际断言的内容。

### [P3] changeset 文件缺少末尾换行 — .changeset/turned-sheet-scroll-and-stage.md:5

Trigger: 阅读 diff / 后续工具处理。

Wrong result: `\ No newline at end of file`；仓库此前两个 changeset（`runtime-saves-and-backup.md`、`runtime-sheets-landscape.md`）都以换行结尾。

Fix: 补一个换行。

## Verification

### 已由本次 reviewer 执行

- `git diff --check origin/main...HEAD` → exit 0，无空白错误；`git status --short` 为空，HEAD `107c308`，base `b981e85`。
- `node --test apps/web/src/rotated-scroll.test.js` → 6 pass / 0 fail（含新增的 screenX 用例与 clientY 回退用例）。
- `pnpm test:web` → 395 pass / 0 fail，与实现者声明一致。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs`（使用的是已经运行中的 5173 dev server，reviewer 未启动任何服务）→ 横屏 7/7：`turned:true`、stage `{left:0,top:0,width:844,height:390}` == player、`centerDelta:0`、`toolbarVisibility:hidden`、SHEET-4 `scrollTop 100 → 320`。
- `LAYOUT=portrait … verify-runtime-sheets.mjs` → 竖屏 7/7：stage `{left:0,top:66,width:390,height:778}`、`centerDelta:0`、工具栏 hidden、SHEET-4 `100 → 305`。
- 独立隔离探针（headless Chrome 390×844，页面被 `orientation.js` 转 90°，打开设置 → 操作方案详情）：先对 sheet 及其所有祖先写 `element.style.touchAction = 'none'`（禁用浏览器自身 pan），再做 +220px 物理横向拖动，`scrollTop 100 → 320`。说明是 `rotated-scroll.js` 自己滚的，不是浏览器原生滚动；同一组 `touchmove` 采样为 `screenX 269→461`、`screenY` 恒定 587、`clientX` 恒定 422、被 remap 的 `clientY 144→−49`，证明物理轴与布局轴的方向关系，且读取 `screenX` 不会与被 remap 的 `clientY` 二次映射。
- 符号推导：布局 +Y = 物理 −X（`toLayoutPoint` 与 `rotate(90deg)` 一致），`axis = −screenX` ⟺ 原 `delta = ΔclientY`，与旧行为同向，仅去掉了对被 remap 属性的依赖。

### 证据范围限制

- 实现者所称的“Android Chrome 每个监听器新建 Touch 包装对象”无法在本机复现；headless Chrome 里 remap 是生效的（见上面的 `clientY` 采样），所以旧代码在本机也能滚，`SHEET-4` 单独无法区分新旧实现。PR 描述里的 Android 模拟器 adb 结果属于实现者证据，reviewer 未重跑。修复本身不依赖该前提：改用 `screenX` 后无论 remap 是否失效都正确。
- 未执行 `verify.mjs`（需要 J2ME/Flash fixture）、`verify-gamepad`、`verify-runtime-saves`、构建；实现者报告了后两者与构建结果，本次未复核。
- 未在 Android 模拟器/真机、iOS Safari、Firefox、封装 App 上运行。

## Residual Risk

- 未验证平台/场景：Android Chrome 真机触摸（remap 失效路径）、iOS Safari 与独立 PWA、Firefox、封装 RN WebView 横屏、刘海屏/挖孔屏的 `env(safe-area-inset-*)` 实际数值、真机横屏 launch/失败态退出路径。
- `Touch.screenX` 在 iOS Safari/Firefox 上未实测。若某浏览器在 `touchmove` 中恒报 `screenX = 0`（数值型），`axis` 会退化成常量而不是回退到 `clientY`，转页弹层将滚不动。建议补一次真机确认，或在 `start` 时做一次“屏幕轴是否变化”的运行时探活后决定是否回退。
- `SHEET-4` 可能被浏览器原生滚动“蒙混过关”。本次用 `touch-action:none` 隔离验证过，但该隔离没有写进 `verify-runtime-sheets.mjs`；建议把它固化成检查项（否则下次回归无法被发现）。
- 未验证：“把折叠球拖到左侧中部是否真的压住 J2ME `#choice`/dpad”。结论来自 CSS 常量推算 + Flash 实测重叠，缺一个 J2ME fixture 的截图/矩形证据。
- 观察到但非本次引入：横屏展开工具栏（top 10–68）会覆盖游戏画面上沿约 17px（实测 Flash screen top=51）；该行为在改动前就存在。
- 外部依赖：headless Chrome 版本、5173 dev server 由实现者保持运行；`verify-runtime-sheets` 的 `overlay` 颜色断言依赖浅色主题的 `--ui-stage`（`#eadfc7`），与本次改动无关。

## Decision

- `fix_required`（1 × P2 + 7 × P3；无 P0/P1。P2 需在本轮修复后进入 `R2` 复审；P3 可记录后随修复一并处理或留作后续任务）