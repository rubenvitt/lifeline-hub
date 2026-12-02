import Foundation

/// Das Verzeichnis der App-Daten in Application Support (`Lifeline/`: Serverliste, `push.json`,
/// gespeicherte Oberflächen). Es bleibt auf diesem Gerät: keine Sicherung nimmt es mit (HUEL-07,
/// `ios/AGENTS.md`, „Daten nur auf diesem Gerät“).
enum Datenverzeichnis {
    /// Legt das Verzeichnis an, wenn es fehlt, und nimmt es aus der Gerätesicherung. Die Markierung
    /// sitzt am Verzeichnis selbst und gilt für alles darin: die Ablagen ersetzen ihre Dateien
    /// atomar, eine Markierung je Datei ginge mit jedem Speichern verloren. Bei jedem Start.
    static func prepare(_ verzeichnis: URL) throws {
        try FileManager.default.createDirectory(at: verzeichnis, withIntermediateDirectories: true)
        var werte = URLResourceValues()
        werte.isExcludedFromBackup = true
        var ziel = verzeichnis
        try ziel.setResourceValues(werte)
    }
}
