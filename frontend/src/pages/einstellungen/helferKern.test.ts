import { describe, expect, it } from 'vitest';
import type {
  EinsatzPersonal,
  HelferAnzeige,
  HelferUebersicht,
  Qualifikation,
} from '../../api/types';
import {
  alleBestaetigenKoerper,
  EINLADUNG_VORGABE_MINUTEN,
  findTracker,
  funktionVorgabe,
  kraftVorgabe,
  namensTreffer,
  helferGruppe,
  sortHelfer,
  suggestPerson,
  teileAlleBestaetigen,
} from './helferKern';

const helfer = (id: number, state: HelferAnzeige['state'], created_at: string, extra = {}) =>
  ({
    id,
    state,
    created_at,
    display_name: `Kraft ${id}`,
    expires_at: '2026-11-25 20:00:00',
    is_tracker: false,
    paused: false,
    person_requested: false,
    wants_tracking: true,
    ...extra,
  }) as HelferAnzeige;

describe('Helfer der Leitung (Helfer-App)', () => {
  it('ordnet „Wartet“ vor „Angemeldet“ vor „Beendet“, je Gruppe nach dem Anmelden', () => {
    const liste = [
      helfer(1, 'beendet', '2026-11-25 08:00:00'),
      helfer(2, 'aktiv', '2026-11-25 09:00:00'),
      helfer(3, 'unbestaetigt', '2026-11-25 10:00:00'),
      helfer(4, 'abgelehnt', '2026-11-25 07:00:00'),
      helfer(5, 'aktiv', '2026-11-25 08:30:00'),
      helfer(6, 'unbestaetigt', '2026-11-25 09:30:00'),
    ];
    expect(sortHelfer(liste).map((h) => h.id)).toEqual([6, 3, 5, 2, 4, 1]);
    // Die Eingabe bleibt, wie sie war.
    expect(liste.map((h) => h.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('nennt die Gruppe eines Zustands', () => {
    expect(helferGruppe('unbestaetigt')).toBe('wartet');
    expect(helferGruppe('aktiv')).toBe('angemeldet');
    expect(helferGruppe('abgelehnt')).toBe('beendet');
    expect(helferGruppe('beendet')).toBe('beendet');
  });

  it('schlägt die Person mit gleichem Namen vor, ohne Groß- und Kleinschreibung', () => {
    const kraefte = [
      { id: 1, name: 'Anna Berg' },
      { id: 2, name: 'Max Muster' },
    ];
    expect(suggestPerson('  max  MUSTER ', kraefte)).toBe(2);
  });

  it('schlägt nach dem ersten Wort vor, wenn es nur eine Kraft trifft', () => {
    const kraefte = [
      { id: 1, name: 'Anna Berg' },
      { id: 2, name: 'Max Muster' },
      { id: 3, name: 'Moritz Muster' },
    ];
    expect(suggestPerson('max', kraefte)).toBe(2);
    expect(suggestPerson('Max M.', kraefte)).toBe(2);
    // Zwei Kräfte mit demselben ersten Wort: kein Vorschlag, die Leitung wählt.
    expect(
      suggestPerson('Muster', [
        ...kraefte,
        { id: 4, name: 'muster, Eva' },
        { id: 5, name: 'Muster Jan' },
      ]),
    ).toBeNull();
    expect(suggestPerson('Paul', kraefte)).toBeNull();
    expect(suggestPerson('', kraefte)).toBeNull();
  });

  it('findet das Ortungsgerät desselben Ziels unter den angemeldeten Helfern', () => {
    const ziel = { kind: 'vehicle' as const, id: 7, name: 'Rotkreuz 1/83-1' };
    const liste = [
      helfer(1, 'aktiv', '2026-11-25 08:00:00', { is_tracker: true, target: ziel }),
      helfer(2, 'unbestaetigt', '2026-11-25 09:00:00', { target: ziel }),
      helfer(3, 'beendet', '2026-11-25 07:00:00', { is_tracker: true, target: ziel }),
      helfer(4, 'aktiv', '2026-11-25 07:00:00', {
        is_tracker: true,
        target: { kind: 'unit', id: 7, name: 'Zug 1' },
      }),
    ];
    expect(findTracker(liste, ziel, 2)?.id).toBe(1);
    expect(findTracker(liste, ziel, 1)).toBeUndefined();
    expect(findTracker(liste, null, 2)).toBeUndefined();
  });

  it('lädt vier Stunden als Vorgabe der Einladung', () => {
    expect(EINLADUNG_VORGABE_MINUTEN).toBe(240);
  });

  it('bestätigt für „Alle bestätigen“ mit den Vorgaben des Servers und dem Wunschziel', () => {
    const ziel = { kind: 'vehicle' as const, id: 7, name: 'Rotkreuz 1/83-1' };
    const uebersicht = { tracking_enabled: true } as HelferUebersicht;
    expect(
      alleBestaetigenKoerper(
        helfer(1, 'unbestaetigt', '2026-11-25 08:00:00', { target: ziel }),
        uebersicht,
      ),
    ).toEqual({ admit: {}, expected_target: { kind: 'vehicle', id: 7 }, is_tracker: true });
    // Ohne Wunschziel kein Ortungsgerät und kein erwartetes Ziel.
    expect(
      alleBestaetigenKoerper(
        helfer(2, 'unbestaetigt', '2026-11-25 08:00:00', { target: null }),
        uebersicht,
      ),
    ).toEqual({ admit: {}, is_tracker: false });
    // Ohne Ortungswunsch kein Ortungsgerät.
    expect(
      alleBestaetigenKoerper(
        helfer(3, 'unbestaetigt', '2026-11-25 08:00:00', { target: ziel, wants_tracking: false }),
        uebersicht,
      ).is_tracker,
    ).toBe(false);
    // Ohne Ortung der Organisation kein Ortungsgerät.
    expect(
      alleBestaetigenKoerper(helfer(4, 'unbestaetigt', '2026-11-25 08:00:00', { target: ziel }), {
        tracking_enabled: false,
      } as HelferUebersicht).is_tracker,
    ).toBe(false);
  });

  it('„Alle bestätigen“ lässt Namensgleiche aus: Kraft im Einsatz oder früher in der Runde', () => {
    const kraefte = [
      { id: 1, name: 'Kraft 2' },
      { id: 2, name: 'Kraft 3', beendet_at: '2026-11-25 09:00:00' },
    ] as EinsatzPersonal[];
    const wartende = [
      helfer(2, 'unbestaetigt', '2026-11-25 08:00:00'),
      helfer(3, 'unbestaetigt', '2026-11-25 08:01:00'),
      helfer(4, 'unbestaetigt', '2026-11-25 08:02:00', { display_name: 'Kim Neu' }),
      helfer(5, 'unbestaetigt', '2026-11-25 08:03:00', { display_name: ' kim  NEU ' }),
    ];
    const { senden, namensgleich } = teileAlleBestaetigen(wartende, kraefte);
    // Eine entlassene Kraft zählt nicht; „Kim Neu“ entsteht mit dem ersten Bestätigen.
    expect(senden.map((h) => h.id)).toEqual([3, 4]);
    expect(namensgleich.map((h) => h.id)).toEqual([2, 5]);
  });

  it('findet eine nicht entlassene Kraft gleichen Namens, getrimmt und ohne Groß/Klein', () => {
    const kraft = (id: number, name: string, extra = {}) =>
      ({ id, name, ...extra }) as EinsatzPersonal;
    const kraefte = [
      kraft(1, 'Sam Probe', { beendet_at: '2026-11-25 09:00:00' }),
      kraft(2, 'Alex Muster'),
      kraft(3, 'sam probe'),
    ];
    expect(namensTreffer('  Sam PROBE ', kraefte)?.id).toBe(3);
    expect(namensTreffer('Alex Muster', kraefte)?.id).toBe(2);
    // Gleiches erstes Wort ist kein Namenstreffer.
    expect(namensTreffer('Alex', kraefte)).toBeNull();
    // Nur die entlassene trägt den Namen.
    expect(namensTreffer('Sam Probe', [kraefte[0]])).toBeNull();
    expect(namensTreffer('  ', kraefte)).toBeNull();
  });

  it('nimmt als Funktion die erste Profil-Qualifikation in Katalogreihenfolge', () => {
    const q = (id: number, label: string, sortier: number) =>
      ({ id, label, sortier }) as Qualifikation;
    // Der Server liefert sortiert; hier bewusst durcheinander.
    const katalog = [q(3, 'Gruppenführer', 30), q(1, 'Sanitäter', 10), q(2, 'Truppführer', 20)];
    expect(funktionVorgabe(['Gruppenführer', 'sanitäter'], katalog)).toBe('Sanitäter');
    expect(funktionVorgabe(['Kochen', 'Truppführer'], katalog)).toBe('Truppführer');
    // Nichts im Katalog: die erste des Profils.
    expect(funktionVorgabe([' Kochen ', 'Fahren'], katalog)).toBe('Kochen');
    expect(funktionVorgabe([], katalog)).toBeUndefined();
  });

  it('wählt die Kraft vor: aufnehmen, die zugeordnete oder beim Ändern keine', () => {
    expect(kraftVorgabe(helfer(1, 'unbestaetigt', '2026-11-25 08:00:00'))).toBe('aufnehmen');
    expect(
      kraftVorgabe(
        helfer(2, 'aktiv', '2026-11-25 08:00:00', { person: { id: 31, name: 'Sam Probe' } }),
      ),
    ).toBe('vorhanden');
    // Ein angemeldeter Helfer ohne Kraft bekommt beim Ändern nicht still eine.
    expect(kraftVorgabe(helfer(3, 'aktiv', '2026-11-25 08:00:00'))).toBe('keine');
  });
});
