import SwiftUI

private let rcOptions: [(String, String)] = [("unknown", "Not sure"), ("yes", "Rent controlled"), ("no", "Not rent controlled")]

/// Sign-in-free walkthrough: shows a clearly fictional landlord notice and runs the real engine on it. Nothing is stored.
struct DemoView: View {
    @EnvironmentObject var model: AppModel
    @State private var rc = "unknown"

    var body: some View {
        if let result = model.demoResult {
            ScrollView {
                ReportContent(
                    report: result.report, title: "Demo – fictional sample notice",
                    actions: {
                        PrimaryButton(title: "Create an account to check my own notice") { model.closeDemo() }
                        SecondaryButton(title: "Back to the notice") { model.resetDemoResult() }
                    },
                    footer: {
                        RRCard {
                            Text("What was read from the notice").font(.headline)
                            Text("Read with \(result.readWith). In the real flow you check and correct these before the analysis runs.").font(.footnote).foregroundColor(RR.inkSoft)
                            ForEach(result.extractionNotes, id: \.self) { Banner(text: $0, kind: .info) }
                        }
                        RRCard {
                            Text("A sample letter").font(.headline)
                            Banner(text: "Nothing has been sent. This is only a preview. In the app you can edit the letter, copy it or save it as a PDF, then send it yourself if you decide to.", kind: .info)
                            Text(result.letterBody).font(.body)
                        }
                    }
                )
                .padding(16)
            }
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    SecondaryButton(title: "← Back to sign in") { model.closeDemo() }
                    RRCard(fill: RR.primarySoft) {
                        Text("DEMO – NO SIGN-IN").font(.footnote.weight(.bold)).foregroundColor(RR.accentDark)
                        Text("See RentRight work on a sample notice").font(.title2.weight(.bold))
                        Text("This is a made-up notice from a made-up landlord. Nothing you do here is saved.").foregroundColor(RR.inkSoft)
                    }
                    if let e = model.demoError { Banner(text: e, kind: .error) }
                    if let info = model.demoInfo {
                        RRCard {
                            Text("1. The landlord's notice").font(.headline)
                            Text(info.noticeText).font(.system(.body, design: .serif))
                        }
                        RRCard {
                            Text("2. One thing the notice doesn't say").font(.headline)
                            Text("RentRight never assumes a unit is rent controlled just because it is in San Francisco. Try each answer and see how the analysis changes.")
                                .font(.footnote).foregroundColor(RR.inkSoft)
                            Text("Is the unit known to be rent controlled?")
                            VStack(spacing: 8) {
                                ForEach(rcOptions, id: \.0) { option in
                                    Button { rc = option.0 } label: {
                                        HStack {
                                            Image(systemName: rc == option.0 ? "largecircle.fill.circle" : "circle")
                                            Text(option.1)
                                            Spacer()
                                        }
                                        .padding(12)
                                        .background(RoundedRectangle(cornerRadius: 12).fill(rc == option.0 ? RR.primary : Color.white))
                                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(RR.border, lineWidth: 1))
                                    }
                                    .foregroundColor(RR.ink)
                                    .accessibilityAddTraits(rc == option.0 ? .isSelected : [])
                                }
                            }
                            Text("Last increase is set to \(info.lastIncreaseDate).").font(.footnote).foregroundColor(RR.inkSoft)
                            PrimaryButton(title: "Run the check on this notice") { model.runDemo(rentControlled: rc) }
                        }
                    } else if model.demoError != nil {
                        SecondaryButton(title: "Try again") { model.openDemo() }
                    }
                }
                .padding(16)
            }
        }
    }
}
