package com.xiaochao.bawang

import android.content.Intent

/**
 * A game route delivered by the launcher, a home-screen shortcut or an App Link. The activity may receive it before
 * React has mounted, so it is kept here until the launch module picks it up (or emits it once a listener exists).
 */
object XiaochaoLaunch {
  private var pending: String? = null
  private var listener: ((String) -> Unit)? = null

  /** `xiaochao://open?route=...` plus verified `https://bawanggame.asia/#/play/...` links. */
  fun routeFrom(intent: Intent?): String? {
    if (intent?.action != Intent.ACTION_VIEW) return null
    val data = intent.data ?: return null
    val raw = when {
      data.scheme.equals("xiaochao", ignoreCase = true) -> data.getQueryParameter("route")
      // encodedFragment keeps the route's own percent-encoding; getFragment() would decode `%26`/`%3D` into the
      // separators of the play route's query string, truncating a SWF address or a game name.
      data.scheme.equals("https", ignoreCase = true) && data.host.equals("bawanggame.asia", ignoreCase = true) -> data.encodedFragment
      else -> null
    }
    return normalize(raw)
  }

  /** Only a game route is accepted; an unrelated link must not be turned into a page inside the app. */
  fun normalize(raw: String?): String? {
    var value = raw?.trim().orEmpty()
    if (value.startsWith("#")) value = value.substring(1)
    if (!value.startsWith("/play/")) return null
    return value
  }

  @Synchronized
  fun deliver(route: String?) {
    val value = normalize(route) ?: return
    pending = value
    // A running bridge receives the event now; keeping it pending would replay this launch after a later JS reload.
    val handler = listener
    if (handler != null) pending = null
    handler?.invoke(value)
  }

  @Synchronized
  fun consume(): String? {
    val value = pending
    pending = null
    return value
  }

  @Synchronized
  fun listen(handler: (String) -> Unit) {
    listener = handler
    // Emitted if the module mounted after the intent arrived; getLaunchRoute() also consumes the same pending route.
    pending?.let(handler)
  }

  @Synchronized
  fun unlisten() {
    listener = null
  }
}
