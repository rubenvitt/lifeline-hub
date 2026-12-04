import HelferKern
import SwiftUI

/// Seite 4 „Zuhause“ (`Phase.zuhause`, darunter das Blatt „Ich bin dabei“): Kopf mit Heimat,
/// Freischaltung und Menü („Profil“, „Heimat ändern“, „Gerätenutzung“, „Code eingeben“), dann
/// „Laufende Einsätze“ als Karten (nur freigeschaltet) oder das Profil, unten „Einsatz-QR scannen“.
/// Die Liste lädt beim Öffnen, im Vordergrund alle 30 s (`HelferModell.szene`) und mit Ziehen.
struct ZuhauseSeite: View {
    @Bindable var modell: HelferModell
    @State private var scannt = false
    @State private var codeEingeben = false
    @State private var nutzungWaehlen = false

    private var dabeiOffen: Binding<Bool> {
        Binding(
            get: { if case .dabei = modell.phase { true } else { false } },
            set: { offen in
                if !offen, case .dabei = modell.phase { modell.zurueck() }
            })
    }

    var body: some View {
        VolleSeite {
            kopf
            band
            if modell.freischaltung == .freigeschaltet {
                liste
            } else if let profil = modell.profil {
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                    Augenbraue("Profil")
                    Profilkarte(profil: profil)
                }
            }
            if let meldung = modell.meldung, !codeEingeben {
                Hinweis(text: meldung)
            }
            Spacer(minLength: 0)
            Button {
                modell.meldung = nil
                scannt = true
            } label: {
                Label(Anzeige.einsatzQrScannen, systemImage: "qrcode")
            }
            .buttonStyle(Nebenknopfstil())
            .accessibilityIdentifier("einsatz-qr-scannen")
        }
        .refreshable { await modell.aktualisiereZuhause() }
        .task { await modell.aktualisiereZuhause() }
        .fullScreenCover(isPresented: $scannt) {
            ScannerSeite { text in
                scannt = false
                modell.gescannt(text)
            } abbrechen: {
                scannt = false
            }
        }
        .sheet(isPresented: $codeEingeben) {
            CodeEingabe(modell: modell) { codeEingeben = false }
                .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: dabeiOffen) {
            DabeiBlatt(modell: modell)
        }
        .confirmationDialog(
            Anzeige.menueZuhause[2], isPresented: $nutzungWaehlen, titleVisibility: .visible
        ) {
            Button("Dein Handy") { modell.aendereNutzung(.eigen) }
            Button("Geteiltes Gerät", role: modell.profil == nil ? nil : .destructive) {
                modell.aendereNutzung(.geteilt)
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text(
                modell.nutzung == .eigen
                    ? "Jetzt: Dein Handy. Ein geteiltes Gerät hält kein Profil; das Profil auf diesem Handy wird gelöscht."
                    : "Jetzt: Geteiltes Gerät. Name, Qualifikationen und Telefon fragt die App bei jeder Anmeldung ab."
            )
        }
    }

    // MARK: Kopf

    private var kopf: some View {
        HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
            Markenzeichen()
            VStack(alignment: .leading, spacing: 2) {
                Text("Lifeline Helfer")
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(Farbe.text)
                HStack(spacing: LifelineAbstand.abstandKomfortabelXs) {
                    if modell.freischaltung == .freigeschaltet {
                        Image(systemName: "checkmark")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Farbe.normalText)
                            .accessibilityLabel("Freigeschaltet")
                    }
                    Text(modell.heimatname)
                        .schrift(Stil.wert, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("heimat")
            Spacer(minLength: 0)
            menue
        }
    }

    private var menue: some View {
        Menu {
            let eintraege = Anzeige.menueZuhause
            if modell.nutzung == .eigen {
                Button(eintraege[0]) { modell.profilOeffnen() }
            }
            Button(eintraege[1]) { modell.heimatAendern() }
            Button(eintraege[2]) { nutzungWaehlen = true }
            Button(eintraege[3]) {
                modell.meldung = nil
                codeEingeben = true
            }
        } label: {
            Menuesymbol()
        }
        .accessibilityLabel("Menü")
        .accessibilityIdentifier("menue")
    }

    // MARK: Freischaltung

    @ViewBuilder
    private var band: some View {
        switch modell.freischaltung {
        case .beantragt:
            Band(
                titel: Anzeige.wartetAufFreischaltung,
                zeile: modell.beantragtAm.map {
                    "Beantragt \($0.formatted(.dateTime.day(.twoDigits).month(.twoDigits).hour(.twoDigits(amPM: .omitted)).minute(.twoDigits)))"
                },
                symbol: "clock", farbe: Farbe.achtungText, flaeche: Farbe.achtungFlaeche)
        case .entzogen:
            Band(
                titel: Anzeige.meldungHeimat(.entzogen) ?? "",
                zeile: "Anmelden geht weiter mit dem Einsatz-QR.",
                symbol: "xmark.octagon", farbe: Farbe.alarmText, flaeche: Farbe.alarmFlaeche)
        case .keine, .freigeschaltet:
            EmptyView()
        }
    }

    // MARK: Laufende Einsätze

    private var liste: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            HStack(alignment: .firstTextBaseline) {
                Augenbraue(Anzeige.laufendeEinsaetze)
                Spacer(minLength: LifelineAbstand.abstandKomfortabelSm)
                if modell.einsaetzeLaden {
                    ProgressView().controlSize(.small)
                } else if let stand = modell.einsaetzeStand {
                    Text("Stand \(stand.formatted(date: .omitted, time: .shortened))")
                        .schrift(Stil.wert, relativeTo: .caption)
                        .foregroundStyle(Farbe.gedaempft)
                        .accessibilityIdentifier("stand")
                }
            }
            if let fehler = modell.einsaetzeFehler {
                Hinweis(text: fehler)
            }
            if modell.einsaetze.isEmpty {
                Text("Gerade läuft kein Einsatz, an dem du dich anmelden kannst.")
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
                    .karte()
                    .accessibilityIdentifier("einsaetze-leer")
            } else {
                ForEach(modell.einsaetze) { einsatz in
                    Einsatzkarte(einsatz: einsatz) { modell.dabeiWaehlen(einsatz) }
                }
            }
        }
    }
}

/// Band oben auf Zuhause: Freischaltung beantragt oder entzogen.
private struct Band: View {
    let titel: String
    let zeile: String?
    let symbol: String
    let farbe: Color
    let flaeche: Color

    var body: some View {
        HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Image(systemName: symbol)
                .font(.title3)
                .foregroundStyle(farbe)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                Text(titel)
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(farbe)
                    .fixedSize(horizontal: false, vertical: true)
                if let zeile {
                    Text(zeile)
                        .schrift(Stil.wert, relativeTo: .caption)
                        .foregroundStyle(farbe)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(LifelineAbstand.abstandKomfortabelMd)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(flaeche, in: eckig)
        .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("freischaltung")
    }
}

/// Eine Karte der Liste: Stichwort, Ort, Beginn und führende Stelle, gegebenenfalls „ELW gerade
/// nicht erreichbar“; dann „Ich bin dabei“ oder „Nur vor Ort per QR“.
private struct Einsatzkarte: View {
    let einsatz: HeimatEinsatz
    let dabei: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
            Text(einsatz.keyword)
                .schrift(Stil.kartentitel, relativeTo: .headline)
                .foregroundStyle(Farbe.text)
                .fixedSize(horizontal: false, vertical: true)
            if let ort = einsatz.location {
                Text(ort)
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            meta
            if !einsatz.reachable {
                Label(Anzeige.nichtErreichbar, systemImage: "exclamationmark.triangle")
                    .schrift(Stil.klein, relativeTo: .subheadline)
                    .fontWeight(.semibold)
                    .foregroundStyle(Farbe.achtungText)
            }
            if einsatz.relaySupported {
                Button(Anzeige.ichBinDabei, action: dabei)
                    .buttonStyle(Hauptknopfstil())
                    .padding(.top, LifelineAbstand.abstandKomfortabelXs)
                    .accessibilityLabel("\(Anzeige.ichBinDabei): \(einsatz.keyword)")
                    .accessibilityIdentifier("dabei-\(einsatz.id)")
            } else {
                Text(Anzeige.nurVorOrt)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.gedaempft)
                    .frame(maxWidth: .infinity, minHeight: LifelineGroesse.steuerhoeheKomfortabel)
                    .overlay(
                        eckig.strokeBorder(
                            Farbe.linieStark, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
                    .padding(.top, LifelineAbstand.abstandKomfortabelXs)
                    .accessibilityIdentifier("nur-vor-ort-\(einsatz.id)")
            }
        }
        .karte()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("einsatz-\(einsatz.id)")
    }

    private var meta: some View {
        let beginn = Anzeige.beginn(startedAt: einsatz.startedAt, jetzt: Date())
        let gefuehrt = Anzeige.gefuehrtVon(einsatz.ledBy)
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
                if let beginn { Text(beginn).schrift(Stil.wert, relativeTo: .subheadline) }
                if beginn != nil, gefuehrt != nil { Text("·").accessibilityHidden(true) }
                if let gefuehrt { Text(gefuehrt).schrift(Stil.klein, relativeTo: .subheadline) }
            }
            VStack(alignment: .leading, spacing: 2) {
                if let beginn { Text(beginn).schrift(Stil.wert, relativeTo: .subheadline) }
                if let gefuehrt { Text(gefuehrt).schrift(Stil.klein, relativeTo: .subheadline) }
            }
        }
        .foregroundStyle(Farbe.gedaempft)
    }
}
