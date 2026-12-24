import { useEffect, useEffectEvent, type RefObject } from 'react';

/**
 * Esc und Tab eines offenen Blatts, das über der Seite liegt, zusammen mit dem Knopf, der es
 * geöffnet hat. Esc im Blatt selbst ist Sache der `Akte`, ein Druck daneben die von `useDaneben`.
 *
 * - Esc am Knopf schließt.
 * - Führt Tab aus Knopf und Blatt hinaus, schließt es: Es verdeckte sonst, was den Fokus hat. Der
 *   Fokus bleibt, wo er ist. Geht er ohne Tab weg, etwa in ein Fenster, bleibt das Blatt offen.
 */
export function useBlattTasten(
  blatt: RefObject<HTMLElement | null>,
  knopf: RefObject<HTMLElement | null>,
  onSchliessen: () => void,
): void {
  const isKnopf = (ziel: Node) => knopf.current?.contains(ziel) ?? false;
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.isComposing || !isKnopf(e.target as Node)) return;
    e.preventDefault();
    onSchliessen();
  });
  const arrive = useEffectEvent((ziel: Node) => {
    if (!isKnopf(ziel) && !blatt.current?.contains(ziel)) onSchliessen();
  });

  useEffect(() => {
    /** Der nächste Fokus kommt von Tab. */
    let isTab = false;
    const handleKeyDown = (e: KeyboardEvent) => {
      isTab = e.key === 'Tab';
      if (e.key === 'Escape') escape(e);
    };
    const handleFocusIn = (e: FocusEvent) => {
      if (isTab) arrive(e.target as Node);
      isTab = false;
    };
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, []);
}
