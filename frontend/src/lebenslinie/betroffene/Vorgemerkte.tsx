import { formatKalenderdatum } from '../../anzeige/kalenderdatum';
import { useAuth } from '../../auth/AuthContext';
import {
  useVorgemerkteSchreibaktionen,
  type VorgemerkteSchreibaktion,
} from '../../offline/useVorgemerkteSchreibaktionen';
import { GESCHLECHT_KURZ } from '../../personen/personBefehl';
import { Zeilen } from '../bausteine';
import { PersonZeile } from './PersonZeile';

type VorgemerktePerson = VorgemerkteSchreibaktion<'person'>;

/** Wer auf diesem Gerät erfasst ist und dem Server noch fehlt: ohne Nummer, ohne Akte, in keiner Zahl. */
export const useVorgemerkte = (einsatzId: number): readonly VorgemerktePerson[] =>
  useVorgemerkteSchreibaktionen(useAuth().benutzer?.id, einsatzId, 'person');

const GRUPPEN = [
  { key: 'nicht-gesendet', titel: 'Nicht gesendet', isAntrag: false },
  { key: 'beantragt', titel: 'Beantragt', isAntrag: true },
] as const;

/** Sie stehen über der Liste, gleich was diese zeigt. Gesendet wird von selbst, sobald es geht. */
export function Vorgemerkte({
  personen,
  zeit,
}: {
  personen: readonly VorgemerktePerson[];
  zeit: (utc: string) => string;
}) {
  const gruppen = GRUPPEN.map(({ key, titel, isAntrag }) => ({
    key,
    titel,
    liste: personen.filter((v) => !!v.antrag === isAntrag),
  })).filter((g) => g.liste.length > 0);
  if (gruppen.length === 0) return null;
  return (
    <Zeilen<string>
      gruppen={gruppen.map(({ key, titel, liste }) => ({
        key,
        titel,
        zeilen: [],
        unten: (
          <ul className="ll-person-vorgemerkte">
            {liste.map(({ id, antrag, erstellt_at, aktion: { daten: d } }) => (
              <li key={antrag ? `antrag-${antrag.id}` : id}>
                <PersonZeile
                  status={d.status === 'vermisst' ? 'vermisst' : null}
                  sichtung={d.sichtung ?? null}
                  name={[d.name, d.vorname].filter(Boolean).join(', ') || 'Unbekannt'}
                  angaben={[
                    'noch ohne Nummer',
                    [
                      d.geschlecht && GESCHLECHT_KURZ[d.geschlecht],
                      d.geburtsdatum
                        ? formatKalenderdatum(d.geburtsdatum)
                        : d.alter_geschaetzt != null && `~${d.alter_geschaetzt}`,
                    ]
                      .filter(Boolean)
                      .join(' '),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  zustand={d.zustand || 'kein Zustand eingetragen'}
                  isOhneZustand={!d.zustand}
                  ort={d.antreff_ort ? `Fundort ${d.antreff_ort}` : ''}
                  isVerbleibOffen={false}
                  isKontaminiert={false}
                  seit={`erfasst ${zeit(erstellt_at)}`}
                />
              </li>
            ))}
          </ul>
        ),
      }))}
      aktiv={null}
      onWahl={() => undefined}
    />
  );
}
