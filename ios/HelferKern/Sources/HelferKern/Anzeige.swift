import Foundation

/// Feste Texte der Seiten, die ohne Oberfläche feststehen; gleich wie `Anzeige` in
/// `android/helferkern`.
public enum Anzeige {
    /// Satz für eine abgewiesene Anfrage: `status` `0` ist ein Netzfehler, `grund` (`reason`) und
    /// `fehlertext` (`error`) stammen aus dem Fehler-Body (`{error, reason?}`).
    public static func meldung(status: Int, grund: String? = nil, fehlertext: String? = nil) -> String {
        switch (status, grund) {
        case (0, _):
            return "Der Server ist nicht erreichbar. Prüfe die Verbindung und versuche es erneut."
        case (401, _):
            return "Der Code ist ungültig oder abgelaufen. Bitte den QR-Code neu scannen."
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

    // Einrichten, Zuhause, Ich bin dabei, Ich bin raus (Spec Helfer-App eigenes Handy, „Die
    // Helfer-App“, Seiten 1–6); wörtlich aus dem Seitenentwurf (LLH-2394). Die Namen sind die der
    // Konstanten in `android/helferkern` in lowerCamelCase.

    /// Überschrift der Seite „Willkommen“.
    public static let willkommen = "Lifeline Helfer auf deinem Handy"
    public static let losGehts = "Los geht's"
    public static let geteiltesGeraet = "Das ist ein geteiltes Gerät"
    public static let orgQrScannen = "Org-QR scannen"
    /// Hinweis im Sucher beim Scannen des Org-QR.
    public static let orgQr = "QR-Code deiner Organisation"
    public static let adresseEingeben = "Adresse eingeben"
    /// Überschrift der Seite „Profil“.
    public static let profilFrage = "Wer bist du?"
    /// Satz unter dem Feld Telefon.
    public static let telefonHinweis = "Nur für die Einsatzleitung, wenn die App nicht erreichbar ist."
    /// Satz auf der Seite „Profil“, wohin die Daten gehen.
    public static let profilHinweis =
        "Deine Daten bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest."
    public static let speichern = "Speichern"
    /// Band am Zuhause mit `Freischaltung.beantragt`.
    public static let wartetAufFreischaltung = "Wartet auf Freischaltung durch deine Organisation"
    public static let laufendeEinsaetze = "Laufende Einsätze"
    /// An einer Karte mit `reachable = false`; „Ich bin dabei“ bleibt tippbar.
    public static let nichtErreichbar = "ELW gerade nicht erreichbar"
    public static let ichBinDabei = "Ich bin dabei"
    /// Statt „Ich bin dabei“ an einer Karte mit `relay_supported = false`.
    public static let nurVorOrt = "Nur vor Ort per QR"
    public static let einsatzQrScannen = "Einsatz-QR scannen"
    /// Vorgabe der Zielwahl im Blatt „Ich bin dabei“ (kein Ziel).
    public static let zielVonDerLeitung = "Teilt mir die Einsatzleitung zu"
    /// Häkchen, nur mit `tracking_allowed`; gewählt ist ein Ziel Pflicht.
    public static let michOrten = "Mich orten lassen"
    /// Häkchen, nur mit `person_tracking_allowed` und nur wählbar mit `michOrten`.
    public static let auchAlsPerson = "… auch als Person"
    /// Einwilligung über „Anmelden“ im Blatt „Ich bin dabei“.
    public static let einwilligung =
        "Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes."
    public static let anmelden = "Anmelden"
    public static let ichBinRaus = "Ich bin raus"
    /// Rückfrage zu „Ich bin raus“: Titel, Text und der Knopf, der bleibt.
    public static let rausFrage = "Ich bin raus?"
    public static let rausText =
        "Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy."
    public static let weiterDabei = "Weiter dabei"
    /// Menü am Zuhause, in dieser Reihenfolge.
    public static let menueZuhause = ["Profil", "Heimat ändern", "Gerätenutzung", "Code eingeben"]

    /// Beginn eines Einsatzes der Liste (`started_at`, UTC im Format des Servers) in Ortszeit
    /// `zeitzone`: „seit 08:15“ am selben Tag wie `jetzt`, sonst „seit 03.12. 22:40“; `nil`, wenn
    /// unlesbar.
    public static func beginn(
        startedAt: String, jetzt: Date, zeitzone: TimeZone = .current
    ) -> String? {
        guard let beginn = Serverzeit.datum(startedAt) else { return nil }
        var kalender = Calendar(identifier: .gregorian)
        kalender.timeZone = zeitzone
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = zeitzone
        format.dateFormat = kalender.isDate(beginn, inSameDayAs: jetzt) ? "HH:mm" : "dd.MM. HH:mm"
        return "seit \(format.string(from: beginn))"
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
        case .entzogen: "Dieses Gerät ist nicht mehr freigeschaltet."
        case .nurVorOrt: nurVorOrt
        case .geschlossen: "Die Selbstanmeldung ist für diesen Einsatz geschlossen."
        case .voll: "Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen."
        case .meldung: fehlertext
        case .weiter, .wiederholen: nil
        }
    }
}
