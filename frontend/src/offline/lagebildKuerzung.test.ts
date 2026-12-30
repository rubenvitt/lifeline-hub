import { describe, expect, it } from 'vitest';
import type { Fuehrungsstelle, MitgliedAnzeige, Person, PersonAuswahl } from '../api/types';
import { einsatzKeys } from '../api/queryKeys';
import {
  belegungNotizNichtGeladen,
  FUEHRUNGSSTELLE_AUF_DER_PLATTE,
  FUEHRUNGSSTELLE_IN_DER_FASSUNG,
  helferTelefonNichtGeladen,
  lagebildKuerzen,
  MITGLIED_AUF_DER_PLATTE,
  nichtGeladen,
  PERSON_AUF_DER_PLATTE,
  PERSONENAUSWAHL_AUF_DER_PLATTE,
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
  'played_by',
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
  // LLH-2492 (Entscheidung Ruben 05.12.2026, LLH-2315): Pseudonym, die Palette findet die Person
  // nach einem Neustart über die Patiententasche; ersetzt D9 aus `y18v58dt-pat-kern`.
  'pat_nummer',
  // LLH-1612: Haushalt (Verweis) und Kostform (Katalogwert) halten die Registrierliste ohne Netz.
  'haushalt_id',
  'haushalt_nummer',
  'haushalt_bezugsperson',
  'kostform',
  // LLH-2552: die Zielklinik ist ein Ort wie das Verbleibziel; die Anmeldeliste trägt ohne Netz.
  'transport_zielklinik',
].sort();
const ERWARTET_AUSGELASSEN = [
  'herkunft_adresse',
  'melder_kontakt',
  'notiz',
  'zustand',
  'antreff_ort',
  'antreff_lat',
  'antreff_lon',
  'transport_fachrichtung',
  'transport_at',
  // LLH-2550: der PZC ist eine Gesundheitsangabe, die Liste allein sagt ohne Code nichts.
  'transport_pzc_indikation',
  'transport_pzc_dringlichkeit',
  'transport_pzc_liste',
  // LLH-2552: die Marke gehört zum PZC und fällt mit ihm.
  'transport_pzc_dringlichkeit_aus_sk',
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
  played_by: 'UHS 1',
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
  transport_pzc_indikation: '332',
  transport_pzc_dringlichkeit: 1,
  transport_pzc_liste: 'ost-1.1',
  transport_pzc_dringlichkeit_aus_sk: true,
  transport_zielklinik: 'Klinikum Nord',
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

describe('lagebildKuerzen — Personenauswahl (LLH-2492, ersetzt D9 aus y18v58dt)', () => {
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

  it('behält die PAT-Nummer in Person und Personenauswahl', () => {
    expect(PERSON_AUF_DER_PLATTE.pat_nummer).toBe('behalten');
    expect(PERSONENAUSWAHL_AUF_DER_PLATTE.pat_nummer).toBe('behalten');
    const gekuerzt = lagebildKuerzen(eintrag(einsatzKeys.personenAuswahl(7), AUSWAHL)).state
      .data as Record<string, unknown>[];
    expect(gekuerzt).toEqual([
      {
        id: 1,
        registrier_nr: 12,
        status: 'betroffen',
        name: 'Muster',
        vorname: 'Erika',
        pat_nummer: '4711',
      },
      { id: 2, registrier_nr: 13, status: 'erfasst', name: null, vorname: null },
    ]);
    const [p] = lagebildKuerzen(eintrag(einsatzKeys.personen(7), [VOLL])).state.data as Person[];
    expect(p.pat_nummer).toBe('A-4711');
  });

  it('ist idempotent und lässt den Eingang stehen', () => {
    const e = eintrag(einsatzKeys.personenAuswahl(7), AUSWAHL);
    const einmal = lagebildKuerzen(e);
    expect(lagebildKuerzen(einmal)).toEqual(einmal);
    expect(AUSWAHL[0].pat_nummer).toBe('4711');
  });
});

/** Eine Führungsstelle mit JEDEM Feld gesetzt — ein ausgelassenes Feld fiele sonst nicht auf. */
const FS_VOLL: Fuehrungsstelle = {
  art: 'ortsfest',
  bezeichnung: 'TEL Rathaus',
  rufname: 'Florian Musterstadt 10/1',
  standort_adresse: 'Hauptstr. 1',
  standort_lat: 53.07,
  standort_lon: 8.8,
  sprechgruppen: [
    {
      id: 4,
      bezeichnung: '311',
      betriebsart: 'TMO',
      aktiv: true,
      einsatz_lokal: false,
      sortier: 1,
    },
  ],
  fahrzeug_ids: [9],
  einsatzleiter: {
    art: 'extern',
    name: 'Anna Schulz',
    personal_noch_disponiert: false,
    seit: '2026-12-05T08:00:00Z',
  },
  verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 4711', hinweis: 'Diensthandy' }],
  vermerke: { rufname: { at: '2026-12-05T08:00:00Z', von: 'Bert Beispiel' } },
};

describe('lagebildKuerzen — eigene Führungsstelle (LLH-2492)', () => {
  it('ordnet jedes Feld ein', () => {
    const felder = Object.entries(FUEHRUNGSSTELLE_AUF_DER_PLATTE);
    expect(
      felder
        .filter(([, w]) => w === 'auslassen')
        .map(([f]) => f)
        .sort(),
    ).toEqual(['standort_adresse', 'verbindungen', 'vermerke']);
    expect(Object.keys(FS_VOLL).sort()).toEqual(felder.map(([f]) => f).sort());
  });

  it('kürzt die Führungsstelle auf die Positivliste', () => {
    const fs = lagebildKuerzen(eintrag(einsatzKeys.fuehrungsstelle(7), FS_VOLL)).state
      .data as Fuehrungsstelle;
    expect(fs).not.toHaveProperty('standort_adresse');
    expect(fs).not.toHaveProperty('vermerke');
    expect(fs.verbindungen).toEqual([]);
    expect(fs).toMatchObject({
      art: 'ortsfest',
      bezeichnung: 'TEL Rathaus',
      rufname: 'Florian Musterstadt 10/1',
      standort_lat: 53.07,
      standort_lon: 8.8,
      sprechgruppen: FS_VOLL.sprechgruppen,
      fahrzeug_ids: [9],
      einsatzleiter: FS_VOLL.einsatzleiter,
    });
    expect((fs as unknown as Record<string, unknown>).nicht_geladen).toEqual([
      'standort_adresse',
      'verbindungen',
      'vermerke',
    ]);
    expect(nichtGeladen(fs, 'verbindungen')).toBe(true);
    expect(nichtGeladen(fs, 'standort_adresse')).toBe(true);
    expect(nichtGeladen(fs, 'rufname')).toBe(false);
    expect(nichtGeladen(FS_VOLL, 'verbindungen')).toBe(false);
    const text = JSON.stringify(fs);
    for (const wert of ['Hauptstr', '0171', 'Diensthandy', 'Bert Beispiel']) {
      expect(text).not.toContain(wert);
    }
  });

  // Nur ausgelassene Felder MIT Inhalt kommen in die Marke: ein leeres `verbindungen: []` heißt
  // dann wahrheitsgemäß „keine“, und `fuehrungsstelleErfasst` erkennt eine Stelle, die nur
  // Adresse oder Telefon trug.
  it('markiert nur ausgelassene Felder, die Inhalt hatten', () => {
    const kuerze = (fs: Fuehrungsstelle) =>
      lagebildKuerzen(eintrag(einsatzKeys.fuehrungsstelle(7), fs)).state.data as unknown as Record<
        string,
        unknown
      >;
    const leer: Fuehrungsstelle = {
      art: 'mobil',
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_ids: [],
    };
    expect(kuerze(leer)).not.toHaveProperty('nicht_geladen');
    expect(kuerze({ ...leer, standort_adresse: '  ', vermerke: {} })).not.toHaveProperty(
      'nicht_geladen',
    );
    expect(kuerze({ ...leer, verbindungen: FS_VOLL.verbindungen }).nicht_geladen).toEqual([
      'verbindungen',
    ]);
    expect(kuerze({ ...leer, standort_adresse: 'Hauptstr. 1' }).nicht_geladen).toEqual([
      'standort_adresse',
    ]);
    expect(kuerze({ ...leer, vermerke: FS_VOLL.vermerke }).nicht_geladen).toEqual(['vermerke']);
  });

  it('behält die Marke beim zweiten Kürzen, obwohl die Verbindungen dann leer sind', () => {
    const nurTelefon: Fuehrungsstelle = {
      art: 'mobil',
      sprechgruppen: [],
      verbindungen: FS_VOLL.verbindungen,
      fahrzeug_ids: [],
    };
    const einmal = lagebildKuerzen(eintrag(einsatzKeys.fuehrungsstelle(7), nurTelefon));
    const zweimal = lagebildKuerzen(einmal);
    expect(zweimal).toEqual(einmal);
    expect(nichtGeladen(zweimal.state.data as Fuehrungsstelle, 'verbindungen')).toBe(true);
  });

  it('lässt eine Führungsstelle null unverändert', () => {
    const leer = eintrag(einsatzKeys.fuehrungsstelle(7), null);
    expect(lagebildKuerzen(leer)).toBe(leer);
    const fehlt = eintrag(einsatzKeys.fuehrungsstelle(7), undefined);
    expect(lagebildKuerzen(fehlt)).toBe(fehlt);
  });

  it('ist idempotent und lässt den Eingang stehen', () => {
    const e = eintrag(einsatzKeys.fuehrungsstelle(7), FS_VOLL);
    const einmal = lagebildKuerzen(e);
    expect(lagebildKuerzen(einmal)).toEqual(einmal);
    expect(e.state.data).toBe(FS_VOLL);
    expect(FS_VOLL.standort_adresse).toBe('Hauptstr. 1');
  });
});

const MITGLIED_VOLL: MitgliedAnzeige = {
  aktiv: true,
  anzeigename: 'Anna Schulz',
  benutzer_id: 3,
  benutzername: 'aschulz',
  einsatz_rolle: 'fuehrungspersonal',
  fuehrungsfunktion: 's2',
  fuehrungsstelle: 'Lage',
  fuehrungsstelle_anzeige: 'S2 Lage',
  rolle_id: 12,
  rolle_name: 'S2 Lage',
  rechte: ['module:etb:record'],
  zugewiesen_at: '2026-12-05T08:00:00Z',
};

describe('lagebildKuerzen — Mitglieder (LLH-2492)', () => {
  it('ordnet jedes Feld ein', () => {
    const felder = Object.entries(MITGLIED_AUF_DER_PLATTE);
    expect(felder.filter(([, w]) => w === 'auslassen').map(([f]) => f)).toEqual(['benutzername']);
    expect(Object.keys(MITGLIED_VOLL).sort()).toEqual(felder.map(([f]) => f).sort());
  });

  it('kürzt Mitglieder um den Benutzernamen', () => {
    const zwei = [MITGLIED_VOLL, { ...MITGLIED_VOLL, benutzer_id: 4, benutzername: 'bbeispiel' }];
    const gekuerzt = lagebildKuerzen(eintrag(einsatzKeys.mitglieder(7), zwei)).state
      .data as MitgliedAnzeige[];
    expect(gekuerzt).toHaveLength(2);
    for (const m of gekuerzt) {
      expect(m).not.toHaveProperty('benutzername');
      expect((m as unknown as Record<string, unknown>).nicht_geladen).toEqual(['benutzername']);
      expect(nichtGeladen(m, 'benutzername')).toBe(true);
      expect(nichtGeladen(m, 'anzeigename')).toBe(false);
    }
    expect(gekuerzt[0]).toEqual({
      aktiv: true,
      anzeigename: 'Anna Schulz',
      benutzer_id: 3,
      einsatz_rolle: 'fuehrungspersonal',
      fuehrungsfunktion: 's2',
      fuehrungsstelle: 'Lage',
      fuehrungsstelle_anzeige: 'S2 Lage',
      rolle_id: 12,
      rolle_name: 'S2 Lage',
      rechte: ['module:etb:record'],
      zugewiesen_at: '2026-12-05T08:00:00Z',
      nicht_geladen: ['benutzername'],
    });
    expect(JSON.stringify(gekuerzt)).not.toContain('aschulz');
  });

  it('ist idempotent und lässt den Eingang stehen', () => {
    const e = eintrag(einsatzKeys.mitglieder(7), [MITGLIED_VOLL]);
    const einmal = lagebildKuerzen(e);
    expect(lagebildKuerzen(einmal)).toEqual(einmal);
    expect(MITGLIED_VOLL.benutzername).toBe('aschulz');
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

describe('lagebildKuerzen — Dokument einer Fassung (LLH-2606)', () => {
  const dokument = () => ({
    nummer: 3,
    daten: {
      version: 1,
      fuehrungsstelle: FS_VOLL,
      mitglieder: [MITGLIED_VOLL],
      einheiten: [{ id: 1, name: 'Logistiktrupp' }],
    },
  });
  const kuerze = (d: unknown) =>
    lagebildKuerzen(eintrag(einsatzKeys.fernmeldewesenFassung(7, 3), d)).state.data as {
      daten: { fuehrungsstelle: Record<string, unknown>; mitglieder: Record<string, unknown>[] };
    };

  it('lässt nur Adresse und Vermerke der Führungsstelle aus, die Verbindungen bleiben', () => {
    expect(
      Object.entries(FUEHRUNGSSTELLE_IN_DER_FASSUNG)
        .filter(([, w]) => w === 'auslassen')
        .map(([f]) => f)
        .sort(),
    ).toEqual(['standort_adresse', 'vermerke']);
    const { fuehrungsstelle } = kuerze(dokument()).daten;
    expect(fuehrungsstelle.verbindungen).toEqual(FS_VOLL.verbindungen);
    expect(fuehrungsstelle).not.toHaveProperty('standort_adresse');
    expect(fuehrungsstelle).not.toHaveProperty('vermerke');
    expect(fuehrungsstelle.nicht_geladen).toEqual(['standort_adresse', 'vermerke']);
    expect(nichtGeladen(fuehrungsstelle as Fuehrungsstelle, 'verbindungen')).toBe(false);
  });

  it('kürzt die Mitglieder um den Benutzernamen, der Rest bleibt', () => {
    const d = kuerze(dokument());
    expect(d.daten.mitglieder[0]).not.toHaveProperty('benutzername');
    expect(d.daten.mitglieder[0].anzeigename).toBe(MITGLIED_VOLL.anzeigename);
    expect((d.daten as Record<string, unknown>).einheiten).toEqual(dokument().daten.einheiten);
    expect((d as unknown as { nummer: number }).nummer).toBe(3);
  });

  it('lässt ein geschwärztes Dokument und die Liste unberührt', () => {
    const geschwaerzt = { nummer: 3, daten: {} };
    expect(kuerze(geschwaerzt)).toEqual(geschwaerzt);
    const liste = [{ nummer: 3 }];
    expect(lagebildKuerzen(eintrag(einsatzKeys.fernmeldewesenFassungen(7), liste)).state.data).toBe(
      liste,
    );
  });

  it('ist idempotent und lässt den Eingang stehen', () => {
    const eingang = dokument();
    const einmal = kuerze(eingang);
    expect(kuerze(einmal)).toEqual(einmal);
    expect(eingang).toEqual(dokument());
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
