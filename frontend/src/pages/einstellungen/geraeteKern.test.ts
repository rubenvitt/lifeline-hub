import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { mitVorgehenderGeraeteuhr } from '../../test/vorgehendeUhr';
import {
  codeGruppiert,
  endeFehler,
  istBeendet,
  OHNE_STELLE,
  sperrSatz,
  stelleIdAusWahl,
  stellenFeldVon,
  stellenOptionen,
  verlaengernVorbelegung,
} from './geraeteKern';

const JETZT = dayjs('2026-10-04T12:00:00Z');

describe('geraeteKern (LFH-892)', () => {
  it('nimmt die Stellenart aus der Übersicht des Servers', () => {
    const ansichten = [
      {
        ansicht: 'uhs-tablet' as const,
        stellenart: 'uhs' as const,
        stelle_pflicht: true,
        rechte: [],
      },
      { ansicht: 'lagemonitor' as const, stellenart: null, stelle_pflicht: false, rechte: [] },
      {
        ansicht: 'verpflegung' as const,
        stellenart: 'verpflegungsstelle' as const,
        stelle_pflicht: false,
        rechte: [],
      },
    ];
    expect(stellenFeldVon(ansichten, 'uhs-tablet')).toEqual({ art: 'uhs', pflicht: true });
    expect(stellenFeldVon(ansichten, 'lagemonitor')).toBeNull();
    // Wahlweise Stelle (LLH-1048 Teil II): das Feld steht, aber ohne Pflicht.
    expect(stellenFeldVon(ansichten, 'verpflegung')).toEqual({
      art: 'verpflegungsstelle',
      pflicht: false,
    });
    // Nicht angeboten (noch nicht verfügbar) oder nichts gewählt: keine Stelle.
    expect(stellenFeldVon(ansichten, 'betreuungsstelle')).toBeNull();
    expect(stellenFeldVon(ansichten, undefined)).toBeNull();
  });

  it('macht aus der Wahl die `stelle_id` des Servers; „ohne Stelle“ ist `null` (LLH-1048)', () => {
    const wahlweise = { art: 'verpflegungsstelle' as const, pflicht: false };
    const pflicht = { art: 'uhs' as const, pflicht: true };
    expect(stelleIdAusWahl(wahlweise, OHNE_STELLE)).toBeNull();
    expect(stelleIdAusWahl(wahlweise, 9)).toBe(9);
    expect(stelleIdAusWahl(wahlweise, undefined)).toBeNull();
    expect(stelleIdAusWahl(pflicht, 1)).toBe(1);
    // Ohne Feld (Lagemonitor) geht keine Stelle hinaus, auch keine liegengebliebene.
    expect(stelleIdAusWahl(null, 1)).toBeNull();
  });

  it('bietet je Stellenart nur Stellen an, die der Server annimmt', () => {
    const quellen = {
      uhs: [
        { id: 1, bezeichnung: 'UHS Nord', status: 'aktiv' },
        { id: 2, bezeichnung: 'UHS Süd', status: 'aufgeloest' },
        { id: 3, bezeichnung: 'UHS Ost', status: 'geplant', storniert_at: '2026-10-08 10:00:00' },
      ],
      betreuungsstellen: [
        { id: 4, bezeichnung: 'Turnhalle' },
        { id: 5, bezeichnung: 'Schule', storniert_at: '2026-10-08 10:00:00' },
      ],
      bereitstellungsraeume: [
        { id: 6, bezeichnung: 'BR 1', status: 'geplant' },
        { id: 7, bezeichnung: 'BR 2', status: 'aufgeloest' },
      ],
      abschnitte: [{ id: 8, name: 'EA Nord' }],
      verpflegungsstellen: [
        { id: 9, bezeichnung: 'Feldküche', status: 'geplant' },
        { id: 10, bezeichnung: 'Alte Küche', status: 'aufgeloest' },
      ],
      einheiten: [
        { id: 11, name: 'Fußtrupp 1', funkrufname: 'Rotkreuz Musterstadt 74/1' },
        { id: 12, name: 'Melder', funkrufname: null },
      ],
    };
    expect(stellenOptionen(quellen, 'uhs')).toEqual([{ value: 1, label: 'UHS Nord' }]);
    expect(stellenOptionen(quellen, 'betreuungsstelle')).toEqual([
      { value: 4, label: 'Turnhalle' },
    ]);
    expect(stellenOptionen(quellen, 'bereitstellungsraum')).toEqual([{ value: 6, label: 'BR 1' }]);
    expect(stellenOptionen(quellen, 'einsatzabschnitt')).toEqual([{ value: 8, label: 'EA Nord' }]);
    expect(stellenOptionen(quellen, 'verpflegungsstelle')).toEqual([
      { value: 9, label: 'Feldküche' },
    ]);
    // LLH-1579: aktive Einheiten (der Server liefert nur sie), mit Funkrufnamen, wo gepflegt.
    expect(stellenOptionen(quellen, 'einheit')).toEqual([
      { value: 11, label: 'Fußtrupp 1 (Rotkreuz Musterstadt 74/1)' },
      { value: 12, label: 'Melder' },
    ]);
    expect(stellenOptionen({}, 'uhs')).toEqual([]);
  });

  it('lässt eine laufende Kopplung bearbeitbar, eine abgelaufene oder widerrufene nicht (LFH-1143)', () => {
    expect(istBeendet({ status: 'wartend' })).toBe(false);
    expect(istBeendet({ status: 'aktiv' })).toBe(false);
    expect(istBeendet({ status: 'abgelaufen' })).toBe(true);
    expect(istBeendet({ status: 'widerrufen' })).toBe(true);
  });

  it('nennt gesperrte Module der gewählten Ansicht, sonst nichts', () => {
    const sperren = [
      { ansicht: 'uhs-tablet' as const, gesperrte_module: ['personen'] },
      { ansicht: 'lagemonitor' as const, gesperrte_module: ['etb', 'lagekarte'] },
    ];
    const name = (k: string) => k.toUpperCase();
    expect(sperrSatz(sperren, undefined, name)).toBeNull();
    expect(sperrSatz(sperren, 'uhs-laptop', name)).toBeNull();
    expect(sperrSatz(sperren, 'uhs-tablet', name)).toBe(
      'PERSONEN für gekoppelte Geräte gesperrt – fehlt auf dem UHS-Tablet',
    );
    expect(sperrSatz(sperren, 'lagemonitor', name)).toBe(
      'ETB, LAGEKARTE für gekoppelte Geräte gesperrt – fehlen auf dem Lagemonitor',
    );
  });

  it('gruppiert den Code zum Vorlesen, lässt fremde Längen stehen', () => {
    expect(codeGruppiert('ABCD1234')).toBe('ABCD-1234');
    expect(codeGruppiert('ABC')).toBe('ABC');
  });

  it('belegt das Verlängern mit 24 Stunden auf die Minute vor', () => {
    expect(verlaengernVorbelegung(JETZT.add(30, 'second')).toISOString()).toBe(
      '2026-10-05T12:00:00.000Z',
    );
  });

  it('prüft das Ende wie der Server: Zukunft, höchstens 72 Stunden', () => {
    expect(endeFehler(null, JETZT)).toBe('Ende angeben');
    expect(endeFehler(JETZT, JETZT)).toBe('Das Ende muss in der Zukunft liegen');
    expect(endeFehler(JETZT.add(72, 'hour'), JETZT)).toBeNull();
    expect(endeFehler(JETZT.add(72, 'hour').add(1, 'minute'), JETZT)).toBe(
      'Höchstens 72 Stunden ab jetzt',
    );
  });
});

describe('geraeteKern ohne `jetzt` nach der Serveruhr (LLH-2417)', () => {
  // Das Gerät geht 5 min vor; der Server prüft nach seiner Uhr.
  mitVorgehenderGeraeteuhr(JETZT.valueOf());

  it('ein Ende 2 min nach der Serverzeit liegt in der Zukunft', () => {
    expect(endeFehler(JETZT.add(2, 'minute'))).toBeNull();
  });

  it('die Vorbelegung zählt 24 Stunden ab der Serverzeit', () => {
    expect(verlaengernVorbelegung().toISOString()).toBe('2026-10-05T12:00:00.000Z');
  });
});
