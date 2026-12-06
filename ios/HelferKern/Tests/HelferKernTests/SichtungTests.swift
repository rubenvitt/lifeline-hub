import Foundation
import XCTest

@testable import HelferKern

/// Sichtungslage am Handy (LLH-2445) gegen `src-tauri/faelle/helfer-sichtung.json`: Aufbereitung
/// der PAT-Nummer, vorläufige Nummer, Frist und Abläufe mit Zählern und Liste. Gegenstück im
/// Android-Kern ab LLH-2446; der Server liest `pat_nummer` aus derselben Datei.
final class SichtungFaelleTests: XCTestCase {
    struct Datei: Decodable {
        let pat_nummer: [PatFall]
        let vorlaeufige_nummer: [VorlaeufigFall]
        let frist: [FristFall]
        let ablauf: [AblaufFall]
    }

    struct PatFall: Decodable {
        let eingabe: String
        let ergebnis: String
    }

    struct VorlaeufigFall: Decodable {
        let kuerzel: String
        let laufend: Int
        let ergebnis: String
    }

    struct FristFall: Decodable {
        let stunden_seit_aenderung: Double
        let geloescht: Bool
    }

    struct Schritt: Decodable {
        let art: String
        let eingabe: String?
        let nummer: String?
        let kategorie: String?
        let text: String?
        let erwartet: String?
        let ergebnis: String
    }

    struct AblaufFall: Decodable {
        let beschreibung: String
        let schritte: [Schritt]
        let zaehler: [String: Int]
        let liste: [String]
    }

    static let start = Date(timeIntervalSince1970: 1_796_000_000)

    func testPatNummernWerdenWieAmHubAufbereitet() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        XCTAssertFalse(datei.pat_nummer.isEmpty)
        for fall in datei.pat_nummer {
            XCTAssertEqual(Sichtungslage.aufbereitet(fall.eingabe), fall.ergebnis, fall.eingabe)
        }
    }

    func testVorlaeufigeNummernAusKuerzelUndLaufenderZahl() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        for fall in datei.vorlaeufige_nummer {
            XCTAssertEqual(
                Sichtungslage.vorlaeufigeNummer(kuerzel: fall.kuerzel, laufend: fall.laufend), fall.ergebnis)
        }
    }

    func testFristNachLetzterAenderung() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        for fall in datei.frist {
            var lage = Sichtungslage(kuerzel: "S7", jetzt: Self.start)
            _ = lage.erfasse(nummer: nil, kategorie: .sk1, jetzt: Self.start)
            let jetzt = Self.start.addingTimeInterval(fall.stunden_seit_aenderung * 3600)
            XCTAssertEqual(lage.isAbgelaufen(jetzt: jetzt), fall.geloescht, "\(fall.stunden_seit_aenderung) h")
        }
    }

    func testAblaeufe() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        XCTAssertFalse(datei.ablauf.isEmpty)
        for fall in datei.ablauf {
            var lage = Sichtungslage(kuerzel: "S7", jetzt: Self.start)
            for (i, schritt) in fall.schritte.enumerated() {
                let jetzt = Self.start.addingTimeInterval(Double(i + 1) * 60)
                let kategorie = try schritt.kategorie.map { roh in
                    try XCTUnwrap(Sichtungskategorie(rawValue: roh), roh)
                }
                let wo = "\(fall.beschreibung), Schritt \(i + 1)"
                switch schritt.art {
                case "gescannt":
                    let ziel = lage.ziel(fuer: schritt.eingabe ?? "")
                    XCTAssertEqual(ziel.code, schritt.ergebnis, wo)
                case "erfasst":
                    let ergebnis = lage.erfasse(nummer: schritt.nummer, kategorie: kategorie, jetzt: jetzt)
                    XCTAssertEqual(ergebnis.code, schritt.ergebnis, wo)
                case "nachgesichtet":
                    let id = lage.patient(nummer: schritt.nummer ?? "")?.clientId ?? "fehlt"
                    let ergebnis = lage.nachsichten(clientId: id, kategorie: kategorie, jetzt: jetzt)
                    XCTAssertEqual(ergebnis.code, schritt.ergebnis, wo)
                case "notiz":
                    let id = try XCTUnwrap(lage.patient(nummer: schritt.nummer ?? "")?.clientId, wo)
                    let ergebnis = lage.setzeNotiz(clientId: id, text: schritt.text ?? "", jetzt: jetzt)
                    XCTAssertEqual(ergebnis.code, schritt.ergebnis, wo)
                    XCTAssertEqual(lage.patient(clientId: id)?.notiz, schritt.erwartet, wo)
                default:
                    XCTFail("unbekannte Art \(schritt.art)")
                }
            }
            let z = lage.zaehler
            var ist: [String: Int] = ["nicht_gesichtet": z.nichtGesichtet]
            for k in Sichtungskategorie.allCases { ist[k.rawValue] = z[k] }
            XCTAssertEqual(ist, fall.zaehler, fall.beschreibung)
            XCTAssertEqual(lage.liste.map(\.nummer), fall.liste, fall.beschreibung)
        }
    }
}

final class SichtungslageTests: XCTestCase {
    let start = Date(timeIntervalSince1970: 1_796_000_000)

    func testDasKuerzelIstSZifferEinsBisNeun() {
        var gen = SystemRandomNumberGenerator()
        for _ in 0..<50 {
            let k = Sichtungslage.zufallsKuerzel(using: &gen)
            XCTAssertTrue(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9"].contains(k), k)
        }
    }

    func testOhneTascheZaehltDieLaufendeNummerWeiter() {
        var lage = Sichtungslage(kuerzel: "S4", jetzt: start)
        XCTAssertEqual(lage.naechsteVorlaeufigeNummer, "S4-001")
        _ = lage.erfasse(nummer: nil, kategorie: .sk3, jetzt: start)
        _ = lage.erfasse(nummer: "123", kategorie: .sk3, jetzt: start)
        XCTAssertEqual(lage.naechsteVorlaeufigeNummer, "S4-002")
        _ = lage.erfasse(nummer: nil, kategorie: .sk2, jetzt: start)
        XCTAssertEqual(lage.patienten.map(\.nummer), ["S4-001", "123", "S4-002"])
        XCTAssertEqual(lage.patienten.map(\.art), [.provisional, .pat, .provisional])
    }

    func testEinGescannterTextMitDemMusterDerVorlaeufigenNummerFindetDenPatienten() {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        _ = lage.erfasse(nummer: nil, kategorie: .sk3, jetzt: start)
        XCTAssertEqual(lage.ziel(fuer: "S7-001").code, "vorhanden")
    }

    func testErfassenFuehrtFundortVerfasserUndZeitenMit() throws {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        let ort = Fundort(lat: 52.3712, lon: 9.7361, genauigkeitM: 6)
        let spaeter = start.addingTimeInterval(120)
        guard case .ok(let id) = lage.erfasse(
            nummer: "12345678", kategorie: .sk2, jetzt: spaeter, fundort: ort, von: "J. Muster")
        else { return XCTFail("nicht erfasst") }
        let p = try XCTUnwrap(lage.patient(clientId: id))
        XCTAssertEqual(p.fundort, ort)
        XCTAssertEqual(p.gesichtetVon, "J. Muster")
        XCTAssertEqual(p.erfasst, spaeter)
        XCTAssertEqual(p.kategorie, .sk2)
        XCTAssertFalse(p.isNachgesichtet)
        XCTAssertEqual(lage.geaendert, spaeter)
        XCTAssertEqual(lage.begonnen, start)
        XCTAssertNotEqual(p.clientId, p.sichtungen[0].clientId)
    }

    func testDerFundortKommtEinmalNachUndBleibt() throws {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        guard case .ok(let id) = lage.erfasse(nummer: "1", kategorie: .sk2, jetzt: start)
        else { return XCTFail() }
        let erst = Fundort(lat: 1, lon: 2, genauigkeitM: 5)
        lage.setzeFundort(clientId: id, fundort: erst)
        lage.setzeFundort(clientId: id, fundort: Fundort(lat: 3, lon: 4, genauigkeitM: 5))
        XCTAssertEqual(lage.patient(clientId: id)?.fundort, erst)
        XCTAssertEqual(lage.geaendert, start)
    }

    func testNachsichtenBehaeltDenVerlaufInZeitfolge() throws {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        guard case .ok(let id) = lage.erfasse(nummer: "1", kategorie: .sk2, jetzt: start)
        else { return XCTFail() }
        _ = lage.nachsichten(clientId: id, kategorie: .sk1, jetzt: start.addingTimeInterval(60))
        let p = try XCTUnwrap(lage.patient(clientId: id))
        XCTAssertEqual(p.sichtungen.map(\.kategorie), [.sk2, .sk1])
        XCTAssertEqual(p.kategorie, .sk1)
        XCTAssertTrue(p.isNachgesichtet)
        XCTAssertEqual(p.verlauf.map(\.kategorie), [.sk1, .sk2], "Verlauf zeigt das Neueste oben")
    }

    func testGrenzenWieAmServer() {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        guard case .ok(let id) = lage.erfasse(nummer: "1", kategorie: .sk2, jetzt: start)
        else { return XCTFail() }
        for _ in 1..<Sichtungslage.sichtungenMax {
            XCTAssertEqual(lage.nachsichten(clientId: id, kategorie: .sk3, jetzt: start).code, "ok")
        }
        XCTAssertEqual(
            lage.nachsichten(clientId: id, kategorie: .sk3, jetzt: start).code, "zu_viele_sichtungen")

        for _ in 1..<Sichtungslage.patientenMax {
            _ = lage.erfasse(nummer: nil, kategorie: .sk4, jetzt: start)
        }
        XCTAssertEqual(lage.patienten.count, Sichtungslage.patientenMax)
        XCTAssertEqual(lage.erfasse(nummer: nil, kategorie: .sk4, jetzt: start).code, "lage_voll")
        XCTAssertEqual(Sichtungslage.notizMax, 200)
        XCTAssertEqual(Sichtungslage.nummerMax, 32)
    }

    func testDieNotizZaehltWieDerServerInUnicodeZeichen() {
        var lage = Sichtungslage(kuerzel: "S2", jetzt: start)
        guard case .ok(let id) = lage.erfasse(nummer: nil, kategorie: .sk2, jetzt: start) else {
            return XCTFail()
        }
        // Eine Familie ist ein Zeichen für Swift, aber sieben für den Server (`chars()`).
        let familie = "👨‍👩‍👧‍👦"
        lage.setzeNotiz(clientId: id, text: String(repeating: familie, count: 100), jetzt: start)
        let notiz = lage.patient(clientId: id)?.notiz ?? ""
        XCTAssertLessThanOrEqual(notiz.unicodeScalars.count, Sichtungslage.notizMax)
        XCTAssertFalse(notiz.isEmpty)
    }

    func testDieAblageLiestWasSieSchreibt() throws {
        var lage = Sichtungslage(kuerzel: "S2", jetzt: start)
        _ = lage.erfasse(
            nummer: "AB-12", kategorie: nil, jetzt: start, fundort: Fundort(lat: 1, lon: 2, genauigkeitM: nil),
            von: nil)
        let daten = try lage.kodiert()
        XCTAssertEqual(try Sichtungslage.dekodiert(daten), lage)
    }

    func testDerFeldnameDerPatientenIstDerDesServers() throws {
        var lage = Sichtungslage(kuerzel: "S2", jetzt: start)
        _ = lage.erfasse(nummer: "AB-12", kategorie: .sk1, jetzt: start)
        let json = try XCTUnwrap(
            try JSONSerialization.jsonObject(with: lage.kodiert()) as? [String: Any])
        let p = try XCTUnwrap((json["patients"] as? [[String: Any]])?.first)
        XCTAssertEqual(p["number"] as? String, "AB12")
        XCTAssertEqual(p["number_kind"] as? String, "pat")
        XCTAssertNotNil(p["client_id"])
        let s = try XCTUnwrap((p["triages"] as? [[String: Any]])?.first)
        XCTAssertEqual(s["category"] as? String, "sk1")
        XCTAssertNotNil(s["at"])
    }

    func testBerichtFuerDasPdf() {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        _ = lage.erfasse(nummer: "1", kategorie: .sk2, jetzt: start, fundort: nil, von: "J. Muster")
        guard case .ok(let id) = lage.erfasse(nummer: nil, kategorie: .sk3, jetzt: start.addingTimeInterval(60))
        else { return XCTFail() }
        _ = lage.setzeNotiz(clientId: id, text: "Bein", jetzt: start.addingTimeInterval(90))
        let bericht = lage.bericht(jetzt: start.addingTimeInterval(120))
        XCTAssertEqual(bericht.titel, "Sichtung S7")
        XCTAssertEqual(bericht.zaehler[.sk2], 1)
        XCTAssertEqual(bericht.patientenAnzahl, 2)
        XCTAssertEqual(bericht.zeilen.map(\.nummer), ["S7-001", "1"])
        XCTAssertEqual(bericht.zeilen[0].notiz, "Bein")
        XCTAssertEqual(bericht.zeilen[1].gesichtetVon, "J. Muster")
        XCTAssertEqual(bericht.zeilen[0].kategorie, Anzeige.kategorie(.sk3))
        XCTAssertEqual(Anzeige.kategorie(nil), Anzeige.nichtGesichtet)
        XCTAssertEqual(Sichtungskategorie.allCases.map(Anzeige.kategorie), ["SK I", "SK II", "SK III", "SK IV", "tot", "unverletzt"])
    }
}
