# Review Report

## Context

- PR: #149 (`fix/app-guide-polish`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `14e1d0bb7a29c50a8ca652a0543dd4a1aeb60b33`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-app-guide-polish`
- Reviewer model: `claude-code-agent (Claude)` (runtime `deepseek/deepseek-v4.1-flash`)
- Reasoning: default
- Context budget: <=300k tokens
- Review round: `R3` (final allowed round; no R4 proposed)
- Review pass: `feature-audit`
- Scope: whole PR `origin/main...HEAD`, with `14e1d0b` inspected first as the R3 fix commit; browser probes against the worktree Vite server at `http://127.0.0.1:5187`.

## Findings

No P0/P1/P2 findings. The R2 feature-audit P3 (close glyph 14.5px left of its 44x44 hit-box center) is resolved by `14e1d0b`; verified in the running page (details below). Two non-blocking P3 regression-guard gaps remain.

### [P3] Contract test does not lock the guide CSS behavior fixed in R2/R3 — `apps/web/src/app-guide-style.test.js:26-35`, `apps/web/src/mobile-ui.css:1886-1894`, `:1897-1898`, `:1903`

Trigger: a later behavior-preserving refactor removes `display:flex` / `align-items:center` / `justify-content:center` from `.appGuideClose`, drops its 44px `width/height/min-width/min-height`, or removes the `--border-radius` custom properties on the close and download.

Call path: `pnpm test:web` runs the only guide contract test. It asserts the primary-button fill (`:20-23`), card grid (`:30-31`), `.appGuideHead` flex (`:32`), and `.appGuidePill` flex (`:34`), but never `.appGuideClose`'s centering, its 44px hit size, or the `999px`/`14px` press-overlay radii.

Incorrect result: the glyph can silently return to the measured -14.5px left offset, the close target can return to 40x40, or press overlays can revert to the library's 4px corners while the suite stays green.

Affected scenario: lobby card and in-game pill close/CTA polish on touch devices. Regression-guard gap only; no current runtime defect.

Fix: add declarations to the contract test, e.g. `assert.equal(declaration(close, 'display'), 'flex')`, `align-items:center`, `justify-content:center`, `min-width/min-height:44px`, `--border-radius:999px` on `.appGuideClose`, and `--border-radius:14px` on `.appGuideCard .appGuideDownload.adm-button`. Optional, non-blocking.

### [P3] CSS block resolver still uses first textual selector match — `apps/web/src/app-guide-style.test.js:7-13`, `:30-34`

Carried from the R2/R3 diff passes; unchanged by `14e1d0b`.

Trigger: a future edit inserts an earlier rule whose selector text contains `.appGuidePill` / `.appGuideCard` (a grouped utility, reduced-motion override, or a moved media block), or reformats the matching JSX attributes.

Call path: `block(css, selector)` -> `css.indexOf(selector)` -> first `{` -> first `}`. `.appGuidePill` already occurs at `mobile-ui.css:1838, 1867, 1885, 1902, 1907, 1913` and `.appGuideCard` at `:1817, 1881, 1882, 1903, 1905, 1911`; resolution is correct today only because the asserted rules are authored first.

Incorrect result: false pass (reads a different block containing the property) or false failure (reads a block without it). Runtime behavior is unaffected.

Affected scenario: CI/maintenance of the guide contract.

Fix: resolve the selector at rule start and match braces (small scanner or CSS parser) instead of `indexOf` + first `}`. Optional, non-blocking.

### R2 feature-audit P3 re-check

- Glyph centering: resolved. All six theme x viewport cases measure glyph center delta `dx=0.00`, `dy=0.00` (requirement <=1px). Simulating the pre-fix state in the same DOM (`display:inline-block`) reproduces `glyphDx=-14.5`, exactly the R2 finding, while the card rect is byte-identical, proving the flex change is the cause of the fix and that it does not move the card.
- Hit target: `44x44` border box and computed `min-width/min-height:44px` in every case, including the pill (`44x44`, inside the pill).
- Title separation: `copyToClose = titleToClose = 10px`; `closeOverlapsTitle=false`; `closeInsideCard=true` at 390 and 320 in dark/light/retro.
- Card geometry: 390px -> `366 x 142.69`, `bottom=760`, `left=12` (matches R2); 320px -> `296` wide, `bottom=484`, `left=12` (matches R2). Retro-320 shows `height=156.19` because the random reason title wrapped to two lines; the same-state pre-fix simulation is also `156.19`, so this is content variance, not a regression.
- Press overlay: forced `:active` gives close `::before` `border-radius:999px` (circular) and download `::before` `14px`, both at antd's `opacity:0.08`.
- Pill: real player route (`#/play/flash/sample-game.swf?tab=flash&name=Star%20Catcher&src=bundled`) produced a `360x60` pill at `top=64`; `display:flex`, `flex-direction:row`, `flex-wrap:nowrap`; child center Y delta `0.01px`; close `44x44`, glyph `dx=dy=0`, overlay radius `999px`; container `pointer-events:none`, actions `auto`.
- Reduced motion: `animation-duration:1e-05s` (0.01ms) under `prefers-reduced-motion: reduce`.
- Behavior: close click hides card/pill; download stub received `["https://github.com/Chao-qin/bawanggame/releases/latest/download/xiaochao-bawang.apk","_blank","noopener"]` and the card hid. No `Runtime.exceptionThrown` or `console.error` events during the whole run.

## Verification

- Commands and results:
  - `git rev-parse HEAD` -> `14e1d0b...`; `git rev-parse origin/main` -> `2e3ffa1...`; worktree clean except the other pass's untracked R3 diff report.
  - `git diff --check 2e3ffa1..14e1d0b` -> exit 0.
  - `git diff --name-status 2e3ffa1..14e1d0b` -> 8 files: changeset, guide test, component, stylesheet, and 4 review reports; no `dist/`, `public/`, APK, or other generated artifacts.
  - `node --test apps/web/src/app-guide-style.test.js` -> 2 tests, 2 pass.
  - `pnpm test:web` -> 439 tests, 439 pass, 0 fail.
- Device/runtime: macOS Darwin 25.5.0; Node v22.22.0; headless Chrome via CDP with 390x844 and 320x568 mobile/touch emulation, dark/light/retro themes. Dev server is the worktree Vite instance, serving the current HEAD.
- Browser evidence:
  - Probe: `/tmp/xc-r3-audit/probe.mjs`
  - Raw result: `/tmp/xc-r3-audit/probe-result.json`
  - Screenshots: `/tmp/xc-r3-audit/shots/{dark,light,retro}-{390x844,320x568}.png` and `/tmp/xc-r3-audit/shots/pill-dark-390.png` (pill screenshot is taken after the close-click behavior test, so the pill itself is hidden in the image; the pill measurements above are the evidence).
- Result: R2 P3 fixed and independently reproduced in a browser at both required viewports and all three themes; reduced-motion, close, and download behavior unchanged; no new runtime issue. P3s are test-maintenance only.

## Residual Risk

- 未验证的平台或场景: Android WebView/APK, iOS Safari/PWA, and real devices were not run. The close/Pill now use `display:flex` on an antd `<button>`; modern Blink/WebKit support it, but WebKit was not exercised in this pass. The guide is intentionally hidden in the embedded app (`isEmbeddedHost`), so this is primarily a browser/PWA surface.
- 未验证的平台或场景: landscape, safe-area insets, 280px width, and desktop (>=768px, header tabs) layouts were not re-rendered; verification covers 390x844 and 320x568 on Chrome.
- 外部依赖: centering and press styling rely on antd-mobile 5.43's `<span>` button wrapper, its `--border-radius` variable, its `::before` overlay, and the UnoCSS reset making `svg` block-level. A future antd/reset upgrade could invalidate these; the P3 test gaps would not catch a library-side change.
- Pre-existing, not introduced here: `.adm-button.adm-button-small`'s `padding-top/bottom:3px` and font-size override `.appGuideClose`'s values (symmetric, content still centered); guide buttons remain outside the `.appShell` focus-visible rule, so keyboard focus has no visible ring.
- 仍需人工确认: none functionally. The design choice is now centered, matching the recommended offset 0; the remaining two P3s are regression-guard hardening.
- `color-mix()` in the card styling remains an existing baseline dependency (used broadly elsewhere in `mobile-ui.css`).
- This pass wrote no tracked files. The only untracked worktree file is the other pass's `docs/reviews/2026-12-14-app-guide-polish-r3-diff.md`; probes and screenshots live under `/tmp`.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable: no P2 findings.

## Decision

- `pass`
