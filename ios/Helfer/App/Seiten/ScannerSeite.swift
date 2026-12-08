@preconcurrency import AVFoundation
import HelferKern
import SwiftUI
import Vision
import VisionKit

/// Scanner über den ganzen Bildschirm (Spec „Ortung im Hintergrund“, „Scanner“):
/// `DataScannerViewController` (VisionKit), Rückfall `AVCaptureMetadataOutput`. Meldet den ersten
/// QR-Code mit Text; ob er eine Helfer-Einladung oder ein Org-QR ist, entscheidet der Kern
/// (`deuteHelferLink`, `deuteOrgLink`) im Modell. Für die Sichtung (LLH-2445) liest er auch die
/// Barcodes der Patiententaschen (`Scanart.taschen`) und steht eingebettet ohne eigenes Schließen.
struct ScannerSeite: View {
    let gefunden: @MainActor (String) -> Void
    let abbrechen: @MainActor () -> Void
    /// Satz unter dem Sucher.
    var hinweis = "QR-Code der Einsatzleitung in den Rahmen halten"
    var symbologien: Scanart = .qr
    /// Eigener Schließknopf oben rechts (Vollbild); eingebettet schließt die Seite darum.
    var mitSchliessen = true
    /// Mit Angabe steht unten „Bild wählen“ (QR-Code aus einem Bild, LLH-2530), auch wenn die
    /// Kamera nicht geht; gemeldet werden die Texte der QR-Codes im Bild.
    var bild: (@MainActor ([String]) -> Void)?

    @State private var kamera: Kamerastand = .pruefen

    enum Kamerastand { case pruefen, visionKit, avFoundation, verweigert }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch kamera {
            case .pruefen:
                ProgressView().tint(.white)
            case .visionKit:
                VisionScanner(gefunden: gefunden, art: symbologien).ignoresSafeArea()
            case .avFoundation:
                KameraScanner(gefunden: gefunden, art: symbologien).ignoresSafeArea()
            case .verweigert:
                VStack(spacing: LifelineAbstand.abstandKomfortabelMd) {
                    Image(systemName: "camera.fill")
                        .font(.largeTitle)
                        .foregroundStyle(Farbe.gedaempft)
                    Text("Die Kamera ist für Lifeline Helfer nicht freigegeben.")
                        .schrift(Stil.kartentitel, relativeTo: .headline)
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                    Text(
                        bild == nil
                            ? "Einstellungen → Lifeline Helfer → Kamera. Oder von Hand: „Adresse eingeben“ oder „Code eingeben“ im Menü."
                            : "Einstellungen → Lifeline Helfer → Kamera. Oder „\(Anzeige.bildWaehlen)“, oder von Hand: „Adresse eingeben“ oder „Code eingeben“ im Menü."
                    )
                        .schrift(Stil.klein, relativeTo: .subheadline)
                        .foregroundStyle(Farbe.gedaempft)
                        .multilineTextAlignment(.center)
                }
                .padding(LifelineAbstand.seitenrinneBreit)
            }
            VStack {
                HStack {
                    Spacer()
                    if mitSchliessen {
                        Button {
                            abbrechen()
                        } label: {
                            Image(systemName: "xmark")
                                .font(.title2.weight(.semibold))
                                .frame(width: 48, height: 48)
                        }
                        .foregroundStyle(.white)
                        .modifier(Schliessknopf())
                        .accessibilityLabel("Schließen")
                        .accessibilityIdentifier("scanner-schliessen")
                    }
                }
                Spacer()
                if kamera == .visionKit || kamera == .avFoundation {
                    Text(hinweis)
                        .schrift(Stil.text, relativeTo: .body)
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .padding(LifelineAbstand.abstandKomfortabelSm)
                        .background(.black.opacity(0.55), in: eckig)
                }
                if let bild {
                    BildWaehlen(gelesen: bild)
                        .buttonStyle(Nebenknopfstil(farbe: .white))
                        .background(.black.opacity(0.55), in: eckig)
                        .accessibilityIdentifier("bild-waehlen")
                }
            }
            .padding(LifelineAbstand.seitenrinneBreit)
        }
        .task { kamera = await Self.pruefeKamera() }
    }

    /// Kamera erst nach Zustimmung; VisionKit, wo es geht, sonst AVFoundation.
    private static func pruefeKamera() async -> Kamerastand {
        if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .video)
        }
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
            return .verweigert
        }
        if DataScannerViewController.isSupported, DataScannerViewController.isAvailable {
            return .visionKit
        }
        return AVCaptureDevice.default(for: .video) == nil ? .verweigert : .avFoundation
    }
}

/// Schließknopf: ab iOS 26 Glas, davor eine dunkle Fläche.
private struct Schliessknopf: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular.interactive(), in: Circle())
        } else {
            content.background(.black.opacity(0.55), in: Circle())
        }
    }
}

/// Was der Scanner liest: nur QR (Einladungen, Org-QR) oder dazu die Barcodes der
/// Patiententaschen (Code 128, Code 39, EAN, DataMatrix, PDF417, Aztec).
enum Scanart: Sendable {
    case qr, taschen

    var vision: [VNBarcodeSymbology] {
        switch self {
        case .qr: [.qr]
        case .taschen: [.qr, .code128, .code39, .ean13, .ean8, .dataMatrix, .pdf417, .aztec, .itf14, .i2of5]
        }
    }

    var metadaten: [AVMetadataObject.ObjectType] {
        switch self {
        case .qr: [.qr]
        case .taschen: [.qr, .code128, .code39, .ean13, .ean8, .dataMatrix, .pdf417, .aztec, .itf14, .interleaved2of5]
        }
    }
}

/// QR-Scan mit VisionKit.
private struct VisionScanner: UIViewControllerRepresentable {
    let gefunden: @MainActor (String) -> Void
    let art: Scanart

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: art.vision)],
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: true,
            isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        if !scanner.isScanning { try? scanner.startScanning() }
    }

    static func dismantleUIViewController(
        _ scanner: DataScannerViewController, coordinator: Coordinator
    ) {
        scanner.stopScanning()
    }

    func makeCoordinator() -> Coordinator { Coordinator(gefunden: gefunden) }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        private let gefunden: @MainActor (String) -> Void
        private var fertig = false

        init(gefunden: @escaping @MainActor (String) -> Void) {
            self.gefunden = gefunden
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            guard !fertig else { return }
            for item in addedItems {
                if case .barcode(let code) = item, let text = code.payloadStringValue {
                    fertig = true
                    gefunden(text)
                    return
                }
            }
        }
    }
}

/// Rückfall ohne VisionKit: `AVCaptureSession` mit `AVCaptureMetadataOutput` für QR.
private struct KameraScanner: UIViewControllerRepresentable {
    let gefunden: @MainActor (String) -> Void
    let art: Scanart

    func makeUIViewController(context: Context) -> KameraController {
        KameraController(gefunden: gefunden, art: art)
    }

    func updateUIViewController(_ controller: KameraController, context: Context) {}

    static func dismantleUIViewController(_ controller: KameraController, coordinator: ()) {
        controller.stoppe()
    }
}

/// Die Aufnahmesitzung läuft auf einer eigenen Warteschlange (Apple: `startRunning` blockiert).
private final class Aufnahme: @unchecked Sendable {
    let sitzung = AVCaptureSession()
    let warteschlange = DispatchQueue(label: "dev.rubeen.lifeline.helfer.kamera")

    func starte() { warteschlange.async { self.sitzung.startRunning() } }
    func stoppe() { warteschlange.async { self.sitzung.stopRunning() } }
}

private final class KameraController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let gefunden: @MainActor (String) -> Void
    private let aufnahme = Aufnahme()
    private var vorschau: AVCaptureVideoPreviewLayer?
    private var fertig = false
    private let art: Scanart

    init(gefunden: @escaping @MainActor (String) -> Void, art: Scanart) {
        self.gefunden = gefunden
        self.art = art
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) wird nicht verwendet") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let sitzung = aufnahme.sitzung
        guard let geraet = AVCaptureDevice.default(for: .video),
            let eingang = try? AVCaptureDeviceInput(device: geraet),
            sitzung.canAddInput(eingang)
        else { return }
        sitzung.addInput(eingang)
        let ausgang = AVCaptureMetadataOutput()
        guard sitzung.canAddOutput(ausgang) else { return }
        sitzung.addOutput(ausgang)
        ausgang.setMetadataObjectsDelegate(self, queue: .main)
        ausgang.metadataObjectTypes = art.metadaten.filter(ausgang.availableMetadataObjectTypes.contains)
        let ebene = AVCaptureVideoPreviewLayer(session: sitzung)
        ebene.videoGravity = .resizeAspectFill
        view.layer.addSublayer(ebene)
        vorschau = ebene
        aufnahme.starte()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        vorschau?.frame = view.bounds
    }

    func stoppe() { aufnahme.stoppe() }

    nonisolated func metadataOutput(
        _ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        let text = metadataObjects.lazy
            .compactMap { ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }
            .first
        guard let text else { return }
        // Die Warteschlange des Delegates ist `.main`.
        MainActor.assumeIsolated {
            guard !fertig else { return }
            fertig = true
            aufnahme.stoppe()
            gefunden(text)
        }
    }
}
