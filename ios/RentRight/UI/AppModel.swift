import Foundation
import SwiftUI
import AuthenticationServices

enum Route: Hashable {
    case review(String)
    case report(String)
    case letters(String)
    case letter(String)
}

enum SessionState { case checking, signedIn, signedOut }

/// All app state and the actions that change it. One object so the screens stay simple.
@MainActor
final class AppModel: ObservableObject {
    static let defaultBaseURL = "https://rentright-42a8fed2.apps.lingcode.app"

    let backend: Backend
    private let google = GoogleSignIn()

    @Published var session: SessionState = .checking
    @Published var busy: String?
    @Published var message: String?
    @Published var authError: String?
    @Published var authNotice: String?
    @Published var config: ServerConfig?

    @Published var analyses: [AnalysisSummary]?
    @Published var listError: String?
    @Published var pendingDelete: String?

    @Published var path: [Route] = []
    @Published var detail: AnalysisDetail?
    @Published var detailError: String?
    @Published var selectedLetterId: String?

    @Published var form = NewForm()
    @Published var picked: Picked?
    @Published var review: ReviewData?
    @Published var reviewId: String?
    @Published var fieldErrors: [String: String] = [:]

    @Published var demoOpen = false
    @Published var demoInfo: DemoInfo?
    @Published var demoResult: DemoResult?
    @Published var demoError: String?

    init(backend: Backend? = nil) {
        if let backend = backend {
            self.backend = backend
        } else {
            let tokens = KeychainTokenStore()
            let url = (Bundle.main.object(forInfoDictionaryKey: "RRBaseURL") as? String) ?? AppModel.defaultBaseURL
            self.backend = Backend(api: ApiClient(baseURL: url, tokens: tokens), tokens: tokens)
        }
        self.backend.api.onSessionExpired = { [weak self] in
            Task { @MainActor in self?.backendSignedOut("Your session expired. Please sign in again.") }
        }
    }

    // MARK: start-up

    func start() async {
        config = try? await backend.config()
        guard backend.isSignedIn else { session = .signedOut; return }
        do {
            session = try await backend.me() ? .signedIn : .signedOut
        } catch {
            session = .signedIn // offline: keep the stored session; the next call reports the network problem
        }
        if session == .signedIn { await refreshList() }
    }

    private func backendSignedOut(_ notice: String) {
        session = .signedOut
        authNotice = notice
        analyses = nil; detail = nil; review = nil; path = []
    }

    func friendly(_ error: Error) -> String {
        guard let e = error as? ApiError else { return error.localizedDescription }
        if e.status == 0 { return e.message }
        if e.status == 429 { return "Too many requests. Please wait a minute and try again." }
        if e.status >= 500 { return "RentRight had a problem on its side. Try again in a moment." }
        return e.message
    }

    func say(_ text: String) { message = text }

    // MARK: no-account demo

    func openDemo() {
        demoOpen = true; demoResult = nil; demoError = nil
        if demoInfo != nil { return }
        Task {
            busy = "Loading the sample notice…"
            do { demoInfo = try await backend.demoInfo() } catch { demoError = friendly(error) }
            busy = nil
        }
    }

    func resetDemoResult() { demoResult = nil; demoError = nil }
    func closeDemo() { demoOpen = false; demoResult = nil; demoError = nil }

    func runDemo(rentControlled: String) {
        Task {
            busy = "Reading the notice and checking the rules and sources… this can take a few seconds."
            demoError = nil
            do { demoResult = try await backend.demoRun(rentControlled: rentControlled) } catch { demoError = friendly(error) }
            busy = nil
        }
    }

    // MARK: auth

    func signIn(email: String, password: String) { authenticate { try await self.backend.signIn(email: email, password: password) } }
    func signUp(email: String, password: String) { authenticate { try await self.backend.signUp(email: email, password: password) } }

    private func authenticate(_ call: @escaping () async throws -> Void) {
        Task {
            busy = "Signing in…"; authError = nil; authNotice = nil
            do { try await call(); session = .signedIn; await refreshList() } catch { authError = friendly(error) }
            busy = nil
        }
    }

    func startGoogle() {
        guard let url = URL(string: backend.googleStartURL) else { return }
        authError = nil
        google.start(url: url) { [weak self] callback, error in
            Task { @MainActor in
                guard let self = self else { return }
                if let callback = callback { self.handleAuthLink(callback); return }
                if let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin { return }
                self.authError = "Google sign-in didn't finish."
            }
        }
    }

    /// Handles rentright://auth?token=… or ?error=… delivered by the Google sign-in redirect.
    func handleAuthLink(_ url: URL) {
        guard url.scheme == "rentright", url.host == "auth" else { return }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let token = items.first { $0.name == "token" }?.value
        let err = items.first { $0.name == "error" }?.value
        Task {
            guard let token = token, !token.isEmpty else {
                switch err {
                case nil: authError = "Google sign-in didn't finish."
                case "google_unavailable": authError = "Google sign-in isn't available right now. Use email and password."
                default: authError = "Google sign-in failed (\(err ?? "")). Try again or use email and password."
                }
                return
            }
            busy = "Signing in…"; authError = nil
            do { try await backend.adoptToken(token); session = .signedIn; await refreshList() } catch { authError = friendly(error) }
            busy = nil
        }
    }

    func signOut() {
        Task {
            busy = "Signing out…"
            await backend.signOut()
            busy = nil
            backendSignedOut("You're signed out.")
        }
    }

    // MARK: list

    func refreshList() async {
        do { analyses = try await backend.listAnalyses(); listError = nil } catch { listError = friendly(error) }
    }

    func deleteAnalysis(_ id: String) {
        Task {
            busy = "Deleting…"
            do {
                try await backend.deleteAnalysis(id)
                analyses = analyses?.filter { $0.id != id }
                if detail?.id == id { detail = nil }
                path = []
                say("Deleted, including its uploaded file and letters.")
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    // MARK: new analysis

    func loadSample() {
        Task {
            busy = "Loading the fictional sample…"
            do {
                let bytes = try await backend.downloadSampleNotice()
                picked = Picked(bytes: bytes, mime: "application/pdf", name: "fictional-sample-notice.pdf")
                form.lastIncreaseDate = "2025-03-01"
                say("Sample loaded. Last increase set to 2025-03-01.")
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    func pick(data: Data, name: String) {
        busy = "Preparing your file…"
        let max = config?.maxUploadBytes ?? 5 * 1024 * 1024
        do { picked = try Media.prepare(pdfOrImage: data, name: name, maxBytes: max) }
        catch { say(error.localizedDescription) }
        busy = nil
    }

    func pick(photo: Data) {
        busy = "Preparing your photo…"
        let max = config?.maxUploadBytes ?? 5 * 1024 * 1024
        do { picked = try Media.prepare(image: photo, name: "notice", maxBytes: max) }
        catch { say(error.localizedDescription) }
        busy = nil
    }

    func resetNew() { form = NewForm(); picked = nil }

    /// Create the analysis, upload the notice (if any), read it, and open the review screen.
    func readNotice() {
        let f = form, p = picked
        Task {
            busy = p != nil ? "Reading your notice…" : "Starting…"
            var id: String?
            do {
                let newId = try await backend.createAnalysis(inputs: f.toInputs())
                id = newId
                var result: UploadResult?
                if let p = p {
                    var up = try await backend.uploadDocument(analysisId: newId, data: p.bytes, mime: p.mime, filename: p.name)
                    if up.needsClientOcr && p.isImage {
                        busy = "Reading the text on your photo…"
                        up = await ocr(newId, p, up)
                    }
                    result = up
                }
                openReview(newId, result?.review ?? ReviewData.fromInputs(f.toInputs()))
                resetNew()
                await refreshList()
            } catch {
                if let id = id { _ = try? await backend.deleteAnalysis(id) }
                say(friendly(error))
            }
            busy = nil
        }
    }

    private func ocr(_ id: String, _ p: Picked, _ up: UploadResult) async -> UploadResult {
        func withNote(_ note: String) -> UploadResult {
            var u = up
            u.review.notes.append(note)
            return u
        }
        let text: String
        do { text = try await Media.recognise(p.bytes) } catch {
            return withNote("Reading text from the photo failed on this device. Enter the details below by hand.")
        }
        do { return try await backend.submitOcrText(analysisId: id, text: text, document: up.document) }
        catch let e as ApiError where e.status == 422 { return withNote(e.message) }
        catch { return withNote("The recognised text couldn't be sent. Enter the details below by hand.") }
    }

    private func openReview(_ id: String, _ data: ReviewData) {
        reviewId = id; review = data; fieldErrors = [:]
        path = path.filter { if case .review = $0 { return false } else { return true } } + [.review(id)]
    }

    // MARK: review

    func editField(_ key: String, _ value: String) {
        guard var r = review else { return }
        r.fields[key] = value
        r.provenance[key] = "entered"
        review = r
        fieldErrors[key] = nil
    }

    func editReasons(_ text: String) {
        review?.reasons = text.components(separatedBy: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    func addCharge() { review?.charges.append(ChargeLine(description: "", amount: "")) }
    func removeCharge(_ id: UUID) { review?.charges.removeAll { $0.id == id } }
    func setBanked(_ v: Bool) { review?.bankedReferenced = v }

    func analyse() {
        guard let id = reviewId, let r = review else { return }
        Task {
            busy = "Checking the rules and sources… this can take a few seconds."
            fieldErrors = [:]
            do {
                _ = try await backend.analyse(analysisId: id, review: r)
                detail = try await backend.getAnalysis(id)
                path = path.filter { if case .review = $0 { return false } else { return true } } + [.report(id)]
                await refreshList()
            } catch let e as ApiError where !e.fields.isEmpty {
                var m: [String: String] = [:]
                for f in e.fields { m[f.field] = f.message }
                fieldErrors = m
                say("Some details need fixing.")
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    // MARK: reopen

    func open(_ id: String) {
        Task {
            busy = "Opening…"
            do {
                let d = try await backend.getAnalysis(id)
                detail = d; detailError = nil
                if d.report != nil { path.append(.report(id)) } else { openReview(id, reviewFromDetail(d)) }
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    func editAgain() {
        guard let d = detail else { return }
        openReview(d.id, reviewFromDetail(d))
        path = path.filter { if case .report = $0 { return false } else { return true } }
    }

    private func reviewFromDetail(_ d: AnalysisDetail) -> ReviewData {
        let base = d.confirmedFields ?? d.extractedFields ?? JSON(nil)
        var merged: [String: Any] = (base.raw as? [String: Any]) ?? [:]
        if d.confirmedFields == nil { for k in d.inputs.keys { merged[k] = d.inputs[k].raw } }
        var prov = JSON(nil)
        if let p = d.confirmedProvenance { prov = p }
        return ReviewData.fromFields(JSON(merged), provenance: prov, conflicts: [], notes: d.extractionNotes, missing: d.extractionMissing, method: d.extractionMethod)
    }

    func refreshDetail(_ id: String) async {
        do { detail = try await backend.getAnalysis(id); detailError = nil } catch { detailError = friendly(error) }
    }

    func ensureDetail(_ id: String) async {
        if detail?.id != id { await refreshDetail(id) }
    }

    // MARK: letters

    func draftLetter(analysisId: String, name: String, address: String, polish: Bool) {
        Task {
            busy = polish ? "Drafting and smoothing the wording…" : "Drafting…"
            do {
                let (letter, note) = try await backend.createLetter(analysisId: analysisId, senderName: name.trimmingCharacters(in: .whitespaces), senderAddress: address.trimmingCharacters(in: .whitespaces), polish: polish)
                await refreshDetail(analysisId)
                selectedLetterId = letter.id
                path.append(.letter(letter.id))
                if let note = note { say(note) }
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    func saveLetter(_ letter: Letter, body: String, saved: Bool) {
        Task {
            busy = "Saving…"
            do {
                _ = try await backend.updateLetter(id: letter.id, body: body, saved: saved)
                await refreshDetail(letter.analysisId)
                say("Saved to history.")
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    func deleteLetter(_ letter: Letter) {
        Task {
            busy = "Deleting…"
            do {
                try await backend.deleteLetter(letter.id)
                await refreshDetail(letter.analysisId)
                path.removeAll { $0 == .letter(letter.id) }
            } catch { say(friendly(error)) }
            busy = nil
        }
    }

    /// Downloads the letter PDF to a temporary file and returns its URL for the share sheet.
    func letterPdfFile(_ letter: Letter) async -> URL? {
        busy = "Preparing the PDF…"
        defer { busy = nil }
        do {
            let data = try await backend.letterPdf(letter.id)
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("rentright-letter-\(Format.safeFilename(String(letter.id.prefix(8)))).pdf")
            try data.write(to: url, options: .atomic)
            return url
        } catch { say(friendly(error)); return nil }
    }
}

/// Runs the Google sign-in in the system browser sheet and hands back the rentright://auth callback.
final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var current: ASWebAuthenticationSession?

    func start(url: URL, completion: @escaping (URL?, Error?) -> Void) {
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "rentright") { [weak self] callback, error in
            self?.current = nil
            completion(callback, error)
        }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = false
        current = s
        s.start()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap { $0.windows }.first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }
}
