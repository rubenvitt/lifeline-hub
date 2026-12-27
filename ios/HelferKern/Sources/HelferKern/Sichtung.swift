import Foundation

// Sichtung am Handy (Zunder LLH-2445, Entwurf LLH-2443 E1–E7, E17; Server: ADR-0156,
// `crates/lifeline-fachmodule/src/helfer/sichtung.rs`). Ersteintreffende sichten ohne Server und ohne Einsatz; alles liegt
// nur auf diesem Handy, bis „An Hub senden“ (LLH-2447, `SichtungSenden.swift`) es weitergibt. Gemeinsame Fälle:
// `src-tauri/faelle/helfer-sichtung.json`.

/// Kategorie einer Sichtung; die Werte sind die Drahtform des Servers (`category`).
public enum Sichtungskategorie: String, Codable, CaseIterable, Sendable {
    case sk1, sk2, sk3, sk4, tot, unverletzt
}

/// Art der Nummer: aus der Patiententasche oder vorläufig vom Handy vergeben (`number_kind`).
public enum NummerArt: String, Codable, Sendable {
    case pat, provisional
}

/// Fundort, einmal beim ersten Erfassen gemessen; die Genauigkeit bleibt am Handy.
public struct Fundort: Codable, Equatable, Sendable {
    public var lat: Double
    public var lon: Double
    public var genauigkeitM: Double?

    public init(lat: Double, lon: Double, genauigkeitM: Double?) {
        self.lat = lat
        self.lon = lon
        self.genauigkeitM = genauigkeitM
    }

    enum CodingKeys: String, CodingKey {
        case lat, lon
        case genauigkeitM = "accuracy_m"
    }
}

/// Eine Sichtung eines Patienten (`triages[]`); `kategorie` `nil` = betroffen, nicht gesichtet.
public struct Sichtungseintrag: Codable, Equatable, Sendable, Identifiable {
    public var clientId: String
    public var kategorie: Sichtungskategorie?
    public var zeitpunkt: Date
    /// Geführte Vorsichtung, wenn die Fläche ihr Vorschlag war (LLH-2449, E5).
    public var vorsichtung: Vorsichtung?

    public var id: String { clientId }

    public init(
        clientId: String, kategorie: Sichtungskategorie?, zeitpunkt: Date, vorsichtung: Vorsichtung? = nil
    ) {
        self.clientId = clientId
        self.kategorie = kategorie
        self.zeitpunkt = zeitpunkt
        self.vorsichtung = vorsichtung
    }

    enum CodingKeys: String, CodingKey {
        case clientId = "client_id"
        case kategorie = "category"
        case zeitpunkt = "at"
        case verfahren = "method"
        case grund = "reason"
        case blutungGestoppt = "bleeding_controlled"
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        clientId = try c.decode(String.self, forKey: .clientId)
        kategorie = try c.decodeIfPresent(Sichtungskategorie.self, forKey: .kategorie)
        zeitpunkt = try c.decode(Date.self, forKey: .zeitpunkt)
        vorsichtung = try Vorsichtung.lies(c, verfahren: .verfahren, grund: .grund, blutung: .blutungGestoppt)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(clientId, forKey: .clientId)
        try c.encode(kategorie, forKey: .kategorie)
        try c.encode(zeitpunkt, forKey: .zeitpunkt)
        try vorsichtung?.schreib(&c, verfahren: .verfahren, grund: .grund, blutung: .blutungGestoppt)
    }
}

/// Ein Patient der Sichtungslage (`patients[]`). Keine Namen (E5).
public struct Sichtungspatient: Codable, Equatable, Sendable, Identifiable {
    public var clientId: String
    /// PAT-Nummer aufbereitet oder die vorläufige Nummer.
    public var nummer: String
    public var art: NummerArt
    public var notiz: String?
    public var fundort: Fundort?
    /// Name aus dem Profil beim ersten Erfassen; am geteilten Gerät leer.
    public var gesichtetVon: String?
    /// Aufsteigend nach Zeit, mindestens eine.
    public var sichtungen: [Sichtungseintrag]
    /// Letzte Änderung (Sichtung oder Notiz); ordnet die Liste.
    public var geaendert: Date
    /// Quittung des Hubs der aktuellen Verbindung (LLH-2447); fehlt in älteren Ablagen.
    public var quittung: Hubquittung? = nil
    /// Zuletzt abgeholter Stand im Hub (LLH-2451, `SichtungStand.swift`); fehlt ohne Abholen.
    public var hubstand: Hubstand? = nil

    public var id: String { clientId }

    /// Kategorie der letzten Sichtung.
    public var kategorie: Sichtungskategorie? { sichtungen.last?.kategorie }
    public var erfasst: Date { sichtungen.first?.zeitpunkt ?? geaendert }
    public var isNachgesichtet: Bool { sichtungen.count > 1 }
    /// Verlauf mit der neuesten Sichtung oben.
    public var verlauf: [Sichtungseintrag] { sichtungen.reversed() }

    enum CodingKeys: String, CodingKey {
        case clientId = "client_id"
        case nummer = "number"
        case art = "number_kind"
        case notiz = "note"
        case fundort = "location"
        case gesichtetVon = "triaged_by"
        case sichtungen = "triages"
        case geaendert = "changed_at"
        case quittung = "receipt"
        case hubstand = "hub_state"
    }
}

/// Zähler je geltender Kategorie (LLH-2451, R2); Stornierte zählen nicht.
public struct Sichtungszaehler: Equatable, Sendable {
    public var je: [Sichtungskategorie: Int] = [:]
    public var nichtGesichtet = 0

    public subscript(_ k: Sichtungskategorie) -> Int { je[k] ?? 0 }
}

/// Wohin ein gescannter oder eingetippter Text führt.
public enum Sichtungsziel: Equatable, Sendable {
    /// Neuer Patient mit dieser (aufbereiteten) Nummer der Tasche.
    case neu(String)
    /// Der Patient ist schon erfasst: zur Nachsichtung öffnen.
    case vorhanden(clientId: String)
    case ungueltig

    public var code: String {
        switch self {
        case .neu: "neu"
        case .vorhanden: "vorhanden"
        case .ungueltig: "ungueltig"
        }
    }
}

/// Ergebnis einer Änderung an der Sichtungslage.
public enum Sichtungsergebnis: Equatable, Sendable {
    case ok(clientId: String)
    case abgewiesen(Sichtungsfehler)

    public var code: String {
        switch self {
        case .ok: "ok"
        case .abgewiesen(let f): f.rawValue
        }
    }
}

public enum Sichtungsfehler: String, Equatable, Sendable {
    case nummerUngueltig = "nummer_ungueltig"
    case nummerVergeben = "nummer_vergeben"
    case unbekannt
    case nichtGesichtetNurZuerst = "nicht_gesichtet_nur_zuerst"
    case zuVieleSichtungen = "zu_viele_sichtungen"
    case lageVoll = "lage_voll"
    /// Im Hub storniert; der Hub nimmt keine Sichtung mehr an (LLH-2451, R3).
    case storniert
    /// Laut Hub nicht mehr vor Ort (R4).
    case nichtVorOrt = "nicht_vor_ort"
}

/// Zeile im PDF „Als PDF teilen“ (E7).
public struct Berichtszeile: Equatable, Sendable {
    public var nummer: String
    public var kategorie: String
    public var erfasst: Date
    public var geaendert: Date
    public var isNachgesichtet: Bool
    public var notiz: String?
    public var gesichtetVon: String?
    /// Grund der geführten Vorsichtung der letzten Sichtung („PRIOR: Atemstörung“, LLH-2449).
    public var grund: String? = nil
    /// Die Kategorie kommt aus dem Hub (LLH-2451, R1).
    public var isVomHub: Bool = false
    /// Laut Hub nicht mehr vor Ort („abtransportiert“ …, R4).
    public var verbleib: String? = nil
}

/// Inhalt des PDF: Zähler und Liste, die zuletzt geänderten Patienten zuerst.
public struct Sichtungsbericht: Equatable, Sendable {
    public var titel: String
    public var begonnen: Date
    public var stand: Date
    public var zaehler: Sichtungszaehler
    public var patientenAnzahl: Int
    public var zeilen: [Berichtszeile]
    /// Im Hub storniert, eigener Block (LLH-2451, R3); zählt nicht.
    public var stornierte: [Berichtszeile] = []
}

/// Die Sichtungen dieses Handys: ein Kürzel für vorläufige Nummern, die Patienten und ihre
/// Sichtungen. Eine Änderung braucht `jetzt` und, für neue Einträge, frische `client_id`s
/// (Vorgabe: UUID), damit Tests sie festlegen können.
public struct Sichtungslage: Codable, Equatable, Sendable {
    /// Grenzen wie am Server (`crates/lifeline-fachmodule/src/helfer/sichtung.rs`, `PAT_NUMMER_MAX` in `src/person`).
    public static let patientenMax = 500
    public static let sichtungenMax = 50
    public static let notizMax = 200
    public static let nummerMax = 32
    /// Ohne Verbindung zum Hub löscht die App die Sichtungslage so lange nach der letzten
    /// Änderung (E6).
    public static let frist: TimeInterval = 72 * 3600

    /// „S1“ … „S9“, zufällig je Sichtungslage (E4).
    public var kuerzel: String
    public var begonnen: Date
    public var geaendert: Date
    /// In Reihenfolge des Erfassens.
    public var patienten: [Sichtungspatient]
    /// Zuletzt vergebene laufende Zahl ohne Tasche.
    public var laufend: Int
    /// Der Einsatz, an den die Sichtungslage geht (LLH-2447); fehlt ohne „An Hub senden“.
    public var verbindung: Hubverbindung?
    /// Verfahren, deren Lagefragen schon gezeigt wurden (LLH-2449, E4); fehlt in älteren Ablagen.
    public var lagefragenGezeigt: [String]?
    /// Zuletzt vom Hub abgeholt (LLH-2451, R6); fehlt ohne Abholen.
    public var hubAbgeholt: Date?

    enum CodingKeys: String, CodingKey {
        case kuerzel = "prefix"
        case begonnen = "started_at"
        case geaendert = "changed_at"
        case patienten = "patients"
        case laufend = "provisional_count"
        case verbindung = "hub"
        case lagefragenGezeigt = "situation_checked"
        case hubAbgeholt = "hub_fetched_at"
    }

    public init(kuerzel: String, jetzt: Date) {
        self.kuerzel = kuerzel
        begonnen = jetzt
        geaendert = jetzt
        patienten = []
        laufend = 0
    }

    // MARK: Nummern

    public static func zufallsKuerzel<G: RandomNumberGenerator>(using gen: inout G) -> String {
        "S\(Int.random(in: 1...9, using: &gen))"
    }

    /// Aufbereitete PAT-Nummer, gleich wie `normalisiere_pat_nummer` am Server: aus einer Adresse
    /// nur der letzte Pfadteil ohne Abfrage und Anker, dann ohne Leerzeichen und Bindestriche, in
    /// Großbuchstaben.
    public static func aufbereitet(_ roh: String) -> String {
        let roh = roh.trimmingCharacters(in: .whitespacesAndNewlines)
        var teil = Substring(roh)
        if roh.contains("://") {
            let ohne = roh.split(whereSeparator: { $0 == "?" || $0 == "#" }).first ?? ""
            teil = ohne.split(separator: "/").last ?? ""
        }
        return String(teil.filter { !$0.isWhitespace && $0 != "-" }).uppercased()
    }

    public static func vorlaeufigeNummer(kuerzel: String, laufend: Int) -> String {
        let zahl = String(laufend)
        return "\(kuerzel)-\(String(repeating: "0", count: max(0, 3 - zahl.count)))\(zahl)"
    }

    public var naechsteVorlaeufigeNummer: String {
        Self.vorlaeufigeNummer(kuerzel: kuerzel, laufend: laufend + 1)
    }

    // MARK: Lesen

    public func patient(clientId: String) -> Sichtungspatient? {
        patienten.first { $0.clientId == clientId }
    }

    /// Patient zu einer Nummer, wie sie angezeigt wird oder eingegeben wurde. Im Hub Stornierte
    /// zählen nicht: dieselbe Nummer erfasst neu (LLH-2451, R3).
    public func patient(nummer: String) -> Sichtungspatient? {
        let roh = nummer.trimmingCharacters(in: .whitespacesAndNewlines)
        let aktive = patienten.filter { !$0.isStorniert }
        if let p = aktive.first(where: { $0.art == .provisional && $0.nummer == roh }) { return p }
        let aufbereitet = Self.aufbereitet(roh)
        return aktive.first { $0.art == .pat && $0.nummer == aufbereitet }
    }

    /// Wohin ein gescannter oder eingetippter Text führt: eine bekannte Nummer öffnet den
    /// Patienten zur Nachsichtung.
    public func ziel(fuer eingabe: String) -> Sichtungsziel {
        if let p = patient(nummer: eingabe) { return .vorhanden(clientId: p.clientId) }
        let nummer = Self.aufbereitet(eingabe)
        guard !nummer.isEmpty, nummer.count <= Self.nummerMax else { return .ungueltig }
        return .neu(nummer)
    }

    /// Kommen vor dem ersten geführten Patienten noch die Lagefragen dieses Verfahrens (E4).
    public func brauchtLagefragen(_ v: Vorsichtungsverfahren) -> Bool {
        !(lagefragenGezeigt ?? []).contains(v.kennung)
    }

    public var zaehler: Sichtungszaehler {
        var z = Sichtungszaehler()
        for p in patienten where !p.isStorniert {
            if let k = p.geltendeKategorie { z.je[k, default: 0] += 1 } else { z.nichtGesichtet += 1 }
        }
        return z
    }

    /// Die zuletzt geänderten Patienten zuerst; bei gleicher Zeit der zuletzt erfasste.
    public var liste: [Sichtungspatient] {
        patienten.enumerated()
            .sorted { a, b in
                a.element.geaendert != b.element.geaendert
                    ? a.element.geaendert > b.element.geaendert : a.offset > b.offset
            }
            .map(\.element)
    }

    /// Verbunden oder vorgemerkt und noch etwas offen: nie (E6, erst nach voller Quittung des Hubs).
    public func isAbgelaufen(jetzt: Date) -> Bool {
        if let v = verbindung, v.stand != .geloest, !offene.isEmpty { return false }
        return jetzt.timeIntervalSince(geaendert) >= Self.frist
    }

    // MARK: Ändern

    /// Merkt, dass die Lagefragen des Verfahrens gezeigt wurden; keine Änderung im Sinn der Frist.
    public mutating func merkeLagefragen(_ v: Vorsichtungsverfahren) {
        guard brauchtLagefragen(v) else { return }
        lagefragenGezeigt = (lagefragenGezeigt ?? []) + [v.kennung]
    }

    /// Erfasst einen neuen Patienten. `nummer` `nil` = ohne Tasche, die nächste vorläufige
    /// Nummer. `kategorie` `nil` = betroffen, nicht gesichtet (nur hier, E17). Ein `vorschlag` der
    /// geführten Vorsichtung wird nur mitgeschrieben, wenn `kategorie` sein Vorschlag ist (LLH-2449).
    @discardableResult
    public mutating func erfasse(
        nummer roh: String?, kategorie: Sichtungskategorie?, jetzt: Date, fundort: Fundort? = nil,
        von: String? = nil, vorschlag: Vorsichtungsvorschlag? = nil,
        neueId: () -> String = { UUID().uuidString.lowercased() }
    ) -> Sichtungsergebnis {
        guard patienten.count < Self.patientenMax else { return .abgewiesen(.lageVoll) }
        let nummer: String
        let art: NummerArt
        if let roh {
            switch ziel(fuer: roh) {
            case .ungueltig: return .abgewiesen(.nummerUngueltig)
            case .vorhanden: return .abgewiesen(.nummerVergeben)
            case .neu(let n): nummer = n
            }
            art = .pat
        } else {
            laufend += 1
            nummer = Self.vorlaeufigeNummer(kuerzel: kuerzel, laufend: laufend)
            art = .provisional
        }
        let von = von?.trimmingCharacters(in: .whitespacesAndNewlines)
        let p = Sichtungspatient(
            clientId: neueId(), nummer: nummer, art: art, notiz: nil, fundort: fundort,
            gesichtetVon: (von?.isEmpty ?? true) ? nil : von,
            sichtungen: [
                Sichtungseintrag(
                    clientId: neueId(), kategorie: kategorie, zeitpunkt: jetzt,
                    vorsichtung: vorschlag?.vorsichtung(fuer: kategorie))
            ],
            geaendert: jetzt)
        patienten.append(p)
        geaendert = jetzt
        return .ok(clientId: p.clientId)
    }

    /// Neue Sichtung eines erfassten Patienten; „nicht gesichtet“ geht hier nicht.
    @discardableResult
    public mutating func nachsichten(
        clientId: String, kategorie: Sichtungskategorie?, jetzt: Date,
        vorschlag: Vorsichtungsvorschlag? = nil,
        neueId: () -> String = { UUID().uuidString.lowercased() }
    ) -> Sichtungsergebnis {
        guard let i = patienten.firstIndex(where: { $0.clientId == clientId }) else {
            return .abgewiesen(.unbekannt)
        }
        guard let kategorie else { return .abgewiesen(.nichtGesichtetNurZuerst) }
        if patienten[i].isStorniert { return .abgewiesen(.storniert) }
        guard patienten[i].nimmtSichtung else { return .abgewiesen(.nichtVorOrt) }
        guard patienten[i].sichtungen.count < Self.sichtungenMax else {
            return .abgewiesen(.zuVieleSichtungen)
        }
        patienten[i].sichtungen.append(
            Sichtungseintrag(
                clientId: neueId(), kategorie: kategorie, zeitpunkt: jetzt,
                vorsichtung: vorschlag?.vorsichtung(fuer: kategorie)))
        patienten[i].geaendert = jetzt
        geaendert = jetzt
        return .ok(clientId: clientId)
    }

    /// Setzt die Notiz: getrimmt, höchstens `notizMax` Unicode-Zeichen wie der Server (`chars()`),
    /// nur ganze sichtbare Zeichen; leer entfernt sie.
    @discardableResult
    public mutating func setzeNotiz(clientId: String, text: String, jetzt: Date) -> Sichtungsergebnis {
        guard let i = patienten.firstIndex(where: { $0.clientId == clientId }) else {
            return .abgewiesen(.unbekannt)
        }
        var t = ""
        var skalare = 0
        for zeichen in text.trimmingCharacters(in: .whitespacesAndNewlines) {
            skalare += zeichen.unicodeScalars.count
            guard skalare <= Self.notizMax else { break }
            t.append(zeichen)
        }
        let neu = t.isEmpty ? nil : t
        guard neu != patienten[i].notiz else { return .ok(clientId: clientId) }
        patienten[i].notiz = neu
        patienten[i].geaendert = jetzt
        geaendert = jetzt
        return .ok(clientId: clientId)
    }

    /// Trägt den Fundort nach, wenn die Messung erst nach dem Erfassen kommt; einmal, ein
    /// vorhandener Fundort bleibt. Keine Änderung im Sinn der Frist; verbunden macht er den Patienten
    /// wieder offen (`isOffen`).
    public mutating func setzeFundort(clientId: String, fundort: Fundort) {
        guard let i = patienten.firstIndex(where: { $0.clientId == clientId }),
            patienten[i].fundort == nil
        else { return }
        patienten[i].fundort = fundort
    }

    // MARK: Bericht und Ablage

    /// Mit geltender Kategorie (LLH-2451, R1), Stornierte im eigenen Block (R3).
    public func bericht(jetzt: Date) -> Sichtungsbericht {
        func zeile(_ p: Sichtungspatient) -> Berichtszeile {
            let vomHub = p.isKategorieVomHub
            return Berichtszeile(
                nummer: p.nummer, kategorie: Anzeige.kategorie(p.geltendeKategorie), erfasst: p.erfasst,
                geaendert: p.geaendert, isNachgesichtet: p.isNachgesichtet, notiz: p.notiz,
                gesichtetVon: p.gesichtetVon,
                grund: vomHub ? nil : p.sichtungen.last?.vorsichtung.flatMap(Vorsichtungsverfahren.beschreibung),
                isVomHub: vomHub, verbleib: p.verbleib.map(Anzeige.verbleib))
        }
        let aktive = liste.filter { !$0.isStorniert }
        return Sichtungsbericht(
            titel: "\(Anzeige.sichtung) \(kuerzel)", begonnen: begonnen, stand: jetzt, zaehler: zaehler,
            patientenAnzahl: gezaehltePatienten, zeilen: aktive.map(zeile),
            stornierte: liste.filter(\.isStorniert).map(zeile))
    }

    /// JSON der Ablage (vor der Verschlüsselung in der App), Zeiten als ISO-8601 in UTC.
    public func kodiert() throws -> Data {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        e.outputFormatting = [.sortedKeys]
        return try e.encode(self)
    }

    public static func dekodiert(_ daten: Data) throws -> Sichtungslage {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return try d.decode(Sichtungslage.self, from: daten)
    }
}
