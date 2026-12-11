package com.tentaship.customerfloat

import android.app.AppOpsManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import java.text.NumberFormat
import java.time.Instant
import kotlin.math.abs

class FloatingCardService : Service() {
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var windows: WindowManager
    private var root: View? = null
    private var params: WindowManager.LayoutParams? = null
    private var source: CardSource? = null
    private var scope: String? = null
    private var expanded = false
    private var reading = false
    private var lifecycle = 0L
    private var offset = 0
    private var selection: String? = null
    private var page: CardPage? = null
    private var qrBitmap: Bitmap? = null
    private var qrImage: ImageView? = null
    private var x = 12
    private var y = 160
    private var registered = false
    private val expiresQr = Runnable { clearQr(); if (expanded) render() }
    private val refresh = Runnable { if (expanded) load(false) }
    private val permissionChanged = AppOpsManager.OnOpChangedListener { _, _ ->
        ui.post { if (!Settings.canDrawOverlays(this)) quit() }
    }
    private val lockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) { quit() }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP || !safeToShow()) {
            quit()
            return START_NOT_STICKY
        }
        if (source != null) return START_NOT_STICKY
        val nonce = intent?.getStringExtra("nonce")
        val binding = intent?.getStringExtra("scope")
        if (nonce == null || !nonce.matches(Regex("[0-9a-f]{32}")) ||
            binding == null || !binding.matches(Regex("[0-9a-f]{64}"))) {
            quit()
            return START_NOT_STICKY
        }
        windows = getSystemService(WindowManager::class.java)
        scope = binding
        source = if (intent?.getBooleanExtra("demo", false) == true && DemoCardSource.available) {
            DemoCardSource()
        } else SessionCardSource(applicationContext, nonce)
        try {
            publishNotification()
            val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(lockReceiver, filter, RECEIVER_NOT_EXPORTED)
            else {
                @Suppress("DEPRECATION")
                registerReceiver(lockReceiver, filter)
            }
            registered = true
            getSystemService(AppOpsManager::class.java)
                .startWatchingMode(AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW, packageName, permissionChanged)
            x = 12.dp(this)
            y = 160.dp(this)
            render()
        } catch (_: RuntimeException) {
            quit()
        }
        return START_NOT_STICKY
    }

    private fun publishNotification() {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW)
            .apply { lockscreenVisibility = Notification.VISIBILITY_SECRET; setShowBadge(false) })
        if (!manager.areNotificationsEnabled() || manager.getNotificationChannel(CHANNEL).importance == NotificationManager.IMPORTANCE_NONE) {
            throw IllegalStateException("Foreground notification disabled")
        }
        val stop = PendingIntent.getService(this, 0, Intent(this, FloatingCardService::class.java).setAction(STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_status)
            .setContentTitle(getString(R.string.app_name)).setContentText(getString(R.string.notification_body))
            .setVisibility(Notification.VISIBILITY_SECRET).setOngoing(true).setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_status),
                getString(R.string.stop), stop).build())
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        startForeground(57, builder.build())
    }

    private fun safeToShow() = Settings.canDrawOverlays(this) &&
        !getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
        getSystemService(android.os.PowerManager::class.java).isInteractive

    private fun render() {
        if (!safeToShow() || source == null) { quit(); return }
        val view = if (expanded) panel() else bubble()
        removeWindow()
        val width = if (expanded) minOf(342.dp(this), (screenWidth() - 24.dp(this)).coerceAtLeast(80.dp(this))) else 56.dp(this)
        val spec = WindowManager.LayoutParams(width, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_SECURE,
            PixelFormat.TRANSLUCENT).apply {
            gravity = Gravity.TOP or Gravity.LEFT
            x = this@FloatingCardService.x
            y = this@FloatingCardService.y
        }
        try {
            windows.addView(view, spec)
            root = view; params = spec
            view.post { if (root === view) moveTo(x, y) }
        } catch (_: RuntimeException) {
            quit()
        }
    }

    private fun background(radius: Int) = GradientDrawable().apply {
        setColor(Color.rgb(3, 24, 36))
        setStroke(1.dp(this@FloatingCardService), Color.rgb(37, 233, 176))
        cornerRadius = radius.dp(this@FloatingCardService).toFloat()
    }

    private fun bubble() = ImageButton(this).apply {
        setImageResource(R.drawable.tentaship_mark)
        background = background(28)
        minimumHeight = 56.dp(this@FloatingCardService)
        contentDescription = getString(R.string.bubble_label)
        filterTouchesWhenObscured = true
        setOnClickListener {
            expanded = true
            offset = 0
            load(false)
        }
        setOnLongClickListener { moveAlternately(); true }
        attachDrag(this)
    }

    private fun panel(): View {
        val scroll = ScrollView(this).apply {
            background = background(18)
            filterTouchesWhenObscured = true
        }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(14.dp(this@FloatingCardService), 10.dp(this@FloatingCardService), 14.dp(this@FloatingCardService), 10.dp(this@FloatingCardService))
        }
        scroll.addView(column)
        val buttons = LinearLayout(this)
        column.addView(buttons)
        buttons.addView(button(R.string.minimize) { minimize() }, LinearLayout.LayoutParams(0, -2, 1f))
        buttons.addView(button(R.string.move) { moveAlternately() }, LinearLayout.LayoutParams(0, -2, 1f))
        buttons.addView(button(R.string.close) { quit() }, LinearLayout.LayoutParams(0, -2, 1f))
        val card = page
        if (card == null) {
            column.addView(label(getString(R.string.loading)))
            return boundHeight(scroll)
        }
        if (card.businesses.isEmpty()) column.addView(label(getString(R.string.empty)))
        val chosen = card.businesses.firstOrNull { it.id == selection } ?: card.businesses.firstOrNull()
        if (chosen != null) {
            column.addView(label(chosen.name ?: getString(R.string.business), 19f))
            column.addView(label(getString(R.string.points, NumberFormat.getIntegerInstance().format(chosen.points))))
            column.addView(label(resources.getQuantityString(R.plurals.rewards, chosen.ready, chosen.ready)))
            if (qrBitmap != null) {
                val edge = minOf(196.dp(this), screenWidth() / 2)
                qrImage = ImageView(this).apply {
                    setImageBitmap(qrBitmap); contentDescription = getString(R.string.qr_label)
                }
                column.addView(qrImage, LinearLayout.LayoutParams(edge, edge).also { it.gravity = Gravity.CENTER })
                column.addView(button(R.string.hide_qr) { clearQr(); render() })
            } else column.addView(button(R.string.show_qr) { load(true) })
        }
        for (business in card.businesses) {
            if (business.id == chosen?.id) continue
            column.addView(Button(this).apply {
                text = business.name ?: getString(R.string.business)
                filterTouchesWhenObscured = true
                setOnClickListener {
                    selection = business.id
                    clearQr()
                    load(false)
                }
            })
        }
        if (offset > 0) column.addView(button(R.string.first_page) { offset = 0; selection = null; load(false) })
        card.nextOffset?.let { next ->
            column.addView(button(R.string.next_page) { offset = next; selection = null; load(false) })
        }
        return boundHeight(scroll)
    }

    private fun boundHeight(scroll: ScrollView): View {
        val frame = object : android.widget.FrameLayout(this) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                super.onMeasure(widthMeasureSpec, View.MeasureSpec.makeMeasureSpec(
                    (screenHeight() - 72.dp(this@FloatingCardService)).coerceAtLeast(120.dp(this@FloatingCardService)),
                    View.MeasureSpec.AT_MOST))
            }
        }
        frame.addView(scroll)
        return frame
    }

    private fun label(value: String, size: Float = 15f) = TextView(this).apply {
        text = value
        textSize = size
        setTextColor(Color.WHITE)
        setPadding(2.dp(this@FloatingCardService), 5.dp(this@FloatingCardService), 2.dp(this@FloatingCardService), 5.dp(this@FloatingCardService))
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }

    private fun button(id: Int, action: () -> Unit) = Button(this).apply {
        setText(id)
        isAllCaps = false
        minHeight = 48.dp(this@FloatingCardService)
        filterTouchesWhenObscured = true
        setOnClickListener { action() }
    }

    private fun load(showQr: Boolean) {
        if (!expanded || !safeToShow()) { quit(); return }
        val current = source ?: return
        if (reading) return
        reading = true
        ui.removeCallbacks(refresh)
        clearQr()
        page = null
        render()
        val epoch = ++lifecycle
        current.read(offset, showQr, scope) { data ->
            if (epoch != lifecycle || !expanded) return@read
            reading = false
            if (data == null || !safeToShow() || data.scope != scope) { quit(); return@read }
            // Never retain the raw signed payload in a rendered page or window state.
            page = data.copy(qr = null)
            if (showQr && data.qr != null) {
                qrBitmap = runCatching { makeQr(data.qr.value) }.getOrNull()
                val duration = (data.qr.expiresAt.toEpochMilli() - Instant.now().toEpochMilli()).coerceIn(0L, 15_000L)
                ui.postDelayed(expiresQr, duration)
            }
            render()
            ui.postDelayed(refresh, 20_000L)
        }
    }

    private fun makeQr(value: String): Bitmap {
        val size = 480
        val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, size, size)
        val pixels = IntArray(size * size) { i -> if (matrix[i % size, i / size]) Color.BLACK else Color.WHITE }
        return Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
    }

    private fun minimize() {
        invalidateCard()
        expanded = false
        offset = 0
        selection = null
        render()
    }

    private fun clearQr() {
        ui.removeCallbacks(expiresQr)
        qrImage?.setImageDrawable(null)
        qrImage = null
        qrBitmap = null
    }

    private fun invalidateCard() {
        lifecycle++
        reading = false
        ui.removeCallbacks(refresh)
        clearQr()
        page = null
        source?.close()
    }

    private fun attachDrag(view: View) {
        var sx = 0f
        var sy = 0f
        var ox = 0
        var oy = 0
        var dragged = false
        view.setOnTouchListener { _, event ->
            if ((event.flags and (MotionEvent.FLAG_WINDOW_IS_OBSCURED or MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED)) != 0) {
                return@setOnTouchListener true
            }
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> { sx = event.rawX; sy = event.rawY; ox = x; oy = y; dragged = false; false }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - sx
                    val dy = event.rawY - sy
                    if (dragged || abs(dx) + abs(dy) > 10.dp(this)) {
                        dragged = true
                        view.cancelLongPress()
                        view.isPressed = false
                        moveTo(ox + dx.toInt(), oy + dy.toInt())
                    }
                    dragged
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> dragged
                else -> false
            }
        }
    }

    private fun screenWidth() = resources.displayMetrics.widthPixels
    private fun screenHeight() = resources.displayMetrics.heightPixels
    private fun moveAlternately() {
        moveTo(if (x < screenWidth() / 3) screenWidth() else 0, y)
    }
    private fun moveTo(tx: Int, ty: Int) {
        val view = root ?: return
        val spec = params ?: return
        x = tx.coerceIn(0, (screenWidth() - view.width).coerceAtLeast(0))
        y = ty.coerceIn(0, (screenHeight() - view.height - 52.dp(this)).coerceAtLeast(0))
        spec.x = x
        spec.y = y
        runCatching { windows.updateViewLayout(view, spec) }.onFailure { quit() }
    }

    override fun onConfigurationChanged(config: android.content.res.Configuration) {
        super.onConfigurationChanged(config)
        if (expanded) minimize() else render()
    }

    private fun removeWindow() {
        root?.let { runCatching { windows.removeViewImmediate(it) } }
        root = null; params = null
    }

    private fun quit() {
        invalidateCard()
        removeWindow()
        stopSelf()
    }

    override fun onDestroy() {
        invalidateCard()
        removeWindow()
        if (registered) unregisterReceiver(lockReceiver)
        getSystemService(AppOpsManager::class.java).stopWatchingMode(permissionChanged)
        source = null
        scope = null
        ui.removeCallbacksAndMessages(null)
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private companion object {
        const val CHANNEL = "floating-card"
        const val STOP = "com.tentaship.customerfloat.STOP"
    }
}
