import { expect, type Locator, type Page } from '@playwright/test';
import { einheitMitZuordnungen, type SperrRolle } from './einheit-fixture';
import { wechsleZuRolle } from './rollen-kern';

/**
 * Sperrzweig der Kräfte-Seiten (LLH-1462): ein NACHBARMODUL per Einsatz-Override gesperrt
 * (`benoetigte_rolle: 'admin'`, `e2e/AGENTS.md`, LFH-820), gemessen in Gate 3
 * (`gate3-trefflaeche.spec.ts`) und `fokus-verdeckung.spec.ts` wie die Einheit-Ansicht
 * (`seedEinheitPersonalGesperrt`). Der Admin ist nie gesperrt; er sät, Beobachter und
 * Führungspersonal messen.
 *
 * Jede Seite trägt ihren Grund sichtbar („Modul … gesperrt“) und fragt die gesperrte Liste gar
 * nicht ab. Beides ist Vorbedingung jeder Messung: ohne Grund mäße der Test den freien Zweig,
 * mit 403 einen Abruffehler.
 */

export type KraefteModul = 'personal' | 'einheiten' | 'fahrzeuge' | 'auftraege';

export interface KraefteSperre {
  einsatzId: string;
  brId: number;
  /** 403-Antworten der Einsatz-API seit dem Rollenwechsel, als „METHODE /pfad“. */
  verboten: string[];
}

/** BR-Name und Namen der Kräfte aus {@link einheitMitZuordnungen}. */
export const SPERR_NAMEN = {
  br: 'BR Gate3 Sperre',
  fahrzeuge: ['Florian 446', 'Florian 446 frei'],
} as const;

/**
 * Sät einen Einsatz mit Einheit, Fahrzeugen und Personal ({@link einheitMitZuordnungen}), einem
 * Auftrag an die Einheit, einer zweiten Einheit in einem aktiven Bereitstellungsraum, sperrt
 * `module` und wechselt im selben Kontext auf `rolle`. Danach zählt `verboten` jede 403.
 */
export async function seedKraefteGesperrt(
  page: Page,
  module: readonly KraefteModul[],
  rolle: SperrRolle,
): Promise<KraefteSperre> {
  const { pfad } = await einheitMitZuordnungen(page);
  const einsatzId = pfad.split('/')[2];
  const einheitId = Number(pfad.split('/')[4]);
  const basis = `/api/incidents/${einsatzId}`;
  const post = async (ziel: string, data: unknown): Promise<number> => {
    const antwort = await page.request.post(`${basis}/${ziel}`, { data });
    expect(antwort.ok(), `${ziel}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  await post('tasks', {
    auftrag_text: 'Deich sichern',
    empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: einheitId }],
  });
  const zweite = await post('units', { name: 'Zweitzug 446' });
  const brId = await post('staging-areas', {
    bezeichnung: SPERR_NAMEN.br,
    standort: 'Sportplatz',
  });
  // Belegen geht nur im aktiven Raum (sonst 422).
  const aktiv = await page.request.post(`${basis}/staging-areas/${brId}/status`, {
    data: { status: 'aktiv' },
  });
  expect(aktiv.ok(), `BR aktiv: ${aktiv.status()} ${await aktiv.text()}`).toBe(true);
  await post(`staging-areas/${brId}/occupancy`, {
    objekt_typ: 'einheit',
    objekt_id: zweite,
    art: 'eintritt',
  });
  for (const modul of module) {
    const sperre = await page.request.put(`${basis}/module-overrides/${modul}`, {
      data: { sichtbar: true, benoetigte_rolle: 'admin' },
    });
    // Ein still gescheitertes Seeding mäße den freien Zweig — grün durch Nichtstun.
    expect(sperre.ok(), `Override ${modul}: ${sperre.status()} ${await sperre.text()}`).toBe(true);
  }
  await wechsleZuRolle(page, rolle, einsatzId);
  const verboten: string[] = [];
  page.on('response', (antwort) => {
    const url = new URL(antwort.url());
    // Nur Listen des Einsatzes: andere 403 (etwa Org-Einstellungen) sind nicht Gegenstand.
    if (antwort.status() === 403 && url.pathname.startsWith(`${basis}/`)) {
      verboten.push(`${antwort.request().method()} ${url.pathname}`);
    }
  });
  return { einsatzId, brId, verboten };
}

/** Ein Bedienziel des Sperrzweigs: `ziel` wird gemessen, `fokus` ist der Tabulatorstopp. */
export interface SperrZiel {
  name: string;
  ziel: Locator;
  /** Fehlt bei gesperrten Zielen: sie sind sichtbar, aber kein Tabulatorstopp. */
  fokus?: Locator;
  gesperrt?: boolean;
  /** Mehrfach stehende Ziele (`alleHaltenStufe`): die Mindestzahl. */
  mindestens?: number;
  /** Mindestzahl der Tabulatorstopps, wenn ein Teil der Ziele gesperrt steht. */
  fokusMindestens?: number;
  /**
   * Nur in diesen Dichtestufen als Ziel auf der Seite: ein Nebenweg des Seitenkopfs steht in 48 / 72
   * im Menü „Weitere“ (LLH-1786), dort misst ihn `gate3-trefflaeche.spec.ts` als Menüeintrag.
   */
  nurIn?: readonly string[];
}

export interface SperrSeite {
  name: string;
  pfad: (s: KraefteSperre) => string;
  /** Der sichtbare Grund; Datenanker und Vorbedingung zugleich. */
  grund: (page: Page) => Locator;
  /** Die Ziele, die der Rolle im Sperrzweig bleiben. */
  ziele: (page: Page, rolle: SperrRolle) => SperrZiel[];
}

export interface SperrSzenario {
  name: string;
  module: readonly KraefteModul[];
  seiten: SperrSeite[];
}

const main = (page: Page) => page.getByRole('main');

/**
 * Ansicht und Fragezeile der Seite Kräfte (LLH-2540), dazu „In Lagebericht übernehmen“
 * (schreibend). Eine Frage ohne lesbare Quelle steht gesperrt; mindestens „Erwartet“ bleibt.
 */
function meldebildZiele(berichtGesperrt: boolean) {
  return (page: Page, rolle: SperrRolle): SperrZiel[] => {
    const ansicht = page.locator('[data-lfh="seitenkopf-aktionen"] [data-lfh="segmentleiste"]');
    // Fükw sechs Fragen, in 48 / 72 die Tablet-Form mit drei Feldern (LLH-2544): je ein Knopf.
    const fragen = page.locator('[data-lfh="fragezeile"] > button');
    const ziele: SperrZiel[] = [
      {
        name: 'Ansichts-Segment',
        ziel: ansicht.locator('button'),
        // Roving Tabindex der Radiogruppe: nur das gewählte Segment ist Tabulatorstopp.
        fokus: ansicht.locator('button[aria-checked="true"]'),
        mindestens: 3,
        fokusMindestens: 1,
      },
      {
        name: 'Frage der Fragezeile',
        ziel: fragen,
        fokus: page.locator('[data-lfh="fragezeile"] > button:not([disabled])'),
        mindestens: 3,
        fokusMindestens: 1,
      },
    ];
    if (rolle === 'fuehrungspersonal') {
      // Nebenweg des Kopfs (LLH-1786): gesperrt mit dem Grund im Namen, in 48 / 72 im Menü.
      const bericht = page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: /^In Lagebericht übernehmen/ });
      ziele.push({
        name: '„In Lagebericht übernehmen“',
        ziel: bericht,
        nurIn: ['kompakt'],
        ...(berichtGesperrt ? { gesperrt: true } : { fokus: bericht }),
      });
    }
    return ziele;
  };
}

/** Der Meldebild-Link der Stärke im Seitenkopf über Fahrzeugliste und Tableau (LLH-1786). */
function verdichtungsLink(page: Page): SperrZiel {
  const link = page
    .locator('[data-lfh="seitenkopf"] [data-lfh="verdichtung-meta"]')
    .getByRole('link', { name: 'Kräfte', exact: true });
  return { name: 'Verdichtungszeile „Kräfte“', ziel: link, fokus: link };
}

const meldebild = (grund: (page: Page) => Locator, berichtGesperrt: boolean): SperrSeite => ({
  name: 'Kräfte',
  pfad: (s) => `/einsaetze/${s.einsatzId}/kraefteuebersicht`,
  grund,
  ziele: meldebildZiele(berichtGesperrt),
});

/** Die Sperrzweige je gesperrtem Modul (LLH-1462). */
export const SPERR_SZENARIEN: SperrSzenario[] = [
  {
    name: 'Personal',
    module: ['personal'],
    seiten: [
      meldebild(
        (page) =>
          page.locator('[data-lfh="meldebild-sperre"]', { hasText: 'Modul Personal gesperrt' }),
        true,
      ),
      {
        name: 'Fahrzeuge',
        pfad: (s) => `/einsaetze/${s.einsatzId}/fahrzeuge`,
        grund: (page) => page.locator('[data-lfh="besatzung-sperre"]').first(),
        ziele: (page) => {
          const details = main(page).getByRole('button', { name: /^Details zu Florian 446/ });
          return [
            { name: '„Details zu …“', ziel: details, fokus: details, mindestens: 2 },
            verdichtungsLink(page),
          ];
        },
      },
    ],
  },
  {
    name: 'Einheiten',
    module: ['einheiten'],
    seiten: [
      meldebild(
        (page) =>
          // Die Frage „Wer ist frei“ steht auf „—“ und nennt den Grund (LLH-2540); sie steht
          // auch in der Tablet-Form (LLH-2544) in der Zeile.
          page.locator('[data-lfh="frage"][data-frage="frei"]', {
            hasText: 'Einheiten nicht freigegeben',
          }),
        true,
      ),
      {
        name: 'FMS-Tableau',
        pfad: (s) => `/einsaetze/${s.einsatzId}/fahrzeuge?ansicht=tableau`,
        grund: (page) =>
          page
            .getByRole('region', { name: 'FMS-Tableau' })
            .getByText(/^Modul Einheiten gesperrt · /),
        ziele: (page, rolle) => {
          const ziele = [verdichtungsLink(page)];
          if (rolle === 'fuehrungspersonal') {
            const status = page
              .getByRole('region', { name: 'FMS-Tableau' })
              .getByRole('button', { name: /^Status von Florian 446.* ändern$/ });
            ziele.push({ name: 'Statusknopf', ziel: status, fokus: status, mindestens: 2 });
          }
          return ziele;
        },
      },
      {
        name: 'Bereitstellungsräume',
        pfad: (s) => `/einsaetze/${s.einsatzId}/bereitstellungsraeume/liste`,
        grund: (page) => page.locator('[data-lfh="br-staerke-gesperrt"]'),
        ziele: (page) => {
          const link = main(page).getByRole('link', { name: SPERR_NAMEN.br, exact: true });
          return [{ name: 'Raum-Link', ziel: link, fokus: link }];
        },
      },
      {
        name: 'Ablösung',
        pfad: (s) => `/einsaetze/${s.einsatzId}/abloesung`,
        grund: (page) => page.locator('[data-lfh="abloesung-sperre"]'),
        ziele: (page) => [
          {
            name: '„Schicht beginnen“',
            ziel: page
              .locator('[data-lfh="seitenkopf-aktionen"]')
              .getByRole('button', { name: 'Schicht beginnen', exact: true }),
            gesperrt: true,
          },
          {
            name: 'Ansichts-Segment',
            // „Ohne Schicht“ steht gesperrt; gemessen werden alle drei.
            ziel: page.locator(
              '[data-lfh="abloesung-werkzeugzeile"] [data-lfh="segmentleiste"] button',
            ),
            // Roving Tabindex der Radiogruppe: nur das gewählte Segment ist Tabulatorstopp.
            fokus: page.locator(
              '[data-lfh="abloesung-werkzeugzeile"] [data-lfh="segmentleiste"] button[aria-checked="true"]',
            ),
            mindestens: 3,
            fokusMindestens: 1,
          },
        ],
      },
    ],
  },
  {
    name: 'Einheiten und Fahrzeuge',
    module: ['einheiten', 'fahrzeuge'],
    seiten: [
      {
        name: 'Bereitstellungsraum',
        pfad: (s) => `/einsaetze/${s.einsatzId}/bereitstellungsraeume/${s.brId}`,
        grund: (page) =>
          page.locator('[data-lfh="br-kraefte-sperre"]', {
            hasText: 'Module Einheiten und Fahrzeuge gesperrt',
          }),
        ziele: (page, rolle) => {
          const verlauf = page.getByRole('button', {
            name: `Verlauf des Bereitstellungsraums ${SPERR_NAMEN.br}`,
          });
          const ziele: SperrZiel[] = [
            { name: 'Klappkopf „Verlauf“', ziel: verlauf, fokus: verlauf },
          ];
          if (rolle === 'fuehrungspersonal') {
            const eintreffen = page.getByRole('button', { name: 'Eintreffen buchen' });
            ziele.push({ name: '„Eintreffen buchen“', ziel: eintreffen, fokus: eintreffen });
          }
          return ziele;
        },
      },
    ],
  },
  {
    name: 'Aufträge',
    module: ['auftraege'],
    seiten: [
      meldebild(
        // Je Karte in der Lagezeile statt des Auftrags (LLH-2540).
        (page) =>
          page
            .locator('[data-lfh="kraefte-tafel"]')
            .getByText('Modul Aufträge gesperrt', { exact: true })
            .first(),
        false,
      ),
    ],
  },
];

/** Grund sichtbar, kein 403 beim Laden: erst danach misst ein Test den Sperrzweig. */
export async function sperrzweigSteht(page: Page, seite: SperrSeite, s: KraefteSperre) {
  await expect(seite.grund(page), `Vorbedingung ${seite.name}: Grund sichtbar`).toBeVisible();
  expect(s.verboten, `Vorbedingung ${seite.name}: keine gesperrte Liste abgefragt`).toEqual([]);
}
