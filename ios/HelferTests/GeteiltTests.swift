import HelferKern
import XCTest

@testable import LifelineHelfer

/// Teilen → Lifeline Helfer (LLH-2531, ADR-0187): die Übergabe der Teilen-Erweiterung im
/// Schlüsselbund (ein Speicher im Arbeitsspeicher wie in `GeraeteschluesselTests`) und wie das
/// Modell sie abholt.
@MainActor
final class GeteiltTests: XCTestCase {
    let jetzt = Date(timeIntervalSinceReferenceDate: 800_000_000)
    let einladung = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")

    private func ablage(_ speicher: GeraeteschluesselTests.Speicher) -> Geteiltablage {
        Geteiltablage(
            dienst: "dev.rubeen.lifeline.helfer.geteilt", gruppe: GeraeteschluesselTests.gruppe,
            zugriff: speicher.zugriff)
    }

    // MARK: Übergabe

    func testDieUebergabeGiltGenauEinmal() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let ablage = ablage(speicher)
        try ablage.ablegen("https://elw.local:8443/helfer#AB12CD34", jetzt: jetzt)
        XCTAssertEqual(ablage.abholen(jetzt: jetzt + 600), "https://elw.local:8443/helfer#AB12CD34")
        XCTAssertNil(ablage.abholen(jetzt: jetzt + 601))
        XCTAssertTrue(speicher.eintraege.isEmpty)
    }

    func testEineAbgelaufeneUebergabeFaelltUndWirdGeloescht() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let ablage = ablage(speicher)
        try ablage.ablegen("https://elw.local:8443/helfer#AB12CD34", jetzt: jetzt)
        XCTAssertNil(ablage.abholen(jetzt: jetzt + 601))
        XCTAssertTrue(speicher.eintraege.isEmpty)
    }

    func testEineUebergabeAusDerZukunftGiltNicht() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let ablage = ablage(speicher)
        try ablage.ablegen("https://elw.local:8443/helfer#AB12CD34", jetzt: jetzt + 60)
        XCTAssertNil(ablage.abholen(jetzt: jetzt))
        XCTAssertTrue(speicher.eintraege.isEmpty)
    }

    func testEinNeuesBildErsetztDasAlte() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let ablage = ablage(speicher)
        try ablage.ablegen("https://alt.example/helfer#ALT12345", jetzt: jetzt)
        try ablage.ablegen("https://elw.local:8443/helfer#AB12CD34", jetzt: jetzt + 1)
        XCTAssertEqual(speicher.eintraege.count, 1)
        XCTAssertEqual(ablage.abholen(jetzt: jetzt + 2), "https://elw.local:8443/helfer#AB12CD34")
    }

    // MARK: Modell

    private func zuhause(mit speicher: GeraeteschluesselTests.Speicher) -> HelferModell {
        let modell = HelferModell.start(argumente: ["-HelferTestzustand", "zuhause"])
        modell.geteiltablage = ablage(speicher)
        return modell
    }

    func testDerGeteiltLinkOeffnetDieUebergabeWieEinenLink() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let modell = zuhause(mit: speicher)
        try modell.geteiltablage?.ablegen("https://elw.local:8443/helfer#ab12cd34")
        modell.oeffne(URL(string: geteiltLink)!)
        XCTAssertEqual(modell.phase, .anmelden(einladung))
        XCTAssertTrue(speicher.eintraege.isEmpty)
    }

    func testDerGeteiltLinkOhneUebergabeTutNichts() {
        let modell = zuhause(mit: GeraeteschluesselTests.Speicher())
        modell.oeffne(URL(string: geteiltLink)!)
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertNil(modell.meldung)
    }

    func testBeimAktivwerdenHoltDieAppDieUebergabe() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let modell = zuhause(mit: speicher)
        try modell.geteiltablage?.ablegen("https://elw.local:8443/helfer#ab12cd34")
        modell.szene(aktiv: true)
        defer { modell.szene(aktiv: false) }
        XCTAssertEqual(modell.phase, .anmelden(einladung))
    }

    func testEinGeteilterOrgQREinerAnderenHeimatFragtErst() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let modell = zuhause(mit: speicher)
        try modell.geteiltablage?.ablegen("https://neu.example/helfer-org#org12345")
        modell.geteiltAbholen()
        XCTAssertEqual(modell.orgLinkFrage?.org.server.host(), "neu.example")
        XCTAssertEqual(modell.heimat?.host(), "hub.musterstadt.example")
    }

    func testEineAbgelaufeneUebergabeOeffnetNichts() throws {
        let speicher = GeraeteschluesselTests.Speicher()
        let modell = zuhause(mit: speicher)
        try modell.geteiltablage?.ablegen("https://elw.local:8443/helfer#ab12cd34", jetzt: jetzt)
        modell.geteiltAbholen(jetzt: jetzt + 601)
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertNil(modell.meldung)
    }

    // MARK: Blatt der Erweiterung

    func testDasBlattZeigtWasImBildSteckt() {
        XCTAssertEqual(Teilenlage.aus([]).lage, .meldung(Anzeige.keinQrImBild))
        XCTAssertEqual(Teilenlage.aus(["WIFI:S:Gast;;"]).lage, .meldung(Anzeige.keineEinladung))
        XCTAssertNil(Teilenlage.aus(["WIFI:S:Gast;;"]).text)
        let einsatz = Teilenlage.aus(["https://elw.local:8443/helfer#AB12CD34"])
        XCTAssertEqual(einsatz.lage, .oeffnen(art: Anzeige.teilenEinsatz, server: "elw.local"))
        XCTAssertEqual(einsatz.text, "https://elw.local:8443/helfer#AB12CD34")
        XCTAssertEqual(
            Teilenlage.aus(["https://hub.musterstadt.example/helfer-org#org12345"]).lage,
            .oeffnen(art: Anzeige.teilenOrg, server: "hub.musterstadt.example"))
    }
}
