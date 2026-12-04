import HelferKern
import SwiftUI

/// Seite 3 „Profil“ (`Phase.profilBearbeiten`): „Wer bist du?“ mit Name, Qualifikationen (mit
/// Freischaltung aus dem Katalog der Organisation, sonst Freitext) und Telefon; das Profil bleibt
/// auf diesem Handy (`Profilablage`). Bei der Ersteinrichtung ist es Pflicht und hat kein Zurück.
struct ProfilSeite: View {
    @Bindable var modell: HelferModell
    let ersteinrichtung: Bool
    @State private var entwurf: Profilentwurf

    init(modell: HelferModell, ersteinrichtung: Bool) {
        _modell = Bindable(wrappedValue: modell)
        self.ersteinrichtung = ersteinrichtung
        _entwurf = State(initialValue: Profilentwurf(modell.profil))
    }

    var body: some View {
        VolleSeite {
            Zurueckzeile(titel: Anzeige.profil, zurueck: ersteinrichtung ? nil : { modell.zurueck() })
            Seitentitel(Anzeige.profilFrage)
            Profilfelder(entwurf: $entwurf, katalog: modell.katalog, abgewiesen: modell.profilfehler)
            Spacer(minLength: 0)
            if let meldung = modell.meldung {
                Hinweis(text: meldung)
            }
            Text(Anzeige.profilHinweis)
                .schrift(Stil.klein, relativeTo: .footnote)
                .foregroundStyle(Farbe.text2)
                .fixedSize(horizontal: false, vertical: true)
            Button {
                Task { await modell.speichereProfil(entwurf) }
            } label: {
                HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                    if modell.beschaeftigt { ProgressView().tint(Farbe.aufBedien) }
                    Text(Anzeige.speichern)
                }
            }
            .buttonStyle(Hauptknopfstil())
            .disabled(modell.beschaeftigt)
            .accessibilityIdentifier("speichern")
        }
    }
}

/// „Ändern“ am Profil im Blatt „Ich bin dabei“ und auf „Anmelden“: dieselben Felder als Blatt, ohne
/// die Seite zu wechseln.
struct ProfilBlatt: View {
    @Bindable var modell: HelferModell
    let fertig: () -> Void
    @State private var entwurf: Profilentwurf

    init(modell: HelferModell, fertig: @escaping () -> Void) {
        _modell = Bindable(wrappedValue: modell)
        self.fertig = fertig
        _entwurf = State(initialValue: Profilentwurf(modell.profil))
    }

    var body: some View {
        NavigationStack {
            Seite {
                Augenbraue(Anzeige.profil)
                Profilfelder(entwurf: $entwurf, katalog: modell.katalog, abgewiesen: modell.profilfehler)
                if let meldung = modell.meldung {
                    Hinweis(text: meldung)
                }
                Text(Anzeige.profilHinweis)
                    .schrift(Stil.klein, relativeTo: .footnote)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
                Button(Anzeige.speichern) {
                    Task {
                        if await modell.speichereProfil(entwurf) { fertig() }
                    }
                }
                .buttonStyle(Hauptknopfstil())
                .disabled(modell.beschaeftigt)
                .accessibilityIdentifier("profil-speichern")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Anzeige.abbrechen, action: fertig)
                }
            }
        }
    }
}

/// Die Felder des Profils: Name (Pflicht), Qualifikationen, Telefon (freiwillig) mit dem Satz, wofür
/// es da ist. `abgewiesen` markiert das Feld, das die letzte Prüfung abwies.
struct Profilfelder: View {
    @Binding var entwurf: Profilentwurf
    let katalog: [Qualifikation]
    var abgewiesen: Profilfeld?
    /// Im Blatt: Qualifikationen aus dem Katalog als eigenes Blatt statt als lange Liste.
    var kompakt = false

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelMd) {
            Eingabefeld(
                titel: Anzeige.name, text: $entwurf.name, beispiel: "Vor- und Nachname",
                kennung: "profil-name", grossschreibung: .words, abgewiesen: abgewiesen == .name
            )
            .textContentType(.name)
            Qualifikationsfeld(
                auswahl: $entwurf.qualifikationen, katalog: katalog,
                abgewiesen: abgewiesen == .qualifikationen, kompakt: kompakt)
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Eingabefeld(
                    titel: Anzeige.telefon, text: $entwurf.telefon, beispiel: "0151 2345678",
                    mono: true, kennung: "profil-telefon", abgewiesen: abgewiesen == .telefon
                )
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
                Text(Anzeige.telefonHinweis)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// Qualifikationen: mit Katalog eine Liste mit Suche und Häkchen (Mehrfachwahl), ohne Katalog
/// (noch nicht freigeschaltet) Freitext, durch Komma getrennt.
struct Qualifikationsfeld: View {
    @Binding var auswahl: [String]
    let katalog: [Qualifikation]
    var abgewiesen = false
    var kompakt = false
    @State private var freitext = ""
    @State private var waehlt = false

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Augenbraue(Anzeige.qualifikationen)
            if katalog.isEmpty {
                freitextfeld
            } else if kompakt {
                Button {
                    waehlt = true
                } label: {
                    HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                        Text(auswahl.isEmpty ? "Auswählen" : auswahl.joined(separator: " · "))
                            .schrift(Stil.text, relativeTo: .body)
                            .foregroundStyle(auswahl.isEmpty ? Farbe.gedaempft : Farbe.text)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right")
                            .foregroundStyle(Farbe.gedaempft)
                            .accessibilityHidden(true)
                    }
                    .padding(.horizontal, LifelineAbstand.abstandKomfortabelSm)
                    .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel)
                    .background(Farbe.flaeche, in: eckig)
                    .overlay(rahmen)
                    .contentShape(eckig)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Anzeige.qualifikationen)
                .accessibilityValue(auswahl.isEmpty ? "keine" : auswahl.joined(separator: ", "))
                .accessibilityIdentifier("qualifikationen-waehlen")
            } else {
                Qualifikationsliste(auswahl: $auswahl, katalog: katalog)
                    .overlay(rahmen)
            }
        }
        .sheet(isPresented: $waehlt) {
            NavigationStack {
                Seite {
                    Augenbraue(Anzeige.qualifikationen)
                    Qualifikationsliste(auswahl: $auswahl, katalog: katalog)
                        .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
                }
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Fertig") { waehlt = false }
                    }
                }
            }
            .presentationDetents([.medium, .large])
        }
    }

    private var rahmen: some View {
        eckig.strokeBorder(abgewiesen ? Farbe.alarm : Farbe.linieStark, lineWidth: abgewiesen ? 2 : 1)
    }

    private var freitextfeld: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            TextField(
                Anzeige.qualifikationen, text: $freitext,
                prompt: Text("Sanitätshelfer/in, Führerschein C1")
            )
            .schrift(Stil.text, relativeTo: .body)
            .foregroundStyle(Farbe.text)
            .autocorrectionDisabled()
            .accessibilityIdentifier("profil-qualifikationen")
            .padding(.horizontal, LifelineAbstand.abstandKomfortabelSm)
            .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel)
            .background(Farbe.flaeche, in: eckig)
            .overlay(rahmen)
            Text(Anzeige.qualifikationenKomma)
                .schrift(Stil.klein, relativeTo: .subheadline)
                .foregroundStyle(Farbe.text2)
        }
        .onAppear {
            if freitext.isEmpty { freitext = auswahl.joined(separator: ", ") }
        }
        .onChange(of: freitext) { _, neu in
            auswahl = neu.split(separator: ",")
                .map { $0.trimmingCharacters(in: .whitespaces) }
                .filter { !$0.isEmpty }
        }
    }
}

/// Liste der Qualifikationen mit Suche und Häkchen; was schon im Profil steht, aber nicht (mehr) im
/// Katalog, steht dabei und lässt sich abwählen.
struct Qualifikationsliste: View {
    @Binding var auswahl: [String]
    let katalog: [Qualifikation]
    @State private var suche = ""

    private var eintraege: [String] {
        var alle = katalog.map(\.label)
        for label in auswahl where !alle.contains(label) { alle.append(label) }
        let begriff = suche.trimmingCharacters(in: .whitespaces)
        guard !begriff.isEmpty else { return alle }
        return alle.filter { $0.localizedCaseInsensitiveContains(begriff) }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(Farbe.gedaempft)
                    .accessibilityHidden(true)
                TextField("Suchen", text: $suche)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("qualifikationen-suche")
            }
            .padding(.horizontal, LifelineAbstand.abstandKomfortabelSm)
            .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel + 4)
            Trennlinie()
            if eintraege.isEmpty {
                Text(Anzeige.keineQualifikation)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.gedaempft)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(LifelineAbstand.abstandKomfortabelMd)
            }
            ForEach(eintraege, id: \.self) { label in
                Haekchenzeile(
                    titel: label,
                    an: Binding(
                        get: { auswahl.contains(label) },
                        set: { an in
                            if an {
                                if !auswahl.contains(label) { auswahl.append(label) }
                            } else {
                                auswahl.removeAll { $0 == label }
                            }
                        }),
                    kennung: "qualifikation-\(label)")
                if label != eintraege.last { Trennlinie() }
            }
        }
        .background(Farbe.flaeche, in: eckig)
        .sensoryFeedback(.selection, trigger: auswahl)
    }
}

/// Zusammenfassung eines Profils: Name, Qualifikationen, Telefon.
struct Profilkarte: View {
    let profil: Profil

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Text(profil.name)
                .schrift(Stil.kartentitel, relativeTo: .headline)
                .foregroundStyle(Farbe.text)
            if !profil.qualifikationen.isEmpty {
                Text(profil.qualifikationen.joined(separator: " · "))
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let telefon = profil.telefon {
                Text(telefon)
                    .schrift(Stil.wert, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
            }
        }
        .karte()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("profil")
    }
}

/// Profil auf „Anmelden“ und im Blatt „Ich bin dabei“: das gespeicherte zum Lesen mit „Ändern“,
/// bei einem geteilten Gerät (oder noch ohne Profil) die Felder leer zur Eingabe.
struct Profilangaben: View {
    @Bindable var modell: HelferModell
    @State private var aendern = false

    var body: some View {
        Group {
            if modell.fragtProfil {
                Profilfelder(
                    entwurf: $modell.entwurf, katalog: modell.katalog,
                    abgewiesen: modell.profilfehler, kompakt: true)
            } else if let profil = modell.profil {
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                    HStack(alignment: .firstTextBaseline) {
                        Augenbraue(Anzeige.profil)
                        Spacer(minLength: LifelineAbstand.abstandKomfortabelSm)
                        Button(Anzeige.aendern) {
                            modell.meldung = nil
                            aendern = true
                        }
                        .schrift(Stil.kartentitel, relativeTo: .headline)
                        .foregroundStyle(Farbe.bedienText)
                        .accessibilityLabel("Profil ändern")
                        .accessibilityIdentifier("profil-aendern")
                    }
                    Profilkarte(profil: profil)
                }
            }
        }
        .sheet(isPresented: $aendern) {
            ProfilBlatt(modell: modell) { aendern = false }
        }
    }
}
