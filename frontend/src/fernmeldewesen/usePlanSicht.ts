import { useAdressSchalter, useAdressText } from '../routing/useAdressWert';
import { ausschnittAbschnittId } from './ausschnitt';

/**
 * Sicht der Pläne des Fernmeldewesens (LLH-2603): „Nur Lücken“ und Ausschnitt sind Zustand der
 * Adresse (`frontend/AGENTS.md`, „Ansicht und Filter gehören in die Adresse“; Hooks aus
 * `routing/useAdressWert.ts`), damit Zurück und ein geteilter Link dieselbe Sicht zeigen. Die
 * Vorgaben (alles, Gesamt) stehen ohne Parameter.
 *
 * - `?luecken=1` — nur, was eine Lücke trägt (wie „Nur Lücken zeigen“ der Personen).
 * - `?ausschnitt=ab-<id>` — ein Abschnitt (`fernmeldewesen/ausschnitt.ts`). Ob es ihn gibt,
 *   prüft `bildeAusschnitt`; sonst gilt Gesamt.
 */
export const LUECKEN_PARAM = 'luecken';
export const AUSSCHNITT_PARAM = 'ausschnitt';

const gueltigerAusschnitt = (wert: string) => ausschnittAbschnittId(wert) != null;

export interface PlanSicht {
  nurLuecken: boolean;
  setNurLuecken: (an: boolean) => void;
  /** `ab-<id>` oder `null` (Gesamt). */
  ausschnitt: string | null;
  setAusschnitt: (kennung: string | null) => void;
}

export function usePlanSicht(): PlanSicht {
  const [nurLuecken, setNurLuecken] = useAdressSchalter(LUECKEN_PARAM);
  const [ausschnitt, schreibeAusschnitt] = useAdressText(AUSSCHNITT_PARAM, gueltigerAusschnitt);
  return {
    nurLuecken,
    setNurLuecken,
    ausschnitt: ausschnitt ?? null,
    setAusschnitt: (k) => schreibeAusschnitt(k ?? undefined),
  };
}
