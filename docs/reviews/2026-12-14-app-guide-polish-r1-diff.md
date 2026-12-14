# Review Report

## Context

- PR: #149 (`fix/app-guide-polish`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `6fb368bf3f3d7dc019a34956df690ea393ffe1fc`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-app-guide-polish`
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: default (not explicitly configured)
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `diff`

## Findings

### [P3] Press overlay keeps the library's 4px radius while the button is drawn rounded — `apps/web/src/mobile-ui.css:1886`, `:1888`

Trigger: the user presses the lobby card's `下载 App` button or any guide close button on a touch device.

Call path: `:active` → antd-mobile 5.43 `.adm-button:active::before { opacity: .08 }` → `::before` paints with `border-radius: var(--border-radius)` (`apps/web/node_modules/antd-mobile/es/components/button/button.css:30-45`). The new rules set the `border-radius` property directly (`999px` at `:1886`, `14px` at `:1888`) but leave `--border-radius` at the library fallback (`4px`) because the app-shell rule that sets it (`.appShell ... .adm-button`, `mobile-ui.css:450-453`) does not cover the guide.

Incorrect result: during press, the 8%-opacity black overlay has 4px corners and paints outside the button's 14px / 999px rounded shape, producing faint square corner nubs on the download button and a rounded-square press flash on the circular close button. Normal (unpressed) rendering is correct.

Affected scenario: lobby card download button and both close buttons, all three themes, touch/mouse press states.

Fix: set the custom property the library reads, as the rest of the repo does (`mobile-ui.css:451`, `runtime-sheet.css:57`, `page-bar.css:46`): `--border-radius: 14px` on `.appGuideCard .appGuideDownload` and `--border-radius: 999px` on `.appGuideClose` (keep or drop the direct `border-radius` accordingly).

### [P3] Card close target shrank from 44x44 to 40x40, below the repo's 44px control size — `apps/web/src/mobile-ui.css:1886`

Trigger: tapping the close button on the lobby card on a phone.

Call path: the card's close is no longer inside `.appGuideActions`, so the old `.appGuideActions .adm-button { min-width: 44px; min-height: 44px }` rule (now scoped to the pill at `mobile-ui.css:1885`) no longer reaches it; `.appGuideClose` sets `width: 40px; height: 40px` at `:1886`, while `.appGuidePill .appGuideClose` still restores `44x44` at `:1887`.

Incorrect result: the card's dismiss target is reduced to 40x40, below the project's `--ui-control-size: 44px` (`mobile-ui.css:3`) and below the pre-change 44x44 target. It still clears WCAG 2.2 AA (24x24), so this is a low-risk regression, not a functional failure.

Affected scenario: lobby card on touch devices; the control most likely to be tapped by accident next to the primary CTA.

Fix: keep a 44x44 hit area (e.g., `width: 44px; height: 44px; min-width: 44px; min-height: 44px`) and use the existing negative margin / zero padding to preserve the compact visual, or add `min-width/min-height: 44px` to the close rule.

### [P3] New contract test is coupled to raw CSS/JSX formatting and first-textual-match parsing — `apps/web/src/app-guide-style.test.js:7-13`, `:29`

Trigger: a future behavior-preserving edit of `mobile-ui.css` (rule reordering, formatter change, an additional `.appGuideCard` rule inserted earlier) or of `AppDownloadGuide.jsx` attribute formatting/order.

Call path: `block()` finds the first textual occurrence of the selector and slices to the first `}` (`:7-13`); `mobile-ui.css` already contains two `.appGuideCard` blocks (the main rule at `:1817` and the media override at `:1835`) and more may be added. The JSX assertion at `:29` matches the exact attribute sequence `<Button block color="primary" className="appGuideDownload"`.

Incorrect result: the test can assert against the wrong block or fail on an equivalent refactor, producing a false pass or false failure. Runtime behavior is unaffected.

Affected scenario: CI/maintenance of the guide contract; no user-facing impact.

Fix: match a block by selector-at-rule-start with a brace-balanced scan (or a small CSS tokenizer) instead of `indexOf` + first `}`, and assert on parsed JSX/rendered structure or a looser attribute-presence regex rather than exact source text.

## Verification

- Commands:
  - `git diff --stat origin/main...HEAD` -> 4 files, +116/-26.
  - `git diff --name-status origin/main...HEAD` -> only `.changeset/app-guide-polish.md`, `apps/web/src/app-guide-style.test.js`, `apps/web/src/components/AppDownloadGuide.jsx`, `apps/web/src/mobile-ui.css`; no `dist`, `public`, APK, or other generated artifacts.
  - `git diff --check origin/main...HEAD` -> clean (exit 0).
  - `node --test apps/web/src/app-guide-style.test.js` -> 2 tests, 2 pass.
  - `pnpm test:web` -> 439 tests, 439 pass, 0 fail.
  - Inspected the git-ignored built stylesheet `apps/web/dist/assets/index-C0FCVwDZ.css`: the new `.appGuide`/`.appGuideCard`/`.appGuideHead` rules are emitted after antd-mobile's `.adm-button` rules, so the cascade order is as intended; the minifier preserves the `:not(...)` selector lists.
  - Inspected `apps/web/node_modules/antd-mobile/es/components/button/button.css` (5.43.0) for `--background-color`/`--text-color`/`--border-radius` and `::before` behavior.
  - Inspected `apps/web/src/mobile-ui.css:26-97` palettes and `apps/web/src/theme.test.js:109-119`, which already assert `accent-ink` on `accent` meets AA.
  - Inspected `apps/web/verify-direct-links.mjs:193-204,242-277`: its selectors (`appGuideCard .appGuideCopy strong`, `appGuideCard .appGuideClose`, `appGuidePill`, `appGuide` hit test) all still match the new markup; no verification script references removed classes.
- Device/runtime: macOS, Node v22.22.0. No browser or real-device runtime was executed in this read-only diff pass.
- Result: no P0/P1/P2 findings introduced by the diff; three P3 findings recorded. Tests and diff-scope checks pass.

## Residual Risk

- 未验证的平台或场景: actual rendering in light/dark/retro, 390x844 and narrower (320/280px), landscape/safe-area layout, and press-state visuals on touch devices. These rely on the implementer's CDP measurements (CTA rgb(11,111,100), contrast 6.05/10.04/7.78, card 366x142.7 with bottom 760 vs tab top 771) and were not independently reproduced in this pass.
- 未验证的平台或场景: Android WebView and real-device behavior. Note the guide is intentionally hidden in the embedded app (`isEmbeddedHost`), so this is primarily a browser/PWA surface.
- 外部依赖: antd-mobile 5.43 button `::before` press overlay (the P3 radius mismatch); `color-mix()` is newly introduced in the card styling but the project already relies on it broadly (`mobile-ui.css:688,726,772,...`), so this is not a new compatibility class.
- Pre-existing, not introduced by this diff: guide buttons sit outside the `.appShell` focus-visible rule (`mobile-ui.css:461`), so keyboard focus on the new primary button and close has no visible ring. The diff could have added one while touching these controls.
- Root-cause note: the existing cascade already maps `--adm-color-primary`/`--adm-color-text-light-solid` to `--ui-accent`/`--ui-accent-ink` on `body, :root:root` (`mobile-ui.css:149-164`), and antd fills non-default buttons from those variables; the claim that the old button rendered white-on-near-white could not be independently reproduced without the pre-fix runtime. The added explicit rule guarantees the intended color and has no adverse effect, but the explanatory comment at `app-guide-style.test.js:18-19` should be revisited if a different root cause is later identified.
- 仍需人工确认: whether the 40px card close target is an intentional design tradeoff or should be restored to 44px.
- `apps/web/dist/` and `public/` are git-ignored and were not part of the diff.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable: no P2 findings in this round.

## Decision

- `pass`
