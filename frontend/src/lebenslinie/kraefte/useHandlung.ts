import { useState } from 'react';
import { fehlerText } from '../../api/client';
import { isGedeckt, useAblehnungen, useIsUeberholt, type SachenMarke } from '../bausteine';
import type { Senden } from './useFormular';
import type { Rueckwege } from './useRueckwege';

/** Ein Schritt, der mit einem Druck gilt und kein Feld hat, an dem seine Ablehnung stünde. */
interface Handlung {
  vorgang: string;
  /** Woran er etwas ändert: So lange nimmt dort kein anderer Schritt etwas an (`laeuftAn`). */
  sachen: readonly string[];
  /** Was mit seinem Gelingen überholt ist (`useFormular`). */
  betrifft: () => readonly string[];
  send: () => Promise<void>;
  /** „San-Zug nicht übernommen“; der Grund kommt dahinter. */
  scheitert: string;
  /** Der ganze Satz für einen Fehler, der etwas anderes sagt, etwa dass die Hälfte gelang. */
  nennt?: (e: unknown) => string | undefined;
}

/**
 * Führt solche Schritte aus und hält je Vorgang, woran der letzte Versuch scheiterte, bis an derselben
 * Sache etwas gelingt. Der Grund steht neben der Taste (`grundVon`); ist die Akte zu, steht er im
 * Rahmen (`useFormular`).
 */
export function useHandlung(wege: Rueckwege, onSenden: Senden) {
  const { merke } = useAblehnungen();
  const isUeberholt = useIsUeberholt();
  const [alle, setGruende] = useState<ReadonlyMap<string, { text: string; marke: SachenMarke }>>(
    new Map(),
  );
  const gruende = new Map([...alle].filter(([, { marke }]) => !isUeberholt(marke)));
  /**
   * Läuft an einer davon ein Schritt? Dann nähme `run` ihn nicht an: Jede Taste ist damit gesperrt,
   * bevor jemand sie drückt, mit denselben `sachen`.
   */
  const laeuftAn = (sachen: readonly string[]) => sachen.some(wege.isBelegt);
  /** Meldet, ob es gelang. */
  const run = async ({
    vorgang,
    sachen,
    betrifft,
    send,
    scheitert,
    nennt,
  }: Handlung): Promise<boolean> => {
    if (laeuftAn(sachen)) return false;
    const abgeloest = betrifft();
    setGruende(
      (davor) =>
        new Map([...davor].filter(([v, g]) => v !== vorgang && !isGedeckt(g.marke, abgeloest))),
    );
    try {
      await onSenden({
        vorgang,
        send: () => wege.track(sachen, send),
        ablehnung: (grund, e) => nennt?.(e) ?? `${scheitert}: ${grund}`,
        betrifft,
      });
      return true;
    } catch (e) {
      const text = nennt?.(e) ?? `${scheitert}: ${fehlerText(e)}`;
      const grund = { text, marke: merke(betrifft()) };
      setGruende((davor) => new Map(davor).set(vorgang, grund));
      return false;
    }
  };
  return {
    run,
    laeuftAn,
    grundVon: (vorgang: string) => gruende.get(vorgang)?.text,
    /** Alle, in der Folge, in der sie kamen. */
    gruende: [...gruende.values()].map(({ text }) => text),
  };
}
