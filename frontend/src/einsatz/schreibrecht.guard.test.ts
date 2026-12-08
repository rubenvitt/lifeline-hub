import { describe, expect, it } from 'vitest';

/**
 * Guard (LFH-234, LLH-2282): `einsatz/schreibrecht.ts` bleibt die EINE Quelle für die
 * Einsatz-Schreibrecht-Regel. Seit LLH-2282 entscheiden die Rechte des Einsatzkopfs
 * (`meine_rechte`) und eines Mitglieds (`rechte`), nie der Rollenschlüssel.
 *
 * Verbietet außerhalb der Wahrheitsquelle jeden Vergleich auf `meine_rolle` oder `einsatz_rolle`:
 * `=== '…'` / `!== '…'` in beiden Richtungen, `switch (….meine_rolle)` und `includes(….meine_rolle)`
 * bzw. `.has(….einsatz_rolle)`. Eine eigene Rolle trägt die Grundstufe nur als Anzeige; wer daran
 * Rechte festmacht, kippt die Oberfläche für jede eigene Rolle. Rechte laufen durch `hatRecht`,
 * `darfImEinsatzSchreiben(einsatz, modul)` & Co.
 *
 * Bewusst NICHT gescannt: `system_rolle`-Vergleiche (einsatzfremde Admin-Gates), reine Anzeigen
 * ohne Vergleich (`{einsatz.meine_rolle && <Tag>}`) und das Weiterreichen des Werts an den Server.
 * Bekannte Grenze: ein aliasierter Vergleich (`const r = einsatz.meine_rolle; if (r === '…')`)
 * entgeht dem zeilenbasierten Scan — neue Rechte-Logik muss bewusst durch den Helfer geführt werden.
 */

// Alle Quelldateien als Rohtext (Vite): zeilenweiser Scan der Vergleichs-Stellen.
const dateien = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function istKommentarzeile(zeile: string): boolean {
  const t = zeile.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

const ROLLENFELD = '(?:meine_rolle|einsatz_rolle)';

/** Die Vergleichsformen, die der Guard fängt. */
export const ROLLEN_VERGLEICHE: readonly RegExp[] = [
  // `….meine_rolle === '…'`, `….einsatz_rolle !== x`
  new RegExp(`${ROLLENFELD}\\s*[=!]==?`),
  // `'…' === ….meine_rolle`
  new RegExp(`[=!]==?\\s*[\\w.?]*${ROLLENFELD}\\b`),
  // `switch (….meine_rolle)`
  new RegExp(`switch\\s*\\([^)]*${ROLLENFELD}`),
  // `[…].includes(….meine_rolle)`, `SET.has(m.einsatz_rolle)`
  new RegExp(`\\.(?:includes|has|indexOf)\\([^)]*${ROLLENFELD}`),
];

/** Fundstellen einer Datei: `pfad:zeile  text`. */
export function rollenVergleicheIn(pfad: string, inhalt: string): string[] {
  const funde: string[] = [];
  inhalt.split('\n').forEach((zeile, i) => {
    if (istKommentarzeile(zeile)) return;
    if (ROLLEN_VERGLEICHE.some((muster) => muster.test(zeile))) {
      funde.push(`${pfad}:${i + 1}  ${zeile.trim()}`);
    }
  });
  return funde;
}

describe('schreibrecht-Guard (LFH-234, LLH-2282): keine Rollenvergleiche außerhalb schreibrecht.ts', () => {
  it('findet keinen Vergleich auf meine_rolle oder einsatz_rolle', () => {
    const verstoesse: string[] = [];
    for (const [pfad, inhalt] of Object.entries(dateien)) {
      if (pfad.endsWith('/einsatz/schreibrecht.ts')) continue; // Home der Wahrheitsquelle
      if (/\.test\.tsx?$/.test(pfad)) continue; // Tests pinnen Werte bewusst
      if (/\.generated\.tsx?$/.test(pfad)) continue; // Codegen
      verstoesse.push(...rollenVergleicheIn(pfad, inhalt));
    }
    expect(
      verstoesse,
      `Rollenvergleiche gefunden — bitte die Rechte über schreibrecht.ts fragen ` +
        `(hatRecht / darfImEinsatzSchreiben / darfZugriffVerwalten / …):\n${verstoesse.join('\n')}`,
    ).toEqual([]);
  });

  it('fängt jede Vergleichsform', () => {
    const faelle = [
      "if (einsatz.meine_rolle === 'einsatzleitung') {",
      "const x = e?.meine_rolle !== 'beobachter';",
      "return 'mitarbeit' === einsatz?.meine_rolle;",
      'switch (einsatz.meine_rolle) {',
      "['einsatzleitung', 'fuehrungspersonal'].includes(e.meine_rolle)",
      'FUEHRUNG.has(mitglied.einsatz_rolle)',
      "liste.some((m) => m.einsatz_rolle === 'einsatzleitung' && m.aktiv)",
    ];
    for (const zeile of faelle) {
      expect(rollenVergleicheIn('/src/x.ts', zeile), zeile).toHaveLength(1);
    }
  });

  it('lässt Anzeige und Weiterreichen durch', () => {
    const faelle = [
      '{e.meine_rolle && <Marke>{EINSATZ_ROLLE_LABELS[e.meine_rolle]}</Marke>}',
      'setzeMitglied(mitglied.einsatzId, mitglied.benutzer_id, mitglied.einsatz_rolle, wert)',
      'value={m.einsatz_rolle}',
      '// meine_rolle === "einsatzleitung" im Kommentar',
    ];
    for (const zeile of faelle) {
      expect(rollenVergleicheIn('/src/x.ts', zeile), zeile).toEqual([]);
    }
  });
});
