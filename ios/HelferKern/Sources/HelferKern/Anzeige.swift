import Foundation

/// Feste Texte der Seiten und Meldungen der Modelle; gleich wie `Anzeige` in `android/helferkern`.
/// Jede Konstante steht mit demselben Wortlaut in `src-tauri/faelle/helfer-einrichtung.json`
/// („texte“), geprüft in `AnzeigeTexteTests`. Texte mit Werten stehen als Anfang, die App hängt den
/// Wert an. Die Namen sind die der Konstanten in `android/helferkern` in lowerCamelCase.
public enum Anzeige {
    /// Satz für eine abgewiesene Anfrage: `status` `0` ist ein Netzfehler, `grund` (`reason`) und
    /// `fehlertext` (`error`) stammen aus dem Fehler-Body (`{error, reason?}`).
    public static func meldung(status: Int, grund: String? = nil, fehlertext: String? = nil) -> String {
        switch (status, grund) {
        case (0, _):
            return "Der Server ist nicht erreichbar. Prüfe die Verbindung und versuche es erneut."
        case (401, _):
            return "Der Code ist ungültig oder abgelaufen. Bitte den Code prüfen oder neu scannen."
        case (403, "tracking_off"?):
            return "Die Ortung ist für diese Organisation ausgeschaltet."
        case (403, "no_role"?):
            return "Dieses Gerät ortet weder ein Ziel noch eine Person."
        case (403, "target_removed"?):
            return "Das Ziel gibt es nicht mehr."
        case (403, _):
            return "Das ist mit dieser Anmeldung nicht erlaubt."
        case (409, "person_session"?):
            return "Auf diesem Gerät ist eine persönliche Anmeldung aktiv."
        case (409, _):
            return "Das geht im aktuellen Zustand der Anmeldung nicht."
        case (422, "invitation_exhausted"?):
            return "Diese Einladung ist ausgeschöpft. Bitte die Einsatzleitung um einen neuen QR-Code."
        case (400, _), (422, _):
            return fehlertext ?? "Die Angaben passen nicht. Bitte prüfen."
        case (429, _):
            return "Zu viele Versuche. Bitte kurz warten."
        default:
            return fehlertext ?? "Unerwartete Antwort des Servers (\(status))."
        }
    }

    /// Hinweis, wenn ein gescannter Text keine Einladung ist.
    public static let keineEinladung = "Das ist kein QR-Code einer Helfer-Einladung."
    /// Hinweis, wenn „Code eingeben“ keine gültige Einladung ergibt.
    public static let eingabeUngueltig =
        "Server oder Code passen nicht. Der Server braucht eine https-Adresse."

    // Einrichten, Zuhause, Ich bin dabei, Ich bin raus (Spec Helfer-App eigenes Handy, „Die
    // Helfer-App“, Seiten 1–6); wörtlich aus dem Seitenentwurf (LLH-2394).

    /// Überschrift der Seite „Willkommen“.
    public static let willkommen = "Lifeline Helfer auf deinem Handy"
    public static let losGehts = "Los geht's"
    public static let geteiltesGeraet = "Das ist ein geteiltes Gerät"
    public static let orgQrScannen = "Org-QR scannen"
    /// Hinweis im Sucher beim Scannen des Org-QR.
    public static let orgQr = "QR-Code deiner Organisation"
    public static let adresseEingeben = "Adresse eingeben"
    /// Nebenknopf unter dem Sucher (Seite „Heimat“, Scanner): QR-Code aus einem Bild (LLH-2530).
    public static let bildWaehlen = "Bild wählen"
    /// Überschrift der Seite „Profil“.
    public static let profilFrage = "Wer bist du?"
    /// Satz unter dem Feld Telefon.
    public static let telefonHinweis = "Nur für die Einsatzleitung, wenn die App nicht erreichbar ist."
    /// Satz auf der Seite „Profil“, wohin die Daten gehen.
    public static let profilHinweis =
        "Dein Name geht an deine Organisation, damit sie dein Handy freischaltet. Qualifikationen und Telefon bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest."
    public static let speichern = "Speichern"
    /// Band am Zuhause mit `Freischaltung.BEANTRAGT`.
    public static let wartetAufFreischaltung = "Wartet auf Freischaltung durch deine Organisation"
    public static let laufendeEinsaetze = "Laufende Einsätze"
    /// An einer Karte mit `reachable = false`; „Ich bin dabei“ bleibt tippbar.
    public static let nichtErreichbar = "ELW gerade nicht erreichbar"
    /// Auf „Wartet“, solange die vermittelte Kopplung ihr ELW nicht erreicht (`wartetHinweis`).
    public static let wartetNichtErreichbar = "ELW gerade nicht erreichbar, Anmeldung wird zugestellt, sobald es sich meldet."

    /// Hinweis auf „Wartet“ aus `reachable` des Zustands (LLH-2392): nur bei `false` der Satz der
    /// Spec, sonst nichts (ohne Vermittlung oder bei einem älteren Server fehlt nichts).
    public static func wartetHinweis(reachable: Bool?) -> String? {
        reachable == false ? wartetNichtErreichbar : nil
    }
    public static let ichBinDabei = "Ich bin dabei"
    /// Statt „Ich bin dabei“ an einer Karte mit `relay_supported = false`.
    public static let nurVorOrt = "Nur vor Ort per QR"
    public static let einsatzQrScannen = "Einsatz-QR scannen"
    /// Vorgabe der Zielwahl im Blatt „Ich bin dabei“ (kein Ziel).
    public static let zielVonDerLeitung = "Teilt mir die Einsatzleitung zu"
    /// Häkchen, nur mit `tracking_allowed`; gewählt ist ein Ziel Pflicht.
    public static let michOrten = "Mich orten lassen"
    /// Häkchen, nur mit `person_tracking_allowed` und nur wählbar mit „Mich orten lassen“.
    public static let auchAlsPerson = "… auch als Person"
    /// Einwilligung über „Anmelden“ im Blatt „Ich bin dabei“ und auf „Anmelden“.
    public static let einwilligung =
        "Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes."
    /// Zusatz zu `einwilligung` mit „Mich orten lassen“: was an wen geht und bis wann.
    public static let einwilligungOrtung =
        "Mit „Mich orten lassen“ sendet Lifeline Helfer deine Position an die Einsatzleitung, auch bei gesperrtem Bildschirm, bis du raus bist, pausierst oder der Einsatz endet. Gespeichert wird nur die letzte Position."
    /// Unter „… auch als Person“.
    public static let personZuordnung = "Die Einsatzleitung ordnet dich beim Bestätigen einer Kraft zu."

    /// Einwilligungssatz über „Anmelden“; mit „Mich orten lassen“ dazu `einwilligungOrtung`.
    public static func einwilligung(mitOrtung: Bool) -> String {
        mitOrtung ? "\(einwilligung) \(einwilligungOrtung)" : einwilligung
    }

    public static let anmelden = "Anmelden"
    public static let ichBinRaus = "Ich bin raus"
    /// Rückfrage zu „Ich bin raus“: Titel, Text und der Knopf, der bleibt.
    public static let rausFrage = "Ich bin raus?"
    public static let rausText =
        "Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy."
    public static let weiterDabei = "Weiter dabei"
    // Allgemein.
    /// Name der App im Kopf der Seiten.
    public static let appName = "Lifeline Helfer"
    public static let zurueck = "Zurück"
    public static let abbrechen = "Abbrechen"
    public static let weiter = "Weiter"
    public static let schliessen = "Schließen"
    public static let aendern = "Ändern"
    public static let menue = "Menü"
    // Willkommen, Heimat, Profil.
    public static let willkommenAugenbraue = "Willkommen"
    public static let heimat = "Heimat"
    /// Fortschritt, solange der Org-QR beantragt wird.
    public static let freischaltungWirdBeantragt = "Freischaltung wird beantragt …"
    /// Feld im Dialog „Adresse eingeben“.
    public static let adresse = "Adresse"
    /// Zweites Feld im Dialog „Adresse eingeben“: mit Code wie der Org-QR (LLH-2530).
    public static let orgCode = "Org-Code · freiwillig"
    /// Satz im Dialog „Adresse eingeben“.
    public static let adresseText =
        "Adresse und Org-Code stehen unter dem Org-QR. Ohne Org-Code merkt sich die App nur die Adresse; anmelden geht dann mit dem Einsatz-QR."
    public static let profil = "Profil"
    public static let name = "Name"
    public static let qualifikationen = "Qualifikationen"
    public static let telefon = "Telefon · freiwillig"
    /// Unter dem Freitextfeld der Qualifikationen (ohne Katalog).
    public static let qualifikationenKomma = "Mehrere durch Komma trennen."
    /// Suche in der Liste der Qualifikationen ohne Treffer.
    public static let keineQualifikation = "Keine Qualifikation passt."
    // Zuhause: Band, Liste, Menü und Dialoge.
    /// Beginn der Zeile „Beantragt <Tag> <Uhrzeit>“ im Band; die Zeit formatiert die App.
    public static let beantragt = "Beantragt"
    /// Beginn von „Stand <Uhrzeit>“ an der Liste; die Zeit formatiert die App.
    public static let stand = "Stand"
    /// Zeile am Zuhause mit `Freischaltung.KEINE`.
    public static let keineFreischaltung = "Anmelden geht mit dem Einsatz-QR."
    /// Titel des Bands mit `Freischaltung.ENTZOGEN`.
    public static let entzogen = "Dieses Gerät ist nicht mehr freigeschaltet."
    /// Zeile des Bands mit `Freischaltung.ENTZOGEN`.
    public static let entzogenZeile = "Anmelden geht weiter mit dem Einsatz-QR."
    /// Beschriftung des Hakens neben der Heimat.
    public static let freigeschaltet = "Freigeschaltet"
    public static let einsaetzeLaden = "Einsätze werden geladen …"
    /// Leere Liste „Laufende Einsätze“.
    public static let keinEinsatz = "Gerade läuft kein Einsatz, an dem du dich anmelden kannst."
    public static let menueProfil = "Profil"
    public static let menueHeimat = "Heimat ändern"

    /// Rückfrage eines Org-Links bei schon gesetzter Heimat (LLH-2456); `neueHeimat` + Host.
    public static let heimatAendernFrage = "Heimat ändern?"
    public static let neueHeimat = "Neue Heimat: "

    /// Org-Link während einer Anmeldung (LLH-2456).
    public static let heimatNachRaus = "Das geht erst nach „Ich bin raus“."
    public static let menueNutzung = "Gerätenutzung"
    public static let menueCode = "Code eingeben"
    public static let nutzungEigen = "Mein Handy"
    public static let nutzungEigenText = "Das Profil bleibt auf diesem Handy."
    public static let nutzungGeteilt = "Geteiltes Gerät"
    /// `name` im Antrag eines geteilten Geräts (es hat keine Person); `device_name` ist das
    /// Modell. Der Admin sieht beides und „geteilt“.
    public static let antragNameGeteilt = "Geteiltes Gerät"
    public static let nutzungGeteiltText =
        "Kein Profil auf dem Gerät. Name und Qualifikationen kommen bei jeder Anmeldung neu."
    /// Beim Wechsel zu „Geteiltes Gerät“ mit Profil.
    public static let nutzungProfilGeloescht = "Das Profil wird von diesem Handy gelöscht."
    /// Satz im Dialog „Code eingeben“.
    public static let codeText = "Server und Code stehen unter dem QR-Code der Einsatzleitung."
    public static let server = "Server"
    public static let code = "Code"
    // Ich bin dabei und Anmelden.
    public static let ziel = "Ziel"
    public static let zielFreiwillig = "Ziel · freiwillig"
    public static let zieleLaden = "Ziele werden geladen …"
    public static let zieleErneutLaden = "Ziele erneut laden"
    /// Hinweis am Ziel, wenn „Mich orten lassen“ gewählt ist und kein Ziel.
    public static let zielNoetig = "Wer sich orten lässt, wählt ein Ziel."
    public static let keineZiele =
        "Der Einsatz hat noch keine Einheiten oder Fahrzeuge. Bitte die Einsatzleitung fragen."
    /// Überschrift der Seite „Anmelden“.
    public static let anmeldenTitel = "Mit wem bist du unterwegs?"
    // Angemeldet und Beendet.
    public static let ortungAn = "Ortung an"
    public static let ortungAnText =
        "Deine Position geht an die Einsatzleitung, auch bei gesperrtem Bildschirm."
    public static let ortungPausiert = "Ortung pausiert"
    public static let ortungPausiertText =
        "Die Einsatzleitung sieht „pausiert“. Deine Position geht erst nach „Fortsetzen“ wieder raus."
    /// Titel ohne „Mich orten lassen“.
    public static let angemeldet = "Angemeldet"
    /// Erklärung ohne „Mich orten lassen“.
    public static let angemeldetText =
        "Die Einsatzleitung sieht dich mit deinem Profil. Deine Position geht nicht raus."
    public static let alsPerson = "Als Person"
    public static let letzteSendung = "Letzte Sendung"
    public static let nochKeine = "noch keine"
    public static let verbindung = "Verbindung"
    public static let verbindungPruefen = "wird geprüft"
    public static let verbunden = "verbunden"
    public static let ohneNetz = "ohne Netz"
    /// Beginn von „ohne Netz, neuer Versuch in 12 s“; die Frist formatiert die App.
    public static let ohneNetzVersuch = "ohne Netz, neuer Versuch"
    public static let angemeldetBis = "Angemeldet bis"
    public static let pausieren = "Pausieren"
    public static let fortsetzen = "Fortsetzen"
    /// Augenbraue der Seite „Beendet“.
    public static let ortungAus = "Ortung aus"
    public static let einsatz = "Einsatz"
    /// Überschrift und Erklärung der Seite „Beendet“ je Grund (`Grund`).
    public static let endeEinsatzBeendet = "Einsatz beendet"
    public static let endeEinsatzBeendetText = "Der Einsatz ist beendet. Die Ortung ist aus."
    public static let endeEntfernt = "Abgemeldet durch die Einsatzleitung"
    public static let endeEntferntText = "Die Einsatzleitung hat dich entfernt. Die Ortung ist aus."
    public static let endeAbgelaufen = "Anmeldung abgelaufen"
    public static let endeAbgelaufenText = "Die Anmeldung ist abgelaufen. Die Ortung ist aus."
    public static let endeAbgelehnt = "Anmeldung abgelehnt"
    public static let endeAbgelehntText =
        "Die Einsatzleitung hat die Anmeldung abgelehnt. Die Ortung ist aus."
    public static let endeAbgemeldet = "Abgemeldet"
    public static let endeAbgemeldetText = "Du hast dich abgemeldet. Die Ortung ist aus."
    public static let endeFuehrungGewechselt = "Führung gewechselt"
    public static let endeFuehrungGewechseltText =
        "Den Einsatz führt jetzt eine andere Stelle. Bitte neu anmelden. Die Ortung ist aus."
    // Meldungen der Modelle, soweit nicht `meldung(…)`.
    public static let selbstanmeldungGeschlossen = "Die Selbstanmeldung ist für diesen Einsatz geschlossen."
    public static let elwVoll =
        "Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen."
    /// Auf „Heimat“: weder Org-QR noch Einsatz-QR.
    public static let keinOrgQr = "Das ist kein QR-Code deiner Organisation."
    /// Aus „Bild wählen“: im gewählten Bild steht kein QR-Code (LLH-2530).
    public static let keinQrImBild = "Im Bild ist kein QR-Code."
    /// Blatt der Share Extension (LLH-2531): Knopf, Art des QR-Codes, Öffnen gescheitert.
    public static let teilenOeffnen = "In Lifeline Helfer öffnen"
    public static let teilenOrg = "Zugang der Organisation"
    public static let teilenEinsatz = "Einladung zum Einsatz"
    public static let teilenNichtGeoeffnet = "Lifeline Helfer konnte nicht geöffnet werden."
    /// Aus „Adresse eingeben“.
    public static let adresseUngueltig = "Die Adresse passt nicht. Die Heimat braucht eine https-Adresse."
    public static let profilNichtGespeichert = "Das Profil ließ sich auf diesem Handy nicht speichern."
    public static let ortungNichtGestartet =
        "Die Ortung ließ sich nicht starten. Öffne die App und versuche es erneut."

    /// Menü am Zuhause, in dieser Reihenfolge.
    public static let menueZuhause = [menueProfil, menueHeimat, menueNutzung, menueCode]

    /// Beginn eines Einsatzes der Liste (`started_at`, UTC im Format des Servers) in Ortszeit
    /// `zeitzone`: „seit 08:15“ am selben Tag wie `jetzt`, sonst „seit 03.12. 22:40“; `nil`, wenn
    /// unlesbar.
    public static func beginn(
        startedAt: String, jetzt: Date, zeitzone: TimeZone = .current
    ) -> String? {
        guard let beginn = Serverzeit.datum(startedAt) else { return nil }
        var kalender = Calendar(identifier: .gregorian)
        kalender.timeZone = zeitzone
        let text =
            kalender.isDate(beginn, inSameDayAs: jetzt)
            ? uhrzeit(beginn, zeitzone: zeitzone) : tagUndUhrzeit(beginn, zeitzone: zeitzone)
        return "seit \(text)"
    }

    // MARK: Zeiten (LLH-2457)

    /// Sprache der App für Angaben, die das System selbst schreibt (mitlaufende Abstände wie
    /// `Text(_:style: .relative)`): immer Deutsch, unabhängig von Sprache und Region des Geräts.
    public static let sprache = Locale(identifier: "de_DE")

    /// Uhrzeit „14:54“: immer 24 Stunden, in Ortszeit `zeitzone`, unabhängig von der Region des
    /// Geräts (wie Android `HH:mm`).
    public static func uhrzeit(_ datum: Date, zeitzone: TimeZone = .current) -> String {
        zeit(datum, muster: "HH:mm", zeitzone: zeitzone)
    }

    /// Tag und Uhrzeit „04.12. 11:55“: ohne Jahr und ohne Komma, immer 24 Stunden, in Ortszeit
    /// `zeitzone` (wie Android `dd.MM. HH:mm`).
    public static func tagUndUhrzeit(_ datum: Date, zeitzone: TimeZone = .current) -> String {
        zeit(datum, muster: "dd.MM. HH:mm", zeitzone: zeitzone)
    }

    private static func zeit(_ datum: Date, muster: String, zeitzone: TimeZone) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.calendar = Calendar(identifier: .gregorian)
        format.timeZone = zeitzone
        format.dateFormat = muster
        return format.string(from: datum)
    }

    /// „geführt von <Name>“ an einer Karte der Liste; ohne Namen `nil`.
    public static func gefuehrtVon(_ name: String?) -> String? {
        guard let name = name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty
        else { return nil }
        return "geführt von \(name)"
    }

    /// Satz für eine Antwort der Heimat (`entscheideHeimat(status:grund:)`): eigene Sätze für
    /// `.entzogen`, `.nurVorOrt`, `.geschlossen` und `.voll`; für `.meldung` der Satz des Servers
    /// (`fehlertext`). `nil` heißt: kein eigener Satz, die App nimmt `meldung(status:grund:fehlertext:)`
    /// (bei `.weiter` gar keinen).
    public static func meldungHeimat(_ antwort: HeimatAntwort, fehlertext: String? = nil) -> String? {
        switch antwort {
        case .entzogen: entzogen
        case .nurVorOrt: nurVorOrt
        case .geschlossen: selbstanmeldungGeschlossen
        case .voll: elwVoll
        case .meldung: fehlertext
        case .weiter, .wiederholen: nil
        }
    }

    // Sichtung am Handy (LLH-2445, Entwurf LLH-2443); Wortlaut aus dem Canvas der Bildschirme.
    /// Überschrift der Karte und der Übersicht „Sichtung“ (LLH-2445).
    public static let sichtung = "Sichtung"
    public static let nurAufDiesemHandy = "nur auf diesem Handy"
    public static let patientSichten = "Patient sichten"
    public static let patNummer = "PAT-Nummer"
    public static let patNummerHinweis = "Nummer der Patiententasche scannen oder eintippen"
    public static let ohneTasche = "Ohne Tasche"
    public static let standortMit = "Standort wird mit gespeichert"
    public static let sk1 = "SK I"
    public static let sk2 = "SK II"
    public static let sk3 = "SK III"
    public static let sk4 = "SK IV"
    public static let tot = "tot"
    public static let unverletzt = "unverletzt"
    public static let sk1Text = "akut"
    public static let sk2Text = "schwer"
    public static let sk3Text = "leicht"
    public static let sk4Text = "abwartend"
    public static let totText = "verstorben"
    public static let unverletztText = "ohne Verletzung"
    public static let nichtGesichtet = "Betroffen, nicht gesichtet"
    public static let gespeichert = "Gespeichert"
    /// Anfang; die App hängt die Nummer an.
    public static let notizZu = "Notiz zu "
    public static let notiz = "Notiz"
    public static let fertig = "Fertig"
    public static let nachgesichtet = "nachgesichtet"
    public static let nachsichten = "Nachsichten"
    public static let erstsichtung = "Erstsichtung"
    public static let verlauf = "Verlauf"
    public static let fundort = "Fundort"
    public static let ohneFundort = "ohne Standort"
    /// Anfang; die App hängt den Namen an.
    public static let gesichtetVon = "gesichtet von "
    public static let einPatient = "1 Patient"
    /// Nach der Zahl: „8 Patienten“.
    public static let patienten = "Patienten"
    public static let keinePatienten = "Noch niemand gesichtet."
    public static let alsPdfTeilen = "Als PDF teilen"
    public static let sichtungBeenden = "Sichtung beenden"
    public static let beendenFrage = "Sichtung beenden?"
    public static let beendenText = "Alle Patienten und Sichtungen werden von diesem Handy gelöscht. Das lässt sich nicht rückgängig machen."
    public static let loeschen = "Löschen"
    public static let fristHinweis = "Die App löscht die Sichtung 72 Stunden nach der letzten Änderung."
    public static let pdfHinweis = "Erstellt mit Lifeline Helfer. Nur Nummern, keine Namen."
    /// Anfang; die App hängt Datum und Uhrzeit an.
    public static let standPdf = "Stand "
    public static let nummerUngueltig = "Diese Nummer passt nicht. Bitte erneut scannen oder eintippen."
    public static let nummerVergeben = "Diese Nummer ist schon gesichtet."
    public static let lageVoll = "Mehr als 500 Patienten passen nicht in eine Sichtung."
    public static let zuVieleSichtungen = "Dieser Patient hat schon 50 Sichtungen."
    public static let sichtungNichtGespeichert = "Die Sichtung ließ sich auf diesem Handy nicht speichern."

    // An Hub senden (LLH-2447, Entwurf LLH-2443 E8, E9, E13–E16).
    public static let anHubSenden = "An Hub senden"
    public static let anHubSendenHinweis = "Wähle den Einsatz. Danach sendet die App jede Änderung von selbst."
    public static let keinZiel = "Kein Einsatz zum Senden"
    public static let keinZielText = "Richte die App mit deinem Hub ein oder scanne den QR-Code des Einsatzes. Bis dahin bleibt alles auf diesem Handy."
    public static let keineSendeziele = "Gerade läuft kein Einsatz mit Personen."
    public static let sendezieleLaden = "Einsätze werden geladen …"
    public static let einsatzDerAnmeldung = "Einsatz deiner Anmeldung"
    /// Anfang; die App hängt die führende Stelle an.
    public static let fuehrt = "Führt "
    public static let nichtVonHier = "Senden geht nur dort."
    /// Anfang; die App hängt das Stichwort an, dann `sendenFrageEnde`.
    public static let sendenFrageAnfang = "An "
    public static let sendenFrageEnde = " senden?"
    public static let sendenText = "Alle Patienten dieser Sichtung gehen an den Hub. Danach sendet die App jede Änderung von selbst."
    public static let senden = "Senden"
    public static let uebermittelt = "Übermittelt"
    /// Nach der Zahl: „2 neu“.
    public static let neu = "neu"
    /// Nach der Zahl: „1 ergänzt“.
    public static let ergaenzt = "ergänzt"
    /// Nach der Zahl: „1 nicht übernommen“.
    public static let nichtUebernommen = "nicht übernommen"
    /// Anfang; die App hängt die Nummern an.
    public static let mehrfachImHub = "Im Hub mehrfach: "
    public static let mehrfachText = "Die Einsatzleitung ordnet sie zu."
    /// Anfang des Bands; die App hängt das Stichwort an.
    public static let an = "An "
    public static let allesUebermittelt = "Alles übermittelt"
    /// Nach der Zahl: „2 offen, wird gesendet“.
    public static let offenWirdGesendet = "offen, wird gesendet"
    /// Nach der Zahl: „2 beim ELW, Antwort folgt“ (LLH-2450).
    public static let beimElwAntwortFolgt = "beim ELW, Antwort folgt"
    public static let wartetAufBestaetigung = "Wird gesendet, sobald die Einsatzleitung deine Anmeldung bestätigt."
    public static let nichtZustellbar = "Nicht zustellbar"
    public static let sendenBeendet = "Senden beendet"
    public static let grundEinsatzWeg = "Der Einsatz ist beendet oder nicht mehr erreichbar."
    public static let grundGespiegelt = "Diesen Einsatz führt eine andere Stelle."
    public static let grundPersonenAus = "Der Einsatz führt keine Personen."
    public static let grundEntzogen = "Die Freischaltung dieses Handys ist aufgehoben."
    public static let grundKopplungBeendet = "Deine Anmeldung am Einsatz ist beendet."
    public static let grundVonHand = "Was übermittelt ist, bleibt im Hub."
    public static let offen = "offen"
    /// Zeile eines Patienten, den der Hub an das ELW weitergereicht hat (LLH-2450).
    public static let beimElw = "beim ELW"
    public static let nichtZugestellt = "nicht zugestellt"
    public static let nichtMehrSenden = "Nicht mehr senden"
    /// Anfang; die App hängt das Stichwort an, dann `sendenFrageEnde`.
    public static let nichtMehrAn = "Nicht mehr an "
    public static let nichtMehrSendenText = "Was schon übermittelt ist, bleibt im Hub. Die Sichtung bleibt auf diesem Handy, bis du sie beendest."
    public static let erneutSenden = "Erneut an Hub senden"
    /// Anfang; die App hängt die Zahl der Patienten an.
    public static let nochNichtBeimHub = "Noch nicht beim Hub: "
    public static let hubNimmtNicht = "Der Hub hat die Sichtungen nicht angenommen."

    // Rückkanal vom Hub (LLH-2451).
    /// Marke an einer Kategorie aus dem Hub; Anfang des abgeholten Stands am Band („Hub 14:32“).
    public static let hub = "Hub"
    /// Eintrag im Verlauf eines Patienten für die Sichtung aus dem Hub.
    public static let imHub = "im Hub"
    public static let storniert = "storniert"
    public static let abtransportiert = "abtransportiert"
    public static let abgemeldet = "abgemeldet"
    public static let vermisst = "vermisst"
    /// Überschrift des Blocks der Stornierten im PDF.
    public static let imHubStorniert = "Im Hub storniert"
    public static let nimmtKeineSichtung = "Der Hub nimmt für diesen Patienten keine Sichtung mehr an."

    // Geführte Vorsichtung (LLH-2449).
    public static let vorsichtung = "Vorsichtung"
    public static let gefuehrt = "Geführt"
    public static let immerGefuehrt = "Immer geführt"
    public static let verfahren = "Verfahren"
    public static let ohneVerfahren = "Ohne"
    public static let vorgabeOrganisation = "Vorgabe der Organisation"
    public static let flaechen = "Flächen"
    public static let ja = "Ja"
    public static let nein = "Nein"
    public static let erledigtWeiter = "Erledigt, weiter"
    public static let vorschlag = "Vorschlag"
    /// Anfang; die App hängt Verfahren, Buchstabe und Grund an.
    public static let vorschlagNach = "Vorschlag nach "
    public static let blutungGestoppt = "Blutung gestoppt"
    public static let lagePruefen = "Lage prüfen"
    public static let grund = "Grund"

    /// Kurzname der Kategorie („SK I“ … „unverletzt“); `nil` = „Betroffen, nicht gesichtet“.
    public static func kategorie(_ k: Sichtungskategorie?) -> String {
        switch k {
        case .sk1: sk1
        case .sk2: sk2
        case .sk3: sk3
        case .sk4: sk4
        case .tot: tot
        case .unverletzt: unverletzt
        case nil: nichtGesichtet
        }
    }

    /// Zweite Zeile einer Fläche der Kategoriewahl („akut“ …).
    public static func kategorieText(_ k: Sichtungskategorie) -> String {
        switch k {
        case .sk1: sk1Text
        case .sk2: sk2Text
        case .sk3: sk3Text
        case .sk4: sk4Text
        case .tot: totText
        case .unverletzt: unverletztText
        }
    }

    /// „1 Patient“, „8 Patienten“.
    public static func patientenAnzahl(_ n: Int) -> String { n == 1 ? einPatient : "\(n) \(patienten)" }

    /// „An MANV Bahnhof senden?“
    public static func sendenFrage(_ stichwort: String) -> String { sendenFrageAnfang + stichwort + sendenFrageEnde }

    /// „Nicht mehr an MANV Bahnhof senden?“
    public static func nichtMehrSendenFrage(_ stichwort: String) -> String { nichtMehrAn + stichwort + sendenFrageEnde }

    /// „2 neu, 1 ergänzt, 1 nicht übernommen“; Teile mit null fehlen, außer „neu“ ohne alles andere.
    public static func uebergabe(_ e: Uebergabeergebnis) -> String {
        var teile: [String] = []
        if e.neu > 0 || (e.ergaenzt == 0 && e.nichtUebernommen == 0) { teile.append("\(e.neu) \(neu)") }
        if e.ergaenzt > 0 { teile.append("\(e.ergaenzt) \(ergaenzt)") }
        if e.nichtUebernommen > 0 { teile.append("\(e.nichtUebernommen) \(nichtUebernommen)") }
        return teile.joined(separator: ", ")
    }

    /// „Im Hub mehrfach: 12345678, AB12. Die Einsatzleitung ordnet sie zu.“; `nil` ohne Mehrfache.
    public static func mehrfach(_ e: Uebergabeergebnis) -> String? {
        e.mehrfach.isEmpty ? nil : mehrfachImHub + e.mehrfach.joined(separator: ", ") + ". " + mehrfachText
    }

    public static func grund(_ g: Loesegrund) -> String {
        switch g {
        case .einsatzWeg: grundEinsatzWeg
        case .gespiegelt: grundGespiegelt
        case .personenAus: grundPersonenAus
        case .entzogen: grundEntzogen
        case .kopplungBeendet: grundKopplungBeendet
        case .vonHand: grundVonHand
        }
    }

    /// Titel und Text des Bands über der Übersicht; `nil` ohne Verbindung.
    public static func band(_ b: Hubband, stichwort: String) -> (titel: String, text: String)? {
        switch b {
        case .keins: nil
        case .allesUebermittelt: (an + stichwort, allesUebermittelt)
        case .offen(let n): (an + stichwort, "\(n) \(offenWirdGesendet)")
        case .beimElw(let n): (an + stichwort, "\(n) \(beimElwAntwortFolgt)")
        case .vorgemerkt: (an + stichwort, wartetAufBestaetigung)
        case .geloest(.vonHand): (sendenBeendet, grundVonHand)
        case .geloest(let g): (nichtZustellbar, grund(g))
        }
    }

    /// Kennung rechts in der Zeile eines Patienten; `nil` ohne Verbindung.
    public static func zustellung(_ z: Zustellung) -> String? {
        switch z {
        case .keine: nil
        case .offen: offen
        case .beimElw: beimElw
        case .nichtZugestellt: nichtZugestellt
        case .quittiert(let nr): nr
        }
    }

    /// „Noch nicht beim Hub: 2 Patienten.“
    public static func nochNichtBeimHubSatz(_ n: Int) -> String { nochNichtBeimHub + patientenAnzahl(n) + "." }

    /// Satz zu einer abgewiesenen Änderung der Sichtungslage.
    public static func meldungSichtung(_ f: Sichtungsfehler) -> String {
        switch f {
        case .nummerUngueltig, .unbekannt: nummerUngueltig
        case .nummerVergeben: nummerVergeben
        case .nichtGesichtetNurZuerst: nummerUngueltig
        case .zuVieleSichtungen: zuVieleSichtungen
        case .lageVoll: lageVoll
        case .storniert, .nichtVorOrt: nimmtKeineSichtung
        }
    }

    /// Marke für den Verbleib laut Hub; leer, solange der Patient vor Ort ist.
    public static func verbleib(_ v: Hubverbleib) -> String {
        switch v {
        case .vorOrt: ""
        case .abtransportiert: abtransportiert
        case .abgemeldet: abgemeldet
        case .vermisst: vermisst
        }
    }
}
