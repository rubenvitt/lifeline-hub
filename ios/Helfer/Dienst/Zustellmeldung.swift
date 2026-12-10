import Foundation
import HelferKern

/// Zustellmeldung eines Alarms aus dem Mitteilungsdienst (ADR-0176): `POST
/// <heimat>/api/helper-devices/me/alarms/{id}/delivered` mit dem Geräteschlüssel als Bearer, ohne
/// Body. Der einzige Netzaufruf des Dienstes; er blockiert die Mitteilung nicht. Ziel ist nur die
/// Heimat aus dem Schlüsselbund, nie eine Adresse aus der Nutzlast. Eigene ephemere Sitzung ohne
/// Cookies, Cache und Weiterleitungen. Nie Schlüssel oder Alarmtext loggen.
enum Zustellmeldung {
    /// Kurzer Timeout: iOS lässt dem Dienst ohnehin nur Sekunden.
    static let frist: TimeInterval = 10

    final class OhneWeiterleitung: NSObject, URLSessionTaskDelegate, Sendable {
        func urlSession(
            _ session: URLSession, task: URLSessionTask,
            willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
        ) async -> URLRequest? {
            nil
        }
    }

    static let session: URLSession = {
        let konfiguration = URLSessionConfiguration.ephemeral
        konfiguration.httpCookieAcceptPolicy = .never
        konfiguration.httpShouldSetCookies = false
        konfiguration.httpCookieStorage = nil
        konfiguration.urlCache = nil
        konfiguration.timeoutIntervalForRequest = frist
        konfiguration.timeoutIntervalForResource = frist
        return URLSession(configuration: konfiguration, delegate: OhneWeiterleitung(), delegateQueue: nil)
    }()

    /// `nil` beim Probealarm und ohne Heimat oder Schlüssel (dann bleibt es bei der Mitteilung).
    static func anfrage(meldung: AlarmMeldung, heimat: URL?, schluessel: String?) -> URLRequest? {
        guard meldung.zustellmelden, let heimat, let schluessel else { return nil }
        var anfrage = URLRequest(
            url: heimat.appendingPathComponent(Alarme.zustellpfad(alarmId: meldung.alarmId)),
            timeoutInterval: frist)
        anfrage.httpMethod = "POST"
        anfrage.setValue("Bearer \(schluessel)", forHTTPHeaderField: "Authorization")
        return anfrage
    }

    /// Startet die Meldung und wartet nicht; ob sie ankommt, wenn iOS den Dienst danach beendet,
    /// wird am Gerät geprüft (Entwurf LLH-2569).
    static func senden(_ anfrage: URLRequest) {
        session.dataTask(with: anfrage).resume()
    }
}
