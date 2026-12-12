import { expect, type Locator, type Page } from '@playwright/test';
import { dialogSteht } from './dialog-kern';

/**
 * Wahl im Aktionsmenü eines Datensatzes (`components/MenueAusloeser.tsx`), geteilt von den Specs
 * der Benutzerverwaltung, deren Zeilen seit LFH-1122 auf jeder Breite ein Menü tragen.
 *
 * Wie bei der Auswahlliste (`auswahl-kern.ts`) gilt: ein ausblendendes Menü (`-leave`) trägt
 * `ant-dropdown-hidden` erst am Ende seiner Animation, und ein einblendendes nimmt noch keinen
 * Klick an. Geklickt wird erst, wenn das Menü steht.
 *
 * Ein langes Menü rollt in sich (`max-height`, das Benutzermenü im Handschuh). Liegt der Eintrag
 * unter dem Rand, zentriert Playwrights Klick ihn und rollt dabei auch das Dokument. Das Menü hängt
 * absolut im `body`, sein Auslöser im festen Kopf; antd richtet es nach dem Scroll-Ereignis neu am
 * Auslöser aus. Fällt das zwischen `pointerdown` und `pointerup`, landet `pointerup` neben dem
 * Eintrag, `click` geht an `body`, und die Wahl bleibt aus (LLH-1337). Deshalb rollt
 * `klickeEintrag` den Eintrag vorher in der Liste selbst nach oben und lässt das Dokument stehen.
 */

const EINBLENDUNG = /ant-slide-(up|down)-(appear|enter)/;

/** Das offene Menü im Portal, ohne ein gerade ausblendendes. */
export function offenesMenue(page: Page): Locator {
  return page.locator(
    '.ant-dropdown:not(.ant-dropdown-hidden):not(.ant-slide-up-leave):not(.ant-slide-down-leave)',
  );
}

/** Öffnet das Menü am Auslöser und gibt es zurück, sobald es steht. */
export async function oeffneMenue(page: Page, ausloeser: Locator): Promise<Locator> {
  await ausloeser.click();
  const menue = offenesMenue(page);
  await expect(menue).toBeVisible();
  await expect(menue).not.toHaveClass(EINBLENDUNG);
  return menue.getByRole('menu');
}

/** Öffnet das Menü am Auslöser und wählt den Eintrag `eintrag`. */
export async function waehleImMenue(
  page: Page,
  ausloeser: Locator,
  eintrag: string,
): Promise<void> {
  const menue = await oeffneMenue(page, ausloeser);
  await klickeEintrag(menue.getByRole('menuitem', { name: eintrag, exact: true }));
}

/**
 * Klickt einen Eintrag des stehenden Menüs, ohne dass dabei das Dokument rollt: steht er nicht
 * ganz sichtbar in Liste und Fenster, rollt nur die Liste ihn an ihren oberen Rand.
 */
export async function klickeEintrag(eintrag: Locator): Promise<void> {
  await eintrag.evaluate((element) => {
    const liste = element.closest('.ant-dropdown-menu-root');
    if (!(liste instanceof HTMLElement)) return;
    const l = liste.getBoundingClientRect();
    const e = element.getBoundingClientRect();
    const sichtbar = e.top >= l.top && e.bottom <= Math.min(l.bottom, window.innerHeight);
    // Abgerundet: Chrome rollt ganzzahlig und rundet eine Bruchkoordinate (Zeilenhöhen wie
    // 14 × 1,3 px) sonst auf, dann ragt der Eintrag Bruchteile eines Pixels über den Listenrand.
    if (!sichtbar) liste.scrollTop += Math.floor(e.top - l.top);
  });
  // Ganz im Fenster: Playwright muss für den Klick nichts mehr rollen.
  await expect(eintrag).toBeInViewport({ ratio: 1 });
  await eintrag.click();
}

/*
 * TASTATURWEG IM MENÜ (LLH-2440). rc-menu setzt bei einer Pfeiltaste die Hervorhebung
 * (`-active`) sofort, den DOM-Fokus aber erst im nächsten Bildtakt (`raf` in
 * `@rc-component/menu`, `hooks/useAccessibility.js`). Enter wirkt am Element mit dem FOKUS. Wer
 * nur die Hervorhebung prüft und dann Enter drückt, trifft unter Last den vorigen Eintrag: in
 * `abschnitte-umhaengen.spec.ts` öffnete so „Auflösen“ statt „Verschieben unter …“ (CI 10.12.2026).
 * Ebenso kommt der erste Fokus erst drei Bildtakte nach dem Öffnen (`autoFocus` in
 * `@rc-component/dropdown`); eine Pfeiltaste davor geht an den Auslöser und verpufft.
 * Deshalb wartet jeder Schritt, bis Fokus und Hervorhebung auf demselben Eintrag stehen.
 */

/** Der Eintrag, auf dem Fokus UND Hervorhebung stehen; leer, solange sie auseinanderliegen. */
function gemeinsamerEintrag(menue: Locator): Promise<string> {
  return menue.evaluate((liste) => {
    const aktiv = liste.querySelector('[role="menuitem"][class*="-item-active"]');
    return aktiv !== null && aktiv === document.activeElement
      ? (aktiv.textContent ?? '').trim()
      : '';
  });
}

/**
 * Für den Tastaturweg in einem per Tastatur geöffneten Menü (`MenueAusloeser`, `autoFocus`):
 * wartet, bis der Fokus im Menü angekommen ist, und nennt den Eintrag, auf dem er steht.
 * `menue` ist die Liste selbst (`[role="menu"]`).
 */
export async function menueHatFokus(menue: Locator): Promise<string> {
  let eintrag = '';
  await expect
    .poll(async () => (eintrag = await gemeinsamerEintrag(menue)), {
      message: 'der Fokus steht im Menü, auf dem hervorgehobenen Eintrag',
    })
    .not.toBe('');
  return eintrag;
}

/**
 * Drückt `taste` im Menü und wartet, bis der Fokus der Hervorhebung gefolgt ist; nennt den
 * Eintrag, auf dem beide dann stehen. Erst danach wirkt ein Enter dort, wo es zu sehen ist.
 */
export async function drueckeImMenue(
  page: Page,
  menue: Locator,
  taste: 'ArrowDown' | 'ArrowUp',
): Promise<string> {
  const vorher = await menueHatFokus(menue);
  await page.keyboard.press(taste);
  let eintrag = '';
  await expect
    .poll(
      async () => {
        eintrag = await gemeinsamerEintrag(menue);
        return eintrag !== '' && eintrag !== vorher;
      },
      {
        message: `nach ${taste} stehen Fokus und Hervorhebung zusammen auf einem anderen Eintrag als „${vorher}“`,
      },
    )
    .toBe(true);
  return eintrag;
}

/** Die drei Leisten der Gruppe „Anzeige“ im Benutzermenü (LLH-1642, Spec `benutzermenue`). */
export type AnzeigeLeiste = 'Darstellung' | 'Bediendichte' | 'Helligkeit in %';

/**
 * Wahl in der Gruppe „Anzeige“ des Benutzermenüs (LLH-1642): öffnet das Menü, wählt in der Leiste
 * `leiste` den Wert `wert` (zugänglicher Name: „Hell“, „Handschuh“, „60 %“) und schließt das Menü
 * wieder per Esc. Eine Wahl lässt das Menü offen (die Leisten sind keine `menuitem`s); bliebe es
 * stehen, ginge der nächste Klick der Spec ans Schließen statt an sein Ziel.
 */
export async function waehleAnzeige(
  page: Page,
  ausloeser: Locator,
  leiste: AnzeigeLeiste,
  wert: string,
): Promise<void> {
  const menue = await oeffneMenue(page, ausloeser);
  const segment = menue
    .getByRole('radiogroup', { name: leiste, exact: true })
    .getByRole('radio', { name: wert, exact: true });
  await klickeEintrag(segment);
  await expect(segment).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(offenesMenue(page)).toHaveCount(0);
}

/**
 * Wählt „Abmelden“ im stehenden Benutzermenü und gibt die Rückfrage zurück, sobald sie ganz
 * eingeblendet ist: ein Klick in den noch einzoomenden Dialog fiel unter Last neben den Knopf
 * (gemessen hier, wie LFH-1114 in `einsatz-kern.ts`).
 */
export async function oeffneAbmeldenRueckfrage(page: Page, menue: Locator): Promise<Locator> {
  await klickeEintrag(menue.getByRole('menuitem', { name: 'Abmelden', exact: true }));
  const rueckfrage = await dialogSteht(page, 'Abmelden?');
  // Der Fokus steht erst nach der Einblendung auf „Abbrechen“ (design.md D3).
  await expect(rueckfrage.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  return rueckfrage;
}

/**
 * Abmelden über das Benutzermenü samt Rückfrage (LLH-1730, Spec `benutzermenue`): „Abmelden“ steht
 * zuletzt und rollt im Handschuh-Betrieb am Handy erst ins Bild (`klickeEintrag`), die Rückfrage
 * wird bestätigt. Ein gemeinsamer Weg für alle Specs, die über die Oberfläche abmelden.
 */
export async function abmeldenUeberMenue(page: Page): Promise<void> {
  const menue = await oeffneMenue(page, await benutzermenueAusloeser(page));
  const rueckfrage = await oeffneAbmeldenRueckfrage(page, menue);
  await rueckfrage.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
}

/**
 * Der Auslöser des Benutzermenüs: im Kopf, am Handy im Einsatz im Fuß der Navigation (LLH-1728,
 * design.md D3). Trägt der Kopf ihn nicht, öffnet der Helfer dafür die Navigation. Ab `md` und im
 * App-Rahmen bleibt er im Kopf, dann wird nichts geöffnet.
 */
export async function benutzermenueAusloeser(page: Page): Promise<Locator> {
  const kopf = page.locator('[data-lfh="rahmen-kopf"]');
  const imKopf = kopf.getByRole('button', { name: 'Benutzermenü' });
  const griff = kopf.getByRole('button', { name: 'Navigation öffnen' });
  await expect(imKopf.or(griff).first()).toBeVisible();
  if (await imKopf.isVisible()) return imKopf;
  await griff.click();
  const knopf = page.locator('.ant-drawer-open').getByRole('button', { name: 'Benutzermenü' });
  await expect(knopf).toBeVisible();
  return knopf;
}

/**
 * Öffnet die Sprungpalette über die Oberfläche: im Kopf über „Suchen“, am Handy im Einsatz über
 * „Suchen“ in der Navigation (LLH-1728, D3).
 */
export async function oeffneSucheUeberOberflaeche(page: Page): Promise<void> {
  const kopf = page.locator('[data-lfh="rahmen-kopf"]');
  const imKopf = kopf.getByRole('button', { name: 'Suchen' });
  const griff = kopf.getByRole('button', { name: 'Navigation öffnen' });
  await expect(imKopf.or(griff).first()).toBeVisible();
  if (await imKopf.isVisible()) {
    await imKopf.click();
    return;
  }
  await griff.click();
  await page.locator('.ant-drawer-open').getByRole('button', { name: 'Suchen' }).click();
}
