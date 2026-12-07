# Dropdown Component Consistency

## Task Contract

- **Goal behavior:** every player-facing dropdown or menu that chooses one value uses an antd-mobile control with the
  app's own styling, instead of a native `<select>` or a one-off popover: the Java store category, the runtime touch
  layout editor, the simulator settings panel, the header theme menu and the floating keypad menu.
- **Scope:** `apps/web/src/components/Stores.jsx`, `components/ThemeMenu.jsx`, `runtime/KeypadPiece.jsx`,
  `runtime/KeypadSettingsFields.jsx`, `runtime/RuntimeSettingsSheet.jsx`, `runtime/j2me/panel.js`, related CSS, the
  runtime touch-layout module, a static guard plus a browser smoke script. No change to store filtering, theme
  semantics, keypad preferences, touch-layout saving, simulator settings values or game input.
- **Preserve:** remembered store category and filter results; theme choice, system-following and palette switching;
  keypad menu actions (size, opacity, reset, dock, hide, open settings/mapping); touch-layout number-swap and action
  mapping semantics, the `xiaochao:keypadreset` event and per-game persistence; simulator settings values, presets,
  URL locks and custom-value reset; native-back/Escape layering; runtime overlay stacking and fullscreen; focus return
  to the game; 44px touch targets and accessible labels.
- **Acceptance:** no native `<select>` is rendered in the app; the store category opens an antd-mobile Picker and
  still filters; the touch layout editor and the simulator settings panel use antd-mobile Pickers for every choice and
  save the same values, and a malformed URL lock no longer aborts the simulator panel; the theme menu is an
  antd-mobile ActionSheet that still writes the theme and is operable by keyboard; the floating keypad menu is an
  antd-mobile ActionSheet with the same steppers and actions, operable by keyboard, closable with Escape and scrollable
  on short landscape viewports; the static guard and browser smoke pass; `pnpm test:web` and the web build pass.

## Context

The shell already uses antd-mobile for most inputs (`Selector`, `Slider`, `Switch`, `Picker` through
`components/PickerSelect.jsx`). A few choices bypassed it:

| Surface | Current | Problem |
|---|---|---|
| Java store 分类 | native `<select>` (`Stores.jsx:259`) | OS-styled popup with blue system highlight; does not follow the app theme; inconsistent with every other choice. |
| Runtime 本游戏键位 | `runtime/j2me/touch-layout.js:renderControls` builds ~20 native `<select>` | Same OS popup, repeated 20 times in one editor; cannot use the app's Picker styling or focus handling. |
| 设置 → 模拟器 | `runtime/j2me/panel.js:selects` builds a native `<select>` per setting | The simulator's own panel keeps ~20 OS popups inside the app; its custom-value and URL-lock states must survive the change. |
| Header 主题 | custom `themeMenu` popover/backdrop (`ThemeMenu.jsx`) | Visually consistent but duplicates menu semantics, keyboard handling and backdrop code that antd-mobile already owns. |
| Floating keypad menu | custom portal menu (`KeypadPiece.jsx:KeypadMenu`) | Re-implements positioning, outside-click, keyboard navigation and focus return; hard to keep aligned with the sheet system. |

The screenshot that prompted this task showed the native category popup (blue selection) inside an otherwise custom
light theme.

## Design

### Java store category

Replace the `<select>` with `PickerSelect` (antd-mobile `Picker`): a themed button that shows the current category and
a `Picker` titled 选择分类. Options are 全部分类 plus the existing `CATEGORIES`. `chooseCategory` stays the single owner of
the remembered value and query. Keep the button width constrained by `.categorySelect`; reuse `.pickerSelect`.

### Runtime touch layout editor

`TouchLayoutFields` becomes a React editor over the existing runtime adapter:

- Read the normalized layout from `useTouchLayout()` and save through `window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__`.
- Use `PickerSelect` for 方向键, 横屏两侧 (classic keypad only), the 12 number slots and the 21 action slots.
- Keep the existing swap rule: choosing a number already in another slot swaps the two; choosing a new action writes
  only that slot.
- Reset calls `adapter.reset()` and dispatches `xiaochao:keypadreset`, exactly as the vanilla editor did.
- Pass the runtime sheet's `getContainer` so pickers stay above the sheet and inside the fullscreen overlay.
- Remove `renderControls` (and its DOM/select helpers) from `runtime/j2me/touch-layout.js`; export the action-slot
  list needed by the React editor. The module keeps its layout/normalize/apply/forGame API.

### Simulator settings panel

`runtime/j2me/panel.js` stays the owner of the simulator's settings (values, presets, URL locks, custom reset). While
its host is the app's runtime frame, `RuntimeSettingsSheet.jsx` exposes `window.__XIAOCHAO_PICK__`; `selects()` renders
a component button for each setting instead of appending the `<select>`, and the button opens the same antd-mobile
Picker. Choosing calls the existing change handler, so saving, application, re-rendering and the toast are unchanged.
The native `<select>` remains only as the fallback when the vanilla panel runs outside the React runtime.

### Header theme menu

Replace the custom popover with an antd-mobile `ActionSheet`:

- Actions show the existing palette swatch, label and a check on the current theme; choosing one calls `writeTheme`
  and closes.
- Keep `useNativeBack(open, close)` and focus return to the trigger. Remove `themeBackdrop` / `themeMenu` positioning
  code and its CSS; keep `.themeSwatch`.
- Constrain the sheet to a comfortable width and safe areas. The bottom-sheet form is already the phone presentation;
  it becomes the single presentation on desktop too. The visible body (`.adm-popup-body`), not the 0×0 `.adm-popup`
  wrapper, carries the 420px centred width and the top radius.
- The sheet is keyboard-operable: antd-mobile renders actions as anchors without `href`, so a shared hook
  (`components/use-action-sheet-keys.js`) names the sheet as a dialog, makes each action focusable, marks the current
  theme with `aria-checked`/`role="menuitemradio"` (commands are `role="menuitem"`), focuses the current theme on open,
  moves with ArrowUp/Down/Home/End, activates with Enter/Space, and closes on Tab. Focus returns to the trigger.

### Floating keypad menu

Replace `KeypadMenu`'s portal/menu implementation with an antd-mobile `ActionSheet`:

- `extra` holds the drag hint and the 大小/透明度 steppers (same steps and disabled bounds).
- Actions keep the five commands: 恢复默认位置和大小, 固定到布局中（取消浮空）, 隐藏键盘, 更多键盘设置…, 按键映射….
- Render into the player's overlay root (`getContainer`) so it stays above the keypad layer and in fullscreen.
- Keep `useNativeBack` and the existing focus-return effect; drop the custom positioning and outside-pointer code.
  The shared action-sheet keyboard hook restores arrow/Enter/Space/Tab operation, focuses the first command on open,
  and gives the commands `role="menuitem"` and the sheet an accessible name. Escape stays with `useNativeBack`; the
  game's key handler must exclude the new `.keypadActionSheet`/`.adm-action-sheet` containers so it does not swallow it.
- On a short/landscape viewport the keypad sheet body is capped to the visual viewport minus the top safe area and its
  `.adm-action-sheet` scrolls, so the hint, both steppers and all five commands remain reachable.

### Guards

- `apps/web/src/dropdowns.test.js` fails if any `.jsx`/`.js` under `apps/web/src` contains a native `<select>`.
- `apps/web/verify-dropdowns.mjs` (`pnpm verify:dropdowns`) runs in Chrome against a server:
  1. Store page has no `<select>`; the category button opens an antd picker; choosing a category updates the button
     and the fetched/rendered list while keeping the filter, then 全部分类 restores it.
  2. The theme button opens an antd action sheet with all four choices; real ArrowDown/Enter chooses one and writes
     `data-app-theme`; focus enters the sheet on open, the sheet closes and focus returns to the trigger. At 1365×768
     the visible sheet body is at most 420px and centred.
  3. With `VERIFY_J2ME_FILE` set, inside a running game: the touch layout editor has no `<select>` and saves a chosen
     D-pad; the floating keypad menu is an action sheet with both steppers and all five commands, focus lands on the
     first command, real keys invoke 隐藏键盘, Escape closes it, and at 844×390 the sheet body stays inside the viewport
     with its content scrollable; the simulator tab has no `<select>` and choosing a value applies it. A game opened
     with a malformed URL lock (e.g. `?theme=xyz`) still renders the simulator panel's component buttons.

## Verification

- `pnpm test:web` (new static guard included) and `pnpm --filter @xiaochao/web build`.
- `pnpm verify:dropdowns` against the built site on the worktree's Nest server.
- Validation pass: launch a J2ME game, open 设置 → 键盘 → 本游戏键位 and change a number/action; open the floating
  keypad menu and exercise size/opacity/actions; confirm back/Escape and focus return.
- Static inspection that no `select` element is produced by the React surfaces.

## Residual Risk

- Vendor WebView differences in antd-mobile popup stacking and `position: fixed` inside fullscreen/rotation.
- The action sheet is a bottom sheet on desktop for the theme menu, a deliberate visual change from the anchored
  popover.
- The vanilla runtime module's layout editor is removed; any external/legacy caller of `TouchLayout.renderControls`
  would break (none found in this repository).
- `panel.js` keeps a native `<select>` fallback for a host without the React bridge; the app's runtime frame always has
  the bridge, but a standalone/legacy runtime page would still show the OS popup.
