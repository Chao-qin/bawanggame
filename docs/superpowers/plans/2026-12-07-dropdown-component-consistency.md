# Dropdown Component Consistency Plan

1. **Static guard** — add `apps/web/src/dropdowns.test.js` rejecting native `<select>` in `apps/web/src`.
2. **Java store** — replace the category `<select>` with `PickerSelect`; adjust `.categorySelect` CSS.
3. **Touch layout** — export `ACTION_SLOTS` from `runtime/j2me/touch-layout.js`, remove `renderControls`/DOM helpers,
   rewrite `TouchLayoutFields` with `PickerSelect` and the adapter; pass `getContainer` from `RuntimeSettingsSheet`.
4. **Simulator panel** — expose `window.__XIAOCHAO_PICK__` from `EmulatorSettings`, render antd-mobile `Picker`
   buttons in `panel.js:selects()`, keep the native select only as the non-app fallback.
5. **Theme menu** — rewrite `ThemeMenu.jsx` as an antd-mobile `ActionSheet`; remove obsolete popover CSS; make the
   actions keyboard-operable through `components/use-action-sheet-keys.js` (dialog name, focus, arrows, Enter/Space,
   Tab, `aria-checked`); target the visible `.adm-popup-body` for width/radius.
6. **Keypad menu** — rewrite `KeypadMenu` as an antd-mobile `ActionSheet` in the overlay root; remove portal/menu code;
   apply the shared keyboard hook; exclude `.keypadActionSheet`/`.adm-action-sheet` from the game's key handler; cap
   and scroll the sheet body on short landscape viewports.
7. **Browser smoke** — add `apps/web/verify-dropdowns.mjs` + `verify:dropdowns`: store category (with a list-change
   assertion) and keyboard-operated theme sheet (plus a 1365×768 width/centring check) by default; with
   `VERIFY_J2ME_FILE`, the touch layout editor, keyboard-operated floating keypad menu (Escape, landscape scrolling),
   simulator settings tab and a malformed URL-lock render check.
9. **Delivery** — one branch and PR; review passes per `AGENTS.md`; merge and rebuild the Docker deployment.
