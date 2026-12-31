import { grenzeText, istZuLang } from '../../components/zeichenGrenze';

/** Gezählt wie am Server; gekürzt wird nie. */
export const pruefeLaenge = (text: string | null, max: number): string | undefined =>
  istZuLang(text, max) ? `Zu lang: höchstens ${grenzeText(max)} Zeichen` : undefined;
