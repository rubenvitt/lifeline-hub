import Foundation

/// Die Datenspeicher der Webviews je Server (`WKWebsiteDataStore(forIdentifier:)`) bleiben auf
/// diesem Gerät: keine Sicherung nimmt sie mit (LLH-2382, `ios/AGENTS.md`, „Daten nur auf diesem
/// Gerät“).
///
/// WebKit legt jeden Speicher unter `Library/WebKit/WebsiteDataStore/<UUID>/` an, in einem Prozess
/// ohne Sandbox-Container (der Simulator) unter `Library/WebKit/<Bundle-ID>/WebsiteDataStore/<UUID>/`
/// (Quelltext `WebsiteDataStoreCocoa.mm`, `defaultWebsiteDataStoreRootDirectory` mit
/// `processHasContainer`). Von sich aus nimmt WebKit dort nur den HTTP-Cache aus der Sicherung.
/// Die Cookie-Datei (`Cookies/Cookies.binarycookies`, mit dem Sitzungs-Cookie) bliebe drin, und die
/// Origin-Verzeichnisse unter `Storage/` (IndexedDB, LocalStorage, Offline-Daten) nimmt WebKit beim
/// ersten Zugriff nach 24 h selbst wieder hinein (`NetworkStorageManager::
/// includeOriginInBackupIfNecessary`). Deshalb sitzt die Markierung an `Library/WebKit/`, an jeder
/// der beiden Wurzeln, die es gibt, und an jedem Speicher darin; die Unterverzeichnisse eines
/// Speichers fasst die App nicht an. Ob der Ort stimmt, prüft `WebdatenverzeichnisTests` gegen
/// echtes WebKit.
enum Webdatenverzeichnis {
    /// `Library/WebKit/` im Container der App.
    static var webkit: URL {
        URL.libraryDirectory.appendingPathComponent("WebKit", isDirectory: true)
    }

    /// Die möglichen Wurzeln der Datenspeicher unter `webkit`: mit Sandbox-Container (Gerät) und
    /// ohne (Simulator).
    static func wurzeln(
        in webkit: URL = webkit, bundleID: String? = Bundle.main.bundleIdentifier
    ) -> [URL] {
        var wurzeln = [webkit.appendingPathComponent("WebsiteDataStore", isDirectory: true)]
        if let bundleID, !bundleID.isEmpty {
            wurzeln.append(
                webkit.appendingPathComponent(bundleID, isDirectory: true)
                    .appendingPathComponent("WebsiteDataStore", isDirectory: true))
        }
        return wurzeln
    }

    /// Legt `webkit` an, wenn es fehlt, und nimmt es, jede vorhandene Wurzel und jedes Verzeichnis
    /// darin aus der Gerätesicherung. Bei jedem Start und bei jeder Rückkehr in den Vordergrund: so
    /// bekommt auch der Speicher eines Servers, den WebKit erst im Lauf angelegt hat, seine eigene
    /// Markierung. Scheitert eine Markierung, versucht es die nächste Gelegenheit; der erste Fehler
    /// wird geworfen, nachdem alle übrigen versucht sind.
    static func prepare(
        _ webkit: URL = webkit, bundleID: String? = Bundle.main.bundleIdentifier
    ) throws {
        let dateien = FileManager.default
        try dateien.createDirectory(at: webkit, withIntermediateDirectories: true)
        var ziele = [webkit]
        for wurzel in wurzeln(in: webkit, bundleID: bundleID)
        where dateien.fileExists(atPath: wurzel.path) {
            ziele.append(wurzel)
            ziele.append(contentsOf: try verzeichnisse(in: wurzel))
        }
        var erster: Error?
        for verzeichnis in ziele {
            do {
                try ausnehmen(verzeichnis)
            } catch {
                if erster == nil { erster = error }
            }
        }
        if let erster { throw erster }
    }

    /// Die Verzeichnisse direkt unter `wurzel`, ohne Dateien.
    private static func verzeichnisse(in wurzel: URL) throws -> [URL] {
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
