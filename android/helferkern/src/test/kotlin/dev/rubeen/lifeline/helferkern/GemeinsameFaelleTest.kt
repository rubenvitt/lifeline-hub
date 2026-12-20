package dev.rubeen.lifeline.helferkern

import dev.rubeen.lifeline.kern.ServerAdresse
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable

/**
 * QR, Deeplink, Antwortcodes, Takt, Wiederholung und Sendeplan gegen `src-tauri/faelle/helfer.json`;
 * Live-Strom, Ordnung, Mitteilung, Quittungsstand und Zeilenschritt der Aufträge gegen `helfer-auftrag.json`;
 * Profilprüfung gegen `helfer-profil.json`; Org-QR, Freischaltung, Antworten der Heimat, Automat
 * und Startphase gegen `helfer-einrichtung.json`.
 */
class GemeinsameFaelleTest {
    @Serializable
    private class Datei(
        val deute: List<DeuteFall>,
        val antwort: List<AntwortFall>,
        val takt: List<TaktFall>,
        val wiederholung: List<WiederholungFall>,
        val sendeplan: List<SendeplanFall>,
    )

    @Serializable
    private class Ergebnis(val server: String, val code: String)

    @Serializable
    private class DeuteFall(val beschreibung: String, val eingabe: String, val ergebnis: Ergebnis? = null)

    @Serializable
    private class AntwortFall(
        val beschreibung: String,
        val status: Int,
        val grund: String? = null,
        val entscheidung: String,
    )

    @Serializable
    private class TaktFall(
        val beschreibung: String,
        val seit_letzter_s: Double,
        val bewegt_m: Double,
        val senden: Boolean,
    )

    @Serializable
    private class WiederholungFall(val beschreibung: String, val fehler_in_folge: Int, val abstand_s: Int)

    @Serializable
    private class Schritt(
        val art: String,
        val um_s: Long,
        val gemessen_s: Long? = null,
        val nord_m: Double = 0.0,
        val antwort: String? = null,
        val sendet: Long? = null,
        val fordert_an: Boolean? = null,
    )

    @Serializable
    private class SendeplanFall(val beschreibung: String, val schritte: List<Schritt>)

    private fun datei() = GemeinsameFaelle.load("helfer.json", Datei.serializer())

    @Test
    fun `jeder gemeinsame Fall von deute gilt`() {
        val faelle = datei().deute
        assertTrue(faelle.size >= 20)
        for (fall in faelle) {
            val ziel = deuteHelferLink(fall.eingabe)
            assertEquals(fall.ergebnis?.server, ziel?.server?.text, fall.beschreibung)
            assertEquals(fall.ergebnis?.code, ziel?.code, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von antwort gilt`() {
        val faelle = datei().antwort
        assertTrue(faelle.size >= 10)
        for (fall in faelle) {
            assertEquals(fall.entscheidung, entscheide(fall.status, fall.grund).kennwort, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von takt gilt`() {
        val faelle = datei().takt
        assertTrue(faelle.size >= 8)
        val takt = Takt()
        for (fall in faelle) {
            assertEquals(fall.senden, takt.soll(fall.seit_letzter_s, fall.bewegt_m), fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von wiederholung gilt`() {
        val faelle = datei().wiederholung
        assertTrue(faelle.size >= 7)
        for (fall in faelle) {
            val wiederholung = Wiederholung()
            var abstand = 0
            repeat(fall.fehler_in_folge) { abstand = wiederholung.naechsterAbstandS() }
            assertEquals(fall.abstand_s, abstand, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von sendeplan gilt`() {
        val faelle = datei().sendeplan
        assertTrue(faelle.size >= 10)
        val start = Instant.ofEpochSecond(1_800_000_000)
        for (fall in faelle) {
            val plan = Sendeplan()
            for ((i, schritt) in fall.schritte.withIndex()) {
                val jetzt = start.plusSeconds(schritt.um_s)
                val wo = "${fall.beschreibung}, Schritt ${i + 1} (${schritt.art})"
                val gesendet = when (schritt.art) {
                    "messung" -> {
                        val gemessen = start.plusSeconds(schritt.gemessen_s ?: schritt.um_s)
                        val p = Position(50.0 + schritt.nord_m / 111_195.0, 8.6, 5.0, gemessen)
                        plan.messung(p, jetzt)
                    }
                    "antwort" -> {
                        val antwort = Antwort.entries.single { it.kennwort == schritt.antwort }
                        plan.antwort(antwort, jetzt)
                    }
                    "versuch" -> plan.versuch(jetzt)
                    "lebenszeichen" -> {
                        assertEquals(schritt.fordert_an, plan.lebenszeichen(jetzt), wo)
                        continue
                    }
                    else -> error("unbekannte Art ${schritt.art}")
                }
                val erwartet = schritt.sendet?.let { start.plusSeconds(it) }
                assertEquals(erwartet, gesendet?.recordedAt, wo)
            }
        }
    }

    /** Jede Entscheidung kommt in den Fällen vor; ein neuer Fall der Enum ohne JSON-Fall fiele sonst nicht auf. */
    @Test
    fun `die Faelle decken jede Entscheidung`() {
        val genannt = datei().antwort.map { it.entscheidung }.toSet()
        assertEquals(Antwort.entries.map { it.kennwort }.toSet(), genannt)
    }

    // Aufträge (ADR-0111) gegen `src-tauri/faelle/helfer-auftrag.json`; `nutzlast` gilt nur für iOS.

    @Serializable
    private class AuftragsDatei(
        val sse: List<SseFall>,
        val ordnung: List<OrdnungFall>,
        val mitteilung: List<MitteilungFall>,
        val quittungsstand: List<StandFall>,
        val quittungstext: List<TextFall>,
        val erinnerung: Erinnerung,
        val schritt: List<SchrittFall>,
        val karte: List<KarteFall>,
    )

    @Serializable
    private class KarteErwartung(val apple: String, val geo: String)

    /** Abschnitt `karte` (LLH-2163): Kartensprung vom Ort; Android prüft `geo`. */
    @Serializable
    private class KarteFall(val beschreibung: String, val auftrag: HelperTask, val erwartet: KarteErwartung? = null)

    @Serializable
    private class SchrittErwartung(val stand: String, val knoepfe: List<String>)

    @Serializable
    private class SchrittFall(val beschreibung: String, val auftrag: HelperTask, val erwartet: SchrittErwartung)

    @Serializable
    private class Erinnerung(val nach_s: List<Long>, val praefix: String, val faelle: List<ErinnerungFall>)

    @Serializable
    private class ErinnerungFall(
        val beschreibung: String,
        val auftrag: HelperTask,
        val gemeldete_stufe: Int,
        val jetzt: String,
        val erwartet: Int? = null,
    )

    @Serializable
    private class SseEreignis(val art: String, val task_id: Long? = null)

    @Serializable
    private class SseFall(val beschreibung: String, val eingabe: String, val ereignisse: List<SseEreignis>)

    @Serializable
    private class OrdnungFall(val beschreibung: String, val auftraege: List<HelperTask>, val erwartet: List<Long>)

    @Serializable
    private class MitteilungFall(
        val beschreibung: String,
        val auftrag: HelperTask,
        val bereits_gemeldet: List<Long>,
        val jetzt: String,
        val erwartet: Boolean,
    )

    @Serializable
    private class Stand(val stand: String, val um: String? = null, val von: String? = null)

    @Serializable
    private class StandFall(val beschreibung: String, val auftrag: HelperTask, val erwartet: Stand)

    @Serializable
    private class TextErwartung(val eigen: Boolean, val text: String? = null)

    @Serializable
    private class TextFall(
        val beschreibung: String,
        val empfaenger: HelperTaskRecipient,
        val eigener_name: String,
        val erwartet: TextErwartung,
    )

    private fun auftraege() = GemeinsameFaelle.load("helfer-auftrag.json", AuftragsDatei.serializer())

    private fun SseEreignis.alsEreignis(): LiveEreignis = when (art) {
        "auftrag" -> LiveEreignis.Auftrag(task_id ?: error("auftrag ohne task_id"))
        "lebenszeichen" -> LiveEreignis.Lebenszeichen
        "unbekannt" -> LiveEreignis.Unbekannt
        else -> error("unbekannte Art $art")
    }

    @Test
    fun `jeder gemeinsame Fall von sse gilt`() {
        val faelle = auftraege().sse
        assertTrue(faelle.size >= 5)
        for (fall in faelle) {
            assertEquals(fall.ereignisse.map { it.alsEreignis() }, SseLeser().text(fall.eingabe), fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von ordnung gilt`() {
        val faelle = auftraege().ordnung
        assertTrue(faelle.isNotEmpty())
        for (fall in faelle) {
            assertEquals(fall.erwartet, Auftraege.ordnen(fall.auftraege).map { it.id }, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von mitteilung gilt`() {
        val faelle = auftraege().mitteilung
        assertTrue(faelle.size >= 6)
        for (fall in faelle) {
            val jetzt = Wire.serverzeit(fall.jetzt) ?: error("jetzt unlesbar: ${fall.jetzt}")
            val soll = Auftraege.sollMitteilen(fall.auftrag, fall.bereits_gemeldet.toSet(), jetzt.toEpochMilli())
            assertEquals(fall.erwartet, soll, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von erinnerung gilt`() {
        val e = auftraege().erinnerung
        assertEquals(e.nach_s.map { it * 1_000 }, Auftraege.ERINNERUNG_NACH_MS)
        assertEquals(e.praefix, Auftraege.ERINNERUNG)
        assertTrue(e.faelle.size >= 6)
        for (fall in e.faelle) {
            val jetzt = Wire.serverzeit(fall.jetzt) ?: error("jetzt unlesbar: ${fall.jetzt}")
            val faellig = Auftraege.erinnerungFaellig(fall.auftrag, fall.gemeldete_stufe, jetzt.toEpochMilli())
            assertEquals(fall.erwartet, faellig, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von quittungsstand gilt`() {
        val faelle = auftraege().quittungsstand
        assertTrue(faelle.size >= 3)
        for (fall in faelle) {
            val erwartet = when (fall.erwartet.stand) {
                "offen" -> Quittungsstand.Offen
                "quittiert" -> Quittungsstand.Quittiert(fall.erwartet.um ?: error("ohne um"), fall.erwartet.von)
                "aufgehoben" -> Quittungsstand.Aufgehoben
                else -> error("unbekannter Stand ${fall.erwartet.stand}")
            }
            assertEquals(erwartet, Auftraege.stand(fall.auftrag), fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von quittungstext gilt`() {
        val faelle = auftraege().quittungstext
        assertTrue(faelle.size >= 5)
        val utc = java.time.ZoneOffset.UTC
        for (fall in faelle) {
            val r = fall.empfaenger
            val stand = r.acknowledgedAt?.let { Quittungsstand.Quittiert(it, r.acknowledgedBy) } ?: Quittungsstand.Offen
            assertEquals(fall.erwartet.eigen, Auftraege.isEigeneQuittung(r, fall.eigener_name), fall.beschreibung)
            assertEquals(fall.erwartet.text, Auftraege.quittungstext(stand, fall.eigener_name, utc), fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von schritt gilt`() {
        val faelle = auftraege().schritt
        assertTrue(faelle.size >= 8)
        for (fall in faelle) {
            val stand = Auftraege.zeilenstand(fall.auftrag)
            assertEquals(fall.erwartet.stand, stand.wire, fall.beschreibung)
            assertEquals(fall.erwartet.knoepfe, Auftraege.knoepfe(stand).map { it.wire }, fall.beschreibung)
            assertEquals(fall.erwartet.knoepfe, Auftraege.knoepfe(fall.auftrag, fall.auftrag.recipients.first()).map { it.wire }, fall.beschreibung)
        }
    }

    /** Jeder Zeilenstand kommt in den Fällen vor. */
    @Test
    fun `die Faelle von schritt decken jeden Stand`() {
        val genannt = auftraege().schritt.map { it.erwartet.stand }.toSet()
        assertEquals(Zeilenstand.entries.map { it.wire }.toSet(), genannt)
    }

    @Test
    fun `jeder gemeinsame Fall von karte gilt`() {
        val faelle = auftraege().karte
        assertTrue(faelle.size >= 8)
        for (fall in faelle) {
            assertEquals(fall.erwartet?.geo, Auftraege.kartenlink(fall.auftrag), fall.beschreibung)
        }
    }

    // Profil und Einrichtung (LLH-2394) gegen `helfer-profil.json` und `helfer-einrichtung.json`.

    @Serializable
    private class ProfilDaten(val name: String, val qualifications: List<String>, val phone: String? = null) {
        val profil: Profil get() = Profil(name, qualifications, phone)
    }

    @Serializable
    private class ProfilFall(
        val name: String,
        val eingabe: ProfilDaten,
        val ergebnis: ProfilDaten? = null,
        val feld: String? = null,
    )

    @Serializable
    private class ProfilDatei(val faelle: List<ProfilFall>)

    @Test
    fun `jeder gemeinsame Fall von profil gilt`() {
        val faelle = GemeinsameFaelle.load("helfer-profil.json", ProfilDatei.serializer()).faelle
        assertTrue(faelle.size >= 30)
        for (fall in faelle) {
            when (val pruefung = fall.eingabe.profil.pruefe()) {
                is Profilpruefung.Gueltig -> {
                    assertEquals(fall.ergebnis?.profil, pruefung.profil, fall.name)
                    assertNull(fall.feld, fall.name)
                }
                is Profilpruefung.Fehler -> {
                    assertNull(fall.ergebnis, "${fall.name}: ${pruefung.text}")
                    assertEquals(fall.feld, pruefung.feld.wire, fall.name)
                }
            }
        }
    }

    /** Jedes Feld kommt als abgewiesenes Feld in den Fällen vor. */
    @Test
    fun `die Faelle von profil decken jedes Feld`() {
        val genannt = GemeinsameFaelle.load("helfer-profil.json", ProfilDatei.serializer()).faelle.mapNotNull { it.feld }.toSet()
        assertEquals(Profilfeld.entries.map { it.wire }.toSet(), genannt)
    }

    @Serializable
    private class EinrichtungsDatei(
        val deute_org: List<OrgFall>,
        val eingabe_org: List<OrgEingabeFall>,
        val aus_bild: List<BildFall>,
        val geteilt: List<GeteiltFall>,
        val freischaltung: List<FreischaltungFall>,
        val antwort_heimat: List<HeimatFall>,
        val automat: List<AutomatFall>,
        val startphase: List<StartFall>,
        val org_link: List<OrgLinkFall>,
        val weg_zur_heimat: List<WegFall>,
        val ende_erklaert: List<EndeFall>,
    )

    @Serializable
    private class OrgLinkFall(
        val name: String,
        val phase: String,
        val heimat: String? = null,
        val freischaltung: String,
        val server: String,
        val folge: String,
    )

    @Serializable
    private class WegFall(val start: String, val ende: String)

    @Serializable
    private class EndeFall(val name: String, val grund: String?, val last_end_reason: String?, val ergebnis: String?)

    @Serializable
    private class OrgFall(val text: String, val server: String? = null, val code: String? = null)

    @Serializable
    private class OrgEingabeFall(val adresse: String, val code: String, val server: String? = null, val ergebnis_code: String? = null)

    @Serializable
    private class BildFall(val texte: List<String>, val text: String? = null)

    @Serializable
    private class GeteiltFall(val texte: List<String>, val ergebnis: String, val text: String? = null)

    @Serializable
    private class FreischaltungFall(val state: String? = null, val wert: String? = null)

    @Serializable
    private class HeimatFall(val status: Int, val reason: String? = null, val wert: String)

    @Serializable
    private class AutomatFall(val name: String, val start: String, val ereignisse: List<String>, val ende: String)

    @Serializable
    private class StartFall(val eingerichtet: Boolean, val gekoppelt: Boolean, val antrag_offen: Boolean = false, val phase: String)

    private fun einrichtung() = GemeinsameFaelle.load("helfer-einrichtung.json", EinrichtungsDatei.serializer())

    /** Einsatz-QR des Ereignisses `gescannt` und der Startphase `anmelden`. */
    private val einsatzQr = HelferZiel(ServerAdresse.parse("https://elw.local:8443"), "AB12CD34")

    /** Name der Phase in den Fällen; Pausiert und Ruht kommen dort nicht vor. */
    private fun Phase.kennwort(): String = when (this) {
        Phase.Einrichten -> "einrichten"
        is Phase.HeimatWaehlen -> "heimat_waehlen"
        is Phase.ProfilBearbeiten -> "profil_bearbeiten"
        Phase.Zuhause -> "zuhause"
        is Phase.Dabei -> "dabei"
        is Phase.Anmelden -> "anmelden"
        Phase.Unbestaetigt -> "unbestaetigt"
        Phase.Aktiv -> "aktiv"
        Phase.Pausiert -> "pausiert"
        is Phase.Ruht -> "ruht"
        is Phase.Beendet -> "beendet"
    }

    /** Startphase nach dem `zweck` der Fälle. */
    private fun phaseAus(name: String): Phase = when (name) {
        "einrichten" -> Phase.Einrichten
        "heimat_waehlen" -> Phase.HeimatWaehlen(ersteinrichtung = false)
        "profil_bearbeiten" -> Phase.ProfilBearbeiten(ersteinrichtung = false)
        "zuhause" -> Phase.Zuhause
        "dabei" -> Phase.Dabei(einsatzId = 1)
        "anmelden" -> Phase.Anmelden(einsatzQr)
        "unbestaetigt" -> Phase.Unbestaetigt
        "aktiv" -> Phase.Aktiv
        "beendet" -> Phase.Beendet(Grund.ABGEMELDET)
        else -> error("unbekannte Phase $name")
    }

    private fun ereignis(name: String): Ereignis = when (name) {
        "eingerichtet_eigen" -> Ereignis.Eingerichtet(Nutzung.EIGEN)
        "eingerichtet_geteilt" -> Ereignis.Eingerichtet(Nutzung.GETEILT)
        "heimat_gesetzt" -> Ereignis.HeimatGesetzt(profilNoetig = false)
        "heimat_gesetzt_profil" -> Ereignis.HeimatGesetzt(profilNoetig = true)
        "profil_gespeichert" -> Ereignis.ProfilGespeichert
        "profil_oeffnen" -> Ereignis.ProfilOeffnen
        "heimat_aendern" -> Ereignis.HeimatAendern
        "dabei" -> Ereignis.DabeiGewaehlt(einsatzId = 1)
        "gescannt" -> Ereignis.Gescannt(einsatzQr)
        "eingeloest" -> Ereignis.Eingeloest(ortung = true)
        "abgemeldet" -> Ereignis.Abgemeldet
        "zurueck" -> Ereignis.Zurueck
        "weiter" -> Ereignis.Weiter
        else -> error("unbekanntes Ereignis $name")
    }

    @Test
    fun `jeder gemeinsame Fall von deute_org gilt`() {
        val faelle = einrichtung().deute_org
        assertTrue(faelle.size >= 12)
        for (fall in faelle) {
            val einladung = deuteOrgLink(fall.text)
            assertEquals(fall.server, einladung?.server?.text, fall.text)
            assertEquals(fall.code, einladung?.code, fall.text)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von eingabe_org gilt`() {
        val faelle = einrichtung().eingabe_org
        assertTrue(faelle.size >= 8)
        for (fall in faelle) {
            val einladung = orgEingabeLink(fall.adresse, fall.code)?.let(::deuteOrgLink)
            assertEquals(fall.server, einladung?.server?.text, "${fall.adresse} ${fall.code}")
            assertEquals(fall.ergebnis_code, einladung?.code, "${fall.adresse} ${fall.code}")
        }
    }

    @Test
    fun `jeder gemeinsame Fall von aus_bild gilt`() {
        val faelle = einrichtung().aus_bild
        assertTrue(faelle.size >= 5)
        for (fall in faelle) {
            assertEquals(fall.text, qrAusBild(fall.texte), "${fall.texte}")
        }
    }

    @Test
    fun `jeder gemeinsame Fall von geteilt gilt`() {
        val faelle = einrichtung().geteilt
        assertTrue(faelle.size >= 7)
        for (fall in faelle) {
            val erwartet = when (fall.ergebnis) {
                "oeffnen" -> GeteiltesBild.Oeffnen(requireNotNull(fall.text))
                "kein_qr" -> GeteiltesBild.KeinQr
                "keine_einladung" -> GeteiltesBild.KeineEinladung
                else -> error("unbekanntes Ergebnis ${fall.ergebnis}")
            }
            assertEquals(erwartet, geteiltesBild(fall.texte), "${fall.texte}")
        }
    }

    @Test
    fun `jeder gemeinsame Fall von freischaltung gilt`() {
        val faelle = einrichtung().freischaltung
        assertTrue(faelle.size >= 4)
        for (fall in faelle) {
            assertEquals(fall.wert, Freischaltung.ausWire(fall.state)?.wert, "${fall.state}")
        }
    }

    @Test
    fun `jeder gemeinsame Fall von antwort_heimat gilt`() {
        val faelle = einrichtung().antwort_heimat
        assertTrue(faelle.size >= 12)
        for (fall in faelle) {
            assertEquals(fall.wert, entscheideHeimat(fall.status, fall.reason).kennwort, "${fall.status} ${fall.reason}")
        }
    }

    /** Jede Antwort der Heimat kommt in den Fällen vor. */
    @Test
    fun `die Faelle von antwort_heimat decken jede Antwort`() {
        val genannt = einrichtung().antwort_heimat.map { it.wert }.toSet()
        assertEquals(HeimatAntwort.entries.map { it.kennwort }.toSet(), genannt)
    }

    @Test
    fun `jeder gemeinsame Fall von automat gilt`() {
        val faelle = einrichtung().automat
        assertTrue(faelle.size >= 20)
        for (fall in faelle) {
            val anmeldung = Anmeldung(phaseAus(fall.start), eingerichtet = fall.start != "einrichten")
            fall.ereignisse.forEach { anmeldung.verarbeite(ereignis(it)) }
            assertEquals(fall.ende, anmeldung.phase.kennwort(), fall.name)
        }
    }

    /** Jede Phase der Einrichtung und jedes Ereignis kommen in den Fällen vor. */
    @Test
    fun `die Faelle von automat decken jede Phase und jedes Ereignis`() {
        val faelle = einrichtung().automat
        val phasen = faelle.flatMap { listOf(it.start, it.ende) }.toSet()
        assertEquals(
            setOf(
                "einrichten", "heimat_waehlen", "profil_bearbeiten", "zuhause", "dabei", "anmelden",
                "unbestaetigt", "aktiv", "beendet",
            ),
            phasen,
        )
        assertEquals(
            setOf(
                "eingerichtet_eigen", "eingerichtet_geteilt", "heimat_gesetzt", "heimat_gesetzt_profil",
                "profil_gespeichert", "profil_oeffnen", "heimat_aendern", "dabei", "gescannt", "eingeloest",
                "abgemeldet", "zurueck", "weiter",
            ),
            faelle.flatMap { it.ereignisse }.toSet(),
        )
    }

    @Test
    fun `jeder gemeinsame Fall von org_link gilt`() {
        val faelle = einrichtung().org_link
        assertTrue(faelle.size >= 12)
        for (fall in faelle) {
            val freischaltung = Freischaltung.entries.first { it.wert == fall.freischaltung }
            val folge = folgeAufOrgLink(
                phaseAus(fall.phase),
                fall.heimat?.let(ServerAdresse::parse),
                freischaltung,
                ServerAdresse.parse(fall.server),
            )
            assertEquals(fall.folge, folge.kennwort, fall.name)
        }
        assertEquals(OrgLinkFolge.entries.map { it.kennwort }.toSet(), faelle.map { it.folge }.toSet())
    }

    @Test
    fun `jeder gemeinsame Fall von weg_zur_heimat gilt`() {
        val faelle = einrichtung().weg_zur_heimat
        assertTrue(faelle.size >= 6)
        for (fall in faelle) {
            val anmeldung = Anmeldung(phaseAus(fall.start), eingerichtet = true)
            repeat(5) { schrittZurHeimat(anmeldung.phase)?.let(anmeldung::verarbeite) }
            assertEquals(fall.ende, anmeldung.phase.kennwort(), fall.start)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von startphase gilt`() {
        val faelle = einrichtung().startphase
        assertEquals(7, faelle.size)
        for (fall in faelle) {
            val phase = startphase(fall.eingerichtet, fall.gekoppelt, fall.antrag_offen)
            assertEquals(fall.phase, phase.kennwort(), "${fall.eingerichtet} ${fall.gekoppelt} ${fall.antrag_offen}")
            if (fall.phase == "profil_bearbeiten") assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), phase)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von ende_erklaert gilt`() {
        val faelle = einrichtung().ende_erklaert
        assertTrue(faelle.size >= 8)
        val phase = { grund: String? -> grund?.let { Phase.Beendet(Grund.ausWire(it)!!) } ?: Phase.Aktiv }
        for (fall in faelle) {
            val a = Anmeldung(phase(fall.grund), eingerichtet = true)
            a.verarbeite(Ereignis.EndeErklaert(fall.last_end_reason))
            assertEquals(phase(fall.ergebnis), a.phase, fall.name)
        }
    }
}
