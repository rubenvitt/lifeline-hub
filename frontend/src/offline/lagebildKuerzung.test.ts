import { describe, expect, it } from 'vitest';
import type { Person, PersonAuswahl } from '../api/types';
import { einsatzKeys } from '../api/queryKeys';
import {
  belegungNotizNichtGeladen,
  helferTelefonNichtGeladen,
  lagebildKuerzen,
  nichtGeladen,
  PERSON_AUF_DER_PLATTE,
  rettungsmittelGekuerzt,
} from './lagebildKuerzung';

// LFH-1095 (design.md D2): die Felder einer Person, die auf die Platte dürfen — als LITERAL
// gegen die Registry, sonst prüfte die Positivliste sich selbst.
const ERWARTET_BEHALTEN = [
  'id',
  'einsatz_id',
  'registrier_nr',
  'status',
  'name',
  'vorname',
  'geschlecht',
  'geburtsdatum',
  'alter_geschaetzt',
  'erfasst_at',
  'erfasst_von',
  'geaendert_at',
  'geaendert_von',
  'storniert_at',
  'aktuelle_sichtung',
  'aktuelle_sichtung_at',
  'aktueller_verbleib',
  'aktuelle_verbleib_art',
  'aktuelles_verbleib_ziel',
  'aktueller_verbleib_status',
  'aktuelle_verbleib_betreuungsstelle_id',
  'aktuelle_uhs_id',
  'aktueller_platz_id',
  'vermisst_seit',
  'kontamination',
  'transport_prioritaet',
  'transport_art',
  'aktueller_transport_durch',
  'aktuelles_einsatz_fahrzeug_id',
  'versorgung',
  // LLH-1567 (design.md D9): Kennungen und Name der Einheit, kein Gesundheitsdatum.
  'versorgende_einheit_id',
  'versorgende_einheit_name',
  'versorgende_einheit_abschnitt_id',
  'versorgende_einheit_abschnitt_name',
  'meldung_id',
  'meldung_lfd_nr',
  'rtw_angefordert',
  'anlass',
  'rettungsmittel',
  // LLH-1612: Haushalt (Verweis) und Kostform (Katalogwert) halten die Registrierliste ohne Netz.
  'haushalt_id',
  'haushalt_nummer',
  'haushalt_bezugsperson',
  'kostform',
].sort();
const ERWARTET_AUSGELASSEN = [
  'herkunft_adresse',
  'melder_kontakt',
  'notiz',
  'zustand',
  'antreff_ort',
  'antreff_lat',
  'antreff_lon',
  'pat_nummer',
  'transport_fachrichtung',
  'transport_at',
  'anlass_at',
  // LLH-1612: Freitext und Gesundheitsangabe.
  'unvertraeglichkeiten',
  // qm3orral: wer storniert hat, braucht das Lagebild ohne Netz nicht.
  'storniert_von',
  'storniert_von_name',
].sort();

/** Eine Person mit JEDEM Feld gesetzt — ein ausgelassenes Feld fiele sonst nicht auf. */
const VOLL: Person = {
  id: 1,
  einsatz_id: 7,
  registrier_nr: 42,
  status: 'betroffen',
  name: 'Muster',
  vorname: 'Erika',
  geschlecht: 'weiblich',
  geburtsdatum: '1980-01-01',
  alter_geschaetzt: 44,
  herkunft_adresse: 'Hauptstraße 1',
  antreff_ort: 'Keller',
  melder_kontakt: '0170 123',
  notiz: 'Diabetikerin',
  erfasst_at: '2026-10-09 10:00:00',
  erfasst_von: 3,
  geaendert_at: '2026-10-09 10:05:00',
  geaendert_von: 3,
  storniert_at: null,
  storniert_von: 3,
  storniert_von_name: 'Anna Beispiel',
  versorgung: 'unterwegs',
  aktueller_transport_durch: 'eigen',
  aktuelles_einsatz_fahrzeug_id: 9,
  aktuelle_sichtung: 'sk2',
  aktuelle_sichtung_at: '2026-10-09 10:03:00',
  aktueller_verbleib: 'Klinikum',
  aktuelle_uhs_id: 5,
  aktueller_platz_id: 9,
  zustand: 'unterkühlt',
  antreff_lat: 53.07,
  antreff_lon: 8.8,
  vermisst_seit: '2026-10-09 09:00:00',
  aktuelle_verbleib_art: 'transport',
  aktuelles_verbleib_ziel: 'Klinikum',
  aktueller_verbleib_status: 'angemeldet',
  aktuelle_verbleib_betreuungsstelle_id: 2,
  pat_nummer: 'A-4711',
  kontamination: true,
  transport_prioritaet: 'dringlich',
  transport_art: 'liegend',
  transport_fachrichtung: 'psychiatrie',
  transport_at: '2026-10-18 09:00:00',
  versorgende_einheit_id: 4,
  versorgende_einheit_name: 'Streife 2',
  versorgende_einheit_abschnitt_id: 1,
  versorgende_einheit_abschnitt_name: 'Bühne',
  meldung_id: 17,
  meldung_lfd_nr: 3,
  rtw_angefordert: true,
  anlass: 'intoxikation',
  anlass_at: '2026-10-18 09:01:00',
  rettungsmittel: {
    nachforderung_id: 3,
    art: 'RTW',
    status: 'unterwegs',
    rufnamen: ['RTW 1/83-1'],
    leitstelle_einsatznummer: '2611-0815',
  },
  haushalt_id: 3,
  haushalt_nummer: 1,
  haushalt_bezugsperson: true,
  kostform: 'vegetarisch',
  unvertraeglichkeiten: 'Erdnüsse',
};

function eintrag(queryKey: readonly unknown[], data: unknown) {
  return {
    queryKey: [...queryKey],
    queryHash: JSON.stringify(queryKey),
    state: { data, dataUpdatedAt: 1, status: 'success' as const },
  };
}

describe('Positivliste der Person (LFH-1095, D2)', () => {
  it('ordnet jedes Feld ein: behalten und ausgelassen wie erwartet', () => {
    const felder = Object.entries(PERSON_AUF_DER_PLATTE);
    expect(
      felder
        .filter(([, w]) => w === 'behalten')
        .map(([f]) => f)
        .sort(),
    ).toEqual(ERWARTET_BEHALTEN);
    expect(
      felder
        .filter(([, w]) => w === 'auslassen')
        .map(([f]) => f)
        .sort(),
    ).toEqual(ERWARTET_AUSGELASSEN);
    // Die Person oben trägt jedes Feld des Typs — sonst prüfte der Guard eine Lücke nicht.
    expect(Object.keys(VOLL).sort()).toEqual(felder.map(([f]) => f).sort());
  });
});

describe('lagebildKuerzen', () => {
  it('kürzt die Personenliste auf die Positivliste und setzt die Marke', () => {
    const [p] = lagebildKuerzen(eintrag(einsatzKeys.personen(7), [VOLL])).state.data as Record<
      string,
      unknown
    >[];
    expect(Object.keys(p).sort()).toEqual([...ERWARTET_BEHALTEN, 'nicht_geladen'].sort());
    expect(p.nicht_geladen).toEqual(ERWARTET_AUSGELASSEN);
    // Kein Freitext in irgendeiner Form, auch nicht als Wert eines anderen Felds.
    const text = JSON.stringify(p);
    for (const wert of [
      'Hauptstraße',
      'Keller',
      '0170',
      'Diabetikerin',
      'unterkühlt',
      '53.07',
      'A-4711',
      'psychiatrie',
      // LLH-1573: Rufnamen (Freitext) und Einsatznummer der Leitstelle bleiben vom Gerät fern.
      'RTW 1/83-1',
      '2611-0815',
      // LLH-1612: Unverträglichkeiten sind eine Gesundheitsangabe.
      'Erdnüsse',
    ]) {
      expect(text).not.toContain(wert);
    }
    expect(p.rettungsmittel).toEqual({
      nachforderung_id: 3,
      art: 'RTW',
      status: 'unterwegs',
      rufnamen: [],
      nicht_geladen: ['leitstelle_einsatznummer', 'rufnamen'],
    });
    expect(rettungsmittelGekuerzt(p.rettungsmittel as object)).toBe(true);
    expect(rettungsmittelGekuerzt(VOLL.rettungsmittel)).toBe(false);
  });

  it('kürzt das Rettungsmittel auf eine Positivliste, freie Art neutral (LLH-1573)', () => {
    const frei = {
      ...VOLL,
      rettungsmittel: {
        nachforderung_id: 4,
        art: 'Wagen für Frau Müller',
        status: 'zugesagt' as const,
        rufnamen: ['DRK Musterstadt'],
        eintreffen_erwartet_at: '2026-10-18 10:00:00',
        kuenftiges_feld: 'geheim',
      },
    } as Person;
    const [p] = lagebildKuerzen(eintrag(einsatzKeys.personen(7), [frei])).state.data as Record<
      string,
      unknown
    >[];
    expect(p.rettungsmittel).toEqual({
      nachforderung_id: 4,
      art: 'Rettungsmittel',
      status: 'zugesagt',
      rufnamen: [],
      eintreffen_erwartet_at: '2026-10-18 10:00:00',
      nicht_geladen: ['leitstelle_einsatznummer', 'rufnamen'],
    });
  });

  it('lässt ein unbekanntes Feld weg (Positivliste)', () => {
    const neu = { ...VOLL, kuenftiges_feld: 'geheim' };
    const [p] = lagebildKuerzen(eintrag(einsatzKeys.personen(7), [neu])).state.data as object[];
    expect(p).not.toHaveProperty('kuenftiges_feld');
  });

  it('ist idempotent: ein schon gekürzter Stand bleibt gleich', () => {
    const einmal = lagebildKuerzen(eintrag(einsatzKeys.personen(7), [VOLL]));
    expect(lagebildKuerzen(einmal)).toEqual(einmal);
  });

  it('verändert den Eingang nicht', () => {
    const daten = [VOLL];
    const e = eintrag(einsatzKeys.personen(7), daten);
    lagebildKuerzen(e);
    expect(e.state.data).toBe(daten);
    expect(daten[0].notiz).toBe('Diabetikerin');
  });

  it('lässt andere Prefixe und unerwartete Formen unberührt', () => {
    const etb = eintrag(einsatzKeys.etbListe(7, {}), [{ notiz: 'bleibt' }]);
    expect(lagebildKuerzen(etb)).toBe(etb);
    const leer = eintrag(einsatzKeys.personen(7), undefined);
    expect(lagebildKuerzen(leer)).toBe(leer);
  });
});

describe('lagebildKuerzen — Personenauswahl (LLH-1326, D9)', () => {
  const AUSWAHL: PersonAuswahl[] = [
    {
      id: 1,
      registrier_nr: 12,
      status: 'betroffen',
      name: 'Muster',
      vorname: 'Erika',
      pat_nummer: '4711',
    },
    { id: 2, registrier_nr: 13, status: 'erfasst', name: null, vorname: null },
  ];

  it('lässt die PAT-Nummer aus und behält Nummer, Name und Status', () => {
    const gekuerzt = lagebildKuerzen(eintrag(einsatzKeys.personenAuswahl(7), AUSWAHL)).state
      .data as Record<string, unknown>[];
    expect(gekuerzt).toEqual([
      { id: 1, registrier_nr: 12, status: 'betroffen', name: 'Muster', vorname: 'Erika' },
      { id: 2, registrier_nr: 13, status: 'erfasst', name: null, vorname: null },
    ]);
    expect(JSON.stringify(gekuerzt)).not.toContain('4711');
  });

  it('ist idempotent und lässt den Eingang stehen', () => {
    const e = eintrag(einsatzKeys.personenAuswahl(7), AUSWAHL);
    const einmal = lagebildKuerzen(e);
    expect(lagebildKuerzen(einmal)).toEqual(einmal);
    expect(AUSWAHL[0].pat_nummer).toBe('4711');
  });
});

describe('nichtGeladen', () => {
  it('erkennt nur die ausgelassenen Felder eines gekürzten Datensatzes', () => {
    const [p] = lagebildKuerzen(eintrag(einsatzKeys.personen(7), [VOLL])).state.data as Person[];
    expect(nichtGeladen(p, 'notiz')).toBe(true);
    expect(nichtGeladen(p, 'antreff_lat')).toBe(true);
    expect(nichtGeladen(VOLL, 'notiz')).toBe(false);
  });
});

describe('lagebildKuerzen — Schichtplan (LLH-2491)', () => {
  const HELFER = {
    id: 3,
    name: 'Erika Muster',
    organisation: 'DRK OV Nord',
    kennung: 'H-17',
    herkunft: 'Vorplanung',
    qualifikationen: [2],
    telefon: '0170 1234567',
  };
  const PLAN = { bloecke: [{ id: 1 }], helfer: [HELFER], naechste_pruefung_at: null };

  it('lässt die Rufnummer der Helfer aus und markiert sie; Name und Organisation bleiben', () => {
    const plan = lagebildKuerzen(eintrag(einsatzKeys.schichtplan(7), PLAN)).state.data as {
      helfer: Record<string, unknown>[];
      bloecke: unknown[];
    };
    const [h] = plan.helfer;
    expect('telefon' in h).toBe(false);
    expect(JSON.stringify(plan)).not.toContain('0170');
    expect(h).toMatchObject({ id: 3, name: 'Erika Muster', organisation: 'DRK OV Nord' });
    expect(plan.bloecke).toEqual([{ id: 1 }]);
    expect(helferTelefonNichtGeladen(h)).toBe(true);
    expect(helferTelefonNichtGeladen(HELFER)).toBe(false);
  });

  it('lässt einen Plan ohne Freigabe (helfer null) und die übrigen Ablösungs-Keys unberührt', () => {
    const ohne = { bloecke: [], helfer: null };
    expect(lagebildKuerzen(eintrag(einsatzKeys.schichtplan(7), ohne)).state.data).toBe(ohne);
    const liste = [{ id: 1, telefon: 'x' }];
    expect(
      lagebildKuerzen(eintrag(['einsatz-abloesungen', 7, 'liste', 'laufend'], liste)).state.data,
    ).toBe(liste);
  });

  it('ist idempotent und lässt den Eingang stehen', () => {
    const einmal = lagebildKuerzen(eintrag(einsatzKeys.schichtplan(7), PLAN));
    const zweimal = lagebildKuerzen(einmal);
    expect(zweimal.state.data).toEqual(einmal.state.data);
    expect(PLAN.helfer[0].telefon).toBe('0170 1234567');
  });
});

describe('lagebildKuerzen — UHS-Detail am Gerät (LLH-2493, Review)', () => {
  const detail = {
    id: 3,
    bezeichnung: 'UHS Nord',
    belegungen: [
      { id: 1, person_id: 10, art: 'eintritt', notiz: 'aggressiv, alkoholisiert', uhs_id: 3 },
      { id: 2, person_id: 11, art: 'austritt', notiz: null, uhs_id: 3 },
    ],
    plaetze: [{ id: 5 }],
  };
  const eintrag = { queryKey: einsatzKeys.uhsDetail(7, 3), state: { data: detail } };

  it('nimmt die Notiz jeder Belegung von der Platte und markiert sie', () => {
    const gekuerzt = lagebildKuerzen(eintrag).state.data as typeof detail;
    expect(JSON.stringify(gekuerzt)).not.toContain('aggressiv');
    expect(gekuerzt.belegungen.map((b) => b.person_id)).toEqual([10, 11]);
    expect(gekuerzt.belegungen.every((b) => belegungNotizNichtGeladen(b))).toBe(true);
    expect(gekuerzt.plaetze).toEqual([{ id: 5 }]);
  });

  it('lässt den Live-Stand unberührt', () => {
    lagebildKuerzen(eintrag);
    expect(detail.belegungen[0].notiz).toBe('aggressiv, alkoholisiert');
    expect(belegungNotizNichtGeladen(detail.belegungen[0])).toBe(false);
  });
});
