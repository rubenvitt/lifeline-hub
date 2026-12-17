package dev.rubeen.lifeline.helfer

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.rubeen.lifeline.helfer.dienste.Ablagestand
import dev.rubeen.lifeline.helfer.dienste.Rueckmeldung
import dev.rubeen.lifeline.helfer.dienste.Sichtungsdienste
import dev.rubeen.lifeline.helfer.dienste.Verbindung
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.Heimatsendeziel
import dev.rubeen.lifeline.helferkern.Hubverbleib
import dev.rubeen.lifeline.helferkern.Kopplungsziel
import dev.rubeen.lifeline.helferkern.Loesegrund
import dev.rubeen.lifeline.helferkern.NeueId
import dev.rubeen.lifeline.helferkern.Quittungseingang
import dev.rubeen.lifeline.helferkern.Sendeantwort
import dev.rubeen.lifeline.helferkern.Sendeauftrag
import dev.rubeen.lifeline.helferkern.Sendefolge
import dev.rubeen.lifeline.helferkern.Sendeweg
import dev.rubeen.lifeline.helferkern.Sendeziel
import dev.rubeen.lifeline.helferkern.Sichtungsergebnis
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungslage
import dev.rubeen.lifeline.helferkern.Sichtungsziel
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.helferkern.Vorsichtungseinstellung
import dev.rubeen.lifeline.helferkern.Vorsichtungsgang
import dev.rubeen.lifeline.helferkern.Vorsichtungsverfahren
import dev.rubeen.lifeline.helferkern.Uebergabeergebnis
import dev.rubeen.lifeline.helferkern.Standantwort
import dev.rubeen.lifeline.helferkern.Standauftrag
import dev.rubeen.lifeline.helferkern.Standeingang
import dev.rubeen.lifeline.helferkern.Verbindungsstand
import dev.rubeen.lifeline.helferkern.Wiederholung
import dev.rubeen.lifeline.helferkern.Wire
import dev.rubeen.lifeline.helferkern.entscheideSendung
import dev.rubeen.lifeline.helferkern.loese
import dev.rubeen.lifeline.helferkern.nachSendung
import dev.rubeen.lifeline.helferkern.nachStand
import dev.rubeen.lifeline.helferkern.standauftrag
import dev.rubeen.lifeline.helferkern.offene
import dev.rubeen.lifeline.helferkern.sendeauftrag
import dev.rubeen.lifeline.helferkern.uebergabeergebnis
import dev.rubeen.lifeline.helferkern.verbinde
import java.time.Instant
import kotlin.random.Random
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Was „An Hub senden“ (LLH-2447) erreicht, vom [HelferModell] geliefert: die Heimat mit dem
 * Geräteschlüssel (nur freigeschaltet) und die Kopplung per Einsatz-QR (nur solange sie besteht).
 */
data class Sendezugang(
    val heimat: Verbindung? = null,
    val kopplung: Kopplungszugang? = null,
    /** Die Freischaltung ist beantragt: der Weg mit dem Geräteschlüssel kommt vielleicht wieder. */
    val isHeimatWartet: Boolean = false,
    /** Eine Kopplung besteht (auch, solange ihr Einsatz noch nicht bekannt ist). */
    val isGekoppelt: Boolean = kopplung != null,
)

/** Die Kopplung mit ihrer Sitzung und ihrem Einsatz; [isBestaetigt] nicht mehr `Unbestaetigt`. */
data class Kopplungszugang(val verbindung: Verbindung, val ziel: Kopplungsziel, val isBestaetigt: Boolean)

/**
 * Sichtung am Handy (LLH-2446, Entwurf LLH-2443 E1–E7, E17; Gegenstück zu `SichtungsModell.swift`
 * aus LLH-2445): führt nur aus, was der Kern ([Sichtungslage]) entscheidet, und hält die Seiten offen.
 * Ohne Server, ohne Einsatz und ohne Einrichtung; alles liegt verschlüsselt in der Ablage
 * ([Sichtungsdienste]), bis „Sichtung beenden“ oder die Frist es löscht. Ohne [dienste]
 * (Testzustand) ohne Ablage, ohne Ortung und ohne Netz.
 *
 * „An Hub senden“ (LLH-2447): nach der Wahl eines Einsatzes sendet das Modell jede Änderung von
 * selbst ([LIVE_MS] danach), nur im Vordergrund und eine Sendung zur Zeit; Body, offene Patienten
 * und die Folge einer Antwort entscheidet der Kern (`SichtungSenden.kt`). [io] ist der Faden der
 * Anfragen.
 *
 * Rückkanal vom Hub (LLH-2451): verbunden holt das Modell den Stand der eigenen Patienten ab, beim
 * Öffnen der Übersicht, nach jeder quittierten Sendung und jede Minute, solange die Übersicht offen
 * ist, nur im Vordergrund (Kern: `SichtungStand.kt`).
 */
class SichtungsModell(
    private val dienste: Sichtungsdienste?,
    private val scope: CoroutineScope,
    var jetzt: () -> Instant = Instant::now,
    private val zufall: Random = Random.Default,
    private val io: CoroutineDispatcher = Dispatchers.IO,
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

    // Geführte Vorsichtung (LLH-2449)

    /** Verfahren, „Immer geführt“ und Vorgabe der Organisation; liegt in [Sichtungsdienste.vorsichtung]. */
    var vorsichtung: Vorsichtungseinstellung by mutableStateOf(dienste?.vorsichtung() ?: Vorsichtungseinstellung())
        private set

    /** Der Gang durch die Fragen des gerade gesichteten Patienten; `null` = Flächen. */
    var gang: Vorsichtungsgang? by mutableStateOf(null)
        private set

    /** Lagefragen dieses Verfahrens vor dem ersten geführten Patienten (E4). */
    var lagefragen: Vorsichtungsverfahren? by mutableStateOf(null)
        private set

    /** Seite „Vorsichtung“ aus dem Menü der Übersicht offen. */
    var isVorsichtungOffen by mutableStateOf(false)

    /** Erstes „Geführt“ ohne Verfahren: die Wahl steht an Stelle der Fragen (Standard festlegen). */
    var isFestlegen by mutableStateOf(false)
        private set

    // An Hub senden (LLH-2447)

    /** Heimat und Kopplung, wie sie gerade sind ([HelferModell]); ohne: keins von beiden. */
    var zugang: () -> Sendezugang = { Sendezugang() }

    /** Liste „An Hub senden“; `null`, solange sie nicht geladen ist. */
    var sendeziele: List<Sendeziel>? by mutableStateOf(null)
        private set

    /** Ob beim Laden eine Heimat da war (sonst sagt die leere Liste „Kein Einsatz zum Senden“). */
    var hasZieleMitHeimat by mutableStateOf(false)
        private set
    var isZieleLaden by mutableStateOf(false)
        private set

    /** Satz zu einer Liste, die sich nicht laden ließ; die alte bleibt. */
    var zieleFehler: String? by mutableStateOf(null)
        private set

    /** Die Seite „An Hub senden“ ist offen (über der Übersicht). */
    var isSendenOffen by mutableStateOf(false)
        private set

    /** Rückfrage „An … senden?“ für dieses Ziel. */
    var sendenFrage: Sendeziel? by mutableStateOf(null)

    /** Rückmeldung nach der ersten Antwort einer neuen Verbindung, bis zur nächsten Aktion. */
    var uebergabe: Uebergabeergebnis? by mutableStateOf(null)
        private set

    /** Rückfrage „Nicht mehr an … senden?“. */
    var nichtMehrSendenFragen by mutableStateOf(false)

    private val wiederholung = Wiederholung()

    /** Abstand der Nachfrage beim Hub, solange das ELW noch nicht geantwortet hat (202, LLH-2450); eigener Zähler, kein Fehler. */
    private val nachfrage = Wiederholung()

    /** Der geplante Lauf (Warten, dann Senden); eine laufende Sendung hängt nicht daran. */
    private var sendeplan: Job? = null
    private var isSendungUnterwegs = false
    private var isAbholenUnterwegs = false
    /** Während einer Sendung kam ein neuer Anlass: gleich danach noch einmal. */
    private var isNachsendenNoetig = false
    private var imVordergrund = false

    /** Die nächste quittierte Antwort ist die erste der neuen Verbindung ([uebergabe]). */
    private var isUebergabeOffen = false

    /** Die Meldung der letzten Sendung; eine quittierte nimmt sie wieder weg. */
    private var sendemeldung: String? = null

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
        uebergabe = null
        ansicht = Ansicht.UEBERSICHT
    }

    fun schliessen() {
        meldung = null
        uebergabe = null
        offenerPatient = null
        nachsichtenFuer = null
        isSendenOffen = false
        isVorsichtungOffen = false
        sendenFrage = null
        ansicht = null
        beendeGang()
    }

    /** „Fertig“ auf „Patient sichten“: zur Übersicht, ohne Patienten zurück. */
    fun sichtenFertig() {
        meldung = null
        ansicht = if (hatPatienten) Ansicht.UEBERSICHT else null
    }

    /** „Patient sichten“: Scanner und Eingabe für die PAT-Nummer. */
    fun sichtenStarten() {
        meldung = null
        uebergabe = null
        schritt = Schritt.Nummer
        beendeGang()
        laden()
        if (lage == null) lage = Sichtungslage.neu(Sichtungslage.zufallsKuerzel(zufall), jetzt())
        offenerPatient = null
        ansicht = Ansicht.SICHTEN
    }

    /**
     * Zurück-Taste: Nachsichtung (erst die Vorsichtung Schritt für Schritt) → Patient → Übersicht →
     * zu; „An Hub senden“ und „Vorsichtung“ → Übersicht; auf „Patient sichten“ wie „‹“
     * ([sichtenZurueck]), sonst wie „Fertig“. `false`, wenn nichts offen ist.
     */
    fun zurueck(): Boolean {
        when {
            ansicht == null -> return false
            ansicht == Ansicht.UEBERSICHT && isSendenOffen -> schliesseSenden()
            ansicht == Ansicht.UEBERSICHT && isVorsichtungOffen -> isVorsichtungOffen = false
            nachsichtenFuer != null -> if (!vorsichtungZurueck()) nachsichtenFuer = null
            ansicht == Ansicht.SICHTEN && schritt is Schritt.Kategorie -> sichtenZurueck()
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
                beginneErstsichtung()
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
        beginneErstsichtung()
    }

    /**
     * Tipp auf eine Fläche: speichert sofort (E2), der Fundort kommt nach, sobald gemessen. War die
     * Fläche der Vorschlag der geführten Vorsichtung, geht ihr Grund mit (E5).
     */
    fun erfasse(kategorie: Sichtungskategorie?) {
        val nummer = (schritt as? Schritt.Kategorie)?.nummer
        if (schritt !is Schritt.Kategorie) return
        val alt = lage ?: return
        val aenderung = alt.erfasse(nummer, kategorie, jetzt(), von = verfasser(), vorschlag = gang?.vorschlag)
        when (val ergebnis = aenderung.ergebnis) {
            is Sichtungsergebnis.Abgewiesen -> meldung = Anzeige.meldungSichtung(ergebnis.fehler)
            is Sichtungsergebnis.Ok -> {
                lage = aenderung.lage
                speichern()
                schritt = Schritt.Gespeichert(ergebnis.clientId)
                beendeGang()
                scheduleSenden(LIVE_MS)
                messeFundort(ergebnis.clientId)
            }
        }
    }

    fun nachsichten(clientId: String, kategorie: Sichtungskategorie) {
        val vorschlag = gang?.vorschlag
        beendeGang()
        val alt = lage ?: return
        val aenderung = alt.nachsichten(clientId, kategorie, jetzt(), vorschlag)
        when (val ergebnis = aenderung.ergebnis) {
            is Sichtungsergebnis.Abgewiesen -> meldung = Anzeige.meldungSichtung(ergebnis.fehler)
            is Sichtungsergebnis.Ok -> {
                lage = aenderung.lage
                speichern()
                scheduleSenden(LIVE_MS)
            }
        }
        nachsichtenFuer = null
    }

    // Geführte Vorsichtung (LLH-2449)

    /**
     * Ein Schritt zurück in der Vorsichtung: eine Frage zurück, von der ersten Frage, den
     * Lagefragen oder dem Festlegen zu den Flächen. `false`, wenn keine Vorsichtung läuft.
     */
    fun vorsichtungZurueck(): Boolean {
        if (lagefragen != null || isFestlegen) {
            beendeGang()
            return true
        }
        val g = gang ?: return false
        gang = g.zurueck()
        return true
    }

    /**
     * „‹“ auf „Patient sichten“: in der Vorsichtung einen Schritt zurück; wer mit „Immer geführt“
     * die Vorsichtung verlässt, kommt zur Nummer, sonst zu den Flächen. Von den Flächen zur Nummer.
     */
    fun sichtenZurueck() {
        val lief = laeuftVorsichtung
        if (!vorsichtungZurueck()) {
            schritt = Schritt.Nummer
            return
        }
        if (lief && !laeuftVorsichtung && vorsichtung.beginntGefuehrt) schritt = Schritt.Nummer
    }

    private val laeuftVorsichtung: Boolean get() = gang != null || lagefragen != null || isFestlegen

    /** Mit „Immer geführt“ beginnt die erste Sichtung mit den Fragen (E6: nur die erste). */
    private fun beginneErstsichtung() {
        beendeGang()
        if (vorsichtung.beginntGefuehrt) gefuehrt()
    }

    /**
     * Knopf „Geführt“: die Fragen des geltenden Verfahrens, vor dem ersten geführten Patienten die
     * Lagefragen (E4). Ohne Verfahren fragt die Seite einmal nach (Standard festlegen).
     */
    fun gefuehrt() {
        val v = vorsichtung.verfahren
        if (v == null) {
            if (vorsichtung.mussFestlegen) isFestlegen = true
            return
        }
        if (lage?.brauchtLagefragen(v) == true) {
            lagefragen = v
            gang = null
        } else {
            gang = Vorsichtungsgang(v)
        }
    }

    /** „Weiter“ nach den Lagefragen: gemerkt für diese Sichtungslage, dann die erste Frage. */
    fun lagefragenGeprueft() {
        val v = lagefragen ?: return
        lage?.let { alt ->
            val neu = alt.merkeLagefragen(v)
            if (neu != alt) {
                lage = neu
                speichern()
            }
        }
        lagefragen = null
        gang = Vorsichtungsgang(v)
    }

    /** Die Flächen stehen da: ohne Vorsichtung oder mit ihrem Vorschlag. */
    val zeigtFlaechen: Boolean get() = !isFestlegen && lagefragen == null && (gang == null || gang?.vorschlag != null)

    /** „Flächen“: die Abkürzung aus den Fragen zur Flächenwahl ohne Vorschlag. */
    fun zuDenFlaechen() = beendeGang()

    fun antworte(ja: Boolean) {
        val g = gang ?: return
        gang = if (ja) g.ja() else g.nein()
    }

    /** „Erledigt, weiter“ nach einer Maßnahme. */
    fun massnahmeErledigt() {
        gang = gang?.weiter()
    }

    private fun beendeGang() {
        gang = null
        lagefragen = null
        isFestlegen = false
    }

    /** Eigene Wahl (Seite oder Festlegen); beim Festlegen beginnen danach gleich die Fragen. */
    fun waehleVerfahren(kennung: String) {
        if (vorsichtung.isGesperrt) return
        vorsichtung = vorsichtung.copy(eigenes = kennung)
        sichereVorsichtung()
        if (isFestlegen) {
            isFestlegen = false
            gefuehrt()
        }
    }

    fun setzeImmerGefuehrt(an: Boolean) {
        vorsichtung = vorsichtung.copy(immerGefuehrt = an)
        sichereVorsichtung()
    }

    /** Vorgabe der Organisation aus `GET /api/helper-devices/me`; bleibt, bis die Heimat sie ändert. */
    fun setzeVorgabe(kennung: String?) {
        if (vorsichtung.vorgabe == kennung) return
        vorsichtung = vorsichtung.copy(vorgabe = kennung)
        sichereVorsichtung()
    }

    /** Kein Geheimnis: liegt in den Einstellungen der App, nicht in der Ablage der Sichtung. */
    private fun sichereVorsichtung() {
        dienste?.speichereVorsichtung(vorsichtung)
    }

    fun notiz(clientId: String, text: String) {
        val alt = lage ?: return
        val neu = alt.setzeNotiz(clientId, text, jetzt()).lage
        if (neu == alt) return
        lage = neu
        speichern()
        scheduleSenden(LIVE_MS)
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
        isSendenOffen = false
        sendenFrage = null
        nichtMehrSendenFragen = false
        uebergabe = null
        isUebergabeOffen = false
        sendemeldung = null
        sendeplan?.cancel()
        sendeplan = null
    }

    // An Hub senden (LLH-2447)

    /** „An Hub senden“: die Seite mit den Einsätzen; lädt die Liste der Heimat (die Kopplung ohne Netz). */
    fun anHubSenden() {
        meldung = null
        uebergabe = null
        sendenFrage = null
        // Die Seite liegt über der Übersicht (auch von der Karte aus).
        ansicht = Ansicht.UEBERSICHT
        isSendenOffen = true
        loadZiele()
    }

    fun schliesseSenden() {
        sendenFrage = null
        isSendenOffen = false
    }

    /** Tipp auf einen Einsatz der Liste: die Rückfrage, nur für sendbare. */
    fun waehle(ziel: Sendeziel) {
        if (ziel.sendbar) sendenFrage = ziel
    }

    /**
     * „Senden“ in der Rückfrage: verbinden (über die Kopplung ohne Bestätigung vorgemerkt, E14),
     * speichern, die Seite schließen und sofort senden; die erste Quittung zeigt die Übergabe.
     */
    fun senden(ziel: Sendeziel) {
        sendenFrage = null
        val alt = lage ?: return
        val bestaetigt = ziel.weg == Sendeweg.GERAET || zugang().kopplung?.isBestaetigt == true
        lage = alt.verbinde(ziel, bestaetigt, jetzt())
        speichern()
        isSendenOffen = false
        meldung = null
        uebergabe = null
        isUebergabeOffen = true
        sendemeldung = null
        wiederholung.zuruecksetzen()
        scheduleSenden(0)
    }

    /** „Nicht mehr senden“ nach der Rückfrage: löst nur die Verbindung, im Hub bleibt alles. */
    fun nichtMehrSenden() {
        nichtMehrSendenFragen = false
        uebergabe = null
        loese(Loesegrund.VON_HAND)
    }

    /** Die Kopplung ist zu Ende ([HelferModell]): eine Verbindung über sie löst sich. */
    fun kopplungBeendet() {
        laden()
        if (lage?.verbindung?.weg == Sendeweg.KOPPLUNG) loese(Loesegrund.KOPPLUNG_BEENDET)
    }

    /** Die Einsatzleitung hat die Anmeldung bestätigt: was über die Kopplung wartet, geht jetzt. */
    fun kopplungBestaetigt() {
        if (lage?.verbindung?.weg == Sendeweg.KOPPLUNG) scheduleSenden(0)
    }

    /** Vordergrund ([HelferModell.szene]): zurück sofort senden; im Hintergrund nichts planen. */
    fun vordergrund(aktiv: Boolean) {
        imVordergrund = aktiv
        if (aktiv) {
            scheduleSenden(0)
            if (ansicht == Ansicht.UEBERSICHT) scope.launch { holeStand() }
        } else {
            sendeplan?.cancel()
            sendeplan = null
        }
    }

    private fun loese(grund: Loesegrund) {
        val alt = lage ?: return
        val neu = alt.loese(grund)
        sendeplan?.cancel()
        sendeplan = null
        if (neu == alt) return
        lage = neu
        speichern()
    }

    private fun loadZiele() {
        dienste ?: return
        val z = zugang()
        val kopplung = z.kopplung?.ziel
        val heimat = z.heimat
        hasZieleMitHeimat = heimat != null
        zieleFehler = null
        if (heimat == null) {
            sendeziele = Sendeziel.liste(kopplung, null, emptyList())
            return
        }
        isZieleLaden = true
        scope.launch {
            try {
                val rueckmeldung = withContext(io) { heimat.sendeziele() }
                val liste = if (rueckmeldung.isErfolg) Wire.sendeziele(rueckmeldung.text) else null
                if (liste != null) {
                    sendeziele = Sendeziel.liste(kopplung, heimat.server.text, liste)
                } else {
                    // Die alte Liste bleibt; ohne eine steht wenigstens die Kopplung da.
                    zieleFehler = rueckmeldung.meldungHeimat
                    if (sendeziele == null) sendeziele = Sendeziel.liste(kopplung, null, emptyList())
                }
            } finally {
                isZieleLaden = false
            }
        }
    }

    /**
     * Plant das Senden in [nachMs] und ersetzt einen geplanten Lauf; nur im Vordergrund, nur mit
     * einer Verbindung, die nicht gelöst ist, und nie ohne [dienste] (Testzustand).
     */
    private fun scheduleSenden(nachMs: Long) {
        sendeplan?.cancel()
        sendeplan = null
        if (dienste == null || !imVordergrund) return
        val v = lage?.verbindung ?: return
        if (v.stand == Verbindungsstand.GELOEST) return
        sendeplan = scope.launch {
            if (nachMs > 0) delay(nachMs)
            startSendung()
        }
    }

    /**
     * Startet die Sendung in einem eigenen Job, den kein neuer Plan, kein Hintergrund und kein
     * Lösen abbricht (sonst ginge die Antwort einer schon angekommenen Sendung verloren). Läuft schon
     * eine, geht das Neue gleich danach.
     */
    private fun startSendung() {
        if (isSendungUnterwegs) {
            isNachsendenNoetig = true
            return
        }
        isSendungUnterwegs = true
        scope.launch {
            try {
                sende()
            } finally {
                isSendungUnterwegs = false
            }
            if (isNachsendenNoetig) {
                isNachsendenNoetig = false
                scheduleSenden(0)
            }
        }
    }

    /** Eine Sendung der offenen Patienten auf dem Weg der Verbindung; die Folge entscheidet der Kern. */
    private suspend fun sende() {
        if (!imVordergrund) return
        val auftrag = lage?.sendeauftrag(jetzt(), verfasser()) ?: return
        val z = zugang()
        val anfrage = anfrage(auftrag, z)
        if (anfrage == null) {
            ohneWeg(auftrag, z)
            return
        }
        val rueckmeldung = withContext(io) { anfrage() }
        var folge = entscheideSendung(auftrag.weg, rueckmeldung.status, rueckmeldung.grund)
        val quittungen: List<Quittungseingang> = when (folge) {
            Sendefolge.Quittiert -> Sendeantwort.dekodiert(rueckmeldung.text)?.patients ?: run {
                // 2xx ohne lesbare Antwort: nichts quittiert, eine Meldung statt einer Schleife.
                folge = Sendefolge.Meldung
                emptyList()
            }
            else -> emptyList()
        }
        // Beendet, während die Sendung unterwegs war: nichts mehr anzuwenden.
        val vorher = lage ?: return
        val v = vorher.verbindung
        val gilt = v != null && v.weg == auftrag.weg && v.einsatzId == auftrag.einsatzId &&
            Sendeziel.gleicherServer(v.server, auftrag.server)
        val neu = vorher.nachSendung(auftrag, folge, quittungen)
        if (neu != vorher) {
            lage = neu
            speichern()
        }
        if (!gilt) return
        when (folge) {
            Sendefolge.Quittiert -> {
                if (meldung != null && meldung == sendemeldung) meldung = null
                sendemeldung = null
                nachfrage.zuruecksetzen()
                // Was der Hub jetzt hat, gleich wieder abholen (Storno, fremde Sichtung).
                scope.launch { holeStand() }
                if (isUebergabeOffen) {
                    isUebergabeOffen = false
                    uebergabe = vorher.uebergabeergebnis(quittungen)
                }
                // Was beim Senden schon so war und trotzdem offen blieb, nahm der Hub nicht an:
                // später noch einmal (wie iOS). Was sich währenddessen änderte, geht gleich.
                val unquittiert = neu.offene.any { p ->
                    auftrag.staende[p.clientId] == Sendeauftrag.Stand(p.geaendert, p.fundort != null)
                }
                if (unquittiert) {
                    scheduleSenden(wiederholung.naechsterAbstandS() * 1_000L)
                } else {
                    wiederholung.zuruecksetzen()
                    if (neu.offene.isNotEmpty()) scheduleSenden(0)
                }
            }
            Sendefolge.Vermittelt -> {
                // Beim ELW (LLH-2450): dieselben Patienten wieder senden, bis seine Quittung da ist.
                if (meldung != null && meldung == sendemeldung) meldung = null
                sendemeldung = null
                wiederholung.zuruecksetzen()
                scheduleSenden(nachfrage.naechsterAbstandS() * 1_000L)
            }
            Sendefolge.Wiederholen -> scheduleSenden(wiederholung.naechsterAbstandS() * 1_000L)
            // Wartet auf die Bestätigung ([kopplungBestaetigt]).
            Sendefolge.Vorgemerkt -> Unit
            is Sendefolge.Geloest -> {
                sendeplan?.cancel()
                sendeplan = null
            }
            Sendefolge.Meldung -> {
                // Der Satz des Servers kann Kennungen der Patienten nennen; die App sagt es allgemein.
                sendemeldung = Anzeige.HUB_NIMMT_NICHT
                meldung = Anzeige.HUB_NIMMT_NICHT
            }
        }
    }

    /**
     * Kein Weg für die Verbindung: mit dem Geräteschlüssel (entzogen, zurückgesetzt, andere Heimat)
     * oder über die Kopplung (keine oder eine andere) lösen, sonst hielte die offene Verbindung die
     * Frist für immer an. Warten nur, solange die Freischaltung beantragt ist oder der Einsatz der
     * Kopplung noch nicht bekannt ist.
     */
    private fun ohneWeg(auftrag: Sendeauftrag, z: Sendezugang) {
        when (auftrag.weg) {
            Sendeweg.GERAET -> if (!z.isHeimatWartet) loese(Loesegrund.ENTZOGEN)
            Sendeweg.KOPPLUNG -> if (!z.isGekoppelt || z.kopplung != null) loese(Loesegrund.KOPPLUNG_BEENDET)
        }
    }

    /** Die Anfrage für [auftrag] auf ihrem Weg; `null`, wenn Heimat oder Kopplung dieser Verbindung fehlen. */
    private fun anfrage(auftrag: Sendeauftrag, z: Sendezugang): (() -> Rueckmeldung)? {
        val body = auftrag.kodiert()
        return when (auftrag.weg) {
            Sendeweg.GERAET -> z.heimat
                ?.takeIf { Sendeziel.gleicherServer(it.server.text, auftrag.server) }
                ?.let { h -> { h.sichtungSenden(auftrag.einsatzId, body) } }
            Sendeweg.KOPPLUNG -> z.kopplung
                ?.takeIf { Sendeziel.gleicherServer(it.ziel.server, auftrag.server) && it.ziel.einsatzId == auftrag.einsatzId }
                ?.let { k -> { k.verbindung.sichtungSendenKopplung(body) } }
        }
    }

    // Stand vom Hub (LLH-2451)

    /** Mit Ablage und Netz (nicht im Testzustand): die Übersicht holt den Stand ab. */
    val holtStand: Boolean get() = dienste != null

    /** Solange die Übersicht offen ist (`LaunchedEffect` der Seite): sofort, dann jede Minute abholen. */
    suspend fun holeStandSolangeOffen() {
        while (true) {
            holeStand()
            delay(STAND_MS)
        }
    }

    /**
     * Holt den Stand der quittierten Patienten ab, nur verbunden und im Vordergrund (R6). Eine Antwort,
     * die die Verbindung löst, löst sie wie beim Senden; sonst bleibt der letzte Stand still stehen.
     */
    suspend fun holeStand() {
        if (dienste == null || !imVordergrund || isAbholenUnterwegs) return
        val auftrag = lage?.standauftrag() ?: return
        // Ohne Weg löst das Senden die Verbindung; hier nichts.
        val anfrage = standanfrage(auftrag, zugang()) ?: return
        isAbholenUnterwegs = true
        val rueckmeldung = try {
            withContext(io) { anfrage() }
        } finally {
            isAbholenUnterwegs = false
        }
        val folge = entscheideSendung(auftrag.weg, rueckmeldung.status, rueckmeldung.grund)
        val antwort = if (folge == Sendefolge.Quittiert) Standantwort.dekodiert(rueckmeldung.text) else null
        // Beendet, während die Anfrage lief: nichts mehr anzuwenden.
        val vorher = lage ?: return
        val neu = vorher.nachStand(auftrag, folge, antwort, jetzt())
        if (neu == vorher) return
        lage = neu
        speichern()
        if (folge is Sendefolge.Geloest) {
            sendeplan?.cancel()
            sendeplan = null
        }
    }

    private fun standanfrage(auftrag: Standauftrag, z: Sendezugang): (() -> Rueckmeldung)? {
        val body = auftrag.kodiert()
        return when (auftrag.weg) {
            Sendeweg.GERAET -> z.heimat
                ?.takeIf { Sendeziel.gleicherServer(it.server.text, auftrag.server) }
                ?.let { h -> { h.sichtungsstand(auftrag.einsatzId, body) } }
            Sendeweg.KOPPLUNG -> z.kopplung
                ?.takeIf { Sendeziel.gleicherServer(it.ziel.server, auftrag.server) && it.ziel.einsatzId == auftrag.einsatzId }
                ?.let { k -> { k.verbindung.sichtungsstandKopplung(body) } }
        }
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
            // Wie iOS: eine gesperrte Ablage wird nie überschrieben und die Lage im Speicher nie
            // ersetzt. Nur eine inzwischen leere Ablage (beendet) gibt das Speichern wieder frei.
            if (dienste.lesen() != Ablagestand.Leer) {
                meldung = Anzeige.SICHTUNG_NICHT_GESPEICHERT
                return
            }
            ablageGesperrt = false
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
            scheduleSenden(LIVE_MS)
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
        l = l.erfasse("12345678", Sichtungskategorie.SK2, um(0.5), ort, von, neueId = id).lage
        l = l.erfasse("12345655", Sichtungskategorie.UNVERLETZT, um(2.0), von = von, neueId = id).lage
        l = l.erfasse("12345671", Sichtungskategorie.TOT, um(4.0), von = von, neueId = id).lage
        l = l.erfasse("12345688", Sichtungskategorie.SK3, um(6.0), von = von, neueId = id).lage
        l = l.erfasse("12345699", Sichtungskategorie.SK3, um(8.0), von = von, neueId = id).lage
        l = l.erfasse(null, Sichtungskategorie.SK2, um(10.0), von = von, neueId = id).lage
        l = l.erfasse("12345702", Sichtungskategorie.SK2, um(16.0), von = von, neueId = id).lage
        val haupt = l.patientZuNummer("12345678")?.clientId.orEmpty()
        l = l.setzeNotiz(haupt, "eingeklemmt, Beckenschmerz", um(1.0)).lage
        // An Hub senden (LLH-2447): verbunden, alles quittiert (R-001 … in Reihenfolge des Erfassens),
        // dann der Hauptpatient nachgesichtet und damit wieder offen.
        val ziel = Sendeziel(Sendeweg.GERAET, BEISPIEL_HUB, 7, "MANV Bahnhof", "Bahnhofstraße 1", null, true)
        var quittungen: List<Quittungseingang> = emptyList()
        when (testzustand) {
            Testzustand.SICHTUNG_VERBUNDEN, Testzustand.SICHTUNG_NICHT_ZUSTELLBAR,
            Testzustand.SICHTUNG_HUBSTAND, Testzustand.SICHTUNG_STORNIERT,
            -> {
                l = l.verbinde(ziel, bestaetigt = true, jetzt = um(17.0))
                val auftrag = l.sendeauftrag(um(17.0), von)
                quittungen = l.patienten.mapIndexed { i, p ->
                    val ergebnis = when (p.nummer) {
                        "12345655" -> "ambiguous"
                        "12345678", "12345688" -> "matched"
                        else -> "new"
                    }
                    Quittungseingang(p.clientId, "R-%03d".format(i + 1), ergebnis)
                }
                if (auftrag != null) l = l.nachSendung(auftrag, Sendefolge.Quittiert, quittungen)
            }
            Testzustand.SICHTUNG_BEIM_ELW -> {
                // Der Hub hat angenommen und reicht an das ELW weiter (LLH-2450); die Antwort fehlt noch.
                val elw = ziel.copy(einsatzId = 9, stichwort = "Brand Lager", ort = null, gefuehrtVon = "ELW Nord", vermittelt = true)
                l = l.verbinde(elw, bestaetigt = true, jetzt = um(17.0))
                l.sendeauftrag(um(17.0), von)?.let { l = l.nachSendung(it, Sendefolge.Vermittelt, emptyList()) }
            }
            Testzustand.SICHTUNG_VORGEMERKT -> {
                val kopplung = ziel.copy(weg = Sendeweg.KOPPLUNG, server = "https://elw.local:8443/", ort = null)
                l = l.verbinde(kopplung, bestaetigt = false, jetzt = um(17.0))
            }
            else -> Unit
        }
        l = l.nachsichten(haupt, Sichtungskategorie.SK1, um(19.0), neueId = id).lage
        if (testzustand == Testzustand.SICHTUNG_NICHT_ZUSTELLBAR) {
            l.sendeauftrag(um(19.0), von)?.let { l = l.nachSendung(it, Sendefolge.Geloest(Loesegrund.EINSATZ_WEG), emptyList()) }
        }
        // Rückkanal vom Hub (LLH-2451, wie iOS): an der Ablage nachgesichtet, abtransportiert, storniert.
        if (testzustand == Testzustand.SICHTUNG_HUBSTAND || testzustand == Testzustand.SICHTUNG_STORNIERT) {
            l.standauftrag()?.let { auftrag ->
                val eintraege = l.patienten.mapNotNull { p ->
                    val q = p.quittung ?: return@mapNotNull null
                    val erste = p.sichtungen.firstOrNull()
                    fun eintrag(
                        k: Sichtungskategorie?,
                        zeit: Instant?,
                        eigene: Boolean = true,
                        storniert: Boolean = false,
                        verbleib: Hubverbleib = Hubverbleib.VOR_ORT,
                    ) = Standeingang(
                        p.clientId, q.registrierNr, k?.wert, zeit?.toString(), eigene, storniert, verbleib.wert,
                        !storniert && verbleib == Hubverbleib.VOR_ORT,
                    )
                    when (p.nummer) {
                        "12345655" -> eintrag(Sichtungskategorie.SK2, um(18.0), eigene = false)
                        "12345688" -> eintrag(Sichtungskategorie.SK3, erste?.zeitpunkt, verbleib = Hubverbleib.ABTRANSPORTIERT)
                        "12345699" -> eintrag(Sichtungskategorie.SK3, erste?.zeitpunkt, storniert = true)
                        else -> eintrag(erste?.kategorie, erste?.zeitpunkt)
                    }
                }
                l = l.nachStand(auftrag, Sendefolge.Quittiert, Standantwort(um(19.0).toString(), eintraege), um(19.0))
            }
        }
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
            Testzustand.SICHTUNG_SENDEN -> {
                ansicht = Ansicht.UEBERSICHT
                isSendenOffen = true
                hasZieleMitHeimat = true
                sendeziele = Sendeziel.liste(
                    null,
                    BEISPIEL_HUB,
                    listOf(
                        Heimatsendeziel(7, "MANV Bahnhof", "Bahnhofstraße 1", "2026-12-04 09:30:00", "Hub Musterstadt", true),
                        // Zwei Einsätze, die ein ELW führt; der Hub reicht weiter (LLH-2450).
                        Heimatsendeziel(9, "Brand Lager", null, "2026-12-04 09:10:00", "ELW Nord", false, relayable = true),
                        Heimatsendeziel(
                            11, "Unwetter Süd", "Am Deich", "2026-12-04 08:40:00", "ELW Süd", false,
                            relayable = true, reachable = false,
                        ),
                    ),
                )
            }
            Testzustand.SICHTUNG_VERBUNDEN -> {
                ansicht = Ansicht.UEBERSICHT
                uebergabe = l.uebergabeergebnis(quittungen)
            }
            Testzustand.SICHTUNG_VORGEMERKT, Testzustand.SICHTUNG_NICHT_ZUSTELLBAR, Testzustand.SICHTUNG_HUBSTAND,
            Testzustand.SICHTUNG_BEIM_ELW ->
                ansicht = Ansicht.UEBERSICHT
            Testzustand.SICHTUNG_STORNIERT -> {
                ansicht = Ansicht.UEBERSICHT
                offenerPatient = l.patienten.firstOrNull { it.nummer == "12345699" }?.clientId ?: haupt
            }
            Testzustand.SICHTEN_LAGE, Testzustand.SICHTEN_GEFUEHRT, Testzustand.SICHTEN_VORSCHLAG -> {
                // PRIOR als eigene Wahl; die Blutung ist gestoppt, dann „Atemstörung?“ (B).
                val prior = checkNotNull(Vorsichtungsverfahren.mit("prior-2018"))
                vorsichtung = Vorsichtungseinstellung(eigenes = prior.kennung)
                ansicht = Ansicht.SICHTEN
                schritt = Schritt.Kategorie("12345710")
                if (testzustand == Testzustand.SICHTEN_LAGE) {
                    lagefragen = prior
                } else {
                    val g = Vorsichtungsgang(prior).ja().weiter().nein()
                    gang = if (testzustand == Testzustand.SICHTEN_VORSCHLAG) g.ja() else g
                }
            }
            Testzustand.SICHTUNG_VORSICHTUNG -> {
                vorsichtung = Vorsichtungseinstellung(eigenes = "prior-2018", immerGefuehrt = true)
                ansicht = Ansicht.UEBERSICHT
                isVorsichtungOffen = true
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
            Testzustand.SICHTUNG_SENDEN,
            Testzustand.SICHTUNG_VERBUNDEN,
            Testzustand.SICHTUNG_VORGEMERKT,
            Testzustand.SICHTUNG_NICHT_ZUSTELLBAR,
            Testzustand.SICHTUNG_BEIM_ELW,
            Testzustand.SICHTEN_LAGE,
            Testzustand.SICHTEN_GEFUEHRT,
            Testzustand.SICHTEN_VORSCHLAG,
            Testzustand.SICHTUNG_VORSICHTUNG,
            Testzustand.SICHTUNG_HUBSTAND,
            Testzustand.SICHTUNG_STORNIERT,
        )

        /** Nach jeder Änderung wird so viel später gesendet (Änderungen kurz hintereinander gehen zusammen). */
        const val LIVE_MS = 2_000L

        /** Takt des Abholens bei offener Übersicht (LLH-2451). */
        const val STAND_MS = 60_000L

        /** Server der Heimat in den Testzuständen (wie `Beispiel.heimat`). */
        private const val BEISPIEL_HUB = "https://hub.musterstadt.example/"
    }
}
