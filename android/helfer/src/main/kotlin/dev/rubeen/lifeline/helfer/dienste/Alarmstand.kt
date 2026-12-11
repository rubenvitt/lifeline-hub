package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.helferkern.Alarme
import dev.rubeen.lifeline.helferkern.HelferAlarm
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * Offene Alarme des Geräts und der Gerätestrom, wie Dienst und Modell sie teilen (ADR-0176): nur
 * im Speicher des Prozesses, nie auf der Platte. Unabhängig von der Kopplung: ihr Ende räumt hier
 * nichts ab, sonst klingelten offene Alarme erneut.
 */
object Alarmstand {
    /** Offene Alarme vom Server, der jüngste zuerst (wie `GET me/alarms`). */
    val liste = MutableStateFlow<List<HelferAlarm>>(emptyList())

    /** Ob der Gerätestrom gerade steht. */
    val verbunden = MutableStateFlow(false)

    /** Der Gerätestrom bekam 401: Freischaltung entzogen, Schalter aus. */
    val entzogen = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Alarme, die schon eine Mitteilung bekamen, mit der zuletzt gemeldeten Stufe der Erinnerung. */
    private val stufen = mutableMapOf<Long, Int>()

    /** Was eine frisch geladene Liste bewirkt: [neu] klingeln und melden die Zustellung, [weg] verlieren ihre Mitteilung. */
    data class Uebernahme(val neu: List<HelferAlarm>, val weg: List<Long>)

    /**
     * Übernimmt eine frisch geladene Liste und merkt in einem Schritt, was klingelt
     * ([Alarme.sollMitteilen]): Dienst und Modell laden gleichzeitig, sonst klingelte derselbe
     * Alarm zweimal und meldete zweimal die Zustellung. Eine späte erste Mitteilung zählt schon
     * vergangene Stufen der Erinnerung als gemeldet.
     */
    fun uebernimm(neu: List<HelferAlarm>, jetzt: Long): Uebernahme = synchronized(this) {
        val vorher = liste.value
        liste.value = neu
        val offen = neu.filter { it.response == null }.map { it.id }.toSet()
        val weg = vorher.filter { it.response == null && it.id !in offen && it.id in stufen }.map { it.id }
        val melden = neu.filter { Alarme.sollMitteilen(it, stufen.keys) }
        for (a in melden) stufen[a.id] = Alarme.stufe(a, jetzt)
        Uebernahme(melden, weg)
    }

    /** Ein beendeter Alarm (`helfer_alarm_ende`): aus der Liste, bleibt gemeldet. */
    fun beende(alarmId: Long) = synchronized(this) {
        liste.value = liste.value.filter { it.id != alarmId }
    }

    /** Ein Alarm nach der eigenen Antwort ersetzt den alten (keine Erinnerung mehr). */
    fun ersetze(a: HelferAlarm) = synchronized(this) {
        liste.value = liste.value.map { if (it.id == a.id) a else it }
    }

    /** Fällige Erinnerungen ([Alarme.erinnerungsstufe]) an gemeldete, offene Alarme, je Stufe einmal. */
    fun erinnere(jetzt: Long): List<Pair<HelferAlarm, Int>> = synchronized(this) {
        liste.value.mapNotNull { a ->
            val gemeldet = stufen[a.id] ?: return@mapNotNull null
            val stufe = Alarme.erinnerungsstufe(a, gemeldet, jetzt) ?: return@mapNotNull null
            stufen[a.id] = stufe
            a to stufe
        }
    }

    /** Schalter aus oder Freischaltung entzogen: nichts bleibt stehen. */
    fun vergessen() = synchronized(this) {
        liste.value = emptyList()
        verbunden.value = false
        stufen.clear()
    }
}
