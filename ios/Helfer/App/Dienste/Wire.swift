import Foundation
import HelferKern

// Wire-Typen der Helfer-Routen (crates/lifeline-fachmodule/src/helfer/anmeldung.rs, src/routes/helfer.rs; Routen mit
// Geräteschlüssel: src/routes/helfer_geraet.rs, crates/lifeline-fachmodule/src/helfer/geraet.rs; generiert in
// frontend/src/api/types.generated.ts). Die Felder sind die englischen Wire-Namen in camelCase;
// `Wire.decoder` und `Wire.encoder` übersetzen nach snake_case.

enum Wire {
    static var decoder: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }

    static var encoder: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        return encoder
    }

    /// Zeitpunkte des Servers (`expires_at`, `server_time`): UTC, `%Y-%m-%d %H:%M:%S`.
    static func serverzeit(_ text: String) -> Date? {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "UTC")
        format.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return format.date(from: text)
    }

    /// `recorded_at` nach RFC 3339.
    static func zeitpunkt(_ datum: Date) -> String {
        datum.formatted(.iso8601)
    }
}

/// Ein wählbares Ziel vor dem Einlösen (`HelferZielOption`).
struct ZielOption: Codable, Hashable, Sendable {
    /// `unit` oder `vehicle`.
    let kind: String
    let id: Int64
    /// Name der Einheit bzw. Funkrufname des Fahrzeugs.
    let name: String
    let callSign: String?
    let signFunction: String?
    let signOrganization: String?

    /// Eindeutig über Art und Kennung (Einheit und Fahrzeug können dieselbe Zahl tragen).
    var kennung: String { "\(kind)-\(id)" }
    var istFahrzeug: Bool { kind == "vehicle" }
    var eingabe: ZielEingabe { ZielEingabe(kind: kind, id: id) }
}

/// Antwort von `POST /api/devices/helpers/targets` und `GET
/// /api/helper-devices/me/incidents/{id}/targets` (`HelferZielliste`).
struct Zielliste: Decodable, Equatable, Sendable {
    let targets: [ZielOption]
    /// „Ortung im Einsatz“ der Organisation; fehlt bei einem älteren Server (dann erlaubt).
    let trackingAllowed: Bool?
    let personTrackingAllowed: Bool

    /// Ob „Mich orten lassen“ wählbar ist; ohne Angabe des Servers wie bisher ja.
    var ortungErlaubt: Bool { trackingAllowed ?? true }
    /// Ob „… auch als Person“ wählbar ist (nur mit Ortung im Einsatz).
    var personErlaubt: Bool { ortungErlaubt && personTrackingAllowed }
}

/// Ziel, wie die App es beim Einlösen und Ändern schickt (`ZielEingabe`).
struct ZielEingabe: Codable, Hashable, Sendable {
    let kind: String
    let id: Int64
}

/// Body von `POST /api/devices/helpers/targets`: der Code im Body, nie in der Adresse.
struct Zielanfrage: Encodable, Sendable {
    let code: String
}

/// Body von `POST /api/devices/helpers/redeem`. `displayName` ist der Name des Profils (ältere
/// Server kennen nur ihn), `track` ist „Mich orten lassen“ und geht immer mit.
struct Einloesung: Encodable, Sendable {
    let code: String
    let displayName: String
    let profile: Profilsendung
    let target: ZielEingabe
    let track: Bool
    let trackPerson: Bool
}

/// Profil auf dem Draht (`ProfilEingabe`): ohne Telefon fehlt `phone`.
struct Profilsendung: Encodable, Equatable, Sendable {
    let name: String
    let qualifications: [String]
    let phone: String?

    init(_ profil: Profil) {
        name = profil.name
        qualifications = profil.qualifikationen
        phone = profil.telefon
    }
}

/// Body von `POST /api/helper-devices/enroll` (`AntragBody`): Org-Code, Name der Person (bei einem
/// geteilten Gerät dessen Kennzeichnung), Gerätename und ob das Gerät geteilt ist.
struct Antrag: Encodable, Sendable {
    let code: String
    let name: String
    let deviceName: String
    let shared: Bool
}

/// Antwort auf den Antrag (`HelferGeraetAntrag`): der Geräteschlüssel `llh_hg_…`, nur hier und nur
/// einmal. Nie loggen.
struct AntragAntwort: Decodable, Sendable {
    let key: String
    /// `pending`, `approved` oder `blocked` (`Freischaltung(wire:)`).
    let state: String
}

/// Antwort von `GET /api/helper-devices/me` (`HelferGeraetSelbstAnzeige`).
struct GeraetSelbst: Decodable, Equatable, Sendable {
    let state: String
    let orgName: String
    let shared: Bool
    let lastEndReason: String?
    /// Vorgabe der geführten Vorsichtung (LLH-2449); `nil` = keine, die Wahl bleibt am Handy.
    let triageMethod: String?
}

/// Eine Qualifikation aus dem Katalog der Organisation (`GET
/// /api/helper-devices/me/qualifications`, `QualifikationRef`).
struct Qualifikation: Decodable, Hashable, Sendable {
    let id: Int64
    let label: String
}

/// Ein laufender Einsatz der Organisation mit offener Selbstanmeldung (`GET
/// /api/helper-devices/me/incidents`, `HelferGeraetEinsatz`).
struct HeimatEinsatz: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: Int64
    /// Stichwort, sonst die Bezeichnung des Einsatzes.
    let keyword: String
    let location: String?
    /// Beginn, UTC im Format des Servers (`Anzeige.beginn`).
    let startedAt: String
    /// Führende Stelle (`Anzeige.gefuehrtVon`).
    let ledBy: String?
    /// Spiegel: eine andere Stelle führt, die Heimat vermittelt.
    let relayed: Bool
    /// Die führende Stelle hat sich zuletzt gemeldet; sonst „ELW gerade nicht erreichbar“.
    let reachable: Bool
    /// Beitreten möglich; sonst „Nur vor Ort per QR“.
    let relaySupported: Bool
}

/// Body von `POST /api/helper-devices/me/incidents/{id}/join` (`BeitretenBody`): ohne Ziel fehlt
/// `target` (die Einsatzleitung teilt zu).
struct Beitreten: Encodable, Sendable {
    let profile: Profilsendung
    let target: ZielEingabe?
    let track: Bool
    let trackPerson: Bool
    /// Anmelden nach „Komme“ auf einen Alarm (ADR-0176); fehlt sonst.
    var alarmId: Int64? = nil
}

/// Body von `PUT /api/devices/me`.
struct Zielaenderung: Encodable, Sendable {
    let target: ZielEingabe
}

/// Body von `PUT /api/devices/me/position` mit einer Position.
struct Positionssendung: Encodable, Sendable {
    let lat: Double
    let lon: Double
    let accuracyM: Double?
    let recordedAt: String

    init(_ position: Position) {
        lat = position.latitude
        lon = position.longitude
        accuracyM = position.accuracy
        recordedAt = Wire.zeitpunkt(position.recordedAt)
    }
}

/// Body von `PUT /api/devices/me/position` zum Pausieren und Fortsetzen.
struct Pausensendung: Encodable, Sendable {
    let paused: Bool
}

/// Eigener Zustand der Kopplung (`HelferZustand`, `GET /api/devices/me` und Antwort auf das
/// Einlösen).
struct Zustand: Decodable, Equatable, Sendable {
    struct Einsatz: Decodable, Equatable, Sendable {
        let id: Int64
        let name: String
    }

    struct Ziel: Decodable, Equatable, Sendable {
        let kind: String
        let id: Int64
        let name: String
    }

    struct Person: Decodable, Equatable, Sendable {
        let id: Int64
        let name: String
    }

    /// `unbestaetigt`, `aktiv`, `abgelehnt` oder `beendet`.
    let state: String
    /// `HelferEndeGrund` als Wire-Wert (`Grund(wire:)`).
    let reason: String?
    let incident: Einsatz
    let target: Ziel?
    let person: Person?
    let isTracker: Bool
    /// „Mich orten lassen“ der Kraft; fehlt bei einem älteren Server (dann gewünscht).
    let trackingRequested: Bool?
    let paused: Bool
    let expiresAt: String
    let serverTime: String
    /// Die führende Instanz einer vermittelten Kopplung hat sich zuletzt gemeldet (LLH-2392);
    /// ohne Vermittlung und bei einem älteren Server fehlt es oder ist `true`.
    var reachable: Bool? = nil

    /// Was die Leitung beim Bestätigen gegeben hat und ob die Kraft geortet werden will
    /// (`Ereignis.zustand`).
    var rolle: Rolle {
        Rolle(isTracker: isTracker, personId: person?.id, ortungGewuenscht: trackingRequested ?? true)
    }

    /// Ablauf der Kopplung, auf die Uhr des Geräts umgerechnet (der Server nennt seine Uhrzeit mit).
    var ablauf: Date? {
        guard let ablauf = Wire.serverzeit(expiresAt), let server = Wire.serverzeit(serverTime)
        else { return nil }
        return Date().addingTimeInterval(ablauf.timeIntervalSince(server))
    }
}

/// Body von `PUT /api/devices/me/push` (`HelperPushBody`): Kennung (UUID, AAD der Nutzlast),
/// APNs-Token als Hex, `sandbox` oder `production`, der Schlüssel (32 Byte, base64url) und ob
/// iOS Critical Alerts erlaubt (LLH-2158). Nie loggen.
struct Pushanmeldung: Encodable, Sendable {
    let registrationId: String
    let token: String
    let environment: String
    let key: String
    let criticalAlerts: Bool
}
