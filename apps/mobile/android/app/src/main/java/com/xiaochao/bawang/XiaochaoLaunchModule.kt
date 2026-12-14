package com.xiaochao.bawang

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/** Hands the initial game route to React, and announces a new one when a shortcut/App Link opens the running app. */
class XiaochaoLaunchModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  init {
    XiaochaoLaunch.listen { route ->
      reactApplicationContext.runOnUiQueueThread {
        if (reactApplicationContext.hasActiveReactInstance()) {
          reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("xiaochaoLaunch", route)
        }
      }
    }
  }

  override fun getName(): String = NAME

  /** Consumed once: a later emission is a different launch, not this one replayed. */
  @ReactMethod
  fun getLaunchRoute(promise: Promise) {
    promise.resolve(XiaochaoLaunch.consume())
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required by NativeEventEmitter; the module starts listening at construction.
  }

  @ReactMethod
  fun removeListeners(count: Double) {
    // Same as addListener: one process-wide listener serves every mount.
  }

  override fun invalidate() {
    XiaochaoLaunch.unlisten()
    super.invalidate()
  }

  companion object {
    const val NAME = "XiaochaoLaunch"
  }
}
