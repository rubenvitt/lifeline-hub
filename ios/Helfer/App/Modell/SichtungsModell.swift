import Foundation
import HelferKern
import Observation

/// Sichtung am Handy (LLH-2445, Entwurf LLH-2443 E1–E7, E17): führt nur aus, was der Kern
/// (`Sichtungslage`) entscheidet, und hält die Seiten offen. Ohne Server, ohne Einsatz und ohne
/// Einrichtung; alles liegt verschlüsselt in der `Sichtungsablage`, bis „Sichtung beenden“ oder die
/// Frist es löscht. Im Testzustand ohne Ablage und ohne Ortung.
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
        }
        nachsichtenFuer = nil
    }

    func notiz(_ id: String, _ text: String) {
        guard var neu = lage else { return }
        neu.setzeNotiz(clientId: id, text: text, jetzt: jetzt())
        guard neu != lage else { return }
        lage = neu
        speichern()
    }

    /// „Sichtung beenden“ nach der Rückfrage (E6): alles vom Handy.
    func beenden() {
        ablage?.loeschen()
        Sichtungspdf.aufraeumen()
        ablageGesperrt = false
        lage = nil
        pfad = []
        beendenFragen = false
        ansicht = nil
    }

    /// Bei jedem Start und jeder Rückkehr in den Vordergrund: nach der Frist ohne Zutun löschen.
    /// Verbunden mit einem Einsatz gilt das erst nach der vollen Quittung des Hubs (LLH-2447).
    func pruefeFrist() {
        laden()
        guard let lage, !lage.patienten.isEmpty, lage.isAbgelaufen(jetzt: jetzt()) else { return }
        beenden()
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
        l.nachsichten(clientId: haupt, kategorie: .sk1, jetzt: um(19), neueId: id)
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
        default:
            break
        }
    }
}
