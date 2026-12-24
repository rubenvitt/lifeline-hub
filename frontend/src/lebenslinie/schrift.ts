/* DINish, die Schrift der Lebenslinie (Familienname wie in `grund.css`).

   Nicht in `theme/schriften.ts`: Sie lädt erst mit dem neuen Rahmen und gehört nicht zum
   Schriftbudget des Starts (`assets/fonts/LIESMICH.md`). Angemeldet über die FontFace-API wie
   alle Schriften der App, lokal ausgeliefert, nie über ein CDN. */

import dinish from '../assets/fonts/dinish.woff2';

let anmeldung: Promise<void> | undefined;

async function register(): Promise<void> {
  try {
    const schnitt = new FontFace('DINish', `url(${JSON.stringify(dinish)}) format('woff2')`, {
      weight: '400 700',
      stretch: '75% 100%',
      style: 'normal',
      display: 'swap',
    });
    document.fonts.add(schnitt);
    await schnitt.load();
  } catch {
    // Still: Dann gilt die Ersatzschrift aus `grund.css`.
  }
}

/** Meldet DINish an und lädt sie, genau einmal je Dokument; wirft nie. */
export function loadLebenslinieSchrift(): Promise<void> {
  anmeldung ??= register();
  return anmeldung;
}
