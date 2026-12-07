# Dropdown Component Consistency Plan

1. **Static guard** — add `apps/web/src/dropdowns.test.js` rejecting native `<select>` in `apps/web/src`.
2. **Java store** — replace the category `<select>` with `PickerSelect`; adjust `.categorySelect` CSS.
3. **Touch layout** — export `ACTION_SLOTS` from `runtime/j2me/touch-layout.js`, remove `renderControls`/DOM helpers,
   rewrite `TouchLayoutFields` with `PickerSelect` and the adapter; pass `getContainer` from `RuntimeSettingsSheet`.
4. **Simulator panel** — expose `window.__XIAOCHAO_PICK__` from `EmulatorSettings`, render antd-mobile `Picker`
   buttons in `panel.js:selects()`, keep the native select only as the non-app fallback.
5. **Theme menu** — rewrite `ThemeMenu.jsx` as an antd-mobile `ActionSheet`; remove obsolete popover CSS.
6. **Keypad menu** — rewrite `KeypadMenu` as an antd-mobile `ActionSheet` in the overlay root; remove portal/menu code.
7. **Browser smoke** — add `apps/web/verify-dropdowns.mjs` + `verify:dropdowns`: store category and theme sheet by
   default; with `VERIFY_J2ME_FILE`, the touch layout editor, floating keypad menu and simulator settings tab.
8. **Verification** — `pnpm test:web`, web build, `pnpm verify:dropdowns` with a J2ME fixture; existing
   `verify:app-contract`; packaged asset check.
9. **Delivery** — one branch and PR; review passes per `AGENTS.md`; merge and rebuild the Docker deployment.
