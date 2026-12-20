import Foundation
import HelferKern

/// Was das Blatt der Teilen-Erweiterung zeigt (LLH-2531, ADR-0187).
enum Teilenlage: Equatable {
    /// Das Bild wird geladen und gelesen.
    case liest
    /// Ein Org-QR oder eine Einladung zum Einsatz, mit dem Server.
    case oeffnen(art: String, server: String)
    /// Kein passender QR-Code: nur die Meldung und „Schließen“.
    case meldung(String)

    /// Die Lage zu den QR-Texten eines Bilds (`geteiltesBild` im Kern).
    static func aus(_ texte: [String]) -> (lage: Teilenlage, text: String?) {
        switch geteiltesBild(texte) {
        case .keinQr: return (.meldung(Anzeige.keinQrImBild), nil)
        case .keineEinladung: return (.meldung(Anzeige.keineEinladung), nil)
        case .oeffnen(let text):
            if let org = deuteOrgLink(text) {
                return (.oeffnen(art: Anzeige.teilenOrg, server: org.server.host() ?? ""), text)
            }
            let server = deuteHelferLink(text)?.server.host() ?? ""
            return (.oeffnen(art: Anzeige.teilenEinsatz, server: server), text)
        }
    }
}
