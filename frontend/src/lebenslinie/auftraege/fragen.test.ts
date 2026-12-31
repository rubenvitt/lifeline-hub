import { describe, expect, it } from 'vitest';
import { meldung, SOFORT } from '../meldungen/meldungFixture';
import {
  ABGENOMMEN,
  auftrag,
  befehl,
  empfaenger,
  ENTWURF,
  LAEUFT,
  VOLLZOGEN,
} from './auftragFixture';
import {
  buildFragen,
  eingrenzungText,
  findEintraege,
  findVerbirgt,
  grenzeEin,
  KEINE_EINGRENZUNG,
  quellenVon,
  type Eingrenzung,
} from './fragen';
import { buildGruppen } from './gruppen';

const DINGE = {
  auftraege: [
    auftrag(1, { lfd_nr: 12, auftrag_text: 'Deich sichern' }),
    auftrag(2, { ...LAEUFT, ist_ueberfaellig: true, richtung: 'extern' }),
    // Der Server nennt ihn weiter überfällig, weil eine Quittung nie kam.
    auftrag(3, { ...VOLLZOGEN, ist_ueberfaellig: true }),
    auftrag(4, {
      empfaenger: [
        empfaenger(9, {
          empfaenger_typ: 'abschnitt',
          einheit_id: null,
          abschnitt_id: 1,
          snap_anzeige: 'Nord',
        }),
      ],
    }),
  ],
  befehle: [befehl(5), befehl(6, { ...ENTWURF, verteiler: [], titel: 'Nachtbetrieb' })],
  sofortmeldungen: [
    meldung(7, { ...SOFORT, absender: 'Trupp Hafen', inhalt: 'Kaimauer gibt nach' }),
  ],
};
const ids = (d: typeof DINGE) => [
  d.auftraege.map((a) => a.id),
  d.befehle.map((b) => b.id),
  d.sofortmeldungen.map((m) => m.id),
];
const mit = (teil: Partial<Eingrenzung>): Eingrenzung => ({ ...KEINE_EINGRENZUNG, ...teil });

describe('grenzeEin', () => {
  it.each([
    ['nichts', {}, [[1, 2, 3, 4], [5, 6], [7]]],
    // Derselbe Umfang wie der Alarm: Vollzogenes ist nicht mehr überfällig.
    ['nur überfällige', { nur: 'ueberfaellig' }, [[2], [], []]],
    ['eine Einheit', { empf: 'einheit:1' }, [[1, 2], [], []]],
    ['ein Abschnitt', { empf: 'abschnitt:1' }, [[4], [5], []]],
    ['nur externe', { richtung: 'extern' }, [[2], [], []]],
    ['nur Befehle', { isNurBefehle: true }, [[], [5, 6], []]],
    ['Befehle an einen Abschnitt', { isNurBefehle: true, empf: 'abschnitt:2' }, [[], [5], []]],
  ] as const)('%s', (_, teil, erwartet) => {
    expect(ids(grenzeEin(DINGE, mit(teil)))).toEqual(erwartet);
  });
});

describe('findVerbirgt', () => {
  const neu = auftrag(9, { auftrag_text: 'Deich sichern' });
  it.each([
    ['nichts', null, {}, '', []],
    ['eine passende Frage', 'quittung', { empf: 'einheit:9', richtung: 'intern' }, 'deich', []],
    ['eine andere Frage', 'laeuft', {}, '', ['frage']],
    ['nur die Suche', 'quittung', { empf: 'einheit:9' }, 'Hafen', ['suche']],
    ['nur der Empfänger', null, { empf: 'einheit:3', richtung: 'intern' }, 'deich', ['empf']],
    ['nur überfällige', null, { nur: 'ueberfaellig' }, '', ['nur']],
    ['nur externe', null, { richtung: 'extern' }, '', ['richtung']],
    ['nur Befehle', null, { isNurBefehle: true }, '', ['art']],
    [
      'alles',
      'entwurf',
      { isNurBefehle: true, empf: 'einheit:3' },
      'x',
      ['frage', 'empf', 'art', 'suche'],
    ],
  ] as const)('%s', (_, frage, teil, suche, erwartet) => {
    expect(findVerbirgt(neu, { frage, eingrenzung: mit(teil), suche })).toEqual(erwartet);
  });
});

describe('quellenVon', () => {
  it.each([
    [null, {}, 'auftraege vollzogene befehle meldungen'],
    [null, { nur: 'ueberfaellig' }, 'auftraege'],
    [null, { empf: 'einheit:1' }, 'auftraege vollzogene befehle'],
    [null, { richtung: 'extern' }, 'auftraege vollzogene'],
    [null, { isNurBefehle: true }, 'befehle'],
    ['quittung', {}, 'auftraege befehle'],
    ['abnahme', {}, 'vollzogene'],
    ['auftrag_fehlt', {}, 'meldungen'],
    ['abgeschlossen', {}, 'befehle'],
    ['abgeschlossen', { richtung: 'extern' }, ''],
  ] as const)('%s %j', (frage, teil, erwartet) => {
    expect(quellenVon(frage, mit(teil)).join(' ')).toBe(erwartet);
  });
});

describe('eingrenzungText', () => {
  it('sagt, was gilt und wie viele es trifft', () => {
    expect(eingrenzungText(KEINE_EINGRENZUNG, null, 3, 13)).toBeNull();
    expect(eingrenzungText(mit({ nur: 'ueberfaellig' }), null, 3, 13)).toBe(
      '3 von 13, nur überfällige',
    );
    expect(eingrenzungText(mit({ isNurBefehle: true }), null, null, 13)).toBe(
      '— von 13, nur Befehle',
    );
    expect(eingrenzungText(mit({ empf: 'einheit:3', richtung: 'extern' }), 'Trupp 3', 1, 13)).toBe(
      '1 von 13, nur an Trupp 3, nur nach außen',
    );
  });

  it('nennt einen Empfänger ohne bekannten Namen nach seiner Art', () => {
    expect(eingrenzungText(mit({ empf: 'einheit:3' }), null, 0, 2)).toBe(
      '0 von 2, nur an diese Einheit',
    );
    expect(eingrenzungText(mit({ empf: 'abschnitt:3' }), null, 0, 2)).toBe(
      '0 von 2, nur an diesen Abschnitt',
    );
  });
});

describe('findEintraege', () => {
  it.each([
    ['', [[1, 2, 3, 4], [5, 6], [7]]],
    ['deich', [[1], [], []]],
    ['#12', [[1], [], []]],
    ['Auftrag 12', [[1], [], []]],
    ['Nord', [[4], [5], []]],
    ['nacht', [[], [6], []]],
    ['Befehl', [[], [5, 6], []]],
    ['kaimauer', [[], [], [7]]],
  ])('„%s“', (text, erwartet) => {
    expect(ids(findEintraege(DINGE, text))).toEqual(erwartet);
  });
});

describe('buildFragen', () => {
  const gruppen = buildGruppen(DINGE);
  const DA = {
    auftraege: 'daten',
    vollzogene: 'daten',
    befehle: 'daten',
    meldungen: 'daten',
  } as const;
  const lies = (teil: Partial<Parameters<typeof buildFragen>[0]> = {}) =>
    buildFragen({ gruppen, quellen: DA, abgeschlossen: { zahl: 9 }, ...teil }).map(
      ({ text, zahl, gesperrt, laedt }) => `${text} ${zahl ?? gesperrt ?? (laedt ? 'lädt' : '?')}`,
    );

  it('zählt je Schritt, was die Frage zeigt', () => {
    expect(lies()).toEqual([
      'Auftrag fehlt 1',
      'Quittung fehlt 3',
      'Abnahme fehlt 1',
      'läuft 1',
      'Entwürfe 1',
      'abgeschlossen 9',
    ]);
  });

  it('nennt 0 nur, wenn sicher nichts da ist', () => {
    expect(lies({ gruppen: [] })[1]).toBe('Quittung fehlt 0');
    expect(lies({ quellen: { ...DA, vollzogene: 'laden' } })[2]).toBe('Abnahme fehlt lädt');
    expect(lies({ quellen: { ...DA, vollzogene: 'fehler' } })[2]).toBe(
      'Abnahme fehlt nicht geladen',
    );
    expect(lies({ quellen: { ...DA, meldungen: 'gesperrt' } })[0]).toBe(
      'Auftrag fehlt keine Freigabe',
    );
  });

  it('kennt ohne die Befehle nur einen Teil der fehlenden Quittungen', () => {
    const quellen = { ...DA, befehle: 'fehler' } as const;
    expect(lies({ quellen })[4]).toBe('Entwürfe nicht geladen');
    expect(buildFragen({ gruppen, quellen, abgeschlossen: 'laden' })[1]).toMatchObject({
      zahl: 3,
      unvollstaendig: 'Befehle: nicht geladen',
    });
  });
});

it('Abgenommenes steht in keiner offenen Frage', () => {
  const fragen = buildFragen({
    gruppen: buildGruppen({
      auftraege: [auftrag(1, ABGENOMMEN)],
      befehle: [],
      sofortmeldungen: [],
    }),
    quellen: { auftraege: 'daten', vollzogene: 'daten', befehle: 'daten', meldungen: 'daten' },
    abgeschlossen: { zahl: 1 },
  });
  expect(fragen.map((f) => f.zahl)).toEqual([0, 0, 0, 0, 0, 1]);
});
