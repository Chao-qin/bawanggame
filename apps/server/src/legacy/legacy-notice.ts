// A retired domain keeps answering until it is switched off, so a page arriving there explains the move instead of
// loading an app that will disappear without notice. LEGACY_HOSTS names those domains (comma or line separated, ports
// ignored) and SITE_URL names the origin they move to; nginx renders the same list into its divert map (see start.sh),
// so both layers agree and the notice also works when Node runs without nginx.

const DEFAULT_SECONDS = 5
const MIN_SECONDS = 1
const MAX_SECONDS = 30

// A legacy domain may still be exposed as host:port through a reverse proxy, so the port never takes part in matching.
// Configured values and request hosts are normalized separately because nginx treats them differently: a configured
// entry is only rendered by start.sh when it is a bare host with an optional numeric port, while nginx's $host strips
// any port (numeric or not) and one trailing dot before it reaches the map. Only bare IPv6 literals keep their
// brackets: nginx does not canonicalize them, so a spelling such as [0:0:0:0:0:0:0:1] must be configured verbatim.
function normalizeHost(value: string, requestHost = false) {
  const host = requestHost ? value.trim().toLowerCase().replace(/\.(?=$|:)/, '') : value.trim().toLowerCase()
  if (!host) return ''
  const bracketed = (requestHost ? /^\[([0-9a-f:.]+)](?::[^:]*)?$/ : /^\[([0-9a-f:.]+)](?::\d+)?$/).exec(host)
  if (bracketed) return `[${bracketed[1]}]`
  const bare = (requestHost ? host.replace(/:.*$/, '') : host.replace(/:\d+$/, '')).replace(/\.$/, '')
  return /^[a-z0-9.-]+$/.test(bare) ? bare : ''
}

export function legacyHosts(env: NodeJS.ProcessEnv = process.env) {
  const hosts = new Set<string>()
  // A list pasted into a shell or a dashboard often arrives with line breaks; start.sh splits on the same separators.
  for (const part of String(env.LEGACY_HOSTS ?? '').split(/[,\r\n]+/)) {
    const normalized = normalizeHost(part)
    if (normalized) hosts.add(normalized)
  }
  return hosts
}

export function isLegacyHost(host: string | undefined, hosts: Set<string>) {
  return host ? hosts.has(normalizeHost(host, true)) : false
}

// A notice that points back at the host serving it would reload the same document forever. SITE_URL is meant to be
// the new origin, but a copy-paste mistake must not take a site down.
export function isMigrationTarget(host: string | undefined, origin: string) {
  try {
    return !!host && normalizeHost(host, true) === normalizeHost(new URL(origin).host, true)
  } catch {
    return false
  }
}

export function redirectSeconds(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Number.parseInt(String(env.LEGACY_REDIRECT_SECONDS ?? ''), 10)
  if (!Number.isFinite(parsed)) return DEFAULT_SECONDS
  return Math.min(Math.max(parsed, MIN_SECONDS), MAX_SECONDS)
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
}

// Inline JSON so a target containing </script> cannot end the block; the URL is already constrained to an origin.
function scriptString(value: string) {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

export function migrationNoticeHtml(options: { target: string; seconds: number }) {
  const target = options.target
  const href = escapeHtml(target)
  const seconds = options.seconds
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#f5f5f5" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#161616" media="(prefers-color-scheme: dark)">
<title>本站已迁移到新域名</title>
<link rel="canonical" href="${href}/">
<style>
:root {
  color-scheme: light dark;
  --bg: #f5f5f5;
  --fg: #1a1a1a;
  --muted: #5f5f5f;
  --accent: #c8362c;
  --line: #dcdcdc;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #161616; --fg: #f2f2f2; --muted: #a8a8a8; --accent: #ff6b5e; --line: #2e2e2e; }
}
* { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--bg);
  color: var(--fg);
  font: 16px/1.6 -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
main { width: 100%; max-width: 420px; }
h1 { margin: 0 0 12px; font-size: 20px; line-height: 1.4; }
p { margin: 0 0 12px; color: var(--muted); }
a { color: var(--accent); overflow-wrap: anywhere; }
.url { color: var(--fg); font-weight: 600; }
.countdown { color: var(--fg); font-variant-numeric: tabular-nums; }
.button {
  display: inline-block;
  margin-top: 8px;
  padding: 12px 20px;
  border-radius: 999px;
  background: var(--accent);
  color: #fff;
  font-weight: 600;
  text-decoration: none;
}
.button:focus-visible { outline: 2px solid var(--fg); outline-offset: 3px; }
.rule { height: 1px; margin: 20px 0; background: var(--line); border: 0; }
</style>
</head>
<body>
<main>
  <h1>本站已迁移到新域名</h1>
  <p>新地址：<a class="url" href="${href}/">${href}</a></p>
  <p>旧域名将不再维护，随时可能停止访问，请更新收藏夹。</p>
  <hr class="rule">
  <p><span class="countdown" id="countdown">${seconds}</span> 秒后自动跳转。</p>
  <a class="button" href="${href}/" id="go">立即前往</a>
</main>
<script>
(function () {
  var target = ${scriptString(target)};
  var left = ${seconds};
  var label = document.getElementById('countdown');
  var timer = window.setInterval(function () {
    left -= 1;
    if (left <= 0) {
      window.clearInterval(timer);
      window.location.replace(target + window.location.search + window.location.hash);
      return;
    }
    if (label) label.textContent = String(left);
  }, 1000);
  document.getElementById('go').addEventListener('click', function (event) {
    event.preventDefault();
    window.location.replace(target + window.location.search + window.location.hash);
  });
})();
</script>
</body>
</html>
`
}
