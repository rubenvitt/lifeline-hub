/**
 * Datenmodell des Paneels „Verlauf“ im Lagebild Sanitätsdienst (LLH-1574,
 * `/mnt/project-files/llh-1574/design.md` D3): Kontakte je volle Stunde der Anzeigezone,
 * gestapelt nach Anlass (LLH-1566). Rein.
 *
 * Festlegungen, jede im Test gepinnt:
 *  - **Festes Fenster von {@link VERLAUF_STUNDEN} Stunden, das mit der laufenden Stunde endet.**
 *    Ein junger Einsatz steht rechts, statt gedehnt; die Säulenbreite springt nie.
 *  - **Zuordnung nach `erfasst_at`**, dem Kontakt. Kontakt wie `anlassbild`: alle außer Vermissten.
 *  - **Vier Anlässe mit eigener Farbe, der Rest „Übrige“** (`theme/tokens.ts`,
 *    `anlassVerlaufFarben*`). Die Ablesung je Säule nennt trotzdem jeden Anlass einzeln.
 */
import type { Person, PersonAnlass } from '../../api/types';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { ausgeblendetSatz, bandVon, stundenFenster } from '../../components/instrument/diagramm';
import { ANLASS_REIHE, ANLASS_WORT } from '../../personen/personMeta';
import type { AnlassbildSchluessel } from '../../personen/personenBilanz';
import type { AnlassVerlaufTon } from '../../theme/tokens';
import { wireAlsEpoche } from './lagebild';

/** Breite des Fensters in Stunden. */
export const VERLAUF_STUNDEN = 12;

/** Stapelfolge von unten nach oben: die vier farbigen Anlässe, dann „Übrige“. */
export const VERLAUF_TOENE = [
  'verletzung',
  'internistisch',
  'intoxikation',
  'hitze_kaelte',
  'uebrige',
] as const satisfies readonly AnlassVerlaufTon[];

/** Der Ton eines Anlasses: vier eigene, alle anderen und „ohne Anlass“ grau. */
export function anlassTon(anlass: PersonAnlass | null | undefined): AnlassVerlaufTon {
  switch (anlass) {
    case 'verletzung':
    case 'internistisch':
    case 'intoxikation':
    case 'hitze_kaelte':
      return anlass;
    default:
      return 'uebrige';
  }
}

/** Wort eines Tons in der Legende. */
export const VERLAUF_TON_WORT: Record<AnlassVerlaufTon, string> = {
  verletzung: ANLASS_WORT.verletzung,
  internistisch: ANLASS_WORT.internistisch,
  intoxikation: ANLASS_WORT.intoxikation,
  hitze_kaelte: ANLASS_WORT.hitze_kaelte,
  uebrige: 'Übrige',
};

/** Eine Säule: Beginn der Stunde, ihre Beschriftung, Summe, je Ton und je Anlass. */
export interface VerlaufStunde {
  beginn: number;
  /** Stunde der Anzeigezone, zweistellig („14“). */
  stunde: string;
  gesamt: number;
  je: Record<AnlassVerlaufTon, number>;
  /** Für die Ablesung: jeder Anlass einzeln, „ohne“ zuletzt. */
  jeAnlass: Record<AnlassbildSchluessel, number>;
  /** Die Stunde läuft noch. */
  laufend: boolean;
}

export interface Verlauf {
  stunden: VerlaufStunde[];
  /** Kontakte im Fenster. */
  imFenster: number;
  /** Größte Säule; `null`, wenn das Fenster leer ist. Bei Gleichstand die jüngere. */
  spitze: VerlaufStunde | null;
}

function leereZaehlung<K extends string>(schluessel: readonly K[]): Record<K, number> {
  return Object.fromEntries(schluessel.map((k) => [k, 0])) as Record<K, number>;
}

/**
 * Kontakte je Stunde über die letzten {@link VERLAUF_STUNDEN} vollen Stunden der Anzeigezone,
 * die letzte ist die laufende. Kontakte vor dem Fenster oder mit unlesbarer Zeit zählen nicht. Rein.
 */
export function kontakteJeStunde(
  personen: readonly Pick<Person, 'status' | 'anlass' | 'erfasst_at'>[],
  jetzt: number,
  konv: AnzeigeKonventionen,
  stunden: number = VERLAUF_STUNDEN,
): Verlauf {
  // Fenster und Stunden aus der Zeitskala des Diagramm-Baukastens (Stunden der Anzeigezone).
  const { fenster, baender } = stundenFenster(jetzt, stunden, konv);
  const saeulen: VerlaufStunde[] = baender.map((b) => ({
    ...b,
    gesamt: 0,
    je: leereZaehlung(VERLAUF_TOENE),
    jeAnlass: leereZaehlung<AnlassbildSchluessel>([...ANLASS_REIHE, 'ohne']),
  }));
  let imFenster = 0;
  for (const p of personen) {
    if (p.status === 'vermisst' || !p.erfasst_at) continue;
    const t = wireAlsEpoche(p.erfasst_at);
    const i = t > jetzt ? null : bandVon(fenster, stunden, t);
    if (i == null) continue;
    const s = saeulen[i];
    s.gesamt++;
    s.je[anlassTon(p.anlass)]++;
    s.jeAnlass[p.anlass ?? 'ohne']++;
    imFenster++;
  }
  let spitze: VerlaufStunde | null = null;
  for (const s of saeulen) if (s.gesamt > 0 && s.gesamt >= (spitze?.gesamt ?? 0)) spitze = s;
  return { stunden: saeulen, imFenster, spitze };
}

/** Ablesung einer Säule: „14 Uhr: 9 Kontakte · Verletzung 4 · Internistisch 3 · ohne Anlass 2“. */
export function ablesung(s: VerlaufStunde): string {
  const kopf = `${s.stunde} Uhr${s.laufend ? ' (laufend)' : ''}: ${s.gesamt} ${
    s.gesamt === 1 ? 'Kontakt' : 'Kontakte'
  }`;
  const teile = ANLASS_REIHE.filter((a) => s.jeAnlass[a] > 0).map(
    (a) => `${ANLASS_WORT[a]} ${s.jeAnlass[a]}`,
  );
  if (s.jeAnlass.ohne > 0) teile.push(`ohne Anlass ${s.jeAnlass.ohne}`);
  return [kopf, ...teile].join(' · ');
}

/**
 * Aussage des Bilds „Kontakte je Stunde“ (zugänglicher Name): Fenster, Summe und Spitze.
 * „Kontakte je Stunde 03 bis 14 Uhr: 76 Kontakte, Spitze 10 Uhr mit 11“. Ausgeblendete Töne
 * hängt sie an („; ausgeblendet: Verletzung“, LLH-2365). Rein.
 */
export function verlaufAussage(v: Verlauf, aus: ReadonlySet<AnlassVerlaufTon> = new Set()): string {
  const erste = v.stunden[0];
  const letzte = v.stunden[v.stunden.length - 1];
  if (!erste || !letzte) return 'Kontakte je Stunde';
  const summe = `${v.imFenster} ${v.imFenster === 1 ? 'Kontakt' : 'Kontakte'}`;
  const spitze = v.spitze ? `, Spitze ${v.spitze.stunde} Uhr mit ${v.spitze.gesamt}` : '';
  const versteckt = ausgeblendetSatz(VERLAUF_TOENE, aus, (t) => VERLAUF_TON_WORT[t]);
  return `Kontakte je Stunde ${erste.stunde} bis ${letzte.stunde} Uhr: ${summe}${spitze}${versteckt}`;
}

/**
 * Der Verlauf ohne die ausgeblendeten Töne (LLH-2365): Summe, Spitze und Anlass-Zählung rechnen
 * nur Sichtbares, damit Skala, Ablesung und Aussage nichts Ausgeblendetes mehr nennen. „Ohne
 * Anlass“ gehört zum Ton „Übrige“. Ohne ausgeblendeten Ton derselbe Verlauf. Rein.
 */
export function ohneToene(v: Verlauf, aus: ReadonlySet<AnlassVerlaufTon>): Verlauf {
  if (aus.size === 0) return v;
  const stunden = v.stunden.map((s): VerlaufStunde => {
    const je = { ...s.je };
    for (const t of aus) je[t] = 0;
    const jeAnlass = { ...s.jeAnlass };
    for (const a of Object.keys(jeAnlass) as AnlassbildSchluessel[]) {
      if (aus.has(anlassTon(a === 'ohne' ? null : a))) jeAnlass[a] = 0;
    }
    const gesamt = VERLAUF_TOENE.reduce((summe, t) => summe + je[t], 0);
    return { ...s, je, jeAnlass, gesamt };
  });
  let spitze: VerlaufStunde | null = null;
  for (const s of stunden) if (s.gesamt > 0 && s.gesamt >= (spitze?.gesamt ?? 0)) spitze = s;
  return { stunden, imFenster: stunden.reduce((n, s) => n + s.gesamt, 0), spitze };
}
