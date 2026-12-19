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
 * Liest den Org-QR `https://<heimat>/helfer-org#<CODE>` (auch mit `/` am Pfad) und seinen Deeplink
 * `lifeline-helfer://heimat?server=<heimat>#<CODE>` (Weiche `/helfer-org`, LLH-2456); `null` für
 * alles andere, auch einen Einsatz-QR (`/helfer`, [deuteHelferLink]). Die Adresse prüft
 * [ServerAdresse.parse] wie in `adresse.json`; `http` gilt nie.
 */
fun deuteOrgLink(text: String): OrgEinladung? {
    val link = parseLink(text) ?: return null
    val server = when (link.schema) {
        "https" -> {
            if (link.pfad != HelferLink.ORG_PFAD && link.pfad != HelferLink.ORG_PFAD + "/") return null
            herkunft("https://${link.autoritaet}")
        }
        HelferLink.SCHEMA -> deeplinkServer(link, HelferLink.ORG_BEFEHL)
        else -> null
    } ?: return null
    return OrgEinladung(server, link.code.uppercase())
}

/**
 * Was ein von außen geöffneter Org-Link tut (Deeplink der Weiche `/helfer-org`, LLH-2456;
 * gemeinsame Fälle `org_link`).
 */
enum class OrgLinkFolge(val kennwort: String) {
    /** Noch keine Heimat: die App merkt sich den Link bis zur Seite „Heimat“ der Ersteinrichtung. */
    MERKEN("merken"),

    /** Seite „Heimat“ offen: gilt wie gescannt. */
    BEANTRAGEN("beantragen"),

    /** Schon diese Heimat mit Antrag oder Freischaltung: nichts Neues. */
    NICHTS("nichts"),

    /** Eine andere Heimat (oder dieselbe ohne Freischaltung): Rückfrage „Heimat ändern?“. */
    RUECKFRAGE("rueckfrage"),

    /** An einem Einsatz angemeldet: nichts ändern, die App sagt, dass es erst nach „Ich bin raus“ geht. */
    ANGEMELDET("angemeldet"),
}

/**
 * Folge eines Org-Links [ziel] in [phase] bei der gespeicherten [heimat] (`null`: keine) und ihrer
 * [freischaltung].
 */
fun folgeAufOrgLink(phase: Phase, heimat: ServerAdresse?, freischaltung: Freischaltung, ziel: ServerAdresse): OrgLinkFolge = when {
    phase.gekoppelt -> OrgLinkFolge.ANGEMELDET
    phase is Phase.HeimatWaehlen -> OrgLinkFolge.BEANTRAGEN
    heimat == null -> OrgLinkFolge.MERKEN
    heimat == ziel && (freischaltung == Freischaltung.BEANTRAGT || freischaltung == Freischaltung.FREIGESCHALTET) ->
        OrgLinkFolge.NICHTS
    else -> OrgLinkFolge.RUECKFRAGE
}

/**
 * Nächster Schritt zur Seite „Heimat“ nach „Ändern“ in der Rückfrage eines Org-Links (LLH-2456):
 * Blatt und Anmelden abbrechen, aus dem Profil zurück, vom Ende weiter, aus Zuhause „Heimat
 * ändern“. `null` auf der Seite „Heimat“ und dort, wo kein Weg hinführt (während einer Kopplung,
 * vor dem Einrichten). Die App geht ihn mit ihren Knöpfen (Abbrechen, Zurück, Weiter, Menü).
 */
fun schrittZurHeimat(phase: Phase): Ereignis? = when (phase) {
    Phase.Zuhause -> Ereignis.HeimatAendern
    is Phase.Dabei, is Phase.Anmelden -> Ereignis.Abgemeldet
    is Phase.ProfilBearbeiten -> Ereignis.Zurueck
    is Phase.Beendet -> Ereignis.Weiter
    else -> null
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

/** Was ein an die App geteiltes Bild tut (LLH-2531, ADR-0187; gemeinsame Fälle `geteilt`). */
sealed interface GeteiltesBild {
    /** QR-Text eines Org-QR oder einer Helfer-Einladung: weiter wie ein Deeplink von außen. */
    data class Oeffnen(val text: String) : GeteiltesBild

    /** Kein QR-Code im Bild oder Bild nicht lesbar ([Anzeige.KEIN_QR_IM_BILD]). */
    data object KeinQr : GeteiltesBild

    /** Nur fremde QR-Codes ([Anzeige.KEINE_EINLADUNG]). */
    data object KeineEinladung : GeteiltesBild
}

/** Entscheidet aus den QR-Texten eines geteilten Bilds (`ACTION_SEND`), wie [qrAusBild]. */
fun geteiltesBild(texte: List<String>): GeteiltesBild {
    val text = qrAusBild(texte) ?: return GeteiltesBild.KeinQr
    return if (deuteOrgLink(text) != null || deuteHelferLink(text) != null) {
        GeteiltesBild.Oeffnen(text)
    } else {
        GeteiltesBild.KeineEinladung
    }
}
