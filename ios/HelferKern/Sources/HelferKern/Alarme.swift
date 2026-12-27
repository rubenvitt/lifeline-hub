import Foundation

/// Ein offener Alarm an dieses Gerät, wie `GET /api/helper-devices/me/alarms` ihn liefert
/// (`HelferGeraetAlarm` in crates/lifeline-fachmodule/src/helfer/alarm.rs, ADR-0176). Felder als Wire-Namen in camelCase;
/// `HelferAlarm.decoder` übersetzt aus snake_case. Alarme liegen nur im Speicher.
public struct HelferAlarm: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: Int64
    public let incidentId: Int64
    /// Stichwort des Einsatzes, ohne Stichwort die Bezeichnung.
    public let keyword: String
    public let location: String?
    public let text: String?
    /// UTC `YYYY-MM-DD HH:MM:SS` (`Serverzeit`).
    public let triggeredAt: String
    /// `coming`, `coming_in`, `not_coming` oder `nil` ohne Antwort.
    public let response: String?
    public let minutes: Int?

    public init(
        id: Int64, incidentId: Int64, keyword: String, location: String? = nil, text: String? = nil,
        triggeredAt: String, response: String? = nil, minutes: Int? = nil
    ) {
        self.id = id
        self.incidentId = incidentId
        self.keyword = keyword
        self.location = location
        self.text = text
        self.triggeredAt = triggeredAt
        self.response = response
        self.minutes = minutes
    }

    /// Liest snake_case wie alle Helfer-Routen.
    public static var decoder: JSONDecoder { HelferAuftrag.decoder }

    public var ausgeloest: Date? { Serverzeit.datum(triggeredAt) }

    /// Derselbe Alarm mit der gesendeten Antwort.
    public func mit(_ sendung: Antwortsendung) -> HelferAlarm {
        HelferAlarm(
            id: id, incidentId: incidentId, keyword: keyword, location: location, text: text,
            triggeredAt: triggeredAt, response: sendung.response, minutes: sendung.minutes)
    }
}

/// Wahl auf der Alarmseite.
public enum Alarmwahl: Equatable, Sendable {
    case komme
    case kommeIn(Int)
    case kommeNicht
}

/// Body von `POST /api/helper-devices/me/alarms/{id}/response`; `minutes` fehlt ohne Minuten.
public struct Antwortsendung: Encodable, Equatable, Sendable {
    public let response: String
    public let minutes: Int?

    private enum CodingKeys: String, CodingKey { case response, minutes }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(response, forKey: .response)
        try c.encodeIfPresent(minutes, forKey: .minutes)
    }
}

/// Kopplung des Geräts im Verhältnis zum Einsatz des Alarms.
public enum Kopplungslage: String, Sendable {
    case keine
    case dieserEinsatz = "dieser_einsatz"
    case andererEinsatz = "anderer_einsatz"
}

/// Folge der Antwort (`antwort_folge`).
public enum Antwortfolge: String, Sendable {
    case fertig, weg, beendet, entzogen, fehler, wiederholen
}

/// Folge des `join` nach der Antwort (`join_folge`).
public enum Anmeldefolge: String, Sendable {
    case angemeldet, geschlossen, entzogen, wiederholen, fehler
}

/// Entscheidungen der Alarmierung (ADR-0176, gemeinsame Fälle `src-tauri/faelle/helfer-alarm.json`;
/// Gegenstück in `android/helferkern`).
public enum Alarme {
    /// Erlaubte Minuten bei „Komme in …“ (`alarm::MINUTEN` im Server).
    public static let minuten = [5, 10, 15, 30]

    /// Liest die Antwort von `GET me/alarms`; `nil`, wenn sie nicht passt.
    public static func liste(aus daten: Data) -> [HelferAlarm]? {
        try? HelferAlarm.decoder.decode([HelferAlarm].self, from: daten)
    }

    /// Body der Antwort; `nil` bei Minuten, die es nicht gibt.
    public static func sendung(_ wahl: Alarmwahl) -> Antwortsendung? {
        switch wahl {
        case .komme: Antwortsendung(response: "coming", minutes: nil)
        case .kommeNicht: Antwortsendung(response: "not_coming", minutes: nil)
        case .kommeIn(let m):
            minuten.contains(m) ? Antwortsendung(response: "coming_in", minutes: m) : nil
        }
    }

    /// Ob nach der Antwort `join` mit `alarm_id` folgt, und der Hinweis dazu. Bei einer Kopplung
    /// an diesem Einsatz kein zweites `join` (der Server ersetzte sie).
    public static func anmelden(antwort: String, kopplung: Kopplungslage) -> (join: Bool, hinweis: String?) {
        guard antwort == "coming" || antwort == "coming_in" else { return (false, nil) }
        switch kopplung {
        case .keine: return (true, nil)
        case .dieserEinsatz: return (false, nil)
        case .andererEinsatz: return (false, AlarmAnzeige.schonAngemeldet)
        }
    }

    private static func voruebergehend(_ status: Int) -> Bool {
        status == 0 || status == 408 || status == 429 || (500..<600).contains(status)
    }

    public static func antwortfolge(status: Int, grund: String?) -> Antwortfolge {
        switch status {
        case 200..<300: .fertig
        case 401: .entzogen
        case 404: .weg
        case 409: .beendet
        case _ where voruebergehend(status): .wiederholen
        default: .fehler
        }
    }

    public static func anmeldefolge(status: Int, grund: String?) -> (folge: Anmeldefolge, hinweis: String?) {
        switch status {
        case 200..<300: (.angemeldet, AlarmAnzeige.angemeldet)
        case 401: (.entzogen, nil)
        case 409 where grund == "enrollment_closed": (.geschlossen, AlarmAnzeige.anmeldungGeschlossen)
        case _ where voruebergehend(status): (.wiederholen, AlarmAnzeige.anmeldenFehlgeschlagen)
        default: (.fehler, AlarmAnzeige.anmeldenFehlgeschlagen)
        }
    }

    /// Hinweis der Karte „Alarmierung“ unter iOS bei eingeschaltetem Schalter, der wichtigste
    /// zuerst: Mitteilungen aus, Push-Anmeldung gescheitert, Critical Alerts nicht erlaubt.
    public static func hinweis(mitteilungenAus: Bool, pushFehlt: Bool, kritischFehlt: Bool) -> String? {
        if mitteilungenAus { return AlarmAnzeige.hinweisMitteilungenAus }
        if pushFehlt { return AlarmAnzeige.hinweisPushFehlt }
        if kritischFehlt { return AlarmAnzeige.hinweisKritischFehlt }
        return nil
    }

    /// Pfad der Zustellmeldung relativ zur Heimat.
    public static func zustellpfad(alarmId: Int64) -> String {
        "api/helper-devices/me/alarms/\(alarmId)/delivered"
    }
}

/// Feste Texte der Alarmierung, gleich in beiden Apps; Wortlaut = `texte` in
/// `src-tauri/faelle/helfer-alarm.json` (nicht in `Anzeige`).
public enum AlarmAnzeige {
    public static let karteTitel = "Alarmierung"
    public static let schalter = "Alarmierung empfangen"
    public static let erklaerung = "Die Einsatzleitung kann dich über dieses Handy in einen Einsatz rufen."
    public static let hinweisMitteilungenAus = "Mitteilungen sind aus. So kommt kein Alarm an."
    public static let hinweisKritischFehlt =
        "Bei Stumm oder Fokus klingelt der Alarm noch nicht. Dafür fehlt eine Freigabe von Apple."
    public static let hinweisAkku = "Die Akku-Optimierung kann den Empfang beenden. Nimm die App davon aus."
    public static let hinweisVollbild =
        "Alarme dürfen nicht als Vollbild erscheinen. Du siehst sie nur als Mitteilung."
    public static let hinweisNeustart =
        "Nach einem Neustart kommt ein Alarm erst an, wenn du das Handy einmal entsperrt hast."
    public static let hinweisNichtVerbunden =
        "Gerade keine Verbindung zur Einrichtung. Alarme kommen an, sobald sie wieder steht."
    public static let hinweisPushFehlt =
        "Anmeldung für Alarme hat nicht geklappt. Schalte die Alarmierung aus und wieder ein."
    public static let probealarm = "Probealarm an mich"
    public static let probealarmUnterwegs = "Probealarm ist unterwegs."
    public static let probealarmWarten = "Ein Probealarm geht nur einmal je Minute."
    public static let probealarmTitel = "Probealarm"
    public static let probealarmText = "So klingt ein Alarm. Antworten musst du nicht."
    public static let offenerAlarm = "Offener Alarm"
    public static let komme = "Komme"
    public static let kommeIn = "Komme in …"
    public static let kommeInMinuten = "Komme in %d min"
    public static let kommeNicht = "Komme nicht"
    public static let deineAntwort = "Deine Antwort"
    public static let alarmBeendet = "Der Alarm ist beendet."
    public static let antwortFehler = "Antwort nicht gesendet. Versuch es noch einmal."
    public static let angemeldet = "Antwort gesendet. Du bist am Einsatz angemeldet."
    public static let schonAngemeldet = "Antwort gesendet. Du bist noch an einem anderen Einsatz angemeldet."
    public static let anmeldungGeschlossen = "Antwort gesendet. Anmelden geht an diesem Einsatz gerade nicht."
    public static let anmeldenFehlgeschlagen = "Antwort gesendet. Anmelden hat nicht geklappt."
    public static let erneutAnmelden = "Erneut anmelden"
    public static let einstellungenOeffnen = "Einstellungen öffnen"
    public static let sperrbildTitel = "Alarm"
    public static let sperrbildAnsehen = "Ansehen"
    public static let rueckfallText = "Öffnen, um den Alarm zu sehen."
    public static let dienstBereit = "Alarmierung empfangsbereit"
    public static let dienstVerbindet = "Verbindung zur Einrichtung wird aufgebaut"

    /// „Komme in 10 min“.
    public static func kommeIn(minuten: Int) -> String {
        kommeInMinuten.replacingOccurrences(of: "%d", with: String(minuten))
    }

    /// Text einer gegebenen Antwort („Komme“, „Komme in 10 min“, „Komme nicht“); `nil` ohne.
    public static func antwort(_ response: String?, minuten: Int?) -> String? {
        switch response {
        case "coming": komme
        case "coming_in": minuten.map { kommeIn(minuten: $0) } ?? kommeIn
        case "not_coming": kommeNicht
        default: nil
        }
    }

    /// Schlüssel der JSON → Wortlaut, für die Prüfung in beiden Richtungen.
    public static let alle: [String: String] = [
        "karte_titel": karteTitel, "schalter": schalter, "erklaerung": erklaerung,
        "hinweis_mitteilungen_aus": hinweisMitteilungenAus, "hinweis_kritisch_fehlt": hinweisKritischFehlt,
        "hinweis_akku": hinweisAkku, "hinweis_vollbild": hinweisVollbild, "hinweis_neustart": hinweisNeustart,
        "hinweis_nicht_verbunden": hinweisNichtVerbunden, "hinweis_push_fehlt": hinweisPushFehlt,
        "probealarm": probealarm, "probealarm_unterwegs": probealarmUnterwegs,
        "probealarm_warten": probealarmWarten, "probealarm_titel": probealarmTitel,
        "probealarm_text": probealarmText, "offener_alarm": offenerAlarm, "komme": komme,
        "komme_in": kommeIn, "komme_in_minuten": kommeInMinuten, "komme_nicht": kommeNicht,
        "deine_antwort": deineAntwort, "alarm_beendet": alarmBeendet, "antwort_fehler": antwortFehler,
        "angemeldet": angemeldet, "schon_angemeldet": schonAngemeldet,
        "anmeldung_geschlossen": anmeldungGeschlossen, "anmelden_fehlgeschlagen": anmeldenFehlgeschlagen,
        "erneut_anmelden": erneutAnmelden, "einstellungen_oeffnen": einstellungenOeffnen,
        "sperrbild_titel": sperrbildTitel, "sperrbild_ansehen": sperrbildAnsehen,
        "rueckfall_text": rueckfallText, "dienst_bereit": dienstBereit, "dienst_verbindet": dienstVerbindet,
    ]
}

/// Was der Mitteilungsdienst zu einem Alarm oder Probealarm anzeigt (Abschnitt `meldung`).
public struct AlarmMeldung: Equatable, Sendable {
    public let titel: String
    public let text: String
    /// Gruppiert die Alarme eines Einsatzes (`threadIdentifier`).
    public let thread: String
    public let alarmId: Int64
    public let einsatzId: Int64
    public let probe: Bool
    /// Ob der Dienst `…/alarms/{id}/delivered` meldet: nur bei einem echten Alarm.
    public let zustellmelden: Bool

    public init(
        titel: String, text: String, thread: String, alarmId: Int64, einsatzId: Int64, probe: Bool,
        zustellmelden: Bool
    ) {
        self.titel = titel
        self.text = text
        self.thread = thread
        self.alarmId = alarmId
        self.einsatzId = einsatzId
        self.probe = probe
        self.zustellmelden = zustellmelden
    }
}

/// Liest den entschlüsselten Klartext eines Alarm-Push (`art` `alarm` oder `probe`, Version 1);
/// Umschlag und Entschlüsselung wie beim Auftrag (`PagerNutzlast`). Ein Auftrag, eine unbekannte
/// `art` oder eine andere Version ergibt `nil`.
public enum AlarmNutzlast {
    public static func meldung(klartext: Data) -> AlarmMeldung? {
        guard let roh = try? JSONDecoder().decode(PagerNutzlast.Roh.self, from: klartext), roh.v == 1
        else { return nil }
        switch roh.art {
        case "probe":
            let e = roh.e ?? 0
            return AlarmMeldung(
                titel: AlarmAnzeige.probealarmTitel, text: AlarmAnzeige.probealarmText,
                thread: "alarme-\(e)", alarmId: roh.t ?? 0, einsatzId: e, probe: true,
                zustellmelden: false)
        case "alarm":
            guard let e = roh.e, let t = roh.t, let titel = roh.titel else { return nil }
            let erinnerung = (roh.w ?? 0) >= 1
            return AlarmMeldung(
                titel: erinnerung ? AuftragAnzeige.erinnerung + titel : titel, text: roh.text ?? "",
                thread: "alarme-\(e)", alarmId: t, einsatzId: e, probe: false, zustellmelden: t > 0)
        default:
            return nil
        }
    }
}
