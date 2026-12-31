import type { Einheit } from '../../api/types';
import { einheitDetailPfad } from '../../routing/deeplinks';
import { Rueckfrage, scheiterText, Taste, Verweis } from '../bausteine';
import { useHandlung } from '../kraefte/useHandlung';
import { einheitWeg } from '../kraefte/useRueckwege';
import { useUebernahme } from '../kraefte/useUebernahme';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import type { FolgenRecht } from './folgenRecht';
import type { TeilLage } from './teilLage';

interface NeueEinheitProps {
  lage: TeilLage;
  einheit: Einheit;
  recht: FolgenRecht;
}

/** Die Einheit hinter der Meldung ist da, aber niemand hat sie angemeldet: übernehmen oder abweisen. */
export function NeueEinheit({
  lage: { einsatzId, gesperrt, wege, senden },
  einheit: { id, name },
  recht,
}: NeueEinheitProps) {
  const { uebernehmen, abweisen } = useUebernahme(einsatzId, id, name, wege);
  const { run, grundVon } = useHandlung(wege, senden);
  const grund = grundVon('einheit-uebernehmen');
  const sachen = [einheitWeg(id)];
  const betrifft = () => [`uebernahme-${id}`];
  const laeuft = sachen.some(wege.isBelegt);
  if (recht.einheiten === null) return null;
  return (
    <div className="ll-akte-reihe">
      <p className="ll-akte-folge">
        {recht.einheiten === 'schreiben' ? (
          `${name} ist nicht angemeldet. Übernehmen: ${ENDGUELTIG}`
        ) : (
          <>
            <Verweis ziel={einheitDetailPfad(einsatzId, id)}>{name}</Verweis> ist nicht angemeldet.
          </>
        )}
      </p>
      {recht.einheiten === 'schreiben' && (
        <Taste
          gesperrt={gesperrt}
          laeuft={laeuft}
          onClick={() =>
            void run({
              vorgang: 'einheit-uebernehmen',
              sachen,
              betrifft,
              send: uebernehmen,
              scheitert: `${name} nicht übernommen`,
            })
          }
        >
          Einheit übernehmen
        </Taste>
      )}
      {recht.einheiten === 'schreiben' && recht.darfAbweisen && (
        <Rueckfrage
          taste="Einheit abweisen"
          frage={`${name} abweisen?`}
          folge={`Verlässt den Bereitstellungsraum und wird aufgelöst. Alle Fahrzeuge werden entlassen. ${ENDGUELTIG}`}
          gesperrt={gesperrt}
          wartet={laeuft}
          onJa={() =>
            senden({
              vorgang: 'einheit-abweisen',
              send: () => wege.track(sachen, abweisen),
              ablehnung: (grund, e) => scheiterText(`${name} nicht abgewiesen`, e, grund),
              betrifft,
            })
          }
        />
      )}
      {grund && (
        <p role="alert" className="ll-akte-folge ll-akte-ablehnung">
          {grund}
        </p>
      )}
    </div>
  );
}
