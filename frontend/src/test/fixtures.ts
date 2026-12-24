import { vi } from 'vitest';
import type {
  BenutzerAnzeige,
  EinsatzAnzeige,
  InfotelefonZaehler,
  ModulFreigabe,
  ModulFreigaben,
} from '../api/types';
import { modulRegistry } from '../einsatz/modulRegistry';
import { rechteFuer } from './rechte';
import type { useAuth } from '../auth/AuthContext';
import type { SitzungsBenutzer } from '../auth/identitaet';

/**
 * Geteilte Datenfabriken für Tests. Die Vorgaben sind ein neutraler, vollständiger
 * Serverzustand; was ein Test tatsächlich prüft, gehört als Override an den Aufruf.
 */

/** Ein aktiver Realeinsatz, in dem der Benutzer die Einsatzleitung hat. */
export function einsatzFixture(overrides: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige {
  return {
    id: 1,
    bezeichnung: 'Hochwasser',
    stichwort: null,
    status: 'aktiv',
    begonnen_at: '2026-05-29 08:00:00',
    abgeschlossen_at: null,
    abgeschlossen_von: null,
    einsatzart: 'realeinsatz',
    einsatznummer_intern: null,
    angelegt_at: '2026-05-29 08:00:00',
    leitstellen_nr: null,
    einsatzort: null,
    einsatzort_lat: null,
    einsatzort_lon: null,
    meldende_stelle: null,
    sachverhalt: null,
    anzahl_betroffene_initial: null,
    meine_rolle: 'einsatzleitung',
    // Die Oberfläche fragt die Rechte (LLH-2282): ohne eigene Angabe die der Rolle.
    meine_rechte: rechteFuer('meine_rolle' in overrides ? overrides.meine_rolle : 'einsatzleitung'),
    org_id: 1,
    org_name: 'Org',
    meine_sachgebiete: [],
    lagekennzahlen: [],
    ...overrides,
  };
}

/** Ein aktiver Benutzer ohne System- und Org-Rolle. */
export function benutzerFixture(overrides: Partial<BenutzerAnzeige> = {}): BenutzerAnzeige {
  return {
    id: 1,
    anzeigename: 'Nutzer',
    benutzername: 'nutzer',
    org_id: 1,
    system_rolle: 'keiner',
    org_rolle: 'keine',
    aktiv: true,
    erstellt_at: '2026-05-23 10:00:00',
    totp_aktiviert: false,
    passwort_gesetzt: true,
    passkey_anzahl: 0,
    neue_oberflaeche: false,
    ist_demo: false,
    ...overrides,
  };
}

/** Ein System-Admin. Schreibt in Modulen nur mit Einsatzrolle (LFH-1118). */
export function adminFixture(overrides: Partial<BenutzerAnzeige> = {}): BenutzerAnzeige {
  return benutzerFixture({
    anzeigename: 'Admin',
    benutzername: 'admin',
    system_rolle: 'admin',
    ...overrides,
  });
}

/**
 * Admin, der Betreiber ist (LLH-2222, ADR-0135): an einer Instanz mit einer Organisation jeder
 * System-Admin. Nur er sieht Datenträger, Anmeldeweg-Schalter und die Karten-Registry bedienbar.
 */
export function betreiberFixture(overrides: Partial<SitzungsBenutzer> = {}): SitzungsBenutzer {
  return { ...adminFixture(), betreiber: true, ...overrides };
}

/** Rückgabe eines gemockten `useAuth` mit festem Benutzer und Stub-Aktionen. */
export function authWertFixture(benutzer: SitzungsBenutzer | null): ReturnType<typeof useAuth> {
  return {
    benutzer,
    geraet: benutzer?.geraet ?? null,
    laedt: false,
    login: vi.fn(),
    passwortFestlegen: vi.fn(),
    logout: vi.fn(),
    aktualisiere: vi.fn(),
    abmeldenLokal: vi.fn(),
    konflikt: null,
    unterbrechung: null,
    unterbrechen: vi.fn(() => false),
    unterbrechungBeenden: vi.fn(),
    sitzungBeendet: false,
  };
}

/**
 * Modulfreigaben wie vom Server (LFH-669): jeder Registry-Key `{ sichtbar: true, zugriff: true }`,
 * einzelne Module per `abweichend` überschrieben — etwa `{ schaeden: { zugriff: false } }`.
 */
export function freigabenFixture(
  abweichend: Record<string, Partial<ModulFreigabe>> = {},
): ModulFreigaben {
  const freigaben: ModulFreigaben = {};
  for (const m of modulRegistry) freigaben[m.key] = { sichtbar: true, zugriff: true };
  for (const [key, teil] of Object.entries(abweichend)) {
    freigaben[key] = { sichtbar: true, zugriff: true, ...teil };
  }
  return freigaben;
}

/** Zählung eines Informationstelefons ohne Anrufe (LLH-732). */
export const ANRUF_ZAEHLER_EMPTY: InfotelefonZaehler = {
  gesamt: 0,
  offen: 0,
  je_anliegen: {
    vermisstensuche: 0,
    auskunft_lage: 0,
    hinweis: 0,
    hilfeangebot: 0,
    beschwerde: 0,
    presse: 0,
    sonstiges: 0,
  },
};
