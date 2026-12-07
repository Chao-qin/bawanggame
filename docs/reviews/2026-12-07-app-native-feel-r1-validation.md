# Review Report

## Context

- PR: #98 (`fix/app-native-feel`, draft)
- Base SHA: `c8eb5db35b6d407c75b956a8edd98dfee1fda6dd` (`origin/main`)
- Head SHA: `e63e01888e86197ef3fa757d75a5e475cb484633`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R1`
- Review pass: `validation`

Scope: actual execution against the worktree build. The worktree Nest server
(`/Users/huangqinchao/work/project/xiaochao-bawang-wt-app-native-feel/apps/server`) serves the current `public/` at
`http://192.168.0.103:8080/`; the served `index-DEYAdyeW.css` contains the new motion tokens, so it is the current
build, not the stale Docker container on `127.0.0.1:8080` (never used). All browser probes ran in headless Chrome
with device emulation (390x844, touch) and CDP in isolated profiles; no shared ports.

## Findings

Ordered by severity. Each browser finding was reproduced with an independent probe, not just the shipped check.

### [P2] STATE-1 browser check still passes with the fix removed — apps/web/verify-app-contract.mjs:137-145

Trigger → call path → wrong result → affected scenario.

- Trigger: run `node apps/web/verify-app-contract.mjs`; the STATE-1 block sets `.main.scrollTop = 800`
  (`:138`), sleeps 300 ms (`:139`), then sets `scrollTop = 800` again and clicks the next tab in one task
  (`:140`).
- Call path: the first `scrollTop = 0 → 800` write fires a `scroll` event during the 300 ms settle; `App.jsx`
  `keepScroll` (`onScroll`) already writes `scrolls.current[tab0] = 800`. The second write is the same value and
  fires **no** new scroll event, so the click runs with the position already recorded. The restore therefore
  succeeds whether or not `rememberLobbyScroll()` reads the container at navigation start.
- Evidence (independent probe, current build): `{"eventsImmediatelyAfterSet":1,"eventsAfter300ms":1,
  "eventsAfterSameValueSet":0,"scrollTop":800}`. The scroll handler records the value before the click, so the
  check never constructs the un-recorded race. This confirms the feature-audit P2 with direct measurement.
- Cross-check: the real behavior is correct — an immediate flick (`scrollTop=800; tab.click()` in one synchronous
  task, no settle) restores `800` on this build (`{"immediateFlickRestored":800}`), matching the feature-audit probe
  that restored `0` on the pre-feature build.
- Impact: the headline acceptance criterion ("a switch right after a flick restores the position") has no
  discriminating regression guard, and `docs/app-interaction-contract.md` STATE-1 overstates its automated check.
  A regression removing `rememberLobbyScroll()` would still report `PASS`.
- Fix: reset to `0` and let the scroll event settle, then in one `Runtime.evaluate` do
  `main.scrollTop = 800; tabs[1].click()` with **no** settle before the click; after returning to tab 0 assert
  `800`. Run against the pre-feature build to confirm the check flips to FAIL.

### [P3] MOTION-2 browser check asserts only CSS scroll-behavior, not the animation stop — apps/web/verify-app-contract.mjs:199-210

- Trigger: reduced-motion block asserts `matchMedia(...).matches` and `.subPageBody` `scroll-behavior === 'auto'`;
  nothing asserts `animation-duration` / `transition-duration` collapse.
- Call path: `:204` reads only `scroll`; `:205` checks it. The pre-feature baseline already had
  `sub-page.css:52 @media (prefers-reduced-motion: reduce) { .subPageBody { scroll-behavior: auto; } }`
  (`git show origin/main:apps/web/src/components/sub-page.css`), so this browser check passes on the old build too
  and does not prove the centralized `motion.css` switch.
- Independent measurement (current build, reduced emulation): `{"bodyAnim":"1e-05s","bodyTrans":"1e-05s",
  "cardAnim":"1e-05s","cardTrans":"1e-05s","cardScroll":"auto","mainScroll":"auto"}` — the global rule does stop
  animations/transitions, so product behavior is correct; the assertion is just absent.
- Impact: "stops every animation" rests on manual/static inspection; a future edit dropping the animation lines in
  `motion.css` would not fail the browser contract (the static `app-contract.test.js` still guards the single-owner
  rule and would catch per-component rules, but not a narrowed `motion.css` block).
- Fix: under reduced emulation assert `getComputedStyle(el).animationDuration` and `transitionDuration` are
  `0.01ms` (or `parseFloat(...) < 0.001`) for an animated element, and `> 0` under normal motion.

### [P3] TOUCH-2 browser check exercises only the tab surface — apps/web/verify-app-contract.mjs:168-177

- Trigger: forced `:active` is applied only to `.tabs .tab:not(.tabActive)`; card, header action, theme option,
  scheme row/chip and keypad press states are untested.
- Independent measurement (touch emulation, forced `:active`), current build:
  - `.tabs .tab:not(.tabActive)`: bg `transparent` → `rgb(237,229,212)`.
  - `.headerActions .headerAction`: bg `transparent` → `rgb(213,235,227)`.
  - `.card`: bg `rgb(255,252,245)` → `rgb(237,229,212)`, border `rgb(213,201,177)` → `rgb(11,111,100)`.
  All three surfaces do show a pressed state, so the mechanism is proven; only the tab is guarded.
- Impact: a regression deleting e.g. `.headerActions .headerAction:active` (`mobile-ui.css`) or `.card:active`
  would not be caught.
- Fix: assert `:active` changes for one card and one header action under touch, mirroring the existing fine-pointer
  card check.

### [P3] ENTRY-1 "no desktop-site notice" half is trivially true under the emulated viewport — apps/web/verify-app-contract.mjs:179-185

- Trigger: packaged-host check reads `document.body.innerText.includes('桌面版网站')`.
- Call path: `desktopSiteOnPhone()` needs `min(screen.width, screen.height) >= 600` and
  `innerWidth > screenWidth * 1.3`; at the emulated 390x844 phone viewport it is always false, so the notice would
  not render even without the new `isEmbeddedHost()` guard in `DesktopSiteNotice.jsx:12`.
- Independent packaged probe (`?host=rn#/library/j2me`, correctly constructed query): `{"actions":["键盘","主题"],
  "desktop":false,"hasInstall":false}`. The install-shortcut half is discriminative (pre-feature build fails it);
  the notice half is not.
- Impact: low; the guard is correct but unguarded by test.
- Fix: emulate the desktop-site condition (wide layout viewport vs. narrow screen, coarse pointer) in the packaged
  host and assert the notice stays absent.

### [P3] MOTION-3: SchemePage programmatic scroll bypasses `scrollBehavior()` — apps/web/src/keyboard/SchemePage.jsx:101

- Trigger: starting a key capture calls `preview.current.scrollIntoView({ block: 'center' })` with default
  `behavior: 'auto'` inside the smooth `.subPageBody`.
- This is pre-existing (file not in this diff) and reduced motion still wins via `motion.css` global
  `scroll-behavior: auto !important`, so no criterion is broken today; the documented MOTION-3 rule ("JavaScript
  programmatic scrolling calls `scrollBehavior()`") is violated and unchecked.
- Fix: `scrollIntoView({ block: 'center', behavior: scrollBehavior() })`.

Note: the other three programmatic scroll sites are compliant — `App.jsx:692` uses
`scrollTo({ behavior: scrollBehavior() })`; `ListView.jsx:96` uses `scrollBehavior()`; `App.jsx:627` and
`SubPage.jsx:21` are instant position restores (direct `scrollTop`), not animated scrolls.

## Verification

Commands actually run by this reviewer (cwd = worktree root):

- `git status --short` / `git rev-parse HEAD` / `git worktree list` → branch `fix/app-native-feel` at `e63e018`;
  only untracked review docs + the untracked `maopao-revival/vendor` symlink; no generated artifacts tracked
  (`public/`, `site-deploy/`, `apps/mobile/web` all `git check-ignore`d).
- `git diff --check origin/main...HEAD` → clean.
- `lsof -nP -iTCP:8080 -sTCP:LISTEN` → worktree `node` (cwd `.../apps/server`) on `*:8080`; Docker stale container
  on `127.0.0.1:8080` identified and avoided. `curl http://192.168.0.103:8080/` → 200; served CSS
  `/assets/index-DEYAdyeW.css` contains `ui-motion-fast` and `prefers-reduced-motion` (current build confirmed).
- `pnpm test:web` → `# tests 365`, `# pass 365`, `# fail 0`.
- `node --test apps/web/src/motion.test.js apps/web/src/app-contract.test.js` → 4 tests, 4 pass.
- `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9346 node apps/web/verify-app-contract.mjs` →
  `RESULT PASS (11/11)`: ENTRY-4, STATE-1, STATE-2, STATE-3, TOUCH-1 (touch + fine), TOUCH-2 (touch + fine),
  ENTRY-1, MOTION-2 (reduce scroll auto, normal scroll smooth).
- Independent CDP probe (390x844, touch, port 9357):
  - Immediate flick (no settle): `immediateFlickRestored: 800`.
  - Press states (forced `:active`): tab, header action, card all change (values above).
  - Reduced motion computed styles: body/card animation & transition `1e-05s`, `cardScroll/mainScroll: auto`.
  - Packaged `?host=rn` (malformed first attempt discarded; corrected `http://192.168.0.103:8080/?host=rn#/library/j2me`):
    `actions ["键盘","主题"]`, `desktop false`, `hasInstall false`.
- Independent scroll-event probe (port 9365): the shipped STATE-1 pre-warm fires 1 scroll event; a same-value
  re-set fires 0 — proves the check is non-discriminative (P2 above).
- Independent reduced-motion scroll probe (port 9367): active-tab tap scrollTop immediately after click `600` then
  `0` under normal motion (smooth), `0` immediately under reduced motion (instant) — `scrollBehavior()` contract
  honored.
- `pnpm mobile:prepare-web` → EXIT 0. Build `✓ built in 8.61s` (chunk-size warning only); `pack-site.sh` staged
  `73M` `site-deploy`, `catalog 664 mrp, shipped 32, missing 0`; script ran `verify-web-assets` →
  `移动端 Web 资源校验通过 ... 资源大小: 72.7 MiB`. Generated `apps/mobile/web` and
  `apps/mobile/android/app/src/main/assets/web` contain the current build: `mobile-resource-version` =
  `e63e018`, `index.html` → `index-D8cSYC66.js` / `index-DEYAdyeW.css` (motion tokens + reduced motion present);
  required assets `maopao/hall/manifest.json`, `runtime/mrp/vmrp/vmrp.{js,wasm}`, `jar-manifest.json`, `jar` all
  present.

Device/runtime: desktop macOS headless Google Chrome (touch 390x844 and fine-pointer emulation) served by the
worktree Nest build; macOS Node test runner; packaged asset prep. `adb devices` → empty (no emulator/real device).

## Residual Risk

- 未验证的平台或场景:
  - Real Android device / emulator / iOS. `adb devices` is empty. Vendor WebView evaluation of `:active` under
    `@media (hover: none)`, momentum-scroll event timing vs. tap order, and smooth `scrollTo` inside the packaged
    WebView cannot be proven headless.
  - Android APK build/install/launch not attempted (optional item; `gradlew` not on PATH, no device). APK
    installation, back-key layering on device, safe-area cutout insets, and rotation/keyboard handling remain
    unverified.
- 外部依赖: headless Google Chrome; the worktree Nest server and its game lists; the external MRP vendor runtime
  now reachable through the untracked `maopao-revival/vendor` symlink (pack succeeded with 0 missing).
- 仍需人工确认: real-device press feedback / reduced-motion behavior in the packaged WebView; whether STATE-1's
  check is intended to be (or will be fixed to be) discriminative.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable at R1. (P2 above must be fixed; if it survives R3 it needs the authorized-owner fields above.)

## Decision

- `fix_required`

Rationale: product behavior validated on the current build — host-aware affordances, press feedback on tab/header/
card, immediate-flick scroll restore, active-tab-to-top (smooth normally, instant under reduced motion), refresh
keeps position, single-owner reduced motion with instant scrolling, and packaged asset prep with current generated
assets all pass actual execution. The blocking item is the P2 verification defect: the shipped STATE-1 check is
non-discriminative and would stay green with `rememberLobbyScroll()` removed, so the contract's regression matrix
overstates coverage of the headline behavior. The P3 checks (MOTION-2 animation-stop unasserted, TOUCH-2 single
surface, ENTRY-1 notice half trivially true, SchemePage `scrollIntoView` bypass) are recorded recommendations.
