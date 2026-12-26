import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Die gemeinsame Druckmechanik, geprüft an der CSS-QUELLE (jsdom kennt kein `@media print`).
 * `@page { @bottom-right { … } }` ist verschachtelt, deshalb baut der Parser unten einen Baum.
 * Ob die Regeln im Browser wirken, belegt `e2e/druck-fluss.spec.ts`; hier geht es um die Form:
 * woran die Regeln hängen, was sie NICHT tun (kein `visibility`), und dass das Randfeld keinen
 * freien Text trägt.
 */
const HIER = dirname(fileURLToPath(import.meta.url));
const roh = readFileSync(join(HIER, 'druck.css'), 'utf8');
/** Kommentare tragen Selektorbruchstücke — sie würden jede Behauptung trivial grün färben. */
const css = roh.replace(/\/\*[\s\S]*?\*\//g, '');

const WURZEL = "[data-lfh='druckwurzel']";
/**
 * Merkmal an `<html>`, solange ein Dialog die Seite undurchsichtig verdeckt („Sitzung beendet“,
 * LLH-2206; gesetzt von `useSeiteVerdeckt` in `auth/BenutzerKonfliktDialog.tsx`).
 */
const VERDECKT = 'html[data-lfh-verdeckt]';
/** Maske des verdeckenden Dialogs (`VERDECKT.classNames.mask`). */
const VERDECKT_MASKE = '.lfh-sitzung-beendet-maske';

interface Regel {
  /** Kette der umschließenden At-Regeln, außen zuerst (`['@media print', '@page']`). */
  kontext: string[];
  /** Selektor bzw. Kopf einer verschachtelten At-Regel ohne Block (`@bottom-right`). */
  selektor: string;
  /** Deklarationen, Whitespace normalisiert. */
  koerper: string;
}

/** Zerlegt CSS in Regeln mit ihrem At-Regel-Kontext. Versteht Verschachtelung. */
function zerlege(quelle: string, kontext: string[] = []): Regel[] {
  const regeln: Regel[] = [];
  let i = 0;
  let deklarationen = '';
  while (i < quelle.length) {
    const auf = quelle.indexOf('{', i);
    const zu = quelle.indexOf('}', i);
    if (auf < 0 || (zu >= 0 && zu < auf)) {
      deklarationen += quelle.slice(i);
      break;
    }
    // Alles bis zur öffnenden Klammer: vorangehende Deklarationen (bis zum letzten `;`)
    // und der Kopf des Blocks.
    const vorher = quelle.slice(i, auf);
    const schnitt = vorher.lastIndexOf(';');
    if (schnitt >= 0) deklarationen += vorher.slice(0, schnitt + 1);
    const kopf = vorher
      .slice(schnitt + 1)
      .trim()
      .replace(/\s+/g, ' ');
    let tiefe = 0;
    let ende = auf;
    for (; ende < quelle.length; ende++) {
      if (quelle[ende] === '{') tiefe++;
      else if (quelle[ende] === '}' && --tiefe === 0) break;
    }
    if (tiefe !== 0) throw new Error(`druck.css: unbalancierte Klammern nach „${kopf}"`);
    const innen = quelle.slice(auf + 1, ende);
    if (kopf.startsWith('@')) {
      const kinder = zerlege(innen, [...kontext, kopf]);
      regeln.push(...kinder);
      // Deklarationen direkt in der At-Regel (`@page { margin: … }`) als eigene Regel.
      const eigene = kinder.find((r) => r.selektor === '' && letztes(r.kontext) === kopf);
      if (!eigene && !/\{/.test(innen) && innen.trim()) {
        regeln.push({ kontext: [...kontext, kopf], selektor: '', koerper: norm(innen) });
      }
    } else {
      regeln.push({ kontext, selektor: kopf, koerper: norm(innen) });
    }
    i = ende + 1;
  }
  if (deklarationen.trim() && kontext.length > 0) {
    regeln.push({ kontext, selektor: '', koerper: norm(deklarationen) });
  }
  return regeln;
}

/** Letztes Element — `Array.prototype.at` liegt außerhalb von `lib: ES2020`. */
function letztes<T>(liste: T[]): T | undefined {
  return liste[liste.length - 1];
}

function norm(s: string): string {
  return s.trim().replace(/\s+/g, ' ');
}

/** Einzelselektoren einer Gruppe — Kommas in Klammern (`:is(a, b)`) trennen nicht. */
function einzeln(selektor: string): string[] {
  const teile: string[] = [];
  let tiefe = 0;
  let start = 0;
  for (let i = 0; i < selektor.length; i++) {
    if (selektor[i] === '(') tiefe++;
    else if (selektor[i] === ')') tiefe--;
    else if (selektor[i] === ',' && tiefe === 0) {
      teile.push(selektor.slice(start, i).trim());
      start = i + 1;
    }
  }
  teile.push(selektor.slice(start).trim());
  // Prettier bricht lange Selektoren in Klammern um (`:not(\n  x\n)`) — der Umbruch ist
  // kein Teil des Selektors.
  return teile.map((t) => t.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')).filter(Boolean);
}

const regeln = zerlege(css);
const imDruck = (r: Regel) => r.kontext[0] === '@media print';
const druckRegeln = regeln.filter(
  (r) => imDruck(r) && !r.kontext.some((k) => k.startsWith('@page')),
);

function regelFuer(selektor: string): Regel | undefined {
  return druckRegeln.find((r) => einzeln(r.selektor).includes(selektor));
}

describe('druck.css — Aufbau', () => {
  it('der Parser findet überhaupt Regeln (Selbsttest gegen einen leeren Baum)', () => {
    expect(druckRegeln.length).toBeGreaterThan(5);
    expect(regeln.some((r) => r.kontext.includes('@bottom-right'))).toBe(true);
  });

  it('steht bis auf die Bildschirmregeln des Druckkopfs vollständig im @media print', () => {
    for (const r of regeln.filter((x) => !imDruck(x))) {
      for (const s of einzeln(r.selektor)) {
        expect(s.startsWith('.druckkopf'), `Regel außerhalb @media print: ${s}`).toBe(true);
      }
    }
  });

  it('bindet jede Druckregel bis auf `@page` und die Abdeckung an eine vorhandene Druckwurzel', () => {
    for (const r of druckRegeln) {
      for (const s of einzeln(r.selektor)) {
        // Zweite benannte Ausnahme: unter „Sitzung beendet“ druckt nichts von der Seite, auch
        // ohne Wurzel (unten, „Abdeckung“).
        if (s.startsWith(`${VERDECKT} `)) continue;
        expect(s.includes(WURZEL), `ungebundener Selektor: ${s}`).toBe(true);
      }
    }
  });

  /**
   * `@page` gilt für JEDEN Ausdruck der App, auch ohne Wurzel: die benannte Ausnahme darf nur
   * Seitenrand und Seitenzählung tragen.
   */
  it('die Ausnahme `@page` trägt nur Seitenrand und Seitenzählung', () => {
    const seitenRegeln = regeln.filter((r) => r.kontext.some((k) => k.startsWith('@page')));
    expect(seitenRegeln.map((r) => r.kontext.join(' > ')).sort()).toEqual([
      '@media print > @page',
      '@media print > @page > @bottom-right',
      '@media print > @page uebung > @top-center',
    ]);
    const eigen = seitenRegeln.find((r) => letztes(r.kontext) === '@page')!;
    expect(eigen.koerper).toMatch(/^margin:\s*15mm;?$/);
  });

  /**
   * Übung (LLH-1725, Spec `druck-dokumente`, D8): die benannte Seite „uebung“ trägt am oberen Rand
   * genau das feste Wort, keinen freien Text. Sie gilt nur für eine Wurzel, deren Druckkopf eine
   * Übung meldet; jeder andere Ausdruck bleibt auf der unbenannten Seite.
   */
  it('die benannte Seite „uebung“ trägt nur das feste Wort und hängt an der Wurzel einer Übung', () => {
    const randfeld = regeln.find(
      (r) => r.kontext.join(' > ') === '@media print > @page uebung > @top-center',
    )!;
    expect(randfeld.koerper).toMatch(/^content: 'ÜBUNG';/);
    const zuweisung = regeln.filter((r) => /page:\s*uebung/.test(r.koerper));
    expect(zuweisung.map((r) => r.selektor)).toEqual([
      `${WURZEL}:has([data-lfh='druckkopf'][data-uebung])`,
    ]);
  });

  /**
   * Übung in Firefox und WebKit (LLH-2634): Randfelder zeichnet nur Chromium. Dort trägt die Wurzel
   * einer Übung einen Randstreifen mit dem festen Wort als Hintergrund, der über jede Seite läuft.
   * Er hängt nur unter den beiden Weichen (Chromium bleibt beim Randfeld), nur an der Wurzel einer
   * Übung, nie am Lageplan (Bildmaße über die volle Seitenbreite), und druckt auch ohne
   * „Hintergründe drucken“.
   */
  it('der Übungsstreifen hängt nur in Firefox und WebKit an der Wurzel einer Übung', () => {
    const streifen = druckRegeln.filter((r) => /background-image:/.test(r.koerper));
    expect(streifen).toHaveLength(1);
    const [r] = streifen;
    expect(r.kontext).toEqual([
      '@media print',
      '@supports (-moz-appearance: none) or (hanging-punctuation: first)',
    ]);
    expect(einzeln(r.selektor)).toEqual([
      `${WURZEL}:has([data-lfh='druckkopf'][data-uebung]):not(:has(.lageplan-blatt))`,
    ]);
    // Festes Wort, keine Zeichenkette aus Daten (wie das Randfeld).
    expect(decodeURIComponent(r.koerper)).toMatch(/>ÜBUNG<\/text>/);
    expect(r.koerper).toMatch(/background-repeat:\s*repeat-y\s*!important/);
    expect(r.koerper).toMatch(/padding-left:\s*7mm\s*!important/);
    expect(r.koerper).toMatch(/(^|; )print-color-adjust:\s*exact/);
    expect(r.koerper).toMatch(/(^|; )box-decoration-break:\s*clone/);
  });

  it('fasst `visibility` nirgends an — unsichtbare Knoten belegen weiter Platz', () => {
    expect(css).not.toMatch(/visibility\s*:/);
  });

  it('wird global geladen', () => {
    const main = readFileSync(join(HIER, '..', 'main.tsx'), 'utf8');
    expect(main).toMatch(/import\s+'\.\/druck\/druck\.css';/);
  });
});

describe('druck.css — Mechanik (D1)', () => {
  it('blendet alles außer Wurzel, Vorfahren und Nachfahren per display: none aus', () => {
    const ausblenden = druckRegeln.filter((r) =>
      einzeln(r.selektor).some(
        (s) =>
          s.includes(`body:has(${WURZEL})`) &&
          s.includes(`:not(:has(${WURZEL}))`) &&
          s.includes(`:not(${WURZEL})`) &&
          s.includes(`:not(${WURZEL} *)`),
      ),
    );
    expect(ausblenden, 'keine Ausblende-Regel').toHaveLength(1);
    expect(ausblenden[0].koerper).toMatch(/display:\s*none\s*!important/);
  });

  it('neutralisiert die Vorfahren der Wurzel (Flex, 100vh, Polsterung, Bildlauf)', () => {
    const r = regelFuer(`:has(${WURZEL})`);
    expect(r, 'kein Vorfahren-Neutralisierer').toBeDefined();
    for (const erwartet of [
      /position:\s*static\s*!important/,
      /display:\s*block\s*!important/,
      /margin:\s*0\s*!important/,
      /padding:\s*0\s*!important/,
      /min-height:\s*0\s*!important/,
      /height:\s*auto\s*!important/,
      /overflow:\s*visible\s*!important/,
    ]) {
      expect(r!.koerper).toMatch(erwartet);
    }
  });

  it('erzwingt das helle Farbschema am Dokument, auch aus dem Nachtbetrieb (LLH-1840)', () => {
    // Der Seitenrand außerhalb der Wurzel malt Chromium mit „Hintergrundgrafiken“ in der
    // Canvas-Farbe des Farbschemas (#121212 bei `dark`). Das Vorlauf-Skript und ThemeModeProvider setzen
    // `color-scheme` inline an `<html>`, deshalb `!important`.
    const r = regelFuer(`:has(${WURZEL})`);
    expect(r, 'kein Vorfahren-Neutralisierer').toBeDefined();
    expect(r!.koerper).toMatch(/color-scheme:\s*light\s*!important/);
  });

  it('stellt die Wurzel in den normalen Fluss', () => {
    const r = regelFuer(WURZEL);
    expect(r, 'keine Regel an der Wurzel').toBeDefined();
    expect(r!.koerper).toMatch(/position:\s*static\s*!important/);
    expect(css).not.toMatch(/position:\s*absolute/);
  });

  it('druckt Beschreibung und Hinweis des Seitenkopfs nie, auch nicht ihre leere Hülle', () => {
    const r = regelFuer(`${WURZEL} [data-lfh='seiten-beschreibung']`);
    expect(r, 'keine Regel für die Hülle').toBeDefined();
    expect(r!.koerper).toMatch(/display:\s*none\s*!important/);
    // Der Haken, an dem die Regel hängt.
    const seite = readFileSync(join(HIER, '..', 'components', 'EinsatzSeite.tsx'), 'utf8');
    expect(seite).toContain('data-lfh="seiten-beschreibung"');
  });

  it('setzt Papierfarben im Druckbereich unbedingt', () => {
    const r = regelFuer(`${WURZEL} *`);
    expect(r, 'keine Farbregel').toBeDefined();
    expect(r!.koerper).toMatch(/color:\s*black\s*!important/);
    expect(r!.koerper).toMatch(/background:\s*transparent\s*!important/);
    expect(r!.koerper).toMatch(/box-shadow:\s*none\s*!important/);
  });
});

/**
 * Sitzung beendet (LLH-2206): der Dialog verdeckt die Seite am Bildschirm undurchsichtig, seine
 * Maske ist aber ein Hintergrund und fehlt im Druck ohne „Hintergrundgrafiken“. Solange das
 * Merkmal an `<html>` steht, druckt deshalb weder die App (`#root`) noch eine Druckwurzel noch
 * ein Portal der Seite; nur der verdeckende Dialog bleibt als Hinweis auf dem Blatt.
 */
describe('druck.css — Abdeckung „Sitzung beendet“ (LLH-2206)', () => {
  const verdeckt = druckRegeln.filter((r) =>
    einzeln(r.selektor).some((s) => s.startsWith(`${VERDECKT} `)),
  );

  it('blendet die App und jede Druckwurzel aus, auch eine im Portal', () => {
    for (const sel of [`${VERDECKT} #root`, `${VERDECKT} ${WURZEL}`]) {
      const r = regelFuer(sel);
      expect(r, `keine Regel für ${sel}`).toBeDefined();
      expect(r!.koerper).toMatch(/display:\s*none\s*!important/);
    }
  });

  it('blendet jedes Portal unter body aus, nur nicht den verdeckenden Dialog', () => {
    const sel = `${VERDECKT} body > :not(:has(${VERDECKT_MASKE}))`;
    const r = regelFuer(sel);
    expect(r, `keine Regel für ${sel}`).toBeDefined();
    expect(r!.koerper).toMatch(/display:\s*none\s*!important/);
  });

  it('die Ausnahme trägt nur `display: none`', () => {
    expect(verdeckt.length).toBeGreaterThan(0);
    for (const r of verdeckt) {
      expect(r.koerper, r.selektor).toMatch(/^display:\s*none\s*!important;?$/);
    }
  });

  /**
   * Die Ausblende-Regel der Wurzel träfe sonst auch das Portal des Dialogs: das Blatt bliebe
   * leer, statt den Grund zu nennen.
   */
  it('die Ausblende-Regel der Wurzel ruht unter der Abdeckung', () => {
    const ausblenden = druckRegeln
      .flatMap((r) => einzeln(r.selektor))
      .filter((s) => s.includes(`body:has(${WURZEL})`) && s.includes(`:not(${WURZEL} *)`));
    expect(ausblenden).toHaveLength(1);
    expect(ausblenden[0].startsWith(`html:not([data-lfh-verdeckt]) body:has(${WURZEL})`)).toBe(
      true,
    );
  });
});

describe('druck.css — Umbruchregeln unter der Wurzel', () => {
  const mitDeklaration = (muster: RegExp) =>
    druckRegeln
      .filter((r) => muster.test(r.koerper))
      .flatMap((r) => einzeln(r.selektor))
      .join(' ');

  it('hält Überschriften bei ihrem Text (h1–h6)', () => {
    const sel = mitDeklaration(/break-after:\s*avoid/);
    for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
      expect(sel, `${h} fehlt`).toMatch(new RegExp(`\\b${h}\\b`));
    }
  });

  /**
   * Im ENTWURF ist der Abschnittstitel keine Überschrift; eine Regel nur an h1–h6 ließe dort
   * einen Titel allein am Seitenende stehen.
   */
  it('hält auch den Abschnittstitel des Entwurfs bei seinem Text', () => {
    const sel = mitDeklaration(/break-after:\s*avoid/);
    expect(sel).toContain('.ant-collapse-header');
    expect(sel).toContain('.ant-form-item-label');
  });

  /**
   * LFH-1008: Firefox hält `break-after: avoid` nicht ein. Der Titelblock (Titel und erster
   * Block, `components/markdownTitelbloecke.ts`) bricht nicht — das trägt in allen Engines.
   */
  it('lässt den Titelblock nicht brechen', () => {
    const r = regelFuer(`${WURZEL} [data-lfh='titelblock']`);
    expect(r, 'keine Titelblock-Regel').toBeDefined();
    expect(r!.koerper).toMatch(/break-inside:\s*avoid/);
  });

  /**
   * LFH-1098: um eine kurze Tabelle hält der Titelblock nur in Firefox. In Chromium rückte sonst
   * die ganze Tabelle auf die nächste Seite, wo bisher nur Titel, Kopf und erste Zeile wanderten.
   */
  it('lässt den Titelblock einer Tabelle nur in Firefox nicht brechen', () => {
    const sel = `${WURZEL} [data-lfh='titelblock-tabelle']`;
    const alle = druckRegeln.filter((r) => einzeln(r.selektor).includes(sel));
    expect(alle).toHaveLength(1);
    expect(alle[0].kontext).toContain('@supports (-moz-appearance: none)');
    expect(alle[0].koerper).toMatch(/break-inside:\s*avoid/);
  });

  /**
   * LFH-1124: vor einer langen Tabelle hält ein Deckel Titel, Kopf und erste Zeile in Firefox
   * zusammen (`druck/einsatzbericht/Bloecke.tsx`). Jede Regel dazu steht in der Firefox-Weiche;
   * Chromium und WebKit sehen nur die Kopie mit ihrem `display: none` aus dem Markup.
   */
  describe('Deckel vor einer langen Tabelle, nur in Firefox (LFH-1124)', () => {
    const FIREFOX = '@supports (-moz-appearance: none)';
    const DECKEL = `${WURZEL} [data-lfh='titelblock-deckel']`;
    const MASS = `:is(tr[data-lfh='masszeile'], tr[data-lfh='deckel-erste-zeile'])`;
    const nurFirefox = (sel: string) => {
      const alle = druckRegeln.filter((r) => einzeln(r.selektor).includes(sel));
      expect(alle, `Regeln für ${sel}`).toHaveLength(1);
      expect(alle[0].kontext).toContain(FIREFOX);
      return alle[0].koerper;
    };

    it('der Deckel bricht nicht, liegt über der Tabelle und deckt mit Papiergrund', () => {
      const k = nurFirefox(DECKEL);
      // Im Markup `display: contents`: außerhalb von Firefox ist der Deckel keine Box.
      expect(k).toMatch(/display:\s*block\s*!important/);
      expect(k).toMatch(/break-inside:\s*avoid/);
      expect(k).toMatch(/position:\s*relative/);
      expect(k).toMatch(/z-index:\s*1/);
      // Die Wurzel setzt jeden Grund durchsichtig (`!important`); ohne `exact` ließe der
      // Druckdialog den Grund weg, und der verdeckte Kopf schiene durch.
      expect(k).toMatch(/background:\s*white\s*!important/);
      expect(k).toMatch(/print-color-adjust:\s*exact/);
    });

    it('die Kopie im Deckel erscheint nur im Firefox-Druck', () => {
      expect(nurFirefox(`${WURZEL} [data-lfh='deckel-tabelle']`)).toMatch(
        /display:\s*table\s*!important/,
      );
    });

    it('die echte Tabelle ist um ihre Kopfhöhe unter den Deckel gezogen', () => {
      expect(nurFirefox(`${WURZEL} [data-lfh='unter-deckel']`)).toMatch(
        /margin-top:\s*calc\(-1 \* var\(--druck-kopfhoehe\)\)/,
      );
    });

    it('der Kopf beider Tabellen bricht nicht um: seine Höhe ist gerechnet', () => {
      expect(
        nurFirefox(`${WURZEL} :is([data-lfh='deckel-tabelle'], [data-lfh='unter-deckel']) th`),
      ).toMatch(/white-space:\s*nowrap; line-height:\s*var\(--druck-kopfzeile\)/);
    });

    it('Maßzeilen haben keine Höhe, behalten aber ihre Breite', () => {
      const zelle = nurFirefox(`${WURZEL} ${MASS} > td`);
      expect(zelle).toMatch(/padding-block:\s*0\s*!important/);
      expect(zelle).toMatch(/border:\s*0\s*!important/);
      const huelle = nurFirefox(`${WURZEL} ${MASS} > td > span`);
      expect(huelle).toMatch(/display:\s*block/);
      expect(huelle).toMatch(/height:\s*0/);
      expect(huelle).toMatch(/overflow:\s*hidden/);
      expect(huelle).not.toMatch(/width/);
    });
  });

  /** Auf Papier gibt es keinen Bildlauf: eine lange Codezeile wäre rechts abgeschnitten. */
  it('bricht Codeblöcke im Druck um, statt sie abzuschneiden', () => {
    const r = regelFuer(`${WURZEL} .markdown pre`);
    expect(r, 'keine pre-Regel').toBeDefined();
    expect(r!.koerper).toMatch(/overflow:\s*visible\s*!important/);
    expect(r!.koerper).toMatch(/white-space:\s*pre-wrap\s*!important/);
  });

  /**
   * Der Wert einer Etikett-Wert-Liste (Einsatzbericht, Auftragsblatt, `druck/ZeilenListe.tsx`) ist
   * Freitext bis 2 000 Zeichen. Ein Wort ohne Umbruchstelle weitete die Wertspalte über das Blatt
   * (LLH-1171, Change `ianaw5k1-auftrag-drucken` D5).
   */
  it('bricht den Wert einer Etikett-Wert-Liste auch mitten im Wort um', () => {
    const r = regelFuer(`${WURZEL} dd`);
    expect(r, 'keine dd-Regel').toBeDefined();
    expect(r!.koerper).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it('zerreißt Absätze, Listen, Zitate, Code, Zeilen, Bilder und Abbildungen nicht', () => {
    const sel = mitDeklaration(/break-inside:\s*avoid/);
    for (const el of ['p', 'ul', 'ol', 'blockquote', 'pre', 'tr', 'img', 'figure']) {
      expect(sel, `${el} fehlt`).toMatch(new RegExp(`\\b${el}\\b`));
    }
  });

  /** LFH-1009: ein überlanger ETB-Eintrag rückte sonst auf Seite 2 und ließe Seite 1 leer. */
  it('lässt eine als überlang markierte Zeile samt Absätzen und Listen umbrechen', () => {
    const zeile = `${WURZEL} tr[data-lfh='druck-ueberlang']`;
    for (const sel of [zeile, `${zeile} :is(p, ul, ol, blockquote, pre)`]) {
      const r = regelFuer(sel);
      expect(r, `keine Regel für ${sel}`).toBeDefined();
      expect(r!.koerper).toMatch(/break-inside:\s*auto/);
    }
  });

  it('wiederholt Tabellenköpfe je Seite', () => {
    const r = regelFuer(`${WURZEL} thead`);
    expect(r, 'keine thead-Regel').toBeDefined();
    expect(r!.koerper).toMatch(/display:\s*table-header-group/);
  });

  /** LFH-893: die Funkplan-Tabelle folgt der Fernmeldeskizze als Anlage ab neuer Seite. */
  it('beginnt eine Anlage auf einer neuen Seite', () => {
    const r = regelFuer(`${WURZEL} [data-lfh='druck-anlage']`);
    expect(r, 'keine Anlage-Regel').toBeDefined();
    expect(r!.koerper).toMatch(/break-before:\s*page/);
  });

  /** LFH-1096: in der Mappe der Hilfe beginnt jedes weitere Kapitel auf einer neuen Seite. */
  it('beginnt jedes weitere Kapitel einer Mappe auf einer neuen Seite', () => {
    const r = regelFuer(`${WURZEL} [data-lfh='druck-kapitel'] + [data-lfh='druck-kapitel']`);
    expect(r, 'keine Kapitel-Regel').toBeDefined();
    expect(r!.koerper).toMatch(/break-before:\s*page/);
  });

  it('schreibt break-* statt page-break-*', () => {
    expect(css).not.toMatch(/page-break-/);
  });
});

describe('druck.css — Tabellen des Primitivs (LFH-548, D8)', () => {
  /**
   * Die Neutralisierer der `KatalogTabelle` sind Mechanik, keine Eigenheit einer Seite: jede
   * antd-Tabelle in einer Druckwurzel (Meldebild, Funkplan) braucht sie. Ohne sie wäre der
   * Ausdruck rechts abgeschnitten, der Kopf verrutscht, die Kennungsspalte über dem Text. Ob sie
   * WIRKEN, messen `e2e/meldebild-druck.spec.ts` und `e2e/funkplan-druck.spec.ts`.
   */
  it('lässt Bildlaufcontainer auslaufen und die Tabelle die volle Breite nehmen', () => {
    for (const sel of [`${WURZEL} .ant-table-body`, `${WURZEL} .ant-table-content`]) {
      expect(regelFuer(sel)?.koerper, sel).toMatch(/overflow:\s*visible\s*!important/);
      expect(regelFuer(sel)?.koerper, sel).toMatch(/max-height:\s*none\s*!important/);
    }
    // Beide Hüllen: `.ant-table-body` (mit sticky) und `.ant-table-content` (Druckmodus).
    for (const sel of [`${WURZEL} .ant-table-body table`, `${WURZEL} .ant-table-content table`]) {
      expect(regelFuer(sel)?.koerper, sel).toMatch(/(^|;\s*)width:\s*100%\s*!important/);
      expect(regelFuer(sel)?.koerper, sel).toMatch(/min-width:\s*0\s*!important/);
    }
  });

  it('löst stehende Kopfzeile und fixierte Spalten', () => {
    expect(regelFuer(`${WURZEL} .ant-table-sticky-holder`)?.koerper).toMatch(
      /position:\s*static\s*!important/,
    );
    expect(regelFuer(`${WURZEL} .ant-table-sticky-scroll`)?.koerper).toMatch(
      /display:\s*none\s*!important/,
    );
    for (const sel of [
      `${WURZEL} .ant-table-cell-fix-start`,
      `${WURZEL} .ant-table-cell-fix-end`,
    ]) {
      expect(regelFuer(sel)?.koerper, sel).toMatch(/position:\s*static\s*!important/);
    }
  });

  it('lässt Tabellenzellen auf Papier umbrechen und nimmt antds Messzeile heraus', () => {
    expect(regelFuer(`${WURZEL} .ant-table-cell`)?.koerper).toMatch(
      /overflow-wrap:\s*anywhere\s*!important/,
    );
    expect(regelFuer(`${WURZEL} .ant-table-measure-row`)?.koerper).toMatch(
      /display:\s*none\s*!important/,
    );
  });

  it('blendet die Werkzeugzeile des Primitivs (Spaltenschalter) aus', () => {
    expect(regelFuer(`${WURZEL} [data-lfh='datensicht-werkzeuge']`)?.koerper).toMatch(
      /display:\s*none\s*!important/,
    );
  });
});

describe('druck.css — Seitenzählung (D3)', () => {
  const seite = regeln.filter((r) => r.kontext.some((k) => k.startsWith('@page')));

  it('setzt einen Seitenrand im @page', () => {
    const eigen = seite.find((r) => letztes(r.kontext) === '@page' && r.selektor === '');
    expect(eigen, '@page ohne Deklarationen').toBeDefined();
    expect(eigen!.koerper).toMatch(/margin:/);
  });

  it('zählt im Randfeld mit statischem Text und ohne freien Text', () => {
    const feld = seite.find((r) => letztes(r.kontext) === '@bottom-right');
    expect(feld, 'kein Randfeld @bottom-right').toBeDefined();
    const inhalt = /content:\s*([^;]+);?/.exec(feld!.koerper)?.[1].trim() ?? '';
    expect(inhalt).toContain('counter(page)');
    expect(inhalt).toContain('counter(pages)');
    // Nur feste Zeichenketten und Zähler. Eine `attr()`/`var()`-Quelle wäre freier Text
    // (Org-Name, Einsatz) in einem CSS-String — die Escape-Fläche, die D3 ausschließt.
    const rest = inhalt
      .replace(/counter\((page|pages)\)/g, '')
      .replace(/(["'])(Seite |\s*von\s*)\1/g, '')
      .trim();
    expect(rest, `freier Text im Randfeld: ${inhalt}`).toBe('');
  });
});
