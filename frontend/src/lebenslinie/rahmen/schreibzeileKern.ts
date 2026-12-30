import type { EtbTyp } from '../../api/types';
import type { EntwurfWerte } from '../../etb/entwuerfe/entwurfModell';
import type { MetadatenWerte } from '../../etb/schnellerfassungModell';
import { ausStandard, hatVorgabe, type StandardRufname } from '../../etb/standardRufname';
import type { Hand } from './useUmstaende';
import { minHoehe } from './zeitlinieKern';

/**
 * Wo „Eintragen“ steht: als ständige Zeile, als Taste im Kopf, neben den Bereichen oder neben „Als
 * Nächstes“. `null` heißt, hier trägt niemand ein.
 */
export type EintragenOrt = 'reihe' | 'kopf' | 'leiste' | 'linie' | null;

/**
 * Ab welcher Fensterhöhe am Rechner die Zeile steht und ab welcher dazu die Zeitlinie. Übungsband,
 * Kopf, Linie und Zeile nehmen so höchstens ein Viertel der Höhe.
 */
const RECHNER_AB = {
  maus: { reihe: 500, linie: 640 },
  hand: { reihe: 640, linie: 720 },
  handschuh: { reihe: 720, linie: 1000 },
} as const satisfies Record<Hand, object>;

type Hoehe = NonNullable<
  ReturnType<typeof minHoehe> | (typeof RECHNER_AB)[Hand]['reihe' | 'linie']
>;

/**
 * Was am unteren Rand steht. Am Rechner weicht mit der Höhe erst die Zeitlinie, dann wird aus der
 * Zeile eine Taste. Tablet und Handy behalten „Eintragen“ bei jeder Höhe.
 */
export function planeUnten({
  hand,
  istSchmal,
  istRechner,
  istNiedrigerAls,
  hasLinie,
  hasEintragen,
}: {
  hand: Hand;
  istSchmal: boolean;
  istRechner: boolean;
  istNiedrigerAls: (hoehe: Hoehe) => boolean;
  /** Diese Seite hat eine Zeitlinie, wenn die Höhe reicht. */
  hasLinie: boolean;
  /** Auf dieser Seite darf diese Person eintragen. */
  hasEintragen: boolean;
}): { isMitLinie: boolean; ort: EintragenOrt } {
  const ab =
    istRechner && hasEintragen ? RECHNER_AB[hand].linie : minHoehe({ hand, istSchmal, istRechner });
  const isMitLinie = hasLinie && ab !== null && !istNiedrigerAls(ab);
  if (!hasEintragen) return { isMitLinie, ort: null };
  if (istRechner)
    return { isMitLinie, ort: istNiedrigerAls(RECHNER_AB[hand].reihe) ? 'kopf' : 'reihe' };
  return { isMitLinie, ort: istSchmal && isMitLinie ? 'linie' : 'leiste' };
}

/** Seiten mit Angaben zu Personen: Dort gehen die Felder erst auf Druck auf. */
const ZU: ReadonlySet<string | undefined> = new Set(['personen', 'chat', 'infotelefon']);

export const isZu = (modul: string | undefined): boolean => ZU.has(modul);

export type Seite = 'von' | 'an';

/**
 * Welche der Felder „Von“ und „An“ dastehen. Es fehlt nur, was die eigene Stelle ausfüllt. Was eine
 * Hand gesetzt hat, steht da, sonst ginge es ungesehen mit.
 */
export function findSeiten({
  typ,
  metadaten,
  standard,
  isEntschieden,
  bearbeitet,
}: {
  typ: EtbTyp;
  metadaten: MetadatenWerte;
  standard: StandardRufname | null;
  /** Ob feststeht, dass es keinen eigenen Rufnamen gibt. Vorher tauchte ein Feld auf und verschwände. */
  isEntschieden: boolean;
  /** In diesem Feld wird gerade geschrieben. */
  bearbeitet: Seite | DazuFeld | null;
}): Seite[] {
  return (['von', 'an'] as const).filter((seite) => {
    if (seite === bearbeitet || metadaten[seite]) return true;
    if (ausStandard(seite, metadaten, standard, typ)) return false;
    return isEntschieden || !hatVorgabe(seite, typ);
  });
}

/** Dateien wählt man nur im Tagebuch; von hier gesendet, fehlten sie dem Eintrag. */
export const describeDateien = (zahl: number): string | null =>
  zahl === 0
    ? null
    : `${zahl === 1 ? '1 Datei geht' : `${zahl} Dateien gehen`} nur im Tagebuch mit`;

/** Was unter „Dazu“ steht, in der Reihenfolge der Felder. */
export type DazuFeld = 'meldeweg' | 'veranlassung' | 'eingang' | 'dateien';

/**
 * Was davon gesetzt ist und deshalb auch zugeklappt dasteht. Beim Meldungseingang zählt die Wahl von
 * Hand, an wie aus; die Vorgabe nicht.
 */
export function getGesetztes({
  metadaten: { meldeweg, veranlassung },
  nurProtokollieren,
  isEingangMoeglich = true,
  zahlDateien = 0,
}: Pick<EntwurfWerte, 'metadaten' | 'nurProtokollieren'> & {
  /** Ob ein Eintrag dieser Art den Meldungseingang hat (`etb/eintragPruefung.ts`). */
  isEingangMoeglich?: boolean;
  zahlDateien?: number;
}): DazuFeld[] {
  const felder: DazuFeld[] = [];
  if (meldeweg) felder.push('meldeweg');
  if (veranlassung) felder.push('veranlassung');
  if (isEingangMoeglich && nurProtokollieren !== undefined) felder.push('eingang');
  if (zahlDateien > 0) felder.push('dateien');
  return felder;
}
