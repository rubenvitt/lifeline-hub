// Nur der Teil von `qrcode` (1.5.4), den `src/daten/qr.ts` nutzt; das Paket bringt keine Typen mit.
declare module 'qrcode' {
  interface BitMatrix {
    size: number;
    get(zeile: number, spalte: number): number | boolean;
  }
  const QRCode: {
    create(
      text: string,
      optionen?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
    ): { modules: BitMatrix };
  };
  export default QRCode;
}
