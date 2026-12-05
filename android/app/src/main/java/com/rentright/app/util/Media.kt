package com.rentright.app.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.provider.OpenableColumns
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

/** A file the user chose, ready to upload. Images are re-encoded as JPEG so phone photos stay under the upload limit. */
class Picked(val bytes: ByteArray, val mime: String, val name: String) {
    val isImage get() = mime.startsWith("image/")
}

class MediaException(message: String) : Exception(message)

object Media {
    private const val MAX_EDGE = 2400
    private val PDF_MAGIC = byteArrayOf(0x25, 0x50, 0x44, 0x46)

    suspend fun read(ctx: Context, uri: Uri, maxBytes: Long): Picked = withContext(Dispatchers.IO) {
        val raw = ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: throw MediaException("Couldn't open that file.")
        if (raw.isEmpty()) throw MediaException("That file is empty.")
        val name = displayName(ctx, uri) ?: "notice"
        val isPdf = raw.size >= 4 && raw.copyOfRange(0, 4).contentEquals(PDF_MAGIC)
        val picked = if (isPdf) Picked(raw, "application/pdf", name.ensureSuffix(".pdf")) else normaliseImage(raw, name)
        if (picked.bytes.size > maxBytes) throw MediaException("That file is larger than the ${maxBytes / (1024 * 1024)} MB limit. Try a smaller PDF or a photo instead.")
        picked
    }

    /** Decode, apply EXIF rotation, cap the longest edge and re-encode. Fails clearly if the bytes are not an image. */
    fun normaliseImage(raw: ByteArray, name: String): Picked {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw MediaException("Upload a PDF or a photo (JPEG, PNG or WebP).")
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_EDGE) sample *= 2
        val decoded = BitmapFactory.decodeByteArray(raw, 0, raw.size, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: throw MediaException("That image couldn't be read.")
        val rotated = rotate(decoded, orientation(raw))
        val scaled = scaleDown(rotated)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 88, out)
        val base = name.substringBeforeLast('.', name)
        return Picked(out.toByteArray(), "image/jpeg", "$base.jpg")
    }

    fun decode(bytes: ByteArray): Bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: throw MediaException("That image couldn't be read.")

    /** On-device OCR. Only the recognised text is sent to the server (the photo itself is uploaded separately for safekeeping). */
    suspend fun recognise(bitmap: Bitmap): String {
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
            return recognizer.process(InputImage.fromBitmap(bitmap, 0)).await().text
        } finally {
            recognizer.close()
        }
    }

    private fun orientation(raw: ByteArray): Int = runCatching {
        ExifInterface(ByteArrayInputStream(raw)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

    private fun rotate(b: Bitmap, orientation: Int): Bitmap {
        val m = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
            else -> return b
        }
        return Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
    }

    private fun scaleDown(b: Bitmap): Bitmap {
        val longest = maxOf(b.width, b.height)
        if (longest <= MAX_EDGE) return b
        val f = MAX_EDGE.toFloat() / longest
        return Bitmap.createScaledBitmap(b, (b.width * f).toInt().coerceAtLeast(1), (b.height * f).toInt().coerceAtLeast(1), true)
    }

    private fun displayName(ctx: Context, uri: Uri): String? = runCatching {
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
    }.getOrNull()

    private fun String.ensureSuffix(s: String) = if (endsWith(s, ignoreCase = true)) this else "$this$s"
}
