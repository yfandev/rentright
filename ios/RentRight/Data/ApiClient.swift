import Foundation
import Security

struct FieldError {
    let field: String
    let message: String
}

/// An error from the RentRight server (or the network). `status` is 0 for connectivity failures.
struct ApiError: Error, LocalizedError {
    let status: Int
    let code: String?
    let message: String
    var fields: [FieldError] = []
    var errorDescription: String? { message }
}

protocol TokenStore: AnyObject {
    var token: String? { get set }
}

/// Session token in the iOS Keychain: this device only, never synced or included in backups.
final class KeychainTokenStore: TokenStore {
    private let service = "com.rentright.app"
    private let account = "session-token"

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    var token: String? {
        get {
            var q = query
            q[kSecReturnData as String] = true
            q[kSecMatchLimit as String] = kSecMatchLimitOne
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
            return String(data: data, encoding: .utf8)
        }
        set {
            SecItemDelete(query as CFDictionary)
            guard let value = newValue, let data = value.data(using: .utf8) else { return }
            var q = query
            q[kSecValueData as String] = data
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(q as CFDictionary, nil)
        }
    }
}

/// Thin client for this app's own server. The app never holds third-party API keys: the server calls OpenAI and Context.dev.
/// Requests carry the session token as a Bearer header; "X-RR-Client: ios" tells the server to return that token in the
/// sign-in response body (browsers get an HttpOnly cookie instead).
final class ApiClient {
    let baseURL: String
    private let tokens: TokenStore
    private let session: URLSession
    /// Called when the server rejects a token we were holding (expired or revoked).
    var onSessionExpired: () -> Void = {}

    init(baseURL: String, tokens: TokenStore, session: URLSession? = nil) {
        var b = baseURL
        while b.hasSuffix("/") { b.removeLast() }
        self.baseURL = b
        self.tokens = tokens
        if let session = session {
            self.session = session
        } else {
            let cfg = URLSessionConfiguration.ephemeral
            cfg.timeoutIntervalForRequest = 60 // analysis can take a few seconds while sources are researched
            cfg.httpCookieStorage = nil
            cfg.httpShouldSetCookies = false
            self.session = URLSession(configuration: cfg)
        }
    }

    func get(_ path: String) async throws -> JSON { try await json("GET", path, nil) }
    func post(_ path: String, _ body: [String: Any] = [:]) async throws -> JSON { try await json("POST", path, body) }
    func put(_ path: String, _ body: [String: Any]) async throws -> JSON { try await json("PUT", path, body) }
    func delete(_ path: String) async throws -> JSON { try await json("DELETE", path, nil) }

    func json(_ method: String, _ path: String, _ body: [String: Any]?) async throws -> JSON {
        var data: Data? = nil
        if let body = body { data = try? JSONSerialization.data(withJSONObject: body) }
        var req = try build(method, path)
        if let data = data {
            req.httpBody = data
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        let (code, bytes) = try await exec(req)
        let parsed = JSON(data: bytes)
        if !(200...299).contains(code) { throw toError(code, parsed) }
        return parsed
    }

    /// Download raw bytes (letter PDF, stored document, sample notice).
    func bytes(_ path: String) async throws -> Data {
        let (code, bytes) = try await exec(try build("GET", path))
        if !(200...299).contains(code) { throw toError(code, JSON(data: bytes)) }
        return bytes
    }

    /// Upload a document as a raw body; the server verifies the type from the bytes.
    func upload(_ path: String, data: Data, contentType: String, filename: String) async throws -> JSON {
        var req = try build("POST", path)
        req.httpBody = data
        req.setValue(contentType, forHTTPHeaderField: "Content-Type")
        let encoded = filename.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? "notice"
        req.setValue(encoded, forHTTPHeaderField: "X-Filename")
        let (code, bytes) = try await exec(req)
        let parsed = JSON(data: bytes)
        if !(200...299).contains(code) { throw toError(code, parsed) }
        return parsed
    }

    private func build(_ method: String, _ path: String) throws -> URLRequest {
        guard let url = URL(string: baseURL + path) else {
            throw ApiError(status: 0, code: "bad_url", message: "Something is wrong with the server address.")
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("ios", forHTTPHeaderField: "X-RR-Client")
        req.setValue("application/json, application/pdf, */*", forHTTPHeaderField: "Accept")
        if let t = tokens.token { req.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        if method == "POST" || method == "PUT" { req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type") }
        return req
    }

    private func exec(_ req: URLRequest) async throws -> (Int, Data) {
        let hadToken = tokens.token != nil
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            if (error as? URLError)?.code == .cancelled { throw error }
            throw ApiError(status: 0, code: "network", message: "Can't reach RentRight. Check your connection and try again.")
        }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        // A 401 on an authenticated call means our token is no longer valid; sign-in failures go to the form instead.
        if code == 401 && hadToken && !(req.url?.path ?? "").hasPrefix("/api/auth/") { onSessionExpired() }
        return (code, data)
    }

    private func toError(_ code: Int, _ body: JSON) -> ApiError {
        let err = body["error"]
        let fields = err["fields"].list { FieldError(field: $0["field"].str ?? "", message: $0["message"].str ?? "") }
        return ApiError(status: code, code: err["code"].str, message: err["message"].str ?? "Request failed (\(code)).", fields: fields)
    }
}
