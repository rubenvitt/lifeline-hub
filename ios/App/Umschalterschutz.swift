import SwiftUI
import UIKit

extension View {
    /// App-Umschalter ohne Inhalt (LLH-2208, `ios/AGENTS.md`, „Umschalter-Schutz“): solange die
    /// Szene nicht aktiv ist, liegt eine Fläche in `farbe` über allem, was die App zeigt. Schon bei
    /// `.inactive`, denn der Umschalter zeigt die App in dieser Phase und behält das Bild.
    /// Gilt für die Hülle und die Helfer-App (`ios/project.yml` bindet die Datei in beide ein).
    func umschalterschutz(_ farbe: Color) -> some View {
        modifier(Umschalterschutz(farbe: farbe))
    }
}

private struct Umschalterschutz: ViewModifier {
    let farbe: Color
    @Environment(\.scenePhase) private var scenePhase
    @State private var abdeckung = Abdeckung()

    func body(content: Content) -> some View {
        content.onChange(of: scenePhase, initial: true) { _, phase in
            abdeckung.setze(sichtbar: phase != .active, farbe: farbe)
        }
    }
}

/// Ein eigenes Fenster über den Fenstern der App, damit es auch Blätter, Dialoge und das
/// Teilen-Blatt deckt; ein Overlay in der Ansicht läge unter ihnen. Es wird nie Key-Fenster: Fokus
/// und Tastatur bleiben, wo sie sind. Abgenommen wird sofort, ohne Animation: eine laufende
/// Ausblendung könnte ein neues `.inactive` überholen.
@MainActor
private final class Abdeckung {
    private var fenster: UIWindow?

    func setze(sichtbar: Bool, farbe: Color) {
        guard sichtbar else {
            fenster?.isHidden = true
            fenster = nil
            return
        }
        guard fenster == nil, let szene = Self.szene else { return }
        let fenster = UIWindow(windowScene: szene)
        fenster.windowLevel = .alert + 1
        fenster.rootViewController = UIHostingController(
            rootView: farbe.ignoresSafeArea().accessibilityHidden(true))
        fenster.isHidden = false
        self.fenster = fenster
    }

    /// Beide Apps haben genau eine Szene (`UIApplicationSupportsMultipleScenes: false`).
    private static var szene: UIWindowScene? {
        UIApplication.shared.connectedScenes.lazy.compactMap { $0 as? UIWindowScene }.first
    }
}
