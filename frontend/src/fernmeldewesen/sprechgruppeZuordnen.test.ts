import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { abschnitt, daten, einheit, fs, quellen, sg, stelle } from '../test/fernmeldenetz';
import { baueFernmeldenetz, type FernmeldenetzQuellen } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import { ordneStellenZu, teilnehmerZiel, zuordnenLage } from './sprechgruppeZuordnen';

/**
 * Kern des Dialogs „Sprechgruppe zuordnen“ (LLH-2432): was er anbietet, wohin die Teilnehmer
 * führen, und wie er mehrere Stellen nacheinander über den Einzelweg zuordnet.
 */

const BN_BOS = sg(1, 'TMO', 'BN_BOS');
const LOKAL = sg(9, 'DMO', 'DMO 999', true);
const ALLE_RECHTE = {
  einsatzabschnitte: true,
  einheiten: true,
  verwaltung: true,
  fernmeldewesen: true,
};

function netz(p: Partial<FernmeldenetzQuellen> = {}) {
  return baueFernmeldenetz(
    quellen({
      sprechgruppen: daten([BN_BOS, LOKAL]),
      fuehrungsstelle: fs({ rufname: 'Florian 10/1', sprechgruppen: [BN_BOS] }),
      abschnitte: daten([
        abschnitt(1, { name: 'EA Nord', kurzbezeichnung: 'EA-N', sprechgruppen: [LOKAL] }),
        abschnitt(2, { name: 'EA Süd' }),
      ]),
      einheiten: daten([
        einheit(10, { name: '1. Zug', funkrufname: 'Florian 1/10', abschnitt_id: 1 }),
      ]),
      stellen: daten([stelle(5, 'leitstelle', { bezeichnung: 'ILS Musterhausen' })]),
      skizze: {
        komponenten: [{ id: 4, art: 'antenne', bezeichnung: 'Mast', sprechgruppen: [] }],
      },
      rechte: ALLE_RECHTE,
      ...p,
    }),
  );
}

describe('zuordnenLage', () => {
  it('nennt Zeichen und Teilnehmer und bietet alle übrigen Stellen an, in der Folge der Kanalbelegung', () => {
    const lage = zuordnenLage(netz(), 9)!;
    expect(lage.zeichen).toBe('DMO 999');
    expect(lage.teilnehmer.map((s) => s.key)).toEqual(['ab-1']);
    expect(lage.gruppen.map((g) => [g.titel, g.stellen.map((s) => s.key)])).toEqual([
      ['Führungsstelle', ['fs']],
      ['Abschnitte', ['ab-2']],
      ['Einheiten', ['eh-10']],
      ['Externe Stellen', ['ks-5']],
      ['Komponenten', ['ko-4']],
    ]);
    const einheitWahl = lage.gruppen[2].stellen[0];
    expect(einheitWahl).toEqual({
      key: 'eh-10',
      bezeichnung: '1. Zug',
      rufname: 'Florian 1/10',
      gesperrt: null,
    });
  });

  it('lässt eine Gruppe weg, in der nichts mehr zu wählen ist', () => {
    const lage = zuordnenLage(netz(), 1)!;
    expect(lage.zeichen).toBe('TMO BN_BOS');
    expect(lage.teilnehmer.map((s) => s.key)).toEqual(['fs']);
    expect(lage.gruppen.map((g) => g.titel)).not.toContain('Führungsstelle');
  });

  it('eine Stelle ohne Schreibrecht an ihrem Datensatz steht gesperrt da, mit Kurzgrund', () => {
    const lage = zuordnenLage(netz({ rechte: { ...ALLE_RECHTE, einheiten: false } }), 9)!;
    const einheiten = lage.gruppen.find((g) => g.titel === 'Einheiten')!;
    expect(einheiten.stellen).toEqual([
      expect.objectContaining({ key: 'eh-10', gesperrt: 'Einheiten: kein Schreibrecht' }),
    ]);
    const abschnitte = lage.gruppen.find((g) => g.titel === 'Abschnitte')!;
    expect(abschnitte.stellen[0].gesperrt).toBeNull();
  });

  it('kennt das Netz die Sprechgruppe nicht (mehr), gibt es keine Lage', () => {
    expect(zuordnenLage(netz(), 4711)).toBeNull();
  });
});

describe('teilnehmerZiel', () => {
  it('führt an die Stelle, an der man die Zuordnung löst', () => {
    const n = netz();
    const ziel = (key: string) =>
      teilnehmerZiel(
        7,
        n.stellen.find((s) => s.key === key)!,
      );
    expect(ziel('ab-1')).toBe('/einsaetze/7/einsatzabschnitte?abschnitt=1&feld=sprechgruppen');
    expect(ziel('eh-10')).toBe('/einsaetze/7/einheiten/10?feld=sprechgruppen');
    expect(ziel('fs')).toBe('/einsaetze/7/einsatzdaten?paneel=fuehrungsstelle');
    expect(ziel('ks-5')).toBe('/einsaetze/7/fernmeldewesen/kommunikationsplan');
    // Eine Komponente lebt nur in der Skizze.
    expect(ziel('ko-4')).toBeNull();
  });
});

describe('ordneStellenZu', () => {
  it('ordnet eine Stelle nach der anderen zu, in der Folge der Auswahl', async () => {
    const folge: string[] = [];
    const ordneZu = vi.fn<SkizzenAktionen['ordneZu']>(async (stelle) => {
      folge.push(`beginn ${stelle}`);
      await Promise.resolve();
      folge.push(`ende ${stelle}`);
    });
    const angekommen: string[] = [];
    const ergebnis = await ordneStellenZu({
      stellen: ['eh-10', 'ab-2'],
      sprechgruppeId: 9,
      ordneZu,
      onSchritt: (key) => angekommen.push(key),
    });
    expect(ordneZu.mock.calls).toEqual([
      ['eh-10', 9],
      ['ab-2', 9],
    ]);
    expect(folge).toEqual(['beginn eh-10', 'ende eh-10', 'beginn ab-2', 'ende ab-2']);
    expect(angekommen).toEqual(['eh-10', 'ab-2']);
    expect(ergebnis).toEqual({ angekommen: ['eh-10', 'ab-2'], fehler: null });
  });

  it('hält bei der ersten Ablehnung an: Angekommenes bleibt, der Rest wird nicht versucht', async () => {
    const ablehnung = new ApiError(403, 'verboten');
    const ordneZu = vi
      .fn<SkizzenAktionen['ordneZu']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(ablehnung);
    const ergebnis = await ordneStellenZu({
      stellen: ['ab-2', 'eh-10', 'fs'],
      sprechgruppeId: 9,
      ordneZu,
    });
    expect(ordneZu).toHaveBeenCalledTimes(2);
    expect(ergebnis.angekommen).toEqual(['ab-2']);
    expect(ergebnis.fehler).toBe(ablehnung);
  });
});
