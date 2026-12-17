package dev.rubeen.lifeline.helferkern

/**
 * Phase der Helfer-App (Spec „Die Helfer-App“, „Logik im Kern“; eigenes Handy:
 * `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, „Die Helfer-App“):
 * `Einrichten` → `HeimatWaehlen` → (`ProfilBearbeiten`) → `Zuhause`; von dort über `Dabei` oder einen
 * Einsatz-QR (`Anmelden`) → `Unbestaetigt` → `Aktiv` ⇄ `Pausiert` → `Beendet` → `Zuhause`;
 * `Aktiv` ⇄ `Ruht`, solange die Kopplung besteht, aber nicht orten darf.
 */
sealed interface Phase {
    /** Noch nicht eingerichtet: Seite „Willkommen“ („Los geht's“ oder „Das ist ein geteiltes Gerät“). */
    data object Einrichten : Phase

    /**
     * Seite „Heimat“: Org-QR scannen oder Adresse eingeben. [ersteinrichtung]: aus „Willkommen“
     * (Zurück führt dorthin), sonst aus dem Menü „Heimat ändern“ (Zurück führt nach Zuhause).
     */
    data class HeimatWaehlen(val ersteinrichtung: Boolean) : Phase

    /**
     * Seite „Profil“ („Wer bist du?“). Bei der [ersteinrichtung] ist das Profil Pflicht, ohne
     * Zurück-Knopf; die Zurück-Geste führt zur Heimat. Aus dem Menü „Profil“ führt Zurück nach Zuhause.
     */
    data class ProfilBearbeiten(val ersteinrichtung: Boolean) : Phase

    /** Seite „Zuhause“: Heimat, Freischaltung und „Laufende Einsätze“, keine Kopplung. */
    data object Zuhause : Phase

    /** Blatt „Ich bin dabei“ über Zuhause für den Einsatz [einsatzId] der Heimat. */
    data class Dabei(val einsatzId: Long) : Phase

    /** Einladung gelesen, noch nicht eingelöst: Bildschirm „Anmelden“. */
    data class Anmelden(val ziel: HelferZiel) : Phase

    /** Eingelöst, die Leitung hat noch nicht bestätigt (Wire `unbestaetigt`): Bildschirm „Wartet“. */
    data object Unbestaetigt : Phase

    /** Bestätigt: Bildschirm „Angemeldet“; die Ortung läuft, wenn die Kraft sie gewünscht hat ([Anmeldung.ortet]). */
    data object Aktiv : Phase

    /** Die Kraft hat die Ortung pausiert. */
    data object Pausiert : Phase

    /**
     * Bestätigt, aber ohne Ortung ([Ruhegrund]): Bildschirm „Angemeldet – Ortung ruht“. Der Dienst
     * ist aus, Kopplung und Sitzung bleiben; die App prüft alle [Ruhegrund.PRUEFABSTAND_S] Sekunden.
     */
    data class Ruht(val grund: Ruhegrund) : Phase

    /** Die Anmeldung ist vorbei: Bildschirm „Beendet“ mit Grund. */
    data class Beendet(val grund: Grund) : Phase

    /**
     * Ob die Phase orten lässt: ab dem Einlösen, solange die Kopplung besteht und nicht pausiert ist
     * (ADR-0101). Ob der Dienst wirklich ortet, sagt [Anmeldung.ortet] (mit dem Ortungswunsch).
     */
    val ortet: Boolean
        get() = this is Unbestaetigt || this is Aktiv

    /** Ob eine Kopplung am Server besteht (eingelöst und nicht beendet). */
    val gekoppelt: Boolean
        get() = this is Unbestaetigt || this is Aktiv || this is Pausiert || this is Ruht
}

/**
 * Was die Leitung dem Gerät beim Bestätigen gegeben hat (`is_tracker`, `person` aus
 * `GET /api/devices/me`): ohne beides sendet die App nichts (Entscheidung 7 der Spec).
 * [ortungGewuenscht] ist „Mich orten lassen“ der Kraft (`tracking_requested`, ältere Kopplungen
 * ohne Angabe: gewünscht); ohne Wunsch ortet die App nie und ruht auch nicht.
 */
data class Rolle(val isTracker: Boolean, val personId: Long?, val ortungGewuenscht: Boolean = true) {
    val darfOrten: Boolean
        get() = isTracker || personId != null
}

/** Was der Anmeldung widerfährt; die App meldet es, der Automat entscheidet die neue Phase. */
sealed interface Ereignis {
    /** „Los geht's“ ([Nutzung.EIGEN]) oder „Das ist ein geteiltes Gerät“ ([Nutzung.GETEILT]). */
    data class Eingerichtet(val nutzung: Nutzung) : Ereignis

    /**
     * Die Heimat ist gespeichert (Org-QR beantragt oder Adresse eingegeben). [profilNoetig]: eigenes
     * Handy ohne Profil; dann folgt die Seite „Profil“, sonst Zuhause.
     */
    data class HeimatGesetzt(val profilNoetig: Boolean) : Ereignis

    /** „Speichern“ auf der Seite „Profil“ mit gültigem Profil ([Profil.pruefe]). */
    data object ProfilGespeichert : Ereignis

    /** Menü „Profil“ am Zuhause. */
    data object ProfilOeffnen : Ereignis

    /** Menü „Heimat ändern“ am Zuhause. */
    data object HeimatAendern : Ereignis

    /** „Ich bin dabei“ an einem Einsatz der Liste. */
    data class DabeiGewaehlt(val einsatzId: Long) : Ereignis

    /** Zurück (Knopf oder Geste) auf Heimat, Profil oder dem Blatt „Ich bin dabei“. */
    data object Zurueck : Ereignis

    /** „Weiter“ auf der Seite „Beendet“. */
    data object Weiter : Ereignis

    /** Einsatz-QR gescannt, Deeplink geöffnet oder Code eingegeben. */
    data class Gescannt(val ziel: HelferZiel) : Ereignis

    /**
     * Eingelöst (`POST /api/devices/helpers/redeem`) oder beigetreten (`POST
     * /api/helper-devices/me/incidents/{id}/join`); [ortung] ist „Mich orten lassen“.
     */
    data class Eingeloest(val ortung: Boolean = true) : Ereignis

    /** Die Leitung hat bestätigt (Live-Ereignis). */
    data object Bestaetigt : Ereignis

    /** Antwort des Servers auf eine Sendung ([entscheide]) mit `reason` des Fehler-Bodys. */
    data class Antwortet(val antwort: Antwort, val grund: String? = null) : Ereignis

    /** Die Kraft hat pausiert. */
    data object Pausiert : Ereignis

    /** Die Kraft hat fortgesetzt (nur in der geöffneten App). */
    data object Fortgesetzt : Ereignis

    /**
     * „Ich bin raus“, Abmelden oder das Warten abgebrochen; vor dem Einlösen: Anmelden oder das Blatt
     * „Ich bin dabei“ abgebrochen.
     */
    data object Abgemeldet : Ereignis

    /**
     * Eigener Zustand vom Server (`GET /api/devices/me` oder Live): [state] und [reason] als
     * Wire-Werte (`unbestaetigt`, `aktiv`, `abgelehnt`, `beendet`; [Grund.ausWire]) und die
     * [rolle] (`Zustand.rolle` in [Wire]).
     */
    data class Zustand(val state: String, val reason: String?, val rolle: Rolle) : Ereignis

    /**
     * Der Grund eines Endes ohne Grund (401 an der Kopplung, [Grund.ENTFERNT]), wie ihn die Heimat
     * sich gemerkt hat (`last_end_reason` von `GET /api/helper-devices/me`, LLH-2455): ein
     * bekannter Wert ersetzt den allgemeinen Grund, sonst ändert sich nichts.
     */
    data class EndeErklaert(val reason: String?) : Ereignis
}

/**
 * Phase beim Start der App: mit gespeicherter Kopplung [Phase.Unbestaetigt], bis der Zustand des
 * Servers sie herstellt (auch ohne Heimat, etwa nach dem Update auf die Fassung mit Heimat: erst nach
 * dem Ende kommt die Einrichtung); sonst ohne Heimat [Phase.Einrichten], mit Heimat [Phase.Zuhause].
 * [antragOffen]: ein Org-QR der Ersteinrichtung wartet auf das Profil (gespeichert mit der Heimat);
 * dann geht es auf der Seite „Profil“ weiter, wo es vor dem Ende des Prozesses stand.
 */
fun startphase(eingerichtet: Boolean, gekoppelt: Boolean, antragOffen: Boolean = false): Phase = when {
    gekoppelt -> Phase.Unbestaetigt
    !eingerichtet -> Phase.Einrichten
    antragOffen -> Phase.ProfilBearbeiten(ersteinrichtung = true)
    else -> Phase.Zuhause
}

/**
 * Zustandsautomat der Helfer-App. Ein Ereignis, das in der Phase keinen Sinn hat, ändert nichts.
 * [eingerichtet]: eine Heimat ist gespeichert; ohne führt das Ende einer Anmeldung zurück zum
 * Einrichten statt nach Zuhause.
 */
class Anmeldung(phase: Phase = Phase.Einrichten, eingerichtet: Boolean = phase != Phase.Einrichten) {
    var phase: Phase = phase
        private set

    var eingerichtet: Boolean = eingerichtet
        private set

    /**
     * „Mich orten lassen“ der laufenden Kopplung, aus dem Einlösen und jedem Zustand des Servers;
     * 403 `tracking_not_requested` ([Antwort.OHNE_ORTUNG]) nimmt ihn zurück. Bis der Server
     * antwortet, gilt er (wie für Kopplungen ohne Angabe).
     */
    var ortungGewuenscht: Boolean = true
        private set

    /** Ob der Ortungsdienst ortet: die Phase ortet, und die Kraft hat es gewünscht (sonst nur Empfang). */
    val ortet: Boolean
        get() = phase.ortet && ortungGewuenscht

    /** Zuletzt vom Server genannte Rolle. */
    private var rolle: Rolle? = null

    /**
     * Rolle, mit der [Ruhegrund.KEINE_ROLLE] gilt (beim Eintritt und jede spätere ohne Ortung):
     * erst eine andere Rolle, die orten darf, beendet die Ruhe. Sonst begänne die App bei einer
     * Person ohne Personenortung der Organisation nach jeder Abfrage neu zu senden und bekäme
     * wieder 403.
     */
    private var rolleBeimRuhen: Rolle? = null

    fun verarbeite(ereignis: Ereignis) {
        if (ereignis is Ereignis.Zustand) rolle = ereignis.rolle
        val vorher = phase
        val neu = folge(ereignis, vorher)
        neu?.let { phase = it }
        when {
            ereignis is Ereignis.HeimatGesetzt && neu != null -> eingerichtet = true
            ereignis is Ereignis.Eingeloest && neu != null -> ortungGewuenscht = ereignis.ortung
            ereignis is Ereignis.Zustand && phase.gekoppelt -> ortungGewuenscht = ereignis.rolle.ortungGewuenscht
            ereignis is Ereignis.Antwortet && ereignis.antwort == Antwort.OHNE_ORTUNG && phase.gekoppelt ->
                ortungGewuenscht = false
        }
        val ohneOrtung = ereignis is Ereignis.Zustand && !ereignis.rolle.darfOrten
        if (phase == Phase.Ruht(Ruhegrund.KEINE_ROLLE) && (vorher != phase || ohneOrtung)) rolleBeimRuhen = rolle
    }

    /** Phasen ohne Kopplung, in denen ein Einsatz-QR zum Anmelden führt (nicht im Blatt und im Profil). */
    private val Phase.nimmtScan: Boolean
        get() = this is Phase.Einrichten || this is Phase.Zuhause || this is Phase.HeimatWaehlen ||
            this is Phase.Anmelden || this is Phase.Beendet

    /** Zuhause, oder ohne Heimat zurück zum Einrichten. */
    private fun zuhause(): Phase = if (eingerichtet) Phase.Zuhause else Phase.Einrichten

    /** Neue Phase oder `null`, wenn das Ereignis in dieser Phase nichts bewirkt. */
    private fun folge(ereignis: Ereignis, phase: Phase): Phase? = when {
        ereignis is Ereignis.Eingerichtet && phase is Phase.Einrichten -> Phase.HeimatWaehlen(ersteinrichtung = true)
        ereignis is Ereignis.HeimatGesetzt && phase is Phase.HeimatWaehlen ->
            if (ereignis.profilNoetig) Phase.ProfilBearbeiten(ersteinrichtung = true) else Phase.Zuhause
        ereignis is Ereignis.ProfilGespeichert && phase is Phase.ProfilBearbeiten -> Phase.Zuhause
        ereignis is Ereignis.ProfilOeffnen && phase is Phase.Zuhause -> Phase.ProfilBearbeiten(ersteinrichtung = false)
        ereignis is Ereignis.HeimatAendern && phase is Phase.Zuhause -> Phase.HeimatWaehlen(ersteinrichtung = false)
        ereignis is Ereignis.DabeiGewaehlt && phase is Phase.Zuhause -> Phase.Dabei(ereignis.einsatzId)
        ereignis is Ereignis.Zurueck -> zurueck(phase)
        ereignis is Ereignis.Weiter && phase is Phase.Beendet -> zuhause()
        ereignis is Ereignis.EndeErklaert && phase == Phase.Beendet(Grund.ENTFERNT) ->
            ereignis.reason?.let(Grund::ausWire)?.let(Phase::Beendet)
        // Ein neuer Scan gilt nur ohne Kopplung; während einer Anmeldung fragt die App erst, ob die
        // alte beendet werden soll, und meldet dann `Abgemeldet`. Der Einsatz-QR geht auch vor dem
        // Einrichten (Spontanhelfer); ohne Heimat führt das Ende dann zurück zum Willkommen.
        ereignis is Ereignis.Gescannt && phase.nimmtScan -> Phase.Anmelden(ereignis.ziel)
        ereignis is Ereignis.Eingeloest && (phase is Phase.Anmelden || phase is Phase.Dabei) -> Phase.Unbestaetigt
        ereignis is Ereignis.Bestaetigt && phase is Phase.Unbestaetigt -> Phase.Aktiv
        ereignis is Ereignis.Antwortet && phase.gekoppelt -> folgeAufAntwort(ereignis.antwort, ereignis.grund, phase)
        ereignis is Ereignis.Pausiert && phase is Phase.Aktiv -> Phase.Pausiert
        ereignis is Ereignis.Fortgesetzt && phase is Phase.Pausiert -> Phase.Aktiv
        ereignis is Ereignis.Abgemeldet && (phase is Phase.Anmelden || phase is Phase.Dabei) -> zuhause()
        ereignis is Ereignis.Abgemeldet && phase.gekoppelt -> Phase.Beendet(Grund.ABGEMELDET)
        // Ohne Kopplung ändert ein Zustand nichts: nach einem Neustart beginnt die App mit einer
        // gespeicherten Kopplung schon in ihr ([startphase]); eine späte Antwort nach „Ich bin raus“
        // holt sie nicht zurück.
        ereignis is Ereignis.Zustand && phase.gekoppelt -> folgeAufZustand(ereignis.state, ereignis.reason, ereignis.rolle, phase)
        else -> null
    }

    /**
     * Zurück: Heimat und Profil aus dem Menü und das Blatt führen nach Zuhause, die Heimat der
     * Ersteinrichtung zum Willkommen und das Profil der Ersteinrichtung zurück zur Heimat.
     */
    private fun zurueck(phase: Phase): Phase? = when (phase) {
        is Phase.HeimatWaehlen -> if (phase.ersteinrichtung) Phase.Einrichten else Phase.Zuhause
        is Phase.ProfilBearbeiten -> if (phase.ersteinrichtung) Phase.HeimatWaehlen(ersteinrichtung = true) else Phase.Zuhause
        is Phase.Dabei -> Phase.Zuhause
        else -> null
    }

    private fun folgeAufAntwort(antwort: Antwort, grund: String?, phase: Phase): Phase? = when (antwort) {
        // Die Sitzung ist weg; den genauen Grund kennt das Gerät aus der Antwort nicht.
        Antwort.STOPPEN -> Phase.Beendet(Grund.ENTFERNT)
        // Die Kopplung bleibt; eine eigene Pause bleibt Pause.
        Antwort.RUHEN -> if (phase == Phase.Pausiert) null else Ruhegrund.ausWire(grund)?.let(Phase::Ruht)
        // Die erste angenommene Position heißt: die Leitung hat bestätigt. Aus der Ruhe heißt ein
        // angenommenes Fortsetzen: die Ortung ist wieder an.
        Antwort.WEITER -> if (phase == Phase.Unbestaetigt || phase is Phase.Ruht) Phase.Aktiv else null
        Antwort.WARTEN -> if (phase is Phase.Ruht) Phase.Unbestaetigt else null
        // Ohne Ortungswunsch bleibt die Phase; nur der Wunsch fällt weg ([verarbeite]).
        Antwort.OHNE_ORTUNG, Antwort.WIEDERHOLEN, Antwort.VERWERFEN -> null
    }

    /**
     * Eigener Zustand vom Server, nur während einer Kopplung. Ein unbekannter Wert ändert nichts.
     *
     * `aktiv` ohne Rolle, die orten darf, ruht ([Ruhegrund.KEINE_ROLLE]), außer die Kraft hat keine
     * Ortung gewünscht ([Rolle.ortungGewuenscht]): dann ist sie einfach aktiv. Aus der Ruhe
     * [Ruhegrund.ORTUNG_AUS] führt der Zustand nicht: er nennt die Einstellung der Organisation
     * nicht, das entscheidet die Antwort auf das Fortsetzen ([Ruhegrund.pruefeMitFortsetzen]).
     */
    private fun folgeAufZustand(state: String, reason: String?, rolle: Rolle, phase: Phase): Phase? {
        val ortAus = phase == Phase.Ruht(Ruhegrund.ORTUNG_AUS)
        return when (state) {
            "unbestaetigt" -> if (phase == Phase.Unbestaetigt || ortAus) null else Phase.Unbestaetigt
            "aktiv" -> when {
                phase == Phase.Pausiert || ortAus -> null
                !rolle.darfOrten && rolle.ortungGewuenscht -> Phase.Ruht(Ruhegrund.KEINE_ROLLE)
                phase == Phase.Ruht(Ruhegrund.KEINE_ROLLE) -> if (rolle == rolleBeimRuhen) null else Phase.Aktiv
                phase == Phase.Aktiv -> null
                else -> Phase.Aktiv
            }
            "abgelehnt" -> Phase.Beendet(Grund.ABGELEHNT)
            "beendet" -> Phase.Beendet(reason?.let(Grund::ausWire) ?: Grund.ENTFERNT)
            else -> null
        }
    }

    companion object {
        /** Automat beim Start der App ([startphase]). */
        fun start(eingerichtet: Boolean, gekoppelt: Boolean, antragOffen: Boolean = false): Anmeldung =
            Anmeldung(startphase(eingerichtet, gekoppelt, antragOffen), eingerichtet)
    }
}
