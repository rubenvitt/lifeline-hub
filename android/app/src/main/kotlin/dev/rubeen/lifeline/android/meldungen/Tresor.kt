package dev.rubeen.lifeline.android.meldungen

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Kopie von `android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Tresor.kt` (Stand
 * bbfe851d) für das Geheimnis der Meldungen bei geschlossener App (LLH-2633): zwei Apps, kein
 * gemeinsames Modul für zwei Funktionen. Verschlüsselt kleine Geheimnisse mit AES/GCM und einem
 * Schlüssel aus dem Android Keystore unter [alias]. Der Schlüssel verlässt den Keystore nie;
 * abgelegt werden nur `iv` und Geheimtext (Base64).
 */
internal class Tresor(private val alias: String) {
    /** Geheimtext mit seinem `iv`, beide Base64. */
    data class Verschluesselt(val iv: String, val daten: String)

    /**
     * Geheimtext mit `iv`; `null`, wenn der Keystore nicht mitspielt (dann legt der Aufrufer nichts
     * ab, statt die App abstürzen zu lassen).
     */
    fun verschluesseln(klartext: String): Verschluesselt? = keystoreSicher {
        val cipher = Cipher.getInstance(VERFAHREN)
        cipher.init(Cipher.ENCRYPT_MODE, schluessel())
        val geheim = cipher.doFinal(klartext.toByteArray(Charsets.UTF_8))
        Verschluesselt(Base64.getEncoder().encodeToString(cipher.iv), Base64.getEncoder().encodeToString(geheim))
    }

    /** Klartext; `null`, wenn er sich nicht lesen lässt (Schlüssel weg, Daten kaputt). */
    fun entschluesseln(iv: String, daten: String): String? = keystoreSicher {
        val cipher = Cipher.getInstance(VERFAHREN)
        cipher.init(Cipher.DECRYPT_MODE, schluessel(), GCMParameterSpec(128, Base64.getDecoder().decode(iv)))
        String(cipher.doFinal(Base64.getDecoder().decode(daten)), Charsets.UTF_8)
    }

    private fun schluessel(): SecretKey {
        val speicher = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (speicher.getKey(alias, null) as? SecretKey)?.let { return it }
        val erzeuger = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        erzeuger.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return erzeuger.generateKey()
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val VERFAHREN = "AES/GCM/NoPadding"
    }
}

/**
 * [block] mit den Fehlern des Keystores als `null`: Kryptofehler, kaputtes Base64, Ein-/Ausgabe und
 * die Laufzeitfehler, die der Keystore bei einem ungültig gewordenen Schlüssel wirft.
 */
internal inline fun <T> keystoreSicher(block: () -> T): T? =
    try {
        block()
    } catch (_: GeneralSecurityException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    } catch (_: IOException) {
        null
    } catch (_: ProviderException) {
        null
    }
