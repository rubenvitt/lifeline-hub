import { describe, expect, it } from 'vitest';
import type { UebungEinlage } from '../../../api/types';
import { ausgabeWahl, empfaenger, gruppiere, naechsteEinlage, vorgabeAusgabe } from './regieModell';

const e = (nr: number, at_ms: number, rest: Partial<UebungEinlage> = {}): UebungEinlage => ({
  nr,
  at_ms,
  channel: 'funk',
  from: { role: 'UHS 1' },
  text: '',
  expect: [],
  state: 'offen',
  output: 'sprechzettel',
  ...rest,
});

describe('regieModell (LLH-2717)', () => {
  it('teilt nach der Uhr: fällig bis einschließlich jetzt, kommend danach', () => {
    const g = gruppiere(
      [
        e(4, 120_000),
        e(1, 0, { state: 'eingespielt', done_at: '2026-12-29T10:00:00Z' }),
        e(3, 60_000),
        e(2, 60_000),
        e(5, 0, { state: 'uebersprungen', done_at: '2026-12-29T10:01:00Z' }),
      ],
      60_000,
    );
    expect(g.faellig.map((x) => x.nr)).toEqual([2, 3]);
    expect(g.kommend.map((x) => x.nr)).toEqual([4]);
    // Zuletzt erledigt zuerst.
    expect(g.gelaufen.map((x) => x.nr)).toEqual([5, 1]);
  });

  it('nächste Einlage ist die erste kommende', () => {
    expect(naechsteEinlage([e(1, 0), e(2, 90_000), e(3, 30_000)], 10_000)?.nr).toBe(3);
    expect(naechsteEinlage([e(1, 0)], 10_000)).toBeUndefined();
  });

  it('Vorgabe der Ausgabe wie im Server; die Vorgabe geht als null', () => {
    expect(vorgabeAusgabe(false, 'funk')).toBe('sprechzettel');
    expect(vorgabeAusgabe(false, 'digital')).toBe('digital');
    expect(vorgabeAusgabe(true, 'funk')).toBe('digital');
    expect(ausgabeWahl('digital', 'sprechzettel')).toBe('digital');
    expect(ausgabeWahl('sprechzettel', 'sprechzettel')).toBeNull();
  });

  it('ohne Empfänger die Einsatzleitung', () => {
    expect(empfaenger({ to: null })).toBe('Einsatzleitung');
    expect(empfaenger({ to: ' ' })).toBe('Einsatzleitung');
    expect(empfaenger({ to: 'Abschnitt Nord' })).toBe('Abschnitt Nord');
  });
});
