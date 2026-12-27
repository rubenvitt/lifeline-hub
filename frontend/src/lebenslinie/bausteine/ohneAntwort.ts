import { ApiError, fehlerText } from '../../api/client';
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
