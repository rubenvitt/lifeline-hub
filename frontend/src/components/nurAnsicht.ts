import type {
  EinsatzAnzeige,
  EinsatzSpiegelAnzeige,
  EinsatzStatus,
  ModulFreigaben,
} from '../api/types';
import { istSprungGesperrt, modulName, type ModulKey } from '../einsatz/modulRegistry';
import { EINSATZ_RECHTE, type EinsatzRecht } from '../einsatz/rechte';
import { NUR_ERFASSEN, ohneModulRecht, ohneRecht } from '../einsatz/rollenVokabular';
import { hatModulrecht, nurErfassen } from '../einsatz/schreibrecht';

/**
 * Gründe der Zeile „Nur Ansicht · Grund“ (`RechteHinweis`, LFH-1078; `frontend/AGENTS.md`,
 * Bedien-Leitlinie „Texte: zeigen statt erklären“).
 *
 * Wenige Wörter, kein Satz: was fehlt, sieht man an den gesperrten Knöpfen; der Grund muss nur
 * ohne Hover lesbar sein. Kein „die Werte stehen hier zum Nachlesen“ — das zeigt die Seite selbst.
 *
 * Seit LLH-2282 nennt der Grund das fehlende Recht, nicht eine Rolle: eine eigene Rolle kann jede
 * Mischung tragen, „nur Einsatzleitung“ stimmte für sie nicht mehr. Die Wörter stehen im
 * Rollen-Vokabular (`einsatz/rollenVokabular.ts`: `ohneRecht`, `ohneModulRecht`).
 */
// `NUR_ADMIN` steht beim Rollen-Vokabular, weil `stammdaten/rechteText.ts` ihn braucht und die
// e2e-Specs jenes Modul in Node laden: über dieses hier (`einsatz/schreibrecht`) kämen dayjs-Plugins
// ohne `.js` mit, die Node nicht auflöst (alpha rot am 20.11.2026, die e2e-Suite lud keine Spec).
export { NUR_ADMIN, NUR_BETREIBER, NUR_ERFASSEN } from '../einsatz/rollenVokabular';
export const EINSATZ_ABGESCHLOSSEN = 'Einsatz abgeschlossen';
/**
 * Ein Modul, dessen Freigabe der Person fehlt, an dem Ort, der es braucht (LLH-1036, Einheit-Ansicht
 * D5/D11): die Besatzung braucht Personal und Fahrzeuge, die Zuordnung ihr Zielmodul.
 */
export const MODUL_PERSONAL_GESPERRT = 'Modul Personal gesperrt';
export const MODUL_FAHRZEUGE_GESPERRT = 'Modul Fahrzeuge gesperrt';
export const MODUL_MATERIAL_GESPERRT = 'Modul Material gesperrt';
export const MODULE_PERSONAL_FAHRZEUGE_GESPERRT = 'Module Personal und Fahrzeuge gesperrt';
/** Abruf aus dem Bereitstellungsraum (LLH-1085): der Ziel-Abschnitt setzt die Unterstellung, der
 *  Auftragstext erteilt einen Auftrag; die Liste der Abschnitte liest das Modul Einsatzabschnitte.
 *  „Ohne Schicht“ der Ablösung liest Einheiten und ihre Zeitachse (LLH-1128). */
export const MODUL_EINHEITEN_GESPERRT = 'Modul Einheiten gesperrt';
export const MODUL_ABSCHNITTE_GESPERRT = 'Modul Einsatzabschnitte gesperrt';
export const MODUL_AUFTRAEGE_GESPERRT = 'Modul Aufträge gesperrt';
/** Lagemeldung erfassen (LLH-1031): jede Lagemeldung ist eine Meldung, das Modul Meldungen schreibt sie. */
export const MODUL_MELDUNGEN_GESPERRT = 'Modul Meldungen gesperrt';
/** Verbleib im Bereitstellungsraum nach dem Vollzug einer Ablösung (LLH-1308). */
export const MODUL_BR_GESPERRT = 'Modul Bereitstellungsräume gesperrt';

/**
 * Grund für eine Fläche, der mehrere Quellen fehlen können (LLH-1462, Meldebild): „Modul Personal
 * gesperrt“, „Module Personal und Fahrzeuge gesperrt“. `null` ohne gesperrtes Modul. Die Namen
 * kommen vom Aufrufer im Wortlaut der Konstanten oben.
 */
export function modulSperre(namen: readonly string[]): string | null {
  if (namen.length === 0) return null;
  if (namen.length === 1) return `Modul ${namen[0]} gesperrt`;
  return `Module ${namen.slice(0, -1).join(', ')} und ${namen[namen.length - 1]} gesperrt`;
}

/**
 * Ein Spiegel (LLH-1492, Spec `einsatz-spiegel`): die führende Instanz nennt der Grund, wie das
 * Hinweisband. Ändern geht dort; hier nur die beantragbaren Erfassungen. Ein eingespieltes Archiv
 * (LLH-1494) heißt wie im Band.
 */
export function spiegelGrund(
  spiegel: Pick<EinsatzSpiegelAnzeige, 'gegenstelle' | 'archiv_bis'>,
): string {
  return spiegel.archiv_bis ? 'Aus dem Archiv' : `Spiegel von ${spiegel.gegenstelle}`;
}

/** Was einer Fläche fehlt: ein Modul (sein Recht, `null` = in irgendeinem Modul) oder ein Recht
 *  auf den Einsatz. */
export type FehlendesRecht = ModulKey | EinsatzRecht | null;

function istEinsatzRecht(fehlt: FehlendesRecht): fehlt is EinsatzRecht {
  return (EINSATZ_RECHTE as readonly string[]).includes(fehlt ?? '');
}

/** Der Grund für das fehlende Recht allein, ohne Status und Spiegel. Die nicht ausblendbaren
 *  Module tragen keine Modulrechte; dort fehlt `incident:edit` (wie `fordere_schreibrecht`). */
export function fehlendesRechtGrund(fehlt: FehlendesRecht, stufe: 'record' | 'write' = 'write') {
  if (istEinsatzRecht(fehlt)) return ohneRecht(fehlt);
  if (fehlt === 'einsatzdaten' || fehlt === 'einsatz-einstellungen') {
    return ohneRecht('incident:edit');
  }
  return ohneModulRecht(fehlt == null ? null : modulName(fehlt), stufe);
}

/**
 * Grund „Nur Ansicht“ einer Fläche. Mit dem Einsatz statt nur seinem Status nennt er am Spiegel die
 * führende Instanz (LLH-1492; führt eine gekoppelte Instanz, ist der Einsatz hier ein Spiegel,
 * LLH-1641); sonst abgeschlossen; sonst, wer im Modul nur erfasst, „nur erfassen“; sonst das
 * fehlende Recht (`fehlt`, LLH-2282). `stufe` sagt, ob der Fläche Schreiben (Vorgabe) oder schon
 * Erfassen fehlt (Chat, ETB, Meldungen).
 */
export function einsatzRechteGrund(
  einsatz:
    | EinsatzStatus
    | (Pick<EinsatzAnzeige, 'status' | 'spiegel'> & Partial<Pick<EinsatzAnzeige, 'meine_rechte'>>),
  fehlt: FehlendesRecht,
  stufe: 'record' | 'write' = 'write',
): string {
  if (typeof einsatz !== 'string' && einsatz.spiegel != null) {
    return spiegelGrund(einsatz.spiegel);
  }
  const status = typeof einsatz === 'string' ? einsatz : einsatz.status;
  if (status !== 'aktiv') return EINSATZ_ABGESCHLOSSEN;
  if (
    stufe === 'write' &&
    !istEinsatzRecht(fehlt) &&
    typeof einsatz !== 'string' &&
    nurErfassen(einsatz, fehlt)
  ) {
    return NUR_ERFASSEN;
  }
  return fehlendesRechtGrund(fehlt, stufe);
}

/**
 * Grund an einem Feld oder einer Option, die in ein anderes Modul schreibt (LLH-2525, Querwege wie
 * `darfZielmodulSchreiben`): „Modul Einheiten gesperrt“, wenn die Freigabe fehlt, sonst „ohne
 * Schreibrecht in Einheiten“, wenn das Recht fehlt; `undefined`, wenn das Ziel offen ist. Status und
 * Spiegel sperren die ganze Fläche und stehen darum nicht hier. `stufe` `record` für Ziele, die nur
 * erfassen (RTW-Anforderung → Meldungen). Solange der Einsatz noch lädt, gilt das Recht wie die
 * Freigabe als offen: sonst stünde für volle Rechte kurz ein Grund, und ein Dialog, der dabei
 * öffnet, übernähme eine gesperrte Vorgabe.
 */
export function zielmodulGrund(
  einsatz: Partial<Pick<EinsatzAnzeige, 'meine_rechte'>> | null | undefined,
  ziel: ModulKey,
  freigaben: ModulFreigaben | undefined,
  stufe: 'record' | 'write' = 'write',
): string | undefined {
  if (istSprungGesperrt(ziel, freigaben)) return modulSperre([modulName(ziel)]) ?? undefined;
  if (einsatz == null) return undefined;
  if (!hatModulrecht(einsatz, ziel, stufe)) return fehlendesRechtGrund(ziel, stufe);
  return undefined;
}
