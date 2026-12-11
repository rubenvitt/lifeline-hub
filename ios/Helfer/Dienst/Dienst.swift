import Foundation
import HelferKern
import LifelineKern
import UserNotifications

/// Mitteilungsdienst der Helfer-App (Notification Service Extension, ADR-0111, ADR-0176): öffnet
/// die verschlüsselte Nutzlast `l` eines Auftrags oder Alarms mit dem Schlüssel der Kennung und
/// setzt Titel, Text, Thread, Ton und Zeitkritik, dazu `task_id` bzw. `alarm_id` für das Antippen.
/// Dünn wie `ios/Benachrichtigungsdienst/Dienst.swift`; was angezeigt wird, entscheiden
/// `PagerNutzlast` und `AlarmNutzlast` im Kern. Keine Ablage. Einziger Netzaufruf: die
/// Zustellmeldung eines Alarms an die Heimat (`Zustellmeldung`), gestartet, nicht abgewartet.
/// Scheitert etwas, bleibt der Rückfalltitel des Relais mit einem Hinweis als Text. Nie Inhalt
/// loggen.
final class Dienst: UNNotificationServiceExtension {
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
        // Alles hier ist synchron und kurz (Schlüsselbund, AES-GCM); die Zustellmeldung läuft
        // daneben, die Mitteilung wartet nicht auf sie.
        if !Self.fuelle(inhalt) { inhalt.body = AuftragAnzeige.rueckfall }
        beende(inhalt)
    }

    /// iOS beendet die Extension gleich: der Rückfall statt nichts.
    override func serviceExtensionTimeWillExpire() {
        guard let inhalt else { return }
        inhalt.body = AuftragAnzeige.rueckfall
        beende(inhalt)
    }

    /// Genau einmal abschließen, auch wenn die Frist während der Arbeit abläuft.
    private func beende(_ inhalt: UNMutableNotificationContent) {
        let abschluss = self.abschluss
        self.abschluss = nil
        self.inhalt = nil
        abschluss?(inhalt)
    }

    /// `true`, wenn die Meldung entschlüsselt und gesetzt ist.
    private static func fuelle(_ inhalt: UNMutableNotificationContent) -> Bool {
        guard let l = inhalt.userInfo["l"] as? String,
            let umschlag = PagerNutzlast.umschlag(l),
            let schluessel = Schluesselbund.lesen(kennung: umschlag.kennung),
            let klartext = Entschluesseler.oeffnen(umschlag, schluessel: schluessel)
        else { return false }
        var angaben = inhalt.userInfo
        if let meldung = PagerNutzlast.meldung(aus: klartext) {
            inhalt.title = meldung.titel
            inhalt.body = meldung.text
            inhalt.threadIdentifier = meldung.thread
            angaben["task_id"] = NSNumber(value: meldung.auftragId)
            angaben["incident_id"] = NSNumber(value: meldung.einsatzId)
        } else if let meldung = AlarmNutzlast.meldung(klartext: klartext) {
            inhalt.title = meldung.titel
            inhalt.body = meldung.text
            inhalt.threadIdentifier = meldung.thread
            // `alarm_id` 0 ist der Probealarm: Tippen zeigt nur Titel und Text.
            angaben["alarm_id"] = NSNumber(value: meldung.alarmId)
            angaben["incident_id"] = NSNumber(value: meldung.einsatzId)
            // Ohne Eintrag (Update ohne Start der App, vor dem ersten Entsperren) bleibt es bei
            // der Mitteilung.
            let eintrag = Geraeteschluessel.standard.lesen()
            if let anfrage = Zustellmeldung.anfrage(
                meldung: meldung, heimat: eintrag?.server, schluessel: eintrag?.schluessel)
            {
                Zustellmeldung.senden(anfrage)
            }
        } else {
            return false
        }
        inhalt.userInfo = angaben
        // Eigener Pagerton (LLH-2157) aus dem App-Bündel; fehlt er, spielt iOS den Standardton.
        let pagerton = UNNotificationSoundName(AuftragAnzeige.pagerton)
        if inhalt.interruptionLevel == .critical {
            // Critical Alert (LLH-2158): der Server schickt ihn nur an Geräte mit Freigabe; dann
            // klingelt der Pagerton auch bei Stummschalter und Fokus, in voller Lautstärke.
            inhalt.sound = UNNotificationSound.criticalSoundNamed(pagerton, withAudioVolume: 1.0)
        } else {
            inhalt.sound = UNNotificationSound(named: pagerton)
            inhalt.interruptionLevel = .timeSensitive
        }
        return true
    }
}
