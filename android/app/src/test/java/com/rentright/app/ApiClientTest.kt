package com.rentright.app

import com.rentright.app.data.ApiClient
import com.rentright.app.data.ApiException
import com.rentright.app.data.Backend
import com.rentright.app.data.MemoryTokenStore
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class ApiClientTest {
    private lateinit var server: MockWebServer
    private lateinit var tokens: MemoryTokenStore
    private lateinit var api: ApiClient
    private lateinit var backend: Backend
    private var expired = 0

    @Before fun setUp() {
        server = MockWebServer().apply { start() }
        tokens = MemoryTokenStore()
        api = ApiClient(server.url("/").toString(), tokens, onSessionExpired = { expired++ })
        backend = Backend(api, tokens)
    }

    @After fun tearDown() { server.shutdown() }

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    @Test fun signInStoresTheTokenAndLaterCallsSendItAsBearer() = runBlocking {
        server.enqueue(json("""{"user":{"id":"u1"},"token":"tok-123"}"""))
        server.enqueue(json("""{"analyses":[]}"""))
        backend.signIn("  a@b.co ", "pw-pw-pw-1")
        assertEquals("tok-123", tokens.token)
        backend.listAnalyses()

        val signin = server.takeRequest()
        assertEquals("/api/auth/signin", signin.path)
        assertEquals("android", signin.getHeader("X-RR-Client"))
        assertNull("no token before sign-in", signin.getHeader("Authorization"))
        assertTrue(signin.body.readUtf8().contains("\"email\":\"a@b.co\""))

        val list = server.takeRequest()
        assertEquals("Bearer tok-123", list.getHeader("Authorization"))
        assertEquals("android", list.getHeader("X-RR-Client"))
    }

    @Test fun signInFailureIsReportedAndStoresNothing() = runBlocking {
        server.enqueue(json("""{"error":{"code":"invalid_credentials","message":"Email or password is incorrect."}}""", 401))
        try { backend.signIn("a@b.co", "wrong"); fail("expected failure") } catch (e: ApiException) {
            assertEquals(401, e.status); assertEquals("Email or password is incorrect.", e.message)
        }
        assertNull(tokens.token)
        assertEquals("a failed sign-in is not an expired session", 0, expired)
    }

    @Test fun validationErrorsExposeEachField() = runBlocking {
        tokens.token = "t"
        server.enqueue(json("""{"error":{"code":"validation","message":"Some details need fixing.","fields":[{"field":"currentRent","message":"Enter a dollar amount."},{"field":"effectiveDate","message":"Use YYYY-MM-DD."}]}}""", 422))
        try { api.post("/api/analyses/x/analyse", org.json.JSONObject()); fail() } catch (e: ApiException) {
            assertEquals(422, e.status)
            assertEquals("validation", e.code)
            assertEquals(listOf("currentRent", "effectiveDate"), e.fields.map { it.field })
            assertEquals("Enter a dollar amount.", e.fields[0].message)
        }
    }

    @Test fun anExpiredTokenTriggersTheSessionCallback() = runBlocking {
        tokens.token = "old"
        server.enqueue(json("""{"error":{"code":"unauthorized","message":"Please sign in."}}""", 401))
        try { backend.listAnalyses(); fail() } catch (e: ApiException) { assertEquals(401, e.status) }
        assertEquals(1, expired)
    }

    @Test fun networkFailureBecomesAFriendlyError() = runBlocking {
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))
        try { api.get("/api/config"); fail() } catch (e: ApiException) {
            assertEquals(0, e.status); assertEquals("network", e.code)
            assertTrue(e.message.contains("Can't reach RentRight"))
        }
    }

    @Test fun nonJsonErrorBodiesStillGiveAMessage() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(502).setBody("<html>bad gateway</html>"))
        try { api.get("/api/config"); fail() } catch (e: ApiException) {
            assertEquals(502, e.status); assertTrue(e.message.contains("502"))
        }
    }

    @Test fun uploadsSendRawBytesAndAnEncodedFilename() = runBlocking {
        tokens.token = "t"
        server.enqueue(json("""{"document":{"id":"d1","filename":"my notice.pdf","mimeType":"application/pdf"},"extraction":{"method":"heuristic","notes":[],"missingInformation":["landlord"]},"fields":{"currentRent":"2500"},"provenance":{"currentRent":"notice"},"conflicts":[{"field":"proposedRent","notice":"2625","entered":"2600"}]}""", 201))
        val r = backend.uploadDocument("a1", byteArrayOf(0x25, 0x50, 0x44, 0x46, 1, 2, 3), "application/pdf", "my notice.pdf")
        val req = server.takeRequest()
        assertEquals("/api/analyses/a1/documents", req.path)
        assertEquals("application/pdf", req.getHeader("Content-Type")?.substringBefore(';'))
        assertEquals("my%20notice.pdf", req.getHeader("X-Filename"))
        assertEquals(7L, req.bodySize)
        assertEquals("d1", r.document.id)
        assertEquals("2500", r.review.fields["currentRent"])
        assertEquals(listOf("landlord"), r.review.missing)
        assertEquals("server conflict objects are turned into readable sentences", 1, r.review.conflicts.size)
        assertTrue(r.review.conflicts[0].contains("2625") && r.review.conflicts[0].contains("2600"))
        assertFalse(r.needsClientOcr)
    }

    @Test fun imageWithoutTextAsksForOnDeviceOcr() = runBlocking {
        tokens.token = "t"
        server.enqueue(json("""{"document":{"id":"d1","filename":"p.jpg","mimeType":"image/jpeg"},"extraction":{"method":"none","needsClientOcr":true,"notes":[],"missingInformation":[]},"fields":{},"provenance":{},"conflicts":[]}""", 201))
        val r = backend.uploadDocument("a1", byteArrayOf(1), "image/jpeg", "p.jpg")
        assertTrue(r.needsClientOcr)
    }

    @Test fun googleTokenIsKeptOnlyIfTheServerAcceptsIt() = runBlocking {
        tokens.token = "existing"
        server.enqueue(json("""{"error":{"code":"unauthorized","message":"Please sign in."}}""", 401))
        try { backend.adoptToken("forged"); fail() } catch (e: ApiException) { assertEquals(401, e.status) }
        assertEquals("existing", tokens.token)

        server.enqueue(json("""{"user":{"id":"u"}}"""))
        backend.adoptToken("good")
        assertEquals("good", tokens.token)
        assertTrue(backend.googleStartUrl().endsWith("/api/auth/google?app=android"))
    }

    @Test fun signOutClearsTheTokenEvenIfTheServerIsUnreachable() = runBlocking {
        tokens.token = "t"
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))
        backend.signOut()
        assertNull(tokens.token)
    }

    @Test fun configReadsProvidersAndSponsors() = runBlocking {
        server.enqueue(json("""{"providers":{"google":true},"sponsors":{"openai":{"configured":false},"contextDev":{"configured":true}},"billing":{"enabled":false},"maxUploadBytes":5242880}"""))
        val c = backend.config()
        assertTrue(c.googleEnabled); assertFalse(c.openaiConfigured); assertTrue(c.contextDevConfigured)
        assertEquals(5242880L, c.maxUploadBytes)
    }

    @Test fun demoRunsWithoutAnAccountAndSendsNoCredentials() = runBlocking {
        val report = org.json.JSONObject(javaClass.classLoader!!.getResourceAsStream("report.json")!!.readBytes().toString(Charsets.UTF_8)).getJSONObject("report")
        server.enqueue(json("""{"banner":"FICTIONAL SAMPLE","noticeText":"Landlord: Fictional Fog Properties LLC","lastIncreaseDate":"2025-03-01"}"""))
        server.enqueue(json("""{"demo":true,"rentControlled":"yes","extraction":{"method":"openai+heuristic","notes":["n1"]},"report":$report,"letter":{"body":"Dear landlord","generatedBy":"template"}}"""))
        val info = backend.demoInfo()
        assertEquals("2025-03-01", info.lastIncreaseDate)
        val r = backend.demoRun("yes")
        assertEquals("OpenAI plus the built-in extractor", r.readWith)
        assertEquals(listOf("n1"), r.extractionNotes)
        assertEquals("Dear landlord", r.letterBody)
        assertEquals("needs_info", r.report.status.wire)

        assertEquals("/api/demo", server.takeRequest().path)
        val run = server.takeRequest()
        assertEquals("/api/demo/run", run.path)
        assertNull("the demo must not require or send a session", run.getHeader("Authorization"))
        assertTrue(run.body.readUtf8().contains("\"rentControlled\":\"yes\""))
    }
}
