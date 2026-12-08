import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import {
  erneuereQrCode,
  oeffneQrAnzeige,
  schliesseQrAnzeige,
  sperreQrAnzeige,
} from '../../api/dokumentEingang';
import type { InboxDisplayCode } from '../../api/types';

/** Nach einem gescheiterten Erneuern (kein Netz) so lange bis zum nächsten Versuch; der alte Code
 *  gilt bis dahin weiter (Nachlauf fünf Minuten, ADR-0170). */
export const WIEDERHOLEN_MS = 15_000;

export type QrPhase =
  /** Die Anzeige wird geöffnet. */
  | 'oeffnet'
  /** Ein Code steht. */
  | 'zeigt'
  /** Von selbst beendet: der Server nimmt keinen neuen Code mehr an (Rechner schlief, Einsatz
   *  abgeschlossen, an anderer Stelle gesperrt). */
  | 'beendet'
  /** Öffnen gescheitert. */
  | 'fehler';

export interface QrTakt {
  phase: QrPhase;
  code: InboxDisplayCode | null;
  /** Sekunden bis zum nächsten Code (auf dieser Uhr gezählt). */
  restSekunden: number | null;
  fehler: unknown;
  /** Beendet die Anzeige; der letzte Code läuft aus. */
  schliessen: () => Promise<void>;
  /** Beendet die Anzeige und sperrt ihre Codes sofort. */
  sperren: () => Promise<void>;
  neuOeffnen: () => void;
}

/**
 * Takt der QR-Anzeige (LLH-2292, ADR-0170): öffnet die Anzeige, holt nach `renew_in_seconds` den
 * nächsten Code und zählt bis dahin herunter. Antwortet der Server beim Erneuern mit 409, ist die
 * Anzeige beendet (der Rechner schlief, der Einsatz ist abgeschlossen); das zeigt die Anzeige mit
 * „Neu öffnen“. Ohne Netz wiederholt sie alle {@link WIEDERHOLEN_MS}.
 *
 * Die Frist zählt die Geräteuhr gegen ihren eigenen Startpunkt; der Versatz zur Serveruhr kürzt
 * sich heraus. Ein schlafender Rechner hält den Zeitgeber an; der Sekundentakt merkt das Aufwachen
 * und erneuert sofort.
 */
export function useQrTakt(einsatzId: number): QrTakt {
  const [phase, setPhase] = useState<QrPhase>('oeffnet');
  const [code, setCode] = useState<InboxDisplayCode | null>(null);
  const [fehler, setFehler] = useState<unknown>(null);
  const [restSekunden, setRestSekunden] = useState<number | null>(null);
  const [durchlauf, setDurchlauf] = useState(0);
  /** Geräteuhr-Zeitpunkt des nächsten Erneuerns. */
  const faellig = useRef<number | null>(null);
  const anzeigeId = useRef<number | null>(null);
  const laeuft = useRef(false);
  const beendet = useRef(false);

  const uebernimm = useCallback((neu: InboxDisplayCode) => {
    anzeigeId.current = neu.display_id;
    faellig.current = Date.now() + neu.renew_in_seconds * 1000;
    setCode(neu);
    setPhase('zeigt');
    setRestSekunden(neu.renew_in_seconds);
  }, []);

  // Öffnen, je Durchlauf einmal.
  useEffect(() => {
    let abgebrochen = false;
    beendet.current = false;
    setPhase('oeffnet');
    setFehler(null);
    oeffneQrAnzeige(einsatzId).then(
      (neu) => {
        if (!abgebrochen) uebernimm(neu);
      },
      (e: unknown) => {
        if (abgebrochen) return;
        setFehler(e);
        setPhase('fehler');
      },
    );
    return () => {
      abgebrochen = true;
    };
  }, [einsatzId, durchlauf, uebernimm]);

  // Sekundentakt: Countdown und Erneuern.
  useEffect(() => {
    if (phase !== 'zeigt') return;
    const takt = window.setInterval(() => {
      const ziel = faellig.current;
      const id = anzeigeId.current;
      if (ziel == null || id == null) return;
      const rest = Math.max(0, Math.ceil((ziel - Date.now()) / 1000));
      setRestSekunden(rest);
      if (rest > 0 || laeuft.current || beendet.current) return;
      laeuft.current = true;
      erneuereQrCode(einsatzId, id)
        .then(
          (neu) => {
            if (!beendet.current) uebernimm(neu);
          },
          (e: unknown) => {
            if (e instanceof ApiError && e.status === 409) {
              beendet.current = true;
              setPhase('beendet');
              return;
            }
            faellig.current = Date.now() + WIEDERHOLEN_MS;
          },
        )
        .finally(() => {
          laeuft.current = false;
        });
    }, 1000);
    return () => window.clearInterval(takt);
  }, [phase, einsatzId, uebernimm]);

  // Verlässt die Anzeige die Seite, ohne beendet zu sein: schließen (der letzte Code läuft aus).
  useEffect(
    () => () => {
      const id = anzeigeId.current;
      if (id != null && !beendet.current) void schliesseQrAnzeige(einsatzId, id).catch(() => {});
    },
    [einsatzId],
  );

  const beende = useCallback(
    async (wie: typeof schliesseQrAnzeige) => {
      const id = anzeigeId.current;
      if (id != null) await wie(einsatzId, id);
      beendet.current = true;
    },
    [einsatzId],
  );

  return {
    phase,
    code,
    restSekunden,
    fehler,
    schliessen: () => beende(schliesseQrAnzeige),
    sperren: () => beende(sperreQrAnzeige),
    neuOeffnen: () => {
      anzeigeId.current = null;
      setCode(null);
      setDurchlauf((n) => n + 1);
    },
  };
}
