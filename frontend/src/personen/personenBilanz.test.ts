import { describe, expect, it } from 'vitest';
import type { Person } from '../api/types';
import { bilanzFehler } from '../components/instrument/diagramm/bilanzKern';
import { inVersorgung } from '../pages/lage-dashboard/lagebild';
import {
  anlassbild,
  betroffenenBilanz,
  hatLuecke,
  istAngetroffen,
  kontakteJeEinheit,
  kontakteJeStunde,
  lueckenText,
  lueckenVon,
  offeneFelder,
  ohneAbgeschlossene,
  sichtungsbild,
  transportBilanz,
  versorgungsBilanz,
  verbleibKlasse,
  verbleibZaehlung,
} from './personenBilanz';
import { einsatzKeys } from '../api/queryKeys';
import { lagebildKuerzen } from '../offline/lagebildKuerzung';

/** Die Zählungen der Seitenleiste — ohne Rendern, gegen handgezählte Literale. */

const basis: Person = {
  id: 1,
  einsatz_id: 1,
  registrier_nr: 1,
  status: 'betroffen',
  name: 'Mustermann',
  vorname: 'Max',
  geschlecht: 'maennlich',
  geburtsdatum: null,
  alter_geschaetzt: 40,
  herkunft_adresse: null,
  antreff_ort: 'Brücke',
  aktueller_verbleib: 'Transport → KH Mitte',
  aktuelle_verbleib_art: 'transport',
  aktuelles_verbleib_ziel: 'KH Mitte',
  aktueller_verbleib_status: 'abtransportiert',
  melder_kontakt: null,
  notiz: null,
  erfasst_at: '2026-05-27 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-27 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  versorgung: 'offen',
};
let n = 1;
const p = (extra: Partial<Person>): Person => ({ ...basis, id: ++n, registrier_nr: n, ...extra });

describe('Lücken', () => {
  it('kennt nur angetroffene Personen als lückenfähig', () => {
    expect(
      ['erfasst', 'betroffen', 'verstorben'].map((s) =>
        istAngetroffen({ status: s as Person['status'] }),
      ),
    ).toEqual([true, true, true]);
    expect(istAngetroffen({ status: 'vermisst' })).toBe(false);
    expect(istAngetroffen({ status: 'abgemeldet' })).toBe(false);
  });

  it('meldet fehlenden Verbleib und fehlenden Fundort getrennt', () => {
    expect(lueckenVon(p({ aktuelle_verbleib_art: undefined }))).toEqual({
      verbleib: true,
      fundort: false,
    });
    expect(lueckenVon(p({ antreff_ort: '  ' }))).toEqual({ verbleib: false, fundort: true });
  });

  it('liest den Verbleib aus der Art, nicht aus der Kurzform (LFH-613)', () => {
    // Eine Kurzform ohne Art schließt die Lücke NICHT mehr — sie wird nicht zurückgeparst.
    expect(
      lueckenVon(p({ aktuelle_verbleib_art: undefined, aktueller_verbleib: 'Transport' })).verbleib,
    ).toBe(true);
    expect(
      lueckenVon(p({ aktuelle_verbleib_art: 'notunterkunft', aktueller_verbleib: null })).verbleib,
    ).toBe(false);
  });

  it('schließt die Fundort-Lücke mit Freitext ODER Koordinate (LFH-613)', () => {
    const ohne = { antreff_ort: null, antreff_lat: undefined, antreff_lon: undefined };
    expect(lueckenVon(p(ohne)).fundort).toBe(true);
    expect(lueckenVon(p({ ...ohne, antreff_lat: 52.2691, antreff_lon: 9.1342 })).fundort).toBe(
      false,
    );
    expect(lueckenVon(p({ ...ohne, antreff_ort: 'Brücke' })).fundort).toBe(false);
    // Ein halbes Paar ist kein Fundort (dieselbe Regel wie Anzeige und Bearbeiten).
    expect(lueckenVon(p({ ...ohne, antreff_lat: 52.2691 })).fundort).toBe(true);
  });

  it('führt einen ohne Netz nicht geladenen Fundort NICHT als Lücke (LFH-1095)', () => {
    const voll = p({ antreff_ort: null, aktuelle_verbleib_art: undefined });
    expect(lueckenVon(voll)).toEqual({ verbleib: true, fundort: true });
    const [gekuerzt] = lagebildKuerzen({
      queryKey: [...einsatzKeys.personen(1)],
      state: { data: [voll] },
    }).state.data as Person[];
    // Der Fundort ist unbekannt, nicht leer; der Verbleib liegt vor und bleibt eine Lücke.
    expect(lueckenVon(gekuerzt)).toEqual({ verbleib: true, fundort: false });
  });

  it('zählt eine Person in einer UHS nicht als „Verbleib offen"', () => {
    expect(lueckenVon(p({ aktuelle_verbleib_art: undefined, aktuelle_uhs_id: 7 })).verbleib).toBe(
      false,
    );
  });

  it('führt eine vermisste Person ohne Fundort und Verbleib NICHT als Lücke', () => {
    const vermisst = p({ status: 'vermisst', antreff_ort: null, aktuelle_verbleib_art: undefined });
    expect(hatLuecke(vermisst)).toBe(false);
  });

  it('schreibt den zweiten Kanal aus', () => {
    expect(lueckenText({ verbleib: true, fundort: true })).toBe('Verbleib, Fundort offen');
    expect(lueckenText({ verbleib: false, fundort: true })).toBe('Fundort offen');
    expect(lueckenText({ verbleib: false, fundort: false })).toBeNull();
  });
});

describe('offeneFelder', () => {
  it('zählt je Feld und je Datensatz', () => {
    const alle = [
      p({}),
      p({ aktuelle_verbleib_art: undefined }),
      p({ aktuelle_verbleib_art: undefined, antreff_ort: null }),
      p({ antreff_ort: null }),
      p({ status: 'vermisst', aktuelle_verbleib_art: undefined, antreff_ort: null }),
    ];
    expect(offeneFelder(alle)).toEqual({
      ohneVerbleib: 2,
      ohneFundort: 2,
      fundortNichtGeladen: 0,
      datensaetze: 3,
    });
  });

  it('zählt ohne Netz nicht geladene Fundorte getrennt, nicht als offen (LFH-1095)', () => {
    const alle = lagebildKuerzen({
      queryKey: [...einsatzKeys.personen(1)],
      state: {
        data: [
          p({ antreff_ort: null }),
          p({ aktuelle_verbleib_art: undefined }),
          p({ status: 'vermisst', antreff_ort: null }),
        ],
      },
    }).state.data as Person[];
    expect(offeneFelder(alle)).toEqual({
      ohneVerbleib: 1,
      ohneFundort: 0,
      fundortNichtGeladen: 2,
      datensaetze: 1,
    });
  });
});

describe('verbleibKlasse / verbleibZaehlung', () => {
  it('leitet die Klasse aus der Art, dann UHS, sonst offen ab', () => {
    const o = { versorgung: 'offen' } as const;
    expect(verbleibKlasse({ ...o, aktuelle_verbleib_art: 'entlassung', aktuelle_uhs_id: 7 })).toBe(
      'entlassung',
    );
    expect(verbleibKlasse({ ...o, aktuelle_verbleib_art: null, aktuelle_uhs_id: 7 })).toBe('uhs');
    expect(verbleibKlasse({ ...o, aktuelle_uhs_id: null })).toBe('offen');
    expect(
      verbleibKlasse({
        aktuelle_verbleib_art: 'transport',
        aktuelle_uhs_id: null,
        versorgung: 'unterwegs',
      }),
    ).toBe('unterwegs');
  });

  it('zählt nach Art — das Spec-Szenario „Zählung nach Art" (LFH-613)', () => {
    const ohneVerbleib = { aktuelle_verbleib_art: undefined, aktueller_verbleib: null };
    const alle = [
      p({ aktuelle_verbleib_art: 'transport' }),
      p({ aktuelle_verbleib_art: 'transport', aktueller_verbleib_status: 'angemeldet' }),
      p({ aktuelle_verbleib_art: 'notunterkunft', aktuelles_verbleib_ziel: 'Turnhalle Ost' }),
      p({ ...ohneVerbleib, aktuelle_uhs_id: 7 }),
      p(ohneVerbleib),
    ];
    const namen: Record<number, string> = { 7: 'Weserstadion' };
    expect(verbleibZaehlung(alle, (id) => namen[id])).toEqual([
      { schluessel: 'transport', label: 'Transport', wert: 2, offen: false },
      { schluessel: 'notunterkunft', label: 'Notunterkunft', wert: 1, offen: false },
      { schluessel: 'uhs:7', label: 'Weserstadion', wert: 1, offen: false },
      { schluessel: 'offen', label: 'offen', wert: 1, offen: true },
    ]);
  });

  it('zählt je Art und je UHS, „offen" zuletzt und immer', () => {
    const ohneVerbleib = { aktuelle_verbleib_art: undefined, aktueller_verbleib: null };
    const alle = [
      p({}),
      p({ aktuelle_verbleib_art: 'transport', aktueller_verbleib: 'Transport' }),
      p({ aktuelle_verbleib_art: 'vor_ort', aktueller_verbleib: 'vor Ort' }),
      p({ ...ohneVerbleib, aktuelle_uhs_id: 7 }),
      p({ ...ohneVerbleib, aktuelle_uhs_id: 7 }),
      p({ ...ohneVerbleib, aktuelle_uhs_id: 9 }),
      // Vermisst zählt nicht mit — auch nicht als „offen".
      p({ status: 'vermisst', ...ohneVerbleib }),
    ];
    const namen: Record<number, string> = { 7: 'Weserstadion' };
    expect(verbleibZaehlung(alle, (id) => namen[id])).toEqual([
      { schluessel: 'transport', label: 'Transport', wert: 2, offen: false },
      { schluessel: 'uhs:7', label: 'Weserstadion', wert: 2, offen: false },
      { schluessel: 'vor_ort', label: 'vor Ort', wert: 1, offen: false },
      { schluessel: 'uhs:9', label: 'Unfallhilfsstelle', wert: 1, offen: false },
      { schluessel: 'offen', label: 'offen', wert: 0, offen: true },
    ]);
  });

  it('trennt Unterwegs vom Transport — das Spec-Szenario „Zählung nach Art" (LLH-1332)', () => {
    const ohneVerbleib = { aktuelle_verbleib_art: undefined, aktueller_verbleib: null };
    const fremd = {
      aktuelle_verbleib_art: 'transport' as const,
      versorgung: 'abgeschlossen' as const,
    };
    const alle = [
      p(fremd),
      p(fremd),
      p({ aktuelle_verbleib_art: 'transport', versorgung: 'unterwegs' }),
      p({ aktuelle_verbleib_art: 'notunterkunft', versorgung: 'abgeschlossen' }),
      p({ ...ohneVerbleib, aktuelle_uhs_id: 7 }),
      p(ohneVerbleib),
    ];
    const namen: Record<number, string> = { 7: 'Weserstadion' };
    expect(verbleibZaehlung(alle, (id) => namen[id])).toEqual([
      { schluessel: 'transport', label: 'Transport', wert: 2, offen: false },
      { schluessel: 'unterwegs', label: 'Unterwegs', wert: 1, offen: false },
      { schluessel: 'notunterkunft', label: 'Notunterkunft', wert: 1, offen: false },
      { schluessel: 'uhs:7', label: 'Weserstadion', wert: 1, offen: false },
      { schluessel: 'offen', label: 'offen', wert: 1, offen: true },
    ]);
  });

  it('zählt eine Kurzform ohne Art NICHT still als Art', () => {
    const alle = [p({ aktuelle_verbleib_art: undefined, aktueller_verbleib: 'Transport' })];
    expect(verbleibZaehlung(alle, () => undefined)).toEqual([
      { schluessel: 'offen', label: 'offen', wert: 1, offen: true },
    ]);
  });
});

describe('transportBilanz', () => {
  it('zählt das Spec-Szenario „Transportiert / offen" als 2 / 2', () => {
    const ohneVerbleib = { aktuelle_verbleib_art: undefined, aktueller_verbleib: null };
    const alle = [
      p({ aktuelle_verbleib_art: 'transport', aktueller_verbleib_status: 'abtransportiert' }),
      p({ aktuelle_verbleib_art: 'transport', aktueller_verbleib_status: undefined }),
      p({ aktuelle_verbleib_art: 'transport', aktueller_verbleib_status: 'angemeldet' }),
      p(ohneVerbleib),
      p(ohneVerbleib),
    ];
    expect(transportBilanz(alle)).toEqual({ transportiert: 2, offen: 2 });
  });

  it('zählt nur angetroffene Personen; UHS und andere Arten sind weder noch', () => {
    const ohneVerbleib = { aktuelle_verbleib_art: undefined, aktueller_verbleib: null };
    const alle = [
      p({ status: 'vermisst', ...ohneVerbleib }),
      p({ status: 'abgemeldet', aktuelle_verbleib_art: 'transport' }),
      p({ ...ohneVerbleib, aktuelle_uhs_id: 7 }),
      p({ aktuelle_verbleib_art: 'notunterkunft' }),
    ];
    expect(transportBilanz(alle)).toEqual({ transportiert: 0, offen: 0 });
  });
});

describe('versorgungsBilanz', () => {
  it('zählt das Spec-Szenario „Unterwegs / offen / abgeschlossen“ als 1 / 2 / 3', () => {
    const ohneVerbleib = { aktuelle_verbleib_art: undefined, aktueller_verbleib: null };
    const fremd = {
      aktuelle_verbleib_art: 'transport' as const,
      versorgung: 'abgeschlossen' as const,
    };
    const alle = [
      p({ aktuelle_verbleib_art: 'transport', versorgung: 'unterwegs' }),
      p(ohneVerbleib),
      p(ohneVerbleib),
      p(fremd),
      p(fremd),
      p(fremd),
      // Vermisst zählt in keinem Posten.
      p({ status: 'vermisst', ...ohneVerbleib }),
    ];
    expect(versorgungsBilanz(alle)).toEqual({ unterwegs: 1, offen: 2, abgeschlossen: 3 });
  });

  it('ohneAbgeschlossene lässt offen und unterwegs stehen', () => {
    const alle = [
      p({ versorgung: 'offen' }),
      p({ versorgung: 'unterwegs' }),
      p({ versorgung: 'abgeschlossen' }),
    ];
    expect(ohneAbgeschlossene(alle).map((x) => x.versorgung)).toEqual(['offen', 'unterwegs']);
  });
});

describe('sichtungsbild', () => {
  it('zählt eine unbekannte Sichtung unter „ohne“, statt sie zu verlieren (LLH-1998)', () => {
    const bild = sichtungsbild([
      { aktuelle_sichtung: 'sk1' },
      { aktuelle_sichtung: 'xyz' as never },
    ]);
    expect(bild).toEqual({
      gesamt: 2,
      je: { sk1: 1, sk2: 0, sk3: 0, sk4: 0, tot: 0, unverletzt: 0, ohne: 1 },
    });
  });

  it('zählt alle Personen je Sichtung, Ungesichtete unter „ohne"', () => {
    const bild = sichtungsbild([
      { aktuelle_sichtung: 'sk1' },
      { aktuelle_sichtung: 'sk3' },
      { aktuelle_sichtung: 'sk3' },
      { aktuelle_sichtung: 'tot' },
      { aktuelle_sichtung: 'unverletzt' },
      { aktuelle_sichtung: null },
      {},
    ]);
    expect(bild).toEqual({
      gesamt: 7,
      je: { sk1: 1, sk2: 0, sk3: 2, sk4: 0, tot: 1, unverletzt: 1, ohne: 2 },
    });
  });
});

describe('kontakteJeEinheit (LLH-1567, design.md D8)', () => {
  const mit = (id: number | null, extra: Partial<Person> = {}): Person => ({
    ...basis,
    versorgende_einheit_id: id,
    versorgende_einheit_name: id == null ? null : `Streife ${id}`,
    versorgende_einheit_abschnitt_name: id === 1 ? 'Bühne' : null,
    ...extra,
  });

  it('zählt je Einheit, ohne Stornierte, mit Abgeschlossenen, absteigend nach Zahl', () => {
    expect(
      kontakteJeEinheit([
        mit(2),
        mit(1),
        mit(1, { versorgung: 'abgeschlossen' }),
        mit(1, { storniert_at: '2026-05-27 10:00:00' }),
        mit(null),
      ]),
    ).toEqual([
      { einheitId: 1, name: 'Streife 1', abschnitt: 'Bühne', wert: 2 },
      { einheitId: 2, name: 'Streife 2', abschnitt: null, wert: 1 },
    ]);
  });

  it('ordnet bei gleicher Zahl nach Name und ist ohne Einheit leer', () => {
    expect(kontakteJeEinheit([mit(3), mit(2)]).map((k) => k.einheitId)).toEqual([2, 3]);
    expect(kontakteJeEinheit([mit(null)])).toEqual([]);
  });
});

describe('anlassbild (LLH-1566)', () => {
  it('zählt je Anlass, „ohne“ für Personen ohne Anlass, Vermisste nicht, Abgeschlossene mit', () => {
    const bild = anlassbild([
      p({ anlass: 'intoxikation' }),
      p({ anlass: 'intoxikation', versorgung: 'abgeschlossen' }),
      p({ anlass: 'verletzung' }),
      p({}),
      p({ status: 'vermisst', anlass: 'psychisch' }),
    ]);
    expect(bild.gesamt).toBe(4);
    expect(bild.je).toEqual({
      verletzung: 1,
      internistisch: 0,
      neurologisch: 0,
      intoxikation: 2,
      hitze_kaelte: 0,
      allergie: 0,
      psychisch: 0,
      sonstiges: 0,
      ohne: 1,
    });
  });
});

describe('kontakteJeStunde (LLH-1575)', () => {
  const berlin = { zeitzone: 'Europe/Berlin' };

  it('zählt je Stunde der Zone, füllt Stunden ohne Kontakt mit 0, Vermisste zählen nicht', () => {
    // 18:10 und 18:59 Berliner Sommerzeit = 16:10/16:59 UTC; 20:30 = 18:30 UTC.
    const reihe = kontakteJeStunde(
      [
        p({ erfasst_at: '2026-06-12 16:10:00', anlass: 'verletzung' }),
        p({ erfasst_at: '2026-06-12 16:59:59' }),
        p({ erfasst_at: '2026-06-12 18:30:00', anlass: 'verletzung' }),
        p({ erfasst_at: '2026-06-12 17:30:00', status: 'vermisst' }),
      ],
      berlin,
    );
    expect(reihe.map((s) => [s.beginn, s.wert])).toEqual([
      ['2026-06-12 16:00:00', 2],
      ['2026-06-12 17:00:00', 0],
      ['2026-06-12 18:00:00', 1],
    ]);
    expect(reihe[0].je.verletzung).toBe(1);
    expect(reihe[0].je.ohne).toBe(1);
  });

  it('stellt die Stunde in der Zone der Konventionen, nicht in UTC', () => {
    // 05:45 UTC ist in Kolkata (UTC+5:30) 11:15, die Stunde beginnt dort 11:00 = 05:30 UTC.
    const reihe = kontakteJeStunde([p({ erfasst_at: '2026-06-12 05:45:00' })], {
      zeitzone: 'Asia/Kolkata',
    });
    expect(reihe).toHaveLength(1);
    expect(reihe[0].beginn).toBe('2026-06-12 05:30:00');
  });

  it('zählt in der Nacht der Zeitumstellung beide Stunden 02 Uhr getrennt', () => {
    // 25.10.2026: 02:30 MESZ = 00:30 UTC, 02:30 MEZ = 01:30 UTC.
    const reihe = kontakteJeStunde(
      [p({ erfasst_at: '2026-10-25 00:30:00' }), p({ erfasst_at: '2026-10-25 01:30:00' })],
      berlin,
    );
    expect(reihe.map((s) => [s.beginn, s.wert])).toEqual([
      ['2026-10-25 00:00:00', 1],
      ['2026-10-25 01:00:00', 1],
    ]);
  });

  it('liefert ohne Kontakt eine leere Liste', () => {
    expect(kontakteJeStunde([p({ status: 'vermisst' })], berlin)).toEqual([]);
  });
});

// ── Bilanz-Wasserfall (LLH-2361) ───────────────────────────────────────────────────────

describe('betroffenenBilanz', () => {
  const STATUS = ['erfasst', 'betroffen', 'verstorben', 'vermisst', 'abgemeldet'] as const;
  const VERSORGUNG = ['offen', 'unterwegs', 'abgeschlossen'] as const;
  const ARTEN = [
    null,
    'transport',
    'entlassung',
    'vor_ort',
    'verstorben',
    'notunterkunft',
  ] as const;
  const UHS = [null, 7] as const;
  // Jede Kombination, auch solche, die der Server nicht liefert: die Bilanz geht trotzdem auf.
  const alle: Person[] = STATUS.flatMap((status) =>
    VERSORGUNG.flatMap((versorgung) =>
      ARTEN.flatMap((aktuelle_verbleib_art) =>
        UHS.map((aktuelle_uhs_id) => ({
          ...basis,
          status,
          versorgung,
          aktuelle_verbleib_art,
          aktuelle_uhs_id,
        })),
      ),
    ),
  );

  it('endet genau auf der Kachel „In Versorgung“, mit derselben Aufteilung', () => {
    const b = betroffenenBilanz(alle);
    const kachel = inVersorgung(alle);
    const ende = b.schritte[b.schritte.length - 1];
    expect(ende).toMatchObject({ art: 'ende', wort: 'in Versorgung', wert: kachel.gesamt });
    expect(ende.teile).toEqual([
      { schluessel: 'teil0', wort: 'in UHS', wert: kachel.inUhs },
      { schluessel: 'teil1', wort: 'unterwegs', wert: kachel.unterwegs },
      {
        schluessel: 'teil2',
        wort: 'übrige',
        wert: kachel.gesamt - kachel.inUhs - kachel.unterwegs,
      },
    ]);
    expect(bilanzFehler(b.schritte)).toBeNull();
  });

  it('zählt Abgänge nach Verbleib-Art; Vermisste und Abgemeldete stehen außerhalb', () => {
    const p = (
      status: Person['status'],
      versorgung: Person['versorgung'],
      art: Person['aktuelle_verbleib_art'],
    ) =>
      ({
        ...basis,
        status,
        versorgung,
        aktuelle_verbleib_art: art,
        aktuelle_uhs_id: null,
      }) as Person;
    const b = betroffenenBilanz([
      p('betroffen', 'abgeschlossen', 'entlassung'),
      p('betroffen', 'abgeschlossen', 'entlassung'),
      p('betroffen', 'abgeschlossen', 'transport'),
      p('betroffen', 'unterwegs', 'transport'),
      p('verstorben', 'abgeschlossen', 'verstorben'),
      p('erfasst', 'offen', null),
      p('vermisst', 'offen', null),
      p('abgemeldet', 'abgeschlossen', 'entlassung'),
    ]);
    expect(b.schritte.map((s) => [s.wort, s.wert])).toEqual([
      ['erfasst', 6],
      ['entlassen', 2],
      ['übergeben', 1],
      ['Notunterkunft', 0],
      ['verstorben', 1],
      ['in Versorgung', 2],
    ]);
    expect(b.ausserhalb).toEqual({ vermisst: 1, abgemeldet: 1 });
  });

  it('„sonst abgeschlossen“ erscheint nur, wenn es vorkommt', () => {
    const b = betroffenenBilanz([
      {
        ...basis,
        status: 'betroffen',
        versorgung: 'abgeschlossen',
        aktuelle_verbleib_art: 'vor_ort',
      },
    ]);
    expect(b.schritte.map((s) => s.wort)).toContain('sonst abgeschlossen');
    expect(bilanzFehler(b.schritte)).toBeNull();
  });
});
