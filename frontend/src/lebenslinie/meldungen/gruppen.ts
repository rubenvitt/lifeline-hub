import type { Meldung } from '../../api/types';
import { prioRang } from '../../kommunikation';
import { isBestaetigungUeberfaellig, isUnbearbeitet } from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';

export type GruppenKey = 'zuerst' | 'neu' | 'gelesen' | 'arbeit' | 'erledigt';

export interface Gruppe {
  key: GruppenKey;
  meldungen: Meldung[];
}

/** So stehen sie untereinander. */
const FOLGE: readonly GruppenKey[] = ['zuerst', 'neu', 'gelesen', 'arbeit', 'erledigt'];

export const GRUPPE_TITEL: Record<GruppenKey, string> = {
  zuerst: 'Zuerst',
  neu: 'Neu',
  gelesen: 'Gelesen, ohne Bearbeiter',
  arbeit: 'In Arbeit',
  erledigt: 'Erledigt',
};

export const hasBearbeiter = (m: Meldung): boolean =>
  m.bearbeiter_id != null || !!m.bearbeiter_name;

/**
 * Wo eine Meldung steht. „Zuerst“ hält eine Sofortmeldung, bis sie erledigt ist: Wer sie bestätigt,
 * hat sie noch nicht getan. Der Status „in Bearbeitung“ allein sagt nicht, dass sich jemand kümmert;
 * es zählt der Bearbeiter.
 */
function gruppeVon(m: Meldung, jetzt: Date): GruppenKey {
  if (!m.ist_offen) return 'erledigt';
  if (istSofort(m) || isBestaetigungUeberfaellig(m, jetzt)) return 'zuerst';
  if (isUnbearbeitet(m)) return 'neu';
  return hasBearbeiter(m) ? 'arbeit' : 'gelesen';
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
  const je = new Map<GruppenKey, Meldung[]>(FOLGE.map((key) => [key, []]));
  for (const m of meldungen) je.get(gruppeVon(m, jetzt))!.push(m);
  return FOLGE.map((key) => ({
    key,
    meldungen: je.get(key)!.sort(key === 'erledigt' ? vergleicheErledigte : vergleicheOffene),
  })).filter((g) => g.meldungen.length > 0);
}
