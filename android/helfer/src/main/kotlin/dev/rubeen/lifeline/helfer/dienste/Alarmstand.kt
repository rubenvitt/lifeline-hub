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

    /** Gestartete `GET me/alarms` (Dienst und Modell zusammen), je [beginneLauf] eins mehr. */
    private var laeufe = 0L

    /** Lauf, aus dem die jetzige [liste] kam; ein älterer Lauf kommt zu spät. */
    private var listenLauf = 0L

    /** Läufe bis hierher begannen vor einer Antwort, einem Ende oder dem Vergessen und gelten nicht. */
    private var sperre = 0L

    /** Beendete Alarme: kommen aus keinem Laden wieder. */
    private val beendet = mutableSetOf<Long>()

    /** Alarme, deren `delivered` der Server noch nicht bekam (nur im Speicher). */
    private val zustellungen = mutableSetOf<Long>()

    /** Eigene Antworten: ein Laden setzt sie nie auf `null` zurück. */
    private val antworten = mutableMapOf<Long, HelferAlarm>()

    /**
     * Was eine frisch geladene Liste bewirkt: [neu] klingeln und melden die Zustellung, [weg] verlieren
     * ihre Mitteilung. [nachladen]: verworfen, weil inzwischen geantwortet oder beendet wurde; ein
     * neuer Alarm darin ginge sonst verloren.
     */
    data class Uebernahme(
        val neu: List<HelferAlarm>,
        val weg: List<Long>,
        val nachladen: Boolean = false,
        val verworfen: Boolean = false,
    )

    /** Vor jedem `GET me/alarms`: die Nummer des Laufs für [uebernimm]. */
    fun beginneLauf(): Long = synchronized(this) { ++laeufe }

    fun laeufe(): Long = synchronized(this) { laeufe }

    /** Die Liste mit dem Lauf, aus dem sie kam, in einem Schritt gelesen. */
    fun stand(): Pair<Long, List<HelferAlarm>> = synchronized(this) { listenLauf to liste.value }

    fun istBeendet(alarmId: Long): Boolean = synchronized(this) { alarmId in beendet }

    /**
     * Übernimmt die Liste aus [lauf] und merkt in einem Schritt, was klingelt
     * ([Alarme.sollMitteilen]): Dienst und Modell laden gleichzeitig, sonst klingelte derselbe
     * Alarm zweimal und meldete zweimal die Zustellung. Ein Lauf, der vor einem schon übernommenen,
     * einer Antwort, einem Ende oder dem Vergessen begann, gilt nicht. Eine späte erste Mitteilung
     * zählt schon vergangene Stufen der Erinnerung als gemeldet.
     */
    fun uebernimm(geladen: List<HelferAlarm>, jetzt: Long, lauf: Long): Uebernahme = synchronized(this) {
        if (lauf <= listenLauf || lauf <= sperre) return Uebernahme(emptyList(), emptyList(), nachladen = lauf > listenLauf, verworfen = true)
        listenLauf = lauf
        val vorher = liste.value
        val neu = geladen
            .filter { it.id !in beendet }
            .map { a -> antworten[a.id]?.takeIf { a.response == null }?.let { a.copy(response = it.response, minutes = it.minutes) } ?: a }
        liste.value = neu
        // Wer nicht mehr in der Liste steht, braucht keine Zustellung mehr.
        zustellungen.retainAll(neu.map { it.id }.toSet())
        val offen = neu.filter { it.response == null }.map { it.id }.toSet()
        val weg = vorher.filter { it.response == null && it.id !in offen && it.id in stufen }.map { it.id }
        val melden = neu.filter { Alarme.sollMitteilen(it, stufen.keys) }
        for (a in melden) stufen[a.id] = Alarme.stufe(a, jetzt)
        Uebernahme(melden, weg)
    }

    /** Merkt eine Zustellung für das nächste [nimmZustellungen]. */
    fun zustellen(alarmId: Long) = synchronized(this) {
        if (alarmId !in beendet) zustellungen += alarmId
    }

    /** Die offenen Zustellungen, nur einmal (Dienst und Modell senden nicht beide). */
    fun nimmZustellungen(): List<Long> = synchronized(this) {
        zustellungen.toList().also { zustellungen.clear() }
    }

    /** Ein beendeter Alarm (`helfer_alarm_ende`, 404/409 auf die Antwort): aus der Liste, bleibt gemeldet. */
    fun beende(alarmId: Long) = synchronized(this) {
        sperre = laeufe
        beendet += alarmId
        zustellungen -= alarmId
        liste.value = liste.value.filter { it.id != alarmId }
    }

    /** Ein Alarm nach der eigenen Antwort ersetzt den alten (keine Erinnerung mehr). */
    fun ersetze(a: HelferAlarm) = synchronized(this) {
        sperre = laeufe
        antworten[a.id] = a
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
        // Ein Laden, das noch unterwegs ist, gilt nicht und wird nicht nachgeholt.
        sperre = laeufe
        listenLauf = laeufe
        beendet.clear()
        antworten.clear()
        zustellungen.clear()
        liste.value = emptyList()
        verbunden.value = false
        stufen.clear()
    }
}
