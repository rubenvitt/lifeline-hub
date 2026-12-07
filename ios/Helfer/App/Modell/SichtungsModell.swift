import Foundation
import HelferKern
import Observation

/// Sichtung am Handy (LLH-2445, Entwurf LLH-2443 E1–E7, E17): führt nur aus, was der Kern
/// (`Sichtungslage`) entscheidet, und hält die Seiten offen. Erfassen geht ohne Server, ohne
/// Einsatz und ohne Einrichtung; alles liegt verschlüsselt in der `Sichtungsablage`, bis „Sichtung
/// beenden“ oder die Frist es löscht. „An Hub senden“ (LLH-2447, E8, E9, E13–E16) verbindet die
/// Lage mit einem Einsatz und sendet danach jede Änderung von selbst, nur im Vordergrund; den Body
/// und die Folge einer Antwort entscheidet der Kern (`sendeauftrag`, `entscheideSendung`). Im
/// Testzustand ohne Ablage, ohne Ortung und ohne Netz.
@MainActor
@Observable
final class SichtungsModell {
    /// Schritt der Seite „Patient sichten“.
    enum Schritt: Equatable {
        /// PAT-Nummer scannen oder eintippen, oder „Ohne Tasche“.
        case nummer
        /// Kategorie für einen neuen Patienten; `nil` = ohne Tasche.
        case kategorie(nummer: String?)
        /// Gespeichert; der Scanner ist für den nächsten Patienten wieder offen.
        case gespeichert(clientId: String)
    }

    /// Die Sichtungslage; `nil`, bis zum ersten Mal gesichtet wird.
    private(set) var lage: Sichtungslage?
    /// Welche Seite der Sichtung offen ist (eine Vollbild-Hülle über jeder Phase); `nil` = keine.
    enum Ansicht: Equatable { case uebersicht, sichten }
    var ansicht: Ansicht?
    var schritt: Schritt = .nummer
    /// Zählt jede gelesene Nummer: der Scanner beginnt danach neu (er liest je Lauf einen Code).
    private(set) var scanRunde = 0
    /// Geöffnete Patienten der Übersicht (Navigation).
    var pfad: [String] = []
    /// Patient, für den die Kategoriewahl der Nachsichtung offen ist.
    var nachsichtenFuer: String?
    var beendenFragen = false
    var meldung: String?

    // An Hub senden (LLH-2447)

    /// Wohin gesendet werden kann; liefert das `HelferModell`. Heimat nur mit Freischaltung,
    /// Kopplung nur, solange sie besteht.
    struct Hubzugang {
        struct Heimat {
            let server: URL
            let schluessel: String
        }
        struct Kopplung {
            let verbindung: Serververbindung
            let ziel: Kopplungsziel
            /// Die Einsatzleitung hat das Gerät bestätigt (Phase nicht „unbestätigt“).
            let bestaetigt: Bool
        }
        var heimat: Heimat?
        /// Die Heimat hat die Freischaltung entzogen: der Weg mit dem Geräteschlüssel ist zu.
        var heimatEntzogen = false
        var kopplung: Kopplung?
    }

    @ObservationIgnored var zugang: () -> Hubzugang = { Hubzugang() }
    /// Liste „An Hub senden“ offen.
    var zeigtSenden = false
    /// Ziele der Liste; `nil`, bis sie einmal geladen ist.
    private(set) var sendeziele: [Sendeziel]?
    /// Die Liste kam mit einer Heimat (sonst „Kein Ziel“, wenn auch keine Kopplung besteht).
    private(set) var zieleMitHeimat = false
    private(set) var zieleLaden = false
    private(set) var zieleFehler: String?
    /// Rückfrage „An … senden?“ für dieses Ziel.
    var sendenFrage: Sendeziel?
    /// Rückmeldung nach der ersten Antwort einer neuen Verbindung, bis zur nächsten Aktion.
    private(set) var uebergabe: Uebergabeergebnis?
    var nichtMehrSendenFragen = false

    @ObservationIgnored private var plan: Task<Void, Never>?
    @ObservationIgnored private var sendetGerade = false
    @ObservationIgnored private var nochmal = false
    @ObservationIgnored private var wiederholung = Wiederholung()
    @ObservationIgnored private var imVordergrund = true
    /// Die nächste quittierte Antwort ist die erste der neuen Verbindung: sie zeigt `uebergabe`.
    @ObservationIgnored private var ersteAntwort = false

    @ObservationIgnored private let ablage: Sichtungsablage?
    @ObservationIgnored private let fundortdienst: Fundortdienst?
    /// Die Ablage liegt da, ließ sich aber nicht lesen (vor dem ersten Entsperren gestartet):
    /// bis sie gelesen ist, schreibt nichts darüber.
    @ObservationIgnored private var ablageGesperrt = false
    /// Name „gesichtet von“: das Profil am eigenen Handy, am geteilten Gerät keiner.
    @ObservationIgnored var verfasser: () -> String? = { nil }
    @ObservationIgnored var jetzt: () -> Date = Date.init

    init(echt: Bool) {
        if echt {
            ablage = Sichtungsablage.standard
            fundortdienst = Fundortdienst()
            laden()
        } else {
            ablage = nil
            fundortdienst = nil
        }
    }

    /// Liest die Ablage, solange noch keine Lage im Speicher ist: beim Start und bei jeder Rückkehr
    /// in den Vordergrund, denn vor dem ersten Entsperren ist sie nicht lesbar.
    func laden() {
        guard let ablage, lage == nil else { return }
        switch ablage.lesen() {
        case .leer: ablageGesperrt = false
        case .lage(let l):
            ablageGesperrt = false
            lage = l
        case .gesperrt: ablageGesperrt = true
        }
    }

    /// Es gibt gesichtete Patienten (Karte auf Zuhause).
    var hatPatienten: Bool { !(lage?.patienten.isEmpty ?? true) }

    // MARK: Seiten

    func oeffnen() {
        meldung = nil
        ansicht = .uebersicht
    }

    func schliessen() {
        meldung = nil
        uebergabe = nil
        ansicht = nil
    }

    /// „Fertig“ auf „Patient sichten“: zur Übersicht, ohne Patienten zurück.
    func sichtenFertig() {
        meldung = nil
        ansicht = hatPatienten ? .uebersicht : nil
    }

    /// „Patient sichten“: Scanner und Eingabe für die PAT-Nummer.
    func sichtenStarten() {
        meldung = nil
        uebergabe = nil
        schritt = .nummer
        laden()
        if lage == nil {
            var gen = SystemRandomNumberGenerator()
            lage = Sichtungslage(kuerzel: Sichtungslage.zufallsKuerzel(using: &gen), jetzt: jetzt())
        }
        // Die Frage nach der Ortung kommt vor dem ersten Erfassen, nicht mitten in die Wahl.
        fundortdienst?.freigabeAnfragen()
        ansicht = .sichten
    }

    /// Nummer der nächsten Person ohne Tasche, für den Knopf „Ohne Tasche“.
    var naechsteVorlaeufigeNummer: String { lage?.naechsteVorlaeufigeNummer ?? "" }

    /// Gescannt oder eingetippt: neuer Patient → Kategorie; bekannte Nummer → der Patient zur
    /// Nachsichtung; sonst ein Hinweis.
    func nummer(_ text: String) {
        scanRunde += 1
        guard let lage else { return }
        switch lage.ziel(fuer: text) {
        case .neu(let nummer):
            meldung = nil
            schritt = .kategorie(nummer: nummer)
        case .vorhanden(let id):
            meldung = nil
            pfad = [id]
            ansicht = .uebersicht
        case .ungueltig:
            meldung = Anzeige.nummerUngueltig
        }
    }

    func ohneTasche() {
        meldung = nil
        schritt = .kategorie(nummer: nil)
    }

    /// Tipp auf eine Fläche: speichert sofort (E2), der Fundort kommt nach, sobald gemessen.
    func erfasse(_ kategorie: Sichtungskategorie?) {
        guard case .kategorie(let nummer) = schritt, var neu = lage else { return }
        let ergebnis = neu.erfasse(nummer: nummer, kategorie: kategorie, jetzt: jetzt(), von: verfasser())
        switch ergebnis {
        case .abgewiesen(let fehler):
            meldung = Anzeige.meldungSichtung(fehler)
        case .ok(let id):
            lage = neu
            speichern()
            schritt = .gespeichert(clientId: id)
            planeSenden()
            messeFundort(fuer: id)
        }
    }

    func nachsichten(_ id: String, _ kategorie: Sichtungskategorie) {
        guard var neu = lage else { return }
        switch neu.nachsichten(clientId: id, kategorie: kategorie, jetzt: jetzt()) {
        case .abgewiesen(let fehler):
            meldung = Anzeige.meldungSichtung(fehler)
        case .ok:
            lage = neu
            speichern()
            planeSenden()
        }
        nachsichtenFuer = nil
    }

    func notiz(_ id: String, _ text: String) {
        guard var neu = lage else { return }
        neu.setzeNotiz(clientId: id, text: text, jetzt: jetzt())
        guard neu != lage else { return }
        lage = neu
        speichern()
        planeSenden()
    }

    /// „Sichtung beenden“ nach der Rückfrage (E6): alles vom Handy.
    func beenden() {
        plan?.cancel()
        plan = nil
        uebergabe = nil
        zeigtSenden = false
        sendenFrage = nil
        nichtMehrSendenFragen = false
        ablage?.loeschen()
        Sichtungspdf.aufraeumen()
        ablageGesperrt = false
        lage = nil
        pfad = []
        beendenFragen = false
        ansicht = nil
    }

    /// Bei jedem Start und jeder Rückkehr in den Vordergrund: nach der Frist ohne Zutun löschen.
    /// Verbunden mit einem Einsatz gilt das erst nach der vollen Quittung des Hubs (LLH-2447,
    /// `Sichtungslage.isAbgelaufen`).
    func pruefeFrist() {
        laden()
        guard let lage, !lage.patienten.isEmpty, lage.isAbgelaufen(jetzt: jetzt()) else { return }
        beenden()
    }

    // MARK: An Hub senden (LLH-2447)

    /// Verbunden oder vorgemerkt, nicht gelöst: das Menü hat „Nicht mehr senden“, Änderungen gehen
    /// von selbst.
    var isVerbunden: Bool {
        guard let v = lage?.verbindung else { return false }
        return v.stand != .geloest
    }

    /// Knopf „An Hub senden“ (oder „Erneut senden“): Liste auf und Ziele laden.
    func anHubSenden() {
        meldung = nil
        uebergabe = nil
        sendenFrage = nil
        zeigtSenden = true
        Task { await ladeSendeziele() }
    }

    func sendenSchliessen() {
        zeigtSenden = false
        sendenFrage = nil
    }

    /// Die Ziele: der Einsatz der Kopplung ohne Netz, die der Heimat über den Geräteschlüssel. Ein
    /// Fehler lässt die letzte Liste stehen.
    func ladeSendeziele() async {
        guard ablage != nil, !zieleLaden else { return }
        let z = zugang()
        let kopplung = z.kopplung?.ziel
        guard let heimat = z.heimat else {
            sendeziele = Sendeziel.liste(kopplung: kopplung, heimat: nil, heimatZiele: [])
            zieleMitHeimat = false
            zieleFehler = nil
            return
        }
        zieleLaden = true
        defer { zieleLaden = false }
        let rueck = await Serververbindung(server: heimat.server, cookie: nil, schluessel: heimat.schluessel)
            .sendeziele()
        let antwort = entscheideHeimat(status: rueck.status, grund: rueck.grund)
        if antwort == .weiter, let ziele = rueck.dekodiert([Heimatsendeziel].self) {
            sendeziele = Sendeziel.liste(
                kopplung: kopplung, heimat: heimat.server.absoluteString, heimatZiele: ziele)
            zieleMitHeimat = true
            zieleFehler = nil
        } else {
            zieleFehler =
                Anzeige.meldungHeimat(antwort, fehlertext: rueck.fehlertext)
                ?? Anzeige.meldung(status: rueck.status, grund: rueck.grund, fehlertext: rueck.fehlertext)
            if sendeziele == nil {
                sendeziele = Sendeziel.liste(kopplung: kopplung, heimat: nil, heimatZiele: [])
            }
        }
    }

    /// Tipp auf ein Ziel: erst die Rückfrage.
    func waehle(_ ziel: Sendeziel) {
        guard ziel.sendbar else { return }
        sendenFrage = ziel
    }

    /// „Senden“ in der Rückfrage: verbinden, speichern und sofort senden.
    func senden(an ziel: Sendeziel) {
        sendenFrage = nil
        guard var neu = lage else { return }
        let bestaetigt = ziel.weg == .geraet || (zugang().kopplung?.bestaetigt ?? false)
        neu.verbinde(ziel, bestaetigt: bestaetigt, jetzt: jetzt())
        lage = neu
        speichern()
        zeigtSenden = false
        meldung = nil
        ersteAntwort = true
        wiederholung.zuruecksetzen()
        planeSenden(nach: 0)
    }

    /// „Nicht mehr senden“ nach der Rückfrage: löst nur die Verbindung; im Hub bleibt alles.
    func nichtMehrSenden() {
        nichtMehrSendenFragen = false
        loese(.vonHand)
    }

    /// Das `HelferModell` meldet das Ende der Kopplung: ein Weg über sie ist zu.
    func kopplungBeendet() {
        laden()
        guard lage?.verbindung?.weg == .kopplung else { return }
        loese(.kopplungBeendet)
    }

    /// Das `HelferModell` meldet die Bestätigung der Kopplung: was vorgemerkt war, geht jetzt.
    func kopplungBestaetigt() {
        guard let v = lage?.verbindung, v.weg == .kopplung, v.stand == .vorgemerkt else { return }
        planeSenden(nach: 0)
    }

    /// Vordergrund: sofort senden, was offen ist; Hintergrund: nichts planen.
    func vordergrund(_ aktiv: Bool) {
        imVordergrund = aktiv
        if aktiv {
            planeSenden(nach: 0)
        } else {
            plan?.cancel()
            plan = nil
        }
    }

    private func loese(_ grund: Loesegrund) {
        plan?.cancel()
        plan = nil
        uebergabe = nil
        guard var neu = lage else { return }
        neu.loese(grund)
        guard neu != lage else { return }
        lage = neu
        speichern()
    }

    /// Senden in `sekunden` planen; ein neuer Plan ersetzt den alten (Änderungen bündeln). Der
    /// Plan wartet nur; die Anfrage läuft in einer eigenen Aufgabe, die kein neuer Plan abbricht.
    private func planeSenden(nach sekunden: Int = 2) {
        guard ablage != nil, imVordergrund, isVerbunden else { return }
        plan?.cancel()
        plan = Task { [weak self] in
            if sekunden > 0 {
                try? await Task.sleep(for: .seconds(sekunden))
                guard !Task.isCancelled else { return }
            }
            self?.starteSendung()
        }
    }

    /// Eine Sendung zur Zeit; was währenddessen dazukommt, geht gleich danach.
    private func starteSendung() {
        guard !sendetGerade else {
            nochmal = true
            return
        }
        sendetGerade = true
        Task {
            await sende()
            sendetGerade = false
            if nochmal {
                nochmal = false
                planeSenden(nach: 0)
            }
        }
    }

    private func sende() async {
        guard imVordergrund, let auftrag = lage?.sendeauftrag(jetzt: jetzt(), von: verfasser()) else { return }
        let z = zugang()
        let rueck: Rueckmeldung
        switch auftrag.weg {
        case .geraet:
            guard let heimat = z.heimat, Sendeziel.gleicherServer(heimat.server.absoluteString, auftrag.server)
            else {
                if z.heimatEntzogen { loese(.entzogen) }
                return
            }
            rueck = await Serververbindung(server: heimat.server, cookie: nil, schluessel: heimat.schluessel)
                .sendeSichtung(einsatz: auftrag.einsatzId, auftrag)
        case .kopplung:
            // Ohne Kopplung wartet die Sendung; das Ende meldet `kopplungBeendet`.
            guard let kopplung = z.kopplung, kopplung.ziel.einsatzId == auftrag.einsatzId,
                Sendeziel.gleicherServer(kopplung.ziel.server, auftrag.server)
            else { return }
            rueck = await kopplung.verbindung.sendeSichtung(auftrag)
        }
        let folge = entscheideSendung(weg: auftrag.weg, status: rueck.status, grund: rueck.grund)
        let quittungen = folge == .quittiert ? Sendeantwort.dekodiert(rueck.daten)?.patients ?? [] : []
        // Beendet, während die Anfrage lief: nichts mehr anwenden.
        guard var neu = lage else { return }
        neu.nachSendung(auftrag, folge: folge, quittungen: quittungen)
        if neu != lage {
            lage = neu
            speichern()
        }
        switch folge {
        case .quittiert:
            if ersteAntwort {
                ersteAntwort = false
                uebergabe = neu.uebergabeergebnis(quittungen)
            }
            // Was beim Senden schon so war und trotzdem offen blieb, nahm der Hub nicht an:
            // später noch einmal. Was sich währenddessen änderte, geht gleich.
            let unquittiert = neu.offene.contains { p in
                guard let stand = auftrag.staende[p.clientId] else { return false }
                return stand.geaendert == p.geaendert && stand.mitFundort == (p.fundort != nil)
            }
            if unquittiert {
                planeSenden(nach: wiederholung.naechsterAbstandS())
            } else {
                wiederholung.zuruecksetzen()
                if !neu.offene.isEmpty { planeSenden(nach: 0) }
            }
        case .wiederholen:
            planeSenden(nach: wiederholung.naechsterAbstandS())
        case .vorgemerkt:
            break
        case .geloest:
            plan?.cancel()
            plan = nil
            uebergabe = nil
        case .meldung:
            meldung = rueck.fehlertext ?? Anzeige.hubNimmtNicht
        }
    }

    // MARK: Intern

    private func speichern() {
        guard let ablage, let lage else { return }
        if ablageGesperrt { laden() }
        guard !ablageGesperrt else {
            meldung = Anzeige.sichtungNichtGespeichert
            return
        }
        do {
            try ablage.speichern(lage)
        } catch {
            meldung = Anzeige.sichtungNichtGespeichert
        }
    }

    private func messeFundort(fuer id: String) {
        guard let fundortdienst else { return }
        Task {
            guard let ort = await fundortdienst.messen(), var neu = lage else { return }
            neu.setzeFundort(clientId: id, fundort: ort)
            guard neu != lage else { return }
            lage = neu
            speichern()
            planeSenden()
        }
    }

    // MARK: Testzustand

    /// Beispiel-Sichtungslage wie im Canvas der Bildschirme (Nummern erfunden).
    func zeige(_ testzustand: HelferKern.Testzustand) {
        let ende = Date()
        let start = ende.addingTimeInterval(-19 * 60)
        func um(_ minuten: Double) -> Date { start.addingTimeInterval(minuten * 60) }
        var l = Sichtungslage(kuerzel: "S7", jetzt: start)
        var zaehler = 0
        func id() -> String {
            zaehler += 1
            return "beispiel-\(zaehler)"
        }
        let ort = Fundort(lat: 52.3712, lon: 9.7361, genauigkeitM: 6)
        l.erfasse(nummer: nil, kategorie: .sk3, jetzt: um(0), von: "J. Muster", neueId: id)
        l.erfasse(nummer: "12345678", kategorie: .sk2, jetzt: um(0.5), fundort: ort, von: "J. Muster", neueId: id)
        l.erfasse(nummer: "12345655", kategorie: .unverletzt, jetzt: um(2), von: "J. Muster", neueId: id)
        l.erfasse(nummer: "12345671", kategorie: .tot, jetzt: um(4), von: "J. Muster", neueId: id)
        l.erfasse(nummer: "12345688", kategorie: .sk3, jetzt: um(6), von: "J. Muster", neueId: id)
        l.erfasse(nummer: "12345699", kategorie: .sk3, jetzt: um(8), von: "J. Muster", neueId: id)
        l.erfasse(nummer: nil, kategorie: .sk2, jetzt: um(10), von: "J. Muster", neueId: id)
        l.erfasse(nummer: "12345702", kategorie: .sk2, jetzt: um(16), von: "J. Muster", neueId: id)
        let haupt = l.patient(nummer: "12345678")?.clientId ?? ""
        l.setzeNotiz(clientId: haupt, text: "eingeklemmt, Beckenschmerz", jetzt: um(1))
        // An Hub senden (LLH-2447): verbunden, alle quittiert, danach der Hauptpatient nachgesichtet.
        let server = "https://hub.drk-musterstadt.de"
        let bahnhof = Sendeziel(
            weg: .geraet, server: server, einsatzId: 7, stichwort: "MANV Bahnhof", ort: "Bahnhofstraße 1",
            gefuehrtVon: nil, sendbar: true)
        switch testzustand {
        case .sichtungVerbunden, .sichtungNichtZustellbar:
            l.verbinde(bahnhof, bestaetigt: true, jetzt: um(17))
            if let auftrag = l.sendeauftrag(jetzt: um(17), von: "J. Muster") {
                // Zwei kannte der Hub schon, einen gibt es dort mehrfach.
                let ergebnisse = ["new", "matched", "ambiguous", "new", "matched", "new", "new", "new"]
                let quittungen = auftrag.body.patienten.enumerated().map { i, p in
                    Quittungseingang(
                        clientId: p.clientId, registrierNr: String(format: "R-%03ld", i + 1),
                        ergebnis: ergebnisse[i % ergebnisse.count])
                }
                l.nachSendung(auftrag, folge: .quittiert, quittungen: quittungen)
                if testzustand == .sichtungVerbunden { uebergabe = l.uebergabeergebnis(quittungen) }
            }
        case .sichtungVorgemerkt:
            var ueberKopplung = bahnhof
            ueberKopplung.weg = .kopplung
            l.verbinde(ueberKopplung, bestaetigt: false, jetzt: um(17))
        default:
            break
        }
        l.nachsichten(clientId: haupt, kategorie: .sk1, jetzt: um(19), neueId: id)
        if testzustand == .sichtungNichtZustellbar { l.loese(.einsatzWeg) }
        lage = l
        jetzt = { ende }
        switch testzustand {
        case .sichtenNummer:
            ansicht = .sichten
            schritt = .nummer
        case .sichtenKategorie:
            ansicht = .sichten
            schritt = .kategorie(nummer: "12345710")
        case .sichtenGespeichert:
            ansicht = .sichten
            schritt = .gespeichert(clientId: haupt)
        case .sichtungUebersicht:
            ansicht = .uebersicht
        case .sichtungPatient:
            ansicht = .uebersicht
            pfad = [haupt]
        case .sichtungBeenden:
            ansicht = .uebersicht
            beendenFragen = true
        case .sichtungSenden:
            ansicht = .uebersicht
            sendeziele = [
                bahnhof,
                Sendeziel(
                    weg: .geraet, server: server, einsatzId: 9, stichwort: "Brand Lager", ort: nil,
                    gefuehrtVon: "ELW Nord", sendbar: false),
            ]
            zieleMitHeimat = true
            zeigtSenden = true
        case .sichtungVerbunden, .sichtungVorgemerkt, .sichtungNichtZustellbar:
            ansicht = .uebersicht
        default:
            break
        }
    }
}
