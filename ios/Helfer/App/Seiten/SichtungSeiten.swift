import HelferKern
import SwiftUI

// Sichtung am Handy (LLH-2445, Entwurf LLH-2443; Bildschirme im Canvas „Sichtung in der
// Helfer-App“): Karte auf Zuhause, „Patient sichten“ (PAT-Nummer, Kategorie, gespeichert),
// Übersicht, Patient mit Verlauf, „Sichtung beenden“, „Als PDF teilen“ und „An Hub senden“
// (LLH-2447: Knopf unter dem Zähler, danach das Band, Liste der Ziele). Was gilt, entscheidet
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

/// Uhrzeit „14:02“ in Ortszeit, immer 24 Stunden (`Anzeige.uhrzeit`).
enum Uhrzeit {
    static func text(_ datum: Date) -> String {
        Anzeige.uhrzeit(datum)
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
                        // Mit einer Verbindung zum Hub liegt die Sichtung nicht mehr nur hier.
                        if lage.verbindung == nil { NurAufDiesemHandy() }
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
                    hub(lage)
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
            .sheet(isPresented: $sichtung.isSendenOffen, onDismiss: { sichtung.sendenSchliessen() }) {
                SendenBlatt(sichtung: sichtung)
            }
            .sheet(isPresented: $sichtung.isVorsichtungOffen) {
                VorsichtungBlatt(sichtung: sichtung)
            }
        }
        // Stand vom Hub (LLH-2451): beim Öffnen und jede Minute, solange die Übersicht offen ist.
        .task { await sichtung.holeStandSolangeOffen() }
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
            Text(beendenText)
        }
        .alert(
            Anzeige.nichtMehrSendenFrage(sichtung.lage?.verbindung?.stichwort ?? ""),
            isPresented: $sichtung.nichtMehrSendenFragen
        ) {
            Button(Anzeige.nichtMehrSenden, role: .destructive) { sichtung.nichtMehrSenden() }
                .accessibilityIdentifier("nicht-mehr-senden-ja")
            Button(Anzeige.abbrechen, role: .cancel) {}
        } message: {
            Text(Anzeige.nichtMehrSendenText)
        }
    }

    /// Mit offenen Patienten einer Verbindung steht vorn, wie viele der Hub noch nicht hat.
    private var beendenText: String {
        let offen = sichtung.lage?.offene.count ?? 0
        return offen > 0 ? Anzeige.nochNichtBeimHubSatz(offen) + " " + Anzeige.beendenText : Anzeige.beendenText
    }

    /// Unter dem Zähler: ohne Verbindung „nur auf diesem Handy“ und „An Hub senden“, mit ihr das
    /// Band; nach der ersten Antwort die Rückmeldung der Übergabe.
    @ViewBuilder
    private func hub(_ lage: Sichtungslage) -> some View {
        if let v = lage.verbindung, let text = Anzeige.band(lage.band, stichwort: v.stichwort) {
            Hubbandansicht(band: lage.band, titel: text.titel, text: text.text, abgeholt: lage.hubAbgeholt)
            if case .geloest = lage.band {
                Button(Anzeige.erneutSenden) { sichtung.anHubSenden() }
                    .buttonStyle(Nebenknopfstil())
                    .accessibilityIdentifier("erneut-senden")
            }
        } else {
            NurAufDiesemHandy()
            Button {
                sichtung.anHubSenden()
            } label: {
                Label(Anzeige.anHubSenden, systemImage: "paperplane")
            }
            .buttonStyle(Nebenknopfstil())
            .accessibilityIdentifier("an-hub-senden")
        }
        if let e = sichtung.uebergabe {
            Uebergabe(ergebnis: e)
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
                    Text("\(Anzeige.patientenAnzahl(lage.gezaehltePatienten)) · seit \(Uhrzeit.text(lage.begonnen))")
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
                Button {
                    sichtung.isVorsichtungOffen = true
                } label: {
                    Label(Anzeige.vorsichtung, systemImage: "list.bullet.clipboard")
                }
                .accessibilityIdentifier("vorsichtung")
                if sichtung.isVerbunden {
                    Button {
                        sichtung.nichtMehrSendenFragen = true
                    } label: {
                        Label(Anzeige.nichtMehrSenden, systemImage: "paperplane.circle")
                    }
                    .accessibilityIdentifier("nicht-mehr-senden")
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
                        Patientenzeile(patient: p, zustellung: lage.zustellung(p))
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
    /// Stand beim Hub (LLH-2447); ohne Verbindung `.keine`.
    var zustellung: Zustellung = .keine

    /// Marken unter der Nummer: nachgesichtet, Kategorie aus dem Hub, storniert oder Verbleib
    /// (LLH-2451).
    private var marken: [String] {
        var m: [String] = []
        if patient.isNachgesichtet { m.append(Anzeige.nachgesichtet) }
        if patient.isKategorieVomHub { m.append(Anzeige.hub) }
        if patient.isStorniert {
            m.append(Anzeige.storniert)
        } else if let v = patient.verbleib {
            m.append(Anzeige.verbleib(v))
        }
        return m
    }

    var body: some View {
        HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
            Kategorieschild(kategorie: patient.geltendeKategorie)
            VStack(alignment: .leading, spacing: 0) {
                Text(patient.nummer)
                    .schrift(Stil.wert, relativeTo: .body)
                    .strikethrough(patient.isStorniert)
                    .foregroundStyle(patient.isStorniert ? Farbe.gedaempft : Farbe.text)
                if !marken.isEmpty {
                    Text(marken.joined(separator: " · "))
                        .schrift(Stil.klein, relativeTo: .footnote)
                        .foregroundStyle(Farbe.gedaempft)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 0) {
                // Gilt die Sichtung des Hubs, deren Uhrzeit (LLH-2451).
                Text(Uhrzeit.text(patient.isKategorieVomHub ? (patient.hubstand?.gesichtet ?? patient.geaendert) : patient.geaendert))
                    .schrift(Stil.wert, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.gedaempft)
                if let text = Anzeige.zustellung(zustellung) {
                    Text(text)
                        .schrift(Stil.klein, relativeTo: .footnote)
                        .foregroundStyle(zustellung == .nichtZugestellt ? Farbe.alarmText : Farbe.gedaempft)
                        .lineLimit(1)
                }
            }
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
                        sichtung.sichtenZurueck()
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
        Vorsichtungsteil(sichtung: sichtung) { sichtung.erfasse($0) }
        if sichtung.zeigtFlaechen {
            Button(Anzeige.nichtGesichtet) { sichtung.erfasse(nil) }
                .buttonStyle(Textknopfstil(farbe: Farbe.gedaempft))
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("nicht-gesichtet")
        }
    }

    // Quittung des letzten Patienten mit Notiz.
    @ViewBuilder
    private func gespeichert(_ id: String) -> some View {
        if let p = sichtung.lage?.patient(clientId: id) {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Farbe.normalText)
                    Text(p.nummer).schrift(Stil.wert, relativeTo: .body).foregroundStyle(Farbe.text)
                    Kategorieschild(kategorie: p.geltendeKategorie)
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

/// Die sechs Flächen SK I–IV, tot, unverletzt (E3), zwei Spalten, groß genug für Handschuhe. Der
/// Vorschlag der geführten Vorsichtung trägt eine starke Kante und das Wort „Vorschlag“ (LLH-2449);
/// die übrigen bleiben bedienbar.
struct Kategorieflaechen: View {
    var vorschlag: Sichtungskategorie? = nil
    let gewaehlt: (Sichtungskategorie) -> Void

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
            ForEach(Sichtungskategorie.allCases, id: \.self) { k in
                Button {
                    gewaehlt(k)
                } label: {
                    VStack(spacing: 2) {
                        if k == vorschlag {
                            Text(Anzeige.vorschlag).schrift(Stil.augenbraue, relativeTo: .caption)
                        }
                        Text(Anzeige.kategorie(k)).schrift(Stil.titel, relativeTo: .title)
                        Text(Anzeige.kategorieText(k)).schrift(Stil.klein, relativeTo: .subheadline)
                    }
                    .frame(maxWidth: .infinity, minHeight: 96)
                    .foregroundStyle(Sichtungsfarbe.schrift(k))
                    .background(Sichtungsfarbe.flaeche(k), in: eckig)
                    .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: k == .unverletzt ? 1 : 0))
                    .overlay(eckig.strokeBorder(Farbe.text, lineWidth: k == vorschlag ? 4 : 0))
                    .contentShape(eckig)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("kategorie-\(k.rawValue)")
                .accessibilityAddTraits(k == vorschlag ? .isSelected : [])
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
                Zurueckzeile(titel: Anzeige.nachsichten) {
                    if !sichtung.vorsichtungZurueck() { sichtung.nachsichtenFuer = nil }
                }
                // „Immer geführt“ gilt nur für die erste Sichtung; hier führt der Knopf (E6).
                Vorsichtungsteil(sichtung: sichtung) { sichtung.nachsichten(clientId, $0) }
            }
            .presentationDetents([.large])
            .onAppear { sichtung.zuDenFlaechen() }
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
            Kategorieschild(kategorie: p.geltendeKategorie).scaleEffect(1.3)
        }
        if let meldung = sichtung.meldung { Hinweis(text: meldung) }
        // Storniert oder nicht mehr vor Ort nimmt der Hub keine Sichtung an (LLH-2451, R3/R4).
        if p.isStorniert || !p.nimmtSichtung {
            Hinweis(text: hubmarke(p))
                .accessibilityIdentifier("hub-nimmt-nicht")
        } else {
            Button(Anzeige.nachsichten) { sichtung.nachsichtenFuer = clientId }
                .buttonStyle(Hauptknopfstil())
                .accessibilityIdentifier("nachsichten")
        }
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Augenbraue(Anzeige.verlauf)
            VStack(spacing: 0) {
                // Die jüngere Sichtung aus dem Hub steht oben, als „im Hub“ (R1).
                if p.isKategorieVomHub, let h = p.hubstand {
                    HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                        Text(h.gesichtet.map(Uhrzeit.text) ?? "")
                            .schrift(Stil.wert, relativeTo: .body)
                            .foregroundStyle(Farbe.gedaempft)
                        Kategorieschild(kategorie: h.kategorie)
                        Spacer(minLength: 0)
                        Text(Anzeige.imHub)
                            .schrift(Stil.klein, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.gedaempft)
                    }
                    .frame(minHeight: 44)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("verlauf-hub")
                    Trennlinie()
                }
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

    /// „Storniert“ oder der Verbleib laut Hub, dann der Satz dazu.
    private func hubmarke(_ p: Sichtungspatient) -> String {
        let marke = p.isStorniert ? Anzeige.storniert : p.verbleib.map(Anzeige.verbleib) ?? ""
        let gross = marke.prefix(1).uppercased() + marke.dropFirst()
        return gross.isEmpty ? Anzeige.nimmtKeineSichtung : "\(gross). \(Anzeige.nimmtKeineSichtung)"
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

// MARK: An Hub senden (LLH-2447)

/// Band unter dem Zähler, solange die Sichtung mit einem Einsatz verbunden ist.
struct Hubbandansicht: View {
    let band: HelferKern.Hubband
    let titel: String
    let text: String
    /// Zuletzt vom Hub abgeholt (LLH-2451, R6): „Hub 14:32“ rechts oben.
    var abgeholt: Date? = nil

    private var farben: (symbol: String, farbe: Color, flaeche: Color) {
        switch band {
        case .keins, .allesUebermittelt: ("checkmark.circle.fill", Farbe.normalText, Farbe.normalFlaeche)
        case .offen: ("arrow.up.circle", Farbe.bedienText, Farbe.bedienFlaeche)
        case .beimElw: ("arrow.triangle.2.circlepath", Farbe.bedienText, Farbe.bedienFlaeche)
        case .vorgemerkt: ("clock", Farbe.achtungText, Farbe.achtungFlaeche)
        // Von Hand gelöst ist kein Fehler: neutral.
        case .geloest(.vonHand): ("paperplane.circle", Farbe.text2, Farbe.flaeche2)
        case .geloest: ("xmark.octagon", Farbe.alarmText, Farbe.alarmFlaeche)
        }
    }

    var body: some View {
        let f = farben
        HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Image(systemName: f.symbol)
                .font(.title3)
                .foregroundStyle(f.farbe)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Text(titel)
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(f.farbe)
                    .fixedSize(horizontal: false, vertical: true)
                Text(text)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(f.farbe)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if let abgeholt {
                Text("\(Anzeige.hub) \(Uhrzeit.text(abgeholt))")
                    .schrift(Stil.wert, relativeTo: .footnote)
                    .foregroundStyle(f.farbe)
                    .lineLimit(1)
                    .accessibilityIdentifier("hub-abgeholt")
            }
        }
        .padding(LifelineAbstand.abstandKomfortabelMd)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(f.flaeche, in: eckig)
        .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("hub-band")
    }
}

/// Rückmeldung nach der ersten Antwort einer Verbindung: „Übermittelt · 6 neu, 2 ergänzt“.
struct Uebergabe: View {
    let ergebnis: Uebergabeergebnis

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Text("\(Anzeige.uebermittelt) · \(Anzeige.uebergabe(ergebnis))")
                .schrift(Stil.kartentitel, relativeTo: .headline)
                .foregroundStyle(Farbe.normalText)
                .fixedSize(horizontal: false, vertical: true)
            if let mehrfach = Anzeige.mehrfach(ergebnis) {
                Text(mehrfach)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(LifelineAbstand.abstandKomfortabelSm)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Farbe.normalFlaeche, in: eckig)
        .overlay(alignment: .leading) { Rectangle().fill(Farbe.normalText).frame(width: 3) }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("uebergabe")
    }
}

/// Blatt „An Hub senden“: der Einsatz der Kopplung und die Einsätze der Heimat; ein Tipp fragt
/// nach, „Senden“ verbindet und sendet sofort.
struct SendenBlatt: View {
    @Bindable var sichtung: SichtungsModell

    var body: some View {
        Seite {
            HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
                Seitentitel(Anzeige.anHubSenden)
                Spacer(minLength: 0)
                Button {
                    sichtung.sendenSchliessen()
                } label: {
                    Image(systemName: "xmark").font(.body.weight(.semibold))
                }
                .buttonStyle(Symbolknopfstil())
                .accessibilityLabel(Anzeige.schliessen)
                .accessibilityIdentifier("senden-schliessen")
            }
            Text(Anzeige.anHubSendenHinweis)
                .schrift(Stil.text, relativeTo: .body)
                .foregroundStyle(Farbe.text2)
                .fixedSize(horizontal: false, vertical: true)
            if let fehler = sichtung.zieleFehler { Hinweis(text: fehler) }
            inhalt
        }
        .presentationDetents([.medium, .large])
        .alert(
            Anzeige.sendenFrage(sichtung.sendenFrage?.stichwort ?? ""),
            isPresented: Binding(
                get: { sichtung.sendenFrage != nil }, set: { if !$0 { sichtung.sendenFrage = nil } }),
            presenting: sichtung.sendenFrage
        ) { ziel in
            // Das Ziel kommt mit der Rückfrage: das Schließen setzt `sendenFrage` schon zurück.
            Button(Anzeige.senden) { sichtung.senden(an: ziel) }
                .accessibilityIdentifier("senden-ja")
            Button(Anzeige.abbrechen, role: .cancel) {}
        } message: { _ in
            Text(Anzeige.sendenText)
        }
    }

    @ViewBuilder
    private var inhalt: some View {
        if let ziele = sichtung.sendeziele, !ziele.isEmpty {
            VStack(spacing: 0) {
                ForEach(Array(ziele.enumerated()), id: \.element.id) { i, ziel in
                    if i > 0 { Trennlinie() }
                    Button {
                        sichtung.waehle(ziel)
                    } label: {
                        Sendezielzeile(ziel: ziel)
                    }
                    .buttonStyle(.plain)
                    .disabled(!ziel.sendbar)
                    .accessibilityIdentifier("ziel-\(ziel.einsatzId)")
                }
            }
            .karte()
        } else if sichtung.isZieleLaden || sichtung.sendeziele == nil {
            HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                ProgressView()
                Text(Anzeige.sendezieleLaden)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.gedaempft)
            }
        } else if sichtung.hasZieleMitHeimat {
            Text(Anzeige.keineSendeziele)
                .schrift(Stil.text, relativeTo: .body)
                .foregroundStyle(Farbe.gedaempft)
                .fixedSize(horizontal: false, vertical: true)
        } else {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Text(Anzeige.keinZiel)
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(Farbe.text)
                Text(Anzeige.keinZielText)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .karte()
            .accessibilityIdentifier("kein-ziel")
        }
    }
}

/// Ein Ziel der Liste: Stichwort, Ort oder „Einsatz deiner Anmeldung“; nicht sendbar ausgegraut
/// mit der führenden Stelle, über den Hub an ein ELW mit der führenden Stelle und, wenn es sich
/// nicht meldet, „ELW gerade nicht erreichbar“ (LLH-2450).
private struct Sendezielzeile: View {
    let ziel: Sendeziel

    var body: some View {
        HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
            VStack(alignment: .leading, spacing: 2) {
                Text(ziel.stichwort)
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(ziel.sendbar ? Farbe.text : Farbe.gedaempft)
                    .fixedSize(horizontal: false, vertical: true)
                if let ort = ziel.ort {
                    Text(ort)
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if ziel.weg == .kopplung {
                    Text(Anzeige.einsatzDerAnmeldung)
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.text2)
                }
                if !ziel.sendbar {
                    Text(Anzeige.fuehrt + (ziel.gefuehrtVon ?? "") + ". " + Anzeige.nichtVonHier)
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                        .fixedSize(horizontal: false, vertical: true)
                } else if ziel.vermittelt {
                    // Über den Hub an das ELW (LLH-2450): wer führt, und ob es sich gerade meldet.
                    if let stelle = ziel.gefuehrtVon {
                        Text(Anzeige.fuehrt + stelle)
                            .schrift(Stil.klein, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.text2)
                    }
                    if !ziel.erreichbar {
                        Text(Anzeige.nichtErreichbar)
                            .schrift(Stil.klein, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.achtungText)
                    }
                }
            }
            Spacer(minLength: 0)
            if ziel.sendbar {
                Image(systemName: "paperplane").foregroundStyle(Farbe.bedien)
            }
        }
        .frame(minHeight: LifelineGroesse.steuerhoeheKomfortabel + 4)
        .padding(.vertical, LifelineAbstand.abstandKomfortabelXs)
        .contentShape(Rectangle())
        .opacity(ziel.sendbar ? 1 : 0.7)
        .accessibilityElement(children: .combine)
    }
}
