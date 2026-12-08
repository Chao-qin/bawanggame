# Review Report

## Context

- PR: #99 (`feat/dropdown-components`, draft)
- Base SHA: `96215dc` (`origin/main`)
- Head SHA: `e730840`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R2`
- Review pass: `validation`

Scope: cold-start execution review on worktree head `e730840` against the worktree Nest server
`http://127.0.0.1:8095/`, with the pre-change Docker deployment `http://127.0.0.1:8080/` (base `96215dc`)
used only as a negative control. Focus was execution-only failures the R2 diff/feature-audit passes could
not observe: real-key focus order/timing, Escape routing into the same-origin runtime iframe,
overlay/landscape reachability, persistence/reload, and whether the checks are discriminative. The R1/R2
reports were read as inputs; the diff and feature audit were not repeated.

## Verification

### Commands actually run (cwd = worktree root)

- `git rev-parse HEAD` → `e730840`; `git rev-parse origin/main` → `96215dc`; `git status --short` → only the
  prior untracked R2 review reports.
- `pnpm test:web` → `# tests 366`, `# pass 366`, `# fail 0` (1.9s).
- `pnpm verify:app-contract` → `RESULT PASS (17/17)`.
- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9741 pnpm verify:dropdowns` → `RESULT PASS (10/10)`.
- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9742 VERIFY_J2ME_FILE=新三国志.jar pnpm verify:dropdowns`
  → `RESULT PASS (21/21)` (run 1).
- Same with `VERIFY_CDP_PORT=9743` → `RESULT PASS (21/21)` (run 2).
- `pnpm build` → `✓ built in 7.80s`; output `/Users/huangqinchao/work/project/xiaochao-bawang-wt-dropdown-components/apps/web/dist/`
  (generated, git-ignored; not committed).
- Negative control `VERIFY_BASE_URL=http://127.0.0.1:8080/ VERIFY_CDP_PORT=9744 pnpm verify:dropdowns` →
  `FAIL DROP-1 … {"nativeSelects":1,"filterKind":{"tag":"SELECT",…}}` then `VERIFY FAILED: timeout waiting for the category picker`
  (exit 1). The harness rejects the pre-change build.
- Independent read-only CDP driver (`/tmp/xc-r2-validation/driver.mjs`, Chrome `--headless=new`, ports 9801–9803)
  and a focused re-run (`driver2.mjs`, port 9821) for real-key and persistence flows not asserted by the harness.
- `adb devices` → no devices attached.
- Packaged assets: `maopao-revival/vendor/vmrp.github.io` is absent, so `apps/mobile/scripts/verify-web-assets.mjs`
  was **not** run (not claimed).

### Independent real-key results (CDP `Input.dispatchKeyEvent`)

```
PASS THEME-ESC  Escape closes theme sheet and returns focus to 主题   {openFocus:"跟随系统✓", afterEsc:"主题"}
PASS THEME-ARROWS ArrowUp wraps to 取消, Home returns to first
PASS KEYPAD-FOCUS opens focused on 恢复默认位置和大小; arrows reach 隐藏键盘
PASS KEYPAD-ESC  Escape closes menu, keypad stays visible (visible:"true"), focus returns to .keypadPieceHandle
PASS KEYPAD-P3   Tab closes menu (open:false); arrow cycle = 5 commands + 取消, no stepper
PASS KEYPAD-P3   steppers still operable by pointer (100% → 110%)
PASS TOUCH-SAVE  dpad → mirror written to j2me.game.<id>.touchLayout
PASS TOUCH-RELOAD dpad mirror survives full Page.reload
PASS TOUCH-RESET 恢复默认触摸布局 restores dpad standard
PASS SIM-APPLY   emulator picker choice ×0.75 applies
PASS SIM-RELOAD  emulator value ×0.75 survives full Page.reload
PASS MALFORMED-theme=xyz  19 buttons, 0 selects, sheet rendered (1 blank label)
PASS MALFORMED-keypad=9   19 buttons, 0 selects, sheet rendered (1 blank label)
PASS LANDSCAPE   844×390 keypad body top 0 / bottom 390, overflow auto, scrolls to first stepper and last command
PASS STORE-RELOAD category 角色 persists through full reload (sessionStorage xiaochao.list.store.category = "1")
```

Wide viewport (`DROP-5W`): theme sheet body `width 420`, `center 682.5` of `viewport 1365`, `radius 22`.

### Device/runtime

Chrome `--headless=new` at 390×844, 1365×768 and 844×390 against `127.0.0.1:8095`; base Docker `127.0.0.1:8080`
used only as the negative control. CDP key events were delivered into the same-origin runtime iframe when focus
was inside it (the keypad sheet opened and closed by a real Escape this run).

## Findings

### [P3] Steppers in the floating-keypad menu are still not keyboard-reachable — apps/web/src/components/use-action-sheet-keys.js:32,38-42,83; apps/web/src/runtime/KeypadPiece.jsx:28,59-71

Trigger → a keyboard-only user opens the floating keypad menu (`.keypadPieceHandle`) and wants to change 大小 or 透明度.

Call path → `items()` queries only `.adm-action-sheet-button-item` (`use-action-sheet-keys.js:32`), so the arrow/Home/End
roving set is the five commands plus 取消; focus starts on `initialIndex:0`
(`KeypadPiece.jsx:28`, `use-action-sheet-keys.js:83`). `Tab` is intercepted and closes the sheet
(`use-action-sheet-keys.js:38-42`, no `shiftKey` branch). The four `extra` stepper `<button>`s
(`KeypadPiece.jsx:59-71`) are never in the list.

Verified → menu focus is 恢复默认位置和大小; two real ArrowDowns move to 隐藏键盘; an extra ArrowDown cycle only ever
visits `["恢复默认位置和大小","固定到布局中（取消浮空）","隐藏键盘","更多键盘设置…","按键映射…","取消"]`; real `Tab` closes the
sheet (`open:false`) instead of reaching a stepper.

Wrong result / impact → size/opacity cannot be changed from the keyboard inside this menu (they were Tab-reachable
before the hook). Low severity: the five primary commands are fully keyboard-operable (R1 P2 fixed), the steppers
still work by pointer (100% → 110% observed), and the same controls are reachable via
更多键盘设置… → 屏幕键盘. Recorded, not blocking.

Fix → include `.adm-action-sheet-extra button` in `items()` (or route Shift+Tab / a leading ArrowUp to the steppers),
and add a keyboard-stepper assertion to `verify-dropdowns.mjs` if in scope.

### [P3] A malformed URL lock still renders a blank disabled label — runtime/j2me/panel.js:562-565,602

Trigger → open a game with `?theme=xyz` or `?keypad=9` (a value that is not one of the option values).

Call path → assigning the out-of-list value leaves `selectedIndex = -1` and `select.value = ""`; `optionText()` returns
`String(select.value)` = `""` (`panel.js:562-565`), and the antd bridge button is created with that empty text
(`panel.js:602`).

Verified → both malformed locks: sheet rendered, 0 native selects, 19 `.opt-select` buttons, no exception;
`blankLabels:1` in each. (The row is disabled because it is locked, so it was not user-changeable in-panel anyway.)

Wrong result / impact → cosmetic: the locked row shows a blank disabled control instead of the raw value or a
fallback. The R1 crash/unmount is fixed; no functional loss.

Fix (optional) → when `selectedIndex < 0`, fall back to the raw query value or `options[0].text`.

No P0/P1/P2 findings. The two P3s above match the R2 diff/feature-audit items FA-R2-01/FA-R2-02; they are now confirmed
by independent execution.

## Residual Risk

- 未验证的平台或场景: Android APK install/launch, emulator and real device (`adb devices` empty); iOS; vendor WebView
  behavior for antd popup stacking and `position: fixed` inside the fullscreen runtime overlay/rotation; physical
  rotation/fullscreen (only `Emulation.setDeviceMetricsOverride` used); real device Back.
- Real physical keyboard Escape was not used; Escape was a CDP `Input.dispatchKeyEvent`, not a hardware key or the
  Android host Back event.
- Packaged assets: `apps/mobile/scripts/verify-web-assets.mjs` was not run because the untracked MRP vendor
  (`maopao-revival/vendor/vmrp.github.io`) is absent in this worktree. Not claimed as verified.
- Simulator screen-size presets and the standalone (non-bridge) `panel.js` native-select fallback were not driven
  end-to-end; preset code paths are untouched by this diff.
- Discriminativeness: the negative control (`8080`, base `96215dc`) fails `DROP-1`/native-select and times out on the
  category picker, so the harness rejects the pre-change build. Individual fix checks (removing the hook, the
  input-mapping exclusion, the CSS retarget, or the `selectedIndex` guard) were not A/B reverted in this pass; their
  discriminativeness is inferred from the R2 diff/feature-audit evidence, not independently re-executed here.
- Forward risks unchanged from the R2 diff pass: `use-action-sheet-keys.js` locates the sheet with a global
  `document.querySelector('.adm-popup.<class>')`, so two landscape keypad halves that both mount a sheet would contend
  for the first match (not proven reachable; the open sheet's mask blocks the other handle); the rAF focus retry
  (~120 frames) was not tested on a slow device.
- One driver run hit a CDP `Emulation.setDeviceMetricsOverride` timeout after several game loads; the landscape and
  store-reload checks were rerun in a fresh Chrome and passed, so this is an environment flake, not an app failure.
- External dependency: conclusions are based on `antd-mobile@5.43.0` DOM/CSS and this machine's Chrome 158.0.8127.108 (headless).

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P2 remains in R2.

## Decision

- `pass`

Rationale: the head build passes the full execution suite — `pnpm test:web` 366/366, `verify:app-contract` 17/17,
`verify:dropdowns` 10/10 and 21/21 twice, production build. Independent real-key runs reproduce every R1 P2 fix
(theme Escape/arrows/Tab + focus return; keypad focus/arrows/Enter/Escape + focus return to the handle) and the R1 P3
fixes (wide 420px sheet, landscape scroll, malformed-lock no-crash, store/touch/simulator/theme persistence through
reload). The negative control confirms the checks reject the pre-change build. The only remaining items are the two
non-blocking P3s (keypad-menu steppers not keyboard-reachable; malformed-lock blank label), and the unverified
platforms listed above. No P0/P1/P2.
