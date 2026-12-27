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

/** Warum ein Zurücknehmen nicht als gelungen dasteht. Ohne Antwort sagt niemand, dass es scheiterte. */
export const ruecknahmeFehler = (e: unknown): string =>
  `${e instanceof OhneAntwort ? 'Ungewiss, ob zurückgenommen' : 'Nicht zurückgenommen'}: ${fehlerText(e)}`;
