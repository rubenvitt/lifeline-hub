import HelferKern
import XCTest

@testable import LifelineHelfer

/// Alarmierung im Modell (ADR-0176, LLH-2569): Schalter, Push am Gerät, Probealarm, Alarme laden,
/// Antwort und Anmelden. Das Netz ist eine Probe (`HelferModell.netz`), Mitteilungsrecht, Token
/// und Push-Schlüssel ein `Alarmsystem` aus Closures; der echte Schlüsselbund antwortet im
/// Simulator ohne Signatur nicht.
@MainActor
final class HelferAlarmTests: XCTestCase {
    let heimat = URL(string: "https://hub.musterstadt.example/")!

    /// Zeichnet Anfragen auf und antwortet je „METHODE /pfad“ der Reihe nach, sonst mit 204.
    /// Status 0 ist ein Netzfehler.
    @MainActor
    final class Netzprobe {
        struct Antwort {
            let status: Int
            let json: String
            var kopf: [String: String] = [:]
        }

        var anfragen: [URLRequest] = []
        var antworten: [String: [Antwort]] = [:]

        func senden(_ anfrage: URLRequest) async throws -> (Data, URLResponse) {
            anfragen.append(anfrage)
            // Eine echte Anfrage gibt den Hauptakteur frei; so trifft ein zweiter Tipp auf die erste.
            await Task.yield()
            let weg = "\(anfrage.httpMethod ?? "") \(anfrage.url?.path ?? "")"
            var antwort = Antwort(status: 204, json: "")
            if var liste = antworten[weg], !liste.isEmpty {
                antwort = liste.removeFirst()
                antworten[weg] = liste
            }
            guard antwort.status != 0, let url = anfrage.url,
                let http = HTTPURLResponse(
                    url: url, statusCode: antwort.status, httpVersion: nil, headerFields: antwort.kopf)
            else { throw URLError(.notConnectedToInternet) }
            return (Data(antwort.json.utf8), http)
        }

        func antworte(_ weg: String, _ status: Int, _ json: String = "", kopf: [String: String] = [:]) {
            antworten[weg, default: []].append(Antwort(status: status, json: json, kopf: kopf))
        }

        /// „METHODE https://…/pfad“ je Anfrage.
        var wege: [String] { anfragen.map { "\($0.httpMethod ?? "") \($0.url?.absoluteString ?? "")" } }

        func body(_ i: Int) -> [String: Any]? {
            anfragen[i].httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        }
    }

    var netz = Netzprobe()
    var mitteilungenErlaubt = true
    var kritisch = false
    var tokenDa = true
    var vergessen = 0
    var ortungErlaubt = false

    private func system() -> Alarmsystem {
        var system = Alarmsystem()
        system.mitteilungenErlaubt = { self.mitteilungenErlaubt }
        system.mitteilungenVerweigert = { !self.mitteilungenErlaubt }
        system.kritisch = { self.kritisch }
        system.token = {
            guard self.tokenDa else { throw Pushfehler() }
            return Data([0xab, 0xcd])
        }
        system.anmeldung = { token, kritisch in
            Pushanmeldung(
                registrationId: "geraet-kennung", token: Geraetetoken.hex(token), environment: "sandbox",
                key: "AAAA", criticalAlerts: kritisch)
        }
        system.vergessen = { self.vergessen += 1 }
        system.ortungErlaubt = { self.ortungErlaubt }
        return system
    }

    private func wegwerfVerzeichnis() -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("HelferAlarmTests-\(UUID().uuidString)", isDirectory: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }

    /// Eigenes, freigeschaltetes Handy mit Profil; die Alarmierung wie angegeben.
    private func modell(alarmierung: Bool = false, nutzung: Nutzung = .eigen) throws -> HelferModell {
        let ablage = Profilablage(verzeichnis: wegwerfVerzeichnis())
        try ablage.prepare()
        try ablage.speichern(Beispiel.profil)
        let modell = HelferModell(
            umgebung: .test, profilablage: ablage,
            heimat: Heimatablage.Stand(
                heimat: heimat, nutzung: nutzung, freischaltung: .freigeschaltet,
                schluessel: "llh_hg_geheim", alarmierung: alarmierung))
        modell.netz = { [netz] in try await netz.senden($0) }
        modell.system = system()
        return modell
    }

    // MARK: Schalter und Push am Gerät

    func testDieKarteGibtEsNurAufDemEigenenFreigeschaltetenHandyMitProfil() throws {
        XCTAssertTrue(try modell().zeigtAlarmierung)
        XCTAssertFalse(try modell(nutzung: .geteilt).zeigtAlarmierung)
        let ohne = HelferModell(
            umgebung: .test,
            heimat: Heimatablage.Stand(heimat: heimat, freischaltung: .beantragt, schluessel: "k"))
        XCTAssertFalse(ohne.zeigtAlarmierung)
    }

    func testEinschaltenMeldetDasGeraetMitCriticalAlertsAn() async throws {
        kritisch = true
        let modell = try modell()
        XCTAssertFalse(modell.alarmierungAn, "Vorgabe aus")
        await modell.setzeAlarmierung(true)
        XCTAssertTrue(modell.alarmierungAn)
        XCTAssertEqual(netz.wege, ["PUT https://hub.musterstadt.example/api/helper-devices/me/push"])
        XCTAssertEqual(netz.anfragen[0].value(forHTTPHeaderField: "Authorization"), "Bearer llh_hg_geheim")
        let body = try XCTUnwrap(netz.body(0))
        XCTAssertEqual(body["registration_id"] as? String, "geraet-kennung")
        XCTAssertEqual(body["token"] as? String, "abcd")
        XCTAssertEqual(body["environment"] as? String, "sandbox")
        XCTAssertEqual(body["key"] as? String, "AAAA")
        XCTAssertEqual(body["critical_alerts"] as? Bool, true)
        XCTAssertNil(modell.alarmierungHinweis)
        // Ein zweites Melden im selben Lauf ohne Änderung geht nicht an den Server.
        await modell.meldeGeraetPushAn()
        XCTAssertEqual(netz.anfragen.count, 1)
        // Geänderte Critical-Einstellung: neu anmelden.
        kritisch = false
        await modell.meldeGeraetPushAn()
        XCTAssertEqual(netz.anfragen.count, 2)
        XCTAssertEqual(netz.body(1)?["critical_alerts"] as? Bool, false)
        XCTAssertEqual(modell.alarmierungHinweis, AlarmAnzeige.hinweisKritischFehlt)
    }

    func testAusschaltenMeldetAbUndVergisstKennungUndSchluessel() async throws {
        let modell = try modell(alarmierung: true)
        await modell.setzeAlarmierung(false)
        XCTAssertFalse(modell.alarmierungAn)
        XCTAssertEqual(netz.wege, ["DELETE https://hub.musterstadt.example/api/helper-devices/me/push"])
        XCTAssertEqual(vergessen, 1)
        XCTAssertNil(modell.alarmierungHinweis)
    }

    func testDieHinweiseFolgenDerWichtigkeit() async throws {
        mitteilungenErlaubt = false
        let modell = try modell()
        await modell.setzeAlarmierung(true)
        XCTAssertTrue(modell.alarmierungAn)
        XCTAssertTrue(netz.anfragen.isEmpty, "ohne Mitteilungen keine Anmeldung")
        XCTAssertEqual(modell.alarmierungHinweis, AlarmAnzeige.hinweisMitteilungenAus)
        mitteilungenErlaubt = true
        tokenDa = false
        await modell.meldeGeraetPushAn()
        XCTAssertEqual(modell.alarmierungHinweis, AlarmAnzeige.hinweisPushFehlt)
        tokenDa = true
        netz.antworte("PUT /api/helper-devices/me/push", 500)
        await modell.meldeGeraetPushAn()
        XCTAssertEqual(modell.alarmierungHinweis, AlarmAnzeige.hinweisPushFehlt)
        await modell.meldeGeraetPushAn()
        XCTAssertEqual(modell.alarmierungHinweis, AlarmAnzeige.hinweisKritischFehlt)
    }

    /// Heimatwechsel: das Abmelden geht an die alte Heimat mit dem alten Schlüssel.
    func testEinHeimatwechselMeldetErstBeiDerAltenHeimatAb() async throws {
        let modell = try modell(alarmierung: true)
        modell.heimatAendern()
        XCTAssertTrue(modell.adresseEingegeben("anderer.example"))
        await modell.alarmAbmeldung?.value
        XCTAssertEqual(netz.wege, ["DELETE https://hub.musterstadt.example/api/helper-devices/me/push"])
        XCTAssertEqual(netz.anfragen[0].value(forHTTPHeaderField: "Authorization"), "Bearer llh_hg_geheim")
        XCTAssertFalse(modell.alarmierungAn)
        XCTAssertEqual(vergessen, 1)
    }

    func test401SchaltetAusUndEntziehtDieFreischaltung() async throws {
        let modell = try modell()
        netz.antworte("PUT /api/helper-devices/me/push", 401)
        await modell.setzeAlarmierung(true)
        XCTAssertFalse(modell.alarmierungAn)
        XCTAssertEqual(modell.freischaltung, .entzogen)
        XCTAssertEqual(vergessen, 1)
        XCTAssertEqual(netz.anfragen.count, 1, "kein DELETE mit einem ungültigen Schlüssel")
    }

    func testEinGeteiltesGeraetHatKeineAlarmierung() async throws {
        let modell = try modell(alarmierung: true)
        modell.aendereNutzung(.geteilt)
        await modell.alarmAbmeldung?.value
        XCTAssertFalse(modell.alarmierungAn)
        XCTAssertEqual(netz.wege, ["DELETE https://hub.musterstadt.example/api/helper-devices/me/push"])
        await modell.setzeAlarmierung(true)
        XCTAssertFalse(modell.alarmierungAn, "geteilt lässt sich nicht einschalten")
    }

    func testProbealarm() async throws {
        let modell = try modell(alarmierung: true)
        netz.antworte("POST /api/helper-devices/me/test-alarm", 202)
        netz.antworte("POST /api/helper-devices/me/test-alarm", 429)
        await modell.probealarm()
        XCTAssertEqual(modell.probealarmMeldung, AlarmAnzeige.probealarmUnterwegs)
        await modell.probealarm()
        XCTAssertEqual(modell.probealarmMeldung, AlarmAnzeige.probealarmWarten)
        XCTAssertEqual(
            netz.wege, Array(repeating: "POST https://hub.musterstadt.example/api/helper-devices/me/test-alarm", count: 2))
        XCTAssertNil(netz.anfragen[0].httpBody)
    }
}
