import { auftragAbschlussCursor } from '../../api/auftraege';
import type { Auftrag, BefehlKopf, Meldung } from '../../api/types';
import { prioRang } from '../../kommunikation';
import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';
import {
  getBefehlSchritt,
  getSchritt,
  isQuittungUeberfaellig,
  isVollzugUeberfaellig,
  type Schritt,
} from './schritt';

export type GruppenKey =
  'auftrag_fehlt' | 'quittung' | 'abnahme' | 'laeuft' | 'entwurf' | 'abgeschlossen';

/** Was in der Liste steht. Gemischt wird erst hier, nie im Cache: Der hält je Schlüssel nur eine Art. */
export type Eintrag =
  | { art: 'auftrag'; auftrag: Auftrag }
  | { art: 'befehl'; befehl: BefehlKopf }
  | { art: 'meldung'; meldung: Meldung };

export interface Dinge {
  auftraege: readonly Auftrag[];
  befehle: readonly BefehlKopf[];
  /** Sofortmeldungen, aus denen noch kein Auftrag wurde ({@link findOhneAuftrag}). */
  sofortmeldungen: readonly Meldung[];
}

export interface Gruppe {
  key: GruppenKey;
  eintraege: Eintrag[];
}

/** So stehen sie untereinander. */
export const FOLGE: readonly GruppenKey[] = [
  'auftrag_fehlt',
  'quittung',
  'abnahme',
  'laeuft',
  'entwurf',
  'abgeschlossen',
];

export const GRUPPE_TITEL: Record<GruppenKey, string> = {
  auftrag_fehlt: 'Auftrag fehlt',
  quittung: 'Quittung fehlt',
  abnahme: 'Abnahme fehlt',
  laeuft: 'Läuft',
  entwurf: 'Entwürfe',
  abgeschlossen: 'Abgeschlossen',
};

/** Der Key einer Zeile, zugleich ihre `id`; „auftrag-5“ steht in der Adresse als `auftrag=5`. */
export type Ziel = `${Eintrag['art']}-${number}`;
export const auftragZiel = (id: number): Ziel => `auftrag-${id}`;
export const befehlZiel = (id: number): Ziel => `befehl-${id}`;

export function toZiel(e: Eintrag): Ziel {
  if (e.art === 'auftrag') return auftragZiel(e.auftrag.id);
  return e.art === 'befehl' ? befehlZiel(e.befehl.id) : `meldung-${e.meldung.id}`;
}

export const toEintraege = ({ auftraege, befehle, sofortmeldungen }: Dinge): Eintrag[] => [
  ...auftraege.map((auftrag) => ({ art: 'auftrag' as const, auftrag })),
  ...befehle.map((befehl) => ({ art: 'befehl' as const, befehl })),
  ...sofortmeldungen.map((meldung) => ({ art: 'meldung' as const, meldung })),
];

const GRUPPE: Record<Schritt, GruppenKey> = {
  aufgehoben: 'abgeschlossen',
  abgenommen: 'abgeschlossen',
  abnahme: 'abnahme',
  quittung: 'quittung',
  laeuft: 'laeuft',
};

function gruppeVon(e: Eintrag): GruppenKey {
  if (e.art === 'auftrag') return GRUPPE[getSchritt(e.auftrag)];
  return e.art === 'befehl' ? getBefehlSchritt(e.befehl) : 'auftrag_fehlt';
}

interface Rang {
  /** Der Server nennt überfällig, was noch fehlt; eine Meldung und ein Befehl haben keine Frist. */
  isSpaet?: boolean;
  prio: number;
  /** Bis wann der Schritt fällig ist, der fehlt. */
  frist: string | null;
  seit: string;
  id: number;
}

function rangVon(e: Eintrag): Rang {
  if (e.art === 'meldung')
    return {
      prio: prioRang('sofort'),
      frist: null,
      seit: e.meldung.ereigniszeit,
      id: e.meldung.id,
    };
  if (e.art === 'befehl') {
    const { freigegeben_at, erstellt_at, id } = e.befehl;
    return { prio: prioRang('normal'), frist: null, seit: freigegeben_at ?? erstellt_at, id };
  }
  const a = e.auftrag;
  const frist = getSchritt(a) === 'quittung' ? a.frist_at : a.erledigungsfrist_at;
  return {
    isSpaet: isQuittungUeberfaellig(a) || isVollzugUeberfaellig(a),
    prio: prioRang(a.prioritaet),
    frist: frist ?? null,
    seit: a.erteilt_at,
    id: a.id,
  };
}

/** Was keine Frist hat, kommt nach allem, was eine hat. */
const vergleicheFrist = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b);

/**
 * Zuerst das Überfällige, auch vor „sofort“: Rot steht oben. Dann Dringendes, dann die Frist, sonst das
 * Älteste: Es wartet am längsten.
 */
function vergleicheOffene(x: Eintrag, y: Eintrag): number {
  const [a, b] = [rangVon(x), rangVon(y)];
  return (
    Number(b.isSpaet ?? false) - Number(a.isSpaet ?? false) ||
    a.prio - b.prio ||
    vergleicheFrist(a.frist, b.frist) ||
    a.seit.localeCompare(b.seit) ||
    a.id - b.id
  );
}

/** Seit wann nichts mehr zu tun ist. Für Aufträge dieselbe Zeit, nach der der Server blättert. */
const befehlEnde = (b: BefehlKopf): string => b.freigegeben_at ?? b.erstellt_at;
const endeVon = (e: Eintrag): string =>
  e.art === 'auftrag'
    ? auftragAbschlussCursor(e.auftrag).zeit
    : e.art === 'befehl'
      ? befehlEnde(e.befehl)
      : e.meldung.ereigniszeit;
const vergleicheAbgeschlossene = (a: Eintrag, b: Eintrag): number =>
  endeVon(b).localeCompare(endeVon(a)) || rangVon(b).id - rangVon(a).id;

/** Die Liste in ihren Gruppen, ohne die leeren. */
export function buildGruppen(dinge: Dinge): Gruppe[] {
  const je = new Map<GruppenKey, Eintrag[]>(FOLGE.map((key) => [key, []]));
  for (const e of toEintraege(dinge)) je.get(gruppeVon(e))!.push(e);
  return FOLGE.map((key) => ({
    key,
    eintraege: je
      .get(key)!
      .sort(key === 'abgeschlossen' ? vergleicheAbgeschlossene : vergleicheOffene),
  })).filter((g) => g.eintraege.length > 0);
}

/** Offene Sofortmeldungen ohne geltenden Auftrag; ein aufgehobener gilt nicht mehr. */
export const findOhneAuftrag = (meldungen: readonly Meldung[]): Meldung[] =>
  meldungen.filter((m) => m.ist_offen && istSofort(m) && !hasGeltendenAuftrag(m));

/**
 * Die Befehle kommen ganz, die abgeschlossenen Aufträge seitenweise. Bis zum `letzten` geladenen stehen
 * nur die Befehle da, die jünger sind: Sonst schöbe jede weitere Seite Zeilen zwischen die alten.
 */
export const keepBis = (befehle: readonly BefehlKopf[], letzter: Auftrag | null): BefehlKopf[] =>
  befehle.filter(
    (b) =>
      letzter === null ||
      getBefehlSchritt(b) !== 'abgeschlossen' ||
      befehlEnde(b) >= auftragAbschlussCursor(letzter).zeit,
  );
