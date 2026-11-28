/*
 * Natives for vendor APIs: com.nokia.mid.sound.Sound, com.nokia.mid.ui.multipointtouch
 * and the pixel helpers of com.siemens.mp.ui.Image / com.siemens.mp.lcdui.Image.
 * Java side: runtime/j2me/src/nokia and runtime/j2me/src/siemens.
 * Written for this project, Apache-2.0 (see the repository LICENSE).
 *
 * Load after bld/main-all.js and bld/media.js (uses Native, NativeMap, asyncImpl, MIDP,
 * WebAudioTinySynth and the shared AudioContext). Without Native it only defines the
 * converters, which the node tests use.
 */
var VendorCompat = (function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Nokia Smart Messaging ringtone (OTT) -> Standard MIDI File
  // ---------------------------------------------------------------------------

  // <beats-per-minute> values indexed by the 5-bit tempo instruction.
  var TEMPO_BPM = [25, 28, 31, 35, 40, 45, 50, 56, 63, 70, 80, 90, 100, 112, 125, 140,
    160, 180, 200, 225, 250, 285, 320, 355, 400, 450, 500, 565, 635, 715, 800, 900];
  var PPQ = 96;
  var NOTE_TICKS = [4 * PPQ, 2 * PPQ, PPQ, PPQ / 2, PPQ / 4, PPQ / 8]; // full .. 1/32
  var PROGRAM = 80; // GM "Lead 1 (square)": closest to a phone buzzer
  var CMD_RINGING_TONE = 0x25, CMD_UNICODE = 0x22, CMD_SOUND = 0x1d;

  function BitReader(bytes) {
    this.bytes = bytes;
    this.pos = 0;
  }
  BitReader.prototype.read = function (n) {
    var v = 0;
    for (var i = 0; i < n; i++, this.pos++) {
      var b = this.bytes[this.pos >> 3];
      if (b === undefined) throw new RangeError("OTT data truncated");
      v = v << 1 | b >> 7 - (this.pos & 7) & 1;
    }
    return v;
  };
  BitReader.prototype.align = function () {
    this.pos = this.pos + 7 & ~7;
  };

  function readInstruction(r) {
    var op = r.read(3);
    switch (op) {
      case 1: return { op: 1, note: r.read(4), dur: r.read(3), spec: r.read(2) };
      case 2: return { op: 2, v: r.read(2) }; // scale
      case 3: return { op: 3, v: r.read(2) }; // style
      case 4: return { op: 4, v: r.read(5) }; // tempo
      case 5: return { op: 5, v: r.read(4) }; // volume
    }
    throw new Error("OTT: bad instruction " + op);
  }

  // Returns [{usPerQuarter}] tempo items and [{note, ticks, gate, velocity}] note items in order.
  function parseSong(r, unicode) {
    var type = r.read(3);
    if (type === 1) { // basic song: skip the title
      var titleLength = r.read(4);
      r.pos += titleLength * (unicode ? 16 : 8);
    } else if (type !== 2) { // 2 = temporary song, no title
      throw new Error("OTT: unsupported song type " + type);
    }
    var patterns = r.read(8);
    var defined = [];
    // Defaults of the Smart Messaging spec: scale-2 (A = 880 Hz), natural style, 63 bpm.
    // The volume default is left to the phone; use the loudest level.
    var st = { scale: 1, style: 0, volume: 15 };
    var items = [{ usPerQuarter: usPerQuarter(63) }];
    for (var p = 0; p < patterns; p++) {
      if (r.read(3) !== 0) throw new Error("OTT: bad pattern header");
      var id = r.read(2), loop = r.read(4), count = r.read(8);
      var body = defined[id] || [];
      if (count > 0) {
        body = [];
        for (var i = 0; i < count; i++) body.push(readInstruction(r));
        defined[id] = body;
      }
      // loop = extra repetitions; 15 means "forever" and is played once (Sound.play does looping).
      var times = loop === 15 ? 1 : loop + 1;
      for (var t = 0; t < times; t++) {
        for (var k = 0; k < body.length; k++) emit(body[k], st, items);
      }
    }
    return items;
  }

  function emit(ins, st, items) {
    switch (ins.op) {
      case 2: st.scale = ins.v; return;
      case 3: st.style = ins.v; return;
      case 4: items.push({ usPerQuarter: usPerQuarter(TEMPO_BPM[ins.v]) }); return;
      case 5: st.volume = ins.v; return;
    }
    var ticks = NOTE_TICKS[Math.min(ins.dur, 5)];
    if (ins.spec === 1) ticks = ticks * 3 / 2;
    else if (ins.spec === 2) ticks = ticks * 7 / 4;
    else if (ins.spec === 3) ticks = ticks * 2 / 3;
    ticks = Math.round(ticks);
    var gate = st.style === 1 ? ticks : st.style === 2 ? ticks >> 1 : ticks - Math.max(1, ticks >> 4);
    var rest = ins.note === 0 || ins.note > 12 || st.volume === 0;
    items.push({
      note: rest ? -1 : 60 + 12 * st.scale + ins.note - 1, // scale-1 C = middle C (A4 = 440 Hz)
      ticks: ticks,
      gate: gate,
      velocity: Math.round(st.volume * 127 / 15)
    });
  }

  // WebAudioTinySynth reads the tempo back as floor(60e6 / us); flooring here makes that the exact bpm.
  function usPerQuarter(bpm) {
    return Math.floor(60e6 / bpm);
  }

  function writeVar(out, v) {
    var stack = [v & 0x7f];
    while ((v >>>= 7) > 0) stack.push(v & 0x7f | 0x80);
    while (stack.length) out.push(stack.pop());
  }

  // Format 0 SMF with one track: program change, then the items (see parseSong). The song ends with an
  // all-notes-off controller because WebAudioTinySynth drops the end-of-track meta event: without a last
  // event at the end, trailing rests would not count towards the playing time.
  function buildMidi(items) {
    var trk = [0, 0xc0, PROGRAM];
    var pending = 0;
    items.forEach(function (it) {
      if (it.usPerQuarter) {
        writeVar(trk, pending);
        pending = 0;
        trk.push(0xff, 0x51, 3, it.usPerQuarter >> 16 & 255, it.usPerQuarter >> 8 & 255, it.usPerQuarter & 255);
      } else if (it.note < 0) {
        pending += it.ticks;
      } else {
        writeVar(trk, pending);
        trk.push(0x90, it.note, it.velocity);
        writeVar(trk, it.gate);
        trk.push(0x80, it.note, 0);
        pending = it.ticks - it.gate;
      }
    });
    writeVar(trk, pending);
    trk.push(0xb0, 123, 0, 0, 0xff, 0x2f, 0);
    var head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, PPQ >> 8, PPQ & 255,
      0x4d, 0x54, 0x72, 0x6b, trk.length >>> 24, trk.length >> 16 & 255, trk.length >> 8 & 255, trk.length & 255];
    return new Uint8Array(head.concat(trk));
  }

  function ottToMidi(bytes) {
    var r = new BitReader(bytes);
    var commands = r.read(8);
    var unicode = false;
    for (var c = 0; c < commands; c++) {
      var cmd = r.read(7);
      if (cmd === CMD_SOUND) return buildMidi(parseSong(r, unicode));
      if (cmd === CMD_RINGING_TONE || cmd === CMD_UNICODE) {
        unicode = unicode || cmd === CMD_UNICODE;
        r.align();
        continue;
      }
      break;
    }
    throw new Error("OTT: no <sound> command");
  }

  // A tone of |freq| Hz for |ms| milliseconds; 1 tick = 1 ms. freq 0 is silence.
  function toneToMidi(freq, ms) {
    var items = [{ usPerQuarter: PPQ * 1000 }];
    var note = freq > 0 ? Math.max(0, Math.min(127, Math.round(69 + 12 * Math.log(freq / 440) / Math.LN2))) : -1;
    items.push({ note: note, ticks: ms, gate: ms, velocity: 127 });
    return buildMidi(items);
  }

  function startsWith(bytes, text, at) {
    for (var i = 0; i < text.length; i++) {
      if (bytes[(at || 0) + i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }
  function isMidi(bytes) {
    return startsWith(bytes, "MThd");
  }
  function isWav(bytes) {
    return startsWith(bytes, "RIFF") && startsWith(bytes, "WAVE", 8);
  }

  var api = { ottToMidi: ottToMidi, toneToMidi: toneToMidi, isMidi: isMidi, isWav: isWav };
  if (typeof Native === "undefined") return api;

  // ---------------------------------------------------------------------------
  // com.nokia.mid.sound.Sound
  // One sound per format plays at a time (getConcurrentSoundCount() == 1): starting another
  // one stops the earlier, as the Nokia UI API describes for limited implementations.
  // ---------------------------------------------------------------------------

  var SYNTH_VOLUME = 0.5; // WebAudioTinySynth's default master volume, used for gain -1
  var synth = null, midiOwner = null, wavOwner = null, pollTimer = 0;

  function SoundPeer() {
    this.kind = null; // "midi" | "wav"
    this.midi = null;
    this.wav = null; // AudioBuffer once decoded
    this.wavFailed = false;
    this.load = null;
    this.gain = -1;
    this.playId = 0;
    this.playing = false;
    this.loopsLeft = 0; // 0 = forever
    this.source = null;
    this.gainNode = null;
    this.waiters = [];
  }

  function volume(gain) {
    return gain < 0 ? SYNTH_VOLUME : SYNTH_VOLUME * gain / 255;
  }

  function finish(peer) {
    if (!peer.playing) return;
    peer.playing = false;
    if (midiOwner === peer) {
      midiOwner = null;
      synth.stopMIDI();
    }
    if (wavOwner === peer) wavOwner = null;
    if (peer.source) {
      var src = peer.source;
      peer.source = null;
      try { src.stop(); } catch (e) {}
    }
    var waiters = peer.waiters;
    peer.waiters = [];
    waiters.forEach(function (resolve) { resolve(0); });
  }

  function pollMidi() {
    if (!midiOwner) {
      clearInterval(pollTimer);
      pollTimer = 0;
      return;
    }
    // play drops to 0 once the last event is scheduled, which is up to the synth's preroll before it sounds.
    if (synth.getPlayStatus().play || synth.getAudioContext().currentTime < synth.playTime) return;
    if (midiOwner.loopsLeft > 1) {
      midiOwner.loopsLeft--;
      synth.playMIDI(); // rewinds: the play position is at the end
    } else {
      finish(midiOwner);
    }
  }

  function startMidi(peer) {
    if (midiOwner) finish(midiOwner);
    if (!synth) synth = new WebAudioTinySynth();
    synth.stopMIDI();
    synth.loadMIDI(peer.midi.buffer.slice(0));
    synth.setLoop(peer.loopsLeft === 0 ? 1 : 0);
    synth.setMasterVol(volume(peer.gain));
    midiOwner = peer;
    synth.playMIDI();
    if (!pollTimer) pollTimer = setInterval(pollMidi, 100);
  }

  function startWavSource(peer) {
    var ctx = new AudioContext(); // bld/media.js makes this the page's shared context
    var src = ctx.createBufferSource();
    src.buffer = peer.wav;
    src.loop = peer.loopsLeft === 0;
    peer.gainNode = ctx.createGain();
    peer.gainNode.gain.value = peer.gain < 0 ? 1 : peer.gain / 255;
    src.connect(peer.gainNode);
    peer.gainNode.connect(ctx.destination);
    src.onended = function () {
      if (peer.source !== src) return;
      peer.source = null;
      if (peer.loopsLeft > 1) {
        peer.loopsLeft--;
        startWavSource(peer);
      } else {
        finish(peer);
      }
    };
    peer.source = src;
    src.start(0);
  }

  function startWav(peer) {
    if (wavOwner) finish(wavOwner);
    wavOwner = peer;
    if (peer.wavFailed) finish(peer);
    else if (peer.wav) startWavSource(peer);
    // else: started by the decode callback in loadData
  }

  function loadData(peer, bytes, type) {
    peer.kind = peer.midi = peer.wav = null;
    peer.wavFailed = false;
    var load = peer.load = {}; // a later init makes this decode stale
    if (isWav(bytes)) {
      peer.kind = "wav";
      new AudioContext().decodeAudioData(bytes.buffer.slice(0)).then(function (buffer) {
        if (peer.load !== load) return;
        peer.wav = buffer;
        if (peer.playing && wavOwner === peer && !peer.source) startWavSource(peer);
      }, function () {
        if (peer.load !== load) return;
        peer.wavFailed = true;
        if (wavOwner === peer) finish(peer);
      });
      return true;
    }
    if (isMidi(bytes)) {
      peer.midi = bytes;
    } else if (type === 1) {
      try {
        peer.midi = ottToMidi(bytes);
      } catch (e) {
        console.warn("Nokia Sound: " + e.message);
        return false;
      }
    } else {
      return false;
    }
    peer.kind = "midi";
    return true;
  }

  function peerOf(addr) {
    var peer = NativeMap.get(addr);
    if (!peer) {
      peer = new SoundPeer();
      setNative(addr, peer);
    }
    return peer;
  }

  var SOUND = "com/nokia/mid/sound/Sound.";
  Native[SOUND + "nInitData.([BI)Z"] = function (addr, dataAddr, type) {
    var peer = peerOf(addr);
    finish(peer);
    var data = J2ME.getArrayFromAddr(dataAddr);
    var bytes = new Uint8Array(data.buffer, data.byteOffset, data.length).slice();
    return loadData(peer, bytes, type) ? 1 : 0;
  };
  Native[SOUND + "nInitTone.(II)V"] = function (addr, freq, ms) {
    var peer = peerOf(addr);
    finish(peer);
    peer.kind = "midi";
    peer.wav = peer.load = null;
    peer.midi = toneToMidi(freq, ms);
  };
  Native[SOUND + "nPlay.(I)I"] = function (addr, loop) {
    var peer = peerOf(addr);
    finish(peer);
    peer.playId++;
    peer.playing = true;
    peer.loopsLeft = loop;
    if (peer.kind === "midi") startMidi(peer);
    else if (peer.kind === "wav") startWav(peer);
    else finish(peer);
    return peer.playId;
  };
  Native[SOUND + "nStop.()V"] = function (addr) {
    var peer = NativeMap.get(addr);
    if (peer) finish(peer);
  };
  Native[SOUND + "nRelease.()V"] = function (addr) {
    var peer = NativeMap.get(addr);
    if (!peer) return;
    finish(peer);
    peer.kind = peer.midi = peer.wav = peer.load = null;
  };
  Native[SOUND + "nSetGain.(I)V"] = function (addr, gain) {
    var peer = peerOf(addr);
    peer.gain = gain;
    if (midiOwner === peer) synth.setMasterVol(volume(gain));
    if (peer.source && peer.gainNode) peer.gainNode.gain.value = gain / 255;
  };
  // Blocks the calling Java thread until play |playId| has ended or was stopped.
  Native[SOUND + "nWaitEnd.(I)I"] = function (addr, playId) {
    var peer = NativeMap.get(addr);
    if (!peer || !peer.playing || peer.playId !== playId) return 0;
    asyncImpl("I", new Promise(function (resolve) { peer.waiters.push(resolve); }));
  };

  // ---------------------------------------------------------------------------
  // com.nokia.mid.ui.multipointtouch.MultipointTouch
  // Tracks every pointer on the game canvas in its own listeners; the single-pointer
  // Canvas events in midp.js are left as they are. Pointer ids are slots 0..max-1.
  // ---------------------------------------------------------------------------

  var POINTER_PRESSED = 1, POINTER_RELEASED = 2, POINTER_DRAGGED = 3;
  var MAX_POINTERS = Math.max(1, Math.min(navigator.maxTouchPoints || 1, 10));
  var touch = { slots: [], byPointer: {}, changed: [], waiter: null, started: false };
  for (var i = 0; i < MAX_POINTERS; i++) touch.slots.push({ x: 0, y: 0, state: POINTER_RELEASED, active: false });

  function markChanged(id) {
    if (touch.changed.indexOf(id) < 0) touch.changed.push(id);
    if (touch.waiter) {
      var resolve = touch.waiter;
      touch.waiter = null;
      resolve(touch.changed.length);
    }
  }

  function onPointer(event) {
    var id = touch.byPointer[event.pointerId];
    var pt = MIDP.getEventPoint(event);
    if (event.type === "pointerdown") {
      if (id !== undefined || event.button > 0) return;
      for (id = 0; id < MAX_POINTERS && touch.slots[id].active; id++);
      if (id === MAX_POINTERS) return;
      touch.byPointer[event.pointerId] = id;
      touch.slots[id].active = true;
      touch.slots[id].state = POINTER_PRESSED;
      try { event.target.setPointerCapture(event.pointerId); } catch (e) {}
    } else {
      if (id === undefined) return;
      var slot = touch.slots[id];
      if (event.type === "pointermove") {
        if (slot.x === pt.x && slot.y === pt.y) return;
        slot.state = POINTER_DRAGGED;
      } else {
        delete touch.byPointer[event.pointerId];
        slot.active = false;
        slot.state = POINTER_RELEASED;
      }
    }
    touch.slots[id].x = pt.x;
    touch.slots[id].y = pt.y;
    markChanged(id);
  }

  var MPT = "com/nokia/mid/ui/multipointtouch/MultipointTouch.";
  function slot(id) {
    return touch.slots[id] || { x: 0, y: 0, state: POINTER_RELEASED };
  }
  Native[MPT + "nStart.()V"] = function () {
    if (touch.started) return;
    touch.started = true;
    var canvas = document.getElementById("canvas");
    ["pointerdown", "pointermove", "pointerup", "pointercancel"].forEach(function (type) {
      canvas.addEventListener(type, onPointer);
    });
  };
  Native[MPT + "getMaxPointers.()I"] = function () {
    return MAX_POINTERS;
  };
  Native[MPT + "getState.(I)I"] = function (addr, id) {
    return slot(id).state;
  };
  Native[MPT + "getX.(I)I"] = function (addr, id) {
    return slot(id).x;
  };
  Native[MPT + "getY.(I)I"] = function (addr, id) {
    return slot(id).y;
  };
  // Blocks the dispatcher thread until some pointer changed; returns how many did.
  Native[MPT + "nWait.()I"] = function () {
    if (touch.changed.length) return touch.changed.length;
    asyncImpl("I", new Promise(function (resolve) { touch.waiter = resolve; }));
  };
  Native[MPT + "nTake.()[I"] = function () {
    var ids = touch.changed;
    touch.changed = [];
    var arrAddr = J2ME.newIntArray(ids.length);
    J2ME.getArrayFromAddr(arrAddr).set(ids);
    return arrAddr;
  };

  // ---------------------------------------------------------------------------
  // Siemens image pixel access. Works on mutable and immutable images alike.
  // ---------------------------------------------------------------------------

  function imageContext(imageAddr) {
    var info = NativeMap.get(getHandle(imageAddr).imageData);
    info.pixels = null; // gfx.js caches decoded pixels per image; the canvas is about to change
    return info.context;
  }

  Native["com/siemens/mp/lcdui/Image.nSetPixel.(Ljavax/microedition/lcdui/Image;III)V"] = function (addr, imageAddr, x, y, argb) {
    var ctx = imageContext(imageAddr);
    var px = ctx.createImageData(1, 1);
    px.data[0] = argb >> 16 & 255;
    px.data[1] = argb >> 8 & 255;
    px.data[2] = argb & 255;
    px.data[3] = argb >>> 24;
    ctx.putImageData(px, x, y);
  };

  // horizontalAxis: flip top <-> bottom; otherwise left <-> right.
  Native["com/siemens/mp/ui/Image.nMirror.(Ljavax/microedition/lcdui/Image;Z)V"] = function (addr, imageAddr, horizontalAxis) {
    var ctx = imageContext(imageAddr);
    var w = ctx.canvas.width, h = ctx.canvas.height;
    if (!w || !h) return;
    var src = ctx.getImageData(0, 0, w, h);
    var dst = ctx.createImageData(w, h);
    var a = new Int32Array(src.data.buffer), b = new Int32Array(dst.data.buffer);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        b[y * w + x] = horizontalAxis ? a[(h - 1 - y) * w + x] : a[y * w + w - 1 - x];
      }
    }
    ctx.putImageData(dst, 0, 0);
  };

  if (typeof stubProperties !== "undefined") {
    stubProperties["com.nokia.mid.ui.multipointtouch.version"] = "1.0";
  }
  return api;
})();
