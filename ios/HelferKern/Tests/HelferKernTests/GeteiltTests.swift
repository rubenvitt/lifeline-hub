import Foundation
import XCTest

@testable import HelferKern

/// Übergabe eines geteilten Bilds von der Share Extension an die App (LLH-2531, ADR-0187): Frist
/// und Link, mit dem die Erweiterung die App öffnet.
final class GeteiltTests: XCTestCase {
    private let abgelegt = Date(timeIntervalSince1970: 1_800_000_000)

    func testDieUebergabeGiltZehnMinuten() {
        XCTAssertTrue(geteiltGilt(abgelegt: abgelegt, jetzt: abgelegt))
        XCTAssertTrue(geteiltGilt(abgelegt: abgelegt, jetzt: abgelegt.addingTimeInterval(600)))
        XCTAssertFalse(geteiltGilt(abgelegt: abgelegt, jetzt: abgelegt.addingTimeInterval(601)))
    }

    func testEineUebergabeAusDerZukunftGiltNicht() {
        XCTAssertFalse(geteiltGilt(abgelegt: abgelegt, jetzt: abgelegt.addingTimeInterval(-1)))
    }

    func testDerLinkDerErweiterungIstErkennbar() {
        XCTAssertTrue(istGeteiltLink("lifeline-helfer://geteilt"))
        XCTAssertTrue(istGeteiltLink("LIFELINE-HELFER://Geteilt"))
        XCTAssertEqual(geteiltLink, "lifeline-helfer://geteilt")
        XCTAssertFalse(istGeteiltLink("lifeline-helfer://heimat?server=https%3A%2F%2Fhub.example#K7RM4QX2"))
        XCTAssertFalse(istGeteiltLink("https://hub.example/geteilt"))
        XCTAssertFalse(istGeteiltLink("lifeline-helfer://geteilt/mehr"))
    }
}
