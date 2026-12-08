import { useEffect, useRef } from 'react';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import type { FensterParam } from './fensterBeideRichtungen';

/**
 * Seitenfenster für die Archiv-Listen, die nur nach unten (zu Älterem) blättern (LLH-1687): die
 * abgeschlossenen Meldungen, Aufträge und Erinnerungen.
 *
 * TanStack lädt bei einer Invalidierung jede gehaltene Seite einer `useInfiniteQuery` nacheinander
 * neu. Ohne Deckel kostete jedes Live-Ereignis nach tiefem Blättern eine Kette über alle Seiten, in
 * jedem Tab. Mit `maxPages` fällt beim Weiterblättern die vorderste Seite heraus. Diese Listen
 * haben keinen Cursor nach vorn (anders als das ETB, Chat und Infotelefon); den Weg zurück zum
 * Neuesten bietet der Knopf `ZumKopfKnopf`, der das Fenster durch den Kopf ersetzt.
 *
 * Chat und Infotelefon blättern in beide Richtungen (`fensterBeideRichtungen.ts`, LLH-1886) und
 * nutzen von hier `zumKopf` und `useKopfBeimVerlassen`; das ETB (LLH-2036) nur `zumKopf`.
 *
 * Der Kopf ist die Seite mit dem Startparameter `undefined` (alle drei Listen beginnen dort).
 */
export const LISTEN_MAX_SEITEN = 5;

/** `true`, wenn die neueste Seite aus dem Fenster gefallen ist. */
export function kopfVerlassen(daten: InfiniteData<unknown, unknown> | undefined): boolean {
  return daten != null && daten.pageParams.length > 0 && daten.pageParams[0] !== undefined;
}

/**
 * Ersetzt das Fenster durch den Kopf (Muster aus dem ETB, LFH-947). Erst holen, dann
 * ersetzen: Scheitert der Abruf, bleibt das Fenster, wie es ist — kein `resetQueries`, das ließe
 * bei schlechtem Netz eine leere Liste zurück. Liefert, ob ersetzt wurde.
 *
 * Kam während des Abrufs ein Live-Ereignis, läuft dessen Neuladen noch (dann bricht `cancelQueries`
 * es ab und lässt den Stand „ungültig“) oder ist schon fertig (dann hat sich der Datenstand
 * geändert). In beiden Fällen könnte der Kopf älter sein als das Ereignis, `setQueryData` erklärte
 * ihn aber für frisch: dann wird er noch einmal geholt.
 */
export async function zumKopf<T>(
  qc: QueryClient,
  schluessel: QueryKey,
  ladeKopf: () => Promise<T[]>,
): Promise<boolean> {
  return zuAnker(qc, schluessel, ladeKopf, undefined);
}

/**
 * Wie {@link zumKopf}, nur dass das neue Fenster am Seitenparameter `param` beginnt statt am Kopf
 * (ETB, Ordnung nach Ereigniszeit, LLH-2289: ein Sprung auf einen Eintrag öffnet das Fenster an
 * ihm). `pageParams` merkt `param`, damit „Neuere laden“ von dort aus weiterführt. Dieselbe
 * Vorsicht wie dort: erst holen, dann ersetzen; kam währenddessen ein Ereignis, noch einmal holen.
 */
export async function zuAnker<T, C>(
  qc: QueryClient,
  schluessel: QueryKey,
  ladeSeite: () => Promise<T[]>,
  param: FensterParam<C>,
): Promise<boolean> {
  const standVorher = qc.getQueryState(schluessel)?.dataUpdateCount;
  let seite: T[];
  try {
    seite = await ladeSeite();
  } catch {
    return false;
  }
  await qc.cancelQueries({ queryKey: schluessel, exact: true });
  const zustand = qc.getQueryState(schluessel);
  const verpasst = zustand?.isInvalidated === true || zustand?.dataUpdateCount !== standVorher;
  qc.setQueryData<InfiniteData<T[], unknown>>(schluessel, {
    pages: [seite],
    pageParams: [param],
  });
  if (verpasst) void qc.invalidateQueries({ queryKey: schluessel, exact: true });
  return true;
}

/**
 * Verlässt jemand die Ansicht (anderer Reiter, andere Seite) mit einem Fenster ohne Kopf, wird es
 * verworfen: Beim Wiederkommen stünden sonst alte Einträge oben, als wären es die neuesten
 * (Review zu LLH-1687). Das nächste Öffnen holt frisch den Kopf. Ohne Netz bleibt das Fenster:
 * verworfen ließe es nur einen Ladekreis zurück, und der Knopf steht ohnehin über der Liste.
 */
export function useKopfBeimVerlassen(schluessel: QueryKey, aktiv: boolean) {
  const qc = useQueryClient();
  // Der echte Schlüssel (ein JSON-Rundweg verlöre `undefined` in Filterobjekten); der Effekt hängt
  // an seiner Textform, damit ein neu gebautes, gleiches Array ihn nicht neu startet.
  const aktuell = useRef(schluessel);
  useEffect(() => {
    aktuell.current = schluessel;
  });
  const s = JSON.stringify(schluessel);
  useEffect(() => {
    if (!aktiv) return;
    const key = aktuell.current;
    return () => {
      if (!onlineManager.isOnline()) return;
      if (kopfVerlassen(qc.getQueryData(key))) qc.removeQueries({ queryKey: key, exact: true });
    };
  }, [qc, s, aktiv]);
}
