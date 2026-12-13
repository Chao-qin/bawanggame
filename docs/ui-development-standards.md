# UI Development Standards

The normative app-vs-browser interaction rules and their regression matrix live in
[app-interaction-contract.md](./app-interaction-contract.md). This document covers ownership, components, responsive
layout and the development workflow around them.

## Ownership

- `apps/web/src/App.jsx` owns route-level composition and workflow state. Keep reusable presentation and layout primitives out of this file when extraction creates a stable, shared API.
- `apps/web/src/components/` owns reusable application-shell, catalog-entry, navigation, and status components.
- `apps/web/src/runtime/` owns React runtime adapters, runtime controls, and runtime lifecycle integration. Do not put game-engine code here.
- `apps/web/src/responsive.js` is the single owner of viewport, orientation, visual-viewport, and host safe-area listeners. Other modules consume its root CSS variables, data attributes, and `xiaochao:viewportchange` event.
- `apps/web/src/mobile-ui.css` currently owns most application UI styling. Keep changes there unless a focused stylesheet extraction gives one domain clear ownership and removes conflicting rules. Do not create files only to match an idealized folder tree.
- `apps/web/src/motion.css` owns motion tokens and the single reduced-motion switch. `apps/web/src/motion.js` owns the JavaScript motion contract (`prefersReducedMotion`, `scrollBehavior`).
- `apps/web/uno.config.js` owns utility shortcuts, not a second copy of application theme or responsive layout rules.
- `apps/mobile/web/` contains the legacy simulator engine and runtime assets. New application UI belongs in `apps/web`; legacy CSS may change to adapt the runtime shell, but its DOM/API contract and input behavior must remain stable.
- `apps/web/verify.mjs` owns browser workflow and geometry smoke checks. Keep tests reproducible and explicitly report optional fixtures.

## Components And Visual Tokens

- Search for an existing component or token before adding another.
- Extract components when they remove meaningful duplication or define a stable layout boundary. Prefer explicit variants and data props over selectors coupled to deep DOM structure.
- Repeated game entries share stable artwork/icon geometry, title, secondary metadata, and action placement. Variants may change the metadata and available actions, not the basic hierarchy.
- Define colors, typography, spacing, radii, control dimensions, focus, and content width as semantic CSS variables. Components consume tokens; avoid independent hard-coded values for application chrome.
- Keep type sizes stable across viewport changes. Use responsive constraints for layout and hit-area dimensions, not viewport-scaled font sizes.
- Use icons from the existing icon library. Icon-only controls require an accessible name, a visible focus state, and a stable hit area.
- Keep loading, empty, offline, error, disabled, selected, and installed states visually distinct and consistent.
- Allow long text to wrap when it carries useful information. If it must truncate, preserve the full value for assistive technology and an appropriate title/accessible description. Primary actions must not be pushed off-screen by metadata.

## Motion, Touch And App Affordances

The app runs in a browser and in the packaged WebView. Both show one interface, but only the browser has browser
affordances; the packaged app must not look or speak like a web page.

### Motion Tokens

Every `transition` and `animation` uses the tokens in `motion.css`; do not write literal durations or easings.

- `--ui-motion-fast` (120ms): press feedback and small state changes.
- `--ui-motion-base` (160ms): the default component transition and small entrances.
- `--ui-motion-slow` (200ms): larger entrances and multi-property transitions.
- `--ui-motion-loop` (1400ms), `--ui-motion-boot` (1600ms): repeating placeholders and boot marks.
- `--ui-ease-standard` (`cubic-bezier(0.2, 0, 0, 1)`), `--ui-ease-in-out`: the only two easings.

`motion.test.js` rejects a literal duration or easing in any other stylesheet. Add a token when an existing one
does not fit; do not add a one-off value.

Reduced motion is handled once, in `motion.css`: loops stop, entrances finish at once and smooth scrolling becomes
instant, including motion inside imported components. Do not add per-component `prefers-reduced-motion` rules.
JavaScript that scrolls calls `scrollBehavior()` from `motion.js` (or `prefersReducedMotion()` when it needs the
choice directly), not `matchMedia` itself.

### Touch, Hover And Scroll

- Hover is feedback for a pointer that can hover. Put `:hover` rules under
  `@media (hover: hover) and (pointer: fine)`; otherwise the last tapped row keeps its hover look on a touch
  screen.
- Touch gets press feedback while the finger is down: put `:active` rules under `@media (hover: none)`. A card,
  row, tab or header action that reacts to a click must react to a press.
- The document never scrolls; pages scroll in their own container. Remember a tab's scroll position when a
  navigation starts, not only in the scroll event handler: a flick can still have an event in flight when the tap
  leaves the page.
- Tapping the tab already on screen returns it to the top, as a native tab bar does.
- Gestures already blocked at the root (`mobile-ui.css`, `selection-guard.js`): text selection, long-press menus,
  double-tap and pinch zoom, overscroll stretch, text auto-sizing and tap highlight. Do not reintroduce them in a
  component.
- A bottom or top popup body is a scroller only when its wrapper allows the pan. antd-mobile writes
  `touch-action: none` inline on every `.adm-popup` wrapper; `mobile-ui.css` overrides it to `pan-y` (both axes when
  `orientation.js` turns the page). A new popup must not set `touch-action: none` on the wrapper or on an ancestor of
  a scroller.
- When the page is turned by 90° (`html[data-forced-rotation='cw']`), the sheet's vertical axis is the screen's
  horizontal one. `rotated-scroll.js` takes that drag for popup scrollers; do not add a component-local touch
  scroller or assume `scrollTop` follows a vertical screen drag. `verify:runtime-sheets` covers both orientations.
- Do not read turned-layout touch coordinates from `orientation.js`'s own properties on `Touch`. Android Chrome hands
  a fresh `Touch` wrapper to each listener, so the document-level listener that scrolls gets the physical
  `clientX/clientY` even though the window-level remap ran. `orientation.js` also stashes the mapped points on the
  event (`__xiaochaoLayoutTouches`), which is stable for the whole dispatch; `rotated-scroll.js` reads that first,
  falls back to `screenX` (some WebViews report it as a constant 0), and only then to the remapped `clientY`.
- Downloading goes through `apps/web/src/downloads.js`, never a bare `fetch` directly in a component: it keeps the
  bytes in IndexedDB, resumes with a Range request after a refresh, and exposes pause/cancel. Show it with
  `DownloadTray` (mounted at the app root and in the runtime iframe) instead of a local spinner. Do not claim progress
  the browser cannot observe (the native host's store download, the APK download).
- Boot/download overlays belong to the virtual screen: position their container (`#display`) and size children with
  percentages of it, never `vw`/`vh` — a page turned by the orientation shim has a different physical viewport, and a
  narrow canvas is smaller than both.
- A turned popup's drag has a pointer-event fallback (`rotated-scroll.js`): after 80 ms without a usable touchstart, or when the touch produced no scroller, a `PointerEvent` with the same finger drives the scroller. Keep the touch path primary so taps, pickers and horizontal lists keep their own gestures, and derive an unmapped raw touch axis from `innerWidth - clientX`.
- Some browsers retarget touches in fullscreen to the fullscreen element (`#root`) instead of the sheet. `orientation.js` maps those events too and `rotated-scroll.js` falls back to the mapped point and then to the last open popup's scroller; a fullscreen-specific touch fix must keep that path.
- A runtime boot layer paints the whole player surface (`mobile-ui.css` `body.runtimeStarting .player::after`) and the
  toolbar is hidden while it does; a failed runtime keeps its toolbar, because for J2ME/MRP that toolbar's back is
  the only on-screen way out. In landscape the stage is the whole player — no reserved left toolbar
  strip — so the game is centred; the collapsed toolbar keeps its old side dock and may float over the game/keys,
  the expanded toolbar floats above the stage.

### Packaged App

- `isEmbeddedHost()` identifies the packaged WebView. It must not show browser or PWA affordances: no install
  shortcut, no desktop-site notice, no browser menu instructions.
- Player-facing copy says 本机 / 应用 in the packaged app and may say 浏览器 only where the browser is the subject.
  Error paths about storage, downloads and permissions are part of this rule.
- External links leave the app for the system browser; the app's own routes stay inside it.

### Dropdowns And Choice Menus

- A choice among many options uses the component library, not a native `<select>`: `components/PickerSelect.jsx`
  (antd-mobile `Picker`) for a value in a form or filter, an antd-mobile `ActionSheet` for a menu of commands or
  themes. Native selects bring the operating system's popup, ignore the app theme and cannot be styled.
- `dropdowns.test.js` rejects a native select in `apps/web/src`; `verify:dropdowns` checks the store category, the
  theme sheet and, with `VERIFY_J2ME_FILE`, the runtime touch layout, floating keypad menu and simulator settings.
- antd-mobile renders ActionSheet actions as anchors without `href`, so they are not keyboard-focusable on their own.
  A sheet of choices passes `components/use-action-sheet-keys.js`: name the sheet as a dialog, make every action
  focusable, expose the current choice (`role="menuitemradio"` + `aria-checked`) or commands (`role="menuitem"`),
  focus the current/first action on open, support ArrowUp/Down/Home/End, Enter and Space, and restore focus on close.
- Keep the selected value visible on the trigger and keep the existing save/filter handler as the only owner of the
  choice; a dropdown change must not add a second source of truth.
- A bottom sheet that can be taller than the viewport (for example the floating keypad menu in landscape) caps its
  visible `.adm-popup-body` to the visual viewport and top safe area and scrolls the `.adm-action-sheet` content; do
  not let content start above the viewport or become unreachable. Width/radius rules target `.adm-popup-body`, never
  the 0×0 `.adm-popup` wrapper.

## Responsive Layout

- Design against available width, visual height, orientation, and safe-area insets, not named device models.
- The app shell, catalog content, and runtime shell each own a clear scroll/layout boundary.
- Fixed navigation must reserve corresponding content space with the same token or measured geometry. Do not compensate with an unrelated magic padding value.
- Search/filter controls wrap or stack before labels or touch targets become crowded.
- Runtime toolbar, game surface, input regions, and overlays are independent regions. Controls and overlays must not alter the intrinsic game-surface ratio.
- Landscape runtime layout reserves left and right control regions around the centered game surface. Short-height layouts scale gaps and controls while maintaining usable targets; no region may overlap or escape the visual viewport.
- Recheck rotation, fullscreen entry/exit, keyboard/visual viewport changes, and host inset updates. Do not add component-local viewport listeners when the responsive contract already publishes the change.

## Change Workflow

1. Record target behavior, scope, preserved behavior, and measurable acceptance criteria before implementation.
2. Identify the owning component/layout domain and existing tokens before writing CSS.
3. Add or update a focused failing behavior or geometry check where practical.
4. Keep changes within the owning module. Do not mix unrelated cleanup into the UI task.
5. Run the production build and browser checks at `320x568`, `365x708`, `390x844`, `430x932`, `844x390`, `667x375`, `1024x768`, and `1365x768`.
6. Check overflow, pairwise overlap, text clipping, visible focus, touch target bounds, safe areas, and loading/error/empty states.
7. For WebView changes, prepare and verify packaged web assets. For Android changes, inspect the APK and report emulator and physical-device validation separately.
8. Preserve generated staging directories, APKs, and temporary browser profiles outside the PR unless the task explicitly requires them.
9. Complete the repository's required diff review, feature audit, and applicable platform validation before delivery. Report commands, results, unavailable fixtures, untested devices, and residual risks.

## Review Checklist

- [ ] Correct component and stylesheet ownership; no competing token/layout definitions.
- [ ] No horizontal overflow, unintended overlap, or fixed navigation covering content.
- [ ] Cards preserve readable hierarchy and stable primary action placement.
- [ ] Controls remain reachable, labeled, focusable, and usable with touch and keyboard.
- [ ] Motion uses tokens, hover is scoped to fine pointers, and touch has press feedback.
- [ ] The packaged app shows no browser or PWA affordances and no browser-only copy.
- [ ] Tab and page scroll positions survive switching away and back.
- [ ] Runtime game surface preserves its ratio through orientation and fullscreen changes.
- [ ] Every popup scroller takes a finger in both device orientations, and a boot/failure layer covers the whole player.
- [ ] Browser and embedded WebView consume the same responsive contract and current assets.
- [ ] Routes, storage, game launch, input mapping, exit, and cleanup behavior remain intact.
- [ ] Verification claims match the actual browser, WebView, emulator, and device evidence.
