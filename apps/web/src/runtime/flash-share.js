import { serviceOrigin } from '../service-origin.js'

// WebRTC data plane for Flash shared control. The host captures the Ruffle canvas and sends one peer connection per
// approved guest; the first DataChannel carries keyboard events from that guest into the one running movie.
const CHANNEL = 'xiaochao-keys'
const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }]

/** A deployment can install its own STUN/TURN list before sharing (for example a TURN server behind a strict NAT). */
export function flashIceServers() {
  const configured = globalThis.__XIAOCHAO_ICE_SERVERS__
  return Array.isArray(configured) && configured.length ? configured : DEFAULT_ICE
}

/** Reads the deployment's STUN/TURN list from the app origin; a failed request keeps the default STUN. */
export async function loadFlashIceServers(fetchImpl = (...args) => fetch(...args)) {
  try {
    const response = await fetchImpl(serviceOrigin() + '/__ice', { headers: { accept: 'application/json' } })
    if (!response.ok) return flashIceServers()
    const body = await response.json()
    if (Array.isArray(body?.iceServers) && body.iceServers.length) globalThis.__XIAOCHAO_ICE_SERVERS__ = body.iceServers
  } catch { /* offline: the default STUN is still useful on a LAN */ }
  return flashIceServers()
}

export const FLASH_CHANNEL = CHANNEL
export const FLASH_FRAME_VIDEO = 1
const FRAME_HEADER_BYTES = 1

/** Keep one capture per room and dispose captures that finish after the room closes. */
export async function acquireShareStream(current, valid, capture) {
  if (current.current) return current.current
  const captured = await capture()
  if (!valid() || current.current) {
    if (captured.__xiaochaoFrameTimer) clearInterval(captured.__xiaochaoFrameTimer)
    captured.getTracks().forEach((track) => track.stop())
    return valid() ? current.current : null
  }
  current.current = captured
  return captured
}

/** Binary WS frame payload: one kind byte followed by the JPEG bytes. */
export function flashFrameMessage(bytes, kind = FLASH_FRAME_VIDEO) {
  const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const message = new Uint8Array(FRAME_HEADER_BYTES + payload.length)
  message[0] = kind
  message.set(payload, FRAME_HEADER_BYTES)
  return message
}

export function parseFlashFrame(raw) {
  let bytes
  if (raw instanceof ArrayBuffer) bytes = new Uint8Array(raw)
  else if (ArrayBuffer.isView(raw)) bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  else return null
  if (bytes.length <= FRAME_HEADER_BYTES || bytes[0] !== FLASH_FRAME_VIDEO) return null
  return { kind: bytes[0], payload: bytes.subarray(FRAME_HEADER_BYTES) }
}

/** The WS fallback only needs a readable Ruffle canvas, not WebRTC capture support. */
export function canRelayFlash(playerElement) {
  return Boolean(ruffleCanvas(playerElement))
}

/** Encodes the Ruffle canvas as JPEG frames over the room WebSocket when WebRTC cannot connect. */
export async function startRuffleFrameRelay(playerElement, { send, fps = 12, maxWidth = 640, quality = 0.55, tries = 20, delay = 250 } = {}) {
  let canvas = null
  for (let attempt = 0; attempt < tries && !canvas; attempt += 1) {
    canvas = ruffleCanvas(playerElement)
    if (!canvas) await new Promise((resolve) => setTimeout(resolve, delay))
  }
  if (!canvas) throw new Error('游戏画面还没有准备好，稍后再试')
  const mirror = document.createElement('canvas')
  const width = canvas.width || 640
  const height = canvas.height || 480
  const scale = Math.min(1, maxWidth / width)
  mirror.width = Math.max(1, Math.round(width * scale))
  mirror.height = Math.max(1, Math.round(height * scale))
  const context = mirror.getContext('2d')
  if (!context) throw new Error('无法读取游戏画面')
  let stopped = false
  let busy = false
  const rate = Number.isFinite(fps) && fps > 0 ? fps : 12
  const tick = async () => {
    if (stopped || busy) return
    busy = true
    try {
      context.drawImage(canvas, 0, 0, mirror.width, mirror.height)
      const blob = await new Promise((resolve) => mirror.toBlob(resolve, 'image/jpeg', quality))
      if (stopped || !blob) return
      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (!stopped && bytes.length) send(flashFrameMessage(bytes))
    } catch { /* the movie can rebuild or leave mid-frame */ } finally { busy = false }
  }
  const timer = setInterval(() => { void tick() }, Math.max(16, Math.round(1000 / rate)))
  void tick()
  return {
    stop() {
      if (stopped) return
      stopped = true
      clearInterval(timer)
    },
  }
}

export function ruffleCanvas(playerElement) {
  try {
    if (playerElement?.tagName?.toLowerCase() === 'canvas') return playerElement
    return playerElement?.shadowRoot?.querySelector('canvas') || null
  } catch { return null }
}

/** Waits for Ruffle to create its canvas; a share can be started just after the movie becomes playable. */
export async function captureRuffleStream(playerElement, { frames = 30, tries = 20, delay = 250 } = {}) {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const canvas = ruffleCanvas(playerElement)
    if (canvas?.captureStream) {
      // Draw into a 2D mirror: Ruffle renders through WebGL, and a WebGL canvas does not reliably push frames while
      // its tab is in the background. The mirror keeps a steady 30 fps stream for the guest.
      const mirror = document.createElement('canvas')
      mirror.width = canvas.width || 640
      mirror.height = canvas.height || 480
      const context = mirror.getContext('2d')
      const timer = setInterval(() => {
        try { context.drawImage(canvas, 0, 0, mirror.width, mirror.height) } catch { /* the movie may be rebuilding */ }
      }, Math.max(16, Math.round(1000 / frames)))
      const stream = mirror.captureStream(frames)
      if (stream.getVideoTracks().length) {
        stream.__xiaochaoFrameTimer = timer
        stream.__xiaochaoMirror = mirror
        return stream
      }
      clearInterval(timer)
    }
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
  throw new Error('游戏画面还没有准备好，稍后再试')
}

export function readKeyMessage(raw) {
  let value
  try { value = JSON.parse(raw) } catch { return null }
  if (!value || value.type !== 'key') return null
  if (value.action !== 'down' && value.action !== 'up') return null
  if (typeof value.code !== 'string' || !value.code || value.code.length > 40) return null
  return { action: value.action, code: value.code }
}

export function keyMessage(action, code) {
  return JSON.stringify({ type: 'key', action, code })
}

/** A guest pointer event on the shared picture: action is down/move/up/cancel and x/y are 0..1 inside the game image. */
export function pointerMessage(action, x, y) {
  return JSON.stringify({ type: 'pointer', action, x: Math.min(1, Math.max(0, Number(x) || 0)), y: Math.min(1, Math.max(0, Number(y) || 0)) })
}

/** Reads either a key or a pointer message from the DataChannel. */
export function readInputMessage(raw) {
  let value
  try { value = JSON.parse(raw) } catch { return null }
  if (!value || typeof value !== 'object') return null
  if (value.type === 'key') {
    if (value.action !== 'down' && value.action !== 'up') return null
    if (typeof value.code !== 'string' || !value.code || value.code.length > 40) return null
    return { type: 'key', action: value.action, code: value.code }
  }
  if (value.type === 'pointer') {
    if (!['down', 'move', 'up', 'cancel'].includes(value.action)) return null
    const x = Number(value.x)
    const y = Number(value.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return { type: 'pointer', action: value.action, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }
  }
  return null
}

export async function createHostPeer({ stream, audioStream, guestId, send, onKey, onPointer, onState }) {
  const pc = new RTCPeerConnection({ iceServers: flashIceServers() })
  const channel = pc.createDataChannel(CHANNEL, { ordered: true })
  channel.onmessage = (event) => {
    const input = readInputMessage(event.data)
    if (!input) return
    if (input.type === 'key') onKey?.(input)
    else onPointer?.(input)
  }
  channel.onopen = () => onState?.('open')
  channel.onclose = () => onState?.('closed')
  for (const track of stream.getTracks()) pc.addTrack(track, stream)
  // Keep both kinds in one MediaStream: the guest's video element then has one source with picture and sound.
  if (audioStream) for (const track of audioStream.getAudioTracks()) { stream.addTrack(track); pc.addTrack(track, stream) }
  pc.onicecandidate = (event) => {
    if (event.candidate) send({ type: 'candidate', candidate: event.candidate.toJSON() }, guestId)
  }
  pc.onconnectionstatechange = () => onState?.(pc.connectionState)
  const start = async () => {
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    send({ type: 'offer', sdp: pc.localDescription }, guestId)
  }
  return { pc, channel, start, close: () => pc.close() }
}

export async function acceptGuestOffer({ sdp, send, onStream, onState }) {
  const pc = new RTCPeerConnection({ iceServers: flashIceServers() })
  const channel = { current: null }
  pc.ontrack = (event) => onStream?.(event.streams?.[0] || new MediaStream([event.track]))
  pc.ondatachannel = (event) => {
    if (event.channel.label !== CHANNEL) return
    channel.current = event.channel
    event.channel.onopen = () => onState?.('open')
    event.channel.onclose = () => onState?.('closed')
  }
  pc.onicecandidate = (event) => {
    if (event.candidate) send({ type: 'candidate', candidate: event.candidate.toJSON() })
  }
  pc.onconnectionstatechange = () => onState?.(pc.connectionState)
  try {
    await pc.setRemoteDescription(sdp)
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    send({ type: 'answer', sdp: pc.localDescription })
    return { pc, channel, close: () => pc.close() }
  } catch (error) {
    pc.close()
    throw error
  }
}

export async function acceptAnswer(pc, sdp) {
  if (pc.signalingState === 'stable') return
  await pc.setRemoteDescription(sdp)
}

export async function acceptCandidate(pc, candidate) {
  if (!candidate) return
  try { await pc.addIceCandidate(candidate) } catch { /* a candidate after close is not an error */ }
}

export function canShareFlash(playerElement) {
  return Boolean(ruffleCanvas(playerElement)?.captureStream && globalThis.RTCPeerConnection)
}
