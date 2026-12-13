// Public origin of a deployment. RENDER_EXTERNAL_URL is set by Render; SITE_URL names a custom domain explicitly and
// wins when both are present and valid, so a service moved behind its own domain keeps one canonical origin. An
// unparsable SITE_URL falls through to the platform origin instead of silently disabling both features that read this.
export function configuredOrigin(env: NodeJS.ProcessEnv = process.env) {
  for (const candidate of [env.SITE_URL, env.RENDER_EXTERNAL_URL]) {
    const configured = candidate?.trim()
    if (!configured) continue
    try {
      const url = new URL(configured)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
    } catch {
      // Try the next candidate.
    }
  }
  return null
}

// Host headers are echoed into HTML and robots.txt/sitemap.xml, so only characters that can appear in a host:port
// (including bracketed IPv6 addresses) are accepted.
export const HOST = /^[A-Za-z0-9.\-:[\]]+$/
