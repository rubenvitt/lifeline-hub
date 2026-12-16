import HelferKern
import SwiftUI

// Geführte Vorsichtung (LLH-2449, Entwurf E1–E10): eine Frage je Bildschirm mit „Ja“/„Nein“, eine
// Maßnahme mit „Erledigt, weiter“, am Ende die Flächen mit dem markierten Vorschlag. Was gilt,
// entscheidet der Kern (`Vorsichtungsgang`, `Vorsichtungseinstellung`); die Seiten zeigen nur an.

/// Der Teil von „Patient sichten“ (oder „Nachsichten“) unter der Nummer: Festlegen, Lagefragen,
/// Frage, Maßnahme oder die Flächen mit dem Vorschlag.
struct Vorsichtungsteil: View {
    @Bindable var sichtung: SichtungsModell
    let gewaehlt: (Sichtungskategorie) -> Void

    var body: some View {
        if sichtung.isFestlegen {
            Verfahrenwahl(sichtung: sichtung)
        } else if let v = sichtung.lagefragen {
            Lagefragenansicht(verfahren: v) { sichtung.lagefragenGeprueft() }
        } else if let gang = sichtung.gang {
            switch gang.stand {
            case .frage(let s):
                Fragenansicht(sichtung: sichtung, verfahren: gang.verfahren, schritt: s)
            case .massnahme(let s):
                Massnahmenansicht(sichtung: sichtung, verfahren: gang.verfahren, schritt: s)
            case .vorschlag(let v):
                Vorschlagszeile(verfahren: gang.verfahren, vorschlag: v)
                Kategorieflaechen(vorschlag: v.kategorie, gewaehlt: gewaehlt)
            }
        } else {
            if sichtung.vorsichtung.zeigtGefuehrt {
                Button {
                    sichtung.gefuehrt()
                } label: {
                    Label(gefuehrtText, systemImage: "list.bullet.clipboard")
                }
                .buttonStyle(Nebenknopfstil())
                .accessibilityIdentifier("gefuehrt")
            }
            Kategorieflaechen(gewaehlt: gewaehlt)
        }
    }

    /// „Geführt · PRIOR“, ohne gewähltes Verfahren nur „Geführt“.
    private var gefuehrtText: String {
        guard let v = sichtung.vorsichtung.verfahren else { return Anzeige.gefuehrt }
        return "\(Anzeige.gefuehrt) · \(v.name)"
    }
}

/// Kopf einer Frage: „PRIOR · B“ und die Abkürzung „Flächen“.
private struct Fragenkopf: View {
    let verfahren: Vorsichtungsverfahren
    let schritt: Vorsichtungsschritt
    let flaechen: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Augenbraue(schritt.zeichen.isEmpty ? verfahren.name : "\(verfahren.name) · \(schritt.zeichen)")
            Spacer(minLength: 0)
            Button(Anzeige.flaechen, action: flaechen)
                .buttonStyle(Textknopfstil())
                .accessibilityIdentifier("flaechen")
        }
    }
}

/// Eine Frage der Checkliste mit „Ja“ und „Nein“, groß genug für Handschuhe.
struct Fragenansicht: View {
    @Bindable var sichtung: SichtungsModell
    let verfahren: Vorsichtungsverfahren
    let schritt: Vorsichtungsschritt

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Fragenkopf(verfahren: verfahren, schritt: schritt) { sichtung.zuDenFlaechen() }
            Text(schritt.frage)
                .schrift(Stil.titel, relativeTo: .title)
                .foregroundStyle(Farbe.text)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("vorsichtung-frage")
            if !schritt.merkmale.isEmpty {
                Text(schritt.merkmale)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 8) {
                Antwortflaeche(text: Anzeige.ja, kennung: "antwort-ja") { sichtung.antworte(true) }
                Antwortflaeche(text: Anzeige.nein, kennung: "antwort-nein") { sichtung.antworte(false) }
            }
            .padding(.top, LifelineAbstand.abstandKomfortabelXs)
        }
    }
}

/// „Ja“ oder „Nein“: so hoch wie eine Fläche der Kategoriewahl.
private struct Antwortflaeche: View {
    let text: String
    let kennung: String
    let aktion: () -> Void

    var body: some View {
        Button(action: aktion) {
            Text(text)
                .schrift(Stil.titel, relativeTo: .title)
                .frame(maxWidth: .infinity, minHeight: 96)
                .foregroundStyle(Farbe.text)
                .background(Farbe.flaeche2, in: eckig)
                .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
                .contentShape(eckig)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(kennung)
    }
}

/// Maßnahme nach einem Ja (kritische Blutung, E3): sie endet nicht, „Erledigt, weiter“.
struct Massnahmenansicht: View {
    @Bindable var sichtung: SichtungsModell
    let verfahren: Vorsichtungsverfahren
    let schritt: Vorsichtungsschritt

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Fragenkopf(verfahren: verfahren, schritt: schritt) { sichtung.zuDenFlaechen() }
            Text(schritt.frage)
                .schrift(Stil.kartentitel, relativeTo: .headline)
                .foregroundStyle(Farbe.text2)
            Text(schritt.massnahme ?? "")
                .schrift(Stil.titel, relativeTo: .title)
                .foregroundStyle(Farbe.alarmText)
                .fixedSize(horizontal: false, vertical: true)
                .padding(LifelineAbstand.abstandKomfortabelSm)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Farbe.alarmFlaeche, in: eckig)
                .accessibilityIdentifier("vorsichtung-massnahme")
            Button(Anzeige.erledigtWeiter) { sichtung.massnahmeErledigt() }
                .buttonStyle(Hauptknopfstil())
                .accessibilityIdentifier("erledigt-weiter")
        }
    }
}

/// Lagefragen des Verfahrens, einmal je Sichtungslage vor dem ersten geführten Patienten (E4).
struct Lagefragenansicht: View {
    let verfahren: Vorsichtungsverfahren
    let weiter: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Augenbraue(verfahren.name)
            Text(Anzeige.lagePruefen)
                .schrift(Stil.titel, relativeTo: .title)
                .foregroundStyle(Farbe.text)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(verfahren.lage.enumerated()), id: \.offset) { i, text in
                    if i > 0 { Trennlinie() }
                    Text(text)
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(Farbe.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.vertical, LifelineAbstand.abstandKomfortabelXs)
                }
            }
            .karte()
            Button(Anzeige.weiter, action: weiter)
                .buttonStyle(Hauptknopfstil())
                .accessibilityIdentifier("lagefragen-weiter")
        }
    }
}

/// „Vorschlag nach PRIOR: B Atemstörung“ über den Flächen.
struct Vorschlagszeile: View {
    let verfahren: Vorsichtungsverfahren
    let vorschlag: Vorsichtungsvorschlag

    var body: some View {
        let grund = vorschlag.vorsichtung.grund
        let zeichen = verfahren.zeichen(grund)
        let text = verfahren.grundText(grund) ?? ""
        VStack(alignment: .leading, spacing: 2) {
            Text("\(Anzeige.vorschlagNach)\(verfahren.name): \(zeichen.isEmpty ? "" : zeichen + " ")\(text)")
                .schrift(Stil.kartentitel, relativeTo: .headline)
                .foregroundStyle(Farbe.text)
                .fixedSize(horizontal: false, vertical: true)
            if vorschlag.vorsichtung.blutungGestoppt {
                Text(Anzeige.blutungGestoppt)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("vorschlag")
    }
}

/// Wahl des Verfahrens: „Ohne“ und die eingebauten Verfahren mit ihrer Fassung (E1). Mit Vorgabe
/// der Organisation gesperrt (E7).
struct Verfahrenwahl: View {
    @Bindable var sichtung: SichtungsModell

    var body: some View {
        let e = sichtung.vorsichtung
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Augenbraue(Anzeige.verfahren)
            VStack(spacing: 0) {
                if !e.isGesperrt {
                    zeile(kennung: Vorsichtungseinstellung.ohne, name: Anzeige.ohneVerfahren, fassung: nil, an: e.eigenes == Vorsichtungseinstellung.ohne)
                    Trennlinie()
                }
                ForEach(Array(Vorsichtungsverfahren.alle.enumerated()), id: \.element.id) { i, v in
                    if i > 0 { Trennlinie() }
                    zeile(kennung: v.kennung, name: v.name, fassung: v.fassung, an: e.verfahren?.kennung == v.kennung)
                }
            }
            .karte()
            if e.isGesperrt {
                Label(Anzeige.vorgabeOrganisation, systemImage: "lock.fill")
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.gedaempft)
                    .accessibilityIdentifier("vorgabe-organisation")
            }
        }
    }

    private func zeile(kennung: String, name: String, fassung: String?, an: Bool) -> some View {
        Button {
            sichtung.waehleVerfahren(kennung)
        } label: {
            HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .schrift(Stil.kartentitel, relativeTo: .headline)
                        .foregroundStyle(Farbe.text)
                    if let fassung {
                        Text(fassung)
                            .schrift(Stil.klein, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.text2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
                if an { Image(systemName: "checkmark").foregroundStyle(Farbe.bedien) }
            }
            .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel + 4)
            .padding(.vertical, LifelineAbstand.abstandKomfortabelXs)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(sichtung.vorsichtung.isGesperrt)
        .accessibilityIdentifier("verfahren-\(kennung)")
        .accessibilityAddTraits(an ? .isSelected : [])
    }
}

/// Blatt „Vorsichtung“ aus dem Menü der Übersicht: Verfahren und „Immer geführt“.
struct VorsichtungBlatt: View {
    @Bindable var sichtung: SichtungsModell

    var body: some View {
        Seite {
            HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
                Seitentitel(Anzeige.vorsichtung)
                Spacer(minLength: 0)
                Button {
                    sichtung.isVorsichtungOffen = false
                } label: {
                    Image(systemName: "xmark").font(.body.weight(.semibold))
                }
                .buttonStyle(Symbolknopfstil())
                .accessibilityLabel(Anzeige.schliessen)
                .accessibilityIdentifier("vorsichtung-schliessen")
            }
            Verfahrenwahl(sichtung: sichtung)
            Toggle(
                isOn: Binding(
                    get: { sichtung.vorsichtung.immerGefuehrt },
                    set: { sichtung.setzeImmerGefuehrt($0) })
            ) {
                Text(Anzeige.immerGefuehrt)
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(Farbe.text)
            }
            .tint(Farbe.bedien)
            .disabled(sichtung.vorsichtung.verfahren == nil)
            .karte()
            .accessibilityIdentifier("immer-gefuehrt")
        }
        .presentationDetents([.large])
    }
}
