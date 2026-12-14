# Review Report

## Context

- PR: #149 (`fix/app-guide-polish`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `fed1af2fe72f636dd93a6425b9964164938de1c7`
- Reviewer model: `claude-code-agent (Claude)` (runtime `deepseek/deepseek-v4.1-flash`; provider not surfaced by the runtime)
- Reasoning: default (not explicitly configured)
- Context budget: ≤300k tokens
- Review round: `R2`
- Review pass: `diff`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-app-guide-polish`
- Scope: whole PR `origin/main...HEAD`, with `fed1af2` inspected first as the R1 fix commit.

## Findings

### [P3] Contract test still resolves CSS blocks by first textual match — `apps/web/src/app-guide-style.test.js:7-13`, `:30-34`

Trigger: a future behavior-preserving edit to `mobile-ui.css` inserts an earlier rule whose selector text contains `.appGuidePill` or `.appGuideCard` before the main rule (e.g. a grouped utility rule, a reduced-motion override, or a media block moved above line 1817/1838), or reformats the JSX attributes.

Call path: `block(css, selector)` → `css.indexOf(selector)` → first `{` after it → first `}` (`app-guide-style.test.js:7-13`). The new assertion at `:34` calls `block(..., '.appGuidePill')`, and `.appGuidePill` already occurs at `mobile-ui.css:1838, 1867, 1884-1885, 1899, 1904, 1910`; it currently resolves to the main rule only because 1838 is authored first.

Incorrect result: the assertion can read a different block and false-pass (e.g. an earlier `.appGuidePill .appGuideIcon { display:flex }` would satisfy `display:flex`) or false-fail (block lacks `display`). Runtime behavior is unaffected, but the regression guard can silently stop guarding.

Affected scenario: CI/maintenance of the guide contract. This is the second half of the R1 diff P3 that `fed1af2` did not address — R1's `Fix` explicitly asked for a brace-balanced/rule-start block lookup.

Fix: locate the selector at a rule start and match braces (small scanner or CSS parser) instead of `indexOf` + first `}`; keep the new pill assertion.

### [P3] The two behavioral fixes in `fed1af2` are not locked by the contract test — `apps/web/src/app-guide-style.test.js:17-35`, `apps/web/src/mobile-ui.css:1886-1900`

Trigger: a later refactor removes `--border-radius` from `mobile-ui.css:1894`/`:1900` or drops `min-width`/`min-height:44px` from `:1890-1891`.

Call path: `pnpm test:web` runs the only guide contract test, which asserts primary-button fill (`:20-23`), card grid, head flex, and pill flex (`:30-34`) but never the press-radius custom property or the close hit size.

Incorrect result: the R1 regressions (4px square press corners on the rounded buttons, 40×40 close target) can return with a green suite.

Affected scenario: card download/close press visuals and the card close hit target on touch devices; no current runtime defect.

Fix: add e.g. `assert.equal(declaration(block(read('./mobile-ui.css'), '.appGuideClose'), '--border-radius'), '999px')`, `assert.equal(declaration(block(read('./mobile-ui.css'), '.appGuideCard .appGuideDownload.adm-button'), '--border-radius'), '14px')`, and assertions for `min-width`/`min-height:44px` on `.appGuideClose`. Optional, non-blocking.

No P0/P1/P2 findings. The R1 P3s are resolved as follows: (a) press radius fixed, (b) close hit target fixed, (c) pill flex locked — the parser half of (c) remains as the first P3 above.

## Judgment on the specific R2 questions

- (a) `--border-radius` is read correctly on `::before` in all states. antd-mobile 5.43 `button.css` declares `--border-radius` on `.adm-button` (fallback `4px`) and `::before { border-radius: var(--border-radius) }`; custom properties inherit into the pseudo-element, so setting `--border-radius` on `.appGuideClose` (`mobile-ui.css:1894`) and `.appGuideCard .appGuideDownload.adm-button` (`:1900`) fixes both normal and `:active` overlay. The overlay only changes opacity per state; `--border-radius` is not reset by `:active`, `fill-none`, `small`, or `disabled`, and disabled hides the overlay. Cascade verified: antd rules precede the app rules (see Verification), so `--border-radius` on `.appGuideClose` (0,1,0, later) beats `.adm-button`'s (0,1,0); the download rule (0,3,0) wins regardless of order.
- (b) The 44×44 close box does not clip, overlap the title, or move the visual X. `.appGuideCard`/`.appGuideHead`/`.appGuide` have no `overflow` (only `.appGuideCopy strong`/`p` do, `mobile-ui.css:1869,1872`). With `padding:12px` and `margin:-8px -8px 0 0`, the border box sits 5px inside the card's outer top/right edge (3px at `padding:10px` in the ≤360px block, `:1908`); it stays inside the card and inside its 20px rounded corner. The circular press overlay (radius 22, center 27px / 25px from the corner) stays within the painted rounded region (corner arc boundary ≈8.3px along the diagonal). The visual X center is unchanged versus pre-fix: desktop `20+(12-6)=26` → now `22+(12-8)=26` relative to content; with the 1px border that is 27px from the outer edge both before and after (25px at ≤360), so no visual shift. No title overlap: `.appGuideClose` is `flex:none`, `.appGuideCopy` is `flex:1 1 auto; min-width:0` with a 10px gap, so the copy reflows (≈180px at 320px viewport) and the negative margin only consumes trailing/top space.
- (c) The new pill assertion is meaningful today: it resolves to the main `.appGuidePill` rule (`mobile-ui.css:1838-1854`) and checks `display:flex`; a removal of that declaration fails the test. Its robustness against future rule insertion remains limited (first P3).

## Verification

- Commands:
  - `git show fed1af2` and `git diff origin/main...HEAD` — fix commit changes only `apps/web/src/app-guide-style.test.js` (+2), `apps/web/src/mobile-ui.css` (+15/-3), plus the two R1 report files.
  - `git diff --stat origin/main...HEAD` → 6 files, +294/−26; `git diff --name-status` → only `.changeset/app-guide-polish.md`, the test, the component, the stylesheet, and `docs/reviews/2026-12-14-app-guide-polish-r1-{diff,feature-audit}.md`; no `dist/`, `public/`, APK, or other generated artifacts.
  - `git diff --check origin/main...HEAD` → exit 0.
  - `node --test apps/web/src/app-guide-style.test.js` → 2 tests, 2 pass.
  - `pnpm test:web` → 439 tests, 439 pass, 0 fail (same count as R1).
  - Read `apps/web/node_modules/antd-mobile/es/components/button/button.css` → `--border-radius` (default 4px) and `::before { border-radius: var(--border-radius) }`; overlay is opacity-only per state.
  - Read `apps/web/src/main.jsx:2,8` → `antd-mobile` (which imports `es/global/global.css` via `es/index.js:1`) is imported before `./mobile-ui.css`, so app rules are later in both dev and build.
  - Inspected the local build `apps/web/dist/assets/index-BIEotbXx.css` (mtime 17:22:56, one second before `fed1af2`): antd `.adm-button` at byte ≈5587, `.appGuideClose`/download rules at ≈104797/105025; built output contains `--border-radius:999px` and `--border-radius:14px`. `dist/` is git-ignored and not in the diff.
  - Static geometry/flex arithmetic for the close box at desktop `padding:12px` and the `@media (max-width:360px)` `padding:10px`; verified no `overflow` on `.appGuide`, `.appGuideCard`, or `.appGuideHead`.
- Device/runtime: macOS Darwin 25.5.0, Node v22.22.0, pnpm 10.20.0. No browser/CDP runtime was executed in this read-only diff pass.
- Result: R2 fixes are correct and complete for (a) and (b), and the added pill assertion is meaningful; no P0-P2 and no regression found. Two P3 test-maintenance findings recorded.

## Residual Risk

- 未验证的平台或场景: press-state rendering (`::before` radius) and the negative-margin close geometry were verified statically (CSS cascade plus geometry), not reproduced in a browser. Light/dark/retro themes, 390×844, 320px and 280px layouts, and landscape/safe-area were not re-rendered in this pass; R1 screenshots and CDP measurements were not re-run.
- 未验证的平台或场景: Android WebView / real device. The guide is intentionally hidden in the embedded app (`isEmbeddedHost`), so this is mainly a browser/PWA surface.
- 外部依赖: the `::before` fix relies on antd-mobile `5.43.0`'s button implementation (pinned in `apps/web/package.json`); a future antd upgrade that renames `--border-radius` or changes `::before` would silently invalidate the fix. The test additions proposed in the second P3 would not catch a library-side change either.
- 仍需人工确认: whether the card close should visually align with the title line rather than the icon center; this was already the case before R2 and is unchanged (center preserved), so no regression, but it remains a design choice.
- Pre-existing, not introduced here: `.adm-button.adm-button-small` sets `padding-top/bottom:3px` (specificity 0,2,0) over `.appGuideClose { padding:0 }` (0,1,0); the 15px icon still centers in the 44px box, and this predates the PR.
- `apps/web/dist/` and `public/` are git-ignored and were not part of the diff.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable: no P2 findings.

## Decision

- `pass`
