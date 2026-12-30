import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import type { Meldung } from '../../api/types';
import { Akte, Taste, Zustandszeile } from '../bausteine';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { MeldungStand } from './MeldungZeile';
import './MeldungAkte.css';

interface MeldungAkteProps {
  /** Fehlt, solange sie einzeln geladen wird. */
  meldung: Meldung | undefined;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
  jetzt: Date;
  zeit: (utc: string) => string;
}

/** Eine Meldung ganz: von wem, wann, und der Wortlaut, wie er kam. */
export function MeldungAkte({ meldung, zustand, fehler, onErneut, jetzt, zeit }: MeldungAkteProps) {
  // Erledigt sie jemand anders, verlässt sie die Liste und lädt einzeln neu: Der Text bleibt stehen.
  const { ding: m } = useLetzterStand(meldung);
  if (!m)
    return (
      <Akte titel="Meldung" kopf={null} fuss={null}>
        {zustand === 'fehler' ? (
          <div className="ll-meldung-fehler">
            <Zustandszeile zustand="nichtGeladen" text="Meldung" />
            <p>{fehlerText(fehler)}</p>
            <Taste onClick={onErneut}>Erneut laden</Taste>
          </div>
        ) : (
          <Zustandszeile
            zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'}
            text="Meldung"
          />
        )}
      </Akte>
    );
  return (
    <Akte
      titel={m.absender}
      kopf={
        <span>
          Nr. {m.lfd_nr}, {zeit(m.ereigniszeit)}
        </span>
      }
      fuss={null}
    >
      <p className="ll-meldung-wortlaut">{m.inhalt}</p>
      <MeldungStand meldung={m} jetzt={jetzt} zeit={zeit} />
    </Akte>
  );
}
