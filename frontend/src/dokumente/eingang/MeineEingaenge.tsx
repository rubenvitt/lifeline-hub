import type { DocumentInboxItem } from '../../api/types';
import {
  MetaZeile,
  Paneel,
  PaneelZeile,
  Stapel,
  Status,
  Textstufe,
  useRollen,
} from '../../components/instrument';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { EINGANG_STAND } from './herkunft';

/**
 * „Meine Eingänge“ (LLH-2292): Was die Mitarbeit in den Eingang gelegt hat, mit Stand (offen,
 * übernommen, verworfen). Der Server liefert der Mitarbeit nur die eigenen: offene und die
 * erledigten der letzten 24 Stunden. Die Datei lädt hier niemand; nach der Übernahme liegt sie in
 * den Dokumenten.
 */
export default function MeineEingaenge({ eingaenge }: { eingaenge: readonly DocumentInboxItem[] }) {
  const { token } = useRollen();
  if (eingaenge.length === 0) return null;
  return (
    <Paneel titel="Meine Eingänge" style={{ marginBottom: token.margin }}>
      {eingaenge.map((e) => {
        const stand = EINGANG_STAND[e.status];
        return (
          <PaneelZeile key={e.id}>
            <Stapel abstand="xs">
              <MetaZeile>
                <MetaZeile.Teil mono>
                  <ZeitAnzeige wert={e.received_at} rolle="kurz" />
                </MetaZeile.Teil>
                <MetaZeile.Teil mono>{e.file_name ?? 'Datei'}</MetaZeile.Teil>
              </MetaZeile>
              <div style={{ alignSelf: 'flex-start' }}>
                <Status groesse="klein" ton={stand.ton} wort={stand.wort} />
              </div>
              {e.note && <Textstufe als="div">{e.note}</Textstufe>}
            </Stapel>
          </PaneelZeile>
        );
      })}
    </Paneel>
  );
}
