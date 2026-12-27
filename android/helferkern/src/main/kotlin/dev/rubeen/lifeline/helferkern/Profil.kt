package dev.rubeen.lifeline.helferkern

/**
 * Profil der Kraft (Spec Helfer-App eigenes Handy, „Begriffe“ und „Ablauf: eigenes Handy“,
 * Schritt 3): liegt nur auf dem Handy und geht mit jeder Anmeldung an die Einsatzleitung.
 * [pruefe] prüft wie der Server (`check_profil` in `crates/lifeline-fachmodule/src/helfer/anmeldung.rs`; gemeinsame Fälle
 * `src-tauri/faelle/helfer-profil.json`).
 */
data class Profil(val name: String, val qualifikationen: List<String> = emptyList(), val telefon: String? = null) {
    /**
     * Prüft wie der Server, Feld für Feld in dessen Reihenfolge (Name, Qualifikationen, Telefon):
     * gültig ist das Profil getrimmt, doppelte Qualifikationen einmal (erstes Auftreten), leeres
     * Telefon `null`; sonst das erste abgewiesene Feld mit dem Satz des Servers.
     */
    fun pruefe(): Profilpruefung {
        val name = trimLikeServer(name)
        checkText(name, "Der Name", Profilgrenzen.NAME_MAX)?.let { return Profilpruefung.Fehler(Profilfeld.NAME, it) }

        // Gezählt wird vor dem Zusammenfassen, wie beim Server.
        if (qualifikationen.size > Profilgrenzen.QUALIFIKATIONEN_MAX) {
            return Profilpruefung.Fehler(
                Profilfeld.QUALIFIKATIONEN,
                "Höchstens ${Profilgrenzen.QUALIFIKATIONEN_MAX} Qualifikationen",
            )
        }
        val labels = mutableListOf<String>()
        for (q in qualifikationen) {
            val label = trimLikeServer(q)
            checkText(label, "Eine Qualifikation", Profilgrenzen.QUALIFIKATION_MAX)?.let {
                return Profilpruefung.Fehler(Profilfeld.QUALIFIKATIONEN, it)
            }
            if (QUALIFIKATIONEN_TRENNER in label) {
                return Profilpruefung.Fehler(Profilfeld.QUALIFIKATIONEN, "Eine Qualifikation darf kein Komma enthalten")
            }
            if (label !in labels) labels += label
        }

        val telefon = telefon?.let(::trimLikeServer)?.takeIf { it.isNotEmpty() }
        if (telefon != null) {
            if (charCount(telefon) > Profilgrenzen.TELEFON_MAX) {
                return Profilpruefung.Fehler(
                    Profilfeld.TELEFON,
                    "Die Telefonnummer darf höchstens ${Profilgrenzen.TELEFON_MAX} Zeichen haben",
                )
            }
            if (!telefon.all { it in '0'..'9' || it in TELEFON_ZEICHEN } || telefon.none { it in '0'..'9' }) {
                return Profilpruefung.Fehler(
                    Profilfeld.TELEFON,
                    "Die Telefonnummer darf nur Ziffern, Leerzeichen, +, / und - enthalten",
                )
            }
        }
        return Profilpruefung.Gueltig(Profil(name, labels, telefon))
    }

    private companion object {
        /** Trenner der Qualifikationen beim Server (`QUALIFIKATIONEN_TRENNER`); kein Label enthält ihn. */
        const val QUALIFIKATIONEN_TRENNER = ','

        /** Erlaubt im Telefon außer den Ziffern 0–9. */
        const val TELEFON_ZEICHEN = " +/-"
    }
}

/** Ergebnis von [Profil.pruefe]. */
sealed interface Profilpruefung {
    /** Das geprüfte Profil, so wie der Server es speichern würde. */
    data class Gueltig(val profil: Profil) : Profilpruefung

    /** Das erste abgewiesene [feld] mit dem Satz des Servers. */
    data class Fehler(val feld: Profilfeld, val text: String) : Profilpruefung
}

/** Felder des Profils mit ihren Wire-Namen (`ProfilEingabe`). */
enum class Profilfeld(val wire: String) {
    NAME("name"),
    QUALIFIKATIONEN("qualifications"),
    TELEFON("phone"),
}

/** Grenzen wie der Server (`crates/lifeline-fachmodule/src/helfer/anmeldung.rs`); Längen in Unicode-Zeichen. */
object Profilgrenzen {
    const val NAME_MAX = 60
    const val QUALIFIKATIONEN_MAX = 10
    const val QUALIFIKATION_MAX = 60
    const val TELEFON_MAX = 30
}

/**
 * Satz für ein Pflicht-Textfeld wie `check_text` des Servers ([wert] schon getrimmt): leer, länger
 * als [max] Zeichen oder mit einem Zeichen nach [isUnzulaessig]; `null`, wenn es passt.
 */
private fun checkText(wert: String, feld: String, max: Int): String? = when {
    wert.isEmpty() -> "$feld darf nicht leer sein"
    charCount(wert) > max -> "$feld darf höchstens $max Zeichen lang sein"
    wert.codePoints().anyMatch(::isUnzulaessig) ->
        "$feld darf keine Zeilenumbrüche, Steuer- oder unsichtbaren Zeichen enthalten"
    else -> null
}

/** Länge in Unicode-Zeichen wie Rust `chars().count()`, nicht in UTF-16-Einheiten. */
private fun charCount(text: String): Int = text.codePointCount(0, text.length)

/**
 * Trimmt wie Rust `str::trim`: Leerraum nach der Unicode-Eigenschaft White_Space. Kotlins `trim()`
 * nähme U+001C–U+001F mit und ließe U+0085 stehen; der Server sähe dann ein anderes Feld.
 */
internal fun trimLikeServer(text: String): String = text.trim { it.code in WHITE_SPACE }

/** Unicode White_Space (alle Zeichen liegen in der BMP). */
private val WHITE_SPACE: Set<Int> = buildSet {
    addAll(0x0009..0x000D)
    add(0x0020)
    add(0x0085)
    add(0x00A0)
    add(0x1680)
    addAll(0x2000..0x200A)
    add(0x2028)
    add(0x2029)
    add(0x202F)
    add(0x205F)
    add(0x3000)
}

/**
 * Zeichen, die in Name und Qualifikationen nichts zu suchen haben, wie `is_unzulaessig` des
 * Servers: Steuerzeichen (Cc, Rust `char::is_control`), Formatzeichen (Cf) und die Liste des
 * Servers (Zeilen- und Absatztrenner, Variantenwähler, Füllzeichen; die Cf-Bereiche dort
 * stehen hier noch einmal, damit eine ältere Unicode-Tabelle der Laufzeit nichts durchlässt).
 * Ein einzelnes Ersatzzeichen (Cs) käme nie als gültiges JSON beim Server an.
 */
internal fun isUnzulaessig(zeichen: Int): Boolean {
    val typ = Character.getType(zeichen)
    if (typ == Character.CONTROL.toInt() || typ == Character.FORMAT.toInt() || typ == Character.SURROGATE.toInt()) {
        return true
    }
    return UNZULAESSIG.any { zeichen in it }
}

/** Die Bereiche aus `is_unzulaessig` in `crates/lifeline-fachmodule/src/helfer/anmeldung.rs`, in derselben Reihenfolge. */
private val UNZULAESSIG: List<IntRange> = listOf(
    // Formatzeichen (Cf)
    0x00AD..0x00AD,
    0x0600..0x0605,
    0x061C..0x061C,
    0x06DD..0x06DD,
    0x070F..0x070F,
    0x0890..0x0891,
    0x08E2..0x08E2,
    0x180E..0x180E,
    0x200B..0x200F,
    0x2028..0x202E,
    0x2060..0x206F,
    0xFEFF..0xFEFF,
    0xFFF9..0xFFFB,
    0x110BD..0x110BD,
    0x110CD..0x110CD,
    0x13430..0x1343F,
    0x1BCA0..0x1BCA3,
    0x1D173..0x1D17A,
    0xE0000..0xE007F,
    // Kombinierendes Graphem-Verbindungszeichen und Variantenwähler
    0x034F..0x034F,
    0x180B..0x180D,
    0x180F..0x180F,
    0xFE00..0xFE0F,
    0xE0100..0xE01EF,
    // Füllzeichen, die leer aussehen
    0x115F..0x115F,
    0x1160..0x1160,
    0x2800..0x2800,
    0x3164..0x3164,
    0xFFA0..0xFFA0,
)
