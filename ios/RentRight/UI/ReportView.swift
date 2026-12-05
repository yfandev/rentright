import SwiftUI

private let coverageLabels: [String: String] = [
    "established": "Rent control established", "likely": "May be covered", "not_covered": "Probably not covered",
    "unknown": "Coverage unknown", "exempt_claimed": "Exemption claimed",
]
private let retrievalLabels: [String: String] = ["live": "Retrieved live", "snapshot": "Saved snapshot", "reference": "Reference summary"]

struct ReportView: View {
    @EnvironmentObject var model: AppModel
    let id: String

    var body: some View {
        Group {
            if let d = model.detail, d.id == id {
                if let r = d.report {
                    ScrollView {
                        ReportContent(
                            report: r, title: d.title,
                            actions: {
                                PrimaryButton(title: d.letters.isEmpty ? "Draft a letter to my landlord" : "Letters to my landlord") { model.path.append(.letters(id)) }
                                SecondaryButton(title: "Edit details and re-run") { model.editAgain() }
                            },
                            footer: {
                                RRCard {
                                    Text("Your files").font(.headline)
                                    if d.documents.isEmpty { Text("No document was uploaded for this notice.").foregroundColor(RR.inkSoft) }
                                    ForEach(d.documents.indices, id: \.self) { Text("• \(d.documents[$0].filename)") }
                                    SecondaryButton(title: "Delete this notice and its data") { model.pendingDelete = d.id }
                                }
                            }
                        )
                        .padding(16)
                    }
                } else {
                    VStack(spacing: 12) {
                        Text("This notice hasn't been analysed yet.")
                        PrimaryButton(title: "Continue") { model.editAgain() }
                    }.padding(24)
                }
            } else if let e = model.detailError {
                VStack(spacing: 12) {
                    Banner(text: e, kind: .error)
                    SecondaryButton(title: "Try again") { Task { await model.refreshDetail(id) } }
                }.padding(24)
            } else {
                ProgressView("Loading report…")
            }
        }
        .task { await model.ensureDetail(id) }
    }
}

/// The seven-section report body. Shared by the saved report and the no-account demo.
struct ReportContent<Actions: View, Footer: View>: View {
    let report: Report
    let title: String
    let actions: Actions
    let footer: Footer
    @Environment(\.openURL) private var openURL

    init(report: Report, title: String, @ViewBuilder actions: () -> Actions, @ViewBuilder footer: () -> Footer) {
        self.report = report
        self.title = title
        self.actions = actions()
        self.footer = footer()
    }

    var body: some View {
        let r = report
        VStack(alignment: .leading, spacing: 12) {
            RRCard(fill: RR.primarySoft) {
                Text(title).font(.footnote).foregroundColor(RR.inkSoft)
                StatusBadge(status: r.status, label: r.statusLabel)
                Text(r.summary).font(.body)
                actions
            }
            ForEach(r.warnings, id: \.self) { Banner(text: $0, kind: .warn) }
            if r.hypotheticalCalc {
                Banner(text: "No effective date was available, so today's allowable percentage was used. Add the effective date for an accurate result.", kind: .warn)
            }

            SectionCard(1, "Your rent increase") {
                let i = r.increase
                KeyValue("Landlord", i.landlordName)
                KeyValue("Tenant", i.tenantName)
                KeyValue("Address", i.address)
                KeyValue("Notice date", i.noticeDate.map(Format.date))
                KeyValue("Effective date", i.effectiveDate.map(Format.date))
                KeyValue("Current rent", i.currentRentCents.map { Format.cents($0) })
                KeyValue("Proposed rent", i.proposedRentCents.map { Format.cents($0) })
                if let inc = i.increaseCents { KeyValue("Increase", "\(Format.cents(inc)) (\(Format.bps(i.percentBps)))") }
                KeyValue("Last increase", i.lastIncreaseDate.map(Format.date))
                if !i.reasons.isEmpty { KeyValue("Reasons given", i.reasons.joined(separator: "; ")) }
                if !i.charges.isEmpty {
                    KeyValue("Additional charges", i.charges.map { c in c.description + (c.amountCents.map { " (\(Format.cents($0)))" } ?? "") }.joined(separator: "; "))
                }
            }

            SectionCard(2, "Applicable rules") {
                Text(coverageLabels[r.coverageLevel] ?? r.coverageLevel).fontWeight(.bold)
                ForEach(r.coverageBasis, id: \.self) { Text($0).font(.subheadline) }
                ForEach(r.coverageConflicts, id: \.self) { Banner(text: $0, kind: .warn) }
                if !r.evidence.isEmpty {
                    Text("Rules used (sources in section 6):").font(.footnote).foregroundColor(RR.inkSoft)
                    ForEach(r.evidence) { e in Text("• \(e.title)" + (e.publisher.map { " – \($0)" } ?? "")).font(.subheadline) }
                }
            }

            SectionCard(3, "Calculation") {
                ForEach(r.calcRows) { row in
                    let total = row.label.hasPrefix("Maximum increase")
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(row.label).fontWeight(total ? .bold : .regular)
                            if let n = row.note { Text(n).font(.footnote).foregroundColor(RR.inkSoft) }
                        }
                        Spacer(minLength: 12)
                        Text(row.value).fontWeight(.semibold)
                    }
                    .padding(total ? 6 : 0)
                    .background(RoundedRectangle(cornerRadius: 8).fill(total ? RR.primarySoft : Color.clear))
                }
                if let n = r.rateNote { Text(n).font(.footnote).foregroundColor(RR.inkSoft) }
            }

            SectionCard(4, "What checks out") {
                if r.checksOut.isEmpty { Text("Nothing could be confirmed yet from the information provided.").foregroundColor(RR.inkSoft) }
                ForEach(r.checksOut) { CheckItem(check: $0) }
            }

            SectionCard(5, "What needs checking") {
                if r.needsChecking.isEmpty { Text("No open questions from the information provided.").foregroundColor(RR.inkSoft) }
                ForEach(r.needsChecking) { CheckItem(check: $0) }
                if !r.notes.isEmpty {
                    Text("Good to know").font(.headline).padding(.top, 8)
                    ForEach(r.notes) { CheckItem(check: $0) }
                }
            }

            SectionCard(6, "Evidence") {
                if let rs = r.research {
                    if rs.offlineFallback {
                        Banner(text: "Live research was unavailable, so this report uses the bundled snapshot of sources. \(rs.liveRules) of \(rs.totalRules) rules were retrieved live.", kind: .warn)
                    } else {
                        Banner(text: "\(rs.liveRules) of \(rs.totalRules) rules were retrieved live from official pages on \(Format.dateTime(rs.retrievedAt)). The rest use reference summaries because those sites block automated retrieval, so open their links to read the original text.", kind: .info)
                    }
                }
                ForEach(r.evidence) { e in EvidenceCard(evidence: e) { if let u = URL(string: e.sourceUrl) { openURL(u) } } }
            }

            SectionCard(7, "Recommended next action") {
                Text(r.nextAction)
                if !r.askLandlord.isEmpty {
                    Text("Questions you could ask your landlord").font(.headline).padding(.top, 4)
                    ForEach(r.askLandlord.indices, id: \.self) { Text("\($0 + 1). \(r.askLandlord[$0])").font(.subheadline) }
                }
                Text("RentRight never sends anything. If you choose to write, you review and send the letter yourself.").font(.footnote).foregroundColor(RR.inkSoft)
                SecondaryButton(title: "SF Rent Board counseling") {
                    if let u = URL(string: "https://www.sf.gov/information--rent-board-counseling") { openURL(u) }
                }
            }

            RRCard(fill: RR.blush) { Text(r.disclaimer).font(.footnote) }

            footer
        }
    }
}

private struct CheckItem: View {
    let check: Check

    var body: some View {
        let (icon, tint, label): (String, Color, String) = {
            switch check.result {
            case "pass": return ("checkmark.circle.fill", RR.ok, "Checks out")
            case "fail": return ("exclamationmark.triangle.fill", RR.bad, "Needs review")
            case "unknown": return ("questionmark.circle.fill", RR.warn, "Needs information")
            default: return ("info.circle.fill", RR.accentDark, "Note")
            }
        }()
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).foregroundColor(tint).font(.title3).accessibilityLabel(label)
            VStack(alignment: .leading, spacing: 2) {
                Text(check.title).fontWeight(.semibold)
                Text(check.detail).font(.subheadline).foregroundColor(RR.inkSoft)
            }
        }
    }
}

private struct EvidenceCard: View {
    let evidence: Evidence
    let onOpen: () -> Void

    var body: some View {
        let e = evidence
        VStack(alignment: .leading, spacing: 6) {
            Text(e.title).fontWeight(.bold)
            Text("\(e.publisher ?? "") · \(e.sourceTitle)").font(.footnote).foregroundColor(RR.inkSoft)
            HStack(spacing: 6) {
                Tag(text: retrievalLabels[e.retrieval] ?? e.retrieval)
                Tag(text: e.passageKind == "verbatim" ? "Exact excerpt" : "Summary of the source", bg: RR.blush, fg: RR.inkSoft)
            }
            Text("Retrieved \(Format.date(e.retrievedAt))").font(.footnote).foregroundColor(RR.inkSoft)
            if let p = e.passage { Text("“\(p)”").font(.subheadline).italic() }
            if let n = e.note { Text(n).font(.footnote).foregroundColor(RR.inkSoft) }
            LinkButton(title: "Open source ↗", action: onOpen)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(RR.background))
    }
}
