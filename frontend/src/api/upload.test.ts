import { describe, expect, it } from 'vitest';
import { ERFASSUNG_ACCEPT, UPLOAD_MAX_GROESSE, UPLOAD_TIMEOUT_MS } from './upload';

// Spiegel der Server-Werte ohne Codegen, gegen handgeschriebene Literale gepinnt.
describe('Upload-Konstanten', () => {
  it('spiegelt MAX_GROESSE (25 MiB) aus crates/lifeline-fachmodule/src/anhang/mod.rs', () => {
    expect(UPLOAD_MAX_GROESSE).toBe(26_214_400);
  });

  it('gibt der Antwort nach dem letzten Byte 120 s (Virenscan von 25 MiB)', () => {
    expect(UPLOAD_TIMEOUT_MS).toBe(120_000);
  });

  it('spiegelt ERLAUBTE_MIME_ERFASSUNG: Kamerabilder samt HEIC/HEIF und PDF, sonst nichts', () => {
    expect(ERFASSUNG_ACCEPT).toBe('.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf');
  });
});
