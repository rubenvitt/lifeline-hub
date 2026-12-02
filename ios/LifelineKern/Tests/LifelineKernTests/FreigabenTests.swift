import XCTest

@testable import LifelineKern

/// Freigaben je Server gegen die gemeinsamen Fälle (`src-tauri/faelle/freigaben.json`,
/// LLH-2207).
final class FreigabenTests: XCTestCase {
    struct Datei: Decodable {
        let faelle: [Fall]
    }

    struct Fall: Decodable {
        let beschreibung: String
        let anzahl_server: Int
        let zustand: String?
        let recht: String
        let erwartet: String
    }

    func testJederGemeinsameFallGilt() throws {
        let faelle = try GemeinsameFaelle.load("freigaben.json", as: Datei.self).faelle
        XCTAssertFalse(faelle.isEmpty)
        for fall in faelle {
            XCTAssertNotNil(Recht(rawValue: fall.recht), fall.beschreibung)
            let zustand = try fall.zustand.map { try XCTUnwrap(FreigabeZustand(rawValue: $0), fall.beschreibung) }
            XCTAssertEqual(
                Serverfreigabe.freigabe(zustand: zustand, anzahlServer: fall.anzahl_server).rawValue,
                fall.erwartet, fall.beschreibung)
        }
    }

    /// Jedes Recht und jeder Zustand kommt in den Fällen vor, je mit einem und mit mehreren
    /// Servern.
    func testDieFaelleDeckenJedesRechtUndJedenZustandAb() throws {
        let faelle = try GemeinsameFaelle.load("freigaben.json", as: Datei.self).faelle
        XCTAssertEqual(Set(faelle.map(\.recht)), Set(Recht.allCases.map(\.rawValue)))
        for zustand in [nil, "erlaubt", "abgelehnt"] as [String?] {
            for einer in [true, false] {
                XCTAssertTrue(
                    faelle.contains { $0.zustand == zustand && ($0.anzahl_server == 1) == einer },
                    "\(zustand ?? "offen"), \(einer ? "ein Server" : "mehrere Server")")
            }
        }
    }

    func testDieFragenNennenDasRecht() {
        XCTAssertEqual(Recht.kamera.frage, "Kamera nutzen?")
        XCTAssertEqual(Recht.standort.frage, "Standort nutzen?")
        XCTAssertEqual(Recht.mitteilungen.frage, "Mitteilungen senden?")
        XCTAssertEqual(Serverfreigabe.erlauben, "Erlauben")
        XCTAssertEqual(Serverfreigabe.nichtErlauben, "Nicht erlauben")
    }
}
