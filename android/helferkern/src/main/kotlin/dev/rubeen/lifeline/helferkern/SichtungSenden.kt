package dev.rubeen.lifeline.helferkern

import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json

// „An Hub senden“ (Zunder LLH-2447, Entwurf LLH-2443 E6, E8, E9, E13–E16; Server: ADR-0156,
// `crates/lifeline-fachmodule/src/helfer/sichtung.rs`; an einen Einsatz, den ein ELW führt, über den Hub: LLH-2450, ADR-0184).
// Die Sichtungslage merkt sich den Einsatz, an den sie geht, und je
// Patient die Quittung des Hubs; gesendet werden nur offene Patienten. Gemeinsame Fälle:
// `src-tauri/faelle/helfer-sichtung.json` (`sendung`, `antwort_sendung`, `frist_verbunden`, `ziele`);
// Gegenstück zu `ios/HelferKern/…/SichtungSenden.swift`.

/**
 * Weg zum Hub: mit dem Geräteschlüssel an die Heimat (`POST …/me/incidents/{id}/triage`) oder über
 * die Kopplung per Einsatz-QR (`POST api/devices/me/triage`).
 */
@Serializable
enum class Sendeweg(val wert: String) {
    @SerialName("device") GERAET("device"),
    @SerialName("coupling") KOPPLUNG("coupling"),
    ;

    companion object {
        fun from(wert: String): Sendeweg? = entries.firstOrNull { it.wert == wert }
    }
}

/**
 * Stand der Verbindung: vorgemerkt (die Einsatzleitung hat die Anmeldung noch nicht bestätigt,
 * E14), verbunden, gelöst (endgültig, E16).
 */
@Serializable
enum class Verbindungsstand(val wert: String) {
    @SerialName("pending") VORGEMERKT("pending"),
    @SerialName("connected") VERBUNDEN("connected"),
    @SerialName("released") GELOEST("released"),
}

/** Warum die Verbindung gelöst ist. */
@Serializable
enum class Loesegrund(val wert: String) {
    /** 404: Einsatz beendet, gelöscht oder nicht mehr der eigenen Organisation. */
    @SerialName("incident_gone") EINSATZ_WEG("incident_gone"),

    /** 409 `relayed_incident`: den Einsatz führt eine andere Stelle (E8). */
    @SerialName("relayed") GESPIEGELT("relayed"),

    /** 409 `persons_module_hidden`. */
    @SerialName("persons_hidden") PERSONEN_AUS("persons_hidden"),

    /** 401 am Geräteschlüssel: Freischaltung entzogen. */
    @SerialName("revoked") ENTZOGEN("revoked"),

    /** Die Kopplung ist beendet, abgelehnt oder abgelaufen. */
    @SerialName("coupling_ended") KOPPLUNG_BEENDET("coupling_ended"),

    /** „Nicht mehr senden“. */
    @SerialName("by_hand") VON_HAND("by_hand"),
}

/** Der Einsatz, an den die Sichtungslage geht (`hub` der Ablage). */
@Serializable
data class Hubverbindung(
    @SerialName("way") val weg: Sendeweg,
    @SerialName("server") val server: String,
    @SerialName("incident_id") val einsatzId: Long,
    @SerialName("keyword") val stichwort: String,
    @SerialName("state") val stand: Verbindungsstand,
    @SerialName("reason") val grund: Loesegrund? = null,
    @SerialName("since") @Serializable(with = InstantAlsText::class) val seit: Instant,
    /**
     * Der Hub hat die letzte Sendung an das ELW weitergereicht (202) und dessen Antwort steht noch aus
     * (LLH-2450); fehlt in einer älteren Ablage.
     */
    @SerialName("relayed") val vermittelt: Boolean? = null,
) {
    internal fun isGleich(ziel: Sendeziel): Boolean =
        weg == ziel.weg && Sendeziel.gleicherServer(server, ziel.server) && einsatzId == ziel.einsatzId
}

/** Ergebnis je Patient in der Antwort des Hubs (`result`). */
@Serializable
enum class Hubergebnis(val wert: String) {
    @SerialName("new") NEU("new"),
    @SerialName("matched") ZUGEORDNET("matched"),
    @SerialName("ambiguous") MEHRDEUTIG("ambiguous"),
    @SerialName("cancelled") STORNIERT("cancelled"),
    @SerialName("not_present") NICHT_ANWESEND("not_present"),
    ;

    companion object {
        fun from(wert: String): Hubergebnis? = entries.firstOrNull { it.wert == wert }
    }
}

/** Quittung des Hubs für einen Patienten (`receipt`); [stand] und [mitFundort] sind der Stand beim Senden. */
@Serializable
data class Hubquittung(
    @SerialName("registration_number") val registrierNr: String,
    @SerialName("result") val ergebnis: Hubergebnis,
    @SerialName("changed_at") @Serializable(with = InstantAlsText::class) val stand: Instant,
    @SerialName("with_location") val mitFundort: Boolean,
)

/** Eine Quittung aus der Antwort (`patients[]` von [Sendeantwort]). */
@Serializable
data class Quittungseingang(
    @SerialName("client_id") val clientId: String,
    @SerialName("registration_number") val registrierNr: String,
    /** Roh, damit ein neuer Wert des Servers die Antwort nicht unlesbar macht. */
    @SerialName("result") val ergebnis: String,
)

/** Antwort einer Sendung (200). */
@Serializable
data class Sendeantwort(val patients: List<Quittungseingang>) {
    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        /** `null`, wenn der Body keine Antwort einer Sendung ist. */
        fun dekodiert(text: String): Sendeantwort? =
            try {
                json.decodeFromString(serializer(), text)
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }
    }
}

/** Was die App auf die Antwort einer Sendung tut (`antwort_sendung`). */
sealed interface Sendefolge {
    val code: String

    /** 2xx: die Quittungen übernehmen. */
    data object Quittiert : Sendefolge {
        override val code get() = "quittiert"
    }

    /**
     * 202: der Hub reicht an das ELW weiter, das den Einsatz führt (LLH-2450); dieselben Patienten
     * später noch einmal senden, die Wiederholung bringt die Quittung des ELW.
     */
    data object Vermittelt : Sendefolge {
        override val code get() = "vermittelt"
    }

    /** Netzfehler, 408, 429, 5xx: später noch einmal. */
    data object Wiederholen : Sendefolge {
        override val code get() = "wiederholen"
    }

    /** 403 `not_confirmed` an der Kopplung: bis zur Bestätigung vorgemerkt (E14). */
    data object Vorgemerkt : Sendefolge {
        override val code get() = "vorgemerkt"
    }

    /** Endgültig abgelehnt: Verbindung gelöst, Ungesendetes bleibt „nicht zugestellt“ (E16). */
    data class Geloest(val grund: Loesegrund) : Sendefolge {
        override val code get() = "geloest:${grund.wert}"
    }

    /** Alles andere (400, unbekannte 409, Weiterleitung): Meldung, bleibt offen. */
    data object Meldung : Sendefolge {
        override val code get() = "meldung"
    }
}

/** Entscheidung je Weg, HTTP-Status (`0` = keine Antwort) und `reason` des Fehler-Bodys. */
fun entscheideSendung(weg: Sendeweg, status: Int, grund: String?): Sendefolge = when {
    status == 202 -> Sendefolge.Vermittelt
    status in 200..299 -> Sendefolge.Quittiert
    status == 0 || status == 408 || status == 429 || status in 500..599 -> Sendefolge.Wiederholen
    status == 409 && grund == "relayed_incident" -> Sendefolge.Geloest(Loesegrund.GESPIEGELT)
    status == 409 && grund == "persons_module_hidden" -> Sendefolge.Geloest(Loesegrund.PERSONEN_AUS)
    weg == Sendeweg.GERAET && status == 401 -> Sendefolge.Geloest(Loesegrund.ENTZOGEN)
    weg == Sendeweg.GERAET && status == 404 -> Sendefolge.Geloest(Loesegrund.EINSATZ_WEG)
    weg == Sendeweg.KOPPLUNG && status == 403 && grund == "not_confirmed" -> Sendefolge.Vorgemerkt
    weg == Sendeweg.KOPPLUNG && (status == 401 || status == 403 || status == 404) -> Sendefolge.Geloest(Loesegrund.KOPPLUNG_BEENDET)
    else -> Sendefolge.Meldung
}

/** Zeitpunkt als ISO-8601 in UTC auf die Sekunde (`2026-12-04T10:00:00Z`), wie der iOS-Kern ihn sendet. */
object InstantAufSekunden : KSerializer<Instant> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("InstantAufSekunden", PrimitiveKind.STRING)

    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.truncatedTo(ChronoUnit.SECONDS).toString())

    override fun deserialize(decoder: Decoder): Instant = Instant.parse(decoder.decodeString())
}

/**
 * Body von `POST …/triage` (`SendungBody` am Server); eigens gebaut, die Ablage ist eine andere
 * Form (Fundort als Objekt, `changed_at`). Felder mit `null` fehlen, nur `category` steht immer.
 */
@Serializable
data class Sendebody(
    @SerialName("sent_at") @Serializable(with = InstantAufSekunden::class) val gesendet: Instant,
    @SerialName("triaged_by") val von: String? = null,
    @SerialName("patients") val patienten: List<Patient>,
) {
    @Serializable
    data class Sichtung(
        @SerialName("client_id") val clientId: String,
        /** Ohne Vorgabe: `null` (betroffen, nicht gesichtet) steht im Body. */
        @SerialName("category") val kategorie: Sichtungskategorie?,
        @SerialName("at") @Serializable(with = InstantAufSekunden::class) val zeitpunkt: Instant,
        /** Geführte Vorsichtung (LLH-2449); ohne sie fehlen die drei Felder. */
        @SerialName("method") val verfahren: String? = null,
        @SerialName("reason") val grund: String? = null,
        @SerialName("bleeding_controlled") val blutungGestoppt: Boolean? = null,
    )

    @Serializable
    data class Patient(
        @SerialName("client_id") val clientId: String,
        @SerialName("number") val nummer: String,
        @SerialName("number_kind") val art: NummerArt,
        @SerialName("note") val notiz: String? = null,
        val lat: Double? = null,
        val lon: Double? = null,
        @SerialName("triages") val sichtungen: List<Sichtung>,
    )
}

/**
 * Eine Sendung samt dem Stand jedes Patienten beim Senden: was sich währenddessen ändert, bleibt
 * offen.
 */
data class Sendeauftrag(
    val body: Sendebody,
    val weg: Sendeweg,
    val server: String,
    val einsatzId: Long,
    val staende: Map<String, Stand>,
) {
    data class Stand(val geaendert: Instant, val mitFundort: Boolean)

    /** JSON des Bodys, roh zu senden (nicht durch einen Umbau der Schlüssel): Zeiten in UTC auf die Sekunde. */
    fun kodiert(): String = json.encodeToString(Sendebody.serializer(), body)

    private companion object {
        /** Vorgaben (`null`) fehlen, `null` ohne Vorgabe steht. */
        val json = Json { encodeDefaults = false }
    }
}

/** Zeile der Liste je Patient. */
sealed interface Zustellung {
    val code: String

    /** Keine Verbindung zum Hub. */
    data object Keine : Zustellung {
        override val code get() = ""
    }

    data object Offen : Zustellung {
        override val code get() = "offen"
    }

    /** Der Hub hat an das ELW weitergereicht, die Antwort steht aus (LLH-2450). */
    data object BeimElw : Zustellung {
        override val code get() = "beim_elw"
    }

    data object NichtZugestellt : Zustellung {
        override val code get() = "nicht_zugestellt"
    }

    /** Mit der Registriernummer des Hubs („R-012“). */
    data class Quittiert(val registrierNr: String) : Zustellung {
        override val code get() = registrierNr
    }
}

/** Band über der Übersicht. */
sealed interface Hubband {
    data object Keins : Hubband

    data object AllesUebermittelt : Hubband

    data class Offen(val anzahl: Int) : Hubband

    /** So viele Patienten liegen beim ELW, die Antwort steht aus (LLH-2450). */
    data class BeimElw(val anzahl: Int) : Hubband

    data object Vorgemerkt : Hubband

    data class Geloest(val grund: Loesegrund) : Hubband
}

/** Zahlen der Antwort auf eine Übergabe. */
data class Uebergabeergebnis(
    val neu: Int,
    val ergaenzt: Int,
    /** Nummern, die der Hub mehrfach kennt. */
    val mehrfach: List<String>,
    /** Im Hub storniert oder nicht mehr anwesend. */
    val nichtUebernommen: Int,
)

/** Einsatz der Kopplung per Einsatz-QR. */
data class Kopplungsziel(val server: String, val einsatzId: Long, val name: String)

/** Ein Einsatz aus `GET /api/helper-devices/me/triage/incidents` (`SichtungsZiel`, [Wire.sendeziele]). */
@Serializable
data class Heimatsendeziel(
    val id: Long,
    val keyword: String,
    val location: String? = null,
    @SerialName("started_at") val startedAt: String,
    @SerialName("led_by") val ledBy: String? = null,
    val sendable: Boolean,
    /** Der Hub reicht an das ELW weiter, das den Einsatz führt (LLH-2450); fehlt bei einem älteren Hub. */
    val relayable: Boolean = false,
    /** Die führende Stelle hat sich zuletzt gemeldet; fehlt bei einem älteren Hub. */
    val reachable: Boolean = true,
)

/** Ein Eintrag der Liste „An Hub senden“. */
data class Sendeziel(
    val weg: Sendeweg,
    val server: String,
    val einsatzId: Long,
    val stichwort: String,
    val ort: String?,
    val gefuehrtVon: String?,
    val sendbar: Boolean,
    /** Senden geht über den Hub an das ELW, das den Einsatz führt (LLH-2450). */
    val vermittelt: Boolean = false,
    /** Bei [vermittelt]: das ELW hat sich zuletzt beim Hub gemeldet; sonst immer `true`. */
    val erreichbar: Boolean = true,
) {
    val id: String get() = "${weg.wert} $server $einsatzId"

    companion object {
        /** Gleicher Server ohne Groß/Klein, Leerraum und „/“ am Ende. */
        fun gleicherServer(a: String, b: String): Boolean {
            fun n(s: String): String = s.trim().lowercase().trimEnd('/')
            return n(a) == n(b)
        }

        /**
         * Die Liste: zuerst der Einsatz der Kopplung, dann die Ziele der Heimat. Steht der Einsatz der
         * Kopplung auch bei der Heimat (gleicher Server), gilt er einmal, auf dem Weg mit dem
         * Geräteschlüssel (sofort, ohne Bestätigung, E9).
         */
        fun liste(kopplung: Kopplungsziel?, heimat: String?, heimatZiele: List<Heimatsendeziel>): List<Sendeziel> {
            val ausHeimat = heimat?.let { server ->
                heimatZiele.map {
                    val vermittelt = !it.sendable && it.relayable
                    Sendeziel(
                        Sendeweg.GERAET, server, it.id, it.keyword, it.location, it.ledBy,
                        sendbar = it.sendable || vermittelt,
                        vermittelt = vermittelt,
                        erreichbar = !vermittelt || it.reachable,
                    )
                }
            }.orEmpty()
            kopplung ?: return ausHeimat
            val i = ausHeimat.indexOfFirst { gleicherServer(it.server, kopplung.server) && it.einsatzId == kopplung.einsatzId }
            if (i >= 0) return listOf(ausHeimat[i]) + ausHeimat.filterIndexed { j, _ -> j != i }
            val eigenes = Sendeziel(Sendeweg.KOPPLUNG, kopplung.server, kopplung.einsatzId, kopplung.name, null, null, true)
            return listOf(eigenes) + ausHeimat
        }
    }
}

// Die Sichtungslage mit Verbindung (unveränderlich wie [Sichtungslage]: jede Änderung gibt die neue
// Lage zurück).

/**
 * Mit dieser Verbindung, ohne Quittung, seit ihr geändert oder mit einem Fundort, den die Quittung
 * noch nicht kannte.
 */
fun Sichtungslage.isOffen(p: Sichtungspatient): Boolean {
    verbindung ?: return false
    val q = p.quittung ?: return true
    return q.stand != p.geaendert || (p.fundort != null && !q.mitFundort)
}

/** Offene Patienten in Reihenfolge des Erfassens. */
val Sichtungslage.offene: List<Sichtungspatient> get() = patienten.filter { isOffen(it) }

fun Sichtungslage.zustellung(p: Sichtungspatient): Zustellung {
    val v = verbindung ?: return Zustellung.Keine
    val q = p.quittung
    if (!isOffen(p) && q != null) return Zustellung.Quittiert(q.registrierNr)
    if (v.stand == Verbindungsstand.GELOEST) return Zustellung.NichtZugestellt
    return if (v.vermittelt == true) Zustellung.BeimElw else Zustellung.Offen
}

val Sichtungslage.band: Hubband
    get() {
        val v = verbindung ?: return Hubband.Keins
        return when (v.stand) {
            Verbindungsstand.GELOEST -> Hubband.Geloest(v.grund ?: Loesegrund.VON_HAND)
            Verbindungsstand.VORGEMERKT -> Hubband.Vorgemerkt
            Verbindungsstand.VERBUNDEN -> offene.size.let {
                when {
                    it == 0 -> Hubband.AllesUebermittelt
                    v.vermittelt == true -> Hubband.BeimElw(it)
                    else -> Hubband.Offen(it)
                }
            }
        }
    }

/** Verbindet mit einem Ziel; ein anderer Einsatz vergisst Quittungen und Hubstand des alten. */
fun Sichtungslage.verbinde(ziel: Sendeziel, bestaetigt: Boolean, jetzt: Instant): Sichtungslage {
    // Gleicher Einsatz: Quittungen und Hubstand bleiben.
    val gleich = verbindung?.isGleich(ziel) == true
    return copy(
        patienten = if (gleich) patienten else patienten.map { it.copy(quittung = null, hubstand = null) },
        hubAbgeholt = if (gleich) hubAbgeholt else null,
        verbindung = Hubverbindung(
            weg = ziel.weg,
            server = ziel.server,
            einsatzId = ziel.einsatzId,
            stichwort = ziel.stichwort,
            stand = if (bestaetigt) Verbindungsstand.VERBUNDEN else Verbindungsstand.VORGEMERKT,
            grund = null,
            seit = jetzt,
            vermittelt = if (ziel.vermittelt) true else null,
        ),
    )
}

/** Löst die Verbindung (von Hand, oder die Kopplung ist zu Ende). Keine Änderung im Sinn der Frist. */
fun Sichtungslage.loese(grund: Loesegrund): Sichtungslage {
    val v = verbindung ?: return this
    if (v.stand == Verbindungsstand.GELOEST) return this
    return copy(verbindung = v.copy(stand = Verbindungsstand.GELOEST, grund = grund))
}

/** Der Body aus den offenen Patienten; `null` ohne Verbindung, gelöst oder ohne Offene. */
fun Sichtungslage.sendeauftrag(jetzt: Instant, von: String?): Sendeauftrag? {
    val v = verbindung ?: return null
    if (v.stand == Verbindungsstand.GELOEST) return null
    val offen = offene
    if (offen.isEmpty()) return null
    val staende = offen.associate { it.clientId to Sendeauftrag.Stand(it.geaendert, it.fundort != null) }
    val body = Sendebody(
        gesendet = jetzt,
        von = von?.trim()?.takeIf { it.isNotEmpty() },
        patienten = offen.map { p ->
            Sendebody.Patient(
                clientId = p.clientId,
                nummer = p.nummer,
                art = p.art,
                notiz = p.notiz,
                lat = p.fundort?.lat,
                lon = p.fundort?.lon,
                sichtungen = p.sichtungen.map {
                    Sendebody.Sichtung(it.clientId, it.kategorie, it.zeitpunkt, it.verfahren, it.grund, it.blutungGestoppt)
                },
            )
        },
    )
    return Sendeauftrag(body, v.weg, v.server, v.einsatzId, staende)
}

/**
 * Wendet die Antwort an. Galt der Auftrag einer anderen Verbindung, zählt sie nicht. Keine Änderung
 * im Sinn der Frist.
 */
fun Sichtungslage.nachSendung(auftrag: Sendeauftrag, folge: Sendefolge, quittungen: List<Quittungseingang>): Sichtungslage {
    val v = verbindung ?: return this
    if (v.weg != auftrag.weg || v.einsatzId != auftrag.einsatzId || !Sendeziel.gleicherServer(v.server, auftrag.server)) return this
    return when (folge) {
        Sendefolge.Quittiert -> {
            val je = quittungen.associateBy { it.clientId }
            copy(
                patienten = patienten.map { p ->
                    val q = je[p.clientId] ?: return@map p
                    val stand = auftrag.staende[p.clientId] ?: return@map p
                    val ergebnis = Hubergebnis.from(q.ergebnis) ?: Hubergebnis.ZUGEORDNET
                    p.copy(quittung = Hubquittung(q.registrierNr, ergebnis, stand.geaendert, stand.mitFundort))
                },
                // `vermittelt` bleibt: der Weg geht weiter über das ELW (LLH-2450).
                verbindung = if (v.stand == Verbindungsstand.VORGEMERKT) v.copy(stand = Verbindungsstand.VERBUNDEN) else v,
            )
        }
        Sendefolge.Vermittelt -> {
            val verbunden = if (v.stand == Verbindungsstand.VORGEMERKT) v.copy(stand = Verbindungsstand.VERBUNDEN) else v
            if (verbunden.stand == Verbindungsstand.VERBUNDEN) copy(verbindung = verbunden.copy(vermittelt = true)) else this
        }
        Sendefolge.Vorgemerkt ->
            if (v.stand == Verbindungsstand.GELOEST) this else copy(verbindung = v.copy(stand = Verbindungsstand.VORGEMERKT))
        is Sendefolge.Geloest ->
            if (v.stand == Verbindungsstand.GELOEST) this else copy(verbindung = v.copy(stand = Verbindungsstand.GELOEST, grund = folge.grund))
        Sendefolge.Wiederholen, Sendefolge.Meldung -> this
    }
}

/** Zahlen für die Rückmeldung nach der Übergabe. */
fun Sichtungslage.uebergabeergebnis(quittungen: List<Quittungseingang>): Uebergabeergebnis {
    var neu = 0
    var ergaenzt = 0
    var nicht = 0
    val mehrfach = mutableListOf<String>()
    for (q in quittungen) {
        when (Hubergebnis.from(q.ergebnis) ?: Hubergebnis.ZUGEORDNET) {
            Hubergebnis.NEU -> neu += 1
            Hubergebnis.MEHRDEUTIG -> {
                neu += 1
                patient(q.clientId)?.let { mehrfach += it.nummer }
            }
            Hubergebnis.ZUGEORDNET -> ergaenzt += 1
            Hubergebnis.STORNIERT, Hubergebnis.NICHT_ANWESEND -> nicht += 1
        }
    }
    return Uebergabeergebnis(neu, ergaenzt, mehrfach, nicht)
}
