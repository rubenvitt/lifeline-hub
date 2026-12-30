import { Klappe, Taste } from '../bausteine';
import { useHandlung } from '../kraefte/useHandlung';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

interface ErinnernProps {
  lage: TeilLage;
  erinnere: MeldungFolgen['erinnere'];
  zeit: (utc: string) => string;
  stelle: { offen: boolean } | undefined;
}

const MINUTEN = [15, 30, 60];

/** Sich an die Meldung erinnern lassen. Ändert nichts an ihr, geht also auch, wo sie nur zu lesen ist. */
export function Erinnern({
  lage: { meldung: m, gesperrt, wege, senden },
  erinnere,
  zeit,
  stelle,
}: ErinnernProps) {
  const { run, laeuftAn, grundVon } = useHandlung(wege, senden);
  const sachen = [`erinnerung-meldung-${m.id}`];
  const laeuft = laeuftAn(sachen);
  const grund = grundVon('erinnern');
  return (
    <Klappe titel="Erinnern" teil="erinnern" stelle={stelle}>
      <div className="ll-formular">
        <p className="ll-akte-satz">Kommt als Hinweis und steht bis dahin unter „Erinnerungen“.</p>
        <div className="ll-akte-reihe">
          {MINUTEN.map((minuten) => (
            <Taste
              key={minuten}
              gesperrt={gesperrt}
              laeuft={laeuft}
              onClick={() =>
                void run({
                  vorgang: 'erinnern',
                  sachen,
                  betrifft: () => sachen,
                  send: () => erinnere(m, minuten, zeit),
                  scheitert: 'Erinnerung nicht angelegt',
                })
              }
            >
              {`in ${minuten} Minuten`}
            </Taste>
          ))}
        </div>
        {grund && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
      </div>
    </Klappe>
  );
}
