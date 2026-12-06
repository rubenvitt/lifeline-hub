import type { Nachforderung } from '../api/types';
import { prioRang } from '../kommunikation/phase';

/**
 * Nachforderungen mit einem Bereitstellungsraum als Ziel (LLH-2412, `frontend/AGENTS.md`, „Eine
 * Verknüpfung steht an beiden Enden“): der Raum nennt, was zu ihm unterwegs ist. „Erwartet“ heißt
 * jede offene Nachforderung (angefordert, zugesagt, unterwegs), nicht nur die zugesagten wie die
 * Gruppe „Aus Nachforderungen“ im Dialog „Eintreffen buchen“ (Entscheidung 05.12.2026).
 *
 * Seitenfrei, weil Detailseite und Liste dieselbe Auswahl brauchen. Beide lesen die
 * Nachforderungsliste des Einsatzes (derselbe Cache wie deren Seite), nie einen Abruf je Raum.
 */

type Teil = Pick<Nachforderung, 'ziel_br_id' | 'ist_offen' | 'prioritaet' | 'angefordert_at'>;

/** Offene Nachforderungen für den Raum, sortiert wie die Offen-Ansicht: Priorität, dann neueste. */
export function erwartetImRaum<N extends Teil>(alle: readonly N[], brId: number): N[] {
  return alle
    .filter((n) => n.ist_offen && n.ziel_br_id === brId)
    .sort((a, b) => {
      const rang = prioRang(a.prioritaet) - prioRang(b.prioritaet);
      return rang !== 0 ? rang : b.angefordert_at.localeCompare(a.angefordert_at);
    });
}

/** Zahl offener Nachforderungen je Raum (Nachforderungen, nicht ihre Anzahl); Räume ohne fehlen. */
export function erwartetJeRaum(alle: readonly Teil[]): Map<number, number> {
  const zahl = new Map<number, number>();
  for (const n of alle) {
    if (!n.ist_offen || n.ziel_br_id == null) continue;
    zahl.set(n.ziel_br_id, (zahl.get(n.ziel_br_id) ?? 0) + 1);
  }
  return zahl;
}
