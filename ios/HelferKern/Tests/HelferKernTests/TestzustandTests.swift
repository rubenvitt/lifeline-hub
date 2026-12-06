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

    /// Die Android-App kennt die Sichtungszustände erst mit LLH-2446; bis dahin stehen sie am Ende.
    static let nurIos = [
        "sichtung-zuhause", "sichten-nummer", "sichten-kategorie", "sichten-gespeichert",
        "sichtung-uebersicht", "sichtung-patient", "sichtung-beenden",
    ]

    func testDieWerteSindDieDerAndroidApp() {
        XCTAssertEqual(Array(Testzustand.allCases.map(\.rawValue).suffix(Self.nurIos.count)), Self.nurIos)
        XCTAssertEqual(
            Array(Testzustand.allCases.map(\.rawValue).dropLast(Self.nurIos.count)),
            [
                "willkommen", "heimat", "profil", "zuhause-wartet", "zuhause", "zuhause-leer", "dabei",
                "dabei-geteilt", "anmelden", "wartet", "angemeldet", "raus", "pausiert", "ruht", "beendet",
                "auftraege", "mitteilungen-aus", "auftrag-offen", "auftrag-angenommen", "auftrag-ablehnen",
                "auftrag-erledigen", "auftrag-abgelehnt", "auftrag-erledigt", "auftrag-aufgehoben",
                "schritt-fehler",
            ])
    }

    func testDieWerteSindEindeutigStartGibtEsNichtMehr() {
        let werte = Testzustand.allCases.map(\.rawValue)
        XCTAssertEqual(werte.count, Set(werte).count)
        XCTAssertNil(Testzustand(rawValue: "start"))
        XCTAssertEqual(Testzustand(rawValue: "willkommen"), .willkommen)
    }
}
