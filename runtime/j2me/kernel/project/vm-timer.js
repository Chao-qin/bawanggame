// Project-only (no upstream counterpart): worker-backed vmSetTimeout/vmSetInterval/vmClearTimeout.
(function() {
  var fns = {}, seq = 0, worker = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob(["var t={};onmessage=function(e){var d=e.data;if(d[1]<0){clearTimeout(t[d[0]]);delete t[d[0]];return}t[d[0]]=setTimeout(function(){delete t[d[0]];postMessage(d[0])},d[1])}"])));
    worker.onmessage = function(e) {
      var fn = fns[e.data];
      if (!fn) return;
      delete fns[e.data];
      fn();
    };
  } catch (e) {
    worker = null;
  }
  window.vmSetTimeout = worker ? function(fn, ms) {
    var id = ++seq;
    fns[id] = fn;
    worker.postMessage([id, Math.max(0, +ms || 0)]);
    return id;
  } : function(fn, ms) {
    return setTimeout(fn, ms);
  };
  window.vmSetInterval = function(fn, ms) {
    (function tick() {
      window.vmSetTimeout(function() {
        tick();
        fn();
      }, ms);
    })();
  };
  window.vmClearTimeout = worker ? function(id) {
    if (!fns[id]) return;
    delete fns[id];
    worker.postMessage([id, -1]);
  } : function(id) {
    clearTimeout(id);
  };
})();

// Project-only: game speed. The time the game sees (System.currentTimeMillis, JVM.monotonicTimeMillis, and the
// Thread.sleep / Object.wait timeouts in native.js; java.util.Timer runs on the last two) passes `speed` times as fast
// as real time. Until the speed first changes both clocks return the real clock unchanged. A change rebases at the
// current instant, so the game's time never jumps or runs backwards.
var VMClock = (function() {
  var speed = 1;
  function clock(real) {
    var base = null, realBase = 0;
    return {
      now: function() {
        var t = real();
        return base === null ? t : base + (t - realBase) * speed;
      },
      rebase: function() {
        var t = real();
        base = base === null ? t : base + (t - realBase) * speed;
        realBase = t;
      }
    };
  }
  var wall = clock(function() { return Date.now(); });
  var mono = clock(function() { return performance.now(); });
  return {
    speed: function() {
      return speed;
    },
    setSpeed: function(s) {
      s = +s > 0 ? +s : 1;
      if (s === speed) return;
      wall.rebase();
      mono.rebase();
      speed = s;
    },
    wall: function() {
      return Math.floor(wall.now());
    },
    mono: mono.now,
    // A game timeout of ms milliseconds lasts this many real milliseconds; never 0 for ms > 0, as wait(0) waits forever.
    delay: function(ms) {
      return ms > 0 ? Math.max(1, Math.round(ms / speed)) : ms;
    }
  };
})();
