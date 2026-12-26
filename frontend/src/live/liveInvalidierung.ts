import { hashKey, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { EINSATZ_KEYS } from '../api/queryKeys';
import { cancelAbruf } from '../api/replaceDaten';

/**
 * Sammelfenster der Live-Invalidierung (LFH-922, design.md D1): fest ab dem ersten Vormerken,
 * nicht nachlaufend, damit ein Dauerstrom (Sammelerfassung) die Anzeige höchstens so lange
 * aufhält.
 */
export const LIVE_SAMMELFENSTER_MS = 300;

/**
 * Eigenes Sammelfenster der Modulzähler (LFH-935, Spec `modul-zaehler`): der Zähler hängt an
 * zwölf Live-Ereignissen und wird in jedem Einsatz-Tab gehalten. Ein Burst kostet so je Tab
 * einen Zählerabruf; die Zahl folgt der Liste höchstens 1 s später.
 */
export const ZAEHLER_SAMMELFENSTER_MS = 1000;

/**
 * Fächer, aus denen der Browser selbst einen Ruf erkennt: Ein Unwetter sieht nur, wer nach dem Wetter
 * fragt (`wetter/useUnwetterHinweis.ts`). Alles andere im Einsatzrahmen meldet der Server, auch einem
 * verdeckten Tab. Nicht hier steht das Tablet des Bereitstellungsraums: Es leitet seinen Ton aus der
 * Liste der Abrufe ab (`geraet/abrufHinweis.ts`) und holt ihn verdeckt erst beim Zeigen nach.
 */
const RUFQUELLEN: ReadonlySet<unknown> = new Set([EINSATZ_KEYS.wetter]);
export const isRufquelle = (queryKey: QueryKey) => RUFQUELLEN.has(queryKey[0]);

/** Fragt jemand auch im verdeckten Tab im Takt? Beim Wetter heißt das: Der Unwetterhinweis ist an. */
const isImHintergrund = (query: Query) =>
  query.observers.some(
    ({ options }) => options.refetchIntervalInBackground && options.enabled !== false,
  );

export interface LiveSammler {
  /**
   * Merkt einen Query-Key für den Abgleich am Ende des laufenden Fensters vor. `beforeAbgleich` läuft
   * davor: Wer einen alten Abruf stehen ließ, bricht ihn dort ab, sonst wartete der Abgleich auf ihn.
   */
  vormerken(queryKey: QueryKey, beforeAbgleich?: () => void): void;
  /**
   * Effekt-Cleanup: beendet das Fenster und markiert Vorgemerktes nur als veraltet, ohne
   * abzurufen. Wer binnen `staleTime` zurückkehrt, sieht so keinen alten Stand als frisch.
   */
  raeumen(): void;
}

/**
 * Gebündelte Invalidierung für EINE Live-Verbindung (LFH-922), Fenster `fensterMs` (Vorgabe
 * `LIVE_SAMMELFENSTER_MS`; die Modulzähler laufen über einen zweiten Sammler mit
 * `ZAEHLER_SAMMELFENSTER_MS`, LFH-935). Live-Ereignisse invalidieren nur
 * hierüber (`frontend/AGENTS.md`, „Query-Key-Registry“); Seiteneffekte wie Ton und Toast laufen
 * daneben sofort.
 *
 * - Je Key genau ein `invalidateQueries` je Fenster, gleiche Keys über `hashKey` erkannt. Ein Key, den
 *   ein kürzerer deckt (`['etb', 7, 'timeline']` neben `['etb', 7]`), geht mit ihm auf: Sonst träfe
 *   der zweite den Abruf des ersten an und fragte im nächsten Fenster noch einmal.
 * - `cancelRefetch: false`: ein laufender Abruf bleibt stehen, statt abgebrochen und neu
 *   gestartet zu werden (der abgebrochene GET liefe sonst auf Leitung und Server zu Ende).
 * - Läuft für einen Key am Ende des Fensters schon ein Abruf, wandert er ins nächste Fenster:
 *   der laufende Abruf kann vor der gemeldeten Änderung gelesen haben, und sein Erfolg nähme die
 *   Markierung wieder weg. So folgt ihm genau ein Abruf, abgebrochen wird nichts.
 * - Ein verdeckter Tab markiert nur (`refetchType: 'none'`); beim Zurückwechseln holt der
 *   `focusManager` jede veraltete aktive Abfrage einmal nach. Gelesen wird am Ende des Fensters.
 *   Ausgenommen ist, woraus nur der Browser einen Ruf erkennt (`isRufquelle`): Das fragt er auch
 *   verdeckt und wartet dabei auf keinen laufenden Abruf, der neue löst ihn ab. Einen angehaltenen
 *   setzt TanStack Query sonst erst beim Zeigen fort.
 */
export function erzeugeLiveSammler(
  qc: QueryClient,
  fensterMs: number = LIVE_SAMMELFENSTER_MS,
): LiveSammler {
  const vorgemerkt = new Map<string, QueryKey>();
  let davor: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const isGedeckt = (key: QueryKey) =>
    key.some((_, n) => n > 0 && vorgemerkt.has(hashKey(key.slice(0, n))));

  const markieren = (queryKey: QueryKey, refetchType: 'active' | 'none') =>
    void qc.invalidateQueries({ queryKey, refetchType }, { cancelRefetch: false });

  /** `false`, wenn im Hintergrund niemand danach fragt. */
  const frageVerdeckt = (queryKey: QueryKey): boolean => {
    const filter = { queryKey, predicate: isImHintergrund };
    const abfragen = qc.getQueryCache().findAll(filter);
    abfragen.forEach(cancelAbruf);
    void qc.refetchQueries(filter);
    return abfragen.length > 0;
  };

  const abgleichen = () => {
    timer = null;
    davor.forEach((handlung) => handlung());
    davor = [];
    const isVerdeckt = document.visibilityState === 'hidden';
    const refetchType = isVerdeckt ? 'none' : 'active';
    const faellig = [...vorgemerkt].filter(([, queryKey]) => !isGedeckt(queryKey));
    vorgemerkt.clear();
    for (const [hash, queryKey] of faellig) {
      if (isVerdeckt && isRufquelle(queryKey) && frageVerdeckt(queryKey)) continue;
      if (qc.isFetching({ queryKey }) > 0) vorgemerkt.set(hash, queryKey);
      else markieren(queryKey, refetchType);
    }
    if (vorgemerkt.size > 0) timer = setTimeout(abgleichen, fensterMs);
  };

  return {
    vormerken(queryKey, beforeAbgleich) {
      vorgemerkt.set(hashKey(queryKey), queryKey);
      if (beforeAbgleich) davor.push(beforeAbgleich);
      timer ??= setTimeout(abgleichen, fensterMs);
    },
    raeumen() {
      if (timer) clearTimeout(timer);
      timer = null;
      davor = [];
      const offen = [...vorgemerkt.values()];
      vorgemerkt.clear();
      offen.forEach((queryKey) => markieren(queryKey, 'none'));
    },
  };
}

const einsatzSammler = new WeakMap<QueryClient, { sammler: LiveSammler; halter: number }>();

/**
 * Der eine Sammler für die Fächer des offenen Einsatzes: Live-Strom, Benachrichtigungen und die
 * Rückkehr nach einer Unterbrechung merken darin vor. Mit je eigenem Sammler fragten sie dasselbe Fach
 * nacheinander ab. Jeder Halter ruft beim Aufräumen `raeumen`; das Fenster endet erst mit dem letzten.
 */
export function acquireEinsatzSammler(qc: QueryClient): LiveSammler {
  const stand = einsatzSammler.get(qc) ?? { sammler: erzeugeLiveSammler(qc), halter: 0 };
  einsatzSammler.set(qc, stand);
  stand.halter += 1;
  let isGeraeumt = false;
  return {
    vormerken: stand.sammler.vormerken,
    raeumen() {
      if (isGeraeumt) return;
      isGeraeumt = true;
      stand.halter -= 1;
      if (stand.halter === 0) stand.sammler.raeumen();
    },
  };
}
