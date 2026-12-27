import Foundation

// Rückkanal vom Hub (Zunder LLH-2451, Entwurf R1–R7 in `/mnt/project-files/LLH-2451/entwurf.md`;
// Server: `crates/lifeline-fachmodule/src/helfer/sichtung_stand.rs`). Verbunden holt die App den Stand ihrer eigenen Patienten
// im Hub ab (`POST …/triage/state`): die aktuelle Sichtung im Hub, Storno und Verbleib. Gemeinsame
// Fälle: `src-tauri/faelle/helfer-sichtung.json` („stand“); Gegenstück `SichtungStand.kt` in
// `android/helferkern`.

/// Verbleib laut Hub (`whereabouts`).
public enum Hubverbleib: String, Codable, Sendable {
    case vorOrt = "present"
    case abtransportiert = "transported"
    case abgemeldet = "discharged"
    case vermisst = "missing"
}

/// Stand eines Patienten im Hub, zuletzt abgeholt. Zeiten auf der Uhr dieses Handys.
public struct Hubstand: Codable, Equatable, Sendable {
    public var registrierNr: String
    /// Kategorie der aktuellen Sichtung im Hub; `nil` = dort nicht gesichtet.
    public var kategorie: Sichtungskategorie?
    public var gesichtet: Date?
    /// Die aktuelle Sichtung im Hub stammt von diesem Handy.
    public var eigene: Bool
    public var storniert: Bool
    public var verbleib: Hubverbleib
    /// Der Hub nimmt neue Sichtungen dieses Patienten an (nicht storniert, noch vor Ort).
    public var nimmtSichtung: Bool
    public var abgeholt: Date

    public init(
        registrierNr: String, kategorie: Sichtungskategorie?, gesichtet: Date?, eigene: Bool, storniert: Bool,
        verbleib: Hubverbleib, nimmtSichtung: Bool, abgeholt: Date
    ) {
        self.registrierNr = registrierNr
        self.kategorie = kategorie
        self.gesichtet = gesichtet
        self.eigene = eigene
        self.storniert = storniert
        self.verbleib = verbleib
        self.nimmtSichtung = nimmtSichtung
        self.abgeholt = abgeholt
    }

    enum CodingKeys: String, CodingKey {
        case registrierNr = "registration_number"
        case kategorie = "category"
        case gesichtet = "triaged_at"
        case eigene = "own"
        case storniert = "cancelled"
        case verbleib = "whereabouts"
        case nimmtSichtung = "accepts_triage"
        case abgeholt = "fetched_at"
    }
}

/// Ein Patient der Antwort (`patients[]`); Kategorie und Verbleib roh, damit ein neuer Wert des
/// Servers die Antwort nicht unlesbar macht.
public struct Standeingang: Decodable, Equatable, Sendable {
    public var clientId: String
    public var registrierNr: String
    public var kategorie: String?
    public var gesichtet: Date?
    public var eigene: Bool
    public var storniert: Bool
    public var verbleib: String
    public var nimmtSichtung: Bool

    public init(
        clientId: String, registrierNr: String, kategorie: String?, gesichtet: Date?, eigene: Bool, storniert: Bool,
        verbleib: String, nimmtSichtung: Bool
    ) {
        self.clientId = clientId
        self.registrierNr = registrierNr
        self.kategorie = kategorie
        self.gesichtet = gesichtet
        self.eigene = eigene
        self.storniert = storniert
        self.verbleib = verbleib
        self.nimmtSichtung = nimmtSichtung
    }

    enum CodingKeys: String, CodingKey {
        case clientId = "client_id"
        case registrierNr = "registration_number"
        case kategorie = "category"
        case gesichtet = "triaged_at"
        case eigene = "own"
        case storniert = "cancelled"
        case verbleib = "whereabouts"
        case nimmtSichtung = "accepts_triage"
    }
}

/// Antwort des Abholens (200).
public struct Standantwort: Decodable, Equatable, Sendable {
    /// Uhr des Servers beim Antworten; rechnet die Zeiten auf die Uhr des Handys um.
    public var serverZeit: Date
    public var patienten: [Standeingang]

    public init(serverZeit: Date, patienten: [Standeingang]) {
        self.serverZeit = serverZeit
        self.patienten = patienten
    }

    enum CodingKeys: String, CodingKey {
        case serverZeit = "server_time"
        case patienten = "patients"
    }

    public static func dekodiert(_ daten: Data) -> Standantwort? {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return try? d.decode(Standantwort.self, from: daten)
    }
}

/// Body von `POST …/triage/state` (`StandBody` am Server).
public struct Standbody: Encodable, Equatable, Sendable {
    public struct Patient: Encodable, Equatable, Sendable {
        public var clientId: String
        public var sichtungen: [String]

        enum CodingKeys: String, CodingKey {
            case clientId = "client_id"
            case sichtungen = "triage_ids"
        }
    }

    public var patienten: [Patient]

    enum CodingKeys: String, CodingKey {
        case patienten = "patients"
    }
}

/// Ein Abholen samt der Verbindung, für die es gilt.
public struct Standauftrag: Equatable, Sendable {
    public var body: Standbody
    public var weg: Sendeweg
    public var server: String
    public var einsatzId: Int64

    public func kodiert() throws -> Data {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys]
        return try e.encode(body)
    }
}

extension Sichtungspatient {
    /// Im Hub storniert; vor dem ersten Abholen zählt die Quittung.
    public var isStorniert: Bool { hubstand?.storniert ?? (quittung?.ergebnis == .storniert) }

    /// Laut Hub nicht mehr vor Ort (abtransportiert, abgemeldet, vermisst); `nil` = vor Ort oder
    /// unbekannt.
    public var verbleib: Hubverbleib? {
        guard let h = hubstand, !h.storniert, h.verbleib != .vorOrt else { return nil }
        return h.verbleib
    }

    /// Nimmt der Hub eine neue Sichtung an (R4); ohne Stand zählt die Quittung.
    public var nimmtSichtung: Bool {
        if let h = hubstand { return h.nimmtSichtung }
        guard let q = quittung else { return true }
        return q.ergebnis != .storniert && q.ergebnis != .nichtAnwesend
    }

    /// Die jüngste Sichtung im Hub ist eine fremde und jünger als die letzte eigene (R1).
    public var isKategorieVomHub: Bool {
        guard let h = hubstand, !h.eigene, let zeit = h.gesichtet else { return false }
        guard let eigene = sichtungen.last?.zeitpunkt else { return true }
        return zeit > eigene
    }

    /// Kategorie, die gilt: die jüngere, wie im Hub (R1).
    public var geltendeKategorie: Sichtungskategorie? {
        isKategorieVomHub ? hubstand?.kategorie : kategorie
    }
}

extension Sichtungslage {
    /// Patienten, die zählen: ohne die im Hub stornierten (R2).
    public var gezaehltePatienten: Int { patienten.filter { !$0.isStorniert }.count }

    /// Der Body aus allen quittierten Patienten; `nil` ohne Verbindung, nicht verbunden oder ohne
    /// Quittung (R6). Über das ELW (LLH-2450) antwortet der Hub aus seinem Spiegel (LLH-2608),
    /// meldet sich das ELW nicht, mit 202 (`.vermittelt`, der letzte Stand bleibt).
    public func standauftrag() -> Standauftrag? {
        guard let v = verbindung, v.stand == .verbunden else { return nil }
        let patienten = patienten.filter { $0.quittung != nil }.map {
            Standbody.Patient(clientId: $0.clientId, sichtungen: $0.sichtungen.map(\.clientId))
        }
        guard !patienten.isEmpty else { return nil }
        return Standauftrag(
            body: Standbody(patienten: patienten), weg: v.weg, server: v.server, einsatzId: v.einsatzId)
    }

    /// Wendet die Antwort des Abholens an: die Verbindung wie nach einer Sendung, bei 2xx den Stand
    /// je Patient. Galt der Auftrag einer anderen Verbindung, zählt sie nicht. Keine Änderung im Sinn
    /// der Frist (R7).
    public mutating func nachStand(_ auftrag: Standauftrag, folge: Sendefolge, antwort: Standantwort?, jetzt: Date) {
        guard var v = verbindung, v.weg == auftrag.weg, v.einsatzId == auftrag.einsatzId,
            Sendeziel.gleicherServer(v.server, auftrag.server)
        else { return }
        switch folge {
        case .quittiert:
            guard let antwort else { return }
            let versatz = jetzt.timeIntervalSince(antwort.serverZeit)
            let gefragt = Set(auftrag.body.patienten.map(\.clientId))
            for e in antwort.patienten where gefragt.contains(e.clientId) {
                guard let i = patienten.firstIndex(where: { $0.clientId == e.clientId }) else { continue }
                patienten[i].hubstand = Hubstand(
                    registrierNr: e.registrierNr, kategorie: e.kategorie.flatMap(Sichtungskategorie.init(rawValue:)),
                    gesichtet: e.gesichtet.map { $0.addingTimeInterval(versatz) }, eigene: e.eigene,
                    storniert: e.storniert, verbleib: Hubverbleib(rawValue: e.verbleib) ?? .vorOrt,
                    nimmtSichtung: e.nimmtSichtung, abgeholt: jetzt)
            }
            hubAbgeholt = jetzt
        case .vorgemerkt:
            if v.stand != .geloest { v.stand = .vorgemerkt }
        case .geloest(let grund):
            if v.stand != .geloest {
                v.stand = .geloest
                v.grund = grund
            }
        case .wiederholen, .meldung, .vermittelt:
            break
        }
        verbindung = v
    }
}
