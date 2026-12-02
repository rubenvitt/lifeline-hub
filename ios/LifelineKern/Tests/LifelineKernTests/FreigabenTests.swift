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

    // MARK: Warteschlange der Rückfragen (Review: gebündelt, nacheinander, mit Frist)

    private let lager = UUID(uuidString: "00000000-0000-0000-0000-00000000000A")!
    private let elw = UUID(uuidString: "00000000-0000-0000-0000-00000000000B")!
    private let start = ContinuousClock.now

    private func frage(_ server: UUID, _ recht: Recht, titel: String = "Lager") -> Freigabefrage {
        Freigabefrage(server: server, titel: titel, recht: recht)
    }

    func testGleicheFragenTeilenSichEinenPlatzUndEineAntwort() {
        var schlange = Freigabewarteschlange<Int>()
        schlange.add(frage(lager, .standort), 1, jetzt: start)
        schlange.add(frage(lager, .mitteilungen), 2, jetzt: start)
        // Ein umbenannter Server fragt dasselbe: Server und Recht entscheiden.
        schlange.add(frage(lager, .standort, titel: "Lager neu"), 3, jetzt: start + .seconds(5))

        XCTAssertEqual(schlange.naechste, frage(lager, .standort))
        XCTAssertEqual(schlange.remove(frage(lager, .standort)), [1, 3])
        XCTAssertEqual(schlange.naechste, frage(lager, .mitteilungen), "verschiedene nacheinander")
        XCTAssertEqual(schlange.remove(frage(lager, .mitteilungen)), [2])
        XCTAssertNil(schlange.naechste)
        XCTAssertEqual(schlange.remove(frage(lager, .standort)), [])
    }

    func testFragenAndererServerEnden() {
        var schlange = Freigabewarteschlange<Int>()
        schlange.add(frage(lager, .standort), 1, jetzt: start)
        schlange.add(frage(elw, .standort, titel: "ELW"), 2, jetzt: start)
        schlange.add(frage(lager, .mitteilungen), 3, jetzt: start)

        XCTAssertEqual(schlange.removeFremde(aktiv: elw), [1, 3])
        XCTAssertEqual(schlange.naechste, frage(elw, .standort, titel: "ELW"))
        XCTAssertEqual(schlange.removeFremde(aktiv: nil), [2])
        XCTAssertNil(schlange.naechste)
    }

    /// Erscheint der Dialog nicht (Blatt, gerade schließender Dialog), hängt die Seite höchstens
    /// bis zur Frist; ab dem ersten Wartenden gezählt, ein späterer verlängert sie nicht.
    func testOhneAntwortEndetJedeFrageNachDerFrist() {
        XCTAssertEqual(Serverfreigabe.frist, .seconds(60))
        var schlange = Freigabewarteschlange<Int>()
        XCTAssertNil(schlange.naechsteFrist)
        schlange.add(frage(lager, .standort), 1, jetzt: start)
        schlange.add(frage(lager, .mitteilungen), 2, jetzt: start + .seconds(30))
        schlange.add(frage(lager, .standort), 3, jetzt: start + .seconds(50))

        XCTAssertEqual(schlange.naechsteFrist, start + .seconds(60))
        let frueh = schlange.removeAbgelaufene(jetzt: start + .seconds(59))
        XCTAssertEqual(frueh.fragen, [])
        XCTAssertEqual(frueh.wartende, [])

        let erste = schlange.removeAbgelaufene(jetzt: start + .seconds(60))
        XCTAssertEqual(erste.fragen, [frage(lager, .standort)])
        XCTAssertEqual(erste.wartende, [1, 3])
        XCTAssertEqual(schlange.naechste, frage(lager, .mitteilungen))
        XCTAssertEqual(schlange.naechsteFrist, start + .seconds(90))

        let zweite = schlange.removeAbgelaufene(jetzt: start + .seconds(120))
        XCTAssertEqual(zweite.fragen, [frage(lager, .mitteilungen)])
        XCTAssertEqual(zweite.wartende, [2])
        XCTAssertNil(schlange.naechsteFrist)
    }
}
