# Review Report

## Context

- PR: #149 (`fix/app-guide-polish`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `14e1d0bb7a29c50a8ca652a0543dd4a1aeb60b33`
- Reviewer model: `claude-code-agent (Claude)` (runtime `deepseek/deepseek-v4.1-flash`; provider not surfaced by the runtime)
- Reasoning: default (not explicitly configured)
- Context budget: ≤300k tokens
- Review round: `R3` (final allowed round; no R4)
- Review pass: `diff`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-app-guide-polish`
- Scope: whole PR `origin/main...HEAD`, with `14e1d0b` inspected first as the R3 fix commit.

## Findings

### [P3] The centering fix is not locked by the contract test — `apps/web/src/app-guide-style.test.js:26-35`, `apps/web/src/mobile-ui.css:1886-1890`

Trigger: a later refactor removes `display:flex` / `align-items:center` / `justify-content:center` from `.appGuideClose` (e.g., while reformatting the rule or consolidating close styles), or replaces the card close markup again.

Call path: `pnpm test:web` runs `apps/web/src/app-guide-style.test.js:26-35`, which asserts the card grid, `.appGuideHead` flex, and `.appGuidePill` flex, but contains no assertion on `.appGuideClose` at all. The R3 fix adds only declarations, not a test.

Incorrect result: the card/pill close glyph can silently return to left-aligned in its 44px box while the suite stays green. This is a regression-guard gap, not a current runtime defect.

Affected scenario: lobby card and in-game pill close polish; no user-facing failure.

Fix (optional, non-blocking): add e.g. `const close = block(read('./mobile-ui.css'), '.appGuideClose')` then `assert.equal(declaration(close,'display'),'flex')`, `assert.equal(declaration(close,'align-items'),'center')`, `assert.equal(declaration(close,'justify-content'),'center')`; while doing so, account for the first-textual-match parser below.

### [P3] Contract test still resolves CSS by first textual selector match — `apps/web/src/app-guide-style.test.js:7-13`, `:30-34`

Carried over from the R2 diff pass; still present and unchanged by `14e1d0b`.

Trigger: a behavior-preserving CSS edit inserts an earlier selector containing `.appGuideCard` / `.appGuidePill` (or reformats), or the JSX attributes are reordered.

Call path: `block(css, selector)` → `css.indexOf(selector)` → first `{` → first `}` (`:7-13`). `.appGuidePill` already occurs at multiple lines (1838, 1867, 1885, 1902, 1907, 1913); the test only resolves the main rule because it is authored first.

Incorrect result: the assertion can read a different block and false-pass or false-fail. Runtime behavior is unaffected.

Affected scenario: CI/maintenance of the guide contract.

Fix (optional, non-blocking): resolve selectors at rule start with a brace-balanced scan (or a CSS parser) instead of `indexOf` + first `}`.

No P0/P1/P2 findings. The R2 feature-audit P3 (close glyph left-aligned) is resolved by `14e1d0b`; analysis below.

## Judgment on the specific R3 questions

- **Does the fix center the glyph?** Yes, within the limits of static analysis. antd-mobile renders the children inside a `<span>` (`node_modules/antd-mobile/es/components/button/button.js:59-76`) and blocks at the default `display` because UnoCSS reset makes `svg` block-level (`node_modules/@unocss/reset/tailwind.css:360-368`). The added `display:flex; align-items:center; justify-content:center` (`mobile-ui.css:1887-1890`) blockifies the span into a flex item sized to the 15px SVG and centers it on both axes. `.appGuideClose` (0,1,0) is later in the cascade than `.adm-button { display:inline-block }` (`node_modules/antd-mobile/es/components/button/button.css:2-25`), and no `.adm-button.adm-button-small`/`.adm-button-block`/`.adm-button-loading` rule sets `display`, so nothing overrides it (`grep` for competing `display`/`button span` rules returned none). The R2 feature audit already measured this exact `display:flex` change as offset 0 (glyph center = box center); this pass confirms the cascade statically and does not contradict it.
- **44×44 hit box unchanged:** `width/height/min-width/min-height: 44px` (`mobile-ui.css:1891-1894`) are untouched; `box-sizing:border-box` comes from `.adm-button`. A `display` change does not alter the border box.
- **Negative margin unchanged:** `margin: -8px -8px 0 0` (`:1895`) untouched; the card close still sits 5px inside the card's outer top/right at `padding:12px` and 3px at the ≤360px `padding:10px` (`:1911`).
- **Pill close unchanged:** the pill override `.appGuidePill .appGuideClose { margin: 0 }` (`:1902`) and the 44px sizing are untouched. `display:flex` now also centers the pill glyph; the pill still gets `padding-inline:12px` from the higher-specificity `.appGuidePill .appGuideActions .adm-button` (`:1885`) and the symmetric padding keeps it centered — an improvement, not a regression.
- **Press overlay radius unchanged:** `--border-radius:999px` (`:1897`) is untouched and inherits into antd's `.adm-button::before { border-radius: var(--border-radius) }`; the overlay is `position:absolute` (`button.css:31-44`), so it is out of flow and unaffected by the button's flex layout.
- **Title/close separation unchanged:** `.appGuideHead { display:flex; align-items:flex-start; gap:10px }` (`:1837`) and `.appGuideClose { flex:none }` (`:1888`) are untouched, so the close's width and the 10px gap / copy reflow are unchanged.

Diff scope check: `git diff fed1af2 14e1d0b -- . ':(exclude)docs/reviews'` shows only `apps/web/src/mobile-ui.css | 3 +++`; the rest of `14e1d0b` is the two R2 review reports. No generated artifacts (`dist/`, `public/`, APK) and no unrelated task changes.

## Verification

- Commands:
  - `git show 14e1d0b` — only `mobile-ui.css` (+3) and the two R2 report files; no other code.
  - `git diff --stat fed1af2 14e1d0b -- . ':(exclude)docs/reviews'` → `apps/web/src/mobile-ui.css | 3 +++`.
  - `git diff --name-status origin/main...HEAD` → 8 files: changeset, guide test, component, stylesheet, 4 review reports; no generated artifacts.
  - `git diff --stat origin/main...HEAD` → 8 files, +448/−26; `git diff --check origin/main...HEAD` → exit 0.
  - `node --test apps/web/src/app-guide-style.test.js` → 2 tests, 2 pass, 0 fail.
  - Read `apps/web/node_modules/antd-mobile/es/components/button/button.css` → `.adm-button{display:inline-block; padding:7px 12px; border-radius:var(--border-radius)}`, `::before{position:absolute; border-radius:var(--border-radius); opacity:0}`, `:active::before{opacity:.08}`.
  - Read `apps/web/node_modules/antd-mobile/es/components/button/button.js:59-76` → children wrapped in `<span>`.
  - Read `apps/web/node_modules/@unocss/reset/tailwind.css:360-368` → `svg { display:block; vertical-align:middle }`.
  - `grep` for `appGuideClose` in `mobile-ui.css` → only `.appGuideClose` (`:1886`) and `.appGuidePill .appGuideClose` (`:1902`); no other `display` rule targets the close.
- Device/runtime: macOS Darwin 25.5.0, Node v22.22.0; no browser/CDP run in this read-only diff pass (the centering was already measured at R2 as offset 0 with this exact declaration set).
- Result: the fix correctly centers the glyph and leaves the 44×44 box, negative margin, pill close, press-radius variable, and title/close separation untouched. No P0/P1/P2; two P3 regression-guard findings recorded.

## Residual Risk

- 未验证的平台或场景: the centered glyph was not re-measured in a browser in this R3 pass; it relies on the R2 feature-audit measurement (offset 0 with `display:flex`) plus this static cascade analysis. Light/dark/retro themes, 390×844, 320/280px, landscape/safe-area, and press-state visuals were not re-rendered. Android WebView, iOS Safari/PWA, and real devices were not run; the guide is intentionally hidden in the embedded app (`isEmbeddedHost`), so this is primarily a browser/PWA surface.
- 外部依赖: the centering relies on antd-mobile 5.43's `<span>` wrapper and `--border-radius`/`::before` press overlay, and on the UnoCSS reset keeping `svg` block-level. A future antd or reset upgrade could silently change the layout; the missing assertions (P3) would not catch it.
- 仍需人工确认: none functionally. The two P3s are test-hardening only and do not block merge.
- Carried-over P3s from R2 diff (still open, non-blocking): the first-textual-match CSS block parser and the absence of assertions for the `14px`/`999px` radii, 44px close size, and now the close centering.
- Pre-existing, not introduced here: `.adm-button.adm-button-small { padding-top/bottom:3px }` (0,2,0) overrides `.appGuideClose { padding:0 }` (0,1,0), and `.adm-button.adm-button-small { font-size: var(--adm-font-size-7) }` overrides `.appGuideClose { font-size:15px }`; both are symmetric and do not offset the glyph (content box is centered).
- `apps/web/dist/` and `public/` are git-ignored and not part of the diff.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable: no P2 findings.

## Decision

- `pass`
