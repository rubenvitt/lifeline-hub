@preconcurrency import CoreLocation
import Foundation
import HelferKern

/// Einmalige Ortung für den Fundort eines Patienten (LLH-2445, `ios/Helfer/AGENTS.md`, „Sichtung am
/// Handy“): nur „When in Use“, nur aus dem Vordergrund beim Erfassen, eine Messung, gespeichert nur
/// am Patienten. Fragt beim ersten Erfassen nach der Freigabe; ohne Freigabe oder ohne Messung binnen
/// `frist` gibt es keinen Fundort. Kein Verlauf, keine Hintergrundortung.
@MainActor
final class Fundortdienst: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var warten: [CheckedContinuation<Fundort?, Never>] = []
    /// Messungen, die älter sind, gelten nicht als Fundort.
    private let hoechstalter: TimeInterval = 60
    let frist: Duration = .seconds(6)

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    }

    /// Fragt die Freigabe an, wenn sie noch offen ist (vor dem ersten Erfassen).
    func freigabeAnfragen() {
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
        }
    }

    var isFreigegeben: Bool {
        switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: true
        default: false
        }
    }

    /// Eine Messung, höchstens `frist` lang; `nil` ohne Freigabe oder ohne Ergebnis.
    func messen() async -> Fundort? {
        if let letzte = manager.location, -letzte.timestamp.timeIntervalSinceNow < hoechstalter,
            letzte.horizontalAccuracy >= 0
        {
            return Self.fundort(letzte)
        }
        guard isFreigegeben else { return nil }
        return await withTaskGroup(of: Fundort?.self) { gruppe in
            gruppe.addTask { @MainActor in
                await withCheckedContinuation { fortsetzung in
                    self.warten.append(fortsetzung)
                    if self.warten.count == 1 { self.manager.requestLocation() }
                }
            }
            gruppe.addTask { [frist] in
                try? await Task.sleep(for: frist)
                return nil
            }
            let erstes = await gruppe.next() ?? nil
            gruppe.cancelAll()
            if erstes == nil { self.beende(mit: nil) }
            return erstes
        }
    }

    nonisolated private static func fundort(_ ort: CLLocation) -> Fundort {
        Fundort(
            lat: ort.coordinate.latitude, lon: ort.coordinate.longitude,
            genauigkeitM: ort.horizontalAccuracy.rounded())
    }

    private func beende(mit fundort: Fundort?) {
        let alle = warten
        warten = []
        for w in alle { w.resume(returning: fundort) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let ort = locations.last, ort.horizontalAccuracy >= 0 else { return }
        let fundort = Self.fundort(ort)
        Task { @MainActor in self.beende(mit: fundort) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in self.beende(mit: nil) }
    }
}
