import HelferKern
import SwiftUI

/// Alarmseite (ADR-0176) über jeder Phase: Stichwort, Ort, Text und Zeit des Alarms, „Deine
/// Antwort“ und die drei Knöpfe „Komme“, „Komme in …“ (5, 10, 15, 30 min) und „Komme nicht“.
/// Beendet ohne Knöpfe; der Probealarm (ID 0) zeigt nur Titel und Text. Was gilt, entscheidet der
/// Kern (`Alarme`), die Texte stehen in `AlarmAnzeige`.
struct AlarmSeite: View {
    @Bindable var modell: HelferModell
    @State private var minutenWaehlen = false

    var body: some View {
        VolleSeite {
            HStack {
                Augenbraue(AlarmAnzeige.sperrbildTitel, farbe: Farbe.alarmText)
                Spacer(minLength: 0)
                Button {
                    modell.oeffneAlarm(nil)
                } label: {
                    Image(systemName: "xmark")
                }
                .buttonStyle(Symbolknopfstil())
                .accessibilityLabel(Anzeige.schliessen)
                .accessibilityIdentifier("alarm-schliessen")
            }
            if modell.geoeffneterAlarm == 0 {
                Seitentitel(AlarmAnzeige.probealarmTitel)
                Text(AlarmAnzeige.probealarmText)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("probealarm-text")
            } else if let alarm = modell.gezeigterAlarm {
                angaben(alarm)
                if let antwort = AlarmAnzeige.antwort(alarm.response, minuten: alarm.minutes) {
                    VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                        Augenbraue(AlarmAnzeige.deineAntwort)
                        Text(antwort)
                            .schrift(Stil.kartentitel, relativeTo: .headline)
                            .foregroundStyle(Farbe.text)
                    }
                    .karte()
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("deine-antwort")
                }
            } else if !modell.alarmBeendet, modell.alarmMeldung == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
            if let meldung = modell.alarmMeldung {
                if meldung == AlarmAnzeige.angemeldet {
                    Hinweis(
                        text: meldung, symbol: "checkmark.circle.fill", farbe: Farbe.normalText,
                        flaeche: Farbe.normalFlaeche)
                } else {
                    Hinweis(text: meldung)
                }
            }
            Spacer(minLength: 0)
            if modell.alarmErneutAnmelden {
                Button(AlarmAnzeige.erneutAnmelden) {
                    Task { await modell.erneutAnmelden() }
                }
                .buttonStyle(Nebenknopfstil())
                .disabled(modell.antwortLaeuft)
                .accessibilityIdentifier("erneut-anmelden")
            }
            if modell.zeigtAlarmknoepfe {
                knoepfe
            }
        }
        .confirmationDialog(AlarmAnzeige.kommeIn, isPresented: $minutenWaehlen, titleVisibility: .visible) {
            ForEach(Alarme.minuten, id: \.self) { minuten in
                Button(AlarmAnzeige.kommeIn(minuten: minuten)) {
                    Task { await modell.antworte(.kommeIn(minuten)) }
                }
            }
            Button(Anzeige.abbrechen, role: .cancel) {}
        }
        .sensoryFeedback(.warning, trigger: modell.geoeffneterAlarm)
    }

    private func angaben(_ alarm: HelferAlarm) -> some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Seitentitel(alarm.keyword)
                .accessibilityIdentifier("alarm-stichwort")
            if let ort = alarm.location {
                Label(ort, systemImage: "mappin.and.ellipse")
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text)
            }
            if let text = alarm.text {
                Text(text)
                    .schrift(Stil.text, relativeTo: .body)
                    .foregroundStyle(Farbe.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let zeit = alarm.ausgeloest {
                Label(zeit.formatted(date: .omitted, time: .shortened), systemImage: "clock")
                    .schrift(Stil.wert, relativeTo: .subheadline)
                    .foregroundStyle(Farbe.gedaempft)
            }
        }
    }

    private var knoepfe: some View {
        VStack(spacing: LifelineAbstand.abstandKomfortabelSm) {
            Button(AlarmAnzeige.komme) {
                Task { await modell.antworte(.komme) }
            }
            .buttonStyle(Hauptknopfstil(rolle: .normal))
            .accessibilityIdentifier("komme")
            Button(AlarmAnzeige.kommeIn) {
                minutenWaehlen = true
            }
            .buttonStyle(Hauptknopfstil(rolle: .bedien))
            .accessibilityIdentifier("komme-in")
            Button(AlarmAnzeige.kommeNicht) {
                Task { await modell.antworte(.kommeNicht) }
            }
            .buttonStyle(Nebenknopfstil())
            .accessibilityIdentifier("komme-nicht")
        }
        .disabled(modell.antwortLaeuft)
    }
}

/// Karte „Alarmierung“ auf Zuhause (nur eigenes, freigeschaltetes Handy mit Profil): Schalter,
/// Erklärung, der wichtigste Hinweis und „Probealarm an mich“ bei eingeschaltetem Schalter.
struct Alarmierungskarte: View {
    @Bindable var modell: HelferModell
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelSm) {
            Augenbraue(AlarmAnzeige.karteTitel)
            Toggle(
                isOn: Binding(
                    get: { modell.alarmierungAn },
                    set: { an in Task { await modell.setzeAlarmierung(an) } })
            ) {
                Text(AlarmAnzeige.schalter)
                    .schrift(Stil.kartentitel, relativeTo: .headline)
                    .foregroundStyle(Farbe.text)
            }
            .tint(Farbe.normal)
            .accessibilityIdentifier("alarmierung-schalter")
            Text(AlarmAnzeige.erklaerung)
                .schrift(Stil.klein, relativeTo: .subheadline)
                .foregroundStyle(Farbe.text2)
                .fixedSize(horizontal: false, vertical: true)
            if let hinweis = modell.alarmierungHinweis {
                Hinweis(text: hinweis)
                if modell.alarmMitteilungenAus, let url = URL(string: UIApplication.openSettingsURLString) {
                    Button(AlarmAnzeige.einstellungenOeffnen) { openURL(url) }
                        .buttonStyle(Nebenknopfstil())
                }
            }
            if modell.alarmierungAn {
                Button(AlarmAnzeige.probealarm) {
                    Task { await modell.probealarm() }
                }
                .buttonStyle(Nebenknopfstil())
                .accessibilityIdentifier("probealarm")
                if let meldung = modell.probealarmMeldung {
                    Text(meldung)
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                }
            }
        }
        .karte()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("alarmierung-karte")
    }
}

/// Band „Offener Alarm“ oben auf Zuhause, solange `GET me/alarms` etwas liefert; Tippen öffnet den
/// jüngsten.
struct OffenerAlarmBand: View {
    let alarm: HelferAlarm
    let oeffnen: () -> Void

    var body: some View {
        Button(action: oeffnen) {
            HStack(alignment: .top, spacing: LifelineAbstand.abstandKomfortabelSm) {
                Image(systemName: "bell.badge.fill")
                    .font(.title3)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: LifelineAbstand.abstandKomfortabelXs) {
                    Text(AlarmAnzeige.offenerAlarm)
                        .schrift(Stil.kartentitel, relativeTo: .headline)
                    Text(alarm.keyword)
                        .schrift(Stil.wert, relativeTo: .caption)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").accessibilityHidden(true)
            }
            .foregroundStyle(Farbe.alarmText)
            .padding(LifelineAbstand.abstandKomfortabelMd)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Farbe.alarmFlaeche, in: eckig)
            .overlay(eckig.strokeBorder(Farbe.linieStark, lineWidth: 1))
            .contentShape(eckig)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("offener-alarm")
    }
}

extension View {
    /// Die Alarmseite in einem eigenen Fenster: ein `fullScreenCover` erschiene nicht, solange
    /// ein Blatt offen ist („Ich bin dabei“, Scanner, Sichtung), und ein Alarm soll darüber liegen.
    func alarmfenster(_ modell: HelferModell) -> some View {
        onChange(of: modell.geoeffneterAlarm != nil, initial: true) { _, offen in
            Alarmfenster.shared.setze(offen: offen, modell: modell)
        }
    }
}

/// Fenster der Alarmseite über den Fenstern der App, unter dem Umschalter-Schutz (`.alert + 1`).
/// Es wird Key-Fenster, solange es offen ist (Knöpfe, „Komme in …“).
@MainActor
private final class Alarmfenster {
    static let shared = Alarmfenster()
    private var fenster: UIWindow?

    func setze(offen: Bool, modell: HelferModell) {
        guard offen else {
            fenster?.isHidden = true
            fenster = nil
            szene?.windows.first { $0.windowLevel == .normal }?.makeKey()
            return
        }
        guard fenster == nil, let szene else { return }
        let fenster = UIWindow(windowScene: szene)
        fenster.windowLevel = .alert
        fenster.rootViewController = UIHostingController(
            rootView: AlarmSeite(modell: modell)
                .tint(Farbe.bedien)
                .dynamicTypeSize(...DynamicTypeSize.accessibility3)
                .preferredColorScheme(HelferApp.testAussehen))
        fenster.makeKeyAndVisible()
        self.fenster = fenster
    }

    /// Die Helfer-App hat genau eine Szene (`UIApplicationSupportsMultipleScenes: false`).
    private var szene: UIWindowScene? {
        UIApplication.shared.connectedScenes.lazy.compactMap { $0 as? UIWindowScene }.first
    }
}
