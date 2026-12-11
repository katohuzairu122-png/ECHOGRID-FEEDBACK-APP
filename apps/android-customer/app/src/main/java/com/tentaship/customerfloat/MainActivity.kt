package com.tentaship.customerfloat

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

private const val READY = "/loyalty/floating-card/ready"

class MainActivity : Activity() {
    private var login: WebView? = null
    private var source: SessionCardSource? = null
    private lateinit var layout: LinearLayout
    private lateinit var status: TextView
    private var foreground = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        showHome()
    }

    override fun onResume() { super.onResume(); foreground = true }
    override fun onPause() { foreground = false; source?.close(); super.onPause() }
    override fun onDestroy() { source?.close(); destroyLogin(); super.onDestroy() }

    private fun showHome() {
        destroyLogin()
        layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(20.dp(this@MainActivity), 28.dp(this@MainActivity), 20.dp(this@MainActivity), 20.dp(this@MainActivity))
        }
        layout.addView(TextView(this).apply { setText(R.string.title); textSize = 26f })
        layout.addView(TextView(this).apply { setText(R.string.description); textSize = 16f })
        status = TextView(this).apply { accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE }
        layout.addView(status)
        button(R.string.enable) { enable(false) }
        button(R.string.stop) { stopCard() }
        button(R.string.disconnect) {
            stopCard()
            source?.close()
            CookieManager.getInstance().removeAllCookies { CookieManager.getInstance().flush() }
            status.setText(R.string.signed_out)
        }
        if (DemoCardSource.available) {
            layout.addView(Button(this).apply { text = "Start synthetic demo"; setOnClickListener { enable(true) } })
        }
        setContentView(layout)
    }

    private fun button(label: Int, action: () -> Unit) {
        layout.addView(Button(this).apply { setText(label); setOnClickListener { action() } })
    }

    private fun stopCard() { stopService(Intent(this, FloatingCardService::class.java)) }

    private fun enable(demo: Boolean) {
        if (!Settings.canDrawOverlays(this)) {
            status.setText(R.string.permission_needed)
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            return
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            status.setText(R.string.notification_needed)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
            return
        }
        stopCard()
        val nonce = newNonce()
        if (demo && DemoCardSource.available) {
            startCard(nonce, DemoCardSource.scope, true)
            return
        }
        status.setText(R.string.loading)
        source?.close()
        source = SessionCardSource(applicationContext, nonce).also { reader ->
            reader.read(0, false, null) { page ->
                if (!foreground || isFinishing) return@read
                if (page == null) showLogin() else startCard(nonce, page.scope, false)
            }
        }
    }

    private fun startCard(nonce: String, scope: String, demo: Boolean) {
        if (!foreground || !Settings.canDrawOverlays(this)) return
        runCatching {
            startForegroundService(Intent(this, FloatingCardService::class.java)
                .putExtra("nonce", nonce).putExtra("scope", scope).putExtra("demo", demo))
        }.onSuccess { status.setText(R.string.notification_body) }
            .onFailure { status.setText(R.string.screen_unavailable) }
    }

    private fun showLogin() {
        // This is first-party login only; no JavaScript interface, password access or cookie extraction.
        login = WebView(this).apply {
            secureWebView(this)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    !isFirstParty(request.url)
                override fun onPageFinished(view: WebView, url: String) {
                    val uri = Uri.parse(url)
                    if (!isFirstParty(uri)) { showHome(); return }
                    if (uri.path == READY) {
                        showHome()
                        status.text = getString(R.string.enable)
                    }
                }
            }
            setContentView(this)
            loadUrl(officialOrigin.buildUpon().path("/loyalty/login").appendQueryParameter("next", READY).toString())
        }
    }

    private fun destroyLogin() {
        login?.let { view ->
            (view.parent as? android.view.ViewGroup)?.removeView(view)
            view.stopLoading()
            view.destroy()
        }
        login = null
    }
}
