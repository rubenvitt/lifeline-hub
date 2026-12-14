import { request, type APIRequestContext, type Page } from '@playwright/test';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Helfer alarmieren“ (`docs/anwender/kapitel/helfer-alarmieren.md`), nur die
 * Abläufe im Web; die Bilder der Helfer-App (Karte „Alarmierung“, Alarmseite) entstehen über
 * `scripts/helfer/doku-bilder.sh`. Helfergeräte beantragt die Spec wie die App ohne Sitzung
 * (`POST /api/helper-devices/enroll`, wie `helfer-anmelden.bilder.ts`). Erreichbar macht sie sie
 * wie die Apps: ein iPhone über die Push-Anmeldung am Gerät (`PUT …/me/push`), ein Android-Handy
 * über einen kurzen Besuch der Live-Route (`GET …/me/live` schreibt `live_verbunden_at`). Die
 * Antworten gibt sie über die Geräterouten (`…/me/alarms/{id}/response`, danach `…/join` mit
 * `alarm_id` wie die App), wie `tests/helfer_alarm.rs`.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/helfer-alarmieren.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   gruppen.png         frontend/src/stammdaten/HelferGruppenPaneel.tsx
 *   alarmieren.png      frontend/src/pages/einstellungen/HelferAlarmDialog.tsx
 *   rueckmeldungen.png  frontend/src/pages/einstellungen/HelferAlarmPaneel.tsx,
 *                       frontend/src/pages/einstellungen/helferAlarmKern.ts
 */

const KAPITEL = 'helfer-alarmieren';
const TEXT = 'Treffpunkt Gerätehaus, Tor 2';

/** Wie das Handy erreichbar ist: iPhone mit Push-Anmeldung, Android mit Live-Route, oder gar nicht. */
type Weg = 'ios' | 'android' | 'keiner';

interface Helfer {
  name: string;
  geraet: string;
  gruppe: 'Sanität' | 'Logistik';
  weg: Weg;
}

const HELFENDE: readonly Helfer[] = [
  { name: 'Anna K.', geraet: 'iPhone 16', gruppe: 'Sanität', weg: 'ios' },
  { name: 'Ben S.', geraet: 'Google Pixel 9', gruppe: 'Sanität', weg: 'android' },
  { name: 'Clara W.', geraet: 'Samsung Galaxy S25', gruppe: 'Sanität', weg: 'android' },
  { name: 'David L.', geraet: 'iPhone 15', gruppe: 'Sanität', weg: 'ios' },
  { name: 'Emil R.', geraet: 'iPhone 13', gruppe: 'Sanität', weg: 'keiner' },
  { name: 'Frieda H.', geraet: 'Google Pixel 8', gruppe: 'Sanität', weg: 'android' },
  { name: 'Gustav P.', geraet: 'iPhone 14', gruppe: 'Logistik', weg: 'ios' },
  { name: 'Hanna B.', geraet: 'Fairphone 5', gruppe: 'Logistik', weg: 'keiner' },
];

/** Kontext ohne Sitzung, wie die App; mit `schluessel` als `Authorization: Bearer`. */
async function appKontext(schluessel?: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: test.info().project.use.baseURL,
    extraHTTPHeaders: schluessel ? { Authorization: `Bearer ${schluessel}` } : undefined,
  });
}

/** Mit dem Geräteschlüssel `schluessel` einen Aufruf der App machen. */
async function alsApp<T>(
  schluessel: string,
  methode: 'post' | 'put',
  pfad: string,
  daten?: unknown,
): Promise<T> {
  const app = await appKontext(schluessel);
  try {
    return await fuelle<T>(app, methode, pfad, daten);
  } finally {
    await app.dispose();
  }
}

/** Beantragt ein Helfergerät mit dem Code des Org-QR und schaltet es frei; liefert Schlüssel und Kennung. */
async function freigeschaltet(page: Page, code: string, h: Helfer) {
  const app = await appKontext();
  let schluessel: string;
  try {
    ({ key: schluessel } = await fuelle<{ key: string }>(
      app,
      'post',
      '/api/helper-devices/enroll',
      { code, name: h.name, device_name: h.geraet, shared: false },
    ));
  } finally {
    await app.dispose();
  }
  const geraete = (await (await page.request.get('/api/helper-devices')).json()) as {
    id: number;
    name: string;
  }[];
  const ids = geraete.filter((g) => g.name === h.name).map((g) => g.id);
  expect(ids.length, `Helfergerät ${h.name}`).toBeGreaterThan(0);
  const id = Math.max(...ids);
  await fuelle(page, 'post', `/api/helper-devices/${id}/confirm`);
  return { schluessel, id };
}

/** Push-Anmeldung wie die iOS-App beim Einschalten der Alarmierung (Token und Schlüssel erfunden). */
async function iphoneAnmelden(schluessel: string, n: number) {
  await alsApp(schluessel, 'put', '/api/helper-devices/me/push', {
    registration_id: `0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e${n.toString(16).padStart(2, '0')}`,
    token: n.toString(16).padStart(2, '0').repeat(32),
    environment: 'sandbox',
    key: Buffer.alloc(32, n).toString('base64url'),
  });
}

/**
 * Besucht die Live-Route wie der Dauerdienst der Android-App: schon das Verbinden schreibt
 * `live_verbunden_at`, das Gerät gilt danach 3 Minuten als erreichbar. Die Verbindung endet gleich
 * wieder; der Alarm geht damit an kein offenes Ereignis („wird gesendet“ bis zum Abruf).
 */
async function androidVerbinden(schluessel: string) {
  const ab = new AbortController();
  const antwort = await fetch(
    new URL('/api/helper-devices/me/live', test.info().project.use.baseURL),
    {
      headers: { Authorization: `Bearer ${schluessel}`, Accept: 'text/event-stream' },
      signal: ab.signal,
    },
  );
  expect(antwort.status, 'Live-Route des Geräts').toBe(200);
  ab.abort();
}

test.describe(KAPITEL, () => {
  test('Gruppen, Alarm auslösen und Rückmeldungen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const { code } = await fuelle<{ code: string }>(
      page,
      'post',
      '/api/helper-devices/invitations',
    );

    const gruppen = new Map<string, number>();
    for (const name of ['Sanität', 'Logistik']) {
      const { id } = await fuelle<{ id: number }>(page, 'post', '/api/helper-groups', { name });
      gruppen.set(name, id);
    }
    const schluessel = new Map<string, string>();
    for (const [i, h] of HELFENDE.entries()) {
      const g = await freigeschaltet(page, code, h);
      schluessel.set(h.name, g.schluessel);
      await fuelle(page, 'put', `/api/helper-devices/${g.id}/groups`, {
        group_ids: [gruppen.get(h.gruppe)],
      });
      if (h.weg === 'ios') await iphoneAnmelden(g.schluessel, i + 1);
    }
    const schluesselVon = (name: string) => schluessel.get(name)!;

    await uhrAnhalten(page);

    // Gruppen: links unter dem Org-QR der Seite Helfergeräte.
    await page.goto('/admin/stammdaten/helfergeraete');
    const paneel = page.getByRole('region', { name: 'Gruppen' });
    await expect(paneel.locator('[data-lfh="helfer-gruppe-name"]')).toHaveText([
      'Logistik',
      'Sanität',
    ]);
    await paneel.getByLabel('Name der neuen Gruppe').fill('Betreuung');
    await page.mouse.move(0, 0);
    await fotografiere(paneel, KAPITEL, 'gruppen');

    // Dialog „Helfer alarmieren“ aus dem Bereich Helfer; die Android-Handys verbinden kurz vorher.
    for (const h of HELFENDE.filter((x) => x.weg === 'android')) {
      await androidVerbinden(schluesselVon(h.name));
    }
    await page.goto(`/einsaetze/${demo.id}/einstellungen/geraete`);
    const alarmPaneel = page.getByRole('region', { name: 'Helfer-Alarm' });
    await alarmPaneel.getByRole('button', { name: 'Helfer alarmieren …' }).click();
    const dialog = page.getByRole('dialog', { name: 'Helfer alarmieren' });
    const gruppe = (name: string) =>
      dialog.getByRole('checkbox', { name: new RegExp(`^${name} `) });
    await expect(gruppe('Sanität')).toHaveAccessibleName('Sanität 5 von 6 erreichbar');
    await expect(gruppe('Logistik')).toHaveAccessibleName('Logistik 1 von 2 erreichbar');
    await gruppe('Sanität').click();
    await expect(gruppe('Sanität')).toBeChecked();
    await dialog.getByLabel('Text zum Alarm').fill(TEXT);
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'alarmieren');

    // Nachgeklickt: auslösen, die Meldung nennt Geräte und erreichbare.
    await dialog.getByRole('button', { name: 'Alarm auslösen' }).click();
    await expect(page.getByText('Alarm an 6 Geräte, davon 5 erreichbar')).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Die Handys antworten wie die App: erst die Antwort, wer kommt, meldet sich danach an.
    const alarme = (await (
      await page.request.get(`/api/incidents/${demo.id}/helper-alarms`)
    ).json()) as {
      id: number;
    }[];
    const alarm = alarme[0].id;
    const antworte = async (name: string, antwort: Record<string, unknown>, kommt: boolean) => {
      await alsApp(
        schluesselVon(name),
        'post',
        `/api/helper-devices/me/alarms/${alarm}/response`,
        antwort,
      );
      if (kommt) {
        await alsApp(
          schluesselVon(name),
          'post',
          `/api/helper-devices/me/incidents/${demo.id}/join`,
          {
            profile: { name, qualifications: ['Sanitäter'], phone: '0151 2345678' },
            alarm_id: alarm,
          },
        );
      }
    };
    await antworte('Anna K.', { response: 'coming_in', minutes: 10 }, true);
    await antworte('Ben S.', { response: 'coming' }, true);
    await antworte('Frieda H.', { response: 'not_coming' }, false);
    // Clara öffnet die App (gesehen), David hat ihn nur zugestellt bekommen.
    const clara = await appKontext(schluesselVon('Clara W.'));
    try {
      expect((await clara.get('/api/helper-devices/me/alarms')).ok()).toBe(true);
    } finally {
      await clara.dispose();
    }
    await alsApp(
      schluesselVon('David L.'),
      'post',
      `/api/helper-devices/me/alarms/${alarm}/delivered`,
    );

    await page.reload();
    const block = alarmPaneel.locator('[data-lfh="helfer-alarm"]').first();
    await expect(block.getByLabel('Rückmeldungen')).toContainText('2 kommen');
    await expect(block.locator('[data-lfh="alarm-empfaenger-name"]')).toHaveText([
      'Ben S.',
      'Anna K.',
      'Clara W.',
      'David L.',
      'Emil R.',
      'Frieda H.',
    ]);
    await expect(block.getByText('angemeldet', { exact: true })).toHaveCount(2);
    await page.mouse.move(0, 0);
    await fotografiere(alarmPaneel, KAPITEL, 'rueckmeldungen');
  });
});
