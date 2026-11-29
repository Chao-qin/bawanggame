var FONT_HEIGHT_MULTIPLIER = 1.3;
var currentlyFocusedTextEditor;
(function(Native) {
  if (!inBrowser) {
    return;
  }
  var offscreenCanvas = document.createElement("canvas");
  offscreenCanvas.width = MIDP.deviceContext.canvas.width;
  offscreenCanvas.height = MIDP.deviceContext.canvas.height;
  var offscreenContext2D = offscreenCanvas.getContext("2d");
  var screenContextInfo = new ContextInfo(offscreenContext2D);
  MIDP.deviceContext.canvas.addEventListener("canvasresize", function() {
    offscreenCanvas.width = MIDP.deviceContext.canvas.width;
    offscreenCanvas.height = MIDP.deviceContext.canvas.height;
    screenContextInfo.currentlyAppliedGraphicsInfo = null;
    offscreenContext2D.save();
  });
  var tempContext = document.createElement("canvas").getContext("2d");
  tempContext.canvas.width = 0;
  tempContext.canvas.height = 0;
  Native["com/sun/midp/lcdui/DisplayDeviceContainer.getDisplayDevicesIds0.()[I"] = function(addr) {
    var idsAddr = J2ME.newIntArray(1);
    var ids = J2ME.getArrayFromAddr(idsAddr);
    ids[0] = 1;
    return idsAddr;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.getDisplayName0.(I)Ljava/lang/String;"] = function(addr, id) {
    return J2ME.Constants.NULL;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.isDisplayPrimary0.(I)Z"] = function(addr, id) {
    //console.warn("DisplayDevice.isDisplayPrimary0.(I)Z not implemented (" + id + ")");
    return 1;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.isbuildInDisplay0.(I)Z"] = function(addr, id) {
    return 1;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.getDisplayCapabilities0.(I)I"] = function(addr, id) {
    return 1023;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.isDisplayPenSupported0.(I)Z"] = function(addr, id) {
    return 1;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.isDisplayPenMotionSupported0.(I)Z"] = function(addr, id) {
    return 1;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.reverseOrientation0.(I)Z"] = function(addr, id) {
    return 0;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.getReverseOrientation0.(I)Z"] = function(addr, id) {
    return 0;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.getScreenWidth0.(I)I"] = function(addr, id) {
    return offscreenCanvas.width;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.getScreenHeight0.(I)I"] = function(addr, id) {
    return offscreenCanvas.height;
  };
  Native["com/sun/midp/lcdui/DisplayDevice.displayStateChanged0.(II)V"] = function(addr, hardwareId, state) {
    console.warn("DisplayDevice.displayStateChanged0.(II)V not implemented (" + hardwareId + ", " + state + ")");
  };
  Native["com/sun/midp/lcdui/DisplayDevice.gainedForeground0.(II)V"] = function(addr, hardwareId, displayId) {
    hideSplashScreen();
    // The emoji sheets (~400KB) are only for text that contains emoji. They used to hold the MIDlet's first frame
    // until all of them downloaded; now they load after it, and text drawn before then shows its emoji as plain text.
    if (!emoji.loaded && !emoji.loading) {
      emoji.loading = true;
      setTimeout(function() {
        emoji.loadData();
      }, 0);
    }
  };
  Native["com/sun/midp/lcdui/DisplayDeviceAccess.vibrate0.(IZ)Z"] = function(addr, displayId, on) {
    // Display.vibrate(ms) switches on here and off again from a Java timer after ms.
    if (on) {
      GameVibration.start(60000, 1);
    } else {
      GameVibration.stop();
    }
    return 1;
  };
  Native["com/sun/midp/lcdui/DisplayDeviceAccess.isBacklightSupported0.(I)Z"] = function(addr, displayId) {
    return 1;
  };
  var refreshStr = "refresh";
  Native["com/sun/midp/lcdui/DisplayDevice.refresh0.(IIIIII)V"] = function(addr, hardwareId, displayId, x1, y1, x2, y2) {
    MIDP.frames = (MIDP.frames | 0) + 1;
    x1 = Math.max(0, x1);
    y1 = Math.max(0, y1);
    x2 = Math.max(0, x2);
    y2 = Math.max(0, y2);
    var maxX = Math.min(offscreenCanvas.width, MIDP.deviceContext.canvas.width);
    x1 = Math.min(maxX, x1);
    x2 = Math.min(maxX, x2);
    var maxY = Math.min(offscreenCanvas.height, MIDP.deviceContext.canvas.height);
    y1 = Math.min(maxY, y1);
    y2 = Math.min(maxY, y2);
    var width = x2 - x1;
    var height = y2 - y1;
    if (width <= 0 || height <= 0) {
      return;
    }
    if (!presentedThisFrame) {
      MIDP.deviceContext.drawImage(offscreenCanvas, x1, y1, width, height, x1, y1, width, height);
      presentedThisFrame = true;
      if (!vsyncPending) {
        vsyncPending = true;
        requestVsync();
      }
      return;
    }
    var ctx = $.ctx;
    vsyncWaiters.push(function() {
      MIDP.deviceContext.drawImage(offscreenCanvas, x1, y1, width, height, x1, y1, width, height);
      J2ME.Scheduler.enqueue(ctx);
    });
    $.pause(refreshStr);
    $.nativeBailout(J2ME.Kind.Void);
  };
  var presentedThisFrame = false, vsyncPending = false, vsyncWaiters = [], vsyncId = 0, lastVsync = 0;
  function requestVsync() {
    var id = ++vsyncId;
    var fire = function() {
      if (id === vsyncId) onVsync();
    };
    if (config.fps > 0) window.vmSetTimeout(fire, Math.max(0, lastVsync + 1000 / config.fps - performance.now()));
    else if (document.hidden) window.vmSetTimeout(fire, 16);
    else window.requestAnimationFrame(fire);
  }
  document.addEventListener("visibilitychange", function() {
    if (vsyncPending) requestVsync();
  });
  function onVsync() {
    var gap = config.fps > 0 ? 1000 / config.fps : 0, now = performance.now();
    lastVsync = gap && now - lastVsync < 2 * gap ? lastVsync + gap : now;
    vsyncId++;
    vsyncPending = false;
    presentedThisFrame = false;
    var w = vsyncWaiters;
    if (!w.length) return;
    vsyncWaiters = [];
    presentedThisFrame = true;
    vsyncPending = true;
    requestVsync();
    for (var i = 0; i < w.length; i++) w[i]();
  }
  function swapRB(pixel) {
    return pixel & 4278255360 | pixel >> 16 & 255 | (pixel & 255) << 16;
  }
  function ABGRToARGB(abgrData, argbData, width, height, offset, scanlength) {
    var i = 0;
    for (var y = 0;y < height;y++) {
      var j = offset + y * scanlength;
      for (var x = 0;x < width;x++) {
        argbData[j++] = swapRB(abgrData[i++]);
      }
    }
  }
  function ABGRToARGB4444(abgrData, argbData, width, height, offset, scanlength) {
    var i = 0;
    for (var y = 0;y < height;y++) {
      var j = offset + y * scanlength;
      for (var x = 0;x < width;x++) {
        var abgr = abgrData[i++];
        argbData[j++] = (abgr & 4026531840) >>> 16 | (abgr & 240) << 4 | (abgr & 61440) >> 8 | (abgr & 15728640) >>> 20;
      }
    }
  }
  var ABGRToRGB565_R_MASK = parseInt("000000000000000011111000", 2);
  var ABGRToRGB565_G_MASK = parseInt("000000001111110000000000", 2);
  var ABGRToRGB565_B_MASK = parseInt("111110000000000000000000", 2);
  function ABGRToRGB565(abgrData, rgbData, width, height, offset, scanlength) {
    var i = 0;
    for (var y = 0;y < height;y++) {
      var j = offset + y * scanlength;
      for (var x = 0;x < width;x++) {
        var abgr = abgrData[i++];
        rgbData[j++] = (abgr & ABGRToRGB565_R_MASK) << 8 | (abgr & ABGRToRGB565_G_MASK) >>> 5 | (abgr & ABGRToRGB565_B_MASK) >>> 19;
      }
    }
  }
  // bld/pixels.wasm (kernel/wasm/pixels.wat) converts drawRGB and createRGBImage pixels with SIMD, 2-4 times faster
  // than the JS loops below from 12x12 pixels up. Its fixed cost per call (~0.2 us) makes it slower below about 100
  // pixels. Until it has loaded, and where WebAssembly or SIMD is missing, the JS loops do the conversion.
  var PIXELS_WASM_MIN = 128;
  var pixelsWasm = null, pixelsHeap = null;
  if (typeof WebAssembly === "object" && typeof fetch === "function") {
    // The query of this bundle's URL is the runtime version; the service worker caches by URL.
    var bundle = document.currentScript;
    fetch("bld/pixels.wasm" + (bundle ? bundle.src.replace(/^[^?]*/, "") : "")).then(function(response) {
      return response.ok ? response.arrayBuffer() : Promise.reject(new Error(response.status));
    }).then(function(bytes) {
      return WebAssembly.instantiate(bytes);
    }).then(function(result) {
      pixelsWasm = result.instance.exports;
    }, function(e) {
      console.warn("bld/pixels.wasm unavailable, pixel conversion stays in JS: " + e);
    });
  }
  function wasmARGBToABGR(argbData, abgrData, width, height, offset, scanlength, alpha) {
    var count = width * height;
    if (!pixelsWasm || count < PIXELS_WASM_MIN || scanlength < width) {
      return false;
    }
    var span = (height - 1) * scanlength + width;
    if (offset < 0 || offset + span > argbData.length) {
      return false;
    }
    var memory = pixelsWasm.memory;
    var bytes = (span + count) * 4;
    if (memory.buffer.byteLength < bytes) {
      memory.grow(Math.ceil((bytes - memory.buffer.byteLength) / 65536));
    }
    if (!pixelsHeap || pixelsHeap.buffer !== memory.buffer) {
      pixelsHeap = new Int32Array(memory.buffer);
    }
    pixelsHeap.set(argbData.subarray(offset, offset + span), 0);
    pixelsWasm.argbToAbgr(0, span * 4, width, height, scanlength, alpha);
    abgrData.set(pixelsHeap.subarray(span, span + count));
    return true;
  }
  function ARGBToABGR(argbData, abgrData, width, height, offset, scanlength) {
    if (wasmARGBToABGR(argbData, abgrData, width, height, offset, scanlength, 0)) {
      return;
    }
    var i = 0;
    for (var y = 0;y < height;++y) {
      var j = offset + y * scanlength;
      for (var x = 0;x < width;++x) {
        abgrData[i++] = swapRB(argbData[j++]);
      }
    }
  }
  function ARGBTo1BGR(argbData, abgrData, width, height, offset, scanlength) {
    if (wasmARGBToABGR(argbData, abgrData, width, height, offset, scanlength, 4278190080)) {
      return;
    }
    var i = 0;
    for (var y = 0;y < height;++y) {
      var j = offset + y * scanlength;
      for (var x = 0;x < width;++x) {
        abgrData[i++] = swapRB(argbData[j++]) | 4278190080;
      }
    }
  }
  function ARGB4444ToABGR(argbData, abgrData, width, height, offset, scanlength) {
    var i = 0;
    for (var y = 0;y < height;++y) {
      var j = offset + y * scanlength;
      for (var x = 0;x < width;++x) {
        var argb = argbData[j++];
        abgrData[i++] = (argb & 61440) << 16 | (argb & 3840) >>> 4 | (argb & 240) << 8 | (argb & 15) << 20;
      }
    }
  }
  function inflateZlib(data) {
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  }

  function decodePNG(b) {
    if (typeof DecompressionStream === "undefined" || b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4E || b[3] !== 0x47) return null;
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    var pos = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, pal = null, trns = null, idat = [], idatLen = 0;
    while (pos + 8 <= b.length) {
      var len = dv.getUint32(pos), t = String.fromCharCode(b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]), d = b.subarray(pos + 8, pos + 8 + len);
      if (t === "IHDR") {
        w = dv.getUint32(pos + 8); h = dv.getUint32(pos + 12); depth = d[8]; type = d[9]; interlace = d[12];
      } else if (t === "PLTE") pal = d;
      else if (t === "tRNS") trns = d;
      else if (t === "IDAT") { idat.push(d); idatLen += d.length; }
      else if (t === "IEND") break;
      pos += 12 + len;
    }
    if (!w || !h || !idat.length) return null;
    var z = new Uint8Array(idatLen), o = 0;
    for (var i = 0; i < idat.length; i++) { z.set(idat[i], o); o += idat[i].length; }
    return inflateZlib(z).then(function (buf) {
      var raw = new Uint8Array(buf);
      var ch = [1, 0, 3, 1, 2, 0, 4][type];
      var bpp = Math.max(1, ch * depth >> 3);
      var out = new Int32Array(w * h);
      var src = 0;
      var passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
      var tr = -1, tg = -1, tb = -1;
      if (trns && type === 0) tr = trns[0] << 8 | trns[1];
      if (trns && type === 2) { tr = trns[0] << 8 | trns[1]; tg = trns[2] << 8 | trns[3]; tb = trns[4] << 8 | trns[5]; }
      var maxv = (1 << depth) - 1;
      for (var p = 0; p < passes.length; p++) {
        var px = passes[p][0], py = passes[p][1], sx = passes[p][2], sy = passes[p][3];
        var pw = Math.ceil((w - px) / sx), ph = Math.ceil((h - py) / sy);
        if (pw <= 0 || ph <= 0) continue;
        var stride = (pw * ch * depth + 7) >> 3;
        var prev = new Uint8Array(stride), cur = new Uint8Array(stride);
        for (var y = 0; y < ph; y++) {
          var f = raw[src++];
          for (var x = 0; x < stride; x++) {
            var a = x >= bpp ? cur[x - bpp] : 0, up = prev[x], c = x >= bpp ? prev[x - bpp] : 0, v = raw[src++];
            if (f === 1) v += a;
            else if (f === 2) v += up;
            else if (f === 3) v += (a + up) >> 1;
            else if (f === 4) {
              var pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c);
              v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
            }
            cur[x] = v;
          }
          var oy = (py + y * sy) * w;
          for (x = 0; x < pw; x++) {
            var r, g, bl, al = 255, s;
            if (depth < 8) {
              var bit = x * depth;
              s = (cur[bit >> 3] >> (8 - depth - (bit & 7))) & maxv;
              if (type === 3) {
                r = pal[s * 3]; g = pal[s * 3 + 1]; bl = pal[s * 3 + 2];
                if (trns && s < trns.length) al = trns[s];
              } else {
                r = g = bl = s * 255 / maxv | 0;
                if (s === tr) al = 0;
              }
            } else {
              var k = depth === 16 ? 2 : 1, base = x * ch * k;
              var c0 = cur[base], c1 = cur[base + k], c2 = cur[base + 2 * k], c3 = cur[base + 3 * k];
              if (type === 3) {
                r = pal[c0 * 3]; g = pal[c0 * 3 + 1]; bl = pal[c0 * 3 + 2];
                if (trns && c0 < trns.length) al = trns[c0];
              } else if (type === 0) {
                r = g = bl = c0;
                if (tr >= 0 && (depth === 16 ? c0 << 8 | cur[base + 1] : c0) === tr) al = 0;
              } else if (type === 4) {
                r = g = bl = c0; al = c1;
              } else if (type === 2) {
                r = c0; g = c1; bl = c2;
                if (tr >= 0 && (depth === 16 ? (c0 << 8 | cur[base + 1]) === tr && (c1 << 8 | cur[base + 3]) === tg && (c2 << 8 | cur[base + 5]) === tb : c0 === tr && c1 === tg && c2 === tb)) al = 0;
              } else {
                r = c0; g = c1; bl = c2; al = c3;
              }
            }
            out[oy + px + x * sx] = al << 24 | bl << 16 | g << 8 | r;
          }
          var tmp = prev; prev = cur; cur = tmp;
        }
      }
      return { width: w, height: h, pixels: out };
    });
  }

  function initImageData(imageDataAddr, width, height, isMutable) {
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var contextInfo = new ContextInfo(canvas.getContext("2d", {willReadFrequently: true}));
    setNative(imageDataAddr, contextInfo);
    var imageData = getHandle(imageDataAddr);
    imageData.width = width;
    imageData.height = height;
    imageData.isMutable = isMutable;
    return contextInfo.context;
  }
  Native["javax/microedition/lcdui/ImageDataFactory.createImmutableImageDecodeImage.(Ljavax/microedition/lcdui/ImageData;[BII)V"] = function(addr, imageDataAddr, bytesAddr, offset, length) {
    var bytes = J2ME.getArrayFromAddr(bytesAddr);
    var ctx = $.ctx;
    asyncImpl("V", new Promise(function(resolve, reject) {
      var data = new Uint8Array(bytes.buffer, bytes.byteOffset + offset, length).slice();
      var png = decodePNG(data);
      if (png) {
        png.then(function(img) {
          var context = initImageData(imageDataAddr, img.width, img.height, 0);
          context.putImageData(new ImageData(new Uint8ClampedArray(img.pixels.buffer), img.width, img.height), 0, 0);
          NativeMap.get(imageDataAddr).pixels = img.pixels;
          resolve();
        }, function() {
          ctx.setAsCurrentContext();
          reject($.newIllegalArgumentException("error decoding image"));
        });
        return;
      }
      var blob = new Blob([data]);
      createImageBitmap(blob, {colorSpaceConversion:"none", premultiplyAlpha:"none"}).then(function(bmp) {
        var context = initImageData(imageDataAddr, bmp.width, bmp.height, 0);
        context.drawImage(bmp, 0, 0);
        bmp.close();
        resolve();
      }, function() {
        ctx.setAsCurrentContext();
        reject($.newIllegalArgumentException("error decoding image"));
      });
    }));
  };
  // Native["javax/microedition/lcdui/ImageDataFactory.createImmutableImageDecodeImage.(Ljavax/microedition/lcdui/ImageData;[BII)V"] = function(addr, imageDataAddr, bytesAddr, offset, length) {
  //   var bytes = J2ME.getArrayFromAddr(bytesAddr);
  //   var ctx = $.ctx;

  //   var blob = new Blob([bytes.subarray(offset, offset + length)], {type:"image/png"});
  //   var img = new Image;
  //   img.src = URL.createObjectURL(blob);
  //   img.onload = function() {
  //     var context = initImageData(imageDataAddr, img.naturalWidth, img.naturalHeight, 0);
  //     context.drawImage(img, 0, 0);
  //     URL.revokeObjectURL(img.src);
  //     return ;
  //   };
  //   img.onerror = function(e) {
  //     URL.revokeObjectURL(img.src);
  //     ctx.setAsCurrentContext();
  //     return $.newIllegalArgumentException("error decoding image");
  //   };

  // };

  Native["javax/microedition/lcdui/ImageDataFactory.createImmutableImageDataRegion.(Ljavax/microedition/lcdui/ImageData;Ljavax/microedition/lcdui/ImageData;IIIIIZ)V"] = function(addr, dataDestAddr, dataSourceAddr, x, y, width, height, transform, isMutable) {
    var context = transform & 4 ? initImageData(dataDestAddr, height, width, isMutable) : initImageData(dataDestAddr, width, height, isMutable);
    renderRegion(context, NativeMap.get(dataSourceAddr).context.canvas, x, y, width, height, transform, 0, 0, TOP | LEFT);
  };
  Native["javax/microedition/lcdui/ImageDataFactory.createImmutableImageDataCopy.(Ljavax/microedition/lcdui/ImageData;Ljavax/microedition/lcdui/ImageData;)V"] = function(addr, destAddr, sourceAddr) {
    var sourceCanvas = NativeMap.get(sourceAddr).context.canvas;
    var context = initImageData(destAddr, sourceCanvas.width, sourceCanvas.height, 0);
    context.drawImage(sourceCanvas, 0, 0);
    NativeMap.get(destAddr).pixels = NativeMap.get(sourceAddr).pixels;
  };
  Native["javax/microedition/lcdui/ImageDataFactory.createMutableImageData.(Ljavax/microedition/lcdui/ImageData;II)V"] = function(addr, imageDataAddr, width, height) {
    var context = initImageData(imageDataAddr, width, height, 1);
    context.fillStyle = "rgb(255,255,255)";
    context.fillRect(0, 0, width, height);
  };
  Native["javax/microedition/lcdui/ImageDataFactory.createImmutableImageDecodeRGBImage.(Ljavax/microedition/lcdui/ImageData;[IIIZ)V"] = function(addr, imageDataAddr, rgbDataAddr, width, height, processAlpha) {
    var rgbData = J2ME.getArrayFromAddr(rgbDataAddr);
    var context = initImageData(imageDataAddr, width, height, 0);
    var ctxImageData = context.createImageData(width, height);
    var abgrData = new Int32Array(ctxImageData.data.buffer);
    if (1 === processAlpha) {
      ARGBToABGR(rgbData, abgrData, width, height, 0, width);
    } else {
      ARGBTo1BGR(rgbData, abgrData, width, height, 0, width);
    }
    context.putImageData(ctxImageData, 0, 0);
    NativeMap.get(imageDataAddr).pixels = new Int32Array(abgrData);
  };
  Native["javax/microedition/lcdui/ImageData.getRGB.([IIIIIII)V"] = function(addr, rgbDataAddr, offset, scanlength, x, y, width, height) {
    var rgbData = J2ME.getArrayFromAddr(rgbDataAddr);
    var info = NativeMap.get(addr);
    var abgrData;
    if (info.pixels) {
      var w = info.context.canvas.width;
      abgrData = new Int32Array(width * height);
      for (var r = 0; r < height; r++) {
        abgrData.set(info.pixels.subarray((y + r) * w + x, (y + r) * w + x + width), r * width);
      }
    } else {
      abgrData = new Int32Array(info.context.getImageData(x, y, width, height).data.buffer);
    }
    ABGRToARGB(abgrData, rgbData, width, height, offset, scanlength);
  };
  Native["com/nokia/mid/ui/DirectUtils.makeMutable.(Ljavax/microedition/lcdui/Image;)V"] = function(addr, imageAddr) {
    var imageData = getHandle(getHandle(imageAddr).imageData);
    imageData.isMutable = 1;
    NativeMap.get(getHandle(imageAddr).imageData).pixels = null;
  };
  Native["com/nokia/mid/ui/DirectUtils.setPixels.(Ljavax/microedition/lcdui/Image;I)V"] = function(addr, imageAddr, argb) {
    var image = getHandle(imageAddr);
    var width = image.width;
    var height = image.height;
    var ctx = NativeMap.get(image.imageData).context;
    var ctxImageData = ctx.createImageData(width, height);
    var pixels = new Int32Array(ctxImageData.data.buffer);
    var color = swapRB(argb);
    var i = 0;
    for (var y = 0;y < height;++y) {
      for (var x = 0;x < width;++x) {
        pixels[i++] = color;
      }
    }
    ctx.putImageData(ctxImageData, 0, 0);
  };
  var FACE_SYSTEM = 0;
  var FACE_MONOSPACE = 32;
  var FACE_PROPORTIONAL = 64;
  var STYLE_PLAIN = 0;
  var STYLE_BOLD = 1;
  var STYLE_ITALIC = 2;
  var STYLE_UNDERLINED = 4;
  var SIZE_SMALL = 8;
  var SIZE_MEDIUM = 0;
  var SIZE_LARGE = 16;
  Native["javax/microedition/lcdui/Font.init.(III)V"] = function(addr, face, style, size) {
    var self = getHandle(addr);
    // 19px suits screens 320px on the long side; smaller screens get a proportionally smaller font, since their games
    // lay text out for the phone's small fonts (a 176x208 game at 19px cut its lines off), but not below 12px, the size
    // of the phones' own CJK fonts. Screens 320px or more on the long side (240x320, 320x240, ...) are unchanged.
    var longSide = Math.max(offscreenCanvas.width, offscreenCanvas.height);
    var defaultSize = config.fontSize ? config.fontSize : Math.max(12, Math.min(19, Math.round(longSide * 19 / 320)), offscreenCanvas.height / 35 | 0);
    if (size & SIZE_SMALL) {
      size = defaultSize / 1.25;
      if (!config.fontSize) {
        size = Math.max(12, size); // the same 12px floor as the default size
      }
    } else {
      if (size & SIZE_LARGE) {
        size = defaultSize * 1.25;
      } else {
        size = defaultSize;
      }
    }
    size |= 0;
    if (style & STYLE_BOLD) {
      style = "bold ";
    } else {
      if (style & STYLE_ITALIC) {
        style = "italic ";
      } else {
        style = "";
      }
    }
    if (face & FACE_MONOSPACE) {
      face = "monospace";
    } else {
      if (face & FACE_PROPORTIONAL) {
        face = "sans-serif";
      } else {
        face = "Arial,Helvetica,sans-serif";
      }
    }
    self.baseline = size | 0;
    self.height = size * FONT_HEIGHT_MULTIPLIER | 0;
    var context = document.createElement("canvas").getContext("2d");
    setNative(addr, context);
    context.canvas.width = 0;
    context.canvas.height = 0;
    context.font = style + size + "px " + face;
    context.fontSize = size;
  };
  function calcStringWidth(fontContext, str) {
    // Until the emoji sheets load (after the first frame), emoji are drawn as plain text: measure them that way.
    if (!emoji.loaded) {
      return fontContext.measureText(str).width | 0;
    }
    var emojiLen = 0;
    var len = fontContext.measureText(str.replace(emoji.regEx, function() {
      emojiLen += fontContext.fontSize;
      return "";
    })).width | 0;
    return len + emojiLen;
  }
  var defaultFontAddress;
  function getDefaultFontAddress() {
    if (!defaultFontAddress) {
      var classInfo = CLASSES.loadClass("javax/microedition/lcdui/Font");
      defaultFontAddress = J2ME.allocUncollectableObject(classInfo);
      var methodInfo = classInfo.getMethodByNameString("<init>", "(III)V", false);
      J2ME.preemptionLockLevel++;
      J2ME.getLinkedMethod(methodInfo)(defaultFontAddress, 0, 0, 0);
      release || J2ME.Debug.assert(!U, "Unexpected unwind during createException.");
      J2ME.preemptionLockLevel--;
    }
    return defaultFontAddress;
  }
  Native["javax/microedition/lcdui/Font.getDefaultFont.()Ljavax/microedition/lcdui/Font;"] = function(addr) {
    return getDefaultFontAddress();
  };
  Native["javax/microedition/lcdui/Font.stringWidth.(Ljava/lang/String;)I"] = function(addr, strAddr) {
    var fontContext = NativeMap.get(addr);
    return calcStringWidth(fontContext, J2ME.fromStringAddr(strAddr));
  };
  Native["javax/microedition/lcdui/Font.charWidth.(C)I"] = function(addr, char) {
    var fontContext = NativeMap.get(addr);
    return fontContext.measureText(String.fromCharCode(char)).width | 0;
  };
  Native["javax/microedition/lcdui/Font.charsWidth.([CII)I"] = function(addr, charsAddr, offset, len) {
    var fontContext = NativeMap.get(addr);
    return calcStringWidth(fontContext, J2ME.fromJavaChars(charsAddr, offset, len));
  };
  Native["javax/microedition/lcdui/Font.substringWidth.(Ljava/lang/String;II)I"] = function(addr, strAddr, offset, len) {
    var fontContext = NativeMap.get(addr);
    return calcStringWidth(fontContext, J2ME.fromStringAddr(strAddr).slice(offset, offset + len));
  };
  var HCENTER = 1;
  var VCENTER = 2;
  var LEFT = 4;
  var RIGHT = 8;
  var TOP = 16;
  var BOTTOM = 32;
  var BASELINE = 64;
  function withTextAnchor(c, fontContext, anchor, x, str) {
    if (anchor & RIGHT || anchor & HCENTER) {
      var w = calcStringWidth(fontContext, str);
      if (anchor & RIGHT) {
        x -= w;
      } else {
        if (anchor & HCENTER) {
          x -= w >>> 1 | 0;
        }
      }
    }
    if (anchor & BOTTOM) {
      c.textBaseline = "bottom";
    } else {
      if (anchor & BASELINE) {
        c.textBaseline = "alphabetic";
      } else {
        if (anchor & VCENTER) {
          throw $.newIllegalArgumentException("VCENTER not allowed with text");
        } else {
          c.textBaseline = "top";
        }
      }
    }
    return x;
  }
  function inArc(dx, dy, rw, rh, start, arc) {
    var d = Math.atan2(dy / (rh || 1), dx / (rw || 1)) * 180 / Math.PI - start;
    return (d % 360 + 360) % 360 <= arc;
  }
  function normArc(start, arc) {
    if (Math.abs(arc) >= 360) {
      return [0, 360];
    }
    if (arc < 0) {
      start += arc;
      arc = -arc;
    }
    return [(start % 360 + 360) % 360, arc];
  }
  function arcOutline(c, x, y, w, h, start, arc) {
    var n = normArc(start, arc), rw = w / 2, rh = h / 2, cx = x + rw, cy = y + rh;
    var steps = Math.max(8, Math.ceil((w + h) * n[1] / 90));
    var lastX = NaN, lastY = NaN;
    for (var i = 0; i <= steps; i++) {
      var t = (n[0] + n[1] * i / steps) * Math.PI / 180;
      var px = Math.round(cx + rw * Math.cos(t)), py = Math.round(cy - rh * Math.sin(t));
      if (px !== lastX || py !== lastY) {
        c.rect(px, py, 1, 1);
        lastX = px;
        lastY = py;
      }
    }
  }
  function fillSpan(c, py, left, right) {
    var x0 = Math.ceil(left - .5), x1 = Math.floor(right - .5);
    if (x1 >= x0) {
      c.rect(x0, py, x1 - x0 + 1, 1);
    }
  }
  function triEdge(xa, ya, xb, yb, y) {
    return ya === yb ? xb : xa + (xb - xa) * (y - ya) / (yb - ya);
  }
  function fillTrianglePixels(c, x1, y1, x2, y2, x3, y3) {
    var t;
    if (y1 > y2) { t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; }
    if (y2 > y3) { t = x2; x2 = x3; x3 = t; t = y2; y2 = y3; y3 = t; }
    if (y1 > y2) { t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; }
    if (y1 === y3) {
      var l = Math.min(x1, x2, x3);
      c.rect(l, y1, Math.max(x1, x2, x3) - l + 1, 1);
      return;
    }
    var top = Math.ceil(y1 - .5), bot = Math.max(top, Math.floor(y3 - .5));
    for (var py = top; py <= bot; py++) {
      var cy = Math.min(Math.max(py + .5, y1), y3);
      var a = triEdge(x1, y1, x3, y3, cy);
      var b = cy < y2 ? triEdge(x1, y1, x2, y2, cy) : triEdge(x2, y2, x3, y3, cy);
      if (a > b) { t = a; a = b; b = t; }
      var x0 = Math.ceil(a - .5), xe = Math.max(x0, Math.floor(b - .5));
      c.rect(x0, py, xe - x0 + 1, 1);
    }
  }
  function fillArcPixels(c, x, y, w, h, start, arc) {
    var n = normArc(start, arc), full = n[1] >= 360, rw = w / 2, rh = h / 2, cx = x + rw, cy = y + rh;
    for (var py = y; py < y + h; py++) {
      var dy = (py + .5 - cy) / rh;
      if (dy * dy > 1) {
        continue;
      }
      var half = rw * Math.sqrt(1 - dy * dy);
      if (full) {
        fillSpan(c, py, cx - half, cx + half);
        continue;
      }
      var run = null, x0 = Math.ceil(cx - half - .5), x1 = Math.floor(cx + half - .5);
      for (var px = x0; px <= x1 + 1; px++) {
        var inside = px <= x1 && inArc(px + .5 - cx, cy - py - .5, rw, rh, n[0], n[1]);
        if (inside && run === null) {
          run = px;
        } else if (!inside && run !== null) {
          c.rect(run, py, px - run, 1);
          run = null;
        }
      }
    }
  }
  function roundRectOutline(c, x, y, w, h, aw, ah) {
    aw = Math.max(0, Math.min(aw, w));
    ah = Math.max(0, Math.min(ah, h));
    var rw = aw / 2 | 0, rh = ah / 2 | 0;
    c.rect(x + rw, y, w - 2 * rw + 1, 1);
    c.rect(x + rw, y + h, w - 2 * rw + 1, 1);
    c.rect(x, y + rh, 1, h - 2 * rh + 1);
    c.rect(x + w, y + rh, 1, h - 2 * rh + 1);
    if (aw && ah) {
      arcOutline(c, x, y, aw, ah, 90, 90);
      arcOutline(c, x + w - aw, y, aw, ah, 0, 90);
      arcOutline(c, x + w - aw, y + h - ah, aw, ah, 270, 90);
      arcOutline(c, x, y + h - ah, aw, ah, 180, 90);
    }
  }
  function roundRectFill(c, x, y, w, h, aw, ah) {
    var rw = Math.max(0, Math.min(aw, w)) / 2, rh = Math.max(0, Math.min(ah, h)) / 2;
    for (var py = y; py < y + h; py++) {
      var m = py + .5, dy = 0;
      if (m < y + rh) {
        dy = (y + rh - m) / rh;
      } else if (m > y + h - rh) {
        dy = (m - (y + h - rh)) / rh;
      }
      var inset = rh ? rw - rw * Math.sqrt(Math.max(0, 1 - dy * dy)) : 0;
      fillSpan(c, py, x + inset, x + w - inset);
    }
  }
  Native["javax/microedition/lcdui/Graphics.getDisplayColor.(I)I"] = function(addr, color) {
    return color & 16777215;
  };
  Native["javax/microedition/lcdui/Graphics.resetGC.()V"] = function(addr) {
    NativeMap.get(addr).resetGC();
  };
  Native["javax/microedition/lcdui/Graphics.reset.(IIII)V"] = function(addr, x1, y1, x2, y2) {
    NativeMap.get(addr).reset(x1, y1, x2, y2);
  };
  Native["javax/microedition/lcdui/Graphics.reset.()V"] = function(addr) {
    var info = NativeMap.get(addr);
    info.reset(0, 0, info.contextInfo.context.canvas.width, info.contextInfo.context.canvas.height);
  };
  Native["javax/microedition/lcdui/Graphics.copyArea.(IIIIIII)V"] = function(addr, x_src, y_src, width, height, x_dest, y_dest, anchor) {
    var self = getHandle(addr);
    if (isScreenGraphics(self)) {
      throw $.newIllegalStateException();
    }
    if (width <= 0 || height <= 0) {
      return;
    }
    var info = NativeMap.get(addr);
    var c = info.getGraphicsContext();
    var canvas = info.contextInfo.context.canvas;
    // snapshot the source first so overlapping copies behave correctly
    tempContext.canvas.width = width;
    tempContext.canvas.height = height;
    tempContext.clearRect(0, 0, width, height);
    tempContext.drawImage(canvas, x_src + info.transX, y_src + info.transY, width, height, 0, 0, width, height);
    renderRegion(c, tempContext.canvas, 0, 0, width, height, TRANS_NONE, x_dest, y_dest, anchor);
    tempContext.canvas.width = 0;
    tempContext.canvas.height = 0;
  };
  Native["javax/microedition/lcdui/Graphics.setDimensions.(II)V"] = function(addr, w, h) {
    NativeMap.get(addr).resetNonGC(0, 0, w, h);
  };
  Native["javax/microedition/lcdui/Graphics.translate.(II)V"] = function(addr, x, y) {
    NativeMap.get(addr).translate(x, y);
  };
  Native["javax/microedition/lcdui/Graphics.getTranslateX.()I"] = function(addr) {
    return NativeMap.get(addr).transX;
  };
  Native["javax/microedition/lcdui/Graphics.getTranslateY.()I"] = function(addr) {
    return NativeMap.get(addr).transY;
  };
  Native["javax/microedition/lcdui/Graphics.getMaxWidth.()S"] = function(addr) {
    return NativeMap.get(addr).contextInfo.context.canvas.width;
  };
  Native["javax/microedition/lcdui/Graphics.getMaxHeight.()S"] = function(addr) {
    return NativeMap.get(addr).contextInfo.context.canvas.height;
  };
  Native["javax/microedition/lcdui/Graphics.getCreator.()Ljava/lang/Object;"] = function(addr) {
    var self = getHandle(addr);
    return self.creator;
  };
  Native["javax/microedition/lcdui/Graphics.setCreator.(Ljava/lang/Object;)V"] = function(addr, creatorAddr) {
    var self = getHandle(addr);
    if (self.creator === J2ME.Constants.NULL) {
      self.creator = creatorAddr;
    }
  };
  Native["javax/microedition/lcdui/Graphics.getColor.()I"] = function(addr) {
    var info = NativeMap.get(addr);
    return info.red << 16 | info.green << 8 | info.blue;
  };
  Native["javax/microedition/lcdui/Graphics.getRedComponent.()I"] = function(addr) {
    return NativeMap.get(addr).red;
  };
  Native["javax/microedition/lcdui/Graphics.getGreenComponent.()I"] = function(addr) {
    return NativeMap.get(addr).green;
  };
  Native["javax/microedition/lcdui/Graphics.getBlueComponent.()I"] = function(addr) {
    return NativeMap.get(addr).blue;
  };
  Native["javax/microedition/lcdui/Graphics.getGrayScale.()I"] = function(addr) {
    var info = NativeMap.get(addr);
    return info.red * 76 + info.green * 150 + info.blue * 29 >>> 8;
  };
  Native["javax/microedition/lcdui/Graphics.setColor.(III)V"] = function(addr, red, green, blue) {
    if (red < 0 || red > 255 || green < 0 || green > 255 || blue < 0 || blue > 255) {
      throw $.newIllegalArgumentException("Value out of range");
    }
    NativeMap.get(addr).setPixel(255, red, green, blue);
  };
  Native["javax/microedition/lcdui/Graphics.setColor.(I)V"] = function(addr, rgb) {
    var red = rgb >>> 16 & 255;
    var green = rgb >>> 8 & 255;
    var blue = rgb & 255;
    var info = NativeMap.get(addr);
    // alpha too: after DirectGraphics.setARGBColor, setColor makes the colour opaque again.
    if (info.alpha !== 255 || red != info.red || green != info.green || blue != info.blue) {
      info.setPixel(255, red, green, blue);
    }
  };
  Native["javax/microedition/lcdui/Graphics.setGrayScale.(I)V"] = function(addr, value) {
    if (value < 0 || value > 255) {
      throw $.newIllegalArgumentException("Gray value out of range");
    }
    var info = NativeMap.get(addr);
    if (info.alpha !== 255 || value != info.red || value != info.green || value != info.blue) {
      info.setPixel(255, value, value, value);
    }
  };
  Native["javax/microedition/lcdui/Graphics.getFont.()Ljavax/microedition/lcdui/Font;"] = function(addr) {
    return NativeMap.get(addr).currentFont;
  };
  Native["javax/microedition/lcdui/Graphics.setFont.(Ljavax/microedition/lcdui/Font;)V"] = function(addr, fontAddr) {
    NativeMap.get(addr).setFont(fontAddr);
  };
  var SOLID = 0;
  var DOTTED = 1;
  Native["javax/microedition/lcdui/Graphics.setStrokeStyle.(I)V"] = function(addr, style) {
    if (style !== SOLID && style !== DOTTED) {
      throw $.newIllegalArgumentException("Invalid stroke style");
    }
  };
  Native["javax/microedition/lcdui/Graphics.getStrokeStyle.()I"] = function(addr) {
    return SOLID;
  };
  Native["javax/microedition/lcdui/Graphics.getClipX.()I"] = function(addr) {
    var info = NativeMap.get(addr);
    return info.clipX1 - info.transX;
  };
  Native["javax/microedition/lcdui/Graphics.getClipY.()I"] = function(addr) {
    var info = NativeMap.get(addr);
    return info.clipY1 - info.transY;
  };
  Native["javax/microedition/lcdui/Graphics.getClipWidth.()I"] = function(addr) {
    var info = NativeMap.get(addr);
    return info.clipX2 - info.clipX1;
  };
  Native["javax/microedition/lcdui/Graphics.getClipHeight.()I"] = function(addr) {
    var info = NativeMap.get(addr);
    return info.clipY2 - info.clipY1;
  };
  Native["javax/microedition/lcdui/Graphics.getClip.([I)V"] = function(addr, regionAddr) {
    var region = J2ME.getArrayFromAddr(regionAddr);
    var info = NativeMap.get(addr);
    region[0] = info.clipX1 - info.transX;
    region[1] = info.clipY1 - info.transY;
    region[2] = info.clipX2 - info.transX;
    region[3] = info.clipY2 - info.transY;
    //console.log("getClip",region)
  };
  Native["javax/microedition/lcdui/Graphics.clipRect.(IIII)V"] = function(addr, x, y, width, height) {
    var info = NativeMap.get(addr);
    //console.log("clipRect",x, y, width, height, info.clipX1, info.clipY1, info.clipX2, info.clipY2)
    info.setClip(x, y, width, height, info.clipX1, info.clipY1, info.clipX2, info.clipY2);
  };
  var TYPE_USHORT_4444_ARGB = 4444;
  var TYPE_USHORT_565_RGB = 565;
  Native["com/nokia/mid/ui/DirectGraphicsImp.setARGBColor.(I)V"] = function(addr, argb) {
    var self = getHandle(addr);
    var alpha = argb >>> 24;
    var red = argb >>> 16 & 255;
    var green = argb >>> 8 & 255;
    var blue = argb & 255;
    NativeMap.get(self.graphics).setPixel(alpha, red, green, blue);
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.getAlphaComponent.()I"] = function(addr) {
    var self = getHandle(addr);
    return NativeMap.get(self.graphics).alpha;
  };
  function transRgba(arr) {

    for (let i = 0; i < arr.length; i++) {
        arr[i] = trans10to16(arr[i]);
    }
    return '#'+arr.join('');
}
function trans10to16(num10) {
    let rusult = 0;
    result = num10.toString(16);
    if(result.length==1){
      result="0"+result;
    }
    return result;
}

Native["com/nokia/mid/ui/DirectGraphicsImp.fillPolygon.([II[IIII)V"] = function(addr, xPointsAddr, xOffset, yPointsAddr, yOffset, nPoints, argbColor) {
    if (nPoints <= 0) {
      return;
    }
    var self = getHandle(addr);
    var xPoints = J2ME.getArrayFromAddr(xPointsAddr);
    if (!xPoints) {
      throw $.newNullPointerException("xPoints array is null");
    }
    var yPoints = J2ME.getArrayFromAddr(yPointsAddr);
    if (!yPoints) {
      throw $.newNullPointerException("yPoints array is null");
    }
    var alpha = (argbColor >>> 24) / 255;
    var red = argbColor >>> 16 & 255;
    var green = argbColor >>> 8 & 255;
    var blue = argbColor & 255;

    var c = NativeMap.get(self.graphics).getGraphicsContext();
    var prevFill = c.fillStyle;
    c.fillStyle = "rgba(" + red + "," + green + "," + blue + "," + alpha + ")";
    c.beginPath();
    c.moveTo(xPoints[xOffset], yPoints[yOffset]);
    for (var k = 1; k < nPoints; k++) {
      c.lineTo(xPoints[xOffset + k], yPoints[yOffset + k]);
    }
    c.closePath();
    c.fill();
    c.fillStyle = prevFill;
  };
    // ====== Nokia UI DirectGraphics: completed natives ======
  var NOKIA_FLIP_H = 0x2000, NOKIA_FLIP_V = 0x4000;
  var nokiaTransformCache = {};
  // Converts Nokia "manipulation" (FLIP_HORIZONTAL | FLIP_VERTICAL | ROTATE_90/180/270) into one of the 8 MIDP
  // sprite transforms. Nokia UI API: the counter-clockwise rotation is done first, then the vertical flip, then the
  // horizontal flip.
  function nokiaManipulationToTransform(m) {
    var cached = nokiaTransformCache[m];
    if (cached !== undefined) {
      return cached;
    }
    var flipH = (m & NOKIA_FLIP_H) !== 0, flipV = (m & NOKIA_FLIP_V) !== 0, rot = m & 0x1FF;
    if (rot !== 0 && rot !== 90 && rot !== 180 && rot !== 270) {
      throw $.newIllegalArgumentException("Illegal manipulation");
    }
    function apply(x, y) {
      for (var r = rot; r > 0; r -= 90) { var t = x; x = y; y = -t; }
      if (flipV) { y = -y; }
      if (flipH) { x = -x; }
      return [x, y];
    }
    var e1 = apply(1, 0), e2 = apply(0, 1);
    var table = [
      [TRANS_NONE, 1, 0, 0, 1], [TRANS_ROT90, 0, 1, -1, 0], [TRANS_ROT180, -1, 0, 0, -1],
      [TRANS_ROT270, 0, -1, 1, 0], [TRANS_MIRROR, -1, 0, 0, 1], [TRANS_MIRROR_ROT90, 0, -1, -1, 0],
      [TRANS_MIRROR_ROT180, 1, 0, 0, -1], [TRANS_MIRROR_ROT270, 0, 1, 1, 0]
    ];
    var result = TRANS_NONE;
    for (var i = 0; i < table.length; i++) {
      var t = table[i];
      if (t[1] === e1[0] && t[2] === e1[1] && t[3] === e2[0] && t[4] === e2[1]) {
        result = t[0];
        break;
      }
    }
    nokiaTransformCache[m] = result;
    return result;
  }
  function argbToCss(argb) {
    return "rgba(" + (argb >>> 16 & 255) + "," + (argb >>> 8 & 255) + "," + (argb & 255) + "," + ((argb >>> 24) / 255) + ")";
  }
  function nokiaGraphicsContext(addr) {
    return NativeMap.get(getHandle(addr).graphics).getGraphicsContext();
  }
  function nokiaPath(c, xs, xo, ys, yo, n, offset) {
    c.beginPath();
    c.moveTo(xs[xo] + offset, ys[yo] + offset);
    for (var k = 1; k < n; k++) {
      c.lineTo(xs[xo + k] + offset, ys[yo + k] + offset);
    }
    c.closePath();
  }
  function nokiaFillOrStroke(c, argb, stroke) {
    var prevFill = c.fillStyle, prevStroke = c.strokeStyle;
    var css = argbToCss(argb);
    if (stroke) { c.strokeStyle = css; c.stroke(); c.strokeStyle = prevStroke; }
    else { c.fillStyle = css; c.fill(); c.fillStyle = prevFill; }
  }
  Native["com/nokia/mid/ui/DirectGraphicsImp.fillTriangle.(IIIIIII)V"] = function(addr, x1, y1, x2, y2, x3, y3, argb) {
    var c = nokiaGraphicsContext(addr);
    c.beginPath();
    fillTrianglePixels(c, x1, y1, x2, y2, x3, y3);
    nokiaFillOrStroke(c, argb, false);
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawTriangle.(IIIIIII)V"] = function(addr, x1, y1, x2, y2, x3, y3, argb) {
    var c = nokiaGraphicsContext(addr);
    c.beginPath();
    c.moveTo(x1 + .5, y1 + .5);
    c.lineTo(x2 + .5, y2 + .5);
    c.lineTo(x3 + .5, y3 + .5);
    c.closePath();
    nokiaFillOrStroke(c, argb, true);
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawPolygon.([II[IIII)V"] = function(addr, xPointsAddr, xOffset, yPointsAddr, yOffset, nPoints, argb) {
    if (nPoints <= 0) {
      return;
    }
    var xs = J2ME.getArrayFromAddr(xPointsAddr);
    if (!xs) { throw $.newNullPointerException("xPoints array is null"); }
    var ys = J2ME.getArrayFromAddr(yPointsAddr);
    if (!ys) { throw $.newNullPointerException("yPoints array is null"); }
    var c = nokiaGraphicsContext(addr);
    nokiaPath(c, xs, xOffset, ys, yOffset, nPoints, .5);
    nokiaFillOrStroke(c, argb, true);
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.getNativePixelFormat.()I"] = function(addr) {
    return TYPE_USHORT_4444_ARGB;
  };
  var drawElementBorderWarned = false;
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawElementBorder.(IIIIIZ)V"] = function(addr, type, x, y, w, h, focused) {
    if (!drawElementBorderWarned) {
      drawElementBorderWarned = true;
      console.warn("DirectGraphicsImp.drawElementBorder is a no-op");
    }
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawImage.(Ljavax/microedition/lcdui/Image;IIII)V"] = function(addr, imageAddr, x, y, anchor, manipulation) {
    if (imageAddr === J2ME.Constants.NULL) {
      throw $.newNullPointerException("image is null");
    }
    var image = getHandle(imageAddr);
    var imageData = getHandle(image.imageData);
    var transform = nokiaManipulationToTransform(manipulation);
    var c = nokiaGraphicsContext(addr);
    renderRegion(c, NativeMap.get(image.imageData).context.canvas, 0, 0, imageData.width, imageData.height, transform, x, y, anchor);
  };

  // --- pixel format helpers ---
  var TYPE_BYTE_1_GRAY = 1, TYPE_BYTE_1_GRAY_VERTICAL = -1, TYPE_BYTE_2_GRAY = 2, TYPE_BYTE_4_GRAY = 4, TYPE_BYTE_8_GRAY = 8,
      TYPE_BYTE_332_RGB = 332, TYPE_USHORT_444_RGB = 444, TYPE_USHORT_555_RGB = 555, TYPE_USHORT_1555_ARGB = 1555,
      TYPE_INT_888_RGB = 888, TYPE_INT_8888_ARGB = 8888;
  function packRGBA(r, g, b, a) { // little-endian ABGR int as stored in canvas ImageData
    return (a << 24 | b << 16 | g << 8 | r) | 0;
  }
  function bppOfByteFormat(format) {
    switch (format) {
      case TYPE_BYTE_1_GRAY: return 1;
      case TYPE_BYTE_2_GRAY: return 2;
      case TYPE_BYTE_4_GRAY: return 4;
      case TYPE_BYTE_8_GRAY: case TYPE_BYTE_332_RGB: return 8;
    }
    throw $.newIllegalArgumentException("Format unsupported");
  }
  function readRawBytePixel(arr, bpp, p) {
    switch (bpp) {
      case 1: return arr[p >> 3] >> (7 - (p & 7)) & 1;
      case 2: return arr[p >> 2] >> (6 - 2 * (p & 3)) & 3;
      case 4: return arr[p >> 1] >> (4 - 4 * (p & 1)) & 15;
      default: return arr[p] & 255;
    }
  }
  function writeRawBytePixel(arr, bpp, p, v) {
    switch (bpp) {
      case 1: { var s = 7 - (p & 7); arr[p >> 3] = arr[p >> 3] & ~(1 << s) | (v & 1) << s; break; }
      case 2: { var s2 = 6 - 2 * (p & 3); arr[p >> 2] = arr[p >> 2] & ~(3 << s2) | (v & 3) << s2; break; }
      case 4: { var s4 = 4 - 4 * (p & 1); arr[p >> 1] = arr[p >> 1] & ~(15 << s4) | (v & 15) << s4; break; }
      default: arr[p] = v;
    }
  }
  function bytePixelToABGR(raw, bpp, format) {
    if (format === TYPE_BYTE_332_RGB) {
      var r = raw >> 5 & 7, g = raw >> 2 & 7, b = raw & 3;
      return packRGBA(r * 255 / 7 | 0, g * 255 / 7 | 0, b * 85, 255);
    }
    var gray = bpp === 8 ? raw : raw * 255 / ((1 << bpp) - 1) | 0;
    return packRGBA(gray, gray, gray, 255);
  }
  function abgrToBytePixel(abgr, bpp, format) {
    var r = abgr & 255, g = abgr >> 8 & 255, b = abgr >> 16 & 255;
    if (format === TYPE_BYTE_332_RGB) {
      return r >> 5 << 5 | g >> 5 << 2 | b >> 6;
    }
    var gray = (r * 299 + g * 587 + b * 114) / 1000 | 0;
    return bpp === 8 ? gray : gray >> 8 - bpp;
  }
  function shortPixelToABGR(v, format, useAlpha) {
    var a = 255, r, g, b;
    v &= 65535;
    switch (format) {
      case TYPE_USHORT_4444_ARGB:
        a = (v >> 12 & 15) * 17; r = (v >> 8 & 15) * 17; g = (v >> 4 & 15) * 17; b = (v & 15) * 17; break;
      case TYPE_USHORT_565_RGB:
        r = v >> 11 & 31; r = r << 3 | r >> 2; g = v >> 5 & 63; g = g << 2 | g >> 4; b = v & 31; b = b << 3 | b >> 2; break;
      case TYPE_USHORT_444_RGB:
        r = (v >> 8 & 15) * 17; g = (v >> 4 & 15) * 17; b = (v & 15) * 17; break;
      case TYPE_USHORT_555_RGB:
        r = v >> 10 & 31; r = r << 3 | r >> 2; g = v >> 5 & 31; g = g << 3 | g >> 2; b = v & 31; b = b << 3 | b >> 2; break;
      case TYPE_USHORT_1555_ARGB:
        a = v >> 15 & 1 ? 255 : 0; r = v >> 10 & 31; r = r << 3 | r >> 2; g = v >> 5 & 31; g = g << 3 | g >> 2; b = v & 31; b = b << 3 | b >> 2; break;
      default:
        throw $.newIllegalArgumentException("Format unsupported");
    }
    return packRGBA(r, g, b, useAlpha ? a : 255);
  }
  function abgrToShortPixel(abgr, format) {
    var a = abgr >>> 24, r = abgr & 255, g = abgr >> 8 & 255, b = abgr >> 16 & 255;
    switch (format) {
      case TYPE_USHORT_4444_ARGB: return a >> 4 << 12 | r >> 4 << 8 | g >> 4 << 4 | b >> 4;
      case TYPE_USHORT_565_RGB: return r >> 3 << 11 | g >> 2 << 5 | b >> 3;
      case TYPE_USHORT_444_RGB: return r >> 4 << 8 | g >> 4 << 4 | b >> 4;
      case TYPE_USHORT_555_RGB: return r >> 3 << 10 | g >> 3 << 5 | b >> 3;
      case TYPE_USHORT_1555_ARGB: return (a >= 128 ? 32768 : 0) | r >> 3 << 10 | g >> 3 << 5 | b >> 3;
    }
    throw $.newIllegalArgumentException("Format unsupported");
  }
  // Builds an image of width x height through fill(abgrInt32Array) and draws it with the Nokia manipulation applied.
  function nokiaBlit(addr, x, y, width, height, manipulation, fill) {
    if (width <= 0 || height <= 0) {
      return;
    }
    var transform = nokiaManipulationToTransform(manipulation);
    tempContext.canvas.width = width;
    tempContext.canvas.height = height;
    var imageData = tempContext.createImageData(width, height);
    fill(new Int32Array(imageData.data.buffer));
    tempContext.putImageData(imageData, 0, 0);
    var c = nokiaGraphicsContext(addr);
    renderRegion(c, tempContext.canvas, 0, 0, width, height, transform, x, y, 0);
    tempContext.canvas.width = 0;
    tempContext.canvas.height = 0;
  }
  // Reads a region of the target (in Graphics coordinates) as ABGR ints.
  function nokiaReadRegion(addr, x, y, width, height) {
    var info = NativeMap.get(getHandle(addr).graphics);
    var data = info.contextInfo.context.getImageData(x + info.transX, y + info.transY, width, height).data;
    return new Int32Array(data.buffer);
  }
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([SZIIIIIIII)V"] = function(addr, pixelsAddr, transparency, offset, scanlength, x, y, width, height, manipulation, format) {
    var pixels = J2ME.getArrayFromAddr(pixelsAddr);
    if (!pixels) { throw $.newNullPointerException("Pixels array is null"); }
    nokiaBlit(addr, x, y, width, height, manipulation, function(out) {
      var i = 0;
      for (var row = 0; row < height; row++) {
        var j = offset + row * scanlength;
        for (var col = 0; col < width; col++) {
          out[i++] = shortPixelToABGR(pixels[j++], format, transparency);
        }
      }
    });
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([IZIIIIIIII)V"] = function(addr, pixelsAddr, transparency, offset, scanlength, x, y, width, height, manipulation, format) {
    var pixels = J2ME.getArrayFromAddr(pixelsAddr);
    if (!pixels) { throw $.newNullPointerException("Pixels array is null"); }
    if (format !== TYPE_INT_8888_ARGB && format !== TYPE_INT_888_RGB) {
      throw $.newIllegalArgumentException("Format unsupported");
    }
    var useAlpha = transparency && format === TYPE_INT_8888_ARGB;
    nokiaBlit(addr, x, y, width, height, manipulation, function(out) {
      var i = 0;
      for (var row = 0; row < height; row++) {
        var j = offset + row * scanlength;
        for (var col = 0; col < width; col++) {
          var argb = pixels[j++];
          out[i++] = packRGBA(argb >> 16 & 255, argb >> 8 & 255, argb & 255, useAlpha ? argb >>> 24 : 255);
        }
      }
    });
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.drawPixels.([B[BIIIIIIII)V"] = function(addr, pixelsAddr, maskAddr, offset, scanlength, x, y, width, height, manipulation, format) {
    var pixels = J2ME.getArrayFromAddr(pixelsAddr);
    if (!pixels) { throw $.newNullPointerException("Pixels array is null"); }
    var mask = maskAddr === J2ME.Constants.NULL ? null : J2ME.getArrayFromAddr(maskAddr);
    var bpp = bppOfByteFormat(format);
    nokiaBlit(addr, x, y, width, height, manipulation, function(out) {
      var i = 0;
      for (var row = 0; row < height; row++) {
        var p = offset + row * scanlength;
        for (var col = 0; col < width; col++, p++) {
          var abgr = bytePixelToABGR(readRawBytePixel(pixels, bpp, p), bpp, format);
          if (mask && readRawBytePixel(mask, bpp, p) === 0) {
            abgr = 0;
          }
          out[i++] = abgr;
        }
      }
    });
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.getPixels.([SIIIIIII)V"] = function(addr, pixelsAddr, offset, scanlength, x, y, width, height, format) {
    var pixels = J2ME.getArrayFromAddr(pixelsAddr);
    if (!pixels) { throw $.newNullPointerException("Pixels array is null"); }
    abgrToShortPixel(0, format); // validates the format
    var abgr = nokiaReadRegion(addr, x, y, width, height);
    var i = 0;
    for (var row = 0; row < height; row++) {
      var j = offset + row * scanlength;
      for (var col = 0; col < width; col++) {
        pixels[j++] = abgrToShortPixel(abgr[i++], format);
      }
    }
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.getPixels.([IIIIIIII)V"] = function(addr, pixelsAddr, offset, scanlength, x, y, width, height, format) {
    var pixels = J2ME.getArrayFromAddr(pixelsAddr);
    if (!pixels) { throw $.newNullPointerException("Pixels array is null"); }
    if (format !== TYPE_INT_8888_ARGB && format !== TYPE_INT_888_RGB) {
      throw $.newIllegalArgumentException("Format unsupported");
    }
    var abgr = nokiaReadRegion(addr, x, y, width, height);
    var i = 0;
    for (var row = 0; row < height; row++) {
      var j = offset + row * scanlength;
      for (var col = 0; col < width; col++) {
        var argb = swapRB(abgr[i++]);
        pixels[j++] = format === TYPE_INT_888_RGB ? argb & 16777215 : argb;
      }
    }
  };
  Native["com/nokia/mid/ui/DirectGraphicsImp.getPixels.([B[BIIIIIII)V"] = function(addr, pixelsAddr, maskAddr, offset, scanlength, x, y, width, height, format) {
    var pixels = J2ME.getArrayFromAddr(pixelsAddr);
    if (!pixels) { throw $.newNullPointerException("Pixels array is null"); }
    var mask = maskAddr === J2ME.Constants.NULL ? null : J2ME.getArrayFromAddr(maskAddr);
    var bpp = bppOfByteFormat(format);
    var abgr = nokiaReadRegion(addr, x, y, width, height);
    var i = 0;
    for (var row = 0; row < height; row++) {
      var p = offset + row * scanlength;
      for (var col = 0; col < width; col++, p++) {
        var v = abgr[i++];
        writeRawBytePixel(pixels, bpp, p, abgrToBytePixel(v, bpp, format));
        if (mask) {
          writeRawBytePixel(mask, bpp, p, v >>> 24 >= 128 ? (1 << bpp) - 1 : 0);
        }
      }
    }
  };
  // ====== end Nokia UI DirectGraphics ======
  Native["javax/microedition/lcdui/Graphics.render.(Ljavax/microedition/lcdui/Image;III)Z"] = function(addr, imageAddr, x, y, anchor) {
    var image = getHandle(imageAddr);
    renderRegion(NativeMap.get(addr).getGraphicsContext(), NativeMap.get(image.imageData).context.canvas, 0, 0, image.width, image.height, TRANS_NONE, x, y, anchor);
    return 1;
  };
  Native["javax/microedition/lcdui/Graphics.drawRegion.(Ljavax/microedition/lcdui/Image;IIIIIIII)V"] = function(addr, srcAddr, x_src, y_src, width, height, transform, x_dest, y_dest, anchor) {
    if (srcAddr === J2ME.Constants.NULL) {
      throw $.newNullPointerException("src image is null");
    }
    var src = getHandle(srcAddr);
    //console.log(addr, srcAddr, x_src, y_src, width, height, transform, x_dest, y_dest, anchor)
    renderRegion(NativeMap.get(addr).getGraphicsContext(), NativeMap.get(src.imageData).context.canvas, x_src, y_src, width, height, transform, x_dest, y_dest, anchor);
  };
  Native["javax/microedition/lcdui/Graphics.drawImage.(Ljavax/microedition/lcdui/Image;III)V"] = function(addr, imageAddr, x, y, anchor) {
    if (imageAddr === J2ME.Constants.NULL) {
      throw $.newNullPointerException("image is null");
    }
    var image = getHandle(imageAddr);
    var imageData = getHandle(image.imageData);
    //console.log(imageData,x, y)
    renderRegion(NativeMap.get(addr).getGraphicsContext(), NativeMap.get(image.imageData).context.canvas, 0, 0, imageData.width, imageData.height, TRANS_NONE, x, y, anchor);
  };


  function GraphicsInfo(contextInfo) {
    this.contextInfo = contextInfo;
    this.transX = 0;
    this.transY = 0;
    this.clipX1 = 0;
    this.clipY1 = 0;
    this.clipX2 = contextInfo.context.canvas.width;
    this.clipY2 = contextInfo.context.canvas.height;
    this.currentFont = getDefaultFontAddress();
    this.alpha = 255;
    this.red = 0;
    this.green = 0;
    this.blue = 0;
  }
  GraphicsInfo.prototype.setFont = function(font) {
    if (J2ME.Constants.NULL === font) {
      font = getDefaultFontAddress();
    }
    if (this.currentFont !== font) {
      this.currentFont = font;
      if (this.contextInfo.currentlyAppliedGraphicsInfo === this) {
        this.contextInfo.context.font = NativeMap.get(font).font;
      }
    }
  };
  GraphicsInfo.prototype.setPixel = function(alpha, red, green, blue) {
    if (this.alpha !== alpha || this.red !== red || this.green !== green || this.blue !== blue) {
      this.alpha = alpha;
      this.red = red;
      this.green = green;
      this.blue = blue;
      if (this.contextInfo.currentlyAppliedGraphicsInfo === this) {
        var c = this.contextInfo.context;
        c.fillStyle = c.strokeStyle = util.rgbaToCSS(red, green, blue, alpha / 255);
      }
    }
  };
  GraphicsInfo.prototype.resetGC = function() {
    this.setFont(J2ME.Constants.NULL);
    this.setPixel(255, 0, 0, 0);
  };
  GraphicsInfo.prototype.reset = function(x1, y1, x2, y2) {
    this.resetGC();
    this.resetNonGC(x1, y1, x2, y2);
  };
  GraphicsInfo.prototype.resetNonGC = function(x1, y1, x2, y2) {
    this.translate(-this.transX, -this.transY);
    this.setClip(x1, y1, x2 - x1, y2 - y1, 0, 0, this.contextInfo.context.canvas.width, this.contextInfo.context.canvas.height);
  };
  GraphicsInfo.prototype.translate = function(x, y) {
    x = x | 0;
    y = y | 0;
    if (x !== 0 || y !== 0) {
      this.transX += x;
      this.transY += y;
      if (this.contextInfo.currentlyAppliedGraphicsInfo === this) {
        this.contextInfo.context.translate(x, y);
      }
    }
  };
  GraphicsInfo.prototype.setClip = function(x, y, width, height, minX, minY, maxX, maxY) {
    var newX1 = x + this.transX;
    var newY1 = y + this.transY;
    var newX2 = newX1 + width;
    var newY2 = newY1 + height;
    newX1 = Math.max(minX, newX1);
    newY1 = Math.max(minY, newY1);
    newX2 = Math.min(maxX, newX2);
    newY2 = Math.min(maxY, newY2);
    if (width <= 0 || height <= 0 || newX2 <= newX1 || newY2 <= newY1) {
      newX1 = newY1 = newX2 = newY2 = 0;
    }
    if (this.clipX1 === newX1 && this.clipY1 === newY1 && this.clipX2 === newX2 && this.clipY2 === newY2) {
      return;
    }
    if (this.contextInfo.currentlyAppliedGraphicsInfo === this) {
      this.contextInfo.currentlyAppliedGraphicsInfo = null;
    }
    this.clipX1 = newX1;
    this.clipY1 = newY1;
    this.clipX2 = newX2;
    this.clipY2 = newY2;
  };
  GraphicsInfo.prototype.getGraphicsContext = function() {
    if (this.contextInfo.currentlyAppliedGraphicsInfo !== this) {
      this.contextInfo.applyGraphics(this);
    }
    return this.contextInfo.context;
  };
  function ContextInfo(ctx) {
    this.currentlyAppliedGraphicsInfo = null;
    this.context = ctx;
    ctx.save();
  }
  ContextInfo.prototype.applyGraphics = function(graphicsInfo) {
    this.context.restore();
    this.context.save();
    this.context.textAlign = "left";
    this.context.fillStyle = this.context.strokeStyle = util.rgbaToCSS(graphicsInfo.red, graphicsInfo.green, graphicsInfo.blue, graphicsInfo.alpha / 255);
    this.context.font = NativeMap.get(graphicsInfo.currentFont).font;
    this.context.beginPath();
    this.context.rect(graphicsInfo.clipX1, graphicsInfo.clipY1, graphicsInfo.clipX2 - graphicsInfo.clipX1, graphicsInfo.clipY2 - graphicsInfo.clipY1);
    this.context.clip();
    this.context.translate(graphicsInfo.transX, graphicsInfo.transY);
    this.currentlyAppliedGraphicsInfo = graphicsInfo;
  };
  Native["javax/microedition/lcdui/Graphics.initScreen0.(I)V"] = function(addr, displayId) {
    var self = getHandle(addr);
    self.displayId = displayId;
    setNative(addr, new GraphicsInfo(screenContextInfo));
    self.creator = J2ME.Constants.NULL;
  };
  Native["javax/microedition/lcdui/Graphics.initImage0.(Ljavax/microedition/lcdui/Image;)V"] = function(addr, imgAddr) {
    var self = getHandle(addr);
    var img = getHandle(imgAddr);
    self.displayId = -1;
    setNative(addr, new GraphicsInfo(NativeMap.get(img.imageData)));
    self.creator = J2ME.Constants.NULL;
  };
  function isScreenGraphics(g) {
    return g.displayId !== -1;
  }
  Native["javax/microedition/lcdui/Graphics.setClip.(IIII)V"] = function(addr, x, y, w, h) {
    var info = NativeMap.get(addr);
    info.setClip(x, y, w, h, 0, 0, info.contextInfo.context.canvas.width, info.contextInfo.context.canvas.height);
  };
  // drawString's own copy of the global emoji regex: withTextAnchor -> calcStringWidth calls str.replace(emoji.regEx),
  // which resets the shared lastIndex to 0, so looping on the shared regex matched the same emoji forever and froze the page.
  var drawStringEmojiRe = null;
  function drawString(info, str, x, y, anchor) {
    var c = info.getGraphicsContext();
    var fontContext = NativeMap.get(info.currentFont);
    var fontSize = fontContext.fontSize;
    var finalText;
    var emojiRe = emoji.loaded ? (drawStringEmojiRe = drawStringEmojiRe || new RegExp(emoji.regEx.source, "g")) : null;
    if (emojiRe) {
      emojiRe.lastIndex = 0;
    }
    if (!emojiRe || !emojiRe.test(str)) {
      finalText = str;
    } else {
      var match;
      var lastIndex = 0;
      emojiRe.lastIndex = 0;
      while (match = emojiRe.exec(str)) {
        var text = str.substring(lastIndex, match.index);
        var match0 = match[0];
        lastIndex = match.index + match0.length;
        var textX = withTextAnchor(c, fontContext, anchor, x, text);
        c.fillText(text, textX, y);
        x += c.measureText(text).width | 0;
        var emojiData = emoji.getData(match0, fontSize);
        c.drawImage(emojiData.img, emojiData.x, 0, emoji.squareSize, emoji.squareSize, x, y, fontSize, fontSize);
        x += fontSize;
      }
      finalText = str.substring(lastIndex);
    }
    if (finalText) {
      var textX = withTextAnchor(c, fontContext, anchor, x, finalText);
      c.fillText(finalText, textX, y);
    }
  }
  Native["javax/microedition/lcdui/Graphics.drawString.(Ljava/lang/String;III)V"] = function(addr, strAddr, x, y, anchor) {
    drawString(NativeMap.get(addr), J2ME.fromStringAddr(strAddr), x, y, anchor);
  };
  Native["javax/microedition/lcdui/Graphics.drawSubstring.(Ljava/lang/String;IIIII)V"] = function(addr, strAddr, offset, len, x, y, anchor) {
    drawString(NativeMap.get(addr), J2ME.fromStringAddr(strAddr).substr(offset, len), x, y, anchor);
  };
  Native["javax/microedition/lcdui/Graphics.drawChars.([CIIIII)V"] = function(addr, dataAddr, offset, len, x, y, anchor) {
    drawString(NativeMap.get(addr), J2ME.fromJavaChars(dataAddr, offset, len), x, y, anchor);
  };
  Native["javax/microedition/lcdui/Graphics.drawChar.(CIII)V"] = function(addr, jChr, x, y, anchor) {
    var chr = String.fromCharCode(jChr);
    var info = NativeMap.get(addr);
    var c = info.getGraphicsContext();
    x = withTextAnchor(c, NativeMap.get(info.currentFont), anchor, x, chr);
    c.fillText(chr, x, y);
  };
  Native["javax/microedition/lcdui/Graphics.fillTriangle.(IIIIII)V"] = function(addr, x1, y1, x2, y2, x3, y3) {
    var c = NativeMap.get(addr).getGraphicsContext();
    c.beginPath();
    fillTrianglePixels(c, x1, y1, x2, y2, x3, y3);
    c.fill();
  };
  Native["javax/microedition/lcdui/Graphics.drawRect.(IIII)V"] = function(addr, x, y, w, h) {
    if (w < 0 || h < 0) {
      return;
    }
    var c = NativeMap.get(addr).getGraphicsContext();
    c.strokeRect(x + .5, y + .5, w, h);
  };
  Native["javax/microedition/lcdui/Graphics.drawRoundRect.(IIIIII)V"] = function(addr, x, y, w, h, arcWidth, arcHeight) {
    if (w < 0 || h < 0) {
      return;
    }
    var c = NativeMap.get(addr).getGraphicsContext();
    c.beginPath();
    roundRectOutline(c, x, y, w, h, arcWidth, arcHeight);
    c.fill();
  };
  Native["javax/microedition/lcdui/Graphics.fillRect.(IIII)V"] = function(addr, x, y, w, h) {
    if (w <= 0 || h <= 0) {
      return;
    }
    var c = NativeMap.get(addr).getGraphicsContext();
    w = w || 1;
    h = h || 1;
    //console.log("fillRect",x, y, w, h);
    c.fillRect(x, y, w, h);
  };
  Native["javax/microedition/lcdui/Graphics.fillRoundRect.(IIIIII)V"] = function(addr, x, y, w, h, arcWidth, arcHeight) {
    if (w <= 0 || h <= 0) {
      return;
    }
    var c = NativeMap.get(addr).getGraphicsContext();
    c.beginPath();
    roundRectFill(c, x, y, w, h, arcWidth, arcHeight);
    c.fill();
  };
  Native["javax/microedition/lcdui/Graphics.drawArc.(IIIIII)V"] = function(addr, x, y, width, height, startAngle, arcAngle) {
    if (width < 0 || height < 0) {
      return;
    }
    var c = NativeMap.get(addr).getGraphicsContext();
    c.beginPath();
    arcOutline(c, x, y, width, height, startAngle, arcAngle);
    c.fill();
  };
  Native["javax/microedition/lcdui/Graphics.fillArc.(IIIIII)V"] = function(addr, x, y, width, height, startAngle, arcAngle) {
    if (width <= 0 || height <= 0) {
      return;
    }
    var c = NativeMap.get(addr).getGraphicsContext();
    c.beginPath();
    fillArcPixels(c, x, y, width, height, startAngle, arcAngle);
    c.fill();
  };
  var TRANS_NONE = 0;
  var TRANS_MIRROR_ROT180 = 1;
  var TRANS_MIRROR = 2;
  var TRANS_ROT180 = 3;
  var TRANS_MIRROR_ROT270 = 4;
  var TRANS_ROT90 = 5;
  var TRANS_ROT270 = 6;
  var TRANS_MIRROR_ROT90 = 7;
  function renderRegion(dstContext, srcCanvas, sx, sy, sw, sh, transform, absX, absY, anchor) {
    var w, h;
    switch(transform) {
      case TRANS_NONE:
      ;
      case TRANS_ROT180:
      ;
      case TRANS_MIRROR:
      ;
      case TRANS_MIRROR_ROT180:
        w = sw;
        h = sh;
        break;
      case TRANS_ROT90:
      ;
      case TRANS_ROT270:
      ;
      case TRANS_MIRROR_ROT90:
      ;
      case TRANS_MIRROR_ROT270:
        w = sh;
        h = sw;
        break;
    }
    if (0 !== (anchor & HCENTER)) {
      absX -= w >>> 1 | 0;
    } else {
      if (0 !== (anchor & RIGHT)) {
        absX -= w;
      }
    }
    if (0 !== (anchor & VCENTER)) {
      absY -= h >>> 1 | 0;
    } else {
      if (0 !== (anchor & BOTTOM)) {
        absY -= h;
      }
    }
    var x, y;
    switch(transform) {
      case TRANS_NONE:
        x = absX;
        y = absY;
        break;
      case TRANS_ROT90:
        dstContext.rotate(Math.PI / 2);
        x = absY;
        y = -absX - w;
        break;
      case TRANS_ROT180:
        dstContext.rotate(Math.PI);
        x = -absX - w;
        y = -absY - h;
        break;
      case TRANS_ROT270:
        dstContext.rotate(Math.PI * 1.5);
        x = -absY - h;
        y = absX;
        break;
      case TRANS_MIRROR:
        dstContext.scale(-1, 1);
        x = -absX - w;
        y = absY;
        break;
      case TRANS_MIRROR_ROT90:
        dstContext.rotate(Math.PI / 2);
        dstContext.scale(-1, 1);
        x = -absY - h;
        y = -absX - w;
        break;
      case TRANS_MIRROR_ROT180:
        dstContext.scale(1, -1);
        x = absX;
        y = -absY - h;
        break;
      case TRANS_MIRROR_ROT270:
        dstContext.rotate(Math.PI * 1.5);
        dstContext.scale(-1, 1);
        x = absY;
        y = absX;
        break;
    }
    dstContext.drawImage(srcCanvas, sx, sy, sw, sh, x, y, sw, sh);
    switch(transform) {
      case TRANS_NONE:
        break;
      case TRANS_ROT90:
        dstContext.rotate(Math.PI * 1.5);
        break;
      case TRANS_ROT180:
        dstContext.rotate(Math.PI);
        break;
      case TRANS_ROT270:
        dstContext.rotate(Math.PI / 2);
        break;
      case TRANS_MIRROR:
        dstContext.scale(-1, 1);
        break;
      case TRANS_MIRROR_ROT90:
        dstContext.scale(-1, 1);
        dstContext.rotate(Math.PI * 1.5);
        break;
      case TRANS_MIRROR_ROT180:
        dstContext.scale(1, -1);
        break;
      case TRANS_MIRROR_ROT270:
        dstContext.scale(-1, 1);
        dstContext.rotate(Math.PI / 2);
        break;
    }
  }
  Native["javax/microedition/lcdui/Graphics.drawLine.(IIII)V"] = function(addr, x1, y1, x2, y2) {
    var c = NativeMap.get(addr).getGraphicsContext();
    // A MIDP line covers both end points. Stroking a path draws nothing when both points are the same (bitmap-font
    // games plot each glyph pixel as drawLine(x, y, x, y)) and leaves out the last pixel of a straight line.
    if (x1 === x2 || y1 === y2) {
      c.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1) + 1, Math.abs(y2 - y1) + 1);
      return;
    }
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.closePath();
  };
  Native["javax/microedition/lcdui/Graphics.drawRGB.([IIIIIIIZ)V"] = function(addr, rgbDataAddr, offset, scanlength, x, y, width, height, processAlpha) {
    if (width <= 0 || height <= 0) return;
    var rgbData = J2ME.getArrayFromAddr(rgbDataAddr);
    tempContext.canvas.height = height;
    tempContext.canvas.width = width;
    var imageData = tempContext.createImageData(width, height);
    var abgrData = new Int32Array(imageData.data.buffer);
    if (1 === processAlpha) {
      ARGBToABGR(rgbData, abgrData, width, height, offset, scanlength);
    } else {
      ARGBTo1BGR(rgbData, abgrData, width, height, offset, scanlength);
    }

    tempContext.putImageData(imageData, 0, 0);
    var c = NativeMap.get(addr).getGraphicsContext();
    c.drawImage(tempContext.canvas, x, y);
    tempContext.canvas.width = 0;
    tempContext.canvas.height = 0;
  };
  var textEditorId = 0, textEditorResolve = null, dirtyEditors = [];
  function wakeTextEditorThread(textEditorAddr) {
    dirtyEditors.push(textEditorAddr);
    if (textEditorResolve) {
      textEditorResolve();
      textEditorResolve = null;
    }
  }
  function getTextEditorCaretPosition(nativeTextEditor, textEditor) {
    if (nativeTextEditor.isAttached()) {
      return nativeTextEditor.getSelectionStart();
    }
    if (textEditor.caretPosition !== null) {
      return textEditor.caretPosition;
    }
    return 0;
  }
  function setTextEditorCaretPosition(nativeTextEditor, textEditor, index) {
    if (nativeTextEditor.isAttached()) {
      nativeTextEditor.setSelectionRange(index, index);
    } else {
      textEditor.caretPosition = index;
    }
  }
  Native["com/nokia/mid/ui/TextEditor.init.(Ljava/lang/String;IIII)V"] = function(addr, textAddr, maxSize, constraints, width, height) {
    var self = getHandle(addr);
    if (constraints !== 0) {
      console.warn("TextEditor.constraints not implemented");
    }
    var textEditor = TextEditorProvider.getEditor(constraints, null, ++textEditorId);
    setNative(addr, textEditor);
    textEditor.setBackgroundColor(4294967295 | 0);
    textEditor.setForegroundColor(4278190080 | 0);
    textEditor.setAttribute("maxlength", maxSize);
    textEditor.setSize(width, height);
    textEditor.setVisible(false);
    textEditor.setFont(self.font);
    textEditor.setContent(J2ME.fromStringAddr(textAddr) || "");
    setTextEditorCaretPosition(textEditor, self, textEditor.getContentSize());
    textEditor.oninput(function(e) {
      wakeTextEditorThread(addr);
    });
  };
  Native["com/nokia/mid/ui/CanvasItem.attachNativeImpl.()V"] = function(addr) {
    var self = getHandle(addr);
    var textEditor = NativeMap.get(addr);
    if (textEditor) {
      textEditor.attach();
      if (self.caretPosition !== 0) {
        textEditor.setSelectionRange(self.caretPosition, self.caretPosition);
        self.caretPosition = null;
      }
    }
  };
  Native["com/nokia/mid/ui/CanvasItem.detachNativeImpl.()V"] = function(addr) {
    var self = getHandle(addr);
    var textEditor = NativeMap.get(addr);
    if (textEditor) {
      self.caretPosition = textEditor.getSelectionStart();
      textEditor.detach();
    }
  };
  Native["com/nokia/mid/ui/CanvasItem.setSize.(II)V"] = function(addr, width, height) {
    NativeMap.get(addr).setSize(width, height);
  };
  Native["com/nokia/mid/ui/CanvasItem.setVisible.(Z)V"] = function(addr, visible) {
    NativeMap.get(addr).setVisible(visible ? true : false);
  };
  Native["com/nokia/mid/ui/CanvasItem.getWidth.()I"] = function(addr) {
    return NativeMap.get(addr).getWidth();
  };
  Native["com/nokia/mid/ui/CanvasItem.getHeight.()I"] = function(addr) {
    return NativeMap.get(addr).getHeight();
  };
  Native["com/nokia/mid/ui/CanvasItem.setPosition0.(II)V"] = function(addr, x, y) {
    NativeMap.get(addr).setPosition(x, y);
  };
  Native["com/nokia/mid/ui/CanvasItem.getPositionX.()I"] = function(addr) {
    return NativeMap.get(addr).getLeft();
  };
  Native["com/nokia/mid/ui/CanvasItem.getPositionY.()I"] = function(addr) {
    return NativeMap.get(addr).getTop();
  };
  Native["com/nokia/mid/ui/CanvasItem.isVisible.()Z"] = function(addr) {
    return NativeMap.get(addr).visible ? 1 : 0;
  };
  Native["com/nokia/mid/ui/TextEditor.setConstraints.(I)V"] = function(addr, constraints) {
    var textEditor = NativeMap.get(addr);
    setNative(addr, TextEditorProvider.getEditor(constraints, textEditor, textEditor.id));
  };
  Native["com/nokia/mid/ui/TextEditor.getConstraints.()I"] = function(addr) {
    return NativeMap.get(addr).constraints;
  };
  Native["com/nokia/mid/ui/TextEditor.setFocus.(Z)V"] = function(addr, shouldFocus) {
    var textEditor = NativeMap.get(addr);
    var promise;
    if (shouldFocus && currentlyFocusedTextEditor !== textEditor) {
      promise = textEditor.focus();
      currentlyFocusedTextEditor = textEditor;
    } else {
      if (!shouldFocus && currentlyFocusedTextEditor === textEditor) {
        promise = textEditor.blur();
        currentlyFocusedTextEditor = null;
      } else {
        return;
      }
    }
    asyncImpl("V", promise);
  };
  Native["com/nokia/mid/ui/TextEditor.hasFocus.()Z"] = function(addr) {
    return NativeMap.get(addr) === currentlyFocusedTextEditor ? 1 : 0;
  };
  Native["com/nokia/mid/ui/TextEditor.setCaret.(I)V"] = function(addr, index) {
    var self = getHandle(addr);
    var textEditor = NativeMap.get(addr);
    if (index < 0 || index > textEditor.getContentSize()) {
      throw $.newStringIndexOutOfBoundsException();
    }
    setTextEditorCaretPosition(textEditor, self, index);
  };
  Native["com/nokia/mid/ui/TextEditor.getCaretPosition.()I"] = function(addr) {
    var self = getHandle(addr);
    var nativeTextEditor = NativeMap.get(addr);
    return getTextEditorCaretPosition(nativeTextEditor, self);
  };
  Native["com/nokia/mid/ui/TextEditor.getBackgroundColor.()I"] = function(addr) {
    return NativeMap.get(addr).getBackgroundColor();
  };
  Native["com/nokia/mid/ui/TextEditor.getForegroundColor.()I"] = function(addr) {
    return NativeMap.get(addr).getForegroundColor();
  };
  Native["com/nokia/mid/ui/TextEditor.setBackgroundColor.(I)V"] = function(addr, backgroundColor) {
    NativeMap.get(addr).setBackgroundColor(backgroundColor);
  };
  Native["com/nokia/mid/ui/TextEditor.setForegroundColor.(I)V"] = function(addr, foregroundColor) {
    NativeMap.get(addr).setForegroundColor(foregroundColor);
  };
  Native["com/nokia/mid/ui/TextEditor.getContent.()Ljava/lang/String;"] = function(addr) {
    return J2ME.newString(NativeMap.get(addr).getContent());
  };
  Native["com/nokia/mid/ui/TextEditor.setContent.(Ljava/lang/String;)V"] = function(addr, contentAddr) {
    var self = getHandle(addr);
    var nativeTextEditor = NativeMap.get(addr);
    var content = J2ME.fromStringAddr(contentAddr);
    nativeTextEditor.setContent(content);
    setTextEditorCaretPosition(nativeTextEditor, self, nativeTextEditor.getContentSize());
  };
  addUnimplementedNative("com/nokia/mid/ui/TextEditor.getLineMarginHeight.()I", 0);
  addUnimplementedNative("com/nokia/mid/ui/TextEditor.getVisibleContentPosition.()I", 0);
  Native["com/nokia/mid/ui/TextEditor.getContentHeight.()I"] = function(addr) {
    return NativeMap.get(addr).getContentHeight();
  };
  Native["com/nokia/mid/ui/TextEditor.insert.(Ljava/lang/String;I)V"] = function(addr, textAddr, pos) {
    var self = getHandle(addr);
    var nativeTextEditor = NativeMap.get(addr);
    var text = J2ME.fromStringAddr(textAddr);
    var len = util.toCodePointArray(text).length;
    if (nativeTextEditor.getContentSize() + len > nativeTextEditor.getAttribute("maxlength")) {
      throw $.newIllegalArgumentException();
    }
    nativeTextEditor.setContent(nativeTextEditor.getSlice(0, pos) + text + nativeTextEditor.getSlice(pos));
    setTextEditorCaretPosition(nativeTextEditor, self, pos + len);
  };
  Native["com/nokia/mid/ui/TextEditor.delete.(II)V"] = function(addr, offset, length) {
    var self = getHandle(addr);
    var nativeTextEditor = NativeMap.get(addr);
    var old = nativeTextEditor.getContent();
    var size = nativeTextEditor.getContentSize();
    if (offset < 0 || offset > size || length < 0 || offset + length > size) {
      throw $.newStringIndexOutOfBoundsException("offset/length invalid");
    }
    nativeTextEditor.setContent(nativeTextEditor.getSlice(0, offset) + nativeTextEditor.getSlice(offset + length));
    setTextEditorCaretPosition(nativeTextEditor, self, offset);
  };
  Native["com/nokia/mid/ui/TextEditor.getMaxSize.()I"] = function(addr) {
    return parseInt(NativeMap.get(addr).getAttribute("maxlength"));
  };
  Native["com/nokia/mid/ui/TextEditor.setMaxSize.(I)I"] = function(addr, maxSize) {
    var nativeTextEditor = NativeMap.get(addr);
    if (nativeTextEditor.getContentSize() > maxSize) {
      var self = getHandle(addr);
      var nativeTextEditor = NativeMap.get(addr);
      var oldCaretPosition = getTextEditorCaretPosition(nativeTextEditor, self);
      nativeTextEditor.setContent(nativeTextEditor.getSlice(0, maxSize));
      if (oldCaretPosition > maxSize) {
        setTextEditorCaretPosition(nativeTextEditor, self, maxSize);
      }
    }
    nativeTextEditor.setAttribute("maxlength", maxSize);
    return maxSize;
  };
  Native["com/nokia/mid/ui/TextEditor.size.()I"] = function(addr) {
    return NativeMap.get(addr).getContentSize();
  };
  Native["com/nokia/mid/ui/TextEditor.setFont.(Ljavax/microedition/lcdui/Font;)V"] = function(addr, fontAddr) {
    var self = getHandle(addr);
    self.font = fontAddr;
    var nativeTextEditor = NativeMap.get(addr);
    nativeTextEditor.setFont(fontAddr);
  };
  Native["com/nokia/mid/ui/TextEditorThread.getNextDirtyEditor.()Lcom/nokia/mid/ui/TextEditor;"] = function(addr) {
    if (dirtyEditors.length) {
      return dirtyEditors.shift();
    }
    asyncImpl("Lcom/nokia/mid/ui/TextEditor;", new Promise(function(resolve, reject) {
      textEditorResolve = function() {
        resolve(dirtyEditors.shift());
      };
    }));
  };
})(Native);
