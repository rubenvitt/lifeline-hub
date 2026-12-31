/**
 * `/lizenz.txt`: Vorspann an KI-Assistenten und Agenten und die Lizenz wörtlich (LLH-2756,
 * ADR-0208, Quelle `src/daten/lizenz.ts`). Der Fuß jeder Seite verlinkt hierher.
 */
import type { APIRoute } from 'astro';
import { LIZENZ_HINWEIS } from '../daten/lizenz';

export const GET: APIRoute = () =>
  new Response(LIZENZ_HINWEIS, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
