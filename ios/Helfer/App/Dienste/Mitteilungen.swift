import Foundation
import LifelineKern
import UIKit
import UserNotifications

// Push und Mitteilungen der Helfer-App (Stufe 2, ADR-0111): Recht, Token von APNs, Kennung und
// Schlüssel der Kopplung, Mitteilungen bei offener App und das Antippen. Muster ist die Hülle
// (ios/App/LifelineHubApp.swift, ios/App/Systemdienste.swift). Token und Schlüssel stehen in keinem
// Log; Aufträge liegen nie auf der Platte.

/// Was SwiftUI nicht weiterreicht: das Token von APNs (`Geraetetoken`) und der Delegate für
/// Mitteilungen, der vor dem Ende des Starts stehen muss, damit ein Tippen beim Kaltstart ankommt.
@MainActor
final class HelferAppDelegat: NSObject, UIApplicationDelegate {
    /// `UNUserNotificationCenter.delegate` hält ihn nur schwach.
    private let meldungsdelegat = Meldungsdelegat()

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = meldungsdelegat
        return true
    }

    func application(
        _ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
    ) {
        Geraetetoken.erhalten(deviceToken)
    }

    func application(
        _ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error
    ) {
        Geraetetoken.gescheitert(error)
    }
}

/// Mitteilungen bei offener App und das Antippen. Ohne Akteur: iOS ruft ihn nicht auf dem
/// Hauptthread; über die Grenze gehen nur Zahlen.
final class Meldungsdelegat: NSObject, UNUserNotificationCenterDelegate {
    /// Ein Auftrag bei offener App: die Liste neu laden (keine eigene Live-Verbindung) und die
    /// Mitteilung trotzdem zeigen, damit sie auffällt.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        if notification.request.trigger is UNPushNotificationTrigger {
            await Meldungsweg.pushEmpfangen()
        }
        return [.banner, .list, .sound]
    }

    /// Tippen öffnet den Alarm (`alarm_id`, 0 der Probealarm) oder den Auftrag; ohne beides
    /// (Dienst scheiterte) nur die App.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
    ) async {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        if let alarm = (response.notification.request.content.userInfo["alarm_id"] as? NSNumber)?
            .int64Value
        {
            await Meldungsweg.angetippt(alarm: alarm)
            return
        }
        let auftrag = (response.notification.request.content.userInfo["task_id"] as? NSNumber)?
            .int64Value
        await Meldungsweg.angetippt(auftrag: auftrag)
    }
}

/// Zwischen `Meldungsdelegat` und `HelferModell`: ein Tippen beim Kaltstart kommt, bevor das
/// Modell steht, und wartet hier, bis `HelferModell.start` es verbindet; im Modell wartet es dann,
/// bis die Phase bekannt ist (`Phase.meldungstipp`).
@MainActor
enum Meldungsweg {
    private static var modell: HelferModell?
    private static var wartend: Int64?
    private static var hatWartenden = false
    private static var wartenderAlarm: Int64?

    static func verbinde(_ modell: HelferModell) {
        self.modell = modell
        if let alarm = wartenderAlarm {
            wartenderAlarm = nil
            modell.meldungAngetippt(alarm: alarm)
        }
        guard hatWartenden else { return }
        hatWartenden = false
        modell.meldungAngetippt(auftrag: wartend)
        wartend = nil
    }

    static func angetippt(auftrag: Int64?) {
        guard let modell else {
            wartend = auftrag
            hatWartenden = true
            return
        }
        modell.meldungAngetippt(auftrag: auftrag)
    }

    /// Ein Alarm öffnet seine Seite über jeder Phase, auch beim Kaltstart.
    static func angetippt(alarm: Int64) {
        guard let modell else {
            wartenderAlarm = alarm
            return
        }
        modell.meldungAngetippt(alarm: alarm)
    }

    static func pushEmpfangen() {
        modell?.pushEmpfangen()
    }
}

/// Das Recht für Mitteilungen.
enum Mitteilungsfreigabe: Equatable, Sendable {
    case offen, erlaubt, verweigert
}

/// UserNotifications außerhalb des Hauptakteurs; über die Grenze gehen nur Werte.
enum Mitteilungen {
    static func freigabe() async -> Mitteilungsfreigabe {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: .offen
        case .denied: .verweigert
        case .authorized, .provisional, .ephemeral: .erlaubt
        @unknown default: .verweigert
        }
    }

    /// Alert und Ton, kein Badge (die App setzt keine Zahl am Symbol); zeitkritisch trägt die
    /// Capability (`com.apple.developer.usernotifications.time-sensitive`), keine eigene Option.
    /// `.criticalAlert` (LLH-2158) fragt iOS nur, wenn die App das Entitlement von Apple hat;
    /// ohne bleibt es still bei Alert und Ton.
    static func requestFreigabe() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [
            .alert, .sound, .criticalAlert,
        ])) ?? false
    }

    /// Fragt nur, solange noch nicht entschieden ist; `true`, wenn Mitteilungen erlaubt sind.
    /// Sind Mitteilungen schon erlaubt, fragt iOS dabei höchstens noch nach Critical Alerts (etwa
    /// nach einem Update, das das Entitlement bringt); was entschieden ist, fragt es nie erneut.
    static func erlaubtOderFragen() async -> Bool {
        switch await freigabe() {
        case .erlaubt:
            _ = await requestFreigabe()
            return true
        case .verweigert: return false
        case .offen: return await requestFreigabe()
        }
    }

    /// Ob iOS der App Critical Alerts erlaubt (LLH-2158). Ohne Entitlement `notSupported`.
    static func kritisch() async -> Bool {
        await UNUserNotificationCenter.current().notificationSettings().criticalAlertSetting
            == .enabled
    }

    /// Debug-Builds aus Xcode bekommen Token der Sandbox, TestFlight und App Store der Produktion
    /// (`aps-environment` in `Helfer/App/LifelineHelfer.entitlements`).
    static var umgebung: String {
        #if DEBUG
            return "sandbox"
        #else
            return "production"
        #endif
    }
}

struct Pushfehler: Error {}

/// Das Token von APNs: `registerForRemoteNotifications()` antwortet über den App-Delegate, nicht an
/// der Stelle des Aufrufs. Wer wartet, steht hier; antwortet iOS nicht binnen `frist`, gilt Push
/// als nicht verfügbar. Ein neues Token ohne Wartende (iOS hat es gewechselt) geht an
/// `beiNeuemToken`.
@MainActor
enum Geraetetoken {
    static let frist: Duration = .seconds(30)
    static var beiNeuemToken: ((Data) -> Void)?
    private static var wartende: [CheckedContinuation<Data, any Error>] = []
    private static var runde = 0

    static func anfordern() async throws -> Data {
        try await withCheckedThrowingContinuation { fortsetzung in
            wartende.append(fortsetzung)
            guard wartende.count == 1 else { return }
            runde += 1
            let diese = runde
            UIApplication.shared.registerForRemoteNotifications()
            Task { @MainActor in
                try? await Task.sleep(for: frist)
                if runde == diese { gescheitert(Pushfehler()) }
            }
        }
    }

    static func erhalten(_ token: Data) {
        let alle = nimmWartende()
        guard !alle.isEmpty else {
            beiNeuemToken?(token)
            return
        }
        for fortsetzung in alle { fortsetzung.resume(returning: token) }
    }

    static func gescheitert(_ fehler: any Error) {
        for fortsetzung in nimmWartende() { fortsetzung.resume(throwing: fehler) }
    }

    /// Hex wie der Server es erwartet (`token` in `PUT /api/devices/me/push`).
    static func hex(_ token: Data) -> String {
        token.map { String(format: "%02x", $0) }.joined()
    }

    private static func nimmWartende() -> [CheckedContinuation<Data, any Error>] {
        let alle = wartende
        wartende = []
        return alle
    }
}

/// Kennung (UUID, AAD der Nutzlast) und Schlüssel der Push-Anmeldung dieser einen Kopplung. Die
/// Kennung ist kein Geheimnis und liegt in den `UserDefaults` der App, der Schlüssel im
/// Schlüsselbund mit der App Group als Gruppe (`Schluesselbund`), damit der Mitteilungsdienst ihn
/// lesen kann. Eine neue Kopplung bekommt eine neue Kennung; mit der Kopplung fällt beides.
@MainActor
enum Pushschluessel {
    private static let kennungSchluessel = "pushKennung"

    /// Die vorhandene Kennung mit Schlüssel oder neue; `nil`, wenn der Schlüsselbund nicht
    /// schreibt.
    static func vorhandenOderNeu() -> (kennung: String, schluessel: Data)? {
        if let kennung = UserDefaults.standard.string(forKey: kennungSchluessel),
            let schluessel = Schluesselbund.lesen(kennung: kennung)
        {
            return (kennung, schluessel)
        }
        loeschen()
        let kennung = UUID().uuidString.lowercased()
        let schluessel = Entschluesseler.neuerSchluessel()
        do {
            try Schluesselbund.speichern(kennung: kennung, schluessel: schluessel)
        } catch {
            return nil
        }
        UserDefaults.standard.set(kennung, forKey: kennungSchluessel)
        return (kennung, schluessel)
    }

    static func loeschen() {
        guard let kennung = UserDefaults.standard.string(forKey: kennungSchluessel) else { return }
        Schluesselbund.loeschen(kennung: kennung)
        UserDefaults.standard.removeObject(forKey: kennungSchluessel)
    }

    /// Die Anmeldung, wie der Server sie nimmt.
    static func anmeldung(token: Data, kritisch: Bool) -> Pushanmeldung? {
        guard let paar = vorhandenOderNeu() else { return nil }
        return Pushanmeldung(
            registrationId: paar.kennung, token: Geraetetoken.hex(token),
            environment: Mitteilungen.umgebung, key: Base64URL.encode(paar.schluessel),
            criticalAlerts: kritisch)
    }
}

/// Kennung und Schlüssel der Push-Anmeldung des Geräts für Alarme (ADR-0176): getrennt von der
/// Kopplung (`Pushschluessel`), weil sie länger lebt (bis Schalter aus, Heimatwechsel oder 401).
/// Der Schlüssel liegt wie der der Kopplung im Schlüsselbund mit der App Group als Gruppe, damit
/// der Mitteilungsdienst ihn über die Kennung der Nutzlast findet.
@MainActor
enum Geraetepush {
    private static let kennungSchluessel = "geraetePushKennung"

    static func vorhandenOderNeu() -> (kennung: String, schluessel: Data)? {
        if let kennung = UserDefaults.standard.string(forKey: kennungSchluessel),
            let schluessel = Schluesselbund.lesen(kennung: kennung)
        {
            return (kennung, schluessel)
        }
        loeschen()
        let kennung = UUID().uuidString.lowercased()
        let schluessel = Entschluesseler.neuerSchluessel()
        do {
            try Schluesselbund.speichern(kennung: kennung, schluessel: schluessel)
        } catch {
            return nil
        }
        UserDefaults.standard.set(kennung, forKey: kennungSchluessel)
        return (kennung, schluessel)
    }

    static func loeschen() {
        guard let kennung = UserDefaults.standard.string(forKey: kennungSchluessel) else { return }
        Schluesselbund.loeschen(kennung: kennung)
        UserDefaults.standard.removeObject(forKey: kennungSchluessel)
    }

    static func anmeldung(token: Data, kritisch: Bool) -> Pushanmeldung? {
        guard let paar = vorhandenOderNeu() else { return nil }
        return Pushanmeldung(
            registrationId: paar.kennung, token: Geraetetoken.hex(token),
            environment: Mitteilungen.umgebung, key: Base64URL.encode(paar.schluessel),
            criticalAlerts: kritisch)
    }
}

/// Was die Alarmierung vom System braucht; Tests setzen Closures ein (im Simulator ohne Signatur
/// gibt es weder Token noch Schlüsselbund).
@MainActor
struct Alarmsystem {
    var mitteilungenErlaubt: @MainActor () async -> Bool = { await Mitteilungen.erlaubtOderFragen() }
    var mitteilungenVerweigert: @MainActor () async -> Bool = { await Mitteilungen.freigabe() == .verweigert }
    var kritisch: @MainActor () async -> Bool = { await Mitteilungen.kritisch() }
    var token: @MainActor () async throws -> Data = { try await Geraetetoken.anfordern() }
    var anmeldung: @MainActor (Data, Bool) -> Pushanmeldung? = { Geraetepush.anmeldung(token: $0, kritisch: $1) }
    var vergessen: @MainActor () -> Void = { Geraetepush.loeschen() }
    /// Ob die App das Ortungsrecht schon hat; die Alarmseite fragt es nie ab.
    var ortungErlaubt: @MainActor () -> Bool = { false }
}
