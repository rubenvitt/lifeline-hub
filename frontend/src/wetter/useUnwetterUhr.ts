import { useEffect, useMemo, useState } from 'react';
import { naechsterUnwetterWechsel } from './unwetter';
import { serverJetztMs } from '../offline/serveruhr';
import { useServeruhrVersatz } from '../offline/useServeruhrVersatz';

/**
 * Uhr der Unwetterlage im Einsatzrahmen (LFH-663): neu gelesen bei jeder neuen Antwort und am
 * nächsten Wechsel (Beginn, Ende, Obergrenze des Stands) — nicht alle 30 s, damit der Rahmen
 * nicht ohne Anlass neu zeichnet. Muster: `abloesung/useUhr.ts:useEinstufungsUhr`.
 *
 * Läuft nach der Serveruhr (LLH-2417): Beginn und Ende der Warnungen sind Zeitpunkte der Quelle,
 * nicht des Geräts. Ein neuer Versatz liest die Uhr sofort neu.
 */
export function useUnwetterUhr(teil: Parameters<typeof naechsterUnwetterWechsel>[0]): number {
  const [takt, setTakt] = useState(0);
  const versatz = useServeruhrVersatz();
  // `teil`, `takt` und `versatz` SIND der Anlass, die Uhr neu zu lesen; gelesen werden sie im
  // Rumpf nicht.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const jetzt = useMemo(() => serverJetztMs(), [teil, takt, versatz]);
  useEffect(() => {
    const wechsel = naechsterUnwetterWechsel(teil, jetzt);
    if (wechsel == null) return;
    const t = window.setTimeout(() => setTakt((n) => n + 1), Math.max(0, wechsel - jetzt) + 50);
    return () => window.clearTimeout(t);
  }, [teil, jetzt]);
  return jetzt;
}
