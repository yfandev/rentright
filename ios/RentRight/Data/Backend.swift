import Foundation

/// Every call the app makes, one function per server endpoint.
final class Backend {
    let api: ApiClient
    private let tokens: TokenStore

    init(api: ApiClient, tokens: TokenStore) {
        self.api = api
        self.tokens = tokens
    }

    var isSignedIn: Bool { tokens.token != nil }

    func config() async throws -> ServerConfig {
        let o = try await api.get("/api/config")
        return ServerConfig(
            googleEnabled: o["providers"]["google"].bool,
            openaiConfigured: o["sponsors"]["openai"]["configured"].bool,
            contextDevConfigured: o["sponsors"]["contextDev"]["configured"].bool,
            paymentsEnabled: o["billing"]["enabled"].bool,
            maxUploadBytes: Int(o["maxUploadBytes"].int64 ?? 5 * 1024 * 1024)
        )
    }

    // MARK: auth

    func signUp(email: String, password: String) async throws { try await authenticate("/api/auth/signup", email, password) }
    func signIn(email: String, password: String) async throws { try await authenticate("/api/auth/signin", email, password) }

    private func authenticate(_ path: String, _ email: String, _ password: String) async throws {
        let o = try await api.post(path, ["email": email.trimmingCharacters(in: .whitespaces), "password": password])
        guard let token = o["token"].str else {
            throw ApiError(status: 500, code: "no_token", message: "The server did not return a session. Please try again.")
        }
        tokens.token = token
    }

    /// Called with the token delivered by the Google sign-in redirect. Verified with the server before it is kept.
    func adoptToken(_ token: String) async throws {
        let previous = tokens.token
        tokens.token = token
        do { _ = try await api.get("/api/me") } catch {
            tokens.token = previous
            throw error
        }
    }

    var googleStartURL: String { api.baseURL + "/api/auth/google?app=ios" }

    func signOut() async {
        _ = try? await api.post("/api/auth/signout")
        tokens.token = nil
    }

    func me() async throws -> Bool {
        do { _ = try await api.get("/api/me"); return true } catch let e as ApiError {
            if e.status == 401 { return false }
            throw e
        }
    }

    // MARK: analyses

    func listAnalyses() async throws -> [AnalysisSummary] { try await api.get("/api/analyses")["analyses"].list(AnalysisSummary.from) }

    func createAnalysis(inputs: [String: String]) async throws -> String {
        let o = try await api.post("/api/analyses", ["inputs": inputs])
        guard let id = o["id"].str else { throw ApiError(status: 500, code: "bad_response", message: "Unexpected server response.") }
        return id
    }

    func getAnalysis(_ id: String) async throws -> AnalysisDetail { AnalysisDetail.from(try await api.get("/api/analyses/\(id)")) }

    func deleteAnalysis(_ id: String) async throws { _ = try await api.delete("/api/analyses/\(id)") }

    // MARK: documents / extraction

    func uploadDocument(analysisId: String, data: Data, mime: String, filename: String) async throws -> UploadResult {
        let o = try await api.upload("/api/analyses/\(analysisId)/documents", data: data, contentType: mime, filename: filename)
        let d = o["document"]
        let doc = d.isObject ? DocumentInfo(id: d["id"].str ?? "", filename: d["filename"].str ?? filename, mimeType: d["mimeType"].str ?? mime) : DocumentInfo(id: "", filename: filename, mimeType: mime)
        return parseExtraction(o, doc)
    }

    func submitOcrText(analysisId: String, text: String, document: DocumentInfo) async throws -> UploadResult {
        let o = try await api.post("/api/analyses/\(analysisId)/extract-text", jsonBody([("text", text), ("documentId", document.id.isEmpty ? nil : document.id)]))
        return parseExtraction(o, document)
    }

    func downloadDocument(analysisId: String, documentId: String) async throws -> Data {
        try await api.bytes("/api/analyses/\(analysisId)/documents/\(documentId)")
    }

    // MARK: no-account demo (nothing is stored server-side)

    func demoInfo() async throws -> DemoInfo { DemoInfo.from(try await api.get("/api/demo")) }

    func demoRun(rentControlled: String) async throws -> DemoResult {
        DemoResult.from(try await api.post("/api/demo/run", ["rentControlled": rentControlled]))
    }

    func downloadSampleNotice() async throws -> Data { try await api.bytes("/samples/fictional-notice.pdf") }

    private func parseExtraction(_ o: JSON, _ doc: DocumentInfo) -> UploadResult {
        let ex = o["extraction"]
        let conflicts = o["conflicts"].list { c in
            "\(c["field"].str ?? ""): the notice says \(c["notice"].str ?? ""), you entered \(c["entered"].str ?? "")"
        }
        let review = ReviewData.fromFields(o["fields"], provenance: o["provenance"], conflicts: conflicts, notes: ex["notes"].strings, missing: ex["missingInformation"].strings, method: ex["method"].str)
        return UploadResult(document: doc, review: review, needsClientOcr: ex["needsClientOcr"].bool, notNotice: ex["notNotice"].bool)
    }

    // MARK: analyse

    func analyse(analysisId: String, review: ReviewData) async throws -> Report {
        let body: [String: Any] = ["fields": Backend.fieldsJson(review), "provenance": review.provenance]
        let o = try await api.post("/api/analyses/\(analysisId)/analyse", body)
        guard o["report"].isObject else { throw ApiError(status: 500, code: "bad_response", message: "The server returned no report.") }
        return Report.from(o["report"])
    }

    // MARK: letters

    func createLetter(analysisId: String, senderName: String, senderAddress: String, polish: Bool) async throws -> (Letter, String?) {
        let o = try await api.post("/api/analyses/\(analysisId)/letters", jsonBody([
            ("senderName", senderName.isEmpty ? nil : senderName), ("senderAddress", senderAddress.isEmpty ? nil : senderAddress), ("polish", polish),
        ]))
        return (Letter.from(o["letter"]), o["note"].str)
    }

    func updateLetter(id: String, body: String, saved: Bool? = nil) async throws -> Letter {
        Letter.from(try await api.put("/api/letters/\(id)", jsonBody([("body", body), ("saved", saved)]))["letter"])
    }

    func deleteLetter(_ id: String) async throws { _ = try await api.delete("/api/letters/\(id)") }

    func letterPdf(_ id: String) async throws -> Data { try await api.bytes("/api/letters/\(id)/pdf") }

    /// Build the field payload the server validates. Blank values are omitted so the server reports them as missing, never as zero.
    static func fieldsJson(_ r: ReviewData) -> [String: Any] {
        var o: [String: Any] = [:]
        for (k, v) in r.fields {
            let t = v.trimmingCharacters(in: .whitespacesAndNewlines)
            if !t.isEmpty && t != "unknown" { o[k] = t }
        }
        let reasons = r.reasons.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        if !reasons.isEmpty { o["reasons"] = reasons }
        let charges = r.charges.filter { !$0.description.trimmingCharacters(in: .whitespaces).isEmpty }
        if !charges.isEmpty {
            o["additionalCharges"] = charges.map { c -> [String: Any] in
                jsonBody([("description", c.description.trimmingCharacters(in: .whitespaces)), ("amount", c.amount.trimmingCharacters(in: .whitespaces).isEmpty ? nil : c.amount.trimmingCharacters(in: .whitespaces))])
            }
        }
        if r.bankedReferenced { o["bankedReferenced"] = true }
        return o
    }
}
