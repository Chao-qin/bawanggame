# Review Report

## Context

- PR: #98 (`fix/app-native-feel`, draft)
- Base SHA: `c8eb5db35b6d407c75b956a8edd98dfee1fda6dd` (`origin/main`)
- Head SHA: `8df7ed0e7e82dbf2ae854ce357ccab57373c582d`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R2`
- Review pass: `diff`

Scope: full `git diff origin/main...HEAD` (commits `0ad04aa`, `3693052`, `e63e018`, `8df7ed0`), with the fix commit
`git show 8df7ed0` reviewed separately for regressions. Feature audit and validation are separate passes.

## Findings

### [P3] MOTION-2 "normal motion keeps durations" assertion is satisfied by the reduced value — apps/web/verify-app-contract.mjs:258

Trigger: a regression removes the `@media (prefers-reduced-motion: reduce)` wrapper in `apps/web/src/motion.css` so the
duration-collapsing declarations apply unconditionally.

Call path: `readMotionProbe()` (line 105) injects an element with an inline `1s` animation/transition. Under reduced
emulation the reduced rule forces `0.01ms`, which Chrome serializes as `1e-05s` (line 251 asserts `< 0.001`). In the
normal-motion block, line 258 asserts `parseFloat(animationDuration) > 0 || parseFloat(transitionDuration) > 0`. With
the media wrapper removed, the same `1e-05s` is computed, and `parseFloat('1e-05s') = 0.00001 > 0` is still true, so
the "normal" check also passes.

Wrong result: both MOTION-2 checks stay green with reduced motion applied unconditionally. `app-contract.test.js`
"reduced motion has one owner" skips `motion.css` itself, so no other check covers the wrapper. Verified directly with
Node: `parseFloat('1e-05s') > 0` is `true` (and `parseFloat('0.01ms') < 0.001` is `false`).

Impact: low. Product behavior is correct today (the rule is inside the media query; browser check confirms normal
`1s` and reduced `1e-05s`), but the R1 MOTION-2 guard is still one-sided: it proves reduced wins, not that normal
motion is preserved.

Fix: in the normal block assert the injected duration is actually preserved, e.g. `parseFloat(normalMotion.animationDuration) >= 0.5` (or equality with `1`), instead of `> 0`.

No P0/P1/P2 findings.

## R1 Finding Resolution Check

| R1 finding | Source | Status | Evidence |
|---|---|---|---|
| P2 STATE-1 browser check passes with the feature removed (`verify-app-contract.mjs:137`) | feature-audit / validation | **Resolved** | New check resets `scrollTop=0`, settles 300 ms, then sets `800` + clicks tab[1] in one synchronous task. Current build `STATE-1 ... {"restored":800}`; the pre-feature stale build now `FAIL STATE-1 ... {"restored":0}` (see commands). Discriminative. |
| P3 STATE-1 check can pass without the scroll fix (`verify-app-contract.mjs:138-145`) | diff | **Resolved** | Same fix as above; negative control flips to FAIL. |
| P3 Hover-scope static check is looser than TOUCH-1 (`app-contract.test.js:27`) | diff | **Resolved** | `hoverRanges()` regex now requires `(pointer: fine)` in the same media header. All current `:hover` rules are in the full query (grep sweep); `pnpm test:web` 365/365. |
| P3 Motion literal check misses non-`ease` timing functions (`motion.test.js:30-33`) | diff | **Resolved** | Added `\blinear\b`, `\bsteps\(`, `\bcubic-bezier\(` assertions; no remaining literal durations/easings in `apps/web/src/**/*.css` except `motion.css` (skipped) and `linear-gradient()` backgrounds (not scanned). |
| P3 MOTION-2 animation-stop unasserted (`verify-app-contract.mjs:199`) | feature-audit / validation | **Resolved (guard now two-sided, normal half weak — see P3 above)** | Reduced check asserts `animationDuration`/`transitionDuration` `< 0.001`: current PASS (`1e-05s`), pre-feature FAIL (`1s`). Normal check added. |
| P3 MOTION-3 SchemePage scrolls without `scrollBehavior()` (`SchemePage.jsx:101`) | feature-audit / validation | **Resolved** | `scrollIntoView({ block: 'center', behavior: scrollBehavior() })`; all three programmatic scroll sites (`App.jsx:692`, `ListView.jsx:96`, `SchemePage.jsx:102`) now route through `scrollBehavior()`; no `matchMedia('(prefers-reduced-motion` remains outside `motion.js`. |
| P3 ENTRY-1 "no browser-only notice" assertion trivially true (`verify-app-contract.mjs:179-185`) | feature-audit / validation | **Resolved** | New discriminative block emulates a desktop-mode phone (width 980 / screen 390, coarse pointer): browser host shows the notice (`notice:true`), packaged host hides it (`notice:false`). Pre-feature build `FAIL ENTRY-1 packaged host hides ... {"notice":true,...}`. |
| P3 TOUCH-2 browser check exercises only the tab (`verify-app-contract.mjs:168-177`) | feature-audit / validation | **Resolved** | Added card and header-action press checks. Current PASS; pre-feature FAIL both. |

No R1 finding is silently left open. No regression introduced by `8df7ed0` found.

## Verification

Commands actually run by this reviewer (cwd = worktree root):

- `git status --short` → only the untracked `maopao-revival/vendor` symlink (not in the diff); no generated artifacts
  tracked (`public/`, `site-deploy/`, `apps/mobile/web`, APKs absent from `git diff --stat`).
- `git diff --check origin/main...HEAD` → clean (exit 0).
- `node --test apps/web/src/motion.test.js apps/web/src/app-contract.test.js` → `# tests 4`, `# pass 4`, `# fail 0`.
- `pnpm test:web` → `# tests 365`, `# pass 365`, `# fail 0`.
- `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9377 node apps/web/verify-app-contract.mjs` (worktree
  Nest server, current build) → `RESULT PASS (17/17)`. STATE-1 `restored:800`; TOUCH-2 tab/card/header-action all
  PASS; ENTRY-1 browser desktop-mode notice `true` and packaged `false`; MOTION-2 reduced `1e-05s` / normal `1s`.
- `VERIFY_BASE_URL=http://127.0.0.1:8080/ VERIFY_CDP_PORT=9378 node apps/web/verify-app-contract.mjs` (stale
  pre-feature Docker build, negative control) → `RESULT FAIL (9/17)`; **STATE-1 now FAILs** (`restored:0`), proving the
  new check discriminates. Also FAIL on the new TOUCH-2 card/header, ENTRY-1 packaged desktop-mode, and MOTION-2
  animation-stop checks; MOTION-2 reduced-scroll passes on the old build as expected.
- Grep sweeps: all `:hover` rules live in `@media (hover: hover) and (pointer: fine)`; no `hover:` utility in
  `uno.config.js` or JSX; no `prefers-reduced-motion` outside `motion.css`/`motion.js` (tests excluded); no literal
  isolation/duration values in component CSS; programmatic scrolls all use `scrollBehavior()`.
- `node -e "console.log(parseFloat('1e-05s') > 0, parseFloat('0.01ms') < 0.001)"` → `true false` (basis for the P3).

Device/runtime: macOS headless Google Chrome via CDP in isolated profiles; the worktree Nest build at
`http://192.168.0.103:8080/`; macOS Node test runner. No Android emulator/device used.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch, emulator, real device, iOS: vendor WebView evaluation of `:active` under
    `@media (hover: none)`, momentum-scroll event timing vs. tap order, and smooth `scrollTo` in the packaged WebView.
  - Hybrid devices (touch + fine pointer): press states are only defined under `(hover: none)`; a touch on a device
    reporting `hover: hover` still relies on hover styling.
  - `verify-app-contract` runs at 390x844 (plus the 980-wide desktop-mode emulation) only; other
    `docs/ui-development-standards.md` viewports were not rechecked for the new press rules.
  - The global reduced-motion block now reaches the runtime iframe document as well; device behavior there is untested.
- 外部依赖: headless Google Chrome at `VERIFY_CHROME`; the worktree Node server and its game lists. The
  `127.0.0.1:8080` stale build was used only as the pre-feature negative control.
- 仍需人工确认: real-device press feedback and reduced-motion behavior in the packaged WebView; whether the MOTION-2
  normal-motion assertion should be strengthened (P3 above). The reduced check's `parseFloat(...) < 0.001` threshold
  assumes Chrome serializes times in seconds (`1e-05s`); a browser serializing `0.01ms` would fail it (script is
  Chrome-specific, so not observed).

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P2 findings in this pass.

## Decision

- `pass`

Rationale: the R1 P2 (STATE-1 non-discriminative check) and all R1 P3 verification gaps are resolved and now
discriminative — confirmed by running the updated script against the pre-feature build (9/17, STATE-1 failing). No
regression was introduced by `8df7ed0`, and no unrelated files or generated artifacts are in the diff. The one new P3
is a verification-quality refinement (normal-motion duration assertion too weak), not a product defect; it can be
recorded for follow-up. Feature audit and platform validation remain separate passes.
