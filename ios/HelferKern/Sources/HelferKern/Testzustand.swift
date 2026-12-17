/// Seiten, die die Helfer-App im Testzustand mit Beispieldaten zeigt (Startargument
/// `-HelferTestzustand <seite>`; ohne Netz, Schlüsselbund, Ortung und Live-Aktivität). Für die
/// Bildschirmbilder in `ios/HelferUITests`; die Werte (und ihre Reihenfolge) sind die von
/// `Testzustand` in `android/helferkern`. `start` gibt es seit LLH-2394 nicht mehr.
public enum Testzustand: String, CaseIterable, Sendable {
    // Einrichten und Zuhause (LLH-2394).
    /// „Willkommen“ (`Phase.einrichten`).
    case willkommen
    /// „Heimat“ der Ersteinrichtung: Org-QR scannen oder Adresse eingeben.
    case heimat
    /// „Wer bist du?“ mit Beispielprofil.
    case profil
    /// Zuhause mit dem Band „Wartet auf Freischaltung durch deine Organisation“, ohne Liste.
    case zuhauseWartet = "zuhause-wartet"
    /// Zuhause mit drei Karten: erreichbar, „ELW gerade nicht erreichbar“, „Nur vor Ort per QR“.
    case zuhause
    /// Zuhause freigeschaltet, ohne laufende Einsätze.
    case zuhauseLeer = "zuhause-leer"
    /// Blatt „Ich bin dabei“ auf dem eigenen Handy: Profil zum Lesen, Ziel, Häkchen.
    case dabei
    /// Blatt „Ich bin dabei“ auf einem geteilten Gerät: Profilfelder leer zur Eingabe.
    case dabeiGeteilt = "dabei-geteilt"
    case anmelden, wartet, angemeldet
    /// „Angemeldet“ mit der Rückfrage „Ich bin raus?“.
    case raus
    case pausiert
    /// „Angemeldet – Ortung ruht“ ohne Ortungsrolle (`Phase.ruht`).
    case ruht
    case beendet
    // Aufträge (Stufe 2, ADR-0111; Schritte LLH-2154): „Angemeldet“ mit Aufträgen und mit
    // abgelehnten Mitteilungen; der Auftrag neu (mit allen Angaben), angenommen, mit offener
    // Rückfrage „Ablehnen“ bzw. „Erledigt“, abgelehnt, erledigt, aufgehoben und mit gescheitertem
    // Schritt.
    case auftraege
    case mitteilungenAus = "mitteilungen-aus"
    case auftragOffen = "auftrag-offen"
    case auftragAngenommen = "auftrag-angenommen"
    case auftragAblehnen = "auftrag-ablehnen"
    case auftragErledigen = "auftrag-erledigen"
    case auftragAbgelehnt = "auftrag-abgelehnt"
    case auftragErledigt = "auftrag-erledigt"
    case auftragAufgehoben = "auftrag-aufgehoben"
    case schrittFehler = "schritt-fehler"
    /// „Angemeldet“ nach „Frei“ ohne Auftrag (LLH-2156): „Frei gemeldet“ unter dem Knopf.
    case freiGemeldet = "frei-gemeldet"
    // Sichtung am Handy (LLH-2445), mit Beispiel-Sichtungslage: Zuhause mit der Karte „Sichtung“,
    // Sichten (PAT-Nummer, Kategorie, gespeichert), Übersicht, Patient mit Verlauf und die Rückfrage
    // „Sichtung beenden?“. Die Android-App kennt dieselben seit LLH-2446.
    case sichtungZuhause = "sichtung-zuhause"
    case sichtenNummer = "sichten-nummer"
    case sichtenKategorie = "sichten-kategorie"
    case sichtenGespeichert = "sichten-gespeichert"
    case sichtungUebersicht = "sichtung-uebersicht"
    case sichtungPatient = "sichtung-patient"
    case sichtungBeenden = "sichtung-beenden"
    // An Hub senden (LLH-2447): die Liste „An Hub senden“ über der Übersicht, verbunden (mit
    // Rückmeldung der Übergabe, R-Nummern und einem offenen Patienten), vorgemerkt (Kopplung noch
    // nicht bestätigt) und nicht zustellbar (Einsatz beendet).
    case sichtungSenden = "sichtung-senden"
    case sichtungVerbunden = "sichtung-verbunden"
    case sichtungVorgemerkt = "sichtung-vorgemerkt"
    case sichtungNichtZustellbar = "sichtung-nicht-zustellbar"
    // Der Hub reicht an das ELW weiter, das den Einsatz führt (LLH-2450): „beim ELW“.
    case sichtungBeimElw = "sichtung-beim-elw"
    // Geführte Vorsichtung (LLH-2449): Lagefragen vor dem ersten geführten Patienten, eine Frage
    // von PRIOR, die Flächen mit dem Vorschlag und das Blatt „Vorsichtung“ über der Übersicht.
    case sichtenLage = "sichten-lage"
    case sichtenGefuehrt = "sichten-gefuehrt"
    case sichtenVorschlag = "sichten-vorschlag"
    case sichtungVorsichtung = "sichtung-vorsichtung"
    // Rückkanal vom Hub (LLH-2451): Übersicht mit Kategorie aus dem Hub, Abtransport, Storno und dem
    // Stand am Band; der Patient, den der Hub storniert hat.
    case sichtungHubstand = "sichtung-hubstand"
    case sichtungStorniert = "sichtung-storniert"
    // Alarmierung (ADR-0176, LLH-2569; Android dieselben, LLH-2568): Zuhause mit der Karte
    // „Alarmierung“ an, die Karte mit dem wichtigsten Hinweis (iOS: Critical Alerts fehlen), die
    // Alarmseite eines offenen Alarms und dieselbe mit der Antwort „Komme in 10 min“.
    case alarmierung
    case alarmierungHinweis = "alarmierung-hinweis"
    case alarm
    case alarmBeantwortet = "alarm-beantwortet"
    /// Ein Alarm kommt, während das Blatt „Ich bin dabei“ offen ist (die Seite liegt
    /// darüber; Android: über dem Dialog „Ich bin raus?“).
    case alarmUeberBlatt = "alarm-ueber-blatt"

    public static let argument = "-HelferTestzustand"

    /// Testzustand aus den Startargumenten: der Wert hinter `-HelferTestzustand`; `nil` ohne oder
    /// mit unbekanntem Wert.
    public init?(argumente: [String]) {
        guard let stelle = argumente.firstIndex(of: Self.argument),
            argumente.indices.contains(stelle + 1)
        else { return nil }
        self.init(rawValue: argumente[stelle + 1])
    }
}
