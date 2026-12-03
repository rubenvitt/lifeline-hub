package dev.rubeen.lifeline.android.update

import dev.rubeen.lifeline.aktualisierung.Updateprofil
import dev.rubeen.lifeline.android.BuildConfig
import dev.rubeen.lifeline.kern.Kanal
import dev.rubeen.lifeline.kern.Updateentscheidung

/**
 * Profil der Lifeline-App für den gemeinsamen Updater (`android/aktualisierung`, LLH-2373): Kanal
 * aus der eigenen Version (Entwurf D9), Manifest `android.json` im Kanal-Release `android-<kanal>`,
 * neuer nur mit höherer Version und größerem `versionCode`. Einstellungen wie vor LLH-2373 in
 * `SharedPreferences("lifeline")`, damit installierte Apps Kanal und bereites Update behalten.
 */
object Lifelineupdate {
    const val EINSTELLUNGEN = "lifeline"

    fun profil(version: String = BuildConfig.VERSION_NAME, code: Int = BuildConfig.VERSION_CODE): Updateprofil =
        Updateprofil(
            version = version,
            versionCode = code,
            kanalBeimErstenStart = Kanal.fromVersion(version),
            manifestUrl = { it.manifestUrl },
            isNeuer = { Updateentscheidung.isNeuer(version, code, it) },
            einstellungen = EINSTELLUNGEN,
        )
}
