# Review Report

## Context

- PR: #98 (`fix/app-native-feel`, draft)
- Base SHA: `c8eb5db35b6d407c75b956a8edd98dfee1fda6dd`
- Head SHA: `e63e01888e86197ef3fa757d75a5e475cb484633`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: low
- Context budget: 300k
- Review round: `R1`
- Review pass: `diff`

Scope: diff `origin/main...HEAD` (commits `0ad04aa`, `3693052`, `e63e018`) only. Feature audit and validation are separate passes.

## Findings

### [P3] STATE-1 browser check can pass without the scroll-at-navigation fix — apps/web/verify-app-contract.mjs:138-145

Trigger: run `pnpm verify:app-contract` after the `rememberLobbyScroll()` call is removed from `App.jsx`.

Call path: line 138 sets `.main.scrollTop = 800`, then line 139 sleeps 300ms. During that sleep the browser dispatches the `scroll` event, so `keepScroll` (App.jsx:635-637) stores `scrolls.current[tab] = 800`. Line 140 then assigns `scrollTop = 800` again (no value change, so no new scroll event) and clicks the next tab in the same task. On the way back, the layout effect restores the already-stored 800 even if `switchTab` never read the container at navigation start.

Wrong result: the check named "a switch right after a flick still restores the tab's place" does not actually exercise the race the change fixes (a click arriving before the trailing scroll event runs). It would stay green through a regression of the core STATE-1 behavior.

Affected scenario: the contract's regression matrix (`docs/app-interaction-contract.md`) presents this script as the automated coverage for STATE-1; a future regression would ship unflagged.

Fix: make the scroll write and the tab click happen in one synchronous task with the container not already scrolled, e.g. drop the pre-warm at line 138-139 and run the `scrollTop = 800` + `tab[1].click()` in the same `evaluate` (or explicitly reset `scrolls` by switching to a different stored position first). Re-run against the fixed and un-fixed code to confirm the check flips.

### [P3] Hover-scope static check is looser than TOUCH-1 — apps/web/src/app-contract.test.js:27,40-51

Trigger: add a rule such as `@media (hover: hover) { .x:hover { ... } }` (without `(pointer: fine)`).

Call path: `hoverRanges()` matches any `@media (hover: hover)` prefix via `/@media\s*\(hover:\s*hover\)[^{]*\{/g`, so a hover rule scoped only by `(hover: hover)` is treated as compliant.

Wrong result: the test message claims `@media (hover: hover) and (pointer: fine)` while the assertion accepts the weaker `(hover: hover)` form. Current CSS all uses the full query, so no present bug, but the guard does not enforce the documented contract (TOUCH-1) for future edits.

Affected scenario: future component CSS could pass the static check yet apply hover on coarse/hybrid pointers.

Fix: require `pointer: fine` in `hoverRanges`, or assert the captured media header matches `/\(hover:\s*hover\).*\(pointer:\s*fine\)/`.

### [P3] Motion literal check misses non-`ease` timing functions — apps/web/src/motion.test.js:30-33

Trigger: write `transition: opacity var(--ui-motion-base) linear;`, `... steps(4, end)`, or a literal `cubic-bezier(...)` in a component stylesheet.

Call path: the duration assertion only matches `\d*\.?\d+m?s`; the easing assertion only matches `ease`, `ease-in`, `ease-out`, `ease-in-out`. `linear`, `steps()` and raw `cubic-bezier()` are not rejected.

Wrong result: MOTION-1 ("no literal easing; only the two `motion.css` easings") is not enforced for those forms. No such literal exists in the current diff, so this is a latent guard gap, not a present defect.

Affected scenario: a future component can hard-code an undocumented easing and still pass `pnpm test:web`.

Fix: reject `\blinear\b`, `\bsteps\(`, and `\bcubic-bezier\(` in the same declaration scan, or assert every easing position resolves to `var(--ui-ease-*)`.

## Verification

- Commands run by this reviewer:
  - `git diff origin/main...HEAD` / `git status --short` / `git diff --check origin/main...HEAD` -> diff-check clean, no generated artifacts (`dist/`, `public/`, `apps/mobile/web`, APKs) in the PR.
  - `pnpm test:web` -> `# tests 365`, `# pass 365`, `# fail 0`.
  - `node --test apps/web/src/motion.test.js apps/web/src/app-contract.test.js` -> 4 tests, 4 pass.
  - `grep` sweeps: all `:hover` rules are inside `@media (hover: hover) and (pointer: fine)`; no `prefers-reduced-motion` outside `motion.css`/`motion.js`; no literal `ms`/`ease-*`/`cubic-bezier`/`linear` motion values left in component CSS; no `matchMedia('(prefers-reduced-motion…)')` outside `motion.js`; no `transition`/`hover:`/motion utilities left in `uno.config.js`.
- Evidence supplied by the implementing agent (not re-run here): `pnpm --filter @xiaochao/web build` success (chunk-size warning only); `VERIFY_BASE_URL=http://192.168.0.103:8080/ VERIFY_CDP_PORT=9345 node apps/web/verify-app-contract.mjs` -> `RESULT PASS (11/11)`.
- Device/runtime: desktop Node test runner only. No browser/manual run performed by this reviewer beyond the cited evidence.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch, emulator, real device, iOS: vendor WebView evaluation of `:active` under `@media (hover: none)`, momentum-scroll event timing vs. tap order, and smooth `scrollTo` in the packaged host are unproven.
  - The global `@media (prefers-reduced-motion: reduce) * { ... !important }` block now also reaches the runtime iframe document (same `index.html`/`main.jsx`) and any legacy runtime CSS; reduced-motion behavior there was not exercised.
  - Hybrid devices (touch + fine pointer): press states are only defined under `(hover: none)`, so a touch on a device reporting `hover: hover` relies on hover styling only.
  - `verify-app-contract` exercises the lobby at 390x844 only; other viewports in `docs/ui-development-standards.md` (320x568, landscape, 1365x768, etc.) were not rechecked for the new hover/active rules.
- 外部依赖: Google Chrome headless at `VERIFY_CHROME` for the contract script; the game lists/Node server.
- 仍需人工确认: whether the STATE-1 check is deliberately weak (see finding) vs. intended; Android/iOS real-device feel and reduced-motion behavior.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P2 findings in this pass.

## Decision

- `pass` (diff review pass only). No P0/P1/P2 findings; three P3 test/verification-guard gaps recorded above for follow-up. Per AGENTS.md, the feature audit and applicable validation passes must still complete before delivery, and the P3 items should be recorded in the PR.
