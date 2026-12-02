import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { leseKapitel, type Kapitel } from './kapitel';

/**
 * Strukturwächter der Anwenderdokumentation (LFH-1096, LFH-1128, `docs/anwender/AGENTS.md`).
 *
 * ── Warum ──────────────────────────────────────────────────────────────────────
 * Dieselben Dateien rendern drei Werkzeuge: die App (react-markdown), die Website (Astro) und
 * GitHub. Was nur eines davon kann, zeigte an einer Stelle etwas anderes als an der anderen. Ein
 * Kapitel nennt die Code-Pfade, deren Verhalten es beschreibt; wer einen davon umbenennt, soll
 * das Kapitel sehen. Bilder entstehen per Skript (`pnpm doku:bilder`); ein Bild, das fehlt,
 * verwaist liegt oder ohne Alt-Text steht, fiele sonst erst beim Lesen auf.
 *
 * ── Was er prüft ───────────────────────────────────────────────────────────────
 *   • Kopf vollständig und lesbar (`leseKapitel`), Reihenfolge eindeutig; der Titel ohne „: “ und
 *     „ #“, denn die Website liest den Kopf als YAML (Astro bricht sonst den Bau ab);
 *   • jeder Pfad unter `quellen:` existiert;
 *   • Links auf `*.md` treffen ein Kapitel und tragen keine Sprungmarke;
 *   • nur reines GFM: kein HTML, keine MDX-Importe — Codeblöcke und Inline-Code ausgenommen;
 *   • Gliederung: `## Überblick`, `## Abläufe`, `## Hintergrund`, optional
 *     `## Grundlagen und Quellen`, genau in dieser Reihenfolge und ohne weitere `##`; unter
 *     „Abläufe“ mindestens ein `###`, jeder mit nummerierten Schritten und höchstens einem Bild;
 *   • Bilder nur als `![Alt](../bilder/<eigenes-kapitel>/<name>.png)`, Alt-Text nicht leer, die
 *     Datei existiert und ist höchstens {@link BILD_GRENZE} Bytes groß;
 *   • zu jedem Bild liegt die dunkle Fassung `<name>.dunkel.png` daneben, ebenso begrenzt;
 *   • unter `docs/anwender/bilder/` liegt nichts, was kein Kapitel zeigt (keine Waisen, nur PNG);
 *   • Skizzen (LLH-2273): `skizze-<name>.png` steht nur unter „Hintergrund“, höchstens eine je
 *     `###`, und „Hintergrund“ zeigt nur Skizzen; jede Quelle
 *     `docs/anwender/skizzen/<kapitel>/<name>.svg` hat ihr Bild und jedes Skizzenbild seine
 *     Quelle; eine Quelle färbt nur über die Rollen der App (`var(--lfh-…)`, `currentColor`),
 *     ohne festen Farbwert, Skript, eingebettetes Bild oder fremde Adresse.
 *
 * ── Was er NICHT prüft (Teil des Vertrags) ─────────────────────────────────────
 * Ob ein Kapitel nach einer Verhaltensänderung noch stimmt und ob ein Bild noch die aktuelle
 * Ansicht zeigt. Das trägt die Mitänderungsregel im Review; ein Gate auf Änderungen unter
 * `quellen:` wäre bei jedem Bugfix rot und würde abgeschaltet, ein Pixelvergleich wäre zwischen
 * Rechnern instabil (Design LFH-1127, D2).
 */

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const KAPITEL_ORDNER = join(WURZEL, 'docs', 'anwender', 'kapitel');
const BILDER_ORDNER = join(WURZEL, 'docs', 'anwender', 'bilder');
const SKIZZEN_ORDNER = join(WURZEL, 'docs', 'anwender', 'skizzen');

/** Präfix eines Skizzenbildes: `bilder/<kapitel>/skizze-<name>.png` (LLH-2273). */
const SKIZZE = 'skizze-';

/** Größte erlaubte Bilddatei: 300 KB (Design LFH-1127, D2). */
export const BILD_GRENZE = 300 * 1024;

/** Die vier Abschnitte eines Kapitels in ihrer Reihenfolge; der letzte darf fehlen (D1). */
export const ABSCHNITTE = ['Überblick', 'Abläufe', 'Hintergrund', 'Grundlagen und Quellen'];

function ohneCode(text: string): string {
  return text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
}

/** Jede Bildstelle `![…](…)`, auch eine falsch geformte. */
const BILD = /!\[([^\]]*)\]\(([^)]*)\)/g;
/** Die einzige erlaubte Form des Ziels: eigener Ordner, Name aus Kleinbuchstaben, PNG. */
const BILD_ZIEL = /^\.\.\/bilder\/([a-z0-9-]+)\/([a-z0-9-]+\.png)$/;

export interface BildVerweis {
  alt: string;
  ziel: string;
}

/** Alle Bildstellen eines Kapiteltexts (ohne Code). */
export function bildVerweise(text: string): BildVerweis[] {
  return [...ohneCode(text).matchAll(BILD)].map((m) => ({ alt: m[1], ziel: m[2] }));
}

/** Pfad unter `docs/anwender/bilder/` (`<kapitel>/<name>.png`), wenn das Ziel gültig ist. */
export function bildPfad(ziel: string): string | undefined {
  const m = BILD_ZIEL.exec(ziel);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

/** Befunde zu Quellen, Links und Form eines Kapitels; leer = in Ordnung. */
export function befunde(
  kapitel: Kapitel,
  slugs: ReadonlySet<string>,
  gibtEs: (pfad: string) => boolean,
): string[] {
  const aus: string[] = [];
  for (const quelle of kapitel.quellen) {
    if (!gibtEs(quelle)) aus.push(`Quelle ${quelle} gibt es nicht`);
  }
  // Bilder prüft `bildBefunde`; hier zählen nur Links.
  const text = ohneCode(kapitel.text).replace(BILD, '');
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const ziel = m[1];
    if (/^[a-z]+:/.test(ziel)) continue;
    const k = /^([a-z0-9-]+)\.md$/.exec(ziel);
    if (!k) aus.push(`Link ${ziel}: nur ganze Kapitel (name.md), ohne Sprungmarke`);
    else if (!slugs.has(k[1])) aus.push(`Link ${ziel}: kein solches Kapitel`);
  }
  if (/<[a-zA-Z/!]/.test(text)) aus.push('HTML im Text');
  if (/!\[[^\]]*\](?!\()/.test(text)) aus.push('Bild nur als ![Alt](../bilder/…), ohne Verweis');
  if (/^(import|export)\s/m.test(text)) aus.push('MDX-Import/-Export im Text');
  return aus;
}

/**
 * Befunde zu den Bildern eines Kapitels. `groesse` liefert die Dateigröße eines Pfads unter
 * `docs/anwender/bilder/` in Bytes, `undefined`, wenn es die Datei nicht gibt.
 */
export function bildBefunde(
  kapitel: Kapitel,
  groesse: (pfad: string) => number | undefined,
): string[] {
  const aus: string[] = [];
  for (const { alt, ziel } of bildVerweise(kapitel.text)) {
    if (!alt.trim()) aus.push(`Bild ${ziel}: Alt-Text fehlt`);
    const pfad = bildPfad(ziel);
    if (!pfad) {
      aus.push(`Bild ${ziel}: nur ../bilder/${kapitel.slug}/<name>.png`);
      continue;
    }
    if (!pfad.startsWith(`${kapitel.slug}/`)) {
      aus.push(`Bild ${ziel}: liegt nicht im eigenen Ordner bilder/${kapitel.slug}/`);
      continue;
    }
    const bytes = groesse(pfad);
    if (bytes === undefined) aus.push(`Bild ${ziel}: Datei fehlt`);
    else if (bytes > BILD_GRENZE) {
      aus.push(`Bild ${ziel}: ${Math.ceil(bytes / 1024)} KB, Grenze ${BILD_GRENZE / 1024} KB`);
    }
    const dunkel = dunklePfad(pfad);
    const dunkelBytes = groesse(dunkel);
    if (dunkelBytes === undefined) aus.push(`Bild ${ziel}: dunkle Fassung ${dunkel} fehlt`);
    else if (dunkelBytes > BILD_GRENZE) {
      aus.push(
        `Bild ${dunkel}: ${Math.ceil(dunkelBytes / 1024)} KB, Grenze ${BILD_GRENZE / 1024} KB`,
      );
    }
  }
  return aus;
}

/** Die dunkle Fassung eines Bildes: `<kapitel>/<name>.png` → `<kapitel>/<name>.dunkel.png`. */
function dunklePfad(pfad: string): string {
  return pfad.replace(/\.png$/, '.dunkel.png');
}

interface Abschnitt {
  titel: string;
  text: string;
}

/** Zerlegt einen Text an Überschriften der Stufe `stufe` (2 = `##`); Vorspann ohne Titel. */
function zerlege(text: string, stufe: 2 | 3): { vorspann: string; teile: Abschnitt[] } {
  const marke = `${'#'.repeat(stufe)} `;
  const teile: Abschnitt[] = [];
  const vorspann: string[] = [];
  let aktuell: Abschnitt | undefined;
  let imCode = false;
  for (const zeile of text.split('\n')) {
    if (zeile.startsWith('```')) imCode = !imCode;
    if (!imCode && zeile.startsWith(marke)) {
      aktuell = { titel: zeile.slice(marke.length).trim(), text: '' };
      teile.push(aktuell);
    } else if (aktuell) aktuell.text += `${zeile}\n`;
    else vorspann.push(zeile);
  }
  return { vorspann: vorspann.join('\n'), teile };
}

/** Befunde zur Gliederung eines Kapitels (Design LFH-1127, D1); leer = in Ordnung. */
export function gliederungBefunde(kapitel: Kapitel): string[] {
  const aus: string[] = [];
  const { vorspann, teile } = zerlege(kapitel.text, 2);
  if (vorspann.trim()) aus.push('Text vor „## Überblick“');
  const titel = teile.map((t) => t.titel);
  const soll = ABSCHNITTE.slice(0, titel.length);
  const passt = (titel.length === 3 || titel.length === 4) && titel.every((t, i) => t === soll[i]);
  if (!passt) {
    aus.push(
      `Abschnitte ${titel.map((t) => `„${t}“`).join(', ') || '(keine)'}: verlangt ` +
        `${ABSCHNITTE.slice(0, 3)
          .map((t) => `„${t}“`)
          .join(', ')}, optional „${ABSCHNITTE[3]}“, in dieser Reihenfolge`,
    );
  }
  const ablaeufe = teile.find((t) => t.titel === 'Abläufe');
  if (ablaeufe) {
    const { teile: einzeln } = zerlege(ablaeufe.text, 3);
    if (einzeln.length === 0) aus.push('„Abläufe“ ohne Ablauf (### …)');
    for (const ablauf of einzeln) {
      if (!/^\d+\.\s/m.test(ohneCode(ablauf.text))) {
        aus.push(`Ablauf „${ablauf.titel}“: keine nummerierten Schritte`);
      }
      if (bildVerweise(ablauf.text).length > 1) {
        aus.push(`Ablauf „${ablauf.titel}“: mehr als ein Bild`);
      }
    }
  }
  for (const teil of teile.filter((t) => t.titel !== 'Hintergrund')) {
    for (const { ziel } of bildVerweise(teil.text).filter((b) => istSkizze(b.ziel))) {
      aus.push(`Skizze ${ziel}: nur unter „Hintergrund“`);
    }
  }
  const hintergrund = teile.find((t) => t.titel === 'Hintergrund');
  if (hintergrund) {
    for (const { ziel } of bildVerweise(hintergrund.text).filter((b) => !istSkizze(b.ziel))) {
      aus.push(`Bild ${ziel}: unter „Hintergrund“ nur Skizzen, Fotos stehen in den Abläufen`);
    }
    for (const teil of zerlege(hintergrund.text, 3).teile) {
      if (bildVerweise(teil.text).filter((b) => istSkizze(b.ziel)).length > 1) {
        aus.push(`Hintergrund „${teil.titel}“: mehr als eine Skizze`);
      }
    }
  }
  return aus;
}

/** Ob ein Bildziel eine Skizze ist (`…/skizze-<name>.png`). */
function istSkizze(ziel: string): boolean {
  return /\/skizze-[^/]*$/.test(ziel);
}

/** Erlaubte Farbwerte einer Skizzenquelle: nur Rollen der App, nie ein fester Wert. */
const SKIZZE_FARBE =
  /^(var\(--lfh-[a-z0-9-]+\)|currentColor|none|inherit|transparent|url\(#[a-z0-9-]+\))$/;
/** Farbangaben als Attribut (`fill="…"`) oder als CSS (`fill: …`). */
const SKIZZE_FARBANGABE =
  /(?<![\w-])(fill|stroke|color|stop-color|flood-color|lighting-color|background|background-color)\s*(?:=\s*["']([^"']*)["']|:\s*([^;"'}]*))/g;

/**
 * Befunde zu den Skizzen (LLH-2273): `quellen` sind die Dateien unter `docs/anwender/skizzen/`
 * (`<kapitel>/<name>.svg`) mit Inhalt, `bilder` die Dateien unter `docs/anwender/bilder/`.
 */
export function skizzenBefunde(
  quellen: readonly { pfad: string; text: string }[],
  bilder: readonly string[],
): string[] {
  const aus: string[] = [];
  const vorhanden = new Set(bilder);
  const bildZu = (pfad: string) => pfad.replace(/^([^/]+)\/([^/]+)\.svg$/, `$1/${SKIZZE}$2.png`);
  for (const { pfad, text } of quellen) {
    if (!/^[a-z0-9-]+\/[a-z0-9-]+\.svg$/.test(pfad)) {
      aus.push(`skizzen/${pfad}: nur <kapitel>/<name>.svg`);
      continue;
    }
    const bild = bildZu(pfad);
    if (!vorhanden.has(bild) || !vorhanden.has(dunklePfad(bild))) {
      aus.push(`skizzen/${pfad}: Bild bilder/${bild} fehlt (pnpm doku:bilder)`);
    }
    for (const treffer of text.matchAll(SKIZZE_FARBANGABE)) {
      const wert = (treffer[2] ?? treffer[3] ?? '').trim();
      if (!SKIZZE_FARBE.test(wert)) {
        aus.push(`skizzen/${pfad}: ${treffer[1]} „${wert}“ ist kein var(--lfh-…)`);
      }
    }
    if (/<script|<image|<foreignObject|<iframe/i.test(text)) {
      aus.push(`skizzen/${pfad}: nur Zeichnung, kein Skript, Bild oder fremder Inhalt`);
    }
    if (/(?:href|src)\s*=\s*["'](?!#)/i.test(text) || /url\(\s*["']?(?!#)/i.test(text)) {
      aus.push(`skizzen/${pfad}: Verweis nach außen`);
    }
  }
  const quelleDa = new Set(quellen.map((q) => bildZu(q.pfad)));
  for (const bild of bilder) {
    const name = bild.split('/').pop() ?? '';
    if (name.startsWith(SKIZZE) && !name.endsWith('.dunkel.png') && !quelleDa.has(bild)) {
      aus.push(`bilder/${bild}: Skizze ohne Quelle unter skizzen/`);
    }
  }
  return aus;
}

/** Dateien unter `bilder/`, die kein Kapitel zeigt, und alles, was kein PNG ist. */
export function waisen(dateien: readonly string[], kapitel: readonly Kapitel[]): string[] {
  const gezeigt = new Set(
    kapitel.flatMap((k) =>
      bildVerweise(k.text)
        .map((b) => bildPfad(b.ziel))
        .filter((p): p is string => p !== undefined)
        .flatMap((p) => [p, dunklePfad(p)]),
    ),
  );
  return dateien
    .filter((d) => !d.endsWith('.png') || !gezeigt.has(d))
    .map((d) =>
      d.endsWith('.png') ? `bilder/${d}: von keinem Kapitel gezeigt` : `bilder/${d}: kein PNG`,
    );
}

function geladen(): Kapitel[] {
  return readdirSync(KAPITEL_ORDNER)
    .filter((d) => d.endsWith('.md'))
    .map((d) => leseKapitel(d.replace(/\.md$/, ''), readFileSync(join(KAPITEL_ORDNER, d), 'utf8')));
}

/** Alle Dateien unter `docs/anwender/bilder/`, relativ und mit `/` getrennt. */
function bildDateien(): string[] {
  if (!existsSync(BILDER_ORDNER)) return [];
  return (readdirSync(BILDER_ORDNER, { recursive: true }) as string[])
    .map((d) => d.split('\\').join('/'))
    .filter((d) => statSync(join(BILDER_ORDNER, d)).isFile());
}

/** Alle Skizzenquellen unter `docs/anwender/skizzen/` mit Inhalt. */
function skizzenQuellen(): { pfad: string; text: string }[] {
  if (!existsSync(SKIZZEN_ORDNER)) return [];
  return (readdirSync(SKIZZEN_ORDNER, { recursive: true }) as string[])
    .map((d) => d.split('\\').join('/'))
    .filter((d) => statSync(join(SKIZZEN_ORDNER, d)).isFile())
    .map((pfad) => ({ pfad, text: readFileSync(join(SKIZZEN_ORDNER, pfad), 'utf8') }));
}

function dateiGroesse(pfad: string): number | undefined {
  const voll = join(BILDER_ORDNER, pfad);
  return existsSync(voll) ? statSync(voll).size : undefined;
}

describe('Anwenderdokumentation', () => {
  it('jedes Kapitel hat einen lesbaren Kopf, die Reihenfolge ist eindeutig', () => {
    const kapitel = geladen();
    expect(kapitel.length).toBeGreaterThan(0);
    const folge = kapitel.map((k) => k.reihenfolge);
    expect(new Set(folge).size, `Reihenfolge doppelt: ${folge.join(', ')}`).toBe(folge.length);
    const kaputt = kapitel.filter((k) => /: | #/.test(k.titel)).map((k) => k.slug);
    expect(kaputt, 'Titel mit „: “ oder „ #“ ist kein YAML-Wert').toEqual([]);
  });

  it('Quellen, Links und Form stimmen', () => {
    const kapitel = geladen();
    const slugs = new Set(kapitel.map((k) => k.slug));
    const gibtEs = (pfad: string) => existsSync(join(WURZEL, pfad));
    const alle = kapitel.flatMap((k) => befunde(k, slugs, gibtEs).map((b) => `${k.slug}: ${b}`));
    expect(alle).toEqual([]);
  });

  it('jedes Kapitel steht in den vier Abschnitten', () => {
    const alle = geladen().flatMap((k) => gliederungBefunde(k).map((b) => `${k.slug}: ${b}`));
    expect(alle).toEqual([]);
  });

  it('Bilder: eigener Ordner, Alt-Text, Datei da und klein genug, keine Waisen', () => {
    const kapitel = geladen();
    const alle = [
      ...kapitel.flatMap((k) => bildBefunde(k, dateiGroesse).map((b) => `${k.slug}: ${b}`)),
      ...waisen(bildDateien(), kapitel),
    ];
    expect(alle).toEqual([]);
  });

  it('Skizzen: Quelle und Bild gehören zusammen, Farben nur aus den Rollen', () => {
    expect(skizzenBefunde(skizzenQuellen(), bildDateien())).toEqual([]);
  });

  describe('Selbstbeweis: jeder Befund schlägt an', () => {
    const basis: Kapitel = {
      slug: 'a',
      titel: 'A',
      gruppen: ['alle'],
      reihenfolge: 1,
      quellen: ['da'],
      text: [
        '## Überblick',
        '',
        'Siehe [B](b.md), [Netz](https://example.org) und `<code>` sowie',
        '',
        '```',
        '<pre>',
        '## Kein Abschnitt',
        '```',
        '',
        '## Abläufe',
        '',
        '### Etwas tun',
        '',
        '1. „Speichern“ wählen.',
        '',
        '   ![Die Maske](../bilder/a/maske.png)',
        '',
        '## Hintergrund',
        '',
        'Wissen.',
        '',
      ].join('\n'),
    };
    const slugs = new Set(['a', 'b']);
    const gibtEs = (p: string) => p === 'da';
    const groesse = (p: string) =>
      p === 'a/maske.png' || p === 'a/maske.dunkel.png' ? 1000 : undefined;
    const mit = (text: string) => befunde({ ...basis, text }, slugs, gibtEs);
    const bild = (text: string) => bildBefunde({ ...basis, text }, groesse);
    const gliederung = (text: string) => gliederungBefunde({ ...basis, text });

    it('das Muster ist sauber', () => {
      expect(befunde(basis, slugs, gibtEs)).toEqual([]);
      expect(bildBefunde(basis, groesse)).toEqual([]);
      expect(gliederungBefunde(basis)).toEqual([]);
      expect(waisen(['a/maske.png', 'a/maske.dunkel.png'], [basis])).toEqual([]);
      expect(
        gliederung(`${basis.text}\n## Grundlagen und Quellen\n\nFwDV 100.\n`),
        '„Grundlagen und Quellen“ darf stehen',
      ).toEqual([]);
    });

    it('Quellen, Links und Form', () => {
      expect(befunde({ ...basis, quellen: ['weg'] }, slugs, gibtEs)).toEqual([
        'Quelle weg gibt es nicht',
      ]);
      expect(mit('[C](c.md)')).toEqual(['Link c.md: kein solches Kapitel']);
      expect(mit('[B](b.md#abschnitt)')).toHaveLength(1);
      expect(mit('Text <b>fett</b>')).toEqual(['HTML im Text']);
      expect(mit("import X from './x'")).toEqual(['MDX-Import/-Export im Text']);
      expect(mit('![Schirm][verweis]')).toEqual(['Bild nur als ![Alt](../bilder/…), ohne Verweis']);
    });

    it('Bilder', () => {
      expect(bild('![ ](../bilder/a/maske.png)')).toEqual([
        'Bild ../bilder/a/maske.png: Alt-Text fehlt',
      ]);
      expect(bild('![Maske](../bilder/a/fehlt.png)')).toEqual([
        'Bild ../bilder/a/fehlt.png: Datei fehlt',
        'Bild ../bilder/a/fehlt.png: dunkle Fassung a/fehlt.dunkel.png fehlt',
      ]);
      expect(bild('![Maske](../bilder/b/maske.png)')).toEqual([
        'Bild ../bilder/b/maske.png: liegt nicht im eigenen Ordner bilder/a/',
      ]);
      for (const ziel of [
        'maske.png',
        '../bilder/a/maske.jpg',
        '../bilder/a/Maske.png',
        'https://example.org/maske.png',
        '../bilder/a/maske.png "Titel"',
      ]) {
        expect(bild(`![Maske](${ziel})`), ziel).toEqual([
          `Bild ${ziel}: nur ../bilder/a/<name>.png`,
        ]);
      }
      const gross = (p: string) => (p.startsWith('a/maske.') ? 300 * 1024 + 1 : undefined);
      expect(bildBefunde({ ...basis, text: '![Maske](../bilder/a/maske.png)' }, gross)).toEqual([
        'Bild ../bilder/a/maske.png: 301 KB, Grenze 300 KB',
        'Bild a/maske.dunkel.png: 301 KB, Grenze 300 KB',
      ]);
      const nurHell = (p: string) => (p === 'a/maske.png' ? 1000 : undefined);
      expect(bildBefunde({ ...basis, text: '![Maske](../bilder/a/maske.png)' }, nurHell)).toEqual([
        'Bild ../bilder/a/maske.png: dunkle Fassung a/maske.dunkel.png fehlt',
      ]);
      const genau = (p: string) => (p.startsWith('a/maske.') ? 300 * 1024 : undefined);
      expect(bildBefunde({ ...basis, text: '![Maske](../bilder/a/maske.png)' }, genau)).toEqual([]);
      expect(bild('```\n![](egal.png)\n```')).toEqual([]);
    });

    it('Waisen', () => {
      expect(waisen(['a/maske.png', 'a/alt.png'], [basis])).toEqual([
        'bilder/a/alt.png: von keinem Kapitel gezeigt',
      ]);
      expect(waisen(['a/notiz.txt'], [basis])).toEqual(['bilder/a/notiz.txt: kein PNG']);
      expect(waisen(['a/maske.dunkel.png', 'a/alt.dunkel.png'], [basis])).toEqual([
        'bilder/a/alt.dunkel.png: von keinem Kapitel gezeigt',
      ]);
      expect(waisen(['b/maske.png'], [basis])).toEqual([
        'bilder/b/maske.png: von keinem Kapitel gezeigt',
      ]);
    });

    it('Gliederung', () => {
      const ohne = (titel: string) =>
        basis.text.replace(new RegExp(`^## ${titel}$`, 'm'), `## Anderes`);
      expect(gliederung(ohne('Abläufe'))).toHaveLength(1);
      expect(gliederung(ohne('Überblick'))).toHaveLength(1);
      // Vertauscht: Hintergrund vor Abläufen.
      const [vor, rest] = basis.text.split('## Abläufe');
      const [ablaeufe, hintergrund] = rest.split('## Hintergrund');
      expect(gliederung(`${vor}## Hintergrund${hintergrund}\n## Abläufe${ablaeufe}`)).toHaveLength(
        1,
      );
      expect(gliederung(`${basis.text}\n## Mehr\n\nText.\n`)).toHaveLength(1);
      expect(gliederung(`Vorweg.\n\n${basis.text}`)).toEqual(['Text vor „## Überblick“']);
      expect(
        gliederung(basis.text.replace('### Etwas tun\n', 'Nur Text.\n').replace('1. ', '')),
      ).toEqual(['„Abläufe“ ohne Ablauf (### …)']);
      expect(gliederung(basis.text.replace('1. „Speichern“', '„Speichern“'))).toEqual([
        'Ablauf „Etwas tun“: keine nummerierten Schritte',
      ]);
      expect(
        gliederung(
          basis.text.replace(
            '## Hintergrund',
            '   ![Noch eins](../bilder/a/x.png)\n\n## Hintergrund',
          ),
        ),
      ).toEqual(['Ablauf „Etwas tun“: mehr als ein Bild']);
    });

    it('Skizzen im Kapitel', () => {
      const skizze = '![Wer sich meldet](../bilder/a/skizze-melden.png)';
      expect(gliederung(`${basis.text}\n### Melden\n\n${skizze}\n`)).toEqual([]);
      expect(gliederung(basis.text.replace('![Die Maske](../bilder/a/maske.png)', skizze))).toEqual(
        ['Skizze ../bilder/a/skizze-melden.png: nur unter „Hintergrund“'],
      );
      expect(gliederung(`${basis.text}\n### Melden\n\n![Foto](../bilder/a/foto.png)\n`)).toEqual([
        'Bild ../bilder/a/foto.png: unter „Hintergrund“ nur Skizzen, Fotos stehen in den Abläufen',
      ]);
      expect(gliederung(`${basis.text}\n### Melden\n\n${skizze}\n\n${skizze}\n`)).toEqual([
        'Hintergrund „Melden“: mehr als eine Skizze',
      ]);
    });

    it('Skizzenquellen', () => {
      const svg = (inhalt: string) =>
        `<svg><style>.l{stroke:var(--lfh-linie)}</style>${inhalt}</svg>`;
      const paar = ['a/skizze-melden.png', 'a/skizze-melden.dunkel.png'];
      const gut = {
        pfad: 'a/melden.svg',
        text: svg('<path class="l" fill="none" marker-end="url(#spitze)"/>'),
      };
      expect(skizzenBefunde([gut], paar)).toEqual([]);
      expect(skizzenBefunde([gut], [paar[0]])).toEqual([
        'skizzen/a/melden.svg: Bild bilder/a/skizze-melden.png fehlt (pnpm doku:bilder)',
      ]);
      expect(skizzenBefunde([], paar)).toEqual([
        'bilder/a/skizze-melden.png: Skizze ohne Quelle unter skizzen/',
      ]);
      expect(skizzenBefunde([{ pfad: 'a/Melden.svg', text: '' }], [])).toEqual([
        'skizzen/a/Melden.svg: nur <kapitel>/<name>.svg',
      ]);
      const mit = (inhalt: string) =>
        skizzenBefunde([{ pfad: 'a/melden.svg', text: svg(inhalt) }], paar);
      expect(mit('<rect fill="#ffffff"/>')).toEqual([
        'skizzen/a/melden.svg: fill „#ffffff“ ist kein var(--lfh-…)',
      ]);
      expect(mit('<rect style="stroke: rgb(0, 0, 0)"/>')).toEqual([
        'skizzen/a/melden.svg: stroke „rgb(0, 0, 0)“ ist kein var(--lfh-…)',
      ]);
      expect(mit('<text fill="black">x</text>')).toEqual([
        'skizzen/a/melden.svg: fill „black“ ist kein var(--lfh-…)',
      ]);
      expect(mit('<script>alert(1)</script>')).toEqual([
        'skizzen/a/melden.svg: nur Zeichnung, kein Skript, Bild oder fremder Inhalt',
      ]);
      expect(mit('<use href="https://example.org/x.svg#a"/>')).toEqual([
        'skizzen/a/melden.svg: Verweis nach außen',
      ]);
    });
  });
});
