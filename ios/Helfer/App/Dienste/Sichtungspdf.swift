import HelferKern
import SwiftUI
import UIKit

/// „Als PDF teilen“ (E7, LLH-2445): Zähler und Liste der Sichtungslage als A4-PDF, über das
/// Teilen-Blatt des Systems. Den Inhalt bestimmt `Sichtungslage.bericht` im Kern; hier nur der
/// Satz. Die Datei liegt nur, solange das Blatt offen ist, in einem eigenen Ordner unter `tmp/`
/// mit Dateischutz `.complete`; `aufraeumen` nimmt ihn danach und beim Beenden der Sichtung.
enum Sichtungspdf {
    static var ordner: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("Sichtung", isDirectory: true)
    }

    static func datei(_ bericht: Sichtungsbericht) throws -> URL {
        aufraeumen()
        try FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true)
        let stempel = bericht.stand.formatted(.iso8601.year().month().day())
        let url = ordner.appendingPathComponent("\(bericht.titel.replacingOccurrences(of: " ", with: "-"))-\(stempel).pdf")
        try daten(bericht).write(to: url, options: [.atomic, .completeFileProtection])
        return url
    }

    static func aufraeumen() {
        try? FileManager.default.removeItem(at: ordner)
    }

    // MARK: Satz

    private static let seite = CGRect(x: 0, y: 0, width: 595, height: 842)
    private static let rand: CGFloat = 40

    private static func schrift(_ groesse: CGFloat, fett: Bool = false, ziffern: Bool = false) -> UIFont {
        ziffern
            ? .monospacedDigitSystemFont(ofSize: groesse, weight: fett ? .semibold : .regular)
            : .systemFont(ofSize: groesse, weight: fett ? .semibold : .regular)
    }

    private static func zeit(_ d: Date) -> String {
        d.formatted(.dateTime.day(.twoDigits).month(.twoDigits).hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
    }

    static func daten(_ b: Sichtungsbericht) -> Data {
        let format = UIGraphicsPDFRendererFormat()
        format.documentInfo = [kCGPDFContextTitle as String: b.titel, kCGPDFContextCreator as String: Anzeige.appName]
        let renderer = UIGraphicsPDFRenderer(bounds: seite, format: format)
        return renderer.pdfData { kontext in
            var y: CGFloat = 0
            let breite = seite.width - 2 * rand
            let spalten: [(String, CGFloat)] = [
                (Anzeige.patNummer, 96), (Anzeige.sichtung, 56), (Anzeige.erstsichtung, 64),
                (Anzeige.verlauf, 70), (Anzeige.grund, 120), (Anzeige.notiz, breite - 406),
            ]

            func schreibe(_ text: String, _ font: UIFont, x: CGFloat, breite: CGFloat, farbe: UIColor = .black) -> CGFloat {
                let absatz = NSMutableParagraphStyle()
                absatz.lineBreakMode = .byWordWrapping
                let attr: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: farbe, .paragraphStyle: absatz]
                let rahmen = (text as NSString).boundingRect(
                    with: CGSize(width: breite, height: .greatestFiniteMagnitude),
                    options: [.usesLineFragmentOrigin], attributes: attr, context: nil)
                (text as NSString).draw(
                    with: CGRect(x: x, y: y, width: breite, height: ceil(rahmen.height)),
                    options: [.usesLineFragmentOrigin], attributes: attr, context: nil)
                return ceil(rahmen.height)
            }

            func neueSeite() {
                kontext.beginPage()
                y = rand
            }

            func kopfzeile() {
                var x = rand
                var hoehe: CGFloat = 0
                for (titel, w) in spalten {
                    hoehe = max(hoehe, schreibe(titel.uppercased(), schrift(8, fett: true), x: x, breite: w - 6, farbe: .darkGray))
                    x += w
                }
                y += hoehe + 4
                UIColor.lightGray.setFill()
                UIRectFill(CGRect(x: rand, y: y, width: breite, height: 0.5))
                y += 4
            }

            neueSeite()
            y += schreibe(b.titel, schrift(22, fett: true), x: rand, breite: breite) + 2
            y += schreibe(
                "\(Anzeige.patientenAnzahl(b.patientenAnzahl)) · seit \(zeit(b.begonnen)) · \(Anzeige.standPdf)\(zeit(b.stand))",
                schrift(10, ziffern: true), x: rand, breite: breite, farbe: .darkGray) + 12
            var zaehler = Sichtungskategorie.allCases.map { "\(Anzeige.kategorie($0)): \(b.zaehler[$0])" }
            if b.zaehler.nichtGesichtet > 0 {
                zaehler.append("\(Anzeige.nichtGesichtet): \(b.zaehler.nichtGesichtet)")
            }
            y += schreibe(zaehler.joined(separator: "   "), schrift(12, fett: true, ziffern: true), x: rand, breite: breite) + 16
            /// Eine Zeile; die Kategorie aus dem Hub mit Marke, der Verbleib laut Hub im Verlauf
            /// (LLH-2451).
            func zeile(_ z: Berichtszeile, farbe: UIColor = .black) {
                var notiz = z.notiz ?? ""
                if let von = z.gesichtetVon { notiz += notiz.isEmpty ? "\(Anzeige.gesichtetVon)\(von)" : " · \(Anzeige.gesichtetVon)\(von)" }
                var verlauf = z.isNachgesichtet ? "\(Anzeige.nachgesichtet) \(zeit(z.geaendert))" : "–"
                if let v = z.verbleib { verlauf += "\n\(v)" }
                let werte = [
                    z.nummer, z.isVomHub ? "\(z.kategorie) · \(Anzeige.hub)" : z.kategorie, zeit(z.erfasst), verlauf,
                    // Geführte Vorsichtung der letzten Sichtung (LLH-2449).
                    z.grund ?? "–", notiz,
                ]
                if y > seite.height - rand - 40 {
                    neueSeite()
                    kopfzeile()
                }
                var x = rand
                var hoehe: CGFloat = 0
                for (i, (_, w)) in spalten.enumerated() {
                    hoehe = max(hoehe, schreibe(werte[i], schrift(9.5, fett: i < 2, ziffern: i < 4), x: x, breite: w - 6, farbe: farbe))
                    x += w
                }
                y += hoehe + 3
                UIColor(white: 0.9, alpha: 1).setFill()
                UIRectFill(CGRect(x: rand, y: y, width: breite, height: 0.5))
                y += 3
            }

            kopfzeile()
            for z in b.zeilen { zeile(z) }
            // Im Hub storniert: eigener Block, zählt nicht (R3).
            if !b.stornierte.isEmpty {
                if y > seite.height - rand - 60 { neueSeite() } else { y += 12 }
                y += schreibe(Anzeige.imHubStorniert.uppercased(), schrift(9, fett: true), x: rand, breite: breite, farbe: .darkGray) + 4
                for z in b.stornierte { zeile(z, farbe: .darkGray) }
            }
            y = max(y + 12, seite.height - rand - 14)
            if y > seite.height - rand { neueSeite() }
            _ = schreibe(Anzeige.pdfHinweis, schrift(8), x: rand, breite: breite, farbe: .darkGray)
        }
    }
}

/// Teilen-Blatt des Systems für eine Datei.
struct Teilenblatt: UIViewControllerRepresentable {
    let datei: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [datei], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
