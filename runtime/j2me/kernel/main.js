var release = 1;
var profile = 0;
var jvm = new JVM;

var jars = config.jars ? [config.jars] : [];
var runtimeLoadFailed = false;
// JIT output saved by earlier launches: the database opens while the jars download, and the methods saved for
// [java/classes.jar, game jar] are restored before the VM starts (libs/compiled-method-cache.js).
var compiledMethodCacheDatabase = CompiledMethodCache.open();
var compiledMethodCacheScope = [];

// bld/long.wasm (kernel/wasm/long.wat) takes over long multiply, divide and remainder once it is instantiated; until
// then, or if it fails, the asm.js versions keep working. It is requested with this script's ?v= so it is cached the
// same way.
if (typeof WebAssembly === "object") {
  (function() {
    var script = document.currentScript && document.currentScript.src ? new URL(document.currentScript.src) : null;
    var url = script ? new URL("long.wasm", script) : new URL("bld/long.wasm", location.href);
    if (script) url.search = script.search;
    fetch(url.href).then(function(response) {
      if (!response.ok) throw new Error(url.href + ": HTTP " + response.status);
      return response.arrayBuffer();
    }).then(function(bytes) {
      return WebAssembly.instantiate(bytes);
    }).then(function(result) {
      J2ME.useWasmLong(result.instance.exports);
    }).catch(function(e) {
      console.warn("long.wasm unavailable, using asm.js: " + e);
    });
  })();
}


var mobileInfo = {icc:{}, network:{}};

{
  showDownloadScreen();
  var loadingMIDletPromises = [];
  var loadingPromises = [initFS];
  loadingPromises.push(load("java/classes.jar", "arraybuffer").then(function(data) {
    JARStore.addBuiltIn("java/classes.jar", data);
    compiledMethodCacheScope[0] = CompiledMethodCache.jarIdentity(data);
    CLASSES.initializeBuiltinClasses();
  }));
}
jars.forEach(function(jar) {
  loadingMIDletPromises.push((LocalJars.isLocal(jar) ? LocalJars.load(jar) : load(encodeURI(jar).replace(/[#?]/g, encodeURIComponent), "arraybuffer")).then(function(data) {
    JARStore.addBuiltIn(jar, data, false);
    compiledMethodCacheScope[1] = CompiledMethodCache.jarIdentity(data);
    ScreenSetup.jarLoaded(jar, data);
    // After a failed load the download screen carries the error; leave it there.
    if (!runtimeLoadFailed) {
      hideDownloadScreen();
      // The JVM still has to boot before the MIDlet paints; keep "启动中" over the black canvas until
      // DisplayDevice.gainedForeground0 hides it.
      showSplashScreen();
    }
    isLoadJarFinished = true;
  }));
});

function processJAD(data) {
  data.replace(/\r\n|\r/g, "\n").replace(/\n /g, "").split("\n").forEach(function(entry) {
    if (entry) {
      var keyEnd = entry.indexOf(":");
      var key = entry.substring(0, keyEnd);
      var val = entry.substring(keyEnd + 1).trim();
      MIDP.manifest[key] = val;
    }
  });
}

function performDownload(url, callback) {
  showDownloadScreen();
  var progressBar = downloadDialog.querySelector("progress.pack-activity");
  var sender = DumbPipe.open("JARDownloader", url, function(message) {
    switch(message.type) {
      case "done":
        DumbPipe.close(sender);
        hideDownloadScreen();
        progressBar.value = 0;
        callback(message.data);
        break;
      case "progress":
        progressBar.value = message.progress;
        break;
      case "fail":
        DumbPipe.close(sender);
        hideDownloadScreen();
        progressBar.value = 0;
        // var failureDialog = document.getElementById("download-failure-dialog");
        // failureDialog.style.display = "";
        // var btnRetry = failureDialog.querySelector("button.recommend");
        // btnRetry.addEventListener("click", function onclick(e) {
        //   e.preventDefault();
        //   btnRetry.removeEventListener("click", onclick);
        //   failureDialog.style.display = "none";
        //   performDownload(url, callback);
        // });
        break;
    }
  });
}
if (config.downloadJAD) {
  loadingMIDletPromises.push(new Promise(function(resolve, reject) {
    JARStore.loadJAR("midlet.jar").then(function(loaded) {
      if (loaded) {
        showSplashScreen();
        processJAD(JARStore.getJAD());
        resolve();
        return;
      }
      performDownload(config.downloadJAD, function(data) {
        showSplashScreen();
        JARStore.installJAR("midlet.jar", data.jarData, data.jadData).then(function() {
          processJAD(JARStore.getJAD());
          resolve();
        });
      });
    });
  }));
} else {
  if (config.jad) {
    //loadingMIDletPromises.push(load(config.jad, "text").then(processJAD));
  }
}
if (config.jad || config.downloadJAD) {
  //Promise.all(loadingMIDletPromises).then(backgroundCheck);
}
if (jars.indexOf("tests/tests.jar") !== -1) {
  loadingPromises.push(loadScript("tests/native.js"), loadScript("tests/mozactivitymock.unprivileged.js"), loadScript("tests/config.js"));
}
function getIsOff(button) {
  return button.textContent.contains("OFF");
}
function toggle(button) {
  var isOff = getIsOff(button);
  button.textContent = button.textContent.replace(isOff ? "OFF" : "ON", isOff ? "ON" : "OFF");
}
var bigBang = 0;
var profiling = false;
function startTimeline() {
  jsGlobal.START_TIME = performance.now();
  jsGlobal.profiling = true;
  requestTimelineBuffers(function(buffers) {
    for (var i = 0;i < buffers.length;i++) {
      buffers[i].reset(jsGlobal.START_TIME);
    }

     var datas = J2ME.RuntimeTemplate.all;
for (var i = 0; i < datas.length; i++) {
  var runtime=datas[i];

  var ctxs = runtime.allCtxs;
  for (var i = 0; i < ctxs.length; i++) {
    var ctx=ctxs[i];
        ctx.restartMethodTimeline();
      }
    }
  });
}
function stopTimeline(cb) {
  jsGlobal.profiling = false;
  requestTimelineBuffers(function(buffers) {
    for (var i = 0;i < buffers.length;i++) {
      while (buffers[i].depth > 0) {
        buffers[i].leave();
      }
    }
    cb(buffers);
  });
}

// ---- MIDlet chooser: suites with several MIDlet-N entries ask which one to start ----
function parseMIDletEntries(manifest) {
  var entries = [];
  Object.keys(manifest).forEach(function(key) {
    var m = /^MIDlet-(\d+)$/.exec(key);
    if (!m) {
      return;
    }
    var parts = String(manifest[key]).split(",");
    var cls = parts[parts.length - 1].trim();
    if (!cls) {
      return;
    }
    entries.push({ n: +m[1], name: parts[0].trim() || cls, cls: cls });
  });
  entries.sort(function(a, b) { return a.n - b.n; });
  return entries;
}
function chooseMIDlet(done) {
  var entries = parseMIDletEntries(MIDP.manifest);
  if (entries.length < 2) {
    done();
    return;
  }
  // ?midlet=<number or class name> skips the dialog
  var wanted = null;
  try {
    wanted = new URLSearchParams(location.search).get("midlet");
  } catch (e) {}
  if (wanted) {
    var hit = entries.filter(function(e) { return String(e.n) === wanted || e.cls === wanted; })[0];
    if (hit) {
      config.midletClassName = hit.cls;
      done();
      return;
    }
  }
  var style = document.createElement("style");
  style.textContent =
    "#midlet-chooser{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(10,12,16,.92);font-family:system-ui,sans-serif;color:#e8eaf0}" +
    "#midlet-chooser .mc-box{width:min(420px,92vw);max-height:90vh;display:flex;flex-direction:column;background:#1b2029;border:1px solid #2c3442;border-radius:12px;overflow:hidden}" +
    "#midlet-chooser h1{margin:0;padding:14px 16px;font-size:17px;font-weight:600;border-bottom:1px solid #2c3442}" +
    "#midlet-chooser .mc-sub{padding:0 16px;margin:10px 0 4px;font-size:12px;color:#8a93a5}" +
    "#midlet-chooser .mc-list{overflow:auto;padding:8px}" +
    "#midlet-chooser button{display:block;width:100%;text-align:left;margin:0 0 6px;padding:11px 12px;font:inherit;font-size:15px;color:inherit;background:#232a36;border:1px solid transparent;border-radius:8px;cursor:pointer}" +
    "#midlet-chooser button:hover,#midlet-chooser button:focus{outline:none;background:#2c3646;border-color:#4a8cff}";
  var overlay = document.createElement("div");
  overlay.id = "midlet-chooser";
  var box = document.createElement("div");
  box.className = "mc-box";
  var title = document.createElement("h1");
  title.textContent = tr("Выберите программу", "Choose a program", "选择要运行的程序");
  var sub = document.createElement("div");
  sub.className = "mc-sub";
  sub.textContent = (MIDP.manifest["MIDlet-Name"] || "") + " — " + entries.length;
  var list = document.createElement("div");
  list.className = "mc-list";
  var buttons = entries.map(function(entry) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = entry.name;
    b.title = entry.cls;
    b.addEventListener("click", function() {
      document.head.removeChild(style);
      overlay.remove();
      config.midletClassName = entry.cls;
      done();
    });
    list.appendChild(b);
    return b;
  });
  overlay.addEventListener("keydown", function(e) {
    e.stopPropagation();
    var i = buttons.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      i = (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[i].focus();
      e.preventDefault();
    }
  });
  overlay.addEventListener("keyup", function(e) { e.stopPropagation(); });
  box.appendChild(title);
  box.appendChild(sub);
  box.appendChild(list);
  overlay.appendChild(box);
  document.head.appendChild(style);
  (window.__XIAOCHAO_RUNTIME_MOUNT_OVERLAY__ || function(node) { (document.querySelector('.runtime-overlay-root') || document.body).appendChild(node); })(overlay);
  buttons[0].focus();
}
// ---- end MIDlet chooser ----

// The player calls startRuntime explicitly and the browser's own load event calls it too. Only the
// first call may start the VM: a second one would run a second MIDlet manager, and the game would
// alternate between its title and menu screens.
var started = false;
function start() {
  if (started) {
    return;
  }
  started = true;
  var interval = setInterval(function() {
    if (!isLoadJarFinished) {
      return;
    }
    clearInterval(interval);
    CompiledMethodCache.restore(compiledMethodCacheDatabase, compiledMethodCacheScope).then(function(cache) {
      J2ME.compiledMethodCache = cache;
      chooseMIDlet(function() {
        J2ME.Context.setWriters(new J2ME.IndentingWriter);
        bigBang = performance.now();
        ScreenSetup.started();
        jvm.startIsolate0(config.main, config.args);
      });
    });
  }, 0);
}
if (!config.midletClassName) {
  loadingPromises = loadingPromises.concat(loadingMIDletPromises);
}
document.body.classList.toggle("fixed-screen", !!config.screen);
MIDP.updatePhysicalScreenSize();
MIDP.updateCanvas();

// One explicit entry point for booting the game: the player calls it when the runtime scripts are
// ready, and the browser's own load event calls it too. start() is idempotent, so whichever arrives
// first starts exactly one VM.
function startRuntime() {
  Promise.all(loadingPromises).then(start, function(reason) {
    console.error(reason);
    runtimeLoadFailed = true;
    // The game jar may already have swapped the download screen for the splash; the error goes on the former.
    hideSplashScreen();
    showDownloadScreen();
    var title = document.querySelector("#download-screen .title");
    if (title) title.textContent = tr("Не удалось загрузить игру", "Could not load the game", "游戏加载失败");
    var detail = document.querySelector("#download-screen .download-error-detail");
    if (!detail && title) {
      detail = document.createElement("div");
      detail.className = "download-error-detail";
      detail.style.cssText = "max-width:min(88vw,420px);padding:0 12px;color:#aeb8c7;font-size:12px;text-align:center;overflow-wrap:anywhere";
      title.parentNode.appendChild(detail);
    }
    if (detail) detail.textContent = tr("Проверьте сеть и попробуйте ещё раз.", "Check the network and try again.", "请检查网络后重试；本机游戏可能已被卸载。");
    // Reported by the page, not shown: it names files and parts of the emulator.
    Promise.reject(reason);
    document.getElementById("download-bar").style.display = "none";
  });
}
window.__XIAOCHAO_START_RUNTIME__ = startRuntime;
window.onload = startRuntime;
var profiler =undefined;
