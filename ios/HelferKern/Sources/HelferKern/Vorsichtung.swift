import Foundation

// Geführte Vorsichtung (Zunder LLH-2449, Entwurf /mnt/project-files/LLH-2449/entwurf.md E1–E10).
// Die Verfahren stehen einmal in `crates/lifeline-fachmodule/src/helfer/vorsichtung.json`; `Vorsichtungsverfahren.swift`
// ist daraus erzeugt (`scripts/vorsichtung-nativ.mjs`). Der Gang durch die Fragen ist ein kleiner
// Automat, gleich wie in `android/helferkern` (`Vorsichtung.kt`) und im Test des Servers
// (`crates/lifeline-fachmodule/src/helfer/vorsichtung.rs`). Gemeinsame Fälle: `src-tauri/faelle/helfer-vorsichtung.json`.

/// Art eines Schritts: eine Frage endet beim Ja mit einem Vorschlag, eine Maßnahme nicht.
public enum Vorsichtungsart: String, Sendable {
    case frage, massnahme
}

/// Ein Schritt der Checkliste. Bei `frage` stehen `kategorie` und `grund` (Ergebnis bei Ja), bei
/// `massnahme` steht `massnahme`.
public struct Vorsichtungsschritt: Equatable, Sendable, Identifiable {
    public let kennung: String
    /// Buchstabe der Karte („A“, „c“, „<C>“, „!“); leer, wo die Karte keinen hat.
    public let zeichen: String
    public let art: Vorsichtungsart
    public let frage: String
    public let merkmale: String
    public let kategorie: Sichtungskategorie?
    public let grund: String?
    public let massnahme: String?

    public var id: String { kennung }

    public init(
        kennung: String, zeichen: String, art: Vorsichtungsart, frage: String, merkmale: String = "",
        kategorie: Sichtungskategorie? = nil, grund: String? = nil, massnahme: String? = nil
    ) {
        self.kennung = kennung
        self.zeichen = zeichen
        self.art = art
        self.frage = frage
        self.merkmale = merkmale
        self.kategorie = kategorie
        self.grund = grund
        self.massnahme = massnahme
    }
}

/// Ergebnis, wenn keine Frage zutrifft.
public struct Vorsichtungsergebnis: Equatable, Sendable {
    public let kategorie: Sichtungskategorie
    public let grund: String

    public init(kategorie: Sichtungskategorie, grund: String) {
        self.kategorie = kategorie
        self.grund = grund
    }
}

/// Ein eingebautes Verfahren in einer Fassung (`kennung`, z. B. `prior-2018`).
public struct Vorsichtungsverfahren: Equatable, Sendable, Identifiable {
    /// Grund, wenn keine Frage zutraf (Drahtform `reason`).
    public static let grundSonst = "sonst"

    public let kennung: String
    public let name: String
    public let fassung: String
    public let quelle: String
    /// Vorprüfungen der Lage, einmal je Sichtungslage (E4).
    public let lage: [String]
    public let schritte: [Vorsichtungsschritt]
    public let sonst: Vorsichtungsergebnis

    public var id: String { kennung }

    public static func mit(kennung: String?) -> Vorsichtungsverfahren? {
        guard let kennung else { return nil }
        return alle.first { $0.kennung == kennung }
    }

    /// Kurztext des Grundes („Atemstörung“); `sonst` ergibt den Text des Ergebnisses ohne Treffer.
    public func grundText(_ grund: String) -> String? {
        if grund == Self.grundSonst { return sonst.grund }
        return schritte.first { $0.kennung == grund && $0.art == .frage }?.grund
    }

    /// Buchstabe des Schritts zum Grund, leer bei `sonst` oder ohne Buchstabe.
    public func zeichen(_ grund: String) -> String {
        schritte.first { $0.kennung == grund }?.zeichen ?? ""
    }

    /// „PRIOR: Atemstörung · Blutung gestoppt“ für Verlauf und PDF; `nil`, wenn Verfahren oder
    /// Grund unbekannt sind.
    public static func beschreibung(_ v: Vorsichtung) -> String? {
        guard let verfahren = mit(kennung: v.verfahren), let text = verfahren.grundText(v.grund) else {
            return nil
        }
        let teil = "\(verfahren.name): \(text)"
        return v.blutungGestoppt ? "\(teil) · \(Anzeige.blutungGestoppt)" : teil
    }
}

/// Was an einer Sichtung mitgeschrieben wird: Fassung, Schrittkennung oder `sonst`, und ob eine
/// Blutung gestoppt wurde (Drahtform `method`, `reason`, `bleeding_controlled`).
public struct Vorsichtung: Equatable, Sendable {
    public var verfahren: String
    public var grund: String
    public var blutungGestoppt: Bool

    public init(verfahren: String, grund: String, blutungGestoppt: Bool) {
        self.verfahren = verfahren
        self.grund = grund
        self.blutungGestoppt = blutungGestoppt
    }
}

extension Vorsichtung {
    /// Liest die drei flachen Felder einer Sichtung; ohne Verfahren oder Grund `nil`.
    static func lies<K: CodingKey>(
        _ c: KeyedDecodingContainer<K>, verfahren: K, grund: K, blutung: K
    ) throws -> Vorsichtung? {
        guard let v = try c.decodeIfPresent(String.self, forKey: verfahren),
            let g = try c.decodeIfPresent(String.self, forKey: grund)
        else { return nil }
        let b = try c.decodeIfPresent(Bool.self, forKey: blutung) ?? false
        return Vorsichtung(verfahren: v, grund: g, blutungGestoppt: b)
    }

    /// Schreibt die drei flachen Felder; `bleeding_controlled` nur, wenn eine Blutung gestoppt wurde.
    func schreib<K: CodingKey>(
        _ c: inout KeyedEncodingContainer<K>, verfahren: K, grund: K, blutung: K
    ) throws {
        try c.encode(self.verfahren, forKey: verfahren)
        try c.encode(self.grund, forKey: grund)
        if blutungGestoppt { try c.encode(true, forKey: blutung) }
    }
}

/// Vorschlag am Ende des Gangs: eine Fläche und was zu ihr geführt hat.
public struct Vorsichtungsvorschlag: Equatable, Sendable {
    public var kategorie: Sichtungskategorie
    public var vorsichtung: Vorsichtung

    public init(kategorie: Sichtungskategorie, vorsichtung: Vorsichtung) {
        self.kategorie = kategorie
        self.vorsichtung = vorsichtung
    }

    /// Mitschrift für die gespeicherte Fläche: nur wenn sie der Vorschlag war (E5).
    public func vorsichtung(fuer gewaehlt: Sichtungskategorie?) -> Vorsichtung? {
        gewaehlt == kategorie ? vorsichtung : nil
    }
}

/// Der Gang durch die Checkliste eines Verfahrens. Die Liste endet beim ersten Ja einer Frage, eine
/// Maßnahme zeigt sich und geht mit „weiter“ zur nächsten Frage (E3). Trifft nichts zu, gilt `sonst`.
public struct Vorsichtungsgang: Equatable, Sendable {
    public enum Stand: Equatable, Sendable {
        case frage(Vorsichtungsschritt)
        case massnahme(Vorsichtungsschritt)
        case vorschlag(Vorsichtungsvorschlag)
    }

    private struct Punkt: Equatable, Sendable {
        var index: Int
        var inMassnahme: Bool
        var blutung: Bool
    }

    public let verfahren: Vorsichtungsverfahren
    private var punkt = Punkt(index: 0, inMassnahme: false, blutung: false)
    private var vorschlagIntern: Vorsichtungsvorschlag?
    private var stapel: [Punkt] = []

    public init(verfahren: Vorsichtungsverfahren) {
        self.verfahren = verfahren
    }

    public var stand: Stand {
        if let vorschlagIntern { return .vorschlag(vorschlagIntern) }
        let s = verfahren.schritte[punkt.index]
        return punkt.inMassnahme ? .massnahme(s) : .frage(s)
    }

    public var vorschlag: Vorsichtungsvorschlag? { vorschlagIntern }
    public var blutungGestoppt: Bool { punkt.blutung }
    /// Gibt es einen Schritt zurück; am Anfang führt „zurück“ aus dem Gang heraus.
    public var kannZurueck: Bool { !stapel.isEmpty }

    public mutating func ja() {
        guard vorschlagIntern == nil, !punkt.inMassnahme else { return }
        stapel.append(punkt)
        let s = verfahren.schritte[punkt.index]
        switch s.art {
        case .frage:
            if let k = s.kategorie {
                vorschlagIntern = Vorsichtungsvorschlag(
                    kategorie: k,
                    vorsichtung: Vorsichtung(
                        verfahren: verfahren.kennung, grund: s.kennung, blutungGestoppt: punkt.blutung))
            }
        case .massnahme:
            punkt.inMassnahme = true
            punkt.blutung = true
        }
    }

    public mutating func nein() {
        guard vorschlagIntern == nil, !punkt.inMassnahme else { return }
        stapel.append(punkt)
        punkt.index += 1
        abschliessenWennAmEnde()
    }

    /// Nach einer Maßnahme: weiter zur nächsten Frage.
    public mutating func weiter() {
        guard vorschlagIntern == nil, punkt.inMassnahme else { return }
        stapel.append(punkt)
        punkt.inMassnahme = false
        punkt.index += 1
        abschliessenWennAmEnde()
    }

    /// Einen Schritt zurück; `false` am Anfang.
    @discardableResult
    public mutating func zurueck() -> Bool {
        guard let vorher = stapel.popLast() else { return false }
        punkt = vorher
        vorschlagIntern = nil
        return true
    }

    private mutating func abschliessenWennAmEnde() {
        guard punkt.index >= verfahren.schritte.count else { return }
        vorschlagIntern = Vorsichtungsvorschlag(
            kategorie: verfahren.sonst.kategorie,
            vorsichtung: Vorsichtung(
                verfahren: verfahren.kennung, grund: Vorsichtungsverfahren.grundSonst,
                blutungGestoppt: punkt.blutung))
    }
}

/// Einstellung der Vorsichtung an diesem Handy (E7): eigene Wahl, „Immer geführt“ und die Vorgabe
/// der Organisation aus `GET /api/helper-devices/me` (`triage_method`).
public struct Vorsichtungseinstellung: Codable, Equatable, Sendable {
    /// Wert der eigenen Wahl für „ohne geführte Vorsichtung“.
    public static let ohne = "ohne"

    /// Eigene Wahl: Kennung eines Verfahrens, `ohne` oder `nil` (noch nicht festgelegt).
    public var eigenes: String?
    public var immerGefuehrt: Bool
    /// Vorgabe der Organisation; bleibt, bis die Heimat sie ändert.
    public var vorgabe: String?

    enum CodingKeys: String, CodingKey {
        case eigenes = "method"
        case immerGefuehrt = "always_guided"
        case vorgabe = "org_method"
    }

    public init(eigenes: String? = nil, immerGefuehrt: Bool = false, vorgabe: String? = nil) {
        self.eigenes = eigenes
        self.immerGefuehrt = immerGefuehrt
        self.vorgabe = vorgabe
    }

    /// Eine Vorgabe, die dieses Handy kennt, sperrt die eigene Wahl.
    public var isGesperrt: Bool { Vorsichtungsverfahren.mit(kennung: vorgabe) != nil }

    /// Das geltende Verfahren: Vorgabe vor eigener Wahl; `nil` = ohne oder noch nicht festgelegt.
    public var verfahren: Vorsichtungsverfahren? {
        Vorsichtungsverfahren.mit(kennung: vorgabe) ?? Vorsichtungsverfahren.mit(kennung: eigenes)
    }

    /// Ohne Vorgabe und ohne eigene Wahl fragt das erste „Geführt“ einmal nach.
    public var mussFestlegen: Bool { !isGesperrt && eigenes == nil }

    /// Steht der Knopf „Geführt“: mit geltendem Verfahren oder solange noch nichts gewählt ist.
    public var zeigtGefuehrt: Bool { verfahren != nil || mussFestlegen }

    /// Beginnt die erste Sichtung eines Patienten mit den Fragen (nur mit geltendem Verfahren).
    public var beginntGefuehrt: Bool { immerGefuehrt && verfahren != nil }
}
