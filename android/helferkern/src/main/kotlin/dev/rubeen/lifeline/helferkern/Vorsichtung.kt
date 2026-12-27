package dev.rubeen.lifeline.helferkern

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Geführte Vorsichtung (Zunder LLH-2449, Gegenstück zu `ios/HelferKern/…/Vorsichtung.swift`; Entwurf
// /mnt/project-files/LLH-2449/entwurf.md E1–E10). Die Verfahren stehen einmal in
// `crates/lifeline-fachmodule/src/helfer/vorsichtung.json`; `Vorsichtungsverfahren.kt` ist daraus erzeugt
// (`scripts/vorsichtung-nativ.mjs`). Gemeinsame Fälle: `src-tauri/faelle/helfer-vorsichtung.json`.

/** Art eines Schritts: eine Frage endet beim Ja mit einem Vorschlag, eine Maßnahme nicht. */
enum class Vorsichtungsart { FRAGE, MASSNAHME }

/**
 * Ein Schritt der Checkliste. Bei [Vorsichtungsart.FRAGE] stehen [kategorie] und [grund] (Ergebnis
 * bei Ja), bei [Vorsichtungsart.MASSNAHME] steht [massnahme].
 */
data class Vorsichtungsschritt(
    val kennung: String,
    /** Buchstabe der Karte („A“, „c“, „<C>“, „!“); leer, wo die Karte keinen hat. */
    val zeichen: String,
    val art: Vorsichtungsart,
    val frage: String,
    val merkmale: String = "",
    val kategorie: Sichtungskategorie? = null,
    val grund: String? = null,
    val massnahme: String? = null,
)

/** Ergebnis, wenn keine Frage zutrifft. */
data class Vorsichtungsergebnis(val kategorie: Sichtungskategorie, val grund: String)

/** Ein eingebautes Verfahren in einer Fassung ([kennung], z. B. `prior-2018`). */
data class Vorsichtungsverfahren(
    val kennung: String,
    val name: String,
    val fassung: String,
    val quelle: String,
    /** Vorprüfungen der Lage, einmal je Sichtungslage (E4). */
    val lage: List<String>,
    val schritte: List<Vorsichtungsschritt>,
    val sonst: Vorsichtungsergebnis,
) {
    /** Kurztext des Grundes („Atemstörung“); [GRUND_SONST] ergibt den Text des Ergebnisses ohne Treffer. */
    fun grundText(grund: String): String? =
        if (grund == GRUND_SONST) {
            sonst.grund
        } else {
            schritte.firstOrNull { it.kennung == grund && it.art == Vorsichtungsart.FRAGE }?.grund
        }

    /** Buchstabe des Schritts zum Grund, leer bei `sonst` oder ohne Buchstabe. */
    fun zeichen(grund: String): String = schritte.firstOrNull { it.kennung == grund }?.zeichen ?: ""

    companion object {
        /** Grund, wenn keine Frage zutraf (Drahtform `reason`). */
        const val GRUND_SONST = "sonst"

        /** Die eingebauten Verfahren in der Reihenfolge der Quelle. */
        val alle: List<Vorsichtungsverfahren> get() = VORSICHTUNGSVERFAHREN

        fun mit(kennung: String?): Vorsichtungsverfahren? = kennung?.let { k -> alle.firstOrNull { it.kennung == k } }

        /**
         * „PRIOR: Atemstörung · Blutung gestoppt“ für Verlauf und PDF; `null`, wenn Verfahren oder
         * Grund unbekannt sind.
         */
        fun beschreibung(v: Vorsichtung): String? {
            val verfahren = mit(v.verfahren) ?: return null
            val text = verfahren.grundText(v.grund) ?: return null
            val teil = "${verfahren.name}: $text"
            return if (v.blutungGestoppt) "$teil · ${Anzeige.BLUTUNG_GESTOPPT}" else teil
        }
    }
}

/**
 * Was an einer Sichtung mitgeschrieben wird: Fassung, Schrittkennung oder `sonst`, und ob eine
 * Blutung gestoppt wurde (Drahtform `method`, `reason`, `bleeding_controlled`).
 */
data class Vorsichtung(val verfahren: String, val grund: String, val blutungGestoppt: Boolean)

/** Vorschlag am Ende des Gangs: eine Fläche und was zu ihr geführt hat. */
data class Vorsichtungsvorschlag(val kategorie: Sichtungskategorie, val vorsichtung: Vorsichtung) {
    /** Mitschrift für die gespeicherte Fläche: nur wenn sie der Vorschlag war (E5). */
    fun vorsichtungFuer(gewaehlt: Sichtungskategorie?): Vorsichtung? = vorsichtung.takeIf { gewaehlt == kategorie }
}

/**
 * Der Gang durch die Checkliste eines Verfahrens. Die Liste endet beim ersten Ja einer Frage, eine
 * Maßnahme zeigt sich und geht mit [weiter] zur nächsten Frage (E3). Trifft nichts zu, gilt `sonst`.
 * Unveränderlich: jeder Schritt gibt den neuen Gang zurück.
 */
@ConsistentCopyVisibility
data class Vorsichtungsgang private constructor(
    val verfahren: Vorsichtungsverfahren,
    private val punkt: Punkt,
    val vorschlag: Vorsichtungsvorschlag?,
    private val stapel: List<Punkt>,
) {
    constructor(verfahren: Vorsichtungsverfahren) : this(verfahren, Punkt(0, false, false), null, emptyList())

    private data class Punkt(val index: Int, val inMassnahme: Boolean, val blutung: Boolean)

    sealed interface Stand {
        data class Frage(val schritt: Vorsichtungsschritt) : Stand
        data class Massnahme(val schritt: Vorsichtungsschritt) : Stand
        data class Vorschlag(val vorschlag: Vorsichtungsvorschlag) : Stand
    }

    val stand: Stand
        get() {
            vorschlag?.let { return Stand.Vorschlag(it) }
            val s = verfahren.schritte[punkt.index]
            return if (punkt.inMassnahme) Stand.Massnahme(s) else Stand.Frage(s)
        }

    val blutungGestoppt: Boolean get() = punkt.blutung

    /** Gibt es einen Schritt zurück; am Anfang führt „zurück“ aus dem Gang heraus. */
    val kannZurueck: Boolean get() = stapel.isNotEmpty()

    fun ja(): Vorsichtungsgang {
        if (vorschlag != null || punkt.inMassnahme) return this
        val s = verfahren.schritte[punkt.index]
        val gemerkt = stapel + punkt
        return when (s.art) {
            Vorsichtungsart.FRAGE -> copy(
                stapel = gemerkt,
                vorschlag = Vorsichtungsvorschlag(
                    s.kategorie ?: return this,
                    Vorsichtung(verfahren.kennung, s.kennung, punkt.blutung),
                ),
            )
            Vorsichtungsart.MASSNAHME -> copy(stapel = gemerkt, punkt = punkt.copy(inMassnahme = true, blutung = true))
        }
    }

    fun nein(): Vorsichtungsgang {
        if (vorschlag != null || punkt.inMassnahme) return this
        return copy(stapel = stapel + punkt, punkt = punkt.copy(index = punkt.index + 1)).amEnde()
    }

    /** Nach einer Maßnahme: weiter zur nächsten Frage. */
    fun weiter(): Vorsichtungsgang {
        if (vorschlag != null || !punkt.inMassnahme) return this
        return copy(stapel = stapel + punkt, punkt = punkt.copy(index = punkt.index + 1, inMassnahme = false)).amEnde()
    }

    /** Einen Schritt zurück; `null` am Anfang. */
    fun zurueck(): Vorsichtungsgang? {
        val vorher = stapel.lastOrNull() ?: return null
        return copy(punkt = vorher, vorschlag = null, stapel = stapel.dropLast(1))
    }

    private fun amEnde(): Vorsichtungsgang {
        if (punkt.index < verfahren.schritte.size) return this
        return copy(
            vorschlag = Vorsichtungsvorschlag(
                verfahren.sonst.kategorie,
                Vorsichtung(verfahren.kennung, Vorsichtungsverfahren.GRUND_SONST, punkt.blutung),
            ),
        )
    }
}

/**
 * Einstellung der Vorsichtung an diesem Handy (E7): eigene Wahl, „Immer geführt“ und die Vorgabe
 * der Organisation aus `GET /api/helper-devices/me` (`triage_method`).
 */
@Serializable
data class Vorsichtungseinstellung(
    /** Eigene Wahl: Kennung eines Verfahrens, [OHNE] oder `null` (noch nicht festgelegt). */
    @SerialName("method") val eigenes: String? = null,
    @SerialName("always_guided") val immerGefuehrt: Boolean = false,
    /** Vorgabe der Organisation; bleibt, bis die Heimat sie ändert. */
    @SerialName("org_method") val vorgabe: String? = null,
) {
    /** Eine Vorgabe, die dieses Handy kennt, sperrt die eigene Wahl. */
    val isGesperrt: Boolean get() = Vorsichtungsverfahren.mit(vorgabe) != null

    /** Das geltende Verfahren: Vorgabe vor eigener Wahl; `null` = ohne oder noch nicht festgelegt. */
    val verfahren: Vorsichtungsverfahren? get() = Vorsichtungsverfahren.mit(vorgabe) ?: Vorsichtungsverfahren.mit(eigenes)

    /** Ohne Vorgabe und ohne eigene Wahl fragt das erste „Geführt“ einmal nach. */
    val mussFestlegen: Boolean get() = !isGesperrt && eigenes == null

    /** Steht der Knopf „Geführt“: mit geltendem Verfahren oder solange noch nichts gewählt ist. */
    val zeigtGefuehrt: Boolean get() = verfahren != null || mussFestlegen

    /** Beginnt die erste Sichtung eines Patienten mit den Fragen (nur mit geltendem Verfahren). */
    val beginntGefuehrt: Boolean get() = immerGefuehrt && verfahren != null

    companion object {
        /** Wert der eigenen Wahl für „ohne geführte Vorsichtung“. */
        const val OHNE = "ohne"
    }
}
