import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const project = 'bawang-smoke-' + randomUUID().slice(0, 8)
const filename = project + '.jar'
const jarPath = new URL('../games/jar/' + filename, import.meta.url)
// A stored ZIP containing META-INF/MANIFEST.MF with MIDlet-Name: Smoke Java.
const jar = Buffer.from('UEsDBBQAAAAAANy+c10F55o+LgAAAC4AAAAUAAAATUVUQS1JTkYvTUFOSUZFU1QuTUZNYW5pZmVzdC1WZXJzaW9uOiAxLjAKTUlEbGV0LU5hbWU6IFNtb2tlIEphdmEKUEsBAhQDFAAAAAAA3L5zXQXnmj4uAAAALgAAABQAAAAAAAAAAAAAAIABAAAAAE1FVEEtSU5GL01BTklGRVNULk1GUEsFBgAAAAABAAEAQgAAAGAAAAAAAA==', 'base64')
let fixtureCreated = false

function compose(args, stdio = 'inherit', extraEnv = {}) {
  return execFileSync('docker', ['compose', '-p', project, '-f', 'compose.yaml', ...args], {
    cwd: root,
    // SITE_URL is cleared so the default run asserts the request-origin path; the override test sets it explicitly.
    env: { ...process.env, WEB_BIND: '127.0.0.1', WEB_PORT: '0', SITE_URL: '', ...extraEnv },
    encoding: 'utf8',
    stdio,
  })
}

try {
  compose(['up', '--build', '-d', '--wait', '--wait-timeout', '60'])
  let base = 'http://' + compose(['port', 'web', '8080'], 'pipe').trim()
  async function request(path, options = {}, status = 200) {
    const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(10000), ...options })
    assert.equal(response.status, status, path)
    return response
  }

  // fetch() rewrites Host, so a retired-domain request goes through the raw client.
  function requestAs(host, path, status = 200) {
    return new Promise((resolve, reject) => {
      const url = new URL(path, base)
      const request = httpRequest(
        { host: url.hostname, port: url.port, path: url.pathname + url.search, headers: { host } },
        response => {
          const chunks = []
          response.on('data', chunk => chunks.push(chunk))
          response.on('end', () => {
            assert.equal(response.statusCode, status, `${host}${path}`)
            const headers = new Map(Object.entries(response.headers)
              .map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value ?? '')]))
            resolve({
              headers: { get: key => headers.get(key.toLowerCase()) ?? null },
              body: Buffer.concat(chunks).toString('utf8'),
            })
          })
        },
      )
      request.on('error', reject)
      request.end()
    })
  }

  const html = await (await request('/')).text()
  assert.match(html, /<link rel="canonical" href="\/" \/>/)
  assert.match(html, /property="og:title"/)
  const robots = await request('/robots.txt')
  assert.match(robots.headers.get('content-type') || '', /^text\/plain/)
  assert.match(await robots.text(), /Sitemap: http:\/\/[^\s]+\/sitemap\.xml/)
  const sitemap = await request('/sitemap.xml')
  assert.match(sitemap.headers.get('content-type') || '', /^application\/xml/)
  assert.match(await sitemap.text(), /<loc>http:\/\/[^\s]+\/<\/loc>/)

  // Compose must forward SITE_URL into the container; recreate with it set and check both generated files.
  compose(['up', '-d', '--wait', '--wait-timeout', '60'], 'inherit', { SITE_URL: 'https://smoke.example' })
  base = 'http://' + compose(['port', 'web', '8080'], 'pipe').trim()
  assert.match(await (await request('/robots.txt')).text(), /Sitemap: https:\/\/smoke\.example\/sitemap\.xml/)
  assert.match(await (await request('/sitemap.xml')).text(), /<loc>https:\/\/smoke\.example\/<\/loc>/)

  const entry = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
  assert.ok(entry, 'The homepage references the built JavaScript')
  await (await request(entry)).arrayBuffer()
  assert.match(await (await request('/config/localjars.js')).text(), /LocalJars/)
  const keypadCanvas = await request('/keypad-canvas.js')
  assert.match(keypadCanvas.headers.get('content-type') || '', /javascript/)
  assert.match(await keypadCanvas.text(), /KeypadCanvas|drawKeypadCanvas/)
  assert.equal((await request('/ruffle/ruffle.js')).headers.get('content-type'), 'text/javascript; charset=utf-8')
  const ruffleLoader = await (await request('/ruffle/ruffle.js')).text()
  for (const wasm of ruffleLoader.match(/ruffle_web[\w-]*\.[A-Z0-9]{8}\.wasm/g) ?? assert.fail('ruffle.js names its wasm modules')) {
    const response = await request('/ruffle/' + wasm)
    assert.equal(response.headers.get('content-type'), 'application/wasm')
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable')
    await response.arrayBuffer()
  }
  const font = await request('/ruffle/fonts/NotoSansSC-Regular-subset.otf?v=smoke')
  assert.equal(font.headers.get('content-type'), 'font/otf')
  assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0, 4).toString(), 'OTTO')
  const swf = Buffer.from(await (await request('/flash/fruit-madness.swf')).arrayBuffer())
  assert.match(swf.subarray(0, 3).toString(), /^(FWS|CWS|ZWS)$/)
  assert.deepEqual(await (await request('/maopao/hall/manifest.json')).json(), [])

  await writeFile(jarPath, jar, { flag: 'wx', mode: 0o644 })
  fixtureCreated = true
  const games = await (await request('/__jars')).json()
  assert.equal(games.find((game) => game.file === filename)?.name, 'Smoke Java')
  assert.deepEqual(Buffer.from(await (await request('/jar/' + filename)).arrayBuffer()), jar)
  compose(['exec', '-T', 'web', 'sh', '-ec', 'test "$(id -u)" -ne 0 && test ! -w /app/games/jar'])

  const preflight = await request('/__52java/download', {
    method: 'OPTIONS',
    headers: { Origin: 'http://example.test', 'Access-Control-Request-Method': 'GET' },
  }, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*')
  await (await request('/__52java/download', {}, 400)).json()

  // Retired domains. The list repeats the same host with a port, different case and a stray space on purpose: nginx
  // rejects a map with two identical keys, so a duplicate would keep the whole container from starting.
  compose(['up', '-d', '--wait', '--wait-timeout', '60'], 'inherit', {
    SITE_URL: 'https://smoke.example',
    LEGACY_HOSTS: 'old.example, OLD.Example:8443',
  })
  base = 'http://' + compose(['port', 'web', '8080'], 'pipe').trim()
  const map = compose(['exec', '-T', 'web', 'cat', '/tmp/nginx/legacy-hosts.map'], 'pipe')
  assert.equal(map.match(/"old\.example"/g)?.length, 1, 'a normalized duplicate is written once')
  assert.doesNotMatch(map, /8443|OLD\.Example/, 'the port and the original case never reach the map')

  const notice = await requestAs('old.example', '/')
  assert.equal(notice.headers.get('cache-control'), 'no-store')
  assert.match(notice.body, /smoke\.example/)
  assert.equal((await requestAs('old.example', '/index.html')).headers.get('cache-control'), 'no-store')
  // Escaped spellings resolve to the same document, and a port nginx strips before matching must still reach the
  // notice instead of a 500 from the upstream.
  assert.equal((await requestAs('old.example', '/%2Findex.html')).headers.get('cache-control'), 'no-store')
  assert.equal((await requestAs('old.example:abc', '/')).headers.get('cache-control'), 'no-store')
  // Everything but the document keeps the static handling of the live domain.
  assert.equal((await requestAs('old.example', entry)).headers.get('cache-control'), 'public, max-age=31536000, immutable')
  assert.match((await requestAs('old.example', '/robots.txt')).body, /Sitemap: https:\/\/smoke\.example\/sitemap\.xml/)
  await requestAs('old.example', '/no-such-file', 404)
  assert.equal((await requestAs('live.example', '/')).headers.get('cache-control'), 'no-cache')

  console.log('Docker Web smoke passed')
} finally {
  try {
    if (fixtureCreated) await unlink(jarPath)
  } finally {
    compose(['down', '--rmi', 'local'])
  }
}
