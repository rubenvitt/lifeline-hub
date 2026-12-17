import Foundation
import XCTest

@testable import HelferKern

/// Rückkanal vom Hub (LLH-2451) gegen `src-tauri/faelle/helfer-sichtung.json` („stand“): Body aus
/// den quittierten Patienten, Stand danach, geltende Kategorie, Zähler, Storno und Verbleib.
/// Gegenstück: `SichtungStandTest` in `android/helferkern`; der Server prüft jeden Body.
final class SichtungStandFaelleTests: XCTestCase {
    typealias Roh = SichtungSendenFaelleTests.Roh

    struct Datei: Decodable {
        let stand: [StandFall]
    }

    struct Antwort: Decodable {
        let status: Int
        let reason: String?
        let body: Roh?
    }

    struct Zeile: Decodable, Equatable {
        let kategorie: String?
        let vom_hub: Bool
        let storniert: Bool
        let verbleib: String?
        let nimmt_sichtung: Bool
    }

    struct Ziel: Decodable {
        let eingabe: String
        let ergebnis: String
    }

    struct Nachsichtung: Decodable {
        let nummer: String
        let kategorie: String
        let ergebnis: String
    }

    struct Danach: Decodable {
        let state: String?
        let reason: String?
        let changed_at: String
        let hub_fetched_at: String?
        let hub_zeit: [String: String]?
        let zaehler: [String: Int]
        let zeilen: [String: Zeile]
        let offen: [String]
        let ziele: [Ziel]
        let nachsichten: [Nachsichtung]
    }

    struct StandFall: Decodable {
        let beschreibung: String
        let lage: Roh
        let jetzt: String
        let body: Roh?
        let antwort: Antwort?
        let folge: String?
        let danach: Danach
    }

    static func zeit(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }

    func lade() throws -> Datei { try GemeinsameFaelle.load("helfer-sichtung.json", as: Datei.self) }

    func testStandVomHub() throws {
        let datei = try lade()
        XCTAssertGreaterThanOrEqual(datei.stand.count, 5)
        for fall in datei.stand {
            let wo = fall.beschreibung
            let jetzt = Self.zeit(fall.jetzt)
            var lage = try Sichtungslage.dekodiert(fall.lage.daten)
            let auftrag = lage.standauftrag()
            switch (auftrag, fall.body) {
            case (nil, nil): break
            case (let a?, let erwartet?):
                let ist = try JSONSerialization.jsonObject(with: a.kodiert())
                XCTAssertEqual(ist as? NSDictionary, erwartet.wert as? NSDictionary, wo)
            default:
                XCTFail("\(wo): Auftrag \(auftrag == nil ? "fehlt" : "unerwartet")")
            }
            if let antwort = fall.antwort, let auftrag {
                let folge = entscheideSendung(weg: auftrag.weg, status: antwort.status, grund: antwort.reason)
                XCTAssertEqual(folge.code, fall.folge, wo)
                let inhalt = try antwort.body.map { try XCTUnwrap(Standantwort.dekodiert($0.daten), wo) }
                lage.nachStand(auftrag, folge: folge, antwort: inhalt, jetzt: jetzt)
            }
            let d = fall.danach
            XCTAssertEqual(lage.verbindung?.stand.rawValue, d.state, wo)
            XCTAssertEqual(lage.verbindung?.grund?.rawValue, d.reason, wo)
            // Abholen ist keine Änderung im Sinn der Frist (R7).
            XCTAssertEqual(lage.geaendert, Self.zeit(d.changed_at), wo)
            XCTAssertEqual(lage.hubAbgeholt, d.hub_fetched_at.map(Self.zeit), wo)
            for (nummer, zeit) in d.hub_zeit ?? [:] {
                let p = try XCTUnwrap(lage.patienten.first { $0.nummer == nummer }, wo)
                XCTAssertEqual(p.hubstand?.gesichtet, Self.zeit(zeit), "\(wo): \(nummer)")
            }
            let z = lage.zaehler
            var zaehler = Dictionary(uniqueKeysWithValues: Sichtungskategorie.allCases.map { ($0.rawValue, z[$0]) })
            zaehler["nicht_gesichtet"] = z.nichtGesichtet
            XCTAssertEqual(zaehler, d.zaehler, wo)
            for (nummer, erwartet) in d.zeilen {
                let p = try XCTUnwrap(lage.patienten.first { $0.nummer == nummer }, "\(wo): \(nummer)")
                let ist = Zeile(
                    kategorie: p.geltendeKategorie?.rawValue, vom_hub: p.isKategorieVomHub, storniert: p.isStorniert,
                    verbleib: p.verbleib?.rawValue, nimmt_sichtung: p.nimmtSichtung)
                XCTAssertEqual(ist, erwartet, "\(wo): \(nummer)")
            }
            XCTAssertEqual(lage.offene.map(\.nummer), d.offen, wo)
            // Die Ablage behält den Stand.
            XCTAssertEqual(try Sichtungslage.dekodiert(lage.kodiert()), lage, wo)
            for ziel in d.ziele {
                XCTAssertEqual(lage.ziel(fuer: ziel.eingabe).code, ziel.ergebnis, "\(wo): \(ziel.eingabe)")
            }
            for n in d.nachsichten {
                let p = try XCTUnwrap(lage.patienten.first { $0.nummer == n.nummer }, "\(wo): \(n.nummer)")
                let ergebnis = lage.nachsichten(
                    clientId: p.clientId, kategorie: Sichtungskategorie(rawValue: n.kategorie), jetzt: jetzt)
                XCTAssertEqual(ergebnis.code, n.ergebnis, "\(wo): nachsichten \(n.nummer)")
            }
        }
    }

    /// Lage des ersten Falls nach dem Abholen.
    func abgeholt() throws -> (Sichtungslage, Standauftrag, Standantwort, Date) {
        let fall = try XCTUnwrap(try lade().stand.first)
        var lage = try Sichtungslage.dekodiert(fall.lage.daten)
        let auftrag = try XCTUnwrap(lage.standauftrag())
        let antwort = try XCTUnwrap(Standantwort.dekodiert(try XCTUnwrap(fall.antwort?.body).daten))
        let jetzt = Self.zeit(fall.jetzt)
        lage.nachStand(auftrag, folge: .quittiert, antwort: antwort, jetzt: jetzt)
        return (lage, auftrag, antwort, jetzt)
    }

    func testEineHubSichtungWirdNieZurEigenenUndNieZurueckgesendet() throws {
        let (lage, _, _, jetzt) = try abgeholt()
        let p = try XCTUnwrap(lage.patienten.first { $0.nummer == "12345678" })
        XCTAssertTrue(p.isKategorieVomHub)
        XCTAssertEqual(p.sichtungen.count, 1)
        XCTAssertEqual(p.kategorie, .sk2)
        // Offen bleibt nur, was das Handy selbst geändert hat.
        XCTAssertFalse(lage.isOffen(p))
        let body = try XCTUnwrap(lage.sendeauftrag(jetzt: jetzt, von: nil)).body
        XCTAssertEqual(body.patienten.map(\.nummer), ["77"])
    }

    func testBerichtZeigtGeltendeKategorieUndStornierteAlsEigenenBlock() throws {
        let (lage, _, _, jetzt) = try abgeholt()
        let b = lage.bericht(jetzt: jetzt)
        XCTAssertEqual(b.patientenAnzahl, 3)
        XCTAssertEqual(b.zeilen.map(\.nummer), ["77", "S7-001", "12345678"])
        let hub = try XCTUnwrap(b.zeilen.first { $0.nummer == "12345678" })
        XCTAssertEqual(hub.kategorie, Anzeige.kategorie(.sk1))
        XCTAssertTrue(hub.isVomHub)
        XCTAssertEqual(b.zeilen.first { $0.nummer == "S7-001" }?.verbleib, Anzeige.abtransportiert)
        XCTAssertEqual(b.stornierte.map(\.nummer), ["AB12"])
    }

    func testEinAndererEinsatzVergisstDenStand() throws {
        let (lage, auftrag, antwort, jetzt) = try abgeholt()
        let gleich = Sendeziel(
            weg: .geraet, server: "https://hub.example/", einsatzId: 7, stichwort: "MANV Bahnhof", ort: nil,
            gefuehrtVon: nil, sendbar: true)
        var dieselbe = lage
        dieselbe.verbinde(gleich, bestaetigt: true, jetzt: jetzt)
        XCTAssertEqual(dieselbe.hubAbgeholt, lage.hubAbgeholt)
        var neu = lage
        var anders = gleich
        anders.einsatzId = 8
        neu.verbinde(anders, bestaetigt: true, jetzt: jetzt)
        XCTAssertNil(neu.hubAbgeholt)
        XCTAssertTrue(neu.patienten.allSatisfy { $0.hubstand == nil && $0.quittung == nil })
        // Ein Auftrag des alten Einsatzes zählt nach dem Wechsel nicht.
        var danach = neu
        danach.nachStand(auftrag, folge: .quittiert, antwort: antwort, jetzt: jetzt)
        XCTAssertEqual(danach, neu)
    }

    func testEineUnlesbareAntwortIstKeine() throws {
        XCTAssertNil(Standantwort.dekodiert(Data("{}".utf8)))
        XCTAssertNil(Standantwort.dekodiert(Data(#"{"server_time":"gestern","patients":[]}"#.utf8)))
        let unbekannt = try XCTUnwrap(
            Standantwort.dekodiert(
                Data(
                    #"{"server_time":"2026-12-04T10:00:00Z","patients":[{"client_id":"a","registration_number":"R-1","category":"sk9","triaged_at":null,"own":false,"cancelled":false,"whereabouts":"elsewhere","accepts_triage":true,"neu":1}]}"#
                        .utf8)))
        XCTAssertEqual(unbekannt.patienten.first?.verbleib, "elsewhere")
    }
}
