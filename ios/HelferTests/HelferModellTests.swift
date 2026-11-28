import HelferKern
import XCTest

@testable import LifelineHelfer

/// Modell der Helfer-App ohne Systemdienste (`Umgebung.test`): welche Phase gilt, entscheidet der
/// Kern; das Modell reicht Scan und Eingabe richtig durch.
@MainActor
final class HelferModellTests: XCTestCase {
    let einladung = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")

    func testEinScanFuehrtZurPhaseAnmelden() {
        let modell = HelferModell(umgebung: .test)
        XCTAssertEqual(modell.phase, .start)
        XCTAssertTrue(modell.gescannt("https://elw.local:8443/helfer#ab12cd34"))
        XCTAssertEqual(modell.phase, .anmelden(einladung))
        XCTAssertEqual(modell.einladung, einladung)
        XCTAssertNil(modell.meldung)
    }

    func testEinFremderQRCodeBleibtAufDemStartMitMeldung() {
        let modell = HelferModell(umgebung: .test)
        XCTAssertFalse(modell.gescannt("https://elw.local:8443/koppeln#AB12CD34"))
        XCTAssertEqual(modell.phase, .start)
        XCTAssertNotNil(modell.meldung)
    }

    func testCodeEingebenOhneSchemaGiltAlsHttps() {
        let modell = HelferModell(umgebung: .test)
        XCTAssertTrue(modell.eingegeben(server: "elw.local:8443/", code: " ab12cd34 "))
        XCTAssertEqual(modell.phase, .anmelden(einladung))
    }

    func testEinDeeplinkFuehrtZurPhaseAnmelden() {
        let modell = HelferModell(umgebung: .test)
        modell.oeffne(URL(string: "lifeline-helfer://anmelden?server=https://elw.local:8443#AB12CD34")!)
        XCTAssertEqual(modell.phase, .anmelden(einladung))
    }

    func testEinNeuerScanWaehrendDerAnmeldungFragtErst() {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "angemeldet"])
        XCTAssertEqual(modell.phase, .aktiv)
        XCTAssertTrue(modell.gescannt("https://anderer.example.org/helfer#ZZ99"))
        XCTAssertEqual(modell.phase, .aktiv, "die alte Anmeldung bleibt, bis die Kraft zustimmt")
        XCTAssertEqual(modell.ausstehenderScan?.code, "ZZ99")
    }

    func testJederTestzustandZeigtSeinePhase() {
        let erwartet: [Testzustand: Phase] = [
            .start: .start,
            .anmelden: .anmelden(Beispiel.einladung),
            .wartet: .unbestaetigt,
            .angemeldet: .aktiv,
            .pausiert: .pausiert,
            .ruht: .ruht(.keineRolle),
            .beendet: .beendet(.einsatzBeendet),
            .auftraege: .aktiv,
            .mitteilungenAus: .aktiv,
            .auftragOffen: .aktiv,
            .auftragAngenommen: .aktiv,
            .auftragAblehnen: .aktiv,
            .auftragErledigen: .aktiv,
            .auftragAbgelehnt: .aktiv,
            .auftragErledigt: .aktiv,
            .auftragAufgehoben: .aktiv,
            .schrittFehler: .aktiv,
        ]
        for zustand in Testzustand.allCases {
            let modell = HelferModell.start(argumente: ["-HelferTestzustand", zustand.rawValue])
            XCTAssertEqual(modell.phase, erwartet[zustand], zustand.rawValue)
        }
    }

    /// Aufträge (ADR-0111, LLH-2154): Ordnung aus dem Kern, Detail aus dem Testzustand,
    /// „Annehmen“ mit einem Tipp ohne Netz im Testzustand, danach „Erledigt“ über die Rückfrage.
    func testAnnehmenGehtSofortUndErledigtFragtNach() async throws {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "auftrag-offen"])
        XCTAssertEqual(modell.auftraege.map(\.id), [7, 8, 6, 4, 5])
        XCTAssertEqual(modell.geoeffneterAuftrag, Beispiel.offenerAuftrag)
        let auftrag = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        let zeile = try XCTUnwrap(auftrag.recipients.first)
        XCTAssertEqual(modell.lage(auftrag, empfaenger: zeile).knoepfe, [.annehmen, .ablehnen])
        await modell.tippe(.annehmen, auftrag: auftrag, empfaenger: zeile)
        XCTAssertNil(modell.rueckfrage, "Annehmen fragt nicht nach")
        let angenommen = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        XCTAssertEqual(Schrittstand.aus(angenommen), .angenommen)
        XCTAssertEqual(angenommen.execution, "in_progress")
        XCTAssertEqual(modell.schrittErfolge[zeile.id], 1, "Haptik an der Zeile")
        XCTAssertEqual(Auftraege.offene(modell.auftraege), 0)

        // Die Zeile aus dem neuen Stand: der Stand liest die Schritte aus der Zeile selbst.
        await modell.tippe(.erledigt, auftrag: angenommen, empfaenger: angenommen.recipients[0])
        let ziel = try XCTUnwrap(modell.rueckfrage)
        XCTAssertEqual(ziel.schritt, .erledigt)
        XCTAssertEqual(
            Schrittstand.aus(try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))), .angenommen,
            "vor dem Bestätigen geht nichts raus")
        modell.rueckfrageText = " Person an RTW übergeben "
        await modell.bestaetige(ziel, text: modell.rueckfrageText)
        XCTAssertNil(modell.rueckfrage)
        let erledigt = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        XCTAssertEqual(Schrittstand.aus(erledigt), .erledigt)
        XCTAssertEqual(erledigt.recipients.first?.report, "Person an RTW übergeben")
        XCTAssertTrue(modell.lage(erledigt, empfaenger: erledigt.recipients[0]).knoepfe.isEmpty)
        XCTAssertEqual(modell.auftraege.map(\.id), [8, 7, 6, 4, 5], "erledigte hinter angenommenen")
    }

    func testAbbrechenInDerRueckfrageSendetNichts() async throws {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "auftrag-ablehnen"])
        let ziel = try XCTUnwrap(modell.rueckfrage)
        XCTAssertEqual(ziel.schritt, .ablehnen)
        XCTAssertEqual(ziel.auftragId, Beispiel.offenerAuftrag)
        modell.rueckfrageText = "Kein Material"
        modell.brichRueckfrageAb()
        XCTAssertNil(modell.rueckfrage)
        XCTAssertEqual(modell.rueckfrageText, "")
        let auftrag = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        XCTAssertEqual(Schrittstand.aus(auftrag), .neu)
        // Bestätigt: abgelehnt mit Grund, keine Knöpfe mehr.
        await modell.tippe(.ablehnen, auftrag: auftrag, empfaenger: auftrag.recipients[0])
        await modell.bestaetige(try XCTUnwrap(modell.rueckfrage), text: "Kein Material")
        let abgelehnt = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        XCTAssertEqual(Schrittstand.aus(abgelehnt), .abgelehnt)
        XCTAssertEqual(abgelehnt.recipients.first?.declineReason, "Kein Material")
    }

    func testJederStandDerBeispieleKommtVor() throws {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "auftraege"])
        let staende = modell.auftraege.map { Schrittstand.aus($0) }
        XCTAssertEqual(staende, [.neu, .angenommen, .erledigt, .abgelehnt, .aufgehoben])
        let offen = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        XCTAssertEqual(
            AuftragAnzeige.angaben(offen).map(\.art), Angabe.Art.allCases,
            "der neue Auftrag zeigt jede Angabe")
        XCTAssertTrue(
            HelferModell.start(argumente: ["-HelferTestzustand", "auftrag-erledigen"]).rueckfrage?
                .schritt == .erledigt)
    }

    /// Ein Schritt an einer Zeile ohne diesen Knopf (aufgehoben) bewirkt nichts.
    func testAufgehobenNimmtKeinenSchrittAn() async throws {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "auftrag-aufgehoben"])
        let weg = try XCTUnwrap(modell.auftrag(Beispiel.aufgehobenerAuftrag))
        let zeile = weg.recipients[0]
        XCTAssertEqual(modell.lage(weg, empfaenger: zeile).stand, .aufgehoben)
        await modell.tippe(.annehmen, auftrag: weg, empfaenger: zeile)
        XCTAssertNil(modell.schrittErfolge[zeile.id])
        XCTAssertEqual(modell.auftrag(Beispiel.aufgehobenerAuftrag), weg)
    }

    func testEinGescheiterterSchrittBittetUmFunk() throws {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "schritt-fehler"])
        let auftrag = try XCTUnwrap(modell.auftrag(Beispiel.offenerAuftrag))
        let lage = modell.lage(auftrag, empfaenger: auftrag.recipients[0])
        XCTAssertEqual(lage.fehler, AuftragAnzeige.schrittFehlgeschlagen)
        XCTAssertTrue(lage.kannTippen, "ein neuer Versuch geht")
        XCTAssertTrue(HelferModell.start(argumente: ["-HelferTestzustand", "mitteilungen-aus"]).mitteilungenAus)
    }

    func testAbgewieseneAnfragenNutzenDieTexteDesKerns() {
        let rueckmeldung = Rueckmeldung(status: 403, daten: Data(#"{"reason":"no_role"}"#.utf8))
        XCTAssertEqual(HelferModell.text(fuer: rueckmeldung), Anzeige.meldung(status: 403, grund: "no_role"))
        XCTAssertEqual(rueckmeldung.antwort, .ruhen, "der Grund aus dem Body geht in die Entscheidung")
        XCTAssertEqual(Rueckmeldung(status: 403, daten: Data()).antwort, .stoppen)
        XCTAssertEqual(Rueckmeldung(status: 302, daten: Data()).antwort, .wiederholen)
    }

    func testDerAblaufRechnetMitDerUhrDesServers() throws {
        let zustand = Beispiel.zustand(state: "aktiv")
        let ablauf = try XCTUnwrap(zustand.ablauf)
        // Beispiel: Ablauf 8 h nach der Serverzeit.
        XCTAssertEqual(ablauf.timeIntervalSinceNow, 8 * 3600, accuracy: 5)
    }
}
