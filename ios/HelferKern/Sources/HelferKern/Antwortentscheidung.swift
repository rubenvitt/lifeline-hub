/// Was der Ortungsdienst auf die Antwort des Servers auf eine Sendung tut (Spec „Ablauf“,
/// Schritt 6; gemeinsame Fälle `src-tauri/faelle/helfer.json`, Abschnitt `antwort`, je Status und
/// `reason`). Die Rohwerte sind die Kennwörter der Fälle.
public enum Antwort: String, Equatable, Sendable, CaseIterable {
    /// Gesendet: weiter im Takt.
    case weiter
    /// Netzfehler, 3xx (nie verfolgt), 408, 429 oder 5xx: die letzte Position behalten und später
    /// erneut senden.
    case wiederholen
    /// Inhalt unbrauchbar (400, 422, jeder andere 4xx): diese eine Position verwerfen, nicht
    /// wiederholen.
    case verwerfen
    /// Kopplung noch unbestätigt (409): der Dienst läuft weiter, der Server speichert nichts.
    case warten
    /// Angemeldet, aber gerade ohne Ortung (403 mit `Ruhegrund`: `no_role`, `tracking_off`): der
    /// Dienst stoppt, Kopplung und Sitzung bleiben (`Phase.ruht`).
    case ruhen
    /// Ohne „Mich orten lassen“ angemeldet (403 `tracking_not_requested`, LLH-2391): die Ortung
    /// endet ohne Ruhe und ohne Prüfung; Kopplung, Sitzung und Empfang bleiben
    /// (`Anmeldung.ortungGewuenscht`).
    case ohneOrtung = "ohne_ortung"
    /// Sitzung weg, nicht berechtigt oder Kopplung weg (401, 403 sonst, 404): der Dienst stoppt.
    case stoppen
}

/// Entscheidung je HTTP-Status und `reason` des Fehler-Bodys (`grund`); `0` steht für einen
/// Netzfehler ohne Antwort (Gegenstück `entscheide` in `android/helferkern`).
///
/// Nur 401, 403 und 404 stoppen den Dienst, damit ein Neustart des Servers nicht die Ortung aller
/// Helfer stilllegt; ein 403 mit `Ruhegrund` lässt die Kopplung bestehen (`.ruhen`), ebenso ein 403
/// `tracking_not_requested` (`.ohneOrtung`). Ein anderer
/// 4xx außer 408 und 429 (400, 422) ist ein Fehler dieser Sendung und wird verworfen. Einer
/// Weiterleitung (3xx) folgt die App nie (ADR-0101: nur der Server der Kopplung); sie gilt wie ein
/// Serverfehler.
public func entscheide(status: Int, grund: String? = nil) -> Antwort {
    switch status {
    case 200...299: .weiter
    case 409: .warten
    case 403 where grund == ortungNichtGewuenscht: .ohneOrtung
    case 403: Ruhegrund(wire: grund) != nil ? .ruhen : .stoppen
    case 401, 404: .stoppen
    case 408, 429: .wiederholen
    case 400...499: .verwerfen
    default: .wiederholen
    }
}

/// `reason` des 403 einer Sendung ohne „Mich orten lassen“ (`GRUND_ORTUNG_NICHT_GEWUENSCHT` in
/// `src/routes/helfer.rs`).
private let ortungNichtGewuenscht = "tracking_not_requested"

/// Was die App auf die Antwort einer Route mit Geräteschlüssel (`/api/helper-devices/…`, ADR-0153)
/// tut (gemeinsame Fälle `src-tauri/faelle/helfer-einrichtung.json`, Abschnitt `antwort_heimat`).
/// Die Rohwerte sind die Kennwörter der Fälle.
public enum HeimatAntwort: String, Equatable, Sendable, CaseIterable {
    /// Erfolg.
    case weiter
    /// 401: der Schlüssel ist gesperrt oder entfernt; nur die Freischaltung, keine Kopplung
    /// (`Freischaltung.nachAntwort(_:)`).
    case entzogen
    /// 409 `relay_unsupported`: den Einsatz führt eine Stelle, die die Heimat nicht vermitteln kann.
    case nurVorOrt = "nur_vor_ort"
    /// 409 `enrollment_closed`: die Selbstanmeldung am Einsatz ist aus.
    case geschlossen
    /// 503 `relay_backlog`: der Ausgang an das führende ELW ist voll.
    case voll
    /// Netzfehler, 408, 429 oder 5xx: später noch einmal.
    case wiederholen
    /// Alles andere: der Satz aus `Anzeige.meldungHeimat(_:fehlertext:)` oder
    /// `Anzeige.meldung(status:grund:fehlertext:)`.
    case meldung
}

/// Entscheidung je HTTP-Status und `reason` des Fehler-Bodys (`grund`) für die Routen mit
/// Geräteschlüssel; `0` steht für einen Netzfehler ohne Antwort. Eine Weiterleitung folgt die App
/// nie; sie ist hier eine Meldung, weil die Person die Anfrage selbst ausgelöst hat.
public func entscheideHeimat(status: Int, grund: String? = nil) -> HeimatAntwort {
    switch (status, grund) {
    case (200...299, _): .weiter
    case (401, _): .entzogen
    case (409, "relay_unsupported"?): .nurVorOrt
    case (409, "enrollment_closed"?): .geschlossen
    case (503, "relay_backlog"?): .voll
    case (0, _), (408, _), (429, _), (500...599, _): .wiederholen
    default: .meldung
    }
}

/// Abstand bis zur nächsten Wiederholung nach Fehlern in Folge (ADR-0101: wachsender Abstand,
/// höchstens jede Minute): 5, 10, 20, 40, 60, 60, … Sekunden. Ein `weiter` setzt zurück
/// (gemeinsame Fälle `src-tauri/faelle/helfer.json`, Abschnitt `wiederholung`; Gegenstück
/// `Wiederholung` in `android/helferkern`).
public struct Wiederholung: Equatable, Sendable {
    static let anfangS = 5
    static let obergrenzeS = 60
    /// 5 · 2^4 = 80 liegt schon über der Obergrenze; mehr Schritte zählt niemand.
    static let maxSchritte = 4

    public private(set) var fehlerInFolge = 0

    public init() {}

    /// Abstand in Sekunden nach dem nächsten Fehler; zählt den Fehler mit.
    public mutating func naechsterAbstandS() -> Int {
        let abstand = Self.anfangS << min(fehlerInFolge, Self.maxSchritte)
        if fehlerInFolge < Self.maxSchritte { fehlerInFolge += 1 }
        return min(abstand, Self.obergrenzeS)
    }

    /// Nach einer erfolgreichen Sendung beginnt der Abstand wieder bei 5 Sekunden.
    public mutating func zuruecksetzen() {
        fehlerInFolge = 0
    }
}
