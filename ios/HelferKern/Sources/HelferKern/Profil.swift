/// Profil der Kraft (Spec Helfer-App eigenes Handy, „Begriffe“ und „Ablauf: eigenes Handy“,
/// Schritt 3): liegt nur auf dem Handy und geht mit jeder Anmeldung an die Einsatzleitung.
/// `pruefe()` prüft wie der Server (`check_profil` in `crates/lifeline-fachmodule/src/helfer/anmeldung.rs`; gemeinsame Fälle
/// `src-tauri/faelle/helfer-profil.json`; Gegenstück `Profil` in `android/helferkern`).
///
/// Alles läuft über Unicode-Skalarwerte (`unicodeScalars`), nie über `Character`: der Server zählt
/// und vergleicht `chars()`. Swifts `String`-Gleichheit (kanonische Äquivalenz) und `Character`
/// (Graphem) gäben andere Ergebnisse.
public struct Profil: Equatable, Sendable {
    public let name: String
    public let qualifikationen: [String]
    public let telefon: String?

    public init(name: String, qualifikationen: [String] = [], telefon: String? = nil) {
        self.name = name
        self.qualifikationen = qualifikationen
        self.telefon = telefon
    }

    /// Prüft wie der Server, Feld für Feld in dessen Reihenfolge (Name, Qualifikationen, Telefon):
    /// gültig ist das Profil getrimmt, doppelte Qualifikationen einmal (erstes Auftreten), leeres
    /// Telefon `nil`; sonst das erste abgewiesene Feld mit dem Satz des Servers.
    public func pruefe() -> Profilpruefung {
        let name = trimLikeServer(self.name)
        if let satz = checkText(name, feld: "Der Name", max: Profilgrenzen.nameMax) {
            return .fehler(feld: .name, text: satz)
        }

        // Gezählt wird vor dem Zusammenfassen, wie beim Server.
        if qualifikationen.count > Profilgrenzen.qualifikationenMax {
            return .fehler(
                feld: .qualifikationen,
                text: "Höchstens \(Profilgrenzen.qualifikationenMax) Qualifikationen")
        }
        var labels: [String] = []
        var gesehen: Set<[Unicode.Scalar]> = []
        for q in qualifikationen {
            let label = trimLikeServer(q)
            if let satz = checkText(label, feld: "Eine Qualifikation", max: Profilgrenzen.qualifikationMax) {
                return .fehler(feld: .qualifikationen, text: satz)
            }
            if label.unicodeScalars.contains(Self.qualifikationenTrenner) {
                return .fehler(
                    feld: .qualifikationen, text: "Eine Qualifikation darf kein Komma enthalten")
            }
            if gesehen.insert(Array(label.unicodeScalars)).inserted { labels.append(label) }
        }

        var telefon: String?
        if let roh = self.telefon {
            let getrimmt = trimLikeServer(roh)
            if !getrimmt.isEmpty { telefon = getrimmt }
        }
        if let telefon {
            let skalare = telefon.unicodeScalars
            if skalare.count > Profilgrenzen.telefonMax {
                return .fehler(
                    feld: .telefon,
                    text: "Die Telefonnummer darf höchstens \(Profilgrenzen.telefonMax) Zeichen haben")
            }
            let ziffer: (Unicode.Scalar) -> Bool = { ("0"..."9").contains($0) }
            if !skalare.allSatisfy({ ziffer($0) || Self.telefonZeichen.contains($0) })
                || !skalare.contains(where: ziffer)
            {
                return .fehler(
                    feld: .telefon,
                    text: "Die Telefonnummer darf nur Ziffern, Leerzeichen, +, / und - enthalten")
            }
        }
        return .gueltig(Profil(name: name, qualifikationen: labels, telefon: telefon))
    }

    /// Trenner der Qualifikationen beim Server (`QUALIFIKATIONEN_TRENNER`); kein Label enthält ihn.
    private static let qualifikationenTrenner: Unicode.Scalar = ","

    /// Erlaubt im Telefon außer den Ziffern 0–9.
    private static let telefonZeichen: Set<Unicode.Scalar> = [" ", "+", "/", "-"]
}

/// Ergebnis von `Profil.pruefe()`.
public enum Profilpruefung: Equatable, Sendable {
    /// Das geprüfte Profil, so wie der Server es speichern würde.
    case gueltig(Profil)
    /// Das erste abgewiesene `feld` mit dem Satz des Servers.
    case fehler(feld: Profilfeld, text: String)
}

/// Felder des Profils mit ihren Wire-Namen (`ProfilEingabe`); der Rohwert ist der Wire-Name.
public enum Profilfeld: String, Equatable, Sendable, CaseIterable {
    case name
    case qualifikationen = "qualifications"
    case telefon = "phone"

    public var wire: String { rawValue }
}

/// Grenzen wie der Server (`crates/lifeline-fachmodule/src/helfer/anmeldung.rs`); Längen in Unicode-Skalarwerten.
public enum Profilgrenzen {
    public static let nameMax = 60
    public static let qualifikationenMax = 10
    public static let qualifikationMax = 60
    public static let telefonMax = 30
}

/// Satz für ein Pflicht-Textfeld wie `check_text` des Servers (`wert` schon getrimmt): leer, länger
/// als `max` Zeichen oder mit einem Zeichen nach `istUnzulaessig`; `nil`, wenn es passt.
private func checkText(_ wert: String, feld: String, max: Int) -> String? {
    if wert.isEmpty { return "\(feld) darf nicht leer sein" }
    if wert.unicodeScalars.count > max { return "\(feld) darf höchstens \(max) Zeichen lang sein" }
    if wert.unicodeScalars.contains(where: istUnzulaessig) {
        return "\(feld) darf keine Zeilenumbrüche, Steuer- oder unsichtbaren Zeichen enthalten"
    }
    return nil
}

/// Trimmt wie Rust `str::trim`: Leerraum nach der Unicode-Eigenschaft White_Space. Eine feste
/// Liste statt `Unicode.Scalar.Properties.isWhitespace`, damit die Unicode-Tabelle der Laufzeit
/// nichts ändert.
func trimLikeServer(_ text: String) -> String {
    let skalare = text.unicodeScalars
    var anfang = skalare.startIndex
    var ende = skalare.endIndex
    while anfang < ende, whiteSpace.contains(skalare[anfang].value) { anfang = skalare.index(after: anfang) }
    while anfang < ende {
        let davor = skalare.index(before: ende)
        guard whiteSpace.contains(skalare[davor].value) else { break }
        ende = davor
    }
    return String(skalare[anfang..<ende])
}

/// Unicode White_Space (alle Zeichen liegen in der BMP).
private let whiteSpace: Set<UInt32> = {
    var menge: Set<UInt32> = []
    menge.formUnion(0x0009...0x000D)
    menge.formUnion([0x0020, 0x0085, 0x00A0, 0x1680])
    menge.formUnion(0x2000...0x200A)
    menge.formUnion([0x2028, 0x2029, 0x202F, 0x205F, 0x3000])
    return menge
}()

/// Zeichen, die in Name und Qualifikationen nichts zu suchen haben, wie `is_unzulaessig` des
/// Servers: Steuerzeichen (Cc, Rust `char::is_control`), Formatzeichen (Cf) und die Liste des
/// Servers (Zeilen- und Absatztrenner, Variantenwähler, Füllzeichen; die Cf-Bereiche dort stehen
/// hier noch einmal, damit eine ältere Unicode-Tabelle der Laufzeit nichts durchlässt). Ein
/// einzelnes Ersatzzeichen (Cs) gibt es in einem Swift-`String` nicht; Kotlin weist es ab.
func istUnzulaessig(_ zeichen: Unicode.Scalar) -> Bool {
    switch zeichen.properties.generalCategory {
    case .control, .format: return true
    default: break
    }
    return unzulaessig.contains { $0.contains(zeichen.value) }
}

/// Die Bereiche aus `is_unzulaessig` in `crates/lifeline-fachmodule/src/helfer/anmeldung.rs`, in derselben Reihenfolge.
private let unzulaessig: [ClosedRange<UInt32>] = [
    // Formatzeichen (Cf)
    0x00AD...0x00AD,
    0x0600...0x0605,
    0x061C...0x061C,
    0x06DD...0x06DD,
    0x070F...0x070F,
    0x0890...0x0891,
    0x08E2...0x08E2,
    0x180E...0x180E,
    0x200B...0x200F,
    0x2028...0x202E,
    0x2060...0x206F,
    0xFEFF...0xFEFF,
    0xFFF9...0xFFFB,
    0x110BD...0x110BD,
    0x110CD...0x110CD,
    0x13430...0x1343F,
    0x1BCA0...0x1BCA3,
    0x1D173...0x1D17A,
    0xE0000...0xE007F,
    // Kombinierendes Graphem-Verbindungszeichen und Variantenwähler
    0x034F...0x034F,
    0x180B...0x180D,
    0x180F...0x180F,
    0xFE00...0xFE0F,
    0xE0100...0xE01EF,
    // Füllzeichen, die leer aussehen
    0x115F...0x115F,
    0x1160...0x1160,
    0x2800...0x2800,
    0x3164...0x3164,
    0xFFA0...0xFFA0,
]
