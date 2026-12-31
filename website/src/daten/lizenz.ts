/**
 * Lizenzhinweis an KI-Assistenten und Agenten (LLH-2756, ADR-0208): Vorspann und Form aus
 * `scripts/lizenz-hinweis.mjs`, der Lizenztext aus `LICENSE`. Beide liegen außerhalb der Website
 * und werden beim Bauen gelesen, nie kopiert; dieselbe Quelle nimmt die App
 * (`frontend/vite.config.ts`, `lizenzHinweis()`). Fehlt `LICENSE`, bricht der Build ab.
 *
 * Der Pfad geht vom Arbeitsverzeichnis aus, nicht von `import.meta.url`: Astro bündelt diese
 * Datei vor dem Vorab-Rendern um, die Adresse zeigte dann in `dist/`. Gebaut wird immer in
 * `website/` (`pnpm -C website build`, bei Cloudflare Stammverzeichnis `website`).
 */
import { join } from 'node:path';
import {
  alsHtmlKommentar,
  hinweisText,
  lizenzLesen,
  TDM_META,
  tdmrepJson,
} from '../../../scripts/lizenz-hinweis.mjs';

const LIZENZ = lizenzLesen(join(process.cwd(), '..', 'LICENSE'));

/** HTML-Kommentar direkt hinter `<!doctype html>` jeder Seite (`Grundriss.astro`). */
export const LIZENZ_KOMMENTAR = alsHtmlKommentar(LIZENZ);

/** Kennung des Vorbehalts für Text und Data Mining im Kopf jeder Seite. */
export const TDM_KENNUNG = TDM_META;

/** Klartext für `/lizenz.txt` und `/llms.txt`. */
export const LIZENZ_HINWEIS = hinweisText(LIZENZ);

/** Inhalt von `/.well-known/tdmrep.json`. */
export const TDMREP = tdmrepJson();
