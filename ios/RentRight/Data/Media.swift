import Foundation
import UIKit
import Vision

struct MediaError: Error, LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

/// Prepares what the user picked: PDFs are checked, photos are re-encoded as upright JPEGs so phone photos stay under the
/// upload limit, and on-device Vision text recognition reads photos (the server then parses the recognised text).
enum Media {
    static let maxEdge: CGFloat = 2400

    static func prepare(pdfOrImage data: Data, name: String, maxBytes: Int) throws -> Picked {
        if data.starts(with: Array("%PDF-".utf8)) {
            if data.count > maxBytes { throw MediaError(message: "That PDF is larger than \(maxBytes / (1024 * 1024)) MB. Try a smaller file.") }
            return Picked(bytes: data, mime: "application/pdf", name: name.lowercased().hasSuffix(".pdf") ? name : name + ".pdf")
        }
        return try prepare(image: data, name: name, maxBytes: maxBytes)
    }

    static func prepare(image data: Data, name: String, maxBytes: Int) throws -> Picked {
        guard let img = UIImage(data: data), img.size.width > 0, img.size.height > 0 else {
            throw MediaError(message: "Upload a PDF or a photo (JPEG, PNG or HEIC).")
        }
        let longest = max(img.size.width, img.size.height)
        let scale = longest > maxEdge ? maxEdge / longest : 1
        let size = CGSize(width: (img.size.width * scale).rounded(), height: (img.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1 // pixels, not points
        let upright = UIGraphicsImageRenderer(size: size, format: format).image { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
        var quality: CGFloat = 0.88
        var out = upright.jpegData(compressionQuality: quality) ?? Data()
        while out.count > maxBytes && quality > 0.4 {
            quality -= 0.15
            out = upright.jpegData(compressionQuality: quality) ?? Data()
        }
        if out.isEmpty || out.count > maxBytes { throw MediaError(message: "That photo is too large to upload. Try a smaller one.") }
        let base = (name as NSString).deletingPathExtension
        return Picked(bytes: out, mime: "image/jpeg", name: (base.isEmpty ? "notice" : base) + ".jpg")
    }

    /// Text recognised in an (upright) photo, one line per recognised line. Language correction is off so digits aren't "fixed".
    static func recognise(_ data: Data) async throws -> String {
        guard let cg = UIImage(data: data)?.cgImage else { throw MediaError(message: "That photo couldn't be read.") }
        return try await withCheckedThrowingContinuation { (cont: CheckedContinuation<String, Error>) in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = false
                let handler = VNImageRequestHandler(cgImage: cg, options: [:])
                do {
                    try handler.perform([request])
                    let observations = request.results ?? []
                    let lines = observations.compactMap { $0.topCandidates(1).first?.string }
                    cont.resume(returning: lines.joined(separator: "\n"))
                } catch {
                    cont.resume(throwing: error)
                }
            }
        }
    }
}
