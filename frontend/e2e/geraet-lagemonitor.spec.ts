import { expect, test, type Page } from '@playwright/test';
import {
  kachelnBeantworten,
  kartenConfigBeantworten,
  vektorStilBeantworten,
} from './kartenFixture';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Lagemonitor (LFH-892, Subtask LFH-1026; Spec `lagemonitor`): ein Großbild bei 1920 × 1080 zeigt
 * alle Kacheln ohne Bildlauf, die Belegung der UHS als Zahl, Kennzahlen ab 72 px und Text ab
 * 28 px, eine Karte ohne Bedienung, und endet beim Widerruf mit „Kopplung beendet“.
 *
 * Seeding als Admin über die API, die Gerätesitzung in einem eigenen Kontext. Kein `networkidle`
 * (LFH-385).
 *
 * Die Karte zeigt Gefahrenzonen und Abschnittsflächen, aber keine Bezirke und Skizzen (LLH-1153);
 * gelesen über den DEV-Haken `window.__lfhKarte`, die Kartengrundlage aus `kartenFixture.ts`.
 *
 * Mutationsprobe: in `LagemonitorPage` die Zeilenhöhe `minmax(0, 1fr)` durch `auto` ersetzt und
 * alle elf UHS gezeigt (`UHS_SICHTBAR`), dazu die Zeile „+5 weitere“ gestrichen → die
 * Belegungskachel schneidet ab, und „keine Kachel schneidet ihren Inhalt ab“ wird rot.
 * LLH-2587: mit der Kräfte-Kachel von alpha.231 (Personal, Einheiten und Stärke in einer Zeile)
 * wird „auch nicht quer“ mit „Kräfte“ rot.
 */

const STIL_PFAD = '/api/map/proxy/9/style.json';
const KACHEL_PRAEFIX = '/api/map/proxy/9/tile/';

/** Rechteck um die UHS Nord als GeoJSON-String. */
function rechteck(west: number, sued: number, ost: number, nord: number): string {
  return JSON.stringify({
    type: 'Polygon',
    coordinates: [
      [
        [west, sued],
        [ost, sued],
        [ost, nord],
        [west, nord],
        [west, sued],
      ],
    ],
  });
}

/** Ausschnitt der MapLibre-Instanz hinter `window.__lfhKarte`, ohne den maplibre-Typ. */
interface MapHaken {
  isStyleLoaded(): boolean;
  queryRenderedFeatures(o: { layers: string[] }): { properties: Record<string, unknown> }[];
}

async function anlegen<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, data === undefined ? {} : { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as T;
}

test('LFH-1026: Lagemonitor zeigt das Lagebild ohne Bildlauf und endet beim Widerruf', async ({
  page,
  browser,
}) => {
  // Der Anstieg der Sofortmeldungen kommt spätestens mit dem Abruftakt (30 s).
  test.setTimeout(210_000);
  await anmeldenAlsAdmin(page);
  // Eine Übung (LLH-1725): die Marke steht in der Statusleiste, und die Kachelung muss sie tragen.
  const einsatz = await anlegen(page, '/api/incidents', {
    bezeichnung: `E2E Monitor ${Date.now()}`,
    einsatzart: 'uebung',
  });
  const e = einsatz.id;
  const nord = await anlegen(page, `/api/incidents/${e}/uhs`, {
    typ: 'behandlungsplatz',
    bezeichnung: 'UHS Nord',
  });
  await anlegen(page, `/api/incidents/${e}/uhs/${nord.id}/status`, { status: 'aktiv' });
  const verortet = await page.request.patch(`/api/incidents/${e}/uhs/${nord.id}`, {
    data: { lat: 52.52, lon: 13.405 },
  });
  expect(verortet.ok(), await verortet.text()).toBeTruthy();
  // LLH-2660: zwei freie Plätze, drei Personen ohne Platz: sie warten, überbelegt ist nichts.
  await anlegen(page, `/api/incidents/${e}/uhs/${nord.id}/seats/bulk`, {
    typ: 'behandlungsplatz',
    menge: 2,
  });
  // „A …“ steht als zweite UHS sichtbar und ist zu lang für eine Zeile: der Name bricht um. „C …“
  // steht in der zweiten Reihe, ebenso zweizeilig.
  const langerName = 'UHS A Sportplatz am Nordufer der Spree Ostseite';
  const zweiteReihe = 'UHS C Turnhalle Musterstadt';
  for (const b of [
    langerName.slice(4),
    'B',
    zweiteReihe.slice(4),
    'D',
    'E',
    'F',
    'G',
    'H',
    'I',
    'J',
  ]) {
    const weitere = await anlegen(page, `/api/incidents/${e}/uhs`, {
      typ: 'sonstige',
      bezeichnung: `UHS ${b}`,
    });
    // Je eine wartende Person in drei weiteren UHS: beide Reihen der Kachel tragen einen
    // zweizeiligen Namen und „wartend“ und müssen damit noch hineinpassen (LLH-2660, `passtGanz`).
    if (['A', 'B', 'C'].includes(b[0])) {
      await anlegen(page, `/api/incidents/${e}/uhs/${weitere.id}/status`, { status: 'aktiv' });
      await anlegen(page, `/api/incidents/${e}/persons`, {
        name: `Wartend ${b}`,
        uhs_id: weitere.id,
      });
    }
  }
  for (const name of ['Erste', 'Zweite', 'Dritte']) {
    await anlegen(page, `/api/incidents/${e}/persons`, { name, uhs_id: nord.id });
  }
  // LFH-1045: zwei Kräfte an der UHS Nord; der Monitor zeigt nur ihre Zahl.
  for (const name of ['Kraft Eins', 'Kraft Zwei']) {
    const kraft = await anlegen(page, `/api/incidents/${e}/personnel`, {
      adhoc: { name, staerke_position: 'mannschaft' },
    });
    const zu = await page.request.put(`/api/incidents/${e}/uhs/${nord.id}/forces/${kraft.id}`);
    expect(zu.ok(), await zu.text()).toBeTruthy();
  }
  // LLH-1153: eine Absperrung, ein Bezirk und eine Skizze, dazu ein Abschnitt mit Fläche.
  for (const [typ, versatz] of [
    ['absperrbereich', 0],
    ['evakuierungsbezirk', 0.004],
    ['freie_skizze', 0.008],
  ] as const) {
    await anlegen(page, `/api/incidents/${e}/zones`, {
      typ,
      geometrie_typ: 'Polygon',
      geometrie: rechteck(13.4 + versatz, 52.518, 13.403 + versatz, 52.52),
      label: 'Garten Familie Erste',
    });
  }
  // LLH-1746: ein Gefahrengebiet mit Stufe „hoch“; die Beschriftung der Zone bleibt draußen.
  const gefahr = await anlegen<{ gefahrengebiet_id: number }>(page, `/api/incidents/${e}/zones`, {
    typ: 'gefahrengebiet',
    geometrie_typ: 'Polygon',
    geometrie: rechteck(13.406, 52.521, 13.409, 52.523),
    label: 'Garten Familie Erste',
  });
  const gebiet = `/api/incidents/${e}/hazard-areas/${gefahr.gefahrengebiet_id}`;
  const umbenannt = await page.request.patch(gebiet, { data: { label: 'Hangrutsch' } });
  expect(umbenannt.ok(), await umbenannt.text()).toBeTruthy();
  const bewertet = await page.request.put(`${gebiet}/matrix/rating`, {
    data: { gefahrentyp: 'einsturz', schutzobjekt: 'menschen', warnstufe: 'hoch' },
  });
  expect(bewertet.ok(), await bewertet.text()).toBeTruthy();
  const abschnitt = await anlegen(page, `/api/incidents/${e}/sectors`, {
    name: 'EA Nord',
    kurzbezeichnung: 'EA-N',
  });
  const flaeche = await page.request.patch(`/api/incidents/${e}/sectors/${abschnitt.id}/area`, {
    data: { flaeche_geojson: rechteck(13.398, 52.516, 13.41, 52.524) },
  });
  expect(flaeche.ok(), await flaeche.text()).toBeTruthy();
  // D12 (Change `kcjecn9e-benachrichtigungskonzept`): eine offene Sofortmeldung kommt nur als Zahl.
  await anlegen(page, `/api/incidents/${e}/reports`, {
    absender: 'EA Nord',
    meldeweg: 'funk',
    inhalt: 'Keller Familie Erste überflutet',
    meldungsart: 'sofortmeldung',
    prioritaet: 'sofort',
    ereigniszeit: new Date().toISOString(),
  });
  // Ablauf der Veranstaltung (LLH-1570): der verstrichene Punkt fällt heraus, höchstens drei.
  const wireAb = (minuten: number) =>
    new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  // Die drei anstehenden tragen die längste zulässige Bezeichnung (100 Zeichen): sie brechen um,
  // keine Kachel schneidet ab.
  const langeBezeichnung = (anfang: string) =>
    `${anfang} ${'Bühnenumbau und Soundcheck auf der Hauptbühne am Markt '.repeat(2)}`.slice(
      0,
      100,
    );
  for (const [bezeichnung, minuten] of [
    ['Einlass', -30],
    [langeBezeichnung('Pause'), 60],
    [langeBezeichnung('Feuerwerk'), 90],
    [langeBezeichnung('Zugabe'), 200],
    ['Ende', 240],
  ] as const) {
    await anlegen(page, `/api/incidents/${e}/agenda-items`, {
      bezeichnung,
      zeitpunkt_at: wireAb(minuten),
    });
  }
  // LLH-1743: viele Arten der Alarmzeile zugleich (Spec `lagemonitor`, „Alle Kacheln bleiben
  // sichtbar“), damit die Zeile in 28 px überläuft und „+n“ zeigt: vermisst, kritischer Abschnitt,
  // Einheit mit überfälliger Rückmeldung, überfälliger Auftrag (samt fälliger Erinnerung an die
  // Quittierfrist), dringende Meldung, dazu die Sofortmeldung oben.
  await anlegen(page, `/api/incidents/${e}/persons`, { name: 'Vermisst', status: 'vermisst' });
  await anlegen(page, `/api/incidents/${e}/sectors`, {
    name: 'UHS Turnhalle Nordufer',
    lagezustand: 'kritisch',
  });
  const trupp = await anlegen(page, `/api/incidents/${e}/units`, { name: 'Logistiktrupp' });
  const vorZweiStunden = new Date(Date.now() - 120 * 60_000).toISOString();
  await anlegen(page, `/api/incidents/${e}/reports`, {
    absender: 'Logistiktrupp',
    meldeweg: 'funk',
    inhalt: 'Lage ruhig',
    meldungsart: 'rueckmeldung',
    ereigniszeit: vorZweiStunden,
    einheit_id: trupp.id,
  });
  await anlegen(page, `/api/incidents/${e}/tasks`, {
    auftrag_text: 'Sandsäcke an den Deich',
    empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'EA Nord' }],
    frist_at: wireAb(-60),
  });
  await anlegen(page, `/api/incidents/${e}/reports`, {
    absender: 'EA Nord',
    meldeweg: 'funk',
    inhalt: 'Nachschub Trinkwasser',
    prioritaet: 'dringend',
    ereigniszeit: new Date().toISOString(),
  });
  const kopplung = await anlegen<{ kopplung: { id: number }; code: { code: string } }>(
    page,
    `/api/incidents/${e}/devices`,
    { ansicht: 'lagemonitor', bezeichnung: 'Monitor Stab' },
  );

  const kontext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const monitor = await kontext.newPage();
  await kartenConfigBeantworten(monitor, {
    online_styles: [{ name: 'Kachel-Fixture', typ: 'vektor', url: STIL_PFAD }],
  });
  await vektorStilBeantworten(monitor, STIL_PFAD, {
    id: 'fixture',
    kachelVorlage: `${KACHEL_PRAEFIX}{z}/{x}/{y}.pbf`,
    layer: 'strassen',
  });
  await kachelnBeantworten(monitor, KACHEL_PRAEFIX, 'strassen');
  try {
    await monitor.goto(`/koppeln#${kopplung.code.code}`);
    await monitor.getByRole('button', { name: 'Gerät koppeln' }).click();
    await expect(monitor).toHaveURL(new RegExp(`/geraet/${e}/monitor$`));
    await monitor.getByRole('button', { name: 'Anzeige starten' }).click();

    // Belegung der UHS Nord als Zahl; keine Namen der Betroffenen.
    const belegung = monitor.getByRole('region', { name: 'Belegung der Unfallhilfsstellen' });
    // Die UHS mit Wartenden steht vorn; zehn leere passen nicht alle hinein. Drei ohne Platz bei
    // zwei freien Plätzen: „0/2“ und „3 wartend“, keine Alarmrolle, kein „überbelegt“ (LLH-2660).
    const erste = belegung.locator('[data-lfh="monitor-uhs"]').first();
    await expect(erste).toContainText('UHS Nord');
    await expect(erste.locator('span').first()).toHaveText('0/2');
    await expect(erste.getByText('3 wartend', { exact: true })).toBeVisible();
    await expect(erste.locator('[data-lfh="monitor-zahl"]')).toHaveAttribute(
      'data-hervorgehoben',
      'nein',
    );
    await expect(belegung.locator('[data-lfh="monitor-zusatz"]')).toHaveText('+5 weitere');
    // Die Kräfte an den UHS als eine Zahl, ohne Namen (LFH-1045).
    await expect(
      monitor.getByRole('region', { name: 'Kräfte' }).locator('[data-lfh="monitor-zusatz"]'),
    ).toHaveText('2 an UHS');
    await expect(monitor.getByText('Kraft Eins')).toHaveCount(0);
    // Der lange Name reißt nicht nach einer Zeile ab: er bricht um und zeigt zwei Zeilen.
    const lang = belegung.getByText(langerName);
    await expect(lang).toBeVisible();
    const zeilen = await lang.evaluate(
      (el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight),
    );
    expect(Math.round(zeilen)).toBe(2);
    // In der zweiten Reihe ebenso, ganz und nicht gekürzt, obwohl dort jemand wartet (LLH-2660).
    const unten = belegung.locator('[data-lfh="monitor-uhs"]').nth(3);
    await expect(unten.getByText('wartend', { exact: true })).toBeVisible();
    const name2 = unten.getByText(zweiteReihe);
    await expect(name2).toBeVisible();
    expect(await name2.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await expect(monitor.getByText('Erste')).toHaveCount(0);
    await expect(
      monitor.getByRole('region', { name: 'Meldungen' }).locator('[data-lfh="monitor-zahl"]'),
    ).toHaveText('1Sofortmeldungen offen');
    await expect(monitor.getByText('Keller', { exact: false })).toHaveCount(0);
    const betroffene = monitor.getByRole('region', { name: 'Betroffene' });
    await expect(betroffene.getByText('gesamt')).toBeVisible();
    const ablauf = monitor.getByRole('region', { name: 'Ablauf' });
    const punkte = ablauf.locator('[data-lfh="monitor-ablauf"]');
    await expect(punkte).toHaveCount(3);
    await expect(punkte.nth(0)).toContainText('Pause');
    await expect(punkte.nth(1)).toContainText('Feuerwerk');
    await expect(punkte.nth(2)).toContainText('Zugabe');
    await expect(ablauf.getByText('Einlass')).toHaveCount(0);
    // Die lange Bezeichnung steht ganz da, umbrochen statt abgeschnitten.
    const name = punkte.nth(0).locator('[data-lfh="monitor-ablauf-bezeichnung"]');
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(name).toHaveText(langeBezeichnung('Pause'));
    const ablaufText = await punkte.evaluateAll((zeilen) =>
      zeilen.map((z) => parseFloat(getComputedStyle(z).fontSize)),
    );
    for (const groesse of ablaufText) expect(groesse).toBeGreaterThanOrEqual(28);

    // Kein Bildlauf: alles passt in 1920 × 1080, und keine Kachel schneidet ihren Inhalt ab.
    const passtGanz = async (mitLivebild = false) => {
      const masse = await monitor.evaluate(() => ({
        hoehe: document.documentElement.scrollHeight,
        breite: document.documentElement.scrollWidth,
      }));
      expect(masse.hoehe).toBeLessThanOrEqual(1080);
      expect(masse.breite).toBeLessThanOrEqual(1920);
      // Die Alarmzeile „Handlungsbedarf“ steht ganz im Bild, Text ab 28 px (LLH-1743); bei so vielen
      // Arten läuft sie über und fasst den Rest als „+n“ zusammen, ohne zu wachsen.
      const alarmZeile = monitor.getByRole('status', { name: 'Handlungsbedarf' });
      await expect(alarmZeile).toBeInViewport({ ratio: 1 });
      await expect(alarmZeile.locator('[data-lfh="alarm-mehr"]')).toBeVisible();
      await expect(alarmZeile.locator('[data-lfh="alarm-mehr"]')).toBeInViewport({ ratio: 1 });
      expect(
        await alarmZeile.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(28);
      for (const kachel of [
        'Betroffene',
        'Kräfte',
        'Belegung der Unfallhilfsstellen',
        'Lagekarte',
        'Meldungen',
        'Ablauf',
        ...(mitLivebild ? ['Livebild'] : []),
      ]) {
        await expect(monitor.getByRole('region', { name: kachel })).toBeInViewport({ ratio: 1 });
      }
      // Eine Kachel läuft nicht still in sich über, die Bezeichnungen im Ablauf auch nicht.
      const abgeschnitten = await monitor
        .locator('main section')
        .evaluateAll((kacheln) =>
          kacheln
            .filter((k) => k.scrollHeight > k.clientHeight + 1)
            .map((k) => k.getAttribute('aria-label')),
        );
      expect(abgeschnitten).toEqual([]);
      // Auch nicht quer (LLH-2587): die Stärke lief rechts aus der Kachel „Kräfte“, weil nur die
      // Höhe geprüft war; eine gekürzte Bezeichnung („Perso…“) zählt ebenso. Die Alarmzeile läuft
      // gewollt über und fasst den Rest als „+n“ zusammen, sie ist keine Kachel.
      const quergelaufen = await monitor
        .locator('main section[data-lfh="monitor-kachel"]')
        .evaluateAll((kacheln) =>
          kacheln
            .filter(
              (k) =>
                k.scrollWidth > k.clientWidth + 1 ||
                [...k.querySelectorAll('[data-lfh="monitor-zahl"] > span')].some(
                  (s) => s.scrollWidth > s.clientWidth + 1,
                ),
            )
            .map((k) => k.getAttribute('aria-label')),
        );
      expect(quergelaufen).toEqual([]);
      const namen = punkte.locator('[data-lfh="monitor-ablauf-bezeichnung"]');
      // Neben dem Livebild steht nur der nächste Punkt, der Rest als „+2 weitere“ (LLH-2109).
      await expect(namen).toHaveText(
        mitLivebild
          ? [langeBezeichnung('Pause')]
          : [langeBezeichnung('Pause'), langeBezeichnung('Feuerwerk'), langeBezeichnung('Zugabe')],
      );
      if (mitLivebild) await expect(ablauf.getByText('+2 weitere')).toBeVisible();
      const quer = await namen.evaluateAll(
        (el) => el.filter((n) => n.scrollWidth > n.clientWidth + 1).length,
      );
      expect(quer).toBe(0);
    };
    await passtGanz();

    // Steigt die Zahl, verbreitert „Neue Sofortmeldung“ die Kachel „Meldungen“ neben dem
    // Ablauf; auch dann bleibt alles ganz.
    await anlegen(page, `/api/incidents/${e}/reports`, {
      absender: 'EA Nord',
      meldeweg: 'funk',
      inhalt: 'Zweite Lage',
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      ereigniszeit: new Date().toISOString(),
    });
    const meldungen = monitor.getByRole('region', { name: 'Meldungen' });
    await expect(meldungen.getByText('Neue Sofortmeldung')).toBeVisible({ timeout: 45_000 });
    await expect(meldungen.locator('[data-lfh="monitor-zahl"]')).toHaveText(
      '2Sofortmeldungen offen',
    );
    await passtGanz();
    await expect(monitor.getByRole('region', { name: 'Livebild' })).toHaveCount(0);

    // LLH-2109: Hat die Einsatzleitung das Livebild auf den Lagemonitor gelegt, steht unter der
    // Karte die Kachel „Livebild“ neben Meldungen über Ablauf. Ohne Suchlage im Testlauf ergänzt
    // die Seite den Block `drohne` und der Proxy antwortet 503: die Kachel zeigt „Kein Livebild“.
    await monitor.route(`**/api/incidents/${e}/situation-monitor`, async (route) => {
      const antwort = await route.fetch();
      const lage = await antwort.json();
      await route.fulfill({
        response: antwort,
        json: { ...lage, drohne: { videos: ['v1'], stand_at: lage.stand_at } },
      });
    });
    await monitor.route('**/drone/video/**', (route) =>
      route.fulfill({ status: 503, body: 'Kein Livebild' }),
    );
    await monitor.reload();
    await monitor.getByRole('button', { name: 'Anzeige starten' }).click();
    const livebild = monitor.getByRole('region', { name: 'Livebild' });
    await expect(livebild.getByText('Kein Livebild')).toBeVisible({ timeout: 30_000 });
    await expect(livebild.locator('video')).toHaveJSProperty('muted', true);
    await passtGanz(true);
    await monitor.unroute(`**/api/incidents/${e}/situation-monitor`);

    // LLH-2587: eine dreistellige Stärke passt. Bis 12 Zeichen steht sie neben den Einheiten,
    // länger hat sie die Zeile allein und die Einheiten stehen in der Titelzeile (bis 16 Zeichen).
    const kraefte = monitor.getByRole('region', { name: 'Kräfte' });
    for (const [staerke, text, zusatz] of [
      [{ fuehrer: 3, unterfuehrer: 12, mannschaft: 85 }, '3/12/85//100', /^2 an UHS$/],
      [
        { fuehrer: 10, unterfuehrer: 100, mannschaft: 900 },
        '10/100/900//1010',
        /^\d+ Einheit(en)? · 2 an UHS$/,
      ],
    ] as const) {
      await monitor.route(`**/api/incidents/${e}/situation-monitor`, async (route) => {
        const antwort = await route.fetch();
        const lage = await antwort.json();
        await route.fulfill({
          response: antwort,
          json: { ...lage, kraefte: { ...lage.kraefte, staerke } },
        });
      });
      await monitor.reload();
      await monitor.getByRole('button', { name: 'Anzeige starten' }).click();
      await expect(kraefte.getByText(text, { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(kraefte.locator('[data-lfh="monitor-zusatz"]')).toHaveText(zusatz);
      await passtGanz();
      await monitor.unroute(`**/api/incidents/${e}/situation-monitor`);
    }

    // Übungsmarke in der Statusleiste, ≥ 28 px, ohne Band oben (LLH-1725, Spec `uebungsmarke`).
    const marke = monitor.locator('[data-lfh="monitor-statusleiste"] [data-lfh="uebung-marke"]');
    await expect(marke).toHaveText('Übung');
    expect(
      await marke.locator('span').evaluate((w) => parseFloat(getComputedStyle(w).fontSize)),
    ).toBeGreaterThanOrEqual(28);
    await expect(monitor.locator('[data-lfh="uebung-band"]')).toHaveCount(0);

    // Großbild-Größen: Kennzahlen ab 72 px, Text ab 28 px.
    const groessen = await monitor
      .locator('[data-lfh="monitor-zahl"]')
      .evaluateAll((zellen) =>
        zellen.map((z) => [
          parseFloat(getComputedStyle(z.children[0]).fontSize),
          parseFloat(getComputedStyle(z.children[1]).fontSize),
        ]),
      );
    expect(groessen.length).toBeGreaterThan(5);
    for (const [zahl, text] of groessen) {
      expect(zahl).toBeGreaterThanOrEqual(72);
      expect(text).toBeGreaterThanOrEqual(28);
    }

    // Die Karte steht: MapLibre zeichnet in eine Leinwand, die UHS trägt ihre Belegung.
    const karte = monitor.locator('[data-lfh="lagemonitor-karte"]');
    await expect(karte.locator('canvas')).toBeVisible();
    const uhsMarke = karte.getByText('UHS Nord · 0/2 · 3 wartend');
    await expect(uhsMarke).toBeVisible();
    await expect(uhsMarke).toHaveAttribute('data-ueberbelegt', 'nein');
    // Gefahrenzonen und Abschnittsfläche sind gezeichnet, Bezirk und Skizze nicht (LLH-1153).
    // Das Gefahrengebiet trägt Name und Stufe in Großbild-Schrift, die Absperrung ihr Artwort
    // (LLH-1746).
    await expect(karte.getByText('EA-N')).toBeVisible();
    const gefahrMarke = karte.getByText('Hangrutsch · hoch · unbestätigt');
    await expect(gefahrMarke).toBeVisible();
    await expect(gefahrMarke).toHaveAttribute('data-rolle', 'alarm');
    expect(
      await gefahrMarke.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(28);
    await expect(karte.getByText('Absperrbereich', { exact: true })).toBeVisible();
    await expect
      .poll(
        () =>
          monitor.evaluate(() => {
            const map = (window as unknown as { __lfhKarte?: MapHaken }).__lfhKarte;
            if (!map?.isStyleLoaded()) return null;
            const typen = map
              .queryRenderedFeatures({ layers: ['zonen-fill', 'zonen-line'] })
              .map((f) => String(f.properties.typ));
            const flaechen = map.queryRenderedFeatures({ layers: ['abschnitte-fill'] }).length;
            return { typen: [...new Set(typen)].sort(), flaeche: flaechen > 0 };
          }),
        { timeout: 15_000, message: 'Flächen der Monitorkarte' },
      )
      .toEqual({ typen: ['absperrbereich', 'gefahrengebiet'], flaeche: true });
    await expect(monitor.getByText('Garten Familie Erste')).toHaveCount(0);

    // Tippen und Ziehen auf die Kacheln ändert nichts.
    const vorher = await belegung.textContent();
    await belegung.click({ force: true });
    await monitor.mouse.move(400, 400);
    await monitor.mouse.down();
    await monitor.mouse.move(700, 600, { steps: 5 });
    await monitor.mouse.up();
    await expect(monitor).toHaveURL(new RegExp(`/geraet/${e}/monitor$`));
    expect(await belegung.textContent()).toBe(vorher);
    await expect(monitor.getByRole('dialog', { name: 'Gerätemenü' })).toHaveCount(0);

    // Widerruf: „Kopplung beendet“ ohne Lagebild, ohne Neuladen.
    await anlegen(page, `/api/incidents/${e}/devices/${kopplung.kopplung.id}/revoke`);
    await expect(monitor).toHaveURL(/\/kopplung-beendet$/);
    await expect(monitor.getByRole('heading', { name: 'Kopplung beendet' })).toBeVisible();
    await expect(monitor.getByText('UHS Nord')).toHaveCount(0);
  } finally {
    await kontext.close();
  }
});
