import { useRef, useState } from 'react';
import { werteZuPatch, type EntwurfWerte } from '../../etb/entwuerfe/entwurfModell';

interface Ablehnung {
  /** Was abgelehnt wurde. Ist der Entwurf seither geändert, auch im ETB, gilt sie nicht mehr. */
  inhalt: string;
  grund: string;
}

const readInhalt = (werte: EntwurfWerte) => JSON.stringify(werteZuPatch(werte));

/**
 * Was aus den gesendeten Entwürfen wurde. Der Rahmen hält es, nicht die Schreibzeile: Auf Seiten ohne
 * sie (ETB, Einstellungen, Druck) gibt es sie nicht, und die Antwort kann gerade dort eintreffen. Nach
 * einem Neuladen ist es weg, der Entwurf steht dann als begonnen da.
 */
export function useAblehnungen() {
  const [alle, setAlle] = useState<ReadonlyMap<string, Ablehnung>>(new Map());
  /**
   * Entwürfe, die hinausgehen, angenommen oder verworfen sind. Eine neue Zeile findet sie noch im Gerätespeicher;
   * sie darf sie weder zeigen noch ändern, sonst stünde derselbe Eintrag zweimal im Tagebuch.
   */
  const [abgegeben, setAbgegeben] = useState<ReadonlySet<string>>(new Set());
  /** Gilt schon zwischen zwei Drücken vor dem nächsten Rendern. */
  const jetzt = useRef(abgegeben);
  const change = (neu: ReadonlySet<string>) => {
    jetzt.current = neu;
    setAbgegeben(neu);
  };
  return {
    abgegeben,
    isAbgegeben: (id: string) => jetzt.current.has(id),
    begin: (id: string) => change(new Set(jetzt.current).add(id)),
    /** Nicht angenommen: Der Entwurf gehört wieder der Zeile. */
    retract: (id: string) => change(new Set([...jetzt.current].filter((andere) => andere !== id))),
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
