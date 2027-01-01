import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { rollSchluessel } from '../../routing/rollGedaechtnis';
import { keyVon, type EtbPosten, type PufferPosten } from './etbPosten';

/** Die offene Zeile und was sie ist. */
interface Offen {
  key: string;
  art: EtbPosten['art'];
}

/** Was je Verlaufseintrag offen war: Wer aus einem Auftrag zurückkommt, findet es wieder so. */
const offenJeOrt = new Map<string, Offen | null>();

/** Welche Zeile des Tagebuchs offen ist, höchstens eine. */
export function useOffen() {
  const ort = rollSchluessel(useLocation());
  const [offen, setOffen] = useState<Offen | null>(() => offenJeOrt.get(ort) ?? null);
  useEffect(() => {
    offenJeOrt.set(ort, offen);
  }, [ort, offen]);

  return {
    offen: offen?.key ?? null,
    open: (posten: EtbPosten) => setOffen({ key: keyVon(posten), art: posten.art }),
    close: () => setOffen(null),
    /** Lehnt der Server Vorgemerktes ab, ist es eine andere Zeile. Was offen war, bleibt es. */
    followAblehnung: (vorgemerkt: readonly PufferPosten[]) => {
      if (offen?.art !== 'ausstehend' || vorgemerkt.some((p) => keyVon(p) === offen.key)) return;
      const jetzt = vorgemerkt.find(
        (p) => p.art === 'abgelehnt' && p.puffer.eintrag.client_id === offen.key,
      );
      if (jetzt) setOffen({ key: keyVon(jetzt), art: jetzt.art });
    },
  };
}
