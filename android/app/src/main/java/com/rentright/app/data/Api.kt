package com.rentright.app.data

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class FieldError(val field: String, val message: String)

/** An error from the RentRight server (or the network). [status] is 0 for connectivity failures. */
class ApiException(
    val status: Int,
    val code: String?,
    override val message: String,
    val fields: List<FieldError> = emptyList(),
) : Exception(message)

interface TokenStore {
    var token: String?
}

/**
 * Thin client for this app's own server. The app never holds third-party API keys: the server calls
 * OpenAI / Context.dev. Requests carry the session token as a Bearer header; "X-RR-Client: android" tells the
 * server to return that token in the sign-in response body (browsers get an HttpOnly cookie instead).
 */
class ApiClient(
    baseUrl: String,
    private val tokens: TokenStore,
    private val http: OkHttpClient = defaultHttp(),
    /** Called when the server rejects a token we were holding (expired or revoked). */
    var onSessionExpired: () -> Unit = {},
) {
    val baseUrl: String = baseUrl.trimEnd('/')

    suspend fun get(path: String): JSONObject = json("GET", path, null)
    suspend fun post(path: String, body: JSONObject = JSONObject()): JSONObject = json("POST", path, body)
    suspend fun put(path: String, body: JSONObject): JSONObject = json("PUT", path, body)
    suspend fun delete(path: String): JSONObject = json("DELETE", path, null)

    suspend fun json(method: String, path: String, body: JSONObject?): JSONObject {
        val rb = body?.toString()?.toRequestBody(JSON)
            ?: if (method == "GET" || method == "DELETE") null else ByteArray(0).toRequestBody(JSON)
        val (code, bytes) = exec(build(method, path, rb))
        val text = String(bytes, Charsets.UTF_8)
        val parsed = runCatching { JSONObject(text) }.getOrNull()
        if (code !in 200..299) throw toError(code, parsed)
        return parsed ?: JSONObject()
    }

    /** Download raw bytes (letter PDF, stored document, sample notice). */
    suspend fun bytes(path: String): ByteArray {
        val (code, bytes) = exec(build("GET", path, null))
        if (code !in 200..299) throw toError(code, runCatching { JSONObject(String(bytes)) }.getOrNull())
        return bytes
    }

    /** Upload a document as a raw body; the server verifies the type from the bytes. */
    suspend fun upload(path: String, data: ByteArray, contentType: String, filename: String): JSONObject {
        val req = build("POST", path, data.toRequestBody(contentType.toMediaType()))
            .newBuilder().header("X-Filename", URLEncoder.encode(filename, "UTF-8").replace("+", "%20")).build()
        val (code, bytes) = exec(req)
        val parsed = runCatching { JSONObject(String(bytes, Charsets.UTF_8)) }.getOrNull()
        if (code !in 200..299) throw toError(code, parsed)
        return parsed ?: JSONObject()
    }

    private fun build(method: String, path: String, body: RequestBody?): Request {
        val b = Request.Builder().url(baseUrl + path).header("X-RR-Client", "android").header("Accept", "application/json, application/pdf, */*")
        tokens.token?.let { b.header("Authorization", "Bearer $it") }
        return b.method(method, body).build()
    }

    private suspend fun exec(req: Request): Pair<Int, ByteArray> {
        val hadToken = tokens.token != null
        val (code, bytes) = try {
            http.newCall(req).await().use { it.code to (it.body?.bytes() ?: ByteArray(0)) }
        } catch (e: IOException) {
            throw ApiException(0, "network", "Can't reach RentRight. Check your connection and try again.")
        }
        // A 401 on an authenticated call means our token is no longer valid; sign-in failures are reported to the form instead.
        if (code == 401 && hadToken && !req.url.encodedPath.startsWith("/api/auth/")) onSessionExpired()
        return code to bytes
    }

    private fun toError(code: Int, body: JSONObject?): ApiException {
        val err = body?.obj("error")
        val fields = err?.list("fields") { FieldError(it.str("field") ?: "", it.str("message") ?: "") } ?: emptyList()
        return ApiException(code, err?.str("code"), err?.str("message") ?: "Request failed ($code).", fields)
    }

    companion object {
        val JSON = "application/json; charset=utf-8".toMediaType()

        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS) // analysis can take a few seconds while sources are researched
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) { if (cont.isActive) cont.resumeWithException(e) }
        override fun onResponse(call: Call, response: Response) { cont.resume(response) }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}
