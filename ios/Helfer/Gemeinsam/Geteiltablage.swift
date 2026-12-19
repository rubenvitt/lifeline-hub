import Foundation
import HelferKern
import Security

/// Übergabe der Teilen-Erweiterung an die App (LLH-2531, ADR-0187): der Text des QR-Codes eines
/// geteilten Bilds in einem Eintrag der Schlüsselbundgruppe von App und Erweiterung. Die
/// Erweiterung legt ab, die App holt ab, sobald sie aktiv wird oder `lifeline-helfer://geteilt`
/// öffnet. Gilt `geteiltFrist` lang und nur einmal: Abholen löscht immer, auch einen abgelaufenen
/// Eintrag. Lesbar nach dem ersten Entsperren, nur auf diesem Gerät. Nie loggen.
struct Geteiltablage {
    struct Eintrag: Codable, Equatable, Sendable {
        let text: String
        let abgelegt: Date
    }

    struct Fehler: Error {
        let status: OSStatus
    }

    let dienst: String
    /// Die geteilte Gruppe (`LifelineSchluesselbundGruppe` der Info.plist).
    let gruppe: String?
    var zugriff = Schluesselzugriff()

    static let konto = "geteilt"

    static var standard: Geteiltablage {
        Geteiltablage(
            dienst: "dev.rubeen.lifeline.helfer.geteilt",
            gruppe: (Bundle.main.object(forInfoDictionaryKey: "LifelineSchluesselbundGruppe") as? String)
                .flatMap { $0.isEmpty ? nil : $0 })
    }

    var abfrage: [String: Any] {
        var felder: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: dienst,
            kSecAttrAccount as String: Self.konto,
        ]
        if let gruppe { felder[kSecAttrAccessGroup as String] = gruppe }
        return felder
    }

    /// Ersetzt eine noch wartende Übergabe.
    func ablegen(_ text: String, jetzt: Date = .now) throws {
        zugriff.loeschen(abfrage)
        var neu = abfrage
        neu[kSecValueData as String] = try JSONEncoder().encode(Eintrag(text: text, abgelegt: jetzt))
        neu[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = zugriff.anlegen(neu)
        guard status == errSecSuccess else { throw Fehler(status: status) }
    }

    /// Der Text einer gültigen Übergabe, sonst `nil`. Löscht den Eintrag in jedem Fall.
    func abholen(jetzt: Date = .now) -> String? {
        guard let daten = zugriff.kopieren(abfrage) else { return nil }
        zugriff.loeschen(abfrage)
        guard let eintrag = try? JSONDecoder().decode(Eintrag.self, from: daten),
            geteiltGilt(abgelegt: eintrag.abgelegt, jetzt: jetzt)
        else { return nil }
        return eintrag.text
    }
}
