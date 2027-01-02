import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { Abloesung, Erinnerung, Nachforderung, UebernahmeAnzeige } from '../../api/types';
import { ALARM_FOLGE, ALARM_ROLLE, type AlarmArt, type AlarmEintrag } from '../../lage/alarmZeile';
import { auftrag, empfaenger, QUITTIERT } from '../auftraege/auftragFixture';
import { person } from '../betroffene/personFixture';
import { BESTAETIGT, IN_ARBEIT, meldung, PFLICHT_OFFEN, SOFORT } from '../meldungen/meldungFixture';
import { buildRuhe, buildSachen, STAND_JE_ART, type SachenEingabe } from './sachen';

dayjs.extend(utc);

const JETZT = dayjs.utc('2026-01-01 12:00:00');
const NIEMAND = { funktion: null, bezeichnung: null, benutzerId: null };

const alarm = (art: AlarmArt, text: string, bezug: number[] = []): AlarmEintrag => ({
  art,
  rolle: ALARM_ROLLE[art],
  text,
  voll: text,
  bezug,
});
const erinnerung = (id: number, teil: Partial<Erinnerung> = {}): Erinnerung =>
  ({
    id,
    titel: `Erinnerung ${id}`,
    status: 'offen',
    quelle: 'manuell',
    ist_faellig: true,
    faellig_at: '2026-01-01 11:50:00',
    ...teil,
  }) as Erinnerung;
const nachforderung = (id: number, teil: Partial<Nachforderung> = {}): Nachforderung =>
  ({
    id,
    art: 'RTW',
    anzahl: 2,
    status: 'angefordert',
    adressat_kategorie: 'leitstelle',
    angefordert_at: '2026-01-01 09:00:00',
    ...teil,
  }) as Nachforderung;
const schicht = (id: number, faellig_at: string): Abloesung =>
  ({
    id,
    status: 'laufend',
    einheit_name: `Trupp ${id}`,
    faellig_at,
    vorwarnung_minuten: 30,
  }) as Abloesung;
const uebernahme = (teil: Partial<UebernahmeAnzeige>): UebernahmeAnzeige =>
  ({
    id: 90,
    reference_type: 'meldung',
    reference_id: 1,
    role: 'S2',
    user_name: 'M. Beispiel',
    mine: false,
    since: '2026-01-01 11:55:00',
    until: '2026-01-01 12:10:00',
    ...teil,
  }) as UebernahmeAnzeige;

const baue = (teil: Partial<SachenEingabe> = {}) =>
  buildSachen({
    alarme: [],
    zaehler: {},
    listen: {},
    uebernahmen: [],
    sicht: 'alle',
    stelle: NIEMAND,
    jetzt: JETZT,
    ...teil,
  });
const keys = (liste: readonly { key: string }[]) => liste.map((s) => s.key);

describe('eine Sache, eine Zeile', () => {
  it('eine Sofortmeldung mit überfälliger Bestätigung steht einmal da, als überfällig', () => {
    const { offen } = baue({
      zaehler: { sofort: 1, bestaetigung: 1 },
      listen: { meldungen: [meldung(1, { ...PFLICHT_OFFEN, ist_ueberfaellig: true })] },
    });
    expect(offen).toMatchObject([
      { key: 'meldung-1', art: 'bestaetigung', stand: 'handeln', wort: 'Bestätigung überfällig' },
    ]);
  });

  it('eine bestätigte Sofortmeldung ohne Bearbeiter wartet weiter, mit Auftrag nicht', () => {
    const { offen, inArbeit } = baue({
      listen: {
        meldungen: [
          meldung(1, { ...SOFORT, ...BESTAETIGT, status: 'gesichtet' }),
          meldung(2, { ...SOFORT, ...BESTAETIGT, status: 'in_bearbeitung', auftrag_id: 4 }),
        ],
      },
    });
    expect(offen).toMatchObject([
      { key: 'meldung-1', dazu: 'von Trupp 1, bestätigt, niemand bearbeitet sie' },
    ]);
    expect(keys(inArbeit)).toEqual(['meldung-2']);
  });

  it('eine Frist, die schon am offenen Auftrag steht, fehlt als Erinnerung', () => {
    const { offen } = baue({
      listen: {
        meldungen: [],
        auftraege: [
          auftrag(4, { frist_at: '2026-01-01 11:00:00', quittierfrist_ueberschritten: true }),
        ],
        erinnerungen: [
          erinnerung(1, { quelle: 'auto_frist', bezug_typ: 'auftrag', bezug_id: 4 }),
          erinnerung(2),
        ],
      },
    });
    expect(keys(offen)).toEqual(['auftrag-4', 'erinnerung-2']);
  });

  it('kritische Abschnitte stehen einzeln, Einheiten gebündelt mit allen Namen', () => {
    const { offen } = baue({
      alarme: [
        alarm('kritisch', 'kritisch: Nord, Süd', [3, 5]),
        alarm('rueckmeldung', 'Rückmeldung überfällig: A, B, C', [1, 2, 3]),
      ],
      listen: {
        abschnitte: [
          { id: 3, name: 'Nord' },
          { id: 5, name: 'Süd' },
        ],
      },
    });
    expect(offen.map((s) => s.satz)).toEqual([
      'Nord ist kritisch',
      'Süd ist kritisch',
      'Rückmeldung überfällig: A, B, C',
    ]);
  });

  it('bis drei Vermisste einzeln, mehr als eine Zeile; genannt wird nur die Nummer', () => {
    const vermisst = (n: number) =>
      Array.from({ length: n }, (_, i) => person(i + 1, { status: 'vermisst', name: 'Geheim' }));
    const drei = baue({ listen: { personen: vermisst(3) } }).offen;
    expect(drei).toHaveLength(3);
    expect(JSON.stringify(drei.map(({ satz, dazu }) => [satz, dazu]))).not.toContain('Geheim');
    expect(baue({ listen: { personen: vermisst(4) } }).offen).toMatchObject([
      { key: 'vermisst', satz: '4 Personen werden vermisst' },
    ]);
  });

  it('Ungelesenes und lange Unquittiertes sind je eine Zeile mit Zahl', () => {
    const { offen } = baue({
      listen: { meldungen: [meldung(1), meldung(2)], auftraege: [auftrag(1), auftrag(2)] },
    });
    expect(offen).toMatchObject([
      { key: 'ohne_quittung', stand: 'beachten', satz: '2 Aufträge ohne Quittung' },
      { key: 'neu', stand: 'ruhig', satz: '2 neue Meldungen' },
    ]);
  });
});

describe('kein Alarm geht verloren', () => {
  it('ohne Liste steht die Summe des Zählers da', () => {
    const { offen } = baue({
      alarme: [alarm('sofort', '2 Sofortmeldungen')],
      zaehler: { sofort: 2 },
    });
    expect(offen).toMatchObject([{ key: 'sofort', satz: '2 Sofortmeldungen', stand: 'handeln' }]);
  });

  it('kennt der Zähler mehr als die Liste, steht der Rest darunter', () => {
    const { offen } = baue({
      alarme: [alarm('sofort', '2 Sofortmeldungen')],
      zaehler: { sofort: 2 },
      listen: { meldungen: [meldung(1, PFLICHT_OFFEN)] },
    });
    expect(offen.map((s) => [s.key, s.satz])).toEqual([
      ['meldung-1', 'Wortlaut 1'],
      ['sofort', '1 weitere Sofortmeldung, noch nicht geladen'],
    ]);
  });

  it('kennt die Liste mehr, zählt sie', () => {
    const { offen } = baue({
      zaehler: { sofort: 0 },
      listen: { meldungen: [meldung(1, PFLICHT_OFFEN)] },
    });
    expect(keys(offen)).toEqual(['meldung-1']);
  });

  it('jede Art der Alarmzeile behält ihre Farbe, nur der Ausfall ist gelb', () => {
    for (const art of ALARM_FOLGE)
      expect(STAND_JE_ART[art], art).toBe(
        art !== 'ausfall' && ALARM_ROLLE[art] === 'alarm' ? 'handeln' : 'beachten',
      );
  });
});

describe('Folge', () => {
  it('Rot vor Gelb vor Farblosem, darin die älteste zuerst', () => {
    const { offen } = baue({
      alarme: [alarm('ausfall', 'Ausfall: A', [1])],
      listen: {
        meldungen: [
          meldung(1, { ...PFLICHT_OFFEN, eingang_at: '2026-01-01 11:30:00' }),
          meldung(2, { ...PFLICHT_OFFEN, eingang_at: '2026-01-01 11:10:00' }),
          meldung(3),
        ],
        abloesungen: [
          schicht(1, '2026-01-01 11:00:00'),
          // Noch nicht fällig: steht bei den Terminen.
          schicht(2, '2026-01-01 12:10:00'),
        ],
        ohneSchicht: 2,
      },
    });
    expect(keys(offen)).toEqual([
      'meldung-2',
      'meldung-1',
      'abloesung-1',
      'ausfall',
      'ohne_schicht',
      'neu',
    ]);
  });
});

describe('In Arbeit', () => {
  const meldungen = [meldung(1, PFLICHT_OFFEN)];

  it('Übernommenes wechselt die Gruppe und nennt Stelle und Zeit', () => {
    const { offen, inArbeit } = baue({ listen: { meldungen }, uebernahmen: [uebernahme({})] });
    expect(offen).toEqual([]);
    expect(inArbeit).toMatchObject([
      {
        key: 'meldung-1',
        stand: 'handeln',
        bearbeiter: {
          wer: 'S2',
          isIch: false,
          seit: '2026-01-01 11:55:00',
          uebernahme: { id: 90 },
        },
      },
    ]);
  });

  it('abgelaufen oder unbekannt ist es wieder offen', () => {
    const abgelaufen = [uebernahme({ until: '2026-01-01 12:00:00' })];
    for (const uebernahmen of [abgelaufen, undefined])
      expect(keys(baue({ listen: { meldungen }, uebernahmen }).offen)).toEqual(['meldung-1']);
  });

  it('wer die Meldung ohne Übernahme bearbeitet, hat sie auch', () => {
    const { inArbeit } = baue({ listen: { meldungen: [meldung(1, { ...SOFORT, ...IN_ARBEIT })] } });
    expect(inArbeit).toMatchObject([{ bearbeiter: { wer: 'M. Beispiel' } }]);
  });

  it('Laufendes steht mit Zahl darunter, Rotes zuerst', () => {
    const { inArbeit } = baue({
      listen: {
        meldungen,
        auftraege: [auftrag(1, { empfaenger: [empfaenger(1, QUITTIERT)] })],
        nachforderungen: [nachforderung(1)],
      },
      uebernahmen: [uebernahme({})],
    });
    expect(inArbeit.map((s) => s.satz)).toEqual([
      'Wortlaut 1',
      '1 Auftrag läuft',
      '1 Nachforderung unterwegs',
    ]);
  });
});

it('„Meine Stelle“ filtert nur, was eine Stelle hat', () => {
  const { offen } = baue({
    sicht: 'meine',
    stelle: { funktion: 's3', bezeichnung: null, benutzerId: 1 },
    alarme: [alarm('kritisch', 'kritisch: Nord', [3])],
    zaehler: { sofort: 2 },
    listen: {
      abschnitte: [{ id: 3, name: 'Nord' }],
      meldungen: [
        meldung(1, { ...PFLICHT_OFFEN, empfaenger_funktion: 's3' }),
        meldung(2, { ...PFLICHT_OFFEN, empfaenger_funktion: 's4' }),
        // An keine Stelle gerichtet: Rot geht dann alle an, Gelb nicht.
        meldung(3, PFLICHT_OFFEN),
        meldung(4, { meldungsart: 'lagemeldung', prioritaet: 'dringend' }),
      ],
      auftraege: [
        auftrag(1, { ist_ueberfaellig: true, quittierfrist_ueberschritten: true }),
        auftrag(2, {
          ist_ueberfaellig: true,
          quittierfrist_ueberschritten: true,
          empfaenger: [empfaenger(2, { empfaenger_typ: 'funktion', funktion: 's4' })],
        }),
      ],
    },
  });
  expect(keys(offen)).toEqual(['meldung-1', 'meldung-3', 'abschnitt-3', 'auftrag-1']);
});

it('„Meine Stelle“ nennt einen roten Rest, den die Liste noch nicht kennt', () => {
  const { offen } = baue({
    sicht: 'meine',
    zaehler: { sofort: 1, dringend: 1 },
    listen: { meldungen: [] },
  });
  expect(offen.map((s) => s.satz)).toEqual(['1 weitere Sofortmeldung, noch nicht geladen']);
});

it('eine gelesene Meldung bleibt, bis sich jemand kümmert', () => {
  const GELESEN = { status: 'gesichtet' } as const;
  const { offen, inArbeit } = baue({
    listen: {
      meldungen: [
        meldung(1, { ...GELESEN, prioritaet: 'dringend' }),
        meldung(2, GELESEN),
        meldung(3, { ...IN_ARBEIT, prioritaet: 'dringend' }),
        meldung(4, IN_ARBEIT),
      ],
    },
  });
  expect(offen.map((s) => s.satz)).toEqual(['Wortlaut 1', '1 Meldung gelesen, ohne Bearbeiter']);
  expect(offen[0].dazu).toContain('gelesen, niemand bearbeitet sie');
  expect(inArbeit.map((s) => s.satz)).toEqual(['Wortlaut 3', '1 Meldung in Bearbeitung']);
});

describe('buildRuhe', () => {
  it('„nichts wartet“ nur, wenn alles geladen und aktuell ist', () => {
    const voll = { stand: 'vollstaendig', fehlend: [] } as const;
    expect(buildRuhe(voll, [])).toEqual({ isRuhig: true, fehlend: [], laedt: false });
    expect(buildRuhe(voll, [{ name: 'Ablösungen', zustand: 'gesperrt' }]).isRuhig).toBe(true);
    expect(buildRuhe(voll, [{ name: 'Ablösungen', zustand: 'laden' }])).toMatchObject({
      isRuhig: false,
      laedt: true,
    });
    for (const q of [
      { name: 'Ablösungen', zustand: 'fehler' },
      { name: 'Ablösungen', zustand: 'daten', veraltet: true },
    ] as const)
      expect(buildRuhe(voll, [q])).toMatchObject({ isRuhig: false, fehlend: ['Ablösungen'] });
    expect(
      buildRuhe({ stand: 'unvollstaendig', fehlend: ['Meldungen'] }, [
        { name: 'Meldungen', zustand: 'fehler' },
      ]).fehlend,
    ).toEqual(['Meldungen']);
  });
});
