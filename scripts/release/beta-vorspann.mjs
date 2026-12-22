/**
 * Vorspann des Release-Texts einer Beta (LLH-1551): Verweis auf die Beta-Einweisung und deren
 * Tabelle „Bekannte Grenzen“, oben über den Notizen.
 *
 * EINE QUELLE: die Grenzen stehen nur in `docs/betrieb/beta-einweisung.md`, Abschnitt 4. Der
 * Vorspann nimmt die Tabelle von dort, am Stand des Tags; wer eine Grenze ändert, ändert die
 * Einweisung, und die nächste Beta trägt es mit.
 *
 * ZWEI WEGE, DERSELBE TEXT:
 *  - `release.config.mjs` setzt ihn beim Release einer Beta in den Release-Text
 *    (`releaseBodyTemplate`, Platzhalter `@@TAG@@` für den Tag).
 *  - `.github/workflows/release-text.yml` setzt oder erneuert ihn an einem schon veröffentlichten
 *    Beta-Release (CLI unten). Die Marken machen das wiederholbar: ein zweiter Lauf ersetzt den
 *    Block, statt ihn doppelt zu setzen.
 *
 * Selbsttest: `scripts/release/beta-vorspann.test.mjs`.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ANFANG = '<!-- beta-vorspann:anfang -->';
export const ENDE = '<!-- beta-vorspann:ende -->';
export const TAG_PLATZHALTER = '@@TAG@@';
const REPO = 'rubenvitt/lifeline-hub';
const UEBERSCHRIFT = /^## 4\. Bekannte Grenzen/;

export function istBetaTag(tag) {
  return /^v\d+\.\d+\.\d+-beta\.\d+$/.test(tag);
}

/** Die Tabelle aus Abschnitt 4 der Einweisung, ohne Überschrift. */
export function grenzenAus(einweisung) {
  const zeilen = einweisung.split('\n');
  const start = zeilen.findIndex((z) => UEBERSCHRIFT.test(z));
  if (start < 0) throw new Error('Abschnitt „4. Bekannte Grenzen“ fehlt in der Beta-Einweisung.');
  const rest = zeilen.slice(start + 1);
  const ende = rest.findIndex((z) => /^## /.test(z));
  const block = (ende < 0 ? rest : rest.slice(0, ende)).join('\n').trim();
  if (!block.split('\n').some((z) => z.startsWith('|'))) {
    throw new Error('Abschnitt „4. Bekannte Grenzen“ der Beta-Einweisung enthält keine Tabelle.');
  }
  // „siehe oben“ meint in der Einweisung einen früheren Abschnitt; im Release-Text steht darüber
  // nur der Verweis auf die Einweisung.
  return block.replaceAll('siehe oben', 'siehe Einweisung');
}

/** Der Vorspann samt Marken; `tag` darf der Platzhalter sein. */
export function vorspann({ einweisung, tag, repo = REPO }) {
  const text = [
    ANFANG,
    '## Beta',
    '',
    `Vor dem ersten Betrieb die [Beta-Einweisung](https://github.com/${repo}/blob/${tag}/docs/betrieb/beta-einweisung.md) abarbeiten. Bekannte Grenzen dieser Beta (Einweisung, Abschnitt 4):`,
    '',
    grenzenAus(einweisung),
    ENDE,
  ].join('\n');
  // Der Text landet in einer lodash-Vorlage (release.config.mjs): deren Trennzeichen und die
  // ES-Interpolation dürfen nicht darin stehen.
  for (const verboten of ['<%', '%>', '${']) {
    if (text.includes(verboten)) throw new Error(`Der Vorspann enthält „${verboten}“.`);
  }
  return text;
}

/** Setzt den Vorspann über den Text; ein vorhandener Block wird ersetzt. */
export function mitVorspann(text, block) {
  const a = text.indexOf(ANFANG);
  const e = text.indexOf(ENDE);
  let rest = text;
  if (a >= 0 && e > a) rest = text.slice(0, a) + text.slice(e + ENDE.length);
  return `${block}\n\n${rest.replace(/^\s+/, '')}`;
}

/*
 * App Store Connect lehnt das Warnzeichen in „Was testen“ ab (409, LLH-2642), und die Notizen
 * jedes Releases mit Breaking Change tragen es („### ⚠ BREAKING CHANGES“). Ein Tag von vor
 * LLH-2642 gibt den Release-Text ungefiltert an TestFlight; für ihn entfernt der Handstart es
 * auch aus dem Release-Text (`--ohne-warnzeichen`).
 */
export function ohneWarnzeichen(text) {
  return text.replace(/\u26A0\uFE0F?[ \t]?/gu, '');
}

function argumente(argv) {
  const werte = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--ohne-warnzeichen') werte.ohneWarnzeichen = true;
    else if (['--tag', '--einweisung', '--text'].includes(a)) werte[a.slice(2)] = argv[(i += 1)];
    else throw new Error(`Unbekannte Angabe „${a}“.`);
  }
  for (const pflicht of ['tag', 'einweisung', 'text']) {
    if (!werte[pflicht]) throw new Error(`--${pflicht} fehlt.`);
  }
  return werte;
}

/** CLI: neuer Release-Text auf stdout. */
export function hauptprogramm(argv) {
  const { tag, einweisung, text, ohneWarnzeichen: filtern } = argumente(argv);
  if (!istBetaTag(tag)) throw new Error(`„${tag}“ ist kein Beta-Tag (erwartet: vX.Y.Z-beta.N).`);
  const alt = readFileSync(text, 'utf8');
  const neu = mitVorspann(alt, vorspann({ einweisung: readFileSync(einweisung, 'utf8'), tag }));
  return filtern ? ohneWarnzeichen(neu) : neu;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.stdout.write(hauptprogramm(process.argv.slice(2)));
  } catch (fehler) {
    console.error(`FEHLER: ${fehler.message}`);
    process.exit(1);
  }
}
