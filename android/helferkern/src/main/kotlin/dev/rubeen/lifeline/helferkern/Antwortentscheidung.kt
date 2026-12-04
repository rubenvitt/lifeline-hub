package dev.rubeen.lifeline.helferkern

/**
 * Was der Ortungsdienst auf die Antwort des Servers auf eine Sendung tut (Spec „Ablauf“, Schritt 6;
 * gemeinsame Fälle `src-tauri/faelle/helfer.json`, Abschnitt `antwort`, je Status und `reason`).
 * Die [kennwort]e sind die der Fälle.
 */
enum class Antwort(val kennwort: String) {
    /** Gesendet: weiter im Takt. */
    WEITER("weiter"),

    /** Netzfehler, 408, 429 oder 5xx: die letzte Position behalten und später erneut senden. */
    WIEDERHOLEN("wiederholen"),

    /** Inhalt unbrauchbar (422, auch jeder andere 4xx): diese eine Position verwerfen. */
    VERWERFEN("verwerfen"),

    /** Kopplung noch unbestätigt (409): der Dienst läuft weiter, der Server speichert nichts. */
    WARTEN("warten"),

    /**
     * Angemeldet, aber gerade ohne Ortung (403 mit [Ruhegrund]: `no_role`, `tracking_off`): der
     * Dienst stoppt, die Kopplung und die Sitzung bleiben ([Phase.Ruht]).
     */
    RUHEN("ruhen"),

    /**
     * Ohne „Mich orten lassen“ angemeldet (403 `tracking_not_requested`, LLH-2391): die Ortung endet
     * ohne Ruhe und ohne Prüfung; Kopplung, Sitzung und Empfang bleiben ([Anmeldung.ortungGewuenscht]).
     */
    OHNE_ORTUNG("ohne_ortung"),

    /** Sitzung weg, nicht berechtigt oder Kopplung weg (401, 403 sonst, 404): der Dienst stoppt. */
    STOPPEN("stoppen"),
}

/**
 * Entscheidung je HTTP-Status und `reason` des Fehler-Bodys ([grund]); `0` steht für einen
 * Netzfehler ohne Antwort.
 *
 * Nur 401, 403 und 404 stoppen den Dienst, damit ein Neustart des Servers nicht die Ortung aller
 * Helfer stilllegt; ein 403 mit [Ruhegrund] lässt die Kopplung bestehen ([Antwort.RUHEN]), ebenso
 * ein 403 `tracking_not_requested` ([Antwort.OHNE_ORTUNG]). Ein anderer 4xx außer 408 und 429
 * (400, 422) ist ein Fehler dieser Sendung und wird verworfen. Eine Weiterleitung (3xx) folgt die
 * App nie (ADR-0101: nur der Server der Kopplung); sie gilt wie ein Serverfehler.
 */
fun entscheide(status: Int, grund: String? = null): Antwort = when (status) {
    in 200..299 -> Antwort.WEITER
    409 -> Antwort.WARTEN
    403 -> when {
        grund == ORTUNG_NICHT_GEWUENSCHT -> Antwort.OHNE_ORTUNG
        Ruhegrund.ausWire(grund) != null -> Antwort.RUHEN
        else -> Antwort.STOPPEN
    }
    401, 404 -> Antwort.STOPPEN
    408, 429 -> Antwort.WIEDERHOLEN
    in 400..499 -> Antwort.VERWERFEN
    else -> Antwort.WIEDERHOLEN
}

/** `reason` des 403 einer Sendung ohne „Mich orten lassen“ (`GRUND_ORTUNG_NICHT_GEWUENSCHT` in `src/routes/helfer.rs`). */
private const val ORTUNG_NICHT_GEWUENSCHT = "tracking_not_requested"

/**
 * Was die App auf die Antwort einer Route mit Geräteschlüssel (`/api/helper-devices/…`, ADR-0153)
 * tut (gemeinsame Fälle `src-tauri/faelle/helfer-einrichtung.json`, Abschnitt `antwort_heimat`).
 * Die [kennwort]e sind die der Fälle.
 */
enum class HeimatAntwort(val kennwort: String) {
    /** Erfolg. */
    WEITER("weiter"),

    /** 401: der Schlüssel ist gesperrt oder entfernt; nur die Freischaltung, keine Kopplung ([Freischaltung.nachAntwort]). */
    ENTZOGEN("entzogen"),

    /** 409 `relay_unsupported`: den Einsatz führt eine Stelle, die die Heimat nicht vermitteln kann. */
    NUR_VOR_ORT("nur_vor_ort"),

    /** 409 `enrollment_closed`: die Selbstanmeldung am Einsatz ist aus. */
    GESCHLOSSEN("geschlossen"),

    /** 503 `relay_backlog`: der Ausgang an das führende ELW ist voll. */
    VOLL("voll"),

    /** Netzfehler, 408, 429 oder 5xx: später noch einmal. */
    WIEDERHOLEN("wiederholen"),

    /** Alles andere: der Satz aus [Anzeige.meldungHeimat] oder [Anzeige.meldung]. */
    MELDUNG("meldung"),
}

/**
 * Entscheidung je HTTP-Status und `reason` des Fehler-Bodys ([grund]) für die Routen mit
 * Geräteschlüssel; `0` steht für einen Netzfehler ohne Antwort. Eine Weiterleitung folgt die App
 * nie; sie ist hier eine Meldung, weil die Person die Anfrage selbst ausgelöst hat.
 */
fun entscheideHeimat(status: Int, grund: String? = null): HeimatAntwort = when {
    status in 200..299 -> HeimatAntwort.WEITER
    status == 401 -> HeimatAntwort.ENTZOGEN
    status == 409 && grund == "relay_unsupported" -> HeimatAntwort.NUR_VOR_ORT
    status == 409 && grund == "enrollment_closed" -> HeimatAntwort.GESCHLOSSEN
    status == 503 && grund == "relay_backlog" -> HeimatAntwort.VOLL
    status == 0 || status == 408 || status == 429 || status in 500..599 -> HeimatAntwort.WIEDERHOLEN
    else -> HeimatAntwort.MELDUNG
}

/**
 * Abstand bis zur nächsten Wiederholung nach Fehlern in Folge (ADR-0101: wachsender Abstand,
 * höchstens jede Minute): 5, 10, 20, 40, 60, 60, … Sekunden. Ein `weiter` setzt zurück.
 */
class Wiederholung {
    private var fehlerInFolge = 0

    /** Abstand in Sekunden nach dem nächsten Fehler; zählt den Fehler mit. */
    fun naechsterAbstandS(): Int {
        val abstand = ANFANG_S shl minOf(fehlerInFolge, MAX_SCHRITTE)
        if (fehlerInFolge < MAX_SCHRITTE) fehlerInFolge += 1
        return minOf(abstand, OBERGRENZE_S)
    }

    /** Nach einer erfolgreichen Sendung beginnt der Abstand wieder bei 5 Sekunden. */
    fun zuruecksetzen() {
        fehlerInFolge = 0
    }

    private companion object {
        const val ANFANG_S = 5
        const val OBERGRENZE_S = 60

        /** 5 · 2^4 = 80 liegt schon über der Obergrenze; mehr Schritte zählt niemand. */
        const val MAX_SCHRITTE = 4
    }
}
