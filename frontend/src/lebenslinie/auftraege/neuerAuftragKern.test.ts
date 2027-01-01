import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';

import { TEST_VORSCHLAEGE } from '../../test/fuehrungsfunktionen';
import { eintrag } from '../etb/etbFixture';
import { meldung } from '../meldungen/meldungFixture';
import { auftrag, empfaenger } from './auftragFixture';
import {
  ANGABEN,
  buildDaten,
  buildErledigenOptionen,
  buildQuittierenOptionen,
  buildStart,
  buildVormerkung,
  checkEingaben,
  findErteilten,
  findGesetzte,
  getSignatur,
  isUmformuliert,
  isVollstaendig,
  keepWerte,
  readFrist,
  sortHaeufige,
  tasteText,
  type Eingaben,
  type Herkunft,
  type ZeitLage,
} from './neuerAuftragKern';

dayjs.extend(utc);

const { katalog } = TEST_VORSCHLAEGE;
/** 14:00 in Berlin. */
const lage: ZeitLage = { zone: 'Europe/Berlin', jetzt: dayjs.utc('2026-01-01 13:00:00') };
const eingaben = (teil: Partial<Eingaben> = {}): Eingaben => ({
  ...buildStart(),
  empfaenger: ['einheit:4'],
  text: 'Deich sichern',
  ...teil,
});
const fehler = (teil: Partial<Eingaben>) => checkEingaben(eingaben(teil), katalog, lage);
const daten = (teil: Partial<Eingaben> = {}) => buildDaten(eingaben(teil), katalog, lage);
const uhr = (text: string) => ({ wahl: 'uhr' as const, uhr: text });

describe('tasteText', () => {
  it.each([
    [[], 'Auftrag erteilen'],
    [['41-1'], 'An 41-1 erteilen'],
    [['41-1', '41-2'], 'An 2 Stellen erteilen'],
    [['41-1', '41-2', 'S3'], 'An 3 Stellen erteilen'],
  ])('%j: %s', (namen, text) => {
    expect(tasteText(namen)).toBe(text);
  });
});

describe('checkEingaben', () => {
  it('nimmt einen Empfänger und einen Text', () => {
    expect(fehler({})).toEqual({});
    expect(isVollstaendig(fehler({}))).toBe(true);
  });

  it('braucht mindestens einen und höchstens 50 Empfänger', () => {
    const viele = (n: number) => Array.from({ length: n }, (_, i) => `einheit:${i + 1}`);
    expect(fehler({ empfaenger: [] })).toEqual({ an: 'Mindestens eine Stelle ist nötig.' });
    expect(fehler({ empfaenger: viele(50) })).toEqual({});
    expect(fehler({ empfaenger: viele(51) })).toEqual({ an: 'Höchstens 50 Stellen.' });
  });

  it('zählt die externe Stelle mit', () => {
    const extern = { kategorie: 'leitstelle' as const, bezeichnung: 'Leitstelle Nord' };
    expect(fehler({ empfaenger: [], extern })).toEqual({});
  });

  it('lässt nicht Gewähltes aus der Suche nicht still weg', () => {
    expect(fehler({ suche: ' Bauhof ' })).toEqual({ an: '„Bauhof“ ist noch nicht gewählt.' });
  });

  it('braucht einen Text, höchstens 10 000 Zeichen', () => {
    expect(fehler({ text: ' \n' })).toEqual({ text: 'Ein Auftragstext ist nötig.' });
    expect(fehler({ text: 'a'.repeat(10_000) })).toEqual({});
    expect(fehler({ text: 'a'.repeat(10_001) }).text).toMatch(/^Zu lang/);
  });

  it('nimmt eine Erledigungsfrist nur nach der Quittierfrist', () => {
    const spaet = { erledigen: uhr('1500'), quittieren: uhr('1530') };
    expect(fehler(spaet)).toEqual({
      erledigen: 'Die Erledigungsfrist liegt vor der Quittierfrist.',
    });
    expect(fehler({ erledigen: uhr('1530'), quittieren: uhr('1530') })).toEqual({});
    expect(
      fehler({ erledigen: { wahl: '15', uhr: '' }, quittieren: { wahl: '30', uhr: '' } }),
    ).toEqual({ erledigen: 'Die Erledigungsfrist liegt vor der Quittierfrist.' });
  });

  it('prüft die Länge jeder weiteren Angabe', () => {
    const lang = 'a'.repeat(2_001);
    expect(fehler({ felder: { mittel: lang } }).mittel).toMatch(/^Zu lang/);
    expect(fehler({ ort: { text: lang, koordinate: null } }).ort).toMatch(/^Zu lang/);
  });

  it('nimmt „erteilt am“ nicht aus der Zukunft', () => {
    expect(fehler({ erteiltAm: '1330' })).toEqual({});
    expect(fehler({ erteiltAm: '+30' })).toEqual({ erteiltAm: 'Zeit liegt in der Zukunft.' });
    expect(fehler({ erteiltAm: 'gleich' }).erteiltAm).toBe('Zeit nicht lesbar. Beispiel: 1405');
  });
});

describe('readFrist', () => {
  const lies = (frist: Parameters<typeof readFrist>[0], bezug?: dayjs.Dayjs) => {
    const { at, fehler: grund } = readFrist(frist, lage, bezug);
    return grund ?? at?.utc().format('DD. HH:mm') ?? null;
  };
  it.each([
    [{ wahl: null, uhr: '' }, null],
    [{ wahl: 'ohne', uhr: '1500' }, null],
    [{ wahl: 'vorgabe', uhr: '' }, null],
    [{ wahl: '30', uhr: '' }, '01. 13:30'],
    [uhr('1500'), '01. 14:00'],
    [uhr('+45'), '01. 13:45'],
    [uhr('0700'), '02. 06:00'],
    [uhr(''), 'Eine Uhrzeit ist nötig. Beispiel: 1405'],
    [uhr('bald'), 'Zeit nicht lesbar. Beispiel: 1405'],
    // Um 14:00 meint „1345“ nie den Folgetag.
    [uhr('1345'), 'Diese Zeit ist schon vorbei.'],
  ] as const)('%j: %s', (frist, erwartet) => {
    expect(lies(frist)).toBe(erwartet);
  });

  it('rechnet ab der Zeit, zu der er erteilt ist', () => {
    const bezug = dayjs.utc('2026-01-01 12:00:00');
    expect(lies({ wahl: '30', uhr: '' }, bezug)).toBe('01. 12:30');
    expect(lies(uhr('1345'), bezug)).toBe('01. 12:45');
  });
});

describe('Fristchips', () => {
  const texte = (o: readonly { text: string }[]) => o.map((x) => x.text);

  it('nennt die Vorgabe zuerst, und „ohne“ gibt es dann nicht: Der Server setzte sie doch', () => {
    expect(texte(buildQuittierenOptionen(10))).toEqual([
      'Vorgabe, 10 min',
      '5 min',
      '15 min',
      '30 min',
      'Uhrzeit',
    ]);
  });
  it('bietet ohne Vorgabe „ohne“', () => {
    expect(texte(buildQuittierenOptionen(null))).toEqual([
      '5 min',
      '15 min',
      '30 min',
      'Uhrzeit',
      'ohne',
    ]);
  });
  it('bietet weder das eine noch das andere, solange die Vorgabe unbekannt ist', () => {
    expect(texte(buildQuittierenOptionen(undefined))).toEqual([
      '5 min',
      '15 min',
      '30 min',
      'Uhrzeit',
    ]);
  });
  it('kennt zum Erledigen keine Vorgabe', () => {
    expect(texte(buildErledigenOptionen())).toEqual([
      '15 min',
      '30 min',
      '1 h',
      '2 h',
      'Uhrzeit',
      'ohne',
    ]);
  });
  it('wählt keinen vor', () => {
    expect(buildStart().erledigen.wahl).toBeNull();
    expect(buildStart().quittieren.wahl).toBeNull();
  });
});

describe('buildDaten', () => {
  it('schickt nur, was eingegeben ist', () => {
    expect(daten({ text: ' Deich sichern\n' })).toEqual({
      auftrag_text: 'Deich sichern',
      empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: 4 }],
      prioritaet: 'normal',
      richtung: 'intern',
    });
  });

  it('schickt beide Fristen und die übrigen Angaben', () => {
    expect(
      daten({
        empfaenger: ['abschnitt:2', 'funktion:s3', 'Bauhof'],
        erledigen: { wahl: '60', uhr: '' },
        quittieren: uhr('1410'),
        prioritaet: 'sofort',
        ort: { text: 'Mühlbachweg', koordinate: { lat: 50.1, lon: 8.6 }, quelle: 'karte' },
        felder: { mittel: 'Pumpe ', weg: ' ' },
        erteiltAm: '1355',
      }),
    ).toEqual({
      auftrag_text: 'Deich sichern',
      empfaenger: [
        { empfaenger_typ: 'abschnitt', abschnitt_id: 2 },
        { empfaenger_typ: 'funktion', funktion: 's3' },
        { empfaenger_typ: 'funktion', funktion_text: 'Bauhof' },
      ],
      prioritaet: 'sofort',
      richtung: 'intern',
      ort: 'Mühlbachweg',
      ort_lat: 50.1,
      ort_lon: 8.6,
      mittel: 'Pumpe',
      erteilt_at: '2026-01-01 12:55:00',
      frist_at: '2026-01-01 13:10:00',
      erledigungsfrist_at: '2026-01-01 13:55:00',
    });
  });

  it('geht mit einer externen Stelle nach außen', () => {
    expect(
      daten({ extern: { kategorie: 'andere_bos', bezeichnung: ' Bundespolizei ' } }),
    ).toMatchObject({
      richtung: 'extern',
      empfaenger: [
        { empfaenger_typ: 'einheit', einheit_id: 4 },
        {
          empfaenger_typ: 'extern',
          extern_kategorie: 'andere_bos',
          extern_bezeichnung: 'Bundespolizei',
        },
      ],
    });
  });

  it('überlässt die Vorgabe dem Server', () => {
    expect(daten({ quittieren: { wahl: 'vorgabe', uhr: '' } })).not.toHaveProperty('frist_at');
  });
});

describe('keepWerte', () => {
  it('nimmt Empfänger, Dringlichkeit und externe Stelle mit, nicht die Fristen und nicht den Text', () => {
    const extern = { kategorie: 'leitstelle' as const, bezeichnung: 'Nord' };
    const start = keepWerte(
      eingaben({
        prioritaet: 'dringend',
        extern,
        erledigen: { wahl: '30', uhr: '' },
        quittieren: uhr('1405'),
        felder: { mittel: 'Pumpe' },
        erteiltAm: '1355',
        isBehalten: true,
      }),
    );
    expect(start).toEqual({
      ...buildStart(),
      empfaenger: ['einheit:4'],
      prioritaet: 'dringend',
      extern,
      isBehalten: true,
    });
  });
});

describe('findGesetzte', () => {
  it('nennt, was offen dasteht, in fester Folge', () => {
    expect(findGesetzte(buildStart(), [])).toEqual([]);
    expect(
      findGesetzte(eingaben({ prioritaet: 'sofort', felder: { lage: 'Hochwasser' } }), [
        'sicherheit',
        'mittel',
      ]),
    ).toEqual(['prioritaet', 'mittel', 'sicherheit', 'lage']);
  });
  it('kennt jede Angabe einmal', () => {
    expect(new Set(ANGABEN).size).toBe(ANGABEN.length);
  });
});

describe('Woraus er wird', () => {
  const aus: Herkunft = {
    art: 'meldung',
    aus: meldung(66, { absender: 'RK 1', inhalt: 'Person im Keller' }),
  };
  const ausEintrag: Herkunft = { art: 'eintrag', aus: eintrag(12, { inhalt: 'Deich weich' }) };
  it('beginnt aus einer Meldung mit Absender und Wortlaut, aus einem Eintrag mit dem Inhalt', () => {
    expect(buildStart(aus).text).toBe('RK 1: Person im Keller');
    expect(buildStart(ausEintrag).text).toBe('Deich weich');
  });
  it('merkt, wenn der Auftrag nicht mehr so heißt', () => {
    expect(isUmformuliert(aus, 'RK 1: Person im Keller ')).toBe(false);
    expect(isUmformuliert(aus, 'Person im Keller')).toBe(true);
    expect(isUmformuliert(ausEintrag, 'Deich weich')).toBe(false);
    expect(isUmformuliert(ausEintrag, '')).toBe(true);
  });
});

describe('findErteilten', () => {
  const ungewiss = {
    text: 'Deich sichern',
    bekannt: [1, 2],
    seit: '2026-01-01 13:00:00',
    signatur: '',
  };
  const eigener = (id: number, teil = {}) =>
    auftrag(id, {
      auftrag_text: 'Deich sichern',
      erstellt_von_id: 9,
      erstellt_at: '2026-01-01 13:00:01',
      ...teil,
    });

  it('findet den eigenen mit demselben Text, der davor nicht dastand', () => {
    expect(findErteilten([eigener(1), eigener(5)], ungewiss, 9)?.id).toBe(5);
  });
  it.each([
    ['schon bekannt', eigener(2)],
    ['von jemand anderem', eigener(5, { erstellt_von_id: 3 })],
    ['mit anderem Text', eigener(5, { auftrag_text: 'Deich räumen' })],
    // Ein abgeschlossener von gestern stand in keiner geladenen Liste.
    ['von früher', eigener(5, { erstellt_at: '2026-01-01 12:58:59' })],
  ])('nimmt keinen, der %s ist', (_, a) => {
    expect(findErteilten([a], ungewiss, 9)).toBeUndefined();
  });
  it('lässt den Uhren eine Minute Unterschied', () => {
    const knapp = eigener(5, { erstellt_at: '2026-01-01 12:59:30' });
    expect(findErteilten([knapp], ungewiss, 9)?.id).toBe(5);
  });
});

describe('getSignatur', () => {
  it('bleibt gleich, solange derselbe Auftrag dasteht', () => {
    const davor = getSignatur(eingaben());
    expect(
      getSignatur(eingaben({ isBehalten: true, vorgemerkt: 'x', text: 'Deich sichern ' })),
    ).toBe(davor);
    for (const teil of [
      { text: 'Deich räumen' },
      { empfaenger: ['einheit:5'] },
      { erledigen: { wahl: '30' as const, uhr: '' } },
      { felder: { mittel: 'Pumpe' } },
    ])
      expect(getSignatur(eingaben(teil))).not.toBe(davor);
  });
});

describe('sortHaeufige', () => {
  const stellen = [
    { wert: 'abschnitt:1', name: 'Nord' },
    { wert: 'einheit:4', name: 'San-Zug' },
    { wert: 'einheit:5', name: 'RK 1' },
  ];
  it('stellt voran, wer am häufigsten einen Auftrag hat, sonst bleibt die Folge', () => {
    const an = (id: number) => auftrag(id, { empfaenger: [empfaenger(5)] });
    const sortiert = sortHaeufige(stellen, [
      an(1),
      an(2),
      auftrag(3, { empfaenger: [empfaenger(4)] }),
    ]);
    expect(sortiert.map((s) => s.name)).toEqual(['RK 1', 'San-Zug', 'Nord']);
    expect(sortHaeufige(stellen, []).map((s) => s.name)).toEqual(['Nord', 'San-Zug', 'RK 1']);
  });
});

describe('buildVormerkung', () => {
  const zeit = (at: dayjs.Dayjs) => at.utc().add(1, 'hour').format('HHmm');
  const dazu = {
    herkunft: undefined,
    formatKoordinate: (lat: number, lon: number) => `${lat}, ${lon}`,
  };
  it('schreibt alle Angaben in den Eintrag', () => {
    const v = buildVormerkung(
      eingaben({
        text: 'Deich sichern',
        erledigen: { wahl: '30', uhr: '' },
        ort: { text: 'Mühlbachweg', koordinate: null },
        felder: { mittel: 'Pumpe' },
        prioritaet: 'dringend',
      }),
      ['San-Zug', 'RK 1'],
      lage,
      zeit,
      dazu,
    );
    expect(v).toEqual({
      an: 'San-Zug, RK 1',
      inhalt:
        'Deich sichern\nErledigen bis: 1430\nDringlichkeit: Dringend\nZielort: Mühlbachweg\nMittel: Pumpe',
    });
  });
  it.each([
    ['mit Namen', 'Deich', 'Zielort: Deich\nPunkt auf der Karte: 53.5, 9.9'],
    ['nur als Punkt', '53.5, 9.9', 'Zielort: 53.5, 9.9'],
  ])('verliert den Punkt auf der Karte nicht: %s', (_, text, zeilen) => {
    const ort = { text, koordinate: { lat: 53.5, lon: 9.9 } };
    const v = buildVormerkung(eingaben({ text: 'Sandsäcke', ort }), ['RK 1'], lage, zeit, dazu);
    expect(v.inhalt).toBe(`Sandsäcke\n${zeilen}`);
  });
  it.each<[Herkunft, string]>([
    [{ art: 'meldung', aus: meldung(66) }, 'Meldung #166'],
    [{ art: 'eintrag', aus: eintrag(12) }, 'ETB-Eintrag #12'],
  ])('nennt, woraus er wird: %#', (herkunft, kennung) => {
    const v = buildVormerkung(eingaben({ text: 'Retten' }), ['RK 1'], lage, zeit, {
      ...dazu,
      herkunft,
    });
    expect(v.inhalt).toBe(`Retten\nAus ${kennung}`);
  });
  it('nennt viele Stellen im Text, wenn sie neben „An“ nicht passen', () => {
    const namen = Array.from({ length: 50 }, (_, i) => `Bereitschaft Nummer ${i}`);
    const v = buildVormerkung(eingaben(), namen, lage, zeit, dazu);
    expect(v.an).toBe('50 Stellen');
    expect(v.inhalt).toContain(`An: ${namen.join(', ')}`);
  });
});
