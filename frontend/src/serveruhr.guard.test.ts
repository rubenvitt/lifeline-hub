/**
 * Serveruhr-Wächter (LLH-2417; Regel: `offline/AGENTS.md`, „Laufende Anzeigen ticken nach der
 * Serveruhr“).
 *
 * ── Warum ───────────────────────────────────────────────────────────────────────
 * Ein Gerät, dessen Uhr falsch geht, rechnet jede Frist, jedes „vor n min“ und jeden Tageswechsel
 * um seinen Fehler daneben, solange es `Date.now()`, `dayjs()` oder `new Date()` direkt liest.
 * Zeitpunkte des Servers vergleicht der Client deshalb mit `serverJetzt()`/`serverJetztMs()` oder
 * einem der Takt-Hooks (`useMinutenTakt`, `useUhr`), Datenstände der Geräteuhr gehen durch
 * `aufServeruhr`/`datenstandAufServeruhr`. Nach LLH-2324 und LLH-2417 bleibt die Geräteuhr nur, wo
 * sie mit einem Zeitstempel desselben Geräts verglichen wird: dort kürzt sich ein Versatz heraus.
 *
 * ── Was er prüft ────────────────────────────────────────────────────────────────
 * Jede Fundstelle von `Date.now()`, `dayjs()` und `new Date()` im Produktivcode (ohne Kommentare)
 * steht in {@link GERAETEUHR}, mit Anzahl und Grund. Eine neue Stelle macht den Test rot, bis sie
 * eingeordnet ist: Serverbezug → Serveruhr; Gerätebezug → hier eintragen, mit Grund.
 *
 * ── Was er NICHT sieht ──────────────────────────────────────────────────────────
 * Er liest Quelltext: `new Date(Date.now())`, `performance.now()` oder eine Uhr hinter einem
 * anderen Namen fängt er nicht, ebenso wenig antds eigenes „jetzt“ in den Pickern.
 */
import { describe, expect, it } from 'vitest';

// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const dateien = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const produktiv = Object.entries(dateien).filter(
  ([pfad]) => !/\.(?:test|spec|stories)\.tsx?$/.test(pfad) && !/^\/src\/test\//.test(pfad),
);

/** Ein direktes Lesen der Geräteuhr. */
const GERAETEUHR_LESEN = /\bDate\.now\(\)|\bdayjs\(\)|\bnew Date\(\)/g;

/**
 * Stellen, die bewusst bei der Geräteuhr bleiben (Bestand 03.12.2026, LLH-2417), Pfad relativ zu
 * `frontend/src/` → Anzahl und Grund.
 */
const GERAETEUHR: Record<string, { anzahl: number; grund: string }> = {
  'offline/serveruhr.ts': { anzahl: 4, grund: 'die Uhr selbst: misst den Versatz' },
  'arbeitsplatz/ArbeitsplatzProvider.tsx': {
    anzahl: 2,
    grund: '„zuletzt bedient“: verglichen nur zwischen Fenstern desselben Geräts (LLH-2727)',
  },
  'components/useMinutenTakt.ts': {
    anzahl: 4,
    grund: 'Takt-Hook: Geräteuhr plus Versatz',
  },
  'components/useHoldGeloest.ts': { anzahl: 3, grund: 'Haltegeste' },
  'dokumente/eingang/useQrTakt.ts': {
    anzahl: 3,
    grund: 'Frist bis zum nächsten QR-Code, ab dem Empfang auf diesem Gerät gezählt',
  },
  'alarm/useAlarmBetrieb.ts': { anzahl: 4, grund: 'Geste und Doppelklick' },
  'pages/lagekarte/zonenBearbeitungKarte.ts': { anzahl: 2, grund: 'Nachklick nach dem Ziehen' },
  'pages/lagekarte/useKartenInteraktion.ts': { anzahl: 1, grund: 'Doppeltipp beim Stempeln' },
  'verpflegung/useAusgabeSammlung.ts': { anzahl: 2, grund: 'Tippfolge an der Ausgabe' },
  'verpflegung/AusgabeAnsicht.tsx': { anzahl: 1, grund: 'Ruheleiste bis zum Buchen der Sammlung' },
  'geraet/material/useMaterialSammlung.ts': { anzahl: 2, grund: 'Tippfolge an der Zählseite' },
  'geraet/material/MaterialZaehlSeite.tsx': {
    anzahl: 1,
    grund: 'Ruheleiste bis zum Buchen der Zählung',
  },
  'alarm/arbeitsplatzAlarm.ts': {
    anzahl: 2,
    grund: 'Ton schon gespielt: Merkzeit von 10 s, gesetzt und geprüft auf diesem Gerät (LLH-2678)',
  },
  'alarm/alarmTon.ts': { anzahl: 3, grund: 'Frist eines vorgemerkten Tons' },
  'alarm/useEingangshinweis.tsx': { anzahl: 2, grund: 'Abstand zwischen zwei Tönen' },
  'entwurf/useEntwurfVerlustschutz.ts': {
    anzahl: 3,
    grund: 'lokaler Entwurf: Uhrzeit der Sicherung, nur auf diesem Gerät',
  },
  'etb/entwuerfe/entwurfStore.ts': { anzahl: 2, grund: 'lokale Entwürfe und ihr Aufräumen' },
  'etb/entwuerfe/useEtbEntwuerfe.ts': { anzahl: 3, grund: 'lokale Entwürfe' },
  'offline/queue.ts': { anzahl: 7, grund: 'Warteschlange: Reihenfolge und Liegezeit' },
  'offline/lagebildSitzung.ts': { anzahl: 6, grund: 'Cache-Alter des Lagebilds' },
  'offline/lagebildFilter.ts': { anzahl: 1, grund: 'Cache-Alter gegen dataUpdatedAt' },
  'lebenslinie/kraefte/useBilden.ts': {
    anzahl: 1,
    grund: 'ungewisse Bildung gegen dataUpdatedAt der Einheiten, beides Geräteuhr',
  },
  'lebenslinie/kraefte/useNeueEinheit.ts': {
    anzahl: 2,
    grund: 'Frist, wie lange nach dem eigenen Druck noch hingeführt wird',
  },
  'lebenslinie/kraefte/useRueckwege.ts': {
    anzahl: 2,
    grund:
      'Eigener Schritt und verlorene Antwort gegen dataUpdatedAt: Ist der Stand danach geladen?',
  },
  'offline/geraetRaeumung.ts': { anzahl: 1, grund: 'Räumung lokaler Daten' },
  'anzeige/ortCache.ts': { anzahl: 2, grund: 'Cache-Alter' },
  'einsatz/letzterOrt.ts': { anzahl: 2, grund: 'lokales Gedächtnis mit Ablauf' },
  'einsatz/zuletztModule.ts': { anzahl: 2, grund: 'lokales Gedächtnis mit Ablauf' },
  'einsatz/kategorieModul.ts': { anzahl: 2, grund: 'lokales Gedächtnis mit Ablauf' },
  'lageberichte/uebernahmeQuelle.ts': {
    anzahl: 1,
    grund: 'Rückfall wie dataUpdatedAt; umgerechnet erst im Bericht (datenstandAufServeruhr)',
  },
  'auth/AuthContext.tsx': { anzahl: 1, grund: 'Beginn einer Sitzungsunterbrechung' },
  'auth/SitzungBeendetDialog.tsx': { anzahl: 3, grund: 'Countdown ab der Unterbrechung' },
  'auth/abmeldungOffen.ts': { anzahl: 1, grund: 'Kennung, keine Zeit' },
  'live/orgListener.ts': { anzahl: 1, grund: 'Dauer eines Verbindungsversuchs' },
};

/** Quelltext ohne Kommentare (Block und Zeile; eine URL `https://` bleibt). */
function ohneKommentare(inhalt: string): string {
  return inhalt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function anzahl(inhalt: string): number {
  return [...ohneKommentare(inhalt).matchAll(GERAETEUHR_LESEN)].length;
}

function funde(quellen: [string, string][] = produktiv): Record<string, number> {
  const ergebnis: Record<string, number> = {};
  for (const [pfad, inhalt] of quellen) {
    const n = anzahl(inhalt);
    if (n > 0) ergebnis[pfad.replace(/^\/src\//, '')] = n;
  }
  return ergebnis;
}

const erwartet = Object.fromEntries(Object.entries(GERAETEUHR).map(([p, e]) => [p, e.anzahl]));

describe('Geräteuhr nur, wo sie mit Gerätezeit verglichen wird (LLH-2417)', () => {
  it('jede Fundstelle von Date.now()/dayjs()/new Date() ist eingeordnet', () => {
    expect(funde()).toEqual(erwartet);
  });

  it('jeder Eintrag nennt einen Grund', () => {
    for (const [pfad, { grund }] of Object.entries(GERAETEUHR)) {
      expect(grund.trim(), pfad).not.toBe('');
    }
  });

  it('das Muster greift, wo es soll (der Wächter läuft nicht ins Leere)', () => {
    expect(anzahl('const a = Date.now(); const b = dayjs(); const c = new Date();')).toBe(3);
    // Kommentare und Uhren mit Argument zählen nicht.
    expect(anzahl('// Date.now()\n/* dayjs() */ const d = dayjs(wert); new Date(ms);')).toBe(0);
    expect(anzahl("const u = 'https://x'; const n = Date.now();")).toBe(1);
    // Eine neue Seitenuhr macht den ersten Fall rot.
    const mitNeuer = funde([
      ...produktiv,
      ['/src/pages/NeueSeite.tsx', 'setInterval(() => setJetzt(dayjs()), 1000);'],
    ]);
    expect(mitNeuer['pages/NeueSeite.tsx']).toBe(1);
    expect(mitNeuer).not.toEqual(erwartet);
  });
});
