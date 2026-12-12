package com.tentaship.customerfloat

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import java.time.Instant

internal fun makeCustomerQr(value: String): Bitmap {
    val size = 480
    val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, size, size)
    val pixels = IntArray(size * size) { i -> if (matrix[i % size, i / size]) Color.BLACK else Color.WHITE }
    return Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
}

internal fun qrDisplayTime(qr: CustomerQr): Long =
    (qr.expiresAt.toEpochMilli() - Instant.now().toEpochMilli()).coerceIn(0L, 15_000L)
