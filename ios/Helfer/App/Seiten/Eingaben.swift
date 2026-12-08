import HelferKern
import SwiftUI

/// „Code eingeben“ (Menü am Zuhause): Server und Code einer Einsatz-Einladung von Hand, falls die
/// Kamera nicht geht.
struct CodeEingabe: View {
    @Bindable var modell: HelferModell
    let fertig: () -> Void
    @State private var server = ""
    @State private var code = ""

    var body: some View {
        NavigationStack {
            Seite {
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                    Augenbraue(Anzeige.menueCode)
                    Text(Anzeige.codeText)
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(Farbe.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Eingabefeld(titel: Anzeige.server, text: $server, beispiel: "elw.example.org", kennung: "server")
                    .keyboardType(.URL)
                    .submitLabel(.next)
                Eingabefeld(
                    titel: Anzeige.code, text: $code, beispiel: "AB12CD34", mono: true, kennung: "code"
                )
                .submitLabel(.go)
                .onSubmit(uebernehmen)
                if let meldung = modell.meldung {
                    Hinweis(text: meldung)
                }
                Button(Anzeige.weiter, action: uebernehmen)
                    .buttonStyle(Hauptknopfstil())
                    .disabled(server.isEmpty || code.isEmpty)
                    .accessibilityIdentifier("weiter")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Anzeige.abbrechen, action: fertig)
                }
            }
        }
    }

    private func uebernehmen() {
        if modell.eingegeben(server: server, code: code) { fertig() }
    }
}

/// „Adresse eingeben“ auf der Seite „Heimat“: mit Org-Code wie der Org-QR (LLH-2530), ohne nur
/// die Adresse der Heimat, ohne Freischaltung.
struct AdresseEingabe: View {
    @Bindable var modell: HelferModell
    let fertig: () -> Void
    @State private var adresse = ""
    @State private var code = ""

    var body: some View {
        NavigationStack {
            Seite {
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                    Augenbraue(Anzeige.adresseEingeben)
                    Text(Anzeige.adresseText)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
                }
                Eingabefeld(
                    titel: Anzeige.adresse, text: $adresse, beispiel: "hub.example.org", kennung: "adresse"
                )
                .keyboardType(.URL)
                .submitLabel(.next)
                Eingabefeld(
                    titel: Anzeige.orgCode, text: $code, beispiel: "K7RM4QX2", mono: true, kennung: "org-code"
                )
                .submitLabel(.go)
                .onSubmit(uebernehmen)
                if let meldung = modell.meldung {
                    Hinweis(text: meldung)
                }
                Button(Anzeige.weiter, action: uebernehmen)
                    .buttonStyle(Hauptknopfstil())
                    .disabled(adresse.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("adresse-speichern")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Anzeige.abbrechen, action: fertig)
                }
            }
        }
    }

    private func uebernehmen() {
        if code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if modell.adresseEingegeben(adresse) { fertig() }
        } else if let link = modell.orgLinkEingegeben(adresse, code: code) {
            // Den Antrag zeigt die Seite „Heimat“ („Freischaltung wird beantragt …“, Meldung).
            fertig()
            Task { await modell.heimatGescannt(link) }
        }
    }
}

/// Eingabefeld im Design System: Augenbraue, eckige Fläche, feine Linie; abgewiesen mit
/// Linie in der Alarmfarbe.
struct Eingabefeld: View {
    let titel: String
    @Binding var text: String
    var beispiel = ""
    /// Code und Telefon: gleich breite Ziffern; ein Code in Großbuchstaben.
    var mono = false
    var kennung: String
    /// Großschreibung; ohne Angabe beim Code groß, sonst keine.
    var grossschreibung: TextInputAutocapitalization?
    var abgewiesen = false

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Augenbraue(titel)
            TextField(titel, text: $text, prompt: Text(beispiel))
                .schrift(mono ? Stil.wert : Stil.text, relativeTo: .body)
                .foregroundStyle(Farbe.text)
                .autocorrectionDisabled()
                .textInputAutocapitalization(grossschreibung ?? (mono ? .characters : .never))
                .accessibilityIdentifier(kennung)
                .padding(.horizontal, LifelineAbstand.abstandKomfortabelSm)
                .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel)
                .background(Farbe.flaeche, in: eckig)
                .overlay(
                    eckig.strokeBorder(
                        abgewiesen ? Farbe.alarm : Farbe.linieStark, lineWidth: abgewiesen ? 2 : 1))
        }
    }
}

/// Vier Ecken eines Suchers (QR-Code scannen).
struct Sucherecken: Shape {
    func path(in rect: CGRect) -> Path {
        let laenge = min(rect.width, rect.height) * 0.2
        var pfad = Path()
        let ecken: [(CGPoint, CGFloat, CGFloat)] = [
            (CGPoint(x: rect.minX, y: rect.minY), 1.0, 1.0),
            (CGPoint(x: rect.maxX, y: rect.minY), -1.0, 1.0),
            (CGPoint(x: rect.minX, y: rect.maxY), 1.0, -1.0),
            (CGPoint(x: rect.maxX, y: rect.maxY), -1.0, -1.0),
        ]
        for (ecke, x, y) in ecken {
            pfad.move(to: CGPoint(x: ecke.x + laenge * x, y: ecke.y))
            pfad.addLine(to: ecke)
            pfad.addLine(to: CGPoint(x: ecke.x, y: ecke.y + laenge * y))
        }
        return pfad
    }
}
