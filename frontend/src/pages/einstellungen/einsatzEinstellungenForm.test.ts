import { describe, expect, it } from 'vitest';
import {
  feldrasterStil,
  initialAllgemein,
  initialAufbewahrung,
  initialVerhalten,
  normalisiereAllgemein,
  normalisiereAufbewahrung,
  normalisiereVerhalten,
  orgHinweisAutoEtb,
  orgHinweisSelect,
  orgHinweisWert,
  platzhalterVorgabe,
  platzhalterVorgabeSelect,
  zuUpdate,
} from './einsatzEinstellungenForm';
import type { EinsatzEinstellungen } from '../../api/types';

/**
 * Fixture mit ausschließlich unterscheidbaren Nicht-null-Werten: `expect({a:1}).toEqual({a:1,
 * b:undefined})` ist in Vitest grün — mit lauter `null` bliebe der Vergleich auch bei verlorenen
 * Feldern grün.
 */
const VOLL = {
  einsatz_id: 1,
  standard_modul: 'etb',
  basemap_modus: 'offline',
  karten_zoom_start: 12,
  fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
  zeitzone: 'Europe/Berlin',
  zeitdarstellung: 'datum_uhrzeit',
  einheiten: 'imperial',
  koordinatenformat: 'mgrs',
  pzc_liste: 'by-2023-12',
  etb_nummer_praefix: 'EB-',
  etb_nummer_start: 100,
  meldung_nummer_praefix: 'M-',
  meldung_nummer_start: 200,
  auftrag_nummer_praefix: 'A-',
  auftrag_nummer_start: 300,
  meldung_bestaetigung_frist_min: 30,
  auftrag_quittierung_frist_min: 45,
  rueckmeldung_frist_min: 25,
  br_wartezeit_schwelle_min: 90,
  auto_etb_eintraege: 0,
  retention_dauer_tage: 90,
  etb_nummer_eingefroren: false,
  meldung_nummer_eingefroren: false,
  auftrag_nummer_eingefroren: false,
  org_defaults: { org_id: 1 },
  geaendert_at: null,
  geaendert_von: null,
} as unknown as EinsatzEinstellungen;

describe('zuUpdate', () => {
  it('mappt alle 21 Felder des Vollersatz-Payloads aus dem geladenen Zustand', () => {
    expect(zuUpdate(VOLL)).toEqual({
      standard_modul: 'etb',
      basemap_modus: 'offline',
      karten_zoom_start: 12,
      fachebenen_sichtbar: { nina: true, dwd: false, pegelonline: false, kritis: false },
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: 'datum_uhrzeit',
      einheiten: 'imperial',
      koordinatenformat: 'mgrs',
      pzc_liste: 'by-2023-12',
      etb_nummer_praefix: 'EB-',
      etb_nummer_start: 100,
      meldung_nummer_praefix: 'M-',
      meldung_nummer_start: 200,
      auftrag_nummer_praefix: 'A-',
      auftrag_nummer_start: 300,
      meldung_bestaetigung_frist_min: 30,
      auftrag_quittierung_frist_min: 45,
      rueckmeldung_frist_min: 25,
      br_wartezeit_schwelle_min: 90,
      auto_etb_eintraege: false,
      retention_dauer_tage: 90,
    });
  });

  it('haelt die Karten-Defaults fest (LFH-319) — der Vollersatz-PUT nullt sie sonst', () => {
    // Namentlich, weil diese drei Felder in keiner Sektion sichtbar sind (sie leben auf der
    // Lagekarte) — der Test ist der Grund, warum sie mitfahren.
    const u = zuUpdate(VOLL);
    expect(u.basemap_modus).toBe('offline');
    expect(u.karten_zoom_start).toBe(12);
    expect(u.fachebenen_sichtbar).toEqual({
      nina: true,
      dwd: false,
      pegelonline: false,
      kritis: false,
    });
  });

  it('haelt „erbt Org-Standard" fuer auto_etb als null fest, nicht als true', () => {
    // Die Einsatz-Ebene ist dreiwertig (null = erbt Org, 0 = Aus, sonst An). Die Org-Formel `!== 0`
    // machte aus „erbt Org" beim Speichern einer fremden Sektion still ein „An".
    const erbt = { ...VOLL, auto_etb_eintraege: null } as unknown as EinsatzEinstellungen;
    expect(zuUpdate(erbt).auto_etb_eintraege).toBeNull();
    expect(
      zuUpdate({ ...VOLL, auto_etb_eintraege: 1 } as unknown as EinsatzEinstellungen)
        .auto_etb_eintraege,
    ).toBe(true);
    expect(zuUpdate(VOLL).auto_etb_eintraege).toBe(false);
  });

  it('reicht null-Felder als null durch (leer = Org-Standard greift im Backend)', () => {
    const leer = {
      ...VOLL,
      standard_modul: null,
      zeitzone: null,
      retention_dauer_tage: null,
      etb_nummer_start: null,
    } as unknown as EinsatzEinstellungen;
    const u = zuUpdate(leer);
    expect(u.standard_modul).toBeNull();
    expect(u.zeitzone).toBeNull();
    expect(u.retention_dauer_tage).toBeNull();
    expect(u.etb_nummer_start).toBeNull();
  });
});

describe('Vollersatz-Merge ueber die Sektionsgrenze', () => {
  it('laesst die fremden Sektionen als Bestandswert mitfahren', () => {
    // Der Vertrag des Moduls: eine Sektion schickt ihre Felder, alle anderen fahren aus dem
    // geladenen Stand mit.
    const payload = {
      ...zuUpdate(VOLL),
      ...normalisiereAufbewahrung({ retention_dauer_tage: 365 }),
    };
    expect(payload.retention_dauer_tage).toBe(365);
    expect(payload.etb_nummer_praefix).toBe('EB-');
    expect(payload.etb_nummer_start).toBe(100);
    expect(payload.meldung_nummer_start).toBe(200);
    expect(payload.auftrag_nummer_start).toBe(300);
    expect(payload.standard_modul).toBe('etb');
    expect(payload.basemap_modus).toBe('offline');
  });

  it('laesst „Allgemein" die Verhalten- und Aufbewahrungsfelder unberuehrt', () => {
    const payload = {
      ...zuUpdate(VOLL),
      ...normalisiereAllgemein({ standard_modul: 'lage-dashboard' }),
    };
    expect(payload.standard_modul).toBe('lage-dashboard');
    expect(payload.zeitzone).toBeNull(); // eigenes Feld, im Formular geleert
    expect(payload.retention_dauer_tage).toBe(90);
    expect(payload.auftrag_quittierung_frist_min).toBe(45);
    expect(payload.rueckmeldung_frist_min).toBe(25);
  });
});

describe('normalisiereAllgemein', () => {
  it('trimmt die Zeitzone, macht Leeres zu null und fuellt fehlende Enums mit null', () => {
    expect(normalisiereAllgemein({ zeitzone: '  Europe/Berlin  ', standard_modul: '' })).toEqual({
      standard_modul: null,
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: null,
      pzc_liste: null,
    });
    expect(normalisiereAllgemein({ pzc_liste: 'ost-1.1' }).pzc_liste).toBe('ost-1.1');
  });
});

describe('normalisiereVerhalten', () => {
  it('macht aus einem geleerten Praefix null, nicht ""', () => {
    expect(normalisiereVerhalten({ etb_nummer_praefix: '  ' }).etb_nummer_praefix).toBeNull();
  });

  it('reicht alle elf Verhalten-Felder durch; undefined → null (erbt Org)', () => {
    expect(
      normalisiereVerhalten({ meldung_nummer_praefix: 'M-', meldung_nummer_start: 7 }),
    ).toEqual({
      etb_nummer_praefix: null,
      etb_nummer_start: null,
      meldung_nummer_praefix: 'M-',
      meldung_nummer_start: 7,
      auftrag_nummer_praefix: null,
      auftrag_nummer_start: null,
      meldung_bestaetigung_frist_min: null,
      auftrag_quittierung_frist_min: null,
      rueckmeldung_frist_min: null,
      br_wartezeit_schwelle_min: null,
      auto_etb_eintraege: null,
    });
  });

  it('unterscheidet „Aus" (false) von „erbt Org" (undefined)', () => {
    expect(normalisiereVerhalten({ auto_etb_eintraege: false }).auto_etb_eintraege).toBe(false);
    expect(normalisiereVerhalten({}).auto_etb_eintraege).toBeNull();
  });
});

describe('normalisiereAufbewahrung', () => {
  it('macht aus einem geleerten Feld null', () => {
    expect(normalisiereAufbewahrung({})).toEqual({ retention_dauer_tage: null });
  });
});

describe('initial* (Umkehr fuer die Formularvorbelegung)', () => {
  it('macht aus null undefined — antd zeigt sonst den Platzhalter nicht', () => {
    const leer = {
      ...VOLL,
      standard_modul: null,
      zeitzone: null,
      etb_nummer_praefix: null,
      retention_dauer_tage: null,
      auto_etb_eintraege: null,
    } as unknown as EinsatzEinstellungen;
    expect(initialAllgemein(leer).standard_modul).toBeUndefined();
    expect(initialAllgemein(leer).zeitzone).toBeUndefined();
    expect(initialVerhalten(leer).etb_nummer_praefix).toBeUndefined();
    expect(initialVerhalten(leer).auto_etb_eintraege).toBeUndefined();
    expect(initialAufbewahrung(leer).retention_dauer_tage).toBeUndefined();
  });

  it('bildet die Tristate auf den Select ab (0 → Aus, 1 → An)', () => {
    expect(initialVerhalten(VOLL).auto_etb_eintraege).toBe(false);
    expect(
      initialVerhalten({ ...VOLL, auto_etb_eintraege: 1 } as unknown as EinsatzEinstellungen)
        .auto_etb_eintraege,
    ).toBe(true);
  });

  it('uebernimmt die gespeicherten Werte in ihre jeweilige Sektion', () => {
    expect(initialAllgemein(VOLL)).toEqual({
      standard_modul: 'etb',
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: 'datum_uhrzeit',
      einheiten: 'imperial',
      koordinatenformat: 'mgrs',
      pzc_liste: 'by-2023-12',
    });
    expect(initialAufbewahrung(VOLL)).toEqual({ retention_dauer_tage: 90 });
    expect(initialVerhalten(VOLL)).toEqual({
      etb_nummer_praefix: 'EB-',
      etb_nummer_start: 100,
      meldung_nummer_praefix: 'M-',
      meldung_nummer_start: 200,
      auftrag_nummer_praefix: 'A-',
      auftrag_nummer_start: 300,
      meldung_bestaetigung_frist_min: 30,
      auftrag_quittierung_frist_min: 45,
      rueckmeldung_frist_min: 25,
      br_wartezeit_schwelle_min: 90,
      auto_etb_eintraege: false,
    });
  });
});

describe('feldrasterStil', () => {
  it('schaltet erst auf zwei Spalten um — die Ungleichheit ist die Aussage', () => {
    // Ein breitenblinder Festwert fällt nur über den Vergleich beider Zustände auf.
    expect(feldrasterStil(false, 16).gridTemplateColumns).toBe('1fr');
    expect(feldrasterStil(true, 16).gridTemplateColumns).toBe('1fr 1fr');
    expect(feldrasterStil(true, 16).columnGap).toBe(16);
  });
});

describe('orgHinweisWert / orgHinweisSelect / orgHinweisAutoEtb', () => {
  it('liefert OHNE Org-Default gar nichts — sonst stuende „Vorgabe der Organisation: null" da', () => {
    expect(orgHinweisWert(null)).toBeUndefined();
    expect(orgHinweisSelect(null, [{ value: '24h', label: '24 Stunden' }])).toBeUndefined();
    expect(orgHinweisAutoEtb(null)).toBeUndefined();
  });

  it('nennt das sichtbare Label, nicht den Wire-Wert', () => {
    expect(orgHinweisWert(365, 'Tage')).toBe('Vorgabe der Organisation: 365 Tage');
    expect(orgHinweisSelect('24h', [{ value: '24h', label: '24 Stunden' }])).toBe(
      'Vorgabe der Organisation: 24 Stunden',
    );
    expect(orgHinweisAutoEtb(0)).toBe('Vorgabe der Organisation: Aus');
    expect(orgHinweisAutoEtb(1)).toBe('Vorgabe der Organisation: An');
  });
});

describe('platzhalterVorgabe — der Platzhalter nennt den Wert, der leer gilt (LFH-944)', () => {
  it('nimmt die Vorgabe der Organisation, sonst die des Systems', () => {
    expect(platzhalterVorgabe(30, '5')).toBe('30 (Vorgabe)');
    expect(platzhalterVorgabe(null, '5')).toBe('5 (Vorgabe)');
    expect(platzhalterVorgabe('Europe/Vienna', 'Gerätezeit')).toBe('Europe/Vienna (Vorgabe)');
    expect(platzhalterVorgabe(undefined, 'Gerätezeit')).toBe('Gerätezeit (Vorgabe)');
  });

  it('zeigt bei Auswahlfeldern das sichtbare Label der Org-Vorgabe', () => {
    const optionen = [
      { value: '24h', label: '24 Stunden' },
      { value: '12h', label: '12 Stunden (AM/PM)' },
    ];
    expect(platzhalterVorgabeSelect('12h', optionen, '24 Stunden')).toBe(
      '12 Stunden (AM/PM) (Vorgabe)',
    );
    expect(platzhalterVorgabeSelect(null, optionen, '24 Stunden')).toBe('24 Stunden (Vorgabe)');
  });
});
