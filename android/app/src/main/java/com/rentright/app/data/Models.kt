package com.rentright.app.data

import org.json.JSONObject

enum class ResultStatus(val wire: String) {
    Supported("supported"), NeedsInfo("needs_info"), PotentialIssue("potential_issue");

    companion object {
        fun from(s: String?) = entries.firstOrNull { it.wire == s } ?: NeedsInfo
    }
}

data class AnalysisSummary(
    val id: String,
    val title: String,
    val status: String,
    val resultStatus: String?,
    val resultLabel: String?,
    val currentRentCents: Long?,
    val proposedRentCents: Long?,
    val percentBps: Long?,
    val documents: Int,
    val letters: Int,
    val createdAt: String?,
) {
    companion object {
        fun from(o: JSONObject) = AnalysisSummary(
            id = o.str("id") ?: "", title = o.str("title") ?: "Rent increase", status = o.str("status") ?: "",
            resultStatus = o.str("resultStatus"), resultLabel = o.str("resultLabel"),
            currentRentCents = o.long("currentRentCents"), proposedRentCents = o.long("proposedRentCents"), percentBps = o.long("percentBps"),
            documents = (o.long("documents") ?: 0).toInt(), letters = (o.long("letters") ?: 0).toInt(), createdAt = o.str("createdAt"),
        )
    }
}

data class Check(val id: String, val title: String, val result: String, val detail: String, val blocking: Boolean) {
    companion object {
        fun from(o: JSONObject) = Check(o.str("id") ?: "", o.str("title") ?: "", o.str("result") ?: "info", o.str("detail") ?: "", o.bool("blocking"))
    }
}

data class CalcRow(val label: String, val value: String, val note: String?)

data class Evidence(
    val ruleId: String, val title: String, val sourceUrl: String, val sourceTitle: String, val publisher: String?,
    val retrievedAt: String?, val retrieval: String, val passage: String?, val passageKind: String, val note: String?,
) {
    companion object {
        fun from(o: JSONObject) = Evidence(
            o.str("ruleId") ?: "", o.str("title") ?: "", o.str("sourceUrl") ?: "", o.str("sourceTitle") ?: "", o.str("publisher"),
            o.str("retrievedAt"), o.str("retrieval") ?: "reference", o.str("passage"), o.str("passageKind") ?: "paraphrase", o.str("note"),
        )
    }
}

data class Charge(val description: String, val amountCents: Long?)

data class Increase(
    val currentRentCents: Long?, val proposedRentCents: Long?, val increaseCents: Long?, val percentBps: Long?,
    val noticeDate: String?, val effectiveDate: String?, val lastIncreaseDate: String?,
    val address: String?, val landlordName: String?, val tenantName: String?,
    val reasons: List<String>, val charges: List<Charge>,
)

data class ResearchInfo(val liveRules: Int, val totalRules: Int, val offlineFallback: Boolean, val retrievedAt: String?)

data class Report(
    val status: ResultStatus,
    val statusLabel: String,
    val summary: String,
    val increase: Increase,
    val coverageLevel: String,
    val coverageBasis: List<String>,
    val coverageConflicts: List<String>,
    val calcRows: List<CalcRow>,
    val rateNote: String?,
    val hypotheticalCalc: Boolean,
    val checksOut: List<Check>,
    val needsChecking: List<Check>,
    val notes: List<Check>,
    val evidence: List<Evidence>,
    val askLandlord: List<String>,
    val nextAction: String,
    val disclaimer: String,
    val research: ResearchInfo?,
    val warnings: List<String>,
) {
    companion object {
        fun from(o: JSONObject): Report {
            val inc = o.obj("increase") ?: JSONObject()
            val calc = o.obj("calculation") ?: JSONObject()
            val rs = o.obj("research")
            return Report(
                status = ResultStatus.from(o.str("status")),
                statusLabel = o.str("statusLabel") ?: "Needs more information",
                summary = o.str("summary") ?: "",
                increase = Increase(
                    inc.long("currentRentCents"), inc.long("proposedRentCents"), inc.long("increaseCents"), inc.long("percentBps"),
                    inc.str("noticeDate"), inc.str("effectiveDate"), inc.str("lastIncreaseDate"),
                    inc.str("address"), inc.str("landlordName"), inc.str("tenantName"),
                    inc.strings("reasons"), inc.list("additionalCharges") { Charge(it.str("description") ?: "", it.long("amountCents")) },
                ),
                coverageLevel = o.obj("coverage")?.str("level") ?: "unknown",
                coverageBasis = o.obj("coverage")?.strings("basis") ?: emptyList(),
                coverageConflicts = o.obj("coverage")?.strings("conflicts") ?: emptyList(),
                calcRows = calc.list("rows") { CalcRow(it.str("label") ?: "", it.str("value") ?: "", it.str("note")) },
                rateNote = calc.str("rateRetrieval")?.takeIf { it != "live" }?.let {
                    "Percentages come from the Rent Board's published table (${if (it == "snapshot") "bundled snapshot" else it})" +
                        (calc.str("rateRetrievedAt")?.let { d -> ", as of $d" } ?: "") + "."
                },
                hypotheticalCalc = calc.bool("hypothetical"),
                checksOut = o.list("checksOut", Check::from),
                needsChecking = o.list("needsChecking", Check::from),
                notes = o.list("notes", Check::from),
                evidence = o.list("evidence", Evidence::from),
                askLandlord = o.strings("askLandlord"),
                nextAction = o.str("nextAction") ?: "",
                disclaimer = o.str("disclaimer") ?: "",
                research = rs?.let { ResearchInfo((it.long("liveRules") ?: 0).toInt(), (it.long("totalRules") ?: 0).toInt(), it.bool("offlineFallback"), it.str("retrievedAt")) },
                warnings = o.strings("warnings"),
            )
        }
    }
}

data class Letter(val id: String, val analysisId: String, val body: String, val generatedBy: String, val saved: Boolean, val updatedAt: String?) {
    companion object {
        fun from(o: JSONObject) = Letter(o.str("id") ?: "", o.str("analysisId") ?: "", o.str("body") ?: "", o.str("generatedBy") ?: "template", o.bool("saved"), o.str("updatedAt"))
    }
}

data class DocumentInfo(val id: String, val filename: String, val mimeType: String)

/** Field values shown on the review screen. Keys match the server's field names. */
data class ReviewData(
    val fields: Map<String, String>,
    val provenance: Map<String, String>,
    val reasons: List<String>,
    val charges: List<Pair<String, String>>,
    val bankedReferenced: Boolean,
    val conflicts: List<String>,
    val notes: List<String>,
    val missing: List<String>,
    val method: String?,
) {
    companion object {
        val SCALARS = listOf(
            "landlordName", "tenantName", "address", "zip", "currentRent", "proposedRent", "increaseAmount", "increasePercent",
            "noticeDate", "effectiveDate", "lastIncreaseDate", "tenancyStartDate", "buildYear", "unitType", "rentControlled",
            "deliveryMethod", "bankedPercent", "exemptionClaimed",
        )

        fun fromFields(
            f: JSONObject, provenance: JSONObject?, conflicts: List<String>, notes: List<String>, missing: List<String>, method: String?,
        ): ReviewData {
            val map = LinkedHashMap<String, String>()
            for (k in SCALARS) f.str(k)?.takeIf { it.isNotBlank() }?.let { map[k] = it }
            val prov = LinkedHashMap<String, String>()
            provenance?.keys()?.forEach { k -> provenance.str(k)?.let { prov[k] = it } }
            val charges = f.list("additionalCharges") { (it.str("description") ?: "") to (it.str("amount") ?: "") }
            return ReviewData(map, prov, f.strings("reasons"), charges, f.bool("bankedReferenced"), conflicts, notes, missing, method)
        }
    }
}

/** A saved analysis, with the pieces the review/report/letter screens need. */
data class AnalysisDetail(
    val id: String,
    val title: String,
    val status: String,
    val inputs: JSONObject,
    val extractedFields: JSONObject?,
    val extractionNotes: List<String>,
    val extractionMissing: List<String>,
    val extractionMethod: String?,
    val confirmedFields: JSONObject?,
    val confirmedProvenance: JSONObject?,
    val report: Report?,
    val documents: List<DocumentInfo>,
    val letters: List<Letter>,
) {
    companion object {
        fun from(o: JSONObject): AnalysisDetail {
            val ex = o.obj("extracted")
            val conf = o.obj("confirmed")
            return AnalysisDetail(
                id = o.str("id") ?: "", title = o.str("title") ?: "Rent increase", status = o.str("status") ?: "",
                inputs = o.obj("inputs") ?: JSONObject(),
                extractedFields = ex?.obj("fields"), extractionNotes = ex?.strings("notes") ?: emptyList(),
                extractionMissing = ex?.strings("missingInformation") ?: emptyList(), extractionMethod = ex?.str("method"),
                confirmedFields = conf?.obj("fields"), confirmedProvenance = conf?.obj("provenance"),
                report = o.obj("report")?.takeIf { it.has("status") }?.let(Report::from),
                documents = o.list("documents") { DocumentInfo(it.str("id") ?: "", it.str("filename") ?: "notice", it.str("mimeType") ?: "") },
                letters = o.list("letters", Letter::from),
            )
        }
    }
}

/** The fictional landlord notice offered on the sign-in screen, as served by GET /api/demo. */
data class DemoInfo(val banner: String, val noticeText: String, val lastIncreaseDate: String) {
    companion object {
        fun from(o: JSONObject) = DemoInfo(o.str("banner") ?: "", o.str("noticeText") ?: "", o.str("lastIncreaseDate") ?: "")
    }
}

/** Result of POST /api/demo/run: a full report and a template letter. Never saved. */
data class DemoResult(
    val report: Report,
    val extractionMethod: String,
    val extractionNotes: List<String>,
    val letterBody: String,
    val rentControlled: String,
) {
    /** Plain-language description of how the notice text was read, shown above the report. */
    val readWith: String
        get() = when (extractionMethod) {
            "openai+heuristic" -> "OpenAI plus the built-in extractor"
            "openai" -> "OpenAI"
            else -> "the built-in text extractor (OpenAI is not configured on this server, or it was unavailable)"
        }

    companion object {
        fun from(o: JSONObject): DemoResult {
            val ex = o.obj("extraction")
            return DemoResult(
                report = Report.from(o.obj("report") ?: JSONObject()),
                extractionMethod = ex?.str("method") ?: "heuristic",
                extractionNotes = ex?.strings("notes") ?: emptyList(),
                letterBody = o.obj("letter")?.str("body") ?: "",
                rentControlled = o.str("rentControlled") ?: "unknown",
            )
        }
    }
}
