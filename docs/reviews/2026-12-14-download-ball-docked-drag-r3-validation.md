# Review Report

## Context

- PR: #145 (`fix/download-ball-docked-drag`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `a41f91f26f7f6f8b5f4096f51a44bbeb15efdc47`
- Reviewer model: `claude-code-agent (Claude)` (runtime reports model label `deepseek-v4.1-flash`)
- Reasoning: default (not surfaced by runtime)
- Context budget: under 300k tokens
- Review round: `R3`
- Review pass: `validation`

## Findings

### [P3] BALL-6 still compares raw fill contrast, not the composited wave layers — `apps/web/verify-downloads.mjs:503-535`, `apps/web/src/mobile-ui.css:1479,1492,1499` (carried from R2)

Trigger -> a future change lowers the wave layer `opacity` (currently 0.6/0.5/0.45); the check would still pass.

Call path -> `waveContrast` reads `getComputedStyle(path).fill` and compares it with `--ui-surface`; the rendered bands are those fills blended over the core gradient at the layer opacity.

Incorrect result -> the reported 13.004 (light) / 13.738 (dark) are raw fill contrasts; the single-band composited contrast is lower. It cannot detect an opacity regression, but the current overlapping bands are visually adequate and this is verification quality, not a functional defect.

Affected -> contrast acceptance evidence only. No product behavior impacted.

Fix -> composite the fill over the actual core background using the layer opacity (or sample rendered pixels) before comparing.

All R2 P2/P3 findings are otherwise resolved and re-verified:
- R2 diff P2 (first move into the picture overwrote the direct drag write): fixed by the dependency-free `useLayoutEffect` (`apps/web/src/DownloadTray.jsx:423-430`), reproduced cleanly at 0 px error.
- R2 feature-audit P2 (stale `drag.current` on unmount): fixed by the `visible.length` cleanup (`apps/web/src/DownloadTray.jsx:364-371`); BALL-7 plus an independent unmount flow pass.
- R2 feature-audit P3 (midline crossing re-applied avoidance): fixed by the same layout effect; independent narrowed-screen probe measured 0.000015 px error while held.
- R2 feature-audit P3 (BALL-5 vacuous): fixed by the side-aware `releaseGrip` check (`apps/web/verify-downloads.mjs:584-590`) and the new dragging assertion BALL-5a (`:605`); the drag is now real (`dragging:true`, `docked:false`, center 400).

## Verification

- Commands and results:
  - `git diff --check origin/main...HEAD` → clean; `git status --short` → empty (0 tracked/untracked entries after all runs).
  - `pnpm test:web` → `1..437`, tests 437, pass 437, fail 0 (`duration_ms` 3063.7).
  - `pnpm build` → Vite success, `✓ built in 18.07s`; only the pre-existing >500 kB chunk warning. Output git-ignored at `apps/web/dist/` and `public/`.
  - `VERIFY_BASE_URL=http://127.0.0.1:5184/ node apps/web/verify-downloads.mjs` → 2 consecutive runs, each `all checks passed` (31 PASS lines), second run `real 32.84s`. BALL results both runs:
    - BALL-1a PASS (out before 2 s); BALL-1 PASS (`visibleWidth` 28, right half).
    - BALL-1b PASS: `layers:3`, `waveHits:55`, `icon:false`, `glyph:false`, `wavesInside`/`wavesAnimated:true`, badge "2", visible `[362,390]`.
    - BALL-1d PASS: `samples` 49/50, `max` = `p95` = 0.0000152587890625 px.
    - BALL-1c PASS: left visible `[0,28]`, `waveHits:56`, `layers:3`, badge "2".
    - BALL-6 PASS: light best 13.004, dark best 13.738 (with the P3 caveat above).
    - BALL-2 PASS (opens center, undocks); BALL-3 PASS (re-docks after 2 s); BALL-4 PASS (center 186 vs screen 220-640, outside).
    - BALL-5a PASS: `dragging:true`, `docked:false`, center 400, finger 400, `inside:true`, `error:0`.
    - BALL-5 PASS: settles at center 180, `outside:true`.
    - BALL-7 PASS: `docked:true` after the unmount-mid-drag sequence.
    - All DOWN/BACKDROP/RECOVER/BOOT checks also PASS in both runs.
  - Independent CDP harness `/tmp/r3-verify.mjs` (own headless Chrome on private port 9488, own slow file server, own profile, 390×844 dsf2, touch emulation) → `8/8 passed`, console errors `[]`:
    - R3-A letterbox→synthetic `#display` (top 220 / bottom 640): start docked at center 126.6, drag to y=400, held 250 ms → center 400, `error:0`, `inside:true`, `data-dragging:true`, `docked:false`.
    - R3-A2 transitions off during drag: `transition-duration: 0s`, `transition-property: none`.
    - R3-A3 release over picture: settles center 180, `outside:true`.
    - R3-B narrowed screen (left 0 / right 200 / top 220 / bottom 640): started right at 506.4, dragged to y=514.4, crossed midline to x=100 at the same y, side flipped to `left`, center stayed 514.4000244140625 while held (error 0.0000153 px, inside the picture); no avoidance jump to 180.
    - R3-C unmount mid-drag: `draggedBeforeCancel:true` (cancel last job, touchCancel, start new job) → `docked:true` at 2.6 s.
    - R3-W waves unchanged: 3 layers, `downloadBallWaveMove`, durations 3.2/4.4/2.6 s, `currentTime` advanced 949.9→1166.6 ms.
    - R3-RM `prefers-reduced-motion: reduce`: `matchMedia` true, each layer `animation-duration: 1e-05s`, iteration `1`, `getAnimations()` empty immediately and 300 ms later.
    - R3-CONSOLE: no exceptions, console errors/asserts, or log errors.
- Device/runtime: macOS Darwin 25.5.0, headless Google Chrome 159.0.8154.59, 390×844 CSS px at deviceScaleFactor 2, CDP touch emulation. Dev server on 5184 confirmed fresh from this worktree; `/config/localjars.js` returned 200 (no restart needed).
- Verifier note: the suite now takes ~33 s and includes BALL-5a and BALL-7; neither run flaked.

## Residual Risk

- Unverified platforms/scenarios: no real Android/WebView, iOS, Quark/UC device; no real-finger event coalescing or OS-level pointer interruption (only CDP touchCancel); no forced-rotation drag with a live runtime; no safe-area/notch inset, app-driven theme switch, or real-device FPS/jank measurement.
- External dependencies: wave fills use CSS `color-mix(in srgb, ...)`, the `translate` longhand, and `translate3d(0, calc(...), 0)`; older WebViews remain unverified with no fallback exercised.
- Still needs human confirmation: emulator avoidance was tested with a synthetic `#display` rect, not the real runtime picture; notices were blocked/suppressed so ball layering over dialogs was not exercised; the download queue is serial, so only one job is downloading at a time.
- Carried P3 above (BALL-6 composited contrast) is recorded and non-blocking.
- Build output is git-ignored and was not committed; the worktree has no tracked changes.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable (no unresolved P2).

## Decision

- `pass`
