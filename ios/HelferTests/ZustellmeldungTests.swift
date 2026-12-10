import HelferKern
import XCTest

@testable import LifelineHelfer

/// Die Zustellmeldung des Mitteilungsdienstes (ADR-0176): sein einziger Netzaufruf. Die Datei
/// `ios/Helfer/Dienst/Zustellmeldung.swift` kompiliert für diese Tests mit (`ios/project.yml`).
final class ZustellmeldungTests: XCTestCase {
    let heimat = URL(string: "https://hub.musterstadt.example/")!

    private func meldung(alarm: Int64, probe: Bool = false) -> AlarmMeldung {
        AlarmMeldung(
            titel: "X", text: "", thread: "alarme-42", alarmId: alarm, einsatzId: probe ? 0 : 42,
            probe: probe, zustellmelden: !probe && alarm > 0)
    }

    func testDieAnfrageGehtMitBearerOhneBodyAnDieHeimat() throws {
        let anfrage = try XCTUnwrap(
            Zustellmeldung.anfrage(meldung: meldung(alarm: 3), heimat: heimat, schluessel: "llh_hg_geheim"))
        XCTAssertEqual(anfrage.httpMethod, "POST")
        XCTAssertEqual(
            anfrage.url?.absoluteString, "https://hub.musterstadt.example/api/helper-devices/me/alarms/3/delivered")
        XCTAssertEqual(anfrage.value(forHTTPHeaderField: "Authorization"), "Bearer llh_hg_geheim")
        XCTAssertNil(anfrage.httpBody)
        XCTAssertEqual(anfrage.timeoutInterval, Zustellmeldung.frist)
        XCTAssertLessThanOrEqual(Zustellmeldung.frist, 10)
    }

    func testDerProbealarmMeldetNichts() {
        XCTAssertNil(
            Zustellmeldung.anfrage(meldung: meldung(alarm: 0, probe: true), heimat: heimat, schluessel: "k"))
    }

    /// Ohne Geräteschlüssel (etwa nach einem Update vor dem ersten Start der App) bleibt es bei der
    /// Mitteilung, ohne Zustellmeldung.
    func testOhneSchluesselOderHeimatKeineAnfrage() {
        XCTAssertNil(Zustellmeldung.anfrage(meldung: meldung(alarm: 3), heimat: nil, schluessel: "k"))
        XCTAssertNil(Zustellmeldung.anfrage(meldung: meldung(alarm: 3), heimat: heimat, schluessel: nil))
    }

    func testDieSitzungFolgtKeinerWeiterleitungUndSpeichertNichts() {
        let session = Zustellmeldung.session
        XCTAssertNil(session.configuration.httpCookieStorage)
        XCTAssertNil(session.configuration.urlCache)
        XCTAssertTrue(session.delegate is Zustellmeldung.OhneWeiterleitung)
    }
}
