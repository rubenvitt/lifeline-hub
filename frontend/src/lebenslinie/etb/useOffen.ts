import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { rollSchluessel } from '../../routing/rollGedaechtnis';
import { keyVon, type EtbPosten, type PufferPosten } from './etbPosten';

/** Die offene Zeile und was sie ist. */
interface Offen {
  key: string;
  art: EtbPosten['art'];
  /** Ein Systemeintrag, der für sich steht. */
  system?: number;
}

const alsOffen = (posten: EtbPosten): Offen => ({
  key: keyVon(posten),
  art: posten.art,
  system:
    posten.art === 'eintrag' && posten.eintrag.typ === 'system' ? posten.eintrag.id : undefined,
});

/** Was je Verlaufseintrag offen war: Wer aus einem Auftrag zurückkommt, findet es wieder so. */
const offenJeOrt = new Map<string, Offen | null>();

/** Welche Zeile des Tagebuchs offen ist, höchstens eine. */
export function useOffen() {
  const ort = rollSchluessel(useLocation());
  const [offen, setOffen] = useState<Offen | null>(() => offenJeOrt.get(ort) ?? null);
  useEffect(() => {
    offenJeOrt.set(ort, offen);
  }, [ort, offen]);

  // Ein Bündel schluckte sonst, was jemand liest, sobald der dritte Systemeintrag dazukommt. Zugeklappt
  // steht der Fokus noch darauf, darum gilt es, solange die Seite steht.
  const [einzeln, setEinzeln] = useState<ReadonlySet<number>>(() => new Set());
  const system = offen?.system;
  if (system !== undefined && !einzeln.has(system)) setEinzeln(new Set([...einzeln, system]));

  return {
    offen: offen?.key ?? null,
    /** Systemeinträge, die in keinem Bündel aufgehen. */
    einzeln,
    open: (posten: EtbPosten) => setOffen(alsOffen(posten)),
    close: () => setOffen(null),
    /** Lehnt der Server Vorgemerktes ab, ist es eine andere Zeile. Was offen war, bleibt es. */
    followAblehnung: (vorgemerkt: readonly PufferPosten[]) => {
      if (offen?.art !== 'ausstehend' || vorgemerkt.some((p) => keyVon(p) === offen.key)) return;
      const jetzt = vorgemerkt.find(
        (p) => p.art === 'abgelehnt' && p.puffer.eintrag.client_id === offen.key,
      );
      if (jetzt) setOffen(alsOffen(jetzt));
    },
  };
}
