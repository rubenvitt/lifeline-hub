import { useState } from 'react';
import { fehlerText } from '../../api/client';
import type { Senden } from './useFormular';
import type { Rueckwege } from './useRueckwege';

/** Ein Schritt, der mit einem Druck gilt und kein Feld hat, an dem seine Ablehnung stünde. */
interface Handlung {
  vorgang: string;
  /** Woran er etwas ändert: So lange nimmt dort kein anderer Schritt etwas an. */
  sachen: readonly string[];
  send: () => Promise<void>;
  /** „San-Zug nicht übernommen“; der Grund kommt dahinter. */
  scheitert: string;
}

/**
 * Führt solche Schritte aus und hält je Vorgang, woran der letzte Versuch scheiterte. Der Grund steht
 * neben der Taste (`grundVon`); ist die Akte zu, steht er im Rahmen (`useFormular`).
 */
export function useHandlung(wege: Rueckwege, onSenden: Senden) {
  const [gruende, setGruende] = useState<ReadonlyMap<string, string>>(new Map());
  const setGrund = (vorgang: string, grund: string | undefined) =>
    setGruende((alle) => {
      const neu = new Map(alle);
      if (grund === undefined) neu.delete(vorgang);
      else neu.set(vorgang, grund);
      return neu;
    });
  /** Meldet, ob es gelang. */
  const run = async ({ vorgang, sachen, send, scheitert }: Handlung): Promise<boolean> => {
    if (sachen.some(wege.isBelegt)) return false;
    setGrund(vorgang, undefined);
    try {
      await onSenden({
        vorgang,
        send: () => wege.track(sachen, send),
        ablehnung: (grund) => `${scheitert}: ${grund}`,
      });
      return true;
    } catch (e) {
      setGrund(vorgang, `${scheitert}: ${fehlerText(e)}`);
      return false;
    }
  };
  return {
    run,
    grundVon: (vorgang: string) => gruende.get(vorgang),
    /** Alle, in der Folge, in der sie kamen. */
    gruende: [...gruende.values()],
  };
}
