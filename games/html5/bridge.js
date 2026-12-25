// The only door between a sandboxed HTML5 game and the app. A game is loaded with `sandbox="allow-scripts"` and no
// same-origin access, so it cannot read the site's storage; everything here travels over postMessage and the app decides
// what to keep. Games include this file and use `XiaochaoHTML5` (see the demo).
(function () {
  var SOURCE = 'xiaochao-html5'
  var APP = 'xiaochao-app'
  var waiting = []
  var handlers = []
  var inputHandlers = []
  var mappedKeys = []
  var heldKeys = Object.create(null)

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
    if (event.source !== window.parent || !data || data.source !== APP) return
    if (data.type === 'save-data') flush(data.payload == null ? null : data.payload)
    if (data.type === 'input-bindings' && Array.isArray(data.payload)) mappedKeys = data.payload.filter(function (key) { return typeof key === 'string' && key.length <= 40 }).slice(0, 256)
    if (data.type === 'input' && data.payload && typeof data.payload.code === 'string' && /^[A-Za-z0-9]{1,32}$/.test(data.payload.code) && typeof data.payload.pressed === 'boolean') {
      for (var i = 0; i < inputHandlers.length; i += 1) inputHandlers[i]({ code: data.payload.code, pressed: data.payload.pressed })
    }
    if (data.type === 'quit-ack') window.close()
  })

  function physical(event, pressed) {
    if (!event.isTrusted || !inputHandlers.length) return
    var target = event.target
    if (target && target.closest && target.closest('input, textarea, select, [contenteditable=true]')) return
    var id = event.code || event.key
    if (pressed ? mappedKeys.indexOf(event.code) < 0 && mappedKeys.indexOf(event.key) < 0 : !heldKeys[id]) return
    if (pressed) heldKeys[id] = true
    else delete heldKeys[id]
    event.preventDefault()
    event.stopImmediatePropagation()
    post('physical-input', { code: event.code || '', key: event.key || '', repeat: !!event.repeat, pressed: pressed })
  }
  window.addEventListener('keydown', function (event) { physical(event, true) }, true)
  window.addEventListener('keyup', function (event) { physical(event, false) }, true)
  window.addEventListener('blur', function () { heldKeys = Object.create(null); post('physical-release') })

  window.XiaochaoHTML5 = {
    /** Tells the app the game is ready; the app answers with its stored save. */
    ready: function (handler) {
      if (typeof handler === 'function') handlers.push(handler)
      post('ready', { input: inputHandlers.length > 0 })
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
    /** Subscribes to mapped input from the app. Returns an unsubscribe function. */
    onInput: function (handler) {
      if (typeof handler !== 'function') return function () {}
      inputHandlers.push(handler)
      return function () { var index = inputHandlers.indexOf(handler); if (index !== -1) inputHandlers.splice(index, 1) }
    },
  }
})()
