/**
 * Reiter „Material“ am Gerät (LLH-2536, Entwurf LLH-2298), rein: Gruppen und Reihenfolge der
 * Liste, die Kopfzählung, was auf diesem Gerät vorgemerkt ist und wie viel eine Zählung noch
 * aufnimmt. Ohne Netz und ohne Zeitgeber; Seiten und Hooks lesen von hier.
 *
 * Regel „Was vorgemerkt ist, kennt der Server noch nicht“: Rest, „knapp“ und die Kopfzählung
 * rechnen nur mit dem Stand des Servers. Vorgemerktes steht daneben („−3 ausstehend“) und
 * begrenzt nur, wie viel eine neue Zählung noch annimmt.
 */
import type { EinsatzMaterial, MaterialMovementKind } from '../../api/types';
import { istKnapp, restVon } from '../../kraefte/materialPosten';
import { materialAusfall } from '../../kraefte/materialVerdichtungKern';

type Posten = Pick<
  EinsatzMaterial,
  'id' | 'art' | 'menge' | 'ausgegeben' | 'status' | 'bezeichnung' | 'kategorie'
>;

/** Die zwei Gruppen der Liste, in fester Folge: erst Verbrauchsgut, dann Gerät. */
export interface MaterialGruppen<P extends Posten> {
  verbrauchsgut: P[];
  geraet: P[];
}

const vergleich = new Intl.Collator('de', { sensitivity: 'base', numeric: true });

/**
 * Feste Reihenfolge, damit nichts unter dem Finger springt: Kategorie, dann Bezeichnung, dann
 * Kennung. Ohne Kategorie steht ein Posten hinter allen mit Kategorie.
 */
export function vergleichePosten(a: Posten, b: Posten): number {
  const ka = a.kategorie?.trim() || null;
  const kb = b.kategorie?.trim() || null;
  if (ka !== kb) {
    if (ka == null) return 1;
    if (kb == null) return -1;
    const k = vergleich.compare(ka, kb);
    if (k !== 0) return k;
  }
  return vergleich.compare(a.bezeichnung, b.bezeichnung) || a.id - b.id;
}

/** Teilt die Posten in die zwei Gruppen, je in fester Reihenfolge. */
export function gruppiere<P extends Posten>(liste: readonly P[]): MaterialGruppen<P> {
  const sortiert = [...liste].sort(vergleichePosten);
  return {
    verbrauchsgut: sortiert.filter((em) => em.art === 'verbrauchsgut'),
    geraet: sortiert.filter((em) => em.art === 'geraet'),
  };
}

export interface KopfZaehlung {
  posten: number;
  knapp: number;
  ausfall: number;
}

/** Die Zählung im Kopf: Posten, davon knapp, davon Ausfall (Regel der Materialliste). */
export function kopfZaehlung(liste: readonly Posten[]): KopfZaehlung {
  return {
    posten: liste.length,
    knapp: liste.filter(istKnapp).length,
    ausfall: materialAusfall(liste),
  };
}

/** „12 Posten · 2 knapp · 1 Ausfall“; Teile mit 0 entfallen, die Posten stehen immer. */
export function kopfText(z: KopfZaehlung): string {
  return [
    `${z.posten} Posten`,
    ...(z.knapp > 0 ? [`${z.knapp} knapp`] : []),
    ...(z.ausfall > 0 ? [`${z.ausfall} Ausfall`] : []),
  ].join(' · ');
}

/** Vorgemerkt auf diesem Gerät, je Art, als Mengen. */
export interface Ausstehend {
  issue: number;
  return: number;
}

export const NICHTS_AUSSTEHEND: Ausstehend = { issue: 0, return: 0 };

/** Eine vorgemerkte Bewegung, wie sie die Warteschlange hält (nur, was der Kern braucht). */
export interface VorgemerkteBewegung {
  material_id: number;
  daten: { kind: MaterialMovementKind; quantity: number };
}

/** Summiert die vorgemerkten Bewegungen je Posten. */
export function ausstehendJePosten(
  vorgemerkt: readonly VorgemerkteBewegung[],
): Map<number, Ausstehend> {
  const je = new Map<number, Ausstehend>();
  for (const v of vorgemerkt) {
    const alt = je.get(v.material_id) ?? NICHTS_AUSSTEHEND;
    je.set(v.material_id, { ...alt, [v.daten.kind]: alt[v.daten.kind] + v.daten.quantity });
  }
  return je;
}

/**
 * „−3 ausstehend“ (entnommen), „+2 ausstehend“ (zurückgelegt), beides: „−3 +2 ausstehend“; ohne
 * Vorgemerktes leer.
 */
export function ausstehendText(a: Ausstehend): string {
  const teile = [
    ...(a.issue > 0 ? [`−${a.issue}`] : []),
    ...(a.return > 0 ? [`+${a.return}`] : []),
  ];
  return teile.length > 0 ? `${teile.join(' ')} ausstehend` : '';
}

/** Zahl der vorgemerkten Buchungen als Text: „1 Buchung“, „3 Buchungen“. */
export function buchungenText(n: number): string {
  return n === 1 ? '1 Buchung' : `${n} Buchungen`;
}

/**
 * Wie viel eine Zählung dieser Art noch aufnehmen darf, bevor der Server mit 409 ablehnte:
 * Entnehmen bis zum Rest, Zurücklegen bis zum Ausgegebenen, je abzüglich dessen, was hier schon
 * vorgemerkt oder unterwegs ist. Nie unter 0; ein Gerät zählt nicht.
 */
export function zaehlPlatz(
  em: Pick<EinsatzMaterial, 'art' | 'menge' | 'ausgegeben'>,
  art: MaterialMovementKind,
  belegt: number,
): number {
  if (em.art !== 'verbrauchsgut') return 0;
  const grenze = art === 'issue' ? restVon(em) : Math.max(0, em.ausgegeben);
  return Math.max(0, grenze - belegt);
}

/** Die Teile des Balkens „Bestand“ auf der Zählseite; zusammen ergeben sie immer die Menge. */
export interface BestandsTeile {
  entnommen: number;
  ausstehend: number;
  zaehlung: number;
  rest: number;
}

/**
 * Teilt den Bestand für den Balken der Zählseite: was der Server als entnommen kennt, was auf
 * diesem Gerät zum Entnehmen vorgemerkt ist, die laufende Zählung und der Rest. Beim Zurücklegen
 * kommt die Zählung aus dem Entnommenen. Vorgemerktes Zurücklegen bleibt draußen: der Server
 * kennt es noch nicht, und der Rest wächst erst mit der Buchung.
 */
export function bestandsTeile(
  em: Pick<EinsatzMaterial, 'menge' | 'ausgegeben'>,
  art: MaterialMovementKind,
  gezaehlt: number,
  ausstehendEntnahme: number,
): BestandsTeile {
  const menge = Math.max(0, em.menge);
  const entnommenServer = Math.min(menge, Math.max(0, em.ausgegeben));
  const zaehlung =
    art === 'issue'
      ? Math.min(gezaehlt, Math.max(0, menge - entnommenServer - ausstehendEntnahme))
      : Math.min(gezaehlt, entnommenServer);
  const entnommen = art === 'issue' ? entnommenServer : entnommenServer - zaehlung;
  const ausstehend = Math.min(ausstehendEntnahme, menge - entnommenServer);
  const rest = Math.max(0, menge - entnommen - ausstehend - zaehlung);
  return { entnommen, ausstehend, zaehlung, rest };
}

/** Wortlaut der Art im Segment und in der Sammelzeile. */
export const BEWEGUNG_LABEL: Readonly<Record<MaterialMovementKind, string>> = {
  issue: 'Entnehmen',
  return: 'Zurücklegen',
};

/** Zeile „Letzte Buchungen“: „−3“ für eine Entnahme, „+2“ für ein Zurücklegen. */
export function bewegungMenge(b: { kind: MaterialMovementKind; quantity: number }): string {
  return b.kind === 'issue' ? `−${b.quantity}` : `+${b.quantity}`;
}
