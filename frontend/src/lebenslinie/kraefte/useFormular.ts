import { useEffect, useRef } from 'react';
import { useQuittung } from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';

/**
 * Was die Formulare im Seitenplatz teilen: wohin der Fokus geht, und wo eine Ablehnung steht. `flaeche`
 * umschließt ihre Felder.
 */
export function useFormular({
  hasFehler,
  isTippbereit = false,
}: {
  /** Steht an einem Feld ein Fehler der Prüfung? Dann geht der Fokus dorthin. */
  hasFehler: boolean;
  /**
   * Mit der Maus steht der Fokus gleich im ersten Textfeld. Mit Finger und Handschuh nicht: Die
   * Bildschirmtastatur verdeckte, was sich ohne Tippen wählen lässt.
   */
  isTippbereit?: boolean;
}) {
  const flaeche = useRef<HTMLDivElement>(null);
  const melde = useQuittung();
  const { hand } = useUmstaende();
  const isOffen = useRef(false);

  const isTippenZuerst = isTippbereit && hand === 'maus';
  useEffect(() => {
    isOffen.current = true;
    // Nach der `Akte`, die den Fokus beim Öffnen selbst nimmt. Hat sie ihn nicht, steht etwas vor ihr.
    if (isTippenZuerst && document.activeElement?.matches('.ll-akte'))
      flaeche.current?.querySelector('textarea')?.focus({ preventScroll: true });
    return () => {
      isOffen.current = false;
    };
    // Nur beim Öffnen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (hasFehler)
      flaeche.current
        ?.querySelector<HTMLElement>('[aria-invalid]')
        ?.focus({ preventScroll: false });
  }, [hasFehler]);

  return {
    flaeche,
    /** Wer die Akte geschlossen hat, sähe die Ablehnung in ihr nicht. */
    meldeAblehnung: (text: string) => {
      if (!isOffen.current) melde({ text });
    },
  };
}
