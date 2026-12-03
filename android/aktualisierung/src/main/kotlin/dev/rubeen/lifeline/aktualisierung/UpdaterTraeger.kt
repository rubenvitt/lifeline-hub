package dev.rubeen.lifeline.aktualisierung

/**
 * Die `Application` einer App mit [Updater] (LLH-2373): Hintergrundarbeit ([Pruefarbeit],
 * [Installationsarbeit]) und der Empfänger [Installationsstatus] finden darüber den einen Updater
 * der App und fragen, ob ihre Oberfläche vorn steht. `LifelineApp` und `HelferApp` tragen ihn.
 */
interface UpdaterTraeger {
    /** Einer für alle: Activity, Hintergrundarbeit und Empfänger dürfen gleichzeitig fragen. */
    val updater: Updater

    /** Steht die Oberfläche vorn (`ON_START` bis `ON_STOP` der Activity)? */
    val imVordergrund: Boolean
}
