package dev.rubeen.lifeline.helfer.dienste

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.Sichtungslage
import dev.rubeen.lifeline.helferkern.Vorsichtungseinstellung
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/** Was die Ablage der Sichtung findet. */
sealed interface Ablagestand {
    data object Leer : Ablagestand

    data class Lage(val lage: Sichtungslage) : Ablagestand

    /** Die Datei liegt da, aber der Keystore gibt den Schlüssel (noch) nicht her: nie überschreiben. */
    data object Gesperrt : Ablagestand
}

/** Was das Modell der Sichtung vom System braucht (LLH-2446); im Testzustand keins. */
interface Sichtungsdienste {
    fun lesen(): Ablagestand

    /** `false`, wenn sich die Lage nicht ablegen ließ. */
    fun speichern(lage: Sichtungslage): Boolean

    /** Nimmt Datei, Schlüssel und ein liegengebliebenes PDF (E6). */
    fun loeschen()

    /** Eine Messung für den Fundort, höchstens [Fundortmessung.FRIST_MS]; `null` ohne Freigabe oder Ergebnis. */
    suspend fun messeFundort(): Fundort?

    /** Verfahren der geführten Vorsichtung und „Immer geführt“ (LLH-2449); bleibt beim Beenden. */
    fun vorsichtung(): Vorsichtungseinstellung = Vorsichtungseinstellung()

    fun speichereVorsichtung(einstellung: Vorsichtungseinstellung) = Unit
}

/** Die Dienste der Sichtung auf dem Gerät. */
class Sichtungssystem(context: Context) : Sichtungsdienste {
    private val app = context.applicationContext
    private val ablage = Sichtungsablage(File(app.noBackupFilesDir, "sichtung.bin"))
    private val fundort = Fundortmessung(app)

    init {
        // Ein PDF vom letzten Teilen ist spätestens beim nächsten Start der App weg.
        Sichtungspdf.aufraeumen(app)
    }

    override fun lesen(): Ablagestand = ablage.lesen()

    override fun speichern(lage: Sichtungslage): Boolean = ablage.speichern(lage)

    override fun loeschen() {
        ablage.loeschen()
        Sichtungspdf.aufraeumen(app)
    }

    override suspend fun messeFundort(): Fundort? = fundort.messen()

    /** Kein Geheimnis: in den Einstellungen der App, nicht in der verschlüsselten Ablage. */
    private val einstellungen = app.getSharedPreferences("helfer", Context.MODE_PRIVATE)

    override fun vorsichtung(): Vorsichtungseinstellung = einstellungen.getString(VORSICHTUNG, null)
        ?.let { text -> runCatching { JSON.decodeFromString<Vorsichtungseinstellung>(text) }.getOrNull() }
        ?: Vorsichtungseinstellung()

    override fun speichereVorsichtung(einstellung: Vorsichtungseinstellung) {
        einstellungen.edit().putString(VORSICHTUNG, JSON.encodeToString(einstellung)).apply()
    }

    private companion object {
        const val VORSICHTUNG = "vorsichtung"
        val JSON = Json { ignoreUnknownKeys = true }
    }
}

/**
 * Die Sichtungslage nur auf diesem Handy (LLH-2446, `android/helfer/AGENTS.md`, „Sichtung am
 * Handy“): eine Datei `sichtung.bin` in `noBackupFilesDir` (nie in einer Sicherung, dazu
 * `allowBackup="false"`), AES/GCM mit einem eigenen Schlüssel im Android Keystore, der ihn nie
 * herausgibt. Die Datei ist `iv` (12 Byte) und Geheimtext. Löschen nimmt Datei und Schlüssel. Nie
 * loggen.
 */
class Sichtungsablage(private val datei: File, private val quelle: Schluesselquelle = Keystorequelle(ALIAS)) {
    /**
     * Liest die Sichtungslage. Ohne Datei [Ablagestand.Leer]; passt die Datei nicht zum Schlüssel
     * oder ist er endgültig ungültig, ist sie verloren: Datei und Schlüssel gehen, dann leer. Gibt
     * der Keystore den Schlüssel nicht her oder meldet ihn als fehlend, obwohl die Datei da ist,
     * [Ablagestand.Gesperrt]: der Keystore meldet auch vorübergehende Fehler als „fehlt“, und ein
     * neuer Schlüssel machte die Datei für immer unlesbar. Aus der Sperre führt „Sichtung beenden“.
     */
    fun lesen(): Ablagestand {
        if (!datei.exists()) return Ablagestand.Leer
        val roh = try {
            datei.readBytes()
        } catch (_: IOException) {
            return Ablagestand.Gesperrt
        }
        val schluessel = when (val s = quelle.lesen()) {
            Schluessel.Fehlt, Schluessel.Gesperrt -> return Ablagestand.Gesperrt
            is Schluessel.Da -> s.schluessel
        }
        if (roh.size <= IV_LAENGE) return verloren()
        return try {
            val cipher = Cipher.getInstance(VERFAHREN)
            cipher.init(Cipher.DECRYPT_MODE, schluessel, GCMParameterSpec(128, roh, 0, IV_LAENGE))
            val klar = cipher.doFinal(roh, IV_LAENGE, roh.size - IV_LAENGE)
            Ablagestand.Lage(Sichtungslage.dekodiert(String(klar, Charsets.UTF_8)))
        } catch (_: AEADBadTagException) {
            verloren()
        } catch (_: KeyPermanentlyInvalidatedException) {
            verloren()
        } catch (_: SerializationException) {
            verloren()
        } catch (_: IllegalArgumentException) {
            verloren()
        } catch (_: GeneralSecurityException) {
            Ablagestand.Gesperrt
        } catch (_: ProviderException) {
            Ablagestand.Gesperrt
        }
    }

    /**
     * Verschlüsselt und schreibt atomar; `false`, wenn Keystore oder Platte nicht mitspielen. Einen
     * neuen Schlüssel gibt es nur ohne Datei.
     */
    fun speichern(lage: Sichtungslage): Boolean {
        val schluessel = when (val s = quelle.lesen()) {
            is Schluessel.Da -> s.schluessel
            Schluessel.Fehlt -> if (datei.exists()) return false else quelle.neu() ?: return false
            Schluessel.Gesperrt -> return false
        }
        return try {
            val cipher = Cipher.getInstance(VERFAHREN)
            cipher.init(Cipher.ENCRYPT_MODE, schluessel)
            val geheim = cipher.doFinal(lage.kodiert().toByteArray(Charsets.UTF_8))
            datei.parentFile?.mkdirs()
            val neu = File(datei.parentFile, "${datei.name}.neu")
            neu.writeBytes(cipher.iv + geheim)
            neu.renameTo(datei) || run {
                neu.delete()
                false
            }
        } catch (_: GeneralSecurityException) {
            false
        } catch (_: ProviderException) {
            false
        } catch (_: IOException) {
            false
        }
    }

    /** Nimmt Datei und Schlüssel; „Sichtung beenden“ und die Frist (E6). */
    fun loeschen() {
        datei.delete()
        File(datei.parentFile, "${datei.name}.neu").delete()
        quelle.loeschen()
    }

    /** Die Datei passt nicht zum Schlüssel: sie ist nicht mehr zu lesen, also geht beides. */
    private fun verloren(): Ablagestand {
        loeschen()
        return Ablagestand.Leer
    }

    private companion object {
        const val ALIAS = "helfer-sichtung"
        const val VERFAHREN = "AES/GCM/NoPadding"
        const val IV_LAENGE = 12
    }
}

/** Schlüssel der Ablage, wie die [Schluesselquelle] ihn findet. */
sealed interface Schluessel {
    data class Da(val schluessel: SecretKey) : Schluessel

    /** Kein Eintrag: nur dann darf ein neuer entstehen. */
    data object Fehlt : Schluessel

    /** Eintrag da, aber nicht lesbar: nie ersetzen. */
    data object Gesperrt : Schluessel
}

/** Woher die [Sichtungsablage] ihren Schlüssel nimmt; im Gerät der Android Keystore. */
interface Schluesselquelle {
    fun lesen(): Schluessel

    /** Neuer Schlüssel, nur wenn [lesen] [Schluessel.Fehlt] sagte; `null`, wenn es nicht geht. */
    fun neu(): SecretKey?

    fun loeschen()
}

/** AES-Schlüssel im Android Keystore unter [alias]; er verlässt den Keystore nie. */
class Keystorequelle(private val alias: String) : Schluesselquelle {
    override fun lesen(): Schluessel = try {
        val speicher = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        if (!speicher.containsAlias(alias)) {
            Schluessel.Fehlt
        } else {
            (speicher.getKey(alias, null) as? SecretKey)?.let { Schluessel.Da(it) } ?: Schluessel.Gesperrt
        }
    } catch (_: GeneralSecurityException) {
        Schluessel.Gesperrt
    } catch (_: IOException) {
        Schluessel.Gesperrt
    } catch (_: ProviderException) {
        Schluessel.Gesperrt
    }

    override fun neu(): SecretKey? = keystoreSicher {
        val erzeuger = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        erzeuger.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        erzeuger.generateKey()
    }

    override fun loeschen() {
        keystoreSicher { KeyStore.getInstance(KEYSTORE).apply { load(null) }.deleteEntry(alias) }
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
    }
}
