/**
 * Was ein Tab über Benachrichtigungen weiß, modulweit statt je Zentrale: beim Wechsel zwischen
 * Org-Layout und Einsatz, zwischen zwei Einsätzen und bei einem Replay des Stroms bleibt so jede
 * Benachrichtigung eine. Ohne Abhängigkeiten, damit `test/setup.ts` es zurücksetzen kann, ohne
 * Module zu laden, die Tests mocken.
 */

/** Quittiert in diesem Tab (selbst oder über das Quittier-Ereignis): erscheint nicht wieder. */
export const quittiert = new Set<number>();
/**
 * Quittungen, die der Server kennt (Quittier-Ereignis oder beantworteter Aufruf). Nur eine solche
 * Benachrichtigung kann wieder rufen (LLH-2661): meldet der Server sie danach offen, ist die
 * Übernahme ihres Alarms ohne Handlung abgelaufen. Eine nur hier gemerkte oder ohne Netz
 * vorgemerkte Quittung ist dort noch offen und bleibt quittiert.
 */
const vomServerQuittiert = new Set<number>();
/** Text wird gerade geholt: ein zweites Ereignis derselben ID wartet nicht noch einmal. */
export const inArbeit = new Set<number>();
/** Schon einmal gezeigt: kommt sie nach einem Layoutwechsel wieder, dann ohne Ton. */
export const gezeigt = new Set<number>();

/** Der Server kennt die Quittung. */
export function merkeServerQuittiert(id: number): void {
  quittiert.add(id);
  vomServerQuittiert.add(id);
}

/** Quittiert, und der Server weiß es: nur dann heißt „offen“ vom Server „ruft wieder“. */
export function kannWiederRufen(id: number): boolean {
  return quittiert.has(id) && vomServerQuittiert.has(id);
}

/** Ein Alarm ruft wieder: er zählt in diesem Tab als neu, mit Ton. */
export function vergissQuittiert(id: number): void {
  quittiert.delete(id);
  vomServerQuittiert.delete(id);
  gezeigt.delete(id);
}

/**
 * Der jüngste Ruf je Alarm (`gerufen_at`, LLH-2661), den dieser Tab kennt; ohne Eintrag blieb es
 * beim ersten.
 */
const letzterRuf = new Map<number, string>();

/** Merkt sich den Ruf eines Ereignisses oder einer Zeile; ein älterer ändert nichts. */
export function merkeRuf(id: number, gerufenAt: string | null | undefined): void {
  if (gerufenAt && gerufenAt > (letzterRuf.get(id) ?? '')) letzterRuf.set(id, gerufenAt);
}

/** Was der Verlauf „Eingänge“ zu einer Benachrichtigung zeigt (LLH-1737). */
export type VerlaufInhalt = { titel: string; detail?: string | null };
/**
 * Inhalt je Benachrichtigung für den Verlauf (`EingaengeKnopf.tsx`): ein erneutes Öffnen holt ihn
 * nicht noch einmal. `null`: geholt, aber ohne Inhalt.
 */
export const verlaufInhalt = new Map<number, VerlaufInhalt | null>();

/**
 * Speicherort der ausgeblendeten Benachrichtigungen (`GERAETESPEICHER`, `jeder-ausgang`). Je Tab
 * und bis der Tab schließt: `sessionStorage` überlebt das Neuladen, nicht den nächsten Tab.
 */
export const AUSGEBLENDET_SCHLUESSEL = 'lfh:alarm:ausgeblendet';

/** Je Kennung der Ruf, dem das Ausblenden galt; leer: der erste. */
type Ausgeblendet = Map<number, string>;

/** Im Speicher steht je Eintrag die Kennung allein oder, nach einem Wiederruf, mit ihm. */
function eintragLesen(wert: unknown): [number, string][] {
  const [id, ruf] = Array.isArray(wert) ? (wert as unknown[]) : [wert, ''];
  return Number.isInteger(id) && typeof ruf === 'string' ? [[id as number, ruf]] : [];
}

function ausgeblendetLesen(): Ausgeblendet {
  try {
    const roh = globalThis.sessionStorage?.getItem(AUSGEBLENDET_SCHLUESSEL);
    if (!roh) return new Map();
    const werte: unknown = JSON.parse(roh);
    return new Map(Array.isArray(werte) ? werte.flatMap(eintragLesen) : []);
  } catch {
    // Kein Speicher oder kaputter Wert: dann ist nichts ausgeblendet.
    return new Map();
  }
}

/**
 * Mit ✕ weggeräumt, ohne zu quittieren (LLH-1736, Spec `benachrichtigungen`, „Ausblenden quittiert
 * nicht“, design.md D4): erscheint in diesem Tab nicht wieder, auch nicht beim Nachreichen oder
 * nach dem Neuladen. Andere Tabs und Geräte zeigen sie weiter; der Verlauf nennt sie unter „Neu“.
 * Es gilt dem Ruf, der dastand: ruft der Alarm danach wieder, erscheint er
 * ({@link ruftNachAusblenden}).
 */
const ausgeblendet = ausgeblendetLesen();

function ausgeblendetSchreiben(): void {
  try {
    if (ausgeblendet.size === 0) globalThis.sessionStorage?.removeItem(AUSGEBLENDET_SCHLUESSEL);
    else
      globalThis.sessionStorage?.setItem(
        AUSGEBLENDET_SCHLUESSEL,
        JSON.stringify([...ausgeblendet].map(([id, ruf]) => (ruf ? [id, ruf] : id))),
      );
  } catch {
    /* sessionStorage nicht verfügbar — dann gilt es bis zum Neuladen */
  }
}

/** Blendet eine Benachrichtigung in diesem Tab aus. Erst merken, dann schreiben. */
export function blendeAus(id: number): void {
  if (ausgeblendet.has(id)) return;
  ausgeblendet.set(id, letzterRuf.get(id) ?? '');
  ausgeblendetSchreiben();
}

export function istAusgeblendet(id: number): boolean {
  return ausgeblendet.has(id);
}

/**
 * Hat der ausgeblendete Alarm danach noch einmal gerufen? Ein nachgespieltes Ereignis und das
 * Nachreichen desselben Rufs nicht.
 */
export function ruftNachAusblenden(id: number, gerufenAt: string | null | undefined): boolean {
  const ruf = ausgeblendet.get(id);
  return ruf != null && !!gerufenAt && gerufenAt > ruf;
}

/** Quittiert oder neu gerufen: das Merken ist erledigt. */
export function vergissAusgeblendet(id: number): void {
  if (!ausgeblendet.delete(id)) return;
  ausgeblendetSchreiben();
}

/** Ausgang (`offline/geraetRaeumung.ts`): der nächste Benutzer im Tab beginnt ohne. */
export function ausgeblendetRaeumen(): void {
  ausgeblendet.clear();
  letzterRuf.clear();
  try {
    globalThis.sessionStorage?.removeItem(AUSGEBLENDET_SCHLUESSEL);
  } catch {
    /* sessionStorage nicht verfügbar — dann liegt dort auch nichts */
  }
}

export function benachrichtigungenZuruecksetzenFuerTests(): void {
  quittiert.clear();
  vomServerQuittiert.clear();
  inArbeit.clear();
  gezeigt.clear();
  verlaufInhalt.clear();
  ausgeblendetRaeumen();
}
