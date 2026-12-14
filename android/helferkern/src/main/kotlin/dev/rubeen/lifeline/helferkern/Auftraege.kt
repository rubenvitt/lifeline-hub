package dev.rubeen.lifeline.helferkern

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Stand einer eigenen Empfängerzeile, wie die App ihn zeigt. */
sealed interface Quittungsstand {
    /** Noch nicht übernommen: Knopf „Übernommen“. */
    data object Offen : Quittungsstand

    /** Übernommen um [um] (Serverzeit, UTC) von [von] (Anzeigename), auch von einem anderen Helfer. */
    data class Quittiert(val um: String, val von: String?) : Quittungsstand

    /** Die Leitung hat den Auftrag aufgehoben: durchgestrichen, kein Knopf. Geht jeder Quittung vor. */
    data object Aufgehoben : Quittungsstand
}

/**
 * Stand der eigenen Empfängerzeile im Ablauf annehmen, ablehnen, erledigt (LLH-2154; gemeinsame
 * Fälle `schritt`, [wire] wie dort). [AUFGEHOBEN] geht jedem anderen vor, [AUFTRAG_ERLEDIGT]
 * (die Leitung hat den ganzen Auftrag erledigt oder abgenommen) folgt nach erledigt und abgelehnt.
 */
enum class Zeilenstand(val wire: String) {
    /** Noch ohne Schritt. */
    NEU("neu"),

    /** Nur quittiert (älterer Weg „Übernommen“). */
    QUITTIERT("quittiert"),
    ANGENOMMEN("angenommen"),
    ABGELEHNT("abgelehnt"),
    ERLEDIGT("erledigt"),
    AUFGEHOBEN("aufgehoben"),
    AUFTRAG_ERLEDIGT("auftrag_erledigt"),
}

/** Ein Schritt, den die App an einer eigenen Zeile anbietet ([wire] wie in den Fällen `schritt`). */
enum class Zeilenschritt(val wire: String, val text: String) {
    ANNEHMEN("annehmen", "Annehmen"),
    ABLEHNEN("ablehnen", "Ablehnen"),
    ERLEDIGT("erledigt", "Erledigt"),
}

/**
 * Rückfrage vor einem Schritt (Ablehnen, Erledigt): Titel, Feld, Knopf und die längste Eingabe.
 * Annehmen fragt nicht ([Auftraege.rueckfrage] gibt `null`).
 */
data class Rueckfrage(val titel: String, val feld: String, val bestaetigen: String, val laengste: Int)

/** Eine Angabe des Auftrags im Detail: kleine Bezeichnung und Wert ([Auftraege.angaben]). */
data class Angabe(val art: Art, val wert: String) {
    enum class Art(val bezeichnung: String) {
        AUFTRAG("Auftrag"),
        LAGE("Lage"),
        ABSICHT("Absicht"),
        ORT("Ort"),
        WEG("Weg"),
        ZEIT("Zeit"),
        MITTEL("Mittel"),
        VERBINDUNG("Verbindung"),
        SICHERHEIT("Sicherheit"),
        FRIST("Frist"),
        ERTEILT("Erteilt"),
        PRIORITAET("Priorität"),
    }

    val bezeichnung: String get() = art.bezeichnung
}

/**
 * Entscheidungen zur Auftragsliste der Helfer-App (ADR-0111; gemeinsame Fälle
 * `src-tauri/faelle/helfer-auftrag.json`, Abschnitte `ordnung`, `mitteilung`, `quittungsstand`,
 * `schritt`).
 */
object Auftraege {
    /** Eine Mitteilung bekommt nur ein Auftrag, der höchstens so alt ist (Entwurf: „jünger als 10 Minuten“). */
    const val MITTEILUNG_FENSTER_MS = 10 * 60 * 1_000L

    /**
     * Zeitpunkte nach dem Erteilen, zu denen der Pager an einen offenen Auftrag erinnert (Stufe 1,
     * 2; LLH-2157, gemeinsame Fälle Abschnitt `erinnerung`, wie `ERINNERUNG_NACH_S` im Server).
     */
    val ERINNERUNG_NACH_MS = listOf(120_000L, 300_000L)

    /**
     * Die Stufe der Erinnerung zu [jetztMs]: wie viele Zeitpunkte aus [ERINNERUNG_NACH_MS] seit dem
     * Erteilen vergangen sind; 0 ohne lesbare Zeit.
     */
    fun erinnerungsstufe(a: HelperTask, jetztMs: Long): Int {
        val erteilt = Wire.serverzeit(a.issuedAt)?.toEpochMilli() ?: return 0
        return ERINNERUNG_NACH_MS.count { jetztMs - erteilt >= it }
    }

    /**
     * Die neue Stufe, an die der Pager für [a] jetzt erinnert, oder `null`: nur solange [a] offen
     * ist und nur über [gemeldeteStufe] hinaus (jede Stufe einmal; eine verpasste springt auf die
     * letzte fällige).
     */
    fun erinnerungFaellig(a: HelperTask, gemeldeteStufe: Int, jetztMs: Long): Int? {
        if (!a.isOffen) return null
        val stufe = erinnerungsstufe(a, jetztMs)
        return stufe.takeIf { it > gemeldeteStufe }
    }

    /**
     * Offen (eine eigene Zeile neu) vor angenommen (oder nur quittiert) vor den übrigen (abgelehnt,
     * erledigt, Auftrag erledigt) vor aufgehoben, in jeder Gruppe der neueste zuerst. Es zählt die
     * eigene Zeile, die am meisten verlangt ([eigeneZeile]).
     */
    fun ordnen(l: List<HelperTask>): List<HelperTask> =
        l.sortedWith(
            compareBy<HelperTask> { gruppe(it) }
                .thenByDescending { Wire.serverzeit(it.issuedAt) ?: Instant.MIN }
                .thenByDescending { it.id },
        )

    /**
     * Ob die App für [a] eine Mitteilung zeigt: offen, nicht aufgehoben, noch nicht gemeldet und
     * erteilt höchstens [MITTEILUNG_FENSTER_MS] vor [jetztMs]. Ein älterer Auftrag (verpasst
     * während einer Unterbrechung) steht nur in der Liste.
     */
    fun sollMitteilen(a: HelperTask, bereitsGemeldet: Set<Long>, jetztMs: Long): Boolean {
        if (!a.isOffen || a.id in bereitsGemeldet) return false
        val erteilt = Wire.serverzeit(a.issuedAt) ?: return false
        return jetztMs - erteilt.toEpochMilli() <= MITTEILUNG_FENSTER_MS
    }

    // Zeilenschritte (LLH-2154): annehmen, ablehnen, erledigt.

    /**
     * Stand von [zeile] (ohne Angabe die erste des Auftrags) im Ablauf: aufgehoben geht vor, dann
     * erledigt und abgelehnt der Zeile, dann der vom Auftrag als Ganzes erledigte, dann angenommen,
     * quittiert, neu (gemeinsame Fälle `schritt`).
     */
    fun zeilenstand(a: HelperTask, zeile: HelperTaskRecipient? = a.recipients.firstOrNull()): Zeilenstand = when {
        a.isAufgehoben -> Zeilenstand.AUFGEHOBEN
        zeile?.isErledigt == true -> Zeilenstand.ERLEDIGT
        zeile?.isAbgelehnt == true -> Zeilenstand.ABGELEHNT
        a.isAuftragErledigt -> Zeilenstand.AUFTRAG_ERLEDIGT
        zeile?.isAngenommen == true -> Zeilenstand.ANGENOMMEN
        zeile?.isQuittiert == true -> Zeilenstand.QUITTIERT
        else -> Zeilenstand.NEU
    }

    /** Die Knöpfe zu [stand]: neu und quittiert annehmen oder ablehnen, angenommen erledigt, sonst keine. */
    fun knoepfe(stand: Zeilenstand): List<Zeilenschritt> = when (stand) {
        Zeilenstand.NEU, Zeilenstand.QUITTIERT -> listOf(Zeilenschritt.ANNEHMEN, Zeilenschritt.ABLEHNEN)
        Zeilenstand.ANGENOMMEN -> listOf(Zeilenschritt.ERLEDIGT)
        else -> emptyList()
    }

    /**
     * Ob die Seite „Angemeldet“ den Knopf „Frei“ zeigt (LLH-2156): nicht, solange eine eigene Zeile
     * angenommen und offen ist, dann gilt „Erledigt“ ([Zeilenstand.ANGENOMMEN], wie
     * `has_accepted_open` im Server). Sonst immer, auch wenn die Kraft schon frei ist.
     */
    fun freiSichtbar(l: List<HelperTask>): Boolean =
        l.none { a -> a.recipients.any { zeilenstand(a, it) == Zeilenstand.ANGENOMMEN } }

    /** Stand nach „Frei“: „Frei gemeldet · 14:32“ mit der Uhrzeit in [zone]. */
    fun freiGemeldet(um: Instant, zone: ZoneId): String = "$FREI_GEMELDET · ${UHRZEIT.format(um.atZone(zone))}"

    /** Die Knöpfe an [zeile] von [a]. */
    fun knoepfe(a: HelperTask, zeile: HelperTaskRecipient?): List<Zeilenschritt> =
        if (zeile == null) emptyList() else knoepfe(zeilenstand(a, zeile))

    /**
     * Die eigene Zeile, deren Stand die Liste zeigt und nach der sie ordnet: die, die am meisten
     * verlangt (neu vor angenommen vor den übrigen), bei gleichem Rang die erste; `null` ohne Zeile.
     */
    fun eigeneZeile(a: HelperTask): HelperTaskRecipient? = a.recipients.minByOrNull { rang(zeilenstand(a, it)) }

    /** Rückfrage vor [schritt]; `null` für Annehmen (ein Tipp, Entscheidung 1). */
    fun rueckfrage(schritt: Zeilenschritt): Rueckfrage? = when (schritt) {
        Zeilenschritt.ANNEHMEN -> null
        Zeilenschritt.ABLEHNEN -> Rueckfrage("Auftrag ablehnen?", "Grund", "Ablehnen", GRUND_MAX)
        Zeilenschritt.ERLEDIGT -> Rueckfrage("Auftrag erledigt?", "Rückmeldung", "Erledigt", RUECKMELDUNG_MAX)
    }

    /** Längster Grund einer Ablehnung (Zeichen). */
    const val GRUND_MAX = 500

    /** Längste Rückmeldung beim Erledigt (Zeichen). */
    const val RUECKMELDUNG_MAX = 2000

    /** Grund für den Body: ohne Rand, höchstens [GRUND_MAX] Zeichen, leer `null`. */
    fun grund(text: String?): String? = eingabe(text, GRUND_MAX)

    /** Rückmeldung für den Body: ohne Rand, höchstens [RUECKMELDUNG_MAX] Zeichen, leer `null`. */
    fun rueckmeldung(text: String?): String? = eingabe(text, RUECKMELDUNG_MAX)

    private fun eingabe(text: String?, laengste: Int): String? = text?.trim()?.take(laengste)?.trim()?.takeIf { it.isNotEmpty() }

    /**
     * Kurzer Stand der Zeile: „Neu“, „Angenommen · 14:32“, „Abgelehnt · 14:32“, „Erledigt · 14:32“,
     * „Aufgehoben“, „Auftrag erledigt“; Uhrzeit in [zone], ohne lesbare Zeit nur das Wort.
     */
    fun standtext(a: HelperTask, zeile: HelperTaskRecipient?, zone: ZoneId): String {
        fun mitZeit(wort: String, zeit: String?) = zeit?.let { uhrzeit(it, zone) }?.let { "$wort · $it" } ?: wort
        return when (zeilenstand(a, zeile)) {
            Zeilenstand.NEU, Zeilenstand.QUITTIERT -> NEU
            Zeilenstand.ANGENOMMEN -> mitZeit(ANGENOMMEN, zeile?.acceptedAt)
            Zeilenstand.ABGELEHNT -> mitZeit(ABGELEHNT, zeile?.declinedAt)
            Zeilenstand.ERLEDIGT -> mitZeit(ERLEDIGT, zeile?.doneAt)
            Zeilenstand.AUFGEHOBEN -> AUFGEHOBEN
            Zeilenstand.AUFTRAG_ERLEDIGT -> AUFTRAG_ERLEDIGT
        }
    }

    /** Grund unter „Abgelehnt“; `null`, wenn die Zeile nicht abgelehnt ist oder ohne Grund. */
    fun ablehnungsgrund(a: HelperTask, zeile: HelperTaskRecipient?): String? =
        zeile?.declineReason?.trim()?.takeIf { it.isNotEmpty() && zeilenstand(a, zeile) == Zeilenstand.ABGELEHNT }

    /**
     * Alle Angaben des Auftrags für das Detail, in fester Reihenfolge, leere weggelassen: Auftrag,
     * Lage, Absicht, Ort, Weg, Zeit, Mittel, Verbindung, Sicherheit, Frist, Erteilt, Priorität;
     * Zeiten als Uhrzeit in [zone].
     */
    fun angaben(a: HelperTask, zone: ZoneId): List<Angabe> {
        fun zeit(t: String?) = t?.let { uhrzeit(it, zone) ?: it }
        return listOf(
            Angabe.Art.AUFTRAG to a.text,
            Angabe.Art.LAGE to a.situation,
            Angabe.Art.ABSICHT to a.intent,
            Angabe.Art.ORT to a.location,
            Angabe.Art.WEG to a.route,
            Angabe.Art.ZEIT to a.time,
            Angabe.Art.MITTEL to a.means,
            Angabe.Art.VERBINDUNG to a.communication,
            Angabe.Art.SICHERHEIT to a.safety,
            Angabe.Art.FRIST to zeit(a.deadlineAt),
            Angabe.Art.ERTEILT to zeit(a.issuedAt),
            Angabe.Art.PRIORITAET to prioritaet(a.priority),
        ).mapNotNull { (art, wert) -> wert?.trim()?.takeIf { it.isNotEmpty() }?.let { Angabe(art, it) } }
    }

    /**
     * Kartensprung vom Ort im Detail (LLH-2163, gemeinsame Fälle `karte`): `geo:`-Link, mit dem die
     * Karten-App den Punkt mit dem Ortstext als Bezeichnung zeigt, ohne Navigation zu starten (die
     * Route bietet sie selbst an). `null` ohne Ortstext, ohne beide Koordinaten oder außerhalb des
     * gültigen Bereichs; dann bleibt der Ort reiner Text. Koordinate mit sechs Nachkommastellen,
     * der Ortstext ohne Rand prozentkodiert in UTF-8 (nur `A–Z a–z 0–9 - . _ ~` bleiben), gleich
     * wie `AuftragAnzeige.kartenlink` in `ios/HelferKern`.
     */
    fun kartenlink(a: HelperTask): String? {
        val ort = a.location?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val lat = a.locationLat ?: return null
        val lon = a.locationLon ?: return null
        if (!lat.isFinite() || !lon.isFinite() || lat !in -90.0..90.0 || lon !in -180.0..180.0) return null
        val punkt = String.format(Locale.ROOT, "%.6f,%.6f", lat, lon)
        return "geo:$punkt?q=$punkt(${prozentkodiert(ort)})"
    }

    private fun prozentkodiert(text: String): String = buildString {
        for (b in text.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xff
            val frei = c in 'A'.code..'Z'.code || c in 'a'.code..'z'.code || c in '0'.code..'9'.code ||
                c == '-'.code || c == '.'.code || c == '_'.code || c == '~'.code
            if (frei) append(c.toChar()) else append('%').append(String.format(Locale.ROOT, "%02X", c))
        }
    }

    /** Kopfzeile eines Auftrags in der Liste: Nummer, Priorität (außer normal), Frist. */
    fun listenkopf(a: HelperTask, zone: ZoneId): String = listOfNotNull(
        a.number?.let { "Nr. $it" },
        a.priority.takeIf { it != "normal" }?.let { prioritaet(it) },
        a.deadlineAt?.let { f -> "Frist ${uhrzeit(f, zone) ?: f}" },
    ).joinToString(" · ")

    // Älterer Weg: nur quittieren („Übernommen“, ADR-0111). Die App bietet ihn nicht mehr an; die
    // gemeinsamen Fälle `quittungsstand` und `quittungstext` gelten weiter.

    /** Stand einer Empfängerzeile, ohne Angabe der ersten des Auftrags; aufgehoben geht vor. */
    fun stand(a: HelperTask, empfaenger: HelperTaskRecipient? = a.recipients.firstOrNull()): Quittungsstand {
        if (a.isAufgehoben) return Quittungsstand.Aufgehoben
        val um = empfaenger?.acknowledgedAt ?: return Quittungsstand.Offen
        return Quittungsstand.Quittiert(um, empfaenger.acknowledgedBy)
    }

    /** Zahl der offenen Aufträge (Kopf des Bereichs „Aufträge“). */
    fun offen(l: List<HelperTask>): Int = l.count { it.isOffen }

    /**
     * Ob [r] von diesem Gerät quittiert ist ([eigenerName] ist sein Anzeigename): quittiert und
     * ohne Namen vom Server oder mit dem eigenen (gemeinsame Fälle, Abschnitt `quittungstext`).
     * Nur dann gilt eine Quittung als eigene (Text ohne Namen, Rückmeldung der App).
     */
    fun isEigeneQuittung(r: HelperTaskRecipient, eigenerName: String?): Boolean =
        r.isQuittiert && isEigenerName(r.acknowledgedBy, eigenerName)

    /**
     * Text nach der Quittung: „Übernommen um 14:32“, oder mit Namen, wenn ein anderer schneller war
     * ([eigenerName] ist der Anzeigename dieses Geräts); `null`, solange offen oder aufgehoben.
     */
    fun quittungstext(stand: Quittungsstand, eigenerName: String?, zone: ZoneId): String? {
        val q = stand as? Quittungsstand.Quittiert ?: return null
        val uhr = uhrzeit(q.um, zone) ?: q.um
        val von = q.von?.trim()
        return if (von.isNullOrEmpty() || isEigenerName(von, eigenerName)) "Übernommen um $uhr" else "Übernommen von $von um $uhr"
    }

    /** Ohne Namen vom Server gilt die Quittung als eigene; sonst zählt der Name ohne Rand. */
    private fun isEigenerName(von: String?, eigenerName: String?): Boolean {
        val v = von?.trim()
        if (v.isNullOrEmpty()) return true
        val e = eigenerName?.trim()
        return !e.isNullOrEmpty() && v == e
    }

    /** Serverzeit als Uhrzeit `HH:mm` in [zone]; `null`, wenn unlesbar. */
    fun uhrzeit(serverzeit: String, zone: ZoneId): String? =
        Wire.serverzeit(serverzeit)?.atZone(zone)?.format(UHRZEIT)

    /** Empfänger als Text: „an dich“ für die Person, sonst die Anzeige der Einheit oder des Fahrzeugs. */
    fun empfaengertext(r: HelperTaskRecipient): String = if (r.kind == "person") "an dich" else r.label

    /** Priorität als Text der Oberfläche. */
    fun prioritaet(wert: String): String = when (wert) {
        "sofort" -> "Sofort"
        "dringend" -> "Dringend"
        else -> "Normal"
    }

    private fun gruppe(a: HelperTask): Int = rang(zeilenstand(a, eigeneZeile(a)))

    /** Rang eines Stands für Liste und [eigeneZeile]: kleiner verlangt mehr. */
    private fun rang(stand: Zeilenstand): Int = when (stand) {
        Zeilenstand.NEU -> 0
        Zeilenstand.ANGENOMMEN, Zeilenstand.QUITTIERT -> 1
        Zeilenstand.ABGELEHNT, Zeilenstand.ERLEDIGT, Zeilenstand.AUFTRAG_ERLEDIGT -> 2
        Zeilenstand.AUFGEHOBEN -> 3
    }

    private val UHRZEIT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    // Feste Texte (Entwurf „Oberfläche der App“; gleich wie in `ios/Helfer/App`).
    const val LEER = "Keine Aufträge. Neue Aufträge kommen als Mitteilung."
    const val MITTEILUNGEN_AUS = "Mitteilungen aus — du bekommst Aufträge nur bei offener App"
    /** Ein Schritt kam nicht an (ohne Netz, Serverfehler). */
    const val QUITTUNG_FEHLGESCHLAGEN = "Bitte über Funk bestätigen"
    const val NEU = "Neu"
    /** Knopf „Frei“ ohne Auftrag (LLH-2156) und sein Stand danach. */
    const val FREI = "Frei"
    const val FREI_GEMELDET = "Frei gemeldet"
    /** „Frei“ kam nicht an (ohne Netz, Serverfehler). */
    const val FREI_FEHLGESCHLAGEN = "Bitte über Funk melden"
    const val ANGENOMMEN = "Angenommen"
    const val ABGELEHNT = "Abgelehnt"
    const val ERLEDIGT = "Erledigt"
    const val AUFGEHOBEN = "Aufgehoben"
    const val AUFTRAG_ERLEDIGT = "Auftrag erledigt"
    const val ABBRECHEN = "Abbrechen"
    const val MITTEILUNG_OEFFENTLICH = "Neuer Auftrag"
    /** Vor dem Titel einer Erinnerung (gemeinsame Fälle `erinnerung.praefix`). */
    const val ERINNERUNG = "Erinnerung · "
    /** Kopf des Vollbilds über dem Sperrbildschirm bei einer Erinnerung. */
    const val ERINNERUNG_OEFFENTLICH = "Erinnerung: offener Auftrag"
    /** Knopf des Vollbilds: entsperren und den Auftrag zeigen. */
    const val ANSEHEN = "Ansehen"
    const val KANAL = "Aufträge"
}
