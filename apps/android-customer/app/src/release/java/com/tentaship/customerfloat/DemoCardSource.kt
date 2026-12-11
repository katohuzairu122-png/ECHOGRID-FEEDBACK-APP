package com.tentaship.customerfloat

internal class DemoCardSource : CardSource {
    override fun read(offset: Int, qr: Boolean, scope: String?, done: (CardPage?) -> Unit) = done(null)
    override fun close() = Unit
    companion object { const val available = false; const val scope = "" }
}
