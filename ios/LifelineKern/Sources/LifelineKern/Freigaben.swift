import Foundation

/// Ein Recht, das eine Seite je Server freigegeben bekommen muss (LLH-2207, HUEL-03): Kamera
/// (nur Android, iOS fragt je Origin selbst), Standort und die Push-Anmeldung (nur iOS). Der
/// Rohwert steht in `server.json` und in `src-tauri/faelle/freigaben.json`.
public enum Recht: String, Codable, CaseIterable, CodingKeyRepresentable, Sendable {
    case kamera
    case standort
    case mitteilungen

    /// Die Frage im Dialog; der Titel ist der Name des Servers.
    public var frage: String {
        switch self {
        case .kamera: "Kamera nutzen?"
        case .standort: "Standort nutzen?"
        case .mitteilungen: "Mitteilungen senden?"
        }
    }
}

/// Die Entscheidung am Serverlisten-Eintrag; fehlt sie, ist das Recht offen.
public enum FreigabeZustand: String, Codable, Sendable {
    case erlaubt
    case abgelehnt
}

/// Was die Hülle mit der Anfrage einer Seite tut, bevor sie nach dem Systemrecht der App fragt.
public enum FreigabeErgebnis: String, Equatable, Sendable {
    case erlaubt
    /// Erlaubt, und die Hülle hält die Freigabe am Eintrag fest (einziger Server).
    case erlaubtFesthalten = "erlaubt_festhalten"
    case abgelehnt
    /// Die Hülle fragt die Person (`Recht.frage`, Knöpfe `erlauben` und `nichtErlauben`).
    case fragen
}

/// Die Regel der Freigaben je Server (Hybrid): solange die Liste nur einen Server hat, gilt er als
/// freigegeben, und die Freigabe bleibt am Eintrag, wenn ein zweiter dazukommt; jeder weitere
/// Server fragt einmal je Recht. Gemeinsame Fälle mit `android/kern`: `freigaben.json`.
public enum Serverfreigabe {
    public static let erlauben = "Erlauben"
    public static let nichtErlauben = "Nicht erlauben"

    public static func freigabe(zustand: FreigabeZustand?, anzahlServer: Int) -> FreigabeErgebnis {
        switch zustand {
        case .erlaubt: .erlaubt
        case .abgelehnt: .abgelehnt
        case nil: anzahlServer == 1 ? .erlaubtFesthalten : .fragen
        }
    }
}

/// Die Rückfrage, ob der Server `server` (Id des Eintrags) `recht` nutzen darf: Titel ist sein
/// Name, darunter nur die Frage (`Recht.frage`), Knöpfe `Serverfreigabe.erlauben` und
/// `Serverfreigabe.nichtErlauben`. Kein Erklärsatz.
public struct Freigabefrage: Hashable, Sendable {
    public let server: UUID
    public let titel: String
    public let recht: Recht

    public init(server: UUID, titel: String, recht: Recht) {
        self.server = server
        self.titel = titel
        self.recht = recht
    }

    public var frage: String { recht.frage }
}

extension Serverliste {
    /// Übergang beim Update (LLH-2207): ein Server, für den `push.json` schon eine Kennung hat,
    /// hat die Push-Anmeldung früher bekommen; er zählt als `mitteilungen: erlaubt`, damit der
    /// stille Abgleich der Oberfläche ohne Rückfrage weiterläuft. Eine Entscheidung bleibt, wie sie
    /// ist. `true`, wenn sich etwas geändert hat.
    @discardableResult
    public mutating func applyPushAnmeldungen(_ anmeldungen: PushAnmeldungen) -> Bool {
        var geaendert = false
        for eintrag in eintraege
        where eintrag.freigaben[.mitteilungen] == nil
            && anmeldungen.vorhandeneKennung(fuer: eintrag.id) != nil
        {
            try? setFreigabe(eintrag.id, .mitteilungen, .erlaubt)
            geaendert = true
        }
        return geaendert
    }
}
