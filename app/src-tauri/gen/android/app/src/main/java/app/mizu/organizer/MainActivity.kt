package app.mizu.organizer

import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import androidx.core.view.updatePadding

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content), ::makeRoom)
  }

  // Without the focus, the page takes the app for one in the background until the first touch.
  override fun onWebViewCreate(webView: WebView) {
    webView.post { webView.requestFocus() }
  }

  // The webview draws under the keyboard, which would cover the end of a form. Shrink it instead.
  private fun makeRoom(content: View, insets: WindowInsetsCompat): WindowInsetsCompat {
    val keyboard = insets.getInsets(Type.ime())
    content.updatePadding(bottom = keyboard.bottom)
    if (keyboard.bottom == 0) {
      return insets
    }
    val bars = insets.getInsets(Type.systemBars())
    return WindowInsetsCompat.Builder(insets)
      .setInsets(Type.ime(), Insets.NONE)
      .setInsets(Type.systemBars(), Insets.of(bars.left, bars.top, bars.right, 0))
      .build()
  }
}
