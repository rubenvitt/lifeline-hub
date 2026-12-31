import { ApiError, AusgangUnbekannt, fehlerText } from '../../api/client';
import { istVerbindungsfehler } from '../../offline/verbindung';

/** Auf ein Schreiben kam keine Antwort: Ob es geschah, weiß nur der Server. */
export class OhneAntwort extends ApiError {
  constructor() {
    super(0, 'Keine Antwort');
    this.name = 'OhneAntwort';
  }
}

/** Macht aus einem Leitungsfehler {@link OhneAntwort}; eine Ablehnung des Servers bleibt, was sie ist. */
export const toOhneAntwort = (e: unknown): unknown =>
  istVerbindungsfehler(e) ? new OhneAntwort() : e;

/**
 * Hat der Server entschieden, dass es nicht geschah? Mit derselben `client_id` sucht er zuerst, ob es
 * schon gebucht ist: Lehnt er danach ab, war es auch der Versuch davor nicht.
 */
export const isAbgelehnt = (e: unknown): boolean =>
  e instanceof ApiError && (e.status === 409 || e.status === 422);

/** Warum ein Zurücknehmen nicht als gelungen dasteht. Ohne Antwort sagt niemand, dass es scheiterte. */
export const ruecknahmeFehler = (e: unknown): string =>
  `${e instanceof OhneAntwort ? 'Ungewiss, ob zurückgenommen' : 'Nicht zurückgenommen'}: ${fehlerText(e)}`;

/**
 * Ging ein Schreiben hinaus, ohne dass eine Antwort kam? Dann weiß nur der Server, ob es geschah:
 * {@link AusgangUnbekannt} vom Client, {@link OhneAntwort} von einem Rückweg.
 */
export const isUngewiss = (e: unknown): boolean =>
  e instanceof AusgangUnbekannt || e instanceof OhneAntwort;

/** „Nicht eingetragen“: Der ganze Satz behauptet, es sei nicht geschehen. */
const BEGINN_NICHT = /^nicht\s/i;
/** „RK 1 nicht zugeordnet“: Nur das Ende ab dem letzten „nicht“ behauptet es, davor steht der Gegenstand. */
const ENDE_NICHT = /\s+nicht(?:\s+(?!nicht\s)\S+)+$/i;

/**
 * Warum ein Schreiben nicht als gelungen dasteht: „RK 1 nicht zugeordnet: Einsatz ist beendet“. Ohne
 * Antwort sagt niemand, dass es scheiterte, „nicht zugeordnet: Keine Antwort — … unklar“ widerspräche
 * sich: Dann bleibt der Gegenstand vor dem Grund („RK 1: Keine Antwort — …“), sonst nur der Grund
 * (LLH-2740). `grund` steht für einen Text, den der Aufrufer schon hat.
 */
export const scheiterText = (scheitert: string, e: unknown, grund = fehlerText(e)): string => {
  if (!isUngewiss(e)) return `${scheitert}: ${grund}`;
  if (BEGINN_NICHT.test(scheitert)) return grund;
  const gegenstand = scheitert.replace(ENDE_NICHT, '').trim();
  return gegenstand && gegenstand !== scheitert ? `${gegenstand}: ${grund}` : grund;
};
