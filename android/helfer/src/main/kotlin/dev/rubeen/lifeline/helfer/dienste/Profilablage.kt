package dev.rubeen.lifeline.helfer.dienste

import android.content.Context
import dev.rubeen.lifeline.helferkern.Profil
import dev.rubeen.lifeline.helferkern.Profilsendung
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/**
 * Ablage des Profils (Name, Qualifikationen, Telefon) nur auf diesem Handy und nur bei Nutzung
 * „eigen“ (ADR-0153): AES/GCM-verschlüsselt wie die Sitzung ([Tresor], keine Sicherung). Der Server
 * sieht es erst mit einer Anmeldung. Ein unlesbares Profil gilt als gelöscht.
 */
class Profilablage(context: Context) {
    private val einstellungen = context.getSharedPreferences(DATEI, Context.MODE_PRIVATE)
    private val tresor = Tresor(ALIAS)

    fun lesen(): Profil? {
        val iv = einstellungen.getString(IV, null) ?: return null
        val geheim = einstellungen.getString(DATEN, null) ?: return null
        val text = tresor.entschluesseln(iv, geheim) ?: return null
        return try {
            json.decodeFromString(Profilsendung.serializer(), text).let { Profil(it.name, it.qualifications, it.phone) }
        } catch (_: SerializationException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    /** Speichert [profil]; `null` löscht es (Wechsel auf ein geteiltes Gerät). */
    fun speichern(profil: Profil?) {
        if (profil == null) {
            einstellungen.edit().clear().apply()
            return
        }
        // In der Form der Sendung (`Profilsendung`, Serialisierer aus dem Kern).
        val v = tresor.verschluesseln(json.encodeToString(Profilsendung.serializer(), Profilsendung.from(profil)))
        einstellungen.edit().putString(IV, v.iv).putString(DATEN, v.daten).apply()
    }

    private companion object {
        const val DATEI = "helfer-profil"
        const val ALIAS = "helfer-profil"
        const val IV = "iv"
        const val DATEN = "daten"
        val json = Json { ignoreUnknownKeys = true }
    }
}
