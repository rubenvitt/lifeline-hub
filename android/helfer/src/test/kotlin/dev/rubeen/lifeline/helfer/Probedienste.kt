package dev.rubeen.lifeline.helfer

import dev.rubeen.lifeline.helfer.dienste.Ablagestand
import dev.rubeen.lifeline.helfer.dienste.Alarmstand
import dev.rubeen.lifeline.helfer.dienste.Alarmziel
import dev.rubeen.lifeline.helfer.dienste.Dienste
import dev.rubeen.lifeline.helfer.dienste.Dienstvorgabe
import dev.rubeen.lifeline.helfer.dienste.Heimat
import dev.rubeen.lifeline.helfer.dienste.Rueckmeldung
import dev.rubeen.lifeline.helfer.dienste.Sichtungsdienste
import dev.rubeen.lifeline.helfer.dienste.Sitzung
import dev.rubeen.lifeline.helfer.dienste.Verbindung
import dev.rubeen.lifeline.helferkern.Antrag
import dev.rubeen.lifeline.helferkern.Antwortsendung
import dev.rubeen.lifeline.helferkern.Beitreten
import dev.rubeen.lifeline.helferkern.Einloesung
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.HelperTask
import dev.rubeen.lifeline.helferkern.OrgEinladung
import dev.rubeen.lifeline.helferkern.Profil
import dev.rubeen.lifeline.helferkern.Sichtungslage
import dev.rubeen.lifeline.helferkern.ZielEingabe
import dev.rubeen.lifeline.kern.ServerAdresse

/**
 * Doppel der Dienste für die Modell-Tests: Ablage im Speicher, Server als Tabelle von Antworten je
 * Route, jede Anfrage im [protokoll] (mit Server und Schlüssel). Kein Netz, keine Ortung.
 */
class Probedienste(
    var heimat: Heimat? = null,
    var profil: Profil? = null,
    var sitzung: Sitzung? = null,
    var antrag: OrgEinladung? = null,
    override var anzeigename: String = "",
    override val geraetename: String = "Pixel 9",
    /** Ablage der Sichtung im Speicher; ohne (`null`) sichtet und sendet das Modell nicht. */
    override val sichtung: Sichtungsdienste? = null,
) : Dienste {
    /** Eine Anfrage: Route, Server, Geräteschlüssel und Body. */
    data class Anfrage(val route: String, val server: ServerAdresse, val schluessel: String?, val body: Any? = null)

    val protokoll = mutableListOf<Anfrage>()
    val vorgaben = mutableListOf<Dienstvorgabe>()
    var gestoppt = 0

    /**
     * Antwort je Route (`beantragen`, `selbst`, `katalog`, `einsaetze`, `heimatZiele`, `beitreten`,
     * `sendeziele`, `sichtungSenden`, `sichtungSendenKopplung`, …).
     */
    val antworten = mutableMapOf<String, Rueckmeldung>()

    /** Läuft bei jeder Anfrage mit ihrer Route, bevor die Antwort kommt (etwas ändert sich, während sie unterwegs ist). */
    var beiAnfrage: ((String) -> Unit)? = null

    /** Sitzung, die `einloesen` und `beitreten` mit 201 setzen. */
    var neuesCookie: String? = "lifeline_sid=probe"

    fun anfragen(route: String) = protokoll.filter { it.route == route }

    override fun verbindung(server: ServerAdresse, cookie: String?, schluessel: String?): Verbindung =
        Probeverbindung(server, cookie, schluessel)

    override fun lesen(): Sitzung? = sitzung

    override fun speichern(sitzung: Sitzung) {
        this.sitzung = sitzung
    }

    override fun loeschen() {
        sitzung = null
    }

    override fun leseHeimat(): Heimat? = heimat

    override fun speichereHeimat(heimat: Heimat) {
        this.heimat = heimat
    }

    override fun leseAntrag(): OrgEinladung? = antrag

    override fun speichereAntrag(antrag: OrgEinladung?) {
        this.antrag = antrag
    }

    override fun leseProfil(): Profil? = profil

    /** `false` spielt einen Keystore, der nicht verschlüsselt. */
    var profilAblegbar = true

    override fun speichereProfil(profil: Profil?): Boolean {
        if (!profilAblegbar) return false
        this.profil = profil
        return true
    }

    override var alarmierung: Boolean = false

    /** Mitteilungen der Alarme: gezeigt (Alarm und Stufe), Probealarme, entfernt. */
    inner class Probealarmziel : Alarmziel {
        val gezeigt = mutableListOf<Pair<Long, Int>>()
        var proben = 0
        val entfernt = mutableListOf<Long>()

        override fun zeige(a: HelferAlarm, stufe: Int): Boolean {
            gezeigt += a.id to stufe
            return true
        }

        override fun zeigeProbe() {
            proben += 1
        }

        override fun entferne(alarmId: Long) {
            entfernt += alarmId
        }

        override fun verbunden(an: Boolean) {
            Alarmstand.verbunden.value = an
        }

        override fun entzogen() = Unit
    }

    override val alarmziel = Probealarmziel()

    /** Wie oft das Modell den Dienst für die Alarmierung anstieß bzw. abschaltete. */
    var alarmdienstGestartet = 0
    var alarmdienstGestoppt = 0

    override fun starteAlarmdienst(): Boolean {
        alarmdienstGestartet += 1
        return true
    }

    override fun stoppeAlarmdienst() {
        alarmdienstGestoppt += 1
    }

    override var isAkkuOptimiert: Boolean = false
    override var isVollbildErlaubt: Boolean = true

    override var isOrtungErlaubt: Boolean = true
    override val isMitteilungErlaubt: Boolean = true

    override fun starteDienst(vorgabe: Dienstvorgabe): Boolean {
        vorgaben += vorgabe
        return true
    }

    override fun stoppeDienst() {
        gestoppt += 1
    }

    override fun uebernimmAuftraege(liste: List<HelperTask>) = Unit

    override fun ersetzeAuftrag(auftrag: HelperTask) = Unit

    override fun entferneMitteilung(auftragId: Long) = Unit

    private inner class Probeverbindung(
        override val server: ServerAdresse,
        override var cookie: String?,
        private val schluessel: String?,
    ) : Verbindung {
        private fun antwort(route: String, body: Any? = null): Rueckmeldung {
            protokoll += Anfrage(route, server, schluessel, body)
            beiAnfrage?.invoke(route)
            return antworten[route] ?: Rueckmeldung.NETZFEHLER
        }

        override fun ziele(code: String) = antwort("ziele", code)

        override fun einloesen(einloesung: Einloesung) = antwort("einloesen", einloesung).also {
            if (it.status == 201) cookie = neuesCookie
        }

        override fun zustand() = antwort("zustand")

        override fun zielAendern(ziel: ZielEingabe) = antwort("zielAendern", ziel)

        override fun pausiere(pausiert: Boolean) = antwort("pausiere", pausiert)

        override fun abmelden() = antwort("abmelden").also { cookie = null }

        override fun raus() = antwort("raus").also { cookie = null }

        override fun auftraege() = antwort("auftraege")

        override fun annehmen(auftragId: Long, empfaengerId: Long) = antwort("annehmen")

        override fun ablehnen(auftragId: Long, empfaengerId: Long, grund: String?) = antwort("ablehnen")

        override fun erledigt(auftragId: Long, empfaengerId: Long, rueckmeldung: String?) = antwort("erledigt")

        override fun frei() = antwort("frei")

        override fun beantragen(antrag: Antrag) = antwort("beantragen", antrag)

        override fun selbst() = antwort("selbst")

        override fun katalog() = antwort("katalog")

        override fun einsaetze() = antwort("einsaetze")

        override fun heimatZiele(einsatzId: Long) = antwort("heimatZiele", einsatzId)

        override fun beitreten(einsatzId: Long, beitreten: Beitreten) = antwort("beitreten", beitreten).also {
            if (it.status == 201) cookie = neuesCookie
        }

        override fun sendeziele() = antwort("sendeziele")

        /** Body roh, wie der Kern ihn baut; im [protokoll] als Paar aus Einsatz und Body. */
        override fun sichtungSenden(einsatzId: Long, body: String) = antwort("sichtungSenden", einsatzId to body)

        override fun sichtungSendenKopplung(body: String) = antwort("sichtungSendenKopplung", body)
        override fun sichtungsstand(einsatzId: Long, body: String) = antwort("sichtungsstand:$einsatzId", body)
        override fun sichtungsstandKopplung(body: String) = antwort("sichtungsstandKopplung", body)

        override fun alarme() = antwort("alarme")

        /** Im [protokoll] als Paar aus Alarm und Body. */
        override fun antworten(alarmId: Long, sendung: Antwortsendung) = antwort("antworten", alarmId to sendung)

        override fun zugestellt(alarmId: Long) = antwort("zugestellt", alarmId)

        override fun probealarm() = antwort("probealarm")
    }
}

/** Ablage der Sichtung im Speicher, ohne Fundort (für Tests des [HelferModell] mit Sichtung). */
class Probesichtung : Sichtungsdienste {
    var stand: Ablagestand = Ablagestand.Leer

    override fun lesen(): Ablagestand = stand

    override fun speichern(lage: Sichtungslage): Boolean {
        stand = Ablagestand.Lage(lage)
        return true
    }

    override fun loeschen() {
        stand = Ablagestand.Leer
    }

    override suspend fun messeFundort(): Fundort? = null
}
