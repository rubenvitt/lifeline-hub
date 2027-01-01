import { useState } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { Taste, Zustandszeile } from '../bausteine';
import './Listenseite.css';

interface ListenStandProps {
  /** Was da stünde: „Meldungen“. */
  was: string;
  query: { error: unknown; isFetching: boolean };
  onErneut: () => void;
  isOhneNetz: boolean;
}

function Erneut({ query, onErneut }: Pick<ListenStandProps, 'query' | 'onErneut'>) {
  return (
    <Taste laeuft={query.isFetching} laeuftText="Lädt" onClick={onErneut}>
      Erneut laden
    </Taste>
  );
}

/** Eine Liste ist da, aber nicht die neueste: `stand` sagt, von wann. */
export function AlterStand({
  stand,
  isOhneNetz,
  ...erneut
}: { stand: string } & Omit<ListenStandProps, 'was'>) {
  return (
    <div className="ll-listenseite-zeile">
      <Zustandszeile zustand="alt" text={stand} />
      {!isOhneNetz && <Erneut {...erneut} />}
    </div>
  );
}

/** Eine Liste ist nicht da: warum, und wie sie kommt. */
export function OhneListe({
  zustand,
  was,
  isOhneNetz,
  ...erneut
}: { zustand: Exclude<AbrufZustand, 'daten'> } & ListenStandProps) {
  if (zustand === 'laden') return <Zustandszeile zustand="laedt" text={was} />;
  if (zustand === 'gesperrt') return <Zustandszeile zustand="keineFreigabe" text={was} />;
  return (
    <div className="ll-listenseite-zeile">
      <Zustandszeile zustand="nichtGeladen" text={was} />
      {erneut.query.error != null && <p>{fehlerText(erneut.query.error)}</p>}
      {!isOhneNetz && <Erneut {...erneut} />}
    </div>
  );
}

/** Beim Hinabblättern fielen die neuesten aus der Liste (`listenFenster.ts`): Hier kommen sie zurück. */
export function ZuDenNeuesten({
  show,
  isOhneNetz,
}: {
  /** Antwortet, ob es gelang. */
  show: () => Promise<boolean>;
  isOhneNetz: boolean;
}) {
  const [laeuft, setLaeuft] = useState(false);
  const [isGescheitert, setIsGescheitert] = useState(false);
  const press = async () => {
    setLaeuft(true);
    setIsGescheitert(false);
    try {
      setIsGescheitert(!(await show()));
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <div className="ll-listenseite-zeile">
      <Taste
        laeuft={laeuft}
        laeuftText="Lädt"
        gesperrt={isOhneNetz ? 'ohne Netz' : undefined}
        onClick={() => void press()}
      >
        Zu den neuesten
      </Taste>
      {isGescheitert && <p role="alert">Die neuesten ließen sich nicht laden.</p>}
    </div>
  );
}
