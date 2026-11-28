;(function() {
  var resolved = Promise.resolve();
  function nextTickBeforeEvents(fn) {
    resolved.then(fn);
  }
  window.nextTickBeforeEvents = nextTickBeforeEvents;
})();
(function() {
  var cbs = [];
  var msg = 135921;
  function nextTickDuringEvents(fn) {
    cbs.push(fn);
    window.postMessage(msg, "*");
  }
  function recv(ev) {
    if (window !== ev.source || ev.data !== msg) {
      return;
    }
    ev.stopPropagation();
    cbs.shift()();
  }
  window.addEventListener("message", recv, true);
  window.nextTickDuringEvents = window.postMessage ? nextTickDuringEvents : setTimeout;
})();
