import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type {
  Auftrag,
  AuftragEmpfaenger,
  Einheit,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Einsatzabschnitt,
  EtbEintragAnzeige,
  Gefahrengebiet,
  LetzteRueckmeldung,
} from '../../api/types';
import {
  abschnittGruende,
  abschnittZeilen,
  empfaengerText,
  entscheidungenAuswahl,
  folgeText,
  offeneAuftraege,
  warnstufeKennzahlVon,
  warnstufeNotiz,
} from './ueberblickDaten';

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
