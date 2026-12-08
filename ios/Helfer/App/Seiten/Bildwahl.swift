import HelferKern
import ImageIO
import PhotosUI
import SwiftUI
import Vision

/// „Bild wählen“ (LLH-2530): öffnet die Bildauswahl des Systems (`PhotosPicker`; die App sieht nur
/// das gewählte Bild und braucht kein Recht auf die Fotos) und liest die QR-Codes des Bilds mit
/// Vision auf dem Handy, wie der Sucher. Das Bild verlässt das Gerät nicht und wird nicht
/// gespeichert. Meldet die Texte aller QR-Codes (leer: keiner gefunden oder Bild nicht lesbar);
/// welcher gilt, entscheidet `qrAusBild` im Modell. Abbrechen der Auswahl meldet nichts. Den Stil
/// setzt die Seite (`.buttonStyle`).
struct BildWaehlen: View {
    let gelesen: @MainActor ([String]) -> Void
    @State private var auswahl: PhotosPickerItem?

    var body: some View {
        PhotosPicker(selection: $auswahl, matching: .images, preferredItemEncoding: .current) {
            Text(Anzeige.bildWaehlen)
        }
        .onChange(of: auswahl) { _, item in
            guard let item else { return }
            auswahl = nil
            Task { gelesen(await QrAusBild.texte(aus: item)) }
        }
    }
}

/// Liest die QR-Codes eines gewählten Bilds (Vision, `VNDetectBarcodesRequest`).
enum QrAusBild {
    static func texte(aus item: PhotosPickerItem) async -> [String] {
        guard let daten = try? await item.loadTransferable(type: Data.self) else { return [] }
        return await Task.detached(priority: .userInitiated) { QrAusBild.texte(aus: daten) }.value
    }

    /// Texte aller QR-Codes in `daten` (JPEG, HEIC, PNG …), mit der Drehung aus den Metadaten; die
    /// längere Kante höchstens 3000 Pixel (Bildschirmfotos bleiben, Kamerafotos werden kleiner).
    nonisolated static func texte(aus daten: Data) -> [String] {
        guard let quelle = CGImageSourceCreateWithData(daten as CFData, nil) else { return [] }
        let optionen: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 3000,
        ]
        guard let bild = CGImageSourceCreateThumbnailAtIndex(quelle, 0, optionen as CFDictionary)
        else { return [] }
        let anfrage = VNDetectBarcodesRequest()
        anfrage.symbologies = [.qr]
        do {
            try VNImageRequestHandler(cgImage: bild, options: [:]).perform([anfrage])
        } catch {
            return []
        }
        return (anfrage.results ?? []).compactMap(\.payloadStringValue)
    }
}
