import SwiftUI

struct AuthView: View {
    @EnvironmentObject var model: AppModel
    @State private var email = ""
    @State private var password = ""

    private var ready: Bool { email.contains("@") && password.count >= 8 }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("RentRight").font(.system(size: 34, weight: .bold)).foregroundColor(RR.ink)
                    Text("Know whether your rent increase is justified.").font(.title3).foregroundColor(RR.inkSoft)
                }
                .padding(.top, 24)

                Banner(text: "General information from public sources, not legal advice. RentRight never sends anything for you.", kind: .info)
                if let n = model.authNotice { Banner(text: n, kind: .info) }
                if let e = model.authError { Banner(text: e, kind: .error) }

                RRCard {
                    Text("Sign in or create an account").font(.headline)
                    RRField(label: "Email", text: $email, keyboard: .emailAddress)
                        .textInputAutocapitalization(.never)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Password").font(.subheadline.weight(.semibold))
                        SecureField("", text: $password)
                            .textContentType(.password)
                            .padding(10)
                            .background(RoundedRectangle(cornerRadius: 12).fill(Color.white))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(RR.border, lineWidth: 1))
                        Text("At least 8 characters.").font(.caption).foregroundColor(RR.inkSoft)
                    }
                    PrimaryButton(title: "Sign in", enabled: ready) { model.signIn(email: email, password: password) }
                    SecondaryButton(title: "Create account") { model.signUp(email: email, password: password) }
                        .disabled(!ready)
                    if model.config?.googleEnabled == true {
                        SecondaryButton(title: "Continue with Google") { model.startGoogle() }
                    }
                }

                RRCard(fill: RR.primarySoft) {
                    Text("Just looking?").font(.headline)
                    Text("Run RentRight on a made-up notice from a made-up landlord. No account, nothing saved.").foregroundColor(RR.inkSoft)
                    PrimaryButton(title: "Try the demo (no sign-in)") { model.openDemo() }
                }
            }
            .padding(16)
        }
    }
}
