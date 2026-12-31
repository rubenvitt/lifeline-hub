import type { Meldung, UebernahmeAnzeige } from '../../api/types';
import {
  hasBearbeiter,
  hasGeltendenAuftrag,
  isUnbearbeitet,
} from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';
import type { Gruppe } from './gruppen';

export type SchrittKey =
  | 'bestaetigen'
  | 'einarbeiten'
  | 'lesen'
  | 'uebernehmen'
  | 'uebernehmenVon'
  | 'erledigen'
  | 'oeffnen'
  | 'auftrag';

export interface Schritt {
  /** Was unten steht, höchstens zwei, der nächste Schritt zuerst. */
  fuss: readonly SchrittKey[];
  /** Was auch geht. Am Handy steht es unter „Mehr“. */
  mehr: readonly SchrittKey[];
  /** Ist der erste gefüllt? Nicht, wo niemand etwas tun muss. */
  hasHaupt: boolean;
}

export interface Recht {
  /** Darf die Person Meldungen bearbeiten? */
  darf: boolean;
  benutzerId: number | undefined;
}

export interface Bearbeiter {
  /** Die Stelle („S2“), ohne sie die Person. */
  wer: string;
  isIch: boolean;
  /** Seit wann, wenn eine Übernahme läuft. */
  seit?: string;
}

/** So nennt der Server eine Übernahme ohne Stelle. */
const OHNE_STELLE = 'ohne Stelle';

export const toBearbeiter = ({ role, user_name, mine, since }: UebernahmeAnzeige): Bearbeiter => ({
  wer: role === OHNE_STELLE ? user_name : role,
  isIch: mine,
  seit: since,
});

export function getBearbeiter(
  m: Meldung,
  uebernahme: UebernahmeAnzeige | undefined,
  benutzerId: number | undefined,
): Bearbeiter | null {
  if (uebernahme) return toBearbeiter(uebernahme);
  if (!hasBearbeiter(m)) return null;
  return {
    wer: m.bearbeiter_name || 'jemand anders',
    isIch: benutzerId !== undefined && m.bearbeiter_id === benutzerId,
  };
}

const isBestaetigungOffen = (m: Meldung): boolean => m.bestaetigung_pflicht && !m.ist_bestaetigt;

/**
 * Was an einer Meldung als Nächstes zu tun ist (`12-kommunikation.md`, Abschnitt 1). Die Bestätigung
 * geht vor allem anderen: Auf sie wartet, wer gemeldet hat.
 */
export function getNaechsterSchritt(
  m: Meldung,
  uebernahme: UebernahmeAnzeige | undefined,
  { darf, benutzerId }: Recht,
): Schritt {
  if (!darf) return { fuss: [], mehr: [], hasHaupt: false };
  const bearbeiter = m.ist_offen ? getBearbeiter(m, uebernahme, benutzerId) : null;
  if (isBestaetigungOffen(m))
    return {
      fuss: ['bestaetigen'],
      mehr: !m.ist_offen ? ['oeffnen'] : bearbeiter ? ['erledigen'] : ['uebernehmen', 'erledigen'],
      hasHaupt: true,
    };
  if (!m.ist_offen) return { fuss: ['oeffnen'], mehr: [], hasHaupt: false };
  if (isUnbearbeitet(m))
    return {
      fuss: ['lesen', 'erledigen'],
      mehr: bearbeiter ? [] : ['uebernehmen'],
      hasHaupt: true,
    };
  if (bearbeiter && !bearbeiter.isIch)
    return { fuss: ['uebernehmenVon', 'erledigen'], mehr: [], hasHaupt: false };
  // Auf eine Sofortmeldung folgt meist ein Auftrag.
  const isAuftragOffen = istSofort(m) && !hasGeltendenAuftrag(m);
  if (bearbeiter)
    return {
      fuss: isAuftragOffen ? ['erledigen', 'auftrag'] : ['erledigen'],
      mehr: [],
      hasHaupt: true,
    };
  // Den Auftrag hat jemand: An der Meldung selbst bleibt, sie abzuhaken.
  if (hasGeltendenAuftrag(m)) return { fuss: ['erledigen'], mehr: ['uebernehmen'], hasHaupt: true };
  return {
    fuss: ['uebernehmen', isAuftragOffen ? 'auftrag' : 'erledigen'],
    mehr: isAuftragOffen ? ['erledigen'] : [],
    hasHaupt: true,
  };
}

/** Diese Tasten fragen nach und passen deshalb nicht in „Mehr“. */
const NUR_IM_FUSS: ReadonlySet<SchrittKey> = new Set(['bestaetigen', 'uebernehmenVon']);

/**
 * In der Sicht „Lage“ geht es darum, sie einzuarbeiten; was an der Meldung selbst zu tun ist, kommt
 * danach. Nur die Bestätigung bleibt davor: Auf sie wartet, wer gemeldet hat.
 */
export function addEinarbeiten({ fuss, mehr }: Schritt): Schritt {
  const alle = [...fuss, ...mehr];
  const unten = alle.filter((key) => NUR_IM_FUSS.has(key));
  return {
    fuss: unten.includes('bestaetigen') ? [...unten, 'einarbeiten'] : ['einarbeiten', ...unten],
    mehr: alle.filter((key) => !NUR_IM_FUSS.has(key)),
    hasHaupt: true,
  };
}

/**
 * Wohin „Gelesen, nächste“ führt: zur obersten, die noch jemand lesen oder bestätigen muss. Was
 * inzwischen oben dazukam, geht damit vor. `null`: Es ist keine mehr da.
 */
export function findNaechste(gruppen: readonly Gruppe[], offen: number): number | null {
  const naechste = gruppen
    .flatMap((g) => g.meldungen)
    .find((m) => m.id !== offen && (isUnbearbeitet(m) || (m.ist_offen && isBestaetigungOffen(m))));
  return naechste?.id ?? null;
}
