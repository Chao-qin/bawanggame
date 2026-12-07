# Review Report

## Context

- PR: #98 (draft)
- Base SHA: `c8eb5db` (`origin/main`)
- Head SHA: `e63e018`
- Reviewer model: `deepseek-v4.1-flash` (OpenCode free tier)
- Reasoning: `low`
- Context budget: `300k`
- Review round: `R1`
- Review pass: `feature-audit`

## Per-Criterion Audit

Legend: **met** = behavior implemented and independently observed; **met (coverage gap)** = behavior correct but the
claimed automated check does not discriminate it; **not verifiable** = needs a device/bridge.

| # | Acceptance criterion | Result | Evidence |
|---|---|---|---|
| 1 | Packaged header has no install/desktop shortcut and no browser-only notice | met (coverage gap) | `?host=rn` probe: `header=["键盘","主题"]`, `mentionsDesktopSite=false`, `mentionsBrowser=false`. `InstallShortcutButton.jsx:45` returns `null` via `isEmbeddedHost()`; `DesktopSiteNotice.jsx:12` returns `false`. Coverage gap: the notice half is trivially true under emulation (F4). |
| 2 | Storage/gamepad error copy speaks of the device, not the browser | met | Code inspection of `Stores.jsx`, `schemes.js`, `GamepadPanel.jsx`, `lobby-data.js`, `ScreenPlace.jsx`: all player-facing storage/gamepad copy is host-neutral (`本机存储`, `本站的存储权限`, `当前环境`). Remaining `浏览器` strings are browser-subject only (`AdminPage`, browser-only `DesktopSiteNotice`/`InstallShortcutButton`, comments). |
| 3 | Press visible before release on touch | met (partial check) | `verify:app-contract` TOUCH-2 forced-`:active` on `.tabs .tab` changes background on touch and not on fine pointer (discriminative: fails on the pre-feature build). CSS `:active` under `hover:none` also exists for cards, header actions, theme options, scheme rows/chips, keypad cards, key caps. The check exercises only the tab (F5). |
| 4 | Switch-away-and-back restores lobby scroll even when the switch follows a flick immediately | met (coverage gap) | Independent immediate-flick probe (set `scrollTop=800` + click tab in one synchronous task, no settle): current build restores `800`; pre-feature build restores `0`. Implementation correct. **But the shipped STATE-1 check passes on the pre-feature build** — it is non-discriminative (F1). |
| 5 | Tapping the active tab returns it to the top | met | `switchTab` active-tab branch (`App.jsx:690-693`). Probe/script: `reselected=0` on current build; pre-feature build returns `600` (fails) → check is discriminative. |
| 6 | Every transition/animation uses a motion token | met | `pnpm test:web` 365 pass incl. `motion.test.js` token-only scan; independent grep found no literal `*ms`/`*s`/`ease*` in non-`motion.css` stylesheets; un-tokenized `transition` utilities removed from `uno.config.js`. |
| 7 | Reduced motion stops every animation and makes programmatic smooth scrolling instant | met (partial check) | Probe under `prefers-reduced-motion: reduce`: computed `animation-duration`/`transition-duration` = `0.01ms` (1e-05s) on body and `.card`; `.subPageBody` computed `scroll-behavior:auto`. `motion.css:20-31`. Animation-stop is not asserted by any shipped check (F2). |
| 8 | `pnpm test:web` and production build pass | met | `pnpm test:web` → 365 pass / 0 fail. `pnpm --filter @xiaochao/web build` → `✓ built in 8.45s` (chunk-size warning only). |

Preserved behavior: routes/history unchanged (active-tab branch returns without navigating; `replace` semantics for real
switches kept), tab keep-alive (`openedTabs` untouched), pull-to-refresh (STATE-3 PASS), back-key layering
(`native-back.js` / `apps/mobile` untouched), runtime launch/exit/cleanup (`cleanupRuntimeArtifacts` untouched; only
copy change in `ScreenPlace.jsx`), theme selection (only hover guard), safe-area/viewport contract (`responsive.js`
untouched), browser behavior (ENTRY-4 PASS, fine-pointer hover PASS). No preserved-behavior regression found.

## Findings

### [P2] STATE-1 browser check passes with the feature removed — apps/web/verify-app-contract.mjs:137

Trigger -> call path -> wrong result -> affected scenario.

- Trigger: `verify:app-contract` runs the STATE-1 block (lines 137-146): set `.main.scrollTop = 800`, `sleep(300)`,
  then in one evaluation set `scrollTop = 800` again and click another tab, wait, click the first tab.
- Call path: the first `scrollTop = 800` fires a `scroll` event during the 300 ms settle; `App.jsx` `keepScroll`
  (`onScroll`) writes `scrolls.current[tab0] = 800`. The second assignment writes the *same* value, so assigning it
  again emits no new `scroll` event, and the click runs with `scrolls.current[tab0]` already `800`. The restore
  therefore succeeds whether or not `rememberLobbyScroll()` reads the container at navigation start.
- Wrong result: the check claims "a switch right after a flick still restores the tab's place" but never constructs
  an unrecorded, in-flight position. A regression that removes `rememberLobbyScroll()` from `switchTab`/`startGame`/
  header button (and the active-tab `scrolls.current[id] = 0`) would still report `PASS`.
- Evidence: running the unchanged script against the **pre-feature** build at `http://127.0.0.1:8080/` yields
  `PASS STATE-1 quick tab switch restores scrollTop {"restored":800}` (same line passes), while an independent
  immediate-flick probe on that build restores `0` and on the current build restores `800`. So the acceptance
  criterion's claimed automated coverage is illusory.
- Impact: the headline behavior (criterion 4) has no regression guard; `docs/app-interaction-contract.md` STATE-1
  overstates its check.
- Fix: make the check unrecorded first. E.g. set `scrollTop = 0`, wait for the scroll event, then in one
  `Runtime.evaluate` do `main.scrollTop = 800; tabs[1].click()` with no settle before the click; after returning to
  tab 0 assert `800`. This fails on the pre-feature build and passes on this one (probe already demonstrates it).

### [P3] MOTION-2 animation-stop is unasserted and the browser check is non-discriminative — docs/.../app-interaction-contract.md MOTION-2; apps/web/verify-app-contract.mjs:199

- Trigger: reduced-motion browser check asserts only `.subPageBody` `scroll-behavior`.
- Call path: `verify-app-contract.mjs:199-205` under emulation checks `scroll === 'auto'`; nothing asserts
  `animation-duration`/`transition-duration` is collapsed.
- Wrong result: the check also passes on the pre-feature build (which had per-component reduced-motion rules instead
  of the single `motion.css` switch), so it does not prove centralization; and "stops every animation" is never
  asserted. `app-contract.test.js:54-64` only rejects per-component `prefers-reduced-motion` and explicitly skips
  `motion.css`, so deleting the animation/transition lines in `motion.css:25-27` would not fail any test (the
  scroll part would still be caught).
- Impact: criterion 7's "stops every animation" rests on manual inspection; a future edit could drop it silently.
- Fix: under reduced-motion emulation assert `getComputedStyle(el).animationDuration` / `transitionDuration` are
  `0.01ms` (or `parseFloat(...) < 0.001`) for an animated element; optionally assert normally `> 0`.

### [P3] MOTION-3 not fully enforced: SchemePage scrolls without `scrollBehavior()` — apps/web/src/keyboard/SchemePage.jsx:101

- Trigger: starting a key capture calls `preview.current.scrollIntoView({ block: 'center' })`.
- Call path: `SchemePage.start()` -> `scrollIntoView` with default `behavior: 'auto'`, inside the `.subPageBody`
  container that has `scroll-behavior: smooth` (`sub-page.css:50`).
- Wrong result: this is a JavaScript programmatic scroll that does not go through `scrollBehavior()` from `motion.js`
  as MOTION-3 requires; it inherits smooth from CSS. Reduced motion still wins via `motion.css:29`
  (`scroll-behavior:auto !important`), so criterion 7 is not broken today, but the contract rule is violated and no
  check catches it.
- Impact: low; a future container without the global override, or an explicit `behavior:'smooth'`, would ignore the
  preference.
- Fix: `scrollIntoView({ block: 'center', behavior: scrollBehavior() })`.

### [P3] ENTRY-1 "no browser-only notice" assertion is trivially true — apps/web/verify-app-contract.mjs:179-185

- Trigger: packaged-host check reports `desktop: document.body.innerText.includes('桌面版网站')`.
- Call path: `desktopSiteOnPhone()` requires `min(screen.width, screen.height) >= 600` to be `false` and
  `innerWidth > screenWidth * 1.3`; the emulated device is 390x844, so it is always false and the notice would not
  render even without the new `isEmbeddedHost()` guard in `DesktopSiteNotice.jsx:12`.
- Wrong result: deleting the guard would still pass. The install-shortcut half is discriminative (pre-feature build
  fails), the notice half is not.
- Impact: low; the guard is correct but unguarded by test.
- Fix: in the packaged-host case, emulate the desktop-site condition (wide `innerWidth` vs narrow `screen`, coarse
  pointer) and assert the notice is still absent; keep the browser-host case asserting it appears.

### [P3] TOUCH-2 browser check exercises only the tab — apps/web/verify-app-contract.mjs:168-177

- Trigger: touch press-feedback check forces `:active` on `.tabs .tab:not(.tabActive)` only.
- Call path: `readStyle` on that one selector; card/header-action/theme/scheme/keypad press states are untested.
- Wrong result: a regression removing e.g. `.card:active` (`mobile-ui.css:401`) or
  `.headerActions .headerAction:active` (`mobile-ui.css:964`) would not be caught, though criterion 3 says "a press is
  visible before release on touch".
- Impact: low; mechanism is proven by the tab, but per-surface coverage is partial.
- Fix: assert `:active` style change for at least one card and one header action on touch (mirroring the existing
  fine-pointer card check).

## Verification

- Commands actually run:
  - `pnpm test:web` -> `tests 365 / pass 365 / fail 0`.
  - `pnpm --filter @xiaochao/web build` -> `✓ built in 8.45s` (only chunk-size warning).
  - `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9451 node apps/web/verify-app-contract.mjs`
    -> `RESULT PASS (11/11)`.
  - Same script against the pre-feature stale build `http://127.0.0.1:8080/` (CDP 9481) -> `RESULT FAIL (8/11)`;
    `STATE-1` **PASSES** there (`restored:800`) while STATE-2, TOUCH-2, ENTRY-1 fail — proving STATE-1 is
    non-discriminative.
  - Independent CDP probe (`/tmp/audit_probe.mjs`, read-only, unique CDP ports) — immediate-flick in one synchronous
    task: current build `{"immediateAtClick":800,"restored":800}`; pre-feature build
    `{"immediateAtClick":800,"restored":0}`.
  - Reduced-motion computed styles, current build: `{"bodyAnim":"1e-05s","bodyTransition":"1e-05s","bodyScroll":"auto","cardAnim":"1e-05s","cardTransition":"1e-05s"}`.
  - Packaged host (`?host=rn`) current build: `{"header":["键盘","主题"],"mentionsBrowser":false,"mentionsDesktopSite":false}`.
  - Grep: no literal duration/easing in non-`motion.css` stylesheets; unguarded `transition` utilities removed.
- Device/runtime: headless Chrome (390x844, touch + fine-pointer emulation) served by the worktree Nest build at
  `http://192.168.0.103:8080/`. No Android device/emulator used.

## Residual Risk

- Unverified platforms: Android APK install/launch, emulator, real device, iOS, vendor WebView differences
  (`:active`/`@media (hover)` evaluation and momentum-scroll event timing cannot be proven headless).
- Unverified behavior: back-key layering on device (static only), runtime launch/exit on device, safe-area cutout
  insets from the host bridge.
- External dependency: the stale `127.0.0.1:8080` container was used only as pre-feature control; all positive
  evidence used the stated worktree server.
- Manual confirmation still needed: real-device press feedback and reduced-motion behavior in the packaged WebView.

## Decision

- `fix_required`

Rationale: all eight acceptance criteria are implemented and independently observed (criterion 4 verified with a
stronger probe than the shipped check). The blocking item is the P2 verification defect: `verify:app-contract`'s
STATE-1 check passes on the pre-feature build, so criterion 4's claimed regression coverage is not real and the
contract's regression matrix is inaccurate. Fix the check (cheap), then re-review. P3 items are recorded
recommendations, not merge blockers.
