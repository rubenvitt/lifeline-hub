package dev.rubeen.lifeline.kern

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Ein Recht, das eine Seite je Server freigegeben bekommen muss (LLH-2207, HUEL-03): Kamera und
 * Standort; `MITTEILUNGEN` braucht nur die iOS-Hülle (Push-Anmeldung), es steht hier für die
 * gemeinsamen Fälle. Der Rohwert steht in `server.json` und in `src-tauri/faelle/freigaben.json`.
 */
@Serializable
enum class Recht(val frage: String) {
    @SerialName("kamera")
    KAMERA("Kamera nutzen?"),

    @SerialName("standort")
    STANDORT("Standort nutzen?"),

    @SerialName("mitteilungen")
    MITTEILUNGEN("Mitteilungen senden?"),
}

/** Die Entscheidung am Serverlisten-Eintrag; fehlt sie, ist das Recht offen. */
@Serializable
enum class FreigabeZustand {
    @SerialName("erlaubt")
    ERLAUBT,

    @SerialName("abgelehnt")
    ABGELEHNT,
}

/** Was die Hülle mit der Anfrage einer Seite tut, bevor sie nach dem Systemrecht der App fragt. */
@Serializable
enum class FreigabeErgebnis {
    @SerialName("erlaubt")
    ERLAUBT,

    /** Erlaubt, und die Hülle hält die Freigabe am Eintrag fest (einziger Server). */
    @SerialName("erlaubt_festhalten")
    ERLAUBT_FESTHALTEN,

    @SerialName("abgelehnt")
    ABGELEHNT,

    /** Die Hülle fragt die Person ([Recht.frage], Knöpfe [Serverfreigabe.ERLAUBEN] und [Serverfreigabe.NICHT_ERLAUBEN]). */
    @SerialName("fragen")
    FRAGEN,
}

/**
 * Die Regel der Freigaben je Server (Hybrid): solange die Liste nur einen Server hat, gilt er als
 * freigegeben, und die Freigabe bleibt am Eintrag, wenn ein zweiter dazukommt; jeder weitere Server
 * fragt einmal je Recht. Gemeinsame Fälle mit `ios/LifelineKern`: `freigaben.json`.
 */
object Serverfreigabe {
    const val ERLAUBEN = "Erlauben"
    const val NICHT_ERLAUBEN = "Nicht erlauben"

    fun freigabe(zustand: FreigabeZustand?, anzahlServer: Int): FreigabeErgebnis =
        when (zustand) {
            FreigabeZustand.ERLAUBT -> FreigabeErgebnis.ERLAUBT
            FreigabeZustand.ABGELEHNT -> FreigabeErgebnis.ABGELEHNT
            null -> if (anzahlServer == 1) FreigabeErgebnis.ERLAUBT_FESTHALTEN else FreigabeErgebnis.FRAGEN
        }
}


/**
 * Die Rückfrage, ob der Server [server] (Id des Eintrags) [recht] nutzen darf: Titel ist sein
 * Name, darunter nur die Frage ([Recht.frage]), Knöpfe [Serverfreigabe.ERLAUBEN] und
 * [Serverfreigabe.NICHT_ERLAUBEN]. Kein Erklärsatz.
 */
data class Freigabefrage(val server: String, val titel: String, val recht: Recht) {
    val frage: String get() = recht.frage
}
