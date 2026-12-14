package com.xiaochao.bawang

import android.content.pm.ActivityInfo
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

/** Turns the activity when the player picks portrait or landscape; "auto" follows the rotation sensor again. */
class XiaochaoOrientationModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = NAME

  @ReactMethod
  fun lock(mode: String) {
    val activity = reactApplicationContext.currentActivity ?: return
    val requested = when (mode) {
      "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
      "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }
    activity.runOnUiThread { activity.requestedOrientation = requested }
  }

  companion object {
    const val NAME = "XiaochaoOrientation"
  }
}

class XiaochaoHostPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    when (name) {
      XiaochaoOrientationModule.NAME -> XiaochaoOrientationModule(reactContext)
      XiaochaoGeckoBrowserModule.NAME -> XiaochaoGeckoBrowserModule(reactContext)
      XiaochaoFileSaverModule.NAME -> XiaochaoFileSaverModule(reactContext)
      XiaochaoShortcutModule.NAME -> XiaochaoShortcutModule(reactContext)
      XiaochaoLaunchModule.NAME -> XiaochaoLaunchModule(reactContext)
      else -> null
    }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<in Nothing, in Nothing>> =
    listOf(XiaochaoGeckoBrowserViewManager(reactContext))

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
    mapOf(
      XiaochaoOrientationModule.NAME to ReactModuleInfo(
        XiaochaoOrientationModule.NAME,
        XiaochaoOrientationModule::class.java.name,
        false, // canOverrideExistingModule
        false, // needsEagerInit
        false, // isCxxModule
        false, // isTurboModule: a legacy module served through the interop layer
      ),
      XiaochaoGeckoBrowserModule.NAME to ReactModuleInfo(
        XiaochaoGeckoBrowserModule.NAME,
        XiaochaoGeckoBrowserModule::class.java.name,
        false,
        false,
        false,
        false,
      ),
      XiaochaoFileSaverModule.NAME to ReactModuleInfo(
        XiaochaoFileSaverModule.NAME,
        XiaochaoFileSaverModule::class.java.name,
        false,
        false,
        false,
        false,
      ),
      XiaochaoShortcutModule.NAME to ReactModuleInfo(
        XiaochaoShortcutModule.NAME,
        XiaochaoShortcutModule::class.java.name,
        false,
        false,
        false,
        false,
      ),
      XiaochaoLaunchModule.NAME to ReactModuleInfo(
        XiaochaoLaunchModule.NAME,
        XiaochaoLaunchModule::class.java.name,
        false,
        false,
        false,
        false,
      ),
    )
  }
}
