import Foundation
import Security

/// Die drei Aufrufe des Schlüsselbunds, die `Geraeteschluessel` und `Geteiltablage` brauchen.
/// Tests setzen einen Speicher im Arbeitsspeicher ein: im Simulator ohne Signatur
/// (`CODE_SIGNING_ALLOWED=NO`) antwortet der Schlüsselbund nur mit -34018.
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
