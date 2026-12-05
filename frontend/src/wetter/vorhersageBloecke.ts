/**
 * Vorhersage in Blöcken zu drei Stunden (LLH-2421, W1). Rein.
 *
 * Die Quelle (Bright Sky) liefert Stundeneinträge. Ein Eintrag zum Zeitstempel T trägt die
 * Temperatur ZU T, aber Regen, Regenwahrscheinlichkeit, Wind und Böen für die Stunde VOR T.
 * Ein Block [T, T + 3 h) nimmt deshalb die Temperatur aus dem Eintrag T und alles andere aus
 * den drei Einträgen T + 1 h … T + 3 h. Fehlt davon einer, steht in Summe und Höchstwert
 * nichts: eine Teilsumme sähe aus wie ein kleiner Wert.
 *
 * Regeln: `frontend/AGENTS.md`, „Wetter & Pegel (LLH-2421)“.
 */
import {
  dwdKriteriumBoeen,
  dwdKriteriumFrost,
  dwdKriteriumRegen,
  type StatusDarstellung,
} from '../theme/statusFarben';

/** Ein Stundeneintrag der Vorhersage, wie ihn die API liefert (`WetterStunde`). */
export interface VorhersageStunde {
  zeitpunkt: string;
  temperatur_c?: number | null;
  niederschlag_mm?: number | null;
  niederschlag_wahrscheinlichkeit?: number | null;
  wind_kmh?: number | null;
  boeen_kmh?: number | null;
  windrichtung_grad?: number | null;
}

export interface VorhersageBlock {
  /** Beginn T und Ende T + 3 h in Millisekunden. */
  beginn: number;
  ende: number;
  /** Temperatur zum Beginn. */
  temperaturC: number | null;
  /** Summe der drei Stunden; `null`, wenn eine fehlt. */
  regenMm: number | null;
  /** Höchste Regenwahrscheinlichkeit der drei Stunden; `null`, wenn eine fehlt. */
  wahrscheinlichkeit: number | null;
  /** Wind der ersten Stunde des Blocks. */
  windKmh: number | null;
  windrichtungGrad: number | null;
  /** Stärkste Böe der drei Stunden; `null`, wenn eine fehlt. */
  boeenKmh: number | null;
  /** Erreichte Warnkriterien des DWD: je Größe höchstens eines, `alarm` vor `achtung`. */
  marken: StatusDarstellung[];
}

export interface VorhersageSumme {
  /** Stunden, über die summiert wurde (3 je Block). */
  stunden: number;
  /** `null`, sobald ein Block keinen Wert trägt. */
  regenMm: number | null;
  /** `null`, sobald ein Block keinen Wert trägt. Bei Gleichstand der frühere Block. */
  staerksteBoe: { kmh: number; block: VorhersageBlock } | null;
}

export const BLOECKE_HOECHSTENS = 8;

const STUNDE_MS = 60 * 60_000;
const BLOCK_STUNDEN = 3;

function zahl(wert: number | null | undefined): number | null {
  return typeof wert === 'number' && Number.isFinite(wert) ? wert : null;
}

/** Alle vorhanden → das Ergebnis von `aus`, sonst `null`. */
function vollstaendig(werte: (number | null)[], aus: (w: number[]) => number): number | null {
  const da = werte.filter((w): w is number => w != null);
  return da.length === werte.length && da.length > 0 ? aus(da) : null;
}

const vorhanden = (werte: (number | null)[]) => werte.filter((w): w is number => w != null);

/**
 * Höchstens acht Blöcke ab der laufenden vollen Stunde von `jetzt`. Einträge werden über den
 * Zeitstempel gefunden, nicht über den Index (eine fehlende Stunde verschiebt nichts); bei
 * doppeltem Zeitstempel gilt der erste. Ein Block erscheint nur, wenn der jüngste Eintrag sein
 * Ende erreicht: am Ende der Reihe gibt es keine halben Blöcke.
 */
export function vorhersageBloecke(
  stunden: readonly VorhersageStunde[],
  jetzt: number,
): VorhersageBlock[] {
  const jeZeit = new Map<number, VorhersageStunde>();
  let juengste = Number.NEGATIVE_INFINITY;
  for (const s of stunden) {
    const t = Date.parse(s.zeitpunkt);
    if (!Number.isFinite(t)) continue;
    if (!jeZeit.has(t)) jeZeit.set(t, s);
    if (t > juengste) juengste = t;
  }
  const laufende = Math.floor(jetzt / STUNDE_MS) * STUNDE_MS;
  const bloecke: VorhersageBlock[] = [];
  for (let k = 0; k < BLOECKE_HOECHSTENS; k += 1) {
    const beginn = laufende + k * BLOCK_STUNDEN * STUNDE_MS;
    const ende = beginn + BLOCK_STUNDEN * STUNDE_MS;
    if (juengste < ende) break;
    const zu = (versatz: number) => jeZeit.get(beginn + versatz * STUNDE_MS);
    const danach = [zu(1), zu(2), zu(3)];
    const regen = danach.map((s) => zahl(s?.niederschlag_mm));
    const boeen = danach.map((s) => zahl(s?.boeen_kmh));
    const temperaturen = [zu(0), zu(1), zu(2)].map((s) => zahl(s?.temperatur_c));
    bloecke.push({
      beginn,
      ende,
      temperaturC: zahl(zu(0)?.temperatur_c),
      regenMm: vollstaendig(regen, (w) => w.reduce((a, b) => a + b, 0)),
      wahrscheinlichkeit: vollstaendig(
        danach.map((s) => zahl(s?.niederschlag_wahrscheinlichkeit)),
        (w) => Math.max(...w),
      ),
      windKmh: zahl(zu(1)?.wind_kmh),
      windrichtungGrad: zahl(zu(1)?.windrichtung_grad),
      boeenKmh: vollstaendig(boeen, (w) => Math.max(...w)),
      marken: marken(vorhanden(boeen), vorhanden(regen), vorhanden(temperaturen)),
    });
  }
  return bloecke;
}

/**
 * Geprüft wird der einzelne Stundenwert, nie die Summe des Blocks: die Kriterien des DWD gelten
 * je Stunde. Eine vorhandene Stunde zählt auch dann, wenn eine andere fehlt.
 */
function marken(boeen: number[], regen: number[], temperaturen: number[]): StatusDarstellung[] {
  const gefunden = [
    boeen.length ? dwdKriteriumBoeen(Math.max(...boeen)) : null,
    regen.length ? dwdKriteriumRegen(Math.max(...regen)) : null,
    temperaturen.length ? dwdKriteriumFrost(Math.min(...temperaturen)) : null,
  ].filter((m): m is StatusDarstellung => m != null);
  // Stabil: innerhalb einer Rolle bleibt die Folge Böen, Regen, Frost.
  return [
    ...gefunden.filter((m) => m.rolle === 'alarm'),
    ...gefunden.filter((m) => m.rolle !== 'alarm'),
  ];
}

/** Fußzeile der Tabelle: Regensumme und stärkste Böe über die gezeigten Blöcke. */
export function vorhersageSumme(bloecke: readonly VorhersageBlock[]): VorhersageSumme {
  const stunden = bloecke.length * BLOCK_STUNDEN;
  if (bloecke.length === 0) return { stunden, regenMm: null, staerksteBoe: null };
  let regenMm: number | null = 0;
  let staerksteBoe: VorhersageSumme['staerksteBoe'] = null;
  let boeenVollstaendig = true;
  for (const block of bloecke) {
    regenMm = regenMm == null || block.regenMm == null ? null : regenMm + block.regenMm;
    if (block.boeenKmh == null) boeenVollstaendig = false;
    else if (staerksteBoe == null || block.boeenKmh > staerksteBoe.kmh) {
      staerksteBoe = { kmh: block.boeenKmh, block };
    }
  }
  return { stunden, regenMm, staerksteBoe: boeenVollstaendig ? staerksteBoe : null };
}
