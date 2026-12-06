package dev.rubeen.lifeline.helfer

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.rubeen.lifeline.helfer.dienste.Ablagestand
import dev.rubeen.lifeline.helfer.dienste.Sichtungsdienste
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.NeueId
import dev.rubeen.lifeline.helferkern.Sichtungsergebnis
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungslage
import dev.rubeen.lifeline.helferkern.Sichtungsziel
import dev.rubeen.lifeline.helferkern.Testzustand
import java.time.Instant
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Sichtung am Handy (LLH-2446, Entwurf LLH-2443 E1–E7, E17; Gegenstück zu `SichtungsModell.swift`
 * aus LLH-2445): führt nur aus, was der Kern ([Sichtungslage]) entscheidet, und hält die Seiten offen.
 * Ohne Server, ohne Einsatz und ohne Einrichtung; alles liegt verschlüsselt in der Ablage
 * ([Sichtungsdienste]), bis „Sichtung beenden“ oder die Frist es löscht. Ohne [dienste]
 * (Testzustand) ohne Ablage und ohne Ortung.
 */
class SichtungsModell(
    private val dienste: Sichtungsdienste?,
    private val scope: CoroutineScope,
    var jetzt: () -> Instant = Instant::now,
    private val zufall: Random = Random.Default,
) {
    /** Schritt der Seite „Patient sichten“. */
    sealed interface Schritt {
        /** PAT-Nummer scannen oder eintippen, oder „Ohne Tasche“. */
        data object Nummer : Schritt

        /** Kategorie für einen neuen Patienten; [nummer] `null` = ohne Tasche. */
        data class Kategorie(val nummer: String?) : Schritt

        /** Gespeichert; der Scanner ist für den nächsten Patienten wieder offen. */
        data class Gespeichert(val clientId: String) : Schritt
    }

    /** Welche Seite der Sichtung offen ist (eine Vollbild-Ebene über jeder Phase). */
    enum class Ansicht { UEBERSICHT, SICHTEN }

    /** Die Sichtungslage; `null`, bis zum ersten Mal gesichtet wird. */
    var lage: Sichtungslage? by mutableStateOf(null)
        private set

    /** Offene Seite der Sichtung; `null` = keine. */
    var ansicht: Ansicht? by mutableStateOf(null)
        private set

    var schritt: Schritt by mutableStateOf(Schritt.Nummer)

    /** Zählt jede gelesene Nummer: der Scanner beginnt danach neu (er liest je Lauf einen Code). */
    var scanRunde by mutableIntStateOf(0)
        private set

    /** Patient, der in der Übersicht offen ist. */
    var offenerPatient: String? by mutableStateOf(null)

    /** Patient, für den die Kategoriewahl der Nachsichtung offen ist. */
    var nachsichtenFuer: String? by mutableStateOf(null)

    var beendenFragen by mutableStateOf(false)

    var meldung: String? by mutableStateOf(null)

    /** Name „gesichtet von“: das Profil am eigenen Handy, am geteilten Gerät keiner. */
    var verfasser: () -> String? = { null }

    /**
     * Die Ablage liegt da, ließ sich aber nicht lesen (Keystore nicht bereit): bis sie gelesen ist,
     * schreibt nichts darüber.
     */
    private var ablageGesperrt = false

    init {
        laden()
    }

    /** Es gibt gesichtete Patienten (Karte auf Zuhause). */
    val hatPatienten: Boolean get() = lage?.patienten?.isNotEmpty() == true

    /** Nummer der nächsten Person ohne Tasche, für den Knopf „Ohne Tasche“. */
    val naechsteVorlaeufigeNummer: String get() = lage?.naechsteVorlaeufigeNummer.orEmpty()

    /** Liest die Ablage, solange noch keine Lage im Speicher ist. */
    fun laden() {
        val dienste = dienste ?: return
        if (lage != null) return
        when (val stand = dienste.lesen()) {
            Ablagestand.Leer -> ablageGesperrt = false
            is Ablagestand.Lage -> {
                ablageGesperrt = false
                lage = stand.lage
            }
            Ablagestand.Gesperrt -> ablageGesperrt = true
        }
    }

    // Seiten

    fun oeffnen() {
        meldung = null
        ansicht = Ansicht.UEBERSICHT
    }

    fun schliessen() {
        meldung = null
        offenerPatient = null
        nachsichtenFuer = null
        ansicht = null
    }

    /** „Fertig“ auf „Patient sichten“: zur Übersicht, ohne Patienten zurück. */
    fun sichtenFertig() {
        meldung = null
        ansicht = if (hatPatienten) Ansicht.UEBERSICHT else null
    }

    /** „Patient sichten“: Scanner und Eingabe für die PAT-Nummer. */
    fun sichtenStarten() {
        meldung = null
        schritt = Schritt.Nummer
        laden()
        if (lage == null) lage = Sichtungslage.neu(Sichtungslage.zufallsKuerzel(zufall), jetzt())
        offenerPatient = null
        ansicht = Ansicht.SICHTEN
    }

    /**
     * Zurück-Taste: Nachsichtung → Patient → Übersicht → zu; auf „Patient sichten“ von der
     * Kategorie zur Nummer, sonst wie „Fertig“. `false`, wenn nichts offen ist.
     */
    fun zurueck(): Boolean {
        when {
            ansicht == null -> return false
            nachsichtenFuer != null -> nachsichtenFuer = null
            ansicht == Ansicht.SICHTEN && schritt is Schritt.Kategorie -> schritt = Schritt.Nummer
            ansicht == Ansicht.SICHTEN -> sichtenFertig()
            offenerPatient != null -> offenerPatient = null
            else -> schliessen()
        }
        return true
    }

    /**
     * Gescannt oder eingetippt: neuer Patient → Kategorie; bekannte Nummer → der Patient zur
     * Nachsichtung; sonst ein Hinweis.
     */
    fun nummer(text: String) {
        scanRunde += 1
        val lage = lage ?: return
        when (val ziel = lage.ziel(text)) {
            is Sichtungsziel.Neu -> {
                meldung = null
                schritt = Schritt.Kategorie(ziel.nummer)
            }
            is Sichtungsziel.Vorhanden -> {
                meldung = null
                offenerPatient = ziel.clientId
                ansicht = Ansicht.UEBERSICHT
            }
            Sichtungsziel.Ungueltig -> meldung = Anzeige.NUMMER_UNGUELTIG
        }
    }

    fun ohneTasche() {
        meldung = null
        schritt = Schritt.Kategorie(null)
    }

    /** Tipp auf eine Fläche: speichert sofort (E2), der Fundort kommt nach, sobald gemessen. */
    fun erfasse(kategorie: Sichtungskategorie?) {
        val nummer = (schritt as? Schritt.Kategorie)?.nummer
        if (schritt !is Schritt.Kategorie) return
        val alt = lage ?: return
        val aenderung = alt.erfasse(nummer, kategorie, jetzt(), von = verfasser())
        when (val ergebnis = aenderung.ergebnis) {
            is Sichtungsergebnis.Abgewiesen -> meldung = Anzeige.meldungSichtung(ergebnis.fehler)
            is Sichtungsergebnis.Ok -> {
                lage = aenderung.lage
                speichern()
                schritt = Schritt.Gespeichert(ergebnis.clientId)
                messeFundort(ergebnis.clientId)
            }
        }
    }

    fun nachsichten(clientId: String, kategorie: Sichtungskategorie) {
        val alt = lage ?: return
        val aenderung = alt.nachsichten(clientId, kategorie, jetzt())
        when (val ergebnis = aenderung.ergebnis) {
            is Sichtungsergebnis.Abgewiesen -> meldung = Anzeige.meldungSichtung(ergebnis.fehler)
            is Sichtungsergebnis.Ok -> {
                lage = aenderung.lage
                speichern()
            }
        }
        nachsichtenFuer = null
    }

    fun notiz(clientId: String, text: String) {
        val alt = lage ?: return
        val neu = alt.setzeNotiz(clientId, text, jetzt()).lage
        if (neu == alt) return
        lage = neu
        speichern()
    }

    /** „Sichtung beenden“ nach der Rückfrage (E6): alles vom Handy. */
    fun beenden() {
        dienste?.loeschen()
        ablageGesperrt = false
        lage = null
        offenerPatient = null
        nachsichtenFuer = null
        beendenFragen = false
        meldung = null
        ansicht = null
    }

    /**
     * Bei jeder Rückkehr in den Vordergrund: nach der Frist ohne Zutun löschen. Verbunden mit einem
     * Einsatz gilt das erst nach der vollen Quittung des Hubs (LLH-2447).
     */
    fun pruefeFrist() {
        laden()
        val lage = lage ?: return
        if (lage.patienten.isNotEmpty() && lage.isAbgelaufen(jetzt())) beenden()
    }

    // Intern

    private fun speichern() {
        val dienste = dienste ?: return
        val lage = lage ?: return
        if (ablageGesperrt) {
            // Erst lesen: ist die alte Ablage jetzt lesbar, gilt sie, und diese Änderung wartet.
            when (val stand = dienste.lesen()) {
                Ablagestand.Gesperrt -> {
                    meldung = Anzeige.SICHTUNG_NICHT_GESPEICHERT
                    return
                }
                is Ablagestand.Lage -> {
                    ablageGesperrt = false
                    this.lage = stand.lage
                    meldung = Anzeige.SICHTUNG_NICHT_GESPEICHERT
                    return
                }
                Ablagestand.Leer -> ablageGesperrt = false
            }
        }
        if (!dienste.speichern(lage)) meldung = Anzeige.SICHTUNG_NICHT_GESPEICHERT
    }

    private fun messeFundort(clientId: String) {
        val dienste = dienste ?: return
        scope.launch {
            val ort = dienste.messeFundort() ?: return@launch
            val alt = lage ?: return@launch
            val neu = alt.setzeFundort(clientId, ort)
            if (neu == alt) return@launch
            lage = neu
            speichern()
        }
    }

    // Testzustand

    /** Beispiel-Sichtungslage wie im Canvas der Bildschirme und in iOS (Nummern erfunden). */
    fun zeige(testzustand: Testzustand) {
        val ende = Instant.now()
        val start = ende.minusSeconds(19 * 60)
        fun um(minuten: Double): Instant = start.plusMillis((minuten * 60_000).toLong())
        var zaehler = 0
        val id = NeueId { "beispiel-${++zaehler}" }
        val ort = Fundort(52.3712, 9.7361, 6.0)
        val von = "J. Muster"
        var l = Sichtungslage.neu("S7", start)
        l = l.erfasse(null, Sichtungskategorie.SK3, um(0.0), von = von, neueId = id).lage
        l = l.erfasse("12345678", Sichtungskategorie.SK2, um(0.5), ort, von, id).lage
        l = l.erfasse("12345655", Sichtungskategorie.UNVERLETZT, um(2.0), von = von, neueId = id).lage
        l = l.erfasse("12345671", Sichtungskategorie.TOT, um(4.0), von = von, neueId = id).lage
        l = l.erfasse("12345688", Sichtungskategorie.SK3, um(6.0), von = von, neueId = id).lage
        l = l.erfasse("12345699", Sichtungskategorie.SK3, um(8.0), von = von, neueId = id).lage
        l = l.erfasse(null, Sichtungskategorie.SK2, um(10.0), von = von, neueId = id).lage
        l = l.erfasse("12345702", Sichtungskategorie.SK2, um(16.0), von = von, neueId = id).lage
        val haupt = l.patientZuNummer("12345678")?.clientId.orEmpty()
        l = l.setzeNotiz(haupt, "eingeklemmt, Beckenschmerz", um(1.0)).lage
        l = l.nachsichten(haupt, Sichtungskategorie.SK1, um(19.0), id).lage
        lage = l
        jetzt = { ende }
        when (testzustand) {
            Testzustand.SICHTEN_NUMMER -> {
                ansicht = Ansicht.SICHTEN
                schritt = Schritt.Nummer
            }
            Testzustand.SICHTEN_KATEGORIE -> {
                ansicht = Ansicht.SICHTEN
                schritt = Schritt.Kategorie("12345710")
            }
            Testzustand.SICHTEN_GESPEICHERT -> {
                ansicht = Ansicht.SICHTEN
                schritt = Schritt.Gespeichert(haupt)
            }
            Testzustand.SICHTUNG_UEBERSICHT -> ansicht = Ansicht.UEBERSICHT
            Testzustand.SICHTUNG_PATIENT -> {
                ansicht = Ansicht.UEBERSICHT
                offenerPatient = haupt
            }
            Testzustand.SICHTUNG_BEENDEN -> {
                ansicht = Ansicht.UEBERSICHT
                beendenFragen = true
            }
            else -> Unit
        }
    }

    companion object {
        /** Die Testzustände der Sichtung (LLH-2446). */
        val TESTZUSTAENDE = setOf(
            Testzustand.SICHTUNG_ZUHAUSE,
            Testzustand.SICHTEN_NUMMER,
            Testzustand.SICHTEN_KATEGORIE,
            Testzustand.SICHTEN_GESPEICHERT,
            Testzustand.SICHTUNG_UEBERSICHT,
            Testzustand.SICHTUNG_PATIENT,
            Testzustand.SICHTUNG_BEENDEN,
        )
    }
}
