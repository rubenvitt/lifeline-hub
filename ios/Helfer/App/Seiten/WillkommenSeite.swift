import HelferKern
import SwiftUI

/// Seite 1 „Willkommen“ (Spec Helfer-App eigenes Handy, „Die Helfer-App“; `Phase.einrichten`): „Los
/// geht's“ nimmt „Mein Handy“ an, darunter klein „Das ist ein geteiltes Gerät“. Beides führt zur
/// Heimat. Darunter „Patient sichten“: die Sichtung braucht keine Einrichtung (LLH-2445, E1).
struct WillkommenSeite: View {
    @Bindable var modell: HelferModell

    var body: some View {
        VolleSeite {
            Seitenkopf()
            Spacer(minLength: LifelineAbstand.abstandKomfortabelXl)
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                Augenbraue(Anzeige.willkommenAugenbraue)
                Text(Anzeige.willkommen)
                    .schrift(Stil.zustand, relativeTo: .largeTitle)
                    .foregroundStyle(Farbe.text)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            Spacer(minLength: LifelineAbstand.abstandKomfortabelXl)
            if let meldung = modell.meldung {
                Hinweis(text: meldung)
            }
            VStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                Button(Anzeige.losGehts) { modell.einrichten(.eigen) }
                    .buttonStyle(Hauptknopfstil())
                    .accessibilityIdentifier("los-gehts")
                Button(Anzeige.geteiltesGeraet) { modell.einrichten(.geteilt) }
                    .buttonStyle(Textknopfstil())
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("geteiltes-geraet")
                // Sichten ohne Einrichtung vom ersten Start an (E1, LLH-2445).
                Sichtungskarte(sichtung: modell.sichtung)
            }
        }
    }
}
