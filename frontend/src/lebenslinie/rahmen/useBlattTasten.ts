import { useEffect, useEffectEvent, type RefObject } from 'react';

/**
 * Esc und Tab eines offenen Blatts, das über der Seite liegt, zusammen mit dem Knopf, der es
 * geöffnet hat. Esc im Blatt selbst ist Sache der `Akte`, ein Druck daneben die von `useDaneben`.
 *
 * - Esc am Knopf schließt.
 * - Tab führt vom Knopf ins Blatt und Umschalt+Tab von dessen Anfang zurück, auch wenn im Kopf
 *   dazwischen noch anderes steht.
 * - Führt Tab aus Knopf und Blatt hinaus, schließt es: Es verdeckte sonst, was den Fokus hat. Der
 *   Fokus bleibt, wo er ist. Geht er ohne Tab weg oder läuft er in einem Fenster darüber, bleibt das
 *   Blatt offen. Mit `isUeberInhalt = false` steht es neben dem Inhalt, verdeckt nichts und bleibt.
 */
export function useBlattTasten(
  blatt: RefObject<HTMLElement | null>,
  knopf: RefObject<HTMLElement | null>,
  onSchliessen: () => void,
  isUeberInhalt = true,
): void {
  const isKnopf = (ziel: Node) => knopf.current?.contains(ziel) ?? false;
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.isComposing || !isKnopf(e.target as Node)) return;
    e.preventDefault();
    onSchliessen();
  });
  const tab = useEffectEvent((e: KeyboardEvent) => {
    const ziel = e.target as Node;
    const erstes = blatt.current?.querySelector<HTMLElement>('a[href], button, input');
    const isAnfang = ziel === erstes || (blatt.current?.contains(ziel) && ziel.contains(erstes!));
    const next = e.shiftKey ? isAnfang && knopf.current : isKnopf(ziel) && erstes;
    if (!next) return;
    e.preventDefault();
    next.focus({ preventScroll: true });
  });
  const isInnen = (ziel: Node) => isKnopf(ziel) || (blatt.current?.contains(ziel) ?? false);
  const arrive = useEffectEvent((ziel: Node, von: Node | null) => {
    if (isUeberInhalt && von && isInnen(von) && !isInnen(ziel)) onSchliessen();
  });

  useEffect(() => {
    /** Der nächste Fokus kommt von Tab. */
    let isTab = false;
    const handleKeyDown = (e: KeyboardEvent) => {
      isTab = e.key === 'Tab';
      if (e.key === 'Escape') escape(e);
      if (isTab && !e.altKey && !e.ctrlKey && !e.metaKey) tab(e);
    };
    const handleFocusIn = (e: FocusEvent) => {
      if (isTab) arrive(e.target as Node, e.relatedTarget as Node | null);
      isTab = false;
    };
    const handlePointerDown = () => {
      isTab = false;
    };
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, []);
}
