import Foundation
import HelferKern
import Observation
import UIKit

/// Verbindung zum Server, wie die Seite „Angemeldet“ sie zeigt.
enum Verbindungsstand: Equatable, Sendable {
    /// Noch keine Antwort auf eine Sendung.
    case unbekannt
    /// Die letzte Sendung kam an.
    case verbunden
    /// Kein Netz oder der Server antwortet nicht; nächster Versuch zur genannten Zeit.
    case wiederholt(Date)
}

/// Eingabe des Profils (Seite „Profil“, Felder im Blatt „Ich bin dabei“ und auf „Anmelden“ eines
/// geteilten Geräts); geprüft wird erst beim Speichern bzw. Anmelden (`Profil.pruefe()` im Kern).
struct Profilentwurf: Equatable, Sendable {
    var name = ""
    var qualifikationen: [String] = []
    var telefon = ""

    init() {}

    init(_ profil: Profil?) {
        name = profil?.name ?? ""
        qualifikationen = profil?.qualifikationen ?? []
        telefon = profil?.telefon ?? ""
    }

    /// Ungeprüft; ein leeres Telefon fällt erst mit `pruefe()` weg.
    var profil: Profil { Profil(name: name, qualifikationen: qualifikationen, telefon: telefon) }
}

/// Eine offene Rückfrage (Ablehnen, Erledigt) an einer eigenen Empfängerzeile.
struct OffeneRueckfrage: Equatable, Sendable {
    let auftragId: Int64
    let empfaengerId: Int64
    let schritt: Zeilenschritt
}

/// Das Modell der Helfer-App: hält die eine `Anmeldung` (Zustandsautomat im Kern) und führt ihre
/// Wirkungen aus: Server, Heimat (ADR-0153), Schlüsselbund, Profil, Ortung, Live-Aktivität. Welche
/// Phase gilt, entscheidet allein `Anmeldung.verarbeite`; die Seiten zeigen nur `phase`.
@MainActor
@Observable
final class HelferModell {
    enum Umgebung: Sendable {
        /// Mit Netz, Schlüsselbund, Ortung und Live-Aktivität.
        case echt
        /// Ohne Systemdienste: Tests und Testzustand.
        case test
    }

    let umgebung: Umgebung

    /// Sichtung am Handy (LLH-2445): unabhängig von Phase, Heimat und Kopplung.
    let sichtung: SichtungsModell

    private(set) var anmeldung = HelferKern.Anmeldung()
    var phase: Phase { anmeldung.phase }

    // MARK: Heimat und Profil (ADR-0153)

    /// Herkunft der Heimat (`https://host[:port]/`); ohne ist die App nicht eingerichtet.
    private(set) var heimat: URL?
    private(set) var nutzung: Nutzung = .eigen
    private(set) var freischaltung: Freischaltung = .keine
    /// Zeitpunkt des Antrags für das Band „Wartet auf Freischaltung …“.
    private(set) var beantragtAm: Date?
    /// Name der Organisation aus `GET /api/helper-devices/me`.
    private(set) var orgName: String?
    /// Nur bei Nutzung `eigen`; liegt nur auf dem Handy (`Profilablage`).
    private(set) var profil: Profil?
    /// Katalog der Qualifikationen der Organisation; leer ohne Freischaltung (dann Freitext).
    private(set) var katalog: [Qualifikation] = []
    /// „Laufende Einsätze“ mit dem Zeitpunkt der letzten gelungenen Abfrage („Stand HH:mm“); bei
    /// einem Fehler bleibt die alte Liste stehen.
    private(set) var einsaetze: [HeimatEinsatz] = []
    private(set) var einsaetzeStand: Date?
    private(set) var einsaetzeFehler: String?
    private(set) var einsaetzeLaden = false
    /// Profilfelder zur Eingabe (geteiltes Gerät oder noch ohne Profil); vergessen mit dem Ende
    /// der Kopplung und bei jedem neuen „Ich bin dabei“.
    var entwurf = Profilentwurf()
    /// Das Feld, das die letzte Prüfung des Profils abwies (`meldung` trägt den Satz).
    private(set) var profilfehler: Profilfeld?
    /// Ziele des Einsatzes im Blatt „Ich bin dabei“.
    private(set) var dabeiZiele: Zielliste?
    /// „Mich orten lassen“ im Blatt „Ich bin dabei“ und auf „Anmelden“.
    var michOrten = false
    /// Rückfrage „Ich bin raus?“ offen.
    var rausFragen = false
    /// Name, mit dem die laufende Kopplung angemeldet ist.
    private(set) var anmeldename = ""

    /// Geräteschlüssel der Heimat; nie loggen, nie anzeigen.
    @ObservationIgnored private var geraeteschluessel: String?
    /// Die laufende Kopplung kam über die Heimat („Ich bin dabei“ oder Alarm, nicht per
    /// Einsatz-QR): nur dann kennt die Heimat den Grund ihres Endes (`last_end_reason`, LLH-2455).
    @ObservationIgnored private var kopplungUeberHeimat = false

    // Alarmierung (ADR-0176, LLH-2569).
    /// Schalter „Alarmierung empfangen“ (Vorgabe aus).
    private(set) var alarmierungAn = false
    private(set) var alarmMitteilungenAus = false
    private(set) var alarmPushFehlt = false
    private(set) var alarmKritischFehlt = false
    private(set) var probealarmMeldung: String?
    /// Ob die Push-Anmeldung des Geräts in diesem Lauf schon am Server ist, und mit welcher
    /// Critical-Einstellung.
    @ObservationIgnored private var geraetePushGemeldet = false
    @ObservationIgnored private var geraeteKritischGemeldet = false
    /// Das Abmelden nach dem Ausschalten (für die Tests).
    @ObservationIgnored private(set) var alarmAbmeldung: Task<Void, Never>?
    /// Nur in Tests: Netz der Heimat-Verbindung der Alarmierung (`Umgebung.test` hat sonst keins).
    @ObservationIgnored var netz: Serververbindung.Transport?
    /// Mitteilungsrecht, Token, Push-Schlüssel und Ortungsrecht; Tests setzen Closures ein.
    @ObservationIgnored var system = Alarmsystem()
    /// Offene Alarme des Geräts (`GET me/alarms`), nur im Speicher.
    private(set) var offeneAlarme: [HelferAlarm] = []
    /// Die offene Alarmseite: ID des Alarms, 0 der Probealarm.
    private(set) var geoeffneterAlarm: Int64?
    /// Der Alarm der offenen Seite; bleibt stehen, wenn er endet.
    private(set) var gezeigterAlarm: HelferAlarm?
    private(set) var alarmBeendet = false
    private(set) var alarmMeldung: String?
    /// „Erneut anmelden“ nach einem gescheiterten `join` (keine Wiederholung von selbst).
    private(set) var alarmErneutAnmelden = false
    /// Eine Antwort (mit `join`) ist unterwegs; nur eine zur Zeit.
    private(set) var antwortLaeuft = false
    @ObservationIgnored private var alarmeLaden = false
    /// Ein Laden kam, während eines lief: danach noch einmal.
    @ObservationIgnored private var alarmeNachladen = false
    /// Zähler der gestarteten `GET me/alarms`; „fehlt in der Liste“ heißt nur dann „beendet“,
    /// wenn das GET nach dem Öffnen der Seite begann.
    @ObservationIgnored private var alarmeLaeufe = 0
    @ObservationIgnored private var alarmGeoeffnetNachLauf = 0
    /// Stand des Zählers bei der letzten Antwort; ein GET bis dahin kennt sie vielleicht noch nicht.
    @ObservationIgnored private var alarmAntwortNachLauf = 0
    /// Jedes Ein- und Ausschalten zählt hoch; ein PUT gilt nur für den Stand, in dem es begann.
    @ObservationIgnored private var alarmierungStand = 0
    /// Org-QR der Ersteinrichtung, solange das Profil noch fehlt: beantragt wird mit dessen Namen
    /// beim Speichern. Liegt dazu in der `Heimatablage`, damit Zurück oder das Ende des Prozesses ihn
    /// nicht verlieren; nach dem Einlösen gelöscht.
    @ObservationIgnored private var ausstehenderAntrag: OrgEinladung?
    private let heimatablage: Heimatablage?
    private let profilablage: Profilablage?

    /// Server und Code der gelesenen Einladung; nach einem Neustart der App unbekannt.
    private(set) var einladung: HelferZiel?
    private(set) var zielliste: Zielliste?
    private(set) var zieleLaden = false
    /// Eigener Zustand vom Server (Einsatz, Ziel, Person, Ablauf).
    private(set) var zustand: Zustand?
    private(set) var letzteSendung: Date?
    private(set) var verbindungsstand: Verbindungsstand = .unbekannt
    /// Eine Anfrage, auf die eine Seite wartet (Knöpfe gesperrt).
    private(set) var beschaeftigt = false
    /// Ob der Ortungsdienst gerade läuft; nach einem Neustart der App nicht, bis die Kraft ihn
    /// wieder startet.
    private(set) var ortungLaeuft = false
    private(set) var ortungVerweigert = false
    /// Zählt jede Bestätigung durch die Leitung (Haptik der Seite).
    private(set) var bestaetigungen = 0

    /// Aufträge der Kopplung, geordnet (`Auftraege.ordnen`); nur im Speicher, nie auf der Platte
    /// (ADR-0111).
    private(set) var auftraege: [HelferAuftrag] = []
    /// Empfängerzeilen, an denen gerade ein Schritt läuft (LLH-2154).
    private(set) var schrittLaeuft: [Int64: Zeilenschritt] = [:]
    /// Empfängerzeilen, deren letzter Schritt scheiterte, mit dem Text für die Seite.
    private(set) var schrittfehler: [Int64: String] = [:]
    /// Zählt je Empfängerzeile die angekommenen Schritte; nur für die Haptik der Seite.
    private(set) var schrittErfolge: [Int64: Int] = [:]
    /// Stand von „Frei“ ohne Auftrag (LLH-2156) unter dem Knopf: „Frei gemeldet · 14:32“, „Bitte
    /// über Funk melden“ ohne Netz, sonst der Text des Servers; `nil` ohne.
    private(set) var freiStand: String?
    /// „Frei“ läuft gerade.
    private(set) var freiSendet = false
    /// Die offene Rückfrage vor Ablehnen oder Erledigt, mit dem Text im Feld.
    var rueckfrage: OffeneRueckfrage?
    var rueckfrageText = ""
    /// Der geöffnete Auftrag (Detail), auch aus dem Tippen auf eine Mitteilung.
    var geoeffneterAuftrag: Int64?
    /// Mitteilungen abgelehnt: Aufträge kommen nur bei offener App (Hinweis in „Angemeldet“).
    private(set) var mitteilungenAus = false

    /// Fehlermeldung für die aktuelle Seite.
    var meldung: String?
    /// Ein neuer Scan während einer Anmeldung; die Seite fragt, ob die alte enden soll.
    var ausstehenderScan: HelferZiel?
    /// Rückfrage eines Org-Links von außen (LLH-2456): „Heimat ändern?“ oder nur der Hinweis.
    var orgLinkFrage: OrgLinkFrage?
    /// Org-Link vor dem Einrichten: gilt auf der Seite „Heimat“ der Ersteinrichtung wie gescannt.
    @ObservationIgnored private var gemerkterOrgLink: String?
    /// Übergabe der Teilen-Erweiterung (LLH-2531, ADR-0187); in Tests ein Speicher im
    /// Arbeitsspeicher, im Testzustand keine.
    @ObservationIgnored var geteiltablage: Geteiltablage?
    /// Gewähltes Ziel auf „Anmelden“ (Pflicht) und im Blatt „Ich bin dabei“ (`nil`: „Teilt mir die
    /// Einsatzleitung zu“).
    var gewaehltesZiel: ZielOption?
    var personOrten = false

    @ObservationIgnored private var verbindung: Serververbindung?
    private let ortung: Ortungsdienst?
    private let aktivitaet: LiveAktivitaet?
    @ObservationIgnored private var abfrage: Task<Void, Never>?
    /// Prüfung während `Phase.ruht`, alle `Ruhegrund.pruefabstandS` Sekunden.
    @ObservationIgnored private var ruhePruefung: Task<Void, Never>?
    /// Abfrage von Freischaltung und „Laufende Einsätze“ alle 30 s, nur im Vordergrund.
    @ObservationIgnored private var zuhauseTakt: Task<Void, Never>?
    /// Ob die Szene sichtbar ist: die Ortung startet nur aus dem Vordergrund (ADR-0101).
    @ObservationIgnored private var imVordergrund = false
    /// Die Ruhe endete im Hintergrund; die Ortung startet beim nächsten Öffnen.
    @ObservationIgnored private var startNachRuhe = false
    /// Ob die Push-Anmeldung in diesem Lauf der App schon an den Server ging.
    @ObservationIgnored private var pushGemeldet = false
    /// Ob iOS Critical Alerts erlaubte, als die Anmeldung zuletzt an den Server ging (LLH-2158);
    /// ändert es sich, meldet die App neu an.
    @ObservationIgnored private var kritischGemeldet = false
    /// Ein Tippen auf eine Mitteilung, bevor die Phase bekannt war (Kaltstart,
    /// `Meldungstipp.warten`): `nil` innen heißt ohne Auftrag.
    @ObservationIgnored private var wartenderTipp: Int64??

    /// `profilablage` und `heimat` nur in Tests mit `Umgebung.test` (ein Wegwerf-Verzeichnis, ein
    /// Stand der Heimatablage wie beim Start); im Testzustand speichert die App nichts.
    init(
        umgebung: Umgebung, profilablage testablage: Profilablage? = nil,
        heimat teststand: Heimatablage.Stand? = nil
    ) {
        self.umgebung = umgebung
        sichtung = SichtungsModell(echt: umgebung == .echt)
        switch umgebung {
        case .echt:
            // Der Push-Schlüssel aus Versionen vor HUEL-07 bleibt nur noch auf diesem Gerät
            // (`ios/AGENTS.md`, „Daten nur auf diesem Gerät“); scheitert es, versucht es der
            // nächste Start.
            try? Schluesselbund.schutzklasseNachziehen()
            ortung = Ortungsdienst()
            aktivitaet = LiveAktivitaet()
            let heimatablage = Heimatablage.standard
            // Geräteschlüssel älterer Versionen in die mit dem Mitteilungsdienst geteilte Gruppe
            // (ADR-0176); vor dem ersten Entsperren nicht lesbar, dann beim nächsten Start.
            heimatablage.umziehen()
            let profilablage = Profilablage.standard
            try? profilablage?.prepare()
            // Übergang einmal: der zuletzt eingegebene Anzeigename wird Name des Profils.
            profilablage?.uebernimmAnzeigename(aus: .standard)
            let stand = heimatablage.lesen()
            if stand.nutzung == .geteilt { profilablage?.loeschen() }
            self.heimatablage = heimatablage
            self.profilablage = profilablage
            geteiltablage = .standard
            profil = stand.nutzung == .eigen ? profilablage?.lesen() : nil
            uebernimmHeimat(stand, gekoppelt: Sitzungsablage.lesen() != nil)
        case .test:
            ortung = nil
            aktivitaet = nil
            heimatablage = nil
            profilablage = testablage
            if let teststand { uebernimmHeimat(teststand, gekoppelt: false) }
            profil = nutzung == .eigen ? testablage?.lesen() : nil
        }
        sichtung.verfasser = { [weak self] in
            guard let self, nutzung == .eigen else { return nil }
            return profil?.name
        }
        sichtung.zugang = { [weak self] in self?.hubzugang ?? .init() }
        let ortung = self.ortung
        system.ortungErlaubt = { ortung?.isErlaubt ?? false }
    }

    /// Wohin die Sichtung senden kann (LLH-2447): die Heimat nur mit Freischaltung, die Kopplung
    /// nur, solange sie besteht und ihr Einsatz bekannt ist.
    private var hubzugang: SichtungsModell.Hubzugang {
        var zugang = SichtungsModell.Hubzugang()
        if let heimat, let schluessel = geraeteschluessel, freischaltung == .freigeschaltet {
            zugang.heimat = .init(server: heimat, schluessel: schluessel)
        }
        zugang.isHeimatWartet = heimat != nil && freischaltung == .beantragt
        zugang.isGekoppelt = phase.gekoppelt
        if phase.gekoppelt, let verbindung, let einsatz = zustand?.incident {
            zugang.kopplung = .init(
                verbindung: verbindung,
                ziel: Kopplungsziel(
                    server: verbindung.server.absoluteString, einsatzId: einsatz.id, name: einsatz.name),
                isBestaetigt: phase != .unbestaetigt)
        }
        return zugang
    }

    /// Stand der Heimatablage beim Start. Mit gespeicherter Kopplung beginnt die App in ihr, auch
    /// ohne Heimat (Update einer laufenden Anmeldung): erst nach dem Ende kommt die Einrichtung.
    /// Ein wartender Org-QR führt zurück auf „Wer bist du?“ der Ersteinrichtung. Ohne Schlüssel im
    /// Schlüsselbund (Sicherung ohne ihn, neues Gerät) gibt es keine Freischaltung, was auch immer
    /// `UserDefaults` noch nennen (wie Android); nur im Speicher, denn vor dem ersten Entsperren
    /// liest sich der Schlüssel auch nicht.
    private func uebernimmHeimat(_ stand: Heimatablage.Stand, gekoppelt: Bool) {
        let mitSchluessel = stand.schluessel != nil
        heimat = stand.heimat
        nutzung = stand.nutzung
        freischaltung = mitSchluessel ? stand.freischaltung : .keine
        beantragtAm = mitSchluessel ? stand.beantragtAm : nil
        geraeteschluessel = stand.schluessel
        alarmierungAn = stand.alarmierung && mitSchluessel
        ausstehenderAntrag = stand.heimat == nil ? nil : stand.antrag
        anmeldung = .start(
            eingerichtet: stand.heimat != nil, gekoppelt: gekoppelt,
            antragOffen: ausstehenderAntrag != nil)
    }

    /// Modell für den Start der App: echt, oder mit Beispieldaten im Testzustand.
    static func start(argumente: [String]) -> HelferModell {
        if let testzustand = HelferKern.Testzustand(argumente: argumente) {
            let modell = HelferModell(umgebung: .test)
            modell.zeige(testzustand)
            return modell
        }
        let modell = HelferModell(umgebung: .echt)
        modell.verbindeDienste()
        return modell
    }

    private func verbindeDienste() {
        ortung?.senden = { [weak self] position in
            guard let verbindung = self?.verbindung else { return .netzfehler }
            return await verbindung.sende(position)
        }
        ortung?.beiAntwort = { [weak self] antwort, grund in self?.verarbeite(antwort, grund: grund) }
        ortung?.beiWiederholung = { [weak self] zeit in
            self?.verbindungsstand = zeit.map { .wiederholt($0) } ?? .verbunden
        }
        Pausieranfrage.ausfuehrung = { [weak self] in await self?.pausieren() }
        // iOS hat das Token gewechselt: neu anmelden.
        Geraetetoken.beiNeuemToken = { [weak self] _ in
            self?.pushGemeldet = false
            self?.geraetePushGemeldet = false
            Task {
                await self?.meldePushAn()
                await self?.meldeGeraetPushAn()
            }
        }
        Meldungsweg.verbinde(self)
        let aktivitaet = aktivitaet
        Task { await aktivitaet?.beendeAlte() }
        if let sitzung = Sitzungsablage.lesen() {
            verbindung = Serververbindung(server: sitzung.server, cookie: sitzung.cookie)
            kopplungUeberHeimat = sitzung.ueberHeimat ?? false
            Task {
                await aktualisiereZustand()
                // Einmal je Lauf: so kommt auch ein neues Token zum Server.
                await meldePushAn()
            }
        }
    }

    // MARK: Lebenszyklus

    /// Die Szene ist sichtbar oder nicht mehr: im Vordergrund fragt die App alle 15 s ihren
    /// Zustand ab (statt des Live-Kanals), im Hintergrund erfährt sie ihn aus der nächsten Sendung.
    /// Auf Zuhause lädt sie im Vordergrund Freischaltung und „Laufende Einsätze“ alle 30 s, im
    /// Hintergrund nie.
    func szene(aktiv: Bool) {
        abfrage?.cancel()
        abfrage = nil
        zuhauseTakt?.cancel()
        zuhauseTakt = nil
        imVordergrund = aktiv
        sichtung.vordergrund(aktiv)
        guard aktiv else { return }
        geteiltAbholen()
        sichtung.pruefeFrist()
        // Ohne eigene Live-Verbindung (ADR-0111): die Aufträge kommen beim Öffnen, bei jedem Push
        // (`pushEmpfangen`) und mit dieser Abfrage, auch wenn Mitteilungen aus sind.
        starteAbfrage()
        guard umgebung == .echt else { return }
        zuhauseTakt = Task { [weak self] in
            while !Task.isCancelled {
                await self?.aktualisiereZuhause()
                await self?.ladeAlarme()
                try? await Task.sleep(for: .seconds(30))
            }
        }
        if Pausieranfrage.abholen(), phase == .aktiv {
            Task { await pausieren() }
        }
        // Die Freigaben können sich in den Einstellungen geändert haben; der Hinweis gilt nur, wenn
        // die Kraft sich orten lassen will.
        if let ortung { ortungVerweigert = phase.gekoppelt && anmeldung.ortungGewuenscht && ortung.isVerweigert }
        Task { await pruefeMitteilungen() }
        // Alarmierung: einmal je Lauf anmelden, neu bei geänderter Critical-Einstellung; die
        // Hinweise folgen den Einstellungen.
        Task { await meldeGeraetPushAn() }
        if startNachRuhe {
            startNachRuhe = false
            starteOrtung()
        }
    }

    /// Fragt im Vordergrund alle 15 s Zustand und Aufträge der Kopplung ab, wenn das noch nicht
    /// läuft: beim Öffnen und bei jeder neuen Kopplung (auch nach „Ich bin raus“ und neuem „Ich bin
    /// dabei“ im selben Vordergrund, wo das Ende der alten Kopplung sie beendet hat). Ohne
    /// Kopplung fragt sie nichts (`aktualisiereZustand` braucht die Verbindung).
    private func starteAbfrage() {
        guard imVordergrund, abfrage == nil else { return }
        abfrage = Task { [weak self] in
            while !Task.isCancelled {
                await self?.aktualisiereZustand()
                await self?.ladeAuftraege()
                try? await Task.sleep(for: .seconds(15))
            }
        }
    }

    /// Ob die Abfrage im Vordergrund läuft (für die Modelltests).
    var fragtAb: Bool { abfrage != nil }

    // MARK: Einrichten (ADR-0153)

    /// „Los geht's“ (`.eigen`) oder „Das ist ein geteiltes Gerät“ (`.geteilt`) auf „Willkommen“.
    func einrichten(_ neu: Nutzung) {
        // Neu von „Willkommen“: ein Org-QR, der noch auf das Profil wartete, gilt nicht mehr.
        if ausstehenderAntrag != nil { setzeAntrag(nil) }
        setzeNutzung(neu)
        meldung = nil
        anmeldung.verarbeite(.eingerichtet(neu))
        // Ein Org-Link von außen vor dem Einrichten (LLH-2456) gilt jetzt wie gescannt.
        if let link = gemerkterOrgLink {
            gemerkterOrgLink = nil
            Task { await heimatGescannt(link) }
        }
    }

    /// Menü „Gerätenutzung“ am Zuhause. Der Wechsel zu „geteilt“ löscht das Profil; zurück zu
    /// „Mein Handy“ ohne Profil öffnet die Seite „Profil“. Den Antrag an der Heimat berührt es nicht.
    func aendereNutzung(_ neu: Nutzung) {
        guard neu != nutzung else { return }
        setzeNutzung(neu)
        if neu == .eigen, profil == nil {
            profilfehler = nil
            meldung = nil
            anmeldung.verarbeite(.profilOeffnen)
        }
    }

    private func setzeNutzung(_ neu: Nutzung) {
        nutzung = neu
        heimatablage?.speichereNutzung(neu)
        if neu == .geteilt {
            // Geteilte Geräte bekommen keine Alarme.
            schalteAlarmierungAus(abmelden: true)
            vergissAlarme()
            profil = nil
            profilablage?.loeschen()
        }
    }

    /// Eigenes Handy ohne Profil: nach der Heimat folgt „Wer bist du?“.
    private var profilNoetig: Bool { nutzung == .eigen && profil == nil }

    /// QR-Code auf der Seite „Heimat“: ein Org-QR beantragt die Freischaltung, ein Einsatz-QR führt
    /// gleich zu „Anmelden“ (ohne Heimat zu speichern). Fehlt dem eigenen Handy noch das Profil,
    /// merkt sich die App den Org-QR und beantragt mit dem Namen, sobald „Wer bist du?“ gespeichert
    /// ist.
    func heimatGescannt(_ text: String) async {
        meldung = nil
        guard let org = deuteOrgLink(text) else {
            if deuteHelferLink(text) != nil {
                gescannt(text)
            } else {
                meldung = Anzeige.keinOrgQr
            }
            return
        }
        guard case .heimatWaehlen = phase else { return }
        if profilNoetig {
            setzeAntrag(org)
            setzeHeimat(org.server, schluessel: nil, freischaltung: .keine, beantragtAm: nil)
            anmeldung.verarbeite(.heimatGesetzt(profilNoetig: true))
            return
        }
        guard await beantrage(org, name: profil?.name ?? Anzeige.antragNameGeteilt) else { return }
        anmeldung.verarbeite(.heimatGesetzt(profilNoetig: false))
    }

    /// „Bild wählen“ auf der Seite „Heimat“ (LLH-2530): die Texte der QR-Codes im Bild; der passende
    /// gilt wie gescannt (`heimatGescannt`), ohne QR-Code `Anzeige.keinQrImBild`.
    func heimatAusBild(_ texte: [String]) async {
        guard let text = qrAusBild(texte) else {
            meldung = Anzeige.keinQrImBild
            return
        }
        await heimatGescannt(text)
    }

    /// „Adresse eingeben“ mit Org-Code (LLH-2530): der Link des Org-QR
    /// `https://<adresse>/helfer-org#<CODE>`, der dann wie gescannt gilt (`heimatGescannt`); `nil`
    /// mit `Anzeige.adresseUngueltig`, wenn daraus kein Org-QR wird.
    func orgLinkEingegeben(_ adresse: String, code: String) -> String? {
        guard case .heimatWaehlen = phase,
            let link = orgEingabeLink(adresse: adresse, code: code), deuteOrgLink(link) != nil
        else {
            meldung = Anzeige.adresseUngueltig
            return nil
        }
        meldung = nil
        return link
    }

    /// „Adresse eingeben“: speichert nur die Heimat, ohne Freischaltung (dann bleibt der
    /// Einsatz-QR). Ohne `https://` ist erlaubt; geprüft wie die Adresse eines Org-QR.
    @discardableResult
    func adresseEingegeben(_ text: String) -> Bool {
        var adresse = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while adresse.hasSuffix("/") { adresse.removeLast() }
        if !adresse.lowercased().hasPrefix("https://") { adresse = "https://" + adresse }
        guard case .heimatWaehlen = phase,
            let server = deuteOrgLink("\(adresse)\(HelferLink.orgPfad)#ADRESSE")?.server
        else {
            meldung = Anzeige.adresseUngueltig
            return false
        }
        setzeAntrag(nil)
        meldung = nil
        // Dieselbe Adresse noch einmal: Schlüssel und Freischaltung bleiben.
        if server != heimat {
            setzeHeimat(server, schluessel: nil, freischaltung: .keine, beantragtAm: nil)
        }
        anmeldung.verarbeite(.heimatGesetzt(profilNoetig: profilNoetig))
        return true
    }

    /// `POST /api/helper-devices/enroll` mit Name und Gerätename (`UIDevice.model`, etwa „iPhone“;
    /// der eigentliche Gerätename ist seit iOS 16 ohne Sonderrecht nicht lesbar). Gelingt er, ist
    /// das die neue Heimat mit ihrem Schlüssel; sonst bleibt die alte und `meldung` sagt warum. Der
    /// Antrag hat noch keinen Schlüssel: 401 heißt dort „Code ungültig“ (`Anzeige.meldung`), nicht
    /// „entzogen“.
    private func beantrage(_ org: OrgEinladung, name: String) async -> Bool {
        if umgebung == .test {
            setzeAntrag(nil)
            setzeHeimat(org.server, schluessel: nil, freischaltung: .beantragt, beantragtAm: Date())
            return true
        }
        beschaeftigt = true
        defer { beschaeftigt = false }
        let rueckmeldung = await Serververbindung(server: org.server, cookie: nil).beantragen(
            Antrag(
                code: org.code, name: name, deviceName: UIDevice.current.model,
                shared: nutzung == .geteilt))
        guard rueckmeldung.status == 201, let antwort = rueckmeldung.dekodiert(AntragAntwort.self)
        else {
            meldung = Self.text(fuer: rueckmeldung)
            return false
        }
        setzeAntrag(nil)
        setzeHeimat(
            org.server, schluessel: antwort.key,
            freischaltung: Freischaltung(wire: antwort.state) ?? .beantragt, beantragtAm: Date())
        return true
    }

    /// Merkt sich den Org-QR, der auf das Profil wartet, auch in der Heimatablage; `nil` vergisst
    /// ihn.
    private func setzeAntrag(_ org: OrgEinladung?) {
        ausstehenderAntrag = org
        heimatablage?.speichereAntrag(org)
    }

    private func setzeHeimat(
        _ server: URL, schluessel: String?, freischaltung neu: Freischaltung, beantragtAm datum: Date?
    ) {
        // Abmelden noch bei der alten Heimat, mit dem alten Schlüssel.
        if server != heimat || schluessel != geraeteschluessel {
            schalteAlarmierungAus(abmelden: true)
            vergissAlarme()
        }
        heimat = server
        geraeteschluessel = schluessel
        freischaltung = neu
        beantragtAm = datum
        orgName = nil
        katalog = []
        einsaetze = []
        einsaetzeStand = nil
        einsaetzeFehler = nil
        heimatablage?.speichereHeimat(
            server, schluessel: schluessel, freischaltung: neu, beantragtAm: datum)
    }

    private func setzeFreischaltung(_ neu: Freischaltung) {
        if neu != .freigeschaltet {
            einsaetze = []
            einsaetzeStand = nil
            // Mit der Freischaltung endet die Push-Anmeldung am Server; der Schlüssel gilt nicht mehr.
            schalteAlarmierungAus(abmelden: false)
            vergissAlarme()
        }
        guard neu != freischaltung else { return }
        freischaltung = neu
        heimatablage?.speichereFreischaltung(neu)
    }

    /// Menü „Heimat ändern“.
    func heimatAendern() {
        meldung = nil
        anmeldung.verarbeite(.heimatAendern)
    }

    /// Zurück auf „Heimat“ oder „Profil“, oder das Blatt „Ich bin dabei“ geschlossen.
    func zurueck() {
        guard !beschaeftigt else { return }
        meldung = nil
        profilfehler = nil
        anmeldung.verarbeite(.zurueck)
    }

    // MARK: Profil

    /// Menü „Profil“ am Zuhause.
    func profilOeffnen() {
        meldung = nil
        profilfehler = nil
        anmeldung.verarbeite(.profilOeffnen)
    }

    /// „Speichern“ auf „Wer bist du?“ (auch „Ändern“ im Blatt „Ich bin dabei“): prüft wie der
    /// Server, legt das Profil nur auf diesem Handy ab und beantragt einen gemerkten Org-QR mit dem
    /// Namen; scheitert der Antrag, steht die Meldung auf Zuhause, und „Heimat ändern“ versucht es
    /// neu. `false`, wenn das Profil nicht gilt.
    @discardableResult
    func speichereProfil(_ eingabe: Profilentwurf) async -> Bool {
        let geprueft: Profil
        switch eingabe.profil.pruefe() {
        case .fehler(let feld, let text):
            profilfehler = feld
            meldung = text
            return false
        case .gueltig(let profil):
            geprueft = profil
        }
        if nutzung == .eigen, let profilablage {
            do {
                try profilablage.speichern(geprueft)
            } catch {
                meldung = Anzeige.profilNichtGespeichert
                return false
            }
        }
        profil = geprueft
        profilfehler = nil
        meldung = nil
        if let org = ausstehenderAntrag {
            ausstehenderAntrag = nil
            _ = await beantrage(org, name: geprueft.name)
            // Erst nach dem Versuch: endet der Prozess vorher, wartet der Org-QR beim Start noch.
            heimatablage?.speichereAntrag(nil)
        }
        anmeldung.verarbeite(.profilGespeichert)
        return true
    }

    /// Ob die Profilfelder zur Eingabe stehen (geteiltes Gerät oder noch ohne Profil) statt der
    /// Zusammenfassung des Profils.
    var fragtProfil: Bool { nutzung == .geteilt || profil == nil }

    /// Das Profil, das mit der Anmeldung geht: das gespeicherte oder die geprüfte Eingabe; sonst
    /// `nil` mit Meldung am Feld.
    private func profilFuerAnmeldung() -> Profil? {
        if !fragtProfil, let profil { return profil }
        switch entwurf.profil.pruefe() {
        case .gueltig(let geprueft):
            profilfehler = nil
            return geprueft
        case .fehler(let feld, let text):
            profilfehler = feld
            meldung = text
            return nil
        }
    }

    /// Name für die Knöpfe: ohne Namen kein „Anmelden“.
    private var hatNamen: Bool {
        let name = fragtProfil ? entwurf.name : (profil?.name ?? "")
        return !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    // MARK: Zuhause

    /// Ob Zuhause zu sehen ist (auch unter dem Blatt „Ich bin dabei“).
    var zeigtZuhause: Bool {
        switch phase {
        case .zuhause, .dabei: true
        default: false
        }
    }

    /// Freischaltung (`GET /api/helper-devices/me`), mit Freischaltung dazu Katalog und
    /// „Laufende Einsätze“. 401 entzieht nur die Freischaltung (`Freischaltung.nachAntwort`, keine
    /// Kopplung betroffen) und leert die Liste; jeder andere Fehler lässt die letzte Liste mit
    /// ihrem Stand stehen.
    func aktualisiereZuhause() async {
        guard umgebung == .echt, zeigtZuhause, !einsaetzeLaden, let heimat,
            let schluessel = geraeteschluessel
        else { return }
        einsaetzeLaden = true
        defer { einsaetzeLaden = false }
        let verbindung = Serververbindung(server: heimat, cookie: nil, schluessel: schluessel)
        let selbst = await verbindung.geraet()
        guard self.heimat == heimat else { return }
        let antwort = entscheideHeimat(status: selbst.status, grund: selbst.grund)
        if antwort == .weiter, let geraet = selbst.dekodiert(GeraetSelbst.self) {
            orgName = geraet.orgName
            sichtung.setzeVorgabe(geraet.triageMethod)
            if let neu = Freischaltung(wire: geraet.state) { setzeFreischaltung(neu) }
        } else if antwort == .entzogen {
            setzeFreischaltung(.entzogen)
        } else {
            einsaetzeFehler =
                Anzeige.meldungHeimat(antwort, fehlertext: selbst.fehlertext)
                ?? Self.text(fuer: selbst)
            return
        }
        guard freischaltung == .freigeschaltet else {
            einsaetzeFehler = nil
            return
        }
        if katalog.isEmpty {
            let rueckmeldung = await verbindung.katalog()
            if let liste = rueckmeldung.dekodiert([Qualifikation].self) { katalog = liste }
        }
        let rueckmeldung = await verbindung.einsaetze()
        guard self.heimat == heimat else { return }
        let liste = entscheideHeimat(status: rueckmeldung.status, grund: rueckmeldung.grund)
        if liste == .weiter, let neu = rueckmeldung.dekodiert([HeimatEinsatz].self) {
            einsaetze = neu
            einsaetzeStand = Date()
            einsaetzeFehler = nil
        } else {
            setzeFreischaltung(freischaltung.nachAntwort(liste))
            einsaetzeFehler =
                freischaltung == .entzogen
                ? nil
                : Anzeige.meldungHeimat(liste, fehlertext: rueckmeldung.fehlertext)
                    ?? Self.text(fuer: rueckmeldung)
        }
    }

    // MARK: Alarmierung (ADR-0176)

    /// Karte „Alarmierung“: nur auf dem eigenen, freigeschalteten Handy mit Profil.
    var zeigtAlarmierung: Bool {
        nutzung == .eigen && profil != nil && freischaltung == .freigeschaltet && heimat != nil
    }

    /// Der wichtigste Hinweis der Karte bei eingeschaltetem Schalter (Kern).
    var alarmierungHinweis: String? {
        guard alarmierungAn else { return nil }
        return Alarme.hinweis(
            mitteilungenAus: alarmMitteilungenAus, pushFehlt: alarmPushFehlt,
            kritischFehlt: alarmKritischFehlt)
    }

    /// Verbindung zur Heimat mit dem Geräteschlüssel; im Test nur mit `netz`.
    private func heimatverbindung() -> Serververbindung? {
        guard let heimat, let schluessel = geraeteschluessel, umgebung == .echt || netz != nil else {
            return nil
        }
        return Serververbindung(server: heimat, cookie: nil, schluessel: schluessel, senden: netz)
    }

    /// Schalter „Alarmierung empfangen“: an fragt nach Mitteilungen (mit Critical Alerts) und
    /// meldet das Gerät an (`PUT me/push`), aus meldet ab.
    func setzeAlarmierung(_ an: Bool) async {
        if an {
            guard zeigtAlarmierung, !alarmierungAn else { return }
            alarmierungAn = true
            alarmierungStand += 1
            heimatablage?.speichereAlarmierung(true)
            geraetePushGemeldet = false
            // Der Server löscht je Gerät: ein noch laufendes DELETE nähme sonst das neue PUT mit.
            await alarmAbmeldung?.value
            await meldeGeraetPushAn()
        } else {
            schalteAlarmierungAus(abmelden: true)
            await alarmAbmeldung?.value
        }
    }

    /// Push-Anmeldung des Geräts: einmal je Lauf, neu nach neuem Token und bei geänderter
    /// Critical-Einstellung; setzt dabei die Hinweise. 401 entzieht die Freischaltung.
    func meldeGeraetPushAn() async {
        guard alarmierungAn, let verbindung = heimatverbindung() else { return }
        let stand = alarmierungStand
        let erlaubt = await system.mitteilungenErlaubt()
        let kritisch = await system.kritisch()
        alarmMitteilungenAus = !erlaubt
        alarmKritischFehlt = !kritisch
        guard erlaubt, !geraetePushGemeldet || kritisch != geraeteKritischGemeldet else { return }
        guard let token = try? await system.token(), let anmeldung = system.anmeldung(token, kritisch)
        else {
            alarmPushFehlt = true
            return
        }
        let rueckmeldung = await verbindung.meldeGeraetPushAn(anmeldung)
        guard stand == alarmierungStand, verbindung.server == heimat else {
            // Inzwischen aus- oder umgeschaltet: das DELETE kann vor diesem PUT angekommen sein.
            if rueckmeldung.istErfolg, !alarmierungAn || verbindung.server != heimat {
                // Als laufende Abmeldung führen: ein erneutes Einschalten wartet auch auf dieses DELETE.
                let abmeldung = Task { _ = await verbindung.meldeGeraetPushAb() }
                alarmAbmeldung = abmeldung
                await abmeldung.value
            }
            return
        }
        if rueckmeldung.istErfolg {
            geraetePushGemeldet = true
            geraeteKritischGemeldet = kritisch
            alarmPushFehlt = false
        } else if rueckmeldung.status == 401 {
            setzeFreischaltung(.entzogen)
        } else {
            alarmPushFehlt = true
        }
    }

    /// Schalter aus: Kennung und Schlüssel des Gerätepush fallen; mit `abmelden` geht
    /// `DELETE me/push` an die Heimat, wie sie gerade ist (vor einem Heimatwechsel die alte).
    private func schalteAlarmierungAus(abmelden: Bool) {
        guard alarmierungAn else { return }
        let verbindung = abmelden ? heimatverbindung() : nil
        alarmierungAn = false
        alarmierungStand += 1
        heimatablage?.speichereAlarmierung(false)
        geraetePushGemeldet = false
        alarmMitteilungenAus = false
        alarmPushFehlt = false
        alarmKritischFehlt = false
        probealarmMeldung = nil
        system.vergessen()
        if let verbindung {
            alarmAbmeldung = Task { _ = await verbindung.meldeGeraetPushAb() }
        }
    }

    // MARK: Alarme und Antwort (ADR-0176)

    /// Öffnet die Alarmseite (`nil` schließt sie); 0 ist der Probealarm, nur Titel und Text.
    func oeffneAlarm(_ id: Int64?) {
        geoeffneterAlarm = id
        alarmGeoeffnetNachLauf = alarmeLaeufe
        gezeigterAlarm = id.flatMap { id in offeneAlarme.first { $0.id == id } }
        alarmBeendet = false
        alarmMeldung = nil
        alarmErneutAnmelden = false
    }

    /// Knöpfe nur bei einem offenen, geladenen Alarm; nie beim Probealarm.
    var zeigtAlarmknoepfe: Bool { gezeigterAlarm != nil && !alarmBeendet }

    /// Tippen auf eine Alarm-Mitteilung: die Seite öffnen (ohne Kopplung) und die Alarme laden.
    func meldungAngetippt(alarm id: Int64) {
        oeffneAlarm(id)
        if id > 0 { Task { await ladeAlarme() } }
    }

    /// `GET me/alarms` beim Öffnen, im 30-s-Takt von Zuhause und nach einem Push. Ist der Alarm
    /// der offenen Seite nicht mehr dabei, ist er beendet.
    func ladeAlarme() async {
        guard freischaltung == .freigeschaltet, let verbindung = heimatverbindung() else { return }
        guard !alarmeLaden else {
            alarmeNachladen = true
            return
        }
        alarmeLaden = true
        defer { alarmeLaden = false }
        repeat {
            alarmeNachladen = false
            alarmeLaeufe += 1
            let lauf = alarmeLaeufe
            let rueckmeldung = await verbindung.alarme()
            guard verbindung.server == heimat, freischaltung == .freigeschaltet else { return }
            let seite = geoeffneterAlarm.flatMap { $0 > 0 && !alarmBeendet ? $0 : nil }
            if rueckmeldung.istErfolg, var liste = Alarme.liste(aus: rueckmeldung.daten) {
                if lauf <= alarmAntwortNachLauf {
                    // Begann vor einer Antwort: die Antwort hier gilt, der Server kennt sie schon.
                    let beantwortet = offeneAlarme.filter { $0.response != nil }
                    liste = liste.map { neu in beantwortet.first { $0.id == neu.id } ?? neu }
                }
                offeneAlarme = liste
                if let id = seite {
                    if let alarm = liste.first(where: { $0.id == id }) {
                        gezeigterAlarm = alarm
                        if alarmMeldung == AlarmAnzeige.hinweisNichtVerbunden { alarmMeldung = nil }
                    } else if lauf > alarmGeoeffnetNachLauf {
                        alarmEndet(id)
                    }
                }
            } else if rueckmeldung.status == 401 {
                setzeFreischaltung(.entzogen)
                return
            } else if seite != nil, gezeigterAlarm == nil {
                // Statt eines Ladekreises ohne Ende; der Takt und das Tippen laden neu.
                alarmMeldung = AlarmAnzeige.hinweisNichtVerbunden
            }
        } while alarmeNachladen
    }

    /// Entzug, Heimatwechsel, geteiltes Gerät: offene Alarme gelten nicht mehr; eine offene Seite
    /// zeigt keine Knöpfe mehr.
    private func vergissAlarme() {
        offeneAlarme = []
        gezeigterAlarm = nil
        alarmErneutAnmelden = false
        if geoeffneterAlarm != nil { alarmBeendet = true }
    }

    /// Meldung nur auf der Seite des Alarms, um den es geht (eine späte Antwort trifft sonst eine
    /// andere Seite).
    private func melde(_ text: String?, alarm id: Int64, erneut: Bool = false) {
        guard geoeffneterAlarm == id else { return }
        alarmMeldung = text
        alarmErneutAnmelden = erneut
    }

    private func alarmEndet(_ id: Int64) {
        offeneAlarme.removeAll { $0.id == id }
        guard geoeffneterAlarm == id else { return }
        alarmBeendet = true
        alarmErneutAnmelden = false
        alarmMeldung = AlarmAnzeige.alarmBeendet
    }

    /// Kopplung des Geräts im Verhältnis zum Einsatz des Alarms.
    private func kopplungslage(_ alarm: HelferAlarm) -> Kopplungslage {
        guard phase.gekoppelt else { return .keine }
        return verbindung?.server == heimat && zustand?.incident.id == alarm.incidentId
            ? .dieserEinsatz : .andererEinsatz
    }

    /// Antwort auf den Alarm der offenen Seite (`POST …/response`), danach, wenn der Kern es sagt,
    /// gleich anmelden. Eine Antwort zur Zeit.
    func antworte(_ wahl: Alarmwahl) async {
        guard !antwortLaeuft, zeigtAlarmknoepfe, let alarm = gezeigterAlarm,
            let sendung = Alarme.sendung(wahl), let verbindung = heimatverbindung()
        else { return }
        antwortLaeuft = true
        defer { antwortLaeuft = false }
        alarmMeldung = nil
        alarmErneutAnmelden = false
        let rueckmeldung = await verbindung.antworte(alarm: alarm.id, sendung)
        switch Alarme.antwortfolge(status: rueckmeldung.status, grund: rueckmeldung.grund) {
        case .fertig:
            let neu = alarm.mit(sendung)
            alarmAntwortNachLauf = alarmeLaeufe
            offeneAlarme = offeneAlarme.map { $0.id == neu.id ? neu : $0 }
            if gezeigterAlarm?.id == neu.id { gezeigterAlarm = neu }
            let folge = Alarme.anmelden(antwort: sendung.response, kopplung: kopplungslage(alarm))
            melde(folge.hinweis, alarm: alarm.id)
            if folge.join { await meldeAmAlarmAn(neu, verbindung) }
        case .weg, .beendet:
            alarmEndet(alarm.id)
        case .entzogen:
            setzeFreischaltung(.entzogen)
            melde(Anzeige.entzogen, alarm: alarm.id)
        case .fehler, .wiederholen:
            melde(AlarmAnzeige.antwortFehler, alarm: alarm.id)
        }
    }

    /// „Erneut anmelden“ nach einem gescheiterten `join`.
    func erneutAnmelden() async {
        guard alarmErneutAnmelden, !antwortLaeuft, let alarm = gezeigterAlarm,
            let antwort = alarm.response, let verbindung = heimatverbindung()
        else { return }
        alarmErneutAnmelden = false
        let folge = Alarme.anmelden(antwort: antwort, kopplung: kopplungslage(alarm))
        alarmMeldung = folge.hinweis
        guard folge.join else { return }
        antwortLaeuft = true
        defer { antwortLaeuft = false }
        await meldeAmAlarmAn(alarm, verbindung)
    }

    /// `join` mit `alarm_id`, ohne Ziel, mit dem Profil vom Handy; Ortung genau dann, wenn das
    /// Recht schon erteilt ist (nie fragen, „Komme“ bleibt ein Tipp). Danach wie „Ich bin dabei“.
    private func meldeAmAlarmAn(_ alarm: HelferAlarm, _ verbindung: Serververbindung) async {
        let offen: Bool
        switch phase {
        case .zuhause, .dabei: offen = true
        default: offen = false
        }
        // Mitten in Profil oder Heimat ändern meldet die App nicht an; „Erneut anmelden“ danach.
        guard offen, nutzung == .eigen, let profil, let heimat else {
            melde(AlarmAnzeige.anmeldenFehlgeschlagen, alarm: alarm.id, erneut: true)
            return
        }
        func beitreten(ortung: Bool) async -> Rueckmeldung {
            await verbindung.beitreten(
                einsatz: alarm.incidentId,
                Beitreten(
                    profile: Profilsendung(profil), target: nil, track: ortung, trackPerson: false,
                    alarmId: alarm.id))
        }
        var ortet = system.ortungErlaubt()
        var rueckmeldung = await beitreten(ortung: ortet)
        // Organisation ohne Ortung: einmal ohne Ortung anmelden (wie Android).
        if ortet, rueckmeldung.status == 422, rueckmeldung.grund == "tracking_not_allowed" {
            ortet = false
            rueckmeldung = await beitreten(ortung: false)
        }
        let folge = Alarme.anmeldefolge(status: rueckmeldung.status, grund: rueckmeldung.grund)
        if folge.folge == .angemeldet,
            verbindung.cookie == nil || verbindung.server != self.heimat || phase.gekoppelt
        {
            // Die Lage passt nicht mehr (Heimat gewechselt, inzwischen gekoppelt): die Kopplung am
            // Server gleich wieder beenden, wie Android.
            if verbindung.cookie != nil { _ = await verbindung.raus() }
            melde(AlarmAnzeige.anmeldenFehlgeschlagen, alarm: alarm.id, erneut: !alarmBeendet)
            return
        }
        melde(folge.hinweis, alarm: alarm.id, erneut: folge.folge == .wiederholen)
        switch folge.folge {
        case .angemeldet:
            guard let cookie = verbindung.cookie else { return }
            // Das Anmelden per Alarm ist „Ich bin dabei“ an seinem Einsatz (dieselbe Route).
            if phase == .zuhause { anmeldung.verarbeite(.dabeiGewaehlt(einsatzId: alarm.incidentId)) }
            await uebernimmKopplung(
                server: heimat, cookie: cookie, rueckmeldung: rueckmeldung, name: profil.name,
                ortung: ortet, ueberHeimat: true)
        case .entzogen:
            setzeFreischaltung(.entzogen)
        case .geschlossen, .wiederholen, .fehler:
            break
        }
    }

    /// „Probealarm an mich“ (`POST me/test-alarm`).
    func probealarm() async {
        guard alarmierungAn, let verbindung = heimatverbindung() else { return }
        probealarmMeldung = nil
        let rueckmeldung = await verbindung.probealarm()
        switch rueckmeldung.status {
        case 202: probealarmMeldung = AlarmAnzeige.probealarmUnterwegs
        case 429: probealarmMeldung = AlarmAnzeige.probealarmWarten
        case 401: setzeFreischaltung(.entzogen)
        default: probealarmMeldung = Self.text(fuer: rueckmeldung)
        }
    }

    // MARK: Ich bin dabei

    /// Der Einsatz des offenen Blatts „Ich bin dabei“.
    var dabeiEinsatz: HeimatEinsatz? {
        guard case .dabei(let id) = phase else { return nil }
        return einsaetze.first { $0.id == id }
    }

    /// „Ich bin dabei“ an einer Karte: öffnet das Blatt; ein geteiltes Gerät fragt das Profil
    /// jedes Mal leer ab.
    func dabeiWaehlen(_ einsatz: HeimatEinsatz) {
        guard einsatz.relaySupported, phase == .zuhause else { return }
        dabeiZiele = nil
        gewaehltesZiel = nil
        michOrten = false
        personOrten = false
        meldung = nil
        profilfehler = nil
        if fragtProfil { entwurf = Profilentwurf() }
        anmeldung.verarbeite(.dabeiGewaehlt(einsatzId: einsatz.id))
        Task { await ladeDabeiZiele() }
    }

    func ladeDabeiZiele() async {
        guard case .dabei(let id) = phase else { return }
        if umgebung == .test {
            dabeiZiele = Beispiel.dabeiZiele
            return
        }
        guard let heimat, let schluessel = geraeteschluessel else { return }
        zieleLaden = true
        defer { zieleLaden = false }
        let rueckmeldung = await Serververbindung(
            server: heimat, cookie: nil, schluessel: schluessel
        ).ziele(einsatz: id)
        guard phase == .dabei(einsatzId: id) else { return }
        if rueckmeldung.istErfolg, let liste = rueckmeldung.dekodiert(Zielliste.self) {
            dabeiZiele = liste
            meldung = nil
        } else {
            meldeHeimat(rueckmeldung)
        }
    }

    /// „Anmelden“ im Blatt: nur mit Zielen, Namen und, wenn „Mich orten lassen“ gewählt ist, mit
    /// einem Ziel.
    var kannBeitreten: Bool {
        guard case .dabei = phase, let ziele = dabeiZiele, !beschaeftigt, hatNamen else {
            return false
        }
        return !(michOrten && ziele.ortungErlaubt && gewaehltesZiel == nil)
    }

    /// „Anmelden“ im Blatt „Ich bin dabei“ (`POST /api/helper-devices/me/incidents/{id}/join`): die
    /// Kopplung beginnt wie nach dem Einlösen, auf der Heimat, mit eigener Sitzung (ohne den
    /// Geräteschlüssel). Mit „Mich orten lassen“ fragt die App vorher nach „When in Use“.
    func beitreten() async {
        guard case .dabei(let einsatzId) = phase, kannBeitreten, let ziele = dabeiZiele,
            let profil = profilFuerAnmeldung()
        else { return }
        let ortet = michOrten && ziele.ortungErlaubt
        let person = ortet && personOrten && ziele.personErlaubt
        beschaeftigt = true
        defer { beschaeftigt = false }
        meldung = nil
        if ortet, let ortung {
            ortungVerweigert = !(await ortung.requestFreigabe())
        }
        if umgebung == .test {
            anmeldename = profil.name
            anmeldung.verarbeite(.eingeloest(ortung: ortet))
            starteAbfrage()
            return
        }
        guard let heimat, let schluessel = geraeteschluessel else { return }
        let verbindung = Serververbindung(server: heimat, cookie: nil, schluessel: schluessel)
        let rueckmeldung = await verbindung.beitreten(
            einsatz: einsatzId,
            Beitreten(
                profile: Profilsendung(profil), target: gewaehltesZiel?.eingabe, track: ortet,
                trackPerson: person))
        guard rueckmeldung.status == 201, let cookie = verbindung.cookie else {
            meldeHeimat(rueckmeldung)
            return
        }
        await uebernimmKopplung(
            server: heimat, cookie: cookie, rueckmeldung: rueckmeldung, name: profil.name,
            ortung: ortet, ueberHeimat: true)
    }

    /// Fehler einer Route mit Geräteschlüssel: 401 entzieht die Freischaltung; der Satz kommt aus
    /// dem Kern.
    private func meldeHeimat(_ rueckmeldung: Rueckmeldung) {
        let antwort = entscheideHeimat(status: rueckmeldung.status, grund: rueckmeldung.grund)
        setzeFreischaltung(freischaltung.nachAntwort(antwort))
        meldung =
            Anzeige.meldungHeimat(antwort, fehlertext: rueckmeldung.fehlertext)
            ?? Self.text(fuer: rueckmeldung)
    }

    // MARK: Einladung lesen

    /// QR-Inhalt, Deeplink oder eingegebener Link; `false`, wenn es keine Helfer-Einladung ist
    /// oder die Phase keinen Scan annimmt. Der Einsatz-QR geht auch vor dem Einrichten (Kern); im
    /// Blatt „Ich bin dabei“ und auf „Wer bist du?“ ändert er nichts.
    @discardableResult
    func gescannt(_ text: String) -> Bool {
        guard let ziel = deuteHelferLink(text) else {
            meldung = Anzeige.keineEinladung
            return false
        }
        if phase.gekoppelt {
            ausstehenderScan = ziel
            return true
        }
        anmeldung.verarbeite(.gescannt(ziel))
        guard phase == .anmelden(ziel) else { return false }
        uebernimm(ziel)
        return true
    }

    /// „Bild wählen“ am Scanner (LLH-2530): die Texte der QR-Codes im Bild; der passende gilt wie
    /// gescannt (`gescannt`), ohne QR-Code `Anzeige.keinQrImBild`.
    func ausBild(_ texte: [String]) {
        guard let text = qrAusBild(texte) else {
            meldung = Anzeige.keinQrImBild
            return
        }
        gescannt(text)
    }

    /// Server und Code aus „Code eingeben“; der Server ohne `https://` ist erlaubt.
    @discardableResult
    func eingegeben(server: String, code: String) -> Bool {
        var adresse = server.trimmingCharacters(in: .whitespacesAndNewlines)
        while adresse.hasSuffix("/") { adresse.removeLast() }
        if !adresse.lowercased().hasPrefix("https://") { adresse = "https://" + adresse }
        let code = code.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: " ", with: "")
        guard !code.isEmpty, gescannt("\(adresse)\(HelferLink.pfad)#\(code)") else {
            meldung = Anzeige.eingabeUngueltig
            return false
        }
        return true
    }

    /// Ein Deeplink `lifeline-helfer://anmelden?server=…#CODE` (Einsatz) oder
    /// `lifeline-helfer://heimat?server=…#CODE` (Org-QR aus der Weiche `/helfer-org`, LLH-2456).
    func oeffne(_ url: URL) {
        // Die Teilen-Erweiterung öffnet nur die App; den Link bringt die Übergabe.
        if istGeteiltLink(url.absoluteString) {
            geteiltAbholen()
            return
        }
        oeffne(link: url.absoluteString)
    }

    /// Ein Bild mit QR-Code, an „Lifeline Helfer“ geteilt (LLH-2531, ADR-0187): eine gültige
    /// Übergabe der Erweiterung gilt wie ein geöffneter Link (`oeffne`); sonst nichts, ohne
    /// Meldung. Beim Aktivwerden und mit `lifeline-helfer://geteilt`, wer zuerst kommt.
    func geteiltAbholen(jetzt: Date = .now) {
        guard let link = geteiltablage?.abholen(jetzt: jetzt) else { return }
        oeffne(link: link)
    }

    private func oeffne(link: String) {
        guard let org = deuteOrgLink(link) else {
            gescannt(link)
            return
        }
        meldung = nil
        switch folgeAufOrgLink(
            phase: phase, heimat: heimat, freischaltung: freischaltung, ziel: org.server)
        {
        case .merken: gemerkterOrgLink = link
        case .beantragen: Task { await heimatGescannt(link) }
        case .nichts: break
        case .rueckfrage: orgLinkFrage = OrgLinkFrage(org: org, link: link, angemeldet: false)
        case .angemeldet: orgLinkFrage = OrgLinkFrage(org: org, link: link, angemeldet: true)
        }
    }

    /// Antwort auf die Rückfrage eines Org-Links: „Ändern“ geht mit den Knöpfen der Seiten zur
    /// Seite „Heimat“ (`schrittZurHeimat`) und beantragt dort wie gescannt.
    func bestaetigeOrgLink(_ aendern: Bool) async {
        guard let frage = orgLinkFrage else { return }
        orgLinkFrage = nil
        guard aendern, !frage.angemeldet else { return }
        for _ in 0..<3 {
            switch (schrittZurHeimat(phase), phase) {
            case (.heimatAendern, _): heimatAendern()
            case (.abgemeldet, .anmelden): abbrechen()
            case (.abgemeldet, _), (.zurueck, _): zurueck()
            case (.weiter, _): weiter()
            default: break
            }
        }
        guard case .heimatWaehlen = phase else { return }
        await heimatGescannt(frage.link)
    }

    /// Antwort auf die Rückfrage nach einem neuen Scan während einer Anmeldung: die alte endet wie
    /// mit „Ich bin raus“, dann gilt die neue Einladung.
    func bestaetigeNeuenScan(_ ja: Bool) async {
        guard let neu = ausstehenderScan else { return }
        ausstehenderScan = nil
        guard ja else { return }
        await beende()
        // Wie „Weiter“ nach „Ich bin raus“: Zustand, letzte Sendung und Verbindung der alten
        // Kopplung gehen mit ihr (wie Android).
        if case .beendet = phase { weiter() }
        anmeldung.verarbeite(.gescannt(neu))
        if phase == .anmelden(neu) { uebernimm(neu) }
    }

    private func uebernimm(_ ziel: HelferZiel) {
        // Ein Einsatz-QR vor dem Einrichten: ein gemerkter Org-Link verfällt (LLH-2456).
        gemerkterOrgLink = nil
        einladung = ziel
        zielliste = nil
        gewaehltesZiel = nil
        // Die Spec gibt „Mich orten lassen“ nicht vor: aus, bis die Person es wählt (wie Android).
        michOrten = false
        personOrten = false
        meldung = nil
        profilfehler = nil
        if fragtProfil { entwurf = Profilentwurf() }
        Task { await ladeZiele() }
    }

    func ladeZiele() async {
        guard let einladung else { return }
        if umgebung == .test {
            zielliste = Beispiel.zielliste
            return
        }
        zieleLaden = true
        defer { zieleLaden = false }
        let rueckmeldung = await Serververbindung(server: einladung.server, cookie: nil)
            .ziele(code: einladung.code)
        guard self.einladung == einladung else { return }
        if rueckmeldung.istErfolg, let liste = rueckmeldung.dekodiert(Zielliste.self) {
            zielliste = liste
            meldung = nil
        } else {
            meldung = Self.text(fuer: rueckmeldung)
        }
    }

    // MARK: Anmelden

    var kannAnmelden: Bool {
        if case .anmelden = phase {
            return gewaehltesZiel != nil && !beschaeftigt && hatNamen
        }
        return false
    }

    /// „Anmelden“ nach einem Einsatz-QR: mit „Mich orten lassen“ fragt es nach „When in Use“, löst
    /// die Einladung mit dem Profil ein und startet sofort die Ortung (Spec „Ablauf“, Schritt 5:
    /// schon beim Einlösen). Auch an einem anderen Server als der Heimat; die Heimat bleibt.
    func anmelden() async {
        guard case .anmelden(let ziel) = phase, let gewaehlt = gewaehltesZiel, kannAnmelden,
            let profil = profilFuerAnmeldung()
        else { return }
        let ortungErlaubt = zielliste?.ortungErlaubt ?? true
        let ortet = michOrten && ortungErlaubt
        let person = ortet && personOrten && (zielliste?.personErlaubt ?? false)
        beschaeftigt = true
        defer { beschaeftigt = false }
        meldung = nil
        if ortet, let ortung {
            ortungVerweigert = !(await ortung.requestFreigabe())
        }
        if umgebung == .test {
            anmeldename = profil.name
            anmeldung.verarbeite(.eingeloest(ortung: ortet))
            starteAbfrage()
            return
        }
        let verbindung = Serververbindung(server: ziel.server, cookie: nil)
        let rueckmeldung = await verbindung.einloesen(
            Einloesung(
                code: ziel.code, displayName: profil.name, profile: Profilsendung(profil),
                target: gewaehlt.eingabe, track: ortet, trackPerson: person))
        guard rueckmeldung.status == 201, let cookie = verbindung.cookie else {
            meldung = Self.text(fuer: rueckmeldung)
            return
        }
        await uebernimmKopplung(
            server: ziel.server, cookie: cookie, rueckmeldung: rueckmeldung, name: profil.name,
            ortung: ortet, ueberHeimat: false)
    }

    /// Nach dem Einlösen oder Beitreten (201 mit Sitzung): Sitzung in den Schlüsselbund, Zustand
    /// übernehmen, Ortung starten, wenn gewünscht, Push anmelden (ADR-0111). `ueberHeimat`: die
    /// Kopplung kam über die Heimat (s. `kopplungUeberHeimat`).
    private func uebernimmKopplung(
        server: URL, cookie: String, rueckmeldung: Rueckmeldung, name: String, ortung ortet: Bool,
        ueberHeimat: Bool
    ) async {
        if umgebung == .echt {
            Sitzungsablage.speichern(
                .init(server: server, cookie: cookie, ueberHeimat: ueberHeimat))
        }
        verbindung = Serververbindung(server: server, cookie: cookie)
        kopplungUeberHeimat = ueberHeimat
        anmeldename = name
        // Eine neue Kopplung bekommt eine neue Kennung für Push.
        Pushschluessel.loeschen()
        pushGemeldet = false
        zustand = rueckmeldung.dekodiert(Zustand.self)
        anmeldung.verarbeite(.eingeloest(ortung: ortet))
        if let zustand {
            anmeldung.verarbeite(
                .zustand(zustand.state, grund: zustand.reason, rolle: zustand.rolle))
        }
        starteOrtung()
        // Das Ende einer früheren Kopplung hat die Abfrage beendet; ohne sie erführe „Wartet“ ohne
        // Ortung nie von der Bestätigung.
        starteAbfrage()
        // Nach dem Einlösen fragt die App nach Mitteilungen und meldet Push an (ADR-0111).
        await meldePushAn()
    }

    /// Startet die Ortung, solange die Phase sie verlangt und die Kraft sie gewünscht hat
    /// (`Anmeldung.ortet`); nur aus dem Vordergrund (Einlösen,
    /// Fortsetzen, Ende der Ruhe oder „Ortung wieder starten“ nach einem Neustart der App). Ohne
    /// Standortrecht startet nichts, auch keine Live-Aktivität: sie zeigte „Ortung an“, ohne dass
    /// etwas gesendet wird.
    func starteOrtung() {
        guard anmeldung.ortet, let ortung else { return }
        ortungVerweigert = ortung.isVerweigert
        guard !ortungVerweigert else { return }
        ortung.starte()
        ortungLaeuft = true
        aktivitaet?.starte(
            OrtungAttribute(einsatz: einsatzname, ziel: zielname), zustand: aktivitaetsstand)
    }

    /// „Ortung wieder starten“ nach einem Neustart der App: fragt erst nach der Freigabe.
    func ortungWiederStarten() async {
        if let ortung { ortungVerweigert = !(await ortung.requestFreigabe()) }
        starteOrtung()
    }

    private func stoppeOrtung() {
        ortung?.stoppe()
        ortungLaeuft = false
    }

    /// Ohne Ortungswunsch (403 `tracking_not_requested` oder `tracking_requested = false` im
    /// Zustand) endet die Ortung samt Live-Aktivität; Kopplung, Sitzung und Empfang bleiben.
    private func pruefeOrtungswunsch() {
        guard !anmeldung.ortungGewuenscht else { return }
        // Ohne Ortungswunsch gibt es keinen Hinweis „Die Ortung ist nicht erlaubt“.
        ortungVerweigert = false
        guard ortungLaeuft else { return }
        stoppeOrtung()
        aktivitaet?.beende()
    }

    // MARK: Ziel ändern (nur unbestätigt)

    /// Ob die Kraft das Ziel noch ändern kann: nur unbestätigt und nur, solange die App den Code
    /// der Einladung kennt (für die Zielliste).
    var kannZielAendern: Bool { phase == .unbestaetigt && einladung != nil }

    func zielAendern(_ option: ZielOption) async {
        guard kannZielAendern, let verbindung else { return }
        beschaeftigt = true
        defer { beschaeftigt = false }
        let rueckmeldung = await verbindung.zielAendern(option.eingabe)
        if rueckmeldung.istErfolg, let neu = rueckmeldung.dekodiert(Zustand.self) {
            zustand = neu
            gewaehltesZiel = option
            if ortungLaeuft {
                aktivitaet?.starte(
                    OrtungAttribute(einsatz: einsatzname, ziel: zielname),
                    zustand: aktivitaetsstand)
            }
        } else {
            meldung = Self.text(fuer: rueckmeldung)
            await reagiere(auf: rueckmeldung)
        }
    }

    // MARK: Pausieren und Fortsetzen

    /// Pausieren (App oder Live-Aktivität): die Ortung hört sofort auf; der Server erfährt es mit
    /// `paused: true`. Erreicht ihn das nicht, holt die nächste Abfrage es nach.
    func pausieren() async {
        guard phase == .aktiv else { return }
        anmeldung.verarbeite(.pausiert)
        stoppeOrtung()
        aktivitaet?.aktualisiere(aktivitaetsstand)
        guard let verbindung else { return }
        let rueckmeldung = await verbindung.pausiere(true)
        await reagiere(auf: rueckmeldung)
    }

    /// „Fortsetzen“ geht nur in der geöffneten App und nur, wenn der Server zustimmt.
    func fortsetzen() async {
        guard phase == .pausiert else { return }
        if umgebung == .test {
            anmeldung.verarbeite(.fortgesetzt)
            return
        }
        guard let verbindung else { return }
        beschaeftigt = true
        defer { beschaeftigt = false }
        let rueckmeldung = await verbindung.pausiere(false)
        if rueckmeldung.istErfolg {
            anmeldung.verarbeite(.fortgesetzt)
            starteOrtung()
        } else {
            meldung = Self.text(fuer: rueckmeldung)
            await reagiere(auf: rueckmeldung)
        }
    }

    // MARK: Ich bin raus und Ende

    /// „Abbrechen“ auf „Anmelden“: vor dem Einlösen zurück nach Zuhause (ohne Heimat zum
    /// Einrichten).
    func abbrechen() {
        guard case .anmelden = phase else { return }
        anmeldung.verarbeite(.abgemeldet)
        einladung = nil
        zielliste = nil
        meldung = nil
    }

    /// „Ich bin raus“ nach der Rückfrage, oder „Abbrechen“ beim Warten: `POST
    /// /api/devices/me/leave` (die Leitung entlässt die Kraft), dann gleich zurück nach Zuhause; die
    /// Heimat und das Profil bleiben, die Eingaben eines geteilten Geräts fallen.
    func raus() async {
        rausFragen = false
        await beende()
        guard case .beendet = phase else { return }
        weiter()
    }

    /// Beendet die Kopplung mit Grund „abgemeldet“; die Ortung hört in jedem Fall auf, auch ohne
    /// Antwort des Servers.
    private func beende() async {
        guard phase.gekoppelt else { return }
        beschaeftigt = true
        defer { beschaeftigt = false }
        let vorher = phase
        stoppeOrtung()
        if let verbindung {
            // Erst Push abmelden, solange die Sitzung gilt.
            _ = await verbindung.meldePushAb()
            _ = await verbindung.raus()
        }
        anmeldung.verarbeite(.abgemeldet)
        nachWechsel(von: vorher)
    }

    /// „Weiter“ auf der Seite „Beendet“: zurück nach Zuhause (ohne Heimat zum Einrichten).
    func weiter() {
        anmeldung.verarbeite(.weiter)
        einladung = nil
        zielliste = nil
        zustand = nil
        letzteSendung = nil
        verbindungsstand = .unbekannt
        gewaehltesZiel = nil
        meldung = nil
        anmeldename = ""
        vergissAuftraege()
    }

    // MARK: Aufträge (Stufe 2, ADR-0111)

    /// Lädt die eigenen Aufträge, solange die Kopplung bestätigt ist. Eine abgewiesene Sitzung
    /// (401) beendet die Kopplung; alles andere lässt die Liste stehen.
    func ladeAuftraege() async {
        guard umgebung == .echt, phase.zeigtAuftraege, let verbindung else { return }
        let rueckmeldung = await verbindung.auftraege()
        guard rueckmeldung.istErfolg, let liste = Auftraege.liste(aus: rueckmeldung.daten) else {
            if rueckmeldung.status == 401 { await reagiere(auf: rueckmeldung) }
            return
        }
        guard phase.zeigtAuftraege else { return }
        uebernimm(liste)
    }

    /// Tippen auf einen Knopf einer eigenen Zeile (LLH-2154): Annehmen sendet sofort, Ablehnen und
    /// Erledigt öffnen erst die Rückfrage (`Zeilenschritt.rueckfrage`). Welche Knöpfe gelten,
    /// entscheidet der Kern (`Zeilenlage`).
    func tippe(
        _ schritt: Zeilenschritt, auftrag: HelferAuftrag, empfaenger: HelferAuftrag.Empfaenger
    ) async {
        let aktuell = lage(auftrag, empfaenger: empfaenger)
        guard aktuell.kannTippen, aktuell.knoepfe.contains(schritt) else { return }
        guard schritt.rueckfrage != nil else {
            await fuehreAus(schritt, auftrag: auftrag, empfaenger: empfaenger, text: nil)
            return
        }
        rueckfrageText = ""
        rueckfrage = OffeneRueckfrage(
            auftragId: auftrag.id, empfaengerId: empfaenger.id, schritt: schritt)
    }

    /// Bestätigen in der Rückfrage. `ziel` und `text` nimmt die Seite beim Tippen mit, weil das
    /// Schließen der Rückfrage sie sofort leert.
    func bestaetige(_ ziel: OffeneRueckfrage, text: String) async {
        if rueckfrage == ziel { rueckfrage = nil }
        guard let auftrag = auftrag(ziel.auftragId),
            let zeile = auftrag.recipients.first(where: { $0.id == ziel.empfaengerId })
        else { return }
        await fuehreAus(ziel.schritt, auftrag: auftrag, empfaenger: zeile, text: text)
    }

    /// „Abbrechen“ in der Rückfrage: nichts wird gesendet.
    func brichRueckfrageAb() {
        rueckfrage = nil
        rueckfrageText = ""
    }

    /// Sendet einen Schritt. Ohne Netz oder bei einem Serverfehler steht „Bitte über Funk
    /// bestätigen“ an der Zeile, vorgemerkt wird nichts (ADR-0111). Ein 422 (aufgehoben,
    /// vollzogen, falscher Zustand) lädt die Liste neu und zeigt den Text des Servers, solange die
    /// Zeile noch Knöpfe hat; 401 beendet die Kopplung.
    func fuehreAus(
        _ schritt: Zeilenschritt, auftrag: HelferAuftrag, empfaenger: HelferAuftrag.Empfaenger,
        text: String?
    ) async {
        let id = empfaenger.id
        let aktuell = lage(auftrag, empfaenger: empfaenger)
        guard aktuell.kannTippen, aktuell.knoepfe.contains(schritt) else { return }
        schrittfehler[id] = nil
        schrittLaeuft[id] = schritt
        defer { schrittLaeuft[id] = nil }
        if umgebung == .test {
            nachSchritt(Beispiel.nach(schritt, auftrag: auftrag, empfaenger: id, text: text), zeile: id)
            return
        }
        guard let verbindung else {
            schrittfehler[id] = AuftragAnzeige.schrittFehlgeschlagen
            return
        }
        let rueckmeldung = await verbindung.schritt(
            schritt, auftrag: auftrag.id, empfaenger: id, text: text)
        if rueckmeldung.istErfolg, let neu = Auftraege.auftrag(aus: rueckmeldung.daten) {
            nachSchritt(neu, zeile: id)
        } else if rueckmeldung.status == 422 {
            schrittfehler[id] = rueckmeldung.fehlertext ?? AuftragAnzeige.schrittFehlgeschlagen
            await ladeAuftraege()
        } else {
            schrittfehler[id] = AuftragAnzeige.schrittFehlgeschlagen
            if rueckmeldung.status == 401 { await reagiere(auf: rueckmeldung) }
        }
    }

    /// „Frei“ ohne Auftrag (LLH-2156, ein Tipp ohne Rückfrage): meldet Ziel und zugeordnete Person
    /// frei. Danach steht „Frei gemeldet“ mit der Uhrzeit darunter; ohne Netz oder bei einem
    /// Serverfehler „Bitte über Funk melden“, vorgemerkt wird nichts (wie bei den Zeilenschritten).
    /// 409 (inzwischen ein Auftrag angenommen) lädt die Liste neu, der Knopf verschwindet.
    func frei() async {
        guard !freiSendet else { return }
        freiStand = nil
        freiSendet = true
        defer { freiSendet = false }
        if umgebung == .test {
            freiStand = AuftragAnzeige.freiStand(um: Date())
            return
        }
        guard let verbindung else {
            freiStand = AuftragAnzeige.freiFehlgeschlagen
            return
        }
        let rueckmeldung = await verbindung.frei()
        if rueckmeldung.istErfolg {
            freiStand = AuftragAnzeige.freiStand(um: Date())
        } else if rueckmeldung.status == 409 {
            freiStand = rueckmeldung.fehlertext ?? AuftragAnzeige.freiFehlgeschlagen
            await ladeAuftraege()
        } else if rueckmeldung.status == 403 {
            freiStand = rueckmeldung.fehlertext ?? AuftragAnzeige.freiFehlgeschlagen
        } else {
            freiStand = AuftragAnzeige.freiFehlgeschlagen
            if rueckmeldung.status == 401 { await reagiere(auf: rueckmeldung) }
        }
    }

    /// Was eine Zeile zeigt: Stand vom Server, Knöpfe, laufender und gescheiterter Schritt.
    func lage(_ auftrag: HelferAuftrag, empfaenger: HelferAuftrag.Empfaenger) -> Zeilenlage {
        Zeilenlage(
            stand: Schrittstand.aus(auftrag, empfaenger: empfaenger),
            sendet: schrittLaeuft[empfaenger.id], fehler: schrittfehler[empfaenger.id])
    }

    /// Antwort eines angekommenen Schritts: übernehmen, Haptik an der Zeile.
    private func nachSchritt(_ neu: HelferAuftrag, zeile id: Int64) {
        schrittErfolge[id, default: 0] += 1
        ersetze(neu)
    }

    func auftrag(_ id: Int64) -> HelferAuftrag? {
        auftraege.first { $0.id == id }
    }

    /// Ein Push bei offener App (`willPresent`): Aufträge und Alarme neu laden.
    func pushEmpfangen() {
        Task { await ladeAuftraege() }
        Task { await ladeAlarme() }
    }

    /// Tippen auf eine Mitteilung: den Auftrag öffnen und die Liste neu laden. Beim Kaltstart mit
    /// gespeicherter Kopplung ist die Phase noch `.unbestaetigt`, bis der Zustand des Servers da ist;
    /// dann wartet das Tippen bis zum nächsten Phasenwechsel (`nachWechsel`), was der Kern
    /// entscheidet (`Phase.meldungstipp`). Ohne Kopplung gibt es keine Aufträge.
    func meldungAngetippt(auftrag: Int64?) {
        switch phase.meldungstipp {
        case .oeffnen:
            wartenderTipp = nil
            if let auftrag { geoeffneterAuftrag = auftrag }
            Task { await ladeAuftraege() }
        case .warten:
            wartenderTipp = .some(auftrag)
        case .verwerfen:
            wartenderTipp = nil
        }
    }

    /// Fragt nach Mitteilungen (nur, solange nicht entschieden), holt das Token und meldet Kennung,
    /// Token und Schlüssel mit `PUT /api/devices/me/push` an; einmal je Lauf und nach jedem
    /// neuen Token. Abgelehnt → Hinweis, nichts an den Server.
    func meldePushAn() async {
        guard umgebung == .echt, phase.gekoppelt, let verbindung else { return }
        let erlaubt = await Mitteilungen.erlaubtOderFragen()
        mitteilungenAus = !erlaubt
        let kritisch = await Mitteilungen.kritisch()
        guard erlaubt, !pushGemeldet || kritisch != kritischGemeldet else { return }
        guard let token = try? await Geraetetoken.anfordern(),
            let anmeldung = Pushschluessel.anmeldung(token: token, kritisch: kritisch),
            phase.gekoppelt, self.verbindung === verbindung
        else { return }
        let rueckmeldung = await verbindung.meldePushAn(anmeldung)
        if rueckmeldung.istErfolg {
            pushGemeldet = true
            kritischGemeldet = kritisch
        } else if rueckmeldung.status == 401 {
            await reagiere(auf: rueckmeldung)
        }
    }

    /// Ob Mitteilungen erlaubt sind; erst in den Einstellungen erlaubt, meldet die App neu an.
    private func pruefeMitteilungen() async {
        guard umgebung == .echt, phase.gekoppelt else { return }
        let vorher = mitteilungenAus
        mitteilungenAus = await Mitteilungen.freigabe() == .verweigert
        if vorher, !mitteilungenAus {
            await meldePushAn()
        } else if pushGemeldet, !mitteilungenAus,
            await Mitteilungen.kritisch() != kritischGemeldet
        {
            // Critical Alerts in den Einstellungen geändert: der Server soll es wissen.
            await meldePushAn()
        }
    }

    private func uebernimm(_ liste: [HelferAuftrag]) {
        auftraege = Auftraege.ordnen(liste)
        let zeilen = Set(auftraege.flatMap { $0.recipients.map(\.id) })
        schrittfehler = schrittfehler.filter { zeilen.contains($0.key) }
        // Gilt der Schritt der offenen Rückfrage nicht mehr (aufgehoben, anderswo erledigt), geht
        // sie zu.
        if let offen = rueckfrage {
            let gilt = auftraege.first { $0.id == offen.auftragId }.flatMap { a in
                a.recipients.first { $0.id == offen.empfaengerId }.map {
                    Schrittstand.aus(a, empfaenger: $0).knoepfe.contains(offen.schritt)
                }
            }
            if gilt != true { brichRueckfrageAb() }
        }
    }

    private func ersetze(_ neu: HelferAuftrag) {
        uebernimm(auftraege.map { $0.id == neu.id ? neu : $0 })
    }

    private func vergissAuftraege() {
        auftraege = []
        schrittLaeuft = [:]
        schrittfehler = [:]
        schrittErfolge = [:]
        freiStand = nil
        rueckfrage = nil
        rueckfrageText = ""
        geoeffneterAuftrag = nil
        wartenderTipp = nil
    }

    // MARK: Antworten

    /// Antwort des Servers auf eine Sendung des Ortungsdienstes.
    private func verarbeite(_ antwort: Antwort, grund: String?) {
        if antwort == .stoppen, phase.gekoppelt, kopplungUeberHeimat {
            // Erst den Grund bei der Heimat erfragen (LLH-2455), dann beenden.
            Task { await antwortet(antwort, grund: grund) }
            return
        }
        switch antwort {
        case .weiter:
            letzteSendung = Date()
            verbindungsstand = .verbunden
        case .warten:
            verbindungsstand = .verbunden
        case .wiederholen, .verwerfen, .stoppen, .ruhen, .ohneOrtung:
            break
        }
        let vorher = phase
        anmeldung.verarbeite(.antwort(antwort, grund: grund))
        nachWechsel(von: vorher)
        pruefeOrtungswunsch()
        if anmeldung.ortet { aktivitaet?.aktualisiere(aktivitaetsstand) }
    }

    /// Eine Antwort außerhalb der Sendungen: 401, 403 und 404 beenden die Kopplung, ein 403 mit
    /// `Ruhegrund` lässt sie ruhen, 403 `tracking_not_requested` nimmt nur die Ortung.
    private func reagiere(auf rueckmeldung: Rueckmeldung) async {
        let antwort = rueckmeldung.antwort
        guard antwort == .stoppen || antwort == .ruhen || antwort == .ohneOrtung, phase.gekoppelt
        else { return }
        await antwortet(antwort, grund: rueckmeldung.grund)
    }

    /// Eine Antwort in den Automaten geben. Beendet sie die Kopplung, fragt die App vorher kurz die
    /// Heimat nach dem Grund (`last_end_reason`, höchstens `endgrundFrist`): Ein 401 nennt keinen,
    /// der Server hat die Sitzung schon gelöscht (LLH-2455).
    private func antwortet(_ antwort: Antwort, grund: String?) async {
        var endgrund: String?
        if antwort == .stoppen, phase.gekoppelt { endgrund = await endgrundDerHeimat() }
        let vorher = phase
        anmeldung.verarbeite(.antwort(antwort, grund: grund))
        if let endgrund { anmeldung.verarbeite(.endeErklaert(grund: endgrund)) }
        nachWechsel(von: vorher)
        pruefeOrtungswunsch()
    }

    /// Wie lange die App am Ende einer Kopplung auf die Heimat wartet.
    static let endgrundFrist: Duration = .seconds(3)

    /// Grund, den die Heimat zum Ende der Kopplung nennt, oder nil (Kopplung per Einsatz-QR, andere
    /// Stelle, kein Grund, Fehler, Frist vorbei).
    private func endgrundDerHeimat() async -> String? {
        guard kopplungUeberHeimat, let heimat, verbindung?.server == heimat,
            let heimatverbindung = heimatverbindung()
        else { return nil }
        let anfrage = Task { await heimatverbindung.geraet() }
        let frist = Task {
            try? await Task.sleep(for: Self.endgrundFrist)
            anfrage.cancel()
        }
        let selbst = await anfrage.value
        frist.cancel()
        guard selbst.istErfolg else { return nil }
        return selbst.dekodiert(GeraetSelbst.self)?.lastEndReason
    }

    /// Während der Ruhe: alle `Ruhegrund.pruefabstandS` Sekunden den eigenen Zustand holen (eine
    /// neue Rolle beendet `.keineRolle`), bei `.ortungAus` dazu fortsetzen ohne Position (`{paused:
    /// false}`); erst ein angenommenes Fortsetzen beendet die Ruhe.
    private func starteRuhePruefung() {
        ruhePruefung?.cancel()
        guard umgebung == .echt else { return }
        ruhePruefung = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(Ruhegrund.pruefabstandS))
                guard !Task.isCancelled, let self else { return }
                await self.pruefeRuhe()
            }
        }
    }

    private func pruefeRuhe() async {
        await aktualisiereZustand()
        guard case .ruht(let grund) = phase, grund.pruefeMitFortsetzen, let verbindung else {
            return
        }
        let rueckmeldung = await verbindung.pausiere(false)
        guard case .ruht = phase else { return }
        switch rueckmeldung.antwort {
        case .weiter, .warten, .ruhen, .stoppen, .ohneOrtung:
            await antwortet(rueckmeldung.antwort, grund: rueckmeldung.grund)
        case .wiederholen, .verwerfen:
            break
        }
    }

    /// Eigener Zustand vom Server (Abfrage im Vordergrund und nach dem Start der App). Mit
    /// gespeicherter Kopplung beginnt die App in `.unbestaetigt` (`startphase`); eine abgewiesene
    /// Sitzung (401) beim Start führt also zu „Beendet“.
    func aktualisiereZustand() async {
        guard umgebung == .echt, let verbindung else { return }
        let rueckmeldung = await verbindung.zustand()
        guard rueckmeldung.istErfolg, let neu = rueckmeldung.dekodiert(Zustand.self) else {
            if rueckmeldung.antwort == .stoppen {
                if phase.gekoppelt {
                    await reagiere(auf: rueckmeldung)
                } else {
                    // Sitzung ohne Kopplung ungültig: vergessen, auch ein wartendes Tippen.
                    Sitzungsablage.loeschen()
                    self.verbindung = nil
                    wartenderTipp = nil
                }
            }
            return
        }
        zustand = neu
        let vorher = phase
        anmeldung.verarbeite(.zustand(neu.state, grund: neu.reason, rolle: neu.rolle))
        if neu.paused, phase == .aktiv {
            // Pausiert aus der Live-Aktivität, während die App nicht lief.
            anmeldung.verarbeite(.pausiert)
            stoppeOrtung()
        } else if !neu.paused, phase == .pausiert {
            // Die Pause erreichte den Server nicht: nachholen.
            _ = await verbindung.pausiere(true)
        }
        nachWechsel(von: vorher)
        pruefeOrtungswunsch()
    }

    /// Wirkungen eines Phasenwechsels: Bestätigung melden, Ruhe beginnen und beenden, am Ende alles
    /// abräumen.
    private func nachWechsel(von vorher: Phase) {
        guard phase != vorher else { return }
        if let tipp = wartenderTipp, phase.meldungstipp != .warten {
            meldungAngetippt(auftrag: tipp)
        }
        if vorher == .unbestaetigt, phase.gekoppelt {
            // Vorgemerkte Sichtungen gehen jetzt an den Einsatz der Kopplung (LLH-2447).
            sichtung.kopplungBestaetigt()
        }
        if vorher == .unbestaetigt, phase == .aktiv {
            bestaetigungen += 1
            aktivitaet?.aktualisiere(aktivitaetsstand)
            Task { await ladeAuftraege() }
        }
        let ruhteVorher: Bool
        if case .ruht = vorher { ruhteVorher = true } else { ruhteVorher = false }
        if case .ruht = phase {
            // Ohne Ortung keine Live-Aktivität; die Kopplung und die Sitzung bleiben.
            stoppeOrtung()
            aktivitaet?.beende()
            if !ruhteVorher { starteRuhePruefung() }
        } else if ruhteVorher {
            ruhePruefung?.cancel()
            ruhePruefung = nil
            if anmeldung.ortet {
                if imVordergrund { starteOrtung() } else { startNachRuhe = true }
            }
        }
        if case .beendet = phase { raeumeAb() }
    }

    private func raeumeAb() {
        stoppeOrtung()
        aktivitaet?.beende()
        abfrage?.cancel()
        abfrage = nil
        ruhePruefung?.cancel()
        ruhePruefung = nil
        startNachRuhe = false
        Sitzungsablage.loeschen()
        verbindung = nil
        kopplungUeberHeimat = false
        // Ein Weg der Sichtung über die Kopplung ist zu; die Patienten bleiben am Handy.
        sichtung.kopplungBeendet()
        // Der Server löscht die Push-Anmeldung mit der Kopplung; hier fallen Kennung und Schlüssel.
        if umgebung == .echt { Pushschluessel.loeschen() }
        pushGemeldet = false
        vergissAuftraege()
        // Ein geteiltes Gerät vergisst die Person mit dem Ende der Kopplung.
        entwurf = Profilentwurf()
        profilfehler = nil
        michOrten = false
        personOrten = false
        rausFragen = false
        ortungVerweigert = false
    }

    // MARK: Anzeige

    var einsatzname: String { zustand?.incident.name ?? "Einsatz" }
    var zielname: String { zustand?.target?.name ?? gewaehltesZiel?.name ?? "Ohne Ziel" }
    var servername: String { (einladung?.server ?? verbindung?.server)?.host() ?? "" }
    /// Host der Heimat für den Kopf von Zuhause.
    var heimatname: String { heimat?.host() ?? "" }

    private var aktivitaetsstand: OrtungAttribute.ContentState {
        OrtungAttribute.ContentState(
            letzteSendung: letzteSendung, pausiert: phase == .pausiert,
            wartet: phase == .unbestaetigt)
    }

    /// Text für eine abgewiesene Anfrage (`Anzeige.meldung` im Kern).
    static func text(fuer rueckmeldung: Rueckmeldung) -> String {
        Anzeige.meldung(
            status: rueckmeldung.status, grund: rueckmeldung.grund,
            fehlertext: rueckmeldung.fehlertext)
    }

    // MARK: Testzustand

    /// Seiten mit Beispieldaten für die Bildschirmbilder (`Testzustand` im Kern): ohne Netz und
    /// ohne Ablage.
    private func zeige(_ testzustand: HelferKern.Testzustand) {
        let einladung = Beispiel.einladung
        heimat = Beispiel.heimat
        orgName = "DRK Musterstadt"
        profil = Beispiel.profil
        switch testzustand {
        case .willkommen:
            heimat = nil
            profil = nil
        case .heimat:
            heimat = nil
            profil = nil
            anmeldung.verarbeite(.eingerichtet(.eigen))
        case .profil:
            profil = nil
            anmeldung.verarbeite(.eingerichtet(.eigen))
            anmeldung.verarbeite(.heimatGesetzt(profilNoetig: true))
            freischaltung = .beantragt
            beantragtAm = Beispiel.beantragtAm
            katalog = Beispiel.katalog
            // Die Seite liest ihre Felder aus dem Profil; Beispielwerte wie im Seitenentwurf.
            profil = Beispiel.profil
        case .zuhauseWartet:
            anmeldung = HelferKern.Anmeldung(phase: .zuhause)
            freischaltung = .beantragt
            beantragtAm = Beispiel.beantragtAm
        case .zuhause, .zuhauseLeer, .dabei, .dabeiGeteilt, .alarmierung, .alarmierungHinweis, .alarm,
            .alarmBeantwortet, .alarmUeberBlatt:
            anmeldung = HelferKern.Anmeldung(phase: .zuhause)
            freischaltung = .freigeschaltet
            katalog = Beispiel.katalog
            einsaetze = testzustand == .zuhauseLeer ? [] : Beispiel.einsaetze()
            einsaetzeStand = Date()
            if testzustand == .dabeiGeteilt {
                nutzung = .geteilt
                profil = nil
            }
            if testzustand == .dabei || testzustand == .dabeiGeteilt || testzustand == .alarmUeberBlatt,
                let erster = einsaetze.first
            {
                anmeldung.verarbeite(.dabeiGewaehlt(einsatzId: erster.id))
                dabeiZiele = Beispiel.dabeiZiele
            }
            // Alarmierung (ADR-0176): Karte an, mit Hinweis, und die Alarmseite offen und beantwortet.
            switch testzustand {
            case .alarmierung:
                alarmierungAn = true
            case .alarmierungHinweis:
                alarmierungAn = true
                alarmKritischFehlt = true
            case .alarmUeberBlatt:
                // Die Mitteilung kommt, wenn das Blatt schon steht.
                offeneAlarme = [Beispiel.alarm]
                Task {
                    try? await Task.sleep(for: .seconds(2))
                    self.oeffneAlarm(Beispiel.alarm.id)
                }
            case .alarm, .alarmBeantwortet:
                alarmierungAn = true
                let alarm = testzustand == .alarm ? Beispiel.alarm : Beispiel.alarm.mit(Alarme.sendung(.kommeIn(10))!)
                offeneAlarme = [alarm]
                oeffneAlarm(alarm.id)
                if testzustand == .alarmBeantwortet { alarmMeldung = AlarmAnzeige.angemeldet }
            default:
                break
            }
        case .anmelden:
            anmeldung = HelferKern.Anmeldung(phase: .zuhause)
            anmeldung.verarbeite(.gescannt(einladung))
            self.einladung = einladung
            zielliste = Beispiel.zielliste
            gewaehltesZiel = Beispiel.zielliste.targets.first
            michOrten = true
        case .sichtungZuhause, .sichtenNummer, .sichtenKategorie, .sichtenGespeichert,
            .sichtungUebersicht, .sichtungPatient, .sichtungBeenden, .sichtungSenden, .sichtungVerbunden,
            .sichtungVorgemerkt, .sichtungNichtZustellbar, .sichtungBeimElw, .sichtenLage, .sichtenGefuehrt, .sichtenVorschlag,
            .sichtungVorsichtung, .sichtungHubstand, .sichtungStorniert:
            anmeldung = HelferKern.Anmeldung(phase: .zuhause)
            freischaltung = .freigeschaltet
            katalog = Beispiel.katalog
            einsaetze = Array(Beispiel.einsaetze().prefix(1))
            einsaetzeStand = Date()
            sichtung.zeige(testzustand)
        case .wartet, .angemeldet, .raus, .pausiert, .ruht, .beendet, .auftraege,
            .mitteilungenAus, .auftragOffen, .auftragAngenommen, .auftragAblehnen,
            .auftragErledigen, .auftragAbgelehnt, .auftragErledigt, .auftragAufgehoben,
            .schrittFehler, .freiGemeldet:
            anmeldung = HelferKern.Anmeldung(phase: .zuhause)
            anmeldung.verarbeite(.gescannt(einladung))
            self.einladung = einladung
            zielliste = Beispiel.zielliste
            gewaehltesZiel = Beispiel.zielliste.targets.first
            anmeldung.verarbeite(.eingeloest())
            anmeldename = Beispiel.profil.name
            zustand = Beispiel.zustand(state: "unbestaetigt")
            ortungLaeuft = true
            if testzustand == .wartet { return }
            anmeldung.verarbeite(.bestaetigt)
            zustand = Beispiel.zustand(state: "aktiv")
            letzteSendung = Date().addingTimeInterval(-12)
            verbindungsstand = .verbunden
            if testzustand == .raus { rausFragen = true }
            if testzustand == .pausiert {
                anmeldung.verarbeite(.pausiert)
                ortungLaeuft = false
            }
            if testzustand == .ruht {
                // Bestätigt ohne Ortungsgerät und ohne Person (Entscheidung 7 der Spec).
                let ohneRolle = Rolle(isTracker: false, personId: nil)
                anmeldung.verarbeite(.zustand("aktiv", grund: nil, rolle: ohneRolle))
                ortungLaeuft = false
            }
            if testzustand == .beendet {
                anmeldung.verarbeite(
                    .zustand("beendet", grund: Grund.einsatzBeendet.wire, rolle: Beispiel.zustand(state: "aktiv").rolle))
                ortungLaeuft = false
            }
            zeigeAuftraege(testzustand)
        }
    }

    private func zeigeAuftraege(_ testzustand: HelferKern.Testzustand) {
        func oeffne(_ id: Int64) {
            uebernimm(Beispiel.auftraege)
            geoeffneterAuftrag = id
        }
        func frage(_ schritt: Zeilenschritt, _ id: Int64) {
            oeffne(id)
            guard let zeile = auftrag(id)?.recipients.first else { return }
            rueckfrage = OffeneRueckfrage(auftragId: id, empfaengerId: zeile.id, schritt: schritt)
        }
        switch testzustand {
        case .auftraege:
            uebernimm(Beispiel.auftraege)
        case .mitteilungenAus:
            mitteilungenAus = true
        case .auftragOffen:
            oeffne(Beispiel.offenerAuftrag)
        case .auftragAngenommen:
            oeffne(Beispiel.angenommenerAuftrag)
        case .auftragAblehnen:
            frage(.ablehnen, Beispiel.offenerAuftrag)
        case .auftragErledigen:
            frage(.erledigt, Beispiel.angenommenerAuftrag)
        case .auftragAbgelehnt:
            oeffne(Beispiel.abgelehnterAuftrag)
        case .auftragErledigt:
            oeffne(Beispiel.erledigterAuftrag)
        case .auftragAufgehoben:
            oeffne(Beispiel.aufgehobenerAuftrag)
        case .freiGemeldet:
            freiStand = AuftragAnzeige.freiStand(um: Date())
        case .schrittFehler:
            oeffne(Beispiel.offenerAuftrag)
            if let zeile = auftrag(Beispiel.offenerAuftrag)?.recipients.first {
                schrittfehler[zeile.id] = AuftragAnzeige.schrittFehlgeschlagen
            }
        default:
            break
        }
    }
}

/// Beispieldaten für Tests und Bildschirmbilder (Übungslagen, keine echten Personen oder Orte).
enum Beispiel {
    static let einladung = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")

    static let heimat = URL(string: "https://hub.musterstadt.example/")!

    static let profil = Profil(
        name: "Max Mustermann", qualifikationen: ["Sanitätshelfer/in", "Betreuungshelfer/in"],
        telefon: "0151 2345678")

    static let katalog = [
        Qualifikation(id: 1, label: "Sanitätshelfer/in"),
        Qualifikation(id: 2, label: "Betreuungshelfer/in"),
        Qualifikation(id: 3, label: "Rettungssanitäter/in"),
        Qualifikation(id: 4, label: "Führerschein C1"),
    ]

    /// 04.12. 09:42 Ortszeit wie im Seitenentwurf; das Datum ist für das Bild egal.
    static var beantragtAm: Date { Date().addingTimeInterval(-3 * 3600) }

    /// Zeit des Servers (UTC, `yyyy-MM-dd HH:mm:ss`) `sekunden` vor jetzt.
    static func serverzeit(vor sekunden: TimeInterval) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "UTC")
        format.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return format.string(from: Date().addingTimeInterval(-sekunden))
    }

    /// Drei Karten wie im Seitenentwurf: führendes ELW nicht erreichbar, eigener Einsatz, Spiegel
    /// ohne Vermittlung („Nur vor Ort per QR“).
    static func einsaetze() -> [HeimatEinsatz] {
        [
            HeimatEinsatz(
                id: 1, keyword: "ÜBUNG – Starkregen Musterstadt", location: "Musterstadt, Innenstadt",
                startedAt: serverzeit(vor: 2 * 3600), ledBy: "ELW 1", relayed: true, reachable: false,
                relaySupported: true),
            HeimatEinsatz(
                id: 2, keyword: "Sanitätsdienst Stadtfest", location: "Marktplatz Musterstadt",
                startedAt: serverzeit(vor: 45 * 60), ledBy: "Hub Musterstadt", relayed: false,
                reachable: true, relaySupported: true),
            HeimatEinsatz(
                id: 3, keyword: "Betreuung Notunterkunft Schule Nord", location: "Musterstadt-Nord",
                startedAt: serverzeit(vor: 26 * 3600), ledBy: "ELW 2", relayed: true, reachable: true,
                relaySupported: false),
        ]
    }

    static let dabeiZiele = Zielliste(
        targets: zielliste.targets, trackingAllowed: true, personTrackingAllowed: true)

    static let zielliste = Zielliste(
        targets: [
            ZielOption(
                kind: "unit", id: 1, name: "San-Trupp 2", callSign: "Rotkreuz Musterstadt 72/2",
                signFunction: "Sanitätsdienst", signOrganization: "DRK"),
            ZielOption(
                kind: "vehicle", id: 7, name: "Rotkreuz Musterstadt 72/83-1", callSign: nil,
                signFunction: "Krankentransport", signOrganization: "DRK"),
            ZielOption(
                kind: "unit", id: 3, name: "Betreuungsgruppe", callSign: nil,
                signFunction: "Betreuung", signOrganization: "DRK"),
        ],
        trackingAllowed: true, personTrackingAllowed: true)

    static func zustand(state: String) -> Zustand {
        Zustand(
            state: state, reason: nil,
            incident: .init(id: 42, name: "Stadtfest Musterstadt"),
            target: .init(kind: "unit", id: 1, name: "San-Trupp 2"),
            person: state == "aktiv" ? .init(id: 5, name: "Max Mustermann") : nil,
            isTracker: true, trackingRequested: true, paused: false,
            expiresAt: "2026-11-25 22:00:00", serverTime: "2026-11-25 14:00:00")
    }

    /// Alarm „ÜBUNG“ an Einsatz 42 (Zeit in UTC wie vom Server).
    static let alarm = HelferAlarm(
        id: 3, incidentId: 42, keyword: "ÜBUNG – Starkregen, Keller unter Wasser",
        location: "Musterstadt, Marktplatz 1", text: "Sandsäcke füllen am Bauhof, Treffpunkt Tor 2",
        triggeredAt: "2026-11-25 13:58:00")

    static let offenerAuftrag: Int64 = 7
    static let angenommenerAuftrag: Int64 = 8
    static let erledigterAuftrag: Int64 = 6
    static let abgelehnterAuftrag: Int64 = 4
    static let aufgehobenerAuftrag: Int64 = 5

    /// Fünf Aufträge an San-Trupp 2: neu mit allen Angaben (sofort), angenommen, erledigt,
    /// abgelehnt mit Grund, aufgehoben. Zeiten in UTC wie vom Server.
    static let auftraege: [HelferAuftrag] = [
        HelferAuftrag(
            id: 7, number: 5, text: "Verletzte Person am Bereitstellungsraum Nord versorgen",
            situation: "Person gestürzt, ansprechbar, blutende Platzwunde am Kopf",
            intent: "Erstversorgung, dann Übergabe an den Rettungsdienst",
            location: "Bereitstellungsraum Nord, Zufahrt B", locationLat: 50.1109,
            locationLon: 8.6821, route: "Über Tor 2, dann links am Sanitätszelt vorbei",
            time: "Sofort", means: "Sanitätsrucksack, Trage",
            communication: "Kanal 31, ELW über Rotkreuz Musterstadt 10/1",
            safety: "Fahrzeugverkehr an der Zufahrt, Warnweste tragen", priority: "sofort",
            deadlineAt: "2026-11-25 13:45:00", issuedAt: "2026-11-25 13:32:00",
            recipients: [.init(id: 101, kind: "unit", label: "San-Trupp 2")]),
        HelferAuftrag(
            id: 8, number: 4, text: "Getränke zur Ausgabestelle Ost bringen",
            location: "Ausgabestelle Ost", means: "Bollerwagen, zwei Kisten Wasser",
            priority: "dringend", issuedAt: "2026-11-25 13:20:00", execution: "in_progress",
            recipients: [
                .init(
                    id: 103, kind: "unit", label: "San-Trupp 2",
                    acknowledgedAt: "2026-11-25 13:22:00", acknowledgedBy: "Max M., San-Trupp 2",
                    acceptedAt: "2026-11-25 13:22:00")
            ]),
        HelferAuftrag(
            id: 6, number: 3, text: "Sanitätsrucksack am Zelt 3 auffüllen",
            location: "Zelt 3, Festplatz Nord", issuedAt: "2026-11-25 13:05:00",
            execution: "done",
            recipients: [
                .init(
                    id: 99, kind: "unit", label: "San-Trupp 2",
                    acknowledgedAt: "2026-11-25 13:06:00", acceptedAt: "2026-11-25 13:06:00",
                    doneAt: "2026-11-25 13:15:00", report: "Aufgefüllt, Verbandmaterial knapp")
            ]),
        HelferAuftrag(
            id: 4, number: 2, text: "Streife über den Festplatz Süd",
            location: "Festplatz Süd", issuedAt: "2026-11-25 12:50:00",
            recipients: [
                .init(
                    id: 97, kind: "unit", label: "San-Trupp 2",
                    acknowledgedAt: "2026-11-25 12:52:00", declinedAt: "2026-11-25 12:52:00",
                    declineReason: "Trupp gebunden, Patient in Versorgung")
            ]),
        HelferAuftrag(
            id: 5, number: 1, text: "Absperrung Parkplatz West besetzen", priority: "dringend",
            issuedAt: "2026-11-25 12:40:00", cancelledAt: "2026-11-25 12:55:00",
            recipients: [.init(id: 98, kind: "unit", label: "San-Trupp 2")]),
    ]

    /// Der Auftrag nach einem Schritt im Testzustand, ungefähr wie der Server ihn zurückgäbe:
    /// Annehmen und Ablehnen quittieren mit, die erste Annahme setzt „in Bearbeitung“, die letzte
    /// offene erledigte Zeile den Auftrag auf erledigt; eine leere Rückmeldung wird „Erledigt“.
    static func nach(
        _ schritt: Zeilenschritt, auftrag a: HelferAuftrag, empfaenger id: Int64, text: String?
    ) -> HelferAuftrag {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "UTC")
        format.dateFormat = "yyyy-MM-dd HH:mm:ss"
        let jetzt = format.string(from: Date())
        let text = schritt.meldung(text)?.text
        let zeilen = a.recipients.map { z -> HelferAuftrag.Empfaenger in
            guard z.id == id else { return z }
            let quittiert = z.acknowledgedAt ?? jetzt
            switch schritt {
            case .annehmen:
                return .init(
                    id: z.id, kind: z.kind, label: z.label, acknowledgedAt: quittiert,
                    acknowledgedBy: z.acknowledgedBy, acceptedAt: jetzt)
            case .ablehnen:
                return .init(
                    id: z.id, kind: z.kind, label: z.label, acknowledgedAt: quittiert,
                    acknowledgedBy: z.acknowledgedBy, declinedAt: jetzt, declineReason: text)
            case .erledigt:
                return .init(
                    id: z.id, kind: z.kind, label: z.label, acknowledgedAt: quittiert,
                    acknowledgedBy: z.acknowledgedBy, acceptedAt: z.acceptedAt, doneAt: jetzt,
                    report: text ?? "Erledigt")
            }
        }
        var vollzug = a.execution
        if schritt == .annehmen, vollzug == Vollzug.offen.rawValue {
            vollzug = Vollzug.inArbeit.rawValue
        }
        if schritt == .erledigt,
            zeilen.allSatisfy({ $0.doneAt != nil || $0.declinedAt != nil })
        {
            vollzug = Vollzug.erledigt.rawValue
        }
        return HelferAuftrag(
            id: a.id, number: a.number, text: a.text, situation: a.situation, intent: a.intent,
            location: a.location, locationLat: a.locationLat, locationLon: a.locationLon,
            route: a.route, time: a.time, means: a.means, communication: a.communication,
            safety: a.safety, priority: a.priority, deadlineAt: a.deadlineAt,
            issuedAt: a.issuedAt, cancelledAt: a.cancelledAt, execution: vollzug,
            recipients: zeilen)
    }
}

/// Rückfrage eines Org-Links (LLH-2456); `angemeldet`: nur der Hinweis „Das geht erst nach „Ich
/// bin raus““.
struct OrgLinkFrage: Equatable {
    let org: OrgEinladung
    let link: String
    let angemeldet: Bool
}
