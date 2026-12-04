import Foundation
import XCTest

@testable import HelferKern

/// Einrichten, Heimat, Profil und Zuhause (Spec Helfer-App eigenes Handy, „Die Helfer-App“); die
/// gemeinsamen Fälle stehen in `helfer-einrichtung.json`, hier die Angaben an den Phasen und die
/// Punkte 1 und 2 des Review-Fokus im Plan. Gegenstück `EinrichtungTest.kt` in
/// `android/helferkern`.
final class EinrichtungTests: XCTestCase {
    let einsatzQr = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")
    let tracker = Rolle(isTracker: true, personId: nil)

    func testDieStartphaseFolgtHeimatUndKopplung() {
        XCTAssertEqual(startphase(eingerichtet: false, gekoppelt: false), .einrichten)
        XCTAssertEqual(startphase(eingerichtet: true, gekoppelt: false), .zuhause)
        XCTAssertEqual(startphase(eingerichtet: true, gekoppelt: true), .unbestaetigt)
        XCTAssertEqual(startphase(eingerichtet: false, gekoppelt: true), .unbestaetigt)
        XCTAssertEqual(
            startphase(eingerichtet: true, gekoppelt: false, antragOffen: true),
            .profilBearbeiten(ersteinrichtung: true), "der Org-QR wartet auf das Profil")
        XCTAssertEqual(startphase(eingerichtet: true, gekoppelt: true, antragOffen: true), .unbestaetigt)
    }

    /// Review-Fokus 1: nach dem Update steht noch keine Heimat, aber eine Kopplung läuft.
    func testEinUpdateMitLaufenderKopplungOhneHeimatBleibtInDerAnmeldungDieEinrichtungKommtErstNachDemEnde() {
        var a = Anmeldung.start(eingerichtet: false, gekoppelt: true)
        XCTAssertTrue(a.phase.gekoppelt, "nicht „Willkommen“")
        XCTAssertFalse(a.eingerichtet)
        a.verarbeite(.zustand("unbestaetigt", grund: nil, rolle: tracker))
        XCTAssertEqual(a.phase, .unbestaetigt, "„Wartet“")
        a.verarbeite(.zustand("aktiv", grund: nil, rolle: tracker))
        XCTAssertEqual(a.phase, .aktiv, "„Angemeldet“")
        a.verarbeite(.weiter)
        XCTAssertEqual(a.phase, .aktiv, "Weiter gilt nur nach dem Ende")
        a.verarbeite(.abgemeldet)
        XCTAssertEqual(a.phase, .beendet(.abgemeldet))
        a.verarbeite(.weiter)
        XCTAssertEqual(a.phase, .einrichten, "erst jetzt kommt die Einrichtung")
    }

    func testMitHeimatFuehrtDasEndeEinerWiederhergestelltenKopplungNachZuhause() {
        var a = Anmeldung.start(eingerichtet: true, gekoppelt: true)
        a.verarbeite(.zustand("beendet", grund: "lead_changed", rolle: tracker))
        XCTAssertEqual(a.phase, .beendet(.entfernt), "unbekannter Grund: entfernt")
        a.verarbeite(.weiter)
        XCTAssertEqual(a.phase, .zuhause)
    }

    /// Review-Fokus 2: 401 an `/api/helper-devices/…` ist keine Antwort an die Kopplung.
    func test401AnEinerRouteMitGeraeteschluesselEntziehtNurDieFreischaltungDieKopplungLaeuftWeiter() {
        var a = Anmeldung.start(eingerichtet: true, gekoppelt: true)
        a.verarbeite(.zustand("aktiv", grund: nil, rolle: tracker))
        let antwort = entscheideHeimat(status: 401)
        XCTAssertEqual(antwort, .entzogen)
        XCTAssertEqual(Freischaltung.freigeschaltet.nachAntwort(antwort), .entzogen)
        XCTAssertEqual(a.phase, .aktiv)
        XCTAssertTrue(a.ortet)
        XCTAssertEqual(entscheide(status: 401), .stoppen, "nur 401 an der Kopplung beendet sie")
    }

    func testNurEntzogenAendertDieFreischaltung() {
        for antwort in HeimatAntwort.allCases where antwort != .entzogen {
            for stand in Freischaltung.allCases {
                XCTAssertEqual(stand.nachAntwort(antwort), stand, "\(stand) \(antwort)")
            }
        }
        for stand in Freischaltung.allCases {
            XCTAssertEqual(stand.nachAntwort(.entzogen), .entzogen)
        }
    }

    func testFreischaltungUndNutzungAusIhrenWerten() {
        XCTAssertEqual(Freischaltung(wire: "pending"), .beantragt)
        XCTAssertEqual(Freischaltung(wire: "approved"), .freigeschaltet)
        XCTAssertEqual(Freischaltung(wire: "blocked"), .entzogen)
        XCTAssertNil(Freischaltung(wire: "keine"))
        XCTAssertNil(Freischaltung(wire: nil))
        XCTAssertEqual(
            Freischaltung.allCases.map(\.rawValue), ["keine", "beantragt", "freigeschaltet", "entzogen"])
        XCTAssertEqual(Nutzung(rawValue: "eigen"), .eigen)
        XCTAssertEqual(Nutzung(rawValue: "geteilt"), .geteilt)
        XCTAssertNil(Nutzung(rawValue: "EIGEN"))
        XCTAssertEqual(Nutzung.allCases.map(\.rawValue), ["eigen", "geteilt"])
    }

    func testOrgQrUndEinsatzQrSchliessenSichAus() {
        XCTAssertEqual(HelferLink.orgPfad, "/helfer-org")
        XCTAssertNil(deuteHelferLink("https://hub.example/helfer-org#K7RM4QX2"))
        XCTAssertNil(deuteOrgLink("https://hub.example/helfer#K7RM4QX2"))
        let einladung = deuteOrgLink("https://hub.example/helfer-org#k7rm4qx2")
        XCTAssertEqual(einladung?.server.absoluteString, "https://hub.example/")
        XCTAssertEqual(einladung?.code, "K7RM4QX2")
    }

    func testDiePhasenDerEinrichtungTragenIhreAngaben() {
        var a = Anmeldung()
        XCTAssertEqual(a.phase, .einrichten)
        XCTAssertFalse(a.eingerichtet)
        a.verarbeite(.eingerichtet(.eigen))
        XCTAssertEqual(a.phase, .heimatWaehlen(ersteinrichtung: true))
        XCTAssertFalse(a.eingerichtet, "erst die Heimat richtet ein")
        a.verarbeite(.heimatGesetzt(profilNoetig: true))
        XCTAssertEqual(a.phase, .profilBearbeiten(ersteinrichtung: true))
        XCTAssertTrue(a.eingerichtet)
        a.verarbeite(.profilGespeichert)
        XCTAssertEqual(a.phase, .zuhause)
        a.verarbeite(.profilOeffnen)
        XCTAssertEqual(a.phase, .profilBearbeiten(ersteinrichtung: false))
        a.verarbeite(.zurueck)
        a.verarbeite(.heimatAendern)
        XCTAssertEqual(a.phase, .heimatWaehlen(ersteinrichtung: false))
        a.verarbeite(.zurueck)
        a.verarbeite(.dabeiGewaehlt(einsatzId: 7))
        XCTAssertEqual(a.phase, .dabei(einsatzId: 7))
        XCTAssertFalse(a.phase.gekoppelt)
        XCTAssertFalse(a.phase.ortet)
    }

    func testDerEinsatzQrVorDemEinrichtenFuehrtZumAnmeldenUndRichtetNichtEin() {
        var a = Anmeldung()
        a.verarbeite(.gescannt(einsatzQr))
        XCTAssertEqual(a.phase, .anmelden(einsatzQr))
        XCTAssertFalse(a.eingerichtet)
        a.verarbeite(.abgemeldet)
        XCTAssertEqual(a.phase, .einrichten)
    }

    func testDerEinsatzQrBeiDerErsteinrichtungRichtetNichtEin() {
        var a = Anmeldung()
        a.verarbeite(.eingerichtet(.geteilt))
        a.verarbeite(.gescannt(einsatzQr))
        XCTAssertEqual(a.phase, .anmelden(einsatzQr))
        XCTAssertFalse(a.eingerichtet)
    }

    func testIchBinDabeiOhneOrtungswunschWartetOrtetAberNicht() {
        var a = Anmeldung(phase: .zuhause)
        a.verarbeite(.dabeiGewaehlt(einsatzId: 3))
        a.verarbeite(.eingeloest(ortung: false))
        XCTAssertEqual(a.phase, .unbestaetigt)
        XCTAssertFalse(a.ortungGewuenscht)
        XCTAssertFalse(a.ortet)
        XCTAssertTrue(a.phase.gekoppelt)
    }

    func testOhneHeimatFuehrenBeendetUndAbmeldenZumEinrichten() {
        var a = Anmeldung(phase: .anmelden(einsatzQr), eingerichtet: false)
        a.verarbeite(.abgemeldet)
        XCTAssertEqual(a.phase, .einrichten)
        var b = Anmeldung(phase: .anmelden(einsatzQr), eingerichtet: true)
        b.verarbeite(.abgemeldet)
        XCTAssertEqual(b.phase, .zuhause)
    }

    func testZurueckAusDemPflichtprofilFuehrtZurHeimat() {
        var a = Anmeldung(phase: .profilBearbeiten(ersteinrichtung: true))
        a.verarbeite(.zurueck)
        XCTAssertEqual(a.phase, .heimatWaehlen(ersteinrichtung: true))
        var b = Anmeldung.start(eingerichtet: true, gekoppelt: false, antragOffen: true)
        XCTAssertEqual(b.phase, .profilBearbeiten(ersteinrichtung: true))
        b.verarbeite(.profilGespeichert)
        XCTAssertEqual(b.phase, .zuhause)
    }

    func testDieAntwortenDerHeimatNachDemPlan() {
        XCTAssertEqual(entscheideHeimat(status: 302), .meldung, "eine Weiterleitung ist hier eine Meldung")
        XCTAssertEqual(entscheide(status: 302), .wiederholen)
        XCTAssertEqual(entscheideHeimat(status: 409), .meldung)
        XCTAssertEqual(
            HeimatAntwort.allCases.map(\.rawValue),
            ["weiter", "entzogen", "nur_vor_ort", "geschlossen", "voll", "wiederholen", "meldung"])
    }
}
