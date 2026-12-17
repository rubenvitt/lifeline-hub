import Foundation
import HelferKern
import Observation

/// Sichtung am Handy (LLH-2445, Entwurf LLH-2443 E1–E7, E17): führt nur aus, was der Kern
/// (`Sichtungslage`) entscheidet, und hält die Seiten offen. Erfassen geht ohne Server, ohne
/// Einsatz und ohne Einrichtung; alles liegt verschlüsselt in der `Sichtungsablage`, bis „Sichtung
/// beenden“ oder die Frist es löscht. „An Hub senden“ (LLH-2447, E8, E9, E13–E16) verbindet die
/// Lage mit einem Einsatz und sendet danach jede Änderung von selbst, nur im Vordergrund; den Body
/// und die Folge einer Antwort entscheidet der Kern (`sendeauftrag`, `entscheideSendung`). Verbunden
/// holt es den Stand der eigenen Patienten im Hub ab (LLH-2451): beim Öffnen der Übersicht, nach jeder
/// quittierten Sendung und jede Minute, solange die Übersicht offen ist, nur im Vordergrund (Kern:
/// `standauftrag`, `nachStand`). Im Testzustand ohne Ablage, ohne Ortung und ohne Netz.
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

    // Geführte Vorsichtung (LLH-2449)

    /// Verfahren, „Immer geführt“ und Vorgabe der Organisation; liegt in den `UserDefaults`.
    private(set) var vorsichtung = Vorsichtungseinstellung()
    /// Der Gang durch die Fragen des gerade gesichteten Patienten; `nil` = Flächen.
    var gang: Vorsichtungsgang?
    /// Lagefragen dieses Verfahrens vor dem ersten geführten Patienten (E4).
    var lagefragen: Vorsichtungsverfahren?
    /// Blatt „Vorsichtung“ aus dem Menü der Übersicht offen.
    var isVorsichtungOffen = false
    /// Erstes „Geführt“ ohne Verfahren: die Wahl steht an Stelle der Fragen (Standard festlegen).
    private(set) var isFestlegen = false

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
            let isBestaetigt: Bool
        }
        var heimat: Heimat?
        /// Die Freischaltung ist beantragt: der Weg mit dem Geräteschlüssel kommt vielleicht wieder.
        var isHeimatWartet = false
        var kopplung: Kopplung?
        /// Eine Kopplung besteht (auch, solange ihr Einsatz noch nicht bekannt ist).
        var isGekoppelt = false
    }

    @ObservationIgnored var zugang: () -> Hubzugang = { Hubzugang() }
    /// Liste „An Hub senden“ offen.
    var isSendenOffen = false
    /// Ziele der Liste; `nil`, bis sie einmal geladen ist.
    private(set) var sendeziele: [Sendeziel]?
    /// Die Liste kam mit einer Heimat (sonst „Kein Ziel“, wenn auch keine Kopplung besteht).
    private(set) var hasZieleMitHeimat = false
    private(set) var isZieleLaden = false
    private(set) var zieleFehler: String?
    /// Rückfrage „An … senden?“ für dieses Ziel.
    var sendenFrage: Sendeziel?
    /// Rückmeldung nach der ersten Antwort einer neuen Verbindung, bis zur nächsten Aktion.
    private(set) var uebergabe: Uebergabeergebnis?
    var nichtMehrSendenFragen = false

    @ObservationIgnored private var plan: Task<Void, Never>?
    @ObservationIgnored private var isSendungUnterwegs = false
    @ObservationIgnored private var isAbholenUnterwegs = false
    @ObservationIgnored private var isNachsendenNoetig = false
    @ObservationIgnored private var wiederholung = Wiederholung()
    /// Abstand der Nachfrage beim Hub, solange das ELW noch nicht geantwortet hat (202, LLH-2450);
    /// eigener Zähler, kein Fehler.
    @ObservationIgnored private var nachfrage = Wiederholung()
    @ObservationIgnored private var imVordergrund = true
    /// Die nächste quittierte Antwort ist die erste der neuen Verbindung: sie zeigt `uebergabe`.
    @ObservationIgnored private var isErsteAntwortOffen = false
    /// Die Meldung der letzten Sendung; eine quittierte Antwort nimmt sie wieder weg.
    @ObservationIgnored private var sendemeldung: String?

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
            vorsichtung = Self.ladeVorsichtung()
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
        beendeGang()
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
            beginneErstsichtung()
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
        beginneErstsichtung()
    }

    /// Tipp auf eine Fläche: speichert sofort (E2), der Fundort kommt nach, sobald gemessen. War
    /// die Fläche der Vorschlag der geführten Vorsichtung, geht ihr Grund mit (E5).
    func erfasse(_ kategorie: Sichtungskategorie?) {
        guard case .kategorie(let nummer) = schritt, var neu = lage else { return }
        let ergebnis = neu.erfasse(
            nummer: nummer, kategorie: kategorie, jetzt: jetzt(), von: verfasser(), vorschlag: gang?.vorschlag)
        switch ergebnis {
        case .abgewiesen(let fehler):
            meldung = Anzeige.meldungSichtung(fehler)
        case .ok(let id):
            lage = neu
            speichern()
            schritt = .gespeichert(clientId: id)
            beendeGang()
            scheduleSenden()
            messeFundort(fuer: id)
        }
    }

    func nachsichten(_ id: String, _ kategorie: Sichtungskategorie) {
        guard var neu = lage else { return }
        let vorschlag = gang?.vorschlag
        gang = nil
        lagefragen = nil
        switch neu.nachsichten(clientId: id, kategorie: kategorie, jetzt: jetzt(), vorschlag: vorschlag) {
        case .abgewiesen(let fehler):
            meldung = Anzeige.meldungSichtung(fehler)
        case .ok:
            lage = neu
            speichern()
            scheduleSenden()
        }
        nachsichtenFuer = nil
    }

    // MARK: Geführte Vorsichtung (LLH-2449)

    /// Ein Schritt zurück in der Vorsichtung: eine Frage zurück, von der ersten Frage, den
    /// Lagefragen oder dem Festlegen zu den Flächen. `false`, wenn keine Vorsichtung läuft.
    @discardableResult
    func vorsichtungZurueck() -> Bool {
        if lagefragen != nil || isFestlegen {
            beendeGang()
            return true
        }
        guard var g = gang else { return false }
        if g.zurueck() { gang = g } else { gang = nil }
        return true
    }

    /// „‹“ auf „Patient sichten“: in der Vorsichtung einen Schritt zurück; wer mit „Immer geführt“
    /// die Vorsichtung verlässt, kommt zur Nummer, sonst zu den Flächen. Von den Flächen zur Nummer.
    func sichtenZurueck() {
        let lief = gang != nil || lagefragen != nil || isFestlegen
        guard vorsichtungZurueck() else {
            schritt = .nummer
            return
        }
        let laeuft = gang != nil || lagefragen != nil || isFestlegen
        if lief, !laeuft, vorsichtung.beginntGefuehrt { schritt = .nummer }
    }

    /// Mit „Immer geführt“ beginnt die erste Sichtung mit den Fragen (E6: nur die erste).
    private func beginneErstsichtung() {
        beendeGang()
        if vorsichtung.beginntGefuehrt { gefuehrt() }
    }

    /// Knopf „Geführt“: die Fragen des geltenden Verfahrens, vor dem ersten geführten Patienten
    /// die Lagefragen (E4). Ohne Verfahren fragt das Blatt einmal nach (Standard festlegen).
    func gefuehrt() {
        guard let v = vorsichtung.verfahren else {
            if vorsichtung.mussFestlegen { isFestlegen = true }
            return
        }
        if lage?.brauchtLagefragen(v) ?? false {
            lagefragen = v
            gang = nil
        } else {
            gang = Vorsichtungsgang(verfahren: v)
        }
    }

    /// „Weiter“ nach den Lagefragen: gemerkt für diese Sichtungslage, dann die erste Frage.
    func lagefragenGeprueft() {
        guard let v = lagefragen else { return }
        if var neu = lage {
            neu.merkeLagefragen(v)
            lage = neu
            speichern()
        }
        lagefragen = nil
        gang = Vorsichtungsgang(verfahren: v)
    }

    /// Die Flächen stehen da: ohne Vorsichtung oder mit ihrem Vorschlag.
    var zeigtFlaechen: Bool {
        !isFestlegen && lagefragen == nil && (gang == nil || gang?.vorschlag != nil)
    }

    /// „Flächen“: die Abkürzung aus den Fragen zur Flächenwahl ohne Vorschlag.
    func zuDenFlaechen() {
        beendeGang()
    }

    func antworte(_ ja: Bool) {
        guard var g = gang else { return }
        if ja { g.ja() } else { g.nein() }
        gang = g
    }

    /// „Erledigt, weiter“ nach einer Maßnahme.
    func massnahmeErledigt() {
        guard var g = gang else { return }
        g.weiter()
        gang = g
    }

    private func beendeGang() {
        gang = nil
        lagefragen = nil
        isFestlegen = false
    }

    /// Eigene Wahl (Blatt oder Festlegen); beim Festlegen beginnen danach gleich die Fragen.
    func waehleVerfahren(_ kennung: String) {
        guard !vorsichtung.isGesperrt else { return }
        vorsichtung.eigenes = kennung
        sichereVorsichtung()
        if isFestlegen {
            isFestlegen = false
            gefuehrt()
        }
    }

    func setzeImmerGefuehrt(_ an: Bool) {
        vorsichtung.immerGefuehrt = an
        sichereVorsichtung()
    }

    /// Vorgabe der Organisation aus `GET /api/helper-devices/me`; bleibt, bis die Heimat sie ändert.
    func setzeVorgabe(_ kennung: String?) {
        guard vorsichtung.vorgabe != kennung else { return }
        vorsichtung.vorgabe = kennung
        sichereVorsichtung()
    }

    private static let vorsichtungSchluessel = "vorsichtung"

    private static func ladeVorsichtung() -> Vorsichtungseinstellung {
        guard let daten = UserDefaults.standard.data(forKey: vorsichtungSchluessel),
            let e = try? JSONDecoder().decode(Vorsichtungseinstellung.self, from: daten)
        else { return Vorsichtungseinstellung() }
        return e
    }

    /// Kein Geheimnis: Verfahren und Schalter liegen in den `UserDefaults`, nicht in der Ablage.
    private func sichereVorsichtung() {
        guard ablage != nil, let daten = try? JSONEncoder().encode(vorsichtung) else { return }
        UserDefaults.standard.set(daten, forKey: Self.vorsichtungSchluessel)
    }

    func notiz(_ id: String, _ text: String) {
        guard var neu = lage else { return }
        neu.setzeNotiz(clientId: id, text: text, jetzt: jetzt())
        guard neu != lage else { return }
        lage = neu
        speichern()
        scheduleSenden()
    }

    /// „Sichtung beenden“ nach der Rückfrage (E6): alles vom Handy.
    func beenden() {
        plan?.cancel()
        plan = nil
        uebergabe = nil
        isSendenOffen = false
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
        isSendenOffen = true
        Task { await loadSendeziele() }
    }

    func sendenSchliessen() {
        isSendenOffen = false
        sendenFrage = nil
    }

    /// Die Ziele: der Einsatz der Kopplung ohne Netz, die der Heimat über den Geräteschlüssel. Ein
    /// Fehler lässt die letzte Liste stehen.
    func loadSendeziele() async {
        guard ablage != nil, !isZieleLaden else { return }
        let z = zugang()
        let kopplung = z.kopplung?.ziel
        guard let heimat = z.heimat else {
            sendeziele = Sendeziel.liste(kopplung: kopplung, heimat: nil, heimatZiele: [])
            hasZieleMitHeimat = false
            zieleFehler = nil
            return
        }
        isZieleLaden = true
        defer { isZieleLaden = false }
        let rueck = await Serververbindung(server: heimat.server, cookie: nil, schluessel: heimat.schluessel)
            .sendeziele()
        let antwort = entscheideHeimat(status: rueck.status, grund: rueck.grund)
        if antwort == .weiter, let ziele = rueck.dekodiert([Heimatsendeziel].self) {
            sendeziele = Sendeziel.liste(
                kopplung: kopplung, heimat: heimat.server.absoluteString, heimatZiele: ziele)
            hasZieleMitHeimat = true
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
        let bestaetigt = ziel.weg == .geraet || (zugang().kopplung?.isBestaetigt ?? false)
        neu.verbinde(ziel, bestaetigt: bestaetigt, jetzt: jetzt())
        lage = neu
        speichern()
        isSendenOffen = false
        meldung = nil
        isErsteAntwortOffen = true
        wiederholung.zuruecksetzen()
        scheduleSenden(nach: 0)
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
        scheduleSenden(nach: 0)
    }

    /// Vordergrund: sofort senden, was offen ist, und bei offener Übersicht den Stand abholen;
    /// Hintergrund: nichts planen.
    func vordergrund(_ aktiv: Bool) {
        imVordergrund = aktiv
        if aktiv {
            scheduleSenden(nach: 0)
            if ansicht == .uebersicht { Task { await holeStand() } }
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
    private func scheduleSenden(nach sekunden: Int = 2) {
        guard ablage != nil, imVordergrund, isVerbunden else { return }
        plan?.cancel()
        plan = Task { [weak self] in
            if sekunden > 0 {
                try? await Task.sleep(for: .seconds(sekunden))
                guard !Task.isCancelled else { return }
            }
            self?.startSendung()
        }
    }

    /// Eine Sendung zur Zeit; was währenddessen dazukommt, geht gleich danach.
    private func startSendung() {
        guard !isSendungUnterwegs else {
            isNachsendenNoetig = true
            return
        }
        isSendungUnterwegs = true
        Task {
            await sende()
            isSendungUnterwegs = false
            if isNachsendenNoetig {
                isNachsendenNoetig = false
                scheduleSenden(nach: 0)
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
                // Kein Weg mehr mit dem Geräteschlüssel (entzogen, zurückgesetzt, andere Heimat):
                // lösen, sonst hielte die offene Verbindung die Frist für immer an.
                if !z.isHeimatWartet { loese(.entzogen) }
                return
            }
            rueck = await Serververbindung(server: heimat.server, cookie: nil, schluessel: heimat.schluessel)
                .sendeSichtung(einsatz: auftrag.einsatzId, auftrag)
        case .kopplung:
            guard let kopplung = z.kopplung, kopplung.ziel.einsatzId == auftrag.einsatzId,
                Sendeziel.gleicherServer(kopplung.ziel.server, auftrag.server)
            else {
                // Gekoppelt, aber der Einsatz ist noch nicht bekannt: warten. Keine oder eine
                // andere Kopplung: der Weg ist zu.
                if !z.isGekoppelt || z.kopplung != nil { loese(.kopplungBeendet) }
                return
            }
            rueck = await kopplung.verbindung.sendeSichtung(auftrag)
        }
        var folge = entscheideSendung(weg: auftrag.weg, status: rueck.status, grund: rueck.grund)
        var quittungen: [Quittungseingang] = []
        if folge == .quittiert {
            if let antwort = Sendeantwort.dekodiert(rueck.daten) {
                quittungen = antwort.patients
            } else {
                // 2xx ohne lesbare Antwort: nichts quittiert, eine Meldung statt einer Schleife.
                folge = .meldung
            }
        }
        // Beendet, während die Anfrage lief: nichts mehr anwenden.
        guard var neu = lage else { return }
        let gilt = neu.verbindung.map {
            $0.weg == auftrag.weg && $0.einsatzId == auftrag.einsatzId
                && Sendeziel.gleicherServer($0.server, auftrag.server)
        } ?? false
        neu.nachSendung(auftrag, folge: folge, quittungen: quittungen)
        if neu != lage {
            lage = neu
            speichern()
        }
        // Die Antwort einer früheren Verbindung wirkt nicht auf die neue.
        guard gilt else { return }
        switch folge {
        case .quittiert:
            if let sendemeldung, meldung == sendemeldung { meldung = nil }
            sendemeldung = nil
            nachfrage.zuruecksetzen()
            // Was der Hub jetzt hat, gleich wieder abholen (Storno, fremde Sichtung).
            Task { await holeStand() }
            if isErsteAntwortOffen {
                isErsteAntwortOffen = false
                uebergabe = neu.uebergabeergebnis(quittungen)
            }
            // Was beim Senden schon so war und trotzdem offen blieb, nahm der Hub nicht an:
            // später noch einmal. Was sich währenddessen änderte, geht gleich.
            let unquittiert = neu.offene.contains { p in
                guard let stand = auftrag.staende[p.clientId] else { return false }
                return stand.geaendert == p.geaendert && stand.mitFundort == (p.fundort != nil)
            }
            if unquittiert {
                scheduleSenden(nach: wiederholung.naechsterAbstandS())
            } else {
                wiederholung.zuruecksetzen()
                if !neu.offene.isEmpty { scheduleSenden(nach: 0) }
            }
        case .vermittelt:
            // Beim ELW (LLH-2450): dieselben Patienten wieder senden, bis seine Quittung da ist.
            if let sendemeldung, meldung == sendemeldung { meldung = nil }
            sendemeldung = nil
            wiederholung.zuruecksetzen()
            scheduleSenden(nach: nachfrage.naechsterAbstandS())
        case .wiederholen:
            scheduleSenden(nach: wiederholung.naechsterAbstandS())
        case .vorgemerkt:
            break
        case .geloest:
            plan?.cancel()
            plan = nil
            uebergabe = nil
        case .meldung:
            // Der Satz des Servers kann Kennungen der Patienten nennen; die App sagt es allgemein.
            sendemeldung = Anzeige.hubNimmtNicht
            meldung = Anzeige.hubNimmtNicht
        }
    }

    // MARK: Stand vom Hub (LLH-2451)

    /// Solange die Übersicht offen ist (`.task` der Seite): sofort, dann jede Minute abholen. Endet
    /// mit der Seite.
    func holeStandSolangeOffen() async {
        while !Task.isCancelled {
            await holeStand()
            try? await Task.sleep(for: .seconds(60))
        }
    }

    /// Holt den Stand der quittierten Patienten ab, nur verbunden und im Vordergrund (R6). Eine
    /// Antwort, die die Verbindung löst, löst sie wie beim Senden; sonst bleibt der letzte Stand still
    /// stehen, ohne Meldung.
    func holeStand() async {
        guard ablage != nil, imVordergrund, !isAbholenUnterwegs, let auftrag = lage?.standauftrag() else { return }
        let z = zugang()
        let rueck: Rueckmeldung
        switch auftrag.weg {
        case .geraet:
            // Ohne Weg mit dem Geräteschlüssel löst das Senden die Verbindung; hier nichts.
            guard let heimat = z.heimat, Sendeziel.gleicherServer(heimat.server.absoluteString, auftrag.server)
            else { return }
            isAbholenUnterwegs = true
            rueck = await Serververbindung(server: heimat.server, cookie: nil, schluessel: heimat.schluessel)
                .holeSichtungsstand(einsatz: auftrag.einsatzId, auftrag)
        case .kopplung:
            guard let kopplung = z.kopplung, kopplung.ziel.einsatzId == auftrag.einsatzId,
                Sendeziel.gleicherServer(kopplung.ziel.server, auftrag.server)
            else { return }
            isAbholenUnterwegs = true
            rueck = await kopplung.verbindung.holeSichtungsstand(auftrag)
        }
        isAbholenUnterwegs = false
        let folge = entscheideSendung(weg: auftrag.weg, status: rueck.status, grund: rueck.grund)
        let antwort = folge == .quittiert ? Standantwort.dekodiert(rueck.daten) : nil
        // Beendet, während die Anfrage lief: nichts mehr anwenden.
        guard var neu = lage else { return }
        neu.nachStand(auftrag, folge: folge, antwort: antwort, jetzt: jetzt())
        guard neu != lage else { return }
        lage = neu
        speichern()
        if case .geloest = folge {
            plan?.cancel()
            plan = nil
            uebergabe = nil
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
            scheduleSenden()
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
        case .sichtungVerbunden, .sichtungNichtZustellbar, .sichtungHubstand, .sichtungStorniert:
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
        case .sichtungBeimElw:
            // Der Hub hat angenommen und reicht an das ELW weiter (LLH-2450); die Antwort fehlt noch.
            var lager = bahnhof
            lager.einsatzId = 9
            lager.stichwort = "Brand Lager"
            lager.ort = nil
            lager.gefuehrtVon = "ELW Nord"
            lager.vermittelt = true
            l.verbinde(lager, bestaetigt: true, jetzt: um(17))
            if let auftrag = l.sendeauftrag(jetzt: um(17), von: "J. Muster") {
                l.nachSendung(auftrag, folge: .vermittelt, quittungen: [])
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
        // Rückkanal vom Hub (LLH-2451): an der Ablage nachgesichtet, abtransportiert, storniert.
        if testzustand == .sichtungHubstand || testzustand == .sichtungStorniert, let auftrag = l.standauftrag() {
            let eintraege = l.patienten.compactMap { p -> Standeingang? in
                guard let q = p.quittung else { return nil }
                let erste = p.sichtungen.first
                func eintrag(
                    _ k: Sichtungskategorie?, um zeit: Date?, eigene: Bool = true, storniert: Bool = false,
                    verbleib: Hubverbleib = .vorOrt
                ) -> Standeingang {
                    Standeingang(
                        clientId: p.clientId, registrierNr: q.registrierNr, kategorie: k?.rawValue, gesichtet: zeit,
                        eigene: eigene, storniert: storniert, verbleib: verbleib.rawValue,
                        nimmtSichtung: !storniert && verbleib == .vorOrt)
                }
                switch p.nummer {
                case "12345655": return eintrag(.sk2, um: um(18), eigene: false)
                case "12345688": return eintrag(.sk3, um: erste?.zeitpunkt, verbleib: .abtransportiert)
                case "12345699": return eintrag(.sk3, um: erste?.zeitpunkt, storniert: true)
                default: return eintrag(erste?.kategorie, um: erste?.zeitpunkt)
                }
            }
            l.nachStand(
                auftrag, folge: .quittiert, antwort: Standantwort(serverZeit: um(19), patienten: eintraege),
                jetzt: um(19))
        }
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
                // Zwei Einsätze, die ein ELW führt; der Hub reicht weiter (LLH-2450).
                Sendeziel(
                    weg: .geraet, server: server, einsatzId: 9, stichwort: "Brand Lager", ort: nil,
                    gefuehrtVon: "ELW Nord", sendbar: true, vermittelt: true),
                Sendeziel(
                    weg: .geraet, server: server, einsatzId: 11, stichwort: "Unwetter Süd", ort: "Am Deich",
                    gefuehrtVon: "ELW Süd", sendbar: true, vermittelt: true, erreichbar: false),
            ]
            hasZieleMitHeimat = true
            isSendenOffen = true
        case .sichtungVerbunden, .sichtungVorgemerkt, .sichtungNichtZustellbar, .sichtungHubstand, .sichtungBeimElw:
            ansicht = .uebersicht
        case .sichtungStorniert:
            ansicht = .uebersicht
            pfad = [l.patienten.first { $0.nummer == "12345699" }?.clientId ?? haupt]
        case .sichtenLage, .sichtenGefuehrt, .sichtenVorschlag:
            // PRIOR als eigene Wahl; die Blutung ist gestoppt, dann „Atemstörung?“ (B).
            let prior = Vorsichtungsverfahren.mit(kennung: "prior-2018")
            vorsichtung.eigenes = prior?.kennung
            ansicht = .sichten
            schritt = .kategorie(nummer: "12345710")
            if testzustand == .sichtenLage {
                lagefragen = prior
            } else if let prior {
                var g = Vorsichtungsgang(verfahren: prior)
                g.ja()
                g.weiter()
                g.nein()
                if testzustand == .sichtenVorschlag { g.ja() }
                gang = g
            }
        case .sichtungVorsichtung:
            vorsichtung.eigenes = "prior-2018"
            vorsichtung.immerGefuehrt = true
            ansicht = .uebersicht
            isVorsichtungOffen = true
        default:
            break
        }
    }
}
