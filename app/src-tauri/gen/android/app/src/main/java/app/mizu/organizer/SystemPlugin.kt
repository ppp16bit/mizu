package app.mizu.organizer

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.core.view.WindowCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@InvokeArg
class Link {
  lateinit var url: String
}

@InvokeArg
class Bars {
  var dark = false
}

/** Answers `android.rs`, which checks the arguments first. */
@TauriPlugin
class SystemPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun openLink(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(invoke.parseArgs(Link::class.java).url))
    try {
      activity.startActivity(intent.addCategory(Intent.CATEGORY_BROWSABLE))
      invoke.resolve()
    } catch (error: ActivityNotFoundException) {
      invoke.reject("no app opens this address", error)
    }
  }

  @Command
  fun paintBars(invoke: Invoke) {
    val light = !invoke.parseArgs(Bars::class.java).dark
    activity.runOnUiThread {
      val window = activity.window
      WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = light
        isAppearanceLightNavigationBars = light
      }
      invoke.resolve()
    }
  }

  @Command
  fun leave(invoke: Invoke) {
    activity.moveTaskToBack(true)
    invoke.resolve()
  }
}
