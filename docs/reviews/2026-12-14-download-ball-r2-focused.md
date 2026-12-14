# Review Report — R2 fix verification (focused)

## Context

- PR: #137 `feat: keep finished downloads until installed and add the download ball`
- Base SHA: `69cc2b9` (`origin/main`)
- Head SHA at assignment: `8f4659c`. The branch advanced while this review ran: `f934bd5` (`fix: restore focus with the center and cover the remaining ready-state edges`, responses to the R2 P3s), `d2bd393` (`test: assert the two-second dock timing and record the validation`, adds `BALL-1a`/`visibleWidth` to `verify-downloads.mjs`, the validation report and a spec clarification) and `5aebc0d` (`docs: refresh the validation report against the final head`, documentation only). This report is written against **`5aebc0d`**; product and test code at `5aebc0d` is identical to `d2bd393`/`f934bd5` except for the `verify-downloads.mjs` assertions noted below, and the only post-`d2bd393` delta is `docs/reviews/2026-12-14-download-ball-validation.md`.
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: not exposed by this harness
- Context budget: not exposed by this harness; review limited to `AGENTS.md`, `docs/review-matrix.md`, the report template, spec/plan, both R1 reports, the R2 diff/validation reports, `git diff 73958eb..HEAD`, and the call-chain files (`downloads.js`, `downloads.test.js`, `DownloadTray.jsx`, `download-install.js`, `game-install.js`, `Stores.jsx`, `localFlash.js`, `orientation.js`, `responsive.js`, `verify-downloads.mjs`, `runtime/j2me/config/localjars.js`, `mobile-ui.css`).
- Review round: `R2`
- Review pass: `diff`, `feature-audit` (fix verification). Validation was **not** re-run here per instruction: no dev server, no browser suite, no long commands. Browser evidence below is attributed to the R2 validation run at `018d31a`; I re-checked that the script it ran is byte-identical to `d2bd393` except for the generated-JAR fallback and the two `BALL-1` assertions added in `d2bd393`.

## Fix-verification matrix

| R1 / focused finding | Status at `5aebc0d` | Evidence read in this pass |
| --- | --- | --- |
| R1 P2 — `ready` downloads purged by the 7-day interrupted TTL (`apps/web/src/downloads.js:290,294`) | **Closed** | Both the own-scope and the other-scope branch now delete only when `expired && job.status !== ready`; legacy `done` records are migrated to `ready` before the check. `downloads.test.js:499` writes a `ready` record 8 days old and asserts it survives `restore()` and can still be acked. The test is discriminating by construction: applying the TTL to `ready` empties `restored`. R2 validation also confirmed a real 8-day-old IndexedDB record survives `Page.reload` and offers 入库. |
| R1 P2 — `verify-downloads` recovery checks were false positives (`apps/web/verify-downloads.mjs:188`) | **Closed** | `waitFor` now evaluates `(async () => Boolean(await (expression)))()`, so the `LocalJars.list()` promises are awaited. `RECOVER-1c` measures the `/game-a.jar` request count around 入库, `RECOVER-2b` requires a resume request with `start > 0`, `RECOVER-3` reads the `flash-local` record back. The 23/23 run at `018d31a` reports `RECOVER-1c 1→1`, `RECOVER-2b start 8192`, `RECOVER-3` real record. |
| R1 P3 — recovered 直链 SWF lost description/artwork (`Stores.jsx:105-112`) | **Closed** | The installer descriptor now persists `description` and the selected artwork; `download-install.js:28` and `game-install.js:24-27` pass them through, and `installSwf` falls back to `coverUrl` only when no artwork Blob is present. IndexedDB structured-clones the Job record, so the Blob survives the refresh; `RECOVER-3` asserts `description === '验证描述'` and `artwork.size === 4` in `flash-local`. |
| R1 P3 — `RECOVER-1` did not verify “without downloading again” | **Closed** | `RECOVER-1c` compares the `/game-a.jar` request count before the reload/入库 and after the install. |
| R1 P3 — no unit coverage for the ready/TTL and short-chunk branches (`downloads.test.js:536,556`) | **Closed at `f934bd5`** | Added: a short `ready` record becomes `interrupted` with a refreshed `updatedAt` and survives a restore 6 days later; and an in-memory `ready` job whose chunks were cleared re-downloads from byte 0 (`fetcher.calls[1].Range === undefined`), which is the `start()` branch the earlier test missed. `node --test` → 23/23. |
| Focused P2 — `d241a56` double-mapped the shimmed screen rect (`DownloadTray.jsx:344-373`) | **Closed** | The `forcedRotation`/fullscreen mapping block is gone; the memo now uses the `getBoundingClientRect()` result directly. `orientation.js:70-75` already returns `toLayoutRect()` for nodes inside `#root`, and `:85-92` remaps pointer `clientX/clientY` in the capture phase before React's bubble handlers run. The drag path also uses the remapped pointer directly. No second mapping remains anywhere in `DownloadTray.jsx` (`forcedRotation`/`toLayoutRect` no longer appear). |
| Focused P2 — backdrop tap clicked through to the page/game (`DownloadTray.jsx:482-484`) | **Closed** | The backdrop now calls `stopPropagation()` on `pointerdown` and closes on `click`; `preventDefault()` is no longer used, so the backdrop is still present at hit-test time for `click`. `verify-downloads.mjs:398` (`BACKDROP-1`) places a probe button at `z-index 708` under the `709` backdrop and dispatches a real CDP touch; a click-through would increment `underClicks`, so the check is discriminating (the same probe fails the old `pointerdown` handler per the R1 focused probe). |
| Focused P3 — one-shot restore test did not execute the loop (`downloads.test.js:482`) | **Addressed** | The unreachable `jobs.has` guard is removed and `restore()` is documented as running once per document (`ensureReady` caches the promise). The test now asserts the snapshot semantics: a record written after the first `restore()` is not picked up and stays in the store. |
| Focused P3 — `verify-downloads` depended on gitignored JARs (`verify-downloads.mjs:43-102`) | **Addressed (structurally)** | `readJar` falls back to `makeJar()`, a stored-only ZIP with `META-INF/MANIFEST.MF` and 256 KB padding. I extracted and executed `crc32`/`makeJar` in isolation: `unzip -t` reports “No errors detected”, 2 entries, method 0, 262 518 bytes. That matches what `runtime/j2me/config/localjars.js` needs (`entries()` + stored `extract` + manifest). The recorded runs still used the local fixtures, so the fallback branch itself is not executed — see P3-3. |
| R2 diff-review P3s (short-ready timestamp, focus return/trap, in-memory test, plan wording) | **Fixed at `f934bd5`** | `downloads.js:327` refreshes `updatedAt`; the ball has a ref again and regains focus on close; `Tab` is intercepted at the panel edges; `role="dialog" aria-modal="true"` matches the app's other sheets; the plan line now says `ready` is TTL-exempt. See P3-1 for the remaining trap hole. |

## Findings

### [P3] The new focus trap only works while focus is on a panel button — `apps/web/src/DownloadTray.jsx:338-357,485`

Trigger: open the center, activate 入库/删除 on a row (the button unmounts when the job settles) or click a non-focusable area of the panel, so `document.activeElement` falls back to `<body>`; press Tab.

Call path: `keydown` listener on `window` → it only intercepts when `activeElement` is exactly the first or last `button` in `panelRef` (`:346-355`) → otherwise the browser's default Tab order applies while the background page is still focusable. The panel is declared `role="dialog" aria-modal="true"` (`:485`) and the backdrop blocks pointers, but nothing marks the background `inert`.

Incorrect result: Tab moves to the page header behind the backdrop — the same `FOCUS-4` sequence the R2 diff review recorded, reachable now whenever focus is not on a panel button rather than only after closing.

Impact: keyboard/switch users can operate controls the backdrop visually blocks, and the `aria-modal="true"` claim overstates what the DOM enforces. No pointer-path or download-flow impact; not blocking.

Fix: while `open`, redirect focus into the panel on `focusin`/`focusout` when the target is outside it (focus the panel itself, which should get `tabIndex={-1}`, instead of 收起), or mark the background `inert`/`aria-hidden`. Add a browser check: Tab after a row action settles stays inside the panel.

### [P3] `BALL-1a` and the new `visibleWidth` bound were committed without a run — `apps/web/verify-downloads.mjs:362-375`

Trigger: delivery using the committed script.

Call path: `d2bd393` adds `BALL-1a` (not docked at ~1.2 s) and `24 <= visibleWidth <= 34` to `BALL-1`. The only recorded browser run is 23/23 at `018d31a`; the 24-check script has not been executed.

Incorrect result: the two added assertions have no execution evidence. The 1.2 s sample sits only 0.8 s before the 2 s dock timer, and the width band is narrower than the previous `left > width - 40`, so timing jitter or a transform change can flip them at delivery time.

Impact: evidence gap in the PR's browser proof, not a product defect. The R2 validation probe measured dock at 2055 ms and a visible width of 28 px, so the values are plausible — but the committed checks are unproven.

Fix: re-run `VERIFY_BASE_URL=... pnpm verify:downloads` on `d2bd393` (or later) and attach the output, including `BALL-1a`/`BALL-1`. If the 1.2 s sample flakes under load, assert on a recorded dock timestamp window instead.

### [P3] The generated-JAR fallback has still never been executed — `apps/web/verify-downloads.mjs:43-102`

Trigger: a clean clone/CI without `games/jar/*.jar` runs `pnpm verify:downloads`.

Call path: `readJar()` → `makeJar()` when the fixture is absent → `/game-a.jar`, `/game-b.jar` served from the generated bytes → `RECOVER-1`/`RECOVER-2` install them through `LocalJars.add`.

Incorrect result: every recorded run had the local fixtures, so the fallback branch (ZIP bytes → HTTP Range serving → chunked download → `LocalJars.describe` → install) is only structurally validated. I confirmed the generated archive is a valid stored ZIP with a MIDlet manifest (`unzip -t` clean), but not that the two recovery checks pass end-to-end from it.

Impact: the reproducibility fix (`a78dc29`) is not proven; a manifest/parse mismatch on a clean checkout would surface only for the next person to clone.

Fix: run the script once with `games/jar` temporarily absent (or add a `VERIFY_JAR` override) and attach the result; keep the full-run evidence alongside the fixture run.

## Verification

- Commands run in `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball` at `d2bd393`/`5aebc0d`, clean worktree:
  - `git rev-parse --short HEAD`, `git status --short`, `git log --oneline -8`, `git diff --stat 73958eb..HEAD` → head `5aebc0d`; branch advanced during the review (`8f4659c` → `f934bd5` → `d2bd393` → `5aebc0d`); the `d2bd393..5aebc0d` delta is the validation report only; no untracked product files.
  - `git diff --check origin/main...HEAD` → exit 0. `git diff --name-only origin/main...HEAD` → source, tests, verify script, docs; no `public/`, dist, APK, browser profile or other generated artifacts.
  - `node --test apps/web/src/downloads.test.js` → **23 pass / 0 fail**.
  - Generated-JAR probe: extracted `crc32`/`makeJar` from `verify-downloads.mjs`, executed it in Node, then `unzip -t` → `META-INF/MANIFEST.MF OK`, `padding.bin OK`, “No errors detected”; size 262 518 bytes, 2 central-directory entries, stored (method 0).
  - Static checks on the fixes: `downloads.js:290,294` TTL exemption; `downloads.js:327` timestamp refresh; `Stores.jsx:105-112` metadata persistence; `download-install.js:28`/`game-install.js:24-27` pass-through; `DownloadTray.jsx` contains no `forcedRotation`/`toLayoutRect` (no double mapping), backdrop closes on `click`, drag uses remapped `clientX/clientY`; `waitFor` awaits the expression; `jarFiles` unused helper removed; file ends with a newline.
- Not run here (per instruction): dev server, `verify-downloads`/`verify-local-flash`, `pnpm test:web`, typecheck, build, Android. Browser evidence is the R2 validation run at `018d31a` (23/23; `RECOVER-1c`, `RECOVER-2b`, `RECOVER-3`, `BACKDROP-1`, `BALL-4`, framed-runtime 21/21, real-store walk), whose script matches `d2bd393` except the fallback and the two `BALL-1` additions noted above.

## Residual Risk

- 未验证的平台或场景:
  - Android APK/WebView (`host=rn` native downloads, origin-level eviction) and real-device touch/rotation. The forced-rotation probe used the real `orientation.js` shim but headless Chrome.
  - Framed J2ME/MRP/Flash runtimes were exercised by the R2 validation probe, not by this pass; MRP and Flash frames were not launched at all.
  - No-letterbox full-bleed screens: the ball falls through to `position.ratio` and overlaps the picture (`DownloadTray.jsx:373-381`). The spec now records this as an accepted fallback (`d2bd393`), so it is not a finding, but the acceptance wording “球/面板在 J2ME 画布外（至少落在上下留白）” only holds while a letterbox exists.
- 外部依赖: `pnpm test:web` (419/419 at `018d31a`), `pnpm typecheck`, server tests and the web build are implementer/R2-reported, not re-run here; the 24-check verify script is unrun (P3-2), as is the generated-JAR branch (P3-3).
- 仍需人工确认:
  - The P3-1 focus-trap hole and P3-2/P3-3 evidence gaps; the validation pass’s own P3s (BALL-1/BOOT-3 strength, framed avoidance being horizontal clearance) remain recorded in `docs/reviews/2026-12-14-download-ball-validation.md`.
  - `ready` retention is unbounded by design: a finished job whose owner page never opens again (e.g. a `runtime:` record the lobby cannot see) keeps its chunks until deleted in that frame.
  - Multi-tab remains a non-goal: after another tab acks, this tab’s 入库 explains 「分块已不可用…」 but the row still needs deleting; `ack` is not taken under a Web Lock.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable: no P0/P1/P2 remains at `5aebc0d`.

## Decision

- `pass`

No P0/P1/P2 findings. All R1 findings are closed: the `ready` TTL purge and the recovery-check false positives are fixed with discriminating evidence, the direct-link metadata and no-refetch gaps are covered, the ready/short-chunk unit coverage exists, and the focused reviewer’s double-mapping P2 is gone (the shim rect and remapped pointer are used directly, with no second mapping). The backdrop closes on `click` and `BACKDROP-1` uses a real CDP touch, and `verify-downloads` no longer hard-fails on a checkout without `games/jar`. The three P3s above (partial focus trap, unrun `BALL-1` additions, unrun generated-JAR branch) are recorded and do not block; re-run `verify-downloads` before delivery so the committed evidence matches the committed script.