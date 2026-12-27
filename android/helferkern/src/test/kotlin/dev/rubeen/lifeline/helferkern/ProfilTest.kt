package dev.rubeen.lifeline.helferkern

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

/**
 * Profilprüfung (Spec Helfer-App eigenes Handy, „Die Helfer-App“, „Profil“): Grenzen und Sätze wie
 * `check_profil` in `crates/lifeline-fachmodule/src/helfer/anmeldung.rs`; die Fälle selbst stehen in `helfer-profil.json`.
 */
class ProfilTest {
    private fun fehler(profil: Profil): Profilpruefung.Fehler = assertIs(profil.pruefe())

    @Test
    fun `die Grenzen sind die des Servers`() {
        assertEquals(60, Profilgrenzen.NAME_MAX)
        assertEquals(10, Profilgrenzen.QUALIFIKATIONEN_MAX)
        assertEquals(60, Profilgrenzen.QUALIFIKATION_MAX)
        assertEquals(30, Profilgrenzen.TELEFON_MAX)
    }

    @Test
    fun `ein gueltiges Profil kommt getrimmt und ohne Duplikate zurueck`() {
        val gueltig = assertIs<Profilpruefung.Gueltig>(
            Profil(" Max ", listOf(" Sanitäter ", "Sanitäter", "Gruppenführer"), "  ").pruefe(),
        )
        assertEquals(Profil("Max", listOf("Sanitäter", "Gruppenführer"), null), gueltig.profil)
    }

    @Test
    fun `abgewiesene Felder tragen den Satz des Servers`() {
        assertEquals(
            Profilpruefung.Fehler(Profilfeld.NAME, "Der Name darf nicht leer sein"),
            fehler(Profil(" ", emptyList(), null)),
        )
        assertEquals(
            Profilpruefung.Fehler(Profilfeld.NAME, "Der Name darf höchstens 60 Zeichen lang sein"),
            fehler(Profil("ä".repeat(61), emptyList(), null)),
        )
        assertEquals(
            Profilpruefung.Fehler(
                Profilfeld.NAME,
                "Der Name darf keine Zeilenumbrüche, Steuer- oder unsichtbaren Zeichen enthalten",
            ),
            fehler(Profil("Max\nMuster", emptyList(), null)),
        )
        assertEquals(
            Profilpruefung.Fehler(Profilfeld.QUALIFIKATIONEN, "Höchstens 10 Qualifikationen"),
            fehler(Profil("Max", List(11) { "Q$it" }, null)),
        )
        assertEquals(
            Profilpruefung.Fehler(Profilfeld.QUALIFIKATIONEN, "Eine Qualifikation darf nicht leer sein"),
            fehler(Profil("Max", listOf(""), null)),
        )
        assertEquals(
            Profilpruefung.Fehler(Profilfeld.QUALIFIKATIONEN, "Eine Qualifikation darf kein Komma enthalten"),
            fehler(Profil("Max", listOf("a,b"), null)),
        )
        assertEquals(
            Profilpruefung.Fehler(Profilfeld.TELEFON, "Die Telefonnummer darf höchstens 30 Zeichen haben"),
            fehler(Profil("Max", emptyList(), "1".repeat(31))),
        )
        assertEquals(
            Profilpruefung.Fehler(
                Profilfeld.TELEFON,
                "Die Telefonnummer darf nur Ziffern, Leerzeichen, +, / und - enthalten",
            ),
            fehler(Profil("Max", emptyList(), "abc")),
        )
    }

    @Test
    fun `die Felder tragen die Wire-Namen`() {
        assertEquals(listOf("name", "qualifications", "phone"), Profilfeld.entries.map { it.wire })
    }

    @Test
    fun `die Profilsendung traegt die Felder des Profils`() {
        assertEquals(
            Profilsendung("Max", listOf("Sanitäter"), "0151 23"),
            Profilsendung.from(Profil("Max", listOf("Sanitäter"), "0151 23")),
        )
    }

    /**
     * Jede Gruppe aus `is_unzulaessig` (Vertreter wie im Rust-Test `unzulaessige_zeichen`), dazu
     * ein einzelnes Ersatzzeichen (UTF-16), das als JSON nie gültig beim Server ankäme.
     */
    @Test
    fun `unsichtbare und Steuerzeichen werden abgewiesen wie beim Server`() {
        val verboten = intArrayOf(
            0x0A, 0x0D, 0x09, 0x07, 0x7F, 0x85, 0xAD, 0x34F, 0x61C, 0x600, 0x605, 0x6DD, 0x70F, 0x890,
            0x891, 0x8E2, 0x115F, 0x1160, 0x180E, 0x200B, 0x200D, 0x200F, 0x2028, 0x2029, 0x202A,
            0x202E, 0x2060, 0x2065, 0x2066, 0x206F, 0x3164, 0xFEFF, 0xFFA0, 0xFFF9, 0xFFFB, 0x110BD,
            0x110CD, 0x13430, 0x1343F, 0x1BCA0, 0x1BCA3, 0x1D173, 0x1D17A, 0xE0001, 0xE0041, 0xE007F,
            0x180B, 0x180D, 0x180F, 0xFE00, 0xFE0F, 0xE0100, 0xE01EF, 0x2800,
        )
        for (zeichen in verboten) {
            val name = "a" + String(Character.toChars(zeichen)) + "b"
            assertEquals(Profilfeld.NAME, fehler(Profil(name, emptyList(), null)).feld, "U+%04X".format(zeichen))
        }
        assertEquals(Profilfeld.NAME, fehler(Profil("a\uD800b", emptyList(), null)).feld, "einzelnes Ersatzzeichen")
        for (erlaubt in listOf("Erika Müller, San-Trupp 2", "Zoë Øre 李 👍 \"O'Neil\"")) {
            assertIs<Profilpruefung.Gueltig>(Profil(erlaubt, emptyList(), null).pruefe(), erlaubt)
        }
    }
}
