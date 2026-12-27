package dev.rubeen.lifeline.helferkern

import java.time.Duration
import java.time.Instant
import java.time.format.DateTimeParseException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

// Rückkanal vom Hub (Zunder LLH-2451, Entwurf R1–R7 in `/mnt/project-files/LLH-2451/entwurf.md`;
// Server: `crates/lifeline-fachmodule/src/helfer/sichtung_stand.rs`). Verbunden holt die App den Stand ihrer eigenen Patienten
// im Hub ab (`POST …/triage/state`): die aktuelle Sichtung im Hub, Storno und Verbleib. Gemeinsame
// Fälle: `src-tauri/faelle/helfer-sichtung.json` („stand“); Gegenstück zu
// `ios/HelferKern/…/SichtungStand.swift`.

/** Verbleib laut Hub (`whereabouts`). */
@Serializable
enum class Hubverbleib(val wert: String) {
    @SerialName("present") VOR_ORT("present"),
    @SerialName("transported") ABTRANSPORTIERT("transported"),
    @SerialName("discharged") ABGEMELDET("discharged"),
    @SerialName("missing") VERMISST("missing"),
    ;

    companion object {
        fun from(wert: String): Hubverbleib? = entries.firstOrNull { it.wert == wert }
    }
}

/** Stand eines Patienten im Hub, zuletzt abgeholt (`hub_state`). Zeiten auf der Uhr dieses Handys. */
@Serializable
data class Hubstand(
    @SerialName("registration_number") val registrierNr: String,
    /** Kategorie der aktuellen Sichtung im Hub; `null` = dort nicht gesichtet. */
    @SerialName("category") val kategorie: Sichtungskategorie? = null,
    @SerialName("triaged_at") @Serializable(with = InstantAlsText::class) val gesichtet: Instant? = null,
    /** Die aktuelle Sichtung im Hub stammt von diesem Handy. */
    @SerialName("own") val eigene: Boolean,
    @SerialName("cancelled") val storniert: Boolean,
    @SerialName("whereabouts") val verbleib: Hubverbleib,
    /** Der Hub nimmt neue Sichtungen dieses Patienten an (nicht storniert, noch vor Ort). */
    @SerialName("accepts_triage") val nimmtSichtung: Boolean,
    @SerialName("fetched_at") @Serializable(with = InstantAlsText::class) val abgeholt: Instant,
)

/**
 * Ein Patient der Antwort (`patients[]`); Zeiten, Kategorie und Verbleib roh, damit ein neuer Wert
 * des Servers die Antwort nicht unlesbar macht.
 */
@Serializable
data class Standeingang(
    @SerialName("client_id") val clientId: String,
    @SerialName("registration_number") val registrierNr: String,
    @SerialName("category") val kategorie: String? = null,
    @SerialName("triaged_at") val gesichtet: String? = null,
    @SerialName("own") val eigene: Boolean,
    @SerialName("cancelled") val storniert: Boolean,
    @SerialName("whereabouts") val verbleib: String,
    @SerialName("accepts_triage") val nimmtSichtung: Boolean,
)

/** Antwort des Abholens (200). [serverZeit] rechnet die Zeiten auf die Uhr des Handys um. */
@Serializable
data class Standantwort(
    @SerialName("server_time") val serverZeit: String,
    @SerialName("patients") val patienten: List<Standeingang>,
) {
    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        /** `null`, wenn der Body keine Antwort des Abholens ist. */
        fun dekodiert(text: String): Standantwort? =
            try {
                json.decodeFromString(serializer(), text).takeIf { zeit(it.serverZeit) != null }
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }

        internal fun zeit(text: String?): Instant? =
            try {
                text?.let(Instant::parse)
            } catch (_: DateTimeParseException) {
                null
            }
    }
}

/** Body von `POST …/triage/state` (`StandBody` am Server). */
@Serializable
data class Standbody(@SerialName("patients") val patienten: List<Patient>) {
    @Serializable
    data class Patient(
        @SerialName("client_id") val clientId: String,
        @SerialName("triage_ids") val sichtungen: List<String>,
    )
}

/** Ein Abholen samt der Verbindung, für die es gilt. */
data class Standauftrag(val body: Standbody, val weg: Sendeweg, val server: String, val einsatzId: Long) {
    fun kodiert(): String = Json.encodeToString(Standbody.serializer(), body)
}

/** Im Hub storniert; vor dem ersten Abholen zählt die Quittung. */
val Sichtungspatient.isStorniert: Boolean get() = hubstand?.storniert ?: (quittung?.ergebnis == Hubergebnis.STORNIERT)

/** Laut Hub nicht mehr vor Ort (abtransportiert, abgemeldet, vermisst); `null` = vor Ort oder unbekannt. */
val Sichtungspatient.verbleib: Hubverbleib?
    get() {
        val h = hubstand ?: return null
        return if (h.storniert || h.verbleib == Hubverbleib.VOR_ORT) null else h.verbleib
    }

/** Nimmt der Hub eine neue Sichtung an (R4); ohne Stand zählt die Quittung. */
val Sichtungspatient.nimmtSichtung: Boolean
    get() {
        hubstand?.let { return it.nimmtSichtung }
        val q = quittung ?: return true
        return q.ergebnis != Hubergebnis.STORNIERT && q.ergebnis != Hubergebnis.NICHT_ANWESEND
    }

/** Die jüngste Sichtung im Hub ist eine fremde und jünger als die letzte eigene (R1). */
val Sichtungspatient.isKategorieVomHub: Boolean
    get() {
        val h = hubstand ?: return false
        if (h.eigene) return false
        val zeit = h.gesichtet ?: return false
        val eigene = sichtungen.lastOrNull()?.zeitpunkt ?: return true
        return zeit.isAfter(eigene)
    }

/** Kategorie, die gilt: die jüngere, wie im Hub (R1). */
val Sichtungspatient.geltendeKategorie: Sichtungskategorie?
    get() = if (isKategorieVomHub) hubstand?.kategorie else kategorie

/**
 * Der Body aus allen quittierten Patienten; `null` ohne Verbindung, nicht verbunden oder ohne
 * Quittung (R6). Über das ELW (LLH-2450) antwortet der Hub aus seinem Spiegel (LLH-2608), meldet
 * sich das ELW nicht, mit 202 (`Vermittelt`, der letzte Stand bleibt).
 */
fun Sichtungslage.standauftrag(): Standauftrag? {
    val v = verbindung ?: return null
    if (v.stand != Verbindungsstand.VERBUNDEN) return null
    val patienten = patienten.filter { it.quittung != null }.map { p ->
        Standbody.Patient(p.clientId, p.sichtungen.map { it.clientId })
    }
    if (patienten.isEmpty()) return null
    return Standauftrag(Standbody(patienten), v.weg, v.server, v.einsatzId)
}

/**
 * Wendet die Antwort des Abholens an: die Verbindung wie nach einer Sendung, bei 2xx den Stand je
 * Patient. Galt der Auftrag einer anderen Verbindung, zählt sie nicht. Keine Änderung im Sinn der
 * Frist (R7).
 */
fun Sichtungslage.nachStand(auftrag: Standauftrag, folge: Sendefolge, antwort: Standantwort?, jetzt: Instant): Sichtungslage {
    val v = verbindung ?: return this
    if (v.weg != auftrag.weg || v.einsatzId != auftrag.einsatzId || !Sendeziel.gleicherServer(v.server, auftrag.server)) return this
    return when (folge) {
        Sendefolge.Quittiert -> {
            antwort ?: return this
            val serverZeit = Standantwort.zeit(antwort.serverZeit) ?: return this
            val versatz = Duration.between(serverZeit, jetzt)
            val gefragt = auftrag.body.patienten.map { it.clientId }.toSet()
            val je = antwort.patienten.filter { it.clientId in gefragt }.associateBy { it.clientId }
            copy(
                patienten = patienten.map { p ->
                    val e = je[p.clientId] ?: return@map p
                    p.copy(
                        hubstand = Hubstand(
                            registrierNr = e.registrierNr,
                            kategorie = e.kategorie?.let(Sichtungskategorie::from),
                            gesichtet = Standantwort.zeit(e.gesichtet)?.plus(versatz),
                            eigene = e.eigene,
                            storniert = e.storniert,
                            verbleib = Hubverbleib.from(e.verbleib) ?: Hubverbleib.VOR_ORT,
                            nimmtSichtung = e.nimmtSichtung,
                            abgeholt = jetzt,
                        ),
                    )
                },
                hubAbgeholt = jetzt,
            )
        }
        Sendefolge.Vorgemerkt ->
            if (v.stand == Verbindungsstand.GELOEST) this else copy(verbindung = v.copy(stand = Verbindungsstand.VORGEMERKT))
        is Sendefolge.Geloest ->
            if (v.stand == Verbindungsstand.GELOEST) this else copy(verbindung = v.copy(stand = Verbindungsstand.GELOEST, grund = folge.grund))
        Sendefolge.Wiederholen, Sendefolge.Meldung, Sendefolge.Vermittelt -> this
    }
}

/** Patienten, die zählen: ohne die im Hub stornierten (R2). */
val Sichtungslage.gezaehltePatienten: Int get() = patienten.count { !it.isStorniert }
