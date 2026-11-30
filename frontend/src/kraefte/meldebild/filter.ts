import type { FilterWerte } from '../kraeftebild';
import { KATEGORIE_WERTE } from '../statusAchse';
import type { MeldebildSicht } from './einheitenliste';

/**
 * Der Filterzustand der Kräfteübersicht (LLH-1826, LLH-2241 D4): die Filter über die Mittel
 * (`FilterWerte`) und die Sicht der Segmentleiste. Die Sicht wirkt über `sichtTreffer`, nicht über
 * `filtereKraefte` selbst: sie braucht Hinweise, Aufträge und die Seitenuhr.
 */
export interface MeldebildFilter extends FilterWerte {
  sicht: MeldebildSicht;
}

/** Der leere Filterzustand — Startwert, Zurücksetzen und das Zurücknehmen einer Marke. */
export const LEERER_FILTER: MeldebildFilter = {
  abschnittId: null,
  traeger: null,
  kategorie: null,
  sicht: 'alle',
  suche: '',
};

/** Ein gesetzter Filter als Marke; die Sicht ist keine, die Segmentleiste zeigt sie. */
export interface FilterChip {
  schluessel: 'abschnittId' | 'traeger' | 'kategorie' | 'suche';
  label: string;
}

/**
 * Die gesetzten Filter als Beschriftungen, in fester Reihenfolge (Abschnitt · Träger · Status ·
 * Suche); `suche` getrimmt wie in `filtereKraefte`. „Status“ hat seit LLH-2241 kein Bedienelement
 * mehr, ein alter Link mit `kategorie` bleibt aber sichtbar und lässt sich entfernen.
 */
export function aktiveFilterChips(
  filter: MeldebildFilter,
  abschnittName: (id: number) => string,
): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filter.abschnittId != null) {
    chips.push({
      schluessel: 'abschnittId',
      label: `Abschnitt: ${abschnittName(filter.abschnittId)}`,
    });
  }
  if (filter.traeger) chips.push({ schluessel: 'traeger', label: `Träger: ${filter.traeger}` });
  if (filter.kategorie) {
    const wert = KATEGORIE_WERTE.find((w) => w.value === filter.kategorie);
    chips.push({ schluessel: 'kategorie', label: `Status: ${wert?.text ?? filter.kategorie}` });
  }
  if (filter.suche.trim())
    chips.push({ schluessel: 'suche', label: `Suche: „${filter.suche.trim()}"` });
  return chips;
}
