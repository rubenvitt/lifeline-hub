import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useCallback, useEffect, useState } from 'react';
import type { MaterialStatus, MaterialStatusRuecknahmeBeleg } from '../../api/types';
import { serverJetztMs } from '../../offline/serveruhr';
import { useServeruhrVersatz } from '../../offline/useServeruhrVersatz';

dayjs.extend(utc);

/**
 * Wie lange der Server einen Statuswechsel zurücknimmt (`entlassung::RUECKNAHME_FRIST_MINUTEN`,
 * `status_ruecknahme.rs`): so lange steht die Quittung an der Gerätestatus-Seite.
 */
export const RUECKNAHME_MINUTEN = 10;

/** Was die stehende Quittung braucht: der Beleg für den Rückweg und die Wörter der Zeile. */
export interface StehendeQuittung {
  emId: number;
  name: string;
  vorher: MaterialStatus | null;
  neu: MaterialStatus;
  beleg: MaterialStatusRuecknahmeBeleg;
}

/** Ende der Rücknahme in ms (Serveruhr); `null`, wenn `gesetzt_at` unlesbar ist. */
export function quittungBisMs(q: Pick<StehendeQuittung, 'beleg'>): number | null {
  const t = dayjs.utc(q.beleg.gesetzt_at);
  return t.isValid() ? t.add(RUECKNAHME_MINUTEN, 'minute').valueOf() : null;
}

/** Ob die Quittung nach der Serveruhr noch steht. Rein, für Tests und den Hook. */
export function quittungSteht(q: Pick<StehendeQuittung, 'beleg'>, jetztMs: number): boolean {
  const bis = quittungBisMs(q);
  return bis != null && jetztMs <= bis;
}

const PRAEFIX = 'lfh:material-quittung:';
const schluessel = (einsatzId: number, emId: number) => `${PRAEFIX}${einsatzId}:${emId}`;

/** Räumt alle stehenden Quittungen des Tabs (Gerät räumen, `offline/geraetRaeumung.ts`). */
export function materialQuittungenRaeumen(): void {
  try {
    const speicher = globalThis.sessionStorage;
    if (!speicher) return;
    const weg: string[] = [];
    for (let i = 0; i < speicher.length; i++) {
      const k = speicher.key(i);
      if (k?.startsWith(PRAEFIX)) weg.push(k);
    }
    for (const k of weg) speicher.removeItem(k);
  } catch {
    // sessionStorage gesperrt — dann liegt dort auch nichts
  }
}

function lies(einsatzId: number, emId: number): StehendeQuittung | null {
  try {
    const roh = sessionStorage.getItem(schluessel(einsatzId, emId));
    if (!roh) return null;
    const q = JSON.parse(roh) as StehendeQuittung;
    return q && q.emId === emId && q.beleg?.gesetzt_at ? q : null;
  } catch {
    return null;
  }
}

/**
 * Die stehende Quittung nach einem Statuswechsel am Gerät (LLH-2536, Entwurf LLH-2298 Board 3,
 * vgl. LLH-2325): „Absaugpumpe: einsatzbereit → defekt · Rückgängig“ steht so lange, wie der
 * Server zurücknimmt, nicht als verschwindender Hinweis. Sie liegt im `sessionStorage` des Tabs:
 * wer die Seite verlässt und zurückkommt, findet sie wieder; ein anderes Gerät nie (der Server
 * nimmt nur für den zurück, der gewechselt hat). Zeichnet am Fristende neu (Serveruhr).
 */
export function useStehendeQuittung(einsatzId: number, emId: number) {
  const [quittung, setQuittung] = useState<StehendeQuittung | null>(() => lies(einsatzId, emId));
  const versatz = useServeruhrVersatz();
  const [, setTakt] = useState(0);

  const setze = useCallback(
    (q: StehendeQuittung) => {
      try {
        sessionStorage.setItem(schluessel(einsatzId, emId), JSON.stringify(q));
      } catch {
        // Ohne Speicher steht sie nur, solange die Seite steht.
      }
      setQuittung(q);
    },
    [einsatzId, emId],
  );

  const loesche = useCallback(() => {
    try {
      sessionStorage.removeItem(schluessel(einsatzId, emId));
    } catch {
      // nichts zu tun
    }
    setQuittung(null);
  }, [einsatzId, emId]);

  const bis = quittung ? quittungBisMs(quittung) : null;
  useEffect(() => {
    if (bis == null) return;
    const t = setTimeout(() => setTakt((n) => n + 1), Math.max(0, bis - serverJetztMs()) + 1_000);
    return () => clearTimeout(t);
  }, [bis, versatz]);

  const steht = quittung != null && quittungSteht(quittung, serverJetztMs());
  return { quittung: steht ? quittung : null, bisMs: steht ? bis : null, setze, loesche };
}
