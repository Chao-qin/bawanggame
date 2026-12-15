/* =====================================================================
 * React 冒泡播放器 —— 冒泡(MRP)运行时的手机壳
 * 复用 小潮霸王 的手机外观(style/main.css+feedback.css)，内核换 vmrp wasm。
 * 键码桥：小潮霸王 按键 DOM -> Module._c_event(type, code, 0)
 *   type: 0=按下 1=松开；code 按 MR 平台枚举(mrporting.h)：
 *   0-9 数字, 10=*, 11=#, 12-15=方向, 16=挂机, 17/18=软键, 20=确认, 23=清除
 * ===================================================================== */
(function () {
  var BASE = '/maopao';  // 本页由 小潮霸王 服务，vmrp 资源挂在 /maopao/ 下

  function qs(name) {
    var m = location.search.substr(1).match(new RegExp('(^|&)' + name + '=([^&]*)(&|$)'));
    return m ? decodeURIComponent(m[2]) : null;
  }

  // 游戏文件：?mrp=<文件名>（推荐）或 ?f=<完整路径>
  var mrpFile = window.__XIAOCHAO_RUNTIME_MRP || qs('mrp');
  var f = window.__XIAOCHAO_RUNTIME_MRP_URL || qs('f') || (mrpFile ? BASE + '/public/mrps/' + mrpFile : null);
  if (qs('title')) document.title = qs('title');

  /* ---------- 键码桥 ---------- */
  var KEYCODES = {
    up: 12, down: 13, left: 14, right: 15, ok: 20,
    choice: 17, back: 18, ret: 16, clear: 23,
    star: 10, pound: 11,
    num0: 0, num1: 1, num2: 2, num3: 3, num4: 4,
    num5: 5, num6: 6, num7: 7, num8: 8, num9: 9
  };
  var layoutId = "mrp:" + (mrpFile || f || "default");
  var touchLayout = TouchLayout.forGame(layoutId);
  var keypadLayout = touchLayout.get();
  window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__ = touchLayout;

  function cEvent(type, code) {
    if (window.Module && Module._c_event) Module._c_event(type, code, 0);
  }
  var ACTION_CODES = {};
  Object.keys(KEYCODES).forEach(function (action) { ACTION_CODES[KEYCODES[action]] = action; });
  var inputController = window.InputMapping && window.InputMapping.create({
    gameId: "mrp:" + (mrpFile || f || "default"),
    keyboard: true,
    gamepad: true,
    repeat: true,
    sink: {
      press: function (action) {
        if (KEYCODES[action] == null) return;
        cEvent(0, KEYCODES[action]);
        tapFx(document.getElementById(action));
      },
      release: function (action) { if (KEYCODES[action] != null) cEvent(1, KEYCODES[action]); },
      repeat: function (action) { if (KEYCODES[action] != null) cEvent(0, KEYCODES[action]); }
    }
  });
  window.__XIAOCHAO_INPUT_CONTROLLER__ = inputController;
  window.__XIAOCHAO_INPUT_RESET__ = function () {
    if (inputController) inputController.destroy();
    inputController = null;
    if (window.__XIAOCHAO_INPUT_CONTROLLER__) delete window.__XIAOCHAO_INPUT_CONTROLLER__;
    delete window.__XIAOCHAO_INPUT_RESET__;
  };
  function tapFx(node) {
    // The classic keypad's buttons; absent or hidden while the T9 keypad is in use.
    if (!node) return;
    node.classList.add('tap');
    setTimeout(function () { node.classList.remove('tap'); }, 160);
  }

  // 虚拟按键：与 j2me 共用 Touchpad 手势内核（touchpad.js，SSOT）——
  // 滑动切向、滞回防抖、斜向双键、中心确认、.down 按住高亮、震动、连发、防卡键。
  // 本页只提供 MR 平台交付层：键码(12-15/20/17/18/16/23/10/11/0-9) -> c_event。
  // 连发参数与 j2me 默认一致（450ms 延迟 / 100ms 间隔），?repeat=0 关闭。
  var REPEAT_DELAY = 450, REPEAT_INTERVAL = 100;
  if (new URLSearchParams(location.search).get('repeat') === '0') { REPEAT_DELAY = 0; }
  var phone = window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 800;
  var keypadTouchpad = null;
  function bindTouchpad() {
    keypadTouchpad = Touchpad.bind({
      buttons: TouchLayout.mapButtons(KEYCODES, keypadLayout),
      dpadVisual: function (direction) { return TouchLayout.visualDpad(direction, keypadLayout); },
      sink: {
        press: function (code, meta) {
          var action = ACTION_CODES[code];
          if (inputController && action) inputController.press("touch:" + action, action, meta);
        },
        release: function (code, meta) {
          var action = ACTION_CODES[code];
          if (inputController && action) inputController.release("touch:" + action, action, meta);
        },
        repeat: function (code) {
          var action = ACTION_CODES[code];
          if (inputController && action) inputController.repeat("touch:" + action, action);
        }
      },
      feedback: {
        vibrate: phone ? 24 : 0,
        keyRepeat: REPEAT_DELAY !== 0,
        repeatDelay: REPEAT_DELAY || 450,
        repeatInterval: REPEAT_INTERVAL,
        dpadOk: 'press',
        okHold: 200,
        tapMs: 240
      },
      exclude: '#mrp-dialog',
      onActivate: function () { try { canvas.focus(); } catch (_) {} }
    });
  }

  function rebindTouchpad() {
    keypadLayout = touchLayout.get();
    if (keypadTouchpad) keypadTouchpad.destroy();
    bindTouchpad();
  }

  window.__XIAOCHAO_KEYMAP_REBIND__ = rebindTouchpad;
  window.__XIAOCHAO_TOUCH_LAYOUT_RESET__ = function () {
    if (keypadTouchpad) keypadTouchpad.destroy();
    keypadTouchpad = null;
    delete window.__XIAOCHAO_KEYMAP_REBIND__;
    delete window.__XIAOCHAO_TOUCH_LAYOUT_RESET__;
    if (window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__ === touchLayout) delete window.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__;
  };
  bindTouchpad();

  // Keyboard events are captured before SDL so each physical control is mapped once.

  /* ---------- 画布等比缩放 ---------- */
  var canvas = document.getElementById('canvas');
  // Create the opaque context before Emscripten starts, so WebView does not negotiate a default one on
  // the first frame.
  try {
    // `desynchronized` lets some Android WebViews hand us a buffer the compositor never presents,
    // leaving the game black after it loads. The low-latency hint is not worth that.
    var canvasContext = canvas && canvas.getContext('2d', {
      alpha: false
    });
    if (canvasContext && 'imageSmoothingEnabled' in canvasContext) {
      canvasContext.imageSmoothingEnabled = false;
    }
  } catch (_) {}
  function fit() {
    var box = document.getElementById('display-container');
    var display = document.getElementById('display');
    if (!box) return;
    // 「画面缩放」 (the app's body[data-screen-fit]): the whole picture, or fill the width / the height of the box; the
    // stylesheet crops the other axis around the centre.
    var screenFit = document.body.dataset.screenFit;
    var s = screenFit === 'width' ? box.clientWidth / 240 : screenFit === 'height' ? box.clientHeight / 320 : Math.min(box.clientWidth / 240, box.clientHeight / 320);
    // 「画面方案」 (body[data-screen-zoom]): the player's own size on top of the fit.
    s *= Number(document.body.dataset.screenZoom) || 1;
    if (!isFinite(s) || s <= 0) s = 1;
    var width = Math.floor(240 * s);
    var height = Math.floor(320 * s);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    // Keep the overlay host the same size as the 240x320 game surface.
    // A full-size flex host lets hidden loading/dialog layers paint outside
    // the canvas and produces a white block above the game screen.
    if (display) {
      display.style.width = width + 'px';
      display.style.height = height + 'px';
    }
  }
  window.addEventListener('xiaochao:viewportchange', fit);
  // The box also changes after the viewport event: the toolbar row and the keypad settle in React and a
  // ResizeObserver a frame later, and a fit taken before that leaves the screen sized for the old layout
  // (clipped under the keypad, or shrunk). Refit whenever the box itself changes size.
  var displayBox = document.getElementById('display-container');
  if (displayBox && window.ResizeObserver) new ResizeObserver(function () { fit(); }).observe(displayBox);
  fit();

  /* ---------- 对话框 / 文本（vmrp js_* 回调所需） ---------- */
  var MR_DIALOG_EVENT = 6, MR_DIALOG_KEY_OK = 0, MR_DIALOG_KEY_CANCEL = 1;
  var MR_DIALOG_OK = 0, MR_DIALOG_OK_CANCEL = 1, MR_DIALOG_CANCEL = 2;
  var MR_EDIT_NUMERIC = 1, MR_EDIT_PASSWORD = 2;
  var dialog = document.getElementById('mrp-dialog');
  var dlgTitle = document.getElementById('mrp-dialog-title');
  var dlgText = document.getElementById('mrp-dialog-text');
  var dlgOk = document.getElementById('mrp-dialog-ok');
  var dlgCancel = document.getElementById('mrp-dialog-cancel');
  var dlgInfo = document.getElementById('mrp-dialog-info');
  var dlgEditAble = false, dlgMax = 0;

  function getUnicodeStr(p) {
    var i = p / 2, arr = [];
    if (!window.Module || !Module.HEAPU16) return '';
    while (Module.HEAPU16[i]) {
      var v = Module.HEAPU16[i];
      arr.push(String.fromCharCode((v >> 8 | v << 8) & 0xffff));
      i++;
    }
    return arr.join('');
  }
  function getDialogText() {
    var s = dlgText.value.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
    return s;
  }
  function updateDialogInfo() {
    var len = getDialogText().length;
    dlgInfo.textContent = len + '/' + dlgMax;
    dlgInfo.style.color = len > dlgMax ? 'red' : '#888';
  }
  function dialogOpen(title, text, keyType, editAble, editType, maxSize) {
    if (!window.Module) return 0;
    Module._setEventEnable(false);
    dlgEditAble = !!editAble; dlgMax = maxSize || 0;
    dlgTitle.textContent = getUnicodeStr(title);
    dlgText.value = getUnicodeStr(text);
    dlgText.readOnly = !editAble;
    dlgText.type = (editType == MR_EDIT_PASSWORD) ? 'password'
      : (editType == MR_EDIT_NUMERIC) ? 'number' : 'text';
    dlgOk.style.visibility = (keyType == MR_DIALOG_CANCEL) ? 'hidden' : 'visible';
    dlgCancel.style.visibility = (keyType == MR_DIALOG_OK) ? 'hidden' : 'visible';
    dlgOk.onclick = dlgCancel.onclick = null;
    if (keyType == MR_DIALOG_OK_CANCEL || keyType == MR_DIALOG_OK) {
      dlgOk.onclick = function () {
        if (editAble && getDialogText().length > dlgMax) return;
        dlgText.readOnly = true;
        Module._c_event(MR_DIALOG_EVENT, MR_DIALOG_KEY_OK, 0);
      };
    }
    if (keyType == MR_DIALOG_OK_CANCEL || keyType == MR_DIALOG_CANCEL) {
      dlgCancel.onclick = function () {
        Module._c_event(MR_DIALOG_EVENT, MR_DIALOG_KEY_CANCEL, 0);
      };
    }
    if (editAble) dlgText.oninput = updateDialogInfo;
    else dlgText.oninput = null;
    updateDialogInfo();
    dialog.classList.add('show');
    return 1234;
  }
  function dialogClose() {
    dialog.classList.remove('show');
    dlgOk.onclick = dlgCancel.onclick = null;
    if (window.Module) Module._setEventEnable(true);
  }
  window.js_dialogCreate = function (title, text, type) {
    return dialogOpen(title, text, type, false, 0, 0);
  };
  window.js_dialogRelease = function () { dialogClose(); return 0; };
  window.js_dialogRefresh = function (handle, title, text, keyType) {
    dlgTitle.textContent = getUnicodeStr(title);
    dlgText.value = getUnicodeStr(text);
    if (keyType == -1) return 0;
    dlgOk.style.visibility = 'hidden';
    dlgCancel.style.visibility = 'hidden';
    dlgOk.onclick = dlgCancel.onclick = null;
    if (keyType == MR_DIALOG_OK_CANCEL || keyType == MR_DIALOG_OK) {
      dlgOk.style.visibility = 'visible';
      dlgOk.onclick = function () { Module._c_event(MR_DIALOG_EVENT, MR_DIALOG_KEY_OK, 0); };
    }
    if (keyType == MR_DIALOG_OK_CANCEL || keyType == MR_DIALOG_CANCEL) {
      dlgCancel.style.visibility = 'visible';
      dlgCancel.onclick = function () { Module._c_event(MR_DIALOG_EVENT, MR_DIALOG_KEY_CANCEL, 0); };
    }
    return 0;
  };
  window.js_textCreate = function (title, text, type) {
    return dialogOpen(title, text, type, false, 0, 0);
  };
  window.js_textRelease = function () { dialogClose(); return 0; };
  window.js_textRefresh = function (handle, title, text) {
    dlgTitle.textContent = getUnicodeStr(title);
    dlgText.value = getUnicodeStr(text);
    return 0;
  };
  window.js_editCreate = function (title, text, type, maxSize) {
    return dialogOpen(title, text, MR_DIALOG_OK_CANCEL, true, type, maxSize);
  };
  window.js_editRelease = function () { dialogClose(); return 0; };
  var holdTextMem = 0;
  window.js_editGetText = function () {
    var str = getDialogText();
    var len = str.length + 1;
    if (holdTextMem != 0 && Module._my_freeExt) Module._my_freeExt(holdTextMem);
    holdTextMem = 0;
    if (Module._my_mallocExt) {
      holdTextMem = Module._my_mallocExt(len * 2);
      if (holdTextMem != 0) {
        var ptr = holdTextMem;
        for (var a = 0; a < str.length; a++) {
          var v = str.charCodeAt(a);
          Module.HEAPU8[ptr++] = (v >> 8) & 0xff;
          Module.HEAPU8[ptr++] = v & 0xff;
        }
        Module.HEAPU8[ptr++] = 0;
        Module.HEAPU8[ptr] = 0;
      }
    }
    return holdTextMem;
  };

  /* ---------- 音频 / 振动 ---------- */
  var midi = null;
  try { midi = MidiPlayer(); } catch (e) { midi = null; }
  window.js_playSound = function (type, data, dataLen, loop) {
    if (type == 0 && midi) {           // MR_SOUND_MIDI
      try { midi.play(Module.HEAPU8.slice(data, data + dataLen).buffer, loop); } catch (e) {}
    }
    // WAV/MP3：上游网页版也未实现，仅记日志
    return 0;
  };
  window.js_stopSound = function () {
    if (midi) { try { midi.stop(); } catch (e) {} }
    return 0;
  };
  var shakeTimer = 0;
  // The page's channel (gamepad or phone, the player's settings), else the Vibration API.
  function vibrate(ms) {
    var rumble = window.__XIAOCHAO_RUMBLE__;
    if (rumble) { if (ms > 0) rumble.start(ms, 1); else rumble.stop(); }
    else if (navigator.vibrate) navigator.vibrate(Math.max(0, ms));
  }
  window.js_startShake = function (ms) {
    vibrate(ms);
    clearInterval(shakeTimer);
    var start = Date.now();
    shakeTimer = setInterval(function () {
      if (Date.now() - start >= ms) {
        clearInterval(shakeTimer); shakeTimer = 0;
        canvas.style.marginLeft = '';
        return;
      }
      canvas.style.marginLeft = canvas.style.marginLeft === '-2px' ? '2px' : '-2px';
    }, 40);
    return 0;
  };
  window.js_stopShake = function () {
    vibrate(0);
    if (shakeTimer) { clearInterval(shakeTimer); shakeTimer = 0; }
    canvas.style.marginLeft = '';
    return 0;
  };

  /* ---------- 加载态 ---------- */
  var loading = document.getElementById('mrp-loading');
  // Once the game file failed to load, its message stays (later progress updates must not replace it).
  var gameFileFailed = false;
  var loadingText = document.getElementById('mrp-loading-text');
  var progress = document.getElementById('mrp-progress');

  /* ---------- Module 配置 + FS 预载 ---------- */
  var mrpDebug = new URLSearchParams(window.location.search).get('mrpDebug') === '1';
  window.Module = {
    preRun: [],
    // The game's exitApp reaches Emscripten's exit() -> quit. The default quit throws ExitStatus through
    // whatever frame/event callback was running: the main loop dies, window.onerror paints 「启动失败」
    // over a frozen canvas, and the player is stuck in the game screen. Hand the exit to the React shell
    // instead (same channel as the j2me runtime's showExitScreen) and stop the loop quietly.
    quit: function (status) {
      try { Module.pauseMainLoop && Module.pauseMainLoop(); } catch (_) {}
      var requestExit = window.__XIAOCHAO_REQUEST_EXIT;
      if (requestExit) requestExit();
    },
    postRun: [
      function () {
        loading.classList.add('hide');
        try { canvas.focus(); } catch (_) {}
        fit();
      }
    ],
    print: mrpDebug ? function (t) { console.log(t); } : function () {},
    printErr: mrpDebug ? function (t) { console.error(t); } : function () {},
    canvas: canvas,
    setStatus: function (text) {
      if (!text || gameFileFailed) return;
      var m = text.match(/([^(]+)\((\d+(\.\d+)?)\/(\d+)\)/);
      if (m) {
        progress.value = parseFloat(m[2]) * 100;
        progress.max = parseFloat(m[4]) * 100;
        loadingText.textContent = '下载内核中…';
      } else {
        loadingText.textContent = text;
      }
    },
    totalDependencies: 0,
    monitorRunDependencies: function (left) {
      this.totalDependencies = Math.max(this.totalDependencies, left);
      if (gameFileFailed) return;
      loadingText.textContent = left ? '准备文件…(' + (this.totalDependencies - left) + '/' + this.totalDependencies + ')' : '下载完成';
    }
  };
  window.onerror = function () {
    loading.classList.remove('hide');
    loadingText.textContent = '启动失败，请重新加载';
    if (window.toast) toast('游戏启动失败', false);
  };

  /* ---------- 模拟器存档：文件系统快照（MrpSaves） ----------
   * 冒泡游戏把进度写在 vmrp 的虚拟文件系统里，页面一关就没了。一个存档槽是这套文件系统的一份快照（不含预载的
   * 游戏本体、平台库和字库），保存在独立的 IndexedDB 中；读档在下一次启动、游戏开始运行之前写回。除此之外，
   * 游戏写文件后会自动保存到「自动备份」槽，下次打开同一游戏先恢复它，所以不建槽也不会丢进度。 */
  var SAVE_DB = 'xiaochao.mrp-saves';
  var SAVE_KEEP = 3;
  var SAVE_MAX_BYTES = 32 * 1024 * 1024;
  var saveGame = 'mrp:' + (mrpFile || f || 'default');
  var pendingKey = 'mrp.saves.pending.' + saveGame;
  var autoName = '自动备份';
  var preloaded = {};
  var saveDb = null, savingAuto = false, dirty = false, autoTimer = 0, hooks = false, autoRun = Promise.resolve();
  ['/mythroad/dsm_gm.mrp', '/mythroad/mpc.mrp', '/mythroad/ydqtwo.mrp', '/mythroad/plugins/netpay.mrp',
    '/mythroad/plugins/flaengine.mrp', '/mythroad/plugins/ose/brwcore.mrp', '/mythroad/system/gb12.uc2',
    '/mythroad/system/gb16.uc2', '/cfunction.ext'].forEach(function (path) { preloaded[path] = true; });
  var skippedDirs = { '/dev': true, '/proc': true, '/tmp': true };

  function saveOpen() {
    if (saveDb) return saveDb;
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('本机存储不可用'));
    var opening = new Promise(function (resolve, reject) {
      var request = indexedDB.open(SAVE_DB, 1);
      request.onupgradeneeded = function () {
        var store = request.result.objectStoreNames.contains('slots')
          ? request.transaction.objectStore('slots')
          : request.result.createObjectStore('slots', { keyPath: 'key' });
        if (!store.indexNames.contains('game')) store.createIndex('game', 'game');
      };
      request.onsuccess = function () {
        var db = request.result;
        db.onversionchange = function () { db.close(); if (saveDb === opening) saveDb = null; };
        resolve(db);
      };
      request.onerror = function () { reject(request.error || new Error('无法打开本机存档')); };
      request.onblocked = function () { reject(new Error('本机存档正被其他页面占用')); };
    });
    saveDb = opening;
    opening.catch(function () { if (saveDb === opening) saveDb = null; });
    return opening;
  }

  function saveRun(mode, fn) {
    return saveOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('slots', mode), request = fn(tx.objectStore('slots'));
        tx.oncomplete = function () { resolve(request && request.result); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('存档操作失败')); };
      });
    });
  }

  function saveWalk(dir, out) {
    if (!FS || !FS.readdir) return out;
    var names;
    try { names = FS.readdir(dir); } catch (e) { return out; }
    names.forEach(function (name) {
      if (name === '.' || name === '..') return;
      var path = (dir === '/' ? '' : dir) + '/' + name;
      if (path !== '/' && skippedDirs[path]) return;
      var stat;
      try { stat = FS.stat(path); } catch (e) { return; }
      if (!stat) return;
      if (FS.isDir(stat.mode)) saveWalk(path, out);
      else if (!preloaded[path]) out.push(path);
    });
    return out;
  }

  function saveSnapshot(name, auto) {
    var files = [], size = 0, truncated = false;
    saveWalk('/', []).forEach(function (path) {
      var data;
      try { data = FS.readFile(path); } catch (e) { return; }
      if (!data || !data.length) return;
      if (size + data.length > SAVE_MAX_BYTES) {
        truncated = true;
        return;
      }
      size += data.length;
      files.push({ path: path, data: data });
    });
    return {
      key: saveGame + '\n' + name, game: saveGame, name: name, auto: !!auto, at: Date.now(), size: size, files: files,
      truncated: truncated
    };
  }

  function saveList() {
    return saveRun('readonly', function (store) { return store.index('game').getAll(saveGame); }).then(function (slots) {
      return (slots || []).filter(function (slot) { return slot && slot.files; }).sort(function (a, b) { return b.at - a.at; });
    });
  }

  function saveKeepAuto(slots) {
    return Promise.all(slots.filter(function (slot) { return slot.auto; }).slice(SAVE_KEEP).map(function (slot) {
      return saveRun('readwrite', function (store) { return store.delete(slot.key); });
    }));
  }

  function saveName(name) {
    return saveList().then(function (slots) {
      var taken = slots.map(function (slot) { return slot.name; }), n = name;
      for (var i = 2; taken.indexOf(n) >= 0; i += 1) n = name + ' (' + i + ')';
      return n;
    });
  }

  function autoSlotName() {
    var d = new Date(), two = function (n) { return (n < 10 ? '0' : '') + n; };
    return autoName + ' ' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' +
      two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
  }

  function saveAuto() {
    if (savingAuto) return autoRun;
    if (!dirty || !FS) return Promise.resolve();
    savingAuto = true;
    dirty = false;
    var slot;
    try {
      slot = saveSnapshot(autoSlotName(), true);
    } catch (e) {
      savingAuto = false;
      dirty = true;
      return Promise.resolve();
    }
    if (!slot.files.length || slot.truncated) {
      savingAuto = false;
      return Promise.resolve();
    }
    autoRun = saveRun('readwrite', function (store) { return store.put(slot); }).then(function () {
      return saveList().then(saveKeepAuto);
    }).catch(function () {
      dirty = true;
    }).finally(function () {
      savingAuto = false;
    });
    return autoRun;
  }

  // Leaving the game may remove the frame before the debounce fires: the exit path awaits this flush.
  function saveFlush() {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = 0;
    }
    dirty = true;
    var attempts = 0;
    function next() {
      if (attempts++ > 2) return Promise.resolve();
      return saveAuto().then(function () {
        return dirty && !savingAuto ? next() : null;
      });
    }
    return next();
  }

  function saveSchedule() {
    if (!hooks) return;
    dirty = true;
    if (autoTimer) return;
    autoTimer = setTimeout(function () {
      autoTimer = 0;
      saveAuto();
    }, 1500);
  }

  function mkdirp(path) {
    var parts = path.split('/').filter(Boolean), at = '';
    parts.slice(0, -1).forEach(function (part) {
      at += '/' + part;
      try { if (!FS.stat(at)) FS.mkdir(at); } catch (e) {
        try { FS.mkdir(at); } catch (_) {}
      }
    });
  }

  function saveApply(slot) {
    if (!slot || !slot.files) return;
    savingAuto = true;
    try {
      slot.files.forEach(function (file) {
        if (!file.path || !file.data) return;
        mkdirp(file.path);
        try { FS.writeFile(file.path, file.data); } catch (e) {}
      });
    } finally {
      dirty = false;
      savingAuto = false;
    }
  }

  function saveApplyPending() {
    var wanted = null;
    try { wanted = localStorage.getItem(pendingKey); } catch (e) {}
    var read = wanted
      ? saveRun('readonly', function (store) { return store.get(wanted); })
      : saveList().then(function (slots) { return slots.find(function (slot) { return slot.auto; }) || null; });
    return read.then(function (slot) {
      if (wanted) {
        try { localStorage.removeItem(pendingKey); } catch (e) {}
      }
      if (slot) saveApply(slot);
      // After an explicit restore the automatic slot is this state too, or the next ordinary start would go back to
      // the progress before the restore.
      return Boolean(wanted);
    });
  }

  var SAVE_EXPORT_FORMAT = 'xiaochao-mrp-saves';

  function saveBytesToBase64(bytes) {
    var view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), binary = '';
    for (var i = 0; i < view.length; i += 32768) binary += String.fromCharCode.apply(null, view.subarray(i, i + 32768));
    return btoa(binary);
  }

  function saveBase64ToBytes(text) {
    var binary = atob(String(text || '')), bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // A portable single-slot export. The package wrapper adds cross-runtime metadata; this keeps the MRP files intact.
  function saveExport(key) {
    return saveRun('readonly', function (store) { return store.get(key); }).then(function (slot) {
      if (!slot || !slot.files) throw new Error('存档不存在');
      return {
        format: SAVE_EXPORT_FORMAT, version: 1, game: slot.game, name: slot.name, at: slot.at, auto: !!slot.auto,
        files: slot.files.map(function (file) { return { path: file.path, data: saveBytesToBase64(file.data) }; })
      };
    });
  }

  function saveImport(payload, options) {
    if (!payload || payload.format !== SAVE_EXPORT_FORMAT || !Array.isArray(payload.files)) {
      return Promise.reject(new Error('不是冒泡存档'));
    }
    if (payload.game !== saveGame) return Promise.reject(new Error('这是另一个游戏的存档'));
    var files = payload.files.map(function (file) {
      return { path: String(file.path || ''), data: saveBase64ToBytes(file.data) };
    }).filter(function (file) {
      // A package cannot escape the game's virtual FS with `..` segments.
      return file.path && file.data.length && file.path.split('/').indexOf('..') < 0;
    });
    if (!files.length) return Promise.reject(new Error('存档没有数据'));
    var size = files.reduce(function (total, file) { return total + file.data.length; }, 0);
    if (size > SAVE_MAX_BYTES) return Promise.reject(new Error('游戏数据超过 32 MB，无法导入'));
    var requested = String(payload.name || '').trim() || '导入存档';
    var choosing = options && options.replace ? Promise.resolve(requested) : saveName(requested);
    return choosing.then(function (chosen) {
      var slot = {
        key: saveGame + '\n' + chosen, game: saveGame, name: chosen, auto: false, at: payload.at || Date.now(), size: size, files: files
      };
      return saveRun('readwrite', function (store) { return store.put(slot); }).then(function () { return chosen; });
    });
  }

  function saveCopy(key, name) {
    return saveRun('readonly', function (store) { return store.get(key); }).then(function (slot) {
      if (!slot || !slot.files) throw new Error('存档不存在');
      return saveName(String(name || '').trim() || slot.name + ' 副本').then(function (chosen) {
        var copy = {
          key: saveGame + '\n' + chosen, game: saveGame, name: chosen, auto: false, at: Date.now(),
          size: slot.size, files: slot.files.map(function (file) { return { path: file.path, data: file.data }; })
        };
        return saveRun('readwrite', function (store) { return store.put(copy); }).then(function () { return chosen; });
      });
    });
  }

  function saveHook() {
    if (hooks || !FS) return;
    hooks = true;
    ['write', 'close', 'unlink', 'rename', 'mkdir', 'rmdir', 'truncate'].forEach(function (name) {
      var original = FS[name];
      if (typeof original !== 'function') return;
      FS[name] = function () {
        var result = original.apply(FS, arguments);
        saveSchedule();
        return result;
      };
    });
    try {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') saveAuto();
      });
      window.addEventListener('pagehide', saveAuto);
    } catch (e) {}
  }

  var MrpSaves = {
    list: saveList,
    save: function (name) {
      if (!FS) return Promise.reject(new Error('游戏还没有启动完成，稍后再试'));
      var requested = String(name || '').trim() || autoName;
      return saveName(requested).then(function (chosen) {
        var slot = saveSnapshot(chosen, false);
        if (!slot.files.length) throw new Error('游戏还没有写入存档数据，先玩到游戏内存档后再试');
        if (slot.truncated) throw new Error('游戏数据超过 32 MB，无法完整存档');
        return saveRun('readwrite', function (store) { return store.put(slot); }).then(function () { return chosen; });
      });
    },
    remove: function (key) { return saveRun('readwrite', function (store) { return store.delete(key); }); },
    // A restore is applied by the next start, before the game runs (preRun), so the running game cannot overwrite it.
    restore: function (key) {
      try { localStorage.setItem(pendingKey, key); } catch (e) { return Promise.reject(new Error('本机存储不可用')); }
      return Promise.resolve();
    },
    pending: function () { try { return localStorage.getItem(pendingKey); } catch (e) { return null; } },
    exportSlot: saveExport,
    importSlot: saveImport,
    copy: saveCopy,
    size: function (slot) { return slot && slot.files ? slot.files.reduce(function (total, file) { return total + (file.data ? file.data.length : 0); }, 0) : 0; },
    flush: saveFlush
  };
  window.MrpSaves = MrpSaves;

  if (!f) {
    loadingText.textContent = '没有指定要打开的游戏';
  } else {
    Module.preRun.push(function () {
      var FS_ROOT = BASE + '/vmrp_v1.0/fs';
      var dirs = ['/mythroad', '/mythroad/plugins', '/mythroad/plugins/ose', '/mythroad/system'];
      var files = [
        '/mythroad/dsm_gm.mrp', '/mythroad/mpc.mrp', '/mythroad/ydqtwo.mrp',
        '/mythroad/plugins/netpay.mrp', '/mythroad/plugins/flaengine.mrp',
        '/mythroad/plugins/ose/brwcore.mrp',
        '/mythroad/system/gb12.uc2', '/mythroad/system/gb16.uc2',
        '/cfunction.ext'
      ];
      dirs.forEach(function (v) { FS.mkdir(v); });
      files.forEach(function (v) {
        var parent = v.substring(0, v.lastIndexOf('/'));
        var name = v.substring(v.lastIndexOf('/') + 1);
        if (name === 'dsm_gm.mrp') {
          // 游戏本体。未随包的游戏从公共镜像下载（apps/web/src/maopao.js），断网时给出明确提示，而不是笼统的启动失败。
          FS.createPreloadedFile(parent, name, f, true, true, null, function () {
            gameFileFailed = true;
            loading.classList.remove('hide');
            loadingText.textContent = /^https?:/i.test(f) ? '该游戏需联网下载，请检查网络后重试' : '游戏文件加载失败';
          });
        } else {
          FS.createPreloadedFile(parent, name, FS_ROOT + v, true, true);
        }
      });
      // The save area goes back before the game runs; the game must not overwrite it meanwhile. IndexedDB is
      // asynchronous, so the runtime's run dependency holds main() until the slot has been written.
      var restored = saveApplyPending().catch(function (e) {
        if (window.console) console.warn('mrp save restore failed', e);
        return false;
      }).then(function (explicit) {
        saveHook();
        if (explicit) saveSchedule();
      });
      if (typeof Module.addRunDependency === 'function' && typeof Module.removeRunDependency === 'function') {
        Module.addRunDependency('mrp-saves');
        restored.then(function () { Module.removeRunDependency('mrp-saves'); });
      }
    });
    Module.setStatus('正在下载…');
  }
})();
