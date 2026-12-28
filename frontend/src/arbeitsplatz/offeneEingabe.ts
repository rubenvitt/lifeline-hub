import { useEffect, useId } from 'react';

/**
 * Steht in diesem Fenster eine ungespeicherte Eingabe mit Verlassen-Rückfrage offen (LLH-2727)?
 *
 * Ein Fenster folgt dem Einsatzwechsel eines anderen erst, wenn hier nichts mehr offen ist
 * (Ruben 28.12.2026): sonst stünde die Rückfrage „Bleiben/Verwerfen“ auf einem Schirm, auf den
 * gerade niemand schaut. Angemeldet wird an der einen Stelle, die Pfadwechsel anhält
 * (`components/VerlassenRueckfrage.tsx`, auch für Entwürfe).
 */

const offen = new Set<string>();
const hoerer = new Set<() => void>();

function melde(): void {
  for (const h of [...hoerer]) h();
}

/** Ob gerade eine Eingabe offen ist. */
export function istEingabeOffen(): boolean {
  return offen.size > 0;
}

/** Hört auf Änderungen; liefert die Abbestellung. */
export function abonniereOffeneEingabe(beiAenderung: () => void): () => void {
  hoerer.add(beiAenderung);
  return () => hoerer.delete(beiAenderung);
}

/** Meldet eine offene Eingabe an, solange `aktiv` gilt und das Bauteil steht. */
export function useOffeneEingabeMelden(aktiv: boolean): void {
  const schluessel = useId();
  useEffect(() => {
    if (!aktiv) return;
    offen.add(schluessel);
    melde();
    return () => {
      offen.delete(schluessel);
      melde();
    };
  }, [aktiv, schluessel]);
}
