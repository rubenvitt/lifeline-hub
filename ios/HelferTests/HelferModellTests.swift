import HelferKern
import XCTest

@testable import LifelineHelfer

/// Modell der Helfer-App ohne Systemdienste (`Umgebung.test`): welche Phase gilt, entscheidet der
/// Kern; das Modell reicht Einrichten, Scan und Eingabe richtig durch.
@MainActor
final class HelferModellTests: XCTestCase {
    let einladung = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")
    let orgLink = "https://hub.musterstadt.example/helfer-org#org12345"

    /// Wegwerf-Verzeichnis für die Profilablage; nach dem Test entfernt.
    private func wegwerfVerzeichnis() -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("HelferModellTests-\(UUID().uuidString)", isDirectory: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }

    private func zuhause() -> HelferModell {
        HelferModell.start(argumente: ["-HelferTestzustand", "zuhause"])
    }

    private func entwurf(_ name: String) -> Profilentwurf {
        var entwurf = Profilentwurf()
        entwurf.name = name
        entwurf.qualifikationen = ["Sanitätshelfer/in"]
        return entwurf
    }

    // MARK: Einrichten

    func testDieAppBeginntMitDemEinrichten() {
        let modell = HelferModell(umgebung: .test)
        XCTAssertEqual(modell.phase, .einrichten)
        XCTAssertNil(modell.heimat)
    }

    /// Spontanhelfer: der Einsatz-QR (Kamera-App, Deeplink) geht auch vor dem Einrichten; ohne
    /// Heimat führt Abbrechen zurück zum Willkommen.
    func testEinEinsatzQRVorDemEinrichtenFuehrtZumAnmelden() {
        let modell = HelferModell(umgebung: .test)
        XCTAssertTrue(modell.gescannt("https://elw.local:8443/helfer#ab12cd34"))
        XCTAssertEqual(modell.phase, .anmelden(einladung))
        XCTAssertNil(modell.meldung)
        XCTAssertNil(modell.heimat)
        modell.abbrechen()
        XCTAssertEqual(modell.phase, .einrichten)
    }

    func testEinEinsatzQRAufDerHeimatFuehrtZumAnmeldenOhneHeimat() async {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.eigen)
        XCTAssertEqual(modell.phase, .heimatWaehlen(ersteinrichtung: true))
        await modell.heimatGescannt("https://elw.local:8443/helfer#ab12cd34")
        XCTAssertEqual(modell.phase, .anmelden(einladung))
        XCTAssertEqual(modell.einladung, einladung)
        XCTAssertNil(modell.heimat, "ein Einsatz-QR speichert keine Heimat")
        XCTAssertEqual(modell.freischaltung, .keine)
        // Abbrechen führt ohne Heimat zurück zum Einrichten.
        modell.abbrechen()
        XCTAssertEqual(modell.phase, .einrichten)
    }

    func testEinFremderQRCodeAufDerHeimatBleibtMitMeldung() async {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.eigen)
        await modell.heimatGescannt("https://elw.local:8443/koppeln#AB12CD34")
        XCTAssertEqual(modell.phase, .heimatWaehlen(ersteinrichtung: true))
        XCTAssertNil(modell.heimat)
        XCTAssertNotNil(modell.meldung)
    }

    /// Org-QR auf dem eigenen Handy ohne Profil: die Heimat gilt, der Antrag wartet auf den Namen
    /// aus „Wer bist du?“.
    func testDerOrgQRBeantragtMitDemNamenAusDemProfil() async {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.eigen)
        await modell.heimatGescannt(orgLink)
        XCTAssertEqual(modell.phase, .profilBearbeiten(ersteinrichtung: true))
        XCTAssertEqual(modell.heimat?.host(), "hub.musterstadt.example")
        XCTAssertEqual(modell.freischaltung, .keine, "noch kein Antrag ohne Namen")
        let ohneNamen = await modell.speichereProfil(Profilentwurf())
        XCTAssertFalse(ohneNamen, "der Name ist Pflicht")
        XCTAssertEqual(modell.profilfehler, .name)
        XCTAssertEqual(modell.phase, .profilBearbeiten(ersteinrichtung: true))
        let gespeichert = await modell.speichereProfil(entwurf("Max Mustermann"))
        XCTAssertTrue(gespeichert)
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.freischaltung, .beantragt)
        XCTAssertNotNil(modell.beantragtAm)
        XCTAssertEqual(modell.profil?.name, "Max Mustermann")
    }

    func testEinGeteiltesGeraetBeantragtSofortUndHatKeinProfil() async {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.geteilt)
        await modell.heimatGescannt(orgLink)
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.freischaltung, .beantragt)
        XCTAssertNil(modell.profil)
        XCTAssertTrue(modell.fragtProfil)
    }

    func testAdresseEingebenSpeichertNurDieHeimat() {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.geteilt)
        XCTAssertFalse(modell.adresseEingegeben("http://hub.musterstadt.example"))
        XCTAssertNotNil(modell.meldung)
        XCTAssertEqual(modell.phase, .heimatWaehlen(ersteinrichtung: true))
        XCTAssertTrue(modell.adresseEingegeben(" hub.musterstadt.example/ "))
        XCTAssertEqual(modell.heimat?.host(), "hub.musterstadt.example")
        XCTAssertEqual(modell.freischaltung, .keine, "ohne Org-QR keine Freischaltung")
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertNil(modell.meldung)
    }

    /// Dieselbe Adresse noch einmal unter „Heimat ändern“: Schlüssel und Freischaltung bleiben;
    /// eine andere Adresse gilt ohne Freischaltung.
    func testDieAdresseDerHeimatBehaeltDieFreischaltung() throws {
        let server = try XCTUnwrap(URL(string: "https://hub.musterstadt.example/"))
        let modell = HelferModell(
            umgebung: .test,
            heimat: Heimatablage.Stand(
                heimat: server, nutzung: .geteilt, freischaltung: .freigeschaltet,
                schluessel: "llh_hg_geheim"))
        XCTAssertEqual(modell.phase, .zuhause)
        modell.heimatAendern()
        XCTAssertTrue(modell.adresseEingegeben("hub.musterstadt.example"))
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.freischaltung, .freigeschaltet)
        modell.heimatAendern()
        XCTAssertTrue(modell.adresseEingegeben("anderer.example"))
        XCTAssertEqual(modell.freischaltung, .keine)
    }

    /// Nach einer Sicherung ohne Schlüsselbund (oder auf einem neuen Gerät) nennen `UserDefaults`
    /// noch „freigeschaltet“, der Schlüssel fehlt: das gilt als keine Freischaltung (wie Android),
    /// statt endlos „Einsätze werden geladen …“.
    func testOhneSchluesselGiltKeineFreischaltung() throws {
        let server = try XCTUnwrap(URL(string: "https://hub.musterstadt.example/"))
        let ohne = HelferModell(
            umgebung: .test,
            heimat: Heimatablage.Stand(
                heimat: server, freischaltung: .freigeschaltet, beantragtAm: Date(), schluessel: nil))
        XCTAssertEqual(ohne.phase, .zuhause)
        XCTAssertEqual(ohne.freischaltung, .keine)
        XCTAssertNil(ohne.beantragtAm)
        let beantragt = HelferModell(
            umgebung: .test,
            heimat: Heimatablage.Stand(heimat: server, freischaltung: .beantragt, schluessel: nil))
        XCTAssertEqual(beantragt.freischaltung, .keine, "kein Warteband ohne Schlüssel")
        let mit = HelferModell(
            umgebung: .test,
            heimat: Heimatablage.Stand(
                heimat: server, freischaltung: .freigeschaltet, schluessel: "llh_hg_geheim"))
        XCTAssertEqual(mit.freischaltung, .freigeschaltet)
    }

    func testDieAdresseFuehrtAufDemEigenenHandyZumProfil() {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.eigen)
        XCTAssertTrue(modell.adresseEingegeben("https://hub.musterstadt.example"))
        XCTAssertEqual(modell.phase, .profilBearbeiten(ersteinrichtung: true))
    }

    // MARK: Einsatz-QR am Zuhause

    func testCodeEingebenOhneSchemaGiltAlsHttps() {
        let modell = zuhause()
        XCTAssertTrue(modell.eingegeben(server: "elw.local:8443/", code: " ab12cd34 "))
        XCTAssertEqual(modell.phase, .anmelden(einladung))
    }

    func testEinDeeplinkFuehrtZurPhaseAnmelden() {
        let modell = zuhause()
        modell.oeffne(URL(string: "lifeline-helfer://anmelden?server=https://elw.local:8443#AB12CD34")!)
        XCTAssertEqual(modell.phase, .anmelden(einladung))
    }

    // MARK: Org-Link von außen (Weiche `/helfer-org`, LLH-2456)

    let orgDeeplink = URL(
        string: "lifeline-helfer://heimat?server=https://hub.musterstadt.example#org12345")!
    let andererOrgDeeplink = URL(string: "lifeline-helfer://heimat?server=https://neu.example#org12345")!

    /// Wartet, bis die vom Modell gestartete Aufgabe durch ist (höchstens 100 Runden).
    private func warte(bis bedingung: () -> Bool) async {
        for _ in 0..<100 where !bedingung() { await Task.yield() }
    }

    func testDerOrgLinkVorDemEinrichtenGiltNachLosGehtsWieGescannt() async {
        let modell = HelferModell(umgebung: .test)
        modell.oeffne(orgDeeplink)
        XCTAssertEqual(modell.phase, .einrichten, "erst die Nutzung")
        XCTAssertNil(modell.heimat)
        modell.einrichten(.geteilt)
        await warte { modell.phase == .zuhause }
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.heimat?.host(), "hub.musterstadt.example")
        XCTAssertEqual(modell.freischaltung, .beantragt)
    }

    func testDerOrgLinkAufDerSeiteHeimatBeantragtSofort() async {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.geteilt)
        modell.oeffne(orgDeeplink)
        await warte { modell.phase == .zuhause }
        XCTAssertEqual(modell.freischaltung, .beantragt)
        XCTAssertNil(modell.orgLinkFrage)
    }

    func testDerOrgLinkDerEigenenFreigeschaltetenHeimatAendertNichts() {
        let modell = zuhause()
        modell.oeffne(orgDeeplink)
        XCTAssertNil(modell.orgLinkFrage)
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.freischaltung, .freigeschaltet)
    }

    func testDerOrgLinkEinerAnderenHeimatFragtUndBeantragtErstMitAendern() async {
        let modell = zuhause()
        modell.oeffne(andererOrgDeeplink)
        XCTAssertEqual(modell.orgLinkFrage?.angemeldet, false)
        XCTAssertEqual(modell.orgLinkFrage?.org.server.host(), "neu.example")
        await modell.bestaetigeOrgLink(false)
        XCTAssertNil(modell.orgLinkFrage)
        XCTAssertEqual(modell.heimat?.host(), "hub.musterstadt.example", "Abbrechen lässt alles")

        modell.oeffne(andererOrgDeeplink)
        await modell.bestaetigeOrgLink(true)
        XCTAssertEqual(modell.heimat?.host(), "neu.example")
        XCTAssertEqual(modell.freischaltung, .beantragt)
        XCTAssertEqual(modell.phase, .zuhause)
    }

    func testAendernFuehrtAuchAusDemAnmeldenZurHeimat() async {
        let modell = zuhause()
        XCTAssertTrue(modell.gescannt("https://elw.local:8443/helfer#ab12cd34"))
        XCTAssertEqual(modell.phase, .anmelden(einladung))
        modell.oeffne(andererOrgDeeplink)
        await modell.bestaetigeOrgLink(true)
        XCTAssertEqual(modell.heimat?.host(), "neu.example")
        XCTAssertEqual(modell.phase, .zuhause)
    }

    func testDerOrgLinkWaehrendEinerAnmeldungSagtNurDassEsErstNachIchBinRausGeht() async {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "angemeldet"])
        XCTAssertTrue(modell.phase.gekoppelt)
        let vorher = modell.phase
        modell.oeffne(andererOrgDeeplink)
        XCTAssertEqual(modell.orgLinkFrage?.angemeldet, true)
        await modell.bestaetigeOrgLink(true)
        XCTAssertNil(modell.orgLinkFrage)
        XCTAssertEqual(modell.phase, vorher)
        XCTAssertEqual(modell.heimat?.host(), "hub.musterstadt.example")
    }

    func testEinFremderQRCodeBleibtAufZuhauseMitMeldung() {
        let modell = zuhause()
        XCTAssertFalse(modell.gescannt("https://elw.local:8443/koppeln#AB12CD34"))
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertNotNil(modell.meldung)
    }

    /// Der Org-QR ohne Profil überlebt Zurück und einen Neustart (Stand der Heimatablage) und wird
    /// erst mit „Speichern“ eingelöst.
    func testDerOrgQRDerErsteinrichtungBleibtUeberZurueckUndNeustart() async throws {
        let modell = HelferModell(umgebung: .test)
        modell.einrichten(.eigen)
        await modell.heimatGescannt(orgLink)
        XCTAssertEqual(modell.phase, .profilBearbeiten(ersteinrichtung: true))
        modell.zurueck()
        XCTAssertEqual(modell.phase, .heimatWaehlen(ersteinrichtung: true), "Zurück führt zur Heimat")

        let org = try XCTUnwrap(deuteOrgLink(orgLink))
        let neu = HelferModell(
            umgebung: .test, heimat: Heimatablage.Stand(heimat: org.server, antrag: org))
        XCTAssertEqual(neu.phase, .profilBearbeiten(ersteinrichtung: true), "der Org-QR wartet noch")
        XCTAssertEqual(neu.freischaltung, .keine)
        let gespeichert = await neu.speichereProfil(entwurf("Erika Muster"))
        XCTAssertTrue(gespeichert)
        XCTAssertEqual(neu.phase, .zuhause)
        XCTAssertEqual(neu.freischaltung, .beantragt, "mit „Speichern“ beantragt")
    }

    /// Ein Einsatz-QR eines anderen Servers als der Heimat: anmelden, „Ich bin raus“, und die App
    /// ist wieder auf Zuhause mit derselben Heimat und demselben Profil.
    func testNachIchBinRausBleibenHeimatUndProfil() async throws {
        let modell = zuhause()
        let heimat = try XCTUnwrap(modell.heimat)
        XCTAssertTrue(modell.gescannt("https://anderer.example.org/helfer#ZZ99"))
        XCTAssertEqual(modell.phase, .anmelden(HelferZiel(server: URL(string: "https://anderer.example.org/")!, code: "ZZ99")))
        await modell.ladeZiele()
        XCTAssertFalse(modell.michOrten, "„Mich orten lassen“ ist anfangs aus (wie Android)")
        XCTAssertFalse(modell.kannAnmelden, "ohne Ziel kein Anmelden nach einem Einsatz-QR")
        modell.gewaehltesZiel = modell.zielliste?.targets.first
        XCTAssertTrue(modell.kannAnmelden)
        modell.michOrten = true
        await modell.anmelden()
        XCTAssertEqual(modell.phase, .unbestaetigt)
        XCTAssertEqual(modell.anmeldename, Beispiel.profil.name)
        XCTAssertTrue(modell.anmeldung.ortungGewuenscht)
        await modell.raus()
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.heimat, heimat)
        XCTAssertEqual(modell.profil, Beispiel.profil)
        XCTAssertEqual(modell.anmeldename, "")
        XCTAssertNil(modell.einladung)
    }

    func testEinNeuerScanWaehrendDerAnmeldungFragtErst() {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "angemeldet"])
        XCTAssertEqual(modell.phase, .aktiv)
        XCTAssertTrue(modell.gescannt("https://anderer.example.org/helfer#ZZ99"))
        XCTAssertEqual(modell.phase, .aktiv, "die alte Anmeldung bleibt, bis die Kraft zustimmt")
        XCTAssertEqual(modell.ausstehenderScan?.code, "ZZ99")
    }

    /// Nach „Alte Anmeldung beenden und neu anmelden“ stehen Zustand, letzte Sendung und
    /// Verbindung der alten Kopplung nicht mehr da.
    func testEinNeuerScanNachZustimmungVergisstDieAlteKopplung() async {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "angemeldet"])
        XCTAssertNotNil(modell.zustand)
        XCTAssertNotNil(modell.letzteSendung)
        XCTAssertTrue(modell.gescannt("https://anderer.example.org/helfer#ZZ99"))
        await modell.bestaetigeNeuenScan(true)
        XCTAssertEqual(
            modell.phase,
            .anmelden(HelferZiel(server: URL(string: "https://anderer.example.org/")!, code: "ZZ99")))
        XCTAssertNil(modell.zustand)
        XCTAssertNil(modell.letzteSendung)
        XCTAssertEqual(modell.verbindungsstand, .unbekannt)
        XCTAssertEqual(modell.anmeldename, "")
        XCTAssertEqual(modell.einladung?.code, "ZZ99")
    }

    func testBeendetFuehrtMitWeiterNachZuhause() {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "beendet"])
        XCTAssertEqual(modell.phase, .beendet(.einsatzBeendet))
        modell.weiter()
        XCTAssertEqual(modell.phase, .zuhause)
    }

    // MARK: Ich bin dabei

    /// Geteiltes Gerät: das Profil wird gelöscht, das Blatt fragt es leer ab, und nach „Ich bin
    /// raus“ ist die Eingabe wieder weg; auf der Platte liegt nie eins.
    func testEinGeteiltesGeraetVergisstDiePersonNachIchBinRaus() async throws {
        let ablage = Profilablage(verzeichnis: wegwerfVerzeichnis())
        let modell = HelferModell(umgebung: .test, profilablage: ablage)
        modell.einrichten(.eigen)
        XCTAssertTrue(modell.adresseEingegeben("hub.musterstadt.example"))
        let gespeichert = await modell.speichereProfil(entwurf("Max Mustermann"))
        XCTAssertTrue(gespeichert)
        XCTAssertEqual(ablage.lesen()?.name, "Max Mustermann", "eigenes Handy: das Profil liegt hier")
        XCTAssertEqual(modell.phase, .zuhause)

        modell.aendereNutzung(.geteilt)
        XCTAssertNil(ablage.lesen())
        XCTAssertFalse(FileManager.default.fileExists(atPath: ablage.datei.path))
        XCTAssertNil(modell.profil)
        XCTAssertTrue(modell.fragtProfil)

        let einsatz = try XCTUnwrap(Beispiel.einsaetze().first)
        modell.dabeiWaehlen(einsatz)
        XCTAssertEqual(modell.phase, .dabei(einsatzId: einsatz.id))
        XCTAssertNil(modell.dabeiEinsatz, "die Liste ist im Test leer; das Blatt zeigt dann nur die Felder")
        await modell.ladeDabeiZiele()
        XCTAssertFalse(modell.kannBeitreten, "ohne Namen kein Anmelden")
        modell.entwurf = entwurf("Erika Musterfrau")
        XCTAssertTrue(modell.kannBeitreten, "ohne Ortung ist das Ziel freiwillig")
        modell.michOrten = true
        XCTAssertFalse(modell.kannBeitreten, "mit Ortung braucht es ein Ziel")
        modell.michOrten = false
        await modell.beitreten()
        XCTAssertEqual(modell.phase, .unbestaetigt)
        XCTAssertEqual(modell.anmeldename, "Erika Musterfrau")
        XCTAssertFalse(modell.anmeldung.ortungGewuenscht)
        XCTAssertFalse(modell.anmeldung.ortet)

        await modell.raus()
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertEqual(modell.entwurf.name, "")
        XCTAssertEqual(modell.entwurf.qualifikationen, [])
        XCTAssertNil(modell.profil)
        XCTAssertFalse(FileManager.default.fileExists(atPath: ablage.datei.path))
    }

    /// „Ich bin raus“ und gleich wieder „Ich bin dabei“ im selben Vordergrund: die Abfrage läuft
    /// für die neue Kopplung wieder (ohne Ortung erführe „Wartet“ sonst nie von der Bestätigung).
    func testEineNeueKopplungFragtWiederAb() async throws {
        let modell = zuhause()
        modell.szene(aktiv: true)
        defer { modell.szene(aktiv: false) }
        XCTAssertTrue(modell.fragtAb)
        let einsatz = try XCTUnwrap(modell.einsaetze.first { $0.relaySupported })
        modell.dabeiWaehlen(einsatz)
        await modell.ladeDabeiZiele()
        await modell.beitreten()
        XCTAssertEqual(modell.phase, .unbestaetigt)
        await modell.raus()
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertFalse(modell.fragtAb, "das Ende der Kopplung beendet die Abfrage")
        modell.dabeiWaehlen(einsatz)
        await modell.ladeDabeiZiele()
        await modell.beitreten()
        XCTAssertEqual(modell.phase, .unbestaetigt)
        XCTAssertTrue(modell.fragtAb, "die neue Kopplung fragt wieder ab")
    }

    func testDasBlattSchliesstOhneAnmeldung() {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "dabei"])
        XCTAssertEqual(modell.phase, .dabei(einsatzId: 1))
        XCTAssertEqual(modell.dabeiEinsatz?.keyword, "ÜBUNG – Starkregen Musterstadt")
        XCTAssertFalse(modell.fragtProfil, "eigenes Handy mit Profil")
        modell.zurueck()
        XCTAssertEqual(modell.phase, .zuhause)
    }

    func testNurVorOrtOeffnetKeinBlatt() throws {
        let modell = zuhause()
        let spiegel = try XCTUnwrap(modell.einsaetze.first { !$0.relaySupported })
        modell.dabeiWaehlen(spiegel)
        XCTAssertEqual(modell.phase, .zuhause)
    }

    // MARK: Profilablage

    func testDieAblageNimmtDenAltenAnzeigenamenEinmalUeber() throws {
        let name = "HelferModellTests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let ablage = Profilablage(verzeichnis: wegwerfVerzeichnis())

        defaults.set("  Max Mustermann ", forKey: Profilablage.alterAnzeigename)
        ablage.uebernimmAnzeigename(aus: defaults)
        XCTAssertEqual(ablage.lesen(), Profil(name: "Max Mustermann"))
        XCTAssertNil(defaults.string(forKey: Profilablage.alterAnzeigename))

        // Ein schon gespeichertes Profil bleibt; der alte Name fällt trotzdem weg.
        defaults.set("Erika Musterfrau", forKey: Profilablage.alterAnzeigename)
        ablage.uebernimmAnzeigename(aus: defaults)
        XCTAssertEqual(ablage.lesen()?.name, "Max Mustermann")
        XCTAssertNil(defaults.string(forKey: Profilablage.alterAnzeigename))

        // Ein ungültiger Name wird kein Profil.
        ablage.loeschen()
        defaults.set("   ", forKey: Profilablage.alterAnzeigename)
        ablage.uebernimmAnzeigename(aus: defaults)
        XCTAssertNil(ablage.lesen())
        XCTAssertNil(defaults.string(forKey: Profilablage.alterAnzeigename))
    }

    func testDasProfilBleibtAusDerGeraetesicherung() throws {
        let ablage = Profilablage(verzeichnis: wegwerfVerzeichnis())
        try ablage.speichern(Beispiel.profil)
        XCTAssertEqual(ablage.lesen(), Beispiel.profil)
        let werte = try ablage.verzeichnis.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(werte.isExcludedFromBackup, true)
    }

    // MARK: Testzustände

    func testJederTestzustandZeigtSeinePhase() {
        let erwartet: [HelferKern.Testzustand: Phase] = [
            .willkommen: .einrichten,
            .heimat: .heimatWaehlen(ersteinrichtung: true),
            .profil: .profilBearbeiten(ersteinrichtung: true),
            .zuhauseWartet: .zuhause,
            .zuhause: .zuhause,
            .zuhauseLeer: .zuhause,
            .dabei: .dabei(einsatzId: 1),
            .dabeiGeteilt: .dabei(einsatzId: 1),
            .anmelden: .anmelden(Beispiel.einladung),
            .wartet: .unbestaetigt,
            .angemeldet: .aktiv,
            .raus: .aktiv,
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
            .freiGemeldet: .aktiv,
            // Sichtung (LLH-2445): Vollbild-Hülle über Zuhause.
            .sichtungZuhause: .zuhause,
            .sichtenNummer: .zuhause,
            .sichtenKategorie: .zuhause,
            .sichtenGespeichert: .zuhause,
            .sichtungUebersicht: .zuhause,
            .sichtungPatient: .zuhause,
            .sichtungBeenden: .zuhause,
            // An Hub senden (LLH-2447): ebenfalls über Zuhause.
            .sichtungSenden: .zuhause,
            .sichtungVerbunden: .zuhause,
            .sichtungVorgemerkt: .zuhause,
            .sichtungNichtZustellbar: .zuhause,
            .sichtungBeimElw: .zuhause,
            // Geführte Vorsichtung (LLH-2449).
            .sichtenLage: .zuhause,
            .sichtenGefuehrt: .zuhause,
            .sichtenVorschlag: .zuhause,
            .sichtungVorsichtung: .zuhause,
            // Rückkanal vom Hub (LLH-2451).
            .sichtungHubstand: .zuhause,
            .sichtungStorniert: .zuhause,
            // Alarmierung (LLH-2569): Karte auf Zuhause, Alarmseite darüber.
            .alarmierung: .zuhause,
            .alarmierungHinweis: .zuhause,
            .alarm: .zuhause,
            .alarmBeantwortet: .zuhause,
            .alarmUeberBlatt: .dabei(einsatzId: 1),
        ]
        for zustand in HelferKern.Testzustand.allCases {
            let modell = HelferModell.start(argumente: ["-HelferTestzustand", zustand.rawValue])
            XCTAssertEqual(modell.phase, erwartet[zustand], zustand.rawValue)
        }
        XCTAssertTrue(HelferModell.start(argumente: ["-HelferTestzustand", "raus"]).rausFragen)
        let geteilt = HelferModell.start(argumente: ["-HelferTestzustand", "dabei-geteilt"])
        XCTAssertEqual(geteilt.nutzung, .geteilt)
        XCTAssertTrue(geteilt.fragtProfil)
        XCTAssertEqual(
            HelferModell.start(argumente: ["-HelferTestzustand", "zuhause-wartet"]).freischaltung,
            .beantragt)
        XCTAssertTrue(HelferModell.start(argumente: ["-HelferTestzustand", "zuhause-leer"]).einsaetze.isEmpty)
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
        let ohneOrtung = Rueckmeldung(
            status: 403, daten: Data(#"{"reason":"tracking_not_requested"}"#.utf8))
        XCTAssertEqual(ohneOrtung.antwort, .ohneOrtung, "ohne Ortungswunsch: nur die Ortung hört auf")
    }

    /// Der Geräteschlüssel geht nur als Bearer und nur an `/api/helper-devices/…` (ADR-0153).
    func testDerGeraeteschluesselGehtNurAnDieGeraeteRouten() throws {
        let verbindung = Serververbindung(
            server: Beispiel.heimat, cookie: nil, schluessel: "llh_hg_beispiel")
        let liste = try XCTUnwrap(verbindung.baueAnfrage("GET", "api/helper-devices/me/incidents"))
        XCTAssertEqual(liste.value(forHTTPHeaderField: "Authorization"), "Bearer llh_hg_beispiel")
        XCTAssertEqual(liste.url?.absoluteString, "https://hub.musterstadt.example/api/helper-devices/me/incidents")
        XCTAssertNil(liste.value(forHTTPHeaderField: "Cookie"))
        for pfad in ["api/devices/me", "api/devices/me/leave", "api/devices/helpers/redeem"] {
            let anfrage = try XCTUnwrap(verbindung.baueAnfrage("POST", pfad))
            XCTAssertNil(anfrage.value(forHTTPHeaderField: "Authorization"), pfad)
        }
        // Die Kopplung danach hat ihre Sitzung und keinen Schlüssel.
        let kopplung = Serververbindung(server: Beispiel.heimat, cookie: "sitzung")
        let zustand = try XCTUnwrap(kopplung.baueAnfrage("GET", "api/helper-devices/me"))
        XCTAssertNil(zustand.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(
            zustand.value(forHTTPHeaderField: "Cookie"),
            "__Host-lifeline_sid=sitzung; lifeline_sid=sitzung")
    }

    /// LLH-2397: an `https` geht die Sitzung unter beiden Namen (neuer Server liest `__Host-`,
    /// alter `lifeline_sid`), an `http` nur unter dem alten.
    func testDieSitzungHeisstNachDerAdresse() throws {
        let https = try XCTUnwrap(URL(string: "https://hub.musterstadt.example/"))
        let http = try XCTUnwrap(URL(string: "http://192.168.1.10:8080/"))
        XCTAssertEqual(
            Serververbindung.cookieKopf("s", server: https), "__Host-lifeline_sid=s; lifeline_sid=s")
        XCTAssertEqual(Serververbindung.cookieKopf("s", server: http), "lifeline_sid=s")
    }

    /// LLH-2397: `__Host-lifeline_sid` gilt vor `lifeline_sid`. Schreibt der Server eine alte
    /// Sitzung um, löscht er in derselben Antwort das alte Cookie; die Sitzung bleibt.
    func testSetCookieNimmtDasPraefixVorDemAltenNamen() throws {
        let url = try XCTUnwrap(URL(string: "https://hub.musterstadt.example/api/devices/me"))
        func cookies(_ zeilen: String) -> [HTTPCookie] {
            HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": zeilen], for: url)
        }
        let umschreiben = cookies(
            "__Host-lifeline_sid=neu; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=604800, "
                + "lifeline_sid=; Path=/; Max-Age=0; Expires=Fri, 12 Dec 2025 16:40:28 GMT")
        XCTAssertEqual(Serververbindung.sitzungAus(umschreiben), .some("neu"))
        // Ein Server ohne Präfix (LAN, älterer Stand) wie bisher.
        XCTAssertEqual(
            Serververbindung.sitzungAus(cookies("lifeline_sid=alt; Path=/; HttpOnly")), .some("alt"))
        // Abmelden unter TLS räumt das neue Cookie: die Sitzung ist weg.
        let abmelden = cookies("__Host-lifeline_sid=; Secure; Path=/; Max-Age=0")
        XCTAssertEqual(Serververbindung.sitzungAus(abmelden), .some(nil))
        // Fremde Cookies lassen die Sitzung stehen.
        XCTAssertNil(Serververbindung.sitzungAus(cookies("anderes=1; Path=/")))
    }

    func testDerAblaufRechnetMitDerUhrDesServers() throws {
        let zustand = Beispiel.zustand(state: "aktiv")
        let ablauf = try XCTUnwrap(zustand.ablauf)
        // Beispiel: Ablauf 8 h nach der Serverzeit.
        XCTAssertEqual(ablauf.timeIntervalSinceNow, 8 * 3600, accuracy: 5)
    }

    /// „Wartet“ einer vermittelten Kopplung: `reachable` kommt an; ein älterer Server nennt es nicht.
    func testDerZustandNenntObDasElwErreichbarIst() throws {
        let vermittelt = Data(
            #"{"state":"unbestaetigt","incident":{"id":1,"name":"E"},"is_tracker":false,"paused":false,"expires_at":"x","server_time":"y","relayed":true,"reachable":false}"#
                .utf8)
        let zustand = try Wire.decoder.decode(Zustand.self, from: vermittelt)
        XCTAssertEqual(zustand.reachable, false)
        XCTAssertEqual(Anzeige.wartetHinweis(reachable: zustand.reachable), Anzeige.wartetNichtErreichbar)
        XCTAssertNil(Beispiel.zustand(state: "unbestaetigt").reachable)
    }
}
