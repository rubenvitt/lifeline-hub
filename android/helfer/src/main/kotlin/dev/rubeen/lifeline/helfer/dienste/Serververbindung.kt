package dev.rubeen.lifeline.helfer.dienste

import android.util.Log
import dev.rubeen.lifeline.helferkern.Antrag
import dev.rubeen.lifeline.helferkern.Antwortsendung
import dev.rubeen.lifeline.helferkern.Antwort
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Beitreten
import dev.rubeen.lifeline.helferkern.Einloesung
import dev.rubeen.lifeline.helferkern.Fehler
import dev.rubeen.lifeline.helferkern.HeimatAntwort
import dev.rubeen.lifeline.helferkern.Position
import dev.rubeen.lifeline.helferkern.Wire
import dev.rubeen.lifeline.helferkern.ZielEingabe
import dev.rubeen.lifeline.helferkern.entscheide
import dev.rubeen.lifeline.helferkern.entscheideHeimat
import dev.rubeen.lifeline.kern.ServerAdresse
import java.io.IOException
import java.net.HttpCookie
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Antwort des Servers; [status] `0` heißt Netzfehler ohne Antwort (wie [entscheide]). */
data class Rueckmeldung(val status: Int, val text: String) {
    /** Entscheidung nach Status und `reason` (ein 403 mit `Ruhegrund` ruht, statt zu stoppen). */
    val antwort: Antwort get() = entscheide(status, grund)
    val isErfolg: Boolean get() = status in 200..299

    /** Fehler-Body `{error, reason?}`. */
    val fehler: Fehler get() = Wire.fehler(text)

    /** `reason` des Fehler-Bodys; `null` bei Erfolg oder ohne Grund. */
    val grund: String? get() = if (isErfolg) null else fehler.reason

    /** Satz für die Seite, wenn die Anfrage abgewiesen wurde. */
    val meldung: String get() = fehler.let { Anzeige.meldung(status, it.reason, it.error) }

    /** Entscheidung für eine Route mit Geräteschlüssel (`/api/helper-devices/me…`, ADR-0153). */
    val heimatAntwort: HeimatAntwort get() = entscheideHeimat(status, grund)

    /** Satz zu einer Antwort der Heimat: eigener Satz des Kerns, sonst wie [meldung]. */
    val meldungHeimat: String get() = Anzeige.meldungHeimat(heimatAntwort, fehler.error) ?: meldung

    companion object {
        val NETZFEHLER = Rueckmeldung(0, "")
    }
}

/**
 * Was das Modell vom Server braucht: die Routen der Kopplung (Sitzung) und der Heimat
 * (Geräteschlüssel). [Serververbindung] führt sie aus; Tests setzen ein Doppel ein. Jede Anfrage
 * blockiert; Aufrufer rufen sie außerhalb des Hauptfadens.
 */
interface Verbindung {
    val server: ServerAdresse

    /** Sitzung der Kopplung (`lifeline_sid`), nach dem Einlösen oder Beitreten aus `Set-Cookie`. */
    val cookie: String?

    fun ziele(code: String): Rueckmeldung

    fun einloesen(einloesung: Einloesung): Rueckmeldung

    fun zustand(): Rueckmeldung

    fun zielAendern(ziel: ZielEingabe): Rueckmeldung

    fun pausiere(pausiert: Boolean): Rueckmeldung

    /** `POST /api/auth/logout`: beendet die Sitzung, entlässt nicht. */
    fun abmelden(): Rueckmeldung

    /** „Ich bin raus“ (`POST /api/devices/me/leave`): beendet die Kopplung und entlässt die Kraft. */
    fun raus(): Rueckmeldung

    fun auftraege(): Rueckmeldung

    fun annehmen(auftragId: Long, empfaengerId: Long): Rueckmeldung

    fun ablehnen(auftragId: Long, empfaengerId: Long, grund: String?): Rueckmeldung

    fun erledigt(auftragId: Long, empfaengerId: Long, rueckmeldung: String?): Rueckmeldung

    /** „Frei“ ohne Auftrag (LLH-2156, `POST /api/devices/me/available`): 204, vermittelt 202. */
    fun frei(): Rueckmeldung

    // Heimat (ADR-0153, src/routes/helfer_geraet.rs)

    /** Org-QR einlösen, Freischaltung beantragen; ohne Schlüssel, die Antwort bringt ihn. */
    fun beantragen(antrag: Antrag): Rueckmeldung

    /** Stand der Freischaltung (`GET /api/helper-devices/me`), in jedem Zustand. */
    fun selbst(): Rueckmeldung

    /** Katalog der Qualifikationen der Organisation; nur freigeschaltet. */
    fun katalog(): Rueckmeldung

    /** „Laufende Einsätze“ der Organisation; nur freigeschaltet. */
    fun einsaetze(): Rueckmeldung

    /** Ziele eines Einsatzes der Liste für das Blatt „Ich bin dabei“. */
    fun heimatZiele(einsatzId: Long): Rueckmeldung

    /** „Ich bin dabei“: 201 mit Set-Cookie und Zustand wie das Einlösen. */
    fun beitreten(einsatzId: Long, beitreten: Beitreten): Rueckmeldung

    // An Hub senden (LLH-2447): der Body kommt roh aus dem Kern (`Sendeauftrag.kodiert`).

    /** Einsätze der Heimat, an die eine Sichtung gehen kann; nur freigeschaltet. */
    fun sendeziele(): Rueckmeldung

    /** Sichtung an einen Einsatz der Heimat (Geräteschlüssel). */
    fun sichtungSenden(einsatzId: Long, body: String): Rueckmeldung

    /** Sichtung über die Kopplung (Sitzung); 403 `not_confirmed` vor der Bestätigung beendet sie nicht. */
    fun sichtungSendenKopplung(body: String): Rueckmeldung

    /** Stand der eigenen Patienten im Hub (LLH-2451, Geräteschlüssel); es wird nichts geschrieben. */
    fun sichtungsstand(einsatzId: Long, body: String): Rueckmeldung

    /** Stand der eigenen Patienten im Einsatz der Kopplung (Sitzung, LLH-2451). */
    fun sichtungsstandKopplung(body: String): Rueckmeldung

    // Alarme (ADR-0176, src/routes/helfer_alarm.rs): Geräteschlüssel an der Heimat.

    /** Offene Alarme des Geräts (`GET …/me/alarms`); der Gerätestrom wiederholt nichts. */
    fun alarme(): Rueckmeldung

    /** Antwort auf einen Alarm (`POST …/alarms/{id}/response`), 204. */
    fun antworten(alarmId: Long, sendung: Antwortsendung): Rueckmeldung

    /** Zustellung eines Alarms (`POST …/alarms/{id}/delivered`); nie für den Probealarm (ID 0). */
    fun zugestellt(alarmId: Long): Rueckmeldung

    /** „Probealarm an mich“ (`POST …/me/test-alarm`): 202, 429 höchstens einmal je Minute. */
    fun probealarm(): Rueckmeldung
}

/**
 * Verbindung zum Server der einen Kopplung (ADR-0101: nur an diesen Server und nur mit der Sitzung
 * dieser Kopplung). `HttpURLConnection` ohne gemeinsamen Cookie-Speicher und ohne Weiterleitungen:
 * das Cookie `lifeline_sid` (unter TLS `__Host-lifeline_sid`, LLH-2397) nimmt die Verbindung aus
 * `Set-Cookie` selbst an und schickt es selbst mit; abgelegt wird nur sein Wert, verschlüsselt in
 * der [Sitzungsablage]. Jede Anfrage blockiert; Aufrufer
 * rufen sie außerhalb des Hauptfadens.
 */
class Serververbindung(
    override val server: ServerAdresse,
    cookie: String?,
    private val kennung: String,
    private val schluessel: String? = null,
    /** Öffnet eine Verbindung zu einer Adresse; Tests setzen eine ohne Netz ein. */
    private val oeffnen: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
) : Verbindung {
    @Volatile
    override var cookie: String? = cookie
        private set

    // Routen (src/app.rs).

    // Der Code steht im Body, nie in der Adresse: sonst hielten ihn Zugriffsprotokolle fest.
    override fun ziele(code: String): Rueckmeldung = anfrage("POST", "api/devices/helpers/targets", Wire.zielanfrage(code))

    override fun einloesen(einloesung: Einloesung): Rueckmeldung =
        anfrage("POST", "api/devices/helpers/redeem", Wire.einloesung(einloesung))

    override fun zustand(): Rueckmeldung = anfrage("GET", "api/devices/me")

    override fun zielAendern(ziel: ZielEingabe): Rueckmeldung = anfrage("PUT", "api/devices/me", Wire.zielaenderung(ziel))

    fun sende(position: Position): Rueckmeldung = anfrage("PUT", "api/devices/me/position", Wire.position(position))

    override fun pausiere(pausiert: Boolean): Rueckmeldung = anfrage("PUT", "api/devices/me/position", Wire.pause(pausiert))

    override fun abmelden(): Rueckmeldung = anfrage("POST", "api/auth/logout").also { cookie = null }

    override fun raus(): Rueckmeldung = anfrage("POST", "api/devices/me/leave").also { cookie = null }

    // Heimat (ADR-0153): der Schlüssel geht nur an `/api/helper-devices/me…` ([anfrage]).

    override fun beantragen(antrag: Antrag): Rueckmeldung = anfrage("POST", "api/helper-devices/enroll", Wire.antrag(antrag))

    override fun selbst(): Rueckmeldung = anfrage("GET", "api/helper-devices/me")

    override fun katalog(): Rueckmeldung = anfrage("GET", "api/helper-devices/me/qualifications")

    override fun einsaetze(): Rueckmeldung = anfrage("GET", "api/helper-devices/me/incidents")

    override fun heimatZiele(einsatzId: Long): Rueckmeldung = anfrage("GET", "api/helper-devices/me/incidents/$einsatzId/targets")

    override fun beitreten(einsatzId: Long, beitreten: Beitreten): Rueckmeldung =
        anfrage("POST", "api/helper-devices/me/incidents/$einsatzId/join", Wire.beitreten(beitreten))

    // An Hub senden (LLH-2447, crates/lifeline-fachmodule/src/helfer/sichtung.rs): der Body geht roh, wie der Kern ihn baut.

    override fun sendeziele(): Rueckmeldung = anfrage("GET", "api/helper-devices/me/triage/incidents")

    override fun sichtungSenden(einsatzId: Long, body: String): Rueckmeldung =
        anfrage("POST", "api/helper-devices/me/incidents/$einsatzId/triage", body)

    override fun sichtungSendenKopplung(body: String): Rueckmeldung = anfrage("POST", "api/devices/me/triage", body)

    // Rückkanal vom Hub (LLH-2451, crates/lifeline-fachmodule/src/helfer/sichtung_stand.rs).

    override fun sichtungsstand(einsatzId: Long, body: String): Rueckmeldung =
        anfrage("POST", "api/helper-devices/me/incidents/$einsatzId/triage/state", body)

    override fun sichtungsstandKopplung(body: String): Rueckmeldung = anfrage("POST", "api/devices/me/triage/state", body)

    // Alarme (ADR-0176): nur mit Geräteschlüssel an der Heimat.

    override fun alarme(): Rueckmeldung = anfrage("GET", "api/helper-devices/me/alarms")

    override fun antworten(alarmId: Long, sendung: Antwortsendung): Rueckmeldung =
        anfrage("POST", "api/helper-devices/me/alarms/$alarmId/response", Wire.antwortsendung(sendung))

    // Der Probealarm ist nicht gespeichert: nichts zu melden, keine Anfrage.
    override fun zugestellt(alarmId: Long): Rueckmeldung =
        if (alarmId <= 0) Rueckmeldung.NETZFEHLER else anfrage("POST", "api/helper-devices/me/alarms/$alarmId/delivered")

    override fun probealarm(): Rueckmeldung = anfrage("POST", "api/helper-devices/me/test-alarm")

    // Aufträge (ADR-0111, src/routes/helfer.rs).

    override fun auftraege(): Rueckmeldung = anfrage("GET", "api/devices/me/tasks")

    /** Älterer Weg „Übernommen“; die App bietet ihn nicht mehr an (LLH-2154), der Server behält ihn. */
    fun quittiere(auftragId: Long, empfaengerId: Long): Rueckmeldung =
        anfrage("POST", "api/devices/me/tasks/$auftragId/recipients/$empfaengerId/acknowledge")

    // Zeilenschritte (LLH-2154): Antwort ist der Auftrag (`HelperTask`).

    override fun annehmen(auftragId: Long, empfaengerId: Long): Rueckmeldung =
        anfrage("POST", "api/devices/me/tasks/$auftragId/recipients/$empfaengerId/accept")

    override fun ablehnen(auftragId: Long, empfaengerId: Long, grund: String?): Rueckmeldung =
        anfrage("POST", "api/devices/me/tasks/$auftragId/recipients/$empfaengerId/decline", Wire.ablehnung(grund))

    override fun erledigt(auftragId: Long, empfaengerId: Long, rueckmeldung: String?): Rueckmeldung =
        anfrage("POST", "api/devices/me/tasks/$auftragId/recipients/$empfaengerId/complete", Wire.erledigung(rueckmeldung))

    override fun frei(): Rueckmeldung = anfrage("POST", "api/devices/me/available", "{}")

    /** Die gerade offene Live-Verbindung; [trenneLive] bricht ein blockiertes Lesen ab. */
    @Volatile
    private var liveVerbindung: HttpURLConnection? = null

    /**
     * Hält `GET /api/incidents/{id}/live` offen und gibt jede Zeile an [zeile] (ohne Zeilenende);
     * [offen] läuft einmal, sobald der Strom steht. Blockiert bis zum Ende des Stroms, einem
     * Netzfehler oder [trenneLive]. Liefert den Status des Aufbaus (`0` ohne Antwort); wie die
     * anderen Anfragen ohne Weiterleitung und nur mit dem Cookie dieser Kopplung.
     */
    fun live(einsatzId: Long, offen: () -> Unit, zeile: (String) -> Unit): Int =
        strom("api/incidents/$einsatzId/live", offen, zeile)

    /**
     * Hält den Gerätestrom `GET /api/helper-devices/me/live` (ADR-0176) zur Heimat offen, wie
     * [live], nur mit dem Geräteschlüssel als Bearer statt eines Cookies.
     */
    fun geraeteLive(offen: () -> Unit, zeile: (String) -> Unit): Int = strom("api/helper-devices/me/live", offen, zeile)

    private fun strom(pfad: String, offen: () -> Unit, zeile: (String) -> Unit): Int {
        val verbindung = try {
            oeffnen(URL(server.text.trimEnd('/') + "/" + pfad))
        } catch (_: IOException) {
            return 0
        }
        liveVerbindung = verbindung
        return try {
            verbindung.requestMethod = "GET"
            verbindung.connectTimeout = 15_000
            // Der Server sendet regelmäßig ein Lebenszeichen; bleibt es so lange aus, ist die Leitung tot.
            verbindung.readTimeout = LIVE_STILLE_MS
            verbindung.instanceFollowRedirects = false
            verbindung.useCaches = false
            verbindung.setRequestProperty("Accept", "text/event-stream")
            verbindung.setRequestProperty("User-Agent", kennung)
            cookie?.let { verbindung.setRequestProperty("Cookie", cookieKopf(it)) }
            schluesselFuer(pfad)?.let { verbindung.setRequestProperty("Authorization", "Bearer $it") }
            val status = verbindung.responseCode
            uebernimmCookie(verbindung.headerFields)
            if (status !in 200..299) return status
            offen()
            verbindung.inputStream.bufferedReader(Charsets.UTF_8).use { leser ->
                while (true) {
                    val z = leser.readLine() ?: break
                    zeile(z)
                }
            }
            status
        } catch (_: IOException) {
            0
        } finally {
            liveVerbindung = null
            verbindung.disconnect()
        }
    }

    /**
     * Beendet die Live-Verbindung von außen (Dienst endet, Empfang aus). Die offene Verbindung wird
     * hier gegriffen, damit ein gleich danach geöffneter Strom bleibt; `disconnect` schließt den
     * Socket (bei TLS mit einem Schreiben) und läuft deshalb auf einem eigenen Faden, nie auf dem
     * Hauptfaden.
     */
    fun trenneLive() {
        val offen = liveVerbindung ?: return
        thread(name = "helfer-live-trennen", isDaemon = true) { offen.disconnect() }
    }

    private fun anfrage(methode: String, pfad: String, body: String? = null): Rueckmeldung {
        val verbindung = try {
            oeffnen(URL(server.text.trimEnd('/') + "/" + pfad))
        } catch (_: IOException) {
            return Rueckmeldung.NETZFEHLER
        }
        return try {
            verbindung.requestMethod = methode
            verbindung.connectTimeout = 15_000
            verbindung.readTimeout = 20_000
            // Nie an einen anderen Server, auch nicht über eine Weiterleitung.
            verbindung.instanceFollowRedirects = false
            verbindung.useCaches = false
            verbindung.setRequestProperty("Accept", "application/json")
            verbindung.setRequestProperty("User-Agent", kennung)
            cookie?.let { verbindung.setRequestProperty("Cookie", cookieKopf(it)) }
            schluesselFuer(pfad)?.let { verbindung.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                val daten = body.toByteArray(Charsets.UTF_8)
                verbindung.doOutput = true
                verbindung.setRequestProperty("Content-Type", "application/json")
                verbindung.setFixedLengthStreamingMode(daten.size)
                verbindung.outputStream.use { it.write(daten) }
            }
            val status = verbindung.responseCode
            if (status in 300..399) {
                // Nicht gefolgt (ADR-0101); gilt wie ein Serverfehler ([entscheide]: wiederholen).
                // Ohne Ziel und ohne Cookie im Protokoll.
                Log.w(TAG, "Weiterleitung $status auf $methode /$pfad nicht gefolgt")
            }
            val strom = if (status >= 400) verbindung.errorStream else verbindung.inputStream
            val text = strom?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            uebernimmCookie(verbindung.headerFields)
            Rueckmeldung(status, text)
        } catch (_: IOException) {
            Rueckmeldung.NETZFEHLER
        } finally {
            verbindung.disconnect()
        }
    }

    /** Der Geräteschlüssel geht nur an die Routen des Geräts, nie an eine andere (ADR-0153). */
    private fun schluesselFuer(pfad: String): String? = schluessel?.takeIf { pfad.startsWith(GERAET_PFAD) }

    /** Nimmt ein neues Sitzungs-Cookie aus `Set-Cookie` an; ein leeres oder abgelaufenes löscht es. */
    private fun uebernimmCookie(koepfe: Map<String?, List<String>>) {
        val zeilen = koepfe.entries.filter { it.key.equals("Set-Cookie", ignoreCase = true) }.flatMap { it.value }
        cookie = sitzungAus(zeilen, cookie)
    }

    companion object {
        /** `SESSION_COOKIE` in crates/lifeline-fachmodule/src/auth/session.rs. */
        const val COOKIE_NAME = "lifeline_sid"

        /** `SESSION_COOKIE_TLS` in crates/lifeline-fachmodule/src/auth/session.rs: der Name unter TLS (LLH-2397). */
        const val COOKIE_NAME_TLS = "__Host-lifeline_sid"

        /**
         * Der `Cookie`-Kopf für die Sitzung. Die App spricht nur https (`ServerAdresse`); sie schickt
         * die Sitzung unter beiden Namen, damit sie auch mit einem Server spricht, der `__Host-` noch
         * nicht kennt. Ein neuer Server liest unter TLS nur `__Host-` (LLH-2397, ADR-0180), einer
         * hinter einem Proxy ohne `X-Forwarded-Proto` nur den alten Namen.
         */
        fun cookieKopf(wert: String): String = "$COOKIE_NAME_TLS=$wert; $COOKIE_NAME=$wert"

        /**
         * Die Sitzung nach den `Set-Cookie`-Zeilen einer Antwort: `__Host-lifeline_sid` gilt vor
         * `lifeline_sid` (beim Umschreiben löscht der Server das alte in derselben Antwort, LLH-2397),
         * leer oder abgelaufen heißt abgemeldet, ohne beide bleibt [bisher].
         */
        fun sitzungAus(zeilen: List<String>, bisher: String?): String? {
            val cookies = zeilen.flatMap { zeile ->
                try {
                    HttpCookie.parse(zeile)
                } catch (_: IllegalArgumentException) {
                    emptyList()
                }
            }
            val neu = cookies.firstOrNull { it.name == COOKIE_NAME_TLS }
                ?: cookies.firstOrNull { it.name == COOKIE_NAME }
                ?: return bisher
            return if (neu.value.isNullOrEmpty() || neu.hasExpired()) null else neu.value
        }

        private const val TAG = "LifelineHelfer"

        /** Routen mit Geräteschlüssel (`HELFERGERAET_ROUTEN` in crates/lifeline-fachmodule/src/helfer/geraet.rs). */
        private const val GERAET_PFAD = "api/helper-devices/me"

        /** Längste Stille im Live-Strom, bevor die App neu verbindet (Lebenszeichen alle 15 s, crates/lifeline-fachmodule/src/live/strom.rs). */
        private const val LIVE_STILLE_MS = 45_000
    }
}
