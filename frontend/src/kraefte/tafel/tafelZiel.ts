import {
  einheitDetailPfad,
  einsatzkraftPfad,
  fahrzeugePfad,
  materialPfad,
  personalPfad,
} from '../../routing/deeplinks';

/** Gesperrte Module, deren Ansicht ein Ziel wäre (`useSprungSperre`). */
export interface TafelSperren {
  einheiten: boolean;
  personal: boolean;
  fahrzeuge: boolean;
  material: boolean;
}

/**
 * Wohin ein Klick auf der Tafel der Seite „Kräfte“ führt (LLH-2559; vorher öffnete er den
 * Seitenblick): die Karte einer Einheit in ihren Arbeitsplatz, mit einem Mittel (Hinweis
 * „Ansehen“) dort markiert (`?mittel=`); eine freie Person in die Ansicht der Einsatzkraft; die
 * Karte „Ohne Einheit“ in die Ansicht „Personen“ mit der Frage „Wer ist frei“. Ist das Ziel
 * gesperrt, gibt es keins (`null`), und die Tafel öffnet nichts.
 *
 * `key` ist der Schlüssel der Karte (`eh-<id>` oder der von „Ohne Einheit“), `mittel` der einer
 * Mittelzeile (`ep-`, `ef-`, `em-<id>`).
 */
export function tafelZiel(
  einsatzId: number,
  key: string,
  mittel: string | null,
  gesperrt: TafelSperren,
): string | null {
  const eid = /^eh-(\d+)$/.exec(key)?.[1];
  if (eid != null) {
    if (gesperrt.einheiten) return null;
    return einheitDetailPfad(einsatzId, Number(eid), mittel ? { mittel } : {});
  }
  const m = mittel ? /^(ep|ef|em)-(\d+)$/.exec(mittel) : null;
  if (!m) return gesperrt.personal ? null : personalPfad(einsatzId, { frage: 'frei' });
  const id = Number(m[2]);
  switch (m[1]) {
    case 'ep':
      return gesperrt.personal ? null : einsatzkraftPfad(einsatzId, id);
    case 'ef':
      return gesperrt.fahrzeuge ? null : fahrzeugePfad(einsatzId, { fahrzeug: id });
    default:
      return gesperrt.material ? null : materialPfad(einsatzId, { material: id });
  }
}
