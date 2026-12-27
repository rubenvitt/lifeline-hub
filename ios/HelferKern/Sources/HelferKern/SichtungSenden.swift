import Foundation

// „An Hub senden“ (Zunder LLH-2447, Entwurf LLH-2443 E6, E8, E9, E13–E16; Server: ADR-0156,
// `crates/lifeline-fachmodule/src/helfer/sichtung.rs`; an einen Einsatz, den ein ELW führt, über den Hub: LLH-2450, ADR-0184).
// Die Sichtungslage merkt sich den Einsatz, an den sie geht, und je
// Patient die Quittung des Hubs; gesendet werden nur offene Patienten. Gemeinsame Fälle:
// `src-tauri/faelle/helfer-sichtung.json` (`sendung`, `antwort_sendung`, `frist_verbunden`, `ziele`);
// Gegenstück `SichtungSenden.kt` in `android/helferkern`.

/// Weg zum Hub: mit dem Geräteschlüssel an die Heimat (`POST …/me/incidents/{id}/triage`) oder über
/// die Kopplung per Einsatz-QR (`POST api/devices/me/triage`).
public enum Sendeweg: String, Codable, Sendable {
    case geraet = "device"
    case kopplung = "coupling"
}

/// Stand der Verbindung: vorgemerkt (die Einsatzleitung hat die Anmeldung noch nicht bestätigt,
/// E14), verbunden, gelöst (endgültig, E16).
public enum Verbindungsstand: String, Codable, Sendable {
    case vorgemerkt = "pending"
    case verbunden = "connected"
    case geloest = "released"
}

/// Warum die Verbindung gelöst ist.
public enum Loesegrund: String, Codable, Sendable, CaseIterable {
    /// 404: Einsatz beendet, gelöscht oder nicht mehr der eigenen Organisation.
    case einsatzWeg = "incident_gone"
    /// 409 `relayed_incident`: den Einsatz führt eine andere Stelle (E8).
    case gespiegelt = "relayed"
    /// 409 `persons_module_hidden`.
    case personenAus = "persons_hidden"
    /// 401 am Geräteschlüssel: Freischaltung entzogen.
    case entzogen = "revoked"
    /// Die Kopplung ist beendet, abgelehnt oder abgelaufen.
    case kopplungBeendet = "coupling_ended"
    /// „Nicht mehr senden“.
    case vonHand = "by_hand"
}

/// Der Einsatz, an den die Sichtungslage geht.
public struct Hubverbindung: Codable, Equatable, Sendable {
    public var weg: Sendeweg
    public var server: String
    public var einsatzId: Int64
    public var stichwort: String
    public var stand: Verbindungsstand
    public var grund: Loesegrund?
    public var seit: Date
    /// Der Hub hat die letzte Sendung an das ELW weitergereicht (202) und dessen Antwort steht noch
    /// aus (LLH-2450); fehlt in einer älteren Ablage.
    public var vermittelt: Bool?

    enum CodingKeys: String, CodingKey {
        case weg = "way"
        case server
        case einsatzId = "incident_id"
        case stichwort = "keyword"
        case stand = "state"
        case grund = "reason"
        case seit = "since"
        case vermittelt = "relayed"
    }

    func isGleich(_ ziel: Sendeziel) -> Bool {
        weg == ziel.weg && Sendeziel.gleicherServer(server, ziel.server) && einsatzId == ziel.einsatzId
    }
}

/// Ergebnis je Patient in der Antwort des Hubs (`result`).
public enum Hubergebnis: String, Codable, Sendable {
    case neu = "new"
    case zugeordnet = "matched"
    case mehrdeutig = "ambiguous"
    case storniert = "cancelled"
    case nichtAnwesend = "not_present"
}

/// Quittung des Hubs für einen Patienten; `stand` und `mitFundort` sind der Stand beim Senden.
public struct Hubquittung: Codable, Equatable, Sendable {
    public var registrierNr: String
    public var ergebnis: Hubergebnis
    public var stand: Date
    public var mitFundort: Bool

    enum CodingKeys: String, CodingKey {
        case registrierNr = "registration_number"
        case ergebnis = "result"
        case stand = "changed_at"
        case mitFundort = "with_location"
    }
}

/// Eine Quittung aus der Antwort (`patients[]` von `SendungAntwort`).
public struct Quittungseingang: Codable, Equatable, Sendable {
    public var clientId: String
    public var registrierNr: String
    /// Roh, damit ein neuer Wert des Servers die Antwort nicht unlesbar macht.
    public var ergebnis: String

    public init(clientId: String, registrierNr: String, ergebnis: String) {
        self.clientId = clientId
        self.registrierNr = registrierNr
        self.ergebnis = ergebnis
    }

    enum CodingKeys: String, CodingKey {
        case clientId = "client_id"
        case registrierNr = "registration_number"
        case ergebnis = "result"
    }
}

/// Antwort einer Sendung (200).
public struct Sendeantwort: Codable, Equatable, Sendable {
    public var patients: [Quittungseingang]

    /// Mit eigenen Schlüsseln (snake_case), nicht mit `Wire.decoder`.
    public static func dekodiert(_ daten: Data) -> Sendeantwort? {
        try? JSONDecoder().decode(Sendeantwort.self, from: daten)
    }
}

/// Was die App auf die Antwort einer Sendung tut (`antwort_sendung`).
public enum Sendefolge: Equatable, Sendable {
    /// 2xx: die Quittungen übernehmen.
    case quittiert
    /// 202: der Hub reicht an das ELW weiter, das den Einsatz führt (LLH-2450); dieselben Patienten
    /// später noch einmal senden, die Wiederholung bringt die Quittung des ELW.
    case vermittelt
    /// Netzfehler, 408, 429, 5xx: später noch einmal.
    case wiederholen
    /// 403 `not_confirmed` an der Kopplung: bis zur Bestätigung vorgemerkt (E14).
    case vorgemerkt
    /// Endgültig abgelehnt: Verbindung gelöst, Ungesendetes bleibt „nicht zugestellt“ (E16).
    case geloest(Loesegrund)
    /// Alles andere (400, unbekannte 409, Weiterleitung): Meldung, bleibt offen.
    case meldung

    public var code: String {
        switch self {
        case .quittiert: "quittiert"
        case .vermittelt: "vermittelt"
        case .wiederholen: "wiederholen"
        case .vorgemerkt: "vorgemerkt"
        case .geloest(let g): "geloest:\(g.rawValue)"
        case .meldung: "meldung"
        }
    }
}

/// Entscheidung je Weg, HTTP-Status (`0` = keine Antwort) und `reason` des Fehler-Bodys.
public func entscheideSendung(weg: Sendeweg, status: Int, grund: String?) -> Sendefolge {
    switch (status, grund) {
    case (202, _): return .vermittelt
    case (200...299, _): return .quittiert
    case (0, _), (408, _), (429, _), (500...599, _): return .wiederholen
    case (409, "relayed_incident"?): return .geloest(.gespiegelt)
    case (409, "persons_module_hidden"?): return .geloest(.personenAus)
    default: break
    }
    switch (weg, status, grund) {
    case (.geraet, 401, _): return .geloest(.entzogen)
    case (.geraet, 404, _): return .geloest(.einsatzWeg)
    case (.kopplung, 403, "not_confirmed"?): return .vorgemerkt
    case (.kopplung, 401, _), (.kopplung, 403, _), (.kopplung, 404, _): return .geloest(.kopplungBeendet)
    default: return .meldung
    }
}

/// Body von `POST …/triage` (`SendungBody` am Server); eigens gebaut, die Ablage ist eine andere
/// Form (Fundort als Objekt, `changed_at`).
public struct Sendebody: Encodable, Equatable, Sendable {
    public struct Sichtung: Encodable, Equatable, Sendable {
        public var clientId: String
        public var kategorie: Sichtungskategorie?
        public var zeitpunkt: Date
        /// Geführte Vorsichtung (LLH-2449): `method`, `reason`, `bleeding_controlled`.
        public var vorsichtung: Vorsichtung? = nil

        enum CodingKeys: String, CodingKey {
            case clientId = "client_id"
            case kategorie = "category"
            case zeitpunkt = "at"
            case verfahren = "method"
            case grund = "reason"
            case blutungGestoppt = "bleeding_controlled"
        }

        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(clientId, forKey: .clientId)
            try c.encode(kategorie, forKey: .kategorie)
            try c.encode(zeitpunkt, forKey: .zeitpunkt)
            try vorsichtung?.schreib(&c, verfahren: .verfahren, grund: .grund, blutung: .blutungGestoppt)
        }
    }

    public struct Patient: Encodable, Equatable, Sendable {
        public var clientId: String
        public var nummer: String
        public var art: NummerArt
        public var notiz: String?
        public var lat: Double?
        public var lon: Double?
        public var sichtungen: [Sichtung]

        enum CodingKeys: String, CodingKey {
            case clientId = "client_id"
            case nummer = "number"
            case art = "number_kind"
            case notiz = "note"
            case lat, lon
            case sichtungen = "triages"
        }
    }

    public var gesendet: Date
    public var von: String?
    public var patienten: [Patient]

    enum CodingKeys: String, CodingKey {
        case gesendet = "sent_at"
        case von = "triaged_by"
        case patienten = "patients"
    }
}

/// Eine Sendung samt dem Stand jedes Patienten beim Senden: was sich währenddessen ändert, bleibt
/// offen.
public struct Sendeauftrag: Equatable, Sendable {
    public struct Stand: Equatable, Sendable {
        public var geaendert: Date
        public var mitFundort: Bool
    }

    public var body: Sendebody
    public var weg: Sendeweg
    public var server: String
    public var einsatzId: Int64
    public var staende: [String: Stand]

    /// JSON des Bodys: Zeiten ISO-8601 in UTC auf die Sekunde.
    public func kodiert() throws -> Data {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        e.outputFormatting = [.sortedKeys]
        return try e.encode(body)
    }
}

/// Zeile der Liste je Patient.
public enum Zustellung: Equatable, Sendable {
    /// Keine Verbindung zum Hub.
    case keine
    case offen
    /// Der Hub hat an das ELW weitergereicht, die Antwort steht aus (LLH-2450).
    case beimElw
    case nichtZugestellt
    /// Mit der Registriernummer des Hubs („R-012“).
    case quittiert(String)

    public var code: String {
        switch self {
        case .keine: ""
        case .offen: "offen"
        case .beimElw: "beim_elw"
        case .nichtZugestellt: "nicht_zugestellt"
        case .quittiert(let nr): nr
        }
    }
}

/// Band über der Übersicht.
public enum Hubband: Equatable, Sendable {
    case keins
    case allesUebermittelt
    case offen(Int)
    /// So viele Patienten liegen beim ELW, die Antwort steht aus (LLH-2450).
    case beimElw(Int)
    case vorgemerkt
    case geloest(Loesegrund)
}

/// Zahlen der Antwort auf eine Übergabe.
public struct Uebergabeergebnis: Equatable, Sendable {
    public var neu: Int
    public var ergaenzt: Int
    /// Nummern, die der Hub mehrfach kennt.
    public var mehrfach: [String]
    /// Im Hub storniert oder nicht mehr anwesend.
    public var nichtUebernommen: Int
}

/// Einsatz der Kopplung per Einsatz-QR.
public struct Kopplungsziel: Equatable, Sendable {
    public var server: String
    public var einsatzId: Int64
    public var name: String

    public init(server: String, einsatzId: Int64, name: String) {
        self.server = server
        self.einsatzId = einsatzId
        self.name = name
    }
}

/// Ein Einsatz aus `GET /api/helper-devices/me/triage/incidents` (`SichtungsZiel`); Schlüssel in
/// camelCase für `Wire.decoder` (snake_case).
public struct Heimatsendeziel: Decodable, Equatable, Sendable {
    public var id: Int64
    public var keyword: String
    public var location: String?
    public var startedAt: String
    public var ledBy: String?
    public var sendable: Bool
    /// Der Hub reicht an das ELW weiter, das den Einsatz führt (LLH-2450); fehlt bei einem älteren
    /// Hub.
    public var relayable: Bool?
    /// Die führende Stelle hat sich zuletzt gemeldet; fehlt bei einem älteren Hub.
    public var reachable: Bool?
}

/// Ein Eintrag der Liste „An Hub senden“.
public struct Sendeziel: Equatable, Sendable, Identifiable {
    public var weg: Sendeweg
    public var server: String
    public var einsatzId: Int64
    public var stichwort: String
    public var ort: String?
    public var gefuehrtVon: String?
    public var sendbar: Bool
    /// Senden geht über den Hub an das ELW, das den Einsatz führt (LLH-2450).
    public var vermittelt: Bool
    /// Bei `vermittelt`: das ELW hat sich zuletzt beim Hub gemeldet; sonst immer `true`.
    public var erreichbar: Bool

    public var id: String { "\(weg.rawValue) \(server) \(einsatzId)" }

    public init(
        weg: Sendeweg, server: String, einsatzId: Int64, stichwort: String, ort: String?,
        gefuehrtVon: String?, sendbar: Bool, vermittelt: Bool = false, erreichbar: Bool = true
    ) {
        self.weg = weg
        self.server = server
        self.einsatzId = einsatzId
        self.stichwort = stichwort
        self.ort = ort
        self.gefuehrtVon = gefuehrtVon
        self.sendbar = sendbar
        self.vermittelt = vermittelt
        self.erreichbar = erreichbar
    }

    public static func gleicherServer(_ a: String, _ b: String) -> Bool {
        func n(_ s: String) -> String {
            var t = s.trimmingCharacters(in: .whitespaces).lowercased()
            while t.hasSuffix("/") { t.removeLast() }
            return t
        }
        return n(a) == n(b)
    }

    /// Die Liste: zuerst der Einsatz der Kopplung, dann die Ziele der Heimat. Steht der Einsatz der
    /// Kopplung auch bei der Heimat (gleicher Server), gilt er einmal, auf dem Weg mit dem
    /// Geräteschlüssel (sofort, ohne Bestätigung, E9).
    public static func liste(
        kopplung: Kopplungsziel?, heimat: String?, heimatZiele: [Heimatsendeziel]
    ) -> [Sendeziel] {
        let ausHeimat: [Sendeziel] = heimat.map { server in
            heimatZiele.map {
                let vermittelt = !$0.sendable && ($0.relayable ?? false)
                return Sendeziel(
                    weg: .geraet, server: server, einsatzId: $0.id, stichwort: $0.keyword, ort: $0.location,
                    gefuehrtVon: $0.ledBy, sendbar: $0.sendable || vermittelt, vermittelt: vermittelt,
                    erreichbar: !vermittelt || ($0.reachable ?? true))
            }
        } ?? []
        guard let kopplung else { return ausHeimat }
        if let i = ausHeimat.firstIndex(where: {
            gleicherServer($0.server, kopplung.server) && $0.einsatzId == kopplung.einsatzId
        }) {
            var rest = ausHeimat
            let gleich = rest.remove(at: i)
            return [gleich] + rest
        }
        let eigenes = Sendeziel(
            weg: .kopplung, server: kopplung.server, einsatzId: kopplung.einsatzId, stichwort: kopplung.name,
            ort: nil, gefuehrtVon: nil, sendbar: true)
        return [eigenes] + ausHeimat
    }
}

extension Sichtungslage {
    /// Mit dieser Verbindung, ohne Quittung, seit ihr geändert oder mit einem Fundort, den die
    /// Quittung noch nicht kannte.
    public func isOffen(_ p: Sichtungspatient) -> Bool {
        guard verbindung != nil else { return false }
        guard let q = p.quittung else { return true }
        return q.stand != p.geaendert || (p.fundort != nil && !q.mitFundort)
    }

    /// Offene Patienten in Reihenfolge des Erfassens.
    public var offene: [Sichtungspatient] { patienten.filter(isOffen) }

    public func zustellung(_ p: Sichtungspatient) -> Zustellung {
        guard let v = verbindung else { return .keine }
        if !isOffen(p), let q = p.quittung { return .quittiert(q.registrierNr) }
        if v.stand == .geloest { return .nichtZugestellt }
        return v.vermittelt == true ? .beimElw : .offen
    }

    public var band: Hubband {
        guard let v = verbindung else { return .keins }
        switch v.stand {
        case .geloest: return .geloest(v.grund ?? .vonHand)
        case .vorgemerkt: return .vorgemerkt
        case .verbunden:
            let n = offene.count
            if n == 0 { return .allesUebermittelt }
            return v.vermittelt == true ? .beimElw(n) : .offen(n)
        }
    }

    /// Verbindet mit einem Ziel; ein anderer Einsatz vergisst Quittungen und Hubstand des alten.
    public mutating func verbinde(_ ziel: Sendeziel, bestaetigt: Bool, jetzt: Date) {
        if let v = verbindung, v.isGleich(ziel) {
            // Gleicher Einsatz: Quittungen und Hubstand bleiben.
        } else {
            for i in patienten.indices {
                patienten[i].quittung = nil
                patienten[i].hubstand = nil
            }
            hubAbgeholt = nil
        }
        verbindung = Hubverbindung(
            weg: ziel.weg, server: ziel.server, einsatzId: ziel.einsatzId, stichwort: ziel.stichwort,
            stand: bestaetigt ? .verbunden : .vorgemerkt, grund: nil, seit: jetzt)
        if ziel.vermittelt { verbindung?.vermittelt = true }
    }

    /// Löst die Verbindung (von Hand, oder die Kopplung ist zu Ende). Keine Änderung im Sinn der
    /// Frist.
    public mutating func loese(_ grund: Loesegrund) {
        guard var v = verbindung, v.stand != .geloest else { return }
        v.stand = .geloest
        v.grund = grund
        verbindung = v
    }

    /// Der Body aus den offenen Patienten; `nil` ohne Verbindung, gelöst oder ohne Offene.
    public func sendeauftrag(jetzt: Date, von: String?) -> Sendeauftrag? {
        guard let v = verbindung, v.stand != .geloest else { return nil }
        let offen = offene
        guard !offen.isEmpty else { return nil }
        let von = von?.trimmingCharacters(in: .whitespacesAndNewlines)
        var staende: [String: Sendeauftrag.Stand] = [:]
        let patienten = offen.map { p -> Sendebody.Patient in
            staende[p.clientId] = .init(geaendert: p.geaendert, mitFundort: p.fundort != nil)
            return Sendebody.Patient(
                clientId: p.clientId, nummer: p.nummer, art: p.art, notiz: p.notiz, lat: p.fundort?.lat,
                lon: p.fundort?.lon,
                sichtungen: p.sichtungen.map {
                    .init(
                        clientId: $0.clientId, kategorie: $0.kategorie, zeitpunkt: $0.zeitpunkt,
                        vorsichtung: $0.vorsichtung)
                })
        }
        return Sendeauftrag(
            body: Sendebody(gesendet: jetzt, von: (von?.isEmpty ?? true) ? nil : von, patienten: patienten),
            weg: v.weg, server: v.server, einsatzId: v.einsatzId, staende: staende)
    }

    /// Wendet die Antwort an. Galt der Auftrag einer anderen Verbindung, zählt sie nicht. Keine
    /// Änderung im Sinn der Frist.
    public mutating func nachSendung(_ auftrag: Sendeauftrag, folge: Sendefolge, quittungen: [Quittungseingang]) {
        guard var v = verbindung, v.weg == auftrag.weg, v.einsatzId == auftrag.einsatzId,
            Sendeziel.gleicherServer(v.server, auftrag.server)
        else { return }
        switch folge {
        case .quittiert:
            for q in quittungen {
                guard let stand = auftrag.staende[q.clientId],
                    let i = patienten.firstIndex(where: { $0.clientId == q.clientId })
                else { continue }
                patienten[i].quittung = Hubquittung(
                    registrierNr: q.registrierNr, ergebnis: Hubergebnis(rawValue: q.ergebnis) ?? .zugeordnet,
                    stand: stand.geaendert, mitFundort: stand.mitFundort)
            }
            if v.stand == .vorgemerkt { v.stand = .verbunden }
            // `vermittelt` bleibt: der Weg geht weiter über das ELW (LLH-2450).
        case .vermittelt:
            if v.stand == .vorgemerkt { v.stand = .verbunden }
            if v.stand == .verbunden { v.vermittelt = true }
        case .vorgemerkt:
            if v.stand != .geloest { v.stand = .vorgemerkt }
        case .geloest(let grund):
            if v.stand != .geloest {
                v.stand = .geloest
                v.grund = grund
            }
        case .wiederholen, .meldung:
            break
        }
        verbindung = v
    }

    /// Zahlen für die Rückmeldung nach der Übergabe.
    public func uebergabeergebnis(_ quittungen: [Quittungseingang]) -> Uebergabeergebnis {
        var e = Uebergabeergebnis(neu: 0, ergaenzt: 0, mehrfach: [], nichtUebernommen: 0)
        for q in quittungen {
            switch Hubergebnis(rawValue: q.ergebnis) ?? .zugeordnet {
            case .neu: e.neu += 1
            case .mehrdeutig:
                e.neu += 1
                if let p = patient(clientId: q.clientId) { e.mehrfach.append(p.nummer) }
            case .zugeordnet: e.ergaenzt += 1
            case .storniert, .nichtAnwesend: e.nichtUebernommen += 1
            }
        }
        return e
    }
}
