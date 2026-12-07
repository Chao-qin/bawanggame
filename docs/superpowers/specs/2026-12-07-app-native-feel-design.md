# App-Native Feel And Motion System

## Task Contract

- **Goal behavior:** the interface behaves like a packaged app rather than a web page: no browser-only chrome or
  copy, touch gets immediate press feedback instead of sticky hover, switching back to a tab or page restores its
  place, and every motion shares one token system that honors reduced motion.
- **Scope:** `apps/web` shell components and styles: install shortcut, desktop-site notice, hover/press states,
  lobby scroll memory, motion tokens and the JavaScript motion contract. No game engine, runtime input, routing
  contract or Android host change.
- **Preserve:** routes and history, tab keep-alive, pull to refresh, back-key layering, runtime launch/exit and
  cleanup, theme selection, safe-area/viewport contract, and browser behavior outside the packaged app.
- **Acceptance:** in the packaged host (`?host=rn`) the header has no install/desktop shortcut and no browser-only
  notice; storage errors speak of the device, not a browser; a press is visible before release on touch; switching
  away and back restores the lobby's scroll position even when the switch follows a flick immediately; tapping the
  active tab returns it to the top; every transition/animation uses a motion token; reduced motion stops every
  animation and turns programmatic smooth scrolling into an instant jump; `pnpm test:web` and the production build
  pass.

## Context

The web app already blocks the usual browser tells: text selection, long-press menus, double-tap/pinch zoom,
overscroll stretch, tap highlight, zoom controls, scrollbars on touch, and the document itself never scrolls. The
remaining web signals are narrower:

- The packaged app still renders the 「桌面」 install shortcut, whose message tells the player to open a browser.
- Storage and gamepad errors still mention the browser inside the app.
- `:hover` rules are unguarded, so the last tapped card or row keeps its hover border on touch.
- Plain list rows, tabs and header actions have no pressed state; removing the tap highlight made taps feel dead.
- The lobby remembers a tab's scroll position only from scroll events. A tap that follows a flick can navigate
  before the last scroll event runs, and the position is lost.
- Motion values are ad hoc (120/160/180/200ms, 1.4s/1.6s, `ease-out`/`ease-in-out`) and reduced motion is handled
  per component, so new UI can drift or miss the preference.

The normative rules, rule IDs and regression matrix for this whole problem category are in
[docs/app-interaction-contract.md](../../app-interaction-contract.md).

## Design

### Host-Aware Affordances And Copy

`isEmbeddedHost()` (the `host=rn` query) decides what the packaged app shows. `InstallShortcutButton` renders
nothing, and `DesktopSiteNotice` stays closed. Player-facing error copy about storage and vibration uses neutral
device language in both hosts; only copy whose subject really is the browser keeps the word 浏览器.

### Touch Feedback

Hover rules move under `@media (hover: hover) and (pointer: fine)`. Pressed states move under
`@media (hover: none)` for cards, mini cards, header actions, tabs, theme options, scheme rows, keypad cards and
scheme chips. The existing hover look (accent border or raised background) is reused; no new animation is added to
press feedback, so it responds on the same frame as the finger.

### Scroll Memory

`App.jsx` reads the lobby scroll container when a navigation starts (`switchTab`, `startGame`, the header's
keyboard button) and writes it to the tab's remembered position before leaving. The existing layout-effect
restore then has the current value even if the last scroll event had not run. The restore is written once in the
layout effect and again on the next frame, because a WebView can clamp the first write before the shown pane has
its full height. Tapping the active tab clears that tab's remembered position and scrolls to the top.

### Motion System

`motion.css` defines the only durations and easings. Components use `var(--ui-motion-*)` and `var(--ui-ease-*)`.
A single `prefers-reduced-motion: reduce` block sets animation and transition duration to `0.01ms`, stops loops,
and forces `scroll-behavior: auto`, with `!important` so it also covers imported library motion. `motion.js`
exports `prefersReducedMotion()` and `scrollBehavior()`; JavaScript callers use those instead of reading the media
query. `motion.test.js` guards both the helper and the token-only rule in component stylesheets.

## Verification

- `pnpm test:web` (new motion tests included) and `pnpm --filter @xiaochao/web build`.
- Headless Chrome at a phone viewport: `?host=rn` header affordances; hover/press media behavior; quick-scroll tab
  switch restores the position; active-tab tap returns to top; reduced-motion emulation reports instant scrolling
  and completed animations.
- Browser host still shows the install shortcut and normal hover behavior.
- No Android host code changes, so APK installation and real-device validation are out of this diff; packaged
  assets are still prepared and verified with `mobile:prepare-web` / `mobile:verify-web`.

## Residual Risk

- Vendor WebView differences in `:active`/`@media (hover)` evaluation and momentum-scroll event timing cannot be
  proven without a real device.
- `mobile-ui.css` remains the main stylesheet; motion ownership is a separate file, but component styles are not
  otherwise reorganized.
