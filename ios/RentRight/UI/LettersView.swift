import SwiftUI
import UIKit

struct LettersView: View {
    @EnvironmentObject var model: AppModel
    let id: String
    @State private var name = ""
    @State private var address = ""
    @State private var polish = false

    var body: some View {
        let letters = (model.detail?.id == id ? model.detail?.letters : nil) ?? []
        let openai = model.config?.openaiConfigured == true
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Banner(text: "RentRight never sends anything. You review the letter, then send it yourself if you choose to.", kind: .info)
                RRCard {
                    Text("Draft a new letter").font(.headline).foregroundColor(RR.accentDark)
                    Text("A polite, non-accusatory request for information that cites the sources in your report. You can edit every word.").foregroundColor(RR.inkSoft)
                    RRField(label: "Your name (for the sign-off)", text: $name)
                    RRField(label: "Your address (optional)", text: $address)
                    if openai {
                        Toggle("Smooth the wording with OpenAI (facts and citations stay the same)", isOn: $polish).font(.subheadline).tint(RR.accent)
                    } else {
                        Text("The standard template is used. OpenAI wording help isn't configured on this server.").font(.footnote).foregroundColor(RR.inkSoft)
                    }
                    PrimaryButton(title: "Draft letter") { model.draftLetter(analysisId: id, name: name, address: address, polish: polish && openai) }
                }
                if !letters.isEmpty { Text("Your letters").font(.headline) }
                ForEach(letters) { l in
                    Button { model.selectedLetterId = l.id; model.path.append(.letter(l.id)) } label: {
                        RRCard {
                            Text(l.body.components(separatedBy: "\n").first { !$0.trimmingCharacters(in: .whitespaces).isEmpty } ?? "Letter")
                                .fontWeight(.semibold).foregroundColor(RR.ink).lineLimit(1)
                            HStack(spacing: 6) {
                                if l.saved { Tag(text: "Saved") } else { Tag(text: "Draft", bg: RR.blush, fg: RR.inkSoft) }
                                Tag(text: l.generatedBy == "template" ? "Template" : "OpenAI-assisted", bg: RR.blush, fg: RR.inkSoft)
                            }
                            Text("Updated \(Format.dateTime(l.updatedAt))").font(.footnote).foregroundColor(RR.inkSoft)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .task { await model.ensureDetail(id) }
    }
}

struct LetterEditorView: View {
    @EnvironmentObject var model: AppModel
    let letterId: String
    @State private var body_ = ""
    @State private var loadedFor: String?
    @State private var confirmDelete = false
    @State private var pdfURL: URL?

    private var letter: Letter? { model.detail?.letters.first { $0.id == letterId } }

    var body: some View {
        Group {
            if let letter = letter {
                let dirty = body_ != letter.body
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Banner(text: "Nothing has been sent. Copy it or save it as a PDF, then send it yourself if you decide to.", kind: .info)
                        if letter.generatedBy != "template" {
                            Banner(text: "The wording was smoothed by OpenAI. Check that the figures and citations are still right.", kind: .warn)
                        }
                        RRField(label: "Letter text", text: $body_, minLines: 14)
                        PrimaryButton(
                            title: letter.saved && !dirty ? "Saved to history" : "Save to history",
                            enabled: body_.trimmingCharacters(in: .whitespacesAndNewlines).count >= 20 && (dirty || !letter.saved)
                        ) { model.saveLetter(letter, body: body_, saved: true) }
                        HStack(spacing: 8) {
                            SecondaryButton(title: "Copy") { UIPasteboard.general.string = body_; model.say("Letter copied.") }
                            SecondaryButton(title: "Share PDF") {
                                if dirty { model.say("Save your changes first so the PDF matches your edits.") }
                                else { Task { pdfURL = await model.letterPdfFile(letter) } }
                            }
                        }
                        SecondaryButton(title: "Delete") { confirmDelete = true }
                        Text("To regenerate, go back to Letters and draft a new one. Your edited letters are kept until you delete them.").font(.footnote).foregroundColor(RR.inkSoft)
                    }
                    .padding(16)
                }
                .onAppear { if loadedFor != letter.id { body_ = letter.body; loadedFor = letter.id } }
                .confirmationDialog("Delete this letter?", isPresented: $confirmDelete, titleVisibility: .visible) {
                    Button("Delete", role: .destructive) { model.deleteLetter(letter) }
                    Button("Keep it", role: .cancel) {}
                } message: { Text("This can't be undone.") }
                .sheet(isPresented: Binding(get: { pdfURL != nil }, set: { if !$0 { pdfURL = nil } })) {
                    if let url = pdfURL { ShareSheet(items: [url]) }
                }
            } else {
                ProgressView()
            }
        }
    }
}
