# Review Report

### Context

- PR: #145
- Base SHA: `2e3ffa1` (origin/main)
- Head SHA: `123531a`
- Reviewer model: `claude-code-agent (Claude)` (runtime provider not surfaced)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R2`
- Review pass: `diff`

### Findings

#### [P2] Dragging from the letterbox into the picture leaves the ball away from the finger — `apps/web/src/DownloadTray.jsx:425, 444-448, 418, 521-522`

Trigger → the ball rests in a letterbox (saved ratio outside the emulator rect); the first pointermove past the 6 px deadband lands inside the emulator rect, then the user pauses or moves slowly.

Call path → `onBallPointerDown` sets `drag.current.next = null` (`:425`). The first move passes `next.side !== state.next?.side` (`:444`) even when the side did not change (`undefined` vs `'left'/'right'`), so `setPosition(next)` (`:447`) schedules a render. The memo at `:418` computes `top = ballTopFor(position, viewport, screen, false)`, which now applies screen avoidance; because this value differs from the pointerdown render's letterbox value, React's style diff writes the new inline `--ball-top` (`:522`) after the direct `clampBallTop` write at `:452`.

Incorrect result → one move into the picture moves the ball ~120 px away from the finger (to the letterbox edge) and it stays there while the finger is held. A further move returns it under the finger, so continuous motion masks it.

Affected → any J2ME/Flash/runtime session with a `#display`; BALL-1d does not cover it because it runs without a screen.

Evidence → instrumented headless probe (temp copy, not committed): ball placed at center 100 px, single touch move to y=300, hold 250 ms → ball center 180 px, `--ball-top:180px`, `data-dragging=true`, `docked=false`.

Fix → commit `position` only on release: initialise `state.next` from the current position (or compare `next.side !== position.side`), and keep the drag side in a separate state that does not feed the `top` memo (or skip the inline `--ball-top` while a drag is marked). Add a browser check that drags from the letterbox into a virtual `#display` and holds, asserting the center stays under the finger.

#### [P2] BALL-5 never starts a drag, so the release-over-screen gate is vacuous — `apps/web/verify-downloads.mjs:584-601`

Trigger → run the committed script; BALL-1c leaves the ball left-docked and BALL-2/3/4 keep it left-docked.

Call path → `releaseGrip.x = Math.min(innerWidth - 2, box.left + 14)` (`:586`) with `box.left = -28` yields `x = -14`; the touchStart at (-14, 186) (`:588`) is outside the viewport, `document.elementFromPoint(-14,186)` is `null`, no pointerdown reaches the ball, so `docked` stays `true` and `data-dragging` is never set. The check at `:601` passes only because the already-docked ball happens to be above the screen.

Incorrect result → the script reports BALL-5 as passing without exercising a drag; the claim "BALL-5 release over the emulator settles outside" is not evidence that the R1 P2 release fix works.

Affected → verification only; the product settle itself is correct.

Evidence → instrumented run: PROBE_BEFORE/MID/AFTER all `{docked:true, top:"186px", center:186, dragging:false}`, PROBE_HIT `{x:-14, hitTag:null, isBall:false}`. Re-running with a side-aware grip (`left ? box.right - 14 : box.left + 14`) makes the drag work: mid-drag center 400 px with `data-dragging:true`, settle 180 px outside the screen.

Fix → derive the grip from the visible half per side (or clamp `x` to `[2, innerWidth-2]`), and assert the drag actually happened (`!docked` / `data-dragging`, and the center entered the screen before release) so the check cannot pass vacuously.

#### [P3] BALL-6 measures un-composited fill and ignores the layer opacity — `apps/web/verify-downloads.mjs:503-535`; `apps/web/src/mobile-ui.css:1479, 1492, 1499`

Trigger → a future change makes the bands low-opacity; the check would still pass while the bands are nearly invisible.

Call path → the check reads `getComputedStyle(path).fill` and compares it with `--ui-surface` (`:526-527, :535`). The bands render at `opacity: 0.6 / 0.5 / 0.45` (`:1479, :1492, :1499`), so the rendered color is that fill blended over the core gradient, not the fill itself.

Incorrect result → the reported 13.00:1 (light) / 13.74:1 (dark) are the raw fill contrasts (the numbers match exactly); the worst single-band composited contrast is ~2.1–2.9:1 in the light theme (higher where bands overlap). This is far better than R1's ~1.0–1.37:1 and the overlapping bands raise the effective contrast, so it is not a current visual blocker, but the check cannot catch an opacity regression.

Affected → verification quality for the contrast acceptance criterion.

Fix → composite the fill over the actual core background using the layer `opacity` (or sample rendered pixels) before comparing, and base the threshold on the effective contrast.

### Verification

- `git diff --check origin/main...HEAD` → clean.
- `pnpm test:web` → 437/437 pass.
- `pnpm build` → success (~18.6 s); generated output at `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball-docked-drag/public/` (gitignored).
- `VERIFY_BASE_URL=http://127.0.0.1:5184/ node apps/web/verify-downloads.mjs`:
  - run 1: one failure, `DOWN-3` (`beforeReload 196608`, `resumedStart 294912`, tolerance 65536) — a timing flake in a check this diff does not touch.
  - run 2: all checks passed, including BALL-1b/1c (`waveHits` 55/56, 3 layers), BALL-1d (49–64 samples, max/p95 ≈ 0.000015 px), BALL-6 (13.00/13.74), BALL-5 (vacuous, see P2).
- Instrumented temp copy of the script (not committed): reproduced the first-move overwrite and the BALL-5 vacuous pass, and confirmed a corrected grip makes BALL-5 exercise a real drag (400 px mid-drag → 180 px settle).
- Device/runtime: macOS, headless Chrome via CDP, 390×844 @2x with touch emulation, local API + vite dev servers. No real Android/WebView/iOS.
- Files: only source, changeset and the three tracked-convention R1 review reports; no generated/build artifacts in the diff.
- R1 finding status:
  - Release-over-screen stale `--ball-top` → fixed on the release path (`:466`); confirmed by the corrected probe.
  - 2 s re-dock during drag → fixed by the `if (!drag.current)` guard (`:360`); no automated coverage (all scripted drags last <0.5 s).
  - Light-theme waves → fixed via `color-mix(tone, --ui-text)`; raw contrast 13.0/13.7 with the P3 caveat.
  - Dead right-docked badge rule → removed; the pre-existing rule at `:1777-1779` remains and BALL-1b/1c pass.
  - Weak drag/wave assertions → BALL-1d now samples only after `data-dragging` with 8 px steps (p95 ≈ 0); `waveHits` hit-testing added. BALL-5 is the exception (P2).

### Residual Risk

- No real Android WebView/APK/iOS; `color-mix`, the `translate` property and `calc()` inside `translate3d` require modern Chromium.
- Even after the P2 fix, a genuine side switch over a partially overlapping screen could still let the memo overwrite the direct `--ball-top` mid-drag; needs a side-switch-over-picture probe.
- Narrow timing race: if the 2 s re-dock timer becomes due in the window between pointerup (`drag.current = null`) and the passive effect that reschedules it, it can dock immediately instead of after 2 s. Not reproduced; the guard checks `drag.current` only at fire time.
- `verify-downloads.mjs` now blocks `*api/notices*` and auto-dismisses notice dialogs, so that script no longer exercises notice/ball interaction; other suites own notices.
- DOWN-3 flaked once in four runs; pre-existing tolerance, unrelated to this diff.
- Permanent `will-change: transform` on the dock (pre-existing from `653762c`).
- Reduced-motion behavior was not re-run in R2; the motion switch and wave animations are unchanged by this commit (R1 validation froze them).
- Two untracked R2 reports (`...-r2-feature-audit.md`, `...-r2-validation.md`) appeared in the worktree during this review (another reviewer); they are not part of the reviewed diff.

### Decision

- `fix_required`
