/**
 * Was dieser Browser einer Person zu einem Einsatz schon als Unwetter gemeldet hat (LFH-663,
 * `openspec/changes/archive/2026-10-01-lfh-663-unwetterwarnung-alarmbudget/design.md` D5).
 *
 * `localStorage`, weil ein Neuladen nicht erneut alarmieren darf und Tabs desselben Browsers
 * sich das Gedächtnis teilen sollen (der erste meldet, die anderen sehen das Paar schon). Die
 * Person steht im Schlüssel: auf einem Führungsrechner melden sich mehrere nacheinander an.
 * Ohne `localStorage` (privater Modus, Kontingent) fällt das Gedächtnis still auf den Tab
 * zurück — dann meldet ein Neuladen einmal mehr, verschluckt aber nichts.
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { WetterWarnstufe } from '../api/types';
import type { GemerktesUnwetter, GemerkteWarnung, UnwetterGedaechtnis } from './unwetter';
import { serverJetztMs } from '../offline/serveruhr';
import { sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';

export const GEDAECHTNIS_PRAEFIX = 'lifeline-unwetter-gemeldet';

const STUFEN: readonly WetterWarnstufe[] = ['gering', 'maessig', 'schwer', 'extrem'];

const rueckfall = new Map<string, UnwetterGedaechtnis>();
const hoerer = new Set<() => void>();

const schluessel = (benutzerId: number, einsatzId: number) =>
  `${GEDAECHTNIS_PRAEFIX}:${benutzerId}:${einsatzId}`;

const isWarnung = (w: { [K in keyof GemerkteWarnung]?: unknown } | null): w is GemerkteWarnung =>
  typeof w?.ereignis === 'string' &&
  [w.beginn, w.ende, w.ort].every((z) => z === undefined || typeof z === 'string');

/** Nur gültige Einträge; alles andere gilt als nie gemeldet. */
function bereinige(roh: unknown): UnwetterGedaechtnis {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return {};
  const ergebnis: UnwetterGedaechtnis = {};
  for (const [paar, wert] of Object.entries(roh)) {
    const eintrag = wert as { [K in keyof GemerktesUnwetter]?: unknown } | null;
    if (
      eintrag &&
      STUFEN.includes(eintrag.stufe as WetterWarnstufe) &&
      typeof eintrag.gesehenAt === 'number' &&
      Number.isFinite(eintrag.gesehenAt)
    ) {
      ergebnis[paar] = {
        stufe: eintrag.stufe as WetterWarnstufe,
        gesehenAt: eintrag.gesehenAt,
        ...(Number.isFinite(eintrag.gerufenUm) && { gerufenUm: eintrag.gerufenUm as number }),
        ...(Number.isFinite(eintrag.quittiertUm) && { quittiertUm: eintrag.quittiertUm as number }),
        ...(Array.isArray(eintrag.warnungen) && { warnungen: eintrag.warnungen.filter(isWarnung) }),
      };
    }
  }
  return ergebnis;
}

export function ladeGedaechtnis(benutzerId: number, einsatzId: number): UnwetterGedaechtnis {
  const s = schluessel(benutzerId, einsatzId);
  // Der Rückfall ist der JÜNGERE Stand: er entsteht nur, wenn ein Schreiben scheiterte (etwa bei
  // vollem Kontingent), und dann läge unter dem Schlüssel noch ein alter Wert — der neu
  // gemeldete Paare vergäße und alle 5 min erneut alarmierte.
  const juenger = rueckfall.get(s);
  if (juenger) return juenger;
  const roh = sicherLesen(s);
  if (roh == null) return {};
  try {
    return bereinige(JSON.parse(roh));
  } catch {
    return {};
  }
}

export function speichereGedaechtnis(
  benutzerId: number,
  einsatzId: number,
  gedaechtnis: UnwetterGedaechtnis,
): void {
  const s = schluessel(benutzerId, einsatzId);
  if (sicherSchreiben(s, JSON.stringify(gedaechtnis))) rueckfall.delete(s);
  else rueckfall.set(s, gedaechtnis);
  hoerer.forEach((h) => h());
}

/** „Gesehen“ an der Unwetterwarnung: Sie bleibt offen, aber die Alarmzeile ist leer (Regel 22). */
export function markUnwetterGesehen(benutzerId: number, einsatzId: number): void {
  const alt = Object.entries(ladeGedaechtnis(benutzerId, einsatzId));
  if (alt.length === 0) return;
  const quittiertUm = serverJetztMs();
  speichereGedaechtnis(
    benutzerId,
    einsatzId,
    Object.fromEntries(alt.map(([paar, e]) => [paar, { ...e, quittiertUm }])),
  );
}

function abonnieren(h: () => void): () => void {
  hoerer.add(h);
  // Ein anderer Tab desselben Browsers hat gerufen oder „Gesehen“ gedrückt.
  window.addEventListener('storage', h);
  return () => {
    hoerer.delete(h);
    window.removeEventListener('storage', h);
  };
}

/** Das Gedächtnis zum Zeichnen: jede Änderung zählt sofort, auch aus einem anderen Tab. */
export function useUnwetterGedaechtnis(
  benutzerId: number | undefined,
  einsatzId: number,
): UnwetterGedaechtnis {
  const stand = useSyncExternalStore(abonnieren, () =>
    benutzerId === undefined ? '{}' : JSON.stringify(ladeGedaechtnis(benutzerId, einsatzId)),
  );
  return useMemo(() => JSON.parse(stand) as UnwetterGedaechtnis, [stand]);
}

/** Nur für Tests: leert den Rückfall des Tabs. */
export function vergissRueckfall(): void {
  rueckfall.clear();
}
