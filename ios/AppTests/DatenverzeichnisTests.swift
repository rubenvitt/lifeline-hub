import XCTest

@testable import LifelineHub

/// Das Verzeichnis der App-Daten bleibt aus der Gerätesicherung (HUEL-07, `Datenverzeichnis`):
/// geprüft an einem Wegwerf-Verzeichnis, nie am echten `Lifeline/` der App.
final class DatenverzeichnisTests: XCTestCase {
    private func wegwerfverzeichnis() -> URL {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("datenverzeichnis-\(UUID().uuidString)")
            .appendingPathComponent("Lifeline")
    }

    private func isAusgenommen(_ url: URL) throws -> Bool {
        // Eine frische URL: die Werte nicht aus dem Zwischenspeicher der vorigen lesen.
        let frisch = URL(fileURLWithPath: url.path, isDirectory: true)
        return try XCTUnwrap(
            frisch.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup)
    }

    func testEinFehlendesVerzeichnisEntstehtOhneSicherung() throws {
        let verzeichnis = wegwerfverzeichnis()
        defer { try? FileManager.default.removeItem(at: verzeichnis.deletingLastPathComponent()) }

        try Datenverzeichnis.prepare(verzeichnis)

        var istVerzeichnis: ObjCBool = false
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: verzeichnis.path, isDirectory: &istVerzeichnis))
        XCTAssertTrue(istVerzeichnis.boolValue)
        XCTAssertTrue(try isAusgenommen(verzeichnis))
    }

    func testEinVorhandenesVerzeichnisBehaeltSeineDateienUndDieMarkierung() throws {
        let verzeichnis = wegwerfverzeichnis()
        defer { try? FileManager.default.removeItem(at: verzeichnis.deletingLastPathComponent()) }
        try FileManager.default.createDirectory(at: verzeichnis, withIntermediateDirectories: true)
        let datei = verzeichnis.appendingPathComponent("server.json")
        try Data("{}".utf8).write(to: datei, options: .atomic)

        // Jeder Start ruft es erneut.
        try Datenverzeichnis.prepare(verzeichnis)
        try Datenverzeichnis.prepare(verzeichnis)

        XCTAssertTrue(try isAusgenommen(verzeichnis))
        XCTAssertEqual(try Data(contentsOf: datei), Data("{}".utf8))
        // Ersetzt eine Ablage ihre Datei atomar, bleibt die Markierung am Verzeichnis.
        try Data("[]".utf8).write(to: datei, options: .atomic)
        XCTAssertTrue(try isAusgenommen(verzeichnis))
    }
}
