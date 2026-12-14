import assert from 'node:assert/strict'
import test from 'node:test'
import { installFlashAudioCapture, uninstallFlashAudioCapture, waitForAudioTrack } from './flash-audio.js'

test('the audio hook mirrors destination connections and restores the prototype on exit', () => {
  class FakeNode {}
  const original = function connect(destination) { this.destination = destination; return destination }
  FakeNode.prototype.connect = original
  class FakeStream {
    constructor() { this.tracks = [] }
    addTrack(track) { this.tracks.push(track) }
    getAudioTracks() { return this.tracks }
    getTracks() { return this.tracks }
  }
  const win = { AudioNode: FakeNode, MediaStream: FakeStream }
  const capture = installFlashAudioCapture(win)
  assert.equal(typeof FakeNode.prototype.connect, 'function')
  assert.notEqual(FakeNode.prototype.connect, original)
  assert.equal(capture.hasAudio(), false)

  const context = {
    destination: { id: 'speakers' },
    createMediaStreamDestination() {
      const track = { kind: 'audio', stopped: false, stop() { this.stopped = true } }
      return { stream: { getAudioTracks: () => [track] } }
    },
  }
  const node = Object.assign(new FakeNode(), { context })
  node.connect(context.destination)
  assert.equal(capture.hasAudio(), true)
  assert.equal(capture.stream.getAudioTracks().length, 1)

  capture.uninstall()
  assert.equal(FakeNode.prototype.connect, original)
  assert.equal(capture.stream, null)
  assert.equal(capture.stream?.getAudioTracks?.().length, undefined)
})

test('waiting for a silent graph times out without rejecting', async () => {
  const stream = { getAudioTracks: () => [], addEventListener: () => {}, removeEventListener: () => {} }
  assert.equal(await waitForAudioTrack(stream, 10), false)
})
