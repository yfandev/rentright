import Foundation

/// Null-safe reader over JSONSerialization output. Missing keys and wrong types read as nil / empty, never as zero.
struct JSON {
    let raw: Any?

    init(_ raw: Any?) { self.raw = raw }

    init(data: Data) {
        self.raw = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    }

    private var dict: [String: Any]? { raw as? [String: Any] }

    subscript(key: String) -> JSON { JSON(dict?[key]) }

    var isObject: Bool { dict != nil }
    var keys: [String] { dict.map { Array($0.keys) } ?? [] }
    func has(_ key: String) -> Bool { dict?[key] != nil && !(dict?[key] is NSNull) }

    var str: String? {
        if let s = raw as? String { return s }
        if let n = raw as? NSNumber {
            if CFGetTypeID(n) == CFBooleanGetTypeID() { return n.boolValue ? "true" : "false" }
            return n.stringValue
        }
        return nil
    }

    var int64: Int64? {
        if let n = raw as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() { return n.int64Value }
        if let s = raw as? String { return Int64(s) }
        return nil
    }

    var bool: Bool {
        if let n = raw as? NSNumber { return n.boolValue }
        return false
    }

    var array: [JSON] { (raw as? [Any])?.map { JSON($0) } ?? [] }

    /// Elements that are objects, mapped; non-objects are skipped.
    func list<T>(_ f: (JSON) -> T) -> [T] { array.filter { $0.isObject }.map(f) }

    var strings: [String] { array.compactMap { $0.raw as? String } }
}

/// Drops nil values so they are omitted from request bodies.
func jsonBody(_ pairs: [(String, Any?)]) -> [String: Any] {
    var out: [String: Any] = [:]
    for (k, v) in pairs { if let v = v { out[k] = v } }
    return out
}
