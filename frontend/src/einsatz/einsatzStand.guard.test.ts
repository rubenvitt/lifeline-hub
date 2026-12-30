/**
 * Eine Kindseite im Einsatzrahmen ersetzt sich nur OHNE Einsatz durch ihre Fehlerseite, nie wegen
 * eines gescheiterten Neuabrufs: Verbindungs- und Serverfehler übersteht der vorgehaltene Einsatz
 * (LLH-2673), eine Ablehnung fängt der Rahmen (`isNichtGeladen`, `offline/AGENTS.md`, „Ein Fehler mit
 * Daten ist ein Stand“). Sonst wäre nach einem Neuladen ohne Server jede Seite unlesbar.
 */
import { describe, expect, it } from 'vitest';
import { ohneKommentare } from '../test/ohneKommentare';

const QUELLEN = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/**
 * Ein `if`, das schon mit dem Fehler des Einsatz-Abrufs greift, gleich an welcher Stelle der
 * `||`-Kette er steht. 403 allein (`instanceof`) nicht.
 */
const FEHLER_ERSETZT_SEITE =
  /if \((?:[^{};]*?\|\|)?\s*einsatzQ(?:uery)?\.(?:isError|error)\s*(?:\)|\|\|)(?! void)/;

describe('Fehlerseite des Einsatzes nur ohne Einsatz', () => {
  it.each([
    ['if (einsatzQuery.isError || !einsatzQuery.data) {', true],
    ['if (einsatzQuery.error) {', true],
    ['if (!einsatzQuery.data || einsatzQuery.isError) {', true],
    ['if (\n    !einsatzQ.data ||\n    einsatzQ.error\n  ) {', true],
    ['if (!idOk || einsatzQuery.isError || !einsatzQuery.data) {', true],
    ['if (!einsatzQuery.data || !personenQuery.data) {', false],
    ['if (!einsatzQuery.data || einsatzQuery.error instanceof ApiError) {', false],
    ['if (einsatzQ.isError)\n    return <X />;', true],
    ['if (!einsatzQuery.data) {', false],
    ['if (einsatzQuery.isError) void einsatzQuery.refetch();', false],
    ['if (einsatzQuery.error instanceof ApiError && einsatzQuery.error.status === 403) {', false],
  ])('erkennt %s', (text, erwartet) => {
    expect(FEHLER_ERSETZT_SEITE.test(text)).toBe(erwartet);
  });

  it('keine Seite ersetzt sich wegen eines gescheiterten Neuabrufs', () => {
    expect(Object.keys(QUELLEN).length).toBeGreaterThan(300);
    const treffer = Object.entries(QUELLEN)
      .filter(([, text]) => FEHLER_ERSETZT_SEITE.test(ohneKommentare(text).join('\n')))
      .map(([datei]) => datei);
    expect(treffer).toEqual([]);
  });
});
