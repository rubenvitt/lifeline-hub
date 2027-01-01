import type { AbrufZustand } from '../../api/abrufZustand';

/** Eine Frage der `Fragenleiste` mit ihrer Zahl. */
export interface Frage<K extends string> {
  key: K;
  text: string;
  zahl: number | null;
  gesperrt?: string;
  laedt?: boolean;
}

export type Gezaehlt = { zahl: number } | Exclude<AbrufZustand, 'daten'>;

/** Eine Zahl, die fehlt, obwohl ihr Abruf nicht scheiterte, gibt es nicht; dann gilt sie als ladend. */
export const toGezaehlt = (zahl: number | null, zustand: AbrufZustand): Gezaehlt =>
  zahl !== null ? { zahl } : zustand === 'daten' ? 'laden' : zustand;

/** Ist die Zahl nicht da, sagt die Frage warum, nie „0“. */
export function toFrage<K extends string>(
  { key, text }: { key: K; text: string },
  stand: Gezaehlt,
): Frage<K> {
  if (typeof stand === 'object') return { key, text, zahl: stand.zahl };
  if (stand === 'laden') return { key, text, zahl: null, laedt: true };
  return {
    key,
    text,
    zahl: null,
    gesperrt: stand === 'gesperrt' ? 'keine Freigabe' : 'nicht geladen',
  };
}
