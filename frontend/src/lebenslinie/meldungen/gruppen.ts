import type { Meldung } from '../../api/types';
import { prioRang } from '../../kommunikation';
import {
  isBestaetigungUeberfaellig,
  isUnbearbeitet,
  isVergeben,
} from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';

type MeldungGruppe = 'zuerst' | 'neu' | 'gelesen' | 'arbeit' | 'erledigt';
/**
 * „Nicht geprüft“ hält Eingänge (`vorschlaege.ts`), „Nicht gesendet“ und „Beantragt“, was der Server noch
 * nicht hat (`Ausstehend.tsx`). Alle drei sind keine Meldungen.
 */
export type GruppenKey = MeldungGruppe | 'ungeprueft' | 'nichtGesendet' | 'beantragt';

export interface Gruppe {
  key: MeldungGruppe;
  meldungen: Meldung[];
}

const FOLGE_MELDUNGEN: readonly MeldungGruppe[] = [
  'zuerst',
  'neu',
  'gelesen',
  'arbeit',
  'erledigt',
];
/** So stehen sie untereinander. */
const FOLGE: readonly GruppenKey[] = [
  'zuerst',
  'ungeprueft',
  'nichtGesendet',
  'beantragt',
  'neu',
  'gelesen',
  'arbeit',
  'erledigt',
];

export const GRUPPE_TITEL: Record<GruppenKey, string> = {
  zuerst: 'Zuerst',
  ungeprueft: 'Nicht geprüft',
  nichtGesendet: 'Nicht gesendet',
  beantragt: 'Beantragt',
  neu: 'Neu',
  gelesen: 'Gelesen, ohne Bearbeiter',
  arbeit: 'In Arbeit',
  erledigt: 'Erledigt',
};

/**
 * Wo eine Meldung steht. „Zuerst“ hält eine Sofortmeldung, bis sie erledigt ist: Wer sie bestätigt,
 * hat sie noch nicht getan. Der Status „in Bearbeitung“ allein sagt nicht, dass sich jemand kümmert;
 * es zählt, wer sie oder den Auftrag daraus hat.
 */
function gruppeVon(m: Meldung, jetzt: Date): MeldungGruppe {
  if (!m.ist_offen) return 'erledigt';
  if (istSofort(m) || isBestaetigungUeberfaellig(m, jetzt)) return 'zuerst';
  if (isUnbearbeitet(m)) return 'neu';
  return isVergeben(m) ? 'arbeit' : 'gelesen';
}

const rang = (m: Meldung): number => (istSofort(m) ? prioRang('sofort') : prioRang(m.prioritaet));
/** Die Ordnungszeit des Servers (`abschlussCursor`). */
const erledigtAt = (m: Meldung): string => m.erledigt_at ?? m.ereigniszeit;

/** Dringendes vor Älterem, sonst das Älteste: Es wartet am längsten. */
const vergleicheOffene = (a: Meldung, b: Meldung): number =>
  rang(a) - rang(b) || a.ereigniszeit.localeCompare(b.ereigniszeit) || a.id - b.id;
const vergleicheErledigte = (a: Meldung, b: Meldung): number =>
  erledigtAt(b).localeCompare(erledigtAt(a)) || b.id - a.id;

/** Die Liste in ihren Gruppen, ohne die leeren. */
export function buildGruppen(meldungen: readonly Meldung[], jetzt: Date): Gruppe[] {
  const je = new Map<MeldungGruppe, Meldung[]>(FOLGE_MELDUNGEN.map((key) => [key, []]));
  for (const m of meldungen) je.get(gruppeVon(m, jetzt))!.push(m);
  return FOLGE_MELDUNGEN.map((key) => ({
    key,
    meldungen: je.get(key)!.sort(key === 'erledigt' ? vergleicheErledigte : vergleicheOffene),
  })).filter((g) => g.meldungen.length > 0);
}

/** Bringt Gruppen verschiedener Art in dieselbe Folge. */
export const sortGruppen = <G extends { key: GruppenKey }>(gruppen: readonly G[]): G[] =>
  [...gruppen].sort((a, b) => FOLGE.indexOf(a.key) - FOLGE.indexOf(b.key));
