import Foundation

enum ResultStatus: String {
    case supported
    case needsInfo = "needs_info"
    case potentialIssue = "potential_issue"

    static func from(_ s: String?) -> ResultStatus { ResultStatus(rawValue: s ?? "") ?? .needsInfo }
}

struct AnalysisSummary: Identifiable {
    let id: String
    let title: String
    let status: String
    let resultStatus: String?
    let resultLabel: String?
    let currentRentCents: Int64?
    let proposedRentCents: Int64?
    let percentBps: Int64?
    let documents: Int
    let letters: Int
    let createdAt: String?

    static func from(_ o: JSON) -> AnalysisSummary {
        AnalysisSummary(
            id: o["id"].str ?? "", title: o["title"].str ?? "Rent increase", status: o["status"].str ?? "",
            resultStatus: o["resultStatus"].str, resultLabel: o["resultLabel"].str,
            currentRentCents: o["currentRentCents"].int64, proposedRentCents: o["proposedRentCents"].int64, percentBps: o["percentBps"].int64,
            documents: Int(o["documents"].int64 ?? 0), letters: Int(o["letters"].int64 ?? 0), createdAt: o["createdAt"].str
        )
    }
}

struct Check: Identifiable {
    let id: String
    let title: String
    let result: String
    let detail: String
    let blocking: Bool

    static func from(_ o: JSON) -> Check {
        Check(id: o["id"].str ?? UUID().uuidString, title: o["title"].str ?? "", result: o["result"].str ?? "info", detail: o["detail"].str ?? "", blocking: o["blocking"].bool)
    }
}

struct CalcRow: Identifiable {
    let id = UUID()
    let label: String
    let value: String
    let note: String?
}

struct Evidence: Identifiable {
    let id = UUID()
    let ruleId: String
    let title: String
    let sourceUrl: String
    let sourceTitle: String
    let publisher: String?
    let retrievedAt: String?
    let retrieval: String
    let passage: String?
    let passageKind: String
    let note: String?

    static func from(_ o: JSON) -> Evidence {
        Evidence(
            ruleId: o["ruleId"].str ?? "", title: o["title"].str ?? "", sourceUrl: o["sourceUrl"].str ?? "", sourceTitle: o["sourceTitle"].str ?? "",
            publisher: o["publisher"].str, retrievedAt: o["retrievedAt"].str, retrieval: o["retrieval"].str ?? "reference",
            passage: o["passage"].str, passageKind: o["passageKind"].str ?? "paraphrase", note: o["note"].str
        )
    }
}

struct Charge {
    let description: String
    let amountCents: Int64?
}

struct Increase {
    let currentRentCents: Int64?
    let proposedRentCents: Int64?
    let increaseCents: Int64?
    let percentBps: Int64?
    let noticeDate: String?
    let effectiveDate: String?
    let lastIncreaseDate: String?
    let address: String?
    let landlordName: String?
    let tenantName: String?
    let reasons: [String]
    let charges: [Charge]
}

struct ResearchInfo {
    let liveRules: Int
    let totalRules: Int
    let offlineFallback: Bool
    let retrievedAt: String?
}

struct Report {
    let status: ResultStatus
    let statusLabel: String
    let summary: String
    let increase: Increase
    let coverageLevel: String
    let coverageBasis: [String]
    let coverageConflicts: [String]
    let calcRows: [CalcRow]
    let rateNote: String?
    let hypotheticalCalc: Bool
    let checksOut: [Check]
    let needsChecking: [Check]
    let notes: [Check]
    let evidence: [Evidence]
    let askLandlord: [String]
    let nextAction: String
    let disclaimer: String
    let research: ResearchInfo?
    let warnings: [String]

    static func from(_ o: JSON) -> Report {
        let inc = o["increase"]
        let calc = o["calculation"]
        let rs = o["research"]
        var rateNote: String? = nil
        if let r = calc["rateRetrieval"].str, r != "live" {
            var s = "Percentages come from the Rent Board's published table (\(r == "snapshot" ? "bundled snapshot" : r))"
            if let d = calc["rateRetrievedAt"].str { s += ", as of \(d)" }
            rateNote = s + "."
        }
        return Report(
            status: ResultStatus.from(o["status"].str),
            statusLabel: o["statusLabel"].str ?? "Needs more information",
            summary: o["summary"].str ?? "",
            increase: Increase(
                currentRentCents: inc["currentRentCents"].int64, proposedRentCents: inc["proposedRentCents"].int64,
                increaseCents: inc["increaseCents"].int64, percentBps: inc["percentBps"].int64,
                noticeDate: inc["noticeDate"].str, effectiveDate: inc["effectiveDate"].str, lastIncreaseDate: inc["lastIncreaseDate"].str,
                address: inc["address"].str, landlordName: inc["landlordName"].str, tenantName: inc["tenantName"].str,
                reasons: inc["reasons"].strings,
                charges: inc["additionalCharges"].list { Charge(description: $0["description"].str ?? "", amountCents: $0["amountCents"].int64) }
            ),
            coverageLevel: o["coverage"]["level"].str ?? "unknown",
            coverageBasis: o["coverage"]["basis"].strings,
            coverageConflicts: o["coverage"]["conflicts"].strings,
            calcRows: calc["rows"].list { CalcRow(label: $0["label"].str ?? "", value: $0["value"].str ?? "", note: $0["note"].str) },
            rateNote: rateNote,
            hypotheticalCalc: calc["hypothetical"].bool,
            checksOut: o["checksOut"].list(Check.from),
            needsChecking: o["needsChecking"].list(Check.from),
            notes: o["notes"].list(Check.from),
            evidence: o["evidence"].list(Evidence.from),
            askLandlord: o["askLandlord"].strings,
            nextAction: o["nextAction"].str ?? "",
            disclaimer: o["disclaimer"].str ?? "",
            research: rs.isObject
                ? ResearchInfo(liveRules: Int(rs["liveRules"].int64 ?? 0), totalRules: Int(rs["totalRules"].int64 ?? 0), offlineFallback: rs["offlineFallback"].bool, retrievedAt: rs["retrievedAt"].str)
                : nil,
            warnings: o["warnings"].strings
        )
    }
}

struct Letter: Identifiable {
    let id: String
    let analysisId: String
    let body: String
    let generatedBy: String
    let saved: Bool
    let updatedAt: String?

    static func from(_ o: JSON) -> Letter {
        Letter(id: o["id"].str ?? "", analysisId: o["analysisId"].str ?? "", body: o["body"].str ?? "", generatedBy: o["generatedBy"].str ?? "template", saved: o["saved"].bool, updatedAt: o["updatedAt"].str)
    }
}

struct DocumentInfo {
    let id: String
    let filename: String
    let mimeType: String
}

struct ChargeLine: Identifiable {
    let id = UUID()
    var description: String
    var amount: String
}

/// Field values shown on the review screen. Keys match the server's field names.
struct ReviewData {
    var fields: [String: String]
    var provenance: [String: String]
    var reasons: [String]
    var charges: [ChargeLine]
    var bankedReferenced: Bool
    var conflicts: [String]
    var notes: [String]
    var missing: [String]
    var method: String?

    static let scalars = [
        "landlordName", "tenantName", "address", "zip", "currentRent", "proposedRent", "increaseAmount", "increasePercent",
        "noticeDate", "effectiveDate", "lastIncreaseDate", "tenancyStartDate", "buildYear", "unitType", "rentControlled",
        "deliveryMethod", "bankedPercent", "exemptionClaimed",
    ]

    static func fromFields(_ f: JSON, provenance: JSON, conflicts: [String], notes: [String], missing: [String], method: String?) -> ReviewData {
        var map: [String: String] = [:]
        for k in scalars {
            if let v = f[k].str, !v.trimmingCharacters(in: .whitespaces).isEmpty { map[k] = v }
        }
        var prov: [String: String] = [:]
        for k in provenance.keys { if let v = provenance[k].str { prov[k] = v } }
        let charges = f["additionalCharges"].list { ChargeLine(description: $0["description"].str ?? "", amount: $0["amount"].str ?? "") }
        return ReviewData(fields: map, provenance: prov, reasons: f["reasons"].strings, charges: charges, bankedReferenced: f["bankedReferenced"].bool, conflicts: conflicts, notes: notes, missing: missing, method: method)
    }

    static func fromInputs(_ inputs: [String: String]) -> ReviewData {
        var prov: [String: String] = [:]
        for k in inputs.keys { prov[k] = "entered" }
        return ReviewData(fields: inputs, provenance: prov, reasons: [], charges: [], bankedReferenced: false, conflicts: [], notes: [], missing: [], method: nil)
    }
}

/// A saved analysis, with the pieces the review/report/letter screens need.
struct AnalysisDetail {
    let id: String
    let title: String
    let status: String
    let inputs: JSON
    let extractedFields: JSON?
    let extractionNotes: [String]
    let extractionMissing: [String]
    let extractionMethod: String?
    let confirmedFields: JSON?
    let confirmedProvenance: JSON?
    let report: Report?
    let documents: [DocumentInfo]
    let letters: [Letter]

    static func from(_ o: JSON) -> AnalysisDetail {
        let ex = o["extracted"]
        let conf = o["confirmed"]
        return AnalysisDetail(
            id: o["id"].str ?? "", title: o["title"].str ?? "Rent increase", status: o["status"].str ?? "",
            inputs: o["inputs"],
            extractedFields: ex["fields"].isObject ? ex["fields"] : nil,
            extractionNotes: ex["notes"].strings, extractionMissing: ex["missingInformation"].strings, extractionMethod: ex["method"].str,
            confirmedFields: conf["fields"].isObject ? conf["fields"] : nil,
            confirmedProvenance: conf["provenance"].isObject ? conf["provenance"] : nil,
            report: o["report"]["status"].str != nil ? Report.from(o["report"]) : nil,
            documents: o["documents"].list { DocumentInfo(id: $0["id"].str ?? "", filename: $0["filename"].str ?? "notice", mimeType: $0["mimeType"].str ?? "") },
            letters: o["letters"].list(Letter.from)
        )
    }
}

/// The fictional landlord notice offered on the sign-in screen, as served by GET /api/demo.
struct DemoInfo {
    let banner: String
    let noticeText: String
    let lastIncreaseDate: String

    static func from(_ o: JSON) -> DemoInfo {
        DemoInfo(banner: o["banner"].str ?? "", noticeText: o["noticeText"].str ?? "", lastIncreaseDate: o["lastIncreaseDate"].str ?? "")
    }
}

/// Result of POST /api/demo/run: a full report and a template letter. Never saved.
struct DemoResult {
    let report: Report
    let extractionMethod: String
    let extractionNotes: [String]
    let letterBody: String
    let rentControlled: String

    var readWith: String {
        switch extractionMethod {
        case "openai+heuristic": return "OpenAI plus the built-in extractor"
        case "openai": return "OpenAI"
        default: return "the built-in text extractor (OpenAI is not configured on this server, or it was unavailable)"
        }
    }

    static func from(_ o: JSON) -> DemoResult {
        DemoResult(
            report: Report.from(o["report"]), extractionMethod: o["extraction"]["method"].str ?? "heuristic",
            extractionNotes: o["extraction"]["notes"].strings, letterBody: o["letter"]["body"].str ?? "", rentControlled: o["rentControlled"].str ?? "unknown"
        )
    }
}

struct ServerConfig {
    let googleEnabled: Bool
    let openaiConfigured: Bool
    let contextDevConfigured: Bool
    let paymentsEnabled: Bool
    let maxUploadBytes: Int
}

struct UploadResult {
    var document: DocumentInfo
    var review: ReviewData
    var needsClientOcr: Bool
    var notNotice: Bool
}

/// A file the user chose, ready to upload.
struct Picked {
    let bytes: Data
    let mime: String
    let name: String
    var isImage: Bool { mime.hasPrefix("image/") }
}

struct NewForm {
    var address = ""
    var zip = ""
    var currentRent = ""
    var proposedRent = ""
    var lastIncreaseDate = ""
    var buildYear = ""
    var rentControlled = "unknown"

    func toInputs() -> [String: String] {
        var m: [String: String] = [
            "address": address, "zip": zip, "currentRent": currentRent, "proposedRent": proposedRent,
            "lastIncreaseDate": lastIncreaseDate, "buildYear": buildYear,
        ]
        if rentControlled != "unknown" { m["rentControlled"] = rentControlled }
        return m.filter { !$0.value.trimmingCharacters(in: .whitespaces).isEmpty }
    }
}
