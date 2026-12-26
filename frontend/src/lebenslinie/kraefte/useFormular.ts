import { useEffect, useRef } from 'react';
import { useAblehnungen } from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';

/** So lange braucht jemand mindestens, um eine Ablehnung im Formular zu lesen. */
const LESEZEIT_MS = 1000;

/**
 * Was die Formulare im Seitenplatz teilen: wohin der Fokus geht, und wo eine Ablehnung steht. `flaeche`
 * umschließt ihre Felder.
 */
export function useFormular({
  ziel,
  hasFehler,
  isTippbereit = false,
}: {
  /** Die Adresse, unter der das Formular mit seinem Entwurf wieder aufgeht. */
  ziel: string;
  /** Steht an einem Feld ein Fehler der Prüfung? Dann geht der Fokus dorthin. */
  hasFehler: boolean;
  /**
   * Mit der Maus steht der Fokus gleich im ersten Textfeld. Mit Finger und Handschuh nicht: Die
   * Bildschirmtastatur verdeckte, was sich ohne Tippen wählen lässt.
   */
  isTippbereit?: boolean;
}) {
  const flaeche = useRef<HTMLDivElement>(null);
  const { melde, raeume } = useAblehnungen();
  const { hand } = useUmstaende();
  const isOffen = useRef(false);
  /** Kam im offenen Formular an und steht dort. */
  const letzte = useRef<{ text: string; um: number } | null>(null);

  const isTippenZuerst = isTippbereit && hand === 'maus';
  useEffect(() => {
    isOffen.current = true;
    raeume(ziel);
    // Nach der `Akte`, die den Fokus beim Öffnen selbst nimmt. Hat sie ihn nicht, steht etwas vor ihr.
    if (isTippenZuerst && document.activeElement?.matches('.ll-akte'))
      flaeche.current?.querySelector('textarea')?.focus({ preventScroll: true });
    return () => {
      isOffen.current = false;
      // Kam sie im selben Augenblick, in dem jemand schloss, hat sie niemand gelesen.
      if (letzte.current && performance.now() - letzte.current.um < LESEZEIT_MS)
        melde({ text: letzte.current.text, ziel });
      letzte.current = null;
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
    /** Wer die Akte geschlossen hat, sähe die Ablehnung in ihr nicht: Sie steht dann im Rahmen. */
    meldeAblehnung: (text: string) => {
      if (isOffen.current) letzte.current = { text, um: performance.now() };
      else melde({ text, ziel });
    },
  };
}
