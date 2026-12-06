import { describe, expect, it } from 'vitest';
import {
  evakuiertText,
  freiePlaetze,
  inBetreuung,
  istVoll,
  kennzahlTeile,
  kennzahlText,
  mengeText,
  namentlichTeile,
  personenZahl,
  volleStellen,
} from './betreuungText';
import { evakuierungKennzahl } from './evakuierungKennzahl';

/** Schmales geschütztes Leerzeichen — als Literal, nicht aus der Datei zurückgelesen. */
const T = ' ';

describe('betreuungText (LFH-639)', () => {
  it('trennt Tausender mit schmalem geschütztem Leerzeichen', () => {
    expect(personenZahl(0)).toBe('0');
    expect(personenZahl(640)).toBe('640');
    expect(personenZahl(1320)).toBe(`1${T}320`);
    expect(personenZahl(1234567)).toBe(`1${T}234${T}567`);
  });

  it('kennzeichnet geschätzte Mengen mit ≈, gezählte nicht', () => {
    expect(mengeText(640, 'geschaetzt')).toBe('≈ 640');
    expect(mengeText(640, 'gezaehlt')).toBe('640');
  });

  it('„N · von M geplant", ohne Meldung „keine Meldung" statt 0', () => {
    expect(
      evakuiertText({
        plan_personen: 1850,
        plan_erhebung: 'gezaehlt',
        stand: { id: 1, evakuiert: 1320, erhebung: 'gezaehlt', zeitpunkt_at: 'x' },
      }),
    ).toBe(`1${T}320 · von 1${T}850 geplant`);
    expect(
      evakuiertText({ plan_personen: 640, plan_erhebung: 'geschaetzt', stand: undefined }),
    ).toBe('keine Meldung · von ≈ 640 geplant');
    // Eine gemeldete 0 ist eine Zahl, keine fehlende Meldung.
    expect(
      evakuiertText({
        plan_personen: 640,
        plan_erhebung: 'gezaehlt',
        stand: { id: 1, evakuiert: 0, erhebung: 'geschaetzt', zeitpunkt_at: 'x' },
      }),
    ).toBe('≈ 0 · von 640 geplant');
    // Nicht gedeckelt.
    expect(
      evakuiertText({
        plan_personen: 640,
        plan_erhebung: 'gezaehlt',
        stand: { id: 1, evakuiert: 700, erhebung: 'gezaehlt', zeitpunkt_at: 'x' },
      }),
    ).toBe('700 · von 640 geplant');
  });

  it('freie Plätze nur mit Kapazität und Meldung, nie negativ (LLH-1044)', () => {
    expect(freiePlaetze({ kapazitaet_personen: undefined, belegung: undefined })).toBeNull();
    expect(
      freiePlaetze({
        kapazitaet_personen: undefined,
        belegung: { id: 1, belegt: 40, zeitpunkt_at: 'x' },
      }),
    ).toBeNull();
    expect(freiePlaetze({ kapazitaet_personen: 150, belegung: undefined })).toBeNull();
    expect(
      freiePlaetze({
        kapazitaet_personen: 150,
        belegung: { id: 1, belegt: 89, zeitpunkt_at: 'x' },
      }),
    ).toBe(61);
    expect(
      freiePlaetze({
        kapazitaet_personen: 150,
        belegung: { id: 1, belegt: 170, zeitpunkt_at: 'x' },
      }),
    ).toBe(0);
  });

  it('in Betreuung: Summe der Meldungen, ohne jede Meldung null (LLH-1044)', () => {
    const b = (belegt: number) => ({ id: 1, belegt, zeitpunkt_at: 'x' });
    expect(inBetreuung([])).toBeNull();
    expect(inBetreuung([{ belegung: undefined }])).toBeNull();
    expect(inBetreuung([{ belegung: b(0) }])).toBe(0);
    expect(inBetreuung([{ belegung: b(40) }, { belegung: undefined }, { belegung: b(12) }])).toBe(
      52,
    );
  });

  it('volle Stellen: „voll" und „überbelegt" zählen, „fast voll" und Stellen ohne Einstufung nicht (LFH-678)', () => {
    const b = (belegt: number) => ({ id: 1, belegt, zeitpunkt_at: 'x' });
    expect(volleStellen([])).toBe(0);
    expect(
      volleStellen([
        { kapazitaet_personen: 150, belegung: b(150) }, // voll
        { kapazitaet_personen: 150, belegung: b(170) }, // überbelegt
        { kapazitaet_personen: 150, belegung: b(140) }, // fast voll — kein Alarm
        { kapazitaet_personen: 150, belegung: b(89) },
        { kapazitaet_personen: 150, belegung: undefined }, // keine Meldung
        { kapazitaet_personen: undefined, belegung: b(400) }, // ohne Kapazität keine Einstufung
        { kapazitaet_personen: 0, belegung: b(3) }, // Kapazität 0: `auslastung` stuft nicht ein
      ]),
    ).toBe(2);
  });

  it('istVoll ist die Regel des Zählers: voll und überbelegt ja, fast voll und ohne Einstufung nein (LLH-2464)', () => {
    const b = (belegt: number) => ({ id: 1, belegt, zeitpunkt_at: 'x' });
    expect(istVoll({ kapazitaet_personen: 150, belegung: b(150) })).toBe(true);
    expect(istVoll({ kapazitaet_personen: 150, belegung: b(170) })).toBe(true);
    expect(istVoll({ kapazitaet_personen: 150, belegung: b(140) })).toBe(false);
    expect(istVoll({ kapazitaet_personen: 150, belegung: undefined })).toBe(false);
    expect(istVoll({ kapazitaet_personen: undefined, belegung: b(400) })).toBe(false);
  });

  it('Kennzahltext: ≈ bei geschätztem Anteil, Bezirke ohne Meldung ausgewiesen, keine Kennzahl benannt', () => {
    expect(
      kennzahlText({
        evakuiert: 1320,
        geplant: 1850,
        bezirke: 2,
        ohneMeldung: 0,
        geschaetzt: false,
      }),
    ).toBe(`1${T}320 · von 1${T}850 geplant`);
    expect(
      kennzahlText({ evakuiert: 600, geplant: 1850, bezirke: 2, ohneMeldung: 1, geschaetzt: true }),
    ).toBe(`≈ 600 · von 1${T}850 geplant · 1 ohne Meldung`);
    expect(
      kennzahlText({
        evakuiert: null,
        geplant: 640,
        bezirke: 1,
        ohneMeldung: 1,
        geschaetzt: false,
      }),
    ).toBe('keine Meldung · von 640 geplant · 1 ohne Meldung');
    expect(kennzahlText(null)).toBe('keine geplante Evakuierung');
  });

  it('Kennzahltext ohne Meldung: eine geschätzte Plangröße bleibt gekennzeichnet (≈ an M)', () => {
    // Ist eine beteiligte Plangröße geschätzt, trägt die Kennzahl ≈ — auch ohne gemeldeten Stand.
    expect(
      kennzahlText({
        evakuiert: null,
        geplant: 1850,
        bezirke: 1,
        ohneMeldung: 1,
        geschaetzt: true,
      }),
    ).toBe(`keine Meldung · von ≈ 1${T}850 geplant · 1 ohne Meldung`);
  });

  it('Kennzahltext „nur Plan geschätzt": der Vorgabeweg des Anlegen-Dialogs, noch ohne Stand', () => {
    // Zusammengesetzt statt als Flag: nur so ist „nur die Plangröße ist geschätzt" ausdrückbar.
    const k = evakuierungKennzahl([
      {
        raeumung: 'angeordnet',
        storniert_at: undefined,
        plan_personen: 1850,
        plan_erhebung: 'geschaetzt',
        stand: undefined,
      },
    ]);
    expect(kennzahlText(k)).toBe(`keine Meldung · von ≈ 1${T}850 geplant · 1 ohne Meldung`);
    // Gegenstück: gezählte Plangröße ohne Stand trägt kein ≈.
    const gezaehlt = evakuierungKennzahl([
      {
        raeumung: 'angeordnet',
        storniert_at: undefined,
        plan_personen: 1850,
        plan_erhebung: 'gezaehlt',
        stand: undefined,
      },
    ]);
    expect(kennzahlText(gezaehlt)).toBe(`keine Meldung · von 1${T}850 geplant · 1 ohne Meldung`);
  });

  // Dashboard-Zelle und Blockkopf lesen EINE Formatierung. Die Zelle zeigt N als Wert und den
  // Rest als Notiz; ohne Meldung ist N `null` (die Zelle setzt „—", nie 0).
  describe('kennzahlTeile (LFH-607)', () => {
    it('gezählt: N als Wert, „von M geplant" als Notiz', () => {
      expect(
        kennzahlTeile({
          evakuiert: 1320,
          geplant: 1850,
          bezirke: 2,
          ohneMeldung: 0,
          geschaetzt: false,
        }),
      ).toEqual({ evakuiert: `1${T}320`, notiz: `von 1${T}850 geplant` });
    });

    it('geschätzt mit N: ≈ an N, Bezirke ohne Meldung in der Notiz', () => {
      expect(
        kennzahlTeile({
          evakuiert: 600,
          geplant: 1850,
          bezirke: 2,
          ohneMeldung: 1,
          geschaetzt: true,
        }),
      ).toEqual({ evakuiert: '≈ 600', notiz: `von 1${T}850 geplant · 1 ohne Meldung` });
    });

    it('ohne jede Meldung: N ist null, nie 0; ≈ wandert an M', () => {
      expect(
        kennzahlTeile({
          evakuiert: null,
          geplant: 640,
          bezirke: 1,
          ohneMeldung: 1,
          geschaetzt: true,
        }),
      ).toEqual({ evakuiert: null, notiz: 'von ≈ 640 geplant · 1 ohne Meldung' });
      expect(
        kennzahlTeile({
          evakuiert: null,
          geplant: 640,
          bezirke: 1,
          ohneMeldung: 1,
          geschaetzt: false,
        }),
      ).toEqual({ evakuiert: null, notiz: 'von 640 geplant · 1 ohne Meldung' });
    });

    it('Evakuierte über Plan werden nicht gedeckelt', () => {
      expect(
        kennzahlTeile({
          evakuiert: 700,
          geplant: 640,
          bezirke: 1,
          ohneMeldung: 0,
          geschaetzt: false,
        }).evakuiert,
      ).toBe('700');
    });
  });
});

describe('namentlichTeile (LFH-674, design.md D7)', () => {
  it('„davon namentlich n" neben einer gemeldeten Belegung', () => {
    expect(namentlichTeile(2, true)).toEqual({ wort: 'davon namentlich', zahl: '2' });
  });

  it('ohne Belegungsmeldung entfällt „davon" — es gibt keine Menge, von der es ein Teil wäre', () => {
    expect(namentlichTeile(2, false)).toEqual({ wort: 'namentlich', zahl: '2' });
  });

  it('bei 0 oder ohne Auskunft steht nichts', () => {
    expect(namentlichTeile(0, true)).toBeNull();
    expect(namentlichTeile(undefined, true)).toBeNull();
  });

  it('große Zahlen tragen den Tausendertrenner wie jede Personenzahl', () => {
    expect(namentlichTeile(1320, true)?.zahl).toBe(personenZahl(1320));
  });
});
