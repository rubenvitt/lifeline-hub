import type { LageMeldung } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { registrierAnzeige } from '../../api/einsatzPerson';
import {
  auftraegePfad,
  lagekartePfad,
  lagemeldungenPfad,
  personDetailPfad,
} from '../../routing/deeplinks';
import { Rueckfrage, scheiterText, Taste, Verweis } from '../bausteine';
import { AkteTeil } from '../kraefte/AkteTeil';
import { useHandlung } from '../kraefte/useHandlung';
import { meldungWeg } from '../kraefte/useRueckwege';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import type { FolgenRecht } from './folgenRecht';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

interface DarausProps {
  lage: TeilLage;
  recht: FolgenRecht;
  folgen: MeldungFolgen;
  /** Dieselbe Meldung in der Sicht der Lage, wenn sie dort zu lesen ist. */
  eintrag: LageMeldung | undefined;
}

/** Was aus der Meldung geworden ist, mit dem Weg dorthin. Ist nichts geworden, steht nichts da. */
export function Daraus({ lage, recht, folgen, eintrag }: DarausProps) {
  const { einsatzId, meldung: m, gesperrt, laeuft, wege, senden } = lage;
  const { formatKoordinate } = useAnzeigeKonventionen();
  const { run, grundVon } = useHandlung(wege, senden);
  const grund = grundVon('loesen');
  const patienten = m.patienten ?? [];
  const { auftrag_id: auftragId } = m;
  if (auftragId == null && !m.lagerelevant && patienten.length === 0) return null;

  const sachen = [meldungWeg(m.id)];
  const lat = m.lat ?? null;
  const lon = m.lon ?? null;
  // Gleich dem Wortlaut stünde derselbe Satz zweimal da.
  const lageText = [eintrag?.text !== m.inhalt && eintrag?.text, eintrag?.ort]
    .filter(Boolean)
    .join(', ');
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
        {m.lagerelevant && (
          <li>
            {link(
              recht.isOffen('lagemeldungen'),
              lagemeldungenPfad(einsatzId, { meldung: m.id }),
              'ein Eintrag in der Lage',
            )}
            {lat !== null &&
              lon !== null &&
              link(
                recht.isOffen('lagekarte'),
                lagekartePfad(einsatzId, { zentrum: { lat, lon } }),
                formatKoordinate(lat, lon),
              )}
            {/* Eine Lagemeldung steht immer in der Lage. */}
            {recht.darf && m.meldungsart !== 'lagemeldung' && (
              <Rueckfrage
                taste="Aus der Lage nehmen"
                frage={`Nr. ${m.lfd_nr} aus der Lage nehmen?`}
                folge={`Text und Ort für die Lage gehen verloren. ${ENDGUELTIG}`}
                gesperrt={gesperrt}
                wartet={laeuft}
                onJa={() =>
                  senden({
                    vorgang: 'aus-der-lage',
                    send: () => wege.track(sachen, () => folgen.ausDerLage(m)),
                    ablehnung: (grund, e) =>
                      scheiterText(`Nr. ${m.lfd_nr} nicht aus der Lage genommen`, e, grund),
                    betrifft: () => sachen,
                  })
                }
              />
            )}
            {lageText && <p className="ll-akte-satz">{lageText}</p>}
          </li>
        )}
      </ul>
      {grund && (
        <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
          {grund}
        </p>
      )}
    </AkteTeil>
  );
}
