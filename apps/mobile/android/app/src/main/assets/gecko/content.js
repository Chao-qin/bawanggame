(() => {
  const PAGE_MESSAGE = '__XIAOCHAO_GECKO_TO_HOST__'
  const HOST_MESSAGE = '__XIAOCHAO_GECKO_TO_PAGE__'
  const port = browser.runtime.connectNative('xiaochao')

  function runInPage(script) {
    const element = document.createElement('script')
    element.textContent = script
    ;(document.documentElement || document).appendChild(element)
    element.remove()
  }

  function installPageBridge() {
    runInPage(`(function () {
      if (window.ReactNativeWebView) return;
      window.ReactNativeWebView = {
        postMessage: function (raw) {
          window.postMessage({ marker: '${PAGE_MESSAGE}', data: String(raw) }, '*');
        }
      };
      window.addEventListener('message', function (event) {
        if (event.source !== window || !event.data || event.data.marker !== '${HOST_MESSAGE}') return;
        window.eval(event.data.script);
      });
    })();`)
  }

  installPageBridge()
  const bridgeObserver = new MutationObserver(installPageBridge)
  if (document.documentElement) bridgeObserver.observe(document.documentElement, { childList: true })
  else document.addEventListener('DOMContentLoaded', () => bridgeObserver.observe(document.documentElement, { childList: true }), { once: true })

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.marker !== PAGE_MESSAGE) return
    port.postMessage({ kind: 'message', data: event.data.data })
  })

  port.onMessage.addListener((message) => {
    if (message && message.kind === 'eval' && typeof message.script === 'string') {
      window.postMessage({ marker: HOST_MESSAGE, script: message.script }, '*')
    }
  })
})()
