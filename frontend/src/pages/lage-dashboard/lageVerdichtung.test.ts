import { describe, expect, it } from 'vitest';
import type {
  GefahrBewertung,
  Gefahrengebiet,
  LageberichtAnzeige,
  Person,
  Schaden,
  Tier,
  Uhs,
  Warnstufe,
} from '../../api/types';
import {
  neuesterLagebericht,
  verdichteGefahrengebiete,
  verdichtePersonen,
} from './lageVerdichtung';
import {
  verdichteSchaeden,
  verdichteTiere,
  verdichteUhs,
  countsKraefteAnUhs,
} from './lageVerdichtung';
import { beurteilungHinweis, sichtungsZeilen, verdichteGefahrenmatrix } from './lageVerdichtung';
import { sichtungsbild } from '../../personen/personenBilanz';

function person(p: Partial<Person>): Person {
  return {
    id: 1,
    einsatz_id: 1,
    registrier_nr: 1,
    status: 'erfasst',
    name: null,
    vorname: null,
    geschlecht: null,
    geburtsdatum: null,
    alter_geschaetzt: null,
    herkunft_adresse: null,
    antreff_ort: null,
    melder_kontakt: null,
    notiz: null,
    erfasst_at: '2026-06-08 10:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-06-08 10:00:00',
    geaendert_von: 1,
    storniert_at: null,
    versorgung: 'offen',
    aktuelle_sichtung: null,
    aktuelle_sichtung_at: null,
    aktueller_verbleib: null,
    aktuelle_uhs_id: null,
    aktueller_platz_id: null,
    ...p,
  };
}

describe('verdichtePersonen', () => {
  it('leere Liste → alles 0', () => {
    const v = verdichtePersonen([]);
    expect(v.gesamt).toBe(0);
    expect(v.patienten).toBe(0);
    expect(v.vermisst).toBe(0);
    expect(v.sk).toEqual({ sk1: 0, sk2: 0, sk3: 0, sk4: 0, tot: 0, unverletzt: 0, ohne: 0 });
    expect(v.status).toEqual({
      erfasst: 0,
      vermisst: 0,
      betroffen: 0,
      verstorben: 0,
      abgemeldet: 0,
    });
  });

  it('zählt SK-Verteilung und Patienten (nur SK I–IV)', () => {
    const v = verdichtePersonen([
      person({ aktuelle_sichtung: 'sk1' }),
      person({ aktuelle_sichtung: 'sk1' }),
      person({ aktuelle_sichtung: 'sk3' }),
      person({ aktuelle_sichtung: 'tot' }),
      person({ aktuelle_sichtung: 'unverletzt' }),
      person({ aktuelle_sichtung: null }),
    ]);
    expect(v.sk.sk1).toBe(2);
    expect(v.sk.sk3).toBe(1);
    expect(v.sk.tot).toBe(1);
    expect(v.sk.unverletzt).toBe(1);
    expect(v.sk.ohne).toBe(1);
    expect(v.patienten).toBe(3);
    expect(v.gesamt).toBe(6);
  });

  it('lässt Abgeschlossene aus Patienten und SK-Verteilung, zählt sie gesondert (LLH-1332)', () => {
    const v = verdichtePersonen([
      person({ aktuelle_sichtung: 'sk2' }),
      person({ aktuelle_sichtung: 'sk2', versorgung: 'unterwegs' }),
      person({ aktuelle_sichtung: 'sk2', versorgung: 'abgeschlossen' }),
      person({ aktuelle_sichtung: 'tot', versorgung: 'abgeschlossen' }),
    ]);
    expect(v.sk.sk2).toBe(2);
    expect(v.sk.tot).toBe(0);
    expect(v.patienten).toBe(2);
    expect(v.abgeschlossen).toBe(2);
    expect(v.gesamt).toBe(4);
  });

  it('dieselbe SK-Verteilung wie die Seitenleiste der Betroffenen (LFH-550)', () => {
    const liste = [
      person({ aktuelle_sichtung: 'sk2' }),
      person({ aktuelle_sichtung: 'sk4' }),
      person({ aktuelle_sichtung: 'sk4' }),
      person({ aktuelle_sichtung: null, status: 'vermisst' }),
      person({ aktuelle_sichtung: 'tot' }),
    ];
    expect(verdichtePersonen(liste).sk).toEqual(sichtungsbild(liste).je);
  });

  it('zählt Status-Verteilung und Vermisste', () => {
    const v = verdichtePersonen([
      person({ status: 'vermisst' }),
      person({ status: 'vermisst' }),
      person({ status: 'betroffen' }),
      person({ status: 'verstorben' }),
    ]);
    expect(v.status.vermisst).toBe(2);
    expect(v.status.betroffen).toBe(1);
    expect(v.status.verstorben).toBe(1);
    expect(v.vermisst).toBe(2);
  });
});

function gebiet(hoechste_warnstufe: Warnstufe): Gefahrengebiet {
  return {
    id: 1,
    einsatz_id: 1,
    label: null,
    zonen_ids: [],
    hoechste_warnstufe,
    gefahrentypen: [],
  };
}

describe('verdichteGefahrengebiete', () => {
  it('leere Liste → keine / 0', () => {
    expect(verdichteGefahrengebiete([])).toEqual({ hoechste: 'keine', anzahlAktiv: 0 });
  });
  it('liefert höchste Warnstufe per Severity-Rang und zählt aktive Gebiete', () => {
    const v = verdichteGefahrengebiete([gebiet('keine'), gebiet('mittel'), gebiet('hoch')]);
    expect(v.hoechste).toBe('hoch');
    expect(v.anzahlAktiv).toBe(2);
  });
  it('akut schlägt hoch (ordinales Maximum, nicht lexikalisch)', () => {
    expect(verdichteGefahrengebiete([gebiet('hoch'), gebiet('akut')]).hoechste).toBe('akut');
  });
  it('nur keine → keine / 0', () => {
    expect(verdichteGefahrengebiete([gebiet('keine'), gebiet('keine')])).toEqual({
      hoechste: 'keine',
      anzahlAktiv: 0,
    });
  });
});

function bericht(p: Partial<LageberichtAnzeige>): LageberichtAnzeige {
  return {
    id: 1,
    einsatz_id: 1,
    vorlage: 'freitext',
    verteiler: [],
    titel: 'Bericht',
    zeitstand: '2026-06-08 10:00:00',
    status: 'entwurf',
    abschnitte: [],
    version: 1,
    vorgaenger_id: null,
    ersteller_id: 1,
    ersteller_name: 'Müller',
    erstellt_at: '2026-06-08 10:00:00',
    aktualisiert_at: '2026-06-08 10:00:00',
    freigegeben_von_id: null,
    freigegeben_von_name: null,
    freigegeben_at: null,
    etb_eintrag_id: null,
    ...p,
  };
}

describe('neuesterLagebericht', () => {
  it('leere Liste → null', () => {
    expect(neuesterLagebericht([])).toBeNull();
  });
  it('liefert den Bericht mit dem jüngsten erstellt_at', () => {
    const a = bericht({ id: 1, erstellt_at: '2026-06-08 10:00:00' });
    const b = bericht({ id: 2, erstellt_at: '2026-06-08 14:30:00' });
    const c = bericht({ id: 3, erstellt_at: '2026-06-08 12:00:00' });
    expect(neuesterLagebericht([a, b, c])?.id).toBe(2);
  });
});

describe('einfache Status-Zählungen', () => {
  it('verdichteTiere zählt nach Status', () => {
    const t = (status: Tier['status']): Tier => ({
      id: 1,
      einsatz_id: 1,
      registrier_nr: 1,
      status,
      spezies: 'hund',
      rasse_beschreibung: null,
      rufname: null,
      geschlecht: null,
      alter_geschaetzt: null,
      farbe_beschreibung: null,
      kennzeichnung: null,
      groesse_gewicht: null,
      halter_person_id: null,
      halter_kontakt: null,
      antreff_ort: null,
      notiz: null,
      abschluss_grund: null,
      abschluss_ziel: null,
      erfasst_at: '2026-06-08 10:00:00',
      erfasst_von: 1,
      geaendert_at: '2026-06-08 10:00:00',
      geaendert_von: 1,
      storniert_at: null,
      halter_registrier_nr: null,
      halter_storniert_at: null,
    });
    expect(verdichteTiere([])).toEqual({ aktiv: 0, vermisst: 0, abgeschlossen: 0, gesamt: 0 });
    expect(verdichteTiere([t('aktiv'), t('aktiv'), t('vermisst')])).toEqual({
      aktiv: 2,
      vermisst: 1,
      abgeschlossen: 0,
      gesamt: 3,
    });
  });

  it('countsKraefteAnUhs: nur aktive UHS tragen Kräfte an UHS (LLH-1744)', () => {
    expect(countsKraefteAnUhs('aktiv')).toBe(true);
    expect(countsKraefteAnUhs('geplant')).toBe(false);
    expect(countsKraefteAnUhs('aufgeloest')).toBe(false);
  });

  it('verdichteUhs zählt nach Status, Kräfte nur an aktiven UHS', () => {
    const u = (status: Uhs['status'], mannschaft = 0): Uhs => ({
      id: 1,
      einsatz_id: 1,
      abschnitt_id: null,
      typ: 'behandlungsplatz',
      bezeichnung: 'BHP',
      standort: null,
      notiz: null,
      lat: null,
      lon: null,
      status,
      erfasst_at: '2026-06-08 10:00:00',
      erfasst_von: 1,
      geaendert_at: '2026-06-08 10:00:00',
      geaendert_von: 1,
      storniert_at: null,
      staerke: { fuehrer: 1, unterfuehrer: 0, mannschaft },
    });
    expect(verdichteUhs([])).toEqual({
      geplant: 0,
      aktiv: 0,
      aufgeloest: 0,
      gesamt: 0,
      kraefteAktiv: 0,
    });
    expect(verdichteUhs([u('aktiv', 2), u('aktiv'), u('geplant', 5)])).toEqual({
      geplant: 1,
      aktiv: 2,
      aufgeloest: 0,
      gesamt: 3,
      kraefteAktiv: 4,
    });
  });

  it('verdichteSchaeden zählt nach Status', () => {
    const s = (status: Schaden['status']): Schaden => ({
      id: 1,
      einsatz_id: 1,
      registrier_nr: 1,
      status,
      typ: 'sachschaden',
      ausmass: 'mittel',
      ort: 'X',
      lat: null,
      lon: null,
      beschreibung: '',
      geschaedigt_person_id: null,
      geschaedigt_personal_id: null,
      geschaedigt_organisation_id: null,
      geschaedigt_kontakt: null,
      uebergeben_an: null,
      uebergeben_at: null,
      abschluss_grund: null,
      abschluss_at: null,
      erfasst_at: '2026-06-08 10:00:00',
      erfasst_von: 1,
      geaendert_at: '2026-06-08 10:00:00',
      geaendert_von: 1,
      storniert_at: null,
      storniert_von: null,
      geschaedigt_registrier_nr: null,
      geschaedigt_storniert_at: null,
      geschaedigt_personal_name: null,
      geschaedigt_organisation_name: null,
    });
    expect(verdichteSchaeden([])).toEqual({ offen: 0, uebergeben: 0, abgeschlossen: 0, gesamt: 0 });
    expect(verdichteSchaeden([s('offen'), s('offen'), s('abgeschlossen')])).toEqual({
      offen: 2,
      uebergeben: 0,
      abgeschlossen: 1,
      gesamt: 3,
    });
  });
});

describe('verdichteGefahrenmatrix', () => {
  const b = (
    gefahrentyp: GefahrBewertung['gefahrentyp'],
    warnstufe: Warnstufe,
    gebiet = 1,
  ): GefahrBewertung =>
    ({
      gefahrentyp,
      warnstufe,
      gefahrengebiet_id: gebiet,
      schutzobjekt: 'menschen',
    }) as GefahrBewertung;

  it('leere Matrix → keine Zeilen', () => {
    expect(verdichteGefahrenmatrix([])).toEqual({ zeilen: [] });
  });

  it('nimmt je Typ die höchste Stufe über Gebiete und Schutzobjekte (ordinal, nicht lexikalisch)', () => {
    const { zeilen } = verdichteGefahrenmatrix([
      b('brand', 'hoch', 1),
      b('brand', 'akut', 2),
      b('brand', 'mittel', 2),
      b('ertrinken', 'niedrig', 1),
      b('ertrinken', 'mittel', 2),
    ]);
    expect(zeilen).toEqual([
      { typ: 'brand', label: 'Brand', stufe: 'akut', mitErlaeuterung: false },
      { typ: 'ertrinken', label: 'Ertrinken', stufe: 'mittel', mitErlaeuterung: false },
    ]);
  });

  it('ordnet alphabetisch wie die Matrix, nicht nach Katalog, Eingang oder Stufe (LLH-1102)', () => {
    const { zeilen } = verdichteGefahrenmatrix([
      b('explosion', 'akut'),
      b('absturz', 'niedrig'),
      b('atemgifte', 'hoch'),
      b('ertrinken', 'mittel'),
    ]);
    // Katalog wäre atemgifte, explosion, absturz, ertrinken.
    expect(zeilen.map((z) => z.typ)).toEqual(['absturz', 'atemgifte', 'ertrinken', 'explosion']);
  });

  /** LLH-1090: „keine“ ist die Vorgabe; gesetzt oder nicht, sie ergibt keine Zeile. */
  it('„keine“ ergibt keine Zeile, auch ausdrücklich gesetzt', () => {
    expect(verdichteGefahrenmatrix([b('brand', 'keine')])).toEqual({ zeilen: [] });
    expect(verdichteGefahrenmatrix([b('brand', 'keine', 1), b('brand', 'niedrig', 2)])).toEqual({
      zeilen: [{ typ: 'brand', label: 'Brand', stufe: 'niedrig', mitErlaeuterung: false }],
    });
  });

  /**
   * LLH-1365: Zeilen wie `gesetzteGefahren` (`pages/gefahren/erlaeuterungen.ts`) — über „keine“
   * ODER mit Erläuterung. Die Marke trägt eine Zeile, sobald irgendeine Zelle des Typs in
   * irgendeinem Gebiet eine Erläuterung hat.
   */
  it('markiert Gefahren mit Erläuterung und zeigt eine Erläuterung zu „keine“ als Zeile', () => {
    const mit = (z: GefahrBewertung, beschreibung: string): GefahrBewertung => ({
      ...z,
      beschreibung,
    });
    const { zeilen } = verdichteGefahrenmatrix([
      b('brand', 'hoch', 1),
      mit(b('brand', 'niedrig', 2), 'Schwelbrand im Keller'),
      mit(b('elektrizitaet', 'keine', 1), 'Geprüft, kein Strom im Keller.'),
      b('ertrinken', 'mittel', 1),
      // Leerraum allein ist keine Erläuterung, „keine“ ohne Text keine Zeile.
      mit(b('explosion', 'keine', 1), '  '),
    ]);
    expect(zeilen).toEqual([
      { typ: 'brand', label: 'Brand', stufe: 'hoch', mitErlaeuterung: true },
      { typ: 'elektrizitaet', label: 'Elektrizität', stufe: 'keine', mitErlaeuterung: true },
      { typ: 'ertrinken', label: 'Ertrinken', stufe: 'mittel', mitErlaeuterung: false },
    ]);
  });
});

describe('beurteilungHinweis (LLH-1090)', () => {
  const g = (id: number, label: string | null, beurteilt = false): Gefahrengebiet => ({
    id,
    einsatz_id: 1,
    label,
    zonen_ids: [],
    hoechste_warnstufe: 'keine',
    gefahrentypen: [],
    ...(beurteilt ? { beurteilt_at: '2026-10-20 13:15:00', beurteilt_von: 1 } : {}),
  });

  it('ohne Gebiete oder mit lauter beurteilten: kein Hinweis', () => {
    expect(beurteilungHinweis([])).toBeNull();
    expect(beurteilungHinweis([g(1, 'Nord', true)])).toBeNull();
  });

  it('nennt bis zu zwei unbestätigte Gebiete mit Namen', () => {
    expect(beurteilungHinweis([g(1, 'Hangrutsch Kirchberg'), g(2, 'Nord', true)])).toBe(
      'Hangrutsch Kirchberg: unbestätigt',
    );
    expect(beurteilungHinweis([g(1, 'Hangrutsch Kirchberg'), g(2, null)])).toBe(
      'Hangrutsch Kirchberg: unbestätigt · Gefahrengebiet #2: unbestätigt',
    );
  });

  it('zählt ab drei', () => {
    expect(beurteilungHinweis([g(1, 'A'), g(2, 'B'), g(3, 'C')])).toBe('3 Gebiete unbestätigt');
  });
});

describe('sichtungsZeilen', () => {
  const sk = (over: Partial<Record<string, number>> = {}) => ({
    sk1: 0,
    sk2: 0,
    sk3: 0,
    sk4: 0,
    tot: 0,
    unverletzt: 0,
    ohne: 0,
    ...over,
  });

  it('zeigt SK I–IV immer, auch mit null — eine Null ist ein Befund', () => {
    expect(sichtungsZeilen(sk()).map((z) => [z.kategorie, z.wert, z.anteil])).toEqual([
      ['sk1', 0, 0],
      ['sk2', 0, 0],
      ['sk3', 0, 0],
      ['sk4', 0, 0],
    ]);
  });

  it('nimmt tot und unverletzt nur dazu, wenn es sie gibt', () => {
    expect(sichtungsZeilen(sk({ tot: 1 })).map((z) => z.kategorie)).toEqual([
      'sk1',
      'sk2',
      'sk3',
      'sk4',
      'tot',
    ]);
    expect(sichtungsZeilen(sk({ unverletzt: 2 })).map((z) => z.kategorie)).toContain('unverletzt');
  });

  it('rechnet den Anteil an allen GESICHTETEN, nicht an allen Erfassten', () => {
    const zeilen = sichtungsZeilen(sk({ sk1: 1, sk3: 2, unverletzt: 1, ohne: 10 }));
    const anteil = Object.fromEntries(zeilen.map((z) => [z.kategorie, z.anteil]));
    expect(anteil).toEqual({ sk1: 0.25, sk2: 0, sk3: 0.5, sk4: 0, unverletzt: 0.25 });
  });
});
