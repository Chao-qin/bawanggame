// Ruffle plays through Web Audio. Before it creates its graph we wrap `AudioNode.connect` so every node that reaches
// the context destination is also sent to a MediaStreamAudioDestinationNode; that stream's audio track joins the
// host's WebRTC peer, while the local speakers keep their normal connection.
let installed = false
let stream = null
let targetProto = null
let originalConnect = null

export function installFlashAudioCapture(win = globalThis) {
  if (installed) return audioCapture()
  const proto = win.AudioNode?.prototype
  if (!proto || typeof proto.connect !== 'function' || typeof win.MediaStream !== 'function') return audioCapture()
  const original = proto.connect
  const destinations = new WeakMap()
  stream = new win.MediaStream()
  proto.connect = function connect(destination, ...rest) {
    const result = original.call(this, destination, ...rest)
    try {
      if (destination === this.context?.destination && typeof this.context.createMediaStreamDestination === 'function') {
        let media = destinations.get(this.context)
        if (!media) {
          media = this.context.createMediaStreamDestination()
          destinations.set(this.context, media)
          for (const track of media.stream.getAudioTracks()) stream.addTrack(track)
        }
        original.call(this, media)
      }
    } catch { /* an audio graph that is closing must not break the game */ }
    return result
  }
  installed = true
  targetProto = proto
  originalConnect = original
  return audioCapture()
}

/** Restores the prototype on exit: one Flash session must not mirror every later Web Audio graph into a dead stream. */
export function uninstallFlashAudioCapture() {
  if (installed && targetProto && originalConnect) targetProto.connect = originalConnect
  try { for (const track of stream?.getTracks?.() || []) track.stop() } catch { /* already stopped */ }
  installed = false
  stream = null
  targetProto = null
  originalConnect = null
}

function audioCapture() {
  return {
    get stream() { return stream },
    uninstall: uninstallFlashAudioCapture,
    hasAudio: () => Boolean(stream?.getAudioTracks?.().length),
  }
}

/** Waits briefly for the first sound; a silent menu still shares video and keys. */
export async function waitForAudioTrack(target, timeout = 1500) {
  if (!target || target.getAudioTracks().length) return Boolean(target?.getAudioTracks().length)
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => { if (!done) { done = true; target.removeEventListener?.('addtrack', onTrack); clearTimeout(timer); resolve(value) } }
    const onTrack = () => finish(true)
    const timer = setTimeout(() => finish(target.getAudioTracks().length > 0), timeout)
    target.addEventListener?.('addtrack', onTrack, { once: true })
  })
}
