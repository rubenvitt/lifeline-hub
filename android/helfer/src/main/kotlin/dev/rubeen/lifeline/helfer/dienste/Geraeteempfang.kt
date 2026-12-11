package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.helferkern.Geraetestrom
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.LiveEreignis
import dev.rubeen.lifeline.helferkern.SseLeser
import dev.rubeen.lifeline.helferkern.Wiederverbindung
import dev.rubeen.lifeline.helferkern.Wire
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/** Was der Empfang der Alarme am System bewirkt (Mitteilungen, Dienstzeile); Tests setzen ein Doppel ein. */
interface Alarmziel {
    /** Mitteilung zu [a], klingelnd; [stufe] > 0 ist eine Erinnerung. `true`, wenn sie am Gerät gemeldet hat. */
    fun zeige(a: HelferAlarm, stufe: Int): Boolean

    fun zeigeProbe()

    fun entferne(alarmId: Long)

    fun verbunden(an: Boolean)

    /** 401 am Gerätestrom: Freischaltung entzogen. */
    fun entzogen()
}

/**
 * Der Gerätestrom des Helfer-Dienstes (ADR-0176): hält `GET /api/helper-devices/me/live` zur
 * Heimat offen ([strom], blockierend), lädt nach jedem Verbinden und auf jedes `helfer_alarm`
 * `GET me/alarms` (der Strom wiederholt nichts) und verbindet nach einem Abbruch mit dem Backoff
 * von [Wiederverbindung] neu. Nur 401 beendet ihn ([Geraetestrom.nachAntwort]). Ohne Context, damit
 * die Schleife ohne Dienst prüfbar ist; [OrtungsDienst] führt sie auf IO aus.
 */
class Geraeteempfang(
    private val verbindung: Verbindung,
    private val strom: (offen: () -> Unit, zeile: (String) -> Unit) -> Int,
    private val ziel: Alarmziel,
    private val warte: suspend (Long) -> Unit = { delay(it) },
    private val uhr: () -> Long = System::currentTimeMillis,
) {
    /** Läuft, bis der Strom 401 bekommt oder die Coroutine endet. */
    suspend fun laufe() {
        val folge = Wiederverbindung()
        while (currentCoroutineContext().isActive) {
            val leser = SseLeser(SseLeser.Strom.GERAET)
            val status = strom(
                {
                    ziel.verbunden(true)
                    lade()
                },
            ) { zeile ->
                folge.daten()
                when (val e = leser.zeile(zeile)) {
                    is LiveEreignis.Alarm -> lade()
                    LiveEreignis.Probe -> ziel.zeigeProbe()
                    is LiveEreignis.AlarmEnde -> {
                        Alarmstand.beende(e.alarmId)
                        ziel.entferne(e.alarmId)
                    }
                    else -> Unit
                }
            }
            ziel.verbunden(false)
            if (Geraetestrom.nachAntwort(status) == Geraetestrom.Folge.ENTZOGEN) {
                ziel.entzogen()
                return
            }
            warte(folge.abbruch())
        }
    }

    /** Lädt; ein Laden, das eine Antwort oder ein Ende überholt hat, einmal noch. */
    private fun lade() {
        repeat(2) {
            val lauf = Alarmstand.beginneLauf()
            val r = verbindung.alarme()
            val liste = (if (r.isErfolg) Wire.alarme(r.text) else null) ?: return
            if (!uebernimm(verbindung, liste, ziel, uhr(), lauf)) return
        }
    }

    companion object {
        /**
         * Eine frisch geladene Liste (vom Dienst oder vom Modell): neue Alarme klingeln und melden
         * die Zustellung, beantwortete und verschwundene verlieren ihre Mitteilung. [lauf] aus
         * [Alarmstand.beginneLauf] vor dem GET. Blockiert; `true`, wenn die Liste verworfen wurde und
         * neu zu laden ist.
         */
        fun uebernimm(v: Verbindung, liste: List<HelferAlarm>, ziel: Alarmziel, jetzt: Long, lauf: Long): Boolean {
            val u = Alarmstand.uebernimm(liste, jetzt, lauf)
            // Ein verworfener Lauf (vielleicht noch zur alten Heimat) sendet keine Zustellungen.
            if (u.verworfen) return u.nachladen
            u.weg.forEach(ziel::entferne)
            for (a in u.neu) if (ziel.zeige(a, 0)) Alarmstand.zustellen(a.id)
            // Zugestellt heißt: es hat am Gerät gemeldet. Ohne Netz oder bei 5xx beim nächsten Laden noch einmal.
            for (id in Alarmstand.nimmZustellungen()) {
                val r = v.zugestellt(id)
                if (r.status == 0 || r.status >= 500) Alarmstand.zustellen(id)
            }
            return u.nachladen
        }

        /** Fällige Erinnerungen zeigen; der Dienst ruft es alle 15 s. */
        fun erinnere(ziel: Alarmziel, jetzt: Long) {
            for ((a, stufe) in Alarmstand.erinnere(jetzt)) ziel.zeige(a, stufe)
        }
    }
}
