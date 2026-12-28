import {
  focusManager,
  onlineManager,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { fehlversuche } from '../api/frameQuery';
import { PEGEL_ABRUF_MS } from '../api/pegel';
import type { WetterAnzeige } from '../api/types';
import { cancelAbruf } from '../api/replaceDaten';
import { serverJetztMs } from '../offline/serveruhr';

/**
 * Frist des Warnstands am Server (`TTL_WARNUNGEN_S` in
 * `crates/lifeline-fachmodule/src/wetter/abruf.rs`). Ist der Stand älter, antwortet der Server mit
 * ihm und holt dahinter einen neuen.
 */
export const WARNSTAND_FRIST_MS = 5 * 60_000;

/**
 * Einmalige Nachfrage des Unwetterhinweises (LLH-2683): Nach einem alten Warnstand hat der Server
 * den neuen meist nach wenigen Sekunden, nach `ausfall` ist sein eigener Abruf womöglich gerade
 * fertig geworden (ein zweiter Leser bekommt `ausfall`, solange der erste bis zu 8 s auf die Quelle
 * wartet).
 */
export const UNWETTER_NACHFRAGE_MS = 15_000;

type Warnungen = WetterAnzeige['warnungen'];

/** Warum eine Antwort eine Nachfrage verdient, oder `null`. Rein. */
export function nachfrageGrund(
  teil: Warnungen | undefined,
  jetztMs: number,
): 'alt' | 'ausfall' | null {
  if (!teil) return null;
  if (teil.zustand === 'ausfall') return 'ausfall';
  if (teil.zustand !== 'ok' || !teil.abgerufen_at) return null;
  return jetztMs - Date.parse(teil.abgerufen_at) > WARNSTAND_FRIST_MS ? 'alt' : null;
}

/** Was je Datenstand entschieden wurde: der Grund und ob kurz nachgefragt wird. */
export interface NachfrageVermerk {
  bei: number;
  grund: 'alt' | 'ausfall' | null;
  isKurz: boolean;
}

/**
 * Nächster Abstand des Unwetterhinweises als reine Funktion (Muster `naechsterPegelAbruf`).
 *
 * Kurz genau für den Datenstand, an dem ein Grund ZUERST auftaucht; ein späterer Stand mit demselben
 * Grund fällt auf den Takt zurück, keine Schleife. Die Entscheidung gilt je Datenstand, denn TanStack
 * wertet `refetchInterval` bei jeder Zustandsänderung aus, und die Uhr liefe dazwischen weiter.
 * Scheiterte seither ein Abruf, gilt der Takt: Ohne Leitung wird nicht alle 15 s gefragt.
 */
export function naechsterUnwetterAbruf(
  teil: Warnungen | undefined,
  datenstand: number,
  fehlgeschlagen: boolean,
  vermerk: NachfrageVermerk | undefined,
  jetztMs: number,
): { ms: number; vermerk: NachfrageVermerk } {
  const aktuell =
    vermerk && vermerk.bei === datenstand
      ? vermerk
      : (() => {
          const grund = nachfrageGrund(teil, jetztMs);
          return { bei: datenstand, grund, isKurz: grund != null && grund !== vermerk?.grund };
        })();
  return {
    ms: aktuell.isKurz && !fehlgeschlagen ? UNWETTER_NACHFRAGE_MS : PEGEL_ABRUF_MS,
    vermerk: aktuell,
  };
}

/** Vermerk je Cache-Eintrag: Seite und Rahmen teilen ihn, ein neuer Leser fragt nicht erneut. */
const vermerke = new WeakMap<object, NachfrageVermerk>();

/** `refetchInterval` des Unwetterhinweises. */
export function unwetterTakt(query: Query<WetterAnzeige, Error, WetterAnzeige, QueryKey>): number {
  const { ms, vermerk } = naechsterUnwetterAbruf(
    query.state.data?.warnungen,
    query.state.dataUpdatedAt,
    fehlversuche(query as Query) > 0,
    vermerke.get(query),
    serverJetztMs(),
  );
  vermerke.set(query, vermerk);
  return ms;
}

/**
 * Lässt den Takt im verdeckten Tab nicht an einem angehaltenen Abruf hängen (LLH-2683).
 *
 * Scheitert ein Abruf an der Leitung, plant TanStack einen Wiederholversuch und hält ihn an, solange der
 * Tab verdeckt ist. Der Takt bekäme diesen angehaltenen Abruf zurück und fragte nie mehr, bis jemand
 * den Tab zeigt. Hier wird er abgebrochen (der Stand von vorher bleibt); der nächste Takt fragt neu.
 * Verdeckt also ein Abruf je Takt, ohne Wiederholung.
 *
 * Ohne Netz am Gerät bleibt das Anhalten: Kommt das Netz zurück, setzt TanStack sofort fort. Kommt es
 * zurück, während der Tab verdeckt bleibt, bleibt der Abruf wegen des Tabs stehen; dann bricht ihn der
 * Wächter beim Wechsel ab. Rückgabe: Abmelden.
 */
export function laesstVerdecktNichtHaengen(
  qc: QueryClient,
  query: () => Query | undefined,
): () => void {
  let geplant = false;
  const pruefe = () => {
    const q = query();
    if (
      geplant ||
      !q ||
      q.state.fetchStatus !== 'paused' ||
      focusManager.isFocused() ||
      !onlineManager.isOnline()
    )
      return;
    // Nicht mitten in der Benachrichtigung des Caches abbrechen.
    geplant = true;
    queueMicrotask(() => {
      geplant = false;
      const jetzt = query();
      if (jetzt?.state.fetchStatus === 'paused' && !focusManager.isFocused()) cancelAbruf(jetzt);
    });
  };
  const abmelden = [
    qc.getQueryCache().subscribe((ereignis) => {
      if (ereignis.type === 'updated' && ereignis.query === query()) pruefe();
    }),
    onlineManager.subscribe(pruefe),
    focusManager.subscribe(pruefe),
  ];
  pruefe();
  return () => abmelden.forEach((weg) => weg());
}
