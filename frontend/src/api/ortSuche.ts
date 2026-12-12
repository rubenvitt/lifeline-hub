// Ortssuche des Ortsfelds (LFH-1175, Spec `ortsfeld`): dieselbe Antwort wie die Adresssuche der
// Lagekarte, aber an Routen ohne Lagekarten-Gate.
import { apiGet, mitParametern } from './client';
import type { OrtSucheAntwort } from './karteOrtSuche';

/** GET /api/incidents/:id/place-search — Recht der Einsatzdaten, bevorzugt die Umgebung des Einsatzorts. */
export function sucheOrtImEinsatz(einsatzId: number, begriff: string): Promise<OrtSucheAntwort> {
  return apiGet<OrtSucheAntwort>(
    mitParametern(`/api/incidents/${einsatzId}/place-search`, { q: begriff }),
  );
}

/** GET /api/place-search — ohne Einsatz, für „Einsatz anlegen“ und `/karte` (jedes angemeldete Konto). */
export function sucheOrtInOrg(begriff: string): Promise<OrtSucheAntwort> {
  return apiGet<OrtSucheAntwort>(mitParametern('/api/place-search', { q: begriff }));
}
