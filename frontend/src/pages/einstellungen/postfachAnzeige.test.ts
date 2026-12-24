import { describe, expect, it } from 'vitest';
import { auswahlText, auswahlVon, base64Von, isFreitextFeld, ortZeile } from './postfachAnzeige';

describe('postfachAnzeige (LLH-1195)', () => {
  it('bietet das Profil als Auswahl an, andere Felder bleiben frei', () => {
    expect(auswahlVon('postfach', 'profil')?.map((o) => o.value)).toEqual([
      'freitext',
      'normalform',
      'fireboard',
      'fe2',
    ]);
    expect(auswahlVon('postfach', 'host')).toBeUndefined();
    expect(auswahlVon('divera', 'profil')).toBeUndefined();
  });

  it('zeigt das Wort der Auswahl, einen unbekannten Wert unverändert', () => {
    expect(auswahlText('postfach', 'profil', 'fireboard')).toBe('Anhang Fireboard (XML/JSON)');
    expect(auswahlText('postfach', 'profil', 'mau')).toBe('mau');
  });

  it('erkennt die Bezeichnungen des Freitexts', () => {
    expect(isFreitextFeld('freitext_stichwort')).toBe(true);
    expect(isFreitextFeld('profil')).toBe(false);
  });

  it('setzt den Ort aus Straße, PLZ und Gemeinde, sonst aus dem Text', () => {
    expect(
      ortZeile({ strasse: 'Hauptstraße', hausnummer: '12', plz: '12345', gemeinde: 'Musterstadt' }),
    ).toBe('Hauptstraße 12, 12345 Musterstadt');
    expect(ortZeile({ gemeinde: 'Musterstadt' })).toBe('Musterstadt');
    expect(ortZeile({ text: ' Marktplatz ' })).toBe('Marktplatz');
    expect(ortZeile({})).toBeNull();
  });

  it('kodiert Bytes als Base64, auch 8-Bit und über einen Block hinaus', () => {
    expect(base64Von(new Uint8Array([0xe4, 0x0a, 0xff]))).toBe('5Ar/');
    const gross = new Uint8Array(0x8000 * 2 + 3).fill(0x41);
    expect(atob(base64Von(gross))).toHaveLength(gross.length);
  });
});
