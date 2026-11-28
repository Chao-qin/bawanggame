// PicoAudio (libs/PicoAudio.min.js) behind the WebAudioTinySynth calls that kernel/midp/media.js and bld/media.js
// make: loadMIDI, playMIDI, stopMIDI, locateMIDI, setMasterVol, setLoop, getAudioContext and the song (timebase and
// tempo events, the only parts read), maxTick, playTick, playing, loop and actx fields. Media.newSynth() creates it
// when a game's 「MIDI 音源」 setting is PicoAudio.
function PicoSynth() {
  var self = this, pico = new PicoAudio();
  // All instances share one AudioContext (browsers cap how many can be open, and none is ever closed).
  // The first instance generates the noise samples; later ones reuse them.
  PicoSynth.context = PicoSynth.context || new AudioContext();
  pico.init({ audioContext: PicoSynth.context, picoAudio: PicoSynth.shared });
  PicoSynth.shared = PicoSynth.shared || pico;
  this.pico = pico;
  this.actx = pico.context;
  this.song = null;
  this.maxTick = 0;
  this.playTick = 0;
  this.playing = 0;
  this.loop = 0;
  this.masterVol = 0.5;
  pico.addEventListener("songEnd", function () {
    if (self.loop) return; // PicoAudio restarts the song itself
    self.playing = 0;
    self.playTick = self.maxTick;
  });
}

// MIDIControl sends short MIDI messages straight to the player's synth (kernel/midp/midp.js midiSynth). PicoAudio
// has no public call for that, so they go to a TinySynth of this player's own: the notes sound, but channel volume
// and program changes do not reach the song PicoAudio is playing.
PicoSynth.prototype.send = function (msg) {
  if (!this.direct) this.direct = new WebAudioTinySynth();
  this.direct.send(msg);
};

PicoSynth.prototype.loadMIDI = function (data) {
  var parsed = this.pico.parseSMF(new Uint8Array(data));
  this.pico.setData(parsed);
  // TinySynth's timebase is four times the ticks per quarter note and its tempo events are {t: tick, m: [0xff51, bpm]}.
  // PicoAudio ends its tempo track with an entry at the song length.
  this.song = {
    timebase: parsed.header.resolution * 4,
    ev: parsed.tempoTrack.slice(0, -1).map(function (e) {
      return { t: e.timing, m: [65361, e.value] };
    })
  };
  this.maxTick = parsed.songLength;
  this.playTick = 0;
  this.playing = 0;
};

PicoSynth.prototype.playMIDI = function () {
  if (!this.song) return;
  if (this.playTick >= this.maxTick) this.locateMIDI(0);
  this.pico.play();
  this.playing = 1;
};

PicoSynth.prototype.stopMIDI = function () {
  if (this.playing) {
    var at = this.pico.getTiming(this.actx.currentTime - this.pico.states.startTime);
    this.playTick = Math.min(this.maxTick, Math.round(at));
  }
  this.pico.pause();
  this.playing = 0;
};

// Like TinySynth: move to a tick and keep playing if it was playing.
PicoSynth.prototype.locateMIDI = function (tick) {
  var playing = this.playing;
  this.pico.initStatus();
  this.pico.setStartTime(this.pico.getTime(tick));
  this.playTick = tick;
  this.playing = 0;
  if (playing) this.playMIDI();
};

// TinySynth's default master volume is 0.5; PicoAudio's is 1.
PicoSynth.prototype.setMasterVol = function (v) {
  if (v != undefined) this.masterVol = v;
  this.pico.setMasterVolume(this.masterVol * 2);
};

PicoSynth.prototype.setLoop = function (n) {
  this.loop = n;
  this.pico.setLoop(!!n);
};

PicoSynth.prototype.getAudioContext = function () {
  return this.actx;
};
