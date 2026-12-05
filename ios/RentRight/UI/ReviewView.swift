import SwiftUI

private enum FieldKind { case text, money, date, number, rentControlled, unitType, delivery }

private struct FieldSpec: Identifiable {
    let key: String
    let label: String
    var kind: FieldKind = .text
    var hint: String? = nil
    var id: String { key }
}

private let groups: [(String, [FieldSpec])] = [
    ("People and place", [
        FieldSpec(key: "landlordName", label: "Landlord or property manager"), FieldSpec(key: "tenantName", label: "Tenant name(s)"),
        FieldSpec(key: "address", label: "Rental address"), FieldSpec(key: "zip", label: "ZIP code", kind: .number),
    ]),
    ("Rent", [
        FieldSpec(key: "currentRent", label: "Current monthly rent ($)", kind: .money),
        FieldSpec(key: "proposedRent", label: "Proposed monthly rent ($)", kind: .money),
        FieldSpec(key: "increaseAmount", label: "Increase stated on the notice ($)", kind: .money, hint: "Only if the notice states one."),
        FieldSpec(key: "increasePercent", label: "Increase stated on the notice (%)", kind: .money, hint: "Only if the notice states one."),
    ]),
    ("Dates", [
        FieldSpec(key: "noticeDate", label: "Date of the notice", kind: .date), FieldSpec(key: "effectiveDate", label: "Effective date of the new rent", kind: .date),
        FieldSpec(key: "lastIncreaseDate", label: "Date of your last increase", kind: .date, hint: "Leave blank if there hasn't been one or you're unsure."),
        FieldSpec(key: "tenancyStartDate", label: "Date your tenancy started", kind: .date),
    ]),
    ("The unit", [
        FieldSpec(key: "buildYear", label: "Year built", kind: .number), FieldSpec(key: "unitType", label: "Unit type", kind: .unitType),
        FieldSpec(key: "rentControlled", label: "Known to be rent controlled?", kind: .rentControlled),
        FieldSpec(key: "deliveryMethod", label: "How was the notice delivered?", kind: .delivery),
        FieldSpec(key: "bankedPercent", label: "Banked increase the notice refers to (%)", kind: .money, hint: "Only if the notice names one. RentRight never assumes banking."),
    ]),
]

struct ReviewView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        if let r = model.review {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Automatic reading can be wrong, especially digits in photos. Correct anything that doesn't match your notice. Empty fields are treated as unknown, never as zero.")
                        .foregroundColor(RR.inkSoft)

                    switch r.method {
                    case nil, "none"?: Banner(text: "No details were read from a document. Fill in what you know.", kind: .info)
                    case "openai"?, "openai+heuristic"?: Banner(text: "Read with OpenAI on the server. Please verify every value.", kind: .info)
                    default: Banner(text: "Read with the built-in extractor (\(r.method ?? "")). OCR can misread digits, so check every number.", kind: .warn)
                    }
                    ForEach(r.notes, id: \.self) { Banner(text: $0, kind: .warn) }
                    if !r.conflicts.isEmpty {
                        Banner(text: "Your entries differ from the notice:\n" + r.conflicts.map { "• \($0)" }.joined(separator: "\n") + "\nYour entries are used. Edit them below if the notice is right.", kind: .warn)
                    }
                    if !r.missing.isEmpty { Banner(text: "Not found on the notice: " + r.missing.joined(separator: ", "), kind: .info) }
                    if !model.fieldErrors.isEmpty { Banner(text: "Please fix the highlighted fields.", kind: .error) }

                    ForEach(groups.indices, id: \.self) { gi in
                        RRCard {
                            Text(groups[gi].0).font(.headline).foregroundColor(RR.accentDark)
                            ForEach(groups[gi].1) { spec in FieldRow(spec: spec) }
                        }
                    }

                    RRCard {
                        Text("Reasons and charges on the notice").font(.headline).foregroundColor(RR.accentDark)
                        RRField(
                            label: "Reasons given (one per line)",
                            text: Binding(get: { r.reasons.joined(separator: "\n") }, set: { model.editReasons($0) }),
                            hint: "Leave empty if the notice gives none.", minLines: 2
                        )
                        Text("Additional charges")
                        ForEach(r.charges) { c in
                            HStack(alignment: .top, spacing: 8) {
                                RRField(label: "Description", text: chargeBinding(c.id, description: true))
                                RRField(label: "$", text: chargeBinding(c.id, description: false), keyboard: .decimalPad).frame(maxWidth: 110)
                            }
                            LinkButton(title: "Remove charge") { model.removeCharge(c.id) }
                        }
                        SecondaryButton(title: "Add a charge") { model.addCharge() }
                        Toggle("The notice refers to banked (previously unused) increases", isOn: Binding(get: { r.bankedReferenced }, set: { model.setBanked($0) }))
                            .font(.subheadline)
                            .tint(RR.accent)
                    }

                    PrimaryButton(title: "Confirm and analyse") { model.analyse() }
                    Text("The analysis applies fixed rules to exactly these values and cites its sources.").font(.footnote).foregroundColor(RR.inkSoft)
                }
                .padding(16)
            }
        } else {
            ProgressView()
        }
    }

    private func chargeBinding(_ id: UUID, description: Bool) -> Binding<String> {
        Binding(
            get: {
                guard let c = model.review?.charges.first(where: { $0.id == id }) else { return "" }
                return description ? c.description : c.amount
            },
            set: { v in
                guard let i = model.review?.charges.firstIndex(where: { $0.id == id }) else { return }
                if description { model.review?.charges[i].description = v } else { model.review?.charges[i].amount = v }
            }
        )
    }
}

private struct FieldRow: View {
    @EnvironmentObject var model: AppModel
    let spec: FieldSpec

    private var value: Binding<String> {
        Binding(get: { model.review?.fields[spec.key] ?? "" }, set: { model.editField(spec.key, $0) })
    }

    private var hint: String? {
        var parts: [String] = []
        if spec.kind == .date { parts.append("YYYY-MM-DD") }
        if let h = spec.hint { parts.append(h) }
        switch model.review?.provenance[spec.key] {
        case "notice"?: parts.append("Read from your notice")
        case "entered"?: parts.append("Entered by you")
        default: break
        }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    var body: some View {
        switch spec.kind {
        case .rentControlled: RRSelect(label: spec.label, value: selectBinding(), options: selectRentControlled)
        case .unitType: RRSelect(label: spec.label, value: selectBinding(), options: selectUnitType)
        case .delivery: RRSelect(label: spec.label, value: selectBinding(), options: selectDelivery)
        default:
            RRField(
                label: spec.label, text: value, hint: hint, error: model.fieldErrors[spec.key],
                keyboard: spec.kind == .money ? .decimalPad : (spec.kind == .number ? .numberPad : .default)
            )
        }
    }

    private func selectBinding() -> Binding<String> {
        Binding(
            get: { let v = model.review?.fields[spec.key] ?? ""; return v.isEmpty ? "unknown" : v },
            set: { model.editField(spec.key, $0) }
        )
    }
}
