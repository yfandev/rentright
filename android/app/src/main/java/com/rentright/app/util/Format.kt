package com.rentright.app.util

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

object Format {
    /** 123456 -> "$1,234.56". Null stays "-" so a missing value is never shown as $0.00. */
    fun cents(c: Long?): String {
        if (c == null) return "-"
        val abs = Math.abs(c)
        val s = String.format(Locale.US, "%,d.%02d", abs / 100, abs % 100)
        return (if (c < 0) "-$" else "$") + s
    }

    /** 300 basis points -> "3.00%". */
    fun bps(b: Long?): String = if (b == null) "-" else String.format(Locale.US, "%d.%02d%%", b / 100, Math.abs(b % 100))

    private val longDate = DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.US)

    /** "2026-03-01" -> "March 1, 2026"; anything else is returned unchanged. */
    fun date(iso: String?): String {
        if (iso.isNullOrBlank()) return "-"
        return runCatching { LocalDate.parse(iso.take(10)).format(longDate) }.getOrDefault(iso)
    }

    fun dateTime(iso: String?): String {
        if (iso.isNullOrBlank()) return "-"
        return runCatching {
            Instant.parse(iso).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(Locale.US))
        }.getOrDefault(iso)
    }

    /** True for strings the server will accept as money ("1,850", "$1850.50"). Used for light client-side hints only; the server validates. */
    fun looksLikeMoney(s: String): Boolean = Regex("""^\$?\s*\d{1,3}(,?\d{3})*(\.\d{1,2})?$""").matches(s.trim())

    fun safeFilename(name: String): String = name.replace(Regex("""[^\w.\- ]"""), "_").take(80).ifBlank { "rentright-letter" }
}
