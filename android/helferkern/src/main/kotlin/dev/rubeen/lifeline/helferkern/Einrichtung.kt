package dev.rubeen.lifeline.helferkern

import dev.rubeen.lifeline.kern.ServerAdresse

// Einrichten der Helfer-App an einer Heimat (Spec
// `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, „Ablauf: eigenes
// Handy“, „Ablauf: geteiltes Gerät“, „Die Helfer-App“; ADR-0153). Gemeinsame Fälle:
// `src-tauri/faelle/helfer-einrichtung.json`.

/**
 * Wie das Handy genutzt wird; gespeichert neben der Heimat. Nur [EIGEN] hält ein Profil, ein
 * geteiltes Gerät fragt es bei jedem „Ich bin dabei“ ab und vergisst es mit dem Ende.
 */
enum class Nutzung(val wert: String) {
    /** „Mein Handy“, die Vorgabe beim ersten Start. */
    EIGEN("eigen"),

    /** „Das ist ein geteiltes Gerät“ (Bereitschaftsgerät). */
    GETEILT("geteilt");

    companion object {
        /** Nutzung aus dem gespeicherten [wert]; `null` für einen unbekannten. */
        fun from(wert: String?): Nutzung? = entries.firstOrNull { it.wert == wert }
    }
}

/**
 * Stand des Helfergeräts an der Heimat (`state` von `GET /api/helper-devices/me`). [KEINE]: kein
 * Geräteschlüssel (nur die Adresse eingegeben); dann bleibt nur der Einsatz-QR.
 */
enum class Freischaltung(val wert: String) {
    KEINE("keine"),

    /** „Wartet auf Freischaltung durch deine Organisation“. */
    BEANTRAGT("beantragt"),

    /** Die Liste „Laufende Einsätze“ lädt. */
    FREIGESCHALTET("freigeschaltet"),

    /** Gesperrt, entfernt oder abgelehnt; der Schlüssel öffnet nichts mehr. */
    ENTZOGEN("entzogen");

    /**
     * Freischaltung nach einer Antwort der Heimat: 401 ([HeimatAntwort.ENTZOGEN]) entzieht, jede
     * andere Antwort lässt sie. Eine laufende Kopplung (eigene Sitzung) berührt das nicht.
     */
    fun nachAntwort(antwort: HeimatAntwort): Freischaltung =
        if (antwort == HeimatAntwort.ENTZOGEN) ENTZOGEN else this

    companion object {
        /** Aus `state` des Servers (`GeraetZustand`: `pending`, `approved`, `blocked`); sonst `null`. */
        fun ausWire(state: String?): Freischaltung? = when (state) {
            "pending" -> BEANTRAGT
            "approved" -> FREIGESCHALTET
            "blocked" -> ENTZOGEN
            else -> null
        }
    }
}

/**
 * Server und Code eines Org-QR. [server] ist die geprüfte Herkunft wie bei [HelferZiel], den Code
 * reicht die App groß geschrieben durch (`POST /api/helper-devices/enroll`).
 */
data class OrgEinladung(val server: ServerAdresse, val code: String)

/**
 * Liest den Org-QR `https://<heimat>/helfer-org#<CODE>` (auch mit `/` am Pfad); `null` für alles
 * andere, auch einen Einsatz-QR (`/helfer`, [deuteHelferLink]). Die Adresse prüft
 * [ServerAdresse.parse] wie in `adresse.json`; `http` gilt nie. Einen Deeplink hat der Org-QR nicht.
 */
fun deuteOrgLink(text: String): OrgEinladung? {
    val link = parseLink(text) ?: return null
    if (link.schema != "https") return null
    if (link.pfad != HelferLink.ORG_PFAD && link.pfad != HelferLink.ORG_PFAD + "/") return null
    val server = herkunft("https://${link.autoritaet}") ?: return null
    return OrgEinladung(server, link.code.uppercase())
}

/**
 * Link des Org-QR aus „Adresse eingeben“ mit Org-Code (LLH-2530): `https://<adresse>/helfer-org#<CODE>`,
 * die Adresse auch ohne `https://` und mit `/` am Ende, der Code ohne Leerzeichen (Bindestriche und
 * Kleinbuchstaben nimmt der Server). `null` ohne Code; ob der Link gilt, entscheidet [deuteOrgLink]
 * (gemeinsame Fälle `eingabe_org`).
 */
fun orgEingabeLink(adresse: String, code: String): String? {
    var server = adresse.trim().trimEnd('/')
    if (!server.lowercase().startsWith("https://")) server = "https://$server"
    val ohneLeer = code.trim().replace(" ", "")
    if (ohneLeer.isEmpty()) return null
    return "$server${HelferLink.ORG_PFAD}#$ohneLeer"
}

/**
 * QR-Code aus einem Bild („Bild wählen“, LLH-2530): von den Texten aller QR-Codes im Bild der erste,
 * der ein Org-QR oder eine Helfer-Einladung ist, sonst der erste nicht leere (die Seite meldet dann
 * wie beim Scan); `null` ohne QR-Code im Bild (gemeinsame Fälle `aus_bild`).
 */
fun qrAusBild(texte: List<String>): String? {
    val gelesen = texte.filter { it.isNotBlank() }
    return gelesen.firstOrNull { deuteOrgLink(it) != null || deuteHelferLink(it) != null } ?: gelesen.firstOrNull()
}
