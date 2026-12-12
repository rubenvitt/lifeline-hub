import WebKit
import XCTest

@testable import LifelineHub

/// Die Datenspeicher der Webviews bleiben aus der Gerätesicherung (LLH-2382,
/// `Webdatenverzeichnis`). Die Markierung selbst an einem Wegwerf-Verzeichnis; der Ort gegen echtes
/// WebKit mit dem Speicher einer Wegwerf-UUID.
@MainActor
final class WebdatenverzeichnisTests: XCTestCase {
    private var aufraeumen: [() async -> Void] = []

    override func tearDown() async throws {
        for schritt in aufraeumen { await schritt() }
        aufraeumen = []
    }

    private func wegwerfwurzel() -> URL {
        let basis = FileManager.default.temporaryDirectory
            .appendingPathComponent("webdatenverzeichnis-\(UUID().uuidString)")
        aufraeumen.append { try? FileManager.default.removeItem(at: basis) }
        return basis.appendingPathComponent("WebKit").appendingPathComponent("WebsiteDataStore")
    }

    private func isAusgenommen(_ url: URL) throws -> Bool {
        // Eine frische URL: die Werte nicht aus dem Zwischenspeicher der vorigen lesen.
        let frisch = URL(fileURLWithPath: url.path, isDirectory: true)
        return try XCTUnwrap(
            frisch.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup)
    }

    func testEineFehlendeWurzelEntstehtOhneSicherung() throws {
        let wurzel = wegwerfwurzel()

        try Webdatenverzeichnis.prepare(wurzel)

        var istVerzeichnis: ObjCBool = false
        XCTAssertTrue(FileManager.default.fileExists(atPath: wurzel.path, isDirectory: &istVerzeichnis))
        XCTAssertTrue(istVerzeichnis.boolValue)
        XCTAssertTrue(try isAusgenommen(wurzel))
    }

    func testJederSpeicherDarinBekommtSeineMarkierungDieDateienBleiben() throws {
        let wurzel = wegwerfwurzel()
        let erster = wurzel.appendingPathComponent(UUID().uuidString)
        let cookies = erster.appendingPathComponent("Cookies")
        try FileManager.default.createDirectory(at: cookies, withIntermediateDirectories: true)
        let datei = cookies.appendingPathComponent("Cookies.binarycookies")
        try Data("x".utf8).write(to: datei)
        let lose = wurzel.appendingPathComponent("lose.datei")
        try Data("y".utf8).write(to: lose)

        try Webdatenverzeichnis.prepare(wurzel)
        // Ein Speicher, den WebKit erst im Lauf anlegt, bekommt seine bei der nächsten Gelegenheit.
        let zweiter = wurzel.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: zweiter, withIntermediateDirectories: true)
        try Webdatenverzeichnis.prepare(wurzel)

        XCTAssertTrue(try isAusgenommen(wurzel))
        XCTAssertTrue(try isAusgenommen(erster))
        XCTAssertTrue(try isAusgenommen(zweiter))
        XCTAssertEqual(try Data(contentsOf: datei), Data("x".utf8))
        XCTAssertEqual(try Data(contentsOf: lose), Data("y".utf8))
    }

    /// Wandert der Ort der Datenspeicher in einer künftigen iOS-Version, wird dieser Test rot, statt
    /// dass die Sicherung still wieder Sitzungs-Cookie und Offline-Daten mitnimmt.
    func testWebkitLegtDenSpeicherUnterDerWurzelAnSamtCookieDatei() async throws {
        await WebkitVorlauf.sicherstellen()
        let id = UUID()
        aufraeumen.append { try? await WKWebsiteDataStore.remove(forIdentifier: id) }
        let speicherverzeichnis = Webdatenverzeichnis.wurzel.appendingPathComponent(id.uuidString)
        let cookieDatei = speicherverzeichnis.appendingPathComponent("Cookies")
            .appendingPathComponent("Cookies.binarycookies")
        do {
            let speicher = WKWebsiteDataStore(forIdentifier: id)
            // Dauerhaft wie das Sitzungs-Cookie des Servers (`Max-Age`, LLH-2322).
            let cookie = try XCTUnwrap(
                HTTPCookie(properties: [
                    .domain: "elw.local", .path: "/", .name: "sitzung", .value: "1", .secure: "TRUE",
                    .expires: Date().addingTimeInterval(3600),
                ]))
            await speicher.httpCookieStore.setCookie(cookie)
        }
        let beginn = ContinuousClock.now
        while !FileManager.default.fileExists(atPath: cookieDatei.path),
            ContinuousClock.now - beginn < .seconds(30)
        {
            try await Task.sleep(for: .milliseconds(100))
        }
        let inhalt = (try? FileManager.default.subpathsOfDirectory(atPath: speicherverzeichnis.path))
            ?? []
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: cookieDatei.path),
            "keine Cookie-Datei unter \(speicherverzeichnis.path), dort liegt: \(inhalt)")

        try Webdatenverzeichnis.prepare()

        XCTAssertTrue(try isAusgenommen(Webdatenverzeichnis.wurzel))
        XCTAssertTrue(try isAusgenommen(speicherverzeichnis))
    }
}
