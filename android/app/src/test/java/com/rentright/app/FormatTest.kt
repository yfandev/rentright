package com.rentright.app

import com.rentright.app.util.Format
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FormatTest {
    @Test fun centsAreFormattedExactly() {
        assertEquals("$2,500.00", Format.cents(250000))
        assertEquals("$1,234.56", Format.cents(123456))
        assertEquals("$0.05", Format.cents(5))
        assertEquals("-$12.30", Format.cents(-1230))
        assertEquals("$1,000,000.00", Format.cents(100000000))
    }

    @Test fun missingMoneyIsNotZero() {
        assertEquals("-", Format.cents(null))
        assertEquals("-", Format.bps(null))
        assertEquals("-", Format.date(null))
        assertEquals("-", Format.date(""))
    }

    @Test fun basisPointsAsPercent() {
        assertEquals("5.00%", Format.bps(500))
        assertEquals("1.60%", Format.bps(160))
        assertEquals("0.05%", Format.bps(5))
        assertEquals("10.25%", Format.bps(1025))
    }

    @Test fun datesAreReadableAndTolerant() {
        assertEquals("March 1, 2027", Format.date("2027-03-01"))
        assertEquals("March 1, 2027", Format.date("2027-03-01T10:00:00Z"))
        assertEquals("not a date", Format.date("not a date"))
    }

    @Test fun moneyHint() {
        assertTrue(Format.looksLikeMoney("2500"))
        assertTrue(Format.looksLikeMoney("$2,500.50"))
        assertFalse(Format.looksLikeMoney("twenty"))
        assertFalse(Format.looksLikeMoney("2,50"))
    }

    @Test fun filenamesAreSafe() {
        assertEquals("a_b_c.pdf", Format.safeFilename("a/b\\c.pdf"))
        assertEquals("rentright-letter", Format.safeFilename(""))
    }
}
