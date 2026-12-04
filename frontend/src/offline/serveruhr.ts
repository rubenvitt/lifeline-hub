import dayjs, { type Dayjs } from 'dayjs';
import { sicherEntfernen, sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';

/**
 * Versatz der Geräteuhr zur Serveruhr (LFH-705,
 * `openspec/changes/archive/2026-10-01-lfh-705-serveruhr-versatz-offline/design.md`).
 *
 * Eine offline vorgemerkte Meldung trägt ihren Erfassungszeitpunkt. Nach der Geräteuhr
 * gestempelt, scheiterte sie auf einem vorgehenden Gerät am Zukunftsriegel des Servers oder
 * verdrängte eine neuere Meldung. Deshalb liest jede eigene API-Antwort ihren `Date`-Header
 * hier ein (D2), und `serverJetzt()` rechnet die Geräteuhr auf die Serveruhr um.
 */

const SCHLUESSEL = 'lifeline-serveruhr';
/** Unter dieser Abweichung ist die Korrektur Messrauschen (Sekundenauflösung von `Date`), D3. */
const RAUSCHGRENZE_MS = 5_000;
/** Wie lange eine Messung gilt, dieselbe Frist wie die Offline-Identität (D4). */
const HALTBARKEIT_MS = 24 * 60 * 60 * 1000;
/**
 * Geschrieben wird nur, wenn die gespeicherte Messung um mehr als das abweicht oder älter ist
 * (LFH-942, design.md D4). Jede Schreibung weckt alle anderen Tabs mit einem `storage`-Ereignis;
 * im Tab gilt jede Messung ohnehin sofort.
 */
const SCHREIBSCHWELLE_MS = 1_000;
const SCHREIBALTER_MS = 10 * 60 * 1000;

interface Messung {
  /** Serveruhr minus Geräteuhr. */
  versatzMs: number;
  /** Geräteuhr beim Empfang der gemessenen Antwort. */
  gemessenAt: number;
}

let imSpeicher: Messung | null = null;

/**
 * Darf der Browser diese Antwort ohne Rückfrage aus seinem Cache liefern? Dann ist ihr `Date`
 * so alt wie der Cache-Eintrag und taugt nicht als Uhr. Der Browser hält die Header des
 * Eintrags mit, also gibt die Antwort selbst Auskunft. Eine 304-Revalidierung frischt `Date` auf.
 */
function darfFrischAusCache(kopf: Headers): boolean {
  const cc = (kopf.get('Cache-Control') ?? '').toLowerCase();
  if (/\bno-(?:cache|store)\b/.test(cc)) return false;
  if (/\bimmutable\b/.test(cc)) return true;
  const alter = [...cc.matchAll(/\b(?:max-age|s-maxage)\s*=\s*"?(\d+)/g)].map((m) => Number(m[1]));
  // max-age schlägt Expires; Last-Modified gibt nur ohne max-age heuristische Frische.
  if (alter.length > 0) return alter.some((s) => s > 0);
  return kopf.has('Expires') || kopf.has('Last-Modified');
}

function gueltig(m: unknown): m is Messung {
  if (typeof m !== 'object' || m === null) return false;
  const { versatzMs, gemessenAt } = m as Record<string, unknown>;
  return Number.isFinite(versatzMs) && Number.isFinite(gemessenAt);
}

/**
 * Zuletzt gelesener Speichertext und seine Messung (LLH-2417): `zeitKurz` & Co. fragen die
 * Serveruhr je Zelle, also nicht jedes Mal `JSON.parse`. Der Text selbst wird immer gelesen, so
 * fällt eine Messung aus einem anderen Tab sofort auf.
 */
let gelesen: { roh: string; messung: Messung | null } | null = null;

function ausSpeicherLesen(): Messung | null {
  const roh = sicherLesen(SCHLUESSEL);
  if (roh == null) return null;
  if (gelesen?.roh === roh) return gelesen.messung;
  let messung: Messung | null;
  try {
    const m: unknown = JSON.parse(roh);
    messung = gueltig(m) ? m : null;
  } catch {
    messung = null;
  }
  gelesen = { roh, messung };
  return messung;
}

function mussSchreiben(neu: Messung, gespeichert: Messung | null): boolean {
  if (!gespeichert) return true;
  // Ein Stellen der Geräteuhr ändert den Versatz und schreibt deshalb sofort.
  return (
    Math.abs(neu.versatzMs - gespeichert.versatzMs) > SCHREIBSCHWELLE_MS ||
    neu.gemessenAt - gespeichert.gemessenAt > SCHREIBALTER_MS
  );
}

/** Liest den `Date`-Header einer Antwort des eigenen Servers ein. Wirft nie. */
export function merkeServerzeit(res: Response, empfangenMs: number = Date.now()): void {
  try {
    const datum = res.headers.get('Date');
    if (datum == null || darfFrischAusCache(res.headers)) return;
    const serverMs = Date.parse(datum);
    if (!Number.isFinite(serverMs)) return;
    // `Date` ist auf die Sekunde abgeschnitten: die Serverzeit lag in [Date, Date + 1 s).
    const neu = { versatzMs: serverMs + 500 - empfangenMs, gemessenAt: empfangenMs };
    imSpeicher = neu;
    // Gegen den Speicher geprüft, nicht gegen die eigene letzte Schreibung: so schreiben alle
    // Tabs zusammen etwa einmal je 10 min. Ohne Speicher gilt die Messung nur in diesem Tab.
    if (mussSchreiben(neu, ausSpeicherLesen())) sicherSchreiben(SCHLUESSEL, JSON.stringify(neu));
    meldeAenderung();
  } catch {
    // Eine Uhrmessung darf keinen API-Aufruf scheitern lassen.
  }
}

/**
 * Die Messung, nach der gerade gerechnet wird, oder `null`: die jüngere aus Tab und Speicher (D2),
 * frisch (≤ 24 h, nicht aus der Zukunft) und über der Rauschgrenze.
 */
function wirksameMessung(jetzt: number): Messung | null {
  // Die jüngere Messung gilt (D2), auch wenn sie ein anderer Tab in localStorage gelegt hat.
  const gespeichert = ausSpeicherLesen();
  const m =
    imSpeicher && (!gespeichert || imSpeicher.gemessenAt >= gespeichert.gemessenAt)
      ? imSpeicher
      : gespeichert;
  if (!m) return null;
  const alter = jetzt - m.gemessenAt;
  // Ein negatives Alter heißt, die Geräteuhr wurde seit der Messung zurückgestellt.
  if (alter < 0 || alter > HALTBARKEIT_MS || Math.abs(m.versatzMs) < RAUSCHGRENZE_MS) return null;
  return m;
}

/**
 * Serveruhr minus Geräteuhr in ms, nach dem `serverJetzt()` rechnet; `0` ohne frische Messung.
 * Positiv heißt: die Geräteuhr geht nach.
 */
export function serveruhrVersatzMs(jetzt: number = Date.now()): number {
  return wirksameMessung(jetzt)?.versatzMs ?? 0;
}

/**
 * Jetzt nach der Serveruhr in ms, soweit ein frischer Versatz bekannt ist, sonst nach der
 * Geräteuhr. Vorgabe für `jetzt` in reinen Anzeigehelfern (`zeitKurz` & Co., LLH-2417).
 */
export function serverJetztMs(): number {
  const jetzt = Date.now();
  return jetzt + serveruhrVersatzMs(jetzt);
}

/** Jetzt nach der Serveruhr, soweit ein frischer Versatz bekannt ist, sonst nach der Geräteuhr. */
export function serverJetzt(): Dayjs {
  return dayjs(serverJetztMs());
}

/**
 * Ein Zeitstempel der Geräteuhr (etwa `dataUpdatedAt` einer Abfrage) auf der Serveruhr. `0` bleibt
 * `0` (noch nichts abgerufen).
 */
export function aufServeruhr(geraetMs: number, versatzMs: number): number {
  return geraetMs > 0 ? geraetMs + versatzMs : geraetMs;
}

/**
 * Ein Datenstand der Geräteuhr (`dataUpdatedAt`) als Zeitpunkt der Serveruhr; ohne Stand (`0`,
 * `undefined`) jetzt nach der Serveruhr (LLH-2417). Für Druck und Übernahme, die einmal lesen;
 * Anzeigen, die bei neuem Versatz neu zeichnen, nehmen `useServeruhrVersatz` mit `aufServeruhr`.
 */
export function datenstandAufServeruhr(geraetMs: number | null | undefined): Dayjs {
  const jetzt = Date.now();
  const versatz = serveruhrVersatzMs(jetzt);
  return dayjs((geraetMs && geraetMs > 0 ? geraetMs : jetzt) + versatz);
}

/*
 * Abo für Anzeigen (LLH-2324): Kopfzeilenuhr, Minutentakt und Datenstand zeichnen neu, sobald
 * sich der Versatz ändert, nicht erst zur nächsten Minute. Jede Antwort misst neu, mit
 * Sekundenrauschen; gemeldet wird erst eine Änderung über einer Sekunde, sonst zeichnete jede
 * API-Antwort alle Uhren der Seite neu.
 */
const MELDESCHWELLE_MS = 1_000;
let gemeldet: number | null = null;
const zuhoerer = new Set<() => void>();
let speicherHorcher: ((e: StorageEvent) => void) | null = null;

/**
 * Der Versatz, wie ihn die Anzeige führt (Schnappschuss für `useSyncExternalStore`): folgt dem
 * wirksamen erst ab einer Änderung über {@link MELDESCHWELLE_MS}, ist also zwischen zwei Aufrufen
 * stabil.
 */
export function angezeigterVersatzMs(): number {
  const wirksam = serveruhrVersatzMs();
  if (gemeldet === null || Math.abs(wirksam - gemeldet) > MELDESCHWELLE_MS) gemeldet = wirksam;
  return gemeldet;
}

function meldeAenderung(): void {
  const vorher = gemeldet;
  if (angezeigterVersatzMs() === vorher) return;
  for (const z of zuhoerer) z();
}

/** Meldet Änderungen des angezeigten Versatzes, auch aus anderen Tabs (`storage`). */
export function abonniereServeruhr(z: () => void): () => void {
  zuhoerer.add(z);
  if (!speicherHorcher && typeof window !== 'undefined') {
    speicherHorcher = (e) => {
      if (e.key === null || e.key === SCHLUESSEL) meldeAenderung();
    };
    window.addEventListener('storage', speicherHorcher);
  }
  return () => {
    zuhoerer.delete(z);
    if (zuhoerer.size === 0 && speicherHorcher) {
      window.removeEventListener('storage', speicherHorcher);
      speicherHorcher = null;
    }
  };
}

/** Nur für Tests: vergisst die Messung im Speicher, auf Wunsch auch die gespeicherte. */
export function serveruhrVergessenFuerTests({
  speicherBehalten = false,
}: { speicherBehalten?: boolean } = {}): void {
  imSpeicher = null;
  gemeldet = null;
  gelesen = null;
  if (!speicherBehalten) sicherEntfernen(SCHLUESSEL);
}
