import { useEffect, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router';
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
/** Im Test heißt der erste Verlaufseintrag immer gleich, im Betrieb gibt es ihn einmal je Laden. */
export const offenLeerenFuerTests = () => {
  offenJeOrt.clear();
  inFolgeJeOrt.clear();
};

/** Dasselbe für die Zeile in einer aufgeklappten Folge von Systemeinträgen. */
const inFolgeJeOrt = new Map<string, string | null>();

/** Welcher Eintrag in der offenen Folge offen ist. Auch ihn findet wieder, wer zurückkommt. */
export function useOffenInFolge() {
  const ort = rollSchluessel(useLocation());
  const [offen, setOffen] = useState(() => inFolgeJeOrt.get(ort) ?? null);
  useEffect(() => {
    inFolgeJeOrt.set(ort, offen);
  }, [ort, offen]);
  return [offen, setOffen] as const;
}

/** Welche Zeile des Tagebuchs offen ist, höchstens eine. */
export function useOffen() {
  const ort = rollSchluessel(useLocation());
  const isPop = useNavigationType() === 'POP';
  const [offen, setOffen] = useState<Offen | null>(() => offenJeOrt.get(ort) ?? null);
  // „Zur Stelle“ und „Ansehen“ gehen auf derselben Seite weiter. Im Zeichnen statt im Effekt: Sonst stünde
  // der jetzige Stand schon unter dem vorigen Eintrag, bevor ihn jemand liest.
  const [besuch, setBesuch] = useState({ ort, nr: 0 });
  if (besuch.ort !== ort) {
    setBesuch({ ort, nr: isPop ? besuch.nr + 1 : besuch.nr });
    if (isPop) setOffen(offenJeOrt.get(ort) ?? null);
  }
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
    /** Zählt mit jedem Zurück oder Vorwärts auf der Seite: Dort beginnt der Strom wie beim Zurückkommen. */
    besuch: besuch.nr,
    /** Systemeinträge, die in keinem Bündel aufgehen. */
    einzeln,
    open: (posten: EtbPosten) => {
      // Eine Folge, die jemand neu aufklappt, beginnt zu.
      inFolgeJeOrt.delete(ort);
      setOffen(alsOffen(posten));
    },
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
