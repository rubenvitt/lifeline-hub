import XCTest

@testable import HelferKern

/// Feste Texte für abgewiesene Anfragen; gleich wie `AnzeigeTest.kt` in `android/helferkern`.
final class AnzeigeTests: XCTestCase {
    func testAbgewieseneAnfragenBekommenEinenSatz() {
        XCTAssertEqual(
            Anzeige.meldung(status: 0),
            "Der Server ist nicht erreichbar. Prüfe die Verbindung und versuche es erneut.")
        XCTAssertEqual(
            Anzeige.meldung(status: 401),
            "Der Code ist ungültig oder abgelaufen. Bitte den Code prüfen oder neu scannen.")
        XCTAssertEqual(
            Anzeige.meldung(status: 403, grund: "tracking_off"),
            "Die Ortung ist für diese Organisation ausgeschaltet.")
        XCTAssertEqual(
            Anzeige.meldung(status: 403), "Das ist mit dieser Anmeldung nicht erlaubt.",
            "ein 403 ohne Grund ist nicht „Ortung aus“")
        XCTAssertEqual(
            Anzeige.meldung(status: 403, grund: "no_role"),
            "Dieses Gerät ortet weder ein Ziel noch eine Person.")
        XCTAssertEqual(
            Anzeige.meldung(status: 403, grund: "target_removed"), "Das Ziel gibt es nicht mehr.")
        XCTAssertEqual(
            Anzeige.meldung(status: 409, grund: "person_session"),
            "Auf diesem Gerät ist eine persönliche Anmeldung aktiv.")
        XCTAssertEqual(
            Anzeige.meldung(status: 409), "Das geht im aktuellen Zustand der Anmeldung nicht.")
        XCTAssertEqual(
            Anzeige.meldung(status: 422, grund: "invitation_exhausted", fehlertext: "ausgeschöpft"),
            "Diese Einladung ist ausgeschöpft. Bitte die Einsatzleitung um einen neuen QR-Code.")
        XCTAssertEqual(Anzeige.meldung(status: 422, fehlertext: "Name zu lang"), "Name zu lang")
        XCTAssertEqual(Anzeige.meldung(status: 400, fehlertext: "Name leer"), "Name leer")
        XCTAssertEqual(Anzeige.meldung(status: 422), "Die Angaben passen nicht. Bitte prüfen.")
        XCTAssertEqual(Anzeige.meldung(status: 429), "Zu viele Versuche. Bitte kurz warten.")
        XCTAssertEqual(
            Anzeige.meldung(status: 500), "Unerwartete Antwort des Servers (500).")
    }

    // Einrichten, Zuhause, Ich bin dabei, Ich bin raus (LLH-2394).

    func berlin() -> TimeZone { TimeZone(identifier: "Europe/Berlin")! }

    func testDerBeginnAmSelbenTagNurMitUhrzeitSonstMitDatumInOrtszeit() {
        let jetzt = Date(timeIntervalSince1970: 1_796_378_400)  // 2026-12-04 10:00:00 UTC
        XCTAssertEqual(
            Anzeige.beginn(startedAt: "2026-12-04 07:15:00", jetzt: jetzt, zeitzone: berlin()),
            "seit 08:15")
        XCTAssertEqual(
            Anzeige.beginn(startedAt: "2026-12-03 21:40:00", jetzt: jetzt, zeitzone: berlin()),
            "seit 03.12. 22:40")
        XCTAssertEqual(
            Anzeige.beginn(startedAt: "2026-12-03 23:30:00", jetzt: jetzt, zeitzone: berlin()),
            "seit 00:30", "nach UTC am Vortag, in Ortszeit heute")
        XCTAssertNil(Anzeige.beginn(startedAt: "gestern", jetzt: jetzt, zeitzone: berlin()))
    }

    /// LLH-2457: Uhrzeiten immer 24 Stunden, Tag ohne Jahr und ohne Komma, wie Android, auch wenn
    /// das Gerät auf eine 12-Stunden-Region (en_US) gestellt ist.
    func testUhrzeitUndTagImmerIm24StundenFormat() {
        let nachmittag = Date(timeIntervalSince1970: 1_796_392_440)  // 2026-12-04 13:54:00 UTC
        XCTAssertEqual(Anzeige.uhrzeit(nachmittag, zeitzone: berlin()), "14:54")
        XCTAssertEqual(Anzeige.tagUndUhrzeit(nachmittag, zeitzone: berlin()), "04.12. 14:54")
        let mitternacht = Date(timeIntervalSince1970: 1_796_425_500)  // 2026-12-04 23:05:00 UTC
        XCTAssertEqual(Anzeige.uhrzeit(mitternacht, zeitzone: berlin()), "00:05")
        XCTAssertEqual(Anzeige.tagUndUhrzeit(mitternacht, zeitzone: berlin()), "05.12. 00:05")
        XCTAssertEqual(
            AuftragAnzeige.uhrzeit(nachmittag, zeitzone: berlin()), "14:54", "Aufträge nehmen dasselbe Muster")
    }

    func testUhrzeitFolgtNichtDerRegionDesGeraets() {
        let nachmittag = Date(timeIntervalSince1970: 1_796_392_440)  // 2026-12-04 13:54:00 UTC
        // Gegenprobe: die Systemform einer 12-Stunden-Region wäre „2:54 PM“.
        let englisch = DateFormatter()
        englisch.locale = Locale(identifier: "en_US")
        englisch.timeZone = berlin()
        englisch.timeStyle = .short
        XCTAssertTrue(englisch.string(from: nachmittag).contains("PM"))
        XCTAssertEqual(Anzeige.uhrzeit(nachmittag, zeitzone: berlin()), "14:54")
        XCTAssertEqual(Anzeige.sprache.identifier, "de_DE", "mitlaufende Abstände immer deutsch")
    }

    func testGefuehrtVonNurMitNamen() {
        XCTAssertEqual(Anzeige.gefuehrtVon("ELW 1"), "geführt von ELW 1")
        XCTAssertNil(Anzeige.gefuehrtVon(nil))
        XCTAssertNil(Anzeige.gefuehrtVon("  "))
    }

    func testSaetzeFuerDieAntwortenDerHeimat() {
        XCTAssertEqual(
            Anzeige.meldungHeimat(.geschlossen), "Die Selbstanmeldung ist für diesen Einsatz geschlossen.")
        XCTAssertEqual(
            Anzeige.meldungHeimat(.voll),
            "Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.")
        XCTAssertEqual(Anzeige.meldungHeimat(.nurVorOrt), "Nur vor Ort per QR")
        XCTAssertEqual(Anzeige.meldungHeimat(.entzogen), "Dieses Gerät ist nicht mehr freigeschaltet.")
        XCTAssertEqual(Anzeige.meldungHeimat(.meldung, fehlertext: "Name leer"), "Name leer")
        XCTAssertNil(Anzeige.meldungHeimat(.meldung), "ohne Satz des Servers gilt meldung(status:)")
        XCTAssertNil(Anzeige.meldungHeimat(.weiter))
        XCTAssertNil(Anzeige.meldungHeimat(.wiederholen, fehlertext: "egal"))
    }

    func testDieTexteDerSeitenAusDemSeitenentwurf() {
        XCTAssertEqual(Anzeige.willkommen, "Lifeline Helfer auf deinem Handy")
        XCTAssertEqual(Anzeige.losGehts, "Los geht's")
        XCTAssertEqual(Anzeige.geteiltesGeraet, "Das ist ein geteiltes Gerät")
        XCTAssertEqual(Anzeige.orgQrScannen, "Org-QR scannen")
        XCTAssertEqual(Anzeige.orgQr, "QR-Code deiner Organisation")
        XCTAssertEqual(Anzeige.adresseEingeben, "Adresse eingeben")
        XCTAssertEqual(Anzeige.profilFrage, "Wer bist du?")
        XCTAssertEqual(
            Anzeige.telefonHinweis, "Nur für die Einsatzleitung, wenn die App nicht erreichbar ist.")
        XCTAssertEqual(
            Anzeige.profilHinweis,
            "Dein Name geht an deine Organisation, damit sie dein Handy freischaltet. Qualifikationen und Telefon bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest.")
        XCTAssertEqual(Anzeige.speichern, "Speichern")
        XCTAssertEqual(
            Anzeige.wartetAufFreischaltung, "Wartet auf Freischaltung durch deine Organisation")
        XCTAssertEqual(Anzeige.laufendeEinsaetze, "Laufende Einsätze")
        XCTAssertEqual(Anzeige.nichtErreichbar, "ELW gerade nicht erreichbar")
        XCTAssertEqual(Anzeige.ichBinDabei, "Ich bin dabei")
        XCTAssertEqual(Anzeige.nurVorOrt, "Nur vor Ort per QR")
        XCTAssertEqual(Anzeige.einsatzQrScannen, "Einsatz-QR scannen")
        XCTAssertEqual(Anzeige.zielVonDerLeitung, "Teilt mir die Einsatzleitung zu")
        XCTAssertEqual(Anzeige.michOrten, "Mich orten lassen")
        XCTAssertEqual(Anzeige.auchAlsPerson, "… auch als Person")
        XCTAssertEqual(
            Anzeige.einwilligung,
            "Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes."
        )
        XCTAssertEqual(Anzeige.anmelden, "Anmelden")
        XCTAssertEqual(Anzeige.ichBinRaus, "Ich bin raus")
        XCTAssertEqual(Anzeige.rausFrage, "Ich bin raus?")
        XCTAssertEqual(
            Anzeige.rausText,
            "Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy."
        )
        XCTAssertEqual(Anzeige.weiterDabei, "Weiter dabei")
        XCTAssertEqual(
            Anzeige.menueZuhause, ["Profil", "Heimat ändern", "Gerätenutzung", "Code eingeben"])
    }

    func testWartetNenntDasElwNurWennDerServerEsAlsNichtErreichbarMeldet() {
        XCTAssertEqual(
            Anzeige.wartetHinweis(reachable: false),
            "ELW gerade nicht erreichbar, Anmeldung wird zugestellt, sobald es sich meldet.")
        XCTAssertNil(Anzeige.wartetHinweis(reachable: true))
        XCTAssertNil(Anzeige.wartetHinweis(reachable: nil), "ohne Vermittlung oder älterer Server")
    }

    func testDieEinwilligungNenntDieOrtungNurMitMichOrtenLassen() {
        XCTAssertEqual(Anzeige.einwilligung(mitOrtung: false), Anzeige.einwilligung)
        XCTAssertEqual(
            Anzeige.einwilligung(mitOrtung: true), Anzeige.einwilligung + " " + Anzeige.einwilligungOrtung)
        XCTAssertTrue(Anzeige.einwilligungOrtung.hasPrefix("Mit „\(Anzeige.michOrten)“"))
    }
}

/// Hinweis der Karte „Alarmierung“ unter iOS (LLH-2569): der wichtigste zuerst.
final class AlarmHinweisTests: XCTestCase {
    func testDerWichtigsteHinweisGilt() {
        XCTAssertNil(Alarme.hinweis(mitteilungenAus: false, pushFehlt: false, kritischFehlt: false))
        XCTAssertEqual(
            Alarme.hinweis(mitteilungenAus: true, pushFehlt: true, kritischFehlt: true),
            AlarmAnzeige.hinweisMitteilungenAus)
        XCTAssertEqual(
            Alarme.hinweis(mitteilungenAus: false, pushFehlt: true, kritischFehlt: true),
            AlarmAnzeige.hinweisPushFehlt)
        XCTAssertEqual(
            Alarme.hinweis(mitteilungenAus: false, pushFehlt: false, kritischFehlt: true),
            AlarmAnzeige.hinweisKritischFehlt)
    }
}
