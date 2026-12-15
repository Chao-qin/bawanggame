/* Real TURN relay check: two RTCPeerConnections in one page, forced to relay, exchange a DataChannel message.
 *
 * Explicit credentials:
 *   TURN_URL="turn:host:3478,turn:host:3478?transport=tcp" TURN_USER=... TURN_PASS=... \
 *   VERIFY_BASE_URL=http://127.0.0.1:5173/ pnpm verify:turn
 *
 * Or let the app sign them (needs TURN_SECRET on the server, i.e. /__ice returns TURN entries):
 *   VERIFY_BASE_URL=https://your.host/ pnpm verify:turn
 *
 * This is the check to run on a public deployment: a successful run proves the relay is reachable through the
 * firewall/NAT and that data actually traverses it, not just that credentials were signed.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9377)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:5173/'
const PROFILE = `/tmp/xiaochao-verify-turn-${process.pid}`
const TIMEOUT = Number(process.env.VERIFY_TURN_TIMEOUT_MS || 30_000)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu',
  '--no-first-run', '--no-default-browser-check', '--lang=zh-CN',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank',
], { stdio: 'ignore' })
const exited = new Promise((resolve) => chrome.once('close', resolve))
fs.rmSync(PROFILE, { recursive: true, force: true })

let ws
let nextId = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 60_000)
  pending.set(id, { resolve, reject, timer })
  ws.send(JSON.stringify({ id, method, params }))
})
ws = new WebSocket((await (async () => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      if (tabs.length) return tabs[0].webSocketDebuggerUrl
    } catch {}
    await sleep(100)
  }
  throw new Error('Chrome did not start')
})()))
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  const entry = message.id && pending.get(message.id)
  if (!entry) return
  pending.delete(message.id)
  clearTimeout(entry.timer)
  if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
  else entry.resolve(message.result)
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  return result.result.value
}

const explicit = process.env.TURN_URL
const script = `(async () => {
  const explicit = ${JSON.stringify(explicit || '')}
  const user = ${JSON.stringify(process.env.TURN_USER || '')}
  const pass = ${JSON.stringify(process.env.TURN_PASS || '')}
  let iceServers
  if (explicit) {
    const urls = explicit.split(',').map((value) => value.trim()).filter(Boolean)
    iceServers = [{ urls, username: user, credential: pass }]
  } else {
    const response = await fetch('/__ice', { cache: 'no-store' })
    if (!response.ok) return { ok: false, error: \`/__ice returned \${response.status}\` }
    const data = await response.json()
    iceServers = Array.isArray(data?.iceServers) ? data.iceServers : []
  }
  const turn = iceServers.some((server) => [].concat(server.urls || []).some((url) => /^turns?:/.test(url)))
  if (!turn) return { ok: false, error: 'no TURN server configured (only STUN or empty)' }
  const config = { iceServers, iceTransportPolicy: 'relay' }
  const a = new RTCPeerConnection(config)
  const b = new RTCPeerConnection(config)
  const relay = { a: 0, b: 0 }
  const gathered = { a: Promise.resolve(), b: Promise.resolve() }
  const buffered = { a: [], b: [] }
  const deliver = (key, candidate) => {
    const pc = key === 'a' ? a : b
    if (!pc.remoteDescription) { buffered[key].push(candidate); return }
    pc.addIceCandidate(candidate).catch(() => {})
  }
  const flush = (key) => {
    const pc = key === 'a' ? a : b
    for (const candidate of buffered[key].splice(0)) pc.addIceCandidate(candidate).catch(() => {})
  }
  const iceErrors = []
  const gather = (pc, key) => new Promise((resolve) => {
    pc.onicecandidateerror = (event) => iceErrors.push({ key, code: event.errorCode, text: event.errorText, url: event.url })
    pc.onicecandidate = (event) => {
      if (!event.candidate) { resolve(); return }
      if (event.candidate.type === 'relay') relay[key] += 1
      deliver(key === 'a' ? 'b' : 'a', event.candidate)
    }
  })
  gathered.a = gather(a, 'a')
  gathered.b = gather(b, 'b')
  const channel = a.createDataChannel('relay-check')
  const opened = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DataChannel did not open')), 10_000)
    channel.onopen = () => { clearTimeout(timer); resolve() }
  })
  const received = new Promise((resolve) => {
    b.ondatachannel = (event) => { event.channel.onmessage = (message) => resolve(String(message.data)) }
  })
  const connected = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('connection did not become connected (ice=' + a.iceConnectionState + ', relay=' + relay.a + '/' + relay.b + ', errors=' + JSON.stringify(iceErrors) + ')')), ${TIMEOUT})
    a.onconnectionstatechange = () => {
      if (a.connectionState === 'connected') { clearTimeout(timer); resolve() }
      if (a.connectionState === 'failed') { clearTimeout(timer); reject(new Error('connection failed')) }
    }
  })
  const offer = await a.createOffer()
  await a.setLocalDescription(offer)
  await gathered.a
  await b.setRemoteDescription(offer)
  flush('b')
  const answer = await b.createAnswer()
  await b.setLocalDescription(answer)
  await gathered.b
  await a.setRemoteDescription(answer)
  flush('a')
  await connected
  await opened
  channel.send('relay-ok')
  const message = await Promise.race([received, new Promise((_, reject) => setTimeout(() => reject(new Error('DataChannel message timeout')), 5000))])
  const stats = await a.getStats()
  let localType = '', remoteType = '', protocol = ''
  stats.forEach((entry) => {
    if (entry.type !== 'candidate-pair' || entry.state !== 'succeeded') return
    const local = stats.get(entry.localCandidateId)
    const remote = stats.get(entry.remoteCandidateId)
    localType = local?.candidateType || ''
    remoteType = remote?.candidateType || ''
    protocol = local?.protocol || ''
  })
  a.close(); b.close()
  return { ok: message === 'relay-ok' && localType === 'relay' && remoteType === 'relay', message, localType, remoteType, protocol, relay }
})().catch((error) => ({ ok: false, error: String(error?.message || error) }))`

let outcome = { ok: false, error: 'not started' }
try {
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url: BASE_URL })
  await sleep(1200)
  outcome = await evaluate(script)
} catch (error) {
  outcome = { ok: false, error: String(error?.message || error) }
}
console.log(JSON.stringify(outcome, null, 2))
try { ws.close() } catch {}
chrome.kill('SIGTERM')
await Promise.race([exited, sleep(2000)])
if (!outcome.ok) process.exitCode = 1