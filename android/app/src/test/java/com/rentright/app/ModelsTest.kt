package com.rentright.app

import com.rentright.app.data.AnalysisDetail
import com.rentright.app.data.Backend
import com.rentright.app.data.Report
import com.rentright.app.data.ResultStatus
import com.rentright.app.data.ReviewData
import com.rentright.app.data.obj
import com.rentright.app.data.str
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelsTest {
    /** report.json was produced by the server's real rules engine (scripts in the repo), not hand-written. */
    private fun fixture(): JSONObject =
        JSONObject(javaClass.classLoader!!.getResourceAsStream("report.json")!!.readBytes().toString(Charsets.UTF_8))

    @Test fun parsesAReportFromTheServerEngine() {
        val r = Report.from(fixture().obj("report")!!)
        assertEquals(ResultStatus.NeedsInfo, r.status)
        assertEquals("Needs more information", r.statusLabel)
        assertEquals(250000L, r.increase.currentRentCents)
        assertEquals(262500L, r.increase.proposedRentCents)
        assertEquals(12500L, r.increase.increaseCents)
        assertEquals(500L, r.increase.percentBps)
        assertEquals(1, r.increase.charges.size)
        assertEquals(7500L, r.increase.charges[0].amountCents)
        assertTrue("report must cite sources", r.evidence.isNotEmpty())
        r.evidence.forEach {
            assertTrue("every evidence item links to a source: ${it.ruleId}", it.sourceUrl.startsWith("https://"))
            assertTrue(it.passageKind == "verbatim" || it.passageKind == "paraphrase")
        }
        assertTrue(r.calcRows.isNotEmpty())
        assertTrue(r.disclaimer.isNotBlank())
        assertEquals(true, r.research?.offlineFallback)
    }

    @Test fun unknownStatusNeverBecomesAnAccusation() {
        assertEquals(ResultStatus.NeedsInfo, ResultStatus.from(null))
        assertEquals(ResultStatus.NeedsInfo, ResultStatus.from("illegal"))
        assertEquals(ResultStatus.Supported, ResultStatus.from("supported"))
        assertEquals(ResultStatus.PotentialIssue, ResultStatus.from("potential_issue"))
    }

    @Test fun reportWithoutOptionalPartsStillParses() {
        val r = Report.from(JSONObject("""{"status":"supported","statusLabel":"Supported by available evidence"}"""))
        assertEquals(ResultStatus.Supported, r.status)
        assertTrue(r.evidence.isEmpty())
        assertNull(r.research)
    }

    @Test fun analysisDetailSeparatesReportFromUnanalysed() {
        val fresh = AnalysisDetail.from(JSONObject("""{"id":"a1","title":"T","status":"extracted","inputs":{"currentRent":"2500"},"report":{},"documents":[],"letters":[]}"""))
        assertNull("an empty report object means not analysed", fresh.report)
        assertEquals("2500", fresh.inputs.str("currentRent"))
        val done = AnalysisDetail.from(JSONObject("""{"id":"a2","status":"analysed","report":${fixture().obj("report")},"documents":[{"id":"d","filename":"n.pdf","mimeType":"application/pdf"}],"letters":[{"id":"l","analysisId":"a2","body":"Hello","generatedBy":"template","saved":true}]}"""))
        assertEquals(ResultStatus.NeedsInfo, done.report!!.status)
        assertEquals("n.pdf", done.documents[0].filename)
        assertTrue(done.letters[0].saved)
    }

    @Test fun reviewFieldsKeepNumbersAndSkipBlanks() {
        val f = JSONObject("""{"currentRent":2500,"proposedRent":"2625.00","landlordName":"","reasons":["Market"],"additionalCharges":[{"description":"Parking","amount":"75"}],"bankedReferenced":true}""")
        val r = ReviewData.fromFields(f, JSONObject("""{"currentRent":"notice"}"""), listOf("c"), emptyList(), emptyList(), "heuristic")
        assertEquals("2500", r.fields["currentRent"])
        assertEquals("2625.00", r.fields["proposedRent"])
        assertFalse("blank values are dropped, never turned into 0", r.fields.containsKey("landlordName"))
        assertEquals("notice", r.provenance["currentRent"])
        assertEquals(listOf("Parking" to "75"), r.charges)
        assertTrue(r.bankedReferenced)
    }

    @Test fun fieldsPayloadOmitsBlankAndUnknownValues() {
        val r = ReviewData(
            fields = mapOf("currentRent" to " 2500 ", "proposedRent" to "", "rentControlled" to "unknown", "buildYear" to "1962"),
            provenance = emptyMap(), reasons = listOf("Market", " "), charges = listOf("Parking" to "75", "" to "10"),
            bankedReferenced = false, conflicts = emptyList(), notes = emptyList(), missing = emptyList(), method = null,
        )
        val o = Backend.fieldsJson(r)
        assertEquals("2500", o.getString("currentRent"))
        assertFalse(o.has("proposedRent"))
        assertFalse("'unknown' is sent as absence, not as a value", o.has("rentControlled"))
        assertEquals(1, o.getJSONArray("reasons").length())
        assertEquals(1, o.getJSONArray("additionalCharges").length())
        assertFalse(o.has("bankedReferenced"))
    }
}
