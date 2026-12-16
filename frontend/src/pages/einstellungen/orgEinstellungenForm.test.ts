import { describe, expect, it } from 'vitest';
import {
  istSkelettVerkuerzung,
  zuUpdate,
  normalisiereAnzeige,
  normalisiereEinsatz,
} from './orgEinstellungenForm';
import type { OrgEinstellungen } from '../../api/types';

const VOLL = {
  org_id: 1,
  zeitzone: 'Europe/Berlin',
  zeitdarstellung: 'datum_uhrzeit',
  einheiten: 'imperial',
  koordinatenformat: 'mgrs',
  pzc_liste: 'by-2023-12',
  retention_dauer_tage: 90,
  skelett_dauer_tage: 3650,
  nachbereitung_tage: 30,
  etb_nummer_praefix: 'EB-',
  meldung_nummer_praefix: 'M-',
  auftrag_nummer_praefix: 'A-',
  einsatz_nummer_praefix: 'WF-',
  meldung_bestaetigung_frist_min: 30,
  auftrag_quittierung_frist_min: 45,
  rueckmeldung_frist_min: 25,
  br_wartezeit_schwelle_min: 90,
  auto_etb_eintraege: 0,
  vorsichtung_verfahren: 'prior-2018',
  geocoder_url: 'https://geo.example',
  geaendert_at: null,
  geaendert_von: null,
} as unknown as OrgEinstellungen;

describe('zuUpdate', () => {
  it('mappt alle 18 Felder aus dem geladenen Zustand (auto_etb 0 → false)', () => {
    expect(zuUpdate(VOLL)).toEqual({
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: 'datum_uhrzeit',
      einheiten: 'imperial',
      koordinatenformat: 'mgrs',
      // Fehlte es hier, leerte jedes Speichern der Einsatz-Vorgaben die PZC-Liste (LLH-2549).
      pzc_liste: 'by-2023-12',
      retention_dauer_tage: 90,
      // Fehlte es hier, leerte jedes Speichern einer anderen Sektion die Skelett-Frist (LFH-750).
      skelett_dauer_tage: 3650,
      // Fehlte es hier, leerte jedes Speichern einer anderen Sektion die Nachbereitung (LLH-1494).
      nachbereitung_tage: 30,
      etb_nummer_praefix: 'EB-',
      meldung_nummer_praefix: 'M-',
      auftrag_nummer_praefix: 'A-',
      // Fehlte es hier, nullte jedes Speichern der Anzeige-Sektion das Präfix.
      einsatz_nummer_praefix: 'WF-',
      meldung_bestaetigung_frist_min: 30,
      auftrag_quittierung_frist_min: 45,
      rueckmeldung_frist_min: 25,
      br_wartezeit_schwelle_min: 90,
      auto_etb_eintraege: false,
      // Der PUT ersetzt alles: fehlte es hier, leerte jedes Speichern die Vorgabe (LLH-2449).
      vorsichtung_verfahren: 'prior-2018',
      // Die Geocoder-URL hat einen eigenen Schreibweg und fehlt im PUT (LLH-2183).
    });
    expect(zuUpdate(VOLL)).not.toHaveProperty('geocoder_url');
  });

  it('null-Felder bleiben null; auto_etb null → true (Default an)', () => {
    const leer = {
      ...VOLL,
      zeitzone: null,
      retention_dauer_tage: null,
      auto_etb_eintraege: null,
    } as unknown as OrgEinstellungen;
    const u = zuUpdate(leer);
    expect(u.zeitzone).toBeNull();
    expect(u.retention_dauer_tage).toBeNull();
    expect(u.auto_etb_eintraege).toBe(true);
  });
});

describe('normalisiereAnzeige', () => {
  it('trimmt Strings, leer → null, füllt fehlende Enums mit null', () => {
    expect(
      normalisiereAnzeige({
        zeitzone: '  Europe/Berlin  ',
        // Die Geocoder-URL hat einen eigenen Schreibweg und fehlt im PUT (LLH-2183).
        geocoder_url: 'https://geo.example',
        // Der LAN-Schalter hat einen eigenen Schreibweg und fehlt im PUT (LLH-2131).
        fremdebenen_lan_erlaubt: true,
      }),
    ).toEqual({
      zeitzone: 'Europe/Berlin',
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: null,
      pzc_liste: null,
    });
    expect(
      normalisiereAnzeige({ pzc_liste: 'ost-1.1', fremdebenen_lan_erlaubt: false }).pzc_liste,
    ).toBe('ost-1.1');
  });
});

describe('normalisiereEinsatz', () => {
  it('leeres Präfix → null, fehlende Zahlen → null, auto_etb als Bool', () => {
    expect(
      normalisiereEinsatz({
        etb_nummer_praefix: '  ',
        auto_etb_eintraege: false,
        ortung_im_einsatz: false,
        ortung_personen: false,
      }),
    ).toEqual({
      retention_dauer_tage: null,
      skelett_dauer_tage: null,
      nachbereitung_tage: null,
      etb_nummer_praefix: null,
      meldung_nummer_praefix: null,
      auftrag_nummer_praefix: null,
      einsatz_nummer_praefix: null,
      meldung_bestaetigung_frist_min: null,
      auftrag_quittierung_frist_min: null,
      rueckmeldung_frist_min: null,
      br_wartezeit_schwelle_min: null,
      auto_etb_eintraege: false,
      aufbewahrung_kategorien: [],
      ortung_im_einsatz: false,
      ortung_personen: false,
      vorsichtung_verfahren: null,
    });
  });

  it('Helfer-App: „Auch Personen orten“ geht nur mit „Ortung im Einsatz“ hinaus', () => {
    const basis = { auto_etb_eintraege: true };
    expect(
      normalisiereEinsatz({ ...basis, ortung_im_einsatz: false, ortung_personen: true }),
    ).toMatchObject({ ortung_im_einsatz: false, ortung_personen: false });
    expect(
      normalisiereEinsatz({ ...basis, ortung_im_einsatz: true, ortung_personen: true }),
    ).toMatchObject({ ortung_im_einsatz: true, ortung_personen: true });
  });

  it('LFH-749: nur Kategorien mit Dauer gehen hinaus, Rechtsgrundlage getrimmt, feste Reihenfolge', () => {
    expect(
      normalisiereEinsatz({
        auto_etb_eintraege: true,
        ortung_im_einsatz: false,
        ortung_personen: false,
        kategorien: {
          anhaenge: { dauer_tage: 30, rechtsgrundlage: ' § 32b NKatSG ' },
          behandlung: { dauer_tage: null, rechtsgrundlage: 'ohne Dauer' },
          personenauskunft: { dauer_tage: 0, rechtsgrundlage: 'BHKG' },
        },
      }).aufbewahrung_kategorien,
    ).toEqual([
      { kategorie: 'personenauskunft', dauer_tage: 0, rechtsgrundlage: 'BHKG' },
      { kategorie: 'anhaenge', dauer_tage: 30, rechtsgrundlage: '§ 32b NKatSG' },
    ]);
  });

  it('LFH-617: trimmt das Einsatznummer-Präfix', () => {
    expect(
      normalisiereEinsatz({
        einsatz_nummer_praefix: ' WF- ',
        auto_etb_eintraege: true,
        ortung_im_einsatz: false,
        ortung_personen: false,
      }).einsatz_nummer_praefix,
    ).toBe('WF-');
  });
});

describe('istSkelettVerkuerzung (LFH-750, Spiegel von routes::org_einstellungen::setzen)', () => {
  it('erstmaliges Setzen und Verkürzen sind zu bestätigen, Gleichlassen, Verlängern, Leeren nicht', () => {
    expect(istSkelettVerkuerzung(null, 3650)).toBe(true);
    expect(istSkelettVerkuerzung(undefined, 3650)).toBe(true);
    expect(istSkelettVerkuerzung(3650, 365)).toBe(true);
    expect(istSkelettVerkuerzung(3650, 3650)).toBe(false);
    expect(istSkelettVerkuerzung(3650, 4000)).toBe(false);
    expect(istSkelettVerkuerzung(3650, null)).toBe(false);
    expect(istSkelettVerkuerzung(null, null)).toBe(false);
  });
});
