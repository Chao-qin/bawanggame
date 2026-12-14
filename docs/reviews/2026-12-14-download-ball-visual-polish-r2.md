# Review Report

## Context

- PR: not created at review time; branch `feat/download-ball-ui`, 2 commits ahead of `origin/main`
- Base SHA: `728c1f130f4b1846cdbbef18383aa32354cc7896`
- Head SHA: `2f89d8e0b8c9a13b803cc4539b8b14c379897859`
- Reviewer model: `deepseek-v4.1-flash` (provider not exposed by the harness)
- Reasoning: not exposed; harness default
- Context budget: 300k
- Review round: `R2`
- Review pass: `diff`, `feature-audit` (web geometry verified with an independent headless-Chrome/CDP harness; no Android/WebView or real device)

## R1 findings closure

| Finding | Status | Evidence |
| --- | --- | --- |
| P2 — docked count badge covered the state icon | **Closed** | Badge is 16px at `top:2px; left/right:4px` (`mobile-ui.css:1715-1717`). Two-job measurement: right dock icon `367..385 × 345..363`, badge `366..382 × 328..344` (1px gap), both inside visible `362..390`; left dock icon `5..23 × 345..363`, badge `8..24 × 328..344`, inside `0..28`. |
| P3 — docked unknown-total lost the indeterminate cue | **Closed** | `indeterminate` is independent of `docked` (`DownloadTray.jsx:294`); docked rules are side-aware static 40° arcs with `animation:none` (`mobile-ui.css:1387-1394`). Probe: undocked `downloadBallSpin` + `downloadBallBreathe`; docked `none` + `from 180deg` arc + `downloadBallBreathe`. |
| P3 — undocked right-edge badge clipped | **Closed** | Base badge `right:0`; probe shows undocked badge `left:371, right:390`, inside the viewport. Docked ring uses `--ball-progress-half` (`10.8deg`). |
| P3 — dead CSS | **Closed** | The docked `opacity:0` percent rule and `.downloadBallGlyph` are gone; no `downloadBallGlyph` reference remains in `apps/web/`. |
| P3 — no automated multi-job/both-sides coverage | **Partially closed** | `BALL-1b`/`BALL-1c` assert icon/badge containment, disjoint rects, badge text and no `↓` glyph. The unknown-total sub-case remains uncovered by the committed script (see below). |

## Findings

### [P3] Committed verify script still never exercises the unknown-total branch — `apps/web/verify-downloads.mjs:31-32`, `:135`

Trigger → call path: a downloading job without `Content-Length` → `percent === null` → `indeterminate`/`downloadBallSpinning`/`downloadBallRingSpinning` and the docked side arcs.

Incorrect result: no functional defect; the branch was reproduced out-of-repo (chunked fixture): undocked spin + breathing icon, docked static side arc + breathing icon, no `↓` glyph. The committed fixtures always set `Content-Length`, so this branch can regress silently.

Fix (follow-up, not blocking): add a chunked fixture to `verify-downloads.mjs` and assert the undocked spin and docked static side arc.

## Verification

- `pnpm test:web` → 423 pass, 0 fail.
- `node --test apps/web/src/theme.test.js` → 6 pass (new `accent-ink` on `warning`/`success` pairs; all palettes define `--ui-warning`).
- `git diff --check origin/main...HEAD` clean; worktree clean; changeset targets a real package.
- Independent headless Chrome: right/left docked icon+badge geometry, undocked right-edge badge, unknown-total chunked states, paused warn tone and alert-dot placement; ball box 56px / visible 28px; no new console errors.
- Full `verify-downloads` was not re-run end-to-end in R2 because the backend notice mask intercepts the synthetic drag in this environment (same external popup issue recorded in R1); the asserted geometry was reproduced directly. The fixer ran the full script with popups dismissed: all checks passed.

## Residual Risk

- Unverified platforms: Android WebView and real devices (touch drag/dock, SVG rendering, `color-mix`, safe area/rotation), iOS/Safari, retro-theme visuals (token/contrast only), `prefers-reduced-motion` in a real browser.
- Test-environment coupling: `verify-downloads` BALL-1b/1c and BACKDROP-1 need the backend notice popup dismissed; not a product defect.
- Unknown-total docked presentation has no committed regression test (P3 above).
- Release-owner decision: changeset stays `minor`.

## Decision

- `pass` (remaining P3 recorded; verified out-of-repo, does not require another round)
