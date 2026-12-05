import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { render } from '@testing-library/react';
import Markdown from '../../components/Markdown';
import type { Einheit, Einsatzabschnitt } from '../../api/types';
import { baueFunkplan, type FunkplanZeile } from '../../fernmeldewesen/funkplan';
import type { EinsatzleiterDarstellung } from '../../einsatz/einsatzleiter';
import { abschnittStaerken } from './abschnittStaerke';
import {
  abschnitteOhneLeitung,
  einheitenOhneFuehrer,
  buildFuehrungsorganisation,
  countOhneLeitung,
  ohneLeitungText,
  renderFuehrungsorganisationMarkdown,
  type OrgKnoten,
} from './fuehrungsorganisation';
import { zeitpunkt } from '../../anzeige/zeitDarstellung';

function abschnitt(id: number, p: Partial<Einsatzabschnitt> = {}): Einsatzabschnitt {
  return {
    id,
    einsatz_id: 1,
    name: `Abschnitt ${id}`,
    sortier: id,
    sprechgruppen: [],
    verbindungen: [],
    ...p,
  };
}

function einheit(
  id: number,
  p: Partial<Einheit> = {},
  staerke: [number, number, number] = [0, 0, 0],
) {
  const s = { fuehrer: staerke[0], unterfuehrer: staerke[1], mannschaft: staerke[2] };
  return {
    id,
    einsatz_id: 1,
    name: `Einheit ${id}`,
    sortier: id,
    sprechgruppen: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    personal_mitglieder: [],
    ist: s,
    ist_kumuliert: s,
    status: { quelle: 'ohne', verteilung: [] },
    verbindungen: [],
    ...p,
  } as Einheit;
}

/** Der Baum als verschachtelte Schlüssel — vergleicht die Platzierung ohne Inhalt. */
type Schluesselbaum = [string, Schluesselbaum[]];
function schluessel(k: OrgKnoten): Schluesselbaum {
  return [k.key, k.kinder.map(schluessel)];
}
function funkplanSchluessel(z: FunkplanZeile): Schluesselbaum {
  return [z.key, (z.children ?? []).filter((c) => c.art !== 'fahrzeug').map(funkplanSchluessel)];
}

function findKnoten(knoten: readonly OrgKnoten[], key: string): OrgKnoten | undefined {
  for (const k of knoten) {
    if (k.key === key) return k;
    const t = findKnoten(k.kinder, key);
    if (t) return t;
  }
  return undefined;
}

const DTG = (utc: string) => zeitpunkt(utc, { zeitzone: 'Europe/Berlin' });
const OHNE_EL: EinsatzleiterDarstellung = { art: 'nicht-erfasst' };

describe('buildFuehrungsorganisation — Knotenaufbau', () => {
  it('stellt oberste Abschnitte an die Wurzel, Unterabschnitte vor Einheiten', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(1), abschnitt(2, { ueber_abschnitt_id: 1 }), abschnitt(3)],
      [einheit(10, { abschnitt_id: 1 })],
    );
    expect(org.wurzeln.map(schluessel)).toEqual([
      [
        'ab-1',
        [
          ['ab-2', []],
          ['eh-10', []],
        ],
      ],
      ['ab-3', []],
    ]);
  });

  it('hängt eine unterstellte Einheit unter ihre Einheit, nicht unter den Abschnitt', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(1)],
      [einheit(10, { abschnitt_id: 1 }), einheit(11, { abschnitt_id: 1, ueber_einheit_id: 10 })],
    );
    expect(org.wurzeln.map(schluessel)).toEqual([['ab-1', [['eh-10', [['eh-11', []]]]]]]);
  });

  it('macht Waisen zu Wurzeln bzw. obersten Einheiten', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(2, { ueber_abschnitt_id: 99 })],
      [einheit(11, { abschnitt_id: 2, ueber_einheit_id: 98 })],
    );
    expect(org.wurzeln.map(schluessel)).toEqual([['ab-2', [['eh-11', []]]]]);
  });

  it('sammelt Einheiten ohne Abschnitt unter „Ohne Abschnitt“ — nur, wenn es welche gibt', () => {
    const mit = buildFuehrungsorganisation(
      [abschnitt(1)],
      [einheit(10, { abschnitt_id: null }), einheit(11, { abschnitt_id: 77 })],
    );
    expect(mit.wurzeln.map(schluessel)).toEqual([
      ['ab-1', []],
      [
        'sammel',
        [
          ['eh-10', []],
          ['eh-11', []],
        ],
      ],
    ]);
    const ohne = buildFuehrungsorganisation([abschnitt(1)], [einheit(10, { abschnitt_id: 1 })]);
    expect(ohne.wurzeln.some((k) => k.art === 'sammel')).toBe(false);
  });

  it('übersteht einen Zyklus und nimmt jeden Knoten höchstens einmal auf', () => {
    const org = buildFuehrungsorganisation(
      [
        abschnitt(1, { ueber_abschnitt_id: 2 }),
        abschnitt(2, { ueber_abschnitt_id: 1 }),
        abschnitt(3),
      ],
      [
        einheit(10, { abschnitt_id: 3, ueber_einheit_id: 11 }),
        einheit(11, { abschnitt_id: 3, ueber_einheit_id: 10 }),
      ],
    );
    const alle: string[] = [];
    const sammle = (k: OrgKnoten) => {
      alle.push(k.key);
      k.kinder.forEach(sammle);
    };
    org.wurzeln.forEach(sammle);
    expect(new Set(alle).size).toBe(alle.length);
    expect(alle).toEqual(expect.arrayContaining(['ab-1', 'ab-2', 'ab-3', 'eh-10', 'eh-11']));
  });
});

describe('buildFuehrungsorganisation — Knoteninhalt', () => {
  it('trägt Rufname und Leitung aus den Daten, fehlende als null — nie geraten', () => {
    const org = buildFuehrungsorganisation(
      [
        abschnitt(1, { kurzbezeichnung: 'EA-N', leiter_name: 'Vitt' }),
        abschnitt(2, { ueber_abschnitt_id: 1 }),
      ],
      [
        einheit(10, { abschnitt_id: 2, funkrufname: 'Florian 1', fuehrer_name: 'Muster' }),
        einheit(11, { abschnitt_id: 2 }),
      ],
    );
    const a1 = findKnoten(org.wurzeln, 'ab-1')!;
    const a2 = findKnoten(org.wurzeln, 'ab-2')!;
    const e10 = findKnoten(org.wurzeln, 'eh-10')!;
    const e11 = findKnoten(org.wurzeln, 'eh-11')!;
    expect(a1).toMatchObject({
      art: 'abschnitt',
      name: 'Abschnitt 1',
      rufname: 'EA-N',
      leitung: 'Vitt',
    });
    expect(a2).toMatchObject({ rufname: null, leitung: null });
    expect(e10).toMatchObject({ art: 'einheit', rufname: 'Florian 1', leitung: 'Muster' });
    expect(e11).toMatchObject({ name: 'Einheit 11', rufname: null, leitung: null });
  });

  // LLH-1134: wie der Funkplan — der Rufname der Abschnittsleitung vor der Kurzbezeichnung.
  it('nimmt beim Abschnitt den Rufnamen vor der Kurzbezeichnung', () => {
    const org = buildFuehrungsorganisation(
      [
        abschnitt(1, { kurzbezeichnung: 'EA-N', rufname: 'Rotkreuz Musterstadt 1/10-1' }),
        abschnitt(2, { kurzbezeichnung: 'EA-S', rufname: '  ' }),
      ],
      [],
    );
    expect(findKnoten(org.wurzeln, 'ab-1')).toMatchObject({
      rufname: 'Rotkreuz Musterstadt 1/10-1',
    });
    expect(findKnoten(org.wurzeln, 'ab-2')).toMatchObject({ rufname: 'EA-S' });
  });

  it('leitet die Zeichen wie die Lagekarte ab', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(1, { tz_organisation: 'thw' })],
      [einheit(10, { abschnitt_id: 1, typ_label: 'Zug' })],
    );
    const a = findKnoten(org.wurzeln, 'ab-1')!;
    const e = findKnoten(org.wurzeln, 'eh-10')!;
    expect(a.art === 'abschnitt' && a.tz).toMatchObject({
      grundzeichen: 'befehlsstelle',
      organisation: 'thw',
    });
    expect(e.art === 'einheit' && e.tz).toMatchObject({
      grundzeichen: 'taktische-formation',
      einheit: 'zug',
    });
  });

  it('meldet fehlende Einheiten: Abschnitte ohne Stärke, kein „Ohne Abschnitt“', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(1), abschnitt(2, { ueber_abschnitt_id: 1 })],
      null,
    );
    expect(org.einheitenFehlen).toBe(true);
    expect(org.wurzeln.map(schluessel)).toEqual([['ab-1', [['ab-2', []]]]]);
    expect(findKnoten(org.wurzeln, 'ab-1')).toMatchObject({ staerke: null });
  });
});

describe('buildFuehrungsorganisation — Lagezustand (LLH-1742)', () => {
  it('trägt den gepflegten Lagezustand am Abschnitt, nicht beurteilt als null', () => {
    const org = buildFuehrungsorganisation(
      [
        abschnitt(1, { lagezustand: 'planmaessig' }),
        abschnitt(2, { ueber_abschnitt_id: 1, lagezustand: 'kritisch' }),
        abschnitt(3),
      ],
      [einheit(10, { abschnitt_id: 1 })],
    );
    // Nur der eigene Zustand: der kritische Unterabschnitt färbt seinen Abschnitt nicht.
    expect(findKnoten(org.wurzeln, 'ab-1')).toMatchObject({ lagezustand: 'planmaessig' });
    expect(findKnoten(org.wurzeln, 'ab-2')).toMatchObject({ lagezustand: 'kritisch' });
    expect(findKnoten(org.wurzeln, 'ab-3')).toMatchObject({ lagezustand: null });
    expect(findKnoten(org.wurzeln, 'eh-10')).not.toHaveProperty('lagezustand');
  });
});

describe('countOhneLeitung und ohneLeitungText (LLH-1742)', () => {
  it('zählt Abschnitte und Einheiten getrennt, mit Sammelknoten und unterstellten Einheiten', () => {
    const org = buildFuehrungsorganisation(
      [
        abschnitt(1, { leiter_name: 'Vitt' }),
        abschnitt(2, { ueber_abschnitt_id: 1 }),
        abschnitt(3),
      ],
      [
        einheit(10, { abschnitt_id: 2, fuehrer_name: 'Muster' }),
        einheit(11, { ueber_einheit_id: 10 }),
        einheit(12, { abschnitt_id: 3 }),
        einheit(20),
      ],
    );
    const z = countOhneLeitung(org);
    expect(z).toEqual({ abschnitte: 2, einheiten: 3 });
    expect(ohneLeitungText(z)).toBe('2 Abschnitte ohne Leitung · 3 Einheiten ohne Führer');
  });

  it('nennt die Abschnitte ohne Leitung in der Folge des Baums, Unterabschnitte mit (LLH-2431)', () => {
    const org = buildFuehrungsorganisation(
      [
        abschnitt(1, { name: 'Nord' }),
        abschnitt(2, { name: 'Deich', ueber_abschnitt_id: 1 }),
        abschnitt(3, { name: 'Süd', leiter_name: 'Vitt' }),
        abschnitt(4, { name: 'West' }),
      ],
      [einheit(10, { abschnitt_id: 3 })],
    );
    const liste = abschnitteOhneLeitung(org);
    expect(liste).toEqual([
      { id: 1, name: 'Nord' },
      { id: 2, name: 'Deich' },
      { id: 4, name: 'West' },
    ]);
    // Dieselbe Menge wie die Zahl der Sammelzeile.
    expect(liste).toHaveLength(countOhneLeitung(org).abschnitte);
  });

  it('nennt die Einheiten ohne Führer in der Folge des Baums, Untereinheiten und Sammelknoten mit (LLH-2467)', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(1, { name: 'Nord' }), abschnitt(2, { name: 'Süd' })],
      [
        einheit(10, { abschnitt_id: 2, name: 'RTW 2' }),
        einheit(11, { abschnitt_id: 1, name: 'ELW', fuehrer_name: 'Muster' }),
        einheit(12, { ueber_einheit_id: 11, name: 'KTW 1' }),
        einheit(20, { name: 'Reserve' }),
      ],
    );
    const liste = einheitenOhneFuehrer(org);
    expect(liste).toEqual([
      { id: 12, name: 'KTW 1' },
      { id: 10, name: 'RTW 2' },
      { id: 20, name: 'Reserve' },
    ]);
    // Dieselbe Menge wie die Zahl der Sammelzeile.
    expect(liste).toHaveLength(countOhneLeitung(org).einheiten!);
  });

  it('nennt ohne geladene Einheiten keine — die Sammelzeile zählt dann auch keine (LLH-2467)', () => {
    expect(einheitenOhneFuehrer(buildFuehrungsorganisation([abschnitt(1)], null))).toEqual([]);
  });

  it('schreibt Einzahl und lässt einen Teil mit 0 weg', () => {
    expect(ohneLeitungText({ abschnitte: 1, einheiten: 0 })).toBe('1 Abschnitt ohne Leitung');
    expect(ohneLeitungText({ abschnitte: 0, einheiten: 1 })).toBe('1 Einheit ohne Führer');
    expect(ohneLeitungText({ abschnitte: 0, einheiten: 7 })).toBe('7 Einheiten ohne Führer');
  });

  it('gibt null, wenn alles besetzt ist', () => {
    const org = buildFuehrungsorganisation(
      [abschnitt(1, { leiter_name: 'Vitt' })],
      [einheit(10, { abschnitt_id: 1, fuehrer_name: 'Muster' })],
    );
    expect(countOhneLeitung(org)).toEqual({ abschnitte: 0, einheiten: 0 });
    expect(ohneLeitungText(countOhneLeitung(org))).toBeNull();
    expect(ohneLeitungText(countOhneLeitung(buildFuehrungsorganisation([], [])))).toBeNull();
  });

  it('zählt bei fehlenden Einheiten nur die Abschnitte — nie „0 Einheiten“', () => {
    const org = buildFuehrungsorganisation([abschnitt(1)], null);
    const z = countOhneLeitung(org);
    expect(z).toEqual({ abschnitte: 1, einheiten: null });
    expect(ohneLeitungText(z)).toBe('1 Abschnitt ohne Leitung');
    expect(ohneLeitungText({ abschnitte: 0, einheiten: null })).toBeNull();
  });
});

describe('buildFuehrungsorganisation — Stärke aus derselben Rechnung wie der Gliederungsbaum', () => {
  const abschnitte = [
    abschnitt(1),
    abschnitt(2, { ueber_abschnitt_id: 1 }),
    abschnitt(3, { ueber_abschnitt_id: 1 }),
    abschnitt(4),
  ];
  const einheiten = [
    einheit(10, { abschnitt_id: 2 }, [1, 1, 4]),
    // unterstellt unter 10, mit eigener kumulierter Stärke — zählt nicht doppelt
    einheit(11, { abschnitt_id: 2, ueber_einheit_id: 10 }, [0, 1, 2]),
    einheit(12, { abschnitt_id: 3 }, [0, 1, 5]),
  ];
  const org = buildFuehrungsorganisation(abschnitte, einheiten);

  it.each([1, 2, 3, 4])('Abschnitt %i zeigt den Wert des Gliederungsbaums', (id) => {
    expect(findKnoten(org.wurzeln, `ab-${id}`)).toMatchObject({
      staerke: abschnittStaerken(abschnitte, einheiten, id).inklUnter,
    });
  });

  it('pinnt die Werte als Literale, nicht nur gegen dieselbe Funktion', () => {
    // Wer im Abschnitt steht, mit eigener Stärke (LLH-1744): 10 (1/1/4) und 11 (0/1/2) in
    // Abschnitt 2, 12 (0/1/5) in Abschnitt 3. Abschnitt 1 trägt beide Unterabschnitte.
    expect(findKnoten(org.wurzeln, 'ab-2')).toMatchObject({
      staerke: { fuehrer: 1, unterfuehrer: 2, mannschaft: 6 },
    });
    expect(findKnoten(org.wurzeln, 'ab-1')).toMatchObject({
      staerke: { fuehrer: 1, unterfuehrer: 3, mannschaft: 11 },
    });
  });

  it('Abschnitt ohne Einheiten hat null, nicht 0/0/0', () => {
    expect(findKnoten(org.wurzeln, 'ab-4')).toMatchObject({ staerke: null });
  });

  it('Einheit zeigt ihre Stärke samt der Untereinheiten unter ihr', () => {
    expect(findKnoten(org.wurzeln, 'eh-11')).toMatchObject({
      staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 2 },
    });
    expect(findKnoten(org.wurzeln, 'eh-10')).toMatchObject({
      staerke: { fuehrer: 1, unterfuehrer: 2, mannschaft: 6 },
    });
  });
});

describe('buildFuehrungsorganisation — abgestellte Untereinheit (LLH-1744)', () => {
  // Zug 10 (1/0/2, kumuliert 1/1/3) in EA 1; Gruppe 11 (0/1/1) dem Zug unterstellt, selbst in
  // „UHS Turnhalle“ (2, unter 1).
  const abschnitte = [abschnitt(1), abschnitt(2, { ueber_abschnitt_id: 1, name: 'UHS Turnhalle' })];
  const einheiten = [
    {
      ...einheit(10, { abschnitt_id: 1, name: 'Sanitätszug' }, [1, 0, 2]),
      ist_kumuliert: { fuehrer: 1, unterfuehrer: 1, mannschaft: 3 },
    },
    einheit(11, { abschnitt_id: 2, ueber_einheit_id: 10, name: 'Sanitätsgruppe UHS' }, [0, 1, 1]),
  ];
  const org = buildFuehrungsorganisation(abschnitte, einheiten);

  it('steht unter ihrem Abschnitt mit „aus …“, der Zug zählt sie nicht', () => {
    expect(org.wurzeln.map(schluessel)).toEqual([
      [
        'ab-1',
        [
          ['ab-2', [['eh-11', []]]],
          ['eh-10', []],
        ],
      ],
    ]);
    expect(findKnoten(org.wurzeln, 'eh-11')).toMatchObject({
      abgestelltAus: 'Sanitätszug',
      staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1 },
    });
    expect(findKnoten(org.wurzeln, 'eh-10')).toMatchObject({
      staerke: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
    });
    expect(findKnoten(org.wurzeln, 'ab-2')).toMatchObject({
      staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1 },
    });
    expect(findKnoten(org.wurzeln, 'ab-1')).toMatchObject({
      staerke: { fuehrer: 1, unterfuehrer: 1, mannschaft: 3 },
    });
  });

  it('nennt die Obereinheit auch im Lagebericht', () => {
    const text = renderFuehrungsorganisationMarkdown(org, {
      stand: '011200Okt26',
      fuehrungsfunktionen: null,
      einheitenZustand: 'daten',
      einsatzleiter: OHNE_EL,
      dtg: DTG,
    });
    expect(text).toContain(
      '**Sanitätsgruppe UHS** · kein Rufname · Leitung nicht besetzt · Stärke 0/1/1//2 · aus Sanitätszug',
    );
  });
});

describe('buildFuehrungsorganisation — dieselbe Platzierung wie der Funkplan', () => {
  it('ergibt denselben Abschnitt/Einheit-Baum wie baueFunkplan ohne Fahrzeuge', () => {
    const abschnitte = [
      abschnitt(1),
      abschnitt(2, { ueber_abschnitt_id: 1 }),
      abschnitt(3, { ueber_abschnitt_id: 42 }),
      abschnitt(4),
    ];
    const einheiten = [
      einheit(10, { abschnitt_id: 1 }),
      // Ohne eigenen Abschnitt: eine abgestellte Untereinheit stünde im Organigramm unter ihrem
      // Abschnitt, im Funkplan am Verband (LLH-1744, eigener Test oben).
      einheit(11, { abschnitt_id: null, ueber_einheit_id: 10 }),
      einheit(12, { abschnitt_id: 2 }),
      einheit(13, { abschnitt_id: null }),
      einheit(14, { abschnitt_id: 3, ueber_einheit_id: 99 }),
    ];
    const daten = <T>(d: T[]) => ({ zustand: 'daten' as const, daten: d });
    const funkplan = baueFunkplan({
      abschnitte: daten(abschnitte),
      einheiten: daten(einheiten),
      fahrzeuge: daten([]),
      personal: daten([]),
      sprechgruppen: daten([]),
      // Ohne erfasste Führungsstelle: sie stünde sonst als Zeile vor den Wurzeln (LFH-849).
      fuehrungsstelle: { zustand: 'daten', daten: null },
    });
    const org = buildFuehrungsorganisation(abschnitte, einheiten);
    expect(org.wurzeln.map(schluessel)).toEqual(funkplan.map(funkplanSchluessel));
  });
});

describe('renderFuehrungsorganisationMarkdown', () => {
  const abschnitte = [
    abschnitt(1, { name: 'EA Nord', kurzbezeichnung: 'EA-N', leiter_name: 'Anna Leiter' }),
    abschnitt(2, { name: 'UA Deich', ueber_abschnitt_id: 1 }),
  ];
  const einheiten = [
    einheit(
      10,
      {
        name: '1. Zug',
        abschnitt_id: 2,
        funkrufname: 'Florian 1/10',
        fuehrer_name: 'Bernd Führer',
        verbindungen: [{ id: 1, mittel: 'mobil', wert: '0160 GEHEIM', hinweis: null }],
      },
      [1, 2, 6],
    ),
    einheit(20, { name: 'Lose Gruppe' }),
  ];

  it('schreibt Kopf, Einsatzleitung und die Gliederung in Baumtiefe', () => {
    const md = renderFuehrungsorganisationMarkdown(
      buildFuehrungsorganisation(abschnitte, einheiten),
      {
        stand: '011200Okt26',
        fuehrungsfunktionen: null,
        einheitenZustand: 'daten',
        einsatzleiter: OHNE_EL,
        dtg: DTG,
      },
    );
    expect(md.startsWith('# Führungsorganisation\n')).toBe(true);
    expect(md).toContain('**Stand:** 011200Okt26');
    expect(md).toContain('## Einsatzleitung\n\n- Leitung nicht erfasst\n');
    expect(md).not.toContain('Führungsstelle');
    expect(md).not.toContain('Führungsfunktionen:');
    expect(md).not.toContain('## Quellen');
    expect(md).toContain('- **EA Nord** · Rufname EA-N · Leitung Anna Leiter · Stärke 1/2/6//9');
    expect(md).toContain(
      '  - **UA Deich** · kein Rufname · Leitung nicht besetzt · Stärke 1/2/6//9',
    );
    expect(md).toContain(
      '    - **1. Zug** · Rufname Florian 1/10 · Leitung Bernd Führer · Stärke 1/2/6//9',
    );
    expect(md).toContain(
      '- Ohne Abschnitt\n  - **Lose Gruppe** · kein Rufname · Leitung nicht besetzt · Stärke 0/0/0//0',
    );
    // Personenbezogen: nie im Lagebericht.
    expect(md).not.toContain('GEHEIM');
  });

  it('trägt den Lagezustand an der Abschnittszeile und die Lücken unter „Gliederung“ (LLH-1742)', () => {
    const md = renderFuehrungsorganisationMarkdown(
      buildFuehrungsorganisation(
        [
          abschnitt(1, { name: 'UHS Turnhalle', lagezustand: 'kritisch' }),
          abschnitt(2, { name: 'EA Süd', leiter_name: 'Vitt' }),
          abschnitt(3, { name: 'EA West' }),
        ],
        [einheit(10, { name: 'GW-San', abschnitt_id: 2, fuehrer_name: 'Muster' })],
      ),
      {
        stand: '011200Okt26',
        fuehrungsfunktionen: null,
        einheitenZustand: 'daten',
        einsatzleiter: OHNE_EL,
        dtg: DTG,
      },
    );
    expect(md).toContain('## Gliederung\n\n2 Abschnitte ohne Leitung\n\n- **UHS Turnhalle**');
    expect(md).toContain(
      '- **UHS Turnhalle** · Lage kritisch · kein Rufname · Leitung nicht besetzt · Stärke —',
    );
    // Nicht beurteilt: kein „Lage“.
    expect(md).toContain('- **EA West** · kein Rufname · Leitung nicht besetzt · Stärke —');
  });

  it('schreibt ohne Lücken keine Sammelzeile (LLH-1742)', () => {
    const md = renderFuehrungsorganisationMarkdown(
      buildFuehrungsorganisation([abschnitt(1, { name: 'EA Süd', leiter_name: 'Vitt' })], []),
      {
        stand: '011200Okt26',
        fuehrungsfunktionen: null,
        einheitenZustand: 'daten',
        einsatzleiter: OHNE_EL,
        dtg: DTG,
      },
    );
    expect(md).toContain('## Gliederung\n\n- **EA Süd**');
    expect(md).not.toContain('ohne Leitung');
  });

  it('nennt den erfassten Einsatzleiter statt der Lücke (LFH-1199)', () => {
    const org = buildFuehrungsorganisation(abschnitte, einheiten);
    const mit = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: null,
      einheitenZustand: 'daten',
      einsatzleiter: {
        art: 'erfasst',
        name: '*KBM* Weber (extern)',
        seit: '2026-10-11 12:30:00',
        nichtMehrDisponiert: false,
      },
      dtg: DTG,
    });
    expect(mit).toContain(
      '## Einsatzleitung\n\n- Einsatzleiter: \\*KBM\\* Weber (extern) (seit 111430okt26)\n',
    );
    expect(mit).not.toContain('Leitung nicht erfasst');
    const grund = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: null,
      einheitenZustand: 'daten',
      einsatzleiter: { art: 'zustand', grund: 'nicht geladen' },
      dtg: DTG,
    });
    expect(grund).toContain('## Einsatzleitung\n\n- Einsatzleiter: nicht geladen\n');
  });

  // Design D7 (i6k6mzed): die Zeile heißt „Führungsfunktionen“ und nennt EL und S1–S7 aus den
  // Mitgliedern; ohne Träger keine Zeile.
  it('nennt die Führungsfunktionen nur mit Trägern, in Katalogfolge mit Namen', () => {
    const org = buildFuehrungsorganisation(abschnitte, einheiten);
    const md = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: [
        { funktion: 'el', kuerzel: 'EL', namen: 'Lea Leitung' },
        { funktion: 's2', kuerzel: 'S2', namen: 'Clara Lage, *Dora*' },
      ],
      einheitenZustand: 'daten',
      einsatzleiter: OHNE_EL,
      dtg: DTG,
    });
    expect(md).toContain('- Führungsfunktionen: EL Lea Leitung · S2 Clara Lage, \\*Dora\\*\n');
    expect(md).not.toContain('Stab:');
    const leer = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: [],
      einheitenZustand: 'daten',
      einsatzleiter: OHNE_EL,
      dtg: DTG,
    });
    expect(leer).not.toContain('Führungsfunktionen:');
    // Was fehlt, steht darin: ein gescheiterter Abruf ist keine leere Liste.
    const fehler = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: 'fehler',
      einheitenZustand: 'daten',
      einsatzleiter: OHNE_EL,
      dtg: DTG,
    });
    expect(fehler).toContain('- Führungsfunktionen: Mitglieder nicht geladen\n');
  });

  it('nennt fehlende Einheiten als Quelle und schreibt die Stärke als „—“', () => {
    const md = renderFuehrungsorganisationMarkdown(buildFuehrungsorganisation(abschnitte, null), {
      stand: 'x',
      fuehrungsfunktionen: null,
      einheitenZustand: 'gesperrt',
      einsatzleiter: OHNE_EL,
      dtg: DTG,
    });
    expect(md).toContain(
      '## Quellen\n\n- Einheiten: nicht freigegeben — Einheiten und Stärken fehlen',
    );
    expect(md).toContain('- **EA Nord** · Rufname EA-N · Leitung Anna Leiter · Stärke —');
  });

  it('schreibt ohne Abschnitte einen Leervermerk statt einer leeren Liste', () => {
    const md = renderFuehrungsorganisationMarkdown(buildFuehrungsorganisation([], []), {
      stand: 'x',
      fuehrungsfunktionen: null,
      einheitenZustand: 'daten',
      einsatzleiter: OHNE_EL,
      dtg: DTG,
    });
    expect(md).toContain('## Gliederung\n\n_(keine Abschnitte und keine Einheiten erfasst)_');
  });

  it('übernimmt Namen als Text, nie als Auszeichnung', () => {
    const md = renderFuehrungsorganisationMarkdown(
      buildFuehrungsorganisation(
        [abschnitt(1, { name: '*Nord* [alt]', leiter_name: '_Kai_' })],
        [],
      ),
      {
        stand: 'x',
        fuehrungsfunktionen: null,
        einheitenZustand: 'daten',
        einsatzleiter: OHNE_EL,
        dtg: DTG,
      },
    );
    const { container } = render(createElement(Markdown, { unterEbene: 1, children: md }));
    expect(container.textContent).toContain('*Nord* [alt]');
    expect(container.textContent).toContain('_Kai_');
    expect(container.querySelector('em')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
  });

  it('übernimmt Namen mit www., http(s):// und @ als Text, ohne Link (LFH-868)', () => {
    const roh = ['www.thw-nord.de', 'https://thw.de/ov', '<https://x.de>', 'ops@thw-nord.de'];
    const md = renderFuehrungsorganisationMarkdown(
      buildFuehrungsorganisation(
        [abschnitt(1, { name: roh[0], leiter_name: roh[3] })],
        [einheit(10, { name: roh[1], abschnitt_id: 1 }), einheit(11, { name: roh[2] })],
      ),
      {
        stand: 'x',
        fuehrungsfunktionen: null,
        einheitenZustand: 'daten',
        einsatzleiter: OHNE_EL,
        dtg: DTG,
      },
    );
    const { container } = render(createElement(Markdown, { unterEbene: 1, children: md }));
    expect(container.querySelector('a')).toBeNull();
    const text = (container.textContent ?? '').replace(/\u2060/g, '');
    for (const wert of roh) expect(text, wert).toContain(wert);
  });
});

describe('renderFuehrungsorganisationMarkdown · Führungsstelle (LFH-1181)', () => {
  it('nennt Bezeichnung und Rufname vor der Leitung, ohne Bezeichnung nur den Rufnamen', () => {
    const org = buildFuehrungsorganisation([], []);
    const mit = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: null,
      einheitenZustand: 'daten',
      einsatzleiter: { art: 'nicht-erfasst' },
      dtg: (utc) => utc,
      fuehrungsstelle: { bezeichnung: 'ELW 2 Musterstadt', rufname: 'Florian 10/1' },
    });
    expect(mit).toContain(
      '## Einsatzleitung\n\n- Führungsstelle ELW 2 Musterstadt · Rufname Florian 10/1\n- Leitung nicht erfasst\n',
    );
    const ohne = renderFuehrungsorganisationMarkdown(org, {
      stand: 'x',
      fuehrungsfunktionen: null,
      einheitenZustand: 'daten',
      einsatzleiter: { art: 'nicht-erfasst' },
      dtg: (utc) => utc,
      fuehrungsstelle: { bezeichnung: null, rufname: 'Florian 10/1' },
    });
    expect(ohne).toContain('- Führungsstelle · Rufname Florian 10/1\n');
  });
});
