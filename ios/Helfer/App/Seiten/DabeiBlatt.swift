import HelferKern
import SwiftUI

/// Blatt „Ich bin dabei“ (`Phase.dabei`) über dem Zuhause: Einsatz, Profil (bei einem geteilten
/// Gerät leer zur Eingabe), Ziel freiwillig, „Mich orten lassen“ und „Auch als Person orten“ nur,
/// wenn der Einsatz es erlaubt; mit Ortung braucht es ein Ziel. „Anmelden“ tritt über die Heimat
/// bei (`HelferModell.beitreten`).
struct DabeiBlatt: View {
    @Bindable var modell: HelferModell
    @State private var zielWaehlen = false

    var body: some View {
        Seite {
            kopf
            Profilangaben(modell: modell)
            ziel
            ortung
            if modell.zieleLaden {
                HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                    ProgressView()
                    Text("Ziele werden geladen …")
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                }
            } else if modell.dabeiZiele == nil {
                Button("Erneut laden") { Task { await modell.ladeDabeiZiele() } }
                    .buttonStyle(Nebenknopfstil())
                    .accessibilityIdentifier("ziele-laden")
            }
            if let meldung = modell.meldung {
                Hinweis(text: meldung)
            }
            Text(AnmeldenSeite.einwilligung(mitOrtung: mitOrtung))
                .schrift(Stil.klein, relativeTo: .footnote)
                .foregroundStyle(Farbe.text2)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("einwilligung")
            Button {
                Task { await modell.beitreten() }
            } label: {
                HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                    if modell.beschaeftigt { ProgressView().tint(Farbe.aufBedien) }
                    Text(Anzeige.anmelden)
                }
            }
            .buttonStyle(Hauptknopfstil())
            .disabled(!modell.kannBeitreten)
            .accessibilityIdentifier("anmelden")
        }
        .interactiveDismissDisabled(modell.beschaeftigt)
        .sheet(isPresented: $zielWaehlen) {
            zielblatt
                .presentationDetents([.medium, .large])
        }
    }

    // MARK: Kopf

    private var kopf: some View {
        HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Augenbraue(Anzeige.ichBinDabei)
                if let einsatz = modell.dabeiEinsatz {
                    Text(einsatz.keyword)
                        .schrift(Stil.titel, relativeTo: .title)
                        .foregroundStyle(Farbe.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let zeile = Self.zeile(einsatz) {
                        Text(zeile)
                            .schrift(Stil.klein, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.text2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            Spacer(minLength: 0)
            Button {
                modell.zurueck()
            } label: {
                Image(systemName: "xmark")
                    .font(.body.weight(.semibold))
            }
            .buttonStyle(Symbolknopfstil())
            .disabled(modell.beschaeftigt)
            .accessibilityLabel("Schließen")
            .accessibilityIdentifier("schliessen")
        }
    }

    /// „Ort · geführt von …“ unter dem Stichwort.
    static func zeile(_ einsatz: HeimatEinsatz) -> String? {
        let teile = [einsatz.location, Anzeige.gefuehrtVon(einsatz.ledBy)].compactMap { $0 }
            .filter { !$0.isEmpty }
        return teile.isEmpty ? nil : teile.joined(separator: " · ")
    }

    // MARK: Ziel

    private var mitOrtung: Bool {
        modell.michOrten && (modell.dabeiZiele?.ortungErlaubt ?? false)
    }

    @ViewBuilder
    private var ziel: some View {
        if let liste = modell.dabeiZiele, !liste.targets.isEmpty || mitOrtung {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Augenbraue(mitOrtung ? "Ziel" : "Ziel · freiwillig")
                Button {
                    zielWaehlen = true
                } label: {
                    HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                        Text(modell.gewaehltesZiel?.name ?? Anzeige.zielVonDerLeitung)
                            .schrift(Stil.text, relativeTo: .body)
                            .foregroundStyle(
                                modell.gewaehltesZiel == nil ? Farbe.gedaempft : Farbe.text)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right")
                            .foregroundStyle(Farbe.gedaempft)
                            .accessibilityHidden(true)
                    }
                    .padding(.horizontal, LifelineAbstand.abstandKomfortabelSm)
                    .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel)
                    .background(Farbe.flaeche, in: eckig)
                    .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
                    .contentShape(eckig)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Ziel")
                .accessibilityValue(modell.gewaehltesZiel?.name ?? Anzeige.zielVonDerLeitung)
                .accessibilityIdentifier("ziel-waehlen")
                if liste.targets.isEmpty {
                    Hinweis(
                        text: "Der Einsatz hat noch keine Einheiten oder Fahrzeuge. Bitte die Einsatzleitung fragen.",
                        symbol: "info.circle.fill", farbe: Farbe.bedienText, flaeche: Farbe.bedienFlaeche)
                } else if mitOrtung, modell.gewaehltesZiel == nil {
                    Text("Wer sich orten lässt, wählt ein Ziel.")
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.achtungText)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("ziel-noetig")
                }
            }
        }
    }

    private var zielblatt: some View {
        NavigationStack {
            Seite {
                Augenbraue("Ziel")
                if !mitOrtung {
                    Button {
                        modell.gewaehltesZiel = nil
                        zielWaehlen = false
                    } label: {
                        HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                            Text(Anzeige.zielVonDerLeitung)
                                .schrift(Stil.text, relativeTo: .body)
                                .foregroundStyle(Farbe.text)
                                .fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 0)
                            Image(
                                systemName: modell.gewaehltesZiel == nil
                                    ? "checkmark.square.fill" : "square"
                            )
                            .font(.title2)
                            .foregroundStyle(
                                modell.gewaehltesZiel == nil ? Farbe.bedien : Farbe.linieStark)
                            .accessibilityHidden(true)
                        }
                        .padding(LifelineAbstand.abstandKomfortabelSm)
                        .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel + 16)
                        .background(Farbe.flaeche, in: eckig)
                        .overlay(eckig.strokeBorder(Farbe.linie, lineWidth: 1))
                        .contentShape(eckig)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(modell.gewaehltesZiel == nil ? .isSelected : [])
                    .accessibilityIdentifier("ziel-leitung")
                }
                Zielauswahl(
                    optionen: modell.dabeiZiele?.targets ?? [],
                    gewaehlt: modell.gewaehltesZiel
                ) { option in
                    modell.gewaehltesZiel = option
                    zielWaehlen = false
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { zielWaehlen = false }
                }
            }
        }
    }

    // MARK: Ortung

    @ViewBuilder
    private var ortung: some View {
        if let liste = modell.dabeiZiele, liste.ortungErlaubt {
            VStack(spacing: 0) {
                Haekchenzeile(
                    titel: Anzeige.michOrten,
                    an: Binding(
                        get: { modell.michOrten },
                        set: { an in
                            modell.michOrten = an
                            if !an { modell.personOrten = false }
                        }),
                    kennung: "mich-orten")
                if liste.personErlaubt {
                    Trennlinie()
                    Haekchenzeile(
                        titel: Anzeige.auchAlsPerson, an: $modell.personOrten,
                        gesperrt: !modell.michOrten, kennung: "person-orten")
                }
            }
            .background(Farbe.flaeche, in: eckig)
            .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
            .sensoryFeedback(.selection, trigger: modell.michOrten)
        }
    }
}
