import type { Person, PzcCode, PzcList, Sichtungskategorie } from '../api/types';

/**
 * Patientenzuweisungscode (LLH-2550, Entwurf
 * `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`, Teil 1): drei
 * Ziffern Rückmeldeindikation, zwei Ziffern Alter, eine Ziffer Behandlungsdringlichkeit. Gespeichert
 * sind Indikation, Dringlichkeit und Liste am Transportstand; das Alter kommt beim Anzeigen aus der
 * Person, eine Korrektur des Alters ändert den Code mit. Rein, ohne React und ohne Uhr: „heute“
 * reicht der Aufrufer als Kalendertag der Anzeigezone herein (`heuteInZone`).
 */

/** Behandlungsdringlichkeit: 1 Notfall, 2 stationär, 3 ambulant. */
export type PzcDringlichkeit = 1 | 2 | 3;

export const PZC_DRINGLICHKEITEN: readonly PzcDringlichkeit[] = [1, 2, 3];

/** Das Wort jeder Dringlichkeit, wie es die Leitstelle hört. */
export const PZC_DRINGLICHKEIT_WORT: Record<PzcDringlichkeit, string> = {
  1: 'Notfall',
  2: 'stationär',
  3: 'ambulant',
};

/** Ob `d` eine Dringlichkeit ist (Wire: Zahl). */
export function isPzcDringlichkeit(d: number | null | undefined): d is PzcDringlichkeit {
  return d === 1 || d === 2 || d === 3;
}

/**
 * Vorschlag aus der Sichtung (SK I → 1, SK II → 2, SK III → 3). SK IV, tot und unverletzt schlagen
 * nichts vor. Nur ein Vorschlag: die Behandlungsdringlichkeit ist nicht die Sichtungskategorie.
 */
export function dringlichkeitAusSichtung(
  sk: Sichtungskategorie | null | undefined,
): PzcDringlichkeit | null {
  switch (sk) {
    case 'sk1':
      return 1;
    case 'sk2':
      return 2;
    case 'sk3':
      return 3;
    default:
      return null;
  }
}

const ISO_DATUM = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/**
 * Lebensalter in vollendeten Jahren am Kalendertag `heute` (beide `YYYY-MM-DD`). Ein Datum in
 * anderer Schreibweise (Altbestand) oder nach `heute` ergibt `null`.
 */
export function lebensalter(geburtsdatum: string, heute: string): number | null {
  const g = ISO_DATUM.exec(geburtsdatum.trim());
  const h = ISO_DATUM.exec(heute);
  if (!g || !h) return null;
  const [gj, gm, gt] = [Number(g[1]), Number(g[2]), Number(g[3])];
  const [hj, hm, ht] = [Number(h[1]), Number(h[2]), Number(h[3])];
  const vorGeburtstag = hm < gm || (hm === gm && ht < gt);
  const jahre = hj - gj - (vorGeburtstag ? 1 : 0);
  return jahre < 0 ? null : jahre;
}

/** Das Alter für den Code: Geburtsdatum vor geschätztem Alter; ohne beides `null`. */
export function pzcAlter(
  p: Pick<Person, 'geburtsdatum' | 'alter_geschaetzt'>,
  heute: string,
): number | null {
  const ausDatum = p.geburtsdatum ? lebensalter(p.geburtsdatum, heute) : null;
  if (ausDatum != null) return ausDatum;
  return p.alter_geschaetzt != null && p.alter_geschaetzt >= 0 ? p.alter_geschaetzt : null;
}

/** Zwei Ziffern Alter: Säugling unter einem Jahr „00“, ab 99 „99“. */
export function pzcAlterZiffern(jahre: number): string {
  return String(Math.min(99, Math.max(0, Math.floor(jahre)))).padStart(2, '0');
}

/** Die Stelle einer fehlenden Gruppe, so breit wie die Gruppe (Mono). */
const LUECKE = { indikation: '–––', alter: '––', dringlichkeit: '–' } as const;

export type PzcTeil = 'Indikation' | 'Alter' | 'Dringlichkeit';

/** Die Teile in der Folge des Codes. */
export const PZC_TEILE: readonly [PzcTeil, PzcTeil, PzcTeil] = [
  'Indikation',
  'Alter',
  'Dringlichkeit',
];

/** Ein gespeicherter Stand, wie ihn Cache (`transport_pzc_*`) und Verlauf (`pzc_*`) tragen. */
export interface PzcStand {
  indikation?: string | null;
  dringlichkeit?: number | null;
  liste?: string | null;
}

export interface PzcAnzeige {
  /** Die drei Gruppen zum Vorlesen („332“, „67“, „1“), fehlende als Strich gleicher Breite. */
  gruppen: readonly [string, string, string];
  /** Die Gruppen mit Leerzeichen: „332 67 1“. */
  code: string;
  /** Wortlaut der Indikation aus ihrer Liste, `null` ohne Indikation oder ohne geladene Liste. */
  indikationText: string | null;
  alterJahre: number | null;
  dringlichkeit: PzcDringlichkeit | null;
  /** Was dem Code fehlt, in Lesereihenfolge. */
  fehlt: readonly PzcTeil[];
  /** „STEMI / OMI · 67 J · Notfall“; eine Lücke heißt „Alter fehlt“. */
  klartext: string;
}

/** Der Code der Liste `kennung` mit der Nummer `nr`. */
export function pzcCode(
  listen: readonly PzcList[] | undefined,
  kennung: string | null | undefined,
  nr: string | null | undefined,
): PzcCode | undefined {
  if (!kennung || !nr) return undefined;
  return listen?.find((l) => l.key === kennung)?.codes.find((c) => c.number === nr);
}

/**
 * Der Code eines Stands zum Anzeigen, `null` ohne Indikation und ohne Dringlichkeit (dann gibt es
 * keinen PZC, auch wenn das Alter bekannt ist). Fehlt ein Teil, bleibt der Rest lesbar.
 */
export function pzcAnzeige(
  stand: PzcStand,
  person: Pick<Person, 'geburtsdatum' | 'alter_geschaetzt'>,
  listen: readonly PzcList[] | undefined,
  heute: string,
): PzcAnzeige | null {
  const indikation = stand.indikation ?? null;
  const dringlichkeit = isPzcDringlichkeit(stand.dringlichkeit) ? stand.dringlichkeit : null;
  if (indikation == null && dringlichkeit == null) return null;
  const alterJahre = pzcAlter(person, heute);
  const indikationText = pzcCode(listen, stand.liste, indikation)?.text ?? null;
  const gruppen = [
    indikation ?? LUECKE.indikation,
    alterJahre != null ? pzcAlterZiffern(alterJahre) : LUECKE.alter,
    dringlichkeit != null ? String(dringlichkeit) : LUECKE.dringlichkeit,
  ] as const;
  const fehlt: PzcTeil[] = [];
  if (indikation == null) fehlt.push('Indikation');
  if (alterJahre == null) fehlt.push('Alter');
  if (dringlichkeit == null) fehlt.push('Dringlichkeit');
  const klartext = [
    indikation == null ? 'Indikation fehlt' : indikationText,
    alterJahre == null ? 'Alter fehlt' : `${alterJahre} J`,
    dringlichkeit == null ? 'Dringlichkeit fehlt' : PZC_DRINGLICHKEIT_WORT[dringlichkeit],
  ]
    .filter((t): t is string => t != null)
    .join(' · ');
  return {
    gruppen,
    code: gruppen.join(' '),
    indikationText,
    alterJahre,
    dringlichkeit,
    fehlt,
    klartext,
  };
}

/** Der aktuelle Stand einer Person aus dem Cache der Liste bzw. des Detail-GET. */
export function pzcStandVon(
  p: Pick<
    Person,
    'transport_pzc_indikation' | 'transport_pzc_dringlichkeit' | 'transport_pzc_liste'
  >,
): PzcStand {
  return {
    indikation: p.transport_pzc_indikation,
    dringlichkeit: p.transport_pzc_dringlichkeit,
    liste: p.transport_pzc_liste,
  };
}

/** Bereich · Fassung einer Liste, wie die Einstellung „PZC-Liste“ sie nennt. */
export function pzcListenName(l: Pick<PzcList, 'region' | 'version'>): string {
  return `${l.region} · ${l.version}`;
}

/**
 * Die Indikationen einer Liste als gruppierte Auswahl in der Folge der Liste: Gruppe als
 * Überschrift, je Code „332 STEMI / OMI“. Die Suche des `Select` filtert über das `label`, also
 * Nummer und Wortlaut.
 */
export function indikationOptionen(liste: PzcList | undefined): {
  label: string;
  title: string;
  options: { value: string; label: string }[];
}[] {
  const gruppen = new Map<string, { value: string; label: string }[]>();
  for (const c of liste?.codes ?? []) {
    const eintraege = gruppen.get(c.group) ?? [];
    eintraege.push({ value: c.number, label: `${c.number} ${c.text}` });
    gruppen.set(c.group, eintraege);
  }
  return [...gruppen].map(([gruppe, options]) => ({ label: gruppe, title: gruppe, options }));
}

/** Die Dringlichkeiten, die die Liste für den Code erlaubt (fehlt = alle). */
export function erlaubteDringlichkeiten(code: PzcCode | undefined): readonly PzcDringlichkeit[] {
  const erlaubt = code?.urgencies;
  return erlaubt ? PZC_DRINGLICHKEITEN.filter((d) => erlaubt.includes(d)) : PZC_DRINGLICHKEITEN;
}

/**
 * Ein Stand ohne Alter in Worten, für Verlauf und Vormerkung („PZC 332 · Notfall“); `null` ohne
 * PZC. Das Alter rechnet nur die Anzeige des aktuellen Stands.
 */
export function pzcStandText(stand: PzcStand): string | null {
  const d = isPzcDringlichkeit(stand.dringlichkeit) ? stand.dringlichkeit : null;
  if (stand.indikation == null && d == null) return null;
  const teile = [stand.indikation, d != null ? PZC_DRINGLICHKEIT_WORT[d] : null];
  return `PZC ${teile.filter(Boolean).join(' · ')}`;
}
