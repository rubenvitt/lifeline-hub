import HelferKern
import SwiftUI

/// Seite 2 „Heimat“ (`Phase.heimatWaehlen`): „Org-QR scannen“ über die ganze Fläche, darunter
/// „Bild wählen“ (QR-Code aus einem Bild, LLH-2530) und „Adresse eingeben“. Ein Org-QR beantragt
/// die Freischaltung, ein Einsatz-QR führt gleich zu „Anmelden“ (ohne Heimat); Adresse mit
/// Org-Code gilt wie der Org-QR, eine Adresse allein speichert nur die Heimat. Zurück führt bei der
/// Ersteinrichtung zum Willkommen, aus dem Menü nach Zuhause (entscheidet der Kern).
struct HeimatSeite: View {
    @Bindable var modell: HelferModell
    let ersteinrichtung: Bool
    @State private var scannt = false
    @State private var adresseEingeben = false

    var body: some View {
        VolleSeite {
            Zurueckzeile(titel: Anzeige.heimat) { modell.zurueck() }
            Seitentitel(Anzeige.orgQrScannen)
            Button {
                modell.meldung = nil
                scannt = true
            } label: {
                Sucherflaeche()
            }
            .buttonStyle(.plain)
            .disabled(modell.beschaeftigt)
            .accessibilityLabel(Anzeige.orgQrScannen)
            .accessibilityHint(Anzeige.orgQr)
            .accessibilityIdentifier("org-qr-scannen")
            if modell.beschaeftigt {
                HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                    ProgressView()
                    Text(Anzeige.freischaltungWirdBeantragt)
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                }
            }
            if let meldung = modell.meldung, !adresseEingeben {
                Hinweis(text: meldung)
            }
            BildWaehlen { texte in
                Task { await modell.heimatAusBild(texte) }
            }
            .buttonStyle(Nebenknopfstil())
            .disabled(modell.beschaeftigt)
            .accessibilityIdentifier("bild-waehlen")
            Button(Anzeige.adresseEingeben) {
                modell.meldung = nil
                adresseEingeben = true
            }
            .buttonStyle(Nebenknopfstil())
            .disabled(modell.beschaeftigt)
            .accessibilityIdentifier("adresse-eingeben")
        }
        .fullScreenCover(isPresented: $scannt) {
            ScannerSeite(
                gefunden: { text in
                    scannt = false
                    Task { await modell.heimatGescannt(text) }
                },
                abbrechen: { scannt = false },
                hinweis: Anzeige.orgQr,
                bild: { texte in
                    scannt = false
                    Task { await modell.heimatAusBild(texte) }
                })
        }
        .sheet(isPresented: $adresseEingeben) {
            AdresseEingabe(modell: modell) { adresseEingeben = false }
                .presentationDetents([.medium, .large])
        }
    }
}

/// Dunkle Fläche mit den Ecken eines Suchers und „QR-Code deiner Organisation“; immer dunkel wie
/// die Kamera dahinter (Kopf-Schwarz der Bildmarke).
private struct Sucherflaeche: View {
    @ScaledMetric(relativeTo: .largeTitle) private var rahmen: CGFloat = 200

    var body: some View {
        ZStack(alignment: .bottom) {
            Sucherecken()
                .stroke(Farbe.rahmenText, style: StrokeStyle(lineWidth: 3, lineCap: .square))
                .frame(width: rahmen, height: rahmen)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            Text(Anzeige.orgQr)
                .schrift(Stil.text, relativeTo: .body)
                .foregroundStyle(Farbe.rahmenText)
                .multilineTextAlignment(.center)
                .padding(LifelineAbstand.abstandKomfortabelMd)
        }
        .frame(maxWidth: .infinity, minHeight: rahmen + 140)
        .background(Farbe.rahmenGrund, in: eckig)
        .contentShape(eckig)
    }
}
