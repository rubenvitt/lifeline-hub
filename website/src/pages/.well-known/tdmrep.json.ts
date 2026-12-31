/**
 * `/.well-known/tdmrep.json`: Vorbehalt für Text und Data Mining nach dem TDM Reservation
 * Protocol (LLH-2756, ADR-0208, Quelle `src/daten/lizenz.ts`).
 */
import type { APIRoute } from 'astro';
import { TDMREP } from '../../daten/lizenz';

export const GET: APIRoute = () =>
  new Response(TDMREP, { headers: { 'Content-Type': 'application/json' } });
