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

    private func wegwerfverzeichnis() -> URL {
        let basis = FileManager.default.temporaryDirectory
            .appendingPathComponent("webdatenverzeichnis-\(UUID().uuidString)")
        aufraeumen.append { try? FileManager.default.removeItem(at: basis) }
        return basis.appendingPathComponent("WebKit")
    }

    private func isAusgenommen(_ url: URL) throws -> Bool {
        // Eine frische URL: die Werte nicht aus dem Zwischenspeicher der vorigen lesen.
        let frisch = URL(fileURLWithPath: url.path, isDirectory: true)
        return try XCTUnwrap(
            frisch.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup)
    }

    func testEinFehlendesWebkitVerzeichnisEntstehtOhneSicherung() throws {
        let webkit = wegwerfverzeichnis()

        try Webdatenverzeichnis.prepare(webkit, bundleID: "dev.test.app")

        var istVerzeichnis: ObjCBool = false
        XCTAssertTrue(FileManager.default.fileExists(atPath: webkit.path, isDirectory: &istVerzeichnis))
        XCTAssertTrue(istVerzeichnis.boolValue)
        XCTAssertTrue(try isAusgenommen(webkit))
    }

    func testBeideWurzelnUndJederSpeicherDarinBekommenIhreMarkierungDieDateienBleiben() throws {
        let webkit = wegwerfverzeichnis()
        let wurzeln = Webdatenverzeichnis.wurzeln(in: webkit, bundleID: "dev.test.app")
        XCTAssertEqual(
            wurzeln.map { $0.path.replacingOccurrences(of: webkit.path, with: "") },
            ["/WebsiteDataStore", "/dev.test.app/WebsiteDataStore"])
        let geraet = wurzeln[0].appendingPathComponent(UUID().uuidString)
        let cookies = geraet.appendingPathComponent("Cookies")
        try FileManager.default.createDirectory(at: cookies, withIntermediateDirectories: true)
        let datei = cookies.appendingPathComponent("Cookies.binarycookies")
        try Data("x".utf8).write(to: datei)
        let simulator = wurzeln[1].appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: simulator, withIntermediateDirectories: true)
        let lose = wurzeln[0].appendingPathComponent("lose.datei")
        try Data("y".utf8).write(to: lose)

        try Webdatenverzeichnis.prepare(webkit, bundleID: "dev.test.app")
        // Ein Speicher, den WebKit erst im Lauf anlegt, bekommt seine bei der nächsten Gelegenheit.
        let spaeter = wurzeln[0].appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: spaeter, withIntermediateDirectories: true)
        try Webdatenverzeichnis.prepare(webkit, bundleID: "dev.test.app")

        for verzeichnis in [webkit, wurzeln[0], wurzeln[1], geraet, simulator, spaeter] {
            XCTAssertTrue(try isAusgenommen(verzeichnis), verzeichnis.path)
        }
        XCTAssertEqual(try Data(contentsOf: datei), Data("x".utf8))
        XCTAssertEqual(try Data(contentsOf: lose), Data("y".utf8))
    }

    /// Wandert der Ort der Datenspeicher in einer künftigen iOS-Version, wird dieser Test rot, statt
    /// dass die Sicherung still wieder Sitzungs-Cookie und Offline-Daten mitnimmt.
    ///
    /// Eine echte Seite vom Testserver schreibt ein dauerhaftes Cookie, LocalStorage und IndexedDB
    /// wie die Oberfläche. Ein bloßes `httpCookieStore.setCookie` genügt nicht: CFNetwork schreibt
    /// die Cookie-Datei erst später (Lauf 48952652186). Im Simulator liegt der Speicher unter der
    /// Wurzel mit Bundle-ID, weil der Prozess dort keinen Sandbox-Container hat (Lauf 48954849626:
    /// unter `Library/WebKit/WebsiteDataStore/` lag nichts); auf dem Gerät unter der ohne.
    func testWebkitLegtDenSpeicherUnterEinerDerWurzelnAn() async throws {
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
        // WebKit benennt das Verzeichnis womöglich klein geschrieben (WTF::UUID); das Dateisystem
        // des Geräts unterscheidet Groß und Klein.
        let kandidaten = Webdatenverzeichnis.wurzeln().flatMap { wurzel in
            [id.uuidString, id.uuidString.lowercased()].map {
                wurzel.appendingPathComponent($0, isDirectory: true)
            }
        }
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
        var speicher = kandidaten.first { Self.hatInhalt($0) }
        while speicher == nil, ContinuousClock.now - beginn < .seconds(90) {
            try await Task.sleep(for: .milliseconds(200))
            speicher = kandidaten.first { Self.hatInhalt($0) }
        }
        // Für die Meldung: wohin legt WebKit den Speicher laut seiner Konfiguration, und wo liegt
        // etwas mit dieser UUID? Im Simulator das ganze Gerät, nicht nur der Container der App
        // (Lauf 48961082905: im Container lag nichts).
        let konfiguriert = Self.konfigurierteOrte(konfiguration.websiteDataStore)
        let fundorte = Self.fundorte(von: id.uuidString)
        print("LLH-2382 Speicher \(id.uuidString): konfiguriert \(konfiguriert); Fundorte \(fundorte)")
        let gefunden = try XCTUnwrap(
            speicher,
            "kein Speicher unter \(kandidaten.map(\.path)); konfiguriert \(konfiguriert); Fundorte \(fundorte)")

        try Webdatenverzeichnis.prepare()

        XCTAssertTrue(try isAusgenommen(Webdatenverzeichnis.webkit))
        XCTAssertTrue(try isAusgenommen(gefunden.deletingLastPathComponent()))
        XCTAssertTrue(try isAusgenommen(gefunden))
        if let web { Webviewfabrik.close(web) }
        web = nil
    }

    /// Nur zur Diagnose: die Pfade aus WebKits Konfiguration des Speichers. Die Schnittstelle ist
    /// nicht öffentlich; fehlt sie, bleibt die Liste leer.
    private static func konfigurierteOrte(_ speicher: WKWebsiteDataStore) -> [String: String] {
        guard speicher.responds(to: NSSelectorFromString("_configuration")),
            let konfiguration = speicher.value(forKey: "_configuration") as? NSObject
        else { return [:] }
        var orte: [String: String] = [:]
        for schluessel in [
            "generalStorageDirectory", "_webStorageDirectory", "_indexedDBDatabaseDirectory",
            "_cookieStorageFile", "networkCacheDirectory",
        ] where konfiguration.responds(to: NSSelectorFromString(schluessel)) {
            if let wert = konfiguration.value(forKey: schluessel) { orte[schluessel] = "\(wert)" }
        }
        return orte
    }

    /// Nur zur Diagnose: Pfade mit diesem Namen. Im Simulator ab dem Datenverzeichnis des Geräts
    /// (`…/data/Containers/Data/Application/<App>` → `…/data`), sonst ab dem Container der App;
    /// unlesbare Verzeichnisse überspringen statt abzubrechen.
    private static func fundorte(von name: String) -> [String] {
        var wurzel = URL.homeDirectory
        while wurzel.pathComponents.count > 1, wurzel.lastPathComponent != "data" {
            wurzel.deleteLastPathComponent()
        }
        if wurzel.lastPathComponent != "data" { wurzel = URL.homeDirectory }
        guard
            let durchlauf = FileManager.default.enumerator(
                at: wurzel, includingPropertiesForKeys: nil, options: [],
                errorHandler: { _, _ in true })
        else { return [] }
        var funde: [String] = []
        while let eintrag = durchlauf.nextObject() as? URL {
            guard eintrag.lastPathComponent.lowercased().contains(name.lowercased()) else { continue }
            funde.append(eintrag.path)
            durchlauf.skipDescendants()
            if funde.count >= 20 { break }
        }
        return funde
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
