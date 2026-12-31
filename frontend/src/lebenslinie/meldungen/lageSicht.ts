import {
  zeitfensterWahl,
  zeitraumZeit,
  type Zeitbezug,
  type ZeitfensterArt,
} from '../../anzeige/zeitfenster';
import { alsBackendZeit, alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { LAGE_GESEHEN_MAX } from '../../api/meldungen';
import type { LageMeldung, MeldungKorrekturPatch } from '../../api/types';
import {
  filtereLagemeldungen,
  nachtraegeVorLb,
  type LageFilter,
} from '../../lagemeldungen/zeitachse';
import type { RichtungFilter } from '../../routing/deeplinks';
import { matchText } from '../liste/suche';
import { RICHTUNG_TEXT } from './fragen';

type LageGruppeKey = 'einarbeiten' | 'eingearbeitet';

export interface LageGruppe {
  key: LageGruppeKey;
  titel: string;
  eintraege: LageMeldung[];
}

/** Was hier „eingearbeitet“ heißt, nennt der Server „gesehen“. Mit „gelesen“ an der Meldung hat es nichts zu tun. */
const isOffen = (l: LageMeldung): boolean => l.is_neu;

const vergleiche = (a: LageMeldung, b: LageMeldung): number =>
  a.ereigniszeit.localeCompare(b.ereigniszeit) || a.meldung_id - b.meldung_id;

/**
 * Die Sicht „Lage“ in ihren Gruppen, ohne die leeren. Einzuarbeiten ist in der Folge, in der es geschah;
 * aus dem, was schon in der Lage ist, zählt das Neueste.
 */
export function buildLageGruppen(eintraege: readonly LageMeldung[]): LageGruppe[] {
  const gruppen: LageGruppe[] = [
    {
      key: 'einarbeiten',
      titel: 'Noch einarbeiten',
      eintraege: eintraege.filter(isOffen).sort(vergleiche),
    },
    {
      key: 'eingearbeitet',
      titel: 'In der Lage',
      eintraege: eintraege.filter((l) => !isOffen(l)).sort((a, b) => vergleiche(b, a)),
    },
  ];
  return gruppen.filter((g) => g.eintraege.length > 0);
}

const offeneOf = (gruppen: readonly LageGruppe[]): LageMeldung[] =>
  gruppen.find((g) => g.key === 'einarbeiten')?.eintraege ?? [];

/** Wohin „Eingearbeitet, nächste“ führt; `null`: Es ist keine mehr da. */
export const getNaechsteEinzuarbeiten = (
  gruppen: readonly LageGruppe[],
  offen: number,
): number | null => offeneOf(gruppen).find((l) => l.meldung_id !== offen)?.meldung_id ?? null;

/**
 * Was „Bis hier eingearbeitet“ einträgt: nur, was dasteht. Der Server nimmt höchstens
 * {@link LAGE_GESEHEN_MAX} auf einmal; dann sind es die obersten.
 */
export function toEinarbeiten(gruppen: readonly LageGruppe[]): { ids: number[]; uebrig: number } {
  const offene = offeneOf(gruppen);
  return {
    ids: offene.slice(0, LAGE_GESEHEN_MAX).map((l) => l.meldung_id),
    uebrig: Math.max(0, offene.length - LAGE_GESEHEN_MAX),
  };
}

export const filterLage = (
  eintraege: readonly LageMeldung[],
  filter: LageFilter,
  richtung: RichtungFilter,
): LageMeldung[] =>
  filtereLagemeldungen(eintraege, filter).filter(
    (l) => richtung === 'alle' || l.richtung === richtung,
  );

/** Wie die Suche in den Meldungen, nur in dem, was hier dasteht: Text für die Lage und Ort. */
export const findLage = (eintraege: readonly LageMeldung[], text: string): LageMeldung[] => {
  const passt = matchText(text);
  return eintraege.filter((l) =>
    passt(`${l.meldung_absender} ${l.ort ?? ''} ${l.text}`, l.meldung_lfd_nr),
  );
};

const isGleich = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && alsZeitpunkt(a)?.isSame(alsZeitpunkt(b)) === true;

const isSeitLb = ({ von, bis }: LageFilter, letzteLb: string | null | undefined): boolean =>
  !bis && isGleich(von, letzteLb);

/** Welche Schnellwahl steckt in den Grenzen? `null`: keine Grenze, `eigen`: keine davon. */
export function getZeitraumArt(
  { von, bis, ...rest }: LageFilter,
  bezug: Zeitbezug,
): ZeitfensterArt | 'eigen' | null {
  if (!von && !bis) return null;
  if (isSeitLb({ von, bis, ...rest }, bezug.letzteLb)) return 'seitLb';
  return !bis && isGleich(von, zeitfensterWahl('heute', bezug)?.von) ? 'heute' : 'eigen';
}

function zeitraumText(filter: LageFilter, bezug: Zeitbezug): string | false {
  const { von, bis } = filter;
  const art = getZeitraumArt(filter, bezug);
  if (art === null) return false;
  if (art === 'heute') return 'heute';
  if (art === 'seitLb') return `seit der Lagebesprechung um ${zeitraumZeit(von!, bezug)}`;
  if (!von) return `bis ${zeitraumZeit(bis!, bezug)}`;
  if (!bis) return `seit ${zeitraumZeit(von, bezug)}`;
  return `${zeitraumZeit(von, bezug)} bis ${zeitraumZeit(bis, bezug)}`;
}

/** „3 von 12, seit der Lagebesprechung um 1330, mit Punkt auf der Karte“; `null` ohne Eingrenzung. */
export function describeLageFilter(
  filter: LageFilter,
  richtung: RichtungFilter,
  bezug: Zeitbezug,
  gezeigt: number | null,
  gesamt: number | null,
): string | null {
  const was = [
    zeitraumText(filter, bezug),
    filter.ort === 'mit' && 'mit Punkt auf der Karte',
    filter.ort === 'ohne' && 'ohne Punkt auf der Karte',
    filter.herkunft === 'geraet' && 'von einem Gerät',
    filter.herkunft === 'uebernommen' && 'aus anderen Meldungen',
    richtung !== 'alle' && RICHTUNG_TEXT[richtung],
  ].filter(Boolean);
  return was.length > 0 ? [`${gezeigt ?? '—'} von ${gesamt ?? '—'}`, ...was].join(', ') : null;
}

interface Besprechung {
  /** Die Grenze der Wahl, auf der vollen Minute. */
  von: string | null;
  /** Ihr sekundengenaues Ende. */
  abgehaltenAt: string | null | undefined;
}

/**
 * Was vor der Lagebesprechung geschah und erst danach in die Lage kam: Unter „seit der Lagebesprechung“
 * fehlte es sonst still, dabei ist gerade das für die nächste neu.
 */
export function findNachtraege(
  eintraege: readonly LageMeldung[],
  filter: LageFilter,
  richtung: RichtungFilter,
  lb: Besprechung,
): LageMeldung[] {
  if (!isSeitLb(filter, lb.von)) return [];
  return nachtraegeVorLb(eintraege, filter, lb).filter(
    (l) => richtung === 'alle' || l.richtung === richtung,
  );
}

/** Ab wann der Zeitraum sie alle zeigt, auf der vollen Minute wie jede Grenze der Schnellwahl. */
export const getNachtragVon = (nachtraege: readonly LageMeldung[]): string =>
  alsBackendZeit(
    alsZeitpunkt([...nachtraege].sort(vergleiche)[0].ereigniszeit)!
      .utc()
      .startOf('minute'),
  );

/** Was sich an einer Meldung für die Lage ändern lässt. */
export type LageAngaben = Pick<LageMeldung, 'text' | 'ort' | 'lat' | 'lon'>;

/**
 * Was jemand anders an genau dem geändert hat, was `patch` ändern will: „Deich hält, Ort Deich Nord“;
 * `null`: nichts. Der andere Teil bleibt, wie er jetzt ist, denn hinaus geht nur `patch`.
 */
export function describeLageKonflikt(
  gesehen: LageAngaben,
  frisch: LageAngaben,
  patch: MeldungKorrekturPatch,
): string | null {
  const isTextAnders = 'lage_text' in patch && frisch.text !== gesehen.text;
  const isOrtAnders =
    ('lage_ort' in patch || 'lat' in patch) &&
    (['ort', 'lat', 'lon'] as const).some((k) => (frisch[k] ?? null) !== (gesehen[k] ?? null));
  if (!isTextAnders && !isOrtAnders) return null;
  return [
    isTextAnders && frisch.text,
    isOrtAnders &&
      (frisch.ort ? `Ort ${frisch.ort}` : frisch.lat != null ? 'Ort nur als Punkt' : 'ohne Ort'),
  ]
    .filter(Boolean)
    .join(', ');
}
