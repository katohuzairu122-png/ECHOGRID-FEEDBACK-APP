package com.tentaship.customerfloat

import java.time.Instant

internal class DemoCardSource : CardSource {
    override fun read(qr: Boolean, scope: String?, done: (CardRead?) -> Unit) {
        done(CardRead(Companion.scope,
            if (qr) CustomerQr("DEMO ONLY — NOT A TENTASHIP CREDENTIAL", Instant.now().plusSeconds(15)) else null))
    }
    override fun close() = Unit
    companion object {
        const val available = true
        val scope = "d".repeat(64)
    }
}
