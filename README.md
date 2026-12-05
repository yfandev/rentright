# RentRight

**Know whether your rent increase is justified.**

RentRight helps San Francisco renters check a rent-increase notice. Upload or photograph the notice, confirm what was read from it, and get a plain-English report that separates *what checks out* from *what needs checking*, backed by cited official sources. If something needs a conversation, RentRight drafts a polite, specific letter. It never sends anything for you.

- **Live app:** https://rentright-42a8fed2.apps.lingcode.app
- **Source:** https://github.com/yfandev/rentright
- **Shape of the product:** a **native Android app** (Kotlin + Jetpack Compose, in [`android/`](android/)) that talks to this repo's hosted server (Node/Express, same URL as above). The same server also serves a mobile-first web app (PWA, in `public/`), which is kept as a browser fallback. There is also a **native iOS app** (SwiftUI, in [`ios/`](ios/)) that uses the same server unchanged. See [Android app](#android-app), [iOS app](#ios-app) and [Known limitations](#known-limitations).

**Sponsors, in one line each** (details and verification status in [Sponsor integrations](#sponsor-integrations-what-actually-works)):

- **LingCode:** hosts the whole product (the Node/Express server and web app run as a LingCode hosted app) and provides the LingCode Cloud backend we build on: Postgres with row-level security for each user's data, email and Google sign-in, and private file storage for uploaded notices.
- **OpenAI:** reads the notice, turning the uploaded PDF or photo text into structured fields (rent, dates, landlord, charges) for the user to confirm; it never decides the verdict, because a deterministic rules engine does. Letter polish is optional and unverified.
- **Context.dev:** retrieves the official San Francisco Rent Board pages that block plain HTTP requests, so each finding can cite live source text; when it can't get through, the report falls back to a dated snapshot and says so.

> RentRight provides general information from public sources, not legal advice. It never labels an increase "illegal". The strongest conclusion it will state is **"Potential issue requiring further review"**, and only when the facts you supplied and a cited rule point that way.

---

## Android app

`android/` is a standalone Gradle project: Kotlin 2.0, Jetpack Compose (Material 3, #FFBAFF primary), min SDK 26, target/compile SDK 35, package `com.rentright.app`.

**What it does natively:** camera capture (system camera via `FileProvider`) and document picker (PDF/JPEG/PNG/WebP); on-device **ML Kit text recognition** for photos (the server then parses the recognised text); downscaling and EXIF rotation of photos; email/password sign-in and **Google sign-in through a Custom Tab** that returns to the app via `rentright://auth`; the session token is held in `EncryptedSharedPreferences` (Android Keystore) and excluded from backups; review/edit form with per-field server validation errors; the seven-section report with clickable evidence; letter editor (save, copy, PDF via the system file picker, delete); history with reopen and delete.

**What it does not do:** it holds **no API keys**. All rules, research, OpenAI and Context.dev calls happen on the server. The app only uses `https` (cleartext traffic is disabled).

### Build and run

Requirements: JDK 17, Android SDK platform 35 + build-tools (Android Studio installs both). Then:

```bash
cd android
./gradlew assembleDebug                 # app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest             # JVM unit + Robolectric UI tests
adb install -r app/build/outputs/apk/debug/app-debug.apk
# point the app at another deployment (default is the hosted server above):
./gradlew assembleDebug -PrentrightBaseUrl=https://your-server.example
```

Or open `android/` in Android Studio and press Run. Set `ANDROID_HOME` (or `local.properties` with `sdk.dir=...`, which is git-ignored). There is no release signing config in the repo; a release build must be signed with your own keystore (never commit it).

### How Google sign-in works on Android

The app opens `GET /api/auth/google?app=android` in a Custom Tab. The server remembers the request came from the app (short-lived `HttpOnly` cookie), completes OAuth through LingCode Cloud, and redirects to `rentright://auth?token=…` (or `?error=…`). The app verifies the token with `GET /api/me` before keeping it. The server half is covered by tests (`tests/api.test.js`); the Google Custom Tab round-trip **has not been exercised** on a device or emulator (see limitations).

---

## iOS app

`ios/` is a SwiftUI app (iOS 16+, bundle id `com.rentright.app`) with the same flows as the Android app: sign-in (email/password and Google), the no-sign-in demo, notice upload (fictional sample, camera, photo library, PDF/file picker), review and edit, the seven-section report, letters (save, copy, share as PDF) and history. It talks to the same hosted server with no backend changes: it sends `X-RR-Client: ios`, receives a bearer token that it keeps in the Keychain, and holds no API keys. Photos are read **on the device** with Apple's Vision text recognition, and only the recognised text is sent for parsing. Google sign-in uses `ASWebAuthenticationSession` and returns through `rentright://auth`.

```bash
brew install xcodegen
cd ios && xcodegen generate     # creates RentRight.xcodeproj from project.yml
open RentRight.xcodeproj        # pick a simulator and press Run
```

Running on a physical iPhone needs a Mac with Xcode and your own Apple developer team for signing. Nothing for signing or TestFlight is in the repo. To use another server, set the `RRBaseURL` Info key.

**What is verified:** GitHub Actions ([`.github/workflows/ios.yml`](.github/workflows/ios.yml)) builds the app for an iOS Simulator on a macOS runner and runs 14 XCTests, which passed. They cover formatting, null-safe JSON reading, report parsing, payload building (blank and `unknown` are omitted, never sent as 0), image/PDF preparation, and live calls to the hosted demo endpoints (needs-info with "Not sure", potential issue with "Rent controlled", the sample PDF download, and 401 on protected routes).

**What is not verified:** nobody has launched the app or looked at its screens. The camera, Vision OCR on a real photo, the Google sign-in round-trip, PDF sharing, rotation and small screens are all untested.

---

## Five-minute judge demo

No account is needed for the first step: **Try the demo (no sign-in)** on the welcome screen (web) or the sign-in screen (Android) shows a fictional landlord notice and a **Run the check** button. It runs the real extraction, rules engine, research and letter template on that notice, shows the full seven-section report and a sample letter, and **stores nothing**. Choose whether the unit is rent controlled (the notice does not say) and run it again to see how the analysis changes. Backed by `GET /api/demo` and `POST /api/demo/run` (rate limited per IP, no persistence, no auth). The rest of this section uses an account and the saved flow. A fictional sample notice is built in. The steps below use the Android app; the web app at the live URL has the same flow (button names differ slightly).

**Demo, no sign-in (web or Android):** open the app → **Try the demo (no sign-in)** → read the fictional notice → pick *Not sure* / *Rent controlled* / *Not rent controlled* → **Run the check on this notice** → read the report and the sample letter ("Nothing has been sent").

**Android, with an account:** install `app-debug.apk` (build it as above) → **Create an account** → **Home → Try the fictional sample** (or **New → Try the fictional sample notice**) → **Read my notice** → review the fields (try changing the proposed rent to `abc` and confirm the server rejects it) → **Confirm and analyse** → scroll the seven sections → **Letters → Draft letter** → **Download PDF** / **Copy** → **History** to reopen or delete.

The walk-through below describes what you should see.

1. Open the live app on a phone or a narrow browser window. The pink welcome screen has a **Check my notice** button.
2. Choose **Create account** (email + password, or **Continue with Google**). Accounts are real: the session is held in an HttpOnly cookie and every row is private to its owner.
3. Create an account, tap **Check a notice**, then **Try the fictional sample notice**. This uploads `samples/fictional-notice.pdf` (Fictional Fog Properties LLC → Jordan Example, 123 Sample Street, SF 94110; $2,500 → $2,625, +5%, effective March 1, 2027, plus a $75 parking charge and a $150 roommate fee). It also sets "last increase" to 2025-03-01.
4. **Review screen.** Every extracted field is editable. Chips show where each value came from (*From notice* / *You entered* / *Missing*). Try changing the proposed rent to `abc` to see server-side validation refuse it.
5. Tap **Run the analysis**. The report has seven sections: *Your rent increase, Applicable rules, Calculation, What checks out, What needs checking, Evidence, Recommended next action*.
6. **What the sample shows (and why).** The status is **Needs more information**, which is the correct outcome:
   - The building's construction year is unknown, so rent-control coverage is **not assumed**.
   - The $75 parking charge and $150 roommate fee are extra charges the engine cannot rule on while coverage is unknown, so they block a clean "supported".
   - With the 2025-03-01 last increase, the engine finds exactly 24 full months to the effective date and computes one banked 1.60% step. It does not invent more. The calculation section shows the arithmetic.
   - **The no-sign-in demo shows the contrast:** run it with *Not sure* (needs more information), then with *Rent controlled* (**potential issue**: the Rent Board says a landlord cannot charge extra rent because a roommate moved in, and 5% is above the 3.90% supportable). The wording is always "requires further review", never "illegal".
   - To see other outcomes, add a build year before 1979 and mark the unit rent controlled, or enter a short notice period.
7. **Evidence.** Each source card shows its URL, title, retrieval date, the supporting passage, a tag for how it was obtained, and an *Open source ↗* link.
8. **Letter.** Tap **Draft a letter to my landlord**, enter your name, and generate it. Edit it, then **Copy**, **Download PDF**, or **Save to my account**. A banner states that nothing has been sent.
9. **History** (bottom tab). Reopen the analysis, regenerate the letter, view the stored document, or **Delete** everything (database rows and the stored file).

---

## Features

| Area | What exists |
| --- | --- |
| Capture | Camera/photo or file upload (PDF, JPEG, PNG, WebP up to 5 MB). Type is verified from the file's bytes, not its name. Large phone photos are downscaled in the browser. |
| Optional inputs | Address/ZIP, current/proposed rent, last increase date, building year, rent-controlled yes/no/unknown, delivery method, banked-increase claim. |
| Extraction | Server-side. PDFs with a text layer are parsed locally. With `OPENAI_API_KEY` set, OpenAI reads the document and returns structured JSON (validated and sanitised before use). Otherwise a heuristic parser and optional in-browser OCR are used. Fields: landlord, tenant, address, notice date, effective date, current/proposed rent, $ and %, reasons, additional charges, banked references, missing information. |
| Review | Editable form with provenance chips, conflict surfacing (typed value vs notice value), per-field server validation errors. |
| Rules engine | Deterministic and independent of any LLM. Coverage, annual allowable increase (rate table by effective date), banking, 12-month rule, notice period, base-rent-only, rounding, roommate surcharge, passthrough/over-allowable claims, exemptions, information sufficiency. |
| Research | Live retrieval of the sf.gov Rent Board pages and the allowable-increase PDF table. Each rule stores source URL, title, retrieval date and a supporting passage. |
| Report | The seven sections above; three statuses only. |
| Letter | Template-built, specific, non-accusatory, cites sources. Edit, copy, PDF, save (up to 20 per analysis). Optional OpenAI polish that is rejected if it changes any number/URL or adds accusatory wording. |
| History | List, reopen, view documents/results/citations, edit/regenerate letters, delete documents and analyses. |
| Accounts | Email + password and Google (via LingCode Cloud auth). |
| Privacy | Documents live in a private bucket, served only to their owner through the API. |
| Android app | Native Kotlin/Compose client (see [Android app](#android-app)). |
| PWA | Browser fallback: manifest, service worker (never caches `/api`), icons, installable. Pink `#FFBAFF` theme. |
| Monetisation | Architecture only (see below). |

### Rules the engine applies (and what it refuses to do)

- **Rent control is never assumed from location.** Coverage needs facts (building year, unit type, tenancy, your statement). With too little information the result is *unknown*, and the report shows what *would* apply if the unit is covered, clearly labelled as hypothetical.
- **Above-allowable is not "illegal".** The engine reports the gap and asks what basis the notice relies on (banking, passthrough, Costa-Hawkins exceptions, etc.).
- **Banked increases are never invented.** Banking requires ≥ 24 full months with no increase; the engine counts whole months only (`floor(months/12)` skipped anniversaries), adds percentages (not compounded), and only when the dates support it. A pending, not-yet-enacted cap on banked increases is mentioned but **not applied**.
- **Exemptions are never accepted or rejected**, only turned into questions.
- **All money is integer cents; percentages are integer basis points.** Rounding is half-up with `BigInt`. Dates are `YYYY-MM-DD` strings with explicit month-end clamping.

---

## Architecture

```
android/           Native Android app (Kotlin, Compose). data/ = API client + models, ui/ = screens, util/ = formatting, media (OCR)
public/            Vanilla-JS PWA (no build step). No API keys; talks only to this origin's /api.
  app.js           Router + screens (home, auth, new, review, report, letter, history)
  lib.js           DOM builder (no innerHTML), API client, formatting, image prep, optional OCR
server/
  index.js         Boot: config -> db -> auth -> storage -> research -> express
  app.js           Express 5 routes, security headers, CSRF header check, rate limits
  config.js        Env parsing (booleans only are ever exposed)
  db.js            pg pool (hosted) or PGlite (dev/test); per-request tx sets app.user_id for RLS
  auth.js          LingCode gateway auth (+Google) or local auth (dev/test only; refused in production)
  storage.js       Private bucket via gateway, or local disk in dev; magic-byte sniffing; path hardening
  store.js         All SQL; every query filters by user_id AND is protected by RLS
  validate.js      Field whitelist, merge of user inputs vs extracted values, conflict detection
  engine/          money, dates, rates, facts, evaluate  (pure, no I/O)
  research/        registry (rule -> source -> locator), fetcher (direct / Context.dev), text, snapshot
  extraction/      heuristic parser, OpenAI structured extraction, orchestrator
  letter.js        Template letter + guarded AI polish;  pdf-letter.js  PDF rendering (pdfkit)
  billing.js       Payment architecture stub (see below)
db/schema.sql      Tables + row-level-security policies
samples/           Fictional notice (PDF generated by scripts/make-sample.js)
tests/             node:test suites
scripts/           make-sample, make-icons, research-check, smoke
```

Backend modules requested in the brief map as follows: auth (`auth.js`), upload/storage (`storage.js`, upload route), OCR/extraction (`extraction/`), rule engine (`engine/`), research (`research/`), evidence/citations (`research/registry.js`, `evidence` table), report (`engine/evaluate.js`), letter (`letter.js`, `pdf-letter.js`), history (`store.js`, `/api/analyses`).

### Security model

- **Secrets stay on the server.** The browser bundle contains no keys. `/api/config` and `/api/health` expose only booleans such as `openai.configured`.
- **Authorization twice.** Every store query filters by `user_id`, and Postgres row-level security (`app.user_id` set per transaction under a non-superuser role) blocks cross-user access even if a query forgot the filter. A test proves this with an unfiltered query. Cross-user requests return 404.
- **CSRF.** Cookie-authenticated writes require an `X-RR-Client` header (a cross-site form cannot set it); cookies are `HttpOnly; SameSite=Lax; Secure` in production.
- **Uploads.** 5 MB cap, magic-byte type check, SHA-256 recorded, storage paths built from server IDs (never from filenames).
- **Headers.** CSP, HSTS, `Referrer-Policy`, `Permissions-Policy`, `X-Content-Type-Options`. User text is rendered with `textContent` only.
- **Local auth is dev-only.** The server refuses to start in production with local auth.

---

## Sponsor integrations: what actually works

| Sponsor | Used for | Status in the live deployment |
| --- | --- | --- |
| **OpenAI** | Document understanding (structured extraction) and optional letter polish | **Verified for extraction on the hosted app** (2026-12-04: the demo run on the fictional sample reported method `openai+heuristic`, model `gpt-4o-mini-2024-07-18`). Letter polish and photo extraction have not been run against the real API. The code path is also covered by unit tests using a fake HTTP client (success, HTTP error, malformed JSON, sanitising, polish guard). Without a key the documented fallback runs: PDF text layer + heuristic parser (works for the sample), plus optional in-browser OCR for photos. `/api/config` reports `openai.configured`. |
| **Context.dev** | Live page retrieval for bot-protected publishers | **Verified on the hosted app** (2026-12-04): two sf.gov pages that block plain HTTP were retrieved live via Context.dev (`via: context.dev`); pages it could not get past the challenge fall back to the snapshot and are labelled. Any failure falls through to direct fetch and is recorded in diagnostics. See the live-research note below. |
| **Runware** | Only if useful | **Not used.** Nothing in this product needs image generation. |

### Live research: what is actually live

`npm run research:check` fetches every source and prints per-rule status. From a developer machine (verified 2026-12-04):

- **15 of 19** rule passages and the full allowable-increase rate table (47 periods, parsed from the Rent Board's PDF) were retrieved live from sf.gov and the passages matched verbatim.
- **1** (`over_allowable`) found the page but not the expected passage, so it falls back to a dated verbatim snapshot, labelled as such in the report.
- **3** are **reference-only** (`ordinance_reference`, `state_cap_reference`, `state_notice_reference`). amlegal.com and leginfo.legislature.ca.gov are behind a Cloudflare bot challenge and could not be retrieved. Their evidence cards say "Paraphrase, not retrieved text" and link to the originals.

**The hosted deployment currently cannot do live retrieval.** From the hosted container's IP, sf.gov answers every request with `HTTP 202` and an empty body (a bot-protection challenge). RentRight detects this, records it in the diagnostics, and falls back to the bundled snapshot (captured 2026-12-04 from the live pages). The report then says so explicitly: *"Live research was unavailable, so this report uses the bundled snapshot of sources."* Setting `CONTEXT_DEV_API_KEY` is the intended fix; it has not been tried. Evidence is never silently presented as live when it is not: each card carries a `live`, `snapshot`, or `reference` tag, and an *Exact excerpt* / *Summary* label.

---

## Local setup

Requires Node ≥ 22.

```bash
npm install
cp .env.example .env     # optional; defaults work for local dev (embedded PGlite, local auth, local files)
npm start                # http://localhost:3000   (PORT to change)
npm test                 # 54 tests
npm run research:check   # live fetch of every source with a per-rule report
node scripts/smoke.mjs http://localhost:3000   # end-to-end check against a running server
```

With no `DATABASE_URL`, data lives in an embedded PGlite database under `DATA_DIR` (default `./.data`, git-ignored).

### Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | Listen port (hosted: 8080). |
| `NODE_ENV` | `production` enables secure cookies and forbids local auth. |
| `PUBLIC_URL` | Public origin; used for the Google OAuth redirect. |
| `LINGCODE_BACKEND_ID`, `LINGCODE_GATEWAY_URL`, `LINGCODE_ANON_KEY` | LingCode Cloud backend (auth, Google, private storage). The anon key is public by design; RLS protects data. |
| `DATABASE_URL`, `DATABASE_SSL` | Postgres (injected on LingCode hosted apps). Unset → PGlite. |
| `AUTH_MODE`, `STORAGE_MODE`, `STORAGE_BUCKET`, `DATA_DIR`, `LOCAL_AUTH_SECRET` | `lingcode` or `local`; defaults to `lingcode` when the backend is configured. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Optional. Server-side only. |
| `CONTEXT_DEV_API_KEY` | Optional. Server-side only. |
| `RUNWARE_API_KEY` | Reserved; unused. |
| `PAYMENTS_ENABLED` | Must stay `false`; checkout is not implemented. |

`.env.example` contains placeholders only. Never commit real values.

### Deployment (LingCode Cloud hosted app)

Create a hosted Node 22 app on the backend, upload the source as a gzipped tarball (`.lingcodeignore` excludes tests/scripts), set `LINGCODE_ANON_KEY`, `NODE_ENV=production` and `PUBLIC_URL` as backend secrets, and deploy; health check is `/api/health`. Add `OPENAI_API_KEY` / `CONTEXT_DEV_API_KEY` as backend secrets to enable those integrations.

---

## Tests

`npm test` runs 54 real tests (`node --test`), none mocked at the engine level:

- **Engine (23)** covering the ten required scenarios: (1) within allowable → supported; (2) above allowable with no basis → potential issue, not "illegal"; (3) the Rent Board's published banking example (3.6% + 1.7% banked + 1.4% = 6.7% of $1,300 = $87.10); (4) banking with < 24 months → not banked, and exactly 24 months → one banked step; (5) missing rent → needs information; (6) post-1979 building → local limit not applied; (7) short notice period; (8) >10% needs 90 days (+5 if mailed); (9) <12 months since last increase; (10) rate boundary at March 1. Plus coverage, exemption, rounding, roommate, conflict and "no invented banking" cases.
- **Independent arithmetic (units)** with expected values computed by hand, not by calling the engine: half-up rounding boundaries, month counting, rate boundaries.
- **API (15)** against an in-memory Postgres (PGlite) with row-level security genuinely enforced: auth, CSRF, upload → extract → analyse → letter → PDF, validation, content sniffing, cross-user denial, RLS bypass attempt, delete cascade including the stored file, checkout returns 501, and the no-account demo (independent arithmetic, assumption changes the coverage check, never "illegal", per-IP rate limit).
- **Units (14)**: extraction, OpenAI sanitising and failure handling (fake HTTP), letter content and polish guard, PDF validity, credential validation, upload sniffing, field merging.

### Android tests (`cd android && ./gradlew testDebugUnitTest`)

- **`ApiClientTest` (12)** against a local MockWebServer: Bearer/`X-RR-Client` headers, sign-in stores the token, failed sign-in is not treated as an expired session, per-field 422 errors, 401 session-expiry callback, network failure message, non-JSON error bodies, raw upload with encoded filename, server conflict objects turned into sentences, OCR request flag, Google token kept only if `/api/me` accepts it, sign-out when offline, config parsing.
- **`ModelsTest` (6)** parses a report produced by the server's real rules engine (`android/app/src/test/resources/report.json`), status mapping (an unknown status can never become an accusation), optional parts, payload building (blank and `unknown` are omitted, never sent as 0).
- **`FormatTest` (6)** cents/basis-point/date formatting (missing values are `-`, never `$0.00`).
- **`ScreensTest` (5)** renders the real Compose screens under Robolectric against a fake server: sign-in screen, the no-sign-in demo flow, home list, the seven report sections with the snapshot-research warning and evidence links, and the letter screen with its "nothing has been sent" banner. **These are JVM tests, not an emulator or device run.**

### Emulator run (manual, one pass)

On 2026-12-04 I installed the debug APK on an Android 34 (Google APIs, x86_64) emulator and drove it by hand against the hosted backend: create account (email/password) → "Try the fictional sample" (PDF downloaded from the server) → review screen (extracted by the built-in heuristic extractor; the app showed that OpenAI is not configured) → Confirm and analyse → seven-section report (status "Needs more information", coverage unknown because build year was not given) → draft letter (template; "Nothing has been sent" banner). Screenshots: [`docs/android-screenshots/`](docs/android-screenshots/). The no-sign-in demo was also driven by hand on the emulator against the hosted backend (sign-in screen → Try the demo → Rent controlled → Run → report, calculation and sample letter; extraction reported "OpenAI plus the built-in extractor"): [`demo.png`](docs/android-screenshots/demo.png), [`demo-calculation.png`](docs/android-screenshots/demo-calculation.png). These were manual passes, not an automated UI suite. **Not exercised:** camera capture, ML Kit OCR on a real photo, Google sign-in, saving the PDF, copy to clipboard, history/delete, rotation, small screens, other Android versions or physical devices.

`scripts/smoke.mjs` runs the end-to-end flow against a live URL with two throwaway users, checks cross-user isolation and cleans up the analysis it creates. It passed against the hosted deployment on 2026-12-04.

---

## Monetisation (architecture only)

The planned model is **$9.99 per audit**. `analyses` has `paid_at` / `payment_ref` columns; `server/billing.js` and `POST /api/analyses/:id/checkout` define where a payment provider would plug in. The endpoint deliberately returns **501 `payments_not_enabled`**. There is no fake checkout and no simulated payment success; audits are free in this preview.

---

## Known limitations

- **Android: manually exercised only on an emulator.** The debug APK was also installed and launched on one physical phone (Android 14, arm64) without crashing, but nobody has operated its UI on a device yet: adb input injection is blocked on that phone, so that is still to do by hand. The APK builds, the JVM/Robolectric tests pass and manual emulator passes worked (see "Emulator run"). The camera hand-off, ML Kit OCR on a real photo, the Google Custom Tab round-trip and the PDF save dialog are **untested**. The iOS app was written on Windows, so nobody has run it by hand on a simulator or an iPhone. It is only built and tested by CI on a macOS runner (see [iOS app](#ios-app)).
- The Android project builds a **debug** APK. No release signing, Play Store listing or app icon artwork beyond a simple vector icon.
- **Hosted live research is blocked by sf.gov** from the container's IP (HTTP 202 challenge). The hosted app therefore serves the 2026-12-04 snapshot of the Rent Board passages and rate table, labelled as such. Local runs retrieve live. `CONTEXT_DEV_API_KEY` is the remedy and **was verified on the hosted app on 2026-12-04**: with the key set, the two rule pages sf.gov serves through its challenge (rental laws, how rent increases work) came back live via Context.dev (reported as `via: context.dev`), giving 11 of 19 rules live. The banked-rent, current-rates and rate-table PDF pages were not retrieved (direct fetch got the HTTP 202 challenge and Context.dev returned no usable content), so those use the dated snapshot, labelled as such.
- **OpenAI** extraction was verified on the hosted app against the fictional sample (the response named model `gpt-4o-mini-2024-07-18` and method `openai+heuristic`). OpenAI **letter polish** and OpenAI extraction on a **real photo** have not been exercised. Runware is unused.
- **Photo OCR (in-browser tesseract.js from jsDelivr) has not been exercised in a real browser session.** PDFs with a text layer and the sample work end to end; scanned PDFs with no text layer and photos depend on OpenAI or browser OCR.
- **amlegal and leginfo (SF Rent Ordinance, Civil Code) are not machine-retrievable** (Cloudflare challenge in automated clients). Those three rules are shown as labelled paraphrases with links. The links were not verified in a normal browser session by automation.
- **San Francisco only,** residential rent-increase notices only. Coverage rules the engine cannot decide from your inputs are reported as unknown rather than guessed.
- The engine encodes the Rent Board's published rules as of 2026-12-04. Rules, rates and a pending change to banking limits can change; always confirm with the Rent Board (https://www.sf.gov/departments/rent-board).
- No email/SMS: letters are copied or downloaded and sent by the user.
- Test accounts created while verifying the hosted deployment (`judge*@example.com`, `smoke-*@example.com`, `probe@example.com`) may still exist on the hosted backend; they hold only the fictional sample.

## License

No open-source license has been chosen yet (all rights reserved by default). The sample notice is entirely fictional.
