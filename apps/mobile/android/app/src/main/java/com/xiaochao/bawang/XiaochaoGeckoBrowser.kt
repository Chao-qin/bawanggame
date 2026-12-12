package com.xiaochao.bawang

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.AttributeSet
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.AllowOrDeny
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.ConcurrentHashMap

private const val EXTENSION_ID = "xiaochao-bridge@local"
private const val EXTENSION_LOCATION = "resource://android/assets/gecko/"

class XiaochaoGeckoBrowserView(context: Context, attrs: AttributeSet? = null) : GeckoView(context, attrs) {
  @Volatile private var browserSession: GeckoSession? = null
  private var lastUrl: String? = null
  private var initialScript: String = ""
  @Volatile private var bridgePort: WebExtension.Port? = null
  private val pendingScripts = ConcurrentLinkedQueue<String>()

  fun load(url: String?, script: String?) {
    if (url != null) lastUrl = url
    if (script != null) initialScript = script
    val targetUrl = lastUrl
    if (targetUrl.isNullOrBlank() || initialScript.isBlank() || browserSession != null) return
    open(targetUrl)
  }

  private fun open(url: String) {
    val session = GeckoSession()
    browserSession = session
    session.open(runtime())
    setSession(session)
    session.navigationDelegate = object : GeckoSession.NavigationDelegate {
      override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
        val uri = Uri.parse(request.uri)
        val isAppOrigin = uri.scheme == "http" &&
          (uri.host == "localhost" || uri.host == "127.0.0.1")
        if (isAppOrigin) return GeckoResult.fromValue(AllowOrDeny.ALLOW)
        // Only hand off real web links to the system browser; deny other schemes (tel/mailto/about/data/file)
        // without firing an intent, matching the old Android originWhitelist block-and-stay behavior.
        if (uri.scheme == "http" || uri.scheme == "https") {
          runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          }
        }
        return GeckoResult.fromValue(AllowOrDeny.DENY)
      }
    }
    session.progressDelegate = object : GeckoSession.ProgressDelegate {
      override fun onPageStop(session: GeckoSession, success: Boolean) {
        // A failed main-frame load must reach the host retry path (the old WebView onError),
        // otherwise Gecko shows its own error page and MAX_START_ATTEMPTS never runs.
        if (success) emit("load", mapOf("success" to true))
        else emit("error", mapOf("message" to "page load failed"))
      }
    }
    session.contentDelegate = object : GeckoSession.ContentDelegate {
      override fun onCrash(session: GeckoSession) {
        emit("error", mapOf("message" to "GeckoView content process crashed"))
      }

      override fun onKill(session: GeckoSession) {
        emit("error", mapOf("message" to "GeckoView content process was killed"))
      }
    }

    runtime().webExtensionController.ensureBuiltIn(EXTENSION_LOCATION, EXTENSION_ID)
      .accept({ extension ->
        if (browserSession !== session) return@accept  // view disposed/re-opened while the install was pending
        if (extension == null) {
          emit("error", mapOf("message" to "Could not install GeckoView bridge"))
          return@accept
        }
        session.webExtensionController.setMessageDelegate(extension, object : WebExtension.MessageDelegate {
          override fun onConnect(port: WebExtension.Port) {
            bridgePort = port
            port.setDelegate(object : WebExtension.PortDelegate {
              override fun onPortMessage(message: Any, port: WebExtension.Port) {
                val raw = when (message) {
                  is JSONObject -> if (message.optString("kind") == "message") message.optString("data") else message.toString()
                  is String -> message
                  else -> message.toString()
                }
                emit("message", mapOf("data" to raw))
              }

              override fun onDisconnect(port: WebExtension.Port) {
                if (bridgePort === port) bridgePort = null
              }
            })
            port.postMessage(JSONObject().put("kind", "eval").put("script", initialScript))
            var queued = pendingScripts.poll()
            while (queued != null) {
              port.postMessage(JSONObject().put("kind", "eval").put("script", queued))
              queued = pendingScripts.poll()
            }
          }
        }, "xiaochao")
        session.loadUri(url)
      }, { error ->
        emit("error", mapOf("message" to (error?.message ?: "Could not install GeckoView bridge")))
      })
  }

  fun inject(script: String) {
    val port = bridgePort
    if (port == null) pendingScripts.add(script)
    else port.postMessage(JSONObject().put("kind", "eval").put("script", script))
  }

  fun dispose() {
    bridgePort?.disconnect()
    bridgePort = null
    pendingScripts.clear()
    viewSessionRelease()
    browserSession?.close()
    browserSession = null
  }

  private fun viewSessionRelease() {
    if (session != null) releaseSession()
  }

  private fun runtime(): GeckoRuntime = GeckoRuntime.getDefault(context.applicationContext)

  private fun emit(type: String, payload: Map<String, Any>) {
    val viewId = id
    val event = Arguments.createMap().apply {
      putInt("viewTag", viewId)
      putString("type", type)
      putMap("payload", Arguments.makeNativeMap(payload))
    }
    (context as? ReactContext)?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      ?.emit(XiaochaoGeckoBrowserModule.EVENT_NAME, event)
  }

  companion object {
    private val views = ConcurrentHashMap<Int, XiaochaoGeckoBrowserView>()
    fun register(view: XiaochaoGeckoBrowserView) { views[view.id] = view }
    fun unregister(view: XiaochaoGeckoBrowserView) { views.remove(view.id, view) }
    fun find(tag: Int): XiaochaoGeckoBrowserView? = views[tag]
  }
}

class XiaochaoGeckoBrowserModule(private val appContext: ReactApplicationContext) : ReactContextBaseJavaModule(appContext) {
  override fun getName(): String = NAME

  @ReactMethod
  fun injectJavaScript(viewTag: Int, script: String) {
    appContext.runOnUiQueueThread { XiaochaoGeckoBrowserView.find(viewTag)?.inject(script) }
  }

  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  companion object {
    const val NAME = "XiaochaoGeckoBrowser"
    const val EVENT_NAME = "xiaochaoGeckoBrowserEvent"
  }
}

class XiaochaoGeckoBrowserViewManager(private val appContext: ReactApplicationContext) : SimpleViewManager<XiaochaoGeckoBrowserView>() {
  override fun getName(): String = "XiaochaoGeckoBrowser"

  override fun createViewInstance(context: ThemedReactContext): XiaochaoGeckoBrowserView =
    XiaochaoGeckoBrowserView(context)

  // RN assigns the view id after createViewInstance returns, so register here (id is set by
  // now); registering in createViewInstance would key every view under View.NO_ID and make
  // every injectJavaScript lookup a silent no-op.
  override fun onAfterUpdateTransaction(view: XiaochaoGeckoBrowserView) {
    super.onAfterUpdateTransaction(view)
    XiaochaoGeckoBrowserView.register(view)
  }

  @ReactProp(name = "url")
  fun setUrl(view: XiaochaoGeckoBrowserView, url: String?) {
    view.load(url, null)
  }

  @ReactProp(name = "initialScript")
  fun setInitialScript(view: XiaochaoGeckoBrowserView, script: String?) {
    view.load(null, script)
  }

  override fun onDropViewInstance(view: XiaochaoGeckoBrowserView) {
    XiaochaoGeckoBrowserView.unregister(view)
    view.dispose()
    super.onDropViewInstance(view)
  }
}
