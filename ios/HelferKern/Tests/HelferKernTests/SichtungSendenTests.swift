import Foundation
import XCTest

@testable import HelferKern

/// „An Hub senden“ (LLH-2447) gegen `src-tauri/faelle/helfer-sichtung.json`: Body aus den offenen
/// Patienten, Entscheidung je Antwort, Stand danach, Frist mit Verbindung und Liste der Ziele.
/// Gegenstück: `SichtungSendenTest` in `android/helferkern`; der Server prüft jeden Body.
final class SichtungSendenFaelleTests: XCTestCase {
    struct Datei: Decodable {
        let sendung: [SendungFall]
        let antwort_sendung: [AntwortFall]
        let frist_verbunden: [FristFall]
        let ziele: [ZieleFall]
    }

    struct Antwort: Decodable {
        let status: Int
        let reason: String?
        let patients: [Quittungseingang]?
    }

    struct Danach: Decodable {
        let state: String?
        let reason: String?
        let offen: [String]
        let zeilen: [String: String]
    }

    struct SendungFall: Decodable {
        let beschreibung: String
        let lage: Roh
        let von: String?
        let jetzt: String
        let body: Roh?
        let antwort: Antwort?
        let folge: String?
        let danach: Danach
    }

    struct AntwortFall: Decodable {
        let weg: String
        let status: Int
        let reason: String?
        let folge: String
    }

    struct FristFall: Decodable {
        let state: String
        let offen: Bool
        let stunden_seit_aenderung: Double
        let geloescht: Bool
    }

    struct Kopplung: Decodable {
        let server: String
        let einsatz_id: Int64
        let name: String
    }

    struct Erwartet: Decodable {
        let weg: String
        let server: String
        let einsatz_id: Int64
        let sendbar: Bool
        let vermittelt: Bool?
        let erreichbar: Bool?
    }

    struct ZieleFall: Decodable {
        let beschreibung: String
        let kopplung: Kopplung?
        let heimat: String?
        let heimat_ziele: Roh
        let erwartet: [Erwartet]
    }

    /// Ein JSON-Wert, roh weitergereicht.
    struct Roh: Decodable {
        let wert: Any

        init(from decoder: Decoder) throws {
            wert = try Roh.lies(try decoder.singleValueContainer())
        }

        static func lies(_ c: SingleValueDecodingContainer) throws -> Any {
            if c.decodeNil() { return NSNull() }
            if let b = try? c.decode(Bool.self) { return b }
            if let n = try? c.decode(Double.self) { return n }
            if let s = try? c.decode(String.self) { return s }
            if let a = try? c.decode([Roh].self) { return a.map(\.wert) }
            return try c.decode([String: Roh].self).mapValues(\.wert)
        }

        var daten: Data { try! JSONSerialization.data(withJSONObject: wert, options: [.sortedKeys]) }
    }

    /// JSON ohne Felder mit `null` (sie dürfen im Body fehlen), Zahlen als Double (der Body hat keine
    /// Wahrheitswerte).
    static func ohneNull(_ wert: Any) -> Any {
        switch wert {
        case let d as [String: Any]: d.filter { !($0.value is NSNull) }.mapValues(ohneNull)
        case let a as [Any]: a.map(ohneNull)
        case let n as NSNumber: n.doubleValue
        default: wert
        }
    }

    static func zeit(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }

    func testSendungen() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        XCTAssertGreaterThanOrEqual(datei.sendung.count, 5)
        for fall in datei.sendung {
            let wo = fall.beschreibung
            var lage = try Sichtungslage.dekodiert(fall.lage.daten)
            let auftrag = lage.sendeauftrag(jetzt: Self.zeit(fall.jetzt), von: fall.von)
            switch (auftrag, fall.body) {
            case (nil, nil): break
            case (let a?, let erwartet?):
                let ist = try JSONSerialization.jsonObject(with: a.kodiert())
                XCTAssertEqual(
                    Self.ohneNull(ist) as? NSDictionary, Self.ohneNull(erwartet.wert) as? NSDictionary, wo)
            default:
                XCTFail("\(wo): Auftrag \(auftrag == nil ? "fehlt" : "unerwartet")")
            }
            if let antwort = fall.antwort, let auftrag {
                let weg = try XCTUnwrap(lage.verbindung?.weg, wo)
                let folge = entscheideSendung(weg: weg, status: antwort.status, grund: antwort.reason)
                XCTAssertEqual(folge.code, fall.folge, wo)
                lage.nachSendung(auftrag, folge: folge, quittungen: antwort.patients ?? [])
            }
            XCTAssertEqual(lage.verbindung?.stand.rawValue, fall.danach.state, wo)
            XCTAssertEqual(lage.verbindung?.grund?.rawValue, fall.danach.reason, wo)
            XCTAssertEqual(lage.offene.map(\.nummer), fall.danach.offen, wo)
            var zeilen: [String: String] = [:]
            for p in lage.patienten { zeilen[p.nummer] = lage.zustellung(p).code }
            XCTAssertEqual(zeilen, fall.danach.zeilen, wo)
            // Die Ablage behält Verbindung und Quittungen.
            XCTAssertEqual(try Sichtungslage.dekodiert(lage.kodiert()), lage, wo)
        }
    }

    func testAntwortenAufDieSendung() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        for fall in datei.antwort_sendung {
            let weg = try XCTUnwrap(Sendeweg(rawValue: fall.weg))
            XCTAssertEqual(
                entscheideSendung(weg: weg, status: fall.status, grund: fall.reason).code, fall.folge,
                "\(fall.weg) \(fall.status) \(fall.reason ?? "")")
        }
    }

    func testFristMitVerbindung() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        let start = Date(timeIntervalSince1970: 1_796_000_000)
        for fall in datei.frist_verbunden {
            var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
            _ = lage.erfasse(nummer: "1", kategorie: .sk1, jetzt: start)
            let ziel = Sendeziel(
                weg: .geraet, server: "https://hub.example", einsatzId: 7, stichwort: "MANV", ort: nil,
                gefuehrtVon: nil, sendbar: true)
            lage.verbinde(ziel, bestaetigt: fall.state != "pending", jetzt: start)
            if !fall.offen {
                let auftrag = try XCTUnwrap(lage.sendeauftrag(jetzt: start, von: nil))
                lage.nachSendung(
                    auftrag, folge: .quittiert,
                    quittungen: [Quittungseingang(clientId: lage.patienten[0].clientId, registrierNr: "R-001", ergebnis: "new")])
            }
            if fall.state == "released" { lage.loese(.vonHand) }
            XCTAssertEqual(lage.verbindung?.stand.rawValue, fall.state)
            let jetzt = start.addingTimeInterval(fall.stunden_seit_aenderung * 3600)
            XCTAssertEqual(
                lage.isAbgelaufen(jetzt: jetzt), fall.geloescht,
                "\(fall.state) offen \(fall.offen) \(fall.stunden_seit_aenderung) h")
        }
    }

    func testZiele() throws {
        let datei = try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self)
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        for fall in datei.ziele {
            let heimatZiele = try d.decode([Heimatsendeziel].self, from: fall.heimat_ziele.daten)
            let kopplung = fall.kopplung.map {
                Kopplungsziel(server: $0.server, einsatzId: $0.einsatz_id, name: $0.name)
            }
            let ziele = Sendeziel.liste(kopplung: kopplung, heimat: fall.heimat, heimatZiele: heimatZiele)
            XCTAssertEqual(
                ziele.map { "\($0.weg.rawValue) \($0.server) \($0.einsatzId) \($0.sendbar) \($0.vermittelt) \($0.erreichbar)" },
                fall.erwartet.map {
                    "\($0.weg) \($0.server) \($0.einsatz_id) \($0.sendbar) \($0.vermittelt ?? false) \($0.erreichbar ?? true)"
                }, fall.beschreibung)
        }
    }
}

final class SichtungSendenTests: XCTestCase {
    let start = Date(timeIntervalSince1970: 1_796_000_000)
    let ziel = Sendeziel(
        weg: .geraet, server: "https://hub.example", einsatzId: 7, stichwort: "MANV Bahnhof", ort: nil,
        gefuehrtVon: "Hub", sendbar: true)

    func lageMitZwei() -> Sichtungslage {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        _ = lage.erfasse(nummer: "111", kategorie: .sk1, jetzt: start)
        _ = lage.erfasse(nummer: nil, kategorie: nil, jetzt: start)
        return lage
    }

    func testOhneVerbindungGibtEsKeinenAuftrag() {
        XCTAssertNil(lageMitZwei().sendeauftrag(jetzt: start, von: nil))
    }

    func testVerbindenMachtAlleOffenUndWartetOhneBestaetigung() {
        var lage = lageMitZwei()
        lage.verbinde(ziel, bestaetigt: false, jetzt: start)
        XCTAssertEqual(lage.verbindung?.stand, .vorgemerkt)
        XCTAssertEqual(lage.offene.count, 2)
        XCTAssertEqual(lage.band, .vorgemerkt)
        XCTAssertNotNil(lage.sendeauftrag(jetzt: start, von: nil))
    }

    func testEineAenderungWaehrendDerSendungBleibtOffen() throws {
        var lage = lageMitZwei()
        lage.verbinde(ziel, bestaetigt: true, jetzt: start)
        let auftrag = try XCTUnwrap(lage.sendeauftrag(jetzt: start, von: nil))
        let erster = lage.patienten[0].clientId
        _ = lage.nachsichten(clientId: erster, kategorie: .sk2, jetzt: start.addingTimeInterval(5))
        lage.nachSendung(
            auftrag, folge: .quittiert,
            quittungen: lage.patienten.enumerated().map {
                Quittungseingang(clientId: $0.element.clientId, registrierNr: "R-00\($0.offset + 1)", ergebnis: "new")
            })
        XCTAssertEqual(lage.offene.map(\.clientId), [erster])
        XCTAssertEqual(lage.band, .offen(1))
        XCTAssertEqual(lage.zustellung(lage.patienten[1]), .quittiert("R-002"))
    }

    func testEinFundortNachDerSendungMachtDenPatientenWiederOffenOhneDieFristZuBeruehren() throws {
        var lage = lageMitZwei()
        lage.verbinde(ziel, bestaetigt: true, jetzt: start)
        let auftrag = try XCTUnwrap(lage.sendeauftrag(jetzt: start, von: nil))
        lage.nachSendung(
            auftrag, folge: .quittiert,
            quittungen: lage.patienten.map { Quittungseingang(clientId: $0.clientId, registrierNr: "R-1", ergebnis: "matched") })
        XCTAssertTrue(lage.offene.isEmpty)
        XCTAssertEqual(lage.band, .allesUebermittelt)
        let geaendert = lage.geaendert
        lage.setzeFundort(clientId: lage.patienten[0].clientId, fundort: Fundort(lat: 1, lon: 2, genauigkeitM: 5))
        XCTAssertEqual(lage.offene.count, 1)
        XCTAssertEqual(lage.geaendert, geaendert)
    }

    func testEinAndererEinsatzVergisstDieQuittungen() throws {
        var lage = lageMitZwei()
        lage.verbinde(ziel, bestaetigt: true, jetzt: start)
        let auftrag = try XCTUnwrap(lage.sendeauftrag(jetzt: start, von: nil))
        lage.nachSendung(
            auftrag, folge: .quittiert,
            quittungen: lage.patienten.map { Quittungseingang(clientId: $0.clientId, registrierNr: "R-1", ergebnis: "new") })
        lage.verbinde(ziel, bestaetigt: true, jetzt: start)
        XCTAssertTrue(lage.offene.isEmpty, "derselbe Einsatz behält die Quittungen")
        var anderes = ziel
        anderes.einsatzId = 8
        lage.verbinde(anderes, bestaetigt: true, jetzt: start)
        XCTAssertEqual(lage.offene.count, 2)
        XCTAssertNil(lage.verbindung?.grund)
    }

    func testDieAntwortEinerAnderenVerbindungZaehltNicht() throws {
        var lage = lageMitZwei()
        lage.verbinde(ziel, bestaetigt: true, jetzt: start)
        let auftrag = try XCTUnwrap(lage.sendeauftrag(jetzt: start, von: nil))
        var anderes = ziel
        anderes.einsatzId = 8
        lage.verbinde(anderes, bestaetigt: true, jetzt: start)
        lage.nachSendung(auftrag, folge: .geloest(.einsatzWeg), quittungen: [])
        XCTAssertEqual(lage.verbindung?.stand, .verbunden)
        XCTAssertEqual(lage.verbindung?.einsatzId, 8)
    }

    func testVonHandGeloestSendetNichtsMehr() {
        var lage = lageMitZwei()
        lage.verbinde(ziel, bestaetigt: true, jetzt: start)
        lage.loese(.vonHand)
        XCTAssertNil(lage.sendeauftrag(jetzt: start, von: nil))
        XCTAssertEqual(lage.band, .geloest(.vonHand))
        XCTAssertEqual(lage.zustellung(lage.patienten[0]), .nichtZugestellt)
    }

    func testUebergabeergebnisZaehltNeuErgaenztUndMehrdeutig() {
        var lage = Sichtungslage(kuerzel: "S7", jetzt: start)
        _ = lage.erfasse(nummer: "111", kategorie: .sk1, jetzt: start, neueId: Self.ids("a"))
        _ = lage.erfasse(nummer: "222", kategorie: .sk2, jetzt: start, neueId: Self.ids("b"))
        _ = lage.erfasse(nummer: "333", kategorie: .sk3, jetzt: start, neueId: Self.ids("c"))
        _ = lage.erfasse(nummer: "444", kategorie: .sk3, jetzt: start, neueId: Self.ids("d"))
        let ergebnis = lage.uebergabeergebnis([
            Quittungseingang(clientId: "a", registrierNr: "R-1", ergebnis: "new"),
            Quittungseingang(clientId: "b", registrierNr: "R-2", ergebnis: "ambiguous"),
            Quittungseingang(clientId: "c", registrierNr: "R-3", ergebnis: "matched"),
            Quittungseingang(clientId: "d", registrierNr: "R-4", ergebnis: "cancelled"),
        ])
        XCTAssertEqual(ergebnis, Uebergabeergebnis(neu: 2, ergaenzt: 1, mehrfach: ["222"], nichtUebernommen: 1))
        XCTAssertEqual(
            Anzeige.uebergabe(ergebnis), "2 neu, 1 ergänzt, 1 nicht übernommen")
    }

    static func ids(_ vorne: String) -> () -> String {
        var n = 0
        return {
            n += 1
            return n == 1 ? vorne : "\(vorne)-\(n)"
        }
    }

    func testAlteAblageOhneVerbindungLiestSichWeiter() throws {
        let alt = """
            {"changed_at":"2026-12-04T09:50:00Z","patients":[{"changed_at":"2026-12-04T09:50:00Z",\
            "client_id":"p","number":"1","number_kind":"pat","triages":[{"at":"2026-12-04T09:50:00Z",\
            "category":"sk1","client_id":"s"}]}],"prefix":"S7","provisional_count":0,\
            "started_at":"2026-12-04T09:38:00Z"}
            """
        let lage = try Sichtungslage.dekodiert(Data(alt.utf8))
        XCTAssertNil(lage.verbindung)
        XCTAssertNil(lage.patienten[0].quittung)
        XCTAssertEqual(lage.band, .keins)
    }
}
