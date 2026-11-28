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
