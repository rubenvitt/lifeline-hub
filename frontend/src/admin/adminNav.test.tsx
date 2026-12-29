import { http, HttpResponse } from 'msw';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import FahrzeugeTab from '../stammdaten/FahrzeugeTab';
import {
  adminGruppen,
  adminBenutzer,
  adminDemoDaten,
  adminAufbewahrung,
  adminAufbewahrungPfad,
  adminAufbewahrungAktePfad,
  adminZugangsprotokoll,
  adminZugangsprotokollPfad,
  adminSektionPfad,
  adminBenutzerPfad,
  adminDemoDatenPfad,
  defaultAdminPfad,
  ersteSektionPfad,
} from './adminNav';
import { adminFixture } from '../test/fixtures';

describe('adminNav — Pfad-Builder', () => {
  it('baut Sektions- und Benutzer-Pfade', () => {
    expect(adminSektionPfad('stammdaten', 'fahrzeuge')).toBe('/admin/stammdaten/fahrzeuge');
    expect(adminSektionPfad('karten', 'offline')).toBe('/admin/karten/offline');
    expect(adminBenutzerPfad()).toBe('/admin/benutzer');
    expect(adminDemoDatenPfad()).toBe('/admin/demo-daten');
    // Übersicht und Akte mit eigener, neuladefester Adresse.
    expect(adminAufbewahrungPfad()).toBe('/admin/aufbewahrung');
    expect(adminAufbewahrungAktePfad(42)).toBe('/admin/aufbewahrung/42');
    expect(adminZugangsprotokollPfad()).toBe('/admin/zugangsprotokoll');
  });

  it('Default- und Gruppen-Erst-Pfade', () => {
    expect(defaultAdminPfad()).toBe('/admin/uebersicht');
    expect(ersteSektionPfad('einstellungen')).toBe('/admin/einstellungen/anzeige');
    expect(ersteSektionPfad('karten')).toBe('/admin/karten/online');
  });
});

describe('adminNav — Helfergeräte', () => {
  it('steht direkt nach „Organisation“ und trägt die Menüzahl', () => {
    const keys = adminGruppen.find((g) => g.key === 'stammdaten')!.sektionen.map((s) => s.key);
    expect(keys.indexOf('helfergeraete')).toBe(keys.indexOf('organisation') + 1);
    const sektion = adminGruppen
      .flatMap((g) => g.sektionen)
      .find((s) => s.key === 'helfergeraete')!;
    expect(sektion.label).toBe('Helfergeräte');
    expect(typeof sektion.useZahl).toBe('function');
    expect(sektion.zahlWort).toBe('beantragt');
  });
});

describe('adminNav — Registry', () => {
  /**
   * „Demo-Daten“, „Aufbewahrung“ und „Zugangsprotokoll“ sind Sonder-Einträge neben „Benutzer“, NICHT in
   * `adminGruppen`: die Gruppen kennen kein Rollenprädikat, eine Sektion dort sähe jede
   * Führungskraft. Die Zahl 24 ist deshalb eine Aussage. Die Sonder-Einträge sind einzeln
   * gepinnt, samt Eindeutigkeit gegenüber den Gruppen-Keys (gleiche Ebene `/admin/<key>`).
   */
  it('drei Gruppen mit 30 Sektionen gesamt (Stammdaten 22), dazu vier Sonder-Einträge', () => {
    expect(adminGruppen.map((g) => g.key)).toEqual(['stammdaten', 'einstellungen', 'karten']);
    expect(adminGruppen.flatMap((g) => g.sektionen).length).toBe(30);
    expect(adminGruppen.find((g) => g.key === 'stammdaten')!.sektionen.length).toBe(22);
    expect(adminBenutzer.key).toBe('benutzer');
    expect(adminDemoDaten).toEqual({ key: 'demo-daten', label: 'Demo-Daten' });
    // Voreingestellte Werte heißen „Vorgabe“ (LFH-944), auch im Menü.
    const einsatz = adminGruppen
      .find((g) => g.key === 'einstellungen')!
      .sektionen.find((sektion) => sektion.key === 'einsatz')!;
    expect(einsatz.label).toBe('Einsatz-Vorgaben');
    // Einsatzrollen (LLH-2282) stehen gleich nach den Führungsfunktionen.
    const stammdatenKeys = adminGruppen
      .find((g) => g.key === 'stammdaten')!
      .sektionen.map((sektion) => sektion.key);
    expect(stammdatenKeys.indexOf('einsatzrollen')).toBe(
      stammdatenKeys.indexOf('fuehrungsfunktionen') + 1,
    );
    // Nur für den System-Admin (die Führungskraft liest die Verwaltung, dieses Archiv nicht).
    expect(adminAufbewahrung).toEqual({ key: 'aufbewahrung', label: 'Aufbewahrung' });
    // Anmelde- und Admin-Spur (LFH-1097): Beschäftigtendaten, nur für den System-Admin.
    expect(adminZugangsprotokoll).toEqual({ key: 'zugangsprotokoll', label: 'Zugangsprotokoll' });
    const ersteEbene = [
      ...adminGruppen.map((g) => g.key),
      adminBenutzer.key,
      adminDemoDaten.key,
      adminAufbewahrung.key,
      adminZugangsprotokoll.key,
    ];
    expect(new Set(ersteEbene).size).toBe(ersteEbene.length);
  });

  it('Sektions-Keys je Gruppe eindeutig; jede Sektion trägt ein Element', () => {
    for (const g of adminGruppen) {
      const keys = g.sektionen.map((s) => s.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const s of g.sektionen) {
        expect(s.element).toBeTruthy();
        expect(typeof s.label).toBe('string');
      }
    }
  });
});

/**
 * Titel-Drift: der Titel steht als `label` in der Registry (Menü) UND als `titel` in der
 * Sektion (Seitenkopf). Driftet einer, zeigt die Sidebar einen anderen Namen als die Seite.
 * Gescopt auf die zweiundzwanzig Stammdaten-Sektionen; alle übrigen zögen die Queries der Karten- und
 * Einstellungssektionen herein und färbten den Test aus Mock-Gründen rot.
 */
const admin = adminFixture();

/**
 * Alle Abrufe der Stammdaten-Tabs — Pflicht, weil `onUnhandledFrame: 'error'` eine fehlende Route
 * zum Fehler macht. Leere Kataloge reichen: geprüft wird der Seitenkopf.
 */
function stammdatenHandler() {
  server.use(
    meHandler(admin),
    http.get('/api/vehicles', () => HttpResponse.json([])),
    http.get('/api/vehicle-suggestions', () =>
      HttpResponse.json({ fahrzeugtyp: [], traegerorganisation: [], standort: [] }),
    ),
    http.get('/api/material', () => HttpResponse.json([])),
    http.get('/api/material-categories', () => HttpResponse.json([])),
    http.get('/api/personnel', () => HttpResponse.json([])),
    http.get('/api/personnel-suggestions', () => HttpResponse.json({ traegerorganisation: [] })),
    http.get('/api/personnel-statuses', () => HttpResponse.json([])),
    http.get('/api/qualifications', () => HttpResponse.json([])),
    http.get('/api/vehicle-statuses', () => HttpResponse.json([])),
    http.get('/api/etb-snippets', () => HttpResponse.json([])),
    http.get('/api/symbol-terms', () => HttpResponse.json([])),
    http.get('/api/unit-types', () => HttpResponse.json([])),
    http.get('/api/unit-templates', () => HttpResponse.json([])),
    http.get('/api/catering-templates', () => HttpResponse.json([])),
    http.get('/api/keyword-suggestions', () => HttpResponse.json([])),
    http.get('/api/incident-templates', () => HttpResponse.json([])),
    http.get('/api/external-agencies', () => HttpResponse.json([])),
    http.get('/api/talk-groups', () => HttpResponse.json([])),
    http.get('/api/helper-devices', () => HttpResponse.json([])),
    http.get('/api/helper-devices/invitations', () => HttpResponse.json(null)),
    http.get('/api/command-roles', () => HttpResponse.json([])),
    http.get('/api/incident-roles', () => HttpResponse.json([])),
    http.get('/api/incident-roles/catalog', () => HttpResponse.json({ version: 1, groups: [] })),
    http.get('/api/shift-models', () => HttpResponse.json([])),
    http.get('/api/accommodation-guidelines', () => HttpResponse.json({ stand: '', werte: [] })),
    http.get('/api/organization', () =>
      HttpResponse.json({ id: 1, name: 'Muster', tz_organisation: 'feuerwehr' }),
    ),
  );
}

const STAMMDATEN = adminGruppen.find((g) => g.key === 'stammdaten')!.sektionen;

describe('adminNav — Seitenkopf trägt den Registry-Titel', () => {
  it('deckt alle zweiundzwanzig Stammdaten-Sektionen ab', () => {
    // Ohne diese Zahl wäre die Schleife darunter auch bei leerer Menge grün.
    expect(STAMMDATEN).toHaveLength(22);
  });

  it.each(STAMMDATEN.map((s) => [s.label, s.element] as const))(
    'Sektion %s trägt ihren Registry-Titel im Seitenkopf',
    async (label, element) => {
      stammdatenHandler();
      // Data Router: Formularseiten tragen den Verlassen-Schutz (`useBlocker`, LFH-979).
      renderMitProviders(element, { datenRouter: true });
      // Der Kopf von `AdminPage` ist ein h1.
      expect(await screen.findByRole('heading', { level: 1, name: label })).toBeInTheDocument();
    },
  );

  it('legt die Primäraktion einer Katalog-Sektion in den Kopf-Slot', async () => {
    stammdatenHandler();
    renderMitProviders(<FahrzeugeTab />);
    const knopf = await screen.findByRole('button', { name: 'Fahrzeug anlegen' });
    /** Nur diese Aussage diskriminiert: „Knopf vor Tabelle" wäre auch ohne Kopf-Slot grün. */
    expect(knopf.closest('[data-lfh="adminpage-aktionen"]')).not.toBeNull();
  });
});
