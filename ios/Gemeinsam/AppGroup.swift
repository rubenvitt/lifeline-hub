import Foundation
import LifelineKern

/// Die App Group von App und Extension (`com.apple.security.application-groups` in beiden
/// Berechtigungen). Die Serverliste liegt im Speicher der App, den die Extension nicht sieht; die
/// App legt deshalb das `PushVerzeichnis` hier ab (Zahl der Server, lokaler Name je Kennung), die
/// Extension liest es für den Untertitel und gestaltet nur Meldungen zu Kennungen darin (HUEL-02).
enum AppGroup {
    static let kennung = "group.dev.rubeen.lifeline.ios"
    static let pushVerzeichnis = "pushVerzeichnis"
    /// Bis HUEL-02 stand hier nur die Zahl der Server; die App räumt den Schlüssel weg.
    static let alteServerAnzahl = "serverAnzahl"

    static var defaults: UserDefaults? { UserDefaults(suiteName: kennung) }

    /// `nil`, solange die App es nicht geschrieben hat (etwa nach einem Update vor ihrem ersten
    /// Start): die Extension zeigt dann nur den Rückfall.
    static var verzeichnis: PushVerzeichnis? {
        PushVerzeichnis(daten: defaults?.data(forKey: pushVerzeichnis))
    }

    static func melde(_ verzeichnis: PushVerzeichnis) {
        defaults?.set(verzeichnis.daten(), forKey: pushVerzeichnis)
        defaults?.removeObject(forKey: alteServerAnzahl)
    }
}
