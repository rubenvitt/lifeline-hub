package dev.rubeen.lifeline.helferkern

import dev.rubeen.lifeline.kern.Updatestand

/**
 * Hinweis der Android-Helfer-App auf ein Update (LLH-2373, ADR-0150). Den Updater teilt sie mit der
 * Lifeline-App (`android/aktualisierung`); von selbst installiert er nur ohne Kopplung, sonst
 * entscheidet die Person über diesen Hinweis. Die iPhone-App aktualisiert sich über TestFlight und
 * hat ihn nicht.
 */
object Aktualisierung {
    enum class Aktion {
        /** Das geprüfte Update dem System übergeben. */
        INSTALLIEREN,

        /** Systemeinstellung „Unbekannte Apps installieren“ öffnen. */
        ERLAUBEN,

        /** Sperre des Geräts vergessen und neu prüfen (`Updater.pruefen(erzwingen = true)`). */
        ERNEUT_PRUEFEN,
    }

    data class Hinweis(val titel: String, val folge: String?, val knopf: String, val aktion: Aktion)

    const val TITEL = "Neue Version bereit"

    /** Folgesatz vor dem Installieren mit Kopplung: Ortung und Empfang enden mit dem Prozess. */
    const val FOLGE_ORTUNG = "Die Ortung stoppt beim Installieren."
    const val TITEL_BLOCKIERT = "Installation blockiert"
    const val FOLGE_BLOCKIERT = "Das Gerät sperrt Updates aus dieser Quelle."

    /** Hinweis zum [stand] des Updaters; `null`, wenn die Person nichts tun kann. */
    fun hinweis(stand: Updatestand, gekoppelt: Boolean): Hinweis? = when (stand) {
        Updatestand.BEREIT -> Hinweis(TITEL, FOLGE_ORTUNG.takeIf { gekoppelt }, "Installieren", Aktion.INSTALLIEREN)
        Updatestand.ERLAUBNIS_FEHLT -> Hinweis(TITEL, FOLGE_ORTUNG.takeIf { gekoppelt }, "Installation erlauben", Aktion.ERLAUBEN)
        Updatestand.BLOCKIERT -> Hinweis(TITEL_BLOCKIERT, FOLGE_BLOCKIERT, "Erneut versuchen", Aktion.ERNEUT_PRUEFEN)
        Updatestand.KEINS, Updatestand.LAEDT, Updatestand.INSTALLIERT_GLEICH, Updatestand.FEHLER -> null
    }

    /** Fußzeile auf „Start“: Version und Build der App. */
    fun version(name: String, code: Int): String = "Version $name · Build $code"
}
