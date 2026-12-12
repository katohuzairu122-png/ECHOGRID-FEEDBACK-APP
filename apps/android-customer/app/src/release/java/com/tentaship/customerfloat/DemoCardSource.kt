package com.tentaship.customerfloat

internal class DemoCardSource : CardSource {
    override fun read(qr: Boolean, scope: String?, done: (CardRead?) -> Unit) = done(null)
    override fun close() = Unit
    companion object { const val available = false; const val scope = "" }
}
