package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.aktualisierung.Updateprofil
import dev.rubeen.lifeline.helfer.BuildConfig
import dev.rubeen.lifeline.kern.Kanal
import dev.rubeen.lifeline.kern.Updateentscheidung

/**
 * Profil der Helfer-App für den gemeinsamen Updater (`android/aktualisierung`, LLH-2373, ADR-0150).
 *
 * - **Kanal** aus dem Release, an dem die APK gebaut wurde (`HELFER_RELEASE`, etwa
 *   `1.0.0-alpha.211`, gesetzt von `android-helfer.yml` am Tag): Alpha, Beta oder Stabil. Die eigene
 *   Version (`HELFER_VERSION`) trägt keinen Kanal. Lokale, Debug- und PR-Bauten haben kein Release
 *   und suchen keine Updates.
 * - **Manifest** `helfer.json` im Release `android-helfer-<kanal>`.
 * - **Neuer** ist ein Stand mit größerem `versionCode` und nicht kleinerer Version
 *   (`Updateentscheidung.isNeuerNachCode`).
 */
object Helferupdate {
    const val EINSTELLUNGEN = "helfer-aktualisierung"

    fun profil(
        version: String = BuildConfig.VERSION_NAME,
        code: Int = BuildConfig.VERSION_CODE,
        release: String = BuildConfig.HELFER_RELEASE,
    ): Updateprofil =
        Updateprofil(
            version = version,
            versionCode = code,
            kanalBeimErstenStart = kanal(release),
            manifestUrl = { it.helferManifestUrl },
            isNeuer = { Updateentscheidung.isNeuerNachCode(version, code, it) },
            einstellungen = EINSTELLUNGEN,
        )

    /** Kanal des Releases; leer oder unlesbar: keiner. */
    fun kanal(release: String): Kanal? = release.takeIf { it.isNotBlank() }?.let(Kanal::fromVersion)
}
