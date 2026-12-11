package dev.rubeen.lifeline.helfer.dienste

import android.content.Context
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.OrgEinladung
import dev.rubeen.lifeline.kern.AdressException
import dev.rubeen.lifeline.kern.ServerAdresse
import java.time.Instant

/**
 * Die Heimat der App (ADR-0153, `android/helfer/AGENTS.md`, „Heimat und Profil“): Herkunft des
 * Servers, Nutzung, der zuletzt bekannte Stand der Freischaltung und der Zeitpunkt des Antrags.
 * [schluessel] ist der Geräteschlüssel `llh_hg_…`; ohne ihn (nur die Adresse eingegeben) gilt
 * [Freischaltung.KEINE].
 */
data class Heimat(
    val server: ServerAdresse,
    val nutzung: Nutzung,
    val schluessel: String? = null,
    val freischaltung: Freischaltung = if (schluessel == null) Freischaltung.KEINE else Freischaltung.BEANTRAGT,
    val beantragtAm: Instant? = null,
) {
    /** Ohne den Geräteschlüssel: er gehört nie in ein Protokoll oder eine Fehlermeldung. */
    override fun toString(): String =
        "Heimat(server=${server.text}, nutzung=$nutzung, schluessel=${if (schluessel == null) "null" else "***"}, " +
            "freischaltung=$freischaltung, beantragtAm=$beantragtAm)"
}

/**
 * Ablage der [Heimat] in den privaten Einstellungen: Server, Nutzung, Freischaltung und Zeitpunkt im
 * Klartext (kein Geheimnis), der Geräteschlüssel nur AES/GCM-verschlüsselt mit einem Schlüssel aus
 * dem Android Keystore ([Tresor], keine Sicherung). Der Schlüssel steht nie im Protokoll. Bleibt nach
 * „Ich bin raus“ und `logout` stehen; lässt sich der Schlüssel nicht mehr lesen, gilt die Heimat
 * ohne Freischaltung.
 */
class Heimatablage(context: Context) {
    private val einstellungen = context.getSharedPreferences(DATEI, Context.MODE_PRIVATE)
    private val tresor = Tresor(ALIAS)

    fun lesen(): Heimat? {
        val server = einstellungen.getString(SERVER, null) ?: return null
        val adresse = try {
            ServerAdresse.parse(server)
        } catch (_: AdressException) {
            return null
        }
        val nutzung = Nutzung.from(einstellungen.getString(NUTZUNG, null)) ?: Nutzung.EIGEN
        val iv = einstellungen.getString(IV, null)
        val geheim = einstellungen.getString(SCHLUESSEL, null)
        val schluessel = if (iv != null && geheim != null) tresor.entschluesseln(iv, geheim) else null
        val freischaltung = if (schluessel == null) {
            Freischaltung.KEINE
        } else {
            Freischaltung.entries.firstOrNull { it.wert == einstellungen.getString(FREISCHALTUNG, null) } ?: Freischaltung.BEANTRAGT
        }
        val beantragt = einstellungen.getLong(BEANTRAGT_AM, -1L).takeIf { it >= 0 }?.let(Instant::ofEpochMilli)
        return Heimat(adresse, nutzung, schluessel, freischaltung, beantragt)
    }

    /**
     * Speichert die Heimat; verweigert der Keystore den Schlüssel, bleibt die Heimat ohne ihn
     * abgelegt (nach einem Neustart ohne Freischaltung, bis dahin gilt er im Speicher).
     */
    fun speichern(heimat: Heimat) {
        val edit = einstellungen.edit()
            .putString(SERVER, heimat.server.text)
            .putString(NUTZUNG, heimat.nutzung.wert)
            .putString(FREISCHALTUNG, heimat.freischaltung.wert)
        val v = heimat.schluessel?.let(tresor::verschluesseln)
        if (v != null) {
            edit.putString(IV, v.iv).putString(SCHLUESSEL, v.daten)
        } else {
            edit.remove(IV).remove(SCHLUESSEL)
        }
        if (heimat.beantragtAm != null) edit.putLong(BEANTRAGT_AM, heimat.beantragtAm.toEpochMilli()) else edit.remove(BEANTRAGT_AM)
        edit.apply()
    }

    /**
     * Schalter „Alarmierung empfangen“ (ADR-0176), Vorgabe aus; kein Geheimnis, im Klartext neben
     * der Heimat. Liest auch der Empfänger nach Neustart und Update (`Selbststart`).
     */
    var alarmierung: Boolean
        get() = einstellungen.getBoolean(ALARMIERUNG, false)
        set(an) = einstellungen.edit().putBoolean(ALARMIERUNG, an).apply()

    /**
     * Der Org-QR der Ersteinrichtung, solange er auf das Profil wartet (Server und Code im Klartext
     * neben der Heimat, keine Sicherung); `null` ohne.
     */
    fun leseAntrag(): OrgEinladung? {
        val server = einstellungen.getString(ANTRAG_SERVER, null) ?: return null
        val code = einstellungen.getString(ANTRAG_CODE, null) ?: return null
        return try {
            OrgEinladung(ServerAdresse.parse(server), code)
        } catch (_: AdressException) {
            null
        }
    }

    fun speichereAntrag(antrag: OrgEinladung?) {
        val edit = einstellungen.edit()
        if (antrag == null) {
            edit.remove(ANTRAG_SERVER).remove(ANTRAG_CODE)
        } else {
            edit.putString(ANTRAG_SERVER, antrag.server.text).putString(ANTRAG_CODE, antrag.code)
        }
        edit.apply()
    }

    private companion object {
        const val DATEI = "helfer-heimat"
        const val ANTRAG_SERVER = "antrag_server"
        const val ANTRAG_CODE = "antrag_code"
        const val ALIAS = "helfer-heimat"
        const val SERVER = "server"
        const val NUTZUNG = "nutzung"
        const val FREISCHALTUNG = "freischaltung"
        const val BEANTRAGT_AM = "beantragt_am"
        const val IV = "iv"
        const val SCHLUESSEL = "schluessel"
        const val ALARMIERUNG = "alarmierung"
    }
}
