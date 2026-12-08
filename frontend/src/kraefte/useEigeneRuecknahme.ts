import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useAuthOptional } from '../auth/AuthContext';
import { serverJetztMs } from '../offline/serveruhr';
import { useServeruhrVersatz } from '../offline/useServeruhrVersatz';

dayjs.extend(utc);

/** Was eine entlassene Zeile für den Rückweg an der Zeile mitbringt (LLH-2325). */
export interface RuecknahmeZeile {
  /** Ende der Rücknahmefrist (Server, UTC); fehlt ohne gemerkten Vorzustand. */
  ruecknahme_bis?: string | null;
  /** Wer entlassen hat: nur diese Person nimmt zurück (Riegel des Servers). */
  beendet_von?: number | null;
}

/** Ein Zeitpunkt des Servers („YYYY-MM-DD HH:MM:SS“, UTC) in ms; `null`, wenn unlesbar. */
function alsMs(zeitpunkt: string): number | null {
  const t = dayjs.utc(zeitpunkt);
  return t.isValid() ? t.valueOf() : null;
}

/**
 * Bis wann die angemeldete Person das Entlassen einer Zeile noch zurücknehmen kann (LLH-2325, Spec
 * `kraefte-entlassung`): `ruecknahme_bis`, wenn sie selbst entlassen hat und die Frist nach der
 * Serveruhr noch läuft, sonst `null`. Rein, für Tests und die Hook unten.
 */
export function eigeneRuecknahmeBis(
  zeile: RuecknahmeZeile,
  benutzerId: number | null,
  jetztMs: number,
): string | null {
  const bis = zeile.ruecknahme_bis;
  if (!bis || benutzerId == null || zeile.beendet_von !== benutzerId) return null;
  const bisMs = alsMs(bis);
  return bisMs != null && jetztMs <= bisMs ? bis : null;
}

/**
 * Der Rückweg an der Zeile nach dem Entlassen (LLH-2325): liefert je Zeile das Ende der Frist,
 * solange die angemeldete Person sie selbst entlassen hat, sonst `null`. Der Hinweis nach dem
 * Entlassen steht nur Sekunden; der Server nimmt zehn Minuten lang zurück und hält den Vorzustand
 * an der Zeile, also steht „Rückgängig“ so lange im Block „Entlassen“ (und bei der Person im
 * Paneel „Aus dem Einsatz“).
 *
 * Zeichnet zum nächsten Fristende neu (Serveruhr, `offline/AGENTS.md`), damit der Knopf nicht
 * länger steht, als der Server zurücknimmt.
 */
export function useEigeneRuecknahme(
  zeilen: readonly RuecknahmeZeile[],
): (zeile: RuecknahmeZeile) => string | null {
  const benutzerId = useAuthOptional()?.benutzer?.id ?? null;
  // Neuer Versatz: neu rechnen, die Frist hängt an der Serveruhr.
  const versatz = useServeruhrVersatz();
  const [, setTakt] = useState(0);
  const jetzt = serverJetztMs();
  // Das nächste Fristende unter den eigenen Zeilen, das noch aussteht.
  let naechstes: number | null = null;
  for (const z of zeilen) {
    if (eigeneRuecknahmeBis(z, benutzerId, jetzt) == null) continue;
    const ms = alsMs(z.ruecknahme_bis ?? '');
    if (ms != null && (naechstes == null || ms < naechstes)) naechstes = ms;
  }
  useEffect(() => {
    if (naechstes == null) return;
    const t = setTimeout(
      () => setTakt((n) => n + 1),
      Math.max(0, naechstes - serverJetztMs()) + 1_000,
    );
    return () => clearTimeout(t);
  }, [naechstes, versatz]);
  return (zeile) => eigeneRuecknahmeBis(zeile, benutzerId, jetzt);
}
