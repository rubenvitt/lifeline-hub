import HelferKern
import SwiftUI

@MainActor
@Observable
final class Teilenzustand {
    var lage: Teilenlage = .liest
    /// Die App ließ sich nicht öffnen; die Übergabe wartet trotzdem (`geteiltFrist`).
    var nichtGeoeffnet = false
}

/// Blatt der Teilen-Erweiterung: Kopf der App, was im Bild steckt, „In Lifeline Helfer öffnen“
/// und „Schließen“. Erklärt keine Bedienung.
struct TeilenBlatt: View {
    let zustand: Teilenzustand
    let oeffnen: () -> Void
    let schliessen: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelLg) {
            Seitenkopf()
            inhalt
            Spacer(minLength: 0)
            if case .oeffnen = zustand.lage {
                Button(Anzeige.teilenOeffnen, action: oeffnen)
                    .buttonStyle(Hauptknopfstil())
                    .accessibilityIdentifier("teilen-oeffnen")
            }
            Button(Anzeige.schliessen, action: schliessen)
                .buttonStyle(Nebenknopfstil())
                .accessibilityIdentifier("teilen-schliessen")
        }
        .padding(.horizontal, LifelineAbstand.seitenrinneBreit)
        .padding(.vertical, LifelineAbstand.abstandKomfortabelLg)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .seitengrund()
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
    }

    @ViewBuilder
    private var inhalt: some View {
        switch zustand.lage {
        case .liest:
            ProgressView().tint(Farbe.bedien).frame(maxWidth: .infinity)
        case .oeffnen(let art, let server):
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Augenbraue(art)
                Text(server)
                    .schrift(Stil.wert, relativeTo: .body)
                    .foregroundStyle(Farbe.text)
                    .textSelection(.enabled)
            }
            .karte()
            if zustand.nichtGeoeffnet { Hinweis(text: Anzeige.teilenNichtGeoeffnet) }
        case .meldung(let text):
            Hinweis(text: text)
        }
    }
}
