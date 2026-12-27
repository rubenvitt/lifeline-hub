import { describe, expect, it } from 'vitest';
import type { VorlageVorschau, VorschauPersonal } from '../../api/types';
import { LEERE_WAHL, reconcileWahl, setWahl } from '../../einheit/ausVorlageKern';
import {
  bildenFolge,
  bildenText,
  buildGruppen,
  findMitkommende,
  gebildetText,
  groessterText,
  reconcileGueltig,
  suggestName,
  zeilenGrund,
} from './bildenKern';
import { einheit, person } from './kraefteFixture';
import { vorschau, vorschauFahrzeug, vorschauPerson } from './vorlageFixture';

const wahlVon = (v: VorlageVorschau) => reconcileWahl(LEERE_WAHL, v);
const bei2 = { zustand: 'gebunden', einheit_id: 2, einheit_name: 'Betreuungsgruppe' } as const;
const bei3 = { zustand: 'gebunden', einheit_id: 3, einheit_name: 'Logistiktrupp' } as const;

describe('Was die Taste nennt', () => {
  it('Einheiten, Fahrzeuge und Kräfte, die entstehen', () => {
    const v = vorschau();
    let wahl = wahlVon(v);
    expect(bildenText(v, wahl, [])).toBe('Zug mit 1 Untereinheit und 2 Fahrzeugen bilden');
    for (const p of v.knoten[1].personal) wahl = setWahl(wahl, 'personal', p, true);
    expect(bildenText(v, wahl, [])).toBe(
      'Zug mit 1 Untereinheit, 2 Fahrzeugen und 2 Kräften bilden',
    );
  });

  it('nichts, was nicht mitkommt', () => {
    const v = vorschau({ knoten: [{ ...vorschau().knoten[0], fahrzeuge: [] }] });
    expect(bildenText(v, wahlVon(v), [])).toBe('Zug bilden');
  });

  it('zählt auch, wer auf einem Fahrzeug sitzt und deshalb mitkommt, aber niemanden doppelt', () => {
    const v = vorschau();
    v.knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', { zustand: 'frei', ef_id: 20 });
    v.knoten[1].personal[0] = vorschauPerson(201, 'Anna', { zustand: 'frei', ep_id: 1 });
    const personal = [1, 2].map((id) => ({ ...person(id, null), fahrzeug_id: 20 }));
    const wahl = setWahl(wahlVon(v), 'personal', v.knoten[1].personal[0], true);
    const mit = findMitkommende(v, wahl, personal, []);
    expect(mit!.map((p) => p.id)).toEqual([1, 2]);
    expect(bildenText(v, wahl, mit)).toContain('2 Fahrzeugen und 2 Kräften');
    expect(bildenFolge(v, wahl, mit)).toContain('Als Besatzung kommt mit: Person 2.');
  });

  it('sagt „samt Besatzung“, wenn sie niemand zählen kann', () => {
    const v = vorschau();
    v.knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', { zustand: 'frei', ef_id: 20 });
    expect(findMitkommende(v, wahlVon(v), null, [])).toBeNull();
    expect(bildenText(v, wahlVon(v), null)).toBe(
      'Zug mit 1 Untereinheit und 2 Fahrzeugen samt Besatzung bilden',
    );
  });

  it('hält Platz für alles, was sich wählen lässt', () => {
    const v = vorschau();
    v.knoten[1].fahrzeuge.push(vorschauFahrzeug(103, '83-2', bei2));
    expect(groessterText(v, [], [])).toBe(
      'Zug mit 1 Untereinheit, 3 Fahrzeugen und 2 Kräften bilden',
    );
  });

  it('auch für die Besatzung, die mit einem Fahrzeug käme, und zählt niemanden doppelt', () => {
    const v = vorschau();
    v.knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', { ...bei2, ef_id: 20 });
    v.knoten[1].personal[0] = vorschauPerson(201, 'Anna', { ...bei2, ep_id: 1, ef_id: 20 });
    const personal = [1, 2, 3].map((id) => ({ ...person(id, 2), fahrzeug_id: 20 }));
    // Anna und Bernd aus der Vorlage, dazu zwei Personen, die mit 83-1 kommen.
    expect(groessterText(v, personal, [])).toContain('2 Fahrzeugen und 4 Kräften');
    expect(groessterText(v, null, [])).toContain('2 Fahrzeugen samt Besatzung und 2 Kräften');
  });
});

describe('Wer mitkommt, weil das Fahrzeug mitkommt', () => {
  it('nicht der Einheitsführer der alten Einheit und niemand aus einer dritten', () => {
    const v = vorschau();
    v.knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', { ...bei2, ef_id: 20 });
    const auf20 = (id: number, eid: number | null) => ({ ...person(id, eid), fahrzeug_id: 20 });
    const personal = [auf20(1, 2), auf20(2, 2), auf20(3, 3), auf20(4, null), person(5, 2)];
    const einheiten = [einheit(2, 'Betreuungsgruppe', null, { fuehrer_id: 1 })];
    const ohne = wahlVon(v);
    expect(findMitkommende(v, ohne, personal, einheiten)).toEqual([]);
    const wahl = setWahl(ohne, 'fahrzeug', v.knoten[1].fahrzeuge[0], true);
    expect(findMitkommende(v, wahl, personal, einheiten)!.map((p) => p.id)).toEqual([2, 4]);
  });
});

describe('Die drei Gruppen', () => {
  const v = vorschau();
  v.knoten[1].fahrzeuge = [
    vorschauFahrzeug(102, '83-1', bei2),
    vorschauFahrzeug(103, '85-2', { zustand: 'ausser_dienst' }),
    vorschauFahrzeug(104, '83-3'),
  ];
  v.knoten[1].personal = [
    vorschauPerson(201, 'Anna', { fahrzeug_id: 102 }),
    vorschauPerson(202, 'Bernd', { ...bei2, einheitsfuehrer: true }),
  ];
  const g = buildGruppen(v, wahlVon(v), [], []);

  it('trennen nach der Folge, nicht nach dem Baum', () => {
    expect(g.kommtMit.map((k) => [k.name, k.zeilen.map((z) => z.name)])).toEqual([
      ['Sanitätszug', ['11-1']],
      ['Rettungsstaffel', ['83-3']],
    ]);
    expect(g.personen.map((z) => z.name)).toEqual(['Anna']);
    expect(g.woanders.map((z) => [z.name, z.neben])).toEqual([
      ['83-1', 'RTW, ist bei Betreuungsgruppe, würde dort fehlen'],
      ['Bernd', 'führt Betreuungsgruppe, würde dort fehlen'],
    ]);
    expect(g.gehtNicht.map((z) => [z.name, z.neben])).toEqual([['85-2', 'außer Dienst']]);
  });

  it('wählen nur vor, was frei ist, und nie jemanden', () => {
    expect(g.kommtMit.flatMap((k) => k.zeilen).every((z) => z.an)).toBe(true);
    expect([...g.personen, ...g.woanders].some((z) => z.an)).toBe(false);
  });

  it('sagen, wenn eine Person ohne ihr Fahrzeug käme', () => {
    expect(g.personen[0].neben).toBe('Rettungsstaffel, ohne Fahrzeug');
  });

  it('warnen, wenn es eine Untereinheit dieses Namens schon gibt', () => {
    const mit = buildGruppen(v, wahlVon(v), [], [einheit(5, 'Rettungsstaffel', null)]);
    expect(mit.kommtMit[1].isNameVergeben).toBe(true);
    expect(mit.kommtMit[0].isNameVergeben).toBe(false);
  });
});

describe('Was sich seit der Wahl geändert hat', () => {
  it('fällt aus der Wahl und wird genannt: vergeben, umgezogen, außer Dienst', () => {
    const alt = vorschau();
    alt.knoten[1].fahrzeuge.push(vorschauFahrzeug(103, '83-2', bei2));
    let wahl = setWahl(wahlVon(alt), 'fahrzeug', alt.knoten[1].fahrzeuge[1], true);
    wahl = setWahl(wahl, 'personal', alt.knoten[1].personal[0], true);
    expect(reconcileGueltig(alt, wahl).verloren).toEqual([]);

    const neu = vorschau();
    neu.knoten[1].fahrzeuge = [
      vorschauFahrzeug(102, '83-1', bei2),
      vorschauFahrzeug(103, '83-2', bei3),
    ];
    neu.knoten[1].personal[0] = vorschauPerson(201, 'Anna', { zustand: 'ausser_dienst' });
    const { wahl: gueltig, verloren } = reconcileGueltig(neu, wahl);
    expect(verloren).toEqual([
      '83-1, inzwischen bei Betreuungsgruppe',
      '83-2, inzwischen bei Logistiktrupp',
      'Anna, inzwischen außer Dienst',
    ]);
    expect(bildenText(neu, gueltig, [])).toBe('Zug mit 1 Untereinheit und 1 Fahrzeug bilden');
  });

  it('wechselt eine Person in ihrer Einheit das Fahrzeug, heißt es so und nicht „vergeben“', () => {
    const anna = (teil: Partial<VorschauPersonal>) => {
      const v = vorschau();
      v.knoten[1].personal[0] = vorschauPerson(201, 'Anna', { ...bei2, ep_id: 1, ...teil });
      return v;
    };
    const alt = anna({ ef_id: 20, fahrzeug_name: '83-1' });
    const wahl = setWahl(wahlVon(alt), 'personal', alt.knoten[1].personal[0], true);
    const steht = (neu: VorlageVorschau) => {
      const { wahl: gueltig, verloren } = reconcileGueltig(neu, wahl);
      const zeile = buildGruppen(neu, gueltig, [], []).woanders.find((z) => z.name === 'Anna')!;
      return [verloren, zeilenGrund('in «Betreuungsgruppe»', zeile)];
    };
    expect(steht(anna({ ef_id: 21, fahrzeug_name: '83-2' }))).toEqual([
      ['Anna, inzwischen auf 83-2'],
      'inzwischen auf 83-2',
    ]);
    expect(steht(anna({ ef_id: null, fahrzeug_name: null }))).toEqual([
      ['Anna, inzwischen ohne Fahrzeug'],
      'inzwischen ohne Fahrzeug',
    ]);
    // Woanders hin ist sie vergeben, mit oder ohne Fahrzeug.
    expect(steht(anna({ ...bei3, ef_id: 21, fahrzeug_name: '83-2' }))).toEqual([
      ['Anna, inzwischen bei Logistiktrupp'],
      'in «Betreuungsgruppe»',
    ]);
  });
});

describe('Die Folge vor dem Bilden', () => {
  it('nennt den einen Eintrag, und dass es sich nicht zurücknehmen lässt', () => {
    expect(bildenFolge(undefined, LEERE_WAHL, [])).toBe(
      'Ein ETB-Eintrag. Lässt sich nicht zurücknehmen.',
    );
  });

  it('nennt, wem etwas fehlt und wessen Führung endet', () => {
    const v = vorschau();
    v.knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', bei2);
    v.knoten[1].personal[0] = vorschauPerson(201, 'Anna', { ...bei2, einheitsfuehrer: true });
    let wahl = setWahl(wahlVon(v), 'fahrzeug', v.knoten[1].fahrzeuge[0], true);
    wahl = setWahl(wahl, 'personal', v.knoten[1].personal[0], true);
    expect(bildenFolge(v, wahl, [])).toBe(
      'Fehlt dann bei Betreuungsgruppe: 83-1, Anna (Führung endet). ' +
        'Ein ETB-Eintrag. Lässt sich nicht zurücknehmen.',
    );
  });
});

describe('Der Name', () => {
  it('schlägt den der Vorlage vor, sonst den nächsten freien', () => {
    expect(suggestName('Zug', [])).toBe('Zug');
    const da = [einheit(1, 'Zug', null), einheit(2, 'zug 2', null)];
    expect(suggestName('Zug', da)).toBe('Zug 3');
    expect(suggestName('x'.repeat(200), [einheit(1, 'x'.repeat(200), null)])).toHaveLength(200);
  });
});

it('Die Quittung nennt, was der Server gebildet hat', () => {
  const antwort = {
    einheit_id: 9,
    einheit_ids: [9, 10],
    fahrzeuge: [1],
    personal: [],
    material: [],
  };
  expect(gebildetText('2. Zug', antwort)).toBe('2. Zug gebildet, 1 Untereinheit, 1 Fahrzeug');
  expect(gebildetText('2. Zug')).toBe('2. Zug gebildet');
});
