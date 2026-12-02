import Foundation
import LifelineKern
import UserNotifications

/// Notification Service Extension (Entwurf „iOS-Alarme über APNs“): öffnet die verschlüsselte
/// Nutzlast `l` mit dem Schlüssel der Kennung und setzt Titel, Untertitel, Text, Thread und die
/// Angaben für das Antippen (`kennung`, `pfad`). Dünn und ohne Netz; was angezeigt wird,
/// entscheidet `PushNutzlast` im Kern: nur Meldungen zu Kennungen eines Servers der Liste
/// (`PushVerzeichnis` in der App Group), mit dessen lokalem Namen als Untertitel (HUEL-02).
/// Ohne Verzeichnis (Update vor dem ersten Start der App) wie vor HUEL-02.
/// Scheitert etwas oder fehlt die Kennung im Verzeichnis, bleibt der Rückfalltitel des Relais
/// („Alarm“ / „Neue Benachrichtigung“) mit einem Hinweis als Text. Nie Inhalt loggen.
final class Dienst: UNNotificationServiceExtension {
    static let rueckfallText = "Öffnen, um die Meldung zu sehen"

    private var abschluss: ((UNNotificationContent) -> Void)?
    private var inhalt: UNMutableNotificationContent?

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        guard let inhalt = request.content.mutableCopy() as? UNMutableNotificationContent else {
            contentHandler(request.content)
            return
        }
        abschluss = contentHandler
        self.inhalt = inhalt
        // Alles hier ist synchron und kurz (Schlüsselbund, AES-GCM); kein Netz.
        if !Self.fuelle(inhalt) { inhalt.body = Self.rueckfallText }
        beende(inhalt)
    }

    /// iOS beendet die Extension gleich: der Rückfall statt nichts.
    override func serviceExtensionTimeWillExpire() {
        guard let inhalt else { return }
        inhalt.body = Self.rueckfallText
        beende(inhalt)
    }

    /// Genau einmal abschließen, auch wenn die Frist während der Arbeit abläuft.
    private func beende(_ inhalt: UNMutableNotificationContent) {
        let abschluss = self.abschluss
        self.abschluss = nil
        self.inhalt = nil
        abschluss?(inhalt)
    }

    /// `true`, wenn die Meldung entschlüsselt und gesetzt ist. Eine Kennung, die im Verzeichnis
    /// der App fehlt, wird gar nicht erst geöffnet; ohne Verzeichnis (noch nie geschrieben) gilt
    /// das Verhalten von vor HUEL-02.
    private static func fuelle(_ inhalt: UNMutableNotificationContent) -> Bool {
        let verzeichnis = AppGroup.verzeichnis
        guard let l = inhalt.userInfo["l"] as? String,
            let umschlag = PushNutzlast.umschlag(l),
            verzeichnis.map({ $0.namen[umschlag.kennung] != nil }) ?? true,
            let schluessel = Schluesselbund.lesen(kennung: umschlag.kennung),
            let klartext = Entschluesseler.oeffnen(umschlag, schluessel: schluessel),
            let meldung = PushNutzlast.meldung(
                aus: klartext, kennung: umschlag.kennung, verzeichnis: verzeichnis,
                alteServerAnzahl: AppGroup.alteZahl)
        else { return false }
        inhalt.title = meldung.titel
        inhalt.subtitle = meldung.untertitel ?? ""
        inhalt.body = meldung.text ?? ""
        inhalt.threadIdentifier = meldung.thread
        var angaben = inhalt.userInfo
        angaben["kennung"] = umschlag.kennung
        angaben["pfad"] = meldung.pfad
        inhalt.userInfo = angaben
        return true
    }
}
