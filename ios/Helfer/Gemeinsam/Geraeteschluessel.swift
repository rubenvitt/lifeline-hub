import Foundation
import Security

/// Die drei Aufrufe des Schlüsselbunds, die `Geraeteschluessel` braucht. Tests setzen einen
/// Speicher im Arbeitsspeicher ein: im Simulator ohne Signatur (`CODE_SIGNING_ALLOWED=NO`)
/// antwortet der Schlüsselbund nur mit -34018.
struct Schluesselzugriff {
    var kopieren: ([String: Any]) -> Data? = { abfrage in
        var anfrage = abfrage
        anfrage[kSecReturnData as String] = true
        anfrage[kSecMatchLimit as String] = kSecMatchLimitOne
        var ergebnis: CFTypeRef?
        guard SecItemCopyMatching(anfrage as CFDictionary, &ergebnis) == errSecSuccess else { return nil }
        return ergebnis as? Data
    }
    var anlegen: ([String: Any]) -> OSStatus = { SecItemAdd($0 as CFDictionary, nil) }
    var loeschen: ([String: Any]) -> Void = { SecItemDelete($0 as CFDictionary) }
}

/// Geräteschlüssel und Heimat-Adresse in einem Eintrag der geteilten Schlüsselbundgruppe von
/// Helfer-App und Helfer-Mitteilungsdienst (ADR-0176, ADR-0153): der Dienst braucht beides für die
/// Zustellmeldung eines Alarms. Lesbar nach dem ersten Entsperren, nur auf diesem Gerät. Nur App
/// und Mitteilungsdienst der Helfer-App binden diese Datei ein (`ios/project.yml`), nicht die
/// Hülle und nicht die Live-Aktivität. Nie loggen.
struct Geraeteschluessel {
    struct Eintrag: Codable, Equatable, Sendable {
        let server: URL
        let schluessel: String
    }

    struct Fehler: Error {
        let status: OSStatus
    }

    /// Dienst des Eintrags in der Gruppe. Ein anderer als der alte: ein `SecItemDelete` ohne
    /// Gruppe träfe sonst beim Umzug auch den neuen Eintrag.
    let dienst: String
    /// Die geteilte Gruppe (`LifelineSchluesselbundGruppe` der Info.plist).
    let gruppe: String?
    /// Dienst des Eintrags älterer Versionen (`Heimatablage` bis LLH-2569: ohne Gruppe, nur der
    /// Schlüssel).
    let alterDienst: String
    var zugriff = Schluesselzugriff()

    static let konto = "geraeteschluessel"

    static var standard: Geraeteschluessel {
        Geraeteschluessel(
            dienst: "dev.rubeen.lifeline.helfer.heimat",
            gruppe: (Bundle.main.object(forInfoDictionaryKey: "LifelineSchluesselbundGruppe") as? String)
                .flatMap { $0.isEmpty ? nil : $0 },
            alterDienst: "dev.rubeen.lifeline.helfer.geraet")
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

    var alteAbfrage: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: alterDienst,
            kSecAttrAccount as String: Self.konto,
        ]
    }

    /// `nil` ohne Eintrag oder vor dem ersten Entsperren.
    func lesen() -> Eintrag? {
        zugriff.kopieren(abfrage).flatMap { try? JSONDecoder().decode(Eintrag.self, from: $0) }
    }

    /// Ersetzt einen vorhandenen Eintrag.
    func speichern(_ eintrag: Eintrag) throws {
        zugriff.loeschen(abfrage)
        var neu = abfrage
        neu[kSecValueData as String] = try JSONEncoder().encode(eintrag)
        neu[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = zugriff.anlegen(neu)
        guard status == errSecSuccess else { throw Fehler(status: status) }
    }

    /// Nimmt den Eintrag und den älterer Versionen.
    func loeschen() {
        zugriff.loeschen(abfrage)
        zugriff.loeschen(alteAbfrage)
    }

    /// Beim Start: den Schlüssel älterer Versionen mit der Heimat in die Gruppe legen, erst nach
    /// Erfolg den alten löschen. Ohne alten Eintrag (oder vor dem ersten Entsperren nicht lesbar)
    /// oder ohne Heimat nichts. Gibt es schon einen neuen Eintrag, gilt er, und der alte fällt.
    func umziehen(heimat: URL?) {
        guard let heimat, let alt = zugriff.kopieren(alteAbfrage),
            let schluessel = String(data: alt, encoding: .utf8)
        else { return }
        if lesen() == nil {
            guard (try? speichern(Eintrag(server: heimat, schluessel: schluessel))) != nil else { return }
        }
        zugriff.loeschen(alteAbfrage)
    }
}
