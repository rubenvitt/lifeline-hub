import { useState } from 'react';

// Riegel der Rückfrage bei Ungewöhnlichem (LLH-2475), eigenes Blattmodul ohne weitere Importe:
// `src/test/setup.ts` setzt ihn vor jedem Test zurück und soll dafür nichts von antd oder der
// Serveruhr laden (ein `vi.mock` der Testdatei griffe sonst nicht mehr).

/**
 * So lange nach dem Druck, der die Rückfrage auslöst, bestätigt kein Druck (LLH-2475): der zweite
 * Klick eines Doppelklicks oder Doppeltipps käme sonst, bevor jemand den Hinweis lesen konnte.
 * Kürzer als jede bewusste Reaktion auf den neuen Knopftext, länger als ein üblicher Doppelklick.
 */
export const UNGEWOEHNLICH_SPERRE_MS = 400;

/**
 * Modulschalter für die Sperrzeit. In der Vitest-Umgebung 0 (`src/test/setup.ts`), damit Tests
 * weiter zweimal hintereinander drücken; die Tests der Sperre setzen sie selbst.
 */
let sperreMs = UNGEWOEHNLICH_SPERRE_MS;
export function setzeUngewoehnlichSperre(ms: number): void {
  sperreMs = ms;
}
/** Für Anzeigen, die so lange zeigen, dass gerade kein Druck zählt. */
export const getUngewoehnlichSperre = (): number => sperreMs;

/**
 * Die letzte Eingabe war eine gehaltene Enter-Taste (`repeat`). Sie bestätigt nie, auf keinem
 * Sendeweg (Enter im Feld, Enter auf dem Knopf, `onFinish` nach der Prüfung). Gemerkt wird am
 * Dokument in der Einfangphase, also vor jedem Aufrufer. Erst ein neuer Tastendruck oder ein Zeiger
 * beendet es, nicht das Loslassen: ein Formular prüft asynchron, der Sendeweg der letzten
 * Wiederholung kann nach dem `keyup` ankommen. Ohne Zeitgeber: Tests mit gestellter Uhr sehen
 * dasselbe.
 */
let gehaltenesEnter = false;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (e) => {
      gehaltenesEnter = e.key === 'Enter' && e.repeat;
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    () => {
      gehaltenesEnter = false;
    },
    true,
  );
}

/** Vor jedem Test (`src/test/setup.ts`): Sperrzeit 0, keine gehaltene Taste aus dem Test davor. */
export function ungewoehnlichZuruecksetzenFuerTests(): void {
  sperreMs = 0;
  gehaltenesEnter = false;
}

/**
 * Riegel der Bestätigung (LLH-2475): `angefragt()` beim fragenden Druck, `gesperrt()` vor dem
 * bestätigenden. Die Uhr ist `performance.now()`, nicht die Serveruhr.
 */
export function createBestaetigungsRiegel() {
  let angefragtUm: number | null = null;
  return {
    angefragt: () => {
      angefragtUm = performance.now();
    },
    gesperrt: () =>
      gehaltenesEnter || (angefragtUm !== null && performance.now() - angefragtUm < sperreMs),
    /** Seither hat jemand etwas anderes getan: Der nächste Druck ist gewollt. */
    freigeben: () => {
      angefragtUm = null;
    },
  };
}

export const useBestaetigungsRiegel = () => useState(createBestaetigungsRiegel)[0];
