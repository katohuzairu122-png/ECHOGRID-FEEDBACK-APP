package com.tentaship.customerfloat

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import org.json.JSONTokener
import java.security.SecureRandom
import java.time.Instant

internal const val CARD_PATH = "/loyalty/floating-card/data"
internal val officialOrigin: Uri = Uri.parse(BuildConfig.WEB_ORIGIN).also {
    require(it.scheme == "https" && !it.host.isNullOrBlank() && it.encodedUserInfo == null &&
        it.encodedPath.orEmpty().isEmpty() && it.query == null && it.fragment == null)
}

internal fun isFirstParty(uri: Uri): Boolean = uri.scheme == "https" &&
    uri.host == officialOrigin.host && uri.port == officialOrigin.port && uri.encodedUserInfo == null

internal fun secureWebView(view: WebView) {
    view.settings.apply {
        javaScriptEnabled = true
        allowFileAccess = false
        allowContentAccess = false
        javaScriptCanOpenWindowsAutomatically = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        cacheMode = WebSettings.LOAD_NO_CACHE
        setSupportMultipleWindows(false)
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
}

internal data class Business(val id: String, val name: String?, val points: Long, val ready: Int)
internal data class CustomerQr(val value: String, val expiresAt: Instant)
internal data class CardPage(val scope: String, val businesses: List<Business>, val nextOffset: Int?, val qr: CustomerQr?)
internal interface CardSource {
    fun read(offset: Int, qr: Boolean, scope: String?, done: (CardPage?) -> Unit)
    fun close()
}

internal class SessionCardSource(private val context: Context, private val nonce: String = newNonce()) : CardSource {
    private val handler = Handler(Looper.getMainLooper())
    private var browser: WebView? = null
    private var timeout: Runnable? = null
    private var generation = 0L

    override fun read(offset: Int, qr: Boolean, scope: String?, done: (CardPage?) -> Unit) {
        close()
        val epoch = generation
        val url = officialOrigin.buildUpon().path(CARD_PATH)
            .appendQueryParameter("offset", offset.toString())
            .appendQueryParameter("qr", if (qr) "1" else "0").build().toString()
        val view = WebView(context)
        browser = view
        secureWebView(view)
        fun finish(page: CardPage?) {
            if (generation != epoch) return
            close()
            done(page)
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) finish(null)
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                if (request.isForMainFrame) finish(null)
            }
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                finish(null)
                return true
            }
            override fun onPageFinished(view: WebView, loadedUrl: String) {
                if (generation != epoch) return
                if (loadedUrl != url || view.url != url) { finish(null); return }
                view.evaluateJavascript("document.getElementById('floating-card')?.textContent ?? null") { encoded ->
                    finish(runCatching {
                        val content = JSONTokener(encoded).nextValue() as String
                        require(content.length <= 24_000)
                        parseCard(JSONObject(content), scope, offset, qr)
                    }.getOrNull())
                }
            }
        }
        timeout = Runnable { finish(null) }.also { handler.postDelayed(it, 9000) }
        view.loadUrl(url, buildMap {
            put("X-Tentaship-Floating-Card", "1")
            put("X-Tentaship-Card-Nonce", nonce)
            if (scope != null) put("X-Tentaship-Card-Scope", scope)
        })
    }

    override fun close() {
        generation++
        timeout?.let(handler::removeCallbacks)
        timeout = null
        val obsolete = browser
        browser = null
        obsolete?.stopLoading()
        obsolete?.destroy()
    }
}

internal fun newNonce(): String = ByteArray(16).apply { SecureRandom().nextBytes(this) }
    .joinToString("") { "%02x".format(it.toInt() and 255) }

internal fun parseCard(data: JSONObject, expectedScope: String?, offset: Int, wantsQr: Boolean): CardPage {
    val scope = data.getString("scope")
    require(scope.matches(Regex("[a-f0-9]{64}")) && (expectedScope == null || expectedScope == scope))
    val list = data.getJSONArray("businesses")
    require(list.length() <= 12)
    val businesses = (0 until list.length()).map {
        val b = list.getJSONObject(it)
        val id = b.getString("id")
        val name = if (b.isNull("name")) null else b.getString("name")
        require(id.length in 1..64 && (name?.length ?: 0) <= 300)
        Business(id, name, b.getLong("points"), b.getInt("readyRewards").also { count -> require(count >= 0) })
    }
    val next = if (data.isNull("nextOffset")) null else data.getInt("nextOffset")
    require(next == null || (businesses.isNotEmpty() && next == offset + businesses.size))
    val qr = data.optJSONObject("qr")?.let {
        require(wantsQr)
        val value = it.getString("token")
        val expiry = Instant.parse(it.getString("expiresAt"))
        require(value.length in 1..2048 && expiry.isAfter(Instant.now()))
        CustomerQr(value, expiry)
    }
    return CardPage(scope, businesses, next, qr)
}
