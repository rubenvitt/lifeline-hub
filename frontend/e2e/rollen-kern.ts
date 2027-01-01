import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { kontoAnlegen } from './konto-anlegen';

/**
 * Rollen für die Layout-Gates (LFH-435). Ein Gate, das nur als `admin` misst, läuft durch die
 * freien Zweige der Oberfläche; die gesperrten (Rechtehinweis, Tag „Keine Berechtigung",
 * Sperrgrund) sind oft breiter und blieben ungeprüft — so entstand der Überlauf in LFH-337.
 *
 * Drei Rollen, jede deckt eine Achse
 * (openspec/changes/archive/2026-09-30-lfh-435-e2e-gates-nicht-privilegiert/design.md, D3):
 *  - `beobachter`: System `keiner`, Org `keine`, Einsatzrolle `beobachter` — weder
 *    Verwaltungs- noch Schreibrecht, also alle Nur-Lese-Zweige in einem Benutzer.
 *  - `fuehrungskraft`: Org-Rolle `fuehrungskraft` — kommt in die Verwaltung, ist dort aber kein
 *    System-Admin (Sperrgründe, Rechtehinweis).
 *  - `fuehrungspersonal`: Einsatzrolle — schreibt, leitet aber nicht (Module, Mitglieder).
 *
 * Der Wechsel läuft im SELBEN Kontext (API-Logout im geteilten Cookie-Jar, dann API-Login und
 * frisches Laden der Einsatzliste, `anmelde-kern.ts`):
 * `page.route`-Stubs und `addInitScript`-Einstellungen bleiben so erhalten. Danach jede Route
 * frisch per `goto` ansteuern, sonst trifft eine Seite mit alter Kennung auf 412 (LFH-387).
 */

export const ADMIN = 'admin';
export const ADMIN_PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

/**
 * Startpasswort, mit dem das Backend eines Laufs den Admin anlegt (`--admin-password`). Es gilt
 * nur für die erste Anmeldung (AUTH-09): die Vorbereitung des Laufs legt damit einmal `ADMIN_PW`
 * fest (`startAdminAnmelden`), danach melden sich alle Specs mit `ADMIN_PW` an.
 */
export const ADMIN_START_PW = `${ADMIN_PW}-start`;

/**
 * Erste Anmeldung des Start-Admins in `api`: Login mit dem Startpasswort, dann
 * `POST /api/auth/password/set` mit `ADMIN_PW`. Der Kontext ist danach angemeldet. Muster wie
 * `kontoAnlegen` für Konten unter Änderungszwang (LFH-1121).
 */
export async function startAdminAnmelden(api: APIRequestContext) {
  const login = await api.post('/api/auth/login', {
    data: { benutzername: ADMIN, passwort: ADMIN_START_PW },
  });
  expect(login.ok(), `Admin-Anmeldung: ${login.status()} ${await login.text()}`).toBe(true);
  expect(await login.json(), 'Start-Admin unter Änderungszwang').toEqual({
    passwort_wechsel_erforderlich: true,
  });
  const festgelegt = await api.post('/api/auth/password/set', {
    data: { neues_passwort: ADMIN_PW },
  });
  expect(festgelegt.ok(), `Admin-Passwort festlegen: ${festgelegt.status()}`).toBe(true);
}

export type Rolle = 'beobachter' | 'fuehrungskraft' | 'fuehrungspersonal' | 'mitarbeit';

export interface Konto {
  id: number;
  benutzername: string;
  passwort: string;
  /** Steht im Kopf am Benutzermenü, wo die Rolle keine Einsatzfunktion trägt (LLH-1900). */
  anzeigename: string;
}

/** Anmelden über die API (`anmelde-kern.ts`, LLH-1665); das Formular prüfen die Anmelde-Specs. */
export async function anmeldenAls(
  page: Page,
  benutzer: string,
  passwort: string,
  optionen?: { startseite?: boolean },
) {
  await anmeldenPerApi(page, benutzer, passwort, optionen);
}

/** Meldet im Formular der schon offenen Anmeldeseite an, ohne sie neu zu laden (LLH-1517). */
export async function anmeldenImFormular(page: Page, benutzer: string, passwort: string) {
  await page.getByLabel('Benutzername').fill(benutzer);
  await page.getByLabel('Passwort').fill(passwort);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).toHaveURL(/\/einsaetze/);
}

export async function anmeldenAlsAdmin(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenAls(page, ADMIN, ADMIN_PW, optionen);
}

let zaehler = 0;

/**
 * Legt einen Benutzer an; die angemeldete Sitzung muss ein Admin sein. Ohne `org_rolle` gilt
 * `keiner`/`keine` — die Einsatzrolle kommt erst über {@link mitgliedEintragen}.
 *
 * KURZER Anzeigename als Vorgabe: die Benutzerliste ist global und die Temp-DB lebt über den
 * ganzen Lauf. Dutzende langer Namen verbreiterten die fixierte Namensspalte in
 * `/admin/benutzer` und färbten `fokus-verdeckung` rot (Befund LFH-819). Wer langen Stoff
 * braucht, übergibt ihn ausdrücklich.
 */
export async function benutzerAnlegen(
  page: Page,
  rolle: Rolle,
  anzeigename = `E2E ${rolle}`,
): Promise<Konto> {
  zaehler += 1;
  const benutzername = `e2e-${rolle}-${Date.now()}-${zaehler}-${Math.floor(Math.random() * 1e6)}`;
  const passwort = `e2e-${rolle}-passwort-123`;
  // Ein still gescheitertes Seeding führte zurück in den Admin-Zustand — grün durch Nichtstun;
  // `kontoAnlegen` prüft Anlage und Erstwechsel (LFH-1121).
  const { id } = await kontoAnlegen(page.request, {
    anzeigename,
    benutzername,
    passwort,
    ...(rolle === 'fuehrungskraft' ? { org_rolle: 'fuehrungskraft' as const } : {}),
  });
  return { id, benutzername, passwort, anzeigename };
}

/** Trägt den Benutzer mit Einsatzrolle ein; die Sitzung muss die Einsatzleitung sein. */
export async function mitgliedEintragen(
  page: Page,
  einsatzId: string,
  benutzerId: number,
  einsatzRolle: 'beobachter' | 'mitarbeit' | 'fuehrungspersonal' | 'einsatzleitung',
) {
  const antwort = await page.request.put(`/api/incidents/${einsatzId}/members/${benutzerId}`, {
    data: { einsatz_rolle: einsatzRolle },
  });
  expect(
    antwort.ok(),
    `Mitglied ${einsatzRolle}: ${antwort.status()} ${await antwort.text()}`,
  ).toBe(true);
}

async function abmelden(page: Page) {
  const abgemeldet = await page.request.post('/api/auth/logout');
  expect(abgemeldet.ok(), `Abmelden: ${abgemeldet.status()}`).toBe(true);
}

/** Wechselt die Sitzung im selben Kontext auf `konto`. */
export async function wechsleZu(page: Page, konto: Pick<Konto, 'benutzername' | 'passwort'>) {
  await abmelden(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort);
}

/**
 * Wechselt die Sitzung im selben Kontext zurück auf den Admin. Ein Objekt mit dem Schlüssel
 * `passwort` und der Kennwort-Konstante im Spec hielt GitGuardian für ein echtes Passwort
 * (LLH-1317); dieser Weg reicht Name und Kennwort nur als Argumente weiter.
 */
export async function wechsleZuAdmin(page: Page) {
  await abmelden(page);
  await anmeldenAlsAdmin(page);
}

/**
 * Quittiert alle offenen Benachrichtigungen von `konto` in einem eigenen API-Kontext. Die Aufnahme
 * in einen Einsatz meldet „Aufgenommen in …“ (Spec `benachrichtigungen`); ohne Quittung stünde
 * dieser Toast über der Oberfläche, die ein Rollen-Gate gerade misst oder antippt.
 */
export async function benachrichtigungenQuittieren(
  konto: Pick<Konto, 'benutzername' | 'passwort'>,
) {
  const person = await request.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const login = await person.post('/api/auth/login', {
      data: { benutzername: konto.benutzername, passwort: konto.passwort },
    });
    expect(login.ok(), `Anmelden ${konto.benutzername}: ${login.status()}`).toBe(true);
    const liste = await person.get('/api/notifications?offen=true');
    expect(liste.ok(), `Benachrichtigungen: ${liste.status()}`).toBe(true);
    for (const { id } of (await liste.json()) as { id: number }[]) {
      const quittiert = await person.post(`/api/notifications/${id}/acknowledge`);
      expect(quittiert.ok(), `Quittieren ${id}: ${quittiert.status()}`).toBe(true);
    }
    expect((await person.post('/api/auth/logout')).ok()).toBe(true);
  } finally {
    await person.dispose();
  }
}

/**
 * Legt den Benutzer der Rolle an, trägt ihn (bei Einsatzrollen) in `einsatzId` ein und wechselt
 * die Sitzung auf ihn. Die aktuelle Sitzung muss der Admin sein, der den Einsatz angelegt hat.
 */
export async function wechsleZuRolle(page: Page, rolle: Rolle, einsatzId?: string): Promise<Konto> {
  const konto = await benutzerAnlegen(page, rolle);
  if (rolle !== 'fuehrungskraft') {
    if (!einsatzId) throw new Error(`Rolle ${rolle} braucht einen Einsatz`);
    await mitgliedEintragen(page, einsatzId, konto.id, rolle);
  }
  await benachrichtigungenQuittieren(konto);
  await wechsleZu(page, konto);
  return konto;
}
