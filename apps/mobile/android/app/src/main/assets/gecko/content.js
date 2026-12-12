(() => {
  const PAGE_MESSAGE = '__XIAOCHAO_GECKO_TO_HOST__'
  const HOST_MESSAGE = '__XIAOCHAO_GECKO_TO_PAGE__'
  const port = browser.runtime.connectNative('xiaochao')

  // Define the page-side shim once. The content script runs at document_start on every
  // navigation, so re-installation across navigations is automatic. No MutationObserver:
  // appending the <script> is itself a childList mutation on documentElement, so an
  // observer on childList re-fires on its own append and starves the main thread.
  function installPageBridge() {
    const element = document.createElement('script')
    element.textContent = `(function () {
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
    })();`
    ;(document.documentElement || document).appendChild(element)
    element.remove()
  }

  installPageBridge()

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
