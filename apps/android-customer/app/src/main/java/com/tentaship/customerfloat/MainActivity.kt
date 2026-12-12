package com.tentaship.customerfloat

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.provider.Settings
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ImageView
import android.widget.TextView

private const val READY = "/loyalty/floating-card/ready"

class MainActivity : Activity() {
    private var login: WebView? = null
    private var source: CardSource? = null
    private lateinit var layout: LinearLayout
    private lateinit var status: TextView
    private var foreground = false
    private var standalone = false
    private var demoStandalone = false
    private var cardImage: ImageView? = null
    private var revealButton: Button? = null
    private val ui = Handler(Looper.getMainLooper())
    private val expireQr = Runnable { clearQr() }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (intent.action == OPEN_CARD) showStandalone() else showHome()
    }

    override fun onResume() { super.onResume(); foreground = true }
    override fun onPause() {
        foreground = false
        source?.close()
        clearQr()
        super.onPause()
    }

    override fun onDestroy() { source?.close(); clearQr(); destroyLogin(); super.onDestroy() }

    private fun makeLayout() {
        layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(20.dp(this@MainActivity), 28.dp(this@MainActivity), 20.dp(this@MainActivity), 20.dp(this@MainActivity))
        }
        layout.addView(TextView(this).apply { setText(R.string.title); textSize = 26f })
        status = TextView(this).apply { accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE }
    }

    private fun showHome() {
        destroyLogin()
        clearQr()
        standalone = false
        demoStandalone = false
        makeLayout()
        layout.addView(TextView(this).apply { setText(R.string.description); textSize = 16f })
        layout.addView(status)
        button(R.string.open_card) { showStandalone() }
        if (getSystemService(ShortcutManager::class.java).isRequestPinShortcutSupported) {
            button(R.string.pin_card) { pinCard() }
        }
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
            layout.addView(Button(this).apply { text = "Open synthetic standalone card"; setOnClickListener { showStandalone(true) } })
        }
        setContentView(android.widget.ScrollView(this).apply { addView(layout) })
    }

    private fun pinCard() {
        val shortcut = ShortcutInfo.Builder(this, "customer-qr")
            .setShortLabel(getString(R.string.shortcut_label))
            .setLongLabel(getString(R.string.open_card))
            .setIcon(Icon.createWithResource(this, R.drawable.tentaship_mark))
            .setIntent(Intent(this, MainActivity::class.java).setAction(OPEN_CARD))
            .build()
        val requested = runCatching { getSystemService(ShortcutManager::class.java).requestPinShortcut(shortcut, null) }
            .getOrDefault(false)
        if (!requested) status.setText(R.string.shortcut_unavailable)
    }

    private fun showStandalone(demo: Boolean = false) {
        source?.close()
        destroyLogin()
        clearQr()
        standalone = true
        demoStandalone = demo && DemoCardSource.available
        makeLayout()
        layout.addView(status)
        val edge = minOf(300.dp(this), (resources.displayMetrics.widthPixels - 48.dp(this)).coerceAtLeast(56.dp(this)))
        cardImage = ImageView(this).apply {
            visibility = android.view.View.GONE
            contentDescription = getString(R.string.qr_label)
        }.also { image ->
            layout.addView(image, LinearLayout.LayoutParams(edge, edge).also { it.gravity = Gravity.CENTER })
        }
        revealButton = Button(this).apply {
            setText(R.string.show_qr)
            filterTouchesWhenObscured = true
            setOnClickListener {
                if (cardImage?.visibility == android.view.View.VISIBLE) clearQr() else revealStandalone()
            }
        }.also { layout.addView(it) }
        setContentView(android.widget.ScrollView(this).apply { addView(layout) })
    }

    private fun revealStandalone() {
        if (!foreground || !standalone || getSystemService(android.app.KeyguardManager::class.java).isKeyguardLocked) return
        status.setText(R.string.loading)
        revealButton?.isEnabled = false
        source?.close()
        val reader: CardSource = if (demoStandalone) DemoCardSource() else SessionCardSource(applicationContext)
        source = reader
        reader.read(false, null) bind@{ initial ->
            if (!foreground || !standalone || source !== reader) return@bind
            if (initial == null) {
                showLogin()
                return@bind
            }
            reader.read(true, initial.scope) reveal@{ data ->
                if (!foreground || !standalone || source !== reader) return@reveal
                val qr = data?.qr
                val bitmap = qr?.let { runCatching { makeCustomerQr(it.value) }.getOrNull() }
                val duration = qr?.let(::qrDisplayTime) ?: 0L
                revealButton?.isEnabled = true
                if (bitmap == null || duration == 0L) {
                    status.setText(R.string.qr_unavailable)
                    return@reveal
                }
                status.text = ""
                cardImage?.setImageBitmap(bitmap)
                cardImage?.visibility = android.view.View.VISIBLE
                revealButton?.setText(R.string.hide_qr)
                ui.postDelayed(expireQr, duration)
            }
        }
    }

    private fun clearQr() {
        ui.removeCallbacks(expireQr)
        cardImage?.setImageDrawable(null)
        cardImage?.visibility = android.view.View.GONE
        revealButton?.setText(R.string.show_qr)
        revealButton?.isEnabled = true
        if (standalone && ::status.isInitialized) status.text = ""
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
            reader.read(false, null) { page ->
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
                        if (standalone) showStandalone() else {
                            showHome()
                            status.text = getString(R.string.enable)
                        }
                    }
                }
            }
            setContentView(this)
            loadUrl(officialOrigin.buildUpon().path("/loyalty/login").appendQueryParameter("next", READY).toString())
        }
    }

    private companion object {
        const val OPEN_CARD = "com.tentaship.customerfloat.OPEN_CARD"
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
