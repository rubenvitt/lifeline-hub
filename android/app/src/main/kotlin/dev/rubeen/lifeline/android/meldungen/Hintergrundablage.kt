package dev.rubeen.lifeline.android.meldungen

import android.content.Context
import android.util.Base64
import androidx.core.content.edit
import dev.rubeen.lifeline.kern.Hintergrundeintrag
import dev.rubeen.lifeline.kern.Hintergrundliste
import java.security.SecureRandom
import java.util.UUID

/** Ver- und Entschlüsseln des Geheimnisses; in der App der [Tresor], in Tests ein Doppel. */
interface Geheimnisschutz {
    /** `(iv, geheimtext)`; `null`, wenn der Keystore nicht mitspielt. */
    fun verschluesseln(klartext: String): Pair<String, String>?

    fun entschluesseln(iv: String, daten: String): String?
}

private class Keystoreschutz : Geheimnisschutz {
    private val tresor = Tresor("lifeline-meldungen")

    override fun verschluesseln(klartext: String) = tresor.verschluesseln(klartext)?.let { it.iv to it.daten }

    override fun entschluesseln(iv: String, daten: String) = tresor.entschluesseln(iv, daten)
}

/**
 * Ablage der Anmeldungen für Meldungen bei geschlossener App (LLH-2633): die [Hintergrundliste]
 * als JSON in `SharedPreferences("lifeline-meldungen")`, das Geheimnis je Server verschlüsselt
 * ([Geheimnisschutz]). Brücke (Hauptfaden) und Dauerdienst (eigene Fäden) teilen sie; jede
 * Änderung läuft unter einer Sperre und schreibt sofort.
 */
class Hintergrundablage(
    context: Context,
    private val schutz: Geheimnisschutz = Keystoreschutz(),
) {
    private val einstellungen = context.applicationContext.getSharedPreferences(DATEI, Context.MODE_PRIVATE)

    fun liste(): Hintergrundliste = synchronized(SPERRE) { Hintergrundliste.lesen(einstellungen.getString(SCHLUESSEL, null)) }

    fun aendern(wie: (Hintergrundliste) -> Hintergrundliste): Hintergrundliste = synchronized(SPERRE) {
        val neu = wie(liste())
        einstellungen.edit(commit = true) { putString(SCHLUESSEL, Hintergrundliste.schreiben(neu)) }
        neu
    }

    /**
     * Kennung und Geheimnis des Servers; beim ersten Mal (oder wenn der Keystore das alte nicht
     * mehr lesen kann) neue. `null`, wenn sich nichts sicher ablegen lässt.
     */
    fun zugang(serverId: String, adresse: String): Pair<String, String>? = synchronized(SPERRE) {
        liste().fuer(serverId)?.let { e ->
            geheimnis(e)?.let { return it.let { g -> e.kennung to g } }
        }
        val geheimnis = neuesGeheimnis()
        val (iv, daten) = schutz.verschluesseln(geheimnis) ?: return null
        val alt = liste().fuer(serverId)
        val eintrag = Hintergrundeintrag(
            serverId = serverId,
            adresse = adresse,
            kennung = alt?.kennung ?: UUID.randomUUID().toString(),
            iv = iv,
            geheimnis = daten,
            aktiv = false,
            seit = alt?.seit,
        )
        aendern { it.mit(eintrag) }
        eintrag.kennung to geheimnis
    }

    /** Das Geheimnis im Klartext; `null`, wenn es sich nicht mehr lesen lässt. */
    fun geheimnis(e: Hintergrundeintrag): String? = schutz.entschluesseln(e.iv, e.geheimnis)

    private fun neuesGeheimnis(): String {
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }

    private companion object {
        const val DATEI = "lifeline-meldungen"
        const val SCHLUESSEL = "anmeldungen"
        val SPERRE = Any()
    }
}
