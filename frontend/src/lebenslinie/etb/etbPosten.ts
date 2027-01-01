import type { AnzeigeKonventionen } from '../../anzeige/format';
import { tagAusgeschrieben, uhrzeit, zeitMitWochentag } from '../../anzeige/zeitDarstellung';
import type { EtbOrdnung } from '../../api/etb';
import type { EtbEintragAnzeige, EtbLesemarke } from '../../api/types';
import { funkprotokollFolge } from '../../components/useFunkprotokollLauf';
import { baueZeilen, type AusstehendeEtbZeile, type EtbZeile } from '../../etb/etbZeile';
import { buendleSystemfolgen, type SystemBuendel } from '../../etb/zeitachseModell';
import type { AbgelehnterEintrag } from '../../offline/queue';

/** Ein gesendeter Eintrag in der Folge. */
export type EintragPosten = Extract<EtbZeile, { art: 'eintrag' }>;
/** Was noch nicht im Buch steht. */
export type PufferPosten = Exclude<EtbZeile, { art: 'eintrag' }>;
/** Eine Zeile des Stroms: ein Eintrag, etwas Vorgemerktes oder eine Folge von Systemeinträgen. */
export type EtbPosten = EintragPosten | PufferPosten | SystemBuendel;

/**
 * Vorgemerkt und gesendet derselbe Schlüssel (`client_id`), sonst gälte der eigene Eintrag beim Senden
 * als neu. Ein Bündel heißt wie sein ältester Eintrag: Wächst eine Folge auf drei, ist nichts Neues da.
 * Abgelehntes heißt nie so: Seine Kennung kann einem Eintrag mit anderem Wortlaut gehören, der im Buch
 * steht (derselbe Entwurf in zwei Fenstern).
 */
export function keyVon(posten: EtbPosten): string {
  if (posten.art === 'buendel') return keyVon(posten.zeilen[0]);
  if (posten.art === 'abgelehnt') return posten.schluessel;
  const daten = posten.art === 'eintrag' ? posten.eintrag : posten.puffer.eintrag;
  return daten.client_id ?? posten.schluessel;
}

/**
 * Nach Nummer gehört ein Eintrag zum Tag, an dem er eingetragen ist, nach Zeit zum Tag des Geschehens:
 * So steht jeder Tag genau einmal da und die Folge bleibt die des Servers.
 */
const tagVon = (e: EtbEintragAnzeige, ordnung: EtbOrdnung) =>
  ordnung === 'zeit' ? e.ereigniszeit : e.received_at;

const tagText = (utc: string, konventionen: AnzeigeKonventionen) =>
  tagAusgeschrieben(utc, konventionen);

export function tagesKopf(
  posten: EtbPosten,
  ordnung: EtbOrdnung,
  konventionen: AnzeigeKonventionen,
): string {
  if (posten.art === 'buendel') return tagesKopf(posten.zeilen[0], ordnung, konventionen);
  // Vorgemerktes steht unter seinem eigenen Kopf.
  if (posten.art !== 'eintrag') return '';
  return tagText(tagVon(posten.eintrag, ordnung), konventionen);
}

/**
 * Ein freigegebener Lagebericht oder Befehl: Der Server schreibt ihn gegliedert, aus derselben Vorlage.
 * Jeder andere Eintrag steht Zeichen für Zeichen da, auch mit Sternen und Rauten.
 */
export const isGegliedert = (e: EtbEintragAnzeige): boolean =>
  e.lagebericht_id != null || e.befehl_id != null;

/** Wann es geschah. Gehört es zu einem anderen Tag als der Kopf darüber, mit seinem Tag. */
export function zeitText(
  e: EtbEintragAnzeige,
  ordnung: EtbOrdnung,
  konventionen: AnzeigeKonventionen,
): string {
  return tagText(e.ereigniszeit, konventionen) === tagText(tagVon(e, ordnung), konventionen)
    ? uhrzeit(e.ereigniszeit, konventionen)
    : zeitMitWochentag(e.ereigniszeit, konventionen);
}

interface PostenOptionen {
  ordnung: EtbOrdnung;
  konventionen: AnzeigeKonventionen;
  /** Wo jemand Systemeinträge sucht, steht jeder für sich. */
  ohneBuendel?: boolean;
  /** Nummer der Lesemarke: Die Linie „Neu seit“ steht nie in einem Bündel. */
  brichtNach?: number | null;
  /** Kennungen, die für sich stehen: Dorthin führt ein Verweis. */
  einzeln?: ReadonlySet<number>;
  hatDokument?: (eintragId: number) => boolean;
}

/** Aus der Liste des Servers (neueste zuerst) die Folge des Stroms, Systemeinträge ab drei gebündelt. */
export function buildPosten(
  eintraege: readonly EtbEintragAnzeige[],
  { ordnung, konventionen, ohneBuendel, brichtNach, einzeln, hatDokument }: PostenOptionen,
): EtbPosten[] {
  const zeilen = funkprotokollFolge(baueZeilen({ eintraege, ausstehend: [], abgelehnt: [] }));
  const tage: EtbZeile[][] = [];
  let zuletzt: string | null = null;
  for (const zeile of zeilen) {
    const tag = tagesKopf(zeile, ordnung, konventionen);
    if (tag === zuletzt) tage[tage.length - 1].push(zeile);
    else tage.push([zeile]);
    zuletzt = tag;
  }
  return tage.flatMap((tag) =>
    buendleSystemfolgen(tag, {
      aus: ohneBuendel,
      hatDokument,
      brichtNach: (z) => z.art === 'eintrag' && z.eintrag.lfd_nr === brichtNach,
      einzeln: (z) => z.art === 'eintrag' && (einzeln?.has(z.eintrag.id) ?? false),
    }),
  );
}

/**
 * Was noch nicht im Buch steht, Abgelehntes zuletzt: Daran ist etwas zu tun. Ausstehendes, das der Server
 * schon hat, fällt weg, auch wenn die Warteschlange es erst im nächsten Augenblick räumt. Abgelehntes nie:
 * Steht seine Kennung im Buch, dann mit anderem Wortlaut.
 */
export function buildVorgemerkt(
  eintraege: readonly EtbEintragAnzeige[],
  puffer: {
    ausstehend: readonly AusstehendeEtbZeile[];
    abgelehnt: readonly AbgelehnterEintrag[];
  },
): PufferPosten[] {
  const da = new Set(eintraege.map((e) => e.client_id).filter((id) => id != null));
  return funkprotokollFolge(baueZeilen({ eintraege: [], ...puffer })).filter(
    (z): z is PufferPosten =>
      z.art === 'abgelehnt' ||
      (z.art === 'ausstehend' && !da.has(z.puffer.eintrag.client_id ?? '')),
  );
}

const eintraegeIn = (posten: readonly EtbPosten[]): EtbEintragAnzeige[] =>
  posten
    .flatMap((p) => (p.art === 'buendel' ? p.zeilen : p.art === 'eintrag' ? [p] : []))
    .map((p) => p.eintrag);

/**
 * Bis zu welcher Nummer „Als gelesen merken“ rückt: höchstens bis vor das Erste, das noch wartet, denn
 * das hat niemand gesehen. `null`, wenn nichts zu merken ist, auch wenn alles Neue noch wartet.
 */
export function findMerkbarBis(
  marke: EtbLesemarke | undefined,
  wartend: readonly EtbPosten[],
  istNeu: (e: EtbEintragAnzeige) => boolean,
): number | null {
  if (marke?.hoechste_lfd_nr == null) return null;
  const wartende = eintraegeIn(wartend);
  if (wartende.length > 0 && wartende.filter(istNeu).length >= marke.neue_anzahl) return null;
  const bis = Math.min(marke.hoechste_lfd_nr, ...wartende.map((e) => e.lfd_nr - 1));
  return bis > (marke.gesichtet_lfd_nr ?? 0) ? bis : null;
}

/**
 * Vor welcher Zeile „Neu seit“ steht: der ersten, die jemand anders seither schrieb. `null`, wenn
 * zwischen der Marke und dem Fenster Einträge fehlen; die Linie stünde dann zu weit unten.
 */
export function findUngelesenAb(
  posten: readonly EtbPosten[],
  istNeu: (e: EtbEintragAnzeige) => boolean,
  { marke, hasAeltere }: { marke: Pick<EtbLesemarke, 'gesichtet_lfd_nr'>; hasAeltere: boolean },
): string | null {
  const nr = marke.gesichtet_lfd_nr;
  if (nr == null) return null;
  if (hasAeltere && !eintraegeIn(posten).some((e) => e.lfd_nr <= nr)) return null;
  const erste = posten.find((p) =>
    p.art === 'buendel'
      ? p.zeilen.some((z) => istNeu(z.eintrag))
      : p.art === 'eintrag' && istNeu(p.eintrag),
  );
  return erste ? keyVon(erste) : null;
}
