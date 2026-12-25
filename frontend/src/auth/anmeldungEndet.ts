/**
 * Vorwarnung vor der Höchstdauer der Anmeldung (LLH-2322,
 * `docs/superpowers/specs/2026-12-07-bcdpthse-anmeldung-gleitet-design.md`, D7).
 *
 * Eine Personensitzung gleitet mit der Benutzung, endet aber spätestens zur Höchstdauer, die
 * `/me` als `sitzung_endet_spaetestens` nennt. Ab 24 h vorher steht ein ruhiger Hinweis im Kopf,
 * ab 1 h ein deutlicher; beide führen zu „Erneuern“ (`SitzungErneuernDialog`). Die Stufe wird aus
 * der Uhr gerechnet (Serveruhr über `useMinutenTakt`), nie hochgezählt: ein verdeckter Tab drosselt
 * Timer.
 */

/** Ab dieser Restzeit: ruhiger Hinweis im Kopf. */
export const BALD_MS = 24 * 3_600_000;
/** Ab dieser Restzeit: deutlicher Hinweis mit „Erneuern“ und „Später“. */
export const GLEICH_MS = 3_600_000;

export type AnmeldungEndetStufe = 'keine' | 'bald' | 'gleich';

/** UTC-Wire-Zeitpunkt (`zeit::FORMAT`, ADR-0012) → Millisekunden; sonst `null`. */
function alsMs(wire: string): number | null {
  const ms = Date.parse(`${wire.trim().replace(' ', 'T')}Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Die Stufe der Vorwarnung für die Höchstdauer `endetUtc` zur Zeit `jetztMs` (Serveruhr). Ohne
 * Angabe (gekoppeltes Gerät, alter Server) oder schon vorbei: `keine` — das Ende selbst meldet die
 * Sitzungswache mit „Sitzung beendet“.
 */
export function anmeldungEndetStufe(
  endetUtc: string | null | undefined,
  jetztMs: number,
): AnmeldungEndetStufe {
  if (!endetUtc) return 'keine';
  const endet = alsMs(endetUtc);
  if (endet === null) return 'keine';
  const rest = endet - jetztMs;
  if (rest <= 0) return 'keine';
  if (rest <= GLEICH_MS) return 'gleich';
  if (rest <= BALD_MS) return 'bald';
  return 'keine';
}

/** Weniger als eine Viertelstunde: Der Hinweis soll nicht mehr wegrollen. */
export function isLetzteViertelstunde(
  endetUtc: string | null | undefined,
  jetztMs: number,
): boolean {
  const rest = (alsMs(endetUtc ?? '') ?? 0) - jetztMs;
  return rest > 0 && rest <= 15 * 60_000;
}

// Ob der Erneuern-Dialog offen ist: ein Store, weil Kopfhinweis (in zwei Layouts) und Dialog
// (einmal in `App.tsx`) nicht im selben Baum hängen (Vertrag `useSyncExternalStore`, Muster
// `live/liveStatusStore.ts`).
let offen = false;
const horcher = new Set<() => void>();

function setze(wert: boolean): void {
  if (offen === wert) return;
  offen = wert;
  horcher.forEach((h) => h());
}

/** Öffnet den Erneuern-Dialog. */
export function oeffneErneuern(): void {
  setze(true);
}

/** Schließt den Erneuern-Dialog. */
export function erneuernSchliessen(): void {
  setze(false);
}

/** Abonniert Änderungen (Vertrag `useSyncExternalStore`). */
export function abonniereErneuern(aufAenderung: () => void): () => void {
  horcher.add(aufAenderung);
  return () => horcher.delete(aufAenderung);
}

/** Ob der Erneuern-Dialog offen ist (Vertrag `getSnapshot`). */
export function leseErneuernOffen(): boolean {
  return offen;
}
