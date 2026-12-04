import { describe, expect, it } from 'vitest';
import {
  abschnittDerEinheit,
  buildEinheitOptions,
  groupEinheitOptions,
  besatzungsStaerke,
  besatzungsUrteilVon,
  einheitStaerkeUrteilVon,
  needsOhneFahrzeugKnoten,
  einheitenBaum,
  kraeftebaum,
  detachAbgestellte,
  accumulateStaerke,
  materialImBaum,
  mittelDerEinheit,
  schluesselBisStufe,
  schluesselZumSprung,
  stufeVon,
  type EinheitKnoten,
  type KraeftebaumKnoten,
  type StufenZeile,
  eigeneAbschnitte,
} from './kraeftebaumKern';
import { filtereKraefte, verdichte, type StaerkeSumme } from './kraeftebild';
import { isMaterialAusfall, materialAusfall } from './materialVerdichtungKern';
import { staerkeText } from '../anzeige/staerke';
import type {
  Einheit,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Einsatzabschnitt,
} from '../api/types';

// ── Fixtures (nur die gelesenen Felder zählen) ───────────────────────────────

const ab = (id: number, ueber: number | null = null) =>
  ({
    id,
    einsatz_id: 1,
    ueber_abschnitt_id: ueber,
    name: `A${id}`,
    sortier: id,
  }) as Einsatzabschnitt;

const eh = (
  id: number,
  abschnitt_id: number | null,
  ueber_einheit_id: number | null = null,
  extra: Partial<Einheit> = {},
) =>
  ({
    id,
    einsatz_id: 1,
    abschnitt_id,
    ueber_einheit_id,
    name: `E${id}`,
    fuehrer_id: null,
    ...extra,
  }) as unknown as Einheit;

const p = (
  id: number,
  einheit_id: number | null,
  pos: EinsatzPersonal['staerke_position'] = 'mannschaft',
  fahrzeug_id: number | null = null,
  name = `P${id}`,
) =>
  ({
    id,
    einsatz_id: 1,
    einheit_id,
    fahrzeug_id,
    name,
    staerke_position: pos,
    status_kategorie: 'gebunden',
  }) as EinsatzPersonal;

const fz = (
  id: number,
  einheit_id: number | null,
  funkrufname = `F${id}`,
  soll: EinsatzFahrzeug['soll_besatzung'] = null,
) => ({ id, einsatz_id: 1, einheit_id, funkrufname, soll_besatzung: soll }) as EinsatzFahrzeug;

const mt = (id: number, einheit_id: number | null, status: EinsatzMaterial['status']) =>
  ({
    id,
    einsatz_id: 1,
    einheit_id,
    bezeichnung: `M${id}`,
    menge: 1,
    status,
    art: 'geraet',
    ausgegeben: 0,
  }) as EinsatzMaterial;

const ids = (knoten: readonly EinheitKnoten[]): unknown[] =>
  knoten.map((k) => (k.kinder.length > 0 ? [k.einheit.id, ids(k.kinder)] : k.einheit.id));

// ── 1.1 Einheit-Hierarchie ───────────────────────────────────────────────────

describe('einheitenBaum', () => {
  it('hängt Untereinheiten als Kinder unter ihre Einheit, nicht als eigene Wurzeln', () => {
    const baum = einheitenBaum([eh(1, 10), eh(2, null, 1), eh(3, null, 1)], [ab(10)]);
    expect(baum.map((k) => k.einheit.id)).toEqual([1]);
    expect(baum[0].kinder.map((k) => k.einheit.id)).toEqual([2, 3]);
  });

  it('ordnet die Wurzeln nach Abschnittsrang (Eltern vor Kindern), dann nach Eingabefolge', () => {
    const baum = einheitenBaum(
      [eh(3, null), eh(1, 11), eh(2, 20), eh(4, null, 2), eh(5, 20)],
      [ab(20), ab(10), ab(11, 20)],
    );
    // Rang: 20 → 11 (Kind von 20) → 10; ohne Abschnitt ans Ende.
    expect(baum.map((k) => k.einheit.id)).toEqual([2, 5, 1, 3]);
    expect(baum[0].kinder.map((k) => k.einheit.id)).toEqual([4]);
  });

  it('ordnet auch Geschwister nach Abschnittsrang', () => {
    const baum = einheitenBaum([eh(1, 10), eh(2, 11, 1), eh(3, 10, 1)], [ab(10), ab(11)]);
    expect(baum[0].kinder.map((k) => k.einheit.id)).toEqual([3, 2]);
  });

  it('der Abschnitt einer Einheit ist der eigene, sonst der geerbte', () => {
    const baum = einheitenBaum([eh(1, 10), eh(2, null, 1), eh(3, 11, 1)], [ab(10), ab(11)]);
    expect(baum[0].abschnittId).toBe(10);
    expect(baum[0].kinder.map((k) => [k.einheit.id, k.abschnittId])).toEqual([
      [2, 10],
      [3, 11],
    ]);
  });

  it('Waise: eine Einheit, deren Obereinheit fehlt, wird Wurzel', () => {
    const baum = einheitenBaum([eh(2, null, 99)], []);
    expect(baum.map((k) => k.einheit.id)).toEqual([2]);
  });

  it('Zyklus: keine Einheit verschwindet, keine steht doppelt', () => {
    const baum = einheitenBaum([eh(1, null, 2), eh(2, null, 1), eh(3, null)], []);
    const flach: number[] = [];
    const sammle = (k: readonly EinheitKnoten[]) =>
      k.forEach((x) => {
        flach.push(x.einheit.id);
        sammle(x.kinder);
      });
    sammle(baum);
    expect(flach.sort()).toEqual([1, 2, 3]);
  });
});

describe('abschnittDerEinheit (LLH-1073, design.md D4)', () => {
  const benannt = (id: number, abschnitt: number | null, ueber: number | null = null) =>
    eh(id, abschnitt, ueber, abschnitt != null ? { abschnitt_name: `A${abschnitt}` } : {});

  it('Gruppe ohne eigenen Abschnitt unter einem Zug: der Abschnitt des Zugs', () => {
    const a = abschnittDerEinheit([benannt(1, 7), benannt(2, null, 1)]);
    expect(a.get(2)).toEqual({ id: 7, name: 'A7' });
    expect(a.get(1)).toEqual({ id: 7, name: 'A7' });
  });

  it('eigener Abschnitt der Untereinheit schlägt den des Zugs', () => {
    const a = abschnittDerEinheit([benannt(1, 7), benannt(2, 8, 1)]);
    expect(a.get(2)).toEqual({ id: 8, name: 'A8' });
  });

  it('der nächste Vorfahr mit Abschnitt, nicht die oberste Einheit', () => {
    const a = abschnittDerEinheit([benannt(1, 7), benannt(2, 8, 1), benannt(3, null, 2)]);
    expect(a.get(3)).toEqual({ id: 8, name: 'A8' });
  });

  it('ohne Abschnitt in der Kette, Waise und Zyklus: null', () => {
    const a = abschnittDerEinheit([
      benannt(1, null),
      benannt(2, null, 1),
      benannt(3, null, 99),
      benannt(4, null, 5),
      benannt(5, null, 4),
    ]);
    expect([1, 2, 3, 4, 5].map((id) => a.get(id))).toEqual([null, null, null, null, null]);
  });

  it('einheitenBaum liest denselben Abschnitt', () => {
    const baum = einheitenBaum([benannt(1, 7), benannt(2, 8, 1), benannt(3, null, 2)], []);
    expect(baum[0].kinder[0].abschnittId).toBe(8);
    expect(baum[0].kinder[0].kinder[0].abschnittId).toBe(8);
  });
});

describe('buildEinheitOptions / groupEinheitOptions (LLH-1073, design.md D3)', () => {
  const benannt = (
    id: number,
    name: string,
    abschnitt: number | null,
    ueber: number | null = null,
    extra: Partial<Einheit> = {},
  ) =>
    eh(id, abschnitt, ueber, {
      name,
      ...(abschnitt != null ? { abschnitt_name: `Abschnitt ${abschnitt}` } : {}),
      ...extra,
    });

  it('Baumfolge mit Pfad und dem Abschnitt der Einheit; aufgelöste stehen nicht zur Wahl', () => {
    const optionen = buildEinheitOptions(
      [
        benannt(1, 'Zug 1', 2),
        benannt(2, 'Staffel A', null, 1),
        benannt(3, 'Rettungsstaffel', 1),
        benannt(4, 'Alt', 1, null, { aufgeloest_at: '2026-10-14 10:00:00' } as Partial<Einheit>),
      ],
      [ab(1), ab(2)],
    );
    expect(optionen).toEqual([
      {
        id: 3,
        name: 'Rettungsstaffel',
        pfad: 'Rettungsstaffel',
        tiefe: 0,
        abschnitt: { id: 1, name: 'Abschnitt 1' },
      },
      { id: 1, name: 'Zug 1', pfad: 'Zug 1', tiefe: 0, abschnitt: { id: 2, name: 'Abschnitt 2' } },
      {
        id: 2,
        name: 'Staffel A',
        pfad: 'Zug 1 › Staffel A',
        tiefe: 1,
        abschnitt: { id: 2, name: 'Abschnitt 2' },
      },
    ]);
  });

  it('gruppiert nach Abschnitt in Baumfolge, „ohne Abschnitt“ zuletzt', () => {
    const optionen = buildEinheitOptions(
      [
        benannt(1, 'Zug 1', 2),
        benannt(2, 'Staffel A', null, 1),
        benannt(3, 'Staffel B', 1, 1),
        benannt(4, 'Fremd', null),
        benannt(5, 'Rettungsstaffel', 1),
      ],
      [ab(1), ab(2)],
    );
    const gruppen = groupEinheitOptions(optionen);
    expect(gruppen.map((g) => [g.titel, g.optionen.map((o) => o.pfad)])).toEqual([
      ['Abschnitt 1', ['Rettungsstaffel', 'Zug 1 › Staffel B']],
      ['Abschnitt 2', ['Zug 1', 'Zug 1 › Staffel A']],
      ['ohne Abschnitt', ['Fremd']],
    ]);
  });

  it('ohne Abschnittsliste gilt die Eingabefolge (Materialliste, LLH-1093)', () => {
    const optionen = buildEinheitOptions(
      [
        benannt(1, 'Zug 1', null),
        benannt(2, 'Staffel A', null, 1),
        benannt(4, 'Rettungsstaffel', null),
      ],
      [],
    );
    expect(optionen.map((o) => [o.id, o.pfad, o.tiefe])).toEqual([
      [1, 'Zug 1', 0],
      [2, 'Zug 1 › Staffel A', 1],
      [4, 'Rettungsstaffel', 0],
    ]);
  });

  it('ohne jeden Abschnitt keine Gruppen', () => {
    const optionen = buildEinheitOptions([benannt(1, 'Zug 1', null)], []);
    expect(groupEinheitOptions(optionen)).toEqual([]);
  });
});

describe('detachAbgestellte (LLH-1744, Spec `kraeftebaum`)', () => {
  const abschnitte = [ab(10), ab(11, 10), ab(12)];

  it('eine Untereinheit mit eigenem, anderem Abschnitt wird samt Kindern Wurzel ihres Abschnitts', () => {
    // Zug 1 in 10; Gruppe 2 in 11 mit Trupp 3 (erbt 11); Gruppe 4 ohne Abschnitt (erbt 10).
    const baum = detachAbgestellte(
      [eh(1, 10), eh(2, 11, 1), eh(3, null, 2), eh(4, null, 1)],
      abschnitte,
    );
    expect(ids(baum)).toEqual([
      [1, [4]],
      [2, [3]],
    ]);
    expect(baum[1].abgestelltAus?.id).toBe(1);
    expect(baum[1].abschnittId).toBe(11);
    expect(baum[0].abgestelltAus).toBeUndefined();
    expect(baum[1].kinder[0].abgestelltAus).toBeUndefined();
  });

  it('eine Untereinheit mit demselben eigenen Abschnitt bleibt unter ihrer Einheit', () => {
    const baum = detachAbgestellte([eh(1, 10), eh(2, 10, 1)], abschnitte);
    expect(ids(baum)).toEqual([[1, [2]]]);
  });

  it('ohne eigenen Abschnitt bleibt sie unter einer Obereinheit ohne Abschnitt', () => {
    const baum = detachAbgestellte([eh(1, null), eh(2, null, 1)], abschnitte);
    expect(ids(baum)).toEqual([[1, [2]]]);
  });

  it('mit eigenem Abschnitt löst sie sich auch von einer Obereinheit ohne Abschnitt', () => {
    const baum = detachAbgestellte([eh(1, null), eh(2, 12, 1)], abschnitte);
    expect(ids(baum)).toEqual([2, 1]);
    expect(baum[0].abgestelltAus?.id).toBe(1);
  });

  it('fehlt die Obereinheit in der Auswahl, nennt die ungefilterte Liste sie trotzdem', () => {
    const alle = [eh(1, 10), eh(2, 11, 1)];
    const baum = detachAbgestellte([alle[1]], abschnitte, alle);
    expect(ids(baum)).toEqual([2]);
    expect(baum[0].abgestelltAus?.id).toBe(1);
  });

  it('Waise und Zyklus verlieren keine Einheit', () => {
    const baum = detachAbgestellte([eh(5, 10, 6), eh(6, 11, 5), eh(7, null, 99)], abschnitte);
    const flach: number[] = [];
    const sammle = (k: readonly EinheitKnoten[]) =>
      k.forEach((x) => {
        flach.push(x.einheit.id);
        sammle(x.kinder);
      });
    sammle(baum);
    expect(flach.sort()).toEqual([5, 6, 7]);
  });
});

// ── 1.2 Mittel der Einheit ───────────────────────────────────────────────────

describe('mittelDerEinheit', () => {
  it('Besatzung unter dem Fahrzeug, wer kein Fahrzeug hat, unter „Ohne Fahrzeug“', () => {
    const m = mittelDerEinheit(1, {
      einheiten: [eh(1, null)],
      personal: [p(1, 1, 'mannschaft', 30), p(2, 1, 'fuehrer', 30), p(3, 1)],
      fahrzeuge: [fz(30, 1, 'Florian 1-44-1')],
      material: [],
    });
    expect(m.fahrzeuge).toHaveLength(1);
    expect(m.fahrzeuge[0].besatzung.map((x) => x.person.id)).toEqual([2, 1]);
    expect(m.ohneFahrzeug.map((x) => x.person.id)).toEqual([3]);
    expect(needsOhneFahrzeugKnoten(m)).toBe(true);
  });

  it('ohne Fahrzeug in der Einheit braucht es keinen Knoten „Ohne Fahrzeug“', () => {
    const m = mittelDerEinheit(1, {
      einheiten: [eh(1, null)],
      personal: [p(1, 1)],
      fahrzeuge: [],
      material: [],
    });
    expect(m.ohneFahrzeug.map((x) => x.person.id)).toEqual([1]);
    expect(needsOhneFahrzeugKnoten(m)).toBe(false);
  });

  it('Person auf fremdem Fahrzeug bleibt bei ihrer Einheit und „fährt auf“; das Fahrzeug zählt sie', () => {
    const roh = {
      einheiten: [eh(1, null, null, { name: 'Gr 1' }), eh(2, null, null, { name: 'Gr 2' })],
      personal: [p(1, 1, 'mannschaft', 40), p(2, 2, 'fuehrer', 40)],
      fahrzeuge: [fz(40, 2, 'Florian 2')],
      material: [],
    };
    const a = mittelDerEinheit(1, roh);
    expect(a.fahrzeuge).toEqual([]);
    expect(a.ohneFahrzeug).toEqual([
      expect.objectContaining({ faehrtAuf: 'Florian 2', person: roh.personal[0] }),
    ]);
    const b = mittelDerEinheit(2, roh);
    expect(b.fahrzeuge[0].besatzung.map((x) => x.person.id)).toEqual([2]);
    expect(b.fahrzeuge[0].ist).toEqual({ fuehrer: 1, unterfuehrer: 0, mannschaft: 1 });
    expect(b.fahrzeuge[0].fremd).toEqual([{ einheit: 'Gr 1', anzahl: 1 }]);
  });

  it('ist das Fahrzeug weggefiltert, nennt „fährt auf“ den Namen aus der ungefilterten Liste', () => {
    const alle = [fz(30, 1, 'Florian 1')];
    const m = mittelDerEinheit(
      1,
      {
        einheiten: [eh(1, null)],
        personal: [p(1, 1, 'mannschaft', 30)],
        fahrzeuge: [],
        material: [],
      },
      { fahrzeuge: alle },
    );
    expect(m.ohneFahrzeug[0].faehrtAuf).toBe('Florian 1');
  });

  it('Besatzung Ist zählt auch Personal, das der Filter ausblendet; Soll und Urteil vom Fahrzeug', () => {
    const allesPersonal = [p(1, 1, 'fuehrer', 30), p(2, 1, 'mannschaft', 30)];
    const m = mittelDerEinheit(
      1,
      {
        einheiten: [eh(1, null)],
        personal: [allesPersonal[0]],
        fahrzeuge: [fz(30, 1, 'F', { fuehrer: 1, unterfuehrer: 1, mannschaft: 1 })],
        material: [],
      },
      { personal: allesPersonal },
    );
    expect(m.fahrzeuge[0].besatzung).toHaveLength(1);
    expect(m.fahrzeuge[0].ist).toEqual({ fuehrer: 1, unterfuehrer: 0, mannschaft: 1 });
    expect(m.fahrzeuge[0].urteil).toBe('unterbesetzt');
  });

  it('Reihenfolge: Fahrzeuge nach Funkrufname, Besatzung EF, F, UF, M, dann Name', () => {
    const m = mittelDerEinheit(1, {
      einheiten: [eh(1, null, null, { fuehrer_id: 5 })],
      personal: [
        p(1, 1, 'mannschaft', 10, 'Zander'),
        p(2, 1, 'unterfuehrer', 10, 'Bauer'),
        p(3, 1, 'mannschaft', 10, 'Adler'),
        p(4, 1, 'fuehrer', 10, 'Yilmaz'),
        p(5, 1, 'mannschaft', 10, 'Xaver'),
        p(6, 1, null, 10, 'Abel'),
      ],
      fahrzeuge: [fz(10, 1, 'Florian 10'), fz(11, 1, 'Florian 9')],
      material: [],
    });
    expect(m.fahrzeuge.map((f) => f.fahrzeug.funkrufname)).toEqual(['Florian 9', 'Florian 10']);
    const besatzung = m.fahrzeuge[1].besatzung;
    expect(besatzung.map((x) => x.person.name)).toEqual([
      'Xaver',
      'Yilmaz',
      'Bauer',
      'Adler',
      'Zander',
      'Abel',
    ]);
    expect(besatzung[0].isFuehrer).toBe(true);
  });

  it('Material ist eine Gruppe; Ausfall sind die Status mit Rolle alarm oder achtung', () => {
    const m = mittelDerEinheit(1, {
      einheiten: [eh(1, null)],
      personal: [],
      fahrzeuge: [],
      material: [mt(1, 1, 'einsatzbereit'), mt(2, 1, 'defekt'), mt(3, 1, 'im_einsatz')],
    });
    expect(m.material.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(m.materialAusfall).toBe(1);
    expect(isMaterialAusfall(mt(6, 1, 'verbraucht'))).toBe(true);
    expect(isMaterialAusfall(mt(7, 1, 'desinfektion_noetig'))).toBe(true);
    expect(isMaterialAusfall(mt(8, 1, 'im_einsatz'))).toBe(false);
    expect(materialAusfall([mt(4, 1, 'verbraucht'), mt(5, 1, 'einsatzbereit')])).toBe(1);
  });

  it('Material-Ausfall der Einheit zählt defekt, verbraucht und Desinfektion nötig (Spec kraeftebaum)', () => {
    // Durch `mittelDerEinheit`, nicht nur über `materialAusfall`: zählte der Baum eine eigene
    // Regel (etwa nur „defekt“), wiche die Gruppenzeile von der Materialliste ab.
    const m = mittelDerEinheit(1, {
      einheiten: [eh(1, null)],
      personal: [],
      fahrzeuge: [],
      material: [
        mt(1, 1, 'defekt'),
        mt(2, 1, 'verbraucht'),
        mt(3, 1, 'desinfektion_noetig'),
        mt(4, 1, 'einsatzbereit'),
      ],
    });
    expect(m.material).toHaveLength(4);
    expect(m.materialAusfall).toBe(3);
  });
});

// ── 1.3 Besatzungsrechnung ───────────────────────────────────────────────────

describe('besatzungsStaerke / besatzungsUrteilVon', () => {
  it('zählt eine Kraft ohne Position als Mannschaft', () => {
    expect(besatzungsStaerke([p(1, 1, 'fuehrer'), p(2, 1, null), p(3, 1, 'unterfuehrer')])).toEqual(
      { fuehrer: 1, unterfuehrer: 1, mannschaft: 1 },
    );
  });

  it('nicht erfasst vor allem anderen, dann kein Soll, erfüllt oder unterbesetzt', () => {
    const ist = { fuehrer: 1, unterfuehrer: 0, mannschaft: 3 };
    expect(besatzungsUrteilVon(0, ist, null)).toBe('nicht_erfasst');
    expect(besatzungsUrteilVon(4, ist, null)).toBe('kein_soll');
    expect(besatzungsUrteilVon(4, ist, { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 })).toBe(
      'erfuellt',
    );
    expect(besatzungsUrteilVon(4, ist, { fuehrer: 1, unterfuehrer: 1, mannschaft: 2 })).toBe(
      'unterbesetzt',
    );
  });
});

describe('einheitStaerkeUrteilVon (LLH-1029)', () => {
  const soll = { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 };

  it('ohne Soll kein Urteil', () => {
    expect(einheitStaerkeUrteilVon({ fuehrer: 0, unterfuehrer: 0, mannschaft: 0 }, null)).toBe(
      'kein_soll',
    );
  });

  it('erfüllt nur, wenn JEDE Achse reicht; Überbesetzung einer Achse gleicht keine andere aus', () => {
    expect(einheitStaerkeUrteilVon({ fuehrer: 1, unterfuehrer: 3, mannschaft: 18 }, soll)).toBe(
      'erfuellt',
    );
    expect(einheitStaerkeUrteilVon({ fuehrer: 2, unterfuehrer: 4, mannschaft: 20 }, soll)).toBe(
      'erfuellt',
    );
    // Σ 26 ≥ 22, aber ein Unterführer fehlt.
    expect(einheitStaerkeUrteilVon({ fuehrer: 1, unterfuehrer: 2, mannschaft: 23 }, soll)).toBe(
      'unterbesetzt',
    );
  });

  it('eine Einheit ohne eine einzige Kraft ist unterbesetzt, nicht „nicht erfasst“', () => {
    // Anders als beim Fahrzeug läuft das Personal hier über die Einheit selbst: null Kräfte ist
    // eine Aussage, keine fehlende Erfassung.
    expect(einheitStaerkeUrteilVon({ fuehrer: 0, unterfuehrer: 0, mannschaft: 0 }, soll)).toBe(
      'unterbesetzt',
    );
  });
});

// ── 1.4 Kumulation und „jede Kraft genau einmal“ ────────────────────────────

const eigeneStaerke =
  (personal: readonly EinsatzPersonal[]) =>
  (e: Einheit): StaerkeSumme =>
    verdichte(
      personal.filter((x) => x.einheit_id === e.id),
      [],
      [],
    ).staerke;

describe('accumulateStaerke', () => {
  it('Eltern = eigen + Σ Kinder; Kinder ihre eigene Teilsumme', () => {
    // Zug 1/1/2, Gruppen 0/1/8 und 0/1/8 → Zug 1/3/18//22.
    const personal = [
      p(1, 1, 'fuehrer'),
      p(2, 1, 'unterfuehrer'),
      p(3, 1),
      p(4, 1),
      ...[2, 3].flatMap((g) => [
        p(g * 100, g, 'unterfuehrer'),
        ...Array.from({ length: 8 }, (_, i) => p(g * 100 + i + 1, g)),
      ]),
    ];
    const baum = einheitenBaum([eh(1, null), eh(2, null, 1), eh(3, null, 1)], []);
    const k = accumulateStaerke(baum, eigeneStaerke(personal));
    expect(staerkeText(k.get(1))).toBe('1/3/18//22');
    expect(staerkeText(k.get(2))).toBe('0/1/8//9');
    expect(staerkeText(k.get(3))).toBe('0/1/8//9');
  });
});

describe('kraeftebaum', () => {
  const einheiten = [
    eh(1, 10, null, { name: 'Zug' }),
    eh(2, null, 1, { name: 'Gr 1' }),
    eh(3, null, 1, { name: 'Gr 2' }),
    eh(4, null, 99, { name: 'Waise' }),
  ];
  const personal = [
    p(1, 1, 'fuehrer', 10),
    p(2, 2, 'unterfuehrer', 20),
    p(3, 2, 'mannschaft', 30), // Gr 1, sitzt auf dem Fahrzeug von Gr 2
    p(4, 3),
    p(5, null),
    p(6, 999), // Einheit nicht in der Liste
    p(7, 4),
    p(8, null, 'mannschaft', 10), // ohne Einheit auf dem Zugfahrzeug
  ];
  const fahrzeuge = [fz(10, 1), fz(20, 2), fz(30, 3), fz(40, null)];
  const material = [mt(1, 1, 'defekt'), mt(2, null, 'einsatzbereit')];
  const wurzeln = kraeftebaum({
    abschnitte: [ab(10)],
    einheiten,
    personal,
    fahrzeuge,
    material,
  });

  it('Wurzeln sind eine Liste mit Art; „Ohne Einheit“ ist die letzte', () => {
    expect(wurzeln.map((w) => w.art)).toEqual(['einheit', 'einheit', 'ohne-einheit']);
    const [zug] = wurzeln;
    if (zug.art !== 'einheit') throw new Error('Einheit erwartet');
    expect(ids([zug.knoten])).toEqual([[1, [2, 3]]]);
  });

  it('jede Kraft genau einmal — auch auf fremdem Fahrzeug und ohne Einheit', () => {
    const gesehen: number[] = [];
    const fahrzeugeGesehen: number[] = [];
    const sammle = (m: KraeftebaumKnoten['mittel']) => {
      for (const f of m.fahrzeuge) {
        fahrzeugeGesehen.push(f.fahrzeug.id);
        gesehen.push(...f.besatzung.map((x) => x.person.id));
      }
      gesehen.push(...m.ohneFahrzeug.map((x) => x.person.id));
    };
    const gehe = (k: KraeftebaumKnoten) => {
      sammle(k.mittel);
      k.kinder.forEach(gehe);
    };
    for (const w of wurzeln) {
      if (w.art === 'einheit') gehe(w.knoten);
      else sammle(w.mittel);
    }
    expect(gesehen.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(fahrzeugeGesehen.sort((a, b) => a - b)).toEqual([10, 20, 30, 40]);
    // Person 3 (Gr 1) auf dem Fahrzeug von Gr 2: bei Gr 1 mit „fährt auf“.
    const zug = wurzeln[0];
    if (zug.art !== 'einheit') throw new Error('Einheit erwartet');
    const gr1 = zug.knoten.kinder[0];
    expect(gr1.mittel.ohneFahrzeug).toEqual([
      expect.objectContaining({ faehrtAuf: 'F30', person: personal[2] }),
    ]);
    const gr2 = zug.knoten.kinder[1];
    expect(gr2.mittel.fahrzeuge[0].fremd).toEqual([{ einheit: 'Gr 1', anzahl: 1 }]);
    // Das Zugfahrzeug zählt die Kraft ohne Einheit mit.
    expect(zug.knoten.mittel.fahrzeuge[0].fremd).toEqual([{ einheit: 'ohne Einheit', anzahl: 1 }]);
  });

  it('Σ Wurzeln = verdichte(...).staerke', () => {
    const k = accumulateStaerke(
      wurzeln.flatMap((w) => (w.art === 'einheit' ? [w.knoten] : [])),
      eigeneStaerke(personal),
    );
    const summe = { fuehrer: 0, unterfuehrer: 0, mannschaft: 0, gesamt: 0 };
    for (const w of wurzeln) {
      const s =
        w.art === 'einheit'
          ? k.get(w.knoten.einheit.id)!
          : verdichte(
              [...w.mittel.ohneFahrzeug.map((x) => x.person)].concat(
                w.mittel.fahrzeuge.flatMap((f) => f.besatzung.map((x) => x.person)),
              ),
              [],
              [],
            ).staerke;
      summe.fuehrer += s.fuehrer;
      summe.unterfuehrer += s.unterfuehrer;
      summe.mannschaft += s.mannschaft;
      summe.gesamt += s.gesamt;
    }
    expect(staerkeText(summe)).toBe(staerkeText(verdichte(personal, fahrzeuge, []).staerke));
  });
});

describe('kraeftebaum — nur aktive Kräfte (LLH-1079)', () => {
  // Gr X (3) ist aufgelöst; ihre Untereinheit Trupp (5) zeigt noch auf sie (Waise durch die
  // aufgelöste Über-Einheit) und muss trotzdem sichtbar bleiben. P3 ist entlassen und hängt mit
  // einer veralteten Bindung noch am Zugfahrzeug; P5 zeigt auf die aufgelöste Einheit.
  const einheiten = [
    eh(1, 10, null, { name: 'Zug' }),
    eh(2, null, 1, { name: 'Gr 1' }),
    eh(3, null, 1, { name: 'Gr X', aufgeloest_at: '2026-10-13 15:00:00' }),
    eh(5, null, 3, { name: 'Trupp' }),
  ];
  const entlassen = (x: EinsatzPersonal): EinsatzPersonal => ({
    ...x,
    beendet_at: '2026-10-13 14:00:00',
    beendet_als: 'entlassen',
  });
  const personal = [
    p(1, 1, 'fuehrer', 10),
    p(2, 2, 'unterfuehrer'),
    entlassen(p(3, 2, 'mannschaft', 10)),
    p(4, 5),
    p(5, 3),
  ];
  const fahrzeuge = [fz(10, 1)];
  const wurzeln = kraeftebaum({
    abschnitte: [ab(10)],
    einheiten,
    personal,
    fahrzeuge,
    material: [],
    quelle: { einheiten, personal, fahrzeuge },
  });
  const knotenIds = (k: KraeftebaumKnoten): number[] => [
    k.einheit.id,
    ...k.kinder.flatMap(knotenIds),
  ];
  const personenIds = () => {
    const ids: number[] = [];
    const sammle = (m: KraeftebaumKnoten['mittel']) => {
      for (const f of m.fahrzeuge) ids.push(...f.besatzung.map((x) => x.person.id));
      ids.push(...m.ohneFahrzeug.map((x) => x.person.id));
    };
    const gehe = (k: KraeftebaumKnoten) => {
      sammle(k.mittel);
      k.kinder.forEach(gehe);
    };
    for (const w of wurzeln) {
      if (w.art === 'einheit') gehe(w.knoten);
      else sammle(w.mittel);
    }
    return ids.sort((a, b) => a - b);
  };

  it('eine aufgelöste Einheit steht nicht im Baum, ihre Untereinheit wird Wurzel', () => {
    const alle = wurzeln.flatMap((w) => (w.art === 'einheit' ? knotenIds(w.knoten) : []));
    expect(alle).not.toContain(3);
    expect(alle.sort((a, b) => a - b)).toEqual([1, 2, 5]);
    expect(wurzeln.map((w) => (w.art === 'einheit' ? w.knoten.einheit.id : w.art))).toEqual([
      1,
      5,
      'ohne-einheit',
    ]);
  });

  it('jede aktive Kraft genau einmal, eine entlassene nirgends', () => {
    // P5 zeigt auf die aufgelöste Einheit: sie steht unter „Ohne Einheit“, nicht doppelt.
    expect(personenIds()).toEqual([1, 2, 4, 5]);
    const ohne = wurzeln[wurzeln.length - 1];
    if (ohne.art !== 'ohne-einheit') throw new Error('„Ohne Einheit“ erwartet');
    expect(ohne.mittel.ohneFahrzeug.map((x) => x.person.id)).toEqual([5]);
  });

  it('die Besatzung Ist zählt keine entlassene Kraft, auch nicht aus der ungefilterten Quelle', () => {
    const zug = wurzeln[0];
    if (zug.art !== 'einheit') throw new Error('Einheit erwartet');
    const f10 = zug.knoten.mittel.fahrzeuge[0];
    expect(staerkeText(f10.ist)).toBe(staerkeText({ fuehrer: 1, unterfuehrer: 0, mannschaft: 0 }));
    expect(f10.fremd).toEqual([]);
  });

  it('die kumulierte Stärke zählt nur aktive Kräfte und stimmt mit verdichte überein', () => {
    const k = accumulateStaerke(
      wurzeln.flatMap((w) => (w.art === 'einheit' ? [w.knoten] : [])),
      eigeneStaerke(personal.filter((x) => !x.beendet_at)),
    );
    expect(k.get(1)!.gesamt).toBe(2);
    const ohne = wurzeln[wurzeln.length - 1];
    const ohneSumme = ohne.art === 'ohne-einheit' ? ohne.mittel.ohneFahrzeug.length : 0;
    expect(k.get(1)!.gesamt + k.get(5)!.gesamt + ohneSumme).toBe(
      verdichte(personal, fahrzeuge, []).staerke.gesamt,
    );
  });

  it('mittelDerEinheit lässt Entlassene aus den Listen und aus der Quelle', () => {
    const m = mittelDerEinheit(
      1,
      { einheiten, personal, fahrzeuge, material: [] },
      { einheiten, personal, fahrzeuge },
    );
    expect(m.fahrzeuge[0].besatzung.map((x) => x.person.id)).toEqual([1]);
    expect(m.fahrzeuge[0].ist.mannschaft).toBe(0);
    expect(
      mittelDerEinheit(2, { einheiten, personal, fahrzeuge, material: [] }).ohneFahrzeug.map(
        (x) => x.person.id,
      ),
    ).toEqual([2]);
  });

  /**
   * LLH-1079 Teil II: Fahrzeug und Material tragen den Zustand ebenfalls. Die veraltete Bindung an
   * den Zug steht hier mit Absicht: der Kern lässt die Zeile trotzdem aus (design.md D9).
   */
  it('ein entlassenes Fahrzeug und herausgenommenes Material stehen nirgends', () => {
    const beendet = <T extends object>(x: T, als: 'entlassen' | 'storniert' = 'entlassen'): T => ({
      ...x,
      beendet_at: '2026-10-13 14:00:00',
      beendet_als: als,
    });
    const fzListe = [fz(10, 1), beendet(fz(11, 1)), beendet(fz(12, null), 'storniert')];
    const mtListe = [mt(20, 1, 'einsatzbereit'), beendet(mt(21, 1, 'einsatzbereit'))];
    const baum = kraeftebaum({
      abschnitte: [ab(10)],
      einheiten,
      personal: [],
      fahrzeuge: fzListe,
      material: mtListe,
      quelle: { einheiten, personal: [], fahrzeuge: fzListe },
    });
    const zug = baum[0];
    if (zug.art !== 'einheit') throw new Error('Einheit erwartet');
    expect(zug.knoten.mittel.fahrzeuge.map((f) => f.fahrzeug.id)).toEqual([10]);
    expect(zug.knoten.mittel.material.map((m) => m.id)).toEqual([20]);
    // Ohne aktive Kraft ohne Einheit gibt es keine Wurzel „Ohne Einheit“.
    expect(baum.some((w) => w.art === 'ohne-einheit')).toBe(false);

    const m = mittelDerEinheit(1, {
      einheiten,
      personal: [],
      fahrzeuge: fzListe,
      material: mtListe,
    });
    expect(m.fahrzeuge.map((f) => f.fahrzeug.id)).toEqual([10]);
    expect(m.material.map((x) => x.id)).toEqual([20]);
  });
});

// ── 1.5 Ausklappstufen ───────────────────────────────────────────────────────

describe('schluesselBisStufe / stufeVon', () => {
  const z = (key: string, art: string, children?: StufenZeile[]): StufenZeile => ({
    key,
    art,
    children,
  });
  const zeilen: StufenZeile[] = [
    z('eh-1', 'einheit', [
      z('ef-1', 'fahrzeug', [z('ep-1', 'person')]),
      z('mtl-1', 'material-gruppe', [z('em-1', 'material')]),
      z('eh-2', 'einheit', [z('ep-2', 'person')]),
    ]),
    z('eh-3', 'einheit'),
    z('eh-ohne', 'einheit', [z('ep-3', 'person')]),
  ];

  it('„Einheiten“ öffnet nur Knoten mit Einheit-Kindern', () => {
    expect(schluesselBisStufe(zeilen, 'einheiten')).toEqual(['eh-1']);
  });

  it('„mit Fahrzeugen“ öffnet jede Einheit mit Kindern, Fahrzeuge und Gruppen bleiben zu', () => {
    expect(schluesselBisStufe(zeilen, 'fahrzeuge')).toEqual(['eh-1', 'eh-2', 'eh-ohne']);
  });

  it('„alles“ öffnet jeden Knoten mit Kindern', () => {
    expect(schluesselBisStufe(zeilen, 'alles')).toEqual([
      'eh-1',
      'ef-1',
      'mtl-1',
      'eh-2',
      'eh-ohne',
    ]);
  });

  it('die Stufe ist aus den offenen Schlüsseln abgeleitet', () => {
    expect(stufeVon(zeilen, ['eh-1'])).toBe('einheiten');
    expect(stufeVon(zeilen, [])).toBe('einheiten');
    expect(stufeVon(zeilen, ['eh-ohne', 'eh-2', 'eh-1'])).toBe('fahrzeuge');
    expect(stufeVon(zeilen, schluesselBisStufe(zeilen, 'alles'))).toBe('alles');
    // Ein einzeln zugeklapptes Fahrzeug fällt auf die nächste vollständige Stufe zurück.
    expect(stufeVon(zeilen, ['eh-1', 'eh-2', 'eh-ohne', 'mtl-1'])).toBe('fahrzeuge');
  });

  it('bei gleichen Schlüsselmengen gilt die gewählte Stufe, solange sie genau passt', () => {
    // Zug mit einer Gruppe ohne Mittel: alle drei Stufen öffnen nur den Zug.
    const flach: StufenZeile[] = [
      {
        key: 'eh-1',
        art: 'einheit',
        children: [{ key: 'eh-2', art: 'einheit' }],
      },
    ];
    for (const s of ['einheiten', 'fahrzeuge', 'alles'] as const) {
      expect(schluesselBisStufe(flach, s)).toEqual(['eh-1']);
      expect(stufeVon(flach, ['eh-1'], s)).toBe(s);
    }
    expect(stufeVon(flach, ['eh-1'])).toBe('einheiten');
    // Passt die gewählte Stufe nicht mehr (Zeile von Hand zugeklappt), gilt die abgeleitete.
    expect(stufeVon(zeilen, ['eh-1'], 'alles')).toBe('einheiten');
    expect(stufeVon(zeilen, ['eh-1', 'eh-2', 'eh-ohne', 'mtl-1'], 'alles')).toBe('fahrzeuge');
  });
});

// ── Sprung auf eine Einheit (LLH-1049, Spec `kraeftebaum`) ────────────────────

describe('schluesselZumSprung', () => {
  const z = (key: string, art: string, children?: StufenZeile[]): StufenZeile => ({
    key,
    art,
    children,
  });
  const zeilen: StufenZeile[] = [
    z('eh-1', 'einheit', [
      z('ef-1', 'fahrzeug', [z('ep-1', 'person')]),
      z('eh-2', 'einheit', [
        z('ef-2', 'fahrzeug', [z('ep-2', 'person')]),
        z('eh-3', 'einheit', [z('ef-3', 'fahrzeug', [z('ep-3', 'person')])]),
      ]),
    ]),
    z('eh-4', 'einheit', [z('ef-4', 'fahrzeug'), z('eh-5', 'einheit', [z('ef-5', 'fahrzeug')])]),
    z('eh-ohne', 'einheit', [z('ep-9', 'person')]),
  ];

  it('öffnet den Teilbaum der Einheit bis „mit Fahrzeugen“, Fahrzeuge bleiben zu', () => {
    expect(schluesselZumSprung(zeilen, 'eh-1')).toEqual(['eh-1', 'eh-2', 'eh-3']);
  });

  it('öffnet auch die übergeordneten Einheiten einer Untereinheit', () => {
    expect(schluesselZumSprung(zeilen, 'eh-3')).toEqual(['eh-1', 'eh-2', 'eh-3']);
    expect(schluesselZumSprung(zeilen, 'eh-5')).toEqual(['eh-4', 'eh-5']);
  });

  it('eine unbekannte Einheit oder eine Zeile anderer Art liefert nichts', () => {
    expect(schluesselZumSprung(zeilen, 'eh-99')).toBeNull();
    expect(schluesselZumSprung(zeilen, 'ef-2')).toBeNull();
    expect(schluesselZumSprung([], 'eh-1')).toBeNull();
  });

  it('eine Einheit ohne Kinder öffnet nur ihre Vorfahren', () => {
    const flach: StufenZeile[] = [z('eh-1', 'einheit', [z('eh-2', 'einheit')])];
    expect(schluesselZumSprung(flach, 'eh-2')).toEqual(['eh-1']);
  });
});

// ── LLH-1225 D14: Material dort, wo es ist ──────────────────────────────────

/** Ein Posten an einem Ort (LLH-1224: genau eine Ort-Spalte gesetzt). */
const mo = (
  id: number,
  ort: Partial<Pick<EinsatzMaterial, 'einheit_id' | 'einsatz_fahrzeug_id' | 'uhs_id' | 'br_id'>>,
  status: EinsatzMaterial['status'] = 'einsatzbereit',
) =>
  ({
    ...mt(id, null, status),
    einsatz_fahrzeug_id: null,
    uhs_id: null,
    br_id: null,
    ...ort,
  }) as EinsatzMaterial;

describe('materialImBaum (LLH-1225 D14)', () => {
  const fahrzeuge = [fz(10, 1), fz(20, null)];

  it('ordnet jeden Posten über seinen Ort: Einheit, Fahrzeug, ohne Ort; UHS und BR nicht', () => {
    expect(materialImBaum(mo(1, { einheit_id: 1 }), fahrzeuge)).toEqual({
      art: 'einheit',
      einheitId: 1,
    });
    expect(materialImBaum(mo(2, { einsatz_fahrzeug_id: 10 }), fahrzeuge)).toEqual({
      art: 'fahrzeug',
      fahrzeugId: 10,
    });
    expect(materialImBaum(mo(3, {}), fahrzeuge)).toEqual({ art: 'ohne-einheit' });
    expect(materialImBaum(mo(4, { uhs_id: 3 }), fahrzeuge)).toBeNull();
    expect(materialImBaum(mo(5, { br_id: 2 }), fahrzeuge)).toBeNull();
  });

  it('Beladung eines Fahrzeugs, das nicht im Baum steht, steht auch nicht im Baum', () => {
    expect(materialImBaum(mo(6, { einsatz_fahrzeug_id: 99 }), fahrzeuge)).toBeNull();
  });
});

describe('kraeftebaum — Beladung und Material am Ort (LLH-1225 D14)', () => {
  const einheiten = [eh(1, 10, null, { name: 'Zug' })];
  const fahrzeuge = [fz(10, 1, 'LF 1'), fz(20, null, 'MTW')];
  const material = [
    mo(1, { einheit_id: 1 }),
    mo(2, { einsatz_fahrzeug_id: 10 }, 'defekt'),
    mo(3, { einsatz_fahrzeug_id: 10 }),
    mo(4, { einsatz_fahrzeug_id: 20 }, 'verbraucht'),
    mo(5, { uhs_id: 3 }, 'defekt'),
    mo(6, { br_id: 2 }),
    mo(7, {}),
  ];
  const wurzeln = kraeftebaum({
    abschnitte: [ab(10)],
    einheiten,
    personal: [],
    fahrzeuge,
    material,
  });
  const zug = wurzeln[0];
  const ohne = wurzeln[wurzeln.length - 1];
  if (zug.art !== 'einheit' || ohne.art !== 'ohne-einheit') throw new Error('Wurzeln erwartet');

  it('Beladung steht unter ihrem Fahrzeug, die Gruppe „Material“ trägt nur die eigenen Posten', () => {
    expect(zug.knoten.mittel.material.map((m) => m.id)).toEqual([1]);
    const lf = zug.knoten.mittel.fahrzeuge[0];
    expect(lf.beladung.map((m) => m.id)).toEqual([2, 3]);
    expect(lf.beladungAusfall).toBe(1);
  });

  it('defekte Beladung tönt die Einheit: ihr Ausfall zählt die Beladung der eigenen Fahrzeuge', () => {
    expect(zug.knoten.mittel.materialAusfall).toBe(1);
  });

  it('ein Fahrzeug ohne Einheit trägt seine Beladung unter „Ohne Einheit“', () => {
    expect(ohne.mittel.fahrzeuge[0].beladung.map((m) => m.id)).toEqual([4]);
    expect(ohne.mittel.materialAusfall).toBe(1);
  });

  it('„Ohne Einheit“ nimmt nur Material ohne Ort; UHS und BR stehen nicht im Baum', () => {
    expect(ohne.mittel.material.map((m) => m.id)).toEqual([7]);
    const alle = [
      ...zug.knoten.mittel.material,
      ...zug.knoten.mittel.fahrzeuge.flatMap((f) => f.beladung),
      ...ohne.mittel.material,
      ...ohne.mittel.fahrzeuge.flatMap((f) => f.beladung),
    ].map((m) => m.id);
    expect(alle.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 7]);
  });

  it('mittelDerEinheit ordnet nach dem Ort: Beladung an den eigenen Fahrzeugen, keine fremde', () => {
    const roh = { einheiten, personal: [], fahrzeuge, material };
    const m = mittelDerEinheit(1, roh);
    expect(m.material.map((x) => x.id)).toEqual([1]);
    expect(m.fahrzeuge.map((f) => f.beladung.map((x) => x.id))).toEqual([[2, 3]]);
    expect(m.materialAusfall).toBe(1);
    const o = mittelDerEinheit(null, roh);
    expect(o.material.map((x) => x.id)).toEqual([7]);
    expect(o.fahrzeuge.map((f) => f.beladung.map((x) => x.id))).toEqual([[4]]);
  });
});

describe('kraeftebaum — Suche über Fahrzeug und Beladung (LLH-1250)', () => {
  const einheiten = [eh(1, 10, null, { name: 'Zug' })];
  const fahrzeuge = [fz(10, 1, 'LF 1'), fz(20, 1, 'MTW')];
  const material = [
    { ...mo(1, { einheit_id: 1 }), bezeichnung: 'Trage' },
    { ...mo(2, { einsatz_fahrzeug_id: 10 }), bezeichnung: 'Schere' },
    { ...mo(3, { einsatz_fahrzeug_id: 10 }), bezeichnung: 'Spreizer' },
    { ...mo(4, { einsatz_fahrzeug_id: 20 }), bezeichnung: 'Funkgerät' },
  ];
  const nachSuche = (suche: string) => {
    const wurzeln = kraeftebaum(
      filtereKraefte(
        { abschnitte: [ab(10)], einheiten, personal: [], fahrzeuge, material },
        { abschnittId: null, traeger: null, kategorie: null, suche },
      ),
    );
    const zug = wurzeln[0];
    if (zug.art !== 'einheit') throw new Error('Einheit erwartet');
    return {
      einheit: zug.knoten.einheit.name,
      fahrzeuge: zug.knoten.mittel.fahrzeuge.map((f) => [
        f.fahrzeug.funkrufname,
        f.beladung.map((m) => m.bezeichnung),
      ]),
      material: zug.knoten.mittel.material.map((m) => m.bezeichnung),
    };
  };

  it('ein Treffer am Fahrzeug zeigt seine ganze Beladung mit', () => {
    expect(nachSuche('lf')).toEqual({
      einheit: 'Zug',
      fahrzeuge: [['LF 1', ['Schere', 'Spreizer']]],
      material: [],
    });
  });

  it('ein Treffer an einem Posten zeigt das tragende Fahrzeug und seine Einheit, nicht die übrige Beladung', () => {
    expect(nachSuche('sprei')).toEqual({
      einheit: 'Zug',
      fahrzeuge: [['LF 1', ['Spreizer']]],
      material: [],
    });
  });

  it('trifft die Suche weder Fahrzeug noch Beladung, fehlen beide', () => {
    expect(nachSuche('trage')).toEqual({ einheit: 'Zug', fahrzeuge: [], material: ['Trage'] });
  });
});

const ABSCHNITTE = [
  { id: 1, ueber_abschnitt_id: null },
  { id: 11, ueber_abschnitt_id: 1 },
  { id: 2, ueber_abschnitt_id: null },
];

describe('eigeneAbschnitte (LLH-1057)', () => {
  it('nimmt den Abschnitt samt aller Unterabschnitte', () => {
    expect([...eigeneAbschnitte(1, ABSCHNITTE)].sort()).toEqual([1, 11]);
    expect([...eigeneAbschnitte(2, ABSCHNITTE)]).toEqual([2]);
  });

  it('bricht einen Zyklus ab', () => {
    const zyklus = [
      { id: 1, ueber_abschnitt_id: 2 },
      { id: 2, ueber_abschnitt_id: 1 },
    ];
    expect([...eigeneAbschnitte(1, zyklus)].sort()).toEqual([1, 2]);
  });
});
