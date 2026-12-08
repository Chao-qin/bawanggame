# Review Report

## Context

- PR: #99 (`feat/dropdown-components`, draft)
- Base SHA: `96215dc` (`origin/main`)
- Head SHA: `b00eeae`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R1`
- Review pass: `diff`

Scope: full `git diff origin/main...HEAD` (single commit `b00eeae`). Feature audit and validation are separate passes.

## Findings

### [P2] Theme sheet and floating-keypad commands are not keyboard-focusable after the ActionSheet rewrite — apps/web/src/components/ThemeMenu.jsx:28-47, apps/web/src/runtime/KeypadPiece.jsx:36-66

Trigger: a keyboard-only user on a supported desktop viewport (the standards require 1365x768 etc.) opens 「主题」 or the
floating keypad menu and tries to reach the choices with Tab/Enter/arrow keys.

Call path: `ThemeMenu` drives the menu through antd-mobile `ActionSheet` `actions`; `KeypadMenu` drives the five commands
through `ActionSheet` `actions`. In the pinned antd-mobile `5.43.0`, every action is rendered as
`<a class="adm-plain-anchor adm-action-sheet-button-item" role="option">` with **no `href` and no `tabIndex`**
(`node_modules/.pnpm/antd-mobile@5.43.0_.../es/components/action-sheet/action-sheet.js:51-76`). An `<a>` without `href`
is not in the tab order and does not activate on Enter. The code this PR deletes did the opposite: it used focusable
`<button role="menuitemradio">`/`<button role="menuitem">`, moved focus to the checked option on open, and handled
ArrowUp/Down/Home/End plus Tab (`ThemeMenu.jsx` old `menu.current.querySelector('[aria-checked="true"]').focus()` and
`move()`; `KeypadPiece.jsx` old `menuKeys()`).

Wrong result: keyboard focus cannot enter the theme sheet at all, so no theme can be chosen by keyboard; the five
floating-keypad commands (恢复默认位置和大小, 固定到布局中（取消浮空）, 隐藏键盘, 更多键盘设置…, 按键映射…) cannot be
invoked by keyboard. Only Escape (via `useNativeBack`) dismisses the sheet. `verify-dropdowns.mjs` clicks the `<a>` with a
programmatic `.click()` (lines 112, 247), so it stays green and does not detect this. This is an accessibility regression
against the preserved "accessible labels"/keyboard behavior, not an intended antd-owned behavior (antd does not provide
focusability here).

Fix: render the choices as real focusable controls — either put antd-mobile `Button`s in the ActionSheet `extra` (or a
custom list) with `role="menuitemradio"`/`aria-checked`, or add `tabIndex={0}` plus Enter/Space and arrow handling to each
action — and move focus into the sheet on open (`afterShow` focusing the current/first action). Add a keyboard check to
`verify-dropdowns.mjs` (focus the trigger, Tab into the sheet, Enter, assert the theme changed) so this cannot regress
silently.

### [P3] `.adm-popup.themeActionSheet` / `.adm-popup.keypadActionSheet` width and radius rules target a 0×0 wrapper and are inert — apps/web/src/mobile-ui.css:983,1058

Trigger: open either sheet on a wide/desktop viewport.

Call path: `ThemeMenu` passes `popupClassName="themeActionSheet"`, `KeypadMenu` passes `popupClassName="keypadActionSheet"`.
antd-mobile puts that class on the `.adm-popup` root (`action-sheet.js:22-31` → `popup.js` root `div`); the `.adm-popup` root
is `position: fixed` with no width and its in-flow children are all `position: fixed`, so it is a 0×0 box. The visible
sheet is `.adm-popup-body` (`popup.css`: `position: fixed; left:0; width:100%`). The repository already documents exactly
this pitfall: "Never on the .adm-popup wrapper itself: it is a 0×0 box" and styles the body instead via
`.adm-popup .runtimeSheet` (`mobile-ui.css:729-732,703`).

Wrong result: `max-width: 420px; margin-inline: auto; border-radius: 22px 22px 0 0` never reach the visible sheet. On wide
screens both sheets render full-viewport width with antd's default `8px` top radius (`.adm-action-sheet-popup >
.adm-popup-body`), instead of the intended ≤420px centered sheet with 22px radius described by the design and the CSS
comment ("centred on a wide screen"). The lead's screenshots were at 390x844, where the rule difference is not visible.

Fix: target the body, e.g. `.adm-popup.themeActionSheet .adm-popup-body { left:0; right:0; margin-inline:auto;
max-width:420px; border-radius:22px 22px 0 0; }` (same for `keypadActionSheet`), or switch to a wrapper that exposes
`bodyClassName`. Re-check at a desktop viewport in `verify-dropdowns` / screenshots.

### [P3] Current theme is no longer exposed to assistive technology — apps/web/src/components/ThemeMenu.jsx:37

Trigger: a screen-reader user opens 「主题」.

Call path: the selected marker is `<span className="themeActionCheck" aria-hidden="true">✓`; the ActionSheet action items
carry no `aria-checked`/`selected` state, and the sheet itself has no accessible name/role. The removed menu used
`role="menuitemradio"` + `aria-checked={choice === id}` inside `role="menu" aria-label="主题"`.

Wrong result: assistive tech cannot tell which theme is active, and the "dialog" opened by the trigger
(`aria-haspopup="dialog"`) has no label. (Same class of regression applies to the keypad command list, which no longer
exposes `role="menuitem"`.)

Fix: convey the current selection in the accessible text/description (e.g. action `description` "当前" or an
`aria-label`), or render accessible radio semantics; give the sheet an accessible name.

### [P3] `sel.options[sel.selectedIndex].text` can throw when a URL-locked value is not in the option list — runtime/j2me/panel.js:597

Trigger: open 设置 → 模拟器 inside the app runtime frame with a runtime URL carrying an invalid locked value, e.g.
`?scale=abc`.

Call path: `config/urlparams.js:14-18` marks any query key present as `urlLocked` and stores the raw value. `selects()`
then sets `sel.value = query.get(key)` (line 583-586); an unknown value gives `selectedIndex = -1`. The new bridge branch
reads `sel.options[sel.selectedIndex].text` at **build time** (line 597). With `-1`, `sel.options[-1]` is `undefined` and
`.text` throws a TypeError, aborting the panel render. The native-select fallback and the pre-change code did not read
`selectedIndex` until a change event (when the value is valid), so this path is new.

Wrong result: the 模拟器 tab fails to render (only for malformed URL-locked values; normal values resolve to valid option
values and are unaffected). Low likelihood, but it is a new crash path introduced by the diff.

Fix: guard the lookup, e.g. `var chosen = sel.options[sel.selectedIndex] || sel.options[0]; textContent: chosen ?
chosen.text : String(sel.value)`; or validate a locked value against `opt.items` before assigning.

### [P3] DROP-3 does not assert that the catalog actually re-filters — apps/web/verify-dropdowns.mjs:124-139

Trigger: a regression where choosing a category updates the button label but no longer changes the query/list.

Call path: after choosing 角色 the check only asserts `document.querySelector('.categorySelect').textContent === '角色'`
(line 137-139). The design acceptance is "choosing a category updates the button **and the list** while keeping the
filter"; no assertion reads `.storeCard` contents/count or the emitted `category` request param.

Wrong result: DROP-3 stays green if `chooseCategory` stops filtering. The store change is otherwise correct today
(`chooseCategory` at `Stores.jsx:201-204` still sets the page and remembered value), but the guard is non-discriminative.

Fix: snapshot a store card count / first title before the choice, assert it changes after choosing a category (or assert
the `/__52java/catalog?category=1` request), and restore 全部分类 at the end.

## Verification

Commands actually run by this reviewer (cwd = worktree root):

- `git status --short` → clean (no generated/staged artifacts).
- `git diff --check origin/main...HEAD` → clean (exit 0).
- `node --test apps/web/src/dropdowns.test.js runtime/j2me/touch-layout.test.mjs` → `# tests 6`, `# pass 6`, `# fail 0`
  (new static guard and the rewritten `slots`/`renderControls` assertions pass).
- `grep` sweeps: no remaining `renderControls` callers or `TouchLayout.renderControls` uses (only the test/guard asserting
  its absence); no leftover `themeMenu`/`themeOption`/`themeBackdrop`/`keypadMenuItem` references in JS/JSX/CSS;
  `__XIAOCHAO_PICK__` exists only in `panel.js` and `RuntimeSettingsSheet.jsx`.
- Static inspection of the pinned antd-mobile `5.43.0` source/CSS (`action-sheet.js`, `popup.js`, `popup.css`,
  `action-sheet.css`) that grounds the P2/P3 findings: action items are `<a>` without `href`/`tabIndex`; `popupClassName`
  lands on the 0×0 `.adm-popup` root, not `.adm-popup-body`.
- Traced call chains: `Stores.jsx` → `PickerSelect`; `RuntimeSettingsSheet` → `TouchLayoutFields` →
  `window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__`/`useTouchLayout` → `touch-layout.js`; `RuntimeSettingsSheet`
  `__XIAOCHAO_PICK__` → `panel.js:selects()`; `KeypadPiece` → `KeypadMenu`; `ThemeMenu`.

Not independently rerun by this reviewer (accepted from the lead's evidence, not re-verified here): `pnpm test:web`
366/366, web build success, `VERIFY_BASE_URL=http://127.0.0.1:8095/ pnpm verify:dropdowns` 5/5 and with
`VERIFY_J2ME_FILE=新三国志.jar` 11/11, `verify:app-contract` 17/17.

Device/runtime: static review plus the two Node tests above. No browser/CDP run performed in this pass.

## Residual Risk

- 未验证的平台或场景:
  - Android APK 安装/启动、模拟器和真机、iOS；vendor WebView 中 antd popup 的层叠、`position: fixed` 在 fullscreen /
    旋转 / 全屏 overlay 内的表现（sentinel: `getContainer` 指向 `.runtime-overlay-root`）。
  - 桌面键盘可用性：本次 P2 未在真实键盘流程中验证；移动端截图无法暴露。
  - 桌面宽度下的 sheet 宽度/圆角（P3）未在宽视口截图确认；现有截图只有 390x844。
  - MRP runtime 未实际走一遍（`touch-layout.js` 仍被 `mrp-runtime.js` 使用，但未验证设置面板）。
  - 独立（非 React bridge）runtime 页面的 `panel.js` 原生 `<select>` 回退路径未在真实页面验证。
- 外部依赖: 审查依据 antd-mobile `5.43.0` 源码与 CSS；浏览器的 `<a>` 可聚焦性行为依标准推断（无 `href` 不可 Tab 聚焦）。
- 仍需人工确认: 键盘用户是否被认为是本次目标；若确认桌面键盘不在范围，P2 需以可追踪 artifact 记录风险接受后降级为 P3；
  P3 的桌面 sheet 宽度需在宽视口截图确认。

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable at R1: the P2 above is open and must be routed to the fixer.

## Decision

- `fix_required`

Rationale: one P2 accessibility/keyboard regression (theme sheet and floating-keypad commands became non-focusable because
antd-mobile renders ActionSheet actions as `<a>` without `href`/`tabIndex`, while the removed code was fully
keyboard-operable). Five P3s are recorded — popup width/radius CSS targeting the 0×0 `.adm-popup` wrapper, lost
`aria-checked`/dialog naming, a new `selectedIndex = -1` crash path in `panel.js`, and a non-discriminative DROP-3 guard.
The rewrite otherwise preserves the save/filter/reset/bridge semantics and the static guard and `slots` tests pass.
Feature audit and platform validation remain separate passes.
