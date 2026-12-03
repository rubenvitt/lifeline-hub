/**
 * Anbieter der Helfer-App „Lifeline Helfer“ (LLH-2384, ADR-0154): einzige Stelle für die Angaben,
 * die Apple im App-Store-Eintrag verlangt (Datenschutz- und Support-URL) und die beide Seiten
 * nennen (`src/pages/datenschutz/helfer-app.astro`, `src/pages/helfer-app.astro`). Vorgabe von
 * Ruben; wer sie ändert, ändert nur hier.
 */
export const ANBIETER = {
  name: 'Ruben Vitt',
  /** Postanschrift, zeilenweise; leer, wenn keine genannt wird. */
  anschrift: [] as string[],
  email: 'help@lifeline-hub.de',
} as const;

if (!ANBIETER.email) {
  throw new Error(
    'src/daten/anbieter.ts: E-Mail des Anbieters fehlt (Pflicht für Datenschutz- und Support-Seite)',
  );
}
