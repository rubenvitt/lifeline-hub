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

    // MARK: Alarme, Antwort und Anmelden

    static let wegAlarme = "GET /api/helper-devices/me/alarms"
    static let wegJoin42 = "POST /api/helper-devices/me/incidents/42/join"

    static func zustand(einsatz: Int64 = 42, ortung: Bool = false) -> String {
        #"{"state":"unbestaetigt","reason":null,"incident":{"id":"# + "\(einsatz)"
            + #","name":"Starkregen"},"target":null,"person":null,"is_tracker":false,"tracking_requested":"#
            + "\(ortung)" + #","paused":false,"expires_at":"2026-12-10 22:00:00","server_time":"2026-12-10 10:00:00"}"#
    }

    static let sitzung = ["Set-Cookie": "lifeline_sid=sitzung123; Path=/; HttpOnly; Secure"]

    static func alarm(_ id: Int64 = 3, einsatz: Int64 = 42, response: String? = nil, minutes: Int? = nil) -> String {
        let antwort = response.map { "\"\($0)\"" } ?? "null"
        let min = minutes.map(String.init) ?? "null"
        return #"{"id":"# + "\(id)" + #","incident_id":"# + "\(einsatz)"
            + #","keyword":"ÜBUNG – Starkregen","location":"Musterstadt, Marktplatz","text":"Sandsäcke füllen","triggered_at":"2026-12-10 10:00:00","response":"#
            + antwort + #","minutes":"# + min + "}"
    }

    /// Ein freigeschaltetes Handy mit offenem Alarm 3 (Einsatz 42), die Alarmseite offen.
    private func mitAlarm(_ alarme: String = "[\(alarm())]") async throws -> HelferModell {
        let modell = try modell()
        netz.antworte(Self.wegAlarme, 200, alarme)
        await modell.ladeAlarme()
        modell.oeffneAlarm(3)
        netz.anfragen = []
        return modell
    }

    func testDieAlarmeKommenUeberDieHeimatInDenSpeicher() async throws {
        let modell = try await mitAlarm()
        XCTAssertEqual(modell.offeneAlarme.map(\.id), [3])
        XCTAssertEqual(modell.gezeigterAlarm?.keyword, "ÜBUNG – Starkregen")
        XCTAssertTrue(modell.zeigtAlarmknoepfe)
        netz.antworte(Self.wegAlarme, 200, "[]")
        await modell.ladeAlarme()
        XCTAssertEqual(
            netz.wege, ["GET https://hub.musterstadt.example/api/helper-devices/me/alarms"])
        XCTAssertEqual(netz.anfragen[0].value(forHTTPHeaderField: "Authorization"), "Bearer llh_hg_geheim")
        XCTAssertTrue(modell.offeneAlarme.isEmpty)
        XCTAssertTrue(modell.alarmBeendet, "der offene Alarm ist weg: beendet")
        XCTAssertFalse(modell.zeigtAlarmknoepfe)
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.alarmBeendet)
    }

    func testKommeOhneKopplungAntwortetUndMeldetMitAlarmAn() async throws {
        let modell = try await mitAlarm()
        netz.antworte(Self.wegJoin42, 201, Self.zustand(), kopf: Self.sitzung)
        await modell.antworte(.komme)
        XCTAssertEqual(
            netz.wege,
            [
                "POST https://hub.musterstadt.example/api/helper-devices/me/alarms/3/response",
                "POST https://hub.musterstadt.example/api/helper-devices/me/incidents/42/join",
            ])
        XCTAssertEqual(netz.body(0)?["response"] as? String, "coming")
        XCTAssertNil(netz.body(0)?["minutes"])
        let join = try XCTUnwrap(netz.body(1))
        XCTAssertEqual(join["alarm_id"] as? Int, 3)
        XCTAssertEqual(join["track"] as? Bool, false, "ohne Ortungsrecht keine Ortung, nie fragen")
        XCTAssertNil(join["target"], "ohne Ziel")
        XCTAssertEqual((join["profile"] as? [String: Any])?["name"] as? String, Beispiel.profil.name)
        XCTAssertNil(netz.anfragen[1].value(forHTTPHeaderField: "Cookie"))
        XCTAssertEqual(modell.phase, .unbestaetigt)
        XCTAssertEqual(modell.gezeigterAlarm?.response, "coming")
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.angemeldet)
        XCTAssertFalse(modell.alarmErneutAnmelden)

        // Wechsel auf „Komme in 10 min“: an diesem Einsatz gekoppelt, kein zweites join.
        netz.anfragen = []
        await modell.antworte(.kommeIn(10))
        XCTAssertEqual(netz.wege, ["POST https://hub.musterstadt.example/api/helper-devices/me/alarms/3/response"])
        XCTAssertEqual(netz.body(0)?["minutes"] as? Int, 10)
        XCTAssertEqual(modell.gezeigterAlarm?.minutes, 10)
    }

    func testMitOrtungsrechtMeldetDasAnmeldenMitOrtungAn() async throws {
        ortungErlaubt = true
        let modell = try await mitAlarm()
        netz.antworte(Self.wegJoin42, 201, Self.zustand(ortung: true), kopf: Self.sitzung)
        await modell.antworte(.kommeIn(5))
        XCTAssertEqual(netz.body(1)?["track"] as? Bool, true)
        XCTAssertTrue(modell.anmeldung.ortungGewuenscht)
    }

    func testAnEinemAnderenEinsatzGekoppeltNurAntworten() async throws {
        let modell = try await mitAlarm("[\(Self.alarm()), \(Self.alarm(4, einsatz: 7))]")
        netz.antworte(Self.wegJoin42, 201, Self.zustand(), kopf: Self.sitzung)
        await modell.antworte(.komme)
        XCTAssertEqual(modell.phase, .unbestaetigt)
        modell.oeffneAlarm(4)
        netz.anfragen = []
        await modell.antworte(.komme)
        XCTAssertEqual(netz.wege, ["POST https://hub.musterstadt.example/api/helper-devices/me/alarms/4/response"])
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.schonAngemeldet)
        XCTAssertEqual(modell.phase, .unbestaetigt, "die Anmeldung am anderen Einsatz bleibt")
    }

    func testKommeNichtMeldetNieAn() async throws {
        let modell = try await mitAlarm()
        await modell.antworte(.kommeNicht)
        XCTAssertEqual(netz.anfragen.count, 1)
        XCTAssertEqual(netz.body(0)?["response"] as? String, "not_coming")
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertNil(modell.alarmMeldung)
        XCTAssertEqual(modell.gezeigterAlarm?.response, "not_coming")
    }

    func testGeschlosseneSelbstanmeldungLaesstDieAntwortGelten() async throws {
        let modell = try await mitAlarm()
        netz.antworte(Self.wegJoin42, 409, #"{"error":"x","reason":"enrollment_closed"}"#)
        await modell.antworte(.komme)
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.anmeldungGeschlossen)
        XCTAssertEqual(modell.gezeigterAlarm?.response, "coming")
        XCTAssertEqual(modell.phase, .zuhause)
        XCTAssertFalse(modell.alarmErneutAnmelden)
    }

    func testGescheitertesAnmeldenLaesstSichWiederholen() async throws {
        let modell = try await mitAlarm()
        netz.antworte(Self.wegJoin42, 503)
        await modell.antworte(.komme)
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.anmeldenFehlgeschlagen)
        XCTAssertTrue(modell.alarmErneutAnmelden)
        XCTAssertEqual(netz.anfragen.count, 2, "keine Wiederholung von selbst")
        netz.antworte(Self.wegJoin42, 201, Self.zustand(), kopf: Self.sitzung)
        await modell.erneutAnmelden()
        XCTAssertEqual(netz.anfragen.count, 3)
        XCTAssertEqual(netz.body(2)?["alarm_id"] as? Int, 3)
        XCTAssertEqual(modell.phase, .unbestaetigt)
        XCTAssertFalse(modell.alarmErneutAnmelden)
    }

    func testEinBeendeterAlarmNimmtDieKnoepfe() async throws {
        let modell = try await mitAlarm()
        netz.antworte("POST /api/helper-devices/me/alarms/3/response", 409, #"{"error":"x","reason":"alarm_ended"}"#)
        await modell.antworte(.komme)
        XCTAssertTrue(modell.alarmBeendet)
        XCTAssertFalse(modell.zeigtAlarmknoepfe)
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.alarmBeendet)
        XCTAssertTrue(modell.offeneAlarme.isEmpty)
        XCTAssertEqual(netz.anfragen.count, 1, "kein join")
    }

    func testEineGescheiterteAntwortBittetUmEinenNeuenVersuch() async throws {
        let modell = try await mitAlarm()
        netz.antworte("POST /api/helper-devices/me/alarms/3/response", 0)
        await modell.antworte(.komme)
        XCTAssertEqual(modell.alarmMeldung, AlarmAnzeige.antwortFehler)
        XCTAssertNil(modell.gezeigterAlarm?.response)
        XCTAssertTrue(modell.zeigtAlarmknoepfe)
    }

    func testZweimalSchnellTippenSendetEineAntwort() async throws {
        let modell = try await mitAlarm()
        netz.antworte(Self.wegJoin42, 201, Self.zustand(), kopf: Self.sitzung)
        async let erste: Void = modell.antworte(.komme)
        async let zweite: Void = modell.antworte(.komme)
        _ = await (erste, zweite)
        XCTAssertEqual(netz.wege.filter { $0.hasSuffix("/response") }.count, 1)
        XCTAssertEqual(netz.wege.filter { $0.hasSuffix("/join") }.count, 1)
    }

    /// Tippen auf eine Mitteilung: ein Alarm öffnet seine Seite und lädt; der Probealarm (ID 0)
    /// zeigt nur Titel und Text, ohne Knöpfe und ohne Netz.
    func testTippenOeffnetDieAlarmseite() async throws {
        let modell = try modell()
        modell.meldungAngetippt(alarm: 0)
        XCTAssertEqual(modell.geoeffneterAlarm, 0)
        XCTAssertFalse(modell.zeigtAlarmknoepfe)
        XCTAssertNil(modell.gezeigterAlarm)
        netz.antworte(Self.wegAlarme, 200, "[\(Self.alarm())]")
        modell.meldungAngetippt(alarm: 3)
        XCTAssertEqual(modell.geoeffneterAlarm, 3)
        await modell.ladeAlarme()
        XCTAssertEqual(modell.gezeigterAlarm?.id, 3)
        XCTAssertTrue(modell.zeigtAlarmknoepfe)
    }
}
