# Review Report

## Context

- PR: #150 (`fix: 移除大厅头部快捷操作组并整理列表标题`)
- Base SHA: `81e067a6efae58e938edbe0b4f72b57834b29703` (`origin/main`)
- Head SHA: `1a086d82a6631e1e1e50e8b5c07d8c23f07a3dbe`
- Reviewer: `claude-code-agent (Claude)`
- Reviewer model: `deepseek-v4.1-flash` (runtime-reported; provider not exposed)
- Reasoning: default
- Context budget: ≤300k tokens
- Review round: `R1`
- Review pass: `feature-audit`
- Scope: `App.jsx`, `ListView.jsx`, `list-view.css`, `mobile-ui.css`, `lobby-layout.test.js`, changeset; browser verification at 390x844 and 320x568 in light/dark/retro.

## Findings

### [P2] Stored non-system theme no longer follows the system and can no longer be changed — `apps/web/src/theme.js:17-21`, `apps/web/index.html:19-21`, `apps/web/src/App.jsx:904-909`

Trigger -> A returning user previously chose 夜潮/晴滩/复古掌机, so `localStorage["xiaochao.theme.v1"]` holds `dark`, `light`, or `retro`. They open the page, or change their OS appearance.

Call path -> The pre-paint bootstrap reads the stored value and fixes `data-app-theme` (`apps/web/index.html:19-21`). `readTheme()` does the same (`apps/web/src/theme.js:17-21`), and `installTheme()` re-applies that stored choice on `prefers-color-scheme` changes (`apps/web/src/theme.js:44-55`). The only writer, `ThemeMenu`, was removed from the header (`apps/web/src/App.jsx:904-909`), so `writeTheme()` now has no user-reachable caller.

Incorrect result -> The app stays dark/light/retro regardless of the system setting, and the user has no way to switch back to 跟随系统 without clearing site data. Live probe: `theme=system` followed emulated dark -> dark, light -> light, reload -> light; but stored `retro` with emulated light system -> `data-app-theme="retro"`.

Affected scenario -> Returning web/APK users who ever used the removed theme menu; the stated requirement "theme follows system with no header control" is not met for them. Fresh profiles do follow the system correctly.

Fix -> On removing the header control, either normalize/migrate any stored non-`system` value back to `system` (with a regression test), or keep theme selection reachable outside the header so an existing choice can be changed. Do not leave an unchangeable stored override as the effective policy.

### [P3] Header-action components and CSS are left behind after the group removal — `apps/web/src/mobile-ui.css:1106-1153`, `apps/web/src/components/ThemeMenu.jsx:15`, `apps/web/src/components/DownloadAppButton.jsx:12`, `apps/web/src/components/UpdateNotices.jsx:106`

Trigger -> Static search after the diff.

Call path -> `ThemeMenu`, `DownloadAppButton`, and `NoticeCenter` have no remaining callers; `.headerActions` / `.headerNoticeBadge` rules are referenced only by those unused components. `InstallShortcutButton` is also unused.

Incorrect result -> No runtime effect; dead styles/components increase maintenance surface and make the new contract test assert absence rather than absence of reachable behavior.

Affected scenario -> Maintainers only; not user-visible.

Fix -> Delete the unused components and `.headerActions` / `.headerNoticeBadge` rules, or add a short comment that they are intentionally retained for a future non-header entry. No blocker.

## Verification

- Commands:
  - `git diff --stat origin/main...HEAD` -> 6 files changed (expected files only).
  - `node --test apps/web/src/lobby-layout.test.js apps/web/src/theme.test.js apps/web/src/app-guide.test.js` -> 10/10 pass.
  - `pnpm test:web` -> 441/441 pass.
  - `pnpm build` -> success in 18.85s (only existing chunk-size warnings; `public/` and `apps/web/dist/` are gitignored).
  - Custom Node 22 CDP probes against `http://127.0.0.1:5188`, headless Chrome 159.0.8154.59, mobile emulation (390x844 and 320x568, DPR 1, coarse pointer), light/dark/retro; branch code confirmed in the served `/src/App.jsx` and `/src/components/ListView.jsx`.
- Device/runtime: macOS Darwin 25.5.0, Vite dev server on 5188, API server on 8080. No real device/WebView.
- Result:
  - Header: `.headerActions` absent; 0 non-tab header buttons; brand-only top bar on phones (h=61px, only `.brand` child), brand+tabs on desktop 1024; no spacer or leftover element where the actions were.
  - Heading: on all 5 tabs at both viewports, `title/count` and `main/side` overlap area = 0; no horizontal overflow (`scrollWidth == innerWidth`). Count baseline sits 1.3px above the h2 box bottom. At 390px the side sits on the same row; at 320px it wraps right-aligned (e.g. side top 119.8 vs main bottom 111.8). 刷新/备份 are alone on the right.
  - Tab switching: all 5 tabs activate and show the correct pane heading/count (Java 游戏 共 20 款, 冒泡游戏 共 664 款, Flash 游戏 共 2 款, Flash 商城 共 244,674 款, Java 商城 共 11,113 款).
  - Search: query `不存在的游戏XYZ` -> `找到 0 款 · 共 20 款` plus empty state; clearing restores `共 20 款`.
  - Add/uninstall: importing a real `.jar` -> `已导入 1 款`, backup button enabled; uninstall -> selection mode -> confirm dialog -> `已卸载 1 款`, local card removed, backup disabled again.
  - Refresh/backup: 刷新 leaves the heading intact with no error banner; 备份 exports `xiaochao-j2me-games-20261214.json` and shows `已导出 1 款本机游戏`.
  - Notices: fresh profile shows the v1.4.1 release popup on lobby open; no 公告 bell/notice control in the header.
  - Guide card: present in all 6 viewport/theme combinations; CTA `下载 App` visible with contrast 6.05:1 (light), 10.04:1 (dark), 7.78:1 (retro); card bottom is 84px above the viewport and 11px above the tab bar (no overlap). Close removes the card; CTA calls `https://github.com/Chao-qin/bawanggame/releases/latest/download/xiaochao-bawang.apk` and closes the card.
  - Keyboard routes: `#/keyboard` renders `subPageLabel="操作"` with `.keyboardSystem`; `#/test/keyboard` renders `subPageLabel="键盘测试"` with `.keyboardTest`; lobby is hidden on both.
  - Console errors: 0.

## Residual Risk

- Unverified platforms/scenarios: iOS Safari and Android WebView/APK were not exercised; only headless Chromium. Landscape, intermediate widths (768-1023), and safe-area insets were not probed. Backup was verified through the browser download path only, not the Android host `files.share` path.
- External dependencies: notices popup was verified against the local `/api/notices` feed; offline/cached feed and fetch-failure behavior were not re-tested (unchanged by this PR).
- Intended behavior changes worth tracking: the notice center is no longer reachable, so dismissed popup announcements cannot be reopened; the download entry is now only the delayed/dismissible guide card; the keyboard scheme page is reachable by route or in-game settings but no longer from the lobby header.
- Still needs human confirmation: whether retaining a previously chosen theme was intentional; if so, the "theme follows system" acceptance item needs an explicit exception, otherwise the P2 fix is required.

## Decision

- `fix_required`
