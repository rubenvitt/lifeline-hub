import { describe, expect, it } from 'vitest';
import type { EinsatzPersonal } from '../../api/types';
import type { Hinweis } from '../meldebild/hinweise';
import type { RasterZeile } from '../meldebildRaster';
import type { Tafel } from '../tafel/tafelKern';
import {
  baueGliederung,
  bauePersonenPool,
  baueQualiZeile,
  hinweisWort,
  qualiEinheiten,
  istFreiePerson,
  type PoolEingabe,
} from './arbeitsplatzKern';

const hinweis = (art: Hinweis['art'], rolle: Hinweis['rolle'], text: string = art): Hinweis =>
  ({ art, rolle, text, mittelKey: null }) as Hinweis;

describe('hinweisWort', () => {
  it('ohne Hinweis kein Wort und kein Ton', () => {
    expect(hinweisWort([])).toEqual({ ton: null, wort: null, satz: null });
  });

  it('der Alarm geht vor, weitere zählen als „+n“, der Satz trägt alle', () => {
    const r = hinweisWort([
      hinweis('rueckmeldung_ueberfaellig', 'achtung', 'Rückmeldung seit 40 min fällig'),
      hinweis('ausfall_person', 'alarm', 'Person ausgefallen'),
    ]);
    expect(r).toEqual({
      ton: 'alarm',
      wort: 'Ausfall +1',
      satz: 'Rückmeldung seit 40 min fällig · Person ausgefallen',
    });
  });

  it('nur Achtung: Ton achtung, Wort des ersten', () => {
    expect(hinweisWort([hinweis('dienst_zu_lang', 'achtung')]).wort).toBe('Dienst zu lang');
  });

  it('nicht übernommen ohne Hinweis: „neu“', () => {
    expect(hinweisWort([], true)).toEqual({
      ton: 'achtung',
      wort: 'neu',
      satz: 'Noch nicht übernommen',
    });
  });
});

const zeile = (id: number, name: string, extra: Partial<RasterZeile> = {}): RasterZeile =>
  ({
    key: `eh-${id}`,
    art: 'einheit',
    einheitId: id,
    bezeichnung: name,
    staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 2, gesamt: 3 },
    isNichtUebernommen: false,
    ...extra,
  }) as unknown as RasterZeile;

function tafel(): Tafel {
  const gruppe = zeile(21, '1. Gruppe');
  return {
    ohne: {
      karten: [zeile(30, 'Fachberater')],
      nichtUebernommen: [zeile(31, 'SEG Neu', { isNichtUebernommen: true })],
      nichtEingeteilt: [],
      staerke: null,
    },
    spalten: [
      {
        key: 'sp-1',
        abschnittId: 1,
        name: 'EA Nord',
        staerke: { fuehrer: 1, unterfuehrer: 1, mannschaft: 2, gesamt: 4 },
        einheiten: 2,
        gruppen: [
          {
            key: 'g-1',
            tiefe: 0,
            name: 'EA Nord',
            karten: [zeile(20, '1. Zug', { children: [gruppe] })],
          },
          { key: 'g-2', tiefe: 1, name: 'UA Brücke', karten: [zeile(22, 'Wasserrettung')] },
        ],
      },
    ],
  } as unknown as Tafel;
}

describe('baueGliederung', () => {
  it('folgt der Tafel: „Ohne Abschnitt“ vorn (Neue zuerst), Unterabschnitt als Zwischenkopf, Untereinheiten eingerückt', () => {
    const g = baueGliederung(tafel(), new Map(), true);
    expect(g.map((x) => x.titel)).toEqual(['Ohne Abschnitt', 'EA Nord']);
    expect(g[0].eintraege.map((e) => (e.art === 'einheit' ? e.name : `# ${e.name}`))).toEqual([
      'SEG Neu',
      'Fachberater',
    ]);
    expect(
      g[1].eintraege.map((e) => (e.art === 'einheit' ? `${e.tiefe}:${e.name}` : `# ${e.name}`)),
    ).toEqual(['0:1. Zug', '1:1. Gruppe', '# UA Brücke', '0:Wasserrettung']);
  });

  it('die neue Einheit trägt „neu“, eine mit Hinweis ihr Wort, die Zahl kommt aus der Stärke', () => {
    const g = baueGliederung(
      tafel(),
      new Map([['eh-20', [hinweis('ausfall_fahrzeug', 'alarm')]]]),
      true,
    );
    const alle = g.flatMap((x) => x.eintraege).filter((e) => e.art === 'einheit');
    const zug = alle.find((e) => e.einheitId === 20)!;
    expect(zug).toMatchObject({ ton: 'alarm', wort: 'Ausfall', zahl: 3 });
    expect(alle.find((e) => e.einheitId === 31)).toMatchObject({ wort: 'neu', ton: 'achtung' });
    expect(g[0].staerke).toEqual({ fuehrer: 0, unterfuehrer: 2, mannschaft: 4, gesamt: 6 });
  });

  it('ohne Personalliste keine Zahl und keine Stärke, statt einer erfundenen Null', () => {
    const g = baueGliederung(tafel(), new Map(), false);
    expect(g.every((x) => x.staerke === null)).toBe(true);
    expect(g.flatMap((x) => x.eintraege).every((e) => e.art !== 'einheit' || e.zahl === null)).toBe(
      true,
    );
  });
});

const person = (id: number, name: string, extra: Partial<EinsatzPersonal> = {}): EinsatzPersonal =>
  ({
    id,
    name,
    einheit_id: null,
    personal_id: id + 100,
    status_id: null,
    status_label: null,
    status_kategorie: 'verfuegbar',
    einsatzfunktion: null,
    funktion: null,
    ...extra,
  }) as unknown as EinsatzPersonal;

function pool(extra: Partial<PoolEingabe> = {}) {
  return bauePersonenPool({
    personal: [
      person(1, 'Anna Ärztin'),
      person(2, 'Bert Retter', { einheit_id: 20 }),
      person(3, 'Carla Sani', { einheit_id: 21 }),
      person(4, 'Dora Pause', { status_id: 9 }),
      person(5, 'Emil Ausfall', { status_kategorie: 'nicht_verfuegbar' }),
    ],
    einheitId: 20,
    einheitName: (id) => ({ 20: '1. Zug', 21: '1. Gruppe' })[id] ?? null,
    qualiJePerson: new Map([
      [101, ['Notarzt']],
      [103, ['Rettungssanitäter']],
      [104, ['Rettungssanitäter']],
    ]),
    pauseStatusIds: new Set([9]),
    filter: 'frei',
    suche: '',
    ...extra,
  });
}

describe('bauePersonenPool', () => {
  it('frei heißt ohne Einheit und nicht „nicht verfügbar“', () => {
    expect(istFreiePerson(person(1, 'x'))).toBe(true);
    expect(istFreiePerson(person(1, 'x', { einheit_id: 3 }))).toBe(false);
    expect(istFreiePerson(person(1, 'x', { status_kategorie: 'nicht_verfuegbar' }))).toBe(false);
  });

  it('Vorgabe „Frei“: freie Personen nach Namen, die Leute der Einheit nur als Zahl', () => {
    const p = pool();
    expect(p.frei.map((x) => x.name)).toEqual(['Anna Ärztin', 'Dora Pause']);
    expect(p.eingeteilt).toEqual([]);
    expect(p.hier).toBe(0);
  });

  it('die Filter zählen über alle Personen, die häufigste Qualifikation zuerst, Pause zuletzt', () => {
    expect(pool().chips.map((c) => `${c.label} ${c.zahl}`)).toEqual([
      'Frei 2',
      'Alle 5',
      'Rettungssanitäter 2',
      'Notarzt 1',
      'Pause 1',
    ]);
  });

  it('„Alle“ zeigt die nicht Freien (andere Einheit oder nicht verfügbar) und zählt die eigenen', () => {
    const p = pool({ filter: 'alle' });
    expect(p.eingeteilt.map((x) => `${x.name} · ${x.einheitName ?? 'ohne'}`)).toEqual([
      'Emil Ausfall · ohne',
      'Carla Sani · 1. Gruppe',
    ]);
    expect(p.hier).toBe(1);
  });

  it('eine Qualifikation filtert, die Suche ignoriert Akzente und ändert die Zahlen nicht', () => {
    expect(pool({ filter: 'q:Rettungssanitäter' }).frei.map((x) => x.name)).toEqual(['Dora Pause']);
    const gesucht = pool({ filter: 'alle', suche: 'arztin' });
    expect(gesucht.frei.map((x) => x.name)).toEqual(['Anna Ärztin']);
    expect(gesucht.chips.find((c) => c.filter === 'alle')?.zahl).toBe(5);
  });

  it('ohne Pausenstatus im Katalog kein Filter „Pause“', () => {
    expect(pool({ pauseStatusIds: new Set() }).chips.some((c) => c.filter === 'pause')).toBe(false);
  });
});

describe('baueQualiZeile', () => {
  const NFS = { id: 1, label: 'Notfallsanitäter' };
  const RS = { id: 2, label: 'Rettungssanitäter' };
  // Notfallsanitäter schließt Rettungssanitäter ein.
  const katalog = new Map<number, number | null>([
    [1, 2],
    [2, null],
  ]);

  it('Soll zuerst mit Gedeckt/Soll, ein Einschluss deckt; übrige ohne Soll nach Zahl, dann Name', () => {
    const z = baueQualiZeile(
      [{ quali: [NFS] }, { quali: [{ id: 3, label: 'Atemschutz' }] }],
      [{ qualifikation_id: 2, anzahl: 1, label: 'Rettungssanitäter' }],
      katalog,
    );
    expect(z).toEqual([
      { label: 'Rettungssanitäter', ist: 1, soll: 1, fehlt: false },
      { label: 'Atemschutz', ist: 1, soll: null, fehlt: false },
      { label: 'Notfallsanitäter', ist: 1, soll: null, fehlt: false },
    ]);
  });

  it('ein ungedecktes Soll fehlt', () => {
    const z = baueQualiZeile(
      [{ quali: [RS] }],
      [{ qualifikation_id: 1, anzahl: 1, label: 'Notfallsanitäter' }],
      katalog,
    );
    expect(z[0]).toEqual({ label: 'Notfallsanitäter', ist: 0, soll: 1, fehlt: true });
  });

  it('die Zahl am Soll zählt gedeckte Plätze nach der Regel, nie über das Soll (LLH-2548)', () => {
    // Soll 2 × Rettungssanitäter: Notfallsanitäter und Rettungssanitäter decken beide; ein
    // dritter Rettungssanitäter hebt die Zahl nicht über das Soll.
    const z = baueQualiZeile(
      [{ quali: [NFS] }, { quali: [RS] }, { quali: [RS] }],
      [{ qualifikation_id: 2, anzahl: 2, label: 'Rettungssanitäter' }],
      katalog,
    );
    expect(z[0]).toEqual({ label: 'Rettungssanitäter', ist: 2, soll: 2, fehlt: false });
  });

  it('eine Person zählt nur für einen Platz: teilweise gedeckt nennt die gedeckten', () => {
    // Soll 1 × Notfallsanitäter + 2 × Rettungssanitäter, da sind ein NFS und ein RS: der NFS
    // deckt den strengeren Platz, von den Rettungssanitätern ist einer gedeckt.
    const z = baueQualiZeile(
      [{ quali: [NFS] }, { quali: [RS] }],
      [
        { qualifikation_id: 1, anzahl: 1, label: 'Notfallsanitäter' },
        { qualifikation_id: 2, anzahl: 2, label: 'Rettungssanitäter' },
      ],
      katalog,
    );
    expect(z).toEqual([
      { label: 'Notfallsanitäter', ist: 1, soll: 1, fehlt: false },
      { label: 'Rettungssanitäter', ist: 1, soll: 2, fehlt: true },
    ]);
  });

  it('ohne Personen und ohne Soll leer', () => {
    expect(baueQualiZeile([], null, katalog)).toEqual([]);
  });
});

describe('qualiEinheiten', () => {
  const e = (id: number, ueber: number | null, aufgeloest = false) => ({
    id,
    ueber_einheit_id: ueber,
    aufgeloest_at: aufgeloest ? '2026-12-19T10:00:00Z' : null,
  });

  it('die Einheit selbst und alle unterstellten, wie die kumulierte Stärke (LLH-2548)', () => {
    const alle = [e(1, null), e(2, 1), e(3, 2), e(4, null)];
    expect([...qualiEinheiten(1, alle)].sort()).toEqual([1, 2, 3]);
    expect([...qualiEinheiten(4, alle)]).toEqual([4]);
  });

  it('eine aufgelöste Untereinheit zählt nicht, auch nicht, was darunter hängt', () => {
    const alle = [e(1, null), e(2, 1, true), e(3, 2)];
    expect([...qualiEinheiten(1, alle)]).toEqual([1]);
  });

  it('ein Kreis im Bestand bricht die Suche nicht', () => {
    expect([...qualiEinheiten(1, [e(1, 2), e(2, 1)])].sort()).toEqual([1, 2]);
  });
});
