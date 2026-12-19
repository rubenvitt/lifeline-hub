import { describe, expect, it } from 'vitest';
import type {
  EinsatzAnzeige,
  Gefahrengebiet,
  LageberichtKopf,
  PegelAnzeige,
  Person,
} from '../../api/types';
import {
  VERMISST_LANG_MS,
  langeVermisst,
  vermisstNotiz,
  baueLagebild,
  einsatzdauer,
  einsatzdauerKennzahl,
  evakuierungDatenzustand,
  evakuierungStand,
  einheitenVerfuegbar,
  inVersorgung,
  istSanitaetsdienstReihe,
  kennzahlReihe,
  kontakteLetzteStunde,
  kontakteNotiz,
  reihenWechsel,
  warnstufeTon,
  wireAlsEpoche,
  type KennzahlEtikett,
  type Rohdaten,
} from './lagebild';

/** Feste Zone, damit die Erwartungen nicht von der Maschine abhängen. */
const BERLIN = { zeitzone: 'Europe/Berlin' };

/** 2026-06-11 12:00:00 UTC als Epoche — der „Jetzt"-Punkt der Tests. */
const JETZT = Date.UTC(2026, 5, 11, 12, 0, 0);

const roh = (over: Partial<Rohdaten> = {}): Rohdaten => ({
  einsatz: {
    id: 1,
    bezeichnung: 'Hochwasser',
    begonnen_at: '2026-06-11 05:19:00',
    abgeschlossen_at: null,
    status: 'aktiv',
    lagekennzahlen: [],
  } as unknown as EinsatzAnzeige,
  personen: [],
  uhs: [],
  schaeden: [],
  gefahren: [],
  lageberichte: [],
  einheiten: [],
  personal: [],
  fahrzeuge: [],
  material: [],
  abschnitte: [],
  pegel: [],
  evakuierung: { zustand: 'daten', kennzahl: null },
  ...over,
});

/** Schmales geschütztes Leerzeichen (Tausendertrenner) — als Literal, nicht zurückgelesen. */
const T = '\u202f';

describe('einsatzdauerKennzahl (Lagebild und Überblick, LLH-1140)', () => {
  it('läuft bis jetzt und nennt den Beginn', () => {
    const k = einsatzdauerKennzahl({ begonnen_at: '2026-06-11 05:19:00' }, JETZT);
    expect(k.wert).toBe('6 h 41 min');
    expect(k).not.toHaveProperty('einheit');
    expect(k.notiz).toMatch(/^seit /);
  });

  it('steht nach dem Abschluss und nennt das Ende', () => {
    const k = einsatzdauerKennzahl(
      { begonnen_at: '2026-06-11 05:00:00', abgeschlossen_at: '2026-06-11 07:30:00' },
      JETZT,
    );
    expect(k.wert).toBe('2 h 30 min');
    expect(k.notiz).toMatch(/^beendet /);
  });
});

describe('einsatzdauer', () => {
  it('rechnet Stunden und Minuten seit Beginn', () => {
    expect(einsatzdauer('2026-06-11 05:19:00', JETZT)).toBe('6 h 41 min');
  });

  it('zeigt ab 24 Stunden Tage, statt auf null zu springen', () => {
    expect(einsatzdauer('2026-06-10 09:55:00', JETZT)).toBe('1 d 02 h');
  });

  it('endet am Abschluss, nicht an der Uhr', () => {
    expect(einsatzdauer('2026-06-11 05:00:00', JETZT, '2026-06-11 07:30:00')).toBe('2 h 30 min');
  });

  it('liefert für einen Beginn in der Zukunft oder Unlesbares keine negative Dauer', () => {
    expect(einsatzdauer('2026-06-11 13:00:00', JETZT)).toBe('—');
    expect(einsatzdauer('kaputt', JETZT)).toBe('—');
  });

  it('liest den Wirestring als UTC', () => {
    expect(wireAlsEpoche('2026-06-11 12:00:00')).toBe(JETZT);
  });
});

describe('warnstufeTon', () => {
  it('liest die Kennzahl-Lesart: keine/niedrig neutral, mittel achtung, hoch/akut alarm', () => {
    expect(
      ['keine', 'niedrig', 'mittel', 'hoch', 'akut'].map((w) => warnstufeTon(w as never)),
    ).toEqual(['neutral', 'neutral', 'achtung', 'alarm', 'alarm']);
  });
});

/**
 * Die lagebezogene Kennzahlreihe. Alle Erwartungen sind handgeschriebene Literale — aus der
 * Platzbeschreibung gelesen prüfte der Pin sie gegen sich selbst.
 */
describe('kennzahlReihe (LFH-640)', () => {
  const KERN = { 1: 'Betroffene', 3: 'Kräfte', 4: 'Vermisste', 5: 'Einsatzdauer' } as const;

  it('ohne Auslöser: beide Lageplätze tragen ihre Füllkennzahl', () => {
    expect(kennzahlReihe([])).toEqual([
      'Verbleib offen',
      'Betroffene',
      'Schäden offen',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
  });

  it('Pegel festgelegt: der Pegel steht auf Platz 1, Platz 3 bleibt „Schäden offen"', () => {
    expect(kennzahlReihe(['pegel'])).toEqual([
      'Pegel',
      'Betroffene',
      'Schäden offen',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
  });

  it('Evakuierung angeordnet: „Evakuiert" steht auf Platz 3, Platz 1 trägt seine Füllung (LFH-607)', () => {
    expect(kennzahlReihe(['evakuiert'])).toEqual([
      'Verbleib offen',
      'Betroffene',
      'Evakuiert',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
  });

  it('Hochwasser mit Pegel und Evakuierung ergibt die Reihe aus Entwurf S3 — in jeder Reihenfolge', () => {
    const s3 = ['Pegel', 'Betroffene', 'Evakuiert', 'Kräfte', 'Vermisste', 'Einsatzdauer'];
    expect(kennzahlReihe(['pegel', 'evakuiert'])).toEqual(s3);
    expect(kennzahlReihe(['evakuiert', 'pegel'])).toEqual(s3);
  });

  it('für jede Eingabe: sechs Plätze, der Kern auf den Indizes 1, 3, 4 und 5', () => {
    for (const aktiv of [[], ['pegel'], ['evakuiert'], ['pegel', 'evakuiert']] as const) {
      const reihe = kennzahlReihe(aktiv);
      expect(reihe).toHaveLength(6);
      for (const [i, etikett] of Object.entries(KERN)) expect(reihe[Number(i)]).toBe(etikett);
    }
  });

  it('Heimatplatz: ein hinzukommender Auslöser ändert genau EINEN Platz', () => {
    const vorher = kennzahlReihe([]);
    const nachher = kennzahlReihe(['pegel']);
    const geaendert = vorher.flatMap((e, i) => (e === nachher[i] ? [] : [i]));
    expect(geaendert).toEqual([0]);
  });

  it('Heimatplatz: „evakuiert" ändert in JEDER Ausgangslage genau Platz 3 (Kriterium 9)', () => {
    for (const ohne of [[], ['pegel']] as const) {
      const vorher = kennzahlReihe(ohne);
      const nachher = kennzahlReihe([...ohne, 'evakuiert']);
      const geaendert = vorher.flatMap((e, i) => (e === nachher[i] ? [] : [i]));
      expect(geaendert, `ausgehend von [${ohne.join(', ')}]`).toEqual([2]);
    }
  });

  it('die Reihenfolge der Auslöser am Einsatz ändert nichts', () => {
    expect(kennzahlReihe(['pegel', 'pegel'])).toEqual(kennzahlReihe(['pegel']));
    expect(kennzahlReihe(['nachforderungen', 'evakuiert'])).toEqual(
      kennzahlReihe(['evakuiert', 'nachforderungen']),
    );
  });

  // LLH-1371: „Nachforderungen offen“ ist gewählt, Heimat Platz 3 hinter „Evakuiert“.
  it('Nachforderungen gewählt: „Nachforderungen offen" verdrängt „Schäden offen" auf Platz 3', () => {
    expect(kennzahlReihe(['nachforderungen'])).toEqual([
      'Verbleib offen',
      'Betroffene',
      'Nachforderungen offen',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
    expect(kennzahlReihe(['pegel', 'nachforderungen'])).toEqual([
      'Pegel',
      'Betroffene',
      'Nachforderungen offen',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
  });

  it('eine angeordnete Evakuierung geht der Wahl vor (Rang), die Wahl bleibt unsichtbar stehen', () => {
    expect(kennzahlReihe(['evakuiert', 'nachforderungen'])).toEqual(kennzahlReihe(['evakuiert']));
  });

  it('Heimatplatz: die Wahl ändert in JEDER Ausgangslage höchstens Platz 3 (Kriterium 9)', () => {
    for (const ohne of [[], ['pegel'], ['evakuiert'], ['pegel', 'evakuiert']] as const) {
      const vorher = kennzahlReihe(ohne);
      const nachher = kennzahlReihe([...ohne, 'nachforderungen']);
      const geaendert = vorher.flatMap((e, i) => (e === nachher[i] ? [] : [i]));
      const erwartet = ohne.some((k) => k === 'evakuiert') ? [] : [2];
      expect(geaendert, `ausgehend von [${ohne.join(', ')}]`).toEqual(erwartet);
      expect(nachher).toHaveLength(6);
    }
  });

  it('„evakuiert" ändert auch bei gewählten Nachforderungen genau Platz 3', () => {
    const vorher = kennzahlReihe(['nachforderungen']);
    const nachher = kennzahlReihe(['nachforderungen', 'evakuiert']);
    expect(vorher.flatMap((e, i) => (e === nachher[i] ? [] : [i]))).toEqual([2]);
    expect(reihenWechsel(vorher, nachher)).toBe('Evakuiert statt Nachforderungen offen');
  });
});

describe('reihenWechsel', () => {
  it('nennt je geändertem Platz „neu statt alt"', () => {
    expect(reihenWechsel(kennzahlReihe([]), kennzahlReihe(['pegel']))).toBe(
      'Pegel statt Verbleib offen',
    );
    expect(reihenWechsel(kennzahlReihe(['pegel']), kennzahlReihe([]))).toBe(
      'Verbleib offen statt Pegel',
    );
    expect(reihenWechsel(kennzahlReihe(['pegel']), kennzahlReihe(['pegel', 'evakuiert']))).toBe(
      'Evakuiert statt Schäden offen',
    );
  });

  it('gleiche Reihe → kein Wechsel', () => {
    expect(reihenWechsel(kennzahlReihe(['pegel']), kennzahlReihe(['pegel']))).toBeNull();
  });
});

describe('baueLagebild', () => {
  it('baut die Kennzahlen in der Reihe des Einsatzes', () => {
    const ohne = baueLagebild(roh(), JETZT, BERLIN);
    expect(ohne.kennzahlen.map((k) => k.etikett)).toEqual([
      'Verbleib offen',
      'Betroffene',
      'Schäden offen',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
    const mit = baueLagebild(
      roh({ einsatz: { ...roh().einsatz, lagekennzahlen: ['pegel'] } }),
      JETZT,
      BERLIN,
    );
    expect(mit.kennzahlen.map((k) => k.etikett)).toEqual([
      'Pegel',
      'Betroffene',
      'Schäden offen',
      'Kräfte',
      'Vermisste',
      'Einsatzdauer',
    ]);
  });

  it('eine übergebene Reihe schlägt die des Einsatzes (gehaltener Zuschnitt der Seite)', () => {
    const bild = baueLagebild(roh(), JETZT, BERLIN, kennzahlReihe(['pegel']));
    expect(bild.kennzahlen[0].etikett).toBe('Pegel');
  });

  it('Verbleib offen: Angetroffene ohne Verbleib, Notiz unterwegs, Achtung bei > 0', () => {
    const p = (extra: Partial<Person>) =>
      ({
        status: 'betroffen',
        aktuelle_verbleib_art: null,
        aktuelle_uhs_id: null,
        ...extra,
      }) as Person;
    const bild = baueLagebild(
      roh({
        personen: [
          p({}),
          p({}),
          p({ aktuelle_verbleib_art: 'transport', versorgung: 'unterwegs' }),
          p({ aktuelle_verbleib_art: 'transport', versorgung: 'abgeschlossen' }),
          p({ status: 'vermisst' }),
        ],
      }),
      JETZT,
      BERLIN,
    );
    expect(bild.kennzahlen[0]).toMatchObject({
      etikett: 'Verbleib offen',
      wert: '2',
      notiz: 'wohin nicht erfasst · 1 unterwegs',
      ton: 'achtung',
      route: 'personen',
    });
    const leer = baueLagebild(roh(), JETZT, BERLIN).kennzahlen[0];
    expect(leer).toMatchObject({ wert: '0', ton: 'neutral' });
  });

  it('Einsatzdauer: Wert in der Form der Dauer und Beginn in der Anzeigezone', () => {
    const dauer = baueLagebild(roh(), JETZT, BERLIN).kennzahlen[5];
    expect(dauer.etikett).toBe('Einsatzdauer');
    expect(dauer.wert).toBe('6 h 41 min');
    expect(dauer.einheit).toBeUndefined();
    // 05:19 UTC → 07:19 Berlin; derselbe Tag wie „jetzt" braucht keinen Tag.
    expect(dauer.notiz).toMatch(/^seit (\d{2})?0719$/);
  });

  it('Betroffene zählen alle, die Notiz nur Patienten (SK I–IV)', () => {
    const p = (s: Person['aktuelle_sichtung'], status: Person['status'] = 'betroffen') =>
      ({ aktuelle_sichtung: s, status }) as Person;
    const bild = baueLagebild(
      roh({ personen: [p('sk1'), p('sk4'), p('unverletzt'), p(null, 'vermisst')] }),
      JETZT,
    );
    const nach = (e: string) => bild.kennzahlen.find((k) => k.etikett === e);
    expect(nach('Betroffene')).toMatchObject({ wert: '4', notiz: '2 Patienten', ton: 'neutral' });
    expect(nach('Vermisste')).toMatchObject({ wert: '1', ton: 'alarm' });
  });

  it('die Warnstufe kommt aus der Gebiets-Übersicht — für den Kopf-Hinweis, nicht fürs Band', () => {
    const bild = baueLagebild(
      roh({ gefahren: [{ hoechste_warnstufe: 'mittel' } as Gefahrengebiet] }),
      JETZT,
    );
    expect(bild.hoechsteWarnstufe).toBe('mittel');
    expect(bild.kennzahlen.map((k) => k.wert)).not.toContain('mittel');
  });

  it('Pegel: Leitpegel mit Messung auf Platz 1, Ziel ist die Einstellungssektion', () => {
    const p = {
      id: 1,
      station_uuid: '47174d8f-1b8e-4599-8a59-b580dd55bc87',
      name: 'HANN. MÜNDEN',
      gewaesser: 'WESER',
      reihenfolge: 0,
      // 11:05 UTC in Berliner Sommerzeit geschrieben; JETZT ist 12:00 UTC → 55 min alt.
      messung: { wasserstand_cm: 684, zeitpunkt: '2026-06-11T13:05:00+02:00', trend_cm_pro_h: 9 },
    } as PegelAnzeige;
    const k = baueLagebild(
      roh({ pegel: [p], einsatz: { ...roh().einsatz, lagekennzahlen: ['pegel'] } }),
      JETZT,
      BERLIN,
    ).kennzahlen[0];
    expect(k).toMatchObject({ etikett: 'Pegel', wert: '6,84', einheit: 'm', ton: 'neutral' });
    expect(k.notiz).toBe('WESER · steigend +9 cm/h · Stand 1305');
    expect(k.zielPfad).toBe('/einsaetze/1/einstellungen/pegel');
  });

  it('Pegel: das Ziel kommt als Eingabe — Modulseite, wenn sie frei ist (LFH-633)', () => {
    // Die Seite entscheidet über `istKeyFreigegeben`; ohne Angabe bleibt es die Pflege.
    const mitPegel = { ...roh().einsatz, lagekennzahlen: ['pegel'] } as EinsatzAnzeige;
    const mitModul = baueLagebild(
      roh({ einsatz: mitPegel, pegelZiel: '/einsaetze/1/wetter-pegel' }),
      JETZT,
      BERLIN,
    );
    expect(mitModul.kennzahlen[0].zielPfad).toBe('/einsaetze/1/wetter-pegel');
    const ohneModul = baueLagebild(roh({ einsatz: mitPegel }), JETZT, BERLIN);
    expect(ohneModul.kennzahlen[0].zielPfad).toBe('/einsaetze/1/einstellungen/pegel');
  });

  it('Pegel: ohne festgelegten Pegel gibt es keinen Pegel-Platz (LFH-640 statt LFH-606)', () => {
    const etiketten = baueLagebild(roh(), JETZT, BERLIN).kennzahlen.map((k) => k.etikett);
    expect(etiketten).not.toContain('Pegel');
  });

  it('Führungsstand: Aufträge und Meldungen zählt das Lagebild nicht (LFH-550, Modulzähler)', () => {
    const { fuehrung } = baueLagebild(roh(), JETZT);
    expect(Object.keys(fuehrung).sort()).toEqual([
      'bericht',
      'lagevortragInArbeit',
      'uhsAktiv',
      'uhsGeplant',
      'uhsKraefte',
    ]);
  });

  it('Führungsstand: nur ein freigegebener Lagevortrag gilt, kein Freier Bericht (LLH-2515)', () => {
    const kopf = (p: Partial<LageberichtKopf> & { id: number }): LageberichtKopf =>
      ({
        einsatz_id: 1,
        vorlage: 'lagebericht',
        titel: `Bericht ${p.id}`,
        zeitstand: '2026-06-11 10:00:00',
        erstellt_at: '2026-06-11 10:00:00',
        status: 'freigegeben',
        ...p,
      }) as LageberichtKopf;
    const { fuehrung } = baueLagebild(
      roh({
        lageberichte: [
          kopf({ id: 1, titel: 'Lageüberblick 1000' }),
          // Jünger, aber Schnappschuss aus „In Lagebericht übernehmen“: zählt nicht.
          kopf({
            id: 2,
            vorlage: 'freitext',
            titel: 'Kräfteübersicht 1130',
            zeitstand: '2026-06-11 11:30:00',
            erstellt_at: '2026-06-11 11:30:00',
          }),
          // Jünger, aber Entwurf: gilt nicht, wird nur genannt.
          kopf({
            id: 3,
            status: 'entwurf',
            zeitstand: '2026-06-11 11:45:00',
            erstellt_at: '2026-06-11 11:45:00',
          }),
        ],
      }),
      JETZT,
    );
    expect(fuehrung.bericht).toMatchObject({ id: 1, titel: 'Lageüberblick 1000' });
    expect(fuehrung.lagevortragInArbeit).toBe(true);
  });

  it('Führungsstand: ein Freier Bericht als Entwurf ist kein Lagevortrag in Arbeit', () => {
    const { fuehrung } = baueLagebild(
      roh({
        lageberichte: [
          { id: 9, vorlage: 'freitext', status: 'entwurf', zeitstand: '2026-06-11 11:00:00' },
        ] as LageberichtKopf[],
      }),
      JETZT,
    );
    expect(fuehrung.bericht).toBeNull();
    expect(fuehrung.lagevortragInArbeit).toBe(false);
  });
});

describe('Vermisste seit über 4 h (LFH-613)', () => {
  // Per Etikett, nicht per Index: bei geänderter Reihenfolge träfe ein Index still eine andere
  // Kennzahl.
  const vermisste = (bild: ReturnType<typeof baueLagebild>) =>
    bild.kennzahlen.find((k) => k.etikett === 'Vermisste')!;

  // JETZT = 2026-06-11 12:00:00 UTC.
  const v = (vermisst_seit?: string, status: Person['status'] = 'vermisst') =>
    ({ status, vermisst_seit, aktuelle_sichtung: null }) as Person;

  it('pinnt die Schwelle als Literal (Neuentwurf S3)', () => {
    expect(VERMISST_LANG_MS).toBe(14_400_000);
  });

  it('Spec-Szenario: drei Vermisste, zwei seit über 4 h → „2 seit über 4 h"', () => {
    const personen = [v('2026-06-11 06:00:00'), v('2026-06-11 07:59:59'), v('2026-06-11 10:00:00')];
    expect(langeVermisst(personen, JETZT)).toBe(2);
    const bild = baueLagebild(roh({ personen }), JETZT);
    expect(vermisste(bild)).toMatchObject({ wert: '3', notiz: '2 seit über 4 h', ton: 'alarm' });
  });

  it('zählt genau 4 h NICHT, eine Sekunde darüber schon', () => {
    expect(langeVermisst([v('2026-06-11 08:00:00')], JETZT)).toBe(0);
    expect(langeVermisst([v('2026-06-11 07:59:59')], JETZT)).toBe(1);
  });

  it('zählt nur vermisste Personen mit lesbarem Zeitpunkt', () => {
    expect(
      langeVermisst([v('2026-06-11 01:00:00', 'betroffen'), v(undefined), v('kaputt')], JETZT),
    ).toBe(0);
  });

  it('schreibt die Notiz mit der Zeit fort — dieselben Daten, später gefragt', () => {
    const personen = [v('2026-06-11 09:00:00')];
    expect(vermisste(baueLagebild(roh({ personen }), JETZT)).notiz).toBe('als vermisst erfasst');
    expect(vermisste(baueLagebild(roh({ personen }), JETZT + 60 * 60_000 + 1000)).notiz).toBe(
      '1 seit über 4 h',
    );
  });

  it('vermisstNotiz: ohne Vermisste der Leerwortlaut', () => {
    expect(vermisstNotiz(0, 0)).toBe('keine offenen Fälle');
    expect(vermisstNotiz(2, 0)).toBe('als vermisst erfasst');
  });
});

describe('Kennzahl „Evakuiert" (LFH-607)', () => {
  const mitEvakuierung = { ...roh().einsatz, lagekennzahlen: ['evakuiert'] } as EinsatzAnzeige;
  const ZIEL = '/einsaetze/1/evakuierung';
  // `null` = die Seite gibt kein Ziel (ein explizites `undefined` löste den Vorgabewert aus).
  const zelle = (evakuierung: Rohdaten['evakuierung'], ziel: string | null = ZIEL) =>
    baueLagebild(
      roh({ einsatz: mitEvakuierung, evakuierung, evakuierungZiel: ziel ?? undefined }),
      JETZT,
      BERLIN,
    ).kennzahlen[2];

  it('zwei gemeldete Bezirke: N als Wert, „von M geplant" als Notiz, Ziel Betreuung, kein Ton', () => {
    const k = zelle({
      zustand: 'daten',
      kennzahl: { evakuiert: 1320, geplant: 1850, bezirke: 2, ohneMeldung: 0, geschaetzt: false },
    });
    expect(k).toMatchObject({
      etikett: 'Evakuiert',
      wert: `1${T}320`,
      notiz: `von 1${T}850 geplant`,
      ton: 'neutral',
      zielPfad: ZIEL,
    });
    expect(k.ohneZiel).toBeFalsy();
  });

  it('ohne bestätigtes Modulrecht kein Ziel — auch nicht beim Laden (Sprung ins Leere)', () => {
    // Die Seite gibt das Ziel erst, wenn die Freigaben feststehen (wie `pegelZiel`).
    expect(zelle({ zustand: 'laden' }, null).ohneZiel).toBe(true);
    expect(zelle({ zustand: 'fehler' }, null).ohneZiel).toBe(true);
    expect(zelle({ zustand: 'laden' }, ZIEL)).toMatchObject({ zielPfad: ZIEL });
  });

  it('ein Bezirk ohne Meldung steht in der Notiz, geschätzt trägt ≈', () => {
    expect(
      zelle({
        zustand: 'daten',
        kennzahl: { evakuiert: 600, geplant: 1850, bezirke: 2, ohneMeldung: 1, geschaetzt: true },
      }),
    ).toMatchObject({ wert: '≈ 600', notiz: `von 1${T}850 geplant · 1 ohne Meldung` });
  });

  it('noch keine Meldung: Wert „—", nie 0', () => {
    const k = zelle({
      zustand: 'daten',
      kennzahl: { evakuiert: null, geplant: 640, bezirke: 1, ohneMeldung: 1, geschaetzt: false },
    });
    expect(k.wert).toBe('—');
    expect(k.notiz).toBe('von 640 geplant · 1 ohne Meldung');
  });

  it('Auslöser und Quelle laufen auseinander: „—" mit „keine geplante Evakuierung"', () => {
    expect(zelle({ zustand: 'daten', kennzahl: null })).toMatchObject({
      wert: '—',
      notiz: 'keine geplante Evakuierung',
    });
  });

  it('kein Zugriff auf Betreuung: das Etikett bleibt, ohne Zahl, ohne Ziel, Grund benannt', () => {
    const k = zelle({ zustand: 'kein-zugriff' }, null);
    expect(k).toMatchObject({
      etikett: 'Evakuiert',
      wert: '—',
      notiz: 'Modul Evakuierung nicht freigegeben',
      ton: 'neutral',
      ohneZiel: true,
    });
  });

  it('evakuierungStand: „aus" (Hook bereit, Modul nicht frei) heißt „kein Zugriff"', () => {
    expect(evakuierungStand({ zustand: 'aus' })).toEqual({ zustand: 'kein-zugriff' });
    expect(evakuierungStand({ zustand: 'laden' })).toEqual({ zustand: 'laden' });
    expect(evakuierungStand({ zustand: 'fehler', fehler: new Error('x') })).toEqual({
      zustand: 'fehler',
    });
    expect(evakuierungStand({ zustand: 'daten', kennzahl: null })).toEqual({
      zustand: 'daten',
      kennzahl: null,
    });
  });

  it('evakuierungDatenzustand: laden und fehler reichen durch, alles andere sind Daten', () => {
    expect(evakuierungDatenzustand({ zustand: 'laden' })).toBe('laden');
    expect(evakuierungDatenzustand({ zustand: 'fehler' })).toBe('fehler');
    expect(evakuierungDatenzustand({ zustand: 'kein-zugriff' })).toBe('daten');
    expect(evakuierungDatenzustand({ zustand: 'daten', kennzahl: null })).toBe('daten');
  });
});

describe('Kennzahl „Nachforderungen offen" (LLH-1371)', () => {
  const gewaehlt = { ...roh().einsatz, lagekennzahlen: ['nachforderungen'] } as EinsatzAnzeige;
  const zelle = (nachforderungen: Rohdaten['nachforderungen']) =>
    baueLagebild(roh({ einsatz: gewaehlt, nachforderungen }), JETZT, BERLIN).kennzahlen[2];

  it('Wert und Notiz aus dem Modulzähler: offen, „n unterwegs", kein Ton, Ziel Modulseite', () => {
    const k = zelle({
      zustand: 'daten',
      zahl: { offen: 5, angefordert: 2, zugesagt: 1, unterwegs: 2, ueberfaellig: 0 },
    });
    expect(k).toMatchObject({
      etikett: 'Nachforderungen offen',
      wert: '5',
      notiz: '2 unterwegs',
      ton: 'neutral',
      route: 'nachforderungen',
    });
    expect(k.ohneZiel).toBeFalsy();
  });

  it('gewählt bei null offenen: Wert „0", die Zelle bleibt stehen', () => {
    expect(
      zelle({
        zustand: 'daten',
        zahl: { offen: 0, angefordert: 0, zugesagt: 0, unterwegs: 0, ueberfaellig: 0 },
      }),
    ).toMatchObject({ etikett: 'Nachforderungen offen', wert: '0', notiz: '0 unterwegs' });
  });

  it('ohne Zählerstand (laden, Fehler, gesperrt, keine Angabe) keine Zahl', () => {
    for (const stand of [
      { zustand: 'laden' },
      { zustand: 'fehler' },
      { zustand: 'gesperrt' },
      undefined,
    ] as const) {
      expect(zelle(stand)).toMatchObject({ etikett: 'Nachforderungen offen', wert: '' });
    }
  });
});

describe('Reihe „Sanitätsdienst“ (LLH-1574)', () => {
  const p = (extra: Partial<Person>) =>
    ({
      status: 'betroffen',
      versorgung: 'offen',
      aktuelle_verbleib_art: null,
      aktueller_verbleib_status: null,
      aktuelle_uhs_id: null,
      anlass: null,
      erfasst_at: '2026-06-11 11:30:00',
      storniert_at: null,
      ...extra,
    }) as Person;

  it('ersetzt alle sechs Plätze, gleich welche Auslöser sonst aktiv sind', () => {
    const san = [
      'Kontakte',
      'Letzte Stunde',
      'In Versorgung',
      'Transporte',
      'Einheiten verfügbar',
      'Vermisste',
    ];
    expect(kennzahlReihe(['sanitaetsdienst'])).toEqual(san);
    expect(kennzahlReihe(['pegel', 'evakuiert', 'nachforderungen', 'sanitaetsdienst'])).toEqual(
      san,
    );
    expect(istSanitaetsdienstReihe(kennzahlReihe(['sanitaetsdienst']))).toBe(true);
    expect(istSanitaetsdienstReihe(kennzahlReihe(['nachforderungen']))).toBe(false);
  });

  it('das Umschalten nennt das Banner je Platz', () => {
    expect(reihenWechsel(kennzahlReihe([]), kennzahlReihe(['sanitaetsdienst']))).toBe(
      'Kontakte statt Verbleib offen · Letzte Stunde statt Betroffene · In Versorgung statt ' +
        'Schäden offen · Transporte statt Kräfte · Einheiten verfügbar statt Vermisste · ' +
        'Vermisste statt Einsatzdauer',
    );
  });

  it('Kontakte, letzte Stunde, in Versorgung und Transporte', () => {
    const bild = baueLagebild(
      roh({
        einsatz: { ...roh().einsatz, lagekennzahlen: ['sanitaetsdienst'] },
        personen: [
          // in der letzten Stunde, offen in einer UHS
          p({ anlass: 'verletzung', aktuelle_uhs_id: 3 }),
          // die Stunde davor, entlassen
          p({
            anlass: 'verletzung',
            erfasst_at: '2026-06-11 10:30:00',
            aktuelle_verbleib_art: 'entlassung',
            versorgung: 'abgeschlossen',
          }),
          // früher, Eigentransport unterwegs
          p({
            anlass: 'internistisch',
            erfasst_at: '2026-06-11 08:00:00',
            aktuelle_verbleib_art: 'transport',
            versorgung: 'unterwegs',
          }),
          // Transport nur angemeldet: kein Transport, noch in Versorgung
          p({
            anlass: 'intoxikation',
            erfasst_at: '2026-06-11 09:00:00',
            aktuelle_verbleib_art: 'transport',
            aktueller_verbleib_status: 'angemeldet',
          }),
          // vermisst: kein Kontakt
          p({ status: 'vermisst' }),
        ],
      }),
      JETZT,
      BERLIN,
    );
    const [kontakte, stunde, versorgung, transporte] = bild.kennzahlen;
    expect(kontakte).toMatchObject({ etikett: 'Kontakte', wert: '4', notiz: 'meist Verletzung' });
    expect(stunde).toMatchObject({ wert: '1', notiz: 'Stunde davor: 1' });
    expect(versorgung).toMatchObject({ wert: '3', notiz: '1 in UHS · 1 unterwegs' });
    expect(transporte).toMatchObject({ wert: '1', notiz: '1 unterwegs' });
  });

  it('Kontakte ohne Anlass stehen in der Notiz, ohne Kontakte „noch keine“', () => {
    expect(kontakteNotiz([p({}), p({ anlass: 'allergie' })])).toBe('1 ohne Anlass');
    expect(kontakteNotiz([])).toBe('noch keine');
    expect(kontakteNotiz([p({ status: 'vermisst' })])).toBe('noch keine');
  });

  it('letzte Stunde: genau 60 min zählt zur Stunde davor, Zukünftiges gar nicht', () => {
    expect(
      kontakteLetzteStunde(
        [
          p({ erfasst_at: '2026-06-11 11:00:00' }),
          p({ erfasst_at: '2026-06-11 11:00:01' }),
          p({ erfasst_at: '2026-06-11 12:00:01' }),
        ],
        JETZT,
      ),
    ).toEqual({ letzte: 1, davor: 1 });
  });

  it('in Versorgung zählt nur Angetroffene, nicht Abgeschlossene', () => {
    expect(
      inVersorgung([
        p({}),
        p({ status: 'abgemeldet' }),
        p({ versorgung: 'abgeschlossen', aktuelle_verbleib_art: 'entlassung' }),
      ]),
    ).toEqual({ gesamt: 1, inUhs: 0, unterwegs: 0 });
  });

  it('Einheiten verfügbar: aktive mit Kategorie verfügbar, Achtung erst ohne freie', () => {
    const einheit = (kategorie: string | null, aufgeloest_at: string | null = null) =>
      ({ aufgeloest_at, status: { quelle: 'hand', kategorie, verteilung: [] } }) as never;
    expect(
      einheitenVerfuegbar([
        einheit('verfuegbar'),
        einheit('gebunden'),
        einheit(null),
        einheit('verfuegbar', '2026-06-11 10:00:00'),
      ]),
    ).toEqual({ verfuegbar: 1, aktiv: 3 });

    const reihe = kennzahlReihe(['sanitaetsdienst']);
    const zelle = (einheiten: never[], personen: Person[] = []) =>
      baueLagebild(roh({ einheiten, personen }), JETZT, BERLIN, reihe).kennzahlen[4];
    expect(zelle([einheit('gebunden')])).toMatchObject({
      etikett: 'Einheiten verfügbar',
      wert: '0',
      notiz: 'von 1',
      ton: 'achtung',
      route: 'einheiten',
    });
    expect(zelle([])).toMatchObject({ wert: '0', ton: 'neutral' });
    expect(
      zelle(
        [einheit('verfuegbar')],
        [
          p({ versorgende_einheit_id: 7, versorgende_einheit_name: 'Streife 2' }),
          p({ versorgende_einheit_id: 7, versorgende_einheit_name: 'Streife 2' }),
        ],
      ),
    ).toMatchObject({ wert: '1', notiz: 'von 1 · Streife 2: 2 Kontakte', ton: 'neutral' });
  });
});

describe('Kennzahlen führen auf das Gezählte (LLH-2433)', () => {
  const person = (extra: Partial<Person>) =>
    ({
      status: 'betroffen',
      aktuelle_verbleib_art: null,
      aktuelle_uhs_id: null,
      ...extra,
    }) as Person;
  const einheit = (kategorie: string) =>
    ({ aufgeloest_at: null, status: { quelle: 'hand', kategorie, verteilung: [] } }) as never;
  const zelle = (etikett: string, over: Partial<Rohdaten>, reihe?: readonly KennzahlEtikett[]) =>
    baueLagebild(roh(over), JETZT, BERLIN, reihe).kennzahlen.find((k) => k.etikett === etikett)!;

  it('„Vermisste“ öffnet die Liste auf Vermisste gefiltert', () => {
    expect(zelle('Vermisste', { personen: [person({ status: 'vermisst' })] }).zielPfad).toBe(
      '/einsaetze/1/personen?filter=vermisst&ansicht=zeilen',
    );
  });

  it('„Verbleib offen“ öffnet die Liste auf Personen ohne Verbleib gefiltert', () => {
    expect(zelle('Verbleib offen', { personen: [person({})] }).zielPfad).toBe(
      '/einsaetze/1/personen?ansicht=zeilen&luecken=1&f.verbleib=offen',
    );
  });

  it('„Schäden offen“ öffnet die Schäden in der Sicht „Offen“', () => {
    const schaeden = [{ status: 'offen' }] as Rohdaten['schaeden'];
    expect(zelle('Schäden offen', { schaeden }).zielPfad).toBe('/einsaetze/1/schaeden?sicht=offen');
  });

  it('„Einheiten verfügbar“ öffnet die Kräfteübersicht in der Sicht „Frei“', () => {
    const reihe = kennzahlReihe(['sanitaetsdienst']);
    const frei = zelle('Einheiten verfügbar', { einheiten: [einheit('verfuegbar')] }, reihe);
    expect(frei.zielPfad).toBe('/einsaetze/1/kraefteuebersicht?frage=frei');
    // Ist keine frei, zeigt die Übersicht alle: eine leere Sicht „Frei“ wäre eine Sackgasse.
    const keine = zelle('Einheiten verfügbar', { einheiten: [einheit('gebunden')] }, reihe);
    expect(keine.zielPfad).toBe('/einsaetze/1/kraefteuebersicht');
    // Die Einheiten bleiben der Ausweichweg, wenn die Kräfteübersicht nicht frei ist.
    expect(frei.route).toBe('einheiten');
  });

  it('ohne Gezähltes bleibt das Ziel das Modul selbst', () => {
    const leer = baueLagebild(roh(), JETZT, BERLIN).kennzahlen;
    for (const etikett of ['Vermisste', 'Verbleib offen', 'Schäden offen'])
      expect(leer.find((k) => k.etikett === etikett)!.zielPfad).toBeUndefined();
  });
});
