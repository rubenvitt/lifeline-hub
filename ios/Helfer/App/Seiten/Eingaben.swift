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
                    Augenbraue("Code eingeben")
                    Text("Server und Code stehen unter dem QR-Code der Einsatzleitung.")
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(Farbe.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Eingabefeld(titel: "Server", text: $server, beispiel: "elw.example.org", kennung: "server")
                    .keyboardType(.URL)
                    .submitLabel(.next)
                Eingabefeld(
                    titel: "Code", text: $code, beispiel: "AB12CD34", mono: true, kennung: "code"
                )
                .submitLabel(.go)
                .onSubmit(uebernehmen)
                if let meldung = modell.meldung {
                    Hinweis(text: meldung)
                }
                Button("Weiter", action: uebernehmen)
                    .buttonStyle(Hauptknopfstil())
                    .disabled(server.isEmpty || code.isEmpty)
                    .accessibilityIdentifier("weiter")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen", action: fertig)
                }
            }
        }
    }

    private func uebernehmen() {
        if modell.eingegeben(server: server, code: code) { fertig() }
    }
}

/// „Adresse eingeben“ auf der Seite „Heimat“: nur die Adresse der Heimat, ohne Freischaltung.
struct AdresseEingabe: View {
    @Bindable var modell: HelferModell
    let fertig: () -> Void
    @State private var adresse = ""

    var body: some View {
        NavigationStack {
            Seite {
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                    Augenbraue(Anzeige.adresseEingeben)
                    Text(
                        "Ohne den QR-Code deiner Organisation merkt sich die App nur die Adresse. Anmelden geht dann mit dem Einsatz-QR."
                    )
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
                }
                Eingabefeld(
                    titel: "Adresse", text: $adresse, beispiel: "hub.example.org", kennung: "adresse"
                )
                .keyboardType(.URL)
                .submitLabel(.done)
                .onSubmit(uebernehmen)
                if let meldung = modell.meldung {
                    Hinweis(text: meldung)
                }
                Button(Anzeige.speichern, action: uebernehmen)
                    .buttonStyle(Hauptknopfstil())
                    .disabled(adresse.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("adresse-speichern")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen", action: fertig)
                }
            }
        }
    }

    private func uebernehmen() {
        if modell.adresseEingegeben(adresse) { fertig() }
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
