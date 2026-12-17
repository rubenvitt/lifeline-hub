/// Phase der Helfer-App (Spec „Die Helfer-App“, „Logik im Kern“; eigenes Handy:
/// `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, „Die Helfer-App“):
/// `einrichten` → `heimatWaehlen` → (`profilBearbeiten`) → `zuhause`; von dort über `dabei` oder einen
/// Einsatz-QR (`anmelden`) → `unbestaetigt` → `aktiv` ⇄ `pausiert` → `beendet` → `zuhause`;
/// `aktiv` ⇄ `ruht`, solange die Kopplung besteht, aber nicht orten darf. Gegenstück `Phase` in
/// `android/helferkern`.
public enum Phase: Equatable, Sendable {
    /// Noch nicht eingerichtet: Seite „Willkommen“ („Los geht's“ oder „Das ist ein geteiltes Gerät“).
    case einrichten
    /// Seite „Heimat“: Org-QR scannen oder Adresse eingeben. `ersteinrichtung`: aus „Willkommen“
    /// (Zurück führt dorthin), sonst aus dem Menü „Heimat ändern“ (Zurück führt nach Zuhause).
    case heimatWaehlen(ersteinrichtung: Bool)
    /// Seite „Profil“ („Wer bist du?“). Bei der `ersteinrichtung` ist das Profil Pflicht, ohne
    /// Zurück-Knopf; die Zurück-Geste (Android) führt zur Heimat. Aus dem Menü „Profil“ führt
    /// Zurück nach Zuhause.
    case profilBearbeiten(ersteinrichtung: Bool)
    /// Seite „Zuhause“: Heimat, Freischaltung und „Laufende Einsätze“, keine Kopplung.
    case zuhause
    /// Blatt „Ich bin dabei“ über Zuhause für den Einsatz `einsatzId` der Heimat.
    case dabei(einsatzId: Int64)
    /// Einladung gelesen, noch nicht eingelöst: Bildschirm „Anmelden“.
    case anmelden(HelferZiel)
    /// Eingelöst, die Leitung hat noch nicht bestätigt (Wire `unbestaetigt`): Bildschirm „Wartet“.
    case unbestaetigt
    /// Bestätigt: Bildschirm „Angemeldet“; die Ortung läuft, wenn die Kraft sie gewünscht hat
    /// (`Anmeldung.ortet`).
    case aktiv
    /// Die Kraft hat die Ortung pausiert.
    case pausiert
    /// Bestätigt, aber ohne Ortung (`Ruhegrund`): Bildschirm „Angemeldet – Ortung ruht“. Der
    /// Dienst ist aus, Kopplung und Sitzung bleiben; die App prüft alle `Ruhegrund.pruefabstandS`
    /// Sekunden.
    case ruht(Ruhegrund)
    /// Die Anmeldung ist vorbei: Bildschirm „Beendet“ mit Grund.
    case beendet(Grund)

    /// Ob die Phase orten lässt: ab dem Einlösen, solange die Kopplung besteht und nicht pausiert
    /// ist (ADR-0101). Ob der Dienst wirklich ortet, sagt `Anmeldung.ortet` (mit dem Ortungswunsch).
    public var ortet: Bool {
        switch self {
        case .unbestaetigt, .aktiv: true
        case .einrichten, .heimatWaehlen, .profilBearbeiten, .zuhause, .dabei, .anmelden, .pausiert,
            .ruht, .beendet:
            false
        }
    }

    /// Ob eine Kopplung am Server besteht (eingelöst und nicht beendet).
    public var gekoppelt: Bool {
        switch self {
        case .unbestaetigt, .aktiv, .pausiert, .ruht: true
        case .einrichten, .heimatWaehlen, .profilBearbeiten, .zuhause, .dabei, .anmelden, .beendet:
            false
        }
    }
}

/// Was die Leitung dem Gerät beim Bestätigen gegeben hat (`is_tracker`, `person` aus
/// `GET /api/devices/me`): ohne beides sendet die App nichts (Entscheidung 7 der Spec).
/// `ortungGewuenscht` ist „Mich orten lassen“ der Kraft (`tracking_requested`, ältere Kopplungen
/// ohne Angabe: gewünscht); ohne Wunsch ortet die App nie und ruht auch nicht.
public struct Rolle: Equatable, Sendable {
    public let isTracker: Bool
    public let personId: Int64?
    public let ortungGewuenscht: Bool

    public init(isTracker: Bool, personId: Int64?, ortungGewuenscht: Bool = true) {
        self.isTracker = isTracker
        self.personId = personId
        self.ortungGewuenscht = ortungGewuenscht
    }

    public var darfOrten: Bool { isTracker || personId != nil }
}

/// Was der Anmeldung widerfährt; die App meldet es, der Automat entscheidet die neue Phase.
public enum Ereignis: Equatable, Sendable {
    /// „Los geht's“ (`Nutzung.eigen`) oder „Das ist ein geteiltes Gerät“ (`Nutzung.geteilt`).
    case eingerichtet(Nutzung)
    /// Die Heimat ist gespeichert (Org-QR beantragt oder Adresse eingegeben). `profilNoetig`:
    /// eigenes Handy ohne Profil; dann folgt die Seite „Profil“, sonst Zuhause.
    case heimatGesetzt(profilNoetig: Bool)
    /// „Speichern“ auf der Seite „Profil“ mit gültigem Profil (`Profil.pruefe()`).
    case profilGespeichert
    /// Menü „Profil“ am Zuhause.
    case profilOeffnen
    /// Menü „Heimat ändern“ am Zuhause.
    case heimatAendern
    /// „Ich bin dabei“ an einem Einsatz der Liste.
    case dabeiGewaehlt(einsatzId: Int64)
    /// Zurück (Knopf oder Geste) auf Heimat, Profil oder dem Blatt „Ich bin dabei“.
    case zurueck
    /// „Weiter“ auf der Seite „Beendet“.
    case weiter
    /// QR-Code gescannt, Deeplink geöffnet oder Code eingegeben.
    case gescannt(HelferZiel)
    /// Eingelöst (`POST /api/devices/helpers/redeem`) oder beigetreten (`POST
    /// /api/helper-devices/me/incidents/{id}/join`); `ortung` ist „Mich orten lassen“.
    case eingeloest(ortung: Bool = true)
    /// Die Leitung hat bestätigt (Live-Ereignis).
    case bestaetigt
    /// Antwort des Servers auf eine Sendung (`entscheide(status:grund:)`) mit `reason` des
    /// Fehler-Bodys.
    case antwort(Antwort, grund: String? = nil)
    /// Die Kraft hat pausiert.
    case pausiert
    /// Die Kraft hat fortgesetzt (nur in der geöffneten App).
    case fortgesetzt
    /// „Ich bin raus“, Abmelden oder das Warten abgebrochen; vor dem Einlösen: Anmelden oder das
    /// Blatt „Ich bin dabei“ abgebrochen.
    case abgemeldet
    /// Eigener Zustand vom Server (`GET /api/devices/me` oder Live): `state` und `reason` als
    /// Wire-Werte (`unbestaetigt`, `aktiv`, `abgelehnt`, `beendet`; `Grund.init?(wire:)`) und
    /// die `Rolle`.
    case zustand(String, grund: String?, rolle: Rolle)
    /// Der Grund eines Endes ohne Grund (401 an der Kopplung, `Grund.entfernt`), wie ihn die
    /// Heimat sich gemerkt hat (`last_end_reason` von `GET /api/helper-devices/me`, LLH-2455):
    /// ein bekannter Wert ersetzt den allgemeinen Grund, sonst ändert sich nichts.
    case endeErklaert(grund: String?)
}

/// Phase beim Start der App: mit gespeicherter Kopplung `.unbestaetigt`, bis der Zustand des
/// Servers sie herstellt (auch ohne Heimat, etwa nach dem Update auf die Fassung mit Heimat: erst
/// nach dem Ende kommt die Einrichtung); sonst ohne Heimat `.einrichten`, mit Heimat `.zuhause`.
/// `antragOffen`: ein Org-QR der Ersteinrichtung wartet auf das Profil (gespeichert mit der
/// Heimat); dann geht es auf der Seite „Profil“ weiter, wo es vor dem Ende des Prozesses stand.
public func startphase(eingerichtet: Bool, gekoppelt: Bool, antragOffen: Bool = false) -> Phase {
    if gekoppelt { return .unbestaetigt }
    if !eingerichtet { return .einrichten }
    return antragOffen ? .profilBearbeiten(ersteinrichtung: true) : .zuhause
}

/// Zustandsautomat der Helfer-App. Ein Ereignis, das in der Phase keinen Sinn hat, ändert nichts.
/// `eingerichtet`: eine Heimat ist gespeichert; ohne führt das Ende einer Anmeldung zurück zum
/// Einrichten statt nach Zuhause.
public struct Anmeldung: Equatable, Sendable {
    public private(set) var phase: Phase
    public private(set) var eingerichtet: Bool
    /// „Mich orten lassen“ der laufenden Kopplung, aus dem Einlösen und jedem Zustand des Servers;
    /// 403 `tracking_not_requested` (`Antwort.ohneOrtung`) nimmt ihn zurück. Bis der Server
    /// antwortet, gilt er (wie für Kopplungen ohne Angabe).
    public private(set) var ortungGewuenscht = true
    /// Zuletzt vom Server genannte Rolle.
    private var rolle: Rolle?
    /// Rolle, mit der `.ruht(.keineRolle)` gilt (beim Eintritt und jede spätere ohne Ortung):
    /// erst eine andere Rolle, die orten darf, beendet die Ruhe. Sonst begänne die App bei einer
    /// Person ohne Personenortung der Organisation nach jeder Abfrage neu zu senden und bekäme
    /// wieder 403.
    private var rolleBeimRuhen: Rolle?

    public init(phase: Phase = .einrichten, eingerichtet: Bool? = nil) {
        self.phase = phase
        self.eingerichtet = eingerichtet ?? (phase != .einrichten)
    }

    /// Automat beim Start der App (`startphase(eingerichtet:gekoppelt:antragOffen:)`).
    public static func start(eingerichtet: Bool, gekoppelt: Bool, antragOffen: Bool = false)
        -> Anmeldung
    {
        Anmeldung(
            phase: startphase(
                eingerichtet: eingerichtet, gekoppelt: gekoppelt, antragOffen: antragOffen),
            eingerichtet: eingerichtet)
    }

    /// Ob der Ortungsdienst ortet: die Phase ortet, und die Kraft hat es gewünscht (sonst nur
    /// Empfang).
    public var ortet: Bool { phase.ortet && ortungGewuenscht }

    public mutating func verarbeite(_ ereignis: Ereignis) {
        var ohneOrtung = false
        if case .zustand(_, _, let neueRolle) = ereignis {
            rolle = neueRolle
            ohneOrtung = !neueRolle.darfOrten
        }
        let vorher = phase
        let neu = folge(auf: ereignis, in: vorher)
        if let neu { phase = neu }
        switch ereignis {
        case .heimatGesetzt where neu != nil:
            eingerichtet = true
        case .eingeloest(let ortung) where neu != nil:
            ortungGewuenscht = ortung
        case .zustand(_, _, let neueRolle) where phase.gekoppelt:
            ortungGewuenscht = neueRolle.ortungGewuenscht
        case .antwort(.ohneOrtung, _) where phase.gekoppelt:
            ortungGewuenscht = false
        default:
            break
        }
        if phase == .ruht(.keineRolle), vorher != phase || ohneOrtung { rolleBeimRuhen = rolle }
    }

    /// Zuhause, oder ohne Heimat zurück zum Einrichten.
    private var zuhause: Phase { eingerichtet ? .zuhause : .einrichten }

    /// Neue Phase oder `nil`, wenn das Ereignis in dieser Phase nichts bewirkt.
    private func folge(auf ereignis: Ereignis, in phase: Phase) -> Phase? {
        switch (ereignis, phase) {
        case (.eingerichtet, .einrichten):
            return .heimatWaehlen(ersteinrichtung: true)
        case (.heimatGesetzt(let profilNoetig), .heimatWaehlen):
            return profilNoetig ? .profilBearbeiten(ersteinrichtung: true) : .zuhause
        case (.profilGespeichert, .profilBearbeiten):
            return .zuhause
        case (.profilOeffnen, .zuhause):
            return .profilBearbeiten(ersteinrichtung: false)
        case (.heimatAendern, .zuhause):
            return .heimatWaehlen(ersteinrichtung: false)
        case (.dabeiGewaehlt(let einsatzId), .zuhause):
            return .dabei(einsatzId: einsatzId)
        case (.zurueck, _):
            return Self.zurueck(aus: phase)
        case (.weiter, .beendet):
            return zuhause
        case (.endeErklaert(let grund), .beendet(.entfernt)):
            return grund.flatMap(Grund.init(wire:)).map(Phase.beendet)
        // Ein neuer Scan gilt nur ohne Kopplung; während einer Anmeldung fragt die App erst, ob
        // die alte beendet werden soll, und meldet dann `abgemeldet`. Der Einsatz-QR geht auch vor
        // dem Einrichten (Spontanhelfer); ohne Heimat führt das Ende dann zurück zum Willkommen.
        case (.gescannt(let ziel), .einrichten), (.gescannt(let ziel), .zuhause),
            (.gescannt(let ziel), .heimatWaehlen), (.gescannt(let ziel), .anmelden),
            (.gescannt(let ziel), .beendet):
            return .anmelden(ziel)
        case (.eingeloest, .anmelden), (.eingeloest, .dabei):
            return .unbestaetigt
        case (.bestaetigt, .unbestaetigt):
            return .aktiv
        case (.antwort(let antwort, let grund), _) where phase.gekoppelt:
            return Self.folge(auf: antwort, grund: grund, in: phase)
        case (.pausiert, .aktiv):
            return .pausiert
        case (.fortgesetzt, .pausiert):
            return .aktiv
        case (.abgemeldet, .anmelden), (.abgemeldet, .dabei):
            return zuhause
        case (.abgemeldet, _) where phase.gekoppelt:
            return .beendet(.abgemeldet)
        // Ohne Kopplung ändert ein Zustand nichts: nach einem Neustart beginnt die App mit einer
        // gespeicherten Kopplung schon in ihr (`startphase`); eine späte Antwort nach „Ich bin
        // raus“ holt sie nicht zurück.
        case (.zustand(let state, let grund, let rolle), _) where phase.gekoppelt:
            return folge(aufZustand: state, grund: grund, rolle: rolle, in: phase)
        default:
            return nil
        }
    }

    /// Zurück: Heimat und Profil aus dem Menü und das Blatt führen nach Zuhause, die Heimat der
    /// Ersteinrichtung zum Willkommen und das Pflichtprofil der Ersteinrichtung zurück zur Heimat.
    private static func zurueck(aus phase: Phase) -> Phase? {
        switch phase {
        case .heimatWaehlen(let ersteinrichtung): ersteinrichtung ? .einrichten : .zuhause
        case .profilBearbeiten(let ersteinrichtung):
            ersteinrichtung ? .heimatWaehlen(ersteinrichtung: true) : .zuhause
        case .dabei: .zuhause
        default: nil
        }
    }

    private static func folge(auf antwort: Antwort, grund: String?, in phase: Phase) -> Phase? {
        let ruht: Bool
        if case .ruht = phase { ruht = true } else { ruht = false }
        switch antwort {
        // Die Sitzung ist weg; den genauen Grund kennt das Gerät aus der Antwort nicht.
        case .stoppen: return .beendet(.entfernt)
        // Die Kopplung bleibt; eine eigene Pause bleibt Pause.
        case .ruhen:
            guard phase != .pausiert, let ruhegrund = Ruhegrund(wire: grund) else { return nil }
            return .ruht(ruhegrund)
        // Die erste angenommene Position heißt: die Leitung hat bestätigt. Aus der Ruhe heißt ein
        // angenommenes Fortsetzen: die Ortung ist wieder an.
        case .weiter: return phase == .unbestaetigt || ruht ? .aktiv : nil
        case .warten: return ruht ? .unbestaetigt : nil
        // Ohne Ortungswunsch bleibt die Phase; nur der Wunsch fällt weg (`verarbeite`).
        case .ohneOrtung, .wiederholen, .verwerfen: return nil
        }
    }

    /// Eigener Zustand vom Server, nur während einer Kopplung. Ein unbekannter Wert ändert nichts.
    ///
    /// `aktiv` ohne Rolle, die orten darf, ruht (`.keineRolle`), außer die Kraft hat keine Ortung
    /// gewünscht (`Rolle.ortungGewuenscht`): dann ist sie einfach aktiv. Aus der Ruhe `.ortungAus`
    /// führt der Zustand nicht: er nennt die Einstellung der Organisation nicht, das entscheidet
    /// die Antwort auf das Fortsetzen (`Ruhegrund.pruefeMitFortsetzen`).
    private func folge(aufZustand state: String, grund: String?, rolle: Rolle, in phase: Phase)
        -> Phase?
    {
        let ortungAus = phase == .ruht(.ortungAus)
        switch state {
        case "unbestaetigt": return phase == .unbestaetigt || ortungAus ? nil : .unbestaetigt
        case "aktiv":
            if phase == .pausiert || ortungAus { return nil }
            if !rolle.darfOrten && rolle.ortungGewuenscht { return .ruht(.keineRolle) }
            if phase == .ruht(.keineRolle) { return rolle == rolleBeimRuhen ? nil : .aktiv }
            return phase == .aktiv ? nil : .aktiv
        case "abgelehnt": return .beendet(.abgelehnt)
        case "beendet": return .beendet(grund.flatMap(Grund.init(wire:)) ?? .entfernt)
        default: return nil
        }
    }
}
