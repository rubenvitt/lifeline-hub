import Foundation
import ImageIO
import Vision

/// Liest die QR-Codes eines Bilds mit Vision auf dem Handy (`VNDetectBarcodesRequest`): für „Bild
/// wählen“ (LLH-2530) und die Teilen-Erweiterung (LLH-2531). Das Bild verlässt das Gerät nicht und
/// wird nicht gespeichert.
enum QrLeser {
    /// Texte aller QR-Codes in `daten` (JPEG, HEIC, PNG …), mit der Drehung aus den Metadaten; die
    /// längere Kante höchstens 3000 Pixel (Bildschirmfotos bleiben, Kamerafotos werden kleiner).
    /// Leer: keiner gefunden oder Bild nicht lesbar.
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
