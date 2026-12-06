import CryptoKit
import Foundation
import HelferKern
import Security

/// Die Sichtungslage nur auf diesem Handy (LLH-2445, `ios/Helfer/AGENTS.md`, „Sichtung am Handy“):
/// eine Datei `sichtung.bin` in `Application Support/Helfer/` (aus der Gerätesicherung genommen wie
/// die `Profilablage`), verschlüsselt mit AES-GCM. Der Schlüssel liegt im Schlüsselbund, lesbar nur
/// entsperrt und nur auf diesem Gerät; dazu trägt die Datei den Dateischutz `.complete`. Löschen
/// nimmt Datei und Schlüssel. Nie loggen.
struct Sichtungsablage: Sendable {
    let verzeichnis: URL

    var datei: URL { verzeichnis.appendingPathComponent("sichtung.bin") }

    static var standard: Sichtungsablage? {
        Profilablage.standard.map { Sichtungsablage(verzeichnis: $0.verzeichnis) }
    }

    struct Fehler: Error {
        let status: OSStatus
    }

    private static let dienst = "dev.rubeen.lifeline.helfer.sichtung"

    private static var abfrage: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: dienst,
            kSecAttrAccount as String: "lage",
        ]
    }

    /// Was `lesen` findet. `gesperrt`: die Datei liegt da, aber Schlüssel oder Datei sind (noch)
    /// nicht lesbar, etwa vor dem ersten Entsperren; dann darf nichts sie überschreiben.
    enum Stand: Sendable {
        case leer
        case lage(Sichtungslage)
        case gesperrt
    }

    /// Liest die Sichtungslage. Ohne Datei `leer`; fehlt der Schlüssel endgültig oder lässt sich
    /// die Datei mit ihm nicht öffnen, ist sie verloren und gilt auch als `leer`.
    func lesen() -> Stand {
        guard FileManager.default.fileExists(atPath: datei.path) else { return .leer }
        guard let roh = try? Data(contentsOf: datei) else { return .gesperrt }
        switch Self.leseSchluessel() {
        case .fehlt:
            return .leer
        case .gesperrt:
            return .gesperrt
        case .da(let schluessel):
            guard let kiste = try? AES.GCM.SealedBox(combined: roh),
                let klar = try? AES.GCM.open(kiste, using: schluessel),
                let lage = try? Sichtungslage.dekodiert(klar)
            else { return .leer }
            return .lage(lage)
        }
    }

    func speichern(_ lage: Sichtungslage) throws {
        try Profilablage(verzeichnis: verzeichnis).prepare()
        let schluessel: SymmetricKey
        switch Self.leseSchluessel() {
        case .da(let s): schluessel = s
        case .fehlt: schluessel = try Self.neuerSchluessel()
        case .gesperrt: throw Fehler(status: errSecInteractionNotAllowed)
        }
        let kiste = try AES.GCM.seal(lage.kodiert(), using: schluessel)
        guard let daten = kiste.combined else { throw Fehler(status: errSecParam) }
        try daten.write(to: datei, options: [.atomic, .completeFileProtection])
    }

    /// Nimmt Datei und Schlüssel; „Sichtung beenden“ und die Frist (E6).
    func loeschen() {
        try? FileManager.default.removeItem(at: datei)
        SecItemDelete(Self.abfrage as CFDictionary)
    }

    private enum Schluessel {
        case da(SymmetricKey)
        /// Kein Eintrag im Schlüsselbund: nur dann darf ein neuer entstehen.
        case fehlt
        /// Eintrag nicht lesbar (gesperrt oder anderer Fehler): nie ersetzen.
        case gesperrt
    }

    private static func leseSchluessel() -> Schluessel {
        var anfrage = abfrage
        anfrage[kSecReturnData as String] = true
        anfrage[kSecMatchLimit as String] = kSecMatchLimitOne
        var ergebnis: CFTypeRef?
        let status = SecItemCopyMatching(anfrage as CFDictionary, &ergebnis)
        if status == errSecItemNotFound { return .fehlt }
        guard status == errSecSuccess, let daten = ergebnis as? Data else { return .gesperrt }
        return .da(SymmetricKey(data: daten))
    }

    private static func neuerSchluessel() throws -> SymmetricKey {
        let schluessel = SymmetricKey(size: .bits256)
        SecItemDelete(abfrage as CFDictionary)
        var eintrag = abfrage
        eintrag[kSecValueData as String] = schluessel.withUnsafeBytes { Data($0) }
        eintrag[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(eintrag as CFDictionary, nil)
        guard status == errSecSuccess else { throw Fehler(status: status) }
        return schluessel
    }
}
