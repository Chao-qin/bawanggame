# Review Report

## Context

- PR: #149 (`fix/app-guide-polish`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (origin/main)
- Head SHA: `6fb368bf3f3d7dc019a34956df690ea393ffe1fc`
- Reviewer: `claude-code-agent (Claude)`; runtime model `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: ≤300k tokens
- Review round: `R1`
- Review pass: `feature-audit`

## Findings

### [P3] 大厅卡片关闭按钮的可点区域从 44×44 缩小到 40×40 — apps/web/src/mobile-ui.css:1886（对比 origin/main 的 `.appGuideClose` 44×44）

Trigger → 大厅引导卡片出现后，用户点右上角 × 关闭。

Call path → 新规则 `.appGuideClose { width:40px; height:40px; margin:-6px -6px 0 0; ... }`（`mobile-ui.css:1886`）；游戏内胶囊由 `.appGuidePill .appGuideClose { width:44px; height:44px }`（`:1887`）覆盖为 44×44，只有大厅卡片是 40×40。负 margin 只移动元素，不扩大命中区域。

Incorrect result → 卡片关闭热区由 44×44 变为 40×40，低于改动前和常见 44dp 触控建议（仍高于 WCAG 2.5.8 AA 的 24px，功能可点，关闭链路正常）。

Affected → 仅大厅卡片的关闭按钮；游戏中胶囊不受影响。

Fix → 增加 `.appGuideCard .appGuideClose { width:44px; height:44px }`，或保留 40px 视觉尺寸同时用内边距/伪元素把命中区扩到 44px。本次改动引入。

### [P3] 新测试没有锁住胶囊的 flex 布局，而 `.appGuide` 基类已不再提供 flex — apps/web/src/app-guide-style.test.js:27-32, apps/web/src/mobile-ui.css:1809/1838-1845

Trigger → 后续改动删除或误改 `.appGuidePill { display:flex }`（例如重排胶囊时）。

Call path → `.appGuide` 基线现在只保留 `position: fixed; z-index: 95; color`（`mobile-ui.css:1809`），flex 行为改由 `.appGuidePill`（`:1838-1845`）承担；卡片则用 grid（`:1817-1820`）。新增测试只断言 `.appGuideCard` 是 grid、`.appGuideHead` 是 flex（`app-guide-style.test.js:30-32`），没有断言 `.appGuidePill` 的 display。

Incorrect result → 胶囊会退化为块级堆叠（图标、文案、按钮竖排），高度增加并压住游戏画面，但测试仍通过，回归不会被 CI 拦下。

Affected → 游戏中/直达页/子页的顶部胶囊（未来回归）。

Fix → 在 `app-guide-style.test.js` 增加 `.appGuidePill` 的 `display:flex` 断言，可同时锁住 `pointer-events:none` 和 `.appGuidePill .appGuideActions { pointer-events:auto }`。本次改动引入。

### Checked and passed

- 首次进入大厅：`App.jsx:645/946` 使大厅 `variant='lobby'`；`AppDownloadGuide.jsx:30` 在 2.4s 后显示卡片；卡片结构、关闭 ×、整宽下载按钮齐全（`AppDownloadGuide.jsx:61-72`）。
- 主按钮配色：`.appGuide .adm-button-primary:not(...)` 显式设置 accent/ink（`mobile-ui.css:1812-1816`），优先级 (0,3,0) 高于 antd-mobile 的 `.adm-button` / `.adm-button:not(...)`，且高于同特异度但更早的 `.appShell` 规则（`:454-458`）；实测对比度 light 6.05、dark 10.04、retro 7.78，均 ≥ AA，与 `theme.test.js:109-120` 的 accent-ink/accent 约束一致。
- 整宽 CTA：`Button block`（`AppDownloadGuide.jsx:68`）加 `.appGuideCard { display:grid }`（`mobile-ui.css:1817-1820`），截图 `/tmp/xc-guide-shots/clean-page.png` 与卡片裁剪图确认。
- 下载动作：`setClosed(true)` 后同步 `window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')`（`AppDownloadGuide.jsx:43-46`，URL 见 `updates.js:3`），仍处于用户手势内，不会被弹窗拦截机制误判。
- 关闭与重复进入：`closed` 为组件内状态（`:19`, `:41`），本次打开内保持隐藏；`AppDownloadGuide` 在路由切换时保持挂载（`App.jsx:946`），刷新才重新挂载显示。
- 游戏内胶囊：`lobbyTab` 为 null 时 `variant='play'`；7s 延迟（`:30`）、12s 自动收起（`:35-39`）、大厅已显示过则不再出现（`:20-25`, `:41`）；胶囊本体 `pointer-events:none`，仅 actions 可点（`mobile-ui.css:1845/1884`）；关闭和“装 App”均在 `.appGuideActions` 内（`AppDownloadGuide.jsx:77-80`）；“装 App”同样命中 accent 规则。
- 返回/刷新/重复进入：逻辑（`seenInLobby`、`closed`、cleanup `clearTimeout`）与 origin/main 完全一致，本 diff 只改渲染标记与样式，未改状态机。
- 嵌入式/standalone：`embedded`（`online.js:8`）和 `standalone`（`AppDownloadGuide.jsx:8-10`）在 `:41` 统一隐藏。
- reduced-motion：未新增动画；既有 `appGuideIn` 由 `motion.css:23-33` 的全局 0.01ms 覆盖。
- 不遮挡底部页签：手机卡片 `bottom: calc(84px + safe-area-bottom)`（`mobile-ui.css:1835`）对比页签 `60px + 6px + max(6px, safe-bottom)`（`:1042-1059`），余量 ≥12px；390×844 截图确认卡片与页签之间有可见间隔。
- 小/大视口：≤360px 有专门内边距/字号（`:1895-1899`），卡片宽 `min(430px, 100vw-24px)`（`:1822`），320px 下无横向溢出；桌面 `bottom:16px` 且页签在 header 内（`:1819`、`:1041-1049`），不存在底部页签冲突。
- 2 行文案截断：`-webkit-line-clamp:2`（`:1870-1880`），标题在卡片内可换行（`:1882`）。
- 改动范围：仅 4 个文件（组件、CSS、新测试、changeset），`git diff --check` 无问题，无生成物/无关改动。

## Verification

- Commands:
  - `git diff origin/main...HEAD`、`git diff --check`、`git rev-parse`（base/head 如上）
  - `node --test apps/web/src/app-guide-style.test.js` → 2/2 pass
  - `pnpm test:web` → 439/439 pass（含 new test）
  - Node 脚本计算 `--ui-accent` / `--ui-accent-ink` 对比度 → light 6.05、dark 10.04、retro 7.78
  - 逐张检查 `/tmp/xc-guide-shots/{clean-page,card-light-crop,card-dark-crop,card-retro-crop,clean-longtitle,pill-light}.png`
- Device/runtime: macOS，Node/静态审计 + 提供的截图与 CDP 证据；未由本 reviewer 重新运行 `pnpm build`，也未启动浏览器服务（实现方证据为 `pnpm build` 成功 + 390×844 CDP 测量）。
- Result: 未发现 P0/P1/P2 问题；核心验收链路与代码一致。2 条 P3 不阻塞合并。

## Residual Risk

- 未验证平台/场景：Android WebView/APK、iOS Safari/PWA、真实设备均未运行；`pnpm build` 与 390×844 CDP 测量采信实现方证据，未由本 pass 重跑。
- 游戏内胶囊的真实运行画面未被证明：现有 `pill-light.png` 同时出现大厅卡片和顶部胶囊，而单个 `AppDownloadGuide` 实例不可能同时渲染两种 variant，说明该图更像样式验证页而非真实游戏截图；胶囊在真实播放器上的显示/隐藏时序与位置仍需 validation 浏览器冒烟确认。
- 胶囊与播放器工具栏存在**既有**的轻微几何接近（非本次引入）：胶囊 `top: max(8px,safe)+64`（`mobile-ui.css:1840`），展开工具栏行高 `max(8px,safe)+58`（`:722`），在 safe-top=0 时约 2px 视觉重叠；工具栏 z-index 200（`public/assets/...css` 的 Uno 基础规则）高于胶囊 z-index 95（`mobile-ui.css:1809`），且胶囊主体不接收触摸，未发现会阻断工具栏操作。
- `color-mix()` 无降级：卡片背景/边框/阴影在 `mobile-ui.css:1824-1829` 使用 `color-mix`，不支持该函数的旧 WebView 会丢失卡片底色/边框/阴影（按钮强调色本身不受影响）。仓库已有 88 处 `color-mix`，且 Vite 目标为 last-2 Chrome/Safari/Firefox，属既有基线，仅记录。
- 下载按钮打开外部 GitHub Releases 地址；离线、弹窗拦截、外部页面失败提示由浏览器接管，本 pass 未验证。
- 320px 下最长的一条理由文案可能被既定的 2 行 clamp 截断（验收要求即为 2 行截断，非回归）。
- 既有：大厅进入“卸载”选择模式时 `.appShellActions` 选择栏与页签同处底部，卡片固定 `bottom:84px` 可能压在选择栏上；该行为自 #147 已存在，本次未改动。
- 本次未重新审查 Android 真机/模拟器（该 PR 属 Web 样式改动，按流程可在 validation pass 覆盖）。

## Decision

- `pass`
