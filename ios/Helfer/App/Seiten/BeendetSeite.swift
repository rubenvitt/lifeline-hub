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
                augenbraue: Anzeige.ortungAus, zustand: grund.titel, erklaerung: grund.text,
                farbe: Farbe.gedaempft, flaeche: Farbe.flaeche, pulsiert: false)
            if let einsatz = modell.zustand?.incident.name {
                Wertzeile(bezeichnung: Anzeige.einsatz, wert: einsatz, symbol: "flag")
                    .karte()
            }
            Button(Anzeige.weiter) {
                modell.weiter()
            }
            .buttonStyle(Hauptknopfstil())
            .accessibilityIdentifier("weiter")
        }
        .sensoryFeedback(.warning, trigger: grund)
    }
}
