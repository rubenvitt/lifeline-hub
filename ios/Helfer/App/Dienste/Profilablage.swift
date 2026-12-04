import Foundation
import HelferKern

/// Das Profil (Name, Qualifikationen, Telefon) nur auf diesem Handy (ADR-0153, `ios/Helfer/AGENTS.md`,
/// „Heimat und Profil“): eine Datei `profil.json` im Verzeichnis `Helfer/` in Application Support,
/// mit Data Protection `completeUntilFirstUserAuthentication` und aus der Gerätesicherung genommen
/// (`isExcludedFromBackup` am Verzeichnis wie `Datenverzeichnis` der Hülle, nicht je Datei: die
/// Datei wird atomar ersetzt). Nur bei Nutzung `eigen`; ein geteiltes Gerät legt keins ab.
struct Profilablage: Sendable {
    let verzeichnis: URL

    var datei: URL { verzeichnis.appendingPathComponent("profil.json") }

    /// `Application Support/Helfer/` der App.
    static var standard: Profilablage? {
        guard
            let basis = FileManager.default.urls(
                for: .applicationSupportDirectory, in: .userDomainMask
            ).first
        else { return nil }
        return Profilablage(verzeichnis: basis.appendingPathComponent("Helfer", isDirectory: true))
    }

    /// Form auf der Platte; die Felder sind die des Kerns.
    private struct Gespeichert: Codable {
        let name: String
        let qualifikationen: [String]
        let telefon: String?
    }

    /// Legt das Verzeichnis an, wenn es fehlt, und nimmt es aus der Gerätesicherung; bei jedem Start
    /// und vor jedem Speichern.
    func prepare() throws {
        try FileManager.default.createDirectory(
            at: verzeichnis, withIntermediateDirectories: true,
            attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        var werte = URLResourceValues()
        werte.isExcludedFromBackup = true
        var ziel = verzeichnis
        try ziel.setResourceValues(werte)
    }

    func lesen() -> Profil? {
        guard let daten = try? Data(contentsOf: datei),
            let gespeichert = try? JSONDecoder().decode(Gespeichert.self, from: daten)
        else { return nil }
        return Profil(
            name: gespeichert.name, qualifikationen: gespeichert.qualifikationen,
            telefon: gespeichert.telefon)
    }

    /// Speichert ein geprüftes Profil (`Profil.pruefe()`).
    func speichern(_ profil: Profil) throws {
        try prepare()
        let daten = try JSONEncoder().encode(
            Gespeichert(
                name: profil.name, qualifikationen: profil.qualifikationen,
                telefon: profil.telefon))
        try daten.write(
            to: datei, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func loeschen() {
        try? FileManager.default.removeItem(at: datei)
    }

    /// Übergang einmal beim Start: der bisher in `UserDefaults` gemerkte Anzeigename (Schlüssel
    /// `anzeigename`) wird Name des Profils, wenn noch keins liegt und er gültig ist; danach fällt
    /// er in jedem Fall weg.
    func uebernimmAnzeigename(aus defaults: UserDefaults) {
        guard let alt = defaults.string(forKey: Self.alterAnzeigename) else { return }
        defaults.removeObject(forKey: Self.alterAnzeigename)
        guard lesen() == nil, case .gueltig(let profil) = Profil(name: alt).pruefe() else { return }
        try? speichern(profil)
    }

    /// Schlüssel des Anzeigenamens vor dem Profil (LLH-2394).
    static let alterAnzeigename = "anzeigename"
}
