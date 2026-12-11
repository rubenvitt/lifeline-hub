import HelferKern
import LifelineKern
import XCTest

@testable import LifelineHelfer

/// Entschlüsseln der Alarm-Nutzlast (ADR-0176) wie im Mitteilungsdienst gegen die Vektoren von
/// `src-tauri/faelle/helfer-alarm.json` (`nutzlast`); was angezeigt wird, steht dort unter
/// `meldung` zum selben Klartext.
final class AlarmEntschluesselnTests: XCTestCase {
    private struct Datei: Decodable {
        let nutzlast: [Fall]
        let meldung: [Meldung]
    }

    private struct Fall: Decodable {
        let beschreibung: String
        let kennung: String
        let schluessel: String
        let klartext: String
        let umschlag: String
    }

    private struct Meldung: Decodable {
        struct Erwartet: Decodable {
            let titel: String
            let text: String
            let alarm_id: Int64
            let probe: Bool
            let zustellmelden: Bool
        }

        let klartext: String
        let erwartet: Erwartet?
    }

    private func datei() throws -> Datei {
        // …/ios/HelferTests/AlarmEntschluesselnTests.swift → Repo-Wurzel
        var wurzel = URL(fileURLWithPath: #filePath)
        for _ in 0..<3 { wurzel.deleteLastPathComponent() }
        let url = wurzel.appendingPathComponent("src-tauri/faelle/helfer-alarm.json")
        return try JSONDecoder().decode(Datei.self, from: Data(contentsOf: url))
    }

    func testDieAlarmVektorenOeffnenSichZurErwartetenMeldung() throws {
        let datei = try datei()
        XCTAssertEqual(datei.nutzlast.count, 3)
        for fall in datei.nutzlast {
            let umschlag = try XCTUnwrap(PagerNutzlast.umschlag(fall.umschlag), fall.beschreibung)
            XCTAssertEqual(umschlag.kennung, fall.kennung, fall.beschreibung)
            let schluessel = try XCTUnwrap(Base64URL.decode(fall.schluessel), fall.beschreibung)
            let klartext = try XCTUnwrap(
                Entschluesseler.oeffnen(umschlag, schluessel: schluessel), fall.beschreibung)
            XCTAssertEqual(String(decoding: klartext, as: UTF8.self), fall.klartext, fall.beschreibung)
            XCTAssertNil(PagerNutzlast.meldung(aus: klartext), "ein Alarm ist kein Auftrag")
            let erwartet = try XCTUnwrap(
                datei.meldung.first { $0.klartext == fall.klartext }?.erwartet, fall.beschreibung)
            let meldung = try XCTUnwrap(AlarmNutzlast.meldung(klartext: klartext), fall.beschreibung)
            XCTAssertEqual(meldung.titel, erwartet.titel, fall.beschreibung)
            XCTAssertEqual(meldung.text, erwartet.text, fall.beschreibung)
            XCTAssertEqual(meldung.alarmId, erwartet.alarm_id, fall.beschreibung)
            XCTAssertEqual(meldung.probe, erwartet.probe, fall.beschreibung)
            XCTAssertEqual(meldung.zustellmelden, erwartet.zustellmelden, fall.beschreibung)
        }
    }
}
