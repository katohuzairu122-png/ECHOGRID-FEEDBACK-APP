package com.tentaship.customerfloat

import java.time.Instant

internal class DemoCardSource : CardSource {
    override fun read(offset: Int, qr: Boolean, scope: String?, done: (CardPage?) -> Unit) {
        val businesses = listOf(Business("demo-cafe", "Demo Coffee House", 120, 1),
            Business("demo-market", "Demo Garden Market", 28, 0))
        done(CardPage(Companion.scope, businesses, null,
            if (qr) CustomerQr("DEMO ONLY — NOT A TENTASHIP CREDENTIAL", Instant.now().plusSeconds(15)) else null))
    }
    override fun close() = Unit
    companion object {
        const val available = true
        val scope = "d".repeat(64)
    }
}
