import Foundation
import Security

/// Die Schlüssel der Push-Anmeldungen im gemeinsamen Schlüsselbund von App und Extension, einer je
/// Kennung (Entwurf „iOS-Alarme über APNs“). Lesbar nach dem ersten Entsperren, damit die Extension
/// auch bei gesperrtem Gerät entschlüsseln kann, und nur auf diesem Gerät: keine Sicherung bringt
/// sie auf ein anderes (HUEL-07, `ios/AGENTS.md`, „Daten nur auf diesem Gerät“). Nie loggen.
enum Schluesselbund {
    struct Fehler: Error {
        let status: OSStatus
    }

    private static let dienst = "dev.rubeen.lifeline.ios.push"

    /// `keychain-access-groups` beider Berechtigungen: `$(AppIdentifierPrefix)` steht erst beim
    /// Bauen fest, deshalb trägt die Info.plist beider Targets die fertige Gruppe (`ios/project.yml`).
    private static var gruppe: String? {
        (Bundle.main.object(forInfoDictionaryKey: "LifelineSchluesselbundGruppe") as? String)
            .flatMap { $0.isEmpty ? nil : $0 }
    }

    /// Alle Schlüssel des Dienstes, ohne Konto: die Abfrage einer Kennung grenzt sie weiter ein.
    private static var alle: [String: Any] {
        var felder: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: dienst,
        ]
        if let gruppe { felder[kSecAttrAccessGroup as String] = gruppe }
        return felder
    }

    private static func abfrage(kennung: String) -> [String: Any] {
        var felder = alle
        felder[kSecAttrAccount as String] = kennung
        return felder
    }

    /// Legt den Schlüssel der Kennung ab; ein vorhandener wird ersetzt.
    static func speichern(kennung: String, schluessel: Data) throws {
        loeschen(kennung: kennung)
        var eintrag = abfrage(kennung: kennung)
        eintrag[kSecValueData as String] = schluessel
        eintrag[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(eintrag as CFDictionary, nil)
        guard status == errSecSuccess else { throw Fehler(status: status) }
    }

    /// Beim Start: Schlüssel aus Versionen vor HUEL-07 trugen `AfterFirstUnlock` ohne
    /// `ThisDeviceOnly` und reisten mit einer verschlüsselten Sicherung auf ein anderes Gerät. Setzt
    /// die Schutzklasse aller Schlüssel des Dienstes auf die von `speichern`; ohne Schlüssel gibt es
    /// nichts zu tun. Bei jedem Start, ein schon umgestellter Schlüssel bleibt, wie er ist.
    static func schutzklasseNachziehen() throws {
        let aenderung: [String: Any] = [
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let status = SecItemUpdate(alle as CFDictionary, aenderung as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw Fehler(status: status)
        }
    }

    static func lesen(kennung: String) -> Data? {
        var anfrage = abfrage(kennung: kennung)
        anfrage[kSecReturnData as String] = true
        anfrage[kSecMatchLimit as String] = kSecMatchLimitOne
        var ergebnis: CFTypeRef?
        guard SecItemCopyMatching(anfrage as CFDictionary, &ergebnis) == errSecSuccess else {
            return nil
        }
        return ergebnis as? Data
    }

    static func loeschen(kennung: String) {
        SecItemDelete(abfrage(kennung: kennung) as CFDictionary)
    }
}
