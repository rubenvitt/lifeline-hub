/**
 * Rollen-Vokabular-Guard (LLH-1818, `frontend/AGENTS.md`, „Begriffe“): Rollennamen stehen nur in
 * `einsatz/rollenVokabular.ts`. Alte Namen („System-Rolle“, „Org-Rolle“, „Org-Admin“,
 * „Führungskraft (darf Einsätze anlegen)“) und die Kurzformen „Admin“ und „Führungskraft“ als
 * eigener Text tauchen im sichtbaren Code nicht wieder auf.
 *
 * ── Warum ──────────────────────────────────────────────────────────────────────
 * Vor der Regel trug dieselbe Rolle drei Namen („Admin“, „System-Admin“, „Org-Admin“), weil jede
 * Fläche ihr eigenes Literal hatte und jede für sich plausibel aussah.
 *
 * ── Warum die Kurzformen nur als ganzer Text ───────────────────────────────────
 * „Admin“ und „Führungskraft“ sind Teil anderer Wörter und Namen (`AdminPage`, „Führungskraft der
 * Organisation“, die Führungskraft der Lagekarte nach DV 102 in Kommentaren). Getroffen wird nur
 * ein String oder JSX-Text, der genau aus dem Wort besteht.
 *
 * ── Warum „Einsatzleitung“ nur noch die Funktion ist (LLH-2281) ─────────────────
 * Die oberste Rechtestufe im Einsatz hieß „Einsatzleitung“, genau wie die Person oder Funktion,
 * die den Einsatz führt (Einsatzleiter, EL). Seit LLH-2281 heißt die Stufe „Einsatzverwaltung“;
 * der Name steht nur in `rollenVokabular.ts` (Wire bleibt `einsatzleitung`). Das Wort
 * „Einsatzleitung“ bleibt im sichtbaren Code nur in `FUNKTIONSQUELLEN`, wo es die Funktion meint.
 * Wendungen, die nur auf die Stufe passen (`ROLLENWENDUNGEN`, etwa „nur Einsatzleitung“), gelten
 * überall, auch dort und in der Anwenderdoku (`fundeInDoku`).
 *
 * ── Was dieser Guard NICHT sieht ────────────────────────────────────────────────
 *   • zusammengesetzte Texte (`'Ad' + 'min'`), Servermeldungen, Daten, Bilder;
 *   • Kommentare (`test/ohneKommentare.ts`) und Tests;
 *   • die Stufe mit anderen Worten („die Leitung“): das prüft das Review.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ohneKommentare } from '../test/ohneKommentare';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENDUNGEN = /\.(ts|tsx)$/;
const QUELLE = '/src/einsatz/rollenVokabular.ts';

const ALTNAMEN: readonly RegExp[] = [
  /System-Rolle/g,
  /Org-Rolle/g,
  /Org-Admin/g,
  /Führungskraft \(darf/g,
  /['"`>]\s*Admin\s*['"`<]/g,
  /['"`>]\s*Führungskraft\s*['"`<]/g,
];

/** Das Wort als eigenes Wort: nicht in `EinsatzleitungBestimmen`, nicht im Wire `einsatzleitung`. */
const EINSATZLEITUNG_WORT = /(?<![A-Za-zÄÖÜäöüß_])Einsatzleitung(?![A-Za-zäöüß_])/g;
const EINSATZVERWALTUNG_WORT = /Einsatzverwaltung/g;

/** Wendungen, die nur die Rechtestufe meinen können (LLH-2281): gelten überall. */
const ROLLENWENDUNGEN: readonly RegExp[] = [
  /[Nn]ur (die )?Einsatzleitung/g,
  /[Ll]etzte(n)? (aktive(n)? )?Einsatzleitung/g,
  /Einsatzleitung(,| und| oder) (Führungspersonal|System-Admin|Mitarbeit)/g,
  /Rolle:? „?Einsatzleitung/g,
  /(Freigabe erteilt|Zugriff vergibt) die Einsatzleitung/g,
];

/** Quellen, in denen „Einsatzleitung“ die Funktion oder die führende Stelle meint (LLH-2281). */
const FUNKTIONSQUELLEN: Readonly<Record<string, string>> = {
  '/src/fuehrung/funktionsOptionenKern.ts': 'Ort einer Führungsfunktion („bei der Einsatzleitung“)',
  '/src/druck/einsatzbericht/verdichtung.ts': 'Abschnitt Einsatzleitung im Einsatzbericht',
  '/src/fernmeldewesen/fernmeldeskizze.ts': 'Kasten der Fernmeldeskizze',
  '/src/fernmeldewesen/organigramm.ts': 'Kasten des Kommunikationsplans (LLH-2601)',
  '/src/fernmeldewesen/OrganigrammAnsicht.tsx': 'Kasten des Kommunikationsplans (LLH-2601)',
  '/src/pages/EinsatzdatenPage.tsx': 'Kopfangabe mit dem Einsatzleiter der Führungsstelle',
  '/src/pages/einsatzabschnitte/Organigramm.tsx': 'Wurzel des Organigramms',
  '/src/pages/einsatzabschnitte/fuehrungsorganisation.ts': 'Überschrift der Führungsorganisation',
  '/src/geraet/GeraetMeldungen.tsx': 'Empfänger einer Meldung vom Gerät',
  '/src/pages/einsatzdaten/regie/regieModell.ts':
    'Empfänger einer Einlage ohne Empfänger (LLH-2717)',
  '/src/pages/bereitstellungsraum/EintreffenDialog.tsx': 'die führende Stelle wird informiert',
  '/src/geraet/GeraeteKopf.tsx': 'Gerätetext, bleibt nach Entscheidung 3 des Entwurfs',
  '/src/geraet/KoppelnPage.tsx': 'Gerätetext, bleibt nach Entscheidung 3 des Entwurfs',
  '/src/geraet/KopplungBeendetPage.tsx': 'Gerätetext, bleibt nach Entscheidung 3 des Entwurfs',
  '/src/geraet/HelferWeichePage.tsx': 'Helfertext, bleibt nach Entscheidung 3 des Entwurfs',
  '/src/geraet/HelferAppLaden.tsx': 'Helfertext (aus HelferWeichePage gezogen), wie dort',
  '/src/zeichen/wortkatalog.ts': 'Suchwort zum Zeichen „Einsatzleiter“ (EL)',
  '/src/pages/lagekarte/baukasten.ts': 'Führungsstelle „Einsatzleitung“ im Baukasten (DV 102)',
};

function lieseQuellen(verzeichnis: string, praefix = '/src'): Record<string, string> {
  const treffer: Record<string, string> = {};
  for (const eintrag of readdirSync(verzeichnis, { withFileTypes: true })) {
    const pfad = join(verzeichnis, eintrag.name);
    if (eintrag.isDirectory()) {
      Object.assign(treffer, lieseQuellen(pfad, `${praefix}/${eintrag.name}`));
    } else if (ENDUNGEN.test(eintrag.name)) {
      treffer[`${praefix}/${eintrag.name}`] = readFileSync(pfad, 'utf8');
    }
  }
  return treffer;
}

/** Tests, Testhilfen (`src/test/`, dort sind „Admin“ und Co. Anzeigenamen), Erzeugtes, die Quelle. */
function istAusgenommen(pfad: string): boolean {
  return (
    /\.test\.[jt]sx?$/.test(pfad) ||
    /\.generated\.[jt]sx?$/.test(pfad) ||
    pfad.startsWith('/src/test/') ||
    pfad === QUELLE
  );
}

/** Ein Fund je Zeile, mit allen Treffern der Zeile. */
function zeilenFunde(pfad: string, zeilen: readonly string[], muster: readonly RegExp[]): string[] {
  return zeilen.flatMap((text, i) => {
    const treffer = muster.flatMap((m) => [...text.matchAll(m)].map((t) => `„${t[0]}“`));
    return treffer.length ? [`${pfad}:${i + 1}  ${treffer.join(', ')}: ${text.trim()}`] : [];
  });
}

export function fundeIn(pfad: string, quelltext: string): string[] {
  const muster = [...ALTNAMEN, ...ROLLENWENDUNGEN];
  if (!(pfad in FUNKTIONSQUELLEN)) muster.push(EINSATZLEITUNG_WORT);
  if (pfad !== QUELLE) muster.push(EINSATZVERWALTUNG_WORT);
  return zeilenFunde(pfad, ohneKommentare(quelltext), muster);
}

/** Anwenderdoku: nur Rollenwendungen; „die Einsatzleitung“ als führende Stelle bleibt erlaubt. */
export function fundeInDoku(pfad: string, markdown: string): string[] {
  return zeilenFunde(pfad, markdown.split('\n'), ROLLENWENDUNGEN);
}

describe('Rollen-Vokabular-Guard (LLH-1818)', () => {
  it('kein sichtbarer Text nennt eine Rolle an `einsatz/rollenVokabular.ts` vorbei', () => {
    const funde = Object.entries(lieseQuellen(SRC))
      .filter(([pfad]) => !istAusgenommen(pfad))
      .flatMap(([pfad, inhalt]) => fundeIn(pfad, inhalt));
    expect(funde).toEqual([]);
  });

  it('keine Rollenwendung in der Anwenderdoku (LLH-2281)', () => {
    const kapitel = join(SRC, '..', '..', 'docs', 'anwender', 'kapitel');
    const funde = readdirSync(kapitel)
      .filter((name) => name.endsWith('.md'))
      .flatMap((name) =>
        fundeInDoku(`/docs/anwender/kapitel/${name}`, readFileSync(join(kapitel, name), 'utf8')),
      );
    expect(funde).toEqual([]);
  });

  it('jede Funktionsquelle nennt die Funktion wirklich (LLH-2281)', () => {
    const quellen = lieseQuellen(SRC);
    const ohneFund = Object.keys(FUNKTIONSQUELLEN).filter(
      (pfad) =>
        !ohneKommentare(quellen[pfad] ?? '').some((z) =>
          new RegExp(EINSATZLEITUNG_WORT.source).test(z),
        ),
    );
    expect(ohneFund).toEqual([]);
  });

  // ── Selbstbeweise: ein Guard, der nichts findet, ist von einem kaputten nicht zu
  //    unterscheiden.

  it('findet alte Feld- und Rollennamen in Strings und JSX', () => {
    expect(fundeIn('/x.ts', "export const F = 'Org-Rolle';")).toHaveLength(1);
    expect(fundeIn('/x.ts', "const g = 'nur Mitarbeit oder Org-Admin';")).toHaveLength(1);
    expect(fundeIn('/x.tsx', '<Status wort="Admin" />')).toHaveLength(1);
    expect(fundeIn('/x.tsx', '<Marke>Führungskraft</Marke>')).toHaveLength(1);
    expect(fundeIn('/x.tsx', 'label: `Führungskraft (darf Einsätze anlegen)`')).toHaveLength(1);
  });

  it('findet die Rechtestufe unter dem Namen „Einsatzleitung“ (LLH-2281)', () => {
    expect(
      fundeIn('/x.ts', "const g = 'nur Einsatzleitung und Führungspersonal';").length,
    ).toBeGreaterThanOrEqual(1);
    expect(fundeIn('/x.tsx', '<p>Freigabe erteilt die Einsatzleitung.</p>')).toHaveLength(1);
  });

  it('findet den Namen „Einsatzverwaltung“ außerhalb des Vokabulars (LLH-2281)', () => {
    expect(fundeIn('/x.ts', "const n = 'Einsatzverwaltung';")).toHaveLength(1);
  });

  it('lässt die Funktion „Einsatzleitung“ in ihren Quellen und Bezeichner in Ruhe (LLH-2281)', () => {
    expect(
      fundeIn('/src/pages/einsatzabschnitte/Organigramm.tsx', '<div>Einsatzleitung</div>'),
    ).toEqual([]);
    expect(
      fundeIn(
        '/x.ts',
        "import E from './EinsatzleitungBestimmen'; bestimmeEinsatzleitung(); x === 'einsatzleitung'",
      ),
    ).toEqual([]);
  });

  it('eine Rollenwendung gilt auch in den Quellen der Funktion (LLH-2281)', () => {
    expect(fundeIn('/src/geraet/KoppelnPage.tsx', "'nur Einsatzleitung'")).toHaveLength(1);
  });

  it('findet Rollenwendungen in der Doku, lässt die Funktion stehen (LLH-2281)', () => {
    expect(fundeInDoku('/k.md', 'Grund „nur Einsatzleitung“')).toHaveLength(1);
    expect(fundeInDoku('/k.md', 'Meldung an die Einsatzleitung')).toEqual([]);
  });

  it('lässt Bezeichner, längere Namen und Kommentare in Ruhe', () => {
    const quelle = [
      "import AdminPage from './AdminPage';",
      "const t = 'Führungskraft der Organisation';",
      "const u = 'nur System-Admin';",
      '// Die Führungskraft trägt die Raute (DV 102), System-Rolle im Kommentar',
    ].join('\n');
    expect(fundeIn('/x.tsx', quelle)).toEqual([]);
  });
});
