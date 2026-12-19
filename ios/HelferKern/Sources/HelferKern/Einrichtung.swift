import Foundation
import LifelineKern

// Einrichten der Helfer-App an einer Heimat (Spec
// `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, „Ablauf: eigenes
// Handy“, „Ablauf: geteiltes Gerät“, „Die Helfer-App“; ADR-0153). Gemeinsame Fälle:
// `src-tauri/faelle/helfer-einrichtung.json`; Gegenstück `Einrichtung.kt` in `android/helferkern`.

/// Wie das Handy genutzt wird; gespeichert neben der Heimat. Nur `eigen` hält ein Profil, ein
/// geteiltes Gerät fragt es bei jedem „Ich bin dabei“ ab und vergisst es mit dem Ende.
public enum Nutzung: String, Equatable, Sendable, CaseIterable {
    /// „Mein Handy“, die Vorgabe beim ersten Start.
    case eigen
    /// „Das ist ein geteiltes Gerät“ (Bereitschaftsgerät).
    case geteilt
}

/// Stand des Helfergeräts an der Heimat (`state` von `GET /api/helper-devices/me`). `keine`: kein
/// Geräteschlüssel (nur die Adresse eingegeben); dann bleibt nur der Einsatz-QR.
public enum Freischaltung: String, Equatable, Sendable, CaseIterable {
    case keine
    /// „Wartet auf Freischaltung durch deine Organisation“.
    case beantragt
    /// Die Liste „Laufende Einsätze“ lädt.
    case freigeschaltet
    /// Gesperrt, entfernt oder abgelehnt; der Schlüssel öffnet nichts mehr.
    case entzogen

    /// Aus `state` des Servers (`GeraetZustand`: `pending`, `approved`, `blocked`); sonst `nil`.
    public init?(wire state: String?) {
        switch state {
        case "pending": self = .beantragt
        case "approved": self = .freigeschaltet
        case "blocked": self = .entzogen
        default: return nil
        }
    }

    /// Freischaltung nach einer Antwort der Heimat: 401 (`HeimatAntwort.entzogen`) entzieht, jede
    /// andere Antwort lässt sie. Eine laufende Kopplung (eigene Sitzung) berührt das nicht.
    public func nachAntwort(_ antwort: HeimatAntwort) -> Freischaltung {
        antwort == .entzogen ? .entzogen : self
    }
}

/// Server und Code eines Org-QR. `server` ist die geprüfte Herkunft wie bei `HelferZiel`, den Code
/// reicht die App groß geschrieben durch (`POST /api/helper-devices/enroll`).
public struct OrgEinladung: Equatable, Sendable {
    public let server: URL
    public let code: String

    public init(server: URL, code: String) {
        self.server = server
        self.code = code
    }
}

/// Liest den Org-QR `https://<heimat>/helfer-org#<CODE>` (auch mit `/` am Pfad) und seinen
/// Deeplink `lifeline-helfer://heimat?server=<heimat>#<CODE>` (Weiche `/helfer-org`, LLH-2456);
/// `nil` für alles andere, auch einen Einsatz-QR (`/helfer`, `deuteHelferLink(_:)`). Die Adresse
/// prüft `ServerAdresse.parse` wie in `adresse.json`; `http` gilt nie.
public func deuteOrgLink(_ text: String) -> OrgEinladung? {
    let eingabe = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let teile = URLComponents(string: eingabe),
        let code = teile.fragment, !code.isEmpty
    else { return nil }
    let server: ServerAdresse?
    switch teile.scheme?.lowercased() {
    case "https":
        guard [HelferLink.orgPfad, HelferLink.orgPfad + "/"].contains(teile.percentEncodedPath)
        else { return nil }
        server = herkunft(eingabe)
    case HelferLink.schema:
        server = deeplinkServer(teile, befehl: HelferLink.orgBefehl)
    default:
        return nil
    }
    guard let server else { return nil }
    return OrgEinladung(server: server.url, code: code.uppercased())
}

/// Was ein von außen geöffneter Org-Link tut (Deeplink der Weiche `/helfer-org`, LLH-2456;
/// gemeinsame Fälle `org_link`).
public enum OrgLinkFolge: String, Equatable, Sendable, CaseIterable {
    /// Noch keine Heimat: die App merkt sich den Link bis zur Seite „Heimat“ der Ersteinrichtung.
    case merken
    /// Seite „Heimat“ offen: gilt wie gescannt.
    case beantragen
    /// Schon diese Heimat mit Antrag oder Freischaltung: nichts Neues.
    case nichts
    /// Eine andere Heimat (oder dieselbe ohne Freischaltung): Rückfrage „Heimat ändern?“.
    case rueckfrage
    /// An einem Einsatz angemeldet: nichts ändern, die App sagt, dass es erst nach „Ich bin raus“ geht.
    case angemeldet
}

/// Folge eines Org-Links zum Server `ziel` in `phase` bei der gespeicherten `heimat` (`nil`:
/// keine) und ihrer `freischaltung`.
public func folgeAufOrgLink(
    phase: Phase, heimat: URL?, freischaltung: Freischaltung, ziel: URL
) -> OrgLinkFolge {
    if phase.gekoppelt { return .angemeldet }
    if case .heimatWaehlen = phase { return .beantragen }
    guard let heimat else { return .merken }
    if heimat == ziel, freischaltung == .beantragt || freischaltung == .freigeschaltet {
        return .nichts
    }
    return .rueckfrage
}

/// Nächster Schritt zur Seite „Heimat“ nach „Ändern“ in der Rückfrage eines Org-Links (LLH-2456):
/// Blatt und Anmelden abbrechen, aus dem Profil zurück, vom Ende weiter, aus Zuhause „Heimat
/// ändern“. `nil` auf der Seite „Heimat“ und dort, wo kein Weg hinführt (während einer Kopplung,
/// vor dem Einrichten). Die App geht ihn mit ihren Knöpfen (Abbrechen, Zurück, Weiter, Menü).
public func schrittZurHeimat(_ phase: Phase) -> Ereignis? {
    switch phase {
    case .zuhause: .heimatAendern
    case .dabei, .anmelden: .abgemeldet
    case .profilBearbeiten: .zurueck
    case .beendet: .weiter
    case .einrichten, .heimatWaehlen, .unbestaetigt, .aktiv, .pausiert, .ruht: nil
    }
}

/// Link des Org-QR aus „Adresse eingeben“ mit Org-Code (LLH-2530): `https://<adresse>/helfer-org#<CODE>`,
/// die Adresse auch ohne `https://` und mit `/` am Ende, der Code ohne Leerzeichen (Bindestriche und
/// Kleinbuchstaben nimmt der Server). `nil` ohne Code; ob der Link gilt, entscheidet
/// `deuteOrgLink(_:)` (gemeinsame Fälle `eingabe_org`).
public func orgEingabeLink(adresse: String, code: String) -> String? {
    var server = adresse.trimmingCharacters(in: .whitespacesAndNewlines)
    while server.hasSuffix("/") { server.removeLast() }
    if !server.lowercased().hasPrefix("https://") { server = "https://" + server }
    let ohneLeer = code.trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: " ", with: "")
    guard !ohneLeer.isEmpty else { return nil }
    return "\(server)\(HelferLink.orgPfad)#\(ohneLeer)"
}

/// QR-Code aus einem Bild („Bild wählen“, LLH-2530): von den Texten aller QR-Codes im Bild der
/// erste, der ein Org-QR oder eine Helfer-Einladung ist, sonst der erste nicht leere (die Seite
/// meldet dann wie beim Scan); `nil` ohne QR-Code im Bild (gemeinsame Fälle `aus_bild`).
public func qrAusBild(_ texte: [String]) -> String? {
    let gelesen = texte.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    return gelesen.first { deuteOrgLink($0) != nil || deuteHelferLink($0) != nil } ?? gelesen.first
}

/// Was ein an die App geteiltes Bild tut (LLH-2531, ADR-0187; gemeinsame Fälle `geteilt`).
public enum GeteiltesBild: Equatable, Sendable {
    /// QR-Text eines Org-QR oder einer Helfer-Einladung: weiter wie ein Deeplink von außen.
    case oeffnen(String)
    /// Kein QR-Code im Bild oder Bild nicht lesbar (`Anzeige.keinQrImBild`).
    case keinQr
    /// Nur fremde QR-Codes (`Anzeige.keineEinladung`).
    case keineEinladung
}

/// Entscheidet aus den QR-Texten eines geteilten Bilds (Share Extension), wie `qrAusBild`.
public func geteiltesBild(_ texte: [String]) -> GeteiltesBild {
    guard let text = qrAusBild(texte) else { return .keinQr }
    return deuteOrgLink(text) != nil || deuteHelferLink(text) != nil ? .oeffnen(text) : .keineEinladung
}

/// Wie lange die App eine Übergabe der Share Extension annimmt (ADR-0187).
public let geteiltFrist: TimeInterval = 600

/// `true`, solange eine um `abgelegt` abgelegte Übergabe gilt: höchstens `geteiltFrist` alt, nicht
/// aus der Zukunft (verstellte Uhr).
public func geteiltGilt(abgelegt: Date, jetzt: Date) -> Bool {
    let alter = jetzt.timeIntervalSince(abgelegt)
    return alter >= 0 && alter <= geteiltFrist
}

/// Link, mit dem die Share Extension die App öffnet; die App holt dann die Übergabe ab.
public let geteiltLink = "\(HelferLink.schema)://\(HelferLink.geteiltBefehl)"

/// `true` für `lifeline-helfer://geteilt` (ohne Pfad, Groß- und Kleinschreibung egal).
public func istGeteiltLink(_ text: String) -> Bool {
    guard let teile = URLComponents(string: text) else { return false }
    return teile.scheme?.lowercased() == HelferLink.schema
        && teile.host?.lowercased() == HelferLink.geteiltBefehl
        && (teile.path.isEmpty || teile.path == "/")
}
