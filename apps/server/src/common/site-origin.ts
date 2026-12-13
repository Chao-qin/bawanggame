// Public origin of a deployment. RENDER_EXTERNAL_URL is set by Render; SITE_URL names a custom domain explicitly and
// wins when both are present, so a service moved behind its own domain keeps one canonical origin.
export function configuredOrigin(env: NodeJS.ProcessEnv = process.env) {
  const configured = env.SITE_URL?.trim() || env.RENDER_EXTERNAL_URL?.trim()
  if (!configured) return null
  try {
    const url = new URL(configured)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

// Host headers are echoed into HTML and robots.txt/sitemap.xml, so only characters that can appear in a host:port
// (including bracketed IPv6 addresses) are accepted.
export const HOST = /^[A-Za-z0-9.\-:[\]]+$/
