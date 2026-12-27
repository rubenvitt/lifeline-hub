import Foundation
import XCTest

@testable import HelferKern

/// Geführte Vorsichtung (LLH-2449) gegen `src-tauri/faelle/helfer-vorsichtung.json`; der Android-Kern
/// (`VorsichtungTest`) und der Server (`crates/lifeline-fachmodule/src/helfer/vorsichtung.rs`) prüfen dieselben Fälle.
final class VorsichtungTests: XCTestCase {
    struct Datei: Decodable {
        let ablauf: [Fall]
    }

    struct Fall: Decodable {
        let name: String
        let verfahren: String
        let eingaben: [String]
        let erwartet: Erwartet
    }

    struct Erwartet: Decodable {
        let stand: String
        let kategorie: String?
        let grund: String?
        let blutung: Bool?
        let schritt: String?
    }

    func testGemeinsameFaelle() throws {
        let datei = try GemeinsameFaelle.load("helfer-vorsichtung.json", as: Datei.self)
        XCTAssertGreaterThan(datei.ablauf.count, 20)
        for fall in datei.ablauf {
            let v = try XCTUnwrap(Vorsichtungsverfahren.mit(kennung: fall.verfahren), fall.name)
            var gang = Vorsichtungsgang(verfahren: v)
            for e in fall.eingaben {
                switch e {
                case "ja": gang.ja()
                case "nein": gang.nein()
                case "weiter": gang.weiter()
                case "zurueck": gang.zurueck()
                default: XCTFail("\(fall.name): unbekannte Eingabe \(e)")
                }
            }
            switch (fall.erwartet.stand, gang.stand) {
            case ("vorschlag", .vorschlag(let vorschlag)):
                XCTAssertEqual(vorschlag.kategorie.rawValue, fall.erwartet.kategorie, fall.name)
                XCTAssertEqual(vorschlag.vorsichtung.grund, fall.erwartet.grund, fall.name)
                XCTAssertEqual(vorschlag.vorsichtung.blutungGestoppt, fall.erwartet.blutung, fall.name)
                XCTAssertEqual(vorschlag.vorsichtung.verfahren, v.kennung, fall.name)
            case ("frage", .frage(let s)), ("massnahme", .massnahme(let s)):
                XCTAssertEqual(s.kennung, fall.erwartet.schritt, fall.name)
            default:
                XCTFail("\(fall.name): erwartet \(fall.erwartet.stand), ist \(gang.stand)")
            }
        }
    }

    func testDreiVerfahrenOhneSk4UndUnverletzt() {
        XCTAssertEqual(Vorsichtungsverfahren.alle.map(\.kennung), ["mstart-by-2025", "prior-2018", "tacstart-2018"])
        for v in Vorsichtungsverfahren.alle {
            let kategorien = v.schritte.compactMap(\.kategorie) + [v.sonst.kategorie]
            XCTAssertFalse(kategorien.contains(.sk4))
            XCTAssertFalse(kategorien.contains(.unverletzt))
            XCTAssertFalse(v.lage.isEmpty)
        }
    }

    func testZurueckAmAnfangFuehrtHinaus() {
        var gang = Vorsichtungsgang(verfahren: Vorsichtungsverfahren.alle[0])
        XCTAssertFalse(gang.kannZurueck)
        XCTAssertFalse(gang.zurueck())
        gang.nein()
        XCTAssertTrue(gang.kannZurueck)
        XCTAssertTrue(gang.zurueck())
    }

    func testBeschreibung() {
        XCTAssertEqual(
            Vorsichtungsverfahren.beschreibung(
                Vorsichtung(verfahren: "prior-2018", grund: "atmung", blutungGestoppt: true)),
            "PRIOR: Atemstörung · Blutung gestoppt")
        XCTAssertEqual(
            Vorsichtungsverfahren.beschreibung(
                Vorsichtung(verfahren: "mstart-by-2025", grund: "sonst", blutungGestoppt: false)),
            "mSTaRT: Keiner der Punkte")
        XCTAssertNil(
            Vorsichtungsverfahren.beschreibung(Vorsichtung(verfahren: "x-1", grund: "a", blutungGestoppt: false)))
    }

    func testEinstellung() {
        var e = Vorsichtungseinstellung()
        XCTAssertTrue(e.mussFestlegen)
        XCTAssertTrue(e.zeigtGefuehrt)
        XCTAssertFalse(e.beginntGefuehrt)
        e.eigenes = Vorsichtungseinstellung.ohne
        XCTAssertFalse(e.zeigtGefuehrt)
        e.immerGefuehrt = true
        XCTAssertFalse(e.beginntGefuehrt)
        e.eigenes = "prior-2018"
        XCTAssertTrue(e.beginntGefuehrt)
        XCTAssertEqual(e.verfahren?.name, "PRIOR")
        // Vorgabe der Organisation sperrt und gilt vor der eigenen Wahl.
        e.vorgabe = "tacstart-2018"
        XCTAssertTrue(e.isGesperrt)
        XCTAssertEqual(e.verfahren?.kennung, "tacstart-2018")
        // Eine unbekannte Vorgabe (neuere Fassung am Server) sperrt nicht.
        e.vorgabe = "neu-2030"
        XCTAssertFalse(e.isGesperrt)
        XCTAssertEqual(e.verfahren?.kennung, "prior-2018")
    }

    func testNurDerVorschlagWirdMitgeschrieben() throws {
        let t = Date(timeIntervalSince1970: 1_800_000_000)
        var n = 0
        let id: () -> String = {
            n += 1
            return "id-\(n)"
        }
        let vorschlag = Vorsichtungsvorschlag(
            kategorie: .sk1, vorsichtung: Vorsichtung(verfahren: "prior-2018", grund: "atmung", blutungGestoppt: true))
        var lage = Sichtungslage(kuerzel: "S1", jetzt: t)
        lage.erfasse(nummer: "A1", kategorie: .sk1, jetzt: t, vorschlag: vorschlag, neueId: id)
        lage.erfasse(nummer: "A2", kategorie: .sk2, jetzt: t, vorschlag: vorschlag, neueId: id)
        XCTAssertEqual(lage.patienten[0].sichtungen[0].vorsichtung, vorschlag.vorsichtung)
        XCTAssertNil(lage.patienten[1].sichtungen[0].vorsichtung)
        lage.nachsichten(clientId: "id-3", kategorie: .sk1, jetzt: t, vorschlag: vorschlag, neueId: id)
        XCTAssertEqual(lage.patienten[1].sichtungen[1].vorsichtung, vorschlag.vorsichtung)
        XCTAssertEqual(lage.bericht(jetzt: t).zeilen.map(\.grund).count, 2)

        // Ablage und Sendung tragen method, reason, bleeding_controlled; ohne Vorsichtung fehlen sie.
        let wieder = try Sichtungslage.dekodiert(lage.kodiert())
        XCTAssertEqual(wieder, lage)
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        let mit = try XCTUnwrap(
            JSONSerialization.jsonObject(with: e.encode(lage.patienten[0].sichtungen[0])) as? [String: Any])
        XCTAssertEqual(mit["method"] as? String, "prior-2018")
        XCTAssertEqual(mit["reason"] as? String, "atmung")
        XCTAssertEqual(mit["bleeding_controlled"] as? Bool, true)
        let ohne = try XCTUnwrap(
            JSONSerialization.jsonObject(with: e.encode(lage.patienten[1].sichtungen[0])) as? [String: Any])
        XCTAssertNil(ohne["method"])
        XCTAssertNil(ohne["bleeding_controlled"])
    }

    func testLagefragenEinmalJeVerfahren() throws {
        let t = Date(timeIntervalSince1970: 1_800_000_000)
        var lage = Sichtungslage(kuerzel: "S1", jetzt: t)
        let v = Vorsichtungsverfahren.alle[1]
        XCTAssertTrue(lage.brauchtLagefragen(v))
        lage.merkeLagefragen(v)
        lage.merkeLagefragen(v)
        XCTAssertFalse(lage.brauchtLagefragen(v))
        XCTAssertTrue(lage.brauchtLagefragen(Vorsichtungsverfahren.alle[0]))
        XCTAssertEqual(lage.lagefragenGezeigt, ["prior-2018"])
        XCTAssertEqual(lage.geaendert, t)
        XCTAssertEqual(try Sichtungslage.dekodiert(lage.kodiert()), lage)
    }
}
