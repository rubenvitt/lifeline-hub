import { readFileSync } from 'node:fs';
import { zerlegeChangelog } from '../../scripts/changelog-zerlegen.mjs';
import { KONTEXTE, anmelden, expect, fotografiere, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Neuigkeiten“ (`docs/anwender/kapitel/neuigkeiten.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep neuigkeiten`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   neuigkeiten.png  frontend/src/neuigkeiten/NeuigkeitenPage.tsx,
 *                    frontend/src/components/AdminPage.tsx
 *
 * Der Inhalt ist die `CHANGELOG.md` des Checkouts, mit dem Bundle ausgeliefert; die ersten
 * Einträge wechseln also mit jedem Release. Fest steht der Versionsstand: der Lauf stellt ihn über
 * `page.route` auf „die neueste Version der CHANGELOG läuft, zuletzt lief dieselbe“. So steht kein
 * Abschnitt „Seit der zuletzt gesehenen Version“ und kein Hinweis auf fehlende Notizen im Bild,
 * gleich welche Version das Backend-Binary trägt. Auch das Markieren als gelesen beantwortet der
 * Lauf selbst: die Antwort des Servers ersetzte sonst den gestellten Stand.
 */

const KAPITEL = 'neuigkeiten';

const CHANGELOG = new URL('../../../CHANGELOG.md', import.meta.url);

test.describe(KAPITEL, () => {
  test('Seite „Neuigkeiten“ mit Archiv und Kanälen', async ({ page }) => {
    const [neueste] = zerlegeChangelog(readFileSync(CHANGELOG, 'utf8'));
    expect(neueste, 'die CHANGELOG trägt mindestens eine Version').toBeDefined();
    const stand = {
      laufend: neueste.version,
      zuletzt_gestartet: neueste.version,
      gelesen_bis: neueste.version,
    };
    await page.route('**/api/release-notes', (route) => route.fulfill({ json: stand }));
    await page.route('**/api/release-notes/read', (route) => route.fulfill({ json: stand }));
    await anmelden(page);
    await uhrAnhalten(page);
    await page.goto('/neuigkeiten');
    await expect(page.getByRole('heading', { level: 1, name: 'Neuigkeiten' })).toBeVisible();
    const eintraege = page.locator('[data-lfh="neuigkeit"]');
    await expect(eintraege.first()).toHaveAttribute('data-version', neueste.version);
    await expect(page.getByText('Seit der zuletzt gesehenen Version')).toHaveCount(0);
    // Das Archiv läuft über alle Versionen; das Bild zeigt die sichtbare Seite in Fükw-Breite,
    // nur so hoch, dass Kopf, Kanal-Schaltflächen, der neueste Eintrag ganz und die Kopfzeile des
    // nächsten darin stehen. Wie lang der neueste ist, wechselt mit dem Release; höchstens so hoch
    // wie der Fükw.
    const zweiterKopf = await eintraege.nth(1).locator(':scope > *').first().boundingBox();
    expect(zweiterKopf, 'Kopfzeile des zweiten Eintrags').not.toBeNull();
    const hoehe = Math.ceil(zweiterKopf!.y + zweiterKopf!.height + 12);
    await page.setViewportSize({
      width: KONTEXTE.fuekw.width,
      height: Math.min(hoehe, KONTEXTE.fuekw.height),
    });
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'neuigkeiten');
  });
});
