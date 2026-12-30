/**
 * Reine Einordnung der Wetterteile der Modulseite „Wetter & Pegel".
 *
 * Das Backend meldet `ausfall` ab der OBERGRENZE (6 h Warnungen, 12 h Vorhersage, 3 h aktuelle
 * Bedingungen). „Veraltet" entscheidet diese Datei gegen die Uhr der Anzeige aus `abgerufen_at`
 * — bei den aktuellen Bedingungen aus der Messzeit `daten.gemessen_at` (LFH-864: ein frischer
 * Abruf kann die alte Messung einer ausgefallenen Station tragen) — und prüft die
 * Obergrenze NOCH EINMAL: kommt keine neue Antwort (offline, Ruhezustand), hält die Abfrage
 * alte Daten und die Backend-Prüfung greift nie. Aus demselben Grund fallen abgelaufene
 * Warnungen hier noch einmal heraus, vergangene Stunden der Vorhersage in
 * `vorhersageBloecke.ts` (`frontend/AGENTS.md`, „Wetter & Pegel (LLH-2421)“).
 *
 * Strukturelle Eingabetypen, damit die Datei nur an den gelesenen Feldern hängt.
 */
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../anzeige/format';
import { PEGEL_STAND_UNBEKANNT, VERALTET, standZeit } from '../pegel/pegelKennzahl';

type WetterTeilName = 'warnungen' | 'vorhersage' | 'aktuell';

/** Ab diesem Alter des letzten Abrufs ist ein Teil „veraltet" (Spec „Datenstand"). */
export const VERALTET_AB_MS: Record<WetterTeilName, number> = {
  // Bright Sky erneuert Warnungen minütlich; der Abruf läuft alle 5 min.
  warnungen: 30 * 60_000,
  // MOSMIX wird stündlich gerechnet; der Abruf läuft alle 30 min.
  vorhersage: 3 * 60 * 60_000,
  // Gemessen an der Messzeit: ein ausgefallener SYNOP-Termin ist noch aktuell, zwei nicht.
  aktuell: 90 * 60_000,
};

/** Ab diesem Alter ist ein Stand „Stand unbekannt" — dieselben Grenzen wie im Backend
 *  (`wetter::abruf`, OBERGRENZE_*), hier gegen die Uhr der Anzeige. */
export const OBERGRENZE_MS: Record<WetterTeilName, number> = {
  warnungen: 6 * 60 * 60_000,
  vorhersage: 12 * 60 * 60_000,
  aktuell: 3 * 60 * 60_000,
};

export { PEGEL_STAND_UNBEKANNT as STAND_UNBEKANNT, VERALTET };

export type TeilStandArt = 'aktuell' | 'veraltet' | 'unbekannt' | 'kein_ort' | 'abgeschaltet';

/** Der Server läuft ohne Internet (`--internet false`, LLH-2680): kein Stand, keine Störung. */
export const ABGESCHALTET = 'Auf diesem Server abgeschaltet';

export interface TeilStand {
  art: TeilStandArt;
  /** „Stand 1425" · „Messung 1420" (`messStand`) · „Stand unbekannt" · `null` ohne Einsatzort
   *  und ohne Internet. */
  stand: string | null;
}

/** Einordnung gegen die Uhr der Anzeige; `zeitpunkt` ist der maßgebliche Stand. Rein. */
function einordnen(
  zustand: string,
  zeitpunkt: string | null | undefined,
  name: WetterTeilName,
  wort: 'Stand' | 'Messung',
  jetzt: number,
  konv: AnzeigeKonventionen,
): TeilStand {
  if (zustand === 'kein_ort') return { art: 'kein_ort', stand: null };
  if (zustand === 'abgeschaltet') return { art: 'abgeschaltet', stand: null };
  const epoche = zeitpunkt ? Date.parse(zeitpunkt) : Number.NaN;
  if (zustand !== 'ok' || !Number.isFinite(epoche)) {
    return { art: 'unbekannt', stand: PEGEL_STAND_UNBEKANNT };
  }
  const alter = jetzt - epoche;
  if (alter > OBERGRENZE_MS[name]) return { art: 'unbekannt', stand: PEGEL_STAND_UNBEKANNT };
  const stand = `${wort} ${standZeit(zeitpunkt as string, jetzt, konv)}`;
  return { art: alter > VERALTET_AB_MS[name] ? 'veraltet' : 'aktuell', stand };
}

/** Zustand von Warnungen oder Vorhersage am letzten Abruf. Fehlendes oder unlesbares
    `abgerufen_at` bei `ok` zählt als unbekannt. Rein. */
export function teilStand(
  teil: { zustand: string; abgerufen_at?: string | null },
  name: 'warnungen' | 'vorhersage',
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): TeilStand {
  return einordnen(teil.zustand, teil.abgerufen_at, name, 'Stand', jetzt, konv);
}

const UHRVERSATZ_MS = 10 * 60_000;

/**
 * Zustand der aktuellen Bedingungen (LFH-864) an der MESSZEIT `daten.gemessen_at`, nicht am
 * Abruf: ein frischer Abruf kann die alte Messung einer ausgefallenen Station tragen. „Messung
 * 08:00"; fehlt die Messzeit oder ist sie unlesbar, zählt ein `ok` als unbekannt. Rein.
 */
export function messStand(
  teil: { zustand: string; daten?: { gemessen_at: string } | null },
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): TeilStand {
  // Eine Messung aus der Zukunft gibt es nicht; bis 10 min gelten als Uhrversatz
  // (Backend `quelle::UHRVERSATZ_S`).
  const gemessen = teil.daten ? Date.parse(teil.daten.gemessen_at) : Number.NaN;
  if (teil.zustand === 'ok' && gemessen - jetzt > UHRVERSATZ_MS) {
    return { art: 'unbekannt', stand: PEGEL_STAND_UNBEKANNT };
  }
  return einordnen(teil.zustand, teil.daten?.gemessen_at, 'aktuell', 'Messung', jetzt, konv);
}

/** Die Felder, an denen Einordnung und Verlauf hängen (strukturell, wie `WetterWarnung`). */
interface WarnungZeiten {
  beginn?: string | null;
  ende?: string | null;
  stufe?: string;
  ereignis?: string;
  kennung?: string | null;
  aufgehoben_at?: string | null;
}

/**
 * Kennung einer Warnung wie im Backend (`wetter::verlauf::kennung`): die der Quelle, sonst der
 * Inhalt. Damit erkennt der Verlauf des Servers die eigene abgelaufene Kopie. Rein.
 */
export function warnungKennung(w: WarnungZeiten): string {
  return (
    w.kennung ?? `inhalt:${w.stufe ?? ''}|${w.ereignis ?? ''}|${w.beginn ?? ''}|${w.ende ?? ''}`
  );
}

/** Zeitpunkt, zu dem eine Warnung nicht mehr galt: aufgehoben, sonst ihr Ende. */
function beendet(w: WarnungZeiten): number {
  return Date.parse(w.aufgehoben_at ?? w.ende ?? '');
}

/**
 * „gilt jetzt" (Beginn ≤ jetzt oder unbekannt) gegen „angekündigt" und „abgelaufen"
 * (`ende ≤ jetzt`, wie `quelle::gueltige`). Abgelaufene fallen nicht heraus (LLH-2491): die
 * zuletzt abgelaufene steht vorn. Sonst bleibt die Eingabereihenfolge. Rein.
 *
 * `verlauf` ist der Verlauf des Einsatzes vom Server (`warnungen.abgelaufen`, LLH-2509): er kommt
 * zu den abgelaufenen dazu, eine eigene Kopie derselben Warnung (gleiche Kennung) weicht ihm.
 * Seine Einträge tragen `aufgehoben_at`; das zählt dann als Zeitpunkt des Endes.
 */
export function teileWarnungen<W extends WarnungZeiten>(
  warnungen: readonly W[],
  jetzt: number,
  verlauf: readonly W[] = [],
): { giltJetzt: W[]; angekuendigt: W[]; abgelaufen: W[] } {
  const giltJetzt: W[] = [];
  const angekuendigt: W[] = [];
  const abgelaufen: Array<[number, W]> = [];
  const imVerlauf = new Set(verlauf.map(warnungKennung));
  for (const w of warnungen) {
    const ende = w.ende ? Date.parse(w.ende) : Number.NaN;
    if (Number.isFinite(ende) && ende <= jetzt) {
      if (!imVerlauf.has(warnungKennung(w))) abgelaufen.push([ende, w]);
      continue;
    }
    const t = w.beginn ? Date.parse(w.beginn) : Number.NaN;
    (Number.isFinite(t) && t > jetzt ? angekuendigt : giltJetzt).push(w);
  }
  for (const w of verlauf) abgelaufen.push([beendet(w), w]);
  // Unlesbare Zeitpunkte ans Ende, sonst stabil.
  const schluessel = (t: number) => (Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY);
  abgelaufen.sort((a, b) => schluessel(b[0]) - schluessel(a[0]));
  return { giltJetzt, angekuendigt, abgelaufen: abgelaufen.map(([, w]) => w) };
}

const RICHTUNGEN = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'] as const;

/** Windrichtung in Grad → eine von acht Himmelsrichtungen (Herkunft des Windes). Rein. */
export function himmelsrichtung(grad: number | null | undefined): string | null {
  if (grad == null || !Number.isFinite(grad)) return null;
  const normiert = ((grad % 360) + 360) % 360;
  return RICHTUNGEN[Math.round(normiert / 45) % 8];
}
