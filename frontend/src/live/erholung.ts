import type { Query, QueryClient } from '@tanstack/react-query';
import { istKeyDesEinsatzes } from '../api/queryKeys';
import { istVerbindungsfehler } from '../offline/verbindung';

/** Sammelfenster: Ein Beleg kommt selten allein, geladen wird einmal für alle. */
export const ERHOLUNG_FENSTER_MS = 1000;

/**
 * Abstand nach dem ersten, zweiten und jedem weiteren vergeblichen Nachladen derselben Abfrage. Ein
 * Pfad, den das Gateway dauerhaft ablehnt, kostet so höchstens einen Abruf je Minute.
 */
export const ERHOLUNG_ABSTAND_MS = [15_000, 30_000, 60_000];

/** Mindestabstand nach einer Rückkehr: hält einen flatternden Strom vom Takt der Abrufe fern. */
export const ERHOLUNG_MINDESTABSTAND_MS = 5000;

export interface Erholung {
  /** Der Strom ist (wieder) offen: eine Rückkehr, die langen Abstände gelten nicht mehr. */
  geoeffnet(): void;
  /** Irgendein Ereignis des Stroms, auch der Herzschlag: Der Server antwortet. */
  belegt(): void;
  raeumen(): void;
}

/**
 * Lädt die Abfragen eines Einsatzes nach, die an der Verbindung scheiterten, sobald der Server
 * wieder antwortet (`offline/AGENTS.md`, „Erholung nach einem Verbindungsfehler“). Kein
 * Live-Ereignis trifft sie sonst: Die Nachlieferung des Stroms bringt nur, was sich geändert hat,
 * und der vorgehaltene Stand bliebe still alt.
 *
 * Kein Abrufsturm und keine Schleife:
 * - Auslöser ist nur ein BELEG, dass der Server antwortet: `open`, ein Ereignis des Stroms, ein
 *   gelungener Abruf. Ein Scheitern löst nie etwas aus, einen eigenen Takt gibt es nicht.
 * - Je Fenster höchstens ein Durchlauf, und nur für die gescheiterten, beobachteten Abfragen.
 * - Jeder vergebliche Versuch, auch einer von anderer Seite (Abruftakt, Vollabgleich), schiebt den
 *   nächsten hinaus.
 * - 403, 404, 500 und die eigene 503 sind Antworten: nie dabei (`istVerbindungsfehler`).
 * - Was nur die Person auslöst (`meta.manualOnly`), nie: Der Abruf schriebe einen Eintrag ins
 *   Zugriffsprotokoll, den niemand veranlasst hat, oder tauschte einen Druckbeleg aus.
 * - Ein verdeckter Tab lädt nicht; beim Zurückwechseln holt der `focusManager` die Abfragen nach.
 */
export function starteErholung(qc: QueryClient, einsatzId: number): Erholung {
  /** Am Verbindungsfehler gescheiterte Abfragen je Hash. */
  const gescheitert = new Map<string, { versuche: number; letzter: number; ab: number }>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const isGescheitert = (q: Query) =>
    istKeyDesEinsatzes(q.queryKey, einsatzId) &&
    q.state.status === 'error' &&
    !q.meta?.manualOnly &&
    istVerbindungsfehler(q.state.error);
  const merken = (hash: string) => {
    if (!gescheitert.has(hash)) gescheitert.set(hash, { versuche: 0, letzter: -Infinity, ab: 0 });
  };

  const nachladen = () => {
    timer = null;
    if (document.visibilityState === 'hidden') return;
    const jetzt = performance.now();
    void qc.refetchQueries(
      {
        type: 'active',
        fetchStatus: 'idle',
        predicate: (q) => {
          const stand = gescheitert.get(q.queryHash);
          return stand !== undefined && stand.ab <= jetzt && isGescheitert(q);
        },
      },
      { cancelRefetch: false },
    );
  };
  const belegt = () => {
    if (gescheitert.size > 0) timer ??= setTimeout(nachladen, ERHOLUNG_FENSTER_MS);
  };
  const geoeffnet = () => {
    for (const stand of gescheitert.values()) {
      stand.ab = Math.min(stand.ab, stand.letzter + ERHOLUNG_MINDESTABSTAND_MS);
    }
    belegt();
  };

  qc.getQueryCache()
    .findAll({ predicate: isGescheitert })
    .forEach((q) => merken(q.queryHash));
  const abmelden = qc.getQueryCache().subscribe((ereignis) => {
    const { query } = ereignis;
    if (ereignis.type === 'removed') {
      gescheitert.delete(query.queryHash);
      return;
    }
    if (ereignis.type !== 'updated') return;
    const { action } = ereignis;
    if (action.type === 'error') {
      if (isGescheitert(query)) merken(query.queryHash);
      else gescheitert.delete(query.queryHash);
    } else if (action.type === 'fetch') {
      const stand = gescheitert.get(query.queryHash);
      if (!stand) return;
      stand.letzter = performance.now();
      stand.ab =
        stand.letzter +
        ERHOLUNG_ABSTAND_MS[Math.min(stand.versuche, ERHOLUNG_ABSTAND_MS.length - 1)];
      stand.versuche += 1;
    } else if (action.type === 'success') {
      const warGescheitert = gescheitert.delete(query.queryHash);
      // Ein von Hand gesetzter Stand belegt keine Antwort des Servers.
      if (action.manual) return;
      if (warGescheitert) geoeffnet();
      else belegt();
    }
  });

  return {
    geoeffnet,
    belegt,
    raeumen() {
      abmelden();
      if (timer) clearTimeout(timer);
      timer = null;
      gescheitert.clear();
    },
  };
}
