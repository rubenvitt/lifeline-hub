import { expect, test, type Locator, type Page } from '@playwright/test';
import { kontrast, pruefe, randKontrast } from './kontrast-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Kriterium 5 der Prüfliste für `/einsaetze/:id/verpflegung`: Kontrast der ZUSAMMENGESETZTEN
 * Paare in Tag und Nacht, mit dem geteilten Messkern (`kontrast-kern.ts`) und ohne Farbwerte
 * aus dem Produkt — eine schlechte Palette muss rot werden.
 *
 * GESÄT: „Frühstück Kontrast" in UNTERDECKUNG (gültige Ausgabe mit Sonderkost und Bemerkung,
 * eine zurückgenommene, Sonderkost-Fehlmenge „fehlt 8 vegan"), „Mittag Kontrast" GEDECKT,
 * „Abendessen Kontrast" OFFEN (Beginn in drei Stunden, Fehlmenge ohne Alarm).
 *
 * SCHRANKEN (Literale): Text Tag ≥ 7 : 1, Nacht ≥ 5 : 1 für JEDEN Text in Inhalt, Seitenkopf
 * und den beiden Hauptdialogen — über den Textbaum gefunden, gegen den Grund gemessen, auf dem
 * er WIRKLICH steht. Zustandstragende Kartenränder und Etikettränder ≥ 3 : 1 (WCAG 1.4.11).
 *
 * DER KRITISCHE FALL „Unterdeckung" am Tag: Etikett, Fehlmenge im Kennzahlenband und
 * Sonderkost-Fehlmenge laufen über `alarmText`, nicht über `alarm` (trägt den Tagesboden nicht).
 * Die drei Paare stehen einzeln und benannt — im Textbaum wären „8" oder „60" nicht zuzuordnen.
 * Nachts ist `alarmText` wertgleich mit `alarm`.
 *
 * KEINE AUSNAHME: Tertiärtext (`schwach`, LFH-643) und die Beschriftung des Primärknopfs (Weiß
 * auf `bedien`, LFH-661) tragen den vollen Boden (Specs `textstufen-kontrast`,
 * `farbrollen-kontrast`).
 *
 * AUSGABEANSICHT (LLH-1032): Kopf, Sonderkost-Tasten und Tastenfeld je Einstufung, Tag und
 * Nacht, mit denselben Schranken; die gesperrte Taste „−1“ (ohne Sammlung) hält den
 * Gesperrt-Boden ≥ 4,5 : 1 (Spec `textstufen-kontrast`, `gesperrt-kontrast.spec.ts`), Text in
 * gesperrten Knöpfen zählt nur dort.
 * STELLEN (LLH-1040): „Mittag Kontrast" ist zwei Stellen zugeordnet und an beiden ausgegeben, eine
 * davon danach aufgelöst — die Zeilen je Stelle stehen benannt und einzeln gemessen, das
 * Kennzeichen „aufgelöst" in Zweittext eingeschlossen. Die Ansicht „Stellen" trägt alle drei
 * Statuswörter (geplant, aktiv, aufgelöst im aufgeklappten Klappteil); jeder Text dort zählt.
 * Der Rand der OFFENEN Karte trägt keinen Zustand (Linienfarbe) — gemessen und angehängt, und
 * zugesichert, dass er sich von den Zustandsrändern unterscheidet. Sichtbarer Text unter
 * `aria-hidden` (Legende der Bedarfs-Aufgliederung) überspringt der Textbaum; er wird eigens
 * gemessen. Nicht gemessen: Platzhalter-Attribute von `<input>` (kein Textknoten).
 */

const TEXT = { light: 7, dark: 5 } as const;
const ZUSTAND = 3;
const GESPERRT_BODEN = 4.5;

const KARTEN = [
  { stufe: 'unterdeckung', name: 'Frühstück Kontrast', wort: 'Unterdeckung' },
  { stufe: 'gedeckt', name: 'Mittag Kontrast', wort: 'gedeckt' },
  { stufe: 'offen', name: 'Abendessen Kontrast', wort: 'offen' },
] as const;

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, 'admin', process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw', optionen);
}

async function post<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const r = await page.request.post(pfad, { data });
  expect(r.ok(), `${pfad}: ${r.status()} ${await r.text()}`).toBeTruthy();
  return (await r.json()) as T;
}

/** Karte über das Präfix ihres zugänglichen Namens — dahinter steht der Zeitraum. */
const karteZu = (page: Page, name: string) =>
  page.getByRole('article', { name: new RegExp(`^Zeitfenster ${name} `) });

interface Textknoten {
  ziel: Locator;
  text: string;
}

/** Jedes SICHTBARE Element unter `wurzel` mit eigenem Text, als Locator über eine Messmarke.
 *  Unsichtbares wird übersprungen (die Dialoge tragen eingeklappte Felder per `forceRender`),
 *  die Bereiche werden deshalb vorher AUFGEKLAPPT. */
async function textknoten(wurzel: Locator): Promise<Textknoten[]> {
  const funde = await wurzel.evaluate((w) => {
    for (const alt of document.querySelectorAll('[data-kontrastprobe]'))
      alt.removeAttribute('data-kontrastprobe');
    const liste: { text: string }[] = [];
    for (const el of [w, ...w.querySelectorAll('*')]) {
      if (el.closest('[aria-hidden="true"]')) continue;
      if (!el.checkVisibility()) continue;
      const eigen = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join('')
        .trim();
      if (!eigen) continue;
      el.setAttribute('data-kontrastprobe', String(liste.length));
      liste.push({ text: eigen });
    }
    return liste;
  });
  return funde.map((f, i) => ({ ...f, ziel: wurzel.locator(`[data-kontrastprobe="${i}"]`) }));
}

for (const modus of ['light', 'dark'] as const) {
  test(`Verpflegung: Zeitfensterkarten, Kopf und Dialoge — Text und Rand im Modus ${modus}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1366, height: 900 });
    await anmelden(page);
    const { id: einsatzId } = await post(page, '/api/incidents', {
      bezeichnung: `E2E 634 Kontrast ${Date.now()}`,
    });
    const basis = `/api/incidents/${einsatzId}/catering`;
    const jetzt = Date.now();
    const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();

    // Unterdeckung: 90 EP Bedarf, 30 gültig ausgegeben, eine zurückgenommene Ausgabe.
    const fruehstueck = await post(page, `${basis}/time-slots`, {
      bezeichnung: 'Frühstück Kontrast',
      von_at: zeit(-40),
      bis_at: zeit(80),
      bedarf_kraefte: 60,
      bedarf_betreute: 30,
      sonderkost: { vegetarisch: 10, vegan: 12 },
    });
    await post(page, `${basis}/time-slots/${fruehstueck.id}/distributions`, {
      menge: 30,
      zeitpunkt_at: zeit(-35),
      ort: 'Feldküche Nord',
      sonderkost: { vegetarisch: 10, vegan: 4 },
      bemerkung: 'Rest folgt mit der zweiten Tour',
    });
    const falsch = await post<{ ausgabe_id: number }>(
      page,
      `${basis}/time-slots/${fruehstueck.id}/distributions`,
      { menge: 25, zeitpunkt_at: zeit(-30), ort: 'Deichweg' },
    );
    await post(page, `${basis}/distributions/${falsch.ausgabe_id}/undo`);
    // Stellen: zwei aktive (eine danach aufgelöst), eine geplante.
    const stelle = async (bezeichnung: string, art: string, status?: string) => {
      const { id } = await post(page, `${basis}/positions`, { bezeichnung, art });
      if (status) await post(page, `${basis}/positions/${id}/status`, { status });
      return id;
    };
    const feldkueche = await stelle('Feldküche Kontrast', 'feldkueche', 'aktiv');
    const turnhalle = await stelle('Turnhalle Kontrast', 'ausgabestelle', 'aktiv');
    await stelle('Deich Kontrast', 'zufuehrung');
    // Gedeckt: 40 EP Bedarf, 25 an der Feldküche und 15 an der Turnhalle ausgegeben.
    const mittag = await post(page, `${basis}/time-slots`, {
      bezeichnung: 'Mittag Kontrast',
      von_at: zeit(-10),
      bis_at: zeit(110),
      bedarf_kraefte: 30,
      bedarf_betreute: 10,
    });
    const r = await page.request.patch(`${basis}/time-slots/${mittag.id}`, {
      data: { stelle_ids: [feldkueche, turnhalle], verpflegungsart: 'warm' },
    });
    expect(r.ok(), `Zuordnung: ${r.status()} ${await r.text()}`).toBeTruthy();
    for (const [menge, stelleId] of [
      [25, feldkueche],
      [15, turnhalle],
    ] as const) {
      await post(page, `${basis}/time-slots/${mittag.id}/distributions`, {
        menge,
        zeitpunkt_at: zeit(-5),
        verpflegungsstelle_id: stelleId,
      });
    }
    await post(page, `${basis}/positions/${turnhalle}/status`, { status: 'aufgeloest' });
    // Offen: Beginn in drei Stunden, keine Ausgabe, Sonderkost-Fehlmenge ohne Alarm.
    await post(page, `${basis}/time-slots`, {
      bezeichnung: 'Abendessen Kontrast',
      von_at: zeit(180),
      bis_at: zeit(240),
      bedarf_kraefte: 50,
      bedarf_betreute: 20,
      sonderkost: { vegan: 6 },
    });

    await page.evaluate((m) => localStorage.setItem('lifeline-hub.theme', m), modus);
    await page.goto(`/einsaetze/${einsatzId}/verpflegung`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    await expect(page.locator('[data-lfh="verpflegung-karte"]')).toHaveCount(KARTEN.length);
    // Den EINGESCHWUNGENEN Stand messen: das Menü an der Unterdeckungskarte hängt an den
    // Modul-Overrides, die nach dem ersten Bild eintreffen — vorher zeigten Messmarken ins Leere.
    await expect(
      karteZu(page, 'Frühstück Kontrast').getByRole('button', {
        name: /^Aktionen zu Zeitfenster Frühstück Kontrast /,
      }),
    ).toHaveCount(1);
    await page.mouse.move(0, 0);

    const messwerte: Record<string, unknown>[] = [];
    const raender: Record<string, string> = {};

    // (1) Ränder und Etikett je Einstufung.
    for (const k of KARTEN) {
      const karte = karteZu(page, k.name);
      await expect(karte).toHaveAttribute('data-einstufung', k.stufe);
      // `data-alarm` nur bei Unterdeckung — außerhalb fehlt das Attribut ganz.
      if (k.stufe === 'unterdeckung') await expect(karte).toHaveAttribute('data-alarm', 'true');
      else await expect(karte).not.toHaveAttribute('data-alarm');

      const rand = await randKontrast(karte, 'left');
      raender[k.stufe] = rand.rand.join();
      messwerte.push({ modus, karte: k.stufe, art: 'kartenrand', ...rand });
      if (k.stufe !== 'offen') {
        const kontext = `${modus}, ${k.stufe}, Kartenrand ${JSON.stringify(rand)}`;
        expect
          .soft(rand.gegenAussen, `${kontext} gegen Seitengrund`)
          .toBeGreaterThanOrEqual(ZUSTAND);
        expect
          .soft(rand.gegenInnen, `${kontext} gegen Kartenfläche`)
          .toBeGreaterThanOrEqual(ZUSTAND);
      }

      // Das Etikett der Einstufung; die Verpflegungsart (Mittag, „warm“) ist ein eigenes Tag.
      const etikett = karte.locator(
        ':is([data-lfh="status"],[data-marke]):not([data-lfh="verpflegungsart"])',
      );
      await expect(etikett).toHaveCount(1);
      await expect(etikett).toHaveText(k.wort);
      // Das Etikett ist ein randloser `Status` (LLH-1780, „Rahmen heißt bedienbar“): kein Rand
      // mehr zu messen; Wort und Tönung tragen den Zustand, der Text ist oben gemessen.

      // Kein Balken unter „Bedarf“ (LLH-2419 V3): die Aufteilung steht als Notiz und wird mit
      // jedem Text in (3) gemessen.
      await expect(karte.locator('[data-lfh="aufgliederung"]')).toHaveCount(0);
    }
    // Offen trägt keinen Zustand am Rand — dann darf er auch keinem gleichen.
    expect(raender.offen).not.toBe(raender.gedeckt);
    expect(raender.offen).not.toBe(raender.unterdeckung);

    // (2) Der kritische Fall, benannt und an der Unterdeckungskarte gescopt.
    const unter = karteZu(page, 'Frühstück Kontrast');
    const fehlmenge = unter.locator(
      '[data-lfh="kennzahl"][data-ton="alarm"] [data-lfh="kennzahl-wert"]',
    );
    await expect(fehlmenge).toHaveCount(1);
    await expect(fehlmenge).toHaveText('60');
    // Sonderkost als Notiz unter „fehlt“ (LLH-2419 V1).
    const skFehlt = unter.locator('[data-lfh="sonderkost-fehlt"][data-kostform="vegan"]');
    await expect(skFehlt).toHaveText('davon 8 vegan');
    for (const [was, ziel] of [
      [
        'Etikett',
        unter.locator(':is([data-lfh="status"],[data-marke]):not([data-lfh="verpflegungsart"])'),
      ],
      ['Fehlmenge', fehlmenge],
      ['Sonderkost-Fehlmenge', skFehlt],
    ] as const) {
      const m = await kontrast(ziel);
      messwerte.push({ modus, karte: 'unterdeckung', art: `kritisch: ${was}`, ...m });
      expect
        .soft(
          m.verhaeltnis,
          `${modus}, Unterdeckung: ${was}: ${m.verhaeltnis.toFixed(2)} : 1 (Soll ≥ ${TEXT[modus]}) ${JSON.stringify(m)}`,
        )
        .toBeGreaterThanOrEqual(TEXT[modus]);
    }

    // (2b) Ist je Stelle am Mittag, als Notiz unter „ausgegeben“ (LLH-2419 V1), benannt.
    const jeStelle = karteZu(page, 'Mittag Kontrast').locator('[data-lfh="je-stelle-text"]');
    await expect(jeStelle).toHaveText([
      'Feldküche Kontrast · 25 EP',
      'Turnhalle Kontrast · aufgelöst · 15 EP',
    ]);
    for (const [i, name] of ['Feldküche', 'Turnhalle'].entries()) {
      const m = await kontrast(jeStelle.nth(i));
      messwerte.push({ modus, karte: 'gedeckt', art: `je Stelle: ${name}`, ...m });
      expect
        .soft(
          m.verhaeltnis,
          `${modus}, je Stelle ${name}: ${m.verhaeltnis.toFixed(2)} : 1 (Soll ≥ ${TEXT[modus]}) ${JSON.stringify(m)}`,
        )
        .toBeGreaterThanOrEqual(TEXT[modus]);
    }

    // (3) Jeder Text — Seitenkopf, Seiteninhalt und die beiden Hauptdialoge.
    const inhalt = page.locator('[data-lfh="seiten-inhalt"]');
    const kopf = page.locator('[data-lfh="seitenkopf"]');
    const gemessen: string[] = [];
    const messeTexte = async (wurzel: Locator, flaeche: string) => {
      await page.mouse.move(0, 0);
      const knoten = await textknoten(wurzel);
      // Ein Dialog blendet mit Opacity ein; erst messen, wenn der erste Knoten steht.
      await expect(async () => {
        await kontrast(knoten[0].ziel);
      }).toPass({ timeout: 10_000 });
      for (const { ziel, text } of knoten) {
        const m = await kontrast(ziel);
        const kontext = `${modus}, ${flaeche}, „${text}": ${m.verhaeltnis.toFixed(2)} : 1 (Schranke ≥ ${TEXT[modus]}) ${JSON.stringify(m)}`;
        messwerte.push({ modus, flaeche, art: 'text', wortlaut: text, ...m });
        gemessen.push(text);
        expect.soft(m.verhaeltnis, kontext).toBeGreaterThanOrEqual(TEXT[modus]);
      }
    };
    // Die Buchungen liegen eingeklappt (LLH-2419 V1): aufklappen, damit auch sie gemessen werden.
    for (const name of ['Frühstück Kontrast', 'Mittag Kontrast']) {
      await karteZu(page, name)
        .getByRole('button', { name: /^Ausgaben · / })
        .click();
      await expect(karteZu(page, name).locator('[data-lfh="verpflegung-ausgaben"]')).toBeVisible();
    }
    await expect(page.locator('.ant-motion-collapse')).toHaveCount(0);
    await messeTexte(kopf, 'kopf');
    await messeTexte(inhalt, 'inhalt');

    for (const [ausloeser, titel, bereich, bereichsFeld] of [
      [
        kopf.getByRole('button', { name: 'Zeitfenster anlegen', exact: true }),
        'Zeitfenster anlegen',
        'Weitere Personen und Sonderkost',
        'Weitere Personen (EP)',
      ],
      [
        // Am Mittag (zwei Aktionen) steht „Ausgabe nachtragen“ als Knopf (LLH-1032, D8).
        karteZu(page, 'Mittag Kontrast').getByRole('button', {
          name: /^Ausgabe nachtragen zu Mittag Kontrast /,
        }),
        'Ausgabe nachtragen: Mittag Kontrast',
        'Weitere Angaben',
        'Bemerkung',
      ],
    ] as const) {
      await ausloeser.click();
      const dialog = page.getByRole('dialog', { name: titel });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: bereich }).click();
      await expect(dialog.getByLabel(bereichsFeld, { exact: true })).toBeVisible();
      // Das Aufklappen animiert Höhe UND Opacity; erst messen, wenn die Bewegung vorbei ist.
      // Gezählt wird das OFFENE Paneel: der Zeitfensterdialog trägt zwei Klappteile (LLH-1040).
      const offen = dialog.locator('.ant-collapse-item-active .ant-collapse-panel');
      await expect(offen).toHaveCount(1);
      await expect(offen).not.toHaveClass(/ant-motion-collapse/);
      await messeTexte(dialog, titel);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }

    // (4) Ansicht „Stellen": die drei Statuswörter, „aufgelöst" im aufgeklappten Klappteil.
    await page.getByRole('radio', { name: 'Stellen (2)' }).click();
    const stellen = page.locator('[data-lfh="verpflegung-stellen"]');
    await stellen.getByRole('button', { name: 'aufgelöst (1)' }).click();
    const aufgeloest = stellen.locator('[data-lfh="verpflegungsstelle"][data-status="aufgeloest"]');
    await expect(aufgeloest).toBeVisible();
    await expect(stellen.locator('.ant-collapse-item-active .ant-collapse-panel')).not.toHaveClass(
      /ant-motion-collapse/,
    );
    for (const [status, wort] of [
      ['geplant', 'geplant'],
      ['aktiv', 'aktiv'],
      ['aufgeloest', 'aufgelöst'],
    ] as const) {
      const etikett = stellen.locator(
        `[data-lfh="verpflegungsstelle"][data-status="${status}"] :is([data-lfh="status"],[data-marke])`,
      );
      await expect(etikett).toHaveText(wort);
    }
    await messeTexte(inhalt, 'stellen');

    // Die Probe hat die Texte wirklich gesehen — sonst wäre ein grüner Lauf trivial wahr.
    const pruefeGesehen = (pflicht: string | RegExp) => {
      const treffer = gemessen.filter((t) =>
        typeof pflicht === 'string' ? t === pflicht : pflicht.test(t),
      );
      expect(treffer.length, `Text ${String(pflicht)} gemessen`).toBeGreaterThan(0);
    };
    for (const tragend of [
      ...KARTEN.flatMap((k) => [k.name, k.wort]),
      /^\d{6}–(\d\d)?\d{4}$/,
      'davon 8 vegan',
      'davon 6 vegan',
      'davon 12 vegan',
      'davon 4 vegan',
      'Kräfte 60 · Betreute 30',
      // Deckungszeile im Dialog „Ausgabe nachtragen“: dort die einzige Angabe der Fehlmenge.
      /^Bedarf \d+ · ausgegeben \d+ · fehlt \d+ EP$/,
      '30 EP',
      'zurückgenommen',
      'Ausgabe',
      'Ausgabe öffnen',
      'Ausgabe nachtragen',
      'Bedarf bearbeiten',
      'Zurücknehmen',
      'Verpflegung',
      /^3 Zeitfenster · 1 mit Unterdeckung$/,
      /^laufend & anstehend \(3\)$/,
      // Dialoge, samt je einem Feld aus dem aufgeklappten Bereich.
      'Bezeichnung',
      'Zeitraum',
      'Einsatzkräfte (EP)',
      'Betreute (EP)',
      'Weitere Personen und Sonderkost',
      'Weitere Personen (EP)',
      'Säugling/Kleinkind',
      'Menge (EP)',
      // „Ort“ heißt seit LLH-1040 „Zuführungsziel“, sobald der Einsatz Stellen hat.
      'Zuführungsziel',
      'Zeitpunkt',
      'Weitere Angaben',
      'Nachforderung',
      'Bemerkung',
      // Primärknöpfe: Kopfknopf und Absende-Knöpfe der Dialoge (LFH-661).
      'Zeitfenster anlegen',
      'Anlegen',
      'Nachtragen',
      // Tertiärtext (`schwach`), bis LFH-643 unter einer Ausnahme.
      'Bedarf',
      'EP',
      'Rest folgt mit der zweiten Tour',
      'davon Sonderkost (EP)',
      // Stellen (LLH-1040): Klappteil des Zeitfensterdialogs, Ansicht „Stellen" samt Statuswörtern.
      /^Art und Stellen/,
      /^Stellen \(2\)$/,
      'Stelle',
      'geplant',
      'aktiv',
      'aufgelöst',
      'Feldküche',
      'Zuführung',
      'warm',
      'kein laufendes Zeitfenster',
      '25 EP ausgegeben',
    ])
      pruefeGesehen(tragend);

    await test.info().attach('kontrastwerte.json', {
      body: JSON.stringify(messwerte, null, 2),
      contentType: 'application/json',
    });
  });
}

/**
 * Ausgabeansicht (LLH-1032, design.md D3/D9): je Einstufung der Kopf mit Rand und Etikett, jeder
 * Text in Kopf, Sonderkost und Tastenfeld, die Legende der Aufgliederung (`aria-hidden`) und die
 * gesperrte Taste „−1“.
 */
for (const modus of ['light', 'dark'] as const) {
  test(`Ausgabeansicht: Kopf und Tasten — Text, Rand und gesperrte Taste im Modus ${modus}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1366, height: 900 });
    await anmelden(page);
    const { id: einsatzId } = await post(page, '/api/incidents', {
      bezeichnung: `E2E 1032 Kontrast ${Date.now()}`,
    });
    const basis = `/api/incidents/${einsatzId}/catering`;
    const jetzt = Date.now();
    const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
    const ids: Record<string, number> = {};
    ids['Frühstück Kontrast'] = (
      await post(page, `${basis}/time-slots`, {
        bezeichnung: 'Frühstück Kontrast',
        von_at: zeit(-40),
        bis_at: zeit(80),
        bedarf_kraefte: 60,
        bedarf_betreute: 30,
        sonderkost: { vegetarisch: 10, vegan: 12 },
      })
    ).id;
    await post(page, `${basis}/time-slots/${ids['Frühstück Kontrast']}/distributions`, {
      menge: 30,
      zeitpunkt_at: zeit(-35),
      sonderkost: { vegetarisch: 10, vegan: 4 },
    });
    ids['Mittag Kontrast'] = (
      await post(page, `${basis}/time-slots`, {
        bezeichnung: 'Mittag Kontrast',
        von_at: zeit(-10),
        bis_at: zeit(110),
        bedarf_kraefte: 30,
        bedarf_betreute: 10,
      })
    ).id;
    await post(page, `${basis}/time-slots/${ids['Mittag Kontrast']}/distributions`, {
      menge: 40,
      zeitpunkt_at: zeit(-5),
    });
    ids['Abendessen Kontrast'] = (
      await post(page, `${basis}/time-slots`, {
        bezeichnung: 'Abendessen Kontrast',
        von_at: zeit(180),
        bis_at: zeit(240),
        bedarf_kraefte: 50,
        bedarf_betreute: 20,
        sonderkost: { vegan: 6 },
      })
    ).id;
    // Empfänger (LLH-1055): eine eingetroffene Gruppe und eine Einheit ohne Eintreffen, damit
    // der Stand „Ohne Ausgabe“ samt „ohne Eintreffen“ gemessen wird (LLH-2419 V2/V4).
    const { id: gruppe } = await post(page, `/api/incidents/${einsatzId}/units`, {
      name: 'Gruppe Kontrast',
    });
    await post(page, `/api/incidents/${einsatzId}/units`, { name: 'Wasserrettung Kontrast' });
    await post(page, `/api/incidents/${einsatzId}/units/${gruppe}/timeline`, {
      art: 'eintreffen',
      // Unter der Rückmeldefrist (Vorgabe 60 min ab Eintreffen): sonst meldet sich die Einheit
      // als überfällig, und das Eingangsband legt sich über die Ausgabe.
      zeitpunkt_at: zeit(-30),
    });

    await page.evaluate((m) => localStorage.setItem('lifeline-hub.theme', m), modus);
    const messwerte: Record<string, unknown>[] = [];
    const gemessen: string[] = [];
    for (const k of KARTEN) {
      await page.goto(`/einsaetze/${einsatzId}/verpflegung/${ids[k.name]}/ausgabe`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
      await expect(page.getByRole('heading', { level: 1, name: k.name })).toBeVisible();
      await page.mouse.move(0, 0);

      const kopf = page.locator('[data-lfh="ausgabe-kopf"]');
      await expect(kopf).toHaveAttribute('data-einstufung', k.stufe);
      await expect(kopf.locator(':is([data-lfh="status"],[data-marke])')).toHaveText(k.wort);
      if (k.stufe !== 'offen') {
        const rand = await randKontrast(kopf, 'left');
        messwerte.push({ modus, karte: k.stufe, art: 'kopfrand', ...rand });
        expect
          .soft(rand.gegenInnen, `${modus}, ${k.stufe}, Kopfrand ${JSON.stringify(rand)}`)
          .toBeGreaterThanOrEqual(ZUSTAND);
      }
      // Das Etikett ist ein randloser `Status` (LLH-1780, „Rahmen heißt bedienbar“); die
      // Einstufung trägt der Kopfrand oben und das Wort.

      // Legende: sichtbar, aber `aria-hidden`.
      const legende = kopf.locator('[data-lfh="aufgliederung-legende"]');
      const l = await kontrast(legende);
      expect
        .soft(l.verhaeltnis, `${modus}, ${k.stufe}, Legende ${JSON.stringify(l)}`)
        .toBeGreaterThanOrEqual(TEXT[modus]);

      // Jeder Text außerhalb gesperrter Knöpfe.
      // Der Stand liegt eingeklappt (LLH-2419 V4): aufklappen, dann messen.
      await page.locator('[data-lfh="ausgabe-einheiten"] .ant-collapse-header').click();
      await expect(page.locator('[data-lfh="verpflegung-stand"]')).toBeVisible();
      await expect(page.locator('.ant-motion-collapse')).toHaveCount(0);
      await page.mouse.move(0, 0);
      for (const bereich of [
        'ausgabe-kopf',
        'ausgabe-sonderkost',
        'zaehltasten',
        'verpflegung-stand',
      ] as const) {
        const knoten = await textknoten(page.locator(`[data-lfh="${bereich}"]`));
        for (const { ziel, text } of knoten) {
          if (await ziel.evaluate((el) => el.closest('button[disabled]') != null)) continue;
          const m = await kontrast(ziel);
          messwerte.push({ modus, karte: k.stufe, flaeche: bereich, wortlaut: text, ...m });
          gemessen.push(text);
          expect
            .soft(
              m.verhaeltnis,
              `${modus}, ${k.stufe}, ${bereich}, „${text}": ${m.verhaeltnis.toFixed(2)} : 1`,
            )
            .toBeGreaterThanOrEqual(TEXT[modus]);
        }
      }

      // Gesperrte Taste: „−1“ ohne Sammlung, mit gestricheltem Rand.
      const minus = page.getByRole('button', { name: '−1', exact: true });
      await expect(minus).toBeDisabled();
      await pruefe(minus, GESPERRT_BODEN, `${modus}/${k.stufe}/−1 gesperrt`);
      await expect(minus).toHaveCSS('border-top-style', 'dashed');
    }
    for (const tragend of [
      'nichts gezählt',
      '+1',
      '+5',
      '+10',
      'Menge …',
      'Bedarf',
      'fehlt',
      'Gruppe Kontrast',
      'Wasserrettung Kontrast',
      'Ohne Ausgabe · 1',
    ]) {
      expect(
        gemessen.filter((t) => t === tragend).length,
        `Text „${tragend}“ gemessen`,
      ).toBeGreaterThan(0);
    }
    await test.info().attach('kontrastwerte-ausgabe.json', {
      body: JSON.stringify(messwerte, null, 2),
      contentType: 'application/json',
    });
  });
}
