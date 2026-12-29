import { expect, type Locator, type Page } from '@playwright/test';
import { wechsleZuRolle } from './rollen-kern';

/** Dieselben belegten Zuordnungen für Fokus- und Treffflächenmessung. */
export async function einheitMitZuordnungen(page: Page) {
  async function post(pfad: string, data: unknown): Promise<number> {
    const antwort = await page.request.post(pfad, { data });
    expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  }
  const einsatzId = await post('/api/incidents', { bezeichnung: `E2E 446 ${Date.now()}` });
  const basis = `/api/incidents/${einsatzId}`;
  const einheitId = await post(`${basis}/units`, { name: 'Messzug 446' });
  const namen = { personal: 'Messperson 446', fahrzeug: 'Florian 446', material: 'Messkiste 446' };
  const zugeordnet: Record<string, number> = {};
  // Modulschlüssel deutsch, Pfadsegment englisch (ADR-0085).
  for (const [modul, segment, adhoc] of [
    ['personal', 'personnel', { name: namen.personal }],
    ['fahrzeuge', 'vehicles', { funkrufname: namen.fahrzeug }],
    ['material', 'material', { bezeichnung: namen.material }],
  ] as const) {
    // Zwei Einträge je Art: einer zugeordnet, einer im freien Auswahlpool.
    for (const frei of [false, true]) {
      const id = await post(`${basis}/${segment}`, {
        adhoc: Object.fromEntries(
          Object.entries(adhoc).map(([k, v]) => [k, `${v}${frei ? ' frei' : ''}`]),
        ),
        // Material bekommt seinen Ort beim Disponieren (LLH-1225, ein Schreibweg), nicht über die
        // Einheiten-Route.
        ...(modul === 'material' ? { menge: 3, ...(frei ? {} : { einheit_id: einheitId }) } : {}),
      });
      if (!frei && modul === 'material') {
        zugeordnet[modul] = id;
      } else if (!frei) {
        const antwort = await page.request.put(`${basis}/units/${einheitId}/${segment}/${id}`);
        expect(antwort.ok(), `Zuordnung ${modul}: ${await antwort.text()}`).toBeTruthy();
        zugeordnet[modul] = id;
      }
    }
  }
  // Die Person sitzt auf dem Fahrzeug: Fahrzeug- und Personenzeile stehen direkt untereinander.
  const besatzung = await page.request.put(
    `${basis}/vehicles/${zugeordnet.fahrzeuge}/crew/${zugeordnet.personal}`,
  );
  expect(besatzung.ok(), `Besatzung: ${await besatzung.text()}`).toBeTruthy();
  return { pfad: `/einsaetze/${einsatzId}/einheiten/${einheitId}`, namen };
}

/**
 * Wer den Sperrzweig der Einheit-Ansicht sieht (LLH-1270): der Beobachter nach der Regel LFH-820
 * (`e2e/AGENTS.md`), dazu das Führungspersonal, weil die Sperre hier auch Schreibziele ändert
 * (flache Liste mit dem ⋮ „Aus Einheit lösen“, „Person zuordnen …“ gesperrt mit Grund).
 */
export type SperrRolle = 'beobachter' | 'fuehrungspersonal';

/**
 * Dieselben Zuordnungen wie {@link einheitMitZuordnungen}, dazu das Modul Personal per
 * Einsatz-Override gesperrt (`benoetigte_rolle: 'admin'`, `e2e/AGENTS.md`, LFH-820). Gesät wird
 * als Admin, der nie gesperrt ist; danach wechselt die Sitzung im selben Kontext auf `rolle`.
 * Die Besatzung fehlt dann, die Ansicht zeigt „Ohne Besatzung · Modul Personal gesperrt“
 * (LLH-1036 D5, Spec `einheit-ansicht`).
 */
export async function seedEinheitPersonalGesperrt(page: Page, rolle: SperrRolle) {
  const { pfad, namen } = await einheitMitZuordnungen(page);
  const einsatzId = pfad.split('/')[2];
  const sperre = await page.request.put(`/api/incidents/${einsatzId}/module-overrides/personal`, {
    data: { sichtbar: true, benoetigte_rolle: 'admin' },
  });
  // Ein still gescheitertes Seeding mäße den freien Zweig — grün durch Nichtstun.
  expect(sperre.ok(), `Override Personal: ${sperre.status()} ${await sperre.text()}`).toBe(true);
  await wechsleZuRolle(page, rolle, einsatzId);
  return { pfad, namen };
}

/**
 * Reiter des Arbeitsplatzes der Einheit (LLH-2542): Besatzung (Vorwahl), Angaben (Kopf, Funk,
 * Zeichen, Auflösen), Material, Zeitachse. Besuchte Reiter bleiben eingehängt, aber verborgen;
 * messen und bedienen lässt sich nur der gezeigte.
 */
export type EinheitReiter = 'Besatzung' | 'Angaben' | 'Material' | 'Zeitachse';

/** Zeigt `reiter` und wartet, bis er gewählt ist. */
export async function zeigeReiter(page: Page, reiter: EinheitReiter): Promise<void> {
  const tab = page
    .getByRole('main')
    .getByRole('tablist', { name: 'Bereich der Einheit' })
    .getByRole('tab', { name: reiter, exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Wechselt nur, wenn ein anderer Reiter gebraucht wird; `start` ist der gerade gezeigte. */
export function reiterWechsler(page: Page, start: EinheitReiter) {
  let aktuell = start;
  return async (reiter: EinheitReiter) => {
    if (reiter === aktuell) return;
    await zeigeReiter(page, reiter);
    aktuell = reiter;
  };
}

export function zuordnungsKarte(page: Page, titel: string): Locator {
  return page
    .getByRole('main')
    .locator('[data-lfh="paneel"]')
    .filter({
      has: page.getByRole('heading', { name: titel, exact: true }),
    });
}

/**
 * Die Angaben der Einheit-Ansicht (LLH-1036): Kopf, Funk und Zeichen, je an ihrer Zeile. Ohne
 * Klick steht kein Eingabefeld da; das Bedienziel ist der Zeilenauslöser „… bearbeiten“ (gefüllt)
 * bzw. „… eintragen“ (leer).
 */
export const ANGABEN = [
  'Name',
  'Typ',
  'Funkrufname',
  'Abschnitt',
  'Über-Einheit',
  'Einheitsführer',
  'Soll-Stärke',
  'Bemerkung',
  'Sprechgruppen',
  // LLH-1134: Funk und Telefon getrennt; die typisierte Liste ersetzt Kommunikationsmittel und
  // Erreichbarkeit.
  'Telefon und weitere Verbindungen',
  'Fachaufgabe',
  'Organisation',
] as const;

/** Zeilenauslöser einer Angabe, gleich ob sie gefüllt oder leer ist. */
export function zeilenAusloeser(page: Page, angabe: string): Locator {
  return page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${angabe} (bearbeiten|eintragen)$`) });
}

/**
 * Die Zeilenauslöser der Angaben. `ohneNamen`: ohne Freigabe Personal fehlen die Namen der
 * Besatzung, den Einheitsführer zu wählen geht dann nicht (LLH-2694); seine Zeile ist kein Ziel.
 */
export function kopfFelder(
  page: Page,
  { ohneNamen = false }: { ohneNamen?: boolean } = {},
): { name: string; huelle: Locator; fokus: Locator }[] {
  const angaben = ohneNamen ? ANGABEN.filter((a) => a !== 'Einheitsführer') : ANGABEN;
  return angaben.map((name) => {
    const ausloeser = zeilenAusloeser(page, name);
    return { name, huelle: ausloeser, fokus: ausloeser };
  });
}

/**
 * Die Bedienziele der Zuordnungen (LLH-1036 Teil II): im Paneel „Fahrzeuge und Besatzung“ das
 * Menü der Person, die FMS-Wahl und das ⋮ des Fahrzeugs („Aus Einheit lösen“, LLH-1722) und die beiden
 * Auswahlfelder, im Paneel „Material“ Lösen und Auswahl. `reihen` sind benachbarte Ziele (auf
 * einer Zeile oder Zeile über Zeile), `stapel` je Paneel die letzte Zeilenaktion über dem ersten
 * Auswahlfeld. `uebernehmen` ist „Personal der Einheit übernehmen“ (LLH-1267): hier gesperrt, weil
 * die einzige Kraft der Einheit schon sitzt; es hält die Trefffläche, ist aber kein Tabulatorstopp
 * und steht deshalb nicht unter `ziele`.
 */
export function zuordnungsZiele(
  page: Page,
  namen: { personal: string; fahrzeug: string; material: string },
) {
  const B: EinheitReiter = 'Besatzung';
  const M: EinheitReiter = 'Material';
  const besatzung = zuordnungsKarte(page, 'Fahrzeuge und Besatzung');
  const material = zuordnungsKarte(page, 'Material');
  const fahrzeugZeile = besatzung.getByRole('group', { name: `Fahrzeug ${namen.fahrzeug}` });
  const fmsStatus = fahrzeugZeile.getByRole('button', {
    name: `Status von ${namen.fahrzeug} ändern`,
  });
  // „Aus Einheit lösen“ steht seit LLH-1722 im ⋮ des Fahrzeugs; das ⋮ ist das Bedienziel.
  const fahrzeugMenue = fahrzeugZeile.getByRole('button', {
    name: `Aktionen zu Fahrzeug ${namen.fahrzeug}`,
    exact: true,
  });
  const uebernehmen = fahrzeugZeile.getByRole('button', {
    name: 'Personal der Einheit übernehmen',
  });
  const personMenue = besatzung.getByRole('button', {
    name: `Aktionen zu Person ${namen.personal}`,
  });
  const personZuordnen = besatzung.getByRole('combobox', { name: 'Person zuordnen' });
  const fahrzeugZuordnen = besatzung.getByRole('combobox', { name: 'Fahrzeug zuordnen' });
  // Der Baustein Material am Ort nennt den Posten im Namen. Bietet die Zeile „Ausgeben“, steht
  // „Lösen“ im ⋮ (LLH-1924): Bedienziele sind dann „Messkiste 446 ausgeben“ und das ⋮.
  const materialAusgeben = material.getByRole('button', { name: `${namen.material} ausgeben` });
  const materialMenue = material.getByRole('button', { name: `Aktionen zu ${namen.material}` });
  const materialZuordnen = material.getByRole('combobox', { name: 'Material zuordnen' });
  /** Die Hülle des antd-Felds: sie ist das Bedienziel, nicht das innere Eingabefeld. */
  const huelle = (feld: Locator) =>
    feld.locator(
      'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ant-select ")][1]',
    );
  return {
    uebernehmen,
    ziele: [
      { name: 'Person: Aktionen', ziel: personMenue, fokus: personMenue, reiter: B },
      { name: 'Fahrzeug: Status', ziel: fmsStatus, fokus: fmsStatus, reiter: B },
      { name: 'Fahrzeug: Aktionen', ziel: fahrzeugMenue, fokus: fahrzeugMenue, reiter: B },
      {
        name: 'Person zuordnen',
        ziel: huelle(personZuordnen),
        fokus: personZuordnen,
        reiter: B,
      },
      {
        name: 'Fahrzeug zuordnen',
        ziel: huelle(fahrzeugZuordnen),
        fokus: fahrzeugZuordnen,
        reiter: B,
      },
      { name: 'Material ausgeben', ziel: materialAusgeben, fokus: materialAusgeben, reiter: M },
      { name: 'Material: Aktionen', ziel: materialMenue, fokus: materialMenue, reiter: M },
      {
        name: 'Material zuordnen',
        ziel: huelle(materialZuordnen),
        fokus: materialZuordnen,
        reiter: M,
      },
    ],
    zeilen: [
      {
        name: 'Fahrzeugzeile',
        zeile: besatzung.locator('[data-lfh="einheit-fahrzeug"]'),
        reiter: B,
      },
      { name: 'Personenzeile', zeile: besatzung.locator('[data-lfh="einheit-person"]'), reiter: B },
      {
        name: 'Materialzeile',
        zeile: material.locator('[data-lfh="material-am-ort-zeile"]'),
        reiter: M,
      },
    ],
    /** Alle Nachbarn stehen im Reiter Besatzung. */
    reihen: [
      [fmsStatus, uebernehmen],
      [uebernehmen, fahrzeugMenue],
      [huelle(personZuordnen), huelle(fahrzeugZuordnen)],
      // Zeile über Zeile: Funkrufname über dem Namen der Person, ⋮ des Fahrzeugs über ihrem Menü.
      [
        fahrzeugZeile.getByRole('link', { name: namen.fahrzeug }),
        besatzung.getByRole('link', { name: namen.personal }),
      ],
      [fahrzeugMenue, personMenue],
    ],
    stapel: [
      {
        name: 'Fahrzeuge und Besatzung',
        aktion: personMenue,
        auswahl: huelle(personZuordnen),
        reiter: B,
      },
      { name: 'Material', aktion: materialMenue, auswahl: huelle(materialZuordnen), reiter: M },
    ],
  };
}

/**
 * Datenanker aller drei Reiter mit Bedienzielen, in der Folge Besatzung (Vorwahl) → Material →
 * Angaben. Danach ist „Angaben“ gezeigt; Besatzung und Material bleiben eingehängt.
 */
export async function detailBereit(page: Page) {
  await expect(page.getByRole('heading', { name: 'Messzug 446', exact: true })).toBeVisible();
  // Datenanker: die Besatzung steht erst, wenn Personal- und Fahrzeugliste geladen sind.
  await zeigeReiter(page, 'Besatzung');
  const besatzung = zuordnungsKarte(page, 'Fahrzeuge und Besatzung');
  await expect(besatzung.getByRole('group', { name: 'Fahrzeug Florian 446' })).toBeVisible();
  await expect(
    besatzung.getByRole('button', { name: 'Aktionen zu Person Messperson 446' }),
  ).toHaveCount(1);
  await zeigeReiter(page, 'Material');
  await expect(
    zuordnungsKarte(page, 'Material').getByRole('button', { name: 'Aktionen zu Messkiste 446' }),
  ).toHaveCount(1);
  await zeigeReiter(page, 'Angaben');
  await expect(zeilenAusloeser(page, 'Name')).toHaveAccessibleDescription('Messzug 446');
}

/**
 * Datenanker und Vorbedingungen des Sperrzweigs (LLH-1270). Erst stehen die Mitglieder (flach aus
 * dem Einheit-DTO), dann trägt die Vorbedingung: der Hinweis „Ohne Besatzung · Modul Personal
 * gesperrt“, keine Besatzungsgruppe, kein Link ins gesperrte Modul; beim Führungspersonal dazu
 * „Person zuordnen …“ gesperrt mit Grund. Ignoriert die Ansicht die Sperre, fragt sie die Liste ab,
 * erhält 403 und zeigt keinen Hinweis — rot an dieser Stelle.
 */
export async function checkGesperrtReady(page: Page, rolle: SperrRolle) {
  await expect(page.getByRole('heading', { name: 'Messzug 446', exact: true })).toBeVisible();
  await zeigeReiter(page, 'Besatzung');
  const besatzung = zuordnungsKarte(page, 'Fahrzeuge und Besatzung');
  await expect(besatzung.locator('[data-lfh="einheit-fahrzeug"]')).toContainText('Florian 446');
  // Ohne Freigabe Personal keine Namen, nur die Zahl (LLH-2694, ADR-0206).
  await expect(besatzung.locator('[data-lfh="einheit-personen-gesperrt"]')).toContainText(
    '1 Kraft · keine Freigabe',
  );
  await expect(
    besatzung.locator('[data-lfh="einheit-person"]'),
    'Vorbedingung: ohne Freigabe Personal keine Personenzeile mit Namen',
  ).toHaveCount(0);

  await expect(
    besatzung.locator('[data-lfh="rechte-hinweis"]').filter({ hasText: 'Ohne Besatzung' }),
    'Vorbedingung: der Hinweis nennt das gesperrte Modul',
  ).toContainText('Modul Personal gesperrt');
  await expect(
    besatzung.getByRole('group', { name: 'Fahrzeug Florian 446' }),
    'Vorbedingung: ohne Freigabe Personal keine Besatzungsgruppe',
  ).toHaveCount(0);
  await expect(
    besatzung.getByRole('link', { name: 'Messperson 446' }),
    'Vorbedingung: kein Link ins gesperrte Modul Personal',
  ).toHaveCount(0);
  await expect(
    besatzung.getByRole('button', { name: 'Status von Florian 446 ändern' }),
    'Vorbedingung: ohne Besatzung keine FMS-Wahl',
  ).toHaveCount(0);
  if (rolle === 'fuehrungspersonal') {
    const personZuordnen = besatzung.getByRole('combobox', { name: 'Person zuordnen' });
    await expect(personZuordnen, 'Vorbedingung: „Person zuordnen …“ gesperrt').toBeDisabled();
    await expect(personZuordnen).toHaveAccessibleDescription('Modul Personal gesperrt');
    await expect(besatzung.getByRole('combobox', { name: 'Fahrzeug zuordnen' })).toBeEnabled();
  } else {
    await expect(
      page.getByRole('main').getByRole('button', { name: /aus Einheit lösen$/i }),
      'Vorbedingung: ohne Schreibrecht kein Lösen',
    ).toHaveCount(0);
  }
  await zeigeReiter(page, 'Material');
  await expect(
    zuordnungsKarte(page, 'Material').locator('[data-lfh="material-am-ort-zeile"]'),
  ).toContainText('Messkiste 446');
  await zeigeReiter(page, 'Angaben');
  if (rolle === 'fuehrungspersonal') {
    await expect(zeilenAusloeser(page, 'Name')).toHaveAccessibleDescription('Messzug 446');
    await expect(
      zeilenAusloeser(page, 'Einheitsführer'),
      'Vorbedingung: ohne Namen der Besatzung kein Wählen des Einheitsführers',
    ).toHaveCount(0);
  } else {
    await expect(page.getByRole('region', { name: 'Kopfdaten' })).toContainText('Messzug 446');
    await expect(zeilenAusloeser(page, 'Name'), 'Vorbedingung: keine Zeilenauslöser').toHaveCount(
      0,
    );
  }
}

/**
 * Die Bedienziele im Sperrzweig (LLH-1270), als Gegenstück zu {@link zuordnungsZiele}: die
 * Fahrzeugzeile steht flach (kein `group`), ihr Funkrufname bleibt ein Link (Fahrzeuge ist frei).
 * Statt der Personen steht nur ihre Zahl, ohne Bedienung (LLH-2694). Dem Beobachter bleibt nur
 * dieser Link; das Führungspersonal behält das ⋮ des Fahrzeugs, „Fahrzeug zuordnen …“ und Material. `gesperrt` sind sichtbare, gesperrte Ziele ohne Fokus.
 */
export function zuordnungTargetsGesperrt(
  page: Page,
  namen: { personal: string; fahrzeug: string; material: string },
  rolle: SperrRolle,
) {
  const B: EinheitReiter = 'Besatzung';
  const M: EinheitReiter = 'Material';
  const besatzung = zuordnungsKarte(page, 'Fahrzeuge und Besatzung');
  const material = zuordnungsKarte(page, 'Material');
  const fahrzeugZeile = besatzung.locator('[data-lfh="einheit-fahrzeug"]');
  const funkrufname = fahrzeugZeile.getByRole('link', { name: namen.fahrzeug, exact: true });
  const zeilen = [
    { name: 'Fahrzeugzeile flach', zeile: fahrzeugZeile, reiter: B },
    {
      name: 'Personen ohne Namen',
      zeile: besatzung.locator('[data-lfh="einheit-personen-gesperrt"]'),
      reiter: B,
    },
    {
      name: 'Materialzeile',
      zeile: material.locator('[data-lfh="material-am-ort-zeile"]'),
      reiter: M,
    },
  ];
  const linkZiel = { name: 'Funkrufname (Link)', ziel: funkrufname, fokus: funkrufname, reiter: B };
  if (rolle === 'beobachter') {
    return { ziele: [linkZiel], gesperrt: [], zeilen, reihen: [], stapel: [] };
  }
  const huelle = (feld: Locator) =>
    feld.locator(
      'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ant-select ")][1]',
    );
  const fahrzeugMenue = fahrzeugZeile.getByRole('button', {
    name: `Aktionen zu Fahrzeug ${namen.fahrzeug}`,
    exact: true,
  });
  const personZuordnen = besatzung.getByRole('combobox', { name: 'Person zuordnen' });
  const fahrzeugZuordnen = besatzung.getByRole('combobox', { name: 'Fahrzeug zuordnen' });
  const materialAusgeben = material.getByRole('button', { name: `${namen.material} ausgeben` });
  const materialMenue = material.getByRole('button', { name: `Aktionen zu ${namen.material}` });
  const materialZuordnen = material.getByRole('combobox', { name: 'Material zuordnen' });
  return {
    ziele: [
      linkZiel,
      { name: 'Fahrzeug: Aktionen', ziel: fahrzeugMenue, fokus: fahrzeugMenue, reiter: B },
      {
        name: 'Fahrzeug zuordnen',
        ziel: huelle(fahrzeugZuordnen),
        fokus: fahrzeugZuordnen,
        reiter: B,
      },
      { name: 'Material ausgeben', ziel: materialAusgeben, fokus: materialAusgeben, reiter: M },
      { name: 'Material: Aktionen', ziel: materialMenue, fokus: materialMenue, reiter: M },
      {
        name: 'Material zuordnen',
        ziel: huelle(materialZuordnen),
        fokus: materialZuordnen,
        reiter: M,
      },
    ],
    gesperrt: [
      {
        name: 'Person zuordnen gesperrt',
        ziel: huelle(personZuordnen),
        feld: personZuordnen,
        reiter: B,
      },
    ],
    zeilen,
    /** Alle Nachbarn stehen im Reiter Besatzung. */
    reihen: [
      // Zeile über Zeile: das gesperrte Feld mit seinem Grund über „Fahrzeug zuordnen …“.
      [huelle(personZuordnen), huelle(fahrzeugZuordnen)],
    ],
    stapel: [
      {
        name: 'Fahrzeuge und Besatzung',
        // Letzte Aktion der Karte ist das ⋮ am Fahrzeug; die Personen stehen nur als Zahl.
        aktion: fahrzeugMenue,
        auswahl: huelle(personZuordnen),
        reiter: B,
      },
      { name: 'Material', aktion: materialMenue, auswahl: huelle(materialZuordnen), reiter: M },
    ],
  };
}
