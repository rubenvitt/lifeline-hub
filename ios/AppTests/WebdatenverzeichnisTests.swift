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
    ///
    /// Eine echte Seite vom Testserver schreibt ein dauerhaftes Cookie, LocalStorage und IndexedDB
    /// wie die Oberfläche. Ein bloßes `httpCookieStore.setCookie` genügt nicht: danach lag im CI
    /// nach 30 s noch nichts auf der Platte (Lauf 48952652186), CFNetwork schreibt die
    /// Cookie-Datei erst später. Belegt wird deshalb der Speicher selbst, die Cookie-Datei nur im
    /// Protokoll.
    func testWebkitLegtDenSpeicherUnterDerWurzelAn() async throws {
        await WebkitVorlauf.sicherstellen()
        let server = Testserver(routen: [
            "/": .init(
                status: 200, contentType: "text/html; charset=utf-8", cacheControl: "no-store",
                koerper: Data(Self.speicherseite.utf8))
        ])
        let port = try await server.start()
        let id = UUID()
        aufraeumen.append {
            server.stop()
            try? await WKWebsiteDataStore.remove(forIdentifier: id)
        }
        let speicherverzeichnis = Webdatenverzeichnis.wurzel.appendingPathComponent(id.uuidString)
        let konfiguration = WKWebViewConfiguration()
        konfiguration.websiteDataStore = WKWebsiteDataStore(forIdentifier: id)
        var web: WKWebView? = WKWebView(frame: .zero, configuration: konfiguration)
        web?.load(URLRequest(url: try XCTUnwrap(URL(string: "https://\(Testserver.host):\(port)/"))))

        var geschrieben = false
        let beginn = ContinuousClock.now
        while !geschrieben, ContinuousClock.now - beginn < .seconds(60) {
            let wert = try? await web?.callAsyncJavaScript(
                "return window.__geschrieben === true", contentWorld: .page)
            geschrieben = (wert as? Bool) == true
            if !geschrieben { try await Task.sleep(for: .milliseconds(200)) }
        }
        XCTAssertTrue(geschrieben, "Seite hat nicht geschrieben; \(server.bericht)")
        while !Self.hatInhalt(speicherverzeichnis), ContinuousClock.now - beginn < .seconds(90) {
            try await Task.sleep(for: .milliseconds(200))
        }
        let inhalt =
            (try? FileManager.default.subpathsOfDirectory(atPath: speicherverzeichnis.path)) ?? []
        print("LLH-2382 Speicher \(id.uuidString): \(inhalt.sorted())")
        XCTAssertTrue(
            Self.hatInhalt(speicherverzeichnis),
            "kein Speicher unter \(speicherverzeichnis.path); unter der Wurzel liegt: "
                + "\((try? FileManager.default.contentsOfDirectory(atPath: Webdatenverzeichnis.wurzel.path)) ?? [])")

        try Webdatenverzeichnis.prepare()

        XCTAssertTrue(try isAusgenommen(Webdatenverzeichnis.wurzel))
        XCTAssertTrue(try isAusgenommen(speicherverzeichnis))
        if let web { Webviewfabrik.close(web) }
        web = nil
    }

    private static func hatInhalt(_ verzeichnis: URL) -> Bool {
        !((try? FileManager.default.subpathsOfDirectory(atPath: verzeichnis.path)) ?? []).isEmpty
    }

    /// Schreibt wie die Oberfläche: Cookie mit `Max-Age` (wie das Sitzungs-Cookie, LLH-2322),
    /// LocalStorage und IndexedDB; meldet sich nach dem Abschluss der Transaktion.
    private static let speicherseite = """
        <!doctype html><html><body><script>
        document.cookie = 'sitzung=1; Max-Age=3600; Secure; Path=/';
        localStorage.setItem('probe', '1');
        const anfrage = indexedDB.open('probe', 1);
        anfrage.onupgradeneeded = () => anfrage.result.createObjectStore('ablage');
        anfrage.onsuccess = () => {
          const tx = anfrage.result.transaction('ablage', 'readwrite');
          tx.objectStore('ablage').put('1', 'schluessel');
          tx.oncomplete = () => { window.__geschrieben = true; };
        };
        </script></body></html>
        """
}
