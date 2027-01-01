import XCTest

/// Smoke-Test und Bildschirmbilder der Helfer-App im Simulator. Jedes Bild geht als XCTAttachment
/// mit `.keepAlways` ins Ergebnisbündel; `scripts/ios/simulator-pruefung.sh` exportiert es, und
/// `ios-pruefung.yml` lädt es als Artefakt hoch. Die Seiten erreicht der Test über das
/// Startargument `-HelferTestzustand <seite>` (`Testzustand` im HelferKern): Beispieldaten, ohne
/// Netz, Ablage, Schlüsselbund, Ortung und Live-Aktivität.
final class StartTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    // MARK: Einrichten (ADR-0153)

    /// Erster Start: „Los geht's“, darunter „Das ist ein geteiltes Gerät“; dann die Heimat.
    @MainActor
    func testWillkommen() {
        let app = launch("willkommen")
        let los = app.buttons["los-gehts"]
        XCTAssertTrue(los.waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["geteiltes-geraet"].exists)
        bild("helfer-willkommen")
        los.tap()
        XCTAssertTrue(app.buttons["adresse-eingeben"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["org-qr-scannen"].exists)
    }

    @MainActor
    func testHeimat() {
        let app = launch("heimat")
        let adresse = app.buttons["adresse-eingeben"]
        XCTAssertTrue(adresse.waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["org-qr-scannen"].exists)
        XCTAssertTrue(app.buttons["zurueck"].exists)
        bild("helfer-heimat")
        adresse.tap()
        XCTAssertTrue(app.textFields["adresse"].waitForExistence(timeout: 5))
        bild("helfer-adresse-eingeben")
    }

    /// „Wer bist du?“ bei der Ersteinrichtung: Pflicht, ohne Zurück; Qualifikationen aus dem
    /// Katalog mit Suche.
    @MainActor
    func testProfil() {
        let app = launch("profil")
        XCTAssertTrue(app.textFields["profil-name"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.textFields["qualifikationen-suche"].exists)
        XCTAssertTrue(app.textFields["profil-telefon"].exists)
        XCTAssertFalse(app.buttons["zurueck"].exists)
        bild("helfer-profil")
        zeige(app.buttons["speichern"], in: app)
        XCTAssertTrue(app.buttons["speichern"].isHittable)
    }

    // MARK: Zuhause

    @MainActor
    func testZuhauseWartetAufFreischaltung() {
        let app = launch("zuhause-wartet")
        XCTAssertTrue(element(app, "freischaltung").waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "profil").exists)
        XCTAssertFalse(element(app, "einsaetze-leer").exists, "ohne Freischaltung keine Liste")
        XCTAssertTrue(app.buttons["einsatz-qr-scannen"].exists)
        bild("helfer-zuhause-wartet")
    }

    @MainActor
    func testZuhause() {
        let app = launch("zuhause")
        XCTAssertTrue(element(app, "einsatz-1").waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "heimat").exists)
        XCTAssertTrue(element(app, "stand").exists)
        XCTAssertTrue(app.buttons["dabei-1"].exists)
        XCTAssertTrue(app.buttons["dabei-2"].exists)
        XCTAssertTrue(app.staticTexts["ELW gerade nicht erreichbar"].exists)
        XCTAssertTrue(app.buttons["menue"].exists)
        bild("helfer-zuhause")
        zeige(element(app, "nur-vor-ort-3"), in: app)
        XCTAssertFalse(app.buttons["dabei-3"].exists)
    }

    @MainActor
    func testZuhauseOhneEinsaetze() {
        let app = launch("zuhause-leer")
        XCTAssertTrue(element(app, "einsaetze-leer").waitForExistence(timeout: 15))
        bild("helfer-zuhause-leer")
    }

    // MARK: Alarmierung (ADR-0176)

    /// Karte „Alarmierung“ mit eingeschaltetem Schalter und „Probealarm an mich“.
    @MainActor
    func testAlarmierung() {
        let app = launch("alarmierung")
        let karte = element(app, "alarmierung-karte")
        XCTAssertTrue(karte.waitForExistence(timeout: 15))
        zeige(app.buttons["probealarm"], in: app)
        XCTAssertTrue(app.buttons["probealarm"].exists)
        XCTAssertFalse(element(app, "hinweis").exists)
        bild("helfer-alarmierung")
    }

    /// Eingeschaltet, aber ohne Critical Alerts: der Hinweis der Karte.
    @MainActor
    func testAlarmierungHinweis() {
        let app = launch("alarmierung-hinweis")
        XCTAssertTrue(element(app, "alarmierung-karte").waitForExistence(timeout: 15))
        let hinweis = element(app, "hinweis")
        zeige(hinweis, in: app)
        XCTAssertTrue(hinweis.exists)
        bild("helfer-alarmierung-hinweis")
    }

    /// Offener Alarm: Stichwort und die drei Knöpfe; „Komme in …“ bietet 5, 10, 15 und 30 min.
    @MainActor
    func testAlarm() {
        let app = launch("alarm")
        XCTAssertTrue(element(app, "alarm-stichwort").waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["komme"].exists)
        XCTAssertTrue(app.buttons["komme-in"].exists)
        XCTAssertTrue(app.buttons["komme-nicht"].exists)
        XCTAssertFalse(element(app, "deine-antwort").exists)
        bild("helfer-alarm")
        app.buttons["komme-in"].tap()
        XCTAssertTrue(app.buttons["Komme in 10 min"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Komme in 30 min"].exists)
    }

    /// Ein Alarm kommt, während „Ich bin dabei“ offen ist: die Seite liegt über dem Blatt.
    @MainActor
    func testAlarmUeberEinemBlatt() {
        let app = launch("alarm-ueber-blatt")
        XCTAssertTrue(app.buttons["komme"].waitForExistence(timeout: 15))
        bild("helfer-alarm-ueber-blatt")
        app.buttons["alarm-schliessen"].tap()
        XCTAssertFalse(app.buttons["komme"].waitForExistence(timeout: 2))
    }

    /// Beantwortet („Komme in 10 min“) und angemeldet.
    @MainActor
    func testAlarmBeantwortet() {
        let app = launch("alarm-beantwortet")
        XCTAssertTrue(element(app, "deine-antwort").waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "deine-antwort").label.contains("10"))
        XCTAssertTrue(app.buttons["komme"].exists, "die Antwort lässt sich ändern")
        bild("helfer-alarm-beantwortet")
    }

    /// Menü am Zuhause: „Code eingeben“ öffnet Server und Code.
    @MainActor
    func testCodeEingeben() {
        let app = launch("zuhause")
        let menue = app.buttons["menue"]
        XCTAssertTrue(menue.waitForExistence(timeout: 15))
        menue.tap()
        let eintrag = app.buttons["Code eingeben"]
        XCTAssertTrue(eintrag.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Heimat ändern"].exists)
        XCTAssertTrue(app.buttons["Gerätenutzung"].exists)
        bild("helfer-menue")
        eintrag.tap()
        XCTAssertTrue(app.textFields["server"].waitForExistence(timeout: 5))
        bild("helfer-code-eingeben")
    }

    /// Hintergrund und zurück: die Abdeckung für den App-Umschalter (LLH-2208) ist wieder weg, ein
    /// Tippen erreicht die Seite.
    @MainActor
    func testNachDerRueckkehrInDenVordergrundReagiertDieSeite() {
        let app = launch("zuhause")
        let menue = app.buttons["menue"]
        XCTAssertTrue(menue.waitForExistence(timeout: 15))
        XCUIDevice.shared.press(.home)
        // iOS darf die App gleich anhalten: `wait(for: .runningBackground)` verpasst dann den
        // Zwischenschritt und läuft in die Frist. Beide Hintergrundzustände zählen.
        let frist = Date().addingTimeInterval(10)
        while app.state == .runningForeground, Date() < frist {
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        XCTAssertTrue(
            [.runningBackground, .runningBackgroundSuspended].contains(app.state),
            "nach der Home-Taste im Zustand \(app.state.rawValue)"
        )
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        menue.tap()
        XCTAssertTrue(app.buttons["Code eingeben"].waitForExistence(timeout: 5))
    }

    // MARK: Ich bin dabei

    /// Das Blatt mit gespeichertem Profil: ohne Ortung ist das Ziel freiwillig; mit „Mich orten
    /// lassen“ geht „Anmelden“ erst mit einem Ziel.
    @MainActor
    func testDabei() {
        let app = launch("dabei")
        let anmelden = app.buttons["anmelden"]
        XCTAssertTrue(anmelden.waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "profil").exists)
        XCTAssertTrue(app.buttons["ziel-waehlen"].exists)
        XCTAssertTrue(app.buttons["schliessen"].exists)
        XCTAssertTrue(anmelden.isEnabled)
        bild("helfer-dabei")
        let orten = app.buttons["mich-orten"]
        zeige(orten, in: app)
        orten.tap()
        XCTAssertTrue(element(app, "ziel-noetig").waitForExistence(timeout: 5))
        XCTAssertFalse(anmelden.isEnabled)
        bild("helfer-dabei-orten")
    }

    /// Geteiltes Gerät: die Profilfelder stehen leer zur Eingabe.
    @MainActor
    func testDabeiAufEinemGeteiltenGeraet() {
        let app = launch("dabei-geteilt")
        XCTAssertTrue(app.textFields["profil-name"].waitForExistence(timeout: 15))
        XCTAssertFalse(element(app, "profil").exists)
        XCTAssertFalse(app.buttons["anmelden"].isEnabled, "ohne Namen kein Anmelden")
        bild("helfer-dabei-geteilt")
    }

    // MARK: Einsatz-QR und Kopplung

    @MainActor
    func testAnmelden() {
        let app = launch("anmelden")
        XCTAssertTrue(app.buttons["anmelden"].waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "profil").exists)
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
        XCTAssertTrue(app.buttons["raus"].exists)
        bild("helfer-angemeldet")
    }

    /// „Ich bin raus?“ mit „Ich bin raus“ und „Weiter dabei“; bestätigt geht es gleich nach Zuhause.
    @MainActor
    func testIchBinRaus() {
        let app = launch("raus")
        let rueckfrage = app.alerts["Ich bin raus?"]
        XCTAssertTrue(rueckfrage.waitForExistence(timeout: 15))
        XCTAssertTrue(rueckfrage.buttons["Weiter dabei"].exists)
        let raus = rueckfrage.buttons["Ich bin raus"]
        XCTAssertTrue(raus.exists)
        bild("helfer-raus")
        raus.tap()
        XCTAssertTrue(element(app, "heimat").waitForExistence(timeout: 5))
    }

    @MainActor
    func testPausiert() {
        let app = launch("pausiert")
        XCTAssertTrue(app.buttons["fortsetzen"].waitForExistence(timeout: 15))
        bild("helfer-pausiert")
    }

    /// Bestätigt ohne Ortungsgerät und ohne Person: „Angemeldet – Ortung ruht“, nur „Ich bin raus“.
    @MainActor
    func testRuht() {
        let app = launch("ruht")
        XCTAssertTrue(element(app, "zustand").waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["raus"].exists)
        XCTAssertFalse(app.buttons["pausieren"].exists)
        bild("helfer-ruht")
    }

    @MainActor
    func testBeendet() {
        let app = launch("beendet")
        let weiter = app.buttons["weiter"]
        XCTAssertTrue(weiter.waitForExistence(timeout: 15))
        bild("helfer-beendet")
        weiter.tap()
        XCTAssertTrue(element(app, "heimat").waitForExistence(timeout: 5))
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

    /// Größte Schrift (AX3): Willkommen und Zuhause bleiben bedienbar.
    @MainActor
    func testGrosseSchrift() {
        let app = XCUIApplication()
        app.launchArguments += [
            "-HelferTestzustand", "willkommen",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ]
        app.launch()
        let knopf = app.buttons["los-gehts"]
        XCTAssertTrue(knopf.waitForExistence(timeout: 15))
        zeige(knopf, in: app)
        XCTAssertTrue(knopf.isHittable)
        bild("helfer-willkommen-ax3")
        app.terminate()
        let zuhause = XCUIApplication()
        zuhause.launchArguments += [
            "-HelferTestzustand", "zuhause",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ]
        zuhause.launch()
        XCTAssertTrue(element(zuhause, "einsatz-1").waitForExistence(timeout: 15))
        bild("helfer-zuhause-ax3")
    }

    // MARK: Sichtung am Handy (LLH-2445)

    /// Willkommen zeigt „Patient sichten“ ohne Einrichtung (E1); der Knopf öffnet das Sichten.
    @MainActor
    func testSichtenOhneEinrichtung() {
        let app = launch("willkommen")
        let sichten = app.buttons["patient-sichten"]
        XCTAssertTrue(sichten.waitForExistence(timeout: 15))
        sichten.tap()
        XCTAssertTrue(app.textFields["pat-nummer"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["ohne-tasche"].exists)
    }

    @MainActor
    func testSichtungZuhause() {
        hellUndDunkel("sichtung-zuhause", bild: "helfer-sichtung-zuhause") { app in
            XCTAssertTrue(self.element(app, "sichtung-karte").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "zaehler-sk1").exists)
            XCTAssertTrue(app.buttons["patient-sichten"].exists)
        }
    }

    @MainActor
    func testSichtenNummer() {
        hellUndDunkel("sichten-nummer", bild: "helfer-sichten-nummer") { app in
            XCTAssertTrue(app.textFields["pat-nummer"].waitForExistence(timeout: 15))
            XCTAssertTrue(app.buttons["ohne-tasche"].exists)
            XCTAssertTrue(app.buttons["ohne-tasche"].label.contains("S7-003"), "nächste vorläufige Nummer")
        }
    }

    /// Ein Tipp auf die Fläche speichert, danach ist das Sichten für den nächsten Patienten offen.
    @MainActor
    func testSichtenKategorie() {
        let app = hellUndDunkel("sichten-kategorie", bild: "helfer-sichten-kategorie") { app in
            XCTAssertTrue(app.buttons["kategorie-sk1"].waitForExistence(timeout: 15))
            for k in ["sk2", "sk3", "sk4", "tot", "unverletzt"] {
                XCTAssertTrue(app.buttons["kategorie-\(k)"].exists, k)
            }
            XCTAssertTrue(app.buttons["nicht-gesichtet"].exists)
        }
        app.buttons["kategorie-sk1"].tap()
        XCTAssertTrue(self.element(app, "gespeichert").waitForExistence(timeout: 5))
        XCTAssertTrue(app.textFields["pat-nummer"].exists)
    }

    /// Geführte Vorsichtung (LLH-2449): Lagefragen vor dem ersten geführten Patienten.
    @MainActor
    func testSichtenLage() {
        let app = hellUndDunkel("sichten-lage", bild: "helfer-sichten-lage") { app in
            XCTAssertTrue(app.buttons["lagefragen-weiter"].waitForExistence(timeout: 15))
            XCTAssertFalse(app.buttons["kategorie-sk1"].exists)
        }
        app.buttons["lagefragen-weiter"].tap()
        XCTAssertTrue(self.element(app, "vorsichtung-frage").waitForExistence(timeout: 5))
    }

    /// Eine Frage mit „Ja“ und „Nein“; „Ja“ auf die Atemstörung schlägt SK I vor.
    @MainActor
    func testSichtenGefuehrt() {
        let app = hellUndDunkel("sichten-gefuehrt", bild: "helfer-sichten-gefuehrt") { app in
            XCTAssertTrue(self.element(app, "vorsichtung-frage").waitForExistence(timeout: 15))
            XCTAssertTrue(app.buttons["antwort-ja"].exists)
            XCTAssertTrue(app.buttons["antwort-nein"].exists)
            XCTAssertTrue(app.buttons["flaechen"].exists)
        }
        app.buttons["antwort-ja"].tap()
        XCTAssertTrue(self.element(app, "vorschlag").waitForExistence(timeout: 5))
    }

    /// Die Flächen mit dem Vorschlag; ein Tipp darauf speichert ihn.
    @MainActor
    func testSichtenVorschlag() {
        let app = hellUndDunkel("sichten-vorschlag", bild: "helfer-sichten-vorschlag") { app in
            XCTAssertTrue(self.element(app, "vorschlag").waitForExistence(timeout: 15))
            XCTAssertTrue(app.buttons["kategorie-sk1"].isSelected)
        }
        app.buttons["kategorie-sk1"].tap()
        XCTAssertTrue(self.element(app, "gespeichert").waitForExistence(timeout: 5))
    }

    @MainActor
    func testSichtungVorsichtung() {
        hellUndDunkel("sichtung-vorsichtung", bild: "helfer-sichtung-vorsichtung") { app in
            XCTAssertTrue(app.buttons["verfahren-prior-2018"].waitForExistence(timeout: 15))
            XCTAssertTrue(app.buttons["verfahren-mstart-by-2025"].exists)
            XCTAssertTrue(app.buttons["verfahren-tacstart-2018"].exists)
            XCTAssertTrue(app.buttons["verfahren-ohne"].exists)
            XCTAssertTrue(self.element(app, "immer-gefuehrt").exists)
        }
    }

    @MainActor
    func testSichtenGespeichert() {
        hellUndDunkel("sichten-gespeichert", bild: "helfer-sichten-gespeichert") { app in
            XCTAssertTrue(self.element(app, "gespeichert").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "notiz").exists)
            XCTAssertTrue(app.textFields["pat-nummer"].exists)
        }
    }

    @MainActor
    func testSichtungUebersicht() {
        let app = hellUndDunkel("sichtung-uebersicht", bild: "helfer-sichtung-uebersicht") { app in
            XCTAssertTrue(self.element(app, "sichtung-stand").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "patient-12345678").exists)
            XCTAssertTrue(self.element(app, "patient-S7-001").exists)
        }
        self.element(app, "patient-12345678").tap()
        XCTAssertTrue(self.element(app, "patient-nummer").waitForExistence(timeout: 5))
    }

    @MainActor
    func testSichtungPatient() {
        let app = hellUndDunkel("sichtung-patient", bild: "helfer-sichtung-patient") { app in
            XCTAssertTrue(self.element(app, "patient-nummer").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "verlauf").exists)
            XCTAssertTrue(app.buttons["nachsichten"].exists)
        }
        app.buttons["nachsichten"].tap()
        XCTAssertTrue(app.buttons["kategorie-sk2"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["nicht-gesichtet"].exists, "nur beim ersten Erfassen (E17)")
        bild("helfer-sichtung-nachsichten")
    }

    @MainActor
    func testSichtungBeenden() {
        let app = hellUndDunkel("sichtung-beenden", bild: "helfer-sichtung-beenden") { app in
            XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 15))
        }
        // Knöpfe eines Alerts tragen keinen Bezeichner in XCUITest; der Wortlaut ist Anzeige.loeschen.
        app.alerts.firstMatch.buttons["Löschen"].tap()
        XCTAssertTrue(app.buttons["patient-sichten"].waitForExistence(timeout: 5))
        XCTAssertFalse(self.element(app, "sichtung-karte").exists, "alles gelöscht")
    }

    // An Hub senden (LLH-2447)

    @MainActor
    func testSichtungSenden() {
        let app = hellUndDunkel("sichtung-senden", bild: "helfer-sichtung-senden") { app in
            XCTAssertTrue(self.element(app, "ziel-7").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "ziel-9").exists)
        }
        self.element(app, "ziel-7").tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 5))
        bild("helfer-sichtung-senden-frage")
    }

    @MainActor
    func testSichtungVerbunden() {
        let app = hellUndDunkel("sichtung-verbunden", bild: "helfer-sichtung-verbunden") { app in
            XCTAssertTrue(self.element(app, "hub-band").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "uebergabe").exists)
            XCTAssertFalse(app.buttons["an-hub-senden"].exists, "verbunden: Band statt Knopf")
        }
        app.buttons["sichtung-menue"].tap()
        XCTAssertTrue(app.buttons["nicht-mehr-senden"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testSichtungVorgemerkt() {
        hellUndDunkel("sichtung-vorgemerkt", bild: "helfer-sichtung-vorgemerkt") { app in
            XCTAssertTrue(self.element(app, "hub-band").waitForExistence(timeout: 15))
        }
    }

    @MainActor
    func testSichtungBeimElw() {
        hellUndDunkel("sichtung-beim-elw", bild: "helfer-sichtung-beim-elw") { app in
            XCTAssertTrue(self.element(app, "hub-band").waitForExistence(timeout: 15))
        }
    }

    @MainActor
    func testSichtungHubstand() {
        hellUndDunkel("sichtung-hubstand", bild: "helfer-sichtung-hubstand") { app in
            XCTAssertTrue(self.element(app, "hub-band").waitForExistence(timeout: 15))
            XCTAssertTrue(self.element(app, "hub-abgeholt").exists)
        }
    }

    @MainActor
    func testSichtungStorniert() {
        hellUndDunkel("sichtung-storniert", bild: "helfer-sichtung-storniert") { app in
            XCTAssertTrue(self.element(app, "hub-nimmt-nicht").waitForExistence(timeout: 15))
            XCTAssertFalse(app.buttons["nachsichten"].exists)
        }
    }

    @MainActor
    func testSichtungNichtZustellbar() {
        hellUndDunkel("sichtung-nicht-zustellbar", bild: "helfer-sichtung-nicht-zustellbar") { app in
            XCTAssertTrue(self.element(app, "hub-band").waitForExistence(timeout: 15))
            XCTAssertTrue(app.buttons["erneut-senden"].exists)
        }
    }

    /// Startet den Testzustand hell und dunkel, prüft je und nimmt je ein Bild; gibt die zweite
    /// (helle) App zurück, damit der Test weiter bedient.
    @MainActor
    @discardableResult
    private func hellUndDunkel(
        _ testzustand: String, bild name: String, pruefe: (XCUIApplication) -> Void
    ) -> XCUIApplication {
        let dunkel = launch(testzustand, aussehen: "dunkel")
        pruefe(dunkel)
        bild("\(name)-dunkel")
        dunkel.terminate()
        let hell = launch(testzustand, aussehen: "hell")
        pruefe(hell)
        bild(name)
        return hell
    }

    // MARK: Hilfen

    @MainActor
    private func launch(_ testzustand: String, aussehen: String? = nil) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-HelferTestzustand", testzustand]
        // `XCUIDevice.appearance` greift im Simulator der CI nicht; die App setzt es selbst.
        if let aussehen { app.launchArguments += ["-HelferAussehen", aussehen] }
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
