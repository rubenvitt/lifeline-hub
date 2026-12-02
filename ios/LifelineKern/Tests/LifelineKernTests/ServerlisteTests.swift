import Foundation
import XCTest

@testable import LifelineKern

/// Serverliste der iOS-App (Spec `ios-huelle`, „Mehrere Server lassen sich verwalten“).
final class ServerlisteTests: XCTestCase {
    let elw = try! ServerAdresse.parse("https://elw.local:8443")
    let fuekw = try! ServerAdresse.parse("https://fuekw.local")

    func testDerErsteServerWirdAktivUndHeisstWieSeinHost() {
        var liste = Serverliste()
        let eintrag = liste.add(elw)
        XCTAssertEqual(eintrag.name, "elw.local")
        XCTAssertEqual(eintrag.adresse, elw)
        XCTAssertNil(eintrag.zuletztVerbunden)
        XCTAssertNil(eintrag.bestaetigterVertrag)
        XCTAssertEqual(liste.aktiv, eintrag)
        XCTAssertEqual(liste.eintraege, [eintrag])
    }

    func testEinWeitererServerLaesstDenAktivenAktiv() {
        var liste = Serverliste()
        let erster = liste.add(elw)
        let zweiter = liste.add(fuekw, name: "FüKW")
        XCTAssertEqual(zweiter.name, "FüKW")
        XCTAssertEqual(liste.aktiv?.id, erster.id)
        XCTAssertEqual(liste.eintraege.map(\.id), [erster.id, zweiter.id])
    }

    func testDieselbeAdresseZweimalGibtKeinenZweitenEintrag() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        let nochmal = liste.add(try ServerAdresse.parse("https://ELW.local:8443/"))
        XCTAssertEqual(nochmal.id, erster.id)
        XCTAssertEqual(liste.eintraege.count, 1)
        XCTAssertEqual(liste.eintrag(fuer: elw)?.id, erster.id)
        XCTAssertNil(liste.eintrag(fuer: fuekw))
    }

    func testUmbenennenUndLeererNameFaelltAufDenHostZurueck() throws {
        var liste = Serverliste()
        let eintrag = liste.add(elw)
        try liste.rename(eintrag.id, to: "  ELW 1  ")
        XCTAssertEqual(liste.aktiv?.name, "ELW 1")
        try liste.rename(eintrag.id, to: "   ")
        XCTAssertEqual(liste.aktiv?.name, "elw.local")
        XCTAssertThrowsError(try liste.rename(UUID(), to: "x")) {
            XCTAssertEqual($0 as? Serverliste.ListError, .unbekannt)
        }
    }

    func testWechselnMachtDenGewaehltenAktiv() throws {
        var liste = Serverliste()
        liste.add(elw)
        let zweiter = liste.add(fuekw)
        try liste.activate(zweiter.id)
        XCTAssertEqual(liste.aktiv?.id, zweiter.id)
        XCTAssertThrowsError(try liste.activate(UUID()))
    }

    func testDerAktiveServerLaesstSichErstNachEinemWechselEntfernen() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        let zweiter = liste.add(fuekw)
        XCTAssertThrowsError(try liste.remove(erster.id)) {
            XCTAssertEqual($0 as? Serverliste.ListError, .aktivNichtEntfernbar)
        }
        XCTAssertEqual(liste.eintraege.count, 2)
        try liste.activate(zweiter.id)
        try liste.remove(erster.id)
        XCTAssertEqual(liste.eintraege.map(\.id), [zweiter.id])
        XCTAssertThrowsError(try liste.remove(erster.id)) {
            XCTAssertEqual($0 as? Serverliste.ListError, .unbekannt)
        }
    }

    func testVerbundenMerktZeitpunktUndBestaetigtenVertrag() throws {
        var liste = Serverliste()
        let eintrag = liste.add(elw)
        let zeit = Date(timeIntervalSince1970: 1_800_000_000)
        try liste.markVerbunden(eintrag.id, am: zeit, vertrag: 1)
        XCTAssertEqual(liste.aktiv?.zuletztVerbunden, zeit)
        XCTAssertEqual(liste.aktiv?.bestaetigterVertrag, 1)
    }

    func testDieListeLaesstSichSpeichernUndWiederLesen() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        liste.add(fuekw, name: "FüKW")
        try liste.markVerbunden(erster.id, am: Date(timeIntervalSince1970: 1_800_000_000), vertrag: 1)
        let daten = try JSONEncoder().encode(liste)
        XCTAssertEqual(try JSONDecoder().decode(Serverliste.self, from: daten), liste)
    }

    /// Eine von Hand verfälschte Datei mit einem aktiven Server, den es nicht gibt, darf die App
    /// nicht auf einen Geisterserver setzen.
    func testEinAktiverOhneEintragGiltAlsKeiner() throws {
        let json = #"{"eintraege":[],"aktivID":"6F1C2A9E-8D3B-4E7A-9C55-0B1D2E3F4A5B"}"#
        let liste = try JSONDecoder().decode(Serverliste.self, from: Data(json.utf8))
        XCTAssertNil(liste.aktiv)
    }

    // MARK: Freigaben je Server (LLH-2207)

    /// Eine `server.json` von vor den Freigaben hat das Feld nicht: alle Rechte sind offen.
    func testEineAlteDateiOhneFreigabenLiestSichMitLeerenFreigaben() throws {
        let id = "6F1C2A9E-8D3B-4E7A-9C55-0B1D2E3F4A5B"
        let json =
            #"{"eintraege":[{"id":"\#(id)","name":"ELW 1","adresse":"https://elw.local:8443","#
            + #""bestaetigterVertrag":2}],"aktivID":"\#(id)"}"#
        let liste = try JSONDecoder().decode(Serverliste.self, from: Data(json.utf8))
        let eintrag = try XCTUnwrap(liste.aktiv)
        XCTAssertEqual(eintrag.freigaben, [:])
        XCTAssertEqual(eintrag.bestaetigterVertrag, 2)
        XCTAssertEqual(liste.freigabe(.standort, fuer: eintrag.id), .erlaubtFesthalten)
    }

    func testFreigabenLassenSichSetzenUndZuruecksetzen() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        let zweiter = liste.add(fuekw)
        try liste.setFreigabe(zweiter.id, .standort, .abgelehnt)
        try liste.setFreigabe(zweiter.id, .kamera, .erlaubt)
        XCTAssertEqual(liste.eintraege[1].freigaben, [.standort: .abgelehnt, .kamera: .erlaubt])
        XCTAssertEqual(liste.eintraege[0].freigaben, [:])
        try liste.setFreigabe(zweiter.id, .standort, .erlaubt)
        XCTAssertEqual(liste.eintraege[1].freigaben[.standort], .erlaubt)
        try liste.resetFreigaben(zweiter.id)
        XCTAssertEqual(liste.eintraege[1].freigaben, [:])
        XCTAssertEqual(liste.freigabe(.standort, fuer: zweiter.id), .fragen)
        XCTAssertEqual(liste.freigabe(.standort, fuer: erster.id), .fragen)
        XCTAssertThrowsError(try liste.setFreigabe(UUID(), .kamera, .erlaubt)) {
            XCTAssertEqual($0 as? Serverliste.ListError, .unbekannt)
        }
        XCTAssertThrowsError(try liste.resetFreigaben(UUID()))
    }

    /// Review-Fokus 2: der erste Server behält die im Einzelbetrieb festgehaltene Freigabe, der
    /// zweite fragt; ein unbekannter Eintrag bekommt nichts.
    func testDerErsteBehaeltSeineFreigabeWennEinZweiterDazukommt() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        XCTAssertEqual(liste.freigabe(.standort, fuer: erster.id), .erlaubtFesthalten)
        try liste.setFreigabe(erster.id, .standort, .erlaubt)
        let zweiter = liste.add(fuekw)
        XCTAssertEqual(liste.freigabe(.standort, fuer: erster.id), .erlaubt)
        XCTAssertEqual(liste.freigabe(.kamera, fuer: erster.id), .fragen)
        XCTAssertEqual(liste.freigabe(.standort, fuer: zweiter.id), .fragen)
        XCTAssertEqual(liste.freigabe(.standort, fuer: UUID()), .abgelehnt)
    }

    /// Review-Fokus 5: abgelehnt bleibt abgelehnt, auch wenn nur noch ein Server übrig ist, bis
    /// „Freigaben zurücksetzen“.
    func testAbgelehntBleibtAbgelehntBisZumZuruecksetzen() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        let zweiter = liste.add(fuekw)
        try liste.setFreigabe(erster.id, .standort, .abgelehnt)
        try liste.activate(zweiter.id)
        try liste.remove(erster.id)
        try liste.activate(zweiter.id)
        try liste.setFreigabe(zweiter.id, .standort, .abgelehnt)
        XCTAssertEqual(liste.freigabe(.standort, fuer: zweiter.id), .abgelehnt)
        try liste.resetFreigaben(zweiter.id)
        XCTAssertEqual(liste.freigabe(.standort, fuer: zweiter.id), .erlaubtFesthalten)
    }

    /// Die Entscheidung liegt am Eintrag und verschwindet mit ihm: dieselbe Adresse neu
    /// hinzugefügt ist wieder offen.
    func testEntfernenNimmtDieFreigabenMit() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        let zweiter = liste.add(fuekw)
        try liste.setFreigabe(zweiter.id, .kamera, .abgelehnt)
        try liste.remove(zweiter.id)
        let neu = liste.add(fuekw)
        XCTAssertNotEqual(neu.id, zweiter.id)
        XCTAssertEqual(neu.freigaben, [:])
        XCTAssertEqual(liste.freigabe(.kamera, fuer: neu.id), .fragen)
        XCTAssertEqual(liste.aktiv?.id, erster.id)
    }

    /// Gespeichert als Objekt mit den Rohwerten; ein Recht oder Zustand, den diese Version nicht
    /// kennt (aus einer späteren), fällt heraus, statt die Liste unlesbar zu machen.
    func testFreigabenLassenSichSpeichernUndWiederLesen() throws {
        var liste = Serverliste()
        let erster = liste.add(elw)
        try liste.setFreigabe(erster.id, .mitteilungen, .erlaubt)
        try liste.setFreigabe(erster.id, .standort, .abgelehnt)
        let daten = try JSONEncoder().encode(liste)
        XCTAssertEqual(try JSONDecoder().decode(Serverliste.self, from: daten), liste)
        let objekt = try XCTUnwrap(JSONSerialization.jsonObject(with: daten) as? [String: Any])
        let eintrag = try XCTUnwrap((objekt["eintraege"] as? [[String: Any]])?.first)
        XCTAssertEqual(
            eintrag["freigaben"] as? [String: String], ["mitteilungen": "erlaubt", "standort": "abgelehnt"])

        let id = erster.id.uuidString
        let spaeter =
            #"{"eintraege":[{"id":"\#(id)","name":"ELW","adresse":"https://elw.local:8443","#
            + #""freigaben":{"standort":"erlaubt","mikrofon":"erlaubt","kamera":"vielleicht"}}],"#
            + #""aktivID":"\#(id)"}"#
        let gelesen = try JSONDecoder().decode(Serverliste.self, from: Data(spaeter.utf8))
        XCTAssertEqual(gelesen.aktiv?.freigaben, [.standort: .erlaubt])
    }
}
