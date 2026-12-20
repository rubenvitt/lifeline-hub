package dev.rubeen.lifeline.helfer

import androidx.annotation.VisibleForTesting
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import dev.rubeen.lifeline.helfer.dienste.Alarmstand
import dev.rubeen.lifeline.helfer.dienste.Auftragsstand
import dev.rubeen.lifeline.helfer.dienste.Geraeteempfang
import dev.rubeen.lifeline.helfer.dienste.Dienste
import dev.rubeen.lifeline.helfer.dienste.Dienstvorgabe
import dev.rubeen.lifeline.helfer.dienste.Entscheidung
import dev.rubeen.lifeline.helfer.dienste.Heimat
import dev.rubeen.lifeline.helfer.dienste.Ortungsstand
import dev.rubeen.lifeline.helfer.dienste.Rueckmeldung
import dev.rubeen.lifeline.helfer.dienste.Sitzung
import dev.rubeen.lifeline.helfer.dienste.Verbindung
import dev.rubeen.lifeline.helferkern.Aktualisierung
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import dev.rubeen.lifeline.helferkern.Alarme
import dev.rubeen.lifeline.helferkern.Alarmwahl
import dev.rubeen.lifeline.helferkern.Anmeldefolge
import dev.rubeen.lifeline.helferkern.Antwortfolge
import dev.rubeen.lifeline.helferkern.Anmeldung
import dev.rubeen.lifeline.helferkern.Antrag
import dev.rubeen.lifeline.helferkern.Antwort
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Auftraege
import dev.rubeen.lifeline.helferkern.Beitreten
import dev.rubeen.lifeline.helferkern.Einloesung
import dev.rubeen.lifeline.helferkern.Ereignis
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.GeteiltesBild
import dev.rubeen.lifeline.helferkern.Grund
import dev.rubeen.lifeline.helferkern.HeimatAntwort
import dev.rubeen.lifeline.helferkern.HeimatEinsatz
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.HelferZiel
import dev.rubeen.lifeline.helferkern.HelperTask
import dev.rubeen.lifeline.helferkern.HelperTaskRecipient
import dev.rubeen.lifeline.helferkern.Kopplungslage
import dev.rubeen.lifeline.helferkern.Kopplungsziel
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.OrgEinladung
import dev.rubeen.lifeline.helferkern.OrgLinkFolge
import dev.rubeen.lifeline.helferkern.Ortungslage
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Profil
import dev.rubeen.lifeline.helferkern.Profilpruefung
import dev.rubeen.lifeline.helferkern.Profilsendung
import dev.rubeen.lifeline.helferkern.Qualifikation
import dev.rubeen.lifeline.helferkern.Rolle
import dev.rubeen.lifeline.helferkern.Ruhegrund
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.helferkern.Wire
import dev.rubeen.lifeline.helferkern.Zeilenschritt
import dev.rubeen.lifeline.helferkern.ZielOption
import dev.rubeen.lifeline.helferkern.Zielliste
import dev.rubeen.lifeline.helferkern.Zustand
import dev.rubeen.lifeline.helferkern.deuteHelferLink
import dev.rubeen.lifeline.helferkern.deuteOrgLink
import dev.rubeen.lifeline.helferkern.empfaengt
import dev.rubeen.lifeline.helferkern.folgeAufOrgLink
import dev.rubeen.lifeline.helferkern.geteiltesBild
import dev.rubeen.lifeline.helferkern.orgEingabeLink
import dev.rubeen.lifeline.helferkern.qrAusBild
import dev.rubeen.lifeline.helferkern.schrittZurHeimat
import dev.rubeen.lifeline.kern.ServerAdresse
import dev.rubeen.lifeline.kern.Updatestand
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** Verbindung zum Server, wie die Seite „Angemeldet“ sie zeigt. */
enum class Verbindungsstand {
    /** Noch keine Antwort auf eine Sendung. */
    UNBEKANNT,

    /** Die letzte Sendung kam an. */
    VERBUNDEN,

    /** Kein Netz oder der Server antwortet nicht; nächster Versuch zu [HelferModell.naechsterVersuch]. */
    WIEDERHOLT,
}

/**
 * Das Modell der Helfer-App: hält die eine [Anmeldung] (Zustandsautomat im Kern) und führt ihre
 * Wirkungen aus: Heimat und Profil (ADR-0153), Server, Ablage, Ortung und Empfang (ein Helfer-Dienst,
 * ADR-0111). Welche Phase gilt, entscheidet allein [Anmeldung.verarbeite]; die Seiten zeigen nur
 * [phase]. Gegenstück zu `ios/Helfer/App/Modell/HelferModell.swift`, mit denselben Texten und Wegen.
 *
 * Ohne [dienste] (Tests und Testzustand) fragt es kein Netz, speichert nichts, ortet und empfängt
 * nicht. [io] ist der Faden der Anfragen (Tests setzen einen ein, der sofort läuft).
 */
class HelferModell(
    private val dienste: Dienste?,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) : ViewModel() {
    private var anmeldung = Anmeldung()

    var phase: Phase by mutableStateOf(anmeldung.phase)
        private set

    /** „Mich orten lassen“ der laufenden Kopplung ([Anmeldung.ortungGewuenscht]). */
    var ortungGewuenscht by mutableStateOf(anmeldung.ortungGewuenscht)
        private set

    /** Ob der Dienst orten soll: die Phase ortet und die Kraft hat es gewünscht ([Anmeldung.ortet]). */
    val ortet: Boolean get() = phase.ortet && ortungGewuenscht

    // Heimat, Nutzung, Profil (ADR-0153)

    /** Die Heimat mit Freischaltung und Geräteschlüssel; `null` vor dem Einrichten. */
    var heimat: Heimat? by mutableStateOf(null)
        private set

    val freischaltung: Freischaltung get() = heimat?.freischaltung ?: Freischaltung.KEINE

    /** Wie das Handy genutzt wird; bis zur Wahl „Mein Handy“. */
    var nutzung by mutableStateOf(Nutzung.EIGEN)
        private set

    /** Profil des eigenen Handys; bei [Nutzung.GETEILT] immer `null`. */
    var profil: Profil? by mutableStateOf(null)
        private set

    /** Katalog der Qualifikationen der Organisation; nur freigeschaltet, sonst `null` (Freitext). */
    var katalog: List<Qualifikation>? by mutableStateOf(null)
        private set

    /** „Laufende Einsätze“; `null`, solange die Liste nie geladen wurde. */
    var einsaetze: List<HeimatEinsatz>? by mutableStateOf(null)
        private set

    /** Zeitpunkt der zuletzt geladenen Liste („Stand HH:mm“); bleibt bei einem Netzfehler. */
    var listeStand: Instant? by mutableStateOf(null)
        private set

    /** Ziehen zum Aktualisieren läuft. */
    var listeLaedt by mutableStateOf(false)
        private set

    /** Der Einsatz des offenen Blatts „Ich bin dabei“. */
    var dabeiEinsatz: HeimatEinsatz? by mutableStateOf(null)
        private set

    /**
     * Org-QR ohne Profil: der Antrag braucht den Namen und folgt mit „Speichern“ auf der Seite
     * „Profil“. Liegt mit der Heimat in der Ablage ([Dienste.leseAntrag]), damit Zurück oder das Ende
     * des Prozesses ihn nicht verlieren; nach dem Einlösen gelöscht.
     */
    private var ausstehenderAntrag: OrgEinladung? = null

    // Anmelden (Einsatz-QR) und Ich bin dabei

    /** Server und Code der gelesenen Einladung; nach einem Neustart der App unbekannt. */
    var einladung: HelferZiel? by mutableStateOf(null)
        private set
    var zielliste: Zielliste? by mutableStateOf(null)
        @VisibleForTesting internal set
    var zieleLaden by mutableStateOf(false)
        private set

    /** Profilfelder zur Eingabe (geteiltes Gerät oder ohne Profil); werden nie gespeichert. */
    var eingabeName by mutableStateOf("")
    var eingabeQualifikationen: List<String> by mutableStateOf(emptyList())
    var eingabeTelefon by mutableStateOf("")

    /** Ziel; im Blatt „Ich bin dabei“ heißt `null` „Teilt mir die Einsatzleitung zu“. */
    var gewaehltesZiel: ZielOption? by mutableStateOf(null)

    /** „Mich orten lassen“; ohne nimmt es „… auch als Person“ mit. */
    var ortenLassen by mutableStateOf(false)
        private set

    /** „… auch als Person“, nur zusammen mit [ortenLassen]. */
    var personOrten by mutableStateOf(false)
        private set

    /** Name, mit dem sich die Kraft angemeldet hat (Seite „Wartet“); nach einem Neustart das Profil. */
    var angemeldetAls: String? by mutableStateOf(null)
        private set

    /** Eigener Zustand vom Server (Einsatz, Ziel, Person, Ablauf). */
    var zustand: Zustand? by mutableStateOf(null)
        private set
    var letzteSendung: Instant? by mutableStateOf(null)
        private set
    var verbindungsstand by mutableStateOf(Verbindungsstand.UNBEKANNT)
        private set
    var naechsterVersuch: Instant? by mutableStateOf(null)
        private set

    /** Eine Anfrage, auf die eine Seite wartet (Knöpfe gesperrt). */
    var beschaeftigt by mutableStateOf(false)
        private set

    /** Ob der Dienst gerade ortet. */
    var ortungLaeuft by mutableStateOf(false)
        private set

    /** Ob der Helfer-Dienst die Kopplung führt (ortend oder nur empfangend; nicht: nur für Alarme). */
    var dienstLaeuft by mutableStateOf(false)
        private set

    // Aufträge (ADR-0111): nur im Speicher.

    /** Die eigenen Aufträge, geordnet (`Auftraege.ordnen`). */
    var auftraege: List<HelperTask> by mutableStateOf(emptyList())
        private set

    /** Ob die Live-Verbindung des Dienstes steht. */
    var empfangVerbunden by mutableStateOf(false)
        private set

    /** Mitteilungen sind aus: Aufträge kommen nur bei offener App an. */
    var mitteilungenAus by mutableStateOf(false)
        private set

    /** Der Auftrag, dessen Detail die App zeigt; `null` für „Angemeldet“. */
    var offenerAuftrag: Long? by mutableStateOf(null)
        private set

    /**
     * Empfängerzeilen, deren letzter Schritt nicht ankam, mit dem Text darunter („Bitte über Funk
     * bestätigen“ ohne Netz, sonst die Meldung des Servers).
     */
    var schrittFehler: Map<Long, String> by mutableStateOf(emptyMap())
        private set

    /** Die Empfängerzeile, deren Schritt gerade läuft. */
    var sendetGerade: Long? by mutableStateOf(null)
        private set

    /**
     * Stand von „Frei“ ohne Auftrag (LLH-2156) unter dem Knopf: „Frei gemeldet · 14:32“ nach dem
     * Senden, „Bitte über Funk melden“ ohne Netz, sonst die Meldung des Servers; `null` ohne.
     */
    var freiStand: String? by mutableStateOf(null)
        private set

    /** „Frei“ läuft gerade. */
    var freiSendet by mutableStateOf(false)
        private set

    /** Die offene Rückfrage vor Ablehnen oder Erledigt; `null` ohne. */
    var rueckfrage: OffeneRueckfrage? by mutableStateOf(null)
        private set

    /** Eingabe der offenen Rückfrage (Grund oder Rückmeldung). */
    var rueckfrageText by mutableStateOf("")
        private set
    var ortungVerweigert by mutableStateOf(false)
        private set

    /** Rückfrage „Ich bin raus?“ ist offen. */
    var rausFragen by mutableStateOf(false)

    /** Zählt jede Bestätigung durch die Leitung (Haptik der Seite). */
    var bestaetigungen by mutableIntStateOf(0)
        private set

    /** Uhr der Seite „Angemeldet“ (Alter der letzten Sendung); läuft nur im Vordergrund. */
    var jetzt: Instant by mutableStateOf(Instant.now())
        private set

    /** Fehlermeldung für die aktuelle Seite. */
    var meldung: String? by mutableStateOf(null)

    /** Ein neuer Scan während einer Anmeldung; die Seite fragt, ob die alte enden soll. */
    var ausstehenderScan: HelferZiel? by mutableStateOf(null)

    /** Rückfrage eines Org-Links von außen (LLH-2456): „Heimat ändern?“ oder nur der Hinweis. */
    var orgLinkFrage: OrgLinkFrage? by mutableStateOf(null)
        private set

    /** Org-Link vor dem Einrichten: gilt auf der Seite „Heimat“ der Ersteinrichtung wie gescannt. */
    private var gemerkterOrgLink: OrgEinladung? = null

    /** Ob das Modell echte Dienste hat (sonst Test oder Testzustand). */
    val isEcht: Boolean get() = dienste != null

    /**
     * Stand des Updaters (LLH-2373, `android/aktualisierung`); ohne Kanal, im Test und im
     * Testzustand [Updatestand.KEINS]. Den Hinweis dazu wählt `Aktualisierung.hinweis` im Kern.
     */
    var updatestand: Updatestand by mutableStateOf(Updatestand.KEINS)
        internal set

    // Alarmierung (ADR-0176)

    /** Schalter „Alarmierung empfangen“ ([Dienste.alarmierung]). */
    var alarmierungAn by mutableStateOf(false)
        private set

    /** Offene Alarme des Geräts ([Alarmstand], nur im Speicher). */
    var offeneAlarme: List<HelferAlarm> by mutableStateOf(emptyList())
        private set

    /** Der Alarm der Alarmseite; `null` ohne Seite oder bis er geladen ist. */
    var geoeffneterAlarm: HelferAlarm? by mutableStateOf(null)
        private set

    /** Kennung des geöffneten Alarms (die Seite steht, bevor die Liste geladen ist). */
    private var geoeffneteAlarmId: Long? by mutableStateOf(null)

    /** Läufe von `GET me/alarms` beim Öffnen; „fehlt in der Liste“ heißt nur aus einem späteren „beendet“. */
    private var geoeffnetNachLauf = 0L

    /** Ob die Alarmseite steht (auch bevor die Liste den Alarm geladen hat). */
    val alarmGeoeffnet: Boolean get() = geoeffneteAlarmId != null || probeGeoeffnet

    /** Die Seite des Probealarms (nur Titel und Text). */
    var probeGeoeffnet by mutableStateOf(false)
        private set

    /** Der geöffnete Alarm ist beendet: „Der Alarm ist beendet.“, keine Knöpfe. */
    var alarmBeendet by mutableStateOf(false)
        private set

    /** Satz unter der Antwort (Folge von Antwort und Anmelden, Wortlaut aus [AlarmAnzeige]). */
    var alarmMeldung: String? by mutableStateOf(null)
        private set

    /** „Erneut anmelden“ nach einem vorübergehenden Fehler beim Anmelden. */
    var kannErneutAnmelden by mutableStateOf(false)
        private set

    /** Eine Antwort oder Anmeldung ist unterwegs (ein Doppeltipp sendet nichts zweimal). */
    var alarmSendet by mutableStateOf(false)
        private set

    /** Ob der Gerätestrom des Dienstes steht. */
    var alarmVerbunden by mutableStateOf(false)
        private set

    /** Ergebnis von „Probealarm an mich“. */
    var probeMeldung: String? by mutableStateOf(null)
        private set

    private var probeSendet = false
    private var neustartHinweis by mutableStateOf(false)
    private var akkuOptimiert by mutableStateOf(false)
    private var vollbildVerboten by mutableStateOf(false)

    private var verbindung: Verbindung? = null

    /** Die laufende Kopplung entstand über „Ich bin dabei“ an der Heimat ([Sitzung.ueberHeimat], LLH-2455). */
    private var kopplungUeberHeimat = false
    private var abfrage: Job? = null
    private var uhr: Job? = null

    /** Takt der Liste „Laufende Einsätze“, nur im Vordergrund ([LISTE_MS]). */
    private var heimatAbfrage: Job? = null

    /** Prüfung während [Phase.Ruht], alle [Ruhegrund.PRUEFABSTAND_S] Sekunden. */
    private var ruhePruefung: Job? = null

    /** Ob die Activity sichtbar ist: die Ortung startet nur aus dem Vordergrund (ADR-0101). */
    private var imVordergrund = false

    /** Die Ruhe endete im Hintergrund; die Ortung startet beim nächsten Öffnen. */
    private var startNachRuhe = false

    /**
     * Sichtung am Handy (LLH-2446): unabhängig von Phase, Heimat und Kopplung. „Gesichtet von“ ist
     * das Profil am eigenen Handy, am geteilten Gerät keiner. „An Hub senden“ (LLH-2447) erreicht die
     * Heimat und die Kopplung über [sendezugang].
     */
    val sichtung = SichtungsModell(dienste?.sichtung, viewModelScope, io = io).also { s ->
        s.verfasser = { profil?.takeIf { nutzung == Nutzung.EIGEN }?.name }
        s.zugang = { sendezugang() }
    }

    /**
     * Was „An Hub senden“ gerade erreicht: die Heimat mit dem Geräteschlüssel nur freigeschaltet, die
     * Kopplung nur, solange sie besteht und ihr Einsatz bekannt ist (bestätigt, sobald die Phase nicht
     * mehr `Unbestaetigt` ist). Ohne [dienste] (Test, Testzustand) keins von beiden.
     */
    private fun sendezugang(): Sendezugang {
        val dienste = dienste ?: return Sendezugang()
        val h = heimat
        val heimatVerbindung = if (h != null && h.schluessel != null && h.freischaltung == Freischaltung.FREIGESCHALTET) {
            dienste.verbindung(h.server, null, h.schluessel)
        } else {
            null
        }
        val v = verbindung
        val einsatz = zustand?.incident
        val kopplung = if (v != null && einsatz != null && phase.gekoppelt) {
            Kopplungszugang(v, Kopplungsziel(v.server.text, einsatz.id, einsatz.name), isBestaetigt = phase != Phase.Unbestaetigt)
        } else {
            null
        }
        return Sendezugang(
            heimatVerbindung, kopplung,
            isHeimatWartet = h != null && h.freischaltung == Freischaltung.BEANTRAGT,
            isGekoppelt = phase.gekoppelt,
        )
    }

    init {
        if (dienste != null) verbindeDienste(dienste)
    }

    private fun verbindeDienste(dienste: Dienste) {
        uebernimmAnzeigename(dienste)
        val gespeichert = dienste.leseHeimat()
        heimat = gespeichert
        nutzung = gespeichert?.nutzung ?: Nutzung.EIGEN
        profil = if (nutzung == Nutzung.EIGEN) dienste.leseProfil() else null
        ausstehenderAntrag = gespeichert?.let { dienste.leseAntrag() }
        val sitzung = dienste.lesen()
        // Mit gespeicherter Kopplung in ihr, auch ohne Heimat (Update einer laufenden Anmeldung); ein
        // wartender Org-QR führt zurück auf die Seite „Profil“ der Ersteinrichtung.
        anmeldung = Anmeldung.start(
            eingerichtet = gespeichert != null,
            gekoppelt = sitzung != null,
            antragOffen = ausstehenderAntrag != null,
        )
        uebernimmPhase()
        angemeldetAls = profil?.name
        dienste.updater?.let { updater -> viewModelScope.launch { updater.stand.collect { updatestand = it } } }
        viewModelScope.launch { Ortungsstand.laeuft.collect { ortungLaeuft = it } }
        viewModelScope.launch { Ortungsstand.kopplungImDienst.collect { dienstLaeuft = it } }
        viewModelScope.launch { Auftragsstand.liste.collect { auftraege = it } }
        viewModelScope.launch { Auftragsstand.verbunden.collect { empfangVerbunden = it } }
        viewModelScope.launch { Ortungsstand.letzteSendung.collect { if (it != null) letzteSendung = it } }
        viewModelScope.launch {
            Ortungsstand.naechsterVersuch.collect { zeit ->
                naechsterVersuch = zeit
                if (zeit != null) {
                    verbindungsstand = Verbindungsstand.WIEDERHOLT
                } else if (verbindungsstand == Verbindungsstand.WIEDERHOLT) {
                    verbindungsstand = Verbindungsstand.VERBUNDEN
                }
            }
        }
        viewModelScope.launch { Ortungsstand.antworten.collect { verarbeite(it) } }
        uebernimmAlarmierung(dienste)
        viewModelScope.launch {
            Alarmstand.liste.collect { gleicheAlarmAb() }
        }
        viewModelScope.launch { Alarmstand.verbunden.collect { alarmVerbunden = it } }
        // 401 am Gerätestrom: der Dienst hat den Schalter schon aus.
        viewModelScope.launch { Alarmstand.entzogen.collect { alarmEntzogen() } }
        // Pausiert in der Benachrichtigung: der Dienst hat es dem Server schon gemeldet.
        viewModelScope.launch { Ortungsstand.pausiert.collect { if (phase == Phase.Aktiv) ereignis(Ereignis.Pausiert) } }
        if (sitzung == null) return
        verbindung = dienste.verbindung(sitzung.server, sitzung.cookie)
        kopplungUeberHeimat = sitzung.ueberHeimat
        viewModelScope.launch { aktualisiereZustand() }
    }

    /**
     * Der Anzeigename der Fassung vor dem Profil wird beim ersten Start der Profilname (wenn er wie
     * beim Server gilt und noch kein Profil liegt) und danach gelöscht.
     */
    private fun uebernimmAnzeigename(dienste: Dienste) {
        val alt = dienste.anzeigename
        if (alt.isBlank()) return
        // Ließ sich das Profil nicht ablegen, bleibt der alte Name für den nächsten Start stehen.
        val erledigt = dienste.leseProfil() != null ||
            (Profil(alt).pruefe() as? Profilpruefung.Gueltig)?.let { dienste.speichereProfil(it.profil) } ?: true
        if (erledigt) dienste.anzeigename = ""
    }

    private fun uebernimmPhase() {
        phase = anmeldung.phase
        ortungGewuenscht = anmeldung.ortungGewuenscht
    }

    private fun ereignis(e: Ereignis) {
        val vorher = phase
        anmeldung.verarbeite(e)
        uebernimmPhase()
        // Zurück in Zuhause: Freischaltung und Liste gleich holen, nicht erst im nächsten Takt.
        if (phase == Phase.Zuhause && vorher != Phase.Zuhause && vorher !is Phase.Dabei && imVordergrund) {
            viewModelScope.launch { aktualisiereHeimat() }
        }
    }

    private suspend fun <T> io(block: () -> T): T = withContext(io) { block() }

    // Lebenszyklus

    /**
     * Die Activity ist sichtbar (mindestens `STARTED`) oder nicht mehr: im Vordergrund fragt die App
     * alle 15 s den Zustand der Kopplung ab (statt des Live-Kanals) und alle 30 s Freischaltung und
     * „Laufende Einsätze“ der Heimat; im Hintergrund erfährt der Dienst den Zustand aus der nächsten
     * Sendung, die Liste ruht.
     */
    fun szene(aktiv: Boolean) {
        abfrage?.cancel()
        abfrage = null
        heimatAbfrage?.cancel()
        heimatAbfrage = null
        uhr?.cancel()
        uhr = null
        imVordergrund = aktiv
        // Nach der Frist löscht die App die Sichtung ohne Zutun (E6); gesendet wird nur im Vordergrund.
        if (aktiv) sichtung.pruefeFrist()
        sichtung.vordergrund(aktiv)
        if (!aktiv || dienste == null) return
        uhr = viewModelScope.launch {
            while (isActive) {
                jetzt = Instant.now()
                delay(1_000)
            }
        }
        mitteilungenAus = !dienste.isMitteilungErlaubt
        akkuOptimiert = dienste.isAkkuOptimiert
        vollbildVerboten = !dienste.isVollbildErlaubt
        // Der Dienst kann den Schalter im Hintergrund abgeschaltet haben (401).
        uebernimmAlarmierung(dienste)
        if (alarmierungAn) dienste.starteAlarmdienst()
        // Zurück aus den Einstellungen mit erteiltem Standortrecht: die Ortung startet jetzt.
        if (ortungVerweigert && dienste.isOrtungErlaubt) starteOrtung()
        if (startNachRuhe) {
            startNachRuhe = false
            starteOrtung()
        }
        abfrage = viewModelScope.launch {
            while (isActive) {
                aktualisiereZustand()
                if (phase.empfaengt) ladeAuftraege()
                delay(ABFRAGE_MS)
            }
        }
        heimatAbfrage = viewModelScope.launch {
            while (isActive) {
                if (phase == Phase.Zuhause || phase is Phase.Dabei) aktualisiereHeimat()
                delay(LISTE_MS)
            }
        }
    }

    // Einrichten (Willkommen, Heimat, Profil)

    /** „Los geht's“ ([Nutzung.EIGEN]) oder „Das ist ein geteiltes Gerät“ ([Nutzung.GETEILT]). */
    fun einrichten(nutzung: Nutzung) {
        meldung = null
        // Neu von „Willkommen“: ein Org-QR, der noch auf das Profil wartete, gilt nicht mehr.
        if (ausstehenderAntrag != null) setzeAntrag(null)
        this.nutzung = nutzung
        if (nutzung == Nutzung.GETEILT) {
            profil = null
            dienste?.speichereProfil(null)
            schalteAlarmierungAus()
        }
        ereignis(Ereignis.Eingerichtet(nutzung))
        // Ein Org-Link von außen vor dem Einrichten (LLH-2456) gilt jetzt wie gescannt.
        gemerkterOrgLink?.let {
            gemerkterOrgLink = null
            beantrage(it)
        }
    }

    /**
     * QR-Code auf der Seite „Heimat“: ein Org-QR beantragt die Freischaltung, ein Einsatz-QR führt
     * gleich zum Anmelden (ohne Heimat zu speichern); `false` für alles andere.
     */
    fun heimatGescannt(text: String): Boolean {
        meldung = null
        val org = deuteOrgLink(text)
        if (org != null) {
            beantrage(org)
            return true
        }
        if (deuteHelferLink(text) != null) return gescannt(text)
        meldung = Anzeige.KEIN_ORG_QR
        return false
    }

    /**
     * „Bild wählen“ auf der Seite „Heimat“ (LLH-2530): die Texte der QR-Codes im Bild; der passende
     * gilt wie gescannt ([heimatGescannt]), ohne QR-Code [Anzeige.KEIN_QR_IM_BILD].
     */
    fun heimatAusBild(texte: List<String>): Boolean {
        val text = qrAusBild(texte)
        if (text == null) {
            meldung = Anzeige.KEIN_QR_IM_BILD
            return false
        }
        return heimatGescannt(text)
    }

    /**
     * „Adresse eingeben“ mit Org-Code (LLH-2530): gilt wie der Org-QR `https://<adresse>/helfer-org#<CODE>`
     * ([heimatGescannt]); `false` mit [Anzeige.ADRESSE_UNGUELTIG], wenn daraus kein Org-QR wird.
     */
    fun orgEingegeben(adresse: String, code: String): Boolean {
        if (phase !is Phase.HeimatWaehlen) return false
        val link = orgEingabeLink(adresse, code)
        if (link == null || deuteOrgLink(link) == null) {
            meldung = Anzeige.ADRESSE_UNGUELTIG
            return false
        }
        return heimatGescannt(link)
    }

    /**
     * „Adresse eingeben“: die App merkt sich nur die Heimat, ohne Freischaltung ([Freischaltung.KEINE]);
     * dann bleibt der Einsatz-QR. Geprüft wird die Adresse wie die eines Einsatz-QR.
     */
    fun adresseEingegeben(text: String): Boolean {
        if (phase !is Phase.HeimatWaehlen) return false
        val server = Anzeige.eingabeLink(text, ADRESSE_PRUEFCODE)?.let(::deuteHelferLink)?.server
        if (server == null) {
            meldung = Anzeige.ADRESSE_UNGUELTIG
            return false
        }
        meldung = null
        setzeAntrag(null)
        // Dieselbe Adresse noch einmal: Schlüssel und Freischaltung bleiben.
        if (heimat?.server != server) setzeHeimat(Heimat(server, nutzung))
        ereignis(Ereignis.HeimatGesetzt(profilNoetig = isProfilNoetig))
        return true
    }

    /** Eigenes Handy ohne Profil: nach der Heimat folgt die Seite „Profil“. */
    private val isProfilNoetig: Boolean get() = nutzung == Nutzung.EIGEN && profil == null

    /**
     * Org-QR einlösen (`POST /api/helper-devices/enroll`) mit dem Namen aus dem Profil (beim geteilten
     * Gerät dem Gerätenamen) und dem Gerätenamen. Ohne Profil fehlt der Name noch: dann speichert die
     * App die Heimat, zeigt das Profil und beantragt mit „Speichern“.
     */
    private fun beantrage(org: OrgEinladung) {
        if (phase !is Phase.HeimatWaehlen) return
        if (isProfilNoetig) {
            setzeAntrag(org)
            setzeHeimat(Heimat(org.server, nutzung))
            ereignis(Ereignis.HeimatGesetzt(profilNoetig = true))
            return
        }
        val dienste = dienste
        if (dienste == null) {
            setzeHeimat(Heimat(org.server, nutzung, schluessel = "llh_hg_test", beantragtAm = Instant.now()))
            ereignis(Ereignis.HeimatGesetzt(profilNoetig = false))
            return
        }
        beschaeftigt = true
        viewModelScope.launch {
            try {
                if (sendeAntrag(dienste, org)) ereignis(Ereignis.HeimatGesetzt(profilNoetig = false))
            } finally {
                beschaeftigt = false
            }
        }
    }

    /**
     * Sendet den Antrag; mit Erfolg liegt die Heimat mit Schlüssel gespeichert. Sonst die Meldung des
     * Servers: ein 401 heißt hier „Code ungültig“ ([Anzeige.meldung]), nicht „entzogen“.
     */
    private suspend fun sendeAntrag(dienste: Dienste, org: OrgEinladung): Boolean {
        // Ein geteiltes Gerät hat keine Person: Name fest, Gerätename das Modell (wie iOS).
        val name = profil?.takeIf { nutzung == Nutzung.EIGEN }?.name ?: Anzeige.ANTRAG_NAME_GETEILT
        val antrag = Antrag(org.code, name, dienste.geraetename, shared = nutzung == Nutzung.GETEILT)
        val rueckmeldung = io { dienste.verbindung(org.server, null).beantragen(antrag) }
        val antwort = if (rueckmeldung.isErfolg) Wire.antragAntwort(rueckmeldung.text) else null
        if (antwort == null) {
            meldung = rueckmeldung.meldung
            return false
        }
        setzeAntrag(null)
        setzeHeimat(
            Heimat(org.server, nutzung, antwort.key, antwort.freischaltung ?: Freischaltung.BEANTRAGT, Instant.now()),
        )
        return true
    }

    /** Merkt sich den Org-QR, der auf das Profil wartet, auch in der Ablage; `null` vergisst ihn. */
    private fun setzeAntrag(org: OrgEinladung?) {
        ausstehenderAntrag = org
        dienste?.speichereAntrag(org)
    }

    /** Speichert die Heimat; eine andere Heimat oder ein anderer Schlüssel vergisst Liste und Katalog. */
    private fun setzeHeimat(neu: Heimat) {
        val alt = heimat
        if (alt?.server != neu.server || alt.schluessel != neu.schluessel) {
            einsaetze = null
            listeStand = null
            katalog = null
        }
        heimat = neu
        dienste?.speichereHeimat(neu)
        // Ohne Freischaltung keine Alarmierung; eine andere Heimat verbindet den Strom neu.
        if (alarmierungAn && !zeigtAlarmierung) {
            schalteAlarmierungAus()
        } else if (alarmierungAn && (alt?.server != neu.server || alt.schluessel != neu.schluessel)) {
            dienste?.starteAlarmdienst()
        }
    }

    private fun setzeFreischaltung(f: Freischaltung) {
        val h = heimat ?: return
        if (h.freischaltung == f) return
        setzeHeimat(h.copy(freischaltung = f))
    }

    /**
     * „Speichern“ auf der Seite „Profil“: prüft wie der Server, speichert nur auf diesem Handy und
     * führt nach Zuhause; ein Org-QR ohne Profil beantragt jetzt mit dem Namen. `false` mit
     * [meldung], wenn ein Feld nicht passt.
     */
    fun profilSpeichern(eingabe: Profil): Boolean {
        if (phase !is Phase.ProfilBearbeiten) return false
        val gueltig = when (val pruefung = eingabe.pruefe()) {
            is Profilpruefung.Fehler -> {
                meldung = pruefung.text
                return false
            }
            is Profilpruefung.Gueltig -> pruefung.profil
        }
        if (dienste?.speichereProfil(gueltig) == false) {
            // Wie iOS: auf der Seite bleiben, statt ein Profil zu zeigen, das ein Neustart vergisst.
            meldung = Anzeige.PROFIL_NICHT_GESPEICHERT
            return false
        }
        meldung = null
        profil = gueltig
        angemeldetAls = gueltig.name
        val org = ausstehenderAntrag
        ausstehenderAntrag = null
        ereignis(Ereignis.ProfilGespeichert)
        val dienste = dienste
        if (org != null && dienste != null) {
            beschaeftigt = true
            viewModelScope.launch {
                try {
                    // Scheitert der Antrag, steht die Meldung am Zuhause; „Heimat ändern“ versucht es neu.
                    val beantragt = sendeAntrag(dienste, org)
                    // Erst nach dem Versuch: endet der Prozess vorher, wartet der Org-QR beim Start noch.
                    dienste.speichereAntrag(null)
                    if (beantragt) aktualisiereHeimat()
                } finally {
                    beschaeftigt = false
                }
            }
        }
        return true
    }

    /** Menü „Profil“. */
    fun profilOeffnen() {
        meldung = null
        ereignis(Ereignis.ProfilOeffnen)
    }

    /** Menü „Heimat ändern“. */
    fun heimatAendern() {
        meldung = null
        ereignis(Ereignis.HeimatAendern)
    }

    /**
     * Menü „Gerätenutzung“: der Wechsel auf ein geteiltes Gerät löscht das Profil; zurück auf das
     * eigene Handy ohne Profil öffnet die Seite „Profil“.
     */
    fun nutzungAendern(neu: Nutzung) {
        if (neu == nutzung) return
        nutzung = neu
        if (neu == Nutzung.GETEILT) {
            profil = null
            dienste?.speichereProfil(null)
            // Geteilte Geräte bekommen keine Alarmierung (Spec „Nur eigene Handys“).
            schalteAlarmierungAus()
        }
        heimat?.let { setzeHeimat(it.copy(nutzung = neu)) }
        ereignis(Ereignis.Eingerichtet(neu))
        if (neu == Nutzung.EIGEN && profil == null) ereignis(Ereignis.ProfilOeffnen)
    }

    /**
     * Zurück (Knopf oder Geste) auf Heimat, Profil und dem Blatt „Ich bin dabei“; nicht, solange
     * eine Anfrage läuft (Antrag, Beitritt), sonst landete ihre Antwort in einer anderen Phase.
     */
    fun zurueck() {
        if (beschaeftigt) return
        meldung = null
        ereignis(Ereignis.Zurueck)
    }

    // Zuhause (Liste „Laufende Einsätze“)

    /** Ziehen zum Aktualisieren. */
    fun aktualisiereZuhause() {
        if (dienste == null || listeLaedt) return
        listeLaedt = true
        viewModelScope.launch {
            try {
                aktualisiereHeimat()
            } finally {
                listeLaedt = false
            }
        }
    }

    /**
     * Freischaltung und Liste von der Heimat: immer `GET …/me` (Freischaltung, bis die Organisation
     * freischaltet, und die Vorgabe für die Vorsichtung), freigeschaltet dazu die Liste (und einmal
     * den Katalog). Ein 401 entzieht
     * nur die Freischaltung und leert die Liste; ein Netzfehler lässt die letzte Liste mit ihrem Stand.
     * Wechselt die Heimat, während eine Antwort unterwegs ist, gilt die Antwort nicht mehr.
     */
    suspend fun aktualisiereHeimat() {
        val dienste = dienste ?: return
        val h = heimat ?: return
        val schluessel = h.schluessel ?: return
        val v = dienste.verbindung(h.server, null, schluessel)
        val gleicheHeimat = { heimat?.server == h.server && heimat?.schluessel == schluessel }
        // Auch freigeschaltet: die Vorgabe der Organisation für die Vorsichtung kommt von hier (LLH-2449).
        val selbst = io { v.selbst() }
        if (!gleicheHeimat()) return
        val geraet = if (selbst.isErfolg) Wire.geraetSelbst(selbst.text) else null
        if (geraet != null) sichtung.setzeVorgabe(geraet.triageMethod)
        if (h.freischaltung != Freischaltung.FREIGESCHALTET) {
            setzeFreischaltung(geraet?.freischaltung ?: h.freischaltung.nachAntwort(selbst.heimatAntwort))
        }
        if (freischaltung != Freischaltung.FREIGESCHALTET || !gleicheHeimat()) return
        if (katalog == null) {
            val rueckmeldung = io { v.katalog() }
            if (!gleicheHeimat()) return
            if (rueckmeldung.isErfolg) katalog = Wire.katalog(rueckmeldung.text)
        }
        val rueckmeldung = io { v.einsaetze() }
        if (!gleicheHeimat()) return
        val liste = if (rueckmeldung.isErfolg) Wire.heimatEinsaetze(rueckmeldung.text) else null
        when {
            liste != null -> {
                einsaetze = liste
                listeStand = Instant.now()
            }
            rueckmeldung.heimatAntwort == HeimatAntwort.ENTZOGEN -> {
                setzeFreischaltung(Freischaltung.ENTZOGEN)
                einsaetze = emptyList()
            }
            // Netz- oder Serverfehler: die letzte Liste bleibt mit ihrem Stand.
            else -> Unit
        }
        ladeAlarme(dienste, h, v)
    }

    // Alarmierung (ADR-0176): Karte, Alarmseite, Antwort und Anmelden aus dem Alarm

    /** Die Karte „Alarmierung“: nur am freigeschalteten eigenen Handy mit Profil. */
    val zeigtAlarmierung: Boolean
        get() = zeigtProfil && freischaltung == Freischaltung.FREIGESCHALTET && heimat?.schluessel != null

    /** Hinweise der Karte, der wichtigste zuerst; nur bei Schalter an. */
    val alarmhinweise: List<String>
        get() = if (!alarmierungAn) {
            emptyList()
        } else {
            listOfNotNull(
                AlarmAnzeige.HINWEIS_MITTEILUNGEN_AUS.takeIf { mitteilungenAus },
                AlarmAnzeige.HINWEIS_AKKU.takeIf { akkuOptimiert },
                AlarmAnzeige.HINWEIS_VOLLBILD.takeIf { vollbildVerboten },
                AlarmAnzeige.HINWEIS_NEUSTART.takeIf { neustartHinweis },
                AlarmAnzeige.HINWEIS_NICHT_VERBUNDEN.takeIf { !alarmVerbunden },
            )
        }

    /** „Probealarm an mich“ nur bei Schalter an und stehendem Gerätestrom. */
    val kannProbealarm: Boolean get() = alarmierungAn && alarmVerbunden

    /** Schalter „Alarmierung empfangen“: speichern, dann den Dienst anstoßen. */
    fun setzeAlarmierung(an: Boolean) {
        val dienste = dienste ?: run {
            alarmierungAn = an
            return
        }
        if (!an) return schalteAlarmierungAus()
        if (!zeigtAlarmierung) return
        dienste.alarmierung = true
        alarmierungAn = true
        neustartHinweis = true
        probeMeldung = null
        dienste.starteAlarmdienst()
    }

    /** „Einstellungen öffnen“ am Hinweis zur Akku-Optimierung. */
    fun oeffneAkkuEinstellungen() {
        dienste?.oeffneAkkuEinstellungen()
    }

    /**
     * Schalter aus der Ablage. Fehlt der Karte die Grundlage (Profil gelöscht, nicht mehr
     * freigeschaltet), geht er aus, statt nur unsichtbar weiterzulaufen.
     */
    private fun uebernimmAlarmierung(dienste: Dienste) {
        if (dienste.alarmierung && !zeigtAlarmierung) schalteAlarmierungAus() else alarmierungAn = dienste.alarmierung
    }

    private fun schalteAlarmierungAus() {
        val dienste = dienste ?: return
        val warAn = alarmierungAn || dienste.alarmierung
        dienste.alarmierung = false
        alarmierungAn = false
        neustartHinweis = false
        probeMeldung = null
        if (!warAn) return
        Alarmstand.liste.value.forEach { dienste.alarmziel.entferne(it.id) }
        Alarmstand.vergessen()
        // Eine offene Seite zeigt keine Knöpfe mehr.
        if (geoeffneteAlarmId != null) alarmBeendet = true
        dienste.stoppeAlarmdienst()
    }

    /** 401 an einer Route der Alarme: Freischaltung entzogen, Alarmierung aus. */
    private fun alarmEntzogen() {
        schalteAlarmierungAus()
        alarmierungAn = false
        setzeFreischaltung(Freischaltung.ENTZOGEN)
    }

    /**
     * `GET me/alarms` (beim Öffnen, im Takt von Zuhause, beim Ziehen): über denselben Schritt wie
     * der Dienst ([Geraeteempfang.uebernimm]), damit ein Alarm genau einmal klingelt.
     */
    private suspend fun ladeAlarme(dienste: Dienste, h: Heimat, v: Verbindung) {
        // Ein Laden, das eine Antwort oder ein Ende überholt hat, einmal noch.
        repeat(2) {
            if (!alarmierungAn) return
            val lauf = Alarmstand.beginneLauf()
            val rueckmeldung = io { v.alarme() }
            // Inzwischen aus- oder umgeschaltet: ein spätes 401 der alten Heimat entzöge sonst die neue.
            if (!alarmierungAn || heimat?.server != h.server || heimat?.schluessel != h.schluessel) return
            if (rueckmeldung.status == 401) return alarmEntzogen()
            val liste = if (rueckmeldung.isErfolg) Wire.alarme(rueckmeldung.text) else null
            if (liste == null) {
                // Statt des Rückfalltexts ohne Ende; der Takt und das Öffnen laden neu.
                if (geoeffneteAlarmId != null && geoeffneterAlarm == null && !alarmBeendet) {
                    alarmMeldung = AlarmAnzeige.HINWEIS_NICHT_VERBUNDEN
                }
                return
            }
            val nachladen = io { Geraeteempfang.uebernimm(v, liste, dienste.alarmziel, System.currentTimeMillis(), lauf) }
            // Die gleiche Liste wie vorher meldet der Fluss nicht.
            gleicheAlarmAb()
            if (!nachladen) return
        }
    }

    /** `GET me/alarms` beim Öffnen der Seite, damit „fehlt“ auch ohne Takt (gekoppelt) „beendet“ heißt. */
    private fun ladeAlarmeZurSeite() {
        val dienste = dienste ?: return
        val h = heimat ?: return
        val schluessel = h.schluessel ?: return
        if (h.freischaltung != Freischaltung.FREIGESCHALTET) return
        viewModelScope.launch { ladeAlarme(dienste, h, dienste.verbindung(h.server, null, schluessel)) }
    }

    /** Tippen auf Mitteilung, Vollbild oder Band: öffnet die Alarmseite; 0 ist der Probealarm. */
    fun oeffneAlarm(id: Long) {
        alarmMeldung = null
        kannErneutAnmelden = false
        alarmBeendet = false
        if (id == 0L) {
            probeGeoeffnet = true
            return
        }
        geoeffneteAlarmId = id
        geoeffneterAlarm = null
        geoeffnetNachLauf = Alarmstand.laeufe()
        gleicheAlarmAb()
        ladeAlarmeZurSeite()
    }

    fun schliesseAlarm() {
        probeGeoeffnet = false
        geoeffneteAlarmId = null
        geoeffneterAlarm = null
        alarmBeendet = false
        alarmMeldung = null
        kannErneutAnmelden = false
    }

    /**
     * Die Liste aus [Alarmstand]; der geöffnete Alarm folgt ihr. Fehlt er, ist er beendet, aber nur
     * mit Ende vom Server oder aus einem Laden, das nach dem Öffnen begann (ein älteres kannte ihn
     * vielleicht noch nicht).
     */
    private fun gleicheAlarmAb() {
        val (lauf, liste) = Alarmstand.stand()
        offeneAlarme = liste
        val id = geoeffneteAlarmId ?: return
        val aktuell = liste.firstOrNull { it.id == id }
        when {
            aktuell != null -> {
                geoeffneterAlarm = aktuell
                alarmBeendet = false
                if (alarmMeldung == AlarmAnzeige.HINWEIS_NICHT_VERBUNDEN) alarmMeldung = null
            }
            Alarmstand.istBeendet(id) || lauf > geoeffnetNachLauf -> alarmBeendet = true
        }
    }

    /** Wie das Gerät gerade gekoppelt ist, für [Alarme.anmelden]. */
    private fun kopplungslage(a: HelferAlarm): Kopplungslage = when {
        !phase.gekoppelt -> Kopplungslage.KEINE
        verbindung?.server == heimat?.server && zustand?.incident?.id == a.incidentId -> Kopplungslage.DIESER_EINSATZ
        else -> Kopplungslage.ANDERER_EINSATZ
    }

    /**
     * „Komme“, „Komme in …“, „Komme nicht“: `POST …/response`, Folge nach [Alarme.antwortfolge];
     * sagt [Alarme.anmelden] ja, gleich das Anmelden am Einsatz des Alarms.
     */
    fun antworte(wahl: Alarmwahl) {
        val a = geoeffneterAlarm ?: return
        if (alarmSendet || alarmBeendet) return
        val sendung = Alarme.sendung(wahl) ?: return
        val dienste = dienste ?: run {
            geoeffneterAlarm = a.copy(response = sendung.response, minutes = sendung.minutes)
            return
        }
        val h = heimat ?: return
        val schluessel = h.schluessel ?: return
        alarmSendet = true
        alarmMeldung = null
        kannErneutAnmelden = false
        viewModelScope.launch {
            try {
                val v = dienste.verbindung(h.server, null, schluessel)
                val rueckmeldung = io { v.antworten(a.id, sendung) }
                when (Alarme.antwortfolge(rueckmeldung.status, rueckmeldung.grund)) {
                    Antwortfolge.FERTIG -> {
                        val beantwortet = a.copy(response = sendung.response, minutes = sendung.minutes)
                        Alarmstand.ersetze(beantwortet)
                        geoeffneterAlarm = beantwortet
                        dienste.alarmziel.entferne(a.id)
                        val (anmelden, hinweis) = Alarme.anmelden(sendung.response, kopplungslage(a))
                        alarmMeldung = hinweis?.let(AlarmAnzeige.ALLE::get)
                        if (anmelden) melde(dienste, h, schluessel, beantwortet)
                    }
                    Antwortfolge.WEG, Antwortfolge.BEENDET -> {
                        alarmBeendet = true
                        Alarmstand.beende(a.id)
                        dienste.alarmziel.entferne(a.id)
                    }
                    Antwortfolge.ENTZOGEN -> alarmEntzogen()
                    Antwortfolge.FEHLER, Antwortfolge.WIEDERHOLEN -> alarmMeldung = AlarmAnzeige.ANTWORT_FEHLER
                }
            } finally {
                alarmSendet = false
            }
        }
    }

    /** „Erneut anmelden“: nur das Anmelden, die Antwort steht schon. */
    fun erneutAnmelden() {
        val a = geoeffneterAlarm ?: return
        val dienste = dienste ?: return
        val h = heimat ?: return
        val schluessel = h.schluessel ?: return
        if (alarmSendet || !kannErneutAnmelden) return
        alarmSendet = true
        kannErneutAnmelden = false
        alarmMeldung = null
        viewModelScope.launch {
            try {
                melde(dienste, h, schluessel, a)
            } finally {
                alarmSendet = false
            }
        }
    }

    /**
     * Anmelden aus dem Alarm: `join` mit `alarm_id`, ohne Ziel, mit dem Profil des Handys;
     * `track` nur mit schon erteiltem Ortungsrecht (die Seite fragt nie). Verbietet die Organisation
     * Ortung, einmal ohne. Danach wie „Ich bin dabei“: Zuhause → Dabei → Kopplung.
     */
    private suspend fun melde(dienste: Dienste, h: Heimat, schluessel: String, a: HelferAlarm) {
        val gesendet = (profil?.pruefe() as? Profilpruefung.Gueltig)?.profil
        if (gesendet == null) {
            alarmMeldung = AlarmAnzeige.ANMELDEN_FEHLGESCHLAGEN
            return
        }
        val v = dienste.verbindung(h.server, null, schluessel)
        var body = Beitreten(Profilsendung.from(gesendet), null, dienste.isOrtungErlaubt, false, alarmId = a.id)
        var rueckmeldung = io { v.beitreten(a.incidentId, body) }
        if (body.track && rueckmeldung.status == 422 && rueckmeldung.grund == ORTUNG_NICHT_ERLAUBT) {
            body = body.copy(track = false)
            rueckmeldung = io { v.beitreten(a.incidentId, body) }
        }
        val (folge, text) = Alarme.anmeldefolge(rueckmeldung.status, rueckmeldung.grund)
        alarmMeldung = text?.let(AlarmAnzeige.ALLE::get)
        kannErneutAnmelden = folge == Anmeldefolge.WIEDERHOLEN
        when (folge) {
            Anmeldefolge.ANGEMELDET -> {
                val cookie = v.cookie
                // Inzwischen anders gekoppelt oder mitten in einer Anmeldung: nicht übernehmen.
                if (cookie == null || !nachZuhause()) {
                    if (cookie != null) verwirf(v)
                    alarmMeldung = AlarmAnzeige.ANMELDEN_FEHLGESCHLAGEN
                    kannErneutAnmelden = true
                    return
                }
                ereignis(Ereignis.DabeiGewaehlt(a.incidentId))
                koppeln(dienste, h.server, cookie, rueckmeldung.text, body.track, gesendet.name, ueberHeimat = true)
            }
            Anmeldefolge.ENTZOGEN -> alarmEntzogen()
            else -> Unit
        }
    }

    /**
     * Führt ohne Kopplung zurück nach Zuhause (Ende, Profil oder Heimat aus dem Menü, Blatt);
     * `false`, wenn das nicht geht (gekoppelt, Einsatz-QR, Ersteinrichtung, ein Beitritt läuft).
     */
    private fun nachZuhause(): Boolean {
        if (beschaeftigt || phase.gekoppelt) return false
        if (phase is Phase.Beendet) ereignis(Ereignis.Weiter)
        val p = phase
        val menue = p is Phase.Dabei ||
            (p is Phase.ProfilBearbeiten && !p.ersteinrichtung) ||
            (p is Phase.HeimatWaehlen && !p.ersteinrichtung)
        if (menue) ereignis(Ereignis.Zurueck)
        return phase == Phase.Zuhause
    }

    /** „Probealarm an mich“: 202 unterwegs, 429 einmal je Minute. */
    fun probealarm() {
        val dienste = dienste ?: return
        val h = heimat ?: return
        val schluessel = h.schluessel ?: return
        if (!kannProbealarm || probeSendet) return
        probeSendet = true
        viewModelScope.launch {
            try {
                val rueckmeldung = io { dienste.verbindung(h.server, null, schluessel).probealarm() }
                probeMeldung = when {
                    rueckmeldung.isErfolg -> AlarmAnzeige.PROBEALARM_UNTERWEGS
                    rueckmeldung.status == 429 -> AlarmAnzeige.PROBEALARM_WARTEN
                    rueckmeldung.status == 401 -> {
                        alarmEntzogen()
                        null
                    }
                    else -> rueckmeldung.meldungHeimat
                }
            } finally {
                probeSendet = false
            }
        }
    }

    // Ich bin dabei (Blatt über Zuhause)

    /** „Ich bin dabei“ an einer Karte: öffnet das Blatt mit leeren Feldern und lädt die Ziele. */
    fun dabei(einsatz: HeimatEinsatz) {
        if (phase != Phase.Zuhause) return
        setzeFormZurueck()
        dabeiEinsatz = einsatz
        ereignis(Ereignis.DabeiGewaehlt(einsatz.id))
        ladeHeimatZiele(einsatz.id)
    }

    /** „Ändern“ am Profil im Blatt: schließt es und öffnet die Seite „Profil“. */
    fun profilAusBlatt() {
        if (phase !is Phase.Dabei) return
        ereignis(Ereignis.Zurueck)
        ereignis(Ereignis.ProfilOeffnen)
    }

    fun ladeHeimatZiele(einsatzId: Long) {
        val dienste = dienste
        if (dienste == null) {
            zielliste = Beispiel.heimatZielliste
            return
        }
        val h = heimat ?: return
        zieleLaden = true
        viewModelScope.launch {
            try {
                val rueckmeldung = io { dienste.verbindung(h.server, null, h.schluessel).heimatZiele(einsatzId) }
                val liste = if (rueckmeldung.isErfolg) Wire.zielliste(rueckmeldung.text) else null
                if (liste != null) {
                    zielliste = liste
                    meldung = null
                } else {
                    meldung = rueckmeldung.meldungHeimat
                    setzeFreischaltung(freischaltung.nachAntwort(rueckmeldung.heimatAntwort))
                }
            } finally {
                zieleLaden = false
            }
        }
    }

    // Profil der Anmeldung (Einsatz-QR und Ich bin dabei)

    /** Ob das Profil des Handys mitgeht (nur lesen); sonst stehen die Felder zur Eingabe. */
    val zeigtProfil: Boolean get() = nutzung == Nutzung.EIGEN && profil != null

    /** Das Profil, das mit der Anmeldung geht, geprüft wie der Server. */
    val anmeldeprofil: Profilpruefung
        get() = profil?.takeIf { zeigtProfil }?.pruefe()
            ?: Profil(eingabeName, eingabeQualifikationen, eingabeTelefon.ifBlank { null }).pruefe()

    /** „Mich orten lassen“ gibt es nur, wenn die Organisation Ortung erlaubt (`tracking_allowed`). */
    val isOrtungWaehlbar: Boolean get() = zielliste?.trackingAllowed == true

    /** „… auch als Person“ gibt es nur mit Personenortung der Organisation. */
    val isPersonWaehlbar: Boolean get() = isOrtungWaehlbar && zielliste?.personTrackingAllowed == true

    fun setzeOrtenLassen(an: Boolean) {
        ortenLassen = an && isOrtungWaehlbar
        if (!ortenLassen) personOrten = false
    }

    /** „… auch als Person“; nur wählbar mit „Mich orten lassen“. */
    fun setzePersonOrten(an: Boolean) {
        personOrten = an && ortenLassen && isPersonWaehlbar
    }

    /** Name für die Knöpfe: ohne Namen kein „Anmelden“ (wie iOS); den Rest prüft [pruefeAnmeldeprofil]. */
    private val hatNamen: Boolean
        get() = (profil?.takeIf { zeigtProfil }?.name ?: eingabeName).isNotBlank()

    /**
     * Prüft das Profil der Anmeldung wie der Server; passt ein Feld nicht, steht der Satz des Kerns
     * in [meldung] (statt eines stumm gesperrten Knopfs) und es geht `false` zurück.
     */
    fun pruefeAnmeldeprofil(): Boolean = when (val pruefung = anmeldeprofil) {
        is Profilpruefung.Gueltig -> true
        is Profilpruefung.Fehler -> {
            meldung = pruefung.text
            false
        }
    }

    /** Einsatz-QR: Name und Ziel sind Pflicht; die übrigen Profilregeln prüft „Anmelden“. */
    val kannAnmelden: Boolean
        get() = phase is Phase.Anmelden && gewaehltesZiel != null && !beschaeftigt && hatNamen

    /** Ich bin dabei: Name Pflicht, ein Ziel nur mit „Mich orten lassen“. */
    val kannBeitreten: Boolean
        get() = phase is Phase.Dabei && zielliste != null && !beschaeftigt && hatNamen &&
            (!ortenLassen || gewaehltesZiel != null)

    private fun setzeFormZurueck() {
        eingabeName = ""
        eingabeQualifikationen = emptyList()
        eingabeTelefon = ""
        gewaehltesZiel = null
        ortenLassen = false
        personOrten = false
        zielliste = null
        meldung = null
    }

    /**
     * „Anmelden“ im Blatt: `POST /api/helper-devices/me/incidents/{id}/join` mit Profil, Ziel und
     * Häkchen; die Kopplung beginnt wie nach dem Einlösen. Der Dienst startet sofort (ohne
     * Ortungswunsch nur zum Empfang).
     */
    fun beitreten() {
        val einsatzId = (phase as? Phase.Dabei)?.einsatzId ?: return
        if (!kannBeitreten || !pruefeAnmeldeprofil()) return
        val gesendet = (anmeldeprofil as Profilpruefung.Gueltig).profil
        val orten = ortenLassen
        val body = Beitreten(Profilsendung.from(gesendet), gewaehltesZiel?.eingabe, orten, orten && personOrten)
        meldung = null
        val dienste = dienste
        if (dienste == null) {
            angemeldetAls = gesendet.name
            ereignis(Ereignis.Eingeloest(orten))
            return
        }
        val h = heimat ?: return
        ortungVerweigert = orten && !dienste.isOrtungErlaubt
        beschaeftigt = true
        viewModelScope.launch {
            try {
                val v = dienste.verbindung(h.server, null, h.schluessel)
                val rueckmeldung = io { v.beitreten(einsatzId, body) }
                val cookie = v.cookie
                if (rueckmeldung.status != 201 || cookie == null) {
                    meldung = rueckmeldung.meldungHeimat
                    setzeFreischaltung(freischaltung.nachAntwort(rueckmeldung.heimatAntwort))
                    return@launch
                }
                if (phase != Phase.Dabei(einsatzId)) return@launch verwirf(v)
                koppeln(dienste, h.server, cookie, rueckmeldung.text, orten, gesendet.name, ueberHeimat = true)
            } finally {
                beschaeftigt = false
            }
        }
    }

    /**
     * Die Phase passt nicht mehr zur Antwort (etwa ein neuer Einsatz-QR, während das Einlösen lief):
     * die Kopplung am Server gleich wieder beenden, nichts speichern.
     */
    private suspend fun verwirf(v: Verbindung) {
        io { v.raus() }
    }

    /** Nach Einlösen oder Beitreten: Sitzung speichern, Kopplung beginnen, Dienst starten. */
    private fun koppeln(
        dienste: Dienste,
        server: ServerAdresse,
        cookie: String,
        text: String,
        orten: Boolean,
        name: String,
        ueberHeimat: Boolean,
    ) {
        dienste.speichern(Sitzung(server, cookie, ueberHeimat))
        kopplungUeberHeimat = ueberHeimat
        // Eine eigene Verbindung für die Kopplung: ohne Geräteschlüssel, nur mit der Sitzung.
        verbindung = dienste.verbindung(server, cookie)
        zustand = Wire.zustand(text)
        angemeldetAls = name
        wechsel {
            ereignis(Ereignis.Eingeloest(orten))
            zustand?.let { ereignis(Ereignis.Zustand(it.state, it.reason, it.rolle)) }
        }
        // Der Dienst startet beim Einlösen immer (ADR-0111), ohne Ortung nur zum Empfang.
        starteOrtung()
    }

    // Einladung lesen (Einsatz-QR)

    /** QR-Inhalt, Deeplink oder eingegebener Link; `false`, wenn es keine Helfer-Einladung ist. */
    fun gescannt(text: String): Boolean {
        val ziel = deuteHelferLink(text)
        if (ziel == null) {
            meldung = Anzeige.KEINE_EINLADUNG
            return false
        }
        if (phase.gekoppelt) {
            ausstehenderScan = ziel
            return true
        }
        uebernimm(ziel)
        return true
    }

    /**
     * „Bild wählen“ am Scanner (LLH-2530): die Texte der QR-Codes im Bild; der passende gilt wie
     * gescannt ([gescannt]), ohne QR-Code [Anzeige.KEIN_QR_IM_BILD].
     */
    fun ausBild(texte: List<String>): Boolean {
        val text = qrAusBild(texte)
        if (text == null) {
            meldung = Anzeige.KEIN_QR_IM_BILD
            return false
        }
        return gescannt(text)
    }

    /**
     * Ein an die App geteiltes Bild (LLH-2531, ADR-0187): die Texte seiner QR-Codes. Ein Org-QR oder
     * eine Helfer-Einladung gilt wie ein Deeplink von außen ([oeffne]), sonst bleibt die Seite mit
     * [Anzeige.KEIN_QR_IM_BILD] bzw. [Anzeige.KEINE_EINLADUNG] stehen.
     */
    fun geteilt(texte: List<String>): Boolean =
        when (val ergebnis = geteiltesBild(texte)) {
            is GeteiltesBild.Oeffnen -> {
                oeffne(ergebnis.text)
                true
            }
            GeteiltesBild.KeinQr -> {
                meldung = Anzeige.KEIN_QR_IM_BILD
                false
            }
            GeteiltesBild.KeineEinladung -> {
                meldung = Anzeige.KEINE_EINLADUNG
                false
            }
        }

    /** Server und Code aus „Code eingeben“; der Server ohne `https://` ist erlaubt. */
    fun eingegeben(server: String, code: String): Boolean {
        val link = Anzeige.eingabeLink(server, code)
        if (link == null || !gescannt(link)) {
            meldung = Anzeige.EINGABE_UNGUELTIG
            return false
        }
        return true
    }

    /**
     * Ein Deeplink `lifeline-helfer://anmelden?server=…#CODE` (Einsatz) oder
     * `lifeline-helfer://heimat?server=…#CODE` (Org-QR aus der Weiche `/helfer-org`, LLH-2456).
     */
    fun oeffne(link: String) {
        val org = deuteOrgLink(link)
        if (org == null) {
            gescannt(link)
            return
        }
        meldung = null
        when (folgeAufOrgLink(phase, heimat?.server, freischaltung, org.server)) {
            OrgLinkFolge.MERKEN -> gemerkterOrgLink = org
            OrgLinkFolge.BEANTRAGEN -> beantrage(org)
            OrgLinkFolge.NICHTS -> Unit
            OrgLinkFolge.RUECKFRAGE -> orgLinkFrage = OrgLinkFrage(org, angemeldet = false)
            OrgLinkFolge.ANGEMELDET -> orgLinkFrage = OrgLinkFrage(org, angemeldet = true)
        }
    }

    /**
     * Antwort auf die Rückfrage eines Org-Links: „Ändern“ geht mit den Knöpfen der Seiten zur Seite
     * „Heimat“ ([schrittZurHeimat]) und beantragt dort wie gescannt.
     */
    fun bestaetigeOrgLink(aendern: Boolean) {
        val frage = orgLinkFrage ?: return
        orgLinkFrage = null
        if (!aendern || frage.angemeldet) return
        repeat(SCHRITTE_ZUR_HEIMAT) {
            when (schrittZurHeimat(phase)) {
                Ereignis.HeimatAendern -> heimatAendern()
                Ereignis.Abgemeldet -> abbrechen()
                Ereignis.Zurueck -> zurueck()
                Ereignis.Weiter -> weiter()
                else -> Unit
            }
        }
        if (phase is Phase.HeimatWaehlen) beantrage(frage.org)
    }

    /** Antwort auf die Rückfrage nach einem neuen Scan während einer Anmeldung. */
    fun bestaetigeNeuenScan(ja: Boolean) {
        val neu = ausstehenderScan ?: return
        ausstehenderScan = null
        if (!ja) return
        viewModelScope.launch {
            rausUndWarten()
            uebernimm(neu)
        }
    }

    private fun uebernimm(ziel: HelferZiel) {
        // Ein Einsatz-QR vor dem Einrichten: ein gemerkter Org-Link verfällt (LLH-2456).
        gemerkterOrgLink = null
        // Auch vor dem Einrichten (Kern); ohne Heimat führt das Ende dann zurück zum Willkommen. Im
        // Blatt und auf der Seite „Profil“ ändert ein Scan nichts.
        ereignis(Ereignis.Gescannt(ziel))
        if (phase !is Phase.Anmelden) return
        einladung = ziel
        setzeFormZurueck()
        ladeZiele()
    }

    fun ladeZiele() {
        val einladung = einladung ?: return
        val dienste = dienste
        if (dienste == null) {
            zielliste = Beispiel.zielliste
            return
        }
        zieleLaden = true
        viewModelScope.launch {
            try {
                val rueckmeldung = io { dienste.verbindung(einladung.server, null).ziele(einladung.code) }
                val liste = if (rueckmeldung.isErfolg) Wire.zielliste(rueckmeldung.text) else null
                if (liste != null) {
                    zielliste = liste
                    meldung = null
                } else {
                    meldung = rueckmeldung.meldung
                }
            } finally {
                zieleLaden = false
            }
        }
    }

    // Anmelden (Einsatz-QR)

    /**
     * „Anmelden“: die Seite hat schon nach den Rechten gefragt (Standort nur mit „Mich orten
     * lassen“); die App löst die Einladung mit dem Profil ein und startet sofort den Dienst (Spec
     * „Ablauf“, Schritt 5: schon beim Einlösen).
     */
    fun anmelden() {
        val ziel = (phase as? Phase.Anmelden)?.ziel ?: return
        val gewaehlt = gewaehltesZiel ?: return
        if (!kannAnmelden || !pruefeAnmeldeprofil()) return
        val gesendet = (anmeldeprofil as Profilpruefung.Gueltig).profil
        val orten = ortenLassen
        meldung = null
        val dienste = dienste
        if (dienste == null) {
            angemeldetAls = gesendet.name
            ereignis(Ereignis.Eingeloest(orten))
            return
        }
        ortungVerweigert = orten && !dienste.isOrtungErlaubt
        beschaeftigt = true
        viewModelScope.launch {
            try {
                val neu = dienste.verbindung(ziel.server, null)
                val einloesung = Einloesung(
                    code = ziel.code,
                    displayName = gesendet.name,
                    profile = Profilsendung.from(gesendet),
                    target = gewaehlt.eingabe,
                    track = orten,
                    trackPerson = orten && personOrten,
                )
                val rueckmeldung = io { neu.einloesen(einloesung) }
                val cookie = neu.cookie
                if (rueckmeldung.status != 201 || cookie == null) {
                    meldung = rueckmeldung.meldung
                    return@launch
                }
                if (phase != Phase.Anmelden(ziel)) return@launch verwirf(neu)
                koppeln(dienste, ziel.server, cookie, rueckmeldung.text, orten, gesendet.name, ueberHeimat = false)
            } finally {
                beschaeftigt = false
            }
        }
    }

    /**
     * „Abbrechen“ vor dem Einlösen (Anmelden oder Blatt): zurück nach Zuhause, nichts gesendet; nicht,
     * solange das Einlösen läuft.
     */
    fun abbrechen() {
        if (beschaeftigt || (phase !is Phase.Anmelden && phase !is Phase.Dabei)) return
        ereignis(Ereignis.Abgemeldet)
        einladung = null
        dabeiEinsatz = null
        setzeFormZurueck()
    }

    /**
     * Startet den Helfer-Dienst aus dem Vordergrund (Einlösen, Fortsetzen, „Ortung wieder
     * starten“): er empfängt immer und ortet, solange [ortet] es verlangt. Ohne Standortrecht
     * bleibt die Ortung aus, die Seite zeigt den Weg in die Einstellungen.
     */
    fun starteOrtung() {
        if (!phase.gekoppelt) return
        val dienste = dienste ?: return
        ortungVerweigert = ortet && !dienste.isOrtungErlaubt
        if (!aktualisiereDienst()) meldung = Anzeige.ORTUNG_NICHT_GESTARTET
    }

    /**
     * Gibt dem Dienst die Vorgabe der aktuellen Phase: orten nur mit Ortungswunsch ([ortet]; sonst
     * allein `remoteMessaging`), empfangen ab `aktiv`. Aus dem Hintergrund erreicht sie nur einen
     * laufenden Dienst; `location` nimmt er dort nur auf, wo Android es zulässt.
     */
    private fun aktualisiereDienst(): Boolean {
        val dienste = dienste ?: return true
        if (!phase.gekoppelt) return true
        val orten = ortet
        val vorgabe = Dienstvorgabe(
            einsatzId = zustand?.incident?.id ?: 0L,
            einsatz = einsatzname,
            ziel = zielname,
            orten = orten,
            empfangen = phase.empfaengt,
            lage = Ortungslage.aus(phase, orten),
            imVordergrund = imVordergrund,
        )
        val gestartet = dienste.starteDienst(vorgabe)
        if (gestartet) {
            dienstLaeuft = true
            // Sofort sichtbar; lässt das System die Ortung doch nicht zu, setzt der Dienst es zurück.
            ortungLaeuft = orten && dienste.isOrtungErlaubt
        }
        return gestartet
    }

    /** Ortung und Empfang aus (Ich bin raus, Ende der Kopplung). */
    private fun beendeDienst() {
        dienste?.stoppeDienst()
        ortungLaeuft = false
        dienstLaeuft = false
    }

    // Ziel ändern (nur unbestätigt)

    /** Ob die Kraft das Ziel noch ändern kann: nur unbestätigt und nur, solange die App den Code kennt. */
    val kannZielAendern: Boolean
        get() = phase == Phase.Unbestaetigt && einladung != null

    fun zielAendern(option: ZielOption) {
        if (!kannZielAendern) return
        val v = verbindung
        if (v == null) {
            if (dienste == null) gewaehltesZiel = option
            return
        }
        beschaeftigt = true
        viewModelScope.launch {
            try {
                val rueckmeldung = io { v.zielAendern(option.eingabe) }
                val neu = if (rueckmeldung.isErfolg) Wire.zustand(rueckmeldung.text) else null
                if (neu != null) {
                    zustand = neu
                    gewaehltesZiel = option
                    // Die Benachrichtigung nennt das neue Ziel.
                    if (dienstLaeuft) aktualisiereDienst()
                } else {
                    meldung = rueckmeldung.meldung
                    reagiere(rueckmeldung)
                }
            } finally {
                beschaeftigt = false
            }
        }
    }

    // Pausieren und Fortsetzen

    /**
     * Pausieren in der App: die Ortung hört sofort auf; der Server erfährt es mit `paused: true`.
     * Erreicht ihn das nicht, holt die nächste Abfrage es nach.
     */
    fun pausieren() {
        if (phase != Phase.Aktiv) return
        ereignis(Ereignis.Pausiert)
        // Die Ortung hört auf, der Empfang läuft weiter.
        aktualisiereDienst()
        ortungLaeuft = false
        val v = verbindung ?: return
        viewModelScope.launch { reagiere(io { v.pausiere(true) }) }
    }

    /** „Fortsetzen“ geht nur in der geöffneten App und nur, wenn der Server zustimmt. */
    fun fortsetzen() {
        if (phase != Phase.Pausiert) return
        val v = verbindung
        if (v == null) {
            if (dienste == null) ereignis(Ereignis.Fortgesetzt)
            return
        }
        beschaeftigt = true
        viewModelScope.launch {
            try {
                val rueckmeldung = io { v.pausiere(false) }
                if (rueckmeldung.isErfolg) {
                    ereignis(Ereignis.Fortgesetzt)
                    starteOrtung()
                } else {
                    meldung = rueckmeldung.meldung
                    reagiere(rueckmeldung)
                }
            } finally {
                beschaeftigt = false
            }
        }
    }

    // Ich bin raus und Ende

    /**
     * „Ich bin raus“ (nach der Rückfrage) und „Abbrechen“ auf „Wartet“: `POST /api/devices/me/leave`
     * beendet die Kopplung und entlässt die Kraft; die App kehrt nach Zuhause zurück (ohne Heimat zum
     * Willkommen). Ortung und Empfang enden in jedem Fall, auch ohne Antwort des Servers.
     */
    fun raus() {
        rausFragen = false
        viewModelScope.launch { rausUndWarten() }
    }

    private suspend fun rausUndWarten() {
        if (!phase.gekoppelt) return
        beschaeftigt = true
        try {
            beendeDienst()
            verbindung?.let { v -> io { v.raus() } }
            wechsel { ereignis(Ereignis.Abgemeldet) }
            weiter()
        } finally {
            beschaeftigt = false
        }
    }

    /** „Weiter“ auf der Seite „Beendet“: nach Zuhause, ohne Heimat zum Willkommen. */
    fun weiter() {
        if (phase !is Phase.Beendet) return
        ereignis(Ereignis.Weiter)
        einladung = null
        dabeiEinsatz = null
        zustand = null
        letzteSendung = null
        verbindungsstand = Verbindungsstand.UNBEKANNT
        naechsterVersuch = null
        angemeldetAls = profil?.name
        setzeFormZurueck()
    }

    // Antworten

    /** Antwort des Servers auf eine Sendung des Ortungsdienstes, mit `reason` des Fehler-Bodys. */
    private suspend fun verarbeite(entscheidung: Entscheidung) {
        when (entscheidung.antwort) {
            Antwort.WEITER, Antwort.WARTEN -> verbindungsstand = Verbindungsstand.VERBUNDEN
            Antwort.WIEDERHOLEN -> verbindungsstand = Verbindungsstand.WIEDERHOLT
            Antwort.VERWERFEN, Antwort.STOPPEN, Antwort.RUHEN, Antwort.OHNE_ORTUNG -> Unit
        }
        antwortet(entscheidung.antwort, entscheidung.grund)
    }

    /**
     * Eine Antwort an die Kopplung in den Automaten. Beendet sie die Kopplung ohne Grund (401,
     * [Antwort.STOPPEN]), fragt die App vorher die Heimat ([endgrundDerHeimat], LLH-2455), damit
     * die Seite „Beendet“ gleich den richtigen Grund zeigt.
     */
    private suspend fun antwortet(antwort: Antwort, grund: String?) {
        val endgrund = if (antwort == Antwort.STOPPEN && phase.gekoppelt) endgrundDerHeimat() else null
        wechsel {
            ereignis(Ereignis.Antwortet(antwort, grund))
            if (endgrund != null) ereignis(Ereignis.EndeErklaert(endgrund))
        }
    }

    /**
     * Der Grund, mit dem die Heimat das Ende der jüngsten Kopplung dieses Geräts gemerkt hat
     * (`last_end_reason` von `GET /api/helper-devices/me`, LLH-2392), höchstens [ENDGRUND_FRIST_MS]
     * lang. Nur für eine Kopplung über „Ich bin dabei“ an dieser Heimat
     * ([Sitzung.ueberHeimat]): sonst stammte der Grund womöglich von einer älteren Kopplung.
     */
    private suspend fun endgrundDerHeimat(): String? {
        val dienste = dienste ?: return null
        val h = heimat ?: return null
        val schluessel = h.schluessel ?: return null
        if (!kopplungUeberHeimat || verbindung?.server != h.server) return null
        val v = dienste.verbindung(h.server, null, schluessel)
        // Die Anfrage selbst lässt sich nicht abbrechen; nach der Frist wartet die App nicht länger.
        val anfrage = viewModelScope.async(io) { v.selbst() }
        val selbst = withTimeoutOrNull(ENDGRUND_FRIST_MS) { anfrage.await() } ?: return null
        return if (selbst.isErfolg) Wire.geraetSelbst(selbst.text)?.lastEndReason else null
    }

    /**
     * Eine Antwort außerhalb der Sendungen: 401, 403 und 404 beenden die Kopplung, ein 403 mit
     * `Ruhegrund` lässt sie ruhen, 403 `tracking_not_requested` nimmt nur den Ortungswunsch (die
     * Wirkung trägt [nachWechsel]).
     */
    private suspend fun reagiere(rueckmeldung: Rueckmeldung) {
        val antwort = rueckmeldung.antwort
        if (antwort !in setOf(Antwort.STOPPEN, Antwort.RUHEN, Antwort.OHNE_ORTUNG) || !phase.gekoppelt) return
        antwortet(antwort, rueckmeldung.grund)
    }

    /**
     * Während der Ruhe: alle [Ruhegrund.PRUEFABSTAND_S] Sekunden den eigenen Zustand holen (eine
     * neue Rolle beendet [Ruhegrund.KEINE_ROLLE]), bei [Ruhegrund.pruefeMitFortsetzen] dazu
     * fortsetzen ohne Position (`{paused: false}`); erst ein angenommenes Fortsetzen beendet die Ruhe.
     */
    private fun starteRuhePruefung() {
        ruhePruefung?.cancel()
        ruhePruefung = null
        if (dienste == null) return
        ruhePruefung = viewModelScope.launch {
            while (isActive) {
                delay(Ruhegrund.PRUEFABSTAND_S * 1_000)
                pruefeRuhe()
            }
        }
    }

    private suspend fun pruefeRuhe() {
        aktualisiereZustand()
        val grund = (phase as? Phase.Ruht)?.grund ?: return
        if (!grund.pruefeMitFortsetzen) return
        val v = verbindung ?: return
        val rueckmeldung = io { v.pausiere(false) }
        if (phase !is Phase.Ruht) return
        when (rueckmeldung.antwort) {
            Antwort.WEITER, Antwort.WARTEN, Antwort.RUHEN, Antwort.STOPPEN, Antwort.OHNE_ORTUNG ->
                antwortet(rueckmeldung.antwort, rueckmeldung.grund)
            Antwort.WIEDERHOLEN, Antwort.VERWERFEN -> Unit
        }
    }

    /**
     * Eigener Zustand vom Server (Abfrage im Vordergrund und nach dem Start der App). Nach einem
     * Neustart führt er die gespeicherte Kopplung in ihre Phase; ein 401 beendet sie ([Grund.ENTFERNT]).
     */
    suspend fun aktualisiereZustand() {
        if (dienste == null) return
        val v = verbindung ?: return
        val rueckmeldung = io { v.zustand() }
        val neu = if (rueckmeldung.isErfolg) Wire.zustand(rueckmeldung.text) else null
        if (neu == null) {
            reagiere(rueckmeldung)
            return
        }
        zustand = neu
        wechsel {
            ereignis(Ereignis.Zustand(neu.state, neu.reason, neu.rolle))
            if (neu.paused && phase == Phase.Aktiv) {
                // Pausiert in der Benachrichtigung, während die App nicht lief.
                ereignis(Ereignis.Pausiert)
                aktualisiereDienst()
                ortungLaeuft = false
            } else if (!neu.paused && phase == Phase.Pausiert) {
                // Die Pause erreichte den Server nicht: nachholen.
                io { v.pausiere(true) }
            }
        }
    }

    /** Führt [block] aus und danach die Wirkungen eines Wechsels von Phase oder Ortungswunsch. */
    private inline fun wechsel(block: () -> Unit) {
        val vorher = phase
        val ortetVorher = ortet
        block()
        nachWechsel(vorher, ortetVorher)
    }

    /**
     * Wirkungen eines Phasenwechsels: Bestätigung melden, Ruhe beginnen und beenden, dem Dienst die
     * neue Vorgabe geben, am Ende alles abräumen. In der Ruhe ortet der Dienst nicht, empfängt aber
     * weiter (ADR-0111); endet sie im Hintergrund, nimmt er `location` nur auf, wo Android es
     * zulässt, sonst startet die Ortung beim nächsten Öffnen. Fällt nur der Ortungswunsch weg (403
     * `tracking_not_requested`), bekommt der Dienst die Vorgabe „nur Empfang“.
     */
    private fun nachWechsel(vorher: Phase, ortetVorher: Boolean) {
        if (phase == vorher && ortet == ortetVorher) return
        if (vorher == Phase.Unbestaetigt && phase.gekoppelt) {
            // Was die Sichtung über die Kopplung vorgemerkt hat, geht jetzt (LLH-2447, E14).
            sichtung.kopplungBestaetigt()
        }
        if (vorher == Phase.Unbestaetigt && phase == Phase.Aktiv) {
            bestaetigungen += 1
        }
        val ruhteVorher = vorher is Phase.Ruht
        if (phase is Phase.Ruht) {
            ortungLaeuft = false
            if (!ruhteVorher) starteRuhePruefung()
        } else if (ruhteVorher) {
            ruhePruefung?.cancel()
            ruhePruefung = null
            if (ortet && !imVordergrund) startNachRuhe = true
        }
        if (phase is Phase.Beendet) {
            raeumeAb()
        } else if (phase.gekoppelt && (dienstLaeuft || imVordergrund)) {
            aktualisiereDienst()
        }
    }

    /** Ende der Kopplung: Dienst, Sitzung und alles der Kopplung weg; Heimat und Profil bleiben. */
    private fun raeumeAb() {
        // Die Abfrage im Vordergrund läuft weiter: ohne Verbindung fragt sie nichts, und eine neue
        // Kopplung braucht sie wieder.
        beendeDienst()
        ruhePruefung?.cancel()
        ruhePruefung = null
        startNachRuhe = false
        dienste?.loeschen()
        verbindung = null
        kopplungUeberHeimat = false
        // Eine Sichtung, die über diese Kopplung ging, ist nicht mehr zustellbar (LLH-2447, E16).
        sichtung.kopplungBeendet()
        Ortungsstand.vergessen()
        Auftragsstand.vergessen()
        auftraege = emptyList()
        offenerAuftrag = null
        schrittFehler = emptyMap()
        freiStand = null
        rueckfrage = null
        rueckfrageText = ""
        rausFragen = false
        // Geteiltes Gerät: die Angaben der Person gehen mit dem Ende.
        setzeFormZurueck()
    }

    // Aufträge

    /** Liste vom Server (im Vordergrund; der Dienst lädt selbst nach jedem Live-Ereignis). */
    suspend fun ladeAuftraege() {
        val dienste = dienste ?: return
        val v = verbindung ?: return
        val rueckmeldung = io { v.auftraege() }
        val liste = if (rueckmeldung.isErfolg) Wire.auftraege(rueckmeldung.text) else null
        if (liste != null) {
            io { dienste.uebernimmAuftraege(liste) }
        } else if (rueckmeldung.status == 401) {
            // Sitzung weg; ein 403 (noch nicht bestätigt) beendet hier nichts.
            reagiere(rueckmeldung)
        }
    }

    /**
     * Knopf am Hinweis auf ein Update (`Aktualisierung.Aktion`): installieren (die App schließt
     * sich), die Systemeinstellung „Unbekannte Apps installieren“ öffnen oder nach einer Sperre des
     * Geräts neu prüfen.
     */
    fun aktualisiere(aktion: Aktualisierung.Aktion) {
        val dienste = dienste ?: return
        when (aktion) {
            Aktualisierung.Aktion.ERLAUBEN -> dienste.oeffneInstallationserlaubnis()
            Aktualisierung.Aktion.INSTALLIEREN -> dienste.updater?.let { viewModelScope.launch { it.installierenAufWunsch() } }
            Aktualisierung.Aktion.ERNEUT_PRUEFEN -> dienste.updater?.let { viewModelScope.launch { it.pruefen(erzwingen = true) } }
        }
    }

    /** Detail eines Auftrags zeigen (aus der Liste oder der Mitteilung) oder schließen (`null`). */
    fun zeigeAuftrag(id: Long?) {
        offenerAuftrag = id
        if (id != null) dienste?.entferneMitteilung(id)
    }

    /**
     * Ein Knopf an einer eigenen Zeile ([zeile], je Zeile eigene Knöpfe, Entscheidung 5): Annehmen
     * sendet sofort, Ablehnen und Erledigt fragen erst ([Auftraege.rueckfrage]).
     */
    fun waehle(a: HelperTask, zeile: HelperTaskRecipient, schritt: Zeilenschritt) {
        if (schritt !in Auftraege.knoepfe(a, zeile) || a.recipients.none { it.id == zeile.id }) return
        if (Auftraege.rueckfrage(schritt) == null) {
            sende(a, zeile, schritt, null)
        } else {
            rueckfrage = OffeneRueckfrage(a.id, zeile.id, schritt)
            rueckfrageText = ""
        }
    }

    /** Neue Eingabe der Rückfrage, höchstens so lang wie erlaubt. */
    fun aendereRueckfrage(text: String) {
        val laengste = rueckfrage?.let { Auftraege.rueckfrage(it.schritt)?.laengste } ?: return
        rueckfrageText = text.take(laengste)
    }

    /** „Abbrechen“ der Rückfrage: nichts wird gesendet. */
    fun verwerfeRueckfrage() {
        rueckfrage = null
        rueckfrageText = ""
    }

    /** Bestätigt die Rückfrage und sendet den Schritt mit der Eingabe. */
    fun bestaetigeRueckfrage() {
        val frage = rueckfrage ?: return
        val text = rueckfrageText
        verwerfeRueckfrage()
        val a = auftraege.firstOrNull { it.id == frage.auftragId } ?: return
        val zeile = a.recipients.firstOrNull { it.id == frage.zeileId } ?: return
        if (frage.schritt !in Auftraege.knoepfe(a, zeile)) return
        sende(a, zeile, frage.schritt, text)
    }

    /**
     * Sendet einen Zeilenschritt (`accept`, `decline`, `done`); die Antwort ersetzt den Auftrag.
     * Ohne Netz oder bei einem Serverfehler steht „Bitte über Funk bestätigen“ unter der Zeile,
     * vorgemerkt wird nichts (ADR-0111); 404 und 422 laden die Liste neu, 422 und 403 zeigen die
     * Meldung des Servers.
     */
    private fun sende(a: HelperTask, zeile: HelperTaskRecipient, schritt: Zeilenschritt, text: String?) {
        if (a.isAufgehoben || sendetGerade != null) return
        schrittFehler = schrittFehler - zeile.id
        val v = verbindung
        if (v == null) {
            // Testzustand: angenommen von diesem Gerät, jetzt.
            if (dienste == null) {
                val neu = Beispiel.nachSchritt(a, zeile.id, schritt, text)
                auftraege = Auftraege.ordnen(auftraege.filter { it.id != a.id } + neu)
            }
            return
        }
        sendetGerade = zeile.id
        viewModelScope.launch {
            try {
                val rueckmeldung = io {
                    when (schritt) {
                        Zeilenschritt.ANNEHMEN -> v.annehmen(a.id, zeile.id)
                        Zeilenschritt.ABLEHNEN -> v.ablehnen(a.id, zeile.id, text)
                        Zeilenschritt.ERLEDIGT -> v.erledigt(a.id, zeile.id, text)
                    }
                }
                val neu = if (rueckmeldung.isErfolg) Wire.auftrag(rueckmeldung.text) else null
                when {
                    neu != null -> io { dienste?.ersetzeAuftrag(neu) }
                    rueckmeldung.status == 404 -> ladeAuftraege()
                    rueckmeldung.status == 422 -> {
                        schrittFehler = schrittFehler + (zeile.id to rueckmeldung.meldung)
                        ladeAuftraege()
                    }
                    rueckmeldung.status == 403 -> schrittFehler = schrittFehler + (zeile.id to rueckmeldung.meldung)
                    rueckmeldung.status == 401 -> reagiere(rueckmeldung)
                    else -> schrittFehler = schrittFehler + (zeile.id to Auftraege.QUITTUNG_FEHLGESCHLAGEN)
                }
            } finally {
                sendetGerade = null
            }
        }
    }

    /**
     * „Frei“ ohne Auftrag (LLH-2156, ein Tipp ohne Rückfrage): meldet Ziel und zugeordnete Person
     * frei. Darunter steht danach „Frei gemeldet“ mit der Uhrzeit; ohne Netz oder bei einem
     * Serverfehler „Bitte über Funk melden“, vorgemerkt wird nichts (wie bei den Zeilenschritten).
     * 409 (ein Auftrag ist inzwischen angenommen) lädt die Liste neu, der Knopf verschwindet.
     */
    fun frei() {
        if (freiSendet) return
        val v = verbindung
        if (v == null) {
            // Testzustand: gemeldet, jetzt.
            if (dienste == null) freiStand = Auftraege.freiGemeldet(Instant.now(), ZoneId.systemDefault())
            return
        }
        freiSendet = true
        freiStand = null
        viewModelScope.launch {
            try {
                val rueckmeldung = io { v.frei() }
                when {
                    rueckmeldung.isErfolg -> freiStand = Auftraege.freiGemeldet(Instant.now(), ZoneId.systemDefault())
                    rueckmeldung.status == 409 -> {
                        freiStand = rueckmeldung.meldung
                        ladeAuftraege()
                    }
                    rueckmeldung.status == 403 -> freiStand = rueckmeldung.meldung
                    rueckmeldung.status == 401 -> reagiere(rueckmeldung)
                    else -> freiStand = Auftraege.FREI_FEHLGESCHLAGEN
                }
            } finally {
                freiSendet = false
            }
        }
    }

    // Anzeige

    val einsatzname: String get() = zustand?.incident?.name ?: "Einsatz"
    val zielname: String get() = zustand?.target?.name ?: gewaehltesZiel?.name ?: "Ohne Ziel"
    val servername: String get() = (einladung?.server ?: verbindung?.server ?: heimat?.server)?.host.orEmpty()

    /** Host der Heimat für den Kopf von Zuhause. */
    val heimatname: String get() = heimat?.server?.host.orEmpty()

    // Testzustand

    private fun zeige(testzustand: Testzustand) {
        if (testzustand == Testzustand.WILLKOMMEN) return
        ereignis(Ereignis.Eingerichtet(Nutzung.EIGEN))
        if (testzustand == Testzustand.HEIMAT) return
        heimat = Beispiel.heimat(Freischaltung.FREIGESCHALTET)
        profil = Beispiel.profil
        angemeldetAls = Beispiel.profil.name
        katalog = Beispiel.katalog
        einsaetze = Beispiel.einsaetze
        listeStand = Instant.now()
        ereignis(Ereignis.HeimatGesetzt(profilNoetig = false))
        when (testzustand) {
            Testzustand.PROFIL -> {
                ereignis(Ereignis.ProfilOeffnen)
                return
            }
            Testzustand.ZUHAUSE_WARTET -> {
                heimat = Beispiel.heimat(Freischaltung.BEANTRAGT)
                einsaetze = null
                listeStand = null
                return
            }
            Testzustand.ZUHAUSE -> return
            Testzustand.ZUHAUSE_LEER -> {
                einsaetze = emptyList()
                return
            }
            in SichtungsModell.TESTZUSTAENDE -> {
                einsaetze = Beispiel.einsaetze.take(1)
                sichtung.zeige(testzustand)
                return
            }
            // Alarmierung (ADR-0176): Karte mit Schalter an, mit Hinweis; Alarmseite offen und beantwortet.
            Testzustand.ALARMIERUNG, Testzustand.ALARMIERUNG_HINWEIS -> {
                einsaetze = Beispiel.einsaetze.take(1)
                alarmierungAn = true
                alarmVerbunden = true
                akkuOptimiert = testzustand == Testzustand.ALARMIERUNG_HINWEIS
                return
            }
            Testzustand.ALARM, Testzustand.ALARM_BEANTWORTET -> {
                zeigeAlarm(if (testzustand == Testzustand.ALARM) Beispiel.alarm else Beispiel.alarm.copy(response = Alarme.COMING_IN, minutes = 10))
                return
            }
            Testzustand.DABEI, Testzustand.DABEI_GETEILT -> {
                if (testzustand == Testzustand.DABEI_GETEILT) {
                    nutzung = Nutzung.GETEILT
                    profil = null
                }
                dabei(Beispiel.einsaetze.first())
                return
            }
            else -> Unit
        }
        val einladung = Beispiel.einladung
        ereignis(Ereignis.Gescannt(einladung))
        this.einladung = einladung
        zielliste = Beispiel.zielliste
        gewaehltesZiel = Beispiel.zielliste.targets.first()
        setzeOrtenLassen(true)
        if (testzustand == Testzustand.ANMELDEN) return
        ereignis(Ereignis.Eingeloest(ortung = true))
        zustand = Beispiel.zustand("unbestaetigt")
        ortungLaeuft = true
        dienstLaeuft = true
        if (testzustand == Testzustand.WARTET) return
        ereignis(Ereignis.Bestaetigt)
        zustand = Beispiel.zustand("aktiv")
        letzteSendung = Instant.now().minusSeconds(12)
        verbindungsstand = Verbindungsstand.VERBUNDEN
        empfangVerbunden = true
        when (testzustand) {
            Testzustand.RAUS -> rausFragen = true
            Testzustand.ALARM_UEBER_BLATT -> {
                rausFragen = true
                zeigeAlarm(Beispiel.alarm)
            }
            Testzustand.PAUSIERT -> {
                ereignis(Ereignis.Pausiert)
                ortungLaeuft = false
            }
            Testzustand.RUHT -> {
                // Bestätigt ohne Ortungsgerät und ohne Person (Entscheidung 7 der Spec).
                ereignis(Ereignis.Zustand("aktiv", null, Rolle(isTracker = false, personId = null)))
                ortungLaeuft = false
            }
            Testzustand.BEENDET -> {
                ereignis(Ereignis.Zustand("beendet", Grund.EINSATZ_BEENDET.wire, Beispiel.zustand("aktiv").rolle))
                ortungLaeuft = false
                dienstLaeuft = false
            }
            Testzustand.AUFTRAEGE -> auftraege = Auftraege.ordnen(Beispiel.auftraege)
            Testzustand.MITTEILUNGEN_AUS -> {
                mitteilungenAus = true
                auftraege = Auftraege.ordnen(Beispiel.auftraege)
            }
            Testzustand.AUFTRAG_OFFEN -> zeigeBeispiel(Beispiel.OFFEN)
            Testzustand.AUFTRAG_ANGENOMMEN -> zeigeBeispiel(Beispiel.ANGENOMMEN)
            Testzustand.AUFTRAG_ABLEHNEN -> {
                zeigeBeispiel(Beispiel.OFFEN)
                rueckfrage = OffeneRueckfrage(Beispiel.OFFEN, Beispiel.OFFEN_EINHEIT, Zeilenschritt.ABLEHNEN)
            }
            Testzustand.AUFTRAG_ERLEDIGEN -> {
                zeigeBeispiel(Beispiel.ANGENOMMEN)
                rueckfrage = OffeneRueckfrage(Beispiel.ANGENOMMEN, Beispiel.ANGENOMMEN_EINHEIT, Zeilenschritt.ERLEDIGT)
                rueckfrageText = "Getränke an Abschnitt Süd übergeben"
            }
            Testzustand.AUFTRAG_ABGELEHNT -> zeigeBeispiel(Beispiel.ABGELEHNT)
            Testzustand.AUFTRAG_ERLEDIGT -> zeigeBeispiel(Beispiel.ERLEDIGT)
            Testzustand.AUFTRAG_AUFGEHOBEN -> zeigeBeispiel(Beispiel.AUFGEHOBEN)
            Testzustand.FREI_GEMELDET -> freiStand = Auftraege.freiGemeldet(Instant.now(), ZoneId.systemDefault())
            Testzustand.SCHRITT_FEHLER -> {
                zeigeBeispiel(Beispiel.OFFEN)
                schrittFehler = mapOf(Beispiel.OFFEN_EINHEIT to Auftraege.QUITTUNG_FEHLGESCHLAGEN)
            }
            else -> Unit
        }
    }

    private fun zeigeAlarm(a: HelferAlarm) {
        alarmierungAn = true
        alarmVerbunden = true
        offeneAlarme = listOf(a)
        geoeffneteAlarmId = a.id
        geoeffneterAlarm = a
    }

    private fun zeigeBeispiel(id: Long) {
        auftraege = Auftraege.ordnen(Beispiel.auftraege)
        offenerAuftrag = id
    }

    /** Baut das Modell für die Activity: echt, oder mit Beispieldaten im Testzustand. */
    class Fabrik(private val testzustand: Testzustand?, private val dienste: () -> Dienste) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = start(testzustand, dienste) as T
    }

    companion object {
        private const val ABFRAGE_MS = 15_000L

        /** Höchstens so viele Schritte bis zur Seite „Heimat“ ([bestaetigeOrgLink]). */
        private const val SCHRITTE_ZUR_HEIMAT = 3

        /** So lange wartet die Seite „Beendet“ höchstens auf den Grund der Heimat ([endgrundDerHeimat]). */
        const val ENDGRUND_FRIST_MS = 3_000L

        /** Takt der Liste „Laufende Einsätze“ im Vordergrund (Plan LLH-2394, Global Constraints). */
        const val LISTE_MS = 30_000L

        /** `reason` der Heimat, wenn die Organisation keine Ortung erlaubt. */
        private const val ORTUNG_NICHT_ERLAUBT = "tracking_not_allowed"

        /** Platzhalter-Code, mit dem „Adresse eingeben“ die Adresse wie einen Einsatz-QR prüft. */
        private const val ADRESSE_PRUEFCODE = "X"

        /** Modell für den Start: im Testzustand ohne Dienste und mit Beispieldaten. */
        fun start(testzustand: Testzustand?, dienste: () -> Dienste): HelferModell =
            if (testzustand != null) HelferModell(null).also { it.zeige(testzustand) } else HelferModell(dienste())
    }
}

/** Eine offene Rückfrage vor [schritt] an der Zeile [zeileId] des Auftrags [auftragId]. */
data class OffeneRueckfrage(val auftragId: Long, val zeileId: Long, val schritt: Zeilenschritt)

/** Beispieldaten für Tests und Bildschirmbilder (gleich wie in der iOS-App). */
object Beispiel {
    val einladung = HelferZiel(ServerAdresse.parse("https://elw.local:8443/"), "AB12CD34")

    /** Heimat der Bilder (Seitenentwurf LLH-2394). */
    fun heimat(freischaltung: Freischaltung) = Heimat(
        server = ServerAdresse.parse("https://hub.musterstadt.example/"),
        nutzung = Nutzung.EIGEN,
        schluessel = "llh_hg_beispiel",
        freischaltung = freischaltung,
        beantragtAm = Instant.now().minusSeconds(32 * 60),
    )

    val profil = Profil("Max Mustermann", listOf("Sanitätshelfer/in", "Betreuungshelfer/in"), "0151 2345678")

    val katalog = listOf(
        Qualifikation(1, "Sanitätshelfer/in"),
        Qualifikation(2, "Betreuungshelfer/in"),
        Qualifikation(3, "Rettungssanitäter/in"),
        Qualifikation(4, "Führerschein C1"),
    )

    /** Beginn [minuten] vor jetzt in der Form des Servers. */
    private fun beginn(minuten: Long): String = jetzt(minuten)

    /** Drei Karten: erreichbar über ein anderes ELW, geführt hier, nur vor Ort per QR (Übungslagen). */
    val einsaetze: List<HeimatEinsatz>
        get() = listOf(
            HeimatEinsatz(1, "ÜBUNG – Starkregen Musterstadt", "Musterstadt, Innenstadt", beginn(95), "ELW 1", relayed = true, reachable = false, relaySupported = true),
            HeimatEinsatz(2, "Sanitätsdienst Stadtfest", "Marktplatz Musterstadt", beginn(40), "diesem Hub", relayed = false, reachable = true, relaySupported = true),
            HeimatEinsatz(3, "Betreuung Notunterkunft Schule Nord", "Musterstadt-Nord", beginn(26 * 60), "ELW 2", relayed = true, reachable = true, relaySupported = false),
        )

    /** Ziele eines Einsatzes der Liste; die Organisation erlaubt Ortung und Personenortung. */
    val heimatZielliste: Zielliste
        get() = zielliste

    val zielliste = Zielliste(
        targets = listOf(
            ZielOption("unit", 1, "San-Trupp 2", "Rotkreuz Musterstadt 72/2", "Sanitätsdienst", "DRK"),
            ZielOption("vehicle", 7, "Rotkreuz Musterstadt 72/83-1", null, "Krankentransport", "DRK"),
            ZielOption("unit", 3, "Betreuungsgruppe", null, "Betreuung", "DRK"),
        ),
        personTrackingAllowed = true,
    )

    /** Neu, mit allen Angaben des Befehlsschemas, eine Zeile an die Einheit: „Annehmen“ und „Ablehnen“. */
    const val OFFEN = 12L
    const val OFFEN_EINHEIT = 120L

    /** Neu, an die Einheit und an dich (je Zeile eigene Knöpfe, Entscheidung 5). */
    const val ZWEI_ZEILEN = 10L
    const val ZWEI_ZEILEN_EINHEIT = 100L
    const val ZWEI_ZEILEN_PERSON = 101L

    /** Angenommen: „Erledigt“. */
    const val ANGENOMMEN = 11L
    const val ANGENOMMEN_EINHEIT = 110L

    const val ERLEDIGT = 8L
    const val ABGELEHNT = 7L
    const val AUFGEHOBEN = 9L

    /** Ein offener Alarm (ADR-0176) mit fester Zeit wie in der iOS-App (UTC wie vom Server). */
    val alarm = HelferAlarm(
        id = 3,
        incidentId = 7,
        keyword = "ÜBUNG – Starkregen Musterstadt",
        location = "Musterstadt, Bauhof Am Markt 4",
        text = "Sandsäcke füllen, Treffpunkt Tor 2",
        triggeredAt = "2026-11-25 13:58:00",
    )

    /** Jetzt in der Form des Servers (UTC, `yyyy-MM-dd HH:mm:ss`). */
    fun jetzt(minus: Long = 0): String =
        java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
            .format(java.time.LocalDateTime.now(java.time.ZoneOffset.UTC).minusMinutes(minus))

    private fun einheit(id: Long) = HelperTaskRecipient(id, "unit", "San-Trupp 2")

    /** Aufträge an San-Trupp 2: neu (mit allen Angaben), neu an zwei Zeilen, angenommen, erledigt, abgelehnt, aufgehoben. */
    val auftraege: List<HelperTask>
        get() = listOf(
            HelperTask(
                id = OFFEN,
                number = 12,
                text = "Verletzte Person am Bereitstellungsraum Nord versorgen",
                situation = "Person gestürzt, ansprechbar, blutende Platzwunde am Kopf.",
                intent = "Erstversorgung, dann Übergabe an den Rettungsdienst.",
                location = "Bereitstellungsraum Nord, Zufahrt Tor 2",
                locationLat = 50.1109,
                locationLon = 8.6821,
                route = "Über Tor 2, dann links am Sanitätszelt vorbei.",
                time = "Sofort",
                means = "Sanitätsrucksack, Trage",
                communication = "Funk Kanal 34, Rufname Abschnitt Nord",
                safety = "Fahrzeugverkehr an der Zufahrt, Warnweste tragen.",
                priority = "dringend",
                deadlineAt = jetzt(-15),
                issuedAt = jetzt(2),
                recipients = listOf(einheit(OFFEN_EINHEIT)),
            ),
            HelperTask(
                id = ZWEI_ZEILEN,
                number = 10,
                text = "Sanitätswache am Haupteingang besetzen",
                location = "Haupteingang Festwiese",
                priority = "normal",
                issuedAt = jetzt(5),
                recipients = listOf(einheit(ZWEI_ZEILEN_EINHEIT), HelperTaskRecipient(ZWEI_ZEILEN_PERSON, "person", "Max Mustermann")),
            ),
            HelperTask(
                id = ANGENOMMEN,
                number = 11,
                text = "Getränke für den Abschnitt Süd an der Ausgabestelle Ost abholen",
                location = "Ausgabestelle Ost",
                priority = "normal",
                issuedAt = jetzt(18),
                execution = "in_progress",
                recipients = listOf(einheit(ANGENOMMEN_EINHEIT).copy(acknowledgedAt = jetzt(16), acknowledgedBy = "Lisa K.", acceptedAt = jetzt(16))),
            ),
            HelperTask(
                id = ERLEDIGT,
                number = 8,
                text = "Person mit Kreislaufproblemen zur Unfallhilfsstelle begleiten",
                location = "Bühne West",
                priority = "dringend",
                issuedAt = jetzt(40),
                execution = "done",
                recipients = listOf(
                    einheit(80).copy(
                        acknowledgedAt = jetzt(39), acknowledgedBy = "Max M., San-Trupp 2", acceptedAt = jetzt(39),
                        doneAt = jetzt(28), report = "Person an UHS übergeben",
                    ),
                ),
            ),
            HelperTask(
                id = ABGELEHNT,
                number = 7,
                text = "Absperrung am Parkplatz P3 unterstützen",
                location = "Parkplatz P3",
                priority = "normal",
                issuedAt = jetzt(50),
                recipients = listOf(
                    einheit(70).copy(
                        acknowledgedAt = jetzt(49), acknowledgedBy = "Max M., San-Trupp 2", declinedAt = jetzt(49),
                        declineReason = "Trupp bei Auftrag 8 gebunden",
                    ),
                ),
            ),
            HelperTask(
                id = AUFGEHOBEN,
                number = 9,
                text = "Sanitätswache am Bühneneingang besetzen",
                priority = "normal",
                issuedAt = jetzt(25),
                cancelledAt = jetzt(20),
                recipients = listOf(einheit(90)),
            ),
        )

    /**
     * Ein Schritt im Testzustand, ohne Server: die Zeile [zeileId] von [a] wie danach (Zeit jetzt);
     * erledigt ist der Auftrag, wenn eine Zeile erledigt und jede erledigt oder abgelehnt ist.
     */
    fun nachSchritt(a: HelperTask, zeileId: Long, schritt: Zeilenschritt, text: String?): HelperTask {
        val jetzt = jetzt()
        val zeilen = a.recipients.map { r ->
            if (r.id != zeileId) return@map r
            val quittiert = r.copy(acknowledgedAt = r.acknowledgedAt ?: jetzt, acknowledgedBy = r.acknowledgedBy ?: "Max M., San-Trupp 2")
            when (schritt) {
                Zeilenschritt.ANNEHMEN -> quittiert.copy(acceptedAt = jetzt)
                Zeilenschritt.ABLEHNEN -> quittiert.copy(declinedAt = jetzt, declineReason = Auftraege.grund(text))
                Zeilenschritt.ERLEDIGT -> quittiert.copy(doneAt = jetzt, report = Auftraege.rueckmeldung(text) ?: "Erledigt")
            }
        }
        val fertig = zeilen.any { it.isErledigt } && zeilen.all { it.isErledigt || it.isAbgelehnt }
        val execution = when {
            fertig -> "done"
            zeilen.any { it.isAngenommen } && a.execution == "open" -> "in_progress"
            else -> a.execution
        }
        return a.copy(recipients = zeilen, execution = execution)
    }

    fun zustand(state: String) = Zustand(
        state = state,
        reason = null,
        incident = Zustand.Einsatz(42, "Stadtfest Musterstadt"),
        target = Zustand.Ziel("unit", 1, "San-Trupp 2"),
        person = if (state == "aktiv") Zustand.Person(5, "Max Mustermann") else null,
        isTracker = true,
        paused = false,
        expiresAt = "2026-11-25 22:00:00",
        serverTime = "2026-11-25 14:00:00",
    )
}

/** Rückfrage eines Org-Links (LLH-2456); [angemeldet]: nur der Hinweis „Das geht erst nach „Ich bin raus““. */
data class OrgLinkFrage(val org: OrgEinladung, val angemeldet: Boolean)
