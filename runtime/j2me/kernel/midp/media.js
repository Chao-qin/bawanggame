var Media = {};
Media.ContentTypes = {memory:[], file:["audio/ogg", "audio/x-wav", "audio/mpeg", "image/jpeg", "image/png", "audio/amr"], http:["audio/x-wav", "audio/mpeg", "image/jpeg", "image/png", "audio/amr"], https:["audio/x-wav", "audio/mpeg", "image/jpeg", "image/png", "audio/amr"], rtp:[], rtsp:[], capture:[]};
Media.ListCache = {create:function(data) {
  var id = this._nextId;
  this._cached[id] = data;
  if (++this._nextId > 65535) {
    this._nextId = 0;
  }
  return id;
}, get:function(id) {
  return this._cached[id];
}, remove:function(id) {
  delete this._cached[id];
}, _cached:{}, _nextId:1};
Media.extToFormat = new Map([["mp3", "MPEG_layer_3"], ["jpg", "JPEG"], ["jpeg", "JPEG"], ["png", "PNG"], ["wav", "wav"], ["ogg", "ogg"], ["mp4", "MPEG4"], ["webm", "WebM"], ["amr", "amr"]]);
Media.contentTypeToFormat = new Map([["audio/ogg", "ogg"],["audio/midi", "mid"], ["audio/mid", "mid"],["audio/amr", "amr"], ["audio/x-wav", "wav"], ["audio/mpeg", "MPEG_layer_3"], ["image/jpeg", "JPEG"], ["image/png", "PNG"], ["video/mp4", "MPEG4"], ["video/webm", "WebM"]]);
Media.formatToContentType = new Map;
var datas = Media.contentTypeToFormat;
for (var i = 0; i < datas.length; i++) {
  var elem=datas[i];
  Media.formatToContentType.set(elem[1], elem[0]);
}
Media.supportedAudioFormats = ["MPEG_layer_3", "wav", "amr", "ogg", "mid"];
Media.supportedImageFormats = ["JPEG", "PNG"];
Media.supportedVideoFormats = ["MPEG4", "WebM"];
Media.EVENT_MEDIA_END_OF_MEDIA = 1;
Media.EVENT_MEDIA_SNAPSHOT_FINISHED = 11;
Media.convert3gpToAmr = function(inBuffer) {
  var outBuffer = new Uint8Array(inBuffer.length);
  var AMR_HEADER = "#!AMR\n";
  outBuffer.set((new TextEncoder("utf-8")).encode(AMR_HEADER));
  var outOffset = AMR_HEADER.length;
  var textDecoder = new TextDecoder("utf-8");
  var inOffset = 0;
  while (inOffset + 8 < inBuffer.length) {
    var size = 0;
    for (var i = 0;i < 4;i++) {
      size = inBuffer[inOffset + i] + (size << 8);
    }
    var type = textDecoder.decode(inBuffer.subarray(inOffset + 4, inOffset + 8));
    if (type === "mdat" && inOffset + size <= inBuffer.length) {
      var data = inBuffer.subarray(inOffset + 8, inOffset + size);
      outBuffer.set(data, outOffset);
      outOffset += data.length;
    }
    inOffset += size;
  }
  if (outOffset === AMR_HEADER.length) {
    console.warn("Failed to extract AMR from 3GP file.");
  }
  return outBuffer.subarray(0, outOffset);
};
Native["com/sun/mmedia/DefaultConfiguration.nListContentTypesOpen.(Ljava/lang/String;)I"] = function(addr, protocolAddr) {
  var protocol = J2ME.fromStringAddr(protocolAddr);
  var types = [];
  if (protocol) {
    types = Media.ContentTypes[protocol].slice();
    if (!types) {
      console.warn("Unknown protocol type: " + protocol);
      return 0;
    }
  } else {
    for (var p in Media.ContentTypes) {
      Media.ContentTypes[p].forEach(function(type) {
        if (types.indexOf(type) === -1) {
          types.push(type);
        }
      });
    }
  }
  if (types.length == 0) {
    return 0;
  }
  return Media.ListCache.create(types);
};
Native["com/sun/mmedia/DefaultConfiguration.nListContentTypesNext.(I)Ljava/lang/String;"] = function(addr, hdlr) {
  var cached = Media.ListCache.get(hdlr);
  if (!cached) {
    console.error("Invalid hdlr: " + hdlr);
    return J2ME.Constants.NULL;
  }
  var s = cached.shift();
  return s ? J2ME.newString(s) : J2ME.Constants.NULL;
};
Native["com/sun/mmedia/DefaultConfiguration.nListContentTypesClose.(I)V"] = function(addr, hdlr) {
  Media.ListCache.remove(hdlr);
};
Native["com/sun/mmedia/DefaultConfiguration.nListProtocolsOpen.(Ljava/lang/String;)I"] = function(addr, mimeAddr) {
  var mime = J2ME.fromStringAddr(mimeAddr);
  var protocols = [];
  for (var protocol in Media.ContentTypes) {
    if (!mime || Media.ContentTypes[protocol].indexOf(mime) >= 0) {
      protocols.push(protocol);
    }
  }
  if (!protocols.length) {
    return 0;
  }
  return Media.ListCache.create(protocols);
};
Native["com/sun/mmedia/DefaultConfiguration.nListProtocolsNext.(I)Ljava/lang/String;"] = function(addr, hdlr) {
  var cached = Media.ListCache.get(hdlr);
  if (!cached) {
    console.error("Invalid hdlr: " + hdlr);
    return J2ME.Constants.NULL;
  }
  var s = cached.shift();
  return s ? J2ME.newString(s) : J2ME.Constants.NULL;
};
Native["com/sun/mmedia/DefaultConfiguration.nListProtocolsClose.(I)V"] = function(addr, hdlr) {
  Media.ListCache.remove(hdlr);
};
Media.PlayerCache = {};
// MIDI player per game (settings 「MIDI 音源」): "tinysynth" (libs/webaudio-tinysynth.min.js) or "pico"
// (libs/picoaudio-synth.js, PicoAudio behind the same calls). panel.js sets it before the game starts.
Media.midiPlayer = "tinysynth";
var spareTinySynths = [];
var sparePicoSynths = [];
Media.newSynth = function() {
  if (Media.midiPlayer === "pico" && window.PicoSynth) {
    return sparePicoSynths.pop() || new PicoSynth();
  }
  if (spareTinySynths.length) {
    return spareTinySynths.pop();
  }
  var synth = new WebAudioTinySynth();
  while (window.PicoSynth && synth instanceof PicoSynth) { // bld/media.js pools closed players' synths of both kinds
    Media.releaseSynth(synth);
    synth = new WebAudioTinySynth();
  }
  return synth;
};
// A closed player's PicoSynth, kept for the next player instead of being dropped.
Media.releaseSynth = function(synth) {
  if (sparePicoSynths.indexOf(synth) < 0) {
    sparePicoSynths.push(synth);
  }
};
// Switching restarts each loaded MIDI track from the beginning on the new player, playing again if it was playing.
Media.setMidiPlayer = function(kind) {
  if (kind === Media.midiPlayer) {
    return;
  }
  Media.midiPlayer = kind;
  Object.keys(Media.PlayerCache).forEach(function(id) {
    var p = Media.PlayerCache[id], old = p.tinysynth;
    if (!old || !old.song) {
      return;
    }
    var playing = old.playing;
    p.pause();
    if (!(window.PicoSynth && old instanceof PicoSynth)) {
      spareTinySynths.push(old); // a tinysynth keeps its timers running, so reuse it rather than drop it
    } else {
      Media.releaseSynth(old);
    }
    p.tinysynth = Media.newSynth();
    p.tinysynth.loadMIDI(p.data.slice(0, p.contentSize).buffer);
    p.tinysynth.setLoop(old.loop);
    p.setMediaTime(0);
    if (playing) {
      p.start();
    }
  });
};
function AudioPlayer(playerContainer) {
  this.playerContainer = playerContainer;
  this.messageHandlers = {mediaTime:[], duration:[]};
  this.sender = DumbPipe.open("audioplayer", {}, function(message) {
    switch(message.type) {
      case "end":
        MIDP.sendEndOfMediaEvent(this.playerContainer.pId, message.duration);
        break;
      case "mediaTime":
      ;
      case "duration":
        var f = this.messageHandlers[message.type].shift();
        if (f) {
          f(message.data);
        }
        break;
      default:
        console.error("Unknown audioplayer message type: " + message.type);
        break;
    }
  }.bind(this));
  this.paused = true;
  this.loaded = false;
  this.volume = 100;
  this.muted = false;
  this.isVideoControlSupported = false;
  this.isVolumeControlSupported = true;
}
AudioPlayer.prototype.realize = function() {
  return Promise.resolve(1);
};
AudioPlayer.prototype.start = function() {
  if(this.mimeType =="audio/midi" || this.mimeType =="audio/mid" )
  {
    //midiplayer.start();
    return;
  }
  if (this.playerContainer.contentSize == 0) {
    console.warn("Cannot start playing.");
    return;
  }
  var array = null;
  if (!this.loaded) {
    var data = this.playerContainer.data.subarray(0, this.playerContainer.contentSize);
    var array = Array.prototype.slice.call(data);
    array.constructor = Array;
    this.loaded = true;
  }
  this.sender({type:"start", contentType:this.playerContainer.contentType, data:array});
  this.paused = false;
};
AudioPlayer.prototype.pause = function() {
  if(this.mimeType =="audio/midi" || this.mimeType =="audio/mid" )
  {
    //midiplayer.pause();
    return;
  }
  if (this.paused) {
    return;
  }
  this.sender({type:"pause"});
  this.paused = true;
};
AudioPlayer.prototype.resume = function() {
  if(this.mimeType =="audio/midi" || this.mimeType =="audio/mid" )
  {
    //midiplayer.pause();
    return;
  }
  if (!this.paused) {
    return;
  }
  this.sender({type:"play"});
  this.paused = false;
};
AudioPlayer.prototype.close = function() {
  if(this.mimeType =="audio/midi" || this.mimeType =="audio/mid" )
  {
    //aAudio.stop();
    //midiplayer.stop();
    return;
  }
  this.sender({type:"close"});
  this.paused = true;
  this.loaded = false;
  DumbPipe.close(this.sender);
};
AudioPlayer.prototype.getMediaTime = function() {
  return new Promise(function(resolve, reject) {
    this.sender({type:"getMediaTime"});
    this.messageHandlers.mediaTime.push(function(data) {
      resolve(data);
    });
  }.bind(this));
};
AudioPlayer.prototype.setMediaTime = function(ms) {
  this.sender({type:"setMediaTime", data:ms});
  return ms;
};
AudioPlayer.prototype.getVolume = function() {
  return this.volume;
};
AudioPlayer.prototype.setVolume = function(level) {
  if (level < 0) {
    level = 0;
  } else {
    if (level > 100) {
      level = 100;
    }
  }
  this.sender({type:"setVolume", data:level});
  this.volume = level;
  return level;
};
AudioPlayer.prototype.getMute = function() {
  return this.muted;
};
AudioPlayer.prototype.setMute = function(mute) {
  this.muted = mute;
  this.sender({type:"setMute", data:mute});
};
AudioPlayer.prototype.getDuration = function() {
  return new Promise(function(resolve, reject) {
    this.sender({type:"getDuration"});
    this.messageHandlers.duration.push(function(data) {
      resolve(data);
    });
  }.bind(this));
};
function ImagePlayer(playerContainer) {
  this.url = playerContainer.url;
  this.image = new Image;
  this.image.style.position = "absolute";
  this.image.style.visibility = "hidden";
  this.isVideoControlSupported = true;
  this.isVolumeControlSupported = false;
}
ImagePlayer.prototype.realize = function() {
  var ctx = $.ctx;
  var p = new Promise(function(resolve, reject) {
    this.image.onload = resolve.bind(null, 1);
    this.image.onerror = function() {
      ctx.setAsCurrentContext();
      reject($.newMediaException("Failed to load image"));
    };
    if (this.url.startsWith("file")) {
      this.image.src = URL.createObjectURL(fs.getBlob(this.url.substring(7)));
    } else {
      this.image.src = this.url;
    }
  }.bind(this));
  p.catch(function() {
  }).then(function() {
    if (!this.image.src) {
      return;
    }
    URL.revokeObjectURL(this.image.src);
  }.bind(this));
  return p;
};
ImagePlayer.prototype.start = function() {
};
ImagePlayer.prototype.pause = function() {
};
ImagePlayer.prototype.close = function() {
  if (this.image.parentNode) {
    this.image.parentNode.removeChild(this.image);
  }
};
ImagePlayer.prototype.getMediaTime = function() {
  return -1;
};
ImagePlayer.prototype.getWidth = function() {
  return this.image.naturalWidth;
};
ImagePlayer.prototype.getHeight = function() {
  return this.image.naturalHeight;
};
ImagePlayer.prototype.setLocation = function(x, y, w, h) {
  this.image.style.left = x + "px";
  this.image.style.top = y + "px";
  this.image.style.width = w + "px";
  this.image.style.height = h + "px";
  document.getElementById("display").appendChild(this.image);
};
ImagePlayer.prototype.setVisible = function(visible) {
  this.image.style.visibility = visible ? "visible" : "hidden";
};
function VideoPlayer(playerContainer) {
  this.playerContainer = playerContainer;
  this.video = document.createElement("video");
  this.video.style.position = "absolute";
  this.video.style.visibility = "hidden";
  this.isVideoControlSupported = true;
  this.isVolumeControlSupported = true;
  this.isPlaying = false;
}
VideoPlayer.prototype.realize = function() {
  var ctx = $.ctx;
  var p = new Promise(function(resolve, reject) {
    this.video.addEventListener("canplay", function onCanPlay() {
      this.video.removeEventListener("canplay", onCanPlay);
      resolve(1);
    }.bind(this));
    this.video.onerror = function() {
      ctx.setAsCurrentContext();
      reject($.newMediaException("Failed to load video"));
    };
    if (this.playerContainer.url.startsWith("file")) {
      this.video.src = URL.createObjectURL(fs.getBlob(this.playerContainer.url.substring(7)), {type:this.playerContainer.contentType});
    } else {
      this.video.src = this.playerContainer.url;
    }
  }.bind(this));
  p.catch(function() {
  }).then(function() {
    if (!this.video.src) {
      return;
    }
    URL.revokeObjectURL(this.video.src);
  }.bind(this));
  return p;
};
VideoPlayer.prototype.start = function() {
  if (this.video.style.visibility === "hidden") {
    this.isPlaying = true;
  } else {
    this.video.play();
  }
};
VideoPlayer.prototype.pause = function() {
  this.video.pause();
  this.isPlaying = false;
};
VideoPlayer.prototype.close = function() {
  if (this.video.parentNode) {
    this.video.parentNode.removeChild(this.video);
  }
  this.pause();
};
VideoPlayer.prototype.getMediaTime = function() {
  return Math.round(this.video.currentTime * 1E3);
};
VideoPlayer.prototype.getWidth = function() {
  return this.video.videoWidth;
};
VideoPlayer.prototype.getHeight = function() {
  return this.video.videoHeight;
};
VideoPlayer.prototype.setLocation = function(x, y, w, h) {
  this.video.style.left = x + "px";
  this.video.style.top = y + "px";
  this.video.style.width = w + "px";
  this.video.style.height = h + "px";
  document.getElementById("display").appendChild(this.video);
};
VideoPlayer.prototype.setVisible = function(visible) {
  this.video.style.visibility = visible ? "visible" : "hidden";
  if (visible && this.isPlaying) {
    this.video.play();
  }
};
VideoPlayer.prototype.getVolume = function() {
  return Math.floor(this.video.volume * 100);
};
VideoPlayer.prototype.setVolume = function(level) {
  if (level < 0) {
    level = 0;
  } else {
    if (level > 100) {
      level = 100;
    }
  }
  this.video.volume = level / 100;
  return level;
};
function ImageRecorder(playerContainer) {
  this.playerContainer = playerContainer;
  this.sender = null;
  this.width = -1;
  this.height = -1;
  this.isVideoControlSupported = true;
  this.isVolumeControlSupported = false;
  this.realizeResolver = null;
  this.snapshotData = null;
  this.ctx = $.ctx;
}
ImageRecorder.prototype.realize = function() {
  return new Promise(function(resolve, reject) {
    this.realizeResolver = resolve;
    this.realizeRejector = reject;
    this.sender = DumbPipe.open("camera", {}, this.recipient.bind(this));
  }.bind(this));
};
ImageRecorder.prototype.recipient = function(message) {
  switch(message.type) {
    case "initerror":
      this.ctx.setAsCurrentContext();
      if (message.name == "PermissionDeniedError") {
        this.realizeRejector($.newSecurityException("Not permitted to init camera"));
      } else {
        this.realizeRejector($.newMediaException("Failed to init camera, no camera?"));
      }
      this.realizeResolver = null;
      this.realizeRejector = null;
      this.sender({type:"close"});
      break;
    case "gotstream":
      this.width = message.width;
      this.height = message.height;
      this.realizeResolver(1);
      this.realizeResolver = null;
      this.realizeRejector = null;
      break;
    case "snapshot":
      this.snapshotData = new Int8Array(message.data.byteLength);
      this.snapshotData.set(new Int8Array(message.data));
      MIDP.sendMediaSnapshotFinishedEvent(this.playerContainer.pId);
      break;
  }
};
ImageRecorder.prototype.start = function() {
};
ImageRecorder.prototype.pause = function() {
};
ImageRecorder.prototype.close = function() {
  this.sender({type:"close"});
};
ImageRecorder.prototype.getMediaTime = function() {
  return -1;
};
ImageRecorder.prototype.getWidth = function() {
  return this.width;
};
ImageRecorder.prototype.getHeight = function() {
  return this.height;
};
ImageRecorder.prototype.setLocation = function(x, y, w, h) {
  var displayContainer = document.getElementById("display-container");
  this.sender({type:"setPosition", x:x + displayContainer.offsetLeft, y:y + displayContainer.offsetTop, w:w, h:h});
};
ImageRecorder.prototype.setVisible = function(visible) {
  this.sender({type:"setVisible", visible:visible});
};
ImageRecorder.prototype.startSnapshot = function(imageType) {
  var type = imageType ? this.playerContainer.getEncodingParam(imageType) : "image/jpeg";
  if (type === "jpeg") {
    type = "image/jpeg";
  }
  this.sender({type:"snapshot", imageType:type});
};
ImageRecorder.prototype.getSnapshotData = function(imageType) {
  return this.snapshotData;
};
function PlayerContainer(url, pId) {
  this.url = url;
  this.pId = pId;
  this.mediaFormat = url ? this.guessFormatFromURL(url) : "UNKNOWN";
  this.contentType = "";
  this.wholeContentSize = -1;
  this.contentSize = 0;
  this.loadSize = 0;
  this.data = null;
  this.player = null;
  this.audioCtx = new AudioContext()
  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
  }
  else if(midimode==3)
  {
    this.audio= new Audio();
  }
  //this.amr = new BenzAMRRecorder();
  console.log("PlayerContainer",this.pId);
}
PlayerContainer.DEFAULT_BUFFER_SIZE = 1024 * 1024;
PlayerContainer.prototype.isImageCapture = function() {
  return !!(this.url && this.url.startsWith("capture://image"));
};
PlayerContainer.prototype.isAudioCapture = function() {
  return !!(this.url && this.url.startsWith("capture://audio"));
};
PlayerContainer.prototype.getEncodingParam = function(url) {
  var encoding = null;
  var idx = url.indexOf("encoding=");
  if (idx > -1) {
    var encodingKeyPair = url.substring(idx).split("&")[0].split("=");
    encoding = encodingKeyPair.length == 2 ? encodingKeyPair[1] : encoding;
  }
  return encoding;
};
PlayerContainer.prototype.guessFormatFromURL = function() {
  if (this.isAudioCapture()) {
    var encoding = "audio/ogg" || this.getEncodingParam(this.url);
    var format = Media.contentTypeToFormat.get(encoding);
    return format || "UNKNOWN";
  }
  if (this.isImageCapture()) {
    return "JPEG";
  }
  return Media.extToFormat.get(this.url.substr(this.url.lastIndexOf(".") + 1)) || "UNKNOWN";
};
PlayerContainer.prototype.realize = function(contentType) {
  return new Promise(function(resolve, reject) {
    if (contentType) {
      this.contentType = contentType;
      this.mediaFormat = Media.contentTypeToFormat.get(contentType) || this.mediaFormat;

      console.log("mediaFormat-",this.mediaFormat);
      if (this.mediaFormat === "UNKNOWN") {
        console.warn("Unsupported content type: " + contentType);
        resolve(0);
        return;
      }
    } else {
      this.contentType = Media.formatToContentType.get(this.mediaFormat);
    }
    if (Media.supportedAudioFormats.indexOf(this.mediaFormat) !== -1) {
      if(this.mediaFormat=="mid")
      {

      }
      this.player = new AudioPlayer(this);

      if (this.isAudioCapture()) {
        this.audioRecorder = new AudioRecorder(contentType);
      }
      this.player.realize().then(resolve);
    } else {
      if (Media.supportedImageFormats.indexOf(this.mediaFormat) !== -1) {
        if (this.isImageCapture()) {
          this.player = new ImageRecorder(this);
        } else {
          this.player = new ImagePlayer(this);
        }
        this.player.realize().then(resolve, reject);
      } else {
        if (Media.supportedVideoFormats.indexOf(this.mediaFormat) !== -1) {
          this.player = new VideoPlayer(this);
          this.player.realize().then(resolve, reject);
        } else {
          console.warn("Unsupported media format (" + this.mediaFormat + ") for " + this.url);
          resolve(0);
        }
      }
    }
  }.bind(this));
};
PlayerContainer.prototype.close = function() {
  var format = this.getMediaFormat(); // bld/media.js sniffs the format from this.data
  this.data = null;
  if(format!='mid')
  {
    if(format=='amr')
    {

      this.amr.stop();
      return;
    }
    if(this.source && this.source.stop)
    {
      this.source.stop();
    }
    return;
  }
  if (this.player) {
    this.player.close();
  }

  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
    if(this.tinysynth)
    {
      this.tinysynth.stopMIDI();
    }
  }
  else if(midimode==3){
    if(this.audio)
    {
      this.audio.stop();
    }
  }
};
PlayerContainer.prototype.getMediaTime = function() {

  if(this.getMediaFormat()=='amr')
  {
    return this.amr.getCurrentPosition()*100*10000;
  }
  if(midimode==2)
  {
    //console.log(this.tinysynth.getAudioContext().currentTime);
    if(this.tinysynth){
      return this.tinysynth.getAudioContext().currentTime*100*10000;;
    }
  }
  if(midimode==3)
  {
    if(this.audio)
    {
      this.audio.currentTime*100*10000;;
    }
  }

  //console.log("this.audioCtx.currentTime",this.audioCtx.currentTime);
  return this.audioCtx.currentTime*100*10000;;
  //return this.player.getMediaTime();
};

PlayerContainer.prototype.setMediaTime = function(longtime) {
   console.log('setMediaTime ',longtime)

   if(this.getMediaFormat()=='amr')
   {
      console.log(longtime/100/10000)
       this.amr.setPosition(longtime/100/10000);
       return longtime;
  }
  if(midimode==2)
  {
    //console.log(this.tinysynth.getAudioContext().currentTime);
    if(this.tinysynth){
        this.tinysynth.getAudioContext().currentTime=longtime;
        return this.tinysynth.getAudioContext().currentTime;
    }
  }
  if(midimode==3)
  {
    if(this.audio)
    {
      this.audio.currentTime = longtime/100/10000;
      return longtime;
    }
  }

  //console.log(this.audioCtx.currentTime);

  //  this.source = this.audioCtx.createBufferSource();
  //   this.source.buffer = this.wavBuffer;
  //   this.source.connect(this.audioCtx.destination);
  if(this.source)
  {
    this.source.stop();
  }
    this.audioCtx = new AudioContext()
    console.log(this.audioCtx.currentTime)
    return longtime;
    //  console.log('  this.audioCtx.currentTime ',  this.audioCtx.currentTime)
  //return this.player.getMediaTime();
};
PlayerContainer.prototype.getBufferSize = function() {
  return this.wholeContentSize === -1 ? PlayerContainer.DEFAULT_BUFFER_SIZE : this.wholeContentSize;
};
PlayerContainer.prototype.getMediaFormat = function() {
  if (this.contentSize === 0) {
    return this.mediaFormat;
  }
  var headerString = util.decodeUtf8(this.data.subarray(0, 50));
  if (headerString.indexOf("#!AMR\n") === 0) {
    return "amr";
  }
  if (headerString.indexOf("RIFF") === 0 && headerString.indexOf("WAVE") === 8) {
    return "wav";
  }
  if (headerString.indexOf("MThd") === 0) {
    return "mid";
  }
  if (headerString.indexOf("OggS") === 0) {
    return "ogg";
  }
  return this.mediaFormat;
};
PlayerContainer.prototype.getContentType = function() {
  return this.contentType;
};
PlayerContainer.prototype.isHandledByDevice = function() {
  return this.url !== null && Media.supportedAudioFormats.indexOf(this.mediaFormat) === -1;
};
PlayerContainer.prototype.isVideoControlSupported = function() {
  return this.player.isVideoControlSupported;
};
PlayerContainer.prototype.isVolumeControlSupported = function() {
  return this.player.isVolumeControlSupported;
};

function convertDataURIToBinary(base64data) {
  var raw = window.atob(base64data);
  var rawLength = raw.length;
  var array = new Uint8Array(new ArrayBuffer(rawLength));
  for (i = 0; i < rawLength; i++) {
      array[i] = raw.charCodeAt(i) & 0xff;
  }
  return array;
}

{
  var context = new AudioContext();
  function concatenateAudioBuffers(buffer1, buffer2) {
    if(!buffer1)
    {
      return buffer2;
    }
    if (!buffer1 || !buffer2) {
        console.log("no buffers!");
        return null;
    }

    if (buffer1.numberOfChannels != buffer2.numberOfChannels) {
        console.log("number of channels is not the same!");
        return null;
    }

    if (buffer1.sampleRate != buffer2.sampleRate) {
        console.log("sample rates don't match!");
        return null;
    }

    var tmp = context.createBuffer(buffer1.numberOfChannels, buffer1.length + buffer2.length, buffer1.sampleRate);

    for (var i=0; i<tmp.numberOfChannels; i++) {
        var data = tmp.getChannelData(i);
        data.set(buffer1.getChannelData(i));
        data.set(buffer2.getChannelData(i),buffer1.length);
    }
    return tmp;
  };
}
PlayerContainer.prototype.playSound = function(buffer) {
  this.wavBuffer = concatenateAudioBuffers(this.wavBuffer,buffer);
  //console.log("this.wavBuffer ",this.wavBuffer )
  this.loadSize+= parseInt(buffer.length);
  // var source = context.createBufferSource();

  // source.buffer = buffer;
  // source.connect(context.destination);
  // source.start();
}

function base64ToUint8Array(base64String) {
  var base64 = base64String.replace(/^data:image\/\w+;base64,/, "");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}



PlayerContainer.prototype.writeBuffer = function(buffer,resolve,bufferSize) {
  try{
  //console.log("writeBuffer");
  if (this.contentSize === 0) {
    this.data = new Int8Array(this.getBufferSize());
  }
  this.data.set(buffer, this.contentSize);
  this.contentSize += buffer.length;
  var uint8 = new Uint8Array(buffer).buffer;
  //console.log("buffer.length",buffer.length,bufferSize)

  if(this.getMediaFormat()!='mid')
  {
    if(this.getMediaFormat()=='amr')
    {
      this.amr = new BenzAMRRecorder();
      this.amr.initWithArrayBuffer(uint8).then(function(){
        resolve(bufferSize);
      });
      return;
    }
    this.tinysynth = null;
    var that=this;
     this.audioCtx.decodeAudioData(uint8, function(buffer) {
              //console.log('1231231231231')
              //console.log(buffer.length)
              that.playSound(buffer);
              // if(that.wholeContentSize<=that.contentSize)
              // {
                resolve(that.contentSize);
              // }
          }, function() {
              console.log('error');
              resolve(that.contentSize);
          }
          );
    // while(true)
    // {
    //   if(this.wavBuffer)
    //   {
    //     break;
    //   }
    //   sleep(1);
    // }
      return;
  }
  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
    if(!this.tinysynth) this.tinysynth = Media.newSynth();
    {
      this.tinysynth.loadMIDI(uint8);
      resolve(bufferSize);
    }
  }
  else if(midimode==3){
    if(this.audio)
    {
      var blob=new Blob([uint8],{"type":"audio/mid"});
      this.audio.src = URL.createObjectURL(blob);
      resolve(bufferSize);
    }
  }
}
  catch(err)
  {
    console.log(err);
    resolve(bufferSize);
  }
};
PlayerContainer.prototype.start = function() {
  try{
  if(this.getMediaFormat()!='mid')
  {
    if(this.getMediaFormat()=='amr')
    {
      this.amr.playOrPauseOrResume();
      return;
    }
    this.source = this.audioCtx.createBufferSource();
    this.source.buffer = this.wavBuffer;
    this.source.connect(this.audioCtx.destination);
    this.source.start(0);
    return;
  }
  this.player.start();
  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
    if(this.tinysynth)
    {
      this.tinysynth.playMIDI();
    }
  }
  else if(midimode==3){
    if(this.audio)
    {
      this.audio.play();
    }
  }
  }catch(err)
  {
    console.log(err);
  }
};
PlayerContainer.prototype.pause = function() {
  try{
    if(this.getMediaFormat()!='mid')
    {
      if(this.getMediaFormat()=='amr')
      {
        this.amr.playOrPauseOrResume();
        return;
      }
      if(this.source && this.source.stop)
      {
        this.source.stop();
      }
      return;
    }
    //this.player.pause();
    if(midimode==1)
    {
      console.log('pAudio is removed!');
    }
    else if(midimode==2){
      if(this.tinysynth)
      {
        this.tinysynth.stopMIDI();
      }
    }else if(midimode==3)
    {
      if(this.audio)
      {
        this.audio.pause();
      }
    }
  }catch(err)
  {
    console.log(err);
  }
};
PlayerContainer.prototype.resume = function() {
  try{
  if(this.getMediaFormat()!='mid')
  {
    if(this.getMediaFormat()=='amr')
    {
      this.amr.playOrPauseOrResume();
      return;
    }
    this.source.play();
    return;
  }
  this.player.resume();
  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
    if(this.tinysynth)
    {
      this.tinysynth.getAudioContext().play();
    }
  }
  else if(midimode==3){
    if(this.audio)
    {
      this.audio.play();
    }
  }

}catch(err)
{
  console.log(err);
}
};
PlayerContainer.prototype.getVolume = function() {
  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
    if(this.tinysynth)
    {
      return this.tinysynth.getAudioContext().volume * 100;
    }
  }
  else if(midimode==3){
    if(this.audio)
    {
      return this.audio.volume * 100;
    }
  }

};
PlayerContainer.prototype.setVolume = function(level) {
  if(midimode==1)
  {
    console.log('pAudio is removed!');
  }
  else if(midimode==2){
    if(this.tinysynth)
    {
      this.tinysynth.setMasterVol(level/100);
    }
  }
  else if(midimode==3){
    if(this.audio)
    {
      this.audio.volume = level/100;
    }
  }

};
PlayerContainer.prototype.getMute = function() {
  return this.player.getMute();
};
PlayerContainer.prototype.setMute = function(mute) {
  return this.player.setMute(mute);
};
PlayerContainer.prototype.getWidth = function() {
  return this.player.getWidth();
};
PlayerContainer.prototype.getHeight = function() {
  return this.player.getHeight();
};
PlayerContainer.prototype.setLocation = function(x, y, w, h) {
  this.player.setLocation(x, y, w, h);
};
PlayerContainer.prototype.setVisible = function(visible) {
  this.player.setVisible(visible);
};
PlayerContainer.prototype.getRecordedSize = function() {
  return this.audioRecorder.data.byteLength;
};
PlayerContainer.prototype.getRecordedData = function(offset, size, buffer) {
  var toRead = size < this.audioRecorder.data.length ? size : this.audioRecorder.data.byteLength;
  buffer.set(this.audioRecorder.data.subarray(0, toRead), offset);
  this.audioRecorder.data = new Int8Array(this.audioRecorder.data.buffer.slice(toRead));
};
PlayerContainer.prototype.startSnapshot = function(imageType) {
  this.player.startSnapshot(imageType);
};
PlayerContainer.prototype.getSnapshotData = function() {
  var arr = this.player.getSnapshotData();
  if (!arr) {
    return Constants.NULL;
  }
  var retArr = J2ME.newByteArray(arr.length);
  J2ME.getArrayFromAddr(retArr).set(arr);
  return retArr;
};
PlayerContainer.prototype.getDuration = function() {
  if(this.getMediaFormat()=='amr')
  {
    return this.amr.getDuration()*100*10000;
  }
  if(this.tinysynth)
  {
    return this.tinysynth.getAudioContext().duration*100*10000;
  }
  if(this.wavBuffer)
  {
    return this.wavBuffer.duration*100*10000;
  }

  return 4*100*10000;
  //return this.audioCtx.duration*100*10000;
};
var AudioRecorder = function(aMimeType) {
  this.mimeType = aMimeType || "audio/3gpp";
  this.eventListeners = {};
  this.data = new Int8Array;
  this.sender = DumbPipe.open("audiorecorder", {mimeType:this.mimeType}, this.recipient.bind(this));
};
AudioRecorder.prototype.getContentType = function() {
  if (this.mimeType == "audio/3gpp") {
    return "audio/amr";
  }
  return this.mimeType;
};
AudioRecorder.prototype.recipient = function(message) {
  var callback = this["on" + message.type];
  if (typeof callback === "function") {
    callback(message);
  }
  if (this.eventListeners[message.type]) {
    this.eventListeners[message.type].forEach(function(listener) {
      if (typeof listener === "function") {
        listener(message);
      }
    });
  }
};
AudioRecorder.prototype.addEventListener = function(name, callback) {
  if (!callback || !name) {
    return;
  }
  if (!this.eventListeners[name]) {
    this.eventListeners[name] = [];
  }
  this.eventListeners[name].push(callback);
};
AudioRecorder.prototype.removeEventListener = function(name, callback) {
  if (!name || !callback || !this.eventListeners[name]) {
    return;
  }
  var newArray = [];
  this.eventListeners[name].forEach(function(listener) {
    if (callback != listener) {
      newArray.push(listener);
    }
  });
  this.eventListeners[name] = newArray;
};
AudioRecorder.prototype.start = function() {
  return new Promise(function(resolve, reject) {
    this.onstart = function() {
      this.onstart = null;
      this.onerror = null;
      resolve(1);
    }.bind(this);
    this.onerror = function() {
      this.onstart = null;
      this.onerror = null;
      resolve(0);
    }.bind(this);
    this.sender({type:"start"});
  }.bind(this));
};
AudioRecorder.prototype.stop = function() {
  return new Promise(function(resolve, reject) {
    this.ondata = function ondata(message) {
      _cleanEventListeners();
      var data = new Int8Array(message.data);
      if (this.getContentType() === "audio/amr") {
        data = Media.convert3gpToAmr(data);
      }
      this.data = data;
      resolve(1);
    }.bind(this);
    var _onerror = function() {
      _cleanEventListeners();
      resolve(0);
    }.bind(this);
    var _cleanEventListeners = function() {
      this.ondata = null;
      this.removeEventListener("error", _onerror);
    }.bind(this);
    this.addEventListener("error", _onerror);
    this.sender({type:"stop"});
  }.bind(this));
};
AudioRecorder.prototype.pause = function() {

  return new Promise(function(resolve, reject) {
    this.ondata = function ondata(message) {
      this.ondata = null;
      this.data = new Int8Array(message.data);
      resolve(1);
    }.bind(this);
    this.requestData();
    this.sender({type:"pause"});
  }.bind(this));
};
AudioRecorder.prototype.requestData = function() {
  this.sender({type:"requestData"});
};
AudioRecorder.prototype.close = function() {

  if (this._closed) {
    return Promise.resolve(1);
  }
  return this.stop().then(function(result) {
    DumbPipe.close(this.sender);
    this._closed = true;
    return result;
  }.bind(this));
};


Native["com/sun/mmedia/PlayerImpl.nInit.(IILjava/lang/String;)I"] = function(addr, appId, pId, URIAddr) {
  var url = J2ME.fromStringAddr(URIAddr);
  var id = pId + (appId << 15);
  Media.PlayerCache[id] = new PlayerContainer(url, pId);
  return id;
};

Native["com/sun/mmedia/PlayerImpl.nSetWholeContentSize.(IJ)V"] = function(addr, v1,v2) {
  console.log("com/sun/mmedia/PlayerImpl.nSetWholeContentSize.(IJ)V",addr,v1,v2);
};

// Native["com/sun/mmedia/PlayerImpl.nSetPlayerBind.(IJ)V"] = function(addr, v1,v2) {
//   console.log("com/sun/mmedia/PlayerImpl.nSetPlayerBind.(IJ)V",addr,v1,v2);

// };

Native["com/sun/mmedia/PlayerImpl.nBuffering.(I[BI)I"] = function(addr, v1,v2) {
  console.log("com/sun/mmedia/PlayerImpl.nBuffering.(I[BI)I",addr,v1,v2);

  //var buffer = J2ME.getArrayFromAddr(v1);
  //console.log(buffer);
  return 1;
};


Native["com/sun/mmedia/PlayerImpl.nTerm.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  if (!player) {
    return 1;
  }
  player.close();
  delete Media.PlayerCache[handle];
  return 1;
};
Native["com/sun/mmedia/PlayerImpl.nGetMediaFormat.(I)Ljava/lang/String;"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  player.mediaFormat = player.getMediaFormat();
  return J2ME.newString(player.mediaFormat);
};
Native["com/sun/mmedia/DirectPlayer.nGetContentType.(I)Ljava/lang/String;"] = function(addr, handle) {
  return J2ME.newString(Media.PlayerCache[handle].getContentType());
};

Native["com/sun/mmedia/DirectPlayer.nFlushBuffer.(I)Z"] = function(addr, v1) {
  console.log("com/sun/mmedia/DirectPlayer.nFlushBuffer.(I)Z",addr,v1)
  return 1;
};

Native["com/sun/mmedia/PlayerImpl.nIsHandledByDevice.(I)Z"] = function(addr, handle) {
  return Media.PlayerCache[handle].isHandledByDevice() ? 1 : 0;
};
Native["com/sun/mmedia/PlayerImpl.nRealize.(ILjava/lang/String;)Z"] = function(addr, handle, mimeAddr) {
  var mime = J2ME.fromStringAddr(mimeAddr);
  var player = Media.PlayerCache[handle];
  asyncImpl("Z", player.realize(mime));
};
Native["com/sun/mmedia/MediaDownload.nGetJavaBufferSize.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  return player.getBufferSize();
};
Native["com/sun/mmedia/MediaDownload.nGetFirstPacketSize.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  //return player.getBufferSize() >>> 1;
  return player.getBufferSize();
};

function arrayBufferToBase64(buffer) {
  var binary = '';
  var bytes = new Uint8Array(buffer);
  var len = bytes.byteLength;
  for (var i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

Native["com/sun/mmedia/MediaDownload.nBuffering.(I[BII)I"] =   function(addr, handle, bufferAddr, offset, size) {

  var player = Media.PlayerCache[handle];
  var bufferSize = player.getBufferSize();
  if (bufferAddr === J2ME.Constants.NULL || size === 0) {
    return bufferSize >>> 1;
  }
  var buffer = J2ME.getArrayFromAddr(bufferAddr);

  asyncImpl("I", new Promise(function(resolve, reject) {
    setTimeout(function() {
        player.writeBuffer(buffer.subarray(offset, offset + size),resolve,bufferSize);
    });
  }));
};
Native["com/sun/mmedia/MediaDownload.nNeedMoreDataImmediatelly.(I)Z"] = function(addr, handle) {
  console.warn("com/sun/mmedia/MediaDownload.nNeedMoreDataImmediatelly.(I)Z not implemented");
  return 0;
};
Native["com/sun/mmedia/MediaDownload.nSetWholeContentSize.(IJ)V"] = function(addr, handle, contentSizeLow, contentSizeHigh) {
  var player = Media.PlayerCache[handle];
  player.wholeContentSize = J2ME.longToNumber(contentSizeLow, contentSizeHigh);
  console.log("com/sun/mmedia/MediaDownload.nSetWholeContentSize",player.wholeContentSize);
};
Native["com/sun/mmedia/DirectPlayer.nIsToneControlSupported.(I)Z"] = function(addr, handle) {
  //console.info("To support ToneControl, implement com.sun.mmedia.DirectTone.");
  return 0;
};
Native["com/sun/mmedia/DirectPlayer.nIsMIDIControlSupported.(I)Z"] = function(addr, handle) {
  //console.info("To support MIDIControl, implement com.sun.mmedia.DirectMIDI.");
  return 1;
};
Native["com/sun/mmedia/DirectMIDI.nBuffering.([BI)I"] = function(addr, bufferAddr,len) {
  // var buffer = J2ME.getArrayFromAddr(bufferAddr);
  // var bf=buffer.subarray(0, len);
  // console.log(bf)
  // var smfData = new Uint8Array(bf);
  // console.log(smfData)
  // pAudio.initStatus();
  // var parseData = pAudio.parseSMF(smfData);
  // console.log(parseData)
  // pAudio.setData(parseData);
  return 1;
};

function getPlayer(handle)
{
  return  Media.PlayerCache[handle];
  var ret;
  forEach(function(element) {
    if(element.pId==handle)
    {
      ret = element;
    }
  });
  return ret;
}
Native["com/sun/mmedia/DirectMIDI.ndoGetDuration.(I)J"] = function(addr, handle1) {
  var player1 = getPlayer(handle1);
  if (!player1) return J2ME.returnLongValue(-1); // closed meanwhile: Player.TIME_UNKNOWN
  var time1 = player1.getDuration();
  return J2ME.returnLongValue(time1);
};

Native["com/sun/mmedia/DirectMIDI.ndoGetMediaTime.(I)J"] =  function(addr, handle) {
  var player = getPlayer(handle);
  if (!player) return J2ME.returnLongValue(-1); // closed meanwhile (a game polling the time while closing it)
  var time =  player.getMediaTime();
  //console.log("getMediaTime:",time);
  return J2ME.returnLongValue(time);
};

Native["com/sun/mmedia/DirectMIDI.ndoSetMediaTime.(IJ)J"] = function(addr, handle,lndataL,lndataLH) {
  var player = getPlayer(handle);
  if (!player) return J2ME.returnLongValue(-1);
  var t = ( player.setMediaTime(J2ME.longToNumber(lndataL, lndataLH)));;
  return J2ME.returnLongValue(t);
};

Native["com/sun/mmedia/DirectMIDI.nStart.(I)V"] = function(addr,handle) {
  var player = getPlayer(handle);
  player.start();
};

// DirectMIDI (every sampled and MIDI player) never calls nTerm: its doClose() calls nStop as doStop() does. stop()
// reaches nStop only in the STARTED state (400) and close() stops a started player first, so any other state means
// close. Release the player then; otherwise every closed player keeps its decoded audio, and its synth with the synth's
// timers, until the page closes.
var basicPlayerStateOffset = 0;
Native["com/sun/mmedia/DirectMIDI.nStop.(I)V"] = function(addr,handle) {
  var player = getPlayer(handle);
  if (!basicPlayerStateOffset) {
    basicPlayerStateOffset = J2ME.getClassInfo(addr).getFieldByName(J2ME.toUTF8("state"), J2ME.toUTF8("I"), false).byteOffset;
  }
  if (i32[addr + basicPlayerStateOffset >> 2] === 400) {
    player.pause();
    return;
  }
  player.close();
  delete Media.PlayerCache[handle];
};

Native["com/sun/mmedia/DirectMIDI.nSetLoopCount.(II)V"] = function(addr,handle,count) {
  var player = getPlayer(handle);
  //console.log('com/sun/mmedia/DirectMIDI.nSetLoopCount.(II)V '+count);
  if(player.getMediaFormat()=='amr')
  {
     player.amr.getCurrentPosition()*100*10000;
     return
  }
  if(player.getMediaFormat()=='wav')
  {
    player.playcount=count;
    return;
  }

  if(midimode==2)
  {
    if(player.tinysynth)
    {
      player.tinysynth.setLoop(count);
    }
  }
  else if(midimode==3)
  {
    player.audio.loop=count;
  }
  // if(count==-1)
  // {
  //   console.log('pAudio is removed!');
  // }
};

Native["javax/microedition/io/file/FileSystemEventHandlerBase.registerListener.()V"] = function(addr) {
  console.warn("javax/microedition/io/file/FileSystemEventHandlerBase.registerListener.()V not implementation");
};

Native["com/sun/mmedia/DirectPlayer.nIsMetaDataControlSupported.(I)Z"] = function(addr, handle) {
  return 0;
};

Native["com/sun/mmedia/DirectPlayer.nIsPitchControlSupported.(I)Z"] = function(addr, handle) {
  return 0;
};
Native["com/sun/mmedia/DirectPlayer.nIsRateControlSupported.(I)Z"] = function(addr, handle) {
  return 0;
};
Native["com/sun/mmedia/DirectPlayer.nIsTempoControlSupported.(I)Z"] = function(addr, handle) {
  return 0;
};

Native["com/sun/mmedia/DirectPlayer.nIsVideoControlSupported.(I)Z"] = function(addr, handle) {
  return Media.PlayerCache[handle].isVideoControlSupported() ? 1 : 0;
};
Native["com/sun/mmedia/DirectPlayer.nIsVolumeControlSupported.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  return player.isVolumeControlSupported() ? 1 : 0;
};
Native["com/sun/mmedia/DirectPlayer.nIsNeedBuffering.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  console.warn("com/sun/mmedia/DirectPlayer.nIsNeedBuffering.(I)Z not implemented.");
  return 0;
};
Native["com/sun/mmedia/DirectPlayer.nPcmAudioPlayback.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  console.warn("com/sun/mmedia/DirectPlayer.nPcmAudioPlayback.(I)Z not implemented.");
  return 0;
};
Native["com/sun/mmedia/DirectPlayer.nAcquireDevice.(I)Z"] = function(addr, handle) {
  console.log(handle)
  var player = Media.PlayerCache[handle];
  console.log(player)
  console.warn("com/sun/mmedia/DirectPlayer.nAcquireDevice.(I)Z not implemented.");
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nReleaseDevice.(I)V"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  console.warn("com/sun/mmedia/DirectPlayer.nReleaseDevice.(I)V not implemented.");
};
Native["com/sun/mmedia/DirectPlayer.nSwitchToForeground.(II)Z"] = function(addr, handle, options) {
  var player = Media.PlayerCache[handle];
  console.warn("com/sun/mmedia/DirectPlayer.nSwitchToForeground.(II)Z not implemented. ");
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nSwitchToBackground.(II)Z"] = function(addr, handle, options) {
  var player = Media.PlayerCache[handle];
  console.warn("com/sun/mmedia/DirectPlayer.nSwitchToBackground.(II)Z not implemented. ");
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nPrefetch.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  console.warn("com/sun/mmedia/DirectPlayer.nPrefetch.(I)Z not implemented.");
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nGetMediaTime.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  var mediaTime = player.getMediaTime();
  if (mediaTime instanceof Promise) {
    asyncImpl("I", mediaTime);
  } else {
    return mediaTime;
  }
};
Native["com/sun/mmedia/DirectPlayer.nSetMediaTime.(IJ)I"] = function(addr, handle, msLow, msHigh) {
  var container = Media.PlayerCache[handle];
  return container.setMediaTime(J2ME.longToNumber(msLow, msHigh));
};
Native["com/sun/mmedia/DirectPlayer.nStart.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  player.start();
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nStop.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  player.close();
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nTerm.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  player.close();
  delete Media.PlayerCache[handle];
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nPause.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  player.pause();
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nResume.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  player.resume();
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nGetWidth.(I)I"] = function(addr, handle) {
  return Media.PlayerCache[handle].getWidth();
};
Native["com/sun/mmedia/DirectPlayer.nGetHeight.(I)I"] = function(addr, handle) {
  return Media.PlayerCache[handle].getHeight();
};
Native["com/sun/mmedia/DirectPlayer.nSetLocation.(IIIII)Z"] = function(addr, handle, x, y, w, h) {
  Media.PlayerCache[handle].setLocation(x, y, w, h);
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nSetVisible.(IZ)Z"] = function(addr, handle, visible) {
  Media.PlayerCache[handle].setVisible(visible);
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nIsRecordControlSupported.(I)Z"] = function(addr, handle) {
  return !!(Media.PlayerCache[handle] && Media.PlayerCache[handle].audioRecorder) ? 1 : 0;
};
Native["com/sun/mmedia/DirectPlayer.nGetDuration.(I)I"] = function(addr, handle) {
  var duration = Media.PlayerCache[handle].getDuration();
  if (duration instanceof Promise) {
    asyncImpl("I", duration);
  } else {
    return duration;
  }
};
Native["com/sun/mmedia/DirectRecord.nSetLocator.(ILjava/lang/String;)I"] = function(addr, handle, locatorAddr) {
  return 0;
};
Native["com/sun/mmedia/DirectRecord.nGetRecordedSize.(I)I"] = function(addr, handle) {
  return Media.PlayerCache[handle].getRecordedSize();
};
Native["com/sun/mmedia/DirectRecord.nGetRecordedData.(III[B)I"] = function(addr, handle, offset, size, bufferAddr) {
  var buffer = J2ME.getArrayFromAddr(bufferAddr);
  Media.PlayerCache[handle].getRecordedData(offset, size, buffer);
  return 1;
};
Native["com/sun/mmedia/DirectRecord.nCommit.(I)I"] = function(addr, handle) {
  return 1;
};
Native["com/sun/mmedia/DirectRecord.nPause.(I)I"] = function(addr, handle) {
  asyncImpl("I", Media.PlayerCache[handle].audioRecorder.pause());
};
Native["com/sun/mmedia/DirectRecord.nStop.(I)I"] = function(addr, handle) {
  asyncImpl("I", Media.PlayerCache[handle].audioRecorder.stop());
};
Native["com/sun/mmedia/DirectRecord.nClose.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  if (!player || !player.audioRecorder) {
    throw $.newIOException();
  }
  asyncImpl("I", player.audioRecorder.close().then(function(result) {
    delete player.audioRecorder;
    return result;
  }));
};
Native["com/sun/mmedia/DirectRecord.nStart.(I)I"] = function(addr, handle) {
  asyncImpl("I", Media.PlayerCache[handle].audioRecorder.start());
};
Native["com/sun/mmedia/DirectRecord.nGetRecordedType.(I)Ljava/lang/String;"] = function(addr, handle) {
  return J2ME.newString(Media.PlayerCache[handle].audioRecorder.getContentType());
};
Native["com/sun/mmedia/DirectVolume.nGetVolume.(I)I"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  return player.getVolume();
};
Native["com/sun/mmedia/DirectVolume.nSetVolume.(II)I"] = function(addr, handle, level) {
  var player = Media.PlayerCache[handle];
  player.setVolume(level);
  return level;
};
Native["com/sun/mmedia/DirectVolume.nIsMuted.(I)Z"] = function(addr, handle) {
  var player = Media.PlayerCache[handle];
  return player.getMute() ? 1 : 0;
};
Native["com/sun/mmedia/DirectVolume.nSetMute.(IZ)Z"] = function(addr, handle, mute) {
  var player = Media.PlayerCache[handle];
  player.setMute(mute);
  return 1;
};
Media.TonePlayerCache = {};
function TonePlayer() {
  this.audioContext = new AudioContext;
  this.oscillator = null;
  this.gainNode = this.audioContext.createGain();
  this.gainNode.connect(this.audioContext.destination);
}
TonePlayer.FADE_TIME = .1;
TonePlayer.prototype.playTone = function(note, duration, volume) {
  if (duration <= 0) {
    return;
  }
  duration /= 1E3;
  if (note < 0) {
    note = 0;
  } else {
    if (note > 127) {
      note = 127;
    }
  }
  if (volume < 0) {
    volume = 0;
  } else {
    if (volume > 100) {
      volume = 100;
    }
  }
  volume /= 100;
  if (this.oscillator) {
    this.oscillator.onended = null;
    this.oscillator.disconnect();
  }
  var current = this.audioContext.currentTime;
  this.oscillator = this.audioContext.createOscillator();
  this.oscillator.connect(this.gainNode);
  this.oscillator.detune.value = (note - 69 + 21) * 100;
  this.oscillator.start(current);
  this.gainNode.gain.linearRampToValueAtTime(0, current);
  this.gainNode.gain.linearRampToValueAtTime(volume, current + TonePlayer.FADE_TIME);
  this.oscillator.stop(current + duration);
  this.gainNode.gain.linearRampToValueAtTime(volume, current + duration - TonePlayer.FADE_TIME);
  this.gainNode.gain.linearRampToValueAtTime(0, current + duration);
  this.oscillator.onended = function() {
    this.oscillator.disconnect();
    this.oscillator = null;
  }.bind(this);
};
TonePlayer.prototype.stopTone = function() {
  if (!this.oscillator) {
    return;
  }
  var current = this.audioContext.currentTime;
  this.gainNode.gain.linearRampToValueAtTime(0, current + TonePlayer.FADE_TIME);
};
Native["com/sun/mmedia/NativeTonePlayer.nPlayTone.(IIII)Z"] = function(addr, appId, note, duration, volume) {
  if (!Media.TonePlayerCache[appId]) {
    Media.TonePlayerCache[appId] = new TonePlayer;
  }
  Media.TonePlayerCache[appId].playTone(note, duration, volume);
  return 1;
};
Native["com/sun/mmedia/NativeTonePlayer.nStopTone.(I)Z"] = function(addr, appId) {
  Media.TonePlayerCache[appId].stopTone();
  return 1;
};
Native["com/sun/mmedia/DirectPlayer.nStartSnapshot.(ILjava/lang/String;)V"] = function(addr, handle, imageTypeAddr) {
  Media.PlayerCache[handle].startSnapshot(J2ME.fromStringAddr(imageTypeAddr));
};
Native["com/sun/mmedia/DirectPlayer.nGetSnapshotData.(I)[B"] = function(addr, handle) {
  return Media.PlayerCache[handle].getSnapshotData();
};
Native["com/sun/amms/GlobalMgrImpl.nCreatePeer.()I"] = function(addr) {
  console.warn("com/sun/amms/GlobalMgrImpl.nCreatePeer.()I not implemented.");
  return 1;
};
Native["com/sun/amms/GlobalMgrImpl.nGetControlPeer.([B)I"] = function(addr, typeNameAddr) {
  console.warn("com/sun/amms/GlobalMgrImpl.nGetControlPeer.([B)I not implemented.");
  return 2;
};
Native["com/sun/amms/directcontrol/DirectVolumeControl.nSetMute.(Z)V"] = function(addr, mute) {
  console.warn("com/sun/amms/directcontrol/DirectVolumeControl.nSetMute.(Z)V not implemented.");
};
Native["com/sun/amms/directcontrol/DirectVolumeControl.nGetLevel.()I"] = function(addr) {
  console.warn("com/sun/amms/directcontrol/DirectVolumeControl.nGetLevel.()I not implemented.");
  return 100;
};
addUnimplementedNative("com/sun/amms/directcontrol/DirectVolumeControl.nIsMuted.()Z", 0);
