# App Interaction Contract

This is the normative contract for the shell that runs in both a browser and the packaged Android WebView. It is the
answer to one category of defect: **the implementation is a web page, but the product is an app.** Every rule below
is identifiable by ID, owned by a module, and either covered by a check or explicitly marked as requiring a device.

## Hosts And Surfaces

- **Browser host**: the page is served by the Node server and opened in a browser or PWA. Browser affordances
  (install shortcut, desktop-site notice, browser menu copy) are legitimate.
- **Packaged host**: `?host=rn` / `isEmbeddedHost()`, running inside `apps/mobile`'s WebView. It must behave like an
  installed app and must not expose browser chrome.
- **Surfaces**: lobby (tab shell + catalog), subpage (keyboard/scheme/test/admin), runtime player (game + keypad +
  settings sheet). Each surface owns its scroll boundary; the document itself never scrolls.

## Rules

### State Retention

| ID | Rule | Owner | Check |
|---|---|---|---|
| STATE-1 | Each lobby tab remembers its own scroll position. The position is read when a navigation starts (tab switch, game start), not only from scroll events, then restored when the tab returns. | `App.jsx` | browser: reset to 0 → set 800 and switch in one task → switch back = 800 |
| STATE-2 | Tapping the tab already on screen returns it to the top. | `App.jsx` | browser: scroll 600 → tap active tab = 0 |
| STATE-3 | A data refresh (pull-to-refresh or the 刷新 button) preserves the list position. Only a list identity change (search, filter, page, sort) resets the list to its top. A shorter result may be clamped by the browser; it is never forced to 0. | `RefreshablePane.jsx`, `ListView.jsx` | browser: scroll 800 → refresh → position not reset |
| STATE-4 | A subpage that is covered keeps its state and scroll position. A `scrollKey` change (another tab/family/filter under the same subpage) starts the new content at its top. | `SubPage.jsx` | browser/manual |
| STATE-5 | The back key closes the newest layer before it leaves the page or the app. Escape follows the same order. | `native-back.js`, `apps/mobile/src/host/protocol.ts` | manual/device |
| STATE-6 | Leaving a game returns to the origin tab and its remembered position. | `App.jsx` | manual |

### Touch Feedback

| ID | Rule | Owner | Check |
|---|---|---|---|
| TOUCH-1 | `:hover` is only for a pointer that can hover: every hover rule is inside `@media (hover: hover) and (pointer: fine)`. No sticky hover after a tap. | CSS | static: `app-contract.test.js` |
| TOUCH-2 | Every tappable row, card, tab and key shows a pressed state while the finger is down, under `@media (hover: none)`. Removing the tap highlight must not leave taps with no feedback. | CSS | browser: forced `:active` changes a tab and card on touch; fine pointer uses hover on cards |
| TOUCH-3 | The root blocks text selection, long-press menus, double-tap/pinch zoom, overscroll stretch, tap highlight and automatic text sizing. Editable controls keep selection and paste. | `mobile-ui.css`, `selection-guard.js` | static/manual |
| TOUCH-4 | Touch targets are at least 44px high where the layout allows. Keyboard focus stays visible through `:focus-visible`; pressing never depends on hover. | CSS/components | manual/viewport matrix |

### Browser Entry Points

| ID | Rule | Owner | Check |
|---|---|---|---|
| ENTRY-1 | The packaged host renders no app-download guide, no desktop-site notice and no browser-menu instruction. | `AppDownloadGuide.jsx`, `DesktopSiteNotice.jsx` | browser: after the guide's 2.4s lobby timer, `?host=rn` still has no `.appGuide`; no notice even under an emulated desktop-mode phone that shows it in the browser host |
| ENTRY-2 | Player-facing copy names the device/app in the packaged host. 浏览器 appears only when the browser is the actual subject. Storage, download and permission errors follow this rule. | components/runtime copy | manual/code review |
| ENTRY-3 | External links leave the app for the system browser. The app's own routes stay inside the WebView; verified App Links for `bawanggame.asia` and `xiaochao://` shortcuts are app routes, not external pages. | `apps/mobile/App.tsx`, `MainActivity.kt` | manual/device |
| ENTRY-4 | The browser host keeps its PWA affordances: the app download guide appears and offers 下载 App; the header itself carries no shortcut group. | same as ENTRY-1 | browser: the guide button is present and `.headerActions` is absent |
| ENTRY-5 | A home-screen shortcut or App Link enters the app directly into its game. A game link that is already running is not re-navigated; leaving a different running game first closes any open sheet and goes through the exit confirmation/save flush, and replaces the old play entry so Back does not relaunch it. | `App.jsx`, `XiaochaoLaunch.kt`, `Library.jsx` | browser: launch event on a running game shows the exit confirmation; device: shortcut cold/hot start |

### Motion

| ID | Rule | Owner | Check |
|---|---|---|---|
| MOTION-1 | Every `transition` and `animation` duration/easing comes from `motion.css` tokens. No literal `*ms`, `*s`, `ease-out` or `ease-in-out` in component styles. Utilities that hide their own duration (`transition`) are not used for app chrome. | CSS | static: `motion.test.js` |
| MOTION-2 | `prefers-reduced-motion: reduce` is handled once, in `motion.css`: loops stop, entrances finish at once, smooth scrolling becomes instant, including imported component motion. No per-component reduced-motion rules. | `motion.css` | static: `app-contract.test.js`; browser: reduced-motion emulation gives instant scrolling and collapsed animation/transition durations, normal motion keeps them |
| MOTION-3 | JavaScript programmatic scrolling calls `scrollBehavior()` from `motion.js`; it does not read the media query itself. | `motion.js` | unit: `motion.test.js` |
| MOTION-4 | Press feedback is immediate and does not animate layout. Entrances are short (≤ `--ui-motion-slow`) and never move the scroll position. | CSS | review |

### Host Differences

| ID | Rule | Owner | Check |
|---|---|---|---|
| HOST-1 | `responsive.js` is the only owner of viewport, orientation, visual-viewport and host-inset listeners. Components consume its CSS variables, data attributes and event. | `responsive.js` | review |
| HOST-2 | Safe-area insets come from the host bridge; the app draws into the cutout, the system bars are immersive, and rotation/keyboard changes are honored. | `responsive.js`, `App.tsx`, `MainActivity.kt` | manual/device |
| HOST-3 | The packaged host keeps a fixed origin, registers no service worker and answers back/online/haptics/orientation through the bridge. The browser host keeps the normal HTTP/SW behavior. | `main.jsx`, `apps/mobile/src/host/` | manual/device |
| HOST-4 | Browser-only APIs degrade gracefully in the packaged host; app-only capabilities (including `shortcut.create`) are announced through `hostCapabilities` and checked before use. | `online.js`, `apps/mobile/src/host/protocol.ts` | review |

## Regression Matrix

| Layer | Command | Covers |
|---|---|---|
| Static contract | `pnpm test:web` (includes `app-contract.test.js`, `motion.test.js`) | TOUCH-1, MOTION-1, MOTION-2, MOTION-3 |
| Browser contract | `pnpm verify:app-contract` against a running server | STATE-1, STATE-2, STATE-3, ENTRY-1, ENTRY-4, TOUCH-2, MOTION-2 |
| Full web smoke | `pnpm --filter @xiaochao/web build` + `node apps/web/verify.mjs` | routes, layout matrix, runtime |
| Android | install the APK, launch, inspect assets, exercise back/rotation/keyboard | STATE-5, STATE-6, HOST-2, HOST-3, ENTRY-3 |
| Real device | same as Android on hardware | vendor WebView hover/active/momentum timing |

The browser contract script needs the Node server and its game lists, like `verify.mjs`:

```bash
pnpm --filter @xiaochao/web build
# serve the built site on 8080, then:
VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:app-contract
```

## Adding New UI

1. Identify the surface and host. Decide what the rule means for the packaged app before styling.
2. Reuse an existing token/component; do not add a literal motion value or an unguarded hover.
3. Add or update the static check when the rule is CSS/source-level; add a browser check when it is stateful.
4. If the rule cannot be automated (device/bridge), record the manual check and residual risk in the PR.
5. A change is not done while a contract rule is violated, even if the build passes.
