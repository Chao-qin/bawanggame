# Review Report

## Context

- PR: #145
- Base SHA: `2e3ffa1` (origin/main)
- Head SHA: `a41f91f`
- Reviewer model: `claude-code-agent (Claude)`; runtime model `deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R3`
- Review pass: `feature-audit`

## Findings

### [P3] Pressing a docked ball next to a runtime screen shifts it 6 px before the finger moves — `apps/web/src/DownloadTray.jsx:436` (+ `:144`, `:423`, `:147-152`)

Trigger -> a ball is docked at an edge adjacent to a runtime picture (a full-width `#display`, or a side whose X-bands overlap the screen), and the user puts a finger on the visible half.

Call path -> `onBallPointerDown` calls `setDocked(false)` (`:436`), so the `top` memo (`:423`) recomputes `ballTopFor` with `half = docked ? 22 : 28` (`:144`) and applies screen avoidance (`:147-152`). The memo value is committed to the DOM (the dependency-less layout effect does not restore anything because `drag.current.moved` is still false).

Incorrect result -> the ball centre moves from the docked avoided value to the whole-ball avoided value while the finger is stationary: measured 186 px -> 180 px (styleTop `180px` within 60 ms; rendered centre 182.07 mid-transition). It is smooth and the first move re-anchors the ball to the finger (error 0 px), so this is cosmetic only.

Affected -> press-and-hold/ tap on a docked ball beside a game picture. Introduced by the press-time `setDocked(false)` in this PR; R1/R2 did not flag it.

Fix: compute avoidance with the whole-ball half (28) for the press-time render, or defer applying the whole-ball avoidance until the first move (e.g. keep the docked half until `moved`).

### [P3] BALL-6 still measures un-composited fill and ignores layer opacity — `apps/web/verify-downloads.mjs:503-535`; `apps/web/src/mobile-ui.css:1479,1492,1499`

Trigger -> a future change lowers the wave band opacity or lightens the fill; the check still passes while the bands are nearly invisible.

Call path -> BALL-6 reads `getComputedStyle(path).fill` and compares it with `--ui-surface` (`:503-535`); the bands render at layer `opacity: 0.6 / 0.5 / 0.45` (`mobile-ui.css:1479,1492,1499`), so the rendered colour is the fill composited over the core gradient, not the raw fill.

Incorrect result -> reports 13.00:1 (light) / 13.74:1 (dark) raw contrast; independently computed worst single-band composited contrast is 2.27:1 (light), 3.36:1 (dark), 2.93:1 (retro). The current visual is acceptable (three overlapping bands raise the effective contrast, plus the tone ring), so this is not a visual blocker, but the gate cannot catch an opacity regression. Carried over unchanged from R2 diff; verification-quality only.

Fix: composite the fill over the actual core background using the layer `opacity` (or sample rendered pixels) before comparing, and set the threshold on the effective contrast.

## Verification

- Commands:
  - `git rev-parse HEAD` -> `a41f91f26f7f6f8b5f4096f51a44bbeb15efdc47`; `git rev-parse origin/main` -> `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5`.
  - Freshness: `curl http://127.0.0.1:5184/src/DownloadTray.jsx` contains `useLayoutEffect`, `clampBallTop`, and the `drag.current = null` cleanup (6 matches); the 5184 Vite server is this worktree.
  - `git diff --check origin/main...HEAD` -> clean.
  - `node --test apps/web/src/motion.test.js apps/web/src/downloads.test.js` -> 26/26 pass.
  - Independent CDP harness written for this pass (`/tmp/r3-probe/probe.mjs`), headless Chrome 159, touch emulation, 390×844 dsf2, own Range-free byte server, each scenario on a fresh page load; queue attached via dynamic `import('/src/downloads.js')`.
- Device/runtime: macOS, headless Chromium 159, synthetic CDP touch. No real Android WebView/iOS/Quark/UC or physical device.
- Result:
  - Scenario 1 — drag from the letterbox into a full-width `#display` (0,220,390,420) and hold 250 ms: before centre 186; held centre **400.00** with finger y=400 (`--ball-top:400px`, `data-dragging=true`, `docked=false`, inside the picture), error **0.00 px**, re-sampled 80 ms later still 400.00. Release settled to centre 180, outside the picture (<= 220−28). R2 diff P2 (first-move memo overwrite) is fixed.
  - Scenario 2 — narrowed `#display` (0,220,200,420), ball docked right; first move to y=400, then cross the midline to x=100: side flips to `left` and `--ball-top` stays `400px`; centre **400.00** after 250 ms and again 80 ms later (error 0.00, inside). The memo would have produced 180; the layout effect prevents it. Release settled to 180, outside. R2 feature-audit P3 (midline) is fixed.
  - Scenario 3 — hold + drag, cancel the last job (ball unmounts), cancel the touch, start a new job: during drag centre 424.48 / dragging true; after 2.6 s the next ball **docked=true** (centre 374.48). R2 feature-audit P2 (stale `drag.current`) is fixed.
  - Scenario 3b — `touchCancel` while the ball stays mounted: dragging true -> false after cancel; docked=true after 2.4 s. Cleanup on pointer interruption works.
  - Scenario 4 — normal flow: t=200 ms undocked + peek; t=1200 ms still undocked (BALL-1a); t=2400 ms docked, visible width 28 px. Tap the docked half -> open=true, docked=false; click 收起 -> docked=true after 2.2 s. New job while docked -> undocked + peek, re-docks after 2 s. Long hold 2.6 s -> docked=false (no mid-gesture re-dock); move -> dragging true, centre 414.48; release -> docked after 2.3 s. Waves: 3 layers, all `downloadBallWaveMove`, one animation each. Themes (raw path fills): light 8.64–13.00, dark 11.46–13.74, retro 9.20–12.08; composited worst band 2.27 / 3.36 / 2.93. Reduced motion: duration `1e-05s`, iteration 1, `getAnimations()=0`, transform none (waves frozen, still present).
  - Verifier inspection: `BALL-5a` grips the side-aware visible half, starts from the left-docked ball, asserts `data-dragging && !docked && inside && error<=6`, and is no longer vacuous; `BALL-7` waits for `!document.querySelector('.downloadBall')` before starting the next job and asserts docked after 2.6 s, so it is discriminating.
  - Console: only the two pre-existing React Router warnings; no exceptions during any flow.
- Not re-run in this pass: full `pnpm verify:downloads`, `pnpm build`, and `pnpm test:web` (R2 reports 437/437 and a successful build; this pass re-ran the touched suites and the independent probes).

## Residual Risk

- 未验证的平台或场景: real Android WebView / iOS / Quark/UC; real-finger event coalescing; forced rotation (`#root` rotated 90°) with a live runtime; OS-level pointer interruption that delivers neither `pointercancel` nor `lostpointercapture` (only CDP touchCancel and unmount were exercised); reduced motion via CDP emulation rather than a real OS setting; 390×844 only (no landscape run in this pass).
- 外部依赖: `color-mix`, the `translate` property and `translate3d(calc())` require modern Chromium/Safari 16.2+; older WebViews would lose the wave fills or dock positioning.
- Pre-existing residuals not introduced by `a41f91f`: permanent `will-change: transform` on the dock (from `653762c` in this PR); fullscreen picture filling the safe height leaves no letterbox for `ballTopFor` to settle into; waves animate for paused/failed/ready with only tone/ring distinguishing state; a new job's first render can be docked for one frame.
- 仍需人工确认: whether the BALL-6 raw-fill measurement should be upgraded to composited contrast before this acceptance gate is relied on for future opacity changes (P3 above).

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 remains. The two R3 findings are P3 (cosmetic press shift, verification-quality BALL-6), both recorded above.

## Decision

- `pass`
