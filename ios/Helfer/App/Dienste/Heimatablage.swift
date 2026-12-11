import Foundation
import HelferKern

/// Die Heimat dieses Geräts (ADR-0153, `ios/Helfer/AGENTS.md`, „Heimat und Profil“): Adresse,
/// Nutzung, Stand der Freischaltung und Zeitpunkt des Antrags in `UserDefaults` (keine Geheimnisse),
/// der Geräteschlüssel mit der Adresse im Schlüsselbund (`Geraeteschluessel`, geteilt mit dem
/// Mitteilungsdienst, ADR-0176), lesbar nach dem ersten Entsperren, nur auf diesem Gerät (nie in
/// `UserDefaults`, nie in der Sicherung, nie im Log). Alles bleibt nach „Ich bin raus“ und
/// nach dem Ende einer Kopplung; erst eine neue Heimat ersetzt es. Dazu, nur während der
/// Ersteinrichtung, ein Org-QR, der auf das Profil wartet.
struct Heimatablage {
    /// Was beim Start gelesen wird.
    struct Stand: Equatable, Sendable {
        var heimat: URL?
        var nutzung: Nutzung = .eigen
        var freischaltung: Freischaltung = .keine
        var beantragtAm: Date?
        var schluessel: String?
        /// Org-QR der Ersteinrichtung, der auf das Profil wartet; `nil` ohne.
        var antrag: OrgEinladung?
        /// Schalter „Alarmierung empfangen“ (ADR-0176, Vorgabe aus); kein Geheimnis.
        var alarmierung = false
    }

    let defaults: UserDefaults
    /// Eintrag im Schlüsselbund; Tests nehmen einen eigenen.
    let schluesselbund: Geraeteschluessel

    static var standard: Heimatablage {
        Heimatablage(defaults: .standard, schluesselbund: .standard)
    }

    /// Beim Start: den Schlüssel älterer Versionen mit der Heimat in die geteilte Gruppe legen.
    func umziehen() {
        schluesselbund.umziehen(heimat: defaults.string(forKey: Schluessel.heimat).flatMap(URL.init(string:)))
    }

    private enum Schluessel {
        static let heimat = "heimat"
        static let nutzung = "nutzung"
        static let freischaltung = "freischaltung"
        static let beantragtAm = "beantragtAm"
        static let antragServer = "antragServer"
        static let antragCode = "antragCode"
        static let alarmierung = "alarmierung"
    }

    func lesen() -> Stand {
        Stand(
            heimat: defaults.string(forKey: Schluessel.heimat).flatMap(URL.init(string:)),
            nutzung: defaults.string(forKey: Schluessel.nutzung).flatMap(Nutzung.init(rawValue:))
                ?? .eigen,
            freischaltung: defaults.string(forKey: Schluessel.freischaltung)
                .flatMap(Freischaltung.init(rawValue:)) ?? .keine,
            beantragtAm: defaults.object(forKey: Schluessel.beantragtAm) as? Date,
            schluessel: schluesselbund.lesen()?.schluessel,
            antrag: leseAntrag(),
            alarmierung: defaults.bool(forKey: Schluessel.alarmierung))
    }

    private func leseAntrag() -> OrgEinladung? {
        guard let server = defaults.string(forKey: Schluessel.antragServer).flatMap(URL.init(string:)),
            let code = defaults.string(forKey: Schluessel.antragCode)
        else { return nil }
        return OrgEinladung(server: server, code: code)
    }

    /// Der Org-QR der Ersteinrichtung, solange er auf das Profil wartet (Server und Code neben der
    /// Heimat); `nil` löscht ihn. So überlebt er Zurück und das Ende des Prozesses, bis „Speichern“
    /// auf „Wer bist du?“ ihn einlöst.
    func speichereAntrag(_ antrag: OrgEinladung?) {
        if let antrag {
            defaults.set(antrag.server.absoluteString, forKey: Schluessel.antragServer)
            defaults.set(antrag.code, forKey: Schluessel.antragCode)
        } else {
            defaults.removeObject(forKey: Schluessel.antragServer)
            defaults.removeObject(forKey: Schluessel.antragCode)
        }
    }

    func speichereAlarmierung(_ an: Bool) {
        defaults.set(an, forKey: Schluessel.alarmierung)
    }

    func speichereNutzung(_ nutzung: Nutzung) {
        defaults.set(nutzung.rawValue, forKey: Schluessel.nutzung)
    }

    func speichereFreischaltung(_ freischaltung: Freischaltung) {
        defaults.set(freischaltung.rawValue, forKey: Schluessel.freischaltung)
    }

    /// Eine neue Heimat: Adresse, Freischaltung und Antrag ersetzen die alten; der Schlüssel der
    /// alten Heimat fällt, ein neuer (aus dem Antrag) kommt in den Schlüsselbund. Ohne Schlüssel
    /// (Adresse eingegeben) bleibt keiner.
    func speichereHeimat(
        _ heimat: URL, schluessel: String?, freischaltung: Freischaltung, beantragtAm: Date?
    ) {
        loescheSchluessel()
        if let schluessel {
            try? schluesselbund.speichern(.init(server: heimat, schluessel: schluessel))
        }
        defaults.set(heimat.absoluteString, forKey: Schluessel.heimat)
        speichereFreischaltung(freischaltung)
        if let beantragtAm {
            defaults.set(beantragtAm, forKey: Schluessel.beantragtAm)
        } else {
            defaults.removeObject(forKey: Schluessel.beantragtAm)
        }
    }

    func loescheSchluessel() {
        schluesselbund.loeschen()
    }
}
