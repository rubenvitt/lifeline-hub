import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type {
  Abloesung,
  Auftrag,
  AuftragEmpfaenger,
  Einheit,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Einsatzabschnitt,
  Erinnerung,
  EtbEintragAnzeige,
  Gefahrengebiet,
  LetzteRueckmeldung,
  PegelAnzeige,
} from '../../api/types';
import {
  abschnittGruende,
  abschnittZeilen,
  empfaengerText,
  entscheidungenAuswahl,
  folgeText,
  markenBewertung,
  naechsteMarken,
  offeneAuftraege,
  warnstufeKennzahlVon,
  warnstufeNotiz,
  zeitpunkt,
} from './ueberblickDaten';
import { lagebesprechungZustand } from '../../lagebesprechung/lagebesprechungZustand';

dayjs.extend(utc);

/** Feste Uhr: 14:00 UTC. Wire-Strings sind UTC ohne Zone. */
const JETZT = dayjs.utc('2026-09-21 14:00:00');
const vor = (min: number) => JETZT.subtract(min, 'minute').format('YYYY-MM-DD HH:mm:ss');
const nach = (min: number) => JETZT.add(min, 'minute').format('YYYY-MM-DD HH:mm:ss');

const empfaenger = (over: Partial<AuftragEmpfaenger> = {}): AuftragEmpfaenger => ({
  id: 1,
  auftrag_id: 1,
  empfaenger_typ: 'abschnitt',
  snap_anzeige: 'EA Nord',
  ...over,
});

let naechsteId = 1;
const auftrag = (over: Partial<Auftrag> = {}): Auftrag =>
  ({
    id: naechsteId++,
    einsatz_id: 1,
    auftrag_text: 'Deich sichern',
    bearbeitungsstatus: 'offen',
    ist_ueberfaellig: false,
    frist_at: null,
    erteilt_at: vor(30),
    quell_etb_eintrag_id: null,
    empfaenger: [],
    ...over,
  }) as unknown as Auftrag;

const abschnitt = (id: number, name: string, over: Partial<Einsatzabschnitt> = {}) =>
  ({
    id,
    einsatz_id: 1,
    name,
    sortier: id,
    sprechgruppen: [],
    ueber_abschnitt_id: null,
    leiter_name: null,
    ...over,
  }) as unknown as Einsatzabschnitt;

const einheit = (
  id: number,
  abschnitt_id: number | null,
  ueber_einheit_id: number | null = null,
  kat: 'verfuegbar' | 'gebunden' | 'nicht_verfuegbar' | null = null,
) =>
  ({
    id,
    name: `E${id}`,
    abschnitt_id,
    ueber_einheit_id,
    soll: null,
    status: kat
      ? { quelle: 'gemischt', kategorie: kat, verteilung: [] }
      : { quelle: 'ohne', verteilung: [] },
  }) as unknown as Einheit;

const personal = (
  id: number,
  einheit_id: number | null,
  pos: 'fuehrer' | 'unterfuehrer' | 'mannschaft',
  kat: 'verfuegbar' | 'gebunden' | 'nicht_verfuegbar' | null,
) =>
  ({
    id,
    name: `P${id}`,
    einheit_id,
    staerke_position: pos,
    status_kategorie: kat,
  }) as unknown as EinsatzPersonal;

const fahrzeug = (
  id: number,
  einheit_id: number | null,
  kat: 'verfuegbar' | 'gebunden' | 'nicht_verfuegbar' | null,
) =>
  ({ id, funkrufname: `F${id}`, einheit_id, status_kategorie: kat }) as unknown as EinsatzFahrzeug;

const etb = (id: number, ereigniszeit: string, typ = 'entscheidung') =>
  ({
    id,
    lfd_nr: id,
    typ,
    ereigniszeit,
    inhalt: `E${id}`,
    erfasser_name: 'Vitt',
    folgeauftraege: [],
    anhaenge: [],
  }) as unknown as EtbEintragAnzeige;

describe('zeitpunkt', () => {
  it('liest Wire-Zeit als UTC, nicht als Ortszeit', () => {
    expect(zeitpunkt('2026-09-21 14:00:00')!.toISOString()).toBe('2026-09-21T14:00:00.000Z');
    expect(zeitpunkt(null)).toBeNull();
    expect(zeitpunkt('kaputt')).toBeNull();
  });
});

describe('Kennzahlen', () => {
  it('Warnstufe: höchste Stufe als Wort, Ton aus dem Kennzahl-Vertrag', () => {
    const g = (w: string) => ({ hoechste_warnstufe: w }) as unknown as Gefahrengebiet;
    expect(warnstufeKennzahlVon([])).toMatchObject({ wort: 'keine', ton: 'neutral' });
    expect(warnstufeKennzahlVon([g('niedrig'), g('mittel')])).toMatchObject({
      wort: 'mittel',
      ton: 'achtung',
      anzahlAktiv: 2,
    });
    expect(warnstufeKennzahlVon([g('mittel'), g('hoch')])).toMatchObject({
      wort: 'hoch',
      ton: 'alarm',
    });
  });

  it('Warnstufen-Notiz: Gebietszahl, mit Pegel die Pegel-Notiz dahinter (LFH-606)', () => {
    expect(warnstufeNotiz(1, null)).toBe('1 Gefahrengebiet mit Warnstufe');
    expect(warnstufeNotiz(0, null)).toBe('0 Gefahrengebiete mit Warnstufe');
    expect(warnstufeNotiz(2, 'Pegel 6,84 m steigend')).toBe(
      '2 Gefahrengebiete mit Warnstufe · Pegel 6,84 m steigend',
    );
  });

  /** LLH-1090: „keine“ ist die Vorgabe jeder Zelle; ungeprüft heißt „unbestätigt“. */
  it('Warnstufe: zählt die unbestätigten Gebiete, die Notiz nennt sie vor dem Pegel', () => {
    const g = (beurteilt: boolean) =>
      ({
        hoechste_warnstufe: 'keine',
        ...(beurteilt ? { beurteilt_at: '2026-09-21 13:00:00' } : {}),
      }) as unknown as Gefahrengebiet;
    expect(warnstufeKennzahlVon([g(false), g(true), g(false)]).nichtBeurteilt).toBe(2);
    expect(warnstufeKennzahlVon([]).nichtBeurteilt).toBe(0);
    expect(warnstufeNotiz(0, null, 2)).toBe('0 Gefahrengebiete mit Warnstufe · 2 unbestätigt');
    expect(warnstufeNotiz(1, 'Pegel 6,84 m steigend', 1)).toBe(
      '1 Gefahrengebiet mit Warnstufe · 1 unbestätigt · Pegel 6,84 m steigend',
    );
    expect(warnstufeNotiz(1, null, 0)).toBe('1 Gefahrengebiet mit Warnstufe');
  });
});

describe('offeneAuftraege', () => {
  it('überfällige zuerst, dann nach Frist, fristlose ans Ende, erledigte raus', () => {
    const a = auftrag({ auftrag_text: 'ohne Frist' });
    const b = auftrag({ auftrag_text: 'Frist spät', frist_at: nach(90) });
    const c = auftrag({ auftrag_text: 'Frist früh', frist_at: nach(10) });
    const d = auftrag({ auftrag_text: 'überfällig', frist_at: vor(20), ist_ueberfaellig: true });
    const e = auftrag({ auftrag_text: 'erledigt', bearbeitungsstatus: 'vollzogen' });
    expect(offeneAuftraege([a, b, c, d, e]).map((x) => x.auftrag_text)).toEqual([
      'überfällig',
      'Frist früh',
      'Frist spät',
      'ohne Frist',
    ]);
  });

  it('ist bei gleicher Frist stabil über Erteilung und id', () => {
    const x = auftrag({ frist_at: nach(10), erteilt_at: vor(5) });
    const y = auftrag({ frist_at: nach(10), erteilt_at: vor(50) });
    expect(offeneAuftraege([x, y]).map((a) => a.id)).toEqual([y.id, x.id]);
    expect(offeneAuftraege([y, x]).map((a) => a.id)).toEqual([y.id, x.id]);
  });

  it('Empfängertext aus den Anzeigenamen, sonst null', () => {
    expect(
      empfaengerText(
        auftrag({ empfaenger: [empfaenger(), empfaenger({ id: 2, snap_anzeige: 'S2' })] }),
      ),
    ).toBe('EA Nord, S2');
    expect(empfaengerText(auftrag())).toBeNull();
  });

  it('hängt die aufgelöste Besetzung eines Sachgebiets an (LFH-549)', () => {
    expect(
      empfaengerText(
        auftrag({
          empfaenger: [
            empfaenger({
              snap_anzeige: 'S3 Einsatz',
              funktion: 's3',
              aktuelle_besetzung: { zustand: 'extern', name: 'Schulz' },
            }),
          ],
        }),
      ),
    ).toBe('S3 Einsatz · Schulz');
  });
});

describe('folgeText', () => {
  it('nichts bei null, Einzahl und Mehrzahl', () => {
    expect(folgeText(0)).toBeNull();
    expect(folgeText(1)).toBe('1 Auftrag');
    expect(folgeText(3)).toBe('3 Aufträge');
  });
});

describe('entscheidungenAuswahl', () => {
  it('nimmt die letzte Stunde, jüngste zuerst, nur Typ Entscheidung', () => {
    const r = entscheidungenAuswahl(
      [etb(1, vor(50)), etb(2, vor(10)), etb(3, vor(70)), etb(4, vor(5), 'meldung')],
      JETZT,
    );
    expect(r.modus).toBe('stunde');
    expect(r.eintraege.map((e) => e.id)).toEqual([2, 1]);
  });

  it('fällt auf die letzten fünf zurück, wenn die Stunde leer ist — und sagt es', () => {
    const alt = [1, 2, 3, 4, 5, 6].map((i) => etb(i, vor(100 + i)));
    const r = entscheidungenAuswahl(alt, JETZT);
    expect(r.modus).toBe('zuletzt');
    expect(r.eintraege.map((e) => e.id)).toEqual([1, 2, 3, 4, 5]);
    expect(entscheidungenAuswahl([], JETZT)).toEqual({ eintraege: [], modus: 'zuletzt' });
  });
});

describe('Nächste Marken', () => {
  it('bewertet Zeit: überfällig alarm, unter 30 min achtung, sonst neutral — mit Wort', () => {
    expect(markenBewertung(JETZT.subtract(1, 'minute'), JETZT)).toEqual({
      ton: 'alarm',
      wort: 'überfällig',
    });
    expect(markenBewertung(JETZT, JETZT).ton).toBe('alarm');
    expect(markenBewertung(JETZT.add(29, 'minute'), JETZT)).toEqual({
      ton: 'achtung',
      wort: 'in 29 min',
    });
    expect(markenBewertung(JETZT.add(30, 'minute'), JETZT)).toEqual({
      ton: 'neutral',
      wort: 'in 30 min',
    });
    expect(markenBewertung(JETZT.add(20, 'second'), JETZT).wort).toBe('in < 1 min');
  });

  it('eine verstrichene Erinnerung heißt „fällig“ in Achtung wie im Abschnitt Erinnerungen (LLH-1749)', () => {
    expect(markenBewertung(JETZT.subtract(5, 'minute'), JETZT, 'erinnerung')).toEqual({
      ton: 'achtung',
      wort: 'fällig',
    });
    expect(markenBewertung(JETZT, JETZT, 'erinnerung')).toEqual({ ton: 'achtung', wort: 'fällig' });
    // Meldet der Server sie fällig, gilt das auch, wenn die Uhr des Geräts nachgeht (Review).
    expect(markenBewertung(JETZT.add(1, 'minute'), JETZT, 'erinnerung', true)).toEqual({
      ton: 'achtung',
      wort: 'fällig',
    });
    // Ein Auftrag mit verpasster Frist bleibt „überfällig“ in Alarm.
    expect(markenBewertung(JETZT.subtract(5, 'minute'), JETZT, 'auftrag')).toEqual({
      ton: 'alarm',
      wort: 'überfällig',
    });
    // Vor der Fälligkeit wie jede Frist.
    expect(markenBewertung(JETZT.add(10, 'minute'), JETZT, 'erinnerung')).toEqual({
      ton: 'achtung',
      wort: 'in 10 min',
    });
  });

  /**
   * LFH-859: derselbe überfällige Termin trägt auf der Stab-Seite und in der Fristenliste denselben
   * Ton und dasselbe Wort. Verglichen werden die beiden Ergebnisse MITEINANDER, nicht mit
   * Literalen — rot wird nur eine Abweichung, nicht eine gemeinsame Änderung.
   */
  it.each([0, 30, 5 * 60 + 30, 125 * 60])(
    'überfällige Lagebesprechung (seit %i s): Marke ≡ Stab-Seite',
    (sekunden) => {
      const termin = JETZT.subtract(sekunden, 'second').format('YYYY-MM-DD HH:mm:ss');
      const stab = lagebesprechungZustand(termin, JETZT);
      const marke = naechsteMarken([], [], termin, JETZT).marken.find(
        (m) => m.art === 'lagebesprechung',
      );
      expect(marke).toBeDefined();
      expect({ ton: marke!.ton, wort: marke!.wort }).toEqual({ ton: stab.rolle, wort: stab.label });
      expect(marke!.ton).toBe('achtung');
    },
  );

  it('LFH-859 ändert nur die Lagebesprechung: Auftrag überfällig bleibt alarm, knapp bleibt achtung', () => {
    const ueberfaellig = naechsteMarken(
      [auftrag({ id: 201, auftrag_text: 'gerissen', frist_at: vor(10), ist_ueberfaellig: true })],
      [],
      vor(10),
      JETZT,
    );
    expect(ueberfaellig.marken.map((m) => [m.art, m.ton, m.wort])).toEqual([
      ['auftrag', 'alarm', 'überfällig'],
      ['lagebesprechung', 'achtung', 'seit 10 min überfällig'],
    ]);
    const knapp = naechsteMarken([], [], nach(20), JETZT).marken[0];
    expect([knapp.ton, knapp.wort]).toEqual(['achtung', 'in 20 min']);
  });

  it('eine Erinnerung, die der Server fällig meldet, heißt auch in der Marke „fällig“ (Review)', () => {
    const r = naechsteMarken(
      [],
      [
        {
          id: 7,
          faellig_at: nach(1),
          ist_faellig: true,
          status: 'offen',
          titel: 'Rückruf Leitstelle',
        } as unknown as Erinnerung,
      ],
      null,
      JETZT,
    );
    expect(r.marken.map((m) => [m.text, m.ton, m.wort])).toEqual([
      ['Rückruf Leitstelle', 'achtung', 'fällig'],
    ]);
  });

  it('mischt Auftragsfristen, offene Erinnerungen und Lagebesprechung, aufsteigend', () => {
    const erinnerung = (id: number, faellig_at: string, status = 'offen') =>
      ({ id, faellig_at, status, titel: `Erinnerung ${id}` }) as unknown as Erinnerung;
    const r = naechsteMarken(
      [
        auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) }),
        auftrag({
          id: 102,
          auftrag_text: 'erledigt',
          frist_at: nach(5),
          bearbeitungsstatus: 'vollzogen',
        }),
        auftrag({ id: 103, auftrag_text: 'gerissen', frist_at: vor(10), ist_ueberfaellig: true }),
        auftrag({ id: 104, auftrag_text: 'fristlos' }),
      ],
      [erinnerung(1, nach(15)), erinnerung(2, nach(20), 'erledigt')],
      nach(120),
      JETZT,
    );
    expect(r.weitere).toBe(0);
    expect(r.marken.map((m) => [m.text, m.ton])).toEqual([
      ['gerissen', 'alarm'],
      ['Erinnerung 1', 'achtung'],
      ['Frist', 'neutral'],
      ['Lagebesprechung', 'neutral'],
    ]);
    expect(r.marken[0]).toMatchObject({ art: 'auftrag', id: 103 });
    expect(r.marken[3]).toMatchObject({ art: 'lagebesprechung', id: null });
  });

  it('Pegel-Prognose (LFH-628): offen als Marke, verstrichen gar nicht — nie „überfällig"', () => {
    const pegel = (id: number, zeitpunkt: string | null, gewaesser: string | null = 'WESER') =>
      ({
        id,
        station_uuid: `u-${id}`,
        name: `STATION ${id}`,
        gewaesser,
        reihenfolge: id,
        prognose: zeitpunkt
          ? { hoechststand_cm: 710, zeitpunkt, gesetzt_at: '2026-09-21 12:00:00' }
          : undefined,
      }) as PegelAnzeige;
    const r = naechsteMarken(
      [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })],
      [],
      null,
      JETZT,
      [
        pegel(1, nach(20)),
        pegel(2, vor(5)),
        pegel(3, null),
        pegel(4, nach(90), null),
        pegel(5, nach(100)),
      ],
    );
    expect(r.marken.map((m) => [m.art, m.text, m.ton])).toEqual([
      ['pegelprognose', 'Erwarteter Höchststand Pegel STATION 1 (WESER): 7,10 m', 'achtung'],
      ['auftrag', 'Frist', 'neutral'],
      ['pegelprognose', 'Erwarteter Höchststand Pegel STATION 4: 7,10 m', 'neutral'],
      // Zwei Pegel am selben Gewässer bleiben unterscheidbar.
      ['pegelprognose', 'Erwarteter Höchststand Pegel STATION 5 (WESER): 7,10 m', 'neutral'],
    ]);
    expect(r.marken[0]).toMatchObject({ id: 1, wort: 'in 20 min' });
    expect(r.marken.some((m) => m.ton === 'alarm')).toBe(false);
  });

  it('ohne Pegel-Argument dieselben Marken wie vorher', () => {
    const auftraege = [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })];
    expect(naechsteMarken(auftraege, [], nach(120), JETZT)).toEqual(
      naechsteMarken(auftraege, [], nach(120), JETZT, []),
    );
  });

  it('führt Ablösungen als eigene Quelle und überspringt deren Auto-Fristen (LFH-635)', () => {
    const schicht = (id: number, abschnitt_id: number | null, faellig_at: string) =>
      ({
        id,
        einheit_name: `Florian ${id}`,
        abschnitt_id,
        abschnitt_name: abschnitt_id != null ? 'Deichwache Nord' : undefined,
        faellig_at,
        status: 'laufend',
      }) as unknown as Abloesung;
    const frist = (id: number, bezug_typ: string, faellig_at: string) =>
      ({
        id,
        faellig_at,
        status: 'offen',
        titel: `Frist ${id}`,
        bezug_typ,
      }) as unknown as Erinnerung;
    const r = naechsteMarken(
      [],
      [
        frist(1, 'abloesung', nach(10)),
        frist(2, 'abloesung_vorwarnung', vor(20)),
        // Planungshinweis (LLH-1131): auch die dritte Frist steht nur als Ablösungsmarke.
        frist(3, 'abloesung_planung', nach(5)),
      ],
      null,
      JETZT,
      [],
      [schicht(1, 7, nach(10)), schicht(2, 7, nach(10)), schicht(3, null, nach(40))],
    );
    expect(r.marken.map((m) => [m.art, m.text, m.ton])).toEqual([
      ['abloesung', 'Ablösung Deichwache Nord, 2 Einheiten', 'achtung'],
      ['abloesung', 'Ablösung Florian 3', 'neutral'],
    ]);
  });

  it('führt angekündigte Unwetterwarnungen als Marke bis zu ihrem Beginn (LFH-663)', () => {
    const iso = (min: number) => JETZT.add(min, 'minute').toISOString();
    const w = (stufe: 'maessig' | 'schwer' | 'extrem', ereignis: string, beginnMin: number) => ({
      stufe,
      ereignis,
      ueberschrift: ereignis,
      beginn: iso(beginnMin),
      ende: iso(beginnMin + 180),
    });
    const r = naechsteMarken(
      [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })],
      [],
      null,
      JETZT,
      [],
      [],
      [
        w('schwer', 'ORKANBÖEN', 120),
        // Dieselbe Warnung zweimal (zwei Ausgaben) → eine Marke.
        w('schwer', 'ORKANBÖEN', 120),
        w('extrem', 'EXTREMES GEWITTER', 20),
        w('schwer', 'DAUERREGEN', -10),
        w('maessig', 'STURMBÖEN', 60),
      ],
    );
    expect(r.marken.map((m) => [m.art, m.text, m.ton, m.wort])).toEqual([
      ['unwetter', 'Extremes Unwetter: Extremes Gewitter', 'achtung', 'in 20 min'],
      ['auftrag', 'Frist', 'neutral', 'in 45 min'],
      ['unwetter', 'Unwetterwarnung: Orkanböen', 'neutral', 'in 2 h'],
    ]);
    expect(r.marken.some((m) => m.ton === 'alarm')).toBe(false);
  });

  it('führt Programmpunkte neutral bis zu ihrem Zeitpunkt, nie überfällig (LLH-1570)', () => {
    const r = naechsteMarken(
      [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })],
      [],
      null,
      JETZT,
      [],
      [],
      [],
      [
        { id: 1, bezeichnung: 'Feuerwerk', zeitpunkt_at: nach(10) },
        { id: 2, bezeichnung: 'Ende', zeitpunkt_at: nach(90) },
        // Verstrichen: fällt heraus, statt „überfällig“ zu stehen.
        { id: 3, bezeichnung: 'Einlass', zeitpunkt_at: nach(-5) },
      ],
    );
    expect(r.marken.map((m) => [m.art, m.id, m.text, m.ton, m.wort])).toEqual([
      ['programmpunkt', 1, 'Feuerwerk', 'neutral', 'in 10 min'],
      ['auftrag', 101, 'Frist', 'neutral', 'in 45 min'],
      ['programmpunkt', 2, 'Ende', 'neutral', 'in 1 h 30 min'],
    ]);
  });

  it('deckelt auf sechs und zählt den Rest', () => {
    const viele = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => auftrag({ frist_at: nach(i * 10) }));
    const r = naechsteMarken(viele, [], null, JETZT);
    expect(r.marken).toHaveLength(6);
    expect(r.weitere).toBe(2);
  });
});

describe('abschnittZeilen', () => {
  const abschnitte = [
    abschnitt(1, 'Nord', { leiter_name: 'Vitt', sortier: 2 }),
    abschnitt(2, 'Süd', { sortier: 1 }),
    abschnitt(3, 'Nord-Deich', { ueber_abschnitt_id: 1 }),
  ];
  const einheiten = [
    einheit(10, 1, null, 'gebunden'),
    einheit(11, null, 10, 'verfuegbar'),
    einheit(12, 3, null, 'nicht_verfuegbar'),
    einheit(20, 2),
    einheit(30, null),
  ];
  const personalListe = [
    personal(1, 10, 'fuehrer', 'verfuegbar'),
    personal(2, 11, 'mannschaft', 'gebunden'),
    personal(3, 12, 'mannschaft', 'nicht_verfuegbar'),
    personal(4, 20, 'unterfuehrer', null),
    personal(5, 30, 'mannschaft', 'verfuegbar'),
  ];
  const fahrzeuge = [fahrzeug(1, 10, 'gebunden'), fahrzeug(2, 12, 'nicht_verfuegbar')];

  const zeilen = abschnittZeilen({
    abschnitte,
    einheiten,
    personal: personalListe,
    fahrzeuge,
    material: [],
    auftraege: [
      auftrag({
        auftrag_text: 'alt an Nord',
        erteilt_at: vor(90),
        empfaenger: [empfaenger({ abschnitt_id: 1 })],
      }),
      auftrag({
        auftrag_text: 'neu an Nord-Deich',
        erteilt_at: vor(5),
        empfaenger: [empfaenger({ abschnitt_id: 3 })],
      }),
      auftrag({
        auftrag_text: 'erledigt an Nord',
        bearbeitungsstatus: 'vollzogen',
        empfaenger: [empfaenger({ abschnitt_id: 1 })],
      }),
      auftrag({ auftrag_text: 'an Süd', empfaenger: [empfaenger({ abschnitt_id: 2 })] }),
      // Aufgehoben (LLH-1098): weder erledigt noch im Gesamt.
      auftrag({
        auftrag_text: 'aufgehoben an Nord',
        bearbeitungsstatus: 'aufgehoben',
        empfaenger: [empfaenger({ abschnitt_id: 1 })],
      }),
    ],
  });

  it('eine Zeile je oberstem Abschnitt in gepflegter Folge, „Ohne Abschnitt" am Ende', () => {
    expect(zeilen.map((z) => z.name)).toEqual(['Süd', 'Nord', 'Ohne Abschnitt']);
    expect(zeilen.map((z) => z.abschnittId)).toEqual([2, 1, null]);
  });

  it('kumuliert Einheiten, Stärke und Einheitenstatus über Unterabschnitte und Untereinheiten', () => {
    const nord = zeilen.find((z) => z.abschnittId === 1)!;
    expect(nord.leiter).toBe('Vitt');
    expect(nord.einheiten).toBe(3);
    expect(nord.unterabschnitte).toBe(1);
    expect(nord.staerkeText).toBe('1/0/2//3');
    // Gezählt werden Einheiten nach der Kategorie ihres Status (auch „gemischt" mit gemeinsamer
    // Kategorie), nicht die Mittel — die ergäben 1/2/2.
    expect(nord.einheitenStatus).toEqual({ bereit: 1, gebunden: 1, nichtVerfuegbar: 1, ohne: 0 });
    const sued = zeilen.find((z) => z.abschnittId === 2)!;
    expect(sued.einheitenStatus).toEqual({ bereit: 0, gebunden: 0, nichtVerfuegbar: 0, ohne: 1 });
    const ohne = zeilen.find((z) => z.abschnittId === null)!;
    expect(ohne.einheitenStatus).toEqual({ bereit: 0, gebunden: 0, nichtVerfuegbar: 0, ohne: 1 });
  });

  it('Summe der Zeilen ist die Einsatzsumme', () => {
    expect(zeilen.reduce((s, z) => s + z.einheiten, 0)).toBe(einheiten.length);
    expect(zeilen.reduce((s, z) => s + z.staerke.gesamt, 0)).toBe(personalListe.length);
  });

  it('Aufträge an den Teilbaum, nur offene, jüngste zuerst', () => {
    const nord = zeilen.find((z) => z.abschnittId === 1)!;
    expect(nord.auftraege.map((a) => a.auftrag_text)).toEqual(['neu an Nord-Deich', 'alt an Nord']);
    expect(zeilen.find((z) => z.abschnittId == null)!.auftraege).toEqual([]);
  });

  describe('letzte Rückmeldung (LFH-610)', () => {
    const rueck = (
      bezug_id: number,
      meldung_id: number,
      minutenVor: number,
      inhalt: string,
    ): LetzteRueckmeldung => ({
      bezug_id,
      meldung_id,
      lfd_nr: meldung_id,
      ereigniszeit: vor(minutenVor),
      inhalt,
      meldeweg: 'funk',
      faellig_at: nach(30),
    });
    const mit = (einheitenR: LetzteRueckmeldung[], abschnitteR: LetzteRueckmeldung[]) =>
      abschnittZeilen({
        abschnitte,
        einheiten,
        personal: personalListe,
        fahrzeuge,
        material: [],
        auftraege: [],
        rueckmeldungen: {
          frist_min: 60,
          seit_eintreffen: [],
          einheiten: einheitenR,
          abschnitte: abschnitteR,
        },
      });

    it('ohne geladene Rückmeldungen unbekannt — kein erfundenes „keine"', () => {
      for (const z of zeilen) {
        expect(z.rueckmeldungBekannt).toBe(false);
        expect(z.letzteRueckmeldung).toBeNull();
      }
    });

    it('jüngste im Teilbaum: Untereinheit und Unterabschnitt zählen mit', () => {
      const z = mit(
        [
          rueck(10, 1, 50, 'Zug 1 alt'),
          rueck(11, 2, 5, 'Untereinheit jung'),
          rueck(20, 3, 1, 'Süd'),
        ],
        [rueck(3, 4, 20, 'Nord-Deich direkt')],
      );
      const nord = z.find((x) => x.abschnittId === 1)!;
      expect(nord.rueckmeldungBekannt).toBe(true);
      expect(nord.letzteRueckmeldung?.inhalt).toBe('Untereinheit jung');
      expect(z.find((x) => x.abschnittId === 2)!.letzteRueckmeldung?.inhalt).toBe('Süd');
    });

    it('direkt an einen Unterabschnitt gebunden schlägt ältere Einheitsmeldungen', () => {
      const z = mit([rueck(10, 1, 50, 'Zug 1 alt')], [rueck(3, 4, 20, 'Nord-Deich direkt')]);
      expect(z.find((x) => x.abschnittId === 1)!.letzteRueckmeldung?.inhalt).toBe(
        'Nord-Deich direkt',
      );
    });

    it('„Ohne Abschnitt" liest nur die eigenen Einheiten, keine fremden Abschnitte', () => {
      const z = mit([rueck(30, 1, 10, 'ohne Abschnitt')], [rueck(1, 2, 1, 'Nord direkt')]);
      const ohne = z.find((x) => x.abschnittId == null)!;
      expect(ohne.letzteRueckmeldung?.inhalt).toBe('ohne Abschnitt');
      expect(z.find((x) => x.abschnittId === 1)!.letzteRueckmeldung?.inhalt).toBe('Nord direkt');
    });

    it('geladen, aber nichts im Teilbaum: bekannt und `null`', () => {
      const z = mit([rueck(10, 1, 5, 'nur Nord')], []);
      const sued = z.find((x) => x.abschnittId === 2)!;
      expect(sued.rueckmeldungBekannt).toBe(true);
      expect(sued.letzteRueckmeldung).toBeNull();
    });
  });
  it('zählt die Auftragsbilanz über den Teilbaum, jeden Auftrag einmal (LFH-608)', () => {
    const nord = zeilen.find((z) => z.abschnittId === 1)!;
    // drei Aufträge an Nord/Nord-Deich, einer davon vollzogen; der aufgehobene zählt nicht
    expect(nord.auftragsbilanz).toEqual({ erledigt: 1, gesamt: 3 });
    expect(zeilen.find((z) => z.abschnittId === 2)!.auftragsbilanz).toEqual({
      erledigt: 0,
      gesamt: 1,
    });
    expect(zeilen.find((z) => z.abschnittId == null)!.auftragsbilanz).toEqual({
      erledigt: 0,
      gesamt: 0,
    });
  });
});

describe('abschnittZeilen — Lage je Abschnitt (LFH-608)', () => {
  const roh = (abschnitte: Einsatzabschnitt[], auftraege: Auftrag[] = []) =>
    abschnittZeilen({
      abschnitte,
      einheiten: [],
      personal: [],
      fahrzeuge: [],
      material: [],
      auftraege,
    });

  it('übernimmt Kürzel, Lagezustand und festen Auftrag des Abschnitts, keinen Fortschritt (LFH-1208)', () => {
    const [nord] = roh([
      abschnitt(1, 'Nord', {
        kurzbezeichnung: 'EA-N',
        lagezustand: 'angespannt',
        abschnittsauftrag: 'Deichsicherung km 3,8 – 5,4',
      }),
    ]);
    expect(nord.kurzbezeichnung).toBe('EA-N');
    expect(nord.lagezustand).toBe('angespannt');
    expect(nord.abschnittsauftrag).toBe('Deichsicherung km 3,8 – 5,4');
    // Fortschritt hat keine Oberfläche mehr; die Zeile trägt das Feld nicht (LFH-1208).
    expect(nord).not.toHaveProperty('fortschritt');
  });

  it('nicht gepflegt bleibt null — kein erfundenes „planmäßig" und keine 0 %', () => {
    const [nord] = roh([abschnitt(1, 'Nord')]);
    expect(nord.kurzbezeichnung).toBeNull();
    expect(nord.lagezustand).toBeNull();
    expect(nord.abschnittsauftrag).toBeNull();
    expect(nord.unterLage).toBeNull();
  });

  it('meldet einen SCHLECHTER beurteilten Unterabschnitt, sonst nichts', () => {
    const zeilen = roh([
      abschnitt(1, 'Nord', { lagezustand: 'planmaessig' }),
      abschnitt(2, 'Nord-Deich', { ueber_abschnitt_id: 1, lagezustand: 'angespannt' }),
      abschnitt(3, 'Nord-Deich-Spitze', { ueber_abschnitt_id: 2, lagezustand: 'kritisch' }),
      abschnitt(4, 'Süd', { lagezustand: 'kritisch' }),
      abschnitt(5, 'Süd-West', { ueber_abschnitt_id: 4, lagezustand: 'angespannt' }),
      abschnitt(6, 'Ost'),
      abschnitt(7, 'Ost-UA', { ueber_abschnitt_id: 6, lagezustand: 'planmaessig' }),
    ]);
    const nach = (id: number) => zeilen.find((z) => z.abschnittId === id)!;
    // der schlechteste im ganzen Teilbaum, auch zwei Ebenen tief
    expect(nach(1).unterLage).toBe('kritisch');
    // ein besserer Unterabschnitt ist keine Meldung
    expect(nach(4).unterLage).toBeNull();
    // ohne eigene Beurteilung ist jede Beurteilung darunter eine Aussage
    expect(nach(6).unterLage).toBe('planmaessig');
  });
});

describe('abschnittZeilen — abgestellte Untereinheit (LLH-1744)', () => {
  it('zählt Stärke und Ausfall beim Abschnitt, in dem die Gruppe steht, nicht bei ihrem Zug', () => {
    // Zug 40 in Logistik (1); Gruppe 42 dem Zug unterstellt, selbst an der UHS (2).
    const zeilen = abschnittZeilen({
      abschnitte: [abschnitt(1, 'Logistik'), abschnitt(2, 'UHS')],
      einheiten: [einheit(40, 1, null, 'gebunden'), { ...einheit(42, 2, 40, 'gebunden') }],
      personal: [
        personal(5, 40, 'fuehrer', 'gebunden'),
        personal(6, 42, 'unterfuehrer', 'gebunden'),
        personal(7, 42, 'mannschaft', 'nicht_verfuegbar'),
      ],
      fahrzeuge: [],
      material: [],
      auftraege: [],
    });
    const logistik = zeilen.find((z) => z.abschnittId === 1)!;
    const uhs = zeilen.find((z) => z.abschnittId === 2)!;
    expect(logistik.staerkeText).toBe('1/0/0//1');
    expect(uhs.staerkeText).toBe('0/1/1//2');
    expect(abschnittGruende(logistik, JETZT)).toEqual([]);
    expect(abschnittGruende(uhs, JETZT)).toEqual([{ art: 'ausfall', anzahl: 1 }]);
  });
});

describe('abschnittGruende — Rückmeldung und Ausfall wie das Meldebild (LLH-1739)', () => {
  const abschnitte = [abschnitt(1, 'Logistik', { lagezustand: 'planmaessig' })];
  const einheiten = [
    einheit(40, 1, null, 'gebunden'),
    einheit(41, 1, null, 'verfuegbar'),
    einheit(42, null, 40, 'gebunden'),
    einheit(43, 1, null, 'gebunden'),
  ];
  const personalListe = [
    personal(5, 40, 'mannschaft', 'nicht_verfuegbar'),
    personal(6, 41, 'fuehrer', 'verfuegbar'),
  ];
  const material = [
    {
      id: 7,
      einsatz_id: 1,
      einheit_id: 41,
      bezeichnung: 'Trage',
      menge: 1,
      status: 'defekt',
      art: 'geraet',
      ausgegeben: 0,
    } as EinsatzMaterial,
  ];
  const rueck = (bezug_id: number, faelligVorMin: number): LetzteRueckmeldung => ({
    bezug_id,
    meldung_id: bezug_id,
    lfd_nr: bezug_id,
    ereigniszeit: vor(faelligVorMin + 60),
    inhalt: 'Lage',
    meldeweg: 'funk',
    faellig_at: vor(faelligVorMin),
  });
  /** Eingetroffen ohne Rückmeldung, Frist ab dem Eintreffen läuft noch (LLH-2277). */
  const eingetroffen = (einheit_id: number) => ({
    einheit_id,
    eintreffen_at: JETZT.subtract(10, 'minute').format('YYYY-MM-DD HH:mm:ss'),
    faellig_at: JETZT.add(50, 'minute').format('YYYY-MM-DD HH:mm:ss'),
  });
  const zeileMit = (rueckmeldungen?: LetzteRueckmeldung[], seitEintreffen: number[] = []) =>
    abschnittZeilen({
      abschnitte,
      einheiten,
      personal: personalListe,
      fahrzeuge: [],
      material,
      auftraege: [],
      rueckmeldungen: rueckmeldungen
        ? {
            frist_min: 60,
            seit_eintreffen: seitEintreffen.map(eingetroffen),
            einheiten: rueckmeldungen,
            abschnitte: [],
          }
        : undefined,
    }).find((z) => z.abschnittId === 1)!;

  it('nennt Ausfall der Mittel und des Materials mit denselben Zahlen wie das Meldebild', () => {
    const z = zeileMit();
    expect(abschnittGruende(z, JETZT).filter((g) => g.art.startsWith('ausfall'))).toEqual([
      { art: 'ausfall', anzahl: 1 },
      { art: 'ausfall_material', anzahl: 1 },
    ]);
  });

  it('Mittel ohne Einheit: die Karte „Ohne Abschnitt“ nennt ihren Ausfall wie das Meldebild (Review)', () => {
    const zeilen = abschnittZeilen({
      abschnitte,
      einheiten,
      personal: [...personalListe, personal(8, null, 'mannschaft', 'nicht_verfuegbar')],
      fahrzeuge: [],
      material: [],
      auftraege: [],
    });
    const ohne = zeilen.find((z) => z.abschnittId == null)!;
    expect(ohne).toBeDefined();
    expect(abschnittGruende(ohne, JETZT)).toEqual([{ art: 'ausfall', anzahl: 1 }]);
    // Nur dort: die Logistik-Karte behält ihren eigenen Ausfall (Person 5 in E40, hier ohne
    // Material), ohne den der Mittel ohne Einheit.
    const logistik = zeilen.find((z) => z.abschnittId === 1)!;
    expect(abschnittGruende(logistik, JETZT)).toEqual([{ art: 'ausfall', anzahl: 1 }]);
  });

  it('Person an unbekannter Einheit: „Ohne Abschnitt“ zählt Stärke und Ausfall wie das Meldebild (LLH-1916)', () => {
    // Zwischenstand nach dem Auflösen: Einheit 99 steht nicht mehr in der Liste, die Person
    // trägt ihre `einheit_id` noch.
    const zeilen = abschnittZeilen({
      abschnitte,
      einheiten,
      personal: [...personalListe, personal(8, 99, 'mannschaft', 'nicht_verfuegbar')],
      fahrzeuge: [],
      material: [],
      auftraege: [],
    });
    const ohne = zeilen.find((z) => z.abschnittId == null)!;
    expect(ohne).toBeDefined();
    expect(ohne.staerke.gesamt).toBe(1);
    expect(abschnittGruende(ohne, JETZT)).toEqual([{ art: 'ausfall', anzahl: 1 }]);
  });

  it('ohne geladene Rückmeldungen kein Rückmeldungsgrund — nie ein erfundenes „keine“', () => {
    const z = zeileMit();
    expect(abschnittGruende(z, JETZT).some((g) => g.art.startsWith('rueckmeldung'))).toBe(false);
  });

  it('eine schweigende Einheit wird nicht von einer frischen Meldung einer anderen verdeckt', () => {
    // 40 seit 47 min überfällig, 41/42/43 frisch (fällig in der Zukunft).
    const z = zeileMit([rueck(40, 47), rueck(41, -30), rueck(42, -30), rueck(43, -30)]);
    expect(abschnittGruende(z, JETZT).filter((g) => g.art.startsWith('rueckmeldung'))).toEqual([
      { art: 'rueckmeldung_ueberfaellig', seitMin: 47, einheiten: 1 },
    ]);
  });

  it('mehrere überfällige: Zahl und die längste Dauer; ohne Rückmeldung getrennt gezählt', () => {
    // 40 seit 47, 41 seit 12 min überfällig, 42 und 43 eingetroffen und nie zurückgemeldet.
    const z = zeileMit([rueck(40, 47), rueck(41, 12)], [42, 43]);
    expect(abschnittGruende(z, JETZT).filter((g) => g.art.startsWith('rueckmeldung'))).toEqual([
      { art: 'rueckmeldung_ueberfaellig', seitMin: 47, einheiten: 2 },
      { art: 'rueckmeldung_keine', einheiten: 2 },
    ]);
  });

  it('nie eingetroffen und nie zurückgemeldet ist kein Grund (LLH-2612)', () => {
    // 42 eingetroffen, 43 nur alarmiert: von 43 erwartet niemand eine Rückmeldung.
    const z = zeileMit([rueck(40, -30), rueck(41, -30)], [42]);
    expect(abschnittGruende(z, JETZT).filter((g) => g.art.startsWith('rueckmeldung'))).toEqual([
      { art: 'rueckmeldung_keine', einheiten: 1 },
    ]);
  });

  it('schlägt mit der Uhr um, ohne neue Daten', () => {
    const z = zeileMit([rueck(40, -1), rueck(41, -30), rueck(42, -30), rueck(43, -30)]);
    expect(abschnittGruende(z, JETZT).some((g) => g.art.startsWith('rueckmeldung'))).toBe(false);
    expect(abschnittGruende(z, JETZT.add(3, 'minute'))).toContainEqual({
      art: 'rueckmeldung_ueberfaellig',
      seitMin: 2,
      einheiten: 1,
    });
  });
});

describe('naechsteMarken: automatische Frist steht am Bezug (LLH-1908)', () => {
  const autoFrist = (over: Partial<Erinnerung>) =>
    ({
      id: 50,
      status: 'offen',
      quelle: 'auto_frist',
      ist_faellig: false,
      ...over,
    }) as unknown as Erinnerung;
  const zeile = (m: {
    art: string;
    id: number | null;
    text: string;
    ton: string;
    wort: string;
  }) => [m.art, m.id, m.text, m.ton, m.wort];

  it('Auftrag mit Frist steht einmal', () => {
    const r = naechsteMarken(
      [auftrag({ id: 7, auftrag_text: 'Sandsäcke', frist_at: nach(30) })],
      [
        autoFrist({
          bezug_typ: 'auftrag',
          bezug_id: 7,
          titel: 'Auftrag #7 Quittierfrist',
          faellig_at: nach(30),
        }),
      ],
      null,
      JETZT,
    );
    expect(r.marken.map((m) => [m.art, m.id])).toEqual([['auftrag', 7]]);
  });

  it('Quittierfrist ohne Auftragsmarke bleibt eine Erinnerung', () => {
    const r = naechsteMarken(
      [],
      [
        autoFrist({
          bezug_typ: 'auftrag',
          bezug_id: 7,
          titel: 'Auftrag #7 Quittierfrist',
          faellig_at: nach(30),
        }),
      ],
      null,
      JETZT,
    );
    expect(r.marken.map((m) => [m.art, m.id])).toEqual([['erinnerung', 50]]);
  });

  it('Bestätigungsfrist wird die Marke der Meldung, verstrichen „überfällig“', () => {
    const frist = (over: Partial<Erinnerung>) => [
      autoFrist({
        bezug_typ: 'meldung',
        bezug_id: 3,
        titel: 'Sofortmeldung #3 unbestätigt',
        ...over,
      }),
    ];
    const marke = (liste: Erinnerung[]) =>
      naechsteMarken([], liste, null, JETZT, [], [], [], [], { meldungenFrei: true }).marken.map(
        zeile,
      );
    expect(marke(frist({ faellig_at: vor(5) }))).toEqual([
      ['bestaetigung', 3, 'Sofortmeldung #3 unbestätigt', 'alarm', 'überfällig'],
    ]);
    // Der Server meldet sie fällig, die Uhr des Geräts geht nach.
    expect(marke(frist({ faellig_at: nach(1), ist_faellig: true }))).toEqual([
      ['bestaetigung', 3, 'Sofortmeldung #3 unbestätigt', 'alarm', 'überfällig'],
    ]);
    // Kommend: wie jede Frist, kein Wecker-Wort „fällig“.
    expect(marke(frist({ faellig_at: nach(20) }))[0]?.[4]).not.toBe('fällig');
  });

  it('Bestätigungsfrist ohne Modul Meldungen bleibt eine Erinnerung', () => {
    const r = naechsteMarken(
      [],
      [
        autoFrist({
          bezug_typ: 'meldung',
          bezug_id: 3,
          titel: 'Sofortmeldung #3 unbestätigt',
          faellig_at: vor(5),
        }),
      ],
      null,
      JETZT,
    );
    expect(r.marken.map(zeile)).toEqual([
      ['erinnerung', 50, 'Sofortmeldung #3 unbestätigt', 'achtung', 'fällig'],
    ]);
  });
});
