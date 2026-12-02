import XCTest

/// Smoke-Test und Bildschirmbilder der Helfer-App im Simulator. Jedes Bild geht als XCTAttachment
/// mit `.keepAlways` ins Ergebnisbündel; `scripts/ios/simulator-pruefung.sh` exportiert es, und
/// `ios-pruefung.yml` lädt es als Artefakt hoch. Die Seiten erreicht der Test über das
/// Startargument `-HelferTestzustand <seite>` (`Testzustand` in HelferModell.swift): Beispieldaten,
/// ohne Netz, Schlüsselbund, Ortung und Live-Aktivität.
final class StartTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    /// Erster Start: „QR-Code scannen“, darunter „Code eingeben“.
    @MainActor
    func testStartZeigtQRCodeScannen() {
        let app = launch("start")
        XCTAssertTrue(app.buttons["scannen"].waitForExistence(timeout: 15))
        XCTAssertTrue(
            app.buttons.matching(NSPredicate(format: "label == %@", "QR-Code scannen")).firstMatch
                .exists)
        XCTAssertTrue(app.buttons["code-eingeben"].exists)
        bild("helfer-start")
    }

    @MainActor
    func testCodeEingeben() {
        let app = launch("start")
        let knopf = app.buttons["code-eingeben"]
        XCTAssertTrue(knopf.waitForExistence(timeout: 15))
        knopf.tap()
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 5))
        bild("helfer-code-eingeben")
    }

    /// Hintergrund und zurück: die Abdeckung für den App-Umschalter (LLH-2208) ist wieder weg, ein
    /// Tippen erreicht die Seite.
    @MainActor
    func testNachDerRueckkehrInDenVordergrundReagiertDieSeite() {
        let app = launch("start")
        let knopf = app.buttons["code-eingeben"]
        XCTAssertTrue(knopf.waitForExistence(timeout: 15))
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(app.wait(for: .runningBackground, timeout: 10))
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        knopf.tap()
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testAnmelden() {
        let app = launch("anmelden")
        XCTAssertTrue(app.buttons["anmelden"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["einwilligung"].exists)
        bild("helfer-anmelden")
    }

    @MainActor
    func testWartet() {
        let app = launch("wartet")
        XCTAssertTrue(element(app, "zustand").waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["abbrechen"].exists)
        bild("helfer-wartet")
    }

    @MainActor
    func testAngemeldet() {
        let app = launch("angemeldet")
        XCTAssertTrue(app.buttons["pausieren"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["abmelden"].exists)
        bild("helfer-angemeldet")
    }

    @MainActor
    func testPausiert() {
        let app = launch("pausiert")
        XCTAssertTrue(app.buttons["fortsetzen"].waitForExistence(timeout: 15))
        bild("helfer-pausiert")
    }

    /// Bestätigt ohne Ortungsgerät und ohne Person: „Angemeldet – Ortung ruht“, nur „Abmelden“.
    @MainActor
    func testRuht() {
        let app = launch("ruht")
        XCTAssertTrue(element(app, "zustand").waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["abmelden"].exists)
        XCTAssertFalse(app.buttons["pausieren"].exists)
        bild("helfer-ruht")
    }

    @MainActor
    func testBeendet() {
        let app = launch("beendet")
        XCTAssertTrue(app.buttons["neu-anmelden"].waitForExistence(timeout: 15))
        bild("helfer-beendet")
    }

    // MARK: Aufträge (ADR-0111)

    @MainActor
    func testAngemeldetOhneAuftraege() {
        let app = launch("angemeldet")
        XCTAssertTrue(element(app, "auftraege-leer").waitForExistence(timeout: 15))
        XCTAssertTrue(
            app.staticTexts["Keine Aufträge. Neue Aufträge kommen als Mitteilung."].exists)
        bild("helfer-angemeldet-ohne-auftraege")
    }

    @MainActor
    func testAngemeldetMitAuftraegen() {
        let app = launch("auftraege")
        XCTAssertTrue(app.buttons["auftrag-7"].waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "auftraege-offen").exists)
        bild("helfer-angemeldet-mit-auftraegen")
    }

    @MainActor
    func testMitteilungenAus() {
        let app = launch("mitteilungen-aus")
        XCTAssertTrue(element(app, "mitteilungen-aus").waitForExistence(timeout: 15))
        XCTAssertTrue(
            app.staticTexts["Mitteilungen aus — du bekommst Aufträge nur bei offener App"].exists)
        bild("helfer-mitteilungen-aus")
    }

    /// Neu mit allen Angaben (LLH-2154): oben die Angaben, unten „Annehmen“ und „Ablehnen“;
    /// Annehmen geht mit einem Tipp, danach steht „Erledigt“.
    @MainActor
    func testAuftragOffen() {
        let app = launch("auftrag-offen")
        XCTAssertTrue(element(app, "angabe-lage").waitForExistence(timeout: 15))
        for art in ["absicht", "ort", "weg", "zeit", "mittel", "verbindung", "sicherheit", "frist"] {
            XCTAssertTrue(element(app, "angabe-\(art)").exists, art)
        }
        bild("helfer-auftrag-angaben")
        let annehmen = app.buttons["annehmen-101"]
        XCTAssertTrue(annehmen.exists)
        XCTAssertTrue(app.buttons["ablehnen-101"].exists)
        zeige(annehmen, in: app)
        bild("helfer-auftrag-neu")
        annehmen.tap()
        XCTAssertTrue(app.buttons["erledigt-101"].waitForExistence(timeout: 5))
        XCTAssertTrue(element(app, "stand-101").exists)
        XCTAssertFalse(app.buttons["annehmen-101"].exists)
        bild("helfer-auftrag-angenommen-selbst")
    }

    @MainActor
    func testAuftragAngenommen() {
        let app = launch("auftrag-angenommen")
        XCTAssertTrue(app.buttons["erledigt-103"].waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "stand-103").exists)
        XCTAssertFalse(app.buttons["ablehnen-103"].exists)
        bild("helfer-auftrag-angenommen")
    }

    /// Rückfrage „Auftrag ablehnen?“ mit dem Feld „Grund“; bestätigt steht der Grund am Stand.
    @MainActor
    func testAuftragAblehnen() {
        let app = launch("auftrag-ablehnen")
        let rueckfrage = app.alerts["Auftrag ablehnen?"]
        XCTAssertTrue(rueckfrage.waitForExistence(timeout: 15))
        XCTAssertTrue(rueckfrage.buttons["Ablehnen"].exists)
        XCTAssertTrue(rueckfrage.buttons["Abbrechen"].exists)
        let feld = rueckfrage.textFields.firstMatch
        XCTAssertTrue(feld.exists)
        bild("helfer-auftrag-ablehnen")
        feld.tap()
        feld.typeText("Kein Material")
        rueckfrage.buttons["Ablehnen"].tap()
        XCTAssertTrue(element(app, "grund-101").waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["annehmen-101"].exists)
    }

    @MainActor
    func testAuftragErledigen() {
        let app = launch("auftrag-erledigen")
        let rueckfrage = app.alerts["Auftrag erledigt?"]
        XCTAssertTrue(rueckfrage.waitForExistence(timeout: 15))
        XCTAssertTrue(rueckfrage.buttons["Erledigt"].exists)
        bild("helfer-auftrag-erledigen")
        rueckfrage.buttons["Abbrechen"].tap()
        XCTAssertTrue(app.buttons["erledigt-103"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testAuftragAbgelehnt() {
        let app = launch("auftrag-abgelehnt")
        XCTAssertTrue(element(app, "grund-97").waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "stand-97").exists)
        XCTAssertFalse(app.buttons["annehmen-97"].exists)
        bild("helfer-auftrag-abgelehnt")
    }

    @MainActor
    func testAuftragErledigt() {
        let app = launch("auftrag-erledigt")
        XCTAssertTrue(element(app, "stand-99").waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["erledigt-99"].exists)
        bild("helfer-auftrag-erledigt")
    }

    @MainActor
    func testAuftragAufgehoben() {
        let app = launch("auftrag-aufgehoben")
        XCTAssertTrue(element(app, "stand-98").waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["annehmen-98"].exists)
        bild("helfer-auftrag-aufgehoben")
    }

    @MainActor
    func testSchrittFehlgeschlagen() {
        let app = launch("schritt-fehler")
        let fehler = element(app, "schritt-fehler")
        XCTAssertTrue(fehler.waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["Bitte über Funk bestätigen"].exists)
        zeige(app.buttons["annehmen-101"], in: app)
        bild("helfer-schritt-fehlgeschlagen")
    }

    /// Größte Schrift (AX3): der Start bleibt bedienbar.
    @MainActor
    func testStartMitGrosserSchrift() {
        let app = XCUIApplication()
        app.launchArguments += [
            "-HelferTestzustand", "start",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ]
        app.launch()
        let knopf = app.buttons["scannen"]
        XCTAssertTrue(knopf.waitForExistence(timeout: 15))
        bild("helfer-start-ax3")
    }

    // MARK: Hilfen

    @MainActor
    private func launch(_ testzustand: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-HelferTestzustand", testzustand]
        app.launch()
        return app
    }

    @MainActor
    private func element(_ app: XCUIApplication, _ kennung: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: kennung).firstMatch
    }

    /// Wischt nach oben, bis `ziel` im Bild ist (lange Seiten mit allen Angaben).
    @MainActor
    private func zeige(_ ziel: XCUIElement, in app: XCUIApplication) {
        var versuche = 0
        while !ziel.isHittable, versuche < 6 {
            app.swipeUp()
            versuche += 1
        }
    }

    @MainActor
    private func bild(_ name: String) {
        let anhang = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        anhang.name = name
        anhang.lifetime = .keepAlways
        add(anhang)
    }
}
