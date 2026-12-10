import HelferKern
import SwiftUI

/// Lifeline Helfer (ADR-0101, Regeln `ios/Helfer/AGENTS.md`): am Einsatz anmelden, die Position
/// senden und Aufträge empfangen (ADR-0111); eingerichtet mit Heimat und Profil (ADR-0153). Welche
/// Seite gilt, entscheidet die Phase der `Anmeldung` im Kern.
@main
struct HelferApp: App {
    /// Token von APNs und Delegate der Mitteilungen (Aufträge, ADR-0111).
    @UIApplicationDelegateAdaptor(HelferAppDelegat.self) private var appDelegat
    @State private var modell = HelferModell.start(argumente: ProcessInfo.processInfo.arguments)
    @Environment(\.scenePhase) private var scenePhase

    /// Nur für die Bilder der UI-Tests (`-HelferAussehen dunkel|hell`): `XCUIDevice.appearance`
    /// greift im Simulator der CI nicht verlässlich. Ohne das Argument folgt die App dem System.
    static var testAussehen: ColorScheme? {
        let argumente = ProcessInfo.processInfo.arguments
        guard let i = argumente.firstIndex(of: "-HelferAussehen"), i + 1 < argumente.count else { return nil }
        switch argumente[i + 1] {
        case "dunkel": return .dark
        case "hell": return .light
        default: return nil
        }
    }

    var body: some Scene {
        WindowGroup {
            Hauptansicht(modell: modell)
                .onOpenURL { modell.oeffne($0) }
                // Aufträge, Ort und Personen nicht im App-Umschalter (LLH-2208).
                .umschalterschutz(Farbe.grund)
                .onChange(of: scenePhase, initial: true) { _, neu in
                    modell.szene(aktiv: neu == .active)
                }
                .preferredColorScheme(Self.testAussehen)
        }
    }
}

/// Wählt die Seite nach der Phase; Wechsel sind sanft animiert.
struct Hauptansicht: View {
    @Bindable var modell: HelferModell

    var body: some View {
        NavigationStack {
            seite
                .toolbar(.hidden, for: .navigationBar)
                .animation(.smooth(duration: 0.35), value: modell.phase)
                // Ein Auftrag (Tippen in der Liste oder auf die Mitteilung).
                .navigationDestination(item: $modell.geoeffneterAuftrag) { id in
                    AuftragSeite(modell: modell, auftragId: id)
                }
                // Ein Alarm (Mitteilung oder Band auf Zuhause, ADR-0176): über jeder Phase.
                .fullScreenCover(
                    isPresented: Binding(
                        get: { modell.geoeffneterAlarm != nil },
                        set: { if !$0 { modell.oeffneAlarm(nil) } })
                ) {
                    AlarmSeite(modell: modell)
                        .preferredColorScheme(HelferApp.testAussehen)
                }
        }
        .tint(Farbe.bedien)
        // Sichtung am Handy (LLH-2445): über jeder Phase, auch vor der Einrichtung (E1).
        .fullScreenCover(
            isPresented: Binding(
                get: { modell.sichtung.ansicht != nil },
                set: { if !$0 { modell.sichtung.schliessen() } })
        ) {
            // Den Umschalter-Schutz trägt die Wurzel; sein Fenster liegt auch über dieser Hülle.
            SichtungHuelle(sichtung: modell.sichtung, kamera: modell.umgebung == .echt)
                .preferredColorScheme(HelferApp.testAussehen)
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        // Haptik bei der Bestätigung durch die Leitung und beim Ende.
        .sensoryFeedback(.success, trigger: modell.bestaetigungen)
        .confirmationDialog(
            "Neue Einladung",
            isPresented: Binding(
                get: { modell.ausstehenderScan != nil },
                set: { if !$0 { modell.ausstehenderScan = nil } }),
            titleVisibility: .visible
        ) {
            Button("Alte Anmeldung beenden und neu anmelden", role: .destructive) {
                Task { await modell.bestaetigeNeuenScan(true) }
            }
            Button("Abbrechen", role: .cancel) {
                Task { await modell.bestaetigeNeuenScan(false) }
            }
        } message: {
            Text("Du bist schon an „\(modell.einsatzname)“ angemeldet. Je Gerät gibt es eine Anmeldung.")
        }
    }

    @ViewBuilder
    private var seite: some View {
        switch modell.phase {
        case .einrichten:
            WillkommenSeite(modell: modell).transition(.opacity)
        case .heimatWaehlen(let ersteinrichtung):
            HeimatSeite(modell: modell, ersteinrichtung: ersteinrichtung)
                .transition(.move(edge: .trailing).combined(with: .opacity))
        case .profilBearbeiten(let ersteinrichtung):
            ProfilSeite(modell: modell, ersteinrichtung: ersteinrichtung)
                .transition(.move(edge: .trailing).combined(with: .opacity))
        // Ein Fall: das Blatt „Ich bin dabei“ liegt über dem Zuhause, das dabei bleibt.
        case .zuhause, .dabei:
            ZuhauseSeite(modell: modell).transition(.opacity)
        case .anmelden:
            AnmeldenSeite(modell: modell).transition(.move(edge: .trailing).combined(with: .opacity))
        case .unbestaetigt:
            WartetSeite(modell: modell).transition(.opacity)
        case .aktiv, .pausiert, .ruht:
            AngemeldetSeite(modell: modell).transition(.opacity)
        case .beendet(let grund):
            BeendetSeite(modell: modell, grund: grund).transition(.opacity)
        }
    }
}
