package com.rentright.app.ui

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.CreationExtras
import com.rentright.app.BuildConfig
import com.rentright.app.data.AnalysisDetail
import com.rentright.app.data.AnalysisSummary
import com.rentright.app.data.ApiClient
import com.rentright.app.data.ApiException
import com.rentright.app.data.Backend
import com.rentright.app.data.DocumentInfo
import com.rentright.app.data.Letter
import com.rentright.app.data.ReviewData
import com.rentright.app.data.SecureTokenStore
import com.rentright.app.data.ServerConfig
import com.rentright.app.data.UploadResult
import com.rentright.app.util.Media
import com.rentright.app.util.MediaException
import com.rentright.app.util.Picked
import com.rentright.app.data.DemoInfo
import com.rentright.app.data.DemoResult
import kotlinx.coroutines.launch

sealed interface Route {
    data object Home : Route
    data object New : Route
    data object History : Route
    data class Review(val id: String) : Route
    data class Report(val id: String) : Route
    data class Letters(val id: String) : Route
}

enum class Session { Checking, SignedOut, SignedIn }

/** What the renter typed on the "check a notice" screen (all optional). */
data class NewForm(
    val address: String = "", val zip: String = "", val currentRent: String = "", val proposedRent: String = "",
    val lastIncreaseDate: String = "", val buildYear: String = "", val rentControlled: String = "unknown",
) {
    fun toInputs(): Map<String, String> = buildMap {
        put("address", address); put("zip", zip); put("currentRent", currentRent); put("proposedRent", proposedRent)
        put("lastIncreaseDate", lastIncreaseDate); put("buildYear", buildYear)
        if (rentControlled != "unknown") put("rentControlled", rentControlled)
    }.filterValues { it.isNotBlank() }
}

class AppViewModel(app: Application, val backend: Backend) : AndroidViewModel(app) {
    var session by mutableStateOf(Session.Checking); private set
    var config by mutableStateOf<ServerConfig?>(null); private set
    var stack by mutableStateOf<List<Route>>(listOf(Route.Home)); private set
    val route: Route get() = stack.last()

    var busy by mutableStateOf<String?>(null); private set
    var message by mutableStateOf<String?>(null); private set
    var authError by mutableStateOf<String?>(null); private set
    var authNotice by mutableStateOf<String?>(null); private set

    var analyses by mutableStateOf<List<AnalysisSummary>?>(null); private set
    var listError by mutableStateOf<String?>(null); private set

    var form by mutableStateOf(NewForm()); private set
    var picked by mutableStateOf<Picked?>(null); private set

    var review by mutableStateOf<ReviewData?>(null); private set
    var reviewId by mutableStateOf<String?>(null); private set
    var fieldErrors by mutableStateOf<Map<String, String>>(emptyMap()); private set
    private var reviewDoc: DocumentInfo? = null

    var detail by mutableStateOf<AnalysisDetail?>(null); private set
    var detailError by mutableStateOf<String?>(null); private set
    var selectedLetterId by mutableStateOf<String?>(null); private set

    init { viewModelScope.launch { bootstrap() } }

    private suspend fun bootstrap() {
        backend.api.onSessionExpired = { backendSignedOut("Your session ended. Please sign in again.") }
        runCatching { config = backend.config() }
        if (!backend.isSignedIn) { session = Session.SignedOut; return }
        session = try {
            if (backend.me()) Session.SignedIn else Session.SignedOut
        } catch (e: ApiException) {
            Session.SignedIn // offline: keep the stored session; the next call reports the network problem
        }
        if (session == Session.SignedIn) refreshList()
    }

    private fun backendSignedOut(notice: String) {
        session = Session.SignedOut; authNotice = notice
        analyses = null; detail = null; review = null; stack = listOf(Route.Home)
    }

    // ---------------------------------------------------------------- navigation
    fun go(r: Route) { stack = stack + r }
    fun tab(r: Route) { stack = listOf(r); if (r == Route.History || r == Route.Home) viewModelScope.launch { refreshList() } }
    fun back(): Boolean {
        if (stack.size <= 1) return false
        stack = stack.dropLast(1); return true
    }
    private fun replaceTop(r: Route) { stack = stack.dropLast(1) + r }
    fun consumeMessage() { message = null }

    // ---------------------------------------------------------------- no-account demo
    var demoOpen by mutableStateOf(false); private set
    var demoInfo by mutableStateOf<DemoInfo?>(null); private set
    var demoResult by mutableStateOf<DemoResult?>(null); private set
    var demoError by mutableStateOf<String?>(null); private set

    fun openDemo() {
        demoOpen = true; demoResult = null; demoError = null
        if (demoInfo != null) return
        viewModelScope.launch {
            busy = "Loading the sample notice…"
            try { demoInfo = backend.demoInfo() } catch (e: ApiException) { demoError = friendly(e) } finally { busy = null }
        }
    }

    fun runDemoReset() { demoResult = null; demoError = null }

    fun closeDemo() { demoOpen = false; demoResult = null; demoError = null }

    fun runDemo(rentControlled: String) {
        viewModelScope.launch {
            busy = "Reading the notice and checking the rules and sources… this can take a few seconds."
            demoError = null
            try { demoResult = backend.demoRun(rentControlled) } catch (e: ApiException) { demoError = friendly(e) } finally { busy = null }
        }
    }
    fun say(text: String) { message = text }

    // ---------------------------------------------------------------- auth
    fun signIn(email: String, password: String) = authenticate { backend.signIn(email, password) }
    fun signUp(email: String, password: String) = authenticate { backend.signUp(email, password) }

    private fun authenticate(call: suspend () -> Unit) {
        viewModelScope.launch {
            busy = "Signing in…"; authError = null; authNotice = null
            try { call(); session = Session.SignedIn; refreshList() } catch (e: ApiException) { authError = friendly(e) } finally { busy = null }
        }
    }

    /** Handles rentright://auth?token=… or ?error=… delivered by the Google sign-in redirect. */
    fun handleAuthLink(uri: Uri) {
        if (uri.scheme != "rentright" || uri.host != "auth") return
        val token = uri.getQueryParameter("token")
        val error = uri.getQueryParameter("error")
        viewModelScope.launch {
            if (token.isNullOrBlank()) {
                authError = when (error) {
                    null -> "Google sign-in didn't finish."
                    "google_unavailable" -> "Google sign-in isn't available right now. Use email and password."
                    else -> "Google sign-in failed ($error). Try again or use email and password."
                }
                return@launch
            }
            busy = "Signing in…"; authError = null
            try { backend.adoptToken(token); session = Session.SignedIn; refreshList() } catch (e: ApiException) { authError = friendly(e) } finally { busy = null }
        }
    }

    fun dismissAuthMessages() { authError = null; authNotice = null }

    fun signOut() {
        viewModelScope.launch {
            busy = "Signing out…"
            backend.signOut()
            busy = null
            backendSignedOut("You're signed out.")
        }
    }

    // ---------------------------------------------------------------- list
    suspend fun refreshList() {
        try { analyses = backend.listAnalyses(); listError = null } catch (e: ApiException) { listError = friendly(e) }
    }

    fun reloadList() { viewModelScope.launch { refreshList() } }

    var pendingDelete by mutableStateOf<String?>(null); private set
    fun requestDelete(id: String) { pendingDelete = id }
    fun cancelDelete() { pendingDelete = null }

    fun deleteAnalysis(id: String) {
        viewModelScope.launch {
            busy = "Deleting…"
            try {
                backend.deleteAnalysis(id)
                analyses = analyses?.filterNot { it.id == id }
                if (detail?.id == id) detail = null
                say("Deleted, including its uploaded file and letters.")
                if (route is Route.Report || route is Route.Letters || route is Route.Review) tab(Route.History)
            } catch (e: ApiException) { say(friendly(e)) } finally { busy = null }
        }
    }

    // ---------------------------------------------------------------- new analysis
    fun updateForm(f: NewForm) { form = f }
    fun choose(p: Picked?) { picked = p }

    fun loadSample() {
        viewModelScope.launch {
            busy = "Loading the fictional sample…"
            try {
                val bytes = backend.downloadSampleNotice()
                picked = Picked(bytes, "application/pdf", "fictional-sample-notice.pdf")
                form = form.copy(lastIncreaseDate = "2025-03-01")
                say("Sample loaded. Last increase set to 2025-03-01.")
            } catch (e: ApiException) { say(friendly(e)) } finally { busy = null }
        }
    }

    fun pick(uri: Uri) {
        viewModelScope.launch {
            busy = "Preparing your file…"
            try { picked = Media.read(getApplication(), uri, config?.maxUploadBytes ?: (5L * 1024 * 1024)) }
            catch (e: MediaException) { say(e.message ?: "That file couldn't be used.") }
            catch (e: Exception) { say("That file couldn't be read.") }
            finally { busy = null }
        }
    }

    fun resetNew() { form = NewForm(); picked = null }

    /** Create the analysis, upload the notice (if any), read it, and open the review screen. */
    fun readNotice() {
        val f = form; val p = picked
        viewModelScope.launch {
            busy = if (p != null) "Reading your notice…" else "Starting…"
            var id: String? = null
            try {
                id = backend.createAnalysis(f.toInputs())
                var result: UploadResult? = null
                if (p != null) {
                    var up = backend.uploadDocument(id, p.bytes, p.mime, p.name)
                    result = up
                    if (up.needsClientOcr && p.isImage) {
                        busy = "Reading the text on your photo…"
                        up = ocr(id, p, up)
                        result = up
                    }
                }
                val data = result?.review ?: reviewFromInputs(f.toInputs())
                reviewDoc = result?.document
                openReview(id, data)
                resetNew()
                reloadList()
            } catch (e: ApiException) {
                if (id != null) runCatching { backend.deleteAnalysis(id) }
                say(friendly(e))
            } finally { busy = null }
        }
    }

    private suspend fun ocr(id: String, p: Picked, up: UploadResult): UploadResult {
        val text = try { Media.recognise(Media.decode(p.bytes)) } catch (e: Exception) {
            return withNote(up, "Reading text from the photo failed on this device. Enter the details below by hand.")
        }
        return try {
            backend.submitOcrText(id, text, up.document)
        } catch (e: ApiException) {
            if (e.status == 422) withNote(up, e.message) else throw e
        }
    }

    private fun withNote(up: UploadResult, note: String) = up.copy(review = up.review.copy(notes = up.review.notes + note))

    private fun reviewFromInputs(inputs: Map<String, String>) = ReviewData(
        fields = inputs, provenance = inputs.keys.associateWith { "entered" }, reasons = emptyList(), charges = emptyList(),
        bankedReferenced = false, conflicts = emptyList(), notes = emptyList(), missing = emptyList(), method = null,
    )

    private fun openReview(id: String, data: ReviewData) {
        reviewId = id; review = data; fieldErrors = emptyMap()
        stack = (stack.filterNot { it is Route.Review }) + Route.Review(id)
    }

    // ---------------------------------------------------------------- review
    fun editField(key: String, value: String) {
        val r = review ?: return
        review = r.copy(fields = r.fields + (key to value), provenance = r.provenance + (key to "entered"))
        if (fieldErrors.containsKey(key)) fieldErrors = fieldErrors - key
    }

    fun editReasons(text: String) { review = review?.copy(reasons = text.lines().map { it.trim() }.filter { it.isNotEmpty() }) }

    fun editCharge(index: Int, description: String?, amount: String?) {
        val r = review ?: return
        val list = r.charges.toMutableList()
        if (index == list.size) list.add((description ?: "") to (amount ?: ""))
        else list[index] = (description ?: list[index].first) to (amount ?: list[index].second)
        review = r.copy(charges = list)
    }

    fun removeCharge(index: Int) { review = review?.let { it.copy(charges = it.charges.filterIndexed { i, _ -> i != index }) } }

    fun setBanked(v: Boolean) { review = review?.copy(bankedReferenced = v) }

    fun analyse() {
        val id = reviewId ?: return; val r = review ?: return
        viewModelScope.launch {
            busy = "Checking the rules and sources… this can take a few seconds."
            fieldErrors = emptyMap()
            try {
                backend.analyse(id, r)
                detail = backend.getAnalysis(id)
                replaceTop(Route.Report(id))
                reloadList()
            } catch (e: ApiException) {
                if (e.fields.isNotEmpty()) {
                    fieldErrors = e.fields.associate { it.field to it.message }
                    say("Some details need fixing.")
                } else say(friendly(e))
            } finally { busy = null }
        }
    }

    // ---------------------------------------------------------------- reopen
    fun open(id: String) {
        viewModelScope.launch {
            busy = "Opening…"
            try {
                val d = backend.getAnalysis(id)
                detail = d; detailError = null
                if (d.report != null) go(Route.Report(id))
                else { reviewDoc = d.documents.firstOrNull(); openReview(id, reviewFromDetail(d)) }
            } catch (e: ApiException) { say(friendly(e)) } finally { busy = null }
        }
    }

    fun editAgain() {
        val d = detail ?: return
        openReview(d.id, reviewFromDetail(d))
    }

    private fun reviewFromDetail(d: AnalysisDetail): ReviewData {
        val base = d.confirmedFields ?: d.extractedFields
        val merged = org.json.JSONObject(base?.toString() ?: "{}")
        if (d.confirmedFields == null) d.inputs.keys().forEach { k -> merged.put(k, d.inputs.get(k)) }
        val prov = d.confirmedProvenance?.let { p -> p.keys().asSequence().associateWith { p.optString(it) } } ?: emptyMap()
        return ReviewData.fromFields(merged, org.json.JSONObject(prov), emptyList(), d.extractionNotes, d.extractionMissing, d.extractionMethod)
    }

    fun refreshDetail(id: String) {
        viewModelScope.launch {
            try { detail = backend.getAnalysis(id); detailError = null } catch (e: ApiException) { detailError = friendly(e) }
        }
    }

    fun ensureDetail(id: String) {
        if (detail?.id != id) refreshDetail(id)
    }

    // ---------------------------------------------------------------- letters
    fun selectLetter(id: String?) { selectedLetterId = id }

    fun draftLetter(senderName: String, senderAddress: String, polish: Boolean) {
        val id = detail?.id ?: return
        viewModelScope.launch {
            busy = "Drafting your letter…"
            try {
                val (letter, note) = backend.createLetter(id, senderName, senderAddress, polish)
                detail = backend.getAnalysis(id)
                selectedLetterId = letter.id
                if (note != null) say(note)
            } catch (e: ApiException) { say(friendly(e)) } finally { busy = null }
        }
    }

    fun saveLetter(letter: Letter, body: String, saved: Boolean) {
        viewModelScope.launch {
            busy = "Saving…"
            try {
                backend.updateLetter(letter.id, body, saved)
                detail = backend.getAnalysis(detail?.id ?: letter.analysisId)
                say(if (saved) "Saved to your history." else "Changes saved.")
            } catch (e: ApiException) { say(friendly(e)) } finally { busy = null }
        }
    }

    fun deleteLetter(letter: Letter) {
        viewModelScope.launch {
            busy = "Deleting…"
            try {
                backend.deleteLetter(letter.id)
                selectedLetterId = null
                detail = backend.getAnalysis(letter.analysisId.ifBlank { detail?.id ?: "" })
                say("Letter deleted.")
            } catch (e: ApiException) { say(friendly(e)) } finally { busy = null }
        }
    }

    fun writeLetterPdf(letter: Letter, uri: Uri) {
        viewModelScope.launch {
            busy = "Creating PDF…"
            try {
                val bytes = backend.letterPdf(letter.id)
                getApplication<Application>().contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } ?: error("no stream")
                say("PDF saved. Nothing was sent to anyone.")
            } catch (e: ApiException) { say(friendly(e)) } catch (e: Exception) { say("Couldn't save the PDF there.") } finally { busy = null }
        }
    }

    fun friendly(e: ApiException): String = when {
        e.status == 0 -> e.message
        e.status == 429 -> "Too many requests. Please wait a minute and try again."
        e.status >= 500 -> "RentRight had a problem on its side. Try again in a moment."
        else -> e.message
    }

    class Factory(private val app: Application, private val backend: Backend) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>, extras: CreationExtras): T = AppViewModel(app, backend) as T
    }

    companion object {
        fun defaultBackend(app: Application): Backend {
            val tokens = SecureTokenStore(app)
            return Backend(ApiClient(BuildConfig.BASE_URL, tokens), tokens)
        }
    }
}
