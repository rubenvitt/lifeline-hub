import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { BenachrichtigungAnzeige } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { VerlaufInhalt } from './benachrichtigungGedaechtnis';
import { anfangMit, holeHinweisInhalt, titelMit } from './hinweisInhalt';
import { abonniereInhalte, gemerkterInhalt } from './hinweisInhaltSpeicher';
import { detailAmSchirm } from './useBenachrichtigungen';

/**
 * Was eine Benachrichtigung zeigt (LLH-1737, Spec `benachrichtigungen`, „Der Verlauf nennt den
 * Inhalt einer Meldung“): bei einer Meldung Absender und Wortlautanfang, bei einer fälligen
 * Erinnerung ihr Titel, bei Auftrag, Befehl, Lagebericht, Gefahr, Nachforderung und Chat ihr
 * Gegenstand (LLH-1909, `hinweisInhalt.ts`), wie Alarmzone und Eingangsband.
 *
 * Der Inhalt kommt aus dem Speicher je Benachrichtigung (LLH-2686): Hat ihn schon jemand geholt,
 * etwa das Nachreichen beim Laden, steht er sofort da, auch ohne Netz. Kommt er später, zeichnet
 * der Haken nach, ohne Frist.
 *
 * `isNeu`: Nur für Neues wird der Inhalt geholt; der Verlauf kann 200 Einträge lang sein, und Früheres
 * ist schon gelesen. Gemerktes zeigt er immer. Fehlt der Inhalt nach einem Netzfehler, holt der Haken
 * ihn beim nächsten Anlass: beim Einhängen und wenn `versuch` sich ändert (der Verlauf geht auf).
 * Nach der Rückkehr des Live-Stroms holt ihn das Nachreichen (`useBenachrichtigungen.ts`) für jeden
 * offenen Hinweis; der Haken zeichnet dann mit. An der Erreichbarkeit hängt er bewusst nicht: Die
 * kippt mit jedem gescheiterten Abruf, auch mit diesem, und fragte so immer wieder.
 *
 * `trenner` steht zwischen Titel und Absender; der neue Rahmen nimmt das Komma.
 */
export function useHinweisText(
  a: BenachrichtigungAnzeige,
  isNeu: boolean,
  versuch = 0,
  trenner = ' · ',
): VerlaufInhalt {
  const qc = useQueryClient();
  const { konventionen } = useAnzeigeKonventionen();
  const detail = detailAmSchirm(a, konventionen);
  const id = a.id;
  const inhalt = useSyncExternalStore(
    abonniereInhalte,
    useCallback(() => gemerkterInhalt(id), [id]),
  );
  const isGemerkt = inhalt !== undefined;
  useEffect(() => {
    if (!isNeu || isGemerkt) return;
    void holeHinweisInhalt(a, { id: a.id, pfad: a.pfad, qc });
  }, [a, isNeu, isGemerkt, versuch, qc]);
  if (!inhalt) return { titel: a.titel, detail };
  return {
    titel: titelMit(a.titel, inhalt, trenner),
    detail: anfangMit(inhalt, trenner) ?? detail,
  };
}
