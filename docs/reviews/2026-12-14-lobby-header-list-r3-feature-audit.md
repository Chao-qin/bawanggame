# Review Report

## Context

- PR: #150
- Base SHA: `81e067a6efae58e938edbe0b4f72b57834b29703` (origin/main at the review snapshot; current origin/main has since moved to `f7fe7af`)
- Head SHA: `10c54e2bcf534a5530eade8cd5edc25705cd9f11`
- Reviewer: `claude-code-agent (Claude)` (harness-reported model id `deepseek-v4.1-flash`)
- Reasoning: default
- Context budget: ≤300k tokens
- Review round: `R3` (final allowed round)
- Review pass: `feature-audit`
- Scope: full `origin/main...HEAD` diff, plus live browser verification at 390x844 and 320x568 in light/dark (and forced retro for the palette check). Read-only.

## Findings

No P0, P1 or P2 findings.

### [P3] Dead header/theme/notice surface and stale references remain after the shortcut-group removal — `apps/web/src/mobile-ui.css:1106-1186`, `apps/web/src/mobile-ui.css:276-290`, `apps/web/src/components/UpdateNotices.jsx:106`, `apps/web/src/dropdowns.test.js:5`

Trigger -> A maintainer edits header/theme/notice styles, or reviews this area.

Call path -> `App.jsx` no longer imports `ThemeMenu`, `DownloadAppButton` (both deleted) or `NoticeCenter`. `NoticeCenter` is still exported at `UpdateNotices.jsx:106` with no importer. The rendered app cannot reach `.headerActions` / `.headerAction` / `.headerNoticeBadge` (`mobile-ui.css:1106-1153`), `.noticeCenter*` (`mobile-ui.css:276-290`), or the theme ActionSheet rules whose comment still names the deleted `components/ThemeMenu.jsx` (`mobile-ui.css:1164-1186`). `dropdowns.test.js:5` also still names `ThemeMenu.jsx`.

Incorrect result -> No user-facing runtime effect, but dead CSS/components and stale comments keep a removed contract looking live and mislead future selector/component work.

Affected scenario -> Maintenance and bundle cleanliness only.

Fix -> Delete the unreachable rules/component and update the comments, or explicitly mark them as reserved with an owning surface. Non-blocking P3.

### [P3] Layout guard asserts source text rather than rendered output — `apps/web/src/lobby-layout.test.js:10-19`

Trigger -> Harmless JSX reformatting (line wrap), or a reintroduced component with aliased/different markup.

Call path -> Assertions use `source.includes('<DownloadAppButton />')`, `source.includes('<ThemeMenu ')` and a one-line regex for the exact `listHeadingTitle` markup.

Incorrect result -> False failures on formatting changes; false passes for newline-wrapped JSX or an equivalent component. It never asserts the rendered header/heading.

Affected scenario -> CI reliability and guard completeness; no user impact.

Fix -> Assert rendered output (`renderToStaticMarkup`/DOM probe by role/label/structure) or use whitespace-tolerant matching. Non-blocking P3.

## Verification

- Commands:
  - `pnpm test:web` -> **441/441 pass**.
  - `node --test apps/web/src/theme.test.js apps/web/src/lobby-layout.test.js apps/web/src/app-guide.test.js apps/web/src/app-guide-style.test.js` -> **12/12 pass**.
  - `VERIFY_BASE_URL=http://127.0.0.1:5188/ pnpm verify:app-contract` -> **16/16 PASS**, including `ENTRY-1 packaged host has no app download guide or desktop notice {"guide":false,"desktop":false}` and `ENTRY-4 ... {"guide":"下载 App","headerActions":0}`.
  - Headless Chrome CDP probes against Vite dev server `http://127.0.0.1:5188` (served `/src/theme.js` and `/src/App.jsx` confirmed as branch code), 390x844 and 320x568, DPR 1, mobile/touch emulation, emulated `prefers-color-scheme` light/dark.
  - `git diff --check origin/main...HEAD` -> clean.
- Device/runtime: macOS Darwin 25.5.0; Google Chrome 159.0.8154.59 headless; Vite 5188; API 8080. No Android emulator/device or iOS.
- Result:
  1. **Theme follows system; stored override cleared.** With `localStorage['xiaochao.theme.v1']='retro'` and light system, after reload `data-app-theme="light"` and the key is `null`; with dark system, `data-app-theme="dark"` and key `null`. Live system flips light->dark->light were followed. `meta[name=theme-color]` matched `#f6f1e6` / `#0b1220`. Same at both viewports.
  2. **Header has no action group.** `.headerActions`=0, `.headerAction`=0, `.headerBar` children `['brand']`, 0 header buttons outside `.tabs`, both viewports.
  3. **Heading layout.** All 5 tabs at both viewports: title/count and main/side overlap area = 0; `document`, `.main` and heading horizontal overflow = false. Counts observed: Java 游戏 共 20 款, 冒泡游戏 共 664 款, Flash 游戏 共 2 款, Flash 商城 共 244,674 款, Java 商城 共 11,113 款. The count sits baseline-aligned inside `.listHeadingTitle`; action buttons wrap to a separate right-aligned row where needed (320: Java/Flash 游戏, Flash 商城, Java 商城; 390: Flash 商城) with no collision.
  4. **Guide host separation.** Browser host: `.appGuide` absent through ~2.3s and first present ~2.9-3.05s after navigation, with CTA text `下载 App`. `?host=rn`: `.appGuide`=0 after 3.3s on cold load and on warm reload, at both viewports; no 桌面版网站 notice; `.headerActions`=0.
  5. **Guide CTA/card readable.** CTA contrast 6.05:1 (light), 10.04:1 (dark), 7.78:1 (retro, force-applied via `data-app-theme` because retro is no longer user-reachable). Card copy contrast in light: strong 16.12:1, body 6.53:1. Card fully within viewport with an 11px gap above the tab bar: 390 -> card bottom 760 vs tabs top 771; 320 -> 484 vs 495.
  6. **Interactions.** v1.4.1 notices popup appears on lobby open at both viewports. Search `不存在的游戏XYZ` -> `找到 0 款 · 共 20 款` plus empty state; clearing restores `共 20 款`. 刷新 keeps `共 20 款` with no error banner. Importing a real `.jar` -> `已导入 1 款`; selection mode + batch uninstall + confirm -> `已卸载 1 款`, at both viewports.
  7. **Console.** Normal browser host: 0 console errors, 0 exceptions, 0 4xx/5xx at both viewports. The only 404 seen anywhere was `/jar-manifest.json` in the browser-emulated `?host=rn` packaged host; `games.js:30` requests that URL only when `isEmbeddedHost()`, and a real RN package serves it from APK assets. This is an artifact of browser-host simulation, not a normal-browser console error.

## Residual Risk

- **Unverified platforms/scenarios:** Android APK / WebView install-and-launch, iOS Safari, real-device touch/rotation/safe-area, landscape and intermediate widths (768-1023) were not exercised this round. Desktop >=1024 header alignment (R1 diff P3: tabs flush right with a large gap after the brand) was not re-measured; the header code is unchanged since that measurement.
- **Base drift:** origin/main advanced from `81e067a` to `f7fe7af` (#146), which touches `ListView.jsx`, `list-view.css`, `games.js` and `Library.jsx`. `git merge-tree --write-tree HEAD f7fe7af` reports a conflict-free merge, but this PR was not rebased nor behaviorally exercised on `f7fe7af`; rebase and run CI/verification on the current main before landing.
- **External dependencies:** notices were verified against the local 8080 feed; offline/cached feed and fetch-failure behavior were not re-tested (unchanged by this PR). The `?host=rn` simulation cannot serve `/jar-manifest.json` without a native host.
- **Still needs human confirmation:** removing the header group leaves `/keyboard` reachable only by URL or in-game settings, and makes notice history/unread list unreachable (a dismissed popup cannot be reopened). These are consistent with the stated intent but should be acknowledged as product decisions. The retro palette is now intentionally unreachable; its contrast was measured by forcing the attribute.
- **Verification timing margin:** the packaged-host guide check waits about 3.5s after mount against a 2.4s timer (~1.1s margin on fast headless Chrome; observed guide render ~2.9-3.05s). On heavily throttled hardware the margin narrows; the check is non-vacuous in the recorded environment.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable — no unresolved P2 findings.

## Decision

- `pass`
