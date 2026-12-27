import XCTest

@testable import HelferKern

/// Profilprüfung (Spec Helfer-App eigenes Handy, „Die Helfer-App“, „Profil“): Grenzen und Sätze
/// wie `check_profil` in `crates/lifeline-fachmodule/src/helfer/anmeldung.rs`; die Fälle selbst stehen in
/// `helfer-profil.json`. Gegenstück `ProfilTest.kt` in `android/helferkern`.
final class ProfilTests: XCTestCase {
    func fehler(_ profil: Profil, file: StaticString = #filePath, line: UInt = #line) -> (Profilfeld, String)? {
        guard case .fehler(let feld, let text) = profil.pruefe() else {
            XCTFail("gültig", file: file, line: line)
            return nil
        }
        return (feld, text)
    }

    func testDieGrenzenSindDieDesServers() {
        XCTAssertEqual(Profilgrenzen.nameMax, 60)
        XCTAssertEqual(Profilgrenzen.qualifikationenMax, 10)
        XCTAssertEqual(Profilgrenzen.qualifikationMax, 60)
        XCTAssertEqual(Profilgrenzen.telefonMax, 30)
    }

    func testEinGueltigesProfilKommtGetrimmtUndOhneDuplikateZurueck() {
        let pruefung = Profil(
            name: " Max ", qualifikationen: [" Sanitäter ", "Sanitäter", "Gruppenführer"], telefon: "  ")
            .pruefe()
        XCTAssertEqual(
            pruefung,
            .gueltig(Profil(name: "Max", qualifikationen: ["Sanitäter", "Gruppenführer"], telefon: nil)))
    }

    func testAbgewieseneFelderTragenDenSatzDesServers() {
        func pruefe(_ profil: Profil) -> Profilpruefung { profil.pruefe() }
        XCTAssertEqual(
            pruefe(Profil(name: " ")), .fehler(feld: .name, text: "Der Name darf nicht leer sein"))
        XCTAssertEqual(
            pruefe(Profil(name: String(repeating: "ä", count: 61))),
            .fehler(feld: .name, text: "Der Name darf höchstens 60 Zeichen lang sein"))
        XCTAssertEqual(
            pruefe(Profil(name: "Max\nMuster")),
            .fehler(
                feld: .name,
                text: "Der Name darf keine Zeilenumbrüche, Steuer- oder unsichtbaren Zeichen enthalten"))
        XCTAssertEqual(
            pruefe(Profil(name: "Max", qualifikationen: (0..<11).map { "Q\($0)" })),
            .fehler(feld: .qualifikationen, text: "Höchstens 10 Qualifikationen"))
        XCTAssertEqual(
            pruefe(Profil(name: "Max", qualifikationen: [""])),
            .fehler(feld: .qualifikationen, text: "Eine Qualifikation darf nicht leer sein"))
        XCTAssertEqual(
            pruefe(Profil(name: "Max", qualifikationen: ["a,b"])),
            .fehler(feld: .qualifikationen, text: "Eine Qualifikation darf kein Komma enthalten"))
        XCTAssertEqual(
            pruefe(Profil(name: "Max", telefon: String(repeating: "1", count: 31))),
            .fehler(feld: .telefon, text: "Die Telefonnummer darf höchstens 30 Zeichen haben"))
        XCTAssertEqual(
            pruefe(Profil(name: "Max", telefon: "abc")),
            .fehler(
                feld: .telefon,
                text: "Die Telefonnummer darf nur Ziffern, Leerzeichen, +, / und - enthalten"))
    }

    func testDieFelderTragenDieWireNamen() {
        XCTAssertEqual(Profilfeld.allCases.map(\.wire), ["name", "qualifications", "phone"])
    }

    /// Jede Gruppe aus `is_unzulaessig` (Vertreter wie im Rust-Test `unzulaessige_zeichen`).
    func testUnsichtbareUndSteuerzeichenWerdenAbgewiesenWieBeimServer() throws {
        let verboten: [UInt32] = [
            0x0A, 0x0D, 0x09, 0x07, 0x7F, 0x85, 0xAD, 0x34F, 0x61C, 0x600, 0x605, 0x6DD, 0x70F, 0x890,
            0x891, 0x8E2, 0x115F, 0x1160, 0x180E, 0x200B, 0x200D, 0x200F, 0x2028, 0x2029, 0x202A,
            0x202E, 0x2060, 0x2065, 0x2066, 0x206F, 0x3164, 0xFEFF, 0xFFA0, 0xFFF9, 0xFFFB, 0x110BD,
            0x110CD, 0x13430, 0x1343F, 0x1BCA0, 0x1BCA3, 0x1D173, 0x1D17A, 0xE0001, 0xE0041, 0xE007F,
            0x180B, 0x180D, 0x180F, 0xFE00, 0xFE0F, 0xE0100, 0xE01EF, 0x2800,
        ]
        for wert in verboten {
            let zeichen = try XCTUnwrap(Unicode.Scalar(wert))
            let name = "a" + String(Character(zeichen)) + "b"
            XCTAssertEqual(fehler(Profil(name: name))?.0, .name, String(wert, radix: 16))
        }
        for erlaubt in ["Erika Müller, San-Trupp 2", "Zoë Øre 李 👍 \"O'Neil\""] {
            XCTAssertEqual(Profil(name: erlaubt).pruefe(), .gueltig(Profil(name: erlaubt)), erlaubt)
        }
    }

    /// Swift vergleicht Zeichenketten nach kanonischer Gleichheit, Rust und Kotlin nach
    /// Skalarwerten: „é“ vorzusammengesetzt und zerlegt sind für den Server zwei Qualifikationen.
    func testDuplikateZaehlenNachSkalarwertenNichtNachKanonischerGleichheit() {
        let zusammen = "\u{E9}"
        let zerlegt = "e\u{301}"
        XCTAssertEqual(zusammen, zerlegt, "Swift hält beide für gleich")
        guard case .gueltig(let profil) = Profil(name: "Max", qualifikationen: [zusammen, zerlegt]).pruefe()
        else { return XCTFail("gültig") }
        XCTAssertEqual(profil.qualifikationen.count, 2)
    }

    /// Ein Komma mit folgendem Kombinationszeichen ist in Swift ein Zeichen, nicht „,“.
    func testEinKommaMitKombinationszeichenBleibtEinKomma() {
        XCTAssertEqual(
            fehler(Profil(name: "Max", qualifikationen: [",\u{301}"]))?.0, .qualifikationen)
        XCTAssertEqual(
            fehler(Profil(name: "Max", qualifikationen: ["a,\u{301}b"]))?.1,
            "Eine Qualifikation darf kein Komma enthalten")
    }

    /// Längen zählen Skalarwerte: 60 Emoji mit Hautton (je 2 Skalare) sind zu lang, obwohl es 60 Zeichen sind.
    func testLaengenZaehlenSkalarwerte() {
        let hautton = "\u{1F44D}\u{1F3FD}"
        XCTAssertEqual(hautton.count, 1)
        XCTAssertNotNil(fehler(Profil(name: String(repeating: hautton, count: 31))))
        let passt = Profil(name: String(repeating: hautton, count: 30))
        XCTAssertEqual(passt.pruefe(), .gueltig(passt))
    }

    /// Trimmen nach Unicode White_Space wie Rust `str::trim`: U+0085 fällt weg, U+001C–U+001F nicht.
    func testTrimmenNachWhiteSpaceWieRust() {
        XCTAssertEqual(Profil(name: "\u{85}Max\u{3000}").pruefe(), .gueltig(Profil(name: "Max")))
        XCTAssertEqual(fehler(Profil(name: "\u{1C}Max"))?.0, .name, "U+001C ist ein Steuerzeichen, kein Leerraum")
    }
}
