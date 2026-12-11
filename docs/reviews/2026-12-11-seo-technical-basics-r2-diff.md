# Review Report

## Context

- PR: not created yet (branch `feat/seo-technical-basics`)
- Base SHA: `2afdd8c63a2c95ba2326baf1f2665e970cc8709f` (`origin/main`)
- Head SHA: `42e8610501bac1958284be884bacf58bf1c96c75`
- Reviewer model: `deepseek-v4.1-flash` (session default)
- Reasoning: low/default (not overridden)
- Context budget: <=300k
- Review round: `R2`
- Review pass: `diff`

## R1 Fix Re-check

1. Compose/Render did not forward `SITE_URL` — **Fixed.** Compose config renders it; `render.yaml` declares it; smoke test recreates the container with it.
2. HTTPS origin became `http` behind a TLS terminator — **Fixed for the primary path.** nginx map preserves a single-valued `https`; `RENDER_EXTERNAL_URL` fallback added; docs updated.
3. Tests not isolated from ambient `SITE_URL` — **Fixed.** 10/10 and 86/86 with ambient variables exported.
4. Non-http(s) `SITE_URL` — **Fixed.** Protocol check plus regression test.
5. `X-Forwarded-Proto` trusted from any peer — **Fixed for direct Node**; the nginx hop still trusts any client (P3 below).

## Findings

### [P3] nginx map drops comma-separated X-Forwarded-Proto — nginx.conf:86-90

Trigger: a TLS terminator appends rather than replaces, producing `X-Forwarded-Proto: https, http`. The anchored map regexes match neither, so `default $scheme` (`http`) is forwarded and Node never sees the list.

Impact: chained proxies can still advertise `http` on an HTTPS site.

Fix: match the first token (`~*^https`, `~*^http` in that order) and add a Docker assertion with a comma header.

### [P3] Client-supplied X-Forwarded-Proto is trusted through nginx — nginx.conf:86-90,106

Trigger: a client reaches nginx directly with `X-Forwarded-Proto: https`/`http`. The map copies it, Node trusts the loopback peer.

Impact: scheme-only; Host is validated and XML-escaped. The default Compose loopback bind limits exposure. With public caching, a wrong variant may persist.

Fix: honor the header only from a trusted edge (realip/CIDR map), or require `SITE_URL` when nginx is not behind a trusted terminator; document the constraint.

### [P3] Documentation states the SITE_URL fallback order backwards — README.md:108, README.ru.md:72

Trigger: operator on Render reads the env table.

Impact: docs say "request origin, then RENDER_EXTERNAL_URL"; code prefers `RENDER_EXTERNAL_URL` before the request origin. Misleading for custom domains.

Fix: write "SITE_URL, then RENDER_EXTERNAL_URL, then the request origin".

## Verification

- Commands: full diff inspection; `routes.test.ts` 10/10 (clean and ambient env); server suite 86/86; `pnpm test:web` 378/378; typecheck; `docker compose config`; `nginx -t`; empirical map test.
- Device/runtime: macOS; Node v22.22.0; Docker 29.2.1.
- Result: R1 fixes verified; no P0/P1/P2 regressions.

## Residual Risk

- Real Render/TLS edge not exercised.
- Full Docker smoke stops at the pre-existing MRP catalog assertion; new SEO assertions run before it.
- No automated test for an upstream `X-Forwarded-Proto` header through nginx.
- Invalid `SITE_URL` does not fall back to `RENDER_EXTERNAL_URL`.
- `robots.txt`/`sitemap.xml` are cached `public, max-age=3600` with no `Vary`.
- OG lacks `og:url`/`og:image`; JSON-LD lacks `url` (optional).

## Decision

- `pass`
