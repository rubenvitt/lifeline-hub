import type { FetchStatus } from '@tanstack/react-query';
import { useState } from 'react';
import { NetzFehler } from './client';
import { angehaltenOhneStand } from './abrufZustand';

/**
 * „Gescheitert ohne Daten" eines Abrufs, das auch während eines neuen Versuchs gilt (LLH-1577).
 *
 * TanStack v5 setzt eine Abfrage ohne Daten bei jedem neuen Abruf auf `pending` zurück und löscht
 * `error`. Ein `isError && !data` wird dann für die Dauer des Abrufs falsch, und ein Fehlerbanner
 * verschwindet, bis die nächste Antwort da ist. Das passiert nicht nur über „Erneut abrufen":
 * Ein zweiter Beobachter desselben Schlüssels, dessen `enabled` erst später wahr wird (auf der
 * Stab-Seite die Besetzung in `useNetzQuellen` hinter den Modul-Freigaben), lädt die gescheiterte
 * Abfrage neu. `retryOnMount: false` hilft dort nicht, das gilt nur beim Einhängen.
 *
 * Deshalb zählt `errorUpdateCount`: Er bleibt über den neuen Abruf stehen und fällt erst mit einem
 * `resetQueries` auf 0. Ohne Daten und mit mindestens einem Fehler ist der Abruf gescheitert, bis
 * Daten kommen. Den Fehler selbst hält der Hook fest, damit die Detailzeile nicht mitflackert.
 * `laedt` sagt, dass gerade ein neuer Versuch läuft.
 *
 * Ohne Netz und ohne Stand hält TanStack die Abfrage an, statt sie scheitern zu lassen
 * (`fetchStatus` `paused`, kein Fehler, LLH-2376). Auch das ist gescheitert: die Seite zeigt ihren
 * Ladefehler mit dem Netzfehler als Grund, nicht ihren Leerzustand. Sobald das Netz zurück ist,
 * lädt TanStack von selbst; bis die Antwort da ist, bleibt der Fehler stehen (`laedt`).
 */
export function useFehlerOhneDaten(q: {
  data: unknown;
  error: unknown;
  errorUpdateCount: number;
  isFetching: boolean;
  isPending: boolean;
  fetchStatus: FetchStatus;
}): { gescheitert: boolean; fehler: unknown; laedt: boolean } {
  const [letzterFehler, setLetzterFehler] = useState<unknown>(q.error);
  // Abgeleiteter Zustand im Rendern (React-Muster „Zustand an Props anpassen"): ein Effekt hielte
  // für einen Durchlauf den leeren Fehler und brächte das Flackern der Detailzeile zurück.
  if (q.error != null && q.error !== letzterFehler) setLetzterFehler(q.error);
  const angehalten = q.data == null && angehaltenOhneStand(q);
  // Einmal angehalten, gilt der Abruf als gescheitert, bis Daten kommen: Beim Wiederverbinden
  // läuft er wieder (`fetching`), und das Banner flackerte sonst für die Dauer des Abrufs weg.
  const [warAngehalten, setWarAngehalten] = useState(angehalten);
  if (angehalten && !warAngehalten) setWarAngehalten(true);
  if (q.data != null && warAngehalten) setWarAngehalten(false);
  const gescheitert = q.data == null && (q.errorUpdateCount > 0 || angehalten || warAngehalten);
  return {
    gescheitert,
    // Angehalten ist der Grund jetzt das fehlende Netz, auch nach einem früheren anderen Fehler.
    fehler:
      q.error ?? (angehalten ? OHNE_NETZ : (letzterFehler ?? (gescheitert ? OHNE_NETZ : null))),
    laedt: gescheitert && q.isFetching,
  };
}

/** Grund eines ohne Netz angehaltenen Abrufs: derselbe Text wie ein Abruf, der am Netz scheitert. */
const OHNE_NETZ = new NetzFehler();
