/**
 * Höchststand des Buchs, den die geladene Liste kennen kann (LLH-2518, Zeit-Ordnung).
 *
 * `EtbZeitachse` nimmt in der Zeit-Ordnung die höchste Nummer des Buchs als Wassermarke beim
 * Einfrieren und als Höchststand des Hinweises „Nachtrag weiter oben“ (`einfrieren`,
 * `nachtraegeOberhalb`, I2). Beide setzen voraus: was unter dem Höchststand liegt und in die
 * geladenen Seiten gehört, steht schon in ihnen. Neu ist dann nur, was darüber ankommt.
 *
 * Die Lesemarke allein trägt das nicht: Liste und Lesemarke werden nach einem `etb`-Ereignis
 * parallel neu gelesen, ihre Ankunft ist ungeordnet. Wird ein Nachtrag N committet, nachdem die
 * Liste gelesen ist und bevor die Lesemarke gelesen wird, zählt die Lesemarke N, die Liste aber
 * nicht. Kommt N mit dem nächsten Abruf, liegt er nicht über dem Höchststand: der Hinweis fehlt,
 * und eingefroren springt N ein, statt zurückgehalten zu werden. Die Reihenfolge der Ankunft
 * (`dataUpdatedAt`) sagt nichts über die der Lesevorgänge am Server.
 *
 * Deshalb trägt jede Seite den Stand der Lesemarke, der VOR ihrem Abruf vorlag
 * (`lesemarkeVorAbruf`): Was die Lesemarke da zählte, war vor dem Lesen der Seite committet, steht
 * also in ihr, sofern es zu ihr gehört. Der Höchststand der Liste ist das Kleinste über ihre
 * Seiten (`buchstandDerSeiten`). Damit er nicht hinter dem Buch herläuft, wartet der Abruf auf
 * eine Lesemarke, die eben (mit demselben Ereignis) neu gelesen wird.
 */
import {
  isCancelledError,
  onlineManager,
  replaceEqualDeep,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type { EtbLesemarke } from '../api/types';

/** Stand der Lesemarke je Seite (das Array der Seite ist der Schlüssel); `null`: Buch leer. */
export type Seitenstaende = WeakMap<object, number | null>;

/**
 * Höchststand, den alle Seiten kennen: das Kleinste ihrer Stände. `undefined`, wenn eine Seite
 * keinen trägt (Lesemarke beim Abruf unbekannt, Seite aus einem gespeicherten Cache) — dann
 * rechnet die Achse wie nach Nummer am Fenster. `null`: das Buch war leer.
 */
export function buchstandDerSeiten(
  seiten: readonly object[] | undefined,
  staende: Seitenstaende,
): number | null | undefined {
  if (seiten == null || seiten.length === 0) return undefined;
  let stand = Infinity;
  for (const seite of seiten) {
    if (!staende.has(seite)) return undefined;
    stand = Math.min(stand, staende.get(seite) ?? -Infinity);
  }
  return stand === -Infinity ? null : stand;
}

/**
 * `structuralSharing` der Liste: teilt wie TanStack (`replaceEqualDeep`) und gibt den Stand der
 * frisch gelesenen Seite an die Seite weiter, die im Cache landet. Ist eine Seite gleich geblieben,
 * behält der Cache ihr altes Array — dessen Inhalt hat der neue Abruf eben bestätigt, also gilt
 * sein Stand. Ohne Weitergabe trüge sie den alten, und der Höchststand bliebe zurück.
 */
export function teilenMitStaenden(staende: Seitenstaende) {
  return (alt: unknown, neu: unknown): unknown => {
    const geteilt = replaceEqualDeep(alt, neu);
    const neueSeiten = seitenVon(neu);
    seitenVon(geteilt)?.forEach((seite, i) => {
      const frisch = neueSeiten?.[i];
      if (frisch == null || frisch === seite) return;
      const stand = staende.get(frisch);
      if (stand !== undefined) staende.set(seite, stand);
    });
    return geteilt;
  };
}

function seitenVon(daten: unknown): readonly object[] | undefined {
  if (daten == null || typeof daten !== 'object' || !('pages' in daten)) return undefined;
  const seiten = (daten as { pages: unknown }).pages;
  return Array.isArray(seiten) ? (seiten as object[]) : undefined;
}

/**
 * Die Lesemarke, wie sie vor dem Abruf einer Seite vorliegt. Ist sie ungültig (dasselbe Ereignis
 * hat sie eben verworfen) oder wird sie gerade gelesen, wartet der Abruf auf den neuen Stand: sonst
 * trüge die Seite den Stand von vor dem Ereignis, und ein Nachtrag auf einer erst später geladenen
 * älteren Seite gälte als neu (I2). Das Neulesen des Ereignisses bricht einen eben begonnenen
 * Abruf ab (`cancelRefetch`); dann schließt er sich dem neuen an. Scheitert die Lesemarke oder ist
 * kein Netz, gilt der gespeicherte Stand: er ist älter als der Abruf, also nie zu hoch.
 */
export async function lesemarkeVorAbruf(
  qc: QueryClient,
  queryKey: QueryKey,
  queryFn: () => Promise<EtbLesemarke>,
): Promise<EtbLesemarke | undefined> {
  for (let versuch = 0; versuch < 3; versuch++) {
    const zustand = qc.getQueryState<EtbLesemarke>(queryKey);
    const frisch =
      zustand?.data !== undefined && !zustand.isInvalidated && zustand.fetchStatus === 'idle';
    if (frisch || !onlineManager.isOnline()) break;
    try {
      // `staleTime: Infinity`: liest nur, was ungültig ist oder fehlt, und schließt sich einem
      // laufenden Abruf an.
      return await qc.fetchQuery({ queryKey, queryFn, staleTime: Infinity });
    } catch (e) {
      if (!isCancelledError(e)) break;
    }
  }
  return qc.getQueryData<EtbLesemarke>(queryKey);
}

/** Merkt am Array der Seite den Stand der Lesemarke vor ihrem Abruf. */
export async function seiteMitStand<T extends object>(
  staende: Seitenstaende,
  lesemarke: () => Promise<EtbLesemarke | undefined>,
  abruf: () => Promise<T>,
): Promise<T> {
  const marke = await lesemarke();
  const seite = await abruf();
  if (marke !== undefined) staende.set(seite, marke.hoechste_lfd_nr ?? null);
  return seite;
}
