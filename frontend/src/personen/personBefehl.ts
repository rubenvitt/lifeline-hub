import type { MassnahmeArt, PersonAnlass, Sichtungskategorie, Uhs } from '../api/types';
import type { PersonAnlegenEingabe } from '../api/einsatzPerson';
import { PERSON_NAME_MAX } from '../api/eingabegrenzen';
import { istZuLang } from '../components/zeichenGrenze';
import { parseKoordinate } from './koordinate';
import type { AufnahmeModus } from './AufnahmeFelder';

/**
 * Der Parser der Betroffenen-Schnellerfassungszeile. Rein; `personen/BetroffeneZeile.tsx`
 * zeigt nur an, was diese Datei erkennt.
 *
 * ── DIE KÜRZEL ──────────────────────────────────────────────────────────────────────────
 *  · Name          „Nachname, Vorname", ohne Komma nur Nachname. „unbekannt" und „?" heißen:
 *                  kein Name.
 *  · Geschlecht    `m` / `w` / `d` als eigenes Wort, gefolgt vom Alter (`w 34`, `m ~50`)
 *                  oder zusammengeschrieben (`w34`).
 *  · Alter         `34`, `~50` oder `ca 50` (auch `ca. 50`, `circa 50`, `ca50`), 0–120. Das Modell
 *                  kennt nur `alter_geschaetzt`; Tilde und „ca“ sind Schreibhilfe, alle Formen
 *                  landen im selben Feld (LLH-1767).
 *  · Sichtung      `sk1`–`sk4`, `skt` (tot), `sku` (unverletzt), römisch `SKIII` oder
 *                  getrennt `SK III` / `SK 3`. Groß-/Kleinschreibung egal. Dazu die Farbe
 *                  (LLH-1767, {@link SICHTUNG_FARBEN}): `rot`, `gelb`, `grün`/`gruen`, `blau` für
 *                  SK I–IV, außer direkt am Komma des Namens („Grün, Anna“). „schwarz“ und „weiß“
 *                  bewusst nicht: häufige Nachnamen, die sonst als tot bzw. unverletzt anlegten.
 *  · Unfallhilfsstelle  `@` + Bezeichnung (`@Weserstadion`, `@UHS Weserstadion`); `uhs_id`
 *                  geht im SELBEN Anlege-POST mit. Das `@` nimmt die folgenden Wörter bis zur
 *                  nächsten Sichtung, zum nächsten Geschlecht oder zum nächsten `@`/`#`/`!`; Zahlen
 *                  gehören zur Bezeichnung („@UHS 2").
 *  · Anlass        `!` + Kürzel (`!intox`, `!verl`, `!hitze` …, Liste {@link ANLASS_KUERZEL}): der
 *                  Anlass der Hilfeleistung (LLH-1566) im SELBEN POST. Groß-/Kleinschreibung egal,
 *                  „ä“ auch als „ae“.
 *  · Maßnahme      `+` + Kürzel (`+kuehl`, `+wunde`, `+o2` …, Liste {@link MASSNAHME_KUERZEL}), auch
 *                  mehrere, im SELBEN POST (LLH-1572). Groß-/Kleinschreibung egal, „ä“ auch als „ae“.
 *  · Entlassen     `>entl` (auch `>ent`, `>entlassen`): der leichte Fall, versorgt und entlassen
 *                  (LLH-1572, design.md D1/D3): Status `betroffen`, Verbleib „Entlassung“ im selben
 *                  POST. Braucht einen Anlass (`!…`).
 *  · Vermisst      `>verm` (auch `>vermisst`): als vermisst melden (LLH-2302), Status `vermisst`
 *                  im selben POST wie die Maske „Vermisst melden“, also mit demselben Alarm. Eine
 *                  vermisste Person ist nicht angetroffen: Sichtung, Anlass, Maßnahme, Entlassung
 *                  und Unfallhilfsstelle sind dazu Probleme (der Server lehnte sie mit 422 ab).
 *                  Wie die Maske braucht die Meldung mindestens eine Angabe zur Person.
 *  · Koordinate    `#` + Breite/Länge (`#52.2691/9.1342`, `#52,2691/9,1342`) — der Fundort,
 *                  im SELBEN POST als `antreff_lat`/`antreff_lon`, gelesen über
 *                  `personen/koordinate.ts`. Ein `#`-Wort wird nie als Namensteil geschluckt.
 *
 * ── DER NAME IST EIN BLOCK ──────────────────────────────────────────────────────────────
 * Freie Wörter (kein Kürzel) bilden den Namen, aber nur der ERSTE zusammenhängende Block.
 * Jeder weitere Block freier Wörter (etwa „verwirrt“ in „Mann ca 40 rot verwirrt“) ist ein
 * unerkannter Teil und ein Problem (LLH-1767): früher landete er still im Namen.
 *
 * ── UNERKANNTES SPERRT DAS ABSENDEN ─────────────────────────────────────────────────────
 * Doppelte Angaben, ein unbekannter Anlass, eine unbekannte Maßnahme, `>` ohne `entl`/`verm`,
 * `>entl` ohne Anlass, zu `>verm` eine Angabe einer angetroffenen Person oder gar keine, ein Alter außerhalb 0–120, ein Name oder Vorname über `PERSON_NAME_MAX`
 * (LLH-1329), ein unbrauchbares `#`, ein `@` ohne Bezeichnung und eine nicht eindeutige UHS
 * sowie ein nicht verstandener Wortblock erzeugen je ein PROBLEM, und dann wird nicht gesendet: ein halb
 * verstandener Befehl legte eine Person mit falscher Sichtung oder in der falschen UHS an.
 */

export type BefehlTeil =
  | { art: 'name'; text: string; name: string | null; vorname: string | null }
  | { art: 'geschlecht'; text: string; wert: GeschlechtWert; alter?: number }
  | { art: 'alter'; text: string; wert: number }
  | { art: 'sichtung'; text: string; wert: Sichtungskategorie }
  | { art: 'anlass'; text: string; wert: PersonAnlass }
  | { art: 'massnahme'; text: string; wert: MassnahmeArt }
  | { art: 'entlassen'; text: string }
  | { art: 'vermisst'; text: string }
  | { art: 'uhs'; text: string; suche: string }
  | { art: 'koordinate'; text: string; lat: number; lon: number }
  | { art: 'unerkannt'; text: string; grund: string };

export type GeschlechtWert = 'maennlich' | 'weiblich' | 'divers';

interface PersonBefehl {
  /** Erkannte Teile in Eingabereihenfolge (der Name als EIN Teil an seiner ersten Stelle). */
  teile: BefehlTeil[];
  /** Die Felder der Anlage — ohne `uhs_id`, die braucht die UHS-Liste ({@link loeseBefehl}). */
  eingabe: Pick<
    PersonAnlegenEingabe,
    | 'name'
    | 'vorname'
    | 'geschlecht'
    | 'alter_geschaetzt'
    | 'sichtung'
    | 'anlass'
    | 'antreff_lat'
    | 'antreff_lon'
    | 'massnahmen'
    | 'entlassen'
    | 'status'
  >;
  /** Suchtext hinter `@`, oder `null`. */
  uhsSuche: string | null;
  /** Gründe, aus denen nicht gesendet wird. */
  probleme: string[];
  /** Nichts eingegeben (nur Leerraum). */
  leer: boolean;
}

const GESCHLECHT: Record<string, GeschlechtWert> = {
  m: 'maennlich',
  w: 'weiblich',
  d: 'divers',
};

/** Kurzform für Anzeige und Quittung — Umkehrung von {@link GESCHLECHT}. */
export const GESCHLECHT_KURZ: Record<string, string> = {
  maennlich: 'm',
  weiblich: 'w',
  divers: 'd',
  unbekannt: '?',
};

const ROEMISCH: Record<string, Sichtungskategorie> = {
  i: 'sk1',
  ii: 'sk2',
  iii: 'sk3',
  iv: 'sk4',
  '1': 'sk1',
  '2': 'sk2',
  '3': 'sk3',
  '4': 'sk4',
  t: 'tot',
  u: 'unverletzt',
};

/**
 * Die Farben der Sichtung (BBK) als eigenes Wort (LLH-1767). Die Legende der Schnellerfassung
 * liest sie von hier. „schwarz“ (tot) und „weiß“ fehlen absichtlich, siehe Kopf.
 */
export const SICHTUNG_FARBEN: readonly { farbe: string; kategorie: Sichtungskategorie }[] = [
  { farbe: 'rot', kategorie: 'sk1' },
  { farbe: 'gelb', kategorie: 'sk2' },
  { farbe: 'grün', kategorie: 'sk3' },
  { farbe: 'blau', kategorie: 'sk4' },
];

const FARBE_NACH_WORT: ReadonlyMap<string, Sichtungskategorie> = new Map([
  ...SICHTUNG_FARBEN.map((f) => [f.farbe, f.kategorie] as const),
  ['gruen', 'sk3'],
]);

/**
 * Die Sichtungen mit Buchstabe statt Ziffer. Die Hinweiszeile der Schnellerfassung liest ihre
 * Auflösung („skt = tot“) von hier, damit Hinweis und Erkennung nicht auseinanderlaufen
 * (LFH-948).
 */
export const SICHTUNG_BUCHSTABEN: readonly { kuerzel: string; kategorie: Sichtungskategorie }[] = (
  ['t', 'u'] as const
).map((b) => ({ kuerzel: `sk${b}`, kategorie: ROEMISCH[b] }));

/**
 * Die Kürzel des Anlasses (LLH-1566) hinter `!`, je Anlass das erste zuerst: die Hinweiszeile der
 * Schnellerfassung zeigt es, damit Hinweis und Erkennung aus einer Quelle kommen (wie
 * {@link SICHTUNG_BUCHSTABEN}).
 */
export const ANLASS_KUERZEL: Readonly<Record<PersonAnlass, readonly string[]>> = {
  verletzung: ['verl', 'verletzung', 'trauma'],
  internistisch: ['intern', 'internistisch'],
  neurologisch: ['neuro', 'neurologisch'],
  intoxikation: ['intox', 'intoxikation'],
  hitze_kaelte: ['hitze', 'kaelte'],
  allergie: ['allergie', 'stich'],
  psychisch: ['psych', 'psychisch'],
  sonstiges: ['sonst', 'sonstiges'],
};

const ANLASS_NACH_KUERZEL: ReadonlyMap<string, PersonAnlass> = new Map(
  (Object.entries(ANLASS_KUERZEL) as [PersonAnlass, readonly string[]][]).flatMap(([a, ks]) =>
    ks.map((k) => [k, a] as const),
  ),
);

/**
 * Die Kürzel der Maßnahmen (LLH-1572) hinter `+`, je Maßnahme das erste zuerst: die Hinweiszeile
 * der Schnellerfassung zeigt es (eine Quelle wie {@link ANLASS_KUERZEL}).
 */
export const MASSNAHME_KUERZEL: Readonly<Record<MassnahmeArt, readonly string[]>> = {
  blutstillung: ['blut', 'blutstillung'],
  zugang: ['zugang'],
  infusion: ['inf', 'infusion'],
  sauerstoff: ['o2', 'sauerstoff'],
  atemweg: ['atemweg'],
  analgesie: ['analgesie'],
  immobilisation: ['immo', 'immobilisation'],
  waermeerhalt: ['waerme', 'waermeerhalt'],
  dekontamination: ['deko', 'dekontamination'],
  wundversorgung: ['wunde', 'wundversorgung', 'pflaster'],
  kuehlung: ['kuehl', 'kuehlung'],
  lagerung: ['lager', 'lagerung'],
  betreuung_gespraech: ['betr', 'betreuung', 'gespraech'],
};

const MASSNAHME_NACH_KUERZEL: ReadonlyMap<string, MassnahmeArt> = new Map(
  (Object.entries(MASSNAHME_KUERZEL) as [MassnahmeArt, readonly string[]][]).flatMap(([m, ks]) =>
    ks.map((k) => [k, m] as const),
  ),
);

/** Maßnahme aus einem `+`-Wort (`+kuehl`, `+Kühlung`) — sonst `null`. */
export function massnahmeAus(wort: string): MassnahmeArt | null {
  const kuerzel = wort.slice(1).toLowerCase().replace(/ä/g, 'ae');
  return MASSNAHME_NACH_KUERZEL.get(kuerzel) ?? null;
}

/** Die Kürzel der Entlassung hinter `>` (LLH-1572), das erste zeigt die Hinweiszeile. */
export const ENTLASSEN_KUERZEL: readonly string[] = ['entl', 'ent', 'entlassen'];

/** Die Kürzel der Vermisstmeldung hinter `>` (LLH-2302), das erste zeigt die Legende. */
export const VERMISST_KUERZEL: readonly string[] = ['verm', 'vermisst'];

/** Anlass aus einem `!`-Wort (`!intox`, `!Kälte`) — sonst `null`. */
export function anlassAus(wort: string): PersonAnlass | null {
  const kuerzel = wort.slice(1).toLowerCase().replace(/ä/g, 'ae');
  return ANLASS_NACH_KUERZEL.get(kuerzel) ?? null;
}

const ALTER_MUSTER = /^(?:~|ca\.?|circa)?(\d{1,3})$/i;
/** „ca“ als eigenes Wort vor der Zahl („ca 40“). */
const CA_MUSTER = /^(?:ca\.?|circa)$/i;
const GESCHLECHT_ALTER_MUSTER = /^([mwd])(~?\d{1,3})$/i;
const SK_EIN_WORT = /^sk(i{1,3}|iv|[1-4tu])$/i;

/** Liest ein Alterswort; `null`, wenn es keines ist; `NaN`, wenn außerhalb 0–120. */
function alterAus(wort: string): number | null {
  const m = ALTER_MUSTER.exec(wort);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 120 ? n : Number.NaN;
}

/**
 * Alter ab Wort `i`: ein Wort (`34`, `~50`, `ca40`) oder das Paar „ca 40“. `null`, wenn dort
 * keines steht; `wert` ist `NaN` außerhalb 0–120.
 */
function alterAb(
  woerter: readonly string[],
  i: number,
): { wert: number; text: string; woerter: number } | null {
  const wort = woerter[i];
  if (wort == null) return null;
  const ein = alterAus(wort);
  if (ein != null) return { wert: ein, text: wort, woerter: 1 };
  const zahl = woerter[i + 1];
  if (CA_MUSTER.test(wort) && zahl != null && /^\d{1,3}$/.test(zahl)) {
    return { wert: alterAus(zahl) as number, text: `${wort} ${zahl}`, woerter: 2 };
  }
  return null;
}

/**
 * Farbe als Sichtung (`rot` …) — sonst `null`. Am Komma gehört das Wort zum Namen: direkt
 * davor („Grün, Anna“) oder direkt dahinter („Meier, Rot“).
 */
function farbeAus(
  wort: string,
  vorher: string | undefined,
  naechstes: string | undefined,
): Sichtungskategorie | null {
  const wert = FARBE_NACH_WORT.get(wort.toLowerCase());
  if (wert == null) return null;
  if (vorher?.endsWith(',') || naechstes?.startsWith(',')) return null;
  return wert;
}

/** Sichtung aus einem Wort (`sk3`, `SKIII`) — sonst `null`. */
function sichtungAus(wort: string): Sichtungskategorie | null {
  const m = SK_EIN_WORT.exec(wort);
  return m ? (ROEMISCH[m[1].toLowerCase()] ?? null) : null;
}

/**
 * Beendet dieses Wort einen `@`-Suchtext? Sichtung (auch als Farbe), Geschlecht (auch `w34`),
 * `@`, `#`, `!`, `+`, `>`. Eine
 * NACKTE Zahl nicht: „UHS 2" ist üblich, und ein Alter steht hinter dem Geschlecht.
 */
function beendetUhsSuche(wort: string, naechstes: string | undefined): boolean {
  const klein = wort.toLowerCase();
  if (sichtungAus(wort) != null) return true;
  if (klein === 'sk' && naechstes != null && ROEMISCH[naechstes.toLowerCase()] != null) return true;
  if (GESCHLECHT[klein] != null) return true;
  if (GESCHLECHT_ALTER_MUSTER.test(wort)) return true;
  if (FARBE_NACH_WORT.has(klein)) return true;
  return ['@', '#', '!', '+', '>'].some((z) => wort.startsWith(z));
}

/** „Nachname, Vorname" → Teile; `unbekannt`/`?` → kein Name. */
export function nameAus(text: string): { name: string | null; vorname: string | null } {
  const roh = text.trim();
  if (roh === '' || /^(unbekannt|\?)$/i.test(roh)) return { name: null, vorname: null };
  const komma = roh.indexOf(',');
  if (komma < 0) return { name: roh, vorname: null };
  const name = roh.slice(0, komma).trim();
  const vorname = roh.slice(komma + 1).trim();
  return { name: name === '' ? null : name, vorname: vorname === '' ? null : vorname };
}

export function parsePersonBefehl(eingabe: string): PersonBefehl {
  const woerter = eingabe
    .trim()
    .split(/\s+/)
    .filter((w) => w !== '');
  const teile: BefehlTeil[] = [];
  const probleme: string[] = [];
  /** Blöcke freier Wörter: der erste ist der Name, jeder weitere unerkannt. */
  const bloecke: { teilIndex: number; woerter: string[]; letztesWort: number }[] = [];
  let sichtung: Sichtungskategorie | undefined;
  let anlass: PersonAnlass | undefined;
  let geschlecht: GeschlechtWert | undefined;
  let alter: number | undefined;
  let uhsSuche: string | null = null;
  let koordinate: { lat: number; lon: number } | undefined;
  const massnahmen: MassnahmeArt[] = [];
  let entlassen = false;
  /** Das `>verm`-Wort (LLH-2302), sonst `null`. */
  let vermisst: string | null = null;
  /** Wörter, die eine vermisste Person nicht tragen kann, in Eingabereihenfolge. */
  const nurAngetroffen: string[] = [];

  const setzeSichtung = (wert: Sichtungskategorie, text: string) => {
    if (sichtung != null) {
      teile.push({ art: 'unerkannt', text, grund: 'Sichtung doppelt' });
      probleme.push(`Sichtung doppelt angegeben („${text}")`);
      return;
    }
    sichtung = wert;
    nurAngetroffen.push(text);
    teile.push({ art: 'sichtung', text, wert });
  };
  const setzeAlter = (wert: number, text: string): boolean => {
    if (Number.isNaN(wert)) {
      probleme.push(`Alter außerhalb 0–120 („${text}")`);
      return false;
    }
    if (alter != null) {
      probleme.push(`Alter doppelt angegeben („${text}")`);
      return false;
    }
    alter = wert;
    return true;
  };

  for (let i = 0; i < woerter.length; i++) {
    const wort = woerter[i];
    const klein = wort.toLowerCase();
    const naechstes = woerter[i + 1];
    const vorher = woerter[i - 1];

    if (wort.startsWith('#')) {
      const k = parseKoordinate(wort);
      if (!k.ok) {
        teile.push({ art: 'unerkannt', text: wort, grund: k.grund });
        probleme.push(`Koordinate unbrauchbar („${wort}": ${k.grund})`);
      } else if (koordinate != null) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Koordinate doppelt' });
        probleme.push(`Koordinate doppelt angegeben („${wort}")`);
      } else {
        koordinate = { lat: k.lat, lon: k.lon };
        teile.push({ art: 'koordinate', text: wort, lat: k.lat, lon: k.lon });
      }
      continue;
    }

    if (wort.startsWith('!')) {
      const wert = anlassAus(wort);
      if (wert == null) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Anlass unbekannt' });
        probleme.push(`Unbekannter Anlass („${wort}")`);
      } else if (anlass != null) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Anlass doppelt' });
        probleme.push(`Anlass doppelt angegeben („${wort}")`);
      } else {
        anlass = wert;
        nurAngetroffen.push(wort);
        teile.push({ art: 'anlass', text: wort, wert });
      }
      continue;
    }

    if (wort.startsWith('+')) {
      const wert = massnahmeAus(wort);
      if (wert == null) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Maßnahme unbekannt' });
        probleme.push(`Unbekannte Maßnahme („${wort}")`);
      } else if (massnahmen.includes(wert)) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Maßnahme doppelt' });
        probleme.push(`Maßnahme doppelt angegeben („${wort}")`);
      } else {
        massnahmen.push(wert);
        nurAngetroffen.push(wort);
        teile.push({ art: 'massnahme', text: wort, wert });
      }
      continue;
    }

    if (wort.startsWith('>')) {
      if (VERMISST_KUERZEL.includes(klein.slice(1))) {
        if (vermisst != null) {
          teile.push({ art: 'unerkannt', text: wort, grund: 'Vermisst doppelt' });
          probleme.push(`Vermisst doppelt angegeben („${wort}“)`);
        } else {
          vermisst = wort;
          teile.push({ art: 'vermisst', text: wort });
        }
      } else if (!ENTLASSEN_KUERZEL.includes(klein.slice(1))) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Verbleib unbekannt' });
        probleme.push(`Unbekannter Verbleib („${wort}")`);
      } else if (entlassen) {
        teile.push({ art: 'unerkannt', text: wort, grund: 'Entlassung doppelt' });
        probleme.push(`Entlassung doppelt angegeben („${wort}")`);
      } else {
        entlassen = true;
        nurAngetroffen.push(wort);
        teile.push({ art: 'entlassen', text: wort });
      }
      continue;
    }

    if (wort.startsWith('@')) {
      const suchWoerter = [wort.slice(1)];
      while (i + 1 < woerter.length && !beendetUhsSuche(woerter[i + 1], woerter[i + 2])) {
        suchWoerter.push(woerter[++i]);
      }
      const suche = suchWoerter.join(' ').trim();
      const text = `@${suche}`;
      if (suche === '') {
        teile.push({ art: 'unerkannt', text: '@', grund: 'Unfallhilfsstelle fehlt' });
        probleme.push('„@" ohne Bezeichnung der Unfallhilfsstelle');
      } else if (uhsSuche != null) {
        teile.push({ art: 'unerkannt', text, grund: 'Unfallhilfsstelle doppelt' });
        probleme.push(`Unfallhilfsstelle doppelt angegeben („${text}")`);
      } else {
        uhsSuche = suche;
        nurAngetroffen.push(text);
        teile.push({ art: 'uhs', text, suche });
      }
      continue;
    }

    const skEin = sichtungAus(wort);
    if (skEin != null) {
      setzeSichtung(skEin, wort);
      continue;
    }
    if (klein === 'sk' && naechstes != null && ROEMISCH[naechstes.toLowerCase()] != null) {
      setzeSichtung(ROEMISCH[naechstes.toLowerCase()], `${wort} ${naechstes}`);
      i++;
      continue;
    }

    const farbe = farbeAus(wort, vorher, naechstes);
    if (farbe != null) {
      setzeSichtung(farbe, wort);
      continue;
    }

    const zusammen = GESCHLECHT_ALTER_MUSTER.exec(wort);
    const geschlechtWort = zusammen ? zusammen[1].toLowerCase() : klein;
    if (GESCHLECHT[geschlechtWort] != null) {
      // Zusammengeschrieben (`w34`) oder als Paar (`w 34`, `m ca 40`); das Alter hängt am Teil.
      const folgend = zusammen ? null : alterAb(woerter, i + 1);
      const alterWert = zusammen ? alterAus(zusammen[2]) : (folgend?.wert ?? null);
      const text = zusammen ? wort : folgend != null ? `${wort} ${folgend.text}` : wort;
      if (folgend != null) i += folgend.woerter;
      if (geschlecht != null) {
        teile.push({ art: 'unerkannt', text, grund: 'Geschlecht doppelt' });
        probleme.push(`Geschlecht doppelt angegeben („${text}")`);
        continue;
      }
      geschlecht = GESCHLECHT[geschlechtWort];
      const alterOk = alterWert != null && setzeAlter(alterWert, text);
      teile.push({
        art: 'geschlecht',
        text,
        wert: geschlecht,
        ...(alterOk ? { alter: alterWert } : {}),
      });
      continue;
    }

    const alterTeil = alterAb(woerter, i);
    if (alterTeil != null) {
      const { wert, text } = alterTeil;
      i += alterTeil.woerter - 1;
      if (setzeAlter(wert, text)) teile.push({ art: 'alter', text, wert });
      else teile.push({ art: 'unerkannt', text, grund: 'Alter ungültig' });
      continue;
    }

    const block = bloecke[bloecke.length - 1];
    if (block != null && block.letztesWort === i - 1) {
      block.woerter.push(wort);
      block.letztesWort = i;
    } else {
      // Platzhalter an der Stelle des Blocks; Name oder Unerkanntes wird er unten.
      bloecke.push({ teilIndex: teile.length, woerter: [wort], letztesWort: i });
      teile.push({ art: 'unerkannt', text: wort, grund: '' });
    }
  }

  for (const weiterer of bloecke.slice(1)) {
    const text = weiterer.woerter.join(' ');
    teile[weiterer.teilIndex] = { art: 'unerkannt', text, grund: 'Nicht verstanden' };
    probleme.push(`„${text}" nicht verstanden`);
  }
  const namensBlock = bloecke[0];
  const namensText = namensBlock?.woerter.join(' ') ?? '';
  const { name, vorname } = nameAus(namensText);
  // Grenze des Servers (LLH-1329) vor Senden und Warteschlange; gekürzt wird nie.
  if (istZuLang(name, PERSON_NAME_MAX)) {
    probleme.push(`Name darf höchstens ${PERSON_NAME_MAX} Zeichen lang sein`);
  }
  if (istZuLang(vorname, PERSON_NAME_MAX)) {
    probleme.push(`Vorname darf höchstens ${PERSON_NAME_MAX} Zeichen lang sein`);
  }
  if (namensBlock != null) {
    teile[namensBlock.teilIndex] = { art: 'name', text: namensText, name, vorname };
  }
  // Ohne Anlass zählt der leichte Fall weder im Lagebild noch im Bericht (design.md D3).
  if (entlassen && anlass == null && vermisst == null) {
    probleme.push('Entlassung ohne Anlass („!…“ fehlt)');
  }
  if (vermisst != null) {
    // Eine vermisste Person ist nicht angetroffen (LLH-2302): der Server lehnte jede dieser
    // Angaben mit 422 ab. Genannt wird, was weg muss, nicht still verworfen.
    for (const text of nurAngetroffen) probleme.push(`„${text}“ geht nicht mit vermisst`);
    // Wie die Maske (LLH-1765, `hatVermisstAngabe`): mindestens eine Angabe zur Person.
    if (
      name == null &&
      vorname == null &&
      geschlecht == null &&
      alter == null &&
      koordinate == null
    ) {
      probleme.push('Vermisstmeldung ohne Angabe zur Person');
    }
  }

  return {
    teile,
    eingabe: {
      ...(name != null ? { name } : {}),
      ...(vorname != null ? { vorname } : {}),
      ...(geschlecht != null ? { geschlecht } : {}),
      ...(alter != null ? { alter_geschaetzt: alter } : {}),
      ...(sichtung != null ? { sichtung } : {}),
      ...(anlass != null ? { anlass } : {}),
      ...(koordinate != null ? { antreff_lat: koordinate.lat, antreff_lon: koordinate.lon } : {}),
      ...(massnahmen.length > 0 ? { massnahmen } : {}),
      // Der leichte Fall legt `betroffen` an, ohne Sichtung (design.md D5).
      ...(entlassen ? { entlassen: true, status: 'betroffen' as const } : {}),
      // Vermisst (LLH-2302): derselbe Status wie aus der Maske „Vermisst melden“.
      ...(vermisst != null ? { status: 'vermisst' as const } : {}),
    },
    uhsSuche,
    probleme,
    leer: woerter.length === 0,
  };
}

/** Wählbar ist eine UHS, die nicht aufgelöst und nicht storniert ist. */
function istWaehlbareUhs(u: Pick<Uhs, 'status' | 'storniert_at'>): boolean {
  return u.status !== 'aufgeloest' && !u.storniert_at;
}

type UhsAufloesung = { uhs: Uhs } | { problem: string };

/**
 * `@`-Suchtext → Unfallhilfsstelle. Nur ein EINDEUTIGER Treffer gilt: zuerst exakt (mit oder
 * ohne „UHS"), dann als Teilwort. Mehrdeutig oder unbekannt → Problem, kein Raten. `gesperrt`
 * (LLH-2525, `zielmodulGrund`): ohne Schreibrecht in der UHS ist jedes `@` ein Problem mit
 * diesem Grund — die Anlage mit `uhs_id` lehnte der Server ab.
 */
export function loeseUhsAuf(
  suche: string,
  liste: readonly Uhs[],
  gesperrt?: string,
): UhsAufloesung {
  if (gesperrt) return { problem: gesperrt };
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/^uhs\s+/, '')
      .trim();
  const s = norm(suche);
  const kandidaten = liste.filter(istWaehlbareUhs);
  const exakt = kandidaten.filter((u) => norm(u.bezeichnung) === s);
  if (exakt.length === 1) return { uhs: exakt[0] };
  const teil = kandidaten.filter((u) => norm(u.bezeichnung).includes(s));
  if (teil.length === 1) return { uhs: teil[0] };
  if (teil.length === 0) return { problem: `Keine Unfallhilfsstelle „${suche}"` };
  return { problem: `„${suche}" ist mehrdeutig (${teil.length} Unfallhilfsstellen)` };
}

type BefehlErgebnis =
  { ok: true; eingabe: PersonAnlegenEingabe; uhs: Uhs | null } | { ok: false; probleme: string[] };

/**
 * Befehl + UHS-Liste → Anlage oder Probleme. Leere Eingabe ist KEIN Problem, sondern „noch
 * nichts": `ok: false` ohne Grund. `uhsGesperrt` wie bei {@link loeseUhsAuf}.
 */
export function loeseBefehl(
  befehl: PersonBefehl,
  uhsListe: readonly Uhs[],
  uhsGesperrt?: string,
): BefehlErgebnis {
  if (befehl.leer) return { ok: false, probleme: [] };
  const probleme = [...befehl.probleme];
  let uhs: Uhs | null = null;
  if (befehl.uhsSuche != null) {
    const a = loeseUhsAuf(befehl.uhsSuche, uhsListe, uhsGesperrt);
    if ('problem' in a) probleme.push(a.problem);
    else uhs = a.uhs;
  }
  if (probleme.length > 0) return { ok: false, probleme };
  return {
    ok: true,
    eingabe: { ...befehl.eingabe, ...(uhs ? { uhs_id: uhs.id } : {}) },
    uhs,
  };
}

/**
 * Was „Maske“ in der Kurzeingabe in die Maske „Betroffene erfassen“ mitnimmt (LLH-2420, B5):
 * die Angaben, die die Maske als Feld hat. Maßnahmen, Entlassung und UHS hat sie nicht; sie
 * bleiben im Feld der Kurzeingabe stehen. Die Koordinate geht als Punkt mit, die Maske macht
 * daraus den Fundort.
 */
export interface MaskenVorbelegung {
  name?: string;
  vorname?: string;
  geschlecht?: PersonAnlegenEingabe['geschlecht'];
  alter_geschaetzt?: number;
  sichtung?: Sichtungskategorie;
  anlass?: PersonAnlass;
  punkt?: { lat: number; lon: number };
}

/**
 * Welche Maske „Maske“ öffnet (LLH-2302): mit `>verm` „Vermisst melden“, sonst „Betroffene
 * erfassen“.
 */
export function befehlModus(befehl: PersonBefehl): AufnahmeModus {
  return befehl.eingabe.status === 'vermisst' ? 'vermisst' : 'erfassen';
}

/**
 * Rein: die erkannten Teile eines Befehls als Vorbelegung der Maske (auch mit Problemen). Für
 * „Vermisst melden“ ohne Sichtung und Anlass: die Maske hat dort keine Felder dafür.
 */
export function befehlZuVorbelegung(befehl: PersonBefehl): MaskenVorbelegung {
  const e = befehl.eingabe;
  const vermisst = befehlModus(befehl) === 'vermisst';
  const v: MaskenVorbelegung = {};
  if (e.name) v.name = e.name;
  if (e.vorname) v.vorname = e.vorname;
  if (e.geschlecht) v.geschlecht = e.geschlecht;
  if (e.alter_geschaetzt != null) v.alter_geschaetzt = e.alter_geschaetzt;
  if (e.sichtung && !vermisst) v.sichtung = e.sichtung;
  if (e.anlass && !vermisst) v.anlass = e.anlass;
  if (e.antreff_lat != null && e.antreff_lon != null) {
    v.punkt = { lat: e.antreff_lat, lon: e.antreff_lon };
  }
  return v;
}
