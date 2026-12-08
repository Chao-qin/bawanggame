# Review Report

## Context

- PR: #99 (`feat/dropdown-components`, draft)
- Base SHA: `96215dc` (`origin/main`)
- Head SHA: `e730840` (`fix: make the dropdown menus keyboard-operable`)
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R2`
- Review pass: `feature-audit`

Scope: cold-start feature audit of every acceptance criterion in
`docs/superpowers/specs/2026-12-07-dropdown-component-consistency-design.md`, driven through the app served by the
worktree Nest server `http://127.0.0.1:8095/` (current build, containing the `e730840` fixes) with real browser input.
The R1 diff/feature/validation reports and the R2 diff report were read as inputs; the R2 diff pass is not repeated.
`http://127.0.0.1:8080/` (base `96215dc`) was available as a negative control but was not needed again in this pass
because the fix-dependent checks were confirmed on the new build.

## Acceptance Criteria Audit

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | No native `<select>` rendered in the app | **Met** | Static guard passes (subset run incl. `dropdowns.test.js`: 56/56; full `pnpm test:web` 366/366). DROP-1 `nativeSelects:0`, category control is `BUTTON`. Touch-layout editor `selects:0`; simulator panel `selects:0` (DROP-6/10). The only `<select>` left is the deliberate non-bridge fallback in `runtime/j2me/panel.js:596` (allowed by the spec; the app runtime frame always has the bridge). |
| 2 | Store category opens an antd-mobile Picker and still filters | **Met** | DROP-2 opens the Picker with 14 options. DROP-3 choosing 角色 changes the button label and the catalogue actually re-filters (`共 11,113 款` → `共 2,070 款`, request stays category-scoped). DROP-3B restores 全部分类. Remembered value still owned by `useRemembered('store.category')` (`Stores.jsx:190,201-204`). |
| 3 | Touch layout editor uses Pickers for every choice and saves the same layout (swap, action mapping, reset, per-game persistence) | **Met** | DROP-6: 34 `.pickerSelect` and 0 native selects. Independent CDP run: slot 1 → `2` produced `numbers=["2","1","3",…]` (swap preserved); action slot `↑` → `↓` wrote `actions.up="down"`; both persisted to `j2me.game.<id>.touchLayout` and **survived a full `Page.reload`** (`numbers=["2","1",…]`, `up:"down"`); `恢复默认触摸布局` restored `["1".."9","star","0","pound"]`, `up:"up"`, `dpad:"standard"`. Implementation mirrors the removed `renderControls` semantics (`KeypadSettingsFields.jsx:154-166`, `touch-layout.js:forGame`). |
| 4 | Simulator settings panel uses Pickers; values/presets/URL locks/custom reset survive; malformed locks do not crash | **Met** | DROP-10: 19 `.opt-select`, 0 selects. DROP-11 choosing ×0.5 applies and re-renders. Independent CDP run: changing a setting marks it `已自定义` and the per-row custom reset restores the default (最大). Valid lock `?scale=2`: 19 buttons, scale shown `×2` and its button disabled (lock preserved). Malformed lock `?theme=xyz` (DROP-12) and independently `?keypad=9`: 19 buttons, 0 selects, sheet still rendered, **no crash**. Presets code path (`manual()`/`PRESETS`) is untouched; not driven end-to-end (see Residual Risk). |
| 5 | Theme menu is an ActionSheet; writes the theme; keyboard operable; back/Escape; focus return; accessible state | **Met** | DROP-4/4K: `role="dialog"`, `aria-label="主题"`, focus enters the sheet on the current theme, four `menuitemradio` with exactly one `aria-checked`, cancel `menuitem`, all `tabIndex=0`. DROP-5 real `ArrowDown`+`Enter` wrote `data-app-theme=dark` / `localStorage xiaochao.theme.v1=dark`, closed, and returned focus to 主题. DROP-5T real `Tab` closes and returns focus. Independent run: real `Escape` invoked `close()` and returned focus to 主题 (popup body removed after its exit animation; focus return proves the close path ran). |
| 6 | Floating keypad menu is an ActionSheet with two steppers and five commands; keyboard operable; Escape closes; overlay root; short viewport scrolls | **Met, with a recorded P3** | DROP-8/8K: both steppers + all five commands, `role="dialog"`/`aria-label="键盘菜单"`, focus on 恢复默认位置和大小, commands `menuitem`, all `tabIndex=0`; rendered via `getContainer` = `.runtime-overlay-root` (`KeypadPiece.jsx:52-55`). DROP-9K real arrows move focus; DROP-9 real `Enter` hides the keypad; DROP-8E real `Escape` closes without hiding the keypad; DROP-9L at 844×390 body stays in viewport (`top:0,bottom:390`), `overflow-y:auto`, scrolls from first stepper to last command. Independent run confirmed `Escape` closes and focus returns to the `.keypadPieceHandle` (the opener). The size/opacity steppers are not arrow/Tab reachable (see FA-R2-01). |
| 7 | Static guard + browser smoke pass; `pnpm test:web` and build pass | **Met (build accepted from lead)** | Independently reran `node --test apps/web/src/dropdowns.test.js runtime/j2me/touch-layout.test.mjs runtime/j2me/input-mapping.test.mjs` → 56/56; `pnpm test:web` → 366/366. `pnpm verify:dropdowns` → 10/10 (lobby) and 21/21 (`VERIFY_J2ME_FILE=新三国志.jar`). The served build is proven current because fix-dependent checks (dialog role/aria-checked, real-key Escape, DROP-12, landscape scroll, DROP-3 re-filter) pass. The web `vite build` was not independently rerun to keep this audit read-only; accepted from lead evidence. |

Preserved behaviours spot-checked: remembered store category/filter (criterion 2), theme write (5), keypad prefs and
commands (6), touch-layout values + reload persistence (3), simulator values + valid/malformed locks + custom reset (4),
native-back/Escape layering (5/6), overlay-root rendering and landscape scrolling (6). Accessible labels are present on
triggers, sheet dialogs and steppers. Game input is unchanged except the intentional sheet-container exclusion
(`input-mapping.js:502`) required so Escape is not swallowed; `input-mapping.test.mjs` covers the layer exclusion.

## R1 Finding Resolution Status

| R1 finding | Status | Evidence |
|---|---|---|
| [P2] Theme choices and floating-keypad commands not keyboard-focusable | **Resolved** | `use-action-sheet-keys.js` adds `role=dialog`, dialog name, focusable items, `menuitem`/`menuitemradio`+`aria-checked`, Arrow/Home/End/Enter/Space/Tab. Real keys: DROP-4K, DROP-5 (ArrowDown+Enter), DROP-9K, DROP-9. Independent run reproduced focus-in-sheet and focus return. |
| [P2] Escape swallowed by the game key handler for the keypad sheet | **Resolved** | `.keypadActionSheet`/`.adm-action-sheet` added to `input-mapping.js:502`; `input-mapping.test.mjs` asserts the exclusion. Real `Input.dispatchKeyEvent` Escape closes the sheet (DROP-8E) on the new build; this check fails on base `96215dc` (see discriminativeness note). |
| [P3] Wide width/radius rules target the 0×0 `.adm-popup` wrapper | **Resolved** | Rules retarget `.adm-popup.<class> .adm-popup-body` (`mobile-ui.css:982-991`). DROP-5W: `width:420, center:682.5, viewport:1365, radius:22`. |
| [P3] Malformed URL-locked value blanks the 模拟器 tab | **Resolved (crash)** | `optionText()` guard (`panel.js:562-565`) at both read sites. DROP-12 (`?theme=xyz`) and independent `?keypad=9`: 19 buttons, 0 selects, sheet rendered, no exception. Residual cosmetic blank label recorded as FA-R2-02. |
| [P3] Theme current selection / sheet name not exposed to AT | **Resolved** | `role="dialog"` + `aria-label="主题"`, one `aria-checked` radio (DROP-4K); keypad commands `menuitem` (DROP-8K). |
| [P3] DROP-3 did not assert re-filtering | **Resolved** | DROP-3 now waits for count/first card to change and observes `11,113 → 2,070`; DROP-3B restores. |
| [P3] Landscape keypad sheet clipped above the viewport | **Resolved** | Body capped with `100dvh`/safe-area and `.adm-action-sheet` scrolls (`mobile-ui.css:1065-1083`); DROP-9L scrolls to the last command. |

## Findings

### [P3] The 大小/透明度 steppers in the floating keypad menu are not keyboard-reachable — apps/web/src/components/use-action-sheet-keys.js:7,32-42; apps/web/src/runtime/KeypadPiece.jsx:57-71

Trigger: a keyboard-only user opens the floating keypad menu to change keyboard size or opacity.

Call path: `items()` returns only `.adm-action-sheet-button-item` anchors, so the roving arrows/Home/End never include
the `extra` stepper `<button>`s. `Tab` is intercepted and closes the sheet (`use-action-sheet-keys.js:38-42`, no
`shiftKey` distinction). On open, focus is forced to the first command (`initialIndex:0`).

Verified: after opening the menu, the four stepper buttons exist (`count:4`) but the active element is
恢复默认位置和大小; pressing real `Tab` closed the menu instead of moving to a stepper.

Wrong result / impact: size/opacity in this menu cannot be operated from the keyboard (they were Tab-reachable before
the hook). Low severity: the five primary commands are fully keyboard-operable (the R1 P2 is fixed), and the same
scale/opacity controls are reachable through 更多键盘设置… → keyboard display settings. The design explicitly chose
"focus the first command" and "Tab closes".

Fix: include the `extra` buttons in the roving set while keeping role/tabIndex mapping to the action list, or route
Shift+Tab / a leading ArrowUp to the steppers before closing; add a keyboard stepper check to `verify-dropdowns.mjs`
if desktop keyboard operation of the steppers is in scope.

### [P3] A malformed URL lock renders a blank label for the locked row — runtime/j2me/panel.js:562-565,588-602

Trigger: a runtime URL locks a setting to a value that is not one of its options (e.g. `?theme=xyz`, `?keypad=9`).

Call path: assigning a non-option value to a native `<select>` leaves `selectedIndex = -1` and `select.value = ""`;
`optionText()` then returns `String(select.value)` = `""`, so the antd bridge button (`panel.js:602`) is created with
empty text.

Verified: `?keypad=9` and `?theme=xyz` both render 19 buttons with no exception, but the affected row's button text is
`""` (`MALFORMED_KEYPAD {keypad:"",disabled:true}`; DROP-12 `labels` third entry empty). The row is disabled (lock), so
the user cannot change it in-panel anyway.

Wrong result / impact: cosmetic only — the panel no longer crashes (R1 P3 fixed); an invalid deep-linked value is shown
as a blank disabled control rather than the raw value or a fallback. No functional loss.

Fix (optional): when `selectedIndex < 0`, fall back to the raw query value or `options[0].text`, e.g. pass the locked
value into `optionText` and display it.

No P0/P1/P2 findings.

## Verification

- Commands actually run by this reviewer (cwd = worktree root unless noted):
  - `git rev-parse HEAD`=`e730840`, `git rev-parse origin/main`=`96215dc`; `git status --short` → only the untracked
    `docs/reviews/2026-12-07-dropdowns-r2-diff.md` (plus this report).
  - `node --test apps/web/src/dropdowns.test.js runtime/j2me/touch-layout.test.mjs runtime/j2me/input-mapping.test.mjs`
    → `# tests 56, # pass 56, # fail 0`.
  - `pnpm test:web` → `# tests 366, # pass 366, # fail 0` (1.8s).
  - `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9911 pnpm verify:dropdowns` → `PASS 10/10` (DROP-1..5T).
  - `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9912 VERIFY_J2ME_FILE=新三国志.jar pnpm verify:dropdowns`
    → `PASS 21/21` (incl. DROP-6/7, DROP-8/8K/8E/9K/9L/9, DROP-10/11/12).
  - Custom read-only CDP drivers in `/tmp/xc-r2-audit/` (Chrome `--headless=new`, 390×844, ports 9921/9922/9924/9925)
    for: touch-layout swap + action mapping + per-game storage + full reload persistence + reset; simulator
    pick + custom reset; valid lock `?scale=2`; malformed lock `?keypad=9`; real-key `Tab`/`Escape` on the keypad menu
    and real-key `Escape` on the theme sheet with focus-return checks.
- Fix discriminativeness (would the checks fail if the fixes were removed?):
  - Remove `use-action-sheet-keys.js` → DROP-4K (dialog role / aria-checked / tabIndex), DROP-5 (ArrowDown+Enter),
    DROP-5T (Tab close) and DROP-8K fail.
  - Remove the `input-mapping.js:502` exclusion → the game key handler swallows Escape over the sheet; DROP-8E's real
    `Input.dispatchKeyEvent` Escape would not close it (the R1 validation reproduced the swallow on `b00eeae`).
  - Revert the CSS to `.adm-popup` targeting → DROP-5W (`width ≤ 421`, centred) and DROP-9L fail.
  - Remove the `selectedIndex` guard → DROP-12's malformed-lock load throws and the emulator wait times out.
  - Revert DROP-3 to a label-only assertion → it would stay green on a broken filter; the strengthened version compares
    catalogue count/first card.
- Device/runtime: Chrome `--headless=new` at 390×844, 844×390, 1365×768 against the worktree server `127.0.0.1:8095`.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch, emulator and real device; iOS; vendor WebView behavior for antd popup stacking and
    `position: fixed` inside the fullscreen runtime overlay/rotation.
  - Real physical keyboard Escape routed from the Android host back key into the same-origin runtime frame (this pass
    used CDP `Input.dispatchKeyEvent`, not a physical key or a host Back event).
  - Simulator screen-size presets and the standalone (non-bridge) `panel.js` native-select fallback were not driven
    end-to-end; presets code is untouched by this diff.
  - Web `vite build` was not independently rerun in this read-only pass; accepted from lead evidence. The served build
    is proven current via fix-dependent checks.
- 外部依赖: conclusions are grounded on `antd-mobile@5.43.0` DOM/CSS and this machine's Chrome.
- 仍需人工确认:
  - Multi-instance edge: `use-action-sheet-keys.js` locates the sheet with a global
    `document.querySelector('.adm-popup.<class>')`. In landscape two floating keypad halves could each mount a
    `keypadActionSheet`; the first match is used. Not proven reachable (the open sheet's full-screen mask blocks the
    other handle), recorded as a forward risk, not blocking.
  - Focus timing: the hook retries for up to ~120 rAF frames; an extremely slow mount could leave a given open
    non-keyboard-operable until reopened. Not observed on this machine.
  - Whether keyboard operation of the keypad menu's size/opacity steppers (FA-R2-01) is in scope for this release.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P2 remains in R2. FA-R2-01 and FA-R2-02 are P3 and non-blocking.

## Decision

- `pass`

Rationale: every acceptance criterion is met on the fixed build. The R1 P2s (ActionSheet keyboard operability, Escape
swallowed by the game key handler) and all R1 P3s are independently reproduced as fixed with real keys. The core
save/filter/reset/persistence semantics are preserved (store re-filter, touch-layout swap/action/reset/ reload
persistence, simulator apply/custom-reset/valid+malformed locks, theme write). Two P3s remain (keypad-menu steppers not
keyboard-reachable; malformed-lock blank label), neither blocking, with alternate paths or cosmetic impact. P0/P1/P2:
none. Remaining platform validation (Android/iOS/vendor WebView) is called out as residual risk.
