import Foundation

/// Ein Auftrag an die Helfer-App (Stufe 2, ADR-0111), wie `GET /api/devices/me/tasks` ihn liefert
/// (`HelperTask` in src/helfer/auftraege.rs). Die Felder sind die englischen Wire-Namen in
/// camelCase; `HelferAuftrag.decoder` übersetzt aus snake_case. Zeiten sind UTC
/// `YYYY-MM-DD HH:MM:SS` (`Serverzeit`). Aufträge liegen nur im Speicher, nie auf der Platte.
/// Die Angaben des Befehlsschemas, `execution` und die Zeilenschritte (LLH-2154) fehlen bei einem
/// älteren Server: dann gelten sie als leer und `execution` als `open`.
public struct HelferAuftrag: Codable, Equatable, Hashable, Sendable, Identifiable {
    /// Eine Empfängerzeile, die diese Kopplung betrifft (Einheit, Fahrzeug oder Person).
    public struct Empfaenger: Codable, Equatable, Hashable, Sendable, Identifiable {
        public let id: Int64
        /// `unit`, `vehicle` oder `person`.
        public let kind: String
        /// Empfänger, wie beim Erteilen angezeigt.
        public let label: String
        public let acknowledgedAt: String?
        /// Wer quittiert hat: Anzeigename der Helfer-Kopplung, sonst Name des Kontos.
        public let acknowledgedBy: String?
        /// Zeilenschritte (LLH-2154): angenommen, abgelehnt (mit Grund), erledigt (mit Rückmeldung).
        public let acceptedAt: String?
        public let declinedAt: String?
        public let declineReason: String?
        public let doneAt: String?
        public let report: String?

        public init(
            id: Int64, kind: String, label: String, acknowledgedAt: String? = nil,
            acknowledgedBy: String? = nil, acceptedAt: String? = nil, declinedAt: String? = nil,
            declineReason: String? = nil, doneAt: String? = nil, report: String? = nil
        ) {
            self.id = id
            self.kind = kind
            self.label = label
            self.acknowledgedAt = acknowledgedAt
            self.acknowledgedBy = acknowledgedBy
            self.acceptedAt = acceptedAt
            self.declinedAt = declinedAt
            self.declineReason = declineReason
            self.doneAt = doneAt
            self.report = report
        }

        public var isQuittiert: Bool { acknowledgedAt != nil }
    }

    public let id: Int64
    public let number: Int64?
    public let text: String
    /// Befehlsschema (LLH-2154): Lage, Absicht, Weg, Zeit, Mittel, Verbindung, Sicherheit.
    public let situation: String?
    public let intent: String?
    public let location: String?
    public let locationLat: Double?
    public let locationLon: Double?
    public let route: String?
    public let time: String?
    public let means: String?
    public let communication: String?
    public let safety: String?
    /// `sofort`, `dringend` oder `normal` (`Prioritaet`).
    public let priority: String
    public let deadlineAt: String?
    public let issuedAt: String
    public let cancelledAt: String?
    /// Auftragsstand: `open`, `in_progress`, `done` oder `approved` (`Vollzug`).
    public let execution: String
    public let recipients: [Empfaenger]

    public init(
        id: Int64, number: Int64? = nil, text: String, situation: String? = nil,
        intent: String? = nil, location: String? = nil, locationLat: Double? = nil,
        locationLon: Double? = nil, route: String? = nil, time: String? = nil,
        means: String? = nil, communication: String? = nil, safety: String? = nil,
        priority: String = "normal", deadlineAt: String? = nil, issuedAt: String,
        cancelledAt: String? = nil, execution: String = Vollzug.offen.rawValue,
        recipients: [Empfaenger]
    ) {
        self.id = id
        self.number = number
        self.text = text
        self.situation = situation
        self.intent = intent
        self.location = location
        self.locationLat = locationLat
        self.locationLon = locationLon
        self.route = route
        self.time = time
        self.means = means
        self.communication = communication
        self.safety = safety
        self.priority = priority
        self.deadlineAt = deadlineAt
        self.issuedAt = issuedAt
        self.cancelledAt = cancelledAt
        self.execution = execution
        self.recipients = recipients
    }

    /// Wie die synthetisierte Form, nur `execution` darf fehlen (älterer Server) und gilt dann als
    /// `open`.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int64.self, forKey: .id)
        number = try c.decodeIfPresent(Int64.self, forKey: .number)
        text = try c.decode(String.self, forKey: .text)
        situation = try c.decodeIfPresent(String.self, forKey: .situation)
        intent = try c.decodeIfPresent(String.self, forKey: .intent)
        location = try c.decodeIfPresent(String.self, forKey: .location)
        locationLat = try c.decodeIfPresent(Double.self, forKey: .locationLat)
        locationLon = try c.decodeIfPresent(Double.self, forKey: .locationLon)
        route = try c.decodeIfPresent(String.self, forKey: .route)
        time = try c.decodeIfPresent(String.self, forKey: .time)
        means = try c.decodeIfPresent(String.self, forKey: .means)
        communication = try c.decodeIfPresent(String.self, forKey: .communication)
        safety = try c.decodeIfPresent(String.self, forKey: .safety)
        priority = try c.decode(String.self, forKey: .priority)
        deadlineAt = try c.decodeIfPresent(String.self, forKey: .deadlineAt)
        issuedAt = try c.decode(String.self, forKey: .issuedAt)
        cancelledAt = try c.decodeIfPresent(String.self, forKey: .cancelledAt)
        execution =
            try c.decodeIfPresent(String.self, forKey: .execution) ?? Vollzug.offen.rawValue
        recipients = try c.decode([Empfaenger].self, forKey: .recipients)
    }

    /// Liest snake_case wie alle Helfer-Routen.
    public static var decoder: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }

    public var isAufgehoben: Bool { cancelledAt != nil }
    /// Von der Leitung (oder mit der letzten Zeile) erledigt bzw. abgenommen.
    public var isErledigt: Bool { Vollzug(rawValue: execution)?.isErledigt ?? false }
    /// Offen: mindestens eine eigene Zeile wartet auf Annehmen oder Ablehnen und ist noch nicht
    /// quittiert (`Schrittstand.neu`).
    public var isOffen: Bool { recipients.contains { Schrittstand.aus(self, empfaenger: $0) == .neu } }
    public var prioritaet: Prioritaet? { Prioritaet(rawValue: priority) }
    public var erteilt: Date? { Serverzeit.datum(issuedAt) }
    public var frist: Date? { deadlineAt.flatMap(Serverzeit.datum) }
}

/// Auftragsstand (`execution`, Wire-Werte von `kommunikation_status.vollzug_status`).
public enum Vollzug: String, Equatable, Sendable, CaseIterable {
    case offen = "open"
    case inArbeit = "in_progress"
    case erledigt = "done"
    case abgenommen = "approved"

    public var isErledigt: Bool { self == .erledigt || self == .abgenommen }
}

/// Priorität eines Auftrags (Wire-Werte von `Prioritaet` in src/auftrag).
public enum Prioritaet: String, Equatable, Sendable, CaseIterable {
    case sofort, dringend, normal

    public var text: String {
        switch self {
        case .sofort: "Sofort"
        case .dringend: "Dringend"
        case .normal: "Normal"
        }
    }
}

/// Zeitpunkte des Servers: UTC, `%Y-%m-%d %H:%M:%S`.
public enum Serverzeit {
    public static func datum(_ text: String) -> Date? {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "UTC")
        format.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return format.date(from: text)
    }
}

/// Antwort von `GET /api/devices/me/tasks`.
public struct HelferAuftragsliste: Codable, Equatable, Sendable {
    public let tasks: [HelferAuftrag]

    public init(tasks: [HelferAuftrag]) { self.tasks = tasks }
}

/// Ordnung der Liste und „Mitteilung ja/nein“ (gemeinsame Fälle `src-tauri/faelle/helfer-auftrag.json`,
/// Abschnitte `ordnung` und `mitteilung`; Gegenstück in `android/helferkern`).
public enum Auftraege {
    /// Höchstes Alter eines Auftrags, der noch eine Mitteilung bekommt.
    public static let mitteilungFristS: TimeInterval = 10 * 60

    /// Liest die Antwort von `GET /api/devices/me/tasks`; `nil`, wenn sie nicht passt.
    public static func liste(aus daten: Data) -> [HelferAuftrag]? {
        try? HelferAuftrag.decoder.decode(HelferAuftragsliste.self, from: daten).tasks
    }

    /// Liest die Antwort der Quittung (ein `HelperTask`).
    public static func auftrag(aus daten: Data) -> HelferAuftrag? {
        try? HelferAuftrag.decoder.decode(HelferAuftrag.self, from: daten)
    }

    /// Offen vor angenommen vor den übrigen (quittiert, abgelehnt, erledigt) vor aufgehoben, in
    /// jeder Gruppe der neueste zuerst (`issued_at` absteigend, bei Gleichstand die höhere ID).
    /// Bei mehreren eigenen Zeilen zählt die vorderste (`listenstand`).
    public static func ordnen(_ auftraege: [HelferAuftrag]) -> [HelferAuftrag] {
        func gruppe(_ a: HelferAuftrag) -> Int {
            switch listenstand(a) {
            case .neu: 0
            case .angenommen, .quittiert: 1
            case .abgelehnt, .erledigt, .auftragErledigt: 2
            case .aufgehoben: 3
            }
        }
        return auftraege.sorted { a, b in
            let (ga, gb) = (gruppe(a), gruppe(b))
            if ga != gb { return ga < gb }
            let (ta, tb) = (a.erteilt ?? .distantPast, b.erteilt ?? .distantPast)
            if ta != tb { return ta > tb }
            return a.id > b.id
        }
    }

    /// Zahl der offenen Aufträge (Kopf des Bereichs „Aufträge“).
    /// Ob „Angemeldet“ den Knopf „Frei“ zeigt (LLH-2156): nicht, solange eine eigene Zeile
    /// angenommen und offen ist, dann gilt „Erledigt“ (`Schrittstand.angenommen`, wie
    /// `has_accepted_open` im Server). Sonst immer, auch wenn die Kraft schon frei ist.
    public static func freiSichtbar(_ auftraege: [HelferAuftrag]) -> Bool {
        !auftraege.contains { a in
            a.recipients.contains { Schrittstand.aus(a, empfaenger: $0) == .angenommen }
        }
    }

    public static func offene(_ auftraege: [HelferAuftrag]) -> Int {
        auftraege.filter(\.isOffen).count
    }

    /// Stand eines Auftrags in der Liste: die erste eigene Zeile, die noch neu ist, sonst die erste
    /// angenommene, sonst die erste nur quittierte, sonst die erste Zeile (`Schrittstand.aus`). Mit
    /// einer Zeile ist das ihr Stand.
    public static func listenstand(_ auftrag: HelferAuftrag) -> Schrittstand {
        let staende = auftrag.recipients.map { Schrittstand.aus(auftrag, empfaenger: $0) }
        if staende.contains(.neu) { return .neu }
        if staende.contains(.angenommen) { return .angenommen }
        if staende.contains(.quittiert) { return .quittiert }
        return Schrittstand.aus(auftrag)
    }

    /// Ob ein Auftrag eine Mitteilung bekommt: offen, nicht aufgehoben, noch nicht gemeldet und
    /// höchstens `mitteilungFristS` vor `jetzt` erteilt.
    public static func sollMitteilen(
        _ auftrag: HelferAuftrag, bereitsGemeldet: Set<Int64>, jetzt: Date
    ) -> Bool {
        guard auftrag.isOffen, !bereitsGemeldet.contains(auftrag.id),
            let erteilt = auftrag.erteilt
        else { return false }
        return jetzt.timeIntervalSince(erteilt) <= mitteilungFristS
    }

    /// Ob `empfaenger` von diesem Gerät quittiert ist (`eigenerName` ist sein Anzeigename):
    /// quittiert und ohne Namen vom Server oder mit dem eigenen (gemeinsame Fälle, Abschnitt
    /// `quittungstext`). Nur dann gilt eine Quittung als eigene: Text ohne Namen, Haptik.
    public static func istEigeneQuittung(
        _ empfaenger: HelferAuftrag.Empfaenger, eigenerName: String?
    ) -> Bool {
        empfaenger.isQuittiert && istEigenerName(empfaenger.acknowledgedBy, eigenerName: eigenerName)
    }

    /// Ohne Namen vom Server gilt die Quittung als eigene; sonst zählt der Name ohne Rand.
    static func istEigenerName(_ von: String?, eigenerName: String?) -> Bool {
        let v = von?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if v.isEmpty { return true }
        let e = eigenerName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return !e.isEmpty && v == e
    }
}

/// Stand der Quittung einer Empfängerzeile (älterer Weg vor LLH-2154; die App bietet „Übernommen“
/// nicht mehr an, gemeinsame Fälle `quittungsstand`). Ein aufgehobener Auftrag ist aufgehoben, auch
/// wenn er schon quittiert war.
public enum Quittungsstand: Equatable, Sendable {
    case offen
    /// `um` ist `nil`, wenn der Server einen unlesbaren Zeitpunkt nennt.
    case quittiert(um: Date?, von: String?)
    case aufgehoben

    /// Stand der ersten Zeile des Auftrags (gemeinsame Fälle, Abschnitt `quittungsstand`).
    public static func aus(_ auftrag: HelferAuftrag) -> Quittungsstand {
        guard let erste = auftrag.recipients.first else {
            return auftrag.isAufgehoben ? .aufgehoben : .offen
        }
        return aus(auftrag, empfaenger: erste)
    }

    /// Stand einer Zeile aus den Feldern des Servers.
    public static func aus(_ auftrag: HelferAuftrag, empfaenger: HelferAuftrag.Empfaenger)
        -> Quittungsstand
    {
        if auftrag.isAufgehoben { return .aufgehoben }
        guard let um = empfaenger.acknowledgedAt else { return .offen }
        return .quittiert(um: Serverzeit.datum(um), von: empfaenger.acknowledgedBy)
    }
}

/// Stand einer eigenen Empfängerzeile (LLH-2154, gemeinsame Fälle `schritt`). Aufgehoben schlägt
/// jeden anderen; danach eine eigene erledigte oder abgelehnte Zeile; dann ein Auftrag, den die
/// Leitung erledigt oder abgenommen hat; dann angenommen, quittiert, neu.
public enum Schrittstand: String, Equatable, Sendable, CaseIterable {
    case neu, quittiert, angenommen, abgelehnt, erledigt, aufgehoben
    case auftragErledigt = "auftrag_erledigt"

    /// Stand der eigenen Zeile: die erste Zeile des Auftrags; ohne Zeile der Auftrag selbst.
    public static func aus(_ auftrag: HelferAuftrag) -> Schrittstand {
        guard let erste = auftrag.recipients.first else {
            if auftrag.isAufgehoben { return .aufgehoben }
            return auftrag.isErledigt ? .auftragErledigt : .neu
        }
        return aus(auftrag, empfaenger: erste)
    }

    public static func aus(_ auftrag: HelferAuftrag, empfaenger e: HelferAuftrag.Empfaenger)
        -> Schrittstand
    {
        if auftrag.isAufgehoben { return .aufgehoben }
        if e.doneAt != nil { return .erledigt }
        if e.declinedAt != nil { return .abgelehnt }
        if auftrag.isErledigt { return .auftragErledigt }
        if e.acceptedAt != nil { return .angenommen }
        return e.isQuittiert ? .quittiert : .neu
    }

    /// Knöpfe der Zeile, der erste ist der große: neu und quittiert → Annehmen, Ablehnen;
    /// angenommen → Erledigt; sonst keine, nur der Stand.
    public var knoepfe: [Zeilenschritt] {
        switch self {
        case .neu, .quittiert: [.annehmen, .ablehnen]
        case .angenommen: [.erledigt]
        case .abgelehnt, .erledigt, .aufgehoben, .auftragErledigt: []
        }
    }
}

/// Ein Schritt an einer eigenen Empfängerzeile (`POST /api/devices/me/tasks/{id}/recipients/{id}/…`).
/// Annehmen geht mit einem Tipp (schließt die Quittung ein), Ablehnen und Erledigt fragen nach.
public enum Zeilenschritt: String, Equatable, Hashable, Sendable, CaseIterable {
    case annehmen, ablehnen, erledigt

    /// Letztes Segment der Route.
    public var pfad: String {
        switch self {
        case .annehmen: "accept"
        case .ablehnen: "decline"
        case .erledigt: "complete"
        }
    }

    public var knopf: String {
        switch self {
        case .annehmen: "Annehmen"
        case .ablehnen: "Ablehnen"
        case .erledigt: "Erledigt"
        }
    }

    /// Die Rückfrage vor dem Senden; `nil` sendet sofort.
    public var rueckfrage: Rueckfrage? {
        switch self {
        case .annehmen: nil
        case .ablehnen:
            Rueckfrage(
                titel: "Auftrag ablehnen?", platzhalter: "Grund", bestaetigen: "Ablehnen",
                hoechstlaenge: 500)
        case .erledigt:
            Rueckfrage(
                titel: "Auftrag erledigt?", platzhalter: "Rückmeldung", bestaetigen: "Erledigt",
                hoechstlaenge: 2000)
        }
    }

    /// Body der Anfrage: Annehmen ohne, Ablehnen `{"reason": …}`, Erledigt `{"report": …}`, ein
    /// leeres Feld als `null`. `eingabe` ist der Text der Rückfrage, wie die Kraft ihn tippte.
    public func meldung(_ eingabe: String?) -> Schrittmeldung? {
        guard let rueckfrage else { return nil }
        return Schrittmeldung(schritt: self, text: eingabe.flatMap(rueckfrage.text))
    }
}

/// Rückfrage vor Ablehnen oder Erledigt: Titel, ein freiwilliges Feld, „Abbrechen“.
public struct Rueckfrage: Equatable, Sendable {
    public static let abbrechen = "Abbrechen"

    public let titel: String
    public let platzhalter: String
    public let bestaetigen: String
    /// Höchstzahl der Zeichen (Unicode-Skalare wie `chars()` im Server).
    public let hoechstlaenge: Int

    /// Was beim Tippen im Feld bleiben darf: höchstens `hoechstlaenge` Zeichen.
    public func begrenzt(_ eingabe: String) -> String {
        guard eingabe.unicodeScalars.count > hoechstlaenge else { return eingabe }
        var skalare = String.UnicodeScalarView()
        skalare.append(contentsOf: eingabe.unicodeScalars.prefix(hoechstlaenge))
        return String(skalare)
    }

    /// Was gesendet wird: ohne Rand, leer als `nil`, höchstens `hoechstlaenge` Zeichen.
    public func text(_ eingabe: String) -> String? {
        let ohneRand = begrenzt(eingabe.trimmingCharacters(in: .whitespacesAndNewlines))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return ohneRand.isEmpty ? nil : ohneRand
    }
}

/// Body von Ablehnen (`reason`) und Erledigt (`report`); ein fehlender Text geht als `null`.
public struct Schrittmeldung: Encodable, Equatable, Sendable {
    public let schritt: Zeilenschritt
    public let text: String?

    private enum Schluessel: String, CodingKey { case reason, report }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: Schluessel.self)
        switch schritt {
        case .ablehnen: try c.encode(text, forKey: .reason)
        case .erledigt: try c.encode(text, forKey: .report)
        case .annehmen: break
        }
    }
}

/// Was eine eigene Zeile zeigt: der Stand vom Server, die Knöpfe dazu, ein laufender Schritt
/// (sperrt alle Knöpfe der Zeile) und ein gescheiterter (Text unter den Knöpfen). Was der Server
/// schon kennt, geht vor: ohne Knöpfe gibt es keinen Fehler mehr.
public struct Zeilenlage: Equatable, Sendable {
    public let stand: Schrittstand
    public let sendet: Zeilenschritt?
    public let fehler: String?

    public init(stand: Schrittstand, sendet: Zeilenschritt? = nil, fehler: String? = nil) {
        let knoepfe = !stand.knoepfe.isEmpty
        self.stand = stand
        self.sendet = knoepfe ? sendet : nil
        self.fehler = knoepfe && sendet == nil ? fehler : nil
    }

    public var knoepfe: [Zeilenschritt] { stand.knoepfe }
    /// Ob ein Knopf der Zeile jetzt gilt: nicht, solange ein Schritt läuft.
    public var kannTippen: Bool { sendet == nil && !knoepfe.isEmpty }
}

/// Eine Angabe des Auftrags auf der Detailseite: kleine Bezeichnung, darunter der Wert.
public struct Angabe: Equatable, Sendable, Identifiable {
    public enum Art: String, Equatable, Sendable, CaseIterable {
        case lage, absicht, ort, weg, zeit, mittel, verbindung, sicherheit, frist, erteilt
        case prioritaet

        public var bezeichnung: String {
            switch self {
            case .lage: "Lage"
            case .absicht: "Absicht"
            case .ort: "Ort"
            case .weg: "Weg"
            case .zeit: "Zeit"
            case .mittel: "Mittel"
            case .verbindung: "Verbindung"
            case .sicherheit: "Sicherheit"
            case .frist: "Frist"
            case .erteilt: "Erteilt"
            case .prioritaet: "Priorität"
            }
        }
    }

    public let art: Art
    public let wert: String

    public init(art: Art, wert: String) {
        self.art = art
        self.wert = wert
    }

    public var id: Art { art }
    public var bezeichnung: String { art.bezeichnung }
}

/// Feste Texte des Bereichs „Aufträge“ und des Auftrags (Entwurf „Oberfläche der App“); gleich
/// wie in `android/helferkern`.
public enum AuftragAnzeige {
    public static let bereich = "Aufträge"
    public static let leer = "Keine Aufträge. Neue Aufträge kommen als Mitteilung."
    public static let mitteilungenAus = "Mitteilungen aus — du bekommst Aufträge nur bei offener App"
    /// Text der älteren Quittung (gemeinsame Fälle `quittungstext`).
    public static let knopf = "Übernommen"
    public static let sendet = "Wird gesendet …"
    public static let aufgehoben = "aufgehoben"
    /// Unter den Knöpfen, wenn ein Schritt nicht ankam (kein Netz, Serverfehler).
    public static let schrittFehlgeschlagen = "Bitte über Funk bestätigen"
    /// Knopf „Frei“ ohne Auftrag (LLH-2156) und sein Stand danach.
    public static let frei = "Frei"
    public static let freiGemeldet = "Frei gemeldet"
    /// „Frei“ kam nicht an (ohne Netz, Serverfehler).
    public static let freiFehlgeschlagen = "Bitte über Funk melden"
    /// Text der Mitteilung, wenn der Dienst die Nutzlast nicht öffnen kann.
    public static let rueckfall = "Öffnen, um den Auftrag zu sehen"
    /// Vor dem Titel einer Erinnerung (LLH-2157, gemeinsame Fälle `erinnerung.praefix`).
    public static let erinnerung = "Erinnerung · "
    /// Ton des Pagers im App-Bündel (`ios/Helfer/App/Pagerton.caf`, `scripts/helfer/pagerton.sh`).
    public static let pagerton = "Pagerton.caf"

    /// „Übernommen um 14:32“ bzw. „Übernommen von Max M. um 14:32“, wenn ein anderer schneller
    /// war; ob der Name der eigene ist, entscheidet `Auftraege.istEigeneQuittung` (`eigenerName`
    /// ist der Anzeigename dieses Geräts).
    public static func quittiert(
        um: Date?, von: String?, eigenerName: String?, zeitzone: TimeZone = .current
    ) -> String {
        var text = knopf
        if !Auftraege.istEigenerName(von, eigenerName: eigenerName),
            let name = von?.trimmingCharacters(in: .whitespacesAndNewlines)
        {
            text += " von \(name)"
        }
        if let um { text += " um \(uhrzeit(um, zeitzone: zeitzone))" }
        return text
    }

    /// Text einer Zeile nach der Quittung; `nil`, solange sie offen ist.
    public static func quittungstext(
        _ empfaenger: HelferAuftrag.Empfaenger, eigenerName: String?, zeitzone: TimeZone = .current
    ) -> String? {
        guard let um = empfaenger.acknowledgedAt else { return nil }
        return quittiert(
            um: Serverzeit.datum(um), von: empfaenger.acknowledgedBy, eigenerName: eigenerName,
            zeitzone: zeitzone)
    }

    /// Stand einer Zeile ohne Knöpfe: „Angenommen · 14:32“, „Abgelehnt · 14:32“,
    /// „Erledigt · 14:32“, „Aufgehoben“, „Auftrag erledigt“; neu und quittiert zeigen nur die
    /// Knöpfe (`nil`). Ein unlesbarer Zeitpunkt fällt mit dem Trenner weg.
    public static func standtext(
        _ stand: Schrittstand, empfaenger e: HelferAuftrag.Empfaenger,
        zeitzone: TimeZone = .current
    ) -> String? {
        func mitZeit(_ text: String, _ zeit: String?) -> String {
            guard let datum = zeit.flatMap(Serverzeit.datum) else { return text }
            return "\(text) · \(uhrzeit(datum, zeitzone: zeitzone))"
        }
        switch stand {
        case .neu, .quittiert: return nil
        case .angenommen: return mitZeit("Angenommen", e.acceptedAt)
        case .abgelehnt: return mitZeit("Abgelehnt", e.declinedAt)
        case .erledigt: return mitZeit("Erledigt", e.doneAt)
        case .aufgehoben: return "Aufgehoben"
        case .auftragErledigt: return "Auftrag erledigt"
        }
    }

    /// Grund einer abgelehnten Zeile unter dem Stand; `nil` ohne Grund.
    public static func grund(_ stand: Schrittstand, empfaenger e: HelferAuftrag.Empfaenger)
        -> String?
    {
        guard stand == .abgelehnt else { return nil }
        return ohneRand(e.declineReason)
    }

    /// Die Angaben der Detailseite in fester Reihenfolge, leere fehlen: Lage, Absicht, Ort, Weg,
    /// Zeit, Mittel, Verbindung, Sicherheit, Frist, Erteilt, Priorität. Der Auftragstext steht
    /// davor als Titel, die Nummer im Kopf der Seite.
    public static func angaben(_ a: HelferAuftrag, zeitzone: TimeZone = .current) -> [Angabe] {
        let werte: [(Angabe.Art, String?)] = [
            (.lage, ohneRand(a.situation)),
            (.absicht, ohneRand(a.intent)),
            (.ort, ohneRand(a.location)),
            (.weg, ohneRand(a.route)),
            (.zeit, ohneRand(a.time)),
            (.mittel, ohneRand(a.means)),
            (.verbindung, ohneRand(a.communication)),
            (.sicherheit, ohneRand(a.safety)),
            (.frist, a.frist.map { uhrzeit($0, zeitzone: zeitzone) }),
            (.erteilt, a.erteilt.map { uhrzeit($0, zeitzone: zeitzone) }),
            (.prioritaet, a.prioritaet?.text),
        ]
        return werte.compactMap { art, wert in wert.map { Angabe(art: art, wert: $0) } }
    }

    /// Stand nach „Frei“: „Frei gemeldet · 14:32“.
    public static func freiStand(um datum: Date, zeitzone: TimeZone = .current) -> String {
        "\(freiGemeldet) · \(uhrzeit(datum, zeitzone: zeitzone))"
    }

    /// `HH:mm` in der Zeitzone des Geräts.
    public static func uhrzeit(_ datum: Date, zeitzone: TimeZone = .current) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "de_DE")
        format.timeZone = zeitzone
        format.dateFormat = "HH:mm"
        return format.string(from: datum)
    }

    /// An wen der Auftrag ging: eine Person ist „an dich“, sonst der Name der Einheit bzw. des
    /// Fahrzeugs.
    public static func empfaenger(_ e: HelferAuftrag.Empfaenger) -> String {
        e.kind == "person" ? "an dich" : e.label
    }

    /// Kurzer Stand in der Liste (`Auftraege.listenstand`).
    public static func kurz(_ auftrag: HelferAuftrag) -> String {
        switch Auftraege.listenstand(auftrag) {
        case .neu: "offen"
        case .quittiert: "quittiert"
        case .angenommen: "angenommen"
        case .abgelehnt: "abgelehnt"
        case .erledigt, .auftragErledigt: "erledigt"
        case .aufgehoben: aufgehoben
        }
    }

    /// Ort und Frist in der Liste, getrennt mit „ · “; `nil` ohne beides.
    public static func ortUndFrist(_ a: HelferAuftrag, zeitzone: TimeZone = .current) -> String? {
        let teile = [
            ohneRand(a.location), a.frist.map { "bis \(uhrzeit($0, zeitzone: zeitzone))" },
        ].compactMap { $0 }
        return teile.isEmpty ? nil : teile.joined(separator: " · ")
    }

    /// Kartensprung vom Ort im Detail (LLH-2163, gemeinsame Fälle `karte`): Apple-Karten zeigen den
    /// Punkt mit dem Ortstext als Bezeichnung, ohne Navigation zu starten (die Route bietet die
    /// Karten-App selbst an). `nil` ohne Ortstext, ohne beide Koordinaten oder außerhalb des
    /// gültigen Bereichs; dann bleibt der Ort reiner Text. Die Form `?ll=…&q=…` kennt jedes iOS ab
    /// 17.4; ohne Karten-App öffnet sie die Webkarte.
    public static func kartenlink(_ a: HelferAuftrag) -> URL? {
        guard let punkt = Kartenpunkt(a) else { return nil }
        return URL(string: "https://maps.apple.com/?ll=\(punkt.koordinate)&q=\(punkt.name)")
    }

    static func ohneRand(_ text: String?) -> String? {
        let t = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return t.isEmpty ? nil : t
    }
}

/// Punkt des Kartensprungs (LLH-2163): Koordinate mit sechs Nachkommastellen (gut 10 cm) und der
/// Ortstext ohne Rand, prozentkodiert in UTF-8 (nur `A–Z a–z 0–9 - . _ ~` bleiben), gleich wie
/// `Auftraege.kartenlink` in `android/helferkern`.
struct Kartenpunkt: Equatable {
    let koordinate: String
    let name: String

    private static let unreserviert = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    init?(_ a: HelferAuftrag) {
        guard let ort = AuftragAnzeige.ohneRand(a.location),
            let lat = a.locationLat, let lon = a.locationLon,
            lat.isFinite, lon.isFinite, (-90...90).contains(lat), (-180...180).contains(lon),
            let name = ort.addingPercentEncoding(withAllowedCharacters: Self.unreserviert)
        else { return nil }
        koordinate = String(format: "%.6f,%.6f", lat, lon)
        self.name = name
    }
}

extension Phase {
    /// Ob die App Aufträge lädt und den Bereich „Aufträge“ zeigt: nur bestätigt, also auch
    /// pausiert und in der Ruhe. Vorher antwortet der Server 403 `not_confirmed`.
    public var zeigtAuftraege: Bool {
        switch self {
        case .aktiv, .pausiert, .ruht: true
        case .einrichten, .heimatWaehlen, .profilBearbeiten, .zuhause, .dabei, .anmelden, .unbestaetigt,
            .beendet:
            false
        }
    }

    /// Was ein Tippen auf die Mitteilung eines Auftrags tut. Beim Kaltstart kommt es, solange die
    /// Phase noch `.unbestaetigt` ist (mit gespeicherter Kopplung beginnt die App dort, der
    /// Zustand vom Server steht aus; `startphase(eingerichtet:gekoppelt:)`): dann wartet es, bis
    /// die Phase bekannt ist, statt verloren zu gehen. Ohne Kopplung gibt es keine Aufträge.
    public var meldungstipp: Meldungstipp {
        if zeigtAuftraege { return .oeffnen }
        return self == .unbestaetigt ? .warten : .verwerfen
    }
}

/// Wirkung eines Tippens auf die Mitteilung eines Auftrags (`Phase.meldungstipp`).
public enum Meldungstipp: Equatable, Sendable {
    /// Den Auftrag öffnen und die Liste neu laden.
    case oeffnen
    /// Phase noch unbekannt: merken und beim nächsten Phasenwechsel neu entscheiden.
    case warten
    /// Ohne bestätigte Kopplung gibt es keine Aufträge: nichts tun.
    case verwerfen
}
