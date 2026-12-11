# Review Report

## Context

- PR: not created yet (branch `feat/seo-technical-basics`)
- Base SHA: `2afdd8c63a2c95ba2326baf1f2665e970cc8709f` (`origin/main`)
- Head SHA: `42e8610501bac1958284be884bacf58bf1c96c75`
- Reviewer model: `deepseek-v4.1-flash` (session default)
- Reasoning: low/default
- Context budget: <=300k
- Review round: `R2`
- Review pass: `feature-audit`

## Acceptance Criteria

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Homepage metadata and approved names | **Met** | Built `public/index.html` and served `/` contain description, canonical, og/twitter tags, WebSite JSON-LD; `names.test.js` 7/7. |
| 2 | robots/sitemap content and types | **Met** | Direct Node and Docker/nginx: correct content types, allow/disallow rules, absolute `Sitemap` and `<loc>`, no fragments. |
| 3 | Origin precedence; HEAD/405 | **Met** | Valid `SITE_URL`, `RENDER_EXTERNAL_URL`, request origin all verified; ftp/invalid fall to request origin; HEAD 200; POST/PUT 405; loopback-only forwarded-header trust verified (LAN source ignored). |
| 4 | Existing routes unchanged | **Met** | `/` 200, `/library/java` 404, unknown 404, `/api/notices` 200, `/config/localjars.js` 200. |
| 5 | nginx routing and Docker path | **Met** | Exact locations route both paths; `nginx -t` passes; Docker smoke passes both request-origin and `SITE_URL` variants. |
| 6 | SITE_URL usable in documented deployments | **Met** | Compose forwards it; Render declares it; direct Node works; docs state when to set it (fallback order wording is P3). |
| 7 | Tests and isolation | **Met** | `routes.test.ts` 10/10 normally and with ambient env; server 86/86; web 378/378; typecheck; clean diff. |

## Findings

### [P3] nginx map only matches exact http/https; comma lists are lost — nginx.conf:86-90

Trigger: upstream sends `X-Forwarded-Proto: https, http`.
Result: map emits `http` and the site advertises an http origin.
Fix: match the first token and add a comma-header Docker assertion.

### [P3] Direct nginx client can choose the advertised scheme — nginx.conf:86-106

Trigger: client reaches nginx with `X-Forwarded-Proto: https` over plain HTTP.
Result: scheme-only spoof; cache may retain the wrong variant.
Fix: trust the header only from a known proxy, or require `SITE_URL`; document the constraint.

### [P3] README/README.ru fallback order is backwards — README.md:108, README.ru.md:72

Trigger: Render operator reads the table.
Result: docs say request origin before `RENDER_EXTERNAL_URL`; code does the reverse.
Fix: state "SITE_URL, then RENDER_EXTERNAL_URL, then request origin".

### [P3] Invalid non-empty SITE_URL suppresses RENDER_EXTERNAL_URL — seo.module.ts:9-19

Trigger: malformed `SITE_URL` plus valid `RENDER_EXTERNAL_URL`.
Result: falls to the request origin instead of the Render URL.
Fix: try `SITE_URL` then `RENDER_EXTERNAL_URL`, skipping invalid values; add a regression test.

## Verification

- Commands: full diff inspection; `routes.test.ts` 10/10 (clean and ambient); server 86/86; web 378/378; `names.test.js` 7/7; typecheck; isolated Node origin/HEAD/405/loopback checks; nginx `-t`; map behavior matrix; Compose config; Docker smoke (SEO assertions pass, then known pre-existing MRP assertion fails).
- Device/runtime: macOS; Node v22.22.0; pnpm 10.20.0; Docker 29.2.1; no real crawler or Render deployment.
- Result: all acceptance criteria met; four P3s recorded, none blocking.

## Residual Risk

- Real Render/TLS edge, custom-domain DNS, live crawler and schema validator not exercised.
- Pre-existing Docker smoke failure at the MRP catalog assertion.
- `Disallow: /admin` does not cover `#/admin`.
- Invalid `SITE_URL` silently ignored without a startup warning.
- Canonical is relative `/` rather than absolute.

## Decision

- `pass` (P3 findings recorded; no unresolved P0/P1/P2)
