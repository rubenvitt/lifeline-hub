import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { BenachrichtigungAnzeige } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { verlaufInhalt, type VerlaufInhalt } from './benachrichtigungGedaechtnis';
import { ladeHinweisInhalt, titelMit } from './hinweisInhalt';
import { detailAmSchirm } from './useBenachrichtigungen';

/**
 * Was eine Benachrichtigung zeigt (LLH-1737, Spec `benachrichtigungen`, „Der Verlauf nennt den
 * Inhalt einer Meldung“): bei einer Meldung Absender und Wortlautanfang, bei einer fälligen
 * Erinnerung ihr Titel, bei Auftrag, Befehl, Lagebericht, Gefahr, Nachforderung und Chat ihr
 * Gegenstand (LLH-1909, `hinweisInhalt.ts`), wie Alarmzone und Eingangsband.
 *
 * `isNeu`: Nur für Neues wird der Inhalt geholt; der Verlauf kann 200 Einträge lang sein, und Früheres
 * ist schon gelesen. `versuch`: Ändert er sich, holt der Haken fehlenden Inhalt noch einmal.
 */
export function useHinweisText(
  a: BenachrichtigungAnzeige,
  isNeu: boolean,
  versuch = 0,
): VerlaufInhalt {
  const qc = useQueryClient();
  const [inhalt, setInhalt] = useState(() => verlaufInhalt.get(a.id) ?? null);
  const { konventionen } = useAnzeigeKonventionen();
  const detail = detailAmSchirm(a, konventionen);
  useEffect(() => {
    if (!isNeu || verlaufInhalt.has(a.id)) return;
    let aktiv = true;
    void ladeHinweisInhalt(a, { pfad: a.pfad, qc }).then((inhalt) => {
      const wert: VerlaufInhalt | null = inhalt
        ? { titel: titelMit(a.titel, inhalt), detail: inhalt.anfang ?? detail }
        : null;
      // Nur ein Inhalt wird gemerkt: lief die Frist ab oder fehlte das Netz, holt das nächste
      // Öffnen neu (Review vor dem PR). Eine Art ohne Inhalt fragt ohnehin nicht nach.
      if (wert) verlaufInhalt.set(a.id, wert);
      if (aktiv) setInhalt(wert);
    });
    return () => {
      aktiv = false;
    };
  }, [a, isNeu, versuch, qc, detail]);
  return inhalt ?? { titel: a.titel, detail };
}
