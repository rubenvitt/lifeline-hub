/**
 * Sprungziele der Alarmzeile (LLH-1743, Spec `lage-alarmzeile`, „Sprung zur Stelle“, design.md
 * D9): je Art die Stelle, an der sie bearbeitet wird. Nennt der Eintrag genau eine Einheit oder
 * einen Abschnitt, springt er auf sie. Sonst führt er auf die Liste, eingegrenzt auf die
 * Betroffenen (`?nur=`, LLH-2428, ADR-0161): die Zielseite wendet die Regel des Zählers an und
 * hebt einen einzelnen Treffer selbst hervor. Ein Ziel, das der Betrachter nicht öffnen darf,
 * kommt ohne Link (Lesart der Navigation: `istSprungGesperrt`).
 */
import type { ModulFreigaben } from '../api/types';
import { istSprungGesperrt } from '../einsatz/modulRegistry';
import {
  auftraegePfad,
  einheitDetailPfad,
  einsatzabschnittePfad,
  erinnerungenPfad,
  kraefteuebersichtPfad,
  meldungenPfad,
  nachforderungenPfad,
  personenPfad,
} from '../routing/deeplinks';
import type { AlarmArt, AlarmEintrag } from './alarmZeile';

/** Das Modul, dessen Seite das Ziel ist (Schlüssel wie in der Navigation). */
const ZIEL_MODUL: Record<AlarmArt, string> = {
  sofort: 'meldungen',
  bestaetigung: 'meldungen',
  dringend: 'meldungen',
  vermisst: 'personen',
  kritisch: 'einsatzabschnitte',
  rueckmeldung: 'kraefteuebersicht',
  ausfall: 'kraefteuebersicht',
  auftrag: 'auftraege',
  erinnerung: 'erinnerungen',
  nachforderung: 'nachforderungen',
  zu_lang: 'kraefteuebersicht',
  ruhe_zu_kurz: 'kraefteuebersicht',
};

function einzeln(bezug: readonly number[]): number | undefined {
  return bezug.length === 1 ? bezug[0] : undefined;
}

export function alarmZiel(
  e: Pick<AlarmEintrag, 'art' | 'bezug'>,
  einsatzId: number,
  freigaben: ModulFreigaben | undefined,
): string | undefined {
  if (istSprungGesperrt(ZIEL_MODUL[e.art], freigaben)) return undefined;
  switch (e.art) {
    case 'sofort':
    case 'bestaetigung':
    case 'dringend':
      return meldungenPfad(einsatzId, { nur: e.art });
    case 'vermisst':
      return personenPfad(einsatzId, { filter: 'vermisst' });
    case 'kritisch': {
      const abschnitt = einzeln(e.bezug);
      return einsatzabschnittePfad(
        einsatzId,
        abschnitt != null ? { abschnitt } : { nur: 'kritisch' },
      );
    }
    case 'rueckmeldung':
    case 'ausfall':
    case 'zu_lang':
    case 'ruhe_zu_kurz': {
      // Eine Einheit: ihr Arbeitsplatz (LLH-2559), dort trägt der Hinweis seinen Ausweg; mehrere
      // oder ohne Freigabe der Einheiten: die passende Frage der Kräfte-Tafel (LLH-2540).
      const einheit = einzeln(e.bezug);
      if (einheit != null && !istSprungGesperrt('einheiten', freigaben)) {
        return einheitDetailPfad(einsatzId, einheit);
      }
      const frage =
        e.art === 'rueckmeldung' ? 'rueckmeldung' : e.art === 'ausfall' ? 'ausfall' : 'abloesung';
      return kraefteuebersichtPfad(einsatzId, { frage });
    }
    case 'auftrag':
      return auftraegePfad(einsatzId, { nur: 'ueberfaellig' });
    case 'erinnerung':
      return erinnerungenPfad(einsatzId, { nur: 'faellig' });
    case 'nachforderung':
      return nachforderungenPfad(einsatzId, { nur: 'ueberfaellig' });
  }
}
