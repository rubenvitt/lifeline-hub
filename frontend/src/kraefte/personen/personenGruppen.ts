import type { Einsatzabschnitt, EinsatzPersonal } from '../../api/types';
import type { EinheitGruppen } from '../einteilungKern';
import { abschnittDerEinheit, abschnittRang, type AbschnittTraeger } from '../kraeftebaumKern';

/**
 * Gruppierung der Ansicht „Personen“ (LLH-2543, Entwurf LLH-2294 „Gruppieren: Einheit“): nach
 * Einheit (Vorgabe), nach Abschnitt oder gar nicht. Steht in der Adresse (`?gruppe=`), damit Weg
 * und Zurück sie behalten; „einheit“ steht nicht darin.
 */
export type Gruppierungsart = 'einheit' | 'abschnitt' | 'keine';

export const GRUPPIERUNG_ERLAUBT: Record<Gruppierungsart, true> = {
  einheit: true,
  abschnitt: true,
  keine: true,
};

export const GRUPPIERUNG_LABEL: Record<Gruppierungsart, string> = {
  einheit: 'Einheit',
  abschnitt: 'Abschnitt',
  keine: 'keine',
};

/** Gruppenschlüssel der Personen ohne Abschnitt (ohne Einheit oder Einheit ohne Abschnitt). */
export const OHNE_ABSCHNITT = 'ohne-abschnitt';

/**
 * Gruppen nach Abschnitt (LLH-2543): der Abschnitt einer Person ist der ihrer Einheit, sonst der
 * geerbte (dieselbe Lesart wie die Spalte „Abschnitt“, {@link abschnittDerEinheit}). „ohne
 * Abschnitt“ zuerst, wie „nicht eingeteilt“ bei der Einheit: die Lücke, die die Führung schließt;
 * dann die Abschnitte in ihrer Rangfolge (Eltern vor Kindern). Ohne geladene Einheitenliste
 * `null`: die Liste gruppiert dann nicht, statt jede Person „ohne Abschnitt“ zu nennen.
 */
export function buildAbschnittGruppen(
  einheiten: readonly AbschnittTraeger[] | undefined,
  abschnitte: readonly Einsatzabschnitt[],
): EinheitGruppen | null {
  if (!einheiten) return null;
  const abschnittJe = abschnittDerEinheit(einheiten);
  const rang = abschnittRang(abschnitte);
  const nameJe = new Map(abschnitte.map((a) => [a.id, a.name]));
  // Auch ein Abschnitt, den nur `abschnitt_name` einer Einheit kennt (Liste nicht freigegeben),
  // bekommt seine Gruppe; er steht hinter den bekannten.
  for (const a of abschnittJe.values()) {
    if (a && !nameJe.has(a.id)) nameJe.set(a.id, a.name ?? `Abschnitt ${a.id}`);
  }
  const folge = [...nameJe.keys()].sort(
    (a, b) => (rang.get(a) ?? Number.MAX_SAFE_INTEGER) - (rang.get(b) ?? Number.MAX_SAFE_INTEGER),
  );
  return {
    schluessel: (ep: Pick<EinsatzPersonal, 'einheit_id'>) => {
      const a = ep.einheit_id != null ? abschnittJe.get(ep.einheit_id) : null;
      return a ? `abschnitt:${a.id}` : OHNE_ABSCHNITT;
    },
    etikett: (wert) =>
      wert === OHNE_ABSCHNITT
        ? 'ohne Abschnitt'
        : (nameJe.get(Number(wert.slice('abschnitt:'.length))) ?? wert),
    reihenfolge: [OHNE_ABSCHNITT, ...folge.map((id) => `abschnitt:${id}`)],
  };
}

/**
 * Die einzelnen Qualifikationen einer Person: `funktion` trägt die aktiven Qualifikationen als
 * „A, B“ (Server `qualifikation_repo::funktion_text`). Werteliste und Treffer des Filters
 * „Qualifikation“ lesen beide hieraus.
 */
export function qualifikationenVon(ep: Pick<EinsatzPersonal, 'funktion'>): string[] {
  return (ep.funktion ?? '')
    .split(',')
    .map((q) => q.trim())
    .filter((q) => q !== '');
}
