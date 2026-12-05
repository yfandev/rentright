import XCTest
@testable import RentRight

final class FormatTests: XCTestCase {
    func testCents() {
        XCTAssertEqual(Format.cents(250000), "$2,500.00")
        XCTAssertEqual(Format.cents(12500), "$125.00")
        XCTAssertEqual(Format.cents(9750), "$97.50")
        XCTAssertEqual(Format.cents(-5), "-$0.05")
        XCTAssertEqual(Format.cents(nil), "-", "a missing value is never shown as $0.00")
    }

    func testBps() {
        XCTAssertEqual(Format.bps(500), "5.00%")
        XCTAssertEqual(Format.bps(390), "3.90%")
        XCTAssertEqual(Format.bps(nil), "-")
    }

    func testDates() {
        XCTAssertEqual(Format.date("2027-03-01"), "March 1, 2027")
        XCTAssertEqual(Format.date("2027-03-01T00:00:00.000Z"), "March 1, 2027")
        XCTAssertEqual(Format.date("not a date"), "not a date")
        XCTAssertEqual(Format.date(nil), "-")
    }
}

final class JSONTests: XCTestCase {
    func testReadsAreNullSafe() {
        let j = JSON(data: Data(#"{"a":"x","n":5,"b":true,"z":null,"list":[{"k":"v"},3],"strs":["p",1,"q"]}"#.utf8))
        XCTAssertEqual(j["a"].str, "x")
        XCTAssertEqual(j["n"].int64, 5)
        XCTAssertTrue(j["b"].bool)
        XCTAssertNil(j["z"].str)
        XCTAssertNil(j["missing"].str)
        XCTAssertEqual(j["list"].list { $0["k"].str }, ["v"], "non-objects are skipped")
        XCTAssertEqual(j["strs"].strings, ["p", "q"])
        XCTAssertFalse(j["missing"]["deeper"].bool)
    }
}

final class ModelTests: XCTestCase {
    private let reportJSON = #"""
    {"status":"potential_issue","statusLabel":"Potential issue requiring further review","summary":"s",
     "increase":{"currentRentCents":250000,"proposedRentCents":262500,"increaseCents":12500,"percentBps":500,
       "additionalCharges":[{"description":"Roommate fee","amountCents":15000}]},
     "coverage":{"level":"established","basis":["b"]},
     "calculation":{"rows":[{"label":"Maximum increase (dollars)","value":"$97.50"}],"rateRetrieval":"snapshot","rateRetrievedAt":"2026-12-04"},
     "checksOut":[{"id":"coverage","title":"t","result":"pass","detail":"d"}],
     "needsChecking":[{"id":"additional_charges","title":"t","result":"fail","detail":"roommate","blocking":false}],
     "evidence":[{"ruleId":"r","title":"T","sourceUrl":"https://www.sf.gov/x","sourceTitle":"S","retrieval":"live","passageKind":"verbatim"}],
     "research":{"liveRules":11,"totalRules":19,"offlineFallback":false,"retrievedAt":"2026-12-04T20:00:00.000Z"},
     "nextAction":"n","disclaimer":"d"}
    """#

    func testReportParses() {
        let r = Report.from(JSON(data: Data(reportJSON.utf8)))
        XCTAssertEqual(r.status, .potentialIssue)
        XCTAssertEqual(r.increase.increaseCents, 12500)
        XCTAssertEqual(r.increase.charges.first?.amountCents, 15000)
        XCTAssertEqual(r.needsChecking.first?.result, "fail")
        XCTAssertEqual(r.research?.liveRules, 11)
        XCTAssertNotNil(r.rateNote)
        XCTAssertEqual(r.evidence.first?.passageKind, "verbatim")
    }

    func testUnknownStatusFallsBackToNeedsInfo() {
        XCTAssertEqual(ResultStatus.from("whatever"), .needsInfo)
        XCTAssertEqual(ResultStatus.from(nil), .needsInfo)
    }

    func testFieldsJsonOmitsBlanksAndUnknown() {
        var r = ReviewData.fromInputs(["currentRent": "2500", "proposedRent": "  ", "rentControlled": "unknown", "lastIncreaseDate": "2025-03-01"])
        r.charges = [ChargeLine(description: "Parking", amount: "75"), ChargeLine(description: " ", amount: "9")]
        r.reasons = ["costs", " "]
        r.bankedReferenced = true
        let o = Backend.fieldsJson(r)
        XCTAssertEqual(o["currentRent"] as? String, "2500")
        XCTAssertNil(o["proposedRent"], "blank is omitted so the server reports it missing, never zero")
        XCTAssertNil(o["rentControlled"])
        XCTAssertEqual((o["reasons"] as? [String]) ?? [], ["costs"])
        XCTAssertEqual((o["additionalCharges"] as? [[String: Any]])?.count, 1)
        XCTAssertEqual(o["bankedReferenced"] as? Bool, true)
    }

    func testNewFormInputs() {
        var f = NewForm()
        f.currentRent = "2500"
        XCTAssertEqual(f.toInputs(), ["currentRent": "2500"])
        f.rentControlled = "yes"
        XCTAssertEqual(f.toInputs()["rentControlled"], "yes")
    }
}

final class MediaTests: XCTestCase {
    func testRejectsNonImageNonPdf() {
        XCTAssertThrowsError(try Media.prepare(pdfOrImage: Data("<html></html>".utf8), name: "x.pdf", maxBytes: 5_000_000))
    }

    func testAcceptsPdfMagic() throws {
        let p = try Media.prepare(pdfOrImage: Data("%PDF-1.4 test".utf8), name: "notice", maxBytes: 5_000_000)
        XCTAssertEqual(p.mime, "application/pdf")
        XCTAssertEqual(p.name, "notice.pdf")
    }

    func testReencodesImageAsJpeg() throws {
        let img = UIGraphicsImageRenderer(size: CGSize(width: 40, height: 30)).image { ctx in
            UIColor.red.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 40, height: 30))
        }
        let png = img.pngData()!
        let p = try Media.prepare(image: png, name: "photo.png", maxBytes: 5_000_000)
        XCTAssertEqual(p.mime, "image/jpeg")
        XCTAssertEqual(p.name, "photo.jpg")
        XCTAssertTrue(p.isImage)
    }
}

/// Talks to the hosted server (no account needed). Proves the iOS client speaks the real API.
final class LiveDemoTests: XCTestCase {
    private func backend() -> Backend {
        let tokens = MemoryTokens()
        return Backend(api: ApiClient(baseURL: AppModel.defaultBaseURL, tokens: tokens), tokens: tokens)
    }

    func testDemoInfoAndBothAnswers() async throws {
        let b = backend()
        let info = try await b.demoInfo()
        XCTAssertTrue(info.banner.contains("FICTIONAL SAMPLE"))
        XCTAssertTrue(info.noticeText.contains("Fictional Fog Properties LLC"))

        let unknown = try await b.demoRun(rentControlled: "unknown")
        XCTAssertEqual(unknown.report.status, .needsInfo)
        XCTAssertEqual(unknown.report.increase.percentBps, 500)

        let yes = try await b.demoRun(rentControlled: "yes")
        XCTAssertEqual(yes.report.status, .potentialIssue)
        XCTAssertEqual(yes.report.statusLabel, "Potential issue requiring further review")
        XCTAssertFalse(yes.letterBody.isEmpty)
    }

    func testSampleNoticeDownloadsAsPdf() async throws {
        let data = try await backend().downloadSampleNotice()
        XCTAssertTrue(data.starts(with: Array("%PDF-".utf8)))
    }

    func testProtectedRoutesNeedLogin() async {
        do { _ = try await backend().listAnalyses(); XCTFail("expected 401") }
        catch let e as ApiError { XCTAssertEqual(e.status, 401) }
        catch { XCTFail("unexpected \(error)") }
    }
}

private final class MemoryTokens: TokenStore {
    var token: String?
}
