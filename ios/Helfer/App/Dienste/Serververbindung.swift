import Foundation
import HelferKern
import os

/// Antwort des Servers; `status` 0 heißt Netzfehler ohne Antwort (wie `entscheide(status:grund:)`).
struct Rueckmeldung: Sendable {
    let status: Int
    let daten: Data

    static let netzfehler = Rueckmeldung(status: 0, daten: Data())

    var antwort: Antwort { entscheide(status: status, grund: grund) }
    var istErfolg: Bool { (200...299).contains(status) }

    func dekodiert<T: Decodable>(_ typ: T.Type) -> T? {
        try? Wire.decoder.decode(T.self, from: daten)
    }

    /// `error` des Fehler-Bodys (`{error, reason?}`), für die Anzeige.
    var fehlertext: String? { feld("error") }
    /// `reason` des Fehler-Bodys, etwa `tracking_off`.
    var grund: String? { feld("reason") }

    private func feld(_ name: String) -> String? {
        guard let objekt = try? JSONSerialization.jsonObject(with: daten) as? [String: Any]
        else { return nil }
        return objekt[name] as? String
    }
}

/// Folgt keiner Weiterleitung (ADR-0101: nur der Server der Kopplung). Das `Cookie` setzt die
/// Verbindung von Hand; `URLSession` kopierte es beim Folgen in die Anfrage an die neue Adresse.
/// Ohne neue Anfrage endet die Aufgabe mit der 3xx-Antwort selbst, die wie ein Serverfehler gilt
/// (`entscheide`: wiederholen).
final class OhneWeiterleitung: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
    ) async -> URLRequest? {
        nil
    }
}

/// Verbindung zum Server der einen Kopplung (ADR-0101: nur an diesen Server und nur mit der
/// Sitzung dieser Kopplung, ohne Weiterleitungen) oder zur Heimat (ADR-0153: mit dem
/// Geräteschlüssel). Eine eigene `URLSession` ohne gemeinsamen Cookie-Speicher: das Cookie
/// `lifeline_sid` nimmt die Verbindung aus `Set-Cookie` selbst an und schickt es selbst mit, die
/// Ablage ist der Schlüsselbund (`Sitzungsablage`). So landet es nie in einer Datei des Systems.
/// Unter TLS heißt es beim Server `__Host-lifeline_sid` (LLH-2397, ADR-0180); abgelegt wird nur
/// der Wert, der Name folgt der Adresse (`cookieKopf`).
/// Den Geräteschlüssel schickt sie nur als `Authorization: Bearer` und nur an
/// `/api/helper-devices/…` (`geraetePfad`); die Heimat-Verbindung legt das Modell nur für die
/// Adresse der Heimat an.
@MainActor
final class Serververbindung {
    /// `SESSION_COOKIE` in crates/lifeline-fachmodule/src/auth/session.rs.
    nonisolated static let cookieName = "lifeline_sid"
    /// `SESSION_COOKIE_TLS` in crates/lifeline-fachmodule/src/auth/session.rs: der Name unter TLS (LLH-2397).
    nonisolated static let cookieNameTLS = "__Host-lifeline_sid"
    /// Die einzigen Routen, an die der Geräteschlüssel geht (src/app.rs, ADR-0153).
    static let geraetePfad = "api/helper-devices/"

    /// Eine Sitzung für alle Verbindungen: ohne Cookie-Speicher und Cache, ohne Weiterleitungen.
    /// Geteilt, weil eine `URLSession` mit Delegate bis zum `invalidate` lebt.
    nonisolated static let session: URLSession = {
        let konfiguration = URLSessionConfiguration.ephemeral
        konfiguration.httpCookieAcceptPolicy = .never
        konfiguration.httpShouldSetCookies = false
        konfiguration.httpCookieStorage = nil
        konfiguration.urlCache = nil
        konfiguration.timeoutIntervalForRequest = 20
        konfiguration.httpAdditionalHeaders = [
            "Accept": "application/json",
            "User-Agent": kennung,
        ]
        return URLSession(
            configuration: konfiguration, delegate: OhneWeiterleitung(), delegateQueue: nil)
    }()

    private nonisolated static let protokoll = Logger(
        subsystem: "dev.rubeen.lifeline.helfer", category: "Serververbindung")

    let server: URL
    private(set) var cookie: String?
    /// Geräteschlüssel der Heimat (`llh_hg_…`); nie loggen.
    private let schluessel: String?
    /// Nur in Tests: ersetzt `session.data(for:)`.
    private let senden: Transport?

    typealias Transport = @MainActor (URLRequest) async throws -> (Data, URLResponse)

    init(server: URL, cookie: String?, schluessel: String? = nil, senden: Transport? = nil) {
        self.server = server
        self.cookie = cookie
        self.schluessel = schluessel
        self.senden = senden
    }

    /// Eigene Kennung und Version, damit der Server die Helfer-App erkennt.
    nonisolated static var kennung: String {
        let version =
            Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0"
        return "LifelineHelfer/\(version) (\(build); iOS)"
    }

    // MARK: Routen (src/app.rs)

    /// Zielliste der Einladung; der Code steht im Body, nie in der Adresse (Zugriffsprotokolle).
    func ziele(code: String) async -> Rueckmeldung {
        await anfrage("POST", "api/devices/helpers/targets", body: Zielanfrage(code: code))
    }

    func einloesen(_ einloesung: Einloesung) async -> Rueckmeldung {
        await anfrage("POST", "api/devices/helpers/redeem", body: einloesung)
    }

    func zustand() async -> Rueckmeldung {
        await anfrage("GET", "api/devices/me")
    }

    func zielAendern(_ ziel: ZielEingabe) async -> Rueckmeldung {
        await anfrage("PUT", "api/devices/me", body: Zielaenderung(target: ziel))
    }

    func sende(_ position: Position) async -> Rueckmeldung {
        await anfrage("PUT", "api/devices/me/position", body: Positionssendung(position))
    }

    func pausiere(_ pausiert: Bool) async -> Rueckmeldung {
        await anfrage("PUT", "api/devices/me/position", body: Pausensendung(paused: pausiert))
    }

    // MARK: Aufträge (Stufe 2, ADR-0111)

    /// Eigene Aufträge; 403 `not_confirmed` vor der Bestätigung.
    func auftraege() async -> Rueckmeldung {
        await anfrage("GET", "api/devices/me/tasks")
    }

    /// Annehmen, Ablehnen oder Erledigt an einer eigenen Empfängerzeile (LLH-2154) → `HelperTask`;
    /// 403 `not_confirmed`, 404 fremde Zeile, 422 aufgehoben, vollzogen oder falscher Zustand.
    /// Den Body (`reason`, `report`) baut der Kern (`Zeilenschritt.meldung`). Die ältere Quittung
    /// (`…/acknowledge`) bietet die App nicht mehr an.
    func schritt(
        _ schritt: Zeilenschritt, auftrag: Int64, empfaenger: Int64, text: String?
    ) async -> Rueckmeldung {
        await anfrage(
            "POST", "api/devices/me/tasks/\(auftrag)/recipients/\(empfaenger)/\(schritt.pfad)",
            body: schritt.meldung(text))
    }

    /// „Frei“ ohne Auftrag (LLH-2156): meldet Ziel und zugeordnete Person frei; 204, an einer
    /// vermittelten Kopplung 202. 403 `not_confirmed`, 409 `task_accepted`, solange ein eigener
    /// Auftrag angenommen und offen ist.
    func frei() async -> Rueckmeldung {
        await anfrage("POST", "api/devices/me/available")
    }

    /// Push-Anmeldung der Kopplung (ersetzt eine vorige); 204.
    func meldePushAn(_ anmeldung: Pushanmeldung) async -> Rueckmeldung {
        await anfrage("PUT", "api/devices/me/push", body: anmeldung)
    }

    /// Meldet Push ab; 204, auch ohne Anmeldung.
    func meldePushAb() async -> Rueckmeldung {
        await anfrage("DELETE", "api/devices/me/push")
    }

    /// „Ich bin raus“: beendet die Kopplung und entlässt die zugeordnete Kraft (LLH-2391); 204, die
    /// Sitzung ist danach ungültig.
    func raus() async -> Rueckmeldung {
        let antwort = await anfrage("POST", "api/devices/me/leave")
        cookie = nil
        return antwort
    }

    // MARK: Heimat (Geräteschlüssel, ADR-0153; src/routes/helfer_geraet.rs)

    /// Freischaltung beantragen mit dem Code des Org-QR (im Body, nie in der Adresse); 201
    /// `AntragAntwort`, 401 Code unbekannt oder widerrufen, 429 gedrosselt. Ohne Schlüssel.
    func beantragen(_ antrag: Antrag) async -> Rueckmeldung {
        await anfrage("POST", "api/helper-devices/enroll", body: antrag)
    }

    /// Stand der Freischaltung (`GeraetSelbst`); 401 ohne gültigen Schlüssel.
    func geraet() async -> Rueckmeldung {
        await anfrage("GET", "api/helper-devices/me")
    }

    /// Katalog der Qualifikationen der Organisation (`[Qualifikation]`).
    func katalog() async -> Rueckmeldung {
        await anfrage("GET", "api/helper-devices/me/qualifications")
    }

    /// Laufende Einsätze mit offener Selbstanmeldung (`[HeimatEinsatz]`).
    func einsaetze() async -> Rueckmeldung {
        await anfrage("GET", "api/helper-devices/me/incidents")
    }

    /// Ziele eines Einsatzes der Liste (`Zielliste`); 409 `enrollment_closed`/`relay_unsupported`.
    func ziele(einsatz: Int64) async -> Rueckmeldung {
        await anfrage("GET", "api/helper-devices/me/incidents/\(einsatz)/targets")
    }

    /// „Ich bin dabei“: 201 mit `Set-Cookie` und `Zustand`, wie das Einlösen.
    func beitreten(einsatz: Int64, _ beitreten: Beitreten) async -> Rueckmeldung {
        await anfrage("POST", "api/helper-devices/me/incidents/\(einsatz)/join", body: beitreten)
    }

    // MARK: Alarme (ADR-0176; src/routes/helfer_alarm.rs)

    /// Push-Anmeldung des Geräts für Alarme (ersetzt eine vorige); 204. Body wie die der Kopplung.
    func meldeGeraetPushAn(_ anmeldung: Pushanmeldung) async -> Rueckmeldung {
        await anfrage("PUT", "api/helper-devices/me/push", body: anmeldung)
    }

    /// Meldet die Push-Anmeldung des Geräts ab; 204, auch ohne.
    func meldeGeraetPushAb() async -> Rueckmeldung {
        await anfrage("DELETE", "api/helper-devices/me/push")
    }

    /// Offene Alarme des Geräts (`[HelferAlarm]`, `Alarme.liste`).
    func alarme() async -> Rueckmeldung {
        await anfrage("GET", "api/helper-devices/me/alarms")
    }

    /// Antwort auf einen Alarm; 204, 404 fremd, 409 `alarm_ended`, 422 Minuten.
    func antworte(alarm: Int64, _ sendung: Antwortsendung) async -> Rueckmeldung {
        await anfrage("POST", "api/helper-devices/me/alarms/\(alarm)/response", body: sendung)
    }

    /// Probealarm an dieses Gerät; 202, 429 mehr als einer je Minute.
    func probealarm() async -> Rueckmeldung {
        await anfrage("POST", "api/helper-devices/me/test-alarm")
    }

    // MARK: Sichtung an den Hub (LLH-2447, ADR-0156)

    /// Einsätze, an die das Gerät Sichtungen senden kann (`[Heimatsendeziel]`); Geräteschlüssel.
    func sendeziele() async -> Rueckmeldung {
        await anfrage("GET", "api/helper-devices/me/triage/incidents")
    }

    /// Sichtungen an einen Einsatz der Heimat (Geräteschlüssel); 200 `Sendeantwort`, 401
    /// Freischaltung entzogen, 404 Einsatz weg, 409 `relayed_incident`/`persons_module_hidden`.
    /// Den Body baut der Kern (`Sendeauftrag.kodiert`), er geht roh, ohne `Wire.encoder`.
    func sendeSichtung(einsatz: Int64, _ auftrag: Sendeauftrag) async -> Rueckmeldung {
        guard let daten = try? auftrag.kodiert() else { return .netzfehler }
        return await anfrage("POST", "api/helper-devices/me/incidents/\(einsatz)/triage", daten: daten)
    }

    /// Sichtungen an den Einsatz der Kopplung (Sitzung); 403 `not_confirmed` vor der Bestätigung.
    func sendeSichtung(_ auftrag: Sendeauftrag) async -> Rueckmeldung {
        guard let daten = try? auftrag.kodiert() else { return .netzfehler }
        return await anfrage("POST", "api/devices/me/triage", daten: daten)
    }

    /// Stand der eigenen Patienten im Hub (LLH-2451, Geräteschlüssel); 200 `Standantwort`, sonst
    /// dieselben Fehler wie beim Senden. Es wird nichts geschrieben.
    func holeSichtungsstand(einsatz: Int64, _ auftrag: Standauftrag) async -> Rueckmeldung {
        guard let daten = try? auftrag.kodiert() else { return .netzfehler }
        return await anfrage("POST", "api/helper-devices/me/incidents/\(einsatz)/triage/state", daten: daten)
    }

    /// Stand der eigenen Patienten im Einsatz der Kopplung (Sitzung, LLH-2451).
    func holeSichtungsstand(_ auftrag: Standauftrag) async -> Rueckmeldung {
        guard let daten = try? auftrag.kodiert() else { return .netzfehler }
        return await anfrage("POST", "api/devices/me/triage/state", daten: daten)
    }

    // MARK: Anfrage

    /// Die Anfrage an `pfad` auf dem Server dieser Verbindung: Sitzung als `Cookie`, der
    /// Geräteschlüssel nur an `geraetePfad`. `nil`, wenn der Body nicht kodierbar ist.
    func baueAnfrage(
        _ methode: String, _ pfad: String, body: (any Encodable & Sendable)? = nil, daten roh: Data? = nil
    ) -> URLRequest? {
        var request = URLRequest(url: server.appendingPathComponent(pfad))
        request.httpMethod = methode
        if let body {
            guard let daten = try? Wire.encoder.encode(body) else { return nil }
            request.httpBody = daten
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        } else if let roh {
            request.httpBody = roh
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let cookie {
            request.setValue(Self.cookieKopf(cookie, server: server), forHTTPHeaderField: "Cookie")
        }
        if let schluessel, pfad.hasPrefix(Self.geraetePfad) {
            request.setValue("Bearer \(schluessel)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    private func anfrage(
        _ methode: String, _ pfad: String, body: (any Encodable & Sendable)? = nil, daten: Data? = nil
    ) async -> Rueckmeldung {
        guard let request = baueAnfrage(methode, pfad, body: body, daten: daten), let url = request.url else {
            return .netzfehler
        }
        do {
            let (daten, antwort) =
                if let senden { try await senden(request) } else { try await Self.session.data(for: request) }
            guard let http = antwort as? HTTPURLResponse else { return .netzfehler }
            if (300...399).contains(http.statusCode) {
                // Nicht gefolgt (`OhneWeiterleitung`); das Ziel steht nicht im Protokoll.
                Self.protokoll.warning(
                    "Weiterleitung \(http.statusCode, privacy: .public) nicht verfolgt: \(methode, privacy: .public) \(pfad, privacy: .public)")
                return Rueckmeldung(status: http.statusCode, daten: Data())
            }
            uebernimmCookie(aus: http, url: url)
            return Rueckmeldung(status: http.statusCode, daten: daten)
        } catch {
            return .netzfehler
        }
    }

    /// Der `Cookie`-Kopf für die Sitzung: an `https` unter beiden Namen, damit die App auch mit
    /// einem Server spricht, der `__Host-` noch nicht kennt (ein neuer liest unter TLS nur ihn);
    /// sonst nur unter dem alten (LLH-2397).
    nonisolated static func cookieKopf(_ wert: String, server: URL) -> String {
        if server.scheme?.lowercased() == "https" {
            return "\(cookieNameTLS)=\(wert); \(cookieName)=\(wert)"
        }
        return "\(cookieName)=\(wert)"
    }

    /// Was `Set-Cookie` für die Sitzung sagt: `.some(nil)` löscht sie, `.some(wert)` ersetzt sie,
    /// `nil` lässt sie stehen. `__Host-lifeline_sid` gilt vor `lifeline_sid`: der Server löscht
    /// beim Umschreiben (LLH-2397) das alte Cookie in derselben Antwort, die das neue setzt.
    nonisolated static func sitzungAus(_ cookies: [HTTPCookie], jetzt: Date = Date()) -> String?? {
        guard
            let neu = cookies.first(where: { $0.name == cookieNameTLS })
                ?? cookies.first(where: { $0.name == cookieName })
        else { return nil }
        if neu.value.isEmpty || (neu.expiresDate.map { $0 <= jetzt } ?? false) {
            return .some(nil)
        }
        return .some(neu.value)
    }

    /// Nimmt ein neues Sitzungs-Cookie aus `Set-Cookie` an; ein leeres oder abgelaufenes löscht es.
    private func uebernimmCookie(aus antwort: HTTPURLResponse, url: URL) {
        guard let kopf = antwort.value(forHTTPHeaderField: "Set-Cookie") else { return }
        let cookies = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": kopf], for: url)
        if let neu = Self.sitzungAus(cookies) {
            cookie = neu
        }
    }
}
