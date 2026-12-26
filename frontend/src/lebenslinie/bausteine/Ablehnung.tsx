import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFokusZurueck } from './fokusZurueck';
import { Taste } from './Taste';
import './Quittung.css';

interface AblehnungAngaben {
  /** Was nicht geschah und warum: „Rückmeldung San-Zug nicht eingetragen: Einsatz ist beendet“. */
  text: string;
  /** Adresse des Formulars, in dem die Eingabe noch steht. */
  ziel: string;
  /**
   * Was in einer Akte mit mehreren Schreibwegen scheiterte: „status-20“. Je Formular und Vorgang gibt
   * es eine Ablehnung; was am einen gelingt, nimmt die des anderen nicht weg.
   */
  vorgang?: string;
}

const MeldeContext = createContext<{
  melde: (ablehnung: AblehnungAngaben) => void;
  /** Ohne `vorgang` jede Ablehnung zu `ziel`. */
  raeume: (ziel: string, vorgang?: string) => void;
  openForm: (ziel: string) => () => void;
  isFormOpen: (ziel: string) => boolean;
} | null>(null);
/** Die neueste zuletzt. */
const ListeContext = createContext<readonly AblehnungAngaben[]>([]);
/** Gezeigt wird immer nur sie. */
const newest = (liste: readonly AblehnungAngaben[]): AblehnungAngaben | undefined =>
  liste[liste.length - 1];

/** Steht im `QuittungProvider`: Eine Quittung und ihre zehn Sekunden ändern an den Ablehnungen nichts. */
export function AblehnungProvider({ children }: { children: ReactNode }) {
  const [liste, setListe] = useState<readonly AblehnungAngaben[]>([]);
  /** Was gerade dasteht. */
  const gezeigt = useRef<AblehnungAngaben>(undefined);
  useLayoutEffect(() => {
    gezeigt.current = newest(liste);
  }, [liste]);
  const meldung = useMemo(() => {
    const ohne = (
      alle: readonly AblehnungAngaben[],
      isErledigt: (a: AblehnungAngaben) => boolean,
    ) => (alle.some(isErledigt) ? alle.filter((a) => !isErledigt(a)) : alle);
    let offen: string | undefined;
    return {
      openForm: (ziel: string) => {
        offen = ziel;
        const gelesen = gezeigt.current;
        if (gelesen?.ziel === ziel) setListe((alle) => ohne(alle, (a) => a === gelesen));
        return () => {
          offen = undefined;
        };
      },
      isFormOpen: (ziel: string) => offen === ziel,
      melde: (neu: AblehnungAngaben) =>
        setListe((alle) => [
          ...ohne(alle, (a) => a.ziel === neu.ziel && a.vorgang === neu.vorgang),
          neu,
        ]),
      raeume: (ziel: string, vorgang?: string) =>
        setListe((alle) =>
          ohne(alle, (a) => a.ziel === ziel && (vorgang === undefined || a.vorgang === vorgang)),
        ),
    };
  }, []);
  return (
    <MeldeContext value={meldung}>
      <ListeContext value={liste}>{children}</ListeContext>
    </MeldeContext>
  );
}

/**
 * Für ein Formular, das schon zu ist, wenn der Server ablehnt: `melde` stellt die Ablehnung hin, bis
 * jemand sie schließt; `raeume` nimmt sie weg, wenn sie nicht mehr gilt. `openForm` ruft das
 * Formular, sobald es dasteht, und sein Ergebnis, wenn es zugeht: Nur die gezeigte geht damit, denn
 * was dahinter wartet, hat noch niemand gelesen.
 */
export function useAblehnungen() {
  const kontext = useContext(MeldeContext);
  if (!kontext)
    throw new Error('useAblehnungen muss innerhalb von <QuittungProvider> verwendet werden');
  return kontext;
}

/** Die eine Stelle der Ablehnungen: die neueste, nach „Schließen“ die nächste. */
export function AblehnungPlatz({ onOeffnen }: { onOeffnen: (ziel: string) => void }) {
  const { raeume, isFormOpen } = useAblehnungen();
  const liste = useContext(ListeContext);
  const ablehnung = newest(liste);
  const fokus = useFokusZurueck(ablehnung);
  if (!ablehnung) return null;
  const { ziel, vorgang, text } = ablehnung;
  const open = () => {
    // Steht das Formular schon da, räumt es sie nicht noch einmal.
    if (isFormOpen(ziel)) raeume(ziel, vorgang);
    onOeffnen(ziel);
  };
  return (
    <div className="ll-rahmen-ablehnung" {...fokus}>
      <div className="ll-quittung">
        <span role="alert" className="ll-quittung-text">
          {text}
        </span>
        <Taste onClick={open}>Öffnen</Taste>
        <Taste onClick={() => raeume(ziel, vorgang)}>Schließen</Taste>
      </div>
    </div>
  );
}
