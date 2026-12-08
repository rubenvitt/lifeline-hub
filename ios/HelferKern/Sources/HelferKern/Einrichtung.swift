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

/// Liest den Org-QR `https://<heimat>/helfer-org#<CODE>` (auch mit `/` am Pfad); `nil` für alles
/// andere, auch einen Einsatz-QR (`/helfer`, `deuteHelferLink(_:)`). Die Adresse prüft
/// `ServerAdresse.parse` wie in `adresse.json`; `http` gilt nie. Einen Deeplink hat der Org-QR nicht.
public func deuteOrgLink(_ text: String) -> OrgEinladung? {
    let eingabe = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let teile = URLComponents(string: eingabe),
        teile.scheme?.lowercased() == "https",
        let code = teile.fragment, !code.isEmpty,
        [HelferLink.orgPfad, HelferLink.orgPfad + "/"].contains(teile.percentEncodedPath),
        let server = herkunft(eingabe)
    else { return nil }
    return OrgEinladung(server: server.url, code: code.uppercased())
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
