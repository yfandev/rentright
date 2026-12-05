import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

struct HomeView: View {
    @EnvironmentObject var model: AppModel
    @State private var photoItem: PhotosPickerItem?
    @State private var showFiles = false
    @State private var showCamera = false

    private func bind(_ keyPath: WritableKeyPath<NewForm, String>) -> Binding<String> {
        Binding(get: { model.form[keyPath: keyPath] }, set: { model.form[keyPath: keyPath] = $0 })
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Check a rent increase notice").font(.title.weight(.bold))
                Text("Add the notice, check what was read from it, and get a plain-English report with cited sources.").foregroundColor(RR.inkSoft)

                RRCard {
                    Text("1. Add your notice").font(.headline).foregroundColor(RR.accentDark)
                    if let p = model.picked {
                        Banner(text: "Ready: \(p.name)", kind: .ok)
                        LinkButton(title: "Remove") { model.picked = nil }
                    }
                    SecondaryButton(title: "Try the fictional sample") { model.loadSample() }
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        SecondaryButton(title: "Take a photo") { showCamera = true }
                    }
                    PhotosPicker(selection: $photoItem, matching: .images) {
                        Text("Choose a photo").fontWeight(.semibold).frame(maxWidth: .infinity).padding(.vertical, 12)
                    }
                    .foregroundColor(RR.accentDark)
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(RR.border, lineWidth: 1.5))
                    SecondaryButton(title: "Choose a PDF or file") { showFiles = true }
                    Text("Photos are read on this device, then only the recognised text is sent for parsing.").font(.footnote).foregroundColor(RR.inkSoft)
                }

                RRCard {
                    Text("2. Anything you already know (optional)").font(.headline).foregroundColor(RR.accentDark)
                    Text("Values you enter win over what's read from the notice.").font(.footnote).foregroundColor(RR.inkSoft)
                    RRField(label: "Rental address", text: bind(\.address))
                    HStack(spacing: 8) {
                        RRField(label: "ZIP code", text: bind(\.zip), keyboard: .numberPad)
                        RRField(label: "Year built", text: bind(\.buildYear), keyboard: .numberPad)
                    }
                    HStack(spacing: 8) {
                        RRField(label: "Current rent ($)", text: bind(\.currentRent), keyboard: .decimalPad)
                        RRField(label: "Proposed rent ($)", text: bind(\.proposedRent), keyboard: .decimalPad)
                    }
                    RRField(label: "Date of your last increase", text: bind(\.lastIncreaseDate), hint: "YYYY-MM-DD. Leave blank if there hasn't been one or you're unsure.")
                    RRSelect(label: "Known to be rent controlled?", value: bind(\.rentControlled), options: selectRentControlled)
                }

                PrimaryButton(title: "Read my notice") { model.readNotice() }

                historySection

                SecondaryButton(title: "Sign out") { model.signOut() }
                    .padding(.top, 8)
            }
            .padding(16)
        }
        .navigationTitle("RentRight")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await model.refreshList() }
        .onChange(of: photoItem) { item in
            guard let item = item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self) { model.pick(photo: data) }
                else { model.say("That photo couldn't be loaded.") }
                photoItem = nil
            }
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: [.pdf, .image]) { result in
            switch result {
            case .success(let url):
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                if let data = try? Data(contentsOf: url) { model.pick(data: data, name: url.lastPathComponent) }
                else { model.say("That file couldn't be read.") }
            case .failure:
                model.say("That file couldn't be opened.")
            }
        }
        .sheet(isPresented: $showCamera) {
            CameraPicker { image in
                if let data = image.jpegData(compressionQuality: 0.95) { model.pick(photo: data) }
            }
            .ignoresSafeArea()
        }
        .task { await model.refreshList() }
    }

    @ViewBuilder private var historySection: some View {
        Text("Your notices").font(.title3.weight(.bold)).padding(.top, 8)
        if let e = model.listError { Banner(text: e, kind: .error) }
        if let list = model.analyses {
            if list.isEmpty { Text("Nothing yet. Notices you check will appear here.").foregroundColor(RR.inkSoft) }
            ForEach(list) { a in
                Button { model.open(a.id) } label: {
                    RRCard {
                        Text(a.title).fontWeight(.semibold).foregroundColor(RR.ink).lineLimit(1)
                        HStack(spacing: 6) {
                            if let label = a.resultLabel { Tag(text: label) } else { Tag(text: "Not analysed yet", bg: RR.blush, fg: RR.inkSoft) }
                            if a.letters > 0 { Tag(text: "\(a.letters) letter\(a.letters == 1 ? "" : "s")", bg: RR.blush, fg: RR.inkSoft) }
                        }
                        if let c = a.currentRentCents, let p = a.proposedRentCents {
                            Text("\(Format.cents(c)) → \(Format.cents(p)) (\(Format.bps(a.percentBps)))").font(.subheadline).foregroundColor(RR.inkSoft)
                        }
                        Text(Format.dateTime(a.createdAt)).font(.footnote).foregroundColor(RR.inkSoft)
                    }
                }
                .buttonStyle(.plain)
                .contextMenu { Button("Delete", role: .destructive) { model.pendingDelete = a.id } }
            }
        } else if model.listError == nil {
            ProgressView()
        }
    }
}
