import { registrierAnzeige } from '../../api/einsatzPerson';
import { auftraegePfad, personDetailPfad } from '../../routing/deeplinks';
import { Taste, Verweis } from '../bausteine';
import { AkteTeil } from '../kraefte/AkteTeil';
import { useHandlung } from '../kraefte/useHandlung';
import { meldungWeg } from '../kraefte/useRueckwege';
import type { FolgenRecht } from './folgenRecht';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

interface DarausProps {
  lage: TeilLage;
  recht: FolgenRecht;
  folgen: MeldungFolgen;
}

/**
 * Der Auftrag und die Patienten aus der Meldung, mit dem Weg dorthin. Ist nichts geworden, steht nichts
 * da. Wie sie in der Lage steht, sagt `LageAkteTeil`.
 */
export function Daraus({ lage, recht, folgen }: DarausProps) {
  const { einsatzId, meldung: m, gesperrt, laeuft, wege, senden } = lage;
  const { run, grundVon } = useHandlung(wege, senden);
  const grund = grundVon('loesen');
  const patienten = m.patienten ?? [];
  const { auftrag_id: auftragId } = m;
  if (auftragId == null && patienten.length === 0) return null;

  const sachen = [meldungWeg(m.id)];
  const link = (isOffen: boolean, ziel: string, text: string) =>
    isOffen ? <Verweis ziel={ziel}>{text}</Verweis> : <span>{text}</span>;

  return (
    <AkteTeil titel="Daraus wurde">
      <ul className="ll-meldung-daraus">
        {auftragId != null && (
          <li>
            {m.is_auftrag_aufgehoben ? (
              <span>ein Auftrag, inzwischen aufgehoben</span>
            ) : (
              link(
                recht.isOffen('auftraege'),
                auftraegePfad(einsatzId, { auftrag: auftragId }),
                'ein Auftrag',
              )
            )}
            {/* Ein aus der Meldung erteilter bleibt mit ihr verbunden. */}
            {recht.darf && m.is_auftrag_verknuepft && (
              <Taste
                gesperrt={recht.zuordnen ?? gesperrt}
                laeuft={laeuft}
                onClick={() =>
                  void run({
                    vorgang: 'loesen',
                    sachen,
                    betrifft: () => sachen,
                    send: () => folgen.loese(m),
                    scheitert: `Nr. ${m.lfd_nr} nicht vom Auftrag gelöst`,
                  })
                }
              >
                Vom Auftrag lösen
              </Taste>
            )}
          </li>
        )}
        {patienten.map((p) => (
          <li key={p.id}>
            {link(
              recht.isOffen('personen'),
              personDetailPfad(einsatzId, p.id),
              `Patient ${registrierAnzeige(p.registrier_nr)}`,
            )}
          </li>
        ))}
      </ul>
      {grund && (
        <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
          {grund}
        </p>
      )}
    </AkteTeil>
  );
}
