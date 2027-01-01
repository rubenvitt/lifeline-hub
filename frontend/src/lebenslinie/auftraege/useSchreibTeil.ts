import { useLayoutEffect, useRef, type RefObject } from 'react';
import { scheiterText } from '../bausteine';
import { useEntwurf, useHasEntwurf } from '../kraefte/useEntwurf';
import { auftragWeg } from '../kraefte/useRueckwege';
import { teilZiel, type AuftragLage, type SchreibTeil } from './auftragLage';

/** Jedes neue Objekt ist ein Druck auf die Taste, die den Teil öffnet. */
export type Geoeffnet = { teil: SchreibTeil } | null;

/** Steht der Teil da? Nach dem Druck, und solange noch etwas darin steht, das niemand gesendet hat. */
export function useIsTeilOffen(
  { einsatzId, auftrag }: AuftragLage,
  teil: SchreibTeil,
  geoeffnet: Geoeffnet,
): boolean {
  const hasEntwurf = useHasEntwurf(teilZiel(einsatzId, auftrag.id, teil));
  return geoeffnet?.teil === teil || hasEntwurf;
}

/** Mit dem Druck, der ihn öffnet, steht der Fokus im ersten Feld; steht er nur noch da, nicht. */
export function useFokusImTeil(
  flaeche: RefObject<HTMLElement | null>,
  teil: SchreibTeil,
  geoeffnet: Geoeffnet,
) {
  const zuletzt = useRef<Geoeffnet>(null);
  useLayoutEffect(() => {
    if (geoeffnet?.teil === teil && geoeffnet !== zuletzt.current) {
      flaeche.current
        ?.querySelector<HTMLElement>('textarea, input')
        ?.focus({ preventScroll: true });
      // Der ganze Teil, nicht nur das Feld: Die Taste darunter gehört dazu.
      flaeche.current?.scrollIntoView?.({ block: 'nearest' });
    }
    zuletzt.current = geoeffnet;
  });
}

/** Der Entwurf eines Teils und sein einer Weg zum Server. */
export function useSchreibTeil<T extends object>(
  { einsatzId, auftrag: a, wege, senden }: AuftragLage,
  teil: SchreibTeil,
  leer: T,
  onZu: () => void,
) {
  const entwurf = useEntwurf<T>(teilZiel(einsatzId, a.id, teil), leer);
  const hasEntwurf = useHasEntwurf(teilZiel(einsatzId, a.id, teil));
  /** Räumt ihn und schließt den Teil, nicht die Akte. */
  const close = () => {
    entwurf.verwerfen(() => undefined);
    onZu();
  };
  const send = async (
    scheitert: string,
    tu: () => Promise<void>,
    /** Was eine Ablehnung am Entwurf festhält. */
    festhalten?: (e: unknown) => { grund?: string; werte?: Partial<T> } | undefined,
  ) => {
    entwurf.reject(null);
    const sachen = [auftragWeg(a.id)];
    try {
      await senden({
        vorgang: teil,
        send: () => wege.track(sachen, tu),
        ablehnung: (grund, e) => festhalten?.(e)?.grund ?? scheiterText(scheitert, e, grund),
        betrifft: () => sachen,
      });
    } catch (e) {
      const dazu = festhalten?.(e);
      entwurf.reject(dazu?.grund ?? scheiterText(scheitert, e), { werte: dazu?.werte });
      return;
    }
    close();
  };
  return { ...entwurf, hasEntwurf, close, send };
}
