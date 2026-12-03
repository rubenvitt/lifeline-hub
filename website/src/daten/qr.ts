/**
 * QR-Codes beim Bauen (LLH-2385): aus dem Paket `qrcode` nur die Matrix, das SVG zeichnet
 * `components/QrCode.astro`. Kein Dienst und kein Skript im Browser.
 */
import QRCode from 'qrcode';

/** Ruhezone in Modulen (ISO/IEC 18004 verlangt 4). */
const RUHEZONE = 4;

export interface QrMatrix {
  /** Kantenlänge in Modulen samt Ruhezone. */
  groesse: number;
  /** SVG-Pfad aller dunklen Module, ein Quadrat je Modul. */
  pfad: string;
}

export function qrMatrix(text: string): QrMatrix {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  let pfad = '';
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (modules.get(y, x)) pfad += `M${x + RUHEZONE} ${y + RUHEZONE}h1v1h-1z`;
    }
  }
  return { groesse: n + 2 * RUHEZONE, pfad };
}
