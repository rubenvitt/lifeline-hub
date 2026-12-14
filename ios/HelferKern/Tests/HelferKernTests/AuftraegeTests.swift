import Foundation
import XCTest

@testable import HelferKern

/// Aufträge über die gemeinsamen Fälle hinaus (ADR-0111, LLH-2154): Wire-Format, mehrere Zeilen,
/// Stand während eines Schritts, Rückfragen, Angaben, Texte.
final class AuftraegeTests: XCTestCase {
    private func auftrag(
        id: Int64 = 1, erteilt: String = "2026-11-25 10:00:00", aufgehoben: String? = nil,
        zeilen: [HelferAuftrag.Empfaenger] = [.init(id: 101, kind: "unit", label: "San-Trupp 2")]
    ) -> HelferAuftrag {
        HelferAuftrag(
            id: id, number: id, text: "Auftrag \(id)", issuedAt: erteilt, cancelledAt: aufgehoben,
            recipients: zeilen)
    }

    func testDieListeKommtAusDerAntwortDesServers() throws {
        let json = #"""
            {"tasks":[{"id":7,"number":3,"text":"Verletzte Person, Zelt 3","location":"Zelt 3",
            "location_lat":50.1,"location_lon":8.6,"priority":"sofort",
            "deadline_at":"2026-11-25 10:30:00","issued_at":"2026-11-25 10:00:00",
            "cancelled_at":null,"recipients":[{"id":101,"kind":"unit","label":"San-Trupp 2",
            "acknowledged_at":null,"acknowledged_by":null}]}]}
            """#
        let liste = try XCTUnwrap(Auftraege.liste(aus: Data(json.utf8)))
        XCTAssertEqual(liste.count, 1)
        let a = liste[0]
        XCTAssertEqual(a.id, 7)
        XCTAssertEqual(a.number, 3)
        XCTAssertEqual(a.locationLat, 50.1)
        XCTAssertEqual(a.prioritaet, .sofort)
        XCTAssertEqual(a.frist, Serverzeit.datum("2026-11-25 10:30:00"))
        XCTAssertEqual(a.recipients.first?.label, "San-Trupp 2")
        XCTAssertTrue(a.isOffen)
        // Ein älterer Server kennt Befehlsschema und Zeilenschritte nicht: leer und `open`.
        XCTAssertEqual(a.execution, "open")
        XCTAssertNil(a.situation)
        XCTAssertNil(a.recipients.first?.acceptedAt)
        XCTAssertEqual(Schrittstand.aus(a), .neu)
        XCTAssertNil(Auftraege.liste(aus: Data("kein json".utf8)))
    }

    func testDieNeuenFelderKommenAusDerAntwortDesServers() throws {
        let json = #"""
            {"id":7,"number":3,"text":"Verletzte Person versorgen","situation":"Person gestürzt",
            "intent":"Erstversorgung","location":"Bereitstellungsraum Nord","location_lat":null,
            "location_lon":null,"route":"Über Tor 2","time":"sofort","means":"Trage",
            "communication":"Kanal 31","safety":"Verkehr beachten","priority":"dringend",
            "deadline_at":null,"issued_at":"2026-11-25 10:00:00","cancelled_at":null,
            "execution":"in_progress","recipients":[{"id":101,"kind":"unit","label":"San-Trupp 2",
            "acknowledged_at":"2026-11-25 10:01:00","acknowledged_by":"Max M.",
            "accepted_at":"2026-11-25 10:01:00","declined_at":null,"decline_reason":null,
            "done_at":null,"report":null}]}
            """#
        let a = try XCTUnwrap(Auftraege.auftrag(aus: Data(json.utf8)))
        XCTAssertEqual(a.situation, "Person gestürzt")
        XCTAssertEqual(a.intent, "Erstversorgung")
        XCTAssertEqual(a.route, "Über Tor 2")
        XCTAssertEqual(a.time, "sofort")
        XCTAssertEqual(a.means, "Trage")
        XCTAssertEqual(a.communication, "Kanal 31")
        XCTAssertEqual(a.safety, "Verkehr beachten")
        XCTAssertEqual(a.execution, "in_progress")
        XCTAssertEqual(a.recipients.first?.acceptedAt, "2026-11-25 10:01:00")
        XCTAssertEqual(Schrittstand.aus(a), .angenommen)
        XCTAssertFalse(a.isOffen)
    }

    /// Einheit und Person derselben Kopplung: offen, solange eine Zeile offen ist.
    func testMitZweiZeilenBleibtDerAuftragOffenBisBeideQuittiertSind() {
        let teils = auftrag(zeilen: [
            .init(id: 1, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00",
                acknowledgedBy: "Max M."),
            .init(id: 2, kind: "person", label: "Max Mustermann"),
        ])
        XCTAssertTrue(teils.isOffen)
        XCTAssertEqual(Auftraege.offene([teils]), 1)
        let beide = auftrag(zeilen: [
            .init(id: 1, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00"),
            .init(id: 2, kind: "person", label: "Max", acknowledgedAt: "2026-11-25 10:02:00"),
        ])
        XCTAssertFalse(beide.isOffen)
        XCTAssertEqual(Auftraege.offene([beide]), 0)
    }

    /// Ein laufender Schritt sperrt die Knöpfe der Zeile, ein gescheiterter zeigt seinen Text;
    /// was der Server kennt, geht vor.
    func testDieLageDerZeileWaehrendEinesSchritts() {
        let laeuft = Zeilenlage(stand: .neu, sendet: .annehmen, fehler: "x")
        XCTAssertEqual(laeuft.knoepfe, [.annehmen, .ablehnen])
        XCTAssertEqual(laeuft.sendet, .annehmen)
        XCTAssertNil(laeuft.fehler, "während des Sendens gilt der alte Fehler nicht")
        XCTAssertFalse(laeuft.kannTippen)
        let gescheitert = Zeilenlage(stand: .angenommen, fehler: "x")
        XCTAssertEqual(gescheitert.fehler, "x")
        XCTAssertTrue(gescheitert.kannTippen)
        let erledigt = Zeilenlage(stand: .erledigt, sendet: .erledigt, fehler: "x")
        XCTAssertNil(erledigt.sendet)
        XCTAssertNil(erledigt.fehler)
        XCTAssertFalse(erledigt.kannTippen)
    }

    /// Erledigt oder abgelehnt an der eigenen Zeile geht vor dem Auftragsstand; ohne Zeile gilt
    /// der Auftrag.
    func testDerSchrittstandOhneUndMitEigenemAbschluss() {
        let zeile = HelferAuftrag.Empfaenger(
            id: 1, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00",
            declinedAt: "2026-11-25 10:02:00")
        let abgenommen = HelferAuftrag(
            id: 1, text: "x", issuedAt: "2026-11-25 10:00:00", execution: "approved",
            recipients: [zeile])
        XCTAssertEqual(Schrittstand.aus(abgenommen), .abgelehnt)
        let ohne = HelferAuftrag(
            id: 1, text: "x", issuedAt: "2026-11-25 10:00:00", execution: "done", recipients: [])
        XCTAssertEqual(Schrittstand.aus(ohne), .auftragErledigt)
        // Angenommen ohne Quittung (der Server setzt sie mit, die App verlässt sich nicht darauf).
        let nurAngenommen = auftrag(zeilen: [
            .init(id: 1, kind: "unit", label: "San-Trupp 2", acceptedAt: "2026-11-25 10:01:00")
        ])
        XCTAssertEqual(Schrittstand.aus(nurAngenommen), .angenommen)
        // Ein unbekannter Auftragsstand gilt nicht als erledigt.
        let unbekannt = HelferAuftrag(
            id: 1, text: "x", issuedAt: "2026-11-25 10:00:00", execution: "neu",
            recipients: [.init(id: 1, kind: "unit", label: "San-Trupp 2")])
        XCTAssertEqual(Schrittstand.aus(unbekannt), .neu)
    }

    /// Einheit erledigt, Person noch neu: der Auftrag ist offen und steht vorn.
    func testMitZweiZeilenZaehltDieVorderste() {
        let teils = auftrag(id: 2, zeilen: [
            .init(id: 1, kind: "unit", label: "San-Trupp 2", acceptedAt: "2026-11-25 10:01:00",
                doneAt: "2026-11-25 10:20:00"),
            .init(id: 2, kind: "person", label: "Max Mustermann"),
        ])
        XCTAssertEqual(Schrittstand.aus(teils), .erledigt, "die eigene Zeile ist die erste")
        XCTAssertEqual(Auftraege.listenstand(teils), .neu)
        XCTAssertEqual(AuftragAnzeige.kurz(teils), "offen")
        let angenommen = auftrag(id: 1, erteilt: "2026-11-25 11:00:00", zeilen: [
            .init(id: 3, kind: "unit", label: "San-Trupp 2", declinedAt: "2026-11-25 11:01:00"),
            .init(id: 4, kind: "person", label: "Max", acceptedAt: "2026-11-25 11:02:00"),
        ])
        XCTAssertEqual(Auftraege.listenstand(angenommen), .angenommen)
        XCTAssertEqual(Auftraege.ordnen([angenommen, teils]).map(\.id), [2, 1])
    }

    func testDieSchritteUndIhreRueckfragen() throws {
        XCTAssertEqual(Zeilenschritt.annehmen.pfad, "accept")
        XCTAssertEqual(Zeilenschritt.ablehnen.pfad, "decline")
        XCTAssertEqual(Zeilenschritt.erledigt.pfad, "complete")
        XCTAssertEqual(Zeilenschritt.allCases.map(\.knopf), ["Annehmen", "Ablehnen", "Erledigt"])
        XCTAssertNil(Zeilenschritt.annehmen.rueckfrage, "Annehmen geht mit einem Tipp")
        XCTAssertNil(Zeilenschritt.annehmen.meldung("egal"))
        let ablehnen = try XCTUnwrap(Zeilenschritt.ablehnen.rueckfrage)
        XCTAssertEqual(ablehnen.titel, "Auftrag ablehnen?")
        XCTAssertEqual(ablehnen.platzhalter, "Grund")
        XCTAssertEqual(ablehnen.bestaetigen, "Ablehnen")
        XCTAssertEqual(ablehnen.hoechstlaenge, 500)
        let erledigt = try XCTUnwrap(Zeilenschritt.erledigt.rueckfrage)
        XCTAssertEqual(erledigt.titel, "Auftrag erledigt?")
        XCTAssertEqual(erledigt.platzhalter, "Rückmeldung")
        XCTAssertEqual(erledigt.bestaetigen, "Erledigt")
        XCTAssertEqual(erledigt.hoechstlaenge, 2000)
        XCTAssertEqual(Rueckfrage.abbrechen, "Abbrechen")
    }

    /// Leer geht als `null`, sonst ohne Rand und höchstens so lang wie erlaubt.
    func testDerBodyDerSchritte() throws {
        func json(_ m: Schrittmeldung?) throws -> String {
            let encoder = JSONEncoder()
            encoder.keyEncodingStrategy = .convertToSnakeCase
            encoder.outputFormatting = .sortedKeys
            return String(decoding: try encoder.encode(XCTUnwrap(m)), as: UTF8.self)
        }
        XCTAssertEqual(try json(Zeilenschritt.ablehnen.meldung("  ")), #"{"reason":null}"#)
        XCTAssertEqual(try json(Zeilenschritt.ablehnen.meldung(nil)), #"{"reason":null}"#)
        XCTAssertEqual(
            try json(Zeilenschritt.ablehnen.meldung(" Kein Material\n")), #"{"reason":"Kein Material"}"#)
        XCTAssertEqual(
            try json(Zeilenschritt.erledigt.meldung("Person an UHS übergeben")),
            #"{"report":"Person an UHS übergeben"}"#)
        let lang = String(repeating: "ä", count: 600)
        let gekuerzt = try XCTUnwrap(Zeilenschritt.ablehnen.meldung(lang)?.text)
        XCTAssertEqual(gekuerzt.unicodeScalars.count, 500)
        let rueckfrage = try XCTUnwrap(Zeilenschritt.erledigt.rueckfrage)
        XCTAssertEqual(rueckfrage.begrenzt(String(repeating: "x", count: 2001)).count, 2000)
        XCTAssertEqual(rueckfrage.begrenzt("kurz "), "kurz ", "beim Tippen bleibt der Rand")
    }

    func testDieStandtexte() throws {
        let utc = try XCTUnwrap(TimeZone(identifier: "UTC"))
        let zeile = HelferAuftrag.Empfaenger(
            id: 1, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00",
            acceptedAt: "2026-11-25 10:01:00", declinedAt: "2026-11-25 10:02:00",
            declineReason: "  Kein Material ", doneAt: "2026-11-25 10:30:00")
        XCTAssertNil(AuftragAnzeige.standtext(.neu, empfaenger: zeile, zeitzone: utc))
        XCTAssertNil(AuftragAnzeige.standtext(.quittiert, empfaenger: zeile, zeitzone: utc))
        XCTAssertEqual(
            AuftragAnzeige.standtext(.angenommen, empfaenger: zeile, zeitzone: utc),
            "Angenommen · 10:01")
        XCTAssertEqual(
            AuftragAnzeige.standtext(.abgelehnt, empfaenger: zeile, zeitzone: utc),
            "Abgelehnt · 10:02")
        XCTAssertEqual(
            AuftragAnzeige.standtext(.erledigt, empfaenger: zeile, zeitzone: utc),
            "Erledigt · 10:30")
        XCTAssertEqual(
            AuftragAnzeige.standtext(.aufgehoben, empfaenger: zeile, zeitzone: utc), "Aufgehoben")
        XCTAssertEqual(
            AuftragAnzeige.standtext(.auftragErledigt, empfaenger: zeile, zeitzone: utc),
            "Auftrag erledigt")
        let berlin = try XCTUnwrap(TimeZone(identifier: "Europe/Berlin"))
        XCTAssertEqual(
            AuftragAnzeige.standtext(.erledigt, empfaenger: zeile, zeitzone: berlin),
            "Erledigt · 11:30")
        let ohneZeit = HelferAuftrag.Empfaenger(
            id: 1, kind: "unit", label: "x", acceptedAt: "kaputt")
        XCTAssertEqual(
            AuftragAnzeige.standtext(.angenommen, empfaenger: ohneZeit, zeitzone: utc), "Angenommen")
        XCTAssertEqual(AuftragAnzeige.grund(.abgelehnt, empfaenger: zeile), "Kein Material")
        XCTAssertNil(AuftragAnzeige.grund(.erledigt, empfaenger: zeile))
        let ohneGrund = HelferAuftrag.Empfaenger(
            id: 1, kind: "unit", label: "x", declinedAt: "2026-11-25 10:02:00", declineReason: " ")
        XCTAssertNil(AuftragAnzeige.grund(.abgelehnt, empfaenger: ohneGrund))
    }

    func testDieAngabenInFesterReihenfolgeOhneLeere() throws {
        let utc = try XCTUnwrap(TimeZone(identifier: "UTC"))
        let voll = HelferAuftrag(
            id: 1, number: 3, text: "Verletzte Person versorgen", situation: "Person gestürzt",
            intent: "Erstversorgung", location: "Bereitstellungsraum Nord", route: "Über Tor 2",
            time: "sofort", means: "Trage", communication: "Kanal 31", safety: "Verkehr beachten",
            priority: "sofort", deadlineAt: "2026-11-25 10:30:00", issuedAt: "2026-11-25 10:00:00",
            recipients: [])
        XCTAssertEqual(
            AuftragAnzeige.angaben(voll, zeitzone: utc).map(\.bezeichnung),
            [
                "Lage", "Absicht", "Ort", "Weg", "Zeit", "Mittel", "Verbindung", "Sicherheit",
                "Frist", "Erteilt", "Priorität",
            ])
        XCTAssertEqual(
            AuftragAnzeige.angaben(voll, zeitzone: utc).map(\.wert),
            [
                "Person gestürzt", "Erstversorgung", "Bereitstellungsraum Nord", "Über Tor 2",
                "sofort", "Trage", "Kanal 31", "Verkehr beachten", "10:30", "10:00", "Sofort",
            ])
        let knapp = HelferAuftrag(
            id: 2, text: "x", situation: "  ", location: "Zelt 3", issuedAt: "2026-11-25 10:00:00",
            recipients: [])
        XCTAssertEqual(
            AuftragAnzeige.angaben(knapp, zeitzone: utc).map(\.art), [.ort, .erteilt, .prioritaet])
        XCTAssertEqual(AuftragAnzeige.ortUndFrist(voll, zeitzone: utc), "Bereitstellungsraum Nord · bis 10:30")
        XCTAssertEqual(AuftragAnzeige.ortUndFrist(knapp, zeitzone: utc), "Zelt 3")
        XCTAssertNil(AuftragAnzeige.ortUndFrist(auftrag(), zeitzone: utc))
    }

    func testOhneZeileGiltDerAuftragSelbst() {
        XCTAssertEqual(Quittungsstand.aus(auftrag(zeilen: [])), .offen)
        XCTAssertEqual(
            Quittungsstand.aus(auftrag(aufgehoben: "2026-11-25 10:05:00", zeilen: [])), .aufgehoben)
        XCTAssertEqual(Schrittstand.aus(auftrag(zeilen: [])), .neu)
        XCTAssertEqual(
            Schrittstand.aus(auftrag(aufgehoben: "2026-11-25 10:05:00", zeilen: [])), .aufgehoben)
    }

    func testDieTexteDerQuittung() throws {
        let utc = try XCTUnwrap(TimeZone(identifier: "UTC"))
        let um = try XCTUnwrap(Serverzeit.datum("2026-11-25 14:32:00"))
        XCTAssertEqual(
            AuftragAnzeige.quittiert(um: um, von: "Max M.", eigenerName: "Max M.", zeitzone: utc),
            "Übernommen um 14:32")
        XCTAssertEqual(
            AuftragAnzeige.quittiert(um: um, von: "Lisa K.", eigenerName: "Max M.", zeitzone: utc),
            "Übernommen von Lisa K. um 14:32")
        XCTAssertEqual(
            AuftragAnzeige.quittiert(um: nil, von: nil, eigenerName: nil, zeitzone: utc),
            "Übernommen")
        let offen = HelferAuftrag.Empfaenger(id: 1, kind: "unit", label: "San-Trupp 2")
        XCTAssertNil(AuftragAnzeige.quittungstext(offen, eigenerName: "Max M.", zeitzone: utc))
        let berlin = try XCTUnwrap(TimeZone(identifier: "Europe/Berlin"))
        XCTAssertEqual(AuftragAnzeige.uhrzeit(um, zeitzone: berlin), "15:32")
    }

    func testFesteTexte() {
        XCTAssertEqual(AuftragAnzeige.leer, "Keine Aufträge. Neue Aufträge kommen als Mitteilung.")
        XCTAssertEqual(
            AuftragAnzeige.mitteilungenAus,
            "Mitteilungen aus — du bekommst Aufträge nur bei offener App")
        XCTAssertEqual(AuftragAnzeige.schrittFehlgeschlagen, "Bitte über Funk bestätigen")
        XCTAssertEqual(AuftragAnzeige.knopf, "Übernommen")
        XCTAssertEqual(
            AuftragAnzeige.empfaenger(.init(id: 1, kind: "person", label: "Max")), "an dich")
        XCTAssertEqual(
            AuftragAnzeige.empfaenger(.init(id: 1, kind: "vehicle", label: "RTW 1")), "RTW 1")
        XCTAssertEqual(AuftragAnzeige.kurz(auftrag(aufgehoben: "2026-11-25 10:05:00")), "aufgehoben")
        XCTAssertEqual(AuftragAnzeige.kurz(auftrag()), "offen")
    }

    func testAuftraegeGibtEsNurBestaetigt() {
        XCTAssertTrue(Phase.aktiv.zeigtAuftraege)
        XCTAssertTrue(Phase.pausiert.zeigtAuftraege)
        XCTAssertTrue(Phase.ruht(.keineRolle).zeigtAuftraege)
        XCTAssertFalse(Phase.unbestaetigt.zeigtAuftraege)
        XCTAssertFalse(Phase.einrichten.zeigtAuftraege)
        XCTAssertFalse(Phase.zuhause.zeigtAuftraege)
        XCTAssertFalse(Phase.dabei(einsatzId: 1).zeigtAuftraege)
        XCTAssertFalse(Phase.beendet(.abgemeldet).zeigtAuftraege)
    }

    /// Kaltstart: das Tippen kommt vor dem Zustand vom Server und wartet, bis die Phase steht.
    func testEinTippenWartetBisDiePhaseBekanntIst() {
        XCTAssertEqual(
            startphase(eingerichtet: true, gekoppelt: true).meldungstipp, .warten,
            "mit gespeicherter Kopplung beginnt die App in .unbestaetigt")
        XCTAssertEqual(Phase.unbestaetigt.meldungstipp, .warten)
        XCTAssertEqual(Phase.aktiv.meldungstipp, .oeffnen)
        XCTAssertEqual(Phase.pausiert.meldungstipp, .oeffnen)
        XCTAssertEqual(Phase.ruht(.keineRolle).meldungstipp, .oeffnen)
        XCTAssertEqual(Phase.einrichten.meldungstipp, .verwerfen)
        XCTAssertEqual(Phase.zuhause.meldungstipp, .verwerfen)
        let ziel = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")
        XCTAssertEqual(Phase.anmelden(ziel).meldungstipp, .verwerfen)
        XCTAssertEqual(Phase.beendet(.abgemeldet).meldungstipp, .verwerfen)
    }

    /// Nur eine quittierte Zeile mit dem eigenen Namen (oder ohne Namen) ist eine eigene.
    func testEineFremdeQuittungIstNichtDieEigene() {
        let lisa = HelferAuftrag.Empfaenger(
            id: 1, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00",
            acknowledgedBy: "Lisa K.")
        XCTAssertFalse(Auftraege.istEigeneQuittung(lisa, eigenerName: "Max M."))
        XCTAssertTrue(Auftraege.istEigeneQuittung(lisa, eigenerName: " Lisa K. "))
        let offen = HelferAuftrag.Empfaenger(id: 2, kind: "person", label: "Max")
        XCTAssertFalse(Auftraege.istEigeneQuittung(offen, eigenerName: "Max M."))
    }

    func testEinUnbekannterKlartextIstKeinAuftrag() {
        let falsch = [
            #"{"v":2,"art":"auftrag","e":1,"t":1,"titel":"x"}"#,
            #"{"v":1,"art":"alarm","e":1,"t":1,"titel":"x"}"#,
            #"{"v":1,"art":"auftrag","e":1,"titel":"x"}"#,
            #"{"v":1,"art":"auftrag","e":1,"t":1,"titel":"  "}"#,
            #"{"v":1,"art":"auftrag","e":"1","t":1,"titel":"x"}"#,
            "kein json",
        ]
        for text in falsch {
            XCTAssertNil(PagerNutzlast.klartext(Data(text.utf8)), text)
        }
        // Einsatz 1 und Auftrag 0 bleiben Zahlen (kein Brücken zu Bool).
        let k = PagerNutzlast.klartext(
            Data(#"{"v":1,"art":"auftrag","e":1,"t":0,"titel":"x"}"#.utf8))
        XCTAssertEqual(k?.einsatzId, 1)
        XCTAssertEqual(k?.auftragId, 0)
        XCTAssertNil(k?.text)
    }

    /// „Frei“ ohne Auftrag (LLH-2156): sichtbar, solange kein eigener Auftrag angenommen ist.
    func testFreiIstSichtbarSolangeKeinAuftragAngenommenIst() {
        let angenommen = HelferAuftrag.Empfaenger(
            id: 101, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00",
            acknowledgedBy: nil, acceptedAt: "2026-11-25 10:01:00", declinedAt: nil,
            declineReason: nil, doneAt: nil, report: nil)
        let erledigt = HelferAuftrag.Empfaenger(
            id: 101, kind: "unit", label: "San-Trupp 2", acknowledgedAt: "2026-11-25 10:01:00",
            acknowledgedBy: nil, acceptedAt: "2026-11-25 10:01:00", declinedAt: nil,
            declineReason: nil, doneAt: "2026-11-25 10:09:00", report: nil)
        XCTAssertTrue(Auftraege.freiSichtbar([]))
        XCTAssertTrue(Auftraege.freiSichtbar([auftrag()]))
        XCTAssertFalse(Auftraege.freiSichtbar([auftrag(), auftrag(id: 2, zeilen: [angenommen])]))
        XCTAssertTrue(
            Auftraege.freiSichtbar([
                auftrag(id: 2, aufgehoben: "2026-11-25 10:05:00", zeilen: [angenommen])
            ]))
        XCTAssertTrue(Auftraege.freiSichtbar([auftrag(id: 2, zeilen: [erledigt])]))
        let abgenommen = HelferAuftrag(
            id: 3, number: 3, text: "Auftrag 3", issuedAt: "2026-11-25 10:00:00", cancelledAt: nil,
            execution: Vollzug.abgenommen.rawValue, recipients: [angenommen])
        XCTAssertTrue(Auftraege.freiSichtbar([abgenommen]))
    }

    func testFreiStandNenntDieUhrzeit() throws {
        let berlin = try XCTUnwrap(TimeZone(identifier: "Europe/Berlin"))
        let um = Date(timeIntervalSince1970: 1_797_258_720)  // 2026-12-14 14:32 UTC
        XCTAssertEqual(AuftragAnzeige.freiStand(um: um, zeitzone: berlin), "Frei gemeldet · 15:32")
        XCTAssertEqual(AuftragAnzeige.frei, "Frei")
        XCTAssertEqual(AuftragAnzeige.freiFehlgeschlagen, "Bitte über Funk melden")
    }
}
