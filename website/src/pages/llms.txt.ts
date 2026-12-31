/**
 * `/llms.txt` (Konvention llmstxt.org) für Sprachmodelle und Agenten, die die Seite lesen: was
 * Lifeline Hub ist, die Lizenz samt Vorbehalt für Text und Data Mining und wohin Anfragen gehen
 * (LLH-2756, ADR-0208). Die Kurzbeschreibung ist die der Startseite; mehr steht hier bewusst
 * nicht.
 */
import type { APIRoute } from 'astro';
import { LIZENZ_HINWEIS } from '../daten/lizenz';

const repo = 'https://github.com/rubenvitt/lifeline-hub';

const text = `# Lifeline Hub

> Einsatztagebuch, Lagekarte, Kräfteübersicht, Betroffene und Aufträge in einer Anwendung, die
> weiterarbeitet, wenn das Netz ausfällt.

## Lizenz

${LIZENZ_HINWEIS}
## Anfragen

Wer Lifeline Hub einsetzen, betreiben oder darauf aufbauen möchte, fragt vorher über das
Repository an: ${repo}
`;

export const GET: APIRoute = () =>
  new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
