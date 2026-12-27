import { ApiError } from '../../api/client';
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
