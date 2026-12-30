import type { Page } from '@playwright/test';
import { anmelden, expect, fotografiere, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Anbindungen“ (`docs/anwender/kapitel/anbindungen.md`), Abschnitt Adapter.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep anbindungen`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   adapter-liste.png       frontend/src/pages/einstellungen/AdapterPaneel.tsx
 *   adapter-pruefung.png    frontend/src/pages/einstellungen/AdapterAnsicht.tsx (Paneel
 *                           „Zustand“ mit Ergebnis von „Verbindung prüfen“)
 *   geheimnis-ersetzen.png  frontend/src/components/Geheimfeld.tsx im Paneel „Geheimnisse“ der
 *                           Ansicht
 *   adapter-webhook.png     frontend/src/pages/einstellungen/AdapterWebhook.tsx (Paneel „Webhook“
 *                           eines Divera-Adapters, LLH-2669)
 *   divera-fahrzeuge.png    frontend/src/pages/einstellungen/AdapterDiveraFahrzeuge.tsx (Paneel
 *                           „Fahrzeuge“ der Art „Divera 24/7 · Fahrzeugstatus“, LLH-2670)
 *   divera-rueckmeldungen.png frontend/src/einsatzvorschlag/EinsatzvorschlagBand.tsx mit
 *                           `DiveraZahlen.tsx` (Rückmeldungen am Vorschlag, LLH-2739)
 *   divera-verfuegbarkeit.png frontend/src/einsatzvorschlag/DiveraZahlen.tsx (Paneel
 *                           „Verfügbarkeit“ auf „Einsätze“, LLH-2739)
 *
 * HERMETISCH: Noch kennt kein Server eine Adapterart (`Verzeichnis::produktiv()` ist leer, die
 * erste kommt mit Divera, LLH-1193). Liste, Verlauf und Prüfung kommen deshalb per `page.route`
 * aus Literalen in der Wire-Form von `api/types.generated.ts`, mit der erfundenen Art
 * „Beispiel-Alarmquelle“ (abgestimmt am 22.11.2026, LLH-2018). Die Zeiten hängen an der
 * angehaltenen Uhr.
 */

const KAPITEL = 'anbindungen';
const MIN = 60_000;

/** Zeit im Wire-Format des Servers: UTC ohne Zone (`YYYY-MM-DD HH:MM:SS`). */
function wire(jetzt: Date, minutenVorher: number): string {
  return new Date(jetzt.getTime() - minutenVorher * MIN)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

const ART = {
  code: 'beispiel',
  bezeichnung: 'Beispiel-Alarmquelle',
  felder: [
    { name: 'url', bezeichnung: 'Adresse', typ: 'url', pflicht: true, max: 512 },
    { name: 'standort', bezeichnung: 'Standort-Kennung', typ: 'text', pflicht: false, max: 40 },
  ],
  plaetze: [
    { name: 'token', bezeichnung: 'API-Schlüssel', pflicht: true },
    { name: 'kennwort', bezeichnung: 'Kennwort des Abrufkontos', pflicht: false },
  ],
  intervall_min_s: 30,
  intervall_vorschlag_s: 60,
  http_im_lan: false,
};

function adapter(jetzt: Date) {
  const basis = {
    art: 'beispiel',
    art_bezeichnung: 'Beispiel-Alarmquelle',
    intervall_s: 60,
    lan_erlaubt: false,
    fehlversuche: 0,
    angelegt_at: wire(jetzt, 60 * 24),
    geaendert_at: wire(jetzt, 60 * 20),
    geheimnisse: [
      {
        name: 'token',
        bezeichnung: 'API-Schlüssel',
        pflicht: true,
        is_gesetzt: true,
        gesetzt_at: wire(jetzt, 60 * 20),
        gesetzt_von_name: 'Admin',
        is_unlesbar: false,
      },
      {
        name: 'kennwort',
        bezeichnung: 'Kennwort des Abrufkontos',
        pflicht: false,
        is_gesetzt: false,
        is_unlesbar: false,
      },
    ],
  };
  return [
    {
      ...basis,
      id: 'a1',
      name: 'Alarmquelle Leitstelle',
      einstellungen: { url: 'https://alarm.leitstelle.example/api', standort: 'WA-01' },
      zustand: 'gestoert',
      fehler_seit: wire(jetzt, 14),
      fehlversuche: 3,
      letzter_fehler: { at: wire(jetzt, 5), art: 'zeitueberschreitung' },
      letzter_erfolg_at: wire(jetzt, 19),
      letzte_anzahl: 4,
      naechster_abruf_at: wire(jetzt, -3),
    },
    {
      ...basis,
      id: 'a2',
      name: 'Stammdaten Hilfsorganisation',
      einstellungen: { url: 'https://stamm.example/api' },
      zustand: 'braucht_eingriff',
      angehalten_grund: 'abgelehnt',
      angehalten_at: wire(jetzt, 60 * 10),
      letzter_fehler: { at: wire(jetzt, 60 * 10), art: 'abgelehnt', status: 401 },
      letzter_erfolg_at: wire(jetzt, 60 * 11),
      letzte_anzahl: 112,
    },
    {
      ...basis,
      id: 'a3',
      name: 'Probeabruf Übung',
      einstellungen: { url: 'https://uebung.example/api' },
      zustand: 'aus',
      angehalten_at: wire(jetzt, 60 * 2),
    },
  ];
}

async function stelle(page: Page, jetzt: Date) {
  await page.route('**/api/admin/adapter', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            adapter: adapter(jetzt),
            arten: [ART],
            speicher: 'bereit',
            speicher_fingerabdruck: '7f3a9c21e04b5d86',
          },
        })
      : route.continue(),
  );
  await page.route('**/api/admin/adapter/a1/attempts', (route) =>
    route.fulfill({
      json: [
        {
          at: wire(jetzt, 5),
          probe: false,
          erfolg: false,
          fehler_art: 'zeitueberschreitung',
          dauer_ms: 20000,
        },
        {
          at: wire(jetzt, 9),
          probe: false,
          erfolg: false,
          fehler_art: 'zeitueberschreitung',
          dauer_ms: 20000,
        },
        {
          at: wire(jetzt, 14),
          probe: false,
          erfolg: false,
          fehler_art: 'verbindung',
          dauer_ms: 5003,
        },
        { at: wire(jetzt, 19), probe: false, erfolg: true, dauer_ms: 388, anzahl: 4 },
      ],
    }),
  );
  await page.route('**/api/admin/adapter/a1/check', (route) =>
    route.fulfill({ json: { erfolg: true, dauer_ms: 412, anzahl: 4 } }),
  );
}

/** Ein Divera-Adapter mit Webhook-Adresse (LLH-2669); nur für das Bild des Paneels „Webhook“. */
async function stelleDivera(page: Page, jetzt: Date) {
  const divera = {
    id: 'a4',
    name: 'Divera 24/7',
    art: 'divera',
    art_bezeichnung: 'Divera 24/7',
    intervall_s: 60,
    lan_erlaubt: false,
    fehlversuche: 0,
    angelegt_at: wire(jetzt, 60 * 24),
    geaendert_at: wire(jetzt, 60 * 20),
    einstellungen: {},
    geheimnisse: [
      {
        name: 'accesskey',
        bezeichnung: 'Accesskey',
        pflicht: true,
        is_gesetzt: true,
        gesetzt_at: wire(jetzt, 60 * 20),
        gesetzt_von_name: 'Admin',
        is_unlesbar: false,
      },
    ],
    zustand: 'ok',
    letzter_erfolg_at: wire(jetzt, 2),
    letzte_anzahl: 1,
    naechster_abruf_at: wire(jetzt, -1),
    webhook: {
      angelegt_at: wire(jetzt, 60 * 3),
      angelegt_von_name: 'Admin',
      zuletzt_at: wire(jetzt, 2),
    },
  };
  await page.route('**/api/admin/adapter', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            adapter: [divera],
            arten: [
              {
                code: 'divera',
                bezeichnung: 'Divera 24/7',
                felder: [],
                plaetze: [{ name: 'accesskey', bezeichnung: 'Accesskey', pflicht: true }],
                intervall_min_s: 30,
                intervall_vorschlag_s: 60,
                http_im_lan: false,
                zweck: 'abruf',
                is_alarm: true,
                nimmt_ausloeser: true,
              },
            ],
            speicher: 'bereit',
            speicher_fingerabdruck: '7f3a9c21e04b5d86',
          },
        })
      : route.continue(),
  );
  await page.route('**/api/admin/adapter/a4/attempts', (route) => route.fulfill({ json: [] }));
}

/** Art „Divera 24/7 · Fahrzeugstatus“ (LLH-2670) in der Wire-Form von `AdapterArtAnzeige`. */
const DIVERA_FMS_ART = {
  code: 'divera_fms',
  bezeichnung: 'Divera 24/7 · Fahrzeugstatus',
  felder: [],
  plaetze: [{ name: 'accesskey', bezeichnung: 'System-Accesskey', pflicht: true }],
  intervall_min_s: 15,
  intervall_vorschlag_s: 30,
  http_im_lan: false,
  is_alarm: false,
  zweck: 'abruf',
  nimmt_ausloeser: false,
};

/** Ein Adapter der Art `divera_fms` mit Fahrzeugen aus der Übungslage. */
async function stelleDiveraFms(page: Page, jetzt: Date) {
  await page.route('**/api/admin/adapter', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            adapter: [
              {
                id: 'f1',
                art: 'divera_fms',
                art_bezeichnung: 'Divera 24/7 · Fahrzeugstatus',
                name: 'Divera Fahrzeugstatus',
                einstellungen: {},
                intervall_s: 30,
                lan_erlaubt: false,
                zustand: 'ok',
                fehlversuche: 0,
                letzter_erfolg_at: wire(jetzt, 0),
                letzte_anzahl: 4,
                naechster_abruf_at: wire(jetzt, -0.5),
                angelegt_at: wire(jetzt, 60 * 24),
                geaendert_at: wire(jetzt, 60 * 20),
                geheimnisse: [
                  {
                    name: 'accesskey',
                    bezeichnung: 'System-Accesskey',
                    pflicht: true,
                    is_gesetzt: true,
                    gesetzt_at: wire(jetzt, 60 * 20),
                    gesetzt_von_name: 'Admin',
                    is_unlesbar: false,
                  },
                ],
              },
            ],
            arten: [DIVERA_FMS_ART],
            speicher: 'bereit',
            speicher_fingerabdruck: '7f3a9c21e04b5d86',
          },
        })
      : route.continue(),
  );
  await page.route('**/api/admin/adapter/f1/attempts', (route) =>
    route.fulfill({
      json: [{ at: wire(jetzt, 0), probe: false, erfolg: true, dauer_ms: 214, anzahl: 4 }],
    }),
  );
  const zeile = (
    divera_id: number,
    name: string,
    vehicle_type: string,
    fms: number,
    minuten: number,
    extra: Record<string, unknown> = {},
  ) => ({
    divera_id,
    name,
    vehicle_type,
    vehicle_id: null,
    suggested_vehicle_id: null,
    fms,
    fms_at: wire(jetzt, minuten),
    in_divera: true,
    has_catalog_status: true,
    ...extra,
  });
  await page.route('**/api/admin/adapter/f1/vehicles', (route) =>
    route.fulfill({
      json: {
        divera_vehicles: [
          zeile(75423, 'Rotkreuz Musterstadt 83-1', 'RTW', 3, 4, { vehicle_id: 10 }),
          zeile(75424, 'Rotkreuz Musterstadt 19-1', 'KTW', 2, 38, { suggested_vehicle_id: 11 }),
          zeile(75425, 'Rotkreuz Musterstadt 11-1', 'ELW', 5, 12, {
            vehicle_id: 12,
            has_catalog_status: false,
          }),
          zeile(75426, 'Rotkreuz Musterstadt 46-1', 'GW-San', 6, 60 * 30, { in_divera: false }),
        ],
        vehicles: [
          { id: 10, funkrufname: 'Rotkreuz Musterstadt 83-1', fahrzeugtyp: 'RTW' },
          { id: 11, funkrufname: 'Rotkreuz Musterstadt 19-1', fahrzeugtyp: 'KTW' },
          { id: 12, funkrufname: 'Rotkreuz Musterstadt 11-1', fahrzeugtyp: 'ELW 1' },
          { id: 13, funkrufname: 'Rotkreuz Musterstadt 46-1', fahrzeugtyp: 'GW-San' },
        ],
      },
    }),
  );
}

async function vorbereiten(page: Page): Promise<void> {
  await anmelden(page);
  const jetzt = await uhrAnhalten(page);
  await stelle(page, jetzt);
}

/**
 * Ein Vorschlag aus Divera mit Rückmeldungen und die Verfügbarkeit (LLH-2739), in der Wire-Form
 * von `Einsatzvorschlag` und `DiveraVerfuegbarkeitListe`. Nur Zahlen, Lage aus der Übung.
 */
async function stelleDiveraZahlen(page: Page, jetzt: Date) {
  const vorschlag = {
    id: 41,
    state: 'offen',
    created_at: wire(jetzt, 6),
    last_message_at: wire(jetzt, 4),
    alarmiert_at: wire(jetzt, 6),
    einsatznummer: '2612300041',
    stichwort: 'TH 1',
    meldung: 'ÜBUNG – Starkregen Musterstadt, Keller unter Wasser',
    ort: { strasse: 'Hauptstraße', hausnummer: '1', plz: '12345', gemeinde: 'Musterstadt' },
    ort_zeile: 'Hauptstraße 1, 12345 Musterstadt',
    einsatzmittel: [],
    zusatz: [],
    is_test: false,
    hint_earlier: false,
    message_count: 2,
    source: { kind: 'adapter', access_id: 'a4', name: 'Divera Wache 1', profile: 'divera' },
    rueckmeldungen: {
      status: [
        { name: 'Komme', anzahl: 8 },
        { name: 'Später', anzahl: 3 },
        { name: 'Nicht', anzahl: 1 },
      ],
      beantwortet: 12,
      alarmiert: 40,
      geaendert_at: wire(jetzt, 1),
    },
  };
  await page.route('**/api/incident-suggestions', (route) =>
    route.fulfill({ json: { items: [vorschlag] } }),
  );
  await page.route('**/api/availability', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            adapter_id: 'a4',
            name: 'Divera Wache 1',
            verfuegbarkeit: {
              status: [
                { name: 'Verfügbar', anzahl: 14 },
                { name: 'Bedingt verfügbar', anzahl: 5 },
                { name: 'Nicht verfügbar', anzahl: 9 },
              ],
              qualifikationen: [
                { name: 'Sanitäter', anzahl: 6 },
                { name: 'Rettungssanitäter', anzahl: 4 },
                { name: 'Notfallsanitäter', anzahl: 2 },
              ],
              geaendert_at: wire(jetzt, 3),
            },
          },
        ],
      },
    }),
  );
}

test.describe('anbindungen', () => {
  test('Paneel „Adapter“', async ({ page }) => {
    await vorbereiten(page);
    await page.goto('/admin/einstellungen/anbindungen');
    const paneel = page.getByRole('region', { name: 'Adapter', exact: true });
    await expect(paneel.getByRole('link', { name: 'Alarmquelle Leitstelle' })).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'adapter-liste');
  });

  test('Ansicht mit Prüfergebnis', async ({ page }) => {
    await vorbereiten(page);
    await page.goto('/admin/einstellungen/anbindungen/adapter/a1');
    await page.getByRole('button', { name: 'Verbindung prüfen' }).click();
    await expect(page.locator('[data-lfh="adapter-pruefung"]')).toBeVisible();
    await expect(page.locator('[data-lfh="adapter-versuch"]').first()).toBeVisible();
    await fotografiere(
      page.getByRole('region', { name: 'Zustand', exact: true }),
      KAPITEL,
      'adapter-pruefung',
    );
  });

  test('Geheimnis ersetzen', async ({ page }) => {
    await vorbereiten(page);
    await page.goto('/admin/einstellungen/anbindungen/adapter/a1');
    const paneel = page.getByRole('region', { name: 'Geheimnisse' });
    await paneel.getByRole('button', { name: 'Ersetzen' }).click();
    await expect(paneel.getByLabel('Neuer Wert für API-Schlüssel')).toBeFocused();
    await fotografiere(paneel, KAPITEL, 'geheimnis-ersetzen');
  });

  test('Paneel „Webhook“', async ({ page }) => {
    await anmelden(page);
    const jetzt = await uhrAnhalten(page);
    await stelleDivera(page, jetzt);
    await page.goto('/admin/einstellungen/anbindungen/adapter/a4');
    const paneel = page.getByRole('region', { name: 'Webhook', exact: true });
    await expect(paneel.getByText('Zuletzt aufgerufen')).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'adapter-webhook');
  });

  test('Paneel „Fahrzeuge“ (Divera 24/7 · Fahrzeugstatus)', async ({ page }) => {
    await anmelden(page);
    const jetzt = await uhrAnhalten(page);
    await stelleDiveraFms(page, jetzt);
    await page.goto('/admin/einstellungen/anbindungen/adapter/f1');
    const paneel = page.getByRole('region', { name: 'Fahrzeuge', exact: true });
    await expect(paneel.locator('[data-lfh="divera-fahrzeug"]')).toHaveCount(4);
    await expect(paneel.locator('[data-lfh="divera-vorschlag"]')).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'divera-fahrzeuge');
  });

  test('Rückmeldungen und Verfügbarkeit aus Divera auf „Einsätze“', async ({ page }) => {
    await anmelden(page);
    const jetzt = await uhrAnhalten(page);
    await stelleDiveraZahlen(page, jetzt);
    await page.goto('/einsaetze');
    const band = page.locator('[data-lfh="einsatzvorschlag-band"]');
    await expect(band.locator('[data-lfh="divera-rueckmeldungen"]')).toBeVisible();
    await fotografiere(band, KAPITEL, 'divera-rueckmeldungen');
    const paneel = page.locator('[data-lfh="divera-verfuegbarkeit"]');
    await expect(paneel.getByRole('group', { name: 'Verfügbarkeit' })).toBeVisible();
    await fotografiere(paneel, KAPITEL, 'divera-verfuegbarkeit');
  });
});
