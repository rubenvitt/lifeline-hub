import Foundation

/// Die Datenspeicher der Webviews je Server (`WKWebsiteDataStore(forIdentifier:)`) bleiben auf
/// diesem Gerät: keine Sicherung nimmt sie mit (LLH-2382, `ios/AGENTS.md`, „Daten nur auf diesem
/// Gerät“).
///
/// WebKit legt jeden Speicher unter `Library/WebKit/WebsiteDataStore/<UUID>/` an (Quelltext
/// `WebsiteDataStoreCocoa.mm`; dasselbe Verzeichnis listet
/// `WKWebsiteDataStore.fetchAllDataStoreIdentifiers`). Von sich aus nimmt WebKit dort nur den
/// HTTP-Cache aus der Sicherung. Die Cookie-Datei (`Cookies/Cookies.binarycookies`, mit dem
/// Sitzungs-Cookie) bliebe drin, und die Origin-Verzeichnisse unter `Storage/` (IndexedDB,
/// LocalStorage, Offline-Daten) nimmt WebKit beim ersten Zugriff nach 24 h selbst wieder hinein
/// (`NetworkStorageManager::includeOriginInBackupIfNecessary`). Deshalb sitzt die Markierung am
/// Wurzelverzeichnis und zusätzlich an jedem Speicher darin; die Unterverzeichnisse fasst die App
/// nicht an. Ob der Ort stimmt, prüft `WebdatenverzeichnisAppTests` gegen echtes WebKit.
enum Webdatenverzeichnis {
    /// `Library/WebKit/WebsiteDataStore/` im Container der App.
    static var wurzel: URL {
        URL.libraryDirectory
            .appendingPathComponent("WebKit", isDirectory: true)
            .appendingPathComponent("WebsiteDataStore", isDirectory: true)
    }

    /// Legt die Wurzel an, wenn sie fehlt, und nimmt sie und jedes Verzeichnis darin aus der
    /// Gerätesicherung. Bei jedem Start und bei jeder Rückkehr in den Vordergrund: so bekommt auch
    /// der Speicher eines Servers, den WebKit erst im Lauf angelegt hat, seine eigene Markierung.
    /// Scheitert eine Markierung, versucht es die nächste Gelegenheit; der erste Fehler wird
    /// geworfen, nachdem alle übrigen versucht sind.
    static func prepare(_ wurzel: URL = wurzel) throws {
        let dateien = FileManager.default
        try dateien.createDirectory(at: wurzel, withIntermediateDirectories: true)
        var erster: Error?
        for verzeichnis in [wurzel] + (try speicher(in: wurzel)) {
            do {
                try ausnehmen(verzeichnis)
            } catch {
                if erster == nil { erster = error }
            }
        }
        if let erster { throw erster }
    }

    /// Die Verzeichnisse direkt unter der Wurzel, ohne Dateien.
    private static func speicher(in wurzel: URL) throws -> [URL] {
        try FileManager.default.contentsOfDirectory(
            at: wurzel, includingPropertiesForKeys: [.isDirectoryKey]
        ).filter { eintrag in
            (try? eintrag.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
        }
    }

    private static func ausnehmen(_ verzeichnis: URL) throws {
        var werte = URLResourceValues()
        werte.isExcludedFromBackup = true
        var ziel = verzeichnis
        try ziel.setResourceValues(werte)
    }
}
