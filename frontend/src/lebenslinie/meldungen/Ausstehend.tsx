import { useAuth } from '../../auth/AuthContext';
import {
  useVorgemerkteSchreibaktionen,
  type VorgemerkteSchreibaktion,
} from '../../offline/useVorgemerkteSchreibaktionen';
import { Zeilen } from '../bausteine';
import './MeldungZeile.css';
import './VorschlagZeile.css';

type AusstehendeMeldung = VorgemerkteSchreibaktion<'meldung'>;

interface AusstehendeGruppe {
  key: 'nichtGesendet' | 'beantragt';
  liste: readonly AusstehendeMeldung[];
}
const TITEL: Record<AusstehendeGruppe['key'], string> = {
  nichtGesendet: 'Nicht gesendet',
  beantragt: 'Beantragt',
};

/**
 * Was auf diesem Gerät erfasst ist und der Server noch nicht hat: vorgemerkt ohne Netz, oder am Spiegel
 * beantragt. Es sind noch keine Meldungen, also ohne Nummer, ohne Akte und in keiner Zahl.
 */
export function useAusstehende(einsatzId: number, isNurLage: boolean): AusstehendeGruppe[] {
  const alle = useVorgemerkteSchreibaktionen(useAuth().benutzer?.id, einsatzId, 'meldung').filter(
    (v) => !isNurLage || v.aktion.daten.meldungsart === 'lagemeldung',
  );
  const gruppen: AusstehendeGruppe[] = [
    { key: 'nichtGesendet', liste: alle.filter((v) => !v.antrag) },
    { key: 'beantragt', liste: alle.filter((v) => v.antrag) },
  ];
  return gruppen.filter((g) => g.liste.length > 0);
}

/**
 * Sie stehen über der Liste und nicht in ihr: Was noch hier liegt, muss jemand sehen, gleich was die
 * Liste zeigt und ob sie da ist. Zu tun ist daran nichts: Gesendet wird von selbst, sobald es geht.
 */
export function Ausstehend({
  gruppen,
  zeit,
}: {
  gruppen: readonly AusstehendeGruppe[];
  zeit: (utc: string) => string;
}) {
  if (gruppen.length === 0) return null;
  return (
    <Zeilen<string>
      gruppen={gruppen.map((gruppe) => ({
        key: gruppe.key,
        titel: TITEL[gruppe.key],
        zeilen: [],
        unten: <Ausstehende gruppe={gruppe} zeit={zeit} />,
      }))}
      aktiv={null}
      onWahl={() => undefined}
    />
  );
}

function Ausstehende({
  gruppe: { key, liste },
  zeit,
}: {
  gruppe: AusstehendeGruppe;
  zeit: (utc: string) => string;
}) {
  return (
    <ul className="ll-ausstehend">
      {liste.map(({ id, antrag, erstellt_at, aktion: { daten } }) => (
        <li key={antrag ? `antrag-${antrag.id}` : id} className="ll-meldung ll-eingang">
          <span className="ll-meldung-zeit">{zeit(erstellt_at)}</span>
          <span className="ll-meldung-von">{daten.absender}</span>
          <span className="ll-meldung-text">{daten.inhalt}</span>
          <span className="ll-meldung-stand">
            {key === 'beantragt' ? 'beantragt' : 'nicht gesendet'}
          </span>
        </li>
      ))}
    </ul>
  );
}
