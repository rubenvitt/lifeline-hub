import { describe, expect, it } from 'vitest';
import type { Fuehrungsstelle } from '../api/types';
import { einsatzKeys } from '../api/queryKeys';
import { lagebildKuerzen } from '../offline/lagebildKuerzung';
import { fuehrungsstelleErfasst } from './fuehrungsstelle';

/** Die Führungsstelle, wie sie nach einem Start ohne Netz von der Platte kommt (LLH-2492). */
const vonDerPlatte = (fs: Fuehrungsstelle): Fuehrungsstelle =>
  lagebildKuerzen({ queryKey: einsatzKeys.fuehrungsstelle(7), state: { data: fs } }).state
    .data as Fuehrungsstelle;

const leer: Fuehrungsstelle = {
  art: 'mobil',
  sprechgruppen: [],
  verbindungen: [],
  fahrzeug_ids: [],
};

describe('fuehrungsstelleErfasst (LFH-1181)', () => {
  it('die Art allein macht die Führungsstelle nicht erfasst', () => {
    expect(fuehrungsstelleErfasst(leer)).toBe(false);
    expect(fuehrungsstelleErfasst({ ...leer, art: 'ortsfest' })).toBe(false);
  });

  it('Bezeichnung, Adresse oder Koordinate machen sie erfasst', () => {
    expect(fuehrungsstelleErfasst({ ...leer, bezeichnung: 'TEL Rathaus' })).toBe(true);
    expect(fuehrungsstelleErfasst({ ...leer, standort_adresse: 'Hauptstraße 1' })).toBe(true);
    expect(fuehrungsstelleErfasst({ ...leer, standort_lat: 52.1, standort_lon: 9.9 })).toBe(true);
  });

  // LLH-1134: eine Verbindung macht sie erfasst; ein Kommunikationsmittel ohne Nummer gibt es nicht mehr.
  it('eine Verbindung macht sie erfasst', () => {
    expect(
      fuehrungsstelleErfasst({
        ...leer,
        verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 1', hinweis: null }],
      }),
    ).toBe(true);
  });

  it('Leerzeichen zählen nicht', () => {
    expect(fuehrungsstelleErfasst({ ...leer, bezeichnung: '  ' })).toBe(false);
  });
});

describe('fuehrungsstelleErfasst ohne Netz (LLH-2492)', () => {
  it('gekürzt mit Rufname ist sie erfasst', () => {
    const fs = vonDerPlatte({
      ...leer,
      rufname: 'Florian 10/1',
      standort_adresse: 'Hauptstr. 1',
      verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 1', hinweis: null }],
    });
    expect(fs.verbindungen).toEqual([]);
    expect(fuehrungsstelleErfasst(fs)).toBe(true);
  });

  // Dokumentierte Grenze: Adresse und Verbindungen bleiben vom Gerät fern. Eine Stelle, die nur
  // sie trägt, gilt ohne Netz als nicht erfasst.
  it('gekürzt ohne jeden behaltenen Wert ist sie nicht erfasst', () => {
    const fs = vonDerPlatte({
      ...leer,
      standort_adresse: 'Hauptstr. 1',
      verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 1', hinweis: null }],
    });
    expect(fuehrungsstelleErfasst(fs)).toBe(false);
  });
});
