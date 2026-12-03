package dev.rubeen.lifeline.helfer

import android.app.Application
import dev.rubeen.lifeline.aktualisierung.Updater
import dev.rubeen.lifeline.aktualisierung.UpdaterTraeger
import dev.rubeen.lifeline.helfer.dienste.Helferupdate
import dev.rubeen.lifeline.helfer.dienste.Sitzungsablage

/**
 * Anwendung der Helfer-App (LLH-2373): hält den einen [Updater], den Activity, Hintergrundarbeit
 * und Empfänger teilen. Solange eine Kopplung besteht (eine Sitzung liegt in der Ablage),
 * installiert er nie von selbst: das Update beendete den Prozess und damit Ortung und Empfang
 * (`Installzeitpunkt`, Parameter `inArbeit`).
 */
class HelferApp : Application(), UpdaterTraeger {
    @Volatile
    override var imVordergrund: Boolean = false

    private var eigenerUpdater: Updater? = null

    override var updater: Updater
        get() = synchronized(this) {
            eigenerUpdater ?: Updater(
                this,
                Helferupdate.profil(),
                inArbeit = { Sitzungsablage.isGekoppelt(this) },
            ).also { eigenerUpdater = it }
        }
        set(wert) {
            synchronized(this) { eigenerUpdater = wert }
        }
}
