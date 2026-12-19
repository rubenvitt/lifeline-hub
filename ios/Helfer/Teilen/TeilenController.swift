import HelferKern
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Teilen-Erweiterung „Lifeline Helfer“ (LLH-2531, ADR-0187): nimmt ein geteiltes Bild, liest
/// seine QR-Codes auf dem Handy (`QrLeser`) und zeigt, was darin steckt. Ist es ein Org-QR oder
/// eine Einladung zum Einsatz, legt sie den Text in der Schlüsselbundgruppe ab (`Geteiltablage`,
/// `geteiltFrist` lang) und öffnet auf Wunsch die App mit `lifeline-helfer://geteilt`. Eine
/// Erweiterung darf ihre App offiziell nicht öffnen; der Weg über die Responder-Kette ist
/// inoffiziell. Scheitert er, bleibt die Übergabe, und die App holt sie beim nächsten Öffnen.
/// Das Bild verlässt das Gerät nicht und wird nicht gespeichert.
final class TeilenController: UIViewController {
    private let zustand = Teilenzustand()
    private var text: String?

    override func viewDidLoad() {
        super.viewDidLoad()
        let blatt = UIHostingController(
            rootView: TeilenBlatt(
                zustand: zustand,
                oeffnen: { [weak self] in self?.oeffnen() },
                schliessen: { [weak self] in self?.schliessen() }))
        addChild(blatt)
        blatt.view.frame = view.bounds
        blatt.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(blatt.view)
        blatt.didMove(toParent: self)
        Task { await lesen() }
    }

    private func lesen() async {
        let anbieter = (extensionContext?.inputItems as? [NSExtensionItem] ?? [])
            .flatMap { $0.attachments ?? [] }
            .first { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }
        var daten: Data?
        if let anbieter { daten = await Self.bilddaten(anbieter) }
        let bild = daten
        let texte = await Task.detached(priority: .userInitiated) {
            bild.map(QrLeser.texte(aus:)) ?? []
        }.value
        let (lage, text) = Teilenlage.aus(texte)
        if let text {
            do {
                try Geteiltablage.standard.ablegen(text)
                self.text = text
            } catch {
                zustand.lage = .meldung(Anzeige.teilenNichtGeoeffnet)
                return
            }
        }
        zustand.lage = lage
    }

    /// Die Bilddaten: als Datei, Daten oder `UIImage` (Vorschau eines Bildschirmfotos).
    private static func bilddaten(_ anbieter: NSItemProvider) async -> Data? {
        await withCheckedContinuation { fortsetzung in
            anbieter.loadItem(
                forTypeIdentifier: UTType.image.identifier, options: nil,
                completionHandler: geladen(fortsetzung))
        }
    }

    /// Rückruf des Anbieters, ohne Isolation: er ruft zurück, wo er will.
    private nonisolated static func geladen(
        _ fortsetzung: CheckedContinuation<Data?, Never>
    ) -> NSItemProvider.CompletionHandler {
        { inhalt, _ in
            let daten: Data? =
                switch inhalt {
                case let url as URL: try? Data(contentsOf: url)
                case let daten as Data: daten
                case let bild as UIImage: bild.pngData()
                default: nil
                }
            fortsetzung.resume(returning: daten)
        }
    }

    private func oeffnen() {
        guard text != nil, let link = URL(string: geteiltLink) else { return }
        var glied: UIResponder? = self
        while let aktuell = glied {
            if let app = aktuell as? UIApplication {
                app.open(link, options: [:]) { [weak self] geoeffnet in
                    Task { @MainActor in
                        guard let self else { return }
                        if geoeffnet { self.schliessen() } else { self.zustand.nichtGeoeffnet = true }
                    }
                }
                return
            }
            glied = aktuell.next
        }
        zustand.nichtGeoeffnet = true
    }

    private func schliessen() {
        extensionContext?.completeRequest(returningItems: nil)
    }
}
