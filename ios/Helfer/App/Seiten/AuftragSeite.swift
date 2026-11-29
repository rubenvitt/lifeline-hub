import HelferKern
import SwiftUI

/// Bereich „Aufträge“ auf „Angemeldet“ (auch pausiert und in der Ruhe, ADR-0111): Zahl der
/// offenen, die Liste in der Ordnung des Kerns, leer der feste Text; darunter der Hinweis, wenn
/// Mitteilungen abgelehnt sind. Tippen öffnet den Auftrag.
struct AuftraegeBereich: View {
    @Bindable var modell: HelferModell

    private var offen: Int { Auftraege.offene(modell.auftraege) }

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                HStack(alignment: .firstTextBaseline) {
                    Augenbraue(AuftragAnzeige.bereich)
                    Spacer(minLength: LifelineAbstand.abstandKomfortabelSm)
                    if offen > 0 {
                        Text("\(offen) offen")
                            .schrift(Stil.wert, relativeTo: .subheadline)
                            .foregroundStyle(Farbe.alarmText)
                            .monospacedDigit()
                            .accessibilityIdentifier("auftraege-offen")
                    }
                }
                if modell.auftraege.isEmpty {
                    Text(AuftragAnzeige.leer)
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(Farbe.text2)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("auftraege-leer")
                } else {
                    ForEach(modell.auftraege) { auftrag in
                        if auftrag.id != modell.auftraege.first?.id {
                            Divider().overlay(Farbe.linie)
                        }
                        Button {
                            modell.geoeffneterAuftrag = auftrag.id
                        } label: {
                            AuftragZeile(auftrag: auftrag)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("auftrag-\(auftrag.id)")
                    }
                }
            }
            .karte()
            if modell.mitteilungenAus {
                Hinweis(text: AuftragAnzeige.mitteilungenAus, symbol: "bell.slash.fill")
                    .accessibilityIdentifier("mitteilungen-aus")
            }
        }
    }
}

/// Eine Zeile der Liste: Nummer, Priorität, Stand, Text (aufgehoben durchgestrichen), darunter Ort
/// und Frist.
private struct AuftragZeile: View {
    let auftrag: HelferAuftrag

    private var standfarbe: Color {
        switch Auftraege.listenstand(auftrag) {
        case .neu: Farbe.alarmText
        case .angenommen: Farbe.normalText
        case .quittiert, .abgelehnt, .erledigt, .aufgehoben, .auftragErledigt: Farbe.gedaempft
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                HStack(spacing: LifelineAbstand.abstandKomfortabelXs) {
                    if let nummer = auftrag.number {
                        Text("#\(nummer)")
                            .schrift(Stil.wert, relativeTo: .caption)
                            .foregroundStyle(Farbe.gedaempft)
                    }
                    if let prioritaet = auftrag.prioritaet, prioritaet != .normal, auftrag.isOffen {
                        Prioritaetsmarke(prioritaet: prioritaet)
                    }
                    Spacer(minLength: 0)
                    Text(AuftragAnzeige.kurz(auftrag))
                        .schrift(Stil.klein, relativeTo: .caption)
                        .foregroundStyle(standfarbe)
                }
                Text(auftrag.text)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(auftrag.isAufgehoben ? Farbe.gedaempft : Farbe.text)
                    .strikethrough(auftrag.isAufgehoben)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let ortUndFrist = AuftragAnzeige.ortUndFrist(auftrag) {
                    Text(ortUndFrist)
                        .schrift(Stil.klein, relativeTo: .caption)
                        .foregroundStyle(Farbe.gedaempft)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Image(systemName: "chevron.right")
                .foregroundStyle(Farbe.gedaempft)
                .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// „Sofort“ oder „Dringend“ als kleine Marke.
private struct Prioritaetsmarke: View {
    let prioritaet: Prioritaet

    var body: some View {
        Text(prioritaet.text.uppercased())
            .schrift(Stil.augenbraue, relativeTo: .caption)
            .foregroundStyle(prioritaet == .sofort ? Farbe.aufBedien : Farbe.achtungText)
            .padding(.horizontal, LifelineAbstand.abstandKomfortabelXs)
            .background(prioritaet == .sofort ? Farbe.alarm : Farbe.achtungFlaeche, in: eckig)
    }
}

/// Bildschirm „Auftrag“ (LLH-2154): Auftragstext groß, darunter alle Angaben in fester
/// Reihenfolge (`AuftragAnzeige.angaben`, leere fehlen), dann je eigener Empfängerzeile der
/// nächste Schritt als großer Knopf oder der Stand. Ablehnen und Erledigt fragen nach
/// (`Zeilenschritt.rueckfrage`), Annehmen sendet sofort.
struct AuftragSeite: View {
    @Bindable var modell: HelferModell
    let auftragId: Int64
    /// Titel der Rückfrage; bleibt beim Schließen stehen, bis sie weg ist.
    @State private var rueckfrageTitel = ""

    var body: some View {
        Group {
            if let auftrag = modell.auftrag(auftragId) {
                inhalt(auftrag)
            } else {
                Seite {
                    Text("Dieser Auftrag ist nicht mehr da.")
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(Farbe.text2)
                }
            }
        }
        .toolbar(.visible, for: .navigationBar)
        .navigationTitle(titel)
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: modell.rueckfrage, initial: true) { _, neu in
            if let frage = neu?.schritt.rueckfrage { rueckfrageTitel = frage.titel }
        }
        .alert(
            rueckfrageTitel, isPresented: rueckfrageOffen, presenting: modell.rueckfrage
        ) { ziel in
            if let frage = ziel.schritt.rueckfrage {
                TextField(
                    frage.platzhalter,
                    text: Binding(
                        get: { modell.rueckfrageText },
                        set: { modell.rueckfrageText = frage.begrenzt($0) })
                )
                .accessibilityIdentifier("rueckfrage-feld")
                Button(frage.bestaetigen, role: ziel.schritt == .ablehnen ? .destructive : nil) {
                    let text = modell.rueckfrageText
                    Task { await modell.bestaetige(ziel, text: text) }
                }
                Button(Rueckfrage.abbrechen, role: .cancel) { modell.brichRueckfrageAb() }
            }
        }
    }

    private var rueckfrageOffen: Binding<Bool> {
        Binding(
            get: { modell.rueckfrage?.auftragId == auftragId },
            set: { if !$0 { modell.rueckfrage = nil } })
    }

    private var titel: String {
        guard let nummer = modell.auftrag(auftragId)?.number else { return "Auftrag" }
        return "Auftrag #\(nummer)"
    }

    private func inhalt(_ auftrag: HelferAuftrag) -> some View {
        let angaben = AuftragAnzeige.angaben(auftrag)
        return Seite {
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
                HStack(spacing: LifelineAbstand.abstandKomfortabelXs) {
                    Augenbraue(modell.einsatzname)
                    if let prioritaet = auftrag.prioritaet, prioritaet != .normal {
                        Prioritaetsmarke(prioritaet: prioritaet)
                    }
                }
                Text(auftrag.text)
                    .schrift(Stil.titel, relativeTo: .largeTitle)
                    .foregroundStyle(auftrag.isAufgehoben ? Farbe.gedaempft : Farbe.text)
                    .strikethrough(auftrag.isAufgehoben)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("auftrag-text")
            }
            if !angaben.isEmpty {
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelMd) {
                    ForEach(angaben) { angabe in
                        Angabezeile(
                            angabe: angabe,
                            karte: angabe.art == .ort ? AuftragAnzeige.kartenlink(auftrag) : nil)
                    }
                }
                .karte()
            }
            ForEach(auftrag.recipients) { zeile in
                Schrittzeile(modell: modell, auftrag: auftrag, zeile: zeile)
            }
        }
    }
}

/// Eine Angabe: kleine Bezeichnung mit Zeichen, darunter der Wert. Mit `karte` (nur der Ort mit
/// Koordinate, LLH-2163) ist die Angabe ein Link in die Karten-App: Wert in Bedienfarbe mit
/// Kartenzeichen, die App zeigt dort den Punkt.
private struct Angabezeile: View {
    let angabe: Angabe
    var karte: URL? = nil

    private var symbol: String {
        switch angabe.art {
        case .lage: "exclamationmark.bubble"
        case .absicht: "scope"
        case .ort: "mappin.and.ellipse"
        case .weg: "arrow.triangle.turn.up.right.diamond"
        case .zeit: "clock.badge.exclamationmark"
        case .mittel: "shippingbox"
        case .verbindung: "antenna.radiowaves.left.and.right"
        case .sicherheit: "exclamationmark.shield"
        case .frist: "timer"
        case .erteilt: "clock"
        case .prioritaet: "exclamationmark.circle"
        }
    }

    var body: some View {
        if let karte {
            Link(destination: karte) { inhalt }
                .accessibilityHint("Öffnet die Karten-App")
                .accessibilityIdentifier("angabe-\(angabe.art.rawValue)")
        } else {
            inhalt
                .accessibilityIdentifier("angabe-\(angabe.art.rawValue)")
        }
    }

    private var inhalt: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Label {
                Text(angabe.bezeichnung).schrift(Stil.klein, relativeTo: .subheadline)
            } icon: {
                Image(systemName: symbol)
            }
            .foregroundStyle(Farbe.gedaempft)
            HStack(alignment: .firstTextBaseline, spacing: LifelineAbstand.abstandKomfortabelSm) {
                Text(angabe.wert)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(karte == nil ? Farbe.text : Farbe.bedienText)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if karte != nil {
                    Spacer(minLength: 0)
                    Image(systemName: "map")
                        .foregroundStyle(Farbe.bedienText)
                        .accessibilityHidden(true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// Eine eigene Empfängerzeile: an wen, dann die Knöpfe des Kerns (der erste groß) oder der Stand.
/// Scheitert ein Schritt, steht der Text darunter.
private struct Schrittzeile: View {
    @Bindable var modell: HelferModell
    let auftrag: HelferAuftrag
    let zeile: HelferAuftrag.Empfaenger

    var body: some View {
        let lage = modell.lage(auftrag, empfaenger: zeile)
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Wertzeile(bezeichnung: "An", wert: AuftragAnzeige.empfaenger(zeile), symbol: "person.2")
            if let text = AuftragAnzeige.standtext(lage.stand, empfaenger: zeile) {
                Label(text, systemImage: symbol(lage.stand))
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(farbe(lage.stand))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("stand-\(zeile.id)")
                if let grund = AuftragAnzeige.grund(lage.stand, empfaenger: zeile) {
                    Text(grund)
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(Farbe.text2)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("grund-\(zeile.id)")
                }
            }
            ForEach(Array(lage.knoepfe.enumerated()), id: \.element) { stelle, schritt in
                knopf(schritt, lage: lage, haupt: stelle == 0)
            }
            if let fehler = lage.fehler {
                Hinweis(
                    text: fehler, symbol: "antenna.radiowaves.left.and.right.slash",
                    farbe: Farbe.alarmText, flaeche: Farbe.alarmFlaeche
                )
                .accessibilityIdentifier("schritt-fehler")
            }
        }
        .karte()
        .sensoryFeedback(.success, trigger: modell.schrittErfolge[zeile.id] ?? 0)
    }

    /// Der erste Knopf groß (Annehmen, Erledigt), Ablehnen daneben schlicht; während eines
    /// Schritts sind alle gesperrt, der laufende sagt „Wird gesendet …“.
    @ViewBuilder
    private func knopf(_ schritt: Zeilenschritt, lage: Zeilenlage, haupt: Bool) -> some View {
        let button = Button {
            Task { await modell.tippe(schritt, auftrag: auftrag, empfaenger: zeile) }
        } label: {
            Text(lage.sendet == schritt ? AuftragAnzeige.sendet : schritt.knopf)
        }
        Group {
            if haupt {
                button.buttonStyle(Hauptknopfstil(rolle: .normal))
            } else {
                button.buttonStyle(Nebenknopfstil())
            }
        }
        .disabled(!lage.kannTippen)
        .accessibilityIdentifier("\(schritt.rawValue)-\(zeile.id)")
    }

    private func symbol(_ stand: Schrittstand) -> String {
        switch stand {
        case .angenommen: "checkmark.circle.fill"
        case .abgelehnt: "xmark.circle"
        case .erledigt, .auftragErledigt: "checkmark.seal.fill"
        case .aufgehoben: "slash.circle"
        case .neu, .quittiert: "circle"
        }
    }

    private func farbe(_ stand: Schrittstand) -> Color {
        switch stand {
        case .angenommen, .erledigt: Farbe.normalText
        case .aufgehoben: Farbe.alarmText
        case .abgelehnt, .auftragErledigt, .neu, .quittiert: Farbe.gedaempft
        }
    }
}
