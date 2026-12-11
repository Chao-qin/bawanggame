# Review Report

## Context

- PR: not created yet (branch `feat/seo-technical-basics`)
- Base SHA: `2afdd8c63a2c95ba2326baf1f2665e970cc8709f` (`origin/main`)
- Head SHA: `fb94851f2a0b3deeebabc80d5d2862d0e9f25645`
- Reviewer model: `deepseek-v4.1-flash` (session default)
- Reasoning: low/default (not overridden)
- Context budget: <=300k
- Review round: `R1`
- Review pass: `feature-audit`

## Acceptance Criteria

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Built homepage has canonical, og:title, JSON-LD, description; approved game-type names | **Met** | Served `/` and `public/index.html` contain the tags; `node --test apps/web/src/names.test.js` 7/7 pass; title/description use Java / 冒泡 / Flash. |
| 2 | `/robots.txt` and `/sitemap.xml` return correct types, absolute URLs and no fragments | **Met** | Direct Node and nginx curls: `200 text/plain; charset=utf-8`, `200 application/xml; charset=utf-8`; bodies contain rules and absolute root `<loc>`; no `#/`. |
| 3 | `SITE_URL` preferred; otherwise request origin; HEAD works; POST/PUT 405 | **Partially met** | Valid `SITE_URL` and request-origin paths work; HEAD 200; POST/PUT 405. Behind an external TLS terminator the origin became `http` (finding 2), and non-web schemes were accepted (finding 4). |
| 4 | Existing routes unchanged | **Met** | `/` 200, `/library/java` 404, unknown 404, `/api/notices` 200, `/config/localjars.js` 200 through Node and nginx. |
| 5 | nginx exact locations route the two paths to Node without shadowing API/static | **Met** | Ran the real nginx config in a container with current `public/` and upstream Node; `nginx -t` passed; all routes behaved correctly. Full image rebuild not executed by this reviewer. |
| 6 | `SITE_URL` usable in direct Node / Compose / Render, or limitation stated | **Not met** | Compose dropped `SITE_URL` (finding 1); Render emitted `http` origins over HTTPS without it (finding 2); docs did not state the TLS-terminator limit. |
| 7 | Tests cover new behavior and are isolated from ambient env | **Partially met** | Normal suite 84/84 and `pnpm test:web` 378/378 pass; ambient `SITE_URL` breaks one test and is deleted (finding 3). |

## Findings

### [P2] Docker Compose silently drops SITE_URL — compose.yaml:7-20

Trigger: operator sets `SITE_URL` in `.env` and runs `docker compose up`; the service environment does not list it.

Incorrect result: robots/sitemap keep `http://<Host>/...` and ignore the configured public origin. Reproduced with `docker compose config`.

Fix: add `SITE_URL: "${SITE_URL:-}"` to `services.web.environment`; add it to `render.yaml`; extend the Docker smoke test.

### [P2] HTTPS origin becomes http behind an external TLS terminator — nginx.conf:97

Trigger: `https://<public-host>/robots.txt` with TLS ending at the platform edge, `SITE_URL` unset, Render/Compose defaults.

Call path/state: edge -> nginx `$scheme=http` -> `proxy_set_header X-Forwarded-Proto $scheme` overwrites the edge header -> `siteOrigin()` returns `http://<Host>`.

Incorrect result: robots/sitemap advertise `http` on an HTTPS-only site. Reproduced through the repo nginx config; direct Node with the header returns `https`.

Fix: preserve an upstream `http`/`https` value in nginx via a `map`, and/or set `SITE_URL` (or use `RENDER_EXTERNAL_URL`) for TLS-terminated deployments; document the limit.

### [P3] Server tests are not isolated from ambient SITE_URL — apps/server/test/routes.test.ts:126-156

Trigger: `SITE_URL=https://ambient.example pnpm --filter @xiaochao/server test`.

Incorrect result: the request-origin test fails; the suite also deletes the caller's value.

Fix: save/delete in `beforeAll`, restore in `afterAll`, and clean each test's own value.

### [P3] SITE_URL accepts non-web schemes — apps/server/src/seo/seo.module.ts:9-12

Trigger: `SITE_URL=ftp://games.example` or `file:///tmp`.

Incorrect result: robots/sitemap contain `ftp:` or `null/` origins.

Fix: accept only `http:`/`https:`; otherwise fall back to the request origin.

### [P3] X-Forwarded-Proto is trusted from any peer — apps/server/src/seo/seo.module.ts:13-16

Trigger: direct Node access with `X-Forwarded-Proto: https`.

Incorrect result: a plain-HTTP request advertises `https://...`; low impact but inconsistent with `clientAddress()`'s loopback-only trust.

Fix: trust the header only from a loopback peer.

## Verification

- Commands: `pnpm --filter @xiaochao/server test` 84/84; `SITE_URL=https://ambient.example ...` 83/84; `pnpm test:web` 378/378; `pnpm typecheck`; direct Node curls on ports 39123-39126; nginx container run with current `public/`; `docker compose config`.
- Device/runtime: macOS; Node v22.22.0; Docker Desktop; no real browser/crawler.
- Result: endpoint/routing assertions pass; P2 configuration gaps and ambient-env failure reproduce.

## Residual Risk

- A fresh `docker compose up --build` and full smoke script were not run by this reviewer; Dockerfile unchanged.
- Render behavior was inferred from nginx `$scheme` and reproduced with an nginx emulation, not on Render.
- Search-engine handling of an `http` sitemap on an `https` site and JSON-LD schema validation were not tested externally.
- `sameAs` points at GitHub; the naming-rule test does not scan that line.
- `Disallow: /admin` does not block `#/admin`; harmless but not an effective exclusion.

## Decision

- `fix_required`
