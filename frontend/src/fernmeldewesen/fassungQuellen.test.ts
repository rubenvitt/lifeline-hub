import { describe, expect, it } from 'vitest';
import { abschnitt, einheit, LEER_SKIZZE } from '../test/fernmeldenetz';
import { fassungQuellen, istLesbar, type FassungDaten } from './fassungQuellen';

const DATEN: FassungDaten = {
  version: 1,
  stand_at: '2026-12-15 10:00:00',
  ausgeblendet: ['fahrzeuge'],
  abschnitte: [abschnitt(4)],
  einheiten: [einheit(9)],
  fahrzeuge: [],
  sprechgruppen: [],
  fuehrungsstelle: { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] },
  stellen: [],
  skizze: LEER_SKIZZE,
  mitglieder: [],
};

describe('fassungQuellen', () => {
  it('liefert die eingefrorenen Listen als geladene Quellen', () => {
    const q = fassungQuellen(DATEN);
    expect(q.abschnitte).toEqual({ zustand: 'daten', daten: [abschnitt(4)] });
    expect(q.einheiten.daten).toHaveLength(1);
    expect(q.fuehrungsstelle.zustand).toBe('daten');
    expect(q.skizze).toEqual({ zustand: 'daten', daten: LEER_SKIZZE });
  });

  it('ein beim Ausgeben ausgeblendetes Modul ist gesperrt, nicht leer', () => {
    expect(fassungQuellen(DATEN).fahrzeuge).toEqual({ zustand: 'gesperrt', daten: [] });
  });

  it('eine geschwärzte Fassung ({}) oder eine neuere Version zeigt nichts', () => {
    expect(istLesbar({})).toBe(false);
    expect(istLesbar({ ...DATEN, version: 99 })).toBe(false);
    const q = fassungQuellen({});
    expect(q.abschnitte.zustand).toBe('gesperrt');
    expect(q.fuehrungsstelle).toEqual({ zustand: 'gesperrt', daten: null });
  });
});
