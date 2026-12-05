import HelferKern
import SwiftUI

// Sichtung am Handy (LLH-2445, Entwurf LLH-2443; Bildschirme im Canvas „Sichtung in der
// Helfer-App“): Karte auf Zuhause, „Patient sichten“ (PAT-Nummer, Kategorie, gespeichert),
// Übersicht, Patient mit Verlauf, „Sichtung beenden“ und „Als PDF teilen“. Was gilt, entscheidet
// `Sichtungslage` im Kern; die Seiten zeigen nur an. Die Seiten liegen in einer Vollbild-Hülle über
// jeder Phase der App (`SichtungHuelle`), auch vor der Einrichtung (E1).

/// Farben der Kategorien aus den Tokens (`sichtung*`); unverletzt und „nicht gesichtet“ neutral.
enum Sichtungsfarbe {
    static func flaeche(_ k: Sichtungskategorie?) -> Color {
        switch k {
        case .sk1: Color(LifelineFarbe.sichtungFlaecheSk1)
        case .sk2: Color(LifelineFarbe.sichtungFlaecheSk2)
        case .sk3: Color(LifelineFarbe.sichtungFlaecheSk3)
        case .sk4: Color(LifelineFarbe.sichtungFlaecheSk4)
        case .tot: Color(LifelineFarbe.sichtungFlaecheTot)
        case .unverletzt, nil: Farbe.flaeche2
        }
    }

    static func schrift(_ k: Sichtungskategorie?) -> Color {
        switch k {
        case .sk1: Color(LifelineFarbe.sichtungSchriftSk1)
        case .sk2: Color(LifelineFarbe.sichtungSchriftSk2)
        case .sk3: Color(LifelineFarbe.sichtungSchriftSk3)
        case .sk4: Color(LifelineFarbe.sichtungSchriftSk4)
        case .tot: Color(LifelineFarbe.sichtungSchriftTot)
        case .unverletzt, nil: Farbe.text
        }
    }
}

/// Uhrzeit „14:02“ in Ortszeit.
enum Uhrzeit {
    static func text(_ datum: Date) -> String {
        datum.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
    }
}

/// Kategorie als kleines Schild („SK I“).
struct Kategorieschild: View {
    let kategorie: Sichtungskategorie?

    var body: some View {
        Text(Anzeige.kategorie(kategorie))
            .schrift(Stil.augenbraue, relativeTo: .caption)
            .lineLimit(1)
            .padding(.horizontal, LifelineAbstand.abstandKomfortabelXs)
            .padding(.vertical, 3)
            .frame(minWidth: 52)
            .foregroundStyle(Sichtungsfarbe.schrift(kategorie))
            .background(Sichtungsfarbe.flaeche(kategorie), in: eckig)
            .overlay(eckig.strokeBorder(Color(LifelineFarbe.sichtungKante).opacity(0.25), lineWidth: 1))
    }
}

/// Zähler je Kategorie in zwei Reihen zu drei.
struct Zaehlerraster: View {
    let zaehler: Sichtungszaehler

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), spacing: 6) {
            ForEach(Sichtungskategorie.allCases, id: \.self) { k in
                VStack(spacing: 0) {
                    Text("\(zaehler[k])")
                        .schrift(Stil.titel, relativeTo: .title)
                        .monospacedDigit()
                    Text(Anzeige.kategorie(k))
                        .schrift(Stil.augenbraue, relativeTo: .caption)
                }
                .frame(maxWidth: .infinity, minHeight: 64)
                .foregroundStyle(Sichtungsfarbe.schrift(k))
                .background(Sichtungsfarbe.flaeche(k), in: eckig)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("zaehler-\(k.rawValue)")
            }
        }
    }
}

/// „nur auf diesem Handy“ mit Schloss.
struct NurAufDiesemHandy: View {
    var body: some View {
        Label(Anzeige.nurAufDiesemHandy, systemImage: "lock.fill")
            .schrift(Stil.klein, relativeTo: .subheadline)
            .foregroundStyle(Farbe.gedaempft)
    }
}

/// Karte „Sichtung“ auf Zuhause: Zähler, Beginn, „nur auf diesem Handy“; ein Tipp öffnet die
/// Übersicht. Ohne Patienten nur der Knopf „Patient sichten“.
struct Sichtungskarte: View {
    @Bindable var sichtung: SichtungsModell

    var body: some View {
        if let lage = sichtung.lage, !lage.patienten.isEmpty {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                Button {
                    sichtung.oeffnen()
                } label: {
                    VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                        HStack(alignment: .firstTextBaseline) {
                            Augenbraue(Anzeige.sichtung)
                            Spacer(minLength: 0)
                            Text("seit \(Uhrzeit.text(lage.begonnen))")
                                .schrift(Stil.wert, relativeTo: .subheadline)
                                .foregroundStyle(Farbe.gedaempft)
                            Image(systemName: "chevron.right")
                                .foregroundStyle(Farbe.gedaempft)
                        }
                        Zaehlerraster(zaehler: lage.zaehler)
                        NurAufDiesemHandy()
                    }
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("sichtung-karte")
                Button(Anzeige.patientSichten) { sichtung.sichtenStarten() }
                    .buttonStyle(Hauptknopfstil(rolle: .alarm))
                    .accessibilityIdentifier("patient-sichten")
            }
            .karte()
        } else {
            Button {
                sichtung.sichtenStarten()
            } label: {
                Label(Anzeige.patientSichten, systemImage: "cross.case")
            }
            .buttonStyle(Nebenknopfstil())
            .accessibilityIdentifier("patient-sichten")
        }
    }
}

/// Vollbild-Hülle der Sichtung: Übersicht (mit Patient) oder „Patient sichten“.
struct SichtungHuelle: View {
    @Bindable var sichtung: SichtungsModell
    /// Kamera an; im Testzustand ohne (keine Rückfrage, kein Bild der Kamera).
    var kamera = true

    var body: some View {
        Group {
            switch sichtung.ansicht {
            case .sichten:
                SichtenSeite(sichtung: sichtung, kamera: kamera)
                    .transition(.move(edge: .bottom))
            case .uebersicht, nil:
                SichtungUebersicht(sichtung: sichtung)
                    .transition(.opacity)
            }
        }
        .animation(.smooth(duration: 0.3), value: sichtung.ansicht)
        .tint(Farbe.bedien)
    }
}

// MARK: Übersicht

struct SichtungUebersicht: View {
    @Bindable var sichtung: SichtungsModell
    /// Erzeugtes PDF für das Teilen-Blatt (E7); gelöscht, wenn das Blatt schließt.
    @State private var pdf: URL?

    var body: some View {
        NavigationStack(path: $sichtung.pfad) {
            Seite {
                kopf
                if let lage = sichtung.lage {
                    Zaehlerraster(zaehler: lage.zaehler)
                    NurAufDiesemHandy()
                    if let meldung = sichtung.meldung { Hinweis(text: meldung) }
                    Button(Anzeige.patientSichten) { sichtung.sichtenStarten() }
                        .buttonStyle(Hauptknopfstil(rolle: .alarm))
                        .accessibilityIdentifier("patient-sichten")
                    liste(lage)
                    Text(Anzeige.fristHinweis)
                        .schrift(Stil.klein, relativeTo: .footnote)
                        .foregroundStyle(Farbe.gedaempft)
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: String.self) { id in
                PatientSeite(sichtung: sichtung, clientId: id)
            }
        }
        .sheet(
            isPresented: Binding(get: { pdf != nil }, set: { if !$0 { pdf = nil } }),
            onDismiss: { Sichtungspdf.aufraeumen() }
        ) {
            if let pdf { Teilenblatt(datei: pdf).presentationDetents([.medium, .large]) }
        }
        .alert(Anzeige.beendenFrage, isPresented: $sichtung.beendenFragen) {
            Button(Anzeige.loeschen, role: .destructive) { sichtung.beenden() }
                .accessibilityIdentifier("beenden-loeschen")
            Button(Anzeige.abbrechen, role: .cancel) {}
        } message: {
            Text(Anzeige.beendenText)
        }
    }

    private func teilen() {
        guard let lage = sichtung.lage else { return }
        do {
            pdf = try Sichtungspdf.datei(lage.bericht(jetzt: sichtung.jetzt()))
        } catch {
            sichtung.meldung = Anzeige.sichtungNichtGespeichert
        }
    }

    private var kopf: some View {
        HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Button {
                sichtung.schliessen()
            } label: {
                Image(systemName: "xmark").font(.body.weight(.semibold))
            }
            .buttonStyle(Symbolknopfstil())
            .accessibilityLabel(Anzeige.schliessen)
            .accessibilityIdentifier("sichtung-schliessen")
            VStack(alignment: .leading, spacing: 2) {
                Seitentitel(Anzeige.sichtung)
                if let lage = sichtung.lage {
                    Text("\(Anzeige.patientenAnzahl(lage.patienten.count)) · seit \(Uhrzeit.text(lage.begonnen))")
                        .schrift(Stil.wert, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .accessibilityIdentifier("sichtung-stand")
                }
            }
            Spacer(minLength: 0)
            Menu {
                if sichtung.hatPatienten {
                    Button {
                        teilen()
                    } label: {
                        Label(Anzeige.alsPdfTeilen, systemImage: "square.and.arrow.up")
                    }
                    .accessibilityIdentifier("als-pdf-teilen")
                }
                Button(role: .destructive) {
                    sichtung.beendenFragen = true
                } label: {
                    Label(Anzeige.sichtungBeenden, systemImage: "trash")
                }
                .accessibilityIdentifier("sichtung-beenden")
            } label: {
                Menuesymbol()
            }
            .accessibilityLabel(Anzeige.menue)
            .accessibilityIdentifier("sichtung-menue")
        }
    }

    @ViewBuilder
    private func liste(_ lage: Sichtungslage) -> some View {
        if lage.patienten.isEmpty {
            Text(Anzeige.keinePatienten)
                .schrift(Stil.text, relativeTo: .body)
                .foregroundStyle(Farbe.gedaempft)
        } else {
            VStack(spacing: 0) {
                ForEach(Array(lage.liste.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Trennlinie() }
                    NavigationLink(value: p.clientId) {
                        Patientenzeile(patient: p)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("patient-\(p.nummer)")
                }
            }
            .karte()
        }
    }
}

struct Patientenzeile: View {
    let patient: Sichtungspatient

    var body: some View {
        HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
            Kategorieschild(kategorie: patient.kategorie)
            VStack(alignment: .leading, spacing: 0) {
                Text(patient.nummer)
                    .schrift(Stil.wert, relativeTo: .body)
                    .foregroundStyle(Farbe.text)
                if patient.isNachgesichtet {
                    Text(Anzeige.nachgesichtet)
                        .schrift(Stil.klein, relativeTo: .footnote)
                        .foregroundStyle(Farbe.gedaempft)
                }
            }
            Spacer(minLength: 0)
            Text(Uhrzeit.text(patient.geaendert))
                .schrift(Stil.wert, relativeTo: .subheadline)
                .foregroundStyle(Farbe.gedaempft)
            Image(systemName: "chevron.right").foregroundStyle(Farbe.gedaempft)
        }
        .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel + 4)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

// MARK: Patient sichten

/// „Patient sichten“: PAT-Nummer (Scanner, Eingabe, „Ohne Tasche“) → Kategorie → gespeichert; nach
/// dem Speichern ist der Scanner sofort für den nächsten Patienten offen (E2).
struct SichtenSeite: View {
    @Bindable var sichtung: SichtungsModell
    var kamera = true
    @State private var eingabe = ""
    @State private var notiz = ""
    @FocusState private var notizFokus: Bool

    var body: some View {
        Seite {
            HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                if case .kategorie = sichtung.schritt {
                    Button {
                        sichtung.schritt = .nummer
                    } label: {
                        Image(systemName: "chevron.left").font(.body.weight(.semibold))
                    }
                    .buttonStyle(Symbolknopfstil())
                    .accessibilityLabel(Anzeige.zurueck)
                    .accessibilityIdentifier("zurueck")
                }
                Seitentitel(Anzeige.patientSichten)
                Spacer(minLength: 0)
                Button(Anzeige.fertig) {
                    sichereNotiz()
                    sichtung.sichtenFertig()
                }
                .buttonStyle(Textknopfstil())
                .accessibilityIdentifier("sichten-fertig")
            }
            if let meldung = sichtung.meldung { Hinweis(text: meldung) }
            switch sichtung.schritt {
            case .nummer:
                nummerwahl
            case .kategorie(let nummer):
                kategoriewahl(nummer)
            case .gespeichert(let id):
                gespeichert(id)
                nummerwahl
            }
        }
        .onChange(of: sichtung.schritt) { alt, neu in
            if case .gespeichert(let id) = alt { sichtung.notiz(id, notiz) }
            if case .gespeichert(let id) = neu { notiz = sichtung.lage?.patient(clientId: id)?.notiz ?? "" }
            eingabe = ""
        }
        // Haptik beim Speichern eines Patienten.
        .sensoryFeedback(.success, trigger: sichtung.lage?.patienten.count)
    }

    // Scanner, Eingabe und „Ohne Tasche“.
    @ViewBuilder
    private var nummerwahl: some View {
        Group {
            if kamera {
                ScannerSeite(
                    gefunden: { sichtung.nummer($0) }, abbrechen: { sichtung.sichtenFertig() },
                    hinweis: Anzeige.patNummerHinweis, symbologien: .taschen, mitSchliessen: false)
            } else {
                Color.black.overlay {
                    Image(systemName: "barcode.viewfinder")
                        .font(.system(size: 56))
                        .foregroundStyle(.white.opacity(0.6))
                }
            }
        }
        .id(sichtung.scanRunde)
        .frame(height: 220)
        .clipShape(eckig)
        .accessibilityIdentifier("scanner")
        HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
            TextField(Anzeige.patNummer, text: $eingabe)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .keyboardType(.asciiCapable)
                .submitLabel(.next)
                .onSubmit { weiter() }
                .schrift(Stil.wert, relativeTo: .body)
                .padding(.horizontal, LifelineAbstand.abstandKomfortabelSm)
                .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel + 4)
                .background(Farbe.flaeche, in: eckig)
                .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
                .accessibilityIdentifier("pat-nummer")
            Button(Anzeige.weiter) { weiter() }
                .buttonStyle(Hauptknopfstil())
                .frame(maxWidth: 120)
                .disabled(eingabe.trimmingCharacters(in: .whitespaces).isEmpty)
                .accessibilityIdentifier("nummer-weiter")
        }
        Button {
            sichtung.ohneTasche()
        } label: {
            HStack {
                Text(Anzeige.ohneTasche)
                Spacer(minLength: 0)
                Text(sichtung.naechsteVorlaeufigeNummer)
                    .schrift(Stil.wert, relativeTo: .body)
                    .foregroundStyle(Farbe.gedaempft)
            }
        }
        .buttonStyle(Nebenknopfstil())
        .accessibilityIdentifier("ohne-tasche")
        Label(Anzeige.standortMit, systemImage: "location")
            .schrift(Stil.klein, relativeTo: .footnote)
            .foregroundStyle(Farbe.gedaempft)
    }

    private func weiter() {
        let text = eingabe
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        sichtung.nummer(text)
    }

    // Kategoriewahl: ein Tipp speichert.
    @ViewBuilder
    private func kategoriewahl(_ nummer: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Augenbraue(nummer == nil ? Anzeige.ohneTasche : Anzeige.patNummer)
            Text(nummer ?? sichtung.naechsteVorlaeufigeNummer)
                .schrift(Stil.zustand, relativeTo: .largeTitle)
                .monospacedDigit()
                .foregroundStyle(Farbe.text)
                .accessibilityIdentifier("sichten-nummer")
        }
        Kategorieflaechen { sichtung.erfasse($0) }
        Button(Anzeige.nichtGesichtet) { sichtung.erfasse(nil) }
            .buttonStyle(Textknopfstil(farbe: Farbe.gedaempft))
            .frame(maxWidth: .infinity)
            .accessibilityIdentifier("nicht-gesichtet")
    }

    // Quittung des letzten Patienten mit Notiz.
    @ViewBuilder
    private func gespeichert(_ id: String) -> some View {
        if let p = sichtung.lage?.patient(clientId: id) {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Farbe.normalText)
                    Text(p.nummer).schrift(Stil.wert, relativeTo: .body).foregroundStyle(Farbe.text)
                    Kategorieschild(kategorie: p.kategorie)
                    Spacer(minLength: 0)
                    Text(Anzeige.gespeichert)
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.normalText)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("gespeichert")
                TextField(Anzeige.notizZu + p.nummer, text: $notiz, axis: .vertical)
                    .lineLimit(1...3)
                    .focused($notizFokus)
                    .submitLabel(.done)
                    .onSubmit { sichereNotiz() }
                    .onChange(of: notizFokus) { _, fokus in if !fokus { sichereNotiz() } }
                    .padding(LifelineAbstand.abstandKomfortabelSm)
                    .background(Farbe.flaeche, in: eckig)
                    .overlay(eckig.strokeBorder(Farbe.linie, lineWidth: 1))
                    .accessibilityIdentifier("notiz")
            }
            .karte()
        }
    }

    /// Notiz des zuletzt gespeicherten Patienten sichern (Fokus weg, Fertig).
    private func sichereNotiz() {
        guard case .gespeichert(let id) = sichtung.schritt else { return }
        sichtung.notiz(id, notiz)
    }
}

/// Die sechs Flächen SK I–IV, tot, unverletzt (E3), zwei Spalten, groß genug für Handschuhe.
struct Kategorieflaechen: View {
    let gewaehlt: (Sichtungskategorie) -> Void

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
            ForEach(Sichtungskategorie.allCases, id: \.self) { k in
                Button {
                    gewaehlt(k)
                } label: {
                    VStack(spacing: 2) {
                        Text(Anzeige.kategorie(k)).schrift(Stil.titel, relativeTo: .title)
                        Text(Anzeige.kategorieText(k)).schrift(Stil.klein, relativeTo: .subheadline)
                    }
                    .frame(maxWidth: .infinity, minHeight: 96)
                    .foregroundStyle(Sichtungsfarbe.schrift(k))
                    .background(Sichtungsfarbe.flaeche(k), in: eckig)
                    .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: k == .unverletzt ? 1 : 0))
                    .contentShape(eckig)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("kategorie-\(k.rawValue)")
            }
        }
    }
}

// MARK: Patient

/// Patient: Nummer, Kategorie, „Nachsichten“, Verlauf, Notiz, Fundort, gesichtet von.
struct PatientSeite: View {
    @Bindable var sichtung: SichtungsModell
    let clientId: String
    @State private var notiz = ""
    @FocusState private var notizFokus: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Seite {
            Zurueckzeile(titel: Anzeige.sichtung) {
                speichere()
                dismiss()
            }
            if let p = sichtung.lage?.patient(clientId: clientId) {
                inhalt(p)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { notiz = sichtung.lage?.patient(clientId: clientId)?.notiz ?? "" }
        .onDisappear { speichere() }
        .sheet(
            isPresented: Binding(
                get: { sichtung.nachsichtenFuer == clientId },
                set: { if !$0 { sichtung.nachsichtenFuer = nil } })
        ) {
            Seite {
                Zurueckzeile(titel: Anzeige.nachsichten) { sichtung.nachsichtenFuer = nil }
                Kategorieflaechen { sichtung.nachsichten(clientId, $0) }
            }
            .presentationDetents([.large])
        }
    }

    @ViewBuilder
    private func inhalt(_ p: Sichtungspatient) -> some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 2) {
                Augenbraue(p.art == .pat ? Anzeige.patNummer : Anzeige.ohneTasche)
                Text(p.nummer)
                    .schrift(Stil.zustand, relativeTo: .largeTitle)
                    .monospacedDigit()
                    .foregroundStyle(Farbe.text)
                    .accessibilityIdentifier("patient-nummer")
            }
            Spacer(minLength: 0)
            Kategorieschild(kategorie: p.kategorie).scaleEffect(1.3)
        }
        if let meldung = sichtung.meldung { Hinweis(text: meldung) }
        Button(Anzeige.nachsichten) { sichtung.nachsichtenFuer = clientId }
            .buttonStyle(Hauptknopfstil())
            .accessibilityIdentifier("nachsichten")
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Augenbraue(Anzeige.verlauf)
            VStack(spacing: 0) {
                ForEach(Array(p.verlauf.enumerated()), id: \.element.id) { i, s in
                    if i > 0 { Trennlinie() }
                    HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                        Text(Uhrzeit.text(s.zeitpunkt))
                            .schrift(Stil.wert, relativeTo: .body)
                            .foregroundStyle(Farbe.gedaempft)
                        Kategorieschild(kategorie: s.kategorie)
                        Spacer(minLength: 0)
                        Text(i == p.verlauf.count - 1 ? Anzeige.erstsichtung : Anzeige.nachgesichtet)
                            .schrift(Stil.klein, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.gedaempft)
                    }
                    .frame(minHeight: 44)
                    .accessibilityElement(children: .combine)
                }
            }
            .karte()
            .accessibilityIdentifier("verlauf")
        }
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Augenbraue(Anzeige.notiz)
            TextField(Anzeige.notiz, text: $notiz, axis: .vertical)
                .lineLimit(1...4)
                .focused($notizFokus)
                .onChange(of: notizFokus) { _, fokus in if !fokus { speichere() } }
                .padding(LifelineAbstand.abstandKomfortabelSm)
                .background(Farbe.flaeche, in: eckig)
                .overlay(eckig.strokeBorder(Farbe.linie, lineWidth: 1))
                .accessibilityIdentifier("patient-notiz")
        }
        VStack(alignment: .leading, spacing: 0) {
            Wertzeile(bezeichnung: Anzeige.fundort, wert: fundort(p.fundort), symbol: "mappin.and.ellipse")
            if let von = p.gesichtetVon {
                Trennlinie().padding(.vertical, LifelineAbstand.abstandKomfortabelXs)
                Text("\(Anzeige.gesichtetVon)\(von) · \(Uhrzeit.text(p.erfasst))")
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.gedaempft)
            }
        }
        .karte()
    }

    private func fundort(_ f: Fundort?) -> String {
        guard let f else { return Anzeige.ohneFundort }
        let lage = String(format: "%.4f · %.4f", f.lat, f.lon)
        guard let g = f.genauigkeitM else { return lage }
        return "\(lage)  ± \(Int(g)) m"
    }

    private func speichere() {
        sichtung.notiz(clientId, notiz)
    }
}
