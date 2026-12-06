/**
 * Deeplink-Hinweis-Wächter (LLH-1827, Change `a12ms7g9-seitenzustaende`, D5; `frontend/AGENTS.md`,
 * „Deeplink-Muster“, „Ein Objekt, das es nicht (mehr) gibt“).
 *
 * ── Warum ───────────────────────────────────────────────────────────────────────
 * Ein Parameter-Deeplink auf ein Objekt, das es nicht gibt, verschwand früher still. Jede Seite,
 * die `useQueryParamSelektion` aufruft, zeichnet deshalb die zurückgegebene Lage über ihrer Liste
 * (`DeeplinkHinweis`). Ein neuer Aufrufer ohne Leiste fiele in das stille Verschwinden zurück.
 *
 * ── Was er zählt ────────────────────────────────────────────────────────────────
 * Jede Quelldatei (ohne Tests) mit einem Aufruf `useQueryParamSelektion(` trägt auch
 * `<DeeplinkHinweis` und übernimmt die Rückgabe des Hooks (`= useQueryParamSelektion(`).
 *
 * Sprungziel (LLH-2502, „Deeplink-Muster“, „Zeilenmarke und Listen-Gedächtnis“): jede Quelldatei,
 * die zusätzlich `useListenGedaechtnis(` aufruft, setzt `zielParameter:` und reicht `sprungziel=`
 * an die `Datensicht`. Sonst verschwindet das Ziel still hinter einem gemerkten Filter.
 *
 * ── Was er NICHT sieht ──────────────────────────────────────────────────────────
 *   • ob die `anwenden`-Closure an der richtigen Stelle `false` liefert (das belegt der Test der
 *     Seite „unbekannte Kennung zeigt den Hinweis“);
 *   • einen Aufrufer, der die Lage an eine andere Datei weiterreicht;
 *   • ob `zielParameter` zum Parameter der Zeilenmarke passt (das belegen die Seitentests mit
 *     vorbelegtem Listen-Gedächtnis);
 *   • ob ein Treffer in Code steht oder in einem Kommentar (er liest Text).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = 'routing/useQueryParamSelektion.ts';

function lieseQuellen(verzeichnis: string, praefix = ''): Record<string, string> {
  const treffer: Record<string, string> = {};
  for (const eintrag of readdirSync(verzeichnis, { withFileTypes: true })) {
    const pfad = join(verzeichnis, eintrag.name);
    const name = praefix ? `${praefix}/${eintrag.name}` : eintrag.name;
    if (eintrag.isDirectory()) {
      Object.assign(treffer, lieseQuellen(pfad, name));
    } else if (/\.tsx?$/.test(eintrag.name) && !/\.test\.tsx?$/.test(eintrag.name)) {
      treffer[name] = readFileSync(pfad, 'utf8');
    }
  }
  return treffer;
}

describe('DeeplinkHinweis-Wächter (LLH-1827)', () => {
  const quellen = lieseQuellen(SRC);
  const aufrufer = Object.entries(quellen).filter(
    ([pfad, text]) => pfad !== HOOK && /\buseQueryParamSelektion\(/.test(text),
  );

  it('findet die Aufrufer (Gegenprobe gegen einen leeren Scan)', () => {
    expect(aufrufer.length).toBeGreaterThanOrEqual(13);
  });

  it('jeder Aufrufer übernimmt die Lage und zeichnet den Hinweis', () => {
    const ohne = aufrufer
      .filter(
        ([, text]) =>
          !/=\s*useQueryParamSelektion\(/.test(text) || !text.includes('<DeeplinkHinweis'),
      )
      .map(([pfad]) => pfad);
    expect(ohne).toEqual([]);
  });
});

describe('Sprungziel-Wächter (LLH-2502)', () => {
  const quellen = lieseQuellen(SRC);
  const listen = Object.entries(quellen).filter(
    ([pfad, text]) =>
      pfad !== HOOK &&
      pfad !== 'components/listenGedaechtnis.ts' &&
      // Auch mit Typargument: `useListenGedaechtnis<FahrzeugSpalteKey>(`.
      /\buseListenGedaechtnis\s*(<[^>]*>)?\(/.test(text) &&
      /\buseQueryParamSelektion\(/.test(text),
  );

  it('findet die Listen (Gegenprobe gegen einen leeren Scan)', () => {
    expect(listen.length).toBeGreaterThanOrEqual(3);
  });

  it('jede Liste mit Gedächtnis und Zeilenmarke setzt zielParameter und sprungziel', () => {
    const ohne = listen
      .filter(([, text]) => !/\bzielParameter:/.test(text) || !/\bsprungziel=\{/.test(text))
      .map(([pfad]) => pfad);
    expect(ohne).toEqual([]);
  });
});
