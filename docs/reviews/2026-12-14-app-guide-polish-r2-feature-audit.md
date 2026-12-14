# Review Report

## Context

- PR: #149 (`fix/app-guide-polish`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `fed1af2fe72f636dd93a6425b9964164938de1c7`
- Reviewer model: `claude-code-agent (Claude)` (runtime `deepseek/deepseek-v4.1-flash`; provider not surfaced by the runtime)
- Reasoning: default
- Context budget: ≤300k tokens
- Review round: `R2`
- Review pass: `feature-audit`

## Findings

### [P3] Lobby card close glyph is not centered in its 44×44 target — `apps/web/src/mobile-ui.css:1886-1898`, `apps/web/src/components/AppDownloadGuide.jsx:63-67`

Trigger -> open the lobby card at 390×844 or 320×568 and look at / press the top-right ×.

Call path -> `AppDownloadGuide.jsx:63-67` places the close `<Button>` directly inside `.appGuideHead` instead of the old `.appGuideActions`. The origin/main rule that padded action buttons (`padding-inline: 12px`, origin `mobile-ui.css:1859`) now only exists as `.appGuidePill .appGuideActions .adm-button` (`mobile-ui.css:1885`), so the card close keeps only antd's `.adm-button.adm-button-small { padding: 3px 0 }` (specificity 0,2,0 beats `.appGuideClose { padding: 0 }` at `:1893`). antd wraps the icon in a plain `<span>` (`apps/web/node_modules/antd-mobile/es/components/button/button.js:69`), and the UnoCSS reset makes `svg` `display: block` (`apps/web/node_modules/@unocss/reset/tailwind.css:363-368`), so `text-align: center` cannot center the block-level SVG inside the 44px content box.

Incorrect result -> at 390px the close border box is x=329..373 (44px) but the 15px SVG is x=329..344; glyph center 336.5 vs box center 351, a 14.5px left offset (same 14.5px offset at 320px). The visible × is painted against the left edge of its hit target: the target extends 7.5px left of the glyph center and 36.5px right. The circular press overlay is centered on the box, not the glyph. The X remains inside the card, does not overlap the title, and a tap on the glyph closes the card, so this is a polish/hit-area asymmetry, not a functional failure. It is introduced by this PR's R1 markup restructure (`6fb368b`), not by `origin/main`: origin/main's close was inside `.appGuideActions` and received `padding-inline: 12px`, and the current pill close with the same padding measures only −3.5px offset. `fed1af2` kept the left alignment and moved the glyph 2px left while enlarging the box (R1 icon center 338.5, R2 336.5).

Affected scenario -> lobby card close on all three themes and both tested widths; the pill close is nearly centered and unaffected.

Fix: center the icon inside the existing 44px box, keeping the R2 size and margin, e.g. `.appGuideClose { display: flex; align-items: center; justify-content: center }` or `.appGuideClose > span { display: flex; align-items: center; justify-content: center }`. A runtime experiment confirmed `display:flex` on the close moves the glyph center to exactly 351 (offset 0); restoring `padding-inline: 12px` gives −2.5px. Re-check the 44×44 target and title separation after the change.

## Checked and passed

- R1 P3 press overlay: computed `--border-radius` and `::before` radius are `14px` on the card download and `999px` on the close; forced `:active` shows the antd overlay opacity `0.08` with the matching radius at 390px and 320px.
- R1 P3 close target: card and pill close are `44×44` (including `min-width`/`min-height`) at 390px and 320px, in all three themes. The card box stays inside the card and does not overlap the title (title right 319 vs close left 329 at 390; 251 vs 261 at 320).
- R1 P3 pill-flex assertion: `apps/web/src/app-guide-style.test.js:34` passes; the real pill and DOM-built pill both measure `display:flex`, `flex-direction:row`, `flex-wrap:nowrap`, height 60, and child-center Y delta ≈0.01px at 390px and 320px.
- Lobby card layout: 390px card 366×142.69, bottom 760 vs tab-bar top 771 (11px gap); 320px card 296px wide, bottom 484 vs tab top 495 (11px gap); `document.scrollWidth == innerWidth`; tab centers are not covered by the guide. All eight `GUIDE_REASONS` title/body combinations were injected at both widths: no close/title overlap, no horizontal overflow, card fully in viewport; a two-line title at 320px also passes.
- Download CTA: 340×46 at 390 / 274×46 at 320, full card width; accent fill and ink in dark/light/retro with contrast 10.04 / 6.05 / 7.78; press radius 14px. Click stub received `https://github.com/Chao-qin/bawanggame/releases/latest/download/xiaochao-bawang.apk`, `_blank`, `noopener`; card hid and reappeared after reload.
- In-game pill: a real player was mounted (`#/play/flash/sample-game.swf?...&src=bundled`, `flashView:true`, `ruffle:1`). Pill appeared at 7s, measured 360×60 at top 64; one row; “装 App” accent fill; close 44×44 with 999px radius; container `pointer-events:none`, actions `auto`; a background hit passed through to `flashRuffleHost`; it auto-hid within 12s. After seeing the lobby card in the same open, entering a game produced no pill after 9s while the player mounted.
- DOM-built pill (same classes, cloned from the real card) at 390 and 320: 360×60 / 300×60, one row, no overflow; accent fill and close size 44×44 in dark/light/retro.
- Reduced motion: card and pill computed animation duration `1e-05s` (0.01ms) under `prefers-reduced-motion: reduce`.
- Themes: card screenshots and computed palette verified for dark/light/retro; close color contrast against surface 8.31 / 6.53 / 8.14.
- No console errors or uncaught exceptions were observed.

No P0/P1/P2 findings. The three R1 P3 fixes are functionally verified; the only new runtime issue is the P3 above, which is not introduced by `fed1af2`'s CSS values but remains from the PR's earlier markup move.

## Verification

- Commands:
  - `git rev-parse HEAD` -> `fed1af2...`; `git rev-parse origin/main` -> `2e3ffa1...`
  - `git diff --stat origin/main...HEAD` -> 6 files, +294/−26; `git diff --name-status` -> changeset, guide test, component, stylesheet, and the two R1 review reports; no `dist/`, `public/`, APK, or other generated artifacts.
  - `git diff --check origin/main...HEAD` -> exit 0.
  - `node --test apps/web/src/app-guide-style.test.js` -> 2 tests, 2 pass.
  - `pnpm test:web` -> 439 tests, 439 pass, 0 fail.
  - `pnpm --filter @xiaochao/web exec vite build --outDir /tmp/xc-r2-audit/dist --emptyOutDir` -> built in 18.24s. The built stylesheet `/tmp/xc-r2-audit/dist/assets/index-BIEotbXx.css` contains `--border-radius: 999px` on `.appGuideClose`, `--border-radius: 14px` on `.appGuideCard .appGuideDownload.adm-button`, and the guide rules after antd's button rules.
  - CDP probes at `http://127.0.0.1:5187` with scripts `/tmp/xc-r2-audit/probe.mjs`, `/tmp/xc-r2-audit/probe-long.mjs`, `/tmp/xc-r2-audit/probe-flow.mjs`, `/tmp/xc-r2-audit/probe-close.mjs`; screenshots in `/tmp/xc-r2-audit/shots/`.
- Device/runtime: macOS Darwin 25.5.0; Node v22.22.0; headless Chrome 159 via CDP with 390×844 and 320×568 mobile/touch emulation; Vite dev server at `127.0.0.1:5187`. No Android, iOS, WebView, or real-device runtime was used.
- Result: R1 fixes verified in a browser; one P3 visual/hit-area issue recorded; no P0/P1/P2.

## Residual Risk

- 未验证的平台或场景: Android WebView/APK, iOS Safari/PWA, and real devices were not run. Embedded/standalone hiding and the direct-play-gate pill were unchanged from R1 and not re-run. Landscape, safe-area insets, 280px width, and desktop (≥768px, header tabs) layouts were not re-rendered. The download opens an external GitHub Releases URL; offline, popup-blocked, and external-page failure behavior were not exercised (the click was stubbed to verify arguments).
- 外部依赖: the fixes rely on antd-mobile 5.43's button DOM (`<span>` wrapper), its `--border-radius` variable, and the `::before` press overlay; a future antd upgrade could invalidate them. The close centering issue also depends on the UnoCSS reset making `svg` block-level. `color-mix()` remains an existing baseline dependency.
- Pre-existing, not introduced by this PR: guide buttons still sit outside the `.appShell` focus-visible rule (`mobile-ui.css:461`), so keyboard focus has no visible ring. The pill's primary “装 App” keeps antd's 4px radius inside the 999px pill. The update-notice modal layers above the guide (observed z-index 1000 vs 95) and can cover it until dismissed; this overlay behavior predates the PR.
- Related P3s from the R2 diff pass remain open and are not re-counted here: the contract test's first-textual-match CSS block parser and the absence of assertions for the new `14px`/`999px` radii and 44px close size (`docs/reviews/2026-12-14-app-guide-polish-r2-diff.md`). They do not affect current runtime behavior.
- 仍需人工确认: whether the card close glyph should be centered (recommended, offset 0) or the current left inset is an intentional design choice. The R2 diff report's static claim that the icon centers is contradicted by runtime measurement; this report uses the measured values.
- `git status --short` shows only the other pass's untracked R2 diff report; this review pass wrote no files under the repository. Browser probes and the build output are under `/tmp`.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable: no P2 findings in this round.

## Decision

- `pass`
