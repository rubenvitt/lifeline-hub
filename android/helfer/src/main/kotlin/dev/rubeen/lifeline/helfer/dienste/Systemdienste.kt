package dev.rubeen.lifeline.helfer.dienste

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import dev.rubeen.lifeline.aktualisierung.Installation
import dev.rubeen.lifeline.aktualisierung.Updater
import dev.rubeen.lifeline.aktualisierung.UpdaterTraeger
import dev.rubeen.lifeline.helferkern.HelperTask
import dev.rubeen.lifeline.helferkern.OrgEinladung
import dev.rubeen.lifeline.helferkern.Profil
import dev.rubeen.lifeline.kern.ServerAdresse

/**
 * Was das Modell vom System braucht: Server, Ablage, Ortung und Empfang (Helfer-Dienst),
 * Mitteilungen. Im Testzustand und in den Tests gibt es keine (`HelferModell` ohne Dienste: kein
 * Netz, keine Ablage, keine Ortung, kein Empfang).
 */
interface Dienste {
    /**
     * Verbindung zu [server] mit der Sitzung [cookie] und, nur für die Routen des Geräts an der
     * Heimat, dem Geräteschlüssel [schluessel] (ADR-0153).
     */
    fun verbindung(server: ServerAdresse, cookie: String?, schluessel: String? = null): Verbindung

    fun lesen(): Sitzung?

    fun speichern(sitzung: Sitzung)

    fun loeschen()

    /**
     * Anzeigename der Fassung vor dem Profil (unverschlüsselt). Wird beim ersten Start als Profilname
     * übernommen und danach geleert (`HelferModell`).
     */
    var anzeigename: String

    /** Heimat, Nutzung, Freischaltung und Geräteschlüssel ([Heimatablage]); `null` vor dem Einrichten. */
    fun leseHeimat(): Heimat?

    fun speichereHeimat(heimat: Heimat)

    /**
     * Org-QR der Ersteinrichtung, der auf das Profil wartet ([Heimatablage]): bleibt über Zurück und
     * das Ende des Prozesses, bis „Speichern“ auf der Seite „Profil“ ihn einlöst; `null` ohne.
     */
    fun leseAntrag(): OrgEinladung?

    /** Speichert den wartenden Org-QR; `null` löscht ihn. */
    fun speichereAntrag(antrag: OrgEinladung?)

    /** Profil des eigenen Handys ([Profilablage]); `null` ohne. */
    fun leseProfil(): Profil?

    /** Speichert das Profil; `null` löscht es. `false`, wenn es sich nicht ablegen ließ. */
    fun speichereProfil(profil: Profil?): Boolean

    /** Gerätename für den Antrag: Hersteller und Modell, höchstens 60 Zeichen. */
    val geraetename: String

    /** Ob die Ortung fein oder grob erlaubt ist (nur im Vordergrund, ADR-0101). */
    val isOrtungErlaubt: Boolean

    /** Ob Mitteilungen ankommen (ab Android 13 `POST_NOTIFICATIONS`, dazu der Schalter der App). */
    val isMitteilungErlaubt: Boolean

    /**
     * Startet den Helfer-Dienst ([OrtungsDienst]) oder gibt ihm eine neue Vorgabe; `false`, wenn
     * das System ihn nicht zulässt.
     */
    fun starteDienst(vorgabe: Dienstvorgabe): Boolean

    /** Beendet Ortung und Empfang. */
    fun stoppeDienst()

    /** Eine frisch geladene Auftragsliste übernehmen ([Auftragsstand.uebernimm], mit Mitteilungen). */
    fun uebernimmAuftraege(liste: List<HelperTask>)

    /** Ein quittierter Auftrag vom Server ersetzt den alten. */
    fun ersetzeAuftrag(auftrag: HelperTask)

    /** Mitteilung zu einem Auftrag weg (geöffnet oder erledigt). */
    fun entferneMitteilung(auftragId: Long)

    /** Updater der App (LLH-2373); `null` ohne Kanal (lokaler, Debug- oder PR-Bau) und im Test. */
    val updater: Updater?
        get() = null

    /** Systemeinstellung „Unbekannte Apps installieren“ für die Helfer-App. */
    fun oeffneInstallationserlaubnis() = Unit

    /** Ablage, Fundort und PDF der Sichtung am Handy (LLH-2446); `null` im Test. */
    val sichtung: Sichtungsdienste?
        get() = null

    /** Schalter „Alarmierung empfangen“ (ADR-0176, [Heimatablage.alarmierung]), Vorgabe aus. */
    var alarmierung: Boolean

    /** Mitteilungen der Alarme ([Alarmmitteilungen]); dieselben wie im Dienst. */
    val alarmziel: Alarmziel

    /** Startet die Alarmierung im Dienst oder lässt ihn Schalter und Heimat neu lesen. */
    fun starteAlarmdienst(): Boolean

    /** Schalter aus: der Dienst schließt den Gerätestrom (und endet ohne Kopplung). */
    fun stoppeAlarmdienst()

    /** Ob die Akku-Optimierung die App beenden darf (Hinweis auf der Karte „Alarmierung“). */
    val isAkkuOptimiert: Boolean

    /** Ob Mitteilungen als Vollbild erscheinen dürfen ([Mitteilungen.isVollbildErlaubt]). */
    val isVollbildErlaubt: Boolean

    /** Systemeinstellung der Akku-Optimierung (Liste der Apps, kein eigenes Recht nötig). */
    fun oeffneAkkuEinstellungen() = Unit
}

/** Die Dienste des Systems; hält nur den Context der Anwendung. */
class Systemdienste(context: Context) : Dienste {
    private val app = context.applicationContext
    private val ablage = Sitzungsablage(app)
    private val heimatablage = Heimatablage(app)
    private val profilablage = Profilablage(app)
    private val einstellungen = app.getSharedPreferences("helfer", Context.MODE_PRIVATE)
    private val kennung = OrtungsDienst.kennung(app)
    override val sichtung: Sichtungsdienste = Sichtungssystem(app)

    override fun verbindung(server: ServerAdresse, cookie: String?, schluessel: String?): Verbindung =
        Serververbindung(server, cookie, kennung, schluessel)

    override fun lesen(): Sitzung? = ablage.lesen()

    override fun speichern(sitzung: Sitzung) = ablage.speichern(sitzung)

    override fun loeschen() = ablage.loeschen()

    override var anzeigename: String
        get() = einstellungen.getString("anzeigename", null).orEmpty()
        set(wert) {
            // Leer heißt gelöscht (nach der Übernahme ins Profil).
            if (wert.isEmpty()) {
                einstellungen.edit().remove("anzeigename").apply()
            } else {
                einstellungen.edit().putString("anzeigename", wert).apply()
            }
        }

    override fun leseHeimat(): Heimat? = heimatablage.lesen()

    override var alarmierung: Boolean
        get() = heimatablage.alarmierung
        set(an) {
            heimatablage.alarmierung = an
        }

    override fun speichereHeimat(heimat: Heimat) = heimatablage.speichern(heimat)

    override fun leseAntrag(): OrgEinladung? = heimatablage.leseAntrag()

    override fun speichereAntrag(antrag: OrgEinladung?) = heimatablage.speichereAntrag(antrag)

    override fun leseProfil(): Profil? = profilablage.lesen()

    override fun speichereProfil(profil: Profil?) = profilablage.speichern(profil)

    override val geraetename: String
        get() = geraetename(Build.MANUFACTURER, Build.MODEL)

    override val isOrtungErlaubt: Boolean
        get() = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            .any { app.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    override val isMitteilungErlaubt: Boolean
        get() = Mitteilungen.isErlaubt(app)

    override fun starteDienst(vorgabe: Dienstvorgabe): Boolean = OrtungsDienst.starte(app, vorgabe)

    override fun stoppeDienst() {
        OrtungsDienst.stoppe(app)
        Mitteilungen.entferneAlle(app, Auftragsstand.liste.value)
    }

    override fun uebernimmAuftraege(liste: List<HelperTask>) = Auftragsstand.uebernimm(app, liste)

    override fun ersetzeAuftrag(auftrag: HelperTask) = Auftragsstand.ersetze(app, auftrag)

    override fun entferneMitteilung(auftragId: Long) = Mitteilungen.entferne(app, auftragId)

    override val updater: Updater?
        get() = (app as? UpdaterTraeger)?.updater?.takeIf { it.kanal != null }

    override val alarmziel: Alarmziel = Systemalarmziel(app)

    override fun starteAlarmdienst(): Boolean = OrtungsDienst.starteAlarm(app)

    override fun stoppeAlarmdienst() = OrtungsDienst.stoppeAlarm(app)

    override val isAkkuOptimiert: Boolean
        get() = app.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(app.packageName) == false

    override val isVollbildErlaubt: Boolean
        get() = Mitteilungen.isVollbildErlaubt(app)

    override fun oeffneAkkuEinstellungen() {
        try {
            app.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            // Ohne diese Systemeinstellung bleibt der Hinweis stehen.
        }
    }

    override fun oeffneInstallationserlaubnis() {
        try {
            app.startActivity(Installation.erlaubnisIntent(app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            // Ohne diese Systemeinstellung bleibt der Hinweis stehen.
        }
    }
}

/** Name des Geräts im Antrag (`device_name`): Hersteller und Modell, getrimmt, höchstens 60 Zeichen wie der Server. */
fun geraetename(hersteller: String?, modell: String?): String =
    listOfNotNull(hersteller?.trim(), modell?.trim())
        .filter { it.isNotEmpty() }
        .joinToString(" ")
        .ifEmpty { "Android" }
        .let { name -> if (name.codePointCount(0, name.length) <= GERAETENAME_MAX) name else name.substring(0, name.offsetByCodePoints(0, GERAETENAME_MAX)).trim() }

/** Längster Gerätename (`check_antrag` in crates/lifeline-fachmodule/src/helfer/geraet.rs). */
private const val GERAETENAME_MAX = 60
