import SwiftUI

@main
struct RentRightApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView().environmentObject(model)
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        ZStack {
            RR.background.ignoresSafeArea()
            switch model.session {
            case .checking:
                ProgressView("Loading…")
            case .signedOut:
                if model.demoOpen { DemoView() } else { AuthView() }
            case .signedIn:
                MainStack()
            }
            if let text = model.busy { BusyOverlay(text: text) }
        }
        .preferredColorScheme(.light)
        .tint(RR.accentDark)
        .alert("RentRight", isPresented: Binding(get: { model.message != nil }, set: { if !$0 { model.message = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.message ?? "")
        }
        .confirmationDialog("Delete this notice and everything stored with it?", isPresented: Binding(get: { model.pendingDelete != nil }, set: { if !$0 { model.pendingDelete = nil } }), titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                if let id = model.pendingDelete { model.deleteAnalysis(id) }
                model.pendingDelete = nil
            }
            Button("Keep it", role: .cancel) { model.pendingDelete = nil }
        } message: {
            Text("This removes the uploaded file, the report and any letters. It can't be undone.")
        }
        .onOpenURL { model.handleAuthLink($0) }
        .task { await model.start() }
    }
}

struct MainStack: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        NavigationStack(path: $model.path) {
            HomeView()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .review: ReviewView().navigationTitle("Check the details").navigationBarTitleDisplayMode(.inline)
                    case .report(let id): ReportView(id: id).navigationTitle("Report").navigationBarTitleDisplayMode(.inline)
                    case .letters(let id): LettersView(id: id).navigationTitle("Letters").navigationBarTitleDisplayMode(.inline)
                    case .letter(let id): LetterEditorView(letterId: id).navigationTitle("Your letter").navigationBarTitleDisplayMode(.inline)
                    }
                }
        }
    }
}
