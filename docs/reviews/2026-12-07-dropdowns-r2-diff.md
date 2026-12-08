# Review Report

## Context

- PR: #99 (`feat/dropdown-components`, draft)
- Base SHA: `96215dc` (`origin/main`)
- Head SHA: `e730840`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R2`
- Review pass: `diff`

Scope: cold-start diff review of the full `git diff origin/main...HEAD` (commits `b00eeae` + fix `e730840`),
concentrating on whether the R1 findings are resolved and whether the fix introduced regressions. The fix commit adds
`apps/web/src/components/use-action-sheet-keys.js`, excludes the new sheet from the game key capture
(`runtime/j2me/input-mapping.js:502`), retargets sheet body width/radius and adds landscape cap/scroll
(`apps/web/src/mobile-ui.css`), guards `selectedIndex = -1` in `runtime/j2me/panel.js`, and hardens
`apps/web/verify-dropdowns.mjs`. Feature audit and validation are separate passes.

## R1 Finding Resolution Status

| R1 finding | Status | Evidence |
|---|---|---|
| [P2] Theme choices and floating-keypad commands not keyboard-focusable (diff/feature-audit/validation) | **Resolved** | `use-action-sheet-keys.js` sets `tabIndex=0`, `role=menuitemradio`/`menuitem`, `aria-checked`, a dialog name, focuses the current/first action, and handles Arrow/Home/End/Enter/Space/Tab. Independently observed: `DROP-4K` `{role:"dialog",label:"主题",focusInSheet:true,actionRoles:menuitemradio×4,cancelRole:"menuitem",tabIndexes:[0,0,0,0,0]}` and `DROP-5` keyboard ArrowDown+Enter applied theme `dark` and returned focus to 主题; `DROP-8K`/`DROP-9K` show the same for the five keypad commands. |
| [P2] Escape swallowed by game input mapping for the floating keypad sheet (validation) | **Resolved** | `.keypadActionSheet` and `.adm-action-sheet` added to the exclusion at `runtime/j2me/input-mapping.js:502`; test extended (`input-mapping.test.mjs:244`). Independently observed `DROP-8E` `{open:false, visible:"true"}` after a real `Input.dispatchKeyEvent` Escape. The keypad popup root carries `adm-action-sheet-popup <popupClass>` and wraps `.adm-action-sheet`, so `closest('.keypadActionSheet')` covers the sheet and its `extra` steppers. |
| [P3] Wide width/radius rules targeted the 0×0 `.adm-popup` wrapper | **Resolved** | Rules now target `.adm-popup.<class> .adm-popup-body` (`mobile-ui.css:982-991,1065-1083`). Observed `DROP-5W` `{width:420,left:472.5,center:682.5,viewport:1365,radius:22}`. |
| [P3] Current theme/sheet name not exposed to AT | **Resolved** | Sheet gets `role="dialog"` + `aria-label`; theme actions are `role="menuitemradio"` with `aria-checked` (one checked), verified in `DROP-4K`. |
| [P3] `selectedIndex = -1` crash for malformed URL lock in `panel.js` | **Resolved** | `optionText()` guards (`panel.js:561-565`) and is used at both read sites. Observed `DROP-12` `{selects:0, buttons:19, sheet:true}` for `?theme=xyz`; base build control renders native selects, so the new-build result is meaningful. |
| [P3] DROP-3 non-discriminative | **Resolved** | DROP-3 now waits for the catalogue to re-filter and asserts the first card/count changed (`verify-dropdowns.mjs:161-176`). Observed `before count 共 11,113 款 / after 共 2,070 款`, and DROP-3B restores 全部分类. |
| [P3] Landscape keypad sheet clipped above the viewport | **Resolved** | Body capped to `100dvh/safe-area` with `.adm-action-sheet` scrolling (`mobile-ui.css:1065-1083`). Observed `DROP-9L` `{top:0,bottom:390,height:390,overflowY:"auto",scrollable:true,firstStepper:true,lastCommand:true}` at 844×390. |

## Findings

### [P3] The 大小/透明度 steppers in the floating keypad menu are not reachable by keyboard — apps/web/src/components/use-action-sheet-keys.js:38-45,70,81-85; apps/web/src/runtime/KeypadPiece.jsx:58-72

Trigger: a keyboard-only user opens the floating keypad menu and wants to change size or opacity. Focus is placed on the
first command (`initialIndex: 0`, `KeypadPiece.jsx:24`; the roving set is only `.adm-action-sheet-button-item`
anchors, `use-action-sheet-keys.js:27,70`). Pressing `Tab`/`Shift+Tab` is intercepted and closes the sheet
(`use-action-sheet-keys.js:38-42`, no `shiftKey` distinction); ArrowUp/Down/Home/End cycle only the anchors. The two
stepper `<button>`s in `extra` are never in the roving set and cannot be focused.

Wrong result: the size/opacity controls in this sheet cannot be operated from the keyboard, though they were
Tab-reachable before the hook existed (R1 validation observed Tab reaching the four `extra` buttons on `b00eeae`).

Impact: low. The menu's primary commands are fully keyboard-operable (the R1 P2 is fixed), the same scale/opacity
controls are available under 更多键盘设置… → display settings, and the design explicitly chose "focus the first
command on open" and "Tab closes". Recorded as a residual accessibility gap, not a regression of a primary flow.

Fix: include the `extra` buttons in the roving focus (e.g. query `.adm-action-sheet-extra button,
.adm-action-sheet-button-item` in `items()` while keeping the role/tabIndex mapping to the action list), or route
Shift+Tab / a leading ArrowUp to the steppers before closing. Add a keyboard check for a stepper to
`verify-dropdowns.mjs` if this is in scope.

## Verification

Commands actually run by this reviewer (cwd = worktree root):

- `git status --short` → clean; `git rev-parse HEAD`=`e730840`, `git rev-parse origin/main`=`96215dc`.
- `git diff --check origin/main...HEAD` → exit 0 (clean).
- `node --test apps/web/src/dropdowns.test.js runtime/j2me/input-mapping.test.mjs runtime/j2me/touch-layout.test.mjs`
  → `# tests 56`, `# pass 56`, `# fail 0`.
- `pnpm test:web` → `# tests 366`, `# pass 366`, `# fail 0` (duration 1.9s).
- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9711 pnpm verify:dropdowns` → `PASS 10/10`.
- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9712 VERIFY_J2ME_FILE=新三国志.jar pnpm verify:dropdowns`
  → `PASS 21/21` (includes DROP-4K, DROP-5, DROP-5W, DROP-5T, DROP-6, DROP-8, DROP-8K, DROP-8E, DROP-9K, DROP-9L,
  DROP-9, DROP-10, DROP-11, DROP-12).
- Negative control `VERIFY_BASE_URL=http://127.0.0.1:8080/` (base `96215dc`) → `FAIL DROP-1` (`nativeSelects:1`,
  `tag:SELECT`) then `timeout waiting for the category picker`; the harness rejects the pre-change build, so the
  checks are discriminative.

Device/runtime: Chrome `--headless=new` driven over CDP against the worktree Nest server `127.0.0.1:8095` at 390×844,
1365×768 and 844×390; base Docker `127.0.0.1:8080` used only as a negative control.

## Residual Risk

- 未验证的平台或场景: Android APK/安装/模拟器/真机、iOS、vendor WebView 中 antd popup 的层叠、`position: fixed` 在
  fullscreen/旋转里的表现; 真实物理键 Escape 路由进同源 runtime frame（本次 DROP-8E 使用 CDP
  `Input.dispatchKeyEvent`，非物理键）。
- 多实例边界：`use-action-sheet-keys.js` 用全局 `document.querySelector('.adm-popup.<class>')` 定位 sheet。横屏浮空时
  左右两半各有 handle 和独立菜单状态，理论上两个 `keypadActionSheet` 可同时挂载；先打开的 sheet 的全屏 mask 会拦截另
  一个 handle 的点击，因此未证明可触达。若将来改变遮罩层级可能使“第一个匹配的 sheet”被两个 hook 争用，需改为就近定位
  （`container.querySelector` 或按实例 ref）。本次不作为 blocking finding。
- 焦点时序：hook 用 rAF 最多重试约 120 帧等待 `.adm-action-sheet` 出现再绑定键盘；极慢设备或 sheet 延迟挂载时可能
  超时使该次打开不可键盘操作。未在真机测。
- 外部依赖: 结论基于 `antd-mobile@5.43.0` 源码/DOM 与本机 Chrome 实测。
- 仍需人工确认: 是否要求浮空键盘菜单的 steppers 也可键盘操作（见 P3）；若不在范围，以可追踪 artifact 记录即可。

## Decision

- `pass`

Rationale: every R1 P2 and P3 finding is resolved and independently reproduced as fixed on head `e730840`. The fix
introduced no P0/P1/P2 regressions; the only new item is a P3 (the keypad menu's size/opacity steppers are no longer
Tab-reachable because the shared hook intercepts Tab to close and roves only the action anchors), which does not block
merge and has an alternate keyboard path. Diff review passes; feature audit and (platform) validation remain to be
recorded for this round.
