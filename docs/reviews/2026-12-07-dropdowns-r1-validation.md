# Review Report

## Context

- PR: #99 (`feat/dropdown-components`, draft)
- Base SHA: `96215dc` (`origin/main`)
- Head SHA: `b00eeae`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R1`
- Review pass: `validation`

Scope: cold-start execution review on the worktree head `b00eeae`. Every check below was run by this reviewer
against the worktree Nest server `http://127.0.0.1:8095/`, with the pre-change Docker deployment
`http://127.0.0.1:8080/` (base `96215dc`) used only as a differential control. The R1 diff and feature-audit reports are
separate and not repeated.

## Findings

### [P2] Theme actions and the five floating-keypad commands are not keyboard-focusable — apps/web/src/components/ThemeMenu.jsx:28-47, apps/web/src/runtime/KeypadPiece.jsx:55-61

Trigger -> a keyboard user on a desktop viewport opens 「主题」 (or the floating keypad menu) and tries to reach/activate a
choice with Tab and Enter.

Call path -> both surfaces pass the choices to antd-mobile `ActionSheet` `actions`. `antd-mobile@5.43.0` renders each
action as `<a class="adm-plain-anchor adm-action-sheet-button-item" role="option">` with no `href` and no `tabindex`
attribute (`node_modules/.../es/components/action-sheet/action-sheet.js:51-76`). An `<a>` without `href` is not
focusable; the `.tabIndex` IDL property still reads `0`, which is misleading.

Verified (Chrome `--headless=new`, 1365x768, real `Input.dispatchKeyEvent`):
- Theme: Enter on the 主题 trigger opens the sheet and focus stays on the trigger. Then 60 real Tab presses walked the
  page tabs/search/store cards and the footer, and **never entered the sheet** (`tabEnteredSheet:false`). The 5 action
  anchors are appended after the app root, but the last focusable in the document is the footer button — the anchors
  are not in tab order (`anchorIsLastInDocument:false`). `a.focus()` is a no-op (`document.activeElement` stays on
  `.main`), so `focus()` + Enter cannot activate a theme either.
- Keypad: Tab does enter the sheet, but only reaches the four `extra` stepper buttons (`缩小键盘`/`放大键盘`/`更透明`/`更不透明`);
  after the fourth it leaves the sheet to `BODY` and the toolbar. The five command anchors never receive focus and
  `focus()` on them is a no-op; Enter on a focused command does nothing (the sheet stayed open, `keypadVisible` unchanged).

Wrong result / impact -> a keyboard-only user cannot choose a theme or invoke 恢复默认位置和大小 / 固定到布局中 / 隐藏键盘 /
更多键盘设置… / 按键映射…. This reproduces FA-R1-01. The Enter-key activation of the two stepper buttons does work
(`100%` -> `110%`), so the regression is limited to the action rows and the theme choices.

Fix -> render the choices as focusable controls (`Button`s in `extra`, or a custom `role="menuitemradio"` list with
Enter/Space/arrow handling), move focus into the sheet on open, and add a Tab/Enter assertion to `verify-dropdowns.mjs`
instead of only `.click()`.

### [P2] Escape no longer closes the floating keypad menu; the game's input mapping swallows it — runtime/j2me/input-mapping.js:502, apps/web/src/runtime/KeypadPiece.jsx:36-66

Trigger -> open the floating keypad menu and press Escape while a stepper has focus (or with focus in the runtime frame).

Call path -> `input-mapping.js:502` excludes input while the target is inside `..., .keypadMenu, .adm-dialog`. The
removed menu was `<div className="keypadMenu">` (`git show origin/main:apps/web/src/runtime/KeypadPiece.jsx:84`). The new
sheet's classes are `.keypadActionSheet` / `.keypadMenuExtra` / `.keypadMenuRow`; none is `.keypadMenu`, so the game's
capturing `keydown` handler treats Escape as game input (`Escape -> ret`) and calls `swallow()` (`preventDefault` +
`stopImmediatePropagation`, lines 483-486). `useNativeBack`'s window-bubble Escape handler never runs.

Verified with a synthetic `KeyboardEvent('keydown',{key:'Escape'})` dispatched on a stepper button (real CDP Escape is not
delivered into the same-origin iframe in headless, so it cannot be used as evidence here):
- New build: `event.defaultPrevented === true`, `notCancelled === false`, sheet still open (`openAfter:true`).
- A/B control: adding `class="keypadMenu"` to the sheet root at runtime (no source change) makes the same event bubble to
  `useNativeBack`, which closes the sheet (`openAfter:false`).
- Base control (`http://127.0.0.1:8080/`, old `.keypadMenu`): the same Escape closes the menu (`openAfter:false`).

Wrong result / impact -> Escape does not close the floating keypad menu (criterion 6), and any key bound by the game is
consumed as game input while the menu is open. The Android host back key still works through
`__XIAOCHAO_NATIVE_BACK_OVERRIDE__` (it is a function while the sheet is open), so this is the desktop-keyboard path.

Fix -> add `.keypadActionSheet` (or restore a shared `keypadMenu` class) to the `input-mapping.js:502` exclusion list,
and extend `runtime/j2me/input-mapping.test.mjs:244` (which still iterates `.keypadMenu`) to cover the new class.

### [P3] The wide-screen width/radius rules target the 0x0 `.adm-popup` wrapper and never reach the visible sheet — apps/web/src/mobile-ui.css:983,1058

Trigger -> open either sheet on a wide/landscape viewport.

Verified at 1365x768 (theme) and in landscape (keypad): `.adm-popup.themeActionSheet` / `.adm-popup.keypadActionSheet`
measure **0x0**; the visible `.adm-popup-body` is **1365px wide** (`max-width:none`, `border-radius:8px`), and the theme
sheet is **844px** wide at 844x390. The intended `max-width:420px; margin-inline:auto; border-radius:22px` never applies.

Fix -> target `.adm-popup.themeActionSheet .adm-popup-body` (and the keypad equivalent) with
`left:0; right:0; margin-inline:auto; max-width:420px; border-radius:22px 22px 0 0;`, or use a wrapper exposing
`bodyClassName`.

### [P3] The floating keypad menu is taller than a short landscape screen and its top is clipped with no scroll — apps/web/src/mobile-ui.css:1058-1072, apps/web/src/runtime/KeypadPiece.jsx:36-66

Trigger -> rotate to landscape on a phone-sized viewport (844x390) and open the floating keypad menu.

Verified: `.adm-popup-body` is **542px** tall in a 390px-tall viewport, `top:-152`, `overflow-y:hidden`; the hint and
both 大小/透明度 stepper rows (the `extra`) are above the viewport and unreachable, with no scroll. Rotating from
portrait to landscape while the menu is open dismisses it (`sheetExists:false` after
`Emulation.setDeviceMetricsOverride`), so the same user cannot reopen it in portrait without rotating back.

Fix -> cap the sheet body to the visual viewport (`max-height: calc(100dvh - safe-area-inset-* )`) with `overflow-y:auto`
on the action list, and decide/verify whether an open menu should survive rotation.

### [P3] A malformed URL-locked value unmounts the runtime settings sheet — runtime/j2me/panel.js:597 (bridge branch)

Trigger -> open a running game with `?theme=xyz` or `?keypad=9`.

Call path -> `urlparams.js` stores the out-of-list locked value; `panel.js:583-586` sets `sel.value` and gets
`selectedIndex === -1`; the bridge branch reads `sel.options[sel.selectedIndex].text` (line 597) and throws inside
`__XIAOCHAO_SETTINGS_HOST__.attach()`.

Verified: the settings sheet opens with its four tabs, but clicking 模拟器 throws and the **entire sheet unmounts**
(`tabs:[]`, `contentLen:0`, `sheetVisible:false`, `__XIAOCHAO_PICK__:undefined`, no `.gameSettingsHost`). This is
stronger than FA-R1-03 (which reported a blank pane). Negative control: base `http://127.0.0.1:8080/` renders the
面板 with 19 native `<select>`s for the same two URLs. (A concurrent `screen.js:378` "reading 'width'" error is
pre-existing and unrelated.)

Fix -> guard the lookup (`var chosen = sel.options[sel.selectedIndex] || sel.options[0];`) or validate a locked value
against `opt.items` before assigning.

### [P3] Current theme and sheet name are not exposed to assistive technology — apps/web/src/components/ThemeMenu.jsx:25,32-38

Trigger -> a screen-reader user opens 主题 or the keypad menu.

Verified: `.adm-popup-body` in both sheets has `role=null` and `aria-label=null`; the action items are `role="option"`
with no `aria-checked`/`aria-selected`; the current-theme marker is `aria-hidden="true"`. The removed menu exposed
`role="menuitemradio"` + `aria-checked` inside `role="menu" aria-label="主题"`. Matches FA-R1-04.

Fix -> accessible selected state and a dialog/list name.

### [P3] DROP-3 only asserts the label and would stay green if filtering broke — apps/web/verify-dropdowns.mjs:138-139

The current behavior is correct (independently observed `GET /__52java/catalog?page=1&category=1` and the first cards
change to 凡人修仙传2-乱星海), but the check only reads `.categorySelect` text. Same as FA-R1-05; recorded, not a product
defect.

Fix -> snapshot card count/first title (or the request URL) before/after and restore 全部分类.

## Verification

Commands actually run by this reviewer (cwd = worktree root unless noted):

- `git status --short` / `git log --oneline -5` -> branch `feat/dropdown-components` at `b00eeae`; only the two prior review
  reports untracked.
- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9511 pnpm verify:dropdowns` -> `PASS 5/5`.
- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9512 VERIFY_J2ME_FILE=新三国志.jar pnpm verify:dropdowns` ->
  `PASS 11/11`.
- `pnpm verify:app-contract` -> `PASS 17/17`.
- `pnpm test:web` -> `# tests 366`, `# pass 366`, `# fail 0`.
- `pnpm build` -> built in 8.96s; output `/Users/huangqinchao/work/project/xiaochao-bawang-wt-dropdown-components/apps/web/dist/`
  (generated, ignored; not committed).
- `adb devices` -> no devices.
- `pnpm mobile:prepare-web` -> fails because the untracked `maopao-revival/vendor/vmrp.github.io` is absent in this
  worktree (environment limitation, not a change defect). `pnpm mobile:verify-web` then fails on the missing staging
  files as a consequence.
- Custom read-only CDP drivers (Chrome `--headless=new`, unique ports 9611-9665) for: real Tab/Enter navigation of the
  theme sheet and keypad menu, anchor focus/activation, wide/landscape sheet measurement, malformed URL locks
  (`?theme=xyz`, `?keypad=9`) on new build and base `8080`, touch-layout choose/reload/reset, store re-filter, and the
  Escape A/B (`keypadMenu` class experiment).

Key results:

- Theme sheet 1365x768: root `0x0`, body `1365x311`, `max-width:none`, radius `8px`. Keypad sheet same: body `1365x542`.
- Landscape 844x390: keypad sheet body `542px` tall at `top:-152`, `overflow:hidden`; theme sheet body `844px` wide, fits.
- Touch layout: dpad set to 左右镜像 -> `mirror`, persisted after a full `Page.reload`, reset restored `standard` and
  cleared storage (`{}`).
- Store: choosing 角色 changed the first cards and fired `__52java/catalog?page=1&category=1`.
- Malformed lock: new build `.gameSettingsHost:false`, sheet unmounted; base build 19 native selects rendered.

## Residual Risk

- Android APK/device/emulator, iOS, and vendor WebView were not run (no `adb` device; `maopao-revival/vendor` missing).
  Real-device antd popup stacking, fullscreen, and rotation remain unverified.
- Real physical-key Escape routed into the same-origin runtime iframe was not observable via headless CDP (Escape was
  not delivered to either document); the keypad-menu Escape regression is proven with a document-level synthetic
  `KeyboardEvent`, an A/B class experiment, and the base-build control, not a physical key.
- Native Android back through `__XIAOCHAO_NATIVE_BACK_OVERRIDE__` was observed to be registered (function) while the
  keypad sheet is open, but the host call path was not executed.
- Fullscreen (`requestFullscreen`) and true mobile rotation (device orientation) were emulated only with
  `Emulation.setDeviceMetricsOverride`; the landscape clipping finding uses that emulation.
- `pnpm mobile:prepare-web` / packaged-asset verification could not run due to the missing untracked vendor assets.

## Decision

- `fix_required`

Rationale: the two R1 P2s are independently reproduced (theme/keypad commands not keyboard-focusable; wide-sheet rule
inert), and this pass adds a P2: Escape no longer closes the floating keypad menu because the new sheet lost the
`.keypadMenu` class that `input-mapping.js` excludes. The malformed URL-lock crash, landscape clipping, and AT gaps are
P3. P0/P1: none.
