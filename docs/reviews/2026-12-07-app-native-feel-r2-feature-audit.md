# Review Report

## Context

- PR: #98 (`fix/app-native-feel`, draft)
- Base SHA: `c8eb5db35b6d407c75b956a8edd98dfee1fda6dd` (`origin/main`)
- Head SHA: `8df7ed0e7e82dbf2ae854ce357ccab57373c582d`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R2`
- Review pass: feature-audit

Scope: user-flow audit of all acceptance criteria plus preserved behavior, independent of the implementer's context. The
R2 diff review is not repeated. R1 finding resolutions were re-tested against the current build and the pre-feature
negative control.

## Per-Criterion Audit

Legend: **met** = behavior implemented and independently observed; **not verifiable** = needs a device/bridge.

| # | Acceptance criterion | Result | Evidence |
|---|---|---|---|
| 1 | Packaged host (`?host=rn`): no install/desktop shortcut, no browser-only notice | met | Contract ENTRY-1: packaged header `["键盘","主题"]`; packaged desktop-mode phone `{"notice":false}`; browser host on the same emulated desktop-mode phone `{"notice":true}`. `InstallShortcutButton.jsx:46` (`standalone \|\| isEmbeddedHost()` → `null`), `DesktopSiteNotice.jsx:12` (`isEmbeddedHost()` → closed). |
| 2 | Storage/gamepad error copy speaks of the device, not the browser | met | Grep of player-facing strings: remaining `浏览器` are browser-subject only (`AdminPage` “do this in a browser”, browser-only `DesktopSiteNotice`/`InstallShortcutButton`, code comments in `cloud.js`). Storage/gamepad copy is now `本机存储…`, `本站的存储权限…`, `当前环境…` (`Stores.jsx`, `schemes.js`, `GamepadPanel.jsx`, `lobby-data.js`, `ScreenPlace.jsx`). |
| 3 | Press visible before release on touch | met | Contract TOUCH-2 on current build: tab `transparent → rgb(237,229,212)`, card border `rgb(213,201,177) → rgb(11,111,100)` + background change, header action `transparent → rgb(213,235,227)`. Same checks FAIL on the pre-feature build (`0/3`). Fine-pointer inertness PASS. Static TOUCH-1 guard requires `(hover: hover) and (pointer: fine)` for every `:hover` (`app-contract.test.js`). |
| 4 | Switch-away-and-back restores lobby scroll even after an immediate flick | met | Contract STATE-1 on current build `{"restored":800}`; pre-feature build now `FAIL … {"restored":0}`. Independent probe: set `scrollTop=800` + click another tab in one synchronous task → `{"atClick":800,"restored":800}`. `App.jsx` `rememberLobbyScroll()` reads the container at navigation start in `switchTab`, `startGame` and the header keyboard action. |
| 5 | Tapping the active tab returns it to top | met | Contract STATE-2 `{"reselected":0}`; pre-feature `{"reselected":600}`. Independent probe normal motion: `600` immediately after click (smooth) then `0` settled. `App.jsx:688-693`. |
| 6 | Every transition/animation uses a motion token | met | `motion.test.js` token-only scan passes (`pnpm test:web` 365/365). Independent grep of all component CSS found only `var(--ui-motion-*)` / `var(--ui-ease-*)` durations and easings outside `motion.css`; `animation: none` (`mobile-ui.css:765`) carries no value. Uno utilities no longer inject `transition`/`hover:`. |
| 7 | Reduced motion stops every animation and programmatic smooth scrolling becomes an instant jump | met | Contract reduced block: `animationDuration/transitionDuration = 1e-05s` (pre-feature `1s` → FAIL). Independent reduced probe: active-tab tap `{"immediatelyAfterClick":0,"animationDuration":"1e-05s","transitionDuration":"1e-05s"}` (normal was `600` immediately). All programmatic scroll sites use `scrollBehavior()` (`App.jsx:692`, `ListView.jsx:96`, `SchemePage.jsx:102`); the only other writes are direct `scrollTop` restores (`App.jsx:627`, `SubPage.jsx:21`), which are instant by nature. |
| 8 | `pnpm test:web` and the production build pass | met | `pnpm test:web` → 365 pass / 0 fail. `pnpm --filter @xiaochao/web build` → `✓ built in 8.39s` (chunk-size warning only). |

### Preserved behavior

- Routes/history: the active-tab branch returns before `navigate`; real switches keep `replace`; `STATE-2`/`STATE-3`
  pass; `verify.mjs` (keyboard-only full run) `RESULT PASS`, including tab normalization and fixed shell.
- Tab keep-alive: `openedTabs`/`RefreshablePane` untouched.
- Pull-to-refresh: `STATE-3` PASS (`top:800`, max 1465) on current and pre-feature builds.
- Back-key layering, runtime launch/exit/cleanup: no changes to `native-back.js`, `apps/mobile`, `leaveGame`,
  `cleanupRuntimeArtifacts`; `startGame`/header keyboard only add `rememberLobbyScroll()` before navigating.
- Theme selection: only hover/active CSS guards and the shared motion token; no behavior change.
- Safe-area/viewport: `responsive.js`, `apps/mobile`, `MainActivity.kt` not in the diff; `verify.mjs` fixed-shell
  checks PASS.
- Browser behavior: ENTRY-4 PASS; desktop-site notice still appears in the browser host under the desktop-mode
  emulation; fine-pointer hover PASS.
- Route/layout matrix: `verify.mjs` UI checks for J2ME, Maopao and Flash libraries across all 8 viewports reported
  no horizontal overflow and no bad entries.

## R1 Finding Resolution Check

| R1 finding | Status | Evidence |
|---|---|---|
| P2 STATE-1 browser check passed with the feature removed | **Resolved** | New check resets to 0, settles, then sets 800 and clicks in one synchronous task. Current PASS (`restored:800`); pre-feature control now FAIL (`restored:0`). Independent `atClick=800 / restored=800` probe agrees. |
| P3 MOTION-2 animation stop unasserted | **Resolved** | Reduced check asserts `parseFloat(duration) < 0.001`: current `1e-05s` PASS, pre-feature `1s` FAIL. (Normal half weak — see P3-1.) |
| P3 MOTION-3 SchemePage bypassed `scrollBehavior()` | **Resolved** | `SchemePage.jsx:102` now `scrollIntoView({ block: 'center', behavior: scrollBehavior() })`; all programmatic smooth scrolls route through the helper. (No call-site guard — see P3-2.) |
| P3 ENTRY-1 notice half trivially true | **Resolved** | Desktop-mode phone emulation (980 wide / 390 screen, coarse pointer): browser host `notice:true`, packaged host `notice:false`; pre-feature packaged host `notice:true` (FAIL). Discriminative. |
| P3 TOUCH-2 only the tab was covered | **Resolved** | Card and header-action press checks added; current PASS, pre-feature FAIL both. |
| P3 (R2 diff) hover-scope static check too loose | **Resolved** | `hoverRanges()` requires `(hover: hover) and (pointer: fine)`; all current `:hover` rules are inside that query. |
| P3 (R2 diff) motion-literal check missed timing functions | **Resolved** | `motion.test.js` now rejects `linear`, `steps(`, `cubic-bezier(`; `pnpm test:web` 365/365; grep confirms no literals remain. |
| P3 (R2 diff) MOTION-2 normal-motion assertion satisfied by the reduced value | **Open (P3-1)** | Re-confirmed: `parseFloat('1e-05s') > 0` is `true`, so removing the media wrapper would keep both MOTION-2 checks green. |

No P0/P1/P2 finding remains.

## Findings

### [P3] MOTION-2 "normal motion keeps durations" assertion is non-discriminative — apps/web/verify-app-contract.mjs:258

Trigger → call path → wrong result → affected scenario.

- Trigger: the `@media (prefers-reduced-motion: reduce)` wrapper in `apps/web/src/motion.css` is removed (the
  duration-collapsing declarations apply unconditionally).
- Call path: the reduced block still passes (durations collapse). The normal block injects the same `1s` probe and
  asserts `parseFloat(animationDuration) > 0 || parseFloat(transitionDuration) > 0`. Chrome serializes the collapsed
  reduced duration as `1e-05s`, and `parseFloat('1e-05s') = 0.00001 > 0`, so the normal check also passes.
- Wrong result: both MOTION-2 checks stay green with reduced motion applied to everyone; no check proves normal
  motion is preserved (`app-contract.test.js` skips `motion.css` and motion.test.js skips it too).
- Impact: low verification gap. Product behavior is correct today: independent normal-mode probe reports
  `{"animationDuration":"1s","transitionDuration":"1s"}` and the active-tab scroll animates normally.
- Fix: in the normal block assert the injected duration is actually preserved, e.g.
  `parseFloat(normalMotion.animationDuration) >= 0.5` (or `=== 1`), instead of `> 0`.

### [P3] MOTION-3 has no guard on JavaScript call sites — docs/app-interaction-contract.md:53; apps/web/src/motion.test.js

Trigger → call path → wrong result → affected scenario.

- Trigger: a new or edited programmatic scroll passes `behavior: 'smooth'` (or omits `behavior`) instead of calling
  `scrollBehavior()`.
- Call path: the contract names `motion.test.js` as the MOTION-3 check, but that file only tests the
  `prefersReducedMotion()`/`scrollBehavior()` helpers. `app-contract.test.js` only scans for literal
  `prefers-reduced-motion`, so `scrollIntoView(..., { behavior: 'smooth' })` would not be caught.
- Wrong result: SchemePage's R1 defect is fixed by hand but has no regression guard; the contract's check column
  overstates coverage.
- Impact: low. Reduced motion still wins through `motion.css`'s global `scroll-behavior: auto !important` for CSS
  scrolling, but an explicit `behavior:'smooth'` argument would ignore the preference and no test would fail.
- Fix: add a static scan of `scrollTo|scrollIntoView|scrollBy` in `apps/web/src/**/*.jsx?` that rejects a
  `behavior:` value other than `scrollBehavior()` (and rejects `behavior:'smooth'|'auto'` literals).

## Verification

- Commands actually run by this reviewer (cwd = worktree root):
  - `git status --short` → only untracked `docs/reviews/...r2-diff.md` and `maopao-revival/vendor` (verification
    symlink); generated `public/` is ignored. `git diff --check origin/main...HEAD` → clean.
  - `pnpm test:web` → `# tests 365`, `# pass 365`, `# fail 0`.
  - `pnpm --filter @xiaochao/web build` → `✓ built in 8.39s` (chunk-size warning only).
  - `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9561 node apps/web/verify-app-contract.mjs`
    → `RESULT PASS (17/17)` (re-run after the build on CDP 9564 also PASS 17/17).
  - Pre-feature negative control `VERIFY_BASE_URL=http://127.0.0.1:8080/ VERIFY_CDP_PORT=9562 node
    apps/web/verify-app-contract.mjs` → `RESULT FAIL (9/17)`; **STATE-1 FAIL (`restored:0`)**, TOUCH-2 card/header
    FAIL, ENTRY-1 packaged desktop-mode FAIL (`notice:true`), MOTION-2 reduced FAIL (`1s`).
  - Independent CDP probe (`/tmp/r2-feature-probe.mjs`, unique port 9581, read-only):
    `immediate-flick {"atClick":800,"restored":800}`;
    `active-tab normal {"immediatelyAfterClick":600,"settled":0}`;
    `active-tab reduced {"immediatelyAfterClick":0,"animationDuration":"1e-05s","transitionDuration":"1e-05s"}`;
    `packaged desktop-mode {"actions":["键盘","主题"],"notice":false}`.
  - `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9565 VERIFY_KEYBOARD_ONLY=1 node apps/web/verify.mjs`
    → `RESULT PASS` (routes, tab normalization, fixed shell at 390x844 and 1280x800).
  - Full `verify.mjs` (UI matrix) aborted once at the Flash store fixture with
    `timeout waiting for Flash catalog fixture`. A direct probe of the same server rendered
    `#/library/flash-store` with `covers:16`, `imgs:16`, `cards:16`, `/__flash/catalog` HTTP 200 — transient
    external-catalog timing, not a diff regression. All preceding UI route/viewport checks (J2ME/Maopao/Flash
    libraries, 8 viewports) passed.
  - Greps: no literal duration/easing in component CSS; all `:hover` rules inside
    `(hover: hover) and (pointer: fine)`; no `prefers-reduced-motion` outside `motion.css`/`motion.js` (tests
    excluded); no `transition`/animation literals in JSX; programmatic scroll sites use `scrollBehavior()`.
  - `adb devices` → no devices attached.
- Device/runtime: macOS headless Google Chrome via CDP (390x844 touch and 980-wide desktop-mode emulation, isolated
  profiles, unique ports), served by the worktree Nest build at `http://192.168.0.103:8080/`; macOS Node test
  runner. The stale Docker build on `127.0.0.1:8080` was used only as the pre-feature negative control.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch, emulator, iOS, and vendor WebView: `adb devices` empty. Real-touch evaluation of
    `:active` under `@media (hover: none)`, momentum-scroll timing vs. tap order, and smooth `scrollTo` inside the
    packaged WebView cannot be proven headless.
  - Hybrid devices (touch + fine pointer): press states are defined only under `(hover: none)`.
  - The `verify.mjs` full smoke was not completed end-to-end once (Flash store fixture timeout, see above); the
    keyboard-only run and direct store probe passed.
- 外部依赖: headless Google Chrome; the worktree Nest server and its game lists; the external `flash.homes` catalog
  for the Flash store fixture.
- 仍需人工确认: real-device press feedback and reduced-motion behavior in the packaged WebView; back-key layering
  and safe-area insets on device; the two P3 verification refinements above.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P2 findings remain.

## Decision

- `pass`

Rationale: all eight acceptance criteria are implemented and independently observed on the current build, and the R1
P2 plus every R1/R2-diff P3 verification gap now discriminate: the pre-feature build scores 9/17 with STATE-1 failing,
while the current build scores 17/17. Preserved behavior (routes/history, tab keep-alive, pull-to-refresh, back-key
layering, runtime lifecycle, theme, safe-area/viewport, browser affordances) shows no regression. The two remaining
items are P3 verification-quality refinements (weak normal-motion assertion; no call-site guard for MOTION-3); they do
not affect product behavior today and are recorded for follow-up. Android/real-device behavior remains unverified per
the environment limits above.
