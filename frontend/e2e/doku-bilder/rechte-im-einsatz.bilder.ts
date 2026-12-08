import { waehleIn, zeigtWahl } from '../auswahl-kern';
import { kontoAnlegen } from '../konto-anlegen';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Rechte im Einsatz“ (`docs/anwender/kapitel/rechte-im-einsatz.md`,
 * LFH-1129).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep rechte-im-einsatz`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   zugriff.png          frontend/src/pages/MitgliederAbschnitt.tsx,
 *                        frontend/src/pages/einstellungen/EinsatzZugriff.tsx
 *   mitglied-stelle.png  frontend/src/pages/MitgliederAbschnitt.tsx (FuehrungsstelleModal)
 *   einsatzverwaltung-bestimmen.png
 *                        frontend/src/pages/einstellungen/EinsatzleitungBestimmen.tsx,
 *                        frontend/src/pages/einstellungen/EinsatzZugriff.tsx,
 *                        frontend/src/pages/MitgliederAbschnitt.tsx (Etikett „inaktiv“)
 *   notweg-dialog.png    frontend/src/pages/einstellungen/EinsatzleitungBestimmen.tsx
 *                        (WeitereEinsatzleitungDialog), EinsatzZugriff.tsx (LLH-2283)
 *
 * Die aufgenommene Person wird am Ende wieder entfernt (über die Oberfläche, das ist der zweite
 * Ablauf des Kapitels): Spätere Bilder zeigen den Zugriff des Demo-Einsatzes unverändert. Ebenso
 * stellt das Bild „Einsatzverwaltung bestimmen“ die bisherige Einsatzverwaltung wieder her.
 */

const KAPITEL = 'rechte-im-einsatz';

test.describe(KAPITEL, () => {
  test('Reiter „Zugriff“ der Einstellungen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await fuelle(page, 'post', '/api/users', {
      anzeigename: 'Lea Probe',
      benutzername: 'l.probe',
      passwort: 'doku-passwort-123',
    });
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/zugriff`);
    const zugriff = page.getByRole('region', { name: 'Zugriff' });
    await expect(zugriff.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();

    // Aufnehmen: Person, Rolle, „Hinzufügen“.
    const auswahl = zugriff.getByRole('combobox');
    await waehleIn(auswahl.nth(0), 'Lea Probe');
    await waehleIn(auswahl.nth(1), 'Führungspersonal');
    await zugriff.getByRole('button', { name: 'Hinzufügen' }).click();
    const rolle = zugriff.getByRole('combobox', { name: 'Rolle von Lea Probe' });
    await expect(rolle).toBeVisible();
    await zeigtWahl(rolle, 'Führungspersonal');
    await expect(
      zugriff.getByText('Gesperrt: letzte Person mit „Zugriff verwalten“'),
    ).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(0, 0);
    await fotografiere(zugriff, KAPITEL, 'zugriff');

    // Rolle ändern, dann entziehen.
    await waehleIn(rolle, 'Beobachter');
    const zeile = zugriff.getByRole('row').filter({ hasText: 'Lea Probe' });
    await zeile.getByRole('button', { name: 'Entfernen' }).click();
    const frage = page.locator('.ant-popconfirm').filter({ hasText: 'Mitglied entfernen?' });
    await frage.getByRole('button', { name: 'Entfernen' }).click();
    await expect(zugriff.getByRole('combobox', { name: 'Rolle von Lea Probe' })).toHaveCount(0);
  });

  test('Dialog „Führungsstelle für …“ eines Mitglieds', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const mitglieder = (await (
      await page.request.get(`/api/incidents/${demo.id}/members`)
    ).json()) as { benutzer_id: number; einsatz_rolle: string; fuehrungsfunktion: string | null }[];
    const leitung = mitglieder.find((m) => m.einsatz_rolle === 'einsatzleitung');
    expect(leitung, 'der Demo-Einsatz hat eine Einsatzleitung').toBeDefined();
    if (!leitung!.fuehrungsfunktion) {
      await fuelle(page, 'put', `/api/incidents/${demo.id}/members/${leitung!.benutzer_id}`, {
        einsatz_rolle: 'einsatzleitung',
        fuehrungsfunktion: 'el',
        fuehrungsstelle: null,
      });
    }
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/zugriff`);
    await page.getByRole('button', { name: /^Führungsstelle für .+ bearbeiten$/ }).click();
    const dialog = page.getByRole('dialog', { name: /^Führungsstelle für / });
    await expect(dialog.getByRole('button', { name: 'Speichern' })).toBeVisible();
    // Der Fokus stünde sonst im Feld (Fokusring und Cursor im Bild).
    await dialog.getByRole('combobox', { name: 'Führungsstelle' }).blur();
    await fotografiere(dialog, KAPITEL, 'mitglied-stelle');
  });

  test('Einsatz ohne aktive Einsatzverwaltung: „Einsatzverwaltung bestimmen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const basis = `/api/incidents/${demo.id}/members`;
    const kim = await fuelle<{ id: number }>(page, 'post', '/api/users', {
      anzeigename: 'Kim Leitung',
      benutzername: 'k.leitung',
      passwort: 'doku-passwort-123',
    });
    await fuelle(page, 'put', `${basis}/${kim.id}`, { einsatz_rolle: 'einsatzleitung' });
    // Die bisherigen Einsatzleitungen herabstufen; Kim ist danach die letzte aktive.
    const vorher = (
      (await (await page.request.get(basis)).json()) as {
        benutzer_id: number;
        einsatz_rolle: string;
      }[]
    ).filter((m) => m.einsatz_rolle === 'einsatzleitung' && m.benutzer_id !== kim.id);
    expect(vorher.length, 'der Demo-Einsatz hat eine Einsatzleitung').toBeGreaterThan(0);
    for (const m of vorher) {
      await fuelle(page, 'put', `${basis}/${m.benutzer_id}`, { einsatz_rolle: 'mitarbeit' });
    }
    await fuelle(page, 'post', `/api/users/${kim.id}/deactivate`, { confirmed: true });

    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/zugriff`);
    const hinweis = page.getByRole('alert').filter({
      hasText: 'Dieser Einsatz hat keine aktive Einsatzverwaltung',
    });
    await expect(hinweis).toBeVisible();
    await expect(page.getByText('inaktiv', { exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(hinweis.locator('xpath=../..'), KAPITEL, 'einsatzverwaltung-bestimmen');

    // Zurück zum Stand der Demo-Daten: die erste bisherige Leitung bestimmen, die übrigen
    // wieder als Einsatzleitung führen, Kim entfernen.
    const [erste, ...weitere] = vorher;
    await fuelle(page, 'post', `${basis}/${erste.benutzer_id}/appoint-lead`, {
      reason: 'Demo-Stand wiederherstellen',
    });
    for (const m of weitere) {
      await fuelle(page, 'put', `${basis}/${m.benutzer_id}`, { einsatz_rolle: 'einsatzleitung' });
    }
    await fuelle(page, 'delete', `${basis}/${kim.id}`);
  });

  test('Notweg: Dialog „Weitere Einsatzverwaltung bestimmen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // Anlage mit Erstwechsel (Änderungszwang LFH-1121); ein zweiter Lauf auf derselben
    // Datenbank findet das Konto schon vor.
    const konten = (await (await page.request.get('/api/users')).json()) as {
      benutzername: string;
    }[];
    if (!konten.some((k) => k.benutzername === 'f.fuehrung')) {
      await kontoAnlegen(page.request, {
        anzeigename: 'Frida Führung',
        benutzername: 'f.fuehrung',
        passwort: 'doku-passwort-123',
        org_rolle: 'fuehrungskraft',
      });
    }
    // Die Führungskraft ist kein Mitglied: ihr bietet der Reiter den Notweg an.
    expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
    await anmelden(page, { benutzername: 'f.fuehrung', passwort: 'doku-passwort-123' });
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/zugriff`);
    await page.getByRole('button', { name: 'Weitere Einsatzverwaltung bestimmen …' }).click();
    const dialog = page.getByRole('dialog', { name: 'Weitere Einsatzverwaltung bestimmen' });
    await waehleIn(
      dialog.getByRole('combobox', { name: 'Neue Einsatzverwaltung' }),
      'Frida Führung',
    );
    const grund = dialog.getByRole('textbox', { name: 'Grund' });
    await grund.fill('nicht erreichbar seit 14:20');
    // Der Fokus stünde sonst im Feld (Fokusring und Cursor im Bild). Gesendet wird nichts.
    await grund.blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'notweg-dialog');
  });
});
