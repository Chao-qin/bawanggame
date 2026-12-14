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
    const response = await fetchImpl('/__ice', { headers: { accept: 'application/json' } })
    if (!response.ok) return flashIceServers()
    const body = await response.json()
    if (Array.isArray(body?.iceServers) && body.iceServers.length) globalThis.__XIAOCHAO_ICE_SERVERS__ = body.iceServers
  } catch { /* offline: the default STUN is still useful on a LAN */ }
  return flashIceServers()
}

export const FLASH_CHANNEL = CHANNEL

export function ruffleCanvas(playerElement) {
  try { return playerElement?.shadowRoot?.querySelector('canvas') || null } catch { return null }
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

export async function createHostPeer({ stream, audioStream, guestId, send, onKey, onState }) {
  const pc = new RTCPeerConnection({ iceServers: flashIceServers() })
  const channel = pc.createDataChannel(CHANNEL, { ordered: true })
  channel.onmessage = (event) => {
    const key = readKeyMessage(event.data)
    if (key) onKey?.(key)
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
  await pc.setRemoteDescription(sdp)
  const answer = await pc.createAnswer()
  await pc.setLocalDescription(answer)
  send({ type: 'answer', sdp: pc.localDescription })
  return { pc, channel, close: () => pc.close() }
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