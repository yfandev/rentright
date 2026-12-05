import SwiftUI
import UIKit

struct RRCard<Content: View>: View {
    let fill: Color
    let content: Content

    init(fill: Color = RR.card, @ViewBuilder content: () -> Content) {
        self.fill = fill
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 18).fill(fill))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(RR.border, lineWidth: 1))
    }
}

struct PrimaryButton: View {
    let title: String
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).fontWeight(.bold).frame(maxWidth: .infinity).padding(.vertical, 14)
        }
        .foregroundColor(RR.ink)
        .background(RoundedRectangle(cornerRadius: 14).fill(RR.primary.opacity(enabled ? 1 : 0.5)))
        .disabled(!enabled)
    }
}

struct SecondaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).fontWeight(.semibold).frame(maxWidth: .infinity).padding(.vertical, 12)
        }
        .foregroundColor(RR.accentDark)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(RR.border, lineWidth: 1.5))
    }
}

struct LinkButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(title, action: action).font(.subheadline.weight(.semibold)).foregroundColor(RR.accentDark)
    }
}

enum BannerKind { case info, warn, error, ok }

struct Banner: View {
    let text: String
    var kind: BannerKind = .info

    private var colors: (Color, Color) {
        switch kind {
        case .info: return (RR.primarySoft, RR.ink)
        case .warn: return (RR.warnBg, RR.warn)
        case .error: return (RR.badBg, RR.bad)
        case .ok: return (RR.okBg, RR.ok)
        }
    }

    var body: some View {
        Text(text)
            .font(.subheadline)
            .foregroundColor(colors.1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 12).fill(colors.0))
    }
}

struct Tag: View {
    let text: String
    var bg: Color = RR.primarySoft
    var fg: Color = RR.accentDark

    var body: some View {
        Text(text).font(.caption.weight(.semibold)).foregroundColor(fg)
            .padding(.horizontal, 10).padding(.vertical, 4)
            .background(Capsule().fill(bg))
    }
}

struct StatusBadge: View {
    let status: ResultStatus
    let label: String

    var body: some View {
        let (bg, fg, icon): (Color, Color, String) = {
            switch status {
            case .supported: return (RR.okBg, RR.ok, "checkmark.circle.fill")
            case .needsInfo: return (RR.warnBg, RR.warn, "info.circle.fill")
            case .potentialIssue: return (RR.badBg, RR.bad, "exclamationmark.triangle.fill")
            }
        }()
        HStack(spacing: 6) {
            Image(systemName: icon)
            Text(label).fontWeight(.bold)
        }
        .foregroundColor(fg)
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(Capsule().fill(bg))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Result: \(label)")
    }
}

struct SectionCard<Content: View>: View {
    let number: Int
    let title: String
    let content: Content

    init(_ number: Int, _ title: String, @ViewBuilder content: () -> Content) {
        self.number = number
        self.title = title
        self.content = content()
    }

    var body: some View {
        RRCard {
            Text("\(number). \(title)").font(.headline).foregroundColor(RR.accentDark)
            content
        }
    }
}

struct KeyValue: View {
    let key: String
    let value: String?

    init(_ key: String, _ value: String?) {
        self.key = key
        self.value = value
    }

    var body: some View {
        if let v = value, !v.isEmpty, v != "-" {
            HStack(alignment: .top) {
                Text(key).font(.subheadline).foregroundColor(RR.inkSoft).frame(width: 120, alignment: .leading)
                Text(v).font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

struct RRField: View {
    let label: String
    @Binding var text: String
    var hint: String? = nil
    var error: String? = nil
    var keyboard: UIKeyboardType = .default
    var minLines = 1

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.subheadline.weight(.semibold))
            Group {
                if minLines > 1 {
                    TextField("", text: $text, axis: .vertical).lineLimit(minLines...20)
                } else {
                    TextField("", text: $text).lineLimit(1)
                }
            }
            .keyboardType(keyboard)
            .autocorrectionDisabled(keyboard != .default)
            .padding(10)
            .background(RoundedRectangle(cornerRadius: 12).fill(Color.white))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(error == nil ? RR.border : RR.bad, lineWidth: error == nil ? 1 : 2))
            if let e = error { Text(e).font(.caption).foregroundColor(RR.bad) }
            else if let h = hint { Text(h).font(.caption).foregroundColor(RR.inkSoft) }
        }
    }
}

struct RRSelect: View {
    let label: String
    @Binding var value: String
    let options: [(String, String)]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.subheadline.weight(.semibold))
            Picker(label, selection: $value) {
                ForEach(options, id: \.0) { Text($0.1).tag($0.0) }
            }
            .pickerStyle(.menu)
            .tint(RR.accentDark)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 6).padding(.vertical, 4)
            .background(RoundedRectangle(cornerRadius: 12).fill(Color.white))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(RR.border, lineWidth: 1))
        }
    }
}

struct BusyOverlay: View {
    let text: String

    var body: some View {
        ZStack {
            Color.black.opacity(0.25).ignoresSafeArea()
            VStack(spacing: 12) {
                ProgressView().tint(RR.accentDark)
                Text(text).font(.subheadline).multilineTextAlignment(.center).foregroundColor(RR.ink)
            }
            .padding(20)
            .frame(maxWidth: 280)
            .background(RoundedRectangle(cornerRadius: 16).fill(Color.white))
        }
        .transition(.opacity)
    }
}

let selectRentControlled: [(String, String)] = [("unknown", "Not sure"), ("yes", "Yes"), ("no", "No")]
let selectUnitType: [(String, String)] = [("unknown", "Not sure"), ("apartment", "Apartment or multi-unit"), ("single_family", "Single-family home"), ("condo", "Condominium")]
let selectDelivery: [(String, String)] = [("unknown", "Not sure"), ("personal", "Handed to me / posted on the door"), ("mail", "Sent by mail")]

/// Share sheet for the letter PDF.
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// System camera. Only offered when a camera exists (not on the Simulator).
struct CameraPicker: UIViewControllerRepresentable {
    let onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let p = UIImagePickerController()
        p.sourceType = .camera
        p.delegate = context.coordinator
        return p
    }

    func updateUIViewController(_ vc: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let img = info[.originalImage] as? UIImage { parent.onImage(img) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
