# Review Report

## Context

- PR: #99 (`feat/dropdown-components`, draft)
- Base SHA: `96215dc` (`origin/main`)
- Head SHA: `b00eeae`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R1`
- Review pass: `feature-audit`

Scope: cold-start feature audit of every acceptance criterion in
`docs/superpowers/specs/2026-12-07-dropdown-component-consistency-design.md`, driven through the built app on the
worktree server `http://127.0.0.1:8095/` with real browser input. The pre-change Docker deployment
(`http://127.0.0.1:8080/`, base `96215dc`) was used as a differential control. The R1 diff pass is separate and not
repeated here.

## Acceptance Criteria Audit

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | No native `<select>` rendered in the app | **Met** | Store page: `document.querySelectorAll('select').length === 0`. Touch layout editor: `.touchLayoutEditor select` count 0, 34 `.pickerSelect`. Simulator panel (app frame): `.gameSettingsHost select` count 0, 19 `.opt-select`. Static guard passes (`dropdowns.test.js` 6/6). The native `<select>` remains only in `runtime/j2me/panel.js` as the deliberate non-bridge fallback (allowed by the spec). |
| 2 | Store category opens an antd-mobile Picker and still filters | **Met** | Picker opens with 14 options. Choosing 角色 changes `.categorySelect` label to 角色, fires `GET /__52java/catalog?page=1&category=1`, and the rendered `.storeCard` set changes (first titles changed; e.g. 凡人修仙传2-乱星海 appears). Remembered category query is unchanged. The DROP-3 guard itself is non-discriminative (see FA-R1-05). |
| 3 | Touch layout editor uses Picker for every choice and saves the same layout (swap, action mapping, reset, per-game persistence) | **Met (reload not exercised)** | 34 pickers replace the 34 native selects. Number swap: choosing `2` in slot 1 produced `numbers = ["2","1","3",…]` through `__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__`. The same array was persisted via `Settings.touchLayout(gameId)` keyed by the game id. Reset (`恢复默认触摸布局`) restored `["1".."9","star","0","pound"]`, cleared stored layout (`{}`), and reset `dpad` to `standard`. Action-slot options and the swap rule match the removed `renderControls`. Persistence across a full page reload was not separately exercised (see Residual Risk). |
| 4 | Simulator settings panel uses Picker and still saves/applies values; presets/URL locks/custom reset survive | **Met for normal and valid URL locks; Not met for a malformed URL-locked value** | Normal: 19 `.opt-select` buttons, choosing ×0.5 applied (`DROP-11`). Valid lock `?scale=2`: 19 buttons and the panel shows ×2 (lock preserved). Presets/custom-reset code path is untouched. Malformed lock `?theme=xyz` or `?keypad=9`: the 模拟器 tab renders **blank** (no host, no rows) on the new build, while the base build renders its 19 native selects — see FA-R1-03. |
| 5 | Theme menu is an ActionSheet that still writes the theme; back/Escape and focus return work | **Met for write/Escape/focus; Not met for keyboard selection; wide layout deviates** | Choosing 夜潮 wrote `data-app-theme="dark"` and `localStorage xiaochao.theme.v1=dark`, then closed (`DROP-5`). Escape closed the sheet and returned focus to the 主题 trigger. Real keyboard Tab never reached any action item (FA-R1-01). At 1365×768 the sheet is 1365px wide (FA-R1-02). |
| 6 | Floating keypad menu is an ActionSheet with the same two steppers and five commands; back/Escape and focus return work; render in the player overlay root | **Met for structure/commands/native-back/focus return; Not met for keyboard invocation; real-key Escape in the iframe inconclusive** | Both steppers (`大小`/`透明度`) plus all five commands render; 隐藏键盘 hides the keypad (`DROP-8/9`). While open, the iframe's `__XIAOCHAO_NATIVE_BACK_OVERRIDE__` is a function, and after close focus returned to `.keypadPieceHandle`. A synthetic `keydown` Escape closes the sheet; real CDP Escape routed into the iframe did not close it (harness routing, not reproduced as a product defect — see Residual Risk). Five commands are not keyboard-reachable (FA-R1-01). |
| 7 | Static guard and browser smoke pass; `pnpm test:web` and web build pass | **Met (test:web/build accepted from lead)** | Independently reran `node --test apps/web/src/dropdowns.test.js runtime/j2me/touch-layout.test.mjs` → 6/6. Independently reran `pnpm verify:dropdowns` → 5/5, and with `VERIFY_J2ME_FILE=新三国志.jar` → 11/11. `pnpm test:web` 366/366 and web build were not rerun by this reviewer (accepted from the lead's evidence). |

## Findings

### [P2] Theme and floating-keypad command rows are not keyboard-operable through the ActionSheet rewrite — apps/web/src/components/ThemeMenu.jsx:28-47, apps/web/src/runtime/KeypadPiece.jsx:55-61

Trigger: a keyboard-only user on a desktop viewport opens 「主题」 or the floating keypad menu and presses Tab/Enter to
choose a theme or a keypad command.

Call path: both surfaces pass their choices to antd-mobile `ActionSheet` `actions`. The pinned `antd-mobile@5.43.0`
renders each action as `<a class="adm-plain-anchor adm-action-sheet-button-item" role="option">` with no `href` and no
`tabIndex` (`.../es/components/action-sheet/action-sheet.js:51-76`). The deleted implementations used focusable
`<button role="menuitemradio|menuitem">` and key handling.

Verified: after focusing the 主题 trigger and pressing real Enter, the sheet opened, but eight consecutive real Tab
presses moved focus through the page tabs / search input and never entered the sheet (`reachedSheet: false`). For the
floating keypad, Tab reached only the two `extra` steppers (`−/+`) and then left the sheet; none of the five commands
received focus (`reachedAction: false`). Escape still closes and focus returns (see criteria 5/6).

Wrong result / impact: a desktop keyboard user cannot select a theme or invoke the five keypad commands (restore,
dock, hide, more settings, mapping). This regresses the removed keyboard behavior and violates the UI standards
checklist ("Controls remain reachable, labeled, focusable, and usable with touch and keyboard"). `verify-dropdowns.mjs`
clicks these `<a>`s programmatically, so it stays green.

Fix: render the choices as focusable controls (e.g. antd-mobile `Button`s in `extra`, or a custom list with
`role="menuitemradio"`/`aria-checked` and Enter/Space/arrow handling) and move focus into the sheet on open. Add a
keyboard check to `verify-dropdowns.mjs` (Tab/Enter, not `.click()`).

### [P3] The centred-sheet width/radius rules target the 0×0 `.adm-popup` wrapper and never reach the visible sheet — apps/web/src/mobile-ui.css:983,1058

Trigger: open either sheet on a wide/desktop viewport.

Call path: `ThemeMenu` passes `popupClassName="themeActionSheet"` and `KeypadMenu` passes
`popupClassName="keypadActionSheet"`; antd-mobile puts that class on the `.adm-popup` root, whose in-flow children are
all `position: fixed`, so the root is 0×0. The visible sheet is `.adm-popup-body`.

Verified at 1365×768: `.adm-popup.themeActionSheet` measured **0×0**, `.adm-popup-body` and `.adm-action-sheet`
measured **1365×311**, `body max-width: none`. The intended `max-width: 420px; margin-inline: auto; border-radius:
22px` is inert, so the theme sheet spans the whole desktop width with antd's default radius, contradicting the design
and the CSS comment ("centred on a wide screen"). The keypad sheet uses the same selector and has the same defect.

Fix: target the body, e.g. `.adm-popup.themeActionSheet .adm-popup-body { left:0; right:0; margin-inline:auto;
max-width:420px; border-radius:22px 22px 0 0; }` (same for `keypadActionSheet`), or switch to a wrapper exposing
`bodyClassName`. Add a wide-viewport assertion to `verify-dropdowns`.

### [P3] A malformed URL-locked value blanks the 模拟器 settings tab — runtime/j2me/panel.js:597 (bridge branch), surfaced via apps/web/src/runtime/RuntimeSettingsSheet.jsx:12-52

Trigger: open 设置 → 模拟器 inside the app runtime frame with a runtime URL whose locked value is not in the option
list, e.g. `?theme=xyz` or `?keypad=9` (and `?scale=abc`).

Call path: `runtime/j2me/config/urlparams.js:14-18` sets `urlLocked[key]` and stores the raw value; `panel.js:583-586`
assigns it to `sel.value`, yielding `selectedIndex === -1`. The new bridge branch reads
`sel.options[sel.selectedIndex].text` at build time (`panel.js:597`), so `options[-1]` is `undefined` and `.text`
throws, aborting `render()` from `__XIAOCHAO_SETTINGS_HOST__.attach()`.

Verified: on the new build, `?theme=xyz` and `?keypad=9` reach the toolbar and tabs but the 模拟器 pane is empty
(no `.gameSettingsHost`, no rows, `__XIAOCHAO_PICK__` unset). On the base build (`http://127.0.0.1:8080/`) the same
URLs render 19 native `<select>`s with no error. `?scale=2` (valid lock) renders 19 pickers — so the failure is
specific to an out-of-list locked value. (`?scale=abc` additionally trips the pre-existing `screen.js` scaling error,
so `theme`/`keypad` are the clean reproductions.)

Wrong result / impact: with an invalid URL-locked setting, the whole simulator settings panel fails to render. Low
likelihood (malformed deep link), but it is a new crash path introduced by the bridge branch.

Fix: guard the lookup, e.g. `var chosen = sel.options[sel.selectedIndex] || sel.options[0]; textContent: chosen ?
chosen.text : String(sel.value);`, or validate a locked value against `opt.items` before assigning.

### [P3] The current theme and the sheet name are not exposed to assistive technology — apps/web/src/components/ThemeMenu.jsx:25,32-38

Trigger: a screen-reader user opens 「主题」.

Call path: the selected marker is `<span class="themeActionCheck" aria-hidden="true">✓` (line 37); the ActionSheet
action items carry no `aria-checked`/selected state and the sheet has no accessible name. The removed menu used
`role="menuitemradio"` + `aria-checked` inside `role="menu" aria-label="主题"`. The trigger now declares
`aria-haspopup="dialog"` (line 25) but the dialog is unnamed and the current theme is invisible to AT.

Wrong result / impact: assistive tech cannot tell which theme is active, and the dialog is unlabeled. Same class of
regression applies to the keypad command list (no `role="menuitem"`). Recorded; not blocking.

Fix: convey the current selection in accessible text (`description` "当前" / `aria-label`) and give the sheet an
accessible name.

### [P3] DROP-3 does not assert that the catalog actually re-filters — apps/web/verify-dropdowns.mjs:138-139

Trigger: a regression where choosing a category updates the button label but no longer changes the query/list.

Call path: after choosing 角色 the check only asserts `.categorySelect` text equals 角色. No assertion reads the
`.storeCard` contents/count or the `category` request parameter.

Verified: the behavior is correct today — an independent run observed `GET /__52java/catalog?page=1&category=1` and a
changed card set — but the guard would stay green if filtering broke. Non-discriminative test, not a product defect.

Fix: snapshot card count/first title (or the catalog request) before/after the choice and restore 全部分类.

## Verification

- Commands actually run by this reviewer (cwd = worktree root unless noted):
  - `git status --short` / `git diff --stat origin/main...HEAD` → only the diff report is untracked; branch matches
    `b00eeae`.
  - `node --test apps/web/src/dropdowns.test.js runtime/j2me/touch-layout.test.mjs` → `# tests 6`, `# pass 6`,
    `# fail 0`.
  - `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9411 pnpm verify:dropdowns` → `PASS 5/5`.
  - `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_CDP_PORT=9412 VERIFY_J2ME_FILE=新三国志.jar pnpm verify:dropdowns`
    → `PASS 11/11`.
  - Custom read-only CDP driver (`/tmp/xc-dropdown-audit/audit.mjs`) for real-keyboard and edge flows: store
    re-filter (request + list change), theme real Tab/Enter + Escape + focus return, 1365×768 sheet measurement,
    touch-layout swap/reset/persistence, floating-keypad keyboard.
  - Custom CDP driver 2/3/4/6 for iframe key handling and the URL-lock matrix, with `http://127.0.0.1:8080/`
    (base `96215dc`) as the differential control.
- Device/runtime: Chrome `--headless=new` at 390×844 (mobile emulation) and 1365×768 (desktop), against the worktree
  Nest server `127.0.0.1:8095`.
- Not independently rerun (accepted from lead evidence): `pnpm test:web` 366/366, web build success,
  `verify:app-contract` 17/17.

## Residual Risk

- 未验证的平台或场景:
  - Android APK/device/emulator, iOS, and vendor WebView behavior for antd popup stacking / `position: fixed` inside
    the fullscreen runtime overlay and rotation.
  - Real keyboard Escape routed into the runtime iframe: a synthetic `keydown` closes the floating-keypad sheet and
    `__XIAOCHAO_NATIVE_BACK_OVERRIDE__` is registered while open, but real CDP Escape dispatched while the iframe had
    focus was not observed to close it in headless (likely CDP cross-frame key routing). No product defect proven.
  - Touch-layout persistence across a full reload (per-game storage write was confirmed; the reload restore was not
    exercised).
  - 模拟器 presets / custom-value reset and the standalone (non-bridge) `panel.js` native-select fallback were not
    driven end-to-end.
  - The `verify-dropdowns` keyboard gap means the P2 is only caught manually today.
- 外部依赖: findings grounded on `antd-mobile@5.43.0` source/CSS and observed DOM; `<a>`-without-`href` focusability is
  standard browser behavior and was confirmed by the real Tab sequence.
- 仍需人工确认: whether desktop keyboard operation is in scope for this release. If it is declared out of scope, the P2
  needs a traceable risk-acceptance artifact before merge; otherwise route to the fixer.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable at R1: FA-R1-01 is open and must be routed to the fixer.

## Decision

- `fix_required`

Rationale: all core dropdown substitutions preserve their save/filter/reset/persistence semantics (store filter
request fires, touch-layout swap/reset/persist works, simulator values apply, theme writes). However, the diff pass's
P2 is independently reproduced: the theme choices and the five floating-keypad commands are not keyboard-reachable
after moving to `ActionSheet`. Additionally reproduced: the wide-viewport sheet width rule is inert (full 1365px
sheet), and a malformed URL-locked value blanks the 模拟器 panel on the new build where the base build renders. The
remaining P3s (theme AT state, non-discriminative DROP-3) are recorded. P0/P1: none.
