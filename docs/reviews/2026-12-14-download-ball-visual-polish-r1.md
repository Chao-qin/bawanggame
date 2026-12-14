# Review Report

## Context

- PR: not created at review time; branch `feat/download-ball-ui`, 1 commit ahead of `origin/main`
- Base SHA: `728c1f130f4b1846cdbbef18383aa32354cc7896`
- Head SHA: `beb09591d1e421c8b6cd60951f7e48e0b01c239d`
- Reviewer model: `deepseek-v4.1-flash` (provider not exposed by the harness)
- Reasoning: not exposed; harness default
- Context budget: 300k
- Review round: `R1`
- Review pass: `diff`, `feature-audit` (web geometry verified with an independent headless-Chrome harness; no Android/WebView device)

## Findings

### [P2] Docked count badge covers the top of the state icon — `apps/web/src/mobile-ui.css:1707` (with `:1439-1441`; render at `apps/web/src/DownloadTray.jsx:501`)

Trigger → call path: `docked === true` and `visible.length > 1` → `.downloadBallCount` moved to `top: 5px; left/right: 5px` while the docked state icon is shifted 14px toward the visible half. Badge is 19px tall (5–24px); the 18px icon box starts at 19px.

Incorrect result: the badge sits on top of the icon (badge `z-index: 1`), cutting the top ~5px of the icon. Measured both sides: right dock icon `367..385 × 345..363`, badge `367..386 × 331..350` (5px overlap); left dock icon `5..23 × 311..329`, badge `4..23 × 297..316`.

Affected scenario: any docked ball with 2+ jobs, both sides, all tones/themes.

Fix: move or shrink the docked badge so its bottom clears the icon box; keep it inside the visible half. Add a two-job docked assertion to `verify-downloads.mjs`.

### [P3] Docked unknown-total download loses every indeterminate cue — `apps/web/src/DownloadTray.jsx:293`, `apps/web/src/mobile-ui.css:1385-1388`

Trigger → call path: a downloading job without a known total → `percent === null`; `spinning = !docked && …` becomes false after the 2s dock, so the ring loses `downloadBallRingSpinning`, making the docked spinner rule unreachable. The ring falls back to a plain track.

Incorrect result: undocked shows a spinning ring and breathing icon; docked shows a static 0% ring and a static icon.

Fix: derive the indeterminate state independently of `docked` and make the docked static arc side-aware (right dock starts at 180deg).

### [P3] Undocked right-edge count badge is clipped by the viewport — `apps/web/src/mobile-ui.css:1446-1451`

Trigger: `docked === false`, right side, 2+ jobs → base badge uses `right: -3px` inside a dock pinned at `right: 0`, so 3px extend past the viewport.

Fix: inset the badge (`right: 0`) so it stays on screen.

### [P3] No automated coverage for the docked multi-job / unknown-total layouts — `apps/web/verify-downloads.mjs:360-380`

BALL-1 used one job and did not assert badge/icon geometry, both dock sides, or the docked indeterminate presentation. Fix: extend the ball checks.

## Verification

- Commands: `pnpm test:web` (423 pass), `pnpm --filter @xiaochao/server test` (91 pass), `pnpm typecheck`, `pnpm build`, `git diff --check`.
- Independent headless Chrome: two-job docked geometry both sides, paused alert-dot placement, undocked readout/badge, unknown-total states.
- Browser `verify-downloads`: all BALL/DOWN/RECOVER/BOOT checks pass; `BACKDROP-1` fails only on the stale local backend's release/notice popups and passes when those are dismissed.
- Device/runtime: macOS headless Chrome 390×844; no Android/WebView or real device.

## Residual Risk

- Unverified platforms: Android WebView and real devices (touch dock/drag, SVG rendering, `color-mix` — already used elsewhere in this app), iOS/Safari, retro-theme visuals (token parity/contrast only), `prefers-reduced-motion` in a real browser, forced rotation/safe area on a device (code paths unchanged).
- External dependency: the local 8080 backend's notice popups interfere with `BACKDROP-1`; not caused by this diff.
- Decision items raised: commit the new spec with the PR; changeset level (`minor`) is a release-owner decision; contrast pairs for the new tonal badges were not in `theme.test.js`.

## Decision

- `fix_required` (P2 must be fixed; P3s to be recorded/fixed where cheap)
