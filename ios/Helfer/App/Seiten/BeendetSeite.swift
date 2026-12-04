import HelferKern
import SwiftUI

/// Bildschirm 5 „Beendet“ (Spec „Bildschirme“): Grund und „Weiter“ zum Zuhause. Die Ortung ist aus.
struct BeendetSeite: View {
    @Bindable var modell: HelferModell
    let grund: Grund

    var body: some View {
        Seite {
            Seitenkopf()
            Zustandsbuehne(
                augenbraue: "Ortung aus", zustand: grund.titel, erklaerung: grund.text,
                farbe: Farbe.gedaempft, flaeche: Farbe.flaeche, pulsiert: false)
            if let einsatz = modell.zustand?.incident.name {
                Wertzeile(bezeichnung: "Einsatz", wert: einsatz, symbol: "flag")
                    .karte()
            }
            Button("Weiter") {
                modell.weiter()
            }
            .buttonStyle(Hauptknopfstil())
            .accessibilityIdentifier("weiter")
        }
        .sensoryFeedback(.warning, trigger: grund)
    }
}
