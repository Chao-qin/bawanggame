package com.xiaochao.bawang

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.Icon
import android.net.Uri
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.max

/**
 * Creates a home-screen icon for one game. The page draws the game's cover with the app badge when it can; when the
 * cover is remote and lacks CORS, the page sends its address and the icon is drawn here instead. Tapping the icon
 * delivers a `xiaochao://open?route=...` game route to MainActivity, so the app opens straight into the game.
 */
class XiaochaoShortcutModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = NAME

  @ReactMethod
  fun create(options: ReadableMap, promise: Promise) {
    val name = options.getString("name")?.trim()?.take(60).orEmpty()
    val route = options.getString("route")?.trim().orEmpty()
    if (name.isEmpty() || !route.startsWith("/play/")) {
      promise.resolve(failure("invalid_route"))
      return
    }
    val id = options.getString("id")?.takeIf { it.isNotBlank() } ?: "game-${route.hashCode().toUInt().toString(36)}"
    val iconBase64 = options.getString("iconBase64").orEmpty()
    val iconUrl = options.getString("iconUrl").orEmpty()
    val fallbackColor = options.getString("fallbackColor").orEmpty()

    Thread {
      val icon = try {
        buildIcon(iconBase64, iconUrl, fallbackColor, name)
      } catch (_: Throwable) {
        null
      }
      context.runOnUiQueueThread {
        try {
          promise.resolve(install(id, name, route, icon))
        } catch (error: Throwable) {
          promise.resolve(failure(error.message ?: "shortcut_failed"))
        }
      }
    }.apply { isDaemon = true }.start()
  }

  private fun install(id: String, name: String, route: String, bitmap: Bitmap?): com.facebook.react.bridge.WritableMap {
    val manager = context.getSystemService(Context.SHORTCUT_SERVICE) as ShortcutManager
    // The shortcut's own address is a custom scheme, so it works whether or not App Links were verified.
    val target = Uri.parse("xiaochao://open").buildUpon().appendQueryParameter("route", "#$route").build()
    val intent = Intent(Intent.ACTION_VIEW, target, context, MainActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    val builder = ShortcutInfo.Builder(context, id)
      .setShortLabel(name)
      .setLongLabel(name)
      .setIntent(intent)
    if (bitmap != null) builder.setIcon(Icon.createWithBitmap(bitmap))
    val info = builder.build()

    // Keep a long-press entry as well: a launcher that cannot pin still offers the shortcut there.
    var dynamic = false
    try {
      val kept = manager.dynamicShortcuts.filterNot { it.id == id }
      manager.dynamicShortcuts = (kept + info).take(manager.maxShortcutCountPerActivity)
      dynamic = true
    } catch (_: Throwable) {}

    var pinned = false
    if (manager.isRequestPinShortcutSupported) {
      try {
        pinned = manager.requestPinShortcut(info, null)
      } catch (_: Throwable) {}
    }
    if (!pinned && !dynamic) return failure("shortcut_unsupported")
    return Arguments.createMap().apply {
      putBoolean("ok", true)
      putBoolean("pinned", pinned)
      putBoolean("dynamic", dynamic)
    }
  }

  private fun buildIcon(iconBase64: String, iconUrl: String, fallbackColor: String, name: String): Bitmap {
    // The page normally draws the cover and the badge together. Use that finished image as is: composing it again
    // would add a second badge (and the old fallback put it in the wrong corner).
    decodeBase64(iconBase64)?.let { return it }
    val size = 256
    val result = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(result)
    canvas.drawColor(parseColor(fallbackColor, name))
    val art = download(iconUrl)
    if (art != null) {
      drawCover(canvas, art, 8f, 8f, size - 16f, size - 16f)
      drawBadge(canvas, size - 49f, size - 49f, 43f)
    } else {
      // No cover at all: the app's mark itself, still recognisable on the launcher.
      drawBadge(canvas, size / 2f, size / 2f, size * 0.34f)
    }
    return result
  }

  private fun drawCover(canvas: Canvas, art: Bitmap, left: Float, top: Float, width: Float, height: Float) {
    if (art.width <= 0 || art.height <= 0) return
    val scale = max(width / art.width, height / art.height)
    val drawWidth = art.width * scale
    val drawHeight = art.height * scale
    val bounds = RectF(left + (width - drawWidth) / 2f, top + (height - drawHeight) / 2f,
      left + (width + drawWidth) / 2f, top + (height + drawHeight) / 2f)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    canvas.save()
    canvas.clipRect(RectF(left, top, left + width, top + height))
    canvas.drawBitmap(art, null, bounds, paint)
    canvas.restore()
  }

  /** The app mark in a pale ring at an explicit centre. */
  private fun drawBadge(canvas: Canvas, centerX: Float, centerY: Float, radius: Float) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = Color.rgb(255, 252, 245)
    canvas.drawCircle(centerX, centerY, radius, paint)
    val badge = try {
      BitmapFactory.decodeResource(context.resources, R.drawable.shortcut_badge)
    } catch (_: Throwable) {
      null
    } ?: return
    val inner = radius * 2f - 12f
    val left = centerX - inner / 2f
    val top = centerY - inner / 2f
    canvas.save()
    val clip = android.graphics.Path()
    clip.addCircle(centerX, centerY, inner / 2f, android.graphics.Path.Direction.CW)
    canvas.clipPath(clip)
    canvas.drawBitmap(badge, null, RectF(left, top, left + inner, top + inner), Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
    canvas.restore()
  }

  private fun decodeBase64(value: String): Bitmap? {
    if (value.isBlank()) return null
    return try {
      val raw = if (value.startsWith("data:")) value.substringAfter(',') else value
      val bytes = Base64.decode(raw, Base64.DEFAULT)
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    } catch (_: Throwable) {
      null
    }
  }

  private fun download(address: String): Bitmap? {
    if (!address.startsWith("http://") && !address.startsWith("https://")) return null
    var connection: HttpURLConnection? = null
    return try {
      connection = URL(address).openConnection() as HttpURLConnection
      connection.connectTimeout = 6000
      connection.readTimeout = 6000
      connection.instanceFollowRedirects = true
      connection.inputStream.use { BitmapFactory.decodeStream(it) }
    } catch (_: Throwable) {
      null
    } finally {
      connection?.disconnect()
    }
  }

  private fun parseColor(value: String, name: String): Int {
    return try {
      Color.parseColor(value)
    } catch (_: Throwable) {
      val colors = intArrayOf(0xFF2FE0C2.toInt(), 0xFF54A0FF.toInt(), 0xFFFF9F43.toInt(), 0xFFEE5253.toInt(), 0xFF5F27CD.toInt(), 0xFF10AC84.toInt())
      colors[(name.hashCode() and Int.MAX_VALUE) % colors.size]
    }
  }

  private fun failure(message: String): com.facebook.react.bridge.WritableMap = Arguments.createMap().apply {
    putBoolean("ok", false)
    putString("error", message)
  }

  companion object {
    const val NAME = "XiaochaoShortcut"
  }
}
