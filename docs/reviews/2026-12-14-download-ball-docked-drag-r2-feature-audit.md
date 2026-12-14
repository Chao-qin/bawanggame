# Review Report

## Context

- PR: #145
- Base SHA: `2e3ffa1` (origin/main)
- Head SHA: `123531a`
- Reviewer model: `claude-code-agent (Claude)` (runtime model `deepseek-v4.1-flash`; provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R2`
- Review pass: `feature-audit`

## Findings

### [P2] A lost pointerup on an unmounting ball leaves a stale `drag.current`, permanently disabling auto-dock — `apps/web/src/DownloadTray.jsx:360` (+ `:305`, `:511`)

Trigger → the user is holding/dragging the download ball when the last visible job disappears (the queue acks it, e.g. a J2ME/MRP auto-ack, store install ack, direct-play ack, or a cancel). With no visible jobs the tray returns `null` (`:511`), so the `<button>` that owns `onPointerUp`/`onPointerCancel`/`onLostPointerCapture` unmounts while `drag.current` is set (`:305`, `:425`).

Call path → `onBallPointerDown` stores `drag.current` and un-docks; the job list empties and the button is removed, so the React-delegated pointer handlers never run and `drag.current` is never cleared. A new job renders the ball, the re-dock effect schedules `setTimeout(() => { if (!drag.current) setDocked(true) }, 2000)` (`:360`), sees the stale ref truthy, and skips docking; because no dependency changes, no new timer is scheduled.

Incorrect result → the ball stays whole at the edge indefinitely instead of idling as the docked half pill, until the user taps/drags it again. Reproduced in headless Chromium: drag → cancel last job → release → start a new job → `docked=false` after 2.6 s; one real tap + close then restores normal docking. This failure mode is new: it is introduced by the R1 timer guard; the unfixed version self-corrected by docking regardless.

Affected → sessions where a job is auto-acked/cancelled while the ball is held; the “timer firing mid-drag” case that R1 asked to guard, now failing on the unmount path instead.

Fix → clear the ref when the list empties, e.g. `useEffect(() => { if (!visible.length) { drag.current = null; dockRef.current?.removeAttribute('data-dragging') } }, [visible.length])` (the `visible.length` effect at `:364–366` is the natural place), or make the timer guard verify the captured pointer belongs to the current element. Add a probe: hold+drag, cancel the last job, release, start a new job, assert docked after 2 s.

### [P3] Crossing the midline during a drag re-applies screen avoidance and pulls the ball off the finger — `apps/web/src/DownloadTray.jsx:444-452` (+ `:418`)

Trigger → a runtime screen is present whose horizontal span does not overlap both edge X-bands (e.g. 「画面」 zoom + x offset, or a screen that appears/moves mid-drag), the user drags over the picture and crosses the vertical midline.

Call path → `onBallPointerMove` sees `next.side !== state.next?.side`, calls `setPosition(next)` (`:447`); React re-renders; the `top` memo recomputes `ballTopFor` for the new side (`:418`) and now includes the screen avoidance, so React writes `--ball-top` over the value the handler wrote directly (`:452`).

Incorrect result → the ball jumps to the letterbox while the finger stays at the drag Y; if the finger pauses, it stays off-finger until the next move. Measured with a 0–200 px wide screen: drag on the right at y=400 (no avoidance), cross to the left at y=400 → ball centre 180 px (above the 220–640 screen), next move → back to 400. Full-width screens are unaffected (memo top is identical for both sides; measured centre stays 400). New: the old drag could not pass over the picture at all, so this transient reappearance of avoidance is specific to the new direct-write drag.

Affected → drag over a narrowed/offset game picture; the same mechanism applies to any screen/viewport change that changes the memo top mid-drag.

Fix → keep the drag top authoritative while `drag.current` is set (defer the side commit to pointerup or toggle the `left/right` class imperatively), or re-write the drag top from a ref in a layout effect after a render triggered by a side change. Add a midline-crossing probe over a narrowed screen asserting the centre tracks the finger.

### [P3] BALL-5 passes without performing the intended drag (left-docked grip is off-screen) — `apps/web/verify-downloads.mjs:584-601`

Trigger → the verifier reaches BALL-5 with the ball left-docked (BALL-1c moved it left; the close/backdrop sequence before BALL-4 leaves it docked left).

Call path → `releaseGrip` uses `Math.min(innerWidth - 2, box.left + 14)` (`:586`). A left-docked ball has `box.left = -28`, so the grip is `x = -14`; `Input.dispatchTouchEvent` at that point never hits the ball (reproduced: no `data-dragging`, `--ball-top` unchanged). BALL-5 then checks `outside`, which was already true after BALL-4’s avoidance.

Incorrect result → the committed check never exercises the drag release-over-picture path; it passes as a false positive, so R1’s P2 fix is not covered by the gate. The product behavior itself is correct: an independent probe dragged from the right edge over a 0–390 × 220–640 screen and released at y=400 → settled at y=180, outside the picture.

Affected → this PR’s verification evidence, not the runtime behavior.

Fix → derive the grip from the visible clipped half (`Math.max(0, box.left) + 14`, or `box.right - 14` for a left-docked ball), assert `data-dragging` after the first move and that the release Y was over the picture, and start this check from the right edge.

## Verification

**Flow reconstruction (new vs pre-existing).** First job → ball renders undocked with peek → docks at 2 s (undock/re-dock verified; the one-frame initial docked render is pre-existing). Tap the docked half (real touch) → center opens, ball un-docks. Close (real tap on 收起) → docks again after 2 s. New job while docked → un-docks + peek → re-docks after 2 s. Dock timer during a >2.4 s hold → stays undocked, docks after release (R1 fix verified). Drag over a full-width picture on either side → follows the finger; release → settles in the letterbox (R1 fix verified). Reset/backdrop/keyboard/peek/badge paths unchanged; reduced motion freezes the waves. All flows were exercised against the live worktree dev server.

- Commands:
  - `git rev-parse HEAD` → `123531a`; `git diff --stat origin/main...HEAD` (7 files, +475/−60).
  - `node --test apps/web/src/motion.test.js apps/web/src/downloads.test.js` → 26/26 pass (touched-area regression check).
  - Freshness check: `curl http://127.0.0.1:5184/src/DownloadTray.jsx` contains `ballTopFor`/`clampBallTop`/`data-dragging`; the 5184 Vite process is this worktree.
  - Independent CDP probes in `/tmp/ball-probe-script/` (headless Chrome 159, touch emulation, 390×844 dsf2, plus 844×390 and 320×640), each on a fresh page load:
    - Real touch tap on the docked visible half → `open=true, docked=false`; real tap on 收起 → `docked=true` after 2 s.
    - New job while docked → undocked + `peek=true`; `docked=true` after 2 s.
    - Hold + drag 2.4 s → `docked=false, data-dragging=true`; release → docks after 2 s.
    - Full-width screen 0–390 × 220–640: drag to y=400 on the right, cross to the left at y=400 → centre stays 400; release → centre 180 (outside, `<= top−28`).
    - Narrow screen 0–200: crossing right→left → centre 180 while the finger is at 400; next move → 400 (P3 finding).
    - Reduced motion: 3 wave layers present, `getAnimations()=[]`, `animation-duration: 1e-05s`, iteration `1`, transform `none` — animation stops.
    - 320×640: docked half visible width 28 px, waves hit 56 sample points, badge inside (8–24), center 6–314 × 261–628 fits.
    - 844×390 landscape: docked at the right edge, waves hit 55, center 202–642 × 163–378 fits.
    - Themes: wave-fill contrast vs `--ui-surface` — light 8.64–13.0, dark 11.46–13.7, retro 9.2–12.08 (R1’s ~1.0 light-theme case is fixed; the actual core gradient is lighter/darker than the surface, so contrast is at least as good).
    - Unmount-mid-drag: after cancel + new job, `docked=false` at 2.6 s; after a tap + close, `docked=true` (P2 finding).
    - Console during all flows: only two pre-existing React Router warnings; no exceptions.
- Device/runtime: macOS, headless Chromium 159, synthetic touch via CDP. No real Android WebView, iOS, Quark/UC, or physical device.
- Not re-run by this pass: the full `pnpm test:web` / `pnpm build` / `pnpm verify:downloads`; the parent’s run reports 437/437, build OK and all verifier checks, and I re-ran the touched suites plus independent probes. Note that BALL-5 in that run is a false positive (P3 above).

## Residual Risk

- 未验证的平台或场景: real Android WebView / iOS / Quark/UC; forced-rotation (`#root` rotated 90°) drag coordinates with a live runtime; real-finger event coalescing; OS-level pointer interruption (only CDP touchCancel was simulated); notice/announcement popups were blocked in the probe profile.
- 外部依赖: SVG waves, CSS `color-mix`, the `translate` property and `translate3d(calc())` require modern engines (Chromium/Safari 16.2+); older WebViews would lose the wave fills or the dock positioning.
- Pre-existing residuals (not introduced by this PR): waves animate while a job is paused/failed/ready (only tone/alert distinguishes a stopped job); `will-change: transform` is permanent; a new job’s first render can be docked for one frame before the un-dock effect runs; with a fullscreen picture that fills the safe height there is no letterbox for `ballTopFor` to settle into, so the ball stays where released.
- 仍需人工确认: whether the P2 unmount-mid-drag trigger is reachable in the field (automatic ack paths exist: `apps/web/src/runtime/J2MEPlayer.jsx`, `apps/web/src/components/Stores.jsx`, `apps/web/src/direct-play.js`); the P3 side-switch behavior under real 「调整画面」 zoom/offset settings.

## Decision

- `fix_required`

The P2 stale-drag/unmount bug should go to a fixer (it is a deterministic, reproducible regression from the R1 timer guard and a one-line cleanup fix); the two P3s should be recorded/fixed in the same round if cheap. Re-review after the fix starts a new cold R3 per `docs/review-matrix.md`.
