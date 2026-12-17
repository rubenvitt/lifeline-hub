import XCTest

@testable import HelferKern

/// Testzustände der Bilder (Startargument `-HelferTestzustand`); Gegenstück `TestzustandTest.kt`.
final class TestzustandTests: XCTestCase {
    func testDasStartargumentNenntDenZustand() {
        XCTAssertEqual(
            Testzustand(argumente: ["App", "-HelferTestzustand", "angemeldet"]), .angemeldet)
        XCTAssertNil(Testzustand(argumente: ["App", "-HelferTestzustand", "unbekannt"]))
        XCTAssertNil(Testzustand(argumente: ["App", "-HelferTestzustand"]))
        XCTAssertNil(Testzustand(argumente: ["App"]))
        XCTAssertEqual(Testzustand.argument, "-HelferTestzustand")
    }

    func testDieWerteSindDieDerAndroidApp() {
        XCTAssertEqual(
            Testzustand.allCases.map(\.rawValue),
            [
                "willkommen", "heimat", "profil", "zuhause-wartet", "zuhause", "zuhause-leer", "dabei",
                "dabei-geteilt", "anmelden", "wartet", "angemeldet", "raus", "pausiert", "ruht", "beendet",
                "auftraege", "mitteilungen-aus", "auftrag-offen", "auftrag-angenommen", "auftrag-ablehnen",
                "auftrag-erledigen", "auftrag-abgelehnt", "auftrag-erledigt", "auftrag-aufgehoben",
                "schritt-fehler", "frei-gemeldet", "sichtung-zuhause", "sichten-nummer", "sichten-kategorie",
                "sichten-gespeichert", "sichtung-uebersicht", "sichtung-patient", "sichtung-beenden",
                "sichtung-senden", "sichtung-verbunden", "sichtung-vorgemerkt", "sichtung-nicht-zustellbar",
                "sichtung-beim-elw",
                "sichten-lage", "sichten-gefuehrt", "sichten-vorschlag", "sichtung-vorsichtung",
                "sichtung-hubstand", "sichtung-storniert",
                "alarmierung", "alarmierung-hinweis", "alarm", "alarm-beantwortet",
                "alarm-ueber-blatt",
            ])
    }

    func testDieWerteSindEindeutigStartGibtEsNichtMehr() {
        let werte = Testzustand.allCases.map(\.rawValue)
        XCTAssertEqual(werte.count, Set(werte).count)
        XCTAssertNil(Testzustand(rawValue: "start"))
        XCTAssertEqual(Testzustand(rawValue: "willkommen"), .willkommen)
    }
}
