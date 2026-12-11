# Review Report

## Context

- PR: not created yet (branch `feat/seo-technical-basics`)
- Base SHA: `2afdd8c63a2c95ba2326baf1f2665e970cc8709f` (`origin/main`)
- Head SHA: `fb94851f2a0b3deeebabc80d5d2862d0e9f25645`
- Reviewer model: `deepseek-v4.1-flash` (session default)
- Reasoning: low/default (not overridden)
- Context budget: <=300k
- Review round: `R1`
- Review pass: `diff`

## Findings

### [P2] Documented `SITE_URL` never reaches the Docker/Render container — compose.yaml:7-20

Trigger: an operator follows `.env.example`/README and sets `SITE_URL=https://games.example` in the project `.env`, then starts the documented Docker path.

Call path/state: Compose reads `.env` only for interpolation; `services.web.environment` has no `SITE_URL` and there is no `env_file`. Inside the container `process.env.SITE_URL` is undefined, so `siteOrigin()` falls back to Host + `X-Forwarded-Proto`, which is `http` behind a TLS terminator.

Incorrect result: `/sitemap.xml` and `/robots.txt` advertise `http://<host>/...` even when the public origin is HTTPS, and the documented override has no effect. Verified with `SITE_URL=https://seo.example docker compose -f compose.yaml config`: the rendered environment contains no `SITE_URL`.

Impact: the primary container deployment cannot emit the correct absolute public origin.

Fix: add `SITE_URL: "${SITE_URL:-}"` to `services.web.environment`; add `SITE_URL` (`sync: false`) to `render.yaml`; adjust the smoke test so an ambient `SITE_URL` does not break its `http` expectations.

### [P3] `SITE_URL` test deletes ambient environment and breaks the request-origin test — apps/server/test/routes.test.ts:147-156

Trigger: run the suite with `SITE_URL` already exported.

Call path/state: the request-origin test reads the ambient variable, and the later test's `finally` deletes it.

Incorrect result: 1 of 8 tests fails, and the caller's environment is mutated. Observed with `SITE_URL=https://ambient.example`.

Impact: test-only; CI or developer environments exporting the documented variable cannot run the suite.

Fix: save/delete `SITE_URL` in `beforeAll`, restore the saved value in `afterAll`, and clean each test's own value instead of the ambient one.

### [P3] `X-Forwarded-Proto` is trusted from any peer — apps/server/src/seo/seo.module.ts:13-16

Trigger: direct access to Node (`pnpm start`/`deploy.sh`) with `X-Forwarded-Proto: https`.

Call path/state: `siteOrigin()` accepts the header regardless of the socket peer, unlike the project's existing loopback-only trust rule in `common/http-response.ts`.

Incorrect result: a plain-HTTP direct request advertises `https://...`; with `Cache-Control: public, max-age=3600`, an intermediary could keep the wrong variant.

Impact: low (scheme only; Host is validated and XML-escaped), but inconsistent with the project trust model.

Fix: believe `X-Forwarded-Proto` only from a loopback peer; otherwise use the socket scheme.

## Verification

- Commands: `git diff --stat/--name-status origin/main...HEAD`, `pnpm --filter @xiaochao/server exec vitest run test/routes.test.ts` (8/8), `pnpm --filter @xiaochao/server test` (84/84), `node --test apps/web/src/names.test.js` (7/7), `SITE_URL=https://ambient.example ... routes.test.ts` (7/8, reproduced isolation bug), `SITE_URL=https://seo.example docker compose -f compose.yaml config` (no `SITE_URL`).
- Device/runtime: macOS Darwin 25.5.0; Node v22.22.0; pnpm 10.20.0; Docker 29.2.1.
- Result: diff review passes for the implemented server/web/nginx changes; P2 deployment plumbing and P3s require fixes.

## Residual Risk

- Docker smoke assertions cannot distinguish the exact nginx locations from the pre-existing `@node` fallback; config inspection confirms they exist.
- Render environment injection and real external TLS termination were not exercised.
- Invalid/relative `SITE_URL` silently falls back with no startup warning.
- `README.ru.md` lacked `SITE_URL` at review time.
- `/library/...` 404 was verified by code inspection and the unchanged catch-all ordering.

## Decision

- `fix_required`
