// The one input engine of every runtime keyboard family (apps/web/src/keyboard/system.js describes them for the UI):
//   phone  J2ME and MRP: the T9 keypad's 21 actions;
//   flash  the Flash gamepad: directions, OK, A and B, which the player turns into the game's keyboard keys.
// Every input is a control: a key (event.code or event.key), a gamepad button:N or axis:N:+/-, or a key of the on-screen
// keyboard (screen:<action>). Triggers say which controls, held together, press an action. They come from the scheme
// the page chose (window.__XIAOCHAO_INPUT_PROFILE__), else from the older single-key bindings: this game's
// (xiaochao.input.v1.<gameId>), the family's global ones (xiaochao.input.v1.global.<family>), or the defaults below.
(function (root) {
  var ACTIONS = ["up", "down", "left", "right", "ok", "choice", "back", "ret", "clear", "star", "pound"];
  for (var digit = 0; digit <= 9; digit++) ACTIONS.push("num" + digit);

  var KEY_DEFAULTS = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    Enter: "ok", KeyQ: "choice", KeyE: "back", Escape: "ret", Backspace: "clear", Delete: "clear",
    SoftLeft: "choice", SoftRight: "back", "*": "star", "#": "pound",
    Digit0: "num0", Digit1: "num1", Digit2: "num2", Digit3: "num3", Digit4: "num4",
    Digit5: "num5", Digit6: "num6", Digit7: "num7", Digit8: "num8", Digit9: "num9",
    Numpad0: "num0", Numpad1: "num1", Numpad2: "num2", Numpad3: "num3", Numpad4: "num4",
    Numpad5: "num5", Numpad6: "num6", Numpad7: "num7", Numpad8: "num8", Numpad9: "num9",
    Minus: "star", Equal: "pound", NumpadMultiply: "star", NumpadAdd: "pound"
  };
  for (var keyDigit = 0; keyDigit <= 9; keyDigit++) KEY_DEFAULTS[String(keyDigit)] = "num" + keyDigit;

  // Shoulder buttons are the soft keys (they used to name "soft1"/"soft2", which are not actions, so did nothing).
  var GAMEPAD_DEFAULTS = {
    "button:0": "ok", "button:1": "back", "button:2": "choice", "button:3": "clear",
    "button:4": "choice", "button:5": "back", "button:8": "ret",
    "button:12": "up", "button:13": "down", "button:14": "left", "button:15": "right",
    "axis:0:-": "left", "axis:0:+": "right", "axis:1:-": "up", "axis:1:+": "down"
  };

  var FAMILIES = {
    phone: { actions: ACTIONS, keyboard: KEY_DEFAULTS, gamepad: GAMEPAD_DEFAULTS },
    // A Flash game reads the real keyboard itself, so no keyboard key is taken over unless the player binds one.
    flash: {
      actions: ["up", "down", "left", "right", "ok", "a", "b"],
      keyboard: {},
      gamepad: {
        "button:0": "a", "button:1": "b", "button:2": "a", "button:3": "b", "button:9": "ok",
        "button:12": "up", "button:13": "down", "button:14": "left", "button:15": "right",
        "axis:0:-": "left", "axis:0:+": "right", "axis:1:-": "up", "axis:1:+": "down"
      }
    }
  };

  var LEGACY_NAMES = {
    up: "up", down: "down", left: "left", right: "right", ok: "ok",
    soft1: "choice", soft2: "back", clear: "clear", back: "ret"
  };

  function safeRead(key) {
    try { return JSON.parse(root.localStorage.getItem(key)) || {}; } catch (_) { return {}; }
  }
  function storageKey(id) { return "xiaochao.input.v1." + encodeURIComponent(String(id || "default")); }
  function globalKey(family) { return "xiaochao.input.v1.global." + family; }
  function familyOf(name) { return Object.prototype.hasOwnProperty.call(FAMILIES, name) ? name : "phone"; }
  function bindingMap(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : null; }

  /** The family's global bindings (the 「键盘」 page), else its defaults; a saved map is complete, not a patch. */
  function baseBindings(family) {
    var defaults = FAMILIES[family];
    var saved = safeRead(globalKey(family));
    return {
      keyboard: Object.assign({}, bindingMap(saved.keyboard) || defaults.keyboard),
      gamepad: Object.assign({}, bindingMap(saved.gamepad) || defaults.gamepad)
    };
  }

  var MAX_CHORD = 3;
  // How long a control that also belongs to a chord waits for the rest of the chord before its own trigger fires.
  var CHORD_WAIT_MS = 60;
  // A game samples its keys once per frame: a tap made up after the fact lasts longer than a 30fps frame.
  var TAP_MS = 34;

  function isPadControl(control) { return /^(button:\d+|axis:\d+:[+-])$/.test(control); }
  function isScreenControl(control) { return control.indexOf("screen:") === 0; }

  function normalizeTriggers(family, value) {
    var result = {};
    var table = bindingMap(value) || {};
    FAMILIES[familyOf(family)].actions.forEach(function (action) {
      var seen = Object.create(null);
      var list = [];
      (Array.isArray(table[action]) ? table[action] : []).forEach(function (chord) {
        if (!Array.isArray(chord) || chord.some(function (control) { return typeof control !== "string" || !control; })) return;
        var controls = chord.filter(function (control, index) { return chord.indexOf(control) === index; }).sort();
        var id = JSON.stringify(controls);
        if (!controls.length || controls.length > MAX_CHORD || seen[id]) return;
        seen[id] = true;
        list.push(controls);
      });
      if (list.length) result[action] = list;
    });
    return result;
  }

  /** The triggers of single-control bindings ({ control: action } maps). */
  function triggersOf(family, keyboard, gamepad) {
    var table = Object.create(null);
    [keyboard, gamepad].forEach(function (bindings) {
      Object.keys(bindings).forEach(function (control) {
        var action = bindings[control];
        (table[action] || (table[action] = [])).push([control]);
      });
    });
    return normalizeTriggers(family, table);
  }

  /** The single-control triggers of `table` as a { control: action } map, for the controls `accepts` takes. */
  function flatBindings(table, accepts) {
    var bindings = {};
    Object.keys(table).forEach(function (action) {
      table[action].forEach(function (chord) {
        if (chord.length === 1 && accepts(chord[0]) && !bindings[chord[0]]) bindings[chord[0]] = action;
      });
    });
    return bindings;
  }
  function keyboardOf(table) { return flatBindings(table, function (control) { return !isPadControl(control) && !isScreenControl(control); }); }
  function gamepadOf(table) { return flatBindings(table, isPadControl); }

  // A game runs in a same-origin frame, and a document only sees the gamepads once it had their input itself: the
  // pads are read from the innermost window that sees any.
  function readPads() {
    var current = root;
    for (var depth = 0; current && depth < 4; depth++) {
      try {
        var pads = current.navigator.getGamepads ? Array.prototype.slice.call(current.navigator.getGamepads()) : [];
        if (pads.some(Boolean)) return pads;
        if (current.parent === current) break;
        current = current.parent;
      } catch (_) { break; } // another origin, or gamepads are not allowed
    }
    return [];
  }

  function create(options) {
    options = options || {};
    var sink = options.sink || {};
    var family = familyOf(options.family);
    var ACTIONS = FAMILIES[family].actions;
    function validAction(action) { return ACTIONS.indexOf(action) >= 0; }
    var id = storageKey(options.gameId);
    var saved = safeRead(id);
    // This game's own single-key bindings, null while it follows the global ones. A saved map is complete: merging it
    // over the base brought back every key the player had moved to another action or cleared.
    var ownKeyboard = bindingMap(saved.keyboard);
    var ownGamepad = bindingMap(saved.gamepad);
    var base = baseBindings(family);
    // The J2ME settings panel kept its own keyboard map (config.keymap). It becomes this game's own bindings once,
    // and the runtime drops the old copy (onLegacyKeymapMigrated), so 「恢复为全局映射」 is not undone next launch.
    var legacy = options.legacyKeyboardMap || {};
    if (!ownKeyboard) {
      var migrated = Object.assign({}, base.keyboard);
      var migratedAny = false;
      Object.keys(LEGACY_NAMES).forEach(function (name) {
        var key = legacy[name];
        if (!key || !validAction(LEGACY_NAMES[name])) return;
        dropKeyAliases(migrated, key);
        migrated[key] = LEGACY_NAMES[name];
        migratedAny = true;
      });
      if (migratedAny) {
        ownKeyboard = migrated;
        persist();
      }
    }
    if (Object.keys(legacy).length && options.onLegacyKeymapMigrated) options.onLegacyKeymapMigrated();

    // The actions the sink was told about, and the sources (a trigger, or a screen key on its direct path) holding each.
    var owners = Object.create(null);
    var actionOwners = Object.create(null);
    var repeatTimers = Object.create(null);

    // The physical inputs that are down (source -> control). Only a new press is input: whatever is down when the
    // triggers change or a capture begins or ends must be released before it counts again.
    var keyDown = Object.create(null);
    var padDown = Object.create(null);
    var axisState = Object.create(null);

    // The compiled triggers and the state they resolve against.
    var table = {};
    var triggers = [];
    var bound = Object.create(null); // control -> is it part of some trigger
    var inChord = Object.create(null); // control -> is it part of a chord
    var screenRouted = false; // some trigger uses a screen key
    var sources = Object.create(null); // source -> the control it holds
    var held = Object.create(null); // control -> { source: true }
    var consumed = Object.create(null); // controls a fired chord used, until they are released
    var waiting = Object.create(null); // controls whose own trigger waits for a chord: their timer
    var waited = Object.create(null); // controls that waited in vain

    var capture = null; // captureChord: { down: source -> control, controls, onDone, onChange }
    var captureAction = null; // the single-key capture
    var pollTimer = 0;
    var destroyed = false;
    var windowFocused = true;
    var lastPads = [];
    var repeatDelay = Math.max(150, Number(options.repeatDelay) || 450);
    var repeatInterval = Math.max(40, Number(options.repeatInterval) || 100);

    function emit(action, pressed, source) {
      if (pressed) {
        var holders = actionOwners[action] || (actionOwners[action] = Object.create(null));
        if (holders[source]) return;
        var first = Object.keys(holders).length === 0;
        holders[source] = true;
        owners[source] = action;
        if (first && sink.press) sink.press(action, source);
        if (first && source.indexOf("touch:") !== 0) startRepeat(action, source);
        return;
      }
      if (owners[source] !== action) return;
      delete owners[source];
      var holding = actionOwners[action];
      if (holding) delete holding[source];
      stopRepeat(source);
      if (holding && Object.keys(holding).length === 0) {
        delete actionOwners[action];
        if (sink.release) sink.release(action, source);
      }
    }

    function startRepeat(action, source) {
      if (options.repeat === false || !sink.repeat) return;
      repeatTimers[source] = root.setTimeout(function repeat() {
        if (owners[source] !== action || destroyed) return;
        if (sink.repeat) sink.repeat(action, source);
        repeatTimers[source] = root.setTimeout(repeat, repeatInterval);
      }, repeatDelay);
    }

    function stopRepeat(source) {
      if (!repeatTimers[source]) return;
      root.clearTimeout(repeatTimers[source]);
      delete repeatTimers[source];
    }

    // ---- Triggers ----

    function compile(next) {
      table = next;
      triggers = [];
      bound = Object.create(null);
      inChord = Object.create(null);
      var singles = Object.create(null);
      function add(action, controls) {
        triggers.push({
          action: action, controls: controls, active: false, tapTimer: 0,
          source: "trigger:" + action + ":" + controls.join(" "), pad: controls.some(isPadControl)
        });
        controls.forEach(function (control) {
          bound[control] = true;
          if (controls.length > 1) inChord[control] = true;
          else singles[control] = true;
        });
      }
      // A control that means its action by itself, unless the table gives it another meaning.
      function addDefault(action, control) { if (!singles[control]) add(action, [control]); }
      Object.keys(table).forEach(function (action) {
        table[action].forEach(function (controls) { add(action, controls); });
      });
      screenRouted = Object.keys(bound).some(isScreenControl);
      if (screenRouted) ACTIONS.forEach(function (action) { addDefault(action, "screen:" + action); });
      if (family === "phone") {
        addDefault("star", "*");
        addDefault("pound", "#");
      }
    }

    function isSuperset(bigger, smaller) {
      return bigger.controls.length > smaller.controls.length &&
        smaller.controls.every(function (control) { return bigger.controls.indexOf(control) >= 0; });
    }

    function pressTrigger(trigger) {
      emit(trigger.action, true, trigger.source);
      if (!trigger.pad) return;
      var rumble = root.__XIAOCHAO_RUMBLE__;
      try { if (rumble && rumble.key) rumble.key(); } catch (_) {}
    }

    function stopWaiting(control) {
      if (!waiting[control]) return;
      root.clearTimeout(waiting[control]);
      delete waiting[control];
    }

    function resolve() {
      var complete = triggers.filter(function (trigger) {
        return trigger.controls.every(function (control) { return held[control]; });
      });
      var live = complete.filter(function (trigger) {
        return !complete.some(function (other) { return isSuperset(other, trigger); });
      });
      triggers.forEach(function (trigger) {
        if (!trigger.active || live.indexOf(trigger) >= 0) return;
        trigger.active = false;
        emit(trigger.action, false, trigger.source);
      });
      live.forEach(function (trigger) {
        if (trigger.active) return;
        if (trigger.controls.length > 1) {
          trigger.controls.forEach(function (control) {
            consumed[control] = true;
            stopWaiting(control);
          });
        } else {
          var control = trigger.controls[0];
          if (consumed[control]) return;
          if (inChord[control] && !waited[control]) {
            if (!waiting[control]) waiting[control] = root.setTimeout(function () {
              delete waiting[control];
              waited[control] = true;
              resolve();
            }, CHORD_WAIT_MS);
            return;
          }
        }
        trigger.active = true;
        pressTrigger(trigger);
      });
    }

    function tap(trigger) {
      endTap(trigger);
      pressTrigger(trigger);
      trigger.tapTimer = root.setTimeout(function () { endTap(trigger); }, TAP_MS);
    }
    function endTap(trigger) {
      if (!trigger.tapTimer) return;
      root.clearTimeout(trigger.tapTimer);
      trigger.tapTimer = 0;
      emit(trigger.action, false, trigger.source);
    }

    function hold(source, control) {
      if (sources[source]) return;
      sources[source] = control;
      var holders = held[control] || (held[control] = Object.create(null));
      holders[source] = true;
      if (Object.keys(holders).length === 1) resolve();
    }

    function letGo(source) {
      var control = sources[source];
      if (!control) return;
      delete sources[source];
      delete held[control][source];
      if (Object.keys(held[control]).length) return;
      var tapped = Boolean(waiting[control]);
      stopWaiting(control);
      delete held[control];
      delete consumed[control];
      delete waited[control];
      resolve();
      // Released before its own trigger fired: that press still counts, as a tap.
      if (tapped) triggers.forEach(function (trigger) {
        if (trigger.controls.length === 1 && trigger.controls[0] === control) tap(trigger);
      });
    }

    function releaseActions() {
      Object.keys(waiting).forEach(stopWaiting);
      triggers.forEach(function (trigger) {
        trigger.active = false;
        endTap(trigger);
      });
      sources = Object.create(null);
      held = Object.create(null);
      consumed = Object.create(null);
      waited = Object.create(null);
      Object.keys(owners).forEach(function (source) { emit(owners[source], false, source); });
    }

    // Nothing is known to be down any more (focus is gone, a gamepad is gone).
    function releaseAll() {
      releaseActions();
      keyDown = Object.create(null);
      padDown = Object.create(null);
      axisState = Object.create(null);
      if (capture) {
        capture.down = Object.create(null);
        capture.controls = [];
        if (capture.onChange) capture.onChange([]);
      }
    }

    function useTriggers(next) {
      releaseActions();
      compile(next);
    }

    // ---- Chord capture ----

    function captureDown(source, control) {
      if (capture.down[source]) return;
      capture.down[source] = control;
      if (capture.controls.indexOf(control) >= 0 || capture.controls.length >= MAX_CHORD) return;
      capture.controls.push(control);
      if (capture.onChange) capture.onChange(capture.controls.slice());
    }

    function captureUp(source) {
      if (!capture.down[source]) return;
      delete capture.down[source];
      if (Object.keys(capture.down).length) return;
      var done = capture;
      capture = null;
      done.onDone(done.controls.slice());
    }

    function cancelCapture() {
      capture = null;
      captureAction = null;
    }

    // ---- Physical inputs ----

    function inputDown(source, control) {
      if (capture) captureDown(source, control);
      else if (bound[control]) hold(source, control);
    }

    function inputUp(source) {
      if (capture) captureUp(source);
      letGo(source);
    }

    // A digit key is bound by code (Digit5) and by character ("5"); rebinding one spelling drops the other, which
    // would otherwise keep its old action in the tables.
    function dropKeyAliases(bindings, control) {
      var digit = /^(?:Digit)?(\d)$/.exec(control);
      if (!digit) return;
      delete bindings["Digit" + digit[1]];
      delete bindings[digit[1]];
    }

    function isSymbol(key) { return family === "phone" && (key === "*" || key === "#"); }

    // The one control a key press counts as, null when no trigger uses the key. Shift+8 is the star key, unless the
    // key itself belongs to a chord (Shift+8 captured as ShiftLeft + Digit8).
    function keyControl(event) {
      if (isSymbol(event.key) && !inChord[event.code]) return event.key;
      return bound[event.code] ? event.code : bound[event.key] ? event.key : null;
    }
    // The name keyControl will give this key once it is bound.
    function capturedKeyControl(event) {
      return isSymbol(event.key) && !capture.controls.length ? event.key : event.code || event.key;
    }

    function swallow(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function onKeyDown(event) {
      if (destroyed || !options.keyboard) return;
      // The Flash player answers bound keys with keyboard events of its own; only real key presses are input.
      if (options.trustedOnly && !event.isTrusted) return;
      var source = "keyboard:" + (event.code || event.key);
      if (capture) {
        swallow(event);
        // A repeating key was already down when the capture began.
        if (keyDown[source] || event.repeat) return;
        keyDown[source] = capturedKeyControl(event);
        inputDown(source, keyDown[source]);
        return;
      }
      if (captureAction) {
        swallow(event);
        keyDown[source] = event.code || event.key;
        bindCaptured("keyboard", keyDown[source]);
        return;
      }
      var target = event.target;
      if (target && target.closest && target.closest("input, textarea, select, [contenteditable=true], #panel, #btroom, #files, #mrp-dialog, .runtimeSheet, .exitConfirm")) return;
      if (keyDown[source]) {
        swallow(event);
        return;
      }
      var control = keyControl(event);
      if (!control) return;
      swallow(event);
      keyDown[source] = control;
      inputDown(source, control);
    }

    function onKeyUp(event) {
      if (options.trustedOnly && !event.isTrusted) return;
      var source = "keyboard:" + (event.code || event.key);
      if (!keyDown[source]) return;
      swallow(event);
      delete keyDown[source];
      inputUp(source);
    }

    // Everything held on the gamepads: source -> control.
    function scanPads(pads) {
      var down = Object.create(null);
      pads.forEach(function (pad, padIndex) {
        if (!pad) return;
        for (var b = 0; b < pad.buttons.length; b++) {
          if (pad.buttons[b] && pad.buttons[b].pressed) down["gamepad:" + padIndex + ":button:" + b] = "button:" + b;
        }
        for (var a = 0; a < pad.axes.length; a++) {
          var value = Number(pad.axes[a]) || 0;
          var key = padIndex + ":" + a;
          var side = axisState[key] || "";
          if (side === "-") { if (value > -0.35) side = ""; }
          else if (side === "+") { if (value < 0.35) side = ""; }
          else if (value <= -0.55) side = "-";
          else if (value >= 0.55) side = "+";
          axisState[key] = side;
          if (side) down["gamepad:" + padIndex + ":axis:" + a + ":" + side] = "axis:" + a + ":" + side;
        }
      });
      return down;
    }

    function pollGamepads() {
      if (destroyed || !options.gamepad || root.document.hidden || !windowFocused) return;
      var pads = readPads();
      if (lastPads.some(function (pad, index) { return pad && !pads[index]; })) releaseAll();
      lastPads = pads;
      if (!pads.length) stopPolling();
      var down = scanPads(pads);
      Object.keys(padDown).forEach(function (source) {
        if (down[source]) return;
        delete padDown[source];
        inputUp(source);
      });
      Object.keys(down).forEach(function (source) {
        if (padDown[source]) return;
        padDown[source] = down[source];
        if (captureAction) bindCaptured("gamepad", down[source]);
        else inputDown(source, down[source]);
      });
    }

    // Poll only while a controller is connected: getGamepads() every 16ms with nothing plugged in is pure
    // battery drain on a phone. Browsers announce a controller with gamepadconnected (on its first input).
    function anyGamepad() { return readPads().some(Boolean); }
    function startPolling() { if (!pollTimer && !destroyed) pollTimer = root.setInterval(pollGamepads, 16); }
    function stopPolling() { if (pollTimer) root.clearInterval(pollTimer); pollTimer = 0; }
    function onConnect() { startPolling(); pollGamepads(); }

    function onVisibility() { if (root.document.hidden) releaseAll(); }
    function onBlur() { windowFocused = false; releaseAll(); }
    function onFocus() {
      windowFocused = true;
      if (options.gamepad && anyGamepad()) startPolling();
    }
    function onDisconnect() {
      releaseAll();
      if (!anyGamepad()) stopPolling();
    }

    // React learns from this event that a controller appeared or went. The runtimes publish and drop
    // window.__XIAOCHAO_INPUT_CONTROLLER__ around create() and destroy(), so it is sent once they are done.
    function announce() {
      Promise.resolve().then(function () {
        root.dispatchEvent(new root.CustomEvent("xiaochao:inputcontroller"));
      });
    }

    // ---- The older single-key bindings ----

    function persist() {
      try {
        root.localStorage.setItem(id, JSON.stringify({ keyboard: ownKeyboard || undefined, gamepad: ownGamepad || undefined }));
      } catch (_) {}
    }

    // Replaces this game's own bindings of one device (null: back to the global ones); chords and screen keys stay.
    function saveOwn(kind, bindings) {
      if (kind === "keyboard") ownKeyboard = bindings;
      else ownGamepad = bindings;
      persist();
      var next = triggersOf(family,
        kind === "keyboard" ? bindings || baseBindings(family).keyboard : keyboardOf(table),
        kind === "gamepad" ? bindings || baseBindings(family).gamepad : gamepadOf(table));
      Object.keys(table).forEach(function (action) {
        table[action].forEach(function (chord) {
          if (chord.length > 1 || isScreenControl(chord[0])) (next[action] || (next[action] = [])).push(chord);
        });
      });
      useTriggers(normalizeTriggers(family, next));
    }

    function bindingsOf(kind) { return kind === "keyboard" ? keyboardOf(table) : gamepadOf(table); }
    function unbind(bindings, action) {
      Object.keys(bindings).forEach(function (control) { if (bindings[control] === action) delete bindings[control]; });
    }

    // Binds `control` to `action` alone.
    function bind(kind, action, control) {
      if (!validAction(action) || typeof control !== "string") return false;
      var bindings = bindingsOf(kind);
      unbind(bindings, action);
      if (kind === "keyboard") dropKeyAliases(bindings, control);
      bindings[control] = action;
      saveOwn(kind, bindings);
      return true;
    }

    // Clearing an action that has nothing bound changes nothing: the game keeps following the global map.
    function clearBinding(kind, action) {
      var bindings = bindingsOf(kind);
      var count = Object.keys(bindings).length;
      unbind(bindings, action);
      if (Object.keys(bindings).length !== count) saveOwn(kind, bindings);
    }

    function bindCaptured(kind, control) {
      var action = captureAction;
      captureAction = null;
      bind(kind, action, control);
      var detail = kind === "keyboard" ? { action: action, control: control, kind: kind } : { action: action, control: control };
      root.dispatchEvent(new root.CustomEvent(kind === "keyboard" ? "xiaochao:inputbinding" : "xiaochao:gamepadbinding", { detail: detail }));
    }

    var profile = bindingMap(root.__XIAOCHAO_INPUT_PROFILE__);
    compile(profile && bindingMap(profile.triggers)
      ? normalizeTriggers(family, profile.triggers)
      : triggersOf(family, ownKeyboard || base.keyboard, ownGamepad || base.gamepad));

    root.document.addEventListener("keydown", onKeyDown, true);
    root.document.addEventListener("keyup", onKeyUp, true);
    root.document.addEventListener("visibilitychange", onVisibility);
    root.addEventListener("blur", onBlur);
    root.addEventListener("focus", onFocus);
    root.addEventListener("pagehide", releaseAll);
    root.addEventListener("gamepaddisconnected", onDisconnect);
    if (options.gamepad) {
      root.addEventListener("gamepadconnected", onConnect);
      if (anyGamepad()) startPolling();
    }
    announce();

    return {
      // A screen key presses its action directly, unless some trigger uses screen keys: then it is a control.
      press: function (source, action) {
        if (destroyed || !validAction(action)) return;
        if (capture) captureDown(source, "screen:" + action);
        else if (screenRouted) hold(source, "screen:" + action);
        else emit(action, true, source);
      },
      release: function (source, action) {
        if (!validAction(action)) return;
        if (capture) captureUp(source);
        letGo(source);
        emit(action, false, source);
      },
      // Only for a key on the direct path: a trigger repeats its own action.
      repeat: function (source, action) { if (owners[source] === action && sink.repeat) sink.repeat(action, source); },
      actions: ACTIONS.slice(),
      family: family,
      triggers: function () { return normalizeTriggers(family, table); },
      setTriggers: function (next) { useTriggers(normalizeTriggers(family, next)); },
      captureChord: function (onDone, onChange) {
        cancelCapture();
        releaseActions();
        if (options.gamepad) padDown = scanPads(readPads());
        capture = { down: Object.create(null), controls: [], onDone: onDone, onChange: onChange };
      },
      cancelCapture: cancelCapture,
      // The game's own single-key bindings from before schemes, null when it has none.
      legacyBindings: function () {
        if (!ownKeyboard && !ownGamepad) return null;
        var bindings = {};
        if (ownKeyboard) bindings.keyboard = Object.assign({}, ownKeyboard);
        if (ownGamepad) bindings.gamepad = Object.assign({}, ownGamepad);
        return bindings;
      },
      dropLegacyBindings: function () {
        ownKeyboard = null;
        ownGamepad = null;
        try { root.localStorage.removeItem(id); } catch (_) {}
      },
      gamepadBindings: function () { return gamepadOf(table); },
      keyboardBindings: function () { return keyboardOf(table); },
      setKeyboardBinding: function (action, control) { return bind("keyboard", action, control); },
      setGamepadBinding: function (action, control) { return bind("gamepad", action, control); },
      // 「恢复默认」 in a game returns to the family's global choice and drops the game's own bindings, so later
      // global changes reach it again.
      resetGamepadBindings: function () { saveOwn("gamepad", null); },
      resetKeyboardBindings: function () { saveOwn("keyboard", null); },
      clearKeyboardBinding: function (action) { clearBinding("keyboard", action); },
      clearGamepadBinding: function (action) { clearBinding("gamepad", action); },
      // Whether this game keeps bindings of its own (else it follows the 「键盘」 page).
      customized: function () { return { keyboard: Boolean(ownKeyboard), gamepad: Boolean(ownGamepad) }; },
      captureGamepad: function (action) { if (validAction(action)) captureAction = action; },
      captureControl: function (action) { if (validAction(action)) captureAction = action; },
      hasGamepad: function () { return lastPads.some(Boolean); },
      pollGamepads: pollGamepads,
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        capture = null;
        releaseAll();
        stopPolling();
        root.document.removeEventListener("keydown", onKeyDown, true);
        root.document.removeEventListener("keyup", onKeyUp, true);
        root.document.removeEventListener("visibilitychange", onVisibility);
        root.removeEventListener("blur", onBlur);
        root.removeEventListener("focus", onFocus);
        root.removeEventListener("pagehide", releaseAll);
        root.removeEventListener("gamepaddisconnected", onDisconnect);
        root.removeEventListener("gamepadconnected", onConnect);
        announce();
      }
    };
  }

  function familyInfo(name) {
    var definition = FAMILIES[familyOf(name)];
    return {
      actions: definition.actions.slice(),
      defaults: {
        keyboard: Object.assign({}, definition.keyboard),
        gamepad: Object.assign({}, definition.gamepad),
        triggers: triggersOf(name, definition.keyboard, definition.gamepad)
      }
    };
  }

  root.InputMapping = {
    actions: ACTIONS.slice(),
    defaults: { gamepad: Object.assign({}, GAMEPAD_DEFAULTS), keyboard: Object.assign({}, KEY_DEFAULTS) },
    families: Object.keys(FAMILIES),
    family: familyInfo,
    normalizeTriggers: normalizeTriggers,
    globalKey: globalKey,
    create: create
  };
})(window);
