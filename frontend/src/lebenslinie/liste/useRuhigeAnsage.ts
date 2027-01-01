import { useEffect, useRef, useState } from 'react';

/** Was in dieser Zeit noch dazukommt, sagt dieselbe Ansage mit. */
const SAMMELN_MS = 2_000;
/** Öfter fällt sie niemandem ins Wort, auch wenn es Schlag auf Schlag geht. */
const ABSTAND_MS = 30_000;

/** Was vorgelesen wird, wenn sich `text` ändert: nicht jede Änderung, sondern ab und zu der Stand. */
export function useRuhigeAnsage(text: string): string {
  const [gesagt, setGesagt] = useState('');
  const naechste = useRef(0);
  /** Wann die ausstehende Ansage kommt; weitere Änderungen schieben sie nicht hinaus. */
  const faellig = useRef<number | null>(null);
  useEffect(() => {
    if (text === gesagt) return;
    // Was vorbei ist, geht still weg: Beim Hinblättern soll keine alte Zahl zu lesen sein.
    if (text === '') {
      faellig.current = null;
      setGesagt('');
      return;
    }
    faellig.current ??= Math.max(performance.now() + SAMMELN_MS, naechste.current);
    const timer = setTimeout(() => {
      naechste.current = performance.now() + ABSTAND_MS;
      faellig.current = null;
      setGesagt(text);
    }, faellig.current - performance.now());
    return () => clearTimeout(timer);
  }, [text, gesagt]);
  return gesagt;
}
