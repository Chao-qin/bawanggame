# Review Report

## Context

- PR: #98 (`fix/app-native-feel`, draft)
- Base SHA: `c8eb5db35b6d407c75b956a8edd98dfee1fda6dd` (`origin/main`)
- Head SHA: `8df7ed0e7e82dbf2ae854ce357ccab57373c582d`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R2`
- Review pass: validation

Scope: independent execution against the current worktree build and the pre-feature negative control. All browser probes
were written by this reviewer (not the shipped script) and run in headless Chrome with CDP in isolated profiles and
unique ports. The worktree Nest server (`apps/server`, pid listening on `*:8080`) serves `http://192.168.0.103:8080/`
with the current `index-DoLzURox.js` / `index-DEYAdyeW.css` build. The stale Docker container on `127.0.0.1:8080`
serves `index-6nOmFhjD.js` / `index-BXPKtcwa.css` and was used only as the pre-feature negative control.

## Findings

Two low-severity verification-quality items. No product defect and no P0/P1/P2 found.

### [P3] MOTION-2 "normal motion keeps durations" assertion still non-discriminative — apps/web/verify-app-contract.mjs:258

Trigger -> call path -> wrong result -> affected scenario.

- Trigger: the `@media (prefers-reduced-motion: reduce)` wrapper in `apps/web/src/motion.css` is removed so the
  `0.01ms !important` collapse applies unconditionally.
- Call path: the normal block injects an element with an inline `1s` animation/transition and asserts
  `parseFloat(animationDuration) > 0 || parseFloat(transitionDuration) > 0`. With the wrapper removed, Chrome computes
  the collapsed `1e-05s`, and `parseFloat('1e-05s') = 0.00001 > 0` is `true`, so the "normal" check still passes.
- Wrong result: both MOTION-2 checks stay green while reduced motion is applied to every player. The reduced block
  (`:251`) still passes because the duration is still collapsed.
- Impact: low verification gap. Product behavior is correct today — independent normal-mode probe reports
  `{"animationDuration":"1s","transitionDuration":"1s"}` and the active-tab scroll animates smoothly. This is the same
  P3 carried from the R2 diff and feature-audit passes; it is not a regression.
- Fix: assert the injected duration is preserved, e.g. `parseFloat(normalMotion.animationDuration) >= 0.5` (or `=== 1`),
  instead of `> 0`.

### [P3] TOUCH-1 browser hover-inert check exercises only the tab, which is inert on the pre-feature build too — apps/web/verify-app-contract.mjs:184-192

Trigger -> call path -> wrong result -> affected scenario.

- Trigger: the shipped browser check forces `:hover` on `.tabs .tab:not(.tabActive)` and asserts the background does not
  change. The R1 defect (unguarded `:hover`) was on cards (`mobile-ui.css` `.card:hover`), not the tab.
- Call path: `forcePseudo(tabSelector, ['hover'])` -> `readStyle(tabSelector)` -> assert unchanged. Independent probe of
  the shared surfaces under touch emulation: current build card hover unchanged (`rgb(213,201,177)` on both), but the
  stale pre-feature build card hover changes border to `rgb(11,111,100)` (sticky hover present), while the tab hover is
  unchanged on both builds.
- Wrong result: the browser check named "TOUCH-1 hover does not stick on touch" reports PASS against the stale
  pre-feature build (9/17 run: `PASS TOUCH-1 hover does not stick on touch`), so it does not guard the actual defect
  surface. The static `app-contract.test.js` "every hover rule is scoped..." check (which the contract names as TOUCH-1)
  is discriminative and does catch the stale `.card:hover`; the browser check's label overstates its coverage.
- Impact: low. TOUCH-1 regression coverage is provided by the static test; the browser line is supplementary and
  mislabeled rather than the sole guard.
- Fix: force `:hover` on `.card` (and optionally `.miniCard`/header action) under touch, as the TOUCH-2 checks already do,
  or rename/remove the browser line so the contract's TOUCH-1 check attribution stays accurate.

## Verification

- Worktree state: `git status --short` -> only untracked `docs/reviews/...r2-diff.md`, `...r2-feature-audit.md`, and the
  `maopao-revival/vendor` symlink (verification-only, not in the diff). `git diff --check origin/main...HEAD` -> clean.
  Generated `public/`, `site-deploy/`, `apps/mobile/web` and Android assets are git-ignored (no tracked artifacts).
- Servers: `lsof -nP -iTCP:8080 -sTCP:LISTEN` shows the worktree `node` on `*:8080` and the Docker container on
  `127.0.0.1:8080`. Served CSS `index-DEYAdyeW.css` carries `ui-motion-fast`/`prefers-reduced-motion` (current);
  stale `index-BXPKtcwa.css`.
- `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9701 node apps/web/verify-app-contract.mjs`
  -> `RESULT PASS (17/17)`. STATE-1 `{"restored":800}`; STATE-2 `{"reselected":0}`; STATE-3 `{"top":800,"max":1465}`;
  TOUCH-2 tab/card/header all PASS; ENTRY-1 packaged `["键盘","主题"]` and packaged desktop-mode `{"notice":false}`;
  browser desktop-mode notice `{"notice":true,"desktopSite":true}`; MOTION-2 reduced `1e-05s`, normal `1s`.
- `VERIFY_BASE_URL=http://127.0.0.1:8080/ VERIFY_CDP_PORT=9702 node apps/web/verify-app-contract.mjs` (pre-feature
  negative control) -> `RESULT FAIL (9/17)`. Expected failures reproduced: **STATE-1** (`restored:0`), **STATE-2**
  (`reselected:600`), **TOUCH-2** tab/card/header (no press state), **ENTRY-1 packaged host** (header still has 桌面),
  **ENTRY-1 packaged desktop-mode** (`notice:true`), **MOTION-2 reduced stop** (`1s`). The strengthened checks
  discriminate as required.
- Independent probe (own CDP script, port 9712, 390x844 touch):
  - Packaged `?host=rn`: `actions ["键盘","主题"]`, `bodyHasDesktopSite false`, `bodyHasInstall false`.
  - Packaged under emulated desktop-mode phone (980 wide / screen 390 / coarse pointer): `{"notice":false,
    "desktopSite":true,"actions":["键盘","主题"]}`.
  - Touch press states (forced `:active`): tab `rgba(0,0,0,0) -> rgb(237,229,212)`, card border
    `rgb(213,201,177) -> rgb(11,111,100)` + bg change, header action `rgba(0,0,0,0) -> rgb(213,235,227)`; hover inert on
    touch (tab/card unchanged).
  - Fine pointer: card hover changes border, `:active` does **not** change background (press is touch-only).
  - Immediate flick (`scrollTop=800; tab[1].click()` in one synchronous task) -> `atClick=800`, `restored=800`.
  - Active-tab tap normal motion -> `immediatelyAfterClick=600` then settled `0`; reduced motion -> `0` immediately.
  - Reduced duration probe `1e-05s`; normal `1s`.
- Storage copy: served bundle has neutral strings (`本机存储不可用`, `本机存储空间不足`, `本站的存储权限被关闭。`); the three
  remaining `浏览器` occurrences are the install-shortcut and desktop-site-notice copy, both suppressed in the packaged
  host (`ENTRY-1`).
- `pnpm test:web` -> `# tests 365`, `# pass 365`, `# fail 0`.
- `pnpm mobile:prepare-web` -> `✓ built in 8.49s` (chunk-size warning only); `pack-site.sh` staged `73M`,
  `catalog 664 mrp, shipped 32, missing 0`; script ran `verify-web-assets` -> `移动端 Web 资源校验通过 ... 72.7 MiB`.
  Generated `apps/mobile/web` and `apps/mobile/android/app/src/main/assets/web` both have `mobile-resource-version`
  = `8df7ed0`, `index.html` -> `index-DoLzURox.js` / `index-DEYAdyeW.css`; `jar/` has 26 jars, `jar-manifest.json`,
  `maopao/hall/manifest.json`, `runtime/mrp/vmrp/vmrp.{js,wasm}`, `ruffle/` present.
- `pnpm mobile:verify-web` -> `移动端 Web 资源校验通过 ... 72.7 MiB`.
- `adb devices` -> header only, no attached device/emulator.

Device/runtime: desktop macOS headless Google Chrome (touch 390x844, fine pointer, and 980-wide desktop-mode emulation)
served by the worktree Nest build; macOS Node test runner; packaged asset prep. No Android device/emulator.

## Residual Risk

- 未验证的平台或场景:
  - Real Android device / emulator / iOS: vendor WebView evaluation of `:active` under `@media (hover: none)`,
    momentum-scroll trailing-event timing vs. tap order, and smooth `scrollTo` inside the packaged WebView cannot be
    proven headless.
  - APK build/install/launch not attempted (optional; no `gradlew` run, no device). Back-key layering, safe-area cutout,
    rotation/keyboard handling remain unverified.
  - Hybrid devices (touch + fine pointer): press states are defined only under `(hover: none)`.
  - The global reduced-motion `*` block does not cross into the runtime iframe's own document; that surface was not
    exercised.
- 外部依赖: headless Google Chrome; the worktree Nest server and game lists; the external MRP vendor runtime through the
  untracked `maopao-revival/vendor` symlink (pack succeeded, 0 missing).
- 仍需人工确认: real-device press feedback / reduced-motion behavior in the packaged WebView; whether the two P3
  verification refinements should be picked up before merge (both are non-blocking).

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P2 findings in this pass.

## Decision

- `pass`

Rationale: actual execution on the current build reproduces PASS 17/17 including every strengthened check, and the same
script against the pre-feature build scores 9/17 with the expected failures (STATE-1, the new TOUCH-2 surfaces, the
packaged-host desktop-mode notice, reduced-motion stop), so the R1 P2 verification defect is genuinely fixed and
discriminative. Independent probes confirm the product behavior: packaged host has no install shortcut/desktop notice
even under an emulated desktop-mode phone, touch press states are visible and hover is inert on touch, the immediate
flick restores 800, the active tab returns to top (smooth normally, instant under reduced motion), and reduced motion
collapses durations while normal motion keeps `1s`. Packaged assets are regenerated at `8df7ed0` and pass
`verify-web-assets`. The two remaining items are P3 verification-quality refinements (weak normal-motion assertion;
tab-only hover-inert browser check) that do not affect product behavior today and are recorded for follow-up.
