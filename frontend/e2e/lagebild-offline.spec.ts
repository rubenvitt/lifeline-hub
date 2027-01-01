import { expect, request, test, type Page } from '@playwright/test';
import { etbVonSetzen } from './etb-kern';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { anmeldenPerApi } from './anmelde-kern';
import { navigateInApp } from './navigation-kern';
import { abmeldenUeberMenue } from './menue-kern';
import { anmeldenAls, benutzerAnlegen, mitgliedEintragen } from './rollen-kern';

// Lagebild ohne Netz lesen (LFH-723, design.md D10).
//
// Der Weg ist der des Feldes: Einsatz mit Netz öffnen, Netz weg, NEU LADEN. Das ist nur mit
// einem Service Worker überhaupt möglich — die Shell muss offline aus dem Precache kommen —,
// deshalb läuft dieser Spec wie `lagekarte-offline-precache.spec.ts` gegen den Prod-Bundle,
// den das e2e-Backend ausliefert (Begründung und Auslieferungspfad stehen dort im Kopf).
//
// DIE VORBEDINGUNGEN SIND TEIL DER AUSSAGE, sonst wäre der Test grün durch Konstruktion:
//  - Der vorgehaltene Stand liegt in der IndexedDB, BEVOR das Netz weggeht (gelesen, nicht
//    auf eine Uhr gewartet — die Speicherung ist gedrosselt).
//  - `/api/health` scheitert offline. Sonst wäre der Offline-Schalter wirkungslos, und die
//    Seiten zeigten schlicht frisch geladene Daten.
//  - Die angezeigte Uhrzeit ist die der Online-Antwort, nicht die des Neuladens.
//
// Die Lagekarte ist hier mit Kopfzahl und Datenstand dabei. Ob sie ihre Ebenen ohne Netz
// ZEICHNET, misst `lagekarte-offline-zeichnen.spec.ts` im Dev-Server — der Prod-Bundle trägt
// den Karten-Haken `__lfhKarte` nicht.

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

const distPfad = fileURLToPath(new URL('../dist', import.meta.url));
const swPfad = `${distPfad}/sw.js`;
const bundleFehlt = !existsSync(swPfad);

const lauf = process.env.LIFELINE_E2E_LAUF;
const backendUrl = lauf
  ? `http://127.0.0.1:${(JSON.parse(lauf) as { backendPort: number }).backendPort}`
  : '';

test.use({ baseURL: backendUrl || undefined });

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

async function post(page: Page, pfad: string, data: unknown): Promise<number> {
  const antwort = await page.request.post(pfad, { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return ((await antwort.json()) as { id: number }).id;
}

/** Service Worker aktiv UND zuständig — Muster und Begründung: `lagekarte-offline-precache`.
 *  `registerType: 'prompt'` setzt kein `clientsClaim`: zuständig wird er erst für eine Seite,
 *  die NACH seiner Aktivierung geladen wurde — deshalb das Neuladen nach `ready`. */
async function serviceWorkerZustaendig(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          if (!reg) return 'keine Registrierung';
          if (reg.active?.state !== 'activated') return `Zustand ${reg.active?.state ?? 'ohne'}`;
          return navigator.serviceWorker.controller ? 'aktiv und zuständig' : 'nicht zuständig';
        }),
      { timeout: 30_000, message: 'Service Worker wird nie aktiv/zuständig' },
    )
    .toBe('aktiv und zuständig');
}

/** Die ersten Elemente der Query-Keys im vorgehaltenen Stand (leer = kein Datensatz). */
async function vorgehalteneKeys(page: Page): Promise<string[] | null> {
  return page.evaluate(
    () =>
      new Promise<string[] | null>((fertig) => {
        const anfrage = indexedDB.open('lifeline-lagebild');
        anfrage.onerror = () => fertig(null);
        anfrage.onsuccess = () => {
          const db = anfrage.result;
          if (!db.objectStoreNames.contains('stand')) {
            db.close();
            fertig(null);
            return;
          }
          const lesen = db.transaction('stand').objectStore('stand').get('client');
          lesen.onsuccess = () => {
            const satz = lesen.result as
              { clientState: { queries: { queryKey: unknown[] }[] } } | undefined;
            db.close();
            fertig(satz ? satz.clientState.queries.map((q) => String(q.queryKey[0])) : null);
          };
          lesen.onerror = () => {
            db.close();
            fertig(null);
          };
        };
      }),
  );
}

/** Die Daten aller vorgehaltenen Queries mit diesem ersten Key-Element, als JSON (leer = keine). */
async function vorgehaltenerInhalt(page: Page, prefix: string): Promise<string> {
  return page.evaluate(
    (gesucht) =>
      new Promise<string>((fertig) => {
        const anfrage = indexedDB.open('lifeline-lagebild');
        anfrage.onerror = () => fertig('');
        anfrage.onsuccess = () => {
          const db = anfrage.result;
          if (!db.objectStoreNames.contains('stand')) {
            db.close();
            fertig('');
            return;
          }
          const lesen = db.transaction('stand').objectStore('stand').get('client');
          lesen.onsuccess = () => {
            const satz = lesen.result as
              | { clientState: { queries: { queryKey: unknown[]; state: { data: unknown } }[] } }
              | undefined;
            db.close();
            const daten = (satz?.clientState.queries ?? [])
              .filter((q) => String(q.queryKey[0]) === gesucht)
              .map((q) => q.state.data);
            fertig(daten.length > 0 ? JSON.stringify(daten) : '');
          };
          lesen.onerror = () => {
            db.close();
            fertig('');
          };
        };
      }),
    prefix,
  );
}

/** Zahl der Einträge der Offline-Queue (ETB) — die Beweissicherung, die nie mitgelöscht wird. */
async function queueEintraege(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((fertig) => {
        const anfrage = indexedDB.open('lifeline-offline');
        anfrage.onerror = () => fertig(-1);
        anfrage.onsuccess = () => {
          const db = anfrage.result;
          if (!db.objectStoreNames.contains('ausstehend')) {
            db.close();
            fertig(0);
            return;
          }
          const zaehlen = db.transaction('ausstehend').objectStore('ausstehend').count();
          zaehlen.onsuccess = () => {
            db.close();
            fertig(zaehlen.result);
          };
          zaehlen.onerror = () => {
            db.close();
            fertig(-1);
          };
        };
      }),
  );
}

const ROUTEN = [
  { name: 'ETB', modul: 'etb', inhalt: 'Offline-Probe Lagemeldung' },
  { name: 'Kräfte', modul: 'kraefteuebersicht', inhalt: 'Offline-Probe Zug' },
  { name: 'Betroffene', modul: 'personen', inhalt: 'Offlineprobe' },
  { name: 'Aufträge', modul: 'auftraege', inhalt: 'Offline-Probe Auftrag' },
  { name: 'Lagekarte', modul: 'lagekarte', inhalt: null },
  // Liste der Bereitstellungsräume (LLH-1318); die Seite eines Raums bleibt draußen.
  {
    name: 'Bereitstellungsräume',
    modul: 'bereitstellungsraeume/liste',
    inhalt: 'Offline-Probe BR',
  },
] as const;

/** Die Prefixe, die nach dem Besuch aller Seiten mindestens auf der Platte liegen. */
const ERWARTETE_PREFIXE = [
  'einsatz',
  'etb',
  'einsatz-einheiten',
  'einsatz-personen',
  'einsatz-auftraege',
  'einsatz-zonen',
  'einsatz-br',
];

test.describe('Lagebild ohne Netz (LFH-723)', () => {
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  test('nach dem Neuladen ohne Netz zeigen die Seiten ihren letzten Stand, gekennzeichnet', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const seitenFehler: string[] = [];
    page.on('pageerror', (f) => seitenFehler.push(f.message));

    await anmelden(page);
    await serviceWorkerZustaendig(page);
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E Funkloch ${Date.now()}`,
    });
    const basis = `/api/incidents/${einsatzId}`;
    await post(page, `${basis}/etb`, {
      typ: 'meldung',
      inhalt: 'Offline-Probe Lagemeldung',
      von: 'ELW 1',
      an: 'Leitstelle',
    });
    const einheit = await post(page, `${basis}/units`, { name: 'Offline-Probe Zug' });
    const position = await page.request.patch(`${basis}/units/${einheit}/position`, {
      data: { lat: 53.0775, lon: 8.8 },
    });
    expect(position.ok(), await position.text()).toBeTruthy();
    await post(page, `${basis}/persons`, { name: 'Offlineprobe' });
    await post(page, `${basis}/tasks`, {
      auftrag_text: 'Offline-Probe Auftrag',
      empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'S3' }],
    });
    await post(page, `${basis}/staging-areas`, { bezeichnung: 'Offline-Probe BR' });

    // (1) Online: jede Seite einmal wirklich laden und ihren Datenstand merken — per Navigation
    //     INNERHALB der App, wie im Betrieb. Ein `page.goto` je Seite lüde jedes Mal das ganze
    //     Dokument neu und verließe die Seite vor Ablauf der 1-s-Drosselung (design.md,
    //     Risiken): der Stand der vorigen Seite erreichte die Platte dann nie.
    const standOnline = new Map<string, string>();
    await page.goto(`/einsaetze/${einsatzId}/etb`);
    for (const route of ROUTEN) {
      await navigateInApp(page, `/einsaetze/${einsatzId}/${route.modul}`);
      const kopf = page.locator('[data-lfh="seitenkopf"]').first();
      if (route.inhalt) await expect(page.getByText(route.inhalt).first()).toBeVisible();
      else await expect(kopf).toContainText('1 verortet');
      // Seitenweit, nicht nur im Seitenkopf: die Aufträge führen ihren Stand im Abschnittskopf.
      const stand = page.getByText(/^Stand \d{4}$/).first();
      await expect(stand).toBeVisible({ timeout: 30_000 });
      standOnline.set(route.name, (await stand.textContent())!);
    }

    // (2) Vorbedingung: der Stand liegt auf der Platte — gelesen, nicht erwartet.
    await expect
      .poll(async () => (await vorgehalteneKeys(page)) ?? [], { timeout: 20_000 })
      .toEqual(expect.arrayContaining(ERWARTETE_PREFIXE));
    // Und nur die Allowlist: ETB-Druck, Chat und Personen-Audit tauchen nicht auf.
    const keys = (await vorgehalteneKeys(page))!;
    expect(keys.filter((k) => /druck|chat|audit/.test(k))).toEqual([]);

    // (3) Netz weg — und nachweislich weg. Die Uhrzeit des Schalters begrenzt unten die
    //     erlaubte Anzeige: eine Seite, die online nach ihrer Ablesung noch einmal abrief
    //     (`staleTime` 10 s), darf eine spätere Online-Minute zeigen, aber keine nach dem
    //     Schalter — das wäre die Zeit des Neuladens.
    const offlineAb = await page.evaluate(() => {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    });
    await page.context().setOffline(true);
    expect(
      await page.evaluate(() =>
        fetch('/api/health', { cache: 'no-store' }).then(
          (a) => `beantwortet ${a.status}`,
          () => 'scheitert',
        ),
      ),
    ).toBe('scheitert');

    // (4) Jede Seite neu laden: Inhalt steht, Datenstand trägt die Online-Uhrzeit und „offline".
    for (const route of ROUTEN) {
      await page.goto(`/einsaetze/${einsatzId}/${route.modul}`);
      await expect(page, `${route.name}: nicht auf der Anmeldung`).not.toHaveURL(/\/login/);
      const kopf = page.locator('[data-lfh="seitenkopf"]').first();
      if (route.inhalt) await expect(page.getByText(route.inhalt).first()).toBeVisible();
      else await expect(kopf).toContainText('1 verortet');
      // Auf dem Lagebild steht ab einer Minute das Alter dazwischen (LLH-1750, „Eine Form für den
      // Datenstand“): „Stand 1731 · vor 2 min · offline“.
      const anzeige = page.getByText(/^Stand \d{4}( · vor [^·]+)? · offline$/).first();
      await expect(anzeige).toBeVisible();
      const uhrzeit = /^Stand (\d{4})/.exec((await anzeige.textContent())!)![1];
      const online = standOnline.get(route.name)!.slice('Stand '.length);
      expect(uhrzeit >= online && uhrzeit <= offlineAb, `${route.name}: ${uhrzeit}`).toBe(true);
    }

    expect(seitenFehler).toEqual([]);
  });

  test('nach dem Abmelden liegt kein Stand mehr auf dem Gerät, die Offline-Queue bleibt', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await anmelden(page);
    await serviceWorkerZustaendig(page);
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E Abmeldung ${Date.now()}`,
    });
    await post(page, `/api/incidents/${einsatzId}/etb`, {
      typ: 'meldung',
      inhalt: 'Offline-Probe vor dem Abmelden',
      von: 'ELW 1',
      an: 'Leitstelle',
    });
    await page.goto(`/einsaetze/${einsatzId}/etb`);
    await expect(page.getByText('Offline-Probe vor dem Abmelden')).toBeVisible();
    await expect
      .poll(async () => (await vorgehalteneKeys(page)) ?? [], { timeout: 20_000 })
      .toContain('etb');

    // Eine vorgemerkte Erfassung: offline absenden, sie liegt dann in der Queue.
    await page.context().setOffline(true);
    await etbVonSetzen(page);
    const feld = page.getByRole('textbox', { name: /Inhalt/ }).first();
    await feld.fill('Offline-Probe in der Queue');
    await feld.press('Enter');
    await expect.poll(() => queueEintraege(page), { timeout: 10_000 }).toBe(1);

    // Abmelden OHNE Netz: der Server-Logout scheitert, lokal wird trotzdem abgemeldet — und
    // gelöscht. Mit Netz spülte der Flush die Queue vor dem Abmelden leer, und „sie bleibt"
    // wäre nicht mehr prüfbar (gemessen).
    await abmeldenUeberMenue(page);

    await expect.poll(() => vorgehalteneKeys(page), { timeout: 10_000 }).toBeNull();
    expect(await queueEintraege(page)).toBe(1);
    await page.context().setOffline(false);
  });
});

// Kaltstart ohne Server (LFH-780, Befund des Spikes LFH-720): die App startet neu, der Server
// fehlt. Die Offline-Identität aus LFH-723 hält die Person angemeldet — trägt sie auch das
// SCHREIBEN? Gemessen wurde vor LFH-723 der Login, und die Erfassung kam erst nach ihm in Gang.
//
// „Kaltstart" heißt hier: die alte Seite ist zu, eine neue im selben Kontext öffnet die App.
// Cookie, Service Worker und IndexedDB bleiben wie auf dem Gerät, vom Speicher der App nichts.
// Ein Neuladen wie oben im Lesetest täte es auch; der eigene Weg schließt aus, dass ein Rest
// der alten Seite (BroadcastChannel, Web Lock) die neue trägt.
test.describe('Kaltstart ohne Server (LFH-780)', () => {
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  /** Einsatz mit einem ETB-Eintrag, das ETB einmal online geladen. Vorbedingung, gelesen statt
   *  erwartet: sein Stand liegt auf der Platte, die Queue ist leer. */
  async function etbVorhalten(page: Page, bezeichnung: string): Promise<number> {
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `${bezeichnung} ${Date.now()}`,
    });
    await post(page, `/api/incidents/${einsatzId}/etb`, {
      typ: 'meldung',
      inhalt: 'Kaltstart-Probe vorher',
      von: 'ELW 1',
      an: 'Leitstelle',
    });
    await page.goto(`/einsaetze/${einsatzId}/etb`);
    await expect(page.getByText('Kaltstart-Probe vorher')).toBeVisible();
    await expect
      .poll(async () => (await vorgehalteneKeys(page)) ?? [], { timeout: 20_000 })
      .toContain('etb');
    expect(await queueEintraege(page)).toBe(0);
    return einsatzId;
  }

  /** Netz weg — und nachweislich weg. */
  async function netzWeg(page: Page) {
    await page.context().setOffline(true);
    expect(
      await page.evaluate(() =>
        fetch('/api/health', { cache: 'no-store' }).then(
          (a) => `beantwortet ${a.status}`,
          () => 'scheitert',
        ),
      ),
    ).toBe('scheitert');
  }

  /**
   * Die App neu starten: alte Seite zu, neue Seite im selben Kontext. `spaeterMs` stellt die Uhr
   * der neuen Seite vor, sie läuft von da an normal weiter: der vorgehaltene Stand ist dann so alt
   * wie nach einer Pause, ohne dass der Test sie abwartet.
   */
  async function kaltstart(page: Page, pfad: string, spaeterMs = 0): Promise<Page> {
    const app = await page.context().newPage();
    await page.close();
    if (spaeterMs > 0) await app.clock.install({ time: new Date(Date.now() + spaeterMs) });
    await app.goto(pfad);
    return app;
  }

  /** Nach einer Pause ist jeder Stand älter als die 10 s, in denen die App nicht neu abruft. */
  const PAUSE_MS = 5 * 60_000;

  /**
   * Kaltstart ins ETB nach einer Pause, bis Einsatz, Freigaben und ETB-Liste endgültig gescheitert
   * sind. Vorher steht der vorgehaltene Stand in jedem Fall da, und der Test bewiese nichts. Die
   * Freigaben zählen mit, weil den Einsatz daneben auch die Probe des Live-Stroms abfragt.
   * `gescheitert` wartet ebenso auf weitere Abrufe des Einsatzes.
   */
  async function kaltstartNachPause(page: Page, einsatzId: number) {
    const kopf = `/api/incidents/${einsatzId}`;
    const fehlversuche = new Map<string, number>();
    page.context().on('requestfailed', (anfrage) => {
      const { pathname, search } = new URL(anfrage.url());
      fehlversuche.set(pathname + search, (fehlversuche.get(pathname + search) ?? 0) + 1);
    });
    /** Endgültig gescheitert: ein Versuch und zwei Wiederholungen (`api/queryClient.ts`). */
    const istGescheitert = (pfad: string) =>
      [...fehlversuche].some(([adresse, n]) => adresse.split('?')[0] === kopf + pfad && n >= 3);
    const gescheitert = (...pfade: string[]) =>
      expect
        .poll(() => pfade.filter((pfad) => !istGescheitert(pfad)), { timeout: 30_000 })
        .toEqual([]);
    await netzWeg(page);
    const app = await kaltstart(page, `/einsaetze/${einsatzId}/etb`, PAUSE_MS);
    await gescheitert('', '/module-access', '/etb');
    return { app, gescheitert };
  }

  /** Erfasst offline einen ETB-Eintrag über die Schnellerfassung; er liegt danach in der Queue. */
  async function offlineErfassen(app: Page, inhalt: string) {
    // Erst der Inhalt, dann die Adresse: `not.toHaveURL` gälte schon vor einer Umleitung.
    await expect(app.getByText('Kaltstart-Probe vorher')).toBeVisible();
    await expect(app, 'Kaltstart ohne Server: nicht auf der Anmeldung').not.toHaveURL(/\/login/);
    await expect(app.getByText(/^Stand \d{4} · offline$/).first()).toBeVisible();
    await etbVonSetzen(app);
    const feld = app.getByRole('textbox', { name: /Inhalt/ }).first();
    await feld.fill(inhalt);
    await feld.press('Enter');
    await expect.poll(() => queueEintraege(app), { timeout: 10_000 }).toBe(1);
  }

  test('ohne Anmeldung ins ETB: die Erfassung landet in der Queue und geht mit dem Server hinaus', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await anmelden(page);
    await serviceWorkerZustaendig(page);
    const einsatzId = await etbVorhalten(page, 'E2E Kaltstart');

    await netzWeg(page);
    const app = await kaltstart(page, `/einsaetze/${einsatzId}/etb`);
    const seitenFehler: string[] = [];
    app.on('pageerror', (f) => seitenFehler.push(f.message));
    await offlineErfassen(app, 'Kaltstart-Probe offline erfasst');

    // Server zurück: die Queue leert sich, ohne neue Anmeldung. Chromium meldet nach einem
    // Start unter dem Offline-Schalter `onLine === true` (offline/AGENTS.md) — dann kommt kein
    // `online`-Ereignis, und der Backoff des Abgleichs trägt; daher die lange Frist.
    await app.context().setOffline(false);
    await expect.poll(() => queueEintraege(app), { timeout: 60_000 }).toBe(0);
    await expect(app).not.toHaveURL(/\/login/);
    const etb = await app.request.get(`/api/incidents/${einsatzId}/etb`);
    expect(etb.ok(), await etb.text()).toBeTruthy();
    expect(await etb.text()).toContain('Kaltstart-Probe offline erfasst');
    expect(seitenFehler).toEqual([]);
  });

  test('eine auf dem Server beendete Sitzung zeigt nach der Rückkehr „Sitzung beendet“, die Queue bleibt', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await anmelden(page);
    await serviceWorkerZustaendig(page);
    const einsatzId = await etbVorhalten(page, 'E2E Kaltstart 401');

    // Die Sitzung endet auf dem Server, das Gerät behält sein Cookie — wie ein Ablauf während
    // der Funkstille. Abgemeldet wird aus einem eigenen Anfragekontext mit demselben Cookie (ein
    // Logout aus der Seite nähme das Cookie mit), und erst NACH dem Netz: sonst sähe die noch
    // offene alte Seite die 401 zuerst und räumte den vorgehaltenen Stand vor dem Kaltstart.
    await netzWeg(page);
    const fremd = await request.newContext({
      baseURL: backendUrl,
      storageState: await page.context().storageState(),
    });
    const abmeldung = await fremd.post('/api/auth/logout');
    expect(abmeldung.status(), await abmeldung.text()).toBe(204);
    await fremd.dispose();

    const app = await kaltstart(page, `/einsaetze/${einsatzId}/etb`);
    await offlineErfassen(app, 'Kaltstart-Probe für die Beweissicherung');

    // Server zurück: jetzt antwortet er mit 401 — das ist eine Antwort über die Sitzung, kein
    // Leitungsfehler, also Anmeldung: als Dialog über der Seite, die offline gestartete Sitzung
    // zählt als Betrieb (LLH-1770). Die Erfassung bleibt in der Queue (Beweissicherung).
    await app.context().setOffline(false);
    await expect(app.getByRole('dialog', { name: 'Sitzung beendet' })).toBeVisible({
      timeout: 60_000,
    });
    await expect(app).not.toHaveURL(/\/login/);
    expect(await queueEintraege(app)).toBe(1);
  });

  test('nach einer Pause bleibt der Einsatz lesbar, auch wenn jeder Abruf scheitert, und lädt mit dem Server neu', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await anmelden(page);
    await serviceWorkerZustaendig(page);
    const einsatzId = await etbVorhalten(page, 'E2E Pause');
    const kopf = (p: Page) => p.locator('[data-lfh="rahmen-kopf"]');
    await post(page, `/api/incidents/${einsatzId}/units`, { name: 'Kaltstart-Probe Zug' });
    await post(page, `/api/incidents/${einsatzId}/tasks`, {
      auftrag_text: 'Kaltstart-Probe Auftrag',
      empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'S3' }],
    });
    // Die Kräfte zuletzt: ihr Stand auf der Platte belegt auch den der Seiten davor.
    await navigateInApp(page, `/einsaetze/${einsatzId}/ueberblick`);
    await expect(page.getByText('Kaltstart-Probe Auftrag').first()).toBeVisible();
    await navigateInApp(page, `/einsaetze/${einsatzId}/kraefteuebersicht`);
    await expect(page.getByText('Kaltstart-Probe Zug').first()).toBeVisible();
    // Der Inhalt, nicht nur der Schlüssel: die Einheiten liegen schon seit dem ETB auf der Platte,
    // als leere Liste von vor dem Anlegen (LLH-2704). Ihr neuer Stand folgt erst mit dem nächsten
    // gedrosselten Schreiben, und das entfiele mit dem Kaltstart.
    await expect
      .poll(() => vorgehaltenerInhalt(page, 'einsatz-einheiten'), { timeout: 20_000 })
      .toContain('Kaltstart-Probe Zug');
    await expect
      .poll(() => vorgehaltenerInhalt(page, 'einsatz-auftraege'), { timeout: 20_000 })
      .toContain('Kaltstart-Probe Auftrag');

    const { app, gescheitert } = await kaltstartNachPause(page, einsatzId);
    // Bedienen statt nur ansehen: Kräfte, Überblick und zurück, alle lesen denselben Einsatz.
    await expect(app.getByText('Kaltstart-Probe vorher')).toBeVisible();
    await navigateInApp(app, `/einsaetze/${einsatzId}/kraefteuebersicht`);
    await gescheitert('/units', '/vehicles', '/personnel');
    await expect(app.getByText('Kaltstart-Probe Zug').first()).toBeVisible();
    await navigateInApp(app, `/einsaetze/${einsatzId}/ueberblick`);
    await expect(app.getByRole('heading', { name: 'Überblick' })).toBeVisible();
    await expect(kopf(app)).toContainText('E2E Pause');
    await gescheitert('/tasks');
    await expect(app.getByText('Kaltstart-Probe Auftrag').first()).toBeVisible();
    await navigateInApp(app, `/einsaetze/${einsatzId}/etb`);
    await expect(app.getByText('Kaltstart-Probe vorher')).toBeVisible();
    // Die Uhr der App geht hier `PAUSE_MS` vor: Kurz vor Mitternacht ist der Stand von gestern und
    // trägt den Tag („Stand 302356“, LLH-2753).
    await expect(
      app.getByText(/^Stand (\d{2})?\d{4}( · vor [^·]+)? · offline$/).first(),
    ).toBeVisible();
    await expect(app.getByText('Einsatz konnte nicht geladen werden')).toHaveCount(0);

    // Was andere inzwischen geschrieben haben, kommt mit dem Server von selbst: der Live-Strom
    // liefert Verpasstes nicht nach, wenn er vor dem Neuladen nie stand.
    await post(app, `/api/incidents/${einsatzId}/etb`, {
      typ: 'meldung',
      inhalt: 'Von nebenan während der Funkstille',
      von: 'ELW 1',
      an: 'Leitstelle',
    });
    await app.context().setOffline(false);
    await expect(app.getByText('Von nebenan während der Funkstille')).toBeVisible({
      timeout: 60_000,
    });
  });

  test('wurde der Zugriff währenddessen entzogen, steht mit dem Server die Sackgasse, und das Gerät hält nichts mehr vor', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await anmelden(page);
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E Entzug ${Date.now()}`,
    });
    await post(page, `/api/incidents/${einsatzId}/etb`, {
      typ: 'meldung',
      inhalt: 'Kaltstart-Probe vorher',
      von: 'ELW 1',
      an: 'Leitstelle',
    });
    const konto = await benutzerAnlegen(page, 'fuehrungspersonal');
    await mitgliedEintragen(page, String(einsatzId), konto.id, 'fuehrungspersonal');
    const admin = await request.newContext({
      baseURL: backendUrl,
      storageState: await page.context().storageState(),
    });
    await page.context().clearCookies();
    await anmeldenAls(page, konto.benutzername, konto.passwort);
    await serviceWorkerZustaendig(page);
    await page.goto(`/einsaetze/${einsatzId}/etb`);
    await expect(page.getByText('Kaltstart-Probe vorher')).toBeVisible();
    await expect
      .poll(async () => (await vorgehalteneKeys(page)) ?? [], { timeout: 20_000 })
      .toEqual(expect.arrayContaining(['einsatz', 'etb']));

    const { app } = await kaltstartNachPause(page, einsatzId);
    await expect(app.getByText('Kaltstart-Probe vorher')).toBeVisible();
    const entzug = await admin.delete(`/api/incidents/${einsatzId}/members/${konto.id}`);
    expect(entzug.ok(), await entzug.text()).toBe(true);
    await admin.dispose();

    await app.context().setOffline(false);
    await expect(app.getByText('Kein Zugriff auf diesen Einsatz')).toBeVisible({ timeout: 60_000 });
    await expect(app.getByText('Kaltstart-Probe vorher')).toHaveCount(0);
    await expect
      .poll(async () => (await vorgehalteneKeys(app)) ?? [], { timeout: 20_000 })
      .not.toEqual(expect.arrayContaining(['etb']));
    expect(await vorgehalteneKeys(app)).not.toContain('einsatz');

    // Auch ein weiterer Start ohne Netz bringt den entzogenen Einsatz nicht zurück.
    await netzWeg(app);
    await app.reload();
    await expect(app.getByText('Einsatz konnte nicht geladen werden')).toBeVisible({
      timeout: 30_000,
    });
    await expect(app.getByText('Kaltstart-Probe vorher')).toHaveCount(0);
    await app.context().setOffline(false);
  });
});

// Ein Abruf scheitert, während die Seite offen bleibt: Der alte Stand steht weiter da, meldet aber
// keine Ruhe, und mit dem Server lädt er von selbst nach (`offline/AGENTS.md`, „Erholung nach einem
// Verbindungsfehler“). Ohne Service Worker in Kontrolle (keine zweite Ladung), damit `page.route`
// jede Anfrage der Seite sieht.
test.describe('Alter Stand bei offener Seite', () => {
  test.skip(bundleFehlt, 'Prod-Bundle fehlt (frontend/dist/sw.js) — vorher `pnpm build`');
  test.skip(!lauf, 'LIFELINE_E2E_LAUF fehlt — Backend-Port unbekannt');

  const alarmzeile = (page: Page) => page.locator('[data-lfh="alarm-zeile"]');
  const VERALTET = /Stand womöglich veraltet/;
  const RUHE = 'Kein akuter Handlungsbedarf';

  test('ein 502 des Gateways: keine Ruhe aus altem Stand, und das nächste Lebenszeichen heilt ihn', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await anmelden(page);
    const einsatzId = await post(page, '/api/incidents', { bezeichnung: `E2E 502 ${Date.now()}` });
    await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
    await expect(alarmzeile(page)).toContainText(RUHE);

    const abschnitte = `**/api/incidents/${einsatzId}/sectors`;
    await page.route(abschnitte, (route) =>
      route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }),
    );
    // Das Live-Ereignis des neuen Abschnitts stößt den Abruf an, der am Gateway scheitert.
    await post(page, `/api/incidents/${einsatzId}/sectors`, {
      name: 'Deich Süd',
      lagezustand: 'kritisch',
    });
    await expect(alarmzeile(page)).toHaveAttribute('data-stand', 'unvollstaendig');
    await expect(alarmzeile(page)).toContainText('Einsatzabschnitte');
    await expect(alarmzeile(page)).not.toContainText(RUHE);
    await expect(page.getByText(VERALTET)).toBeVisible();

    // Kein weiteres Ereignis: Nur die Erholung lädt den Abschnitt nach.
    await page.unroute(abschnitte);
    await expect(alarmzeile(page)).toContainText('kritisch: Deich Süd', { timeout: 60_000 });
    await expect(alarmzeile(page)).toHaveAttribute('data-stand', 'vollstaendig');
    await expect(page.getByText(VERALTET)).toHaveCount(0);
  });

  test('verbindet der Browser denselben Strom neu, lädt nach, was im Ausfall scheiterte', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await anmelden(page);
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E Rückkehr ${Date.now()}`,
    });
    // Zählt die gebauten Quellen: Ein Neuaufbau durch die App gliche voll ab und bewiese nichts.
    await page.addInitScript(() => {
      const w = window as unknown as { quellen: number };
      w.quellen = 0;
      window.EventSource = class extends EventSource {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init);
          w.quellen += 1;
        }
      };
    });
    const gebauteQuellen = () =>
      page.evaluate(() => (window as unknown as { quellen: number }).quellen);
    // Ein kurzer Strom statt des echten: Er endet nach seinem Inhalt, und der Browser verbindet
    // dieselbe Quelle neu. So fehlt der Herzschlag. Im Ausfall bleibt die neue Verbindung ohne
    // Antwort: Ein Abbruch schlösse die Quelle, und die App baute eine neue mit Vollabgleich auf;
    // der heilte auch ohne die Erholung.
    let ausfall = false;
    let rueckkehr = () => {};
    const zurueck = new Promise<void>((fertig) => (rueckkehr = fertig));
    let ereignis = '';
    let verbindungen = 0;
    await page.route(`**/api/incidents/${einsatzId}/live`, async (route) => {
      if (ausfall) await zurueck;
      verbindungen += 1;
      const inhalt = ereignis;
      if (inhalt) ausfall = true;
      await route.fulfill({
        contentType: 'text/event-stream',
        body: `retry: 1000\nid: 7\nevent: position\ndata: {}\n\n${inhalt}`,
      });
    });
    let gescheitert = 0;
    await page.route(`**/api/incidents/${einsatzId}/sectors`, (route) => {
      if (!ausfall) return route.fallback();
      gescheitert += 1;
      return route.abort('connectionrefused');
    });
    await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
    await expect(alarmzeile(page)).toContainText(RUHE);

    ereignis = `event: abschnitt\ndata: {"einsatz_id":${einsatzId}}\n\n`;
    await expect(alarmzeile(page)).toHaveAttribute('data-stand', 'unvollstaendig', {
      timeout: 30_000,
    });
    await expect(alarmzeile(page)).not.toContainText(RUHE);
    // Ein Versuch und zwei Wiederholungen: Ohne Beleg der Rückkehr kommt kein weiterer dazu.
    expect(gescheitert).toBe(3);
    await post(page, `/api/incidents/${einsatzId}/sectors`, {
      name: 'Deich Süd',
      lagezustand: 'kritisch',
    });

    ereignis = '';
    const vorher = verbindungen;
    const quellen = await gebauteQuellen();
    ausfall = false;
    rueckkehr();
    await expect(alarmzeile(page)).toContainText('kritisch: Deich Süd', { timeout: 60_000 });
    expect(verbindungen, 'der Strom hat neu verbunden').toBeGreaterThan(vorher);
    expect(await gebauteQuellen(), 'dieselbe Quelle, keine neue').toBe(quellen);
    await expect(page.getByText(VERALTET)).toHaveCount(0);
  });

  // Ein Eintrag im Zugriffsprotokoll belegt, dass eine Person etwas angesehen hat. Lüde die Erholung
  // diese Abrufe nach, stünde dort ein Zugriff, den niemand getan hat (`offline/AGENTS.md`).
  for (const [seite, pfad, abruf] of [
    ['Personendetail', '', ''],
    ['Druckansicht einer Person', '/druck', '/print'],
  ] as const) {
    test(`${seite}: nach der Störung lädt nur die Person neu, das Protokoll bleibt leer`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await anmelden(page);
      const einsatzId = await post(page, '/api/incidents', {
        bezeichnung: `E2E Protokoll ${Date.now()}`,
      });
      const basis = `/api/incidents/${einsatzId}`;
      const personId = await post(page, `${basis}/persons`, { name: 'Muster' });
      const eintraege = async () => {
        const antwort = await page.request.get(`${basis}/persons/${personId}/audit`);
        expect(antwort.ok()).toBeTruthy();
        return ((await antwort.json()) as unknown[]).length;
      };
      expect(await eintraege()).toBe(0);

      // Beide Abrufe scheitern am Gateway: der protokollierte und daneben ein gewöhnlicher.
      const protokolliert = `${basis}/persons/${personId}${abruf}`;
      const gewoehnlich = `${basis}/module-counts`;
      const gesehen = { protokolliert: 0, gewoehnlich: 0 };
      page.on('request', (r) => {
        const ziel = new URL(r.url()).pathname;
        if (ziel === protokolliert) gesehen.protokolliert += 1;
        if (ziel === gewoehnlich) gesehen.gewoehnlich += 1;
      });
      const gestoert = (url: URL) => [protokolliert, gewoehnlich].includes(url.pathname);
      await page.route(gestoert, (route) =>
        route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }),
      );
      await page.goto(`/einsaetze/${einsatzId}/personen/${personId}${pfad}`);
      const erneut = page.getByRole('button', { name: /^Erneut (abrufen|laden)$/ });
      await expect(erneut).toBeVisible();
      await expect.poll(() => gesehen.gewoehnlich).toBeGreaterThan(0);

      // Der Server ist zurück: Die Erholung holt den gewöhnlichen Abruf, den protokollierten nicht.
      const geholt = page.waitForResponse(
        (r) => new URL(r.url()).pathname === gewoehnlich && r.ok(),
        { timeout: 60_000 },
      );
      await page.unroute(gestoert);
      await geholt;
      expect(gesehen.protokolliert, 'nur der Abruf beim Öffnen').toBe(1);
      expect(await eintraege()).toBe(0);

      await erneut.click();
      await expect(erneut).toHaveCount(0);
      await expect(page.getByText('Muster').first()).toBeVisible();
      expect(gesehen.protokolliert).toBe(2);
      expect(await eintraege()).toBe(1);
    });
  }

  test('bricht nur der Live-Strom ab, meldet die Zeile keine Ruhe; der erste Beleg verbindet sofort', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await anmelden(page);
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E Strom ${Date.now()}`,
    });
    // Ein kurzer Strom statt des echten: Er endet nach seinem Inhalt, und der Browser verbindet neu.
    let verbindungen = 0;
    let antwort: 'kurz' | '502' | 'echt' = 'kurz';
    await page.route(`**/api/incidents/${einsatzId}/live`, (route) => {
      verbindungen += 1;
      if (antwort === 'echt') return route.continue();
      return antwort === '502'
        ? route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' })
        : route.fulfill({
            contentType: 'text/event-stream',
            body: 'retry: 500\nid: 7\nevent: position\ndata: {}\n\n',
          });
    });
    await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
    await expect(alarmzeile(page)).toContainText(RUHE);

    // Unter der Schwelle: Vier normale Neuaufbauten ändern die Zeile nicht.
    await page.evaluate(() => {
      const zeile = document.querySelector('[data-lfh="alarm-zeile"]')!;
      const w = window as unknown as { staende: string[] };
      w.staende = [];
      new MutationObserver(() => w.staende.push(zeile.getAttribute('data-stand')!)).observe(zeile, {
        attributeFilter: ['data-stand'],
      });
    });
    const beginn = verbindungen;
    await expect.poll(() => verbindungen, { timeout: 30_000 }).toBeGreaterThan(beginn + 3);
    const staende = () => page.evaluate(() => (window as unknown as { staende: string[] }).staende);
    expect(await staende()).toEqual([]);

    // Der Strom fällt aus, jeder Abruf glückt weiter: Neues käme trotzdem nicht mehr an.
    antwort = '502';
    await expect(alarmzeile(page)).toHaveAttribute('data-stand', 'unvollstaendig');
    await expect(alarmzeile(page)).toContainText('Live-Verbindung');
    await expect(alarmzeile(page)).not.toContainText(RUHE);

    // Jetzt der ganze Server, bis der nächste Versuch von selbst erst in 30 bis 45 s käme.
    const zurueckImTab = () =>
      page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const alles = (url: URL) => url.pathname.startsWith('/api/') && !url.pathname.endsWith('/live');
    await page.route(alles, (route) => route.abort('connectionrefused'));
    const vorAusfall = verbindungen;
    await expect
      .poll(() => verbindungen, { timeout: 60_000 })
      .toBeGreaterThanOrEqual(vorAusfall + 3);
    // Ein Abruf scheitert, damit der Ausfall belegt ist.
    await zurueckImTab();
    await expect(page.getByText(VERALTET)).toBeVisible({ timeout: 20_000 });

    // Der Server ist zurück, der Strom weiß es noch nicht: Der erste gelungene Abruf sagt es ihm.
    antwort = 'echt';
    await page.unroute(alles);
    const wartend = verbindungen;
    await zurueckImTab();
    await expect.poll(() => verbindungen, { timeout: 12_000 }).toBeGreaterThan(wartend);
    await expect(alarmzeile(page)).toHaveAttribute('data-stand', 'vollstaendig');
    await expect(alarmzeile(page)).toContainText(RUHE);
  });
});
