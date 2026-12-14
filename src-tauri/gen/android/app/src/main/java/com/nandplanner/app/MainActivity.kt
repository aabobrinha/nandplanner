package com.nandplanner.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      private var inFlight = false

      override fun handleOnBackPressed() {
        if (inFlight) return
        inFlight = true
        webView.evaluateJavascript("window.dispatchEvent(new Event('nandplanner:android-back', { cancelable: true }))") { result ->
          inFlight = false
          if (result != "false" && !isFinishing && !isDestroyed) {
            isEnabled = false
            try { onBackPressedDispatcher.onBackPressed() }
            finally { isEnabled = true }
          }
        }
      }
    })
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // O app não desenha embaixo da barra de status/navegação, e o teclado encolhe a área (campos de texto ficam visíveis).
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { v, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
  }

  fun consumeAgendaTarget(account: String): String? {
    val launch = intent ?: return null
    if (launch.action != OPEN_AGENDA) return null
    launch.action = null
    val parts = launch.data?.pathSegments ?: return null
    return parts.getOrNull(1)?.takeIf { parts.firstOrNull() == account }
  }
}
