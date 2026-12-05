package com.rentright.app

import android.app.Application
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.hasText
import androidx.test.core.app.ApplicationProvider
import com.rentright.app.data.ApiClient
import com.rentright.app.data.Backend
import com.rentright.app.data.MemoryTokenStore
import com.rentright.app.ui.AppRoot
import com.rentright.app.ui.AppViewModel
import com.rentright.app.ui.RentRightTheme
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Renders the real Compose screens under Robolectric against a fake HTTP server. This checks that the screens show what the
 * server sent (including the seven report sections and the "nothing sent" letter banner). It is not a device/emulator test.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-xxhdpi")
class ScreensTest {
    @get:Rule val compose = createComposeRule()

    private lateinit var server: MockWebServer
    private val tokens = MemoryTokenStore()
    private val reportJson = javaClass.classLoader!!.getResourceAsStream("report.json")!!.readBytes().toString(Charsets.UTF_8)
    private var letters = """[]"""

    private fun vm(): AppViewModel {
        val app = ApplicationProvider.getApplicationContext<Application>()
        return AppViewModel(app, Backend(ApiClient(server.url("/").toString(), tokens), tokens))
    }

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    @Before fun start() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.path == "/api/config" -> json("""{"providers":{"google":true},"sponsors":{"openai":{"configured":false},"contextDev":{"configured":false}},"billing":{"enabled":false},"maxUploadBytes":5242880}""")
                request.path == "/api/demo" -> json("""{"banner":"FICTIONAL SAMPLE - FOR RENTRIGHT DEMONSTRATION ONLY - NOT A REAL NOTICE","noticeText":"NOTICE OF RENT INCREASE from Fictional Fog Properties LLC","lastIncreaseDate":"2025-03-01"}""")
                request.path == "/api/demo/run" && request.method == "POST" -> json("""{"demo":true,"rentControlled":"unknown","extraction":{"method":"heuristic","notes":[]},"report":${JSONObjectReport()},"letter":{"body":"Dear Fictional Fog Properties LLC, a sample letter.","generatedBy":"template"}}""")
                request.path == "/api/auth/signin" -> json("""{"user":{"id":"u1"},"token":"tok"}""")
                request.path == "/api/me" -> json("""{"user":{"id":"u1"}}""")
                request.path == "/api/analyses" && request.method == "GET" -> json("""{"analyses":[{"id":"a1","title":"123 Sample Street - effective 2027-03-01","status":"analysed","resultStatus":"needs_info","resultLabel":"Needs more information","currentRentCents":250000,"proposedRentCents":262500,"percentBps":500,"documents":1,"letters":0,"createdAt":"2026-12-04T10:00:00Z"}]}""")
                request.path == "/api/analyses/a1" -> json("""{"id":"a1","title":"123 Sample Street - effective 2027-03-01","status":"analysed","inputs":{},"report":${JSONObjectReport()},"documents":[{"id":"d1","filename":"fictional-sample-notice.pdf","mimeType":"application/pdf"}],"letters":$letters}""")
                request.path == "/api/analyses/a1/letters" && request.method == "POST" -> {
                    letters = """[{"id":"l1","analysisId":"a1","body":"Dear Fictional Fog Properties LLC,\n\nI am writing to ask for some information about the rent increase notice dated December 1, 2026.\n\nThank you.","generatedBy":"template","saved":false,"updatedAt":"2026-12-04T10:05:00Z"}]"""
                    json("""{"letter":${letters.trim().removePrefix("[").removeSuffix("]")},"note":null}""", 201)
                }
                else -> json("""{"error":{"code":"not_found","message":"Not found"}}""", 404)
            }
        }
        server.start()
    }

    @After fun stop() { server.shutdown() }

    private fun JSONObjectReport(): String = org.json.JSONObject(reportJson).getJSONObject("report").toString()

    private fun show(vm: AppViewModel) = compose.setContent { RentRightTheme { AppRoot(vm) } }

    @Test fun signedOutUsersSeeSignInWithGoogleOption() {
        show(vm())
        compose.waitUntilAtLeastOneExists(hasText("Continue with Google"), 5000)
        compose.onNodeWithText("Know whether your rent increase is justified.").assertIsDisplayed()
        compose.onNodeWithText("Continue with Google").assertIsDisplayed()
    }

    @Test fun signingInShowsHomeAndTheSavedAnalysis() {
        val v = vm()
        show(v)
        compose.waitUntilAtLeastOneExists(hasText("Email"), 5000)
        // Drive through the view model exactly as the button does.
        v.signIn("a@b.co", "password1")
        compose.waitUntilAtLeastOneExists(hasText("Check a notice"), 8000)
        compose.waitUntilAtLeastOneExists(hasText("123 Sample Street - effective 2027-03-01"), 8000)
        compose.onNodeWithText("$2,500.00 → $2,625.00 (5.00%)").assertIsDisplayed()
        compose.onNodeWithText("Needs more information").assertIsDisplayed()
    }

    @Test fun reportShowsAllSevenSectionsStatusAndEvidenceTags() {
        tokens.token = "tok"
        val v = vm()
        show(v)
        compose.waitUntilAtLeastOneExists(hasText("123 Sample Street - effective 2027-03-01"), 8000)
        v.open("a1")
        compose.waitUntilAtLeastOneExists(hasText("1. Your rent increase"), 8000)
        compose.onNodeWithText("Needs more information").assertIsDisplayed()
        listOf("2. Applicable rules", "3. Calculation", "4. What checks out", "5. What needs checking", "6. Evidence", "7. Recommended next action").forEach {
            compose.onNodeWithText(it).performScrollTo().assertIsDisplayed()
        }
        // The report must say it used the snapshot rather than pretending to be live.
        compose.onNodeWithText("Live research was unavailable", substring = true).performScrollTo().assertIsDisplayed()
        compose.onAllNodes(hasText("Open source ↗")).fetchSemanticsNodes().let { assertTrue("every evidence card links out", it.isNotEmpty()) }
        assertTrue(compose.onAllNodes(hasText("$2,500.00", substring = true)).fetchSemanticsNodes().isNotEmpty())
    }

    @Test fun draftingALetterShowsTheNothingSentBanner() {
        tokens.token = "tok"
        val v = vm()
        show(v)
        compose.waitUntilAtLeastOneExists(hasText("123 Sample Street - effective 2027-03-01"), 8000)
        v.open("a1")
        compose.waitUntilAtLeastOneExists(hasText("Draft a letter to my landlord"), 8000)
        compose.onNodeWithText("Draft a letter to my landlord").performClick()
        compose.waitUntilAtLeastOneExists(hasText("Draft letter"), 5000)
        compose.onNodeWithText("RentRight never sends anything", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Draft letter").performScrollTo().performClick()
        compose.waitUntilAtLeastOneExists(hasText("Your letter"), 8000)
        compose.onNodeWithText("Nothing has been sent", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Copy").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Download PDF").performScrollTo().assertIsDisplayed()
    }

    @Test fun demoRunsFromTheSignInScreenWithoutAnAccount() {
        val v = vm()
        show(v)
        compose.waitUntilAtLeastOneExists(hasText("Try the demo (no sign-in)"), 5000)
        compose.onNodeWithText("Try the demo (no sign-in)").performClick()
        compose.waitUntilAtLeastOneExists(hasText("Run the check on this notice"), 8000)
        compose.onNodeWithText("NOTICE OF RENT INCREASE", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Run the check on this notice").performScrollTo().performClick()
        compose.waitUntilAtLeastOneExists(hasText("1. Your rent increase"), 8000)
        compose.onNodeWithText("Needs more information").assertIsDisplayed()
        compose.onNodeWithText("Nothing has been sent", substring = true).performScrollTo().assertIsDisplayed()
        assertTrue("no token was created for a demo", tokens.token == null)
    }
}
