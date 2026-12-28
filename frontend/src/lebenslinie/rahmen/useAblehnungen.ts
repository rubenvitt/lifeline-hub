import { useState } from 'react';
import { werteZuPatch, type EntwurfWerte } from '../../etb/entwuerfe/entwurfModell';

interface Ablehnung {
  /** Was abgelehnt wurde. Ist der Entwurf seither geändert, auch im ETB, gilt sie nicht mehr. */
  inhalt: string;
  grund: string;
}

const readInhalt = (werte: EntwurfWerte) => JSON.stringify(werteZuPatch(werte));

/**
 * Was der Server nicht angenommen hat, je Entwurf. Der Rahmen hält es, nicht die Schreibzeile: Auf
 * Seiten ohne sie (ETB, Einstellungen, Druck) gibt es sie nicht, und die Antwort kann gerade dort
 * eintreffen. Nach einem Neuladen ist es weg, der Entwurf steht dann als begonnen da.
 */
export function useAblehnungen() {
  const [alle, setAlle] = useState<ReadonlyMap<string, Ablehnung>>(new Map());
  /**
   * Der Entwurf, an dem jemand schrieb, als er einen abgelehnten hervorholte. Er kommt zurück, sobald
   * der abgelehnte hinausgeht, und ist bis dahin über „Zeigen“ zu erreichen.
   */
  const [wartend, setWartend] = useState<string | null>(null);
  return {
    wartend,
    setWartend,
    findGrund: (id: string | null, werte: EntwurfWerte): string | null => {
      const ablehnung = id === null ? undefined : alle.get(id);
      return ablehnung?.inhalt === readInhalt(werte) ? ablehnung.grund : null;
    },
    remember: (id: string, werte: EntwurfWerte, grund: string) =>
      setAlle((bisher) => new Map(bisher).set(id, { inhalt: readInhalt(werte), grund })),
    forget: (id: string) =>
      setAlle((bisher) =>
        bisher.has(id) ? new Map([...bisher].filter(([andere]) => andere !== id)) : bisher,
      ),
  };
}

export type Ablehnungen = ReturnType<typeof useAblehnungen>;
