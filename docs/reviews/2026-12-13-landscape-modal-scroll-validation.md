# Review Report

## Context

- PR: #126（`fix/landscape-modal-scroll`，repo `Chao-qin/bawanggame`；https://github.com/Chao-Qin/bawanggame/pull/126）
- Base SHA: `b981e85`（`origin/main`）
- Head SHA: `9f2fa03`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default（harness 未暴露该项设置）
- Context budget: 300k tokens
- Review round: `R3`（validation pass；本报告只做真机/模拟器验证，不重复 R3 的 diff review 与 feature audit）
- Review pass: `validation`（Android 模拟器 + 真实 adb 触摸；另重跑相关自动化检查）

## Findings

### [P2] 横屏启动时 `runtimeStarting` 会在首次重渲染后被 React 的 className 抹掉，boot 期间工具栏重新出现且可点击 — `apps/web/src/runtime/RuntimeStatus.jsx:6-14`、`apps/web/src/runtime/RuntimeKeypad.jsx:73-84`、`apps/web/src/App.jsx:115/396`、`apps/web/src/mobile-ui.css:686-701`

Trigger -> call path/state -> incorrect result -> affected scenario:

- **Trigger**：横屏启动 J2ME/MRP（本 PR 的原生横屏与 90° 回退横屏都触发）时，`MrpPlayer` 的 `RuntimeLoading`（“正在启动游戏…”）在引擎脚本加载期间显示；第一次布局后 `useOrientation` 的同步 effect 把 `viewportOrientation` 从首次 render 的 portrait 改成 landscape，`Player` 重渲染。
- **Call path**：`App.jsx:115 useViewportOrientation()` → `RuntimeKeypad.jsx:71` → `RuntimeKeypad.jsx:73-84 useOrientation()` 的 `sync()`（本 PR 新增，见 `:80`）`setOrientation('landscape')` → `Player` 重渲染 → `App.jsx:396 className={`player${toolbarCollapsed ? ' runtimePlayerToolbarCollapsed' : ''}`}` 重写 `.player` 的 class；`RuntimeStatus.jsx:8-11 usePlayerFlag` 是用 `classList.add('runtimeStarting')` 命令式加在同一个 React 受控元素上的，不在 React 的 className 里。重写后 `runtimeStarting` 丢失，`mobile-ui.css:698-701`（`.player.runtimeStarting .runtimeToolbar { visibility:hidden; pointer-events:none }`）以及 `:686-694`（`.player.runtimeStarting::after`）都不再生效，但 `.runtimeBoot` 仍在。
- **Wrong result**：在真实启动过程中，class 只存在约 80ms；之后 boot 遮罩仍在，但工具栏 toggle 可见、`pointer-events: auto`，整个 player 的 `::after` 启动底色消失。实测（Android Chrome `class` MutationObserver，turned landscape）：
  - `t=375ms` `player runtimeStarting`，`boot=true`，toolbar `visibility:hidden`（此时正确）；
  - `t=457ms` `player runtimePlayerToolbarCollapsed`，`boot=true`，toolbar `visibility:visible`、`pointer-events:auto`，`.player::after { content:none }`；
  - `t=555ms` `boot=false`。
  - 原生横屏用 CDP `Fetch` 暂停 `/mrp-runtime.js` 后连续采样 >1.2s：`player runtimePlayerToolbarCollapsed`、`boot=true`、toolbar `visible/auto`、`::after content:none`，见 `B-boot-long.png`；turned landscape 同样见 `A-boot-long.png`。截图中“正在启动游戏…”旁边就是顶部居中的折叠球。
- **Affected scenario**：横屏/回退横屏的 MRP 启动；弱网或缓存未命中导致引擎脚本加载数秒时，整个 boot 期间都能看到并点击工具栏（展开、进设置），而不是只在启动前一闪。同一 `usePlayerFlag` 机制也给 `runtimeFailed` 加类：本次真实失败期间没有发生重渲染，所以 `runtimeFailed` 保留；但失败后任何一次重渲染（横竖屏变化、工具栏切换等）同样会抹掉该 flag，失败态的 `::after` 全屏底色会消失（失败面板本身仍在，工具栏可见，见 `C-failed.png`）。

Fix: 让 boot/failure 标记成为 React 状态/className 的一部分（`Player` 从子组件回调或 context 得到 flag，再拼进 `App.jsx:396` 的 className），或改用不依赖 React 重写的选择器（例如 `.player:has(.runtimeBoot) .runtimeToolbar { visibility:hidden }`，失败态用 `:has(.runtimeFailure)`），或把 flag 加到 React 不重写的稳定祖先/`body` 上。若产品决定保留 boot 期间的工具栏（见 R3 `P3-2` 的“启动中无屏幕内取消”），则应删除该隐藏规则并同步 changeset / `docs/ui-development-standards.md` / `claim 3` 的描述，而不是保留一个只在第一帧生效的样式。验证补一个真实 boot 期间的重渲染断言（见下条 P3）。

### [P3] `verify-runtime-sheets` 的 boot 断言只对人工加的 class 拍快照，检测不到真实 boot 被重渲染抹掉 — `apps/web/verify-runtime-sheets.mjs:125-153`

- **Trigger**：运行 `verify:runtime-sheets`；脚本在 `:130` 手工 `player.classList.add('runtimeStarting')`，`:145-152` 立即读取 computed style。
- **Call path**：`:127-149` 的 evaluate 是同步快照，没有等待/触发 `Player` 重渲染；真实路径中 `RuntimeKeypad.jsx:80` 的 `sync()` 会在首次布局后的重渲染中重写 className（本轮实测约 80ms 后）。
- **Wrong result**：脚本 `SHEET-1B` 8/8 / 7/7 全绿，但真机横屏启动时 boot 大半时间工具栏可见（P2）。该断言给实现者“启动态已隐藏”的错误信心。
- **Affected scenario**：只影响验证覆盖，不影响 headless（零 inset）当前 UI；但正是本轮唯一被该脚本漏掉的用户可见问题。
- **Fix**：在脚本里等一次真实/模拟的 `Player` 重渲染后再断言（例如 `requestAnimationFrame` 后再触发一次 `resize` 或 `body` class 变化），或让 `runtimeStarting` 成为可观察的 React 状态/DOM 属性，并断言重渲染后仍存在；也可用 CDP `Fetch` 暂停一个 runtime 脚本，读取真实 boot 状态。

## Verification

### 验收项结论（真机/模拟器，adb + CDP）

| 验收项 | 结论 | 关键证据 |
| --- | --- | --- |
| A. 回退横屏：真实 adb 横向滑动可滚动画布内 sheet | **PASS** | adb swipe `(300,1000)→(550,1000)` 500ms；`screenX 114.29→209.52`（Δ95.24），`clientY` 常量 `300.95`；`.adm-tabs-content` `scrollTop 0→94.857`（`scrollHeight 451 / clientHeight 307`） |
| A. 启动态 stage == player、无 56px 竖条 | **PASS** | turned `cw`，`player = stage = {0,0,628,412}`，中心均为 `(314,206)`；`.keypadLayer` 也是 `{0,0,628,412}` |
| A. 启动态 toolbar `visibility:hidden` | **FAIL** | 仅前约 80ms 为 `hidden`；`t=457ms` 起 boot 仍在但 toolbar `visible/auto`（见 P2、`A-boot-long.png`） |
| A. 折叠球在布局顶部居中、不压左控制列 | **PASS** | toggle `left 292..336, top 10..54`，中心 `x=314` = player 中心；左侧键位 canvas `x 6..157`，不重叠 |
| A（附加）. 未转屏时同一横向手势不应滚动画布 | **PASS** | 原生横屏（未转）sheet `sh451/ch251`，横向 adb swipe 后 `scrollTop` 仍为 `0`；纵向 swipe `0→199.24` |
| B. 原生横屏 fresh reload：工具栏默认折叠、toggle 居中、游戏居中 | **PASS** | `forcedRotation=null`、`viewport-landscape`；`player=stage={0,0,732.2,308.2}`，中心 `(366.1,154.1)`；工具栏 `runtimeToolbarCollapsed`，toggle 中心差 `0`，`padding 0px`；游戏 canvas `x 250.6..481.6` 中心 `366.1`，左/右键位 `6..123` / `608.8..725.8` |
| B. 原生横屏 sheet 用真实 adb 纵向滑动 | **PASS** | 设置“画面”页 `sh451/ch251`；纵向 adb swipe 后 `scrollTop 0→199.238` |
| C. 失败态保留工具栏且返回可达 | **PASS** | CDP `Fetch.failRequest` 真实阻断 `/mrp-runtime.js`：`player ... runtimeFailed`、toolbar `visible/auto`、`z-index 200`，失败面板只有“重新加载”；真实 adb 点折叠球 `(998,1029)` 展开，真实 adb 点“返回大厅”后出现“退出当前游戏？”确认 |
| D. 竖屏 sheet 行为不变 | **PASS（弱）** | 竖屏无转屏：横向 swipe `scrollTop 0`；纵向 swipe `0→9.52`（该 sheet 只有 10px 溢出，已是可视范围上限）；竖屏折叠球拖动仍生效：`25%→43.17%`，top `135→249.2` |
| D. 转屏竖屏回退（设备横屏 + layout portrait） | **PARTIAL** | `forcedRotation=cw`、player `308×732`、stage top `66`、sheet `sh=ch=451` 无溢出，无法做滚动手势；布局/工具栏正常，滚动路径与 A 共用，未出现新错误 |
| 1. 转屏 sheet 使用 `screenX` 轴、真实手指可滚 | **PASS** | 同上 A；Touch 包装对象实测 `clientX/clientY` 仍是物理值，而 pointerdown/click 已被 `orientation.js` 重映射，直接证实实现者“Android Chrome 每个监听器拿到新 Touch”前提 |
| 2. 删除 56px 竖条、stage 只留安全区、游戏居中 | **PASS** | A/B 中 stage == player，canvas/player/toggle 中心一致；`--runtime-toolbar-strip` 已删除且 `keypadLayer` 不再有 `padding-left` |
| 3. 启动遮罩覆盖整屏、工具栏隐藏；加载后恢复；失败保留工具栏 | **FAIL（启动隐藏部分）** | 覆屏 `::after` 与工具栏隐藏只持续约 80ms，随后被重渲染抹掉；加载后恢复与失败保留均 PASS |
| 4. 折叠球布局顶部居中、横屏禁用拖动；展开条浮动顶部居中 | **PASS** | 折叠球中心差 `0`、`padding 0`；横屏真实 adb 从 toggle 起手横拖 300px，class/style/rect 完全不变；竖屏拖动 `25%→43.17%`；展开条 A `115.5..512.5` 中心 `314`、B `157.6..574.5` 中心 `366.1`，均 `top 10` |

### 环境与命令

- 设备：Android 模拟器 `xiaochao-api35`，Android 15 / API 35，1080×1920，dpr 2.625，CSS viewport 412×628（竖）/ 732×308（横）；Chrome 124（`Chrome/124.0.0.0 Mobile Safari/537.36`）；`adb reverse tcp:5173` + `tcp:8080`；CDP `127.0.0.1:9222` 指向模拟器 Chrome。
- 页面：`http://127.0.0.1:5173/#/play/maopao/1000_240320_gld.mrp?tab=j2me&name=1000_240320_gld.mrp`；`localStorage['xiaochao.runtimeKeypad.v1'] = {"layout":"landscape"}`；player、toolbar、设置 sheet 均在 `?runtime-frame=1` 的 `.runtimeFrame` 文档内。所有真机手势均用 `adb shell input swipe/tap`（不是 CDP 合成 touch）；坐标用已知 toggle 的实际 tap 校准（竖屏页面顶端 205 device px、横屏同样以 tap 验证）。
- `node --test apps/web/src/rotated-scroll.test.js` → **6/6 pass**。
- `pnpm test:web` → **395/395 pass**。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → **8/8 pass**（`turned:true`、stage 844×390 == player、`centerDelta 0`、`toggleCenterDelta 0`、`toolbarVisibility:hidden`、`SHEET-4 100→320`）。
- `LAYOUT=portrait VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-sheets.mjs` → **7/7 pass**（`stage {0,66,390,778}`、`toolbarVisibility:hidden`、`SHEET-4 100→305`）。
- `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-runtime-saves.mjs` → **all checks passed**；`SAVE-3/4/8`、`SAVE-5/6` 因未设置 `VERIFY_J2ME_FILE`/`VERIFY_MRP_FILE` 跳过。
- 验证只读：未修改源码；只新增本报告。`git status --short` 仅本报告与上一轮遗留的 `docs/reviews/2026-12-13-landscape-modal-scroll-r3.md`。

### 关键截图（均为本轮真机/模拟器截图，绝对路径）

以下均在 `/private/var/folders/s9/gp4l6bj941b74q3x86mq3ng40000gn/T/opencode/`：

- 回退横屏 sheet：`A-settings.png`、`A-screen-tab.png`、`A-loaded.png`
- 回退横屏 boot（P2 证据）：`A-boot-long.png`
- 原生横屏：`B-native-landscape.png`、`B-sheet-scrolled.png`、`B-boot-long.png`（P2 证据）
- 失败态：`C-failed.png`、`C-expanded.png`、`C-after-back.png`
- 竖屏/转屏竖屏/拖动：`D-portrait-scrolled.png`、`D2-turned-portrait.png`、`D-toggle-drag.png`、`B-toggle-drag2.png`

## Residual Risk

- 未验证平台：iOS Safari、Firefox、封装 RN WebView；本轮只在 Android Chrome 124 模拟器上确认了“Touch 包装对象不被重映射、pointer 被重映射”这一前提。
- 真实刘海/挖孔与 `env(safe-area-inset-*)` 不可用：模拟器所有安全区为 0，A/B 的 `stage == player` 只对零 inset 成立；非对称安全区下折叠球与展开条的 20px 基准差仍是 R3 `P3-1`，本轮未重测。
- `Touch.screenX` 在个别 WebView 上若恒为 `0`，`rotated-scroll.js:17` 的 `typeof touch.screenX === 'number'` 会返回 `0` 而不是走 `clientY` 回退，转屏 sheet 仍不能滚动；本轮无此平台，建议真机/目标 WebView 做一次“screenX 是否变化”的探活后再决定回退（上一轮已列为残余风险，保留）。
- 全屏未测；J2ME/Flash 的真实启动 boot 未单独验证（MRP 已实测；`Player`/`RuntimeStatus` 为共享代码，但各 runtime 的加载时序不同）；`verify-runtime-saves` 的 J2ME/MRP 部分因 fixture 跳过。
- R3 已记录的 P3 仍然存在：折叠球/展开条非对称安全区基准不一致（`P3-1`）、启动中无屏幕内取消（`P3-2`；注意：横屏下 P2 让 toggle 在 boot 中可见，这一条在横屏的前提被改变，竖屏仍成立）、旧移动键盘规格仍写 56px 列（`P3-3`）、校验覆盖不足（`P3-4`，本轮 P3 补充）、`verify-runtime-sheets.mjs` 注释缩进（`P3-5`）。
- 展开态工具栏仍覆盖游戏画面上沿（B：游戏 canvas 全高 308，工具栏 `top 10..67`），是既有设计取舍，不属本 PR 声明范围。
- 真实设备未验证：模拟器结果不能替代真机；本轮所有“真机触摸”均指模拟器 + `adb input`。

### P2 Risk Acceptance (required only when P2 remains after R3)

- Authorized owner: 未提供
- Traceable artifact/issue ID: 未提供
- Follow-up owner: 未提供
- Expiry or target date: 未提供
- Risk acceptance record/link: 未提供

## Decision

- `blocked`

P0/P1 无；核心目标（转屏 sheet 真实手指滚动、删除 56px 竖条并居中、折叠球顶部居中且横屏不可拖、失败态保留工具栏）均通过。未解决的 P2 是启动态工具栏隐藏只在第一帧生效（真实 boot 期间 toolbar 可见/可点，`::after` 全屏底色消失）；按 `docs/review-matrix.md`，R3 后仍存在的 P2 在没有授权负责人风险接受时为 `blocked`。该问题修复范围小（让 boot/failure flag 进入 React 状态或改用 `:has`），修复后需重新验证启动态与失败态。