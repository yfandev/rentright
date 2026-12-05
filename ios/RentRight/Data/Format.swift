import Foundation

enum Format {
    /// 123456 -> "$1,234.56". nil stays "-" so a missing value is never shown as $0.00.
    static func cents(_ c: Int64?) -> String {
        guard let c = c else { return "-" }
        let a = c < 0 ? -c : c
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "en_US")
        f.maximumFractionDigits = 0
        let dollars = f.string(from: NSNumber(value: a / 100)) ?? "\(a / 100)"
        return (c < 0 ? "-$" : "$") + dollars + String(format: ".%02d", Int(a % 100))
    }

    /// 300 basis points -> "3.00%".
    static func bps(_ b: Int64?) -> String {
        guard let b = b else { return "-" }
        let a = b < 0 ? -b : b
        return (b < 0 ? "-" : "") + String(format: "%d.%02d%%", Int(a / 100), Int(a % 100))
    }

    private static func formatter(_ pattern: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = pattern
        return f
    }

    /// "2026-03-01" -> "March 1, 2026"; anything else is returned unchanged.
    static func date(_ iso: String?) -> String {
        guard let iso = iso, !iso.isEmpty else { return "-" }
        guard let d = formatter("yyyy-MM-dd").date(from: String(iso.prefix(10))) else { return iso }
        let out = formatter("MMMM d, yyyy")
        out.locale = Locale(identifier: "en_US")
        return out.string(from: d)
    }

    static func dateTime(_ iso: String?) -> String {
        guard let iso = iso, !iso.isEmpty else { return "-" }
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        guard let d = withFraction.date(from: iso) ?? plain.date(from: iso) else { return iso }
        let out = DateFormatter()
        out.locale = Locale(identifier: "en_US")
        out.dateStyle = .medium
        out.timeStyle = .short
        return out.string(from: d)
    }

    static func safeFilename(_ name: String) -> String {
        let cleaned = String(name.map { ($0.isLetter || $0.isNumber || $0 == "." || $0 == "-" || $0 == "_" || $0 == " ") ? $0 : "_" }.prefix(80))
        return cleaned.isEmpty ? "rentright-letter" : cleaned
    }
}
