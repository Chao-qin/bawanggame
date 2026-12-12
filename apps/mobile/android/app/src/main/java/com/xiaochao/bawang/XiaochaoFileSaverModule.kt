package com.xiaochao.bawang

import android.app.Activity
import android.content.Context
import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Lets the page save its backup through the system document picker (SAF). A direct write to public Downloads is denied
 * on Android 10+ (targetSdkVersion 36), and a WebView download is dropped, so this is the only path that survives an
 * uninstall. The page requests it through the host bridge; the activity result comes back through MainActivity.
 */
class XiaochaoFileSaverModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = NAME

  init {
    appContext = context.applicationContext
  }

  @ReactMethod
  fun save(name: String, text: String, promise: Promise) {
    if (pending != null) {
      promise.reject("busy", "another backup is already being saved")
      return
    }
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "the app has no activity")
      return
    }
    pending = promise
    pendingText = text
    try {
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "application/json"
        putExtra(Intent.EXTRA_TITLE, if (name.isBlank()) "xiaochao-backup.json" else name)
      }
      activity.startActivityForResult(intent, REQUEST)
    } catch (error: Exception) {
      pending = null
      pendingText = null
      promise.reject("no_picker", error)
    }
  }

  companion object {
    const val NAME = "XiaochaoFileSaver"
    private const val REQUEST = 43122
    private var pending: Promise? = null
    private var pendingText: String? = null
    private var appContext: Context? = null

    /** Called by MainActivity before its own result handling; true when this request was ours. */
    fun handleActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
      if (requestCode != REQUEST) return false
      val promise = pending ?: return true
      val text = pendingText ?: ""
      pending = null
      pendingText = null
      if (resultCode != Activity.RESULT_OK) {
        promise.reject("cancelled", "cancelled")
        return true
      }
      val uri = data?.data
      if (uri == null) {
        promise.reject("cancelled", "cancelled")
        return true
      }
      try {
        val stream = appContext?.contentResolver?.openOutputStream(uri, "wt")
          ?: throw IllegalStateException("no output stream")
        stream.use { it.write(text.toByteArray(Charsets.UTF_8)) }
        promise.resolve(uri.toString())
      } catch (error: Exception) {
        promise.reject("write_failed", error)
      }
      return true
    }
  }
}
