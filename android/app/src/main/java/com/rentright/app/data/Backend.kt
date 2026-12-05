package com.rentright.app.data

import org.json.JSONArray
import org.json.JSONObject

data class UploadResult(
    val document: DocumentInfo,
    val review: ReviewData,
    val needsClientOcr: Boolean,
    val notNotice: Boolean,
)

data class ServerConfig(val googleEnabled: Boolean, val openaiConfigured: Boolean, val contextDevConfigured: Boolean, val paymentsEnabled: Boolean, val maxUploadBytes: Long)

/** Every call the app makes, one function per server endpoint. */
class Backend(val api: ApiClient, private val tokens: TokenStore) {

    val isSignedIn: Boolean get() = tokens.token != null

    suspend fun config(): ServerConfig {
        val o = api.get("/api/config")
        return ServerConfig(
            googleEnabled = o.obj("providers")?.bool("google") ?: false,
            openaiConfigured = o.obj("sponsors")?.obj("openai")?.bool("configured") ?: false,
            contextDevConfigured = o.obj("sponsors")?.obj("contextDev")?.bool("configured") ?: false,
            paymentsEnabled = o.obj("billing")?.bool("enabled") ?: false,
            maxUploadBytes = o.long("maxUploadBytes") ?: (5L * 1024 * 1024),
        )
    }

    // ---- auth ----
    suspend fun signUp(email: String, password: String) = authenticate("/api/auth/signup", email, password)
    suspend fun signIn(email: String, password: String) = authenticate("/api/auth/signin", email, password)

    private suspend fun authenticate(path: String, email: String, password: String) {
        val o = api.post(path, jsonOf("email" to email.trim(), "password" to password))
        val token = o.str("token") ?: throw ApiException(500, "no_token", "The server did not return a session. Please try again.")
        tokens.token = token
    }

    /** Called with the token delivered by the Google sign-in redirect. Verified with the server before it is kept. */
    suspend fun adoptToken(token: String) {
        val previous = tokens.token
        tokens.token = token
        try {
            api.get("/api/me")
        } catch (e: ApiException) {
            tokens.token = previous
            throw e
        }
    }

    fun googleStartUrl(): String = api.baseUrl + "/api/auth/google?app=android"

    suspend fun signOut() {
        runCatching { api.post("/api/auth/signout") }
        tokens.token = null
    }

    suspend fun me(): Boolean = try { api.get("/api/me"); true } catch (e: ApiException) { if (e.status == 401) false else throw e }

    // ---- analyses ----
    suspend fun listAnalyses(): List<AnalysisSummary> = api.get("/api/analyses").list("analyses", AnalysisSummary::from)

    suspend fun createAnalysis(inputs: Map<String, String>): String {
        val o = api.post("/api/analyses", jsonOf("inputs" to JSONObject(inputs.filterValues { it.isNotBlank() })))
        return o.str("id") ?: throw ApiException(500, "bad_response", "Unexpected server response.")
    }

    suspend fun getAnalysis(id: String): AnalysisDetail = AnalysisDetail.from(api.get("/api/analyses/$id"))

    suspend fun deleteAnalysis(id: String) { api.delete("/api/analyses/$id") }

    // ---- documents / extraction ----
    suspend fun uploadDocument(analysisId: String, data: ByteArray, mime: String, filename: String): UploadResult {
        val o = api.upload("/api/analyses/$analysisId/documents", data, mime, filename)
        return parseExtraction(o, o.obj("document")?.let { DocumentInfo(it.str("id") ?: "", it.str("filename") ?: filename, it.str("mimeType") ?: mime) } ?: DocumentInfo("", filename, mime))
    }

    suspend fun submitOcrText(analysisId: String, text: String, document: DocumentInfo): UploadResult {
        val o = api.post("/api/analyses/$analysisId/extract-text", jsonOf("text" to text, "documentId" to document.id.ifBlank { null }))
        return parseExtraction(o, document)
    }

    suspend fun downloadDocument(analysisId: String, documentId: String): ByteArray = api.bytes("/api/analyses/$analysisId/documents/$documentId")

    // ---- no-account demo (nothing is stored server-side) ----
    suspend fun demoInfo(): DemoInfo = DemoInfo.from(api.get("/api/demo"))
    suspend fun demoRun(rentControlled: String): DemoResult =
        DemoResult.from(api.post("/api/demo/run", jsonOf("rentControlled" to rentControlled)))

    suspend fun downloadSampleNotice(): ByteArray = api.bytes("/samples/fictional-notice.pdf")

    private fun parseExtraction(o: JSONObject, doc: DocumentInfo): UploadResult {
        val ex = o.obj("extraction") ?: JSONObject()
        val conflicts = o.list("conflicts") { c -> "${c.str("field")}: the notice says ${c.str("notice")}, you entered ${c.str("entered")}" }
        val review = ReviewData.fromFields(
            o.obj("fields") ?: JSONObject(), o.obj("provenance"), conflicts, ex.strings("notes"), ex.strings("missingInformation"), ex.str("method"),
        )
        return UploadResult(doc, review, ex.bool("needsClientOcr"), ex.bool("notNotice"))
    }

    // ---- analyse ----
    suspend fun analyse(analysisId: String, review: ReviewData): Report {
        val body = jsonOf("fields" to fieldsJson(review), "provenance" to JSONObject(review.provenance))
        val o = api.post("/api/analyses/$analysisId/analyse", body)
        return Report.from(o.obj("report") ?: throw ApiException(500, "bad_response", "The server returned no report."))
    }

    // ---- letters ----
    suspend fun createLetter(analysisId: String, senderName: String, senderAddress: String, polish: Boolean): Pair<Letter, String?> {
        val o = api.post(
            "/api/analyses/$analysisId/letters",
            jsonOf("senderName" to senderName.ifBlank { null }, "senderAddress" to senderAddress.ifBlank { null }, "polish" to polish),
        )
        return Letter.from(o.obj("letter") ?: JSONObject()) to o.str("note")
    }

    suspend fun updateLetter(id: String, body: String, saved: Boolean? = null): Letter =
        Letter.from(api.put("/api/letters/$id", jsonOf("body" to body, "saved" to saved)).obj("letter") ?: JSONObject())

    suspend fun deleteLetter(id: String) { api.delete("/api/letters/$id") }

    suspend fun letterPdf(id: String): ByteArray = api.bytes("/api/letters/$id/pdf")

    companion object {
        /** Build the field payload the server validates. Blank values are omitted so the server reports them as missing, never as zero. */
        fun fieldsJson(r: ReviewData): JSONObject {
            val o = JSONObject()
            for ((k, v) in r.fields) if (v.isNotBlank() && v != "unknown") o.put(k, v.trim())
            if (r.reasons.isNotEmpty()) o.put("reasons", JSONArray(r.reasons.filter { it.isNotBlank() }))
            val charges = r.charges.filter { it.first.isNotBlank() }
            if (charges.isNotEmpty()) o.put("additionalCharges", JSONArray(charges.map { jsonOf("description" to it.first.trim(), "amount" to it.second.trim().ifBlank { null }) }))
            if (r.bankedReferenced) o.put("bankedReferenced", true)
            return o
        }
    }
}
