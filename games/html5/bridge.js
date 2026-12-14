// The only door between a sandboxed HTML5 game and the app. A game is loaded with `sandbox="allow-scripts"` and no
// same-origin access, so it cannot read the site's storage; everything here travels over postMessage and the app decides
// what to keep. Games include this file and use `XiaochaoHTML5` (see the demo).
(function () {
  var SOURCE = 'xiaochao-html5'
  var APP = 'xiaochao-app'
  var waiting = []
  var handlers = []

  function post(type, payload) {
    if (window.parent === window) return
    window.parent.postMessage({ source: SOURCE, type: type, payload: payload }, '*')
  }

  function flush(save) {
    var list = waiting.splice(0)
    for (var i = 0; i < list.length; i += 1) list[i](save)
    for (var j = 0; j < handlers.length; j += 1) handlers[j](save)
  }

  window.addEventListener('message', function (event) {
    var data = event.data
    if (!data || data.source !== APP) return
    if (data.type === 'save-data') flush(data.payload || null)
    if (data.type === 'quit-ack') window.close()
  })

  window.XiaochaoHTML5 = {
    /** Tells the app the game is ready; the app answers with its stored save. */
    ready: function (handler) {
      if (typeof handler === 'function') handlers.push(handler)
      post('ready')
    },
    /** Replaces the stored save with `data` (any JSON value). */
    save: function (data) { post('save-write', data) },
    /** Reads the current save once; resolves through the callback. */
    load: function (handler) {
      if (typeof handler !== 'function') return
      waiting.push(handler)
      post('save-read')
    },
    /** Leaves the game and returns to the library. */
    quit: function () { post('quit') },
  }
})()