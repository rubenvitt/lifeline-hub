import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { serverJetzt } from '../../offline/serveruhr';

/** Wann etwas am Server gesetzt ist und von wem. Ohne `von` nennt er es dafür nicht. */
export interface Gesetzt {
  at: string | null | undefined;
  von?: number | null;
}

/** `serverJetzt` lässt Abweichungen bis 5 s stehen, und der Server schneidet auf die Sekunde ab. */
const UHR_SPIEL_S = 10;

/** Vor dem Schritt: Was danach gesetzt ist, entstand frühestens jetzt. */
export const merkeBeginn = (): string =>
  alsBackendZeit(serverJetzt().subtract(UHR_SPIEL_S, 'second'));

/**
 * Hat der eigene Schritt es gesetzt? Der Server sagt auch Ja, wenn es schon jemand anders getan hat, und
 * lässt dann stehen, was da steht. Nennt er die Person nicht, entscheidet allein die Zeit.
 */
export const isEbenVon = (
  { at, von }: Gesetzt,
  person: number | undefined,
  beginn: string,
): boolean => !!at && at >= beginn && (von === undefined || von === person);

/** Steht noch dasselbe da und nicht, was jemand nach einem Zurücknehmen neu gesetzt hat? */
export const isNochGesetzt = (jetzt: Gesetzt, davor: Gesetzt): boolean =>
  !!jetzt.at && jetzt.at === davor.at && jetzt.von === davor.von;
