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

    /// Liest die Sichtungslage; `nil` ohne Datei, ohne Schlüssel oder wenn sie sich nicht öffnen
    /// lässt (dann gibt es nichts zu retten: ohne Schlüssel bleibt sie unlesbar).
    func lesen() -> Sichtungslage? {
        guard let roh = try? Data(contentsOf: datei), let schluessel = Self.leseSchluessel(),
            let kiste = try? AES.GCM.SealedBox(combined: roh),
            let klar = try? AES.GCM.open(kiste, using: schluessel)
        else { return nil }
        return try? Sichtungslage.dekodiert(klar)
    }

    func speichern(_ lage: Sichtungslage) throws {
        try Profilablage(verzeichnis: verzeichnis).prepare()
        let schluessel = try Self.leseSchluessel() ?? Self.neuerSchluessel()
        let kiste = try AES.GCM.seal(lage.kodiert(), using: schluessel)
        guard let daten = kiste.combined else { throw Fehler(status: errSecParam) }
        try daten.write(to: datei, options: [.atomic, .completeFileProtection])
    }

    /// Nimmt Datei und Schlüssel; „Sichtung beenden“ und die Frist (E6).
    func loeschen() {
        try? FileManager.default.removeItem(at: datei)
        SecItemDelete(Self.abfrage as CFDictionary)
    }

    private static func leseSchluessel() -> SymmetricKey? {
        var anfrage = abfrage
        anfrage[kSecReturnData as String] = true
        anfrage[kSecMatchLimit as String] = kSecMatchLimitOne
        var ergebnis: CFTypeRef?
        guard SecItemCopyMatching(anfrage as CFDictionary, &ergebnis) == errSecSuccess,
            let daten = ergebnis as? Data
        else { return nil }
        return SymmetricKey(data: daten)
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
